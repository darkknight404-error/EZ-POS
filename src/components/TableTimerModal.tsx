import React, { useEffect, useState } from 'react';
import { Clock, Play, Plus, ReceiptText, Square, Timer, X } from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { TableItem } from '../types/pos';
import { formatRupiah } from '../utils/format';
import { formatDurationBadge, getTableTimerMetrics } from '../utils/tableTimer';

interface TableTimerModalProps {
  table: TableItem | null;
  onClose: () => void;
  onInsertedToBill?: () => void;
}

const PRESET_MINUTES = [
  { label: '30 Menit', minutes: 30 },
  { label: '1 Jam', minutes: 60 },
  { label: '2 Jam', minutes: 120 },
  { label: '3 Jam', minutes: 180 },
  { label: '4 Jam', minutes: 240 },
];

const EXTEND_PRESETS = [
  { label: '+15 Menit', minutes: 15 },
  { label: '+30 Menit', minutes: 30 },
  { label: '+1 Jam', minutes: 60 },
  { label: '+2 Jam', minutes: 120 },
];

function formatThousandInput(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  const cleaned = digits.replace(/^0+(?=\d)/, '');
  return cleaned.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export const TableTimerModal: React.FC<TableTimerModalProps> = ({
  table,
  onClose,
  onInsertedToBill,
}) => {
  const {
    state,
    draft,
    startTableTimer,
    extendTableTimer,
    stopTableTimer,
    setDraftMeta,
    addCustomProductToCart,
    loadOrderToDraft,
    notify,
  } = usePOS();

  const [mode, setMode] = useState<'countdown' | 'stopwatch'>('countdown');
  const [durationMinutes, setDurationMinutes] = useState<number>(60);
  const [customMinutes, setCustomMinutes] = useState<string>('60');
  const [hourlyRateText, setHourlyRateText] = useState<string>('');
  const [extendCustomMinutes, setExtendCustomMinutes] = useState<string>('30');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const liveTable = table ? state.tables.find((t) => t.id === table.id) || table : null;

  useEffect(() => {
    if (!liveTable) return;
    setMode('countdown');
    setDurationMinutes(60);
    setCustomMinutes('60');
    setHourlyRateText('');
    setExtendCustomMinutes('30');
    setNowMs(Date.now());
  }, [liveTable?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!liveTable?.timer) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [liveTable?.timer]);

  if (!liveTable) return null;

  const activeTimer = liveTable.timer;
  const metrics = activeTimer ? getTableTimerMetrics(activeTimer, nowMs) : null;

  const handleStart = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedMins = Math.max(1, Number(customMinutes.replace(/\D/g, '')) || durationMinutes || 60);
    const parsedRate = Number(hourlyRateText.replace(/\D/g, '')) || 0;
    const ok = startTableTimer(liveTable.id, {
      mode,
      durationMinutes: mode === 'countdown' ? parsedMins : 0,
      hourlyRate: parsedRate,
    });
    if (ok) {
      onClose();
    }
  };

  const handleInsertChargeAndStop = () => {
    if (!metrics || metrics.estimatedCharge <= 0) return;
    if (liveTable.activeOrderId && draft.editingOrderId !== liveTable.activeOrderId) {
      loadOrderToDraft(liveTable.activeOrderId);
      notify(
        `Bill ${liveTable.name} dimuat. Klik "+ Custom" atau tambah sewa ${formatRupiah(
          metrics.estimatedCharge
        )} lalu akhiri timer.`,
        'info'
      );
      onClose();
      onInsertedToBill?.();
      return;
    }

    if (draft.tableId !== liveTable.id) {
      setDraftMeta({ orderType: 'Dine In', tableId: liveTable.id });
    }
    const labelName = `Sewa ${liveTable.name} (${formatDurationBadge(metrics.billableMinutes)})`;
    addCustomProductToCart(labelName, metrics.estimatedCharge, 1, 'Timer Meja');
    stopTableTimer(liveTable.id);
    onClose();
    onInsertedToBill?.();
  };

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center bg-slate-950/45 p-3 sm:p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white/95 border border-white/85 ring-1 ring-blue-200/50 shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-blue-200/50 flex items-center justify-between gap-3 bg-blue-50/40 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-500/12 border border-blue-200/60 text-[#1d5bd6] flex items-center justify-center shrink-0">
              <Timer className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-extrabold text-slate-900 truncate">
                {activeTimer ? `Timer ${liveTable.name}` : `Mulai Timer · ${liveTable.name}`}
              </h3>
              <p className="text-[11px] text-slate-500 truncate">
                {liveTable.area} · {liveTable.capacity} kursi
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-white/70 shrink-0"
            aria-label="Tutup modal timer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        {activeTimer && metrics ? (
          <div className="p-5 space-y-4 overflow-y-auto pos-scroll">
            {/* Live Clock Display */}
            <div
              className={`rounded-2xl border p-4 text-center space-y-1.5 ${
                metrics.isExpired
                  ? 'border-red-300/80 bg-red-50 text-red-900'
                  : metrics.isWarning
                  ? 'border-amber-300/80 bg-amber-50 text-amber-900'
                  : 'border-blue-200 bg-blue-50/60 text-slate-900'
              }`}
            >
              <div className="flex items-center justify-center gap-2">
                <span
                  className={`text-[11px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full ${
                    metrics.isExpired
                      ? 'bg-red-600 text-white animate-pulse'
                      : metrics.isWarning
                      ? 'bg-amber-500 text-white'
                      : 'bg-[#1d5bd6] text-white'
                  }`}
                >
                  {metrics.statusLabel}
                </span>
                <span className="text-xs font-semibold text-slate-600">
                  {metrics.mode === 'stopwatch'
                    ? 'Hitung Maju'
                    : `Paket ${metrics.durationLabel}`}
                </span>
              </div>

              <p className="text-3xl sm:text-4xl font-extrabold font-mono-num tracking-tight pt-1">
                {metrics.displayClock}
              </p>

              {(activeTimer.addedMinutes || 0) > 0 && (
                <p className="text-[11px] font-bold text-[#1d5bd6]">
                  Termasuk perpanjangan +{formatDurationBadge(activeTimer.addedMinutes || 0)}
                </p>
              )}

              {(activeTimer.hourlyRate || 0) > 0 && (
                <div className="pt-2 mt-2 border-t border-slate-200/70 flex items-center justify-between text-xs">
                  <span className="text-slate-600">
                    Tarif {formatRupiah(activeTimer.hourlyRate || 0)}/jam ({metrics.billableMinutes}{' '}
                    mnt)
                  </span>
                  <span className="font-extrabold font-mono-num text-[#1d5bd6]">
                    {formatRupiah(metrics.estimatedCharge)}
                  </span>
                </div>
              )}
            </div>

            {/* + Tambah Timer Section */}
            <div className="space-y-2.5">
              <p className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                <Plus className="w-4 h-4 text-[#1d5bd6]" />
                <span>Tambah Waktu (Perpanjang Timer)</span>
              </p>

              <div className="grid grid-cols-2 gap-2">
                {EXTEND_PRESETS.map((preset) => (
                  <button
                    key={preset.minutes}
                    type="button"
                    onClick={() => extendTableTimer(liveTable.id, preset.minutes)}
                    className="rounded-xl border border-blue-200/75 bg-blue-50/70 hover:bg-[#1d5bd6] hover:text-white hover:border-[#1d5bd6] text-[#1d5bd6] py-2.5 px-3 text-xs font-extrabold transition-colors min-h-[42px]"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  inputMode="numeric"
                  value={extendCustomMinutes}
                  onChange={(e) => setExtendCustomMinutes(e.target.value.replace(/\D/g, ''))}
                  placeholder="Menit"
                  className="w-24 rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-xs font-bold font-mono-num text-center focus:border-[#1d5bd6] focus:outline-none min-h-[40px]"
                />
                <span className="text-xs font-semibold text-slate-500">menit</span>
                <button
                  type="button"
                  onClick={() => {
                    const mins = Math.max(1, Number(extendCustomMinutes) || 0);
                    extendTableTimer(liveTable.id, mins);
                  }}
                  className="flex-1 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white py-2 px-3 text-xs font-bold min-h-[40px]"
                >
                  + Tambah Custom
                </button>
              </div>
            </div>

            {/* Stop / Bill Actions */}
            <div className="pt-2 border-t border-blue-200/50 space-y-2">
              {metrics.estimatedCharge > 0 && (
                <button
                  type="button"
                  onClick={handleInsertChargeAndStop}
                  className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 px-4 text-xs font-extrabold min-h-[42px]"
                >
                  <ReceiptText className="w-4 h-4" />
                  <span>
                    Masuk ke Bill ({formatRupiah(metrics.estimatedCharge)}) &amp; Stop Timer
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  stopTableTimer(liveTable.id);
                  onClose();
                }}
                className="w-full flex items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 py-2.5 px-4 text-xs font-extrabold min-h-[42px]"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Hentikan &amp; Reset Timer</span>
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleStart} className="p-5 space-y-4 overflow-y-auto pos-scroll">
            {/* Mode Switch */}
            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-blue-50/50 border border-blue-200/60">
              <button
                type="button"
                onClick={() => setMode('countdown')}
                className={`rounded-lg py-2 px-3 text-xs font-bold transition-colors ${
                  mode === 'countdown'
                    ? 'bg-white text-[#1d5bd6] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Paket Durasi (Mundur)
              </button>
              <button
                type="button"
                onClick={() => setMode('stopwatch')}
                className={`rounded-lg py-2 px-3 text-xs font-bold transition-colors ${
                  mode === 'stopwatch'
                    ? 'bg-white text-[#1d5bd6] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Open Time (Maju)
              </button>
            </div>

            {mode === 'countdown' ? (
              <div className="space-y-2.5">
                <label className="block text-xs font-bold text-slate-700">
                  Pilih Durasi Main / Sewa
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {PRESET_MINUTES.map((p) => {
                    const selected = Number(customMinutes) === p.minutes;
                    return (
                      <button
                        key={p.minutes}
                        type="button"
                        onClick={() => {
                          setDurationMinutes(p.minutes);
                          setCustomMinutes(String(p.minutes));
                        }}
                        className={`rounded-xl border py-2.5 px-2 text-xs font-bold transition-colors min-h-[40px] ${
                          selected
                            ? 'border-[#1d5bd6] bg-blue-50 text-[#1d5bd6] ring-1 ring-[#1d5bd6]/30'
                            : 'border-blue-200/60 bg-white text-slate-700 hover:border-[#1d5bd6] hover:bg-blue-50/40'
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <Clock className="w-4 h-4 text-slate-400 shrink-0" />
                  <span className="text-xs font-semibold text-slate-600 shrink-0">
                    Custom (menit):
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={customMinutes}
                    onChange={(e) => {
                      const clean = e.target.value.replace(/\D/g, '');
                      setCustomMinutes(clean);
                      if (clean) setDurationMinutes(Math.max(1, Number(clean)));
                    }}
                    placeholder="60"
                    className="flex-1 rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-xs font-bold font-mono-num focus:border-[#1d5bd6] focus:outline-none min-h-[38px]"
                  />
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-blue-200/75 bg-blue-50/50 p-3.5 text-xs text-slate-700 leading-relaxed">
                Mode <strong>Open Time</strong> menghitung waktu maju dari <code>00:00:00</code>{' '}
                tanpa batas awal. Cocok untuk tamu main lepas yang baru dihitung saat selesai.
              </div>
            )}

            {/* Optional Hourly Rate */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">
                Tarif per Jam (Opsional)
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={hourlyRateText}
                onChange={(e) => setHourlyRateText(formatThousandInput(e.target.value))}
                placeholder="Contoh: 40.000 (kosongkan jika pakai item menu)"
                className="w-full rounded-xl border border-blue-200/75 bg-white px-3 py-2.5 text-xs font-bold font-mono-num focus:border-[#1d5bd6] focus:outline-none min-h-[40px]"
              />
              <p className="text-[11px] text-slate-500">
                Jika diisi, estimasi biaya sewa tampil otomatis dan bisa langsung dimasukkan ke bill.
              </p>
            </div>

            <button
              type="submit"
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white py-3 px-4 text-sm font-extrabold shadow-xs transition-colors min-h-[44px]"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>Mulai Timer Sekarang</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
