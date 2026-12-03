/** Only the public app shell is cached by the worker; API requests never are. */
export async function registerOfflineShell() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || !window.isSecureContext) return;
  try {
    await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    await navigator.serviceWorker.ready;
    window.dispatchEvent(new Event('sigat:offline-shell-ready'));
  } catch { window.dispatchEvent(new Event('sigat:offline-shell-failed')); }
}
