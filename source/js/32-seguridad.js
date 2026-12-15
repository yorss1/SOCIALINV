/* =====================================================
   32 — Seguridad de la cuenta (Módulo 19 · requiere migracion15.sql)
   · Verificación en dos pasos (TOTP: Google Authenticator, Authy, 1Password…).
   · Sesiones activas: ver dispositivos y cerrarlos; cerrar todos los demás.
   · Cambiar contraseña.
   · Aviso de cuenta suspendida y formulario de apelación.
   La app no decide nada de seguridad: lo exigen la base de datos y Supabase Auth.
   ===================================================== */
(function () {
  'use strict';
  const B = window.SvBackend, U = window.SvSync;
  if (!B || !B.enabled) return;

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const BACK = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18 9 12l6-6"/></svg>';
  const safeQr = (u) => (typeof u === 'string' && /^data:image\/svg\+xml/.test(u) ? u : '');

  const root = document.createElement('div');
  root.id = 'securityView'; root.className = 'cm-view'; root.hidden = true;
  document.body.appendChild(root);
  let pushed = false;
  function close() { pushed = false; root.hidden = true; root.innerHTML = ''; document.documentElement.classList.remove('cm-open'); }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !root.hidden) closeTopNavView(); });

  /* «Chrome en Android», «Safari en iPhone»… a partir del user-agent (solo para que la persona reconozca el dispositivo) */
  function device(ua) {
    ua = String(ua || '');
    const br = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Navegador';
    const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad|iOS/.test(ua) ? 'iPhone/iPad' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'dispositivo desconocido';
    return br + ' en ' + os;
  }

  async function show() {
    root.hidden = false; document.documentElement.classList.add('cm-open');
    if (!pushed) { pushed = true; pushNavView(close); }   // el botón «atrás» del teléfono cierra esta pantalla y no la app
    root.innerHTML = '<div class="cm-bar"><button class="cm-back" type="button" aria-label="Volver">' + BACK + '</button><h1>Seguridad</h1></div>' +
      '<div class="cm-body"><div id="scSusp"></div><div id="scMfa" class="sc-card"></div><div id="scSess" class="sc-card"></div>' +
      '<div class="sc-card" id="scNet"><h2 class="sc-h">Conexión</h2><p class="sc-p">Si algo falla con «Failed to fetch», pulsa aquí: comprueba cada paso y te dice dónde se corta.</p><button class="cm-mini" id="scNetBtn" type="button">Probar conexión</button><div id="scNetOut" class="sc-p" style="margin-top:10px"></div></div>' +
      '<div class="sc-card"><h2 class="sc-h">Contraseña</h2><p class="sc-p">Usa una contraseña larga y única que no uses en otros sitios.</p>' +
      '<input class="cm-search" id="scPw" type="password" autocomplete="new-password" placeholder="Nueva contraseña (mínimo 8)" minlength="8">' +
      '<button class="cm-mini" id="scPwBtn" type="button" style="margin-top:10px">Cambiar contraseña</button></div></div>';
    root.querySelector('.cm-back').onclick = () => closeTopNavView();
    root.querySelector('#scPwBtn').onclick = async (e) => {
      const v = root.querySelector('#scPw').value;
      if (v.length < 8) return U.toast('Mínimo 8 caracteres');
      e.target.disabled = true;
      try { await B.updatePassword(v); root.querySelector('#scPw').value = ''; U.toast('Contraseña actualizada'); } catch (err) { U.toast(err.message); }
      e.target.disabled = false;
    };
    root.querySelector('#scNetBtn').onclick = diagnose;
    renderSuspension(); renderMfa(); renderSessions();
  }

  /* ---------- Diagnóstico de conexión ---------- */
  async function diagnose(e) {
    const out = root.querySelector('#scNetOut'), cfg = window.SOCIALINV_CONFIG || {}, h = { apikey: cfg.supabaseAnonKey };
    e.target.disabled = true; out.innerHTML = 'Probando…';
    const rows = [];
    const step = async (name, fn, hint) => {
      try { const r = await fn(); rows.push('✔ ' + name + (r ? ' · ' + r : '')); return true; }
      catch (err) { rows.push('✖ ' + name + ' · ' + err.message + (hint ? '<br><small>' + hint + '</small>' : '')); return false; }
    };
    await step('Internet', async () => { if (navigator.onLine === false) throw new Error('el dispositivo dice que no hay conexión'); }, 'Activa datos o Wi-Fi.');
    const reach = await step('Servidor (Auth)', async () => { const r = await fetch(cfg.supabaseUrl + '/auth/v1/health', { headers: h }); if (!r.ok) throw new Error('HTTP ' + r.status); return 'HTTP ' + r.status; },
      'No se alcanza Supabase. Causas habituales: proyecto en pausa (entra al panel y pulsa «Restore»), bloqueador de anuncios/VPN/DNS privado, o la URL de config.js es incorrecta.');
    if (reach) await step('Base de datos (REST)', async () => { const r = await fetch(cfg.supabaseUrl + '/rest/v1/profiles?select=id&limit=1', { headers: h }); if (!r.ok && r.status !== 401 && r.status !== 403) throw new Error('HTTP ' + r.status); return 'HTTP ' + r.status; }, 'Revisa la clave en config.js y que las migraciones estén aplicadas.');
    await step('Vista previa → archivo (subidas)', async () => { await fetch(URL.createObjectURL(new Blob(['x']))); }, 'La política de seguridad (_headers) bloquea blob:/data:. Sube la versión más reciente del sitio.');
    await step('Subida de prueba (Storage)', async () => {
      const uid = (await B.client.auth.getUser()).data.user.id, c = document.createElement('canvas'); c.width = c.height = 1;
      const blob = await new Promise((r) => c.toBlob(r, 'image/png')), path = uid + '/diag-' + Date.now() + '.png';
      const r = await B.client.storage.from('post-media').upload(path, blob, { contentType: 'image/png' });
      if (r.error) throw new Error(r.error.message);
      B.client.storage.from('post-media').remove([path]);
      return 'ok';
    }, 'Si falla aquí, el problema está en Storage (bucket post-media, políticas o migracion17.sql), no en tu conexión.');
    await step('Sesión', async () => { const s = await B.session(); if (!s) throw new Error('no hay sesión'); return 'activa'; }, 'Vuelve a iniciar sesión.');
    const log = (B.netLog ? B.netLog() : []).map((x) => '✖ ' + esc(x.t) + ' ' + esc(x.m) + ' ' + esc(x.u) + ' · ' + esc(x.e));
    out.innerHTML = rows.join('<br>') + '<br><small>Versión de la app: ' + esc(window.SV_BUILD || '?') + '</small>' +
      (log.length ? '<br><br><b>Últimos fallos de red</b><br><small>' + log.join('<br>') + '</small>' : '');
    e.target.disabled = false;
  }

  /* ---------- Suspensión y apelación ---------- */
  async function renderSuspension() {
    const box = root.querySelector('#scSusp'); if (!box) return;
    const s = await B.mySuspension(); if (!s || typeof s !== 'object' || Array.isArray(s) || !s.kind) return;   // sin suspensión el servidor devuelve null; cualquier otra forma no es una suspensión
    const fin = s.until ? 'hasta el ' + new Date(s.until).toLocaleDateString() : 'sin fecha de fin';
    box.innerHTML = '<div class="sc-card sc-warn"><h2 class="sc-h">Tu cuenta está ' + (s.kind === 'ban' ? 'bloqueada' : 'suspendida') + '</h2>' +
      '<p class="sc-p">Motivo: ' + esc(s.reason) + ' (' + esc(fin) + '). Puedes leer, pero no publicar ni interactuar.</p>' +
      (s.appeal_status === 'open' ? '<p class="sc-p"><b>Tu apelación está en revisión.</b></p>' :
        '<textarea class="sc-ta" id="scApMsg" maxlength="1000" placeholder="Explica por qué crees que fue un error (mínimo 10 caracteres)"></textarea>' +
        '<button class="cm-mini" id="scApBtn" type="button">Enviar apelación</button>' +
        (s.appeal_status === 'rejected' ? '<p class="sc-p">Tu apelación anterior fue rechazada.</p>' : '')) + '</div>';
    const btn = box.querySelector('#scApBtn');
    if (btn) btn.onclick = async () => {
      const m = box.querySelector('#scApMsg').value.trim();
      if (m.length < 10) return U.toast('Cuéntanos un poco más (mínimo 10 caracteres)');
      btn.disabled = true;
      try { await B.appeal(s.id, m); U.toast('Apelación enviada'); renderSuspension(); } catch (err) { U.toast(err.message); btn.disabled = false; }
    };
  }

  /* ---------- 2FA ---------- */
  async function renderMfa() {
    const box = root.querySelector('#scMfa'); if (!box) return;
    let factors = [];
    try { factors = await B.mfaFactors(); } catch (e) { box.innerHTML = '<h2 class="sc-h">Verificación en dos pasos</h2><p class="sc-p">' + esc(e.message) + '</p>'; return; }
    const on = factors.find((f) => f.status === 'verified');
    if (on) {
      box.innerHTML = '<h2 class="sc-h">Verificación en dos pasos <span class="cm-badge sc-ok">Activada</span></h2>' +
        '<p class="sc-p">Aunque alguien robe tu contraseña, no podrá entrar sin tu código.</p>' +
        '<input class="cm-search" id="scOffCode" inputmode="numeric" maxlength="7" autocomplete="one-time-code" placeholder="Código actual para desactivar">' +
        '<button class="cm-mini cm-mini-o" id="scOff" type="button" style="margin-top:10px">Desactivar</button>';
      box.querySelector('#scOff').onclick = async (e) => {
        const code = box.querySelector('#scOffCode').value.replace(/\s/g, '');
        if (!/^\d{6}$/.test(code)) return U.toast('Escribe el código de 6 dígitos');
        e.target.disabled = true;
        try { await B.mfaVerify(on.id, code); await B.mfaRemove(on.id); U.toast('Verificación en dos pasos desactivada'); } catch (err) { U.toast(err.message); }
        renderMfa();
      };
      return;
    }
    box.innerHTML = '<h2 class="sc-h">Verificación en dos pasos <span class="cm-badge">Desactivada</span></h2>' +
      '<p class="sc-p">Recomendado. Necesitas una app como Google Authenticator, Authy o 1Password.</p>' +
      '<button class="cm-mini" id="scOn" type="button">Activar</button>';
    box.querySelector('#scOn').onclick = async (e) => {
      e.target.disabled = true;
      try {
        const d = await B.mfaEnroll(), qr = safeQr(d.totp && d.totp.qr_code);
        box.innerHTML = '<h2 class="sc-h">Escanea el código</h2><p class="sc-p">Abre tu app de autenticación, escanea el código QR y escribe el número de 6 dígitos que aparece.</p>' +
          (qr ? '<img class="sc-qr" alt="Código QR para tu app de autenticación" src="' + esc(qr) + '">' : '') +
          '<p class="sc-p">¿No puedes escanear? Escribe esta clave en tu app: <code class="sc-code">' + esc(d.totp && d.totp.secret) + '</code></p>' +
          '<input class="cm-search" id="scCode" inputmode="numeric" maxlength="7" autocomplete="one-time-code" placeholder="Código de 6 dígitos">' +
          '<button class="cm-mini" id="scConfirm" type="button" style="margin-top:10px">Confirmar</button> <button class="cm-mini cm-mini-o" id="scCancel" type="button">Cancelar</button>';
        box.querySelector('#scCancel').onclick = async () => { try { await B.mfaRemove(d.id); } catch (err) { /* ya no existe */ } renderMfa(); };
        box.querySelector('#scConfirm').onclick = async (ev) => {
          const code = box.querySelector('#scCode').value.replace(/\s/g, '');
          if (!/^\d{6}$/.test(code)) return U.toast('Escribe el código de 6 dígitos');
          ev.target.disabled = true;
          try { await B.mfaVerify(d.id, code); U.toast('Verificación en dos pasos activada'); renderMfa(); renderSessions(); }
          catch (err) { U.toast(err.message); ev.target.disabled = false; }
        };
      } catch (err) { U.toast(err.message); e.target.disabled = false; }
    };
  }

  /* ---------- Sesiones activas ---------- */
  async function renderSessions() {
    const box = root.querySelector('#scSess'); if (!box) return;
    box.innerHTML = '<h2 class="sc-h">Sesiones activas</h2><p class="sc-p">Cargando…</p>';
    let rows = [];
    try { rows = await B.mySessions(); } catch (e) { box.innerHTML = '<h2 class="sc-h">Sesiones activas</h2><p class="sc-p">' + esc(e.message) + '</p>'; return; }
    box.innerHTML = '<h2 class="sc-h">Sesiones activas</h2><p class="sc-p">Si ves un dispositivo que no reconoces, ciérralo y cambia tu contraseña. Un dispositivo cerrado puede seguir viendo datos ya cargados hasta 1 hora.</p>' +
      rows.map((r) => '<div class="cm-req" data-id="' + esc(r.id) + '"><span><b>' + esc(device(r.user_agent)) + '</b>' + (r.current ? ' <span class="cm-badge sc-ok">Este dispositivo</span>' : '') +
        '<br><small>' + esc(r.ip || 'IP desconocida') + ' · ' + esc(U.rel(r.last_active)) + '</small></span>' +
        (r.current ? '' : '<button class="cm-mini cm-mini-o" type="button">Cerrar</button>') + '</div>').join('') +
      (rows.length > 1 ? '<button class="cm-mini" id="scOthers" type="button" style="margin-top:10px">Cerrar todas las demás</button>' : '');
    box.querySelectorAll('.cm-req button').forEach((b) => { b.onclick = async () => {
      b.disabled = true;
      try { await B.revokeSession(b.closest('.cm-req').dataset.id); renderSessions(); } catch (err) { U.toast(err.message); b.disabled = false; }
    }; });
    const all = box.querySelector('#scOthers');
    if (all) all.onclick = async () => { all.disabled = true; try { await B.signOutOthers(); U.toast('Sesiones cerradas'); renderSessions(); } catch (err) { U.toast(err.message); all.disabled = false; } };
  }

  /* ---------- Entrada en Ajustes y aviso de suspensión ---------- */
  function addItem() {
    const last = document.querySelector('.settings-menu-item[data-settings-screen="personalization"]');
    if (!last || document.getElementById('settingsSecurity')) return;
    const d = document.createElement('div');
    d.className = 'settings-menu-item'; d.id = 'settingsSecurity'; d.setAttribute('role', 'button'); d.tabIndex = 0;
    d.innerHTML = '<div class="smi-text"><span>Seguridad</span></div>';
    d.addEventListener('click', show); d.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') show(); });
    const exp = document.getElementById('settingsExport');
    (exp ? last.parentNode.insertBefore(d, exp) : last.parentNode.appendChild(d));
  }
  async function banner() {
    if (document.getElementById('suspBanner')) return;
    const s = await B.mySuspension(); if (!s || typeof s !== 'object' || Array.isArray(s) || !s.kind) return;   // sin suspensión el servidor devuelve null; cualquier otra forma no es una suspensión
    const b = document.createElement('button');
    b.id = 'suspBanner'; b.type = 'button'; b.className = 'sc-banner';
    b.textContent = 'Tu cuenta está ' + (s.kind === 'ban' ? 'bloqueada' : 'suspendida') + '. Toca para ver el motivo y apelar.';
    b.onclick = show; document.body.appendChild(b);
  }
  let timer = null;
  function start() { if (timer) return; timer = setInterval(addItem, 1500); setTimeout(banner, 2500); }
  B.onAuth((event) => { if (event === 'SIGNED_OUT') { clearInterval(timer); timer = null; } if (event === 'SIGNED_IN') setTimeout(start, 3000); });
  B.session().then((s) => { if (s) setTimeout(start, 3000); });
})();
