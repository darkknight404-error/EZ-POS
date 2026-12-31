import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Download,
  Package,
  Plus,
  Printer,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { StockMovement, StockMovementType } from '../types/pos';
import { formatDateTime, formatRupiah } from '../utils/format';
import { printHtmlDocument } from '../utils/nativePrint';
import {
  formatMultiUnitStock,
  formatSignedStockDelta,
  formatStockNumber,
  getUnitFactorToBase,
  isProductTrackedStock,
  roundStock,
} from '../utils/stock';

interface StockCardReportProps {
  startDate: string;
  endDate: string;
  onChangeStartDate: (val: string) => void;
  onChangeEndDate: (val: string) => void;
}

const MOVEMENT_META: Record<
  StockMovementType,
  { label: string; badgeCls: string; isIn: boolean }
> = {
  in: {
    label: 'Stok Masuk',
    badgeCls: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
    isIn: true,
  },
  out: {
    label: 'Stok Keluar',
    badgeCls: 'bg-rose-50 text-rose-700 border border-rose-200',
    isIn: false,
  },
  sale: {
    label: 'Penjualan',
    badgeCls: 'bg-blue-50 text-[#1d5bd6] border border-blue-200',
    isIn: false,
  },
  void: {
    label: 'Void / Batal',
    badgeCls: 'bg-amber-50 text-amber-800 border border-amber-200',
    isIn: true,
  },
  opname: {
    label: 'Opname',
    badgeCls: 'bg-indigo-50 text-indigo-700 border border-indigo-200',
    isIn: true,
  },
  edit: {
    label: 'Edit Produk',
    badgeCls: 'bg-slate-100 text-slate-700 border border-slate-200',
    isIn: true,
  },
};

export const StockCardReport: React.FC<StockCardReportProps> = ({
  startDate,
  endDate,
  onChangeStartDate,
  onChangeEndDate,
}) => {
  const { state, currentUser, addStockMovement, notify } = usePOS();
  const canViewStockIn = currentUser?.permissions?.canViewStockIn !== false;
  const canViewStockOut = currentUser?.permissions?.canViewStockOut !== false;
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | StockMovementType>('all');
  const [selectedItemKey, setSelectedItemKey] = useState<string>('all');
  const [showModal, setShowModal] = useState(false);

  // Modal state
  const [formTargetType, setFormTargetType] = useState<'product' | 'ingredient'>('product');
  const [formTargetId, setFormTargetId] = useState('');
  const [formMoveType, setFormMoveType] = useState<'in' | 'out' | 'opname'>(
    canViewStockIn ? 'in' : canViewStockOut ? 'out' : 'opname'
  );
  const [formUnitId, setFormUnitId] = useState('');
  const [formQty, setFormQty] = useState('1');
  const [formRef, setFormRef] = useState('');
  const [formNote, setFormNote] = useState('');

  const trackedProducts = useMemo(
    () => state.products.filter((p) => isProductTrackedStock(p)),
    [state.products]
  );

  const startMs = useMemo(() => new Date(`${startDate}T00:00:00`).getTime(), [startDate]);
  const endMs = useMemo(() => new Date(`${endDate}T23:59:59`).getTime(), [endDate]);

  const filteredMovements = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (state.stockMovements || []).filter((mv) => {
      if (!canViewStockIn && mv.movementType === 'in') return false;
      if (!canViewStockOut && mv.movementType === 'out') return false;
      const t = new Date(mv.createdAt).getTime();
      if (t < startMs || t > endMs) return false;
      if (typeFilter !== 'all' && mv.movementType !== typeFilter) return false;
      if (selectedItemKey !== 'all' && `${mv.targetType}:${mv.targetId}` !== selectedItemKey) {
        return false;
      }
      if (q) {
        const hay = `${mv.targetName} ${mv.reference || ''} ${mv.note || ''} ${mv.createdBy}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [state.stockMovements, startMs, endMs, typeFilter, selectedItemKey, search, canViewStockIn, canViewStockOut]);

  const kpis = useMemo(() => {
    let totalIn = 0;
    let totalOutManual = 0;
    let totalSale = 0;
    for (const mv of filteredMovements) {
      if (mv.qtyChange > 0) totalIn += mv.qtyChange;
      if (mv.movementType === 'sale') totalSale += Math.abs(mv.qtyChange);
      else if (mv.qtyChange < 0) totalOutManual += Math.abs(mv.qtyChange);
    }
    const inventoryValue = trackedProducts.reduce(
      (s, p) => s + Math.max(0, p.stock || 0) * Math.max(0, p.cost || 0),
      0
    );
    return {
      totalIn: roundStock(totalIn),
      totalOut: roundStock(totalOutManual),
      totalSale: roundStock(totalSale),
      inventoryValue: Math.round(inventoryValue),
    };
  }, [filteredMovements, trackedProducts]);

  const openMovementModal = (presetType: 'in' | 'out' | 'opname' = 'in') => {
    setFormMoveType(presetType);
    setFormTargetType('product');
    setFormTargetId(trackedProducts[0]?.id || state.products[0]?.id || '');
    setFormUnitId('');
    setFormQty('1');
    setFormRef('');
    setFormNote('');
    setShowModal(true);
  };

  const selectedFormProduct =
    formTargetType === 'product'
      ? state.products.find((p) => p.id === formTargetId)
      : undefined;
  const selectedFormUnitOpt =
    selectedFormProduct && formUnitId
      ? selectedFormProduct.multiUnits?.find((u) => u.id === formUnitId)
      : undefined;
  const previewBaseQty = roundStock(
    (Number(formQty) || 0) * (selectedFormUnitOpt ? getUnitFactorToBase(selectedFormUnitOpt) : 1)
  );

  const handleSaveMovement = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTargetId) {
      notify('Pilih produk atau bahan terlebih dahulu.', 'error');
      return;
    }
    const parsedQty = Number(formQty);
    if (!Number.isFinite(parsedQty) || (formMoveType !== 'opname' && parsedQty <= 0) || parsedQty < 0) {
      notify('Masukkan jumlah stok yang valid.', 'error');
      return;
    }
    addStockMovement({
      targetType: formTargetType,
      targetId: formTargetId,
      movementType: formMoveType,
      qty: parsedQty,
      unitId: formTargetType === 'product' && formUnitId ? formUnitId : undefined,
      reference: formRef.trim() || undefined,
      note: formNote.trim() || undefined,
    });
    setShowModal(false);
  };

  const handleExportExcel = async () => {
    if (filteredMovements.length === 0) {
      notify('Belum ada data mutasi stok pada periode ini.', 'info');
      return;
    }
    const XLSX = await import('xlsx');
    const rows = filteredMovements.map((mv: StockMovement) => ({
      Waktu: formatDateTime(mv.createdAt),
      Tipe: mv.targetType === 'product' ? 'Produk' : 'Bahan',
      'Nama Item': mv.targetName,
      Jenis: MOVEMENT_META[mv.movementType]?.label || mv.movementType,
      'Stok Sebelum': roundStock(mv.qtyBefore),
      Mutasi: roundStock(mv.qtyChange),
      'Stok Sesudah': roundStock(mv.qtyAfter),
      Satuan: mv.unit,
      Referensi: mv.reference || '-',
      Catatan: mv.note || '-',
      Oleh: mv.createdBy,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Kartu Stok');
    XLSX.writeFile(wb, `Kartu-Stok-${startDate}-${endDate}.xlsx`);
    notify('Kartu stok berhasil diekspor ke Excel.', 'success');
  };

  const handlePrintStockCard = () => {
    const escapeHtml = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const htmlRows = filteredMovements
      .map(
        (mv) => `
      <tr>
        <td>${escapeHtml(formatDateTime(mv.createdAt))}</td>
        <td>${escapeHtml(mv.targetName)}</td>
        <td>${escapeHtml(MOVEMENT_META[mv.movementType]?.label || mv.movementType)}</td>
        <td style="text-align:right">${escapeHtml(formatStockNumber(mv.qtyBefore))} ${escapeHtml(mv.unit)}</td>
        <td style="text-align:right;font-weight:700;color:${mv.qtyChange >= 0 ? '#047857' : '#be123c'}">${escapeHtml(formatSignedStockDelta(mv.qtyChange, mv.unit))}</td>
        <td style="text-align:right;font-weight:700">${escapeHtml(formatStockNumber(mv.qtyAfter))} ${escapeHtml(mv.unit)}</td>
        <td>${mv.reference ? `[${escapeHtml(mv.reference)}] ` : ''}${escapeHtml(mv.note || '-')}</td>
      </tr>`
      )
      .join('');
    const html = `<!doctype html>
<html lang="id"><head><meta charset="utf-8"><title>Kartu Stok ${escapeHtml(state.settings.outletName)}</title>
<style>
  @page { size: auto; margin: 10mm; }
  body { font-family: Arial, sans-serif; padding: 12px; color: #0f172a; margin: 0; background: #fff; }
  h2 { margin: 0 0 4px; font-size: 18px; }
  p { margin: 0 0 14px; font-size: 12px; color: #475569; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
  th { background: #eff6ff; color: #1e3a8a; }
</style></head><body>
<h2>Kartu Stok — ${escapeHtml(state.settings.outletName)}</h2>
<p>Periode: ${escapeHtml(startDate)} s/d ${escapeHtml(endDate)} · Total mutasi: ${filteredMovements.length}</p>
<table>
  <thead><tr>
    <th>Waktu</th><th>Item</th><th>Jenis</th><th>Sebelum</th><th>Mutasi</th><th>Sesudah</th><th>Catatan</th>
  </tr></thead>
  <tbody>${htmlRows || '<tr><td colspan="7">Tidak ada data</td></tr>'}</tbody>
</table>
</body></html>`;
    const ok = printHtmlDocument(`Kartu Stok ${state.settings.outletName}`, html);
    if (!ok) {
      notify('Gagal membuka dialog cetak. Coba gunakan fitur Export Excel.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="bg-white/88 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4 flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-2.5">
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Dari Tanggal</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => onChangeStartDate(e.target.value)}
              className="rounded-xl border border-blue-200/75 bg-white px-3 py-2 text-xs font-semibold min-h-[38px]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Sampai Tanggal</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => onChangeEndDate(e.target.value)}
              className="rounded-xl border border-blue-200/75 bg-white px-3 py-2 text-xs font-semibold min-h-[38px]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Filter Item</label>
            <select
              value={selectedItemKey}
              onChange={(e) => setSelectedItemKey(e.target.value)}
              className="rounded-xl border border-blue-200/75 bg-white px-3 py-2 text-xs font-semibold min-h-[38px] max-w-[200px]"
            >
              <option value="all">Semua Produk &amp; Bahan</option>
              {trackedProducts.map((p) => (
                <option key={`product:${p.id}`} value={`product:${p.id}`}>
                  [Produk] {p.name}
                </option>
              ))}
              {state.ingredients.map((ig) => (
                <option key={`ingredient:${ig.id}`} value={`ingredient:${ig.id}`}>
                  [Bahan] {ig.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Jenis Mutasi</label>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | StockMovementType)}
              className="rounded-xl border border-blue-200/75 bg-white px-3 py-2 text-xs font-semibold min-h-[38px]"
            >
              <option value="all">Semua</option>
              {canViewStockIn && <option value="in">Stok Masuk</option>}
              {canViewStockOut && <option value="out">Stok Keluar</option>}
              <option value="sale">Penjualan POS</option>
              <option value="void">Void / Batal</option>
              <option value="opname">Opname</option>
              <option value="edit">Edit Produk</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canViewStockIn && (
            <button
              type="button"
              onClick={() => openMovementModal('in')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white min-h-[38px]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Stok Masuk</span>
            </button>
          )}
          {canViewStockOut && (
            <button
              type="button"
              onClick={() => openMovementModal('out')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 px-3.5 py-2 text-xs font-bold text-white min-h-[38px]"
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
              <span>Stok Keluar</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleExportExcel()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200/80 bg-white hover:bg-blue-50 px-3 py-2 text-xs font-bold text-[#1d5bd6] min-h-[38px]"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            onClick={handlePrintStockCard}
            className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200/80 bg-white hover:bg-blue-50 px-3 py-2 text-xs font-bold text-slate-700 min-h-[38px]"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Cetak</span>
          </button>
        </div>
      </div>

      {/* KPI Summary */}
      <div
        className={`grid gap-3 ${
          canViewStockIn && canViewStockOut
            ? 'grid-cols-2 lg:grid-cols-4'
            : canViewStockIn || canViewStockOut
            ? 'grid-cols-1 sm:grid-cols-3'
            : 'grid-cols-2'
        }`}
      >
        {canViewStockIn && (
          <div className="bg-white/92 rounded-2xl border border-emerald-200/60 p-4 shadow-xs">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-700">
              <ArrowDownLeft className="w-3.5 h-3.5" />
              <span>Total Stok Masuk</span>
            </div>
            <p className="text-xl font-extrabold font-mono-num text-slate-900 mt-1">
              +{formatStockNumber(kpis.totalIn)}
            </p>
          </div>
        )}
        {canViewStockOut && (
          <div className="bg-white/92 rounded-2xl border border-rose-200/60 p-4 shadow-xs">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-rose-700">
              <ArrowUpRight className="w-3.5 h-3.5" />
              <span>Stok Keluar Manual</span>
            </div>
            <p className="text-xl font-extrabold font-mono-num text-slate-900 mt-1">
              -{formatStockNumber(kpis.totalOut)}
            </p>
          </div>
        )}
        <div className="bg-white/92 rounded-2xl border border-blue-200/60 p-4 shadow-xs">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#1d5bd6]">
            <Package className="w-3.5 h-3.5" />
            <span>Keluar Penjualan POS</span>
          </div>
          <p className="text-xl font-extrabold font-mono-num text-slate-900 mt-1">
            -{formatStockNumber(kpis.totalSale)}
          </p>
        </div>
        <div className="bg-white/92 rounded-2xl border border-indigo-200/60 p-4 shadow-xs">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-indigo-700">
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Nilai Modal Stok</span>
          </div>
          <p className="text-xl font-extrabold font-mono-num text-slate-900 mt-1">
            {formatRupiah(kpis.inventoryValue)}
          </p>
        </div>
      </div>

      {/* Live Multi-Unit Stock Strip */}
      {trackedProducts.length > 0 && (
        <div className="bg-white/90 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-extrabold text-slate-800">
              Posisi Stok Produk Saat Ini ({trackedProducts.length})
            </h3>
            <span className="text-[11px] text-slate-500">Klik produk untuk filter riwayat</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 max-h-48 overflow-y-auto pos-scroll pr-1">
            {trackedProducts.map((p) => {
              const key = `product:${p.id}`;
              const active = selectedItemKey === key;
              const isLow = p.stock <= (p.minStock ?? 5);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedItemKey((prev) => (prev === key ? 'all' : key))}
                  className={`rounded-xl border px-3 py-2 text-left transition ${
                    active
                      ? 'border-[#1d5bd6] bg-blue-50 ring-1 ring-[#1d5bd6]/30'
                      : isLow
                      ? 'border-amber-200 bg-amber-50/60 hover:bg-amber-50'
                      : 'border-slate-200/80 bg-white hover:border-[#1d5bd6]'
                  }`}
                >
                  <p className="text-xs font-bold text-slate-800 truncate">{p.name}</p>
                  <p
                    className={`text-[11px] font-mono-num font-bold mt-0.5 truncate ${
                      p.stock <= 0 ? 'text-red-600' : isLow ? 'text-amber-700' : 'text-[#1d5bd6]'
                    }`}
                  >
                    {formatMultiUnitStock(p)}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Stock Movement Table */}
      <div className="bg-white/92 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-blue-100/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">
              Riwayat Kartu Stok ({filteredMovements.length})
            </h3>
            <p className="text-[11px] text-slate-500">
              Semua mutasi otomatis tercatat dari penjualan, void, opname, edit produk, dan input manual.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari produk, no. struk, catatan..."
              className="w-full rounded-xl border border-blue-200/75 bg-slate-50/70 focus:bg-white pl-8 pr-3 py-2 text-xs min-h-[36px] focus:border-[#1d5bd6] focus:outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-blue-50/60 border-b border-blue-200/60 text-slate-500 font-semibold">
                <th className="py-2.5 px-3">Waktu</th>
                <th className="py-2.5 px-3">Item</th>
                <th className="py-2.5 px-3">Jenis</th>
                <th className="py-2.5 px-3 text-right">Sebelum</th>
                <th className="py-2.5 px-3 text-right">Mutasi</th>
                <th className="py-2.5 px-3 text-right">Sesudah</th>
                <th className="py-2.5 px-3">Referensi / Catatan</th>
                <th className="py-2.5 px-3">Oleh</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-blue-100/60">
              {filteredMovements.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400">
                    Belum ada mutasi stok pada filter ini.
                  </td>
                </tr>
              ) : (
                filteredMovements.map((mv) => {
                  const meta = MOVEMENT_META[mv.movementType] || MOVEMENT_META.edit;
                  return (
                    <tr key={mv.id} className="hover:bg-blue-50/30">
                      <td className="py-2.5 px-3 font-mono-num text-[11px] text-slate-600 whitespace-nowrap">
                        {formatDateTime(mv.createdAt)}
                      </td>
                      <td className="py-2.5 px-3">
                        <p className="font-bold text-slate-800">{mv.targetName}</p>
                        <p className="text-[10px] text-slate-400">
                          {mv.targetType === 'product' ? 'Produk' : 'Bahan'}
                        </p>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className={`inline-block rounded-md px-2 py-0.5 text-[10px] font-bold ${meta.badgeCls}`}>
                          {meta.label}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-slate-600 whitespace-nowrap">
                        {formatStockNumber(mv.qtyBefore)} {mv.unit}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono-num font-extrabold whitespace-nowrap ${
                          mv.qtyChange > 0
                            ? 'text-emerald-700'
                            : mv.qtyChange < 0
                            ? 'text-rose-600'
                            : 'text-slate-500'
                        }`}
                      >
                        {formatSignedStockDelta(mv.qtyChange, mv.unit)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num font-bold text-slate-900 whitespace-nowrap">
                        {formatStockNumber(mv.qtyAfter)} {mv.unit}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 max-w-[240px]">
                        {mv.reference && (
                          <span className="font-mono-num font-bold text-[#1d5bd6] mr-1">
                            #{mv.reference}
                          </span>
                        )}
                        <span>{mv.note || '-'}</span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">
                        {mv.createdBy}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Manual Stock In/Out/Opname Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4">
          <form
            onSubmit={handleSaveMovement}
            className="w-full max-w-md rounded-2xl bg-white border border-blue-200/75 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 bg-[#1d5bd6] text-white flex items-center justify-between">
              <h3 className="text-base font-extrabold">Catat Mutasi Stok</h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1 rounded-lg text-white/80 hover:text-white hover:bg-white/15"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3.5">
              <div className="flex gap-1.5 bg-slate-100 p-1 rounded-xl">
                {(
                  [
                    ...(canViewStockIn ? ([{ id: 'in', label: 'Stok Masuk' }] as const) : []),
                    ...(canViewStockOut ? ([{ id: 'out', label: 'Stok Keluar' }] as const) : []),
                    { id: 'opname', label: 'Set Stok' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setFormMoveType(m.id)}
                    className={`flex-1 rounded-lg py-2 text-xs font-bold transition ${
                      formMoveType === m.id
                        ? 'bg-white text-[#1d5bd6] shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setFormTargetType('product');
                    setFormTargetId(trackedProducts[0]?.id || state.products[0]?.id || '');
                    setFormUnitId('');
                  }}
                  className={`rounded-xl border py-2 text-xs font-bold ${
                    formTargetType === 'product'
                      ? 'border-[#1d5bd6] bg-blue-50 text-[#1d5bd6]'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  Produk
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFormTargetType('ingredient');
                    setFormTargetId(state.ingredients[0]?.id || '');
                    setFormUnitId('');
                  }}
                  className={`rounded-xl border py-2 text-xs font-bold ${
                    formTargetType === 'ingredient'
                      ? 'border-[#1d5bd6] bg-blue-50 text-[#1d5bd6]'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  Bahan Baku
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Pilih {formTargetType === 'product' ? 'Produk' : 'Bahan'}
                </label>
                <select
                  value={formTargetId}
                  onChange={(e) => {
                    setFormTargetId(e.target.value);
                    setFormUnitId('');
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold min-h-[42px]"
                >
                  {formTargetType === 'product'
                    ? state.products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({formatMultiUnitStock(p)})
                        </option>
                      ))
                    : state.ingredients.map((ig) => (
                        <option key={ig.id} value={ig.id}>
                          {ig.name} ({formatStockNumber(ig.stock)} {ig.unit})
                        </option>
                      ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {formMoveType === 'opname' ? 'Stok Fisik Baru' : 'Jumlah'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    required
                    value={formQty}
                    onChange={(e) => setFormQty(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono-num min-h-[42px]"
                  />
                </div>
                {formTargetType === 'product' &&
                selectedFormProduct?.multiUnits &&
                selectedFormProduct.multiUnits.length > 0 ? (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Satuan Input
                    </label>
                    <select
                      value={formUnitId}
                      onChange={(e) => setFormUnitId(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold min-h-[42px]"
                    >
                      <option value="">{selectedFormProduct.unit || 'Utama'}</option>
                      {selectedFormProduct.multiUnits.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Satuan</label>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600 min-h-[42px] flex items-center">
                      {formTargetType === 'product'
                        ? selectedFormProduct?.unit || 'pcs'
                        : state.ingredients.find((i) => i.id === formTargetId)?.unit || 'unit'}
                    </div>
                  </div>
                )}
              </div>

              {selectedFormUnitOpt && selectedFormProduct && (
                <p className="text-[11px] font-semibold text-[#1d5bd6] bg-blue-50 border border-blue-200 rounded-lg px-3 py-1.5">
                  Konversi otomatis: {formQty || 0} {selectedFormUnitOpt.name} ={' '}
                  <strong>
                    {formatStockNumber(previewBaseQty)} {selectedFormProduct.unit || 'pcs'}
                  </strong>
                </p>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Referensi / No. Nota (Opsional)
                </label>
                <input
                  type="text"
                  value={formRef}
                  onChange={(e) => setFormRef(e.target.value)}
                  placeholder="cth: PO-001 / Retur"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs min-h-[40px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan</label>
                <input
                  type="text"
                  value={formNote}
                  onChange={(e) => setFormNote(e.target.value)}
                  placeholder={
                    formMoveType === 'in'
                      ? 'Restok supplier...'
                      : formMoveType === 'out'
                      ? 'Rusak / hilang / pemakaian internal...'
                      : 'Hasil hitung fisik...'
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs min-h-[40px]"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 min-h-[42px]"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-5 py-2 text-xs font-bold text-white min-h-[42px]"
              >
                Simpan Mutasi
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
