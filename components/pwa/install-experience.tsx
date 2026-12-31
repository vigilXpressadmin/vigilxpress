'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Download, Wifi, WifiOff } from 'lucide-react';

interface DeferredInstallPrompt extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function InstallExperience({
  appName,
  workerUrl,
}: {
  appName: string;
  workerUrl: string;
}) {
  const pathname = usePathname();
  const [isPartnerApp, setIsPartnerApp] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<DeferredInstallPrompt | null>(null);
  const [isIOS, setIsIOS] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [offline, setOffline] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);

  useEffect(() => {
    const routePath = window.location.pathname;
    const partnerApp = routePath.startsWith('/merchant') || routePath.startsWith('/rider');
    setIsPartnerApp(partnerApp);
    setMounted(true);
    if (workerUrl === '/sw.js' && routePath.startsWith('/merchant')) {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('/merchant/sw.js', { scope: '/merchant/' })
          .catch((error: unknown) => console.error(`Unable to register ${appName} service worker:`, error));
      }
      return;
    }
    if (workerUrl === '/sw.js' && partnerApp) return;
    const userAgent = window.navigator.userAgent;
    setIsIOS(/iPad|iPhone|iPod/.test(userAgent) ||
      (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1));
    setInstalled(window.matchMedia('(display-mode: standalone)').matches ||
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone));
    setOffline(!navigator.onLine);

    const handleInstallPrompt = (event: Event) => {
      if (partnerApp) return;
      event.preventDefault();
      setInstallPrompt(event as DeferredInstallPrompt);
    };
    const handleInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
      setShowInstructions(false);
    };
    const handleOffline = () => {
      setOffline(true);
      setReconnecting(false);
    };
    const handleOnline = () => {
      setOffline(false);
      setReconnecting(true);
      window.setTimeout(() => setReconnecting(false), 3500);
    };

    window.addEventListener('beforeinstallprompt', handleInstallPrompt);
    window.addEventListener('appinstalled', handleInstalled);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register(workerUrl, { scope: workerUrl === '/sw.js' ? '/' : workerUrl.replace(/sw\.js$/, '') })
        .catch((error: unknown) => console.error(`Unable to register ${appName} service worker:`, error));
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', handleInstallPrompt);
      window.removeEventListener('appinstalled', handleInstalled);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [appName, pathname, workerUrl]);

  async function handleInstall() {
    if (installPrompt) {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === 'accepted') setInstallPrompt(null);
      return;
    }
    setShowInstructions((visible) => !visible);
  }

  if (!mounted || (workerUrl === '/sw.js' && isPartnerApp)) {
    return null;
  }

  return (
    <>
      {offline && (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-soft/95 p-6 text-center backdrop-blur-sm" role="status" aria-live="polite">
          <div className="max-w-sm">
            <WifiOff size={36} className="mx-auto text-brand-700" />
            <h2 className="mt-4 text-2xl font-bold">You&apos;re offline</h2>
            <p className="mt-2 text-sm text-neutral-700">Saved app files are available. Reconnect to load account details and live updates.</p>
            <button type="button" className="btn-primary mt-5 min-h-12" onClick={() => window.location.reload()}>Try again</button>
          </div>
        </div>
      )}
      {!offline && reconnecting && (
        <div className="fixed left-1/2 top-3 z-[70] flex min-h-12 -translate-x-1/2 items-center gap-2 rounded-full bg-green-800 px-4 py-2 text-sm font-semibold text-white shadow-lg" role="status" aria-live="polite">
          <Wifi size={17} /> You&apos;re back online
        </div>
      )}
      {!isPartnerApp && !installed && (
        <aside className="fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-lg flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-white p-3 shadow-xl md:bottom-4">
          <div>
            <p className="text-sm font-bold">Install {appName}</p>
            {isIOS && <p className="text-xs text-neutral-600">Open Share, then choose Add to Home Screen.</p>}
          </div>
          <button type="button" className="btn-primary min-h-12 px-4 text-sm" onClick={handleInstall}>
            <Download size={17} /> {installPrompt ? 'Install' : isIOS ? 'How to install' : 'Install app'}
          </button>
          {showInstructions && (
            <p className="basis-full text-sm text-neutral-700" role="status">
              {isIOS
                ? 'In Safari, tap Share, scroll down and tap Add to Home Screen.'
                : 'In Chrome, open the menu and choose Install app or Add to Home screen.'}
            </p>
          )}
        </aside>
      )}
    </>
  );
}
