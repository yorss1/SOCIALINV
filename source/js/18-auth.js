/* =====================================================
   18 — Acceso: iniciar sesión, crear cuenta, recuperar contraseña (Módulo 01 · Identidad)
   Solo se activa si el backend está configurado (source/js/config.js). Sin configuración,
   la app sigue en modo local y esta pantalla nunca aparece.
   ===================================================== */
(function () {
  'use strict';
  const B = window.SvBackend;
  if (!B || !B.enabled) return;

  const root = document.createElement('div');
  root.className = 'auth-overlay'; root.id = 'authOverlay'; root.hidden = true;
  document.body.appendChild(root);

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const USER = /^[a-z0-9_.]{3,30}$/;

  /* Cloudflare Turnstile (anti-robots). Se activa solo si config.js trae turnstileSiteKey; el servidor (Supabase Auth)
     verifica el token, así que no sirve de nada saltarse esta parte desde el navegador. */
  const SITEKEY = (window.SOCIALINV_CONFIG || {}).turnstileSiteKey || '';
  let capToken = '', capId = null;
  const capHtml = SITEKEY ? '<div class="auth-captcha"></div>' : '';
  const needCap = () => !!SITEKEY && !capToken;
  function loadTs() {
    return new Promise((res) => {
      if (window.turnstile) return res();
      const s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.async = true;
      s.onload = () => res(); s.onerror = () => res(); document.head.appendChild(s);
    });
  }
  async function mountCaptcha() {
    capToken = ''; capId = null;
    const box = root.querySelector('.auth-captcha'); if (!SITEKEY || !box) return;
    await loadTs();
    if (!window.turnstile) return setMsg('No se pudo cargar la verificación anti-robots');
    capId = window.turnstile.render(box, { sitekey: SITEKEY, callback: (t) => { capToken = t; }, 'expired-callback': () => { capToken = ''; }, 'error-callback': () => { capToken = ''; } });
  }
  function resetCaptcha() { capToken = ''; if (SITEKEY && window.turnstile && capId !== null) { try { window.turnstile.reset(capId); } catch (e) { /* sin widget */ } } }

  const ART = ['peek', 'loaf', 'curious', 'box', 'sleep', 'face', 'loaf-b', 'peek-b', 'curious-b', 'box-b', 'peek', 'loaf'];
  function shell(title, sub, body) {
    root.innerHTML =
      '<div class="auth-hero" aria-hidden="true"><div>' + ART.map((a, i) => '<span class="c' + i % 5 + '"><img src="source/imgs/duke/' + a + '.webp" alt="" decoding="async"></span>').join('') + '</div></div>' +
      '<div class="auth-card">' +
      '<h1 class="auth-title">' + esc(title) + '</h1>' + (sub ? '<p class="auth-sub">' + esc(sub) + '</p>' : '') +
      '<form class="auth-form" novalidate>' + body + '</form></div>';
    if (body.indexOf('auth-captcha') > -1) mountCaptcha();
    return root.querySelector('form');
  }
  const field = (id, label, type, extra) =>
    '<label class="auth-field"><span>' + label + '</span><input id="' + id + '" name="' + id + '" type="' + type + '" ' + (extra || '') + '></label>';
  const msg = '<p class="auth-msg" role="alert" aria-live="polite"></p>';
  const setMsg = (t, ok) => { const m = root.querySelector('.auth-msg'); if (m) { m.textContent = t || ''; m.dataset.ok = ok ? '1' : ''; } };
  const busy = (on) => root.querySelectorAll('button, input').forEach((e) => { e.disabled = on; });

  function viewLogin() {
    const f = shell('Un mundo por explorar', 'Inicia sesión para continuar.',
      field('email', 'Correo', 'email', 'autocomplete="email" inputmode="email" required') +
      field('password', 'Contraseña', 'password', 'autocomplete="current-password" required') + capHtml + msg +
      '<button class="auth-primary" type="submit">Entrar</button>' +
      '<button class="auth-link" type="button" data-go="reset">Olvidé mi contraseña</button>' +
      '<div class="auth-alt">¿No tienes cuenta? <button class="auth-link" type="button" data-go="signup">Crear cuenta</button></div>');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = f.email.value.trim(), pw = f.password.value;
      if (!EMAIL.test(email) || !pw) return setMsg('Escribe tu correo y contraseña');
      if (needCap()) return setMsg('Completa la verificación anti-robots');
      busy(true); setMsg('');
      try { await B.signIn(email, pw, capToken); } catch (err) { setMsg(err.message); busy(false); resetCaptcha(); }
    });
  }

  function viewSignup() {
    const f = shell('Crea tu cuenta', 'Solo toma un minuto.',
      field('name', 'Nombre', 'text', 'autocomplete="name" maxlength="60" required') +
      field('username', 'Nombre de usuario', 'text', 'autocomplete="username" maxlength="30" autocapitalize="none" spellcheck="false" required') +
      field('email', 'Correo', 'email', 'autocomplete="email" inputmode="email" required') +
      field('birth', 'Fecha de nacimiento (solo mayores de 18)', 'date', 'autocomplete="bday" required') +
      field('password', 'Contraseña (mínimo 8 caracteres)', 'password', 'autocomplete="new-password" minlength="8" required') +
      capHtml + '<label class="auth-check"><input id="terms" type="checkbox"><span>Soy mayor de 18 años y acepto los <a href="terminos.html" target="_blank" rel="noopener">términos de uso</a> y la <a href="privacidad.html" target="_blank" rel="noopener">política de privacidad</a></span></label>' + msg +
      '<button class="auth-primary" type="submit">Crear cuenta</button>' +
      '<div class="auth-alt">¿Ya tienes cuenta? <button class="auth-link" type="button" data-go="login">Iniciar sesión</button></div>');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = { name: f.name.value.trim(), username: f.username.value.trim().toLowerCase(), email: f.email.value.trim(), birthDate: f.birth.value, password: f.password.value };
      if (!v.name) return setMsg('Escribe tu nombre');
      if (!USER.test(v.username)) return setMsg('El usuario: 3 a 30 caracteres, letras minúsculas, números, punto o guion bajo');
      if (!EMAIL.test(v.email)) return setMsg('Escribe un correo válido');
      if (!v.birthDate) return setMsg('Indica tu fecha de nacimiento');
      const age = (Date.now() - new Date(v.birthDate).getTime()) / 31557600000;
      if (!(age >= 18)) return setMsg('Debes tener al menos 18 años para crear una cuenta');
      if (v.password.length < 8) return setMsg('La contraseña debe tener al menos 8 caracteres');
      if (!f.terms.checked) return setMsg('Debes aceptar los términos y la política de privacidad');
      if (needCap()) return setMsg('Completa la verificación anti-robots');
      busy(true); setMsg('');
      try {
        const r = await B.signUp(Object.assign({ captchaToken: capToken }, v));
        if (!r.session) { viewNotice('Revisa tu correo', 'Te enviamos un enlace para confirmar tu cuenta. Después podrás iniciar sesión.'); }
      } catch (err) { setMsg(err.message); busy(false); resetCaptcha(); }
    });
  }

  function viewReset() {
    const f = shell('Recupera tu contraseña', 'Te enviaremos un enlace a tu correo.',
      field('email', 'Correo', 'email', 'autocomplete="email" inputmode="email" required') + capHtml + msg +
      '<button class="auth-primary" type="submit">Enviar enlace</button>' +
      '<button class="auth-link" type="button" data-go="login">Volver</button>');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!EMAIL.test(f.email.value.trim())) return setMsg('Escribe un correo válido');
      if (needCap()) return setMsg('Completa la verificación anti-robots');
      busy(true);
      try { await B.resetPassword(f.email.value.trim(), capToken); } catch (err) { /* misma respuesta siempre: no revelar si el correo existe */ }
      viewNotice('Revisa tu correo', 'Si existe una cuenta con ese correo, recibirás un enlace para elegir una nueva contraseña.');
    });
  }

  function viewNewPassword() {
    const f = shell('Nueva contraseña', 'Elige una contraseña de al menos 8 caracteres.',
      field('password', 'Nueva contraseña', 'password', 'autocomplete="new-password" minlength="8" required') + msg +
      '<button class="auth-primary" type="submit">Guardar</button>');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (f.password.value.length < 8) return setMsg('Debe tener al menos 8 caracteres');
      busy(true);
      try { await B.updatePassword(f.password.value); hide(); } catch (err) { setMsg(err.message); busy(false); }
    });
  }

  /* Segundo paso al iniciar sesión (solo si activaste el 2FA en Ajustes → Seguridad) */
  async function viewMfa() {
    root.dataset.mfa = '1';
    const f = shell('Verificación en dos pasos', 'Escribe el código de 6 dígitos de tu app de autenticación.',
      field('code', 'Código', 'text', 'inputmode="numeric" autocomplete="one-time-code" maxlength="7" required') + msg +
      '<button class="auth-primary" type="submit">Verificar</button>' +
      '<button class="auth-link" type="button" id="mfaOut">Usar otra cuenta</button>');
    f.querySelector('#mfaOut').onclick = async () => { try { await B.signOut(); } catch (e) { /* ya sin sesión */ } };
    let factor = null;
    try { factor = (await B.mfaFactors()).find((x) => x.status === 'verified') || null; } catch (e) { /* se avisa al enviar */ }
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const code = f.code.value.replace(/\s/g, '');
      if (!factor) return setMsg('No se encontró tu método de verificación');
      if (!/^\d{6}$/.test(code)) return setMsg('El código tiene 6 dígitos');
      busy(true); setMsg('');
      try { await B.mfaVerify(factor.id, code); location.reload(); } catch (err) { setMsg(err.message); busy(false); }
    });
  }
  async function mfaPending() {
    try { const a = await B.aal(); return a.nextLevel === 'aal2' && a.currentLevel !== 'aal2'; } catch (e) { return false; }
  }

  function viewNotice(title, text) {
    shell(title, text, '<button class="auth-primary" type="button" data-go="login">Volver a iniciar sesión</button>');
  }

  const VIEWS = { login: viewLogin, signup: viewSignup, reset: viewReset };
  root.addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b && VIEWS[b.dataset.go]) VIEWS[b.dataset.go](); });

  function show(view) { if (view !== viewMfa) delete root.dataset.mfa; root.hidden = false; document.documentElement.classList.add('auth-open'); (view || viewLogin)(); }
  function hide() { root.hidden = true; root.innerHTML = ''; document.documentElement.classList.remove('auth-open'); addLogout(); }

  /* Cerrar sesión: entrada al final de Ajustes */
  function addLogout() {
    const last = document.querySelector('.settings-menu-item[data-settings-screen="personalization"]');
    if (!last || document.getElementById('settingsLogout')) return;
    const item = document.createElement('div');
    item.className = 'settings-menu-item'; item.id = 'settingsLogout'; item.setAttribute('role', 'button'); item.tabIndex = 0;
    item.innerHTML = '<div class="smi-text"><span>Cerrar sesión</span></div>';
    const out = async () => { try { await B.signOut(); } catch (e) { /* ya se maneja en onAuth */ } };
    item.addEventListener('click', out);
    item.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') out(); });
    last.parentNode.appendChild(item);
  }

  /* IMPORTANTE: este callback NO puede ser async ni esperar llamadas de Supabase: la librería lo ejecuta dentro de su
     cerrojo interno y cualquier await a otra llamada de auth lo bloquea para siempre (la sesión «se pierde»).
     Por eso el trabajo se difiere con setTimeout. */
  B.onAuth((event, session) => {
    if (event === 'PASSWORD_RECOVERY') return show(viewNewPassword);
    if (!session) return show(viewLogin);
    if (root.dataset.mfa === '1') return;   // el código ya se está pidiendo: no borrar lo escrito
    setTimeout(async () => {
      if (event !== 'TOKEN_REFRESHED' && event !== 'MFA_CHALLENGE_VERIFIED' && await mfaPending()) return show(viewMfa);
      if (!root.hidden && event !== 'TOKEN_REFRESHED' && event !== 'INITIAL_SESSION') hide();
    }, 0);
  });
  B.session().then(async (s) => {
    if (!s) return show(viewLogin);
    if (await mfaPending()) return show(viewMfa);
    addLogout();
  });
})();
