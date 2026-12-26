import React, { useEffect, useState } from 'react';
import { AlertCircle, Eye, EyeOff, KeyRound, ShieldCheck, X } from 'lucide-react';
import { usePOS } from '../context/POSContext';

export const ApprovalRequestModal: React.FC = () => {
  const {
    state,
    pendingApprovalPrompt,
    authorizePinAction,
    cancelApprovalPrompt,
    notify,
  } = usePOS();

  const authorizedAccounts = state.users.filter(
    (u) =>
      u.active &&
      (u.role === 'owner' ||
        u.permissions.canVoidWithoutOtp ||
        u.permissions.canEditSavedOrderWithoutOtp)
  );

  const defaultAuthorizer =
    authorizedAccounts.find((u) => u.role === 'owner') || authorizedAccounts[0];

  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [reason, setReason] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    setSelectedUserId(defaultAuthorizer?.id || '');
    setPin('');
    setShowPin(false);
    setReason(pendingApprovalPrompt?.defaultReason || '');
    setErrorMsg('');
  }, [
    pendingApprovalPrompt?.orderId,
    pendingApprovalPrompt?.targetLineId,
    pendingApprovalPrompt?.type,
    pendingApprovalPrompt?.defaultReason,
    defaultAuthorizer?.id,
  ]);

  if (!pendingApprovalPrompt) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!selectedUserId) {
      setErrorMsg('Belum ada akun Owner / Supervisor yang aktif.');
      return;
    }
    if (pin.replace(/\D/g, '').length < 4) {
      const msg = 'Masukkan 4 digit PIN otorisasi.';
      setErrorMsg(msg);
      notify(msg, 'error');
      return;
    }
    const res = authorizePinAction(selectedUserId, pin, reason);
    if (!res.ok) {
      const msg = res.error || 'PIN tidak cocok.';
      setErrorMsg(msg);
      setPin('');
      notify(msg, 'error');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl bg-white/95 border border-white/85 ring-1 ring-blue-200/50 shadow-2xl overflow-hidden"
      >
        <div className="bg-[#1552d0] border-b border-white/20 px-5 py-4 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5" />
            <div>
              <h3 className="text-base font-bold">Otorisasi Akun Berakses Hapus</h3>
              <p className="text-xs text-blue-100">
                Bill {pendingApprovalPrompt.orderNumber}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={cancelApprovalPrompt}
            className="p-1.5 rounded-lg hover:bg-white/15"
            aria-label="Tutup"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="rounded-xl bg-blue-50/50 border border-blue-200/60 p-3 text-xs text-slate-800">
            <p className="font-bold text-slate-900">{pendingApprovalPrompt.actionSummary}</p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Pilih akun Owner / Supervisor lalu masukkan 4 digit PIN untuk langsung memproses.
            </p>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl bg-red-50 border border-red-300 px-3 py-2 text-xs font-bold text-red-700"
            >
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Authorized Accounts Picker */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Pilih Akun Pemberi Akses
            </label>
            {authorizedAccounts.length === 0 ? (
              <p className="text-xs text-red-600 bg-red-50 rounded-xl p-3">
                Tidak ada akun berakses hapus yang aktif.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {authorizedAccounts.map((acc) => {
                  const selected = selectedUserId === acc.id;
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => {
                        setSelectedUserId(acc.id);
                        setErrorMsg('');
                      }}
                      className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${
                        selected
                          ? 'border-[#1d5bd6] bg-blue-50 text-[#1d5bd6] ring-1 ring-[#1d5bd6]/35'
                          : 'border-blue-200/60 bg-white text-slate-700 hover:bg-blue-50/40'
                      }`}
                    >
                      <p className="text-xs font-bold truncate">{acc.name}</p>
                      <p className="text-[10px] opacity-75 truncate">
                        {acc.role === 'owner' ? 'Owner' : 'Supervisor'} · @{acc.username}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 4-Digit PIN */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              PIN 4 Digit ({authorizedAccounts.find((a) => a.id === selectedUserId)?.name || 'Owner'})
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type={showPin ? 'text' : 'password'}
                inputMode="numeric"
                maxLength={4}
                autoFocus
                value={pin}
                onChange={(e) => {
                  setPin(e.target.value.replace(/\D/g, '').slice(0, 4));
                  setErrorMsg('');
                }}
                placeholder="••••"
                className={`w-full rounded-xl border pl-10 pr-10 py-2.5 text-center text-lg font-extrabold font-mono-num tracking-[0.5em] focus:outline-none min-h-[46px] ${
                  errorMsg
                    ? 'border-red-400 bg-red-50/70 text-red-700 focus:border-red-500'
                    : 'border-blue-200/75 bg-white/75 focus:bg-white focus:border-[#1d5bd6]'
                }`}
              />
              <button
                type="button"
                onClick={() => setShowPin((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                aria-label="Lihat PIN"
              >
                {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Optional Short Reason */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Keterangan Singkat (Opsional)
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Misal: Salah input item, pelanggan ganti menu..."
              className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3.5 py-2 text-xs focus:border-[#1d5bd6] focus:outline-none min-h-[38px]"
            />
          </div>

          <div className="flex gap-2.5 pt-1">
            <button
              type="button"
              onClick={cancelApprovalPrompt}
              className="flex-1 rounded-xl border border-blue-200/75 bg-white/70 hover:bg-white py-2.5 text-sm font-semibold text-slate-700 min-h-[44px]"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={authorizedAccounts.length === 0}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] disabled:opacity-50 py-2.5 text-sm font-bold text-white min-h-[44px]"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Verifikasi &amp; Hapus</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
