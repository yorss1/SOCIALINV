/* Modo ligero: se carga el primero y decide si el dispositivo es modesto (poca memoria, pocos núcleos, «ahorro de
   datos» o «reducir movimiento»). Si lo es, la app apaga desenfoques, sombras, animaciones y los módulos de color
   ambiental, y carga las imágenes de forma perezosa. También lo puedes forzar con ?lite=1 (y quitar con ?lite=0). */
(function () {
  'use strict';
  window.SV_BUILD = 'v1.26.0';
  /* Archivos locales (vistas previas): se guardan al crearse la URL blob: para poder SUBIRLOS sin volver a leerlos con fetch().
     Así la subida no depende de la CSP ni de que la URL ya se haya revocado (antes: «Failed to fetch»). */
  var KEEP = {}, ORDER = [], TOTAL = 0, _c = URL.createObjectURL;
  URL.createObjectURL = function (o) {
    var u = _c.call(URL, o);
    try {
      if (o && typeof o.size === 'number') {
        KEEP[u] = o; ORDER.push(u); if (o.size <= 25 * 1048576) TOTAL += o.size;   // los archivos grandes se leen del disco, no ocupan memoria
        while (ORDER.length > 40 || (TOTAL > 80 * 1048576 && ORDER.length > 1)) { var k = ORDER.shift(); if (KEEP[k]) { if (KEEP[k].size <= 25 * 1048576) TOTAL -= KEEP[k].size; delete KEEP[k]; } }
      }
    } catch (e) { /* se usará fetch como último recurso */ }
    return u;
  };
  var _r = URL.revokeObjectURL;
  URL.revokeObjectURL = function (u) {
    _r.call(URL, u);
    setTimeout(function () { if (KEEP[u]) { if (KEEP[u].size <= 25 * 1048576) TOTAL -= KEEP[u].size; delete KEEP[u]; var i = ORDER.indexOf(u); if (i > -1) ORDER.splice(i, 1); } }, 600000);   // margen de 10 min para terminar la subida
  };
  /* Copia el archivo elegido a MEMORIA en el momento de elegirlo. En Android un File de la galería/cámara puede volverse
     ilegible cuando se limpia el selector (<input>.value = '') o pasa un rato; la subida en segundo plano lo leía después y el
     navegador solo decía «Failed to fetch». Una copia en memoria no depende del selector ni del archivo original. */
  window.svPin = function (f) {
    if (!f || !window.FileReader) return Promise.resolve(f);
    return new Promise(function (res, rej) {
      var r = new FileReader();
      r.onload = function () { try { res(new File([r.result], f.name || 'archivo', { type: f.type })); } catch (e) { res(new Blob([r.result], { type: f.type })); } };
      r.onerror = function () { rej(r.error || new Error('No se pudo leer el archivo')); };
      r.readAsArrayBuffer(f);
    });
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
  /* Internet lento (2G/3G, menos de 1,5 Mbps o «ahorro de datos»): se sube a 480p y no se adelantan vídeos */
  window.svSlow = function () {
    var k = n.connection || {};
    return k.saveData === true || /(2g|3g)$/.test(k.effectiveType || '') || (k.downlink > 0 && k.downlink < 1.5);
  };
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
