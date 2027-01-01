/* SOCIALINV · 52 — Pantalla «Agregar historia» (v1.24.0). En la app Android muestra la galería del teléfono (con tu permiso);
   en el navegador, las fotos que elijas. Los borradores se guardan solo en este dispositivo (IndexedDB). */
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
  let seq = 0, album = '', cols = [], heights = [], offset = 0, more = false;
  const shut = () => { if (ov) { ov.remove(); ov = null; seq++; } };
  const app = () => (window.AndroidApp && window.AndroidApp.galleryList ? window.AndroidApp : null);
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
  /* Cuadrícula de 3 columnas: cada foto va a la columna más corta */
  function reset() {
    grid.textContent = ''; cols = [0, 1, 2].map(() => grid.appendChild(el('div', 'hs-col'))); heights = [0, 0, 0];
  }
  function place(cell, ratio) { const k = heights.indexOf(Math.min(...heights)); cols[k].appendChild(cell); heights[k] += ratio; }
  const ratioOf = (w, h) => (w > 0 && h > 0 ? Math.min(1.6, Math.max(.75, h / w)) : 1.3);
  const note = (text, label, fn) => { grid.textContent = ''; const d = el('div', 'hs-empty'); d.appendChild(el('p', '', text)); if (label) d.appendChild(btn('hs-allow', label, fn, label)); grid.appendChild(d); };

  async function fromGallery(item) {
    if (item.s > 200 * 1048576) return say('Ese vídeo pesa demasiado (máximo 200 MB)');
    say('Abriendo…');
    try {
      const r = await fetch('media/file/' + (item.v ? 'v' : 'i') + '/' + item.id); if (!r.ok) throw new Error('no');
      const blob = await r.blob(), type = blob.type || (item.v ? 'video/mp4' : 'image/jpeg');
      toComposer(new File([blob], item.v ? 'historia.mp4' : 'historia.jpg', { type }));
    } catch (e) { say('No se pudo abrir ese archivo'); }
  }
  function page() {
    const a = app(); if (!a || !more || !grid) return;
    let list = []; try { list = JSON.parse(a.galleryList(offset, 30, album)); } catch (e) { /* galería no disponible */ }
    more = list.length === 30; offset += list.length;
    list.forEach((it) => {
      const ratio = ratioOf(it.w, it.h), c = btn('hs-cell', it.v ? 'Usar vídeo' : 'Usar foto', () => fromGallery(it)), img = el('img');
      img.alt = ''; img.loading = 'lazy'; img.src = 'media/thumb/' + (it.v ? 'v' : 'i') + '/' + it.id; c.style.aspectRatio = '1 / ' + ratio; c.appendChild(img);
      if (it.v) c.appendChild(el('span', 'hs-dur', Math.floor(it.d / 60) + ':' + String(it.d % 60).padStart(2, '0')));
      place(c, ratio);
    });
    if (!offset) note('No hay fotos ni vídeos aquí');
  }
  function paintGallery() {
    const a = app(), state = a.galleryState(); offset = 0; more = state !== 'none';
    if (state === 'none') return note('Permite el acceso para ver tus fotos y vídeos aquí. Si no aparece la pregunta, actívalo en Ajustes del teléfono → Apps → SocialInv → Permisos.', 'Permitir acceso', () => a.galleryRequest());
    reset(); page();
    if (state === 'partial') grid.appendChild(btn('hs-allow hs-partial', 'Elegir más fotos', () => a.galleryRequest(), 'Elegir más fotos'));
  }
  window.svGalleryReady = () => { if (ov && grid) paintGallery(); };

  function albums() {
    const a = app();
    if (!a) return pickFiles('image/*,video/*', { multiple: true }, async (f) => { for (const x of f.slice(0, 18).reverse()) await save('recent', x); paint('recent'); });
    let names = []; try { names = JSON.parse(a.galleryAlbums()); } catch (e) { /* sin álbumes */ }
    const to = (name) => () => { album = name; paint('recent'); };
    menu([['Recientes', to('')]].concat(names.slice(0, 6).map((n) => [n, to(n)]), [['Elegir otro archivo…', () => pickFiles('image/*,video/*', {}, use)]]));
  }
  async function paint(list) {
    if (!grid) return; const mine = ++seq, recent = ov.querySelector('.hs-recent');
    recent.textContent = list === 'draft' ? '‹ Volver a recientes' : '⌄ ' + (album || 'Recientes');
    recent.onclick = list === 'draft' ? () => paint('recent') : albums;
    more = false;
    if (list === 'recent' && app()) return paintGallery();
    let items = []; try { items = await all(list); } catch (e) { /* almacenamiento no disponible */ }
    if (!grid || mine !== seq) return;
    if (!items.length) return note(list === 'draft' ? 'No hay borradores' : 'Toca «Recientes» para elegir tus fotos');
    reset();
    items.forEach((it) => {
      const video = it.file.type.startsWith('video'), m = el(video ? 'video' : 'img'), u = URL.createObjectURL(it.file);
      if (video) { m.muted = true; m.preload = 'metadata'; } else m.onload = () => URL.revokeObjectURL(u);
      m.src = u; const c = btn('hs-cell', 'Usar', () => toComposer(it.file)); c.style.aspectRatio = '1 / 1.4'; c.appendChild(m); place(c, 1.4);
    });
  }
  window.svClearStoryDrafts = () => tx('readwrite', (s) => { s.clear(); });
  const svg = (d) => '<svg viewBox="0 0 24 24">' + d + '</svg>';
  function show() {
    hide(); ov = el('div', 'hs'); ov.setAttribute('role', 'dialog'); album = '';
    if (!app()) ov.appendChild(btn('hs-x', 'Cerrar', () => (window.closeTopNavView || shut)(), '×'));
    ov.appendChild(el('h2', '', 'Agregar historia'));
    const sc = el('div', 'hs-scroll'), cards = el('div', 'hs-cards');
    [['Música', 'musica', () => window.SvMusica.pick({ ctx: 'story' }).then((c) => { if (c) pickFiles('image/*,video/*', {}, (f) => toComposer(f[0], c)); })],
     ['Plantillas', 'plantillas', () => menu([['Feliz cumpleaños', frame('Feliz cumpleaños')], ['Recuerdo', frame('Un buen recuerdo')]])],
     ['Collage', 'collage', collage]].forEach(([t, img, fn]) => { const b = btn('hs-card', t, fn), i = el('img'); i.src = 'source/imgs/hs-' + img + '.webp'; i.alt = ''; b.append(i, el('span', '', t)); cards.appendChild(b); });
    grid = el('div', 'hs-grid'); sc.append(cards, btn('hs-drafts', 'Borradores', () => paint('draft'), 'Borradores'), btn('hs-recent', 'Recientes', null), grid);
    sc.addEventListener('scroll', () => { if (sc.scrollTop + sc.clientHeight > sc.scrollHeight - 600) page(); }, { passive: true });
    const bar = el('div', 'hs-bar'),
      rec = btn('hs-live', 'Transmitir en vivo', () => window.svLive && window.svLive.setup()),
      cam = btn('big hs-cam', 'Cámara: foto o vídeo', () => { if (window.svCamera) window.svCamera(use); else pickFiles('image/*', { capture: true }, use); }),
      gear = btn('hs-gear', 'Ajustes de historias y en vivos', () => window.svStorySettings && window.svStorySettings());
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
