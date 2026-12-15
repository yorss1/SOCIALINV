/* =====================================================
   29 — Stickers propios y GIF en el chat (v60)
   · Stickers: se crean desde una imagen (recorte cuadrado 512 px, WebP ≤ 300 KB) o se suben GIF/WebP animados (≤ 1 MB).
     Viven en el bucket público `stickers` y en la tabla `stickers` (máx. 80 por persona). migracion28.sql.
   · GIF: buscador de GIPHY, solo si config.js trae `giphyKey` (si no, la pestaña lo explica). No se copian ni se guardan: se enlazan.
   · Se envían como mensajes kind 'sticker' (cuerpo = URL) y 'gif' (cuerpo = JSON {u,p,w,h}); el servidor valida ambos.
   ===================================================== */
(function () {
  'use strict';
  const B = window.SvBackend;
  const win = document.getElementById('chatWindow'), left = document.getElementById('cibLeft');
  if (!win || !left) return;
  const toast = (t) => (window.showAppToast ? window.showAppToast(t) : alert(t));
  const enabled = !!(B && B.enabled);
  let mine = [], loaded = false, tab = 'stk', gifTimer = 0, gifSeq = 0;

  const btn = document.createElement('div');
  btn.className = 'cib-btn'; btn.id = 'chatStickerBtn'; btn.title = 'Stickers y GIF';
  btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15.5 3H6a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h8a7 7 0 0 0 7-7V8.5z"/><path d="M21 13.5c-5 0-7.5 2-7.5 7.5"/><circle cx="9" cy="10" r="1" fill="currentColor"/><circle cx="14" cy="10" r="1" fill="currentColor"/></svg>';
  left.appendChild(btn);

  const panel = document.createElement('div'); panel.id = 'stkPanel';
  panel.innerHTML = '<div class="stk-tabs"><button class="stk-tab active" data-t="stk">Stickers</button><button class="stk-tab" data-t="gif">GIF</button><button class="stk-close" aria-label="Cerrar">×</button></div><input class="stk-search" id="stkSearch" placeholder="Buscar GIF…" style="display:none" maxlength="60"><div class="stk-grid" id="stkGrid"></div><div class="stk-credit" id="stkCredit" style="display:none">Powered by GIPHY</div>';
  win.appendChild(panel);
  const grid = panel.querySelector('#stkGrid'), search = panel.querySelector('#stkSearch'), credit = panel.querySelector('#stkCredit');

  const open = () => { panel.classList.add('open'); setTab(tab); };
  const close = () => panel.classList.remove('open');
  btn.addEventListener('click', () => (panel.classList.contains('open') ? close() : open()));
  panel.querySelector('.stk-close').addEventListener('click', close);
  panel.querySelectorAll('.stk-tab').forEach((t) => t.addEventListener('click', () => setTab(t.dataset.t)));
  document.getElementById('chatPhotoBtn')?.addEventListener('click', close);

  function setTab(t) {
    tab = t;
    panel.querySelectorAll('.stk-tab').forEach((x) => x.classList.toggle('active', x.dataset.t === t));
    search.style.display = t === 'gif' && enabled && B.gifEnabled() ? '' : 'none';
    credit.style.display = t === 'gif' && enabled && B.gifEnabled() ? '' : 'none'; credit.textContent = B && B.gifProvider && B.gifProvider() === 'klipy' ? 'Powered by KLIPY' : 'Powered by GIPHY';
    grid.classList.toggle('gif', t === 'gif');
    if (t === 'stk') renderStickers(); else runGif('');
  }

  /* ---- Mis stickers ---- */
  async function renderStickers() {
    grid.innerHTML = '';
    const add = document.createElement('button'); add.className = 'stk-cell stk-add'; add.textContent = '+'; add.title = 'Crear sticker'; add.id = 'stkAdd';
    add.addEventListener('click', () => pick.click()); grid.appendChild(add);
    if (!enabled) { note('Los stickers necesitan la cuenta conectada.'); return; }
    if (!loaded) { try { mine = await B.myStickers(); loaded = true; } catch (e) { note('No se pudieron cargar tus stickers: ' + e.message); return; } }
    if (tab !== 'stk') return;
    if (!mine.length) note('Toca + para crear un sticker con una imagen o un GIF animado.');
    mine.forEach((s) => {
      const c = document.createElement('button'); c.className = 'stk-cell'; c.dataset.id = s.id;
      c.innerHTML = '<img loading="lazy" alt="Sticker">'; c.firstChild.src = s.url;
      let t = 0, long = false;
      c.addEventListener('touchstart', () => { long = false; t = setTimeout(() => { long = true; askRemove(s); }, 550); }, { passive: true });
      ['touchend', 'touchmove', 'touchcancel'].forEach((ev) => c.addEventListener(ev, () => clearTimeout(t), { passive: true }));
      c.addEventListener('contextmenu', (e) => { e.preventDefault(); askRemove(s); });
      c.addEventListener('click', () => { if (long) return; sendSticker(s); });
      grid.appendChild(c);
    });
  }
  function note(t) { const d = document.createElement('div'); d.className = 'stk-note'; d.textContent = t; grid.appendChild(d); }
  function sendSticker(s) { if (window.svSendRich) window.svSendRich({ kind: 'sticker', url: s.url }); close(); }
  async function askRemove(s) {
    if (!confirm('¿Borrar este sticker de tu colección?')) return;
    try { await B.removeSticker(s.id, s.url); mine = mine.filter((x) => x.id !== s.id); renderStickers(); document.dispatchEvent(new Event('sv:stickers')); } catch (e) { toast('No se pudo borrar: ' + e.message); }
  }

  /* ---- Crear sticker ---- */
  const pick = document.createElement('input'); pick.type = 'file'; pick.accept = 'image/png,image/jpeg,image/webp,image/gif'; pick.style.display = 'none'; document.body.appendChild(pick);
  const dlg = document.createElement('div'); dlg.id = 'stkCreate';
  dlg.innerHTML = '<div class="stk-card"><canvas width="512" height="512" id="stkCv"></canvas><img class="stk-prev" id="stkAn" style="display:none" alt=""><div class="stk-opts" id="stkOpts"><label><input type="checkbox" id="stkRound" checked> Esquinas redondeadas</label><label><input type="checkbox" id="stkBorder"> Borde blanco</label></div><div class="stk-btns"><button class="no" id="stkNo">Cancelar</button><button class="ok" id="stkOk">Guardar</button></div></div>';
  document.body.appendChild(dlg);
  const cv = dlg.querySelector('#stkCv'), ctx = cv.getContext('2d'), an = dlg.querySelector('#stkAn');
  let srcImg = null, srcFile = null, animated = false, anUrl = '';

  const isAnimatedWebp = async (f) => { try { const b = new Uint8Array(await f.slice(0, 64).arrayBuffer()); return String.fromCharCode(...b.slice(12, 16)) === 'VP8X' && (b[20] & 2) !== 0; } catch (e) { return false; } };
  pick.addEventListener('change', async () => {
    const f = pick.files[0]; pick.value = ''; if (!f) return;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(f.type)) { toast('Elige una imagen PNG, JPG, WebP o GIF'); return; }
    animated = f.type === 'image/gif' || (f.type === 'image/webp' && await isAnimatedWebp(f));
    srcFile = f;
    if (animated) {
      if (f.size > 1048576) { toast('Ese GIF pesa ' + (f.size / 1048576).toFixed(1) + ' MB. Para sticker animado el máximo es 1 MB.'); return; }
      anUrl = URL.createObjectURL(f); an.src = anUrl; an.style.display = ''; cv.style.display = 'none'; dlg.querySelector('#stkOpts').style.display = 'none';
    } else {
      an.style.display = 'none'; cv.style.display = ''; dlg.querySelector('#stkOpts').style.display = '';
      srcImg = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(); i.src = URL.createObjectURL(f); }).catch(() => null);
      if (!srcImg) { toast('No se pudo leer la imagen'); return; }
      draw();
    }
    dlg.classList.add('open');
  });
  function draw() {
    const S = 512, w = srcImg.naturalWidth, h = srcImg.naturalHeight, m = Math.min(w, h), r = dlg.querySelector('#stkRound').checked, bd = dlg.querySelector('#stkBorder').checked, pad = bd ? 14 : 0;
    ctx.clearRect(0, 0, S, S); ctx.save();
    ctx.beginPath(); if (r) ctx.roundRect(pad, pad, S - pad * 2, S - pad * 2, 90); else ctx.rect(pad, pad, S - pad * 2, S - pad * 2); ctx.clip();
    ctx.drawImage(srcImg, (w - m) / 2, (h - m) / 2, m, m, pad, pad, S - pad * 2, S - pad * 2); ctx.restore();
    if (bd) { ctx.lineWidth = 14; ctx.strokeStyle = '#fff'; ctx.beginPath(); if (r) ctx.roundRect(7, 7, S - 14, S - 14, 96); else ctx.rect(7, 7, S - 14, S - 14); ctx.stroke(); }
  }
  dlg.querySelector('#stkRound').addEventListener('change', () => srcImg && draw());
  dlg.querySelector('#stkBorder').addEventListener('change', () => srcImg && draw());
  const closeDlg = () => { dlg.classList.remove('open'); if (anUrl) { URL.revokeObjectURL(anUrl); anUrl = ''; } };
  dlg.querySelector('#stkNo').addEventListener('click', closeDlg);
  dlg.querySelector('#stkOk').addEventListener('click', async () => {
    if (!enabled) { toast('Conecta tu cuenta para guardar stickers'); return; }
    if (mine.length >= 80) { toast('Ya tienes 80 stickers, borra alguno'); return; }
    const okb = dlg.querySelector('#stkOk'); okb.disabled = true;
    try {
      let file = srcFile;
      if (!animated) {
        let blob = null;
        for (const q of [0.92, 0.8, 0.65, 0.5]) { blob = await new Promise((r) => cv.toBlob(r, 'image/webp', q)); if (blob && blob.type === 'image/webp' && blob.size <= 300 * 1024) break; }
        if (!blob || blob.type !== 'image/webp') blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
        if (!blob || blob.size > 1048576) throw new Error('el sticker pesa demasiado');
        file = new File([blob], 'sticker.' + (blob.type === 'image/webp' ? 'webp' : 'png'), { type: blob.type });
      }
      const row = await B.addSticker(file, animated);
      mine.unshift(row); closeDlg(); toast('Sticker guardado'); if (panel.classList.contains('open') && tab === 'stk') renderStickers(); document.dispatchEvent(new Event('sv:stickers'));
    } catch (e) { toast('No se pudo guardar el sticker: ' + e.message); }
    okb.disabled = false;
  });

  /* ---- Carga rápida de GIF (v69) ----
     El buscador ya descargó la miniatura (g.p). La burbuja nace con ESA imagen (instantánea, ya en caché) y la versión buena (g.u)
     se descarga aparte y la sustituye al terminar. Además, al tocar un GIF se empieza a bajar g.u antes de enviar. */
  const warm = [];
  function warmGif(u) { const im = new Image(); im.decoding = 'async'; im.src = u; warm.push(im); if (warm.length > 6) warm.shift(); }
  document.addEventListener('load', (e) => {
    const im = e.target; if (!im || im.tagName !== 'IMG' || !im.classList.contains('chat-gif-img')) return;
    const u = im.dataset.u; if (!u || im.dataset.full || im.src === u) return;
    im.dataset.full = '1'; const hi = new Image(); hi.onload = () => { im.src = u; }; hi.src = u;
  }, true);

  /* ---- GIF ---- */
  async function runGif(q) {
    const my = ++gifSeq; grid.innerHTML = '';
    if (!enabled || !B.gifEnabled()) { note('El buscador de GIF no está activado en esta instalación. Mientras tanto puedes subir tus GIF animados como stickers (pestaña Stickers, botón +).'); return; }
    try {
      const list = await B.gifSearch(q); if (my !== gifSeq) return;
      if (!list.length) { note('Sin resultados'); return; }
      list.forEach((g) => {
        const c = document.createElement('button'); c.className = 'stk-cell'; c.innerHTML = '<img loading="lazy" alt="GIF">'; c.firstChild.src = g.p;
        c.addEventListener('click', () => { warmGif(g.u); if (window.svSendRich) window.svSendRich({ kind: 'gif', gif: { u: g.u, p: g.p, w: g.w, h: g.h } }); close(); });
        grid.appendChild(c);
      });
    } catch (e) { if (my === gifSeq) note(e.message); }
  }
  search.addEventListener('input', () => { clearTimeout(gifTimer); gifTimer = setTimeout(() => runGif(search.value.trim()), 450); });

  /* ---- Sticker recibido: tocarlo permite guardarlo ---- */
  document.getElementById('chatMessages')?.addEventListener('click', async (e) => {
    const im = e.target.closest && e.target.closest('.chat-sticker-img'); if (!im || !enabled) return;
    const url = im.dataset.sticker; if (!url || mine.some((s) => s.url === url)) return;
    if (!confirm('¿Guardar este sticker en tu colección?')) return;
    try { await B.saveSticker(url, /\.gif($|\?)/i.test(url)); loaded = false; toast('Sticker guardado'); } catch (err) { toast('No se pudo guardar: ' + err.message); }
  });
  document.getElementById('chatTextarea')?.addEventListener('focus', close);

  /* v74 · lo usan las notas para elegir un sticker propio o crear uno nuevo con el mismo diálogo (evento `sv:stickers` cuando cambia la colección) */
  window.svStickers = {
    create: () => pick.click(),
    list: async () => { if (!enabled) return []; if (!loaded) { mine = await B.myStickers(); loaded = true; } return mine.slice(); }
  };

  /* ---- GIF / imágenes desde el TECLADO (Gboard, SwiftKey, iOS) y pegar ----
     Chrome en Android entrega la imagen del teclado como evento `paste` con archivo, pero solo si su función «media insertion» está activa
     (hoy es un experimento de Google o el flag chrome://flags → «IME media insertion»); en iOS depende del teclado/versión. Aquí lo recibimos
     si llega; no se puede forzar desde la web. */
  const ta = document.getElementById('chatTextarea');
  if (ta) {
    try { ta.style.webkitUserModify = 'read-write'; } catch (e) { /* solo Chromium */ }
    const take = async (files, ev) => {
      const f = [...files].find((x) => /^image\//.test(x.type)); if (!f) return false;
      if (ev) ev.preventDefault();
      const animated = f.type === 'image/gif' || (f.type === 'image/webp' && await isAnimatedWebp(f));
      if (!animated) { if (window.svSendImageFile) window.svSendImageFile(f); return true; }
      if (f.size > 1048576) { toast('Ese GIF pesa ' + (f.size / 1048576).toFixed(1) + ' MB; el máximo es 1 MB'); return true; }
      if (!enabled) { toast('Conecta tu cuenta para enviar GIF'); return true; }
      try { toast('Enviando GIF…'); const url = await B.uploadStickerFile(f); if (window.svSendRich) window.svSendRich({ kind: 'sticker', url }); } catch (e) { toast('No se pudo enviar el GIF: ' + e.message); }
      return true;
    };
    ta.addEventListener('paste', (e) => { const fs = e.clipboardData && e.clipboardData.files; if (fs && fs.length) take(fs, e); });
    ta.addEventListener('beforeinput', (e) => { const fs = e.dataTransfer && e.dataTransfer.files; if (fs && fs.length) take(fs, e); });
    ta.addEventListener('drop', (e) => { const fs = e.dataTransfer && e.dataTransfer.files; if (fs && fs.length) take(fs, e); });
    window.svTakeKeyboardFiles = take;
  }
})();
