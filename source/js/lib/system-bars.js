/* BARRAS DEL SISTEMA: que la barra de estado y la de navegación tengan SIEMPRE el color de la pantalla que se ve.
   · Mide el color de fondo de la pantalla visible (la capa a pantalla completa más alta bajo el centro de la pantalla: inicio,
     perfil, chat, compositor, Reels negro, Historias negras…) y lo usa para <meta name="theme-color"> (el color que Chrome da a la
     barra de estado y, en muchos Android, a la de navegación) y para --sv-bar (franjas de system-bars.css).
   · Antes el theme-color era blanco/negro puro mientras el fondo real era #f7f7f7 / #0f0f0f: esa diferencia era la «línea».
   · Corre cada 600 ms (barato: una consulta de elementos y unas lecturas de estilo) y al cambiar de pantalla, de tema o al volver a
     la app. Los demás módulos que intenten cambiar el theme-color no lo desajustan: 17-neutral.js consulta SvBars.color(). */
(function () {
  'use strict';
  var root = document.documentElement, meta = null, last = '', setAttr = Element.prototype.setAttribute;
  function hex(c) {
    var m = /rgba?\(([^)]+)\)/.exec(c || ''); if (!m) return null;
    var p = m[1].split(/[ ,\/]+/).filter(Boolean).map(parseFloat);
    if (p.length > 3 && p[3] < .95) return null;
    return '#' + [0, 1, 2].map(function (i) { return ('0' + Math.round(p[i]).toString(16)).slice(-2); }).join('');
  }
  function surface() {
    var w = window.innerWidth, h = window.innerHeight, els = [];
    try { els = document.elementsFromPoint(w / 2, h / 2); } catch (e) { /* sin soporte */ }
    for (var i = 0; i < els.length; i++) {
      var el = els[i]; if (el === root) break;
      var c = hex(getComputedStyle(el).backgroundColor); if (!c) continue;
      var r = el.getBoundingClientRect();
      // Perfil: la portada llega hasta arriba; la barra toma el color de su franja superior (data-sv-bar)
      if (r.width >= w * .95 && r.height >= h * .9) return { el: el, color: (el.dataset && el.dataset.svBar) || c };
    }
    return { el: document.body, color: hex(getComputedStyle(document.body).backgroundColor) || hex(getComputedStyle(root).backgroundColor) || '#ffffff' };
  }
  function apply() {
    if (!document.body) return;
    var s = surface();
    if (s.color !== last) {
      last = s.color; root.style.setProperty('--sv-bar', s.color);
      meta = meta || document.getElementById('metaThemeColor') || document.querySelector('meta[name="theme-color"]');
      if (meta) setAttr.call(meta, 'content', s.color);          // setAttribute original: no pasa por el filtro de 17-neutral.js
    }
    root.classList.toggle('sv-bar-scrim', s.el === document.body);
  }
  var t = 0; function soon() { clearTimeout(t); t = setTimeout(apply, 40); }
  function start() {
    apply(); setInterval(apply, 600);
    ['click', 'transitionend', 'popstate', 'hashchange', 'pageshow', 'resize', 'orientationchange'].forEach(function (e) { window.addEventListener(e, soon, true); });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) { last = ''; soon(); } });
    new MutationObserver(soon).observe(root, { attributes: true, attributeFilter: ['data-sv-type', 'data-sv-mode', 'class'] });
  }
  window.SvBars = { color: function () { return last || '#ffffff'; }, refresh: function () { last = ''; apply(); } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
