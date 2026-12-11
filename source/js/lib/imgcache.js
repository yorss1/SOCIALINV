/* Guarda en la caché persistente de imágenes (la misma que usa sw.js) una imagen que ACABAMOS de subir, bajo su dirección
   pública. Así una foto de perfil, un pulso o una historia recién publicados se siguen viendo aunque la conexión se corte
   justo después de subirlos (sin esto, la dirección pública aún no estaría en la caché y saldría un hueco).
   Solo imágenes; no hace nada si el navegador no tiene Cache Storage. Debe usar el mismo nombre que IMG_CACHE de sw.js. */
(function () {
  'use strict';
  var NAME = 'socialinv-img-v1';
  window.SvImgCache = {
    NAME: NAME,
    keep: function (url, blob) {
      try {
        if (!window.caches || !url || !blob || !/^image\//i.test(blob.type || '')) return;
        window.caches.open(NAME).then(function (c) { return c.put(url, new Response(blob, { headers: { 'Content-Type': blob.type } })); }).catch(function () { /* sin espacio o sin permiso: no pasa nada */ });
      } catch (e) { /* solo es una mejora */ }
    }
  };
})();
