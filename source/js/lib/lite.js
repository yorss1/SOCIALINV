/* Modo ligero: se carga el primero y decide si el dispositivo es modesto (poca memoria, pocos núcleos, «ahorro de
   datos» o «reducir movimiento»). Si lo es, la app apaga desenfoques, sombras, animaciones y los módulos de color
   ambiental, y carga las imágenes de forma perezosa. También lo puedes forzar con ?lite=1 (y quitar con ?lite=0). */
(function () {
  'use strict';
  window.SV_BUILD = 'v34';
  /* Archivos locales (vistas previas): se guardan al crearse la URL blob: para poder SUBIRLOS sin volver a leerlos con fetch().
     Así la subida no depende de la CSP ni de que la URL ya se haya revocado (antes: «Failed to fetch»). */
  var KEEP = {}, ORDER = [], TOTAL = 0, _c = URL.createObjectURL;
  URL.createObjectURL = function (o) {
    var u = _c.call(URL, o);
    try {
      if (o && typeof o.size === 'number') {
        KEEP[u] = o; ORDER.push(u); TOTAL += o.size;
        while (ORDER.length > 40 || (TOTAL > 80 * 1048576 && ORDER.length > 1)) { var k = ORDER.shift(); if (KEEP[k]) { TOTAL -= KEEP[k].size; delete KEEP[k]; } }
      }
    } catch (e) { /* se usará fetch como último recurso */ }
    return u;
  };
  /* Devuelve un Blob a partir de blob:/data:/ruta. Orden: registro → decodificar data: → fetch. */
  window.svBlobOf = function (src) {
    if (KEEP[src]) return Promise.resolve(KEEP[src]);
    var m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(src || '');
    if (m) {
      try {
        var bin = m[2] ? atob(m[3]) : decodeURIComponent(m[3]), a = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
        return Promise.resolve(new Blob([a], { type: m[1] || 'application/octet-stream' }));
      } catch (e) { /* cae a fetch */ }
    }
    return fetch(src).then(function (r) { return r.blob(); });
  };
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
