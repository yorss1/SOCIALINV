/* Color de la foto de perfil POR DEFECTO (la silueta) en el tema Interactivo.
   Cada persona tiene siempre el mismo color (se calcula a partir de su @usuario), en todas las pantallas.
   Solo pone la variable CSS --av-bg en las imágenes que muestran user-default.png: las fotos subidas por la gente no se tocan.
   En el tema Sólido el color se ignora (avatars.css lo pasa a blanco y negro según el modo claro/oscuro).
   Va en el head: un observador pinta las imágenes nuevas sin que ningún módulo tenga que acordarse. */
(function () {
  'use strict';
  var SEL = 'img[src$="user-default.png"]';
  var PAL = ['#7c8cff', '#ff7d8a', '#2fc59b', '#ffa04d', '#b27cff', '#3fb0ff', '#ff86c4', '#74c043', '#e9a21a', '#ef6c4d'];
  var NEUTRAL = '#8d95a8';
  function colorOf(name) {
    name = String(name || '').replace(/^@/, '').trim().toLowerCase(); if (!name) return NEUTRAL;
    for (var i = 0, h = 5381; i < name.length; i++) h = ((h << 5) + h + name.charCodeAt(i)) | 0;
    return PAL[Math.abs(h) % PAL.length];
  }
  function me() { try { return myUsername; } catch (e) { return ''; } }
  var OWN = { cbcxFoto: 1, dvMe: 1, msgMe: 1, pfEditorAvatarImg: 1 };
  function nameOf(img) {
    if (OWN[img.id]) return me();
    if (img.id === 'pfUserImg') { var h = document.getElementById('pfUsername'); return h ? h.textContent : ''; }
    var d = img.getAttribute('data-username') || ''; if (d) return d;
    var el = img.closest('[data-username],[data-user],[data-u]');
    if (el) return el.getAttribute('data-username') || el.getAttribute('data-user') || el.getAttribute('data-u') || '';
    /* Sin atributo: se busca un nombre junto a la foto (hasta 4 niveles arriba) */
    for (var p = img.parentElement, n = 0; p && n < 4; p = p.parentElement, n++) {
      var t = p.querySelector('[class*="name"],[class*="user"],[class*="title"],b,strong');
      if (t && !t.contains(img)) { var x = (t.textContent || '').trim(); if (x && x.length <= 32) return x; }
    }
    return img.getAttribute('alt') || '';
  }
  function paint(img) { var c = colorOf(nameOf(img)); if (img.style.getPropertyValue('--av-bg') !== c) img.style.setProperty('--av-bg', c); }
  var queue = new Set(), raf = 0;
  function flush() {
    raf = 0; queue.forEach(function (n) {
      if (n.nodeType !== 1) return;
      if (n.matches(SEL)) paint(n);
      n.querySelectorAll && n.querySelectorAll(SEL).forEach(paint);
    }); queue.clear();
  }
  function add(n) { queue.add(n); if (!raf) raf = requestAnimationFrame(flush); }
  function start() {
    add(document.documentElement);
    new MutationObserver(function (ms) {
      ms.forEach(function (m) { if (m.type === 'attributes') add(m.target); else m.addedNodes.forEach(add); });
    }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  window.SvDefaultAvatar = { colorOf: colorOf };
})();
