/* =====================================================
   37 — Notas al estilo Instagram en la bandeja de mensajes (v64)
   · Una nota por persona: texto ≤ 60 caracteres y/o una canción. Caduca a las 24 h. La ven quienes te siguen.
   · Música: API de búsqueda de iTunes (gratuita, sin clave) → título, artista, carátula y preview de 30 s.
   · Letras: LRCLIB (gratuita, sin clave) → la persona elige UN verso que pasa a ser el texto de la nota. La letra no se guarda.
   · Servidor: tabla `notes` (migracion30.sql). Sin backend la nota queda solo en este dispositivo.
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

  let mine = null, others = [];

  const OFF_OK = /^-?[0-9]{1,4}(\.[0-9])?$/;   // desfase (segundos) entre el preview y la letra; lo fija quien crea la nota
  const SVG_HEART = '<svg viewBox="0 0 24 24"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z"/></svg>';   // el mismo de las historias
  const SVG_SEND = '<svg viewBox="0 0 24 24"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>';        // ídem

  /* ---------- Letras sincronizadas (LRCLIB). Solo se piden y se muestran; nunca se guardan en la base de datos ---------- */
  const lyrCache = new Map();
  function parseLrc(txt) {
    const out = [];
    String(txt || '').split(/\r?\n/).forEach((raw) => { const m = /^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/.exec(raw.trim()); if (m && m[3] && m[3].length <= 140) out.push({ t: (+m[1]) * 60 + (+m[2]), x: m[3].trim() }); });
    return out.sort((a, b) => a.t - b.t);
  }
  async function fetchLyrics(song) {
    const key = (song.id || '') + '|' + song.title + '|' + song.artist; if (lyrCache.has(key)) return lyrCache.get(key);
    const out = { synced: [], plain: [] };
    try {
      const r = await fetch('https://lrclib.net/api/search?track_name=' + encodeURIComponent(song.title) + '&artist_name=' + encodeURIComponent(song.artist));
      if (!r.ok) return out;
      const arr = (await r.json()) || [], hit = arr.find((x) => x && x.syncedLyrics) || arr.find((x) => x && x.plainLyrics);
      if (hit) {
        out.synced = parseLrc(hit.syncedLyrics);
        const src = out.synced.length ? out.synced.map((l) => l.x) : String(hit.plainLyrics || '').split(/\r?\n/).map((l) => l.trim());
        out.plain = Array.from(new Set(src.filter((l) => l.length >= 4 && l.length <= 120 && !/^\[.*\]$/.test(l)))).slice(0, 60);
      }
    } catch (e) { return out; }          // un fallo de red no se guarda en la caché: se reintenta la próxima vez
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
  function bubbleHtml(n) {
    const song = n && n.song;
    const txt = n && n.body ? esc(n.body) : (song ? esc(song.title) : '');
    return '<div class="nt-bubble' + (song ? ' has-song' : '') + '">' + (song ? '<i class="nt-ico">' + SVG_NOTE + '</i>' : '') + '<span>' + txt + '</span></div>';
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
      } catch (e) { mine = mine || readLocal(); }
    } else { mine = readLocal(); others = []; }
    render();
  }
  row.addEventListener('click', (e) => {
    const it = e.target.closest('.nt-item'); if (!it) return;
    if (it.dataset.act === 'mine') openEditor(); else openViewer(others[+it.dataset.i]);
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
  let draft = { body: '', song: null };
  function openEditor() {
    ensureSheet(); draft = { body: mine && mine.body || '', song: mine && mine.song ? Object.assign({}, mine.song) : null };
    sheet.innerHTML =
      '<div class="ns-handle"></div><h3>Tu nota</h3>' +
      '<div class="ns-preview" id="nsPreview"></div>' +
      '<div class="ns-field"><textarea id="nsText" rows="2" maxlength="' + MAX + '" placeholder="Comparte lo que piensas…"></textarea><span class="ns-count" id="nsCount"></span></div>' +
      '<div id="nsSongBox"></div>' +
      '<button type="button" class="ns-btn ghost" id="nsMusicBtn">' + SVG_NOTE + '<span>Añadir música</span></button>' +
      '<div class="ns-music" id="nsMusic" hidden></div>' +
      '<p class="ns-hint">Tu nota la ven durante 24 h las personas que te siguen.</p>' +
      '<button type="button" class="ns-btn primary" id="nsShare">Compartir</button>' +
      (mine ? '<button type="button" class="ns-btn danger" id="nsDelete">Eliminar nota</button>' : '') +
      '<p class="ns-credit">Música: iTunes Search · Letras: LRCLIB</p>';
    const ta = sheet.querySelector('#nsText'); ta.value = draft.body;
    ta.addEventListener('input', () => { draft.body = ta.value.slice(0, MAX); paintDraft(); });
    sheet.querySelector('#nsMusicBtn').addEventListener('click', toggleMusic);
    sheet.querySelector('#nsShare').addEventListener('click', publish);
    const del = sheet.querySelector('#nsDelete'); if (del) del.addEventListener('click', removeNote);
    paintDraft(); showSheet();
  }
  function paintDraft() {
    sheet.querySelector('#nsPreview').innerHTML = (draft.body || draft.song) ? bubbleHtml(draft) : '<div class="nt-bubble empty"><span>Vista previa</span></div>';
    sheet.querySelector('#nsCount').textContent = draft.body.length + '/' + MAX;
    const box = sheet.querySelector('#nsSongBox');
    if (draft.song) {
      box.innerHTML = songCardHtml(draft.song, true);
      box.querySelector('.ns-play').addEventListener('click', (e) => togglePreview(e.currentTarget, draft.song));
      box.querySelector('.ns-x').addEventListener('click', () => { stopAudio(); draft.song = null; paintDraft(); });
      box.querySelector('.ns-verse').addEventListener('click', () => showLyrics());
      if (draft.song.preview) {
        const sb = document.createElement('button'); sb.type = 'button'; sb.className = 'ns-btn ghost'; sb.id = 'nsSyncBtn';
        sb.textContent = draft.song.off !== undefined ? 'Letra sincronizada ✓ · Ajustar' : 'Sincronizar letra animada';
        sb.addEventListener('click', openSync); box.appendChild(sb);
      }
    } else box.innerHTML = '';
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
        it.querySelector('.ns-pick').addEventListener('click', () => { stopAudio(); draft.song = s; sheet.querySelector('#nsMusic').hidden = true; paintDraft(); showLyrics(true); });
        res.appendChild(it);
      });
    } catch (e) { if (e && e.name === 'AbortError') return; res.innerHTML = '<p class="ns-msg">No se pudo buscar música. Revisa tu conexión</p>'; }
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
      if (L.synced.length && sg.preview) openSync(); }); ls.appendChild(b); });
  }

  /* Sincronizar la letra: el preview de iTunes son 30 s sin indicar de qué punto de la canción salen, así que la persona que crea la nota
     toca la línea que está oyendo; se guarda solo el desfase (`off`, segundos). Quien ve la nota pide la letra a LRCLIB y la anima con ese desfase. */
  async function openSync() {
    const sg = draft.song; if (!sg || !sg.preview) return;
    const box = sheet.querySelector('#nsMusic'); box.hidden = false; box.innerHTML = '<p class="ns-msg">Preparando la letra…</p>';
    const lines = (await fetchLyrics(sg)).synced; if (draft.song !== sg) return;
    if (!lines.length) { box.innerHTML = '<p class="ns-msg">Esta canción no tiene letra sincronizable: la nota se verá sin letra animada</p>'; delete sg.off; paintDraft(); return; }
    let off = sg.off !== undefined ? parseFloat(sg.off) : 0;
    box.innerHTML = '<p class="ns-msg">Toca la línea que estás oyendo ahora. Ajusta con los botones si va adelantada o atrasada</p><div class="ns-lines sync"></div>' +
      '<div class="ns-syncbar"><button type="button" data-d="-0.3" aria-label="Retrasar la letra">−0,3 s</button><b id="nsOff"></b><button type="button" data-d="0.3" aria-label="Adelantar la letra">+0,3 s</button></div>' +
      '<div class="ns-syncbar"><button type="button" class="ok" id="nsSyncOk">Listo</button><button type="button" id="nsSyncNo">Sin letra animada</button></div>';
    const ls = box.querySelector('.ns-lines'), offEl = box.querySelector('#nsOff'), btns = lines.slice(0, 120).map((l, k) => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = l.x; b.addEventListener('click', () => { off = Math.round((l.t - (audio.currentTime - 0.35)) * 10) / 10; showOff(); }); ls.appendChild(b); return b; });
    const showOff = () => { offEl.textContent = 'Desfase ' + off.toFixed(1) + ' s'; }; showOff();
    box.querySelectorAll('.ns-syncbar [data-d]').forEach((b) => b.addEventListener('click', () => { off = Math.round((off + parseFloat(b.dataset.d)) * 10) / 10; showOff(); }));
    stopAudio(); audio.loop = true; audio.src = sg.preview; audio.play().catch(() => toast('No se pudo reproducir la vista previa'));
    let cur = -1;
    const loop = () => {
      if (!box.isConnected || box.hidden || !sheet.classList.contains('open')) { audio.pause(); audio.loop = false; return; }
      const t = audio.currentTime + off; let i = -1; for (let k = 0; k < btns.length && lines[k].t <= t; k++) i = k;
      if (i !== cur) { if (cur >= 0) btns[cur].classList.remove('cur'); cur = i; if (i >= 0) { btns[i].classList.add('cur'); btns[i].scrollIntoView({ block: 'center' }); } }
      requestAnimationFrame(loop);
    }; requestAnimationFrame(loop);
    const end = () => { audio.pause(); audio.loop = false; box.hidden = true; paintDraft(); };
    box.querySelector('#nsSyncOk').addEventListener('click', () => { sg.off = off.toFixed(1); end(); });
    box.querySelector('#nsSyncNo').addEventListener('click', () => { delete sg.off; end(); });
  }

  /* ---------- Publicar / eliminar ---------- */
  async function publish() {
    const body = draft.body.trim().slice(0, MAX), song = draft.song || null;
    if (!body && !song) { toast('Escribe algo o añade una canción'); return; }
    const btn = sheet.querySelector('#nsShare'); btn.disabled = true;
    try {
      if (B && B.enabled) { await B.setNote({ body: body || null, song }); }
      else writeLocal({ body: body || null, song, created_at: new Date().toISOString() });
      closeUi(); await refresh(); showAppToast('Nota compartida');
    } catch (e) { toast(e.message || 'No se pudo compartir la nota'); btn.disabled = false; }
  }
  async function removeNote() {
    try { if (B && B.enabled) await B.deleteNote(); else writeLocal(null); mine = null; closeUi(); await refresh(); showAppToast('Nota eliminada'); }
    catch (e) { toast(e.message || 'No se pudo eliminar la nota'); }
  }

  /* ---------- Visor a pantalla completa: carrusel de notas, la música suena sola, reacciones y respuesta ---------- */
  let nv = null, nvOpen = false, nvList = [], nvIdx = -1;
  const hue = (str) => { let h = 0; for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 360; return h; };
  const REACTIONS = ['😮', '😂', '😢', '🔥'];
  function nvSlideHtml(n, i) {
    const a = n.author, sg = n.song, art = sg ? artUrl(sg, 600) : '';
    return '<div class="nv-slide" data-i="' + i + '"><div class="nv-card' + (art ? '' : ' plain') + '">' +
      (art ? '<img class="nv-art" src="' + esc(art) + '" alt="">' : '') +
      (sg && (sg.preview || sg.id) ? '<button type="button" class="nv-pp ns-play" aria-label="Pausar o reproducir"></button>' : '') +
      (n.body ? '<div class="nv-txt' + (art ? '' : ' big') + '">' + esc(n.body) + '</div>' : '') +
      '<div class="nv-ly" aria-live="off"></div>' +
      '<img class="nv-av" src="' + esc(a.avatar_url || 'source/imgs/user-default.png') + '" alt="">' +
      (sg ? '<div class="nv-chip"><b>' + esc(sg.title) + '</b><small>' + esc(sg.artist) + '</small></div>' : '') +
      '</div></div>';
  }
  /* Letra animada: un solo bucle rAF (solo mientras suena) que avanza un puntero por las líneas; solo toca el DOM al cambiar de línea
     y actualiza una variable CSS (--p) para el relleno tipo karaoke de la línea actual. */
  let ly = null;
  function lyStop() { if (ly) { cancelAnimationFrame(ly.raf); ly = null; } }
  function lyStart(card, lines, off) {
    lyStop(); const host = card.querySelector('.nv-ly'); if (!host) return;
    ly = { lines, off, host, card, idx: -2, raf: 0, p: -1, cur: null }; lyLoop();
  }
  function lyRender(i) {
    const L = ly.lines, mk = (k, c) => (L[k] ? '<div class="ly ' + c + '">' + esc(L[k].x) + '</div>' : '');
    ly.host.innerHTML = mk(i - 1, 'prev') + (i >= 0 ? '<div class="ly cur"><span>' + esc(L[i].x) + '</span></div>' : '') + mk(i + 1, 'next') + mk(i + 2, 'next2');
    ly.cur = ly.host.querySelector('.cur span'); ly.card.classList.toggle('ly-on', i >= 0);
  }
  function lyLoop() {
    if (!ly) return; if (audio.paused) { ly.raf = 0; return; }
    ly.raf = requestAnimationFrame(lyLoop);
    const L = ly.lines, t = audio.currentTime + ly.off; let i = ly.idx;
    if (i < 0 || L[i].t > t) { i = -1; for (let k = 0; k < L.length && L[k].t <= t; k++) i = k; } else while (i + 1 < L.length && L[i + 1].t <= t) i++;
    if (i !== ly.idx) { ly.idx = i; ly.p = -1; lyRender(i); }
    if (i >= 0 && ly.cur) {
      const span = Math.max(0.3, Math.min((i + 1 < L.length ? L[i + 1].t : L[i].t + 4) - L[i].t, 6)), q = Math.round(Math.max(0, Math.min(1, (t - L[i].t) / span)) * 100);
      if (q !== ly.p) { ly.p = q; ly.cur.style.setProperty('--p', q + '%'); }
    }
  }
  audio.addEventListener('playing', () => { if (ly && !ly.raf) lyLoop(); });

  /* Fondo: copia diminuta de la carátula en un canvas (20×20) que el CSS estira = desenfoque sin filtros pesados, también en modo ligero.
     Dos canvas se alternan con fundido cruzado al cambiar de nota. */
  let bgTok = 0;
  function nvPaintBg(art) {
    const cs = nv.querySelectorAll('.nv-bg canvas'), next = cs[0].classList.contains('on') ? cs[1] : cs[0], prev = next === cs[0] ? cs[1] : cs[0], tok = ++bgTok;
    if (!art) { prev.classList.remove('on'); next.classList.remove('on'); return; }
    const im = new Image();
    im.onload = () => {
      if (tok !== bgTok || !nv) return;
      try { const t = document.createElement('canvas'); t.width = t.height = 64; t.getContext('2d').drawImage(im, 0, 0, 64, 64); next.getContext('2d').drawImage(t, 0, 0, 20, 20); } catch (e) { return; }
      next.classList.add('on'); prev.classList.remove('on');
    };
    im.src = art;
  }
  function openViewer(n) {
    if (!n || !n.author) return; const start = others.indexOf(n); if (start < 0) return;
    if (!nv) { nv = document.createElement('div'); nv.className = 'nv'; nv.setAttribute('role', 'dialog'); document.body.appendChild(nv); }
    nvList = others.slice(); nvIdx = -1; bgTok++;
    nv.innerHTML =
      '<div class="nv-bg"><canvas width="20" height="20"></canvas><canvas width="20" height="20"></canvas></div><div class="nv-shade"></div>' +
      '<div class="nv-top"><button type="button" class="nv-x" aria-label="Cerrar">×</button><div class="nv-who" id="nvWho"></div></div>' +
      '<div class="nv-track" id="nvTrack">' + nvList.map(nvSlideHtml).join('') + '</div>' +
      '<a class="ns-apple nv-apple" id="nvApple" target="_blank" rel="noopener noreferrer" aria-label="Escuchar en Apple Music" hidden><img src="source/imgs/apple-music-badge.svg" alt="Escuchar en Apple Music" width="105" height="41" loading="lazy"></a>' +
      '<div class="nv-react" id="nvReact">' + REACTIONS.map((r) => '<button type="button" data-r="' + r + '" aria-label="Reaccionar ' + r + '">' + r + '</button>').join('') +
      '<button type="button" class="more" id="nvMore" aria-label="Escribir respuesta">+</button></div>' +
      '<div class="nv-reply"><input type="text" id="nvReply" maxlength="500" autocomplete="off"><button type="button" class="nv-heart" id="nvHeart" aria-label="Me gusta"></button></div>';
    nv.classList.add('open'); audio.loop = true;
    if (!nvOpen) { nvOpen = true; pushNavView(closeViewer); }
    const track = nv.querySelector('#nvTrack'), slideW = () => (track.firstElementChild ? track.firstElementChild.getBoundingClientRect().width + 16 : 1);
    nv.querySelector('.nv-x').addEventListener('click', () => closeTopNavView());
    track.addEventListener('click', (e) => {
      const pp = e.target.closest('.nv-pp'); if (pp) { const n2 = nvList[+pp.closest('.nv-slide').dataset.i]; togglePreview(pp, n2.song); return; }
      const sl = e.target.closest('.nv-slide'); if (sl && +sl.dataset.i !== nvIdx) track.scrollTo({ left: +sl.dataset.i * slideW(), behavior: 'smooth' });
    });
    let raf = 0; track.addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => nvActivate(Math.round(track.scrollLeft / slideW()))); });
    nv.querySelector('#nvReact').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.id === 'nvMore') nv.querySelector('#nvReply').focus(); else { b.classList.add('pop'); nvSend('Reaccionó a tu nota «%ref%» con ' + b.dataset.r, '¡Reacción enviada!'); }
    });
    const inp = nv.querySelector('#nvReply'), heart = nv.querySelector('#nvHeart');
    heart.innerHTML = SVG_HEART;
    const reply = () => { const t = inp.value.trim(); if (t && nvSend('Respondió a tu nota «%ref%»: ' + t, 'Respuesta enviada')) { inp.value = ''; inp.dispatchEvent(new Event('input')); } };
    inp.addEventListener('input', () => { const has = !!inp.value.trim(); heart.innerHTML = has ? SVG_SEND : SVG_HEART; heart.classList.toggle('send', has); heart.setAttribute('aria-label', has ? 'Enviar respuesta' : 'Me gusta'); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') reply(); });
    heart.addEventListener('click', () => { if (inp.value.trim()) reply(); else { heart.classList.remove('pop'); void heart.offsetWidth; heart.classList.add('pop'); nvSend('Reaccionó a tu nota «%ref%» con ❤️', '¡Me gusta enviado!'); } });
    track.scrollLeft = start * slideW(); nvActivate(start);
  }
  /* Activa una nota del carrusel: fondo (fundido cruzado), nombre, insignia, música y letra */
  function nvActivate(i) {
    i = Math.max(0, Math.min(nvList.length - 1, i)); if (i === nvIdx || !nv) return; nvIdx = i;
    const n = nvList[i], a = n.author, sg = n.song, rel = window.SvSync && SvSync.rel ? SvSync.rel(n.created_at) : '';
    const slides = nv.querySelectorAll('.nv-slide'), card = slides[i].querySelector('.nv-card');
    slides.forEach((el, k) => el.classList.toggle('active', k === i));
    const who = nv.querySelector('#nvWho'); who.textContent = (a.display_name || a.username) + (rel ? ' · ' + rel : ''); who.classList.remove('swap'); void who.offsetWidth; who.classList.add('swap');
    nv.querySelector('#nvReply').placeholder = 'Responder a ' + (a.display_name || a.username);
    nvPaintBg(sg ? artUrl(sg, 600) : '');
    nv.style.setProperty('--nv-h', String(hue(a.username || 'x')));
    const ap = nv.querySelector('#nvApple'), ok = sg && sg.view && VIEW_OK.test(sg.view); ap.hidden = !ok; if (ok) ap.href = sg.view;
    lyStop(); nv.querySelectorAll('.nv-card').forEach((c) => { c.classList.remove('ly-on'); const h = c.querySelector('.nv-ly'); if (h) h.innerHTML = ''; });
    stopAudio(); const pp = card.querySelector('.nv-pp');
    nv.querySelectorAll('.nv-pp').forEach((b) => { b.innerHTML = SVG_PLAY; });
    if (pp && sg) togglePreview(pp, sg, true);
    if (sg && OFF_OK.test(sg.off || '')) fetchLyrics(sg).then((L) => { if (nvIdx === i && nv && L.synced.length) lyStart(card, L.synced, parseFloat(sg.off)); });
  }
  function nvSend(template, okMsg) {
    const n = nvList[nvIdx]; if (!n) return false; const a = n.author;
    if (typeof window.svEnsureUser === 'function') window.svEnsureUser(a);
    if (typeof usersData === 'undefined' || !usersData[a.username]) { toast('No se pudo abrir esa conversación'); return false; }
    const ref = (n.body || (n.song ? n.song.title : '')).slice(0, 40);
    getOrCreateConversation(a.username).push({ from: myUsername, text: template.replace('%ref%', ref), time: 'Ahora', fullTime: nowFull() });
    if (typeof window.svRenderChatList === 'function') window.svRenderChatList();
    showAppToast(esc(okMsg) + ' · <b>@' + esc(a.username) + '</b>'); return true;
  }
  function closeViewer() { lyStop(); stopAudio(); audio.loop = false; nvOpen = false; bgTok++; if (nv) { nv.classList.remove('open'); nv.innerHTML = ''; } }

  /* ---------- Arranque: al abrir Mensajes y cada minuto mientras se ve ---------- */
  const open0 = window.openMessenger;
  if (typeof open0 === 'function') window.openMessenger = function () { const r = open0.apply(this, arguments); refresh(); return r; };
  setInterval(() => { if (typeof getCurrentMainView === 'function' && getCurrentMainView() === 'messenger' && !isOpen && !nvOpen) refresh(); }, 60000);
  window.svNotes = { refresh, audio };   // `audio` se expone para las pruebas del navegador
  render(); refresh();
})();
