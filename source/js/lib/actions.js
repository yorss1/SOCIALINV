/* Acciones declarativas (data-act). La política de seguridad del sitio (CSP) NO permite atributos onclick/onerror en línea
   (bloquean la ejecución de scripts inyectados), así que cada botón declara su acción con data-act y se resuelve aquí.
   Va en fase de CAPTURA para que ningún stopPropagation de otra parte la impida. */
(function () {
  'use strict';
  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
    if (!el) return;
    var a = el.getAttribute('data-act'), arg = el.getAttribute('data-arg');
    if (a === 'closeTop') { if (typeof closeTopNavView === 'function') closeTopNavView(); }
    else if (a === 'toggleActive') el.classList.toggle('active');
    else if (a === 'exec') { document.execCommand(el.getAttribute('data-cmd')); var c = document.getElementById('composerCaptionDiv'); if (c) c.focus(); }
    else if (a === 'openComposer') { if (typeof openComposer === 'function') openComposer(arg); }
    else if (a === 'gotoTab') { var t = document.querySelector('.navbar .nav-icon[data-tab="' + arg + '"]'); if (t) t.click(); }
    else if (a === 'composerClear') { if (typeof compFiles !== 'undefined') { compFiles = []; if (typeof renderComposer === 'function') renderComposer(); } }
  }, true);
  /* Imagen de respaldo si falla la carga (antes: onerror en línea, bloqueado por la CSP).
     Una foto de perfil que no carga (archivo borrado, sin red) muestra la imagen por defecto, no un hueco en blanco. */
  var AV = '.post-avatar img, .story-ring-inner img, .story-inner img, .stack-avatar img, .foto, .reel-circle-ft, .sr-avatar, .dv-card-av, .dv-person-row img, .cl-avatar, .cb-avatar, .cd-avatar img, .fl-avatar';
  document.addEventListener('error', function (e) {
    var t = e.target;
    if (!t || t.tagName !== 'IMG' || t.__fb) return;
    var fb = t.getAttribute('data-fallback');
    if (!fb && t.matches && t.matches(AV)) fb = 'source/imgs/user-default.png';
    if (fb) { t.__fb = 1; t.src = fb; }
  }, true);
})();
