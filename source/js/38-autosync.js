/* =====================================================
   38 — Sincronización AUTOMÁTICA de la letra con el preview (v73)
   Problema: el preview de iTunes son ~30 s y la API no dice de qué punto de la canción salen. LRCLIB da la letra con tiempos de la CANCIÓN
   COMPLETA. Hay que averiguar `off` = segundo de la canción en el que empieza el preview.
   Se combinan CUATRO capas, de la más barata a la más potente; cada una puede fallar sin romper las demás:
     0) CACHÉ COLECTIVA: si otra persona ya sincronizó esa canción, su desfase se usa solo como PISTA y se VERIFICA contra el audio
        (así un dato erróneo o malicioso no puede colarse).
     1) ALINEADOR ACÚSTICO (en el dispositivo): aísla la voz con el truco estéreo centro/lados (|M|−|S|: la voz suele ir al centro y los
        instrumentos abiertos a los lados), mide inicios de frase y actividad vocal, y prueba cada desfase posible.
     2) RECONOCIMIENTO DE VOZ (Whisper gratuito en Cloudflare Workers AI, ver backend/cloudflare/sync-tools.js): se transcribe el preview y
        las palabras reconocidas VOTAN por el desfase que las coloca sobre la letra (aguanta errores, palabras perdidas y estribillos repetidos);
        después se afina con el alineador acústico.
     3) Si nada es fiable, devuelve ok:false y la app ofrece ajustarlo a mano. Cada ajuste manual se guarda como dato de calidad.
   v84: límites de tamaño/duración del audio, tiempos máximos y cancelación (`o.signal`), memoria liberada al terminar, un solo análisis por canción en la sesión
   (resultados correctos y peticiones simultáneas se reutilizan) y registro del método que produjo cada desfase (`svAutoSync.log`). Los umbrales NO se tocaron.
   ===================================================== */
(function () {
  'use strict';
  const SR = 16000, HOP = 320, WIN = 512, STEP = 0.05, LO = 10, HI = 109;   // 20 ms por trama; bins 10..109 de 31,25 Hz ≈ 312–3400 Hz
  const cfg = () => window.SOCIALINV_CONFIG || {};
  const tools = () => String(cfg().syncTools || '').replace(/\/+$/, '');
  const MAX_BYTES = 6e6, MAX_SEC = 60, T_AUDIO = 20000, T_ASR = 30000;      // un preview de Apple pesa ~0,5–1 MB y dura ~30 s; lo demás se rechaza o se recorta
  const abortErr = () => { const e = new Error('abort'); e.code = 'abort'; return e; };
  /* AbortController con límite de tiempo, enlazado a la señal externa (cambio de nota / cierre del visor) */
  function timed(ms, outer) {
    const ac = new AbortController(), id = setTimeout(() => ac.abort(), ms);
    if (outer) { if (outer.aborted) ac.abort(); else outer.addEventListener('abort', () => ac.abort(), { once: true }); }
    return { signal: ac.signal, done: () => clearTimeout(id) };
  }

  /* ---------- Audio ---------- */
  async function fetchAudio(url, sig) {
    const tries = [url], t = tools(), p = cfg().audioProxy; let big = false;
    if (t) tries.push(t + '/audio?u=' + encodeURIComponent(url)); else if (p) tries.push(p + (p.includes('?') ? '&' : '?') + 'u=' + encodeURIComponent(url));
    for (const u of tries) {
      if (sig && sig.aborted) throw abortErr();
      const tm = timed(T_AUDIO, sig);
      try {
        const r = await fetch(u, { mode: 'cors', signal: tm.signal });
        if (r.ok) {
          if ((+r.headers.get('content-length') || 0) > MAX_BYTES) { big = true; continue; }
          const buf = await r.arrayBuffer(); if (buf.byteLength > MAX_BYTES) { big = true; continue; } return buf;
        }
      } catch (e) { if (sig && sig.aborted) throw abortErr(); /* siguiente vía */ } finally { tm.done(); }
    }
    const err = new Error(big ? 'size' : 'cors'); err.code = big ? 'size' : 'cors'; throw err;
  }
  async function decodeStereo(buf) {
    const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext, ctx = new Ctx(2, SR * 45, SR);
    const ab = await new Promise((res, rej) => { const p = ctx.decodeAudioData(buf, res, rej); if (p && p.then) p.then(res, rej); });
    const n = Math.min(ab.length, SR * MAX_SEC), L = ab.getChannelData(0), R = ab.numberOfChannels > 1 ? ab.getChannelData(1) : L;   // máx. 60 s: los previews más largos se recortan
    return { L: Float32Array.from(L.subarray(0, n)), R: R === L ? null : Float32Array.from(R.subarray(0, n)) };
  }

  /* FFT radix-2 en sitio */
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
      for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2, xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } }
    }
  }
  /* Rasgos por trama en la banda de la voz. Con estéreo se estima la voz como max(0, |Mid| − |Side|) por bin (aislamiento de centro). */
  function features(L, R) {
    const frames = Math.max(0, Math.floor((L.length - WIN) / HOP)), flux = new Float32Array(frames), en = new Float32Array(frames);
    const win = new Float32Array(WIN); for (let i = 0; i < WIN; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (WIN - 1));
    const lr = new Float32Array(WIN), li = new Float32Array(WIN), rr = new Float32Array(WIN), ri = new Float32Array(WIN), prev = new Float32Array(HI - LO + 1);
    for (let f = 0; f < frames; f++) {
      for (let i = 0; i < WIN; i++) { lr[i] = L[f * HOP + i] * win[i]; li[i] = 0; }
      fft(lr, li); if (R) { for (let i = 0; i < WIN; i++) { rr[i] = R[f * HOP + i] * win[i]; ri[i] = 0; } fft(rr, ri); }
      let e = 0, fl = 0;
      for (let b = LO; b <= HI; b++) {
        let v; if (R) { const m = Math.hypot((lr[b] + rr[b]) / 2, (li[b] + ri[b]) / 2), s = Math.hypot((lr[b] - rr[b]) / 2, (li[b] - ri[b]) / 2); v = Math.max(0, m - s); } else v = Math.hypot(lr[b], li[b]);
        const m2 = Math.log1p(40 * v), d = m2 - prev[b - LO]; prev[b - LO] = m2; e += m2; if (d > 0) fl += d;
      }
      flux[f] = fl; en[f] = e / (HI - LO + 1);
    }
    return { flux, en, frames };
  }
  const mean = (a) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return a.length ? s / a.length : 0; };
  const std = (a, m) => { let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - m) * (a[i] - m); return Math.sqrt(s / Math.max(1, a.length)) || 1; };

  /* ---------- Capa 1 · alineador acústico ---------- */
  function scan(L, R, lines) {
    const { flux, en, frames } = features(L, R), dur = frames * HOP / SR;
    if (frames < 100 || lines.length < 4) return null;
    const on = new Float32Array(frames), W = 25;                                   // inicios: flujo menos su media local (≈1 s), dilatado ±60 ms
    for (let f = 0; f < frames; f++) { let s = 0, c = 0; for (let k = Math.max(0, f - W); k <= Math.min(frames - 1, f + W); k++) { s += flux[k]; c++; } on[f] = Math.max(0, flux[f] - s / c); }
    const sd = std(on, mean(on)), od = new Float32Array(frames);
    for (let f = 0; f < frames; f++) { let m = 0; for (let k = Math.max(0, f - 3); k <= Math.min(frames - 1, f + 3); k++) if (on[k] > m) m = on[k]; od[f] = m / sd; }
    const em = mean(en), es = std(en, em), nG = Math.floor(dur / STEP), e50 = new Float32Array(nG);
    for (let j = 0; j < nG; j++) { const f = Math.min(frames - 1, Math.round(j * STEP / 0.02)); e50[j] = (en[f] - em) / es; }
    const tEnd = lines[lines.length - 1].t + 6, nA = Math.ceil(tEnd / STEP), act = new Int8Array(nA + 2), wts = [];   // +1 cantando, −1 silencio claro (≥ 1 s)
    for (let k = 0; k < lines.length; k++) {
      const t = lines[k].t, next = k + 1 < lines.length ? lines[k + 1].t : t + 6, len = Math.min(next - t, Math.max(1.2, lines[k].x.length * 0.075));
      for (let j = Math.floor(t / STEP); j < Math.min(nA, Math.floor((t + len) / STEP)); j++) act[j] = 1;
      if (next - (t + len) >= 1.0) for (let j = Math.floor((t + len + 0.25) / STEP); j < Math.min(nA, Math.floor((next - 0.1) / STEP)); j++) act[j] = -1;
      wts.push(k === 0 || t - lines[k - 1].t > 3 ? 1.5 : 1);
    }
    const cands = [], sOn = [], sAct = [];
    for (let s = -1; s <= tEnd; s += STEP) {
      let a = 0, n = 0; for (let k = 0; k < lines.length; k++) { const tau = lines[k].t - s; if (tau >= 0.3 && tau < dur - 0.3) { a += wts[k] * od[Math.min(frames - 1, Math.round(tau / 0.02))]; n++; } }
      if (n < 3) continue;
      let c = 0, m = 0; const j0 = Math.round(s / STEP);
      for (let j = 0; j < nG; j++) { const jj = j0 + j; if (jj < 0 || jj >= nA) continue; const v = act[jj]; if (v) { c += v * e50[j]; m++; } }
      if (m < 40) continue;
      cands.push(s); sOn.push(a / Math.sqrt(n)); sAct.push(c / m);
    }
    if (cands.length < 20) return null;
    const mo = mean(sOn), so = std(sOn, mo), ma = mean(sAct), sa = std(sAct, ma), tot = new Float32Array(cands.length);
    for (let i = 0; i < cands.length; i++) tot[i] = (sOn[i] - mo) / so + (sAct[i] - ma) / sa;
    const tm = mean(tot), ts = std(tot, tm);
    return { cands, tot, tm, ts };
  }
  /* o.hint (segundos): pista externa (caché colectiva o reconocimiento de voz). Se acepta si el audio la respalda dentro de ±o.window con z ≥ o.zMin,
     salvo que el análisis global apunte con fuerza a otro sitio. Sin pista: umbrales estrictos sobre todo el rango. */
  function alignOne(L, R, lines, o) {
    o = o || {}; const sc = scan(L, R, lines); if (!sc) return { ok: false, reason: 'poco audio o poca letra' };
    const { cands, tot, tm, ts } = sc; let best = 0; for (let i = 1; i < tot.length; i++) if (tot[i] > tot[best]) best = i;
    let second = -1e9; for (let i = 0; i < tot.length; i++) if (Math.abs(cands[i] - cands[best]) > 2 && tot[i] > second) second = tot[i];
    const z = (tot[best] - tm) / ts, margin = tot[best] - second, globalOk = z >= 3.8 && margin >= 1.0, r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100;
    if (o.hint !== undefined && o.hint !== null) {
      const W = o.window || 2.5, zMin = o.zMin || 2.6; let bi = -1;
      for (let i = 0; i < cands.length; i++) if (Math.abs(cands[i] - o.hint) <= W && (bi < 0 || tot[i] > tot[bi])) bi = i;
      if (bi >= 0) { const zh = (tot[bi] - tm) / ts; if (zh >= zMin && !(globalOk && Math.abs(cands[best] - cands[bi]) > W)) return { ok: true, off: r1(cands[bi]), z: r2(zh), via: 'hint' }; }
    }
    return globalOk ? { ok: true, off: r1(cands[best]), z: r2(z), margin: r2(margin), via: 'global' } : { ok: false, off: r1(cands[best]), z: r2(z), margin: r2(margin), reason: 'sin un resultado claro' };
  }

  /* Prueba primero con aislamiento estéreo de la voz (mejor con guitarras/teclados abiertos) y, si no es concluyente, con la mezcla mono (mejor en mezclas suaves). */
  function align(L, R, lines, o) {
    const a = alignOne(L, R, lines, o); if (a.ok || !R) return a;
    const m = new Float32Array(L.length); for (let i = 0; i < m.length; i++) m[i] = (L[i] + R[i]) / 2;
    const b = alignOne(m, null, lines, o); return b.ok ? Object.assign(b, { via: b.via + '-mono' }) : (b.z > a.z ? b : a);
  }

  /* ---------- Capa 2 · reconocimiento de voz → votación por el desfase ---------- */
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zñ0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length >= 2);
  /* words = [{w, start}] (tiempos del preview); lines = [{t, x}] (tiempos de la canción). Cada palabra reconocida vota por (tiempo en la letra − tiempo oído)
     para cada aparición de esa palabra en la letra; el desfase correcto acumula votos de muchas palabras, los errores se dispersan. Las palabras raras pesan más (IDF). */
  function alignText(words, lines) {
    const occ = new Map(), df = new Map(), N = lines.length;
    lines.forEach((l, k) => {
      const tk = norm(l.x), next = k + 1 < N ? lines[k + 1].t : l.t + 5, span = Math.min(next - l.t, Math.max(1.5, tk.length * 0.4));
      tk.forEach((w, j) => { if (!occ.has(w)) occ.set(w, []); occ.get(w).push(l.t + span * (j + 0.5) / tk.length); });
      new Set(tk).forEach((w) => df.set(w, (df.get(w) || 0) + 1));
    });
    const BIN = 0.25, bins = new Map(), pts = []; let used = 0;
    (words || []).forEach((a) => norm(a.w).forEach((tok) => {
      const list = occ.get(tok); if (!list || list.length > 60) return; used++;
      const wgt = Math.log(1 + N / df.get(tok)) / Math.sqrt(list.length);
      list.forEach((ts) => { const d = ts - a.start, b = Math.round(d / BIN); bins.set(b, (bins.get(b) || 0) + wgt); pts.push([d, wgt]); });
    }));
    if (!bins.size) return { ok: false, reason: 'sin coincidencias', matches: 0, cands: [] };
    const sm = (b) => { const g = (k) => bins.get(k) || 0; return g(b - 1) * 0.5 + g(b) + g(b + 1) * 0.5; };
    const ranked = []; bins.forEach((v, b) => ranked.push([sm(b), b])); ranked.sort((x, y) => y[0] - x[0]);
    const cands = [];                                                  // hasta 4 picos distintos (≥ 3 s entre sí): los estribillos repetidos dan picos gemelos
    for (const [v, b] of ranked) {
      if (cands.length >= 4) break; if (cands.some((c) => Math.abs(c.bin - b) <= 12)) continue;
      let c = b * BIN, nm = 0;                                        // media desplazada (mean-shift): se recentra tres veces en las coincidencias cercanas
      for (let it = 0; it < 3; it++) { let sw = 0, sd = 0; nm = 0; pts.forEach(([d, w]) => { if (Math.abs(d - c) <= 0.6) { sw += w; sd += w * d; nm++; } }); if (sw > 0) c = sd / sw; }
      cands.push({ bin: b, off: Math.round(c * 10) / 10, peak: Math.round(v * 100) / 100, matches: nm });
    }
    const top = cands[0], sec = cands[1] ? cands[1].peak : 0, ratio = top.peak / Math.max(0.01, sec), ok = top.peak >= 2.6 && ratio >= 1.5 && top.matches >= 4;
    return { ok, off: top.off, peak: top.peak, second: sec, ratio: Math.round(ratio * 100) / 100, matches: top.matches, used, cands: cands.filter((c) => c.peak >= 2.6 && c.matches >= 4), reason: ok ? '' : 'coincidencias insuficientes o ambiguas' };
  }
  function toWav(L, R) {                   // PCM 16 bit mono 16 kHz, máx. 30 s (si hay dos canales se promedian)
    const n = Math.min(L.length, SR * 30), b = new ArrayBuffer(44 + n * 2), v = new DataView(b), w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, SR, true); v.setUint32(28, SR * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) { const s = Math.max(-1, Math.min(1, (L[i] + (R ? R[i] : L[i])) / 2)); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
    return b;
  }
  async function transcribe(audio, token, sig) {
    const base = tools(); if (!base) throw new Error('sin syncTools'); const tm = timed(T_ASR, sig); let r;
    try { r = await fetch(base + '/whisper', { method: 'POST', headers: Object.assign({ 'Content-Type': 'audio/wav' }, token ? { Authorization: 'Bearer ' + token } : {}), body: toWav(audio.L, audio.R), signal: tm.signal }); } finally { tm.done(); }
    if (!r.ok) throw new Error('whisper ' + r.status);
    const j = await r.json(), out = [];
    if (Array.isArray(j.words) && j.words.length) j.words.forEach((x) => { if (x && typeof x.word === 'string' && isFinite(x.start)) out.push({ w: x.word, start: +x.start }); });
    else if (Array.isArray(j.segments)) j.segments.forEach((s) => { const tk = String(s.text || '').split(/\s+/).filter(Boolean); tk.forEach((w, i) => out.push({ w, start: +s.start + (s.end - s.start) * (i + 0.5) / tk.length })); });
    return out;
  }

  /* ---------- Pipeline completo ---------- */
  const previewKey = (u) => { try { return new URL(u).pathname.slice(1, 190); } catch (e) { return String(u || '').slice(0, 190); } };
  /* Sesión: un desfase correcto se reutiliza (misma canción, mismo preview y misma letra) y dos peticiones simultáneas comparten el mismo análisis. Los fallos NO se guardan. */
  const okCache = new Map(), flying = new Map(), log = [];
  const sessKey = (song, lines, o) => [song.id || '', previewKey(song.preview), lines.length, lines.length ? lines[0].t : 0, lines.length ? lines[lines.length - 1].t : 0, o.asr === false ? 0 : 1].join('|');
  /* o: { B (backend), onStatus(texto), asr (false para no usar reconocimiento), token, signal (AbortSignal), fresh (ignorar la caché de sesión) } → { ok, off, method, z, reason, ms } */
  async function pipeline(song, lines, o) {
    o = o || {}; const key = sessKey(song, lines, o), mine = o.signal;
    if (mine && mine.aborted) return { ok: false, reason: 'abort' };
    if (!o.fresh && okCache.has(key)) return Object.assign({ cached: true }, okCache.get(key));
    if (!o.fresh && flying.has(key)) { const r = await flying.get(key); if (r.reason !== 'abort' || (mine && mine.aborted)) return Object.assign({ shared: true }, r); }   // si quien lo lanzó canceló, se hace de nuevo
    const t0 = Date.now(), p = pipelineRun(song, lines, o).then((r) => {
      r.ms = Date.now() - t0;
      if (r.ok) { okCache.set(key, r); if (okCache.size > 40) okCache.delete(okCache.keys().next().value); log.push({ id: String(song.id || ''), off: r.off, method: r.method, z: r.z === undefined ? null : r.z, ms: r.ms, at: Date.now() }); if (log.length > 40) log.shift(); }
      return r;
    });
    if (!o.fresh) { flying.set(key, p); p.then(() => { if (flying.get(key) === p) flying.delete(key); }, () => { if (flying.get(key) === p) flying.delete(key); }); }
    return p;
  }
  async function pipelineRun(song, lines, o) {
    const st = (t) => { if (o.onStatus) o.onStatus(t); }, B = o.B, pk = previewKey(song.preview), tid = String(song.id || ''), sig = o.signal, stop = () => !!(sig && sig.aborted); let audio = null;
    try {
      let hint = null; if (B && B.enabled && B.songSyncHint && /^[0-9]{1,15}$/.test(tid)) { try { const h = await B.songSyncHint(tid, pk); if (h && h.off !== null && h.off !== undefined) hint = +h.off; } catch (e) { /* sin caché colectiva */ } }
      if (stop()) return { ok: false, reason: 'abort' };
      st('Descargando el audio…');
      try { audio = await decodeStereo(await fetchAudio(song.preview, sig)); } catch (e) { return { ok: false, reason: e && e.code === 'abort' ? 'abort' : e && e.code === 'cors' ? 'cors' : 'decode' }; }
      if (stop()) return { ok: false, reason: 'abort' };
      st('Analizando la voz…'); await new Promise((r) => setTimeout(r, 20)); if (stop()) return { ok: false, reason: 'abort' };
      const done = (r, method) => { const res = Object.assign({ ok: true, method }, r); if (B && B.enabled && B.songSyncVote && /^[0-9]{1,15}$/.test(tid)) B.songSyncVote({ track_id: tid, preview_key: pk, off: res.off, method: method.split('+')[0], conf: res.z || null }).catch(() => {}); return res; };
      const a = align(audio.L, audio.R, lines, hint !== null ? { hint, window: 2.5 } : {}); if (a.ok) return done(a, a.via.indexOf('hint') === 0 ? 'acoustic+cache' : 'acoustic');
      if (o.asr !== false && tools()) {
        st('Escuchando la letra…');
        try {
          const words = await transcribe(audio, o.token, sig), t = alignText(words, lines); if (stop()) return { ok: false, reason: 'abort' };
          /* Cada pico de la votación es un candidato (los estribillos repetidos dan picos gemelos): el audio decide cuál es y afina hasta ~50 ms */
          let best = null, second = -1e9;
          (t.cands || []).forEach((c) => { const f = align(audio.L, audio.R, lines, { hint: c.off, window: 1.5, zMin: 2.0 }); if (f.ok && f.via.indexOf('hint') === 0) { if (!best || f.z > best.z) { if (best) second = Math.max(second, best.z); best = Object.assign({ asrPeak: c.peak }, f); } else second = Math.max(second, f.z); } });
          if (best && (t.ok || best.z - second >= 0.8 || second < 0)) return done({ off: best.off, z: best.z, via: 'asr+acoustic' }, 'asr+acoustic');
          if (t.ok && t.peak >= 4.5 && t.matches >= 6) return done({ off: t.off, z: null, via: 'asr' }, 'asr');       // solo texto: exige una coincidencia muy sólida
        } catch (e) { return { ok: false, reason: stop() ? 'abort' : 'asr' }; }
      }
      return { ok: false, reason: a.reason || 'sin un resultado claro' };
    } finally { audio = null; }                                       // se sueltan los buffers (decenas de MB de Float32) en cuanto acaba el análisis, con éxito o no
  }
  /* Compatibilidad con la versión anterior */
  async function run(previewUrl, lines) {
    try { const a = await decodeStereo(await fetchAudio(previewUrl)); return align(a.L, a.R, lines); }
    catch (e) { return { ok: false, reason: e && e.code === 'cors' ? 'cors' : 'no se pudo analizar el audio' }; }
  }
  window.svAutoSync = { run, pipeline, align, alignText, features, transcribe, toWav, previewKey, log, _cache: okCache };   // varias se exponen también para las pruebas
})();
