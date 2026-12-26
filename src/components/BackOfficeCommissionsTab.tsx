import React, { useEffect, useMemo, useState } from 'react';
import {
  BadgePercent,
  Check,
  Edit3,
  FileSpreadsheet,
  Plus,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { CommissionType, Employee } from '../types/pos';
import { calcCartItemCommission, formatDateTime, formatRupiah, uid } from '../utils/format';

type SubTab = 'setup' | 'report';

function toLocalDateInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const BackOfficeCommissionsTab: React.FC = () => {
  const {
    state,
    upsertEmployee,
    deleteEmployee,
    toggleEmployeeActive,
    updateProductCommission,
    bulkUpdateProductCommission,
    addExpense,
    notify,
  } = usePOS();

  const [subTab, setSubTab] = useState<SubTab>('setup');

  // Employee modal state
  const [showEmpModal, setShowEmpModal] = useState(false);
  const [editingEmp, setEditingEmp] = useState<Employee | null>(null);
  const [confirmDeleteEmpId, setConfirmDeleteEmpId] = useState<string | null>(null);

  // Product commission config state
  const [prodSearch, setProdSearch] = useState('');
  const [prodCatFilter, setProdCatFilter] = useState('Semua');
  const [prodCommFilter, setProdCommFilter] = useState<'all' | 'enabled' | 'disabled'>('all');
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [bulkType, setBulkType] = useState<CommissionType>('percent');
  const [bulkValue, setBulkValue] = useState<string>('10');
  const [visibleLimit, setVisibleLimit] = useState(80);

  // Commission report filter state
  const todayStr = useMemo(() => toLocalDateInput(new Date()), []);
  const monthStartStr = useMemo(() => {
    const d = new Date();
    d.setDate(1);
    return toLocalDateInput(d);
  }, []);
  const [startDate, setStartDate] = useState<string>(monthStartStr);
  const [endDate, setEndDate] = useState<string>(todayStr);
  const [empFilter, setEmpFilter] = useState<string>('all');

  // Payout-to-expense modal
  const [payoutTarget, setPayoutTarget] = useState<{
    employeeId: string;
    employeeName: string;
    amount: number;
  } | null>(null);
  const [payoutAccountId, setPayoutAccountId] = useState<string>(
    state.coa.find((c) => c.type === 'Kas' || c.type === 'Bank')?.id || 'coa_kas_laci'
  );
  const [payoutAmount, setPayoutAmount] = useState<string>('');
  const [payoutNote, setPayoutNote] = useState<string>('');

  const categories = useMemo(
    () => Array.from(new Set(state.products.map((p) => p.category.trim()).filter(Boolean))),
    [state.products]
  );

  const filteredProducts = useMemo(() => {
    const q = prodSearch.trim().toLowerCase();
    return state.products.filter((p) => {
      if (prodCatFilter !== 'Semua' && p.category !== prodCatFilter) return false;
      if (prodCommFilter === 'enabled' && !p.commissionEnabled) return false;
      if (prodCommFilter === 'disabled' && p.commissionEnabled) return false;
      if (q && !p.name.toLowerCase().includes(q) && !p.sku.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [state.products, prodSearch, prodCatFilter, prodCommFilter]);

  useEffect(() => {
    setVisibleLimit(80);
  }, [subTab, prodSearch, prodCatFilter, prodCommFilter, startDate, endDate, empFilter]);

  const selectedIdSet = useMemo(() => new Set(selectedProductIds), [selectedProductIds]);

  const commissionProductsCount = useMemo(
    () => state.products.filter((p) => p.commissionEnabled).length,
    [state.products]
  );
  const activeEmployeesCount = useMemo(
    () => state.employees.filter((e) => e.active).length,
    [state.employees]
  );

  // Commission Report Entries from Paid Orders
  const commissionReport = useMemo(() => {
    const startMs = startDate ? new Date(`${startDate}T00:00:00`).getTime() : 0;
    const endMs = endDate ? new Date(`${endDate}T23:59:59.999`).getTime() : Number.MAX_SAFE_INTEGER;

    interface DetailRow {
      id: string;
      paidAt: string;
      orderNumber: string;
      productName: string;
      qty: number;
      lineTotal: number;
      employeeId: string;
      employeeName: string;
      commissionType: CommissionType;
      commissionValue: number;
      commissionAmount: number;
    }

    const details: DetailRow[] = [];
    const byEmp = new Map<
      string,
      {
        employeeId: string;
        employeeName: string;
        roleTitle: string;
        orderIds: Set<string>;
        itemQty: number;
        grossSales: number;
        totalCommission: number;
      }
    >();

    const empRoleMap = new Map(state.employees.map((e) => [e.id, e.roleTitle || '-']));
    const empNameMap = new Map(state.employees.map((e) => [e.id, e.name]));
    const includeDetails = subTab === 'report';

    for (const o of state.orders) {
      if (o.status !== 'paid') continue;
      const dtIso = o.paidAt || o.createdAt;
      const ms = new Date(dtIso).getTime();
      if (ms < startMs || ms > endMs) continue;

      for (const it of o.items) {
        if (!it.commissionEmployeeId) continue;
        if (empFilter !== 'all' && it.commissionEmployeeId !== empFilter) continue;

        const commAmt =
          it.commissionAmount !== undefined ? it.commissionAmount : calcCartItemCommission(it);
        if (commAmt <= 0 && (it.commissionValue || 0) <= 0) continue;

        const empName =
          it.commissionEmployeeName ||
          empNameMap.get(it.commissionEmployeeId) ||
          'Karyawan';
        const commType: CommissionType = it.commissionType || 'percent';
        const commVal = it.commissionValue || 0;
        const lineTotal = it.unitPrice * it.qty;

        if (includeDetails) {
          details.push({
            id: `${o.id}_${it.lineId}`,
            paidAt: dtIso,
            orderNumber: o.orderNumber,
            productName: it.variantName ? `${it.name} (${it.variantName})` : it.name,
            qty: it.qty,
            lineTotal,
            employeeId: it.commissionEmployeeId,
            employeeName: empName,
            commissionType: commType,
            commissionValue: commVal,
            commissionAmount: commAmt,
          });
        }

        const cur = byEmp.get(it.commissionEmployeeId) || {
          employeeId: it.commissionEmployeeId,
          employeeName: empName,
          roleTitle: empRoleMap.get(it.commissionEmployeeId) || '-',
          orderIds: new Set<string>(),
          itemQty: 0,
          grossSales: 0,
          totalCommission: 0,
        };
        cur.orderIds.add(o.id);
        cur.itemQty += it.qty;
        cur.grossSales += lineTotal;
        cur.totalCommission += commAmt;
        byEmp.set(it.commissionEmployeeId, cur);
      }
    }

    const summary = Array.from(byEmp.values())
      .map((row) => ({
        employeeId: row.employeeId,
        employeeName: row.employeeName,
        roleTitle: row.roleTitle,
        orderCount: row.orderIds.size,
        itemQty: row.itemQty,
        grossSales: row.grossSales,
        totalCommission: row.totalCommission,
      }))
      .sort((a, b) => b.totalCommission - a.totalCommission);

    if (includeDetails) {
      details.sort((a, b) => new Date(b.paidAt).getTime() - new Date(a.paidAt).getTime());
    }

    const totalCommission = summary.reduce((s, r) => s + r.totalCommission, 0);
    const totalSalesGenerated = summary.reduce((s, r) => s + r.grossSales, 0);

    return {
      summary,
      details,
      totalCommission,
      totalSalesGenerated,
    };
  }, [state.orders, state.employees, startDate, endDate, empFilter, subTab]);

  const openEmpEditor = (emp?: Employee) => {
    if (emp) {
      setEditingEmp({ ...emp });
    } else {
      setEditingEmp({
        id: uid('emp'),
        name: '',
        roleTitle: '',
        phone: '',
        active: true,
        createdAt: new Date().toISOString(),
      });
    }
    setShowEmpModal(true);
  };

  const handleSaveEmployee = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEmp || !editingEmp.name.trim()) return;
    upsertEmployee(editingEmp);
    setShowEmpModal(false);
  };

  const handleImportFromUsers = () => {
    const existingNames = new Set(state.employees.map((e) => e.name.trim().toLowerCase()));
    const candidates = state.users.filter(
      (u) => u.active && !existingNames.has(u.name.trim().toLowerCase())
    );
    if (candidates.length === 0) {
      notify('Semua user kasir aktif sudah ada di daftar karyawan.', 'info');
      return;
    }
    candidates.forEach((u) => {
      upsertEmployee({
        id: uid('emp'),
        name: u.name,
        roleTitle:
          u.role === 'owner'
            ? 'Owner / Pelaksana'
            : u.role === 'absensi'
            ? 'Staff / Pelaksana'
            : 'Kasir / Pelaksana',
        active: true,
        createdAt: new Date().toISOString(),
      });
    });
  };

  const allFilteredSelected =
    filteredProducts.length > 0 &&
    filteredProducts.every((p) => selectedIdSet.has(p.id));

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      const filteredSet = new Set(filteredProducts.map((p) => p.id));
      setSelectedProductIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    } else {
      setSelectedProductIds((prev) =>
        Array.from(new Set([...prev, ...filteredProducts.map((p) => p.id)]))
      );
    }
  };

  const handleBulkApply = (enable: boolean) => {
    if (selectedProductIds.length === 0) {
      notify('Centang minimal satu produk terlebih dahulu.', 'error');
      return;
    }
    const parsedVal = Math.max(0, Number(bulkValue) || 0);
    if (enable && parsedVal <= 0) {
      notify('Masukkan nominal atau persentase komisi > 0.', 'error');
      return;
    }
    bulkUpdateProductCommission(selectedProductIds, {
      commissionEnabled: enable,
      commissionType: bulkType,
      commissionValue: enable ? parsedVal : 0,
    });
  };

  const handleExportCommissionXlsx = async () => {
    const XLSX = await import('xlsx');
    const wb = XLSX.utils.book_new();

    const summaryHeaders = [
      'Nama Karyawan',
      'Jabatan / Peran',
      'Jml Transaksi',
      'Jml Item/Jasa',
      'Total Nilai Layanan',
      'Total Komisi (Rp)',
    ];
    const summaryRows = commissionReport.summary.map((r) => [
      r.employeeName,
      r.roleTitle,
      r.orderCount,
      r.itemQty,
      r.grossSales,
      r.totalCommission,
    ]);
    const wsSummary = XLSX.utils.aoa_to_sheet([summaryHeaders, ...summaryRows]);
    wsSummary['!cols'] = [
      { wch: 24 },
      { wch: 20 },
      { wch: 14 },
      { wch: 14 },
      { wch: 20 },
      { wch: 20 },
    ];
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Rekap Per Karyawan');

    const detailHeaders = [
      'Waktu Bayar',
      'No. Order',
      'Nama Karyawan',
      'Produk / Layanan',
      'Qty',
      'Subtotal Item',
      'Tipe Komisi',
      'Tarif Komisi',
      'Komisi (Rp)',
    ];
    const detailRows = commissionReport.details.map((d) => [
      formatDateTime(d.paidAt),
      d.orderNumber,
      d.employeeName,
      d.productName,
      d.qty,
      d.lineTotal,
      d.commissionType === 'percent' ? 'Persen (%)' : 'Nominal (Rp)',
      d.commissionValue,
      d.commissionAmount,
    ]);
    const wsDetail = XLSX.utils.aoa_to_sheet([detailHeaders, ...detailRows]);
    wsDetail['!cols'] = [
      { wch: 20 },
      { wch: 18 },
      { wch: 20 },
      { wch: 26 },
      { wch: 8 },
      { wch: 16 },
      { wch: 14 },
      { wch: 14 },
      { wch: 16 },
    ];
    XLSX.utils.book_append_sheet(wb, wsDetail, 'Detail Komisi Transaksi');

    XLSX.writeFile(wb, `Laporan-Komisi-${startDate}_sd_${endDate}.xlsx`);
    notify('Laporan komisi (.xlsx) berhasil diunduh.', 'success');
  };

  const handleConfirmPayout = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payoutTarget) return;
    const amt = Math.round(Number(payoutAmount) || 0);
    if (amt <= 0) {
      notify('Nominal pembayaran komisi harus > 0.', 'error');
      return;
    }
    addExpense({
      category: 'Gaji & Kasbon',
      description:
        payoutNote.trim() ||
        `Pembayaran komisi ${payoutTarget.employeeName} (${startDate} s/d ${endDate})`,
      amount: amt,
      accountId: payoutAccountId,
    });
    setPayoutTarget(null);
  };

  return (
    <div className="space-y-5">
      {/* Header Banner + Sub-Tab Switch */}
      <div className="bg-white/88 rounded-2xl border border-blue-200/60 shadow-sm p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-bold text-slate-900">
            Manajemen Komisi Karyawan (Doorsmeer, Pangkas Rambut, Jasa &amp; Penjualan)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5 max-w-2xl">
            Atur daftar karyawan pelaksana, tentukan produk atau jasa yang mendapat komisi dalam{' '}
            <strong>Persen (%)</strong> atau <strong>Nominal (Rp)</strong>, serta pantau rekap
            komisi per karyawan.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-blue-50/60 border border-blue-200/60 rounded-xl shrink-0 self-start lg:self-center">
          <button
            type="button"
            onClick={() => setSubTab('setup')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors ${
              subTab === 'setup'
                ? 'bg-[#1d5bd6] text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
            }`}
          >
            <BadgePercent className="w-4 h-4" />
            <span>Karyawan &amp; Tarif Produk</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('report')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors ${
              subTab === 'report'
                ? 'bg-[#1d5bd6] text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
            }`}
          >
            <Wallet className="w-4 h-4" />
            <span>Rekap &amp; Pembayaran Komisi</span>
          </button>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white/88 rounded-2xl border border-blue-200/60 shadow-sm p-4">
          <p className="text-xs font-semibold text-slate-500">Karyawan Pelaksana Aktif</p>
          <p className="text-xl font-extrabold font-mono-num text-slate-900 mt-1">
            {activeEmployeesCount}{' '}
            <span className="text-xs font-medium text-slate-400">
              / {state.employees.length} terdaftar
            </span>
          </p>
        </div>
        <div className="bg-white/88 rounded-2xl border border-blue-200/60 shadow-sm p-4">
          <p className="text-xs font-semibold text-slate-500">Produk / Layanan Berkomisi</p>
          <p className="text-xl font-extrabold font-mono-num text-[#1d5bd6] mt-1">
            {commissionProductsCount}{' '}
            <span className="text-xs font-medium text-slate-400">
              / {state.products.length} produk
            </span>
          </p>
        </div>
        <div className="bg-white/88 rounded-2xl border border-blue-200/60 shadow-sm p-4">
          <p className="text-xs font-semibold text-slate-500">
            Total Komisi ({startDate} s/d {endDate})
          </p>
          <p className="text-xl font-extrabold font-mono-num text-emerald-700 mt-1">
            {formatRupiah(commissionReport.totalCommission)}
          </p>
        </div>
      </div>

      {subTab === 'setup' ? (
        <div className="space-y-5">
          {/* SECTION 1: EMPLOYEES LIST */}
          <div className="bg-white/88 rounded-2xl border border-blue-200/60 shadow-sm p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#1d5bd6] flex items-center justify-center">
                  <Users className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    Daftar Karyawan Penerima Komisi
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Tambahkan nama kapster, petugas doorsmeer, mekanik, terapis, atau staf penjualan.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {state.users.length > 0 && (
                  <button
                    type="button"
                    onClick={handleImportFromUsers}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:border-[#1d5bd6] px-3 py-2 text-xs font-bold text-slate-700 min-h-[40px]"
                  >
                    <UserCheck className="w-3.5 h-3.5 text-[#1d5bd6]" />
                    <span>Salin dari User Kasir</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openEmpEditor()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-4 py-2 text-xs font-bold text-white min-h-[40px]"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Tambah Karyawan</span>
                </button>
              </div>
            </div>

            {state.employees.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-8 text-center space-y-2">
                <Users className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-xs font-bold text-slate-700">
                  Belum Ada Karyawan Terdaftar
                </p>
                <p className="text-[11px] text-slate-500 max-w-md mx-auto">
                  Klik <strong>Tambah Karyawan</strong> untuk mendaftarkan petugas yang dapat dipilih
                  kasir saat menginput transaksi.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {state.employees.map((emp) => (
                  <div
                    key={emp.id}
                    className={`rounded-xl border p-3.5 flex items-start justify-between gap-3 ${
                      emp.active
                        ? 'border-blue-200/60 bg-white/90'
                        : 'border-slate-200 bg-slate-50/75 opacity-75'
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-bold text-slate-900 truncate">{emp.name}</p>
                        <button
                          type="button"
                          onClick={() => toggleEmployeeActive(emp.id)}
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold border ${
                            emp.active
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                              : 'bg-slate-100 border-slate-200 text-slate-500'
                          }`}
                        >
                          {emp.active ? 'Aktif' : 'Nonaktif'}
                        </button>
                      </div>
                      <p className="text-xs text-slate-500 truncate">
                        {emp.roleTitle || 'Petugas / Karyawan'}
                        {emp.phone ? ` · ${emp.phone}` : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEmpEditor(emp)}
                        className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:border-[#1d5bd6] hover:text-[#1d5bd6]"
                        aria-label="Edit karyawan"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      {confirmDeleteEmpId === emp.id ? (
                        <button
                          type="button"
                          onClick={() => {
                            deleteEmployee(emp.id);
                            setConfirmDeleteEmpId(null);
                          }}
                          className="rounded-lg bg-red-600 text-white px-2 py-1 text-[11px] font-bold"
                        >
                          Hapus?
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteEmpId(emp.id)}
                          className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50"
                          aria-label="Hapus karyawan"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* SECTION 2: PRODUCT COMMISSION CONFIGURATION */}
          <div className="bg-white/88 rounded-2xl border border-blue-200/60 shadow-sm overflow-hidden">
            <div className="p-5 border-b border-blue-200/50 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    Pilih Produk &amp; Pengaturan Komisi (% atau Rp)
                  </h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Centang produk/jasa yang memberi komisi lalu atur tarifnya dalam{' '}
                    <strong>Persen (%)</strong> dari harga terjual atau{' '}
                    <strong>Nominal (Rp)</strong> per qty.
                  </p>
                </div>

                {/* Filter Controls */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={prodSearch}
                      onChange={(e) => setProdSearch(e.target.value)}
                      placeholder="Cari produk/jasa..."
                      className="rounded-xl border border-slate-200 bg-slate-50 focus:bg-white pl-8 pr-3 py-2 text-xs min-h-[38px] focus:border-[#1d5bd6] focus:outline-none"
                    />
                  </div>

                  <select
                    value={prodCatFilter}
                    onChange={(e) => setProdCatFilter(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold min-h-[38px]"
                  >
                    <option value="Semua">Semua Kategori</option>
                    {categories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>

                  <select
                    value={prodCommFilter}
                    onChange={(e) =>
                      setProdCommFilter(e.target.value as 'all' | 'enabled' | 'disabled')
                    }
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold min-h-[38px]"
                  >
                    <option value="all">Semua Produk</option>
                    <option value="enabled">Berkomisi Saja</option>
                    <option value="disabled">Belum Berkomisi</option>
                  </select>
                </div>
              </div>

              {/* Bulk Apply Toolbar */}
              <div className="rounded-xl border border-blue-200/60 bg-blue-50/50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-2 font-bold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={toggleSelectAllFiltered}
                      className="w-4 h-4 accent-[#1d5bd6]"
                    />
                    <span>
                      Pilih Semua ({selectedProductIds.length} terpilih)
                    </span>
                  </label>
                  {selectedProductIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedProductIds([])}
                      className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 underline"
                    >
                      Batal pilih
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-semibold text-slate-500">Atur Massal:</span>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                    {(['percent', 'amount'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setBulkType(t)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-bold ${
                          bulkType === t
                            ? 'bg-[#1d5bd6] text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {t === 'percent' ? '%' : 'Rp'}
                      </button>
                    ))}
                  </div>
                  <input
                    type="number"
                    min={0}
                    max={bulkType === 'percent' ? 100 : undefined}
                    value={bulkValue}
                    onChange={(e) => setBulkValue(e.target.value)}
                    placeholder={bulkType === 'percent' ? '10' : '15000'}
                    className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-num font-bold"
                  />
                  <button
                    type="button"
                    onClick={() => handleBulkApply(true)}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] px-3 py-1.5 text-xs font-bold text-white"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Terapkan Komisi</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBulkApply(false)}
                    className="rounded-lg border border-slate-300 bg-white hover:bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700"
                  >
                    Matikan
                  </button>
                </div>
              </div>
            </div>

            {filteredProducts.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                {state.products.length === 0
                  ? 'Belum ada produk. Tambahkan produk di tab Produk, Foto & Resep terlebih dahulu.'
                  : 'Tidak ada produk yang sesuai filter.'}
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-blue-200/60 bg-blue-50/60 text-slate-500">
                      <th className="py-2.5 px-4 w-10">
                        <input
                          type="checkbox"
                          checked={allFilteredSelected}
                          onChange={toggleSelectAllFiltered}
                          aria-label="Pilih semua produk tampil"
                          className="w-4 h-4 accent-[#1d5bd6]"
                        />
                      </th>
                      <th className="py-2.5 px-4">Produk / Layanan</th>
                      <th className="py-2.5 px-4">Kategori</th>
                      <th className="py-2.5 px-4 text-right">Harga Jual</th>
                      <th className="py-2.5 px-4 text-center">Aktifkan Komisi</th>
                      <th className="py-2.5 px-4">Jenis (% / Rp)</th>
                      <th className="py-2.5 px-4">Besaran Komisi</th>
                      <th className="py-2.5 px-4 text-right">Estimasi / Qty</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-100/70">
                    {filteredProducts.slice(0, visibleLimit).map((p) => {
                      const enabled = Boolean(p.commissionEnabled);
                      const cType: CommissionType = p.commissionType || 'percent';
                      const cVal = p.commissionValue ?? 0;
                      const estPerUnit = !enabled
                        ? 0
                        : cType === 'percent'
                        ? Math.round((p.price * Math.min(100, Math.max(0, cVal))) / 100)
                        : Math.round(Math.max(0, cVal));
                      const checked = selectedIdSet.has(p.id);

                      return (
                        <tr
                          key={p.id}
                          className={`hover:bg-slate-50/70 ${enabled ? 'bg-blue-50/20' : ''}`}
                        >
                          <td className="py-2.5 px-4">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                setSelectedProductIds((prev) =>
                                  e.target.checked
                                    ? Array.from(new Set([...prev, p.id]))
                                    : prev.filter((id) => id !== p.id)
                                );
                              }}
                              className="w-4 h-4 accent-[#1d5bd6]"
                            />
                          </td>
                          <td className="py-2.5 px-4">
                            <p className="font-bold text-slate-900">{p.name}</p>
                            <p className="text-[11px] font-mono-num text-slate-400">SKU {p.sku}</p>
                          </td>
                          <td className="py-2.5 px-4 text-slate-600">{p.category}</td>
                          <td className="py-2.5 px-4 text-right font-mono-num font-bold text-slate-800">
                            {formatRupiah(p.price)}
                          </td>
                          <td className="py-2.5 px-4 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                updateProductCommission(p.id, {
                                  commissionEnabled: !enabled,
                                  commissionType: cType,
                                  commissionValue: !enabled && cVal === 0 ? 10 : cVal,
                                })
                              }
                              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors ${
                                enabled
                                  ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                                  : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300'
                              }`}
                            >
                              {enabled ? 'Aktif' : 'Nonaktif'}
                            </button>
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                              {(['percent', 'amount'] as const).map((t) => (
                                <button
                                  key={t}
                                  type="button"
                                  onClick={() =>
                                    updateProductCommission(p.id, {
                                      commissionEnabled: true,
                                      commissionType: t,
                                      commissionValue: cVal,
                                    })
                                  }
                                  className={`px-2 py-1 rounded-md text-[11px] font-bold ${
                                    cType === t
                                      ? 'bg-[#1d5bd6] text-white'
                                      : 'text-slate-500 hover:text-slate-900'
                                  }`}
                                >
                                  {t === 'percent' ? '%' : 'Rp'}
                                </button>
                              ))}
                            </div>
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="relative w-28">
                              <input
                                type="number"
                                min={0}
                                max={cType === 'percent' ? 100 : undefined}
                                value={cVal}
                                onChange={(e) =>
                                  updateProductCommission(p.id, {
                                    commissionEnabled: enabled,
                                    commissionType: cType,
                                    commissionValue: Math.max(0, Number(e.target.value) || 0),
                                  })
                                }
                                className={`w-full rounded-lg border px-2.5 py-1.5 text-xs font-mono-num font-bold ${
                                  enabled
                                    ? 'border-slate-300 bg-white text-slate-900'
                                    : 'border-slate-200 bg-slate-50 text-slate-400'
                                }`}
                              />
                              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400">
                                {cType === 'percent' ? '%' : 'Rp'}
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-num font-bold">
                            {enabled ? (
                              <span className="text-emerald-700">{formatRupiah(estPerUnit)}</span>
                            ) : (
                              <span className="text-slate-300">-</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                </div>
                {filteredProducts.length > visibleLimit && (
                  <div className="px-4 py-3 border-t border-blue-100 bg-blue-50/40 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-slate-500 font-medium">
                      Menampilkan {Math.min(visibleLimit, filteredProducts.length)} dari{' '}
                      {filteredProducts.length} produk
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setVisibleLimit((prev) => prev + 80)}
                        className="rounded-lg border border-blue-200 bg-white px-3 py-1.5 font-semibold text-[#1d5bd6] hover:bg-blue-50"
                      >
                        +80 Lagi
                      </button>
                      <button
                        type="button"
                        onClick={() => setVisibleLimit(filteredProducts.length)}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-600 hover:bg-slate-50"
                      >
                        Tampilkan Semua
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      ) : (
        /* SUB-TAB 2: COMMISSION REPORT & PAYOUT */
        <div className="space-y-5">
          {/* Filter Bar */}
          <div className="bg-white/88 rounded-2xl border border-blue-200/60 shadow-sm p-4 flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Dari Tanggal
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-mono-num min-h-[38px]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Sampai Tanggal
                </label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-mono-num min-h-[38px]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Filter Karyawan
                </label>
                <select
                  value={empFilter}
                  onChange={(e) => setEmpFilter(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold min-h-[38px]"
                >
                  <option value="all">Semua Karyawan</option>
                  {state.employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button
              type="button"
              onClick={handleExportCommissionXlsx}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:border-emerald-500 px-3.5 py-2 text-xs font-bold text-emerald-700 min-h-[38px]"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Export Excel (.xlsx)</span>
            </button>
          </div>

          {/* Per-Employee Summary Table */}
          <div className="bg-white/88 rounded-2xl border border-blue-200/60 shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-blue-200/50 flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-slate-900">Rekap Komisi Per Karyawan</h4>
                <p className="text-[11px] text-slate-500">
                  Dihitung dari transaksi berstatus lunas pada periode terpilih
                </p>
              </div>
              <span className="text-xs font-mono-num font-extrabold text-emerald-700">
                Total: {formatRupiah(commissionReport.totalCommission)}
              </span>
            </div>

            {commissionReport.summary.length === 0 ? (
              <p className="p-8 text-center text-xs text-slate-500">
                Belum ada catatan komisi karyawan pada periode ini.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-blue-200/60 bg-blue-50/60 text-slate-500">
                      <th className="py-2.5 px-4">Karyawan</th>
                      <th className="py-2.5 px-4">Jabatan</th>
                      <th className="py-2.5 px-4 text-right">Transaksi</th>
                      <th className="py-2.5 px-4 text-right">Qty Item</th>
                      <th className="py-2.5 px-4 text-right">Omzet Dikerjakan</th>
                      <th className="py-2.5 px-4 text-right">Total Komisi</th>
                      <th className="py-2.5 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-100/70">
                    {commissionReport.summary.map((row) => (
                      <tr key={row.employeeId} className="hover:bg-blue-50/40 transition-colors">
                        <td className="py-3 px-4 font-bold text-slate-900">{row.employeeName}</td>
                        <td className="py-3 px-4 text-slate-500">{row.roleTitle}</td>
                        <td className="py-3 px-4 text-right font-mono-num">{row.orderCount}</td>
                        <td className="py-3 px-4 text-right font-mono-num">{row.itemQty}</td>
                        <td className="py-3 px-4 text-right font-mono-num">
                          {formatRupiah(row.grossSales)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num font-extrabold text-emerald-700">
                          {formatRupiah(row.totalCommission)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setPayoutTarget({
                                employeeId: row.employeeId,
                                employeeName: row.employeeName,
                                amount: row.totalCommission,
                              });
                              setPayoutAmount(String(row.totalCommission));
                              setPayoutNote(
                                `Bayar komisi ${row.employeeName} (${startDate} s/d ${endDate})`
                              );
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 px-2.5 py-1 text-[11px] font-bold text-[#1d5bd6]"
                          >
                            <Wallet className="w-3 h-3" />
                            <span>Catat Bayar</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Itemized Commission History */}
          <div className="bg-white/88 rounded-2xl border border-blue-200/60 shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-blue-200/50 flex items-center justify-between">
              <h4 className="text-sm font-bold text-slate-900">
                Rincian Komisi Per Item Transaksi ({commissionReport.details.length})
              </h4>
            </div>
            {commissionReport.details.length === 0 ? (
              <p className="p-8 text-center text-xs text-slate-500">
                Belum ada rincian item komisi.
              </p>
            ) : (
              <>
                <div className="overflow-x-auto max-h-96 overflow-y-auto pos-scroll">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-blue-50/95 border-b border-blue-200/60 text-slate-500 sticky top-0">
                      <tr>
                        <th className="py-2.5 px-4">Waktu</th>
                        <th className="py-2.5 px-4">No. Order</th>
                        <th className="py-2.5 px-4">Karyawan</th>
                        <th className="py-2.5 px-4">Produk / Layanan</th>
                        <th className="py-2.5 px-4 text-right">Qty</th>
                        <th className="py-2.5 px-4 text-right">Tarif</th>
                        <th className="py-2.5 px-4 text-right">Komisi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-blue-100/70">
                      {commissionReport.details.slice(0, visibleLimit).map((d) => (
                        <tr key={d.id} className="hover:bg-blue-50/40 transition-colors">
                          <td className="py-2.5 px-4 font-mono-num text-slate-500 whitespace-nowrap">
                            {formatDateTime(d.paidAt)}
                          </td>
                          <td className="py-2.5 px-4 font-mono-num font-bold text-slate-700">
                            {d.orderNumber}
                          </td>
                          <td className="py-2.5 px-4 font-bold text-slate-900">{d.employeeName}</td>
                          <td className="py-2.5 px-4 text-slate-700">{d.productName}</td>
                          <td className="py-2.5 px-4 text-right font-mono-num">{d.qty}</td>
                          <td className="py-2.5 px-4 text-right font-mono-num text-slate-600">
                            {d.commissionType === 'percent'
                              ? `${d.commissionValue}%`
                              : `${formatRupiah(d.commissionValue)}/qty`}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-num font-bold text-emerald-700">
                            {formatRupiah(d.commissionAmount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {commissionReport.details.length > visibleLimit && (
                  <div className="px-4 py-3 border-t border-blue-100 bg-blue-50/40 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-slate-500 font-medium">
                      Menampilkan {Math.min(visibleLimit, commissionReport.details.length)} dari{' '}
                      {commissionReport.details.length} baris
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setVisibleLimit((prev) => prev + 80)}
                        className="rounded-lg border border-blue-200 bg-white px-3 py-1.5 font-semibold text-[#1d5bd6] hover:bg-blue-50"
                      >
                        +80 Lagi
                      </button>
                      <button
                        type="button"
                        onClick={() => setVisibleLimit(commissionReport.details.length)}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-600 hover:bg-slate-50"
                      >
                        Tampilkan Semua
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* EMPLOYEE ADD / EDIT MODAL */}
      {showEmpModal && editingEmp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveEmployee}
            className="w-full max-w-md rounded-2xl bg-white/95 border border-blue-200/60 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-blue-200/50 bg-blue-50/40 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {state.employees.some((e) => e.id === editingEmp.id)
                  ? 'Edit Karyawan Komisi'
                  : 'Tambah Karyawan Komisi'}
              </h3>
              <button
                type="button"
                onClick={() => setShowEmpModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nama Karyawan
                </label>
                <input
                  type="text"
                  required
                  value={editingEmp.name}
                  onChange={(e) =>
                    setEditingEmp((prev) => (prev ? { ...prev, name: e.target.value } : prev))
                  }
                  placeholder="Contoh: Budi / Andi / Rina"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Jabatan / Posisi (Opsional)
                </label>
                <input
                  type="text"
                  value={editingEmp.roleTitle || ''}
                  onChange={(e) =>
                    setEditingEmp((prev) =>
                      prev ? { ...prev, roleTitle: e.target.value } : prev
                    )
                  }
                  placeholder="Contoh: Kapster, Petugas Cuci, Mekanik"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  No. HP / WhatsApp (Opsional)
                </label>
                <input
                  type="text"
                  value={editingEmp.phone || ''}
                  onChange={(e) =>
                    setEditingEmp((prev) => (prev ? { ...prev, phone: e.target.value } : prev))
                  }
                  placeholder="08xx-xxxx-xxxx"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={editingEmp.active}
                  onChange={(e) =>
                    setEditingEmp((prev) =>
                      prev ? { ...prev, active: e.target.checked } : prev
                    )
                  }
                  className="w-4 h-4 accent-[#1d5bd6]"
                />
                <span>Karyawan Aktif (tampil di pilihan kasir)</span>
              </label>
            </div>
            <div className="px-5 py-3.5 border-t border-slate-100 flex gap-2.5">
              <button
                type="button"
                onClick={() => setShowEmpModal(false)}
                className="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-semibold text-slate-700 min-h-[42px]"
              >
                Batal
              </button>
              <button
                type="submit"
                className="flex-1 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] py-2.5 text-sm font-bold text-white min-h-[42px]"
              >
                Simpan Karyawan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* PAYOUT TO EXPENSE MODAL */}
      {payoutTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleConfirmPayout}
            className="w-full max-w-md rounded-2xl bg-white/95 border border-blue-200/60 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-blue-200/50 bg-blue-50/40 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Catat Pembayaran Komisi · {payoutTarget.employeeName}
              </h3>
              <button
                type="button"
                onClick={() => setPayoutTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3.5">
              <p className="text-xs text-slate-500">
                Pembayaran komisi akan dicatat sebagai pengeluaran kategori{' '}
                <strong>Gaji &amp; Kasbon</strong> dan mengurangi saldo akun kas/bank terpilih.
              </p>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nominal Dibayarkan (Rp)
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={payoutAmount}
                  onChange={(e) => setPayoutAmount(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono-num font-bold min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Sumber Kas / Bank (COA)
                </label>
                <select
                  value={payoutAccountId}
                  onChange={(e) => setPayoutAccountId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[42px]"
                >
                  {state.coa
                    .filter((c) => c.type === 'Kas' || c.type === 'Bank')
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({formatRupiah(c.balance)})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Catatan</label>
                <input
                  type="text"
                  value={payoutNote}
                  onChange={(e) => setPayoutNote(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 border-t border-slate-100 flex gap-2.5">
              <button
                type="button"
                onClick={() => setPayoutTarget(null)}
                className="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-semibold text-slate-700 min-h-[42px]"
              >
                Batal
              </button>
              <button
                type="submit"
                className="flex-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 py-2.5 text-sm font-bold text-white min-h-[42px]"
              >
                Catat Pengeluaran
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
