/* =====================================================
   39 — Llamadas y videollamadas reales (WebRTC) (v72 · opciones y rediseño v78)
   · El audio/vídeo viaja DIRECTO entre los dos teléfonos (WebRTC, cifrado con DTLS-SRTP).
   · Señalización (invitación, SDP, candidatos ICE) por la tabla `call_signals` (migracion34.sql) con Realtime. Sin servidor propio y SIN migración nueva en la v78.
   · STUN público de Google por defecto. Para todas las redes móviles hace falta un servidor TURN (config.js → iceServers).
   · Solo suena si la app está abierta: avisar con la app cerrada exige notificaciones push (no incluidas).
   Flujo: invite → accept → offer → answer (+ ice) → connected · decline / hangup / busy.
   v78 (todo gratis y sin servidor):
   · Canal de datos WebRTC («sv») entre los dos teléfonos: avisa si la otra persona silencia el micro, apaga la cámara o comparte pantalla, y lleva las reacciones.
   · Activar la cámara en plena llamada de voz (renegociación; «negociación perfecta» para que no choquen dos ofertas a la vez).
   · Filtros de vídeo en tu cámara (canvas.captureStream + replaceTrack: lo ve también la otra persona). Compartir pantalla (donde el navegador lo permite).
   · Ahorro de datos, cancelación de ruido, indicador de calidad (getStats), tu cámara arrastrable/intercambiable, controles que se ocultan,
     reacciones, y «responder con un mensaje» al rechazar una llamada.
   ===================================================== */
(function () {
  'use strict';
  const B = window.SvBackend, $ = (id) => document.getElementById(id);
  const ov = $('callOverlay'); if (!ov) return;
  const ui = { remoteV: $('callVideoBg'), name: $('callOverlayName'), status: $('callOverlayStatus'), timer: $('callTimerDisplay'), avatar: $('callAvatarImg'),
    mute: $('callMuteBtn'), end: $('callEndBtn'), spk: $('callSpeakerBtn'), cam: $('callCamBtn'), more: $('callMoreBtn'), pip: $('callSelf'), selfInner: ov.querySelector('.call-self-inner'),
    btns: ov.querySelector('.call-btns'), chips: $('callChips'), reacts: $('callReacts') };
  const opts = { ringMs: 40000, incomingMs: 45000, disconnectMs: 9000 };       // configure() permite cambiarlo (pruebas)
  const toast = (t) => { if (window.SvSync && SvSync.toast) SvSync.toast(t); else if (typeof showAppToast === 'function') showAppToast(escapeHtml(String(t))); };
  const useServer = () => !opts.local && B && B.enabled;
  const iceServers = () => opts.iceServers || ((window.SOCIALINV_CONFIG || {}).iceServers && (window.SOCIALINV_CONFIG.iceServers.length) ? window.SOCIALINV_CONFIG.iceServers : [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }]);
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isLite = () => document.documentElement.classList.contains('lite');
  const S = (d) => '<svg viewBox="0 0 24 24">' + d + '</svg>';
  const ICON = {
    mic: S('<path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/>'),
    micOff: S('<line x1="1" y1="1" x2="23" y2="23"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6"/><path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.11 1.23"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/>'),
    cam: S('<path d="M23 7l-7 5 7 5V7z"/><rect x="1" y="5" width="15" height="14" rx="2"/>'),
    camOff: S('<path d="M16 16v1a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2m5.66 0H14a2 2 0 0 1 2 2v3.34l1 1L23 7v10"/><line x1="1" y1="1" x2="23" y2="23"/>'),
    flip: S('<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>'),
    fx: S('<path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9z"/><path d="M19 15l.8 1.9 1.9.8-1.9.8L19 20.4l-.8-1.9-1.9-.8 1.9-.8z"/>'),
    react: S('<circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/>'),
    screen: S('<rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/>'),
    noise: S('<line x1="4" y1="10" x2="4" y2="14"/><line x1="8" y1="6" x2="8" y2="18"/><line x1="12" y1="3" x2="12" y2="21"/><line x1="16" y1="7" x2="16" y2="17"/><line x1="20" y1="10" x2="20" y2="14"/>'),
    saver: S('<path d="M12 22c4.4 0 8-3.6 8-8 0-5-4-9-8-12-4 3-8 7-8 12 0 4.4 3.6 8 8 8z"/><path d="M12 22V12"/>'),
    msg: S('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'),
    lock: S('<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>')
  };
  const FILTERS = [['none', 'Normal', ''], ['bn', 'Blanco y negro', 'grayscale(1) contrast(1.1)'], ['sepia', 'Sepia', 'sepia(.85) contrast(1.05)'],
    ['calido', 'Cálido', 'sepia(.25) saturate(1.3) hue-rotate(-10deg) brightness(1.05)'], ['frio', 'Frío', 'saturate(1.1) hue-rotate(15deg) brightness(1.03) contrast(1.05)'],
    ['vivo', 'Vívido', 'saturate(1.6) contrast(1.1)'], ['suave', 'Suave', 'blur(.8px) brightness(1.08) saturate(1.05)'], ['luz', 'Más luz', 'brightness(1.3) contrast(.95)']];
  const FILTERS_OK = !!(window.CanvasRenderingContext2D && 'filter' in CanvasRenderingContext2D.prototype && HTMLCanvasElement.prototype.captureStream);   // Safari antiguo no tiene ctx.filter
  const EMOJIS = ['👍', '❤️', '😂', '😮', '👏', '🔥'];
  const QUICK = ['No puedo hablar ahora', 'Te llamo en un rato', '¿Es urgente?', 'Escríbeme por aquí'];
  const vConstraints = (f) => ({ facingMode: { ideal: f }, width: { ideal: 720 }, height: { ideal: 1280 }, frameRate: { ideal: 24, max: 30 } });

  let myKey = null, bc = null, call = null, lastSig = 0, unsub = null, pollT = 0, ready = false, ring = null, wake = null, idleT = 0;
  const remoteAudio = document.createElement('audio'); remoteAudio.autoplay = true; remoteAudio.setAttribute('playsinline', ''); remoteAudio.hidden = true; document.body.appendChild(remoteAudio);

  /* ---------- Transporte de señales ---------- */
  async function init() {
    if (ready) return true;
    if (opts.local) { myKey = opts.me; bc = new BroadcastChannel('socialinv-calls'); bc.onmessage = (e) => { const m = e.data; if (m && m.to === myKey) onSignal({ call_id: m.call_id, from_id: m.from, kind: m.kind, payload: m.payload }); }; ready = true; return true; }
    if (!useServer() || !B.myProfile) return false;
    try { myKey = (await B.myProfile()).id; } catch (e) { return false; }
    unsub = B.subscribeCallSignals(myKey, (row) => { if (row.id > lastSig) lastSig = row.id; onSignal(row); });
    pollT = setInterval(async () => { if (document.hidden) return; try { (await B.callSignalsSince(lastSig)).forEach((r) => { if (r.id > lastSig) { lastSig = r.id; onSignal(r); } }); } catch (e) { /* tabla sin crear o sin red */ } }, 20000);
    ready = true; return true;
  }
  function send(toKey, callId, kind, payload) {
    if (opts.local) { if (bc) bc.postMessage({ to: toKey, from: myKey, call_id: callId, kind, payload: payload || null }); return Promise.resolve(); }
    return B.callSignal(toKey, callId, kind, payload).catch((e) => { toast(/migracion|relation|does not exist/i.test(String(e.message)) ? 'Faltan las llamadas en el servidor: ejecuta migracion34.sql' : e.message); });
  }
  async function keyOf(username) {
    if (opts.local) return username;
    const u = usersData[username]; if (u && u.sid) return u.sid;
    try { const p = await B.profile(username); if (p) { if (u) u.sid = p.id; return p.id; } } catch (e) { /* sin red */ }
    return null;
  }
  async function userOf(key, hint) {            // quién llama: por id; el nombre que trae la señal solo se acepta si el perfil coincide con el id
    if (opts.local) return key;
    const known = Object.keys(usersData).find((k) => usersData[k].sid === key); if (known) return known;
    if (hint && typeof hint === 'string' && /^[A-Za-z0-9._]{1,40}$/.test(hint)) { try { const p = await B.profile(hint); if (p && p.id === key) { if (window.svEnsureUser) svEnsureUser(p); return p.username; } } catch (e) { /* sin red */ } }
    return null;
  }
  const available = () => !!(window.RTCPeerConnection && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && (!!opts.local || useServer());

  /* ---------- Interfaz ---------- */
  const fmt = (s) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  const hasSink = typeof remoteAudio.setSinkId === 'function';
  function setIcon(btn, svg, label) { const sp = btn.querySelector('span'); btn.querySelector('svg').outerHTML = svg; if (label && sp) sp.textContent = label; }
  function buildUi() {
    if (ui.built) return; ui.built = true;
    ui.self = document.createElement('video'); ui.self.muted = true; ui.self.autoplay = true; ui.self.setAttribute('playsinline', ''); ui.self.className = 'call-self-video'; ui.self.hidden = true; ui.selfInner.appendChild(ui.self);
    ui.pip.classList.add('pip-tr');
    /* Llamada entrante */
    ui.inc = document.createElement('div'); ui.inc.className = 'call-inc';
    const ph = '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>';
    ui.inc.innerHTML = '<div class="call-inc-col"><button type="button" class="call-btn end-call" id="callDeclineBtn" aria-label="Rechazar">' + S(ph) + '</button><small>Rechazar</small></div>' +
      '<div class="call-inc-col"><button type="button" class="call-btn accept" id="callAcceptBtn" aria-label="Aceptar">' + S(ph) + '</button><small>Aceptar</small></div>';
    ov.appendChild(ui.inc);
    ui.quick = document.createElement('div'); ui.quick.className = 'call-quick';
    ui.quick.innerHTML = '<button type="button" class="call-quick-open">' + ICON.msg.replace('<svg', '<svg style="width:16px;height:16px;vertical-align:-3px;margin-right:6px;stroke:#fff;fill:none;stroke-width:2"') + 'Responder con un mensaje</button><div class="call-quick-list"></div>';
    const ql = ui.quick.querySelector('.call-quick-list');
    QUICK.forEach((t) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.addEventListener('click', () => quickReply(t)); ql.appendChild(b); });
    ui.quick.querySelector('.call-quick-open').addEventListener('click', () => ui.quick.classList.toggle('open'));
    ov.appendChild(ui.quick);
    const quickFlip = document.createElement('button'); quickFlip.type = 'button'; quickFlip.className = 'sv-flip vid-only'; quickFlip.setAttribute('aria-label', 'Girar cámara'); quickFlip.innerHTML = ICON.flip; quickFlip.addEventListener('click', () => { flipCamera(); }); ov.appendChild(quickFlip);
    /* Hoja «Más» */
    ui.back = document.createElement('div'); ui.back.className = 'call-sheet-back'; ov.appendChild(ui.back);
    ui.sheet = document.createElement('div'); ui.sheet.className = 'call-sheet'; ui.sheet.id = 'callSheet';
    ui.sheet.innerHTML = '<div class="call-sheet-grip"></div>' +
      '<div class="call-pane" data-pane="menu"><div class="call-opts">' +
      '<button type="button" class="call-opt vid-only" id="callFxBtn">' + ICON.fx + 'Efectos</button>' +
      '<button type="button" class="call-opt vid-only" id="callFlipBtn">' + ICON.flip + 'Girar cámara</button>' +
      '<button type="button" class="call-opt" id="callReactBtn">' + ICON.react + 'Reacciones</button>' +
      '<button type="button" class="call-opt" id="callScreenBtn">' + ICON.screen + 'Compartir pantalla</button>' +
      '<button type="button" class="call-opt on" id="callNoiseBtn">' + ICON.noise + 'Reducir ruido</button>' +
      '<button type="button" class="call-opt vid-only" id="callSaverBtn">' + ICON.saver + 'Ahorro de datos</button></div></div>' +
      '<div class="call-pane" data-pane="fx" hidden><button type="button" class="call-back">‹ Volver</button><h4>Efectos de tu cámara</h4><div class="call-filters" id="callFilters"></div><h5 class="call-sub">Caras y personajes</h5><div id="callAR"></div></div>' +
      '<div class="call-pane" data-pane="react" hidden><button type="button" class="call-back">‹ Volver</button><h4>Reacciones</h4><div class="call-reactstrip" id="callReactStrip"></div></div>';
    ov.appendChild(ui.sheet);
    ui.fx = $('callFxBtn'); ui.flip = $('callFlipBtn'); ui.screen = $('callScreenBtn'); ui.noise = $('callNoiseBtn'); ui.saver = $('callSaverBtn'); ui.reactBtn = $('callReactBtn');
    const fl = $('callFilters'); FILTERS.forEach(([id, name]) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.f = id; b.textContent = name; b.addEventListener('click', () => setFilter(id)); fl.appendChild(b); });
    const rs = $('callReactStrip'); EMOJIS.forEach((e) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = e; b.setAttribute('aria-label', 'Reacción ' + e); b.addEventListener('click', () => { sendReaction(e); }); rs.appendChild(b); });
    ui.sheet.querySelectorAll('.call-back').forEach((b) => b.addEventListener('click', () => pane('menu')));
    ui.fx.addEventListener('click', () => pane('fx')); ui.reactBtn.addEventListener('click', () => pane('react'));
    if (!FILTERS_OK) ui.fx.hidden = true;
    if (!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia) || /Android|iPhone|iPad/i.test(navigator.userAgent)) ui.screen.hidden = true;     // en móviles los navegadores no dejan compartir pantalla
    ui.back.addEventListener('click', () => sheet(false)); ui.more.addEventListener('click', () => sheet(!ov.classList.contains('sheet-open')));
    ui.flip.addEventListener('click', () => { flipCamera(); });
    ui.screen.addEventListener('click', toggleScreen); ui.noise.addEventListener('click', toggleNoise); ui.saver.addEventListener('click', toggleSaver);
    /* Botones principales */
    ui.end.addEventListener('click', () => { if (call) endCall(call.state === 'ringing' && call.dir === 'out' ? 'cancel' : 'hangup'); });
    ui.inc.querySelector('#callDeclineBtn').addEventListener('click', () => { if (call) endCall('decline'); });
    ui.inc.querySelector('#callAcceptBtn').addEventListener('click', accept);
    ui.mute.addEventListener('click', toggleMute); ui.cam.addEventListener('click', toggleCam);
    if (!hasSink) ui.spk.style.display = 'none';        // sin la función del navegador no se muestra el botón
    ui.spk.addEventListener('click', cycleSink);
    /* Tu cámara: arrastrar a una esquina / tocar para intercambiar */
    let drag = null;
    ui.pip.addEventListener('pointerdown', (e) => { const r = ui.pip.getBoundingClientRect(); drag = { x: e.clientX, y: e.clientY, l: r.left, t: r.top, moved: false }; ui.pip.setPointerCapture && ui.pip.setPointerCapture(e.pointerId); });
    ui.pip.addEventListener('pointermove', (e) => {
      if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (!drag.moved && Math.hypot(dx, dy) < 8) return;
      drag.moved = true; ui.pip.classList.add('dragging'); ui.pip.className = ui.pip.className.replace(/\bpip-(tl|tr|bl|br)\b/g, '').trim() + ' dragging';
      ui.pip.style.left = Math.max(6, Math.min(innerWidth - ui.pip.offsetWidth - 6, drag.l + dx)) + 'px'; ui.pip.style.top = Math.max(6, Math.min(innerHeight - ui.pip.offsetHeight - 6, drag.t + dy)) + 'px'; ui.pip.style.right = 'auto'; ui.pip.style.bottom = 'auto';
    });
    const endDrag = () => {
      if (!drag) return; const d = drag; drag = null;
      if (!d.moved) { swapViews(); return; }
      const r = ui.pip.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, corner = (cy < innerHeight / 2 ? 't' : 'b') + (cx < innerWidth / 2 ? 'l' : 'r');
      ui.pip.classList.remove('dragging'); ui.pip.style.left = ui.pip.style.top = ui.pip.style.right = ui.pip.style.bottom = ''; ui.pip.classList.add('pip-' + corner);
    };
    ui.pip.addEventListener('pointerup', endDrag); ui.pip.addEventListener('pointercancel', () => { drag = null; ui.pip.classList.remove('dragging'); });
    /* Los controles se esconden en videollamada; cualquier toque los devuelve */
    ov.addEventListener('pointerdown', () => { ui.wasIdle = ov.classList.contains('idle'); touch(); }, true);
    ui.remoteV.addEventListener('click', () => { if (!ui.wasIdle && call && call.state === 'connected' && call.video && !ov.classList.contains('sheet-open')) { ov.classList.add('idle'); clearTimeout(idleT); } });   // un toque con los controles visibles los esconde; con ellos ocultos, los muestra
  }
  function pane(n) {
    ui.sheet.querySelectorAll('.call-pane').forEach((p) => { p.hidden = p.dataset.pane !== n; });
    if (n === 'fx') { paintFilters(); if (window.svAR) svAR.mountPicker($('callAR'), { dark: true, current: () => (call && call.fx ? call.fx.id : ''), onPick: setFx, track: () => (call ? call.rawTrack : null), onGame: (id) => { sheet(false); svGames.live.start(id, gameCtx()); } }); }
  }
  function sheet(open) { ov.classList.toggle('sheet-open', open); ui.more.setAttribute('aria-expanded', open ? 'true' : 'false'); ui.more.classList.toggle('on', open); if (open) { pane('menu'); ov.classList.remove('idle'); clearTimeout(idleT); } else touch(); }
  function touch() { ov.classList.remove('idle'); clearTimeout(idleT); if (call && call.state === 'connected' && call.video && !ov.classList.contains('sheet-open')) idleT = setTimeout(() => ov.classList.add('idle'), 5000); }
  function showUi() {
    buildUi(); const u = usersData[call.peerUser]; ui.avatar.src = (u && u.avatar) || 'source/imgs/user-default.png'; ui.name.textContent = (u && u.name) || call.peerUser;
    ov.classList.add('open'); ov.classList.toggle('video-call', call.video); ov.classList.toggle('incoming', call.dir === 'in' && call.state === 'ringing'); ov.classList.remove('connected', 'idle', 'sheet-open', 'peer-camoff', 'peer-scr', 'swapped');
    ui.timer.style.display = 'none'; ui.chips.textContent = ''; ui.quick.classList.remove('open');
    paintButtons();
    if (!call.navPushed) { call.navPushed = true; pushNavView(() => { call.navPushed = false; finish(); }); }
  }
  const setStatus = (t) => { ui.status.textContent = t; };
  const hasVideoTrack = (c) => !!(c && c.local && c.local.getVideoTracks().length);
  function paintButtons() {
    const c = call; if (!c) return; const camOn = hasVideoTrack(c) && !c.camOff;
    ui.mute.classList.toggle('muted', !!c.muted); setIcon(ui.mute, c.muted ? ICON.micOff : ICON.mic, c.muted ? 'Activar' : 'Micrófono');
    ui.cam.classList.toggle('muted', !camOn); setIcon(ui.cam, camOn ? ICON.cam : ICON.camOff, camOn ? 'Cámara' : (hasVideoTrack(c) ? 'Activar' : 'Cámara'));
    ui.self.classList.toggle('off', !!c.camOff); ui.noise.classList.toggle('on', c.ns !== false); ui.saver.classList.toggle('on', !!c.saver); ui.screen.classList.toggle('on', !!c.scr);
    ui.fx.classList.toggle('on', (!!c.filter && c.filter !== 'none') || !!c.fx);
  }
  function paintFilters() { ui.sheet.querySelectorAll('#callFilters button').forEach((b) => b.classList.toggle('on', b.dataset.f === ((call && call.filter) || 'none'))); }
  function paintChips() {
    const c = call; ui.chips.textContent = ''; if (!c || c.state !== 'connected') return;
    const add = (html) => { const d = document.createElement('span'); d.className = 'call-chip'; d.innerHTML = html; ui.chips.appendChild(d); return d; };
    if (c.peer && c.peer.mic === false) add(ICON.micOff + 'Micrófono silenciado');
    if (c.peer && c.peer.scr) add(ICON.screen + 'Comparte pantalla');
    if (c.q) { const q = add('<span class="call-q q' + c.q + '"><i></i><i></i><i></i></span>' + (c.q === 1 ? 'Conexión débil' : c.q === 2 ? 'Conexión regular' : '')); q.id = 'callQuality'; if (c.q === 3) q.setAttribute('aria-label', 'Buena conexión'); }
    if (c.scr && c.video) add(ICON.screen + 'Compartiendo tu pantalla');
  }
  function paintPeer() {
    const c = call; if (!c) return; const p = c.peer || {};
    ov.classList.toggle('peer-camoff', !!(c.video && c.remoteHasVideo && p.cam === false && !p.scr)); ov.classList.toggle('peer-scr', !!p.scr); paintChips();
  }
  function swapViews() {
    const c = call; if (!c || !c.local) return; c.swapped = !c.swapped; ov.classList.toggle('swapped', c.swapped);
    ui.remoteV.srcObject = c.swapped ? c.local : (c.remote || null); ui.self.srcObject = c.swapped ? (c.remote || null) : c.local;
    const mir = (c.facing === 'user' && !c.scr);
    ui.remoteV.style.transform = c.swapped && mir ? 'scaleX(-1)' : ''; ui.self.style.transform = !c.swapped && mir ? 'scaleX(-1)' : '';
    ui.remoteV.play().catch(() => {}); ui.self.play().catch(() => {}); touch();
  }

  /* ---------- Tono y vibración de llamada entrante ---------- */
  function startRing() {
    stopRing(); ring = { t: 0, ctx: null };
    try { ring.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* sin audio */ }
    const burst = () => {
      if (navigator.vibrate) navigator.vibrate([350, 150, 350]);
      const c = ring && ring.ctx; if (!c || c.state === 'suspended') return;
      [0, 0.45].forEach((d) => { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = 880; o.connect(g); g.connect(c.destination); const t0 = c.currentTime + d; g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.18, t0 + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.35); o.start(t0); o.stop(t0 + 0.4); });
    };
    burst(); ring.t = setInterval(burst, 2200);
  }
  function stopRing() { if (ring) { clearInterval(ring.t); if (ring.ctx) { try { ring.ctx.close(); } catch (e) { /* ya cerrado */ } } ring = null; if (navigator.vibrate) navigator.vibrate(0); } }

  /* ---------- Medios ---------- */
  function showSelf(c) {
    if (!c || !ui.self) return; const has = hasVideoTrack(c);
    if (!c.swapped) { ui.self.srcObject = has ? c.local : null; ui.self.hidden = !has; ui.self.style.transform = (c.facing === 'user' && !c.scr && !(c.pipe && c.pipe.mirrored)) ? 'scaleX(-1)' : 'none'; if (has) ui.self.play().catch(() => {}); }
    const ic = ui.selfInner.querySelector('svg'); if (ic) ic.style.display = has ? 'none' : '';
  }
  async function getMedia(c) {
    c.local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: c.video ? vConstraints('user') : false });
    c.facing = 'user'; c.ns = true; c.filter = 'none'; c.rawTrack = c.local.getVideoTracks()[0] || null; showSelf(c); paintButtons();
  }
  const sendSender = (c) => (c.pc ? c.pc.getSenders().find((x) => x.track && x.track.kind === 'video') || null : null);
  /* Cambia la pista de vídeo que se ENVÍA (cámara, cámara filtrada o pantalla). Con emisor activo: replaceTrack (sin renegociar).
     Sin él (primera vez, o quien solo RECIBÍA vídeo): addTrack reutiliza o crea el emisor, lo pasa a «enviar y recibir» y dispara la renegociación. */
  async function swapSendTrack(c, nt) {
    const old = c.local.getVideoTracks()[0], snd = sendSender(c);
    if (old && old !== nt) c.local.removeTrack(old); if (nt) { nt.enabled = !c.camOff; if (!c.local.getVideoTracks().includes(nt)) c.local.addTrack(nt); }
    if (c.pc) { if (snd) await snd.replaceTrack(nt || null); else if (nt) c.pc.addTrack(nt, c.local); }
    showSelf(c); applyQuality(c);
  }
  async function flipCamera() {
    const c = call; if (!c || !c.rawTrack || c.flipping || c.scr) { if (c && c.scr) toast('Deja de compartir la pantalla para girar la cámara'); return; } c.flipping = true;
    try {
      const next = c.facing === 'user' ? 'environment' : 'user', s = await navigator.mediaDevices.getUserMedia({ video: vConstraints(next) }), nt = s.getVideoTracks()[0], old = c.rawTrack;
      c.rawTrack = nt; c.facing = next;
      if (c.pipe) c.pipe.setSource(nt); else await swapSendTrack(c, nt);
      if (old) old.stop(); showSelf(c); sheet(false);
    } catch (e) { toast('No se pudo cambiar de cámara'); }
    c.flipping = false;
  }
  /* Filtros de color y efectos de cara: svAR.Processor (45-efectos-ar.js) dibuja la cámara + el efecto en un canvas; su captureStream es lo que se envía,
     así la otra persona también lo ve. Sin efecto ni filtro la tubería se apaga y vuelve la cámara original. */
  function ensurePipe(c) { if (!c.pipe) { c.pipe = new svAR.Processor(c.rawTrack, { lite: isLite(), css: '', onChange: () => showSelf(c) }); swapSendTrack(c, c.pipe.out); } return c.pipe; }
  /* Minijuegos (46-minijuegos.js): se dibujan sobre tu vídeo, así la otra persona te ve jugar; las puntuaciones viajan por el canal de datos */
  const gameCtx = () => { const c = call; return { me: () => 'Tú', send: dcSend, proc: () => { if (!c || !c.rawTrack || c.camOff || c.scr || !window.svAR) return null; c.game = true; return ensurePipe(c); }, release: () => { c.game = false; applyProc(c); } }; };
  function applyProc(c) {
    const css = (FILTERS.find((x) => x[0] === c.filter) || FILTERS[0])[2], fx = c.fx || null;
    if (!css && !fx && !c.game) { stopPipe(c, true); return; }
    if (!c.rawTrack || !window.svAR) return;
    ensurePipe(c); c.pipe.setCss(css); c.pipe.setEffect(fx);
  }
  function stopPipe(c, restore) {
    const p = c && c.pipe; if (!p) return; c.pipe = null; p.stop();
    if (restore && c.rawTrack && !c.scr) swapSendTrack(c, c.rawTrack);
  }
  function setFilter(id) {
    const c = call; if (!c || !c.rawTrack) return; if (c.scr) { toast('Deja de compartir la pantalla para usar efectos'); return; }
    c.filter = (FILTERS.find((x) => x[0] === id) || FILTERS[0])[0]; applyProc(c); paintFilters(); paintButtons();
  }
  function setFx(fx) {
    const c = call; if (!c || !c.rawTrack) return; if (c.scr) { toast('Deja de compartir la pantalla para usar efectos'); return; }
    c.fx = fx || null; applyProc(c); paintButtons();
  }

  /* ---------- Acciones de los botones ---------- */
  function toggleMute() { const c = call; if (!c || !c.local) return; c.muted = !c.muted; c.local.getAudioTracks().forEach((t) => { t.enabled = !c.muted; }); paintButtons(); sendState(); }
  async function toggleCam() {
    const c = call; if (!c || !c.local) return;
    if (!hasVideoTrack(c)) { await enableCamera(); return; }                      // llamada de voz → se activa la cámara en plena llamada
    c.camOff = !c.camOff; c.local.getVideoTracks().forEach((t) => { t.enabled = !c.camOff; }); if (c.rawTrack) c.rawTrack.enabled = !c.camOff; paintButtons(); sendState();
  }
  async function enableCamera() {
    const c = call; if (!c || c.upgrading) return; c.upgrading = true;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: vConstraints(c.facing || 'user') }), vt = s.getVideoTracks()[0];
      c.rawTrack = vt; c.camOff = false; c.video = true; c.hadVideo = true; c.filter = 'none';
      ov.classList.add('video-call'); await swapSendTrack(c, vt); showSelf(c); paintButtons(); sendState(); touch();
    } catch (e) { toast('Necesito permiso de la cámara'); }
    c.upgrading = false;
  }
  async function toggleScreen() {
    const c = call; if (!c) return;
    if (c.scr) { stopScreen(); return; }
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false }), t = s.getVideoTracks()[0]; c.scrStream = s; c.scr = true; c.video = true; c.hadVideo = true; ov.classList.add('video-call');
      t.onended = () => stopScreen(); if (c.pipe) { stopPipe(c, false); c.filter = 'none'; c.fx = null; } await swapSendTrack(c, t); paintButtons(); sendState(); paintChips(); sheet(false);
    } catch (e) { if (e && e.name !== 'NotAllowedError') toast('No se pudo compartir la pantalla'); }
  }
  async function stopScreen() {
    const c = call; if (!c || !c.scr) return; c.scr = false; const s = c.scrStream; c.scrStream = null; if (s) s.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    if (c.rawTrack && c.rawTrack.readyState === 'live') await swapSendTrack(c, c.rawTrack); else await swapSendTrack(c, null);
    showSelf(c); paintButtons(); sendState(); paintChips();
  }
  async function toggleNoise() {
    const c = call; if (!c || !c.local) return; const next = c.ns === false; const t = c.local.getAudioTracks()[0];
    try { if (t) await t.applyConstraints({ echoCancellation: true, noiseSuppression: next, autoGainControl: true }); c.ns = next; } catch (e) { toast('Tu dispositivo no permite cambiar la reducción de ruido'); }
    paintButtons();
  }
  function applyQuality(c) {
    if (!c || !c.pc) return; const snd = sendSender(c); if (!snd || !snd.track || snd.track.kind !== 'video') return;
    try { const p = snd.getParameters(); p.encodings = p.encodings && p.encodings.length ? p.encodings : [{}]; p.encodings[0].maxBitrate = c.saver ? 250000 : (c.scr ? 1500000 : 900000); p.encodings[0].scaleResolutionDownBy = c.saver ? 2 : 1; snd.setParameters(p).catch(() => {}); } catch (e) { /* no soportado */ }
  }
  function toggleSaver() { const c = call; if (!c) return; c.saver = !c.saver; applyQuality(c); paintButtons(); toast(c.saver ? 'Ahorro de datos activado: vídeo más ligero' : 'Calidad de vídeo normal'); }
  async function cycleSink() {
    const c = call; if (!c) return;
    try { const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput'); if (devs.length < 2) { toast('No hay otra salida de audio disponible'); return; } c.sink = ((c.sink || 0) + 1) % devs.length; await remoteAudio.setSinkId(devs[c.sink].deviceId); ui.spk.classList.toggle('muted', c.sink > 0); toast('Salida: ' + (devs[c.sink].label || 'dispositivo ' + (c.sink + 1))); }
    catch (e) { toast('No se pudo cambiar la salida de audio'); }
  }
  /* Reacciones (suben flotando; la otra persona las recibe por el canal de datos) */
  function floatReact(e, mine) {
    if (!ui.reacts) return; const d = document.createElement('div'); d.className = 'call-react-float'; d.textContent = e; d.style.left = (mine ? 55 + Math.random() * 35 : 8 + Math.random() * 35) + '%'; ui.reacts.appendChild(d);
    const end = () => d.remove(); if (reduce || !d.animate) { setTimeout(end, 1200); return; }
    d.animate([{ transform: 'translateY(0) scale(.6)', opacity: 0 }, { transform: 'translateY(-60px) scale(1.1)', opacity: 1, offset: .15 }, { transform: 'translateY(-' + (260 + Math.random() * 120) + 'px) scale(1)', opacity: 0 }], { duration: 2200, easing: 'ease-out' }).onfinish = end;
  }
  function sendReaction(e) { if (!call || !EMOJIS.includes(e)) return; floatReact(e, true); dcSend({ t: 're', e }); sheet(false); }
  /* Mensaje rápido al rechazar */
  function quickReply(txt) {
    const c = call; if (!c || c.dir !== 'in' || c.state !== 'ringing') return; const user = c.peerUser; endCall('decline');
    try { getOrCreateConversation(user).push({ from: myUsername, text: txt, time: 'Ahora', fullTime: typeof nowFull === 'function' ? nowFull() : '' }); if (window.svRenderChatMessages) svRenderChatMessages(); if (window.svRenderChatList) svRenderChatList(); toast('Mensaje enviado'); } catch (e) { /* sin chat */ }
  }

  /* ---------- Canal de datos entre los dos teléfonos ---------- */
  function dcSend(o) { const ch = call && call.dc; if (ch && ch.readyState === 'open') { try { ch.send(JSON.stringify(o)); } catch (e) { /* canal cerrándose */ } } }
  function sendState() { const c = call; if (!c) return; dcSend({ t: 'st', mic: !c.muted, cam: hasVideoTrack(c) && !c.camOff, scr: !!c.scr }); }
  function setupDc(ch) {
    if (!call) return; call.dc = ch; ch.onopen = sendState;
    ch.onmessage = (e) => {
      if (!call || typeof e.data !== 'string' || e.data.length > (e.data.startsWith('{"t":"gs"') ? 7500 : 300)) return; let m; try { m = JSON.parse(e.data); } catch (er) { return; }
      if (!m || typeof m !== 'object') return;
      if (m.t === 'st') { call.peer = { mic: m.mic !== false, cam: m.cam !== false, scr: m.scr === true }; paintPeer(); }
      else if (m.t === 're' && EMOJIS.includes(m.e)) floatReact(m.e, false);
      else if ((m.t === 'gm' || m.t === 'sc' || m.t === 'gs') && window.svGames) { const u = usersData[call.peerUser]; svGames.live.onMsg(m, (u && u.name) || call.peerUser, gameCtx()); }
    };
  }

  /* ---------- Calidad de la conexión ---------- */
  function startStats(c) {
    clearInterval(c.statT); c.lastLost = 0; c.lastRec = 0; c.badN = 0;
    c.statT = setInterval(async () => {
      if (!call || call !== c || !c.pc) return;
      try {
        const rep = await c.pc.getStats(); let rtt = null, lost = 0, rec = 0;
        rep.forEach((r) => { if (r.type === 'candidate-pair' && (r.nominated || r.state === 'succeeded') && typeof r.currentRoundTripTime === 'number') rtt = r.currentRoundTripTime; if (r.type === 'inbound-rtp' && !r.isRemote) { lost += r.packetsLost || 0; rec += r.packetsReceived || 0; } });
        const dl = Math.max(0, lost - c.lastLost), dr = Math.max(0, rec - c.lastRec); c.lastLost = lost; c.lastRec = rec; const loss = dr + dl > 20 ? dl / (dr + dl) : 0;
        const q = (rtt !== null && rtt > 0.5) || loss > 0.08 ? 1 : ((rtt !== null && rtt > 0.25) || loss > 0.03 ? 2 : 3);
        if (q !== c.q) { c.q = q; paintChips(); }
        c.badN = q === 1 ? c.badN + 1 : 0; if (c.badN === 2) { toast(c.video && !c.saver ? 'Conexión débil. Prueba «Ahorro de datos» en Más' : 'Conexión débil'); }
      } catch (e) { /* sin estadísticas */ }
    }, 2500);
  }

  /* ---------- Conexión ---------- */
  function makePc() {
    const pc = new RTCPeerConnection({ iceServers: iceServers(), bundlePolicy: 'max-bundle' }); call.pc = pc; call.pending = call.pending || [];
    call.local.getTracks().forEach((t) => pc.addTrack(t, call.local));
    if (call.dir === 'out') setupDc(pc.createDataChannel('sv', { ordered: true })); pc.ondatachannel = (e) => setupDc(e.channel);
    pc.onicecandidate = (e) => { if (e.candidate && call) send(call.peerKey, call.id, 'ice', { c: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate }); };
    pc.ontrack = (e) => {
      const st = e.streams[0] || new MediaStream([e.track]); call.remote = st; remoteAudio.srcObject = st; remoteAudio.play().catch(() => {});
      if (e.track.kind === 'video') { call.remoteHasVideo = true; if (!call.video) { call.video = true; call.hadVideo = true; ov.classList.add('video-call'); paintButtons(); } e.track.onunmute = () => paintPeer(); }
      if (!call.swapped) { ui.remoteV.srcObject = st; ui.remoteV.muted = true; ui.remoteV.play().catch(() => {}); } else { ui.self.srcObject = st; }
      paintPeer();
    };
    pc.onnegotiationneeded = async () => {       // cambios en plena llamada (activar cámara, compartir pantalla): oferta nueva
      if (!call || call.pc !== pc || !call.negOn || call.making) return;
      try { call.making = true; const o = await pc.createOffer(); if (pc.signalingState !== 'stable') return; await pc.setLocalDescription(o); send(call.peerKey, call.id, 'offer', { sdp: pc.localDescription.sdp }); }
      catch (e) { /* choque de ofertas: lo resuelve la otra parte */ } finally { if (call) call.making = false; }
    };
    pc.onconnectionstatechange = () => {
      if (!call || call.pc !== pc) return; const s = pc.connectionState;
      if (s === 'connected') {
        clearTimeout(call.discT);
        if (call.state !== 'connected') { call.state = 'connected'; call.t0 = Date.now(); ov.classList.add('connected'); ui.timer.style.display = 'block'; ui.timer.textContent = '0:00'; call.tick = setInterval(() => { ui.timer.textContent = fmt(Math.round((Date.now() - call.t0) / 1000)); }, 1000); capBitrate(pc); keepAwake(); startStats(call); sendState(); touch(); paintChips(); }
        setStatus(call.video ? '' : 'En llamada');
      }
      else if (s === 'disconnected') { setStatus('Reconectando…'); clearTimeout(call.discT); call.discT = setTimeout(() => { if (call && call.pc === pc && pc.connectionState !== 'connected') endCall('lost'); }, opts.disconnectMs); }
      else if (s === 'failed') endCall('failed');
    };
    return pc;
  }
  function capBitrate(pc) { try { applyQuality(call); } catch (e) { /* no soportado */ } }
  async function keepAwake() { try { if (navigator.wakeLock) wake = await navigator.wakeLock.request('screen'); } catch (e) { /* sin permiso */ } }
  async function flushIce() { while (call && call.pc && call.pc.remoteDescription && call.pending.length) { try { await call.pc.addIceCandidate(call.pending.shift()); } catch (e) { /* candidato obsoleto */ } } }

  /* ---------- Acciones ---------- */
  async function start(username, video) {
    if (call) { toast('Ya estás en una llamada'); return; }
    if (!available()) { toast(window.RTCPeerConnection ? 'Las llamadas necesitan tu cuenta conectada al servidor' : 'Tu navegador no admite llamadas'); return; }
    if (!(await init())) { toast('No se pudo preparar la llamada'); return; }
    const peer = await keyOf(username); if (!peer) { toast('No se pudo iniciar la llamada'); return; }
    call = { id: uuid(), dir: 'out', state: 'ringing', peerKey: peer, peerUser: username, video: !!video, hadVideo: !!video, pending: [] };
    showUi(); setStatus(video ? 'Videollamada…' : 'Llamando…');
    try { await getMedia(call); } catch (e) { const c = call; call = null; hideUi(c); toast(video ? 'Necesito permiso de cámara y micrófono para llamar' : 'Necesito permiso del micrófono para llamar'); return; }
    send(peer, call.id, 'invite', { video: !!video, u: myUsername });
    call.ringT = setTimeout(() => { if (call && call.state === 'ringing') endCall('missed'); }, opts.ringMs);
  }
  async function accept() {
    const c = call; if (!c || c.dir !== 'in' || c.state !== 'ringing') return;
    stopRing(); clearTimeout(c.ringT); c.state = 'connecting'; ov.classList.remove('incoming'); setStatus('Conectando…');
    try { await getMedia(c); } catch (e) { toast('Necesito permiso para el micrófono' + (c.video ? ' y la cámara' : '')); endCall('decline'); return; }
    if (call !== c) return;
    send(c.peerKey, c.id, 'accept', {}); if (c.early) { handleOffer(c.early); c.early = null; }
  }
  /* Oferta entrante (la primera o una de plena llamada). «Negociación perfecta»: si las dos partes ofrecen a la vez, cede la que RECIBIÓ la llamada. */
  async function handleOffer(p) {
    const c = call; if (!c) return; const pc = c.pc || makePc(), polite = c.dir === 'in', collision = c.making || pc.signalingState !== 'stable';
    if (collision && !polite) return;
    if (collision) { try { await pc.setLocalDescription({ type: 'rollback' }); } catch (e) { /* ya estable */ } }
    await pc.setRemoteDescription({ type: 'offer', sdp: p.sdp }); await flushIce(); const a = await pc.createAnswer(); await pc.setLocalDescription(a); send(c.peerKey, c.id, 'answer', { sdp: a.sdp }); c.negOn = true;
  }
  const reasons = { cancel: null, hangup: null, decline: null, missed: 'Llamada perdida', rejected: 'Llamada rechazada', busy: 'Ocupado', failed: 'Llamada fallida', lost: 'Llamada interrumpida' };
  function endCall(reason) {
    if (!call || call.ending) return; call.ending = true; call.endReason = reason;
    const c = call;
    if (reason === 'hangup' || reason === 'cancel' || reason === 'missed' || reason === 'failed' || reason === 'lost') send(c.peerKey, c.id, 'hangup', {});
    else if (reason === 'decline') send(c.peerKey, c.id, 'decline', {});
    if (c.navPushed) closeTopNavView(); else finish();
  }
  function hideUi(c) {
    stopRing(); clearTimeout(idleT); ov.classList.remove('open', 'video-call', 'incoming', 'connected', 'idle', 'sheet-open', 'peer-camoff', 'peer-scr', 'swapped'); ui.chips && (ui.chips.textContent = '');
    if (ui.self) { ui.self.hidden = true; ui.self.srcObject = null; ui.self.style.transform = ''; } ui.remoteV.srcObject = null; ui.remoteV.style.transform = ''; remoteAudio.srcObject = null; if (ui.reacts) ui.reacts.textContent = '';
    const ic = ui.selfInner && ui.selfInner.querySelector('svg'); if (ic) ic.style.display = '';
    if (c) { clearInterval(c.tick); clearInterval(c.statT); clearTimeout(c.ringT); clearTimeout(c.discT); }
  }
  function finish() {
    const c = call; if (!c) return; call = null; c.ending = true;
    hideUi(c); stopPipe(c, false); try { if (c.dc) c.dc.close(); } catch (e) { /* ya cerrado */ } try { if (c.pc) c.pc.close(); } catch (e) { /* ya cerrada */ }
    [c.local, c.scrStream].forEach((s) => { if (s) s.getTracks().forEach((t) => t.stop()); }); if (c.rawTrack) c.rawTrack.stop();
    if (wake) { try { wake.release(); } catch (e) { /* ya liberado */ } wake = null; }
    const secs = c.t0 ? Math.round((Date.now() - c.t0) / 1000) : 0;
    if (c.dir === 'out') log(c, secs);                          // el registro en el chat lo escribe quien llama (así no se duplica)
    if (c.endReason === 'rejected') toast('Rechazó la llamada'); else if (c.endReason === 'busy') toast('Está en otra llamada'); else if (c.endReason === 'failed') toast('No se pudo conectar. Si ocurre siempre, la red necesita un servidor TURN');
  }
  function log(c, secs) {
    const r = c.endReason, vid = c.video || c.hadVideo, txt = secs > 0 ? (vid ? '📹 Videollamada · ' : '📞 Llamada · ') + fmt(secs) : '📞 ' + (reasons[r] || (r === 'cancel' ? 'Llamada cancelada' : 'Llamada perdida'));
    const th = (conversations[c.peerUser] || (conversations[c.peerUser] = [])); th.push({ from: myUsername, text: txt, time: new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), fullTime: typeof nowFull === 'function' ? nowFull() : '' });
    if (window.svRenderChatMessages) svRenderChatMessages(); if (window.svRenderChatList) svRenderChatList();
  }

  /* ---------- Señales entrantes ---------- */
  async function onSignal(m) {
    try {
      const k = m.kind, p = m.payload || {};
      if (k === 'invite') {
        if (call) { send(m.from_id, m.call_id, 'busy', {}); return; }
        if (!UUID.test(String(m.call_id))) return;
        const user = await userOf(m.from_id, p.u); if (!user) return; if (call) { send(m.from_id, m.call_id, 'busy', {}); return; }
        call = { id: m.call_id, dir: 'in', state: 'ringing', peerKey: m.from_id, peerUser: user, video: !!p.video, hadVideo: !!p.video, pending: [] };
        showUi(); setStatus(call.video ? 'Videollamada entrante' : 'Llamada entrante'); startRing();
        call.ringT = setTimeout(() => { if (call && call.state === 'ringing') endCall('ignore'); }, opts.incomingMs);
        return;
      }
      if (!call || m.call_id !== call.id || m.from_id !== call.peerKey) return;      // solo se atienden señales de la llamada en curso
      if (k === 'accept' && call.dir === 'out' && call.state === 'ringing') {
        clearTimeout(call.ringT); call.state = 'connecting'; setStatus('Conectando…'); const pc = makePc();
        const o = await pc.createOffer(); await pc.setLocalDescription(o); send(call.peerKey, call.id, 'offer', { sdp: o.sdp });
      } else if (k === 'offer' && typeof p.sdp === 'string' && p.sdp.length < 8000) {
        if (call.state === 'ringing') call.early = p; else await handleOffer(p);
      } else if (k === 'answer' && call.pc && call.pc.signalingState === 'have-local-offer' && typeof p.sdp === 'string' && p.sdp.length < 8000) { await call.pc.setRemoteDescription({ type: 'answer', sdp: p.sdp }); call.negOn = true; await flushIce(); }
      else if (k === 'ice' && p.c && typeof p.c.candidate === 'string' && p.c.candidate.length < 600) { call.pending.push(p.c); await flushIce(); }
      else if (k === 'decline' && call.dir === 'out') endCall('rejected');
      else if (k === 'busy' && call.dir === 'out') endCall('busy');
      else if (k === 'hangup') { call.endReason = call.dir === 'in' && call.state === 'ringing' ? 'missed' : (call.endReason || 'hangup'); call.ending = true; if (call.navPushed) closeTopNavView(); else finish(); }
    } catch (e) { if (call) endCall('failed'); }
  }

  window.svCalls = {
    start, available,
    state: () => (call ? call.state : 'idle'),
    configure(o) { Object.assign(opts, o || {}); return init(); },      // pruebas: configure({ local: true, me: 'alice', iceServers: [] })
    _stream: () => (call && call.remote) || null,
    _local: () => (call && call.local) || null,
    _call: () => call,                                                  // solo pruebas
    filters: FILTERS.map((f) => f[0]),
    setFx: (id) => setFx(id ? svAR.get(id) : null), _gameCtx: () => gameCtx()           // pruebas
  };
  if (useServer()) { B.onAuth && B.onAuth((ev) => { if (ev === 'SIGNED_IN') setTimeout(init, 1500); }); B.session && B.session().then((s) => { if (s) setTimeout(init, 1500); }); }
})();
