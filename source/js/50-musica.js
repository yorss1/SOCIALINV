/* SOCIALINV · Música (interfaz) — v85
   SvMusica.pick({ ctx })   → Promise<Clip|null>   Abre el selector: buscar entre las fuentes, escuchar, elegir fragmento y devolverlo.
   SvMusica.chip(clip, o)   → HTMLElement          Adjunto compacto (carátula, título, ▶ del fragmento, atribución) para Notas, Historias y publicaciones.
   ctx: 'story' (≤ 15 s) · 'note' · 'post' · 'reel'.  Todo texto externo entra con textContent (nunca innerHTML con datos ajenos). */
(function (root) {
  'use strict';
  var M = root.SvMusic, P = root.SvMusicPlayer; if (!M || !P || typeof document === 'undefined') return;
  var cfg = function () { return root.SOCIALINV_CONFIG || {}; };
  var toast = function (t) { if (typeof root.showAppToast === 'function') root.showAppToast(t); };
  var SRC_KEY = 'sv.music.src';

  function h(tag, attrs, kids) {
    var e = document.createElement(tag), k;
    for (k in (attrs || {})) { if (k === 'class') e.className = attrs[k]; else if (k === 'text') e.textContent = attrs[k]; else if (attrs[k] !== false && attrs[k] != null) e.setAttribute(k, attrs[k]); }
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  var mmss = function (s) { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); };
  var provName = function (id) { var p = M.get(id); return p ? p.name : id; };
  var DUR = { story: [5, 10, 15], note: [10, 20, 30], post: [10, 20, 30], reel: [10, 15, 30], picker: [10, 20, 30] };
  var WHY = { ok: 'Disponible', degradado: 'Responde con errores', caido: 'No responde ahora', sin_configurar: 'Sin configurar', desactivado: 'Desactivada', no_social: 'No permite fragmentos en contenido social' };

  function enabledSet() { try { var v = JSON.parse(localStorage.getItem(SRC_KEY) || 'null'); if (Array.isArray(v)) return v; } catch (e) {} return null; }
  function saveSet(a) { try { localStorage.setItem(SRC_KEY, JSON.stringify(a)); } catch (e) {} }

  /* ---------- Atribución: lo que cada fuente exige mostrar ---------- */
  function attribution(clip) {
    var box = h('div', { class: 'mu-attr' });
    if (clip.p === 'itunes' && clip.l) {
      var a = h('a', { class: 'mu-apple', href: clip.l, target: '_blank', rel: 'noopener noreferrer', 'aria-label': 'Escuchar en Apple Music' }, [h('img', { src: 'source/imgs/apple-music-badge.svg', alt: 'Escuchar en Apple Music', width: '105', height: '41', loading: 'lazy' })]);
      box.appendChild(a);
    } else {
      var lic = clip.k ? ' · ' + clip.k.replace(/^cc-/, 'CC ').toUpperCase() : '';
      box.appendChild(clip.l ? h('a', { href: clip.l, target: '_blank', rel: 'noopener noreferrer', text: 'Escuchar en ' + provName(clip.p) + lic }) : h('span', { text: provName(clip.p) + lic }));
    }
    return box;
  }

  /* ---------- Chip de adjunto ---------- */
  function chip(clip, o) {
    o = o || {}; var ok = M.clipOk(clip), owner = o.owner || h('span');
    var el = h('div', { class: 'mu-chip' + (o.compact ? ' compact' : '') });
    if (!ok) { el.appendChild(h('span', { class: 'mu-sub', text: 'Canción no disponible' })); return el; }
    var btn = h('button', { type: 'button', class: 'mu-play', 'aria-label': 'Escuchar fragmento' }, [M.artOf(clip, cfg()) ? h('img', { src: M.artOf(clip, cfg()), alt: '' }) : h('span', { class: 'mu-art-ph' })]);
    btn.appendChild(h('i', { class: 'mu-ic' }));
    var lyBox = h('div', { class: 'mu-ly-box' }), ly = root.SvMusicLyrics && !o.compact && !o.noLyrics ? root.SvMusicLyrics.bind(lyBox, clip, { style: o.lyricStyle || 'karaoke' }) : null;
    var st = function (s) { btn.classList.toggle('on', s === 'playing'); btn.classList.toggle('load', s === 'loading'); if (ly) { if (s === 'playing') ly.start(); else ly.stop(); } if (s === 'error') toast('No se pudo reproducir este fragmento'); };
    btn.addEventListener('click', function (e) { e.stopPropagation(); P.toggle(clip, { ctx: o.ctx || 'post', owner: owner, onState: st }); });
    el.appendChild(btn);
    el.appendChild(h('div', { class: 'mu-meta' }, [h('b', { text: clip.t }), h('small', { text: clip.a })]));
    if (!o.compact) el.appendChild(attribution(clip));
    if (ly) el.appendChild(lyBox);
    return el;
  }

  /* ---------- Selector ---------- */
  var open = false;
  function pick(o) {
    o = o || {}; var ctx = DUR[o.ctx] ? o.ctx : 'note';
    if (open) return Promise.resolve(null); open = true;
    return new Promise(function (resolve) {
      var owner = h('span'), sel = null, selStart = 0, selDur = M.CTX[ctx].defSec, tmr = 0, ctl = null, last = { results: [], status: {} };
      var busy = false, isOn = function (id) { return id === 'itunes'; };

      var ov = h('div', { class: 'mu-overlay' }), sheet = h('div', { class: 'mu-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Elegir música' });
      var title = h('h3', { text: ctx === 'story' ? 'Música para tu historia' : ctx === 'note' ? 'Música para tu nota' : 'Elegir música' });
      var closeB = h('button', { type: 'button', class: 'mu-x', 'aria-label': 'Cerrar', text: '×' });
      var q = h('input', { type: 'search', class: 'mu-q', placeholder: 'Canción o artista', autocomplete: 'off', 'aria-label': 'Buscar canción o artista', maxlength: '100' });
      var chips = h('div', { class: 'mu-chips' }), why = h('details', { class: 'mu-why' }), list = h('div', { class: 'mu-list', 'aria-live': 'polite' }), cut = h('div', { class: 'mu-cut' });
      sheet.appendChild(h('div', { class: 'mu-handle' })); sheet.appendChild(h('div', { class: 'mu-head' }, [title, closeB]));
      [q, list].forEach(function (n) { sheet.appendChild(n); });
      ov.appendChild(sheet); document.body.appendChild(ov); requestAnimationFrame(function () { ov.classList.add('open'); });

      var done = function (v) { sel = false; clearTimeout(tmr); if (ctl) ctl.abort(); P.stop(owner); ov.classList.remove('open'); setTimeout(function () { ov.remove(); }, 220); open = false; resolve(v); };
      closeB.addEventListener('click', function () { done(null); });
      ov.addEventListener('click', function (e) { if (e.target === ov) done(null); });
      document.addEventListener('keydown', function esc(e) { if (!open) return document.removeEventListener('keydown', esc); if (e.key === 'Escape') { document.removeEventListener('keydown', esc); done(null); } });

      function paintChips(st) {
        chips.textContent = ''; why.textContent = ''; var blocked = [];
        M.providers().forEach(function (p) {
          var s = (st && st[p.id]) || M.status(p.id, cfg());
          if (s.state === 'no_social') { blocked.push([p, s]); return; }
          if (s.state === 'desactivado') return;
          var b = h('button', { type: 'button', class: 'mu-chipb ' + s.state + (isOn(p.id) ? ' sel' : ''), title: WHY[s.state] + (s.why && s.state !== 'ok' ? ': ' + s.why : ''), 'aria-pressed': isOn(p.id) ? 'true' : 'false' }, [h('i', { class: 'mu-dot' }), h('span', { text: p.name })]);
          b.addEventListener('click', function () { var cur = (on || M.providers().map(function (x) { return x.id; })).slice(), k = cur.indexOf(p.id); if (k >= 0) cur.splice(k, 1); else cur.push(p.id); on = cur; saveSet(cur); paintChips(last.status); run(); });
          chips.appendChild(b);
        });
        if (blocked.length) {
          why.appendChild(h('summary', { text: 'Fuentes que no permiten fragmentos sociales (' + blocked.length + ')' }));
          blocked.forEach(function (x) { why.appendChild(h('p', {}, [h('b', { text: x[0].name + ': ' }), x[1].why])); });
        }
      }

      function row(t) {
        var play = h('button', { type: 'button', class: 'mu-play sm', 'aria-label': 'Escuchar previsualización' }, [t.art ? h('img', { src: t.art, alt: '' }) : h('span', { class: 'mu-art-ph' }), h('i', { class: 'mu-ic' })]);
        var meta = h('div', { class: 'mu-meta' }, [h('b', { text: t.title }), h('small', { text: t.artist })]);
                var r = h('div', { class: 'mu-row' + (sel && sel.key === t.key ? ' sel' : '') }, [play, meta]);
        play.addEventListener('click', function () { var c = M.makeClip(t, 0, 12, 'picker'); P.toggle(c, { ctx: 'picker', owner: owner, onState: function (s, i) { play.classList.toggle('on', s === 'playing'); play.classList.toggle('load', s === 'loading'); if (s === 'error') toast(i || 'No se pudo reproducir'); } }); });
        meta.addEventListener('click', function () { choose(t, r); });
        return r;
      }

      function paintList(res, status, errors, busy) {
        list.textContent = '';
        if (!res.length) {
          var anyUsable = Object.keys(status).some(function (id) { return isOn(id) && M.usable(status[id]); });
          list.innerHTML = busy ? '' : q.value.trim().length < 2 ? '' : SvDukeEmpty(anyUsable);
          return;
        }
        res.filter(function (t) { return isOn(t.provider) || t.alts.some(function (a) { return isOn(a.provider); }); }).forEach(function (t) { list.appendChild(row(t)); });
        
      }
      var SvDukeEmpty = function (usable) { return root.SvDuke ? root.SvDuke.empty({ pose: 'peek', compact: true, title: usable ? 'Sin resultados' : 'Ninguna fuente disponible', sub: usable ? 'Prueba con otro título o con el nombre del artista' : 'Inténtalo en un rato' }) : ''; };

      function run() {
        clearTimeout(tmr); if (ctl) ctl.abort(); var term = q.value.trim();
        if (term.length < 2) { last = { results: [], status: {} }; paintChips(null); paintList([], {}, {}); return; }
        tmr = setTimeout(function () {
          ctl = typeof AbortController === 'function' ? new AbortController() : null;
          var only = ['itunes'];
          list.textContent = ''; list.appendChild(h('p', { class: 'mu-sub', text: 'Buscando…' }));
          M.search(term, { cfg: cfg(), only: only, signal: ctl && ctl.signal, onPartial: function (r, st) { last = { results: r, status: st }; paintChips(st); if (r.length && !busy) paintList(r, st, {}, true); } }).then(function (r) {
            if (ctl && ctl.signal.aborted) return; last = r; paintChips(r.status); paintList(r.results, r.status, r.errors, false);
          });
        }, 400);
      }
      q.addEventListener('input', run);

      /* Tocar la canción la adjunta; la letra se sincroniza sola, sin avisos. */
      function choose(t, r) {
        if (busy) return; busy = true; P.stop(owner); r.classList.add('sel', 'wait');
        var L = root.SvMusicLyrics, song = { p: t.provider, i: t.pid, t: t.title, a: t.artist };
        var job = L ? L.syncOffset(t).then(function (res) {
          return res.ok ? L.load(song).then(function (all) { return { off: res.off, all: all }; }) : null;
        }).catch(function () { return null; }) : Promise.resolve(null);
        Promise.race([job, new Promise(function (res) { setTimeout(res, 20000); })]).then(function (x) {
          if (sel === false) return;
          var d = M.clampClip(t, 0, M.CTX[ctx].maxSec, ctx).d, first = x && (x.all || []).filter(function (l) { return l.t >= x.off; })[0];
          var c = M.makeClip(t, first ? first.t - x.off - 0.3 : 0, d, ctx, x ? x.off : null);
          if (!M.clipOk(c)) { busy = false; r.classList.remove('wait'); toast('Esta canción no se puede adjuntar'); return; }
          done(c);
        });
      }

      paintChips(null); q.focus();
    });
  }

  root.SvMusica = { pick: pick, chip: chip, attribution: attribution };
})(typeof window !== 'undefined' ? window : globalThis);
