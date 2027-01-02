// DATOS FAKE
let myUsername = 'yorss01';

/* ===================================================== */
/* NAVEGACIÓN CON HISTORIAL (botón/gesto atrás del SO)      */
/* Cada vista superpuesta que se abre se apila aquí; el     */
/* botón físico de atrás (o el gesto del sistema) cierra    */
/* la última vista abierta en lugar de salir de la app.     */
/* ===================================================== */
const navStack = [];
let suppressNextPopstate = false;

// Registra una vista en la pila: closeFn es la función que de verdad oculta esa vista.
function pushNavView(closeFn) {
  navStack.push(closeFn);
  history.pushState({ navDepth: navStack.length }, '');
}

// Úsalo en CUALQUIER botón de cerrar manual (X, overlay, swipe) en lugar de
// llamar a la función de cierre directamente. Mantiene el historial sincronizado
// tanto si el usuario cierra con un botón en pantalla como con el gesto del sistema.
// IMPORTANTE: el cierre real se ejecuta aquí mismo, de forma síncrona e inmediata.
// Antes se dependía de que el evento 'popstate' de history.back() llegara a tiempo,
// pero ese evento es asíncrono y su orden frente a otro código que corre justo
// después (p.ej. abrir el siguiente modal) no está garantizado — si llegaba tarde
// o se perdía la referencia, la vista se quedaba visible para siempre y ni
// "Cancelar" ni el swipe-to-dismiss (que también pasan por aquí) volvían a
// reaccionar. Cerrar de inmediato elimina esa carrera por completo.
function closeTopNavView() {
  if (navStack.length === 0) return;
  const closeFn = navStack.pop();
  suppressNextPopstate = true; // el cierre ya se hizo aquí; que el popstate real no lo repita
  closeFn();
  history.back();
}

// Colchón para que «atrás» no saque de la app: entrada raíz + entrada de guarda, creadas con un toque del usuario.
window.addEventListener('pointerdown', () => {
  if (history.state !== null || navStack.length) return;
  history.replaceState({ svRoot: true }, '');
  history.pushState({ svGuard: true }, '');
}, true);

window.addEventListener('popstate', () => {
  if (history.state && history.state.svRoot) history.pushState({ svGuard: true }, '');   // se rearma al llegar al fondo
  if (suppressNextPopstate) {
    suppressNextPopstate = false;
    return; // este retroceso ya fue procesado por closeTopNavView/silentlyCloseNavView
  }
  if (navStack.length > 0) {
    const closeFn = navStack.pop();
    closeFn();
  }
});

// Para cierres que ocurren SIN que el usuario pida "atrás" (p.ej. una historia que
// termina sola y avanza). Quita la vista de la pila Y consume su entrada real del
// historial, para que el botón físico de atrás nunca quede desincronizado.
function silentlyCloseNavView(closeFn) {
  const idx = navStack.indexOf(closeFn);
  if (idx === -1) return; // no estaba en la pila (ya se cerró por otra vía)
  navStack.splice(idx, 1);
  suppressNextPopstate = true;
  history.back();
}

/* =====================================================
   GESTO "SWIPE-TO-DISMISS"
   Arrastrar un modal hacia abajo desde su manija lo cierra, imitando el
   comportamiento nativo de iOS/Android. Genérico y reutilizable: no toca la
   lógica de apertura/cierre existente de cada modal — solo se apoya en
   closeTopNavView(), el mismo camino que ya usan "Cancelar" y el overlay,
   así que la pila de navegación nunca se desincroniza.
   ===================================================== */
function enableSwipeToDismiss(sheetEl, handleEl) {
  if (!sheetEl) return;
  let startY = 0, lastY = 0, dragging = false, startTime = 0, prevAnim = '';
  const DISMISS_PX = 90;        // arrastre mínimo para considerar "cerrar"
  const DISMISS_VELOCITY = 0.55; // px/ms — permite cerrar con un "flick" corto y rápido

  const begin = (y) => {
    dragging = true;
    startY = lastY = y;
    startTime = Date.now();
    // Algunas hojas abren con @keyframes (animation: sheetIn ... forwards), que en la
    // cascada CSS pisa un transform inline mientras siga "activa". La neutralizamos
    // durante el arrastre y la restauramos al soltar, así el gesto manda de verdad.
    prevAnim = sheetEl.style.animation;
    sheetEl.style.animation = 'none';
    sheetEl.style.transition = 'none';
    sheetEl.style.transform = 'translateY(0px)';
  };
  const move = (y) => {
    if (!dragging) return;
    lastY = y;
    const delta = Math.max(0, lastY - startY); // solo se arrastra hacia abajo
    sheetEl.style.transform = `translateY(${delta}px)`;
  };
  const finish = () => {
    if (!dragging) return;
    dragging = false;
    const delta = Math.max(0, lastY - startY);
    const velocity = delta / Math.max(1, Date.now() - startTime);
    sheetEl.style.transition = 'transform .26s cubic-bezier(.32,.72,0,1)';
    if (delta > DISMISS_PX || velocity > DISMISS_VELOCITY) {
      sheetEl.style.transform = 'translateY(100%)';
      setTimeout(() => {
        closeTopNavView();
        sheetEl.style.transition = ''; sheetEl.style.transform = ''; sheetEl.style.animation = prevAnim;
      }, 220);
    } else {
      // No llegó al umbral: rebota de vuelta a su posición abierta
      sheetEl.style.transform = 'translateY(0)';
      setTimeout(() => { sheetEl.style.transition = ''; sheetEl.style.transform = ''; sheetEl.style.animation = prevAnim; }, 260);
    }
  };

  // 1) Desde la manija / cabecera (puntero)
  if (handleEl) {
    handleEl.style.touchAction = 'none';
    handleEl.addEventListener('pointerdown', (e) => { begin(e.clientY); try { handleEl.setPointerCapture(e.pointerId); } catch (err) {} });
    handleEl.addEventListener('pointermove', (e) => move(e.clientY));
    handleEl.addEventListener('pointerup', finish);
    handleEl.addEventListener('pointercancel', finish);
  }

  // 2) v49 · Desde CUALQUIER punto de la hoja, como en Instagram: obligar a ir a buscar la manija con la otra mano era el problema.
  //    Reglas para no pelearse con el contenido: no se arma sobre campos de texto; si el dedo cae sobre una lista que YA está
  //    desplazada, manda la lista (se desplaza); si la lista está arriba del todo, tirar hacia abajo arrastra la hoja.
  const SKIP = 'input, textarea, select, [contenteditable="true"], [data-no-sheet-drag]';
  const scrolled = (el) => {
    for (let n = el; n && n !== sheetEl; n = n.parentElement) {
      if (n.scrollHeight > n.clientHeight + 1 && ['auto', 'scroll'].indexOf(getComputedStyle(n).overflowY) > -1 && n.scrollTop > 0) return true;
    }
    return false;
  };
  let t = null;
  sheetEl.addEventListener('touchstart', (e) => {
    t = null;
    if (e.touches.length !== 1 || dragging) return;
    if (handleEl && handleEl.contains(e.target)) return;
    if (e.target.closest(SKIP) || scrolled(e.target)) return;
    t = { x: e.touches[0].clientX, y: e.touches[0].clientY, on: false };
  }, { passive: true });
  sheetEl.addEventListener('touchmove', (e) => {
    if (!t) return;
    const y = e.touches[0].clientY, dy = y - t.y, dx = e.touches[0].clientX - t.x;
    if (!t.on) {
      if (dy > 8 && dy > Math.abs(dx) * 1.2) { t.on = true; begin(t.y); }
      else { if (dy < -8 || Math.abs(dx) > 14) t = null; return; }   // hacia arriba o de lado: es scroll o un gesto del contenido
    }
    if (e.cancelable) e.preventDefault();   // la lista no «rebota» ni arrastra lo de detrás mientras la hoja baja
    move(y);
  }, { passive: false });
  const end = () => { if (t && t.on) finish(); t = null; };
  sheetEl.addEventListener('touchend', end, { passive: true });
  sheetEl.addEventListener('touchcancel', end, { passive: true });
}

const storyUsers = [];

