/* v1.17 · Solo actúa dentro de la APK (window.AndroidApp): compartir, guardar archivos y color de las barras del sistema. */
(function () {
  'use strict';
  var app = window.AndroidApp;
  if (!app) return;
  navigator.share = function (d) {
    d = d || {};
    if (d.files) return Promise.reject(new TypeError('Compartir archivos no disponible'));
    app.share([d.text, d.url].filter(Boolean).join(' ') || d.title || '');
    return Promise.resolve();
  };
  function save(a) {
    var name = a.download || 'socialinv';
    window.svBlobOf(a.href).then(function (blob) {
      var r = new FileReader();
      r.onload = function () { app.save(String(r.result).split(',')[1] || '', name, blob.type || 'application/octet-stream'); };
      r.readAsDataURL(blob);
    });
  }
  var isFile = function (a) { return a && a.hasAttribute('download') && /^(blob:|data:)/.test(a.href); };
  var click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { if (isFile(this)) save(this); else click.call(this); };
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[download]');
    if (isFile(a)) { e.preventDefault(); save(a); }
  }, true);
  var last = '';
  function bars() {
    var m = document.querySelector('meta[name="theme-color"]'), c = m && m.content;
    if (c && c !== last && /^#[0-9a-f]{6}$/i.test(c)) { last = c; app.barColor(c); }
  }
  new MutationObserver(bars).observe(document.head, { attributes: true, subtree: true, attributeFilter: ['content'] });
  document.addEventListener('DOMContentLoaded', bars);
})();
