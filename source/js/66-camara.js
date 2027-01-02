/* 66 — Cámara de historias: un toque toma la foto; mantener pulsado graba vídeo (máx. 60 s). */
(function () {
  'use strict';
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const btn = (cls, label, text) => { const b = el('button', cls, text); b.type = 'button'; b.setAttribute('aria-label', label); return b; };
  const say = (t) => window.showAppToast && showAppToast(t);
  let view = null, stream = null, rec = null, timer = 0, facing = 'user', done = null, opening = 0;

  const stopStream = () => { if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null; };
  function shut() {
    opening++; clearTimeout(timer);
    if (rec && rec.state !== 'inactive') { rec.onstop = null; rec.stop(); }
    rec = null; stopStream(); if (view) view.remove(); view = null;
  }
  const close = () => { if (window.closeTopNavView) window.closeTopNavView(); else shut(); };
  function finish(file) { const cb = done; close(); setTimeout(() => cb && cb([file]), 150); }

  async function start() {
    const mine = ++opening; stopStream();
    const video = { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } };
    let s = null;
    try { s = await navigator.mediaDevices.getUserMedia({ video, audio: true }); }
    catch (e) { try { s = await navigator.mediaDevices.getUserMedia({ video }); } catch (x) { say('Permite el uso de la cámara para tomar fotos'); return close(); } }
    if (mine !== opening || !view) { s.getTracks().forEach((t) => t.stop()); return; }
    stream = s; const v = view.querySelector('video'); v.srcObject = s; v.classList.toggle('mirror', facing === 'user'); v.play().catch(() => {});
  }
  function photo() {
    const v = view.querySelector('video'); if (!v.videoWidth) return;
    const c = el('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; const g = c.getContext('2d');
    if (facing === 'user') { g.translate(c.width, 0); g.scale(-1, 1); }
    g.drawImage(v, 0, 0);
    c.toBlob((b) => b && view && finish(new File([b], 'foto.jpg', { type: 'image/jpeg' })), 'image/jpeg', .9);
  }
  function record() {
    if (!stream || !window.MediaRecorder) return say('Este teléfono no permite grabar aquí');
    const type = ['video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
    if (!type) return say('Este teléfono no permite grabar aquí');
    const parts = []; rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: window.svSlow && svSlow() ? 900000 : 2500000 });
    rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
    rec.onstop = () => { const t = type.split(';')[0]; if (view && parts.length) finish(new File(parts, 'video.' + (t === 'video/mp4' ? 'mp4' : 'webm'), { type: t })); };
    rec.start(500); view.classList.add('recording');
    timer = setTimeout(stopRecording, 60000);
  }
  function stopRecording() { clearTimeout(timer); if (view) view.classList.remove('recording'); if (rec && rec.state === 'recording') rec.stop(); }

  window.svCamera = function (cb) {
    if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) return say('Este teléfono no permite usar la cámara aquí');
    shut(); done = cb; view = el('div', 'sv-cam');
    const v = el('video'); v.muted = true; v.autoplay = true; v.setAttribute('playsinline', '');
    const x = btn('cam-x', 'Cerrar', '✕'), flip = btn('cam-flip', 'Girar cámara', '⟲'), shot = btn('cam-shot', 'Toca para foto, mantén para vídeo');
    x.onclick = close;
    flip.onclick = () => { if (rec && rec.state === 'recording') return; facing = facing === 'user' ? 'environment' : 'user'; start(); };
    let hold = 0, long = false;
    shot.onpointerdown = (e) => { try { shot.setPointerCapture(e.pointerId); } catch (x2) { /* sin captura */ } long = false; hold = setTimeout(() => { long = true; record(); }, 350); };
    shot.onpointerup = () => { clearTimeout(hold); if (long) stopRecording(); else photo(); };
    shot.onpointercancel = () => { clearTimeout(hold); if (long) stopRecording(); };
    shot.oncontextmenu = (e) => e.preventDefault();
    view.append(v, x, flip, el('p', 'cam-hint', 'Toca para foto · mantén para vídeo'), shot);
    document.body.appendChild(view); if (window.pushNavView) window.pushNavView(shut); start();
  };
})();
