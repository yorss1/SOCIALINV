/* SOCIALINV · 52 — Pantalla «Agregar historia» (v1.1.0). Las fotos elegidas se guardan solo en este dispositivo (IndexedDB). */
(function () {
  'use strict';
  const open0 = window.openComposer, close0 = window.closeComposer; if (typeof open0 !== 'function') return;
  let ov = null, grid = null;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const btn = (cls, label, fn, text) => { const b = el('button', cls, text); b.type = 'button'; b.setAttribute('aria-label', label); b.onclick = fn; return b; };
  const say = (t) => { if (window.showAppToast) window.showAppToast(t); };

  /* Almacén: list = 'recent' | 'draft' */
  const db = () => new Promise((ok, ko) => { const r = indexedDB.open('sv-historias', 1); r.onupgradeneeded = () => r.result.createObjectStore('f', { autoIncrement: true }); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
  const tx = async (mode, fn) => { const d = await db(); return new Promise((ok, ko) => { const t = d.transaction('f', mode), out = fn(t.objectStore('f')); t.oncomplete = () => { d.close(); ok(out && out.result); }; t.onerror = () => ko(t.error); }); };
  const all = async (list) => { const d = await db(); return new Promise((ok) => { const out = []; d.transaction('f').objectStore('f').openCursor(null, 'prev').onsuccess = (e) => { const c = e.target.result; if (!c) { d.close(); ok(out); return; } if (c.value.list === list) out.push({ key: c.key, file: c.value.file }); c.continue(); }; }); };
  const save = async (list, file) => { try { if (file.size > 25e6) return; await tx('readwrite', (s) => s.add({ list, file })); const old = (await all(list)).slice(18); if (old.length) await tx('readwrite', (s) => { old.forEach((o) => s.delete(o.key)); }); } catch (e) { /* sin espacio: no impide publicar */ } };

  function pickFiles(accept, o, done) {
    const i = el('input'); i.type = 'file'; i.accept = accept; if (o.multiple) i.multiple = true; if (o.capture) i.capture = 'environment';
    i.onchange = () => { const f = Array.from(i.files || []); if (f.length) done(f); }; i.click();
  }
  const shut = () => { if (ov) { ov.remove(); ov = null; } };
  function hide() { if (!ov) return false; shut(); if (window.silentlyCloseNavView) window.silentlyCloseNavView(shut); return true; }   // el botón «atrás» del teléfono también la cierra
  function toComposer(file, clip) {
    if (hide()) { setTimeout(() => toComposer(file, clip), 80); return; }
    open0('story');
    const input = document.getElementById('fileInput'), dt = new DataTransfer(); dt.items.add(file); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }));
    if (clip) { compClip = clip; if (window.svComposerMusic) window.svComposerMusic.sync(); }
  }
  const use = (files) => { save('recent', files[0]); toComposer(files[0]); };

  /* Lienzo 9:16 para collage y plantillas */
  const image = (f) => new Promise((ok, ko) => { const i = new Image(), u = URL.createObjectURL(f); i.onload = () => { URL.revokeObjectURL(u); ok(i); }; i.onerror = ko; i.src = u; });
  const cover = (g, i, x, y, w, h) => { const s = Math.max(w / i.width, h / i.height); g.drawImage(i, (i.width - w / s) / 2, (i.height - h / s) / 2, w / s, h / s, x, y, w, h); };
  async function render(files, draw) {
    try {
      const imgs = await Promise.all(files.map(image)), c = el('canvas'); c.width = 1080; c.height = 1920; draw(c.getContext('2d'), imgs);
      c.toBlob((b) => toComposer(new File([b], 'historia.jpg', { type: 'image/jpeg' })), 'image/jpeg', 0.9);
    } catch (e) { say('No se pudo abrir esa imagen'); }
  }
  const collage = () => pickFiles('image/*', { multiple: true }, (f) => {
    if (f.length < 2) { say('Elige de 2 a 6 fotos'); return; }
    render(f.slice(0, 6), (g, imgs) => {
      const n = imgs.length, cols = n < 4 ? 1 : 2, rows = Math.ceil(n / cols), h = 1920 / rows; g.fillStyle = '#fff'; g.fillRect(0, 0, 1080, 1920);
      imgs.forEach((im, k) => { const last = k === n - 1 && n % cols, w = last ? 1080 : 1080 / cols; cover(g, im, (k % cols) * (1080 / cols) + 6, Math.floor(k / cols) * h + 6, w - 12, h - 12); });
    });
  });
  const frame = (title) => () => pickFiles('image/*', {}, (f) => render(f, (g, imgs) => {
    g.fillStyle = '#f6f1e7'; g.fillRect(0, 0, 1080, 1920); cover(g, imgs[0], 70, 120, 940, 1380);
    g.fillStyle = '#222'; g.textAlign = 'center'; g.font = 'italic 82px cursive'; g.fillText(title, 540, 1700);
  }));
  function menu(items) {
    const old = ov.querySelector('.hs-menu'); if (old) { old.remove(); return; }
    const m = el('div', 'hs-menu'); items.forEach(([label, fn]) => m.appendChild(btn('', label, () => { m.remove(); fn(); }, label))); ov.appendChild(m);
  }
  async function paint(list) {
    let items = []; try { items = await all(list); } catch (e) { /* almacenamiento no disponible */ }
    if (!grid) return; grid.textContent = ''; ov.querySelector('.hs-recent').textContent = list === 'draft' ? '‹ Volver a recientes' : '⌄ Recientes';
    ov.querySelector('.hs-recent').onclick = list === 'draft' ? () => paint('recent') : () => pickFiles('image/*,video/*', { multiple: true }, async (f) => { for (const x of f.slice(0, 18).reverse()) await save('recent', x); paint('recent'); });
    if (!items.length) grid.appendChild(el('p', 'hs-empty', list === 'draft' ? 'No hay borradores' : 'Toca «Recientes» para elegir tus fotos'));
    items.forEach((it) => {
      const video = it.file.type.startsWith('video'), m = el(video ? 'video' : 'img'), u = URL.createObjectURL(it.file);
      if (video) { m.muted = true; m.preload = 'metadata'; } else m.onload = () => URL.revokeObjectURL(u);
      m.src = u; const c = btn('hs-cell', 'Usar', () => toComposer(it.file)); c.appendChild(m); grid.appendChild(c);
    });
  }
  const svg = (d) => '<svg viewBox="0 0 24 24">' + d + '</svg>';
  function show() {
    hide(); ov = el('div', 'hs'); ov.setAttribute('role', 'dialog');
    ov.append(btn('hs-x', 'Cerrar', () => (window.closeTopNavView || shut)(), '×'), el('h2', '', 'Agregar historia'));
    const sc = el('div', 'hs-scroll'), cards = el('div', 'hs-cards');
    [['Música', 'musica', () => window.SvMusica.pick({ ctx: 'story' }).then((c) => { if (c) pickFiles('image/*,video/*', {}, (f) => toComposer(f[0], c)); })],
     ['Plantillas', 'plantillas', () => menu([['Feliz cumpleaños', frame('Feliz cumpleaños')], ['Recuerdo', frame('Un buen recuerdo')]])],
     ['Collage', 'collage', collage]].forEach(([t, img, fn]) => { const b = btn('hs-card', t, fn), i = el('img'); i.src = 'source/imgs/hs-' + img + '.webp'; i.alt = ''; b.append(i, el('span', '', t)); cards.appendChild(b); });
    grid = el('div', 'hs-grid'); sc.append(cards, btn('hs-drafts', 'Borradores', () => paint('draft'), 'Borradores'), btn('hs-recent', 'Recientes', null), grid);
    const bar = el('div', 'hs-bar'), rec = btn('', 'Grabar video', () => pickFiles('video/*', { capture: true }, use)), cam = btn('big', 'Tomar foto', () => pickFiles('image/*', { capture: true }, use)),
      gear = btn('', 'Ajustes', () => menu([['Vaciar recientes y borradores', () => tx('readwrite', (s) => { s.clear(); }).then(() => paint('recent'))]]));
    rec.appendChild(el('i', 'hs-rec')); cam.innerHTML = svg('<path d="M3 8h4l2-3h6l2 3h4v11H3z"/><circle cx="12" cy="13" r="3.5"/>');
    gear.innerHTML = svg('<circle cx="12" cy="12" r="6"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l3 3M16 16l3 3M5 19l3-3M16 8l3-3"/>');
    bar.append(rec, cam, gear); ov.append(sc, bar); document.body.appendChild(ov); if (window.pushNavView) window.pushNavView(shut); paint('recent');
  }
  window.openComposer = function (type) { if (type === 'story') return show(); hide(); return open0.apply(this, arguments); };
  /* Una historia cerrada sin publicar queda como borrador */
  window.closeComposer = function () {
    if (compType === 'story' && !compPublished && compFiles[0] && compFiles[0].file) save('draft', compFiles[0].file);
    return close0.apply(this, arguments);
  };
})();
