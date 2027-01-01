/* v1.20 · Notificaciones del teléfono y burbujas (solo en la APK): registra el teléfono, abre lo que se toca
   y añade «Notificaciones» a Ajustes con el mismo estilo que las demás pantallas. */
(function () {
  'use strict';
  const app = window.AndroidApp, B = window.SvBackend;
  if (!app || !app.noticeSettings || !B || !B.enabled) return;

  /* ---------- Registrar el teléfono ---------- */
  let sent = '';
  async function register() {
    const s = await B.session(); if (!s) return;
    const token = app.pushToken(), key = s.user.id + ':' + token;
    if (!token || key === sent) return;
    try {
      await B.savePushToken(token);
      if (app.deviceKey) await B.client.rpc('set_reply_key', { p_token: token, p_key: app.deviceKey() });
      sent = key;
    } catch (e) { /* sin red o falta migracion49: se reintenta al volver */ }
  }
  window.svPushReady = register;
  const begin = async () => { if (await B.session()) { app.startNotifications(); register(); } };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { register(); paint(); } });

  /* ---------- Abrir lo que se tocó ---------- */
  async function openChat(username) {
    for (let i = 0; i < 20 && !usersData[username]; i++) await new Promise((r) => setTimeout(r, 300));
    if (!usersData[username]) { const p = await B.profile(username); if (!p || !window.svEnsureUser) return; window.svEnsureUser(p); }
    openChatWindow(username);
  }
  function fromHash() {
    const h = location.hash.slice(1), chat = /^chat-([A-Za-z0-9._-]{1,40})$/.exec(h);
    if (!chat && h !== 'avisos' && h !== 'mensajes') return;
    history.replaceState(history.state, '', location.pathname + location.search);
    if (chat) openChat(chat[1]).catch(() => {});
    else if (h === 'mensajes') { if (typeof openMessenger === 'function') openMessenger(); }
    else { const bell = document.querySelector('.notif-btn'); if (bell) bell.click(); }
  }
  window.addEventListener('hashchange', fromHash);

  /* ---------- Ajustes → Notificaciones ---------- */
  const ROWS = [['mensajes', 'Mensajes', 'Chats, grupos y comunidades'], ['megusta', 'Me gusta', 'En tus pulsos, historias y notas'],
    ['comentarios', 'Comentarios y menciones', 'Cuando te responden o te mencionan'], ['seguidores', 'Seguidores', 'Nuevos seguidores y solicitudes'],
    ['llamadas', 'Llamadas', 'Cuando alguien te llama'], ['burbujas', 'Burbujas de chat', 'Los mensajes flotan sobre otras apps']];
  function paint() {
    const state = app.noticeSettings();
    ROWS.forEach(([key], i) => { const c = document.getElementById('notice-' + key); if (c) c.checked = state[i] === '1'; });
  }
  function settings() {
    const last = document.querySelector('.settings-menu-item[data-settings-screen="personalization"]');
    const screen = document.getElementById('settingsScreen-personalization');
    if (!last || !screen || !app.noticeSettings() || document.getElementById('settingsNotices')) return;
    const item = document.createElement('div');
    item.className = 'settings-menu-item'; item.id = 'settingsNotices'; item.setAttribute('role', 'button'); item.tabIndex = 0;
    item.innerHTML = '<div class="smi-icon"><svg viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.7 21a2 2 0 0 1-3.4 0"></path></svg></div>' +
      '<div class="smi-text"><span>Notificaciones</span><small>Qué te avisa y burbujas de chat</small></div><svg class="smi-chev" viewBox="0 0 24 24"><path d="M9 18l6-6-6-6"></path></svg>';
    const icon = last.firstElementChild; if (icon) item.firstElementChild.className = icon.className;
    const page = document.createElement('div');
    page.className = 'settings-screen'; page.id = 'settingsScreen-notifications';
    page.innerHTML = ROWS.map(([key, title, sub]) => '<div class="settings-toggle-row"><div class="smi-text"><span>' + title + '</span><small>' + sub +
      '</small></div><label class="settings-switch"><input type="checkbox" id="notice-' + key + '"><span class="settings-switch-track"></span></label></div>').join('');
    last.after(item); screen.parentNode.appendChild(page);
    const open = () => { paint(); showSettingsScreen('notifications'); };
    item.addEventListener('click', open);
    item.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') open(); });
    page.addEventListener('change', (e) => { const key = e.target.id.replace('notice-', ''); app.setNotice(key, e.target.checked); setTimeout(paint, 400); });
  }

  const start = () => { settings(); begin(); if (location.hash) setTimeout(fromHash, 600); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  B.onAuth((event) => { if (event === 'SIGNED_IN') setTimeout(begin, 500); });
})();
