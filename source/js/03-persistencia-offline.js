/* =====================================================
   CACHÉ PERSISTENTE (IndexedDB)
   Cada cambio en una conversación se refleja también en IndexedDB. Al cargar la
   página, se intenta hidratar 'conversations' desde esa caché ANTES de que el
   usuario llegue a abrir el mensajero, así el modal pinta con datos ya listos en
   vez de arrancar vacío. IndexedDB es asíncrono por naturaleza (no existe una
   lectura de "0ms" real), pero en la práctica una lectura local tarda unos pocos
   milisegundos — imperceptible frente a esperar una respuesta de red.
   Si el navegador no soporta IndexedDB (o falla por cualquier razón), todo sigue
   funcionando igual solo que sin persistencia entre sesiones.
   ===================================================== */
const CHAT_DB_NAME='socialinv-chat-cache', CHAT_DB_STORE='conversations';
let chatDbPromise=null;
function openChatDb(){
  if(chatDbPromise)return chatDbPromise;
  chatDbPromise=new Promise(resolve=>{
    if(!window.indexedDB){resolve(null);return;}
    let req;
    try{req=indexedDB.open(CHAT_DB_NAME,1);}catch(e){resolve(null);return;}
    req.onupgradeneeded=()=>{try{req.result.createObjectStore(CHAT_DB_STORE);}catch(e){}};
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>resolve(null);
  });
  return chatDbPromise;
}
async function persistConversation(username){
  if(!username)return;
  if((window.SvBackend&&SvBackend.enabled))return; // modo conectado: la fuente de verdad es el servidor
  try{
    const db=await openChatDb();if(!db)return;
    db.transaction(CHAT_DB_STORE,'readwrite').objectStore(CHAT_DB_STORE).put(conversations[username]||[],username);
  }catch(e){ /* la caché es una optimización, no algo de lo que dependa la UI */ }
}
async function hydrateConversationsFromCache(){
  if((window.SvBackend&&SvBackend.enabled))return;
  try{
    const db=await openChatDb();if(!db)return;
    const tx=db.transaction(CHAT_DB_STORE,'readonly');
    const store=tx.objectStore(CHAT_DB_STORE);
    const keysReq=store.getAllKeys(), valsReq=store.getAll();
    await new Promise(res=>{tx.oncomplete=res;tx.onerror=res;});
    const keys=keysReq.result||[], vals=valsReq.result||[];
    keys.forEach((username,i)=>{ if(vals[i] && vals[i].length) conversations[username]=vals[i]; });
    // Si el chat ya estaba abierto cuando la hidratación terminó, refresca la vista
    if(activeChatUsername && keys.includes(activeChatUsername)){renderChatMessages();}
    renderChatList();
  }catch(e){}
}
hydrateConversationsFromCache();

/* =====================================================
   COLA OFFLINE (Sync Queue) — Service Worker + Background Sync
   Si se envía un mensaje sin conexión, queda en IndexedDB con status:'pending' y se
   registra un Background Sync: el navegador (hoy solo Chrome/Edge lo soportan) se
   encarga de reintentarlo en cuanto detecta que la conexión volvió, incluso si la
   pestaña ya se cerró — para eso sirve Background Sync frente a un simple listener.
   Como red de seguridad universal (para cuando el navegador no soporta Background
   Sync, o cuando la pestaña sigue abierta y ya no hace falta esperar al Service
   Worker), la propia página también reintenta apenas detecta el evento 'online'.
   ===================================================== */
if('serviceWorker' in navigator){
  /* Al publicarse una versión nueva, la página se recarga UNA vez para no seguir ejecutando código viejo de la caché */
  const hadController = !!navigator.serviceWorker.controller; let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloaded) { reloaded = true; location.reload(); } });
  navigator.serviceWorker.register('./sw.js').catch(()=>{
    // Si falla el registro (p.ej. servido desde file:// sin HTTPS), la cola offline
    // sigue funcionando igual gracias al fallback de 'online' de más abajo.
  });
  navigator.serviceWorker.addEventListener('message',(event)=>{
    if(event.data && event.data.type==='retry-pending'){ retryPendingMessagesNow(); }
    if(event.data && event.data.type==='pending-messages-synced'){
      hydrateConversationsFromCache().then(()=>{ if(activeChatUsername) renderChatMessages(); renderChatList(); });
    }
  });
}
function queueForBackgroundSync(){
  if(!('serviceWorker' in navigator))return;
  navigator.serviceWorker.ready.then(reg=>{
    if('sync' in reg) reg.sync.register('sync-pending-messages').catch(()=>{});
  }).catch(()=>{});
}
// Fallback universal: reintenta directamente sobre 'conversations' (que ya está en
// memoria, sin esperar ninguna vuelta por el Service Worker) apenas vuelve la señal.
function retryPendingMessagesNow(){
  let anyChanged=false;
  for(const username in conversations){
    const thread=conversations[username];
    thread.forEach((m,idx)=>{
      if(m && m.status==='pending'){
        m.status='sent'; anyChanged=true;
        advanceMsgStatus(thread,idx); // retoma la progresión normal sent→delivered→read
      }
    });
    if(anyChanged) persistConversation(username);
  }
  if(anyChanged){ if(activeChatUsername) renderChatMessages(); renderChatList(); }
}
window.addEventListener('online',()=>{
  retryPendingMessagesNow();
  queueForBackgroundSync();
  if(chatWindow.classList.contains('open')) chatWindowStatus.textContent='En línea';
});
window.addEventListener('offline',()=>{
  if(chatWindow.classList.contains('open')) chatWindowStatus.textContent='Sin conexión';
});

// Estado vacío de las pestañas del perfil (info / publicaciones / compartidos): Duke (lib/duke.js).
// 17-neutral.js lo redefine con poses y frases por pestaña; esta versión mínima solo cubre el arranque.
function pfEmptyStateHTML(title) {
  return `<div class="pf-empty-msg">${SvDuke.empty({ pose: 'loaf', title: String(title || '') })}</div>`;
}

// Detección de red social a partir del enlace: cada entrada define el dominio
// (o dominios) que la identifican, su nombre para mostrar y su ícono. Si el
// enlace no coincide con ninguna, se usa el ícono "default" (globo/página web)
// y como texto se toma el nombre del dominio (ej. "lameramera.com" -> "lameramera").
const SOCIAL_PLATFORMS = [
  { match: ['instagram.com'], label: 'Instagram', svg: '<rect x="2" y="2" width="20" height="20" rx="6"></rect><circle cx="12" cy="12" r="4.2"></circle><circle cx="17.4" cy="6.6" r="1.1" fill="currentColor" stroke="none"></circle>' },
  { match: ['facebook.com', 'fb.com'], label: 'Facebook', svg: '<path d="M15 3h-2a5 5 0 0 0-5 5v2H6v4h2v7h4v-7h3l1-4h-4V8a1 1 0 0 1 1-1h3z"></path>' },
  { match: ['twitter.com', 'x.com'], label: 'X', svg: '<line x1="4" y1="4" x2="20" y2="20"></line><line x1="20" y1="4" x2="4" y2="20"></line>' },
  { match: ['tiktok.com'], label: 'TikTok', svg: '<path d="M14 3v10.5a3.5 3.5 0 1 1-3-3.46"></path><path d="M14 3c.4 2.3 2 4 4.5 4.3"></path>' },
  { match: ['youtube.com', 'youtu.be'], label: 'YouTube', svg: '<rect x="2" y="5" width="20" height="14" rx="4"></rect><polygon points="10 9 16 12 10 15" fill="currentColor" stroke="none"></polygon>' },
  { match: ['whatsapp.com', 'wa.me'], label: 'WhatsApp', svg: '<path d="M4 20l1.4-4A8 8 0 1 1 9 19.5z"></path><path d="M8.5 9.5c0 3 2.5 5.5 5.5 5.5" ></path>' },
  { match: ['t.me', 'telegram.org', 'telegram.me'], label: 'Telegram', svg: '<path d="M22 3 2 11l6 2 2 6 3-4 5 4z"></path><path d="M8 13l10-8"></path>' },
  { match: ['linkedin.com'], label: 'LinkedIn', svg: '<rect x="2" y="2" width="20" height="20" rx="3"></rect><line x1="7" y1="10" x2="7" y2="17"></line><circle cx="7" cy="6.5" r="1" fill="currentColor" stroke="none"></circle><path d="M11 17v-4a2.5 2.5 0 0 1 5 0v4"></path><line x1="11" y1="10" x2="11" y2="17"></line>' },
  { match: ['github.com'], label: 'GitHub', svg: '<path d="M12 2a10 10 0 0 0-3.2 19.5c.5.1.7-.2.7-.5v-1.7c-2.8.6-3.4-1.3-3.4-1.3-.5-1.1-1.1-1.5-1.1-1.5-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.3 1.1 2.9.8.1-.7.4-1.1.6-1.4-2.2-.2-4.6-1.1-4.6-5A3.9 3.9 0 0 1 6.5 9c-.1-.2-.5-1.3.1-2.7 0 0 .8-.3 2.7 1a9.4 9.4 0 0 1 5 0c1.9-1.3 2.7-1 2.7-1 .6 1.4.2 2.5.1 2.7a3.9 3.9 0 0 1 1 2.7c0 3.9-2.4 4.7-4.6 5 .3.3.6.9.6 1.9v2.8c0 .3.2.6.7.5A10 10 0 0 0 12 2z"></path>' },
  { match: ['pinterest.com'], label: 'Pinterest', svg: '<circle cx="12" cy="12" r="10"></circle><path d="M9 17c1-3 1.5-5 1.5-5m3-3.4a2.6 2.6 0 1 1 4.5 1.9c-.3 1.7-1 3.5-2.9 3.5a2 2 0 0 1-2-2.4c.3-1.3 1-2.6 1-3.5a1 1 0 0 0-1.9-.3c-.2.5-.2 1-.1 1.4"></path>' },
  { match: ['spotify.com'], label: 'Spotify', svg: '<circle cx="12" cy="12" r="10"></circle><path d="M6.5 9.5c3.5-1 8-.5 10.5 1"></path><path d="M7 13c3-1 6.5-.6 8.7.8"></path><path d="M7.5 16.2c2.4-.7 5-.4 7 .8"></path>' },
  { match: ['twitch.tv'], label: 'Twitch', svg: '<path d="M4 3h16v10l-4 4h-4l-2 2H8v-2H4z"></path><line x1="14" y1="7" x2="14" y2="11"></line><line x1="10" y1="7" x2="10" y2="11"></line>' },
  { match: ['discord.com', 'discord.gg'], label: 'Discord', svg: '<path d="M7 6c3.3-1 6.7-1 10 0l1.5 9c-2 1.5-4 2-6.5 2s-4.5-.5-6.5-2z"></path><circle cx="9.5" cy="12" r="1" fill="currentColor" stroke="none"></circle><circle cx="14.5" cy="12" r="1" fill="currentColor" stroke="none"></circle>' },
  { match: ['snapchat.com'], label: 'Snapchat', svg: '<path d="M12 3c2.5 0 4 2 4 4.5 0 1 0 2 .3 2.7.6.2 1.5.3 1.7.9.1.5-.4.9-1 1.2.2.6.9 1 1.5 1.2-.1.6-.9.8-1.5 1 0 .6.2 1-.3 1.3-.6.3-1.5.1-2.1.5-.6.4-1.2 1.2-2.6 1.2s-2-.8-2.6-1.2c-.6-.4-1.5-.2-2.1-.5-.5-.3-.3-.7-.3-1.3-.6-.2-1.4-.4-1.5-1 .6-.2 1.3-.6 1.5-1.2-.6-.3-1.1-.7-1-1.2.2-.6 1.1-.7 1.7-.9C8 9.5 8 8.5 8 7.5 8 5 9.5 3 12 3z"></path>' },
  { match: ['reddit.com'], label: 'Reddit', svg: '<circle cx="12" cy="14" r="6"></circle><circle cx="9" cy="14.5" r="1" fill="currentColor" stroke="none"></circle><circle cx="15" cy="14.5" r="1" fill="currentColor" stroke="none"></circle><path d="M9 17c1 .8 5 .8 6 0"></path><circle cx="18" cy="6" r="1.6"></circle><path d="M12 14 13 6l3.5.5"></path>' },
  { match: ['threads.net'], label: 'Threads', svg: '<path d="M8 4c6 0 9 3 9 8s-3 8-8 8c-3 0-4.5-1.5-4.5-3.4C4.5 14 7 13 10 13.3c2 .2 3 1.2 3 2.4 0 1.4-1.3 2.3-3 2.3-1 0-1.8-.4-1.8-1.2"></path>' }
];

const SOCIAL_DEFAULT_ICON = '<circle cx="12" cy="12" r="9"></circle><ellipse cx="12" cy="12" rx="4" ry="9"></ellipse><line x1="3" y1="12" x2="21" y2="12"></line><path d="M5 7.5h14M5 16.5h14"></path>';

// A partir de un enlace, devuelve { label, svg, url } detectando la red social
// por el dominio; si no la reconoce, usa el ícono por defecto y el nombre del
// dominio como texto (ej. "lameramera.com" -> "lameramera").
function detectSocialLink(rawUrl) {
  let url = (rawUrl || '').trim();
  if (!url) return null;
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  let hostname;
  try { hostname = new URL(url).hostname.toLowerCase().replace(/^www\./, ''); }
  catch (e) { return null; }

  const platform = SOCIAL_PLATFORMS.find(p => p.match.some(d => hostname === d || hostname.endsWith('.' + d)));
  if (platform) return { label: platform.label, svg: platform.svg, url };

  const label = hostname.split('.')[0] || hostname;
  return { label, svg: SOCIAL_DEFAULT_ICON, url };
}

const PF_ICONS = {
  music: '<path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle>',
  star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>',
  smile: '<circle cx="12" cy="12" r="10"></circle><path d="M8 14s1.5 2 4 2 4-2 4-2"></path><line x1="9" y1="9" x2="9.01" y2="9"></line><line x1="15" y1="9" x2="15.01" y2="9"></line>',
  pin: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path><circle cx="12" cy="10" r="3"></circle>'
};

