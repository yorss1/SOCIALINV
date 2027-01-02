/* =====================================================
   SvUpload — subidas GRANDES por trozos, reanudables, pensadas para que muchas personas suban a la vez sin tumbar el servicio.
   Adaptado del esquema de PUVE (trozos + reintentos + claves idempotentes + límites que fallan cerrado), pero el archivo va
   DIRECTO a Storage (protocolo TUS, trozos de 6 MB): nunca pasa por una Edge Function ni se carga entero en memoria.

   Flujo:  1) upload_begin (admisión)  2) TUS: crear / reanudar  3) trozos de 6 MB, uno por uno  4) upload_finish.
   Reglas de «buen vecino» (lo que evita avalanchas):
   · Sala de espera: si la app está llena, el servidor responde «ocupado, vuelve en N s» y se espera N s + azar (nunca todos a la vez).
   · Reintentos con retardo exponencial y azar completo («full jitter»); respeta Retry-After; presupuesto total de reintentos.
   · Un solo trozo en vuelo por subida y una sola subida activa por pestaña (las demás esperan su turno).
   · Si no hay internet, no insiste: espera el evento «online».
   · Token renovado en cada trozo (una subida de horas no se cae por caducar la sesión).
   · Reanudable: la huella del archivo (nombre+tamaño+fecha) recupera la misma subida tras cortes o recargas.
   La API (begin/finish/abort/token/endpoint/fetch/store) se inyecta: así se prueba sin Supabase (scripts/test_upload_big.js).
   ===================================================== */
(function (global) {
  'use strict';
  var CHUNK = 6 * 1024 * 1024;          // Supabase exige exactamente 6 MB por trozo (salvo el último)
  var BIG = 20 * 1024 * 1024;           // desde aquí se usa este camino
  var CHUNK_RETRIES = 6, RETRY_BUDGET = 60, BASE = 1000, CAP = 30000;
  var QUEUE_MAX_WAIT = 15 * 60 * 1000;  // cuánto aguanta en la sala de espera
  var CHUNK_TIMEOUT = 180000;

  function make() {
  var cfg = { api: null, sleep: null, now: Date.now, chunk: CHUNK };   // chunk solo se cambia en pruebas: en producción Supabase exige 6 MB
  var pending = 0, chain = Promise.resolve(), idleCbs = [], ui = null;

  function cancelled() { var e = new Error('Subida cancelada'); e.cancelled = true; return e; }
  function sleep(ms, h) {
    if (cfg.sleep) return cfg.sleep(ms, h);
    return new Promise(function (res, rej) {
      var t = setTimeout(function () { clean(); res(); }, ms);
      function clean() { clearTimeout(t); if (h) h.signal.removeEventListener('abort', onAbort); }
      function onAbort() { clean(); rej(cancelled()); }
      if (h) { if (h.signal.aborted) { clean(); return rej(cancelled()); } h.signal.addEventListener('abort', onAbort); }
    });
  }
  /* «Full jitter»: espera al azar entre 0 y el tope exponencial (evita que miles de clientes reintenten en el mismo segundo) */
  function backoff(attempt) { return Math.random() * Math.min(CAP, BASE * Math.pow(2, attempt)); }
  function b64(s) { return btoa(unescape(encodeURIComponent(String(s)))); }
  function fingerprint(file, bucket) { return ('svup|' + bucket + '|' + (file.name || '') + '|' + file.size + '|' + (file.lastModified || 0)).slice(0, 200); }
  function store() {
    var s = cfg.api && cfg.api.store; if (s) return s;
    return { get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
             set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) { /* sin almacenamiento */ } },
             del: function (k) { try { localStorage.removeItem(k); } catch (e) { /* sin almacenamiento */ } } };
  }
  function f() { return (cfg.api && cfg.api.fetch) || global.fetch.bind(global); }
  function waitOnline(h) {
    if (global.navigator && navigator.onLine !== false) return Promise.resolve();
    return new Promise(function (res, rej) {
      function ok() { global.removeEventListener('online', ok); res(); }
      global.addEventListener('online', ok);
      if (h) h.signal.addEventListener('abort', function () { global.removeEventListener('online', ok); rej(cancelled()); });
    });
  }

  function request(method, url, headers, body, h, timeout) {
    var ctl = new AbortController(), t = setTimeout(function () { ctl.abort(); }, timeout || CHUNK_TIMEOUT);
    function onAbort() { ctl.abort(); }
    h.signal.addEventListener('abort', onAbort);
    return f()(url, { method: method, headers: headers, body: body, signal: ctl.signal })
      .then(function (r) { clearTimeout(t); h.signal.removeEventListener('abort', onAbort); return r; },
            function (e) { clearTimeout(t); h.signal.removeEventListener('abort', onAbort); if (h.signal.aborted) throw cancelled(); throw e; });
  }

  async function authHeaders(forceFresh) {
    var tok = await cfg.api.token(!!forceFresh);
    var h = { 'Tus-Resumable': '1.0.0', 'x-upsert': 'false' };
    if (tok) h.authorization = 'Bearer ' + tok;
    if (cfg.api.apikey) h.apikey = cfg.api.apikey;
    return h;
  }

  /* Clasifica una respuesta/errores para decidir: reintentar, realinear, renovar token, recrear o fallar */
  function classify(status) {
    if (status === 409 || status === 460) return 'offset';
    if (status === 401 || status === 403) return 'auth';
    if (status === 404 || status === 410) return 'gone';
    if (status === 429 || status === 408 || status >= 500) return 'retry';
    if (status === 413) return 'toolarge';
    return 'fatal';
  }
  function retryAfterMs(r) { var v = r && r.headers && r.headers.get && r.headers.get('retry-after'); var n = v ? Number(v) : NaN; return isFinite(n) ? Math.min(n * 1000, 120000) : 0; }

  async function admit(file, bucket, fp, h, report) {
    var started = cfg.now();
    for (var i = 0; ; i++) {
      if (h.signal.aborted) throw cancelled();
      var r = await cfg.api.begin(bucket, file.size, file.type || 'application/octet-stream', fp);
      if (r && r.ok) return r;
      var reason = r && r.reason;
      if (reason !== 'busy' && reason !== 'user_busy' && reason !== 'rate') throw new Error('No se pudo iniciar la subida');
      if (cfg.now() - started > QUEUE_MAX_WAIT) throw new Error('La aplicación está muy concurrida. Inténtalo en unos minutos');
      var wait = Math.max(1, Number(r.retry_after) || 20) * 1000;
      wait = wait * (1 + Math.random() * 0.25);                       // un poco más de azar encima del que ya manda el servidor
      report({ state: 'queued', reason: reason, wait: Math.round(wait / 1000) });
      await sleep(wait, h);
    }
  }

  async function tusCreate(session, file, h) {
    var meta = ['bucketName ' + b64(session.bucket), 'objectName ' + b64(session.path), 'contentType ' + b64(file.type || 'application/octet-stream'), 'cacheControl ' + b64('3600')].join(',');
    var hd = await authHeaders(false);
    hd['Upload-Length'] = String(file.size); hd['Upload-Metadata'] = meta;
    var r = await request('POST', cfg.api.endpoint, hd, null, h, 60000);
    if (r.status !== 201) { var e = new Error('create ' + r.status); e.status = r.status; e.resp = r; throw e; }
    var loc = r.headers.get('location'); if (!loc) throw new Error('El servidor no devolvió la dirección de subida');
    return new URL(loc, cfg.api.endpoint).toString();
  }
  async function tusOffset(url, h) {
    var r = await request('HEAD', url, await authHeaders(false), null, h, 60000);
    if (r.status === 404 || r.status === 410) return -1;
    if (!r.ok) { var e = new Error('head ' + r.status); e.status = r.status; e.resp = r; throw e; }
    return Number(r.headers.get('upload-offset') || 0);
  }

  async function run(file, bucket, h, report) {
    var fp = fingerprint(file, bucket), st = store(), retries = 0, lastCause = '';
    var session = await admit(file, bucket, fp, h, report);
    session.bucket = bucket; h.sessionId = session.id;
    var key = 'svup:' + session.id, url = st.get(key), offset = 0, recreated = false;

    // Medir cada paso de red con la misma política de reintentos
    async function guarded(op, what) {
      for (var attempt = 0; ; attempt++) {
        if (h.signal.aborted) throw cancelled();
        await waitOnline(h);
        try { return await op(); }
        catch (e) {
          if (e && e.cancelled) throw e;
          var status = e && e.status, kind = status ? classify(status) : 'retry';   // sin status = error de red/tiempo agotado
          // v56: NotReadableError = Android invalidó el permiso del archivo (NO es la red): reintentar no sirve y el mensaje «conexión inestable» confundía
          if (!status && e && (e.name === 'NotReadableError' || /could not be read|NotReadable|acquired/i.test(String(e.message || '')))) { var nr = new Error('No se pudo leer el archivo del teléfono (Android perdió el permiso). Elígelo de nuevo desde Galería o Archivos'); nr.name = 'NotReadableError'; throw nr; }
          lastCause = String((e && e.message) || e || '').slice(0, 90);
          if (kind === 'toolarge') throw new Error('El archivo es demasiado grande para el servidor');
          if (kind === 'fatal') throw new Error('El servidor rechazó la subida (' + status + ')');
          if (kind === 'auth') { if (attempt >= 1) throw new Error('Tu sesión caducó. Vuelve a iniciar sesión'); await cfg.api.token(true); continue; }
          if (kind === 'gone') throw e;
          if (kind === 'offset') throw e;
          retries++;
          if (attempt >= CHUNK_RETRIES || retries > RETRY_BUDGET) throw new Error('La conexión es demasiado inestable para terminar la subida' + (lastCause ? ' (último error: ' + lastCause + ')' : ''));
          var wait = Math.max(retryAfterMs(e && e.resp), backoff(attempt));
          report({ state: 'retrying', attempt: attempt + 1, wait: Math.round(wait / 1000) });
          await sleep(wait, h);
        }
      }
    }

    async function ensureUrl() {
      if (url) {
        var o = await guarded(function () { return tusOffset(url, h); }, 'head');
        if (o >= 0) { offset = o; return; }
        st.del(key); url = null;                       // la subida caducó en el servidor: se empieza otra
      }
      url = await guarded(function () { return tusCreate(session, file, h); }, 'create');
      st.set(key, url); offset = 0;
    }
    await ensureUrl();

    while (offset < file.size) {
      if (h.signal.aborted) throw cancelled();
      var end = Math.min(offset + cfg.chunk, file.size), from = offset;
      try {
        offset = await guarded(async function () {
          var hd = await authHeaders(false);
          hd['Upload-Offset'] = String(from); hd['Content-Type'] = 'application/offset+octet-stream';
          var r = await request('PATCH', url, hd, file.slice(from, end), h);
          if (r.status !== 204 && r.status !== 200) { var e = new Error('patch ' + r.status); e.status = r.status; e.resp = r; throw e; }
          var got = Number(r.headers.get('upload-offset'));
          return isFinite(got) && got >= from ? got : end;
        }, 'chunk');
      } catch (e) {
        if (e && e.cancelled) throw e;
        if (e && e.status && classify(e.status) === 'offset') {                       // el servidor ya tiene otra cantidad de bytes: realinear
          var real = await guarded(function () { return tusOffset(url, h); }, 'head');
          if (real < 0) { st.del(key); url = null; await ensureUrl(); } else offset = real;
          if (++retries > RETRY_BUDGET) throw new Error('La conexión es demasiado inestable para terminar la subida' + (lastCause ? ' (último error: ' + lastCause + ')' : ''));
          continue;
        }
        if (e && e.status && classify(e.status) === 'gone' && !recreated) {          // subida caducada: recrear una sola vez
          recreated = true; st.del(key); url = null; await ensureUrl(); continue;
        }
        throw e;
      }
      report({ state: 'uploading', sent: offset, total: file.size, pct: Math.floor(offset * 100 / file.size) });
    }

    report({ state: 'finishing', sent: file.size, total: file.size, pct: 100 });
    var fin = null;
    for (var k = 0; k < 6; k++) {                       // Storage puede tardar un instante en publicar el objeto
      try { fin = await cfg.api.finish(session.id); break; }
      catch (e) { if (k === 5 || !/aún no terminó/i.test(String(e && e.message))) throw e; await sleep(1000 * (k + 1), h); }
    }
    st.del(key);
    return { id: session.id, bucket: bucket, path: (fin && fin.path) || session.path };
  }

  /* Una subida activa por pestaña: las demás esperan su turno en una cadena de promesas (si se cancelan en la cola, se saltan) */
  function release() { pending--; if (pending === 0) { var cbs = idleCbs.splice(0); cbs.forEach(function (c) { try { c(); } catch (e) { /* ok */ } }); } }
  function schedule(ctl, job) {
    pending++;
    var p = chain.then(function () { if (ctl.signal.aborted) throw cancelled(); return job(); });
    chain = p.then(function () {}, function () {});
    p.then(release, release);
    return p;
  }
  function friendlyError(e) {
    if (e && e.status && !e.cancelled) { var n = new Error('El servidor devolvió un error (' + e.status + ') al subir el archivo'); n.status = e.status; return n; }
    return e;
  }

  function start(file, bucket, onProgress) {
    var ctl = new AbortController(), h = { signal: ctl.signal, state: 'queued', pct: 0 }, listeners = onProgress ? [onProgress] : [];
    function report(p) { h.state = p.state; if (typeof p.pct === 'number') h.pct = p.pct; for (var i = 0; i < listeners.length; i++) { try { listeners[i](p); } catch (e) { /* UI */ } } if (ui) ui.update(h, p); }
    h.onProgress = function (cb) { listeners.push(cb); };
    h.cancel = function () { if (!ctl.signal.aborted) { ctl.abort(); if (h.sessionId && cfg.api && cfg.api.abort) { try { Promise.resolve(cfg.api.abort(h.sessionId)).catch(function () {}); } catch (e) { /* ya cancelada */ } } } };
    h.bucket = bucket;
    report({ state: 'queued' });
    h.promise = schedule(ctl, function () { return run(file, bucket, h, report); }).then(
      function (r) { h.state = 'done'; if (ui) ui.update(h, { state: 'done' }); return r; },
      function (e) { e = friendlyError(e); h.state = e && e.cancelled ? 'cancelled' : 'failed'; if (ui) ui.update(h, { state: h.state, error: e }); throw e; });
    h.promise.catch(function () { /* el error le llega a quien espere el resultado */ });
    return h;
  }

  return {
    BIG: BIG, CHUNK: CHUNK,
    configure: function (c) { for (var k in c) cfg[k] = c[k]; },
    start: function (file, bucket, onProgress) { if (!cfg.api) throw new Error('SvUpload sin configurar'); return start(file, bucket, onProgress); },
    /* Subida anticipada: empieza al ELEGIR el archivo (mientras la persona escribe el texto) y se adjunta al File */
    pre: function (file, bucket) { if (!file.__svUp || file.__svUp.state === 'failed' || file.__svUp.state === 'cancelled') file.__svUp = this.start(file, bucket); return file.__svUp; },
    busy: function () { return pending > 0; },
    onIdle: function (cb) { if (pending === 0) cb(); else idleCbs.push(cb); },
    _setUI: function (u) { ui = u; },
    _internals: { backoff: backoff, classify: classify, fingerprint: fingerprint }
  };
  }
  global.SvUpload = make();
  global.SvUpload._make = make;
  /* Indicador de progreso (solo en el navegador): texto con textContent, sin HTML de terceros */
  if (typeof document !== 'undefined') {
    var el = null, cur = null, hideT = null;
    var ensure = function () {
      if (el) return el;
      el = document.createElement('div'); el.id = 'svUpPill'; el.className = 'svup-pill'; el.hidden = true; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
      var t = document.createElement('span'); t.className = 'svup-txt'; var bar = document.createElement('div'); bar.className = 'svup-bar'; var i = document.createElement('i'); bar.appendChild(i);
      var x = document.createElement('button'); x.type = 'button'; x.className = 'svup-x'; x.setAttribute('aria-label', 'Cancelar subida'); x.textContent = '×';
      x.addEventListener('click', function () { if (cur) cur.cancel(); });
      el.appendChild(t); el.appendChild(bar); el.appendChild(x); document.body.appendChild(el); return el;
    };
    global.SvUpload._setUI({ update: function (h, p) {
      if (!document.body) return;
      var e = ensure(), t = e.querySelector('.svup-txt'), bar = e.querySelector('.svup-bar i'); cur = h; clearTimeout(hideT);
      var st = p.state;
      if (st === 'done' || st === 'cancelled') { e.hidden = true; return; }
      e.hidden = false;
      if (st === 'queued') { t.textContent = p.wait ? 'Hay mucha gente subiendo ahora. Tu subida empieza en unos ' + p.wait + ' s…' : 'Preparando la subida…'; bar.style.width = '0%'; }
      else if (st === 'uploading') { t.textContent = 'Subiendo… ' + p.pct + ' %'; bar.style.width = p.pct + '%'; }
      else if (st === 'retrying') { t.textContent = 'Reconectando… (intento ' + p.attempt + ')'; }
      else if (st === 'finishing') { t.textContent = 'Terminando…'; bar.style.width = '100%'; }
      else if (st === 'failed') { t.textContent = 'No se pudo subir: ' + (p.error && p.error.message ? p.error.message : 'error'); hideT = setTimeout(function () { e.hidden = true; }, 6000); }
    } });
  }   // instancias independientes (pruebas de carga: un «navegador» por instancia)
})(typeof window !== 'undefined' ? window : globalThis);
