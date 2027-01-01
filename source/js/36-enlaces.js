/* =====================================================
   36 — Compartir hacia fuera y abrir enlaces compartidos (v63)
   · «Enviar a» (WhatsApp, Correo, Mensaje, Más) antes solo animaba el icono: ahora abre la app de destino con el enlace
     (o el menú nativo de compartir). Es la vía de crecimiento «apalancarse en redes existentes»: cada pulso compartido
     lleva a un amigo a la app.
   · Un enlace #post-<uuid> abre ese pulso (RLS decide si puedes verlo; si no, aviso claro). Reels y comentarios: aviso.
   ===================================================== */
(function () {
  'use strict';
  const B = window.SvBackend, UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const toast = (t) => { if (typeof showAppToast === 'function') showAppToast(t); };

  /* ---------- 1) Compartir hacia fuera ---------- */
  const row = document.getElementById('shareAppsRow'), linkEl = document.getElementById('shareLinkPreview');
  function copyLink(link) {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(link).then(() => toast('Enlace copiado'), () => toast('No se pudo copiar el enlace'));
    else toast('Tu navegador no permite copiar. Copia el enlace de arriba');
  }
  function shareOut(app) {
    const link = (linkEl && linkEl.textContent || '').trim(); if (!link) return;
    const ctx = typeof activeShareContext !== 'undefined' ? activeShareContext : null;
    const what = ctx && ctx.kind === 'reel' ? 'un reel' : ctx && ctx.kind === 'comment' ? 'un comentario' : ctx && ctx.kind === 'profile' ? 'un perfil' : 'un pulso';
    const text = 'Mira ' + what + ' en SocialInv: ' + link, enc = encodeURIComponent;
    if (app === 'whatsapp') window.open('https://wa.me/?text=' + enc(text), '_blank', 'noopener');
    else if (app === 'mail') location.href = 'mailto:?subject=' + enc('Mira esto en SocialInv') + '&body=' + enc(text);
    else if (app === 'sms') location.href = 'sms:?&body=' + enc(text);
    else if (navigator.share) navigator.share({ title: 'SocialInv', text: 'Mira ' + what + ' en SocialInv', url: link }).catch((e) => { if (e && e.name !== 'AbortError') copyLink(link); });
    else copyLink(link);
  }
  if (row) row.addEventListener('click', (e) => { const it = e.target.closest('.share-app-item'); if (it) shareOut(it.dataset.app); });

  /* ---------- 2) Abrir #post-<uuid> ---------- */
  let view = null, body = null;
  function closeView() { if (view) { view.classList.remove('open'); body.innerHTML = ''; } }
  function ensureView() {
    if (view) return;
    view = document.createElement('div'); view.id = 'linkPostView'; view.className = 'link-post-view';
    view.innerHTML = '<div class="lpv-bar"><button type="button" class="lpv-back" aria-label="Volver"><svg viewBox="0 0 24 24"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg></button><b>Pulso</b></div><div class="lpv-body"></div>';
    document.body.appendChild(view); body = view.querySelector('.lpv-body');
    view.querySelector('.lpv-back').addEventListener('click', () => closeTopNavView());
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  async function ready() {      // espera a que haya sesión (el enlace puede abrirse nada más arrancar)
    for (let i = 0; i < 20; i++) { try { await B.myProfile(); return true; } catch (e) { await wait(1500); } }
    return false;
  }
  let busy = false;
  async function openFromHash() {
    const who = /^#@([A-Za-z0-9._]{3,30})$/.exec(location.hash || '');
    if (who) {
      history.replaceState(history.state, '', location.pathname + location.search);
      if (!B || !B.enabled || !(await ready())) { toast('Inicia sesión para abrir este enlace'); return; }
      try { const p = await B.profile(who[1]); if (!p) return toast('Esa cuenta no existe'); window.svEnsureUser(p); openProfile(p.username); } catch (e) { toast('No se pudo abrir el perfil'); }
      return;
    }
    const m = /^#(post|reel|comment)-(.+)$/.exec(location.hash || ''); if (!m || busy) return;
    const kind = m[1], id = m[2];
    history.replaceState(history.state, '', location.pathname + location.search);   // el enlace se consume: al recargar no se reabre
    if (kind === 'comment') { toast('Este enlace no se puede abrir directamente'); return; }
    if (!B || !B.enabled || !UUID.test(id)) { toast('Enlace no válido'); return; }
    busy = true;
    try {
      if (!(await ready())) { toast('Inicia sesión para abrir este enlace'); return; }
      const r = await B.postById(id);
      if (!r || !r.author) { toast('Este pulso no existe o no puedes verlo'); return; }
      if (typeof window.svRenderRows !== 'function') { toast('No se pudo abrir el enlace ahora. Inténtalo de nuevo'); return; }
      ensureView(); body.innerHTML = ''; await window.svRenderRows(body, [r], false);
      if (!view.classList.contains('open')) { view.classList.add('open'); pushNavView(closeView); }
    } catch (e) { if (window.SvSync && SvSync.toast) SvSync.toast(e.message); else toast('No se pudo abrir el enlace'); }
    finally { busy = false; }
  }
  window.addEventListener('hashchange', openFromHash);
  if (location.hash) setTimeout(openFromHash, 600);
})();
