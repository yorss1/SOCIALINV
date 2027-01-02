/* =====================================================
   45 — EFECTOS DE CARA (AR) y creador de efectos (v80)
   · Seguimiento de cara EN EL TELÉFONO (MediaPipe Face Landmarker, gratis): la imagen de tu cámara nunca sale del dispositivo para esto.
     Los archivos de MediaPipe NO vienen en el proyecto (pesan ~14 MB): `python3 scripts/descargar_mediapipe.py` los guarda en source/vendor/mediapipe/.
     Sin ellos, los efectos de cara no se anclan (se avisa), pero los de pantalla y los filtros de color siguen funcionando.
   · Un EFECTO es un JSON pequeño: capas (emoji, imagen propia, forma o «piel»/tinte de personaje) ancladas a la cara (frente, ojos, nariz, boca, barbilla, mejillas, cabeza, cara entera o pantalla).
   · `svAR.Processor` dibuja la cámara + el efecto en un canvas y entrega su captureStream: lo usan las llamadas y las salas (la otra persona ve el efecto).
   · Efectos propios: se crean en el Estudio y se guardan SOLO en este dispositivo (localStorage). Una imagen propia se reduce y se valida; no se sube a ningún servidor.
   · Pruebas: `window.__svFakeFace` (objeto o función) sustituye al rastreador real con una cara sintética.
   ===================================================== */
(function () {
  'use strict';
  const toast = (t) => { if (window.SvSync && SvSync.toast) SvSync.toast(t); else if (typeof showAppToast === 'function') showAppToast(escapeHtml(String(t))); };
  const esc = (s) => escapeHtml(String(s == null ? '' : s));
  const KEY = 'socialinv_fx_v1', MAX_CUSTOM = 12, MAX_LAYERS = 8;
  const ANCHORS = { frente: 'Frente', cabeza: 'Sobre la cabeza', ojos: 'Ojos', nariz: 'Nariz', boca: 'Boca', barbilla: 'Barbilla', mejillas: 'Mejillas', cara: 'Cara entera', pantalla: 'Pantalla' };
  const SHAPES = { gafas: 'Gafas', orejasgato: 'Orejas de gato', orejasconejo: 'Orejas de conejo', corona: 'Corona', aureola: 'Aureola', cuernos: 'Cuernos', rubor: 'Rubor', pecas: 'Pecas', narizperro: 'Nariz de perro', bigote: 'Bigote', antenas: 'Antenas', bigotesgato: 'Bigotes de gato', narizpayaso: 'Nariz de payaso', cicatriz: 'Cicatriz' };
  const COLOR = /^#[0-9a-fA-F]{6}$/, IMG = /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/=]+$/;
  const num = (v, lo, hi, d) => { v = Number(v); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };

  /* ---------- Efectos incluidos (todo dibujado con formas: sin imágenes de terceros) ---------- */
  const L = (o) => Object.assign({ type: 'shape', anchor: 'frente', dx: 0, dy: 0, w: 1, rot: 0, alpha: 1, follow: true, react: '', color: '#222222' }, o);
  const BUILTIN = [
    { id: 'b-gafas', name: 'Gafas', icon: '🕶️', layers: [L({ shape: 'gafas', anchor: 'ojos', w: 1.05, color: '#111111' })] },
    { id: 'b-gato', name: 'Gatito', icon: '🐱', layers: [L({ shape: 'orejasgato', anchor: 'cabeza', w: 1.1, color: '#2b2b2b' }), L({ shape: 'narizperro', anchor: 'nariz', w: .22, color: '#f48fb1' }), L({ shape: 'bigotesgato', anchor: 'mejillas', w: 1.15, color: '#ffffff' })] },
    { id: 'b-conejo', name: 'Conejito', icon: '🐰', layers: [L({ shape: 'orejasconejo', anchor: 'cabeza', w: 1, color: '#f5f5f5' }), L({ shape: 'rubor', anchor: 'nariz', dy: .08, w: .9, color: '#ff8fa3' })] },
    { id: 'b-corona', name: 'Corona', icon: '👑', layers: [L({ shape: 'corona', anchor: 'cabeza', w: .9, color: '#f5c518' })] },
    { id: 'b-angel', name: 'Ángel', icon: '😇', layers: [L({ shape: 'aureola', anchor: 'cabeza', w: .75, color: '#ffe066' }), L({ shape: 'rubor', anchor: 'nariz', dy: .08, w: .9, color: '#ff9eb5' })] },
    { id: 'b-diablo', name: 'Diablillo', icon: '😈', layers: [L({ type: 'piel', anchor: 'cara', w: 1, color: '#e53935', alpha: .22 }), L({ shape: 'cuernos', anchor: 'cabeza', w: .9, color: '#c62828' })] },
    { id: 'b-robot', name: 'Robot', icon: '🤖', layers: [L({ type: 'piel', anchor: 'cara', w: 1, color: '#90a4ae', alpha: .45 }), L({ shape: 'antenas', anchor: 'cabeza', w: .8, color: '#455a64' }), L({ shape: 'gafas', anchor: 'ojos', w: 1.05, color: '#00e5ff', alpha: .75 })] },
    { id: 'b-alien', name: 'Alienígena', icon: '👽', layers: [L({ type: 'piel', anchor: 'cara', w: 1, color: '#43d96a', alpha: .5 }), L({ shape: 'antenas', anchor: 'cabeza', w: .8, color: '#2e7d32' })] },
    { id: 'b-zombi', name: 'Zombi', icon: '🧟', layers: [L({ type: 'piel', anchor: 'cara', w: 1, color: '#8fae6b', alpha: .5 }), L({ shape: 'cicatriz', anchor: 'frente', dx: .15, dy: .05, w: .3, color: '#5d1f1f' }), L({ shape: 'pecas', anchor: 'mejillas', w: .9, color: '#4a5d2e' })] },
    { id: 'b-payaso', name: 'Payaso', icon: '🤡', layers: [L({ shape: 'narizpayaso', anchor: 'nariz', w: .2, color: '#e53935' }), L({ shape: 'rubor', anchor: 'nariz', dy: .06, w: 1, color: '#ff5c8a' })] },
    { id: 'b-bigote', name: 'Bigote y sombrero', icon: '🎩', layers: [L({ shape: 'bigote', anchor: 'boca', dy: -.1, w: .7, color: '#3e2723' }), L({ type: 'emoji', text: '🎩', anchor: 'cabeza', dy: -.05, w: 1 })] },
    { id: 'b-estrellas', name: 'Estrellas', icon: '✨', layers: [L({ type: 'emoji', text: '✨', anchor: 'mejillas', w: .3 }), L({ type: 'emoji', text: '🌟', anchor: 'cabeza', w: .35 })] },
    { id: 'b-fuego', name: 'Boca de fuego', icon: '🔥', layers: [L({ type: 'emoji', text: '🔥', anchor: 'boca', dy: .22, w: .35, react: 'boca' })] }
  ];
  const BUILTIN_IDS = new Set(BUILTIN.map((e) => e.id));

  /* ---------- Validación: todo efecto que viene de fuera (almacén, mensaje) se limpia ---------- */
  function cleanLayer(l) {
    if (!l || typeof l !== 'object') return null; const type = ['shape', 'emoji', 'image', 'piel'].includes(l.type) ? l.type : null; if (!type) return null;
    const o = { type, anchor: ANCHORS[l.anchor] ? l.anchor : 'frente', dx: num(l.dx, -1.5, 1.5, 0), dy: num(l.dy, -1.5, 1.5, 0), w: num(l.w, .05, 2.5, 1), rot: num(l.rot, -180, 180, 0), alpha: num(l.alpha, .05, 1, 1), follow: l.follow !== false, react: ['boca', 'sonrisa'].includes(l.react) ? l.react : '', color: COLOR.test(l.color || '') ? l.color : '#222222' };
    if (type === 'shape') { if (!SHAPES[l.shape]) return null; o.shape = l.shape; }
    else if (type === 'emoji') { const t = String(l.text || '').trim(); if (!t || t.length > 8) return null; o.text = t; }
    else if (type === 'image') { if (typeof l.src !== 'string' || l.src.length > 160000 || !IMG.test(l.src)) return null; o.src = l.src; o.ratio = num(l.ratio, .2, 5, 1); }
    return o;
  }
  function cleanEffect(e) {
    if (!e || typeof e !== 'object') return null; /* primero se descartan las inválidas y luego se aplica el tope */ const layers = (Array.isArray(e.layers) ? e.layers : []).slice(0, 40).map(cleanLayer).filter(Boolean).slice(0, MAX_LAYERS); if (!layers.length) return null;
    const id = typeof e.id === 'string' && /^[A-Za-z0-9_-]{3,40}$/.test(e.id) ? e.id : null; if (!id) return null;
    return { id, name: String(e.name || 'Mi efecto').trim().slice(0, 24) || 'Mi efecto', icon: String(e.icon || '✨').slice(0, 8), layers, custom: !BUILTIN_IDS.has(id) };
  }
  function loadCustom() { try { const a = JSON.parse(localStorage.getItem(KEY) || '[]'); return (Array.isArray(a) ? a : []).map(cleanEffect).filter(Boolean).slice(0, MAX_CUSTOM); } catch (e) { return []; } }
  function saveCustom(list) { try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX_CUSTOM))); return true; } catch (e) { return false; } }
  const listEffects = () => BUILTIN.map((e) => cleanEffect(e)).concat(loadCustom());
  const getEffect = (id) => listEffects().find((e) => e.id === id) || null;

  /* ---------- Rastreador de cara ---------- */
  const tr = { state: 'idle', lm: null, bs: null, t: 0, fl: null, err: '' };
  async function loadMediaPipe() {
    if (tr.state === 'loading' || tr.state === 'ready') return; tr.state = 'loading';
    try {
      const base = new URL('source/vendor/mediapipe/', document.baseURI).href, mod = await import(base + 'vision_bundle.mjs'), fs = await mod.FilesetResolver.forVisionTasks(base + 'wasm');
      const mk = (delegate) => mod.FaceLandmarker.createFromOptions(fs, { baseOptions: { modelAssetPath: base + 'face_landmarker.task', delegate }, runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true });
      try { tr.fl = await mk('GPU'); } catch (e) { tr.fl = await mk('CPU'); }
      tr.state = 'ready';
    } catch (e) { tr.state = 'failed'; tr.err = String((e && e.message) || e); toast('Los efectos de cara necesitan los archivos de MediaPipe (mira docs/GUIA_EFECTOS_AR.md)'); }
  }
  /* Cara de muestra (para el Estudio sin rastreador y para las pruebas): coordenadas normalizadas de un rostro centrado */
  function sampleLandmarks(cx, cy, fw, roll) {
    const lm = new Array(478).fill(null).map(() => ({ x: cx, y: cy, z: 0 })), cr = Math.cos(roll || 0), sr = Math.sin(roll || 0), set = (i, x, y) => { lm[i] = { x: cx + (x * cr - y * sr) * fw, y: cy + (x * sr + y * cr) * fw, z: 0 }; };   // roll opcional (radianes): para pruebas
    set(234, -.5, 0); set(454, .5, 0); set(10, 0, -.62); set(152, 0, .62); set(1, 0, .12); set(13, 0, .3); set(14, 0, .33);
    set(33, -.36, -.12); set(133, -.14, -.12); set(362, .14, -.12); set(263, .36, -.12); set(468, -.25, -.12); set(473, .25, -.12);
    return lm;
  }
  function rawFace(video) {
    const f = window.__svFakeFace; if (f) { const r = typeof f === 'function' ? f(video) : f; return r ? { lm: r.lm || sampleLandmarks(r.cx != null ? r.cx : .5, r.cy != null ? r.cy : .5, r.fw || .38, r.roll || 0), bs: r.bs || {} } : null; }
    if (tr.state === 'idle') { loadMediaPipe(); return null; } if (tr.state !== 'ready') return null;
    const now = performance.now(); if (now - tr.t < (document.documentElement.classList.contains('lite') ? 66 : 33)) return tr.lm ? { lm: tr.lm, bs: tr.bs } : null; tr.t = now;
    try {
      const r = tr.fl.detectForVideo(video, now); const nw = r.faceLandmarks && r.faceLandmarks[0] || null, old = tr.lm;
      if (nw && old) { const move = Math.hypot(nw[1].x - old[1].x, nw[1].y - old[1].y), k = Math.min(1, .35 + move * 40); tr.lm = nw.map((p, i) => ({ x: old[i].x + (p.x - old[i].x) * k, y: old[i].y + (p.y - old[i].y) * k, z: (old[i].z || 0) + ((p.z || 0) - (old[i].z || 0)) * k })); }
      else tr.lm = nw; tr.bs = {}; (r.faceBlendshapes && r.faceBlendshapes[0] ? r.faceBlendshapes[0].categories : []).forEach((c) => { tr.bs[c.categoryName] = c.score; });
    } catch (e) { tr.lm = null; }
    return tr.lm ? { lm: tr.lm, bs: tr.bs } : null;
  }
  /* Geometría de la cara en píxeles del canvas */
  function geometry(raw, W, H) {
    const lm = raw.lm, P = (i) => ({ x: lm[i].x * W, y: lm[i].y * H }), mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }), dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const ea = mid(P(33), P(133)), eb = mid(P(362), P(263)), fw = dist(P(234), P(454)), fh = dist(P(10), P(152)), roll = Math.atan2(eb.y - ea.y, eb.x - ea.x);
    const mouth = mid(P(13), P(14)), forehead = P(10), chin = P(152), c = mid(forehead, chin), up = { x: Math.sin(roll), y: -Math.cos(roll) };
    const head = { x: forehead.x + up.x * fh * .3, y: forehead.y + up.y * fh * .3 }, bs = raw.bs || {};
    const dz = (a, b) => ((lm[a].z || 0) - (lm[b].z || 0)) * W;
    const yaw = Math.atan2(dz(454, 234), fw), pitch = Math.atan2(dz(152, 10), fh), sx = Math.max(.45, Math.cos(yaw)), sy = Math.max(.6, Math.cos(pitch));
    const fw3 = Math.hypot(fw, dz(454, 234));
    return { sx, sy, fw: fw3, fh, roll, c, anchors: { frente: forehead, cabeza: head, ojos: mid(ea, eb), nariz: P(1), boca: mouth, barbilla: chin, cara: c, pantalla: { x: W / 2, y: H / 2 }, mejL: P(234), mejR: P(454) },
      jaw: bs.jawOpen || Math.min(1, Math.max(0, (dist(P(14), P(13)) / fh - .02) * 6)), smile: ((bs.mouthSmileLeft || 0) + (bs.mouthSmileRight || 0)) / 2, blinkL: bs.eyeBlinkLeft || 0, blinkR: bs.eyeBlinkRight || 0 };
  }

  /* Señales sencillas de la cara (0..1) para los minijuegos: boca, sonrisa, parpadeo, inclinación y posición */
  const c01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));
  function faceSignals(video) {
    const raw = rawFace(video); if (!raw) return { has: false };
    const W = video.videoWidth || 640, H = video.videoHeight || 480, geo = geometry(raw, W, H);
    return { has: true, mouth: c01(geo.jaw), smile: c01(geo.smile), blink: c01((geo.blinkL + geo.blinkR) / 2), roll: geo.roll, x: geo.c.x / W, y: geo.c.y / H, mx: geo.anchors.boca.x / W, my: geo.anchors.boca.y / H, fw: geo.fw / W };
  }
  /* ---------- Formas ---------- */
  const SH = {
    gafas(g, w, c) { const lw = w * .44, lh = w * .3; g.fillStyle = c; [-1, 1].forEach((s) => { g.beginPath(); g.roundRect(s * w * .25 - lw / 2, -lh / 2, lw, lh, lh * .35); g.fill(); }); g.fillRect(-w * .06, -lh * .12, w * .12, lh * .2); },
    orejasgato(g, w, c) { [-1, 1].forEach((s) => { g.fillStyle = c; g.beginPath(); g.moveTo(s * w * .12, 0); g.lineTo(s * w * .5, 0); g.lineTo(s * w * .46, -w * .42); g.closePath(); g.fill(); g.fillStyle = '#f48fb1'; g.beginPath(); g.moveTo(s * w * .22, -w * .04); g.lineTo(s * w * .42, -w * .04); g.lineTo(s * w * .41, -w * .28); g.closePath(); g.fill(); }); },
    orejasconejo(g, w, c) { [-1, 1].forEach((s) => { g.fillStyle = c; g.beginPath(); g.ellipse(s * w * .24, -w * .42, w * .11, w * .38, s * .12, 0, 7); g.fill(); g.fillStyle = '#f8bbd0'; g.beginPath(); g.ellipse(s * w * .24, -w * .42, w * .055, w * .28, s * .12, 0, 7); g.fill(); }); },
    corona(g, w, c) { g.fillStyle = c; g.beginPath(); g.moveTo(-w * .5, 0); g.lineTo(-w * .5, -w * .3); g.lineTo(-w * .25, -w * .12); g.lineTo(0, -w * .38); g.lineTo(w * .25, -w * .12); g.lineTo(w * .5, -w * .3); g.lineTo(w * .5, 0); g.closePath(); g.fill(); g.fillStyle = '#e53935'; g.beginPath(); g.arc(0, -w * .08, w * .05, 0, 7); g.fill(); },
    aureola(g, w, c) { g.strokeStyle = c; g.lineWidth = w * .09; g.beginPath(); g.ellipse(0, -w * .1, w * .5, w * .14, 0, 0, 7); g.stroke(); },
    cuernos(g, w, c) { g.fillStyle = c; [-1, 1].forEach((s) => { g.beginPath(); g.moveTo(s * w * .22, 0); g.quadraticCurveTo(s * w * .5, -w * .1, s * w * .42, -w * .38); g.quadraticCurveTo(s * w * .3, -w * .14, s * w * .1, -w * .02); g.closePath(); g.fill(); }); },
    rubor(g, w, c) { g.fillStyle = c; g.globalAlpha *= .4; [-1, 1].forEach((s) => { g.beginPath(); g.ellipse(s * w * .36, 0, w * .16, w * .1, 0, 0, 7); g.fill(); }); },
    pecas(g, w, c) { g.fillStyle = c; const d = [[-.3, 0], [-.4, .05], [-.25, .08], [-.35, -.04], [.3, 0], [.4, .05], [.25, .08], [.35, -.04]]; d.forEach((p) => { g.beginPath(); g.arc(p[0] * w, p[1] * w, w * .018, 0, 7); g.fill(); }); },
    narizperro(g, w, c) { g.fillStyle = c; g.beginPath(); g.ellipse(0, 0, w * .5, w * .38, 0, 0, 7); g.fill(); g.fillStyle = 'rgba(255,255,255,.55)'; g.beginPath(); g.ellipse(-w * .15, -w * .12, w * .12, w * .07, -.4, 0, 7); g.fill(); },
    bigote(g, w, c) { g.fillStyle = c; [-1, 1].forEach((s) => { g.beginPath(); g.moveTo(0, -w * .05); g.quadraticCurveTo(s * w * .25, -w * .22, s * w * .5, -w * .02); g.quadraticCurveTo(s * w * .3, w * .06, s * w * .22, w * .02); g.quadraticCurveTo(s * w * .1, w * .1, 0, w * .04); g.closePath(); g.fill(); }); },
    antenas(g, w, c) { g.strokeStyle = c; g.fillStyle = c; g.lineWidth = w * .035; [-1, 1].forEach((s) => { g.beginPath(); g.moveTo(s * w * .12, 0); g.quadraticCurveTo(s * w * .3, -w * .25, s * w * .26, -w * .4); g.stroke(); g.beginPath(); g.arc(s * w * .26, -w * .42, w * .05, 0, 7); g.fill(); }); },
    bigotesgato(g, w, c) { g.strokeStyle = c; g.lineWidth = Math.max(1.5, w * .012); [-1, 1].forEach((s) => { [-.06, 0, .06].forEach((y) => { g.beginPath(); g.moveTo(s * w * .3, y * w); g.lineTo(s * w * .52, (y * 2.2 + 0.0) * w); g.stroke(); }); }); },
    narizpayaso(g, w, c) { g.fillStyle = c; g.beginPath(); g.arc(0, 0, w * .5, 0, 7); g.fill(); g.fillStyle = 'rgba(255,255,255,.5)'; g.beginPath(); g.arc(-w * .15, -w * .15, w * .14, 0, 7); g.fill(); },
    cicatriz(g, w, c) { g.strokeStyle = c; g.lineWidth = w * .07; g.lineCap = 'round'; g.beginPath(); g.moveTo(-w * .4, -w * .4); g.lineTo(w * .4, w * .4); g.stroke(); g.lineWidth = w * .04; [-.15, 0, .15].forEach((t) => { g.beginPath(); g.moveTo(t * w - w * .1, t * w + w * .1); g.lineTo(t * w + w * .1, t * w - w * .1); g.stroke(); }); }
  };
  const imgCache = new Map();
  function imgOf(src) { let e = imgCache.get(src); if (!e) { e = { im: new Image(), ok: false }; e.im.onload = () => { e.ok = true; }; e.im.src = src; imgCache.set(src, e); if (imgCache.size > 40) imgCache.delete(imgCache.keys().next().value); } return e.ok ? e.im : null; }

  /* ---------- Piel: máscara con la malla de la cara (sigue gestos y perspectiva) ---------- */
  const OVAL = [10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109];
  const HOLES = [[33,7,163,144,145,153,154,155,133,173,157,158,159,160,161,246], [362,382,381,380,374,373,390,249,263,466,388,387,386,385,384,398],
    [61,146,91,181,84,17,314,405,321,375,291,409,270,269,267,0,37,39,40,185], [70,63,105,66,107,55,65,52,53,46], [336,296,334,293,300,276,283,282,295,285]];
  const mask = document.createElement('canvas');
  function skin(g, l, raw, face, W, H) {
    if (mask.width !== W || mask.height !== H) { mask.width = W; mask.height = H; }
    const m = mask.getContext('2d'), lm = raw.lm, P = (i) => [lm[i].x * W, lm[i].y * H];
    const path = (pts) => { m.beginPath(); pts.forEach((p, i) => (i ? m.lineTo(p[0], p[1]) : m.moveTo(p[0], p[1]))); m.closePath(); };
    m.clearRect(0, 0, W, H); m.save();
    const c = face.c, oval = OVAL.map(P).map(([x, y]) => { const up = Math.max(0, ((c.x - x) * -Math.sin(face.roll) + (c.y - y) * Math.cos(face.roll)) / (face.fh * .5)), k = 1.005 + .035 * Math.min(1, up); return [c.x + (x - c.x) * k, c.y + (y - c.y) * k]; });
    const real = new Set(oval.map((p) => Math.round(p[0]) + ',' + Math.round(p[1]))).size > 20;   // la cara de muestra trae pocos puntos
    m.filter = 'blur(' + Math.max(2, face.fw * .025) + 'px)'; m.fillStyle = l.color;
    if (real) {
      path(oval); m.fill(); m.globalCompositeOperation = 'destination-out'; m.filter = 'blur(' + Math.max(1, face.fw * .01) + 'px)'; m.fillStyle = '#000';
      HOLES.forEach((h, n) => { m.globalAlpha = n > 2 ? .6 : 1; path(h.map(P)); m.fill(); });
    } else { m.beginPath(); m.ellipse(c.x, c.y, face.fw * .5 * l.w, face.fh * .56 * l.w, face.roll, 0, 7); m.fill(); }
    m.restore();
    g.save(); g.globalCompositeOperation = 'color'; g.globalAlpha = Math.min(1, l.alpha * 1.5); g.drawImage(mask, 0, 0);
    g.globalCompositeOperation = 'multiply'; g.globalAlpha = l.alpha * .85; g.drawImage(mask, 0, 0); g.restore();
  }
  /* ---------- Dibujo de un efecto sobre el fotograma ---------- */
  function drawEffect(g, fx, raw, W, H) {
    const face = raw ? geometry(raw, W, H) : null;
    fx.layers.forEach((l) => {
      if (l.anchor !== 'pantalla' && !face) return;
      if (l.type === 'piel') { if (face) skin(g, l, raw, face, W, H); return; }
      const fw = face ? face.fw : W * .5, pts = []; let react = 1;
      if (face) { if (l.react === 'boca') react = 1 + face.jaw * 1.2; else if (l.react === 'sonrisa') react = 1 + face.smile * .8; }
      const base = face ? (l.anchor === 'mejillas' ? face.anchors.nariz : face.anchors[l.anchor]) : { x: W / 2, y: H / 2 }, roll = face && l.follow ? face.roll : 0, r = { x: Math.cos(roll), y: Math.sin(roll) }, dn = { x: -Math.sin(roll), y: Math.cos(roll) };
      const size = l.w * fw * react, at = (dx, dy) => ({ x: base.x + r.x * dx * fw + dn.x * dy * fw, y: base.y + r.y * dx * fw + dn.y * dy * fw });
      pts.push(at(l.dx, l.dy));
      pts.forEach((p) => {
        g.save(); g.translate(p.x, p.y); g.rotate(roll); if (face && l.anchor !== 'pantalla') g.scale(face.sx, face.sy); g.rotate(l.rot * Math.PI / 180); g.globalAlpha = l.alpha;
        if (l.type === 'piel') { const gr = face ? face.fh : H * .5; g.fillStyle = l.color; g.globalCompositeOperation = 'multiply'; g.beginPath(); g.ellipse(0, 0, size * .5, gr * .56 * l.w, 0, 0, 7); g.fill(); }
        else if (l.type === 'emoji') { g.font = Math.round(size) + 'px system-ui, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(l.text, 0, 0); }
        else if (l.type === 'image') { const im = imgOf(l.src); if (im) g.drawImage(im, -size / 2, -size * l.ratio / 2, size, size * l.ratio); }
        else if (SH[l.shape]) { const draw = (cx) => { g.save(); g.translate(cx, 0); SH[l.shape](g, size, l.color); g.restore(); }; draw(0); }
        g.restore();
      });
    });
  }

  /* ---------- Procesador: cámara + efecto → pista de vídeo nueva ---------- */
  class Processor {
    constructor(track, o) {
      o = o || {}; this.css = o.css || ''; this.fx = null; this.game = null; this.onChange = o.onChange || null; this.lite = !!o.lite; this.v = document.createElement('video'); this.v.muted = true; this.v.playsInline = true; this.v.srcObject = new MediaStream([track]); this.v.play().catch(() => {});
      const st = track.getSettings ? track.getSettings() : {}, lim = this.lite ? 640 : 960, k = Math.min(1, lim / Math.max(st.width || 720, st.height || 1280)); this.k = k;
      this.cv = document.createElement('canvas'); this.cv.width = Math.round((st.width || 720) * k); this.cv.height = Math.round((st.height || 1280) * k); this.g = this.cv.getContext('2d');
      this.out = this.cv.captureStream(this.lite ? 18 : 24).getVideoTracks()[0]; this.t = setInterval(() => this.tick(), 1000 / (this.lite ? 18 : 24));
    }
    get track() { return this.out; }
    setSource(track) { this.v.srcObject = new MediaStream([track]); this.v.play().catch(() => {}); }
    get mirrored() { return !!this.game; }          // con un minijuego activo la imagen sale volteada (como un espejo) para que el texto se lea bien
    setGame(s) { this.game = s || null; if (this.onChange) { try { this.onChange(); } catch (e) { /* ui ya cerrada */ } } }
    setCss(css) { this.css = css || ''; }
    setEffect(fx) { this.fx = fx || null; if (fx && fx.layers.some((l) => l.anchor !== 'pantalla') && tr.state === 'idle' && !window.__svFakeFace) loadMediaPipe(); }
    tick() {
      const v = this.v, cv = this.cv, g = this.g; if (v.readyState < 2 || !v.videoWidth) return;
      const w = Math.round(v.videoWidth * this.k), h = Math.round(v.videoHeight * this.k); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      g.filter = this.css || 'none'; g.drawImage(v, 0, 0, w, h); g.filter = 'none';
      if (this.fx) { let raw = null; try { raw = rawFace(v); } catch (e) { /* sin cara */ } try { drawEffect(g, this.fx, raw, w, h); } catch (e) { /* un efecto roto no corta el vídeo */ } }
      if (this.game) { try { this.game.render(this); } catch (e) { /* un juego roto no corta el vídeo */ } }
    }
    stop() { clearInterval(this.t); try { this.out.stop(); } catch (e) { /* ya parada */ } this.v.srcObject = null; }
  }

  /* ---------- Selector de efectos (en hojas de llamada y de sala) ---------- */
  function mountPicker(el, o) {
    o = o || {}; el.classList.add('fxp'); if (o.dark) el.classList.add('dark'); el.textContent = '';
    const row = document.createElement('div'); row.className = 'fxp-row';
    const mk = (id, name, icon) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'fxp-chip'; b.dataset.fx = id; b.innerHTML = '<i></i><span></span>'; b.querySelector('i').textContent = icon; b.querySelector('span').textContent = name; row.appendChild(b); return b; };
    mk('', 'Sin efecto', '🚫'); listEffects().forEach((e) => mk(e.id, e.name, e.icon));
    const add = mk('+', 'Crear', '＋'); add.classList.add('create'); el.appendChild(row);
    if (o.onGame && window.svGames) {      // minijuegos con la cara (46-minijuegos.js): se juegan sobre tu vídeo y la otra gente te ve jugar
      const h = document.createElement('h5'); h.className = 'fxp-sub'; h.textContent = 'Minijuegos'; el.appendChild(h); const gr = document.createElement('div'); gr.className = 'fxp-row fxp-games';
      svGames.list().concat([{ id: '+', name: 'Crear juego', icon: '＋' }]).forEach((g) => { const b = document.createElement('button'); b.type = 'button'; b.className = g.id === '+' ? 'fxp-chip gm-new' : 'fxp-chip game'; b.dataset.game = g.id; b.innerHTML = '<i></i><span></span>'; b.querySelector('i').textContent = g.icon; b.querySelector('span').textContent = g.name; b.addEventListener('click', () => { if (g.id === '+') { if (window.svStudio) svStudio.open(null); } else o.onGame(g.id); }); gr.appendChild(b); }); el.appendChild(gr);
    }
    const paint = () => { const cur = o.current ? o.current() : ''; row.querySelectorAll('.fxp-chip').forEach((b) => b.classList.toggle('on', b.dataset.fx === (cur || '') && b.dataset.fx !== '+')); };
    row.addEventListener('click', (ev) => { const b = ev.target.closest('.fxp-chip'); if (!b) return; if (b.dataset.fx === '+') { openStudio({ track: o.track ? o.track() : null, onSave: (fx) => { if (o.onPick) o.onPick(fx); mountPicker(el, o); } }); return; } if (o.onPick) o.onPick(b.dataset.fx ? getEffect(b.dataset.fx) : null); paint(); });
    row.addEventListener('contextmenu', (ev) => { ev.preventDefault(); }); paint();
    const note = document.createElement('p'); note.className = 'fxp-note'; note.textContent = tr.state === 'failed' ? 'Faltan los archivos de MediaPipe: los efectos de cara no se anclan (docs/GUIA_EFECTOS_AR.md).' : 'Los efectos se calculan en tu teléfono.'; el.appendChild(note);
    return { repaint: paint };
  }

  /* ---------- Estudio: crear tus efectos ---------- */
  let studio = null;
  function readImage(file) {
    return new Promise((res, rej) => {
      if (!file || !/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 6 * 1024 * 1024) { rej(new Error('Usa una imagen PNG, JPG o WebP de menos de 6 MB')); return; }
      const u = URL.createObjectURL(file), im = new Image(); im.onload = () => { URL.revokeObjectURL(u); const m = 256, k = Math.min(1, m / Math.max(im.width, im.height)), cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(im.width * k)); cv.height = Math.max(1, Math.round(im.height * k)); cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
        let d = cv.toDataURL('image/webp', .85); if (!/^data:image\/webp/.test(d)) d = cv.toDataURL('image/png'); if (d.length > 150000) d = cv.toDataURL('image/jpeg', .7); d.length > 150000 ? rej(new Error('La imagen es demasiado pesada')) : res({ src: d, ratio: cv.height / cv.width }); };
      im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('No se pudo leer la imagen')); }; im.src = u;
    });
  }
  async function openStudio(o) {
    o = o || {}; if (studio) return; const s = studio = { fx: { id: 'u-' + Math.random().toString(36).slice(2, 10), name: 'Mi efecto', icon: '✨', layers: [] }, sel: -1, proc: null, own: null };
    const root = document.createElement('div'); root.className = 'fxs'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Estudio de efectos');
    root.innerHTML = '<div class="fxs-top"><button type="button" class="fxs-x" aria-label="Cerrar">✕</button><input class="fxs-name" type="text" maxlength="24" value="Mi efecto" aria-label="Nombre del efecto"><button type="button" class="fxs-save">Guardar</button></div>' +
      '<div class="fxs-stage"><canvas class="fxs-cv"></canvas><p class="fxs-sample" hidden>Vista con una cara de muestra</p></div>' +
      '<div class="fxs-panel"><div class="fxs-layers" id="fxsLayers"></div><div class="fxs-add"><button type="button" data-add="emoji">＋ Emoji</button><button type="button" data-add="image">＋ Imagen</button><button type="button" data-add="shape">＋ Forma</button><button type="button" data-add="piel">＋ Piel</button></div>' +
      '<div class="fxs-edit" id="fxsEdit" hidden></div><p class="fxs-legal">Usa imágenes tuyas o con permiso. No se suben a ningún servidor: solo se guardan en este dispositivo.</p></div><input type="file" accept="image/png,image/jpeg,image/webp" hidden id="fxsFile">';
    document.body.appendChild(root); s.root = root; const cv = root.querySelector('.fxs-cv'), g = cv.getContext('2d'); cv.width = 360; cv.height = 480;
    // cámara de vista previa: se reutiliza la pista de la llamada (clone) para no abrir la cámara dos veces
    let track = null; try { if (o.track) { track = o.track.clone(); s.own = track; } else { const ms = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false }); track = ms.getVideoTracks()[0]; s.own = track; } } catch (e) { /* sin cámara: se diseña con la cara de muestra */ }
    const vid = document.createElement('video'); vid.muted = true; vid.playsInline = true; if (track) { vid.srcObject = new MediaStream([track]); vid.play().catch(() => {}); }
    if (track && window.svFlip) window.svFlip.button(root.querySelector('.fxs-stage'), () => track, (nt) => { track = nt; s.own = nt; vid.srcObject = new MediaStream([nt]); vid.play().catch(() => {}); });
    s.loop = setInterval(() => {
      g.clearRect(0, 0, cv.width, cv.height); let raw = null;
      if (track && vid.videoWidth) { const k = Math.max(cv.width / vid.videoWidth, cv.height / vid.videoHeight), dw = vid.videoWidth * k, dh = vid.videoHeight * k; g.save(); g.translate(cv.width, 0); g.scale(-1, 1); g.drawImage(vid, (cv.width - dw) / 2, (cv.height - dh) / 2, dw, dh); g.restore(); }
      else { g.fillStyle = '#2a2a2a'; g.fillRect(0, 0, cv.width, cv.height); g.fillStyle = '#3a3a3a'; g.beginPath(); g.ellipse(cv.width / 2, cv.height / 2, cv.width * .22, cv.height * .26, 0, 0, 7); g.fill(); }
      try { raw = track && vid.videoWidth ? rawFace(vid) : null; } catch (e) { raw = null; }
      let sample = false; if (!raw) { raw = { lm: sampleLandmarks(.5, .45, .42), bs: {} }; sample = true; }
      if (raw && track && vid.videoWidth && !sample) { const k = Math.max(cv.width / vid.videoWidth, cv.height / vid.videoHeight), dw = vid.videoWidth * k, dh = vid.videoHeight * k, ox = (cv.width - dw) / 2, oy = (cv.height - dh) / 2; raw = { bs: raw.bs, lm: raw.lm.map((p) => ({ x: (cv.width - (ox + p.x * dw)) / cv.width, y: (oy + p.y * dh) / cv.height, z: 0 })) }; }
      root.querySelector('.fxs-sample').hidden = !sample; if (s.fx.layers.length) { try { drawEffect(g, s.fx, raw, cv.width, cv.height); } catch (e) { /* capa rota */ } }
    }, 60);
    const layersEl = root.querySelector('#fxsLayers'), editEl = root.querySelector('#fxsEdit');
    const lname = (l) => (l.type === 'emoji' ? l.text : l.type === 'image' ? '🖼️' : l.type === 'piel' ? '🎨' : SHAPES[l.shape]);
    function paintLayers() {
      layersEl.textContent = ''; s.fx.layers.forEach((l, i) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'fxs-chip' + (i === s.sel ? ' on' : ''); b.textContent = lname(l); b.addEventListener('click', () => { s.sel = i; paintLayers(); paintEdit(); }); layersEl.appendChild(b); });
      if (!s.fx.layers.length) { const p = document.createElement('span'); p.className = 'fxs-empty'; p.textContent = 'Añade tu primera capa'; layersEl.appendChild(p); }
    }
    function slider(label, key, lo, hi, step, fmt) { const l = s.fx.layers[s.sel], w = document.createElement('label'); w.className = 'fxs-sl'; w.innerHTML = '<span></span><input type="range"><b></b>'; const inp = w.querySelector('input'); w.querySelector('span').textContent = label; inp.min = lo; inp.max = hi; inp.step = step; inp.value = l[key]; inp.dataset.k = key; const out = w.querySelector('b'); out.textContent = fmt ? fmt(l[key]) : l[key];
      inp.addEventListener('input', () => { l[key] = +inp.value; out.textContent = fmt ? fmt(l[key]) : l[key]; }); return w; }
    function paintEdit() {
      editEl.textContent = ''; const l = s.fx.layers[s.sel]; editEl.hidden = !l; if (!l) return;
      const sel = document.createElement('label'); sel.className = 'fxs-sl'; sel.innerHTML = '<span>Dónde</span><select id="fxsAnchor"></select>'; const as = sel.querySelector('select'); Object.keys(ANCHORS).forEach((k) => { const op = document.createElement('option'); op.value = k; op.textContent = ANCHORS[k]; as.appendChild(op); }); as.value = l.anchor; as.addEventListener('change', () => { l.anchor = as.value; }); editEl.appendChild(sel);
      if (l.type === 'shape') { const sh = document.createElement('label'); sh.className = 'fxs-sl'; sh.innerHTML = '<span>Forma</span><select id="fxsShape"></select>'; const ss = sh.querySelector('select'); Object.keys(SHAPES).forEach((k) => { const op = document.createElement('option'); op.value = k; op.textContent = SHAPES[k]; ss.appendChild(op); }); ss.value = l.shape; ss.addEventListener('change', () => { l.shape = ss.value; }); editEl.appendChild(sh); }
      if (l.type === 'emoji') { const em = document.createElement('label'); em.className = 'fxs-sl'; em.innerHTML = '<span>Emoji</span><input type="text" id="fxsEmoji" maxlength="4">'; const ei = em.querySelector('input'); ei.value = l.text; ei.addEventListener('input', () => { if (ei.value.trim()) l.text = ei.value.trim().slice(0, 8); paintLayers(); }); editEl.appendChild(em); }
      if (l.type !== 'emoji' && l.type !== 'image') { const co = document.createElement('label'); co.className = 'fxs-sl'; co.innerHTML = '<span>Color</span><input type="color" id="fxsColor">'; const ci = co.querySelector('input'); ci.value = l.color; ci.addEventListener('input', () => { l.color = ci.value; }); editEl.appendChild(co); }
      editEl.appendChild(slider('Tamaño', 'w', .05, 2.5, .01, (v) => Math.round(v * 100) + '%')); editEl.appendChild(slider('Izquierda ↔ derecha', 'dx', -1.5, 1.5, .01)); editEl.appendChild(slider('Arriba ↔ abajo', 'dy', -1.5, 1.5, .01));
      editEl.appendChild(slider('Giro', 'rot', -180, 180, 1, (v) => v + '°')); editEl.appendChild(slider('Opacidad', 'alpha', .05, 1, .01, (v) => Math.round(v * 100) + '%'));
      const fo = document.createElement('label'); fo.className = 'fxs-ck'; fo.innerHTML = '<input type="checkbox" id="fxsFollow"><span>Seguir la inclinación de la cabeza</span>'; const fi = fo.querySelector('input'); fi.checked = l.follow; fi.addEventListener('change', () => { l.follow = fi.checked; }); editEl.appendChild(fo);
      const re = document.createElement('label'); re.className = 'fxs-sl'; re.innerHTML = '<span>Reacciona a</span><select id="fxsReact"><option value="">Nada</option><option value="boca">Abrir la boca</option><option value="sonrisa">Sonreír</option></select>'; const rs = re.querySelector('select'); rs.value = l.react; rs.addEventListener('change', () => { l.react = rs.value; }); editEl.appendChild(re);
      const del = document.createElement('button'); del.type = 'button'; del.className = 'fxs-del'; del.id = 'fxsDel'; del.textContent = 'Quitar esta capa'; del.addEventListener('click', () => { s.fx.layers.splice(s.sel, 1); s.sel = Math.min(s.sel, s.fx.layers.length - 1); paintLayers(); paintEdit(); }); editEl.appendChild(del);
    }
    const addLayer = (extra) => { if (s.fx.layers.length >= MAX_LAYERS) { toast('Máximo ' + MAX_LAYERS + ' capas por efecto'); return; } const l = cleanLayer(Object.assign({ anchor: 'cabeza', w: .6 }, extra)); if (l) { s.fx.layers.push(l); s.sel = s.fx.layers.length - 1; paintLayers(); paintEdit(); } };
    root.querySelector('.fxs-add').addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-add]'); if (!b) return; const k = b.dataset.add;
      if (k === 'emoji') addLayer({ type: 'emoji', text: '⭐', anchor: 'frente' }); else if (k === 'shape') addLayer({ type: 'shape', shape: 'gafas', anchor: 'ojos', w: 1, color: '#111111' }); else if (k === 'piel') addLayer({ type: 'piel', anchor: 'cara', w: 1, color: '#43d96a', alpha: .45 }); else if (k === 'image') root.querySelector('#fxsFile').click();
    });
    root.querySelector('#fxsFile').addEventListener('change', async (ev) => { const f = ev.target.files && ev.target.files[0]; ev.target.value = ''; if (!f) return; try { const im = await readImage(f); addLayer({ type: 'image', src: im.src, ratio: im.ratio, anchor: 'cara', w: 1.1 }); } catch (e) { toast(e.message || 'No se pudo usar esa imagen'); } });
    const close = () => { clearInterval(s.loop); if (s.own) s.own.stop(); root.remove(); studio = null; };
    root.querySelector('.fxs-x').addEventListener('click', close);
    root.querySelector('.fxs-name').addEventListener('input', (ev) => { s.fx.name = ev.target.value; });
    root.querySelector('.fxs-save').addEventListener('click', () => {
      s.fx.name = (root.querySelector('.fxs-name').value || 'Mi efecto').trim().slice(0, 24) || 'Mi efecto'; const fx = cleanEffect(Object.assign({}, s.fx, { icon: (s.fx.layers.find((l) => l.type === 'emoji') || {}).text || '✨' }));
      if (!fx) { toast('Añade al menos una capa'); return; } const list = loadCustom(); if (list.length >= MAX_CUSTOM) { toast('Ya tienes ' + MAX_CUSTOM + ' efectos propios. Borra alguno'); return; }
      list.push(fx); if (!saveCustom(list)) { toast('No hay espacio para guardar el efecto'); return; } toast('Efecto «' + fx.name + '» guardado'); close(); if (o.onSave) o.onSave(fx);
    });
    paintLayers(); paintEdit();
  }
  function deleteEffect(id) { const l = loadCustom().filter((e) => e.id !== id); return saveCustom(l); }

  window.svAR = { Processor, listEffects, get: getEffect, mountPicker, openStudio, deleteEffect, cleanEffect, drawEffect, geometry, sampleLandmarks,
    faceSignals, tracker: { state: () => tr.state, error: () => tr.err, load: loadMediaPipe }, ANCHORS, SHAPES };
})();
