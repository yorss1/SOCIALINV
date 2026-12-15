/* =====================================================
   31 — Moderación (Módulos 21 y 23 · requiere migracion11.sql)
   · Solo aparece en Ajustes para administradores (la base de datos lo comprueba; la app no decide nada).
   · Revisa los reportes con vista previa y los resuelve: «Retirar contenido» o «Descartar».
   Cómo ser administrador: ver comentario al inicio de migracion11.sql.
   Pendiente: suspender cuentas, historial de acciones, apelaciones, reglas automáticas.
   ===================================================== */
(function () {
  'use strict';
  const B = window.SvBackend, U = window.SvSync;
  if (!B || !B.enabled) return;

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const BACK = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18 9 12l6-6"/></svg>';
  const TYPE = { post: 'Pulso', comment: 'Comentario', profile: 'Perfil', story: 'Historia', message: 'Mensaje' };
  const REASON = { spam: 'Spam o engaño', acoso: 'Acoso', desnudez: 'Contenido sexual', violencia: 'Violencia', odio: 'Odio', falso: 'Información falsa', otro: 'Otro motivo' };
  const safeImg = (u) => (typeof u === 'string' && /^https:\/\//.test(u) ? u : '');

  const root = document.createElement('div');
  root.id = 'adminView'; root.className = 'cm-view'; root.hidden = true;
  document.body.appendChild(root);
  let pushed = false;
  function close() { pushed = false; root.hidden = true; root.innerHTML = ''; document.documentElement.classList.remove('cm-open'); }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !root.hidden) closeTopNavView(); });

  async function show(status) {
    root.hidden = false; document.documentElement.classList.add('cm-open');
    if (!pushed) { pushed = true; pushNavView(close); }   // el botón «atrás» del teléfono cierra esta pantalla y no la app
    const open = status === 'open';
    root.innerHTML = '<div class="cm-bar"><button class="cm-back" type="button" aria-label="Volver">' + BACK + '</button><h1>Moderación</h1></div><div class="cm-body">' +
      '<div class="cm-tabs"><button class="cm-tab' + (open ? ' on' : '') + '" data-s="open">Abiertos</button><button class="cm-tab' + (open ? '' : ' on') + '" data-s="actioned">Retirados</button></div><div id="mdList"><p class="cm-empty">Cargando…</p></div></div>';
    root.querySelector('.cm-back').onclick = () => closeTopNavView();
    root.querySelectorAll('.cm-tab').forEach((b) => { b.onclick = () => show(b.dataset.s); });
    const list = root.querySelector('#mdList');
    try {
      const rows = await B.adminReports(status);
      list.innerHTML = rows.length ? rows.map((r) => {
        const o = r.objetivo || {}, img = safeImg(Array.isArray(o.media) ? (o.media[0] || {}).url : o.media);
        return '<div class="md-card" data-id="' + r.id + '"><div class="md-top"><b>' + esc(TYPE[r.target_type] || r.target_type) + '</b><span class="cm-badge">' + esc(REASON[r.reason] || r.reason) + '</span></div>' +
          '<p class="md-meta">Reportó @' + esc(r.reporter || '?') + (o.autor ? ' · contenido de @' + esc(o.autor) : '') + '</p>' +
          (r.details ? '<p class="md-det">«' + esc(r.details) + '»</p>' : '') +
          (o.texto ? '<p class="md-txt">' + esc(o.texto) + '</p>' : (r.objetivo ? '' : '<p class="md-meta">El contenido ya no existe o no se puede previsualizar.</p>')) +
          (img ? '<img class="md-img" src="' + esc(img) + '" alt="">' : '') +
          (open ? '<div class="md-act"><button class="cm-mini" data-a="remove">Retirar contenido</button><button class="cm-mini cm-mini-o" data-a="dismiss">Descartar</button></div>' : '') + '</div>';
      }).join('') : '<p class="cm-empty">' + (open ? 'No hay reportes abiertos.' : 'Todavía no hay reportes retirados.') + '</p>';
      list.querySelectorAll('.md-act button').forEach((b) => { b.onclick = async () => {
        const card = b.closest('.md-card');
        if (b.dataset.a === 'remove' && !confirm('¿Retirar este contenido?')) return;
        card.querySelectorAll('button').forEach((x) => { x.disabled = true; });
        try { await B.adminResolve(card.dataset.id, b.dataset.a); card.remove(); }
        catch (err) { U.toast(err.message); card.querySelectorAll('button').forEach((x) => { x.disabled = false; }); }
      }; });
    } catch (err) { list.innerHTML = '<p class="cm-empty">' + esc(err.message) + '</p>'; }
  }

  function addItem() {
    const last = document.querySelector('.settings-menu-item[data-settings-screen="personalization"]');
    if (!last || document.getElementById('settingsModeration')) return;
    const d = document.createElement('div');
    d.className = 'settings-menu-item'; d.id = 'settingsModeration'; d.setAttribute('role', 'button'); d.tabIndex = 0;
    d.innerHTML = '<div class="smi-text"><span>Moderación</span></div>';
    d.addEventListener('click', () => show('open')); d.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') show('open'); });
    const exp = document.getElementById('settingsExport');
    (exp ? last.parentNode.insertBefore(d, exp) : last.parentNode.appendChild(d));
  }
  async function start() { if (await B.isAdmin()) setInterval(addItem, 1500); }
  B.onAuth((event) => { if (event === 'SIGNED_IN') setTimeout(start, 3000); });
  B.session().then((s) => { if (s) setTimeout(start, 3000); });
})();
