/* =====================================================
   upload-report.js — «Informe de subida» (v51). Cuando una subida falla, el aviso rojo desaparece en segundos y no se alcanza a leer.
   Esta ventana se QUEDA hasta que se cierre y muestra: qué falló (texto exacto), datos del archivo (nombre, tipo, tamaño), el navegador,
   y un botón «Probar conexión de subida» que sube un archivo diminuto a Storage y lo borra, para distinguir un problema del SERVIDOR
   (bucket, permisos, tipos admitidos, sesión) de uno de la app. Hay botón para copiar todo el informe y mandarlo.
   Sin librerías. Todo el texto se inserta con textContent (nada de HTML ajeno).
   ===================================================== */
(function () {
  'use strict';
  let box = null, lines = [];
  const MB = (n) => (n / 1048576).toFixed(n > 1048576 ? 1 : 3) + ' MB';
  const describe = (f) => f ? (f.name || '(sin nombre)') + ' · tipo «' + (f.type || 'vacío') + '» · ' + MB(f.size) : '';
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function close() { if (box) { box.remove(); box = null; } }
  function append(t) { lines.push(t); if (box) { const p = box.querySelector('.sv-diag-log'); p.textContent = lines.join('\n'); p.scrollTop = p.scrollHeight; } }

  async function selfTest() {
    const B = window.SvBackend; append('\n— Prueba de subida —');
    if (!B || !B.enabled) { append('✗ El backend no está configurado (no hay conexión con Supabase).'); return; }
    const sb = B.client;
    try {
      const u = await sb.auth.getUser();
      if (!u.data || !u.data.user) { append('✗ No hay sesión iniciada: cierra sesión y vuelve a entrar.'); return; }
      append('✓ Sesión iniciada.');
      const bytes = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0, 0x69, 0x73, 0x6f, 0x6d, 0x6d, 0x70, 0x34, 0x31]);   // «ftyp» mínimo
      for (const bucket of ['post-media', 'stories']) {
        const path = u.data.user.id + '/diagnostico-' + Date.now() + '.mp4';
        const r = await sb.storage.from(bucket).upload(path, new Blob([bytes], { type: 'video/mp4' }), { contentType: 'video/mp4', upsert: false });
        if (r.error) { append('✗ ' + bucket + ': ' + (r.error.message || JSON.stringify(r.error)) + (r.error.statusCode ? ' (HTTP ' + r.error.statusCode + ')' : '')); continue; }
        append('✓ ' + bucket + ': se pudo subir un vídeo diminuto (video/mp4).');
        try { await sb.storage.from(bucket).remove([path]); } catch (e) { /* queda un archivo de 24 bytes: no estorba */ }
      }
      try { const g = await sb.storage.getBucket('post-media'); if (g.data) append('ℹ Límite del bucket post-media: ' + (g.data.file_size_limit ? MB(g.data.file_size_limit) : 'sin límite propio') + ' · tipos: ' + ((g.data.allowed_mime_types || []).join(', ') || 'todos')); } catch (e) { /* el cliente normal no puede leer los buckets: es normal */ }
      append('Si TODO sale ✓, el servidor acepta vídeos y el fallo viene del archivo o de la red; si algo sale ✗, ese texto es la causa.');
    } catch (e) { append('✗ ' + (e && e.message || e)); }
  }

  function show(info) {
    info = info || {};
    lines = ['Fecha: ' + new Date().toISOString(), 'Versión de la app: ' + (window.SV_BUILD || '?'), 'Qué se intentaba: ' + (info.what || 'subir'), 'Error: ' + (info.message || '(sin texto)')];
    if (info.file) lines.push('Archivo: ' + describe(info.file));
    if (info.stack) lines.push('Detalle: ' + String(info.stack).split('\n').slice(0, 4).join(' | '));
    lines.push('Conexión: ' + (navigator.onLine === false ? 'sin internet' : 'en línea') + (navigator.connection ? ' · ' + (navigator.connection.effectiveType || '') : ''));
    const falta = [['SvSeg', 'source/js/lib/mp4-seg.js'], ['SvSegPlayer', 'source/js/lib/seg-player.js'], ['SvUpload', 'source/js/lib/upload-big.js']].filter((x) => !window[x[0]]).map((x) => x[1]);
    lines.push('Archivos de la app: ' + (falta.length ? 'FALTAN ' + falta.join(', ') + ' (no se cargaron: ¿no los copiaste al hosting?)' : 'todos cargados'));
    lines.push('MediaSource: ' + (window.ManagedMediaSource ? 'Managed' : window.MediaSource ? 'sí' : 'no') + ' · Navegador: ' + navigator.userAgent);
    close();
    box = el('div', 'sv-diag'); box.setAttribute('role', 'alertdialog'); box.setAttribute('aria-label', 'Informe de subida');
    const card = el('div', 'sv-diag-card');
    card.appendChild(el('h3', '', 'No se pudo subir'));
    card.appendChild(el('p', 'sv-diag-msg', info.message || 'Error desconocido'));
    card.appendChild(el('pre', 'sv-diag-log', lines.join('\n')));
    const row = el('div', 'sv-diag-row');
    const bTest = el('button', 'sv-diag-b', 'Probar conexión de subida'), bCopy = el('button', 'sv-diag-b', 'Copiar informe'), bClose = el('button', 'sv-diag-b sv-diag-ok', 'Cerrar');
    for (const b of [bTest, bCopy, bClose]) b.type = 'button';
    bTest.addEventListener('click', async () => { bTest.disabled = true; bTest.textContent = 'Probando…'; await selfTest(); bTest.disabled = false; bTest.textContent = 'Probar otra vez'; });
    bCopy.addEventListener('click', async () => { try { await navigator.clipboard.writeText(lines.join('\n')); bCopy.textContent = 'Copiado ✓'; } catch (e) { const r = document.createRange(); r.selectNodeContents(box.querySelector('.sv-diag-log')); const s = getSelection(); s.removeAllRanges(); s.addRange(r); bCopy.textContent = 'Selecciona y copia'; } });
    bClose.addEventListener('click', close);
    row.append(bTest, bCopy, bClose); card.appendChild(row); box.appendChild(card); document.body.appendChild(box);
  }
  window.SvUploadReport = { show, selfTest, close, describe };
})();
