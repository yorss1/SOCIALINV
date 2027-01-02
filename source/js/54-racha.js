/* SOCIALINV · 54 — Rachas con Duke y opciones del chat (v1.5.0). Apodo, fijado y tamaño de letra se guardan en este dispositivo. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const win = $('chatWindow'), title = $('chatWindowUsername'), panel = $('chatSettingsPanel'), list = $('chatMessages');
  if (!win || !title || !panel || typeof conversations === 'undefined') return;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const load = () => { try { return JSON.parse(localStorage.getItem('sv_chat_extra_v1')) || {}; } catch (e) { return {}; } };
  let data = load(), user = '';
  const save = () => { try { localStorage.setItem('sv_chat_extra_v1', JSON.stringify(data)); } catch (e) { /* sin espacio */ } };
  const of = (u) => data[(typeof myUsername === 'string' ? myUsername : '') + '|' + u] || (data[(typeof myUsername === 'string' ? myUsername : '') + '|' + u] = { days: [] });

  /* ---------- Base de datos (migracion43.sql). Sin backend o sin conexión se usa la copia del teléfono ---------- */
  const B = window.SvBackend; let remote = {}, asked = 0;
  async function sync(force) {
    if (!B || !B.enabled || (!force && Date.now() - asked < 8000)) return;
    asked = Date.now();
    try {
      const { data: rows, error } = await B.client.rpc('get_chat_state'); if (error || !rows) return;
      remote = {}; const me = (await B.session()).user.id;
      for (const x of rows) {
        remote[x.username] = x; const r = of(x.username), empty = !x.nickname && !x.pinned && !x.text_size;
        if (empty && !r.synced && (r.nick || r.pin || r.size)) push(x.username);   // sube una vez lo guardado antes
        else { r.nick = x.nickname || ''; r.pin = x.pinned; r.size = x.text_size; }
        r.synced = me;
      }
      save(); paint();
    } catch (e) { /* se reintenta en el siguiente cambio */ }
  }
  async function push(u) {
    const x = remote[u], r = of(u); if (!x) return;
    try { const s = await B.session(); await B.client.from('chat_prefs').upsert({ user_id: s.user.id, conversation_id: x.conversation_id, nickname: r.nick || null, pinned: !!r.pin, text_size: r.size || '' }); } catch (e) { /* queda en el teléfono */ }
  }

  /* ---------- Racha: días seguidos en los que escribieron las dos personas ---------- */
  const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const num = (d) => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
  function dayOf(m) {
    if (m.createdAt) return num(new Date(m.createdAt));
    const x = /(\d{1,2}) (\w{3})/.exec(m.fullTime || ''); if (!x || MES.indexOf(x[2]) < 0) return null;
    const now = new Date(), d = new Date(now.getFullYear(), MES.indexOf(x[2]), +x[1]); if (d > now) d.setFullYear(d.getFullYear() - 1);
    return num(d);
  }
  function streak(u) {
    if (remote[u]) return { n: remote[u].days, done: remote[u].done };
    const who = {}, rec = of(u), days = new Set(rec.days), today = num(new Date());
    (conversations[u] || []).forEach((m) => { const d = dayOf(m); if (d != null) who[d] = (who[d] || 0) | (m.from === myUsername ? 1 : 2); });
    Object.keys(who).forEach((d) => { if (who[d] === 3) days.add(+d); });
    if (days.size !== rec.days.length) { rec.days = Array.from(days).sort((a, b) => a - b).slice(-400); save(); }
    let d = days.has(today) ? today : today - 1, n = 0; while (days.has(d)) { n++; d--; }
    return { n, done: days.has(today) };
  }
  const STAGES = [[0, 'sleep', 'Duke duerme'], [1, 'peek', 'Duke se asoma'], [3, 'box', 'Duke en su caja'], [7, 'curious', 'Duke curioso'], [30, 'loaf', 'Duke feliz']];
  const stage = (n) => STAGES.filter((s) => n >= s[0]).pop();
  const FIRE = '<svg viewBox="0 0 24 24"><path d="M12 2c1 4 7 7 7 13a7 7 0 01-14 0c0-3 2-5 3-6 0 2 1 3 2 3 2-3 1-7 2-10z"/></svg>';
  function card(u) {
    const s = streak(u), st = stage(s.n), next = STAGES.find((x) => x[0] > s.n), c = el('div', 'rc-card');
    const art = el('div', 'rc-duke rc-' + st[1]); if (window.SvDuke) art.innerHTML = window.SvDuke.art(st[1], 150, st[2]);
    const head = el('b', 'rc-num'); head.innerHTML = FIRE; head.append(s.n + (s.n === 1 ? ' día' : ' días'));
    const bar = el('div', 'rc-bar'), fill = el('i'); fill.style.width = next ? Math.round((s.n - st[0]) / (next[0] - st[0]) * 100) + '%' : '100%'; bar.appendChild(fill);
    c.append(art, head, el('span', '', st[2]), bar, el('small', '', (s.done ? 'Racha de hoy completa.' : s.n ? 'Escríbanse hoy los dos para no perderla.' : 'Escríbanse hoy los dos para empezar.') + (next ? ' Siguiente Duke: día ' + next[0] + '.' : '')));
    return c;
  }
  const badge = (u) => { const s = streak(u); if (!s.n) return null; const b = el('span', 'rc-badge' + (s.done ? '' : ' risk')); b.innerHTML = FIRE; b.append(String(s.n)); return b; };
  function sheet() {
    const back = el('div', 'rc-back'), box = card(user); box.classList.add('rc-sheet'); back.appendChild(box);
    back.onclick = (e) => { if (e.target === back) { back.classList.add('out'); setTimeout(() => back.remove(), 200); } };
    document.body.appendChild(back);
  }

  /* ---------- Pintado ---------- */
  const watch = [];
  function paint() {
    watch.forEach((o) => o[0].disconnect());
    const shown = title.textContent.trim();
    if (shown && shown !== (user && of(user).nick)) user = shown;
    if (user) {
      const r = of(user); if (title.textContent !== (r.nick || user)) title.textContent = r.nick || user;
      const old = title.parentElement.querySelector('.rc-badge'); if (old) old.remove();
      const b = badge(user); if (b) { b.onclick = (e) => { e.stopPropagation(); sheet(); }; title.after(b); }
      win.dataset.size = r.size || '';
    }
    const items = Array.from(document.querySelectorAll('.chat-list-item'));
    items.forEach((it) => {
      const n = it.querySelector('.cl-username'); if (!n) return;
      if (!it.dataset.u) it.dataset.u = n.textContent.trim();
      const r = of(it.dataset.u), label = r.nick || it.dataset.u; if (n.textContent !== label) n.textContent = label;
      const old = n.parentElement.querySelector('.rc-badge'); if (old) old.remove();
      const b = badge(it.dataset.u); if (b) n.after(b);
      it.classList.toggle('rc-pinned', !!r.pin);
    });
    items.filter((it) => of(it.dataset.u || '').pin).reverse().forEach((it) => { if (it.parentElement.firstElementChild !== it) it.parentElement.prepend(it); });
    watch.forEach((o) => o[0].observe(o[1], o[2]));
  }
  let wait = 0; const later = () => { cancelAnimationFrame(wait); wait = requestAnimationFrame(paint); sync(); setTimeout(() => sync(), 9000); };
  [[title, { childList: true, characterData: true, subtree: true }], [list, { childList: true }], [document.body, { childList: true, subtree: true }]].forEach((t) => {
    if (t[0] === document.body) { const host = document.querySelector('.chat-list-item'); t[0] = (host && host.parentElement) || $('chatList') || document.body; }
    const o = new MutationObserver(later); o.observe(t[0], t[1]); watch.push([o, t[0], t[1]]);
  });

  /* ---------- Ajustes del chat ---------- */
  const box = el('div', 'rc-opts'); const anchor = $('cspClearChat');
  let top = $('cspName'); while (top && top.parentElement !== panel) top = top.parentElement;
  if (top) top.after(box); else if (anchor) anchor.before(box);
  const row = (label, sub, fn) => { const b = el('button', 'rc-row'); b.type = 'button'; b.append(el('b', '', label), el('small', '', sub)); b.onclick = fn; box.appendChild(b); return b; };
  function options() {
    if (!user) return; box.textContent = ''; const r = of(user); if ($('cspName')) $('cspName').textContent = r.nick || user;
    box.appendChild(card(user));
    const nick = el('input', 'rc-nick'); nick.value = r.nick || ''; nick.maxLength = 30; nick.placeholder = 'Apodo para ' + user; nick.setAttribute('aria-label', 'Apodo');
    nick.onchange = () => { r.nick = nick.value.trim(); save(); push(user); title.textContent = r.nick || user; paint(); options(); };
    box.appendChild(nick);
    row(r.pin ? 'Quitar de fijados' : 'Fijar chat', 'Se queda arriba en tu lista', () => { r.pin = !r.pin; save(); push(user); paint(); options(); if (!r.pin && window.svRenderChatList) window.svRenderChatList(); });
    const sizes = ['', 'grande', 'chica'], names = { '': 'Normal', grande: 'Grande', chica: 'Pequeña' };
    row('Tamaño de letra', names[r.size || ''], () => { r.size = sizes[(sizes.indexOf(r.size || '') + 1) % 3]; save(); push(user); paint(); options(); });
    const media = (conversations[user] || []).filter((m) => m.kind === 'image' && m.url && !m.deleted);
    row('Fotos compartidas', media.length + (media.length === 1 ? ' foto' : ' fotos'), () => {
      const old = box.querySelector('.rc-media'); if (old) { old.remove(); return; }
      const g = el('div', 'rc-media'); media.slice(-30).reverse().forEach((m) => { const i = el('img'); i.src = m.url; i.alt = ''; g.appendChild(i); });
      if (!media.length) g.appendChild(el('small', '', 'Todavía no hay fotos')); box.appendChild(g);
    });
  }
  new MutationObserver(() => { if (panel.classList.contains('open') && !box.contains(document.activeElement)) options(); }).observe(panel, { attributes: true, attributeFilter: ['class'] });
  paint(); sync(true);
  if (B && B.onAuth) B.onAuth(() => { remote = {}; sync(true); });
})();
