/* =====================================================
   vid-opt.js — Optimizador automático de vídeo (v52). Código propio, sin librerías. Se ejecuta en el navegador, ANTES de subir un reel.
   Idea: un vídeo de teléfono suele traer 8–20 Mbps (1080p/4K). Para verlo en un móvil bastan ~2.5 Mbps a 720p. Aquí se DECODIFICA y se CODIFICA de
   nuevo con WebCodecs (el códec del propio teléfono, normalmente por hardware), con menos resolución y bitrate. El AUDIO no se toca (se copia tal cual).
   Lee el MP4 con el lector de mp4-seg.js y escribe un MP4 normal («moov» al principio, para que se vea mientras se descarga) con su propio empaquetador.
   Seguridad ante fallos: si algo no encaja (sin WebCodecs, códec no soportado, B-frames, el resultado no ahorra al menos 10 %, la duración no coincide,
   el MP4 resultante no se puede leer), devuelve el archivo ORIGINAL sin tocar y dice por qué. Nunca deja una subida peor que sin optimizar.
   Honesto: es recodificación CON pérdida (no «sin pérdida»): a 720p y ~2.5 Mbps no se nota en un móvil, pero no es idéntico al original.
   El resultado usa H.264 si el dispositivo lo codifica; si no, el mismo códec del original (VP9/AV1) — nunca uno que el original no tuviera.
   Rotación (vídeo vertical grabado de lado): se copia la matriz del original. Vídeo con varias pistas de vídeo: usa la primera. HDR/10-bit: se omite.
   ===================================================== */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api; else root.SvOpt = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';
  const MB = 1048576;
  const CFG = { minBytes: 6 * MB, shortSide: 720, maxFps: 30, bpp: 0.085, minBps: 700e3, maxBps: 4.5e6, minSaving: 0.10, maxOutBytes: 700 * MB, keyEverySec: 2 };
  const seg = () => root.SvSeg || (typeof require === 'function' ? require('./mp4-seg.js') : null);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const even = (n) => Math.max(2, Math.round(n / 2) * 2);

  /* ---------- Lectura y análisis ---------- */
  async function probe(file) {
    const S = seg(); if (!S) throw new Error('Falta mp4-seg.js'); const I = S._i;
    const rd = I.readerOfFile(file), { moov } = await I.findMoov(rd);
    const top = I.boxes(moov, 0, moov.length)[0]; let V = null, A = null;
    for (const t of I.children(moov, top, 'trak')) { const T = I.parseTrack(moov, t); if (!T) continue; if (T.kind === 'vide' && !V) V = T; else if (T.kind === 'soun' && !A) A = T; }
    if (!V || !V.n) throw new Error('No hay pista de vídeo');
    const m = moov, e = V.entry, cfgBoxes = I.boxes(m, e.start + e.hdr + 78, e.end), fb = (x) => cfgBoxes.find((c) => c.type === x);
    const cfg = fb('avcC') || fb('hvcC') || fb('vpcC') || fb('av1C');
    const tv = m[V.tkhd.start + V.tkhd.hdr], mo = V.tkhd.start + V.tkhd.hdr + (tv === 1 ? 52 : 40);
    const info = {
      V, A, m, I, dur: V.dts[V.n] / V.timescale, codec: I.codecString(V), type: e.type,
      cw: I.u16(m, e.start + e.hdr + 24), ch: I.u16(m, e.start + e.hdr + 26),
      desc: cfg && (cfg.type === 'avcC' || cfg.type === 'hvcC' || cfg.type === 'av1C') ? m.slice(cfg.start + cfg.hdr, cfg.end) : undefined,
      matrix: m.slice(mo, mo + 36), dispW: I.u32(m, mo + 36), dispH: I.u32(m, mo + 40), fps: V.n / (V.dts[V.n] / V.timescale)
    };
    if (!info.codec || !info.cw || !info.ch) throw new Error('Códec de vídeo no reconocido');
    return info;
  }
  function plan(info, fileSize, opts) {
    const o = Object.assign({}, CFG, opts || {});
    const s = Math.min(1, o.shortSide / Math.min(info.cw, info.ch));
    const outW = s < 1 ? even(info.cw * s) : info.cw, outH = s < 1 ? even(info.ch * s) : info.ch;
    const fps = Math.min(info.fps, o.maxFps), drop = info.fps > o.maxFps * 1.15;
    const target = Math.round(Math.max(o.minBps, Math.min(o.maxBps, outW * outH * fps * o.bpp)));
    const audioBytes = info.A ? info.A.size.reduce((a, b) => a + b, 0) : 0;
    const srcBps = ((fileSize - audioBytes) * 8) / Math.max(0.1, info.dur);
    const scaled = outW !== info.cw || outH !== info.ch;
    let skip = '';
    if (fileSize < o.minBytes) skip = 'ya es pequeño';
    else if (!scaled && !drop && srcBps < target * 1.25) skip = 'ya está optimizado';
    return { outW, outH, fps, drop, target, srcBps, scaled, skip, o };
  }

  /* ---------- Empaquetador MP4 (propio) ---------- */
  const w32 = (n) => Uint8Array.of(n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
  const w16 = (n) => Uint8Array.of((n >> 8) & 255, n & 255);
  const str = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
  const zeros = (n) => new Uint8Array(n);
  const ID_MATRIX = Uint8Array.of(...w32(0x10000), ...w32(0), ...w32(0), ...w32(0), ...w32(0x10000), ...w32(0), ...w32(0), ...w32(0), ...w32(0x40000000));
  function groupChunks(samples, tsc) {   // muestras → trozos de ~1 s [{from,to}] por segundo de DTS
    const out = []; let i = 0;
    while (i < samples.length) { const g = Math.floor(samples[i].dts / tsc); let j = i; while (j < samples.length && Math.floor(samples[j].dts / tsc) === g) j++; out.push({ g, from: i, to: j }); i = j; }
    return out;
  }
  /* v: {timescale, samples:[{data,dts,key}], entry:Uint8Array(caja de entrada de muestra completa), width, height, matrix}
     a: opcional {timescale, samples:[{data,dts}], stsd:Uint8Array(caja stsd completa)} */
  function buildMp4(v, a) {
    const S = seg(), mk = S._i.mk, cat = S._i.cat;
    const durOf = (tr) => { const n = tr.samples.length; if (!n) return 0; const last = n > 1 ? tr.samples[n - 1].dts - tr.samples[n - 2].dts : 0; return tr.samples[n - 1].dts + last; };
    const vDur = durOf(v), aDur = a ? durOf(a) : 0, durSec = Math.max(vDur / v.timescale, a ? aDur / a.timescale : 0);
    const vCh = groupChunks(v.samples, v.timescale), aCh = a ? groupChunks(a.samples, a.timescale) : [];
    // orden de escritura: por segundo, vídeo y luego audio
    const order = []; let vi = 0, ai = 0;
    while (vi < vCh.length || ai < aCh.length) {
      const gv = vi < vCh.length ? vCh[vi].g : Infinity, ga = ai < aCh.length ? aCh[ai].g : Infinity;
      if (gv <= ga) order.push({ t: 'v', c: vCh[vi++] }); else order.push({ t: 'a', c: aCh[ai++] });
    }
    const parts = []; let rel = 0; const vOff = [], aOff = [];
    for (const o of order) {
      const tr = o.t === 'v' ? v : a, off = o.t === 'v' ? vOff : aOff; off.push(rel);
      for (let k = o.c.from; k < o.c.to; k++) { parts.push(tr.samples[k].data); rel += tr.samples[k].data.length; }
    }
    if (rel + 16 > 4294967295) throw new Error('El resultado supera 4 GB');
    const table = (tr, ch, offs, base) => {
      const n = tr.samples.length; const stts = []; let run = 0, rd = -1;
      for (let i = 0; i < n; i++) { const d = i + 1 < n ? tr.samples[i + 1].dts - tr.samples[i].dts : (n > 1 ? tr.samples[i].dts - tr.samples[i - 1].dts : 1); if (d === rd) run++; else { if (run) stts.push([run, rd]); rd = d; run = 1; } }
      if (run) stts.push([run, rd]);
      const sttsB = mk('stts', w32(0), w32(stts.length), ...stts.map((e) => cat(w32(e[0]), w32(e[1]))));
      const stsc = []; let last = -1; ch.forEach((c, i) => { const per = c.to - c.from; if (per !== last) { stsc.push([i + 1, per]); last = per; } });
      const stscB = mk('stsc', w32(0), w32(stsc.length), ...stsc.map((e) => cat(w32(e[0]), w32(e[1]), w32(1))));
      const stszB = mk('stsz', w32(0), w32(0), w32(n), ...tr.samples.map((s) => w32(s.data.length)));
      const stcoB = mk('stco', w32(0), w32(offs.length), ...offs.map((x) => w32(base + x)));
      const extra = [];
      if (tr.samples[0] && 'key' in tr.samples[0]) { const ks = []; tr.samples.forEach((s, i) => { if (s.key) ks.push(i + 1); }); extra.push(mk('stss', w32(0), w32(ks.length), ...ks.map(w32))); }
      return { sttsB, stscB, stszB, stcoB, extra };
    };
    const dref = mk('dinf', mk('dref', w32(0), w32(1), mk('url ', w32(1))));
    const trak = (id, tr, kind, ch, offs, base, dispW, dispH, matrix, entryBoxes) => {
      const t = table(tr, ch, offs, base), dsec = (kind === 'vide' ? vDur / v.timescale : aDur / a.timescale);
      const tkhd = mk('tkhd', w32(0x00000003), w32(0), w32(0), w32(id), w32(0), w32(Math.round(dsec * 1000)), zeros(8), w16(0), w16(0), w16(kind === 'soun' ? 0x0100 : 0), w16(0), matrix, w32(dispW), w32(dispH));
      const mdhd = mk('mdhd', w32(0), w32(0), w32(0), w32(tr.timescale), w32(Math.round(dsec * tr.timescale)), w16(0x55c4), w16(0));
      const hdlr = mk('hdlr', w32(0), w32(0), str(kind), zeros(12), str(kind === 'vide' ? 'VideoHandler\0' : 'SoundHandler\0'));
      const xmhd = kind === 'vide' ? mk('vmhd', w32(1), zeros(8)) : mk('smhd', w32(0), zeros(4));
      const stbl = mk('stbl', entryBoxes, t.sttsB, ...t.extra, t.stscB, t.stszB, t.stcoB);
      return mk('trak', tkhd, mk('mdia', mdhd, hdlr, mk('minf', xmhd, dref, stbl)));
    };
    const vEntryStsd = mk('stsd', w32(0), w32(1), v.entry);
    const moovAt = (base) => {   // base = posición del primer byte de datos dentro del archivo
      // los desplazamientos de cada pista se calculan con el mismo orden de escritura
      const mvhd = mk('mvhd', w32(0), w32(0), w32(0), w32(1000), w32(Math.round(durSec * 1000)), w32(0x10000), w16(0x0100), zeros(10), ID_MATRIX, zeros(24), w32(a ? 3 : 2));
      const traks = [trak(1, v, 'vide', vCh, vOff, base, Math.round(v.width * 65536), Math.round(v.height * 65536), v.matrix || ID_MATRIX, vEntryStsd)];
      if (a) traks.push(trak(2, a, 'soun', aCh, aOff, base, 0, 0, ID_MATRIX, a.stsd));
      return mk('moov', mvhd, ...traks);
    };
    const ftyp = mk('ftyp', str('isom'), w32(512), str('isom'), str('iso2'), str('avc1'), str('mp41'));
    const m0 = moovAt(0), base = ftyp.length + m0.length + 8, moov = moovAt(base);
    if (moov.length !== m0.length) throw new Error('Error interno del empaquetador');
    return { parts: [ftyp, moov, cat(w32(rel + 8), str('mdat')), ...parts], size: ftyp.length + moov.length + 8 + rel, dur: durSec };
  }

  /* ---------- Entrada de muestra de vídeo nueva ---------- */
  function videoEntry(type, w, h, cfgBox) {
    const S = seg(), mk = S._i.mk, cat = S._i.cat;
    return mk(type, zeros(6), w16(1), zeros(16), w16(w), w16(h), w32(0x00480000), w32(0x00480000), w32(0), w16(1), zeros(32), w16(0x18), Uint8Array.of(255, 255), cfgBox);
  }
  function vpcC(codec) {   // 'vp09.PP.LL.BB'
    const p = codec.split('.'); const prof = +p[1] || 0, lvl = +p[2] || 31, bd = +p[3] || 8;
    return Uint8Array.of(1, 0, 0, 0, prof, lvl, (bd << 4) | (1 << 1), 2, 2, 2, 0, 0);
  }

  /* ---------- Lector con ventana (lee el archivo por trozos, no entero) ---------- */
  function windowReader(file) {
    let start = 0, buf = new Uint8Array(0);
    return async (off, len) => {
      if (off >= start && off + len <= start + buf.length) return buf.subarray(off - start, off - start + len);
      const want = Math.min(file.size - off, Math.max(len, 4 * MB));
      buf = new Uint8Array(await file.slice(off, off + want).arrayBuffer()); start = off;
      return buf.subarray(0, len);
    };
  }
  async function readAudio(info, file) {
    const A = info.A; if (!A) return null; const rd = windowReader(file), samples = [];
    for (let i = 0; i < A.n; i++) samples.push({ data: new Uint8Array(await rd(A.offset[i], A.size[i])).slice(), dts: A.dts[i] });
    return { timescale: A.timescale, samples, stsd: info.m.slice(A.stsd.start, A.stsd.end) };
  }

  /* ---------- Recodificación ---------- */
  async function encodeVideo(info, pl, file, onP, signal) {
    if (typeof VideoDecoder === 'undefined' || typeof VideoEncoder === 'undefined' || typeof EncodedVideoChunk === 'undefined') throw new Error('Este navegador no tiene WebCodecs');
    const V = info.V, dcfg = { codec: info.codec, codedWidth: info.cw, codedHeight: info.ch }; if (info.desc) dcfg.description = info.desc;
    const ds = await VideoDecoder.isConfigSupported(dcfg).catch(() => ({ supported: false }));
    if (!ds.supported) throw new Error('El dispositivo no puede decodificar este vídeo (' + info.codec + ')');
    // codec de salida: H.264 si se puede; si no, el mismo que el original (solo VP9/AV1)
    const outs = [];
    const base = { width: pl.outW, height: pl.outH, bitrate: pl.target, framerate: Math.round(pl.fps), latencyMode: 'quality', bitrateMode: 'variable' };
    for (const c of ['avc1.4d0028', 'avc1.64001f', 'avc1.42001f']) outs.push(Object.assign({ codec: c, avc: { format: 'avc' } }, base));
    if (info.type === 'vp09') outs.push(Object.assign({ codec: 'vp09.00.40.08' }, base));
    if (info.type === 'av01') outs.push(Object.assign({ codec: 'av01.0.08M.08' }, base));
    let ecfg = null; for (const c of outs) { const r = await VideoEncoder.isConfigSupported(c).catch(() => ({ supported: false })); if (r.supported) { ecfg = Object.assign({}, c); break; } }
    if (!ecfg) throw new Error('El dispositivo no puede codificar vídeo con un códec compatible');
    const isAvc = ecfg.codec.startsWith('avc1');
    const frames = [], rd = windowReader(file); let encDesc = null, err = null, lastPts = -1, bytes = 0, fed = 0, outN = 0;
    const enc = new VideoEncoder({
      output: (ch, meta) => {
        if (meta && meta.decoderConfig && meta.decoderConfig.description && !encDesc) encDesc = new Uint8Array(meta.decoderConfig.description.buffer ? meta.decoderConfig.description : meta.decoderConfig.description).slice();
        if (ch.timestamp <= lastPts) { err = err || new Error('El codificador reordenó fotogramas (B-frames)'); return; }
        lastPts = ch.timestamp; const d = new Uint8Array(ch.byteLength); ch.copyTo(d); bytes += d.length; frames.push({ data: d, pts: ch.timestamp, key: ch.type === 'key' });
      },
      error: (e) => { err = err || e; }
    });
    enc.configure(ecfg);
    let cv = null, cx = null;
    if (pl.scaled) { cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(pl.outW, pl.outH) : Object.assign(document.createElement('canvas'), { width: pl.outW, height: pl.outH }); cx = cv.getContext('2d', { alpha: false }); }
    const keyEvery = Math.max(1, Math.round(pl.fps * pl.o.keyEverySec)); let nextKeep = 0; const step = 1e6 / pl.fps;
    const dec = new VideoDecoder({
      output: (f) => {
        try {
          if (err) return;
          if (pl.drop && f.timestamp < nextKeep - step * 0.5) return; nextKeep = Math.max(nextKeep, f.timestamp) + step;
          let src = f, tmp = null;
          if (pl.scaled) { cx.drawImage(f, 0, 0, pl.outW, pl.outH); tmp = new VideoFrame(cv, { timestamp: f.timestamp, duration: f.duration || undefined }); src = tmp; }
          enc.encode(src, { keyFrame: outN % keyEvery === 0 }); outN++;
          if (tmp) tmp.close();
        } catch (e) { err = err || e; } finally { f.close(); }
      },
      error: (e) => { err = err || e; }
    });
    dec.configure(dcfg);
    const t0 = Date.now(); let proj = false;
    for (let i = 0; i < V.n; i++) {
      if (signal && signal.aborted) { try { dec.close(); enc.close(); } catch (e) { /* nada */ } throw new Error('Optimización cancelada'); }
      if (err) break;
      while ((dec.decodeQueueSize > 10 || enc.encodeQueueSize > 10) && !err) await sleep(3);
      const data = await rd(V.offset[i], V.size[i]);
      dec.decode(new EncodedVideoChunk({ type: V.sync[i] ? 'key' : 'delta', timestamp: Math.round(((V.dts[i] + V.cts[i]) / V.timescale) * 1e6), data }));
      fed = i + 1;
      if (fed % 15 === 0) {
        onP(fed / V.n);
        if (!proj && fed / V.n > 0.12 && fed > 90) {   // proyección temprana: si no va a ahorrar, se corta pronto y se ahorra el tiempo
          proj = true; const est = (bytes / (fed / V.n)) + info.A_bytes; if (est > file.size * (1 - pl.o.minSaving) || bytes > pl.o.maxOutBytes) throw new Error('No ahorraría espacio');
        }
        if (bytes > pl.o.maxOutBytes) throw new Error('El resultado sería demasiado grande');
      }
    }
    if (!err) { await dec.flush(); await enc.flush(); }
    try { dec.close(); enc.close(); } catch (e) { /* nada */ }
    if (err) throw err;
    if (!frames.length) throw new Error('No salió ningún fotograma');
    return { frames, desc: encDesc, codec: ecfg.codec, isAvc };
  }

  /* ---------- API ---------- */
  /* optimize(file, {onProgress(0..1), signal, only:'check'}) → { file, optimized, reason, before, after, ms } */
  async function optimize(file, opts) {
    opts = opts || {}; const t0 = Date.now(), res = { file, optimized: false, reason: '', before: file.size, after: file.size, ms: 0 };
    const fin = (reason) => { res.reason = reason; res.ms = Date.now() - t0; return res; };
    try {
      if (!/mp4|quicktime|m4v/i.test(file.type || '') && !/\.(mp4|mov|m4v)$/i.test(file.name || '')) return fin('formato no soportado para optimizar');
      const info = await probe(file); info.A_bytes = info.A ? info.A.size.reduce((a, b) => a + b, 0) : 0;
      if (info.dur > 30 * 60) return fin('demasiado largo');
      const pl = plan(info, file.size, opts.plan); if (pl.skip) return fin(pl.skip);
      if (opts.only === 'check') return fin('se puede optimizar');
      const onP = (x) => { if (opts.onProgress) opts.onProgress(Math.min(0.97, 0.02 + x * 0.95)); };
      if (opts.onProgress) opts.onProgress(0.01);
      const audio = await readAudio(info, file); if (opts.onProgress) opts.onProgress(0.02);
      const enc = await encodeVideo(info, pl, file, onP, opts.signal);
      // pts → dts en escala 90000 (sin B-frames: orden de codificación = orden de presentación); se parte de 0 como hacen los reproductores con la lista de edición
      const TS = 90000, p0 = enc.frames[0].pts;
      const vs = enc.frames.map((f) => ({ data: f.data, dts: Math.round(((f.pts - p0) * TS) / 1e6), key: f.key }));
      for (let i = 1; i < vs.length; i++) if (vs[i].dts <= vs[i - 1].dts) vs[i].dts = vs[i - 1].dts + 1;
      let cfgBox, type;
      if (enc.isAvc) { if (!enc.desc) throw new Error('El codificador no dio la configuración avcC'); cfgBox = seg()._i.mk('avcC', enc.desc); type = 'avc1'; }
      else if (enc.codec.startsWith('vp09')) { cfgBox = seg()._i.mk('vpcC', vpcC(enc.codec)); type = 'vp09'; }
      else { if (!enc.desc) throw new Error('Falta la configuración av1C'); cfgBox = seg()._i.mk('av1C', enc.desc); type = 'av01'; }
      const k = pl.outW / info.cw, kh = pl.outH / info.ch;
      const out = buildMp4({ timescale: TS, samples: vs, entry: videoEntry(type, pl.outW, pl.outH, cfgBox), width: info.dispW / 65536 * k, height: info.dispH / 65536 * kh, matrix: info.matrix }, audio);
      if (out.size > file.size * (1 - pl.o.minSaving)) return fin('el resultado no ahorra al menos ' + Math.round(pl.o.minSaving * 100) + ' %: se sube el original');
      if (Math.abs(out.dur - info.dur) > Math.max(1.5, info.dur * 0.03)) return fin('la duración no coincide: se sube el original');
      const name = (file.name || 'video').replace(/\.[^.]+$/, '') + '-opt.mp4';
      const blob = new Blob(out.parts, { type: 'video/mp4' }), f2 = typeof File !== 'undefined' ? new File([blob], name, { type: 'video/mp4', lastModified: file.lastModified }) : blob;
      // comprobación final: el MP4 nuevo se puede leer con el mismo lector que usará la subida, y trae el mismo número de fotogramas que se escribieron
      const chk = await probe(f2); if (chk.V.n !== vs.length || Math.abs(chk.dur - info.dur) > Math.max(1.5, info.dur * 0.03)) return fin('el vídeo nuevo no pasó la comprobación: se sube el original');
      res.file = f2; res.optimized = true; res.after = f2.size; res.codec = enc.codec; res.size = pl.outW + 'x' + pl.outH; res.bps = pl.target;
      if (opts.onProgress) opts.onProgress(1); return fin('');
    } catch (e) { return fin(e && e.message ? e.message : String(e)); }
  }
  return { optimize, probe, plan, buildMp4, windowReader, CFG };
});
