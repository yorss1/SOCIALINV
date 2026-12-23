/* =====================================================
   46 — MINIJUEGOS con la cara y RETOS entre amistades (v81)
   · 4 juegos que se controlan con la cara (se dibujan SOBRE tu vídeo, así en una llamada o sala la otra gente te VE jugar):
     Atrapa estrellas (mover la cabeza) · Come (abrir la boca) · Reflejos (sonreír, abrir la boca, inclinar, parpadear) · No te rías (aguantar sin sonreír).
   · RETO por enlace: `#reto-<juego>-<semilla>-<puntos>-<usuario>`. La SEMILLA hace que la partida sea idéntica para ambas personas (mismos objetos, mismos momentos): es justo.
     Se envía por mensaje directo; quien lo abre juega a solas en la «Arena» y puede devolver el resultado (o la revancha) por mensaje.
   · EN VIVO en llamadas y salas: quien propone envía por el canal de datos {juego, semilla}; las demás personas aceptan y juegan a la vez; al acabar se comparan las puntuaciones.
   · Las puntuaciones las calcula el teléfono de cada persona: es una competición entre amistades, no está protegida contra trampas (se dice en la guía).
   · Todo gratis y sin servidor nuevo. El control por cara depende de 45-efectos-ar.js (MediaPipe local).
   ===================================================== */
(function () {
  'use strict';
  const toast = (t) => { if (window.SvSync && SvSync.toast) SvSync.toast(t); else if (typeof showAppToast === 'function') showAppToast(escapeHtml(String(t))); };
  const esc = (s) => escapeHtml(String(s == null ? '' : s));
  const REC = 'socialinv_gm_best_v1';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const mulberry32 = (a) => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

  /* ---------- Los juegos: create(rnd) → { score, over, update(dt, sig, t), draw(g, W, H, sig, t) }; sig ya está en coordenadas del espejo ---------- */
  const emoji = (g, e, x, y, size) => { g.font = Math.round(size) + 'px system-ui, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(e, x, y); };
  const GAMES = {
    estrellas: {
      name: 'Atrapa estrellas', icon: '⭐', dur: 25, how: 'Mueve la cabeza a los lados para atrapar las ⭐ con la cesta. Esquiva las 💣.',
      create(rnd) {
        let items = [], spawn = 0; return {
          score: 0, over: false, fl: 0, fc: '#fff',
          update(dt, s, t) {
            spawn -= dt; if (spawn <= 0) { spawn = Math.max(.34, .72 - t * .012); items.push({ x: .1 + rnd() * .8, y: -.05, bomb: rnd() < .22, v: .34 + rnd() * .12 + t * .004 }); }
            const bx = s.has ? s.x : .5; items.forEach((it) => { it.y += it.v * dt; if (!it.done && it.y > .76 && it.y < .92 && Math.abs(it.x - bx) < .14) { it.done = 1; this.score = Math.max(0, this.score + (it.bomb ? -2 : 1)); this.fl = .18; this.fc = it.bomb ? '#e53935' : '#ffffff'; } });
            items = items.filter((i) => !i.done && i.y < 1.1); this.fl = Math.max(0, this.fl - dt);
          },
          draw(g, W, H, s) { items.forEach((it) => emoji(g, it.bomb ? '💣' : '⭐', it.x * W, it.y * H, H * .07)); const bx = (s.has ? s.x : .5) * W; g.strokeStyle = this.fl > 0 ? this.fc : '#fff'; g.lineWidth = Math.max(4, W * .012); g.lineCap = 'round'; g.beginPath(); g.moveTo(bx - W * .13, H * .84); g.lineTo(bx - W * .1, H * .9); g.lineTo(bx + W * .1, H * .9); g.lineTo(bx + W * .13, H * .84); g.stroke(); }
        };
      }
    },
    come: {
      name: 'Come', icon: '😋', dur: 25, how: 'Abre la boca cuando la comida llegue a ella. Cierra la boca ante las 🧨.',
      create(rnd) {
        let items = [], spawn = 0; return {
          score: 0, over: false, fl: 0,
          update(dt, s, t) {
            spawn -= dt; if (spawn <= 0) { spawn = Math.max(.4, .85 - t * .012); items.push({ x: .15 + rnd() * .7, y: -.05, v: .3 + rnd() * .13 + t * .004, bad: rnd() < .2, e: ['🍩', '🍕', '🍟', '🍔'][Math.floor(rnd() * 4)] }); }
            const mx = s.has ? s.mx : .5, my = s.has ? s.my : .6; items.forEach((it) => { it.y += it.v * dt; if (!it.done && s.has && s.mouth > .35 && Math.hypot((it.x - mx) * 1.1, it.y - my) < .1) { it.done = 1; this.score = Math.max(0, this.score + (it.bad ? -2 : 1)); this.fl = .2; } });
            items = items.filter((i) => !i.done && i.y < 1.1); this.fl = Math.max(0, this.fl - dt);
          },
          draw(g, W, H, s) { items.forEach((it) => emoji(g, it.bad ? '🧨' : it.e, it.x * W, it.y * H, H * .07)); if (this.fl > 0 && s.has) { g.strokeStyle = '#fff'; g.lineWidth = W * .01; g.beginPath(); g.arc(s.mx * W, s.my * H, W * .08, 0, 7); g.stroke(); } }
        };
      }
    },
    reflejos: {
      name: 'Reflejos', icon: '⚡', dur: 25, how: 'Haz el gesto que aparezca lo más rápido que puedas: sonreír, abrir la boca, inclinar la cabeza o parpadear.',
      create(rnd) {
        const P = [{ k: 'sonreir', t: '¡Sonríe!', e: '😁', ok: (s) => s.smile > .5 }, { k: 'boca', t: '¡Abre la boca!', e: '😮', ok: (s) => s.mouth > .45 }, { k: 'izq', t: 'Inclina a la izquierda', e: '⬅️', ok: (s) => s.tilt < -.2 },
          { k: 'der', t: 'Inclina a la derecha', e: '➡️', ok: (s) => s.tilt > .2 }, { k: 'parpadea', t: '¡Parpadea!', e: '😉', ok: (s) => s.blink > .5 }];
        let cur = null, left = 0, win = 1.8, n = 0, rest = .6, armed = false, last = '', ok = 0; const pick = () => { let p; do { p = P[Math.floor(rnd() * P.length)]; } while (p.k === last); last = p.k; cur = p; win = Math.max(1, 1.8 - n * .06); left = win; armed = false; n++; };
        const neutral = (s) => s.smile < .25 && s.mouth < .2 && Math.abs(s.tilt) < .1 && s.blink < .2;
        return {
          score: 0, over: false, fl: 0,
          update(dt, s) {
            this.fl = Math.max(0, this.fl - dt); if (!s.has) return; if (!cur) { rest -= dt; if (rest <= 0) pick(); return; }
            if (!armed) { if (neutral(s)) armed = true; left -= dt * .3; return; }          // hay que volver a la cara neutra antes de cada gesto
            left -= dt; if (cur.ok(s)) { this.score += 10 + Math.round(10 * Math.max(0, left) / win); ok++; this.fl = .3; cur = null; rest = .5; } else if (left <= 0) { cur = null; rest = .4; }
          },
          draw(g, W, H, s) { g.textAlign = 'center'; if (cur) { emoji(g, cur.e, W / 2, H * .3, H * .14); g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = Math.max(3, W * .01); g.font = 'bold ' + Math.round(W * .075) + 'px system-ui, sans-serif'; g.strokeText(armed ? cur.t : 'Cara normal…', W / 2, H * .43); g.fillText(armed ? cur.t : 'Cara normal…', W / 2, H * .43); g.fillStyle = '#fff'; g.fillRect(W * .2, H * .47, W * .6 * clamp(left / win, 0, 1), H * .012); } if (this.fl > 0) emoji(g, '✅', W / 2, H * .3, H * .14); }
        };
      }
    },
    norie: {
      name: 'No te rías', icon: '😐', dur: 30, how: 'Aguanta sin sonreír. Tu rival intenta hacerte reír. Cada segundo cuenta.',
      create() {
        let laugh = 0; return {
          score: 0, over: false, msg: '',
          update(dt, s, t) { this.score = Math.floor(t); if (s.has && s.smile > .6) laugh += dt; else laugh = Math.max(0, laugh - dt); if (laugh > .2) { this.over = true; this.msg = '¡Te reíste!'; } },
          draw(g, W, H) { emoji(g, '😐', W / 2, H * .22, H * .12); }
        };
      }
    }
  };
  const GAME_IDS = Object.keys(GAMES);

  const touch = { has: false, x: .5, y: .8 };   // v82: dedo sobre la Arena (juegos creados con control táctil)
  /* ---------- Señales de la cara en coordenadas del ESPEJO (lo que la persona ve de sí misma) ---------- */
  function signals(video) {
    const s = window.svAR ? svAR.faceSignals(video) : { has: false }, T = { tx: touch.x, ty: touch.y, th: touch.has };
    if (!s.has) return Object.assign({ has: false, x: .5, y: .5, mx: .5, my: .6, mouth: 0, smile: 0, blink: 0, tilt: 0, fw: 0 }, T);
    return Object.assign({ has: true, x: 1 - s.x, y: s.y, mx: 1 - s.mx, my: s.my, mouth: s.mouth, smile: s.smile, blink: s.blink, tilt: -s.roll, fw: s.fw }, T);
  }

  /* ---------- Sesión: cuenta atrás → juego → resultado. Se dibuja encima del fotograma del Processor (ya volteado como un espejo) ---------- */
  function makeSession(id, seed, o) {
    o = o || {}; const G = GAMES[id], impl = G.create(mulberry32(seed)), dur = o.duration || G.dur; let phase = 'count', t = 0, last = performance.now(), tmp = null, over = 0, fired = false;
    const S = { id, seed, name: G.name, dur, mirrored: true, score: () => impl.score, phase: () => phase, closed: false,
      render(proc) {
        const cv = proc.cv, g = proc.g, W = cv.width, H = cv.height, now = performance.now(), dt = Math.min(.1, (now - last) / 1000); last = now;
        if (!tmp) tmp = document.createElement('canvas'); if (tmp.width !== W || tmp.height !== H) { tmp.width = W; tmp.height = H; } tmp.getContext('2d').drawImage(cv, 0, 0);
        g.save(); g.setTransform(-1, 0, 0, 1, W, 0); g.drawImage(tmp, 0, 0); g.restore();                       // el fotograma se voltea: así la persona se ve como en un espejo y el texto se lee bien
        const sig = signals(proc.v);
        if (phase === 'count') { t += dt; if (t >= 3) { phase = 'play'; t = 0; } } else if (phase === 'play') { t += dt; impl.update(dt, sig, t, W / H); if (impl.over || t >= dur) { phase = 'over'; over = 0; if (!fired) { fired = true; if (o.onEnd) o.onEnd({ id, seed, score: impl.score, msg: impl.msg || (t >= dur && id === 'norie' ? '¡Aguantaste!' : '') }); } } }
        else { over += dt; if (over > 3.2 && !S.closed) { S.closed = true; if (o.onClose) o.onClose(); } }
        g.save(); g.textAlign = 'center'; g.textBaseline = 'middle';
        if (phase !== 'count' && phase !== 'over') impl.draw(g, W, H, sig, t);
        if (G.tag) { g.font = 'bold ' + Math.round(W * .034) + 'px system-ui, sans-serif'; g.lineWidth = 4; g.strokeStyle = '#000'; g.fillStyle = '#fff'; g.textAlign = 'center'; g.strokeText(G.tag, W / 2, H * .965); g.fillText(G.tag, W / 2, H * .965); }   // v82: etiqueta de creador y propietario
        const big = (txt, y, size) => { g.font = 'bold ' + Math.round(size) + 'px system-ui, sans-serif'; g.lineWidth = Math.max(4, size * .12); g.strokeStyle = '#000'; g.fillStyle = '#fff'; g.strokeText(txt, W / 2, y); g.fillText(txt, W / 2, y); };
        if (phase !== 'over') { g.textAlign = 'left'; g.font = 'bold ' + Math.round(W * .06) + 'px system-ui, sans-serif'; g.lineWidth = 5; g.strokeStyle = '#000'; g.fillStyle = '#fff'; const hud = G.icon + ' ' + (id === 'norie' ? Math.floor(t) + ' s' : impl.score) + (impl.lives != null ? '  ' + '❤'.repeat(Math.max(0, impl.lives)) : ''); g.strokeText(hud, W * .05, H * .06); g.fillText(hud, W * .05, H * .06);
          if (phase === 'play') { g.fillStyle = '#fff'; g.fillRect(W * .05, H * .095, W * .9 * clamp(1 - t / dur, 0, 1), H * .008); } g.textAlign = 'center'; }
        if (phase === 'count') { big(String(Math.max(1, Math.ceil(3 - t))), H * .42, W * .3); big(G.name, H * .62, W * .07); if (!sig.has) big('Muéstrate en cámara', H * .72, W * .055); }
        if (phase === 'over') { big(impl.msg || '¡Tiempo!', H * .38, W * .09); big((id === 'norie' ? Math.floor(impl.score) + ' s' : impl.score + ' pts'), H * .5, W * .16); const b = best(id); if (b) big('Tu récord: ' + b + (id === 'norie' ? ' s' : ''), H * .62, W * .05); }
        g.restore();
      } };
    return S;
  }
  const bests = () => { try { return JSON.parse(localStorage.getItem(REC) || '{}') || {}; } catch (e) { return {}; } };
  const best = (id) => bests()[id] | 0;
  function record(id, score) { const b = bests(); if (score > (b[id] | 0)) { b[id] = clamp(Math.floor(score), 0, 9999); try { localStorage.setItem(REC, JSON.stringify(b)); } catch (e) { /* sin almacenamiento */ } return true; } return false; }
  const rndSeed = () => 1 + Math.floor(Math.random() * 999999998);

  /* ---------- Retos por enlace ---------- */
  const HASH = /^#reto-(estrellas|come|reflejos|norie)-([0-9]{1,9})-([0-9]{1,4})-([A-Za-z0-9._]{1,30})$/;
  const parseChallenge = (h) => { const m = HASH.exec(h || ''); return m ? { id: m[1], seed: +m[2], score: +m[3], from: m[4] } : null; };
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, HASH2 = /^#juego-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-([0-9]{1,9})-([0-9]{1,4})-([A-Za-z0-9._]{1,30})$/i;
  const parseCustom = (h) => { const m = HASH2.exec(h || ''); return m ? { id: 'u:' + m[1].toLowerCase(), seed: +m[2], score: +m[3], from: m[4] } : null; };
  const linkFor = (id, seed, score, user) => { const sc = Math.max(0, Math.min(9999, Math.floor(score))); if (/^u:/.test(id)) return UUID.test(id.slice(2)) ? location.origin + location.pathname + '#juego-' + id.slice(2) + '-' + seed + '-' + sc + '-' + user : null; return location.origin + location.pathname + '#reto-' + id + '-' + seed + '-' + sc + '-' + user; };   // v82: los juegos de la comunidad (uuid) también se pueden retar por enlace
  const unit = (id) => (id === 'norie' ? ' s' : ' pts');
  function dm(user, text) { try { getOrCreateConversation(user).push({ from: myUsername, text, time: 'Ahora', fullTime: typeof nowFull === 'function' ? nowFull() : '' }); if (window.svRenderChatMessages) svRenderChatMessages(); if (window.svRenderChatList) svRenderChatList(); return true; } catch (e) { return false; } }
  const chatsList = () => Object.keys(typeof conversations !== 'undefined' ? conversations : {}).filter((u) => u !== myUsername && typeof usersData !== 'undefined' && usersData[u]).slice(0, 30);

  /* ---------- Interfaz ---------- */
  let sheetEl = null, arena = null, L = null, bannerEl = null, boardEl = null;
  function sheet(html) {
    closeSheet(); sheetEl = document.createElement('div'); sheetEl.className = 'gm-sheet'; sheetEl.setAttribute('role', 'dialog'); sheetEl.setAttribute('aria-modal', 'true');
    sheetEl.innerHTML = '<div class="gm-back"></div><div class="gm-card"><div class="gm-grip"></div><div class="gm-body">' + html + '</div></div>'; document.body.appendChild(sheetEl);
    sheetEl.querySelector('.gm-back').addEventListener('click', closeSheet); return sheetEl.querySelector('.gm-body');
  }
  function closeSheet() { if (sheetEl) { sheetEl.remove(); sheetEl = null; } }
  function pickChat(text, done) {
    const us = chatsList(), b = sheet('<h4>Retar a…</h4><div class="gm-dms"></div>'), list = b.querySelector('.gm-dms');
    if (!us.length) list.innerHTML = '<p class="gm-hint">Aún no tienes chats.</p>';
    us.forEach((u) => { const d = usersData[u], r = document.createElement('div'); r.className = 'gm-dm'; r.innerHTML = '<img alt=""><span></span><button type="button">Enviar</button>'; r.querySelector('img').src = d.avatar || 'source/imgs/user-default.png'; r.querySelector('span').textContent = d.name || u;
      const bt = r.querySelector('button'); bt.addEventListener('click', () => { if (dm(u, text)) { bt.textContent = 'Enviado'; bt.disabled = true; if (done) done(u); } else toast('No se pudo enviar'); }); list.appendChild(r); });
  }
  function openHub() {
    const b = sheet('<h4>Minijuegos con la cara</h4><p class="gm-hint">Juega solo y reta a tus amistades: ambas jugáis la misma partida.</p><div class="gm-list"></div>'), list = b.querySelector('.gm-list');
    GAME_IDS.forEach((id) => { const G = GAMES[id], r = document.createElement('button'); r.type = 'button'; r.className = 'gm-game'; r.dataset.g = id; r.innerHTML = '<i></i><span><b></b><small></small></span><em></em>'; r.querySelector('i').textContent = G.icon; r.querySelector('b').textContent = G.name; r.querySelector('small').textContent = G.how; r.querySelector('em').textContent = best(id) ? 'Récord ' + best(id) : ''; r.addEventListener('click', () => { closeSheet(); openArena({ id, seed: rndSeed() }); }); list.appendChild(r); });
    if (window.svStudio) svStudio.decorateHub(b, list, (id) => { closeSheet(); openArena({ id, seed: rndSeed() }); }, closeSheet);   // v82: crear, mis juegos y comunidad
  }
  function openChallenge(ch) {
    if (!ch) return; const G = GAMES[ch.id]; const b = sheet('<div class="gm-join"><div class="gm-big"></div><h4></h4><p class="gm-hint"></p><button type="button" class="gm-primary" id="gmAccept">Aceptar el reto</button><button type="button" class="gm-row" id="gmNo">Ahora no</button></div>');
    b.querySelector('.gm-big').textContent = G.icon; b.querySelector('h4').textContent = '@' + ch.from + ' te reta a «' + G.name + '»'; b.querySelector('.gm-hint').textContent = 'Su puntuación: ' + ch.score + unit(ch.id) + '. ' + G.how;
    b.querySelector('#gmNo').addEventListener('click', closeSheet); b.querySelector('#gmAccept').addEventListener('click', () => { closeSheet(); openArena({ id: ch.id, seed: ch.seed, challenge: ch }); });
  }
  /* Arena: tu cámara + el juego, a pantalla completa */
  async function openArena(o) {
    if (arena) return; if (!window.svAR || !window.svAR.Processor) { toast('Los minijuegos no están disponibles'); return; }
    const a = arena = { o }; const root = document.createElement('div'); root.className = 'gm-arena'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Minijuego');
    root.innerHTML = '<div class="gm-stage"></div><button type="button" class="gm-x" aria-label="Cerrar">✕</button><div class="gm-end" hidden></div>'; document.body.appendChild(root); a.root = root;
    const stage = root.querySelector('.gm-stage'), endEl = root.querySelector('.gm-end');
    const close = () => { if (a.rec) { try { if (a.rec.rec.state !== 'inactive') a.rec.rec.stop(); } catch (e) { /* ya parado */ } if (a.rec.mic) a.rec.mic.getTracks().forEach((t) => t.stop()); a.rec = null; } if (a.proc) { a.proc.setGame(null); a.proc.stop(); } if (a.cam) a.cam.getTracks().forEach((t) => t.stop()); touch.has = false; root.remove(); arena = null; };
    const onPt = (e) => { const cv = a.proc && a.proc.cv; if (!cv) return; const r = cv.getBoundingClientRect(); if (!r.width) return; touch.has = true; touch.x = clamp((e.clientX - r.left) / r.width, 0, 1); touch.y = clamp((e.clientY - r.top) / r.height, 0, 1); };
    stage.addEventListener('pointerdown', onPt); stage.addEventListener('pointermove', onPt);
    root.querySelector('.gm-x').addEventListener('click', close); a.close = close;
    try {
      if (window.__svArenaTrack) a.track = window.__svArenaTrack; else { a.cam = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false }); a.track = a.cam.getVideoTracks()[0]; }
    } catch (e) { toast('Necesito la cámara para jugar'); close(); return; }
    a.proc = new svAR.Processor(a.track, { lite: document.documentElement.classList.contains('lite') }); stage.appendChild(a.proc.cv); a.proc.cv.className = 'gm-cv';
      if (a.cam && window.svFlip) window.svFlip.button(stage, () => a.track, (nt) => { a.track = nt; a.cam = new MediaStream([nt]); a.proc.setSource(nt); });
    const finish = (r) => {
      if (o.record) { a.result = r; record(r.id, r.score); return; }   // v82: al grabar un reel, el panel sale cuando termina la grabación
      const isBest = record(r.id, r.score), ch = o.challenge; let res = '';
      if (ch) res = r.score > ch.score ? '¡Le ganaste a @' + ch.from + '! ' : r.score === ch.score ? 'Empate con @' + ch.from + '. ' : 'Esta vez gana @' + ch.from + '. ';
      endEl.hidden = false; endEl.innerHTML = '<p class="gm-res"></p><div class="gm-btns"><button type="button" id="gmAgain">Jugar otra vez</button><button type="button" id="gmSend"></button></div>';
      endEl.querySelector('.gm-res').textContent = res + (isBest ? '¡Nuevo récord! ' : '') + r.score + unit(r.id);
      const send = endEl.querySelector('#gmSend'); send.textContent = ch ? 'Enviar resultado a @' + ch.from : 'Retar a un amigo';
      endEl.querySelector('#gmAgain').addEventListener('click', () => { const id = r.id, ch2 = o.challenge, seed = ch2 ? ch2.seed : rndSeed(); close(); openArena({ id, seed, challenge: ch2 }); });
      send.addEventListener('click', () => {
        if (ch) { const txt = '🏆 Acepté tu reto «' + GAMES[r.id].name + '»: hice ' + r.score + unit(r.id) + ' contra tus ' + ch.score + unit(r.id) + '. ' + (r.score > ch.score ? '¡Te gané! 😎' : r.score === ch.score ? '¡Empatamos!' : '¡Me ganaste! 👏') + ' Revancha: ' + (linkFor(r.id, ch.seed, r.score, myUsername) || ''); if (dm(ch.from, txt)) { send.textContent = 'Enviado'; send.disabled = true; } else toast('No se pudo enviar'); }
        else { const lk = linkFor(r.id, r.seed, r.score, myUsername); if (!lk) { toast('Publica tu juego en la comunidad para retar por enlace, o juega en una llamada o sala'); return; } pickChat('🎮 ¡Te reto a «' + GAMES[r.id].name + '»! Mi puntuación: ' + r.score + unit(r.id) + '. Acepta: ' + lk, null); }
      });
    };
    a.session = makeSession(o.id, o.seed, { duration: o.duration, onEnd: finish, onClose: o.record ? () => recordPanel(a, o, endEl, close) : null }); a.proc.setGame(a.session);
    if (o.record) startRecording(a, close);
  }
  /* v82 · Grabar un reel jugando: cámara + juego (+ micrófono) → vídeo. Termina solo cuando acaba la pantalla de resultado */
  async function startRecording(a, close) {
    if (!window.MediaRecorder) { toast('Este navegador no puede grabar vídeo'); close(); return; }
    let mic = null; try { mic = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { mic = null; }
    if (!arena || arena !== a) { if (mic) mic.getTracks().forEach((t) => t.stop()); return; }
    const tracks = [a.proc.out].concat(mic ? mic.getAudioTracks() : []), mimes = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'], mime = mimes.find((m) => MediaRecorder.isTypeSupported(m)) || '';
    let rec; try { rec = new MediaRecorder(new MediaStream(tracks), mime ? { mimeType: mime, videoBitsPerSecond: 1800000 } : { videoBitsPerSecond: 1800000 }); } catch (e) { toast('No se pudo empezar a grabar'); close(); return; }
    const chunks = []; rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    a.rec = { rec, chunks, mic, mime: rec.mimeType || mime || 'video/webm' }; rec.start(500);
    a.recDone = new Promise((res) => { rec.onstop = () => res(new Blob(chunks, { type: (a.rec && a.rec.mime) || 'video/webm' })); });
  }
  async function recordPanel(a, o, endEl, close) {
    if (!a.rec) return; const done = a.recDone; try { if (a.rec.rec.state !== 'inactive') a.rec.rec.stop(); } catch (e) { /* ya parado */ }
    const blob = await done; if (arena !== a) return; if (a.rec && a.rec.mic) a.rec.mic.getTracks().forEach((t) => t.stop());
    const r = a.result || { id: o.id, seed: o.seed, score: 0 }, url = URL.createObjectURL(blob);
    endEl.hidden = false; endEl.innerHTML = '<video class="gm-prev" controls playsinline></video><p class="gm-res"></p><div class="gm-btns"><button type="button" id="gmRe">Repetir</button><button type="button" id="gmDraft">Guardar borrador</button><button type="button" id="gmUse">Usar en mi reel</button></div>';
    endEl.querySelector('.gm-prev').src = url; endEl.querySelector('.gm-res').textContent = '🎬 Grabado · ' + r.score + unit(r.id) + ' · ' + (blob.size / 1048576).toFixed(1) + ' MB';
    const finishUse = (draft) => { if (o.onRecorded) o.onRecorded({ blob, mime: blob.type || a.rec.mime, id: r.id, seed: r.seed, score: Math.floor(r.score), draft: !!draft }); URL.revokeObjectURL(url); close(); };
    endEl.querySelector('#gmUse').addEventListener('click', () => finishUse(false)); endEl.querySelector('#gmDraft').addEventListener('click', () => finishUse(true));
    endEl.querySelector('#gmRe').addEventListener('click', () => { URL.revokeObjectURL(url); const oo = Object.assign({}, o, { seed: rndSeed() }); close(); openArena(oo); });
  }

  /* ---------- Partidas EN VIVO (llamada o sala): se hablan por el canal de datos ---------- */
  function banner(html, actions) {
    clearBanner(); bannerEl = document.createElement('div'); bannerEl.className = 'gm-banner'; bannerEl.innerHTML = '<span></span><div></div>'; bannerEl.querySelector('span').textContent = html;
    actions.forEach((a) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = a.t; b.addEventListener('click', () => { clearBanner(); a.f(); }); bannerEl.querySelector('div').appendChild(b); }); document.body.appendChild(bannerEl);
    bannerEl._t = setTimeout(clearBanner, 15000);
  }
  function clearBanner() { if (bannerEl) { clearTimeout(bannerEl._t); bannerEl.remove(); bannerEl = null; } }
  function paintBoard() {
    if (!L) return; if (!boardEl) { boardEl = document.createElement('div'); boardEl.className = 'gm-board'; document.body.appendChild(boardEl); }
    const rows = [...L.scores.entries()].sort((a, b) => b[1] - a[1]);
    boardEl.innerHTML = '<div class="gm-board-h"><b></b><button type="button" aria-label="Cerrar">✕</button></div><ol></ol>'; boardEl.querySelector('b').textContent = GAMES[L.id].icon + ' ' + GAMES[L.id].name;
    const ol = boardEl.querySelector('ol'); rows.forEach(([n, s], i) => { const li = document.createElement('li'); li.innerHTML = '<span></span><b></b>'; li.querySelector('span').textContent = (i === 0 && rows.length > 1 ? '👑 ' : '') + n; li.querySelector('b').textContent = s + unit(L.id); ol.appendChild(li); });
    if (L.waiting) { const p = document.createElement('p'); p.textContent = 'Esperando resultados…'; boardEl.appendChild(p); }
    boardEl.querySelector('button').addEventListener('click', () => { if (boardEl) { boardEl.remove(); boardEl = null; } });
  }
  function beginLive(ctx, id, seed, dur) {
    const proc = ctx.proc(); if (!proc) { toast('Los minijuegos necesitan tu cámara encendida'); return; }
    L = { id, seed, ctx, scores: new Map(), waiting: true, mine: null }; const label = ctx.me();
    const session = makeSession(id, seed, { duration: dur, onEnd: (r) => { L.scores.set(label, r.score); L.waiting = true; ctx.send({ t: 'sc', g: id, seed, score: Math.floor(r.score) }); record(id, r.score); paintBoard(); },
      onClose: () => { proc.setGame(null); ctx.release(); } });
    proc.setGame(session); L.session = session;
  }
  const live = {
    start(id, ctx, dur) { if (!GAMES[id]) return; if (L && L.session && !L.session.closed) { toast('Ya hay una partida en marcha'); return; } const seed = rndSeed(), d = dur >= 3 && dur <= 60 ? Math.floor(dur) : 0; if (!ctx.proc) return; if (window.svStudio && /^u:/.test(id)) svStudio.sendSpec(id, ctx.send); ctx.send(Object.assign({ t: 'gm', g: id, seed }, d ? { d } : {})); beginLive(ctx, id, seed, d || undefined); },
    onMsg(m, who, ctx) {
      if (!m || typeof m !== 'object') return;
      if (m.t === 'gs') { if (window.svStudio) svStudio.onChunk(m, who); return; }
      if (m.t === 'gm' && GAMES[m.g] && Number.isInteger(m.seed) && m.seed > 0 && m.seed < 1e9) {
        if (L && L.session && !L.session.closed) return; const G = GAMES[m.g], d = Number.isInteger(m.d) && m.d >= 3 && m.d <= 60 ? m.d : undefined;
        banner(who + ' propone «' + G.name + '» ' + G.icon, [{ t: 'Jugar', f: () => beginLive(ctx, m.g, m.seed, d) }, { t: 'Ahora no', f: () => {} }]);
      } else if (m.t === 'sc' && L && m.g === L.id && m.seed === L.seed && Number.isFinite(m.score)) { L.scores.set(who, clamp(Math.floor(m.score), 0, 9999)); paintBoard(); }
    }
  };

  /* ---------- Entradas: enlace #reto-…, burbujas de chat y botón en Mensajes ---------- */
  let hashBusy = false;
  function fromHash() { const c2 = parseCustom(location.hash); if (c2 && !hashBusy) { hashBusy = true; history.replaceState(history.state, '', location.pathname + location.search); setTimeout(() => { hashBusy = false; }, 500); if (window.svStudio) svStudio.openRemote(c2); return; } const ch = parseChallenge(location.hash); if (!ch || hashBusy) return; hashBusy = true; history.replaceState(history.state, '', location.pathname + location.search); try { openChallenge(ch); } finally { setTimeout(() => { hashBusy = false; }, 500); } }
  window.addEventListener('hashchange', fromHash); if (location.hash) setTimeout(fromHash, 800);
  document.addEventListener('click', (e) => { const bub = e.target.closest && e.target.closest('.chat-bubble'); if (!bub) return; const m2 = /#juego-[0-9a-f-]{36}-[0-9]{1,9}-[0-9]{1,4}-[A-Za-z0-9._]{1,30}/i.exec(bub.textContent || ''); if (m2) { const c2 = parseCustom(m2[0]); if (c2 && window.svStudio) { e.preventDefault(); svStudio.openRemote(c2); } return; } const m = /#reto-[a-z]+-[0-9]{1,9}-[0-9]{1,4}-[A-Za-z0-9._]{1,30}/.exec(bub.textContent || ''); if (!m) return; const ch = parseChallenge(m[0]); if (ch) { e.preventDefault(); openChallenge(ch); } });
  function decorate() {
    const comp = document.getElementById('messengerComposeBtn'); if (!comp || document.getElementById('gamesBtn')) return;
    const b = document.createElement('button'); b.type = 'button'; b.id = 'gamesBtn'; b.className = 'mh-compose gm-entry'; b.setAttribute('aria-label', 'Minijuegos y retos');
    b.innerHTML = '<svg viewBox="0 0 24 24"><line x1="6" y1="12" x2="10" y2="12"/><line x1="8" y1="10" x2="8" y2="14"/><circle cx="15" cy="13" r="1"/><circle cx="18" cy="11" r="1"/><rect x="2" y="6" width="20" height="12" rx="4"/></svg>'; b.addEventListener('click', openHub); comp.parentNode.insertBefore(b, comp);
  }
  decorate();

  /* v82 · juegos creados (47-motor-juegos.js): se registran aquí con la clave «u:<id>»; los temporales (recibidos en una llamada o de la comunidad) no salen en las listas */
  const addCustom = (key, g) => { if (!/^u:[A-Za-z0-9_-]{3,40}$/.test(key) || GAME_IDS.includes(key)) return false; GAMES[key] = g; return true; };
  const dropCustom = (key) => { if (/^u:/.test(key)) delete GAMES[key]; };
  window.svGames = { ids: GAME_IDS, list: () => Object.keys(GAMES).filter((id) => !GAMES[id].temp).map((id) => ({ id, name: GAMES[id].name, icon: GAMES[id].icon, how: GAMES[id].how, custom: /^u:/.test(id) })), has: (id) => !!GAMES[id], info: (id) => (GAMES[id] ? { id, name: GAMES[id].name, icon: GAMES[id].icon, how: GAMES[id].how, tag: GAMES[id].tag || '', spec: GAMES[id].spec || null } : null), addCustom, dropCustom, parseCustom, rndSeed, toast, hub: openHub, arena: openArena, challenge: openChallenge, live,
    parseChallenge, linkFor, makeSession, _create: (id, seed) => GAMES[id].create(mulberry32(seed)), _mulberry: mulberry32, _best: best, _record: record, _l: () => L };
})();
