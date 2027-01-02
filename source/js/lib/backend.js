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
    [/database error saving new user/i, 'No pudimos crear tu cuenta. Revisa tus datos y que tengas 18 años o más'],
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
  async function sessionUser() { const r = await sb.auth.getSession(); return r.data.session && r.data.session.user; }
  /* v1.17 · Copia local de lo último que se vio: con mala señal o sin red se muestra en vez de una pantalla vacía. */
  const SNAP = 'sv_snap:';
  const snapKey = async (k) => { const u = await sessionUser(); return u ? SNAP + u.id + ':' + k : null; };
  const readSnap = (k) => { try { return k ? JSON.parse(safeStorage.getItem(k)) : null; } catch (e) { return null; } };
  async function snap(name, request) {
    const k = await snapKey(name), old = readSnap(k);
    const net = request().then((d) => { if (k && d) safeStorage.setItem(k, JSON.stringify(Array.isArray(d) ? d.slice(0, 30) : d)); return d; });
    if (old == null) return net;
    net.catch(() => {});
    let t; const late = new Promise((res) => { t = setTimeout(() => res(old), 8000); });
    return Promise.race([net.catch((e) => { if (/sin conexi|fetch|network/i.test(String(e && e.message))) return old; throw e; }), late]).finally(() => clearTimeout(t));
  }
  /* v1.19.2 · Arranque al instante: la cuenta guardada se lee sin esperar a la red (renovar el token puede tardar). */
  function storedUid() {
    try { return JSON.parse(safeStorage.getItem('sb-' + new URL(cfg.supabaseUrl).hostname.split('.')[0] + '-auth-token')).user.id; } catch (e) { return null; }
  }
  const cached = async (name) => { if (!enabled) return null; const id = storedUid(); return readSnap(id ? SNAP + id + ':' + name : await snapKey(name)); };
  function clearSnaps() { try { Object.keys(global.localStorage).forEach((k) => { if (k.startsWith(SNAP)) global.localStorage.removeItem(k); }); } catch (e) { /* sin almacenamiento */ } }
  const live = (rows) => (rows || []).filter((r) => !r.archived_at);   // v1.17: los pulsos archivados solo salen en el Archivo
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
      let msg = '', code = '';
      try { const j = await error.context.json(); msg = j && j.error; code = (j && j.code) || ''; } catch (e) { /* sin cuerpo */ }
      throw Object.assign(new Error(msg || friendly(error)), { code });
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
  const LIMITS_MB = { avatars: 2, covers: 4, 'post-media': 50, stories: 50, 'chat-media': 50, stickers: 1 };   // mismos límites que los buckets (migracion6 y migracion20)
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
    if (LIMITS_MB[bucket] && file.size > LIMITS_MB[bucket] * 1048576) throw new Error('El archivo pesa ' + (file.size / 1048576).toFixed(0) + ' MB y el máximo por archivo es ' + LIMITS_MB[bucket] + ' MB.' + (bucket === 'post-media' ? ' Los REELS de vídeo más pesados se suben partidos automáticamente; para un pulso, elige uno más ligero.' : ' Elige uno más ligero.'));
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
    const uid = (await sessionUser()).id;
    let f = file;
    try { if (!(bucket === 'chat-media' || bucket === 'stickers' || /^video|^audio/.test(file.type))) f = await compressImage(file, bucket === 'avatars' ? { max: 512 } : slow() ? { max: 1080, quality: 0.68 } : {}); } catch (e) { f = file; }
    if (bucket === 'chat-media') f = await shrink(file);
    let mime = String(f.type || '').split(';')[0].toLowerCase();   // «audio/webm;codecs=opus» → «audio/webm»
    if (mime === 'video/quicktime' || mime === 'video/x-m4v') mime = 'video/mp4';   // .mov del iPhone: mismo contenedor; el bucket solo admite video/mp4 y webm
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

  /* v51 · REELS GRANDES POR SEGMENTOS: un vídeo de más de 50 MB (el tope por archivo del plan gratis) se corta en el navegador, SIN recodificar
     (lib/mp4-seg.js), en partes de ≤ 44 MB que se suben una a una; la publicación guarda el índice (`seg`) y el reproductor (lib/seg-player.js) pide solo los
     tramos que se ven. Devuelve { url, type, seg? }. Las fotos y los vídeos que caben en un archivo siguen el camino de siempre. */
  const bucketMB = () => LIMITS_MB['post-media'];
  /* COPIA ESTABLE (v51): en Android, el archivo que entrega el selector es una referencia que el sistema puede invalidar (sobre todo en vídeos grandes, de la nube de
     Google Fotos, o pasados unos minutos) → «The requested file could not be read, typically due to permission problems that have occurred after a reference to a file was acquired».
     Para no depender de ella, el vídeo se copia AL ELEGIRLO (en trozos de 8 MB, con reintentos) al almacenamiento privado del navegador (OPFS) y todo lo demás
     —cortar, subir, reintentar— lee de esa copia. Si el navegador no tiene OPFS, se usa el archivo tal cual. */
  const NR = (e) => !!e && (e.name === 'NotReadableError' || /could not be read|not be read|NotReadable|acquired/i.test(String(e.message || e)));
  const NR_MSG = 'No se pudo leer el vídeo desde tu teléfono (Android perdió el permiso del archivo, o está solo en la nube de Google Fotos). Descárgalo al teléfono, elígelo otra vez desde Galería o Archivos y vuelve a intentarlo.';
  // v56: borra copias temporales (sv-tmp-<ms>-…) de más de 6 h que hayan quedado de intentos fallidos (se conservan un rato para poder reintentar sin releer el original)
  function sweepTmp(root) {
    try { (async () => { for await (const [n] of root.entries()) { const m = /^sv-tmp-(\d+)-/.exec(n); if (m && Date.now() - Number(m[1]) > 6 * 3600 * 1000) root.removeEntry(n).catch(() => {}); } })().catch(() => {}); } catch (e) { /* nada */ }
  }
  async function stableCopy(f) {
    const nav = global.navigator;
    if (!nav.storage || !nav.storage.getDirectory) return { file: f, cleanup() {} };
    let root, fh, w;
    try { root = await nav.storage.getDirectory(); sweepTmp(root); fh = await root.getFileHandle('sv-tmp-' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.bin', { create: true }); w = await fh.createWritable(); }
    catch (e) { return { file: f, cleanup() {} }; }   // p. ej. Safari: sin createWritable en el hilo principal
    const name = fh.name, cleanup = () => { try { root.removeEntry(name).catch(() => {}); } catch (e) { /* nada */ } };
    try {
      const CH = 8 * 1048576;
      for (let off = 0; off < f.size; off += CH) {
        let buf, lastErr;
        for (let n = 0; n < 3 && !buf; n++) { try { buf = await f.slice(off, Math.min(f.size, off + CH)).arrayBuffer(); } catch (e) { lastErr = e; await new Promise((r) => setTimeout(r, 400 * (n + 1))); } }
        if (!buf) throw lastErr || new Error('lectura');
        await w.write({ type: 'write', position: off, data: buf });
      }
      await w.close();
      const g = await fh.getFile();
      return { file: new File([g], f.name || 'video', { type: f.type, lastModified: f.lastModified }), cleanup };
    } catch (e) { try { await w.abort(); } catch (x) { /* nada */ } cleanup(); throw NR(e) ? new Error(NR_MSG) : e; }
  }
  const segReg = new Map();   // URL local (blob:) del reel → subida anticipada: así publicar NO vuelve a leer el archivo original
  const isBigReelVideo = (f, kind) => kind === 'reel' && (String(f.type || '').startsWith('video') || (!f.type && /\.(mp4|mov|m4v|webm)$/i.test(f.name || ''))) && f.size > bucketMB() * 1048576;
  /* ---------- v55 · Vídeos en «discos» extra (varios proyectos GRATIS de Supabase, sin tarjeta): subida DIRECTA con URL firmada (functions/r2-sign elige disco, firma, comprueba y registra) ----------
     Si no hay discos configurados en el servidor (o el disco falla, o el vídeo supera el tope/espacio), uploadR2 devuelve null y todo sigue por el Supabase principal como antes. */
  let r2Off = false; const r2Info = { off: '', last: null };
  const isVideoFile = (f) => String(f.type || '').startsWith('video') || (!f.type && /\.(mp4|mov|m4v|webm)$/i.test(f.name || ''));
  const isSupaUrl = (u) => String(u || '').startsWith(String(cfg.supabaseUrl || '').replace(/\/+$/, '') + '/storage/v1/object/public/');   // solo el Supabase PRINCIPAL; los discos extra también son *.supabase.co
  function putXhr(url, headers, file, onP, signal, form) {
    return new Promise((res, rej) => {
      const x = new XMLHttpRequest(); x.open('PUT', url);
      for (const k in (headers || {})) x.setRequestHeader(k, headers[k]);
      x.upload.onprogress = (e) => { if (e.lengthComputable && onP) onP(e.loaded / e.total); };
      x.onload = () => (x.status >= 200 && x.status < 300 ? res() : rej(Object.assign(new Error('El disco respondió ' + x.status), { http: x.status })));
      x.onerror = () => rej(Object.assign(new Error('Sin conexión con el disco de vídeo'), { net: true })); x.ontimeout = x.onerror; x.timeout = 20 * 60 * 1000;
      x.onabort = () => rej(new Error('cancelado'));
      if (signal) { if (signal.aborted) return rej(new Error('cancelado')); signal.addEventListener('abort', () => x.abort(), { once: true }); }
      if (form) { const fd = new FormData(); fd.append('cacheControl', '31536000'); fd.append('', form.type ? new Blob([file], { type: form.type }) : file); x.send(fd); }   // igual que supabase-js uploadToSignedUrl
      else x.send(file);
    });
  }
  async function uploadR2(f, onProgress, signal, purpose) {
    const video = isVideoFile(f), extra = purpose === 'chat' && CHAT_EXTRA.test(f.type || '');
    if (r2Off || !enabled || !(video || extra)) return null;
    const type = extra ? f.type.split(';')[0] : /webm/i.test(f.type) || /\.webm$/i.test(f.name || '') ? 'video/webm' : 'video/mp4';
    let s;
    try { s = await fn('r2-sign', { action: 'sign', type, size: f.size, purpose: purpose === 'chat' ? 'chat' : undefined }); }
    catch (e) { if (e.code === 'off') { r2Off = true; r2Info.off = 'Discos no configurados'; } r2Info.last = e.message; return null; }   // sin R2 / demasiado grande / lleno: se usa Supabase
    let lastErr;
    for (let n = 0; n < 3; n++) {
      try { await putXhr(s.putUrl, s.headers, f, onProgress, signal, s.form ? { type } : null); lastErr = null; break; }
      catch (e) { lastErr = e; if (/cancelado/.test(e.message) || (e.http && e.http < 500)) break; await new Promise((r) => setTimeout(r, 800 * (n + 1))); }
    }
    if (lastErr) { if (/cancelado/.test(lastErr.message)) throw lastErr; r2Info.last = lastErr.message; if (video && (lastErr.net || (lastErr.http && lastErr.http < 500 && lastErr.http !== 413 && lastErr.http !== 429))) { r2Off = true; r2Info.off = lastErr.message; } return null; }   // CORS/permisos de R2 mal: se usa Supabase y se recuerda en la sesión
    const c = await fn('r2-sign', { action: 'confirm', key: s.key });   // si el archivo no es de verdad un vídeo, el servidor lo borra y esto lanza el error
    return { url: c.publicUrl, type: 'video' };
  }
  /* v60 · VÍDEOS DE CHAT: máx. 2 min; se optimizan solos (más ligero que los reels) y van al bucket PRIVADO `chat` de un disco extra
     (referencia «s<n>:<uid>/<uuid>.mp4»); si no hay discos o fallan, al bucket chat-media del Supabase principal como siempre. */
  const CHAT_VIDEO_MAX_S = 120;
  const CHAT_PLAN = { shortSide: 540, maxBps: 1.6e6, minBps: 450e3, minBytes: 1.5 * 1048576, minSaving: 0.08 };
  const CHAT_EXTRA = /^(image\/(jpeg|png|webp)|audio\/(mp4|x-m4a|webm|ogg|mpeg))/;
  /* Fotos y audios del chat: primero a los discos; si no se puede (sin discos, bucket sin ese tipo), al proyecto principal */
  async function uploadChatFile(file) {
    try { const d = await uploadR2(file, null, null, 'chat'); if (d) return d.url; } catch (e) { /* al principal */ }
    return upload('chat-media', file);
  }
  async function uploadChatVideo(file, onProgress) {
    let f = file, opt = null;
    try {
      await needLib('SvSeg', 'source/js/lib/mp4-seg.js'); await needLib('SvOpt', 'source/js/lib/vid-opt.js');
      const r = await global.SvOpt.optimize(file, { plan: CHAT_PLAN, onProgress: (p) => onProgress && onProgress('opt', p) });
      opt = r; if (r.optimized) f = r.file;
    } catch (e) { f = file; }   // sin optimizar también se envía (el límite de 50 MB de Supabase se comprueba más abajo)
    if (onProgress) onProgress('up', 0);
    const viaR2 = await uploadR2(f, (p) => onProgress && onProgress('up', p), null, 'chat');
    if (viaR2) return { path: viaR2.url, opt };
    return { path: await upload('chat-media', f, onProgress ? (p) => onProgress('up', p) : undefined), opt };
  }
  /* KLIPY (sustituto de Tenor, cuya API cerró el 30-jun-2026). OJO: el formato de `files` no está en la documentación pública que pude leer; se busca de forma
     defensiva la primera URL .gif/.webp (preferido: tamaño mediano). Verifícalo con tu clave real. */
  const KLIPY_HOST = /^https:\/\/([a-z0-9-]+\.)*klipy\.(com|co)\//i;
  function klipyPick(files) {
    const found = []; (function walk(o, d) { if (!o || d > 4) return; if (typeof o === 'string') { if (/^https:\/\/.+\.(gif|webp)(\?|$)/i.test(o)) found.push(o); return; } if (typeof o === 'object') for (const k of Object.keys(o)) walk(o[k], d + 1); })(files, 0);
    return found.filter((u) => KLIPY_HOST.test(u));
  }
  async function klipySearch(q, offset) {
    const page = Math.floor((offset || 0) / 24) + 1;
    const u = 'https://api.klipy.com/api/v1/' + encodeURIComponent(cfg.klipyKey) + '/gifs/' + (q ? 'search' : 'trending') + '?per_page=24&page=' + page + '&rating=pg-13' + (q ? '&q=' + encodeURIComponent(q) : '');
    const r = await fetch(u); if (!r.ok) throw new Error(r.status === 429 ? 'Demasiadas búsquedas de GIF, espera unos minutos' : 'No se pudo buscar GIF');
    const j = await r.json(), list = (j && j.data && j.data.data) || [];
    return list.map((g) => { const f = g.files || g.file || {}, urls = klipyPick(f); if (!urls.length) return null;
      const gifs = urls.filter((x) => /\.gif(\?|$)/i.test(x)), a = (gifs[Math.min(1, gifs.length - 1)] || urls[0]), p = gifs[0] || urls[0];
      return { id: String(g.id || g.slug || a), u: a, p, w: Number(g.width) || 200, h: Number(g.height) || 200 }; }).filter(Boolean);
  }
  const chatRef = (p) => /^s[0-9]{1,3}:/.test(String(p || ''));
  const readCache = new Map(); let readQ = null;
  function readChatRef(ref) {   // enlaces de lectura (1 h) de vídeos de chat en discos: se piden en lote y se guardan 50 min
    const c = readCache.get(ref); if (c && c.exp > Date.now()) return Promise.resolve(c.url);
    if (!readQ) {
      readQ = { refs: new Set(), waiters: [] };
      const q = readQ;
      setTimeout(async () => {
        readQ = null;
        let urls = {}; try { urls = (await fn('r2-sign', { action: 'read', refs: [...q.refs] })).urls || {}; } catch (e) { urls = {}; }
        for (const r of q.refs) if (urls[r]) readCache.set(r, { url: urls[r], exp: Date.now() + 50 * 60000 });
        q.waiters.forEach((w) => w(urls));
      }, 30);
    }
    readQ.refs.add(ref);
    return new Promise((res) => readQ.waiters.push((urls) => res(urls[ref] || '')));
  }
  async function removeR2(urls) {
    const l = (urls || []).filter((u) => u && !isSupaUrl(u)); if (!l.length || r2Off) return;
    try { await fn('r2-sign', { action: 'delete', urls: l.slice(0, 20) }); } catch (e) { /* queda para la limpieza del servidor */ }
  }
  /* v52: TODO reel de vídeo (≥ 3 MB) se OPTIMIZA solo antes de subir (vid-opt.js: 720p, menos bitrate, audio intacto; si no ahorra o falla, se sube el original) */
  const isReelVideo = (f, kind) => kind === 'reel' && (String(f.type || '').startsWith('video') || (!f.type && /\.(mp4|mov|m4v|webm)$/i.test(f.name || ''))) && f.size >= (slow() ? 1 : 3) * 1048576;
  const slow = () => !!(global.svSlow && global.svSlow());
  /* Con internet muy lento los vídeos se reducen a 480p y poco peso antes de subirlos */
  const SLOW_PLAN = { shortSide: 480, maxFps: 30, bpp: 0.07, minBps: 350e3, maxBps: 900e3, minBytes: 1048576 };
  async function shrink(f) {
    if (!slow() || !/^video/.test(String(f.type || '')) || f.size < 1048576) return f;
    try {
      await needLib('SvSeg', 'source/js/lib/mp4-seg.js'); await needLib('SvOpt', 'source/js/lib/vid-opt.js');
      return (await global.SvOpt.optimize(f, { plan: SLOW_PLAN })).file;
    } catch (e) { return f; }
  }
  /* Si el archivo del cortador no llegó al hosting (o la caché guarda una versión vieja del index.html que no lo carga), se intenta cargar al momento; si no existe, el error dice QUÉ archivo falta */
  function needLib(name, src) {
    if (global[name]) return Promise.resolve();
    return new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = src + '?v=' + (global.SV_BUILD || '');
      s.onload = () => (global[name] ? res() : rej(new Error('El archivo ' + src + ' está en el hosting pero no define ' + name)));
      s.onerror = () => rej(new Error('Falta el archivo ' + src + ' en tu hosting (no se encontró). Copia ese archivo de la actualización v51 junto a los demás de source/js/lib/ y vuelve a intentarlo'));
      document.head.appendChild(s);
    });
  }
  async function segmentUpload(f, onProgress, signal) {
    await needLib('SvSeg', 'source/js/lib/mp4-seg.js');
    const chk = await global.SvSeg.canSegment(f);
    if (!chk.ok) throw new Error('Este vídeo pesa ' + (f.size / 1048576).toFixed(0) + ' MB y no se puede partir para subirlo: ' + chk.reason + '. Expórtalo como MP4 (H.264/AAC) o más corto.');
    const done = [];
    try {
      const r = await global.SvSeg.publish(f, { upload: async (part) => { const u = await upload('post-media', part); done.push(u); return u; }, onProgress, signal });
      return { url: r.url0, type: 'video', seg: r.seg };
    } catch (e) {
      for (const u of done) { try { await removeByUrl(u); } catch (x) { /* la limpieza periódica del servidor lo retira */ } }   // partes huérfanas: se intenta limpiar ya
      throw e;
    }
  }
  /* Subida ANTICIPADA de un reel grande: empieza al ELEGIR el archivo (como upload-big.js), para leerlo antes de que Android invalide el permiso del selector
     y para que al publicar ya esté casi todo subido. El resultado queda en f.__svSeg. */
  /* onProgress(fase, 0..1, extra): fase 'opt' (optimizando) | 'up' (subiendo; extra = {n, tot} partes si se parte) */
  function preSegment(f, kind, onProgress) {
    if (!isReelVideo(f, kind) || !enabled) return null;
    if (f.__svSeg && !f.__svSeg.failed) return f.__svSeg;
    const ac = new AbortController(), h = { failed: false, done: false, opt: null, local: null, cancel: () => ac.abort() };
    h.cancelIfPending = () => { if (!h.done) ac.abort(); };
    const cb = onProgress || (() => {});
    let tmp = null, stage = 'copiar', file = f, keep = false;
    h.discard = () => { if (tmp) { tmp.cleanup(); tmp = null; } h.local = null; };
    h.promise = (async () => {
      try {
        tmp = await stableCopy(f); if (ac.signal.aborted) throw new Error('cancelado');
        file = tmp.file; stage = 'optimizar';
        try {   // optimizar: si cualquier cosa falla se sigue con el original (nunca bloquea la subida)
          await needLib('SvSeg', 'source/js/lib/mp4-seg.js'); await needLib('SvOpt', 'source/js/lib/vid-opt.js');
          const r = await global.SvOpt.optimize(file, { plan: slow() ? SLOW_PLAN : undefined, onProgress: (p) => cb('opt', p), signal: ac.signal });
          h.opt = { optimized: r.optimized, reason: r.reason, before: r.before, after: r.after, ms: r.ms, codec: r.codec, size: r.size };
          if (/cancelad/i.test(r.reason)) throw new Error('cancelado');
          file = r.file;
        } catch (e) { if (/cancelado/i.test(String(e && e.message))) throw e; h.opt = { optimized: false, reason: String(e && e.message || e), before: file.size, after: file.size }; }
        if (ac.signal.aborted) throw new Error('cancelado');
        stage = 'subir'; cb('up', 0.02, {});
        const viaR2 = await uploadR2(file, (p) => cb('up', p, {}), ac.signal); if (viaR2) { cb('up', 1, {}); return viaR2; }   // v52: R2 (sin tope de 50 MB)
        if (file.size > bucketMB() * 1048576) return await segmentUpload(file, (p, n, tot) => cb('up', p, { n, tot }), ac.signal);
        const url = await upload('post-media', file); cb('up', 1, {});
        return { url, type: 'video' };
      } catch (e) {
        if (/cancelado/i.test(String(e && e.message))) throw e;
        if (tmp && stage !== 'copiar') { keep = true; h.local = file; }   // se conserva la copia estable/optimizada: reintentar al publicar NO necesita releer el original (Android lo invalida)
        const msg = (NR(e) ? NR_MSG : String(e && e.message || e)) + ' [fase: ' + stage + ']';
        throw new Error(msg);
      }
      finally { h.done = true; if (tmp && !keep) { tmp.cleanup(); tmp = null; } }
    })();
    h.promise.catch(() => { h.failed = true; });
    f.__svSeg = h; return h;
  }
  async function uploadMedia(f, kind, onProgress) {
    const isVideo = String(f.type || '').startsWith('video') || (!f.type && /\.(mp4|mov|m4v|webm)$/i.test(f.name || ''));
    let localH = null;
    if (kind === 'reel' && f.__svSeg) {
      if (!f.__svSeg.failed) { try { return await f.__svSeg.promise; } catch (e) { /* si la anticipada falló se reintenta aquí */ } }
      if (f.__svSeg.local) { localH = f.__svSeg; f = localH.local; }   // reintento desde la copia guardada (ya optimizada), no desde el archivo original
    }
    const r = await uploadMediaNow(f, kind, onProgress, isVideo);
    if (localH && localH.discard) localH.discard();
    return r;
  }
  async function uploadMediaNow(f, kind, onProgress, isVideo) {
    if (isVideo && !(f.name || '').endsWith('-opt.mp4')) f = await shrink(f);
    { const viaR2 = await uploadR2(f, onProgress ? (p) => onProgress(p, 1, 1) : null); if (viaR2) return viaR2; }   // v52: cualquier vídeo de pulso/reel, si R2 está configurado
    if (isBigReelVideo(f, kind)) {
      try { return await segmentUpload((await stableCopy(f)).file, onProgress); } catch (e) { throw NR(e) ? new Error(NR_MSG) : e; }
    }
    return { url: await upload('post-media', f), type: isVideo ? 'video' : 'image' };
  }
  async function removeByUrl(url) {
    if (url && !isSupaUrl(url)) return removeR2([url]);   // v52: vídeo de R2
    const m = /\/storage\/v1\/object\/public\/post-media\/([A-Za-z0-9._\/-]+)$/.exec(String(url)); if (!m) return;
    await sb.storage.from('post-media').remove([m[1]]);
  }

  /* v85 · fragmentos de música. Si el servidor aún no tiene migracion41.sql, la primera vez que falle por la columna `clip` se publica SIN música (y se recuerda) en vez de romper la publicación. */
  let clipCol = true;
  const okClip = (c) => !!c && !(global.SvMusic && global.SvMusic.clipOk && !global.SvMusic.clipOk(c));
  async function withClip(doInsert, row, clip) {
    if (okClip(clip) && clipCol) {
      try { return await doInsert(Object.assign({}, row, { clip })); }
      catch (e) {
        if (!/clip/i.test(String((e && e.message) || ''))) throw e;
        if (clip.o !== undefined) { const c2 = Object.assign({}, clip); delete c2.o; try { return await doInsert(Object.assign({}, row, { clip: c2 })); } catch (e2) { if (!/clip/i.test(String((e2 && e2.message) || ''))) throw e2; } }   // sin migracion42.sql: se guarda sin el desfase de la letra
        clipCol = false;
      }
    }
    return doInsert(row);
  }
  const POST_SELECT = '*, author:profiles!posts_author_id_fkey(id,username,display_name,avatar_url)';
  const api = {
    enabled, client: sb, friendly, compressImage, upload, uploadMedia, preSegment, r2Info,
    segRegister: (url, h) => { segReg.set(url, h); }, segFor: (url) => segReg.get(url) || null, segForget: (url) => { const h = segReg.get(url); if (h && h.cancelIfPending) h.cancelIfPending(); segReg.delete(url); },

    /* ----- Identidad ----- */
    async signUp({ email, password, username, name, birthDate, captchaToken }) {
      need();
      return run(sb.auth.signUp({ email, password, options: { captchaToken, data: { username: String(username).toLowerCase(), name, birth_date: birthDate } } }));
    },
    async signIn(email, password, captchaToken) { need(); return run(sb.auth.signInWithPassword({ email, password, options: { captchaToken } })); },
    async savePushToken(token) { need(); return run(sb.rpc('save_push_token', { p_token: token })); },
    async signOut() { need(); const phone = global.AndroidApp && global.AndroidApp.pushToken && global.AndroidApp.pushToken();
      if (phone) { try { await run(sb.rpc('delete_push_token', { p_token: phone })); } catch (e) { /* sin red: el teléfono ignora avisos de otra cuenta */ } }
      const { error } = await sb.auth.signOut(); if (error) throw new Error(friendly(error)); clearSnaps(); },
    async resetPassword(email, captchaToken) { need(); return run(sb.auth.resetPasswordForEmail(email, { captchaToken, redirectTo: global.svShareBase() })).then((r) => { safeStorage.setItem('sv_reset_at', String(Date.now())); return r; }); },
    async updatePassword(password) { need(); return run(sb.auth.updateUser({ password })); },
    async session() { if (!enabled) return null; return (await sb.auth.getSession()).data.session; },
    onAuth(cb) { if (enabled) sb.auth.onAuthStateChange((event, session) => cb(event, session)); },

    /* ----- Perfil ----- */
    async myProfile() { need(); const u = (await sessionUser()); return snap('me', () => run(sb.from('profiles').select('*').eq('id', u.id).single())); },
    async profile(username) { need(); return run(sb.from('profiles').select('*').ilike('username', username).maybeSingle()); },
    async updateProfile(patch) {
      need();
      const allowed = ['display_name', 'bio', 'avatar_url', 'cover_url', 'links', 'info', 'is_private', 'show_online', 'show_followers', 'show_following', 'dm_policy'];
      const clean = {}; allowed.forEach((k) => { if (k in patch) clean[k] = patch[k]; });
      const u = (await sessionUser());
      try { return await run(sb.from('profiles').update(clean).eq('id', u.id).select().single()); }
      catch (e) {
        // Si migracion18.sql aún no está aplicada, no se pierde el resto de cambios del perfil
        if (/dm_policy/i.test(String(e && e.message)) && 'dm_policy' in clean) { delete clean.dm_policy; return run(sb.from('profiles').update(clean).eq('id', u.id).select().single()); }
        throw e;
      }
    },
    async searchProfiles(q) { need(); return run(sb.rpc('search_profiles', { q })); },

    /* ----- Relaciones ----- */
    async follow(id) { need(); const u = (await sessionUser()); return run(sb.from('follows').insert({ follower_id: u.id, followee_id: id }).select().single()); },
    async unfollow(id) { need(); const u = (await sessionUser()); return run(sb.from('follows').delete().eq('follower_id', u.id).eq('followee_id', id)); },
    async acceptFollow(followerId) { need(); const u = (await sessionUser()); return run(sb.from('follows').update({ status: 'accepted' }).eq('follower_id', followerId).eq('followee_id', u.id)); },
    async block(id) { need(); const u = (await sessionUser()); return run(sb.from('blocks').insert({ blocker_id: u.id, blocked_id: id })); },
    async unblock(id) { need(); const u = (await sessionUser()); return run(sb.from('blocks').delete().eq('blocker_id', u.id).eq('blocked_id', id)); },

    async myFollowing() { need(); const u = (await sessionUser()); return run(sb.from('follows').select('status, who:profiles!follows_followee_id_fkey(id,username)').eq('follower_id', u.id)); },
    async myBlocks() { need(); const u = (await sessionUser()); return run(sb.from('blocks').select('who:profiles!blocks_blocked_id_fkey(id,username)').eq('blocker_id', u.id)); },
    async myMutes() { need(); const u = (await sessionUser()); return run(sb.from('mutes').select('who:profiles!mutes_muted_id_fkey(id,username)').eq('muter_id', u.id)); },
    async mute(id) { need(); const u = (await sessionUser()); return run(sb.from('mutes').insert({ muter_id: u.id, muted_id: id })); },
    async unmute(id) { need(); const u = (await sessionUser()); return run(sb.from('mutes').delete().eq('muter_id', u.id).eq('muted_id', id)); },
    async followerRequests() { need(); const u = (await sessionUser()); return run(sb.from('follows').select('who:profiles!follows_follower_id_fkey(id,username)').eq('followee_id', u.id).eq('status', 'pending')); },

    /* ----- Publicaciones ----- */
    async createPost({ caption, files, premedia, location, visibility, allowComments, kind, communityId, clip, style, replyTo, onProgress }) {
      need();
      const u = (await sessionUser());
      const media = [], own = [];
      for (const m of premedia || []) media.push(m);   // ya subido antes (subida anticipada de un reel grande)
      for (const f of files || []) { const m = await uploadMedia(f, kind, onProgress); media.push(m); own.push(m); }
      try { const prow = { author_id: u.id, caption: caption || '', media, location: location || null, visibility: visibility || 'public', allow_comments: allowComments !== false, kind: kind || 'post', community_id: communityId || null }; if (style) prow.style = style; if (replyTo) prow.reply_to = replyTo; return await withClip((r) => run(sb.from('posts').insert(r).select(POST_SELECT).single()), prow, clip); }
      catch (e) {
        for (const m of own) for (const u of (m.seg ? m.seg.p : (m.url && !isSupaUrl(m.url) ? [m.url] : []))) { try { await removeByUrl(u); } catch (x) { /* nada */ } }   // lo ya subido ANTES se conserva para poder reintentar
        throw new Error('guardar el pulso: ' + e.message);
      }
    },
    /* ----- Hilos y reposts (migracion57) ----- */
    async anyPost(id) { need(); const rows = await run(sb.from('posts').select(POST_SELECT).eq('id', id).limit(1)); return live(rows)[0] || null; },
    async replies(ids) { need(); return live(await run(sb.from('posts').select(POST_SELECT).in('reply_to', ids).is('deleted_at', null).order('created_at', { ascending: true }).limit(60))); },
    async setRepost(id, on) { need(); const u = await sessionUser(); return run(on ? sb.from('reposts').upsert({ user_id: u.id, post_id: id }, { onConflict: 'user_id,post_id', ignoreDuplicates: true }) : sb.from('reposts').delete().eq('user_id', u.id).eq('post_id', id)); },
    async threadState(ids) {
      need(); const u = await sessionUser();
      const [counts, mine] = await Promise.all([run(sb.from('posts').select('id,replies_count,reposts_count').in('id', ids)), run(sb.from('reposts').select('post_id').eq('user_id', u.id).in('post_id', ids))]);
      return { counts: counts || [], mine: (mine || []).map((x) => x.post_id) };
    },
    async userReposts(userId) { need(); const rows = await run(sb.from('reposts').select('created_at, post:posts(' + POST_SELECT + ')').eq('user_id', userId).order('created_at', { ascending: false }).limit(30)); return live((rows || []).map((x) => x.post).filter((p) => p && !p.deleted_at)); },
    async followedReposts() {
      need(); const u = await sessionUser();
      const f = await run(sb.from('follows').select('followee_id').eq('follower_id', u.id).eq('status', 'accepted').limit(200));
      if (!f || !f.length) return [];
      const rows = await run(sb.from('reposts').select('who:profiles!reposts_user_id_fkey(username), post:posts(' + POST_SELECT + ')').in('user_id', f.map((x) => x.followee_id)).order('created_at', { ascending: false }).limit(15));
      return (rows || []).filter((x) => x.post && x.who && !x.post.deleted_at && !x.post.archived_at && x.post.kind === 'post' && !x.post.community_id).map((x) => ({ post: x.post, who: x.who.username }));
    },
    async feed(before) { need(); const q = () => run(sb.rpc('get_feed', before ? { p_before: before } : {}).select(POST_SELECT)); return live(await (before ? q() : snap('feed', q))); },
    async cachedFeed() {   // Siguiendo + Para ti, como se verán al llegar lo nuevo
      const mine = (await cached('feed')) || [], more = ((await cached('explore')) || []).filter((e) => !mine.some((m) => m.id === e.id));
      return live(mine.concat(more)).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    },
    async cachedProfile() { return cached('me'); },
    storedUid: () => (enabled ? storedUid() : null),
    async setArchived(id, on) { need(); return run(sb.from('posts').update({ archived_at: on ? new Date().toISOString() : null }).eq('id', id)); },
    async archivedPosts() { need(); const uid = (await sessionUser()).id; return run(sb.from('posts').select(POST_SELECT).eq('author_id', uid).not('archived_at', 'is', null).order('archived_at', { ascending: false }).limit(90)); },
    async searchPosts(q) { need(); return run(sb.rpc('search_posts', { q }).select(POST_SELECT)); },
    /* v82 · Juegos de la comunidad y juegos en reels (migracion40). El servidor fija creador y propietario; el cliente solo manda el JSON del juego (validado también aquí al leerlo) */
    gamesOk: true,
    async publishGame({ id, name, spec, remixOf }) {
      need(); const u = (await sessionUser()), SEL = '*, creator:profiles!user_games_creator_id_fkey(id,username), owner:profiles!user_games_owner_id_fkey(id,username)';
      if (id) return run(sb.from('user_games').update({ name, spec }).eq('id', id).select(SEL).single());
      return run(sb.from('user_games').insert({ owner_id: u.id, creator_id: u.id, name, spec, remix_of: remixOf || null }).select(SEL).single());
    },
    async communityGames(q) {
      need(); let r = sb.from('user_games').select('*, creator:profiles!user_games_creator_id_fkey(id,username), owner:profiles!user_games_owner_id_fkey(id,username)').order('created_at', { ascending: false }).limit(40);
      q = String(q || '').replace(/[%_,()\\]/g, ' ').trim().slice(0, 40); if (q) r = r.ilike('name', '%' + q + '%'); return run(r);
    },
    async gameById(id) { need(); return run(sb.from('user_games').select('*, creator:profiles!user_games_creator_id_fkey(id,username), owner:profiles!user_games_owner_id_fkey(id,username)').eq('id', id).single()); },
    async deleteGame(id) { need(); return run(sb.from('user_games').delete().eq('id', id)); },
    async reportGame(id, reason) { need(); const u = (await sessionUser()); return run(sb.from('game_reports').insert({ game_id: id, reporter_id: u.id, reason: reason || 'otro' })); },
    async attachReelGame(postId, g) { need(); return run(sb.from('reel_games').insert({ post_id: postId, builtin: g.builtin || null, game_id: g.gameId || null, seed: g.seed, score: g.score })); },
    async reelGames(ids) { need(); if (!ids || !ids.length) return []; return run(sb.from('reel_games').select('*, creator:profiles!reel_games_creator_id_fkey(id,username), owner:profiles!reel_games_owner_id_fkey(id,username)').in('post_id', ids)); },
    async trendingTags() { need(); return run(sb.rpc('trending_tags', { p_hours: 168, p_limit: 10 })); },
    async reels(before) { need(); const q = () => run(sb.rpc('get_reels', before ? { p_before: before } : {}).select(POST_SELECT)); return live(await (before ? q() : snap('reels', q))); },
    async explore(before) { need(); const q = () => run(sb.rpc('get_explore', before ? { p_before: before } : {}).select(POST_SELECT)); return live(await (before ? q() : snap('explore', q))); },
    async userPosts(userId, before) {
      need();
      let q = sb.from('posts').select(POST_SELECT).eq('author_id', userId).eq('kind', 'post').is('community_id', null).order('created_at', { ascending: false }).limit(30);
      if (before) q = q.lt('created_at', before);
      return live(await run(q));
    },
    /* v64 · Notas (migracion30). La RLS hace que solo veas las de quien sigues; el trigger fija la caducidad (24 h) y valida la canción */
    async notes() { need(); return run(sb.from('notes').select('*, author:profiles!notes_author_id_fkey(id,username,display_name,avatar_url)').gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(60)); },
    clipCol: () => clipCol,   // v85: false = el servidor aún no tiene migracion41.sql
    async setNote({ body, song, media, clip }) { need(); const u = (await sessionUser()); const row = { author_id: u.id, body: body || null, song: song || null }; if (media !== undefined) row.media = media || null;   /* v74: sin la clave `media` los servidores sin migracion36.sql siguen funcionando; `null` la borra */ if (clip === null) row.clip = null;   /* v85: `null` borra el fragmento (solo si ya existe la columna) */ return withClip((r) => run(sb.from('notes').upsert(r, { onConflict: 'author_id' })), row, clip || undefined); },
    /* ---- v76 · CHISPAS (migracion37.sql): foto de cámara en un bucket PRIVADO; se ve con URL firmada ---- */
    async chispas() { need(); return run(sb.from('chispas').select('*, author:profiles!chispas_author_id_fkey(id,username,display_name,avatar_url)').gt('expires_at', new Date().toISOString()).order('created_at', { ascending: true }).limit(300)); },
    async addChispa(blob, caption) {
      need(); const uid = (await sessionUser()).id, mime = blob.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
      const path = uid + '/' + (crypto.randomUUID ? crypto.randomUUID() : '00000000-0000-4000-8000-' + Date.now().toString(16).padStart(12, '0').slice(-12)) + (mime === 'image/jpeg' ? '.jpg' : '.webp');
      await run(sb.storage.from('chispas').upload(path, blob, { contentType: mime, upsert: false }));
      try { return await run(sb.from('chispas').insert({ author_id: uid, path, caption: caption || null }).select().single()); }
      catch (e) { try { await sb.storage.from('chispas').remove([path]); } catch (e2) { /* queda huérfana: pesa < 800 KB y nadie la ve */ } throw e; }
    },
    async chispaUrls(paths) { need(); if (!paths.length) return {}; const { data, error } = await sb.storage.from('chispas').createSignedUrls(paths, 3600); if (error) throw error; const m = {}; (data || []).forEach((d) => { if (d && d.signedUrl && d.path) m[d.path] = d.signedUrl; }); return m; },
    async deleteChispa(c) { need(); try { await sb.storage.from('chispas').remove([c.path]); } catch (e) { /* si falla el archivo, igualmente se borra la fila */ } return run(sb.from('chispas').delete().eq('id', c.id)); },
    async chispaHistory(before, todas) {   // tus chispas de más de 24 h (solo tuyas)
      need(); const uid = (await sessionUser()).id; let q = sb.from('chispas').select('id,path,caption,created_at').eq('author_id', uid); if (!todas) q = q.lte('expires_at', new Date().toISOString());
      if (before) q = q.lt('created_at', before);
      return run(q.order('created_at', { ascending: false }).limit(60));
    },
    async deleteNote() { need(); const u = (await sessionUser()); return run(sb.from('notes').delete().eq('author_id', u.id)); },
    async postById(id) {   // v63: abrir un enlace compartido (#post-<id>). La visibilidad la decide RLS: si no puedes verlo, devuelve null
      need(); if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id))) return null;
      const rows = await run(sb.from('posts').select(POST_SELECT).eq('id', id).eq('kind', 'post').limit(1));
      return rows && rows[0] ? rows[0] : null;
    },
    async setVisibility(id, visibility) {   // v58: cambiar quién ve un pulso YA publicado (RLS: solo el autor; guard_posts no toca la visibilidad)
      need(); if (!['public', 'followers', 'private'].includes(visibility)) throw new Error('Privacidad no válida');
      return run(sb.from('posts').update({ visibility }).eq('id', id));
    },
    async deletePost(id) {
      need();
      let parts = [], r2u = [];
      try { const r = await sb.from('posts').select('media').eq('id', id).maybeSingle(); const md = (r.data && r.data.media) || []; parts = md.flatMap((m) => (m && m.seg && Array.isArray(m.seg.p) ? m.seg.p : [])); r2u = md.map((m) => m && m.url).filter((u) => u && !isSupaUrl(u)); } catch (e) { /* sin partes que limpiar */ }
      const out = await run(sb.from('posts').delete().eq('id', id));
      for (const u of parts) { try { await removeByUrl(u); } catch (e) { /* la limpieza periódica del servidor lo retira */ } }   // v51: las partes de un reel por segmentos
      if (r2u.length) await removeR2(r2u);   // v52: vídeos en R2
      return out;
    },
    async setLike(postId, on) {
      need(); const u = (await sessionUser());
      return on ? run(sb.from('likes').insert({ user_id: u.id, post_id: postId })) : run(sb.from('likes').delete().eq('user_id', u.id).eq('post_id', postId));
    },
    async setSave(postId, on) {
      need(); const u = (await sessionUser());
      return on ? run(sb.from('saves').insert({ user_id: u.id, post_id: postId })) : run(sb.from('saves').delete().eq('user_id', u.id).eq('post_id', postId));
    },
    async myLikes(ids) { need(); if (!ids.length) return []; const u = (await sessionUser()); return (await run(sb.from('likes').select('post_id').eq('user_id', u.id).in('post_id', ids))).map((r) => r.post_id); },
    async mySaves(ids) { need(); if (!ids.length) return []; const u = (await sessionUser()); return (await run(sb.from('saves').select('post_id').eq('user_id', u.id).in('post_id', ids))).map((r) => r.post_id); },
    async myCommentLikes(ids) { need(); if (!ids.length) return []; const u = (await sessionUser()); return (await run(sb.from('comment_likes').select('comment_id').eq('user_id', u.id).in('comment_id', ids))).map((r) => r.comment_id); },
    /* v72 · me gusta de historias y notas (migracion33). Dar me gusta crea una NOTIFICACIÓN para la persona dueña; no se envía ningún mensaje */
    async setStoryLike(id, on) { need(); const u = (await sessionUser()); return on ? run(sb.from('story_likes').insert({ user_id: u.id, story_id: id })) : run(sb.from('story_likes').delete().eq('user_id', u.id).eq('story_id', id)); },
    async myStoryLikes(ids) { need(); if (!ids.length) return []; const u = (await sessionUser()); return (await run(sb.from('story_likes').select('story_id').eq('user_id', u.id).in('story_id', ids))).map((r) => r.story_id); },
    async setNoteLike(authorId, on) { need(); const u = (await sessionUser()); return on ? run(sb.from('note_likes').insert({ user_id: u.id, author_id: authorId })) : run(sb.from('note_likes').delete().eq('user_id', u.id).eq('author_id', authorId)); },
    async myNoteLikes(authorIds) { need(); if (!authorIds.length) return []; const u = (await sessionUser()); return (await run(sb.from('note_likes').select('author_id').eq('user_id', u.id).in('author_id', authorIds))).map((r) => r.author_id); },
    async setCommentLike(id, on) {
      need(); const u = (await sessionUser());
      return on ? run(sb.from('comment_likes').insert({ user_id: u.id, comment_id: id })) : run(sb.from('comment_likes').delete().eq('user_id', u.id).eq('comment_id', id));
    },
    async followersOf(id) { need(); return run(sb.from('follows').select('who:profiles!follows_follower_id_fkey(id,username,display_name,avatar_url)').eq('followee_id', id).eq('status', 'accepted').limit(200)); },
    async followingOf(id) { need(); return run(sb.from('follows').select('who:profiles!follows_followee_id_fkey(id,username,display_name,avatar_url)').eq('follower_id', id).eq('status', 'accepted').limit(200)); },
    async comments(postId) { need(); return run(sb.from('comments').select('*, author:profiles!comments_author_id_fkey(id,username,display_name,avatar_url)').eq('post_id', postId).order('created_at')); },
    async addComment(postId, body, parentId) {
      need(); const u = (await sessionUser());
      return run(sb.from('comments').insert({ post_id: postId, author_id: u.id, body, parent_id: parentId || null }).select('*, author:profiles!comments_author_id_fkey(id,username,display_name,avatar_url)').single());
    },
    async deleteComment(id) { need(); return run(sb.from('comments').delete().eq('id', id)); },

    /* ----- Comunidades ----- */
    async myCommunities() { need(); const u = (await sessionUser()); return run(sb.from('community_members').select('role,status,community:communities(id,slug,name,description,is_private,members_count,owner_id)').eq('user_id', u.id)); },
    async discoverCommunities(q) {
      need();
      let r = sb.from('communities').select('id,slug,name,description,is_private,members_count,owner_id').order('members_count', { ascending: false }).limit(30);
      if (q && q.trim().length >= 2) r = r.ilike('name', '%' + q.trim().replace(/[%_]/g, '') + '%');
      return run(r);
    },
    async createCommunity({ name, description, isPrivate }) {
      need(); const u = (await sessionUser());
      const slug = String(name).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) + '-' + Math.random().toString(36).slice(2, 6);
      return run(sb.from('communities').insert({ name, slug, description: description || '', is_private: !!isPrivate, owner_id: u.id }).select().single());
    },
    async myMembership(cid) { need(); const u = (await sessionUser()); return run(sb.from('community_members').select('role,status').eq('community_id', cid).eq('user_id', u.id).maybeSingle()); },
    async joinCommunity(cid) { need(); const u = (await sessionUser()); return run(sb.from('community_members').insert({ community_id: cid, user_id: u.id }).select('role,status').single()); },
    async leaveCommunity(cid) { need(); const u = (await sessionUser()); return run(sb.from('community_members').delete().eq('community_id', cid).eq('user_id', u.id)); },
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
    async appeal(suspensionId, message) { need(); const u = (await sessionUser()); return run(sb.from('appeals').insert({ suspension_id: suspensionId, user_id: u.id, message })); },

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
    async myEventRsvps() { need(); const u = (await sessionUser()); return run(sb.from('event_rsvps').select('status, event:events(*, creator:profiles!events_creator_id_fkey(id,username,display_name))').eq('user_id', u.id)); },
    async createEvent({ title, description, location, startsAt }) { need(); const u = (await sessionUser()); return run(sb.from('events').insert({ creator_id: u.id, title, description: description || '', location: location || null, starts_at: startsAt }).select('*, creator:profiles!events_creator_id_fkey(id,username,display_name)').single()); },
    async myRsvp(eventId) { need(); const u = (await sessionUser()); const r = await run(sb.from('event_rsvps').select('status').eq('event_id', eventId).eq('user_id', u.id).maybeSingle()); return r ? r.status : null; },
    async setRsvp(eventId, status) {
      need(); const u = (await sessionUser());
      if (!status) return run(sb.from('event_rsvps').delete().eq('event_id', eventId).eq('user_id', u.id));
      return run(sb.from('event_rsvps').upsert({ event_id: eventId, user_id: u.id, status }));
    },
    async deleteEvent(id) { need(); return run(sb.from('events').delete().eq('id', id)); },

    /* ----- Historias ----- */
    async createStory({ file, text, hiddenText, clip, edit }) {
      need(); const u = (await sessionUser());
      const url = file ? await upload('stories', file) : null;
      const srow = { author_id: u.id, media_url: url, media_type: file ? (file.type.startsWith('video') ? 'video' : 'image') : 'text', text: text || null, hidden_text: hiddenText || null }; if (edit) srow.edit = edit; return withClip((r) => run(sb.from('stories').insert(r).select().single()), srow, clip);   // v85
    },
    async myStories() { need(); const uid = (await sessionUser()).id; return run(sb.from('stories').select('*').eq('author_id', uid).order('created_at', { ascending: false }).limit(90)); },
    async deleteStory(id, url) {
      need(); await run(sb.from('stories').delete().eq('id', id));
      const m = /\/object\/public\/stories\/(.+)$/.exec(url || ''); if (m) await sb.storage.from('stories').remove([decodeURIComponent(m[1])]);
    },
    async stories() { need(); const rows = await snap('stories', () => run(sb.from('stories').select('*, author:profiles!stories_author_id_fkey(id,username,display_name,avatar_url)').gt('expires_at', new Date().toISOString()).order('created_at'))); return rows.filter((r) => Date.parse(r.expires_at) > Date.now()); },
    async markStorySeen(id) { need(); const u = (await sessionUser()); await sb.from('story_views').upsert({ story_id: id, viewer_id: u.id }, { ignoreDuplicates: true }); },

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
    async markConversationRead(convId) { need(); const u = (await sessionUser()); return run(sb.from('conversation_members').update({ last_read_at: new Date().toISOString() }).eq('conversation_id', convId).eq('user_id', u.id)); },
    async editMessage(id, body) { need(); return run(sb.from('messages').update({ body }).eq('id', id)); },
    async deleteMessage(id, mediaRef) { need(); const r = await run(sb.from('messages').update({ deleted_at: new Date().toISOString() }).eq('id', id)); if (chatRef(mediaRef)) removeR2([mediaRef]); return r; },
    /* v60 · STICKERS propios (tabla stickers + bucket público `stickers`) y GIF de GIPHY (opcional: giphyKey en config.js) */
    async myStickers() { need(); return run(sb.from('stickers').select('id,url,animated,created_at').order('created_at', { ascending: false }).limit(80)); },
    async addSticker(file, animated) {
      need(); const url = await upload('stickers', file), uid = (await sessionUser()).id;
      return run(sb.from('stickers').insert({ owner_id: uid, url, animated: !!animated }).select('id,url,animated,created_at').single());
    },
    async saveSticker(url, animated) {   // guardar un sticker que te mandaron
      need(); const uid = (await sessionUser()).id;
      return run(sb.from('stickers').upsert({ owner_id: uid, url, animated: !!animated }, { onConflict: 'owner_id,url', ignoreDuplicates: true }).select('id,url,animated,created_at'));
    },
    async removeSticker(id, url) {
      need(); await run(sb.from('stickers').delete().eq('id', id));
      const m = /\/storage\/v1\/object\/public\/stickers\/(.+)$/.exec(String(url || ''));
      const uid = (await sessionUser()).id;
      if (m && m[1].startsWith(uid + '/')) { try { await sb.storage.from('stickers').remove([m[1]]); } catch (e) { /* queda huérfano, pesa muy poco */ } }
    },
    uploadStickerFile(file) { need(); return upload('stickers', file); },   // para GIF/imágenes que llegan desde el teclado
    gifEnabled() { return !!(cfg && (cfg.klipyKey || cfg.giphyKey)); },
    gifProvider() { return cfg && cfg.klipyKey ? 'klipy' : (cfg && cfg.giphyKey ? 'giphy' : ''); },
    async gifSearch(q, offset) {
      if (!(cfg && (cfg.klipyKey || cfg.giphyKey))) throw new Error('El buscador de GIF no está activado');
      if (cfg.klipyKey) return klipySearch(q, offset);
      const base = 'https://api.giphy.com/v1/gifs/' + (q ? 'search' : 'trending');
      const u = base + '?api_key=' + encodeURIComponent(cfg.giphyKey) + '&limit=24&rating=pg-13&lang=es&offset=' + (offset || 0) + (q ? '&q=' + encodeURIComponent(q) : '');
      const r = await fetch(u); if (!r.ok) throw new Error(r.status === 429 ? 'Demasiadas búsquedas de GIF, espera unos minutos' : 'No se pudo buscar GIF');
      const j = await r.json(), ok = (x) => /^https:\/\/(media[0-9]*|i)\.giphy\.com\//.test(String(x || ''));
      return (j.data || []).map((g) => { const im = g.images || {}, a = im.fixed_width || im.downsized || {}, p = im.fixed_width_small || a;
        return { id: g.id, u: a.url, p: (p.url || a.url), w: Number(a.width) || 200, h: Number(a.height) || 200 }; }).filter((g) => ok(g.u) && ok(g.p));
    },
    uploadChatFile, uploadChatVideo, chatVideoMaxS: CHAT_VIDEO_MAX_S,
    async sendMessage(convId, body, kind, mediaUrl) {
      need(); const u = (await sessionUser());
      return run(sb.from('messages').insert({ conversation_id: convId, sender_id: u.id, body: body || '', kind: kind || 'text', media_url: mediaUrl || null }).select().single());
    },
    subscribeAllMessages(cb) {
      need();
      const ch = sb.channel('msgs-all')
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (p) => cb(p.new, 'INSERT'))
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages' }, (p) => cb(p.new, 'UPDATE')).subscribe();
      return () => sb.removeChannel(ch);
    },
    async signedChatUrl(path) { need(); if (chatRef(path)) return readChatRef(path); const { data, error } = await sb.storage.from('chat-media').createSignedUrl(path, 3600); return error ? null : data.signedUrl; },
    subscribeMessages(convId, cb) {
      need();
      const ch = sb.channel('msgs-' + convId).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: 'conversation_id=eq.' + convId }, (p) => cb(p.new)).subscribe();
      return () => sb.removeChannel(ch);
    },

    /* ----- Notificaciones ----- */
    async notifications() { need(); return run(sb.from('notifications').select('*, actor:profiles!notifications_actor_id_fkey(id,username,display_name,avatar_url)').order('created_at', { ascending: false }).limit(50)); },
    async markNotificationsRead(ids) { need(); let q = sb.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null); if (ids && ids.length) q = q.in('id', ids); return run(q); },
    async deleteNotification(id) { need(); return run(sb.from('notifications').delete().eq('id', id)); },
    async rejectFollow(followerId) { need(); const u = (await sessionUser()); return run(sb.from('follows').delete().eq('follower_id', followerId).eq('followee_id', u.id)); },
    async myStoryViews() { need(); const u = (await sessionUser()); return (await run(sb.from('story_views').select('story_id').eq('viewer_id', u.id))).map((r) => r.story_id); },
    /* Quién vio una historia: la RLS (story_views_select) solo se lo permite a su autora/autor */
    async storyViewers(id) { need(); return run(sb.from('story_views').select('created_at, viewer:profiles!story_views_viewer_id_fkey(id,username,display_name,avatar_url)').eq('story_id', id).order('created_at', { ascending: false }).limit(200)); },
    async exportData() { need(); return run(sb.rpc('export_my_data')); },
    async deleteAccount(password) { return fn('delete-account', { password, confirm: true }); },
    /* v73 · Caché colectiva de sincronización de letras (migracion35): el consenso es solo una PISTA que la app verifica contra el audio */
    async songSyncHint(trackId, previewKey) { need(); const r = await run(sb.rpc('song_sync_hint', { p_track: trackId, p_preview: previewKey })); return r && r[0] ? r[0] : null; },
    async songSyncVote(v) { need(); const u = (await sessionUser()); return run(sb.from('song_sync_votes').upsert({ user_id: u.id, track_id: v.track_id, preview_key: v.preview_key, off: v.off, method: v.method, conf: v.conf == null ? null : v.conf, auto_off: v.auto_off == null ? null : v.auto_off }, { onConflict: 'track_id,preview_key,user_id' })); },
    async accessToken() { need(); const s = (await sb.auth.getSession()).data.session; return s ? s.access_token : null; },
    /* v72 · Llamadas (migracion34): solo señalización; el audio/vídeo va directo entre teléfonos por WebRTC */
    async callSignal(toId, callId, kind, payload) { need(); const u = (await sessionUser()); return run(sb.from('call_signals').insert({ call_id: callId, from_id: u.id, to_id: toId, kind, payload: payload || null })); },
    async callSignalsSince(afterId) { need(); const u = (await sessionUser()); const since = new Date(Date.now() - 60000).toISOString(); return run(sb.from('call_signals').select('*').eq('to_id', u.id).gt('id', afterId || 0).gt('created_at', since).order('id', { ascending: true }).limit(100)); },
    subscribeCallSignals(myId, cb) {
      need(); const ch = sb.channel('calls-' + myId).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'call_signals', filter: 'to_id=eq.' + myId }, (p) => cb(p.new)).subscribe();
      return () => sb.removeChannel(ch);
    },
    /* ---- v79 · SALAS de videollamada para varias personas (migracion39.sql). Todo cambio pasa por funciones del servidor ---- */
    async createRoom(title, video, max) { need(); return run(sb.rpc('create_room', { p_title: title || null, p_video: video !== false, p_max: max || 4 })); },
    async peekRoom(token) { need(); return run(sb.rpc('peek_room', { p_token: token })); },
    async joinRoom(token) { need(); return run(sb.rpc('join_room', { p_token: token })); },
    async roomState(id) { need(); return run(sb.rpc('room_state', { p_room: id })); },
    async leaveRoom(id) { need(); return run(sb.rpc('leave_room', { p_room: id })); },
    async roomAdmin(id, action, userId) { need(); return run(sb.rpc('room_admin', { p_room: id, p_action: action, p_user: userId || null })); },
    async roomSignal(roomId, toId, kind, payload) { need(); const u = (await sessionUser()); return run(sb.from('room_signals').insert({ room_id: roomId, from_id: u.id, to_id: toId, kind, payload: payload || null })); },
    async roomSignalsSince(roomId, afterId) { need(); const u = (await sessionUser()); const since = new Date(Date.now() - 60000).toISOString(); return run(sb.from('room_signals').select('*').eq('room_id', roomId).eq('to_id', u.id).gt('id', afterId || 0).gt('created_at', since).order('id', { ascending: true }).limit(200)); },
    subscribeRoom(roomId, myId, onSignal, onMembers) {
      need(); const ch = sb.channel('room-' + roomId)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'room_signals', filter: 'to_id=eq.' + myId }, (p) => { if (p.new && p.new.room_id === roomId) onSignal(p.new); })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'call_room_members', filter: 'room_id=eq.' + roomId }, () => onMembers())
        .subscribe();
      return () => sb.removeChannel(ch);
    },
    subscribeNotifications(cb) {
      need();
      const ch = sb.channel('notifs').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications' }, (p) => cb(p.new)).subscribe();
      return () => sb.removeChannel(ch);
    },

    /* ----- Moderación ----- */
    async report(targetType, targetId, reason, details) {
      need(); const u = (await sessionUser());
      return run(sb.from('reports').insert({ reporter_id: u.id, target_type: targetType, target_id: targetId, reason, details: details || null }));
    }
  };
  global.SvBackend = api;
})(window);
