const header = document.querySelector('.topbar-right') || document.querySelector('.brief-top');
const backups = document.getElementById('dc-backups');
if (backups) {
  const link = document.createElement('a');
  link.href = '/api/data/backup/download';
  link.className = 'button button-secondary';
  link.textContent = 'Descargar historial de Supabase';
  backups.prepend(link);
}
if (header && !document.querySelector('[data-cloud-logout]')) {
  const form = document.createElement('form'); form.method = 'post'; form.action = '/auth/logout'; form.dataset.cloudLogout = 'true';
  const button = document.createElement('button'); button.type = 'submit'; button.className = 'button'; button.title = 'Cerrar sesion';
  button.textContent = 'Salir'; button.setAttribute('aria-label', 'Cerrar sesion'); form.append(button); header.append(form);
}
