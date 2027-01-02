/* Formato m:ss global (el de 07 vive dentro de su IIFE y no es visible aquí; el timeline de Reels lo necesita) */
function formatDuration(t){t=Math.max(0,Math.floor(t||0));return Math.floor(t/60)+':'+String(t%60).padStart(2,'0');}
/* ===================================================== */
/* SHEET DE COMPARTIR (link + apps + contactos)             */
/* ===================================================== */
const shareSheetOverlay = document.getElementById('shareSheetOverlay');
const shareSheet = document.getElementById('shareSheet');
const shareLinkPreview = document.getElementById('shareLinkPreview');
const shareCopyLinkBtn = document.getElementById('shareCopyLinkBtn');
const shareAppsRow = document.getElementById('shareAppsRow');
const shareUsersList = document.getElementById('shareUsersList');

const SHARE_APPS = [
  { id: 'whatsapp', label: 'WhatsApp', icon: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>' },
  { id: 'mail', label: 'Correo', icon: '<rect x="2" y="4" width="20" height="16" rx="2"/><polyline points="2 7 12 14 22 7"/>' },
  { id: 'sms', label: 'Mensaje', icon: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>' },
  { id: 'more', label: 'Más', icon: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>' }
];

let activeShareContext = null; // { kind: 'post'|'reel', id, cover, label }

function buildShareContext(btn) {
  const postId = btn.dataset.postShare;
  const reelId = btn.dataset.reelShare;
  if (postId) {
    const postEl = document.querySelector(`[data-post-id="${postId}"]`);
    const img = postEl ? postEl.querySelector('.post-grid img, .post-media img, .grid-item img') : null;
    const caption = postEl ? postEl.querySelector('.post-caption') : null;
    return {
      kind: 'post', id: postId,
      cover: img ? img.src : '',
      mediaKind: 'image',
      label: caption ? caption.textContent.trim().slice(0, 60) : 'Pulso'
    };
  }
  if (reelId) {
    const reelEl = document.querySelector(`[data-reel-id="${reelId}"]`);
    const media = reelEl ? reelEl.querySelector('img, video') : null;
    const desc = reelEl ? reelEl.querySelector('.desc') : null;
    return {
      kind: 'reel', id: reelId,
      cover: media ? media.src : '',
      mediaKind: media && media.tagName === 'VIDEO' ? 'video' : 'image',
      label: desc ? desc.textContent.trim().slice(0, 60) : 'Reel'
    };
  }
  return null;
}

function openShareSheet(btn) {
  const ctx = buildShareContext(btn);
  if (!ctx) return;
  openShareSheetCtx(ctx);
}

// Abre la hoja de compartir para cualquier contexto: pulso, reel o comentario.
function openShareSheetCtx(ctx) {
  activeShareContext = ctx;

  const link = svShareLink(ctx.kind === 'profile' ? 'user' : ctx.kind, ctx.id);
  shareLinkPreview.textContent = link;

  // Copia el enlace automáticamente al abrir, como pediste
  if (ctx.kind !== 'comment' && navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(link).catch(() => {});
  }

  shareAppsRow.innerHTML = SHARE_APPS.map(app => `
    <div class="share-app-item" data-app="${app.id}">
      <div class="share-app-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${app.icon}</svg></div>
      <span>${app.label}</span>
    </div>`).join('');
  shareAppsRow.querySelectorAll('.share-app-item').forEach(el => {
    el.addEventListener('click', () => {
      el.querySelector('.share-app-icon').style.transform = 'scale(0.85)';
      setTimeout(() => { el.querySelector('.share-app-icon').style.transform = ''; }, 200);
    });
  });

  shareSearchInput.value = '';
  renderShareContacts(ctx, '');

  const shareSheetAlreadyOpen = shareSheet.classList.contains('open');
  shareSheetOverlay.classList.add('open');
  shareSheet.classList.add('open');
  if (!shareSheetAlreadyOpen) pushNavView(closeShareSheet);
}


// Lista de contactos para enviar: primero a quienes sigues, filtrable por búsqueda.
const shareSearchInput = document.getElementById('shareSearchInput');
function renderShareContacts(ctx, query) {
  const q = (query || '').trim().toLowerCase().replace(/^@/, '');
  let list = Object.keys(usersData).filter(u => u !== myUsername && !(window.SocialInv && SocialInv.isBlocked(u)));
  if (q) list = list.filter(u => u.toLowerCase().includes(q) || (usersData[u].name || '').toLowerCase().includes(q));
  list.sort((a, b) => (followingState.has(b) - followingState.has(a)) || a.localeCompare(b));
  shareUsersList.innerHTML = list.length ? list.map(u => `
    <div class="share-user-item" data-share-user="${escapeHtml(u)}">
      <img src="${escapeHtml(usersData[u].avatar)}" alt="">
      <span class="share-user-names"><b>${escapeHtml(usersData[u].name || u)}</b><small>@${escapeHtml(u)}${followingState.has(u) ? ' · Siguiendo' : ''}</small></span>
      <div class="share-send-pill">Enviar</div>
    </div>`).join('') : SvDuke.empty({ pose: 'peek', compact: true, size: 88, title: 'Nadie coincide', sub: 'Prueba con otro nombre' });
  shareUsersList.querySelectorAll('.share-user-item').forEach(item => {
    item.addEventListener('click', () => {
      const pill = item.querySelector('.share-send-pill');
      if (pill.classList.contains('sent')) return;
      const username = item.dataset.shareUser;
      const payload = ctx.kind === 'profile' ? { profile: ctx.id, cover: ctx.cover, label: ctx.label } : ctx.kind === 'comment'
        ? { kind: 'comment', comment: ctx.comment, cover: ctx.cover, label: ctx.label }
        : { postId: ctx.kind === 'post' ? ctx.id : undefined, reelId: ctx.kind === 'reel' ? ctx.id : undefined, cover: ctx.cover, kind: ctx.mediaKind, label: ctx.label };
      sendSharedContentToUser(username, payload);
      pill.textContent = 'Enviado'; pill.classList.add('sent');
      const what = ctx.kind === 'reel' ? 'reel' : ctx.kind === 'comment' ? 'comentario' : ctx.kind === 'profile' ? 'perfil' : 'pulso';
      showAppToast(`Enviaste el ${what} a <b>@${escapeHtml(username)}</b>`);
      if (window.SocialInv && SocialInv.afterShare) SocialInv.afterShare(username);
    });
  });
}
shareSearchInput.addEventListener('input', () => { if (activeShareContext) renderShareContacts(activeShareContext, shareSearchInput.value); });

function closeShareSheet() {
  shareSheetOverlay.classList.remove('open');
  shareSheet.classList.remove('open');
  activeShareContext = null;
}

shareSheetOverlay.addEventListener('click', closeTopNavView);
shareCopyLinkBtn.addEventListener('click', () => {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(shareLinkPreview.textContent).then(() => {
      const original = shareCopyLinkBtn.querySelector('b').textContent;
      shareCopyLinkBtn.querySelector('b').textContent = 'Copiado';
      setTimeout(() => { shareCopyLinkBtn.querySelector('b').textContent = original; }, 1200);
    }).catch(() => {});
  }
});

navIcons.forEach(icon => {
  icon.onclick = () => {
    const tab = icon.dataset.tab;

    if (tab === 'messages') {
      if (getCurrentMainView() !== 'messenger') openMessenger();
      return;
    }

    const targetView = tab === 'search' ? 'search' : tab; // 'home' | 'reels' | 'search'
    const previousView = getCurrentMainView();
    if (previousView === targetView) return; // ya estás ahí, no apila nada

    showMainView(targetView);
    if (targetView === 'search') {
      renderSearchResults('');
      setTimeout(() => searchInput.focus(), 280);
    }
    const restoreView = previousView;
    pushNavView(() => showMainView(restoreView));
  }
});

// Reinicia una animación CSS aunque ya tenga la clase aplicada
function retriggerViewAnim(el) {
  el.classList.remove('view-anim-in');
  void el.offsetWidth;
  el.classList.add('view-anim-in');
}

// Reels: like con doble tap y botón individual (reutilizable para reels nuevos)
// Construye el HTML de un reel (imagen o video) con el nuevo diseño: fondo
// desenfocado + medio frontal con su proporción natural, header con avatar/usuario,
// fila de acciones (guardar · comentar · like · compartir · repostear) y, en video, el HUD de pausa (sonido) y el indicador al deslizar (v50).
// La usan tanto el reel semilla como los reels nuevos publicados desde el composer.
// v51 · `seg` = el vídeo está partido en segmentos (lib/mp4-seg.js): sin src (lo pone SvSegPlayer al reproducir) y el fondo es un <canvas> pequeño
// que copia el fotograma, para no descargar el vídeo dos veces.
function buildReelItemHTML({reelId, mediaKind, mediaUrl, username, avatarUrl, caption, likeCount=0, commentCount=0, seg=false}){
  const isVideo = mediaKind === 'video';
  const mediaBg = isVideo
    ? `<canvas class="reel-media-bg" width="36" height="64" aria-hidden="true"></canvas>`
    : `<img class="reel-media-bg" src="${escapeHtml(mediaUrl)}" alt="">`;
  const mediaFg = isVideo
    ? (seg ? `<video class="reel-media-fg" loop playsinline preload="none" data-seg="1"></video>` : `<video class="reel-media-fg" src="${escapeHtml(mediaUrl)}" loop playsinline preload="none"></video>`)
    : `<img class="reel-media-fg" src="${escapeHtml(mediaUrl)}" alt="">`;
  const uA = escapeHtml(username), idA = escapeHtml(reelId), avA = escapeHtml(avatarUrl);
  const siguiendo = followingState.has(username);
  return `
  <div class="reel-item" data-reel-id="${idA}" data-media-kind="${mediaKind}"${siguiendo ? ' data-following="1"' : ''}>
    ${mediaBg}
    <div class="reel-media-fg-container">${mediaFg}</div>
    <div class="reel-ui-layer">
      <div class="reel-top-bar-container">
        <div class="reel-top-bar">
          <div class="reel-top-bar-center">
            <span class="reel-tab-amigos">Amigos</span>
            <i class="reel-tab-sep" aria-hidden="true"></i>
            <span class="reel-tab-general">General</span>
          </div>
        </div>
        <div class="reel-meta-row">
          <div class="reel-top-bar-left" data-username="${uA}">
            <span class="reel-av"><img class="reel-circle-ft" src="${avA}" alt=""><i class="reel-av-check" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 12.5l4 4 8-9" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg></i></span>
            <span class="reel-top-username">${uA}</span>
          </div>
          ${username === myUsername ? `
          <div class="reel-action-item reel-delete-btn" role="button" tabindex="0" aria-label="Eliminar reel">
            <svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
          </div>` : ''}
        </div>
      </div>
      <div class="reel-meta">
        <div class="reel-info">
          <div class="user" data-username="${uA}">${uA}</div>
          <div class="desc">${escapeHtml(caption||'')}</div>
        </div>
      </div>
      <div class="reel-right-column">
        <div class="reel-action like-btn reel-floating-action">
          <svg viewBox="0 0 24 24"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z"/></svg>
          <span class="reel-floating-action-text like-count">${likeCount}</span>
        </div>
        <div class="reel-black-capsule">
          <div class="reel-action comment-btn reel-action-item">
            <svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"></path></svg>
            <span class="reel-action-text comment-count">${commentCount}</span>
          </div>
          <div class="reel-action-item reel-repost-btn">
            <svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 1 21 5 17 9"></polyline><path d="M3 11V9a4 4 0 0 1 4-4h14"></path><polyline points="7 23 3 19 7 15"></polyline><path d="M21 13v2a4 4 0 0 1-4 4H3"></path></svg>
            <span class="reel-action-text repost-count">0</span>
          </div>
          <div class="reel-action share-pin-btn reel-action-item" data-reel-share="${idA}">
            <svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon></svg>
          </div>
          <div class="reel-action-item reel-save-btn">
            <svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path></svg>
          </div>
          <div class="reel-action-item">
            <div class="reel-audio-disc"><img src="${avA}" class="reel-audio-disc-inner"></div>
          </div>
        </div>
      </div>
      ${isVideo ? `<div class="reel-hud" aria-live="polite">
        <div class="reel-circle-btn reel-sound-btn" role="button" tabindex="0" aria-label="Activar o silenciar el sonido">
          <svg class="snd-on" viewBox="0 0 24 24"><path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>
          <svg class="snd-off" viewBox="0 0 24 24"><path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M22 9l-6 6M16 9l6 6"/></svg>
        </div>
        <span class="reel-hud-hint">Toca para activar el sonido</span>
      </div>
      <div class="rg-scrub" aria-hidden="true"><b class="rg-scrub-t">0:00</b><div class="rg-scrub-bar"><i></i></div><span class="rg-scrub-d">0:00</span><em class="rg-scrub-dl"></em></div>` : ''}
    </div>
  </div>`;
}

// Animación premium de like (estilo X/Twitter): el ícono hace un pop elástico,
// un destello radial aparece detrás, y una ráfaga de mini-corazones (no puntos
// genéricos) explota con rotación variable.
// Crea un elemento temporal posicionado en (cx,cy) sobre toda la página y lo
// elimina solo tras su animación — patrón que se repetía suelto en el destello,
// las partículas y el anillo de las animaciones de reels.
function spawnFloatingFx(className, cx, cy, lifespanMs, innerHTML){
  const el = document.createElement('div');
  el.className = className;
  if(innerHTML) el.innerHTML = innerHTML;
  el.style.left = cx+'px'; el.style.top = cy+'px';
  document.body.appendChild(el);
  setTimeout(()=>el.remove(), lifespanMs);
  return el;
}
function showLikeBurst(btnEl){
  const svg = btnEl.querySelector('svg');
  if(svg){ svg.classList.remove('reel-like-pop'); void svg.offsetWidth; svg.classList.add('reel-like-pop'); }
  const rect = btnEl.getBoundingClientRect();
  const cx = rect.left+rect.width/2, cy = rect.top+rect.height/2;
  spawnFloatingFx('reel-like-glow', cx, cy, 650);
  const N = 7;
  const heartSvg = '<svg viewBox="0 0 24 24"><path d="M12 21s-7-4.35-9.5-8.5C.7 9 2 5 5.5 4.2 8 3.6 10 5 12 7.5 14 5 16 3.6 18.5 4.2 22 5 23.3 9 21.5 12.5 19 16.65 12 21 12 21z"/></svg>';
  for(let i=0;i<N;i++){
    const angle = (Math.PI*2*i)/N + (Math.random()*0.4-0.2);
    const dist = 26+Math.random()*20;
    const p = spawnFloatingFx('reel-like-burst-particle', cx, cy, 680, heartSvg);
    p.style.setProperty('--dx', Math.cos(angle)*dist+'px');
    p.style.setProperty('--dy', Math.sin(angle)*dist+'px');
    p.style.setProperty('--rot', (Math.random()*140-70)+'deg');
  }
}
// Microinteracción premium genérica: pop elástico + un anillo que se expande desde
// el centro del ícono tocado — cualquier botón de la cápsula se siente vivo.
function popReelIcon(el){
  const svg = el.querySelector('svg');
  if(!svg)return;
  svg.classList.remove('reel-icon-pop'); void svg.offsetWidth; svg.classList.add('reel-icon-pop');
  const rect = el.getBoundingClientRect();
  spawnFloatingFx('reel-icon-ring', rect.left+rect.width/2, rect.top+rect.height/2, 520);
}

/* =====================================================
   v49 · SONIDO de los reels
   Causa del «no hay audio»: el reel se construía con `muted` en AMBOS vídeos (el de fondo desenfocado y el de frente) y no existía
   ninguna lógica ni botón para activar el sonido: el archivo subido conservaba su audio, pero nunca se reproducía.
   Ahora:
   · El vídeo de FONDO (copia desenfocada) es siempre mudo; solo suena el de FRENTE, y solo el del reel en pantalla.
   · El sonido es una preferencia global (activado por defecto, se recuerda) con un botón en la barra superior.
   · Los navegadores pueden negar el autoplay con sonido (sobre todo iOS): entonces se reproduce en silencio, el botón avisa
     («sound-blocked») y el PRIMER toque del usuario lo activa, sin que tenga que buscar nada.
   · Se pausa al salir de Reels y al minimizar la app (si no, seguiría sonando por detrás).
   ===================================================== */
let reelSoundOn = true;
try { reelSoundOn = localStorage.getItem('sv_reel_sound') !== '0'; } catch (e) { /* sin almacenamiento: sonido activado */ }
function reelSoundUI() { reelsView.dataset.sound = reelSoundOn ? 'on' : 'off'; }
reelSoundUI();
/* v50 · FUNDIDO DE AUDIO al cambiar de reel: el que sale baja a 0 y el que entra sube desde 0, así el corte no es brusco.
   Se hace con `volume` (0–1) cuadro a cuadro. iOS/Safari ignora `volume` en <video> (siempre 1): allí el cambio sigue siendo directo, sin romper nada. */
const REEL_FADE_IN_MS = 420, REEL_FADE_OUT_MS = 260;
function reelFade(v, to, ms, done) {
  if (!v || v.tagName !== 'VIDEO') { if (done) done(); return; }
  cancelAnimationFrame(v._fadeRaf);
  const from = v.volume, t0 = performance.now();
  if (ms <= 0 || from === to || document.hidden) { v.volume = to; if (done) done(); return; }
  const step = (now) => {
    const k = Math.min(1, (now - t0) / ms);
    v.volume = Math.max(0, Math.min(1, from + (to - from) * k));
    if (k < 1) v._fadeRaf = requestAnimationFrame(step); else if (done) done();
  };
  v._fadeRaf = requestAnimationFrame(step);
}
/* v50 · HUD de pausa: al pausar aparece el botón de sonido en el centro y se esconde solo a los pocos segundos,
   para que una captura de pantalla de ese instante salga limpia. */
const REEL_HUD_MS = 2600;
function reelHud(reel, on) {
  clearTimeout(reel._hudT);
  reel.classList.toggle('reel-hud-on', !!on);
  if (on) reel._hudT = setTimeout(() => reel.classList.remove('reel-hud-on'), REEL_HUD_MS);
}
/* v51 · Reels por segmentos: se conecta el reproductor (lib/seg-player.js) al empezar a verlo y se suelta al irse (libera memoria); al volver sigue por donde iba */
function reelSegAttach(reel, fg, bg) {
  if (!fg.dataset.seg || reel._segH || !reel._seg || !window.SvSegPlayer) return;
  const t = reel._segT || 0;
  reel._segH = SvSegPlayer.attach(fg, reel._seg.seg, { base: reel._seg.url, bg: bg && bg.tagName === 'CANVAS' ? bg : null, onError: () => { reel.classList.add('reel-seg-error'); } });
  if (t > 0.5) fg.addEventListener('loadedmetadata', () => { try { fg.currentTime = t; } catch (e) { /* nada */ } }, { once: true });
}
function reelSegDetach(reel, fg) {
  if (!reel._segH) return;
  reel._segT = fg.currentTime || 0; reel._segH.detach(); reel._segH = null;
}
/* Adelanta solo el siguiente reel (con ahorro de datos o 2G, nada). */
function reelPrefetchNext(reel) {
  const c = navigator.connection || {}, next = reel.nextElementSibling;
  if (c.saveData || (window.svSlow && svSlow()) || !next) return;
  const v = next.querySelector('video.reel-media-fg:not([data-seg])'); if (v && v.preload === 'none') v.preload = 'auto';
}
/* Fondo desenfocado: copia del fotograma del propio vídeo (sin segunda descarga) */
function reelPaintBg(fg, bg) {
  const vw = fg.videoWidth, vh = fg.videoHeight; if (!vw || !bg.getContext) return;
  const s = Math.max(bg.width / vw, bg.height / vh), w = vw * s, h = vh * s;
  try { bg.getContext('2d').drawImage(fg, (bg.width - w) / 2, (bg.height - h) / 2, w, h); } catch (e) { /* aún sin fotograma */ }
}
function reelPlayMedia(reel, fadeIn) {
  const fg = reel.querySelector('.reel-media-fg'), bg = reel.querySelector('.reel-media-bg');
  if (!fg || fg.tagName !== 'VIDEO') return;
  reelSegAttach(reel, fg, bg);
  reelPrefetchNext(reel);
  if (bg && bg.tagName === 'VIDEO') { bg.muted = true; bg.play().catch(() => {}); }
  fg.muted = !reelSoundOn;
  if (fadeIn && reelSoundOn) { cancelAnimationFrame(fg._fadeRaf); fg.volume = 0; } else if (fg.volume < 1) reelFade(fg, 1, 0);
  const pr = fg.play();
  if (fadeIn && reelSoundOn) { if (pr && pr.then) pr.then(() => reelFade(fg, 1, REEL_FADE_IN_MS)).catch(() => { fg.volume = 1; }); else reelFade(fg, 1, REEL_FADE_IN_MS); }
  if (pr && pr.catch) pr.catch((err) => {
    if (!fg.muted && err && err.name === 'NotAllowedError') { fg.muted = true; fg.volume = 1; reelsView.classList.add('sound-blocked'); fg.play().catch(() => {}); }
  });
}
document.addEventListener('pointerup', () => {   // cualquier toque es un gesto del usuario: ahora sí se puede soltar el sonido bloqueado
  if (!reelsView.classList.contains('sound-blocked')) return;
  reelsView.classList.remove('sound-blocked');
  const cur = reelsView.querySelector('.reel-item.reel-playing .reel-media-fg');
  if (cur && cur.tagName === 'VIDEO' && reelSoundOn) cur.muted = false;
}, true);
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('.reel-sound-btn'); if (!b) return;
  e.stopPropagation();
  reelSoundOn = !reelSoundOn;
  try { localStorage.setItem('sv_reel_sound', reelSoundOn ? '1' : '0'); } catch (err) { /* opcional */ }
  reelsView.classList.remove('sound-blocked'); reelSoundUI();
  document.querySelectorAll('.reel-media-fg').forEach((v) => { if (v.tagName === 'VIDEO') { v.muted = !reelSoundOn; if (reelSoundOn) v.volume = 1; } });
  const r = b.closest('.reel-item'); if (r) reelHud(r, true);   // sigue visible unos segundos más tras tocarlo
}, true);
document.addEventListener('click', (e) => {   // descripción: una línea; tocarla la despliega
  const d = e.target.closest && e.target.closest('.reel-info .desc'); if (d) d.closest('.reel-item').classList.toggle('reel-desc-open');
});
document.addEventListener('visibilitychange', () => {
  document.querySelectorAll('.reel-item.reel-playing').forEach((r) => {
    if (document.hidden) r.querySelectorAll('video').forEach((v) => v.pause());
    else if (!r.classList.contains('reel-paused-manually')) reelPlayMedia(r);
  });
});

// Solo un reel reproduce a la vez: en cuanto uno entra a la mitad del viewport,
// arranca su video (fg+bg) y pausa cualquier otro — evita tener decenas de videos
// corriendo a la vez en segundo plano mientras se hace scroll por el feed.
let reelPlaybackObserver=null;
function ensureReelPlaybackObserver(){
  if(reelPlaybackObserver) return reelPlaybackObserver;
  reelPlaybackObserver=new IntersectionObserver((entries)=>{
    entries.forEach(entry=>{
      const reel=entry.target;
      const bg=reel.querySelector('.reel-media-bg');
      const fg=reel.querySelector('.reel-media-fg');
      const isVideo=reel.dataset.mediaKind==='video';
      if(entry.isIntersecting && entry.intersectionRatio>=0.6){
        reel.classList.add('reel-playing');
        if(isVideo && fg){ reelPlayMedia(reel, true); }
      }else{
        const eraPlaying = reel.classList.contains('reel-playing');
        reel.classList.remove('reel-playing');
        reelHud(reel, false);
        if(isVideo && fg){
          const parar = () => { if (reel.classList.contains('reel-playing')) return; fg.pause(); if(bg) bg.pause(); fg.volume = 1; reelSegDetach(reel, fg); };
          if (eraPlaying && !fg.paused && !fg.muted) reelFade(fg, 0, REEL_FADE_OUT_MS, parar); else parar();
        }
      }
    });
  },{root:reelsScroll,threshold:[0,0.6]});
  return reelPlaybackObserver;
}

function initReelInteractions(reel) {
  if (reel.dataset.reelInit) return;
  reel.dataset.reelInit = "true";
  { const cbg = reel.querySelector('canvas.reel-media-bg'); if (cbg) { cbg.pause = () => {}; cbg.play = () => Promise.resolve(); } }   // v51: el fondo de un reel por segmentos es un <canvas> (no tiene pausa/reproducir)

  // Toca la pantalla = pausa/reanuda el video (si no fue un long-press de 2x, ver abajo)
  attachTapHandler(reel, () => {
      if (reel.dataset.suppressTapPause === '1') return;
      const fg = reel.querySelector('.reel-media-fg');
      if (!fg || reel.dataset.mediaKind !== 'video') return;
      const bg = reel.querySelector('.reel-media-bg');
      if (fg.paused) { reelPlayMedia(reel); reel.classList.remove('reel-paused-manually'); reelHud(reel, false); }
      else { fg.pause(); if (bg) bg.pause(); reel.classList.add('reel-paused-manually'); reelHud(reel, true); }
  }, () => {
      showHeartAnimation(reel);
      const btn = reel.querySelector('.reel-action.like-btn');
      const wasLiked = btn.classList.contains('active') || btn.classList.contains('liked');
      handleAddLike(btn, '.like-count');
      if (!wasLiked) showLikeBurst(btn);
  }, '.reel-right-column, .reel-top-bar-container, .reel-hud, .reel-meta-row, .reel-info .desc');

  // Mantener presionado el lado DERECHO reproduce a 2x mientras se sostiene
  (function setup2xHold(){
    const HOLD_MS = 420;   // v51: un poco más que la pausa que arma la búsqueda (260 ms, 35-reels-gestos.js)
    let holdTimer=null, active=false, sx=0, sy=0;
    reel.addEventListener('touchstart', (e) => {
      if (e.target.closest('.reel-right-column, .reel-top-bar-container, .reel-hud, .reel-meta-row, .reel-info .desc')) return;
      if (reel.dataset.mediaKind !== 'video') return;
      const touchX = e.touches[0].clientX; sx = touchX; sy = e.touches[0].clientY;
      if (touchX < window.innerWidth * 0.5) return; // el 2x es solo del lado derecho
      holdTimer = setTimeout(() => {
        const fg = reel.querySelector('.reel-media-fg');
        if (!fg) return;
        fg.dataset.prevRate = fg.playbackRate || 1;
        fg.playbackRate = 2;
        active = true;
        reel.dataset.suppressTapPause = '1';
        reel.classList.add('reel-2x-active');
      }, HOLD_MS);
    }, {passive:true});
    const endHold = () => {
      clearTimeout(holdTimer);
      if (active) {
        const fg = reel.querySelector('.reel-media-fg');
        if (fg) fg.playbackRate = parseFloat(fg.dataset.prevRate || '1');
        active = false;
        reel.classList.remove('reel-2x-active');
        setTimeout(() => { reel.dataset.suppressTapPause = '0'; }, 400); // dura más que los 300ms de espera del single-tap, para que sí lo detenga
      }
    };
    reel.addEventListener('touchend', endHold, {passive:true});
    reel.addEventListener('touchcancel', endHold, {passive:true});
    reel.addEventListener('touchmove', (e) => {   // v51: si el dedo se mueve (buscar / cambiar de pantalla / scroll) se cancela el 2x, también si ya estaba activo
      const t = e.touches[0]; if (!t || Math.hypot(t.clientX - sx, t.clientY - sy) < 12) return;
      clearTimeout(holdTimer);
      if (active) { const fg = reel.querySelector('.reel-media-fg'); if (fg) fg.playbackRate = parseFloat(fg.dataset.prevRate || '1'); active = false; reel.classList.remove('reel-2x-active'); }
    }, {passive:true});
  })();

  // Microinteracción premium: cualquier ícono de la columna derecha hace un pop
  // elástico al tocarlo (independiente de lo que haga cada botón específicamente)
  reel.querySelectorAll('.reel-action-item, .reel-action, .reel-floating-action').forEach(item => {
    item.addEventListener('click', () => popReelIcon(item));
  });

  const likeBtn = reel.querySelector('.reel-action.like-btn');
  if (likeBtn) {
    likeBtn.onclick = function(e) {
      e.stopPropagation();
      const wasLiked = likeBtn.classList.contains('active') || likeBtn.classList.contains('liked');
      toggleLike(likeBtn, '.like-count');
      if (!wasLiked) showLikeBurst(likeBtn);
    };
  }
  // v50: ya no hay botón «Seguir»; se sigue con un gesto (mantener pulsado el lado izquierdo). Ver 35-reels-gestos.js.

  // Nota: repost y compartir ya NO se conectan aquí — bindReelRepost/bindReelShare
  // se llaman al crear el reel (tienen el file/caption reales que necesitan).
  const saveBtn = reel.querySelector('.reel-save-btn');
  if (saveBtn) saveBtn.addEventListener('click', (e) => { e.stopPropagation(); saveBtn.classList.toggle('active'); });

  // Sincronía fondo/frente + scrubber, solo aplica a reels de video
  if (reel.dataset.mediaKind === 'video') {
    const fg = reel.querySelector('.reel-media-fg');
    const bg = reel.querySelector('.reel-media-bg');

    function syncBg(){
      if (Math.abs(fg.currentTime - bg.currentTime) > 0.15) bg.currentTime = fg.currentTime;
      if (fg.paused && !bg.paused) bg.pause();
      if (!fg.paused && bg.paused && reel.classList.contains('reel-playing')) bg.play().catch(()=>{});
    }
    fg.addEventListener('loadedmetadata', () => { bg.currentTime=0; });
    fg.addEventListener('timeupdate', () => { syncBg(); reelPaintBg(fg, bg); });
    fg.addEventListener('loadeddata', () => reelPaintBg(fg, bg));
    fg.addEventListener('seeked', () => reelPaintBg(fg, bg));
    fg.addEventListener('seeking', () => { bg.currentTime = fg.currentTime; });
    fg.addEventListener('play', () => { if (reel.classList.contains('reel-playing')) bg.play().catch(()=>{}); });
    fg.addEventListener('pause', () => bg.pause());
  }

  // Números solo cuando hay algo que contar (si no, los botones del dock quedan limpios)
  (function syncReelCounts() {
    const pairs = [['.reel-floating-action', '.like-count'], ['.comment-btn', '.comment-count'], ['.reel-repost-btn', '.repost-count']];
    const apply = () => pairs.forEach(([a, c]) => {
      const act = reel.querySelector(a), sp = reel.querySelector(c);
      if (act && sp) act.classList.toggle('reel-has', (parseInt(String(sp.textContent).replace(/[^\d]/g, ''), 10) || 0) > 0);
    });
    apply();
    pairs.forEach(([, c]) => { const sp = reel.querySelector(c); if (sp) new MutationObserver(apply).observe(sp, { childList: true, characterData: true, subtree: true }); });
  })();

  ensureReelPlaybackObserver().observe(reel);
}

document.querySelectorAll('.reel-item').forEach(initReelInteractions);

/* Eliminar un reel propio. Si está conectado, el servidor decide (RLS: solo tu reel); si falla, el reel se queda. */
reelsScroll.addEventListener('click', async (e) => {
  const btn = e.target.closest('.reel-delete-btn'); if (!btn) return;
  const el = btn.closest('.reel-item'); if (!el || btn.dataset.busy) return;
  const owner = el.querySelector('.user');
  if (!owner || owner.dataset.username !== myUsername) return;
  if (!confirm('¿Eliminar este reel? No se puede deshacer.')) return;
  btn.dataset.busy = '1';
  const id = el.dataset.reelId;
  try {
    if (window.SvBackend && window.SvBackend.enabled && /^[0-9a-f-]{36}$/i.test(String(id))) await window.SvBackend.deletePost(id);
    const v = el.querySelector('video'); if (v) { try { v.pause(); } catch (err) { /* ya parado */ } }
    el.remove();
    showAppToast('Reel eliminado');
  } catch (err) {
    delete btn.dataset.busy;
    showAppToast(window.SvNet ? window.SvNet.clean(escapeHtml(err.message)) : escapeHtml(err.message));
  }
});

/* CREACION Y PUBLICACION */
const createOverlay = document.getElementById('createOverlay');
const createSheet = document.getElementById('createSheet');
const fileInput = document.getElementById('fileInput');
const composer = document.getElementById('composer');
const compPreview = document.getElementById('composerPreview');
const compPublish = document.getElementById('composerPublish');
const compCaption = document.getElementById('composerCaption');
const compCaptionDiv = document.getElementById('composerCaptionDiv');

// Sincroniza el contenido del div editable con el textarea oculto,
// así todo el código que usa compCaption.value sigue funcionando sin cambios.
function syncCaptionToTextarea() {
  compCaption.value = compCaptionDiv.innerText.trim();
}
compCaptionDiv.addEventListener('input', () => {
  syncCaptionToTextarea();
  updatePublishButtonState();
});

// Al limpiar el composer, limpia también el div contenteditable
function clearCaptionDiv() {
  compCaptionDiv.innerHTML = '';
  compCaption.value = '';
}

let compType = 'post', compFiles = [], compPublished = false, compClip = null;   // compClip: fragmento de música elegido (v85, ver 51-musica-puente.js)
const COMP_VIS = { public: 'Público', followers: 'Seguidores', private: 'Solo yo' };
let compVis = 'public';
function setCompVis(v) {
  compVis = COMP_VIS[v] ? v : 'public';
  const t = document.getElementById('composerVisText'); if (t) t.textContent = COMP_VIS[compVis];
  document.querySelectorAll('#composerVisMenu .composer-vis-opt').forEach((o) => o.classList.toggle('on', o.dataset.vis === compVis));
}

function openCreateSheet() { const alreadyOpen = createSheet.classList.contains('open'); createOverlay.classList.add('open'); createSheet.classList.add('open'); if (!alreadyOpen) pushNavView(closeCreateSheet); }
function closeCreateSheet() { createOverlay.classList.remove('open'); createSheet.classList.remove('open'); }
createOverlay.addEventListener('click', closeTopNavView);
document.getElementById('createCancel').onclick = closeTopNavView;

document.querySelectorAll('.create-option').forEach(opt => {
  opt.onclick = () => {
    closeTopNavView();
    setTimeout(() => openComposer(opt.dataset.type), 0);
  }
});

function openComposer(type) {
  // Si había archivos sin publicar de una sesión anterior del composer, libera su memoria
  const composerAlreadyOpen = composer.classList.contains('open');
  if (!compPublished) revokeCompFiles();
  compType = type; compFiles = []; compPublished = false; compClip = null; if (window.svComposerMusic) svComposerMusic.sync();
  setCompVis('public');
  const visRow = document.getElementById('composerVisRow'); if (visRow) visRow.style.display = type === 'post' ? '' : 'none';   // solo los pulsos eligen privacidad (reels e historias son públicos)
  clearCaptionDiv();
  setCompPlace('');
  window.svReplyTo = null;
  composer.className = 'composer open ' + (type==='story'?'composer-story':type==='post'?'composer-post':'');
  document.getElementById('composerTitle').textContent = type==='story'?'Nueva Historia':type==='reel'?'Nuevo Reel':'Nuevo Pulso';
  fileInput.multiple = (type === 'post');
  // La barra de formato solo es útil en publicaciones y reels, no en stories
  const fmtBar = document.getElementById('composerFormatBar');
  if (fmtBar) fmtBar.style.display = type === 'story' ? 'none' : 'flex';
  renderComposer();
  if (window.svReelTools) svReelTools.onOpen(type);   // v82: grabar jugando y borradores
  if (!composerAlreadyOpen) pushNavView(closeComposer);
}

// Libera la memoria de los blobs seleccionados que NUNCA llegaron a publicarse.
// Los que sí se publican quedan en uso real dentro del feed/perfil y no deben revocarse.
function revokeCompFiles() {
  compFiles.forEach(f => { try { if (f.file && f.file.__svUp) f.file.__svUp.cancel(); } catch(e) {} try { if (f.file && f.file.__svSeg) { f.file.__svSeg.cancel(); if (window.SvBackend && SvBackend.segForget) SvBackend.segForget(f.url); } } catch(e) {} try { URL.revokeObjectURL(f.url); } catch(e) {} });
}

function closeComposer() {
  if (window.svReelTools && composer.classList.contains('open')) { try { svReelTools.onClose(compFiles.slice(), compCaption.value.trim(), compPublished); } catch (e) { /* borradores: nunca impiden cerrar */ } }   // v82: un reel sin publicar se guarda solo como borrador
  if (!compPublished) revokeCompFiles();
  composer.classList.remove('open');
  clearCaptionDiv(); compFiles = [];
  // Si aún se está subiendo un archivo grande, el selector NO se limpia todavía (en Android el archivo podría volverse ilegible)
  if (window.SvUpload && SvUpload.busy()) SvUpload.onIdle(() => { if (!compFiles.length) fileInput.value = ''; }); else fileInput.value = '';
  silentlyCloseNavView(closeComposer);
}
document.getElementById('composerClose').onclick = closeTopNavView;

// Mascota del gatito en la zona de carga (mismo SVG que los estados vacíos del perfil)
const composerMascotSlot = document.getElementById('composerMascotSlot');
if (composerMascotSlot) composerMascotSlot.innerHTML = SvDuke.art('box', 150);

// --- Tema dinámico: extrae el color promedio del archivo elegido (siempre un
// blob: local, sin problemas de CORS) y tiñe la pantalla del composer, igual
// que en el mockup de referencia (fondo pastel + acento oscuro). ---
const composerColorCanvas = document.createElement('canvas');
let cpLastRgb = null; // último color promedio extraído, para poder recalcular sin releer el archivo
function composerApplyTheme(bg, accent, text) {
  composer.style.setProperty('--cp-bg', bg);
  composer.style.setProperty('--cp-accent', accent);
  composer.style.setProperty('--cp-text', text || '#ffffff');
}
// Calcula {bg, accent, text} según el color promedio (r,g,b) Y el tema global
function computeComposerColors(r, g, b) {
  const isSolid = appTheme.type === 'solid';
  const isDark = appTheme.mode === 'dark';
  if (isSolid) return isDark ? { bg: '#000000', accent: '#ffffff', text: '#000000' } : { bg: '#f4f1ea', accent: '#000000', text: '#ffffff' };
  const pastel = `rgb(${Math.round((r + 255*2)/3)}, ${Math.round((g + 255*2)/3)}, ${Math.round((b + 255*2)/3)})`;
  const dark = `rgb(${Math.round(r*0.4)}, ${Math.round(g*0.4)}, ${Math.round(b*0.4)})`;
  return isDark ? { bg: dark, accent: pastel, text: '#000000' } : { bg: pastel, accent: dark, text: '#ffffff' };
}
function composerResetTheme() { cpLastRgb = { r: 233, g: 219, b: 197 }; const c = computeComposerColors(233, 219, 197); composerApplyTheme(c.bg, c.accent, c.text); }
// Permite que Ajustes > Personalización refresque el composer abierto al vuelo
window.pfRefreshComposerChrome = function() {
  if (!cpLastRgb) { composerResetTheme(); return; }
  const c = computeComposerColors(cpLastRgb.r, cpLastRgb.g, cpLastRgb.b);
  composerApplyTheme(c.bg, c.accent, c.text);
};
function composerApplyThemeFromImage(imgEl) {
  try {
    const ctx = composerColorCanvas.getContext('2d');
    composerColorCanvas.width = 40; composerColorCanvas.height = 40;
    ctx.drawImage(imgEl, 0, 0, 40, 40);
    const data = ctx.getImageData(0, 0, 40, 40).data;
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < data.length; i += 16) { r += data[i]; g += data[i+1]; b += data[i+2]; n++; }
    r = Math.round(r / n); g = Math.round(g / n); b = Math.round(b / n);
    cpLastRgb = { r, g, b };
    const c = computeComposerColors(r, g, b);
    composerApplyTheme(c.bg, c.accent, c.text);
  } catch (err) {
    // Si el navegador no puede leer el canvas (raro con blobs locales), se conserva el tema por defecto
  }
}

document.getElementById('composerDropzone').onclick = () => fileInput.click();
fileInput.onchange = async (e) => {
  /* v51: normaliza el tipo. Algunos móviles dan tipo vacío o «video/quicktime» (.mov del iPhone): Storage solo admite video/mp4 y webm, y un tipo vacío se tomaba por IMAGEN */
  const picked = Array.from(e.target.files).map((f) => {
    const ext = ((f.name || '').split('.').pop() || '').toLowerCase(), t = String(f.type || '').toLowerCase();
    const want = (t === 'video/quicktime' || t === 'video/x-m4v' || (!t && /^(mp4|mov|m4v|3gp)$/.test(ext))) ? 'video/mp4' : (!t && ext === 'webm') ? 'video/webm' : (!t && /^(jpe?g)$/.test(ext)) ? 'image/jpeg' : (!t && /^(png|webp|heic|heif)$/.test(ext)) ? 'image/' + (ext === 'png' ? 'png' : ext === 'webp' ? 'webp' : 'heic') : '';
    return want && want !== f.type ? new File([f], f.name || 'archivo.' + ext, { type: want, lastModified: f.lastModified }) : f;
  });
  if (!picked.length) return;
  const BIG = window.SvUpload ? window.SvUpload.BIG : Infinity;   // los archivos grandes NO se copian a memoria: se suben por trozos
  let pinned;
  try { pinned = await Promise.all(picked.map((f) => (f.size > BIG ? f : window.svPin(f)))); }   // copia a memoria: ver lite.js
  catch (err) { showAppToast('No se pudo leer el archivo. Elígelo de nuevo desde la galería'); return; }
  if (!compPublished) revokeCompFiles(); // libera los archivos previos descartados (y cancela sus subidas anticipadas)
  compFiles = pinned.map(f => ({ url: URL.createObjectURL(f), kind: f.type.startsWith('video')?'video':'image', file: f }));
  // Subida anticipada: un vídeo grande empieza a subirse YA (mientras escribes el texto), leyendo del selector antes de que se limpie
  if (compType !== 'reel' && window.SvBackend && SvBackend.enabled && SvBackend.bigReady && SvBackend.bigReady()) {   // v52: los reels de vídeo pasan por preSegment (optimiza y sube)
    pinned.forEach((f) => { if (f.size > BIG && f.size <= 50 * 1048576 && /^(video|audio)\//.test(f.type)) { try { window.SvUpload.pre(f, compType === 'story' ? 'stories' : 'post-media'); } catch (err) { /* se intentará al publicar */ } } });
  }
  // v51: un REEL de vídeo de más de 50 MB se parte y se sube YA (mientras escribes el texto): así se lee antes de que el selector pierda el permiso y al publicar casi está listo
  if (compType === 'reel' && window.SvBackend && SvBackend.enabled && SvBackend.preSegment) {
    pinned.forEach((f) => {
      let h = null, lastKey = '', t0 = Date.now(); const MBs = (n) => (n / 1048576).toFixed(0);
      const onP = (fase, p, x) => {
        const pc = Math.floor(p * 20) * 5, key = fase + pc; if (key === lastKey) return; lastKey = key;
        if (fase === 'opt') { const el = (Date.now() - t0) / 1000, eta = p > 0.08 ? Math.max(1, Math.round((el / p) * (1 - p) / 60)) : 0; showAppToast('Optimizando tu vídeo… ' + pc + ' %' + (eta ? ' (≈ ' + eta + ' min)' : '')); }
        else showAppToast('Subiendo tu reel… ' + pc + ' %' + (x && x.tot > 1 ? ' (' + x.tot + ' partes)' : ''));
      };
      try { h = SvBackend.preSegment(f, 'reel', onP); } catch (err) { h = null; }
      if (h) {
        const cf = compFiles.find((c) => c.file === f); if (cf) SvBackend.segRegister(cf.url, h);
        h.promise.then(() => { const o = h.opt; showAppToast(o && o.optimized ? 'Reel optimizado: ' + MBs(o.before) + ' MB → ' + MBs(o.after) + ' MB. Listo para publicar ✓' : 'Reel listo para publicar ✓'); },
          (err) => { if (/cancelad/i.test(String(err && err.message))) return; showAppToast('No se pudo preparar el reel: ' + String(err && err.message || err).replace(/[&<>"']/g, '')); if (window.SvUploadReport) SvUploadReport.show({ what: 'preparar un reel', message: String(err && err.message || err), file: f, stack: err && err.stack }); });
      }
    });
  }
  renderComposer();
};

document.getElementById('composerRemove').onclick = (e) => { e.stopPropagation(); if (!compPublished) revokeCompFiles(); compFiles=[]; renderComposer(); }

// --- Ubicación del pulso (la hoja para elegirla está en 68-crear-pulso.js; se guarda en posts.location) ---
let compPlace = '';
function setCompPlace(v) {
  compPlace = String(v || '').replace(/[·\u0000-\u001f]+/g, ' ').trim().slice(0, 80);
  const t = document.getElementById('composerLocationText'); if (t) t.textContent = compPlace || 'Añadir';
}

// --- Selector de privacidad del pulso (se guarda en posts.visibility; la base de datos lo hace cumplir con RLS) ---
(function () {
  const btn = document.getElementById('composerVisBtn'), menu = document.getElementById('composerVisMenu');
  if (!btn || !menu) return;
  const close = () => { menu.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); };
  btn.addEventListener('click', (e) => { e.stopPropagation(); const on = menu.classList.toggle('open'); btn.setAttribute('aria-expanded', on ? 'true' : 'false'); });
  menu.querySelectorAll('.composer-vis-opt').forEach((o) => o.addEventListener('click', (e) => { e.stopPropagation(); setCompVis(o.dataset.vis); close(); }));
  document.addEventListener('click', close);
  setCompVis('public');
})();

compCaption.addEventListener('input', updatePublishButtonState);

function updatePublishButtonState() {
  const hasFiles = compFiles.length > 0;
  const hasText = compCaption.value.trim().length > 0;
  if (compType === 'post') {
    // Una publicación puede ser solo texto (hilo), solo media, o ambos
    compPublish.disabled = !(hasFiles || hasText);
  } else {
    // Historia y reel siempre requieren un archivo
    compPublish.disabled = !hasFiles;
  }
}

function renderComposer() {
  const drop = document.getElementById('composerDropzone');
  if(compFiles.length > 0) {
    drop.style.display = 'none'; compPreview.classList.add('show');
    let media = compFiles[0].kind==='video' ? `<video src="${compFiles[0].url}" controls></video>` : `<img src="${compFiles[0].url}">`;
    compPreview.innerHTML = media + `<div class="composer-remove" data-act="composerClear"><svg viewBox="0 0 24 24"><line x1="6" y1="6" x2="18" y2="18"/><line x1="6" y1="18" x2="18" y2="6"/></svg></div>`;
    if (compFiles[0].kind === 'video') {
      const isDark = appTheme.mode === 'dark';
      composerApplyTheme(isDark ? '#4a463f' : '#dcd8ce', isDark ? '#dcd8ce' : '#4a463f', isDark ? '#000000' : '#ffffff'); // acento neutro cálido para video
    } else {
      const img = compPreview.querySelector('img');
      if (img.complete) composerApplyThemeFromImage(img);
      else img.onload = () => composerApplyThemeFromImage(img);
    }
  } else {
    drop.style.display = 'flex'; compPreview.classList.remove('show');
    composerResetTheme();
  }
  updatePublishButtonState();
}

compPublish.onclick = () => {
  if (compPublish.dataset.busy === "true") return; // evita doble publicación por doble-tap
  compPublish.dataset.busy = "true";
  setTimeout(() => { compPublish.dataset.busy = "false"; }, 600);

  // Leer el HTML formateado del div contenteditable para preservar subrayado/negrita/cursiva
  const captionHTML = compCaptionDiv.innerHTML.trim();
  // Texto plano + posiciones marcadas (lo que se guarda en el servidor)
  const rich = SvRich.read(compCaptionDiv), caption = rich.text;
  const style = window.svCompose ? svCompose.style(rich.m) : null, replyTo = compType === 'post' ? window.svReplyTo : null;

  // Nada que publicar: se sale sin cerrar el composer (el botón ya viene deshabilitado en este caso)
  if (compType === 'post' && compFiles.length === 0 && !caption) { return; }
  if (compType !== 'post' && compFiles.length === 0) { return; }

  // try/finally: pase lo que pase al construir/insertar el contenido, el composer
  // siempre se cierra al terminar — así nunca se queda pegado en pantalla.
  try {
    if(compType === 'post') {
       const hasFiles = compFiles.length > 0;

       const newPostId = `post-${++contentIdSeq}-${Date.now()}`;
       let mediaHtml = '';

       if (hasFiles) {
         const urls = compFiles.map(f => f.url);
         let gridHtml = `<div class="post-grid count-${urls.length>3?'more':urls.length}" data-files='${JSON.stringify(urls)}'>`;
         urls.forEach((url, i) => {
            const kind = compFiles[i].kind;
            const tag = kind === 'video' ? `<video src="${url}" muted playsinline loop preload="metadata"></video>` : `<img src="${url}">`;
            if(i<3 || (urls.length===4 && i<4)) {
                gridHtml += `<div class="grid-item">${tag}</div>`;
            } else if(i===3 && urls.length>4) {
                gridHtml += `<div class="grid-item">${tag}<div class="more-overlay">+${urls.length-3}</div></div>`;
            }
         });
         gridHtml += `</div>`;
         mediaHtml = gridHtml;
       } else {
         // Hilo de solo texto: sin grid de imágenes, el texto se muestra destacado
         mediaHtml = `<div class="post-text-thread">${SvRich.html(caption, style)}</div>`;
       }

       const captionHtml = (hasFiles && caption) ? `<div class="post-caption"><b>${myUsername}</b> ${SvRich.html(caption, style)}</div>` : '';

       const postHtml = `
       <div class="post" data-post-id="${newPostId}"${SvRich.hue(style) !== null ? ` data-hue="${SvRich.hue(style)}"` : ''}${replyTo ? ` data-reply-name="${escapeHtml(replyTo.username)}"` : ''}>
          <div class="post-header">
            <div class="post-avatar" data-username="${myUsername}"><img src="${String((usersData[myUsername] && usersData[myUsername].avatar) || 'source/imgs/user-default.png').replace(/"/g, '&quot;')}" style="background:#555"></div>
            <div class="post-userinfo"><div class="post-username" data-username="${myUsername}">${myUsername}</div><div class="post-meta">${compPlace ? escapeHtml(compPlace) + ' · ' : ''}Justo ahora${compVis !== 'public' ? ' · ' + COMP_VIS[compVis] : ''}</div></div>
            <div class="post-options" data-post-options="${newPostId}"><svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg></div>
          </div>
          ${mediaHtml}
          ${buildPostActionsHTML(newPostId)}
          ${captionHtml}
          <div class="post-time">Justo ahora</div>
       </div>`;
       insertPostAtTop(feedContainer, postHtml);
       initGridsAndPosts();
       if (compClip) { const nel = feedContainer.querySelector('.post[data-post-id="' + newPostId + '"]'); if (nel) nel.dataset.clip = JSON.stringify(compClip); }   // v85
       bindCommentButtons(feedContainer);
       bindPostOptionsAndShare(feedContainer);
       updateFeedEmptyState();

       // Registra la publicación real en el muro del perfil del usuario
       const profileUser = usersData[myUsername];
       if (profileUser) {
         const postData = hasFiles
           ? { id: newPostId, type: compFiles.length > 1 ? 'carousel' : (compFiles[0].kind === 'video' ? 'video' : 'image'), media: compFiles.map(f => ({ url: f.url, kind: f.kind })), caption, time: 'Justo ahora', visibility: compVis }
           : { id: newPostId, type: 'text', media: [], caption, time: 'Justo ahora', visibility: compVis };
         if (compClip) postData.clip = compClip;   // v85
         if (style) postData.style = style;
         if (replyTo) { postData.replyTo = replyTo.id; postData.replyName = replyTo.username; }
         if (compPlace) { postData.location = compPlace; postData.time = compPlace + ' · ' + postData.time; }
         profileUser.posts.unshift(postData);
       }

    } else if(compType === 'story') {
       let me = storyUsers.find(u => u.username === myUsername);
       if(!me) {
           me = { username: myUsername, avatar: 'source/imgs/user-default.png', stories: [] };
           storyUsers.push(me);
       }
       me.stories.unshift({ image: compFiles[0].url, kind: compFiles[0].kind, time: 'Ahora', seen: false, clip: compClip || null });
       renderStoriesHeader();
    } else if(compType === 'reel') {
       const file = compFiles[0];
       const newReelId = `reel-${++contentIdSeq}-${Date.now()}`;
       const reelHtml = buildReelItemHTML({
          reelId: newReelId,
          mediaKind: file.kind,
          mediaUrl: file.url,
          username: myUsername,
          avatarUrl: (usersData[myUsername] && usersData[myUsername].avatar) || 'source/imgs/user-default.png',
          caption,
          likeCount: 0,
          commentCount: 0
       });
       reelsScroll.insertAdjacentHTML('afterbegin', reelHtml);
       const newReelEl = reelsScroll.querySelector(`[data-reel-id="${newReelId}"]`);
       initReelInteractions(newReelEl);
       if (compClip) newReelEl.dataset.clip = JSON.stringify(compClip);   // v85
       bindCommentButtons(newReelEl);
       bindReelShare(newReelEl);
       bindReelRepost(newReelEl, file, caption);
       if (window.svReelTools) svReelTools.decorateNew(newReelEl, file);   // v82: etiqueta de juego (creador y propietario)
       reelsScroll.scrollTo({ top: 0, behavior: 'instant' });
    }
  } finally {
    compPublished = true;
    closeComposer();
  }
};

