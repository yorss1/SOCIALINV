/* =====================================================
   35 — Reels: GESTOS (v50) y tutorial de la primera vez
   Gestos de UN dedo (más el pellizco de dos) sobre el reel. Los que ya existían no cambian: tocar = pausa/reanuda, doble toque = like,
   mantener el lado DERECHO = 2x (08-compartir-compositor.js). Lo nuevo:
     · DESLIZAR RÁPIDO a izquierda/derecha → cambia de pantalla: izquierda = Mensajes, derecha = Descubrir (las dos que rodean Reels).
     · MANTENER un instante (~0,26 s, vibra y sale «◀ arrastra ▶») y ENTONCES ARRASTRAR a cualquier lado → buscar en el vídeo (cuadros). Sin barra visible:
       solo un indicador de tiempo. Ancho de pantalla = min(duración, 60 s). Mientras se arrastra, el vídeo se pausa en silencio y, al soltar, sigue si estaba sonando.
       Así los dos gestos no chocan: lo que decide es si el dedo se movió ANTES o DESPUÉS de la pausa corta. (En un reel de imagen no hay búsqueda: ahí manda 34-swipe-nav.js.)
     · MANTENER PULSADO el lado IZQUIERDO sin moverte (~0,7 s) → seguir / dejar de seguir. Un anillo se llena bajo el dedo (así se nota que es a propósito),
       vibra al completarse y sale una burbuja que dice qué pasó (seguiste / dejaste de seguir), para evitar errores por un gesto sin querer.
       Es el espejo del 2x: derecha = acelerar, izquierda = seguir. Un movimiento de más de 10 px lo cancela (así no choca con deslizar ni con el scroll).
     · PELLIZCO con dos dedos → pantalla completa (hacia afuera) y volver (hacia adentro): sin botones, como Instagram a pantalla completa.
   El reconocedor (createRecognizer) es el MISMO para los reels reales y para el tutorial, que lo usa en modo práctica (no sigue a nadie de verdad).
   Reglas del proyecto: nada de handlers en línea, textos escapados (aquí todo va con textContent), sin imágenes nuevas, prefijo de clases `rg-`.
   ===================================================== */
(function () {
  'use strict';
  /* AFINADO v51 (todo en un sitio): ARM_MS = pausa corta que «arma» la búsqueda (antes de eso, mover el dedo = cambiar de pantalla);
     seguir = mantener HOLD_MS sin moverse (anillo desde RING_DELAY, ya pasada la ventana de armado); 12 px de tolerancia (el dedo tiembla);
     horizontal = 1,2× más que vertical; cambiar de pantalla: >90 px (o 25 % del ancho) o un toque rápido de >40 px a >0,5 px/ms; pellizco ×1,2 / ×0,84. */
  const ARM_MS = 260, HOLD_MS = 700, RING_DELAY = 320, SLOP = 12, PINCH_OUT = 1.2, PINCH_IN = 0.84, SCRUB_MAX_S = 60, H_RATIO = 1.2;
  const NAV_FAR = () => Math.min(90, window.innerWidth * 0.25), NAV_EDGE = 18;
  const IGNORE = '.reel-right-column, .reel-top-bar-container, .reel-meta-row, .reel-info .desc, .reel-sound-btn, .rg-bubble';
  const $ = (id) => document.getElementById(id);
  const reduce = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const buzz = (ms) => { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* sin vibración: no pasa nada */ } };
  const view = $('reelsView'), scroller = $('reelsScroll');
  if (!view || !scroller) return;
  const fmt = (t) => (typeof formatDuration === 'function' ? formatDuration(t) : Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0'));

  /* ---------- Anillo de «mantener pulsado» (uno solo, se reutiliza) ---------- */
  const ring = document.createElement('div');
  ring.className = 'rg-ring'; ring.setAttribute('aria-hidden', 'true');
  ring.innerHTML = '<svg viewBox="0 0 64 64"><circle class="bg" cx="32" cy="32" r="26"/><circle class="fg" cx="32" cy="32" r="26"/></svg><b class="rg-ring-t"></b>';
  ring.style.setProperty('--rg-fill', (HOLD_MS - RING_DELAY) + 'ms');
  document.body.appendChild(ring);
  function ringShow(x, y, label) { ring.querySelector('.rg-ring-t').textContent = label || ''; ring.style.left = x + 'px'; ring.style.top = y + 'px'; ring.classList.remove('rg-ring-on', 'rg-ring-done'); void ring.offsetWidth; ring.classList.add('rg-ring-on'); }
  function ringDone() { ring.classList.add('rg-ring-done'); setTimeout(ringHide, 260); }
  function ringHide() { ring.classList.remove('rg-ring-on', 'rg-ring-done'); }
  /* Pista de «armado»: aparece al mantener un instante, para saber que ahora arrastrar BUSCA en el vídeo (y no cambia de pantalla) */
  const arm = document.createElement('div');
  arm.className = 'rg-arm'; arm.setAttribute('aria-hidden', 'true'); arm.innerHTML = '<i>◀</i><span>arrastra</span><i>▶</i>';
  document.body.appendChild(arm);
  function armShow(x, y) { arm.style.left = x + 'px'; arm.style.top = y + 'px'; arm.classList.add('rg-arm-on'); }
  function armHide() { arm.classList.remove('rg-arm-on'); }

  /* ---------- Reconocedor de gestos (compartido con el tutorial) ----------
     cb: accept(target)→bool · canHold(x,target)→bool · canScrub(target)→bool (se puede armar la búsqueda) · scrubStart/scrub/scrubEnd · canNav(x,target)→bool · navMove(dx)/navEnd(dx,done) · nav(dir) · hold(info) · holdEnd · pinch(+1|-1)  */
  function createRecognizer(el, cb) {
    let s = null;
    const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    function cancelHold() { if (!s) return; clearTimeout(s.holdT); clearTimeout(s.ringT); clearTimeout(s.armT); armHide(); if (s.lock !== 'hold') ringHide(); }
    function finish(cancel) {
      if (!s) return;
      const st = s; cancelHold(); s = null;
      if (st.lock === 'h' && cb.scrubEnd) cb.scrubEnd(st, !!cancel);
      if (st.lock === 'hold' && cb.holdEnd) cb.holdEnd(st);
      if (st.lock === 'n') {
        const dt = Math.max(1, Date.now() - st.t), v = Math.abs(st.dx) / dt;
        const go = !cancel && (Math.abs(st.dx) > NAV_FAR() || (Math.abs(st.dx) > 40 && v > 0.5));
        if (cb.navEnd) cb.navEnd(st.dx, go);
        if (go && cb.nav) cb.nav(st.dx < 0 ? 1 : -1, st);
      }
    }
    el.addEventListener('touchstart', (e) => {
      if (e.touches.length === 2 && s) {   // el segundo dedo convierte el gesto en pellizco
        const was = s.lock; cancelHold(); if (was === 'h' && cb.scrubEnd) cb.scrubEnd(s, true); if (was === 'n' && cb.navEnd) cb.navEnd(0, false);
        s.lock = 'p'; s.d0 = dist(e.touches); s.pinched = false; return;
      }
      if (e.touches.length !== 1) return;
      finish(true);
      const t = e.target; if (!t || !t.closest || !cb.accept(t)) return;
      const x = e.touches[0].clientX, y = e.touches[0].clientY;
      s = { x, y, t: Date.now(), target: t, lock: '', holdT: 0, ringT: 0, armT: 0, armed: false, dx: 0 };
      if (cb.canScrub && cb.canScrub(t)) {
        const me0 = s;
        me0.armT = setTimeout(() => { if (s !== me0 || me0.lock) return; me0.armed = true; buzz(8); armShow(x, Math.max(90, y - 92)); }, ARM_MS);
      }
      if (cb.canHold && cb.canHold(x, t)) {
        const me = s;
        me.ringT = setTimeout(() => { if (s === me && !me.lock) ringShow(x, y, cb.label ? cb.label(t) : ''); }, RING_DELAY);
        me.holdT = setTimeout(() => { if (s !== me || me.lock) return; me.lock = 'hold'; armHide(); ringDone(); buzz(18); cb.hold(me); }, HOLD_MS);
      }
    }, { passive: true });
    el.addEventListener('touchmove', (e) => {
      if (!s) return;
      if (s.lock === 'p') {
        if (e.touches.length === 2 && !s.pinched && s.d0 > 0) {
          const r = dist(e.touches) / s.d0; if (cb.pinchMove) cb.pinchMove(r);
          if (r > PINCH_OUT) { s.pinched = true; cb.pinch && cb.pinch(1); } else if (r < PINCH_IN) { s.pinched = true; cb.pinch && cb.pinch(-1); }
        }
        return;
      }
      if (e.touches.length !== 1 || s.lock === 'hold') return;
      const dx = e.touches[0].clientX - s.x, dy = e.touches[0].clientY - s.y;
      if (!s.lock) {
        if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
        const armed = s.armed; cancelHold();
        if (Math.abs(dx) > Math.abs(dy) * H_RATIO) {
          if (armed && cb.canScrub && cb.canScrub(s.target)) { s.lock = 'h'; buzz(6); if (cb.scrubStart) cb.scrubStart(s); }   // pausa corta + arrastrar = buscar
          else if (cb.canNav && s.x >= NAV_EDGE && cb.canNav(s.x, s.target)) s.lock = 'n';                                       // arrastrar sin pausa = cambiar de pantalla
          else s.lock = 'v';
        } else s.lock = 'v';
      }
      if (s.lock === 'h' && cb.scrub) cb.scrub(s, dx);
      if (s.lock === 'n') { s.dx = dx; if (cb.navMove) cb.navMove(dx); }
    }, { passive: true });
    el.addEventListener('touchend', (e) => { if (e.touches.length === 0) { if (cb.pinchMove) cb.pinchMove(1, true); finish(false); } }, { passive: true });
    el.addEventListener('touchcancel', () => { if (cb.pinchMove) cb.pinchMove(1, true); finish(true); }, { passive: true });
  }

  /* ---------- Burbuja flotante (seguir / dejar de seguir, y avisos de gestos) ---------- */
  let bubbleEl = null, bubbleT = 0;
  function bubble(text, kind, avatarSrc) {
    if (!bubbleEl) {
      bubbleEl = document.createElement('div'); bubbleEl.className = 'rg-bubble'; bubbleEl.setAttribute('role', 'status'); bubbleEl.setAttribute('aria-live', 'polite');
      bubbleEl.innerHTML = '<img alt=""><i></i><span></span>'; document.body.appendChild(bubbleEl);
    }
    const img = bubbleEl.querySelector('img');
    if (avatarSrc) img.src = avatarSrc; img.style.display = avatarSrc ? '' : 'none';
    bubbleEl.querySelector('span').textContent = text;
    bubbleEl.dataset.kind = kind || 'info';
    bubbleEl.classList.remove('show'); void bubbleEl.offsetWidth; bubbleEl.classList.add('show');
    clearTimeout(bubbleT); bubbleT = setTimeout(() => bubbleEl.classList.remove('show'), 2300);
  }

  /* ---------- Seguir ---------- */
  function syncFollow(u) {
    const sn = window.SocialInv && SocialInv.followState;
    document.querySelectorAll('.reel-item').forEach((r) => {
      const bar = r.querySelector('.reel-top-bar-left'); const name = bar && bar.dataset.username;
      if (!name || (u && name !== u)) return;
      if (sn && sn(name) === 'following') r.dataset.following = '1'; else delete r.dataset.following;
    });
  }
  function toggleFollow(reel) {
    const bar = reel.querySelector('.reel-top-bar-left'); const u = bar && bar.dataset.username; if (!u) return;
    const av = reel.querySelector('.reel-circle-ft'); const src = av ? av.getAttribute('src') : '';
    if (u === myUsername) { bubble('Este reel es tuyo', 'info', src); return; }
    const before = SocialInv.followState(u);
    const st = SocialInv.toggleFollow(u);   // único punto de entrada para seguir (regla del proyecto)
    if (st === 'requested' && typeof appToastEl !== 'undefined' && appToastEl) appToastEl.classList.remove('show');   // la burbuja ya lo dice: evita el aviso doble
    syncFollow(u);
    if (st === 'following') bubble('Ahora sigues a @' + u, 'on', src);
    else if (st === 'requested') bubble('Solicitud enviada a @' + u, 'on', src);
    else bubble(before === 'requested' ? 'Cancelaste la solicitud a @' + u : 'Dejaste de seguir a @' + u, 'off', src);
  }

  /* ---------- Pantalla completa ---------- */
  let fsHinted = false;
  function setFs(on) {
    on = !!on; if (view.classList.contains('reel-fs') === on) return;
    view.classList.toggle('reel-fs', on); document.documentElement.classList.toggle('rg-fs', on);
    buzz(10);
    if (on && !fsHinted) { fsHinted = true; bubble('Pellizca hacia adentro para volver', 'info'); }
  }

  /* ---------- Gestos sobre los reels reales ---------- */
  const reelOf = (t) => t.closest('.reel-item');
  const suppressTap = (reel, ms) => { reel.dataset.suppressTapPause = '1'; setTimeout(() => { reel.dataset.suppressTapPause = '0'; }, ms || 450); };   // el «click» que llega al soltar no debe pausar
  let sc = null;   // estado del deslizamiento en curso
  createRecognizer(scroller, {
    accept: (t) => !!reelOf(t) && !t.closest(IGNORE),
    canHold: (x) => x < window.innerWidth * 0.5,   // izquierda = seguir (derecha = 2x)
    label: (t) => { const r = reelOf(t), b = r && r.querySelector('.reel-top-bar-left'); return r && r.dataset.following === '1' ? 'Dejar de seguir' : 'Seguir' + (b && b.dataset.username ? ' a @' + b.dataset.username : ''); },
    pinchMove: (r, end) => {   // vista previa: el vídeo «respira» un poco con los dedos y se asienta al soltar
      view.classList.toggle('rg-pinching', !end); view.style.setProperty('--rg-pz', end ? 1 : Math.max(0.94, Math.min(1.08, 1 + (r - 1) * 0.12)).toFixed(3));
    },
    canScrub: (t) => { const r = reelOf(t), fg = r && r.querySelector('.reel-media-fg'); return !!(r && r.dataset.mediaKind === 'video' && fg && fg.tagName === 'VIDEO' && isFinite(fg.duration) && fg.duration > 0); },
    scrubStart: (st) => {
      const reel = reelOf(st.target), fg = reel.querySelector('.reel-media-fg'), bg = reel.querySelector('.reel-media-bg');
      sc = { reel, fg, bg, t0: fg.currentTime, wasPlaying: !fg.paused, hud: reel.querySelector('.rg-scrub') };
      fg.pause(); if (bg && bg.tagName === 'VIDEO') bg.pause();
      reel.classList.remove('reel-hud-on'); reel.classList.add('rg-scrubbing'); suppressTap(reel, 700);
      if (sc.hud) sc.hud.querySelector('.rg-scrub-d').textContent = fmt(fg.duration);
    },
    scrub: (st, dx) => {
      if (!sc) return;
      const dur = sc.fg.duration, span = Math.min(dur, SCRUB_MAX_S);
      const t = Math.max(0, Math.min(dur - 0.05, sc.t0 + (dx / window.innerWidth) * span));
      if (!sc.edge && (t <= 0 || t >= dur - 0.06)) { sc.edge = true; buzz(8); } else if (t > 0.3 && t < dur - 0.3) sc.edge = false;   // «toc» al llegar al principio o al final
      sc.fg.currentTime = t; if (sc.bg && sc.bg.tagName === 'VIDEO') sc.bg.currentTime = t;
      const dl = t - sc.t0; if (sc.hud) { const e = sc.hud.querySelector('.rg-scrub-dl'); if (e) e.textContent = (dl >= 0 ? '▶ +' : '◀ −') + Math.round(Math.abs(dl)) + ' s'; }
      if (sc.hud) { sc.hud.querySelector('.rg-scrub-t').textContent = fmt(t); sc.hud.querySelector('.rg-scrub-bar i').style.width = (t / dur * 100) + '%'; }
    },
    scrubEnd: () => {
      if (!sc) return; const c = sc; sc = null;
      setTimeout(() => c.reel.classList.remove('rg-scrubbing'), 650);   // el indicador se queda un instante tras soltar
      suppressTap(c.reel, 450);
      if (c.wasPlaying && !c.reel.classList.contains('reel-paused-manually') && c.reel.classList.contains('reel-playing')) reelPlayMedia(c.reel);
    },
    canNav: () => !!window.svSwipeGo && !view.classList.contains('reel-fs'),   // en pantalla completa no se cambia de pantalla por accidente (se sale con el pellizco)
    navMove: (dx) => { if (reduce()) return; view.style.transition = ''; view.style.transform = 'translateX(' + Math.round(dx * 0.32) + 'px)'; },
    navEnd: (dx, go) => {
      const r = view.querySelector('.reel-item.reel-playing'); if (r) suppressTap(r, 700);
      if (go) { view.style.transform = ''; return; }
      view.style.transition = 'transform .2s ease'; view.style.transform = ''; setTimeout(() => { view.style.transition = ''; }, 220);
    },
    nav: (dir) => { window.svSwipeGo(dir > 0 ? 'messenger' : 'search', dir); },   // izquierda → Mensajes, derecha → Descubrir
    hold: (st) => { const reel = reelOf(st.target); if (!reel) return; suppressTap(reel, 1200); toggleFollow(reel); },
    holdEnd: (st) => { const reel = reelOf(st.target); if (reel) suppressTap(reel, 450); },
    pinch: (dir) => { setFs(dir > 0); const r = view.querySelector('.reel-item.reel-playing'); if (r) suppressTap(r, 600); },
  });

  /* Al entrar/salir de Reels: se sale de pantalla completa y se refresca quién sigues (pudo cambiar en un perfil) */
  new MutationObserver(() => {
    if (document.documentElement.dataset.svView !== 'reels') { setFs(false); ringHide(); } else { syncFollow(); tutoMaybe(); }
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-sv-view'] });

  /* =====================================================
     Tutorial de la primera vez (como el de Instagram): explica los 3 gestos y ESPERA a que la persona los haga.
     Es una práctica: no sigue a nadie ni mueve ningún vídeo. «Omitir» siempre disponible. Se guarda en localStorage (sv_reels_tuto).
     ===================================================== */
  const TUTO_KEY = 'sv_reels_tuto';
  let tutoSeenMem = false, tutoEl = null;
  const tutoSeen = () => { try { return localStorage.getItem(TUTO_KEY) === '1'; } catch (e) { return tutoSeenMem; } };
  const tutoMark = () => { tutoSeenMem = true; try { localStorage.setItem(TUTO_KEY, '1'); } catch (e) { /* sin almacenamiento: solo esta sesión */ } };
  const STEPS = [
    { id: 'nav', title: 'Desliza rápido para cambiar de pantalla', text: 'Un deslizamiento rápido a la izquierda abre Mensajes; a la derecha, Descubrir. Pruébalo (aquí es solo práctica).', ok: '¡Así se cambia de pantalla!' },
    { id: 'scrub', title: 'Mantén un instante y arrastra', text: 'Deja el dedo quieto un momento (vibra y sale «arrastra») y entonces muévelo a un lado: avanzas o retrocedes en el vídeo.', ok: '¡Eso es!' },
    { id: 'follow', title: 'Mantén pulsado a la izquierda', text: 'Deja el dedo en la mitad izquierda hasta que el anillo se llene: sigues (o dejas de seguir) a quien publicó el reel.', ok: '¡Así se sigue!' },
    { id: 'pinch', title: 'Pellizca con dos dedos', text: 'Sepáralos para ver el reel sin botones. Júntalos para volver.', ok: '¡Pantalla completa!' },
  ];
  function tutoMaybe() {
    if (tutoEl || tutoSeen() || document.documentElement.dataset.svView !== 'reels' || !scroller.querySelector('.reel-item')) return;
    setTimeout(() => { if (!tutoEl && !tutoSeen() && document.documentElement.dataset.svView === 'reels' && scroller.querySelector('.reel-item')) openTuto(); }, 700);
  }
  function openTuto() {
    if (tutoEl) return;
    setFs(false);
    const el = tutoEl = document.createElement('div');
    el.className = 'rg-tuto'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Gestos de Reels');
    el.innerHTML = `<button type="button" class="rg-tuto-skip">Omitir</button>
      <div class="rg-demo" data-step="0"><i class="rg-d-finger"></i><i class="rg-d-finger2"></i><div class="rg-d-bar"><i></i></div><b class="rg-d-check">✓</b></div>
      <div class="rg-tuto-card"><div class="rg-tuto-dots"><i></i><i></i><i></i><i></i></div><h3></h3><p></p><small class="rg-tuto-st"></small>
      <button type="button" class="rg-tuto-ok" hidden>Entendido</button></div>`;
    document.body.appendChild(el);
    let i = 0, done = false, busy = false, scrubAcc = 0;
    const demo = el.querySelector('.rg-demo'), dots = el.querySelectorAll('.rg-tuto-dots i'), st = el.querySelector('.rg-tuto-st'), okBtn = el.querySelector('.rg-tuto-ok');
    const bar = el.querySelector('.rg-d-bar i');
    function close(mark) { if (mark) tutoMark(); ringHide(); el.classList.remove('on'); setTimeout(() => { el.remove(); if (tutoEl === el) tutoEl = null; }, 250); }
    function show(n) {
      i = n; busy = false; scrubAcc = 0; bar.style.width = '0%';
      const S = STEPS[n]; demo.dataset.step = n; demo.classList.remove('ok');
      el.querySelector('h3').textContent = S.title; el.querySelector('p').textContent = S.text;
      dots.forEach((d, k) => { d.className = k < n ? 'done' : k === n ? 'cur' : ''; });
      st.textContent = 'Pruébalo ahora'; st.className = 'rg-tuto-st';
      okBtn.hidden = !(S.id === 'pinch' && (navigator.maxTouchPoints || 0) < 2);   // sin pantalla multitáctil (ordenador): botón para continuar
    }
    function pass() {
      if (busy || done) return; busy = true; buzz(14);
      demo.classList.add('ok'); st.textContent = STEPS[i].ok; st.className = 'rg-tuto-st ok';
      dots[i].className = 'done';
      setTimeout(() => { if (i < STEPS.length - 1) show(i + 1); else { done = true; st.textContent = '¡Listo! Ya conoces los gestos'; setTimeout(() => close(true), 1100); } }, 950);
    }
    el.querySelector('.rg-tuto-skip').addEventListener('click', () => close(true));
    okBtn.addEventListener('click', pass);
    createRecognizer(el, {
      accept: (t) => !t.closest('.rg-tuto-skip, .rg-tuto-ok'),
      canHold: (x) => STEPS[i].id === 'follow' && x < window.innerWidth * 0.5,
      canScrub: () => STEPS[i].id === 'scrub',
      canNav: () => true,
      navMove: (dx) => { if (STEPS[i].id === 'nav') bar.style.width = Math.min(100, 50 + dx / window.innerWidth * 100) + '%'; },
      navEnd: (dx, go) => { if (!go && STEPS[i].id === 'nav') bar.style.width = '0%'; },
      nav: () => {
        if (STEPS[i].id === 'nav') pass();
        else if (STEPS[i].id === 'scrub') { st.textContent = 'Primero deja el dedo quieto un instante, luego arrastra'; st.className = 'rg-tuto-st hint'; }
      },
      scrub: (s, dx) => { scrubAcc = Math.max(scrubAcc, Math.abs(dx)); bar.style.width = Math.min(100, 50 + dx / window.innerWidth * 100) + '%'; if (scrubAcc > 70) pass(); },
      hold: () => { if (STEPS[i].id === 'follow') pass(); },
      label: () => 'Sigue manteniendo…',
      pinch: (dir) => { if (STEPS[i].id === 'pinch' && dir > 0) pass(); },
    });
    el.addEventListener('touchstart', (e) => {   // pistas amables si hace otro gesto
      if (e.touches.length !== 1 || busy || done) return;
      if (STEPS[i].id === 'follow' && e.touches[0].clientX >= window.innerWidth * 0.5) { st.textContent = 'Hazlo en la mitad izquierda de la pantalla'; st.className = 'rg-tuto-st hint'; }
    }, { passive: true });
    show(0); requestAnimationFrame(() => el.classList.add('on'));
  }

  window.SvReelsGestos = {
    tutorial: () => openTuto(),                       // volver a verlo (por ejemplo desde Ajustes)
    reset: () => { try { localStorage.removeItem(TUTO_KEY); } catch (e) { /* nada */ } tutoSeenMem = false; },
    fullscreen: setFs, follow: toggleFollow,
  };
  tutoMaybe();
  new MutationObserver((m) => { if (m.some((x) => x.addedNodes.length)) tutoMaybe(); }).observe(scroller, { childList: true });
})();
