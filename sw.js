/* Service Worker de socialinv: funciona sin conexión y reenvía la cola de mensajes. */
const VERSION = 'socialinv-v1.26.0';
const VENDOR_CACHE = 'socialinv-vendor-v1';   // archivos pesados: se bajan una sola vez
/* Caché PERSISTENTE de imágenes remotas (fotos de perfil, pulsos, historias, portadas…). Tiene nombre propio y NO se borra al
   actualizar la app (VERSION sí cambia en cada entrega): así las imágenes ya vistas siguen disponibles sin conexión. */
const IMG_CACHE = 'socialinv-img-v1';
const IMG_MAX = 300;      // máximo de imágenes guardadas; al pasarse se borran las más antiguas
const SHELL = [
  './source/js/59-editor-historias.js', './source/js/61-avisos-app.js', './source/css/editor-historias.css',
  './', './index.html', './styles.css', './manifest.json',
  './source/css/social.css', './source/css/polish.css', './source/css/Generales.css',
  './source/fonts/Paloseco-Medium.ttf',
  './source/imgs/user-default.png', './source/imgs/user-default-dark.png',
  './source/imgs/icon-192.png', './source/imgs/icon-512.png',
  './source/js/lib/colorthief-lite.js', './source/js/lib/svcolor.js', './source/css/stickers.css', './source/css/arco-historias.css', './source/css/notas.css', './source/js/29-stickers.js', './source/js/41-cubo-historias.js', './source/js/42-chispas.js', './source/css/chispas.css', './source/css/llamadas.css', './source/css/salas.css', './source/css/efectos.css', './source/js/45-efectos-ar.js', './source/css/minijuegos.css', './source/js/46-minijuegos.js', './source/js/44-salas.js', './source/css/design.css', './source/css/redesign.css', './source/css/neutral.css', './source/css/duke.css', './source/css/avatars.css', './source/css/app-feel.css', './source/css/system-bars.css', './source/js/lib/system-bars.js', './source/js/lib/android-bridge.js', './source/js/lib/cuenta.js', './source/js/lib/refrescar.js', './source/js/62-recomendaciones.js', './source/js/63-verificacion.js', './source/js/64-administrar.js', './source/js/65-movimiento.js', './source/js/66-camara.js', './source/js/67-live.js', './source/js/68-crear-pulso.js', './source/js/69-hilos.js', './source/js/70-escribir-y-tarjeta.js', './source/js/lib/texto-rico.js', './source/css/hilos.css', './source/css/crear-pulso.css', './source/css/historias.css', './source/css/movimiento.css', './source/js/lib/cristal.js', './source/css/cristal.css', './source/css/entrada.css', './source/js/lib/app-feel.js', './source/js/lib/avatar-default.js', './source/js/lib/imgcache.js', './source/js/lib/duke.js',
  './source/js/01-navegacion.js', './source/js/02-datos-tema-ajustes.js', './source/js/03-persistencia-offline.js',
  './source/js/04-perfil.js', './source/js/05-buscador-historias.js', './source/js/06-opciones-comentarios.js',
  './source/js/07-mensajeria.js', './source/js/08-compartir-compositor.js', './source/js/09-home-feed-quickpeek.js',
  './source/js/10-social.js', './source/js/11-aura.js', './source/js/12-extras.js', './source/js/13-ambient.js', './source/js/16-redesign.js', './source/js/14-persistencia.js', './source/js/15-home.js', './source/js/17-neutral.js', './source/js/config.js', './source/js/lib/backend.js', './source/js/18-auth.js', './source/js/19-sync-perfil.js', './source/js/20-sync-feed.js', './source/js/21-sync-relaciones.js', './source/js/lib/sync-util.js', './source/js/lib/like-sync.js', './source/js/22-sync-notificaciones.js', './source/js/23-sync-comentarios.js', './source/js/24-sync-historias.js', './source/js/25-sync-busqueda-cuenta.js', './source/js/26-sync-mensajes.js', './source/js/27-sync-listas.js', './source/js/28-sync-reels.js', './source/js/29-comunidades.js', './source/js/30-eventos.js', './source/js/31-moderacion.js', './source/js/32-seguridad.js', './source/js/33-admin.js', './source/js/34-swipe-nav.js', './source/js/35-reels-gestos.js', './source/js/36-enlaces.js', './source/js/37-notas.js', './source/js/lib/musica-nucleo.js', './source/js/lib/musica-proveedores.js', './source/js/lib/musica-reproductor.js', './source/js/lib/musica-letras.js', './source/js/50-musica.js', './source/js/51-musica-puente.js', './source/css/musica.css', './source/css/historia.css', './source/css/chat-neo.css', './source/js/52-historia.js', './source/js/53-chat-neo.js', './source/js/54-racha.js', './source/js/55-rediseno.js', './source/js/56-propuestas.js', './source/js/lib/flip.js', './source/js/58-chispas-historial.js', './source/imgs/duke/loaf.webp', './source/imgs/duke/loaf-b.webp', './source/imgs/duke/sleep.webp', './source/imgs/duke/box.webp', './source/imgs/duke/box-b.webp', './source/imgs/duke/peek.webp', './source/imgs/duke/peek-b.webp', './source/imgs/duke/curious.webp', './source/imgs/duke/curious-b.webp', './source/imgs/duke/face.webp', './source/imgs/duke/face-b.webp', './source/js/57-grupos.js', './source/css/rediseno.css', './source/css/racha.css', './source/imgs/hs-musica.webp', './source/imgs/hs-plantillas.webp', './source/imgs/hs-collage.webp', './source/js/38-autosync.js', './source/js/39-llamadas.js', './source/js/40-chat-fx.js', './source/css/pulso.css', './source/css/reels-mano.css', './source/css/reels-gestos.css', './source/css/seguridad.css', './source/css/lite.css', './source/js/lib/lite.js', './source/js/lib/actions.js', './source/js/lib/upload-big.js', './source/js/lib/upload-report.js', './source/js/lib/mp4-seg.js', './source/js/lib/seg-player.js', './source/js/lib/vid-opt.js', './terminos.html', './privacidad.html'
];

/* v1.17 · Dentro de la APK el código ya está en el teléfono: el worker solo guarda las imágenes remotas. */
const IN_APK = self.location.hostname === 'appassets.androidplatform.net';
self.addEventListener('install', (e) => {
  if (IN_APK) { self.skipWaiting(); return; }
  e.waitUntil(
    caches.open(VERSION)
      // allSettled-like: un archivo faltante no debe impedir la instalación
      .then((c) => Promise.all(SHELL.map((u) => c.add(new Request(u, { cache: 'no-cache' })).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => {
        const old = keys.filter((k) => k !== VERSION && k !== IMG_CACHE && k !== VENDOR_CACHE);
        return Promise.all(old.map((k) => caches.delete(k))).then(() => old.length > 0);
      })
      .then((wasUpdate) => self.clients.claim().then(() => wasUpdate))
      // Actualización (no primera instalación): recarga las pestañas abiertas para que NO sigan ejecutando código viejo de la caché
      .then((wasUpdate) => wasUpdate && self.clients.matchAll({ type: 'window' }).then((cs) => cs.forEach((c) => { try { c.navigate(c.url); } catch (err) { /* se recargará a mano */ } })))
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || !/^https?:/.test(req.url)) return;
  const sameOrigin = new URL(req.url).origin === self.location.origin;
  if (req.headers.has('range')) return; // el streaming de video lo maneja el navegador
  if (sameOrigin && IN_APK) return;
  if (sameOrigin) {
    // HTML: red primero. Si falla (sin red o error del servidor) se abre la copia guardada, nunca la pantalla de error.
    if (req.mode === 'navigate') {
      const esApp = /\/(index(\.html)?)?$/.test(new URL(req.url).pathname);
      // El navegador rechaza en una navegación las respuestas que vienen de una redirección: se reconstruyen.
      const limpia = async (r) => (r && r.redirected ? new Response(await r.blob(), { status: r.status, statusText: r.statusText, headers: r.headers }) : r);
      const guardada = () => caches.open(VERSION).then(async (c) => limpia((!esApp && await c.match(req, { ignoreSearch: true })) || await c.match('./index.html')));
      e.respondWith(fetch(req).then(async (r) => {
        if (r.status >= 400) return (await guardada()) || r;
        if (r.ok && esApp) { const copia = r.clone(); e.waitUntil(caches.open(VERSION).then((c) => c.put('./index.html', copia))); }
        return r;
      }).catch(guardada));
      return;
    }
    if (req.url.includes('/source/vendor/')) {
      e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => { if (r.ok) { const copia = r.clone(); caches.open(VENDOR_CACHE).then((c) => c.put(req, copia)); } return r; })));
      return;
    }
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => {
      if (r.ok) { const c = r.clone(); caches.open(VERSION).then((x) => x.put(req, c)); }
      return r;
    })));
  } else if (req.destination === 'image' && cacheableRemote(req.url)) {
    e.respondWith(remoteImage(req, e));
  }
});

/* v67 · Solo se intercepta lo que la CSP deja pedir con fetch() (connect-src): los discos de Supabase. Las demás imágenes remotas
   (carátulas de iTunes en *.mzstatic.com, GIF de GIPHY/KLIPY) están permitidas como <img> (img-src) pero NO como fetch():
   si el worker las interceptaba, su fetch() era bloqueado por connect-src y la imagen no cargaba. Sin respondWith, las carga el navegador directamente. */
const cacheableRemote = (url) => /(^|\.)supabase\.co$/.test(new URL(url).hostname);

/* Las URLs firmadas de Storage llevan un token que cambia en cada petición: la clave de caché es la ruta sin el token */
const imgKey = (url) => { const u = new URL(url); return /\/storage\/v1\/object\/sign\//.test(u.pathname) ? u.origin + u.pathname : url; };

async function trimImgCache(cache) {
  const keys = await cache.keys();
  if (keys.length > IMG_MAX) await Promise.all(keys.slice(0, keys.length - IMG_MAX + 30).map((k) => cache.delete(k)));
}

/* Imágenes remotas: primero la guardada (los archivos de Storage tienen nombre único, la guardada nunca queda vieja);
   si no está, se pide con CORS (respuesta que se puede guardar sin gastar cuota «opaca») y se conserva para la próxima vez
   y para cuando no haya conexión. Sin CORS o sin red: se intenta tal cual, y si falla la imagen cae a su respaldo. */
async function remoteImage(req, e) {
  const cache = await caches.open(IMG_CACHE), key = imgKey(req.url);
  const hit = await cache.match(key);
  if (hit) return hit;
  try {
    const r = await fetch(new Request(req.url, { mode: 'cors', credentials: 'omit' }));
    if (r.ok) { const keep = cache.put(key, r.clone()).then(() => trimImgCache(cache)).catch(() => {}); if (e && e.waitUntil) e.waitUntil(keep); }
    return r;
  } catch (err) {
    try { return await fetch(req); } catch (err2) { return Response.error(); }
  }
}

// Background Sync: avisa a las pestañas abiertas para que reenvíen los mensajes pendientes
self.addEventListener('sync', (e) => {
  if (e.tag === 'sync-pending-messages') {
    e.waitUntil(self.clients.matchAll({ includeUncontrolled: true }).then((cs) =>
      cs.forEach((c) => c.postMessage({ type: 'retry-pending' }))));
  }
});
