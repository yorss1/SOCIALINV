/* SOCIALINV · Música (puente con las pantallas) — v85
   Conecta el selector (50-musica.js) con: el compositor (Historia, Pulso, Reel), las tarjetas de pulsos y reels del feed, y el visor de historias.
   · Compositor: botón «Música» → SvMusica.pick → `compClip` (08-compartir-compositor.js) → se adjunta al publicar y viaja por la cola de sincronización.
   · Pulsos y reels: toda tarjeta con data-clip recibe su adjunto (se toca ▶ para oírlo; no suena sola al hacer scroll).
   · Historias: al mostrarse una historia con música, suena su fragmento (ya hubo un toque para abrirla) con su letra animada; al cambiar o cerrar, se detiene. */
(function () {
  'use strict';
  var M = window.SvMusic, P = window.SvMusicPlayer, U = window.SvMusica; if (!M || !P || !U) return;
  var byId = function (id) { return document.getElementById(id); };
  var parse = function (s) { try { var c = JSON.parse(s || 'null'); return c && M.clipOk(c) ? c : null; } catch (e) { return null; } };
  var el = function (t, c, txt) { var e = document.createElement(t); if (c) e.className = c; if (txt) e.textContent = txt; return e; };

  /* ---------- Compositor ---------- */
  var btn = byId('composerMusicBtn'), slot = byId('composerMusicSlot'), row = byId('composerMusicRow');
  function sync() {
    if (!btn || !slot) return;
    P.stop(slot); slot.textContent = '';
    (btn.querySelector('span') || btn.firstElementChild).textContent = compClip ? 'Cambiar' : 'Música';
    if (compClip) {
      slot.appendChild(U.chip(compClip, { ctx: compType, compact: true, owner: slot }));
      var x = el('button', 'mu-x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Quitar música');
      x.addEventListener('click', function () { compClip = null; sync(); }); slot.appendChild(x);
    }
  }
  if (btn) btn.addEventListener('click', function () {
    U.pick({ ctx: compType }).then(function (c) { if (c) { compClip = c; sync(); } });
  });
  window.svComposerMusic = { sync: sync };
  var closeC = window.closeComposer;
  if (typeof closeC === 'function') window.closeComposer = function () { P.stop(slot); return closeC.apply(this, arguments); };

  /* ---------- Tarjetas del feed y de reels ---------- */
  function decorate(node) {
    if (!node || node.nodeType !== 1 || !node.dataset || !node.dataset.clip || node.querySelector('.mu-chip')) return;
    var clip = parse(node.dataset.clip); if (!clip) return;
    var reel = node.classList.contains('reel-item'), chip = U.chip(clip, { ctx: reel ? 'reel' : 'post', owner: node, compact: reel });
    if (reel) { var box = el('div', 'mu-reel'); box.appendChild(chip); (node.querySelector('.reel-ui-layer') || node).appendChild(box); }
    else { var acts = node.querySelector('.post-actions'); if (acts) acts.parentNode.insertBefore(chip, acts); else node.appendChild(chip); chip.classList.add('mu-post'); }
  }
  function scan(root) { if (!root) return; if (root.dataset && root.dataset.clip) decorate(root); root.querySelectorAll && root.querySelectorAll('[data-clip]').forEach(decorate); }
  ['feedContainer', 'reelsScroll'].forEach(function (id) {
    var host = byId(id); if (!host) return; scan(host);
    new MutationObserver(function (ms) { ms.forEach(function (m) { if (m.type === 'attributes') decorate(m.target); else m.addedNodes.forEach(scan); }); })
      .observe(host, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-clip'] });
  });

  /* ---------- Visor de historias ---------- */
  var lastKey = null, box = null;
  function stopStory() { lastKey = null; P.stop(byId('storyFs')); if (box) { box.remove(); box = null; } P.duck(false); }
  function syncStory() {
    var fs = byId('storyFs'); if (!fs || !fs.classList.contains('open')) return stopStory();
    var u = currentSortedList[curUserIdx], st = u && u.stories && u.stories[curStoryIdx], clip = st && st.clip && M.clipOk(st.clip) ? st.clip : null;
    var key = clip ? u.username + '|' + (st.sid || st.image) + '|' + clip.i : null;
    if (key === lastKey) return;
    stopStory(); lastKey = key; if (!clip) return;
    box = el('div', 'mu-story'); var chip = U.chip(clip, { ctx: 'story', owner: fs, lyricStyle: 'enfoque' }); box.appendChild(chip); fs.appendChild(box);
    P.duck(st.kind === 'video');
    var play = chip.querySelector('.mu-play'); if (play) play.click();
  }
  var showFs = window.showFsStory, closeFs = window.closeStoryFs;
  if (typeof showFs === 'function') window.showFsStory = function () { var r = showFs.apply(this, arguments); try { syncStory(); } catch (e) { /* la música nunca rompe el visor */ } return r; };
  if (typeof closeFs === 'function') window.closeStoryFs = function () { var r = closeFs.apply(this, arguments); stopStory(); return r; };
})();
