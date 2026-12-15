/* =====================================================
   41 — Cubo 3D entre historias (v75)
   Al pasar de una persona a otra el visor gira como un cubo (como Instagram):
   · Al ARRASTRAR en horizontal, el cubo sigue al dedo; al soltar se completa o vuelve.
   · Al TOCAR el borde o terminar la última historia de una persona, el cubo gira solo.
   Técnica: dos «caras» con el mismo tamaño. Cada una lleva  perspective() translateZ(-W/2) rotateY(a) translateZ(W/2)  (el mismo eje central),
   así que no hace falta un contenedor 3D común y el visor real (#storyFs) no se mueve de sitio ni se re-parenta. La cara que entra o sale es un
   CLON ligero del visor (sin ids, sin vídeo en marcha). Todo es transform/opacity dirigido desde JS (rAF): funciona también en modo ligero.
   Respeta «reducir movimiento» (sin cubo: el comportamiento de siempre).
   ===================================================== */
(function () {
  'use strict';
  if (typeof storyFs === 'undefined' || typeof showFsStory !== 'function') return;
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  let depth = 0, skip = false, busy = false, ghost = null, dragDir = 0, dragNb = null, dragW = 0, raf = 0;
  const persp = (w) => Math.round(w * 2.2);
  const face = (a, w) => 'perspective(' + persp(w) + 'px) translateZ(' + (-w / 2).toFixed(1) + 'px) rotateY(' + a.toFixed(2) + 'deg) translateZ(' + (w / 2).toFixed(1) + 'px)';
  const ease = (t) => 1 - Math.pow(1 - t, 3);
  const easeIO = (t) => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const W = () => storyFs.getBoundingClientRect().width || innerWidth;

  function shadeOf(el) {
    let s = el._sh || el.querySelector(':scope > .cube-shade');
    if (!s) { s = document.createElement('div'); s.className = 'cube-shade'; el.appendChild(s); }
    el._sh = s; return s;
  }
  /* Cara saliente (out) y entrante (inn) para el avance p (0→1) en la dirección dir (+1 = siguiente persona, −1 = anterior) */
  function place(out, inn, dir, p, w) {
    out.style.transform = face(-dir * 90 * p, w); shadeOf(out).style.opacity = (0.6 * p).toFixed(3);
    inn.style.transform = face(dir * 90 * (1 - p), w); shadeOf(inn).style.opacity = (0.6 * (1 - p)).toFixed(3);
  }
  function neighbor(dir) {
    for (let i = curUserIdx + dir; i >= 0 && i < currentSortedList.length; i += dir) {
      const u = currentSortedList[i]; if (u && u.stories && u.stories.length) return { user: u, idx: dir > 0 ? 0 : u.stories.length - 1 };
    }
    return null;
  }

  /* ---- Caras ---- */
  function cloneFace() {
    const g = storyFs.cloneNode(true);
    g.removeAttribute('id'); g.querySelectorAll('[id]').forEach((e) => e.removeAttribute('id'));
    g.classList.add('cube-ghost'); g.classList.remove('peeking'); g.setAttribute('aria-hidden', 'true');
    g.style.transition = 'none'; g.style.pointerEvents = 'none'; g.style.opacity = ''; g.style.transform = '';
    g.querySelectorAll('.cube-shade').forEach((e) => e.remove());
    const inp = g.querySelector('input'); if (inp) { inp.value = ''; inp.tabIndex = -1; }
    return g;
  }
  /* Copia fiel de lo que se ve ahora (saliente): fondo borroso y fotograma del vídeo se pintan en un canvas */
  function snapshotOut() {
    const g = cloneFace();
    try {
      const a = storyFs.querySelectorAll('canvas'), b = g.querySelectorAll('canvas');
      a.forEach((c, i) => { if (b[i]) b[i].getContext('2d').drawImage(c, 0, 0); });
      const cur = g.querySelector('.story-slide[data-role="current"]'), vid = storySlideEls.current.querySelector('.story-slide-video.active');
      g.querySelectorAll('.story-slide-video').forEach((v) => { v.pause && v.pause(); v.removeAttribute('src'); });
      if (cur && vid && vid.videoWidth) {
        const c = document.createElement('canvas'); c.width = Math.min(540, vid.videoWidth); c.height = Math.round(c.width * vid.videoHeight / vid.videoWidth);
        c.getContext('2d').drawImage(vid, 0, 0, c.width, c.height); c.className = 'story-slide-snap'; cur.appendChild(c);
        const gv = cur.querySelector('.story-slide-video'); if (gv) gv.classList.remove('active');
      }
    } catch (e) { /* sin canvas: se ve el clon sin fotograma */ }
    return g;
  }
  /* Cara entrante construida con los datos de la persona vecina (cabecera, barras y primer medio) */
  function dataFace(nb) {
    const g = cloneFace(), u = nb.user, st = u.stories[nb.idx];
    const av = g.querySelector('.story-fs-header .avatar img'); if (av) av.src = u.avatar || 'source/imgs/user-default.png';
    const un = g.querySelector('.story-fs-header .username'); if (un) un.textContent = u.username;
    const tm = g.querySelector('.story-fs-header .time'); if (tm) tm.textContent = st.time || '';
    const pr = g.querySelector('.story-progress');
    if (pr) pr.innerHTML = u.stories.map((s, i) => '<div class="bar ' + (i < nb.idx ? 'done' : i === nb.idx ? 'current' : '') + '"><div class="fill"></div></div>').join('');
    g.querySelectorAll('.story-slide').forEach((s) => { if (s.dataset.role !== 'current') s.remove(); });
    const cur = g.querySelector('.story-slide[data-role="current"]'); if (!cur) return g;
    const im = cur.querySelector('.story-slide-img'), vd = cur.querySelector('.story-slide-video'), cv = cur.querySelector('.story-slide-bg');
    if (cv) cv.getContext('2d').clearRect(0, 0, cv.width, cv.height);
    if (st.kind === 'video') {
      im.classList.remove('active'); im.removeAttribute('src'); vd.muted = true; vd.preload = 'metadata'; vd.src = st.image + '#t=0.1'; vd.classList.add('active');
      vd.addEventListener('loadeddata', () => { try { paintSlideBg(cur, vd); } catch (e) { /* nada */ } });
    } else {
      vd.removeAttribute('src'); vd.classList.remove('active'); im.classList.add('active');
      im.addEventListener('load', () => { try { paintSlideBg(cur, im); } catch (e) { /* nada */ } }); im.src = st.image;
    }
    return g;
  }
  function insertGhost(g) { removeGhost(); ghost = g; storyFs.parentNode.insertBefore(g, storyFs.nextSibling); }
  function removeGhost() { if (ghost) { ghost.remove(); ghost = null; } }
  function resetReal() {
    storyFs.style.transition = 'none'; storyFs.style.transform = ''; storyFs.style.pointerEvents = '';
    const s = storyFs.querySelector(':scope > .cube-shade'); if (s) s.style.opacity = '0';
    void storyFs.offsetWidth; storyFs.style.transition = '';
  }
  function tween(from, to, ms, fn, done) {
    cancelAnimationFrame(raf); const t0 = performance.now();
    const step = (now) => { const k = Math.min(1, (now - t0) / ms); fn(from + (to - from) * easeIO(k)); if (k < 1) raf = requestAnimationFrame(step); else { raf = 0; done && done(); } };
    raf = requestAnimationFrame(step);
  }
  /* Quita la cara fantasma cuando el medio real ya está pintado (evita un parpadeo al cambiar de cara) */
  function removeGhostWhenReady() {
    const g = ghost, im = storySlideEls.current.querySelector('.story-slide-img.active');
    const kill = () => { if (ghost === g) removeGhost(); };
    if (im && !im.complete) { im.addEventListener('load', () => setTimeout(kill, 30), { once: true }); setTimeout(kill, 350); } else setTimeout(kill, 30);
  }

  /* ---- Arrastre (lo llama el gestor de gestos de 05-buscador-historias.js) ---- */
  const api = {
    drag(dx) {
      if (busy) return true;
      const dir = dx < 0 ? 1 : -1;
      if (dragDir !== dir) { removeGhost(); dragDir = dir; dragNb = neighbor(dir); dragW = W(); if (dragNb) { shadeOf(storyFs); insertGhost(dataFace(dragNb)); } }
      let p = Math.min(1, Math.abs(dx) / dragW);
      if (!dragNb) p = Math.min(0.08, p * 0.25);                // sin vecina: un pequeño tirón elástico, no un cubo
      storyFs.style.transition = 'none';
      if (ghost) place(storyFs, ghost, dir, p, dragW);
      else { storyFs.style.transform = face(-dir * 90 * p, dragW); }
      api._p = p; return true;
    },
    /* Suelta el dedo. Devuelve true si el cubo se ocupa (completar/volver); false → el llamante aplica su comportamiento de siempre. */
    release(dx, threshold, commit, cancel) {
      if (!dragDir) return false;
      const dir = dragDir, nb = dragNb, p0 = api._p || 0, w = dragW; dragDir = 0; dragNb = null;
      if (busy) return true;
      if (!ghost || !nb) { removeGhost(); resetReal(); return false; }
      busy = true; storyFs.style.pointerEvents = 'none'; storyFs.style.transition = 'none';   // el gestor de gestos acaba de restaurar la transición CSS
      const go = Math.abs(dx) > threshold;
      tween(p0, go ? 1 : 0, 120 + 240 * (go ? 1 - p0 : p0), (p) => place(storyFs, ghost, dir, p, w), () => {
        busy = false;
        if (go) {
          resetReal(); skip = true;
          try { commit(); } finally { skip = false; }
          removeGhostWhenReady();
        } else { removeGhost(); resetReal(); cancel && cancel(); }
      });
      return true;
    }
  };
  window.svCube = api;

  /* ---- Cambio de persona sin arrastre (toque en el borde, fin de la última historia, avance automático) ---- */
  const orig = window.showFsStory;
  window.showFsStory = function () {
    if (depth || skip || busy || !storyFs.classList.contains('open')) { depth++; try { return orig.apply(this, arguments); } finally { depth--; } }
    let pre = null; const u = currentSortedList[curUserIdx];
    if (u && u.stories && (curStoryIdx < 0 || curStoryIdx >= u.stories.length)) pre = { name: u.username, dir: curStoryIdx < 0 ? -1 : 1, g: snapshotOut() };
    let r; depth++; try { r = orig.apply(this, arguments); } finally { depth--; }
    if (pre) {
      const nu = currentSortedList[curUserIdx];
      if (storyFs.classList.contains('open') && nu && nu.username !== pre.name && curStoryIdx >= 0) play(pre.g, pre.dir);
    }
    return r;
  };
  function play(g, dir) {
    const w = W(); busy = true; insertGhost(g); shadeOf(storyFs); storyFs.style.transition = 'none'; storyFs.style.pointerEvents = 'none';
    place(g, storyFs, dir, 0, w);                                  // antes de pintar: nunca se ve el cambio «a saco»
    tween(0, 1, 460, (p) => { if (!storyFs.classList.contains('open')) { p = 1; } place(g, storyFs, dir, p, w); }, () => { busy = false; removeGhost(); resetReal(); });
  }
  /* Si se cierra el visor a mitad de animación, no queda nada girado */
  new MutationObserver(() => { if (!storyFs.classList.contains('open')) { cancelAnimationFrame(raf); busy = false; dragDir = 0; removeGhost(); resetReal(); } }).observe(storyFs, { attributes: true, attributeFilter: ['class'] });
})();
