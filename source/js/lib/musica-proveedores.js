/* SOCIALINV · Música (proveedores) — v85
   Cada proveedor traduce SU API a la pista normalizada de musica-nucleo.js. Código propio, escrito desde la documentación pública de cada servicio.
   Configuración (source/js/config.js → window.SOCIALINV_CONFIG):
     jamendoClientId : client_id gratuito de developer.jamendo.com (sin él, Jamendo queda «sin configurar»)
     musicProxy      : URL de tu Worker backend/cloudflare/music-proxy.js (necesario para Audius y Deezer; sin él quedan «sin configurar»)
     musicDeezer     : true para activar Deezer (apagado por defecto: lee antes sus condiciones de uso)
     musicOff        : ['jamendo', …] ids a desactivar
     commercial      : true si algún día la app deja de ser no comercial → se excluyen las pistas CC «NC»
   Fuentes que NO sirven para fragmentos en contenido social quedan registradas con política 'no' y su motivo: la interfaz las muestra como
   «no disponible» y la búsqueda nunca las consulta. */
(function (root) {
  'use strict';
  var M = root.SvMusic || (typeof require === 'function' ? require('./musica-nucleo.js') : null);
  if (!M) return;
  var off = function (cfg, id) { return (cfg.musicOff || []).indexOf(id) >= 0; };
  var j = function (r) { if (!r.ok) { var e = new Error('HTTP ' + r.status); e.status = r.status; throw e; } return r.json(); };
  var enc = encodeURIComponent;
  var dflt = function (cfg) { return cfg || {}; };

  /* ---------- Apple · iTunes Search API (sin clave; previsualización de 30 s de uso promocional) ---------- */
  M.register({
    id: 'itunes', name: 'Apple Music (previews)', rank: 1, limitPerMin: 15,
    social: { clips: 'yes', reason: 'Previsualizaciones de 30 s pensadas para promoción, con enlace y atribución a Apple Music' },
    hosts: { audio: /^https:\/\/(audio-ssl\.itunes\.apple\.com|[a-z0-9.-]+\.mzstatic\.com)\/[A-Za-z0-9\/_.,@%-]+$/i, art: /^https:\/\/[a-z0-9.-]+\.mzstatic\.com\/[A-Za-z0-9\/_.,@%-]+$/i, link: /^https:\/\/(music|itunes)\.apple\.com\/[A-Za-z0-9\/_.,@%?=&+-]+$/i },
    resolvesAudio: true,
    enabled: function (c) { return !off(dflt(c), 'itunes'); }, configured: function () { return true; },
    search: function (q, o) {
      return fetch('https://itunes.apple.com/search?media=music&entity=song&limit=15&term=' + enc(q), { signal: o.signal }).then(j).then(function (d) {
        return (d.results || []).filter(function (x) { return x.trackName && x.artistName && x.previewUrl; }).map(function (x) {
          return { pid: String(x.trackId || '').replace(/\D/g, ''), title: x.trackName, artist: x.artistName, album: x.collectionName,
            art: x.artworkUrl100, durSec: 30, audio: x.previewUrl, audioKind: 'preview', link: x.trackViewUrl, explicit: x.trackExplicitness === 'explicit' };
        });
      });
    },
    /* Apple cambia las URL de preview con el tiempo: se pide una nueva por trackId */
    resolve: function (clip, o) {
      return fetch('https://itunes.apple.com/lookup?id=' + enc(clip.i), { signal: o.signal }).then(j).then(function (d) {
        var x = (d.results || [])[0]; if (!x || !x.previewUrl) throw new Error('la pista ya no tiene previsualización'); return { url: x.previewUrl };
      });
    }
  });

  /* ---------- Jamendo · música con licencia Creative Commons (client_id gratuito; 35 000 consultas/mes sin uso comercial) ---------- */
  var JAM_ND = /\/by(-nc)?-nd\//i;       // «sin obras derivadas»: recortar un fragmento podría contarse como obra derivada → se excluye
  var JAM_NC = /-nc(-|\/)/i;
  M.register({
    id: 'jamendo', name: 'Jamendo (Creative Commons)', rank: 4, limitPerMin: 30,
    social: { clips: 'conditional', reason: 'Cada pista trae su licencia CC: se excluyen las «sin derivadas» (ND) y, si la app fuese comercial, las «NC». Requiere atribución' },
    hosts: { audio: /^https:\/\/[a-z0-9.-]+\.jamendo\.com\/[A-Za-z0-9\/_.,@%?=&+:-]*$/i, art: /^https:\/\/[a-z0-9.-]+\.jamendo\.com\/[A-Za-z0-9\/_.,@%?=&+:-]*$/i, link: /^https:\/\/(www\.)?jamendo\.com\/[A-Za-z0-9\/_.,@%?=&+-]*$/i },
    enabled: function (c) { return !off(dflt(c), 'jamendo'); }, configured: function (c) { return !!dflt(c).jamendoClientId; },
    search: function (q, o) {
      var cfg = dflt(o.cfg), u = 'https://api.jamendo.com/v3.0/tracks/?format=json&limit=20&audioformat=mp32&imagesize=300&include=licenses&search=' + enc(q) + '&client_id=' + enc(cfg.jamendoClientId);
      return fetch(u, { signal: o.signal }).then(j).then(function (d) {
        if (d.headers && d.headers.status && d.headers.status !== 'success') throw new Error(d.headers.error_message || 'Jamendo rechazó la consulta');
        return (d.results || []).filter(function (x) {
          var lic = x.license_ccurl || ''; if (!lic || JAM_ND.test(lic)) return false; if (cfg.commercial && JAM_NC.test(lic)) return false; return !!x.audio;
        }).map(function (x) {
          var code = (String(x.license_ccurl).match(/licenses\/([a-z-]+)\//i) || [])[1] || 'cc';
          return { pid: String(x.id), title: x.name, artist: x.artist_name, album: x.album_name, art: x.image || x.album_image, durSec: Number(x.duration), audio: x.audio, audioKind: 'full',
            link: x.shareurl, license: { code: 'cc-' + code, url: x.license_ccurl } };
        });
      });
    }
  });

  /* ---------- Audius · catálogo abierto (Open Music License). El audio sale por NUESTRO Worker (la CSP no admite los nodos dinámicos de Audius) ---------- */
  var proxy = function (cfg) { return String(dflt(cfg).musicProxy || '').replace(/\/+$/, ''); };
  M.register({
    id: 'audius', name: 'Audius', rank: 3, limitPerMin: 30, resolvesAudio: true, noUrls: true,
    social: { clips: 'conditional', reason: 'Solo pistas que su artista deja abiertas a apps de terceros (Open Music License) y sin acceso restringido' },
    hosts: { audio: /^https:\/\/[a-z0-9.-]+\/audius\/stream\?id=[A-Za-z0-9]{1,16}$/i, art: /^https:\/\/[a-z0-9.-]+\/[A-Za-z0-9\/_.,@%?=&+:-]*$/i, link: /^https:\/\/audius\.co\/[A-Za-z0-9\/_.,@%?=&+-]*$/i },
    enabled: function (c) { return !off(dflt(c), 'audius'); }, configured: function (c) { return !!proxy(c); },
    search: function (q, o) {
      var base = proxy(o.cfg);
      return fetch(base + '/audius/search?q=' + enc(q), { signal: o.signal }).then(j).then(function (d) {
        return (d.data || []).filter(function (x) { return x.is_streamable && x.id && !(x.access && x.access.stream === false) && !x.stream_conditions; }).map(function (x) {
          var art = x.artwork && (x.artwork['480x480'] || x.artwork['150x150']);
          return { pid: String(x.id), title: x.title, artist: x.user && x.user.name, album: '', art: art, durSec: Number(x.duration), audio: base + '/audius/stream?id=' + enc(x.id), audioKind: 'full',
            link: x.permalink ? 'https://audius.co' + x.permalink : '', license: { code: 'oml', url: '' } };
        });
      });
    },
    resolve: function (clip, o) { return Promise.resolve({ url: proxy(o.cfg) + '/audius/stream?id=' + enc(clip.i), store: false }); },
    artUrl: function (clip, cfg) { return proxy(cfg) ? proxy(cfg) + '/audius/art?id=' + enc(clip.i) : ''; }
  });

  /* ---------- Deezer · extractos de 30 s (APAGADO por defecto; sin CORS: pasa por el Worker) ---------- */
  M.register({
    id: 'deezer', name: 'Deezer (previews)', rank: 2, limitPerMin: 20,
    social: { clips: 'conditional', reason: 'Extractos de 30 s de su API pública; sus derechos de streaming pueden cambiar sin aviso. Actívalo solo tras leer sus condiciones' },
    hosts: { audio: /^https:\/\/[a-z0-9-]+\.dzcdn\.net\/[A-Za-z0-9\/_.,@%?=&+:-]*$/i, art: /^https:\/\/[a-z0-9-]+\.dzcdn\.net\/[A-Za-z0-9\/_.,@%?=&+:-]*$/i, link: /^https:\/\/www\.deezer\.com\/[A-Za-z0-9\/_.,@%?=&+-]*$/i },
    enabled: function (c) { return dflt(c).musicDeezer === true && !off(dflt(c), 'deezer'); }, configured: function (c) { return !!proxy(c); },
    search: function (q, o) {
      return fetch(proxy(o.cfg) + '/deezer/search?q=' + enc(q), { signal: o.signal }).then(j).then(function (d) {
        return (d.data || []).filter(function (x) { return x.preview && x.title && x.artist; }).map(function (x) {
          return { pid: String(x.id), title: x.title, artist: x.artist.name, album: x.album && x.album.title, art: x.album && (x.album.cover_medium || x.album.cover), durSec: 30,
            audio: x.preview, audioKind: 'preview', link: x.link, isrc: x.isrc, explicit: !!x.explicit_lyrics };
        });
      });
    }
  });

  /* ---------- Fuentes de Mochy Music que NO se pueden usar para fragmentos sociales (se documentan, no se consultan) ---------- */
  var blocked = function (id, name, reason) {
    M.register({ id: id, name: name, rank: 90, social: { clips: 'no', reason: reason }, hosts: { audio: /^$/, art: /^$/, link: /^$/ },
      enabled: function () { return false; }, configured: function () { return false; }, search: function () { return Promise.resolve([]); } });
  };
  blocked('applefull', 'Apple Music (suscripción)', 'El audio completo va cifrado (DRM) y solo se reproduce dentro de la sesión de quien paga; no se puede incrustar en contenido de otras personas');
  blocked('spotify', 'Spotify', 'No entrega audio reutilizable en contenido de terceros; solo enlaces. Úsalo como enlace «escuchar en», no como fuente de fragmentos');
  blocked('monochrome', 'Monochrome', 'Reparte audio de un servicio comercial a través de servidores comunitarios sin licencia para redistribuirlo');
  blocked('jiosaavn', 'JioSaavn', 'Su API no es pública: el enlace del audio viene cifrado con una clave embebida en sus apps; usarlo sería saltarse esa protección');
  blocked('navidrome', 'Navidrome / Subsonic', 'Es la biblioteca personal de quien lo instala: sirve para escuchar en privado, pero compartir fragmentos exige derechos que SOCIALINV no puede comprobar');
})(typeof window !== 'undefined' ? window : globalThis);
