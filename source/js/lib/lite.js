/* Modo ligero: se carga el primero y decide si el dispositivo es modesto (poca memoria, pocos núcleos, «ahorro de
   datos» o «reducir movimiento»). Si lo es, la app apaga desenfoques, sombras, animaciones y los módulos de color
   ambiental, y carga las imágenes de forma perezosa. También lo puedes forzar con ?lite=1 (y quitar con ?lite=0). */
(function () {
  'use strict';
  var d = document.documentElement, n = navigator, c = n.connection || {}, on = false;
  try {
    var q = /[?&]lite=([01])/.exec(location.search);
    if (q) localStorage.setItem('socialinv_lite', q[1]);
    var f = localStorage.getItem('socialinv_lite');
    on = f === '1' || (f !== '0' && ((n.deviceMemory && n.deviceMemory <= 2) || (n.hardwareConcurrency && n.hardwareConcurrency <= 2) ||
      c.saveData === true || /(^|-)2g$/.test(c.effectiveType || '') ||
      (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)));
  } catch (e) { /* sin almacenamiento: modo normal */ }
  window.SV_LITE = on;
  if (on) d.className += ' lite';
  /* Imágenes: carga perezosa y decodificación fuera del hilo principal (en todos los modos) */
  function tune(img) { if (!img.getAttribute('loading')) img.setAttribute('loading', 'lazy'); img.decoding = 'async'; }
  if (window.MutationObserver) {
    new MutationObserver(function (ms) {
      for (var i = 0; i < ms.length; i++) for (var j = 0; j < ms[i].addedNodes.length; j++) {
        var el = ms[i].addedNodes[j]; if (el.nodeType !== 1) continue;
        if (el.tagName === 'IMG') tune(el); else if (el.getElementsByTagName) { var k = el.getElementsByTagName('img'); for (var m = 0; m < k.length; m++) tune(k[m]); }
      }
    }).observe(d, { childList: true, subtree: true });
  }
})();
