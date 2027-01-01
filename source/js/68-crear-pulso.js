/* =====================================================
   68 — Crear pulso: iconos de las opciones, miniaturas de varias fotos y ubicación
   La ubicación es solo la ciudad (permiso aproximado). En la app la calcula el propio teléfono
   (Android Geocoder, sin servicios de terceros); en el navegador se escribe a mano.
   ===================================================== */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const svg = (d) => { const s = el('span', 'cp-ico'); s.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + d + '</svg>'; return s; };
  const btn = $('composerLocationBtn'); if (!btn) return;
  btn.prepend(svg('<path d="M12 21s7-6.2 7-11.5a7 7 0 1 0-14 0C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'));

  /* ---------- Varias fotos: miniaturas para verlas todas ---------- */
  const preview = $('composerPreview');
  const strip = el('div', 'cp-thumbs'); preview.insertAdjacentElement('afterend', strip);
  const thumbs = () => {
    const list = composer.classList.contains('composer-post') ? compFiles : [];
    strip.textContent = ''; strip.hidden = list.length < 2;
    if (strip.hidden) return;
    list.forEach((f, i) => {
      const b = el('button', i ? '' : 'on'); b.type = 'button'; b.setAttribute('aria-label', 'Ver archivo ' + (i + 1));
      const m = el(f.kind === 'video' ? 'video' : 'img'); m.src = f.url; if (f.kind === 'video') m.muted = true; b.appendChild(m);
      b.onclick = () => {
        const old = preview.querySelector('img,video'), big = el(f.kind === 'video' ? 'video' : 'img'); big.src = f.url; if (f.kind === 'video') big.controls = true;
        if (old) old.replaceWith(big);
        strip.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      };
      strip.appendChild(b);
    });
  };
  const render = window.renderComposer;
  window.renderComposer = function () { const r = render.apply(this, arguments); thumbs(); return r; };

  /* ---------- Ubicación ---------- */
  const KEY = 'sv_places';
  const recent = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 5) : []; } catch (e) { return []; } };
  const remember = (v) => { try { localStorage.setItem(KEY, JSON.stringify([v].concat(recent().filter((x) => x !== v)).slice(0, 5))); } catch (e) { /* sin memoria: no pasa nada */ } };
  let page = null;
  function close() { if (page) page.remove(); page = null; }
  function choose(v) { setCompPlace(v); if (v) remember(compPlace); closeTopNavView(); }
  const row = (text, cls, fn) => { const b = el('button', 'cp-row ' + cls, text); b.type = 'button'; b.onclick = fn; return b; };

  function open() {
    close();
    page = el('div', 'cp-loc');
    const card = el('div', 'cp-card'), input = el('input'), status = el('p', 'cp-status');
    input.maxLength = 80; input.placeholder = 'Escribe un lugar (ej. CDMX, México)'; input.value = compPlace;
    const ok = row('Usar este lugar', 'cp-main', () => choose(input.value.trim()));
    input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); ok.click(); } };
    card.append(el('h3', '', 'Ubicación del pulso'), input, ok);
    const app = window.AndroidApp;
    if (app && app.locate) card.appendChild(row('Usar mi ubicación actual', 'cp-here', () => { status.textContent = 'Buscando tu ciudad…'; app.locate(); }));
    recent().forEach((v) => card.appendChild(row(v, 'cp-recent', () => choose(v))));
    if (compPlace) card.appendChild(row('Quitar ubicación', 'cp-remove', () => choose('')));
    card.append(status, el('p', 'cp-note', 'Solo se muestra la ciudad, nunca tu dirección. La ve quien pueda ver el pulso.'));
    page.appendChild(card);
    page.onclick = (e) => { if (e.target === page) closeTopNavView(); };
    document.body.appendChild(page);
    pushNavView(close);
  }
  btn.addEventListener('click', (e) => { e.preventDefault(); open(); });

  /* Respuesta del teléfono: {place} o {error} */
  window.svLocation = function (r) {
    if (!page) return;
    if (r && r.place) { choose(r.place); return; }
    page.querySelector('.cp-status').textContent = r && r.error === 'denied' ? 'No diste permiso de ubicación. Puedes escribir el lugar.'
      : r && r.error === 'off' ? 'Enciende la ubicación del teléfono e inténtalo otra vez.' : 'No se pudo encontrar tu ciudad. Escribe el lugar.';
  };
})();
