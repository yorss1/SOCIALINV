/* =====================================================
   44 — SALAS de videollamada para varias personas (v79 · migracion39.sql)
   · Se crea una sala, se comparte el ENLACE (copiar / compartir / por mensaje directo) y quien lo abre entra tras una vista previa.
   · Malla WebRTC: cada persona se conecta directo con las demás (pensado para 2–6; por defecto 4). Gratis y sin servidor de medios.
     Quien entra DESPUÉS ofrece a quienes ya están (así nunca chocan las dos ofertas); los cambios en plena llamada usan «negociación perfecta».
   · Señalización por `room_signals` + Realtime con respaldo de sondeo; estado de la sala (miembros, bloqueo, fin) por funciones del servidor.
   · Quien creó la sala puede bloquearla, sacar gente y terminarla para todos; si se va, pasa a la persona más antigua.
   · Canal de datos WebRTC entre cada par: estado de micro/cámara y reacciones. Los efectos de cámara llegarán en la etapa de filtros.
   ===================================================== */
(function () {
  'use strict';
  const B = window.SvBackend, UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, TOKEN = /^[0-9a-f]{32}$/;
  const opts = { local: false, me: null, iceServers: null, pollMs: 3000, stateMs: 6000 };
  const toast = (t) => { if (window.SvSync && SvSync.toast) SvSync.toast(t); else if (typeof showAppToast === 'function') showAppToast(escapeHtml(String(t))); };
  const esc = (s) => escapeHtml(String(s == null ? '' : s));
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const S = (d) => '<svg viewBox="0 0 24 24">' + d + '</svg>';
  const IC = {
    mic: S('<path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/>'),
    micOff: S('<line x1="1" y1="1" x2="23" y2="23"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6"/><path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.11 1.23"/><line x1="12" y1="19" x2="12" y2="23"/>'),
    cam: S('<path d="M23 7l-7 5 7 5V7z"/><rect x="1" y="5" width="15" height="14" rx="2"/>'),
    camOff: S('<path d="M16 16v1a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2m5.66 0H14a2 2 0 0 1 2 2v3.34l1 1L23 7v10"/><line x1="1" y1="1" x2="23" y2="23"/>'),
    more: S('<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>'),
    user: S('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" y1="8" x2="19" y2="14"/><line x1="16" y1="11" x2="22" y2="11"/>'),
    leave: S('<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>'),
    flip: S('<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>'),
    react: S('<circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/>'),
    lock: S('<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>'),
    unlock: S('<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>'),
    end: S('<circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>'),
    link: S('<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>'),
    send: S('<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>'),
    fx: S('<path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9z"/><path d="M19 15l.8 1.9 1.9.8-1.9.8L19 20.4l-.8-1.9-1.9-.8 1.9-.8z"/>'),
    group: S('<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>')
  };
  const EMOJIS = ['👍', '❤️', '😂', '😮', '👏', '🔥'];
  const iceServers = () => opts.iceServers || ((window.SOCIALINV_CONFIG || {}).iceServers && window.SOCIALINV_CONFIG.iceServers.length ? window.SOCIALINV_CONFIG.iceServers : [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }]);
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
  const hex32 = () => { const a = new Uint8Array(16); crypto.getRandomValues(a); return [...a].map((x) => x.toString(16).padStart(2, '0')).join(''); };
  const linkFor = (token) => location.origin + location.pathname + '#sala-' + token;
  const ok = () => !!(window.RTCPeerConnection && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

  /* ---------- Transportes: servidor (Supabase) y local (pruebas, dos pestañas del mismo navegador) ---------- */
  const serverT = {
    me: () => B.myProfile().then((p) => p.id),
    create: (t, v, m) => B.createRoom(t, v, m), peek: (tok) => B.peekRoom(tok), join: (tok) => B.joinRoom(tok), state: (id) => B.roomState(id), leave: (id) => B.leaveRoom(id),
    admin: (id, a, u) => B.roomAdmin(id, a, u), signal: (id, to, k, p) => B.roomSignal(id, to, k, p), since: (id, after) => B.roomSignalsSince(id, after),
    subscribe: (id, me, onS, onM) => B.subscribeRoom(id, me, onS, onM)
  };
  let bc = null;
  const lk = (id) => 'svroom:' + id, load = (id) => { try { return JSON.parse(localStorage.getItem(lk(id))); } catch (e) { return null; } };
  const byToken = (tok) => { const id = localStorage.getItem('svroom-tok:' + tok); return id ? load(id) : null; };
  const save = (st) => { localStorage.setItem(lk(st.room.id), JSON.stringify(st)); localStorage.setItem('svroom-tok:' + st.room.invite_token, st.room.id); if (bc) bc.postMessage({ members: st.room.id }); };
  const profOf = (u) => { const d = (typeof usersData !== 'undefined' && usersData[u]) || {}; return { user_id: u, username: u, display_name: d.name || u, avatar_url: d.avatar || null }; };
  const gone = (m) => { throw new Error(m); };
  const active = (st) => st.members.filter((x) => !x.left_at);
  const localT = {
    me: async () => opts.me,
    async create(title, video, max) { const id = uuid(), st = { room: { id, host_id: opts.me, title: title || null, invite_token: hex32(), video: video !== false, locked: false, max_members: Math.max(2, Math.min(6, max || 4)), ended_at: null }, members: [Object.assign(profOf(opts.me), { joined_at: new Date().toISOString(), left_at: null, removed: false })] }; save(st); return st; },
    async peek(tok) { const st = byToken(tok); if (!st || st.room.ended_at) gone('Esta sala ya no existe'); const h = profOf(st.room.host_id); return { title: st.room.title, video: st.room.video, locked: st.room.locked, max_members: st.room.max_members, host_username: h.username, host_name: h.display_name, host_avatar: h.avatar_url, count: active(st).length }; },
    async join(tok) {
      const st = byToken(tok); if (!st || st.room.ended_at) gone('Esta sala ya no existe'); let m = st.members.find((x) => x.user_id === opts.me);
      if (m && m.removed) gone('Te sacaron de esta sala'); if (st.room.locked && opts.me !== st.room.host_id && !(m && !m.left_at)) gone('La sala está bloqueada');
      if (!(m && !m.left_at) && active(st).length >= st.room.max_members) gone('La sala está llena');
      const now = new Date().toISOString(); if (m) { m.left_at = null; m.joined_at = now; } else st.members.push(Object.assign(profOf(opts.me), { joined_at: now, left_at: null, removed: false })); save(st); return st;
    },
    async state(id) { const st = load(id); if (!st || st.room.ended_at || !st.members.some((x) => x.user_id === opts.me && !x.left_at && !x.removed)) gone('Ya no estás en esta sala'); return st; },
    async leave(id) { const st = load(id); if (!st) return; const m = st.members.find((x) => x.user_id === opts.me); if (m) m.left_at = new Date().toISOString(); const a = active(st); if (!a.length) st.room.ended_at = new Date().toISOString(); else if (st.room.host_id === opts.me) st.room.host_id = a[0].user_id; save(st); },
    async admin(id, act, u) {
      const st = load(id); if (!st || st.room.host_id !== opts.me) gone('Solo quien creó la sala puede hacer eso');
      if (act === 'kick') { const m = st.members.find((x) => x.user_id === u); if (m) { m.left_at = new Date().toISOString(); m.removed = true; } } else if (act === 'lock') st.room.locked = true; else if (act === 'unlock') st.room.locked = false;
      else if (act === 'end') { st.members.forEach((m) => { if (!m.left_at) m.left_at = new Date().toISOString(); }); st.room.ended_at = new Date().toISOString(); } save(st);
    },
    async signal(id, to, kind, payload) { if (bc) bc.postMessage({ sig: { room_id: id, from_id: opts.me, to_id: to, kind, payload: payload || null } }); },
    async since() { return []; },
    subscribe(id, me, onS, onM) { const h = (e) => { const d = e.data || {}; if (d.sig && d.sig.to_id === me && d.sig.room_id === id) onS(d.sig); else if (d.members === id) onM(); }; bc.addEventListener('message', h); return () => bc.removeEventListener('message', h); }
  };
  const T = () => (opts.local ? localT : serverT);

  /* ---------- Estado de la sala en curso ---------- */
  let R = null, ui = null, idleT = 0;
  const dispName = (m) => m.display_name || m.username || 'Alguien';

  /* ---------- Interfaz ---------- */
  function build() {
    if (ui) return; ui = {};
    const root = document.createElement('div'); root.className = 'rm-root'; root.innerHTML =
      '<div class="rm-sheet" id="rmSheet" role="dialog" aria-modal="true" hidden><div class="rm-sheet-back"></div><div class="rm-sheet-card"><div class="rm-grip"></div><div class="rm-sheet-body"></div></div></div>' +
      '<div class="rm-room" id="rmRoom" role="dialog" aria-label="Sala de videollamada" aria-modal="true"><div class="rm-top"><div class="rm-title"><b id="rmTitle"></b><small id="rmSub"></small></div></div><div class="rm-grid" id="rmGrid"></div><div class="rm-reacts" id="rmReacts" aria-hidden="true"></div>' +
      '<div class="rm-btns"><button type="button" class="rm-btn" id="rmMic" aria-label="Micrófono">' + IC.mic + '<span>Micrófono</span></button><button type="button" class="rm-btn" id="rmCam" aria-label="Cámara">' + IC.cam + '<span>Cámara</span></button>' +
      '<button type="button" class="rm-btn" id="rmFlipQ" aria-label="Girar cámara">' + IC.flip + '<span>Girar</span></button><button type="button" class="rm-btn" id="rmInvite" aria-label="Invitar">' + IC.user + '<span>Invitar</span></button><button type="button" class="rm-btn" id="rmMore" aria-label="Más opciones">' + IC.more + '<span>Más</span></button>' +
      '<button type="button" class="rm-btn rm-leave" id="rmLeave" aria-label="Salir de la sala">' + IC.leave + '<span>Salir</span></button></div></div>';
    document.body.appendChild(root); ui.root = root; ui.room = root.querySelector('#rmRoom'); ui.grid = root.querySelector('#rmGrid'); ui.sheet = root.querySelector('#rmSheet'); ui.body = root.querySelector('.rm-sheet-body');
    ui.mic = root.querySelector('#rmMic'); ui.cam = root.querySelector('#rmCam'); ui.reacts = root.querySelector('#rmReacts');
    root.querySelector('.rm-sheet-back').addEventListener('click', closeSheet);
    ui.mic.addEventListener('click', toggleMic); ui.cam.addEventListener('click', toggleCam);
    root.querySelector('#rmFlipQ').addEventListener('click', () => { if (R && R.rawTrack && !R.screen) flipCamera(); else toast(R && R.screen ? 'Deja de compartir para girar' : 'La cámara está apagada'); });
    root.querySelector('#rmInvite').addEventListener('click', openInvite); root.querySelector('#rmMore').addEventListener('click', openMore); root.querySelector('#rmLeave').addEventListener('click', () => leave('Saliste de la sala'));
    ui.room.addEventListener('pointerdown', () => { ui.room.classList.remove('idle'); clearTimeout(idleT); if (R) idleT = setTimeout(() => { if (ui.sheet.hidden) ui.room.classList.add('idle'); }, 6000); }, true);
  }
  function openSheet(html) { build(); ui.body.innerHTML = html; ui.sheet.hidden = false; return ui.body; }
  function closeSheet() { if (ui) { ui.sheet.hidden = true; ui.body.textContent = ''; } }
  const setIcon = (btn, svg, label) => { btn.querySelector('svg').outerHTML = svg; if (label) btn.querySelector('span').textContent = label; };
  function paintBtns() {
    if (!R || !ui) return; const camOn = R.local && R.local.getVideoTracks().length && !R.camOff;
    ui.mic.classList.toggle('off', !!R.muted); setIcon(ui.mic, R.muted ? IC.micOff : IC.mic, R.muted ? 'Activar' : 'Micrófono');
    ui.cam.classList.toggle('off', !camOn); setIcon(ui.cam, camOn ? IC.cam : IC.camOff, camOn ? 'Cámara' : 'Activar'); ui.cam.hidden = !R.video && !(R.local && R.local.getVideoTracks().length);
  }
  const tileOf = (uid) => ui.grid.querySelector('.rm-tile[data-u="' + CSS.escape(uid) + '"]');
  function makeTile(uid, m, mine) {
    const t = document.createElement('div'); t.className = 'rm-tile' + (mine ? ' mine' : ''); t.dataset.u = uid;
    t.innerHTML = '<video autoplay playsinline' + (mine ? ' muted' : '') + '></video><div class="rm-av"><img alt=""></div><div class="rm-name"><span class="rm-nm"></span><i class="rm-mic" hidden>' + IC.micOff + '</i><i class="rm-host" hidden>Anfitrión</i></div><button type="button" class="rm-kick" hidden aria-label="Opciones">' + IC.more + '</button>';
    t.querySelector('.rm-av img').src = (m && m.avatar_url) || 'source/imgs/user-default.png'; t.querySelector('.rm-nm').textContent = mine ? 'Tú' : dispName(m || {});
    t.querySelector('.rm-kick').addEventListener('click', () => openPerson(uid));
    ui.grid.appendChild(t); return t;
  }
  function layout() {
    if (!R || !ui) return; const tiles = [...ui.grid.children]; ui.grid.className = 'rm-grid n' + Math.min(6, Math.max(1, tiles.length));
    const alone = tiles.length === 1; ui.room.classList.toggle('alone', alone);
    tiles.forEach((t) => {
      const uid = t.dataset.u, m = R.members.get(uid) || {}, p = R.peers.get(uid), host = uid === R.host;
      t.querySelector('.rm-host').hidden = !host; t.querySelector('.rm-kick').hidden = !(R.host === R.me && uid !== R.me);
      const mic = uid === R.me ? !R.muted : !(p && p.mic === false), cam = uid === R.me ? (R.local.getVideoTracks().length && !R.camOff) : !!(p && p.stream && p.stream.getVideoTracks().length && p.cam !== false);
      t.querySelector('.rm-mic').hidden = mic; t.classList.toggle('camoff', !cam); t.querySelector('.rm-nm').textContent = uid === R.me ? 'Tú' : dispName(m);
      const st = p && p.pc ? p.pc.connectionState : 'connected'; t.classList.toggle('weak', st === 'disconnected' || st === 'failed' || st === 'connecting' || st === 'new');
    });
    ui.root.querySelector('#rmTitle').textContent = R.title || 'Sala de videollamada';
    ui.root.querySelector('#rmSub').textContent = (R.members.size === 1 ? 'Solo tú · comparte el enlace' : R.members.size + ' personas') + (R.locked ? ' · bloqueada' : '');
  }
  function attach(uid) {
    const t = tileOf(uid); if (!t) return; const v = t.querySelector('video');
    if (uid === R.me) { v.srcObject = R.local; v.style.transform = (R.facing === 'user' && !(R.pipe && R.pipe.mirrored)) ? 'scaleX(-1)' : ''; v.play().catch(() => {}); return; }
    const p = R.peers.get(uid); if (p && p.stream && v.srcObject !== p.stream) { v.srcObject = p.stream; v.play().catch(() => {}); }
  }

  /* ---------- Medios ---------- */
  async function getMedia(video) {
    const vc = { facingMode: { ideal: 'user' }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 } };
    try { return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: video ? vc : false }); }
    catch (e) { if (video) { try { const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false }); toast('Sin permiso de cámara: entras solo con micrófono'); return s; } catch (e2) { /* sin micro */ } } throw e; }
  }
  const send = (to, kind, payload) => T().signal(R.id, to, kind, payload).catch((e) => { if (R) toast(/migracion|relation|does not exist/i.test(String(e.message)) ? 'Faltan las salas en el servidor: ejecuta migracion39.sql' : e.message); });
  function dcAll(o) { const s = JSON.stringify(o); R.peers.forEach((p) => { if (p.dc && p.dc.readyState === 'open') { try { p.dc.send(s); } catch (e) { /* cerrándose */ } } }); }
  const stateMsg = () => ({ t: 'st', mic: !R.muted, cam: !!(R.local.getVideoTracks().length && !R.camOff) });
  function toggleMic() { if (!R) return; R.muted = !R.muted; R.local.getAudioTracks().forEach((t) => { t.enabled = !R.muted; }); paintBtns(); layout(); dcAll(stateMsg()); }
  async function toggleCam() {
    if (!R) return;
    if (!R.local.getVideoTracks().length) {      // entró solo con voz: activar la cámara renegocia con cada persona
      try { const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: R.facing }, width: { ideal: 640 }, height: { ideal: 480 } } }), t = s.getVideoTracks()[0]; R.rawTrack = t; R.local.addTrack(t); R.camOff = false; R.peers.forEach((p) => { p.pc.addTrack(t, R.local); }); attach(R.me); }
      catch (e) { toast('Necesito permiso de la cámara'); return; }
    } else { R.camOff = !R.camOff; R.local.getVideoTracks().forEach((t) => { t.enabled = !R.camOff; }); }
    paintBtns(); layout(); dcAll(stateMsg());
  }
  /* La pista de vídeo que se ENVÍA (cámara o cámara con efecto) se cambia en tu stream y en el emisor de cada persona */
  async function setVideo(nt) {
    const old = R.local.getVideoTracks()[0]; if (old && old !== nt) R.local.removeTrack(old); nt.enabled = !R.camOff; if (!R.local.getVideoTracks().includes(nt)) R.local.addTrack(nt);
    for (const p of R.peers.values()) { const snd = p.pc.getSenders().find((x) => x.track && x.track.kind === 'video'); if (snd) await snd.replaceTrack(nt); }
    attach(R.me);
  }
  async function shareScreen() {
    const r = R; if (!r) return; closeSheet();
    const back = async () => { const t = r.screen; if (!t || R !== r) return; r.screen = null; t.stop(); const cam = r.pipe ? r.pipe.out : r.rawTrack; if (cam) await setVideo(cam); else r.local.removeTrack(t); attach(r.me); };
    if (r.screen) return back();
    try {
      const t = (await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })).getVideoTracks()[0];
      if (!r.local.getVideoTracks().length) { t.stop(); toast('Enciende la cámara para compartir pantalla'); return; }
      r.screen = t; t.onended = back; await setVideo(t); attach(r.me);
    } catch (e) { /* la persona canceló */ }
  }
  async function flipCamera() {
    if (!R || !R.rawTrack) return;
    try {
      const next = R.facing === 'user' ? 'environment' : 'user', st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: next }, width: { ideal: 640 }, height: { ideal: 480 } } }), nt = st.getVideoTracks()[0], old = R.rawTrack;
      nt.enabled = !R.camOff; R.rawTrack = nt; R.facing = next; if (R.pipe) R.pipe.setSource(nt); else await setVideo(nt); old.stop(); closeSheet();
    } catch (e) { toast('No se pudo cambiar de cámara'); }
  }
  /* Efectos de cara (45-efectos-ar.js): la otra gente ve el vídeo ya procesado */
  async function ensurePipe() { if (!R.pipe) { R.pipe = new svAR.Processor(R.rawTrack, { lite: document.documentElement.classList.contains('lite'), onChange: () => { if (R) attach(R.me); } }); await setVideo(R.pipe.out); } return R.pipe; }
  /* Minijuegos (46-minijuegos.js) en la sala: se dibujan sobre tu vídeo (todas las casillas te ven jugar) y las puntuaciones viajan por el canal de datos */
  const roomGameCtx = () => ({ me: () => 'Tú', send: (o) => { if (R) dcAll(o); }, proc: () => { if (!R || !R.rawTrack || R.camOff || !window.svAR) return null; R.gameOn = true; if (!R.pipe) { R.pipe = new svAR.Processor(R.rawTrack, { lite: document.documentElement.classList.contains('lite'), onChange: () => { if (R) attach(R.me); } }); setVideo(R.pipe.out); } return R.pipe; },
    release: () => { if (!R) return; R.gameOn = false; if (!R.fx && R.pipe) { const p = R.pipe; R.pipe = null; setVideo(R.rawTrack).then(() => p.stop()); } } });
  async function applyFx(fx) {
    if (!R || !R.rawTrack || !window.svAR) return; R.fx = fx || null;
    if (!fx) { if (R.pipe && !R.gameOn) { const p = R.pipe; R.pipe = null; await setVideo(R.rawTrack); p.stop(); } else if (R.pipe) R.pipe.setEffect(null); return; }
    if (!R.pipe) await ensurePipe();
    R.pipe.setEffect(fx);
  }
  function floatReact(e, mine) {
    if (!ui) return; const d = document.createElement('div'); d.className = 'rm-react'; d.textContent = e; d.style.left = (mine ? 60 + Math.random() * 30 : 8 + Math.random() * 50) + '%'; ui.reacts.appendChild(d);
    const end = () => d.remove(); if (reduce || !d.animate) { setTimeout(end, 1200); return; }
    d.animate([{ transform: 'translateY(0) scale(.6)', opacity: 0 }, { transform: 'translateY(-50px) scale(1.1)', opacity: 1, offset: .15 }, { transform: 'translateY(-' + (240 + Math.random() * 120) + 'px) scale(1)', opacity: 0 }], { duration: 2200, easing: 'ease-out' }).onfinish = end;
  }

  /* ---------- Conexiones entre personas (malla) ---------- */
  function setupDc(p, ch) {
    p.dc = ch; ch.onopen = () => { try { ch.send(JSON.stringify(stateMsg())); } catch (e) { /* cerrándose */ } };
    ch.onmessage = (e) => {
      if (!R || typeof e.data !== 'string' || e.data.length > (e.data.startsWith('{"t":"gs"') ? 7500 : 300)) return; let m; try { m = JSON.parse(e.data); } catch (er) { return; } if (!m || typeof m !== 'object') return;
      if (m.t === 'st') { p.mic = m.mic !== false; p.cam = m.cam !== false; layout(); } else if (m.t === 're' && EMOJIS.includes(m.e)) floatReact(m.e, false);
      else if ((m.t === 'gm' || m.t === 'sc' || m.t === 'gs') && window.svGames) svGames.live.onMsg(m, dispName(R.members.get(p.uid) || {}), roomGameCtx());
    };
  }
  function ensurePeer(uid, initiator) {
    let p = R.peers.get(uid); if (p) return p;
    const pc = new RTCPeerConnection({ iceServers: iceServers(), bundlePolicy: 'max-bundle' });
    p = { uid, pc, stream: null, pending: [], mic: true, cam: true, dc: null, making: false, polite: !initiator, ready: false }; R.peers.set(uid, p);
    pc.onicecandidate = (e) => { if (e.candidate && R) send(uid, 'ice', { c: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate }); };
    pc.ontrack = (e) => { p.stream = e.streams[0] || new MediaStream([e.track]); attach(uid); layout(); e.track.onunmute = () => layout(); };
    pc.ondatachannel = (e) => setupDc(p, e.channel);
    pc.onconnectionstatechange = () => { if (!R || R.peers.get(uid) !== p) return; layout(); if (pc.connectionState === 'failed') { toast(dispName(R.members.get(uid) || {}) + ' perdió la conexión'); dropPeer(uid); layout(); } };
    pc.onnegotiationneeded = async () => {
      if (!R || R.peers.get(uid) !== p || !p.ready || p.making) return;
      try { p.making = true; const o = await pc.createOffer(); if (pc.signalingState !== 'stable') return; await pc.setLocalDescription(o); send(uid, 'offer', { sdp: pc.localDescription.sdp }); } catch (e) { /* choque: lo resuelve la otra parte */ } finally { p.making = false; }
    };
    if (initiator) {
      setupDc(p, pc.createDataChannel('sv', { ordered: true }));
      R.local.getTracks().forEach((t) => pc.addTrack(t, R.local));
      p.making = true; pc.createOffer().then((o) => pc.setLocalDescription(o).then(() => { send(uid, 'offer', { sdp: pc.localDescription.sdp }); })).catch(() => {}).finally(() => { p.making = false; p.ready = true; });
    }
    return p;
  }
  async function flushIce(p) { while (p.pc.remoteDescription && p.pending.length) { try { await p.pc.addIceCandidate(p.pending.shift()); } catch (e) { /* obsoleto */ } } }
  async function onOffer(uid, sdp) {
    const p = ensurePeer(uid, false), pc = p.pc, collision = p.making || pc.signalingState !== 'stable';
    if (collision && !p.polite) return;
    if (collision) { try { await pc.setLocalDescription({ type: 'rollback' }); } catch (e) { /* estable */ } }
    await pc.setRemoteDescription({ type: 'offer', sdp });
    if (!pc.getSenders().some((s) => s.track)) R.local.getTracks().forEach((t) => pc.addTrack(t, R.local));    // tras recibir la oferta se reutilizan sus transceptores: no hay oferta propia que choque
    await flushIce(p); const a = await pc.createAnswer(); await pc.setLocalDescription(a); send(uid, 'answer', { sdp: a.sdp }); p.ready = true;
  }
  function dropPeer(uid) {
    const p = R && R.peers.get(uid); if (p) { try { if (p.dc) p.dc.close(); } catch (e) { /* ya */ } try { p.pc.close(); } catch (e) { /* ya */ } R.peers.delete(uid); }
    const t = ui && tileOf(uid); if (t && R && !R.members.has(uid)) t.remove();
  }
  async function onSignal(m) {
    try {
      if (!R || m.room_id !== R.id || m.from_id === R.me) return; const uid = m.from_id, k = m.kind, p = m.payload || {};
      if (!R.members.has(uid) && k !== 'bye') await refresh();
      if (k === 'offer' && typeof p.sdp === 'string' && p.sdp.length < 8000 && R.members.has(uid)) await onOffer(uid, p.sdp);
      else if (k === 'answer' && typeof p.sdp === 'string' && p.sdp.length < 8000) { const q = R.peers.get(uid); if (q && q.pc.signalingState === 'have-local-offer') { await q.pc.setRemoteDescription({ type: 'answer', sdp: p.sdp }); q.ready = true; await flushIce(q); } }
      else if (k === 'ice' && p.c && typeof p.c.candidate === 'string' && p.c.candidate.length < 600) { const q = R.peers.get(uid) || (R.members.has(uid) ? ensurePeer(uid, false) : null); if (q) { q.pending.push(p.c); await flushIce(q); } }
      else if (k === 'bye') { if (p.r === 'kick') leave('Te sacaron de la sala', true); else if (p.r === 'end') leave('La anfitriona terminó la sala', true); else { R.members.delete(uid); dropPeer(uid); layout(); } }
    } catch (e) { /* una señal rara no tumba la sala */ }
  }
  /* Quién está dentro: el servidor manda. Se conecta con quien llegó ANTES que yo (yo ofrezco); quien llegue después me ofrecerá a mí. */
  async function refresh() {
    if (!R || R.refreshing) return; R.refreshing = true;
    try {
      const st = await T().state(R.id); if (!R) return; applyState(st);
    } catch (e) { if (R) leave(/ya no est|sala ya no|sacaron|terminó/i.test(String(e.message)) ? 'Ya no estás en esta sala' : null, true); }
    finally { if (R) R.refreshing = false; }
  }
  function applyState(st) {
    const room = st.room, act = (st.members || []).filter((m) => !m.left_at); R.host = room.host_id; R.locked = !!room.locked; R.title = room.title; R.token = room.invite_token;
    const ids = new Set(act.map((m) => m.user_id)); R.members = new Map(act.map((m) => [m.user_id, m]));
    [...R.peers.keys()].forEach((u) => { if (!ids.has(u)) dropPeer(u); });
    [...ui.grid.children].forEach((t) => { if (!ids.has(t.dataset.u)) t.remove(); });
    const mine = R.members.get(R.me);
    act.forEach((m) => {
      if (!tileOf(m.user_id)) { makeTile(m.user_id, m, m.user_id === R.me); attach(m.user_id); }
      if (m.user_id !== R.me && !R.peers.has(m.user_id) && mine && (m.joined_at < mine.joined_at || (m.joined_at === mine.joined_at && m.user_id < R.me))) ensurePeer(m.user_id, true);
    });
    layout();
  }

  /* ---------- Entrar, salir, administrar ---------- */
  async function enter(st, video) {
    build(); if (R) { toast('Ya estás en una sala'); return; }
    let local; try { local = await getMedia(video); } catch (e) { try { await T().leave(st.room.id); } catch (e2) { /* ya fuera */ } toast('Necesito permiso del micrófono' + (video ? ' y la cámara' : '') + ' para entrar'); return; }
    const me = await T().me();
    R = { id: st.room.id, me, local, video, host: st.room.host_id, title: st.room.title, token: st.room.invite_token, locked: !!st.room.locked, max: st.room.max_members, members: new Map(), peers: new Map(), muted: false, camOff: false, facing: 'user', lastSig: 0 };
    ui.grid.textContent = ''; ui.reacts.textContent = ''; ui.room.classList.remove('idle'); ui.room.classList.add('open'); R.navPushed = true;
    pushNavView(() => { R && leave('Saliste de la sala', false, true); });
    R.rawTrack = local.getVideoTracks()[0] || null;
    paintBtns(); applyState(st);
    R.unsub = T().subscribe(R.id, me, onSignal, () => refresh());
    R.pollT = setInterval(async () => { if (!R) return; if (!opts.local) { try { (await T().since(R.id, R.lastSig)).forEach((r) => { if (r.id > R.lastSig) { R.lastSig = r.id; onSignal(r); } }); } catch (e) { /* sin red */ } } }, opts.pollMs);
    R.stateT = setInterval(refresh, opts.stateMs);
    R.wake = null; try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then((w) => { if (R) R.wake = w; else w.release(); }).catch(() => {}); } catch (e) { /* sin wake lock */ }
  }
  async function leave(msg, remoteAlready, fromNav) {
    const r = R; if (!r) return; R = null; clearInterval(r.pollT); clearInterval(r.stateT); try { if (r.unsub) r.unsub(); } catch (e) { /* ya */ }
    const room = r.id, me = r.me;
    if (!remoteAlready) { r.peers.forEach((p, u) => { try { T().signal(room, u, 'bye', { r: 'leave' }); } catch (e) { /* sin red */ } }); T().leave(room).catch(() => {}); }
    r.peers.forEach((p) => { try { if (p.dc) p.dc.close(); } catch (e) { /* ya */ } try { p.pc.close(); } catch (e) { /* ya */ } });
    if (r.pipe) r.pipe.stop(); r.local.getTracks().forEach((t) => t.stop()); if (r.rawTrack) r.rawTrack.stop(); if (r.wake) { try { r.wake.release(); } catch (e) { /* ya */ } }
    if (ui) { ui.room.classList.remove('open', 'idle'); ui.grid.textContent = ''; ui.reacts.textContent = ''; closeSheet(); }
    if (r.navPushed && !fromNav && typeof closeTopNavView === 'function') { r.navPushed = false; closeTopNavView(); }
    if (msg) toast(msg); void me;
  }
  async function admin(action, uid) {
    if (!R || R.host !== R.me) return;
    try {
      if (action === 'kick') { await T().signal(R.id, uid, 'bye', { r: 'kick' }); await T().admin(R.id, 'kick', uid); R.members.delete(uid); dropPeer(uid); layout(); }
      else if (action === 'end') { for (const u of R.members.keys()) if (u !== R.me) await T().signal(R.id, u, 'bye', { r: 'end' }); await T().admin(R.id, 'end'); leave('Terminaste la sala para todos', true); }
      else { await T().admin(R.id, action); R.locked = action === 'lock'; layout(); toast(R.locked ? 'Sala bloqueada: nadie más puede entrar' : 'Sala abierta de nuevo'); }
    } catch (e) { toast(e.message || 'No se pudo hacer eso'); }
    closeSheet();
  }
  function openPerson(uid) {
    const m = R.members.get(uid) || {}, b = openSheet('<h4>' + esc(dispName(m)) + '</h4><button type="button" class="rm-row danger" id="rmKick">' + IC.end + '<span>Sacar de la sala</span></button><button type="button" class="rm-row" id="rmCancel"><span>Cancelar</span></button>');
    b.querySelector('#rmCancel').addEventListener('click', closeSheet);
    b.querySelector('#rmKick').addEventListener('click', function () { if (!this.dataset.sure) { this.dataset.sure = '1'; this.querySelector('span').textContent = 'Toca otra vez para confirmar'; return; } admin('kick', uid); });
  }
  function openMore() {
    if (!R) return; const host = R.host === R.me, camBtn = R.local.getVideoTracks().length && R.rawTrack;
    const b = openSheet('<div class="rm-opts">' + (camBtn ? '<button type="button" class="rm-opt" id="rmFx">' + IC.fx + 'Efectos</button><button type="button" class="rm-opt" id="rmFlip">' + IC.flip + 'Girar cámara</button>' : '') + (navigator.mediaDevices.getDisplayMedia && !/Android|iPhone|iPad/i.test(navigator.userAgent) ? '<button type="button" class="rm-opt" id="rmScreen">' + IC.cam + (R.screen ? 'Dejar de compartir' : 'Compartir pantalla') + '</button>' : '') + '<button type="button" class="rm-opt" id="rmReact">' + IC.react + 'Reacciones</button>' +
      (host ? '<button type="button" class="rm-opt" id="rmLock">' + (R.locked ? IC.unlock + 'Abrir sala' : IC.lock + 'Bloquear sala') + '</button><button type="button" class="rm-opt danger" id="rmEnd">' + IC.end + 'Terminar para todos</button>' : '') + '</div><div class="rm-reactstrip" id="rmStrip" hidden></div>');
    const f = b.querySelector('#rmFlip'); if (f) f.addEventListener('click', flipCamera);
    const sc = b.querySelector('#rmScreen'); if (sc) sc.addEventListener('click', shareScreen);
    const fxb = b.querySelector('#rmFx'); if (fxb) fxb.addEventListener('click', () => {
      const bd = openSheet('<button type="button" class="rm-row" id="rmFxBack">‹ Volver</button><h4>Efectos de cara</h4><div id="rmFxPick"></div>');
      bd.querySelector('#rmFxBack').addEventListener('click', openMore);
      if (window.svAR) svAR.mountPicker(bd.querySelector('#rmFxPick'), { current: () => (R && R.fx ? R.fx.id : ''), onPick: applyFx, track: () => (R ? R.rawTrack : null), onGame: (id) => { closeSheet(); svGames.live.start(id, roomGameCtx()); } });
    });
    b.querySelector('#rmReact').addEventListener('click', () => { const s = b.querySelector('#rmStrip'); s.hidden = false; s.innerHTML = ''; EMOJIS.forEach((e) => { const x = document.createElement('button'); x.type = 'button'; x.textContent = e; x.setAttribute('aria-label', 'Reacción ' + e); x.addEventListener('click', () => { floatReact(e, true); dcAll({ t: 're', e }); closeSheet(); }); s.appendChild(x); }); });
    if (host) { b.querySelector('#rmLock').addEventListener('click', () => admin(R.locked ? 'unlock' : 'lock')); b.querySelector('#rmEnd').addEventListener('click', function () { if (!this.dataset.sure) { this.dataset.sure = '1'; this.lastChild.textContent = 'Toca otra vez para confirmar'; return; } admin('end'); }); }
  }

  /* ---------- Invitar: enlace + mensaje directo ---------- */
  function copy(text, okMsg) { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => toast(okMsg), () => toast('No se pudo copiar. Copia el enlace a mano')); else toast('Tu navegador no permite copiar. Copia el enlace a mano'); }
  const inviteText = (title, link) => '📹 Te invito a mi sala' + (title ? ' «' + title + '»' : '') + ': ' + link;
  function dm(user, text) {
    try { getOrCreateConversation(user).push({ from: myUsername, text, time: 'Ahora', fullTime: typeof nowFull === 'function' ? nowFull() : '' }); if (window.svRenderChatMessages) svRenderChatMessages(); if (window.svRenderChatList) svRenderChatList(); return true; } catch (e) { return false; }
  }
  function chatsList() { return Object.keys(typeof conversations !== 'undefined' ? conversations : {}).filter((u) => u !== myUsername && typeof usersData !== 'undefined' && usersData[u]).slice(0, 30); }
  function openInvite() {
    if (!R) return; const link = linkFor(R.token), title = R.title;
    const b = openSheet('<h4>Invitar a la sala</h4><div class="rm-link"><span id="rmLinkTxt"></span></div><div class="rm-opts">' +
      '<button type="button" class="rm-opt" id="rmCopy">' + IC.link + 'Copiar enlace</button>' + (navigator.share ? '<button type="button" class="rm-opt" id="rmShare">' + IC.send + 'Compartir…</button>' : '') + '</div>' +
      '<h5>Enviar por mensaje</h5><div class="rm-dms" id="rmDms"></div>');
    b.querySelector('#rmLinkTxt').textContent = link;
    b.querySelector('#rmCopy').addEventListener('click', () => copy(link, 'Enlace copiado'));
    const sh = b.querySelector('#rmShare'); if (sh) sh.addEventListener('click', () => navigator.share({ title: 'SocialInv', text: inviteText(title, ''), url: link }).catch(() => {}));
    const list = b.querySelector('#rmDms'), us = chatsList();
    if (!us.length) list.innerHTML = '<p class="rm-empty">Aún no tienes chats. Copia el enlace y envíalo donde quieras.</p>';
    us.forEach((u) => { const d = usersData[u], row = document.createElement('div'); row.className = 'rm-dm'; row.innerHTML = '<img alt=""><span></span><button type="button">Enviar</button>'; row.querySelector('img').src = d.avatar || 'source/imgs/user-default.png'; row.querySelector('span').textContent = d.name || u;
      const bt = row.querySelector('button'); bt.addEventListener('click', () => { if (dm(u, inviteText(title, link))) { bt.textContent = 'Enviado'; bt.disabled = true; } else toast('No se pudo enviar'); }); list.appendChild(row); });
  }

  /* ---------- Crear y unirse ---------- */
  function openCreate(inviteUser) {
    build(); const b = openSheet('<h4>Nueva sala de videollamada</h4>' + (inviteUser ? '<p class="rm-hint">Se la enviaremos a <b></b> por mensaje.</p>' : '<p class="rm-hint">Crea una sala e invita a tus amistades con un enlace.</p>') +
      '<input type="text" id="rmName" maxlength="40" placeholder="Nombre de la sala (opcional)" autocomplete="off"><div class="rm-seg" role="radiogroup" aria-label="Tipo"><button type="button" class="on" data-v="1" role="radio" aria-checked="true">Video</button><button type="button" data-v="0" role="radio" aria-checked="false">Solo voz</button></div>' +
      '<label class="rm-lbl">Personas como máximo<select id="rmMax"><option>2</option><option>3</option><option selected>4</option><option>5</option><option>6</option></select></label><button type="button" class="rm-primary" id="rmGo">Crear sala</button>');
    if (inviteUser) b.querySelector('.rm-hint b').textContent = (usersData[inviteUser] && usersData[inviteUser].name) || inviteUser;
    let video = true; b.querySelectorAll('.rm-seg button').forEach((x) => x.addEventListener('click', () => { b.querySelectorAll('.rm-seg button').forEach((y) => { y.classList.toggle('on', y === x); y.setAttribute('aria-checked', y === x ? 'true' : 'false'); }); video = x.dataset.v === '1'; }));
    b.querySelector('#rmGo').addEventListener('click', async function () {
      this.disabled = true; const title = b.querySelector('#rmName').value.trim(), max = +b.querySelector('#rmMax').value;
      try { if (!(await available())) { this.disabled = false; return; } const st = await T().create(title, video, max); closeSheet(); await enter(st, video); if (R && inviteUser) { if (dm(inviteUser, inviteText(title, linkFor(st.room.invite_token)))) toast('Invitación enviada'); } if (R) openInvite(); }
      catch (e) { toast(/migracion|relation|does not exist|Could not find/i.test(String(e.message)) ? 'Faltan las salas en el servidor: ejecuta migracion39.sql' : e.message || 'No se pudo crear la sala'); this.disabled = false; }
    });
    setTimeout(() => { const n = b.querySelector('#rmName'); if (n) n.focus(); }, 60);
  }
  async function available() { if (!ok()) { toast('Tu navegador no admite videollamadas'); return false; } if (!opts.local && !(B && B.enabled)) { toast('Las salas necesitan tu cuenta conectada al servidor'); return false; } return true; }
  async function openJoin(token) {
    if (!TOKEN.test(token || '')) { toast('Enlace de sala no válido'); return; } if (R) { toast('Ya estás en una sala'); return; } if (!(await available())) return;
    let info; try { info = await T().peek(token); } catch (e) { toast(e.message || 'Esta sala ya no existe'); return; }
    build(); const b = openSheet('<div class="rm-join"><img class="rm-join-av" alt=""><h4></h4><p class="rm-hint"></p><button type="button" class="rm-primary" id="rmJoinGo">Unirme</button><button type="button" class="rm-row" id="rmJoinNo"><span>Ahora no</span></button></div>');
    b.querySelector('.rm-join-av').src = info.host_avatar || 'source/imgs/user-default.png'; b.querySelector('h4').textContent = info.title || ('Sala de ' + (info.host_name || info.host_username));
    b.querySelector('.rm-hint').textContent = (info.host_name || info.host_username) + ' te invita a una ' + (info.video ? 'videollamada' : 'llamada de voz') + ' · ' + info.count + ' de ' + info.max_members + (info.locked ? ' · sala bloqueada' : '');
    b.querySelector('#rmJoinNo').addEventListener('click', closeSheet);
    b.querySelector('#rmJoinGo').addEventListener('click', async function () { this.disabled = true; try { const st = await T().join(token); closeSheet(); await enter(st, !!info.video); } catch (e) { toast(e.message || 'No se pudo entrar'); this.disabled = false; } });
  }

  /* ---------- Puntos de entrada ---------- */
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  let hashBusy = false;
  async function fromHash() {
    const m = /^#sala-([0-9a-f]{32})$/.exec(location.hash || ''); if (!m || hashBusy) return; hashBusy = true; const token = m[1];
    history.replaceState(history.state, '', location.pathname + location.search);          // el enlace se consume: al recargar no se reabre solo
    try { if (!opts.local) { let okS = false; for (let i = 0; i < 20 && !okS; i++) { try { await B.myProfile(); okS = true; } catch (e) { await wait(1500); } } if (!okS) { toast('Inicia sesión para entrar a la sala'); return; } } await openJoin(token); } finally { hashBusy = false; }
  }
  window.addEventListener('hashchange', fromHash); if (location.hash) setTimeout(fromHash, 700);
  /* Un enlace de sala dentro de un mensaje se abre sin salir de la app */
  document.addEventListener('click', (e) => {
    const bub = e.target.closest && e.target.closest('.chat-bubble'); if (!bub) return; const m = /#sala-([0-9a-f]{32})/.exec(bub.textContent || ''); if (!m) return;
    e.preventDefault(); openJoin(m[1]);
  });
  function decorate() {       // botones: Mensajes (nueva sala) y cabecera del chat (invitar a esta persona)
    const comp = document.getElementById('messengerComposeBtn');
    if (comp && !document.getElementById('roomNewBtn')) { const b = document.createElement('button'); b.type = 'button'; b.id = 'roomNewBtn'; b.className = 'mh-compose rm-entry'; b.setAttribute('aria-label', 'Nueva sala de videollamada'); b.innerHTML = IC.group; b.addEventListener('click', () => openCreate()); comp.parentNode.insertBefore(b, comp); }
    const vb = document.getElementById('chatVideoBtn');
    if (vb && !document.getElementById('chatRoomBtn')) { const b = document.createElement('div'); b.className = 'cwh-action-btn'; b.id = 'chatRoomBtn'; b.setAttribute('role', 'button'); b.setAttribute('aria-label', 'Invitar a una sala'); b.innerHTML = IC.group; b.addEventListener('click', () => { openCreate(window.svActiveChat ? svActiveChat() : null); }); vb.parentNode.insertBefore(b, vb.nextSibling); }
  }
  decorate();

  window.svRooms = {
    configure(o) { Object.assign(opts, o || {}); if (opts.local && !bc) bc = new BroadcastChannel('socialinv-rooms'); },
    create: openCreate, join: openJoin, leave: () => leave('Saliste de la sala'), invite: openInvite, available: ok,
    state: () => (R ? 'in' : 'idle'), _r: () => R, _link: linkFor, _fx: (id) => applyFx(id ? svAR.get(id) : null), _gameCtx: () => roomGameCtx()
  };
})();
