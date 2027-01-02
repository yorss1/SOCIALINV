/* Texto con marcador (v1.26). Las marcas van aparte del texto, en posts.style = { h: tono | 'g', m: [[inicio, fin, color]] }.
   Todo se escapa aquí y solo se aceptan colores de la lista: nada de lo que llega del servidor entra como HTML. */
(function () {
  'use strict';
  const MK = ['y', 'g', 'p', 'b'];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function marks(style, len) {
    const out = []; let last = 0;
    const list = style && Array.isArray(style.m) ? style.m.slice(0, 40) : [];
    list.filter((m) => Array.isArray(m) && MK.indexOf(m[2]) > -1).sort((a, b) => a[0] - b[0]).forEach((m) => {
      const s = Math.max(last, Math.floor(+m[0]) || 0), e = Math.min(len, Math.floor(+m[1]) || 0);
      if (e > s) { out.push([s, e, m[2]]); last = e; }
    });
    return out;
  }
  function html(text, style) {
    const t = String(text || ''); let out = '', at = 0;
    marks(style, t.length).forEach(([s, e, c]) => { out += esc(t.slice(at, s)) + '<mark class="mk mk-' + c + '">' + esc(t.slice(s, e)) + '</mark>'; at = e; });
    return out + esc(t.slice(at));
  }
  /* Del cuadro de escritura a { text, m }: el texto plano y las posiciones marcadas */
  function read(root) {
    let text = ''; const m = [];
    const walk = (node) => {
      node.childNodes.forEach((n) => {
        if (n.nodeType === 3) { text += n.nodeValue.replace(/\u00a0/g, ' '); return; }
        if (n.nodeType !== 1) return;
        if (n.tagName === 'BR') { text += '\n'; return; }
        if (/^(DIV|P)$/.test(n.tagName) && text && !text.endsWith('\n')) text += '\n';
        const color = n.tagName === 'MARK' ? n.dataset.mk : null, start = text.length;
        walk(n);
        if (color && text.length > start) m.push([start, text.length, color]);
      });
    };
    walk(root);
    const lead = text.length - text.replace(/^\s+/, '').length, clean = text.trim();
    return { text: clean, m: marks({ m: m.map(([s, e, c]) => [s - lead, e - lead, c]) }, clean.length) };
  }
  const hue = (style) => (style && (style.h === 'g' || (Number.isInteger(style.h) && style.h >= 0 && style.h < 360)) ? style.h : null);
  window.SvRich = { html, read, marks, hue, MK };
})();
