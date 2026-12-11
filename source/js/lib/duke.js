/* DUKE — el gato negro de SOCIALINV. Ilustración vectorial en estilo «trazo grueso + colores planos» (sin degradados,
   sin imágenes, sin red, < 8 KB): contorno negro redondeado de grosor uniforme, rellenos lisos y rasgos mínimos.
   Una sola cabeza (orejas, ojos, hocico, bigotes) y 6 poses sacadas de las fotos de Duke:
     loaf     sentado en «pan» · «aún no hay nada» (pulsos, feed, listas)
     sleep    dormido y enroscado · «sin actividad / sin mensajes»
     box      asomado en su caja de cartón · «sube una imagen o vídeo»
     peek     asomando los ojos por el borde · «sin resultados»
     curious  con la cabeza ladeada y un «?» · «sé el primero en comentar»
     face     solo la cara
   Uso:  SvDuke.art('loaf', 160)                              → <svg> en línea
         SvDuke.empty({pose, title, sub, cta, act, arg})      → bloque completo de estado vacío (arte + texto + botón)
   El color del disco de fondo sale de --duke-disc (duke.css): pastel en el tema Interactivo y blanco/negro puro en el
   tema Sólido (claro/oscuro). El gato es siempre el mismo: negro, ojos amarillo-verdosos y collar rojo.
   Seguro para la CSP: solo genera marcado SVG; el texto que recibe se escapa. */
(function () {
  'use strict';
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  /* Paleta plana */
  var K = '#0b0b0d', F = '#2a2a30', F2 = '#3c3c44', PK = '#f2a6b1', YE = '#e8ee4b', RD = '#e5372f', GD = '#f6c744', LT = '#ececf2';
  var OUT = 'stroke="' + K + '" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"';
  var OUT5 = 'stroke="' + K + '" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"';

  /* ---------- Cabeza ---------- */
  function ear() {
    return '<path d="M61 103L55 42 106 72z" fill="' + F + '" ' + OUT + '/><path d="M68 91L65 56 93 73z" fill="' + PK + '"/>';
  }
  function eye(o, side) {
    var x = side < 0 ? 91 : 149;
    if (o.eyes === 'closed') return '<path d="M' + (x - 17) + ' 122q17 14 34 0" fill="none" stroke="' + LT + '" stroke-width="5" stroke-linecap="round"/>';
    var wide = o.eyes === 'wide', r = wide ? 16 : 13.5;
    return '<circle cx="' + x + '" cy="120" r="' + r + '" fill="' + YE + '" ' + OUT5 + '/>' +
      '<ellipse cx="' + x + '" cy="120" rx="' + (wide ? 6 : 3.6) + '" ry="' + (wide ? 11 : 9.5) + '" fill="' + K + '"/>' +
      '<circle cx="' + (x + 5) + '" cy="114" r="3.4" fill="#fff"/>';
  }
  function head(o) {
    o = o || {};
    var tr = 'translate(' + (o.cx || 120) + ' ' + (o.cy || 112) + ') rotate(' + (o.tilt || 0) + ') scale(' + (o.s || 1) + ') translate(-120 -112)';
    var wh = '<path d="M72 150h-9M73 158l-8 4" fill="none" stroke="' + LT + '" stroke-width="3.5" stroke-linecap="round"/>';
    return '<g transform="' + tr + '">' +
      ear() + '<g transform="translate(240 0) scale(-1 1)">' + ear() + '</g>' +
      '<path d="M55 118c0-37 29-57 65-57s65 20 65 57-27 63-65 63-65-26-65-63z" fill="' + F + '" ' + OUT + '/>' +
      '<path d="M72 92q9-15 27-19" fill="none" stroke="' + F2 + '" stroke-width="5" stroke-linecap="round"/>' +
      eye(o, -1) + eye(o, 1) +
      '<path d="M113 138h14l-7 9z" fill="' + PK + '" stroke="' + K + '" stroke-width="3.5" stroke-linejoin="round"/>' +
      '<path d="M120 147v5M120 152q-8 7-16 1M120 152q8 7 16 1" fill="none" stroke="' + LT + '" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>' +
      wh + '<g transform="translate(240 0) scale(-1 1)">' + wh + '</g>' +
      '</g>';
  }
  function collar(cx, cy, w) {
    var h = w * .15;
    return '<path d="M' + (cx - w / 2) + ' ' + cy + 'Q' + cx + ' ' + (cy + h * 2.6) + ' ' + (cx + w / 2) + ' ' + cy + 'l-2 ' + h * 1.1 + 'Q' + cx + ' ' + (cy + h * 3.8) + ' ' + (cx - w / 2 + 2) + ' ' + (cy + h * 1.1) + 'z" fill="' + RD + '" stroke="' + K + '" stroke-width="5" stroke-linejoin="round"/>' +
      '<circle cx="' + cx + '" cy="' + (cy + h * 3.5) + '" r="' + (w * .085) + '" fill="' + GD + '" stroke="' + K + '" stroke-width="4"/>';
  }
  var shadow = '<ellipse cx="120" cy="217" rx="76" ry="8" fill="#000" opacity=".13"/>';
  var disc = '<circle cx="120" cy="120" r="112" style="fill:var(--duke-disc,#e8e8ee)"/>';
  var spark = function (x, y, s) { return '<path transform="translate(' + x + ' ' + y + ') scale(' + s + ')" d="M0-10C1.5-3 3-1.5 10 0 3 1.5 1.5 3 0 10-1.5 3-3 1.5-10 0-3-1.5-1.5-3 0-10z" style="fill:var(--duke-spark,#fff)"/>'; };
  var tail = '<path d="M182 203c32 2 42-31 22-49" fill="none" stroke="' + K + '" stroke-width="22" stroke-linecap="round"/><path d="M182 203c32 2 42-31 22-49" fill="none" stroke="' + F + '" stroke-width="8.5" stroke-linecap="round"/>';
  var loafBody = '<path d="M46 207C34 168 66 140 120 140s86 28 74 67c-2 10-24 14-74 14s-72-4-74-14z" fill="' + F + '" ' + OUT + '/>';
  var paw = function (x, y, r) { return '<ellipse cx="' + x + '" cy="' + y + '" rx="' + (r || 16) + '" ry="' + ((r || 16) * .62) + '" fill="' + F2 + '" ' + OUT5 + '/><path d="M' + (x - 5) + ' ' + (y - 2) + 'v6M' + (x + 5) + ' ' + (y - 2) + 'v6" stroke="' + K + '" stroke-width="3" stroke-linecap="round"/>'; };

  /* ---------- Poses ---------- */
  var POSES = {
    loaf: function () {
      return shadow + tail + loafBody + paw(98, 208) + paw(142, 208) + collar(120, 158, 74) + head({ eyes: 'open', s: .8, cx: 120, cy: 100 });
    },
    sleep: function () {
      return shadow +
        '<ellipse cx="124" cy="172" rx="88" ry="46" fill="' + F + '" ' + OUT + '/>' +
        '<path d="M40 190c28 26 112 28 152 0" fill="none" stroke="' + K + '" stroke-width="22" stroke-linecap="round"/><path d="M40 190c28 26 112 28 152 0" fill="none" stroke="' + F + '" stroke-width="8.5" stroke-linecap="round"/>' +
        paw(134, 197, 17) + collar(88, 178, 52) + head({ eyes: 'closed', s: .62, cx: 88, cy: 150, tilt: -10 }) +
        '<g fill="none" style="stroke:var(--duke-z,' + K + ')" stroke-linecap="round" stroke-linejoin="round"><path d="M158 74h16l-16 18h16" stroke-width="5.5"/><path d="M184 48h11l-11 12.5h11" stroke-width="4.5"/><path d="M203 30h7l-7 8h7" stroke-width="3.5"/></g>';
    },
    box: function () {
      return shadow +
        '<path d="M58 134l-24-28h32l8 24zM182 134l24-28h-32l-8 24z" fill="#cfa468" ' + OUT5 + '/>' +
        '<rect x="62" y="116" width="116" height="40" fill="#cfa468" ' + OUT5 + '/>' +
        head({ eyes: 'wide', s: .72, cx: 120, cy: 112 }) + paw(92, 150, 15) + paw(148, 150, 15) +
        '<path d="M50 144h140l-8 72H58z" fill="#e2b87c" ' + OUT + '/>' +
        '<rect x="106" y="144" width="28" height="30" fill="#f4e0b4" stroke="' + K + '" stroke-width="4" stroke-linejoin="round"/>' +
        '<path d="M68 190q10-16 20-2t20-2 20 4 22-8" fill="none" stroke="' + RD + '" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>';
    },
    peek: function () {
      return head({ eyes: 'wide', s: 1.02, cx: 120, cy: 112, tilt: 5 }) +
        '<rect x="24" y="172" width="192" height="50" rx="22" fill="#fff" ' + OUT + '/>' + paw(84, 174, 19) + paw(156, 174, 19);
    },
    curious: function () {
      return shadow + tail + loafBody + paw(98, 208) + paw(142, 208) + collar(118, 158, 74) + head({ eyes: 'wide', s: .8, cx: 118, cy: 100, tilt: 11 }) +
        '<path d="M178 62a19 19 0 1 1 28 16l2 14-14-9a19 19 0 0 1-16-21z" fill="#fff" ' + OUT5 + '/>' +
        '<path d="M190 58c0-9 15-9 15 0 0 6-7 6-7 12" fill="none" stroke="' + K + '" stroke-width="4.2" stroke-linecap="round"/><circle cx="198" cy="76" r="2.6" fill="' + K + '"/>';
    },
    face: function () {
      return '<rect width="240" height="240" style="fill:var(--duke-disc,#e8e8ee)"/>' + collar(120, 168, 96) + head({ eyes: 'open', s: 1.14, cx: 120, cy: 112 });
    }
  };
  var SPARKS = { loaf: spark(46, 58, 1.1) + spark(198, 100, .7), sleep: spark(48, 72, .8), box: spark(40, 64, 1) + spark(200, 84, .8), peek: spark(40, 62, 1) + spark(202, 70, .8), curious: spark(46, 70, .9) };

  function art(pose, px, label) {
    var p = POSES[pose] ? pose : 'loaf';
    return '<svg class="duke-art duke-' + p + '" viewBox="0 0 240 240" width="' + (px || 160) + '" height="' + (px || 160) + '" role="img" aria-label="' + esc(label || 'Duke, el gato de SOCIALINV') + '" xmlns="http://www.w3.org/2000/svg">' +
      (p === 'face' ? '' : disc + (SPARKS[p] || '')) + POSES[p]() + '</svg>';
  }

  /* Bloque completo de estado vacío: arte + título + frase + botón opcional (data-act/data-arg, sin onclick por la CSP) */
  function empty(o) {
    o = o || {};
    var cta = o.cta ? '<button type="button" class="duke-cta"' + (o.act ? ' data-act="' + esc(o.act) + '"' : '') + (o.arg ? ' data-arg="' + esc(o.arg) + '"' : '') + '>' + esc(o.cta) + '</button>' : '';
    return '<div class="duke-empty' + (o.compact ? ' compact' : '') + '">' + art(o.pose || 'loaf', o.size || (o.compact ? 104 : 148)) +
      '<p class="duke-title">' + esc(o.title || '') + '</p>' + (o.sub ? '<p class="duke-sub">' + esc(o.sub) + '</p>' : '') + cta + '</div>';
  }

  window.SvDuke = { art: art, empty: empty, poses: Object.keys(POSES) };
})();
