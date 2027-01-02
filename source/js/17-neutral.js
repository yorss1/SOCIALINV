/* =====================================================
   17 — Capa neutra (se carga la ÚLTIMA)
   · Tarjeta de pulso con el orden de Instagram: cabecera → medio → acciones → texto
   · Carrusel con contador y puntos cuando hay varias fotos
   · Estados vacíos sin mascota ni texto técnico
   · Perfil: vuelve arriba al abrir otra persona
   · Tipo de tema (sólido / interactivo) disponible para CSS
   ===================================================== */
(function () {
  'use strict';
  const root = document.documentElement;
  const esc = (v) => (typeof escapeHtml === 'function' ? escapeHtml(String(v == null ? '' : v)) : String(v));

  /* ---------- Tipo de tema para CSS: sólido = negro/blanco puros ---------- */
  function syncType() { root.dataset.svType = (typeof appTheme !== 'undefined' && appTheme.type) || 'interactive'; }
  syncType();
  if (typeof window.setAppTheme === 'function') {
    const _set = window.setAppTheme;
    window.setAppTheme = function () { const r = _set.apply(this, arguments); syncType(); return r; };
  }

  /* ---------- Tarjeta de pulso ---------- */
  const TIME_RE = /^(hace|ayer|ahora|\d+\s?(m|h|d|min|s)\b)/i;
  const ICON_PLUS_CARET = '';

  function countOf(post, k) {
    const s = post.querySelector('.' + k + '-count');
    const n = s ? parseInt(String(s.dataset.count != null ? s.dataset.count : s.textContent).replace(/\D/g, ''), 10) : 0;
    return isNaN(n) ? 0 : n;
  }

  /* v47 · Identidad de pulso (pulso.css): el medio ES la tarjeta y los controles flotan encima.
     · Cabecera: una sola píldora (avatar + usuario + lugar) a la izquierda; marcador y «···» en círculos blancos a la derecha.
     · Acciones: comentar y compartir abajo a la izquierda; el «latido» (me gusta) abajo a la derecha.
     · Los números solo aparecen cuando hay algo que contar (si no, el botón queda limpio). */
  // Paleta curada (rosa, coral, ámbar, turquesa, cian, azul, índigo, violeta, magenta): sin amarillos-verdosos, que se ven «oliva» en oscuro
  const PL_HUES = [350, 12, 30, 165, 190, 212, 245, 275, 318];
  function hueOf(str) { let h = 0; for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 9973; return PL_HUES[h % PL_HUES.length]; }
  const PIN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a8 8 0 0 0-8 8c0 3.2 1.9 5.6 4 7.4H6.5A2.5 2.5 0 0 0 4 20v1a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-1a2.5 2.5 0 0 0-2.5-2.5H16c2.1-1.8 4-4.2 4-7.4a8 8 0 0 0-8-8zm0 4.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z"/></svg>';
  const short = (n) => n < 1000 ? String(n) : n < 1e6 ? String(Math.floor(n / 10) / 100).replace('.', ',').replace(/(,\d)\d$/, n < 10000 ? '$&' : '$1') + 'K' : String(Math.floor(n / 1e5) / 10).replace('.', ',') + 'M';
  /* El número real se queda en el texto (lo usan los «me gusta»); lo que se ve es data-f: 1K, 1,67K… */
  function syncCounts(post) {
    ['like', 'comment', 'share'].forEach((k) => {
      const c = post.querySelector('.' + k + '-count'); if (!c) return;
      const t = c.textContent.replace(/\D/g, ''), f = short(parseInt(t, 10) || 0);
      if (c.dataset.f !== f) c.dataset.f = f;
    });
  }

  /* Color de los botones: el predominante del pulso. Claro → tono oscuro; oscuro → tono claro (pulso.css). Sólido → negro/blanco. */
  function paint(post, rgb) {
    const [r, g, b] = rgb.map((v) => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2;
    const h = !d ? 0 : Math.round(60 * (mx === r ? (g - b) / d + 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4)) % 360;
    const sat = Math.round(Math.min(.55, d ? d / (1 - Math.abs(2 * l - 1)) : 0) * 100);
    post.style.setProperty('--pp-dark', 'hsl(' + h + ',' + sat + '%,19%)');
    post.style.setProperty('--pp-light', 'hsl(' + h + ',' + sat + '%,86%)');
  }
  function colorOf(post) {
    const img = post.querySelector('.grid-item img');
    const fromData = () => { const m = (post.dataset.color || '').match(/\d+/g); if (m && post.dataset.color !== 'rgb(26, 26, 26)') paint(post, m.slice(0, 3).map(Number)); };
    if (post.classList.contains('pl-text')) return;
    fromData();
    new MutationObserver(fromData).observe(post, { attributes: true, attributeFilter: ['data-color'] });
    if (img && window.SvColor && !post.dataset.color) SvColor.fromSrc(img.getAttribute('src')).then((rgb) => { if (rgb) paint(post, rgb); });
  }

  /* Varias fotos: las siguientes asoman detrás, giradas, como un montón de fotos */
  function stack(post, wrap) {
    const grid = wrap.querySelector('.post-grid');
    let urls = []; try { urls = JSON.parse(grid.dataset.files || '[]'); } catch (e) { /* sin lista */ }
    if (urls.length < 2) return;
    wrap.classList.add('pl-stack');
    const back = [2, 1].map((n) => { const d = document.createElement('div'); d.className = 'pl-under pl-under' + n; wrap.insertBefore(d, wrap.firstChild); return { d, n }; });
    const paintBack = (d, css) => {   // la foto nueva entra con fundido encima de la anterior
      if (d.dataset.bg === css) return; d.dataset.bg = css;
      const layer = document.createElement('i'); layer.style.backgroundImage = css; d.appendChild(layer);
      while (d.children.length > 2) d.firstChild.remove();
    };
    let at = -1;
    const show = (i) => {
      if (i === at) return; at = i;
      back.forEach(({ d, n }) => {
        const j = (i + (n === 1 ? -1 : 1) + urls.length) % urls.length, u = urls[j], item = grid.querySelectorAll('.grid-item')[j];   // izquierda: la siguiente; derecha: la anterior
        paintBack(d, item && item.querySelector('video') ? 'none' : 'url("' + String(u).replace(/["\\\n]/g, encodeURIComponent) + '")');
      });
    };
    /* Barajar: la foto de arriba sale hacia el lado y se mete debajo del montón; la de ese lado pasa al frente.
       El carrusel sigue siendo el mismo (dedo, inercia, toques): solo se dibujan las dos fotos en el mismo sitio. */
    const deck = !document.documentElement.classList.contains('lite');   // modo ligero: deslizamiento normal
    if (deck) wrap.classList.add('pl-deck');
    let tick = 0, base = 0;
    const move = () => {
      tick = 0;
      const w = Math.max(1, grid.clientWidth), p = grid.scrollLeft / w, now = Math.round(p);
      show(now);
      if (!deck) return;
      const still = Math.abs(p - now) < .005;
      while (p - base >= 1) base++;
      while (base - p >= 1) base--;
      if (still) base = now;
      const side = p < base ? -1 : 1, f = still ? 0 : Math.abs(p - base), lift = Math.sin(Math.PI * f), next = still ? -1 : base + side;
      grid.querySelectorAll('.grid-item').forEach((item, k) => {
        const media = item.querySelector('img, video'); if (!media) return;
        const on = k === base || k === next, st = media.style;
        st.visibility = on ? '' : 'hidden';
        if (!on || still) { st.transform = st.filter = item.style.zIndex = ''; return; }
        const top = k === base, x = (p - k) * w + side * w * (top ? -.62 : .1) * lift;
        const turn = top ? side * (4.5 * f - 14 * lift) : -side * 4.5 * (1 - f);
        const blur = top ? Math.max(0, f - .5) * 18 : 9 * (1 - f);
        st.transform = 'translateX(' + x.toFixed(1) + 'px) rotate(' + turn.toFixed(2) + 'deg)';
        st.filter = blur > .2 ? 'blur(' + blur.toFixed(1) + 'px)' : '';
        item.style.zIndex = top ? (f < .5 ? 3 : 1) : 2;
      });
    };
    move(); grid.addEventListener('scroll', () => { if (!tick) tick = requestAnimationFrame(move); }, { passive: true });
  }

  function identity(post) {
    const wrap = post.querySelector('.nu-media'), head = post.querySelector('.post-header'), acts = post.querySelector('.post-actions');
    if (!head || !acts) return;
    const cp = acts.querySelector('.post-action.comment path');   // la burbuja original parecía un aro de «recargar»: se sustituye por una burbuja de mensaje clara
    if (cp) cp.setAttribute('d', 'M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z');
    const text = post.querySelector('.post-text-thread');
    if (wrap) post.classList.add('pl-card');
    else if (text) { post.classList.add('pl-text'); post.style.setProperty('--pl-h', post.dataset.hue === 'g' ? 0 : post.dataset.hue || hueOf((post.querySelector('.post-username') || {}).textContent || '')); if (post.dataset.hue === 'g') post.style.setProperty('--pl-s', '0%'); }
    else return;

    // Cabecera: foto, nombre con la hora debajo y, a la derecha, el lugar
    const info = head.querySelector('.post-userinfo'), meta = head.querySelector('.post-meta'), time = post.querySelector('.post-time');
    if (meta && info) {
      const place = meta.hidden ? '' : meta.textContent;
      if (place) { const p = document.createElement('div'); p.className = 'pl-place'; p.innerHTML = PIN; const t = document.createElement('span'); t.textContent = place; p.appendChild(t); head.appendChild(p); }
      meta.hidden = false; meta.textContent = (time && time.textContent) || '';
    }
    if (time) time.hidden = true;

    // Texto encima de la foto, con «Ver más»
    const cap = post.querySelector('.post-caption'), media = wrap || text;
    post.insertBefore(head, post.firstChild);
    if (cap) {
      post.insertBefore(cap, media);
      const who = cap.querySelector(':scope > b:first-child'); if (who && who.textContent.trim() === ((post.querySelector('.post-username') || {}).textContent || '').trim()) who.remove();
      const more = document.createElement('button'); more.type = 'button'; more.className = 'pl-more'; more.textContent = 'Ver más'; more.hidden = true;
      cap.insertAdjacentElement('afterend', more);
      more.onclick = (e) => { e.stopPropagation(); more.textContent = cap.classList.toggle('open') ? 'Ver menos' : 'Ver más'; };
      const fit = () => { if (cap.clientHeight) more.hidden = !cap.classList.contains('open') && cap.scrollHeight <= cap.clientHeight + 2; };
      if (window.ResizeObserver) new ResizeObserver(fit).observe(cap); else requestAnimationFrame(fit);
    }

    // Botones debajo: pastilla (me gusta, comentar, compartir), guardar y «···»
    const pill = document.createElement('div'); pill.className = 'pl-pill';
    ['like', 'comment', 'share'].forEach((k) => { const a = acts.querySelector('.post-action.' + k); if (a) pill.appendChild(a); });
    acts.insertBefore(pill, acts.firstChild);
    const opt = head.querySelector('.post-options'); if (opt) acts.appendChild(opt);
    media.insertAdjacentElement('afterend', acts);
    const dots = post.querySelector('.nu-dots'); if (dots) dots.remove();
    if (wrap) { stack(post, wrap); colorOf(post); }
    if (window.svThreadBar) svThreadBar(post);
    syncCounts(post);
    ['like', 'comment', 'share'].forEach((k) => {
      const c = post.querySelector('.' + k + '-count');
      if (c) new MutationObserver(() => syncCounts(post)).observe(c, { childList: true, characterData: true, subtree: true });
    });
  }

  function restructure(post) {
    if (post.dataset.nu) return;
    const acts = post.querySelector('.post-actions');
    if (!acts) return;           // pulsos de ejemplo de solo lectura (sin acciones)
    post.dataset.nu = '1';

    // Contadores dentro de su botón y fuera la fila de estadísticas duplicada
    ['like', 'comment', 'share'].forEach((k) => {
      const span = post.querySelector('.' + k + '-count');
      const act = post.querySelector('.post-action.' + k);
      if (span && act && !act.contains(span)) act.appendChild(span);
    });
    const row = post.querySelector('.post-stats-row'); if (row) row.remove();

    // Cabecera: usuario y, debajo, solo el lugar (la hora pasa al pie)
    const meta = post.querySelector('.post-meta');
    let when = '';
    if (meta) {
      const parts = meta.textContent.split('·').map((s) => s.trim()).filter(Boolean);
      const isWhen = (p) => TIME_RE.test(p) || /^(justo ahora|seguidores|solo yo)$/i.test(p);
      when = parts.filter(isWhen).join(' · ');
      const place = parts.filter((p) => !isWhen(p)).join(' · ');
      if (place) meta.textContent = place; else meta.hidden = true;
    }
    let time = post.querySelector('.post-time');
    if (!time) { time = document.createElement('div'); time.className = 'post-time'; time.textContent = when; post.appendChild(time); }
    else if (when) time.textContent = when;   // el lugar ya sale en la cabecera: la hora no lo repite

    // Medio: envuelto para poder colocar el contador y los puntos
    const grid = post.querySelector('.post-grid');
    if (grid) {
      const wrap = document.createElement('div');
      wrap.className = 'nu-media';
      grid.parentNode.insertBefore(wrap, grid);
      wrap.appendChild(grid);
      const items = grid.querySelectorAll('.grid-item');
      if (items.length > 1) {
        const badge = document.createElement('span');
        badge.className = 'nu-count'; badge.textContent = '1/' + items.length;
        wrap.appendChild(badge);
        const dots = document.createElement('div');
        dots.className = 'nu-dots';
        dots.innerHTML = Array.prototype.map.call(items, (_, i) => '<i' + (i ? '' : ' class="on"') + '></i>').join('');
        wrap.parentNode.insertBefore(dots, wrap.nextSibling);
        // el contador y los puntos pasan DESPUÉS de las acciones si es necesario: aquí quedan entre medio y acciones
        let tick = 0;
        grid.addEventListener('scroll', () => {
          cancelAnimationFrame(tick);
          tick = requestAnimationFrame(() => {
            const i = Math.round(grid.scrollLeft / Math.max(1, grid.clientWidth));
            badge.textContent = (i + 1) + '/' + items.length;
            dots.querySelectorAll('i').forEach((d, j) => d.classList.toggle('on', j === i));
          });
        }, { passive: true });
      }
    } else {
      post.classList.add('nu-text');
    }

    // "Ver comentarios" / "Añadir un comentario" debajo del texto
    const link = document.createElement('button');
    link.type = 'button'; link.className = 'nu-comments-link';
    const sync = () => {
      const n = countOf(post, 'comment');
      link.textContent = n === 0 ? 'Añadir un comentario' : n === 1 ? 'Ver 1 comentario' : 'Ver los ' + n + ' comentarios';
      link.classList.toggle('empty', n === 0);
    };
    sync();
    link.addEventListener('click', (e) => {
      e.stopPropagation();
      const b = post.querySelector('.post-action.comment'); if (b) b.click();
    });
    const cap = post.querySelector('.post-caption');
    (cap || acts).insertAdjacentElement('afterend', link);
    const cc = post.querySelector('.comment-count');
    if (cc) new MutationObserver(sync).observe(cc, { childList: true, characterData: true, subtree: true, attributes: true });

    // El pie (hora) siempre al final
    post.appendChild(time);
    identity(post);
  }

  function upgradeAll() { document.querySelectorAll('.post').forEach(restructure); }
  upgradeAll();
  new MutationObserver(() => requestAnimationFrame(upgradeAll)).observe(document.body, { childList: true, subtree: true });

  /* ---------- Estados vacíos del perfil: Duke (lib/duke.js) con una frase y una pista ---------- */
  window.pfEmptyStateHTML = function (title) {
    const info = /informaci/i.test(title), posts = /pulso/i.test(title);
    return '<div class="pf-empty-msg">' + SvDuke.empty({
      pose: info ? 'curious' : posts ? 'loaf' : 'box', title: title.replace(/ aquí$/, ''),
      sub: info ? 'Cuando se complete el perfil, lo verás aquí' : posts ? 'Los pulsos que se publiquen aparecerán aquí' : 'Lo que se comparta aparecerá aquí'
    }) + '</div>';
  };

  /* ---------- Perfil: al abrir a otra persona, empieza arriba (antes heredaba el scroll anterior) ---------- */
  if (typeof window.openProfile === 'function') {
    const _open = window.openProfile;
    window.openProfile = function (username) {
      const panel = document.getElementById('profilePanel');
      const same = panel && panel.classList.contains('open') && typeof pfCurrentUsername !== 'undefined' && pfCurrentUsername === username;
      const r = _open.apply(this, arguments);
      if (panel && !same) { panel.scrollTop = 0; }
      return r;
    };
  }

  /* ---------- Escape cierra la capa superior (accesibilidad) ---------- */
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const a = document.activeElement;
    if (a && a.blur && /^(INPUT|TEXTAREA)$/.test(a.tagName)) { a.blur(); return; }
    if (typeof closeTopNavView === 'function') closeTopNavView();
  });
})();

/* =====================================================
   Color heredado de la portada (solo con tema interactivo)
   · Toda la red usa el color predominante de LA PORTADA propia
   · Excepción: el Home, que usa la imagen visible del feed (o sólido si no hay imagen)
   ===================================================== */
(function () {
  'use strict';
  if (typeof SvColor === 'undefined') return;
  const FORCE = ['#createSheet', '#notifSheet', '#followListModal'];
  let lastCover = null;

  function paintOverlays() {
    const p = SvColor.coverPalette(); if (!p) return;
    FORCE.forEach((sel) => { const el = document.querySelector(sel); if (el) SvColor.apply(el, p, true); });
  }

  function loadCover() {
    let src = null;
    try { src = usersData[myUsername] && usersData[myUsername].cover; } catch (e) {}
    if (!src || src === lastCover) return;
    lastCover = src;
    if (/\.(mp4|webm)(\?|$)/i.test(src)) return;
    SvColor.fromSrc(src).then((rgb) => {
      if (!rgb || src !== lastCover) return;
      SvColor.setCover(SvColor.palette(rgb));
      paintOverlays();
    });
  }
  loadCover();
  setInterval(loadCover, 1000);          // detecta cuando cambias tu portada
  setInterval(paintOverlays, 2500);      // overlays creados más tarde

  // Al cambiar de vista principal, la raíz alterna entre color del feed y color de portada
  if (typeof window.showMainView === 'function') {
    const _show = window.showMainView;
    window.showMainView = function () { const r = _show.apply(this, arguments); SvColor.refresh(); return r; };
  }
  SvColor.refresh();
})();


/* Barra del navegador (theme-color): solo negro o blanco según el modo de la app */
(function () {
  'use strict';
  const meta = document.getElementById('metaThemeColor');
  if (!meta) return;
  const orig = meta.setAttribute.bind(meta);
  const flat = () => (window.SvBars ? window.SvBars.color() : ((typeof appTheme !== 'undefined' && appTheme.mode === 'dark') ? '#0f0f0f' : '#f7f7f7'));   // el color REAL de la pantalla (lib/system-bars.js), no blanco/negro puro
  meta.setAttribute = function (k, v) { return orig(k, k === 'content' ? flat() : v); };
  const sync = () => orig('content', flat());
  sync();
  if (typeof window.setAppTheme === 'function') {
    const _set = window.setAppTheme;
    window.setAppTheme = function () { const r = _set.apply(this, arguments); sync(); return r; };
  }
  setInterval(sync, 1500);
})();


/* =====================================================
   Perfil: portada con desenfoque progresivo, @usuario, etiquetas de intereses
   y botones secundarios en forma de icono
   ===================================================== */
(function () {
  'use strict';
  const esc = (v) => (typeof escapeHtml === 'function' ? escapeHtml(String(v)) : String(v));

  // Copia desenfocada de la portada (se funde hacia el fondo con una máscara)
  const cover = document.getElementById('pfPortada');
  if (cover && cover.parentNode) {
    const blur = document.createElement('img');
    blur.className = 'pf-cover-blur'; blur.alt = ''; blur.setAttribute('aria-hidden', 'true');
    cover.parentNode.insertBefore(blur, cover.parentNode.querySelector('.pf-fade-bottom'));
    const sync = () => { if (blur.getAttribute('src') !== cover.getAttribute('src')) blur.src = cover.getAttribute('src') || ''; };
    sync();
    new MutationObserver(sync).observe(cover, { attributes: true, attributeFilter: ['src'] });
  }

  const LABELS = [['pfShareProfileBtn', 'Compartir perfil'], ['pfMessageBtn', 'Enviar mensaje'], ['pfCardBtn', 'Tarjeta de perfil']];
  function labelButtons() {
    LABELS.forEach(([id, l]) => { const b = document.getElementById(id); if (b && b.title !== l) { b.setAttribute('aria-label', l); b.title = l; } });
  }
  const actions = document.getElementById('pfActions');
  if (actions) new MutationObserver(labelButtons).observe(actions, { childList: true });

  function decorate(username) {
    const u = (typeof usersData !== 'undefined') ? usersData[username] : null;
    const name = document.getElementById('pfDisplayName');
    if (!u || !name) return;
    name.parentNode.querySelectorAll('.pf-handle, .pf-tags').forEach((e) => e.remove());
    const h = document.createElement('div');
    h.className = 'pf-handle'; h.textContent = '@' + username;
    name.insertAdjacentElement('afterend', h);
    const it = (u.info || []).find((i) => /inter/i.test(i.label));
    if (it) {
      const tags = String(it.value).split(/,|\sy\s/).map((s) => s.trim()).filter(Boolean).slice(0, 3);
      if (tags.length) {
        const d = document.createElement('div');
        d.className = 'pf-tags';
        d.innerHTML = tags.map((x) => '<span>#' + esc(x.replace(/\s+/g, '')) + '</span>').join('');
        h.insertAdjacentElement('afterend', d);
      }
    }
    labelButtons();
  }
  if (typeof window.openProfile === 'function') {
    const _open = window.openProfile;
    window.openProfile = function (username) { const r = _open.apply(this, arguments); try { decorate(username); } catch (e) {} return r; };
  }
})();
