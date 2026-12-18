/* PWA-обвязка без правок index.html: manifest, theme-color, иконка и регистрация SW.
   Вызывается один раз (флаг done), безопасно при повторных импортах. */
let done = false;

export function setupPwa(): void {
  if (done) return;
  done = true;
  try {
    const head = document.head;

    if (!head.querySelector('link[rel="manifest"]')) {
      const l = document.createElement('link');
      l.rel = 'manifest';
      l.href = '/manifest.webmanifest';
      head.appendChild(l);
    }
    if (!head.querySelector('meta[name="theme-color"]')) {
      const m = document.createElement('meta');
      m.setAttribute('name', 'theme-color');
      m.setAttribute('content', '#c2622c');
      head.appendChild(m);
    }
    if (!head.querySelector('link[rel="icon"]')) {
      const f = document.createElement('link');
      f.rel = 'icon';
      f.type = 'image/svg+xml';
      f.href = '/icon.svg';
      head.appendChild(f);
    }
    if (!head.querySelector('meta[name="mobile-web-app-capable"]')) {
      const mw = document.createElement('meta');
      mw.setAttribute('name', 'mobile-web-app-capable');
      mw.setAttribute('content', 'yes');
      head.appendChild(mw);
    }

    const env = (import.meta as unknown as { env?: { PROD?: boolean } }).env ?? {};
    if (env.PROD && 'serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js').catch(() => { /* офлайн-оболочка опциональна */ });
      });
    }
  } catch {
    /* PWA — надстройка, падать не должна */
  }
}