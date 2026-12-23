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
    if (document.querySelector('.cn-menu:not(.out)')) { closeMenu(); return; }
    const m = el('div', 'cn-menu');
    Array.from(more.parentElement.children).filter((b) => !keep.includes(b.id)).concat(more).forEach((b) => {
      const name = b === more ? 'Ajustes del chat' : b.id === 'chatSearchBtn' ? 'Buscar' : b.title || b.getAttribute('aria-label') || 'Grupo';
      const o = el('button', '', name); o.type = 'button';
      o.onclick = (e) => { e.stopPropagation(); closeMenu(); direct = true; b.click(); direct = false; };
      m.appendChild(o);
    });
    document.body.appendChild(m);
    const r = more.getBoundingClientRect(); m.style.top = r.bottom + 8 + 'px'; m.style.right = Math.max(8, innerWidth - r.right) + 'px';
  }, true);
  const closeMenu = () => { document.querySelectorAll('.cn-menu:not(.out)').forEach((m) => { m.classList.add('out'); setTimeout(() => m.remove(), 160); }); };
  document.addEventListener('click', (e) => { if (!e.target.closest('.cn-menu') && !(more && more.contains(e.target))) closeMenu(); }, true);
  window.addEventListener('popstate', closeMenu);
  new MutationObserver(() => { if (!win.classList.contains('open')) closeMenu(); }).observe(win, { attributes: true, attributeFilter: ['class'] });

  /* Galería: varias fotos a la vez */
  const file = $('chatFileInput'), gallery = $('musPickGallery');
  if (file && gallery) {
    gallery.addEventListener('click', () => { file.multiple = true; }, true);
    const cam = $('musTakePhoto'); if (cam) cam.addEventListener('click', () => { file.multiple = false; }, true);
    file.addEventListener('change', async (ev) => {
      const files = Array.from(file.files || []);
      if (files.length < 2) return;
      ev.stopImmediatePropagation();
      if (files.some((f) => !f.type.startsWith('image/'))) showAppToast('Los videos se envían de uno en uno');
      for (const f of files.slice(0, 10)) if (f.type.startsWith('image/')) {
        try { await window.svSendImageFile(f); } catch (e) { showAppToast('No se pudo enviar una foto'); }
      }
      file.value = '';
    }, true);
  }

  /* Música: envía el fragmento de 30 s como audio */
  const cancel = $('musCancel');
  if (cancel && window.SvMusica) {
    const b = el('div', 'mus-option'); b.id = 'musShareSong';
    b.innerHTML = '<div class="mus-option-icon"><svg viewBox="0 0 24 24"><path d="M9 18V5l10-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="16" cy="16" r="3"/></svg></div><div><div class="mus-option-label">Música</div><div class="mus-option-sub">Fragmento de 30 s</div></div>';
    b.onclick = () => { closeTopNavView(); setTimeout(() => window.SvMusica.pick({ ctx: 'story' }).then((c) => { if (c && c.u) window.sendMediaMsg('audio', c.u, 30); }), 120); };
    cancel.parentElement.insertBefore(b, cancel);
  }

  /* 2 o más fotos seguidas de la misma persona se ven en abanico; al tocar se despliegan */
  const opened = new Set();

  /* Llamadas y avisos: tarjeta propia con icono SVG, sin emojis (el mensaje guardado no cambia) */
  const ICON = { v: '<rect x="3" y="6" width="12" height="12" rx="2"/><path d="M15 10l6-3v10l-6-3z"/>', c: '<path d="M5 4h4l2 5-3 2c1 3 3 5 6 6l2-3 5 2v4c-9 1-17-7-16-16z"/>', s: '<path d="M13 2L4 14h7l-1 8 10-13h-7z"/>' };
  function events() {
    list.querySelectorAll('.msg-text').forEach((t) => {
      const text = t.textContent.trim(), call = text.match(/^(\u{1F4F9}|\u{1F4DE})\s*((?:Video)?[Ll]lamada.*)$/u), spark = /^Reaccionó a tu chispa/.test(text);
      if (!call && !spark) return;
      const bubble = t.closest('.chat-bubble'); if (!bubble || bubble.classList.contains('cn-event')) return;
      bubble.classList.add('cn-event');
      const icon = el('i'); icon.innerHTML = svg(ICON[spark ? 's' : call[1] === '\u{1F4F9}' ? 'v' : 'c']);
      t.textContent = spark ? 'Reaccionó a tu chispa' : call[2];
      t.before(icon);
    });
  }
  const obs = new MutationObserver(() => fan());
  function fan() {
    obs.disconnect();
    events();
    let run = [];
    const flush = () => {
      if (run.length > 1 && !opened.has(run[0].dataset.i) && !run[0].previousElementSibling?.classList.contains('cn-fan')) {
        const rows = run, box = el('button', 'cn-fan' + (rows[0].classList.contains('mine') ? ' mine' : ''));
        box.type = 'button';
        rows.slice(0, 3).forEach((r) => { const src = r.querySelector('.chat-media-img'), i = el('img'); i.src = src.getAttribute('src') || src.dataset.src; i.alt = ''; box.appendChild(i); });
        box.appendChild(el('span', '', rows.length + ' fotos'));
        rows[0].before(box); rows.forEach((r) => r.classList.add('cn-hidden'));
        box.onclick = () => { opened.add(rows[0].dataset.i); box.classList.add('out'); setTimeout(() => { rows.forEach((r, k) => { r.style.animationDelay = k * 60 + 'ms'; r.classList.remove('cn-hidden'); r.classList.add('cn-pop'); }); box.remove(); }, 170); };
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
  list.addEventListener('scroll', closeMenu);
  fan();

  /* Grabación: ✕, punto, tiempo, onda y enviar */
  const rx = $('chatRecCancel'), time = $('chatRecTimer');
  if (rx && time) {
    rx.innerHTML = svg('<path d="M6 6l12 12M18 6L6 18"/>'); rx.setAttribute('aria-label', 'Cancelar grabación');
    rx.parentElement.prepend(rx);
    const wave = el('div', 'cn-wave');
    for (let n = 0; n < 22; n++) { const i = el('i'); i.style.animationDelay = -((n * 137) % 900) + 'ms'; wave.appendChild(i); }
    time.after(wave);
  }

  /* La lista de conversaciones también sin emojis de llamada */
  const clean = () => document.querySelectorAll('.cl-preview').forEach((p) => { const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { const v = n.nodeValue.replace(/(\u{1F4F9}|\u{1F4DE})\s*/gu, '').replace(/sv-evento:[0-9a-f-]*…?/g, 'Evento'); if (v !== n.nodeValue) n.nodeValue = v; } });
  new MutationObserver(clean).observe(document.body, { childList: true, subtree: true }); clean();

  /* Deslizar para responder: el icono crece con el dedo y se llena al llegar al punto */
  let held = null;
  list.addEventListener('touchstart', (e) => { held = e.target.closest('.chat-bubble-row'); }, { passive: true });
  list.addEventListener('contextmenu', (e) => { held = e.target.closest('.chat-bubble-row'); });
  list.addEventListener('mousedown', (e) => { held = e.target.closest('.chat-bubble-row'); });
  list.addEventListener('touchmove', () => {
    if (!held) return;
    const m = /translateX\(([\d.]+)px\)/.exec(held.style.transform), icon = held.querySelector('.row-reply-icon');
    if (!m || !icon) return;
    const p = Math.min(1, m[1] / 46);
    held.classList.add('cn-swiping'); icon.style.opacity = p; icon.style.transform = 'translateY(-50%) scale(' + (0.4 + 0.6 * p) + ') rotate(' + (1 - p) * 60 + 'deg)';
  }, { passive: true });
  const release = () => { if (!held) return; const icon = held.querySelector('.row-reply-icon'), row = held; if (icon) { icon.style.opacity = ''; icon.style.transform = ''; } setTimeout(() => row.classList.remove('cn-swiping'), 260); };
  list.addEventListener('touchend', release); list.addEventListener('touchcancel', release);

  /* Borrar: el mensaje se encoge antes de desaparecer */
  let passing = false;
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[id^="bctxDelete"], #bctxUnsend');
    if (!b || passing || !held || !held.isConnected) return;
    e.stopImmediatePropagation(); e.preventDefault();
    const row = held;
    const a = row.animate([{ height: row.offsetHeight + 'px', opacity: 1, transform: 'scale(1)' }, { height: '0px', opacity: 0, transform: 'scale(.7)', marginTop: 0, marginBottom: 0 }], { duration: 240, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' });
    a.onfinish = () => { passing = true; b.click(); passing = false; if (row.isConnected) a.cancel(); };
  }, true);

  const compose = $('messengerComposeBtn');
  if (compose && !compose.querySelector('.cn-new')) compose.appendChild(el('span', 'cn-new', 'Nuevo chat'));
})();
