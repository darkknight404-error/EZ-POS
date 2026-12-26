import React, { useEffect, useState } from 'react';
import { Download, Wifi, WifiOff, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const onAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const up = () => setIsOnline(true);
    const down = () => setIsOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  return isOnline;
}

interface PWAInstallButtonProps {
  compact?: boolean;
  variant?: 'sidebar' | 'light' | 'header';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  variant = 'light',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const baseCls =
    variant === 'sidebar'
      ? 'w-full flex items-center justify-center gap-2 rounded-xl bg-white/15 hover:bg-white/25 text-white px-3 py-2.5 text-xs font-semibold transition min-h-[44px]'
      : variant === 'header'
      ? 'inline-flex items-center justify-center gap-1 rounded-full bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-2.5 py-1 text-[11px] font-bold shadow-xs transition min-h-[28px]'
      : 'flex items-center justify-center gap-2 rounded-xl bg-[#1d5bd6] hover:bg-blue-700 text-white px-4 py-2.5 text-sm font-semibold shadow-sm transition min-h-[44px]';

  if (isInstallable) {
    return (
      <button onClick={install} className={baseCls} title="Install Aplikasi EZ POS">
        <Download className="w-4 h-4 shrink-0" />
        {!compact && <span className="whitespace-nowrap">Install App</span>}
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button onClick={() => setShowGuide(true)} className={baseCls} title="Install di iPad / iPhone">
          <Download className="w-4 h-4 shrink-0" />
          {!compact && <span className="whitespace-nowrap">Install iOS</span>}
        </button>
        {showGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-md">
            <div className="w-full max-w-sm rounded-2xl bg-white/82 backdrop-blur-2xl border border-white/85 ring-1 ring-blue-200/50 p-6 text-slate-900 shadow-[0_24px_60px_rgba(15,23,42,0.22)]">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold">Install EZ POS di iPad / iPhone</h3>
                <button
                  onClick={() => setShowGuide(false)}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-white/70"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <ol className="mt-3 space-y-2 text-sm text-slate-600 list-decimal pl-5">
                <li>Ketuk tombol <strong>Bagikan (Share)</strong> pada toolbar Safari.</li>
                <li>Gulir ke bawah dan pilih <strong>Tambah ke Layar Utama (Add to Home Screen)</strong>.</li>
                <li>Ketuk <strong>Tambah</strong> untuk menjalankan EZ POS layar penuh.</li>
              </ol>
              <button
                onClick={() => setShowGuide(false)}
                className="mt-5 w-full rounded-xl bg-gradient-to-r from-[#1d5bd6] to-[#1549b8] py-2.5 text-sm font-semibold text-white hover:from-[#1749b0] hover:to-[#113ea3]"
              >
                Mengerti
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const WifiStatusBadge: React.FC<{ variant?: 'light' | 'dark' }> = ({
  variant = 'light',
}) => {
  const isOnline = useOnlineStatus();

  if (!isOnline) {
    return (
      <div
        title="Offline — Tidak ada koneksi internet (Data tersimpan di perangkat)"
        aria-label="Status Jaringan: Offline"
        className={`inline-flex items-center justify-center rounded-full border transition shrink-0 backdrop-blur-md ${
          variant === 'dark'
            ? 'w-9 h-9 bg-white/85 border-red-300 text-red-600 shadow-sm'
            : 'w-7 h-7 bg-red-50/80 border-red-300/80 text-red-600'
        }`}
      >
        <WifiOff className={variant === 'dark' ? 'w-4 h-4' : 'w-3.5 h-3.5'} />
      </div>
    );
  }

  return (
    <div
      title="Online — Terhubung ke internet"
      aria-label="Status Jaringan: Online"
      className={`inline-flex items-center justify-center rounded-full border transition shrink-0 backdrop-blur-md ${
        variant === 'dark'
          ? 'w-9 h-9 bg-white/15 border-white/25 text-emerald-300'
          : 'w-7 h-7 bg-emerald-50/75 border-emerald-200/80 text-emerald-600'
      }`}
    >
      <Wifi className={variant === 'dark' ? 'w-4 h-4' : 'w-3.5 h-3.5'} />
    </div>
  );
};

