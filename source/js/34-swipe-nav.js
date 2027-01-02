/* =====================================================
   34 — Navegación por gestos (swipe) entre las pantallas principales
   Orden = el de la barra inferior: Inicio · Descubrir · Reels · Mensajes.
   · Deslizar a la izquierda va a la siguiente; a la derecha, a la anterior.
   · Reutiliza showMainView()/openMessenger() y pushNavView(): la barra inferior queda sincronizada
     y el botón/gesto «atrás» del sistema se comporta igual que al tocar las pestañas.
   · El gesto solo nace sobre las propias pantallas: hojas, modales, perfil, chat, visores y
     compositor quedan fuera porque su elemento es otro. Además se ignora si empieza en:
       un campo de texto, un carrusel o cualquier zona con scroll horizontal (historias, chips,
       fotos del pulso), un reel de vídeo (ahí lo resuelve 35-reels-gestos.js: deslizar rápido cambia de pantalla; mantener un instante y arrastrar busca en el vídeo), el borde izquierdo (gesto «atrás» del
       sistema) o el borde derecho en Inicio (ahí ya existe el gesto que muestra el cbcx).
   ===================================================== */
(function () {
  'use strict';
  const ORDER = ['home', 'search', 'reels', 'messenger'];
  const ROOT_SEL = '#feedContainer, #cbcx, #searchView, #reelsView, #messengerView';
  const IGNORE_SEL = 'input, textarea, select, [contenteditable="true"], [data-noswipe], .reel-item[data-media-kind="video"], .chat-window, .story-viewer';   // v50/v51: en un reel de VÍDEO los gestos horizontales los reconoce 35-reels-gestos.js (rápido = cambiar de pantalla, mantener + arrastrar = buscar)
  const LOCK_PX = 10, EDGE_LEFT = 18;
  const reduce = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  function viewEl(v) {
    const id = { home: 'feedContainer', search: 'searchView', reels: 'reelsView', messenger: 'messengerView' }[v];
    return id ? document.getElementById(id) : null;
  }
  const current = () => (typeof getCurrentMainView === 'function' ? getCurrentMainView() : 'home');

  // ¿Hay scroll horizontal en este elemento o en alguno de sus padres hasta la pantalla?
  function inHorizontalScroller(el) {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      if (n.scrollWidth > n.clientWidth + 2) {
        const ox = getComputedStyle(n).overflowX;
        if (ox === 'auto' || ox === 'scroll') return true;
      }
      if (n.matches && n.matches(ROOT_SEL)) break;
    }
    return false;
  }

  function slideIn(view, dir) {
    const el = viewEl(view); if (!el || reduce()) return;
    el.classList.remove('view-anim-in', 'sw-in-from-right', 'sw-in-from-left');
    void el.offsetWidth;
    el.classList.add(dir > 0 ? 'sw-in-from-right' : 'sw-in-from-left');
    el.addEventListener('animationend', function done() { el.classList.remove('sw-in-from-right', 'sw-in-from-left'); el.removeEventListener('animationend', done); });
  }

  // Cambia de pantalla igual que al tocar la pestaña (sin abrir el teclado en Descubrir)
  function go(view, dir) {
    if (view === 'messenger') { if (typeof openMessenger === 'function') openMessenger(); }
    else {
      const prev = current();
      if (prev === view) return;
      showMainView(view);
      if (view === 'search' && typeof renderSearchResults === 'function') renderSearchResults('');
      pushNavView(() => showMainView(prev));
    }
    slideIn(view, dir);
  }
  window.svSwipeGo = go;   // reutilizable (y probable)

  let st = null;
  function reset(animate) {
    if (!st) return;
    const el = st.el; st = null;
    if (!el) return;
    el.style.transition = animate ? 'transform .2s ease' : '';
    el.style.transform = '';
    if (animate) setTimeout(() => { el.style.transition = ''; }, 220);
  }

  document.addEventListener('touchstart', (e) => {
    reset(false);
    if (e.touches.length !== 1) return;
    const t = e.target; if (!t || !t.closest) return;
    if (!t.closest(ROOT_SEL) || t.closest(IGNORE_SEL) || inHorizontalScroller(t)) return;
    const x = e.touches[0].clientX, v = current(), i = ORDER.indexOf(v);
    if (i < 0 || x < EDGE_LEFT) return;
    if (v === 'home' && x > window.innerWidth * 0.88) return;
    st = { x, y: e.touches[0].clientY, t: Date.now(), v, i, el: viewEl(v), lock: '', dx: 0 };
  }, { passive: true });

  document.addEventListener('touchmove', (e) => {
    if (!st || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - st.x, dy = e.touches[0].clientY - st.y;
    if (!st.lock) {
      if (Math.abs(dx) < LOCK_PX && Math.abs(dy) < LOCK_PX) return;
      st.lock = Math.abs(dx) > Math.abs(dy) * 1.6 ? 'h' : 'v';
    }
    if (st.lock !== 'h') return;
    st.dx = dx;
    const hasTarget = ORDER[st.i + (dx < 0 ? 1 : -1)] !== undefined;
    if (st.el && !reduce()) st.el.style.transform = 'translateX(' + Math.round(dx * (hasTarget ? 0.32 : 0.1)) + 'px)';
  }, { passive: true });

  function end(cancel) {
    if (!st) return;
    const s = st;
    if (cancel || s.lock !== 'h') { reset(false); return; }
    const dt = Math.max(1, Date.now() - s.t), v = Math.abs(s.dx) / dt;
    const far = Math.abs(s.dx) > Math.min(90, window.innerWidth * 0.25);
    const flick = Math.abs(s.dx) > 40 && v > 0.5;
    const next = ORDER[s.i + (s.dx < 0 ? 1 : -1)];
    if ((far || flick) && next) { reset(false); go(next, s.dx < 0 ? 1 : -1); }
    else reset(true);
  }
  document.addEventListener('touchend', () => end(false), { passive: true });
  document.addEventListener('touchcancel', () => end(true), { passive: true });
})();
