/* =====================================================
   28 — Reels (video corto) con Supabase (Fase 2 · requiere migracion9.sql)
   · Con sesión iniciada los reels son los reales (recientes de cuentas públicas); los de ejemplo se retiran.
   · Publicar un reel desde el compositor sube el video y lo crea en el servidor.
   · Me gusta y comentarios usan la misma infraestructura que los pulsos.
   Eliminar reel propio: botón de papelera (08-compartir-compositor.js) → B.deletePost.
   Paginación: al acercarte al último reel cargado se piden los 20 anteriores (get_reels con p_before). La pestaña «Amigos» está en 16-redesign.js.
   Pendiente: estadísticas.
   ===================================================== */
(function () {
  'use strict';
  const B = window.SvBackend, U = window.SvSync;
  if (!B || !B.enabled) return;

  const synced = new Map();            // reelId -> ¿tiene mi me gusta el servidor?
  const uploading = new Set(), failed = new Set();
  let started = false, oldest = null, exhausted = false, loadingMore = false;
  const PAGE = 20;
  const likeBtn = (el) => el.querySelector('.reel-action.like-btn');
  const isLiked = (btn) => !!btn && (btn.classList.contains('active') || btn.classList.contains('liked'));

  function add(row, atTop) {
    if (!row.author || !(row.media || [])[0]) return;
    if (reelsScroll.querySelector('[data-reel-id="' + row.id + '"]')) return;
    U.ensureUser(row.author);
    const m = row.media[0];
    const html = buildReelItemHTML({
      reelId: row.id, mediaKind: m.type === 'video' ? 'video' : 'image', mediaUrl: m.url, username: row.author.username,
      avatarUrl: row.author.avatar_url || 'source/imgs/user-default.png', caption: row.caption || '',
      likeCount: row.likes_count || 0, commentCount: row.comments_count || 0, seg: !!(m.type === 'video' && m.seg && window.SvSegPlayer && SvSegPlayer.validate(m.seg, m.url))
    });
    reelsScroll.insertAdjacentHTML(atTop ? 'afterbegin' : 'beforeend', html);
    const el = reelsScroll.querySelector('[data-reel-id="' + row.id + '"]');
    if (row.clip) el.dataset.clip = JSON.stringify(row.clip);   // v85
    if (m.type === 'video' && m.seg && el.querySelector('canvas.reel-media-bg')) el._seg = { seg: m.seg, url: m.url };   // v51: vídeo por segmentos (lib/seg-player.js)
    initReelInteractions(el); bindCommentButtons(el); bindReelShare(el);
  }

  async function load(before) {
    try {
      const rows = await B.reels(before);
      rows.forEach((r) => add(r, false));
      if (rows.length) oldest = rows[rows.length - 1].created_at || oldest;
      if (rows.length < PAGE) exhausted = true;            // la página vino corta: no hay más reels antiguos
      const ids = rows.map((r) => r.id);
      if (window.svReelTools) svReelTools.decorateRows(ids);   // v82: etiqueta de juego
      const liked = new Set(await B.myLikes(ids));
      ids.forEach((id) => { const el = reelsScroll.querySelector('[data-reel-id="' + id + '"]'); const b = el && likeBtn(el); if (b && liked.has(id)) b.classList.add('active', 'liked'); synced.set(id, liked.has(id)); });
      U.clearToast();
    } catch (err) { U.toast(err.message); }
    watchEnd();
  }

  /* Deslizar para actualizar: solo entran arriba los reels que aún no estaban */
  async function loadNew() {
    try {
      const rows = await B.reels();
      const fresh = rows.filter((r) => !reelsScroll.querySelector('[data-reel-id="' + r.id + '"]'));
      if (!fresh.length) return;
      fresh.slice().reverse().forEach((r) => add(r, true));
      const ids = fresh.map((r) => r.id);
      if (window.svReelTools) svReelTools.decorateRows(ids);
      const liked = new Set(await B.myLikes(ids));
      ids.forEach((id) => { const el = reelsScroll.querySelector('[data-reel-id="' + id + '"]'); const b = el && likeBtn(el); if (b && liked.has(id)) b.classList.add('active', 'liked'); synced.set(id, liked.has(id)); });
      reelsScroll.scrollTop = 0;
    } catch (err) { U.toast(err.message); }
  }

  /* Paginación: un centinela invisible tras el último reel pide la página siguiente cuando queda menos de una pantalla */
  let sentinel = null, io = null;
  function watchEnd() {
    if (exhausted) { if (sentinel) { if (io) io.disconnect(); sentinel.remove(); sentinel = null; } return; }
    if (!sentinel) {
      sentinel = document.createElement('div'); sentinel.id = 'reelsSentinel'; sentinel.setAttribute('aria-hidden', 'true'); sentinel.style.cssText = 'height:1px;scroll-snap-align:none';
      io = new IntersectionObserver(async (en) => {
        if (!en[0].isIntersecting || exhausted || loadingMore || !oldest) return;
        loadingMore = true; try { await load(oldest); } finally { loadingMore = false; }
      }, { root: reelsScroll, rootMargin: '100% 0px' });
      io.observe(sentinel);
    }
    reelsScroll.appendChild(sentinel);                      // siempre el último hijo
  }

  async function poll() {
    // Me gusta
    reelsScroll.querySelectorAll('.reel-item').forEach(async (el) => {
      const id = el.dataset.reelId; if (!U.UUID.test(String(id))) return;
      const b = likeBtn(el), now = isLiked(b);
      if (!synced.has(id)) synced.set(id, now);
      if (now === synced.get(id)) return;
      synced.set(id, now);
      try { await B.setLike(id, now); } catch (err) { synced.set(id, !now); if (b) b.classList.toggle('active', !now), b.classList.toggle('liked', !now); U.toast(err.message); }
    });
    // Reels hechos en el compositor
    for (const el of reelsScroll.querySelectorAll('.reel-item')) {
      const id = el.dataset.reelId;
      if (U.UUID.test(String(id)) || /^reel-static-/.test(id) || uploading.has(id) || failed.has(id)) continue;
      const u = el.querySelector('.user'); if (!u || u.dataset.username !== myUsername) continue;
      const media = el.querySelector('.reel-media-fg'); if (!media || !/^(blob:|data:)/.test(media.getAttribute('src') || '')) continue;
      uploading.add(id);
      let rf = null; const src = media.getAttribute('src');
      try {
        // v51: si el reel grande ya se subió por segmentos al elegirlo, se usa ese resultado y NO se vuelve a leer el archivo original (en Android el permiso del selector caduca)
        let pre = null; const hs = B.segFor && B.segFor(src);
        if (hs && !hs.failed) { try { pre = await hs.promise; } catch (e) { pre = null; } }
        if (!pre && hs && hs.local) rf = hs.local;   // v56: la preparación anticipada falló pero guardó su copia (ya optimizada): se reintenta con ella, sin releer el original
        if (!pre && !rf) rf = await U.file(src, 'reel');
        let rclip = null; try { rclip = JSON.parse(el.dataset.clip || 'null'); } catch (e) { rclip = null; }   // v85
        const row = await B.createPost({ clip: rclip, caption: (el.querySelector('.desc') || {}).textContent || '', files: rf ? [rf] : [], premedia: pre ? [pre] : [], kind: 'reel', onProgress: (f, n, tot) => U.toast('Subiendo reel en ' + tot + ' partes… ' + Math.round(f * 100) + ' %') });
        el.dataset.reelId = row.id; synced.set(row.id, false); if (window.svReelTools) svReelTools.afterPublish(el, row.id); U.clearToast(); if (hs && hs.discard && rf && rf === hs.local) hs.discard();
        if (B.segForget) B.segForget(src);
      } catch (err) { failed.add(id); U.toast('No se pudo publicar el reel: ' + err.message); if (window.SvUploadReport) SvUploadReport.show({ what: 'publicar un reel', message: err.message, file: rf, stack: err.stack }); }
      finally { uploading.delete(id); }
    }
  }

  async function start() {
    if (started) return; started = true;
    reelsScroll.querySelectorAll('.reel-item').forEach((el) => { if (/^reel-static-/.test(el.dataset.reelId)) el.remove(); });
    await load();
    setInterval(poll, 1500);
    window.svOnRefresh('reels', loadNew);
  }
  B.onAuth((event) => { if (event === 'SIGNED_IN') setTimeout(start, 3000); });
  B.session().then((s) => { if (s) setTimeout(start, 3000); });
})();
