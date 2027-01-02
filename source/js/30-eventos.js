/* =====================================================
   30 — Eventos (Módulo 13 · requiere migracion12.sql)
   · Próximos eventos, mis eventos, crear evento, "Asistiré" / "Me interesa" con contadores.
   · El creador puede eliminar su evento.
   Pendiente: portada del evento, eventos dentro de comunidades, recordatorios y notificaciones, calendario.
   ===================================================== */
(function () {
  'use strict';
  const B = window.SvBackend, U = window.SvSync;
  if (!B || !B.enabled) return;

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const BACK = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18 9 12l6-6"/></svg>';
  const fmt = (iso) => new Date(iso).toLocaleString('es', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const day = (iso) => { const d = new Date(iso); return '<span class="ev-day"><b>' + d.getDate() + '</b><small>' + d.toLocaleString('es', { month: 'short' }) + '</small></span>'; };

  const root = document.createElement('div');
  root.id = 'eventsView'; root.className = 'cm-view'; root.hidden = true;
  document.body.appendChild(root);
  const cache = {};
  let myId = null;

  function open() { root.hidden = false; document.documentElement.classList.add('cm-open'); home('next'); }
  function close() { root.hidden = true; root.innerHTML = ''; document.documentElement.classList.remove('cm-open'); }
  function shell(title, body, back) {
    root.innerHTML = '<div class="cm-bar"><button class="cm-back" type="button" aria-label="Volver">' + BACK + '</button><h1>' + esc(title) + '</h1></div><div class="cm-body">' + body + '</div>';
    root.querySelector('.cm-back').onclick = back || close;
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !root.hidden) close(); });

  async function home(tab) {
    const next = tab === 'next';
    shell('Eventos', '<div class="cm-tabs"><button class="cm-tab' + (next ? ' on' : '') + '" data-t="next">Próximos</button><button class="cm-tab' + (next ? '' : ' on') + '" data-t="mine">Mis eventos</button></div><div id="evList" class="cm-list"><p class="cm-empty">Cargando…</p></div><button class="cm-fab" id="evCreate" type="button">Crear evento</button>');
    root.querySelectorAll('.cm-tab').forEach((b) => { b.onclick = () => home(b.dataset.t); });
    root.querySelector('#evCreate').onclick = form;
    const list = root.querySelector('#evList');
    try {
      let rows;
      if (next) rows = await B.upcomingEvents();
      else rows = (await B.myEventRsvps()).filter((r) => r.event && new Date(r.event.starts_at) > new Date(Date.now() - 3 * 3600 * 1000)).map((r) => Object.assign({}, r.event, { _rsvp: r.status })).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
      rows.forEach((e) => { cache[e.id] = e; });
      list.innerHTML = rows.length ? rows.map((e) =>
        '<button class="cm-item" type="button" data-id="' + e.id + '"><img class="ev-cover" alt="" src="' + esc(e.cover_url || 'source/imgs/hs-collage.webp') + '">' + day(e.starts_at) + '<span class="cm-info"><b>' + esc(e.title) + '</b><small>' + esc(fmt(e.starts_at)) + (e.location ? ' · ' + esc(e.location) : '') + '</small></span><span class="cm-badge">' + e.going_count + ' van</span></button>').join('')
        : SvDuke.empty({ pose: 'curious', compact: true, title: next ? 'No hay eventos próximos' : 'Aún no has marcado ningún evento', sub: next ? 'Crea el primero' : 'Los que marques aparecerán aquí' });
      list.querySelectorAll('.cm-item').forEach((b) => { b.onclick = () => detail(b.dataset.id, tab); });
    } catch (err) { list.innerHTML = '<p class="cm-empty">' + esc(err.message) + '</p>'; }
  }

  function form() {
    shell('Nuevo evento',
      '<form class="auth-form cm-form" novalidate><label class="auth-field"><span>Nombre del evento</span><input id="evTitle" maxlength="80" required></label>' +
      '<label class="auth-field"><span>Fecha y hora</span><input id="evWhen" type="datetime-local" required></label>' +
      '<label class="auth-field"><span>Lugar (opcional)</span><input id="evPlace" maxlength="120"></label>' +
      '<label class="auth-field"><span>Descripción (opcional)</span><input id="evDesc" maxlength="1000"></label>' +
      '<p class="auth-msg" role="alert"></p><button class="auth-primary" type="submit">Crear evento</button></form>', () => home('next'));
    const f = root.querySelector('form'), msg = root.querySelector('.auth-msg');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const title = f.evTitle.value.trim(), when = f.evWhen.value;
      if (title.length < 3) { msg.textContent = 'El nombre debe tener al menos 3 caracteres'; return; }
      if (!when || new Date(when) <= new Date()) { msg.textContent = 'Elige una fecha y hora futuras'; return; }
      f.querySelector('button').disabled = true;
      try { const ev = await B.createEvent({ title, description: f.evDesc.value.trim(), location: f.evPlace.value.trim(), startsAt: new Date(when).toISOString() }); cache[ev.id] = ev; detail(ev.id, 'next'); }
      catch (err) { msg.textContent = err.message; f.querySelector('button').disabled = false; }
    });
  }

  async function detail(id, tab) {
    const e = cache[id]; if (!e) return home('next');
    if (!myId) { try { myId = (await B.myProfile()).id; } catch (x) { /* sin id */ } }
    let rsvp = null; try { rsvp = await B.myRsvp(id); } catch (x) { /* sin estado */ }
    const mine = e.creator_id === myId;
    const paint = () => {
      shell(e.title,
        '<div class="cm-head ev-head"><img class="ev-cover" alt="" src="' + esc(e.cover_url || 'source/imgs/hs-collage.webp') + '">' + day(e.starts_at) + '<h2>' + esc(e.title) + '</h2><p class="cm-meta">' + esc(fmt(e.starts_at)) + (e.location ? ' · ' + esc(e.location) : '') + '</p>' +
        '<p class="cm-meta">Organiza ' + esc((e.creator && (e.creator.display_name || e.creator.username)) || '') + ' · ' + e.going_count + ' van · ' + e.interested_count + ' interesados</p>' +
        (e.description ? '<p class="cm-desc">' + esc(e.description) + '</p>' : '') +
        '<div class="ev-rsvp"><button class="ev-btn' + (rsvp === 'going' ? ' on' : '') + '" data-s="going">Voy</button><button class="ev-btn' + (rsvp === 'interested' ? ' on' : '') + '" data-s="interested">Me interesa</button></div>' +
        (mine ? '<button class="cm-mini cm-mini-o ev-del" type="button">Eliminar evento</button>' : '') + '</div>', () => home(tab || 'next'));
      root.querySelectorAll('.ev-btn').forEach((b) => { b.onclick = async () => {
        const target = rsvp === b.dataset.s ? null : b.dataset.s;
        b.disabled = true;
        try {
          await B.setRsvp(id, target);
          if (rsvp === 'going') e.going_count--; if (rsvp === 'interested') e.interested_count--;
          if (target === 'going') e.going_count++; if (target === 'interested') e.interested_count++;
          rsvp = target; paint();
        } catch (err) { U.toast(err.message); b.disabled = false; }
      }; });
      const del = root.querySelector('.ev-del');
      if (del) del.onclick = async () => { if (!confirm('¿Eliminar este evento?')) return; try { await B.deleteEvent(id); home('next'); } catch (err) { U.toast(err.message); } };
    };
    paint();
  }

  function inject() {
    const anchor = document.getElementById('dvCommunities');
    if (!anchor || document.getElementById('dvEvents')) return;
    const b = document.createElement('button');
    b.id = 'dvEvents'; b.type = 'button'; b.className = 'cm-entry';
    b.innerHTML = '<span><b>Eventos</b><small>Descubre planes y marca a cuáles vas</small></span><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>';
    b.onclick = open;
    anchor.insertAdjacentElement('afterend', b);
  }
  setInterval(inject, 1000);
})();
