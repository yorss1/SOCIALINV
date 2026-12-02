/* SENSACIÓN DE APP NATIVA cuando SOCIALINV está INSTALADA (pantalla de inicio / modo standalone).
   En el navegador normal no cambia nada (ahí la gente puede ampliar y seleccionar como siempre).
   Instalada: sin zoom con dos dedos, sin zoom al doble toque, sin selección de texto ni menú de «copiar/guardar imagen»
   al mantener pulsado (salvo dentro de campos de texto), sin rebote de la página. Va el PRIMERO del head para que la
   clase llegue antes del primer pintado. Los estilos están en source/css/app-feel.css.
   Nota: el doble toque para dar «me gusta» NO se toca (no se bloquea touchend); el zoom se evita con el viewport y con
   touch-action. En iOS el viewport no basta, por eso también se cancelan los gestos de pellizco. */
(function () {
  'use strict';
  var mq = function (q) { try { return window.matchMedia && window.matchMedia(q).matches; } catch (e) { return false; } };
  var standalone = mq('(display-mode: standalone)') || mq('(display-mode: fullscreen)') || mq('(display-mode: minimal-ui)') || window.navigator.standalone === true;
  if (!standalone) return;
  var root = document.documentElement; root.classList.add('sv-standalone');

  var meta = document.querySelector('meta[name="viewport"]');
  if (meta) meta.setAttribute('content', 'width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover');

  var opt = { passive: false };
  var stop = function (e) { if (e.cancelable) e.preventDefault(); };
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(function (t) { document.addEventListener(t, stop, opt); });          // pellizco en iOS
  document.addEventListener('touchmove', function (e) { if (e.touches && e.touches.length > 1 && e.cancelable) e.preventDefault(); }, opt);
  document.addEventListener('wheel', function (e) { if (e.ctrlKey && e.cancelable) e.preventDefault(); }, opt);                // zoom con rueda (escritorio)
  document.addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && /^[-+=0]$/.test(e.key)) e.preventDefault(); });

  /* Solo se puede seleccionar y abrir el menú contextual dentro de campos de texto */
  var editable = function (n) {
    var el = n && n.nodeType === 3 ? n.parentElement : n;
    return !!(el && el.closest && el.closest('input, textarea, [contenteditable=""], [contenteditable="true"]'));
  };
  document.addEventListener('selectstart', function (e) { if (!editable(e.target)) e.preventDefault(); });
  document.addEventListener('contextmenu', function (e) { if (!editable(e.target)) e.preventDefault(); });
  document.addEventListener('dragstart', function (e) { if (!editable(e.target)) e.preventDefault(); });
})();
