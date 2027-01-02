/* SOCIALINV · Música (núcleo) — v85
   NO es un reproductor ni una app de streaming: es el sistema que permite BUSCAR una canción en varias fuentes, ESCUCHAR una
   previsualización, ELEGIR un fragmento corto y ADJUNTARLO a Notas, Historias y publicaciones.
   Código propio. La idea de «proveedores intercambiables» se inspira en Mochy Music, pero aquí no se copia ni se adapta ninguna de sus
   fuentes que dependan de cuentas ajenas, DRM o endpoints no documentados (ver docs/GUIA_MUSICA_PROVEEDORES.md).

   Piezas de este archivo:
     1) Esquema normalizado de pista (Track) y de fragmento (Clip, lo único que se guarda en la base de datos).
     2) Registro de proveedores con política SOCIAL explícita: 'yes' | 'conditional' | 'no' (+ motivo).
     3) Control de disponibilidad: tiempo máximo, freno por ráfagas (rate limit), disyuntor (circuit breaker) y estado visible.
     4) Búsqueda en paralelo + normalización + eliminación de duplicados + orden por preferencia.
     5) Reglas de fragmento por contexto (historia ≤ 15 s, nota/publicación ≤ 30 s) y alternativa automática si una fuente falla.
   Sin dependencias. Funciona en navegador y en Node (para las pruebas: scripts/test_musica.js). */
(function (root) {
  'use strict';

  /* ---------- utilidades ---------- */
  var now = function () { return Date.now(); };
  var str = function (v, max) { return v == null ? '' : String(v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max || 200); };
  var num = function (v) { var n = Number(v); return isFinite(n) ? n : NaN; };
  var clamp = function (n, a, b) { return Math.min(b, Math.max(a, n)); };
  var round1 = function (n) { return Math.round(n * 10) / 10; };
  /* Clave de comparación entre fuentes: sin tildes, sin «(feat. …)», sin «- Remastered», sin signos */
  function norm(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/\s*[\(\[][^\)\]]*(feat|ft\.|with|remaster|version|versi[oó]n|live|en vivo|radio edit|mono|stereo)[^\)\]]*[\)\]]/g, '')
      .replace(/\s+-\s+(remaster(ed)?( \d{4})?|\d{4} remaster(ed)?|single version|radio edit|mono|stereo).*$/g, '')
      .replace(/[^a-z0-9\u0400-\u04ff\u3040-\u30ff\u4e00-\u9fff ]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  var httpsOnly = function (u) { u = str(u, 500); return /^https:\/\/[a-z0-9.-]+(:\d+)?\//i.test(u) ? u : ''; };

  /* ---------- 1) Contextos y límites de fragmento ---------- */
  /* maxSec = duración máxima del fragmento; minSec = mínima. Una historia dura 15 s en pantalla; notas y publicaciones admiten más. */
  var CTX = {
    story: { maxSec: 15, minSec: 3, defSec: 10 },
    note:  { maxSec: 30, minSec: 3, defSec: 30 },
    post:  { maxSec: 30, minSec: 3, defSec: 20 },
    reel:  { maxSec: 30, minSec: 3, defSec: 15 },
    picker:{ maxSec: 30, minSec: 3, defSec: 15 }
  };
  var ctxOf = function (c) { return CTX[c] || CTX.picker; };

  /* Normaliza una pista que viene de un proveedor. Devuelve null si le falta lo imprescindible. */
  function makeTrack(p, raw) {
    var t = {
      provider: p.id, pid: str(raw.pid, 80), title: str(raw.title, 100), artist: str(raw.artist, 100), album: str(raw.album, 100),
      art: httpsOnly(raw.art), durSec: num(raw.durSec), isrc: str(raw.isrc, 20).toUpperCase(),
      audio: httpsOnly(raw.audio), audioKind: raw.audioKind === 'full' ? 'full' : 'preview',   // 'preview' = ventana fija (p. ej. 30 s) · 'full' = pista completa
      link: httpsOnly(raw.link), license: raw.license ? { code: str(raw.license.code, 24), url: httpsOnly(raw.license.url) } : null,
      explicit: !!raw.explicit, social: raw.social || p.social.clips, alts: []
    };
    if (!t.pid || !t.title || !t.artist) return null;
    if (!t.audio && !p.resolvesAudio) return null;                    // sin audio y sin forma de pedirlo después: no sirve para fragmentos
    if (!isFinite(t.durSec) || t.durSec <= 0) t.durSec = t.audioKind === 'preview' ? 30 : NaN;
    t.key = t.isrc || (norm(t.title) + '|' + norm(t.artist));
    return t;
  }

  /* Ventana de audio disponible de una pista: dónde se puede empezar y cuánto dura lo que hay. */
  function windowOf(track) { return { total: isFinite(track.durSec) ? track.durSec : (track.audioKind === 'preview' ? 30 : 180) }; }

  /* Ajusta (inicio, duración) a las reglas del contexto y a lo que dura la fuente. */
  function clampClip(track, start, dur, ctx) {
    var c = ctxOf(ctx), total = windowOf(track).total;
    var d = clamp(isFinite(num(dur)) ? num(dur) : c.defSec, c.minSec, Math.min(c.maxSec, total));
    var s = clamp(isFinite(num(start)) ? num(start) : 0, 0, Math.max(0, total - d));
    return { s: round1(s), d: round1(d) };
  }

  /* Fragmento = lo ÚNICO que se guarda. Cortito, solo texto y números, y sin letra de la canción. */
  function makeClip(track, start, dur, ctx, off) {
    var w = clampClip(track, start, dur, ctx);
    var c = { v: 1, p: track.provider, i: track.pid, t: track.title, a: track.artist, s: w.s, d: w.d };
    var noUrls = registry[track.provider] && registry[track.provider].noUrls;   // p. ej. Audius: sus URL cambian de nodo y pasan por nuestro Worker → solo se guarda el id
    if (track.art && !noUrls) c.c = track.art;
    if (track.audio && !noUrls) c.u = track.audio;
    if (track.link) c.l = track.link;
    if (track.license && track.license.code) c.k = track.license.code;
    if (track.audioKind === 'preview') c.pv = 1;
    if (isFinite(num(off)) && Math.abs(num(off)) <= 9999) c.o = round1(num(off));   // desfase de la letra (s): tiempo de letra = tiempo de audio + o
    return c;
  }

  /* Comprobación en el cliente (la definitiva la hace la base de datos con music_clip_ok). */
  function clipOk(c) {
    if (!c || typeof c !== 'object' || c.v !== 1) return false;
    var p = registry[c.p]; if (!p) return false;
    if (!str(c.t) || !str(c.a) || !/^[A-Za-z0-9_.:-]{1,80}$/.test(c.i || '')) return false;
    if (!(c.s >= 0 && c.s <= 3600) || !(c.d >= 1 && c.d <= 30)) return false;
    if (c.o !== undefined && !(typeof c.o === 'number' && Math.abs(c.o) <= 9999)) return false;
    var hostOk = function (u, re) { return !u || re.test(u); };
    if (!hostOk(c.u, p.hosts.audio) || !hostOk(c.c, p.hosts.art) || !hostOk(c.l, p.hosts.link)) return false;
    if (!c.u && !p.resolvesAudio) return false;
    if (p.noUrls && (c.u || c.c)) return false;
    return JSON.stringify(c).length <= 1200;
  }

  /* ---------- 2) Registro de proveedores ---------- */
  var registry = {}, order = [];
  /* Un proveedor es un objeto con esta forma (ver musica-proveedores.js):
       { id, name, rank, social:{ clips:'yes'|'conditional'|'no', reason }, hosts:{audio,art,link}, resolvesAudio?,
         enabled(cfg) → bool, configured(cfg) → bool, search(q, opts) → Promise<rawTrack[]>, resolve?(clip, opts) → Promise<{url}> } */
  function register(p) {
    if (!p || !/^[a-z0-9]{2,12}$/.test(p.id || '')) throw new Error('proveedor sin id válido');
    if (!p.social || ['yes', 'conditional', 'no'].indexOf(p.social.clips) < 0) throw new Error(p.id + ': falta la política social');
    registry[p.id] = p; if (order.indexOf(p.id) < 0) order.push(p.id);
    order.sort(function (a, b) { return registry[a].rank - registry[b].rank; });
    health[p.id] = health[p.id] || newHealth();
    return p;
  }

  /* ---------- 3) Disponibilidad ---------- */
  var OPEN_MS = 60000, FAILS_TO_OPEN = 3, TIMEOUT_MS = 6000, WINDOW_MS = 60000;
  var health = {};
  function newHealth() { return { fails: 0, openUntil: 0, lastOk: 0, lastErr: '', calls: [] }; }

  /* Estado visible de un proveedor: ok · degradado · caido · sin_configurar · desactivado · no_social */
  function status(id, cfg) {
    var p = registry[id]; if (!p) return { id: id, state: 'desactivado', why: 'desconocido' };
    if (p.social.clips === 'no') return { id: id, state: 'no_social', why: p.social.reason || 'La fuente no permite fragmentos en contenido social' };
    if (!p.enabled(cfg || {})) return { id: id, state: 'desactivado', why: 'Desactivado en la configuración' };
    if (!p.configured(cfg || {})) return { id: id, state: 'sin_configurar', why: 'Falta configurarlo (ver docs/GUIA_MUSICA_PROVEEDORES.md)' };
    var h = health[id];
    if (h.openUntil > now()) return { id: id, state: 'caido', why: h.lastErr || 'No responde', retryInMs: h.openUntil - now() };
    if (h.fails > 0) return { id: id, state: 'degradado', why: h.lastErr || 'Respuestas lentas o con error' };
    return { id: id, state: 'ok', why: '' };
  }
  var usable = function (st) { return st.state === 'ok' || st.state === 'degradado'; };

  /* Freno por ráfagas: como mucho `p.limitPerMin` llamadas por minuto y por proveedor (se cuenta en el dispositivo de cada persona). */
  function admit(p) {
    var h = health[p.id], t = now(); h.calls = h.calls.filter(function (x) { return t - x < WINDOW_MS; });
    if (h.calls.length >= (p.limitPerMin || 30)) return false;
    h.calls.push(t); return true;
  }
  function markOk(id) { var h = health[id]; h.fails = 0; h.openUntil = 0; h.lastOk = now(); h.lastErr = ''; }
  function markFail(id, why) { var h = health[id]; h.fails++; h.lastErr = str(why, 120); if (h.fails >= FAILS_TO_OPEN) h.openUntil = now() + OPEN_MS; }

  /* Llama a un proveedor con tiempo máximo y cancelación. Nunca lanza: devuelve {ok, data|err}. */
  function guarded(p, fn, outer) {
    return new Promise(function (resolve) {
      if (outer && outer.aborted) return resolve({ ok: false, err: 'abort', aborted: true });
      if (!admit(p)) return resolve({ ok: false, err: 'demasiadas consultas, espera un momento', throttled: true });
      var ctl = typeof AbortController === 'function' ? new AbortController() : null, done = false, tm;
      var finish = function (r) { if (done) return; done = true; clearTimeout(tm); if (outer && outer.removeEventListener) outer.removeEventListener('abort', onAbort); resolve(r); };
      var onAbort = function () { if (ctl) ctl.abort(); finish({ ok: false, err: 'abort', aborted: true }); };
      if (outer && outer.addEventListener) outer.addEventListener('abort', onAbort);
      tm = setTimeout(function () { if (ctl) ctl.abort(); markFail(p.id, 'tiempo agotado'); finish({ ok: false, err: 'tiempo agotado' }); }, p.timeoutMs || TIMEOUT_MS);
      Promise.resolve().then(function () { return fn(ctl ? ctl.signal : undefined); }).then(
        function (data) { markOk(p.id); finish({ ok: true, data: data }); },
        function (e) { if (done) return; var m = e && e.message ? e.message : 'error'; if (!(e && e.name === 'AbortError')) markFail(p.id, m); finish({ ok: false, err: m }); });
    });
  }

  /* ---------- 4) Búsqueda ---------- */
  var cache = new Map(), CACHE_MS = 5 * 60000, CACHE_MAX = 60;
  function cacheGet(k) { var e = cache.get(k); if (!e) return null; if (now() - e.t > CACHE_MS) { cache.delete(k); return null; } cache.delete(k); cache.set(k, e); return e.v; }
  function cacheSet(k, v) { cache.set(k, { t: now(), v: v }); while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value); }

  /* search(q, { cfg, only:['itunes',…], signal, onPartial(results,statusById) })
     → { results: Track[], status: {id: estado}, errors: {id: motivo} }  Solo consulta proveedores utilizables y aptos para lo social. */
  function search(q, o) {
    o = o || {}; q = str(q, 100);
    var cfg = o.cfg || {}, ids = (o.only && o.only.length ? o.only : order).filter(function (id) { return registry[id]; });
    var st = {}, errs = {}, per = {};
    ids.forEach(function (id) { st[id] = status(id, cfg); });
    if (q.length < 2) return Promise.resolve({ results: [], status: st, errors: errs });
    var run = ids.filter(function (id) { return usable(st[id]); });
    var emit = function () { var r = merge(per, ids); if (o.onPartial) try { o.onPartial(r, st); } catch (e) {} return r; };
    return Promise.all(run.map(function (id) {
      var p = registry[id], key = id + '|' + q.toLowerCase(), hit = cacheGet(key);
      if (hit) { per[id] = hit; emit(); return null; }
      return guarded(p, function (sig) { return p.search(q, { cfg: cfg, signal: sig }); }, o.signal).then(function (r) {
        if (r.ok) { var tracks = (r.data || []).map(function (x) { return makeTrack(p, x); }).filter(Boolean).slice(0, 20); per[id] = tracks; cacheSet(key, tracks); }
        else if (!r.aborted) errs[id] = r.err;
        st[id] = status(id, cfg); emit();
      });
    })).then(function () { return { results: merge(per, ids), status: st, errors: errs }; });
  }

  /* Une los resultados de todas las fuentes: la misma canción (mismo ISRC o mismo título+artista) aparece UNA vez,
     con la mejor fuente primero y las demás en `alts` (sirven de alternativa si la primera deja de funcionar). */
  function merge(per, ids) {
    var by = new Map(), out = [];
    ids.forEach(function (id) { (per[id] || []).forEach(function (t) { t.alts = []; }); });   // merge se repite con cada respuesta parcial: no acumular alternativas
    ids.forEach(function (id) {
      (per[id] || []).forEach(function (t) {
        var k = t.key, alt = by.get(k) || by.get(norm(t.title) + '|' + norm(t.artist));
        if (!alt) { by.set(k, t); by.set(norm(t.title) + '|' + norm(t.artist), t); out.push(t); }
        else if (alt !== t) alt.alts.push({ provider: t.provider, pid: t.pid });
      });
    });
    return out;
  }

  /* ---------- 5) Reproducir un fragmento guardado: URL fresca o alternativa ---------- */
  /* resolveClip(clip, {cfg}) → { clip, url, replaced } · Si la URL guardada caducó pide una nueva al proveedor (resolve);
     si ese proveedor está caído o ya no tiene la pista, busca la MISMA canción en otra fuente compatible y devuelve un fragmento nuevo
     (con `approx:true`: otra grabación puede tener otro desfase, así que el inicio vuelve a 0 si la fuente es una previsualización). */
  function resolveClip(clip, o) {
    o = o || {}; var cfg = o.cfg || {}, p = registry[clip && clip.p];
    var viaOther = function () {
      return search(clip.t + ' ' + clip.a, { cfg: cfg, signal: o.signal }).then(function (r) {
        var want = norm(clip.t) + '|' + norm(clip.a), t = r.results.filter(function (x) { return x.provider !== clip.p && x.social !== 'no' && (x.key === want || norm(x.title) + '|' + norm(x.artist) === want); })[0];
        if (!t) return { clip: clip, url: '', replaced: false, reason: 'No hay otra fuente compatible con esta canción' };
        var c = makeClip(t, t.audioKind === 'preview' ? 0 : clip.s, clip.d, o.ctx || 'picker'); c.approx = 1;
        return { clip: c, url: t.audio || '', replaced: true, reason: 'Se usó ' + registry[t.provider].name };
      });
    };
    if (!p || p.social.clips === 'no') return viaOther();
    var st = status(clip.p, cfg);
    if (!usable(st) && !clip.u) return viaOther();
    if (clip.u && !o.refresh) return Promise.resolve({ clip: clip, url: clip.u, replaced: false });
    if (!p.resolve) return clip.u ? Promise.resolve({ clip: clip, url: clip.u, replaced: false }) : viaOther();
    return guarded(p, function (sig) { return p.resolve(clip, { cfg: cfg, signal: sig }); }, o.signal).then(function (r) {
      if (r.ok && r.data && httpsOnly(r.data.url)) { var c = Object.assign({}, clip); if (r.data.store !== false && r.data.url) c.u = r.data.url; return { clip: c, url: r.data.url, replaced: false }; }
      return r.aborted ? { clip: clip, url: '', replaced: false, reason: 'cancelado' } : viaOther();
    });
  }

  /* Carátula de un fragmento: la guardada, o la que sabe construir el proveedor a partir del id (Audius) */
  function artOf(clip, cfg) { var p = registry[clip && clip.p]; return clip && clip.c ? clip.c : (p && p.artUrl ? p.artUrl(clip, cfg || {}) : ''); }

  var api = {
    artOf: artOf,
    CTX: CTX, norm: norm, register: register, providers: function () { return order.map(function (id) { return registry[id]; }); }, get: function (id) { return registry[id]; },
    status: status, usable: usable, search: search, makeClip: makeClip, clampClip: clampClip, clipOk: clipOk, resolveClip: resolveClip, windowOf: windowOf,
    _test: { health: health, cache: cache, makeTrack: makeTrack, merge: merge, reset: function () { cache.clear(); Object.keys(health).forEach(function (k) { health[k] = newHealth(); }); } }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SvMusic = api;
})(typeof window !== 'undefined' ? window : globalThis);
