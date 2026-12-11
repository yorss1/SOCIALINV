/* =====================================================
   seg-player.js — Reproductor de reels por SEGMENTOS (v51). Código propio, sin librerías. Pareja de mp4-seg.js.
   Recibe el índice `seg` guardado en el JSON `media` de la publicación y un <video>. Con MediaSource:
     · pide cada segmento (~4 s) con una petición Range a su parte (archivo de Storage ≤ 44 MB), así solo se descarga LO QUE SE VE
       (ahorra el cupo de descarga del plan gratis) y empieza a reproducirse con el primer segmento;
     · mantiene ~24 s por delante y ~15 s por detrás (la memoria no crece), reintenta con espera y retoma si vuelve la red;
     · al buscar (saltar, deslizar con el dedo) descarga el segmento del destino primero y cancela lo que ya no sirve;
     · en bucle, pide el segmento 0 antes del final para que el salto no se note.
   Seguridad: el índice viene de la base de datos (lo escribió quien publicó). Antes de usarlo se valida su forma y que TODAS las URLs de
   las partes estén en el mismo origen y la misma carpeta que la URL principal de esa publicación (nadie puede apuntar a otro servidor).
   Sin MediaSource (p. ej. iPhone antiguo): se usa la parte 0 como vídeo normal (reproduce el primer tramo, ~2 min). Con ManagedMediaSource
   (Safari 17.1+) se usa srcObject — NO se ha podido probar en un iPhone real.
   El fondo desenfocado de un reel por segmentos es un <canvas> pequeño que copia el fotograma (no se descarga el vídeo dos veces).
   ===================================================== */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api; else root.SvSegPlayer = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';
  const AHEAD = 24, BEHIND = 15, LOOP_PRELOAD = 8;
  const int = (x) => Number.isInteger(x) && x >= 0;

  function validate(seg, baseUrl) {
    try {
      if (!seg || seg.v !== 1 || typeof seg.m !== 'string' || !/^video\/mp4; codecs="[A-Za-z0-9.,]+"$/.test(seg.m)) return false;
      if (!(seg.d > 0 && seg.d <= 3700) || !Array.isArray(seg.p) || !seg.p.length || seg.p.length > 64) return false;
      if (!Array.isArray(seg.i) || seg.i.length !== 3 || !seg.i.every(int) || seg.i[0] >= seg.p.length || seg.i[2] > 8 * 1048576) return false;
      if (!Array.isArray(seg.s) || !seg.s.length || seg.s.length > 3000) return false;
      let last = -1;
      for (const x of seg.s) { if (!Array.isArray(x) || x.length !== 4 || !x.every(int) || x[1] >= seg.p.length || x[3] < 16 || x[3] > 80 * 1048576 || x[0] < last) return false; last = x[0]; }
      if (baseUrl) {
        const b = new URL(baseUrl), dir = b.pathname.slice(0, b.pathname.lastIndexOf('/') + 1);
        for (const u of seg.p) { const x = new URL(u); if (x.origin !== b.origin || !x.pathname.startsWith(dir) || /\.\./.test(x.pathname) || x.search) return false; }
      }
      return true;
    } catch (e) { return false; }
  }
  const supported = () => !!(root.ManagedMediaSource || root.MediaSource);

  function attach(video, seg, opts) {
    opts = opts || {};
    const h = { detach() {}, fallback: false, ok: false };
    if (!validate(seg, opts.base)) { if (opts.onError) opts.onError(new Error('Índice de vídeo no válido')); return h; }
    const MS = root.ManagedMediaSource || root.MediaSource;
    if (!MS || !MS.isTypeSupported || !MS.isTypeSupported(seg.m)) {   // respaldo: la parte 0 es un MP4 fragmentado válido
      video.src = seg.p[0]; h.fallback = true; h.ok = true; h.detach = () => { video.removeAttribute('src'); video.load(); }; return h;
    }
    const S = seg.s, N = S.length, t0 = (i) => S[i][0] / 1000, t1 = (i) => (i + 1 < N ? S[i + 1][0] / 1000 : seg.d);
    const appended = new Array(N).fill(false);
    const ms = new MS(); let sb = null, dead = false, running = false, timer = 0, objUrl = '', cur = null, started = false, ended = false;
    const segAt = (t) => { let lo = 0, hi = N - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (t0(m) <= t + 1e-6) lo = m; else hi = m - 1; } return lo; };
    const covers = (a, b) => { if (!sb) return false; const r = sb.buffered; for (let k = 0; k < r.length; k++) if (r.start(k) <= a + 0.02 && r.end(k) >= b - 0.02) return true; return false; };
    const loaded = (i) => { if (!appended[i]) return false; if (covers(t0(i) + 0.15, Math.max(t0(i) + 0.3, t1(i) - 0.3))) return true; appended[i] = false; return false; };
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const err = (e) => { if (!dead && opts.onError) opts.onError(e); };

    async function getRange(part, off, len, ac) {
      let lastErr;
      for (let n = 0; n < 4; n++) {
        if (dead || ac.signal.aborted) throw Object.assign(new Error('cancelado'), { name: 'AbortError' });
        try {
          if (typeof navigator !== 'undefined' && navigator.onLine === false) await new Promise((r) => { const f = () => { root.removeEventListener('online', f); r(); }; root.addEventListener('online', f); setTimeout(f, 8000); });
          const r = await fetch(seg.p[part], { headers: { Range: 'bytes=' + off + '-' + (off + len - 1) }, signal: ac.signal });
          if (r.status !== 206 && r.status !== 200) throw new Error('HTTP ' + r.status);
          let b = new Uint8Array(await r.arrayBuffer());
          if (r.status === 200 && b.length > len) b = b.subarray(off, off + len);   // el servidor ignoró Range: se recorta (más descarga, pero funciona)
          if (b.length !== len) throw new Error('trozo incompleto');
          return b;
        } catch (e) { if (e && e.name === 'AbortError') throw e; lastErr = e; await sleep(350 * Math.pow(2, n) + Math.random() * 200); }
      }
      throw lastErr;
    }
    const whenIdle = () => new Promise((res, rej) => {
      if (!sb.updating) return res();
      const ok = () => { sb.removeEventListener('updateend', ok); sb.removeEventListener('error', bad); res(); }, bad = () => { sb.removeEventListener('updateend', ok); sb.removeEventListener('error', bad); rej(new Error('SourceBuffer')); };
      sb.addEventListener('updateend', ok); sb.addEventListener('error', bad);
    });
    async function append(buf) {
      await whenIdle();
      for (let k = 0; k < 2; k++) {
        try { sb.appendBuffer(buf); await whenIdle(); return; }
        catch (e) { if (e && e.name === 'QuotaExceededError' && k === 0) { await evict(true); continue; } throw e; }
      }
    }
    async function evict(hard) {
      if (!sb || dead) return;
      const c = video.currentTime, cut = c - (hard ? 3 : BEHIND), from = video.loop && !hard ? t1(0) : 0;   // en bucle se conserva el primer segmento (ya precargado)
      let any = false; for (let k = 0; k < sb.buffered.length; k++) if (sb.buffered.end(k) > from + 0.5 && sb.buffered.start(k) < cut - 0.5) any = true;
      if (cut > from + 1 && any) {
        await whenIdle(); try { sb.remove(from, cut); await whenIdle(); } catch (e) { /* se reintenta luego */ }
        for (let i = 0; i < N; i++) if (t0(i) >= from - 0.01 && t1(i) <= cut) appended[i] = false;
      }
    }
    function schedule(ms) { if (dead) return; clearTimeout(timer); timer = setTimeout(pump, ms == null ? 40 : ms); }
    async function pump() {
      if (running || dead || !sb || ms.readyState === 'closed') return;
      running = true;
      try {
        for (let guard = 0; guard < 400 && !dead; guard++) {
          const c = video.currentTime; let want = -1; const i0 = segAt(c);
          for (let i = i0; i < N && t0(i) < c + AHEAD; i++) if (!loaded(i)) { want = i; break; }
          if (want < 0 && video.loop && seg.d - c < LOOP_PRELOAD && !loaded(0)) want = 0;
          if (want < 0) break;
          const ac = new AbortController(); cur = { i: want, ac };
          let b; try { b = await getRange(S[want][1], S[want][2], S[want][3], ac); } catch (e) { if (e && e.name === 'AbortError') { cur = null; continue; } throw e; }
          cur = null; if (dead) return;
          if (ms.readyState === 'ended') { /* añadir tras el final reabre el MediaSource */ }
          await append(b); appended[want] = true; ended = false;
          if (!started && video.buffered.length) { started = true; if (video.currentTime < video.buffered.start(0)) video.currentTime = video.buffered.start(0) + 0.001; }
          await evict(false);
        }
        // con el último segmento ya añadido se avisa del final (así el navegador dispara «ended» y el bucle da la vuelta), aunque lo de atrás ya se haya soltado
        if (!dead && appended[N - 1] && ms.readyState === 'open' && !sb.updating && !ended) { ended = true; try { ms.endOfStream(); } catch (e) { /* nada */ } }
      } catch (e) { err(e); }
      finally { running = false; }
    }
    function open() {
      if (dead) return;
      try {
        sb = ms.addSourceBuffer(seg.m); sb.mode = 'segments'; ms.duration = seg.d;
        getRange(seg.i[0], seg.i[1], seg.i[2], new AbortController()).then(async (init) => { if (dead) return; await append(init); h.ok = true; schedule(0); }).catch(err);
      } catch (e) { err(e); }
    }
    ms.addEventListener('sourceopen', open, { once: true });
    const ev = { seeking: () => { if (cur && (t0(cur.i) > video.currentTime + AHEAD || t1(cur.i) < video.currentTime - 2)) cur.ac.abort(); schedule(0); }, timeupdate: () => schedule(250), waiting: () => schedule(0), play: () => schedule(0), progress: () => schedule(400) };
    for (const k in ev) video.addEventListener(k, ev[k]);
    if (root.ManagedMediaSource && MS === root.ManagedMediaSource) { video.disableRemotePlayback = true; video.srcObject = ms; }
    else { objUrl = URL.createObjectURL(ms); video.src = objUrl; }

    /* Fondo desenfocado: copia del fotograma en un <canvas> pequeño */
    let mirrorStop = () => {};
    if (opts.bg && opts.bg.getContext) {
      const cv = opts.bg, cx = cv.getContext('2d'); let last = 0;
      const draw = () => { const vw = video.videoWidth, vh = video.videoHeight; if (!vw || dead) return; const s = Math.max(cv.width / vw, cv.height / vh), w = vw * s, hh = vh * s; try { cx.drawImage(video, (cv.width - w) / 2, (cv.height - hh) / 2, w, hh); } catch (e) { /* aún sin fotograma */ } };
      const loop = (now) => { if (dead) return; if (now - last > 90) { last = now; draw(); } video.requestVideoFrameCallback(loop); };
      if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(loop);
      else { const f = () => draw(); video.addEventListener('timeupdate', f); video.addEventListener('seeked', f); mirrorStop = () => { video.removeEventListener('timeupdate', f); video.removeEventListener('seeked', f); }; }
      video.addEventListener('loadeddata', draw); video.addEventListener('seeked', draw);
    }
    h.detach = () => {
      dead = true; clearTimeout(timer); if (cur) cur.ac.abort(); mirrorStop();
      for (const k in ev) video.removeEventListener(k, ev[k]);
      try { if (ms.readyState === 'open') ms.endOfStream(); } catch (e) { /* nada */ }
      if (objUrl) URL.revokeObjectURL(objUrl); if (video.srcObject) video.srcObject = null; video.removeAttribute('src'); try { video.load(); } catch (e) { /* nada */ }
    };
    h.pump = () => schedule(0);
    return h;
  }
  return { attach, validate, supported };
});
