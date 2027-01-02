/* 67 — En vivos (chat y regalos con monedas gratis) y ajustes de historias y en vivos.
   El vídeo va DIRECTO del teléfono que transmite a cada espectador (WebRTC), por eso hay un máximo de 6. */
(function () {
  'use strict';
  const B = window.SvBackend; if (!B || !B.enabled) return;
  const GIFTS = { rosa: ['🌹', 'Rosa', 5], fuego: ['🔥', 'Fuego', 10], fiesta: ['🎉', 'Fiesta', 25], diamante: ['💎', 'Diamante', 50], cohete: ['🚀', 'Cohete', 100], corona: ['👑', 'Corona', 500] };
  const ICE = () => { const c = (window.SOCIALINV_CONFIG || {}).iceServers; return c && c.length ? c : [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }]; };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const btn = (cls, text, fn, label) => { const b = el('button', cls, text); b.type = 'button'; if (label) b.setAttribute('aria-label', label); if (fn) b.onclick = fn; return b; };
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const say = (t) => window.showAppToast && showAppToast(esc(t));
  const face = (u) => (/^(https:\/\/|source\/)/.test(String(u || '')) ? u : 'source/imgs/user-default.png');
  async function rpc(name, args) {
    const r = await B.client.rpc(name, args || {});
    if (r.error) throw new Error(/does not exist|could not find|schema cache/i.test(r.error.message) ? 'Falta preparar el servidor: ejecuta migracion55.sql y migracion56.sql' : r.error.message);
    return r.data;
  }
  const close = () => { if (window.closeTopNavView) window.closeTopNavView(); };
  function screen(cls, shut) {
    const v = el('div', cls); document.body.appendChild(v);
    const end = () => { shut(); v.remove(); };
    if (window.pushNavView) window.pushNavView(end);
    return v;
  }
  function field(label, control) { const l = el('label', 'lv-field'); l.append(el('span', '', label), control); return l; }
  function choice(options, value) { const s = el('select'); options.forEach(([v, t]) => { const o = el('option', '', t); o.value = v; s.appendChild(o); }); s.value = value; return s; }
  function check(value) { const c = el('input'); c.type = 'checkbox'; c.checked = !!value; return c; }
  const settings = async () => { try { return await rpc('story_settings_get'); } catch (e) { return { reply: 'todos', live_audience: 'todos', live_chat: true, live_gifts: true }; } };

  /* ---------- Ajustes (botón del engranaje) ---------- */
  window.svStorySettings = async function () {
    const v = screen('lv-page', () => {});
    const head = el('div', 'lv-head'); head.append(btn('lv-back', '‹', close, 'Volver'), el('b', '', 'Historias y en vivos')); v.appendChild(head);
    const body = el('div', 'lv-body'); v.appendChild(body); body.appendChild(el('p', 'lv-hint', 'Cargando…'));
    const s = await settings(); if (!v.isConnected) return; body.textContent = '';
    const save = async (p) => { try { await rpc('story_settings_set', { p }); say('Guardado'); } catch (e) { say(e.message); } };
    const bind = (control, key) => { control.onchange = () => save({ [key]: control.type === 'checkbox' ? control.checked : control.value }); return control; };
    body.appendChild(el('h3', '', 'Historias'));
    body.appendChild(field('Quién puede responder', bind(choice([['todos', 'Todos'], ['seguidos', 'Personas que sigo'], ['nadie', 'Nadie']], s.reply), 'reply')));
    const copy = check(localStorage.getItem('sv_story_copy') === '1');
    copy.onchange = () => { try { localStorage.setItem('sv_story_copy', copy.checked ? '1' : '0'); } catch (e) { /* sin almacenamiento */ } };
    body.appendChild(field('Guardar copia de mis fotos en Descargas', copy));
    body.appendChild(btn('lv-wide ghost', 'Vaciar borradores', () => { if (window.svClearStoryDrafts) svClearStoryDrafts().then(() => say('Borradores vaciados')); }));

    body.appendChild(el('h3', '', 'Ocultar mis historias y en vivos'));
    const who = el('input'); who.placeholder = 'Nombre de usuario'; who.maxLength = 40; who.autocapitalize = 'none';
    const list = el('div'), row = el('div', 'lv-row');
    const paint = async () => {
      const r = await B.client.from('story_hidden').select('user_id, user:profiles!story_hidden_user_id_fkey(username)');
      list.textContent = '';
      if (r.error) return list.appendChild(el('p', 'lv-hint', 'Falta ejecutar migracion55.sql'));
      (r.data || []).forEach((h) => {
        const item = el('div', 'lv-row'); item.append(el('span', '', '@' + ((h.user && h.user.username) || '…')), btn('lv-chip', 'Quitar', async () => { await B.client.from('story_hidden').delete().eq('user_id', h.user_id); paint(); }));
        list.appendChild(item);
      });
    };
    row.append(who, btn('lv-chip', 'Ocultar', async () => {
      const name = who.value.trim().replace(/^@/, '').toLowerCase(); if (!name) return;
      try {
        const p = await B.profile(name), me = await B.myProfile(); if (!p || p.id === me.id) return say('No encontré a esa persona');
        const r = await B.client.from('story_hidden').insert({ owner_id: me.id, user_id: p.id });
        if (r.error && !/duplicate/i.test(r.error.message)) return say(r.error.message);
        who.value = ''; paint();
      } catch (e) { say('No encontré a esa persona'); }
    }));
    body.append(row, list);

    body.appendChild(el('h3', '', 'En vivos'));
    body.appendChild(field('Quién puede verlos', bind(choice([['todos', 'Todos'], ['seguidores', 'Mis seguidores']], s.live_audience), 'live_audience')));
    body.appendChild(field('Chat en mis en vivos', bind(check(s.live_chat), 'live_chat')));
    body.appendChild(field('Regalos en mis en vivos', bind(check(s.live_gifts), 'live_gifts')));
    paint();
  };

  /* ---------- Preparar la transmisión ---------- */
  let busy = false;
  async function setup() {
    if (busy) return;
    if (!(window.RTCPeerConnection && navigator.mediaDevices)) return say('Este teléfono no permite transmitir');
    let stream = null, handed = false, gone = false, facing = 'user';
    const stop = () => { if (stream && !handed) stream.getTracks().forEach((t) => t.stop()); };
    const v = screen('lv', () => { gone = true; stop(); });
    const video = el('video', 'lv-video mirror'); video.muted = true; video.autoplay = true; video.setAttribute('playsinline', '');
    const open = async () => {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { max: 24 } }, audio: true }); }
      catch (e) { say('Permite la cámara y el micrófono para transmitir'); return close(); }
      if (gone) return stop();
      video.srcObject = stream; video.classList.toggle('mirror', facing === 'user');
    };
    const s = await settings(); if (gone) return;
    const title = el('input'); title.placeholder = 'Ponle título a tu en vivo'; title.maxLength = 80;
    const aud = choice([['todos', 'Todos'], ['seguidores', 'Mis seguidores']], s.live_audience), chat = check(s.live_chat), gifts = check(s.live_gifts);
    const go = btn('lv-wide live', 'Iniciar en vivo', async () => {
      if (!stream || busy) return; busy = true; go.disabled = true;
      try {
        const id = await rpc('live_start', { p_title: title.value.trim(), p_audience: aud.value, p_chat: chat.checked, p_gifts: gifts.checked });
        handed = true; const media = stream, side = facing; close();
        setTimeout(() => room({ id, host: true, stream: media, facing: side, title: title.value.trim(), chat: true, gifts: gifts.checked }), 150);
      } catch (e) { say(e.message); go.disabled = false; }
      busy = false;
    });
    const panel = el('div', 'lv-setup'); panel.append(title, field('Quién puede verlo', aud), field('Chat', chat), field('Regalos', gifts), go,
      el('p', 'lv-hint', 'Máximo 6 personas viendo a la vez. El vídeo sale de tu teléfono: usa wifi si puedes.'));
    v.append(video, btn('lv-close', '✕', close, 'Cerrar'), btn('lv-flip', '⟲', () => { facing = facing === 'user' ? 'environment' : 'user'; open(); }, 'Girar cámara'), panel);
    open();
  }

  /* ---------- Sala: quien transmite y quien mira ---------- */
  function room(o) {
    let stream = o.stream || null, dead = false, msg = 0, sig = 0, timer = 0, fails = 0, facing = o.facing || 'user', start = Date.now();
    const peers = new Map(), top = new Map();
    const v = screen('lv', leave);
    const video = el('video', 'lv-video'); video.autoplay = true; video.setAttribute('playsinline', ''); video.muted = !!o.host;
    if (o.host) { video.srcObject = stream; video.classList.toggle('mirror', facing === 'user'); }
    const head = el('div', 'lv-top'), who = el('div', 'lv-who'), img = el('img'), names = el('div'), eye = el('span', 'lv-chip2', '👁 0'), coins = el('span', 'lv-chip2', '🪙 0'), best = el('div', 'lv-best');
    img.alt = ''; img.src = face(o.avatar || (window.usersData && window.myUsername && usersData[myUsername] && usersData[myUsername].avatar));
    names.append(el('b', '', '@' + (o.username || window.myUsername || '')), el('small', '', o.title || ''));
    who.append(img, names, el('span', 'lv-badge', 'EN VIVO')); head.append(who, eye, coins, btn('lv-x', '✕', close, o.host ? 'Terminar en vivo' : 'Salir'));
    const chat = el('div', 'lv-chat'), foot = el('div', 'lv-foot'), input = el('input'), fx = el('div', 'lv-fx'), tray = el('div', 'lv-tray'), status = el('p', 'lv-status', o.host ? '' : 'Conectando…');
    tray.hidden = true; input.placeholder = o.chat ? 'Escribe en el chat…' : 'Chat desactivado'; input.disabled = !o.chat; input.maxLength = 200;
    const send = async () => { const t = input.value.trim(); if (!t) return; input.value = ''; try { await rpc('live_say', { p_live: o.id, p_body: t }); } catch (e) { say(e.message); } };
    input.onkeydown = (e) => { if (e.key === 'Enter') send(); };
    foot.append(input, btn('lv-round', '➤', send, 'Enviar'));
    if (o.host) {
      foot.append(
        btn('lv-round', '🎙', (e) => { const t = stream.getAudioTracks()[0]; if (t) { t.enabled = !t.enabled; e.currentTarget.classList.toggle('off', !t.enabled); } }, 'Silenciar micrófono'),
        btn('lv-round', '⟲', async () => {
          const side = facing === 'user' ? 'environment' : 'user';
          try {
            const n = (await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: side }, width: { ideal: 640 }, height: { ideal: 480 } } })).getVideoTracks()[0];
            if (dead) return n.stop();
            const old = stream.getVideoTracks()[0]; peers.forEach((p) => p.pc.getSenders().forEach((s) => { if (s.track === old) s.replaceTrack(n); }));
            stream.removeTrack(old); old.stop(); stream.addTrack(n); facing = side; video.srcObject = stream; video.classList.toggle('mirror', side === 'user');
          } catch (e) { say('No se pudo girar la cámara'); }
        }, 'Girar cámara'));
    } else if (o.gifts) foot.append(btn('lv-round gift', '🎁', () => { tray.hidden = !tray.hidden; if (!tray.hidden) wallet(false); }, 'Regalos'));

    async function wallet(claim) {
      try {
        const w = await rpc('wallet', { p_claim: claim }); tray.textContent = '';
        const bar = el('div', 'lv-row'); bar.appendChild(el('b', '', '🪙 ' + w.balance + ' monedas'));
        if (w.can_claim) bar.appendChild(btn('lv-chip', '+100 gratis de hoy', () => wallet(true)));
        const grid = el('div', 'lv-gifts');
        Object.entries(GIFTS).forEach(([key, [icon, name, price]]) => {
          const b = btn('', '', async () => { try { await rpc('live_gift', { p_live: o.id, p_gift: key }); wallet(false); } catch (e) { say(e.message); } }, name);
          b.append(el('i', '', icon), el('span', '', name), el('small', '', '🪙 ' + price)); b.disabled = w.balance < price; grid.appendChild(b);
        });
        tray.append(bar, grid);
      } catch (e) { say(e.message); }
    }
    function message(m) {
      const line = el('p', m.gift ? 'gift' : '');
      line.appendChild(el('b', '', m.username + ' '));
      const g = GIFTS[m.gift];
      line.appendChild(document.createTextNode(g ? 'envió ' + g[1] + ' ' + g[0] : m.body));
      chat.appendChild(line); while (chat.children.length > 60) chat.firstChild.remove();
      chat.scrollTop = chat.scrollHeight;
      if (!g) return;
      top.set(m.username, (top.get(m.username) || 0) + m.coins);
      const [name, total] = [...top].sort((a, b) => b[1] - a[1])[0]; best.textContent = '🏆 ' + name + ' · ' + total;
      const big = el('div', 'lv-big'); big.append(el('i', '', g[0]), el('span', '', m.username + ' envió ' + g[1])); fx.appendChild(big); setTimeout(() => big.remove(), 2600);
    }

    const signal = (to, kind, payload) => rpc('live_signal', { p_live: o.id, p_to: to, p_kind: kind, p_payload: payload }).catch(() => {});
    function peer(other) {
      const old = peers.get(other); if (old) old.pc.close();
      const p = { pc: new RTCPeerConnection({ iceServers: ICE() }), early: [] }; peers.set(other, p);
      p.pc.onicecandidate = (e) => { if (e.candidate) signal(other, 'ice', e.candidate.toJSON()); };
      p.pc.onconnectionstatechange = () => {
        const s = p.pc.connectionState;
        if (!o.host && s === 'connected') status.textContent = '';
        if (!o.host && s === 'failed') status.textContent = 'No se pudo conectar el vídeo con esta red. Prueba con wifi.';
      };
      return p;
    }
    async function onSignal(s) {
      if (o.host && s.kind === 'join') {
        const p = peer(s.from); stream.getTracks().forEach((t) => p.pc.addTrack(t, stream));
        await p.pc.setLocalDescription(await p.pc.createOffer());
        p.pc.getSenders().forEach((sd) => { if (sd.track && sd.track.kind === 'video') { const prm = sd.getParameters(); if (prm.encodings && prm.encodings[0]) { prm.encodings[0].maxBitrate = window.svSlow && svSlow() ? 250000 : 600000; sd.setParameters(prm).catch(() => {}); } } });
        return signal(s.from, 'offer', { type: 'offer', sdp: p.pc.localDescription.sdp });
      }
      let p = peers.get(s.from);
      if (!o.host && s.kind === 'offer') {
        const early = p ? p.early : []; p = peer(s.from); p.early = early;
        p.pc.ontrack = (e) => { video.srcObject = e.streams[0]; video.play().catch(() => { status.textContent = 'Toca la pantalla para ver'; }); };
        await p.pc.setRemoteDescription(s.payload);
        await p.pc.setLocalDescription(await p.pc.createAnswer());
        signal(s.from, 'answer', { type: 'answer', sdp: p.pc.localDescription.sdp });
      } else if (p && s.kind === 'answer') await p.pc.setRemoteDescription(s.payload);
      else if (s.kind === 'ice') {
        if (!p) { p = { pc: { close() {} }, early: [] }; peers.set(s.from, p); }
        if (p.pc.remoteDescription) await p.pc.addIceCandidate(s.payload); else p.early.push(s.payload);
        return;
      }
      if (p && p.pc.remoteDescription) while (p.early.length) await p.pc.addIceCandidate(p.early.shift());
    }
    async function poll() {
      try {
        const d = await rpc('live_poll', { p_live: o.id, p_msg: msg, p_sig: sig }); if (dead) return;
        fails = 0; eye.textContent = '👁 ' + d.viewers; coins.textContent = '🪙 ' + d.coins;
        d.messages.forEach((m) => { msg = Math.max(msg, m.id); message(m); });
        for (const s of d.signals) { sig = Math.max(sig, s.id); try { await onSignal(s); } catch (e) { /* señal vieja o repetida */ } }
        if (d.ended) { status.textContent = 'El en vivo terminó'; video.srcObject = null; return; }
      } catch (e) {
        if (dead) return;
        if (++fails > 5 || /no está disponible|Vuelve a entrar/.test(e.message)) { status.textContent = e.message; return; }
      }
      timer = setTimeout(poll, 1500);
    }
    function leave() {
      if (dead) return; dead = true; clearTimeout(timer);
      peers.forEach((p) => p.pc.close()); if (stream) stream.getTracks().forEach((t) => t.stop());
      rpc('live_leave', { p_live: o.id }).then((r) => {
        if (!o.host) return;
        const secs = r.seconds != null ? r.seconds : Math.round((Date.now() - start) / 1000);
        say('En vivo terminado · ' + Math.floor(secs / 60) + ' min · máximo ' + (r.peak || 0) + ' viendo · ' + (r.coins || 0) + ' monedas');
      }).catch(() => {});
    }
    v.append(video, head, best, status, fx, chat, tray, foot);
    v.addEventListener('click', (e) => { if (e.target === video) { tray.hidden = true; if (!o.host) video.play().catch(() => {}); } });
    if (!o.host) signal(o.hostId, 'join', null);
    poll();
  }
  async function watch(id) {
    if (busy) return; busy = true;
    try {
      const d = await rpc('live_join', { p_live: id });
      room({ id, host: false, hostId: d.host, username: d.username, avatar: d.avatar, title: d.title, chat: d.chat, gifts: d.gifts });
    } catch (e) { say(e.message); load(); }
    busy = false;
  }

  /* ---------- «En vivo ahora» en Inicio ---------- */
  let strip = null;
  async function load() {
    const feed = document.getElementById('feedContainer'); if (!feed) return;
    let list = []; try { if (await B.session()) list = await rpc('live_list'); } catch (e) { /* servidor sin preparar */ }
    if (!list || !list.length) { if (strip) strip.remove(); strip = null; return; }
    if (!strip) strip = el('div', 'lv-strip');
    if (!strip.isConnected) feed.insertBefore(strip, document.getElementById('feedSeg') || feed.firstChild);   // debajo de las historias
    strip.textContent = '';
    list.forEach((l) => {
      const b = btn('', '', () => watch(l.id), 'Ver en vivo de ' + l.username), img = el('img'); img.alt = ''; img.src = face(l.avatar);
      b.append(img, el('span', 'lv-badge', 'EN VIVO'), el('small', '', '@' + l.username)); strip.appendChild(b);
    });
  }
  window.svLive = { setup, watch, load };
  const boot = () => { load(); if (window.svOnRefresh) window.svOnRefresh('home', load); setInterval(() => { if (!document.hidden) load(); }, 45000); };
  setTimeout(boot, 2500);
})();
