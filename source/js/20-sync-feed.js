/* =====================================================
   20 — Publicaciones y Feed con Supabase (Fase 2 · segundo módulo conectado)
   · Con sesión iniciada el feed se llena con pulsos REALES (Siguiendo + Para ti) y se retiran los de ejemplo.
   · Publicar desde el compositor sube las fotos/videos y crea el pulso en el servidor.
   · Me gusta, guardar y eliminar se guardan en el servidor (con reversión si falla).
   Pendiente en este módulo: comentarios, paginación, tiempo real. Solo actúa con backend y sesión.
   ===================================================== */
(function () {
  'use strict';
  const B = window.SvBackend;
  if (!B || !B.enabled) return;

  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const feedEl = () => document.getElementById('feedContainer');
  const me = () => usersData[myUsername];
  let started = false, myId = null, lastErr = '';
  const uploading = new Set(), failed = new Set();
  const toast = (t) => { if (t !== lastErr && typeof showAppToast === 'function') showAppToast(t); lastErr = t; };

  function rel(iso) {
    const s = (Date.now() - new Date(iso).getTime()) / 1000;
    if (s < 60) return 'Ahora';
    if (s < 3600) return 'Hace ' + Math.floor(s / 60) + ' m';
    if (s < 86400) return 'Hace ' + Math.floor(s / 3600) + ' h';
    if (s < 604800) return 'Hace ' + Math.floor(s / 86400) + ' d';
    return 'Hace ' + Math.floor(s / 604800) + ' sem';
  }

  function ensureUser(a) {
    if (!a || !a.username) return;
    const img = a.avatar_url || 'source/imgs/user-default.png';
    if (usersData[a.username]) { usersData[a.username].sid = a.id; if (a.avatar_url) usersData[a.username].avatar = a.avatar_url; return; }
    usersData[a.username] = Object.assign({}, me(), {
      username: a.username, sid: a.id, name: a.display_name || a.username, avatar: img, avatarFallback: null,
      cover: '', bio: '', posts: [], info: [], links: [], isMe: false
    });
  }

  function toLocal(row) {
    const m = Array.isArray(row.media) ? row.media : [];
    const VIS = { followers: 'Seguidores', private: 'Solo yo' };
    const time = (row.location ? row.location + ' · ' + rel(row.created_at) : rel(row.created_at)) + (VIS[row.visibility] ? ' · ' + VIS[row.visibility] : '');
    return {
      id: row.id, caption: row.caption || '', style: row.style || null, replyName: row.reply_to ? (row.reply_to_username || '') : '', time, visibility: VIS[row.visibility] ? row.visibility : 'public',
      type: m.length === 0 ? 'text' : (m.length > 1 ? 'carousel' : (m[0].type === 'video' ? 'video' : 'image')),
      media: m.map((x) => ({ url: x.url, kind: x.type === 'video' ? 'video' : 'image' }))
    };
  }

  function setCounts(el, r) {
    const set = (sel, n) => { const s = el.querySelector(sel); if (s) { s.textContent = n; s.dataset.count = n; } };
    set('.like-count', r.likes_count || 0); set('.comment-count', r.comments_count || 0); set('.share-count', r.shares_count || 0);
  }
  const postEl = (feed, id) => feed.querySelector('.post[data-post-id="' + id + '"]');
  /* "Ya di me gusta / guardé": no frena el pintado */
  async function markMine(feed, ids) {
    try {
      const [liked, saved] = await Promise.all([B.myLikes(ids), B.mySaves(ids)]);
      liked.forEach((id) => { const b = feed.querySelector('.post[data-post-id="' + id + '"] .post-action.like'); if (b) b.classList.add('active', 'liked'); });
      saved.forEach((id) => { const b = feed.querySelector('.post[data-post-id="' + id + '"] [data-save-btn]'); if (b) b.classList.add('active'); });
    } catch (e) { /* los contadores ya se ven; solo falta el estado de "ya di me gusta" */ }
  }

  /* Cada pulso entra en su sitio por fecha, así lo nuevo aparece arriba sin volver a pintar lo que ya se ve */
  function render(rows) {
    const feed = feedEl(); if (!feed) return;
    const fresh = rows.filter((r) => r.author && !postEl(feed, r.id));
    if (!fresh.length) return;
    fresh.forEach((r, i) => {
      ensureUser(r.author);
      const local = toLocal(r);
      let html = buildFullPostHTML(local, r.author.username);
      if (i > 2) html = html.replace(/<img /g, '<img loading="lazy" decoding="async" ');   // primero lo que se ve
      const older = Array.from(feed.querySelectorAll('.post[data-created]')).find((el) => new Date(el.dataset.created) < new Date(r.created_at));
      if (older) older.insertAdjacentHTML('beforebegin', html);
      else { const anchor = feed.querySelector('#feedSentinel, .home-empty-seg'); if (anchor) anchor.insertAdjacentHTML('beforebegin', html); else feed.insertAdjacentHTML('beforeend', html); }
      const el = postEl(feed, r.id);
      if (el) { el.dataset.created = r.created_at; if (r.clip) el.dataset.clip = JSON.stringify(r.clip); setCounts(el, r); }
      const u = usersData[r.author.username];
      if (u && !u.posts.some((p) => p && p.id === r.id)) u.posts.push(local);
    });
    initGridsAndPosts(); bindCommentButtons(feed); bindPostOptionsAndShare(feed); updateFeedEmptyState();
    markMine(feed, fresh.map((r) => r.id));
  }

  window.svFeedRender = render;
  let oldest = null, exhausted = false, loadingMore = false;
  /* Pinta pulsos reales en cualquier contenedor (la usan las comunidades) */
  window.svRenderRows = async function (container, rows, atTop) {
    const list = atTop ? rows.slice().reverse() : rows;
    list.forEach((r) => {
      if (!r.author || container.querySelector('.post[data-post-id="' + r.id + '"]')) return;
      ensureUser(r.author);
      container.insertAdjacentHTML(atTop ? 'afterbegin' : 'beforeend', buildFullPostHTML(toLocal(r), r.author.username));
      const el = container.querySelector('.post[data-post-id="' + r.id + '"]');
      if (el && r.clip) el.dataset.clip = JSON.stringify(r.clip);   // v85
      if (el) { const set = (sel, n) => { const s = el.querySelector(sel); if (s) { s.textContent = n; s.dataset.count = n; } }; set('.like-count', r.likes_count || 0); set('.comment-count', r.comments_count || 0); set('.share-count', r.shares_count || 0); }
    });
    initGridsAndPosts(); bindCommentButtons(container); bindPostOptionsAndShare(container);
    const ids = rows.map((r) => r.id);
    try {
      const [liked, saved] = await Promise.all([B.myLikes(ids), B.mySaves(ids)]);
      liked.forEach((id) => { const b = container.querySelector('.post[data-post-id="' + id + '"] .post-action.like'); if (b) b.classList.add('active', 'liked'); });
      saved.forEach((id) => { const b = container.querySelector('.post[data-post-id="' + id + '"] [data-save-btn]'); if (b) b.classList.add('active'); });
    } catch (e) { /* sin estado de me gusta */ }
  };

  /* Mete pulsos reales en el modelo local (para que Descubrir y los visores los encuentren) sin pintarlos en el feed */
  window.svIngestRows = function (rows) {
    (rows || []).forEach((r) => {
      if (!r.author) return;
      ensureUser(r.author);
      const u = usersData[r.author.username];
      if (u && !u.posts.some((p) => p && p.id === r.id)) u.posts.push(toLocal(r));
    });
  };

  async function load(before) {
    try {
      const [mine, explore] = await Promise.all([B.feed(before), B.explore(before)]);
      if (before && !mine.length && !explore.length) exhausted = true;
      mine.forEach((r) => { if (r.author && r.author.username !== myUsername) { ensureUser(r.author); followingState.add(r.author.username); } });
      const all = mine.concat(explore.filter((e) => !mine.some((m) => m.id === e.id)));
      all.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      all.forEach((r) => { if (!oldest || r.created_at < oldest) oldest = r.created_at; });
      const feed = feedEl();
      if (feed && !before) {   // lo guardado que ya no existe se quita; lo que sigue solo actualiza sus contadores
        if (all.length) feed.querySelectorAll('.post[data-cached]').forEach((el) => { if (!all.some((r) => r.id === el.dataset.postId)) el.remove(); });
        all.forEach((r) => { const el = postEl(feed, r.id); if (el) { delete el.dataset.cached; setCounts(el, r); } });
      }
      render(all);
      if (!before && window.svFeedReposts) svFeedReposts();
      lastErr = '';
    } catch (err) { toast(err.message); }
  }

  /* Publicaciones hechas en el compositor: se suben al servidor y cambian su id local por el real */
  async function publishLocal(p) {
    const oldId = p.id; uploading.add(oldId);
    try {
      const files = [];
      for (const m of p.media || []) {
        let b; try { b = await window.svBlobOf(m.url); } catch (e) { throw new Error('leer el archivo elegido (' + e.message + '). Vuelve a elegirlo y publica de nuevo'); }
        files.push(b instanceof File ? b : new File([b], 'media', { type: b.type }));   // si ya es un File se conserva (lleva su subida anticipada)
      }
      const row = await B.createPost({ style: p.style || null, replyTo: p.replyTo || null, clip: p.clip || null, caption: p.caption || '', location: p.location || null, files, visibility: ['followers', 'private'].includes(p.visibility) ? p.visibility : 'public' });
      p.id = row.id;
      document.querySelectorAll('[data-post-id="' + oldId + '"]').forEach((el) => {
        el.dataset.postId = row.id;
        el.querySelectorAll('[data-post-options]').forEach((x) => { x.dataset.postOptions = row.id; });
      });
      lastErr = '';
      document.dispatchEvent(new CustomEvent('sv:published', { detail: row }));
    } catch (err) { failed.add(oldId); toast('No se pudo publicar: ' + err.message); if (window.SvUploadReport) SvUploadReport.show({ what: 'publicar un pulso', message: err.message, stack: err.stack }); }
    finally { uploading.delete(oldId); }
  }
  function pushPending() {
    const u = me(); if (!u || !Array.isArray(u.posts)) return;
    const p = u.posts.find((x) => x && typeof x === 'object' && !UUID.test(String(x.id)) && !uploading.has(x.id) && !failed.has(x.id));
    if (p) publishLocal(p);
  }

  /* Me gusta */
  const _like = window.toggleLike;
  window.toggleLike = function (btn, sel) {
    const r = _like.apply(this, arguments);
    const post = btn.closest && btn.closest('.post'); const id = post && post.dataset.postId;
    if (id && UUID.test(id)) {
      const on = btn.classList.contains('active');
      B.setLike(id, on).catch((e) => { _like.call(window, btn, sel); toast(e.message); });
    }
    return r;
  };
  if (window.SvLikeSync) SvLikeSync.posts(B, toast);   // v72: el doble toque (handleAddLike) también se guarda en el servidor
  /* Guardar (captura: se lee el estado antes de que el botón lo cambie) */
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-save-btn]'); if (!b) return;
    const post = b.closest('.post'); const id = post && post.dataset.postId;
    if (!id || !UUID.test(id)) return;
    const on = !b.classList.contains('active');
    B.setSave(id, on).catch((err) => { b.classList.toggle('active', !on); toast(err.message); });
  }, true);
  /* Eliminar (captura en el menú: el id activo se limpia al cerrar) */
  const menu = document.getElementById('postOptionsMenu');
  if (menu) menu.addEventListener('click', (e) => {
    if (!e.target.closest('#postOptionsDelete')) return;
    const id = typeof activeOptionsPostId !== 'undefined' ? activeOptionsPostId : null;
    if (id && UUID.test(id)) B.deletePost(id).catch((err) => toast(err.message));
  }, true);

  /* v58 · Cambiar la privacidad de un pulso ya publicado (solo los propios): menú ⋯ → «¿Quién puede verlo?» */
  (function visibilityMenu() {
    if (!menu || typeof pushNavView !== 'function') return;
    const cancel = document.getElementById('postOptionsCancel'); if (!cancel) return;
    const item = document.createElement('div'); item.className = 'post-options-item'; item.id = 'postOptionsVis'; item.textContent = '¿Quién puede verlo?'; item.hidden = true;
    menu.insertBefore(item, cancel);
    const OPT = [['public', 'Público', 'Cualquiera puede verlo'], ['followers', 'Seguidores', 'Solo quienes te siguen'], ['private', 'Solo yo', 'Nadie más lo ve']];
    const ov = document.createElement('div'); ov.className = 'sv-overlay'; ov.id = 'visSheetOverlay';
    const sh = document.createElement('div'); sh.className = 'sv-sheet'; sh.id = 'visSheet'; sh.setAttribute('role', 'dialog'); sh.setAttribute('aria-modal', 'true');
    document.body.append(ov, sh);
    let isOpen = false, target = null;
    const close = () => { isOpen = false; ov.classList.remove('open'); sh.classList.remove('open'); };
    ov.addEventListener('click', () => closeTopNavView());
    const authorEl = (id) => document.querySelector('.post[data-post-id="' + CSS.escape(id) + '"] .post-username');
    // Solo se ofrece en los pulsos propios (el menú se abre con activeOptionsPostId ya fijado)
    new MutationObserver(() => {
      if (!menu.classList.contains('open')) return;
      const id = typeof activeOptionsPostId !== 'undefined' ? activeOptionsPostId : null, a = id && authorEl(id);
      item.hidden = !(id && UUID.test(id) && a && a.dataset.username === myUsername);
    }).observe(menu, { attributes: true, attributeFilter: ['class'] });
    item.addEventListener('click', () => {
      const id = typeof activeOptionsPostId !== 'undefined' ? activeOptionsPostId : null; if (!id) return;
      const post = document.querySelector('.post[data-post-id="' + CSS.escape(id) + '"]'), cur = (post && post.dataset.visibility) || 'public';
      target = id;
      sh.innerHTML = '<div class="sv-grab"></div><div class="sv-head"><span>¿Quién puede verlo?</span></div><div class="sv-list">' +
        OPT.map(([v, t, d]) => '<div class="sv-item" data-vis="' + v + '"><b>' + t + (v === cur ? ' ✓' : '') + '</b><br><small>' + d + '</small></div>').join('') + '</div>';
      closeTopNavView();
      setTimeout(() => { if (isOpen) return; isOpen = true; ov.classList.add('open'); sh.classList.add('open'); pushNavView(close); }, 250);
    });
    sh.addEventListener('click', async (e) => {
      const it = e.target.closest('[data-vis]'); if (!it || !target) return;
      const id = target, v = it.dataset.vis, label = (OPT.find((o) => o[0] === v) || [])[1];
      closeTopNavView();
      try {
        await B.setVisibility(id, v);
        document.querySelectorAll('.post[data-post-id="' + CSS.escape(id) + '"]').forEach((el) => {
          el.dataset.visibility = v;
          const m = el.querySelector('.post-meta');
          if (m) m.textContent = m.textContent.replace(/ · (Seguidores|Solo yo)$/, '') + (v === 'public' ? '' : ' · ' + label);
        });
        Object.values(usersData).forEach((u) => (u.posts || []).forEach((p) => { if (p && p.id === id) p.visibility = v; }));
        if (typeof showAppToast === 'function') showAppToast('Ahora lo ve: ' + label);
      } catch (err) { toast(err.message); }
    });
  })();

  (function archiveMenu() {
    const cancel = document.getElementById('postOptionsCancel'); if (!menu || !cancel) return;
    const item = document.createElement('div'); item.className = 'post-options-item'; item.id = 'postOptionsArchive'; item.textContent = 'Archivar'; item.hidden = true;
    menu.insertBefore(item, cancel);
    new MutationObserver(() => {
      if (!menu.classList.contains('open')) return;
      const id = typeof activeOptionsPostId !== 'undefined' ? activeOptionsPostId : null;
      const a = id && document.querySelector('.post[data-post-id="' + CSS.escape(id) + '"] .post-username');
      item.hidden = !(id && UUID.test(id) && a && a.dataset.username === myUsername);
    }).observe(menu, { attributes: true, attributeFilter: ['class'] });
    item.addEventListener('click', async () => {
      const id = typeof activeOptionsPostId !== 'undefined' ? activeOptionsPostId : null; if (!id) return;
      if (typeof closeTopNavView === 'function') closeTopNavView();
      try {
        await B.setArchived(id, true);
        document.querySelectorAll('.post[data-post-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
        Object.values(usersData).forEach((u) => { if (u && u.posts) u.posts = u.posts.filter((p) => !p || p.id !== id); });
        updateFeedEmptyState();
        if (typeof showAppToast === 'function') showAppToast('Pulso archivado');
      } catch (err) { toast(/archived_at/.test(err.message) ? 'Falta ejecutar migracion48.sql en Supabase' : err.message); }
    });
  })();

  async function start() {
    if (started) return; started = true;
    myId = (await window.svProfileReady).id;
    // Modo conectado: fuera los pulsos de ejemplo y los guardados en este dispositivo
    const feed = feedEl();
    if (feed) feed.querySelectorAll('.post, .home-empty-seg').forEach((el) => el.remove());
    Object.values(usersData).forEach((u) => { if (u && Array.isArray(u.posts)) u.posts = []; });
    try { localStorage.removeItem('socialinv_posts_v1'); } catch (e) { /* sin acceso */ }
    updateFeedEmptyState();
    try {   // lo último visto aparece al momento; después se sustituye por lo del servidor
      render(await B.cachedFeed());
      if (feed) feed.querySelectorAll('.post[data-post-id]').forEach((el) => { el.dataset.cached = '1'; });
    } catch (e) { /* primera vez: no hay copia */ }
    await load();
    try { const mineRows = await B.userPosts(myId); mineRows.forEach((r) => { const l = toLocal(r); if (me() && !me().posts.some((p) => p.id === l.id)) me().posts.push(l); }); } catch (e) { /* el muro propio se llena al publicar */ }
    // Paginación: al llegar al final se cargan pulsos más antiguos
    if (feed && !document.getElementById('feedSentinel')) {
      const s = document.createElement('div'); s.id = 'feedSentinel'; s.style.height = '1px'; feed.appendChild(s);
      new IntersectionObserver(async (en) => {
        if (!en[0].isIntersecting || exhausted || loadingMore || !oldest) return;
        loadingMore = true; await load(oldest); loadingMore = false;
      }, { rootMargin: '2500px' }).observe(s);
    }
    setInterval(pushPending, 3000);
    window.svOnRefresh('home', () => { lastLoad = Date.now(); return load(); });
    let lastLoad = Date.now();
    const refresh = () => {   // sin red o en segundo plano no se pide nada; con ahorro de datos o 2G/3G, cada 5 min
      const c = navigator.connection || {}, slow = c.saveData || /2g|3g/.test(c.effectiveType || '');
      if (document.hidden || !navigator.onLine || Date.now() - lastLoad < (slow ? 300000 : 60000)) return;
      lastLoad = Date.now(); load();
    };
    setInterval(refresh, 15000);
    document.addEventListener('visibilitychange', refresh);   // al volver a la app, lo nuevo se pide de inmediato
  }

  window.svEnsureUser = ensureUser;
  /* v1.19.2: sin la espera fija de 1,2 s; arranca en cuanto están cargados todos los módulos */
  const domReady = (fn) => { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn, { once: true }); else setTimeout(fn, 0); };
  B.onAuth((event) => { if (event === 'SIGNED_IN') domReady(start); });
  if (B.storedUid()) domReady(start);
  B.session().then((s) => { if (s) domReady(start); });
})();
