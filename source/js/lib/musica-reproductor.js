/* SOCIALINV · Música (reproducción contextual de fragmentos) — v85
   No es un reproductor: no tiene cola, ni lista, ni pantalla propia. Es el «altavoz» que usan Notas, Historias, publicaciones y el selector para
   sonar SOLO el fragmento elegido (inicio + duración), en bucle, con un único <audio> en toda la app.
   Reglas:
     · Una sola fuente sonando a la vez: al pedir otra, la anterior se detiene y avisa (onState('stopped')).
     · Contextos distintos, comportamientos distintos: selector/nota = lo pide la persona; historia/publicación/reel = solo suena si el elemento
       está a la vista (observe) y la persona ya tocó la pantalla alguna vez (política de autoplay del navegador).
     · Si la URL guardada caducó o la fuente falla, pide una nueva o usa otra fuente compatible (SvMusic.resolveClip).
     · Se detiene al ocultar la pestaña; baja de volumen (duck) cuando suena un vídeo. */
(function (root) {
  'use strict';
  var M = root.SvMusic; if (!M || typeof document === 'undefined') return;
  var audio = new Audio(); audio.preload = 'auto'; audio.setAttribute('playsinline', ''); audio.crossOrigin = null;
  var cur = null, unlocked = false, ducked = false, muted = false, fadeT = 0, seq = 0;
  try { muted = localStorage.getItem('sv.music.muted') === '1'; } catch (e) {}

  var unlock = function () { unlocked = true; document.removeEventListener('pointerdown', unlock, true); document.removeEventListener('keydown', unlock, true); };
  document.addEventListener('pointerdown', unlock, true); document.addEventListener('keydown', unlock, true);

  var vol = function () { return muted ? 0 : (ducked ? 0.3 : 1); };
  function fade(to, ms, done) {
    clearInterval(fadeT); var from = audio.volume, t0 = performance.now(), target = Math.min(1, Math.max(0, to));
    if (!ms) { audio.volume = target; if (done) done(); return; }
    fadeT = setInterval(function () { var k = Math.min(1, (performance.now() - t0) / ms); audio.volume = from + (target - from) * k; if (k >= 1) { clearInterval(fadeT); if (done) done(); } }, 30);
  }
  var emit = function (c, s, extra) { if (c && c.onState) try { c.onState(s, extra); } catch (e) {} };

  function halt(state) {
    var c = cur; cur = null; seq++; clearInterval(fadeT);
    audio.onended = audio.ontimeupdate = audio.onerror = audio.onloadedmetadata = null;
    try { audio.pause(); } catch (e) {} emit(c, state || 'stopped');
  }

  /* play(clip, {ctx, owner, loop, cfg, onState}) → Promise<boolean>
     onState('loading'|'playing'|'blocked'|'error'|'stopped', info) */
  function play(clip, o) {
    o = o || {}; var ctx = o.ctx || 'picker', mine = ++seq;
    if (cur) halt('stopped');
    cur = { clip: clip, ctx: ctx, owner: o.owner || null, onState: o.onState, loop: o.loop !== false };
    var me = cur; emit(me, 'loading');
    if (ctx !== 'picker' && ctx !== 'note' && !unlocked) { cur = null; emit(me, 'blocked'); return Promise.resolve(false); }
    return M.resolveClip(clip, { cfg: o.cfg || root.SOCIALINV_CONFIG || {}, ctx: ctx }).then(function (r) {
      if (mine !== seq || cur !== me) return false;
      if (!r.url) { cur = null; emit(me, 'error', r.reason || 'No se pudo reproducir'); return false; }
      var c = r.clip, s = c.s, end = c.s + c.d, started = false;
      if (r.replaced) emit(me, 'replaced', { clip: c, reason: r.reason });
      var go = function () {
        if (mine !== seq) return;
        try { if (audio.seekable && audio.seekable.length) audio.currentTime = s; } catch (e) {}
        audio.volume = 0; var pr = audio.play(); started = true;
        Promise.resolve(pr).then(function () { if (mine !== seq) return; fade(vol(), 140); emit(me, 'playing'); },
          function (e) { if (mine !== seq) return; cur = null; emit(me, e && e.name === 'NotAllowedError' ? 'blocked' : 'error', 'No se pudo reproducir'); });
      };
      audio.onerror = function () { if (mine !== seq) return; cur = null; emit(me, 'error', 'La fuente no respondió'); };
      audio.ontimeupdate = function () {
        if (mine !== seq || !started) return;
        if (audio.currentTime >= end - 0.15) {
          if (me.loop) { audio.currentTime = s; } else fade(0, 120, function () { if (mine === seq) halt('stopped'); });
        }
      };
      audio.onended = function () { if (mine !== seq) return; if (me.loop) { audio.currentTime = s; audio.play().catch(function () {}); } else halt('stopped'); };
      audio.onloadedmetadata = go;
      audio.src = r.url; audio.load();
      return true;
    }, function () { if (cur === me) { cur = null; emit(me, 'error', 'No se pudo reproducir'); } return false; });
  }

  function stop(owner) { if (cur && (owner === undefined || cur.owner === owner)) halt('stopped'); }
  function toggle(clip, o) { if (cur && cur.clip && clip && cur.clip.i === clip.i && cur.clip.p === clip.p && cur.owner === ((o && o.owner) || null)) { halt('stopped'); return Promise.resolve(false); } return play(clip, o); }

  /* Reproducción por visibilidad: suena cuando el elemento está ≥ 60 % a la vista; se detiene al salir. */
  function observe(el, clip, o) {
    o = Object.assign({ ctx: 'post' }, o, { owner: el });
    if (typeof IntersectionObserver !== 'function') return function () {};
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting && e.intersectionRatio >= 0.6) play(clip, o); else stop(el); }); }, { threshold: [0, 0.6, 1] });
    io.observe(el); return function () { io.disconnect(); stop(el); };
  }

  document.addEventListener('visibilitychange', function () { if (document.hidden) stop(); });
  root.SvMusicPlayer = {
    time: function () { return audio.currentTime || 0; }, current: function () { return cur ? { clip: cur.clip, owner: cur.owner, ctx: cur.ctx } : null; },
    play: play, stop: stop, toggle: toggle, observe: observe, isPlaying: function (owner) { return !!cur && (owner === undefined || cur.owner === owner); },
    duck: function (on) { ducked = !!on; if (cur) fade(vol(), 150); },
    setMuted: function (m) { muted = !!m; try { localStorage.setItem('sv.music.muted', muted ? '1' : '0'); } catch (e) {} if (cur) fade(vol(), 100); }, get muted() { return muted; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
