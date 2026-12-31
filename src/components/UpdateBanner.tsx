import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, Loader2, RefreshCw, Sparkles, X } from 'lucide-react';
import {
  AppUpdateInfo,
  applyWebUpdate,
  checkNativeInstallerUpdate,
  checkWebUpdate,
} from '../utils/appUpdater';
import { APP_VERSION } from '../utils/version';

const DISMISS_KEY = 'ezpos_update_dismissed_v1';
const CHECK_THROTTLE_MS = 5 * 60 * 1000;
const AUTO_POLL_MS = 10 * 60 * 1000;

function getDismissedSignature(): string {
  try {
    return sessionStorage.getItem(DISMISS_KEY) || '';
  } catch {
    return '';
  }
}

function setDismissedSignature(sig: string): void {
  try {
    sessionStorage.setItem(DISMISS_KEY, sig);
  } catch {
    // ignore storage errors
  }
}

export const UpdateBanner: React.FC = () => {
  const [update, setUpdate] = useState<AppUpdateInfo | null>(null);
  const [applying, setApplying] = useState(false);
  const [upToDateNotice, setUpToDateNotice] = useState<string | null>(null);
  const lastCheckAtRef = useRef(0);
  const checkingRef = useRef(false);

  const runCheck = useCallback(async (manual = false) => {
    if (checkingRef.current) return;
    const now = Date.now();
    if (!manual && now - lastCheckAtRef.current < CHECK_THROTTLE_MS) return;

    checkingRef.current = true;
    lastCheckAtRef.current = now;
    try {
      const [webRes, nativeRes] = await Promise.all([
        checkWebUpdate(),
        checkNativeInstallerUpdate(),
      ]);

      // Prioritize web UI update first so cashiers always get the latest fixes immediately
      const found: AppUpdateInfo | null = webRes || nativeRes;
      if (!found) {
        setUpdate(null);
        if (manual) {
          setUpToDateNotice(`EZ POS sudah versi terbaru (v${APP_VERSION}).`);
          window.setTimeout(() => setUpToDateNotice(null), 3500);
        }
        return;
      }

      const sig = `${found.kind}:${found.latestVersion}`;
      if (!manual && getDismissedSignature() === sig) {
        return;
      }
      setUpToDateNotice(null);
      setUpdate(found);
    } finally {
      checkingRef.current = false;
    }
  }, []);

  useEffect(() => {
    const initialTimer = window.setTimeout(() => {
      void runCheck(false);
    }, 4000);

    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void runCheck(false);
      }
    }, AUTO_POLL_MS);

    const onFocusOrVis = () => {
      if (document.visibilityState === 'visible') {
        void runCheck(false);
      }
    };

    const onManualCheck = () => {
      void runCheck(true);
    };

    window.addEventListener('focus', onFocusOrVis);
    document.addEventListener('visibilitychange', onFocusOrVis);
    window.addEventListener('ezpos:check-update', onManualCheck);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(pollTimer);
      window.removeEventListener('focus', onFocusOrVis);
      document.removeEventListener('visibilitychange', onFocusOrVis);
      window.removeEventListener('ezpos:check-update', onManualCheck);
    };
  }, [runCheck]);

  const handleDismiss = () => {
    if (update) {
      setDismissedSignature(`${update.kind}:${update.latestVersion}`);
    }
    setUpdate(null);
  };

  const handleApplyWeb = async () => {
    setApplying(true);
    await applyWebUpdate();
  };

  if (upToDateNotice && !update) {
    return (
      <div
        role="status"
        className="fixed bottom-20 md:bottom-5 left-3 right-3 md:right-auto md:left-5 z-[68] md:w-auto max-w-sm rounded-xl bg-slate-900/95 text-white px-4 py-2.5 shadow-xl flex items-center gap-2 text-xs font-semibold"
      >
        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
        <span>{upToDateNotice}</span>
      </div>
    );
  }

  if (!update) return null;

  const isWeb = update.kind === 'web';
  const platformLabel =
    update.kind === 'native'
      ? update.platform === 'windows'
        ? 'Windows (.msi)'
        : 'Android (.apk)'
      : 'Aplikasi';

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 md:bottom-5 left-3 right-3 md:right-auto md:left-5 z-[68] md:w-[348px] rounded-2xl bg-white border border-blue-200/90 shadow-2xl overflow-hidden"
    >
      <div className="bg-gradient-to-r from-[#1d5bd6] to-[#113ea3] px-4 py-2.5 flex items-center justify-between gap-2 text-white">
        <div className="flex items-center gap-2 text-xs font-extrabold">
          <Sparkles className="w-4 h-4 text-amber-300 shrink-0" />
          <span>{isWeb ? 'Update Baru Tersedia!' : `Update ${platformLabel} Tersedia!`}</span>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Tutup notifikasi update"
          className="p-0.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-3.5 space-y-3">
        <p className="text-xs text-slate-600 leading-relaxed">
          {isWeb ? (
            <>
              Versi terbaru <strong className="text-slate-900 font-mono-num">v{update.latestVersion}</strong>{' '}
              sudah siap dipakai (saat ini{' '}
              <span className="font-mono-num">v{update.currentVersion}</span>). Muat ulang untuk
              mendapatkan perbaikan &amp; fitur terbaru.
            </>
          ) : (
            <>
              Installer baru <strong className="text-slate-900 font-mono-num">v{update.latestVersion}</strong>{' '}
              tersedia di GitHub Releases (terpasang{' '}
              <span className="font-mono-num">v{update.currentVersion}</span>).
            </>
          )}
        </p>

        <div className="flex items-center gap-2">
          {isWeb ? (
            <button
              type="button"
              disabled={applying}
              onClick={() => void handleApplyWeb()}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-3.5 py-2.5 text-xs font-bold text-white transition-colors disabled:opacity-60"
            >
              {applying ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>{applying ? 'Memperbarui...' : 'Update Sekarang'}</span>
            </button>
          ) : (
            <a
              href={update.downloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-3.5 py-2.5 text-xs font-bold text-white transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Update</span>
            </a>
          )}

          <button
            type="button"
            onClick={handleDismiss}
            className="rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3.5 py-2.5 text-xs font-bold text-slate-600 transition-colors"
          >
            Nanti
          </button>
        </div>
      </div>
    </div>
  );
};
