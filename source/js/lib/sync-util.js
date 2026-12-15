/* Utilidades compartidas por los módulos de sincronización (19–25) */
if (window.SvBackend && window.SvBackend.enabled) document.documentElement.classList.add('sv-connected');
window.SvSync = (function () {
  'use strict';
  let last = '';
  return {
    UUID: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    rel: function (iso) {
      const s = (Date.now() - new Date(iso).getTime()) / 1000;
      if (s < 60) return 'Ahora';
      if (s < 3600) return 'Hace ' + Math.floor(s / 60) + ' m';
      if (s < 86400) return 'Hace ' + Math.floor(s / 3600) + ' h';
      if (s < 604800) return 'Hace ' + Math.floor(s / 86400) + ' d';
      return 'Hace ' + Math.floor(s / 604800) + ' sem';
    },
    /* Avisos: el texto del servidor se ESCAPA (showAppToast acepta HTML) y el mismo aviso puede repetirse pasados 3 s */
    toast: function (t) {
      if (/failed to fetch|load failed|networkerror|network request failed/i.test(String(t))) t = 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo otra vez';
      if (t === last || typeof showAppToast !== 'function') return;
      last = t; clearTimeout(this._lt); this._lt = setTimeout(function () { last = ''; }, 3000);
      showAppToast(String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }));
    },
    clearToast: function () { last = ''; },
    ensureUser: function (a) { if (typeof window.svEnsureUser === 'function') window.svEnsureUser(a); },
    file: async function (src, name) { const b = await window.svBlobOf(src); return (typeof File !== 'undefined' && b instanceof File) ? b : new File([b], name, { type: b.type || 'image/jpeg' }); }
  };
})();
