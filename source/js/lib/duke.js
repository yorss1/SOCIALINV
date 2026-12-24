/* SOCIALINV · Duke en 3D (v1.14.0): arte renderizado en source/imgs/duke/, usado en todos los avisos.
   Se entrega dentro de un <svg> para conservar tamaños y animaciones; «-b» es el fotograma del parpadeo.
     SvDuke.art('loaf', 160) → arte      SvDuke.empty({pose, title, sub, cta, act, arg}) → estado vacío completo
   Poses: loaf, sleep, box, peek, curious, face. El texto que recibe se escapa. */
(function () {
  'use strict';
  var POSES = ['loaf', 'sleep', 'box', 'peek', 'curious', 'face'];
  var SRC = document.currentScript && document.currentScript.src ? new URL('../../imgs/duke/', document.currentScript.src).href : 'source/imgs/duke/';
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  function art(pose, px, label) {
    var p = POSES.indexOf(pose) >= 0 ? pose : 'loaf', s = px || 160;
    var img = function (cls, file) { return '<image class="' + cls + '" href="' + SRC + file + '.webp" width="240" height="240"/>'; };
    return '<svg class="duke-art duke-' + p + '" viewBox="0 0 240 240" width="' + s + '" height="' + s + '" role="img" aria-label="' + esc(label || 'Duke, el gato de SOCIALINV') + '" xmlns="http://www.w3.org/2000/svg">' +
      img('duke-open', p) + (p === 'sleep' ? '' : img('duke-blink', p + '-b')) + '</svg>';
  }

  /* Bloque completo de estado vacío: arte + título + frase + botón opcional (data-act/data-arg, sin onclick por la CSP) */
  function empty(o) {
    o = o || {};
    var cta = o.cta ? '<button type="button" class="duke-cta"' + (o.act ? ' data-act="' + esc(o.act) + '"' : '') + (o.arg ? ' data-arg="' + esc(o.arg) + '"' : '') + '>' + esc(o.cta) + '</button>' : '';
    return '<div class="duke-empty' + (o.compact ? ' compact' : '') + '">' + art(o.pose || 'loaf', o.size || (o.compact ? 104 : 148)) +
      '<p class="duke-title">' + esc(o.title || '') + '</p>' + (o.sub ? '<p class="duke-sub">' + esc(o.sub) + '</p>' : '') + cta + '</div>';
  }

  window.SvDuke = { art: art, empty: empty, poses: POSES.slice() };
})();
