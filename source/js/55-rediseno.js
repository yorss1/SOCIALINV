/* SOCIALINV · 55 — v1.7.0: filtros de notificaciones y acciones rápidas en ajustes del chat. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  let filter = 'Todo';
  const kind = (t) => /mencion|coment|respond/i.test(t) ? 'Menciones' : /sigu|solicit/i.test(t) ? 'Seguidores' : 'Actividad';
  function pills() {
    const read = $('notifReadAll'); if (!read) return;
    const head = read.parentElement, sheet = head.parentElement, list = sheet.querySelector('.sv-list'); if (!list) return;
    if (!sheet.querySelector('.rd-pills')) {
      const bar = document.createElement('div'); bar.className = 'rd-pills';
      ['Todo', 'Menciones', 'Seguidores', 'Actividad'].forEach((n) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = n; b.onclick = () => { filter = n; pills(); }; bar.appendChild(b); });
      head.after(bar);
    }
    sheet.querySelectorAll('.rd-pills button').forEach((b) => b.classList.toggle('on', b.textContent === filter));
    list.querySelectorAll('.sv-item').forEach((i) => i.classList.toggle('rd-hide', filter !== 'Todo' && kind(i.textContent) !== filter));
  }
  new MutationObserver((ms) => { if (ms.some((m) => m.target.closest && m.target.closest('.sv-sheet, body > *') && $('notifReadAll'))) pills(); }).observe(document.body, { childList: true, subtree: true });

  /* Ajustes del chat: Perfil, Llamar, Video, Buscar */
  const panel = $('chatSettingsPanel'), name = $('cspName');
  if (!panel || !name) return;
  let top = name; while (top.parentElement && top.parentElement !== panel) top = top.parentElement;
  const acts = document.createElement('div'); acts.className = 'rd-acts';
  const add = (label, path, fn) => { const b = document.createElement('button'); b.type = 'button'; b.innerHTML = '<i><svg viewBox="0 0 24 24">' + path + '</svg></i>'; b.append(label); b.onclick = fn; acts.appendChild(b); };
  const shut = (then) => { if (window.closeTopNavView) window.closeTopNavView(); setTimeout(then, 120); };
  if (window.openUserProfile) add('Perfil', '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-9 16-9 16 0"/>', () => { const u = ($('chatWindowUsername').closest('.cwh-info') || {}).parentElement; shut(() => (u && u.querySelector('img') ? u.querySelector('img').click() : null)); });
  add('Llamar', '<path d="M5 4h4l2 5-3 2c1 3 3 5 6 6l2-3 5 2v4c-9 1-17-7-16-16z"/>', () => $('cspCallOpt').click());
  add('Video', '<rect x="3" y="6" width="12" height="12" rx="2"/><path d="M15 10l6-3v10l-6-3z"/>', () => $('cspVideoOpt').click());
  add('Buscar', '<circle cx="11" cy="11" r="6"/><path d="M16 16l4 4"/>', () => shut(() => $('chatSearchBtn').click()));
  top.after(acts);
})();
