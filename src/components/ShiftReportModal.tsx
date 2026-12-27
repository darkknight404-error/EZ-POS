import React, { useMemo, useState } from 'react';
import {
  Clock,
  FileSpreadsheet,
  Loader2,
  Package,
  Printer,
  Receipt,
  X,
} from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { Shift } from '../types/pos';
import { buildEscPosShiftReport, useBluetoothPrinter } from '../utils/bluetoothPrinter';
import { formatDateTime, formatRupiah } from '../utils/format';
import { dispatchBytesToSlot, resolvePrinterSlotConfig } from '../utils/printerDispatcher';
import { SalesSummaryMode } from '../utils/salesSummaryReport';
import { computeShiftReportData, exportShiftReportXlsx } from '../utils/shiftReportData';
import { ShiftDetailPanel } from './ShiftDetailPanel';

interface ShiftReportModalProps {
  shift: Shift | null;
  initialTab?: 'products' | 'print';
  onClose: () => void;
}

export const ShiftReportModal: React.FC<ShiftReportModalProps> = ({
  shift,
  initialTab = 'products',
  onClose,
}) => {
  const { state, notify, triggerPrinterAlert } = usePOS();
  const bt = useBluetoothPrinter();
  const [activeTab, setActiveTab] = useState<'products' | 'print'>(initialTab);
  const [reportMode, setReportMode] = useState<SalesSummaryMode>('detail');
  const [printingShift, setPrintingShift] = useState(false);

  const mainSlot = useMemo(
    () => resolvePrinterSlotConfig(state.settings, 'main', state.printerAreas),
    [state.settings, state.printerAreas]
  );
  const paperSize = mainSlot.paperSize || '58mm';

  const shiftData = useMemo(() => {
    if (!shift) return null;
    return computeShiftReportData({
      shift,
      orders: state.orders,
      expenses: state.expenses,
      products: state.products,
      outletName: state.settings.outletName,
      priceCategories: state.settings.priceCategories,
    });
  }, [
    shift,
    state.orders,
    state.expenses,
    state.products,
    state.settings.outletName,
    state.settings.priceCategories,
  ]);

  if (!shift || !shiftData) return null;

  const actualCashDisplay =
    shift.actualCash !== undefined ? shift.actualCash : shift.expectedCash;
  const varianceDisplay =
    shift.variance !== undefined ? shift.variance : actualCashDisplay - shift.expectedCash;

  const handleExportShiftXlsx = async () => {
    await exportShiftReportXlsx({
      shift,
      shiftData,
      outletName: state.settings.outletName,
      mode: reportMode,
    });
    notify('Laporan shift (.xlsx) berhasil diunduh.', 'success');
  };

  const handlePrintShiftReport = async () => {
    setPrintingShift(true);
    try {
      const bytes = buildEscPosShiftReport(
        {
          shift,
          summary: shiftData.summary,
          mode: reportMode,
          expenses: shiftData.expenses.map((ex) => ({
            description: ex.description,
            category: ex.category,
            amount: ex.amount,
          })),
          totalExpensesAll: shiftData.totalExpensesAll,
          depositCashTopup: shiftData.depositCashTopup,
          commissionByEmp: shiftData.commissionByEmp,
          totalCommission: shiftData.totalCommission,
        },
        state.settings,
        paperSize,
        {
          ...bt.prefs,
          paperSize,
          autoCut: mainSlot.autoCut !== false,
          autoDisconnectAfterPrint: Boolean(mainSlot.disconnectAfterPrint),
        }
      );
      const res = await dispatchBytesToSlot(mainSlot, bytes, 'Laporan Shift');
      notify(res.message, res.ok ? 'success' : res.noPrinterConnected ? 'info' : 'error');
      if (!res.ok && !res.noPrinterConnected) {
        triggerPrinterAlert(res.message);
      }
    } finally {
      setPrintingShift(false);
    }
  };

  const { summary } = shiftData;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-3 sm:p-4">
      <div className="w-full max-w-4xl max-h-[93vh] rounded-2xl bg-white border border-blue-200/75 shadow-[0_24px_60px_rgba(15,23,42,0.22)] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-blue-200/50 flex flex-wrap items-center justify-between gap-3 shrink-0 bg-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-200/70 text-[#1d5bd6] flex items-center justify-center shrink-0">
              <Clock className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 truncate">
                Laporan Shift · {shift.cashierName}
              </h3>
              <p className="text-xs text-slate-500 font-mono-num truncate">
                {formatDateTime(shift.openedAt)}
                {shift.closedAt ? ` → ${formatDateTime(shift.closedAt)}` : ' · Shift Masih Aktif'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-100 border border-blue-200/50 rounded-xl">
              <button
                type="button"
                onClick={() => setActiveTab('products')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  activeTab === 'products'
                    ? 'bg-white text-[#1d5bd6] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Package className="w-3.5 h-3.5" />
                <span>Ringkasan &amp; Detail Shift</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('print')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  activeTab === 'print'
                    ? 'bg-white text-[#1d5bd6] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Receipt className="w-3.5 h-3.5" />
                <span>Print Laporan Shift</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              aria-label="Tutup modal laporan shift"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        {activeTab === 'products' ? (
          <div className="flex-1 min-h-0 overflow-y-auto pos-scroll overscroll-contain p-4 sm:p-5 bg-slate-50/70">
            <ShiftDetailPanel
              shift={shift}
              shiftData={shiftData}
              mode={reportMode}
              onModeChange={setReportMode}
              showHeader={false}
            />
          </div>
        ) : (
          /* TAB 2: LONG SHIFT REPORT PRINT PREVIEW */
          <div className="flex-1 min-h-0 overflow-y-auto pos-scroll overscroll-contain bg-slate-100 p-4 sm:p-6 space-y-3">
            <div className="max-w-md mx-auto flex flex-wrap items-center justify-between gap-2 bg-white rounded-xl border border-blue-200/60 px-3.5 py-2.5 text-xs">
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg">
                <button
                  type="button"
                  onClick={() => setReportMode('detail')}
                  className={`px-2.5 py-1 rounded-md text-xs font-bold transition-colors ${
                    reportMode === 'detail'
                      ? 'bg-[#1d5bd6] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Detail
                </button>
                <button
                  type="button"
                  onClick={() => setReportMode('ringkas')}
                  className={`px-2.5 py-1 rounded-md text-xs font-bold transition-colors ${
                    reportMode === 'ringkas'
                      ? 'bg-[#1d5bd6] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Ringkas
                </button>
              </div>
              <span className="text-[11px] font-semibold text-slate-500">
                Printer Main · {paperSize}
              </span>
            </div>

            <div
              id="thermal-receipt-print"
              className={`mx-auto h-fit bg-white text-slate-900 shadow-md border border-slate-200/90 px-4 py-5 font-mono-num text-xs leading-relaxed ${
                paperSize === '58mm' ? 'w-[252px]' : 'w-[336px]'
              }`}
            >
              {/* Outlet & Shift Title */}
              <div className="text-center pb-2.5 mb-2.5 border-b border-dashed border-slate-400">
                {state.settings.outletLogo && state.settings.showLogoOnReceipt !== false && (
                  <img
                    src={state.settings.outletLogo}
                    alt={state.settings.outletName}
                    className="max-h-14 max-w-[140px] object-contain mx-auto mb-1.5"
                  />
                )}
                <p className="text-sm font-extrabold tracking-tight">{state.settings.outletName}</p>
                <p className="text-[11px] font-bold mt-1">LAPORAN TUTUP SHIFT</p>
              </div>

              {/* Shift Metadata (Colons aligned) */}
              <div className="space-y-1 text-[11px] pb-2.5 mb-2.5 border-b border-dashed border-slate-400">
                <div className="grid grid-cols-[68px_10px_1fr] items-baseline">
                  <span className="text-slate-500">Kasir</span>
                  <span className="text-slate-500 text-center">:</span>
                  <span className="font-bold">{shift.cashierName}</span>
                </div>
                <div className="grid grid-cols-[68px_10px_1fr] items-baseline">
                  <span className="text-slate-500">Mulai</span>
                  <span className="text-slate-500 text-center">:</span>
                  <span>{formatDateTime(shift.openedAt)}</span>
                </div>
                <div className="grid grid-cols-[68px_10px_1fr] items-baseline">
                  <span className="text-slate-500">Selesai</span>
                  <span className="text-slate-500 text-center">:</span>
                  <span>{shift.closedAt ? formatDateTime(shift.closedAt) : 'Shift Aktif'}</span>
                </div>
                <div className="grid grid-cols-[68px_10px_1fr] items-baseline">
                  <span className="text-slate-500">Tampilan</span>
                  <span className="text-slate-500 text-center">:</span>
                  <span className="font-bold">{reportMode === 'ringkas' ? 'Ringkas' : 'Detail'}</span>
                </div>
              </div>

              {/* 1. Ringkasan Penjualan (Tanpa Tip) */}
              <div className="space-y-1 text-[11px] pb-2.5 mb-2.5 border-b border-dashed border-slate-400">
                <p className="font-extrabold text-[11px] mb-1">RINGKASAN PENJUALAN</p>
                <div className="flex justify-between gap-2">
                  <span>Total Penjualan</span>
                  <span className="whitespace-nowrap">{formatRupiah(summary.totalPenjualan)}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Total Diskon</span>
                  <span className="whitespace-nowrap">-({formatRupiah(summary.totalDiskon)})</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Total Biaya Layanan</span>
                  <span className="whitespace-nowrap">{formatRupiah(summary.totalBiayaLayanan)}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Total Pajak</span>
                  <span className="whitespace-nowrap">{formatRupiah(summary.totalPajak)}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Total Pembulatan</span>
                  <span className="whitespace-nowrap">{formatRupiah(summary.totalPembulatan)}</span>
                </div>
                <div className="flex justify-between gap-2 font-extrabold pt-1 border-t border-slate-300">
                  <span>Total</span>
                  <span className="whitespace-nowrap">{formatRupiah(summary.totalAkhir)}</span>
                </div>
              </div>

              {/* 2. Invoices */}
              <div className="space-y-1 text-[11px] pb-2.5 mb-2.5 border-b border-dashed border-slate-400">
                <p className="font-extrabold text-[11px] mb-1">INVOICES</p>
                <div className="flex justify-between gap-2">
                  <span>Jumlah Invoices</span>
                  <span className="whitespace-nowrap">{summary.jumlahInvoices}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Rata2 Tagihan/Inv</span>
                  <span className="whitespace-nowrap">
                    {formatRupiah(summary.rataRataTagihanPerInv)}
                  </span>
                </div>
              </div>

              {/* 3. Ringkasan Pembatalan */}
              <div className="space-y-1 text-[11px] pb-2.5 mb-2.5 border-b border-dashed border-slate-400">
                <p className="font-extrabold text-[11px] mb-1">RINGKASAN PEMBATALAN</p>
                <div className="flex justify-between gap-2">
                  <span>Jumlah Invoices</span>
                  <span className="whitespace-nowrap">{summary.voidJumlahInvoices}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>
                    {summary.voidJumlahItemQty > 0
                      ? `Jumlah Item (${summary.voidJumlahItemQty}x)`
                      : 'Jumlah Item'}
                  </span>
                  <span className="whitespace-nowrap">
                    {formatRupiah(summary.voidJumlahItemNominal)}
                  </span>
                </div>
                <div className="flex justify-between gap-2 font-bold pt-1 border-t border-slate-300">
                  <span>Total</span>
                  <span className="whitespace-nowrap">{formatRupiah(summary.voidTotal)}</span>
                </div>
              </div>

              {/* 4. Tipe Penjualan */}
              <div className="space-y-1 text-[11px] pb-2.5 mb-2.5 border-b border-dashed border-slate-400">
                <p className="font-extrabold text-[11px] mb-1">BERDASARKAN TIPE PENJUALAN</p>
                {summary.salesByType.length === 0 ? (
                  <div className="flex justify-between gap-2">
                    <span>Normal</span>
                    <span className="whitespace-nowrap">{formatRupiah(0)}</span>
                  </div>
                ) : (
                  summary.salesByType.map((row) => (
                    <div key={row.label} className="flex justify-between gap-2">
                      <span className="truncate">{row.label}</span>
                      <span className="whitespace-nowrap">{formatRupiah(row.total)}</span>
                    </div>
                  ))
                )}
                <div className="flex justify-between gap-2 font-bold pt-1 border-t border-slate-300">
                  <span>Total</span>
                  <span className="whitespace-nowrap">
                    {formatRupiah(summary.salesByTypeTotal)}
                  </span>
                </div>
              </div>

              {/* 5. Tamu */}
              <div className="space-y-1 text-[11px] pb-2.5 mb-2.5 border-b border-dashed border-slate-400">
                <p className="font-extrabold text-[11px] mb-1">BERDASARKAN TAMU</p>
                <div className="flex justify-between gap-2">
                  <span>Total Tamu</span>
                  <span className="whitespace-nowrap">{summary.totalTamu}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Rata2 Orang/Hari</span>
                  <span className="whitespace-nowrap">
                    {summary.rataRataOrangPerHari.toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Rata2 Jual/Orang</span>
                  <span className="whitespace-nowrap">
                    {formatRupiah(summary.rataRataPenjualanPerOrang)}
                  </span>
                </div>
              </div>

              {/* 6. Pembayaran */}
              <div className="space-y-1 text-[11px] pb-2.5 mb-2.5 border-b border-dashed border-slate-400">
                <p className="font-extrabold text-[11px] mb-1">BERDASARKAN PEMBAYARAN</p>
                {summary.paymentRows.length === 0 ? (
                  <div className="flex justify-between gap-2">
                    <span>Belum ada pembayaran (0)</span>
                    <span className="whitespace-nowrap">{formatRupiah(0)}</span>
                  </div>
                ) : (
                  summary.paymentRows.map((pm) => (
                    <div key={pm.method} className="flex justify-between gap-2">
                      <span className="truncate">
                        {pm.method} ({pm.count})
                      </span>
                      <span className="whitespace-nowrap">{formatRupiah(pm.amount)}</span>
                    </div>
                  ))
                )}
                <div className="flex justify-between gap-2">
                  <span>Total Penjualan ({summary.jumlahInvoices})</span>
                  <span className="whitespace-nowrap">{formatRupiah(summary.totalAkhir)}</span>
                </div>
                <div className="flex justify-between gap-2 font-bold pt-1 border-t border-slate-300">
                  <span>Total</span>
                  <span className="whitespace-nowrap">
                    {formatRupiah(summary.totalPaymentAmount)}
                  </span>
                </div>
              </div>

              {/* 7. Ringkasan Kas Shift */}
              <div className="space-y-1 text-[11px] pb-2.5 mb-2.5 border-b border-dashed border-slate-400">
                <p className="font-extrabold text-[11px] mb-1">RINGKASAN KAS SHIFT</p>
                <div className="flex justify-between gap-2">
                  <span>Uang Mulai (Modal)</span>
                  <span className="whitespace-nowrap">{formatRupiah(shift.openingCash)}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Penjualan Tunai</span>
                  <span className="whitespace-nowrap">{formatRupiah(shift.cashSales)}</span>
                </div>
                {shiftData.depositCashTopup > 0 && (
                  <div className="flex justify-between gap-2">
                    <span>Top Up Deposit Tunai</span>
                    <span className="whitespace-nowrap">
                      {formatRupiah(shiftData.depositCashTopup)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <span>Pengeluaran Kas</span>
                  <span className="whitespace-nowrap">-{formatRupiah(shift.cashExpenses)}</span>
                </div>
                <div className="flex justify-between gap-2 font-bold pt-1 border-t border-slate-300">
                  <span>Total Akhir Sistem</span>
                  <span className="whitespace-nowrap">{formatRupiah(shift.expectedCash)}</span>
                </div>
                <div className="flex justify-between gap-2 font-bold">
                  <span>Kas Saat Selesai</span>
                  <span className="whitespace-nowrap">
                    {shift.actualCash !== undefined ? formatRupiah(shift.actualCash) : '-'}
                  </span>
                </div>
                <div className="flex justify-between gap-2 font-extrabold">
                  <span>Selisih</span>
                  <span className="whitespace-nowrap">
                    {shift.variance !== undefined
                      ? varianceDisplay > 0
                        ? `+${formatRupiah(varianceDisplay)}`
                        : formatRupiah(varianceDisplay)
                      : '-'}
                  </span>
                </div>
              </div>

              {/* 8. Produk / Kategori (Gross) */}
              {reportMode === 'ringkas' ? (
                <div className="space-y-1 text-[11px] pb-2.5 mb-2.5 border-b border-dashed border-slate-400">
                  <p className="font-extrabold text-[11px] mb-1">KATEGORI (GROSS)</p>
                  {summary.productGroups.length === 0 ? (
                    <p className="text-[10px] text-slate-500">Belum ada produk terjual</p>
                  ) : (
                    <>
                      {summary.productGroups.map((grp) => (
                        <div key={grp.category} className="flex justify-between gap-2">
                          <span className="truncate">
                            {grp.category} ({grp.totalQty}x)
                          </span>
                          <span className="whitespace-nowrap">{formatRupiah(grp.totalGross)}</span>
                        </div>
                      ))}
                      <div className="flex justify-between gap-2 font-bold pt-1 border-t border-slate-300">
                        <span>Total ({summary.totalProductQty}x)</span>
                        <span className="whitespace-nowrap">
                          {formatRupiah(summary.totalProductGross)}
                        </span>
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <div className="space-y-2 text-[11px] pb-2.5 mb-2.5 border-b border-dashed border-slate-400">
                  <p className="font-extrabold text-[11px]">PRODUK TERJUAL (GROSS)</p>
                  {summary.productGroups.length === 0 ? (
                    <p className="text-[10px] text-slate-500">Belum ada produk terjual</p>
                  ) : (
                    summary.productGroups.map((grp) => (
                      <div key={grp.category} className="space-y-0.5">
                        <p className="font-extrabold uppercase">{grp.category}</p>
                        {grp.items.map((it, idx) => (
                          <div key={`${grp.category}-${it.name}-${idx}`}>
                            <p className="break-words">{it.name}</p>
                            <div className="flex justify-between gap-2 pl-2 text-slate-700">
                              <span>
                                {it.priceTier} ({it.qty}x)
                              </span>
                              <span className="whitespace-nowrap">{formatRupiah(it.gross)}</span>
                            </div>
                          </div>
                        ))}
                        <div className="flex justify-between gap-2 font-bold pt-0.5 border-t border-slate-300">
                          <span>Total ({grp.totalQty}x)</span>
                          <span className="whitespace-nowrap">
                            {formatRupiah(grp.totalGross)}
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* 9. Rincian Pengeluaran */}
              <div className="space-y-1 text-[11px] pb-2.5 mb-2.5 border-b border-dashed border-slate-400">
                <p className="font-extrabold text-[11px] mb-1">RINCIAN PENGELUARAN</p>
                {shiftData.expenses.length === 0 ? (
                  <p className="text-[10px] text-slate-500">Tidak ada pengeluaran</p>
                ) : (
                  shiftData.expenses.map((ex) => (
                    <div key={ex.id} className="flex justify-between gap-2">
                      <span className="truncate">{ex.description}</span>
                      <span className="whitespace-nowrap">{formatRupiah(ex.amount)}</span>
                    </div>
                  ))
                )}
                <div className="flex justify-between gap-2 font-bold pt-1 border-t border-slate-300">
                  <span>Total Pengeluaran</span>
                  <span className="whitespace-nowrap">
                    {formatRupiah(shiftData.totalExpensesAll)}
                  </span>
                </div>
              </div>

              {shiftData.totalCommission > 0 && (
                <div className="space-y-1 text-[11px] pb-2.5 mb-2.5 border-b border-dashed border-slate-400">
                  <p className="font-extrabold text-[11px] mb-1">KOMISI KARYAWAN</p>
                  {shiftData.commissionByEmp.map((c) => (
                    <div key={c.name} className="flex justify-between gap-2">
                      <span className="truncate">
                        {c.name} ({c.count}x)
                      </span>
                      <span className="whitespace-nowrap">{formatRupiah(c.amount)}</span>
                    </div>
                  ))}
                  <div className="flex justify-between gap-2 font-bold pt-1 border-t border-slate-300">
                    <span>Total Komisi</span>
                    <span className="whitespace-nowrap">
                      {formatRupiah(shiftData.totalCommission)}
                    </span>
                  </div>
                </div>
              )}

              {shift.notes && (
                <p className="text-[10px] text-slate-600 mb-2">Catatan: {shift.notes}</p>
              )}

              <div className="text-center text-[10px] text-slate-500 pt-1">
                <p>Dicetak: {formatDateTime(new Date().toISOString())}</p>
              </div>
            </div>
          </div>
        )}

        {/* Footer — Clean: Print Laporan Shift & Excel only */}
        <div className="px-4 sm:px-5 py-3.5 bg-white border-t border-blue-200/55 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            {activeTab === 'products' ? (
              <>
                <button
                  type="button"
                  onClick={() => void handleExportShiftXlsx()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200/75 bg-white hover:bg-blue-50/50 px-4 py-2.5 text-xs font-bold text-slate-700 min-h-[42px]"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                  <span>Excel (.xlsx)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('print')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-4 py-2.5 text-xs font-bold text-white min-h-[42px]"
                >
                  <Printer className="w-4 h-4" />
                  <span>Print Laporan Shift</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={printingShift}
                  onClick={() => void handlePrintShiftReport()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-4 py-2.5 text-xs font-bold text-white min-h-[42px] disabled:opacity-60"
                >
                  {printingShift ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Printer className="w-4 h-4" />
                  )}
                  <span>{printingShift ? 'Mencetak...' : 'Print Laporan Shift'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleExportShiftXlsx()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-blue-200/75 bg-white hover:bg-blue-50/50 px-4 py-2.5 text-xs font-bold text-slate-700 min-h-[42px]"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                  <span>Excel</span>
                </button>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-blue-200/75 bg-white hover:bg-slate-50 px-5 py-2.5 text-xs font-bold text-slate-700 min-h-[42px]"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
};
