/* v1.21 · Cambio de cuenta limpio. Corre antes que el resto de la app: si la sesión es de otra cuenta (o ya no hay),
   borra lo que guardó la anterior ANTES de que ningún módulo lo lea, y al cerrar sesión impide que se vuelva a escribir. */
(function () {
  'use strict';
  var OWNER = 'sv_owner';
  /* De la cuenta (no del teléfono): todo socialinv_* salvo el modo ligero, copias sv_snap, chats y salas */
  var MINE = /^(socialinv_(?!lite$)|sv_snap:|sv_chat_extra|sv_reset_at|chatbg|svroom-tok:)/;
  var SESSION = /^sb-[a-z0-9]+-auth-token$/;
  var proto = Storage.prototype, set = proto.setItem, remove = proto.removeItem, closed = false;
  var uidOf = function (v) { try { return JSON.parse(v).user.id || ''; } catch (e) { return ''; } };

  function wipe() {
    Object.keys(localStorage).forEach(function (k) { if (MINE.test(k)) remove.call(localStorage, k); });
    try { ['socialinv-chat-cache', 'sv-historias', 'socialinv_borradores'].forEach(function (n) { indexedDB.deleteDatabase(n); }); } catch (e) { /* sin IndexedDB */ }
  }

  try {
    var session = Object.keys(localStorage).filter(function (k) { return SESSION.test(k); })[0];
    var uid = session ? uidOf(localStorage.getItem(session)) : '';
    var owner = localStorage.getItem(OWNER) || localStorage.getItem('socialinv_uid') || '';
    if (owner && owner !== uid) { wipe(); remove.call(localStorage, OWNER); }
    if (uid) set.call(localStorage, OWNER, uid);

    proto.setItem = function (k, v) {
      var local = this === window.localStorage;
      if (local && closed && MINE.test(k)) return;              // la página que se está cerrando ya no puede reescribir
      if (local && SESSION.test(k)) {
        var next = uidOf(v), prev = localStorage.getItem(OWNER);
        if (next && (closed || (prev && prev !== next))) {      // entró otra cuenta sin recargar
          wipe(); set.call(this, OWNER, next); set.call(this, k, v); closed = true; location.reload(); return;
        }
        if (next) set.call(this, OWNER, next);
      }
      set.call(this, k, v);
    };
    proto.removeItem = function (k) {
      if (this === window.localStorage && SESSION.test(k) && localStorage.getItem(k) !== null) {   // cerrar sesión
        closed = true; wipe(); remove.call(this, OWNER);
      }
      remove.call(this, k);
    };
  } catch (e) { /* sin almacenamiento */ }
})();
