import { useCallback, useEffect, useRef, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DISMISS_KEY = 'ucs_pwa_install_dismissed';
const UPDATE_DISMISS_SESSION_KEY = 'ucs_sw_update_dismissed_session';

function detectStandalone(): boolean {
  try {
    const mq = window.matchMedia('(display-mode: standalone)').matches;
    const iosStandalone = Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    return mq || iosStandalone;
  } catch {
    return false;
  }
}

function detectIos(): boolean {
  const ua = navigator.userAgent || '';
  const platform = navigator.platform || '';
  return /iPad|iPhone|iPod/i.test(ua) || (platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function usePwa() {
  const [isStandalone, setIsStandalone] = useState<boolean>(detectStandalone);
  const [isIos] = useState<boolean>(detectIos);
  const [isSecure] = useState<boolean>(() => Boolean(window.isSecureContext));
  const [swSupported] = useState<boolean>(() => 'serviceWorker' in navigator && Boolean(window.isSecureContext));
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installDismissed, setInstallDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [updateWaiting, setUpdateWaiting] = useState<boolean>(false);
  const [updateDismissed, setUpdateDismissed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(UPDATE_DISMISS_SESSION_KEY) === '1';
    } catch {
      return false;
    }
  });

  const waitingWorkerRef = useRef<ServiceWorker | null>(null);
  const reloadingRef = useRef(false);

  // Watch standalone mode changes
  useEffect(() => {
    let mql: MediaQueryList | null = null;
    try {
      mql = window.matchMedia('(display-mode: standalone)');
      const onChange = () => setIsStandalone(detectStandalone());
      mql.addEventListener('change', onChange);
      return () => mql?.removeEventListener('change', onChange);
    } catch {
      return undefined;
    }
  }, []);

  // Capture beforeinstallprompt & appinstalled
  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstallPrompt(null);
      setIsStandalone(true);
      try {
        localStorage.removeItem(DISMISS_KEY);
      } catch {
        // Ignore storage errors
      }
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  // Register Service Worker AFTER load, ONLY in supported secure contexts
  useEffect(() => {
    if (!swSupported) return;

    let cancelled = false;
    let regRef: ServiceWorkerRegistration | null = null;
    let updateInterval: number | null = null;

    const markWaiting = (worker: ServiceWorker | null) => {
      if (!worker || cancelled) return;
      waitingWorkerRef.current = worker;
      setUpdateWaiting(true);
    };

    const onControllerChange = () => {
      if (reloadingRef.current) return;
      reloadingRef.current = true;
      window.location.reload();
    };

    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

    const register = async () => {
      try {
        const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
        if (cancelled) return;
        regRef = reg;

        if (reg.waiting && navigator.serviceWorker.controller) {
          markWaiting(reg.waiting);
        }

        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              markWaiting(installing);
            }
          });
        });

        // Periodically check for a newer SW while app is open
        updateInterval = window.setInterval(() => {
          reg.update().catch(() => {});
        }, 15 * 60 * 1000);
      } catch (err) {
        console.debug('[PWA] Service worker registration skipped/failed:', err);
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && regRef) {
        regRef.update().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    if (document.readyState === 'complete') {
      register();
    } else {
      window.addEventListener('load', register, { once: true });
    }

    return () => {
      cancelled = true;
      window.removeEventListener('load', register);
      document.removeEventListener('visibilitychange', onVisibility);
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      if (updateInterval) window.clearInterval(updateInterval);
    };
  }, [swSupported]);

  const triggerInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!installPrompt) return 'unavailable';
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      setInstallPrompt(null);
      if (choice.outcome === 'dismissed') {
        setInstallDismissed(true);
        try {
          localStorage.setItem(DISMISS_KEY, '1');
        } catch {
          // Ignore storage errors
        }
      }
      return choice.outcome;
    } catch {
      return 'unavailable';
    }
  }, [installPrompt]);

  const dismissInstallInfo = useCallback(() => {
    setInstallDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  }, []);

  const applyUpdate = useCallback(() => {
    const worker = waitingWorkerRef.current;
    if (worker) {
      worker.postMessage({ type: 'SKIP_WAITING' });
    } else {
      window.location.reload();
    }
  }, []);

  const dismissUpdate = useCallback(() => {
    setUpdateDismissed(true);
    try {
      sessionStorage.setItem(UPDATE_DISMISS_SESSION_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  }, []);

  return {
    isStandalone,
    isIos,
    isSecure,
    swSupported,
    canPromptInstall: Boolean(installPrompt) && !isStandalone,
    installDismissed,
    updateAvailable: updateWaiting && !updateDismissed,
    triggerInstall,
    dismissInstallInfo,
    applyUpdate,
    dismissUpdate,
  };
}
