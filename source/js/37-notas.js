/* =====================================================
   37 — Notas al estilo Instagram en la bandeja de mensajes (v64)
   · Una nota por persona: texto ≤ 60 caracteres y/o una canción y/o un sticker o GIF (v74). Caduca a las 24 h. La ven quienes te siguen.
   · Música: API de búsqueda de iTunes (gratuita, sin clave) → título, artista, carátula y preview de 30 s.
   · Letras: LRCLIB (gratuita, sin clave) → la persona elige UN verso que pasa a ser el texto de la nota. La letra no se guarda.
   · Servidor: tabla `notes` (migracion30.sql). Sin backend la nota queda solo en este dispositivo.
   · v84 · Letras: parser LRC robusto (varias marcas por línea, metadatos fuera, segundos válidos; Enhanced LRC `<mm:ss.xx>` solo si la fuente trae marcas REALES de palabra),
     búsqueda binaria de la línea activa, un único rAF con `seeking/seeked/pause/ended`, medición con ResizeObserver, movimiento reducido, peticiones cancelables.
     Con timestamps solo por línea (LRCLIB) el relleno es «karaoke visual ESTIMADO»: nunca se presenta como sincronización por palabra.
   · Responder a una nota envía un mensaje directo normal («Respondió a tu nota …»).
   ===================================================== */
(function () {
  'use strict';
  const B = window.SvBackend, MAX = 60, LOCAL_KEY = 'socialinv_note_v1';
  const ART_OK = /^https:\/\/[a-z0-9.-]+\.mzstatic\.com\/[A-Za-z0-9/_.,@%-]+$/i;
  const PREV_OK = /^https:\/\/([a-z0-9.-]+\.mzstatic\.com|audio-ssl\.itunes\.apple\.com)\/[A-Za-z0-9/_.,@%-]+$/i;
  const VIEW_OK = /^https:\/\/(music|itunes)\.apple\.com\/[A-Za-z0-9/_.,@%?=&+-]{1,400}$/i;   // enlace oficial «trackViewUrl» de Apple
  const toast = (t) => { if (window.SvSync && SvSync.toast) SvSync.toast(t); else if (typeof showAppToast === 'function') showAppToast(escapeHtml(String(t))); };
  const esc = (s) => escapeHtml(String(s == null ? '' : s));
  const row = document.getElementById('notesRow'); if (!row) return;
  const SVG_PLAY = '<svg viewBox="0 0 24 24"><polygon points="7 4 20 12 7 20 7 4"/></svg>';
  const SVG_PAUSE = '<svg viewBox="0 0 24 24"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>';
  const SVG_NOTE = '<svg viewBox="0 0 24 24"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>';
  const SVG_STICKER = '<svg viewBox="0 0 24 24"><path d="M15.5 3H6a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h8a7 7 0 0 0 7-7V8.5z"/><path d="M21 13.5c-5 0-7.5 2-7.5 7.5"/><circle cx="9" cy="10" r="1" fill="currentColor"/><circle cx="14" cy="10" r="1" fill="currentColor"/></svg>';

  let mine = null, others = [];

  /* ---------- Sticker o GIF dentro de la nota (v74, migracion36.sql) ----------
     media = {k:'sticker', u} | {k:'gif', u, p, w, h}. Todo lo que llega del servidor se vuelve a validar aquí antes de pintarlo (nada se fía del servidor). */
  const STK_URL = /^https:\/\/[a-z0-9.-]+\/storage\/v1\/object\/public\/stickers\/[0-9a-f-]{36}\/[A-Za-z0-9._-]+$/i;
  const GIF_URL = /^https:\/\/((media[0-9]*|i)\.giphy\.com|([a-z0-9-]+\.)*klipy\.(com|co))\/[A-Za-z0-9/_.\-]+$/i;
  const dimOk = (v) => v === undefined || (Number.isInteger(v) && v >= 1 && v <= 4000);
  function mediaOk(m) {
    if (!m || typeof m !== 'object') return false;
    if (m.k === 'sticker') return typeof m.u === 'string' && m.u.length <= 400 && STK_URL.test(m.u);
    if (m.k === 'gif') return typeof m.u === 'string' && m.u.length <= 300 && GIF_URL.test(m.u) && (m.p === undefined || (typeof m.p === 'string' && m.p.length <= 300 && GIF_URL.test(m.p))) && dimOk(m.w) && dimOk(m.h);
    return false;
  }
  const cleanMedia = (m) => (m.k === 'sticker' ? { k: 'sticker', u: m.u } : Object.assign({ k: 'gif', u: m.u }, m.p ? { p: m.p } : {}, m.w ? { w: m.w } : {}, m.h ? { h: m.h } : {}));
  const goodMedia = (n) => (n && mediaOk(n.media) ? n.media : null);
  const mediaThumb = (m) => (m.k === 'gif' ? (m.p || m.u) : m.u);
  const mediaName = (m) => (m && m.k === 'gif' ? 'GIF' : 'sticker');

  const OFF_OK = /^-?[0-9]{1,4}(\.[0-9])?$/;   // desfase (segundos) entre el preview y la letra; lo fija quien crea la nota
  const SVG_HEART = '<svg viewBox="0 0 24 24"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z"/></svg>';   // el mismo de las historias
  const SVG_SEND = '<svg viewBox="0 0 24 24"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>';        // ídem

  /* ---------- Letras sincronizadas (LRCLIB). Solo se piden y se muestran; nunca se guardan en la base de datos ---------- */
  const lyrCache = new Map();
  /* v84 · Parser LRC. Una línea puede traer varias marcas [mm:ss.xx] (estribillos repetidos), los metadatos ([ar:…], [ti:…]) y las líneas vacías o fuera de rango se descartan.
     Si la fuente es Enhanced LRC (`[01:02.00]<01:02.00>Hola <01:02.80>mundo`) se conservan las palabras con su inicio/fin REALES en `words`; si no hay marcas de palabra
     NO se inventan: la línea queda solo con su `t`. `end` de la última palabra sin marca de cierre se marca `endEst`. */
  const LRC_TAG = /\[(\d{1,3}):(\d{1,2})(?:\.(\d{1,3}))?\]/g, LRC_WORD = /<(\d{1,3}):(\d{1,2})(?:\.(\d{1,3}))?>/g, LRC_HAS_WORD = /<\d{1,3}:\d{1,2}(?:\.\d{1,3})?>/;
  const lrcT = (m, s2, f) => { const mm = Number(m), ss = Number(s2), fr = f ? Number('0.' + f) : 0; if (!Number.isFinite(mm) || !Number.isFinite(ss) || ss < 0 || ss >= 60) return null; const t = mm * 60 + ss + fr; return Number.isFinite(t) && t >= 0 ? t : null; };
  function lrcWords(body) {
    const tags = [...body.matchAll(LRC_WORD)], out = [];
    for (let k = 0; k < tags.length; k++) {
      const tg = tags[k], start = lrcT(tg[1], tg[2], tg[3]); if (start === null) return null;
      const txt = body.slice(tg.index + tg[0].length, k + 1 < tags.length ? tags[k + 1].index : body.length).trim(); if (!txt) continue;
      const nx = k + 1 < tags.length ? lrcT(tags[k + 1][1], tags[k + 1][2], tags[k + 1][3]) : null;
      out.push({ text: txt, start, end: nx !== null && nx > start ? nx : start + 0.6, endEst: nx === null || nx <= start });
    }
    return out.length ? out : null;
  }
  function parseLrc(txt) {
    const out = [];
    for (const raw of String(txt || '').split(/\r?\n/)) {
      const line = raw.trim(); if (!line) continue;
      const tags = [...line.matchAll(LRC_TAG)]; if (!tags.length) continue;
      const body = line.replace(LRC_TAG, '').trim(), words = tags.length === 1 && LRC_HAS_WORD.test(body) ? lrcWords(body) : null;
      const text = (words ? words.map((w) => w.text).join(' ') : body.replace(LRC_WORD, '')).replace(/\s+/g, ' ').trim();
      if (!text || text.length > 140) continue;
      for (const tag of tags) { const t = lrcT(tag[1], tag[2], tag[3]); if (t !== null) out.push(words ? { t, x: text, words } : { t, x: text }); }
    }
    out.sort((a, b) => a.t - b.t);
    return out.filter((l, k, all) => k === 0 || l.t !== all[k - 1].t || l.x !== all[k - 1].x);   // sin duplicados exactos de tiempo y texto
  }
  /* Línea activa = la última cuyo `t` ≤ tiempo de letra (audio.currentTime + desfase). Búsqueda binaria O(log n): vale para saltos hacia atrás, scrubbing y bucles del preview. */
  function findActiveLine(lines, time) {
    let lo = 0, hi = lines.length - 1, ans = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (lines[mid].t <= time) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
    return ans;
  }
  /* Palabra activa de una línea con marcas reales: la última con start ≤ t; solo está «activa» mientras t < end (si no, hay un hueco entre palabras). */
  function findActiveWord(words, time) { let lo = 0, hi = words.length - 1, ans = -1; while (lo <= hi) { const mid = (lo + hi) >> 1; if (words[mid].start <= time) { ans = mid; lo = mid + 1; } else hi = mid - 1; } return ans; }
  /* Desfase válido: número finito dentro de ±9999 y con un decimal (el mismo límite que `note_song_ok` en SQL). Cualquier otra cosa se rechaza. */
  function normalizeOffset(v) { if ((typeof v !== 'number' && typeof v !== 'string') || (typeof v === 'string' && v.trim() === '')) return null; const n = Number(v); if (!Number.isFinite(n) || n < -9999 || n > 9999) return null; return Math.round(n * 10) / 10; }
  /* v77 · Elegir la letra CORRECTA entre las versiones que da LRCLIB (gratis, sin clave). Antes se tomaba la primera con letra sincronizada, y si era
     de otra versión (en vivo, remasterizada, otro tema parecido) los tiempos iban desfasados aunque la sincronización fuera buena.
     Se puntúa: título y artista parecidos + DURACIÓN de la canción (la que da iTunes) frente a la de la letra (±2 s = misma grabación). */
  const durCache = new Map();
  async function trackSeconds(song, signal) {
    if (!/^[0-9]{1,15}$/.test(song.id || '')) return 0;
    if (durCache.has(song.id)) return durCache.get(song.id);
    let sec = 0;
    try { const r = await fetch('https://itunes.apple.com/lookup?id=' + song.id, { signal }); if (r.ok) { const x = ((await r.json()).results || [])[0]; sec = x && x.trackTimeMillis ? x.trackTimeMillis / 1000 : 0; } }
    catch (e) { return 0; }
    durCache.set(song.id, sec); return sec;
  }
  const normT = (t) => String(t || '').toLowerCase().replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/\s-\s.*$/, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  function pickLyrics(arr, song, dur) {
    const t0 = normT(song.title), a0 = normT(song.artist); let best = null, bs = -1e9;
    (arr || []).forEach((x, i) => {
      if (!x || x.instrumental || !(x.syncedLyrics || x.plainLyrics)) return;
      let sc = x.syncedLyrics ? 10 : 0; const t = normT(x.trackName), a = normT(x.artistName);
      sc += t === t0 ? 4 : (t && t0 && (t.includes(t0) || t0.includes(t)) ? 1 : -3);
      sc += a && a0 && (a0.includes(a) || a.includes(a0)) ? 3 : -2;
      const VER = /\b(live|en vivo|acoustic|ac[uú]stic[ao]|remix|karaoke|instrumental|sped up|slowed)\b/i;
      if (VER.test(x.trackName || '') && !VER.test(song.title || '')) sc -= 3;      // otra versión de la canción (en vivo, remix…) que no es la que se eligió
      if (dur && x.duration) { const d = Math.abs(x.duration - dur); sc += d <= 2 ? 8 : d <= 5 ? 4 : d <= 10 ? 0 : -6; }
      sc -= i * 0.05;                                                    // a igualdad, manda el orden de relevancia de LRCLIB
      if (sc > bs) { bs = sc; best = x; }
    });
    return best;
  }
  window.svLyrics = { pick: pickLyrics, parse: parseLrc, find: findActiveLine, findWord: findActiveWord, normOff: normalizeOffset, fetch: fetchLyrics };   // lo usan las pruebas del navegador
  async function fetchLyrics(song, signal) {
    const key = (song.id || '') + '|' + song.title + '|' + song.artist; if (lyrCache.has(key)) return lyrCache.get(key);
    const out = { synced: [], plain: [] };
    try {
      const q = (u) => fetch('https://lrclib.net/api/search?' + u, { signal }).then((r) => (r.ok ? r.json() : [])).catch(() => []);
      const [arr0, dur] = await Promise.all([q('track_name=' + encodeURIComponent(song.title) + '&artist_name=' + encodeURIComponent(song.artist)), trackSeconds(song, signal)]);
      let arr = Array.isArray(arr0) ? arr0 : [];
      if (!arr.length) { const a2 = await q('q=' + encodeURIComponent(song.artist + ' ' + song.title)); arr = Array.isArray(a2) ? a2 : []; }   // búsqueda libre si la exacta no devuelve nada
      const hit = pickLyrics(arr, song, dur);
      if (hit) {
        out.synced = parseLrc(hit.syncedLyrics);
        const src = out.synced.length ? out.synced.map((l) => l.x) : String(hit.plainLyrics || '').split(/\r?\n/).map((l) => l.trim());
        out.plain = Array.from(new Set(src.filter((l) => l.length >= 4 && l.length <= 120 && !/^\[.*\]$/.test(l)))).slice(0, 60);
      }
    } catch (e) { return out; }          // un fallo de red no se guarda en la caché: se reintenta la próxima vez
    if (signal && signal.aborted) return out;   // petición cancelada (cambio de nota / cierre del visor): resultado incompleto, no se cachea
    lyrCache.set(key, out); return out;
  }

  /* ---------- Almacén local (sin backend) ---------- */
  function readLocal() {
    try { const n = JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null'); if (n && Date.now() - new Date(n.created_at).getTime() < 864e5) return n; localStorage.removeItem(LOCAL_KEY); } catch (e) { /* sin acceso */ }
    return null;
  }
  function writeLocal(n) { try { if (n) localStorage.setItem(LOCAL_KEY, JSON.stringify(n)); else localStorage.removeItem(LOCAL_KEY); } catch (e) { /* sin acceso */ } }

  /* ---------- Audio de la vista previa (uno solo a la vez) ---------- */
  const audio = new Audio(); audio.preload = 'none'; let playingBtn = null;
  function stopAudio() { audio.pause(); if (playingBtn) { playingBtn.classList.remove('on'); playingBtn.innerHTML = SVG_PLAY; playingBtn = null; } }
  audio.addEventListener('ended', stopAudio);
  /* Reproduce el preview de 30 s. Si la URL guardada ya no sirve (Apple las cambia con el tiempo), se pide una nueva
     por trackId a la API de consulta de iTunes y se reintenta una vez. */
  async function freshPreview(song) {
    if (!song || !/^[0-9]{1,15}$/.test(song.id || '')) return '';
    try {
      const r = await fetch('https://itunes.apple.com/lookup?id=' + song.id); if (!r.ok) return '';
      const x = ((await r.json()).results || [])[0]; return x && PREV_OK.test(x.previewUrl || '') ? x.previewUrl : '';
    } catch (e) { return ''; }
  }
  function togglePreview(btn, song, quiet) {
    if (playingBtn === btn) { stopAudio(); return; }
    if (!song || (!PREV_OK.test(song.preview || '') && !song.id)) { if (!quiet) toast('Esta canción no tiene vista previa'); return; }
    stopAudio(); playingBtn = btn; btn.classList.add('on'); btn.innerHTML = SVG_PAUSE;
    const fail = async () => {
      if (playingBtn !== btn) return;
      const u = song._retried ? '' : await freshPreview(song); song._retried = true;
      if (u && playingBtn === btn) { song.preview = u; audio.src = u; audio.play().catch(giveUp); } else giveUp();
    };
    const giveUp = () => { if (playingBtn === btn) { stopAudio(); if (!quiet) toast('No se pudo reproducir la vista previa'); } };
    if (PREV_OK.test(song.preview || '')) { audio.src = song.preview; audio.play().catch(fail); } else fail();
  }
  /* La carátula se guarda en 100x100 y se pide en otro tamaño solo al mostrarla (Apple sirve el mismo archivo en cualquier tamaño) */
  const artUrl = (s, px) => (s && ART_OK.test(s.art || '')) ? s.art.replace(/\/\d+x\d+bb\./, '/' + px + 'x' + px + 'bb.') : '';
  const playBtnHtml = (cls) => '<button type="button" class="ns-play ' + (cls || '') + '" aria-label="Escuchar vista previa">' + SVG_PLAY + '</button>';

  /* ---------- Fila de notas ---------- */
  const goodClip = (c) => !!c && !!window.SvMusic && window.SvMusic.clipOk(c);   // v85
  function bubbleHtml(n) {
    const clip = n && goodClip(n.clip) ? n.clip : null, song = (n && n.song) || (clip ? { title: clip.t } : null), md = goodMedia(n);
    const txt = n && n.body ? esc(n.body) : (song ? esc(song.title) : '');
    return '<div class="nt-bubble' + (song ? ' has-song' : '') + (md ? ' has-media' + (txt ? '' : ' media-only') : '') + '">' +
      (md ? '<img class="nt-med" draggable="false" alt="" src="' + esc(mediaThumb(md)) + '">' : '') +
      (song ? '<i class="nt-ico">' + SVG_NOTE + '</i>' : '') + (txt ? '<span>' + txt + '</span>' : '') + '</div>';
  }
  function render() {
    const me = (typeof usersData !== 'undefined' && usersData[myUsername]) || {};
    const myAv = esc(me.avatar || 'source/imgs/user-default.png');
    let html = '<button type="button" class="nt-item mine" data-act="mine">' +
      (mine ? bubbleHtml(mine) : '<div class="nt-bubble empty"><span>Tu nota</span></div>') +
      '<img src="' + myAv + '" alt=""><small>' + (mine ? 'Tu nota' : 'Añadir') + '</small></button>';
    others.forEach((n, i) => {
      const a = n.author || {};
      html += '<button type="button" class="nt-item" data-act="view" data-i="' + i + '">' + bubbleHtml(n) +
        '<img src="' + esc(a.avatar_url || 'source/imgs/user-default.png') + '" alt=""><small>' + esc(a.display_name || a.username) + '</small></button>';
    });
    row.innerHTML = html;
  }
  async function refresh() {
    if (B && B.enabled) {
      try {
        const rows = await B.notes();
        mine = rows.find((r) => r.author && r.author.username === myUsername) || null;
        others = rows.filter((r) => r.author && r.author.username !== myUsername && !(window.SocialInv && (SocialInv.isBlocked(r.author.username) || SocialInv.isMuted(r.author.username))));
        try { const ids = await B.myNoteLikes(others.map((r) => r.author.id)); others.forEach((r) => { r.liked = ids.includes(r.author.id); }); } catch (e) { /* migracion33 sin ejecutar: sin estado de me gusta */ }
      } catch (e) { mine = mine || readLocal(); }
    } else { mine = readLocal(); others = []; }
    render();
  }
  document.addEventListener('error', (e) => {      // el sticker pudo borrarse o el GIF caducar: la nota sigue funcionando sin él
    const im = e.target; if (!im || im.tagName !== 'IMG') return;
    if (im.classList.contains('nt-med')) { const b = im.closest('.nt-bubble'); im.remove(); if (b && !b.querySelector('span')) b.classList.add('empty'); }
    else if (im.closest && im.closest('.nv-media')) { const c = im.closest('.nv-card'); im.remove(); if (c) c.classList.remove('has-media'); }
  }, true);
  row.addEventListener('click', (e) => {
    const it = e.target.closest('.nt-item'); if (!it) return;
    if (it.dataset.act === 'mine') openEditor(); else openViewer(others[+it.dataset.i], it);
  });

  /* ---------- Hoja inferior (editor y visor comparten contenedor) ---------- */
  let overlay = null, sheet = null, isOpen = false;
  function ensureSheet() {
    if (sheet) return;
    overlay = document.createElement('div'); overlay.className = 'ns-overlay';
    sheet = document.createElement('div'); sheet.className = 'ns-sheet'; sheet.setAttribute('role', 'dialog');
    document.body.appendChild(overlay); document.body.appendChild(sheet);
    overlay.addEventListener('click', () => { if (isOpen) closeTopNavView(); });
  }
  function closeSheet() { stopAudio(); isOpen = false; if (sheet) { sheet.classList.remove('open'); overlay.classList.remove('open'); } }
  function showSheet() { overlay.classList.add('open'); sheet.classList.add('open'); if (!isOpen) { isOpen = true; pushNavView(closeSheet); } }
  const closeUi = () => { if (isOpen) closeTopNavView(); };

  /* ---------- Editor ---------- */
  let draft = { body: '', song: null, media: null, clip: null };
  function openEditor() {
    ensureSheet(); draft = { body: mine && mine.body || '', song: mine && mine.song ? Object.assign({}, mine.song) : null, media: goodMedia(mine) ? Object.assign({}, mine.media) : null, clip: goodClip(mine && mine.clip) ? Object.assign({}, mine.clip) : null };
    sheet.innerHTML =
      '<div class="ns-handle"></div><h3>Tu nota</h3>' +
      '<div class="ns-preview" id="nsPreview"></div>' +
      '<div class="ns-field"><textarea id="nsText" rows="2" maxlength="' + MAX + '" placeholder="Comparte lo que piensas…"></textarea><span class="ns-count" id="nsCount"></span></div>' +
      '<div id="nsMediaBox"></div><div id="nsSongBox"></div>' +
      '<div class="ns-btnrow"><button type="button" class="ns-btn ghost" id="nsMediaBtn">' + SVG_STICKER + '<span>Sticker o GIF</span></button>' +
      '<button type="button" class="ns-btn ghost" id="nsMusicBtn">' + SVG_NOTE + '<span>Añadir música</span></button>' + (window.SvMusica ? '<button type="button" class="ns-btn ghost" id="nsMoreBtn">' + SVG_NOTE + '<span>Más fuentes</span></button>' : '') + '</div>' +
      '<div class="ns-music" id="nsPicker" hidden></div><div class="ns-music" id="nsMusic" hidden></div>' +
      '<p class="ns-hint">Tu nota la ven durante 24 h las personas que te siguen.</p>' +
      '<button type="button" class="ns-btn primary" id="nsShare">Compartir</button>' +
      (mine ? '<button type="button" class="ns-btn danger" id="nsDelete">Eliminar nota</button>' : '') +
      '<p class="ns-credit">Música: iTunes Search · Letras: LRCLIB</p>';
    const ta = sheet.querySelector('#nsText'); ta.value = draft.body;
    ta.addEventListener('input', () => { draft.body = ta.value.slice(0, MAX); paintDraft(); });
    sheet.querySelector('#nsMusicBtn').addEventListener('click', toggleMusic);
    const more = sheet.querySelector('#nsMoreBtn'); if (more) more.addEventListener('click', () => { stopAudio(); window.SvMusica.pick({ ctx: 'note' }).then((c) => { if (!c) return; draft.song = null; draft.sync = null; draft.syncP = null; draft.syncInfo = null; draft.clip = c; sheet.querySelector('#nsMusic').hidden = true; paintDraft(); }); });   // v85: música de cualquier fuente
    sheet.querySelector('#nsMediaBtn').addEventListener('click', togglePicker);
    sheet.querySelector('#nsShare').addEventListener('click', publish);
    const del = sheet.querySelector('#nsDelete'); if (del) del.addEventListener('click', removeNote);
    paintDraft(); showSheet();
  }
  function paintDraft() {
    sheet.querySelector('#nsPreview').innerHTML = (draft.body || draft.song || draft.clip) ? bubbleHtml(draft) : '<div class="nt-bubble empty"><span>Vista previa</span></div>';
    sheet.querySelector('#nsCount').textContent = draft.body.length + '/' + MAX;
    const mb = sheet.querySelector('#nsMediaBox');
    if (draft.media) {
      mb.innerHTML = '<div class="ns-song ns-mcard"><img class="med" alt="" src="' + esc(mediaThumb(draft.media)) + '"><div class="ns-song-t"><b>' + (draft.media.k === 'gif' ? 'GIF' : 'Sticker') + '</b><small>' + (draft.song ? 'Se verá en lugar de la carátula de la canción' : draft.body ? 'Se verá junto a tu texto' : 'Se verá en tu nota') + '</small></div><button type="button" class="ns-x" aria-label="Quitar">×</button></div>';
      mb.querySelector('.ns-x').addEventListener('click', () => { draft.media = null; paintDraft(); });
    } else mb.innerHTML = '';
    const box = sheet.querySelector('#nsSongBox');
    if (draft.song) {
      box.innerHTML = songCardHtml(draft.song, true);
      box.querySelector('.ns-play').addEventListener('click', (e) => togglePreview(e.currentTarget, draft.song));
      box.querySelector('.ns-x').addEventListener('click', () => { stopAudio(); draft.song = null; draft.sync = null; draft.syncP = null; draft.syncInfo = null; paintDraft(); });
      box.querySelector('.ns-verse').addEventListener('click', () => showLyrics());
      const sbx = document.createElement('div'); sbx.id = 'nsSyncBox'; box.appendChild(sbx); paintSyncBox();
    } else {
      box.innerHTML = '';
      if (draft.clip && window.SvMusica) {   // v85: fragmento de otra fuente
        const w = document.createElement('div'); w.className = 'ns-clip'; w.appendChild(window.SvMusica.chip(draft.clip, { ctx: 'note', owner: w }));
        const x = document.createElement('button'); x.type = 'button'; x.className = 'ns-x'; x.setAttribute('aria-label', 'Quitar música'); x.textContent = '×';
        x.addEventListener('click', () => { window.SvMusicPlayer && window.SvMusicPlayer.stop(w); draft.clip = null; paintDraft(); }); w.appendChild(x); box.appendChild(w);
      }
    }
  }
  function songCardHtml(s, editable) {
    const art = ART_OK.test(s.art || '') ? '<img src="' + esc(s.art) + '" alt="">' : '<div class="ns-art-ph">' + SVG_NOTE + '</div>';
    return '<div class="ns-song">' + art + '<div class="ns-song-t"><b>' + esc(s.title) + '</b><small>' + esc(s.artist) + '</small></div>' +
      ((s.preview || s.id) ? playBtnHtml() : '') +
      (editable ? '<button type="button" class="ns-verse">Verso</button><button type="button" class="ns-x" aria-label="Quitar canción">×</button>' : '') + '</div>';
  }

  /* ---------- Buscador de música (iTunes) y letras (LRCLIB) ---------- */
  let searchTimer = null, searchCtl = null;
  function toggleMusic() {
    const box = sheet.querySelector('#nsMusic');
    if (!box.hidden) { box.hidden = true; return; }
    sheet.querySelector('#nsPicker').hidden = true;
    box.hidden = false;
    box.innerHTML = '<input type="search" id="nsQ" placeholder="Buscar canción o artista" autocomplete="off"><div class="ns-results" id="nsRes"></div>';
    const q = box.querySelector('#nsQ'); q.focus();
    q.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => searchSongs(q.value.trim()), 400); });
  }
  async function searchSongs(term) {
    const res = sheet.querySelector('#nsRes'); if (!res) return;
    if (term.length < 2) { res.innerHTML = ''; return; }
    if (searchCtl) searchCtl.abort(); searchCtl = new AbortController();
    res.innerHTML = '<p class="ns-msg">Buscando…</p>';
    try {
      const r = await fetch('https://itunes.apple.com/search?media=music&entity=song&limit=12&term=' + encodeURIComponent(term), { signal: searchCtl.signal });
      if (!r.ok) throw new Error('http');
      const list = ((await r.json()).results || []).filter((x) => x.trackName && x.artistName).map((x) => ({
        id: String(x.trackId || '').replace(/\D/g, '').slice(0, 15) || undefined, title: String(x.trackName).slice(0, 100), artist: String(x.artistName).slice(0, 100),
        art: ART_OK.test(x.artworkUrl100 || '') ? x.artworkUrl100 : undefined, preview: PREV_OK.test(x.previewUrl || '') ? x.previewUrl : undefined,
        view: VIEW_OK.test(x.trackViewUrl || '') ? x.trackViewUrl : undefined
      }));
      res.innerHTML = list.length ? '' : '<p class="ns-msg">Sin resultados</p>';
      list.forEach((s) => {
        const it = document.createElement('div'); it.className = 'ns-res'; it.innerHTML = songCardHtml(s, false) + '<button type="button" class="ns-pick">Elegir</button>';
        const pb = it.querySelector('.ns-play'); if (pb) pb.addEventListener('click', () => togglePreview(pb, s));
        it.querySelector('.ns-pick').addEventListener('click', () => { stopAudio(); draft.song = s; draft.clip = null; sheet.querySelector('#nsMusic').hidden = true; paintDraft(); startAutoSync(s); showLyrics(true); });
        res.appendChild(it);
      });
    } catch (e) { if (e && e.name === 'AbortError') return; res.innerHTML = '<p class="ns-msg">No se pudo buscar música. Revisa tu conexión</p>'; }
  }
  /* ---------- Selector de sticker o GIF (v74): mis stickers (los mismos del chat) y buscador de GIF (KLIPY/GIPHY) ---------- */
  let pickTab = 'stk', gifTimer = 0, gifSeq = 0;
  const mCell = (html) => { const c = document.createElement('button'); c.type = 'button'; c.className = 'ns-mcell'; if (html) c.innerHTML = html; return c; };
  const mMsg = (t) => { const d = document.createElement('p'); d.className = 'ns-msg wide'; d.textContent = t; return d; };
  function togglePicker() {
    const box = sheet.querySelector('#nsPicker'); if (!box.hidden) { box.hidden = true; return; }
    sheet.querySelector('#nsMusic').hidden = true; box.hidden = false;
    box.innerHTML = '<div class="ns-ptabs"><button type="button" class="ns-ptab" data-t="stk">Mis stickers</button><button type="button" class="ns-ptab" data-t="gif">GIF</button></div>' +
      '<input type="search" id="nsGifQ" placeholder="Buscar GIF" autocomplete="off" maxlength="60" hidden><div class="ns-mgrid" id="nsMGrid"></div><p class="ns-credit" id="nsMCredit" hidden></p>';
    box.querySelectorAll('.ns-ptab').forEach((b) => b.addEventListener('click', () => setPickTab(b.dataset.t)));
    const q = box.querySelector('#nsGifQ'); q.addEventListener('input', () => { clearTimeout(gifTimer); gifTimer = setTimeout(() => runGifs(q.value.trim()), 450); });
    setPickTab(pickTab);
  }
  function setPickTab(t) {
    pickTab = t; const box = sheet && sheet.querySelector('#nsPicker'); if (!box || box.hidden) return;
    box.querySelectorAll('.ns-ptab').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
    const gifOn = !!(B && B.enabled && B.gifEnabled && B.gifEnabled()), cr = box.querySelector('#nsMCredit');
    box.querySelector('#nsGifQ').hidden = !(t === 'gif' && gifOn); cr.hidden = !(t === 'gif' && gifOn);
    cr.textContent = B && B.gifProvider && B.gifProvider() === 'klipy' ? 'Powered by KLIPY' : 'Powered by GIPHY';
    if (t === 'stk') renderMine(); else runGifs(box.querySelector('#nsGifQ').value.trim());
  }
  function chooseMedia(m) {
    if (!mediaOk(m)) { toast('Ese sticker o GIF no es válido'); return; }
    draft.media = cleanMedia(m); if (m.k === 'gif') { const im = new Image(); im.src = m.u; }      // el GIF empieza a bajar ya: el visor lo encuentra en caché
    sheet.querySelector('#nsPicker').hidden = true; paintDraft();
  }
  async function renderMine() {
    const g = sheet && sheet.querySelector('#nsMGrid'); if (!g) return; g.className = 'ns-mgrid'; g.innerHTML = '';
    const add = mCell('+'); add.classList.add('add'); add.id = 'nsStkAdd'; add.setAttribute('aria-label', 'Crear sticker');
    add.addEventListener('click', () => { if (window.svStickers) window.svStickers.create(); }); g.appendChild(add);
    if (!(B && B.enabled) || !window.svStickers) { g.appendChild(mMsg('Los stickers necesitan la cuenta conectada.')); return; }
    let list = []; try { list = await window.svStickers.list(); } catch (e) { if (g.isConnected) g.appendChild(mMsg('No se pudieron cargar tus stickers')); return; }
    if (!g.isConnected || pickTab !== 'stk') return;
    if (!list.length) g.appendChild(mMsg('Toca + para crear tu primer sticker'));
    list.forEach((s) => { const m = { k: 'sticker', u: s.url }; if (!mediaOk(m)) return; const c = mCell('<img loading="lazy" alt="Sticker">'); c.firstChild.src = s.url; c.addEventListener('click', () => chooseMedia(m)); g.appendChild(c); });
  }
  document.addEventListener('sv:stickers', () => { if (sheet && isOpen && pickTab === 'stk') renderMine(); });
  async function runGifs(q) {
    const g = sheet && sheet.querySelector('#nsMGrid'); if (!g) return; const my = ++gifSeq; g.className = 'ns-mgrid gif'; g.innerHTML = '';
    if (!(B && B.enabled && B.gifEnabled && B.gifEnabled())) { g.appendChild(mMsg('El buscador de GIF no está activado en esta instalación. Puedes usar tus stickers (también los animados).')); return; }
    g.appendChild(mMsg('Buscando…'));
    try {
      const list = await B.gifSearch(q); if (my !== gifSeq || !g.isConnected) return; g.innerHTML = '';
      if (!list.length) { g.appendChild(mMsg('Sin resultados')); return; }
      const dim = (v) => { v = Math.round(Number(v)); return v >= 1 && v <= 4000 ? v : undefined; };
      list.forEach((x) => { const m = { k: 'gif', u: x.u, p: x.p, w: dim(x.w), h: dim(x.h) }; if (!mediaOk(m)) return;
        const c = mCell('<img loading="lazy" alt="GIF">'); c.firstChild.src = x.p; c.addEventListener('click', () => chooseMedia(m)); g.appendChild(c); });
      if (!g.children.length) g.appendChild(mMsg('Sin resultados'));
    } catch (e) { if (my === gifSeq && g.isConnected) { g.innerHTML = ''; g.appendChild(mMsg((e && e.message) || 'No se pudo buscar GIF')); } }
  }

  /* ---------- Sincronización AUTOMÁTICA al elegir la canción (38-autosync.js: caché colectiva + acústico + reconocimiento de voz) ---------- */
  function paintSyncBox() {
    const bx = sheet && sheet.querySelector('#nsSyncBox'); if (!bx) return; const st = draft.sync || { state: 'none' };
    const btn = (id, t) => '<button type="button" class="ns-link" id="' + id + '">' + t + '</button>';
    if (st.state === 'run') bx.innerHTML = '<div class="ns-sync-state run"><i class="ns-spin"></i><span>' + esc(st.msg || 'Preparando la letra animada…') + '</span></div>';
    else if (st.state === 'ok') bx.innerHTML = '<div class="ns-sync-state ok">✓ Letra sincronizada automáticamente ' + btn('nsAdjust', 'Ajustar') + '</div>';
    else if (st.state === 'fail') bx.innerHTML = '<div class="ns-sync-state fail">' + (draft.song && draft.song.off !== undefined ? '✓ Letra sincronizada ' + btn('nsAdjust', 'Ajustar') : 'No pude sincronizarla sola ' + btn('nsManual', 'Hacerlo a mano')) + '</div>' + (st.reason === 'cors' && !draft.song.off ? '<p class="ns-msg">El navegador no puede leer el audio de Apple. Activa el Worker «sync-tools» (guía) para la sincronización automática.</p>' : '');
    else if (st.state === 'nolyrics') bx.innerHTML = '<div class="ns-sync-state">Esta canción no tiene letra con tiempos: se verá sin letra animada</div>';
    else if (draft.song && draft.song.preview) bx.innerHTML = draft.song.off !== undefined ? '<div class="ns-sync-state ok">✓ Letra sincronizada ' + btn('nsAdjust', 'Ajustar') + '</div>' : '<div class="ns-sync-state">' + btn('nsAuto2', 'Sincronizar letra animada') + '</div>';
    else bx.innerHTML = '';
    const a2 = bx.querySelector('#nsAuto2'); if (a2) a2.addEventListener('click', () => startAutoSync(draft.song));
    const go = bx.querySelector('#nsAdjust, #nsManual'); if (go) go.addEventListener('click', openSync);
  }
  function startAutoSync(sg) {
    draft.syncInfo = null; draft.sync = { state: 'run', msg: 'Preparando la letra animada…' };
    if (!window.svAutoSync || !sg.preview) { draft.sync = { state: 'none' }; paintSyncBox(); return; }
    paintSyncBox();
    draft.syncP = (async () => {
      const L = await fetchLyrics(sg); if (draft.song !== sg) return;
      if (!L.synced.length) { draft.sync = { state: 'nolyrics' }; paintSyncBox(); return; }
      let token = null; if (B && B.enabled && B.accessToken) { try { token = await B.accessToken(); } catch (e) { /* sin sesión */ } }
      const r = await window.svAutoSync.pipeline(sg, L.synced, { B, token, onStatus: (m) => { if (draft.song === sg && draft.sync && draft.sync.state === 'run') { draft.sync.msg = m; paintSyncBox(); } } });
      if (draft.song !== sg) return;
      if (r.ok) { sg.off = r.off.toFixed(1); draft.syncInfo = { auto: r.off, method: r.method }; draft.sync = { state: 'ok', method: r.method }; }
      else draft.sync = { state: 'fail', reason: r.reason };
      paintSyncBox();
    })();
  }
  async function showLyrics(soft) {
    const sg = draft.song; if (!sg) return;
    const box = sheet.querySelector('#nsMusic'); box.hidden = false;
    box.innerHTML = '<p class="ns-msg">Buscando la letra…</p>';
    const L = await fetchLyrics(sg); if (!draft.song || draft.song !== sg) return;
    if (!L.plain.length) { box.innerHTML = '<p class="ns-msg">No encontramos la letra. Escribe tu propio texto</p>'; if (soft) setTimeout(() => { box.hidden = true; }, 1800); return; }
    box.innerHTML = '<p class="ns-msg">Toca un verso para usarlo como texto</p><div class="ns-lines"></div>';
    const ls = box.querySelector('.ns-lines');
    L.plain.slice(0, 40).forEach((l) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = l; b.addEventListener('click', () => {
      draft.body = l.length > MAX ? l.slice(0, MAX - 1).trimEnd() + '…' : l; sheet.querySelector('#nsText').value = draft.body; box.hidden = true; paintDraft();
    }); ls.appendChild(b); });
  }

  /* Sincronizar la letra: el preview de iTunes son 30 s sin indicar de qué punto de la canción salen, así que la persona que crea la nota
     toca la línea que está oyendo; se guarda solo el desfase (`off`, segundos). Quien ve la nota pide la letra a LRCLIB y la anima con ese desfase. */
  async function openSync() {
    const sg = draft.song; if (!sg || !sg.preview) return;
    const box = sheet.querySelector('#nsMusic'); box.hidden = false; box.innerHTML = '<p class="ns-msg">Preparando la letra…</p>';
    const lines = (await fetchLyrics(sg)).synced; if (draft.song !== sg) return;
    if (!lines.length) { box.innerHTML = '<p class="ns-msg">Esta canción no tiene letra sincronizable: la nota se verá sin letra animada</p>'; delete sg.off; paintDraft(); return; }
    let off = sg.off !== undefined ? parseFloat(sg.off) : 0, touched = sg.off !== undefined, hint = 'Toca la línea que estás oyendo ahora. Ajusta con los botones si va adelantada o atrasada';
    /* Sincronización automática (38-autosync.js): si no hay desfase guardado se intenta sola; si no es fiable se pide a mano */
    const runAuto = async () => {
      if (!window.svAutoSync) return;
      let token = null; if (B && B.enabled && B.accessToken) { try { token = await B.accessToken(); } catch (e) { /* sin sesión */ } }
      const r = await window.svAutoSync.pipeline(sg, lines, { B, token }); if (draft.song !== sg) return null;
      if (r.ok) { off = r.off; touched = true; return 'Sincronizada automáticamente. Escucha y ajusta con los botones si hace falta'; }
      return r.reason === 'cors' ? 'El navegador no puede analizar este audio de Apple. Toca la línea que estás oyendo' : 'No pude sincronizarla sola en esta canción. Toca la línea que estás oyendo';
    };
    box.innerHTML = '<p class="ns-msg" id="nsHint"></p><div class="ns-lines sync"></div>' +
      '<div class="ns-syncbar"><button type="button" data-d="-0.3" aria-label="Retrasar la letra">−0,3 s</button><b id="nsOff"></b><button type="button" data-d="0.3" aria-label="Adelantar la letra">+0,3 s</button><button type="button" id="nsAuto">Auto</button></div>' +
      '<div class="ns-syncbar"><button type="button" class="ok" id="nsSyncOk">Listo</button><button type="button" id="nsSyncNo">Sin letra animada</button></div>';
    box.querySelector('#nsHint').textContent = hint;
    box.querySelector('#nsAuto').addEventListener('click', async () => { const h = box.querySelector('#nsHint'); h.textContent = 'Analizando…'; const m = await runAuto(); if (m === null) return; h.textContent = m || 'Sin sincronizador automático'; showOff(); });
    const ls = box.querySelector('.ns-lines'), offEl = box.querySelector('#nsOff'), btns = lines.slice(0, 120).map((l, k) => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = l.x; b.addEventListener('click', () => { off = Math.round((l.t - (audio.currentTime - 0.35)) * 10) / 10; touched = true; showOff(); }); ls.appendChild(b); return b; });
    /* El desfase se guarda en la nota EN CUANTO existe (auto, toque en una línea o ajuste), no solo al pulsar «Listo»: si se pulsaba «Compartir» sin «Listo» se perdía y la nota se publicaba sin letra animada. */
    const showOff = () => { offEl.textContent = 'Desfase ' + off.toFixed(1) + ' s' + (touched ? '' : ' (sin definir)'); if (touched) sg.off = off.toFixed(1); }; showOff();
    box.querySelectorAll('.ns-syncbar [data-d]').forEach((b) => b.addEventListener('click', () => { off = Math.round((off + parseFloat(b.dataset.d)) * 10) / 10; touched = true; showOff(); }));
    stopAudio(); audio.loop = true; audio.src = sg.preview; audio.play().catch(() => toast('No se pudo reproducir la vista previa'));
    let cur = -1;
    const loop = () => {
      if (!box.isConnected || box.hidden || !sheet.classList.contains('open')) { audio.pause(); audio.loop = false; return; }
      const t = audio.currentTime + off, i = Math.min(btns.length - 1, findActiveLine(lines, t));
      if (i !== cur) { if (cur >= 0) btns[cur].classList.remove('cur'); cur = i; if (i >= 0) { btns[i].classList.add('cur'); ls.scrollTop = btns[i].offsetTop - ls.clientHeight / 2;   /* solo la lista: scrollIntoView movía toda la hoja */ } }
      requestAnimationFrame(loop);
    }; requestAnimationFrame(loop);
    const end = () => { audio.pause(); audio.loop = false; box.hidden = true; paintDraft(); };
    box.querySelector('#nsSyncOk').addEventListener('click', () => { if (touched) sg.off = off.toFixed(1); end(); });
    box.querySelector('#nsSyncNo').addEventListener('click', () => { touched = false; delete sg.off; end(); });
  }

  /* ---------- Publicar / eliminar ---------- */
  async function publish() {
    const body = draft.body.trim().slice(0, MAX); let song = draft.song || null;
    const media = draft.media && mediaOk(draft.media) ? cleanMedia(draft.media) : null;
    const clip = goodClip(draft.clip) ? draft.clip : null;
    if (!body && !song && !media && !clip) { toast('Escribe algo, añade una canción o un sticker'); return; }
    stopAudio(); audio.loop = false; const btn = sheet.querySelector('#nsShare'); btn.disabled = true;
    if (draft.syncP && draft.sync && draft.sync.state === 'run') { btn.textContent = 'Sincronizando la letra…'; await Promise.race([draft.syncP, new Promise((r) => setTimeout(r, 12000))]); btn.textContent = 'Compartir'; song = draft.song || null; }
    try {
      if (B && B.enabled) {
        /* Servidores sin migracion32.sql rechazan `off`; sin migracion36.sql rechazan `media`. En ambos casos se publica igual, sin esa parte, y se dice por qué. */
        const send = (sg, md) => { const p = { body: body || null, song: sg }; if (md) p.media = md; else if (mine && mine.media) p.media = null; if (clip) p.clip = clip; else if (mine && mine.clip) p.clip = null; return B.setNote(p); };
        let sg = song, md = media;
        for (let k = 0; ; k++) {
          try { await send(sg, md); break; }
          catch (e) {
            const m = String((e && e.message) || ''); if (k >= 2) throw e;
            if (sg && sg.off !== undefined && /Canción no válida/i.test(m)) { sg = Object.assign({}, sg); delete sg.off; toast('Nota publicada SIN letra animada: falta ejecutar migracion32.sql en Supabase'); continue; }
            if (md && /Sticker o GIF no válido|media|schema cache/i.test(m)) {
              const falta = !/Sticker o GIF no válido/i.test(m);      // «no válido» = el servidor SÍ tiene la migración y rechazó el enlace; si no, falta la columna
              if (!body && !sg) throw new Error(falta ? 'Falta ejecutar migracion36.sql en Supabase para publicar stickers y GIF' : 'Ese sticker o GIF no es válido');
              md = null; toast(falta ? 'Nota publicada SIN el ' + mediaName(media) + ': falta ejecutar migracion36.sql en Supabase' : 'Nota publicada sin el ' + mediaName(media) + ' (no es válido)'); continue;
            }
            throw e;
          }
        }
      }
      else writeLocal({ body: body || null, song, media, clip, created_at: new Date().toISOString() });
      if (clip && B && B.enabled && B.clipCol && !B.clipCol()) toast('Nota publicada SIN música: falta ejecutar migracion41.sql en Supabase');
      if (song && song.off !== undefined && song.id && B && B.enabled && B.songSyncVote && window.svAutoSync) {     // un ajuste manual es el mejor dato: se guarda junto a lo que calculó la app
        const auto = draft.syncInfo ? draft.syncInfo.auto : null, mv = parseFloat(song.off);
        if (auto === null || Math.abs(mv - auto) > 0.15) B.songSyncVote({ track_id: song.id, preview_key: window.svAutoSync.previewKey(song.preview), off: mv, method: 'manual', auto_off: auto }).catch(() => {});
      }
      closeUi(); await refresh(); showAppToast('Nota compartida');
    } catch (e) {
      const m = String((e && e.message) || '');
      toast(/permiso para hacer eso|row-level security/i.test(m) ? 'No se pudo publicar la nota. Si solo te pasa a ti: falta ejecutar migracion38.sql en Supabase (una nota tuya ya caducada la bloquea)' : (m || 'No se pudo compartir la nota')); btn.disabled = false;
    }
  }
  async function removeNote() {
    try { if (B && B.enabled) await B.deleteNote(); else writeLocal(null); mine = null; closeUi(); await refresh(); showAppToast('Nota eliminada'); }
    catch (e) { toast(e.message || 'No se pudo eliminar la nota'); }
  }

  /* ---------- Visor a pantalla completa: carrusel de notas, la música suena sola, reacciones y respuesta ---------- */
  let nv = null, nvOpen = false, nvList = [], nvIdx = -1;
  /* Animaciones con la API de animaciones del navegador: a diferencia de las CSS, el modo ligero (que fuerza duración 0 a todo) no las
     anula. Son solo transform/opacity (baratas). Se respeta «reducir movimiento». */
  const mqReduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)'), noMotion = () => !!(mqReduce && mqReduce.matches);   // se consulta EN VIVO (el sistema puede cambiarlo con la app abierta)
  const pop = (el, kf, o) => (noMotion() || !el || !el.animate ? null : el.animate(kf, Object.assign({ fill: 'backwards' }, o)));
  const EASE = 'cubic-bezier(.2,.9,.25,1)';
  const hue = (str) => { let h = 0; for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 360; return h; };
  const REACTIONS = ['😮', '😂', '😢', '🔥'];
  function nvSlideHtml(n, i) {
    const a = n.author, sg = n.song, md = goodMedia(n), art = sg && !md ? artUrl(sg, 600) : '';   // con sticker/GIF, ese ocupa el lugar de la carátula
    return '<div class="nv-slide" data-i="' + i + '"><div class="nv-card' + (art ? '' : ' plain') + (md ? ' has-media' : '') + '">' +
      (art ? '<img class="nv-art" draggable="false" src="' + esc(art) + '" alt="">' : '') +
      (sg && (sg.preview || sg.id) ? '<button type="button" class="nv-pp ns-play" aria-label="Pausar o reproducir"></button>' : '') +
      (md ? '<div class="nv-media ' + md.k + '"><img draggable="false" alt="" src="' + esc(md.u) + '"></div>' : '') +
      (n.body ? '<div class="nv-txt' + (art || md ? '' : ' big') + '">' + esc(n.body) + '</div>' : '') +
      '<div class="nv-ly" aria-live="off"></div>' + (sg ? '<div class="nv-lyhint" hidden></div>' : '') + (!sg && goodClip(n.clip) ? '<div class="nv-clip"></div>' : '') +
      '<img class="nv-av" draggable="false" src="' + esc(a.avatar_url || 'source/imgs/user-default.png') + '" alt="">' +
      (sg ? '<div class="nv-chip"><b>' + esc(sg.title) + '</b><small>' + esc(sg.artist) + '</small></div>' : '') +
      '</div></div>';
  }
  /* Letra animada estilo Instagram: TODAS las líneas existen en una columna y la «cámara» se desplaza suavemente hasta la línea actual
     (posición continua `pos` que persigue a la línea objetivo con amortiguación exponencial). Cada línea recibe posición, opacidad y escala
     según su distancia a `pos`; la actual se rellena de izquierda a derecha según avanza la voz. Un único bucle rAF, solo mientras suena o
     mientras la cámara se mueve, y solo se tocan las ~8 líneas visibles. Todo es transform/opacity y se calcula en JS, así que también
     funciona en modo ligero (que anula las animaciones CSS). */
  let ly = null, lyAbort = null;
  const OP_AFTER = [1, .5, .3, .14, 0], OP_BEFORE = [1, .26, .08, 0], LY_GAP = 10;
  const curve = (arr, x) => { const i = Math.min(arr.length - 1, Math.floor(x)), f = x - i; return i >= arr.length - 1 ? arr[arr.length - 1] : arr[i] + (arr[i + 1] - arr[i]) * f; };
  /* UN solo rAF por visor: lyStop lo cancela SIEMPRE antes de empezar otra letra, al cambiar de nota y al cerrar el visor (y desconecta el ResizeObserver). */
  function lyStop() { if (window.SvMusicPlayer) window.SvMusicPlayer.stop(); if (ly) { cancelAnimationFrame(ly.raf); if (ly.ro) { ly.ro.disconnect(); ly.ro = null; } ly = null; } }
  /* Medición de alturas (las líneas largas ocupan varias filas): al montar y cuando cambia el tamaño/orientación, NUNCA dentro del rAF. */
  function lyMeasure(L) {
    const Y = []; let acc = 0; L.els.forEach((el) => { Y.push(acc); acc += el.offsetHeight + LY_GAP; }); Y.push(acc);
    L.Y = Y; L.H = L.host.clientHeight || 130; L.w = L.host.clientWidth; L.anchor = L.H * 0.34;
  }
  const lyWordHtml = (w) => '<span class="ly-word">' + esc(w.text) + '</span>';
  function lyStart(card, lines, off) {
    lyStop(); const host = card.querySelector('.nv-ly'); if (!host) return;
    host.innerHTML = '<div class="ly-stage"></div>'; const stage = host.firstElementChild;
    /* Línea con palabras REALES (Enhanced LRC) → una pieza por palabra; el resto → texto base + capa iluminada que se revela (karaoke visual estimado por línea) */
    stage.innerHTML = lines.map((l) => l.words
      ? '<div class="ly wd"><span class="b">' + l.words.map(lyWordHtml).join(' ') + '</span></div>'
      : '<div class="ly"><span class="b">' + esc(l.x) + '</span><span class="t" aria-hidden="true">' + esc(l.x) + '</span></div>').join('');
    card.classList.add('ly-on');
    const els = Array.from(stage.children);
    ly = { lines, off, host, card, els, Y: [], H: 130, w: 0, anchor: 44, idx: -2, pos: -1, raf: 0, last: 0, p: -1, cur: null, shown: [], dirty: true, pulse: 0, wa: -2, ro: null };
    lyMeasure(ly);
    if (window.ResizeObserver) { const L = ly; L.ro = new ResizeObserver(() => { if (ly !== L || (L.host.clientWidth === L.w && L.host.clientHeight === L.H)) return; lyMeasure(L); lyLayout(); }); L.ro.observe(host); }
    if (document.fonts && document.fonts.ready) { const L = ly; document.fonts.ready.then(() => { if (ly === L) { lyMeasure(L); lyLayout(); } }); }   // la tipografía puede cambiar las alturas al terminar de cargar
    pop(host, [{ opacity: 0, transform: 'translateY(14px)' }], { duration: 450, easing: EASE });
    lyLoop();
  }
  function lyLayout() {
    const L = ly, f = Math.max(0, Math.min(L.els.length - 1, Math.floor(L.pos))), fr = L.pos - f, ypos = L.Y[Math.max(0, f)] + (L.Y[Math.min(L.Y.length - 1, f + 1)] - L.Y[f]) * fr + (L.pos < 0 ? L.pos * 40 : 0);
    const lo = Math.max(0, Math.floor(L.pos) - 3), hi = Math.min(L.els.length - 1, Math.ceil(L.pos) + 4), now = [];
    const u = L.pulse && !noMotion() ? (performance.now() - L.pulse) / 380 : 1;            // entrada de la línea: expansión breve y asentamiento
    for (let i = lo; i <= hi; i++) {
      const d = i - L.pos, el = L.els[i], op = d >= 0 ? curve(OP_AFTER, d) : curve(OP_BEFORE, -d); let sc = 1 - 0.09 * Math.min(1, Math.abs(d));
      if (i === L.idx && u < 1) sc *= 1 + 0.045 * Math.sin(Math.PI * u) * (1 - 0.3 * u);
      if (op <= 0.01) { if (el._on) { el.style.opacity = '0'; el.style.willChange = ''; el._on = false; } continue; }
      el.style.transform = 'translateY(' + (L.Y[i] - ypos + L.anchor).toFixed(1) + 'px) scale(' + sc.toFixed(3) + ')'; el.style.opacity = op.toFixed(3);
      if (!el._on) el.style.willChange = 'transform, opacity';       // solo las líneas visibles se animan
      el._on = true; now.push(i);
    }
    L.shown.forEach((i) => { if (now.indexOf(i) < 0) { L.els[i].style.opacity = '0'; L.els[i].style.willChange = ''; L.els[i]._on = false; } }); L.shown = now;
  }
  /* Palabras con marcas reales: solo se tocan las clases de la línea actual y solo cuando cambia la palabra activa (índice por búsqueda binaria, no un recorrido por frame) */
  function lyWords(L, i, t) {
    const w = i >= 0 ? L.lines[i].words : null; if (!w) return; const el = L.els[i], nodes = el._w || (el._w = Array.from(el.querySelectorAll('.ly-word')));
    const a = findActiveWord(w, t), act = a >= 0 && t < w[a].end ? a : -1, done = a >= 0 && act < 0 ? a + 1 : (act >= 0 ? act : 0), key = act * 1000 + done;
    if (key === L.wa) return; L.wa = key;
    nodes.forEach((n, k) => { n.classList.toggle('is-active', k === act); n.classList.toggle('is-done', k < done); });
  }
  /* Entrada de las palabras de una línea (Web Animations API): escalonada y limitada a 14 palabras; con movimiento reducido no se anima */
  function lyWordsIn(el) {
    if (noMotion() || !el.animate) return;
    (el._w || (el._w = Array.from(el.querySelectorAll('.ly-word')))).slice(0, 14).forEach((n, k) => n.animate([{ opacity: 0, transform: 'translateY(9px) scale(.94)' }, { opacity: 1, transform: 'translateY(-2px) scale(1.06)', offset: .65 }, { opacity: 1, transform: 'translateY(0) scale(1)' }], { duration: 360, delay: k * 28, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' }));
  }
  function lyLoop(ts) {
    if (!ly) return; const L = ly, playing = !audio.paused;
    const t = audio.currentTime + L.off, lines = L.lines; let i = L.idx;
    if (playing || L.dirty) {            // `dirty`: seeking/seeked/pause/ended o la primera pasada → recalcular desde el tiempo REAL del audio aunque esté en pausa
      L.dirty = false;
      if (!(i >= 0 && i < lines.length && lines[i].t <= t && (i + 1 >= lines.length || lines[i + 1].t > t))) i = findActiveLine(lines, t);
      if (i !== L.idx) {
        if (L.curEl) L.curEl.classList.remove('cur'); const prevEl = L.idx >= 0 ? L.els[L.idx] : null; if (prevEl && prevEl._w) prevEl._w.forEach((n) => n.classList.remove('is-active', 'is-done'));
        L.idx = i; L.p = -1; L.wa = -2; const el = i >= 0 ? L.els[i] : null; L.curEl = el; L.cur = el ? el.querySelector('.t') : null; if (el) { el.classList.add('cur'); L.pulse = performance.now(); if (lines[i].words) lyWordsIn(el); }
        if (Math.abs(i - L.pos) > 4) L.pos = i;                                  // salto grande (bucle del preview, scrubbing): sin recorrido largo
      }
      if (L.cur) {                         // karaoke visual ESTIMADO entre este timestamp y el siguiente (no es alineación por palabra)
        const span = Math.max(0.3, Math.min((i + 1 < lines.length ? lines[i + 1].t : lines[i].t + 4) - lines[i].t, 6)), q = Math.round(Math.max(0, Math.min(1, (t - lines[i].t) / span)) * 100);
        if (q !== L.p) { L.p = q; L.cur.style.setProperty('--p', q + '%'); }
      } else if (i >= 0) lyWords(L, i, t);
    }
    const now = ts || performance.now(), dt = L.last ? Math.max(0.001, Math.min(0.05, (now - L.last) / 1000)) : 0.016, target = L.idx < 0 ? -0.6 : L.idx; L.last = now;   // las llamadas desde eventos (sin marca de tiempo de rAF) usan performance.now()
    const moving = Math.abs(target - L.pos) > 0.002, pulsing = !noMotion() && L.pulse && performance.now() - L.pulse < 380;
    if (moving && !noMotion()) L.pos += (target - L.pos) * (1 - Math.exp(-dt / 0.11)); else L.pos = target;   // amortiguación exponencial independiente de los FPS (con movimiento reducido: sin recorrido)
    lyLayout();
    if (playing || moving || pulsing) L.raf = requestAnimationFrame(lyLoop); else L.raf = 0;
  }
  /* El audio es el reloj maestro; rAF solo pinta. Estos eventos recalculan el estado desde `audio.currentTime` y reanudan el bucle si estaba parado. */
  const lyKick = () => { if (!ly) return; ly.dirty = true; if (!ly.raf) lyLoop(); };
  audio.addEventListener('playing', () => { if (ly && !ly.raf) lyLoop(); });
  ['seeking', 'seeked', 'pause', 'ended'].forEach((ev) => audio.addEventListener(ev, lyKick));
  audio.addEventListener('timeupdate', () => { if (ly && !ly.raf && !audio.paused) lyLoop(); });   // solo respaldo (p. ej. si el navegador canceló el rAF): nunca es el motor

  /* ---------- Fondo difuminado ----------
     Cada nota tiene un bitmap de 120×120 con su carátula desenfocada (blur moderado) y oscurecida, «horneado» UNA vez en un canvas
     (ctx.filter, no un filtro CSS: el modo ligero los anula). Dos canvas del DOM (A y B) enseñan la nota actual y la siguiente y su
     opacidad sigue el dedo: al deslizar, el fondo se funde con el de la siguiente nota en tiempo real. */
  const BG = 120, BLUR = 5, bgCache = new Map();
  function softDraw(x, im) {
    const r = BLUR;
    if ('filter' in x) { x.filter = 'blur(' + r + 'px) saturate(1.25)'; x.drawImage(im, -r * 2, -r * 2, BG + r * 4, BG + r * 4); x.filter = 'none'; }
    else {                       // sin ctx.filter (Safari antiguo): copias desplazadas con alfa decreciente ≈ desenfoque de caja
      x.drawImage(im, -r, -r, BG + 2 * r, BG + 2 * r);
      [[-r, 0], [r, 0], [0, -r], [0, r], [-r * .7, -r * .7], [r * .7, r * .7], [-r * .7, r * .7], [r * .7, -r * .7]].forEach((o, k) => { x.globalAlpha = 1 / (k + 2); x.drawImage(im, o[0] - r, o[1] - r, BG + 2 * r, BG + 2 * r); });
      x.globalAlpha = 1;
    }
    x.fillStyle = 'rgba(0,0,0,.36)'; x.fillRect(0, 0, BG, BG);
  }
  function bakeBg(i) {
    if (bgCache.has(i)) return bgCache.get(i);
    const n = nvList[i]; if (!n) return null;
    const c = document.createElement('canvas'); c.width = c.height = BG; c._v = 0; const x = c.getContext('2d'), h = hue((n.author && n.author.username) || 'x');
    const g = x.createLinearGradient(0, 0, BG, BG); g.addColorStop(0, 'hsl(' + h + ',65%,34%)'); g.addColorStop(1, 'hsl(' + ((h + 50) % 360) + ',70%,14%)'); x.fillStyle = g; x.fillRect(0, 0, BG, BG);
    bgCache.set(i, c);
    const art = n.song ? artUrl(n.song, 600) : '';
    if (art) { const im = new Image(); im.onload = () => { try { softDraw(x, im); c._v++; bgFollow(); } catch (e) { /* sin canvas */ } }; im.src = art; }
    return c;
  }
  let bgPos = 0;
  function bgFollow(pos) {
    if (!nv || !nvOpen) return; if (pos !== undefined) bgPos = pos;
    const A = nv.querySelector('.nv-bgA'), B = nv.querySelector('.nv-bgB'); if (!A) return;
    const n = nvList.length, i0 = Math.max(0, Math.min(n - 1, Math.floor(bgPos))), i1 = Math.min(n - 1, i0 + 1), f = i1 === i0 ? 0 : Math.min(1, Math.max(0, bgPos - i0));
    [[A, i0], [B, i1]].forEach(([cv, k]) => { const src = bakeBg(k); if (src && (cv._i !== k || cv._v !== src._v)) { cv.getContext('2d').drawImage(src, 0, 0); cv._i = k; cv._v = src._v; } });
    bakeBg(Math.max(0, i0 - 1)); bakeBg(Math.min(n - 1, i1 + 1));
    B.style.opacity = String(f);
    // escala/opacidad de cada tarjeta según su distancia al centro (guiado por el dedo, no por transiciones CSS)
    nv.querySelectorAll('.nv-slide').forEach((el, k) => { const d = Math.min(1, Math.abs(bgPos - k)); if (d >= 1 && el._far) return; el._far = d >= 1; el.style.transform = 'scale(' + (1 - 0.14 * d).toFixed(3) + ')'; el.style.opacity = (1 - 0.45 * d).toFixed(3); });
  }

  /* ---------- Gestos: deslizar en cualquier parte cambia de nota, hacia abajo cierra, doble toque da me gusta ---------- */
  function nvBurst(x, y) {
    const b = document.createElement('div'); b.className = 'nv-burst'; b.style.left = x + 'px'; b.style.top = y + 'px'; b.innerHTML = SVG_HEART; nv.appendChild(b);
    const a = pop(b, [{ opacity: 0, transform: 'translate(-50%,-50%) scale(.3)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1.25)', offset: .35 }, { opacity: 1, transform: 'translate(-50%,-60%) scale(1)', offset: .7 }, { opacity: 0, transform: 'translate(-50%,-120%) scale(1)' }], { duration: 850, easing: 'ease-out' });
    if (a) a.onfinish = () => b.remove(); else setTimeout(() => b.remove(), 50);
  }
  /* Me gusta de una nota: se guarda en el servidor y la persona dueña recibe una NOTIFICACIÓN. No se envía ningún mensaje. */
  function nvPaintHeart() { const h = nv && nv.querySelector('#nvHeart'), n = nvList[nvIdx]; if (h && n && !h.classList.contains('send')) h.classList.toggle('on', !!n.liked); }
  function nvSetLike(n, on) {
    if (!n || !n.author || !!n.liked === on) return; n.liked = on; nvPaintHeart();
    if (B && B.enabled) B.setNoteLike(n.author.id, on).catch((e) => { n.liked = !on; nvPaintHeart(); toast(/relation|does not exist|violates|policy/i.test(String(e && e.message)) ? 'No se pudo guardar el me gusta: falta ejecutar migracion33.sql en Supabase' : (e.message || 'No se pudo guardar el me gusta')); });
  }
  function nvLike(x, y) {     // doble toque: solo da me gusta (nunca lo quita)
    if (!nv || nvIdx < 0) return; nvBurst(x == null ? innerWidth / 2 : x, y == null ? innerHeight * 0.38 : y); nvSetLike(nvList[nvIdx], true);
  }
  let drag = false, closeAnim = null;
  function bindGestures() {
    let g = null, last = null, blockUntil = 0;
    const track = () => nv.querySelector('#nvTrack'), slideW = () => { const t = track(); return t && t.firstElementChild ? t.firstElementChild.getBoundingClientRect().width + 16 : 1; };
    const go = (d) => { const t = track(); if (t) t.scrollTo({ left: Math.max(0, Math.min(nvList.length - 1, nvIdx + d)) * slideW(), behavior: 'smooth' }); };
    nv.addEventListener('pointerdown', (e) => {
      if (e.target.closest('input')) { g = null; return; }
      g = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, mode: '', dy: 0, inTrack: !!e.target.closest('.nv-track'), onCtl: !!e.target.closest('button,a') };
    });
    nv.addEventListener('pointermove', (e) => {
      if (!g || e.pointerId !== g.id) return; const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (!g.mode) { if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) g.mode = 'h'; else if (dy > 10 && Math.abs(dy) > Math.abs(dx)) g.mode = 'v'; else return; }
      if (g.mode === 'v') { g.dy = Math.max(0, dy); nv.style.transform = 'translateY(' + g.dy + 'px) scale(' + (1 - g.dy / 1600).toFixed(3) + ')'; nv.style.opacity = String(Math.max(.35, 1 - g.dy / 700)); nv.style.borderRadius = Math.min(36, g.dy / 4) + 'px'; }
    });
    const reset = () => { nv.style.transform = ''; nv.style.opacity = ''; nv.style.borderRadius = ''; };
    nv.addEventListener('pointerup', (e) => {
      if (!g || e.pointerId !== g.id) return; const gg = g; g = null;
      const dx = e.clientX - gg.x, dt = performance.now() - gg.t;
      if (gg.mode) blockUntil = performance.now() + 350;          // tras un deslizamiento, el «click» que genera el navegador se ignora
      if (gg.mode === 'v') {
        if (gg.dy > 120 || gg.dy / dt > 0.6) { drag = true; closeTopNavView(); }
        else { pop(nv, [{ transform: nv.style.transform, opacity: nv.style.opacity }, { transform: 'none', opacity: 1 }], { duration: 260, easing: EASE, fill: 'none' }); reset(); }
      } else if (gg.mode === 'h') { if (!gg.inTrack && Math.abs(dx) > 40) go(dx < 0 ? 1 : -1); }
      else if (!gg.onCtl) {                                       // toque en zona libre: ¿doble toque = me gusta?
        const now = performance.now();
        if (last && now - last.t < 320 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 40) { last = null; nvLike(e.clientX, e.clientY); }
        else last = { t: now, x: e.clientX, y: e.clientY };
      }
    });
    nv.addEventListener('pointercancel', (e) => { if (g && e.pointerId === g.id) { if (g.mode === 'v') reset(); g = null; } });
    nv.addEventListener('click', (e) => { if (performance.now() < blockUntil) { e.stopPropagation(); e.preventDefault(); } }, true);
  }

  function openViewer(n, originEl) {
    if (!n || !n.author) return; const start = others.indexOf(n); if (start < 0) return;
    if (!nv) { nv = document.createElement('div'); nv.className = 'nv'; nv.setAttribute('role', 'dialog'); document.body.appendChild(nv); bindGestures(); }
    if (closeAnim) { closeAnim.cancel(); closeAnim = null; clearTimeout(closeTimer); }
    nv.style.transform = nv.style.opacity = nv.style.borderRadius = ''; nv.classList.remove('closing'); drag = false;
    nvList = others.slice(); nvIdx = -1; bgCache.clear(); bgPos = start;
    nv.innerHTML =
      '<div class="nv-bg"><canvas class="nv-bgA" width="' + BG + '" height="' + BG + '"></canvas><canvas class="nv-bgB" width="' + BG + '" height="' + BG + '"></canvas></div><div class="nv-shade"></div>' +
      '<div class="nv-top"><button type="button" class="nv-x" aria-label="Cerrar">×</button><div class="nv-who" id="nvWho"></div></div>' +
      '<div class="nv-track" id="nvTrack">' + nvList.map(nvSlideHtml).join('') + '</div>' +
      '<a class="ns-apple nv-apple" id="nvApple" target="_blank" rel="noopener noreferrer" aria-label="Escuchar en Apple Music" hidden><img src="source/imgs/apple-music-badge.svg" alt="Escuchar en Apple Music" width="105" height="41" loading="lazy"></a>' +
      '<div class="nv-react" id="nvReact">' + REACTIONS.map((r) => '<button type="button" data-r="' + r + '" aria-label="Reaccionar ' + r + '">' + r + '</button>').join('') +
      '<button type="button" class="more" id="nvMore" aria-label="Escribir respuesta">+</button></div>' +
      '<div class="nv-reply"><input type="text" id="nvReply" maxlength="500" autocomplete="off"><button type="button" class="nv-heart" id="nvHeart" aria-label="Me gusta"></button></div>';
    nv.querySelectorAll('.nv-slide').forEach((sl) => { const h = sl.querySelector('.nv-clip'), n = nvList[Number(sl.dataset.i)]; if (h && n && window.SvMusica) h.appendChild(window.SvMusica.chip(n.clip, { ctx: 'note', owner: h, lyricStyle: 'enfoque' })); });   // v85
    // Animación «punch»: el visor sale desde la nota que tocaste
    const o = originEl && originEl.getBoundingClientRect ? originEl.getBoundingClientRect() : null;
    nv.style.transformOrigin = o ? (o.left + o.width / 2) + 'px ' + (o.top + o.height / 2) + 'px' : '50% 60%';
    nv.classList.add('open'); audio.loop = true;
    pop(nv, [{ transform: 'scale(.05)', opacity: 0, borderRadius: '60px' }, { transform: 'scale(1.035)', opacity: 1, borderRadius: '28px', offset: .72 }, { transform: 'none', opacity: 1, borderRadius: '0px' }], { duration: 520, easing: EASE, fill: 'none' });
    if (!nvOpen) { nvOpen = true; pushNavView(closeViewer); }
    const track = nv.querySelector('#nvTrack'), slideW = () => (track.firstElementChild ? track.firstElementChild.getBoundingClientRect().width + 16 : 1);
    nv.querySelector('.nv-x').addEventListener('click', () => closeTopNavView());
    track.addEventListener('click', (e) => { const pp = e.target.closest('.nv-pp'); if (pp) togglePreview(pp, nvList[+pp.closest('.nv-slide').dataset.i].song); });
    let raf = 0; track.addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { const pos = track.scrollLeft / slideW(); bgFollow(pos); nvActivate(Math.round(pos)); }); });
    nv.querySelector('#nvReact').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.id === 'nvMore') nv.querySelector('#nvReply').focus(); else { pop(b, [{ transform: 'scale(1)' }, { transform: 'scale(1.35)' }, { transform: 'scale(1)' }], { duration: 420, fill: 'none' }); nvSend('Reaccionó a tu nota «%ref%» con ' + b.dataset.r, '¡Reacción enviada!'); }
    });
    const inp = nv.querySelector('#nvReply'), heart = nv.querySelector('#nvHeart');
    heart.innerHTML = SVG_HEART;
    const reply = () => { const t = inp.value.trim(); if (t && nvSend('Respondió a tu nota «%ref%»: ' + t, 'Respuesta enviada')) { inp.value = ''; inp.dispatchEvent(new Event('input')); } };
    inp.addEventListener('input', () => { const has = !!inp.value.trim(); heart.innerHTML = has ? SVG_SEND : SVG_HEART; heart.classList.toggle('send', has); heart.setAttribute('aria-label', has ? 'Enviar respuesta' : 'Me gusta'); nvPaintHeart(); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') reply(); });
    heart.addEventListener('click', () => { if (inp.value.trim()) { reply(); return; } const n = nvList[nvIdx]; if (!n) return; pop(heart, [{ transform: 'scale(1)' }, { transform: 'scale(1.35)' }, { transform: 'scale(1)' }], { duration: 420, fill: 'none' }); if (!n.liked) nvBurst(innerWidth / 2, innerHeight * 0.38); nvSetLike(n, !n.liked); });
    track.scrollLeft = start * slideW(); bgFollow(start); nvActivate(start);
  }
  /* Activa una nota del carrusel: nombre, insignia, música y letra */
  /* Letra del visor. Orden: desfase guardado en la nota → desfase ya calculado en este dispositivo → sincronización automática aquí.
     Si nada de eso es posible se dice por qué (antes la letra simplemente no aparecía y no había forma de saber la causa). */
  const OFFC_KEY = 'socialinv_lyoff_v1';
  const offCache = { get(id) { try { const m = JSON.parse(localStorage.getItem(OFFC_KEY) || '{}'); return m[id] !== undefined ? m[id] : null; } catch (e) { return null; } },
    set(id, v) { try { const m = JSON.parse(localStorage.getItem(OFFC_KEY) || '{}'); m[id] = v; const k = Object.keys(m); if (k.length > 150) delete m[k[0]]; localStorage.setItem(OFFC_KEY, JSON.stringify(m)); } catch (e) { /* sin acceso */ } } };
  function lyHint(card, text) { const h = card.querySelector('.nv-lyhint'); if (h) { h.textContent = text; h.hidden = !text; } }
  async function lyBegin(i, card, sg) {
    if (lyAbort) lyAbort.abort(); const ac = lyAbort = new AbortController();      // una nota nueva cancela las peticiones y el análisis de la anterior
    const alive = () => nvIdx === i && nv && nvOpen && !ac.signal.aborted;
    const L = await fetchLyrics(sg, ac.signal); if (!alive()) return;
    if (!L.synced.length) { lyHint(card, 'Esta canción no tiene letra sincronizada'); return; }
    const key = sg.id || (sg.title + '|' + sg.artist); let off = OFF_OK.test(sg.off || '') ? normalizeOffset(sg.off) : null;
    if (off === null) { off = normalizeOffset(offCache.get(key)); }
    if (off === null) {
      if (!sg.preview || !window.svAutoSync) { lyHint(card, 'Letra sin sincronizar'); return; }
      lyHint(card, 'Sincronizando la letra…'); const r = await window.svAutoSync.pipeline(sg, L.synced, { B, asr: false, signal: ac.signal }); if (!alive()) return;
      const ro = r.ok ? normalizeOffset(r.off) : null;
      if (!r.ok || ro === null) { lyHint(card, r.reason === 'cors' ? 'Letra no disponible: el navegador no puede analizar el audio' : 'La letra de esta nota no está sincronizada'); return; }
      off = ro; offCache.set(key, off);
    }
    lyHint(card, ''); lyStart(card, L.synced, off);
  }
  function nvActivate(i) {
    i = Math.max(0, Math.min(nvList.length - 1, i)); if (i === nvIdx || !nv) return; nvIdx = i;
    const n = nvList[i], a = n.author, sg = n.song, rel = window.SvSync && SvSync.rel ? SvSync.rel(n.created_at) : '';
    const slides = nv.querySelectorAll('.nv-slide'), card = slides[i].querySelector('.nv-card');
    slides.forEach((el, k) => el.classList.toggle('active', k === i));
    const who = nv.querySelector('#nvWho'); who.textContent = (a.display_name || a.username) + (rel ? ' · ' + rel : '');
    pop(who, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: EASE });
    pop(card, [{ transform: 'scale(.94) translateY(12px)' }, { transform: 'none' }], { duration: 520, easing: EASE });
    const mi = card.querySelector('.nv-media img'); if (mi) pop(mi, [{ transform: 'scale(.35) rotate(-14deg)', opacity: 0 }, { transform: 'scale(1.1) rotate(4deg)', opacity: 1, offset: .6 }, { transform: 'none', opacity: 1 }], { duration: 620, easing: EASE, delay: 120 });
    nv.querySelector('#nvReply').placeholder = 'Responder a ' + (a.display_name || a.username); nvPaintHeart();
    nv.style.setProperty('--nv-h', String(hue(a.username || 'x')));
    const ap = nv.querySelector('#nvApple'), ok = sg && sg.view && VIEW_OK.test(sg.view); ap.hidden = !ok; if (ok) ap.href = sg.view;
    if (lyAbort) { lyAbort.abort(); lyAbort = null; }
    lyStop(); nv.querySelectorAll('.nv-card').forEach((c) => { c.classList.remove('ly-on'); const h = c.querySelector('.nv-ly'); if (h) h.innerHTML = ''; });
    stopAudio(); const pp = card.querySelector('.nv-pp');
    nv.querySelectorAll('.nv-pp').forEach((b) => { b.innerHTML = SVG_PLAY; });
    if (pp && sg) togglePreview(pp, sg, true);
    lyHint(card, '');
    if (sg) lyBegin(i, card, sg);
  }
  function nvSend(template, okMsg) {
    const n = nvList[nvIdx]; if (!n) return false; const a = n.author;
    if (typeof window.svEnsureUser === 'function') window.svEnsureUser(a);
    if (typeof usersData === 'undefined' || !usersData[a.username]) { toast('No se pudo abrir esa conversación'); return false; }
    const ref = (n.body || (n.song ? n.song.title : '') || (goodMedia(n) ? mediaName(n.media) : '')).slice(0, 40);
    getOrCreateConversation(a.username).push({ from: myUsername, text: template.replace('%ref%', ref), time: 'Ahora', fullTime: nowFull() });
    if (typeof window.svRenderChatList === 'function') window.svRenderChatList();
    showAppToast(esc(okMsg) + ' · <b>@' + esc(a.username) + '</b>'); return true;
  }
  let closeTimer = 0;
  function closeViewer() {
    if (lyAbort) { lyAbort.abort(); lyAbort = null; }
    lyStop(); stopAudio(); audio.loop = false; nvOpen = false; bgPos = 0; if (!nv) return;
    const el = nv, finish = () => { clearTimeout(closeTimer); if (closeAnim) { closeAnim.cancel(); closeAnim = null; }   /* fill:'forwards' dejaría el visor encogido para siempre */ if (!nvOpen) { el.classList.remove('open', 'closing'); el.style.transform = el.style.opacity = el.style.borderRadius = ''; el.innerHTML = ''; } };
    el.classList.add('closing');
    if (noMotion() || !el.animate) { finish(); return; }
    if (drag) closeAnim = el.animate([{ transform: el.style.transform || 'none', opacity: el.style.opacity || 1 }, { transform: 'translateY(' + innerHeight + 'px) scale(.85)', opacity: 0 }], { duration: 240, easing: 'ease-in', fill: 'forwards' });
    else {   // vuelve a la nota de la que salió
      const it = row.querySelector('.nt-item[data-i="' + nvIdx + '"]'), o = it ? it.getBoundingClientRect() : null;
      if (o) el.style.transformOrigin = (o.left + o.width / 2) + 'px ' + (o.top + o.height / 2) + 'px';
      closeAnim = el.animate([{ transform: 'none', opacity: 1, borderRadius: '0px' }, { transform: 'scale(.05)', opacity: 0, borderRadius: '60px' }], { duration: 300, easing: 'cubic-bezier(.5,0,.9,.4)', fill: 'forwards' });
    }
    closeAnim.onfinish = finish; closeTimer = setTimeout(finish, 450);
  }

  /* ---------- Arranque: al abrir Mensajes y cada minuto mientras se ve ---------- */
  const open0 = window.openMessenger;
  if (typeof open0 === 'function') window.openMessenger = function () { const r = open0.apply(this, arguments); refresh(); return r; };
  setInterval(() => { if (typeof getCurrentMainView === 'function' && getCurrentMainView() === 'messenger' && !isOpen && !nvOpen) refresh(); }, 60000);
  window.svNotes = { refresh, audio, _lyStart: (lines, off) => { const c = nv && nv.querySelector('.nv-slide.active .nv-card'); if (c) lyStart(c, lines, off); }, _ly: () => (ly ? { raf: ly.raf, idx: ly.idx, pos: ly.pos, n: ly.els.length, H: ly.H, w: ly.w, off: ly.off, ro: !!ly.ro } : null) };   // `audio` y `_ly` se exponen para las pruebas del navegador
  render(); refresh();
})();
