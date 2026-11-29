const APP_VERSION = '0.1.0';

function setStatus(id, ok, yes, no) {
  const el = document.getElementById(id);
  el.textContent = ok ? yes : no;
  el.className = ok ? 'ok' : 'bad';
}

function updateNet() {
  setStatus('net', navigator.onLine, 'online', 'offline');
}

document.getElementById('version').textContent = APP_VERSION;
updateNet();
window.addEventListener('online', updateNet);
window.addEventListener('offline', updateNet);

const standalone = window.navigator.standalone === true ||
  window.matchMedia('(display-mode: standalone)').matches;
setStatus('standalone', standalone, 'ja', 'nein');

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready)
    .then(() => setStatus('sw', true, 'bereit', 'nicht bereit'))
    .catch(() => setStatus('sw', false, 'bereit', 'Fehler'));
} else {
  setStatus('sw', false, 'bereit', 'nicht unterstützt');
}

// Bitte iOS, die Daten dauerhaft zu behalten.
if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persist();
}
