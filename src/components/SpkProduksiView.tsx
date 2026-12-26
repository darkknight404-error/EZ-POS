import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  FileText,
  Printer,
  Save,
  Search,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { Order, PaymentMethod, SpkProductionStatus } from '../types/pos';
import {
  calcCartLineDiscount,
  formatDateTime,
  formatModifierLabel,
  formatRupiah,
} from '../utils/format';
import {
  formatPrintSpecSummary,
  getOrderPaidTotal,
  getOrderRemainingBalance,
  getSpkStatusMeta,
  isPercetakanSpkOrDpOrder,
  SPK_STATUS_STEPS,
} from '../utils/printing';

interface SpkProduksiViewProps {
  onPrintOrder: (order: Order, mode?: 'receipt' | 'spk') => void;
}

type SpkFilterTab = 'all' | 'piutang' | SpkProductionStatus;
type SinglePayMethod = Exclude<PaymentMethod, 'Split Payment'>;

export const SpkProduksiView: React.FC<SpkProduksiViewProps> = ({ onPrintOrder }) => {
  const {
    state,
    activeShift,
    updateOrderSpk,
    addOrderInstallmentPayment,
    notify,
  } = usePOS();

  const [filterTab, setFilterTab] = useState<SpkFilterTab>('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [mobileShowDetail, setMobileShowDetail] = useState(false);

  // Editable SPK detail state synced with selectedOrder
  const [editDeadline, setEditDeadline] = useState('');
  const [editOperator, setEditOperator] = useState('');
  const [editNotes, setEditNotes] = useState('');

  // Installment / Pelunasan modal
  const [payModalOrder, setPayModalOrder] = useState<Order | null>(null);
  const [payMethod, setPayMethod] = useState<SinglePayMethod>('Tunai');
  const [payAmountStr, setPayAmountStr] = useState('');
  const [payCashStr, setPayCashStr] = useState('');
  const [payRef, setPayRef] = useState('');
  const [payNote, setPayNote] = useState('');

  const spkOrders = useMemo(() => {
    return state.orders.filter(
      (o) => o.status !== 'voided' && (isPercetakanSpkOrDpOrder(o) || o.orderType === 'Cetak')
    );
  }, [state.orders]);

  const kpiStats = useMemo(() => {
    let activeProduction = 0;
    let readyPickup = 0;
    let totalReceivable = 0;
    let unpaidCount = 0;
    for (const o of spkOrders) {
      const rem = getOrderRemainingBalance(o);
      if (rem > 0) {
        totalReceivable += rem;
        unpaidCount += 1;
      }
      if (o.spkStatus === 'siap_ambil') {
        readyPickup += 1;
      }
      if (o.spkStatus !== 'selesai_diambil') {
        activeProduction += 1;
      }
    }
    return { activeProduction, readyPickup, totalReceivable, unpaidCount };
  }, [spkOrders]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return spkOrders.filter((o) => {
      const rem = getOrderRemainingBalance(o);
      if (filterTab === 'piutang' && rem <= 0) return false;
      if (
        filterTab !== 'all' &&
        filterTab !== 'piutang' &&
        (o.spkStatus || 'antri_desain') !== filterTab
      ) {
        return false;
      }
      if (!q) return true;
      return (
        (o.spkNumber || '').toLowerCase().includes(q) ||
        o.orderNumber.toLowerCase().includes(q) ||
        (o.customerName || '').toLowerCase().includes(q) ||
        (o.customerPhone || '').toLowerCase().includes(q) ||
        (o.spkOperator || '').toLowerCase().includes(q)
      );
    });
  }, [spkOrders, filterTab, search]);

  useEffect(() => {
    if (filteredOrders.length === 0) {
      if (selectedId) setSelectedId('');
      return;
    }
    if (!selectedId || !filteredOrders.some((o) => o.id === selectedId)) {
      setSelectedId(filteredOrders[0].id);
    }
  }, [filteredOrders, selectedId]);

  const selectedOrder = useMemo(
    () => filteredOrders.find((o) => o.id === selectedId) || filteredOrders[0] || null,
    [filteredOrders, selectedId]
  );

  useEffect(() => {
    if (!selectedOrder) {
      setEditDeadline('');
      setEditOperator('');
      setEditNotes('');
      return;
    }
    setEditDeadline(selectedOrder.spkDeadline || '');
    setEditOperator(selectedOrder.spkOperator || '');
    setEditNotes(selectedOrder.spkNotes || '');
  }, [
    selectedOrder?.id,
    selectedOrder?.spkDeadline,
    selectedOrder?.spkOperator,
    selectedOrder?.spkNotes,
  ]);

  const openInstallmentModal = (ord: Order) => {
    const rem = getOrderRemainingBalance(ord);
    if (rem <= 0) return;
    if (!activeShift) {
      notify('Buka shift terlebih dahulu di menu Shift untuk mencatat pelunasan.', 'error');
      return;
    }
    setPayModalOrder(ord);
    setPayMethod('Tunai');
    setPayAmountStr(String(rem));
    setPayCashStr('');
    setPayRef('');
    setPayNote('');
  };

  const payModalRemaining = payModalOrder ? getOrderRemainingBalance(payModalOrder) : 0;
  const payNumericAmount = Math.min(
    payModalRemaining,
    Number(payAmountStr.replace(/\D/g, '')) || 0
  );
  const payCashEntered = Number(payCashStr.replace(/\D/g, '')) || 0;
  const payCustomer = payModalOrder?.customerId
    ? state.customers.find((c) => c.id === payModalOrder.customerId)
    : undefined;

  const handleConfirmInstallment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModalOrder) return;
    if (payNumericAmount <= 0) {
      notify('Masukkan nominal pembayaran lebih dari Rp 0.', 'error');
      return;
    }
    if (payMethod === 'Deposit') {
      if (!payCustomer || payCustomer.depositBalance < payNumericAmount) {
        notify('Saldo deposit pelanggan tidak mencukupi.', 'error');
        return;
      }
    }
    const effectiveCashReceived =
      payMethod === 'Tunai' ? Math.max(payNumericAmount, payCashEntered || payNumericAmount) : undefined;
    const changeAmt =
      payMethod === 'Tunai' && effectiveCashReceived
        ? Math.max(0, effectiveCashReceived - payNumericAmount)
        : undefined;

    const updated = addOrderInstallmentPayment({
      orderId: payModalOrder.id,
      paymentMethod: payMethod,
      payments: [
        {
          method: payMethod,
          amount: payNumericAmount,
          reference: payRef.trim() || undefined,
        },
      ],
      cashReceived: effectiveCashReceived,
      changeAmount: changeAmt,
      note:
        payNote.trim() ||
        (payNumericAmount >= payModalRemaining ? 'Pelunasan' : 'Cicilan / Tambah DP'),
    });

    if (updated) {
      setPayModalOrder(null);
      if (updated.status === 'paid') {
        onPrintOrder(updated, 'receipt');
      }
    }
  };

  const handleSaveSpkMeta = () => {
    if (!selectedOrder) return;
    updateOrderSpk(selectedOrder.id, {
      spkDeadline: editDeadline.trim() || undefined,
      spkOperator: editOperator.trim() || undefined,
      spkNotes: editNotes.trim() || undefined,
    });
  };

  const selectedCustomer = selectedOrder?.customerId
    ? state.customers.find((c) => c.id === selectedOrder.customerId)
    : undefined;
  const selectedPaidTotal = selectedOrder ? getOrderPaidTotal(selectedOrder) : 0;
  const selectedRemaining = selectedOrder ? getOrderRemainingBalance(selectedOrder) : 0;

  return (
    <div className="flex-1 h-full flex flex-col overflow-hidden bg-transparent">
      {/* Top Header & KPI Strip */}
      <div className="px-3 sm:px-4 pt-3 sm:pt-4 space-y-3 shrink-0">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="rounded-xl bg-white/95 border border-white/90 ring-1 ring-blue-200/45 px-3.5 py-2.5 shadow-2xs">
            <p className="text-[11px] font-semibold text-slate-500">SPK Dalam Produksi</p>
            <p className="text-lg sm:text-xl font-extrabold font-mono-num text-slate-900 mt-0.5">
              {kpiStats.activeProduction}
            </p>
          </div>
          <div className="rounded-xl bg-white/95 border border-white/90 ring-1 ring-blue-200/45 px-3.5 py-2.5 shadow-2xs">
            <p className="text-[11px] font-semibold text-slate-500">Siap Diambil</p>
            <p className="text-lg sm:text-xl font-extrabold font-mono-num text-emerald-700 mt-0.5">
              {kpiStats.readyPickup}
            </p>
          </div>
          <div className="rounded-xl bg-white/95 border border-white/90 ring-1 ring-blue-200/45 px-3.5 py-2.5 shadow-2xs">
            <p className="text-[11px] font-semibold text-slate-500">Order Belum Lunas</p>
            <p className="text-lg sm:text-xl font-extrabold font-mono-num text-amber-700 mt-0.5">
              {kpiStats.unpaidCount}
            </p>
          </div>
          <div className="rounded-xl bg-white/95 border border-white/90 ring-1 ring-blue-200/45 px-3.5 py-2.5 shadow-2xs">
            <p className="text-[11px] font-semibold text-slate-500">Total Piutang / Sisa Tagihan</p>
            <p className="text-lg sm:text-xl font-extrabold font-mono-num text-[#1d5bd6] mt-0.5">
              {formatRupiah(kpiStats.totalReceivable)}
            </p>
          </div>
        </div>
      </div>

      {/* Main Split Workspace: Left SPK List | Right SPK Detail */}
      <div className="flex-1 min-h-0 flex flex-col md:flex-row p-3 sm:p-4 gap-3 sm:gap-4 overflow-hidden">
        {/* LEFT PANE */}
        <div
          className={`w-full md:w-[370px] lg:w-[420px] shrink-0 bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm flex-col overflow-hidden ${
            mobileShowDetail ? 'hidden md:flex' : 'flex h-full'
          }`}
        >
          <div className="p-3 border-b border-blue-100/80 space-y-2.5 shrink-0 bg-white">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari No. SPK, Order, Pelanggan, Operator..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50/75 pl-9 pr-8 py-2 text-xs sm:text-sm focus:border-[#1d5bd6] focus:bg-white focus:outline-none min-h-[40px]"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {(
                [
                  { id: 'all', label: 'Semua' },
                  { id: 'piutang', label: 'Piutang / DP' },
                  ...SPK_STATUS_STEPS.map((s) => ({ id: s.id, label: s.shortLabel })),
                ] as Array<{ id: SpkFilterTab; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterTab(tab.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border whitespace-nowrap shrink-0 transition-colors ${
                    filterTab === tab.id
                      ? 'bg-[#1d5bd6] text-white border-[#1d5bd6]'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-blue-300'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto pos-scroll p-3 space-y-2">
            {filteredOrders.length === 0 ? (
              <div className="py-12 px-4 text-center">
                <ClipboardList className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                <p className="text-sm font-semibold text-slate-700">Belum ada SPK / Order Cetak</p>
                <p className="text-xs text-slate-400 mt-1">
                  Order Percetakan yang disimpan sebagai DP, Piutang, atau Lunas akan muncul di sini.
                </p>
              </div>
            ) : (
              filteredOrders.map((ord) => {
                const isSelected = selectedOrder?.id === ord.id;
                const spkMeta = getSpkStatusMeta(ord.spkStatus);
                const rem = getOrderRemainingBalance(ord);
                const paid = getOrderPaidTotal(ord);
                return (
                  <button
                    key={ord.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(ord.id);
                      setMobileShowDetail(true);
                    }}
                    className={`w-full text-left rounded-xl border p-3 transition-all ${
                      isSelected
                        ? 'border-[#1d5bd6] ring-1 ring-[#1d5bd6]/35 bg-blue-50/45 shadow-xs'
                        : 'border-slate-200/90 bg-white hover:border-blue-300 hover:bg-slate-50/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold font-mono-num text-[#1d5bd6] truncate">
                          {ord.spkNumber || `SPK-${ord.orderNumber}`}
                        </p>
                        <p className="text-[11px] font-mono-num text-slate-500">
                          Order #{ord.orderNumber}
                        </p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[10px] font-bold shrink-0 ${spkMeta.bgCls} ${spkMeta.textCls}`}
                      >
                        {spkMeta.shortLabel}
                      </span>
                    </div>

                    <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-1 text-slate-700 font-semibold truncate">
                        <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{ord.customerName?.trim() || 'Umum'}</span>
                      </span>
                      <span className="font-mono-num font-bold text-slate-900 shrink-0">
                        {formatRupiah(ord.total)}
                      </span>
                    </div>

                    <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px]">
                      {rem > 0 ? (
                        <span className="font-bold font-mono-num text-amber-700">
                          {paid > 0 ? `DP ${formatRupiah(paid)} · ` : 'Piutang · '}Sisa{' '}
                          {formatRupiah(rem)}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-bold text-emerald-700">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Lunas</span>
                        </span>
                      )}
                      <span className="text-slate-400 shrink-0 font-mono-num">
                        {ord.items.length} item
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* RIGHT PANE: SELECTED SPK DETAIL */}
        <div
          className={`flex-1 min-w-0 bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm flex-col overflow-hidden ${
            mobileShowDetail ? 'flex h-full' : 'hidden md:flex h-full'
          }`}
        >
          {!selectedOrder ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <ClipboardList className="w-12 h-12 text-slate-300 mb-2.5" />
              <p className="text-sm font-bold text-slate-800">Pilih Surat Perintah Kerja (SPK)</p>
              <p className="text-xs text-slate-500 mt-1">
                Pantau tahapan desain/cetak/finishing dan catat pelunasan DP di sini.
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Back */}
              <div className="md:hidden px-3.5 py-2.5 border-b border-blue-100 flex items-center justify-between bg-blue-50/40 shrink-0">
                <button
                  type="button"
                  onClick={() => setMobileShowDetail(false)}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1d5bd6]"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Kembali ke Daftar SPK</span>
                </button>
                <span className="text-xs font-mono-num font-bold text-slate-700">
                  {selectedOrder.spkNumber || selectedOrder.orderNumber}
                </span>
              </div>

              {/* Detail Header */}
              <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3 shrink-0 bg-white">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-lg font-extrabold font-mono-num text-[#1d5bd6]">
                      {selectedOrder.spkNumber || `SPK-${selectedOrder.orderNumber}`}
                    </h3>
                    <span className="text-xs font-mono-num text-slate-500">
                      (#{selectedOrder.orderNumber})
                    </span>
                    {selectedRemaining > 0 ? (
                      <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold">
                        {selectedPaidTotal > 0 ? 'DP / Belum Lunas' : 'Piutang'}
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
                        Lunas
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Pelanggan:{' '}
                    <strong className="text-slate-800">
                      {selectedOrder.customerName?.trim() || 'Umum'}
                    </strong>
                    {(selectedOrder.customerPhone || selectedCustomer?.phone) &&
                      ` (${selectedOrder.customerPhone || selectedCustomer?.phone})`}
                    {' · '}
                    <span className="font-mono-num">{formatDateTime(selectedOrder.createdAt)}</span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {selectedRemaining > 0 && (
                    <button
                      type="button"
                      onClick={() => openInstallmentModal(selectedOrder)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white min-h-[38px]"
                    >
                      <Wallet className="w-3.5 h-3.5" />
                      <span>Bayar / Lunasi ({formatRupiah(selectedRemaining)})</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onPrintOrder(selectedOrder, 'spk')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50/75 hover:bg-blue-100 px-3 py-2 text-xs font-bold text-[#1d5bd6] min-h-[38px]"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Cetak SPK</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onPrintOrder(selectedOrder, 'receipt')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:border-[#1d5bd6] hover:text-[#1d5bd6] px-3 py-2 text-xs font-bold text-slate-700 min-h-[38px]"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Cetak Nota / Struk</span>
                  </button>
                </div>
              </div>

              {/* Scrollable Body */}
              <div className="flex-1 min-h-0 overflow-y-auto pos-scroll p-4 sm:p-6 space-y-5">
                {/* 1-Click Production Stage Stepper */}
                <div className="rounded-2xl border border-blue-200/60 bg-slate-50/60 p-4 space-y-2.5">
                  <p className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">
                    Tahapan Produksi SPK
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {SPK_STATUS_STEPS.map((step, idx) => {
                      const currentStage = selectedOrder.spkStatus || 'antri_desain';
                      const currentIdx = SPK_STATUS_STEPS.findIndex((s) => s.id === currentStage);
                      const isCurrent = step.id === currentStage;
                      const isPassed = idx < currentIdx;
                      return (
                        <button
                          key={step.id}
                          type="button"
                          onClick={() =>
                            updateOrderSpk(selectedOrder.id, { spkStatus: step.id })
                          }
                          className={`rounded-xl border px-3 py-2.5 text-left transition-colors min-h-[48px] flex flex-col justify-between ${
                            isCurrent
                              ? 'border-[#1d5bd6] bg-[#1d5bd6] text-white shadow-xs'
                              : isPassed
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:border-emerald-400'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-blue-300'
                          }`}
                        >
                          <div className="flex items-center justify-between text-[10px] font-mono-num opacity-80">
                            <span>Tahap {idx + 1}</span>
                            {(isCurrent || isPassed) && <Check className="w-3.5 h-3.5" />}
                          </div>
                          <span className="text-xs font-bold mt-0.5 leading-tight">
                            {step.shortLabel}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* SPK Deadline / Operator / Notes */}
                <div className="rounded-2xl border border-slate-200/80 bg-white p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800">
                      <CalendarClock className="w-4 h-4 text-[#1d5bd6]" />
                      <span>Jadwal, Operator &amp; Catatan Workshop</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleSaveSpkMeta}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#1d5bd6] hover:bg-blue-700 text-white px-3 py-1.5 text-xs font-bold"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>Simpan Info SPK</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Deadline Selesai
                      </label>
                      <input
                        type="datetime-local"
                        value={editDeadline}
                        onChange={(e) => setEditDeadline(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs focus:border-[#1d5bd6] focus:bg-white focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Operator / Desainer
                      </label>
                      <input
                        type="text"
                        list="spk-view-operators"
                        value={editOperator}
                        onChange={(e) => setEditOperator(e.target.value)}
                        placeholder="Nama operator cetak..."
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs focus:border-[#1d5bd6] focus:bg-white focus:outline-none"
                      />
                      {state.employees.length > 0 && (
                        <datalist id="spk-view-operators">
                          {state.employees
                            .filter((emp) => emp.active)
                            .map((emp) => (
                              <option key={emp.id} value={emp.name} />
                            ))}
                        </datalist>
                      )}
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Catatan Produksi / Finishing
                      </label>
                      <input
                        type="text"
                        value={editNotes}
                        onChange={(e) => setEditNotes(e.target.value)}
                        placeholder="Catatan khusus tukang cetak..."
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs focus:border-[#1d5bd6] focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* Spec Order Items */}
                <div className="rounded-2xl border border-slate-200/80 bg-white overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-slate-200/80 bg-slate-50/70 flex items-center justify-between text-xs font-extrabold text-slate-800">
                    <span>Rincian Item Cetak ({selectedOrder.items.length})</span>
                    <span>Subtotal Item</span>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {selectedOrder.items.map((it) => {
                      const printSummary = formatPrintSpecSummary(it);
                      const lineGross = it.unitPrice * it.qty;
                      const lineDisc = calcCartLineDiscount(it);
                      const lineNet = Math.max(0, lineGross - lineDisc);
                      return (
                        <div
                          key={it.lineId}
                          className="px-4 py-3 flex items-start justify-between gap-3 text-xs sm:text-sm"
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            <span className="font-mono-num font-bold text-slate-500 w-8 shrink-0">
                              x{it.qty}
                            </span>
                            <div className="min-w-0">
                              <p className="font-bold text-slate-900">
                                {it.name}
                                {!printSummary && it.variantName ? ` (${it.variantName})` : ''}
                              </p>
                              {printSummary && (
                                <p className="text-xs font-semibold text-[#1d5bd6] mt-0.5">
                                  {printSummary}
                                </p>
                              )}
                              {it.modifiers && it.modifiers.length > 0 && (
                                <p className="text-[11px] text-slate-600 mt-0.5">
                                  Finishing: {it.modifiers.map((m) => formatModifierLabel(m)).join(', ')}
                                </p>
                              )}
                              {it.note && (
                                <p className="text-[11px] text-amber-700 mt-0.5">
                                  *Keterangan: {it.note}
                                </p>
                              )}
                            </div>
                          </div>
                          <span className="font-mono-num font-bold text-slate-900 shrink-0">
                            {formatRupiah(lineNet)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Payment Summary & History */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="rounded-2xl border border-slate-200/80 bg-white p-4 space-y-2 text-xs sm:text-sm">
                    <h4 className="font-extrabold text-slate-900 flex items-center gap-1.5">
                      <CreditCard className="w-4 h-4 text-[#1d5bd6]" />
                      <span>Ringkasan Tagihan &amp; Piutang</span>
                    </h4>
                    <div className="flex justify-between text-slate-600 pt-1">
                      <span>Total Tagihan</span>
                      <span className="font-mono-num font-bold text-slate-900">
                        {formatRupiah(selectedOrder.total)}
                      </span>
                    </div>
                    <div className="flex justify-between text-emerald-700">
                      <span>Sudah Dibayar (DP / Cicilan)</span>
                      <span className="font-mono-num font-bold">
                        {formatRupiah(selectedPaidTotal)}
                      </span>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-slate-200 font-extrabold text-sm">
                      <span className={selectedRemaining > 0 ? 'text-amber-800' : 'text-emerald-700'}>
                        Sisa Piutang
                      </span>
                      <span
                        className={`font-mono-num ${
                          selectedRemaining > 0 ? 'text-amber-800' : 'text-emerald-700'
                        }`}
                      >
                        {formatRupiah(selectedRemaining)}
                      </span>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200/80 bg-white p-4 space-y-2.5 text-xs">
                    <h4 className="font-extrabold text-slate-900 text-sm">Riwayat Pembayaran</h4>
                    {selectedOrder.paymentHistory && selectedOrder.paymentHistory.length > 0 ? (
                      <div className="space-y-2 max-h-40 overflow-y-auto pos-scroll">
                        {selectedOrder.paymentHistory.map((h, idx) => (
                          <div
                            key={h.id || `${h.paidAt}-${idx}`}
                            className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 border border-slate-200/60"
                          >
                            <div className="min-w-0">
                              <p className="font-bold text-slate-800 truncate">
                                {h.note || h.method} · {h.method}
                              </p>
                              <p className="text-[11px] text-slate-500 font-mono-num">
                                {formatDateTime(h.paidAt)} · {h.cashierName}
                              </p>
                            </div>
                            <span className="font-mono-num font-extrabold text-emerald-700 shrink-0">
                              {formatRupiah(h.amount)}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : selectedPaidTotal > 0 ? (
                      <p className="text-slate-600">
                        Dibayar lunas via <strong>{selectedOrder.paymentMethod || 'Tunai'}</strong>.
                      </p>
                    ) : (
                      <p className="text-slate-400">Belum ada pembayaran masuk (Piutang penuh).</p>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Modal: Bayar Cicilan / Pelunasan */}
      {payModalOrder && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmInstallment}
            className="w-full max-w-md rounded-2xl bg-white border border-blue-200/75 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
          >
            <div className="bg-[#1d5bd6] text-white px-5 py-3.5 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm font-extrabold">
                  Pelunasan / Cicilan {payModalOrder.spkNumber || payModalOrder.orderNumber}
                </h3>
                <p className="text-[11px] text-blue-100">
                  {payModalOrder.customerName || 'Pelanggan Umum'} · Sisa{' '}
                  {formatRupiah(payModalRemaining)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayModalOrder(null)}
                className="p-1.5 rounded-lg hover:bg-white/15"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto pos-scroll">
              <div className="rounded-xl bg-blue-50/75 border border-blue-200/70 px-4 py-3 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-600">Sisa Tagihan Saat Ini</span>
                <span className="text-lg font-extrabold font-mono-num text-[#1d5bd6]">
                  {formatRupiah(payModalRemaining)}
                </span>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Metode Pembayaran
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['Tunai', 'QRIS', 'Transfer Bank', 'Debit', 'Deposit'] as SinglePayMethod[]).map(
                    (m) => {
                      const disabled =
                        m === 'Deposit' && (!payCustomer || payCustomer.depositBalance <= 0);
                      return (
                        <button
                          key={m}
                          type="button"
                          disabled={disabled}
                          onClick={() => setPayMethod(m)}
                          className={`rounded-xl border px-2.5 py-2 text-xs font-bold transition ${
                            payMethod === m
                              ? 'border-[#1d5bd6] bg-blue-50 text-[#1d5bd6]'
                              : disabled
                              ? 'border-slate-200 bg-slate-50 text-slate-300 cursor-not-allowed'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-blue-300'
                          }`}
                        >
                          {m}
                        </button>
                      );
                    }
                  )}
                </div>
                {payMethod === 'Deposit' && payCustomer && (
                  <p className="text-[11px] text-emerald-700 font-semibold mt-1 font-mono-num">
                    Saldo deposit {payCustomer.name}: {formatRupiah(payCustomer.depositBalance)}
                  </p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-slate-700">Nominal Dibayar (Rp)</label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPayAmountStr(String(Math.round(payModalRemaining / 2)))}
                      className="text-[11px] font-bold text-slate-600 hover:text-[#1d5bd6] px-2 py-0.5 rounded bg-slate-100"
                    >
                      50%
                    </button>
                    <button
                      type="button"
                      onClick={() => setPayAmountStr(String(payModalRemaining))}
                      className="text-[11px] font-bold text-[#1d5bd6] hover:underline px-2 py-0.5 rounded bg-blue-50"
                    >
                      Lunasi Penuh
                    </button>
                  </div>
                </div>
                <input
                  type="number"
                  min={1}
                  max={payModalRemaining}
                  value={payAmountStr}
                  onChange={(e) => setPayAmountStr(e.target.value)}
                  className="w-full rounded-xl border border-blue-200/75 px-3.5 py-2.5 text-base font-extrabold font-mono-num focus:border-[#1d5bd6] focus:outline-none"
                  required
                />
              </div>

              {payMethod === 'Tunai' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Uang Tunai Diterima (Opsional jika pas)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={payCashStr}
                    onChange={(e) => setPayCashStr(e.target.value)}
                    placeholder={String(payNumericAmount)}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm font-bold font-mono-num focus:border-[#1d5bd6] focus:outline-none"
                  />
                  {payCashEntered > payNumericAmount && (
                    <p className="text-xs font-bold text-emerald-600 mt-1 font-mono-num">
                      Kembalian: {formatRupiah(payCashEntered - payNumericAmount)}
                    </p>
                  )}
                </div>
              )}

              {payMethod !== 'Tunai' && (
                <input
                  type="text"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder="No. Referensi / Bukti Transfer (opsional)"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs focus:border-[#1d5bd6] focus:outline-none"
                />
              )}

              <input
                type="text"
                value={payNote}
                onChange={(e) => setPayNote(e.target.value)}
                placeholder="Catatan (misal: Pelunasan sebelum ambil spanduk)"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs focus:border-[#1d5bd6] focus:outline-none"
              />
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 grid grid-cols-2 gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setPayModalOrder(null)}
                className="rounded-xl border border-slate-200 bg-white hover:bg-slate-100 py-2.5 text-xs font-bold text-slate-700 min-h-[42px]"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#1d5bd6] hover:bg-blue-700 py-2.5 text-xs font-extrabold text-white min-h-[42px]"
              >
                Catat Pembayaran
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
