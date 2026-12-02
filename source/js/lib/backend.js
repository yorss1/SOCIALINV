/* =====================================================
   SvBackend — única puerta de entrada al backend (Supabase)
   · Si no hay configuración (source/js/config.js vacío) `enabled` es false y la app
     sigue funcionando en modo local, igual que antes.
   · Toda la seguridad real vive en las políticas RLS de la base de datos;
     aquí solo hay comodidad y mensajes de error en español.
   ===================================================== */
(function (global) {
  'use strict';
  const cfg = global.SOCIALINV_CONFIG || {};
  const enabled = !!(cfg.supabaseUrl && cfg.supabaseAnonKey && global.supabase && global.supabase.createClient);
  /* Almacén de la sesión a prueba de fallos: usa localStorage y, si el navegador lo bloquea o falla (modo ahorro,
     WebViews antiguos), cae a memoria sin romper la app. Además se pide almacenamiento «persistente» para que
     Android no lo borre cuando falta espacio: es lo que mantiene la sesión abierta entre visitas. */
  const mem = {};
  const safeStorage = {
    getItem(k) { try { return global.localStorage.getItem(k); } catch (e) { return k in mem ? mem[k] : null; } },
    setItem(k, v) { try { global.localStorage.setItem(k, v); } catch (e) { mem[k] = v; } },
    removeItem(k) { try { global.localStorage.removeItem(k); } catch (e) { delete mem[k]; } }
  };
  try { if (global.navigator && navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* opcional */ }
  /* Registro de fallos de red (qué petición falló y por qué): lo muestra «Probar conexión» */
  const netLog = [];
  function tracedFetch(input, init) {
    return global.fetch(input, init).catch(function (e) {
      netLog.push({ t: new Date().toISOString().slice(11, 19), m: (init && init.method) || (input && input.method) || 'GET', u: String((input && input.url) || input).replace(/\?.*$/, '').replace(/^https:\/\/[^/]+/, '').slice(0, 90), e: e && e.message });
      if (netLog.length > 8) netLog.shift();
      throw e;
    });
  }
  const sb = enabled
    ? global.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
        global: { fetch: tracedFetch },
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storage: safeStorage }
      })
    : null;

  const ERRORS = [
    [/invalid login credentials/i, 'Correo o contraseña incorrectos'],
    [/email not confirmed/i, 'Confirma tu correo antes de entrar'],
    [/user already registered|already been registered/i, 'Ese correo ya tiene una cuenta'],
    [/password should be at least/i, 'La contraseña es demasiado corta'],
    [/rate limit|too many|demasiad/i, 'Demasiados intentos, espera un momento'],
    [/duplicate key.*username|profiles_username_key/i, 'Ese nombre de usuario ya existe'],
    [/row-level security|permission denied/i, 'No tienes permiso para hacer eso'],
    [/exceeded the maximum|payload too large|too large/i, 'El archivo es demasiado grande (máximo 10 MB)'],
    [/mime type|not allowed/i, 'Ese tipo de archivo no está permitido'],
    [/database error saving new user/i, 'No pudimos crear tu cuenta. Revisa tus datos y que tengas 13 años o más'],
    [/captcha/i, 'No pudimos verificar que eres una persona. Inténtalo de nuevo'],
    [/invalid totp|invalid.*code/i, 'Código incorrecto o caducado'],
    [/segundo factor|dos pasos/i, 'Verifica tu segundo factor para continuar'],
    [/failed to fetch|network/i, 'Sin conexión con el servidor']
  ];
  function friendly(err) {
    const m = (err && (err.message || err.error_description)) || String(err || '');
    for (const [re, txt] of ERRORS) if (re.test(m)) return txt;
    return m || 'Ocurrió un error inesperado';
  }
  async function run(promise) {
    const { data, error } = await promise;
    if (error) throw new Error(friendly(error));
    return data;
  }
  function need() { if (!enabled) throw new Error('El backend no está configurado'); }
  /* Llama a una Edge Function con la sesión actual; devuelve el JSON o lanza un error legible. */
  async function fn(name, body) {
    need();
    const { data, error } = await sb.functions.invoke(name, { body });
    if (error) {
      let msg = '';
      try { const j = await error.context.json(); msg = j && j.error; } catch (e) { /* sin cuerpo */ }
      throw new Error(msg || friendly(error));
    }
    return data;
  }

  /* ---------- Imágenes: comprimir a WebP antes de subir (cuida el 1 GB del plan free) ---------- */
  function compressImage(file, opts) {
    const max = (opts && opts.max) || 1600, q = (opts && opts.quality) || 0.82;
    if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type)) return Promise.resolve(file);   // HEIC/HEIF (iPhone): se convierte a WebP si el navegador sabe leerlo
    return new Promise((resolve) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob((b) => resolve(b && b.size < file.size ? new File([b], 'img.webp', { type: 'image/webp' }) : file), 'image/webp', q);
      };
      img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }
  const LIMITS_MB = { avatars: 2, covers: 4, 'post-media': 50, stories: 50, 'chat-media': 50 };   // mismos límites que los buckets (migracion6 y migracion20)
  /* Subidas GRANDES (vídeos de más de 20 MB): por trozos, reanudables y con control de admisión (ver lib/upload-big.js y migracion21.sql) */
  let bigConfigured = false;
  function ensureBig() {
    if (bigConfigured || !global.SvUpload || !sb) return !!bigConfigured;
    bigConfigured = true;
    global.SvUpload.configure({ api: {
      endpoint: cfg.supabaseUrl + '/storage/v1/upload/resumable', apikey: cfg.supabaseAnonKey, fetch: tracedFetch,
      token: async (fresh) => { if (fresh) { const r = await sb.auth.refreshSession(); return r.data.session && r.data.session.access_token; } const s = (await sb.auth.getSession()).data.session; return s && s.access_token; },
      begin: (bucket, size, mime, fp) => run(sb.rpc('upload_begin', { p_bucket: bucket, p_size: size, p_mime: mime, p_fp: fp })),
      finish: (id) => run(sb.rpc('upload_finish', { p_id: id })),
      abort: (id) => run(sb.rpc('upload_abort', { p_id: id }))
    } });
    return true;
  }
  async function upload(bucket, file) {
    need();
    if (global.SvUpload && file.size > global.SvUpload.BIG && /^(video|audio)\//.test(file.type) && (bucket === 'post-media' || bucket === 'stories' || bucket === 'chat-media') && ensureBig()) {
      let h = file.__svUp;   // la subida anticipada (empezó al elegir el archivo) o una nueva
      if (!h || h.bucket !== bucket || h.state === 'failed' || h.state === 'cancelled') h = global.SvUpload.start(file, bucket);
      try { const r = await h.promise; return bucket === 'chat-media' ? r.path : sb.storage.from(bucket).getPublicUrl(r.path).data.publicUrl; }
      catch (e) {
        // Si migracion21.sql aún no está aplicada y el archivo cabe en el bucket, se usa la subida normal (una sola petición)
        const sinMigracion = /upload_begin|could not find the function|schema cache/i.test(String(e && e.message));
        if (!(sinMigracion && file.size <= (LIMITS_MB[bucket] || 10) * 1048576)) throw new Error('subir el archivo (' + bucket + ', ' + (file.size / 1048576).toFixed(1) + ' MB): ' + e.message);
      }
    }
    const uid = (await sb.auth.getUser()).data.user.id;
    let f = file;
    try { if (!(bucket === 'chat-media' || /^video|^audio/.test(file.type))) f = await compressImage(file, bucket === 'avatars' ? { max: 512 } : {}); } catch (e) { f = file; }
    const mime = String(f.type || '').split(';')[0].toLowerCase();   // «audio/webm;codecs=opus» → «audio/webm»
    const mb = f.size / 1048576, maxMb = LIMITS_MB[bucket] || 10;
    if (mb > maxMb) throw new Error('El archivo pesa ' + mb.toFixed(1) + ' MB y el máximo es ' + maxMb + ' MB. Elige uno más corto o más ligero.');
    const label = bucket + ', ' + mb.toFixed(1) + ' MB, ' + (mime || 'tipo desconocido');
    const ext = ((mime.split('/')[1] || 'bin').replace('jpeg', 'jpg').replace('quicktime', 'mov').replace(/[^a-z0-9]/g, '')) || 'bin';
    const path = uid + '/' + (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(16).slice(2)) + '.' + ext;
    let lastErr = null;
    for (let i = 0; i < 2; i++) {   // un reintento si la red móvil corta la subida
      try { await run(sb.storage.from(bucket).upload(path, f, { contentType: mime || undefined, upsert: false })); lastErr = null; break; }
      catch (e) {
        if (/already exists|duplicate/i.test(String(e.message))) { lastErr = null; break; }   // la primera llegó aunque se perdió la respuesta
        lastErr = e; if (!/sin conexi|failed to fetch/i.test(String(e.message))) break;
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
    if (lastErr) throw new Error('subir el archivo (' + label + '): ' + lastErr.message + (mb > 10 ? ' · Si pesa más de 10 MB, ejecuta migracion20.sql en Supabase.' : ''));
    if (bucket === 'chat-media') return path;
    const pub = sb.storage.from(bucket).getPublicUrl(path).data.publicUrl;
    if (window.SvImgCache) window.SvImgCache.keep(pub, f);     // la imagen recién subida queda disponible sin conexión desde ya
    return pub;
  }

  const POST_SELECT = '*, author:profiles!posts_author_id_fkey(id,username,display_name,avatar_url)';
  const api = {
    enabled, client: sb, friendly, compressImage, upload,

    /* ----- Identidad ----- */
    async signUp({ email, password, username, name, birthDate, captchaToken }) {
      need();
      return run(sb.auth.signUp({ email, password, options: { captchaToken, data: { username: String(username).toLowerCase(), name, birth_date: birthDate } } }));
    },
    async signIn(email, password, captchaToken) { need(); return run(sb.auth.signInWithPassword({ email, password, options: { captchaToken } })); },
    async signOut() { need(); const { error } = await sb.auth.signOut(); if (error) throw new Error(friendly(error)); },
    async resetPassword(email, captchaToken) { need(); return run(sb.auth.resetPasswordForEmail(email, { captchaToken, redirectTo: location.origin + location.pathname })); },
    async updatePassword(password) { need(); return run(sb.auth.updateUser({ password })); },
    async session() { if (!enabled) return null; return (await sb.auth.getSession()).data.session; },
    onAuth(cb) { if (enabled) sb.auth.onAuthStateChange((event, session) => cb(event, session)); },

    /* ----- Perfil ----- */
    async myProfile() { need(); const u = (await sb.auth.getUser()).data.user; return run(sb.from('profiles').select('*').eq('id', u.id).single()); },
    async profile(username) { need(); return run(sb.from('profiles').select('*').ilike('username', username).maybeSingle()); },
    async updateProfile(patch) {
      need();
      const allowed = ['display_name', 'bio', 'avatar_url', 'cover_url', 'links', 'info', 'is_private', 'show_online', 'show_followers', 'show_following', 'dm_policy'];
      const clean = {}; allowed.forEach((k) => { if (k in patch) clean[k] = patch[k]; });
      const u = (await sb.auth.getUser()).data.user;
      try { return await run(sb.from('profiles').update(clean).eq('id', u.id).select().single()); }
      catch (e) {
        // Si migracion18.sql aún no está aplicada, no se pierde el resto de cambios del perfil
        if (/dm_policy/i.test(String(e && e.message)) && 'dm_policy' in clean) { delete clean.dm_policy; return run(sb.from('profiles').update(clean).eq('id', u.id).select().single()); }
        throw e;
      }
    },
    async searchProfiles(q) { need(); return run(sb.rpc('search_profiles', { q })); },

    /* ----- Relaciones ----- */
    async follow(id) { need(); const u = (await sb.auth.getUser()).data.user; return run(sb.from('follows').insert({ follower_id: u.id, followee_id: id }).select().single()); },
    async unfollow(id) { need(); const u = (await sb.auth.getUser()).data.user; return run(sb.from('follows').delete().eq('follower_id', u.id).eq('followee_id', id)); },
    async acceptFollow(followerId) { need(); const u = (await sb.auth.getUser()).data.user; return run(sb.from('follows').update({ status: 'accepted' }).eq('follower_id', followerId).eq('followee_id', u.id)); },
    async block(id) { need(); const u = (await sb.auth.getUser()).data.user; return run(sb.from('blocks').insert({ blocker_id: u.id, blocked_id: id })); },
    async unblock(id) { need(); const u = (await sb.auth.getUser()).data.user; return run(sb.from('blocks').delete().eq('blocker_id', u.id).eq('blocked_id', id)); },

    async myFollowing() { need(); const u = (await sb.auth.getUser()).data.user; return run(sb.from('follows').select('status, who:profiles!follows_followee_id_fkey(id,username)').eq('follower_id', u.id)); },
    async myBlocks() { need(); const u = (await sb.auth.getUser()).data.user; return run(sb.from('blocks').select('who:profiles!blocks_blocked_id_fkey(id,username)').eq('blocker_id', u.id)); },
    async myMutes() { need(); const u = (await sb.auth.getUser()).data.user; return run(sb.from('mutes').select('who:profiles!mutes_muted_id_fkey(id,username)').eq('muter_id', u.id)); },
    async mute(id) { need(); const u = (await sb.auth.getUser()).data.user; return run(sb.from('mutes').insert({ muter_id: u.id, muted_id: id })); },
    async unmute(id) { need(); const u = (await sb.auth.getUser()).data.user; return run(sb.from('mutes').delete().eq('muter_id', u.id).eq('muted_id', id)); },
    async followerRequests() { need(); const u = (await sb.auth.getUser()).data.user; return run(sb.from('follows').select('who:profiles!follows_follower_id_fkey(id,username)').eq('followee_id', u.id).eq('status', 'pending')); },

    /* ----- Publicaciones ----- */
    async createPost({ caption, files, location, visibility, allowComments, kind, communityId }) {
      need();
      const u = (await sb.auth.getUser()).data.user;
      const media = [];
      for (const f of files || []) media.push({ url: await upload('post-media', f), type: f.type.startsWith('video') ? 'video' : 'image' });
      try { return await run(sb.from('posts').insert({ author_id: u.id, caption: caption || '', media, location: location || null, visibility: visibility || 'public', allow_comments: allowComments !== false, kind: kind || 'post', community_id: communityId || null }).select(POST_SELECT).single()); }
      catch (e) { throw new Error('guardar el pulso: ' + e.message); }
    },
    async feed(before) { need(); return run(sb.rpc('get_feed', before ? { p_before: before } : {}).select(POST_SELECT)); },
    async searchPosts(q) { need(); return run(sb.rpc('search_posts', { q }).select(POST_SELECT)); },
    async trendingTags() { need(); return run(sb.rpc('trending_tags', { p_hours: 168, p_limit: 10 })); },
    async reels(before) { need(); return run(sb.rpc('get_reels', before ? { p_before: before } : {}).select(POST_SELECT)); },
    async explore(before) { need(); return run(sb.rpc('get_explore', before ? { p_before: before } : {}).select(POST_SELECT)); },
    async userPosts(userId, before) {
      need();
      let q = sb.from('posts').select(POST_SELECT).eq('author_id', userId).eq('kind', 'post').is('community_id', null).order('created_at', { ascending: false }).limit(30);
      if (before) q = q.lt('created_at', before);
      return run(q);
    },
    async deletePost(id) { need(); return run(sb.from('posts').delete().eq('id', id)); },
    async setLike(postId, on) {
      need(); const u = (await sb.auth.getUser()).data.user;
      return on ? run(sb.from('likes').insert({ user_id: u.id, post_id: postId })) : run(sb.from('likes').delete().eq('user_id', u.id).eq('post_id', postId));
    },
    async setSave(postId, on) {
      need(); const u = (await sb.auth.getUser()).data.user;
      return on ? run(sb.from('saves').insert({ user_id: u.id, post_id: postId })) : run(sb.from('saves').delete().eq('user_id', u.id).eq('post_id', postId));
    },
    async myLikes(ids) { need(); if (!ids.length) return []; const u = (await sb.auth.getUser()).data.user; return (await run(sb.from('likes').select('post_id').eq('user_id', u.id).in('post_id', ids))).map((r) => r.post_id); },
    async mySaves(ids) { need(); if (!ids.length) return []; const u = (await sb.auth.getUser()).data.user; return (await run(sb.from('saves').select('post_id').eq('user_id', u.id).in('post_id', ids))).map((r) => r.post_id); },
    async myCommentLikes(ids) { need(); if (!ids.length) return []; const u = (await sb.auth.getUser()).data.user; return (await run(sb.from('comment_likes').select('comment_id').eq('user_id', u.id).in('comment_id', ids))).map((r) => r.comment_id); },
    async setCommentLike(id, on) {
      need(); const u = (await sb.auth.getUser()).data.user;
      return on ? run(sb.from('comment_likes').insert({ user_id: u.id, comment_id: id })) : run(sb.from('comment_likes').delete().eq('user_id', u.id).eq('comment_id', id));
    },
    async followersOf(id) { need(); return run(sb.from('follows').select('who:profiles!follows_follower_id_fkey(id,username,display_name,avatar_url)').eq('followee_id', id).eq('status', 'accepted').limit(200)); },
    async followingOf(id) { need(); return run(sb.from('follows').select('who:profiles!follows_followee_id_fkey(id,username,display_name,avatar_url)').eq('follower_id', id).eq('status', 'accepted').limit(200)); },
    async comments(postId) { need(); return run(sb.from('comments').select('*, author:profiles!comments_author_id_fkey(id,username,display_name,avatar_url)').eq('post_id', postId).order('created_at')); },
    async addComment(postId, body, parentId) {
      need(); const u = (await sb.auth.getUser()).data.user;
      return run(sb.from('comments').insert({ post_id: postId, author_id: u.id, body, parent_id: parentId || null }).select('*, author:profiles!comments_author_id_fkey(id,username,display_name,avatar_url)').single());
    },
    async deleteComment(id) { need(); return run(sb.from('comments').delete().eq('id', id)); },

    /* ----- Comunidades ----- */
    async myCommunities() { need(); const u = (await sb.auth.getUser()).data.user; return run(sb.from('community_members').select('role,status,community:communities(id,slug,name,description,is_private,members_count,owner_id)').eq('user_id', u.id)); },
    async discoverCommunities(q) {
      need();
      let r = sb.from('communities').select('id,slug,name,description,is_private,members_count,owner_id').order('members_count', { ascending: false }).limit(30);
      if (q && q.trim().length >= 2) r = r.ilike('name', '%' + q.trim().replace(/[%_]/g, '') + '%');
      return run(r);
    },
    async createCommunity({ name, description, isPrivate }) {
      need(); const u = (await sb.auth.getUser()).data.user;
      const slug = String(name).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) + '-' + Math.random().toString(36).slice(2, 6);
      return run(sb.from('communities').insert({ name, slug, description: description || '', is_private: !!isPrivate, owner_id: u.id }).select().single());
    },
    async myMembership(cid) { need(); const u = (await sb.auth.getUser()).data.user; return run(sb.from('community_members').select('role,status').eq('community_id', cid).eq('user_id', u.id).maybeSingle()); },
    async joinCommunity(cid) { need(); const u = (await sb.auth.getUser()).data.user; return run(sb.from('community_members').insert({ community_id: cid, user_id: u.id }).select('role,status').single()); },
    async leaveCommunity(cid) { need(); const u = (await sb.auth.getUser()).data.user; return run(sb.from('community_members').delete().eq('community_id', cid).eq('user_id', u.id)); },
    async pendingMembers(cid) { need(); return run(sb.from('community_members').select('user:profiles!community_members_user_id_fkey(id,username,display_name,avatar_url)').eq('community_id', cid).eq('status', 'pending')); },
    async approveMember(cid, uid) { need(); return run(sb.from('community_members').update({ status: 'active' }).eq('community_id', cid).eq('user_id', uid)); },
    async rejectMember(cid, uid) { need(); return run(sb.from('community_members').delete().eq('community_id', cid).eq('user_id', uid)); },
    async communityPosts(cid, before) {
      need();
      let q = sb.from('posts').select(POST_SELECT).eq('community_id', cid).is('deleted_at', null).order('created_at', { ascending: false }).limit(30);
      if (before) q = q.lt('created_at', before);
      return run(q);
    },


    netLog() { return netLog.slice(); },
    bigReady() { return enabled && ensureBig(); },

    /* ----- Seguridad de cuenta: 2FA (TOTP), sesiones, suspensión y apelaciones ----- */
    async aal() { need(); return run(sb.auth.mfa.getAuthenticatorAssuranceLevel()); },   // { currentLevel, nextLevel }
    async mfaFactors() { need(); const d = await run(sb.auth.mfa.listFactors()); return d.all || []; },
    async mfaEnroll() {
      need();
      (await this.mfaFactors()).filter((f) => f.status !== 'verified').forEach((f) => sb.auth.mfa.unenroll({ factorId: f.id }));   // restos de intentos abandonados
      return run(sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'SOCIALINV ' + Date.now() }));
    },
    async mfaVerify(factorId, code) { need(); return run(sb.auth.mfa.challengeAndVerify({ factorId, code: String(code).replace(/\s/g, '') })); },
    async mfaRemove(factorId) { need(); return run(sb.auth.mfa.unenroll({ factorId })); },
    async mySessions() { need(); return run(sb.rpc('my_sessions')); },
    async revokeSession(id) { need(); return run(sb.rpc('revoke_session', { p_id: id })); },
    async signOutOthers() { need(); const { error } = await sb.auth.signOut({ scope: 'others' }); if (error) throw new Error(friendly(error)); },
    async mySuspension() { if (!enabled) return null; try { return await run(sb.rpc('my_suspension')); } catch (e) { return null; } },
    async appeal(suspensionId, message) { need(); const u = (await sb.auth.getUser()).data.user; return run(sb.from('appeals').insert({ suspension_id: suspensionId, user_id: u.id, message })); },

    /* ----- Administración (la base de datos y las Edge Functions comprueban admin + 2FA; aquí no se decide nada) ----- */
    async adminStatus() { if (!enabled) return 'none'; try { return await run(sb.rpc('admin_status')); } catch (e) { return 'none'; } },
    async adminStats() { need(); return run(sb.rpc('admin_stats')); },
    async adminFindUsers(q) { need(); return run(sb.rpc('admin_find_users', { q })); },
    async adminSuspend(user, reason, hours) { need(); return run(sb.rpc('admin_suspend', { p_user: user, p_reason: reason, p_hours: hours || null })); },
    async adminLift(user, note) { need(); return run(sb.rpc('admin_lift_suspension', { p_user: user, p_note: note || null })); },
    async adminAppeals(status) { need(); return run(sb.rpc('admin_appeals', { p_status: status || 'open' })); },
    async adminResolveAppeal(id, accept, note) { need(); return run(sb.rpc('admin_resolve_appeal', { p_appeal: id, p_accept: !!accept, p_note: note || null })); },
    async adminAudit() { need(); return run(sb.rpc('admin_audit', { p_limit: 60 })); },
    async adminAction(action, userId, extra) { return fn('admin-api', Object.assign({ action, user_id: userId }, extra || {})); },

    /* ----- Moderación (solo administradores; la base de datos lo exige) ----- */
    async isAdmin() { if (!enabled) return false; try { return !!(await run(sb.rpc('is_admin'))); } catch (e) { return false; } },
    async adminReports(status) { need(); return run(sb.rpc('admin_reports', { p_status: status || 'open' })); },
    async adminResolve(id, action) { need(); return run(sb.rpc('admin_resolve_report', { p_report: id, p_action: action })); },

    /* ----- Eventos ----- */
    async upcomingEvents() { need(); const from = new Date(Date.now() - 3 * 3600 * 1000).toISOString(); return run(sb.from('events').select('*, creator:profiles!events_creator_id_fkey(id,username,display_name)').gte('starts_at', from).order('starts_at').limit(50)); },
    async myEventRsvps() { need(); const u = (await sb.auth.getUser()).data.user; return run(sb.from('event_rsvps').select('status, event:events(*, creator:profiles!events_creator_id_fkey(id,username,display_name))').eq('user_id', u.id)); },
    async createEvent({ title, description, location, startsAt }) { need(); const u = (await sb.auth.getUser()).data.user; return run(sb.from('events').insert({ creator_id: u.id, title, description: description || '', location: location || null, starts_at: startsAt }).select('*, creator:profiles!events_creator_id_fkey(id,username,display_name)').single()); },
    async myRsvp(eventId) { need(); const u = (await sb.auth.getUser()).data.user; const r = await run(sb.from('event_rsvps').select('status').eq('event_id', eventId).eq('user_id', u.id).maybeSingle()); return r ? r.status : null; },
    async setRsvp(eventId, status) {
      need(); const u = (await sb.auth.getUser()).data.user;
      if (!status) return run(sb.from('event_rsvps').delete().eq('event_id', eventId).eq('user_id', u.id));
      return run(sb.from('event_rsvps').upsert({ event_id: eventId, user_id: u.id, status }));
    },
    async deleteEvent(id) { need(); return run(sb.from('events').delete().eq('id', id)); },

    /* ----- Historias ----- */
    async createStory({ file, text, hiddenText }) {
      need(); const u = (await sb.auth.getUser()).data.user;
      const url = file ? await upload('stories', file) : null;
      return run(sb.from('stories').insert({ author_id: u.id, media_url: url, media_type: file ? (file.type.startsWith('video') ? 'video' : 'image') : 'text', text: text || null, hidden_text: hiddenText || null }).select().single());
    },
    async stories() { need(); return run(sb.from('stories').select('*, author:profiles!stories_author_id_fkey(id,username,display_name,avatar_url)').gt('expires_at', new Date().toISOString()).order('created_at')); },
    async markStorySeen(id) { need(); const u = (await sb.auth.getUser()).data.user; await sb.from('story_views').upsert({ story_id: id, viewer_id: u.id }, { ignoreDuplicates: true }); },

    /* ----- Mensajería ----- */
    async startDm(userId) { need(); return run(sb.rpc('start_dm', { other: userId })); },
    async conversations() {
      need();
      return run(sb.from('conversation_members').select('last_read_at, conversation:conversations(id,is_group,title, members:conversation_members(last_read_at, user:profiles!conversation_members_user_id_fkey(id,username,display_name,avatar_url)))'));
    },
    async messages(convId, before) {
      need();
      let q = sb.from('messages').select('*').eq('conversation_id', convId).is('deleted_at', null).order('created_at', { ascending: false }).limit(40);
      if (before) q = q.lt('created_at', before);
      return run(q);
    },
    async convMembers(convId) { need(); return run(sb.from('conversation_members').select('user_id,last_read_at').eq('conversation_id', convId)); },
    async markConversationRead(convId) { need(); const u = (await sb.auth.getUser()).data.user; return run(sb.from('conversation_members').update({ last_read_at: new Date().toISOString() }).eq('conversation_id', convId).eq('user_id', u.id)); },
    async editMessage(id, body) { need(); return run(sb.from('messages').update({ body }).eq('id', id)); },
    async deleteMessage(id) { need(); return run(sb.from('messages').update({ deleted_at: new Date().toISOString() }).eq('id', id)); },
    async sendMessage(convId, body, kind, mediaUrl) {
      need(); const u = (await sb.auth.getUser()).data.user;
      return run(sb.from('messages').insert({ conversation_id: convId, sender_id: u.id, body: body || '', kind: kind || 'text', media_url: mediaUrl || null }).select().single());
    },
    subscribeAllMessages(cb) {
      need();
      const ch = sb.channel('msgs-all')
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (p) => cb(p.new, 'INSERT'))
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages' }, (p) => cb(p.new, 'UPDATE')).subscribe();
      return () => sb.removeChannel(ch);
    },
    async signedChatUrl(path) { need(); const { data, error } = await sb.storage.from('chat-media').createSignedUrl(path, 3600); return error ? null : data.signedUrl; },
    subscribeMessages(convId, cb) {
      need();
      const ch = sb.channel('msgs-' + convId).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: 'conversation_id=eq.' + convId }, (p) => cb(p.new)).subscribe();
      return () => sb.removeChannel(ch);
    },

    /* ----- Notificaciones ----- */
    async notifications() { need(); return run(sb.from('notifications').select('*, actor:profiles!notifications_actor_id_fkey(id,username,display_name,avatar_url)').order('created_at', { ascending: false }).limit(50)); },
    async markNotificationsRead(ids) { need(); let q = sb.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null); if (ids && ids.length) q = q.in('id', ids); return run(q); },
    async deleteNotification(id) { need(); return run(sb.from('notifications').delete().eq('id', id)); },
    async rejectFollow(followerId) { need(); const u = (await sb.auth.getUser()).data.user; return run(sb.from('follows').delete().eq('follower_id', followerId).eq('followee_id', u.id)); },
    async myStoryViews() { need(); const u = (await sb.auth.getUser()).data.user; return (await run(sb.from('story_views').select('story_id').eq('viewer_id', u.id))).map((r) => r.story_id); },
    /* Quién vio una historia: la RLS (story_views_select) solo se lo permite a su autora/autor */
    async storyViewers(id) { need(); return run(sb.from('story_views').select('created_at, viewer:profiles!story_views_viewer_id_fkey(id,username,display_name,avatar_url)').eq('story_id', id).order('created_at', { ascending: false }).limit(200)); },
    async exportData() { need(); return run(sb.rpc('export_my_data')); },
    async deleteAccount(password) { return fn('delete-account', { password, confirm: true }); },
    subscribeNotifications(cb) {
      need();
      const ch = sb.channel('notifs').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications' }, (p) => cb(p.new)).subscribe();
      return () => sb.removeChannel(ch);
    },

    /* ----- Moderación ----- */
    async report(targetType, targetId, reason, details) {
      need(); const u = (await sb.auth.getUser()).data.user;
      return run(sb.from('reports').insert({ reporter_id: u.id, target_type: targetType, target_id: targetId, reason, details: details || null }));
    }
  };
  global.SvBackend = api;
})(window);
