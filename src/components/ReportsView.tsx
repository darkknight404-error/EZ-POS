import React, { useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Clock,
  Download,
  FileText,
  Loader2,
  Lock,
  Package,
  Printer,
  Search,
  User,
} from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { Shift } from '../types/pos';
import { buildEscPosSalesSummary, useBluetoothPrinter } from '../utils/bluetoothPrinter';
import { formatDateTime, formatRupiah } from '../utils/format';
import { dispatchBytesToSlot, resolvePrinterSlotConfig } from '../utils/printerDispatcher';
import {
  buildSalesSummaryExcelRows,
  buildSalesSummaryReport,
  downloadSalesSummaryPDF,
  SalesSummaryMode,
} from '../utils/salesSummaryReport';
import { computeShiftReportData, exportShiftReportXlsx } from '../utils/shiftReportData';
import { SalesSummarySheet } from './SalesSummarySheet';
import { ShiftDetailPanel } from './ShiftDetailPanel';
import { ShiftReportModal } from './ShiftReportModal';
import { StockCardReport } from './StockCardReport';

type ReportTab = 'summary' | 'shifts' | 'stock' | 'logs';

function toInputDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const ReportsView: React.FC = () => {
  const { state, currentUser, notify, triggerPrinterAlert } = usePOS();
  const bt = useBluetoothPrinter();
  const canViewReports = currentUser?.permissions?.canViewReports !== false;
  const [tab, setTab] = useState<ReportTab>('summary');
  const [printingSummary, setPrintingSummary] = useState(false);

  const mainSlot = useMemo(
    () => resolvePrinterSlotConfig(state.settings, 'main', state.printerAreas),
    [state.settings, state.printerAreas]
  );

  const today = toInputDate(new Date());
  const weekAgo = toInputDate(new Date(Date.now() - 6 * 24 * 3600 * 1000));
  const [startDate, setStartDate] = useState(weekAgo);
  const [endDate, setEndDate] = useState(today);
  const [summaryMode, setSummaryMode] = useState<SalesSummaryMode>('detail');
  const [shiftMode, setShiftMode] = useState<SalesSummaryMode>('detail');
  const [shiftSearch, setShiftSearch] = useState('');
  const [selectedShiftId, setSelectedShiftId] = useState<string>(() => state.shifts[0]?.id || '');
  const [logSearch, setLogSearch] = useState('');
  const [logCategory, setLogCategory] = useState<string>('all');
  const [inspectShift, setInspectShift] = useState<{
    shift: Shift;
    initialTab: 'products' | 'print';
  } | null>(null);

  const startMs = useMemo(() => new Date(`${startDate}T00:00:00`).getTime(), [startDate]);
  const endMs = useMemo(() => new Date(`${endDate}T23:59:59`).getTime(), [endDate]);

  const paidOrders = useMemo(() => {
    return state.orders.filter((o) => {
      if (o.status !== 'paid') return false;
      const t = new Date(o.paidAt || o.createdAt).getTime();
      return t >= startMs && t <= endMs;
    });
  }, [state.orders, startMs, endMs]);

  const voidedOrders = useMemo(() => {
    return state.orders.filter((o) => {
      if (o.status !== 'voided') return false;
      const t = new Date(o.updatedAt || o.createdAt).getTime();
      return t >= startMs && t <= endMs;
    });
  }, [state.orders, startMs, endMs]);

  const voidedCount = voidedOrders.length;

  const periodExpenses = useMemo(() => {
    return state.expenses.filter((ex) => {
      const t = new Date(ex.createdAt).getTime();
      return t >= startMs && t <= endMs;
    });
  }, [state.expenses, startMs, endMs]);

  const summaryData = useMemo(() => {
    return buildSalesSummaryReport({
      outletName: state.settings.outletName,
      startDate,
      endDate,
      paidOrders,
      voidedOrders,
      products: state.products,
      priceCategories: state.settings.priceCategories,
      expenses: periodExpenses,
    });
  }, [
    state.settings.outletName,
    startDate,
    endDate,
    paidOrders,
    voidedOrders,
    state.products,
    state.settings.priceCategories,
    periodExpenses,
  ]);

  const metrics = useMemo(() => {
    const grossProfit = summaryData.totalAkhir - summaryData.totalHpp;
    const netProfit = grossProfit - summaryData.totalExpenses;
    return {
      grossSales: summaryData.totalPenjualan,
      totalDiscount: summaryData.totalDiskon,
      totalTaxService: summaryData.totalBiayaLayanan + summaryData.totalPajak,
      netSales: summaryData.totalAkhir,
      totalHpp: summaryData.totalHpp,
      grossProfit,
      totalExpenses: summaryData.totalExpenses,
      netProfit,
      avgOrder: Math.round(summaryData.rataRataTagihanPerInv),
    };
  }, [summaryData]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return state.logs.filter((lg) => {
      if (logCategory !== 'all' && lg.category !== logCategory) return false;
      if (!q) return true;
      return (
        lg.action.toLowerCase().includes(q) ||
        lg.detail.toLowerCase().includes(q) ||
        lg.userName.toLowerCase().includes(q)
      );
    });
  }, [state.logs, logCategory, logSearch]);

  const filteredShifts = useMemo(() => {
    const q = shiftSearch.trim().toLowerCase();
    if (!q) return state.shifts;
    return state.shifts.filter((sh) => sh.cashierName.toLowerCase().includes(q));
  }, [state.shifts, shiftSearch]);

  const selectedShift = useMemo(
    () => filteredShifts.find((sh) => sh.id === selectedShiftId) || filteredShifts[0] || null,
    [filteredShifts, selectedShiftId]
  );

  const selectedShiftData = useMemo(() => {
    if (!selectedShift) return null;
    return computeShiftReportData({
      shift: selectedShift,
      orders: state.orders,
      expenses: state.expenses,
      products: state.products,
      outletName: state.settings.outletName,
      priceCategories: state.settings.priceCategories,
    });
  }, [
    selectedShift,
    state.orders,
    state.expenses,
    state.products,
    state.settings.outletName,
    state.settings.priceCategories,
  ]);

  const handleDownloadPdf = async () => {
    await downloadSalesSummaryPDF(summaryData, { mode: summaryMode });
    notify('PDF Ringkasan Penjualan berhasil diunduh.', 'success');
  };

  const handlePrintSummary = async () => {
    setPrintingSummary(true);
    try {
      const paperSize = mainSlot.paperSize || '58mm';
      const bytes = buildEscPosSalesSummary(summaryData, state.settings, summaryMode, paperSize, {
        ...bt.prefs,
        paperSize,
        autoCut: mainSlot.autoCut !== false,
        autoDisconnectAfterPrint: Boolean(mainSlot.disconnectAfterPrint),
      });
      const res = await dispatchBytesToSlot(mainSlot, bytes, 'Ringkasan Penjualan');
      notify(res.message, res.ok ? 'success' : res.noPrinterConnected ? 'info' : 'error');
      if (!res.ok && !res.noPrinterConnected) {
        triggerPrinterAlert(res.message);
      }
    } finally {
      setPrintingSummary(false);
    }
  };

  const handleExportXlsx = async () => {
    const XLSX = await import('xlsx');
    const summaryRows = buildSalesSummaryExcelRows(summaryData, summaryMode);

    const header = [
      'No Order',
      'Tanggal',
      'Tipe',
      'Meja',
      'Pelanggan',
      'Kasir',
      'Subtotal',
      'Diskon',
      'Pajak+Service',
      'Total',
      'Metode Bayar',
    ];
    const rows = paidOrders.map((o) => [
      o.orderNumber,
      formatDateTime(o.paidAt || o.createdAt),
      o.orderType,
      o.tableName || '-',
      o.customerName || '-',
      o.cashierName,
      o.subtotal,
      (o.discountAmount || 0) + (o.pointsDiscountAmount || 0),
      o.taxAmount + o.serviceAmount,
      o.total,
      o.paymentMethod || '-',
    ]);

    const wb = XLSX.utils.book_new();
    const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
    wsSummary['!cols'] = [{ wch: 36 }, { wch: 18 }, { wch: 10 }, { wch: 18 }];
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Ringkasan Penjualan');

    const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
    ws['!cols'] = [
      { wch: 18 },
      { wch: 20 },
      { wch: 14 },
      { wch: 14 },
      { wch: 22 },
      { wch: 16 },
      { wch: 14 },
      { wch: 12 },
      { wch: 14 },
      { wch: 16 },
      { wch: 16 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'Detail Transaksi');
    XLSX.writeFile(wb, `Laporan-EZPOS-${startDate}_${endDate}.xlsx`);
    notify('File Excel (.xlsx) laporan penjualan diunduh.', 'success');
  };

  if (!canViewReports) {
    return (
      <div className="flex-1 h-full flex items-center justify-center bg-transparent p-6">
        <div className="max-w-sm bg-white/65 backdrop-blur-xl rounded-2xl border border-white/85 ring-1 ring-blue-200/45 shadow-[0_8px_30px_rgba(29,91,214,0.06)] p-6 text-center space-y-2.5">
          <div className="w-12 h-12 rounded-2xl bg-white/75 border border-blue-100 text-slate-500 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-slate-900">Laporan Penjualan Disembunyikan</h3>
          <p className="text-xs text-slate-500 leading-relaxed">
            Akses menu Laporan Penjualan dinonaktifkan pada pengaturan pengguna Anda. Hubungi Owner
            jika membutuhkan akses ini.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 h-full overflow-y-auto pos-scroll bg-transparent p-4 sm:p-6 space-y-5">
      {/* Header & Tabs */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Laporan Operasional &amp; Audit</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Ringkasan omzet periode, rekap shift kasir, dan jejak log aktivitas sistem.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-white/85 border border-white/90 ring-1 ring-blue-200/45 rounded-xl self-start">
          {(
            [
              { id: 'summary', label: 'Ringkasan Penjualan', icon: BarChart3 },
              { id: 'shifts', label: 'Laporan Per Shift', icon: Clock },
              { id: 'stock', label: 'Kartu Stok', icon: Package },
              { id: 'logs', label: 'Log Aktivitas', icon: Activity },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors min-h-[38px] ${
                  tab === t.id
                    ? 'bg-gradient-to-r from-[#1d5bd6] to-[#1549b8] text-white shadow-xs'
                    : 'text-slate-600 hover:bg-blue-50/70 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {tab === 'stock' && (
        <StockCardReport
          startDate={startDate}
          endDate={endDate}
          onChangeStartDate={setStartDate}
          onChangeEndDate={setEndDate}
        />
      )}

      {tab === 'summary' && (
        <div className="space-y-5">
          {/* Period Controls */}
          <div className="bg-white/88 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Dari Tanggal
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="rounded-xl border border-blue-200/70 bg-white/90 px-3 py-2 text-sm font-mono-num focus:border-[#1d5bd6] focus:outline-none min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Sampai Tanggal
                </label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="rounded-xl border border-blue-200/70 bg-white/90 px-3 py-2 text-sm font-mono-num focus:border-[#1d5bd6] focus:outline-none min-h-[42px]"
                />
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setStartDate(today);
                    setEndDate(today);
                  }}
                  className="rounded-xl border border-blue-200/70 bg-white/85 hover:bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-[#1d5bd6] min-h-[42px]"
                >
                  Hari Ini
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStartDate(weekAgo);
                    setEndDate(today);
                  }}
                  className="rounded-xl border border-blue-200/70 bg-white/85 hover:bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-[#1d5bd6] min-h-[42px]"
                >
                  7 Hari
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 border border-blue-200/60 rounded-xl">
                <button
                  type="button"
                  onClick={() => setSummaryMode('detail')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    summaryMode === 'detail'
                      ? 'bg-[#1d5bd6] text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Detail
                </button>
                <button
                  type="button"
                  onClick={() => setSummaryMode('ringkas')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    summaryMode === 'ringkas'
                      ? 'bg-[#1d5bd6] text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Ringkas
                </button>
              </div>
              <button
                type="button"
                onClick={() => void handleDownloadPdf()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200/70 hover:border-[#1d5bd6] bg-white/85 hover:bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 min-h-[42px]"
              >
                <FileText className="w-4 h-4 text-[#1d5bd6]" />
                <span>Download PDF</span>
              </button>
              <button
                type="button"
                onClick={() => void handleExportXlsx()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200/70 hover:border-[#1d5bd6] bg-white/85 hover:bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 min-h-[42px]"
              >
                <Download className="w-4 h-4 text-emerald-600" />
                <span>Export Excel (.xlsx)</span>
              </button>
              <button
                type="button"
                disabled={printingSummary}
                onClick={() => void handlePrintSummary()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#1d5bd6] to-[#1549b8] hover:from-[#1749b0] hover:to-[#113ea3] px-3.5 py-2 text-xs font-bold text-white min-h-[42px] shadow-xs disabled:opacity-60"
              >
                {printingSummary ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Printer className="w-4 h-4" />
                )}
                <span>{printingSummary ? 'Mencetak...' : 'Cetak'}</span>
              </button>
            </div>
          </div>

          {/* KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white/88 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4">
              <p className="text-xs font-semibold text-slate-500">Omzet Bersih (Net Sales)</p>
              <p className="text-xl font-extrabold font-mono-num text-[#1d5bd6] mt-1">
                {formatRupiah(metrics.netSales)}
              </p>
              <p className="text-[11px] text-slate-500 mt-1 font-mono-num">
                {paidOrders.length} transaksi lunas · {voidedCount} batal
              </p>
            </div>

            <div className="bg-white/88 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4">
              <p className="text-xs font-semibold text-slate-500">Penjualan Kotor &amp; Diskon</p>
              <p className="text-xl font-extrabold font-mono-num text-slate-900 mt-1">
                {formatRupiah(metrics.grossSales)}
              </p>
              <p className="text-[11px] text-slate-500 mt-1 font-mono-num">
                Diskon {formatRupiah(metrics.totalDiscount)} · Tax/Svc{' '}
                {formatRupiah(metrics.totalTaxService)}
              </p>
            </div>

            <div className="bg-white/88 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4">
              <p className="text-xs font-semibold text-slate-500">Estimasi Laba Kotor</p>
              <p className="text-xl font-extrabold font-mono-num text-emerald-700 mt-1">
                {formatRupiah(metrics.grossProfit)}
              </p>
              <p className="text-[11px] text-slate-500 mt-1 font-mono-num">
                HPP {formatRupiah(metrics.totalHpp)} · Avg {formatRupiah(metrics.avgOrder)}
              </p>
            </div>

            <div className="bg-white/88 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4">
              <p className="text-xs font-semibold text-slate-500">Laba Bersih Operasional</p>
              <p
                className={`text-xl font-extrabold font-mono-num mt-1 ${
                  metrics.netProfit >= 0 ? 'text-slate-900' : 'text-red-600'
                }`}
              >
                {formatRupiah(metrics.netProfit)}
              </p>
              <p className="text-[11px] text-slate-500 mt-1 font-mono-num">
                Biaya/Pengeluaran {formatRupiah(metrics.totalExpenses)}
              </p>
            </div>
          </div>

          {/* Structured Ringkasan Penjualan Sheet (Sesuai Format Laporan Resmi, Tanpa Tip) */}
          <SalesSummarySheet data={summaryData} mode={summaryMode} />
        </div>
      )}

      {tab === 'shifts' && (
        <div className="flex flex-col lg:flex-row gap-4 items-start">
          {/* Left Pane: Shift List */}
          <div className="w-full lg:w-[340px] xl:w-[370px] shrink-0 bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm overflow-hidden">
            <div className="p-3 border-b border-blue-100/80 bg-white">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={shiftSearch}
                  onChange={(e) => setShiftSearch(e.target.value)}
                  placeholder="Cari nama kasir shift..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/75 pl-9 pr-3 py-2 text-xs sm:text-sm focus:border-[#1d5bd6] focus:bg-white focus:outline-none min-h-[38px]"
                />
              </div>
            </div>

            <div className="max-h-[420px] lg:max-h-[calc(100vh-230px)] overflow-y-auto pos-scroll p-2.5 space-y-2">
              {filteredShifts.length === 0 ? (
                <p className="p-8 text-center text-xs text-slate-500">
                  Belum ada sesi shift tercatat.
                </p>
              ) : (
                filteredShifts.map((sh) => {
                  const active = selectedShift?.id === sh.id;
                  const varVal = sh.variance ?? 0;
                  return (
                    <button
                      key={sh.id}
                      type="button"
                      onClick={() => setSelectedShiftId(sh.id)}
                      className={`w-full text-left rounded-xl border p-3 transition-all ${
                        active
                          ? 'border-[#1d5bd6] ring-1 ring-[#1d5bd6]/35 bg-blue-50/45 shadow-xs'
                          : 'border-slate-200/90 bg-white hover:border-blue-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="font-bold text-xs sm:text-sm text-slate-900 truncate">
                            {sh.cashierName}
                          </span>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                            sh.status === 'open'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {sh.status === 'open' ? 'Aktif' : 'Selesai'}
                        </span>
                      </div>

                      <p className="text-[11px] font-mono-num text-slate-500 mt-1">
                        {formatDateTime(sh.openedAt)}
                        {sh.closedAt ? ` → ${formatDateTime(sh.closedAt)}` : ''}
                      </p>

                      <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                        <span className="text-slate-500 font-mono-num">
                          {sh.totalOrders} order · Tunai {formatRupiah(sh.cashSales)}
                        </span>
                        <span
                          className={`font-mono-num font-bold ${
                            sh.variance === undefined
                              ? 'text-slate-500'
                              : varVal === 0
                              ? 'text-emerald-700'
                              : varVal > 0
                              ? 'text-[#1d5bd6]'
                              : 'text-red-600'
                          }`}
                        >
                          {sh.variance !== undefined
                            ? varVal > 0
                              ? `+${formatRupiah(varVal)}`
                              : formatRupiah(varVal)
                            : 'Aktif'}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Pane: Full Shift Ringkasan Penjualan & Cash Summary */}
          <div className="flex-1 min-w-0 w-full">
            {selectedShift && selectedShiftData ? (
              <ShiftDetailPanel
                shift={selectedShift}
                shiftData={selectedShiftData}
                mode={shiftMode}
                onModeChange={setShiftMode}
                onExportExcel={() => {
                  void exportShiftReportXlsx({
                    shift: selectedShift,
                    shiftData: selectedShiftData,
                    outletName: state.settings.outletName,
                    mode: shiftMode,
                  }).then(() => notify('Laporan shift (.xlsx) berhasil diunduh.', 'success'));
                }}
                onPrintShift={() =>
                  setInspectShift({ shift: selectedShift, initialTab: 'print' })
                }
              />
            ) : (
              <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-12 text-center">
                <Clock className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                <p className="text-sm font-bold text-slate-700">Belum ada shift dipilih</p>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'logs' && (
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Cari aksi, detail, atau user..."
                className="w-full rounded-xl border border-white/90 ring-1 ring-blue-200/50 bg-white/88 pl-10 pr-4 py-2.5 text-sm focus:border-[#1d5bd6] focus:bg-white focus:outline-none min-h-[44px]"
              />
            </div>
            <select
              value={logCategory}
              onChange={(e) => setLogCategory(e.target.value)}
              className="rounded-xl border border-white/90 ring-1 ring-blue-200/50 bg-white/88 px-3.5 py-2.5 text-sm font-medium focus:border-[#1d5bd6] focus:outline-none min-h-[44px]"
            >
              <option value="all">Semua Kategori Log</option>
              <option value="auth">Auth &amp; PIN</option>
              <option value="order">Order &amp; Pembayaran</option>
              <option value="shift">Shift Kasir</option>
              <option value="security">Keamanan &amp; Persetujuan</option>
              <option value="inventory">Produk &amp; Stok</option>
              <option value="finance">Keuangan &amp; Zakat</option>
              <option value="settings">Pengaturan</option>
            </select>
          </div>

          <div className="bg-white/88 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm overflow-hidden">
            <div className="divide-y divide-blue-100/70">
              {filteredLogs.length === 0 ? (
                <p className="p-8 text-center text-xs text-slate-500">
                  Belum ada catatan aktivitas yang cocok.
                </p>
              ) : (
                filteredLogs.slice(0, 150).map((lg) => (
                  <div
                    key={lg.id}
                    className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <p className="font-bold text-slate-900">
                        {lg.action}{' '}
                        <span className="font-normal text-slate-500">· {lg.userName}</span>
                      </p>
                      <p className="text-slate-600 mt-0.5">{lg.detail}</p>
                    </div>
                    <div className="text-left sm:text-right shrink-0">
                      <p className="font-mono-num text-slate-500">{formatDateTime(lg.timestamp)}</p>
                      <p className="text-[11px] font-semibold text-[#1d5bd6] uppercase">
                        {lg.category}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {inspectShift && (
        <ShiftReportModal
          shift={inspectShift.shift}
          initialTab={inspectShift.initialTab}
          onClose={() => setInspectShift(null)}
        />
      )}
    </div>
  );
};
