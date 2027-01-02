/* =====================================================
   69 — v1.26: videos en los pulsos, color y marcador del texto, respuestas en hilo y repostear
   ===================================================== */
(function () {
  'use strict';
  const B = window.SvBackend, R = window.SvRich;
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const toast = (t) => { if (typeof showAppToast === 'function') showAppToast(escapeHtml(String(t))); };
  const live = () => B && B.enabled;
  const fail = (e) => toast(/reposts|reply_to|style|replies_count/i.test(e.message) ? 'Falta ejecutar migracion57.sql en Supabase' : e.message);

  /* ---------- 1) Videos ---------- */
  const userSound = { on: false };
  const io = 'IntersectionObserver' in window ? new IntersectionObserver((list) => list.forEach((x) => {
    const v = x.target;
    if (x.isIntersecting && x.intersectionRatio >= .6 && !document.hidden) { v.muted = !userSound.on; v.play().catch(() => { v.muted = true; v.play().catch(() => {}); }); }
    else v.pause();
  }), { threshold: [0, .6] }) : null;
  const pauseAll = () => document.querySelectorAll('.post-grid video').forEach((v) => v.pause());
  document.addEventListener('visibilitychange', () => { if (document.hidden) pauseAll(); });
  function video(v) {
    if (v.dataset.pv) return; v.dataset.pv = '1';
    const item = v.parentElement;
    v.muted = true; v.playsInline = true; v.loop = true; v.preload = 'metadata';
    const snd = el('button', 'pv-sound'); snd.type = 'button'; snd.setAttribute('aria-label', 'Activar o quitar sonido');
    snd.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path class="on" d="M16 8.5a5 5 0 0 1 0 7"/><path class="off" d="M16 9l5 6M21 9l-5 6"/></svg>';
    item.appendChild(snd);
    v.addEventListener('volumechange', () => item.classList.toggle('pv-on', !v.muted));
    v.addEventListener('error', () => {
      if (item.querySelector('.pv-error')) return;
      const again = el('button', 'pv-error', 'No se pudo cargar el video. Toca para reintentar'); again.type = 'button';
      again.addEventListener('click', (e) => { e.stopPropagation(); again.remove(); v.load(); v.play().catch(() => {}); });
      item.appendChild(again);
    });
    if (io) io.observe(v); else v.controls = true;
  }
  window.svVideoTap = (item) => {
    const v = item.querySelector('video'); if (!v) return false;
    if (v.paused) { v.play().catch(() => {}); }
    userSound.on = v.muted; v.muted = !v.muted;
    return true;
  };
  document.addEventListener('click', (e) => { const s = e.target.closest && e.target.closest('.pv-sound'); if (s) { e.stopPropagation(); e.preventDefault(); window.svVideoTap(s.parentElement); } }, true);

  /* ---------- 2) Barra del hilo en cada pulso: responder y repostear ---------- */
  const ICO_REPLY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 6 6v5"/></svg>';
  const ICO_REPOST = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>';
  const state = new Map();   // id → { reposted, reposts, replies }
  const get = (id) => { if (!state.has(id)) state.set(id, { reposted: false, reposts: 0, replies: 0 }); return state.get(id); };
  function paint(id) {
    const s = get(id);
    document.querySelectorAll('.post[data-post-id="' + id + '"]').forEach((p) => {
      const r = p.querySelector(':scope > .th-bar .th-repost'), a = p.querySelector(':scope > .th-bar .th-reply');
      if (r) { r.classList.toggle('on', s.reposted); r.querySelector('span').textContent = (s.reposted ? 'Reposteado' : 'Repostear') + (s.reposts ? ' · ' + s.reposts : ''); }
      if (a) a.querySelector('span').textContent = 'Responder' + (s.replies && p.closest('.th-view') ? ' · ' + s.replies : '');
      const see = p.querySelector(':scope > .th-bar .th-see'); if (see) { see.hidden = !s.replies || !!p.closest('.th-view'); see.textContent = s.replies === 1 ? 'Ver 1 respuesta' : 'Ver ' + s.replies + ' respuestas'; }
    });
    document.querySelectorAll('.reel-item[data-reel-id="' + id + '"] .reel-repost-btn').forEach((b) => { b.classList.toggle('active', s.reposted); const c = b.querySelector('.repost-count'); if (c) c.textContent = s.reposts; });
  }
  let queue = new Set(), timer = 0;
  function hydrate(id) {
    if (!live() || !UUID.test(id)) return;
    queue.add(id); clearTimeout(timer);
    timer = setTimeout(async () => {
      const ids = [...queue].slice(0, 100); queue = new Set();
      try {
        const { counts, mine } = await B.threadState(ids);
        counts.forEach((c) => { const s = get(c.id); s.replies = c.replies_count || 0; s.reposts = c.reposts_count || 0; });
        ids.forEach((i) => { get(i).reposted = mine.includes(i); paint(i); });
      } catch (e) { /* sin migracion57: los botones siguen visibles y avisan al tocarlos */ }
    }, 120);
  }
  window.svThreadBar = function (post) {
    if (post.querySelector(':scope > .th-bar')) return;
    if (post.dataset.replyName && !post.querySelector(':scope > .th-chip')) {
      const chip = el('button', 'th-chip', '↩ En respuesta a @' + post.dataset.replyName); chip.type = 'button';
      const head = post.querySelector(':scope > .post-header'); if (head) head.insertAdjacentElement('afterend', chip);
    }
    const bar = el('div', 'th-bar');
    const mk = (cls, ico, text) => { const b = el('button', cls); b.type = 'button'; b.innerHTML = ico + '<span></span>'; b.querySelector('span').textContent = text; return b; };
    const see = el('button', 'th-see'); see.type = 'button'; see.hidden = true;
    bar.append(mk('th-reply', ICO_REPLY, 'Responder'), mk('th-repost', ICO_REPOST, 'Repostear'), see);
    const acts = post.querySelector(':scope > .post-actions'); if (acts) acts.insertAdjacentElement('afterend', bar); else post.appendChild(bar);
    const id = post.dataset.postId, s = state.get(id); if (s) paint(id);
    hydrate(id);
  };

  async function toggleRepost(id) {
    if (!live()) return toast('Inicia sesión para repostear');
    if (!UUID.test(id)) return toast('Espera a que termine de publicarse');
    const s = get(id), on = !s.reposted;
    s.reposted = on; s.reposts = Math.max(0, s.reposts + (on ? 1 : -1)); paint(id);
    try { await B.setRepost(id, on); toast(on ? 'Reposteado: ya sale en tu perfil' : 'Quitaste tu repost'); }
    catch (e) { s.reposted = !on; s.reposts = Math.max(0, s.reposts + (on ? -1 : 1)); paint(id); fail(/row-level/i.test(e.message) ? new Error('Solo se pueden repostear pulsos públicos') : e); }
  }

  /* ---------- 3) Vista del hilo ---------- */
  let view = null, body = null, current = null;
  function close() { if (view) { view.classList.remove('open'); body.textContent = ''; current = null; } }
  function ensure() {
    if (view) return;
    view = el('div', 'th-view'); const bar = el('div', 'th-top'), back = el('button', 'th-back', '‹'); back.type = 'button'; back.setAttribute('aria-label', 'Volver');
    back.onclick = () => closeTopNavView(); bar.append(back, el('b', '', 'Hilo')); body = el('div', 'th-body'); view.append(bar, body); document.body.appendChild(view);
  }
  const node = async (parent, row, cls) => { const n = el('div', 'th-node ' + cls); n.dataset.node = row.id; parent.appendChild(n); await window.svRenderRows(n, [row], false); return n; };
  async function fill(id) {
    current = id; body.textContent = ''; body.appendChild(el('p', 'th-msg', 'Cargando el hilo…'));
    try {
      const main = await B.anyPost(id);
      if (current !== id) return;
      body.textContent = '';
      if (!main) { body.appendChild(el('p', 'th-msg', 'Este pulso ya no existe o no puedes verlo')); return; }
      const up = [];
      for (let p = main.reply_to; p && up.length < 5;) { const r = await B.anyPost(p); if (!r) break; up.unshift(r); p = r.reply_to; }
      if (current !== id) return;
      for (const r of up) await node(body, r, 'th-up');
      const mainNode = await node(body, main, 'th-main');
      const replies = await B.replies([id]), kids = replies.length ? await B.replies(replies.map((r) => r.id)) : [];
      if (current !== id) return;
      body.appendChild(el('p', 'th-msg th-count', replies.length ? 'Respuestas' : 'Todavía no hay respuestas. Sé la primera persona en responder.'));
      for (const r of replies) {
        const n = await node(body, r, 'th-child');
        const mine = kids.filter((k) => k.reply_to === r.id);
        for (const k of mine.slice(0, 3)) await node(n, k, 'th-grand');
        if (mine.length > 3 || mine.some((k) => k.replies_count > 0)) { const more = el('button', 'th-more', 'Seguir este hilo'); more.type = 'button'; more.onclick = () => fill(r.id); n.appendChild(more); }
      }
      if (up.length) mainNode.scrollIntoView({ block: 'start' }); else body.scrollTop = 0;
    } catch (e) { body.textContent = ''; body.appendChild(el('p', 'th-msg', 'No se pudo cargar el hilo')); fail(e); }
  }
  async function open(id) {
    if (!live()) return toast('Inicia sesión para ver el hilo');
    if (!UUID.test(id)) return toast('Espera a que termine de publicarse');
    ensure(); pauseAll();
    if (!view.classList.contains('open')) { view.classList.add('open'); pushNavView(close); }
    await fill(id);
  }
  window.svThread = { open };
  document.addEventListener('sv:published', (e) => {
    const row = e.detail; if (!row || !row.reply_to) return;
    const s = get(row.reply_to); s.replies++; paint(row.reply_to);
    if (view && view.classList.contains('open') && current) fill(current);
  });

  /* ---------- 4) Toques ---------- */
  document.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('.th-reply,.th-repost,.th-see,.th-chip,.reel-repost-btn'); if (!t) return;
    if (t.classList.contains('reel-repost-btn')) {
      const id = (t.closest('.reel-item') || {}).dataset; if (!id || !UUID.test(id.reelId || '')) return;
      e.stopImmediatePropagation(); e.preventDefault(); toggleRepost(id.reelId); return;
    }
    e.stopPropagation(); e.preventDefault();
    const post = t.closest('.post'), id = post && post.dataset.postId; if (!id) return;
    if (t.classList.contains('th-repost')) toggleRepost(id);
    else if (t.classList.contains('th-reply')) {
      if (!live() || !UUID.test(id)) return toast('Espera a que termine de publicarse');
      pauseAll(); window.svCompose.reply({ id, username: (post.querySelector('.post-username') || {}).textContent || '' });
    } else open(id);
  }, true);

  /* ---------- 5) Perfil: pestaña de compartidos con los reposts reales ---------- */
  const _openProfile = window.openProfile;
  window.openProfile = function (username) {
    const r = _openProfile.apply(this, arguments);
    const u = usersData[username || myUsername];
    if (live() && u) (async () => {
      try {
        const id = u.sid || (u.username === myUsername ? (await B.myProfile()).id : null); if (!id) return;
        const rows = await B.userReposts(id); if (!rows.length && !u.serverShared) return;
        u.serverShared = true;
        u.shared = rows.map((p) => {
          const m = (p.media || [])[0];
          return { postId: p.id, title: (p.caption || (m ? 'Publicación' : '')).slice(0, 60), cover: m ? m.url : '', kind: m ? (m.type === 'video' ? 'video' : 'image') : 'text',
            avatar: (p.author && p.author.avatar_url) || 'source/imgs/user-default.png' };
        });
        window.svPaintShared(u);
      } catch (e) { /* sin migracion57 se queda como estaba */ }
    })();
    return r;
  };

  /* ---------- 6) Lo que entra en pantalla ---------- */
  const scan = (root) => {
    if (root.matches && root.matches('.post-grid video')) video(root);
    if (root.querySelectorAll) { root.querySelectorAll('.post-grid video').forEach(video); root.querySelectorAll('.reel-item[data-reel-id]').forEach((x) => hydrate(x.dataset.reelId)); }
    if (root.matches && root.matches('.reel-item[data-reel-id]')) hydrate(root.dataset.reelId);
  };
  new MutationObserver((ms) => ms.forEach((m) => {
    if (m.type === 'attributes') { const p = m.target; if (p.classList.contains('post')) hydrate(p.dataset.postId); return; }
    m.addedNodes.forEach((n) => { if (n.nodeType === 1) scan(n); });
  })).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-post-id'] });
  scan(document.body);
  document.querySelectorAll('.post.pl-card, .post.pl-text').forEach((p) => window.svThreadBar(p));

  /* ---------- 7) Reposts de la gente que sigues, en Inicio ---------- */
  window.svFeedReposts = async function () {
    if (!live() || !window.svFeedRender) return;
    try {
      const rows = await B.followedReposts(); if (!rows.length) return;
      window.svFeedRender(rows.map((x) => x.post));
      const feed = $('feedContainer');
      rows.forEach((x) => {
        const p = feed.querySelector('.post[data-post-id="' + x.post.id + '"]');
        if (p && !p.querySelector(':scope > .th-by')) p.prepend(el('div', 'th-by', '⇄ ' + x.who + ' lo reposteó'));
      });
    } catch (e) { /* sin migracion57 */ }
  };
})();
