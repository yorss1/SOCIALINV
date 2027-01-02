/* SOCIALINV · 57 — v1.10.0: perfil de grupo completo, chat de grupo, eventos del grupo e iconos. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id), B = window.SvBackend;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; if (tag === 'button') e.type = 'button'; return e; };
  const I = { chat: '<path d="M4 5h16v12H10l-5 4v-4H4z"/>', sala: '<rect x="3" y="6" width="12" height="12" rx="2"/><path d="M15 10l6-3v10l-6-3z"/>', inv: '<circle cx="9" cy="8" r="4"/><path d="M2 21c0-9 14-9 14 0M19 8v6M16 11h6"/>', bell: '<path d="M6 17V10a6 6 0 0112 0v7l2 1H4zM10 21h4"/>', time: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-9 16-9 16 0"/>', mus: '<path d="M9 18V5l10-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="16" cy="16" r="3"/>' };
  const icon = (n) => { const i = el('i', 'gr-ic'); i.innerHTML = '<svg viewBox="0 0 24 24">' + I[n] + '</svg>'; return i; };
  const say = (t) => { if (window.showAppToast) window.showAppToast(t); };
  const ok = (r) => { if (r.error) throw r.error; return r.data; };
  const uid = async () => (await B.session()).user.id;

  /* Iconos en crear pulso y en el detalle del evento; tu foto junto a la visibilidad */
  const music = $('composerMusicBtn'); if (music) music.prepend(icon('mus'));
  const vis = document.querySelector('#composer .composer-vis-label');
  const me = async () => { try { const p = await B.myProfile(); if (p && vis && !vis.querySelector('img')) { const img = el('img', 'gr-me'); img.src = p.avatar_url || 'source/imgs/hs-musica.webp'; img.alt = ''; vis.textContent = ''; vis.append(img, el('b', '', p.username || 'Tú')); } } catch (e) { /* sin sesión */ } };
  if (B && B.enabled) { if (B.onAuth) B.onAuth(me); me(); }

  let gid = null, live = null;
  document.addEventListener('click', (e) => { const i = e.target.closest('#communitiesView .cm-item[data-id]'); if (i) gid = i.dataset.id; }, true);

  async function chat(id, name) {
    const v = el('div', 'gr-chat'), bar = el('div', 'gr-bar'), back = el('button', 'pp-back', '‹'), msgs = el('div', 'gr-msgs'), foot = el('div', 'gr-bar'), input = el('input'), send = el('button', 'gr-send', 'Enviar');
    input.placeholder = 'Mensaje…'; input.maxLength = 2000; bar.append(back, el('b', '', name)); foot.append(input, send); v.append(bar, msgs, foot); document.body.appendChild(v);
    let my = null, timer = 0;
    const paint = async () => {
      try {
        const rows = ok(await B.client.from('community_messages').select('body,sender_id,sender:profiles(username)').eq('community_id', id).order('created_at', { ascending: false }).limit(100)).reverse();
        msgs.textContent = ''; rows.forEach((m) => { const mine = m.sender_id === my, b = el('div', mine ? 'mine' : ''); if (!mine) b.appendChild(el('small', '', (m.sender && m.sender.username) || '')); b.appendChild(el('span', '', m.body)); msgs.appendChild(b); }); msgs.scrollTop = msgs.scrollHeight;
      } catch (e) { msgs.textContent = 'No se pudo cargar el chat'; }
    };
    const shut = () => { clearInterval(timer); v.remove(); };
    back.onclick = shut;
    send.onclick = async () => { const body = input.value.trim(); if (!body) return; input.value = ''; try { ok(await B.client.from('community_messages').insert({ community_id: id, sender_id: my, body })); paint(); } catch (e) { input.value = body; say('No se pudo enviar'); } };
    input.onkeydown = (e) => { if (e.key === 'Enter') send.click(); };
    my = await uid(); await paint(); timer = setInterval(() => { if (v.isConnected) paint(); else clearInterval(timer); }, 4000);
  }

  async function build(head) {
    const id = gid, name = head.querySelector('h2').textContent;
    let mine = null;
    try { mine = ok(await B.client.from('community_members').select('status,muted').eq('community_id', id).eq('user_id', await uid()).maybeSingle()); } catch (e) { /* aún sin migración */ }
    if (!head.isConnected) return;
    const member = !!mine && mine.status === 'active', acts = el('div', 'rd-acts');
    const act = (n, label, fn) => { const b = el('button'); b.append(icon(n), document.createTextNode(label)); b.onclick = () => fn(b); acts.appendChild(b); };
    if (member) {
      act('chat', 'Chat', () => chat(id, name));
      act('sala', 'Sala', () => (window.svRooms && window.svRooms.available ? window.svRooms.create() : say('Las salas no están disponibles')));
      act('inv', 'Invitar', () => {
        if (head.querySelector('.gr-invite')) return;
        const row = el('div', 'gr-invite'), i = el('input'), b = el('button', 'gr-send', 'Añadir'); i.placeholder = '@usuario'; row.append(i, b); acts.after(row);
        b.onclick = async () => { try { ok(await B.client.rpc('invite_to_community', { cid: id, uname: i.value })); say('Añadido al grupo'); row.remove(); } catch (e) { say(e.message || 'No se pudo invitar'); } };
      });
      act('bell', mine.muted ? 'Activar' : 'Silenciar', async (b) => { try { ok(await B.client.rpc('set_community_muted', { cid: id, m: !mine.muted })); mine.muted = !mine.muted; b.lastChild.textContent = mine.muted ? 'Activar' : 'Silenciar'; muted[id] = mine.muted; } catch (e) { say('No se pudo cambiar'); } });
    }
    const tabs = el('div', 'cm-tabs'), pane = el('div', 'gr-pane');
    const posts = () => Array.from(head.parentElement.children).filter((x) => x !== head && x !== tabs && x !== pane);
    const show = async (t, b) => {
      tabs.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      posts().forEach((x) => x.classList.toggle('rd-hide', t !== 'p')); pane.textContent = ''; if (t === 'p') return;
      try {
        if (t === 'm') ok(await B.client.from('community_members').select('role,u:profiles(username)').eq('community_id', id).eq('status', 'active').limit(100)).forEach((r) => { const c = el('div', 'rc-row'); c.append(el('b', '', (r.u && r.u.username) || ''), el('small', '', r.role === 'owner' ? 'Dueño' : r.role === 'admin' ? 'Admin' : 'Miembro')); pane.appendChild(c); });
        else ok(await B.client.from('events').select('title,location,starts_at').eq('community_id', id).order('starts_at').limit(50)).forEach((v) => { const c = el('div', 'rc-row'); c.append(el('b', '', v.title), el('small', '', new Date(v.starts_at).toLocaleString('es') + (v.location ? ' · ' + v.location : ''))); pane.appendChild(c); });
        if (!pane.firstChild) pane.appendChild(el('p', 'cm-empty', t === 'm' ? 'Sin miembros visibles' : 'Este grupo no tiene eventos'));
      } catch (e) { pane.textContent = 'No se pudo cargar'; }
    };
    [['p', 'Publicaciones'], ['m', 'Miembros'], ['e', 'Eventos']].forEach(([t, label], n) => { const b = el('button', 'cm-tab' + (n ? '' : ' on'), label); b.onclick = () => show(t, b); tabs.appendChild(b); });
    head.append(acts); head.after(tabs, pane);
  }

  /* Elegir grupo al crear un evento */
  async function pick(place) {
    const sel = el('select'); sel.id = 'evGroup'; sel.appendChild(new Option('Sin grupo', '')); place.after(sel);
    try { ok(await B.client.from('community_members').select('c:communities(id,name)').eq('user_id', await uid()).eq('status', 'active')).forEach((r) => { if (r.c) sel.appendChild(new Option(r.c.name, r.c.id)); }); } catch (e) { /* queda «Sin grupo» */ }
  }
  if (B && B.enabled && B.createEvent) {
    const create = B.createEvent.bind(B);
    try { B.createEvent = async (data) => { const g = $('evGroup') && $('evGroup').value, ev = await create(data); if (g) { try { ok(await B.client.from('events').update({ community_id: g }).eq('id', ev.id)); } catch (e) { say('El evento se creó sin grupo'); } } return ev; }; } catch (e) { /* objeto de solo lectura */ }
  }

  new MutationObserver(() => {
    const head = document.querySelector('#communitiesView .gr-head:not([data-ready])'); if (head && gid && B && B.enabled) { head.dataset.ready = '1'; build(head); }
    const place = $('evPlace'); if (place && !$('evGroup') && B && B.enabled) pick(place);
    document.querySelectorAll('.ev-head .cm-meta:not([data-ic])').forEach((m, n) => { m.dataset.ic = '1'; m.prepend(icon(n ? 'user' : 'time')); });
  }).observe(document.body, { childList: true, subtree: true });

  /* Aviso de mensajes de grupo (salvo silenciados) */
  const muted = {};
  async function listen() {
    if (live || !B.client.channel) return;
    try {
      const my = await uid(); ok(await B.client.from('community_members').select('community_id,muted').eq('user_id', my)).forEach((r) => { muted[r.community_id] = r.muted; });
      live = B.client.channel('grupos').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'community_messages' }, (p) => { const m = p.new; if (m.sender_id !== my && !muted[m.community_id] && !document.querySelector('.gr-chat')) say('Nuevo mensaje en un grupo'); }).subscribe();
    } catch (e) { live = null; }
  }
  if (B && B.enabled) { if (B.onAuth) B.onAuth(listen); listen(); }
})();
