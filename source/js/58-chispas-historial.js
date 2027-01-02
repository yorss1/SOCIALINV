/* SOCIALINV · 58 — Historial de chispas (v1.13.0): tus chispas de más de 24 h. Solo tú las ves. */
(function () {
  'use strict';
  const B = window.SvBackend;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; if (tag === 'button') e.type = 'button'; return e; };
  const say = (t) => { if (window.showAppToast) window.showAppToast(t); };
  const fmt = (d, o) => new Intl.DateTimeFormat('es', o).format(new Date(d));
  const ICON = '<svg viewBox="0 0 24 24"><path d="M7 4.5 8.200 3.300a2 2 0 0 1 1.700-.3l8.600 2.3a2 2 0 0 1 1.400 2.400l-2.200 8.300"/><rect x="3.500" y="6.500" width="12" height="15" rx="2.500"/><path d="M7 14.500a2.800 2.800 0 1 0 1-2.600M7 10v2.500h2.500"/></svg>';
  /* cada pantalla se apila en la navegación: el botón «atrás» del teléfono también la cierra */
  function layer(cls, label) {
    const v = el('div', cls); v.setAttribute('role', 'dialog'); v.setAttribute('aria-modal', 'true'); v.setAttribute('aria-label', label);
    const shut = () => v.remove();
    v.close = () => { if (window.closeTopNavView) window.closeTopNavView(); else shut(); };
    document.body.appendChild(v); if (window.pushNavView) window.pushNavView(shut); return v;
  }
  function header(v, title, sub) {
    const h = el('header', 'chh-head'), back = el('button', 'chh-back', '‹'), t = el('div'); back.setAttribute('aria-label', 'Volver'); back.onclick = () => v.close();
    t.append(el('b', '', title)); if (sub) t.append(el('small', '', sub)); h.append(back, t); v.appendChild(h); return h;
  }
  function view(row, url, gone) {
    const v = layer('chh chh-view', 'Chispa del historial'); header(v, fmt(row.created_at, { day: 'numeric', month: 'long' }), fmt(row.created_at, { hour: 'numeric', minute: '2-digit' }));
    const img = el('img'); img.src = url; img.alt = row.caption || 'Chispa'; v.appendChild(img);
    if (row.caption) v.appendChild(el('p', '', row.caption));
    const del = el('button', 'chh-btn', 'Borrar del historial'); v.appendChild(del);
    del.onclick = async () => {
      if (del.dataset.sure !== '1') { del.dataset.sure = '1'; del.textContent = 'Toca otra vez para borrar'; return; }
      del.disabled = true;
      try { await B.deleteChispa(row); v.close(); gone(); say('Chispa borrada'); } catch (e) { del.disabled = false; say('No se pudo borrar'); }
    };
  }
  function open() {
    if (!(B && B.enabled)) { say('Las chispas necesitan la cuenta conectada'); return; }
    const v = layer('chh', 'Historial de chispas'); header(v, 'Historial', 'Solo tú lo ves');
    const body = el('div', 'chh-body'), more = el('button', 'chh-btn', 'Ver más'); v.appendChild(body);
    let before = null, total = 0, month = '', grid = null;
    const empty = () => {
      body.textContent = '';
      const box = el('div', 'chh-empty');
      if (window.SvDuke) box.innerHTML = window.SvDuke.empty({ pose: 'sleep', title: 'Tu historial está vacío', sub: 'Tus chispas se guardan aquí después de 24 h', compact: true });
      else box.textContent = 'Tus chispas se guardan aquí después de 24 h';
      body.appendChild(box);
    };
    const load = async () => {
      more.disabled = true;
      try {
        const rows = (await B.chispaHistory(before)) || [], urls = rows.length ? await B.chispaUrls(rows.map((r) => r.path)) : {};
        if (!v.isConnected) return;
        if (!before) body.textContent = '';
        rows.forEach((r) => {
          const m = fmt(r.created_at, { month: 'long', year: 'numeric' });
          if (m !== month) { month = m; grid = el('div', 'chh-grid'); body.append(el('h3', '', m), grid); }
          const tile = el('button', 'chh-tile'), img = el('img'); img.loading = 'lazy'; img.src = urls[r.path] || ''; img.alt = r.caption || 'Chispa';
          tile.append(img, el('span', '', fmt(r.created_at, { day: 'numeric', month: 'short' })));
          tile.onclick = () => view(r, urls[r.path] || '', () => { const g = tile.parentElement; tile.remove(); if (!g.children.length) { g.previousElementSibling.remove(); g.remove(); month = ''; } if (--total <= 0 && !more.isConnected) empty(); });
          grid.appendChild(tile);
        });
        total += rows.length; more.remove();
        if (rows.length === 60) { before = rows[rows.length - 1].created_at; body.appendChild(more); more.disabled = false; }
        if (!total) empty();
      } catch (e) {
        more.disabled = false; more.textContent = 'Reintentar';
        if (!before) { body.textContent = ''; body.appendChild(el('p', 'chh-empty', 'No se pudo cargar el historial')); }
        body.appendChild(more);
      }
    };
    more.onclick = () => { more.textContent = 'Ver más'; load(); };
    load();
  }
  /* El botón va junto a «Crear chispa», como en el diseño */
  const add = () => {
    const top = document.querySelector('.chm-top'); if (!top || top.querySelector('.chm-hist')) return !!top;
    const b = el('button', 'chm-hist'); b.setAttribute('aria-label', 'Historial de chispas'); b.innerHTML = ICON; b.onclick = open; top.prepend(b); return true;
  };
  if (!add()) { const o = new MutationObserver(() => { if (add()) o.disconnect(); }); o.observe(document.body, { childList: true }); }
})();

// Archivo: tus historias (guardadas en el servidor) y tus chispas
(function () {
  const base = window.renderArchiveGrid; let turno = 0;
  function borrar(it, celda) {   // dos toques: ✕ y «¿Borrar?»
    const b = document.createElement('button'); b.textContent = '✕'; b.setAttribute('aria-label', 'Eliminar historia');
    b.style.cssText = 'position:absolute;top:6px;right:6px;border:0;border-radius:20px;padding:5px 10px;background:#000b;color:#fff;font:inherit;font-size:12px';
    celda.style.position = 'relative';
    b.onclick = async (e) => {
      e.stopPropagation();
      if (b.textContent === '✕') { b.textContent = '¿Borrar?'; setTimeout(() => { b.textContent = '✕'; }, 3000); return; }
      b.disabled = true;
      try {
        await window.SvBackend.deleteStory(it.id, it.url); celda.remove();
        storyUsers.forEach((u) => { u.stories = u.stories.filter((x) => x.sid !== it.id); });
        for (let i = storyUsers.length - 1; i >= 0; i--) if (!storyUsers[i].stories.length) storyUsers.splice(i, 1);
        renderStoriesHeader();
      } catch (err) { b.disabled = false; if (window.showAppToast) showAppToast('No se pudo eliminar'); }
    };
    return b;
  }
  function restaurar(id, celda) {
    const b = document.createElement('button'); b.textContent = 'Restaurar';
    b.style.cssText = 'position:absolute;left:6px;bottom:6px;border:0;border-radius:20px;padding:5px 10px;background:#000b;color:#fff;font:inherit;font-size:12px';
    celda.style.position = 'relative';
    b.onclick = async (e) => {
      e.stopPropagation(); b.disabled = true;
      try { await window.SvBackend.setArchived(id, false); celda.remove(); if (window.showAppToast) showAppToast('Pulso restaurado'); }
      catch (err) { b.disabled = false; if (window.showAppToast) showAppToast('No se pudo restaurar'); }
    };
    return b;
  }
  window.renderArchiveGrid = async function (tab) {
    const n = ++turno;
    if (tab !== 'chispas' && tab !== 'stories' && !(tab === 'pulsos' && window.SvBackend && window.SvBackend.enabled)) return base(tab);
    const grid = document.getElementById('archiveGrid');
    const nota = (t) => { grid.innerHTML = `<p style="grid-column:1/-1;text-align:center;padding:32px;opacity:.6">${t}</p>`; };
    nota('Cargando…');
    try {
      let items;
      if (tab === 'stories') {
        const rows = (await window.SvBackend.myStories()) || []; if (n !== turno) return;
        items = rows.map((x) => ({ id: x.id, url: x.media_url, video: x.media_type === 'video' }));
      } else if (tab === 'pulsos') {
        const rows = (await window.SvBackend.archivedPosts()) || []; if (n !== turno) return;
        items = rows.map((x) => { const m = (x.media || [])[0]; return { post: x.id, url: m && m.url, video: m && m.type === 'video', text: x.caption }; });
      } else {
        const B = window.SvBackend, rows = (await B.chispaHistory(undefined, true)) || [], urls = rows.length ? await B.chispaUrls(rows.map((x) => x.path)) : {};
        if (n !== turno) return;
        items = rows.filter((x) => urls[x.path]).map((x) => ({ url: urls[x.path] }));
      }
      if (!items.length) return nota(tab === 'stories' ? 'Aquí aparecerán tus historias' : tab === 'pulsos' ? 'Archiva un pulso desde su menú ⋯ y aparecerá aquí' : 'Aún no tienes chispas');
      grid.replaceChildren(...items.map((it) => {
        const d = document.createElement('div'); d.className = 'settings-media-item';
        if (it.video) { const v = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'metadata', src: it.url + '#t=0.1' }); v.style.cssText = 'width:100%;height:100%;object-fit:cover'; d.appendChild(v); }
        else if (it.url) d.style.backgroundImage = `url("${it.url}")`;
        else { d.textContent = it.text || ''; d.style.cssText += 'overflow:hidden;padding:10px;font-size:13px'; }
        if (it.post) d.appendChild(restaurar(it.post, d));
        if (it.id) d.appendChild(borrar(it, d));
        return d;
      }));
    } catch (e) { console.error(e); if (n === turno) nota('No se pudo cargar el archivo'); }
  };
})();
