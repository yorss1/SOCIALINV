/* ===================================================== */
/* BASE DE DATOS DE PERFILES (4 usuarios de prueba)        */
/* ===================================================== */
const usersData = {
  /* Tu perfil, vacío: se rellena al iniciar sesión (19-sync-perfil.js) o al editarlo. No hay cuentas, fotos ni
     vídeos de demostración: solo existe la imagen por defecto para quien aún no tiene foto. */
  yorss01: {
    username: 'yorss01',
    name: '',
    avatar: 'source/imgs/user-default.png',
    avatarFallback: null,
    cover: '',
    bio: '',
    stats: { posts: 0, followers: 0, following: 0 },
    privacy: { showOnline: true, showFollowers: true, showFollowing: true, isPrivate: false },
    info: [
      { icon: 'music', label: 'Gusto Musical', value: '' },
      { icon: 'star', label: 'Intereses', value: '' },
      { icon: 'smile', label: 'Hobbies', value: '' },
      { icon: 'pin', label: 'Ubicación', value: '' }
    ],
    links: [],
    posts: [],
    shared: []
  }
};

// Seguimiento simulado (en memoria): quién sigo yo
const followingState = new Set();
// Registra el ORDEN en que se siguió a cada cuenta (para poder mostrar
// "Seguidos" con los más recientes primero, algo que un Set no garantiza).
const followOrder = [];
let pfCurrentUsername = null;

/* ===================== Motor de Tema global ===================== */
// Dos ejes independientes que se combinan:
//  - type: 'interactive' (tonos según fotos/portadas) | 'solid' (blanco y negro fijo)
//  - mode: 'light' (fondo claro, acentos oscuros) | 'dark' (fondo oscuro, acentos claros)
// appTheme.mode === 'light' es el estado con el que ya arrancaba Home (fondo
// pastel/blanco, botones oscuros); 'dark' invierte fondo <-> acento.
let appTheme = { type: 'interactive', mode: 'light' };

function saveAppTheme() {
  try { localStorage.setItem('socialinv_appTheme', JSON.stringify(appTheme)); } catch (e) {}
}
function loadAppTheme() {
  try {
    const saved = JSON.parse(localStorage.getItem('socialinv_appTheme'));
    if (saved && saved.type && saved.mode) appTheme = saved;
  } catch (e) {}
}
loadAppTheme();

function setAppTheme(partial) {
  appTheme = { ...appTheme, ...partial };
  saveAppTheme();
  if (typeof window.pfRefreshHomeChrome === 'function') window.pfRefreshHomeChrome();
  if (typeof window.pfRefreshProfileChrome === 'function' && profilePanel.classList.contains('open')) window.pfRefreshProfileChrome();
  if (typeof window.pfRefreshComposerChrome === 'function' && composer.classList.contains('open')) window.pfRefreshComposerChrome();
}

// --- Datos de ejemplo para las secciones de Ajustes (Actividad, Guardados,
// Archivo). La app no tiene un backend real de likes/guardados por post, así
// que se simulan aquí como listas locales editables (quitar = splice real). ---
let likedPulsos = [];
let commentedPulsos = [];
let savedPulsos = [];
let archivedStories = [];
let archivedPulsos = [];

// Pool de personas de ejemplo para poblar listas de seguidores/seguidos de
// forma creíble (la app solo tiene 4 usuarios reales, pero los contadores del
// perfil muestran cifras mucho más grandes, ej. "1,2k").  Cada entrada trae
// una fecha para poder ordenar "más recientes primero".
const FOLLOW_POOL = [];   // sin personas de ejemplo: las listas salen del servidor

// Hash simple y determinista (mismo username -> mismo resultado siempre) para
// que cada perfil tenga SIEMPRE la misma lista simulada de gente, en vez de
// que cambie aleatoriamente cada vez que se abre.
function pfSeedHash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) { h = (h * 31 + str.charCodeAt(i)) >>> 0; }
  return h;
}

// Devuelve una sublista determinista de FOLLOW_POOL para "username", con
// fechas de ejemplo (más reciente = índice 0) y tamaño según el conteo real
// que ya se muestra en el perfil (stats.followers / stats.following).
function pfMockFollowList(username, count, seedSalt) {
  const seed = pfSeedHash(username + seedSalt);
  const n = Math.min(count, FOLLOW_POOL.length);
  const start = seed % FOLLOW_POOL.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const person = FOLLOW_POOL[(start + i) % FOLLOW_POOL.length];
    out.push({ ...person, at: Date.now() - (i + 1) * (3 + (seed % 5)) * 3600000 });
  }
  return out;
}

// Lista de "Seguidores" de un perfil, más recientes primero. Para cualquier
// perfil se simula con FOLLOW_POOL; si YO sigo a esa persona, me agrego al
// principio de su lista (ese dato sí es real).
function getFollowersList(username) {
  const user = usersData[username];
  if (!user) return [];
  const list = pfMockFollowList(username, Math.min(parseStatCount(user.stats.followers), 24), ':followers');
  if (username !== myUsername && followingState.has(username)) {
    const me = usersData[myUsername];
    list.unshift({ username: myUsername, name: me.name, avatar: me.avatar, at: Date.now() });
  }
  return list;
}

// Lista de "Seguidos": si es MI perfil, viene de followingState (dato real,
// ordenado por followOrder); para otros perfiles se simula igual que arriba.
function getFollowingList(username) {
  if (username === myUsername) {
    return [...followOrder].reverse().map((u, i) => {
      const person = usersData[u] || FOLLOW_POOL.find(p => p.username === u);
      if (!person) return null;
      return { username: person.username, name: person.name, avatar: person.avatar, at: Date.now() - i * 3600000 };
    }).filter(Boolean);
  }
  const user = usersData[username];
  if (!user) return [];
  return pfMockFollowList(username, Math.min(parseStatCount(user.stats.following), 24), ':following');
}

// Convierte contadores mostrados como texto ("1,2k", "128k") a un número real,
// para poder usarlos al calcular cuántas personas simular en las listas.
function parseStatCount(val) {
  if (typeof val === 'number') return val;
  if (typeof val !== 'string') return 0;
  const s = val.trim().toLowerCase().replace(',', '.');
  if (s.endsWith('k')) return Math.round(parseFloat(s) * 1000);
  if (s.endsWith('m')) return Math.round(parseFloat(s) * 1000000);
  return parseInt(s.replace(/\D/g, ''), 10) || 0;
}

function flRenderItem(person) {
  const isRealUser = !!usersData[person.username];
  return `
    <div class="fl-item" data-fl-username="${person.username}">
      <img class="fl-avatar" src="${person.avatar}" alt="">
      <div class="fl-info">
        <span class="fl-username">${escapeHtml(person.username)}</span>
        <span class="fl-name">${escapeHtml(person.name)}</span>
      </div>
      ${isRealUser && person.username !== myUsername ? `<button class="fl-follow-btn${followingState.has(person.username) || SocialInv.followState(person.username) === 'requested' ? ' following' : ''}" data-fl-follow="${person.username}">${{following:'Siguiendo',requested:'Solicitado',none:'Seguir'}[SocialInv.followState(person.username)]}</button>` : ''}
    </div>`;
}

// Abre la lista de "Seguidores" o "Seguidos" de cualquier perfil. En TU
// propio perfil, además se muestran sugerencias para seguir (el mismo
// listado de personas que usa "Encontrar personas").
function openFollowList(username, type) {
  const isMe = username === myUsername;
  document.getElementById('flTitle').textContent = type === 'followers' ? 'Seguidores' : 'Seguidos';
  const list = type === 'followers' ? getFollowersList(username) : getFollowingList(username);

  let html = list.length
    ? list.map(flRenderItem).join('')
    : SvDuke.empty({ pose: type === 'followers' ? 'loaf' : 'peek', compact: true, title: type === 'followers' ? 'Aún no hay seguidores' : 'Aún no sigue a nadie', sub: type === 'followers' ? 'Cuando alguien empiece a seguir esta cuenta aparecerá aquí' : 'Las cuentas que siga aparecerán aquí' });

  if (isMe) {
    const alreadyShown = new Set(list.map(p => p.username));
    const suggestions = Object.values(usersData).filter(u => u.username !== myUsername && !followingState.has(u.username) && !alreadyShown.has(u.username));
    if (suggestions.length) {
      html += `<div class="fl-section-title">Sugerencias para ti</div>` +
        suggestions.map(u => flRenderItem({ username: u.username, name: u.name, avatar: u.avatar })).join('');
    }
  }

  const flBody = document.getElementById('flBody');
  flBody.innerHTML = html;
  flBody.scrollTop = 0;

  flBody.querySelectorAll('.fl-item').forEach(item => {
    item.addEventListener('click', (e) => {
      if (e.target.closest('[data-fl-follow]')) return;
      const target = item.dataset.flUsername;
      closeFollowList();
      if (usersData[target]) openProfile(target);
    });
  });
  flBody.querySelectorAll('[data-fl-follow]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const target = btn.dataset.flFollow;
      const st = SocialInv.toggleFollow(target);
      btn.classList.toggle('following', st !== 'none');
      btn.textContent = st === 'following' ? 'Siguiendo' : st === 'requested' ? 'Solicitado' : 'Seguir';
      if (pfCurrentUsername) openProfile(pfCurrentUsername); // refresca el stat detrás
    });
  });

  const wasOpen = followListModal.classList.contains('open');
  followListOverlay.classList.add('open');
  followListModal.classList.add('open');
  if (!wasOpen) pushNavView(closeFollowList);
}

function closeFollowList() {
  followListOverlay.classList.remove('open');
  followListModal.classList.remove('open');
}

const followListOverlay = document.getElementById('followListOverlay');
const followListModal = document.getElementById('followListModal');
document.getElementById('flBackBtn').addEventListener('click', closeTopNavView);
document.getElementById('pfStatFollowersBtn').addEventListener('click', () => {
  if (!pfCurrentUsername) return;
  const u = usersData[pfCurrentUsername];
  if (pfCurrentUsername !== myUsername && u.privacy && !u.privacy.showFollowers) { showAppToast('Esta lista de seguidores es privada'); return; }
  openFollowList(pfCurrentUsername, 'followers');
});
document.getElementById('pfStatFollowingBtn').addEventListener('click', () => {
  if (!pfCurrentUsername) return;
  const u = usersData[pfCurrentUsername];
  if (pfCurrentUsername !== myUsername && u.privacy && !u.privacy.showFollowing) { showAppToast('Esta lista de seguidos es privada'); return; }
  openFollowList(pfCurrentUsername, 'following');
});
document.getElementById('pfStatPostsBtn').addEventListener('click', () => {
  document.querySelectorAll('.pf-tab-btn')[1].click();
});

/* ===================== Ajustes: navegación y lógica ===================== */
const settingsOverlay = document.getElementById('settingsOverlay');
const settingsModal = document.getElementById('settingsModal');
let settingsCurrentScreen = 'main';

function showSettingsScreen(id) {
  settingsCurrentScreen = id;
  document.querySelectorAll('.settings-screen').forEach(s => s.classList.toggle('active', s.id === 'settingsScreen-' + id));
  const titles = { main: 'Ajustes', activity: 'Actividad', saved: 'Guardados', privacy: 'Privacidad', archive: 'Archivo', personalization: 'Personalización', notifications: 'Notificaciones', recommendations: 'Recomendaciones' };
  document.getElementById('settingsTitle').textContent = titles[id] || 'Ajustes';
  document.getElementById('settingsBackBtn').dataset.mode = id === 'main' ? 'close' : 'back';
  document.querySelector('.settings-body').scrollTop = 0;
}

function openSettings() {
  showSettingsScreen('main');
  renderActivityGrid('liked');
  renderSavedGrid();
  renderArchiveGrid('stories');
  const p = usersData[myUsername].privacy;
  document.getElementById('privacyPrivate').checked = !!p.isPrivate;
  document.getElementById('privacyShowOnline').checked = p.showOnline;
  document.getElementById('privacyShowFollowers').checked = p.showFollowers;
  document.getElementById('privacyShowFollowing').checked = p.showFollowing;
  document.getElementById('privacyDm').value = p.dmPolicy || 'everyone';
  document.querySelectorAll('[data-theme-type]').forEach(b => b.classList.toggle('active', b.dataset.themeType === appTheme.type));
  document.querySelectorAll('[data-theme-mode]').forEach(b => b.classList.toggle('active', b.dataset.themeMode === appTheme.mode));

  const wasOpen = settingsModal.classList.contains('open');
  settingsOverlay.classList.add('open');
  settingsModal.classList.add('open');
  if (!wasOpen) pushNavView(closeSettings);
}
function closeSettings() {
  settingsOverlay.classList.remove('open');
  settingsModal.classList.remove('open');
}
document.getElementById('pfMenuBtn').addEventListener('click', openSettings);
document.getElementById('settingsBackBtn').addEventListener('click', () => {
  if (document.getElementById('settingsBackBtn').dataset.mode === 'back') showSettingsScreen('main');
  else closeTopNavView();
});
document.querySelectorAll('.settings-menu-item').forEach(item => {
  item.addEventListener('click', () => { if (item.dataset.settingsScreen) showSettingsScreen(item.dataset.settingsScreen); });   // v59: filas sin pantalla (p. ej. «Cuentas bloqueadas») no cambian de pantalla
});

// --- Actividad (me gusta / comentados) ---
function renderActivityGrid(tab) {
  const grid = document.getElementById('activityGrid');
  const list = tab === 'liked' ? likedPulsos : commentedPulsos;
  grid.innerHTML = list.length ? list.map((item, i) => `
    <div class="settings-media-item" style="background-image:url('${item.image}')" data-idx="${i}">
      <span class="settings-media-owner">@${escapeHtml(item.username)}</span>
      <div class="settings-media-remove" data-remove-activity="${i}" data-remove-tab="${tab}">
        <svg viewBox="0 0 24 24"><line x1="6" y1="6" x2="18" y2="18"/><line x1="6" y1="18" x2="18" y2="6"/></svg>
      </div>
    </div>`).join('') : SvDuke.empty({ pose: tab === 'liked' ? 'loaf' : 'curious', compact: true, title: tab === 'liked' ? 'Aún no te ha gustado nada' : 'Aún no has comentado', sub: tab === 'liked' ? 'Los pulsos que te gusten aparecerán aquí' : 'Los pulsos que comentes aparecerán aquí' });

  grid.querySelectorAll('[data-remove-activity]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const idx = parseInt(btn.dataset.removeActivity, 10);
      const t = btn.dataset.removeTab;
      if (t === 'liked') likedPulsos.splice(idx, 1); else commentedPulsos.splice(idx, 1);
      renderActivityGrid(t);
    });
  });
}
document.querySelectorAll('[data-activity-tab]').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-activity-tab]').forEach(b => b.classList.toggle('active', b === btn));
    renderActivityGrid(btn.dataset.activityTab);
  });
});

// --- Guardados ---
function renderSavedGrid() {
  const grid = document.getElementById('savedGrid');
  grid.innerHTML = savedPulsos.length ? savedPulsos.map((item, i) => `
    <div class="settings-media-item" style="background-image:url('${item.image}')">
      <span class="settings-media-owner">@${escapeHtml(item.username)}</span>
      <div class="settings-media-remove" data-remove-saved="${i}">
        <svg viewBox="0 0 24 24"><line x1="6" y1="6" x2="18" y2="18"/><line x1="6" y1="18" x2="18" y2="6"/></svg>
      </div>
    </div>`).join('') : SvDuke.empty({ pose: 'box', compact: true, title: 'Aún no has guardado nada', sub: 'Guarda pulsos para volver a verlos cuando quieras' });

  grid.querySelectorAll('[data-remove-saved]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      savedPulsos.splice(parseInt(btn.dataset.removeSaved, 10), 1);
      renderSavedGrid();
    });
  });
}

// --- Archivo ---
function renderArchiveGrid(tab) {
  const grid = document.getElementById('archiveGrid');
  const list = tab === 'stories' ? archivedStories : archivedPulsos;
  grid.innerHTML = list.length ? list.map(item => `<div class="settings-media-item" style="background-image:url('${item.image}')"></div>`).join('')
    : SvDuke.empty({ pose: 'sleep', compact: true, title: tab === 'stories' ? 'Sin historias archivadas' : 'Sin pulsos archivados', sub: 'Lo que archives estará guardado aquí, solo para ti' });
}
document.querySelectorAll('[data-archive-tab]').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-archive-tab]').forEach(b => b.classList.toggle('active', b === btn));
    renderArchiveGrid(btn.dataset.archiveTab);
  });
});

// --- Privacidad: toggles reales, guardados en usersData[myUsername].privacy ---
document.getElementById('privacyShowOnline').addEventListener('change', (e) => { usersData[myUsername].privacy.showOnline = e.target.checked; });
document.getElementById('privacyShowFollowers').addEventListener('change', (e) => { usersData[myUsername].privacy.showFollowers = e.target.checked; });
document.getElementById('privacyShowFollowing').addEventListener('change', (e) => { usersData[myUsername].privacy.showFollowing = e.target.checked; });
document.getElementById('privacyDm').addEventListener('change', (e) => { usersData[myUsername].privacy.dmPolicy = e.target.value; });

// --- Personalización: Tipo de Tema (interactivo/sólido) × Modo (claro/oscuro) ---
document.querySelectorAll('[data-theme-type]').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-theme-type]').forEach(b => b.classList.toggle('active', b === btn));
    setAppTheme({ type: btn.dataset.themeType });
  });
});
document.querySelectorAll('[data-theme-mode]').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-theme-mode]').forEach(b => b.classList.toggle('active', b === btn));
    setAppTheme({ mode: btn.dataset.themeMode });
  });
});



// Conversaciones en memoria: username (del otro participante) -> [{from, text|shared, time}]
const conversations = {};
let messageIdSeq = 0;

