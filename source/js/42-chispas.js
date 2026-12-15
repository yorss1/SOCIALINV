/* =====================================================
   42 — CHISPAS (v76): fotos instantáneas de cámara dentro de Notas
   · Pestañas «Notas | Chispas» sobre la fila de notas de Mensajes. Una chispa = foto 3:4 tomada con la cámara + pie opcional (≤ 40). Caduca a las 24 h.
   · La ven quienes te siguen. La foto vive en un bucket PRIVADO (migracion37.sql) y se pide con URL firmada.
   · Solo cámara (getUserMedia); si el navegador no la da, se ofrece la cámara del teléfono (<input capture>), nunca la galería.
   · Responder a una chispa envía un mensaje directo normal («Respondió a tu chispa …»), igual que las notas.
   ===================================================== */
(function () {
  'use strict';
  const B = window.SvBackend, row0 = document.getElementById('notesRow'); if (!row0) return;
  const SEEN_KEY = 'socialinv_chispas_seen_v1', SECS = 6, CAP = 40;
  const PATH_OK = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(webp|jpg)$/, SIGN_OK = /^https:\/\/[a-z0-9.-]+\/storage\/v1\/object\/sign\/chispas\/[^\s"'<>]+$/i;
  const toast = (t) => { if (window.SvSync && SvSync.toast) SvSync.toast(t); else if (typeof showAppToast === 'function') showAppToast(escapeHtml(String(t))); };
  const esc = (s) => escapeHtml(String(s == null ? '' : s));
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ICON = {
    bolt: '<svg viewBox="0 0 24 24"><polygon points="13 2 4 14 12 14 11 22 20 10 12 10 13 2"/></svg>',
    cam: '<svg viewBox="0 0 24 24"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>',
    flip: '<svg viewBox="0 0 24 24"><path d="M21 12a9 9 0 0 0-15.5-6.2L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 15.5 6.2L21 16"/><path d="M21 21v-5h-5"/></svg>',
    x: '<svg viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
    trash: '<svg viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6M9 6V4h6v2"/></svg>',
    send: '<svg viewBox="0 0 24 24"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>',
    heart: '<svg viewBox="0 0 24 24"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z"/></svg>'
  };

  /* ---------- Estado y «vistas» (solo en este dispositivo) ---------- */
  let mine = [], groups = [], tab = 'notes', loaded = false, loadErr = '';
  const seen = (() => { try { return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]')); } catch (e) { return new Set(); } })();
  const saveSeen = () => { try { localStorage.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-400))); } catch (e) { /* sin almacenamiento: se vuelve a ver como nueva */ } };
  const unseenIn = (g) => g.items.some((c) => !seen.has(c.id));
  const ago = (iso) => { const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)); return m < 1 ? 'Ahora' : m < 60 ? m + ' min' : Math.round(m / 60) + ' h'; };
  const goodItem = (c) => c && typeof c.id === 'string' && PATH_OK.test(c.path || '') && c.author && typeof c.author.username === 'string';

  /* ---------- Pestañas y fila ---------- */
  const tabs = document.createElement('div'); tabs.className = 'ch-tabs'; tabs.setAttribute('role', 'tablist');
  tabs.innerHTML = '<button type="button" role="tab" class="on" data-t="notes">Notas</button><button type="button" role="tab" data-t="chispas">' + ICON.bolt + 'Chispas<i class="ch-dot" hidden></i></button>';
  const row = document.createElement('div'); row.className = 'notes-row ch-row'; row.id = 'chispasRow'; row.setAttribute('aria-label', 'Chispas'); row.hidden = true;
  row0.parentNode.insertBefore(tabs, row0); row0.parentNode.insertBefore(row, row0.nextSibling);
  tabs.addEventListener('click', (e) => { const b = e.target.closest('button[data-t]'); if (b) setTab(b.dataset.t); });
  function setTab(t) {
    tab = t; tabs.querySelectorAll('button').forEach((b) => { b.classList.toggle('on', b.dataset.t === t); b.setAttribute('aria-selected', b.dataset.t === t ? 'true' : 'false'); });
    row0.hidden = t !== 'notes'; row.hidden = t !== 'chispas';
    if (t === 'chispas' && !loaded) refresh();
  }
  function ringed(av, on) { const d = document.createElement('span'); d.className = 'ch-ring' + (on ? '' : ' seen'); const im = document.createElement('img'); im.alt = ''; im.src = av || 'source/imgs/user-default.png'; d.appendChild(im); return d; }
  function item(cls, label) { const b = document.createElement('button'); b.type = 'button'; b.className = 'nt-item ch-item ' + cls; const s = document.createElement('small'); s.textContent = label; b.appendChild(s); return b; }
  function render() {
    const me = (typeof usersData !== 'undefined' && usersData[myUsername]) || {}, myAv = me.avatar || 'source/imgs/user-default.png';
    row.textContent = '';
    const add = item('add', 'Nueva chispa'); add.dataset.act = 'new'; const r0 = ringed(myAv, false); r0.classList.add('plus'); r0.insertAdjacentHTML('beforeend', '<em>' + ICON.cam + '</em>'); add.prepend(r0); row.appendChild(add);
    if (mine.length) { const m = item('mine', mine.length > 1 ? 'Tuyas (' + mine.length + ')' : 'Tuya'); m.dataset.act = 'mine'; m.prepend(ringed(myAv, true)); row.appendChild(m); }
    groups.forEach((g, i) => { const a = g.author, b = item('', a.display_name || a.username); b.dataset.act = 'view'; b.dataset.i = i; b.prepend(ringed(a.avatar_url, unseenIn(g)));
      if (g.items.length > 1) { const n = document.createElement('i'); n.className = 'ch-n'; n.textContent = g.items.length; b.querySelector('.ch-ring').appendChild(n); } row.appendChild(b); });
    if (!(B && B.enabled)) { const p = document.createElement('p'); p.className = 'ch-hint'; p.textContent = 'Las chispas necesitan la cuenta conectada.'; row.appendChild(p); }
    else if (loadErr) { const p = document.createElement('p'); p.className = 'ch-hint'; p.textContent = loadErr; row.appendChild(p); }
    else if (loaded && !groups.length) { const p = document.createElement('p'); p.className = 'ch-hint'; p.textContent = 'Aún no hay chispas de quienes sigues. ¡Lanza la primera!'; row.appendChild(p); }
    tabs.querySelector('.ch-dot').hidden = !groups.some(unseenIn);
  }
  row.addEventListener('click', (e) => {
    const b = e.target.closest('.ch-item'); if (!b) return;
    if (b.dataset.act === 'new') openCam(); else if (b.dataset.act === 'mine') openViewer({ author: { username: myUsername, display_name: 'Tú' }, items: mine, own: true }, 0);
    else if (b.dataset.act === 'view') openViewer(groups[+b.dataset.i], 0);
  });
  async function refresh() {
    if (!(B && B.enabled)) { loaded = true; render(); return; }
    try {
      const rows = (await B.chispas()).filter(goodItem); loadErr = '';
      mine = rows.filter((r) => r.author.username === myUsername).sort((a, b) => a.created_at < b.created_at ? -1 : 1);
      const by = new Map();
      rows.filter((r) => r.author.username !== myUsername && !(window.SocialInv && (SocialInv.isBlocked(r.author.username) || SocialInv.isMuted(r.author.username)))).forEach((r) => { if (!by.has(r.author.id)) by.set(r.author.id, { author: r.author, items: [] }); by.get(r.author.id).items.push(r); });
      groups = [...by.values()].sort((a, b) => (unseenIn(b) - unseenIn(a)) || (a.items[a.items.length - 1].created_at < b.items[b.items.length - 1].created_at ? 1 : -1));
      if (!refresh.purged) { refresh.purged = true; B.purgeMyChispas().catch(() => {}); }
    } catch (e) { loadErr = /relation|schema cache|does not exist|chispas/i.test(String(e && e.message)) ? 'Falta ejecutar migracion37.sql en Supabase' : 'No se pudieron cargar las chispas'; }
    loaded = true; render();
  }

  /* ---------- URLs firmadas (1 h; se renuevan a los 50 min) ---------- */
  const urlCache = new Map();
  async function urlsFor(items) {
    const need = items.filter((c) => { const u = urlCache.get(c.path); return !u || Date.now() - u.t > 3000000; }).map((c) => c.path);
    if (need.length) { const m = await B.chispaUrls(need); need.forEach((p) => { if (m[p] && SIGN_OK.test(m[p])) urlCache.set(p, { u: m[p], t: Date.now() }); }); }
  }
  const urlOf = (c) => { const u = urlCache.get(c.path); return u ? u.u : ''; };

  /* ---------- Visor ---------- */
  let vw = null, cur = null, ci = 0, vOpen = false, delArm = 0, tm = 0, el = 0, lastT = 0;
  /* Reloj propio (no animación CSS: el modo ligero las desactiva). Se pausa al mantener pulsado, al escribir y mientras carga la foto. */
  function runTimer() { clearInterval(tm); el = 0; lastT = performance.now(); setProg(0); tm = setInterval(tick, 80); }
  function setProg(k) { const b = vw && vw.querySelector('.ch-bars i.cur'); if (b) b.style.setProperty('--p', Math.min(1, k).toFixed(3)); }
  function tick() {
    const now = performance.now(), d = now - lastT; lastT = now;
    if (!vOpen || !vw) { clearInterval(tm); return; }
    if (vw.classList.contains('hold') || vw.classList.contains('loading')) return;
    el += d; setProg(el / (SECS * 1000)); if (el >= SECS * 1000) { clearInterval(tm); go(1); }
  }
  function ensureViewer() {
    if (vw) return;
    vw = document.createElement('div'); vw.className = 'ch-view'; vw.setAttribute('role', 'dialog'); vw.setAttribute('aria-label', 'Chispa');
    vw.innerHTML = '<div class="ch-stage"><img class="ch-photo" alt="Chispa" draggable="false"><div class="ch-bars"></div>' +
      '<div class="ch-head"><img class="ch-hav" alt=""><div class="ch-hn"><b></b><small></small></div><button type="button" class="ch-del" hidden aria-label="Borrar chispa">' + ICON.trash + '</button><button type="button" class="ch-vx" aria-label="Cerrar">' + ICON.x + '</button></div>' +
      '<div class="ch-cap" hidden></div></div>' +
      '<form class="ch-reply"><input type="text" maxlength="200" placeholder="Responder…" autocomplete="off" aria-label="Responder"><button type="button" class="ch-like" aria-label="Me encanta">' + ICON.heart + '</button><button type="submit" aria-label="Enviar">' + ICON.send + '</button></form>';
    document.body.appendChild(vw);
    const stage = vw.querySelector('.ch-stage'); let x0 = 0, y0 = 0, t0 = 0, moved = false, dy = 0;
    stage.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; x0 = e.clientX; y0 = e.clientY; t0 = Date.now(); moved = false; dy = 0; vw.classList.add('hold'); stage.setPointerCapture && stage.setPointerCapture(e.pointerId); });
    stage.addEventListener('pointermove', (e) => { if (!t0) return; dy = e.clientY - y0; if (Math.abs(dy) > 12 || Math.abs(e.clientX - x0) > 12) moved = true; if (dy > 0 && Math.abs(dy) > Math.abs(e.clientX - x0)) vw.style.transform = 'translateY(' + dy + 'px) scale(' + (1 - Math.min(dy, 400) / 2400) + ')'; });
    const end = (e) => {
      if (!t0) return; const dt = Date.now() - t0; t0 = 0; vw.classList.remove('hold');
      if (dy > 110) { closeViewer(); return; } vw.style.transform = '';
      if (!moved && dt < 350) { const r = stage.getBoundingClientRect(); go((e.clientX - r.left) < r.width * 0.33 ? -1 : 1); }
    };
    stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', () => { t0 = 0; vw.classList.remove('hold'); vw.style.transform = ''; });
    vw.querySelector('.ch-vx').addEventListener('click', closeViewer);
    vw.querySelector('.ch-del').addEventListener('click', onDelete);
    const inp = vw.querySelector('.ch-reply input');
    vw.querySelector('.ch-reply').addEventListener('submit', (e) => { e.preventDefault(); const t = inp.value.trim(); if (t && send('Respondió a tu chispa: ' + t, 'Respuesta enviada')) inp.value = ''; });
    inp.addEventListener('focus', () => vw.classList.add('hold')); inp.addEventListener('blur', () => vw.classList.remove('hold'));
    vw.querySelector('.ch-like').addEventListener('click', (e) => { if (send('Reaccionó a tu chispa con ❤', '¡Reacción enviada!')) e.currentTarget.classList.add('on'); });
    document.addEventListener('keydown', (e) => { if (vOpen && e.key === 'Escape') closeViewer(); });
  }
  async function openViewer(g, i) {
    if (!g || !g.items.length || !(B && B.enabled)) return;
    ensureViewer(); cur = g; ci = Math.max(0, Math.min(i, g.items.length - 1)); vOpen = true;
    try { await urlsFor(g.items); } catch (e) { toast('No se pudo cargar la chispa'); vOpen = false; return; }
    vw.classList.toggle('own', !!g.own); vw.style.transform = ''; vw.classList.add('open'); document.documentElement.classList.add('ch-lock');
    if (!reduce && vw.animate) vw.animate([{ opacity: 0, transform: 'scale(.92)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.2,.9,.25,1)' });
    show(true);
  }
  function show(first) {
    const c = cur.items[ci]; if (!c) { closeViewer(); return; }
    const u = urlOf(c); const stage = vw.querySelector('.ch-stage'), img = vw.querySelector('.ch-photo');
    img.onload = () => vw.classList.remove('loading'); img.onerror = () => { img.removeAttribute('src'); vw.classList.remove('loading'); toast('Esta chispa ya no está disponible'); };
    vw.classList.add('loading'); img.src = u;
    const a = cur.author; vw.querySelector('.ch-hav').src = a.avatar_url || (cur.own && (usersData[myUsername] || {}).avatar) || 'source/imgs/user-default.png';
    vw.querySelector('.ch-hn b').textContent = cur.own ? 'Tu chispa' : (a.display_name || a.username); vw.querySelector('.ch-hn small').textContent = ago(c.created_at);
    const cap = vw.querySelector('.ch-cap'); cap.hidden = !c.caption; cap.textContent = c.caption || '';
    const bars = vw.querySelector('.ch-bars'); bars.textContent = '';
    cur.items.forEach((_, k) => { const b = document.createElement('i'); b.className = k < ci ? 'done' : k === ci ? 'cur' : ''; bars.appendChild(b); });
    runTimer();
    vw.querySelector('.ch-del').hidden = !cur.own; vw.querySelector('.ch-del').classList.remove('arm'); delArm = 0;
    vw.querySelector('.ch-like').classList.remove('on'); vw.querySelector('.ch-reply input').value = '';
    if (!cur.own) { seen.add(c.id); saveSeen(); }
    const nx = cur.items[ci + 1]; if (nx && urlOf(nx)) { const p = new Image(); p.src = urlOf(nx); }
    if (!first && !reduce && stage.animate) stage.animate([{ opacity: .4, transform: 'scale(.985)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: 'ease-out' });
  }
  async function go(d) {
    if (!vOpen) return; const n = ci + d;
    if (n >= 0 && n < cur.items.length) { ci = n; show(false); return; }
    if (cur.own) { closeViewer(); return; }
    const gi = groups.indexOf(cur) + d, g = groups[gi];                       // a la persona siguiente/anterior
    if (!g) { closeViewer(); return; }
    try { await urlsFor(g.items); } catch (e) { closeViewer(); return; }
    cur = g; ci = d > 0 ? g.items.findIndex((c) => !seen.has(c.id)) : g.items.length - 1; if (ci < 0) ci = 0;
    if (!reduce && vw.animate) vw.animate([{ transform: 'translateX(' + (d > 0 ? 40 : -40) + 'px)', opacity: .3 }, { transform: 'none', opacity: 1 }], { duration: 220, easing: 'ease-out' });
    show(true);
  }
  function closeViewer() {
    if (!vw || !vOpen) return; vOpen = false; clearInterval(tm); document.documentElement.classList.remove('ch-lock');
    const done = () => { vw.classList.remove('open', 'hold'); vw.style.transform = ''; render(); };
    if (reduce || !vw.animate) { done(); return; }
    const a = vw.animate([{ opacity: 1, transform: vw.style.transform || 'none' }, { opacity: 0, transform: 'scale(.9) translateY(40px)' }], { duration: 200, easing: 'ease-in' }); a.onfinish = done; setTimeout(() => { if (!vOpen && vw.classList.contains('open')) done(); }, 400);
  }
  async function onDelete() {
    const btn = vw.querySelector('.ch-del'), c = cur.items[ci]; if (!c) return;
    if (!delArm) { delArm = 1; btn.classList.add('arm'); toast('Toca otra vez para borrar la chispa'); setTimeout(() => { delArm = 0; btn.classList.remove('arm'); }, 3500); return; }
    try { await B.deleteChispa(c); } catch (e) { toast('No se pudo borrar'); return; }
    mine = mine.filter((x) => x.id !== c.id); cur.items = mine; toast('Chispa borrada'); if (!mine.length) { closeViewer(); render(); return; } ci = Math.min(ci, mine.length - 1); show(true); render();
  }
  function send(template, okMsg) {
    const a = cur && cur.author; if (!a || cur.own) return false;
    if (typeof window.svEnsureUser === 'function') window.svEnsureUser(a);
    if (typeof usersData === 'undefined' || !usersData[a.username]) { toast('No se pudo abrir esa conversación'); return false; }
    getOrCreateConversation(a.username).push({ from: myUsername, text: template, time: 'Ahora', fullTime: nowFull() });
    if (typeof window.svRenderChatList === 'function') window.svRenderChatList();
    showAppToast(esc(okMsg) + ' · <b>@' + esc(a.username) + '</b>'); return true;
  }

  /* ---------- Cámara ---------- */
  let cam = null, stream = null, facing = 'user', shot = null, busy = false;
  function ensureCam() {
    if (cam) return;
    cam = document.createElement('div'); cam.className = 'ch-cam'; cam.setAttribute('role', 'dialog'); cam.setAttribute('aria-label', 'Nueva chispa');
    cam.innerHTML = '<video playsinline muted autoplay></video><img class="ch-prev" alt="Vista previa" hidden>' +
      '<button type="button" class="ch-cx" aria-label="Cerrar">' + ICON.x + '</button><button type="button" class="ch-flip" aria-label="Girar cámara">' + ICON.flip + '</button>' +
      '<div class="ch-shut"><button type="button" class="ch-shutter" aria-label="Tomar foto"></button></div>' +
      '<div class="ch-post" hidden><input type="text" maxlength="' + CAP + '" placeholder="Añade un pie (opcional)" autocomplete="off" aria-label="Pie de la chispa"><div><button type="button" class="ch-redo">Repetir</button><button type="button" class="ch-ok">' + ICON.bolt + 'Enviar chispa</button></div></div>' +
      '<div class="ch-err" hidden><p></p><label class="ch-file">Abrir la cámara del teléfono<input type="file" accept="image/*" capture="environment"></label></div>';
    document.body.appendChild(cam);
    cam.querySelector('.ch-cx').addEventListener('click', closeCam);
    cam.querySelector('.ch-flip').addEventListener('click', () => { facing = facing === 'user' ? 'environment' : 'user'; startStream(); });
    cam.querySelector('.ch-shutter').addEventListener('click', takePhoto);
    cam.querySelector('.ch-redo').addEventListener('click', () => { setShot(null); startStream(); });
    cam.querySelector('.ch-ok').addEventListener('click', sendShot);
    cam.querySelector('.ch-file input').addEventListener('change', async (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f || !/^image\//.test(f.type)) return; try { setShot(await encode(await loadImg(f), false)); } catch (er) { toast('No se pudo leer la foto'); } });
    document.addEventListener('visibilitychange', () => { if (document.hidden) stopStream(); else if (cam.classList.contains('open') && !shot && cam.querySelector('.ch-err').hidden) startStream(); });
    document.addEventListener('keydown', (e) => { if (cam && cam.classList.contains('open') && e.key === 'Escape') closeCam(); });
  }
  function stopStream() { if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; } }
  function camErr(msg) { const e = cam.querySelector('.ch-err'); e.hidden = false; e.querySelector('p').textContent = msg; cam.classList.add('noshot'); }
  async function startStream() {
    stopStream(); const v = cam.querySelector('video'); cam.classList.remove('noshot'); cam.querySelector('.ch-err').hidden = true;
    if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) { camErr('Este navegador no da acceso a la cámara.'); return; }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: false });
      if (!cam.classList.contains('open')) { stopStream(); return; }
      v.srcObject = stream; cam.classList.toggle('mirror', facing === 'user'); await v.play().catch(() => {});
    } catch (e) { camErr(e && /NotAllowed|Permission/i.test(e.name + e.message) ? 'No diste permiso a la cámara. Actívalo en los ajustes del navegador o usa la cámara del teléfono.' : 'No se encontró una cámara disponible.'); }
  }
  function openCam() {
    if (!(B && B.enabled)) { toast('Las chispas necesitan la cuenta conectada'); return; }
    if (mine.length >= 10) { toast('Ya tienes 10 chispas activas. Borra alguna para lanzar otra'); return; }
    ensureCam(); setShot(null); cam.classList.add('open'); document.documentElement.classList.add('ch-lock'); startStream();
  }
  function closeCam() { if (!cam) return; stopStream(); cam.classList.remove('open', 'noshot'); document.documentElement.classList.remove('ch-lock'); setShot(null); }
  function setShot(blob) {
    if (cam.querySelector('.ch-prev').src && shot) URL.revokeObjectURL(cam.querySelector('.ch-prev').src);
    shot = blob; const pv = cam.querySelector('.ch-prev'), has = !!blob;
    pv.hidden = !has; if (has) pv.src = URL.createObjectURL(blob); else pv.removeAttribute('src');
    cam.querySelector('.ch-post').hidden = !has; cam.querySelector('.ch-shut').hidden = has; cam.querySelector('.ch-flip').hidden = has;
    cam.classList.toggle('review', has); if (has) { stopStream(); cam.querySelector('.ch-post input').value = ''; cam.querySelector('.ch-err').hidden = true; cam.classList.remove('noshot'); }
  }
  function loadImg(f) { return new Promise((res, rej) => { const u = URL.createObjectURL(f), im = new Image(); im.onload = () => { URL.revokeObjectURL(u); res(im); }; im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('img')); }; im.src = u; }); }
  /* Recorte centrado 3:4 → hasta 960×1280, webp (o jpeg) ≤ 780 KB */
  async function encode(src, mirror) {
    const sw = src.videoWidth || src.naturalWidth || src.width, sh = src.videoHeight || src.naturalHeight || src.height; if (!sw || !sh) throw new Error('vacío');
    let cw = sw, ch = sh; if (sw / sh > 0.75) cw = sh * 0.75; else ch = sw / 0.75;
    const ow = Math.min(960, Math.round(cw)), oh = Math.round(ow / 0.75), cv = document.createElement('canvas'); cv.width = ow; cv.height = oh;
    const cx = cv.getContext('2d'); if (mirror) { cx.translate(ow, 0); cx.scale(-1, 1); }
    cx.drawImage(src, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, ow, oh);
    let blob = null;
    for (const q of [0.82, 0.65, 0.5]) { blob = await new Promise((r) => cv.toBlob(r, 'image/webp', q)); if (!blob || blob.type !== 'image/webp') { blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', q)); } if (blob && blob.size <= 780 * 1024) break; }
    if (!blob || blob.size > 800 * 1024) throw new Error('pesada');
    return blob;
  }
  async function takePhoto() { const v = cam.querySelector('video'); if (!stream || !v.videoWidth) return; try { setShot(await encode(v, facing === 'user')); } catch (e) { toast('No se pudo tomar la foto'); } }
  async function sendShot() {
    if (!shot || busy) return; busy = true; const ok = cam.querySelector('.ch-ok'); ok.disabled = true; ok.classList.add('busy');
    try {
      await B.addChispa(shot, cam.querySelector('.ch-post input').value.trim().slice(0, CAP));
      closeCam(); toast('¡Chispa lanzada! Dura 24 h'); setTab('chispas'); await refresh();
    } catch (e) {
      const m = String(e && e.message || ''); toast(/relation|schema cache|Bucket not found|does not exist/i.test(m) ? 'Falta ejecutar migracion37.sql en Supabase' : /Máximo|Demasiado|Foto no|no se subió/i.test(m) ? m : 'No se pudo enviar la chispa. Inténtalo de nuevo');
    } finally { busy = false; ok.disabled = false; ok.classList.remove('busy'); }
  }

  /* ---------- Arranque ---------- */
  const open0 = window.openMessenger;
  if (typeof open0 === 'function') window.openMessenger = function () { const r = open0.apply(this, arguments); loaded = false; refresh(); return r; };
  setInterval(() => { if (!vOpen && typeof getCurrentMainView === 'function' && getCurrentMainView() === 'messenger') refresh(); }, 90000);
  window.svChispas = { refresh, setTab, _state: () => ({ mine, groups }), _elapse: (ms) => { el += ms; } };   // _elapse: solo para las pruebas del navegador
  render(); refresh();
})();
