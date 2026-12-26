import React, { useMemo, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Lock,
  LogOut,
  Package,
  PlayCircle,
  Printer,
  ShieldAlert,
  X,
} from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { Shift } from '../types/pos';
import { formatDateTime, formatRupiah } from '../utils/format';
import { AttendanceCaptureModal } from './AttendanceCaptureModal';
import { ShiftReportModal } from './ShiftReportModal';

function formatThousandInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  if (!digits) return '';
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export const ShiftView: React.FC = () => {
  const {
    state,
    currentUser,
    activeShift,
    openShift,
    closeShift,
    getUserTodayAttendance,
  } = usePOS();
  const canViewReports = currentUser?.permissions?.canViewReports !== false;
  const [openingCash, setOpeningCash] = useState('500.000');
  const [actualCash, setActualCash] = useState('');
  const [closeNote, setCloseNote] = useState('');
  const [attNote, setAttNote] = useState('');
  const [captureMode, setCaptureMode] = useState<'clock_in' | 'clock_out' | null>(null);
  const [previewPhoto, setPreviewPhoto] = useState<{ url: string; title: string } | null>(null);
  const [printAfterClose, setPrintAfterClose] = useState(true);
  const [inspectShift, setInspectShift] = useState<{
    shift: Shift;
    initialTab: 'products' | 'print';
  } | null>(null);
  const [shiftsLimit, setShiftsLimit] = useState(25);
  const [attendanceLimit, setAttendanceLimit] = useState(15);

  const todayKey = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
  }, []);

  const formatTimeOnly = (iso?: string) => {
    if (!iso) return '-';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '-';
    return new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  };

  const formatDuration = (startIso: string, endIso?: string) => {
    const start = new Date(startIso).getTime();
    const end = endIso ? new Date(endIso).getTime() : Date.now();
    if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return '-';
    const mins = Math.floor((end - start) / 60000);
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return hrs > 0 ? `${hrs}j ${remMins}m` : `${remMins}m`;
  };

  const myTodayAttendance = currentUser ? getUserTodayAttendance(currentUser.id) : undefined;
  const activeUsers = useMemo(
    () => state.users.filter((u) => u.active),
    [state.users]
  );
  const recentAttendance = useMemo(
    () =>
      [...state.attendanceRecords].sort(
        (a, b) => new Date(b.clockInAt).getTime() - new Date(a.clockInAt).getTime()
      ),
    [state.attendanceRecords]
  );
  const visibleShifts = useMemo(
    () => state.shifts.slice(0, shiftsLimit),
    [state.shifts, shiftsLimit]
  );
  const visibleAttendance = useMemo(
    () => recentAttendance.slice(0, attendanceLimit),
    [recentAttendance, attendanceLimit]
  );

  const otherOpenShifts = useMemo(
    () => state.shifts.filter((s) => s.status === 'open' && s.cashierId !== currentUser?.id),
    [state.shifts, currentUser?.id]
  );

  const handleOpenShift = (e: React.FormEvent) => {
    e.preventDefault();
    openShift(Number(openingCash.replace(/\D/g, '')) || 0);
  };

  const showDrawerInput = state.settings.showDrawerCountOnCloseShift !== false;
  const openOrdersCount = useMemo(
    () => state.orders.filter((o) => o.status === 'open').length,
    [state.orders]
  );
  const blockedByOpenOrders =
    Boolean(state.settings.preventCloseShiftWithOpenOrders) && openOrdersCount > 0;

  const handleCloseShift = (e: React.FormEvent) => {
    e.preventDefault();
    const num = showDrawerInput
      ? Number(actualCash.replace(/\D/g, '')) || 0
      : activeShift?.expectedCash || 0;
    const closed = closeShift(num, closeNote);
    if (closed) {
      setActualCash('');
      setCloseNote('');
      if (printAfterClose && canViewReports) {
        setInspectShift({ shift: closed, initialTab: 'print' });
      }
    }
  };

  const physicalVal = Number(actualCash.replace(/\D/g, '')) || 0;
  const previewVariance = activeShift ? physicalVal - activeShift.expectedCash : 0;

  return (
    <div className="flex-1 h-full overflow-y-auto pos-scroll bg-transparent p-4 sm:p-6 space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Shift Kasir, Absensi &amp; Laci Uang</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Catat absensi masuk/pulang kasir, serta mulai dan tutup shift masing-masing. Saat buka shift berhasil, aplikasi langsung kembali ke layar POS.
        </p>
      </div>

      {/* Cashier Attendance Card */}
      {currentUser && (
        <div className="bg-white/88 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              {myTodayAttendance?.clockInPhoto ? (
                <button
                  type="button"
                  onClick={() =>
                    setPreviewPhoto({
                      url: myTodayAttendance.clockInPhoto || '',
                      title: `Foto Absen Masuk · ${currentUser.name}`,
                    })
                  }
                  className="w-12 h-12 rounded-xl overflow-hidden border border-slate-200 shrink-0 hover:ring-2 hover:ring-[#1d5bd6]"
                  title="Lihat Foto Absen"
                >
                  <img
                    src={myTodayAttendance.clockInPhoto}
                    alt={currentUser.name}
                    decoding="async"
                    className="w-full h-full object-cover"
                  />
                </button>
              ) : (
                <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                  <ClipboardCheck className="w-6 h-6" />
                </div>
              )}
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-bold text-slate-900">
                    Absensi Kasir ({currentUser.name})
                  </h3>
                  {myTodayAttendance && !myTodayAttendance.clockOutAt ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                      Sedang Bertugas
                    </span>
                  ) : myTodayAttendance?.clockOutAt ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                      Sudah Pulang
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-bold text-amber-700">
                      Belum Absen Hari Ini
                    </span>
                  )}
                  {myTodayAttendance?.isLate ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-red-50 border border-red-200 px-2 py-0.5 text-[11px] font-bold text-red-700">
                      Terlambat {myTodayAttendance.lateMinutes || 0} mnt
                    </span>
                  ) : myTodayAttendance ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 border border-blue-200 px-2 py-0.5 text-[11px] font-bold text-[#1d5bd6]">
                      Tepat Waktu
                    </span>
                  ) : null}
                </div>
                <p className="text-xs text-slate-500 font-mono-num mt-0.5">
                  Tanggal {todayKey}
                  {myTodayAttendance
                    ? ` · ${
                        myTodayAttendance.shiftSessionName
                          ? `${myTodayAttendance.shiftSessionName} · `
                          : ''
                      }Masuk ${formatTimeOnly(myTodayAttendance.clockInAt)}${
                        myTodayAttendance.clockOutAt
                          ? ` → Pulang ${formatTimeOnly(
                              myTodayAttendance.clockOutAt
                            )} (${formatDuration(
                              myTodayAttendance.clockInAt,
                              myTodayAttendance.clockOutAt
                            )})`
                          : ` · Durasi ${formatDuration(myTodayAttendance.clockInAt)}`
                      }`
                    : ' · Klik Absen Masuk untuk ambil foto & pilih sesi shift'}
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              {(!myTodayAttendance || !myTodayAttendance.clockOutAt) && (
                <input
                  type="text"
                  value={attNote}
                  onChange={(e) => setAttNote(e.target.value)}
                  placeholder="Catatan absen (opsional)..."
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs min-h-[42px] sm:w-56 focus:border-[#1d5bd6] focus:outline-none"
                />
              )}

              {!myTodayAttendance ? (
                <button
                  type="button"
                  onClick={() => setCaptureMode('clock_in')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 text-xs font-bold min-h-[42px]"
                >
                  <Camera className="w-4 h-4" />
                  <span>Absen Masuk (Foto)</span>
                </button>
              ) : !myTodayAttendance.clockOutAt ? (
                <button
                  type="button"
                  onClick={() => setCaptureMode('clock_out')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white px-4 py-2.5 text-xs font-bold min-h-[42px]"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Absen Pulang</span>
                </button>
              ) : (
                <div className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-700 min-h-[42px]">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Absensi Hari Ini Selesai</span>
                </div>
              )}
            </div>
          </div>

          {/* Today's Team Status Summary */}
          <div className="pt-3 border-t border-blue-100/70">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400 mb-2">
              Status Kehadiran Tim Hari Ini
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {activeUsers.map((u) => {
                const rec = getUserTodayAttendance(u.id);
                return (
                  <div
                    key={u.id}
                    className="rounded-xl border border-white/85 ring-1 ring-blue-200/45 bg-white/80 px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {rec?.clockInPhoto && (
                        <img
                          src={rec.clockInPhoto}
                          alt={u.name}
                          loading="lazy"
                          decoding="async"
                          className="w-8 h-8 rounded-lg object-cover border border-slate-200 shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate">{u.name}</p>
                        <p className="text-[11px] text-slate-500 font-mono-num truncate">
                          {rec
                            ? rec.clockOutAt
                              ? `${formatTimeOnly(rec.clockInAt)}–${formatTimeOnly(rec.clockOutAt)}`
                              : `Masuk ${formatTimeOnly(rec.clockInAt)}${
                                  rec.isLate ? ` · Telat ${rec.lateMinutes || 0}m` : ''
                                }`
                            : 'Belum absen'}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-md shrink-0 ${
                        rec?.isLate && !rec.clockOutAt
                          ? 'bg-red-100 text-red-800'
                          : rec && !rec.clockOutAt
                          ? 'bg-emerald-100 text-emerald-800'
                          : rec?.clockOutAt
                          ? 'bg-slate-200 text-slate-700'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {rec && !rec.clockOutAt
                        ? rec.isLate
                          ? 'Terlambat'
                          : 'Bertugas'
                        : rec?.clockOutAt
                        ? 'Pulang'
                        : 'Belum'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Active Shift or Open Shift Form for Current Cashier */}
      {!activeShift ? (
        <div className="bg-white/88 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-6 max-w-xl">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-11 h-11 rounded-xl bg-blue-50/85 border border-blue-100 text-[#1d5bd6] flex items-center justify-center">
              <PlayCircle className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Buka Shift Baru ({currentUser?.name || 'Kasir'})
              </h3>
              <p className="text-xs text-slate-500">
                Masukkan jumlah uang modal awal di laci kasir sebelum menerima transaksi.
              </p>
            </div>
          </div>

          <form onSubmit={handleOpenShift} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Modal Awal Kas Laci
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={openingCash}
                onChange={(e) => setOpeningCash(formatThousandInput(e.target.value))}
                placeholder="500.000"
                className="w-full rounded-xl border border-blue-200/70 bg-white/90 px-4 py-3 text-lg font-extrabold font-mono-num focus:border-[#1d5bd6] focus:outline-none"
                required
              />
            </div>

            <button
              type="submit"
              className="w-full rounded-xl bg-gradient-to-r from-[#1d5bd6] to-[#1549b8] hover:from-[#1749b0] hover:to-[#113ea3] text-white font-bold py-3.5 text-sm transition-colors min-h-[48px] shadow-xs"
            >
              Mulai Buka Shift ({currentUser?.name || 'Kasir'})
            </button>
          </form>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Live Shift Metrics */}
          <div className="bg-white/88 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-emerald-700">Shift Anda Sedang Berjalan</p>
                <h3 className="text-base font-bold text-slate-900">{activeShift.cashierName}</h3>
                <p className="text-xs text-slate-500 font-mono-num">
                  Dibuka: {formatDateTime(activeShift.openedAt)}
                </p>
              </div>
              <Clock className="w-6 h-6 text-[#1d5bd6]" />
            </div>

            <div className="divide-y divide-slate-100 text-sm">
              <div className="py-2.5 flex justify-between">
                <span className="text-slate-600">Modal Awal Laci</span>
                <span className="font-mono-num font-bold">{formatRupiah(activeShift.openingCash)}</span>
              </div>
              {canViewReports ? (
                <>
                  <div className="py-2.5 flex justify-between">
                    <span className="text-slate-600">Penjualan Tunai ({activeShift.totalOrders} order)</span>
                    <span className="font-mono-num font-bold text-emerald-600">
                      +{formatRupiah(activeShift.cashSales)}
                    </span>
                  </div>
                  <div className="py-2.5 flex justify-between">
                    <span className="text-slate-600">Penjualan Non-Tunai (QRIS/Bank/EDC)</span>
                    <span className="font-mono-num font-bold text-[#1d5bd6]">
                      {formatRupiah(activeShift.nonCashSales)}
                    </span>
                  </div>
                  <div className="py-2.5 flex justify-between">
                    <span className="text-slate-600">Pengeluaran Kas Laci</span>
                    <span className="font-mono-num font-bold text-red-600">
                      -{formatRupiah(activeShift.cashExpenses)}
                    </span>
                  </div>
                  <div className="pt-3 flex justify-between text-base">
                    <span className="font-bold text-slate-900">Estimasi Uang Laci Seharusnya</span>
                    <span className="font-mono-num font-extrabold text-[#1d5bd6]">
                      {formatRupiah(activeShift.expectedCash)}
                    </span>
                  </div>
                </>
              ) : (
                <div className="py-3 text-xs text-slate-500">
                  Rincian laporan penjualan shift disembunyikan sesuai pengaturan akses user Anda.
                </div>
              )}
            </div>

            {canViewReports && (
              <div className="pt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setInspectShift({ shift: activeShift, initialTab: 'products' })}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 hover:border-[#1d5bd6] bg-slate-50 hover:bg-blue-50 py-2.5 px-3 text-xs font-bold text-slate-700 hover:text-[#1d5bd6] min-h-[40px]"
                >
                  <Package className="w-4 h-4" />
                  <span>Lihat Laporan Shift</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInspectShift({ shift: activeShift, initialTab: 'print' })}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 py-2.5 px-3 text-xs font-bold text-[#1d5bd6] min-h-[40px]"
                >
                  <Printer className="w-4 h-4" />
                  <span>Print Laporan Shift</span>
                </button>
              </div>
            )}
          </div>

          {/* Close Shift Form */}
          <form
            onSubmit={handleCloseShift}
            className="bg-white/88 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4"
          >
            <div className="flex items-center gap-2.5">
              <Lock className="w-5 h-5 text-red-600" />
              <h3 className="text-base font-bold text-slate-900">
                Tutup Shift {activeShift.cashierName}
              </h3>
            </div>

            {blockedByOpenOrders && (
              <div className="rounded-xl bg-red-50/85 border border-red-200 p-3 text-xs font-semibold text-red-700">
                Masih ada {openOrdersCount} order aktif/tersimpan. Selesaikan atau batalkan order tersebut sebelum menutup shift.
              </div>
            )}

            {showDrawerInput ? (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Jumlah Uang Fisik di Laci Kasir
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={actualCash}
                    onChange={(e) => setActualCash(formatThousandInput(e.target.value))}
                    placeholder={
                      canViewReports
                        ? formatThousandInput(String(Math.max(0, Math.round(activeShift.expectedCash))))
                        : '0'
                    }
                    className="w-full rounded-xl border border-blue-200/70 bg-white/90 px-4 py-3 text-lg font-extrabold font-mono-num focus:border-[#1d5bd6] focus:outline-none"
                    required
                  />
                </div>

                {canViewReports && actualCash !== '' && (
                  <div className="rounded-xl bg-slate-50/80 border border-blue-200/60 p-3.5 flex items-center justify-between text-sm">
                    <span className="text-slate-600 font-medium">Selisih (Variance)</span>
                    <span
                      className={`font-mono-num font-extrabold ${
                        previewVariance === 0
                          ? 'text-emerald-600'
                          : previewVariance > 0
                          ? 'text-blue-600'
                          : 'text-red-600'
                      }`}
                    >
                      {previewVariance > 0 ? `+${formatRupiah(previewVariance)}` : formatRupiah(previewVariance)}
                    </span>
                  </div>
                )}
              </>
            ) : (
              <div className="rounded-xl bg-slate-50/80 border border-blue-200/60 p-3.5 text-xs text-slate-600">
                Input hitung uang fisik laci dinonaktifkan di Setting.
                {canViewReports
                  ? ` Kas fisik dicatat otomatis sesuai estimasi kas sistem (${formatRupiah(activeShift.expectedCash)}).`
                  : ' Kas fisik dicatat otomatis sesuai estimasi kas sistem.'}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Catatan Tutup Shift (Opsional)
              </label>
              <input
                type="text"
                value={closeNote}
                onChange={(e) => setCloseNote(e.target.value)}
                placeholder="Misal: Setor ke brankas / aman"
                className="w-full rounded-xl border border-blue-200/70 bg-white/75 px-3.5 py-2.5 text-sm focus:border-[#1d5bd6] focus:outline-none"
              />
            </div>

            {canViewReports && (
              <label className="flex items-center gap-2.5 rounded-xl border border-blue-200/60 bg-white/55 px-3.5 py-2.5 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={printAfterClose}
                  onChange={(e) => setPrintAfterClose(e.target.checked)}
                  className="w-4 h-4 accent-[#1d5bd6]"
                />
                <span>Tampilkan &amp; Print Laporan Shift Panjang saat akhiri shift</span>
              </label>
            )}

            <button
              type="submit"
              disabled={blockedByOpenOrders}
              className="w-full rounded-xl bg-red-600 hover:bg-red-700 active:scale-[0.99] disabled:opacity-50 text-white font-bold py-3.5 text-sm shadow-sm transition min-h-[48px]"
            >
              Tutup Shift &amp; Simpan Laporan
            </button>
          </form>
        </div>
      )}

      {/* Other Cashiers' Active Shifts (Read-Only / Locked) */}
      {otherOpenShifts.length > 0 && (
        <div className="rounded-2xl border border-amber-200/85 bg-amber-50/85 p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-amber-900">
            <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
            <h3 className="text-xs sm:text-sm font-bold">
              Shift Kasir Lain yang Masih Aktif ({otherOpenShifts.length})
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {otherOpenShifts.map((os) => (
              <div
                key={os.id}
                className="rounded-xl bg-white/85 border border-amber-200/80 px-3.5 py-2.5 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 truncate">{os.cashierName}</p>
                  <p className="text-[11px] text-slate-500 font-mono-num">
                    Dibuka {formatDateTime(os.openedAt)} · {os.totalOrders} order
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 text-amber-800 px-2 py-0.5 text-[10px] font-bold shrink-0">
                  <Lock className="w-3 h-3" />
                  Terkunci
                </span>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-amber-800">
            Shift hanya dapat ditutup oleh kasir yang membukanya. Jika Anda kasir berbeda, silakan buka shift baru Anda di atas.
          </p>
        </div>
      )}

      {/* Closed & Active Shifts History */}
      {canViewReports && (
      <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-blue-200/60 bg-blue-50/40">
          <h3 className="text-sm font-bold text-slate-900">Riwayat Shift</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-blue-200/60 bg-blue-50 text-xs font-semibold text-slate-500">
                <th className="py-3 px-4">Kasir &amp; Waktu</th>
                <th className="py-3 px-4 text-right">Modal Awal</th>
                <th className="py-3 px-4 text-right">Tunai</th>
                <th className="py-3 px-4 text-right">Non-Tunai</th>
                <th className="py-3 px-4 text-right">Kas Seharusnya</th>
                <th className="py-3 px-4 text-right">Kas Fisik</th>
                <th className="py-3 px-4 text-right">Selisih</th>
                <th className="py-3 px-4 text-right">Laporan &amp; Print</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-blue-100/70">
              {visibleShifts.map((sh) => (
                <tr key={sh.id} className="hover:bg-blue-50/45">
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2">
                      <p className="font-semibold text-slate-900">{sh.cashierName}</p>
                      {sh.status === 'open' && (
                        <span className="inline-flex items-center rounded-md bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                          Aktif
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 font-mono-num">
                      {formatDateTime(sh.openedAt)}
                      {sh.closedAt ? ` → ${formatDateTime(sh.closedAt)}` : ' (Sedang berjalan)'}
                    </p>
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num">{formatRupiah(sh.openingCash)}</td>
                  <td className="py-3 px-4 text-right font-mono-num text-emerald-700">
                    {formatRupiah(sh.cashSales)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num text-[#1d5bd6]">
                    {formatRupiah(sh.nonCashSales)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num font-semibold">
                    {formatRupiah(sh.expectedCash)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num">
                    {sh.actualCash !== undefined ? formatRupiah(sh.actualCash) : '-'}
                  </td>
                  <td
                    className={`py-3 px-4 text-right font-mono-num font-bold ${
                      (sh.variance || 0) < 0 ? 'text-red-600' : 'text-emerald-600'
                    }`}
                  >
                    {sh.variance !== undefined ? formatRupiah(sh.variance) : '-'}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setInspectShift({ shift: sh, initialTab: 'products' })}
                        className="inline-flex items-center gap-1 rounded-lg border border-blue-200/70 bg-white/80 hover:border-[#1d5bd6] px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:text-[#1d5bd6]"
                      >
                        <Package className="w-3.5 h-3.5" />
                        <span>Laporan</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setInspectShift({ shift: sh, initialTab: 'print' })}
                        className="inline-flex items-center gap-1 rounded-lg bg-blue-50/85 border border-blue-200 hover:bg-blue-100 px-2.5 py-1.5 text-xs font-bold text-[#1d5bd6]"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Print</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {state.shifts.length > visibleShifts.length && (
          <div className="px-4 py-3 border-t border-blue-100/80 bg-blue-50/40 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-500 font-medium">
              Menampilkan {visibleShifts.length} dari {state.shifts.length} riwayat shift
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShiftsLimit((n) => n + 25)}
                className="rounded-xl border border-blue-200 bg-white hover:bg-blue-50 px-3 py-1.5 font-bold text-[#1d5bd6]"
              >
                Muat +25 Shift Lagi
              </button>
              <button
                type="button"
                onClick={() => setShiftsLimit(state.shifts.length)}
                className="rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 font-semibold text-slate-700"
              >
                Tampilkan Semua
              </button>
            </div>
          </div>
        )}
      </div>
      )}

      {/* Attendance Log History */}
      <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-blue-200/60 bg-blue-50/40 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">Riwayat Absensi Kasir Terbaru</h3>
          <span className="text-xs font-mono-num text-slate-500">
            {recentAttendance.length} catatan
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-blue-200/60 bg-blue-50 font-semibold text-slate-500">
                <th className="py-3 px-4">Tanggal</th>
                <th className="py-3 px-4">Foto</th>
                <th className="py-3 px-4">Nama &amp; Role</th>
                <th className="py-3 px-4">Sesi Shift</th>
                <th className="py-3 px-4">Masuk</th>
                <th className="py-3 px-4">Pulang</th>
                <th className="py-3 px-4">Durasi</th>
                <th className="py-3 px-4">Ketepatan Waktu</th>
                <th className="py-3 px-4">Catatan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-blue-100/70">
              {recentAttendance.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500">
                    Belum ada catatan absensi kasir.
                  </td>
                </tr>
              ) : (
                visibleAttendance.map((r) => (
                  <tr key={r.id} className="hover:bg-blue-50/45">
                    <td className="py-2.5 px-4 font-mono-num text-slate-700">{r.dateKey}</td>
                    <td className="py-2.5 px-4">
                      {r.clockInPhoto ? (
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewPhoto({
                              url: r.clockInPhoto || '',
                              title: `${r.userName} · ${r.dateKey} (${formatTimeOnly(r.clockInAt)})`,
                            })
                          }
                          className="w-9 h-9 rounded-lg overflow-hidden border border-slate-200 hover:ring-2 hover:ring-[#1d5bd6]"
                          title="Lihat foto absensi"
                        >
                          <img
                            src={r.clockInPhoto}
                            alt={r.userName}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover"
                          />
                        </button>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4">
                      <span className="font-bold text-slate-900">{r.userName}</span>{' '}
                      <span className="text-[11px] uppercase text-slate-500">({r.userRole})</span>
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">
                      {r.shiftSessionName ? (
                        <div>
                          <p className="font-semibold text-slate-800">{r.shiftSessionName}</p>
                          {r.scheduledStartTime && (
                            <p className="text-[10px] font-mono-num text-slate-500">
                              Jadwal {r.scheduledStartTime}–{r.scheduledEndTime || ''}
                            </p>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-mono-num font-semibold text-emerald-700">
                      {formatTimeOnly(r.clockInAt)}
                    </td>
                    <td className="py-2.5 px-4 font-mono-num text-slate-700">
                      {formatTimeOnly(r.clockOutAt)}
                    </td>
                    <td className="py-2.5 px-4 font-mono-num text-slate-700">
                      {formatDuration(r.clockInAt, r.clockOutAt)}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="flex flex-wrap items-center gap-1">
                        {r.isLate ? (
                          <span className="inline-flex rounded-md bg-red-50 border border-red-200 px-2 py-0.5 text-[11px] font-bold text-red-700">
                            Terlambat {r.lateMinutes || 0}m
                          </span>
                        ) : (
                          <span className="inline-flex rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                            Tepat Waktu
                          </span>
                        )}
                        {r.clockOutAt && (
                          <span className="inline-flex rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                            Pulang
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">{r.notes || '-'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {recentAttendance.length > visibleAttendance.length && (
          <div className="px-4 py-3 border-t border-blue-100/80 bg-blue-50/40 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-500 font-medium">
              Menampilkan {visibleAttendance.length} dari {recentAttendance.length} catatan absensi
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAttendanceLimit((n) => n + 20)}
                className="rounded-xl border border-blue-200 bg-white hover:bg-blue-50 px-3 py-1.5 font-bold text-[#1d5bd6]"
              >
                Muat +20 Absensi Lagi
              </button>
              <button
                type="button"
                onClick={() => setAttendanceLimit(recentAttendance.length)}
                className="rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 font-semibold text-slate-700"
              >
                Tampilkan Semua
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Shift Product Breakdown & Long Print Modal */}
      {inspectShift && (
        <ShiftReportModal
          shift={inspectShift.shift}
          initialTab={inspectShift.initialTab}
          onClose={() => setInspectShift(null)}
        />
      )}

      {/* Photo + Shift Session Attendance Capture Modal */}
      <AttendanceCaptureModal
        open={Boolean(captureMode && currentUser)}
        mode={captureMode || 'clock_in'}
        user={currentUser || null}
        initialNotes={attNote}
        onClose={() => setCaptureMode(null)}
        onComplete={() => setAttNote('')}
      />

      {/* Attendance Photo Zoom Modal */}
      {previewPhoto && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
          onClick={() => setPreviewPhoto(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white/95 border border-white/90 ring-1 ring-blue-200/50 overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-blue-100/70 bg-white/40 flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-800 truncate">{previewPhoto.title}</p>
              <button
                type="button"
                onClick={() => setPreviewPhoto(null)}
                className="p-1 rounded-lg text-slate-400 hover:bg-white/70"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img src={previewPhoto.url} alt={previewPhoto.title} className="w-full max-h-[70vh] object-contain bg-slate-900" />
          </div>
        </div>
      )}
    </div>
  );
};
