/* =====================================================
   33 — Consola de administración (Módulo 23 · requiere migracion15.sql, migracion16.sql y las Edge Functions)
   Pestañas: Resumen · Usuarios (suspender, bloquear, eliminar) · Apelaciones · Historial.
   · Solo para administradores CON 2FA verificado. Si eres administrador sin 2FA, la entrada te lo pide.
   · La app no decide quién es admin: la base de datos y la Edge Function admin-api lo comprueban en cada acción.
   · Los reportes siguen en «Moderación» (31-moderacion.js).
   ===================================================== */
(function () {
  'use strict';
  const B = window.SvBackend, U = window.SvSync;
  if (!B || !B.enabled) return;

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const BACK = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18 9 12l6-6"/></svg>';
  const ACT = { suspend: 'Suspensión', lift_suspension: 'Suspensión levantada', ban: 'Cuenta bloqueada', unban: 'Cuenta desbloqueada', delete_user: 'Cuenta eliminada',
    revoke_sessions: 'Sesiones cerradas', appeal_accepted: 'Apelación aceptada', appeal_rejected: 'Apelación rechazada', report_actioned: 'Reporte: contenido retirado',
    report_dismissed: 'Reporte descartado', media_rejected: 'Archivo rechazado', account_deleted: 'Cuenta eliminada por su dueño' };
  const TABS = [['stats', 'Resumen'], ['users', 'Usuarios'], ['appeals', 'Apelaciones'], ['age', 'Edad'], ['audit', 'Historial']];

  const root = document.createElement('div');
  root.id = 'adminConsole'; root.className = 'cm-view'; root.hidden = true;
  document.body.appendChild(root);
  let pushed = false;
  function close() { pushed = false; root.hidden = true; root.innerHTML = ''; document.documentElement.classList.remove('cm-open'); }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !root.hidden) closeTopNavView(); });

  function open(tab) {
    tab = tab || 'stats';
    root.hidden = false; document.documentElement.classList.add('cm-open');
    if (!pushed) { pushed = true; pushNavView(close); }   // el botón «atrás» del teléfono cierra esta pantalla y no la app
    root.innerHTML = '<div class="cm-bar"><button class="cm-back" type="button" aria-label="Volver">' + BACK + '</button><h1>Administración</h1></div><div class="cm-body">' +
      '<div class="cm-tabs sc-tabs">' + TABS.map((t) => '<button class="cm-tab' + (t[0] === tab ? ' on' : '') + '" data-t="' + t[0] + '">' + t[1] + '</button>').join('') + '</div><div id="adBody"></div></div>';
    root.querySelector('.cm-back').onclick = () => closeTopNavView();
    root.querySelectorAll('.cm-tab').forEach((b) => { b.onclick = () => open(b.dataset.t); });
    ({ stats: stats, users: users, appeals: appeals, age: (box) => window.svAdminAge(box), audit: audit })[tab](root.querySelector('#adBody'));
  }
  const fail = (box, err) => { box.innerHTML = '<p class="cm-empty">' + esc(err.message) + '</p>'; };

  async function stats(box) {
    box.innerHTML = '<p class="cm-empty">Cargando…</p>';
    try {
      const s = await B.adminStats();
      const L = [['usuarios', 'Usuarios'], ['nuevos_24h', 'Nuevos (24 h)'], ['nuevos_7d', 'Nuevos (7 días)'], ['pulsos', 'Pulsos'], ['pulsos_24h', 'Pulsos (24 h)'],
        ['reportes_abiertos', 'Reportes abiertos'], ['suspendidos', 'Cuentas suspendidas'], ['apelaciones', 'Apelaciones abiertas']];
      box.innerHTML = '<div class="sc-grid">' + L.map((l) => '<div class="sc-stat"><b>' + esc(s[l[0]]) + '</b><small>' + l[1] + '</small></div>').join('') + '</div>';
    } catch (err) { fail(box, err); }
  }

  function users(box) {
    box.innerHTML = '<input class="cm-search" id="adQ" placeholder="Buscar usuario (mínimo 2 letras)" autocomplete="off" autocapitalize="none"><div id="adRes"></div>';
    let t = null;
    box.querySelector('#adQ').addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => find(e.target.value), 350); });
    async function find(q) {
      const res = box.querySelector('#adRes');
      if (q.trim().length < 2) { res.innerHTML = ''; return; }
      try {
        const rows = await B.adminFindUsers(q.trim());
        res.innerHTML = rows.length ? rows.map(card).join('') : '<p class="cm-empty">Sin resultados.</p>';
        res.querySelectorAll('.md-card').forEach(wire);
      } catch (err) { fail(res, err); }
    }
    function card(r) {
      const s = r.suspension;
      return '<div class="md-card" data-id="' + esc(r.id) + '" data-user="' + esc(r.username) + '"><div class="md-top"><b>@' + esc(r.username) + '</b>' +
        (r.is_admin ? '<span class="cm-badge">Admin</span>' : s ? '<span class="cm-badge sc-bad">' + (s.kind === 'ban' ? 'Bloqueada' : 'Suspendida') + '</span>' : '') + '</div>' +
        '<p class="md-meta">' + esc(r.display_name) + ' · ' + esc(r.posts_count) + ' pulsos · ' + esc(r.followers_count) + ' seguidores · ' + esc(r.reportes) + ' reportes abiertos</p>' +
        (s ? '<p class="md-det">Motivo: ' + esc(s.reason) + '</p>' : '') +
        (r.is_admin ? '' : '<div class="md-act">' +
          (s ? (s.kind === 'ban' ? '<button class="cm-mini" data-a="unban">Desbloquear</button>' : '<button class="cm-mini" data-a="lift">Levantar</button>')
             : '<button class="cm-mini" data-a="suspend">Suspender</button><button class="cm-mini cm-mini-o" data-a="ban">Bloquear</button>') +
          '<button class="cm-mini cm-mini-o" data-a="kill">Cerrar sesiones</button><button class="cm-mini cm-mini-o" data-a="del">Eliminar</button></div>') + '</div>';
    }
    function wire(card) {
      const id = card.dataset.id, name = card.dataset.user;
      card.querySelectorAll('.md-act button').forEach((b) => { b.onclick = async () => {
        const a = b.dataset.a; let done;
        try {
          if (a === 'suspend') {
            const reason = prompt('Motivo de la suspensión (lo verá la persona):'); if (!reason || reason.trim().length < 3) return;
            const h = prompt('Duración en horas (24 = 1 día, 168 = 1 semana). Déjalo vacío para sin fecha de fin:', '168');
            if (h === null) return;
            const hours = h.trim() === '' ? null : parseInt(h, 10);
            if (hours !== null && !(hours >= 1 && hours <= 8760)) return U.toast('Duración no válida');
            done = B.adminSuspend(id, reason.trim(), hours);
          } else if (a === 'lift') { done = B.adminLift(id, null); }
          else if (a === 'ban') {
            const reason = prompt('Motivo del bloqueo (la persona no podrá iniciar sesión):'); if (!reason || reason.trim().length < 3) return;
            if (!confirm('¿Bloquear a @' + name + '?')) return; done = B.adminAction('ban', id, { reason: reason.trim() });
          } else if (a === 'unban') { done = B.adminAction('unban', id, {}); }
          else if (a === 'kill') { if (!confirm('¿Cerrar todas las sesiones de @' + name + '?')) return; done = B.adminAction('revoke_sessions', id, {}); }
          else if (a === 'del') {
            const typed = prompt('Eliminar DEFINITIVAMENTE a @' + name + '. Escribe su usuario para confirmar:'); if (!typed) return;
            const reason = prompt('Motivo (queda en el historial):'); if (!reason || reason.trim().length < 3) return;
            done = B.adminAction('delete_user', id, { confirm_username: typed.trim(), reason: reason.trim() });
          }
          card.querySelectorAll('button').forEach((x) => { x.disabled = true; });
          await done; U.toast('Hecho'); const q = root.querySelector('#adQ'); q.dispatchEvent(new Event('input'));
        } catch (err) { U.toast(err.message); card.querySelectorAll('button').forEach((x) => { x.disabled = false; }); }
      }; });
    }
  }

  async function appeals(box) {
    box.innerHTML = '<p class="cm-empty">Cargando…</p>';
    try {
      const rows = await B.adminAppeals('open');
      box.innerHTML = rows.length ? rows.map((r) => '<div class="md-card" data-id="' + esc(r.id) + '"><div class="md-top"><b>@' + esc(r.usuario) + '</b><span class="cm-badge">' + esc(U.rel(r.created_at)) + '</span></div>' +
        '<p class="md-meta">Sanción: ' + esc(r.motivo) + '</p><p class="md-txt">«' + esc(r.message) + '»</p>' +
        '<div class="md-act"><button class="cm-mini" data-a="1">Aceptar</button><button class="cm-mini cm-mini-o" data-a="0">Rechazar</button></div></div>').join('')
        : '<p class="cm-empty">No hay apelaciones abiertas.</p>';
      box.querySelectorAll('.md-act button').forEach((b) => { b.onclick = async () => {
        const card = b.closest('.md-card'), accept = b.dataset.a === '1';
        const note = prompt(accept ? 'Nota (opcional):' : 'Motivo del rechazo (opcional):'); if (note === null) return;
        card.querySelectorAll('button').forEach((x) => { x.disabled = true; });
        try { await B.adminResolveAppeal(card.dataset.id, accept, note.trim() || null); card.remove(); }
        catch (err) { U.toast(err.message); card.querySelectorAll('button').forEach((x) => { x.disabled = false; }); }
      }; });
    } catch (err) { fail(box, err); }
  }

  async function audit(box) {
    box.innerHTML = '<p class="cm-empty">Cargando…</p>';
    try {
      const rows = await B.adminAudit();
      box.innerHTML = rows.length ? rows.map((r) => '<div class="md-card"><div class="md-top"><b>' + esc(ACT[r.action] || r.action) + '</b><span class="cm-badge">' + esc(U.rel(r.created_at)) + '</span></div>' +
        '<p class="md-meta">' + (r.actor ? 'por @' + esc(r.actor) : 'sistema') + (r.target_type ? ' · ' + esc(r.target_type) : '') + '</p>' +
        (r.meta && (r.meta.reason || r.meta.note) ? '<p class="md-det">' + esc(r.meta.reason || r.meta.note) + '</p>' : '') + '</div>').join('')
        : '<p class="cm-empty">Todavía no hay acciones registradas.</p>';
    } catch (err) { fail(box, err); }
  }

  /* ---------- Entrada en Ajustes ---------- */
  let status = 'none', timer = null;
  function addItem() {
    const last = document.querySelector('.settings-menu-item[data-settings-screen="personalization"]');
    if (!last || document.getElementById('settingsAdmin')) return;
    const d = document.createElement('div');
    d.className = 'settings-menu-item'; d.id = 'settingsAdmin'; d.setAttribute('role', 'button'); d.tabIndex = 0;
    d.innerHTML = '<div class="smi-text"><span>' + (status === 'ok' ? 'Administración' : 'Administración (activa el 2FA)') + '</span></div>';
    const go = () => { if (status === 'ok') open('stats'); else U.toast('Para administrar, activa la verificación en dos pasos en Ajustes → Seguridad y vuelve a iniciar sesión.'); };
    d.addEventListener('click', go); d.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') go(); });
    last.parentNode.appendChild(d);
  }
  async function start() {
    status = await B.adminStatus();
    if (status === 'none' || timer) return;
    timer = setInterval(addItem, 1500);
  }
  B.onAuth((event) => { if (event === 'SIGNED_OUT') { clearInterval(timer); timer = null; } if (event === 'SIGNED_IN') setTimeout(start, 3000); });
  B.session().then((s) => { if (s) setTimeout(start, 3000); });
})();
