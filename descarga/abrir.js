/* Un enlace compartido (…#post-…) o de recuperación de contraseña se entrega a la app instalada. */
(function () {
  var b = document.getElementById('abrir');
  if (location.hash.length < 2) return;
  b.href = 'socialinv://abrir' + location.hash;
  if (/type=recovery/.test(location.hash)) b.textContent = 'Cambiar mi contraseña en la app';
  b.hidden = false;
})();
