/* SOCIALINV · 59 — Editor de historias DENTRO de «Nueva Historia». Publica con el flujo de siempre:
   sin cambios no toca nada; en fotos entrega un JPEG ya pintado; en vídeos añade `edit` y el visor lo dibuja. */
(function () {
  'use strict';
  const W = 1080, H = 1920, FONT = 'Roboto, system-ui, sans-serif';
  const F = [['Normal',1,1,1,0],['Vivo',1.08,1.18,1.65,0],['Cálido',1.06,1,1.25,.45],['Suave',1.16,.82,.82,0],['B/N',1.02,1.2,0,0],['Retro',1.04,.9,.7,.7],['Drama',.85,1.5,1.2,0]];
  const FF = [[FONT, 700], ['Georgia, serif', 700], ['monospace', 700], ['cursive', 400]];   // letras del texto
  const EMOJIS = ['😀','😂','🥰','😍','😎','🤩','🥳','😭','😡','🤔','👍','👏','🙌','🔥','❤️','💔','✨','🎉','🎂','🌹','🌈','☀️','🌙','⭐','⚽','🎵','🍕','☕','🐶','🐱','📍','💯'];
  const css = (i) => { const f = F[i] || F[0]; return `brightness(${f[1]}) contrast(${f[2]}) saturate(${f[3]}) sepia(${f[4]})`; };
  const load = (src, cors) => new Promise((ok) => { const i = new Image(); if (cors) i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
  const cvs = (w = W, h = H) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; };
  const say = (t) => window.showAppToast && showAppToast(t);
  let st = null, busy = false;

  function wrap(g, t, max) { const out = []; for (const p of String(t).split('\n')) { let l = ''; for (const w of p.split(' ')) { const n = l ? l + ' ' + w : w; if (l && g.measureText(n).width > max) { out.push(l); l = w; } else l = n; } out.push(l); } return out; }
  function box(g, x, y, w, h, r) { g.beginPath(); g[g.roundRect ? 'roundRect' : 'rect'](x, y, w, h, r); }
  function describe(g, text) {
    g.save(); g.font = `500 44px ${FONT}`; g.textBaseline = 'middle';
    const L = wrap(g, text, 940).slice(0, 4), top = H - 260 - L.length * 58, gr = g.createLinearGradient(0, top - 160, 0, H);
    gr.addColorStop(0, '#0000'); gr.addColorStop(1, '#000c'); g.fillStyle = gr; g.fillRect(0, top - 160, W, H - top + 160);
    g.fillStyle = '#fff'; L.forEach((l, i) => g.fillText(l, 70, top + i * 58)); g.restore();
  }
  function draw(g, ed, art) {
    if (ed.d) describe(g, ed.d);   // debajo de lo que coloque la persona
    for (const it of ed.o) {
      g.save();
      if (it.k === 'p') {   // trazo dibujado con el dedo
        const p = Array.isArray(it.p) ? it.p : []; g.strokeStyle = it.c || '#fff'; g.lineWidth = Math.min(60, it.w0 || 14); g.lineCap = g.lineJoin = 'round'; g.beginPath();
        p.forEach(([a, b], n) => (n ? g.lineTo(a * W, b * H) : g.moveTo(a * W, b * H))); if (p.length === 1) g.lineTo(p[0][0] * W + .1, p[0][1] * H); g.stroke(); g.restore(); continue;
      }
      const x = it.x * W, y = it.y * H, s = it.s; g.textBaseline = 'middle';
      if (it.k === 'c') {
        const w = it.w = 760 * s, h = it.h = 220 * s, L = x - w / 2, T = y - h / 2;
        g.fillStyle = '#fffffff0'; box(g, L, T, w, h, 60 * s); g.fill();
        g.fillStyle = '#161816'; g.font = `700 ${46 * s}px ${FONT}`; g.fillText(it.text, L + 226 * s, y - 28 * s, 500 * s);
        g.fillStyle = '#777'; g.font = `400 ${38 * s}px ${FONT}`; g.fillText(it.a || '', L + 226 * s, y + 36 * s, 500 * s);
        box(g, L + 22 * s, T + 22 * s, 176 * s, 176 * s, 40 * s); g.fill(); g.clip(); if (art) g.drawImage(art, L + 22 * s, T + 22 * s, 176 * s, 176 * s);
      } else {
        const px = (it.k === 't' ? 84 : 58) * s, [fam, weight] = FF[it.fn] || FF[0]; g.font = `${weight} ${px}px ${fam}`; g.textAlign = 'center';
        const L = wrap(g, it.text, 940); it.h = L.length * px * 1.25; it.w = Math.max(...L.map((l) => g.measureText(l).width));
        if (it.bg) {   // texto sobre una etiqueta
          g.fillStyle = it.c || '#fff';
          L.forEach((l, i) => { const w = g.measureText(l).width + px * .7; box(g, x - w / 2, y - it.h / 2 + i * px * 1.25, w, px * 1.25, px * .3); g.fill(); });
          g.fillStyle = /^#(fff|ffffff|ffd23f|3ddc97)$/i.test(it.c || '#fff') ? '#161816' : '#fff';
        } else { g.fillStyle = it.c || '#fff'; g.shadowColor = '#000a'; g.shadowBlur = 16; }
        L.forEach((l, i) => g.fillText(l, x, y - it.h / 2 + (i + .5) * px * 1.25));
      }
      g.restore();
    }
  }
  async function bake(url, ed, art) {
    const i = await load(url); if (!i) return null;
    const c = cvs(), g = c.getContext('2d', { willReadFrequently: true }), k = Math.max(W / i.width, H / i.height);
    g.drawImage(i, (W - i.width * k) / 2, (H - i.height * k) / 2, i.width * k, i.height * k);
    if (ed.f) {   // píxel a píxel: Safari no soporta ctx.filter
      const [, b, co, sa, p] = F[ed.f], im = g.getImageData(0, 0, W, H), d = im.data;
      for (let n = 0; n < d.length; n += 4) {
        let r = (d[n] * b - 128) * co + 128, v = (d[n + 1] * b - 128) * co + 128, a = (d[n + 2] * b - 128) * co + 128;
        const l = .213 * r + .715 * v + .072 * a; r = l + (r - l) * sa; v = l + (v - l) * sa; a = l + (a - l) * sa;
        d[n] = r + p * (.393 * r + .769 * v + .189 * a - r); d[n + 1] = v + p * (.349 * r + .686 * v + .168 * a - v); d[n + 2] = a + p * (.272 * r + .534 * v + .131 * a - a);
      }
      g.putImageData(im, 0, 0);
    }
    draw(g, ed, art);
    return new Promise((ok) => c.toBlob(ok, 'image/jpeg', .9));
  }

  /* Copia en Descargas (en la app) o descarga normal (en el navegador) */
  function saveCopy(blob) {
    const a = window.AndroidApp;
    if (a && a.save) { const r = new FileReader(); r.onload = () => a.save(String(r.result).split(',')[1], 'historia-' + Date.now() + '.jpg', 'image/jpeg'); r.readAsDataURL(blob); return; }
    const l = el('<a download="historia.jpg"></a>'); l.href = URL.createObjectURL(blob); l.click(); setTimeout(() => URL.revokeObjectURL(l.href), 5000);
  }
  function mount(f) {
    const ed = { f: 0, o: [] }, video = f.kind === 'video';
    const tool = (a, icon, name) => `<button data-a="${a}" aria-label="${name}" title="${name}"><i>${icon}</i></button>`;
    const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
    const root = el(`<div class="ed-root"><div class="ed-stage">${video ? '<video class="ed-media" autoplay loop muted playsinline></video>' : '<img class="ed-media" alt="">'}<canvas width="${W}" height="${H}"></canvas>
      <button class="ed-x" aria-label="Descartar">✕</button>
      <div class="ed-rail">${tool('t', 'Aa', 'Texto')}${tool('s', svg('<circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/>'), 'Stickers')}${tool('d', svg('<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'), 'Dibujar')}${tool('m', svg('<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>'), 'Música')}${tool('f', svg('<path d="M12 3l1.8 4.9L19 10l-5.2 2.1L12 17l-1.8-4.9L5 10l5.2-2.1z"/>'), 'Filtros')}${video ? '' : tool('g', svg('<path d="M12 4v12M7 11l5 5 5-5M5 20h14"/>'), 'Guardar')}</div></div></div>`);
    const body = composer.querySelector('.composer-body'); body.insertBefore(root, body.querySelector('.composer-caption'));
    const foot = el('<div class="ed-foot"><button type="button" class="ed-mine"><img alt="">Tu historia</button><button type="button" class="ed-go" aria-label="Publicar historia">➜</button></div>');
    const me0 = window.usersData && usersData[window.myUsername]; foot.querySelector('img').src = (me0 && me0.avatar) || 'source/imgs/user-default.png';
    foot.onclick = (e) => { if (e.target.closest('button') && !composer.classList.contains('ed-panel')) compPublish.click(); };
    body.appendChild(foot);
    composer.classList.add('ed-on');
    const cap = document.getElementById('composerCaptionDiv'); if (cap) cap.dataset.placeholder = 'Añade un pie de foto…';
    const q = (s) => root.querySelector(s), stage = q('.ed-stage'), media = q('.ed-media'), cv = q('canvas'), g = cv.getContext('2d');
    media.src = f.url;
    const me = st = { f, ed, art: null, root, foot };
    let pen = null;   // color y grosor mientras se dibuja
    const redraw = () => { g.clearRect(0, 0, W, H); draw(g, ed, me.art); };

    function panel(node, host, onClose) {   // se cierra con «Listo», la flecha o el botón atrás
      host.appendChild(node); composer.classList.add('ed-panel');
      pushNavView(() => { if (onClose) onClose(); node.remove(); composer.classList.remove('ed-panel'); });
      node.querySelector('.ed-ok').onclick = () => closeTopNavView();
      return node;
    }
    function textMode(it) {
      const isNew = !it; if (isNew) it = { k: 't', x: .5, y: .45, s: 1, c: '#ffffff', text: '' };
      const p = el(`<div class="ed-txt"><button class="ed-ok">Listo</button><div class="ed-style"><button type="button" class="ed-font">Clásica</button><button type="button" class="ed-bg" aria-label="Fondo del texto">A</button></div><input class="ed-size" type="range" min=".5" max="2.5" step=".05" aria-label="Tamaño"><input class="ed-in" maxlength="120" placeholder="Escribe…">
        <div class="ed-dots">${['#ffffff','#161816','#ff4d57','#ffd23f','#3ddc97','#4d8dff','#b56bff'].map((c) => `<button data-c="${c}" style="background:${c}" aria-label="Color"></button>`).join('')}</div></div>`);
      const inp = p.querySelector('.ed-in'), size = p.querySelector('.ed-size');
      inp.value = it.text; inp.style.color = it.c; size.value = it.s;
      ed.o = ed.o.filter((i) => i !== it); redraw();
      p.querySelector('.ed-dots').onclick = (e) => { const c = e.target.dataset.c; if (c) { it.c = c; inp.style.color = c; } };
      size.oninput = () => { it.s = +size.value; inp.style.fontSize = 28 * it.s + 'px'; };
      inp.onkeydown = (e) => { if (e.key === 'Enter') closeTopNavView(); };
      const FONTS = ['Clásica', 'Serif', 'Máquina', 'Firma'], look = () => { inp.style.fontFamily = (FF[it.fn || 0] || FF[0])[0]; p.querySelector('.ed-font').textContent = FONTS[it.fn || 0]; p.querySelector('.ed-bg').classList.toggle('on', !!it.bg); };
      p.querySelector('.ed-font').onclick = () => { it.fn = ((it.fn || 0) + 1) % FF.length; look(); };
      p.querySelector('.ed-bg').onclick = () => { it.bg = !it.bg; look(); };
      look(); size.oninput();
      panel(p, stage, () => { it.text = inp.value.trim(); if (it.text) ed.o.push(it); redraw(); });
      inp.focus();
    }
    async function sticker(k) {   // k: 'c' portada · 'l' letra · 'n' solo audio
      const clip = compClip; let it = null;
      if (clip && k === 'c') { me.art = clip.c ? await load(clip.c, true) : null; it = { k, x: .4, y: .66, s: 1, text: clip.t, a: clip.a }; }
      if (clip && k === 'l') {
        const all = await SvMusicLyrics.load(clip);
        const text = all ? SvMusicLyrics.windowLines(all, clip).slice(0, 5).map((l) => l.x).join('\n') : '';
        if (!text) { say('Esta canción no tiene letra sincronizada'); return false; }
        it = { k, x: .5, y: .55, s: 1, c: '#ffffff', text };
      }
      ed.o = ed.o.filter((i) => i.k !== 'c' && i.k !== 'l'); if (it) ed.o.push(it); me.mode = k; redraw(); return true;
    }
    async function choose() {
      const c = await SvMusica.pick({ ctx: 'story' }); if (!c) return false;
      await new Promise((ok) => setTimeout(ok, 160));
      compClip = c; if (window.svComposerMusic) svComposerMusic.sync();
      if (!(await sticker(me.mode || 'c'))) await sticker('c');
      return true;
    }
    async function music(k) {
      if (!compClip && !(await choose())) return;
      if (k) await sticker(k);
      const p = el(`<div class="ed-sheet"><div class="ed-card"><i>♫</i><div><b></b><small></small></div><button data-a="ch">Cambiar</button></div>
        <div class="ed-seg"><button data-k="c">Portada</button><button data-k="l">Letra</button><button data-k="n">Solo audio</button></div>
        <button class="ed-link" data-a="no">Quitar canción</button><button class="ed-ok">Listo</button></div>`);
      const paint = () => { p.querySelector('b').textContent = compClip.t; p.querySelector('small').textContent = compClip.a; p.querySelectorAll('[data-k]').forEach((b) => b.classList.toggle('on', b.dataset.k === me.mode)); };
      p.onclick = async (e) => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.k) await sticker(b.dataset.k);
        else if (b.dataset.a === 'ch') await choose();
        else if (b.dataset.a === 'no') { compClip = null; if (window.svComposerMusic) svComposerMusic.sync(); await sticker('n'); return closeTopNavView(); }
        else return;
        paint();
      };
      paint(); panel(p, root);
    }
    function filters() {
      let thumb = f.url;
      if (video) { const c = cvs(108, 192); try { c.getContext('2d').drawImage(media, 0, 0, 108, 192); thumb = c.toDataURL('image/jpeg'); } catch (e) { /* sin fotograma */ } }
      const p = el(`<div class="ed-sheet"><b>Filtros</b><div class="ed-row">${F.map((x, i) => `<button data-f="${i}" class="${i === ed.f ? 'on' : ''}"><i style="background-image:url('${thumb}');filter:${css(i)}!important"></i>${x[0]}</button>`).join('')}</div><button class="ed-ok">Listo</button></div>`);
      p.querySelector('.ed-row').onclick = (e) => { const b = e.target.closest('[data-f]'); if (!b) return; ed.f = +b.dataset.f; media.style.setProperty('filter', css(ed.f), 'important'); p.querySelectorAll('[data-f]').forEach((n) => n.classList.toggle('on', n === b)); };
      panel(p, root);
    }
    function stickers() {
      const p = el(`<div class="ed-sheet"><div class="ed-tags"><button data-t="h">🕒 Hora</button><button data-t="u">📍 Ubicación</button><button data-t="m">@ Mención</button></div><div class="ed-emojis">${EMOJIS.map((x) => `<button data-e="${x}">${x}</button>`).join('')}</div><button class="ed-ok">Cerrar</button></div>`);
      p.onclick = (e) => {
        const b = e.target.closest('button'); if (!b || b.classList.contains('ed-ok')) return;
        const add = (text, extra) => { if (ed.o.filter((i) => i.k === 't').length >= 20) return say('Ya hay muchos stickers'); ed.o.push(Object.assign({ k: 't', x: .5, y: .35 + (ed.o.length % 5) * .07, s: 1, c: '#ffffff', text }, extra)); redraw(); closeTopNavView(); };
        if (b.dataset.e) return add(b.dataset.e, { s: 2 });
        if (b.dataset.t === 'h') return add(new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }), { bg: true });
        const q2 = b.dataset.t === 'u' ? 'Escribe el lugar' : 'Escribe el nombre de usuario';
        const form = el(`<div class="ed-ask"><input maxlength="40" placeholder="${q2}"><button type="button">Añadir</button></div>`);
        p.querySelector('.ed-emojis').replaceWith(form);
        form.querySelector('button').onclick = (x) => { x.stopPropagation(); const t = form.querySelector('input').value.trim(); if (t) add(b.dataset.t === 'u' ? '📍 ' + t : '@' + t.replace(/^@/, ''), { bg: true, s: .8 }); };
        form.querySelector('input').focus();
      };
      panel(p, root);
    }
    function drawing() {
      pen = { c: '#ffffff', w0: 14 };
      const p = el(`<div class="ed-pen"><button class="ed-ok">Listo</button><button type="button" class="ed-undo">Deshacer</button><input class="ed-size" type="range" min="4" max="50" value="14" aria-label="Grosor">
        <div class="ed-dots">${['#ffffff','#161816','#ff4d57','#ffd23f','#3ddc97','#4d8dff','#b56bff'].map((c) => `<button data-c="${c}" style="background:${c}" aria-label="Color"></button>`).join('')}</div></div>`);
      p.querySelector('.ed-dots').onclick = (e) => { if (e.target.dataset.c) pen.c = e.target.dataset.c; };
      p.querySelector('.ed-size').oninput = (e) => { pen.w0 = +e.target.value; };
      p.querySelector('.ed-undo').onclick = () => { for (let i = ed.o.length - 1; i >= 0; i--) if (ed.o[i].k === 'p') { ed.o.splice(i, 1); break; } redraw(); };
      panel(p, stage, () => { pen = null; });
    }
    async function keep() {   // guarda una copia de la foto ya editada
      const blob = await bake(f.url, { f: ed.f, o: ed.o, d: compCaption.value.trim() }, me.art); if (!blob) return say('No se pudo guardar');
      saveCopy(blob);
    }
    q('.ed-rail').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; const a = b.dataset.a; if (a === 't') textMode(); else if (a === 'f') filters(); else if (a === 's') stickers(); else if (a === 'd') drawing(); else if (a === 'g') keep(); else music(null); };
    q('.ed-x').onclick = () => { if (ed.o.length && !confirm('¿Descartar los cambios?')) return; const x = compPreview.querySelector('[data-act="composerClear"]'); if (x) x.click(); closeTopNavView(); };

    const pts = new Map(); let drag = null;   // un dedo mueve, dos cambian el tamaño
    const pos = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
    const gap = () => { const [a, b] = [...pts.values()]; return Math.hypot(a[0] - b[0], (a[1] - b[1]) * H / W); };
    let stroke = null;
    const r3 = (n) => Math.round(Math.min(1.1, Math.max(-.1, n)) * 1000) / 1000;
    const points = () => ed.o.reduce((n, i) => n + (i.k === 'p' ? i.p.length : 0), 0);
    cv.onpointerdown = (e) => {
      cv.setPointerCapture(e.pointerId); const [x, y] = pos(e);
      if (pen) { if (points() >= 700) return say('Llegaste al máximo de dibujo'); stroke = { k: 'p', c: pen.c, w0: pen.w0, p: [[r3(x), r3(y)]] }; ed.o.push(stroke); return redraw(); }
      pts.set(e.pointerId, [x, y]);
      if (pts.size === 2 && drag) { drag.gap = gap(); drag.s = drag.it.s; drag.moved = true; return; }
      const it = [...ed.o].reverse().find((i) => i.k !== 'p' && Math.abs(x - i.x) * W <= i.w / 2 + 40 && Math.abs(y - i.y) * H <= i.h / 2 + 40);
      drag = it ? { it, dx: it.x - x, dy: it.y - y, x, y, moved: false } : null;
    };
    cv.onpointermove = (e) => {
      if (stroke) { const [x, y] = pos(e), last = stroke.p[stroke.p.length - 1]; if (Math.hypot(x - last[0], y - last[1]) > .012 && points() < 700) { stroke.p.push([r3(x), r3(y)]); redraw(); } return; }
      if (!pts.has(e.pointerId)) return; const [x, y] = pos(e); pts.set(e.pointerId, [x, y]); if (!drag) return;
      if (pts.size === 2 && drag.gap) drag.it.s = Math.min(2.5, Math.max(.4, drag.s * gap() / drag.gap));
      else if (!drag.gap) { if (Math.hypot(x - drag.x, y - drag.y) > .015) drag.moved = true; drag.it.x = x + drag.dx; drag.it.y = y + drag.dy; }
      redraw();
    };
    cv.onpointerup = cv.onpointercancel = (e) => { stroke = null; pts.delete(e.pointerId); if (pts.size) return; const d = drag; drag = null; if (d && !d.moved && d.it.k === 't' && e.type === 'pointerup') textMode(d.it); };
    if (compClip) sticker('c');
  }
  function unmount() { if (!st) return; st.root.remove(); st.foot.remove(); st = null; composer.classList.remove('ed-on', 'ed-panel'); }
  function sync() { const f = compType === 'story' && compFiles[0]; if (st && st.f === f) return; unmount(); if (f) mount(f); }
  const render = window.renderComposer; window.renderComposer = function () { const r = render.apply(this, arguments); try { sync(); } catch (e) { console.error(e); unmount(); } return r; };
  const closeC = window.closeComposer; window.closeComposer = function () { const r = closeC.apply(this, arguments); unmount(); return r; };

  const publish = compPublish.onclick;
  compPublish.onclick = async function (e) {
    if (!st || compType !== 'story') return publish.call(this, e);
    if (busy) return; busy = true;
    try {
      const orig = compFiles[0], ed = { f: st.ed.f, o: st.ed.o, d: compCaption.value.trim() }, edited = !!(ed.f || ed.o.length || ed.d);
      if (edited && orig.kind !== 'video') {
        const blob = await bake(orig.url, ed, st.art); if (!blob) return say('No se pudo preparar la foto');
        compFiles[0] = Object.assign({}, orig, { file: new File([blob], 'historia.jpg', { type: 'image/jpeg' }), url: URL.createObjectURL(blob) });
      }
      const copy = orig.kind !== 'video' && localStorage.getItem('sv_story_copy') === '1' ? compFiles[0].file : null;
      await publish.call(this, e);
      if (compPublished && copy) saveCopy(copy);
      if (!compPublished) compFiles[0] = orig;
      else if (edited && orig.kind === 'video') { const u = storyUsers.find((x) => x.username === myUsername); if (u && u.stories[0] && u.stories[0].image === orig.url) u.stories[0].edit = ed; }
    } finally { busy = false; }
  };

  const B = window.SvBackend;
  if (B && B.createStory) {   // sin la migración, el vídeo se publica igualmente (sin adornos)
    const create = B.createStory;
    B.createStory = async function (a) {
      try { return await create.call(this, a); } catch (err) {
        if (!a.edit || !/'edit'|column.*edit/i.test(err.message)) throw err;
        say('Publicado sin texto ni filtros: falta la migración del editor');
        return create.call(this, Object.assign({}, a, { edit: null }));
      }
    };
  }

  const show = window.showFsStory;
  window.showFsStory = function () {
    const r = show.apply(this, arguments);
    try {
      const fs = document.getElementById('storyFs');
      fs.querySelectorAll('.ed-view').forEach((n) => n.remove());
      fs.querySelectorAll('.story-slide-video').forEach((v) => { v.style.filter = ''; });
      const s = currentSortedList[curUserIdx].stories[curStoryIdx], ed = s.edit;
      if (ed && Array.isArray(ed.o)) {
        const v = storySlideEls.current.querySelector('.story-slide-video'); if (v) v.style.setProperty('filter', css(ed.f), 'important');
        const c = cvs(), g = c.getContext('2d'); c.className = 'ed-view'; fs.appendChild(c);
        const paint = (art) => { g.clearRect(0, 0, W, H); draw(g, { o: ed.o.slice(0, 60).map((i) => Object.assign({}, i)), d: ed.d }, art); };
        paint(null); if (s.clip && s.clip.c) load(s.clip.c, true).then(paint);
      }
    } catch (e) { /* nunca rompe el visor */ }
    return r;
  };
})();
