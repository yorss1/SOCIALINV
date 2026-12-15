/* =====================================================
   39 — Llamadas y videollamadas reales (WebRTC) (v72)
   Antes: una simulación (a los 3 s decía «Conectado» sin hablar con nadie). Ahora:
   · El audio/vídeo viaja DIRECTO entre los dos teléfonos (WebRTC, cifrado de extremo a extremo con DTLS-SRTP).
   · Señalización (invitación, SDP, candidatos ICE) por la tabla `call_signals` (migracion34.sql) con Realtime; sin servidor propio.
   · STUN público de Google por defecto. Para que funcione en TODAS las redes móviles hace falta un servidor TURN (config.js → iceServers).
   · Solo suena si la app está abierta: avisar con la app cerrada exige notificaciones push (no incluidas).
   Flujo: invite → accept → offer → answer (+ ice en ambos sentidos) → connected · decline / hangup / busy.
   ===================================================== */
(function () {
  'use strict';
  const B = window.SvBackend, $ = (id) => document.getElementById(id);
  const ov = $('callOverlay'); if (!ov) return;
  const ui = { remoteV: $('callVideoBg'), name: $('callOverlayName'), status: $('callOverlayStatus'), timer: $('callTimerDisplay'), avatar: $('callAvatarImg'),
    mute: $('callMuteBtn'), end: $('callEndBtn'), spk: $('callSpeakerBtn'), flip: $('callFlipBtn'), selfInner: ov.querySelector('.call-self-inner'), btns: ov.querySelector('.call-btns') };
  const opts = { ringMs: 40000, incomingMs: 45000, disconnectMs: 9000 };       // configure() permite cambiarlo (pruebas)
  const toast = (t) => { if (window.SvSync && SvSync.toast) SvSync.toast(t); else if (typeof showAppToast === 'function') showAppToast(escapeHtml(String(t))); };
  const useServer = () => !opts.local && B && B.enabled;
  const iceServers = () => opts.iceServers || ((window.SOCIALINV_CONFIG || {}).iceServers && (window.SOCIALINV_CONFIG.iceServers.length) ? window.SOCIALINV_CONFIG.iceServers : [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }]);
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const SVG_PH = '<svg viewBox="0 0 24 24"><path d="M23 7l-7 5 7 5V7z"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>';

  let myKey = null, bc = null, call = null, lastSig = 0, unsub = null, pollT = 0, ready = false, ring = null, wake = null;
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
  function buildUi() {
    if (ui.built) return; ui.built = true;
    ui.self = document.createElement('video'); ui.self.muted = true; ui.self.autoplay = true; ui.self.setAttribute('playsinline', ''); ui.self.className = 'call-self-video'; ui.self.hidden = true; ui.selfInner.appendChild(ui.self);
    ui.cam = document.createElement('div'); ui.cam.className = 'call-btn cam'; ui.cam.id = 'callCamBtn'; ui.cam.setAttribute('role', 'button'); ui.cam.setAttribute('aria-label', 'Cámara'); ui.cam.innerHTML = SVG_PH; ui.cam.style.display = 'none'; ui.btns.insertBefore(ui.cam, ui.end);
    ui.inc = document.createElement('div'); ui.inc.className = 'call-inc';
    ui.inc.innerHTML = '<div class="call-inc-col"><div class="call-btn end-call" id="callDeclineBtn" role="button" aria-label="Rechazar"><svg viewBox="0 0 24 24"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/></svg></div><small>Rechazar</small></div>' +
      '<div class="call-inc-col"><div class="call-btn accept" id="callAcceptBtn" role="button" aria-label="Aceptar"><svg viewBox="0 0 24 24"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/></svg></div><small>Aceptar</small></div>';
    ov.appendChild(ui.inc);
    ui.end.addEventListener('click', () => { if (call) endCall(call.state === 'ringing' && call.dir === 'out' ? 'cancel' : 'hangup'); });
    ui.inc.querySelector('#callDeclineBtn').addEventListener('click', () => { if (call) endCall('decline'); });
    ui.inc.querySelector('#callAcceptBtn').addEventListener('click', accept);
    ui.mute.addEventListener('click', () => { if (!call || !call.local) return; call.muted = !call.muted; call.local.getAudioTracks().forEach((t) => { t.enabled = !call.muted; }); ui.mute.classList.toggle('muted', call.muted); });
    ui.cam.addEventListener('click', () => { if (!call || !call.local) return; call.camOff = !call.camOff; call.local.getVideoTracks().forEach((t) => { t.enabled = !call.camOff; }); ui.cam.classList.toggle('muted', call.camOff); ui.self.style.opacity = call.camOff ? '.25' : '1'; });
    ui.flip.addEventListener('click', flipCamera);
    const sinkOk = typeof remoteAudio.setSinkId === 'function'; if (!sinkOk) ui.spk.style.display = 'none';        // sin función no se muestra el botón
    ui.spk.addEventListener('click', async () => { try { const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput'); if (devs.length < 2) { toast('No hay otra salida de audio disponible'); return; } call.sink = ((call.sink || 0) + 1) % devs.length; await remoteAudio.setSinkId(devs[call.sink].deviceId); ui.spk.classList.toggle('muted', call.sink > 0); } catch (e) { toast('No se pudo cambiar la salida de audio'); } });
  }
  function showUi() {
    buildUi(); const u = usersData[call.peerUser]; ui.avatar.src = (u && u.avatar) || 'source/imgs/user-default.png'; ui.name.textContent = (u && u.name) || call.peerUser;
    ov.classList.add('open'); ov.classList.toggle('video-call', call.video); ov.classList.toggle('incoming', call.dir === 'in' && call.state === 'ringing'); ov.classList.remove('connected');
    ui.timer.style.display = 'none'; ui.flip.style.display = call.video ? 'flex' : 'none'; ui.cam.style.display = call.video ? 'flex' : 'none';
    ui.mute.classList.remove('muted'); ui.cam.classList.remove('muted'); ui.self.style.opacity = '1';
    if (!call.navPushed) { call.navPushed = true; pushNavView(() => { call.navPushed = false; finish(); }); }
  }
  const setStatus = (t) => { ui.status.textContent = t; };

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
  async function getMedia(c) {
    const v = c.video ? { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 1280 }, frameRate: { ideal: 24, max: 30 } } : false;
    c.local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: v });
    c.facing = 'user'; if (c.video) { ui.self.srcObject = c.local; ui.self.hidden = false; ui.self.style.transform = 'scaleX(-1)'; ui.self.play().catch(() => {}); const ic = ui.selfInner.querySelector('svg'); if (ic) ic.style.display = 'none'; }
  }
  async function flipCamera() {
    if (!call || !call.video || !call.local || call.flipping) return; call.flipping = true;
    try {
      const next = call.facing === 'user' ? 'environment' : 'user', s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: next }, width: { ideal: 720 }, height: { ideal: 1280 } } }), nt = s.getVideoTracks()[0];
      const old = call.local.getVideoTracks()[0]; const snd = call.pc && call.pc.getSenders().find((x) => x.track && x.track.kind === 'video'); if (snd) await snd.replaceTrack(nt);
      if (old) { call.local.removeTrack(old); old.stop(); } call.local.addTrack(nt); call.facing = next; ui.self.srcObject = call.local; ui.self.style.transform = next === 'user' ? 'scaleX(-1)' : 'none';
    } catch (e) { toast('No se pudo cambiar de cámara'); }
    call.flipping = false;
  }

  /* ---------- Conexión ---------- */
  function makePc() {
    const pc = new RTCPeerConnection({ iceServers: iceServers(), bundlePolicy: 'max-bundle' }); call.pc = pc; call.pending = call.pending || [];
    call.local.getTracks().forEach((t) => pc.addTrack(t, call.local));
    pc.onicecandidate = (e) => { if (e.candidate && call) send(call.peerKey, call.id, 'ice', { c: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate }); };
    pc.ontrack = (e) => { const st = e.streams[0] || new MediaStream([e.track]); call.remote = st; remoteAudio.srcObject = st; remoteAudio.play().catch(() => {}); ui.remoteV.srcObject = st; ui.remoteV.muted = true; ui.remoteV.play().catch(() => {}); };
    pc.onconnectionstatechange = () => {
      if (!call || call.pc !== pc) return; const s = pc.connectionState;
      if (s === 'connected') { clearTimeout(call.discT); if (call.state !== 'connected') { call.state = 'connected'; call.t0 = Date.now(); ov.classList.add('connected'); ui.timer.style.display = 'block'; ui.timer.textContent = '0:00'; call.tick = setInterval(() => { ui.timer.textContent = fmt(Math.round((Date.now() - call.t0) / 1000)); }, 1000); capBitrate(pc); keepAwake(); } setStatus(call.video ? '' : 'En llamada'); }
      else if (s === 'disconnected') { setStatus('Reconectando…'); clearTimeout(call.discT); call.discT = setTimeout(() => { if (call && call.pc === pc && pc.connectionState !== 'connected') endCall('lost'); }, opts.disconnectMs); }
      else if (s === 'failed') endCall('failed');
    };
    return pc;
  }
  function capBitrate(pc) { try { pc.getSenders().forEach((s) => { if (s.track && s.track.kind === 'video') { const p = s.getParameters(); p.encodings = p.encodings && p.encodings.length ? p.encodings : [{}]; p.encodings[0].maxBitrate = 900000; s.setParameters(p).catch(() => {}); } }); } catch (e) { /* no soportado */ } }
  async function keepAwake() { try { if (navigator.wakeLock) wake = await navigator.wakeLock.request('screen'); } catch (e) { /* sin permiso */ } }
  async function flushIce() { while (call && call.pc && call.pc.remoteDescription && call.pending.length) { try { await call.pc.addIceCandidate(call.pending.shift()); } catch (e) { /* candidato obsoleto */ } } }

  /* ---------- Acciones ---------- */
  async function start(username, video) {
    if (call) { toast('Ya estás en una llamada'); return; }
    if (!available()) { toast(window.RTCPeerConnection ? 'Las llamadas necesitan tu cuenta conectada al servidor' : 'Tu navegador no admite llamadas'); return; }
    if (!(await init())) { toast('No se pudo preparar la llamada'); return; }
    const peer = await keyOf(username); if (!peer) { toast('No se pudo iniciar la llamada'); return; }
    call = { id: uuid(), dir: 'out', state: 'ringing', peerKey: peer, peerUser: username, video: !!video, pending: [] };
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
  async function handleOffer(p) { const pc = call.pc || makePc(); await pc.setRemoteDescription({ type: 'offer', sdp: p.sdp }); await flushIce(); const a = await pc.createAnswer(); await pc.setLocalDescription(a); send(call.peerKey, call.id, 'answer', { sdp: a.sdp }); }
  const reasons = { cancel: null, hangup: null, decline: null, missed: 'Llamada perdida', rejected: 'Llamada rechazada', busy: 'Ocupado', failed: 'Llamada fallida', lost: 'Llamada interrumpida' };
  function endCall(reason) {
    if (!call || call.ending) return; call.ending = true; call.endReason = reason;
    const c = call;
    if (reason === 'hangup' || reason === 'cancel' || reason === 'missed' || reason === 'failed' || reason === 'lost') send(c.peerKey, c.id, 'hangup', {});
    else if (reason === 'decline') send(c.peerKey, c.id, 'decline', {});
    if (c.navPushed) closeTopNavView(); else finish();
  }
  function hideUi(c) {
    stopRing(); ov.classList.remove('open', 'video-call', 'incoming', 'connected'); ui.self.hidden = true; ui.self.srcObject = null; ui.remoteV.srcObject = null; remoteAudio.srcObject = null;
    const ic = ui.selfInner && ui.selfInner.querySelector('svg'); if (ic) ic.style.display = '';
    if (c) { clearInterval(c.tick); clearTimeout(c.ringT); clearTimeout(c.discT); }
  }
  function finish() {
    const c = call; if (!c) return; call = null; c.ending = true;
    hideUi(c); try { if (c.pc) c.pc.close(); } catch (e) { /* ya cerrada */ } if (c.local) c.local.getTracks().forEach((t) => t.stop());
    if (wake) { try { wake.release(); } catch (e) { /* ya liberado */ } wake = null; }
    const secs = c.t0 ? Math.round((Date.now() - c.t0) / 1000) : 0;
    if (c.dir === 'out') log(c, secs);                          // el registro en el chat lo escribe quien llama (así no se duplica)
    if (c.endReason === 'rejected') toast('Rechazó la llamada'); else if (c.endReason === 'busy') toast('Está en otra llamada'); else if (c.endReason === 'failed') toast('No se pudo conectar. Si ocurre siempre, la red necesita un servidor TURN');
  }
  function log(c, secs) {
    const r = c.endReason, txt = secs > 0 ? (c.video ? '📹 Videollamada · ' : '📞 Llamada · ') + fmt(secs) : '📞 ' + (reasons[r] || (r === 'cancel' ? 'Llamada cancelada' : 'Llamada perdida'));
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
        call = { id: m.call_id, dir: 'in', state: 'ringing', peerKey: m.from_id, peerUser: user, video: !!p.video, pending: [] };
        showUi(); setStatus(call.video ? 'Videollamada entrante' : 'Llamada entrante'); startRing();
        call.ringT = setTimeout(() => { if (call && call.state === 'ringing') endCall('ignore'); }, opts.incomingMs);
        return;
      }
      if (!call || m.call_id !== call.id || m.from_id !== call.peerKey) return;      // solo se atienden señales de la llamada en curso
      if (k === 'accept' && call.dir === 'out' && call.state === 'ringing') {
        clearTimeout(call.ringT); call.state = 'connecting'; setStatus('Conectando…'); const pc = makePc();
        const o = await pc.createOffer(); await pc.setLocalDescription(o); send(call.peerKey, call.id, 'offer', { sdp: o.sdp });
      } else if (k === 'offer' && call.dir === 'in' && typeof p.sdp === 'string' && p.sdp.length < 8000) {
        if (call.state === 'ringing') call.early = p; else await handleOffer(p);
      } else if (k === 'answer' && call.dir === 'out' && call.pc && typeof p.sdp === 'string' && p.sdp.length < 8000) { await call.pc.setRemoteDescription({ type: 'answer', sdp: p.sdp }); await flushIce(); }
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
    _local: () => (call && call.local) || null
  };
  if (useServer()) { B.onAuth && B.onAuth((ev) => { if (ev === 'SIGNED_IN') setTimeout(init, 1500); }); B.session && B.session().then((s) => { if (s) setTimeout(init, 1500); }); }
})();
