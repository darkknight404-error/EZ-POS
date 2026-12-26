import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  ExternalLink,
  Info,
  Loader2,
  LogIn,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { BackOfficeView } from './BackOfficeView';
import { PercetakanLogoMark } from './PercetakanLogoMark';

export const BackOfficePortal: React.FC = () => {
  const {
    state,
    firebaseUser,
    firebaseAuthReady,
    cloudSyncStatus,
    cloudSyncError,
    cloudLastSyncedAt,
    signInCloudGoogle,
    signOutCloudGoogle,
    syncNowToCloud,
    enterBackOfficeCloudSession,
    toasts,
  } = usePOS();
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (firebaseAuthReady && firebaseUser?.uid) {
      enterBackOfficeCloudSession(firebaseUser.displayName, firebaseUser.email);
    }
  }, [firebaseAuthReady, firebaseUser?.uid, firebaseUser?.displayName, firebaseUser?.email, enterBackOfficeCloudSession]);

  const handleGoogleLogin = async () => {
    setSigningIn(true);
    setAuthError(null);
    const res = await signInCloudGoogle();
    if (!res.ok) {
      setAuthError(res.error || 'Login Google dibatalkan atau gagal.');
    }
    setSigningIn(false);
  };

  if (!firebaseAuthReady) {
    return (
      <div className="min-h-dvh w-full flex flex-col items-center justify-center bg-[#e9f1fc] p-6 gap-3">
        <Loader2 className="w-8 h-8 text-[#1d5bd6] animate-spin" />
        <p className="text-xs font-semibold text-slate-600">Menyiapkan Back Office...</p>
      </div>
    );
  }

  if (!firebaseUser) {
    const isPercetakan = state.settings.businessType === 'percetakan';
    return (
      <div className="min-h-dvh w-full flex items-center justify-center bg-gradient-to-br from-[#0f296e] via-[#1545b5] to-[#0ea5e9] p-4">
        <div className="w-full max-w-md rounded-3xl bg-white/95 backdrop-blur-xl border border-white/80 shadow-2xl p-6 sm:p-8 space-y-6">
          <div className="text-center space-y-2">
            <div className="w-16 h-16 rounded-2xl bg-blue-50 border border-blue-200/80 flex items-center justify-center mx-auto shadow-xs overflow-hidden p-2">
              {state.settings.outletLogo ? (
                <img
                  src={state.settings.outletLogo}
                  alt={state.settings.outletName}
                  className="w-full h-full object-contain"
                />
              ) : isPercetakan ? (
                <PercetakanLogoMark className="w-11 h-11" />
              ) : (
                <ShieldCheck className="w-9 h-9 text-[#1d5bd6]" />
              )}
            </div>
            <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
              Back Office
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              Masuk dengan <strong>Akun Google</strong> yang sama dengan perangkat kasir POS Anda
              untuk memantau penjualan, stok, dan pengaturan toko dari mana saja.
            </p>
          </div>

          {authError && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 flex items-start gap-2 text-xs text-red-700 font-semibold">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={signingIn}
            className="w-full inline-flex items-center justify-center gap-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 px-4 py-3 text-sm font-bold shadow-xs transition min-h-[48px] disabled:opacity-60"
          >
            {signingIn ? (
              <Loader2 className="w-4 h-4 animate-spin text-[#1d5bd6]" />
            ) : (
              <LogIn className="w-4 h-4 text-[#1d5bd6]" />
            )}
            <span>{signingIn ? 'Menghubungkan...' : 'Masuk dengan Akun Google'}</span>
          </button>

          <div className="rounded-xl bg-blue-50/75 border border-blue-200/70 p-3.5 space-y-1.5 text-[11px] text-slate-600">
            <div className="flex items-center gap-1.5 font-bold text-[#1d5bd6]">
              <Cloud className="w-3.5 h-3.5" />
              <span>Halaman Terpisah &amp; Lebih Aman</span>
            </div>
            <p className="leading-relaxed">
              Back Office dipisahkan dari layar kasir agar data omzet, HPP, dan pengaturan toko
              hanya bisa dibuka oleh Owner melalui login Google.
            </p>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-200/70 text-[11px] text-slate-500">
            <span>Tersinkronisasi otomatis</span>
            <a
              href="/"
              className="inline-flex items-center gap-1 font-bold text-[#1d5bd6] hover:underline"
            >
              <span>Buka Kasir POS</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-dvh w-full flex flex-col bg-[#e9f1fc] text-slate-900 overflow-hidden">
      {cloudSyncError && (
        <div className="bg-red-600 text-white px-4 py-2 text-xs font-semibold flex items-center justify-between gap-3 shrink-0">
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{cloudSyncError}</span>
          </span>
          <button
            type="button"
            onClick={() => void syncNowToCloud()}
            className="inline-flex items-center gap-1 rounded-lg bg-white/15 hover:bg-white/25 px-2.5 py-1 text-[11px] font-bold shrink-0"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Coba Lagi</span>
          </button>
        </div>
      )}

      <BackOfficeView
        standaloneMode
        cloudEmail={firebaseUser.email || undefined}
        cloudSyncStatus={cloudSyncStatus}
        cloudLastSyncedAt={cloudLastSyncedAt}
        onForceSync={() => void syncNowToCloud()}
        onSignOutGoogle={() => void signOutCloudGoogle()}
      />

      {toasts.length > 0 && (
        <div className="fixed top-4 right-4 z-[60] flex flex-col gap-2 max-w-xs w-full pointer-events-none">
          {toasts.map((t) => {
            const cls =
              t.type === 'error'
                ? 'bg-red-600/90 backdrop-blur-xl border border-red-400/50 text-white'
                : t.type === 'success'
                ? 'bg-emerald-600/90 backdrop-blur-xl border border-emerald-400/50 text-white'
                : 'bg-slate-900/90 backdrop-blur-xl border border-slate-700/60 text-white';
            const Icon =
              t.type === 'error'
                ? AlertCircle
                : t.type === 'success'
                ? CheckCircle2
                : Info;
            return (
              <div
                key={t.id}
                className={`pointer-events-auto rounded-xl px-4 py-3 shadow-lg flex items-center gap-2.5 text-xs font-semibold ${cls}`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{t.text}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
