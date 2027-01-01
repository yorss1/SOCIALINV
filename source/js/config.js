/* Configuración pública del backend. Rellenar tras crear el proyecto en Supabase.
   La clave "anon" es PÚBLICA por diseño: la seguridad la dan las políticas RLS.
   NUNCA pongas aquí la clave "service_role". Si se deja vacío, la app funciona en modo local (como hasta ahora). */
window.SOCIALINV_CONFIG = {
  supabaseUrl: 'https://ugtnxgqxwjaylcsqifvt.supabase.co',      // p. ej. https://xxxxxxxx.supabase.co
  supabaseAnonKey: 'sb_publishable_1e_RxXFRykKWXhTnLJRlzA_KwfisWaO',   // Settings → API → anon public
  publicUrl: '',   // v1.17: dirección pública para los enlaces compartidos. GitHub la rellena sola al compilar la APK
  previewUrl: 'https://socilinks.yorss01.workers.dev',   // v1.23: URL de tu Worker backend/cloudflare/enlaces.js (vista previa de enlaces con foto y nombre)
  klipyKey: 'kGUbUjjFY3xAxbXmGtXY1VNLMdT1NVg5o7qVVX1KxxQA2TVHrZLLEG0qTHkph7di',   // OPCIONAL: clave de KLIPY (partner.klipy.com → API Keys). Es el sustituto de Tenor (cerró su API el 30-jun-2026). Tiene prioridad sobre GIPHY
  iceServers: [],  // OPCIONAL (v72): servidores TURN para llamadas en redes móviles estrictas, p. ej. [{ urls: 'turn:HOST:3478', username: '…', credential: '…' }]. Vacío = solo STUN público de Google. Ver docs/GUIA_LLAMADAS.md
  syncTools: '',   // OPCIONAL (v73): URL de tu Worker backend/cloudflare/sync-tools.js. Activa la sincronización automática por reconocimiento de voz y lectura del audio sin CORS. Ver docs/GUIA_SINCRONIZACION_AUTOMATICA.md
  giphyKey: '',   // OPCIONAL: clave gratuita de GIPHY (developers.giphy.com) para el buscador de GIF del chat. Vacío = sin buscador (los stickers propios siguen funcionando)
  jamendoClientId: '',   // OPCIONAL (v85): client_id GRATUITO de developer.jamendo.com. Activa Jamendo (música Creative Commons) en el selector de música
  musicProxy: '',   // OPCIONAL (v85): URL de tu Worker backend/cloudflare/music-proxy.js. Necesario para Audius y Deezer
  musicDeezer: false,   // OPCIONAL (v85): true activa Deezer (apagado: lee antes sus condiciones de uso). Ver docs/GUIA_MUSICA_PROVEEDORES.md
  turnstileSiteKey: ''   // clave PÚBLICA de Cloudflare Turnstile (opcional; ver backend/README.md, paso 7)
};
/* Base de los enlaces que se comparten (dentro de la APK location.origin no sirve fuera del teléfono). */
window.svShareBase = function () { return window.SOCIALINV_CONFIG.publicUrl || location.origin + location.pathname; };
/* Enlace para compartir: con previewUrl lleva vista previa; si no, va directo a la página de la app. */
window.svShareLink = function (kind, id) {
  var p = window.SOCIALINV_CONFIG.previewUrl, k = { post: 'p', reel: 'p', user: 'u', event: 'e', group: 'g' }[kind];
  if (p && k) return p.replace(/\/$/, '') + '/' + k + '/' + encodeURIComponent(id);
  return window.svShareBase() + '#' + (kind === 'user' ? '@' + id : kind + '-' + id);
};
/* Dentro de la APK, un enlace de recuperación de contraseña solo vale si se pidió desde este teléfono en la última hora
   (así un enlace ajeno no puede meter a nadie en la cuenta de otra persona). */
(function () {
  if (location.hostname !== 'appassets.androidplatform.net' || !/access_token=/.test(location.hash)) return;
  var t = 0; try { t = Number(localStorage.getItem('sv_reset_at')); } catch (e) { /* sin almacenamiento */ }
  if (!/type=recovery/.test(location.hash) || Date.now() - t > 3600000) history.replaceState(null, '', location.pathname);
})();
