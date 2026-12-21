/* SOCIALINV · Música (letras del fragmento) — v85
   Muestra la letra SOLO de la parte elegida (nunca la canción entera), sincronizada con el audio, con tres animaciones:
     'karaoke' → cada palabra se enciende en su momento · 'linea' → la línea aparece y se apaga · 'enfoque' → la línea activa crece y las demás se atenúan.
   Reutiliza el análisis propio de SOCIALINV (svLyrics: LRCLIB + parseo, y svAutoSync: calcula el desfase de una previsualización), definidos en
   37-notas.js y 38-autosync.js. Idea de diseño inspirada en Mochy Music (línea activa enfocada, barrido palabra a palabra); código propio.
   Reglas de la casa: sin degradados (la «barrido» es cambio de color por palabra), sin valores de reserva en los colores, respeta
   prefers-reduced-motion y html.lite (sin animación), y todo texto de letra entra con textContent. */
(function (root) {
  'use strict';
  var M = root.SvMusic, P = root.SvMusicPlayer; if (!M || !P || typeof document === 'undefined') return;
  var cache = new Map();
  var lite = function () { return document.documentElement.classList.contains('lite') || (root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); };

  /* Palabras con tiempos ESTIMADOS cuando la letra solo trae el tiempo de la línea: el reparto es proporcional a las letras de cada palabra,
     con una pausa corta tras la coma/punto. Es una aproximación honesta (no pretende ser alineación real de voz). */
  function estimateWords(text, start, end) {
    var raw = String(text || '').split(/\s+/).filter(Boolean); if (!raw.length) return [];
    var w = raw.map(function (x) { return Math.max(1, x.replace(/[^\p{L}\p{N}]/gu, '').length) + (/[,;:.!?…]$/.test(x) ? 1.5 : 0); });
    var total = w.reduce(function (a, b) { return a + b; }, 0), span = Math.max(0.4, end - start), t = start;
    return raw.map(function (x, i) { var d = span * w[i] / total, o = { text: x, start: t, end: t + d }; t += d; return o; });
  }

  /* Letras de un fragmento: líneas sincronizadas que caen dentro de [s, s+d] (con un margen) y su desfase.
     Devuelve { lines:[{t,x,words}], off } o null si no hay letra sincronizada fiable. */
  function load(clip, signal) {
    var key = clip.p + '|' + clip.i; if (cache.has(key)) return cache.get(key);
    var L = root.svLyrics; if (!L) return Promise.resolve(null);
    var song = { id: clip.p === 'itunes' ? clip.i : '', title: clip.t, artist: clip.a };
    var pr = L.fetch(song, signal).then(function (r) { return r && r.synced && r.synced.length ? r.synced : null; }).catch(function () { return null; });
    cache.set(key, pr); pr.then(function (v) { if (!v) cache.delete(key); }); return pr;
  }
  /* Líneas visibles en el fragmento: tiempo de letra = tiempo de audio + o. Las líneas sin palabras reales reciben palabras estimadas. */
  function windowLines(all, clip) {
    var o = isFinite(clip.o) ? clip.o : 0, a = clip.s + o - 0.3, b = clip.s + clip.d + o + 0.3, out = [];
    for (var i = 0; i < all.length; i++) {
      var l = all[i], next = all[i + 1], end = next ? next.t : l.t + 4; if (end <= a || l.t > b) continue;
      out.push({ t: l.t, x: l.x, words: l.words && l.words.length ? l.words : estimateWords(l.x, l.t, Math.min(end, l.t + 8)) });
    }
    return out;
  }
  /* ¿Se puede mostrar letra para este fragmento? Previsualizaciones: solo si ya se calculó el desfase (o). Pistas completas: desfase 0. */
  function eligible(clip) { return clip.pv ? isFinite(clip.o) : true; }

  /* Animación: letra grande, relleno letra por letra y las demás líneas desenfocadas. mount(box, lines, reloj) → stop() */
  function mount(box, lines, time) {
    var calm = lite(), raf = 0, active = -2, wrap = document.createElement('div'), col = document.createElement('div');
    wrap.className = 'mu-ly kar' + (calm ? ' calm' : ''); col.className = 'mu-ly-col'; wrap.appendChild(col);
    var rows = lines.map(function (l) {
      var row = document.createElement('p'); row.className = 'mu-ly-l'; row.letters = [];
      var words = l.words && l.words.length ? l.words : estimateWords(l.x, l.t, l.t + 4);
      words.forEach(function (w, i) {
        var span = document.createElement('span'), chars = Array.from(w.text), d = (w.end - w.start) / chars.length; span.className = 'mu-ly-w';
        chars.forEach(function (ch, k) { var c = document.createElement('i'); c.textContent = ch; span.appendChild(c); row.letters.push({ el: c, at: w.start + d * k, d: Math.max(0.05, d), p: -1 }); });
        row.appendChild(span); if (i < words.length - 1) row.appendChild(document.createTextNode(' '));
      });
      col.appendChild(row); return row;
    });
    box.appendChild(wrap);
    function frame() {
      var t = time(), idx = -1; while (idx + 1 < lines.length && lines[idx + 1].t <= t) idx++;
      if (idx !== active) {
        active = idx; var cur = Math.max(0, idx);
        rows.forEach(function (r, i) { var dist = Math.abs(i - cur); r.classList.toggle('on', i === idx); r.style.filter = calm || !dist ? '' : 'blur(' + Math.min(5, dist * 1.6) + 'px)'; r.style.opacity = i === idx ? '1' : String(Math.max(0.12, 0.42 - dist * 0.08)); });
        if (rows[cur]) col.style.transform = 'translateY(' + -rows[cur].offsetTop + 'px)';
      }
      if (idx >= 0) rows[idx].letters.forEach(function (c) {
        var p = Math.round(Math.max(0, Math.min(1, (t - c.at) / c.d)) * 20) / 20; if (p === c.p) return; c.p = p;
        c.el.style.opacity = String(0.4 + 0.6 * p);
        if (!calm) { c.el.style.transform = 'translateY(' + (-0.06 * p) + 'em)'; c.el.style.textShadow = p > 0 && p < 1 ? '0 0 .35em currentColor' : ''; }
      });
      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);
    return function () { cancelAnimationFrame(raf); wrap.remove(); };
  }
  function bind(box, clip) {
    var run = 0, off = null;
    function stop() { run++; if (off) { off(); off = null; } }
    function start() {
      stop(); var my = run;
      if (!eligible(clip) || !root.svLyrics) return Promise.resolve(false);
      return load(clip).then(function (all) {
        if (my !== run || !all) return false;
        var lines = windowLines(all, clip); if (!lines.length) return false;
        off = mount(box, lines, function () { return P.time() + (isFinite(clip.o) ? clip.o : 0); }); return true;
      });
    }
    return { start: start, stop: stop };
  }

  /* Calcula el desfase de una previsualización (para guardar `o` en el fragmento). Usa svAutoSync (38-autosync.js). Nunca lanza. */
  function syncOffset(track, signal) {
    if (!root.svAutoSync || !root.svLyrics || track.audioKind !== 'preview') return Promise.resolve({ ok: false, reason: 'no aplica' });
    return load({ p: track.provider, i: track.pid, t: track.title, a: track.artist }, signal).then(function (all) {
      if (!all) return { ok: false, reason: 'sin letra sincronizada' };
      return root.svAutoSync.run(track.audio, all).then(function (r) { return r && r.ok ? { ok: true, off: Math.round(r.off * 10) / 10 } : { ok: false, reason: (r && r.reason) || 'sin un resultado claro' }; });
    }).catch(function () { return { ok: false, reason: 'no se pudo analizar el audio' }; });
  }

  root.SvMusicLyrics = { load: load, windowLines: windowLines, estimateWords: estimateWords, eligible: eligible, bind: bind, mount: mount, syncOffset: syncOffset };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.SvMusicLyrics;
})(typeof window !== 'undefined' ? window : globalThis);
