/* DUKE — el gato negro de SOCIALINV. Sistema de ilustración vectorial (sin imágenes, sin red, pesa < 10 KB).
   Una sola cabeza dibujada con piezas (orejas, ojos, hocico, bigotes, collar) y 6 poses que salen de las fotos de Duke:
     loaf     sentado en «pan» · «aún no hay nada» (pulsos, feed, listas)
     sleep    dormido y enroscado · «sin actividad / sin mensajes»
     box      asomado en su caja de cartón · «sube una imagen o vídeo»
     peek     asomando sus ojazos por el borde · «sin resultados»
     curious  con la cabeza ladeada y un «?» · «sé el primero en comentar»
     face     solo la cara, con fondo · foto de perfil por defecto
   Uso:  SvDuke.art('loaf')                      → <svg> en línea
         SvDuke.empty({pose, title, sub, cta, act, arg})  → bloque completo de estado vacío (arte + texto + botón)
   El arte usa variables CSS (--duke-d1, --duke-d2 …, definidas en duke.css) para que el disco de fondo se vea bien en
   modo claro y oscuro; el gato es siempre negro con ojos amarillo-verdosos y collar rojo, como Duke.
   Seguro para la CSP: solo genera marcado SVG; el texto que recibe se escapa. */
(function () {
  'use strict';
  var n = 0;
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  /* ---------- Definiciones de color (ids únicos por instancia para que varias ilustraciones convivan) ---------- */
  function defs(u) {
    return '<defs>' +
      '<radialGradient id="dd' + u + '" cx=".5" cy=".42" r=".7"><stop offset="0" style="stop-color:var(--duke-d1,#f7f7fa)"/><stop offset="1" style="stop-color:var(--duke-d2,#e1e2ea)"/></radialGradient>' +
      '<linearGradient id="df' + u + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2d2d36"/><stop offset=".55" stop-color="#18181d"/><stop offset="1" stop-color="#0d0d10"/></linearGradient>' +
      '<linearGradient id="dm' + u + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#26262e"/><stop offset="1" stop-color="#121216"/></linearGradient>' +
      '<radialGradient id="ds' + u + '" cx=".5" cy=".3" r=".6"><stop offset="0" stop-color="#fff" stop-opacity=".2"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>' +
      '<radialGradient id="di' + u + '" cx=".5" cy=".42" r=".62"><stop offset="0" stop-color="#f4f58a"/><stop offset=".55" stop-color="#d3dc3c"/><stop offset="1" stop-color="#8c9c14"/></radialGradient>' +
      '<linearGradient id="de' + u + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8a5a66"/><stop offset="1" stop-color="#3f2c34"/></linearGradient>' +
      '<linearGradient id="dc' + u + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e2434a"/><stop offset="1" stop-color="#9b1d24"/></linearGradient>' +
      '<linearGradient id="dk' + u + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#dcb67f"/><stop offset="1" stop-color="#b98d55"/></linearGradient>' +
      '<linearGradient id="dl' + u + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b48a56"/><stop offset="1" stop-color="#946b3c"/></linearGradient>' +
      '</defs>';
  }
  var U = function (id, u) { return 'url(#' + id + u + ')'; };

  /* ---------- Cabeza ---------- */
  function ear(u) {
    return '<path d="M62 106C53 84 51 56 57 33c2-6 8-6 13-2l38 31z" fill="' + U('df', u) + '"/>' +
           '<path d="M67 92c-5-15-6-34-3-47l29 21z" fill="' + U('de', u) + '"/>';
  }
  function eye(o, u, side) {
    var x = side < 0 ? 90 : 150, rot = side < 0 ? -9 : 9, wide = o.eyes === 'wide';
    if (o.eyes === 'closed') {
      return '<path d="M' + (x - 19) + ' 119q19 15 38 0" fill="none" stroke="#7d7d8c" stroke-width="3.2" stroke-linecap="round"/>';
    }
    var rx = wide ? 21 : 19, ry = wide ? 18 : 15, px = wide ? 6.5 : 3.6, py = wide ? 14 : 12;
    return '<g transform="translate(' + x + ' 118) rotate(' + rot + ')">' +
      '<ellipse rx="' + (rx + 2.6) + '" ry="' + (ry + 2.6) + '" fill="#08080a"/>' +
      '<ellipse rx="' + rx + '" ry="' + ry + '" fill="' + U('di', u) + '"/>' +
      '<ellipse rx="' + px + '" ry="' + py + '" fill="#07070a"/>' +
      '<circle cx="' + (wide ? 7 : 6) + '" cy="-6" r="' + (wide ? 4.4 : 3.6) + '" fill="#fff" opacity=".95"/>' +
      '<circle cx="-7" cy="6" r="1.9" fill="#fff" opacity=".55"/>' +
      (o.eyes === 'open' ? '<clipPath id="dx' + u + side + '"><ellipse rx="' + rx + '" ry="' + ry + '"/></clipPath><ellipse cy="-' + (ry + 1) + '" rx="' + (rx + 5) + '" ry="9" fill="#0b0b0e" opacity=".5" clip-path="url(#dx' + u + side + ')"/>' : '') +
      '</g>';
  }
  function head(o, u) {
    o = o || {};
    var tr = 'translate(' + (o.cx || 120) + ' ' + (o.cy || 112) + ') rotate(' + (o.tilt || 0) + ') scale(' + (o.s || 1) + ') translate(-120 -112)';
    var wh = '<path d="M80 147Q52 141 28 146M80 153Q54 156 30 166M82 141Q56 129 36 127" fill="none" stroke="#a9a9b8" stroke-opacity=".9" stroke-width="1.6" stroke-linecap="round"/>';
    return '<g transform="' + tr + '">' +
      ear(u) + '<g transform="translate(240 0) scale(-1 1)">' + ear(u) + '</g>' +
      '<path d="M54 116C54 78 84 58 120 58s66 20 66 58c0 38-26 68-66 68s-66-30-66-68z" fill="' + U('df', u) + '"/>' +
      '<ellipse cx="120" cy="82" rx="42" ry="20" fill="' + U('ds', u) + '" opacity=".75"/>' +
      eye(o, u, -1) + eye(o, u, 1) +
      '<path d="M112 138q8-5 16 0-3 9-8 10-5-1-8-10z" fill="#4d343b"/><path d="M115 138q5-2.5 10 0" fill="none" stroke="#9a707c" stroke-width="1.6" stroke-linecap="round" opacity=".8"/>' +
      '<path d="M120 148v6M120 154q-8 8-17 2M120 154q8 8 17 2" fill="none" stroke="#5a5a68" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>' +
      wh + '<g transform="translate(240 0) scale(-1 1)">' + wh + '</g>' +
      '</g>';
  }
  function collar(cx, cy, w, u) {
    var h = w * .16;
    return '<path d="M' + (cx - w / 2) + ' ' + cy + 'Q' + cx + ' ' + (cy + h * 2.4) + ' ' + (cx + w / 2) + ' ' + cy + 'l-2 ' + h + 'Q' + cx + ' ' + (cy + h * 3.5) + ' ' + (cx - w / 2 + 2) + ' ' + (cy + h) + 'z" fill="' + U('dc', u) + '"/>' +
      '<circle cx="' + cx + '" cy="' + (cy + h * 3.1) + '" r="' + (w * .065) + '" fill="#f3c553" stroke="#c9962b" stroke-width="1.2"/>';
  }
  var shadow = '<ellipse cx="120" cy="216" rx="74" ry="8" fill="#000" opacity=".16"/>';
  var disc = function (u) { return '<circle cx="120" cy="120" r="112" fill="' + U('dd', u) + '"/><circle cx="120" cy="120" r="111" fill="none" style="stroke:var(--duke-ring,rgba(20,20,40,.08))" stroke-width="1.5"/>'; };
  var spark = function (x, y, s, o) { return '<path transform="translate(' + x + ' ' + y + ') scale(' + s + ')" d="M0-10C1.5-3 3-1.5 10 0 3 1.5 1.5 3 0 10-1.5 3-3 1.5-10 0-3-1.5-1.5-3 0-10z" style="fill:var(--duke-spark,#fff)" opacity="' + (o || .9) + '"/>'; };

  /* ---------- Poses ---------- */
  var POSES = {
    loaf: function (u) {
      return shadow +
        '<path d="M180 202c32 2 42-30 22-48" fill="none" stroke="' + U('dm', u) + '" stroke-width="15" stroke-linecap="round"/>' +
        '<path d="M46 207C34 168 66 140 120 140s86 28 74 67c-2 10-24 14-74 14s-72-4-74-14z" fill="' + U('df', u) + '"/>' +
        '<path d="M60 170c12-14 36-20 60-20" fill="none" stroke="#fff" stroke-opacity=".08" stroke-width="3" stroke-linecap="round"/>' +
        '<ellipse cx="98" cy="209" rx="17" ry="10" fill="' + U('dm', u) + '"/><ellipse cx="142" cy="209" rx="17" ry="10" fill="' + U('dm', u) + '"/>' +
        '<path d="M92 204v8M99 203v9M105 204v8M136 204v8M143 203v9M149 204v8" stroke="#08080a" stroke-opacity=".6" stroke-width="1.4" stroke-linecap="round"/>' +
        collar(120, 158, 74, u) + head({ eyes: 'open', s: .8, cx: 120, cy: 100 }, u);
    },
    sleep: function (u) {
      return shadow +
        '<ellipse cx="124" cy="172" rx="88" ry="46" fill="' + U('df', u) + '"/>' +
        '<path d="M60 160c20-24 70-34 112-16" fill="none" stroke="#fff" stroke-opacity=".09" stroke-width="3" stroke-linecap="round"/>' +
        '<path d="M40 190c28 26 112 28 152 0" fill="none" stroke="' + U('dm', u) + '" stroke-width="17" stroke-linecap="round"/>' +
        '<ellipse cx="132" cy="196" rx="18" ry="10" fill="' + U('dm', u) + '"/>' +
        collar(88, 178, 52, u) + head({ eyes: 'closed', s: .6, cx: 88, cy: 150, tilt: -10 }, u) +
        '<g fill="none" stroke-linecap="round" stroke-linejoin="round" style="stroke:var(--duke-z,#9a9ab0)"><path d="M158 74h16l-16 18h16" stroke-width="4.5"/><path d="M184 48h11l-11 12.5h11" stroke-width="3.4" opacity=".75"/><path d="M203 30h7l-7 8h7" stroke-width="2.6" opacity=".5"/></g>';
    },
    box: function (u) {
      return shadow +
        '<path d="M58 132l-22-26h30l8 22zM182 132l22-26h-30l-8 22z" fill="' + U('dl', u) + '"/>' +
        '<rect x="62" y="116" width="116" height="40" fill="' + U('dl', u) + '"/>' +
        head({ eyes: 'wide', s: .72, cx: 120, cy: 112 }, u) +
        '<ellipse cx="92" cy="150" rx="15" ry="9" fill="' + U('dm', u) + '"/><ellipse cx="148" cy="150" rx="15" ry="9" fill="' + U('dm', u) + '"/>' +
        '<path d="M50 144h140l-8 72H58z" fill="' + U('dk', u) + '"/>' +
        '<path d="M50 144h140l-2 11H52z" fill="#000" opacity=".1"/>' +
        '<rect x="106" y="144" width="28" height="30" fill="#e9d3a8" opacity=".9"/>' +
        '<path d="M70 182q10-16 20-2t20-2 20 4 18-8" fill="none" stroke="#c1272d" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" opacity=".85"/>' +
        '<path d="M66 202h108" stroke="#8a6232" stroke-width="2" stroke-linecap="round" opacity=".35"/>';
    },
    peek: function (u) {
      return head({ eyes: 'wide', s: 1.02, cx: 120, cy: 112, tilt: 5 }, u) +
        '<rect x="22" y="172" width="196" height="52" rx="22" style="fill:var(--duke-ledge,#c9cad6)"/>' +
        '<rect x="22" y="172" width="196" height="8" rx="4" fill="#fff" opacity=".35"/>' +
        '<ellipse cx="84" cy="174" rx="19" ry="11" fill="' + U('dm', u) + '"/><ellipse cx="156" cy="174" rx="19" ry="11" fill="' + U('dm', u) + '"/>' +
        '<path d="M76 170v8M84 169v9M92 170v8M148 170v8M156 169v9M164 170v8" stroke="#08080a" stroke-opacity=".6" stroke-width="1.4" stroke-linecap="round"/>';
    },
    curious: function (u) {
      return shadow +
        '<path d="M180 202c32 2 42-30 22-48" fill="none" stroke="' + U('dm', u) + '" stroke-width="15" stroke-linecap="round"/>' +
        '<path d="M46 207C34 168 66 140 120 140s86 28 74 67c-2 10-24 14-74 14s-72-4-74-14z" fill="' + U('df', u) + '"/>' +
        '<ellipse cx="98" cy="209" rx="17" ry="10" fill="' + U('dm', u) + '"/><ellipse cx="142" cy="209" rx="17" ry="10" fill="' + U('dm', u) + '"/>' +
        collar(118, 158, 74, u) + head({ eyes: 'wide', s: .8, cx: 118, cy: 100, tilt: 11 }, u) +
        '<circle cx="196" cy="62" r="19" style="fill:var(--duke-chip,#fff)"/><path d="M196 81l-6 6v-6z" style="fill:var(--duke-chip,#fff)"/>' +
        '<path d="M189 57c0-9 14-9 14 0 0 6-7 6-7 12" fill="none" stroke-width="3.6" stroke-linecap="round" style="stroke:var(--duke-q,#2a2a33)"/><circle cx="196" cy="74" r="2.3" style="fill:var(--duke-q,#2a2a33)"/>';
    },
    face: function (u) {
      return '<rect width="240" height="240" fill="' + U('dd', u) + '"/>' +
        '<g transform="translate(0 4)">' + collar(120, 170, 96, u) + head({ eyes: 'open', s: 1.16, cx: 120, cy: 114 }, u) + '</g>';
    }
  };
  var SPARKS = {
    loaf: spark(46, 58, 1.1) + spark(196, 96, .7, .7), sleep: spark(48, 70, .8, .7), box: spark(40, 64, 1) + spark(200, 84, .8, .8),
    peek: spark(40, 62, 1) + spark(202, 70, .8), curious: spark(46, 70, .9)
  };

  function art(pose, px, label) {
    var u = ++n, p = POSES[pose] || POSES.loaf, bare = pose === 'face';
    return '<svg class="duke-art duke-' + pose + '" viewBox="0 0 240 240" width="' + (px || 160) + '" height="' + (px || 160) + '" role="img" aria-label="' + esc(label || 'Duke, el gato de SOCIALINV') + '" xmlns="http://www.w3.org/2000/svg">' +
      defs(u) + (bare ? '' : disc(u) + (SPARKS[pose] || '')) + p(u) + '</svg>';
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
