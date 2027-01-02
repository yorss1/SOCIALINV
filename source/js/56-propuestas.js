/* SOCIALINV · 56 — v1.8.0: sub-pantallas de ajustes, silenciar, bloquear, portada y sugerencias, eventos en el chat y recordatorios. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id), B = window.SvBackend;
  const on = () => !!(B && B.enabled);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; if (tag === 'button') e.type = 'button'; return e; };
  const say = (t) => { if (window.showAppToast) window.showAppToast(t); };
  const me = async () => (await B.session()).user.id;
  const ok = (r) => { if (r.error) throw r.error; return r.data; };
  let links = {};
  async function loadLinks() { if (!on()) return; try { links = {}; ok(await B.client.rpc('get_chat_links')).forEach((x) => { links[x.username] = x; }); } catch (e) { /* sin conexión */ } }

  /* ---------- Ajustes: Principal, Personalizar, Racha, Privacidad ---------- */
  const panel = $('chatSettingsPanel'), title = $('chatWindowUsername');
  const box = panel && panel.querySelector('.rc-opts');
  if (box) {
    const TITLES = { custom: 'Personalizar', racha: 'Racha', priv: 'Privacidad' };
    const head = el('div', 'pp-head'), back = el('button', 'pp-back', '‹'), h = el('b');
    back.setAttribute('aria-label', 'Volver'); head.append(back, h); panel.prepend(head);
    const go = (v) => { panel.dataset.v = v; h.textContent = TITLES[v] || ''; panel.scrollTop = 0; };
    back.onclick = () => go('main');
    const current = () => { const u = $('cspName').textContent; return Object.keys(links).find((k) => k === u) || title.dataset.u || u; };
    const item = (label, sub, fn) => { const b = el('button', 'rc-row pp-main'); b.append(el('b', '', label), el('small', '', sub)); b.onclick = fn; return b; };
    const arrange = () => {
      const card = box.querySelector('.rc-card'); if (!card || box.querySelector('.pp-main')) return;
      card.onclick = () => go('racha');
      box.querySelector('.rc-nick').classList.add('pp-custom');
      const rows = Array.from(box.querySelectorAll('.rc-row'));
      rows[1].classList.add('pp-custom');
      const u = current(), l = links[u];
      const mute = item(l && l.muted ? 'Activar avisos' : 'Silenciar', l && l.muted ? 'Este chat está silenciado' : 'Sin avisos de este chat en la app', async () => {
        try { ok(await B.client.from('conversation_members').update({ muted: !l.muted }).match({ conversation_id: l.conversation_id, user_id: await me() })); l.muted = !l.muted; box.textContent = ''; panel.classList.add('open'); } catch (e) { say('No se pudo cambiar'); }
      });
      card.after(item('Personalizar', 'Fondo, letra y apodo', () => go('custom')), mute);
      box.append(item('Privacidad', 'Bloquear y limpiar', () => go('priv')));
      const block = item('Bloquear', 'No podrá escribirte', null); block.className = 'rc-row pp-priv';
      block.onclick = async () => {
        if (block.dataset.sure !== '1') { block.dataset.sure = '1'; block.querySelector('b').textContent = 'Toca otra vez para bloquear'; return; }
        try { await B.block(l.user_id); say('Usuario bloqueado'); if (window.closeTopNavView) window.closeTopNavView(); } catch (e) { say('No se pudo bloquear'); }
      };
      if (l) box.append(block); else mute.remove();
    };
    new MutationObserver(arrange).observe(box, { childList: true });
    const picker = $('chatBgPicker'); if (picker) { picker.classList.add('pp-custom'); if (picker.previousElementSibling) picker.previousElementSibling.classList.add('pp-custom'); }
    if ($('cspClearChat')) $('cspClearChat').classList.add('pp-priv');
    new MutationObserver(() => { if (!panel.classList.contains('open')) go('main'); else loadLinks().then(() => { box.querySelectorAll('button.pp-main, button.pp-priv').forEach((x) => x.remove()); arrange(); }); }).observe(panel, { attributes: true, attributeFilter: ['class'] });
    go('main');
  }
  loadLinks(); if (B && B.onAuth) B.onAuth(() => loadLinks());
  /* Silenciados: no muestran avisos dentro de la app */
  const toast = window.showAppToast;
  if (toast) window.showAppToast = function (t) { if (Object.values(links).some((l) => l.muted && String(t) === 'Nuevo mensaje de ' + l.username)) return; return toast.apply(this, arguments); };

  /* ---------- Descubrir: portada y sugerencias ---------- */
  const home = $('dvHome');
  if (home) {
    const hero = el('button', 'pp-hero'), tag = el('span'); tag.append(el('b', '', 'Para ti hoy'), el('small', '', 'Mira los reels')); hero.appendChild(tag);
    hero.onclick = () => { const t = Array.from(document.querySelectorAll('#searchTabs .search-tab')).find((x) => x.textContent.trim() === 'Reels'); if (t) t.click(); };
    const sug = el('div', 'pp-sug'); home.prepend(hero, sug);
    let last = 0;
    /* v1.21: sugerencias por gustos (migracion50). Si el servidor aún no la tiene, se usan las de antes. */
    const card = (p, line, canDismiss) => {
      const c = el('div', 'pp-person'), img = el('img'), f = el('button', '', 'Seguir'); img.src = p.avatar_url || 'source/imgs/hs-collage.webp'; img.alt = '';
      f.onclick = async () => { try { ok(await B.client.from('follows').insert({ follower_id: await me(), followee_id: p.id })); f.textContent = 'Enviado'; f.disabled = true; } catch (e) { say('No se pudo seguir'); } };
      const why = el('small', '', line); why.style.cssText = 'text-align:center;max-width:100%;min-height:2.6em;overflow:hidden;line-height:1.3';
      c.append(img, el('b', '', p.username), why, f);
      if (canDismiss) {
        const x = el('button', '', '✕'); x.setAttribute('aria-label', 'No me interesa'); x.style.cssText = 'position:absolute;top:4px;right:4px;padding:4px 8px;background:transparent;color:inherit;opacity:.5';
        x.onclick = async () => { c.remove(); try { ok(await B.client.rpc('dismiss_suggestion', { p_other: p.id })); } catch (e) { say('No se pudo quitar'); } };
        c.style.position = 'relative'; c.appendChild(x);
      }
      return c;
    };
    const suggest = async () => {
      if (!on() || Date.now() - last < 30000) return; last = Date.now();
      try {
        let res = await B.client.rpc('get_recommendations'); const smart = !res.error;
        if (!smart) res = await B.client.rpc('suggest_people');
        const rows = ok(res); sug.textContent = ''; if (!rows.length) return;
        sug.appendChild(el('h3', '', 'Sugeridos'));
        const row = el('div'); sug.appendChild(row);
        rows.forEach((p) => row.appendChild(card(p, smart ? p.reason : p.common + ' en común', smart)));
      } catch (e) { last = 0; }
    };
    const again = () => { last = 0; return suggest(); };
    window.addEventListener('sv-reco-changed', again);
    window.svOnRefresh('search', again);
    new MutationObserver(suggest).observe($('searchView'), { attributes: true });
    /* Descubrir rehace esta zona cada vez que se abre: las sugerencias se vuelven a poner arriba (antes se perdían) */
    new MutationObserver(() => { if (!home.contains(sug)) home.prepend(sug); }).observe(home, { childList: true });
    if (B && B.onAuth) B.onAuth(() => { last = 0; suggest(); });
  }

  /* ---------- Eventos: tarjeta dentro del chat ---------- */
  const list = $('chatMessages'), cancel = $('musCancel');
  const events = async () => ok(await B.client.from('events').select('id,title,location,starts_at').gte('starts_at', new Date().toISOString()).order('starts_at').limit(8));
  const when = (d) => new Date(d).toLocaleString('es', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  if (cancel && on()) {
    const opt = el('div', 'mus-option'); opt.innerHTML = '<div class="mus-option-icon"><svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="16" rx="3"/><path d="M4 10h16M8 3v4M16 3v4"/></svg></div><div><div class="mus-option-label">Evento</div><div class="mus-option-sub">Invita desde el chat</div></div>';
    cancel.before(opt);
    opt.onclick = async () => {
      let rows = []; try { rows = await events(); } catch (e) { say('No se pudieron cargar los eventos'); return; }
      if (!rows.length) { say('No hay eventos próximos'); return; }
      window.closeTopNavView();
      const back = el('div', 'rc-back'), sheet = el('div', 'pp-pick'); back.appendChild(sheet);
      rows.forEach((v) => { const b = el('button', 'rc-row'); b.append(el('b', '', v.title), el('small', '', when(v.starts_at))); b.onclick = () => { back.remove(); window.sendMediaMsg && ($('chatTextarea').value = 'sv-evento:' + v.id, $('chatTextarea').dispatchEvent(new Event('input')), $('chatSendBtn').click()); }; sheet.appendChild(b); });
      back.onclick = (e) => { if (e.target === back) back.remove(); };
      document.body.appendChild(back);
    };
  }
  async function cards() {
    for (const t of list.querySelectorAll('.msg-text')) {
      const m = /^sv-evento:([0-9a-f-]{36})$/.exec(t.textContent.trim()); if (!m) continue;
      const bubble = t.closest('.chat-bubble'); bubble.classList.add('pp-event'); t.textContent = 'Evento';
      if (!on()) continue;
      try {
        const v = ok(await B.client.from('events').select('title,location,starts_at').eq('id', m[1]).single());
        t.textContent = ''; t.append(el('b', '', v.title), el('small', '', when(v.starts_at) + (v.location ? ' · ' + v.location : '')));
        [['going', 'Voy'], ['interested', 'Me interesa']].forEach(([s, label]) => { const b = el('button', '', label); b.onclick = async (e) => { e.stopPropagation(); try { ok(await B.client.from('event_rsvps').upsert({ event_id: m[1], user_id: await me(), status: s })); t.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); } catch (x) { say('No se pudo guardar'); } }; t.appendChild(b); });
      } catch (e) { t.textContent = 'Evento no disponible'; }
    }
  }
  if (list) new MutationObserver(cards).observe(list, { childList: true });

  /* ---------- Recordatorio en el detalle del evento (se guarda y se añade al calendario del teléfono) ---------- */
  let opened = null;
  document.addEventListener('click', (e) => { const i = e.target.closest('.cm-item[data-id]'); if (i) opened = i.dataset.id; }, true);
  new MutationObserver(() => {
    const r = document.querySelector('.ev-rsvp'); if (!r || !opened || !on() || r.parentElement.querySelector('.pp-remind')) return;
    const id = opened, b = el('button', 'pp-remind', 'Añadir recordatorio'); r.after(b);
    b.onclick = async () => {
      try {
        const v = ok(await B.client.from('events').select('title,location,starts_at').eq('id', id).single());
        ok(await B.client.from('event_reminders').upsert({ user_id: await me(), event_id: id }));
        const f = (d) => new Date(d).toISOString().replace(/[-:]|\.\d{3}/g, ''), clean = (s) => String(s || '').replace(/[\r\n,;\\]+/g, ' ');
        const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SOCIALINV//ES', 'BEGIN:VEVENT', 'UID:' + id, 'DTSTAMP:' + f(Date.now()), 'DTSTART:' + f(v.starts_at), 'SUMMARY:' + clean(v.title), 'LOCATION:' + clean(v.location), 'BEGIN:VALARM', 'TRIGGER:-PT1H', 'ACTION:DISPLAY', 'DESCRIPTION:' + clean(v.title), 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
        const a = el('a'); a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })); a.download = 'evento.ics'; document.body.appendChild(a); a.click(); a.remove();
        b.textContent = 'Recordatorio guardado';
      } catch (x) { say('No se pudo guardar el recordatorio'); }
    };
  }).observe(document.body, { childList: true, subtree: true });
})();

/* Crear pulso: «Publicar» arriba, como en la propuesta */
(function () {
  'use strict';
  const nav = document.querySelector('#composer .composer-navbar'), pub = document.getElementById('composerPublish');
  if (!nav || !pub) return;
  const gap = nav.querySelector('.composer-menu-btn'); if (gap) gap.hidden = true;
  nav.appendChild(pub);
})();
