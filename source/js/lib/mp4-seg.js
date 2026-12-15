/* =====================================================
   mp4-seg.js — Cortador de vídeos MP4/MOV en SEGMENTOS reproducibles (v51). Código propio, sin librerías.
   Para qué: el plan gratis de Supabase admite 50 MB POR ARCHIVO. Un reel largo o en 4K pesa más. Aquí el vídeo NO se recodifica (cero pérdida
   de calidad y casi instantáneo): se LEE su tabla de muestras (moov) y se reempaqueta en MP4 fragmentado (fMP4: init + moof/mdat de ~4 s, siempre
   empezando en fotograma clave). Los segmentos se agrupan en PARTES de ≤ 44 MB (cada una es un archivo normal de Storage) y un pequeño índice
   (`seg`) queda en el JSON `media` de la publicación. El reproductor (seg-player.js) pide cada segmento con Range y los une con MediaSource.
   Cada parte empieza con una caja `ftyp` (para pasar media-guard, que mira los primeros bytes) y la parte 0 es un fMP4 válido por sí sola
   (reproduce los primeros ~2 min en cualquier <video>): sirve de respaldo.
   Memoria: nunca se carga el archivo; se lee un segmento a la vez con File.slice (un vídeo de 2 GB usa ~50 MB de memoria).
   Soporta: H.264/H.265/VP9/AV1 + AAC/Opus/MP3 (la descripción de muestras se copia tal cual). No soporta: ya fragmentado, WebM/MKV, varias pistas de
   vídeo (usa la primera), `stz2`. Si algo no se puede cortar, canSegment() lo dice con el motivo y la app avisa.
   Se usa en el navegador (window.SvSeg) y en Node (module.exports) — así se prueba con ffprobe sin navegador.
   ===================================================== */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.SvSeg = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const MB = 1048576;
  const DEFAULTS = { maxPart: 44 * MB, targetSec: 4, maxSeconds: 8 * 60 + 5, maxBytes: 600 * MB };

  /* ---------- Lectura: File (navegador) o ruta (Node) con la misma forma ---------- */
  function readerOfFile(file) {
    return { size: file.size, read: async (a, b) => new Uint8Array(await file.slice(a, Math.min(b, file.size)).arrayBuffer()) };
  }
  const u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  const i32 = (b, o) => (b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3];
  const u64 = (b, o) => u32(b, o) * 4294967296 + u32(b, o + 4);
  const u16 = (b, o) => (b[o] << 8) | b[o + 1];
  const fourcc = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);

  /* ---------- Cajas ---------- */
  function boxes(buf, start, end) {   // recorre las cajas de un Uint8Array
    const out = []; let o = start || 0; end = end == null ? buf.length : end;
    while (o + 8 <= end) {
      let size = u32(buf, o), hdr = 8; const type = fourcc(buf, o + 4);
      if (size === 1) { size = u64(buf, o + 8); hdr = 16; } else if (size === 0) size = end - o;
      if (size < hdr || o + size > end) break;
      out.push({ type, start: o, hdr, end: o + size }); o += size;
    }
    return out;
  }
  const child = (buf, bx, type) => boxes(buf, bx.start + bx.hdr, bx.end).find((x) => x.type === type);
  const children = (buf, bx, type) => boxes(buf, bx.start + bx.hdr, bx.end).filter((x) => x.type === type);
  function mk(type, ...parts) {   // construye una caja
    let len = 8; for (const p of parts) len += p.length;
    const o = new Uint8Array(len); o[0] = len >>> 24; o[1] = (len >>> 16) & 255; o[2] = (len >>> 8) & 255; o[3] = len & 255;
    for (let i = 0; i < 4; i++) o[4 + i] = type.charCodeAt(i);
    let p = 8; for (const x of parts) { o.set(x, p); p += x.length; }
    return o;
  }
  const be32 = (n) => Uint8Array.of(n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
  const be64 = (n) => { const hi = Math.floor(n / 4294967296), lo = n >>> 0; return Uint8Array.of(...be32(hi), ...be32(lo)); };
  const cat = (...a) => { let n = 0; for (const x of a) n += x.length; const o = new Uint8Array(n); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };

  /* ---------- Análisis del moov ---------- */
  async function findMoov(rd) {
    let o = 0; let moov = null, hasMoof = false, ftyp = null;
    while (o + 8 <= rd.size) {
      const h = await rd.read(o, o + 16);
      let size = u32(h, 0), hdr = 8; const type = fourcc(h, 4);
      if (size === 1) { size = u64(h, 8); hdr = 16; } else if (size === 0) size = rd.size - o;
      if (size < hdr) throw new Error('Archivo MP4 dañado');
      if (type === 'ftyp' && !ftyp) ftyp = fourcc(h, 8);
      if (type === 'moov') moov = { start: o, size };
      if (type === 'moof') hasMoof = true;
      o += size;
    }
    if (!moov) throw new Error('No es un MP4/MOV válido (no tiene «moov»)');
    if (hasMoof) throw new Error('El vídeo ya viene fragmentado');
    if (moov.size > 64 * MB) throw new Error('La tabla del vídeo es demasiado grande');
    return { moov: await rd.read(moov.start, moov.start + moov.size), brand: ftyp };
  }

  function parseTrack(m, trak) {
    const tkhd = child(m, trak, 'tkhd'), mdia = child(m, trak, 'mdia'); if (!tkhd || !mdia) return null;
    const mdhd = child(m, mdia, 'mdhd'), hdlr = child(m, mdia, 'hdlr'), minf = child(m, mdia, 'minf'); if (!mdhd || !hdlr || !minf) return null;
    const stbl = child(m, minf, 'stbl'); if (!stbl) return null;
    const kind = fourcc(m, hdlr.start + hdlr.hdr + 8);
    const tv = m[tkhd.start + tkhd.hdr];
    const id = u32(m, tkhd.start + tkhd.hdr + (tv === 1 ? 20 : 12));
    const mv = m[mdhd.start + mdhd.hdr];
    const timescale = u32(m, mdhd.start + mdhd.hdr + (mv === 1 ? 20 : 12));
    const sb = (t) => child(m, stbl, t);
    const stsd = sb('stsd'), stts = sb('stts'), stsc = sb('stsc'), stsz = sb('stsz'), stco = sb('stco') || sb('co64'), ctts = sb('ctts'), stss = sb('stss');
    if (!stsd || !stts || !stsc || !stsz || !stco) return null;
    if (sb('stz2')) throw new Error('Tabla de tamaños compacta (stz2) no soportada');
    const co64 = stco.type === 'co64';
    const T = { id, kind, timescale, m, trak, tkhd, mdhd, hdlr, minf, stbl, stsd };
    // tamaños
    const sz = stsz.start + stsz.hdr + 4, fixed = u32(m, sz), n = u32(m, sz + 4);
    const size = new Uint32Array(n);
    for (let i = 0; i < n; i++) size[i] = fixed || u32(m, sz + 8 + i * 4);
    // duraciones → DTS
    const dts = new Float64Array(n + 1); const tt = stts.start + stts.hdr + 4, ne = u32(m, tt); let k = 0, t = 0;
    for (let e = 0; e < ne; e++) { const c = u32(m, tt + 4 + e * 8), d = u32(m, tt + 8 + e * 8); for (let j = 0; j < c && k < n; j++) { dts[k++] = t; t += d; } }
    while (k < n) dts[k++] = t; dts[n] = t;
    // desfase de composición (B-frames)
    const cts = new Int32Array(n);
    if (ctts) { const ct = ctts.start + ctts.hdr + 4, cn = u32(m, ct); let q = 0; for (let e = 0; e < cn; e++) { const c = u32(m, ct + 4 + e * 8), v = i32(m, ct + 8 + e * 8); for (let j = 0; j < c && q < n; j++) cts[q++] = v; } }
    // sincronía
    const sync = new Uint8Array(n);
    if (stss) { const ss = stss.start + stss.hdr + 4, sn = u32(m, ss); for (let e = 0; e < sn; e++) { const x = u32(m, ss + 4 + e * 4) - 1; if (x >= 0 && x < n) sync[x] = 1; } } else sync.fill(1);
    // posiciones: chunk → muestras
    const offset = new Float64Array(n);
    const cs = stco.start + stco.hdr + 4, cn = u32(m, cs), sc = stsc.start + stsc.hdr + 4, scn = u32(m, sc);
    let si = 0;
    for (let e = 0; e < scn; e++) {
      const first = u32(m, sc + 4 + e * 12), per = u32(m, sc + 8 + e * 12), last = e + 1 < scn ? u32(m, sc + 4 + (e + 1) * 12) : cn + 1;
      for (let c = first; c < last && c <= cn; c++) {
        let off = co64 ? u64(m, cs + 4 + (c - 1) * 8) : u32(m, cs + 4 + (c - 1) * 4);
        for (let j = 0; j < per && si < n; j++) { offset[si] = off; off += size[si]; si++; }
      }
    }
    Object.assign(T, { n, size, dts, cts, sync, offset, entry: boxes(m, stsd.start + stsd.hdr + 8, stsd.end)[0] });
    return T;
  }

  /* ---------- Cadena de códec (para MediaSource.isTypeSupported) ---------- */
  function codecString(T) {
    const m = T.m, e = T.entry; if (!e) return null; const t = e.type;
    let skip = 78;   // cabecera fija de VisualSampleEntry
    if (T.kind === 'soun') { const ver = u16(m, e.start + e.hdr + 8); skip = ver === 1 ? 44 : ver === 2 ? 64 : 28; }   // AudioSampleEntry (QuickTime v1/v2 añaden campos)
    const cfg = boxes(m, e.start + e.hdr + skip, e.end);
    const find = (x) => cfg.find((c) => c.type === x);
    const hx = (n, w) => n.toString(16).toUpperCase().padStart(w || 2, '0');
    if (t === 'avc1' || t === 'avc3') { const c = find('avcC'); if (!c) return null; const p = c.start + c.hdr; return t + '.' + hx(m[p + 1]) + hx(m[p + 2]) + hx(m[p + 3]); }
    if (t === 'hvc1' || t === 'hev1') {
      const c = find('hvcC'); if (!c) return null; const p = c.start + c.hdr;
      const space = ['', 'A', 'B', 'C'][m[p + 1] >> 6], tier = (m[p + 1] >> 5) & 1 ? 'H' : 'L', prof = m[p + 1] & 31;
      let compat = u32(m, p + 2), rev = 0; for (let i = 0; i < 32; i++) { rev = (rev << 1) | (compat & 1); compat >>>= 1; } rev >>>= 0;
      const cons = []; for (let i = 0; i < 6; i++) cons.push(m[p + 6 + i]); while (cons.length > 1 && cons[cons.length - 1] === 0) cons.pop();
      return t + '.' + space + prof + '.' + rev.toString(16).toUpperCase() + '.' + tier + m[p + 12] + '.' + cons.map((x) => hx(x)).join('.');
    }
    if (t === 'vp09') { const c = find('vpcC'); if (!c) return null; const p = c.start + c.hdr + 4; return 'vp09.' + String(m[p]).padStart(2, '0') + '.' + String(m[p + 1]).padStart(2, '0') + '.' + String(m[p + 2] >> 4).padStart(2, '0'); }
    if (t === 'av01') { const c = find('av1C'); if (!c) return null; const p = c.start + c.hdr; const prof = m[p + 1] >> 5, lvl = m[p + 1] & 31, tierH = (m[p + 2] >> 7) & 1, hb = (m[p + 2] >> 6) & 1, tw = (m[p + 2] >> 5) & 1; return 'av01.' + prof + '.' + String(lvl).padStart(2, '0') + (tierH ? 'H' : 'M') + '.' + (tw ? '12' : hb ? '10' : '08'); }
    if (t === 'mp4a') {
      const es = find('esds'); if (!es) return null; let p = es.start + es.hdr + 4; const end = es.end; let oti = 0x40, aot = 2;
      const len = () => { let l = 0; for (let i = 0; i < 4; i++) { const x = m[p++]; l = (l << 7) | (x & 127); if (!(x & 128)) break; } return l; };
      while (p < end) {
        const tag = m[p++]; const l = len();
        if (tag === 3) p += 3; else if (tag === 4) { oti = m[p]; p += 13; } else if (tag === 5) { aot = m[p] >> 3; break; } else p += l;
      }
      if (oti === 0x6b || oti === 0x69) return 'mp3'; return 'mp4a.' + hx(oti).toLowerCase() + '.' + aot;
    }
    if (t === 'Opus') return 'opus';
    if (t === 'fLaC') return 'flac';
    return null;
  }

  /* ---------- Init segment (ftyp + moov vacío con mvex) ---------- */
  function buildInit(tracks) {
    const moovKids = [];
    let maxId = 0;
    const mvhd = new Uint8Array(100);   // mvhd v0 (108 con cabecera)
    mvhd.set(be32(0), 0); mvhd.set(be32(0), 4); mvhd.set(be32(0), 8); mvhd.set(be32(1000), 12); mvhd.set(be32(0), 16);
    mvhd.set(be32(0x00010000), 20); mvhd[24] = 1; /* volume 1.0 */
    mvhd.set(be32(0x00010000), 36); mvhd.set(be32(0x00010000), 52); mvhd.set(be32(0x40000000), 68);
    for (const T of tracks) maxId = Math.max(maxId, T.id);
    mvhd.set(be32(maxId + 1), 96);
    moovKids.push(mk('mvhd', mvhd));
    for (const T of tracks) {
      const m = T.m;
      const tkhd = patchBox(m, T.tkhd, 'tkhd'), mdhd = patchBox(m, T.mdhd, 'mdhd');
      const hdlr = m.slice(T.hdlr.start, T.hdlr.end);
      const mediaHdr = child(m, T.minf, T.kind === 'vide' ? 'vmhd' : 'smhd'); const dinf = child(m, T.minf, 'dinf');
      const full = (t) => mk(t, be32(0), be32(0));
      const stbl = mk('stbl', m.slice(T.stsd.start, T.stsd.end), full('stts'), full('stsc'), mk('stsz', be32(0), be32(0), be32(0)), full('stco'));
      const minf = mk('minf', mediaHdr ? m.slice(mediaHdr.start, mediaHdr.end) : new Uint8Array(0), dinf ? m.slice(dinf.start, dinf.end) : new Uint8Array(0), stbl);
      moovKids.push(mk('trak', tkhd, mk('mdia', mdhd, hdlr, minf)));
    }
    const trex = tracks.map((T) => mk('trex', be32(0), be32(T.id), be32(1), be32(0), be32(0), be32(0)));
    moovKids.push(mk('mvex', ...trex));
    const ftyp = mk('ftyp', new TextEncoder().encode('isom'), be32(512), new TextEncoder().encode('isomiso6iso5mp41'));
    return cat(ftyp, mk('moov', ...moovKids));
  }
  function patchBox(m, bx, type) {   // copia tkhd/mdhd con la duración a 0 y, en tkhd, habilitada+en película
    const b = m.slice(bx.start, bx.end); const h = bx.hdr, v = b[h];
    if (type === 'tkhd') { const durOff = h + 4 + (v === 1 ? 8 + 8 + 4 + 4 : 4 + 4 + 4 + 4); for (let i = 0; i < (v === 1 ? 8 : 4); i++) b[durOff + i] = 0; b[h + 3] = 3; }
    else { const durOff = h + 4 + (v === 1 ? 8 + 8 + 4 : 4 + 4 + 4); for (let i = 0; i < (v === 1 ? 8 : 4); i++) b[durOff + i] = 0; }
    return b;
  }

  /* ---------- Plan de segmentos ---------- */
  function bsearch(arr, n, x) { let lo = 0, hi = n; while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid] < x) lo = mid + 1; else hi = mid; } return lo; }   // primer índice con arr[i] ≥ x

  async function analyze(file, opts) {
    const o = Object.assign({}, DEFAULTS, opts || {});
    const rd = file && typeof file.read === 'function' ? file : readerOfFile(file);
    if (rd.size > o.maxBytes) throw new Error('El vídeo pesa ' + (rd.size / MB).toFixed(0) + ' MB; el máximo es ' + (o.maxBytes / MB).toFixed(0) + ' MB');
    const { moov } = await findMoov(rd);
    const trs = boxes(moov, 0, moov.length)[0]; const kids = children(moov, trs, 'trak');
    const all = kids.map((k) => parseTrack(moov, k)).filter(Boolean);
    const V = all.find((t) => t.kind === 'vide'), A = all.find((t) => t.kind === 'soun');
    if (!V) throw new Error('El archivo no tiene pista de vídeo');
    const used = A ? [V, A] : [V];
    const cV = codecString(V), cA = A ? codecString(A) : null;
    if (!cV || (A && !cA)) throw new Error('Códec no reconocido (' + (V.entry ? V.entry.type : '?') + (A && A.entry ? ' / ' + A.entry.type : '') + ')');
    const dur = V.dts[V.n] / V.timescale;
    if (dur > o.maxSeconds) throw new Error('El vídeo dura ' + Math.round(dur / 60 * 10) / 10 + ' min; el máximo para un reel es 8 min');
    const mime = 'video/mp4; codecs="' + cV + (cA ? ',' + cA : '') + '"';
    // límites de segmento: fotogramas clave separados ≥ targetSec
    const starts = [0]; let lastT = 0;
    for (let i = 1; i < V.n; i++) if (V.sync[i]) { const t = V.dts[i] / V.timescale; if (t - lastT >= o.targetSec) { starts.push(i); lastT = t; } }
    if (!V.sync[0]) throw new Error('El vídeo no empieza en un fotograma clave');
    const segs = [];
    for (let s = 0; s < starts.length; s++) {
      const v0 = starts[s], v1 = s + 1 < starts.length ? starts[s + 1] : V.n;
      const t0 = V.dts[v0] / V.timescale, t1 = v1 >= V.n ? dur : V.dts[v1] / V.timescale;
      let a0 = 0, a1 = 0;
      if (A) {
        const at = (i) => A.dts[i] / A.timescale;
        const lo = s === 0 ? 0 : bsearchT(A, t0), hi = v1 >= V.n ? A.n : bsearchT(A, t1);
        a0 = lo; a1 = hi;
        void at;
      }
      segs.push({ v0, v1, a0, a1, t0, t1 });
    }
    // tamaño exacto de cada segmento (moof + mdat) sin leer datos
    const init = buildInit(used);
    for (const g of segs) { g.bytes = segSize(g, V, A); }
    return { rd, o, V, A, used, mime, dur, init, segs };
  }
  function bsearchT(T, t) { let lo = 0, hi = T.n; while (lo < hi) { const mid = (lo + hi) >> 1; if (T.dts[mid] / T.timescale < t - 1e-9) lo = mid + 1; else hi = mid; } return lo; }
  const TRUN_FIXED = 8 + 4 + 4 + 4;   // cabecera + ver/flags + nº muestras + data_offset
  function trafSize(n) { return 8 + (8 + 4 + 4) /*tfhd: ver/flags+id*/ + (8 + 4 + 8) /*tfdt v1*/ + TRUN_FIXED + n * 16; }
  function segSize(g, V, A) {
    const nv = g.v1 - g.v0, na = g.a1 - g.a0; let moof = 8 + 16 /*mfhd*/ + trafSize(nv) + (na ? trafSize(na) : 0);
    let data = 0; for (let i = g.v0; i < g.v1; i++) data += V.size[i]; if (na) for (let i = g.a0; i < g.a1; i++) data += A.size[i];
    return moof + 8 + data;
  }

  async function readSamples(rd, T, i0, i1) {   // los bytes de las muestras [i0,i1) en un único Uint8Array contiguo
    if (i1 <= i0) return { buf: new Uint8Array(0) };
    let a = Infinity, b = 0; for (let i = i0; i < i1; i++) { if (T.offset[i] < a) a = T.offset[i]; const e = T.offset[i] + T.size[i]; if (e > b) b = e; }
    const span = await rd.read(a, b); const total = (() => { let s = 0; for (let i = i0; i < i1; i++) s += T.size[i]; return s; })();
    const out = new Uint8Array(total); let p = 0;
    for (let i = i0; i < i1; i++) { out.set(span.subarray(T.offset[i] - a, T.offset[i] - a + T.size[i]), p); p += T.size[i]; }
    return { buf: out };
  }
  function traf(T, id, first, n, baseDts, dataOffset, isVideo) {
    const tfhd = mk('tfhd', be32(0x020000), be32(T.id));
    const tfdt = mk('tfdt', be32(0x01000000), be64(baseDts));
    const t = new Uint8Array(TRUN_FIXED - 8 + n * 16); const dv = new DataView(t.buffer);
    dv.setUint32(0, 0x01000f01 /* v1, data-offset|dur|size|flags|cts */); dv.setUint32(4, n); dv.setInt32(8, dataOffset);
    for (let k = 0; k < n; k++) {
      const i = first + k, d = T.dts[i + 1] - T.dts[i], p = 12 + k * 16;
      dv.setUint32(p, d); dv.setUint32(p + 4, T.size[i]);
      dv.setUint32(p + 8, T.sync[i] || !isVideo ? 0x02000000 : 0x01010000); dv.setInt32(p + 12, T.cts[i]);
    }
    return mk('traf', tfhd, tfdt, mk('trun', t));
  }
  async function buildSegment(plan, idx) {
    const { rd, V, A } = plan, g = plan.segs[idx];
    const nv = g.v1 - g.v0, na = g.a1 - g.a0;
    const moofSize = 8 + 16 + trafSize(nv) + (na ? trafSize(na) : 0);
    const vdata = await readSamples(rd, V, g.v0, g.v1), adata = na ? await readSamples(rd, A, g.a0, g.a1) : { buf: new Uint8Array(0) };
    const trafs = [traf(V, 1, g.v0, nv, V.dts[g.v0], moofSize + 8, true)];
    if (na) trafs.push(traf(A, 2, g.a0, na, A.dts[g.a0], moofSize + 8 + vdata.buf.length, false));
    const moof = mk('moof', mk('mfhd', be32(0), be32(idx + 1)), ...trafs);
    if (moof.length !== moofSize) throw new Error('Error interno: tamaño de moof');
    const mdat = new Uint8Array(8 + vdata.buf.length + adata.buf.length); mdat.set(be32(mdat.length), 0); mdat.set([0x6d, 0x64, 0x61, 0x74], 4); mdat.set(vdata.buf, 8); mdat.set(adata.buf, 8 + vdata.buf.length);
    return cat(moof, mdat);
  }

  /* ---------- Reparto en partes + índice ---------- */
  const PART_HEAD = new Uint8Array([0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0]);   // «ftyp isom»: lo que media-guard exige en los primeros bytes
  function layout(plan) {
    const max = plan.o.maxPart, parts = [{ head: 0, size: 0, items: [] }]; const idx = { init: null, s: [] };
    const p0 = parts[0]; p0.size = plan.init.length; p0.items.push({ init: true }); idx.init = [0, 0, plan.init.length];
    plan.segs.forEach((g, i) => {
      let p = parts[parts.length - 1];
      if (p.size + g.bytes > max) { if (g.bytes + PART_HEAD.length > max) throw new Error('Un segmento de ' + (g.bytes / MB).toFixed(0) + ' MB no cabe en una parte (el vídeo tiene fotogramas clave muy separados)'); p = { size: PART_HEAD.length, items: [], head: 1 }; parts.push(p); }
      idx.s.push([Math.round(g.t0 * 1000), parts.length - 1, p.size, g.bytes]);
      p.items.push({ seg: i }); p.size += g.bytes;
    });
    return { parts, idx };
  }
  async function buildPart(plan, lay, n) {
    const p = lay.parts[n], chunks = [];
    if (p.head) chunks.push(PART_HEAD);
    for (const it of p.items) chunks.push(it.init ? plan.init : await buildSegment(plan, it.seg));
    return chunks;
  }

  /* API pública */
  async function canSegment(file, opts) {
    try { const p = await analyze(file, opts); const ok = typeof MediaSource === 'undefined' ? null : (MediaSource.isTypeSupported ? MediaSource.isTypeSupported(p.mime) : null); return { ok: true, playableHere: ok !== false, mime: p.mime, dur: p.dur, segments: p.segs.length, reason: ok === false ? 'Este dispositivo no podría reproducir el códec (' + p.mime + ') pero se puede subir igual' : '' }; }   // partir NO decodifica: subir no depende de que ESTE dispositivo reproduzca el códec
    catch (e) { return { ok: false, reason: e.message }; }
  }
  /* publish: upload(Blob-o-File, n) debe devolver la URL pública de esa parte. Devuelve { url0, seg } */
  async function publish(file, opts) {
    const o = Object.assign({}, DEFAULTS, opts || {}); if (typeof o.upload !== 'function') throw new Error('Falta upload()');
    const plan = await analyze(file, o), lay = layout(plan), urls = [];
    const total = lay.parts.reduce((s, p) => s + p.size, 0); let done = 0;
    for (let n = 0; n < lay.parts.length; n++) {
      if (o.signal && o.signal.aborted) throw new Error('Subida cancelada');
      const chunks = await buildPart(plan, lay, n);
      const blob = typeof Blob !== 'undefined' ? new Blob(chunks, { type: 'video/mp4' }) : Buffer.concat(chunks);
      const f = typeof File !== 'undefined' ? new File([blob], 'parte' + n + '.mp4', { type: 'video/mp4' }) : blob;
      urls.push(await o.upload(f, n, lay.parts.length));
      done += lay.parts[n].size; if (o.onProgress) o.onProgress(done / total, n + 1, lay.parts.length);
    }
    return { url0: urls[0], seg: { v: 1, m: plan.mime, d: Math.round(plan.dur * 100) / 100, p: urls, i: lay.idx.init, s: lay.idx.s } };
  }
  return { analyze, layout, buildPart, buildSegment, canSegment, publish, DEFAULTS, MB, _boxes: boxes,
    _i: { readerOfFile, findMoov, parseTrack, boxes, child, children, mk, cat, codecString, u32, u16, fourcc } };   // v52: los usa vid-opt.js (optimizador)
});
