/* =====================================================
   24 — Historias con Supabase (Fase 2)
   · Las historias de las personas que sigues (y las tuyas) vienen del servidor; caducan a las 24 h.
   · Publicar una historia desde el compositor la sube; verlas se registra como "vista".
   · «Visto por N»: la autora/autor ve quién vio cada historia suya (lo permite solo la RLS de story_views).
   Pendiente: texto oculto ("mantén presionado") y respuestas a historias en el servidor.
   ===================================================== */
(function () {
  'use strict';
  const B = window.SvBackend, U = window.SvSync;
  if (!B || !B.enabled) return;

  const marked = new Set(), uploading = new Set(), failed = new Set();
  let started = false;
  const likedSet = new Set();   // ids de historias a las que di me gusta (v72)

  async function load() {
    try {
      const [rows, viewed] = await Promise.all([B.stories(), B.myStoryViews()]);
      let likedIds = []; try { likedIds = await B.myStoryLikes(rows.map((r) => r.id)); } catch (e) { /* migracion33 aún sin ejecutar: sin estado de me gusta */ }
      likedIds.forEach((id) => likedSet.add(id));
      const seen = new Set(viewed), groups = {};
      rows.forEach((r) => {
        if (!r.author || !r.media_url) return;
        const u = r.author.username;
        if (u !== myUsername && !followingState.has(u)) return;      // solo las de tu gente
        U.ensureUser(r.author);
        (groups[u] = groups[u] || { username: u, avatar: r.author.avatar_url || 'source/imgs/user-default.png', stories: [] })
          .stories.push({ sid: r.id, image: r.media_url, kind: r.media_type === 'video' ? 'video' : 'image', time: U.rel(r.created_at), seen: seen.has(r.id) || u === myUsername, liked: likedSet.has(r.id), clip: r.clip || null, edit: r.edit || null });
      });
      const pending = (storyUsers.find((s) => s.username === myUsername) || { stories: [] }).stories.filter((s) => !s.sid);   // las que se están subiendo
      storyUsers.length = 0;
      Object.values(groups).forEach((g) => storyUsers.push(g));
      if (pending.length) {
        let me = storyUsers.find((s) => s.username === myUsername);
        if (!me) { me = { username: myUsername, avatar: usersData[myUsername].avatar, stories: [] }; storyUsers.push(me); }
        me.stories.unshift(...pending);
      }
      renderStoriesHeader();
    } catch (err) { U.toast(err.message); }
  }

  async function poll() {
    for (const g of storyUsers) for (const s of g.stories) {
      if (s.sid && s.seen && g.username !== myUsername && !marked.has(s.sid)) { marked.add(s.sid); B.markStorySeen(s.sid).catch(() => marked.delete(s.sid)); }
      if (g.username === myUsername && !s.sid && /^(blob:|data:)/.test(s.image || '') && !uploading.has(s.image) && !failed.has(s.image)) {
        uploading.add(s.image);
        try { const row = await B.createStory({ file: await U.file(s.image, 'story'), clip: s.clip || null, edit: s.edit || null }); s.sid = row.id; }
        catch (err) { failed.add(s.image); U.toast('No se pudo publicar la historia: ' + err.message); }
        finally { uploading.delete(s.image); }
      }
    }
  }

  /* ---------- Quién vio mi historia ---------- */
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeImg = (u) => (/^(https:\/\/|source\/)/.test(String(u || '')) ? u : 'source/imgs/user-default.png');
  const vBtn = () => document.getElementById('storyFsViewers');
  let sheet = null;
  function current() {
    try { const g = currentSortedList && currentSortedList[curUserIdx]; return g && g.username === myUsername ? g.stories[curStoryIdx] : null; } catch (e) { return null; }
  }
  /* v72 · me gusta de historias: se guardan en el servidor y avisan a la persona dueña con una notificación */
  const currentAny = () => { try { const g = currentSortedList && currentSortedList[curUserIdx]; return g ? g.stories[curStoryIdx] : null; } catch (e) { return null; } };
  if (window.SvLikeSync) SvLikeSync.stories(B, U.toast, currentAny, likedSet, document.querySelector('#storyFs .action-btn.like-btn'));
  async function refreshViewers() {
    const b = vBtn(); if (!b) return;
    const st = current();
    if (!st || !st.sid) { b.hidden = true; return; }
    b.hidden = false; b.textContent = 'Visto por …'; b.dataset.sid = st.sid;
    try { const rows = await B.storyViewers(st.sid); if (b.dataset.sid === st.sid) { b.textContent = rows.length === 1 ? 'Visto por 1 persona' : 'Visto por ' + rows.length + ' personas'; b.dataset.n = rows.length; } }
    catch (e) { b.textContent = 'Ver quién la vio'; }
  }
  function closeSheet() { if (sheet) { sheet.remove(); sheet = null; } if (typeof resumeStoryProgress === 'function') resumeStoryProgress(); }
  async function openSheet() {
    const st = current(); if (!st || !st.sid || sheet) return;
    if (typeof pauseStoryProgress === 'function') pauseStoryProgress();
    sheet = document.createElement('div'); sheet.className = 'svw-sheet';
    sheet.innerHTML = '<div class="svw-card" role="dialog" aria-label="Quién vio tu historia"><div class="svw-bar"><b>Visto por</b><button type="button" class="svw-x" aria-label="Cerrar">×</button></div><div class="svw-list"><p class="svw-empty">Cargando…</p></div></div>';
    document.body.appendChild(sheet);
    sheet.addEventListener('click', (e) => { if (e.target === sheet || e.target.closest('.svw-x')) closeSheet(); });
    const list = sheet.querySelector('.svw-list');
    try {
      const rows = await B.storyViewers(st.sid);
      list.innerHTML = rows.length ? rows.map((r) => r.viewer ? '<div class="svw-row"><img src="' + esc(safeImg(r.viewer.avatar_url)) + '" alt=""><span><b>' + esc(r.viewer.display_name || r.viewer.username) + '</b><small>@' + esc(r.viewer.username) + ' · ' + esc(U.rel(r.created_at)) + '</small></span></div>' : '').join('') : SvDuke.empty({ pose: 'peek', compact: true, size: 92, title: 'Aún nadie la ha visto', sub: 'Las visitas aparecerán aquí' });
    } catch (err) { list.innerHTML = '<p class="svw-empty">' + esc(err.message) + '</p>'; }
  }
  (function hook() {
    const b = vBtn(); if (b) b.addEventListener('click', openSheet);
    if (typeof window.showFsStory === 'function') {
      const _show = window.showFsStory;
      window.showFsStory = function () { const r = _show.apply(this, arguments); setTimeout(refreshViewers, 0); return r; };
    }
  })();

  async function start() {
    if (started) return; started = true;
    await load();
    setInterval(poll, 3000);
    window.svOnRefresh('home', load);
    setInterval(() => { const o = document.getElementById('storyFs'); if (!o || !o.classList.contains('open')) load(); }, 120000);
  }
  const soon = () => window.svProfileReady.then(() => setTimeout(start, 100));
  B.onAuth((event) => { if (event === 'SIGNED_IN') soon(); });
  B.session().then((s) => { if (s) soon(); });
})();
