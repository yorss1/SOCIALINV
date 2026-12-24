/* SOCIALINV · 59 — Editor de historias (v1.15.0). Fotos: se «hornea» todo en un JPEG. Vídeos: se guarda `edit` y el visor lo pinta encima. */
(function () {
  'use strict';
  const W = 1080, H = 1920;
  const F = [['Normal',1,1,1,0],['Vivo',1.05,1.1,1.4,0],['Cálido',1.05,1,1.1,.3],['Suave',1.1,.9,.9,0],['B/N',1,1.1,0,0],['Retro',1,.9,.8,.5],['Drama',.9,1.35,1.1,0]];
  const css = (i) => { const f = F[i] || F[0]; return `brightness(${f[1]}) contrast(${f[2]}) saturate(${f[3]}) sepia(${f[4]})`; };
  const load = (src, cors) => new Promise((ok) => { const i = new Image(); if (cors) i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
  const canvas = () => Object.assign(document.createElement('canvas'), { width: W, height: H });
  const say = (t) => window.showAppToast && showAppToast(t);
  function wrap(g, t, max) {
    const out = [];
    for (const p of String(t).split('\n')) { let l = ''; for (const w of p.split(' ')) { const n = l ? l + ' ' + w : w; if (l && g.measureText(n).width > max) { out.push(l); l = w; } else l = n; } out.push(l); }
    return out;
  }
  function draw(g, ed, art) {
    for (const it of ed.o) {
      const x = it.x * W, y = it.y * H; g.save(); g.textAlign = 'center'; g.textBaseline = 'middle';
      if (it.k === 'c' && art) {
        const n = it.w = it.h = 460 * it.s; g.beginPath(); g[g.roundRect ? 'roundRect' : 'rect'](x - n / 2, y - n / 2, n, n, n * .08); g.clip(); g.drawImage(art, x - n / 2, y - n / 2, n, n);
      } else {
        const px = (it.k === 't' ? 76 : 52) * it.s; g.font = `700 ${px}px Paloseco, system-ui`; g.fillStyle = it.c || '#fff'; g.shadowColor = '#000a'; g.shadowBlur = 14;
        const L = wrap(g, it.text, 940); it.h = L.length * px * 1.25; it.w = Math.max(...L.map((l) => g.measureText(l).width));
        L.forEach((l, i) => g.fillText(l, x, y - it.h / 2 + (i + .5) * px * 1.25));
      }
      g.restore();
    }
    if (!ed.d) return;
    g.save(); g.font = '500 44px Paloseco, system-ui';
    const L = wrap(g, ed.d, 940).slice(0, 4), top = H - 260 - L.length * 58, gr = g.createLinearGradient(0, top - 160, 0, H);
    gr.addColorStop(0, '#0000'); gr.addColorStop(1, '#000c'); g.fillStyle = gr; g.fillRect(0, top - 160, W, H - top + 160);
    g.fillStyle = '#fff'; L.forEach((l, i) => g.fillText(l, 70, top + i * 58)); g.restore();
  }
  function grade(g, i) {   // píxel a píxel: Safari no soporta ctx.filter
    if (!i) return;
    const [, b, c, s, p] = F[i], im = g.getImageData(0, 0, W, H), d = im.data;
    for (let n = 0; n < d.length; n += 4) {
      let r = (d[n] * b - 128) * c + 128, v = (d[n + 1] * b - 128) * c + 128, a = (d[n + 2] * b - 128) * c + 128;
      const l = .213 * r + .715 * v + .072 * a; r = l + (r - l) * s; v = l + (v - l) * s; a = l + (a - l) * s;
      d[n] = r + p * (.393 * r + .769 * v + .189 * a - r); d[n + 1] = v + p * (.349 * r + .686 * v + .168 * a - v); d[n + 2] = a + p * (.272 * r + .534 * v + .131 * a - a);
    }
    g.putImageData(im, 0, 0);
  }

  async function open(m) {
    const ed = { f: 0, o: [], d: '' }, ov = document.createElement('div'); let clip = compClip, art = null, sel = null;
    ov.className = 'ed';
    ov.innerHTML = `<header><button data-a="x">Cancelar</button><button data-a="ok">Publicar</button></header>
      <div class="ed-stage">${m.kind === 'video' ? '<video autoplay loop muted playsinline></video>' : '<img alt="">'}<canvas width="${W}" height="${H}"></canvas></div>
      <div class="ed-sel" hidden><input type="range" min=".5" max="2" step=".05" aria-label="Tamaño"><input type="color" value="#ffffff" aria-label="Color"><button data-a="del">Quitar</button></div>
      <nav class="ed-f">${F.map((f, i) => `<button data-f="${i}">${f[0]}</button>`).join('')}</nav>
      <nav><button data-a="mu">Canción</button><button data-a="c">Portada</button><button data-a="l">Letra</button></nav>
      <input class="ed-t" placeholder="Texto sobre la historia (Enter)" maxlength="120"><input class="ed-d" placeholder="Descripción" maxlength="160">`;
    document.body.appendChild(ov);
    const q = (s) => ov.querySelector(s), media = q('.ed-stage > *'), cv = q('canvas'), g = cv.getContext('2d');
    media.src = m.url;
    const redraw = () => { g.clearRect(0, 0, W, H); draw(g, ed, art); };
    const select = (it) => { sel = it; q('.ed-sel').hidden = !it; if (it) { q('[type=range]').value = it.s; q('[type=color]').value = it.c || '#ffffff'; } };
    const add = (it) => { it = Object.assign({ x: .5, y: .4, s: 1 }, it); ed.o.push(it); select(it); redraw(); };
    const sticker = async (k) => {
      if (!clip) return say('Primero elige una canción');
      let text = `♪ ${clip.t}\n${clip.a}`;
      if (k === 'l') {
        const all = await SvMusicLyrics.load(clip);
        text = all ? SvMusicLyrics.windowLines(all, clip).slice(0, 5).map((l) => l.x).join('\n') : '';
        if (!text) return say('Esta canción no tiene letra sincronizada');
      } else art = clip.c ? await load(clip.c, true) : null;
      ed.o = ed.o.filter((i) => i.k === 't'); add({ k, text });
    };
    const close = () => ov.remove();
    async function publish() {
      let image = m.url;
      if (m.kind !== 'video') {
        const c = canvas(), x = c.getContext('2d', { willReadFrequently: true }), i = await load(m.url);
        if (!i) return say('No se pudo leer la foto');
        const s = Math.max(W / i.width, H / i.height); x.drawImage(i, (W - i.width * s) / 2, (H - i.height * s) / 2, i.width * s, i.height * s);
        grade(x, ed.f); draw(x, ed, art);
        image = URL.createObjectURL(await new Promise((ok) => c.toBlob(ok, 'image/jpeg', .9)));
      } else image = URL.createObjectURL(m.file);
      let me = storyUsers.find((u) => u.username === myUsername);
      if (!me) { me = { username: myUsername, avatar: usersData[myUsername].avatar, stories: [] }; storyUsers.push(me); }
      me.stories.unshift({ image, kind: m.kind, time: 'Ahora', seen: false, clip, edit: m.kind === 'video' ? ed : null });
      renderStoriesHeader(); close(); closeComposer();
    }
    if (clip) sticker('c');
    ov.onclick = async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const a = b.dataset.a;
      if (b.dataset.f) { ed.f = +b.dataset.f; media.style.filter = css(ed.f); ov.querySelectorAll('[data-f]').forEach((n) => n.classList.toggle('on', n === b)); }
      else if (a === 'x') close();
      else if (a === 'ok') { b.disabled = true; try { await publish(); } finally { b.disabled = false; } }
      else if (a === 'del') { ed.o = ed.o.filter((i) => i !== sel); select(null); redraw(); }
      else if (a === 'mu') { const c = await SvMusica.pick({ ctx: 'story' }); if (c) { clip = c; sticker('c'); } }
      else sticker(a);
    };
    q('[type=range]').oninput = (e) => { sel.s = +e.target.value; redraw(); };
    q('[type=color]').oninput = (e) => { sel.c = e.target.value; redraw(); };
    q('.ed-t').onkeydown = (e) => { const t = e.target.value.trim(); if (e.key === 'Enter' && t) { add({ k: 't', text: t }); e.target.value = ''; e.target.blur(); } };
    q('.ed-d').oninput = (e) => { ed.d = e.target.value; redraw(); };
    const pos = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
    cv.onpointerdown = (e) => {
      const [x, y] = pos(e);
      select([...ed.o].reverse().find((i) => Math.abs(x - i.x) * W <= i.w / 2 + 30 && Math.abs(y - i.y) * H <= i.h / 2 + 30) || null);
      if (!sel) return;
      const dx = sel.x - x, dy = sel.y - y; cv.setPointerCapture(e.pointerId);
      cv.onpointermove = (v) => { const [a, b] = pos(v); sel.x = a + dx; sel.y = b + dy; redraw(); };
    };
    cv.onpointerup = cv.onpointercancel = () => { cv.onpointermove = null; };
  }

  document.getElementById('fileInput').addEventListener('change', async () => {
    if (compType !== 'story') return;
    const prev = compFiles;   // el compositor prepara el archivo de forma asíncrona
    for (let i = 0; i < 200 && compFiles === prev; i++) await new Promise((r) => setTimeout(r, 50));
    if (compFiles !== prev && compFiles[0]) open(compFiles[0]);
  });

  const show = window.showFsStory;
  window.showFsStory = function () {
    const r = show.apply(this, arguments);
    try {
      const fs = document.getElementById('storyFs');
      fs.querySelectorAll('.ed-view').forEach((n) => n.remove());
      fs.querySelectorAll('.story-slide-video').forEach((v) => { v.style.filter = ''; });
      const st = currentSortedList[curUserIdx].stories[curStoryIdx], ed = st.edit;
      if (ed && Array.isArray(ed.o)) {
        const v = storySlideEls.current.querySelector('.story-slide-video'); if (v) v.style.filter = css(ed.f);
        const c = canvas(), g = c.getContext('2d'); c.className = 'ed-view'; fs.appendChild(c);
        const paint = (art) => { g.clearRect(0, 0, W, H); draw(g, { o: ed.o.slice(0, 12).map((i) => ({ ...i })), d: ed.d }, art); };
        paint(null); if (st.clip && st.clip.c) load(st.clip.c, true).then(paint);
      }
    } catch (e) { /* el editor nunca rompe el visor */ }
    return r;
  };
})();
