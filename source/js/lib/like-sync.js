/* =====================================================
   lib/like-sync — «Me gusta» que antes solo se veían en pantalla (v72)
   · Doble toque en un pulso: usaba handleAddLike, que NO pasaba por la sincronización del servidor (solo toggleLike lo hacía), así
     que el me gusta desaparecía al recargar. Ahora handleAddLike también se guarda (y se deshace si el servidor lo rechaza).
   · Historias: el me gusta (botón y doble toque) se guarda en story_likes y avisa a la persona dueña con una notificación.
   Se escribe como instaladores que reciben el backend, para poder probarlos con un backend simulado.
   ===================================================== */
(function () {
  'use strict';
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const isOn = (b) => !!b && (b.classList.contains('active') || b.classList.contains('liked'));

  function posts(B, toast) {
    const add = window.handleAddLike, tog = window.toggleLike; if (typeof add !== 'function') return;
    window.handleAddLike = function (btn, sel) {
      const was = isOn(btn), r = add.apply(this, arguments);
      const post = btn && btn.closest && btn.closest('.post'), id = post && post.dataset.postId;
      if (!was && isOn(btn) && id && UUID.test(id)) {
        B.setLike(id, true).catch((e) => { if (typeof tog === 'function' && isOn(btn)) tog.call(window, btn, sel); if (toast) toast(e.message); });
      }
      return r;
    };
  }

  /* getCurrent() → la historia que se está viendo ({sid, liked}); liked = Set de ids con me gusta (se rellena al cargar) */
  function stories(B, toast, getCurrent, liked, likeBtn) {
    const push = (st, on) => {
      if (!st || !st.sid || !UUID.test(String(st.sid))) return;
      if (on === liked.has(st.sid)) return;
      if (on) liked.add(st.sid); else liked.delete(st.sid);
      B.setStoryLike(st.sid, on).catch((e) => { if (on) liked.delete(st.sid); else liked.add(st.sid); st.liked = !on; if (likeBtn) likeBtn.classList.toggle('liked', !on); if (toast) toast(e.message); });
    };
    const dbl = window.doStoryLike;
    if (typeof dbl === 'function') window.doStoryLike = function () { const st = getCurrent(), was = !!(st && st.liked), r = dbl.apply(this, arguments); if (st && !was && st.liked) push(st, true); return r; };
    if (likeBtn) likeBtn.addEventListener('click', () => { const st = getCurrent(); if (st) push(st, !!st.liked); });   // 05 ya cambió st.liked: aquí se lee el estado nuevo
  }

  window.SvLikeSync = { posts, stories };
})();
