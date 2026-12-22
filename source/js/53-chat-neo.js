/* SOCIALINV · 53 — Mensajes v1.3.0: menú «+», stickers dentro del campo, menú ⋯, fotos en abanico y «Nuevo chat». */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const win = $('chatWindow'), list = $('chatMessages'), plus = $('chatPhotoBtn'), right = $('cibRight'), left = $('cibLeft');
  if (!win || !list || !plus) return;
  const svg = (d) => '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">' + d + '</svg>';
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  plus.innerHTML = svg('<path d="M12 5v14M5 12h14"/>');

  /* Lo que haya junto al «+» (stickers) pasa dentro del campo, aunque se añada más tarde */
  const tuck = () => Array.from(left.children).forEach((b) => { if (b !== plus) { b.classList.add('cn-infield'); right.insertBefore(b, right.firstChild); } });
  new MutationObserver(tuck).observe(left, { childList: true }); tuck();

  /* Encabezado: llamada, video y ⋯ (lo demás vive dentro del menú) */
  const more = $('chatSettingsBtn'), keep = ['chatCallBtn', 'chatVideoBtn', 'chatSettingsBtn'];
  let direct = false;
  if (more) more.addEventListener('click', (ev) => {
    if (direct) return;
    ev.stopImmediatePropagation();
    const old = win.querySelector('.cn-menu'); if (old) { old.remove(); return; }
    const m = el('div', 'cn-menu');
    Array.from(more.parentElement.children).filter((b) => !keep.includes(b.id)).concat(more).forEach((b) => {
      const name = b === more ? 'Ajustes del chat' : b.id === 'chatSearchBtn' ? 'Buscar' : b.title || b.getAttribute('aria-label') || 'Grupo';
      const o = el('button', '', name); o.type = 'button';
      o.onclick = (e) => { e.stopPropagation(); m.remove(); direct = true; b.click(); direct = false; };
      m.appendChild(o);
    });
    win.appendChild(m);
  }, true);
  win.addEventListener('click', (e) => { const m = win.querySelector('.cn-menu'); if (m && !m.contains(e.target) && !(more && more.contains(e.target))) m.remove(); });

  /* Galería: varias fotos a la vez */
  const file = $('chatFileInput'), gallery = $('musPickGallery');
  if (file && gallery) {
    gallery.addEventListener('click', () => { file.multiple = true; }, true);
    const cam = $('musTakePhoto'); if (cam) cam.addEventListener('click', () => { file.multiple = false; }, true);
    file.addEventListener('change', async (ev) => {
      const files = Array.from(file.files || []);
      if (files.length < 2) return;
      ev.stopImmediatePropagation();
      for (const f of files.slice(0, 10)) if (f.type.startsWith('image/')) {
        try { sendMediaMsg('image', await compressImageSmart(f, 1600, 0.82)); } catch (e) { showAppToast('No se pudo enviar una foto'); }
      }
      file.value = '';
    }, true);
  }

  /* Música: envía el fragmento de 30 s como audio */
  const cancel = $('musCancel');
  if (cancel && window.SvMusica) {
    const b = el('div', '', 'Música'); b.id = 'musShareSong'; b.className = ($('musPickGallery') || {}).className || '';
    b.onclick = () => { closeTopNavView(); setTimeout(() => window.SvMusica.pick({ ctx: 'story' }).then((c) => { if (c && c.u) sendMediaMsg('audio', c.u, 30); }), 120); };
    cancel.parentElement.insertBefore(b, cancel);
  }

  /* 2 o más fotos seguidas de la misma persona se ven en abanico; al tocar se despliegan */
  const opened = new Set();
  const obs = new MutationObserver(() => fan());
  function fan() {
    obs.disconnect();
    let run = [];
    const flush = () => {
      if (run.length > 1 && !opened.has(run[0].dataset.i) && !run[0].previousElementSibling?.classList.contains('cn-fan')) {
        const rows = run, box = el('button', 'cn-fan' + (rows[0].classList.contains('mine') ? ' mine' : ''));
        box.type = 'button';
        rows.slice(0, 3).forEach((r) => { const src = r.querySelector('.chat-media-img'), i = el('img'); i.src = src.getAttribute('src') || src.dataset.src; i.alt = ''; box.appendChild(i); });
        box.appendChild(el('span', '', rows.length + ' fotos'));
        rows[0].before(box); rows.forEach((r) => r.classList.add('cn-hidden'));
        box.onclick = () => { opened.add(rows[0].dataset.i); rows.forEach((r) => r.classList.remove('cn-hidden')); box.remove(); };
      }
      run = [];
    };
    Array.from(list.children).forEach((r) => {
      if (r.classList.contains('cn-fan')) return;
      const photo = r.classList.contains('chat-bubble-row') && r.querySelector('.chat-media-img');
      if (!photo || (run.length && run[0].classList.contains('mine') !== r.classList.contains('mine'))) flush();
      if (photo) run.push(r);
    });
    flush();
    obs.observe(list, { childList: true });
  }
  list.addEventListener('scroll', () => { const m = win.querySelector('.cn-menu'); if (m) m.remove(); });
  fan();

  const compose = $('messengerComposeBtn');
  if (compose && !compose.querySelector('.cn-new')) compose.appendChild(el('span', 'cn-new', 'Nuevo chat'));
})();
