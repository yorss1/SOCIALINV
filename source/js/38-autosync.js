/* =====================================================
   38 — Sincronización AUTOMÁTICA de la letra con el preview (v70)
   Problema: el preview de iTunes son ~30 s y la API no dice de qué punto de la canción salen. LRCLIB da la letra con los tiempos
   de la CANCIÓN COMPLETA. Hay que averiguar `off` = segundo de la canción en el que empieza el preview.
   Método (sin servidor, sin IA, ~100 ms de cálculo):
     1) Se descarga el preview y se decodifica con Web Audio (mono, 16 kHz).
     2) Se calcula, cada 20 ms, la «fuerza de inicio» (flujo espectral) en la banda de la voz (300–3400 Hz) y la energía en esa banda.
     3) Se prueba cada posible `off` (pasos de 50 ms) y se puntúa con dos pruebas:
        · INICIOS: los comienzos de frase de la letra deben coincidir con picos de inicio del audio.
        · ACTIVIDAD: durante las líneas cantadas la banda de la voz debe tener más energía que en los silencios entre líneas.
     4) Las dos puntuaciones se normalizan (z) y se suman. Solo se acepta el resultado si destaca claramente del resto (confianza); si no, se
        devuelve `ok:false` y la app pide sincronizar a mano.
   Limitaciones honestas: no separa la voz de los instrumentos, así que en canciones muy densas o con letra casi continua puede no destacar
   ningún candidato (entonces no inventa nada). Requiere poder LEER el audio: el host del preview debe enviar cabeceras CORS; si no, se
   puede usar el Worker opcional `backend/cloudflare/audio-proxy.js` (config `audioProxy`).
   ===================================================== */
(function () {
  'use strict';
  const SR = 16000, HOP = 320, WIN = 512, STEP = 0.05, LO = 10, HI = 109;   // 20 ms por trama; bins 10..109 de 31,25 Hz ≈ 312–3400 Hz

  async function decode(url) {
    const cfg = window.SOCIALINV_CONFIG || {}, u = cfg.audioProxy ? cfg.audioProxy + (cfg.audioProxy.includes('?') ? '&' : '?') + 'u=' + encodeURIComponent(url) : url;
    let buf; try { const r = await fetch(u, { mode: 'cors' }); if (!r.ok) throw new Error('http'); buf = await r.arrayBuffer(); } catch (e) { const err = new Error('cors'); err.code = 'cors'; throw err; }
    const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext, ctx = new Ctx(1, SR * 45, SR);
    const ab = await new Promise((res, rej) => { const p = ctx.decodeAudioData(buf, res, rej); if (p && p.then) p.then(res, rej); });
    const n = ab.length, out = new Float32Array(n);
    for (let c = 0; c < ab.numberOfChannels; c++) { const d = ab.getChannelData(c); for (let i = 0; i < n; i++) out[i] += d[i] / ab.numberOfChannels; }
    return out;
  }

  /* FFT radix-2 en sitio (re/im de tamaño potencia de 2) */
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
  function features(x) {
    const frames = Math.max(0, Math.floor((x.length - WIN) / HOP)), flux = new Float32Array(frames), en = new Float32Array(frames);
    const win = new Float32Array(WIN); for (let i = 0; i < WIN; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (WIN - 1));
    const re = new Float32Array(WIN), im = new Float32Array(WIN); let prev = new Float32Array(HI - LO + 1);
    for (let f = 0; f < frames; f++) {
      for (let i = 0; i < WIN; i++) { re[i] = x[f * HOP + i] * win[i]; im[i] = 0; }
      fft(re, im); let e = 0, fl = 0;
      for (let b = LO; b <= HI; b++) { const m = Math.log1p(40 * Math.hypot(re[b], im[b])), d = m - prev[b - LO]; prev[b - LO] = m; e += m; if (d > 0) fl += d; }
      flux[f] = fl; en[f] = e / (HI - LO + 1);
    }
    return { flux, en, frames };
  }
  const mean = (a) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return a.length ? s / a.length : 0; };
  const std = (a, m) => { let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - m) * (a[i] - m); return Math.sqrt(s / Math.max(1, a.length)) || 1; };

  /* lines = [{t, x}] de LRCLIB (segundos de la canción). Devuelve {ok, off, z, margin, reason} */
  function align(x, lines) {
    const { flux, en, frames } = features(x), dur = frames * HOP / SR;
    if (frames < 100 || lines.length < 4) return { ok: false, reason: 'poco audio o poca letra' };
    // inicios: flujo menos su media local (≈1 s), dilatado ±60 ms
    const on = new Float32Array(frames), W = 25;
    for (let f = 0; f < frames; f++) { let s = 0, c = 0; for (let k = Math.max(0, f - W); k <= Math.min(frames - 1, f + W); k++) { s += flux[k]; c++; } on[f] = Math.max(0, flux[f] - s / c); }
    const sd = std(on, mean(on)), od = new Float32Array(frames);
    for (let f = 0; f < frames; f++) { let m = 0; for (let k = Math.max(0, f - 3); k <= Math.min(frames - 1, f + 3); k++) if (on[k] > m) m = on[k]; od[f] = m / sd; }
    // energía de la banda de voz (z) remuestreada a la rejilla de 50 ms
    const em = mean(en), es = std(en, em), nG = Math.floor(dur / STEP), e50 = new Float32Array(nG);
    for (let j = 0; j < nG; j++) { const f = Math.min(frames - 1, Math.round(j * STEP / 0.02)); e50[j] = (en[f] - em) / es; }
    // actividad de la letra en la rejilla de 50 ms de la CANCIÓN: +1 cantando, −1 silencio claro (≥ 1 s), 0 dudoso
    const tEnd = lines[lines.length - 1].t + 6, nA = Math.ceil(tEnd / STEP), act = new Int8Array(nA + 2), wts = [];
    for (let k = 0; k < lines.length; k++) {
      const t = lines[k].t, next = k + 1 < lines.length ? lines[k + 1].t : t + 6, len = Math.min(next - t, Math.max(1.2, lines[k].x.length * 0.075));
      for (let j = Math.floor(t / STEP); j < Math.min(nA, Math.floor((t + len) / STEP)); j++) act[j] = 1;
      if (next - (t + len) >= 1.0) for (let j = Math.floor((t + len + 0.25) / STEP); j < Math.min(nA, Math.floor((next - 0.1) / STEP)); j++) act[j] = -1;
      wts.push(k === 0 || t - lines[k - 1].t > 3 ? 1.5 : 1);        // los comienzos tras una pausa son más nítidos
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
    if (cands.length < 20) return { ok: false, reason: 'la letra no cubre el audio' };
    const mo = mean(sOn), so = std(sOn, mo), ma = mean(sAct), sa = std(sAct, ma), tot = new Float32Array(cands.length);
    let best = 0; for (let i = 0; i < cands.length; i++) { tot[i] = (sOn[i] - mo) / so + (sAct[i] - ma) / sa; if (tot[i] > tot[best]) best = i; }
    let second = -1e9; for (let i = 0; i < cands.length; i++) if (Math.abs(cands[i] - cands[best]) > 2 && tot[i] > second) second = tot[i];
    const tm = mean(tot), ts = std(tot, tm), z = (tot[best] - tm) / ts, margin = tot[best] - second;
    const ok = z >= 3.8 && margin >= 1.0;   // umbrales fijados con audio sintético (ver prueba_autosync.py): no se acepta un resultado dudoso
    return { ok, off: Math.round(cands[best] * 10) / 10, z: Math.round(z * 100) / 100, margin: Math.round(margin * 100) / 100, reason: ok ? '' : 'sin un resultado claro' };
  }

  async function run(previewUrl, lines) {
    try { return align(await decode(previewUrl), lines); }
    catch (e) { return { ok: false, reason: e && e.code === 'cors' ? 'cors' : 'no se pudo analizar el audio' }; }
  }
  window.svAutoSync = { run, align, features };   // `align`/`features` se exponen para las pruebas
})();
