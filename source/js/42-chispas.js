/* =====================================================
   42 — CHISPAS (v83): fotos instantáneas de cámara
   · Una chispa = foto 3:4 tomada con la cámara + pie opcional (≤ 40). Caduca a las 24 h. La ven quienes te siguen.
   · La foto vive en un bucket PRIVADO (migracion37.sql) y se pide con URL firmada.
   · v83: el botón «Chispas» (junto a «Notas» en Mensajes) abre DIRECTAMENTE un modal a pantalla completa: tarjeta central
     (tu chispa o la de la persona elegida) con las vecinas en abanico, «Chispas de tus amigos» en cuadrícula y la caja
     «Enviar mensaje…» con corazón. Se cierra deslizando hacia abajo, con la X o con el botón/gesto atrás del teléfono.
   · Solo cámara (getUserMedia); si el navegador no la da, se ofrece la cámara del teléfono (<input capture>), nunca la galería.
   · Responder a una chispa envía un mensaje directo normal («Respondió a tu chispa …»), igual que las notas.
   ===================================================== */
(function () {
  'use strict';
  const B = window.SvBackend, row0 = document.getElementById('notesRow'); if (!row0) return;
  const SEEN_KEY = 'socialinv_chispas_seen_v1', CAP = 40;
  const PATH_OK = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(webp|jpg)$/, SIGN_OK = /^https:\/\/[a-z0-9.-]+\/storage\/v1\/object\/sign\/chispas\/[^\s"'<>]+$/i;
  const toast = (t) => { if (window.SvSync && SvSync.toast) SvSync.toast(t); else if (typeof showAppToast === 'function') showAppToast(escapeHtml(String(t))); };
  const esc = (s) => escapeHtml(String(s == null ? '' : s));
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const DEF_AV = 'source/imgs/user-default.png';
  const ICON = {
    bolt: '<svg viewBox="0 0 24 24"><polygon points="13 2 4 14 12 14 11 22 20 10 12 10 13 2"/></svg>',
    flip: '<svg viewBox="0 0 24 24"><path d="M21 12a9 9 0 0 0-15.5-6.2L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 15.5 6.2L21 16"/><path d="M21 21v-5h-5"/></svg>',
    x: '<svg viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
    trash: '<svg viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6M9 6V4h6v2"/></svg>',
    send: '<svg viewBox="0 0 24 24"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>',
    heart: '<svg viewBox="0 0 24 24"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z"/></svg>'
  };

  /* ---------- Estado y «vistas» (solo en este dispositivo) ---------- */
  let mine = [], groups = [], loaded = false, loadErr = '';
  const seen = (() => { try { return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]')); } catch (e) { return new Set(); } })();
  const saveSeen = () => { try { localStorage.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-400))); } catch (e) { /* sin almacenamiento: se vuelve a ver como nueva */ } };
  const unseenIn = (g) => g.items.some((c) => !seen.has(c.id));
  const ago = (iso) => { const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)); return m < 1 ? 'Ahora' : m < 60 ? m + ' min' : Math.round(m / 60) + ' h'; };
  const goodItem = (c) => c && typeof c.id === 'string' && PATH_OK.test(c.path || '') && c.author && typeof c.author.username === 'string';
  const myAvatar = () => { const me = (typeof usersData !== 'undefined' && usersData[myUsername]) || {}; return me.avatar || DEF_AV; };

  /* ---------- Pestañas: «Notas» se queda; «Chispas» abre el modal ---------- */
  const tabs = document.createElement('div'); tabs.className = 'ch-tabs'; tabs.setAttribute('role', 'group'); tabs.setAttribute('aria-label', 'Notas y chispas');
  tabs.innerHTML = '<button type="button" class="on" data-t="notes" aria-pressed="true">Notas</button><button type="button" data-t="chispas" aria-haspopup="dialog">' + ICON.bolt + 'Chispas<i class="ch-dot" hidden></i></button>';
  row0.parentNode.insertBefore(tabs, row0);
  tabs.addEventListener('click', (e) => { const b = e.target.closest('button[data-t]'); if (b && b.dataset.t === 'chispas') openModal(); });
  function render() { tabs.querySelector('.ch-dot').hidden = !groups.some(unseenIn); if (vOpen) rebuild(); }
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

  /* ---------- Modal ---------- */
  let md = null, deck = null, grid = null, inp = null, vOpen = false, cards = [], ci = 0, delArm = 0, fxQ = 0;
  const keyOf = (c) => c.own ? 'me' : c.author.id;
  const el = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };
  function buildCards() {
    const ks = new Map(cards.map((c) => [keyOf(c), c.k]));
    cards = [{ own: true, author: { username: myUsername, display_name: 'Tú', avatar_url: myAvatar() }, items: mine, k: 0 }].concat(groups);
    cards.forEach((c) => {
      const k = ks.get(keyOf(c)), f = c.items.findIndex((x) => !seen.has(x.id));
      c.k = k != null && k < c.items.length ? k : (c.own || f < 0 ? 0 : f);
    });
  }
  function ensureModal() {
    if (md) return;
    md = el('div', 'chm'); md.setAttribute('role', 'dialog'); md.setAttribute('aria-modal', 'true'); md.setAttribute('aria-label', 'Chispas');
    md.innerHTML = '<div class="chm-top"><button type="button" class="chm-new">Crear chispa</button></div><div class="chm-deck"></div>' +
      '<h2 class="chm-h">Chispas de tus amigos</h2><div class="chm-grid"></div>' +
      '<form class="chm-bar"><input type="text" maxlength="200" placeholder="Enviar mensaje..." autocomplete="off" aria-label="Enviar mensaje"><button type="button" class="chm-like" aria-label="Me encanta">' + ICON.heart + '</button><button type="submit" class="chm-send" hidden aria-label="Enviar">' + ICON.send + '</button></form>';
    document.body.appendChild(md);
    deck = md.querySelector('.chm-deck'); grid = md.querySelector('.chm-grid'); inp = md.querySelector('.chm-bar input');
    md.querySelector('.chm-new').addEventListener('click', openCam);
    /* Deslizar hacia abajo cierra (mismo gesto genérico que el resto de hojas); de lado cambia de tarjeta; un toque avanza. */
    if (typeof enableSwipeToDismiss === 'function') enableSwipeToDismiss(md, null);
    let sx = 0, sy = 0, st = 0, mv = false, down = false;
    deck.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; down = true; sx = e.clientX; sy = e.clientY; st = Date.now(); mv = false; });
    deck.addEventListener('pointermove', (e) => { if (down && (Math.abs(e.clientX - sx) > 10 || Math.abs(e.clientY - sy) > 10)) mv = true; });
    deck.addEventListener('pointercancel', () => { down = false; });
    deck.addEventListener('pointerup', (e) => {
      if (!down) return; down = false; const dx = e.clientX - sx, dy = e.clientY - sy;
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.3) { stepCard(dx < 0 ? 1 : -1); return; }
      if (mv || Date.now() - st > 400) return;
      const card = e.target.closest('.chm-card'); if (!card) return; const i = +card.dataset.i;
      if (i !== ci) { goTo(i); return; }
      const c = cards[ci]; if (!c || !c.items.length) return;
      const r = card.getBoundingClientRect(); stepItem((e.clientX - r.left) < r.width * 0.33 ? -1 : 1);
    });
    deck.addEventListener('click', (e) => {
      if (e.target.closest('.chm-x')) requestClose();
      else if (e.target.closest('.chm-del')) onDelete();
      else if (e.target.closest('.duke-cta')) openCam();
    });
    grid.addEventListener('click', (e) => { const b = e.target.closest('.chm-f'); if (b) goTo(+b.dataset.i); });
    grid.addEventListener('scroll', () => { if (!fxQ) fxQ = requestAnimationFrame(() => { fxQ = 0; fx(); }); }, { passive: true });
    md.querySelector('.chm-bar').addEventListener('submit', (e) => { e.preventDefault(); const t = inp.value.trim(); if (t && send('Respondió a tu chispa: ' + t, 'Respuesta enviada')) { inp.value = ''; sync(); } });
    inp.addEventListener('input', sync);
    md.querySelector('.chm-like').addEventListener('click', (e) => { if (send('Reaccionó a tu chispa con ❤', '¡Reacción enviada!')) e.currentTarget.classList.add('on'); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && vOpen && !(cam && cam.classList.contains('open'))) requestClose(); });
  }
  function sync() { const has = !!inp.value.trim(); md.querySelector('.chm-like').hidden = has; md.querySelector('.chm-send').hidden = !has; }
  function requestClose() { if (typeof closeTopNavView === 'function' && navStack.indexOf(closeModal) > -1) closeTopNavView(); else closeModal(); }

  function paintCard(c) {
    const e = c.el; if (!e) return; const item = c.items[c.k], empty = c.own && !c.items.length;
    e.classList.toggle('is-empty', empty);
    const ph = e.querySelector('.chm-ph'), u = item ? urlOf(item) : '';
    if (u) { if (ph.getAttribute('src') !== u) ph.src = u; } else ph.removeAttribute('src');
    const emp = e.querySelector('.chm-empty'); emp.textContent = '';
    if (empty && window.SvDuke) emp.innerHTML = SvDuke.empty({ pose: 'loaf', title: 'Aún no lanzas una chispa', sub: 'Dura 24 h y la ven quienes te siguen', cta: 'Crear chispa', compact: true });
    e.querySelector('.chm-hav').src = c.author.avatar_url || DEF_AV;
    e.querySelector('.chm-hn b').textContent = c.own ? 'Tu chispa' : (c.author.display_name || c.author.username);
    e.querySelector('.chm-hn small').textContent = item ? ago(item.created_at) : '';
    e.querySelector('.chm-del').hidden = !(c.own && item);
    const cap = e.querySelector('.chm-cap'); cap.hidden = !(item && item.caption); cap.textContent = item && item.caption || '';
    const bars = e.querySelector('.chm-bars'); bars.textContent = ''; bars.hidden = c.items.length < 2;
    c.items.forEach((_, k) => { const b = document.createElement('i'); b.className = k < c.k ? 'done' : k === c.k ? 'cur' : ''; bars.appendChild(b); });
  }
  function buildDeck() {
    deck.textContent = '';
    cards.forEach((c, i) => {
      const e = el('div', 'chm-card'); e.dataset.i = i; c.el = e;
      e.innerHTML = '<img class="chm-ph" alt="" draggable="false"><div class="chm-blur"></div><div class="chm-empty"></div><div class="chm-bars"></div>' +
        '<div class="chm-head"><img class="chm-hav" alt=""><div class="chm-hn"><b></b><small></small></div><button type="button" class="chm-del" hidden aria-label="Borrar chispa">' + ICON.trash + '</button><button type="button" class="chm-x" aria-label="Cerrar">' + ICON.x + '</button></div><div class="chm-cap" hidden></div>';
      e.querySelector('.chm-ph').addEventListener('error', function () { this.removeAttribute('src'); });
      deck.appendChild(e); paintCard(c);
    });
    layout();
  }
  function layout() {
    const n = cards.length;
    cards.forEach((c, i) => {
      let d = ((i - ci) % n + n) % n; if (d > n / 2) d -= n;
      c.el.dataset.o = Math.max(-2, Math.min(2, d)); c.el.setAttribute('aria-hidden', d === 0 ? 'false' : 'true');
    });
  }
  function buildGrid() {
    grid.textContent = ''; grid.classList.toggle('has', groups.length > 0);
    if (!groups.length) {
      const d = el('div', 'chm-gempty');
      if (loadErr) { const p = el('p', 'ch-hint'); p.textContent = loadErr; d.appendChild(p); }
      else if (!loaded) { d.textContent = ''; }
      else if (window.SvDuke) d.innerHTML = SvDuke.empty({ pose: 'sleep', title: 'Aún no hay chispas de quienes sigues', sub: '¡Lanza la primera!', compact: true });
      grid.appendChild(d); return;
    }
    groups.forEach((g) => {
      const b = el('button', 'chm-f'); b.type = 'button'; b.dataset.i = cards.indexOf(g);
      const av = el('span', 'chm-av'), im = document.createElement('img'); im.alt = ''; im.src = g.author.avatar_url || DEF_AV; av.appendChild(im);
      const s = document.createElement('small'); s.textContent = '@' + g.author.username; b.appendChild(av); b.appendChild(s); grid.appendChild(b);
    });
    updGrid(); fx();
  }
  function updGrid() { grid.querySelectorAll('.chm-f').forEach((b) => { const g = cards[+b.dataset.i]; b.classList.toggle('seen', !unseenIn(g)); b.classList.toggle('on', +b.dataset.i === ci); }); }
  /* Las filas se encogen y se juntan hacia el centro conforme bajan (la máscara CSS las desvanece). */
  function fx() {
    const fs = grid.querySelectorAll('.chm-f'); if (!fs.length) return;
    const base = fs[0].offsetTop, pitch = fs.length > 4 ? (fs[4].offsetTop - base) || 86 : 86, mid = grid.clientWidth / 2;
    fs.forEach((f) => {
      const r = (f.offsetTop - grid.scrollTop - base) / pitch, s = r <= 0 ? 1 : Math.max(0.8, 1 - 0.08 * Math.min(r, 2.5)), off = f.offsetLeft + f.offsetWidth / 2 - mid;
      f.style.transform = s === 1 ? '' : 'translateX(' + (-off * (1 - s)).toFixed(1) + 'px) scale(' + s.toFixed(3) + ')';
    });
  }
  function rebuild() { const key = cards[ci] ? keyOf(cards[ci]) : 'me'; buildCards(); const k = cards.findIndex((c) => keyOf(c) === key); ci = k < 0 ? 0 : k; buildDeck(); buildGrid(); focus(); }
  async function focus() {
    const c = cards[ci], n = cards.length; if (!c) return;
    delArm = 0; md.querySelectorAll('.chm-del').forEach((b) => b.classList.remove('arm')); md.querySelector('.chm-like').classList.remove('on');
    const it = c.items[c.k]; if (!c.own && it) { seen.add(it.id); saveSeen(); }
    updGrid(); sync();
    const near = [...new Set([-2, -1, 0, 1, 2].map((o) => cards[((ci + o) % n + n) % n]))].filter((x) => x.items.length);
    try { await urlsFor(near.map((x) => x.items[x.k])); } catch (e) { toast('No se pudieron cargar algunas chispas'); return; }
    if (vOpen) near.forEach(paintCard);
  }
  function goTo(i) { if (i === ci || !cards[i]) return; ci = i; layout(); focus(); }
  function stepCard(d) { const n = cards.length; if (n < 2) return; const i = ((ci + d) % n + n) % n, c = cards[i]; if (d < 0 && c.items.length) c.k = c.items.length - 1; paintCard(c); goTo(i); }
  function stepItem(d) {
    const c = cards[ci], n = c.k + d;
    if (n >= 0 && n < c.items.length) { c.k = n; paintCard(c); focus(); return; }
    stepCard(d);
  }
  async function openModal() {
    if (!(B && B.enabled)) { toast('Las chispas necesitan la cuenta conectada'); return; }
    if (vOpen) return; ensureModal(); vOpen = true; ci = 0; cards = [];
    md.style.transform = ''; md.classList.add('open'); document.documentElement.classList.add('ch-lock');
    if (typeof pushNavView === 'function') pushNavView(closeModal);
    if (!reduce && md.animate) md.animate([{ opacity: 0, transform: 'translateY(28px)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.2,.9,.25,1)' });
    rebuild(); refresh();
  }
  function closeModal() { if (!md || !vOpen) return; vOpen = false; md.classList.remove('open'); md.style.transform = ''; document.documentElement.classList.remove('ch-lock'); inp.value = ''; sync(); render(); }
  async function onDelete() {
    const c = cards[ci], btn = c.el.querySelector('.chm-del'), it = c.items[c.k]; if (!c.own || !it) return;
    if (!delArm) { delArm = 1; btn.classList.add('arm'); toast('Toca otra vez para borrar la chispa'); setTimeout(() => { delArm = 0; btn.classList.remove('arm'); }, 3500); return; }
    try { await B.deleteChispa(it); } catch (e) { toast('No se pudo borrar'); return; }
    mine = mine.filter((x) => x.id !== it.id); c.items = mine; c.k = Math.min(c.k, Math.max(0, mine.length - 1)); delArm = 0; toast('Chispa borrada'); paintCard(c); focus();
  }
  function send(template, okMsg) {
    const c = cards[ci], a = c && c.author; if (!a || c.own) { toast('Elige la chispa de un amigo para responderle'); return false; }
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
    cam.querySelector('.ch-cx').addEventListener('click', reqCloseCam);
    cam.querySelector('.ch-flip').addEventListener('click', () => { facing = facing === 'user' ? 'environment' : 'user'; startStream(); });
    cam.querySelector('.ch-shutter').addEventListener('click', takePhoto);
    cam.querySelector('.ch-redo').addEventListener('click', () => { setShot(null); startStream(); });
    cam.querySelector('.ch-ok').addEventListener('click', sendShot);
    cam.querySelector('.ch-file input').addEventListener('change', async (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f || !/^image\//.test(f.type)) return; try { setShot(await encode(await loadImg(f), false)); } catch (er) { toast('No se pudo leer la foto'); } });
    document.addEventListener('visibilitychange', () => { if (document.hidden) stopStream(); else if (cam.classList.contains('open') && !shot && cam.querySelector('.ch-err').hidden) startStream(); });
    document.addEventListener('keydown', (e) => { if (cam && cam.classList.contains('open') && e.key === 'Escape') reqCloseCam(); });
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
    ensureCam(); if (cam.classList.contains('open')) return; setShot(null); cam.classList.add('open'); document.documentElement.classList.add('ch-lock'); if (typeof pushNavView === 'function') pushNavView(closeCam); startStream();
  }
  function closeCam() { if (!cam || !cam.classList.contains('open')) return; stopStream(); cam.classList.remove('open', 'noshot'); if (!vOpen) document.documentElement.classList.remove('ch-lock'); setShot(null); }
  function reqCloseCam() { if (typeof closeTopNavView === 'function' && navStack.indexOf(closeCam) > -1) closeTopNavView(); else closeCam(); }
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
      closeCam(); if (typeof silentlyCloseNavView === 'function') silentlyCloseNavView(closeCam); toast('¡Chispa lanzada! Dura 24 h'); if (vOpen) ci = 0; await refresh();
    } catch (e) {
      const m = String(e && e.message || ''); toast(/relation|schema cache|Bucket not found|does not exist/i.test(m) ? 'Falta ejecutar migracion37.sql en Supabase' : /Máximo|Demasiado|Foto no|no se subió/i.test(m) ? m : 'No se pudo enviar la chispa. Inténtalo de nuevo');
    } finally { busy = false; ok.disabled = false; ok.classList.remove('busy'); }
  }

  /* ---------- Arranque ---------- */
  const open0 = window.openMessenger;
  if (typeof open0 === 'function') window.openMessenger = function () { const r = open0.apply(this, arguments); loaded = false; refresh(); return r; };
  setInterval(() => { if (!vOpen && typeof getCurrentMainView === 'function' && getCurrentMainView() === 'messenger') refresh(); }, 90000);
  window.svChispas = { refresh, open: openModal, close: requestClose, _state: () => ({ mine, groups, ci, cards: cards.length }) };   // solo para las pruebas del navegador
  render(); refresh();
})();
