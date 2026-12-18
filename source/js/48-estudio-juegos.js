/* =====================================================
   48 — ESTUDIO DE JUEGOS (v82): crear, pintar, probar, compartir y «remixar»
   · Pestañas: Recursos (emoji, dibujo pintado a mano 16×16 o 24×24, imagen propia) · Jugador · Objetos · Reglas. Vista previa jugable al instante (con el dedo).
   · «Mis juegos» (en el dispositivo, hasta 12) y COMUNIDAD (servidor, migracion40.sql): publicar, buscar, jugar, remix (conserva al CREADOR; el PROPIETARIO pasa a ser quien lo remixa) y reportar.
   · En llamadas y salas el juego viaja por el canal de datos EN TROZOS (sendSpec/onChunk) y se valida con cleanGame al recibirlo: funciona sin servidor.
   · Todo color de la interfaz sale de los tokens --nu-*; los colores del lienzo de pintura son CONTENIDO de quien dibuja (como una foto).
   ===================================================== */
(function () {
  'use strict';
  const E = window.svEngine; if (!E || !window.svGames) return;
  const B = window.SvBackend, G = window.svGames, esc = (s) => escapeHtml(String(s == null ? '' : s));
  const toast = (t) => G.toast(t), net = () => !!(B && B.enabled && B.gamesOk);
  const PAL = ['#000000', '#ffffff', '#e53935', '#fb8c00', '#fdd835', '#43a047', '#00acc1', '#1e88e5', '#5e35b1', '#d81b60', '#8d6e63', '#9e9e9e', '#ffcc80', '#a5d6a7', '#90caf9', '#f48fb1'];
  const EMOJIS = ['🍎', '⭐', '💎', '🪙', '❤️', '🍕', '🍩', '🎈', '🔥', '💣', '👾', '🐟', '🦋', '⚽', '🌮', '🧺', '🚀', '🐱', '🛸', '🎁'];
  const NEED = { '': 'Nada (solo tocar)', boca: 'Boca abierta', sonrisa: 'Sonreír', parpadeo: 'Parpadear' }, FROM = { arriba: 'Desde arriba', abajo: 'Desde abajo', izq: 'Desde la izquierda', der: 'Desde la derecha', azar: 'De cualquier lado' }, CTRL = { x: 'Cabeza (izquierda ↔ derecha)', xy: 'Cabeza (en toda la pantalla)', boca: 'La boca', toque: 'El dedo' };
  let root = null, st = null, paintEl = null;

  /* ---------- Hoja base ---------- */
  function sheet(html, cls) { const s = document.createElement('div'); s.className = 'gs-sheet ' + (cls || ''); s.setAttribute('role', 'dialog'); s.setAttribute('aria-modal', 'true'); s.innerHTML = '<div class="gs-back"></div><div class="gs-card"><div class="gs-grip"></div><div class="gs-body">' + html + '</div></div>'; document.body.appendChild(s); const close = () => s.remove(); s.querySelector('.gs-back').addEventListener('click', close); s._close = close; return s; }
  const tagOf = (g) => (g.creator || g.owner ? 'Creador @' + (g.creator || '?') + ' · Propietario @' + (g.owner || g.creator || '?') : '');

  /* ---------- Mis juegos / comunidad (se pintan dentro del Hub) ---------- */
  function decorateHub(body, list, play, closeHub) {
    const mine = E.loadMine();
    mine.forEach((g) => { const r = list.querySelector('[data-g="u:' + g.id + '"]'); if (r) return; const b = document.createElement('div'); b.className = 'gs-mine'; b.dataset.g = 'u:' + g.id;
      b.innerHTML = '<button type="button" class="gm-game"><i></i><span><b></b><small></small></span><em></em></button><button type="button" class="gs-edit" aria-label="Editar">✎</button>'; b.querySelector('i').textContent = g.icon; b.querySelector('b').textContent = g.name; b.querySelector('small').textContent = tagOf(g) || g.how; b.querySelector('em').textContent = G._best('u:' + g.id) ? 'Récord ' + G._best('u:' + g.id) : '';
      b.querySelector('.gm-game').addEventListener('click', () => play('u:' + g.id)); b.querySelector('.gs-edit').addEventListener('click', () => { closeHub(); openStudio(g); }); list.appendChild(b); });
    const row = document.createElement('div'); row.className = 'gs-hubrow';
    row.innerHTML = '<button type="button" class="gm-primary" id="gsNew">＋ Crear mi juego</button><button type="button" class="gm-row" id="gsComm">Comunidad: juegos de otras personas</button>';
    body.appendChild(row); row.querySelector('#gsNew').addEventListener('click', () => { closeHub(); openStudio(null); }); row.querySelector('#gsComm').addEventListener('click', () => { closeHub(); openCommunity(); });
  }

  /* ---------- Pintar ---------- */
  function openPaint(init, done) {
    if (paintEl) return; const N0 = init && init.t === 'p' ? init.w : 16; let N = N0, pal = PAL.slice(), px = new Array(N * N).fill(-1), col = 0, tool = 'pen', undo = [], down = false;
    if (init && init.t === 'p') { init.pal.forEach((c, i) => { pal[i] = c; }); [...init.px].forEach((c, i) => { px[i] = c === '.' ? -1 : parseInt(c, 16); }); }
    const s = paintEl = sheet('<h4>Pintar</h4><canvas class="gs-cv" id="gsCv"></canvas><div class="gs-pal" id="gsPal"></div><div class="gs-tools"><button type="button" data-t="pen" class="on">✏️ Lápiz</button><button type="button" data-t="eraser">🧽 Borrar</button><button type="button" data-t="fill">🪣 Rellenar</button><button type="button" data-t="undo">↶ Deshacer</button><button type="button" data-t="clear">🗑 Limpiar</button></div>' +
      '<label class="gs-lab">Color propio <input type="color" id="gsPick" value="#000000"></label><div class="gs-two"><button type="button" class="gm-row" id="gsPCancel">Cancelar</button><button type="button" class="gm-primary" id="gsPOk">Listo</button></div>', 'gs-paint');
    const cv = s.querySelector('#gsCv'), g = cv.getContext('2d'); cv.width = cv.height = 320;
    const paint = () => { g.clearRect(0, 0, 320, 320); const k = 320 / N; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = y * N + x; g.fillStyle = (x + y) % 2 ? '#d8d8d8' : '#ececec'; g.fillRect(x * k, y * k, k, k); if (px[i] >= 0) { g.fillStyle = pal[px[i]]; g.fillRect(x * k, y * k, k, k); } } };
    const palEl = s.querySelector('#gsPal'), drawPal = () => { palEl.textContent = ''; pal.forEach((c, i) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'gs-sw' + (i === col ? ' on' : ''); b.style.background = c; b.setAttribute('aria-label', 'Color ' + (i + 1)); b.addEventListener('click', () => { col = i; tool = tool === 'eraser' ? 'pen' : tool; drawPal(); drawTools(); }); palEl.appendChild(b); }); };
    const drawTools = () => s.querySelectorAll('.gs-tools [data-t]').forEach((b) => b.classList.toggle('on', b.dataset.t === tool));
    const at = (e) => { const r = cv.getBoundingClientRect(), x = Math.floor((e.clientX - r.left) / r.width * N), y = Math.floor((e.clientY - r.top) / r.height * N); return x >= 0 && y >= 0 && x < N && y < N ? y * N + x : -1; };
    const flood = (i, to) => { const from = px[i]; if (from === to) return; const q = [i]; while (q.length) { const j = q.pop(); if (px[j] !== from) continue; px[j] = to; const x = j % N; if (x > 0) q.push(j - 1); if (x < N - 1) q.push(j + 1); if (j >= N) q.push(j - N); if (j < N * (N - 1)) q.push(j + N); } };
    const snap = () => { undo.push(px.slice()); if (undo.length > 20) undo.shift(); };
    const act = (e) => { const i = at(e); if (i < 0) return; if (tool === 'fill') { if (!down) return; snap(); flood(i, col); down = false; } else px[i] = tool === 'eraser' ? -1 : col; paint(); };
    cv.addEventListener('pointerdown', (e) => { e.preventDefault(); cv.setPointerCapture(e.pointerId); down = true; if (tool !== 'fill') snap(); act(e); }); cv.addEventListener('pointermove', (e) => { if (down && tool !== 'fill') act(e); }); cv.addEventListener('pointerup', () => { down = false; }); cv.addEventListener('pointercancel', () => { down = false; });
    s.querySelector('.gs-tools').addEventListener('click', (e) => { const b = e.target.closest('[data-t]'); if (!b) return; const t = b.dataset.t; if (t === 'undo') { if (undo.length) px = undo.pop(); paint(); } else if (t === 'clear') { snap(); px.fill(-1); paint(); } else { tool = t; drawTools(); } });
    s.querySelector('#gsPick').addEventListener('input', (e) => { pal[col] = e.target.value; drawPal(); paint(); });
    const closeP = () => { s.remove(); paintEl = null; }; s.querySelector('.gs-back').addEventListener('click', closeP); s.querySelector('#gsPCancel').addEventListener('click', closeP);
    s.querySelector('#gsPOk').addEventListener('click', () => { if (px.every((v) => v < 0)) { toast('Dibuja algo primero'); return; } const used = [...new Set(px.filter((v) => v >= 0))].sort((a, b) => a - b), map = {}; used.forEach((u, i) => { map[u] = i; });
      done({ t: 'p', w: N, h: N, pal: used.map((u) => pal[u].toLowerCase()), px: px.map((v) => (v < 0 ? '.' : map[v].toString(16))).join('') }); closeP(); });
    drawPal(); drawTools(); paint();
  }
  /* Imagen propia → data URI pequeña (webp/png/jpeg ≤ 45 000 caracteres) */
  function readImage(file) {
    return new Promise((res, rej) => {
      if (!file || !/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 6 * 1048576) { rej(new Error('Usa una imagen PNG, JPG o WebP de menos de 6 MB')); return; }
      const u = URL.createObjectURL(file), im = new Image(); im.onload = () => { URL.revokeObjectURL(u); let m = 128, d = '';
        for (let tries = 0; tries < 4; tries++) { const k = Math.min(1, m / Math.max(im.width, im.height)), cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(im.width * k)); cv.height = Math.max(1, Math.round(im.height * k)); cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
          d = cv.toDataURL('image/webp', .8); if (!/^data:image\/webp/.test(d)) d = cv.toDataURL('image/png'); if (d.length <= E.MAX_IMG) { res({ t: 'i', src: d, r: cv.height / cv.width }); return; } m = Math.round(m * .7); }
        rej(new Error('La imagen es demasiado pesada')); };
      im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('No se pudo leer la imagen')); }; im.src = u;
    });
  }

  /* ---------- Estudio ---------- */
  function openStudio(game) {
    if (root) return; const g = JSON.parse(JSON.stringify(game || E.blank())); const isNew = !game; st = { g, tab: 'rec', prev: null, loop: null, pt: { has: false, x: .5, y: .8 } };
    root = document.createElement('div'); root.className = 'gs-studio'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Estudio de juegos');
    root.innerHTML = '<div class="gs-top"><button type="button" class="gs-x" aria-label="Cerrar">✕</button><input class="gs-name" type="text" maxlength="30" aria-label="Nombre del juego"><button type="button" class="gs-save">Guardar</button></div>' +
      '<div class="gs-stage"><canvas class="gs-prev" width="300" height="400"></canvas><div class="gs-prevbar"><button type="button" id="gsRestart">↻ Reiniciar</button><span id="gsPrevInfo"></span><button type="button" id="gsPlay">▶ Jugar con la cara</button></div></div>' +
      '<div class="gs-tabs" role="tablist"><button type="button" data-tab="rec" class="on">Recursos</button><button type="button" data-tab="jug">Jugador</button><button type="button" data-tab="obj">Objetos</button><button type="button" data-tab="reg">Reglas</button><button type="button" data-tab="com">Compartir</button></div><div class="gs-panel" id="gsPanel"></div>';
    document.body.appendChild(root); root.querySelector('.gs-name').value = g.name;
    const close = () => { clearInterval(st.loop); root.remove(); root = null; st = null; };
    root.querySelector('.gs-x').addEventListener('click', close); st.close = close;
    root.querySelector('.gs-name').addEventListener('input', (e) => { g.name = e.target.value.slice(0, 30); });
    root.querySelector('.gs-save').addEventListener('click', () => { const r = save(); if (r.ok) { toast('Juego «' + r.game.name + '» guardado'); } else toast(r.why); });
    root.querySelector('.gs-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (!b) return; st.tab = b.dataset.tab; root.querySelectorAll('.gs-tabs [data-tab]').forEach((x) => x.classList.toggle('on', x === b)); drawPanel(); });
    const cv = root.querySelector('.gs-prev'); const onPt = (e) => { const r = cv.getBoundingClientRect(); st.pt.has = true; st.pt.x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); st.pt.y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)); };
    cv.addEventListener('pointerdown', onPt); cv.addEventListener('pointermove', onPt);
    root.querySelector('#gsRestart').addEventListener('click', restart);
    root.querySelector('#gsPlay').addEventListener('click', () => { const r = save(); if (!r.ok) { toast(r.why); return; } const key = E.keyOf(r.game); close(); G.arena({ id: key, seed: G.rndSeed() }); });
    restart(); drawPanel(); if (isNew) toast('Toca la vista previa para mover tu jugador');
    function save() { g.name = (root.querySelector('.gs-name').value || 'Mi juego').trim().slice(0, 30) || 'Mi juego'; g.icon = firstEmoji(g); return E.upsertMine(g); }
  }
  const firstEmoji = (g) => { const k = Object.keys(g.assets).find((x) => g.assets[x].t === 'e'); return k ? g.assets[k].e : '🎮'; };
  function restart() {
    if (!st) return; clearInterval(st.loop); const c = E.cleanGame(st.g), info = root.querySelector('#gsPrevInfo'); if (!c) { info.textContent = 'Añade recursos y objetos'; const x = root.querySelector('.gs-prev').getContext('2d'); x.clearRect(0, 0, 300, 400); return; }
    const eng = E.createEngine(c, E.mulberry32(7)), cv = root.querySelector('.gs-prev'), x = cv.getContext('2d'); let t = 0, last = performance.now(), over = 0;
    st.loop = setInterval(() => { const now = performance.now(), dt = Math.min(.1, (now - last) / 1000); last = now; x.fillStyle = '#1b1b1b'; x.fillRect(0, 0, 300, 400);
      if (!eng.over) { t += dt; eng.update(dt, { has: false, x: .5, y: .5, mx: .5, my: .6, mouth: 0, smile: 0, blink: 0, tilt: 0, tx: st.pt.x, ty: st.pt.y, th: st.pt.has }, t, 300 / 400); if (t > c.dur) eng.over = true; } else { over += dt; if (over > 1.5) { clearInterval(st.loop); info.textContent = 'Fin · ' + eng.score + ' pts'; } }
      x.fillStyle = '#fff'; eng.draw(x, 300, 400); info.textContent = eng.score + ' pts' + (eng.lives != null ? ' · ' + '❤'.repeat(Math.max(0, eng.lives)) : ''); }, 33);
  }

  /* ---------- Paneles ---------- */
  function lab(t, el) { const l = document.createElement('label'); l.className = 'gs-lab'; const s = document.createElement('span'); s.textContent = t; l.appendChild(s); l.appendChild(el); return l; }
  function select(map, cur, on) { const s = document.createElement('select'); Object.keys(map).forEach((k) => { const o = document.createElement('option'); o.value = k; o.textContent = map[k]; s.appendChild(o); }); s.value = cur; s.addEventListener('change', () => { on(s.value); restart(); }); return s; }
  function range(cur, lo, hi, step, fmt, on) { const w = document.createElement('div'); w.className = 'gs-rg'; const i = document.createElement('input'); i.type = 'range'; i.min = lo; i.max = hi; i.step = step; i.value = cur; const b = document.createElement('b'); b.textContent = fmt(cur); i.addEventListener('input', () => { b.textContent = fmt(+i.value); on(+i.value); restart(); }); w.appendChild(i); w.appendChild(b); return w; }
  function assetSelect(cur, on) { const m = {}; Object.keys(st.g.assets).forEach((k) => { const a = st.g.assets[k]; m[k] = a.t === 'e' ? a.e + ' ' + k : (a.t === 'p' ? '🎨 ' : '🖼️ ') + k; }); return select(m, cur, on); }
  function thumb(a) { const s = document.createElement('span'); s.className = 'gs-th'; if (a.t === 'e') s.textContent = a.e; else { const c = document.createElement('canvas'); c.width = c.height = 40; E.drawAsset(c.getContext('2d'), a, 20, 20, 36); s.appendChild(c); if (a.t === 'i') setTimeout(() => { c.getContext('2d').clearRect(0, 0, 40, 40); E.drawAsset(c.getContext('2d'), a, 20, 20, 36); }, 250); } return s; }
  const nextKey = () => { for (let i = 1; i < 99; i++) if (!st.g.assets['a' + i]) return 'a' + i; return null; };
  function drawPanel() {
    const p = root.querySelector('#gsPanel'), g = st.g; p.textContent = '';
    if (st.tab === 'rec') {
      const hint = document.createElement('p'); hint.className = 'gs-hint'; hint.textContent = 'Los recursos son las piezas de tu juego (máx. ' + E.MAX_ASSETS + '). Úsalos como jugador u objetos.'; p.appendChild(hint);
      const grid = document.createElement('div'); grid.className = 'gs-assets'; Object.keys(g.assets).forEach((k) => { const a = g.assets[k], b = document.createElement('div'); b.className = 'gs-asset'; b.appendChild(thumb(a)); const n = document.createElement('small'); n.textContent = k; b.appendChild(n);
        const bt = document.createElement('div'); bt.className = 'gs-ab'; if (a.t === 'p') { const e = document.createElement('button'); e.type = 'button'; e.textContent = '✎'; e.setAttribute('aria-label', 'Editar dibujo'); e.addEventListener('click', () => openPaint(a, (na) => { g.assets[k] = na; drawPanel(); restart(); })); bt.appendChild(e); }
        const d = document.createElement('button'); d.type = 'button'; d.textContent = '✕'; d.setAttribute('aria-label', 'Quitar ' + k); d.addEventListener('click', () => { if (Object.keys(g.assets).length <= 1) { toast('Necesitas al menos un recurso'); return; } const used = g.player.a === k || g.spawners.some((s) => s.a === k); if (used) { toast('Ese recurso se está usando: cámbialo antes'); return; } delete g.assets[k]; drawPanel(); restart(); }); bt.appendChild(d); b.appendChild(bt); grid.appendChild(b); }); p.appendChild(grid);
      const add = document.createElement('div'); add.className = 'gs-add'; add.innerHTML = '<button type="button" data-add="paint">🎨 Pintar</button><button type="button" data-add="img">🖼️ Imagen</button><button type="button" data-add="emoji">😀 Emoji</button>'; p.appendChild(add);
      const emo = document.createElement('div'); emo.className = 'gs-emo'; emo.hidden = true; EMOJIS.forEach((e) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = e; b.addEventListener('click', () => { const k = nextKey(); if (!k || Object.keys(g.assets).length >= E.MAX_ASSETS) { toast('Máximo ' + E.MAX_ASSETS + ' recursos'); return; } g.assets[k] = { t: 'e', e }; drawPanel(); restart(); }); emo.appendChild(b); }); p.appendChild(emo);
      const file = document.createElement('input'); file.type = 'file'; file.accept = 'image/png,image/jpeg,image/webp'; file.hidden = true; p.appendChild(file);
      file.addEventListener('change', async () => { const f = file.files && file.files[0]; file.value = ''; if (!f) return; try { const a = await readImage(f), k = nextKey(); g.assets[k] = a; drawPanel(); restart(); } catch (e) { toast(e.message || 'No se pudo usar esa imagen'); } });
      add.addEventListener('click', (e) => { const b = e.target.closest('[data-add]'); if (!b) return; if (Object.keys(g.assets).length >= E.MAX_ASSETS) { toast('Máximo ' + E.MAX_ASSETS + ' recursos'); return; }
        if (b.dataset.add === 'emoji') emo.hidden = !emo.hidden; else if (b.dataset.add === 'img') file.click(); else openPaint(null, (a) => { const k = nextKey(); g.assets[k] = a; drawPanel(); restart(); }); });
      const lg = document.createElement('p'); lg.className = 'gs-hint'; lg.textContent = 'Usa imágenes tuyas o con permiso. Se guardan en tu juego (y en la comunidad si lo publicas).'; p.appendChild(lg);
    } else if (st.tab === 'jug') {
      p.appendChild(lab('Quién eres', assetSelect(g.player.a, (v) => { g.player.a = v; }))); p.appendChild(lab('Cómo lo controlas', select(CTRL, g.player.c, (v) => { g.player.c = v; })));
      p.appendChild(lab('Tamaño', range(g.player.s, .06, .3, .01, (v) => Math.round(v * 100) + '%', (v) => { g.player.s = v; })));
      if (g.player.c === 'x') p.appendChild(lab('Altura', range(g.player.y, .5, .95, .01, (v) => Math.round(v * 100) + '%', (v) => { g.player.y = v; })));
      const n = document.createElement('p'); n.className = 'gs-hint'; n.textContent = g.player.c === 'toque' ? 'Con «El dedo» se juega tocando la pantalla; en llamadas y salas se usa la cabeza.' : 'En la vista previa mueves al jugador con el dedo. Al jugar de verdad se usa tu cara.'; p.appendChild(n);
    } else if (st.tab === 'obj') {
      g.spawners.forEach((s, i) => { const c = document.createElement('div'); c.className = 'gs-obj'; const h = document.createElement('h5'); h.textContent = 'Objeto ' + (i + 1); const del = document.createElement('button'); del.type = 'button'; del.className = 'gs-del'; del.textContent = 'Quitar'; del.addEventListener('click', () => { if (g.spawners.length <= 1) { toast('Necesitas al menos un objeto'); return; } g.spawners.splice(i, 1); drawPanel(); restart(); }); h.appendChild(del); c.appendChild(h);
        c.appendChild(lab('Recurso', assetSelect(s.a, (v) => { s.a = v; }))); c.appendChild(lab('Aparece', select(FROM, s.from, (v) => { s.from = v; })));
        c.appendChild(lab('Tamaño', range(s.s, .04, .25, .01, (v) => Math.round(v * 100) + '%', (v) => { s.s = v; }))); c.appendChild(lab('Velocidad', range(s.v, .1, 1.3, .05, (v) => v.toFixed(2), (v) => { s.v = v; })));
        c.appendChild(lab('Cada (segundos)', range(s.every, .3, 4, .1, (v) => v.toFixed(1) + ' s', (v) => { s.every = v; }))); c.appendChild(lab('Zigzag', range(s.wob, 0, .3, .01, (v) => Math.round(v * 100) + '%', (v) => { s.wob = v; })));
        const t = document.createElement('h6'); t.textContent = 'Si el jugador lo toca'; c.appendChild(t); c.appendChild(lab('Puntos', range(s.hit.pts, -50, 50, 1, (v) => (v > 0 ? '+' : '') + v, (v) => { s.hit.pts = v; }))); c.appendChild(lab('Vidas', range(s.hit.life, -3, 3, 1, (v) => (v > 0 ? '+' : '') + v, (v) => { s.hit.life = v; })));
        c.appendChild(lab('Hace falta', select(NEED, s.hit.need, (v) => { s.hit.need = v; })));
        const m = document.createElement('h6'); m.textContent = 'Si se escapa'; c.appendChild(m); c.appendChild(lab('Puntos', range(s.miss.pts, -50, 50, 1, (v) => (v > 0 ? '+' : '') + v, (v) => { s.miss.pts = v; }))); c.appendChild(lab('Vidas', range(s.miss.life, -3, 3, 1, (v) => (v > 0 ? '+' : '') + v, (v) => { s.miss.life = v; }))); p.appendChild(c); });
      const ad = document.createElement('button'); ad.type = 'button'; ad.className = 'gm-row'; ad.id = 'gsAddObj'; ad.textContent = '＋ Añadir objeto'; ad.addEventListener('click', () => { if (g.spawners.length >= E.MAX_SPAWN) { toast('Máximo ' + E.MAX_SPAWN + ' objetos'); return; } g.spawners.push({ a: Object.keys(g.assets)[0], s: .09, from: 'arriba', v: .4, every: 1.2, wob: 0, w: 3, hit: { pts: 1, life: 0, need: '', gone: true }, miss: { pts: 0, life: 0 } }); drawPanel(); restart(); }); p.appendChild(ad);
    } else if (st.tab === 'reg') {
      p.appendChild(lab('Duración', range(g.dur, 10, 90, 1, (v) => v + ' s', (v) => { g.dur = v; })));
      p.appendChild(lab('Vidas (0 = sin vidas)', range(g.lives, 0, 9, 1, (v) => (v ? '❤'.repeat(v) : 'Sin vidas'), (v) => { g.lives = v; })));
      p.appendChild(lab('Meta de puntos (0 = sin meta)', range(g.goal, 0, 200, 1, (v) => (v || 'Sin meta'), (v) => { g.goal = v; })));
      const how = document.createElement('input'); how.type = 'text'; how.maxLength = 140; how.value = g.how || ''; how.placeholder = 'Cómo se juega (opcional)'; how.addEventListener('input', () => { g.how = how.value.slice(0, 140); }); p.appendChild(lab('Cómo se juega', how));
    } else {
      share(p);
    }
  }

  /* ---------- Compartir: comunidad, llamadas, retos ---------- */
  function share(p) {
    const g = st.g, tag = document.createElement('p'); tag.className = 'gs-tagline'; tag.textContent = tagOf(g) || 'Se guardará a tu nombre'; p.appendChild(tag);
    const size = E.sizeOf(g), sz = document.createElement('p'); sz.className = 'gs-hint'; sz.textContent = 'Tamaño del juego: ' + Math.round(size / 1024) + ' KB de 58 KB'; p.appendChild(sz);
    const info = document.createElement('p'); info.className = 'gs-hint'; info.textContent = 'En llamadas y salas: abre «Efectos → Minijuegos» y elige tu juego. La otra persona lo recibe al instante, aunque no lo tenga.'; p.appendChild(info);
    const pub = document.createElement('button'); pub.type = 'button'; pub.className = 'gm-primary'; pub.id = 'gsPublish'; pub.textContent = g.remoteId ? 'Actualizar en la comunidad' : 'Publicar en la comunidad'; p.appendChild(pub);
    if (!net()) { pub.disabled = true; const n = document.createElement('p'); n.className = 'gs-hint'; n.textContent = 'La comunidad necesita sesión iniciada y la migración 40 en el servidor.'; p.appendChild(n); }
    pub.addEventListener('click', async () => { pub.disabled = true; try { const r = E.upsertMine(Object.assign(g, { name: root.querySelector('.gs-name').value || g.name })); if (!r.ok) throw new Error(r.why); const row = await B.publishGame({ id: g.remoteId || null, name: r.game.name, spec: E.specOf(r.game), remixOf: g.remixOf || null });
      g.remoteId = row.id; E.upsertMine(g); toast('Publicado en la comunidad ✓'); pub.textContent = 'Actualizar en la comunidad'; } catch (e) { toast(String(e.message || e).replace(/[<>&]/g, '')); } finally { pub.disabled = false; } });
    const del = document.createElement('button'); del.type = 'button'; del.className = 'gm-row gs-danger'; del.id = 'gsDelete'; del.textContent = 'Borrar este juego'; let armed = false;
    del.addEventListener('click', async () => { if (!armed) { armed = true; del.textContent = 'Toca otra vez para borrarlo'; setTimeout(() => { armed = false; del.textContent = 'Borrar este juego'; }, 3000); return; } try { if (g.remoteId && net()) await B.deleteGame(g.remoteId); } catch (e) { /* si ya no existe, se sigue */ } E.deleteMine(g.id); st.close(); toast('Juego borrado'); });
    p.appendChild(del);
  }

  /* ---------- Comunidad ---------- */
  async function openCommunity(onPick) {
    const s = sheet('<h4>Comunidad</h4><input class="gs-q" type="search" maxlength="40" placeholder="Buscar juegos" aria-label="Buscar juegos"><div class="gs-clist" id="gsCList"></div>', 'gs-comm'), list = s.querySelector('#gsCList');
    if (!net()) { list.innerHTML = '<p class="gs-hint">La comunidad necesita sesión iniciada en SOCIALINV.</p>'; return; }
    let t = null; const load = async (q) => { list.innerHTML = '<p class="gs-hint">Cargando…</p>'; try { const rows = await B.communityGames(q || ''); paintCommunity(list, rows, s, onPick); } catch (e) { list.innerHTML = ''; const p = document.createElement('p'); p.className = 'gs-hint'; p.textContent = 'No se pudo cargar la comunidad: ' + String(e.message || e).replace(/[<>&]/g, ''); list.appendChild(p); } };
    s.querySelector('.gs-q').addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => load(e.target.value.trim()), 350); }); load('');
  }
  function fromRow(r) {
    if (!r || typeof r !== 'object' || !r.id || !r.spec) return null; const c = E.cleanGame(Object.assign({}, r.spec, { id: r.id, creator: r.creator && r.creator.username, owner: r.owner && r.owner.username, remixOf: r.remix_of || '' }));
    if (!c) return null; c.name = String(r.name || c.name).slice(0, 30); return c;
  }
  function paintCommunity(list, rows, sh, onPick) {
    list.textContent = ''; const gs = (rows || []).map(fromRow).filter(Boolean); if (!gs.length) { const p = document.createElement('p'); p.className = 'gs-hint'; p.textContent = 'Aún no hay juegos. ¡Publica el primero!'; list.appendChild(p); return; }
    gs.forEach((g) => { const r = document.createElement('div'); r.className = 'gs-crow'; r.dataset.id = g.id; r.innerHTML = '<i></i><span><b></b><small></small></span><div><button type="button" data-a="play">' + (onPick ? 'Elegir' : 'Jugar') + '</button><button type="button" data-a="remix">Remix</button><button type="button" data-a="rep" aria-label="Reportar">⚑</button></div>';
      r.querySelector('i').textContent = g.icon; r.querySelector('b').textContent = g.name; r.querySelector('small').textContent = tagOf(g);
      r.addEventListener('click', async (e) => { const b = e.target.closest('[data-a]'); if (!b) return; const a = b.dataset.a;
        if (a === 'play') { const k = E.register(g, true); sh._close(); if (onPick) onPick(k); else G.arena({ id: k, seed: G.rndSeed() }); }
        else if (a === 'remix') { const mine = Object.assign({}, g, { id: E.newId(), owner: typeof myUsername === 'string' ? myUsername : '', remixOf: g.id }); delete mine.remoteId; sh._close(); const res = E.upsertMine(mine); if (!res.ok) { toast(res.why); return; } toast('Remix creado: el creador sigue siendo @' + (g.creator || '?')); openStudio(res.game); }
        else { b.disabled = true; try { await B.reportGame(g.id, 'otro'); toast('Gracias, lo revisaremos'); } catch (er) { toast(String(er.message || er).replace(/[<>&]/g, '')); } } });
      list.appendChild(r); });
  }
  /* Abrir un juego de la comunidad por enlace #juego-… */
  async function openRemote(c) {
    const uuid = c.id.slice(2); if (!net()) { toast('Necesitas iniciar sesión para abrir este juego'); return; }
    try { const row = await B.gameById(uuid), g = fromRow(row); if (!g) throw new Error('Ese juego ya no está disponible'); const k = E.register(g, true); G.challenge({ id: k, seed: c.seed, score: c.score, from: c.from }); } catch (e) { toast(String(e.message || e).replace(/[<>&]/g, '')); }
  }
  /* Resolver un juego por clave (para jugarlo desde un reel): propio, ya registrado o de la comunidad */
  async function resolve(key) { if (G.has(key)) return key; if (/^u:[0-9a-f-]{36}$/i.test(key) && net()) { const g = fromRow(await B.gameById(key.slice(2))); if (g) return E.register(g, true); } return null; }

  /* ---------- Envío de un juego por el canal de datos (llamadas y salas), en trozos validados al llegar ---------- */
  const CH = 3000, MAXCH = 30, inbox = new Map();
  function sendSpec(key, send) {
    const inf = G.info(key), spec = (E.loadMine().find((x) => 'u:' + x.id === key)) || (inf && inf.spec) || null; if (!spec) return;
    const s = JSON.stringify(Object.assign({}, spec, { id: spec.id })), n = Math.ceil(s.length / CH); if (n > MAXCH) return;
    for (let i = 0; i < n; i++) send({ t: 'gs', k: key, i, n, d: s.slice(i * CH, (i + 1) * CH) });
  }
  function onChunk(m, who) {
    if (typeof m.k !== 'string' || !/^u:[A-Za-z0-9_-]{3,40}$/.test(m.k) || !Number.isInteger(m.i) || !Number.isInteger(m.n) || m.n < 1 || m.n > MAXCH || m.i < 0 || m.i >= m.n || typeof m.d !== 'string' || m.d.length > CH) return;
    let e = inbox.get(m.k + who); if (!e || e.n !== m.n || m.i === 0) { e = { n: m.n, parts: new Array(m.n).fill(null), t: Date.now() }; inbox.set(m.k + who, e); if (inbox.size > 8) inbox.delete(inbox.keys().next().value); }
    e.parts[m.i] = m.d; if (e.parts.some((x) => x === null)) return; inbox.delete(m.k + who);
    let spec; try { spec = JSON.parse(e.parts.join('')); } catch (er) { return; } const c = E.cleanGame(spec); if (!c || 'u:' + c.id !== m.k) return;
    const mine = E.loadMine().find((x) => x.id === c.id); if (mine) return;   // ya lo tienes: no se pisa
    E.register(c, true);
  }

  window.svStudio = { open: openStudio, community: openCommunity, decorateHub, openRemote, resolve, sendSpec, onChunk, fromRow, paint: openPaint, _state: () => st };
  G.studio = openStudio; G.community = openCommunity;
})();
