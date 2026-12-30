/* v1.17 · Solo actúa dentro de la APK (window.AndroidApp): compartir, guardar archivos y color de las barras del sistema. */
(function () {
  'use strict';
  var app = window.AndroidApp;
  if (!app) return;
  /* v1.18 · Una sola sesión para las pantallas nativas y las web. Este archivo corre antes que supabase-js. */
  var KEY = app.sessionKey ? app.sessionKey() : '';
  var rawSet = Storage.prototype.setItem, rawRemove = Storage.prototype.removeItem;
  var userOf = function (v) { try { return JSON.parse(v).user.id; } catch (e) { return ''; } };
  /* Con verificación en dos pasos, la sesión solo pasa a lo nativo cuando ya se superó el segundo paso. */
  function complete(v) {
    try {
      var s = JSON.parse(v), two = (s.user.factors || []).some(function (f) { return f.status === 'verified'; });
      return !two || JSON.parse(atob(s.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).aal === 'aal2';
    } catch (e) { return false; }
  }
  if (KEY) {
    Storage.prototype.setItem = function (k, v) {
      rawSet.call(this, k, v);
      if (k === KEY && this === window.localStorage && complete(v)) app.saveSession(String(v));
    };
    Storage.prototype.removeItem = function (k) {
      rawRemove.call(this, k);
      if (k === KEY && this === window.localStorage) app.saveSession('');
    };
    try {
      var native = app.session(), local = localStorage.getItem(KEY);
      if (native) rawSet.call(localStorage, KEY, native);
      else if (local && complete(local)) app.saveSession(local);
    } catch (e) { /* sin almacenamiento */ }
  }
  /* Al volver desde el inicio nativo: toma la sesión más reciente; si cambió de cuenta, recarga. */
  window.svSync = function () {
    if (!KEY) return;
    var native = app.session(), local = localStorage.getItem(KEY);
    if (native && native !== local) {
      rawSet.call(localStorage, KEY, native);
      if (userOf(native) !== userOf(local)) location.reload();
    }
  };
  /* Abre la sección pedida desde el inicio nativo, cuando la app web ya está lista. */
  window.svOpen = function (section) {
    var go = function () {
      var tab = function (t) { var el = document.querySelector('.navbar .nav-icon[data-tab="' + t + '"]'); if (el) el.click(); };
      if (/^post-/.test(section)) { history.replaceState(history.state, '', location.pathname); location.hash = section; }
      else if (section === 'profile') { if (typeof openProfile === 'function') openProfile(myUsername); }
      else if (section === 'create') { var c = document.getElementById('navCreate'); if (c) c.click(); }
      else tab(section);
    };
    setTimeout(go, Math.max(0, 1500 - performance.now()));
  };
  /* El botón Inicio de la parte web vuelve a la pantalla nativa. */
  document.addEventListener('click', function (e) {
    var home = e.isTrusted && e.target.closest && e.target.closest('.navbar .nav-icon[data-tab="home"]');
    if (home && app.session()) { e.preventDefault(); e.stopImmediatePropagation(); app.home(); }
  }, true);
  /* v1.19 · Barras del teléfono transparentes: la web dibuja por debajo y usa estas medidas (--sv-top / --sv-bottom). */
  var html = document.documentElement;
  html.classList.add('sv-apk');
  window.svInsets = function () {
    if (!app.insets) return;
    var v = app.insets().split(',');
    html.style.setProperty('--sv-top', v[0] + 'px');
    html.style.setProperty('--sv-bottom', v[1] + 'px');
  };
  window.svInsets();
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
