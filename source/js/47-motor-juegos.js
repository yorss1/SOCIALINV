/* =====================================================
   47 — MOTOR DE JUEGOS con recursos (v82)
   · Un JUEGO es un JSON pequeño (≤ 60 KB) que describe: recursos (emoji, dibujos pintados a mano o imágenes propias), un jugador (con cómo se controla:
     cabeza, boca, dedo), hasta 6 tipos de objetos que aparecen y se mueven, y reglas (qué pasa al tocarlos o dejarlos pasar: puntos, vidas, gesto necesario),
     más duración, vidas y meta. NO hay código dentro de un juego: solo datos que este motor valida y ejecuta, así que un juego ajeno no puede hacer nada más
     que dibujar y puntuar (no hay `eval`, ni red, ni acceso al resto de la app).
   · `cleanGame` limpia TODO lo que viene de fuera (almacén, llamada, servidor): valores acotados, claves permitidas, imágenes solo `data:image/(png|webp|jpeg)`.
   · La partida es determinista por semilla (misma semilla = mismos objetos en los mismos momentos): sirve para retos, llamadas y salas.
   · Se registra en 46-minijuegos.js con la clave `u:<id>`; las demás personas lo reciben por el canal de datos (en trozos) o por la comunidad (servidor).
   · Etiquetas: cada juego lleva CREADOR (quien lo hizo primero) y PROPIETARIO (quien lo tiene ahora); se dibujan sobre la partida.
   ===================================================== */
(function () {
  'use strict';
  const KEY = 'socialinv_games_v1', MAX_MINE = 12, MAX_ASSETS = 12, MAX_SPAWN = 6, MAX_BYTES = 60000, MAX_IMG = 45000;
  const num = (v, lo, hi, d) => { v = Number(v); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
  const int = (v, lo, hi, d) => Math.round(num(v, lo, hi, d));
  const COLOR = /^#[0-9a-fA-F]{6}$/, IMG = /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/=]+$/, AKEY = /^[a-z][a-z0-9]{0,7}$/, USER = /^[A-Za-z0-9._]{1,30}$/;
  const FROMS = ['arriba', 'abajo', 'izq', 'der', 'azar'], CONTROLS = ['x', 'xy', 'boca', 'toque'], NEEDS = ['', 'boca', 'sonrisa', 'parpadeo'];
  const txt = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
  const mulberry32 = (a) => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

  /* ---------- Validación ---------- */
  function cleanAsset(a) {
    if (!a || typeof a !== 'object') return null;
    if (a.t === 'e') { const e = txt(a.e, 8); return e ? { t: 'e', e } : null; }
    if (a.t === 'i') { return typeof a.src === 'string' && a.src.length <= MAX_IMG && IMG.test(a.src) ? { t: 'i', src: a.src, r: num(a.r, .2, 5, 1) } : null; }
    if (a.t === 'p') {
      const w = int(a.w, 4, 32, 0), h = int(a.h, 4, 32, 0); if (!w || !h || !Array.isArray(a.pal) || a.pal.length < 1 || a.pal.length > 16 || typeof a.px !== 'string' || a.px.length !== w * h) return null;
      if (!a.pal.every((c) => typeof c === 'string' && COLOR.test(c)) || !/^[0-9a-f.]+$/.test(a.px)) return null;
      if ([...a.px].some((c) => c !== '.' && parseInt(c, 16) >= a.pal.length)) return null;
      return { t: 'p', w, h, pal: a.pal.map((c) => c.toLowerCase()), px: a.px };
    }
    return null;
  }
  function cleanEffect(e, withNeed) {
    e = e && typeof e === 'object' ? e : {}; const o = { pts: int(e.pts, -50, 50, 0), life: int(e.life, -3, 3, 0) };
    if (withNeed) { o.need = NEEDS.includes(e.need) ? e.need : ''; o.gone = e.gone !== false; }
    return o;
  }
  function cleanGame(g) {
    if (!g || typeof g !== 'object') return null;
    const id = typeof g.id === 'string' && /^[A-Za-z0-9_-]{3,40}$/.test(g.id) ? g.id : null; if (!id) return null;
    const assets = {}; let n = 0;
    if (g.assets && typeof g.assets === 'object') for (const k of Object.keys(g.assets)) { if (n >= MAX_ASSETS || !AKEY.test(k)) continue; const a = cleanAsset(g.assets[k]); if (a) { assets[k] = a; n++; } }
    if (!n) return null; const first = Object.keys(assets)[0];
    const pl = g.player && typeof g.player === 'object' ? g.player : {};
    const player = { a: assets[pl.a] ? pl.a : first, s: num(pl.s, .06, .3, .14), c: CONTROLS.includes(pl.c) ? pl.c : 'x', y: num(pl.y, .5, .95, .84) };
    const spawners = (Array.isArray(g.spawners) ? g.spawners : []).slice(0, 20).map((s) => {
      if (!s || typeof s !== 'object' || !assets[s.a]) return null;
      return { a: s.a, s: num(s.s, .04, .25, .09), from: FROMS.includes(s.from) ? s.from : 'arriba', v: num(s.v, .1, 1.3, .4), every: num(s.every, .3, 4, 1), wob: num(s.wob, 0, .3, 0), w: int(s.w, 1, 10, 3), hit: cleanEffect(s.hit, true), miss: cleanEffect(s.miss, false) };
    }).filter(Boolean).slice(0, MAX_SPAWN);
    if (!spawners.length) return null;
    const out = { v: 1, id, name: txt(g.name, 30) || 'Mi juego', icon: txt(g.icon, 8) || '🎮', how: txt(g.how, 140), dur: int(g.dur, 10, 90, 25), lives: int(g.lives, 0, 9, 0), goal: int(g.goal, 0, 9999, 0), assets, player, spawners };
    if (JSON.stringify(out).length > MAX_BYTES) return null;
    // Etiquetas (solo para mostrar; en la comunidad las pone el servidor y manda sobre lo que diga el JSON)
    out.creator = USER.test(g.creator || '') ? g.creator : ''; out.owner = USER.test(g.owner || '') ? g.owner : ''; out.remixOf = typeof g.remixOf === 'string' && /^[0-9a-f-]{36}$/i.test(g.remixOf) ? g.remixOf : '';
    out.remoteId = typeof g.remoteId === 'string' && /^[0-9a-f-]{36}$/i.test(g.remoteId) ? g.remoteId : '';   // id en la comunidad (si ya lo publicaste)
    return out;
  }
  const specOf = (g) => { const o = JSON.parse(JSON.stringify(g)); delete o.creator; delete o.owner; delete o.remixOf; delete o.remoteId; delete o.id; return o; };   // lo que se sube al servidor
  const sizeOf = (g) => JSON.stringify(specOf(g)).length;

  /* ---------- Motor: crea la partida (misma interfaz que los juegos incluidos) ---------- */
  const imgCache = new Map();
  function sprite(a) {
    if (a.t === 'e') return null;
    let c = imgCache.get(a); if (c) return c.ok ? c.el : null;
    if (a.t === 'p') { const cv = document.createElement('canvas'); cv.width = a.w; cv.height = a.h; const g = cv.getContext('2d'); for (let i = 0; i < a.px.length; i++) { const ch = a.px[i]; if (ch === '.') continue; g.fillStyle = a.pal[parseInt(ch, 16)]; g.fillRect(i % a.w, Math.floor(i / a.w), 1, 1); } imgCache.set(a, { ok: true, el: cv }); return cv; }
    const im = new Image(), e = { ok: false, el: im }; im.onload = () => { e.ok = true; }; im.src = a.src; imgCache.set(a, e); return null;
  }
  function drawAsset(g, a, x, y, size) {
    if (a.t === 'e') { g.font = Math.round(size) + 'px system-ui, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(a.e, x, y); return; }
    const s = sprite(a); if (!s) return; const r = a.t === 'p' ? a.h / a.w : (a.r || 1); g.imageSmoothingEnabled = a.t !== 'p'; g.drawImage(s, x - size / 2, y - size * r / 2, size, size * r);
  }
  const gestureOk = (need, s) => !need || (need === 'boca' ? s.mouth > .35 : need === 'sonrisa' ? s.smile > .5 : s.blink > .5);
  function createEngine(spec, rnd) {
    let ents = [], timers = spec.spawners.map((sp) => .3 + rnd() * sp.every), fl = 0, pops = [];
    const E = {
      score: 0, over: false, msg: '', lives: spec.lives > 0 ? spec.lives : null, asp: .75,
      update(dt, s, t, asp) {
        if (asp) E.asp = asp; const A = E.asp; fl = Math.max(0, fl - dt); pops.forEach((p) => { p.age += dt; }); pops = pops.filter((p) => p.age < .7);
        spec.spawners.forEach((sp, i) => {
          timers[i] -= dt; if (timers[i] > 0) return; timers[i] = Math.max(.25, sp.every * (1 - Math.min(.4, t * .006)) * (.8 + rnd() * .4));
          if (ents.filter((e) => e.i === i).length >= 12) return;
          const from = sp.from === 'azar' ? FROMS[Math.floor(rnd() * 4)] : sp.from, p = rnd(), ph = rnd() * 6.28; let x, y, vx = 0, vy = 0; const v = sp.v * (1 + t * .004);
          if (from === 'arriba') { x = .08 + p * .84; y = -.06; vy = v; } else if (from === 'abajo') { x = .08 + p * .84; y = 1.06; vy = -v; } else if (from === 'izq') { x = -.06; y = .1 + p * .75; vx = v / A; } else { x = 1.06; y = .1 + p * .75; vx = -v / A; }
          ents.push({ i, x, y, vx, vy, ph, age: 0, from });
        });
        // posición del jugador
        const pl = spec.player; let px = .5, py = pl.y;
        if (pl.c === 'toque') { if (s.th) { px = s.tx; py = s.ty; } else { px = s.has ? s.x : .5; py = pl.y; } }
        else if (pl.c === 'boca') { if (s.has) { px = s.mx; py = s.my; } else { py = .6; } }
        else if (pl.c === 'xy') { if (s.has) { px = s.x; py = s.y; } else { py = .6; } }
        else { px = s.has ? s.x : (s.th ? s.tx : .5); }
        E.px = px; E.py = py;
        ents.forEach((e) => {
          const sp = spec.spawners[e.i]; e.age += dt; e.x += e.vx * dt; e.y += e.vy * dt; if (sp.wob) { if (e.vy) e.x += Math.cos(e.age * 3 + e.ph) * sp.wob * dt * 3; else e.y += Math.cos(e.age * 3 + e.ph) * sp.wob * dt * 3; }
          if (e.done) return; const r = (pl.s + sp.s) * .42, d = Math.hypot((e.x - px) * A, e.y - py);
          if (d < r && gestureOk(sp.hit.need, s)) { if (sp.hit.gone) e.done = 1; apply(sp.hit, e); }
          else if (e.x < -.1 || e.x > 1.1 || e.y < -.1 || e.y > 1.1) { if (e.age > .3) { e.done = 2; apply(sp.miss, e, true); } }
        });
        ents = ents.filter((e) => !e.done && e.x > -.2 && e.x < 1.2 && e.y > -.2 && e.y < 1.2);
        if (spec.goal && E.score >= spec.goal) { E.over = true; E.msg = '¡Meta lograda!'; }
        if (E.lives != null && E.lives <= 0) { E.over = true; E.msg = '¡Sin vidas!'; }
      },
      draw(g, W, H) {
        ents.forEach((e) => { const sp = spec.spawners[e.i]; drawAsset(g, spec.assets[sp.a], e.x * W, e.y * H, sp.s * H); });
        const pl = spec.player; drawAsset(g, spec.assets[pl.a], (E.px == null ? .5 : E.px) * W, (E.py == null ? pl.y : E.py) * H, pl.s * H);
        g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'bold ' + Math.round(H * .05) + 'px system-ui, sans-serif'; g.lineWidth = 4; g.strokeStyle = '#000'; g.fillStyle = '#fff';
        pops.forEach((p) => { g.globalAlpha = Math.max(0, 1 - p.age / .7); g.strokeText(p.t, p.x * W, (p.y - p.age * .1) * H); g.fillText(p.t, p.x * W, (p.y - p.age * .1) * H); }); g.globalAlpha = 1;
        if (spec.goal) { g.font = 'bold ' + Math.round(H * .028) + 'px system-ui, sans-serif'; g.textAlign = 'right'; g.strokeText('Meta ' + spec.goal, W * .95, H * .06); g.fillText('Meta ' + spec.goal, W * .95, H * .06); }
      }
    };
    function apply(ef, e, miss) {
      if (!ef.pts && !ef.life) return; E.score = Math.max(0, E.score + ef.pts); if (E.lives != null) E.lives = Math.min(9, E.lives + ef.life);
      const t = (ef.pts ? (ef.pts > 0 ? '+' : '') + ef.pts : '') + (ef.life ? (ef.life > 0 ? ' ❤' : ' 💔') : ''); pops.push({ t: t.trim(), x: Math.max(.1, Math.min(.9, e.x)), y: Math.max(.1, Math.min(.9, e.y)), age: 0 }); fl = .2; void miss;
    }
    return E;
  }

  /* ---------- Almacén local («Mis juegos») ---------- */
  const labelOf = (g) => (g.creator || g.owner ? '🎮 Creador @' + (g.creator || '?') + ' · Propietario @' + (g.owner || g.creator || '?') : '');
  const howOf = (g) => g.how || ('Controlas ' + g.assets[g.player.a].t.replace('e', 'tu emoji').replace('p', 'tu dibujo').replace('i', 'tu imagen') + ' con ' + ({ x: 'la cabeza (izquierda-derecha)', xy: 'la cabeza', boca: 'la boca', toque: 'el dedo' }[g.player.c]) + '.');
  function toGame(g, temp) { return { name: g.name, icon: g.icon, dur: g.dur, how: howOf(g), tag: labelOf(g), temp: !!temp, spec: g, create: (rnd) => createEngine(g, rnd) }; }
  const keyOf = (g) => 'u:' + g.id;
  function register(g, temp) { if (!window.svGames) return null; svGames.dropCustom(keyOf(g)); return svGames.addCustom(keyOf(g), toGame(g, temp)) ? keyOf(g) : null; }
  function loadMine() { try { const a = JSON.parse(localStorage.getItem(KEY) || '[]'); return (Array.isArray(a) ? a : []).map(cleanGame).filter(Boolean).slice(0, MAX_MINE); } catch (e) { return []; } }
  function saveMine(list) { try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX_MINE))); return true; } catch (e) { return false; } }
  const me = () => (typeof myUsername === 'string' ? myUsername : '');
  function upsertMine(g) {
    const c = cleanGame(Object.assign({}, g, { creator: g.creator || me(), owner: g.owner || me() })); if (!c) return { ok: false, why: 'El juego no es válido (revisa que tenga recursos y al menos un objeto)' };
    const l = loadMine(), i = l.findIndex((x) => x.id === c.id); if (i < 0 && l.length >= MAX_MINE) return { ok: false, why: 'Ya tienes ' + MAX_MINE + ' juegos. Borra alguno' };
    if (i >= 0) l[i] = c; else l.push(c); if (!saveMine(l)) return { ok: false, why: 'No hay espacio para guardar el juego' }; register(c); return { ok: true, game: c };
  }
  function deleteMine(id) { const l = loadMine().filter((x) => x.id !== id); saveMine(l); if (window.svGames) svGames.dropCustom('u:' + id); return true; }
  const newId = () => 'g' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  function blank() {
    return cleanGame({ id: newId(), name: 'Mi juego', icon: '🎮', dur: 25, lives: 3, goal: 0, creator: me(), owner: me(), assets: { a1: { t: 'e', e: '🧺' }, a2: { t: 'e', e: '🍎' }, a3: { t: 'e', e: '💣' } },
      player: { a: 'a1', s: .14, c: 'x', y: .84 }, spawners: [{ a: 'a2', s: .08, from: 'arriba', v: .4, every: 1, hit: { pts: 1, life: 0, need: '', gone: true }, miss: { pts: 0, life: 0 } }, { a: 'a3', s: .08, from: 'arriba', v: .4, every: 1.6, hit: { pts: 0, life: -1, need: '', gone: true }, miss: { pts: 0, life: 0 } }] });
  }
  /* Los juegos propios se registran al arrancar para que salgan en los menús de llamadas y salas */
  function boot() { if (window.svGames) loadMine().forEach((g) => register(g)); }

  window.svEngine = { cleanGame, specOf, sizeOf, createEngine, register, loadMine, upsertMine, deleteMine, blank, newId, keyOf, labelOf, mulberry32, drawAsset, MAX_ASSETS, MAX_SPAWN, MAX_BYTES, MAX_IMG, MAX_MINE, FROMS, CONTROLS, NEEDS, boot };
  boot();
})();
