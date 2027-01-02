/* =====================================================
   70 — v1.26: color de fondo y marcador al escribir, responder, y compartir un pulso como tarjeta de imagen
   ===================================================== */
(function () {
  'use strict';
  const B = window.SvBackend, R = window.SvRich;
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const toast = (t) => { if (typeof showAppToast === 'function') showAppToast(escapeHtml(String(t))); };
  const MARKS = { y: '#ffe45c', g: '#9df0a0', p: '#ffb3d1', b: '#a8dcff' };
  const HUES = [null, 350, 25, 45, 140, 190, 215, 270, 320, 'g'];

  /* ---------- 1) Opciones al escribir ---------- */
  const box = $('composerCaptionDiv'), holder = box && box.closest('.composer-caption');
  let hue = null;
  const tools = el('div', 'cx-tools'), colors = el('div', 'cx-row'), marker = el('div', 'cx-row');
  colors.appendChild(el('span', '', 'Fondo'));
  HUES.forEach((h) => {
    const b = el('button', 'cx-dot' + (h === null ? ' on' : ''), h === null ? 'A' : ''); b.type = 'button';
    b.setAttribute('aria-label', h === null ? 'Color automático' : h === 'g' ? 'Gris' : 'Color ' + h);
    b.style.background = h === null ? '#fff' : h === 'g' ? '#d4d4d8' : 'hsl(' + h + ',88%,80%)';
    b.onclick = () => { setHue(h); colors.querySelectorAll('.cx-dot').forEach((x) => x.classList.toggle('on', x === b)); };
    colors.appendChild(b);
  });
  marker.appendChild(el('span', '', 'Marcador'));
  Object.keys(MARKS).concat('').forEach((c) => {
    const b = el('button', 'cx-dot', c ? '' : '✕'); b.type = 'button'; b.setAttribute('aria-label', c ? 'Marcar texto' : 'Quitar marca');
    b.style.background = c ? MARKS[c] : '#fff';
    b.addEventListener('pointerdown', (e) => e.preventDefault());   // no se pierde lo seleccionado
    b.onclick = () => mark(c);
    marker.appendChild(b);
  });
  tools.append(colors, marker, el('div', 'cx-row cx-hint', 'Selecciona palabras y toca un color para marcarlas.'));
  if (holder) holder.insertAdjacentElement('afterend', tools);

  function setHue(h) {
    hue = h;
    const tint = h !== null && !compFiles.length;
    box.classList.toggle('cx-tinted', tint);
    box.style.setProperty('--cx-h', h === 'g' ? 0 : h || 0); box.style.setProperty('--cx-s', h === 'g' ? '0%' : '88%');
  }
  function mark(color) {
    const sel = window.getSelection();
    if (!sel.rangeCount || !box.contains(sel.anchorNode) || !box.contains(sel.focusNode)) return toast('Primero selecciona palabras de tu texto');
    const range = sel.getRangeAt(0);
    const parentMark = (n) => { for (; n && n !== box; n = n.parentNode) if (n.tagName === 'MARK') return n; return null; };
    const unwrap = (m) => m.replaceWith(...m.childNodes);
    const inside = parentMark(range.commonAncestorContainer);
    if (range.collapsed) { if (!color && inside) unwrap(inside); else toast('Primero selecciona palabras de tu texto'); return; }
    if (inside) { unwrap(inside); if (!color) return; }
    const r = sel.rangeCount ? sel.getRangeAt(0) : range, frag = r.extractContents();
    frag.querySelectorAll('mark').forEach(unwrap);
    let node = frag;
    if (color) { node = el('mark', 'mk mk-' + color); node.dataset.mk = color; node.appendChild(frag); }
    r.insertNode(node); sel.removeAllRanges();
    box.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function reset() { hue = null; if (box) { box.classList.remove('cx-tinted'); colors.querySelectorAll('.cx-dot').forEach((x, i) => x.classList.toggle('on', i === 0)); } }
  const refresh = () => {
    const post = compType === 'post';
    tools.hidden = !post; colors.hidden = !!compFiles.length;   // el color solo aplica a pulsos de solo texto
    setHue(hue);
    const fmt = document.querySelector('#composerFormatBar .composer-format-bar'); if (fmt) fmt.hidden = true;   // negrita y cursiva no se guardaban en el servidor
  };
  const _render = window.renderComposer;
  window.renderComposer = function () { const r = _render.apply(this, arguments); refresh(); return r; };
  const _open = window.openComposer;
  window.openComposer = function (type) { reset(); const r = _open.apply(this, arguments); refresh(); if (box) box.dataset.placeholder = 'Escribe una descripción...'; return r; };
  window.svCompose = {
    style(m) { if (compType !== 'post') return null; const s = {}; if (hue !== null && !compFiles.length) s.h = hue; if (m && m.length) s.m = m; return Object.keys(s).length ? s : null; },
    reply(target) {
      openComposer('post');
      window.svReplyTo = target;
      $('composerTitle').textContent = 'Responder a @' + target.username;
      box.dataset.placeholder = 'Escribe tu respuesta...';
    }
  };

  /* ---------- 2) Tarjeta para historias ---------- */
  const W = 1080, H = 1920, FONT = 'system-ui, sans-serif';
  const load = (url) => new Promise((res) => {
    if (!url) return res(null);
    const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => res(null);
    i.src = url + (/^https:/.test(url) ? (url.includes('?') ? '&' : '?') + 'tarjeta=1' : '');   // copia aparte: la ya guardada sin CORS no sirve para el lienzo
  });
  function round(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function cover(c, img, x, y, w, h, r) {
    const k = Math.max(w / img.width, h / img.height), dw = img.width * k, dh = img.height * k;
    c.save(); round(c, x, y, w, h, r); c.clip(); c.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh); c.restore();
  }
  /* Parte el texto en líneas conservando dónde empieza cada palabra, para pintar el marcador */
  function lines(c, text, width, max) {
    const out = []; let line = [], w = 0, cut = false;
    const re = /\n|[^\s]+|[^\S\n]+/g; let m;
    while ((m = re.exec(text))) {
      let word = m[0];
      if (word === '\n') { out.push(line); line = []; w = 0; }
      else {
        let at = m.index;
        while (word) {
          let part = word; while (part.length > 1 && c.measureText(part).width > width) part = part.slice(0, -1);
          const pw = c.measureText(part).width;
          if (w + pw > width && line.length) { out.push(line); line = []; w = 0; if (/^\s+$/.test(part)) { at += part.length; word = word.slice(part.length); continue; } }
          line.push({ t: part, at, w: pw }); w += pw; at += part.length; word = word.slice(part.length);
        }
      }
      if (out.length >= max) { cut = true; break; }
    }
    if (!cut && line.length) out.push(line);
    if (out.length > max) { out.length = max; cut = true; }
    if (cut && out.length) { const l = out[out.length - 1]; l.push({ t: '…', at: -1, w: c.measureText('…').width }); }
    return out;
  }
  function write(c, rows, marks, x, y, lh, size, ink) {
    rows.forEach((row, i) => {
      let cx = x; const yy = y + i * lh;
      row.forEach((p) => {
        marks.forEach(([s, e, col]) => {
          if (p.at < 0 || e <= p.at || s >= p.at + p.t.length) return;
          const a = Math.max(0, s - p.at), b = Math.min(p.t.length, e - p.at);
          c.fillStyle = MARKS[col]; c.fillRect(cx + c.measureText(p.t.slice(0, a)).width, yy - size * .86, c.measureText(p.t.slice(a, b)).width, size * 1.15);
        });
        const marked = marks.some(([s, e]) => p.at >= 0 && e > p.at && s < p.at + p.t.length);
        c.fillStyle = marked ? '#111' : ink; c.fillText(p.t, cx, yy); cx += p.w;
      });
    });
  }
  async function draw(post) {
    const a = post.author || {}, media = (post.media || []).find((x) => x.type !== 'video');
    const [avatar, photo] = await Promise.all([load(a.avatar_url), load(media && media.url)]);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d');
    const h = R.hue(post.style), name = a.username || '';
    const tone = h === 'g' ? 0 : h !== null ? h : [350, 12, 30, 165, 190, 212, 245, 275, 318][[...name].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) % 9973, 0) % 9];
    const sat = h === 'g' ? 0 : 55;
    c.fillStyle = 'hsl(' + tone + ',' + sat + '%,28%)'; c.fillRect(0, 0, W, H);
    c.textBaseline = 'alphabetic';
    const text = post.caption || '', marks = R.marks(post.style, text.length);
    const X = 90, CW = W - 180, pad = 48, inner = CW - pad * 2;
    const size = photo ? 40 : text.length > 220 ? 46 : 60, lh = size * 1.4;
    c.font = (photo ? '500 ' : '700 ') + size + 'px ' + FONT;
    const rows = lines(c, text, photo ? inner : inner - 40, photo ? 3 : 14);
    const textH = rows.length * lh, photoH = photo ? inner : 0;
    const blockH = photo ? photoH + (rows.length ? textH + 30 : 0) : Math.max(360, textH + 100);
    const cardH = pad + 110 + 30 + blockH + pad, top = Math.max(150, (H - cardH) / 2 - 60);
    c.fillStyle = '#fff'; round(c, X, top, CW, cardH, 60); c.fill();
    const ax = X + pad, ay = top + pad;
    if (avatar) cover(c, avatar, ax, ay, 100, 100, 50);
    else { c.fillStyle = 'hsl(' + tone + ',' + sat + '%,75%)'; round(c, ax, ay, 100, 100, 50); c.fill(); }
    c.fillStyle = '#111'; c.font = '800 44px ' + FONT; c.fillText('@' + name, ax + 128, ay + 48);
    c.fillStyle = '#666'; c.font = '500 30px ' + FONT; c.fillText(post.location || 'en SocialInv', ax + 128, ay + 90, inner - 128);
    let y = ay + 140;
    c.font = (photo ? '500 ' : '700 ') + size + 'px ' + FONT;
    if (photo) { cover(c, photo, ax, y, inner, photoH, 40); write(c, rows, marks, ax, y + photoH + 30 + size, lh, size, '#111'); }
    else { c.fillStyle = 'hsl(' + tone + ',' + (h === 'g' ? 0 : 88) + '%,92%)'; round(c, ax, y, inner, blockH, 44); c.fill(); write(c, rows, marks, ax + 20, y + (blockH - textH) / 2 + size, lh, size, '#17171c'); }
    c.textAlign = 'center'; c.fillStyle = '#fff';
    c.font = '900 72px ' + FONT; c.fillText('SOCIALINV', W / 2, H - 210);
    c.font = '500 36px ' + FONT; c.fillText('Sigue la conversación: toca el enlace', W / 2, H - 150);
    c.textAlign = 'left';
    return cv.toDataURL('image/png');
  }
  window.svCard = { draw };

  let page = null;
  function close() { if (page) page.remove(); page = null; }
  function send(data, link) {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(link).catch(() => {});
    const app = window.AndroidApp;
    if (app && app.shareImage) { app.shareImage(data.split(',')[1], link); return; }
    fetch(data).then((r) => r.blob()).then((blob) => {
      const file = new File([blob], 'socialinv.png', { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) return navigator.share({ files: [file] });
      const a = el('a'); a.href = data; a.download = 'socialinv.png'; document.body.appendChild(a); a.click(); a.remove();
    }).catch((e) => { if (e && e.name !== 'AbortError') toast('No se pudo compartir la imagen'); });
  }
  async function preview(ctx) {
    if (!B || !B.enabled) return toast('Inicia sesión para crear la tarjeta');
    toast('Creando tu tarjeta…');
    try {
      const post = await B.anyPost(ctx.id); if (!post) return toast('Espera a que termine de publicarse');
      const data = await draw(post), link = svShareLink('post', ctx.id);
      close(); page = el('div', 'tj-page'); const card = el('div', 'tj-box'), img = el('img'); img.src = data; img.alt = 'Vista previa de la tarjeta';
      const go = el('button', 'tj-go', 'Compartir imagen'); go.type = 'button'; go.onclick = () => send(data, link);
      const no = el('button', 'tj-no', 'Cerrar'); no.type = 'button'; no.onclick = () => closeTopNavView();
      card.append(img, el('p', '', 'Se copia el enlace. En tu historia de Instagram toca el icono de stickers, elige «Enlace» y pégalo: sin ese paso la imagen no se puede tocar.'), go, no);
      page.appendChild(card); document.body.appendChild(page); pushNavView(close);
    } catch (e) { toast('No se pudo crear la tarjeta: ' + e.message); }
  }
  const sheet = $('shareSheet'), copyRow = $('shareCopyLinkBtn');
  if (sheet && copyRow) {
    const btn = el('button', 'tj-open', 'Compartir como tarjeta (historias de Instagram)'); btn.type = 'button';
    copyRow.insertAdjacentElement('afterend', btn);
    btn.onclick = () => { const ctx = activeShareContext; if (!ctx || !ctx.id) return; closeTopNavView(); setTimeout(() => preview(ctx), 80); };
    new MutationObserver(() => { btn.hidden = !(activeShareContext && (activeShareContext.kind === 'post' || activeShareContext.kind === 'reel')); }).observe(sheet, { attributes: true, attributeFilter: ['class'] });
  }
})();
