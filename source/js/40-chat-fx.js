/* =====================================================
   40 — Efectos de desplazamiento del chat (v72)
   · Los mensajes NUEVOS entran con animación (suben y se «asientan» desde su lado); el resto del historial no se anima.
   · Desplazamiento animado hasta el último mensaje (curva propia con rAF, también en modo ligero).
   · Si estás leyendo mensajes antiguos NO se te arrastra al final cuando llega uno nuevo (antes cualquier repintado saltaba al fondo):
     aparece el botón flotante «↓ N nuevos».
   · Se engancha a renderChatMessages() de 07-mensajeria.js con before()/after().
   ===================================================== */
(function () {
  'use strict';
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let btn = null, el = null, unseen = 0, curKey = null, lastLen = 0, raf = 0, wired = false;
  const dist = (e) => e.scrollHeight - e.scrollTop - e.clientHeight;
  const rowsOf = (e) => Array.from(e.querySelectorAll('.chat-bubble-row:not(.typing-row)'));

  function smoothTo() {
    cancelAnimationFrame(raf); if (!el) return;
    const from = el.scrollTop, d0 = el.scrollHeight - el.clientHeight - from;
    if (reduce || Math.abs(d0) < 2) { el.scrollTop = el.scrollHeight; return; }
    const t0 = performance.now(), dur = Math.min(480, 200 + Math.abs(d0) * 0.22);
    const step = (t) => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.scrollTop = from + (el.scrollHeight - el.clientHeight - from) * e; if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
  }
  function ensureBtn() {
    if (btn) return btn;
    const win = document.getElementById('chatWindow'); if (!win) return null;
    btn = document.createElement('button'); btn.type = 'button'; btn.className = 'chat-to-bottom'; btn.hidden = true; btn.setAttribute('aria-label', 'Ir al último mensaje');
    btn.innerHTML = '<svg viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg><b></b>'; win.appendChild(btn);
    btn.addEventListener('click', () => { unseen = 0; smoothTo(); });
    return btn;
  }
  function update() {
    if (!el) return; const b = ensureBtn(); if (!b) return;
    const far = dist(el) > 240; if (!far) unseen = 0;
    b.hidden = !far; b.classList.toggle('has-new', unseen > 0); b.querySelector('b').textContent = unseen ? String(unseen) : '';
  }
  function wire(e) { if (wired && el === e) return; el = e; if (!wired) { e.addEventListener('scroll', update, { passive: true }); wired = true; } }

  window.svChatFx = {
    reset() { curKey = null; lastLen = 0; unseen = 0; cancelAnimationFrame(raf); if (btn) btn.hidden = true; },
    before(e, key, len) { wire(e); return { key, len, same: key === curKey && lastLen > 0, near: dist(e) < 140, top: e.scrollTop, prev: rowsOf(e).length }; },
    after(e, st, len) {
      wire(e); curKey = st.key; const added = len - lastLen, grew = st.same && added > 0; lastLen = len;   // el historial se pinta por ventanas: el nº de filas no crece, el de mensajes sí
      if (!st.same) { e.scrollTop = e.scrollHeight; unseen = 0; update(); return; }          // primera vez en este chat: directo al final
      if (!grew) { e.scrollTop = st.top; update(); return; }                                   // repintado sin mensajes nuevos: no mover la lectura
      const rows = rowsOf(e), fresh = rows.slice(-Math.min(added, rows.length)), mineLast = fresh.length && !fresh[fresh.length - 1].classList.contains('theirs');
      fresh.forEach((r, i) => { if (!reduce && r.animate) r.animate([{ opacity: 0, transform: 'translateY(22px) scale(.94)', transformOrigin: r.classList.contains('theirs') ? 'left bottom' : 'right bottom' }, { opacity: 1, transform: 'none', transformOrigin: r.classList.contains('theirs') ? 'left bottom' : 'right bottom' }], { duration: 380, delay: i * 45, easing: 'cubic-bezier(.2,.9,.25,1.05)', fill: 'backwards' }); });
      if (st.near || mineLast) { e.scrollTop = st.top; smoothTo(); }                          // desde donde estabas hasta el final, con curva
      else { e.scrollTop = st.top; unseen += fresh.filter((r) => r.classList.contains('theirs')).length; }
      update();
    }
  };
})();
