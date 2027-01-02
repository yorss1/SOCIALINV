/* SOCIALINV · 38 — Sincronización automática de letras (v1.0.1)
   Adaptación a JavaScript de VocalActivity.kt y LyricsAligner.kt de Mochy Music (github.com/realidkroo/mochy-music).
   Obra derivada bajo GPL-3.0: ver LICENSE-motor-sync.txt. Modificado el 2026-12-21: web, y búsqueda de un preview de 30 s dentro de la canción.
   off = segundo de la canción en el que empieza el preview. */
(function () {
  'use strict';
  const SR = 16000, N = 512, HOP = 160, FMS = 10, BINS = 257, HZ = SR / N;
  function fft(re, im) {
    for (let i = 1, j = 0; i < N; i++) { let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let len = 2; len <= N; len <<= 1) { const h = len >> 1; for (let s = 0; s < N; s += len) for (let k = 0; k < h; k++) {
      const a = -2 * Math.PI * k / len, wr = Math.cos(a), wi = Math.sin(a), e = s + k, o = e + h, xr = re[o] * wr - im[o] * wi, xi = re[o] * wi + im[o] * wr;
      re[o] = re[e] - xr; im[o] = im[e] - xi; re[e] += xr; im[e] += xi; } }
  }
  const pct = (v, q) => { const s = Float32Array.from(v).sort(); return s[Math.min(s.length - 1, Math.floor(s.length * q))]; };
  const norm01 = (v) => { const lo = pct(v, 0.15), span = pct(v, 0.97) - lo; return v.map((x) => span > 1e-6 ? Math.min(1, Math.max(0, (x - lo) / span)) : 0); };
  const smooth = (v, r) => v.map((_, i) => { let s = 0, c = 0; for (let k = Math.max(0, i - r); k <= Math.min(v.length - 1, i + r); k++) { s += v[k]; c++; } return s / c; });
  const z = (v) => { let m = 0, q = 0; v.forEach((x) => { m += x; }); m /= v.length; v.forEach((x) => { q += (x - m) * (x - m); }); const d = Math.sqrt(q / v.length); return v.map((x) => d > 1e-6 ? (x - m) / d : 0); };

  /* 1) Actividad vocal cada 10 ms: centro menos lados, energía, proporción de banda, tonalidad e inicios */
  function vocals(L, R) {
    const n = Math.max(0, Math.floor((L.length - N) / HOP) + 1), en = new Float32Array(n), share = new Float32Array(n), tone = new Float32Array(n), flux = new Float32Array(n);
    const prev = new Float32Array(BINS), re = new Float32Array(N), im = new Float32Array(N), from = Math.floor(250 / HZ), to = Math.floor(4000 / HZ), tf = Math.floor(300 / HZ), tt = Math.floor(3000 / HZ);
    for (let f = 0; f < n; f++) {
      for (let i = 0; i < N; i++) { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1)), l = L[f * HOP + i], r = R ? R[f * HOP + i] : l; re[i] = (l + r) / 2 * w; im[i] = (l - r) / 2 * w; }
      fft(re, im);
      let band = 0, all = 0, rise = 0, logs = 0, flat = 0, bins = 0;
      for (let b = 1; b < BINS; b++) {
        const a = re[b], bb = im[b], c = re[N - b], d = im[N - b], mr = (a + c) / 2, mi = (bb - d) / 2, sr = (bb + d) / 2, si = (c - a) / 2, mid = mr * mr + mi * mi, cen = Math.max(0, mid - sr * sr - si * si);
        all += mid;
        if (b >= from && b <= to) { band += cen * (b * HZ >= 300 && b * HZ <= 3400 ? 1 : 0.5); const x = Math.log(1 + 1000 * Math.sqrt(cen)); if (x > prev[b]) rise += x - prev[b]; prev[b] = x; }
        if (b >= tf && b <= tt) { logs += Math.log(cen + 1e-10); flat += cen; bins++; }
      }
      en[f] = 10 * Math.log10(band + 1e-10); share[f] = all > 0 ? band / all : 0;
      tone[f] = 1 - (flat > 0 ? Math.min(1, Math.exp(logs / bins) / (flat / bins)) : 1); flux[f] = rise / (to - from + 1);
    }
    const e = norm01(en), s = norm01(share), t = norm01(tone), presence = smooth(e.map((x, i) => 0.6 * x + 0.2 * s[i] + 0.2 * t[i]), 3);
    const mean = smooth(flux, 25); let on = flux.map((x, i) => Math.max(0, x - mean[i])); const top = pct(on, 0.98); if (top > 1e-6) on = on.map((x) => Math.min(1, x / top));
    return { presence, onsets: on, origin: N / 2 / SR };
  }
  /* 2) Lo que la letra espera: cuándo se canta, estimado por sílabas */
  function expected(lines) {
    const spans = [];
    lines.forEach((l, i) => {
      if (!String(l.x || '').trim()) return;
      const syl = (l.x.toLowerCase().match(/[aeiouyàáâãäåèéêëìíîïòóôõöùúûü]+|[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/g) || []).length || 1;
      const a = l.t * 1000, next = lines[i + 1] ? lines[i + 1].t * 1000 : a + 7000, len = Math.min(7000, Math.max(700, syl * 260));
      spans.push({ i, a, b: Math.max(a + 300, Math.min(next - 50, a + len)) });
    });
    const size = spans.length ? Math.floor((spans[spans.length - 1].b + 2000) / FMS) + 1 : 0, presence = new Float32Array(size), onsets = new Float32Array(size);
    spans.forEach((s) => {
      const a = Math.floor(s.a / FMS), b = Math.min(size, Math.floor(s.b / FMS));
      for (let g = a; g < b; g++) presence[g] = Math.max(presence[g], Math.min(1, (b - g) / 20));
      for (let k = -24; k <= 24; k++) if (a + k >= 0 && a + k < size) onsets[a + k] = Math.max(onsets[a + k], Math.exp(-k * k / 128));
    });
    return { presence, onsets, spans };
  }
  /* Correlación del audio (ya normalizado) con el tramo de letra que empieza en `shift` */
  function corr(h, w, shift) {
    let s = 0, m = 0, q = 0; const n = h.length;
    for (let f = 0; f < n; f++) { const x = w[f + shift] || 0; s += h[f] * x; m += x; q += x * x; }
    const v = q / n - (m / n) * (m / n); return v > 1e-4 ? s / n / Math.sqrt(v) : 0;
  }
  /* 3) Toda la canción: búsqueda gruesa (40 ms), fina (10 ms) y ajuste línea por línea */
  function align(L, R, lines) {
    const v = vocals(L, R), e = expected(lines);
    if (v.presence.length < 500 || e.spans.length < 4) return { ok: false, reason: 'poco audio o poca letra' };
    const hv = z(v.presence), ho = z(v.onsets), score = (s) => corr(hv, e.presence, s) + 0.35 * corr(ho, e.onsets, s);
    const max = Math.max(0, e.presence.length - Math.floor(hv.length / 2)), coarse = [];
    for (let s = 0; s <= max; s += 4) coarse.push([s, score(s)]);
    const best = coarse.reduce((a, b) => (b[1] > a[1] ? b : a));
    let rival = 0; coarse.forEach((c) => { if (Math.abs(c[0] - best[0]) > 160 && c[1] > rival) rival = c[1]; });
    let shift = best[0]; for (let s = Math.max(0, best[0] - 6); s <= best[0] + 6; s++) if (score(s) > score(shift)) shift = s;
    /* Línea por línea (±0,6 s), elegidas en conjunto: separarse de la vecina cuesta, así los versos repetidos no saltan */
    const W = 60, S = 2 * W + 1, rows = [];
    e.spans.forEach((sp) => {
      const a = Math.floor(sp.a / FMS) - shift, b = Math.floor(sp.b / FMS) - shift; if (a < -20 || a >= hv.length - 50) return;
      const sc = new Float32Array(S);
      for (let k = 0; k < S; k++) { const d = k - W; let t = 0, c = 0; for (let g = a - 30; g < b + 30; g++) { const f = g - d; if (f < 0 || f >= hv.length) continue; const li = g + shift; t += hv[f] * (e.presence[li] || 0) + ho[f] * (e.onsets[li] || 0); c++; } sc[k] = c ? t / c : 0; }
      rows.push({ i: sp.i, sc: z(sc) });
    });
    let total = rows.length ? Array.from(rows[0].sc) : [];
    const back = [];
    for (let r = 1; r < rows.length; r++) {
      const from = [];
      total = Array.from(rows[r].sc, (x, k) => { let bv = -1e9, bp = k; for (let p = 0; p < S; p++) { const val = total[p] - 0.04 * Math.abs(k - p); if (val > bv) { bv = val; bp = p; } } from[k] = bp; return bv + x; });
      back[r] = from;
    }
    const picks = []; let k = total.indexOf(Math.max.apply(null, total));
    for (let r = rows.length - 1; r >= 0; r--) { picks.push({ i: rows[r].i, d: k - W, w: Math.max(0.1, rows[r].sc[k]) }); if (r) k = back[r][k]; }
    let d = 0;
    if (picks.length >= 3) { const so = picks.slice().sort((a, b) => a.d - b.d), half = so.reduce((t, f) => t + f.w, 0) / 2; let run = 0; for (const f of so) { run += f.w; if (run >= half) { d = f.d; break; } } }
    const off = Math.round(((shift + d) / 100 - v.origin) * 10) / 10;
    const fine = picks.map((p) => ({ i: p.i, d: Math.max(-0.6, Math.min(0.6, (shift + p.d) / 100 - v.origin - off)) }));
    const sharp = Math.max(0, Math.min(1, (best[1] - rival) / (Math.abs(best[1]) + 1e-3)));
    return { ok: best[1] > 0, off, lines: fine, z: Math.round(sharp * 100) / 100, reason: best[1] > 0 ? '' : 'sin coincidencia' };
  }

  /* ---------- Audio y uso desde la app ---------- */
  async function load(url, signal) {
    const r = await fetch(url, { mode: 'cors', signal }); if (!r.ok) throw new Error('audio ' + r.status);
    const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext, ctx = new Ctx(2, SR, SR), buf = await r.arrayBuffer();
    const ab = await new Promise((ok, ko) => { const p = ctx.decodeAudioData(buf, ok, ko); if (p && p.then) p.then(ok, ko); });
    return { L: ab.getChannelData(0).subarray(0, SR * 45), R: ab.numberOfChannels > 1 ? ab.getChannelData(1).subarray(0, SR * 45) : null };
  }
  const cache = new Map(), previewKey = (u) => { try { return new URL(u).pathname.slice(1, 190); } catch (e) { return String(u || '').slice(0, 190); } };
  async function sync(url, lines, signal) {
    const key = previewKey(url) + '|' + lines.length; if (cache.has(key)) return cache.get(key);
    try { const a = await load(url, signal), r = Object.assign(align(a.L, a.R, lines), { method: 'mochy' }); if (r.ok) cache.set(key, r); return r; }
    catch (e) { return { ok: false, reason: signal && signal.aborted ? 'abort' : 'no se pudo analizar el audio' }; }
  }
  /* Aplica a cada línea su corrección fina (l.d, segundos) sin mover el desfase guardado */
  const refine = (url, lines, off) => sync(url, lines).then((r) => { if (r.ok && Math.abs(r.off - off) < 1) r.lines.forEach((f) => { lines[f.i].d = f.d + r.off - off; }); });
  window.svAutoSync = { refine, align, previewKey, log: [], _cache: cache, run: (url, lines) => sync(url, lines), pipeline: (song, lines, o) => sync(song.preview, lines, o && o.signal) };
})();
