/* Girar cámara (v1.12.0): botón común para pantallas que usan la cámara */
window.svFlip = {
  button(host, current, use) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'sv-flip'; b.setAttribute('aria-label', 'Girar cámara');
    b.innerHTML = '<svg viewBox="0 0 24 24"><path d="M21 12a9 9 0 0 0-15.5-6.2L3 8M3 3v5h5M3 12a9 9 0 0 0 15.5 6.2L21 16M21 21v-5h-5"/></svg>';
    let facing = 'user', busy = false;
    b.onclick = async (e) => {
      e.stopPropagation(); if (busy) return; busy = true;
      const next = facing === 'user' ? 'environment' : 'user', old = current();
      try {
        if (old) old.stop();   // muchos teléfonos no abren las dos cámaras a la vez
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: next }, width: { ideal: 640 }, height: { ideal: 480 } } });
        facing = next; use(s.getVideoTracks()[0]);
      } catch (x) { try { const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing } }); use(s.getVideoTracks()[0]); } catch (y) { /* sin cámara */ } if (window.showAppToast) window.showAppToast('No se pudo girar la cámara'); }
      busy = false;
    };
    host.appendChild(b); return b;
  }
};
