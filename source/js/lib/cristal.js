/* v1.19.2 · Difuminado bajo las barras del teléfono (arriba y abajo), solo en la APK. */
(function () {
  'use strict';
  function start() {
    var root = document.documentElement;
    if (!root.classList.contains('sv-apk')) return;
    ['svBlur', 'svBlurB'].forEach(function (id) {
      var blur = document.createElement('div');
      blur.id = id; blur.className = 'on'; blur.setAttribute('aria-hidden', 'true'); blur.innerHTML = '<i></i><i></i><i></i><i></i>';
      document.body.appendChild(blur);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
