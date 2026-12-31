/* v1.22 · Verificación de edad: aviso a la cuenta restringida, envío de identificación y revisión del administrador.
   La app no decide nada: la base de datos restringe (migracion51/52); aquí solo se muestra y se envían los archivos. */
(function () {
  'use strict';
  const B = window.SvBackend;
  if (!B || !B.enabled) return;
  const BUCKET = 'verificacion';
  const rpc = async (name, args) => { const r = await B.client.rpc(name, args); if (r.error) throw new Error(r.error.message); return r.data; };
  const say = (t) => { if (typeof showAppToast === 'function') showAppToast(t); };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; if (tag === 'button') e.type = 'button'; return e; };
  let state = null, shown = false, box = null;

  const css = document.createElement('style');
  css.textContent = '#svAge{position:fixed;inset:0;z-index:200000;overflow-y:auto;background:var(--rd-bg,#fff);color:var(--rd-ink,#111);padding:calc(var(--sv-top,env(safe-area-inset-top,0px)) + 28px) 22px calc(var(--sv-bottom,0px) + 28px)}' +
    '#svAge h2{font-size:24px;margin:0 0 10px}#svAge p{line-height:1.5;margin:0 0 14px}#svAge label{display:block;font-weight:700;font-size:14px;margin:14px 0 6px}' +
    '#svAge input[type=file]{width:100%;color:inherit}#svAge button{display:block;width:100%;border:1px solid rgba(128,128,128,.4);border-radius:24px;padding:13px;margin:10px 0;font:800 14px inherit;background:transparent;color:inherit}' +
    '#svAge button.main{border-color:transparent;background:var(--rd-ink,#000);color:var(--rd-bg,#fff)}#svAge button:disabled{opacity:.5}' +
    '.sv-age-img{max-width:100%;border-radius:12px;margin:6px 0}';
  document.head.appendChild(css);

  const close = () => { if (box) { box.remove(); box = null; } };

  /* La foto se reduce y se vuelve a guardar: así no viajan la ubicación ni otros datos ocultos */
  function shrink(file) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file), i = new Image();
      i.onload = () => {
        const k = Math.min(1, 1600 / Math.max(i.naturalWidth, i.naturalHeight)), c = document.createElement('canvas');
        c.width = Math.round(i.naturalWidth * k); c.height = Math.round(i.naturalHeight * k);
        c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        c.toBlob((b) => (b ? res(b) : rej(new Error('No se pudo leer la foto'))), 'image/jpeg', 0.85);
      };
      i.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Elige una foto válida')); };
      i.src = url;
    });
  }
  async function upload(file, name) {
    const uid = (await B.session()).user.id, path = uid + '/' + Date.now() + '-' + name + '.jpg';
    const r = await B.client.storage.from(BUCKET).upload(path, await shrink(file), { contentType: 'image/jpeg' });
    if (r.error) throw new Error('No se pudo subir la foto');
    return path;
  }

  function screen() {
    close(); box = el('div'); box.id = 'svAge'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Verificación de edad');
    box.appendChild(el('h2', '', 'Verifica tu edad'));
    if (state.request === 'pending') {
      box.appendChild(el('p', '', 'Recibimos tus fotos y están en revisión. Mientras tanto puedes ver la app, pero no publicar ni escribir.'));
    } else {
      box.appendChild(el('p', '', (state.request === 'rejected' ? 'No pudimos aprobar tu solicitud anterior. ' : '') +
        'SOCIALINV es para mayores de 18 años. Tu cuenta está en modo de solo lectura hasta comprobar tu edad. Las fotos solo las ve el administrador y se borran al revisarlas.'));
      let kind = 'adult';
      const a = el('button', 'main', 'Soy mayor de 18'), m = el('button', '', 'Soy menor y mis padres lo autorizan');
      const l1 = el('label', '', 'Foto de tu identificación'), f1 = el('input'), l2 = el('label', '', 'Foto de la autorización firmada por tu padre, madre o tutor, junto a su identificación'), f2 = el('input');
      f1.type = f2.type = 'file'; f1.accept = f2.accept = 'image/*'; f1.id = 'svAgeDoc'; f2.id = 'svAgeConsent'; l1.htmlFor = f1.id; l2.htmlFor = f2.id;
      const pick = (k) => { kind = k; a.className = k === 'adult' ? 'main' : ''; m.className = k === 'minor' ? 'main' : ''; l2.hidden = f2.hidden = k !== 'minor'; };
      a.onclick = () => pick('adult'); m.onclick = () => pick('minor');
      const send = el('button', 'main', 'Enviar para revisión'); send.id = 'svAgeSend';
      send.onclick = async () => {
        if (!f1.files[0] || (kind === 'minor' && !f2.files[0])) return say('Faltan fotos');
        send.disabled = true; send.textContent = 'Enviando…';
        try {
          const doc = await upload(f1.files[0], 'id'), consent = kind === 'minor' ? await upload(f2.files[0], 'permiso') : null;
          await rpc('submit_verification', { p_kind: kind, p_doc: doc, p_consent: consent });
          state.request = 'pending'; screen();
        } catch (e) { say(e.message); send.disabled = false; send.textContent = 'Enviar para revisión'; }
      };
      box.append(a, m, l1, f1, l2, f2, send); pick('adult');
    }
    const later = el('button', '', 'Seguir viendo'); later.id = 'svAgeClose'; later.onclick = close;
    const out = el('button', '', 'Cerrar sesión'); out.onclick = async () => { try { await B.signOut(); } catch (e) { say('No se pudo cerrar'); } };
    box.append(later, out); document.body.appendChild(box);
  }

  /* Entrada en Ajustes, solo mientras la cuenta está restringida */
  function entry() {
    const last = document.querySelector('.settings-menu-item[data-settings-screen="personalization"]');
    const old = document.getElementById('settingsAge');
    if (!state.restricted) { if (old) old.remove(); return; }
    if (!last || old) return;
    const item = el('div', 'settings-menu-item'); item.id = 'settingsAge'; item.setAttribute('role', 'button'); item.tabIndex = 0;
    item.innerHTML = '<div class="smi-text"><span>Verificación de edad</span><small>Tu cuenta está restringida</small></div>';
    item.addEventListener('click', screen); item.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') screen(); });
    last.after(item);
  }

  async function check() {
    if (!navigator.onLine || !(await B.session())) return;
    try { state = await rpc('my_account_status'); } catch (e) { return; }   // sin migracion52: no se muestra nada
    if (!state) return;
    entry();
    if (!state.restricted) { close(); shown = false; } else if (!shown) { shown = true; screen(); }
  }
  setTimeout(check, 2500);
  B.onAuth((event) => { if (event === 'SIGNED_IN') setTimeout(check, 2000); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  setInterval(() => { if (!document.hidden) check(); }, 120000);
  if (window.svOnRefresh) window.svOnRefresh('home', check);

  /* ---------- Panel del administrador: pestaña «Edad» ---------- */
  window.svAdminAge = async function (body) {
    body.textContent = 'Cargando…';
    try {
      const q = await rpc('admin_age_queue'); body.textContent = '';
      const act = (parent, label, fn) => { const b = el('button', 'cm-mini', label); b.onclick = async () => { b.disabled = true; try { await fn(); window.svAdminAge(body); } catch (e) { say(e.message); b.disabled = false; } }; parent.appendChild(b); };
      body.appendChild(el('h3', '', 'Solicitudes por revisar (' + q.requests.length + ')'));
      q.requests.forEach((r) => {
        const card = el('div', 'md-card'), row = el('div', 'md-act');
        card.append(el('b', '', '@' + r.username + (r.kind === 'minor' ? ' · dice ser menor con permiso' : ' · dice ser mayor')),
          el('p', 'md-meta', 'Edad del registro: ' + (r.age == null ? 'sin fecha' : r.age) + (r.reason ? ' · Motivo: ' + r.reason : '')));
        const paths = [r.doc, r.consent].filter(Boolean);
        const view = el('button', 'cm-mini', 'Ver fotos');
        view.onclick = async () => {
          view.disabled = true;
          for (const p of paths) { const s = await B.client.storage.from(BUCKET).createSignedUrl(p, 120); if (s.data) { const i = el('img', 'sv-age-img'); i.alt = 'Documento'; i.src = s.data.signedUrl; card.appendChild(i); } }
        };
        row.appendChild(view);
        const decide = (d) => async () => {
          await rpc('admin_age_decide', { p_request: r.id, p_decision: d });
          const del = await B.client.storage.from(BUCKET).remove(paths);   // revisado: las fotos no se guardan
          if (del.error) say('Borra las fotos a mano en Supabase → Storage → verificacion');
        };
        act(row, 'Es mayor', decide('adult')); act(row, 'Menor con permiso', decide('minor')); act(row, 'Rechazar', decide('reject'));
        card.appendChild(row); body.appendChild(card);
      });
      body.appendChild(el('h3', '', 'Cuentas marcadas (' + q.flags.length + ')'));
      q.flags.forEach((f) => {
        const card = el('div', 'md-card'), row = el('div', 'md-act');
        card.append(el('b', '', '@' + f.username + (f.status === 'restricted' ? ' · restringida' : ' · por revisar')), el('p', 'md-meta', f.reason));
        act(row, 'Está bien', () => rpc('admin_age_flag', { p_user: f.user, p_action: 'clear' }));
        if (f.status !== 'restricted') act(row, 'Restringir', () => rpc('admin_age_flag', { p_user: f.user, p_action: 'restrict' }));
        card.appendChild(row); body.appendChild(card);
      });
    } catch (e) { body.textContent = e.message; }
  };
})();
