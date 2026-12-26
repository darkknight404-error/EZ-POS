import React from 'react';
import { FileSpreadsheet, Loader2, Printer } from 'lucide-react';
import { Shift } from '../types/pos';
import { formatDateTime, formatRupiah } from '../utils/format';
import { SalesSummaryMode } from '../utils/salesSummaryReport';
import { ComputedShiftReportData } from '../utils/shiftReportData';
import { SalesSummarySheet } from './SalesSummarySheet';

interface ShiftDetailPanelProps {
  shift: Shift;
  shiftData: ComputedShiftReportData;
  mode: SalesSummaryMode;
  onModeChange: (mode: SalesSummaryMode) => void;
  onExportExcel?: () => void;
  onPrintShift?: () => void;
  printing?: boolean;
  showHeader?: boolean;
}

export const ShiftDetailPanel: React.FC<ShiftDetailPanelProps> = ({
  shift,
  shiftData,
  mode,
  onModeChange,
  onExportExcel,
  onPrintShift,
  printing = false,
  showHeader = true,
}) => {
  const { summary } = shiftData;
  const varianceDisplay =
    shift.variance !== undefined
      ? shift.variance
      : (shift.actualCash ?? shift.expectedCash) - shift.expectedCash;

  return (
    <div className="space-y-4">
      {/* Toolbar & Mode Toggle */}
      {showHeader ? (
        <div className="bg-white rounded-2xl border border-blue-200/60 p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-base font-extrabold text-slate-900">
                Laporan Shift · {shift.cashierName}
              </h3>
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-bold ${
                  shift.status === 'open'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                {shift.status === 'open' ? 'Shift Aktif' : 'Selesai'}
              </span>
            </div>
            <p className="text-xs text-slate-500 font-mono-num mt-0.5">
              {formatDateTime(shift.openedAt)}
              {shift.closedAt ? ` → ${formatDateTime(shift.closedAt)}` : ' · Masih berjalan'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-xl">
              <button
                type="button"
                onClick={() => onModeChange('detail')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  mode === 'detail'
                    ? 'bg-[#1d5bd6] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Detail
              </button>
              <button
                type="button"
                onClick={() => onModeChange('ringkas')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  mode === 'ringkas'
                    ? 'bg-[#1d5bd6] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Ringkas
              </button>
            </div>

            {onExportExcel && (
              <button
                type="button"
                onClick={onExportExcel}
                className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200/75 bg-white hover:bg-blue-50/50 px-3 py-2 text-xs font-bold text-slate-700 min-h-[38px]"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                <span>Excel</span>
              </button>
            )}

            {onPrintShift && (
              <button
                type="button"
                disabled={printing}
                onClick={onPrintShift}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-3.5 py-2 text-xs font-bold text-white min-h-[38px] disabled:opacity-60"
              >
                {printing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Printer className="w-4 h-4" />
                )}
                <span>{printing ? 'Mencetak...' : 'Print Laporan Shift'}</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-xl border border-blue-200/55 px-3.5 py-2.5">
          <span className="text-xs font-bold text-slate-700">Format Tampilan Shift:</span>
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-xl">
            <button
              type="button"
              onClick={() => onModeChange('detail')}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors ${
                mode === 'detail'
                  ? 'bg-[#1d5bd6] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Detail
            </button>
            <button
              type="button"
              onClick={() => onModeChange('ringkas')}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors ${
                mode === 'ringkas'
                  ? 'bg-[#1d5bd6] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Ringkas
            </button>
          </div>
        </div>
      )}

      {/* Shift Cash Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <div className="bg-white rounded-xl border border-blue-200/55 p-3">
          <p className="text-[11px] font-semibold text-slate-500">Uang Mulai</p>
          <p className="text-sm font-extrabold font-mono-num text-slate-900 mt-1">
            {formatRupiah(shift.openingCash)}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-blue-200/55 p-3">
          <p className="text-[11px] font-semibold text-slate-500">Penjualan Tunai</p>
          <p className="text-sm font-extrabold font-mono-num text-emerald-700 mt-1">
            {formatRupiah(shift.cashSales)}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-blue-200/55 p-3">
          <p className="text-[11px] font-semibold text-slate-500">Pengeluaran</p>
          <p className="text-sm font-extrabold font-mono-num text-red-600 mt-1">
            {formatRupiah(shiftData.totalExpensesAll)}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-blue-200/55 p-3">
          <p className="text-[11px] font-semibold text-slate-500">Total Akhir Sistem</p>
          <p className="text-sm font-extrabold font-mono-num text-[#1d5bd6] mt-1">
            {formatRupiah(shift.expectedCash)}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-blue-200/55 p-3">
          <p className="text-[11px] font-semibold text-slate-500">Kas Saat Selesai</p>
          <p className="text-sm font-extrabold font-mono-num text-slate-900 mt-1">
            {shift.actualCash !== undefined ? formatRupiah(shift.actualCash) : '-'}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-blue-200/55 p-3">
          <p className="text-[11px] font-semibold text-slate-500">Selisih</p>
          <p
            className={`text-sm font-extrabold font-mono-num mt-1 ${
              varianceDisplay < 0
                ? 'text-red-600'
                : varianceDisplay > 0
                ? 'text-blue-700'
                : 'text-emerald-700'
            }`}
          >
            {shift.variance !== undefined
              ? varianceDisplay > 0
                ? `+${formatRupiah(varianceDisplay)}`
                : formatRupiah(varianceDisplay)
              : '-'}
          </p>
        </div>
      </div>

      {shiftData.depositCashTopup > 0 && (
        <div className="bg-blue-50/75 rounded-xl border border-blue-200 px-4 py-2.5 flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-700">
            Top Up Deposit Tunai Masuk Kas Shift
          </span>
          <span className="font-mono-num font-bold text-[#1d5bd6]">
            +{formatRupiah(shiftData.depositCashTopup)}
          </span>
        </div>
      )}

      {/* Structured Shift Report Sheet (Format Ringkasan Penjualan, Tanpa Tip) */}
      <SalesSummarySheet
        data={summary}
        mode={mode}
        title="RINGKASAN PENJUALAN SHIFT"
        subtitle={`Kasir: ${shift.cashierName}`}
      />

      {/* Expenses & Commission Details */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-blue-200/60 p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700">
              Rincian Pengeluaran Shift
            </h4>
            <span className="text-xs font-mono-num font-extrabold text-red-600">
              {formatRupiah(shiftData.totalExpensesAll)}
            </span>
          </div>
          {shiftData.expenses.length === 0 ? (
            <p className="text-xs text-slate-400 py-3">Tidak ada pengeluaran pada shift ini.</p>
          ) : (
            <div className="divide-y divide-blue-100/70 text-xs max-h-40 overflow-y-auto pos-scroll">
              {shiftData.expenses.map((ex) => (
                <div key={ex.id} className="py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800 truncate">{ex.description}</p>
                    <p className="text-[11px] text-slate-400">{ex.category}</p>
                  </div>
                  <span className="font-mono-num font-bold text-red-600 shrink-0">
                    -{formatRupiah(ex.amount)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {shiftData.totalCommission > 0 && (
          <div className="bg-white rounded-2xl border border-indigo-200/75 p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wide text-indigo-800">
                Komisi Karyawan Shift Ini
              </h4>
              <span className="text-xs font-mono-num font-extrabold text-indigo-700">
                {formatRupiah(shiftData.totalCommission)}
              </span>
            </div>
            <div className="divide-y divide-blue-100/70 text-xs">
              {shiftData.commissionByEmp.map((c) => (
                <div key={c.name} className="py-2 flex items-center justify-between">
                  <span className="font-semibold text-slate-800">
                    {c.name} ({c.count} item)
                  </span>
                  <span className="font-mono-num font-bold text-indigo-700">
                    {formatRupiah(c.amount)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
