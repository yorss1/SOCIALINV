/* v1.21 · Deslizar hacia abajo para actualizar (Inicio, Descubrir, Reels, Mensajes y Perfil).
   Cada módulo se apunta con svOnRefresh('pantalla', función); el círculo gira hasta que terminan. */
(function () {
  'use strict';
  var jobs = {};
  window.svOnRefresh = function (view, fn) { (jobs[view] = jobs[view] || []).push(fn); };
  var ROOTS = { profilePanel: 'profile', reelsView: 'reels', messengerView: 'messenger', searchView: 'search', feedContainer: 'home' };
  var SKIP = 'input, textarea, select, [contenteditable="true"], [data-noswipe], .chat-window, .story-viewer';
  var NEED = 70, MAX = 110;
  var start = null, pull = 0, busy = false, view = '', ball = null;

  var css = document.createElement('style');
  css.textContent = '#svPull{position:fixed;left:50%;top:calc(var(--sv-top,env(safe-area-inset-top,0px)) + 8px);width:36px;height:36px;margin-left:-18px;border-radius:50%;' +
    'background:#fff;color:#111;box-shadow:0 2px 10px rgba(0,0,0,.25);z-index:200001;display:none;align-items:center;justify-content:center;pointer-events:none}' +
    '#svPull i{width:18px;height:18px;border-radius:50%;border:2px solid currentColor;border-top-color:transparent;box-sizing:border-box}' +
    '#svPull.spin i{animation:svSpin .7s linear infinite}@keyframes svSpin{to{transform:rotate(360deg)}}' +
    '#feedContainer,#reelsScroll,#searchView,#messengerView,#profilePanel{overscroll-behavior-y:contain}html,body{overscroll-behavior-y:contain}';
  document.head.appendChild(css);

  function show(y, spinning) {
    if (!ball) { ball = document.createElement('div'); ball.id = 'svPull'; ball.setAttribute('role', 'status'); ball.setAttribute('aria-label', 'Actualizando'); ball.appendChild(document.createElement('i')); document.body.appendChild(ball); }
    ball.style.display = 'flex'; ball.classList.toggle('spin', spinning);
    ball.style.transform = 'translateY(' + (y - 36) + 'px)';
    ball.style.opacity = Math.min(1, y / NEED);
    ball.firstChild.style.transform = spinning ? '' : 'rotate(' + y * 4 + 'deg)';
  }
  function hide() { if (ball) ball.style.display = 'none'; }

  function viewOf(el) {
    for (var n = el; n && n !== document.body; n = n.parentElement) if (ROOTS[n.id]) return ROOTS[n.id];
    return '';
  }
  /* Solo cuenta si todo lo que hay bajo el dedo está ya arriba del todo */
  function atTop(el) {
    for (var n = el; n; n = n.parentElement) if (n.scrollTop > 0) return false;
    return (window.scrollY || 0) <= 0;
  }

  document.addEventListener('touchstart', function (e) {
    start = null;
    if (busy || e.touches.length !== 1 || !e.target.closest || e.target.closest(SKIP)) return;
    view = viewOf(e.target);
    if (!view || !jobs[view] || !atTop(e.target)) return;
    start = { x: e.touches[0].clientX, y: e.touches[0].clientY, el: e.target, on: false };
    pull = 0;
  }, { passive: true });

  document.addEventListener('touchmove', function (e) {
    if (!start) return;
    var dx = e.touches[0].clientX - start.x, dy = e.touches[0].clientY - start.y;
    if (!start.on) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      if (dy <= 0 || Math.abs(dx) * 1.5 > dy) { start = null; return; }
      start.on = true;
    }
    if (!atTop(start.el)) { start = null; hide(); return; }
    pull = Math.max(0, Math.min(MAX, dy * 0.5));
    show(pull, false);
  }, { passive: true });

  function end(cancel) {
    if (!start) return;
    var ready = !cancel && start.on && pull >= NEED; start = null;
    if (ready) refresh(view); else hide();
  }
  document.addEventListener('touchend', function () { end(false); }, { passive: true });
  document.addEventListener('touchcancel', function () { end(true); }, { passive: true });

  function refresh(v) {
    if (busy || !jobs[v]) return Promise.resolve();
    busy = true; show(NEED, true);
    var began = Date.now();
    var work = Promise.all(jobs[v].map(function (fn) { return Promise.resolve().then(fn).catch(function () {}); }));
    var limit = new Promise(function (res) { setTimeout(res, 10000); });   // sin red no se queda girando
    return Promise.race([work, limit]).then(function () {
      setTimeout(function () { busy = false; hide(); }, Math.max(0, 500 - (Date.now() - began)));
    });
  }
  window.svRefresh = refresh;
})();
