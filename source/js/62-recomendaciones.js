/* v1.21 · Recomendaciones: apunta cuánto se ve cada reel y añade «Recomendaciones» a Ajustes (edad, gustos y privacidad). */
(function () {
  'use strict';
  const B = window.SvBackend;
  if (!B || !B.enabled) return;
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const rpc = async (name, args) => { const r = await B.client.rpc(name, args); if (r.error) throw new Error(r.error.message); return r.data; };
  const say = (t) => { if (typeof showAppToast === 'function') showAppToast(t); };

  /* ---------- Cuánto se ve cada reel (solo segundos; se envía en grupos) ---------- */
  const since = new Map(), seen = new Map();
  const stop = (id) => {
    const t = since.get(id); if (!t) return; since.delete(id);
    const s = Math.round((Date.now() - t) / 1000); if (s >= 3) seen.set(id, (seen.get(id) || 0) + Math.min(s, 600));
  };
  async function send() {
    if (!seen.size || !navigator.onLine || !(await B.session())) return;
    const rows = Array.from(seen, ([id, s]) => ({ id, s })).slice(0, 50); rows.forEach((r) => seen.delete(r.id));
    try { await rpc('log_views', { p: rows }); } catch (e) { /* falta migracion50 o no hay red: no pasa nada */ }
  }
  const scroll = document.getElementById('reelsScroll');
  if (scroll && window.IntersectionObserver) {
    const watched = new Set();
    const io = new IntersectionObserver((entries) => entries.forEach((en) => {
      const id = en.target.dataset.reelId; if (!UUID.test(String(id))) return;
      if (en.intersectionRatio >= 0.6 && !document.hidden) { watched.add(id); if (!since.has(id)) since.set(id, Date.now()); }
      else { watched.delete(id); stop(id); }
    }), { threshold: [0, 0.6] });
    const observe = () => scroll.querySelectorAll('.reel-item').forEach((el) => io.observe(el));
    new MutationObserver(observe).observe(scroll, { childList: true }); observe();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { Array.from(since.keys()).forEach(stop); send(); }
      else watched.forEach((id) => since.set(id, Date.now()));
    });
    setInterval(send, 30000);
  }

  /* ---------- Ajustes → Recomendaciones ---------- */
  const css = document.createElement('style');
  css.textContent = '#settingsScreen-recommendations h4{margin:18px 20px 6px;font-size:14px}' +
    '#settingsScreen-recommendations .rc-box{padding:0 20px 6px}#settingsScreen-recommendations small.rc-note{display:block;opacity:.6;margin:4px 0 8px}' +
    '#settingsScreen-recommendations input[type=text],#settingsScreen-recommendations select{box-sizing:border-box;font:inherit;color:inherit;background:transparent;border:1px solid rgba(128,128,128,.35);border-radius:14px;padding:11px 12px}' +
    '#settingsScreen-recommendations input[type=text]{width:100%}#settingsScreen-recommendations select{min-width:86px;margin:0 8px}' +
    '#settingsScreen-recommendations select option{color:#111;background:#fff}' +
    '#settingsScreen-recommendations .rc-chips{display:flex;flex-wrap:wrap;gap:6px}#settingsScreen-recommendations .rc-chips span{border:1px solid rgba(128,128,128,.35);border-radius:999px;padding:5px 11px;font-size:13px}' +
    '#settingsScreen-recommendations .rc-save{display:block;width:calc(100% - 40px);margin:18px 20px;border:0;border-radius:24px;padding:13px;font:800 14px inherit;background:var(--rd-ink,#000);color:var(--rd-bg,#fff)}';
  document.head.appendChild(css);

  const toggle = (id, title, sub) => '<div class="settings-toggle-row"><div class="smi-text"><span>' + title + '</span><small>' + sub +
    '</small></div><label class="settings-switch"><input type="checkbox" id="rc-' + id + '" checked><span class="settings-switch-track"></span></label></div>';
  const ages = (id) => { let o = ''; for (let a = 18; a <= 99; a++) o += '<option value="' + a + '">' + a + '</option>'; return '<select id="rc-' + id + '">' + o + '</select>'; };
  const list = (text) => text.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 20);

  function build() {
    const last = document.querySelector('.settings-menu-item[data-settings-screen="personalization"]');
    const screen = document.getElementById('settingsScreen-personalization');
    if (!last || !screen || document.getElementById('settingsReco')) return;
    const item = document.createElement('div');
    item.className = 'settings-menu-item'; item.id = 'settingsReco'; item.setAttribute('role', 'button'); item.tabIndex = 0;
    item.innerHTML = '<div class="smi-icon"><svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="4"></circle><path d="M2 21a7 7 0 0 1 14 0"></path><path d="M19 8v6M16 11h6"></path></svg></div>' +
      '<div class="smi-text"><span>Recomendaciones</span><small>Personas, edades y tus gustos</small></div><svg class="smi-chev" viewBox="0 0 24 24"><path d="M9 18l6-6-6-6"></path></svg>';
    const icon = last.firstElementChild; if (icon) item.firstElementChild.className = icon.className;
    const page = document.createElement('div');
    page.className = 'settings-screen'; page.id = 'settingsScreen-recommendations';
    page.innerHTML =
      '<div id="rc-agebox" hidden><h4>Edad de las personas sugeridas</h4><div class="rc-box">De ' + ages('min') + 'a ' + ages('max') + '</div></div>' +
      '<h4>Música que te gusta</h4><div class="rc-box"><input type="text" id="rc-artists" maxlength="600" placeholder="Artistas separados por comas"></div>' +
      '<h4>Temas que te interesan</h4><div class="rc-box"><input type="text" id="rc-topics" maxlength="400" placeholder="futbol, cocina, anime"></div>' +
      toggle('use_activity', 'Aprender de mi actividad', 'Me gusta, guardados, comentarios y reels que veo') +
      toggle('discover', 'Descubrir cosas nuevas', 'Algunas sugerencias fuera de tus gustos') +
      toggle('discoverable', 'Aparecer en sugerencias', 'Otras personas pueden encontrarte') +
      '<div id="rc-mine" hidden><h4>Lo que la app cree que te gusta</h4><div class="rc-box rc-chips" id="rc-chips"></div></div>' +
      '<button type="button" class="rc-save" id="rc-save">Guardar</button>' +
      '<div class="rc-box"><small class="rc-note">La edad sale de tu fecha de nacimiento y nadie más la ve. Las cuentas de menores nunca se sugieren a adultos.</small></div>';
    last.after(item); screen.parentNode.appendChild(page);
    const $ = (id) => document.getElementById('rc-' + id);
    const save = $('save');

    async function paint() {
      save.disabled = true;
      try {
        const p = await rpc('get_reco_prefs'); if (!p) return;
        $('agebox').hidden = !p.adult;
        $('min').value = p.age_min; $('max').value = p.age_max;
        $('artists').value = p.artists.join(', '); $('topics').value = p.topics.join(', ');
        ['use_activity', 'discover', 'discoverable'].forEach((k) => { $(k).checked = !!p[k]; });
        const chips = $('chips'); chips.textContent = '';
        p.interests.forEach((i) => { const s = document.createElement('span'); s.textContent = i.kind === 'tag' ? '#' + i.val : i.val; chips.appendChild(s); });
        $('mine').hidden = !p.interests.length;
        save.disabled = false;
      } catch (e) { say('Todavía no está activado en el servidor (falta migracion50)'); }
    }
    save.addEventListener('click', async () => {
      save.disabled = true;
      try {
        await rpc('set_reco_prefs', { p: { age_min: +$('min').value, age_max: +$('max').value, artists: list($('artists').value), topics: list($('topics').value),
          use_activity: $('use_activity').checked, discover: $('discover').checked, discoverable: $('discoverable').checked } });
        if (!$('use_activity').checked) { seen.clear(); since.clear(); }
        say('Guardado'); window.dispatchEvent(new Event('sv-reco-changed')); await paint();
      } catch (e) { say('No se pudo guardar'); save.disabled = false; }
    });
    const open = () => { showSettingsScreen('recommendations'); paint(); };
    item.addEventListener('click', open);
    item.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') open(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
})();
