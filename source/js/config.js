/* Configuración pública del backend. Rellenar tras crear el proyecto en Supabase.
   La clave "anon" es PÚBLICA por diseño: la seguridad la dan las políticas RLS.
   NUNCA pongas aquí la clave "service_role". Si se deja vacío, la app funciona en modo local (como hasta ahora). */
window.SOCIALINV_CONFIG = {
  supabaseUrl: 'https://ugtnxgqxwjaylcsqifvt.supabase.co',      // p. ej. https://xxxxxxxx.supabase.co
  supabaseAnonKey: 'sb_publishable_1e_RxXFRykKWXhTnLJRlzA_KwfisWaO',   // Settings → API → anon public
  klipyKey: 'kGUbUjjFY3xAxbXmGtXY1VNLMdT1NVg5o7qVVX1KxxQA2TVHrZLLEG0qTHkph7di',   // OPCIONAL: clave de KLIPY (partner.klipy.com → API Keys). Es el sustituto de Tenor (cerró su API el 30-jun-2026). Tiene prioridad sobre GIPHY
  giphyKey: '',   // OPCIONAL: clave gratuita de GIPHY (developers.giphy.com) para el buscador de GIF del chat. Vacío = sin buscador (los stickers propios siguen funcionando)
  turnstileSiteKey: ''   // clave PÚBLICA de Cloudflare Turnstile (opcional; ver backend/README.md, paso 7)
};
