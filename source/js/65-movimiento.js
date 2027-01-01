/* 65 — Movimiento y pantallas de carga.
   · Todo lo que se toca responde con un pequeño «pulso»; lo que aparece entra suavemente; las fotos se funden al cargar.
   · Usa las propiedades «scale» y «translate», que se suman a las posiciones que ya tiene cada elemento: no cambia el diseño.
   · En modo ligero o con «reducir movimiento» no anima nada (las pantallas de carga se siguen viendo, quietas). */
(function () {
  'use strict';
  const quiet = () => window.SV_LITE === true;
  const run = (el, frames, o) => { if (!quiet() && el && el.animate) try { el.animate(frames, o); } catch (e) { /* teléfono antiguo: sin animación */ } };
  const OUT = 'cubic-bezier(.2,.8,.2,1)';

  /* ---------- 1. Al tocar ---------- */
  const TOUCH = 'button,[role="button"],a[href],.nav-icon,.post-action,.post-options,.chat-list-item,.mas,.foto,.story,.story-item,.reel-act,.reel-action,.cl-avatar,.post-avatar,.dv-reel,label,select,summary';
  document.addEventListener('pointerdown', (e) => {
    const el = e.target.closest && e.target.closest(TOUCH);
    if (!el || el.disabled) return;
    const big = el.offsetWidth > 220;   // filas y tarjetas grandes se hunden poco
    run(el, [{ scale: '1' }, { scale: big ? '.985' : '.9', offset: .4 }, { scale: '1' }], { duration: 260, easing: OUT });
  }, { passive: true, capture: true });

  /* ---------- 2. Al aparecer ---------- */
  const ITEMS = '.post,.chat-list-item,.cm-item,.cm-card,.cm-member,.notif-item,.comment-item,.dv-reel,.story-item,.svw-row,.sv-row,.reco-card,.mg-row';
  const seen = new Set();
  const keyOf = (el) => el.className.split(' ')[0] + '|' + (el.dataset.postId || el.dataset.u || el.dataset.id || el.dataset.reel || el.textContent.slice(0, 60));
  let order = 0, orderTimer = 0;
  function enter(el) {
    const k = keyOf(el);
    if (seen.has(k)) return;   // las listas que se repintan no vuelven a parpadear
    seen.add(k);
    if (seen.size > 1500) seen.clear();
    const delay = Math.min(order++, 7) * 35;
    clearTimeout(orderTimer); orderTimer = setTimeout(() => { order = 0; }, 80);
    run(el, [{ opacity: 0, translate: '0 12px' }, { opacity: 1, translate: '0 0' }], { duration: 320, delay, easing: OUT, fill: 'backwards' });
  }
  const bubbles = new WeakMap();   // chat → cuántos mensajes había
  function newBubble(box) {
    const rows = box.querySelectorAll('.chat-bubble-row'), before = bubbles.get(box);
    bubbles.set(box, rows.length);
    if (before !== undefined && rows.length > before && rows.length - before < 4) run(rows[rows.length - 1], [{ opacity: 0, scale: '.85', translate: '0 14px' }, { opacity: 1, scale: '1', translate: '0 0' }], { duration: 300, easing: OUT });
  }
  /* Hojas y pantallas nuevas (menús, ajustes de grupo, visores…) */
  const overlay = (el) => {
    const st = getComputedStyle(el);
    if (st.position !== 'fixed' || st.display === 'none' || el.offsetHeight < 80) return;
    run(el, [{ opacity: 0, translate: '0 24px' }, { opacity: 1, translate: '0 0' }], { duration: 260, easing: OUT });
  };

  /* ---------- 3. Fotos: se funden al llegar y mientras tanto brilla su hueco ---------- */
  function photo(img) {
    if (img.complete || img.dataset.svw) return;
    img.dataset.svw = '1';
    const box = img.parentElement, big = box && box.matches('.post-media,.post-grid > *,.dv-reel,.chat-media,.pf-cell,.cm-cover');
    if (big) box.classList.add('sv-loading');
    const done = (ok) => {
      if (big) box.classList.remove('sv-loading');
      if (ok) run(img, [{ opacity: 0 }, { opacity: 1 }], { duration: 280, easing: 'ease-out' });
      img.removeEventListener('load', good); img.removeEventListener('error', bad); delete img.dataset.svw;
    };
    const good = () => done(true), bad = () => done(false);
    img.addEventListener('load', good); img.addEventListener('error', bad);
  }

  /* ---------- 4. Pantallas de carga ---------- */
  const row = '<div class="sv-sk-row"><i class="c"></i><div><i class="l"></i><i class="l"></i></div></div>';
  const SK = { rows: (n) => row.repeat(n), post: () => ('<div class="sv-sk-post">' + row + '<i class="m"></i></div>').repeat(2), reel: () => '<i></i><i></i>' };
  const make = (kind, n) => { const d = document.createElement('div'); d.className = 'sv-sk' + (kind === 'reel' ? ' sv-sk-reel' : ''); d.setAttribute('aria-hidden', 'true'); d.innerHTML = SK[kind](n); return d; };
  function loadingText(el) {
    if (el.textContent !== 'Cargando…' || el.children.length) return;
    el.textContent = '';
    el.appendChild(make('rows', 5));
    el.style.padding = '0'; el.style.textAlign = 'left';
  }
  const TEXTS = '.cm-empty,.svw-empty,.sc-p,.gs-hint';
  function holder(id, item, kind) {
    const box = document.getElementById(id);
    if (!box || box.querySelector(item)) return;
    const sk = make(kind, 6);
    box.appendChild(sk);
    const stop = () => { sk.remove(); mo.disconnect(); };
    const mo = new MutationObserver(() => { if (box.querySelector(item) || !sk.isConnected) stop(); });
    mo.observe(box, { childList: true, subtree: true });
    setTimeout(stop, navigator.onLine === false ? 2000 : 12000);
  }

  /* ---------- Vigilante ---------- */
  function added(el) {
    if (el.nodeType !== 1 || el.classList.contains('sv-sk')) return;
    if (el.matches(TEXTS)) loadingText(el);
    el.querySelectorAll(TEXTS).forEach(loadingText);
    if (el.tagName === 'IMG') photo(el); else el.querySelectorAll('img').forEach(photo);
    if (el.matches(ITEMS)) enter(el); else el.querySelectorAll(ITEMS).forEach(enter);
    if (el.parentElement === document.body) overlay(el);
  }
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'attributes') {   // corazón, guardar, pestaña activa…
        const el = m.target, was = ' ' + (m.oldValue || '') + ' ';
        if (/ (active|liked|on|saved) /.test(' ' + el.className + ' ') && !/ (active|liked|on|saved) /.test(was) && el.matches(TOUCH))
          run(el.querySelector('svg') || el, [{ scale: '1' }, { scale: '1.35', offset: .35 }, { scale: '.92', offset: .7 }, { scale: '1' }], { duration: 420, easing: OUT });
        continue;
      }
      const t = m.target;
      if (t.nodeType === 1) {
        if (t.matches(TEXTS)) loadingText(t);
        if (t.matches('.like-count,.comment-count,.share-count,.cl-unread')) run(t, [{ opacity: 0, translate: '0 6px' }, { opacity: 1, translate: '0 0' }], { duration: 220 });
        if (t.id === 'chatMessages') newBubble(t);
      }
      m.addedNodes.forEach(added);
    }
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true });

  document.querySelectorAll('img').forEach(photo);
  if (window.SvBackend && SvBackend.enabled) {
    holder('feedContainer', '.post', 'post');
    holder('chatList', '.chat-list-item', 'rows');
    holder('reelsScroll', '.reel-item', 'reel');
  }
})();
