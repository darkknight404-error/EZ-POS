import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRightLeft,
  Ban,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  FileText,
  Filter,
  Printer,
  ReceiptText,
  Search,
  Send,
  ShieldCheck,
  User,
  Users,
  Utensils,
  X,
  XCircle,
} from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { Order, OrderStatus } from '../types/pos';
import { getBusinessFeatures } from '../utils/businessMode';
import {
  calcCartLineDiscount,
  formatDateTime,
  formatModifierLabel,
  formatRupiah,
} from '../utils/format';
import { resolvePriceCategoryForOrderType } from '../utils/pricing';
import {
  formatPrintSpecSummary,
  getOrderPaidTotal,
  getOrderRemainingBalance,
  getSpkStatusMeta,
  isPercetakanSpkOrDpOrder,
} from '../utils/printing';

interface OrdersViewProps {
  onPrintOrder: (order: Order, mode?: 'receipt' | 'spk') => void;
}

function getDateGroupKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'unknown';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function formatDayGroupHeading(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const weekday = new Intl.DateTimeFormat('id-ID', { weekday: 'long' }).format(d);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${weekday}, ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

function formatDmySlash(iso?: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

function formatHm(iso?: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatDmySlashHm(iso?: string): string {
  if (!iso) return '-';
  return `${formatDmySlash(iso)} ${formatHm(iso)}`;
}

export const OrdersView: React.FC<OrdersViewProps> = ({ onPrintOrder }) => {
  const {
    state,
    currentUser,
    loadOrderToDraft,
    voidOrder,
    dispatchOrderToTenants,
    assignOrderToTable,
    canVoidOrders,
    canEditSavedBills,
    approveApprovalRequest,
    rejectApprovalRequest,
    clearResolvedApprovalRequests,
    setActiveNav,
  } = usePOS();
  const hideOrderTotal = Boolean(currentUser?.permissions?.hideOrderTotal);
  const { tablesEnabled, supportsPrinterAreas, supportsSpkAndDp } = getBusinessFeatures(
    state.settings
  );

  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('paid');
  const [datePreset, setDatePreset] = useState<
    'all' | 'today' | 'yesterday' | '7days' | 'month' | 'custom'
  >('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState<string>('');
  const [mobileShowDetail, setMobileShowDetail] = useState(false);
  const [voidTarget, setVoidTarget] = useState<Order | null>(null);
  const [voidReason, setVoidReason] = useState('Pelanggan batal');
  const [moveTableTarget, setMoveTableTarget] = useState<Order | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(50);

  const toLocalDateKey = (date: Date) => {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  };

  const applyDatePreset = (
    preset: 'all' | 'today' | 'yesterday' | '7days' | 'month' | 'custom'
  ) => {
    setDatePreset(preset);
    setVisibleLimit(50);
    const now = new Date();
    if (preset === 'all') {
      setDateFrom('');
      setDateTo('');
    } else if (preset === 'today') {
      const k = toLocalDateKey(now);
      setDateFrom(k);
      setDateTo(k);
    } else if (preset === 'yesterday') {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      const k = toLocalDateKey(y);
      setDateFrom(k);
      setDateTo(k);
    } else if (preset === '7days') {
      const start = new Date(now);
      start.setDate(start.getDate() - 6);
      setDateFrom(toLocalDateKey(start));
      setDateTo(toLocalDateKey(now));
    } else if (preset === 'month') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      setDateFrom(toLocalDateKey(start));
      setDateTo(toLocalDateKey(now));
    }
  };

  const customerById = useMemo(
    () => new Map(state.customers.map((c) => [c.id, c])),
    [state.customers]
  );

  const hasActiveDateFilter = datePreset !== 'all' || Boolean(dateFrom) || Boolean(dateTo);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.orders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (dateFrom || dateTo) {
        const orderKey = getDateGroupKey(o.createdAt);
        if (orderKey === 'unknown') return false;
        if (dateFrom && orderKey < dateFrom) return false;
        if (dateTo && orderKey > dateTo) return false;
      }
      if (!q) return true;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        (o.tableName || '').toLowerCase().includes(q) ||
        (o.cashierName || '').toLowerCase().includes(q) ||
        (o.customerPhone || '').toLowerCase().includes(q)
      );
    });
  }, [state.orders, statusFilter, dateFrom, dateTo, search]);

  const filteredTotalAmount = useMemo(
    () =>
      filteredOrders
        .filter((o) => o.status !== 'voided')
        .reduce((sum, o) => sum + (o.total || 0), 0),
    [filteredOrders]
  );

  const visibleOrders = useMemo(
    () => filteredOrders.slice(0, visibleLimit),
    [filteredOrders, visibleLimit]
  );

  // Auto-select first matching order when current selection is empty or filtered out
  useEffect(() => {
    if (filteredOrders.length === 0) {
      if (selectedOrderId) setSelectedOrderId('');
      return;
    }
    const stillVisible = filteredOrders.some((o) => o.id === selectedOrderId);
    if (!selectedOrderId || !stillVisible) {
      setSelectedOrderId(filteredOrders[0].id);
    }
  }, [filteredOrders, selectedOrderId]);

  const selectedOrder = useMemo(
    () => filteredOrders.find((o) => o.id === selectedOrderId) || filteredOrders[0] || null,
    [filteredOrders, selectedOrderId]
  );

  const groupedVisibleOrders = useMemo(() => {
    const groups: Array<{ dateKey: string; heading: string; orders: Order[] }> = [];
    const map = new Map<string, { dateKey: string; heading: string; orders: Order[] }>();
    for (const ord of visibleOrders) {
      const key = getDateGroupKey(ord.createdAt);
      let g = map.get(key);
      if (!g) {
        g = {
          dateKey: key,
          heading: formatDayGroupHeading(ord.createdAt),
          orders: [],
        };
        map.set(key, g);
        groups.push(g);
      }
      g.orders.push(ord);
    }
    return groups;
  }, [visibleOrders]);

  const handleEditSavedOrder = (ord: Order) => {
    if (ord.status !== 'open') return;
    loadOrderToDraft(ord.id);
  };

  const handleVoidOrder = (ord: Order) => {
    if (!canVoidOrders) {
      voidOrder(ord.id, 'Dibatalkan kasir');
      return;
    }
    setVoidReason('Pelanggan batal');
    setVoidTarget(ord);
  };

  const confirmVoidOrder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidTarget) return;
    voidOrder(voidTarget.id, voidReason.trim() || 'Dibatalkan kasir');
    setVoidTarget(null);
  };

  const pendingApprovals = useMemo(
    () => state.approvalRequests.filter((r) => r.status === 'pending'),
    [state.approvalRequests]
  );
  const resolvedApprovals = useMemo(
    () => state.approvalRequests.filter((r) => r.status !== 'pending').slice(0, 6),
    [state.approvalRequests]
  );

  const statusMeta: Record<OrderStatus, { text: string; badgeCls: string; textCls: string }> = {
    open: {
      text: 'Tersimpan',
      badgeCls: 'bg-amber-50 text-amber-700 border-amber-200',
      textCls: 'text-amber-700',
    },
    paid: {
      text: 'Selesai',
      badgeCls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      textCls: 'text-emerald-700',
    },
    voided: {
      text: 'Dibatalkan',
      badgeCls: 'bg-red-50 text-red-600 border-red-200',
      textCls: 'text-red-600',
    },
  };

  const selectedCustomer = selectedOrder?.customerId
    ? customerById.get(selectedOrder.customerId)
    : undefined;

  const selectedCreatedBy = useMemo(() => {
    if (!selectedOrder) return '-';
    const firstInputter = selectedOrder.items.find((it) => it.addedByName?.trim())?.addedByName;
    return firstInputter || selectedOrder.cashierName || '-';
  }, [selectedOrder]);

  const selectedPriceTier = useMemo(() => {
    if (!selectedOrder) return 'Normal';
    const matched = resolvePriceCategoryForOrderType(
      selectedOrder.orderType,
      state.settings.priceCategories
    );
    return matched?.name || 'Normal';
  }, [selectedOrder, state.settings.priceCategories]);

  const selectedFinancials = useMemo(() => {
    if (!selectedOrder) {
      return { totalDiscount: 0, rounding: 0 };
    }
    const totalDiscount =
      (selectedOrder.discountAmount || 0) + (selectedOrder.pointsDiscountAmount || 0);
    const svc = selectedOrder.serviceAmount || 0;
    const tax = selectedOrder.taxAmount || 0;
    const expectedExact = Math.max(0, selectedOrder.subtotal - totalDiscount + svc + tax);
    const rounding = selectedOrder.total - expectedExact;
    return { totalDiscount, rounding };
  }, [selectedOrder]);

  return (
    <div className="flex-1 h-full flex flex-col overflow-hidden bg-transparent">
      {/* Approval Inbox Banner (Only when pending/resolved requests exist) */}
      {(pendingApprovals.length > 0 || resolvedApprovals.length > 0) && (
        <div className="shrink-0 px-3 sm:px-4 pt-3">
          <div className="bg-white/92 rounded-2xl border border-amber-200/85 ring-1 ring-amber-200/40 overflow-hidden shadow-sm">
            <div className="px-4 py-2.5 bg-amber-50/90 border-b border-amber-200/70 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-amber-700" />
                <h3 className="text-xs font-bold text-amber-950">
                  Permintaan Pembatalan &amp; Pengurangan Item ({pendingApprovals.length} Menunggu)
                </h3>
              </div>
              {resolvedApprovals.length > 0 && (canVoidOrders || canEditSavedBills) && (
                <button
                  type="button"
                  onClick={clearResolvedApprovalRequests}
                  className="text-[11px] font-bold text-slate-600 hover:text-slate-900 underline"
                >
                  Bersihkan Riwayat Selesai
                </button>
              )}
            </div>

            <div className="divide-y divide-slate-100 max-h-40 overflow-y-auto pos-scroll">
              {pendingApprovals.map((req) => {
                const canApproveThis =
                  req.type === 'void_order' ? canVoidOrders : canEditSavedBills || canVoidOrders;
                return (
                  <div
                    key={req.id}
                    className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-amber-50/30"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap text-xs">
                        <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 text-amber-800 px-2 py-0.5 text-[10px] font-bold">
                          <AlertTriangle className="w-3 h-3" />
                          Menunggu Persetujuan
                        </span>
                        <span className="font-mono-num font-bold text-slate-900">
                          {req.orderNumber}
                        </span>
                        <span className="font-semibold text-[#1d5bd6]">
                          oleh {req.requestedByName}
                        </span>
                        <span className="text-[11px] text-slate-400 font-mono-num">
                          · {formatDateTime(req.createdAt)}
                        </span>
                      </div>
                      <p className="text-xs font-bold text-slate-800">{req.actionSummary}</p>
                      <p className="text-[11px] text-slate-600">Alasan: &ldquo;{req.reason}&rdquo;</p>
                    </div>

                    {canApproveThis ? (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => rejectApprovalRequest(req.id)}
                          className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-white hover:bg-red-50 px-3 py-1.5 text-xs font-bold text-red-600"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Tolak</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => approveApprovalRequest(req.id)}
                          className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Setujui</span>
                        </button>
                      </div>
                    ) : (
                      <span className="text-[11px] font-semibold text-amber-700 shrink-0">
                        Dikirim ke akun berakses hapus
                      </span>
                    )}
                  </div>
                );
              })}

              {resolvedApprovals.map((req) => (
                <div
                  key={req.id}
                  className="px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs bg-white/40"
                >
                  <div className="min-w-0">
                    <span className="font-mono-num font-bold text-slate-700 mr-2">
                      {req.orderNumber}
                    </span>
                    <span className="text-slate-600">{req.actionSummary}</span>
                    <span className="text-slate-400 ml-1.5">
                      ({req.requestedByName} → {req.resolvedByName || '-'})
                    </span>
                  </div>
                  <span
                    className={`font-bold text-[11px] px-2 py-0.5 rounded-md ${
                      req.status === 'approved'
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-red-50 text-red-600'
                    }`}
                  >
                    {req.status === 'approved' ? 'Disetujui' : 'Ditolak'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Main Split Workspace: Left Order List | Right Order Detail (Tanpa Menu Online Order) */}
      <div className="flex-1 min-h-0 flex flex-col md:flex-row p-3 sm:p-4 gap-3 sm:gap-4 overflow-hidden">
        {/* LEFT PANE: ORDER LIST */}
        <div
          className={`w-full md:w-[360px] lg:w-[410px] shrink-0 bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm flex-col overflow-hidden ${
            mobileShowDetail ? 'hidden md:flex' : 'flex h-full'
          }`}
        >
          {/* Search & Filter Toolbar */}
          <div className="p-3 border-b border-blue-100/80 space-y-2.5 shrink-0 bg-white">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setVisibleLimit(50);
                  }}
                  placeholder={
                    tablesEnabled
                      ? 'Cari Order, pelanggan, meja...'
                      : 'Cari Order atau pelanggan...'
                  }
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/75 pl-9 pr-8 py-2 text-xs sm:text-sm focus:border-[#1d5bd6] focus:bg-white focus:outline-none min-h-[40px]"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    aria-label="Hapus pencarian"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowFilters((v) => !v)}
                className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                  showFilters || statusFilter !== 'paid' || hasActiveDateFilter
                    ? 'bg-blue-50 border-[#1d5bd6] text-[#1d5bd6]'
                    : 'bg-white border-slate-200 text-slate-600 hover:border-[#1d5bd6]'
                }`}
                title="Filter tanggal & status pesanan"
                aria-label="Filter tanggal & status pesanan"
              >
                <Filter className="w-4 h-4" />
              </button>
            </div>

            {/* Quick Date Range Bar (Always visible & easy to switch) */}
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 overflow-x-auto pos-scroll pb-0.5">
                <Calendar className="w-3.5 h-3.5 text-[#1d5bd6] shrink-0" />
                {(
                  [
                    { id: 'all', label: 'Semua' },
                    { id: 'today', label: 'Hari Ini' },
                    { id: 'yesterday', label: 'Kemarin' },
                    { id: '7days', label: '7 Hari' },
                    { id: 'month', label: 'Bulan Ini' },
                    { id: 'custom', label: 'Custom' },
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyDatePreset(preset.id)}
                    className={`px-2 py-1 rounded-lg text-[11px] font-bold border whitespace-nowrap shrink-0 transition-colors ${
                      datePreset === preset.id
                        ? 'bg-[#1d5bd6] text-white border-[#1d5bd6]'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-blue-300'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              {(datePreset === 'custom' || dateFrom || dateTo) && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                      Dari Tanggal
                    </label>
                    <input
                      type="date"
                      value={dateFrom}
                      max={dateTo || undefined}
                      onChange={(e) => {
                        setDatePreset('custom');
                        setDateFrom(e.target.value);
                        setVisibleLimit(50);
                      }}
                      className="w-full rounded-lg border border-blue-200 bg-white px-2 py-1.5 text-[11px] font-mono-num text-slate-800 focus:border-[#1d5bd6] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                      Sampai Tanggal
                    </label>
                    <input
                      type="date"
                      value={dateTo}
                      min={dateFrom || undefined}
                      onChange={(e) => {
                        setDatePreset('custom');
                        setDateTo(e.target.value);
                        setVisibleLimit(50);
                      }}
                      className="w-full rounded-lg border border-blue-200 bg-white px-2 py-1.5 text-[11px] font-mono-num text-slate-800 focus:border-[#1d5bd6] focus:outline-none"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between text-[11px] text-slate-500 px-0.5">
                <span className="font-mono-num font-semibold">
                  {filteredOrders.length} order
                  {hasActiveDateFilter && !hideOrderTotal
                    ? ` · ${formatRupiah(filteredTotalAmount)}`
                    : ''}
                </span>
                {hasActiveDateFilter && (
                  <button
                    type="button"
                    onClick={() => applyDatePreset('all')}
                    className="font-bold text-[#1d5bd6] hover:underline"
                  >
                    Reset Tanggal
                  </button>
                )}
              </div>
            </div>

            {(showFilters || statusFilter !== 'paid') && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100">
                {(
                  [
                    { id: 'paid', label: 'Selesai' },
                    { id: 'open', label: 'Tersimpan' },
                    { id: 'voided', label: 'Batal' },
                    { id: 'all', label: 'Semua' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setStatusFilter(tab.id);
                      setVisibleLimit(50);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                      statusFilter === tab.id
                        ? 'bg-[#1d5bd6] text-white border-[#1d5bd6]'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-blue-300'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Scrollable Day-Grouped Order Cards */}
          <div className="flex-1 min-h-0 overflow-y-auto pos-scroll p-3 space-y-4">
            {filteredOrders.length === 0 ? (
              <div className="py-12 px-4 text-center">
                <ReceiptText className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                <p className="text-sm font-semibold text-slate-700">Belum ada data order</p>
                <p className="text-xs text-slate-400 mt-0.5">
                  Transaksi baru atau order tersimpan akan tampil di sini.
                </p>
              </div>
            ) : (
              groupedVisibleOrders.map((grp) => (
                <div key={grp.dateKey} className="space-y-2">
                  <p className="text-xs font-extrabold text-slate-800 px-1">{grp.heading}</p>
                  <div className="space-y-2">
                    {grp.orders.map((ord) => {
                      const isSelected = selectedOrder?.id === ord.id;
                      const st = statusMeta[ord.status];
                      return (
                        <button
                          key={ord.id}
                          type="button"
                          onClick={() => {
                            setSelectedOrderId(ord.id);
                            setMobileShowDetail(true);
                          }}
                          className={`w-full text-left rounded-xl border p-3 transition-all ${
                            isSelected
                              ? 'border-[#1d5bd6] ring-1 ring-[#1d5bd6]/35 bg-blue-50/45 shadow-xs'
                              : 'border-slate-200/90 bg-white hover:border-blue-300 hover:bg-slate-50/50'
                          }`}
                        >
                          {/* Card Top Row */}
                          <div className="flex items-start justify-between gap-2 text-xs">
                            <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                              <span className="text-[11px] text-slate-500">NO. PESANAN:</span>
                              <span className="font-mono-num font-extrabold text-slate-900">
                                {ord.orderNumber}
                              </span>
                              {ord.queueNumber ? (
                                <span className="px-1.5 py-0.5 rounded bg-blue-100/80 text-[#1d5bd6] text-[10px] font-bold font-mono-num">
                                  #{ord.queueNumber}
                                </span>
                              ) : null}
                            </div>
                            <span className="font-mono-num text-[11px] text-slate-500 shrink-0">
                              {formatDmySlash(ord.createdAt)}
                            </span>
                          </div>

                          {/* Card Middle Row */}
                          <div className="mt-2 grid grid-cols-2 gap-2 items-center text-xs">
                            <div className="space-y-1 min-w-0">
                              <div className="flex items-center gap-1.5 text-slate-700 truncate">
                                <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span className="truncate font-medium">
                                  {ord.customerName?.trim() || '-'}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5 text-slate-500 truncate">
                                <Utensils className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span className="truncate">
                                  {tablesEnabled && ord.tableName
                                    ? ord.tableName
                                    : ord.orderType || '-'}
                                </span>
                              </div>
                            </div>

                            <div className="space-y-1 text-right">
                              <div className="inline-flex items-center justify-end gap-1 text-slate-600 font-mono-num">
                                <Clock className="w-3.5 h-3.5 text-slate-400" />
                                <span>{formatHm(ord.createdAt)}</span>
                              </div>
                              <p className="font-mono-num font-extrabold text-slate-900">
                                {!hideOrderTotal ? formatRupiah(ord.total) : '••••••'}
                              </p>
                            </div>
                          </div>

                          {/* Card Bottom Row */}
                          <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px]">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={`inline-flex items-center gap-1 font-bold shrink-0 ${st.textCls}`}
                              >
                                <FileText className="w-3 h-3" />
                                <span>{st.text}</span>
                              </span>
                              {(ord.spkNumber || isPercetakanSpkOrDpOrder(ord)) && (
                                <span
                                  className={`px-1.5 py-0.5 rounded border text-[10px] font-bold truncate ${
                                    getSpkStatusMeta(ord.spkStatus).bgCls
                                  } ${getSpkStatusMeta(ord.spkStatus).textCls}`}
                                >
                                  {getSpkStatusMeta(ord.spkStatus).shortLabel}
                                </span>
                              )}
                            </div>
                            <span className="text-slate-500 truncate">
                              {(() => {
                                const rem = getOrderRemainingBalance(ord);
                                if (ord.status === 'open' && rem > 0 && isPercetakanSpkOrDpOrder(ord)) {
                                  return !hideOrderTotal
                                    ? `Sisa ${formatRupiah(rem)} · ${ord.items.length} item`
                                    : `Piutang · ${ord.items.length} item`;
                                }
                                return `${ord.paymentMethod || 'Belum Bayar'} · ${ord.items.length} item`;
                              })()}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}

            {filteredOrders.length > visibleOrders.length && (
              <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((n) => n + 50)}
                  className="flex-1 rounded-xl border border-blue-200 bg-blue-50/60 hover:bg-blue-100 py-2 font-bold text-[#1d5bd6]"
                >
                  Muat +50 Order Lagi
                </button>
                <button
                  type="button"
                  onClick={() => setVisibleLimit(filteredOrders.length)}
                  className="rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-2 font-semibold text-slate-700"
                >
                  Semua ({filteredOrders.length})
                </button>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT PANE: SELECTED ORDER DETAIL */}
        <div
          className={`flex-1 min-w-0 bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm flex-col overflow-hidden ${
            mobileShowDetail ? 'flex h-full' : 'hidden md:flex h-full'
          }`}
        >
          {!selectedOrder ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <ReceiptText className="w-12 h-12 text-slate-300 mb-2.5" />
              <p className="text-sm font-bold text-slate-800">Pilih Pesanan</p>
              <p className="text-xs text-slate-500 mt-1">
                Klik salah satu order di sebelah kiri untuk melihat rincian menu &amp; pembayaran.
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Back Bar */}
              <div className="md:hidden px-3.5 py-2.5 border-b border-blue-100 flex items-center justify-between bg-blue-50/40 shrink-0">
                <button
                  type="button"
                  onClick={() => setMobileShowDetail(false)}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1d5bd6]"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Kembali ke Daftar Order</span>
                </button>
                <span className="text-xs font-mono-num font-bold text-slate-700">
                  #{selectedOrder.orderNumber}
                </span>
              </div>

              {/* Detail Header */}
              <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3 shrink-0 bg-white">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-lg sm:text-xl font-extrabold font-mono-num text-slate-900">
                      #{selectedOrder.orderNumber}
                    </h3>
                    {selectedOrder.queueNumber ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-[#1d5bd6] text-[11px] font-bold font-mono-num">
                        Antrian #{selectedOrder.queueNumber}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 flex-wrap">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-bold ${
                        statusMeta[selectedOrder.status].badgeCls
                      }`}
                    >
                      {statusMeta[selectedOrder.status].text}
                    </span>
                    {(selectedOrder.spkNumber || isPercetakanSpkOrDpOrder(selectedOrder)) && (
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-bold ${
                          getSpkStatusMeta(selectedOrder.spkStatus).bgCls
                        } ${getSpkStatusMeta(selectedOrder.spkStatus).textCls}`}
                      >
                        {selectedOrder.spkNumber || `SPK-${selectedOrder.orderNumber}`} ·{' '}
                        {getSpkStatusMeta(selectedOrder.spkStatus).shortLabel}
                      </span>
                    )}
                    <span className="text-xs text-slate-500">
                      {selectedOrder.items.length} baris item
                    </span>
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedOrder.status === 'open' && (
                    <>
                      {tablesEnabled && (
                        <button
                          type="button"
                          onClick={() => setMoveTableTarget(selectedOrder)}
                          className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-blue-50/75 hover:bg-blue-100 px-3 py-2 text-xs font-bold text-[#1d5bd6] min-h-[38px]"
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5" />
                          <span>{selectedOrder.tableId ? 'Pindah Meja' : 'Ke Meja'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleEditSavedOrder(selectedOrder)}
                        className="inline-flex items-center gap-1 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-3 py-2 text-xs font-bold text-white min-h-[38px]"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Buka / Bayar</span>
                      </button>
                    </>
                  )}

                  {supportsPrinterAreas && selectedOrder.status !== 'voided' && (
                    <button
                      type="button"
                      onClick={() => void dispatchOrderToTenants(selectedOrder, false)}
                      className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-blue-50/60 hover:bg-blue-100 px-3 py-2 text-xs font-bold text-[#1d5bd6] min-h-[38px]"
                      title="Kirim tiket pesanan ke printer area tenant"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Tenant</span>
                    </button>
                  )}

                  {supportsSpkAndDp && isPercetakanSpkOrDpOrder(selectedOrder) && (
                    <button
                      type="button"
                      onClick={() => setActiveNav('spk')}
                      className="inline-flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 px-3 py-2 text-xs font-bold text-amber-800 min-h-[38px]"
                    >
                      <span>SPK &amp; Pelunasan</span>
                    </button>
                  )}

                  {supportsSpkAndDp && isPercetakanSpkOrDpOrder(selectedOrder) && (
                    <button
                      type="button"
                      onClick={() => onPrintOrder(selectedOrder, 'spk')}
                      className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-blue-50/75 hover:bg-blue-100 px-3 py-2 text-xs font-bold text-[#1d5bd6] min-h-[38px]"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>SPK</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onPrintOrder(selectedOrder, 'receipt')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:border-[#1d5bd6] hover:text-[#1d5bd6] px-3 py-2 text-xs font-bold text-slate-700 min-h-[38px]"
                    title={selectedOrder.status === 'paid' ? 'Cetak ulang struk' : 'Cetak bill'}
                  >
                    <Printer className="w-4 h-4" />
                    <span>{selectedOrder.status === 'paid' ? 'Reprint' : 'Struk'}</span>
                  </button>

                  {selectedOrder.status !== 'voided' && (
                    <button
                      type="button"
                      onClick={() => handleVoidOrder(selectedOrder)}
                      className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-white hover:bg-red-50 px-3 py-2 text-xs font-bold text-red-600 min-h-[38px]"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>Batal</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Scrollable Order Content */}
              <div className="flex-1 min-h-0 overflow-y-auto pos-scroll p-4 sm:p-6 space-y-5">
                {/* 2-Column Metadata Grid (Exact Match to Layout) */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-2 text-xs sm:text-sm pb-4 border-b border-slate-200">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-slate-500">Tgl Order</span>
                      <span className="font-mono-num font-bold text-slate-900 text-right">
                        {formatDmySlashHm(selectedOrder.createdAt)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-slate-500">Tgl Closing</span>
                      <span className="font-mono-num font-bold text-slate-900 text-right">
                        {selectedOrder.paidAt
                          ? formatDmySlashHm(selectedOrder.paidAt)
                          : selectedOrder.voidedAt
                          ? formatDmySlashHm(selectedOrder.voidedAt)
                          : '-'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-slate-500">No. Antrian</span>
                      <span className="font-mono-num font-bold text-slate-900 text-right">
                        {selectedOrder.queueNumber ? String(selectedOrder.queueNumber) : '-'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-slate-500">Dibuat Oleh</span>
                      <span className="font-bold text-slate-900 text-right truncate">
                        {selectedCreatedBy}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-slate-500">Diselesaikan Oleh</span>
                      <span className="font-bold text-slate-900 text-right truncate">
                        {selectedOrder.status === 'paid'
                          ? selectedOrder.cashierName || '-'
                          : '-'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-slate-500">Meja</span>
                      <span className="font-bold text-slate-900 text-right">
                        {selectedOrder.tableName || '-'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-slate-500">Pax/Tamu</span>
                      <span className="font-mono-num font-bold text-slate-900 text-right">
                        {selectedOrder.guestCount || 1}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-slate-500">Pelanggan</span>
                      <span className="font-bold text-slate-900 text-right truncate">
                        {selectedOrder.customerName?.trim() || '-'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-slate-500">Email</span>
                      <span className="font-medium text-slate-700 text-right truncate">
                        {selectedCustomer?.email || '-'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-slate-500">No. Handphone</span>
                      <span className="font-mono-num font-medium text-slate-700 text-right truncate">
                        {selectedOrder.customerPhone || selectedCustomer?.phone || '-'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-slate-500">Tipe Order</span>
                      <span className="font-bold text-slate-900 text-right">
                        {selectedOrder.isOnlineOrder
                          ? selectedOrder.onlineOrderSource === 'qr_table'
                            ? 'Order Online (QR Meja)'
                            : 'Order Online'
                          : 'POS'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-slate-500">Tipe Penjualan</span>
                      <span className="font-bold text-slate-900 text-right">
                        {selectedOrder.orderType || selectedPriceTier}
                      </span>
                    </div>
                  </div>
                </div>

                {selectedOrder.status === 'voided' && (
                  <div className="rounded-xl border border-red-200 bg-red-50/80 px-4 py-2.5 text-xs text-red-700 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <strong>Alasan Batal:</strong> {selectedOrder.voidReason || '-'}
                    </span>
                    {selectedOrder.approvedBy && (
                      <span className="font-semibold">Disetujui: {selectedOrder.approvedBy}</span>
                    )}
                  </div>
                )}

                {selectedOrder.notes && (
                  <div className="rounded-xl border border-blue-200/70 bg-blue-50/45 px-4 py-2 text-xs text-slate-700">
                    <strong>Catatan Order:</strong> {selectedOrder.notes}
                  </div>
                )}

                {/* Order Items List */}
                <div className="divide-y divide-slate-200/80 border-b border-slate-200">
                  {selectedOrder.items.length === 0 ? (
                    <p className="py-6 text-center text-xs text-slate-400">
                      Tidak ada item pada pesanan ini.
                    </p>
                  ) : (
                    selectedOrder.items.map((it) => {
                      const lineGross = it.unitPrice * it.qty;
                      const lineDisc = calcCartLineDiscount(it);
                      return (
                        <div
                          key={it.lineId}
                          className="py-3 flex items-start justify-between gap-4 text-xs sm:text-sm"
                        >
                          <div className="flex items-start gap-3 sm:gap-5 min-w-0">
                            <span className="font-mono-num font-semibold text-slate-600 w-9 shrink-0">
                              x{it.qty}
                            </span>
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 break-words">
                                {it.name}
                                {!formatPrintSpecSummary(it) && it.variantName
                                  ? ` (${it.variantName})`
                                  : ''}
                              </p>
                              {formatPrintSpecSummary(it) && (
                                <p className="text-[11px] font-medium text-[#1d5bd6] mt-0.5">
                                  {formatPrintSpecSummary(it)}
                                </p>
                              )}
                              {it.modifiers && it.modifiers.length > 0 && (
                                <p className="text-[11px] text-slate-500 mt-0.5">
                                  + {it.modifiers.map((m) => formatModifierLabel(m)).join(', ')}
                                </p>
                              )}
                              {it.note && (
                                <p className="text-[11px] text-amber-700 mt-0.5">
                                  Catatan: {it.note}
                                </p>
                              )}
                              {lineDisc > 0 && !hideOrderTotal && (
                                <p className="text-[11px] text-emerald-700 mt-0.5">
                                  Diskon item: -{formatRupiah(lineDisc)}
                                </p>
                              )}
                              {it.commissionEmployeeName && (
                                <p className="text-[11px] text-indigo-600 mt-0.5">
                                  Staf: {it.commissionEmployeeName}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <p className="font-mono-num font-semibold text-slate-900">
                              {!hideOrderTotal
                                ? it.isPointReward || it.isPromoGift
                                  ? 'Gratis'
                                  : formatRupiah(lineGross)
                                : '••••••'}
                            </p>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Bottom Split: Left Pembayaran | Right Subtotal..Total (Tanpa Tip) */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-1 text-xs sm:text-sm">
                  {/* Left: Pembayaran */}
                  <div className="space-y-2.5">
                    <h4 className="font-extrabold text-slate-900 text-sm">Pembayaran</h4>
                    {selectedOrder.payments && selectedOrder.payments.length > 0 ? (
                      <div className="space-y-1.5">
                        {selectedOrder.payments.map((pm, idx) => (
                          <div
                            key={`${pm.method}-${idx}`}
                            className="flex items-center justify-between gap-4"
                          >
                            <span className="text-slate-700 font-medium">
                              {pm.method}
                              {pm.reference ? ` (${pm.reference})` : ''}
                            </span>
                            <span className="font-mono-num font-bold text-slate-900">
                              {!hideOrderTotal ? formatRupiah(pm.amount) : '••••••'}
                            </span>
                          </div>
                        ))}
                        {selectedOrder.changeAmount && selectedOrder.changeAmount > 0 ? (
                          <div className="flex items-center justify-between gap-4 text-xs text-slate-500 pt-1">
                            <span>Kembalian</span>
                            <span className="font-mono-num">
                              {!hideOrderTotal
                                ? formatRupiah(selectedOrder.changeAmount)
                                : '••••••'}
                            </span>
                          </div>
                        ) : null}
                      </div>
                    ) : selectedOrder.paymentMethod ? (
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-slate-700 font-medium">
                          {selectedOrder.paymentMethod}
                        </span>
                        <span className="font-mono-num font-bold text-slate-900">
                          {!hideOrderTotal ? formatRupiah(selectedOrder.total) : '••••••'}
                        </span>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500">
                        {selectedOrder.onlinePaymentChoice
                          ? `Belum dibayar · Pilihan Pelanggan: ${selectedOrder.onlinePaymentChoice}`
                          : 'Belum ada pembayaran'}
                      </p>
                    )}
                  </div>

                  {/* Right: Financial Summary (Tanpa Tip) */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-slate-600">Subtotal</span>
                      <span className="font-mono-num font-bold text-slate-900">
                        {!hideOrderTotal ? formatRupiah(selectedOrder.subtotal) : '••••••'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-slate-600">Diskon</span>
                      <span className="font-mono-num text-slate-900">
                        {!hideOrderTotal
                          ? selectedFinancials.totalDiscount > 0
                            ? `-(${formatRupiah(selectedFinancials.totalDiscount)})`
                            : formatRupiah(0)
                          : '••••••'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-slate-600">Biaya Layanan</span>
                      <span className="font-mono-num text-slate-900">
                        {!hideOrderTotal
                          ? formatRupiah(selectedOrder.serviceAmount || 0)
                          : '••••••'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-slate-600">Pajak</span>
                      <span className="font-mono-num text-slate-900">
                        {!hideOrderTotal ? formatRupiah(selectedOrder.taxAmount || 0) : '••••••'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-slate-600">Pembulatan</span>
                      <span className="font-mono-num text-slate-900">
                        {!hideOrderTotal ? formatRupiah(selectedFinancials.rounding) : '••••••'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4 border-t border-slate-900 pt-2 font-extrabold text-sm sm:text-base text-slate-900">
                      <span>Total</span>
                      <span className="font-mono-num text-[#1d5bd6]">
                        {!hideOrderTotal ? formatRupiah(selectedOrder.total) : '••••••'}
                      </span>
                    </div>
                    {isPercetakanSpkOrDpOrder(selectedOrder) &&
                      getOrderRemainingBalance(selectedOrder) > 0 && (
                        <>
                          <div className="flex items-center justify-between gap-4 text-emerald-700 font-semibold">
                            <span>Sudah Dibayar (DP)</span>
                            <span className="font-mono-num">
                              {!hideOrderTotal
                                ? formatRupiah(getOrderPaidTotal(selectedOrder))
                                : '••••••'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-4 text-amber-700 font-extrabold">
                            <span>Sisa Piutang</span>
                            <span className="font-mono-num">
                              {!hideOrderTotal
                                ? formatRupiah(getOrderRemainingBalance(selectedOrder))
                                : '••••••'}
                            </span>
                          </div>
                        </>
                      )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Void Reason Modal */}
      {voidTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs">
          <form
            onSubmit={confirmVoidOrder}
            className="w-full max-w-md rounded-2xl bg-white/95 border border-white/90 ring-1 ring-blue-200/50 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-blue-100/70 bg-blue-50/40">
              <h3 className="text-base font-bold text-slate-900">
                Batalkan Order {voidTarget.orderNumber}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {voidTarget.customerName?.trim() || '-'}
                {!hideOrderTotal ? ` · ${formatRupiah(voidTarget.total)}` : ''}
              </p>
            </div>
            <div className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Alasan Pembatalan
                </label>
                <input
                  type="text"
                  required
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                  placeholder="Contoh: Salah input menu / pelanggan batal"
                  className="w-full rounded-xl border border-blue-200/70 bg-white/75 px-3.5 py-2.5 text-sm focus:border-[#1d5bd6] focus:outline-none min-h-[44px]"
                />
              </div>
              {!canVoidOrders && (
                <p className="text-xs text-amber-800 bg-amber-50/80 border border-amber-200/80 rounded-xl px-3 py-2">
                  Akun Anda tidak memiliki akses hapus langsung. Permintaan pembatalan ini akan
                  dikirim ke akun yang memiliki akses hapus untuk disetujui.
                </p>
              )}
              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setVoidTarget(null)}
                  className="flex-1 rounded-xl border border-blue-200/70 bg-white/65 hover:bg-white/90 py-2.5 text-sm font-semibold text-slate-700 min-h-[44px] transition"
                >
                  Kembali
                </button>
                <button
                  type="submit"
                  className="flex-1 rounded-xl bg-red-600/95 hover:bg-red-700 py-2.5 text-sm font-bold text-white min-h-[44px] transition"
                >
                  {canVoidOrders ? 'Lanjut Batalkan' : 'Kirim Permintaan Batal'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Move Saved Order to Table Modal */}
      {moveTableTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl bg-white/95 border border-white/90 ring-1 ring-blue-200/50 shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-5 py-4 border-b border-blue-100/70 bg-blue-50/40 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 truncate">
                  Pindahkan {moveTableTarget.orderNumber} ke Meja
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {moveTableTarget.customerName} · {moveTableTarget.tableName || 'Belum pilih meja'}
                  {!hideOrderTotal ? ` · ${formatRupiah(moveTableTarget.total)}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMoveTableTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-white/70 shrink-0"
                aria-label="Tutup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto pos-scroll">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {state.tables.map((tbl) => {
                  const isCurrent = tbl.id === moveTableTarget.tableId;
                  const isOccupied = tbl.status !== 'available' && !isCurrent;
                  return (
                    <button
                      key={tbl.id}
                      type="button"
                      disabled={isOccupied || isCurrent}
                      onClick={() => {
                        const ok = assignOrderToTable(moveTableTarget.id, tbl.id);
                        if (ok) setMoveTableTarget(null);
                      }}
                      className={`rounded-xl border p-3 text-left transition-colors flex flex-col justify-between min-h-[84px] ${
                        isCurrent
                          ? 'border-[#1d5bd6] bg-blue-50/85 text-[#1d5bd6] cursor-default'
                          : isOccupied
                          ? 'border-rose-200/80 bg-rose-50/65 text-rose-400 cursor-not-allowed opacity-70'
                          : 'border-blue-200/70 bg-white/65 hover:border-[#1d5bd6] hover:bg-white/90 text-slate-900'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-1">
                        <span className="text-sm font-extrabold">{tbl.name}</span>
                        {isCurrent ? (
                          <Check className="w-4 h-4 text-[#1d5bd6] shrink-0" />
                        ) : isOccupied ? (
                          <span className="text-[10px] font-bold text-rose-600">Terisi</span>
                        ) : (
                          <span className="text-[10px] font-bold text-emerald-600">Kosong</span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1 flex items-center gap-1">
                        <span>{tbl.area}</span>
                        <span>·</span>
                        <Users className="w-3 h-3" />
                        <span>{tbl.capacity}</span>
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
