/* =====================================================
   49 — REELS con JUEGOS y BORRADORES (v82)
   · «Grabar jugando»: eliges un juego (incluidos, tuyos o de la comunidad), juegas con tu cámara y la partida se GRABA (vídeo + micrófono) para usarla como reel.
   · El reel lleva una ETIQUETA con el juego, su CREADOR y su PROPIETARIO, y un botón «Jugar»: quien lo ve juega la MISMA partida (misma semilla) y compara con tu puntuación.
   · Un juego propio que no esté en la comunidad se ve con su etiqueta pero sin botón «Jugar» para otras personas (no hay forma de enviárselo): hay que publicarlo antes.
   · BORRADORES de reels: se guardan en este dispositivo (IndexedDB, hasta 10, ≤ 200 MB cada uno): vídeo/imagen, descripción y juego. Se guardan solos al cerrar el
     compositor con un reel sin publicar, o con el botón «Guardar borrador». No se suben a ningún servidor.
   ===================================================== */
(function () {
  'use strict';
  const G = window.svGames, E = window.svEngine, B = window.SvBackend; if (!G) return;
  const esc = (s) => escapeHtml(String(s == null ? '' : s)), toast = (t) => G.toast(t);
  const DB = 'socialinv_borradores', ST = 'reels', MAXD = 10, MAXB = 200 * 1048576, MAXTOT = 500 * 1048576;
  const state = { file: null, game: null, draftId: null };
  const tagOf = (g) => (g.creator || g.owner ? 'Creador @' + (g.creator || '?') + ' · Propietario @' + (g.owner || g.creator || '?') : '');

  /* ---------- Borradores (IndexedDB) ---------- */
  let dbp = null;
  const db = () => dbp || (dbp = new Promise((res, rej) => { if (!window.indexedDB) { rej(new Error('Este navegador no permite guardar borradores')); return; } const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(ST)) r.result.createObjectStore(ST, { keyPath: 'id' }); }; r.onsuccess = () => res(r.result); r.onerror = () => { dbp = null; rej(r.error || new Error('No se pudo abrir el almacén de borradores')); }; }));
  const tx = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction(ST, mode), s = t.objectStore(ST); let out; const rq = fn(s); if (rq) rq.onsuccess = () => { out = rq.result; }; t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('Almacén lleno')); }); };
  const list = async () => ((await tx('readonly', (s) => s.getAll())) || []).sort((a, b) => b.ts - a.ts);
  const get = (id) => tx('readonly', (s) => s.get(id));
  const del = (id) => tx('readwrite', (s) => s.delete(id));
  const newId = () => 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const cleanGameRef = (g) => (g && typeof g === 'object' && typeof g.key === 'string' && g.key.length <= 45 ? { key: g.key, seed: Math.max(1, Math.min(999999998, g.seed | 0)), score: Math.max(0, Math.min(9999, g.score | 0)), name: String(g.name || '').slice(0, 30), icon: String(g.icon || '🎮').slice(0, 8), creator: String(g.creator || '').slice(0, 30), owner: String(g.owner || '').slice(0, 30), gameId: /^[0-9a-f-]{36}$/i.test(g.gameId || '') ? g.gameId : null } : null);
  async function saveDraft(file, caption, game, id) {
    if (!file) return { ok: false, why: 'No hay nada que guardar' }; if (file.size > MAXB) return { ok: false, why: 'El archivo pesa más de 200 MB: no cabe en un borrador' };
    try {
      const all = await list(), others = all.filter((d) => d.id !== id); if (others.length >= MAXD) return { ok: false, why: 'Ya tienes ' + MAXD + ' borradores. Borra alguno' };
      if (others.reduce((n, d) => n + (d.size || 0), 0) + file.size > MAXTOT) return { ok: false, why: 'Los borradores ocupan demasiado espacio. Borra alguno' };
      const rec = { id: id || newId(), ts: Date.now(), caption: String(caption || '').slice(0, 2200), mime: file.type || 'video/webm', kind: /^video/.test(file.type) ? 'video' : 'image', name: String(file.name || 'borrador').slice(0, 60), size: file.size, blob: file, game: cleanGameRef(game) };
      await tx('readwrite', (s) => s.put(rec)); return { ok: true, id: rec.id };
    } catch (e) { return { ok: false, why: 'No se pudo guardar el borrador' + (e && e.name === 'QuotaExceededError' ? ' (sin espacio)' : '') }; }
  }
  const fmtMB = (n) => (n / 1048576 >= 10 ? Math.round(n / 1048576) : (n / 1048576).toFixed(1)) + ' MB';
  const fmtDate = (ts) => { const d = new Date(ts); return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }); };

  /* ---------- Hojas ---------- */
  function sheet(html) { const s = document.createElement('div'); s.className = 'gs-sheet'; s.setAttribute('role', 'dialog'); s.setAttribute('aria-modal', 'true'); s.innerHTML = '<div class="gs-back"></div><div class="gs-card"><div class="gs-grip"></div><div class="gs-body">' + html + '</div></div>'; document.body.appendChild(s); s._close = () => s.remove(); s.querySelector('.gs-back').addEventListener('click', s._close); return s; }

  /* ---------- Cargar un borrador en el compositor ---------- */
  function loadDraft(d) {
    if (typeof composer === 'undefined') return; if (!composer.classList.contains('open') || compType !== 'reel') openComposer('reel');
    if (!compPublished && compFiles.length) revokeCompFiles();
    const f = new File([d.blob], d.name || 'borrador', { type: d.mime }); compFiles = [{ url: URL.createObjectURL(f), kind: d.kind, file: f }]; compPublished = false;
    compCaptionDiv.textContent = d.caption || ''; syncCaptionToTextarea(); renderComposer();
    state.file = f; state.game = d.game ? Object.assign({}, d.game) : null; state.draftId = d.id; refreshBar();
    toast('Borrador cargado');
  }
  async function openDrafts() {
    const s = sheet('<h4>Borradores</h4><p class="gs-hint">Se guardan solo en este dispositivo.</p><div class="gs-clist" id="rgDL"></div>'), box = s.querySelector('#rgDL');
    const paint = async () => { let rows = []; try { rows = await list(); } catch (e) { box.innerHTML = ''; const p = document.createElement('p'); p.className = 'gs-hint'; p.textContent = String(e.message || e); box.appendChild(p); return; }
      box.textContent = ''; if (!rows.length) { const p = document.createElement('p'); p.className = 'gs-hint'; p.textContent = 'No tienes borradores de reels.'; box.appendChild(p); return; }
      rows.forEach((d) => { const r = document.createElement('div'); r.className = 'gs-crow'; r.dataset.id = d.id; r.innerHTML = '<i></i><span><b></b><small></small></span><div><button type="button" data-a="use">Continuar</button><button type="button" data-a="del" aria-label="Borrar borrador">🗑</button></div>';
        r.querySelector('i').textContent = d.game ? d.game.icon : d.kind === 'video' ? '🎬' : '🖼️'; r.querySelector('b').textContent = d.caption ? d.caption.slice(0, 40) : (d.game ? d.game.name : 'Sin descripción'); r.querySelector('small').textContent = fmtDate(d.ts) + ' · ' + fmtMB(d.size) + (d.game ? ' · ' + d.game.name : '');
        r.addEventListener('click', async (e) => { const b = e.target.closest('[data-a]'); if (!b) return; if (b.dataset.a === 'use') { s._close(); loadDraft(await get(d.id)); } else { await del(d.id); if (state.draftId === d.id) state.draftId = null; paint(); refreshBar(); } }); box.appendChild(r); }); };
    paint();
  }

  /* ---------- Barra de herramientas del compositor de reels ---------- */
  let bar = null;
  function ensureBar() {
    if (bar && bar.isConnected) return bar; const dz = document.getElementById('composerDropzone'); if (!dz) return null;
    bar = document.createElement('div'); bar.className = 'rg-bar'; bar.id = 'rgBar'; bar.innerHTML = '<button type="button" id="rgRec">🎮 Grabar jugando</button><button type="button" id="rgDrafts">📝 Borradores <b id="rgN"></b></button><button type="button" id="rgSave" hidden>💾 Guardar borrador</button>';
    dz.parentNode.insertBefore(bar, dz); bar.querySelector('#rgRec').addEventListener('click', openPicker); bar.querySelector('#rgDrafts').addEventListener('click', openDrafts);
    bar.querySelector('#rgSave').addEventListener('click', async () => { const f = compFiles[0] && compFiles[0].file; const r = await saveDraft(f, compCaption.value, state.file === f ? state.game : null, state.draftId); if (r.ok) { state.draftId = r.id; toast('Borrador guardado'); refreshBar(); } else toast(r.why); });
    return bar;
  }
  async function refreshBar() {
    const b = ensureBar(); if (!b) return; const isReel = typeof compType !== 'undefined' && compType === 'reel'; b.hidden = !isReel; if (!isReel) return;
    b.querySelector('#rgSave').hidden = !(compFiles && compFiles.length); let n = 0; try { n = (await list()).length; } catch (e) { n = 0; } b.querySelector('#rgN').textContent = n ? '(' + n + ')' : '';
  }
  function onOpen(type) { if (type !== 'reel') { state.file = null; state.game = null; state.draftId = null; } else if (!state.file || !compFiles.length) { state.game = null; state.draftId = null; } refreshBar(); }
  /* Al cerrar el compositor con un reel sin publicar se guarda solo como borrador */
  async function onClose(files, caption, published) {
    if (published || typeof compType === 'undefined' || compType !== 'reel' || !files || !files.length) return; const f = files[0].file; if (!f) return;
    const r = await saveDraft(f, caption, state.file === f ? state.game : null, state.draftId); if (r.ok) toast('Reel guardado en Borradores'); else toast(r.why);
    state.file = null; state.game = null; state.draftId = null;
  }
  async function afterPublishLocal() { if (state.draftId) { try { await del(state.draftId); } catch (e) { /* nada */ } } state.file = null; state.game = null; state.draftId = null; }

  /* ---------- Elegir juego y grabar ---------- */
  function openPicker() {
    const s = sheet('<h4>Grabar jugando</h4><p class="gs-hint">Juegas con tu cámara y la partida se graba para tu reel.</p><div class="gm-list" id="rgPick"></div><button type="button" class="gm-row" id="rgComm">Elegir de la comunidad</button><button type="button" class="gm-row" id="rgNew">＋ Crear mi propio juego</button>'), box = s.querySelector('#rgPick');
    G.list().forEach((g) => { const r = document.createElement('button'); r.type = 'button'; r.className = 'gm-game'; r.dataset.g = g.id; r.innerHTML = '<i></i><span><b></b><small></small></span>'; r.querySelector('i').textContent = g.icon; r.querySelector('b').textContent = g.name; const inf = G.info(g.id); r.querySelector('small').textContent = (inf && inf.tag) || g.how; r.addEventListener('click', () => { s._close(); record(g.id); }); box.appendChild(r); });
    s.querySelector('#rgComm').addEventListener('click', () => { s._close(); window.svStudio.community((key) => record(key)); }); s.querySelector('#rgNew').addEventListener('click', () => { s._close(); window.svStudio.open(null); });
  }
  function gameRef(key, r) {
    const inf = G.info(key), spec = inf && inf.spec, builtin = !/^u:/.test(key);
    return cleanGameRef({ key, seed: r.seed, score: r.score, name: inf ? inf.name : key, icon: inf ? inf.icon : '🎮', creator: builtin ? 'SOCIALINV' : (spec && spec.creator) || '', owner: builtin ? 'SOCIALINV' : (spec && spec.owner) || '', gameId: !builtin && spec ? (/^[0-9a-f-]{36}$/i.test(spec.remoteId || '') ? spec.remoteId : (/^[0-9a-f-]{36}$/i.test(key.slice(2)) ? key.slice(2) : null)) : null });
  }
  function record(key, opts) {
    if (!G.has(key)) { toast('Ese juego ya no está disponible'); return; }
    G.arena({ id: key, seed: G.rndSeed(), record: true, duration: opts && opts.duration, onRecorded: async (r) => {
      const ext = /mp4/.test(r.mime) ? 'mp4' : 'webm', type = ext === 'mp4' ? 'video/mp4' : 'video/webm', f = new File([r.blob], 'juego-' + Date.now() + '.' + ext, { type }), ref = gameRef(r.id, r);
      if (r.draft) { const x = await saveDraft(f, '', ref, null); toast(x.ok ? 'Reel guardado en Borradores' : x.why); refreshBar(); return; }
      if (typeof composer === 'undefined') return; if (!composer.classList.contains('open') || compType !== 'reel') openComposer('reel'); if (!compPublished && compFiles.length) revokeCompFiles();
      compFiles = [{ url: URL.createObjectURL(f), kind: 'video', file: f }]; compPublished = false; renderComposer(); state.file = f; state.game = ref; state.draftId = null; refreshBar();
      if (ref && !ref.gameId && /^u:/.test(ref.key) && B && B.enabled) toast('Tu juego no está en la comunidad: tu reel saldrá con la etiqueta pero otras personas no podrán jugarlo'); } });
  }

  /* ---------- Etiqueta en el reel + «Jugar» ---------- */
  function decorate(el, game, author) {
    if (!el || !game) return; const info = el.querySelector('.reel-info'); if (!info || info.querySelector('.rg-chip')) return;
    const c = document.createElement('div'); c.className = 'rg-chip'; c.innerHTML = '<span class="rg-t"><b></b><small></small></span><button type="button" class="rg-play">▶ Jugar</button>';
    c.querySelector('b').textContent = (game.icon || '🎮') + ' ' + (game.name || 'Juego'); c.querySelector('small').textContent = tagOf(game) + (game.score ? ' · ' + game.score + ' pts' : '');
    const canPlay = !/^u:/.test(game.key) || !!game.gameId || (typeof G.has === 'function' && G.has(game.key)); if (!canPlay) c.querySelector('.rg-play').hidden = true;
    c.addEventListener('click', (e) => e.stopPropagation()); c.querySelector('.rg-play').addEventListener('click', (e) => { e.stopPropagation(); playFromReel(el, game, author); });
    info.insertBefore(c, info.firstChild); el._game = game;
  }
  async function playFromReel(el, game, author) {
    try { let key = game.key; if (!G.has(key)) key = await window.svStudio.resolve(/^u:/.test(key) ? key : (game.gameId ? 'u:' + game.gameId : key)); if (!key) { toast('Ese juego ya no está disponible'); return; }
      const who = author || ((el.querySelector('.reel-top-username') || {}).textContent || '').trim(); const ch = game.score && /^[A-Za-z0-9._]{1,30}$/.test(who) ? { id: key, seed: game.seed, score: game.score, from: who } : null;
      G.arena({ id: key, seed: game.seed || G.rndSeed(), challenge: ch || undefined }); } catch (e) { toast(String(e.message || e).replace(/[<>&]/g, '')); }
  }
  /* Reel recién hecho en el compositor (modo local y conectado) */
  function decorateNew(el, file) { if (state.file && file && state.file === file.file && state.game) { el._pendingGame = state.game; decorate(el, state.game, typeof myUsername === 'string' ? myUsername : ''); } afterPublishLocal(); }
  /* Tras subirse el reel: se une al juego en el servidor */
  async function afterPublish(el, postId) {
    const g = el && el._pendingGame; if (!g || !B || !B.enabled) return;
    const builtin = !/^u:/.test(g.key); if (!builtin && !g.gameId) return;   // un juego propio sin publicar no se puede enlazar
    try { await B.attachReelGame(postId, { builtin: builtin ? g.key : null, gameId: builtin ? null : g.gameId, seed: g.seed, score: g.score }); } catch (e) { toast('El reel se publicó, pero no se pudo enlazar el juego: ' + String(e.message || e).replace(/[<>&]/g, '')); }
  }
  /* Reels que vienen del servidor */
  async function decorateRows(ids) {
    if (!B || !B.enabled || !ids || !ids.length) return; let rows = []; try { rows = await B.reelGames(ids); } catch (e) { return; }   // sin migracion40 la etiqueta simplemente no sale
    (rows || []).forEach((r) => { const el = document.querySelector('[data-reel-id="' + String(r.post_id).replace(/[^0-9a-f-]/gi, '') + '"]'); if (!el) return; const builtin = r.builtin && ['estrellas', 'come', 'reflejos', 'norie'].includes(r.builtin);
      const key = builtin ? r.builtin : (r.game_id ? 'u:' + r.game_id : null); if (!key) return;
      decorate(el, cleanGameRef({ key, seed: r.seed, score: r.score, name: r.title || (builtin ? (G.info(key) || {}).name : 'Juego'), icon: r.icon || '🎮', creator: builtin ? 'SOCIALINV' : (r.creator && r.creator.username) || '', owner: builtin ? 'SOCIALINV' : (r.owner && r.owner.username) || '', gameId: builtin ? null : r.game_id }), ''); });
  }

  window.svReelTools = { onOpen, onClose, decorateNew, afterPublish, decorateRows, drafts: { list, get, del, save: saveDraft, open: openDrafts }, record, openPicker, decorate, _state: state };
  window.svDrafts = window.svReelTools.drafts;
})();
