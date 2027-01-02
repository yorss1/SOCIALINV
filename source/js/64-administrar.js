/* v1.23 · Administrar grupos y eventos: nombre, portada, administradores, silenciar, expulsar y vetar (migracion53). */
(function () {
  'use strict';
  const B = window.SvBackend;
  if (!B || !B.enabled) return;
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; if (tag === 'button') e.type = 'button'; return e; };
  const say = (t) => { if (typeof showAppToast === 'function') showAppToast(t); };
  const ok = (r) => { if (r.error) throw new Error(r.error.message); return r.data; };
  const rpc = async (n, a) => ok(await B.client.rpc(n, a));
  const uid = async () => (await B.session()).user.id;
  let gid = null, eid = null;
  document.addEventListener('click', (e) => {
    const g = e.target.closest('#communitiesView .cm-item[data-id]'); if (g) gid = g.dataset.id;
    const v = e.target.closest('#eventsView .cm-item[data-id]'); if (v) eid = v.dataset.id;
  }, true);

  function sheet(title) {
    const v = el('div', 'gr-chat sv-manage'), bar = el('div', 'gr-bar'), back = el('button', 'pp-back', '‹'), body = el('div', 'sv-mbody');
    back.setAttribute('aria-label', 'Volver'); back.onclick = () => v.remove();
    bar.append(back, el('b', '', title)); v.append(bar, body); document.body.appendChild(v);
    return { v, body };
  }
  const field = (body, label, value, type, max) => {
    const l = el('label', 'sv-mfield'), i = el(type === 'area' ? 'textarea' : 'input'); if (type && type !== 'area') i.type = type; if (max) i.maxLength = max; i.value = value || '';
    l.append(el('span', '', label), i); body.appendChild(l); return i;
  };
  const button = (parent, label, fn, cls) => {
    const b = el('button', cls || 'cm-mini', label);
    b.onclick = async () => { b.disabled = true; try { await fn(b); } catch (e) { say(e.message); } b.disabled = false; };
    parent.appendChild(b); return b;
  };
  async function cover(input) {
    const f = input.files[0]; if (!f) return null;
    return B.upload('covers', await B.compressImage(f, { max: 1600 }));
  }
  function person(list, name, note, actions) {
    const row = el('div', 'sv-mrow'), who = el('div'), acts = el('div', 'sv-macts');
    who.append(el('b', '', '@' + name), el('small', '', note)); row.append(who, acts); list.appendChild(row);
    actions.forEach(([label, fn]) => button(acts, label, fn, 'cm-mini cm-mini-o'));
  }

  /* ---------- Grupo ---------- */
  async function group(id) {
    const c = ok(await B.client.from('communities').select('*').eq('id', id).single());
    const { body, v } = sheet('Administrar grupo');
    const name = field(body, 'Nombre', c.name, 'text', 60), desc = field(body, 'Descripción', c.description, 'area', 500), pic = field(body, 'Foto de portada', '', 'file');
    pic.accept = 'image/*';
    const priv = el('label', 'sv-mcheck'), check = el('input'); check.type = 'checkbox'; check.checked = c.is_private; priv.append(check, el('span', '', 'Grupo privado')); body.appendChild(priv);
    button(body, 'Guardar cambios', async () => {
      if (name.value.trim().length < 3) throw new Error('El nombre debe tener al menos 3 letras');
      const change = { name: name.value.trim(), description: desc.value.trim(), is_private: check.checked }, url = await cover(pic);
      if (url) change.cover_url = url;
      ok(await B.client.from('communities').update(change).eq('id', id).select().single());
      say('Grupo actualizado');
      const head = document.querySelector('#communitiesView .gr-head');
      if (head) { head.querySelector('h2').textContent = change.name; if (url) head.querySelector('.ev-cover').src = url; }
    }, 'sv-mmain');
    const list = el('div'); body.appendChild(list);
    let owner = false;
    const paint = async () => {
      const d = await rpc('group_people', { cid: id }); list.textContent = ''; owner = d.me === 'owner';
      const me = await uid(), act = (p, action, hours) => async () => { await rpc('group_action', { cid: id, who: p.id, action, hours: hours || 24 }); await paint(); };
      list.appendChild(el('h3', '', 'Miembros (' + d.members.length + ')'));
      d.members.forEach((p) => {
        const role = p.role === 'owner' ? 'Propietario' : p.role === 'admin' ? 'Administrador' : 'Miembro', acts = [];
        if (p.id !== me && p.role !== 'owner' && (owner || p.role === 'member')) {
          if (owner) acts.push(p.role === 'admin' ? ['Quitar admin', act(p, 'member')] : ['Hacer admin', act(p, 'admin')]);
          acts.push(p.muted ? ['Quitar silencio', act(p, 'unmute')] : ['Silenciar 1 día', act(p, 'mute', 24)]);
          if (!p.muted) acts.push(['Silenciar 7 días', act(p, 'mute', 168)]);
          acts.push(['Expulsar', async () => { if (confirm('¿Expulsar a @' + p.username + '?')) await act(p, 'kick')(); }]);
          acts.push(['Vetar', async () => { if (confirm('¿Vetar a @' + p.username + '? No podrá volver a entrar.')) await act(p, 'ban')(); }]);
        }
        person(list, p.username, role + (p.muted ? ' · silenciado' : ''), acts);
      });
      if (d.banned.length) { list.appendChild(el('h3', '', 'Vetados')); d.banned.forEach((p) => person(list, p.username, 'No puede entrar', [['Quitar veto', act(p, 'unban')]])); }
    };
    await paint();
    if (owner) button(body, 'Eliminar grupo', async () => {
      if (!confirm('¿Eliminar el grupo y todo lo que tiene? No se puede deshacer.')) return;
      ok(await B.client.from('communities').delete().eq('id', id)); v.remove(); say('Grupo eliminado');
      const back = document.querySelector('#communitiesView .cm-back'); if (back) back.click();
    }, 'sv-mdanger');
  }

  /* ---------- Evento ---------- */
  async function event(id) {
    const ev = ok(await B.client.from('events').select('*').eq('id', id).single());
    const { body, v } = sheet('Administrar evento');
    const local = (iso) => { const d = new Date(iso); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
    const title = field(body, 'Nombre', ev.title, 'text', 80), when = field(body, 'Fecha y hora', local(ev.starts_at), 'datetime-local'),
      place = field(body, 'Lugar', ev.location, 'text', 120), desc = field(body, 'Descripción', ev.description, 'area', 1000), pic = field(body, 'Foto de portada', '', 'file');
    pic.accept = 'image/*';
    button(body, 'Guardar cambios', async () => {
      if (title.value.trim().length < 3 || !when.value) throw new Error('Falta el nombre o la fecha');
      const change = { title: title.value.trim(), location: place.value.trim() || null, description: desc.value.trim(), starts_at: new Date(when.value).toISOString() }, url = await cover(pic);
      if (url) change.cover_url = url;
      ok(await B.client.from('events').update(change).eq('id', id).select().single());
      say('Evento actualizado'); const back = document.querySelector('#eventsView .cm-back'); v.remove(); if (back) back.click();
    }, 'sv-mmain');
    const list = el('div'); body.appendChild(list);
    const paint = async () => {
      const d = await rpc('event_people', { eid: id }), me = await uid(); list.textContent = '';
      const act = (p, action) => async () => { await rpc('event_action', { eid: id, who: p.id, action }); await paint(); };
      list.appendChild(el('h3', '', 'Apuntados (' + d.people.length + ')'));
      d.people.forEach((p) => {
        const acts = [];
        if (p.id !== me && p.id !== ev.creator_id && (d.owner || !p.admin)) {
          if (d.owner) acts.push(p.admin ? ['Quitar admin', act(p, 'member')] : ['Hacer admin', act(p, 'admin')]);
          acts.push(['Quitar', act(p, 'kick')], ['Vetar', act(p, 'ban')]);
        }
        person(list, p.username, (p.admin || p.id === ev.creator_id ? 'Organiza · ' : '') + (p.status === 'going' ? 'Va' : 'Le interesa'), acts);
      });
      if (d.banned.length) { list.appendChild(el('h3', '', 'Vetados')); d.banned.forEach((p) => person(list, p.username, 'No puede apuntarse', [['Quitar veto', act(p, 'unban')]])); }
    };
    await paint();
  }

  /* ---------- Botones «Administrar» y portada ---------- */
  async function decorateGroup(head, id) {
    try {
      const c = ok(await B.client.from('communities').select('cover_url').eq('id', id).maybeSingle());
      if (c && c.cover_url) head.querySelector('.ev-cover').src = c.cover_url;
      const role = await rpc('community_role', { cid: id, who: await uid() });
      if ((role === 'owner' || role === 'admin') && head.isConnected) {
        const b = el('button', 'sv-mmain sv-mopen', 'Administrar grupo'); b.onclick = () => group(id).catch((e) => say(e.message)); head.appendChild(b);
      }
    } catch (e) { /* sin migracion53 o sin red: la pantalla queda como antes */ }
  }
  async function decorateEvent(head, id) {
    try {
      if (!(await rpc('is_event_admin', { eid: id })) || !head.isConnected) return;
      const b = el('button', 'sv-mmain sv-mopen', 'Administrar evento'); b.onclick = () => event(id).catch((e) => say(e.message)); head.appendChild(b);
    } catch (e) { /* sin migracion53 */ }
  }
  new MutationObserver(() => {
    const g = document.querySelector('#communitiesView .gr-head:not([data-adm])'); if (g && gid) { g.dataset.adm = '1'; decorateGroup(g, gid); }
    const v = document.querySelector('#eventsView .ev-head:not([data-adm])'); if (v && eid) { v.dataset.adm = '1'; decorateEvent(v, eid); }
  }).observe(document.body, { childList: true, subtree: true });

  /* Los administradores pueden borrar publicaciones del grupo: pulsación larga sobre la publicación */
  let timer = 0;
  document.addEventListener('pointerdown', (e) => {
    const post = e.target.closest && e.target.closest('#communitiesView .post[data-post-id]');
    if (!post || !document.querySelector('#communitiesView .sv-mopen') || e.target.closest('button, a, .post-action')) return;
    timer = setTimeout(async () => {
      if (!confirm('¿Borrar esta publicación del grupo?')) return;
      try { await rpc('group_remove_post', { pid: post.dataset.postId }); post.remove(); } catch (err) { say(err.message); }
    }, 700);
  });
  ['pointerup', 'pointercancel', 'pointermove'].forEach((t) => document.addEventListener(t, (e) => { if (t !== 'pointermove' || Math.abs(e.movementY) > 3) clearTimeout(timer); }, { passive: true }));

  const css = el('style');
  css.textContent = '.sv-manage{position:fixed;inset:0;z-index:399500;display:flex;flex-direction:column;background:var(--rd-bg,#fff);color:var(--rd-ink,#000);padding-top:var(--sv-top,env(safe-area-inset-top))}html[data-sv-mode="dark"] .sv-manage{--rd-bg:#000;--rd-ink:#fff;--rd-soft:#1c1c1c}.sv-mbody{flex:1;overflow-y:auto;padding:12px 18px calc(var(--sv-bottom,0px) + 28px)}.sv-mbody h3{font-size:15px;margin:20px 0 6px}' +
    '.sv-mfield{display:block;margin:0 0 12px}.sv-mfield span{display:block;font-weight:700;font-size:13px;margin-bottom:5px}' +
    '.sv-mfield input,.sv-mfield textarea{box-sizing:border-box;width:100%;font:inherit;color:inherit;background:transparent;border:1px solid rgba(128,128,128,.35);border-radius:14px;padding:11px 12px}' +
    '.sv-mcheck{display:flex;gap:8px;margin:0 0 12px}.sv-mmain,.sv-mdanger{display:block;width:100%;border:0;border-radius:24px;padding:13px;margin:10px 0;font:800 14px inherit;background:var(--rd-ink,#000);color:var(--rd-bg,#fff)}' +
    '.sv-mdanger{background:var(--nu-like);color:#fff;margin-top:24px}.sv-mrow{padding:10px 0;border-bottom:1px solid rgba(128,128,128,.2)}.sv-mrow small{display:block;opacity:.6}.sv-macts{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}';
  document.head.appendChild(css);
})();
