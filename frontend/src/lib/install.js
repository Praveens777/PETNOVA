import { useEffect, useState } from 'react';

let deferred = null;
const listeners = new Set();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; listeners.forEach((l) => l()); });
  window.addEventListener('appinstalled', () => { deferred = null; listeners.forEach((l) => l()); });
}

/** "Add PetNova to your home screen". Android/Chrome shows a real prompt; iPhone needs Share > Add to Home Screen. */
export function useInstall() {
  const [, tick] = useState(0);
  useEffect(() => { const l = () => tick((n) => n + 1); listeners.add(l); return () => listeners.delete(l); }, []);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  return {
    standalone, isIOS,
    canInstall: Boolean(deferred) && !standalone,
    install: async () => { if (!deferred) return; deferred.prompt(); await deferred.userChoice; deferred = null; listeners.forEach((l) => l()); },
  };
}
