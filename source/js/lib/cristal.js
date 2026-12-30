/* v1.19 · Muestra el difuminado de la barra de estado en el perfil y en las pantallas cuyo contenido pasa por debajo. */
(function () {
  'use strict';
  function start() {
    var panel = document.getElementById('profilePanel'), root = document.documentElement;
    var blur = document.createElement('div');
    blur.id = 'svBlur'; blur.setAttribute('aria-hidden', 'true'); blur.innerHTML = '<i></i><i></i><i></i><i></i>';
    document.body.appendChild(blur);
    function update() {
      var profile = panel && panel.classList.contains('open');
      blur.classList.toggle('on', !!(profile || root.classList.contains('sv-bar-scrim') && root.classList.contains('sv-apk')));
    }
    var watch = new MutationObserver(update);
    if (panel) watch.observe(panel, { attributes: true, attributeFilter: ['class'] });
    watch.observe(root, { attributes: true, attributeFilter: ['class'] });
    update();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
