import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Check,
  GitMerge,
  Minus,
  PlayCircle,
  Scissors,
  Search,
  User,
  Utensils,
} from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { Order, PaymentEntry, PaymentMethod } from '../types/pos';
import { getBusinessFeatures } from '../utils/businessMode';
import { calcCartLineDiscount, formatModifierLabel, formatRupiah } from '../utils/format';
import { formatPrintSpecSummary, getOrderPaidTotal } from '../utils/printing';
import { QRCodeSVG } from './QRCodeSVG';

export interface CheckoutDisplayInfo {
  isOpen: boolean;
  activeMethod: string | null;
  activeAmount: number;
  addedPayments: { method: string; amount: number }[];
  paidAmount: number;
  remainingAmount: number;
  changeAmount: number;
}

interface PaymentModalProps {
  open: boolean;
  onClose: () => void;
  onPaymentSuccess: (order: Order) => void;
  onDisplayUpdate?: (info: CheckoutDisplayInfo) => void;
}

type SinglePayMethod = Exclude<PaymentMethod, 'Split Payment'>;

interface AddedPaymentRow {
  id: string;
  method: SinglePayMethod;
  amountEntered: number;
  reference?: string;
}

const PAYMENT_METHOD_DEFS: {
  id: SinglePayMethod;
  label: string;
  popupTitle: string;
}[] = [
  { id: 'Tunai', label: 'Cash (Tunai)', popupTitle: 'Cash (Tunai)' },
  { id: 'QRIS', label: 'QRIS', popupTitle: 'QRIS' },
  { id: 'Transfer Bank', label: 'Transfer Bank', popupTitle: 'Transfer Bank' },
  { id: 'Debit', label: 'Debit EDC', popupTitle: 'Debit EDC' },
  { id: 'Deposit', label: 'Deposit (DP)', popupTitle: 'Deposit (DP)' },
];

const CASH_PRESET_AMOUNTS = [1000, 2000, 5000, 10000, 20000, 50000, 100000];

const formatCompactDateTime = (date: Date): string => {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} - ${hh}:${min}`;
};

const formatPlainNumber = (val: number): string => {
  return new Intl.NumberFormat('id-ID').format(Math.max(0, Math.round(val)));
};

export const PaymentModal: React.FC<PaymentModalProps> = ({
  open,
  onClose,
  onPaymentSuccess,
  onDisplayUpdate,
}) => {
  const {
    state,
    currentUser,
    activeShift,
    openShift,
    draft,
    draftTotals,
    selectDraftCustomer,
    completePayment,
    recordDpOrUnpaidOrder,
    addOrderInstallmentPayment,
    updateOrderSpk,
    mergeOpenOrders,
    splitBillPay,
    notify,
  } = usePOS();

  const { supportsSpkAndDp } = getBusinessFeatures(state.settings);
  const existingOrder = useMemo(
    () =>
      draft.editingOrderId
        ? state.orders.find((o) => o.id === draft.editingOrderId)
        : undefined,
    [draft.editingOrderId, state.orders]
  );
  const isSpkCheckoutEnabled = supportsSpkAndDp || Boolean(existingOrder?.spkNumber);

  const [shiftOpeningInput, setShiftOpeningInput] = useState('500000');

  // List of added payment rows (max 2 for Split Payment)
  const [addedPayments, setAddedPayments] = useState<AddedPaymentRow[]>([]);

  // Active method input popup
  const [popupMethod, setPopupMethod] = useState<SinglePayMethod | null>(null);
  const [popupAmountStr, setPopupAmountStr] = useState<string>('');
  const [popupRef, setPopupRef] = useState<string>('');
  const [depositCustomerQuery, setDepositCustomerQuery] = useState<string>('');

  // Percetakan SPK fields
  const [spkDeadline, setSpkDeadline] = useState('');
  const [spkOperator, setSpkOperator] = useState('');
  const [spkNotes, setSpkNotes] = useState('');

  // Sub-modals: Bagi Per Pax (Split Bill) & Gabung Bill (Merge Bill)
  const [activeSubModal, setActiveSubModal] = useState<'split_bill' | 'merge_bill' | null>(null);
  const [selectedMergeIds, setSelectedMergeIds] = useState<string[]>([]);
  const [splitQtyMap, setSplitQtyMap] = useState<Record<string, number>>({});
  const [splitBillMethod, setSplitBillMethod] = useState<SinglePayMethod>('Tunai');
  const [splitBillCash, setSplitBillCash] = useState('');

  // Reset transient checkout state whenever modal closes / opens
  useEffect(() => {
    if (!open) {
      setAddedPayments([]);
      setPopupMethod(null);
      setPopupAmountStr('');
      setPopupRef('');
      setDepositCustomerQuery('');
      setActiveSubModal(null);
      setSelectedMergeIds([]);
      setSplitQtyMap({});
      setSplitBillCash('');
    } else {
      setSpkDeadline(existingOrder?.spkDeadline || '');
      setSpkOperator(existingOrder?.spkOperator || '');
      setSpkNotes(existingOrder?.spkNotes || '');
    }
  }, [open, existingOrder]);

  const openOrdersToMerge = useMemo(
    () => state.orders.filter((o) => o.status === 'open' && o.id !== draft.editingOrderId),
    [state.orders, draft.editingOrderId]
  );

  const splitBillSubtotal = useMemo(() => {
    return draft.items.reduce((sum, it) => {
      const q = splitQtyMap[it.lineId] || 0;
      return sum + it.unitPrice * q;
    }, 0);
  }, [draft.items, splitQtyMap]);

  const splitBillTotal = useMemo(() => {
    const srv = Math.round((splitBillSubtotal * (state.settings.servicePercent || 0)) / 100);
    const tax = Math.round(((splitBillSubtotal + srv) * (state.settings.taxPercent || 0)) / 100);
    return splitBillSubtotal + srv + tax;
  }, [splitBillSubtotal, state.settings.servicePercent, state.settings.taxPercent]);

  const filteredCustomers = useMemo(() => {
    const q = depositCustomerQuery.trim().toLowerCase();
    if (!q) return state.customers;
    return state.customers.filter(
      (c) => c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q)
    );
  }, [state.customers, depositCustomerQuery]);

  const grandTotal = draftTotals.total;
  const priorPaid = existingOrder ? getOrderPaidTotal(existingOrder) : 0;
  const totalDue = Math.max(0, grandTotal - priorPaid);
  const totalEntered = addedPayments.reduce((sum, p) => sum + p.amountEntered, 0);
  const kurangBayar = Math.max(0, totalDue - totalEntered);
  const kembalian = Math.max(0, totalEntered - totalDue);
  const popupNumericAmount = Number(popupAmountStr.replace(/\D/g, '')) || 0;

  useEffect(() => {
    if (!onDisplayUpdate) return;
    onDisplayUpdate({
      isOpen: open,
      activeMethod: popupMethod,
      activeAmount: popupNumericAmount,
      addedPayments: addedPayments.map((p) => ({
        method: p.method,
        amount: p.amountEntered,
      })),
      paidAmount: totalEntered,
      remainingAmount: kurangBayar,
      changeAmount: kembalian,
    });
  }, [
    onDisplayUpdate,
    open,
    popupMethod,
    popupNumericAmount,
    addedPayments,
    totalEntered,
    kurangBayar,
    kembalian,
  ]);

  if (!open) return null;

  const linkedCustomer = draft.customerId
    ? state.customers.find((c) => c.id === draft.customerId)
    : undefined;
  const activeTable = draft.tableId
    ? state.tables.find((t) => t.id === draft.tableId)
    : undefined;

  const hiddenMethods = state.settings.hiddenPaymentMethods || [];
  const hiddenTools = state.settings.hiddenCheckoutTools || [];
  const visiblePaymentMethods = PAYMENT_METHOD_DEFS.filter(
    (m) => !hiddenMethods.includes(m.id)
  );

  const loyaltyEnabled = state.settings.enableLoyaltyPoints !== false;
  const totalItemsQty = draft.items.reduce((sum, it) => sum + it.qty, 0);

  const alreadyUsedDeposit = addedPayments
    .filter((p) => p.method === 'Deposit')
    .reduce((sum, p) => sum + p.amountEntered, 0);
  const availableCustomerDeposit = Math.max(
    0,
    (linkedCustomer?.depositBalance || 0) - alreadyUsedDeposit
  );

  const orderTimeLabel = formatCompactDateTime(new Date());

  const openMethodDialog = (method: SinglePayMethod) => {
    if (addedPayments.length >= 2) {
      notify('Maksimal 2 metode untuk Split Payment.', 'info');
      return;
    }
    if (addedPayments.some((p) => p.method === method)) {
      notify(`Metode ${method} sudah ditambahkan. Hapus dahulu jika ingin mengubah nominal.`, 'info');
      return;
    }
    if (kurangBayar <= 0 && totalDue > 0) {
      notify('Tagihan sudah terpenuhi. Tekan tombol Bayar untuk menyelesaikan transaksi.', 'info');
      return;
    }

    setPopupMethod(method);
    setPopupRef('');
    setDepositCustomerQuery('');

    // Auto-fill remaining balance on Payment 2 (and for non-cash methods on Payment 1)
    if (method === 'Deposit') {
      if (linkedCustomer) {
        const prefill = Math.min(kurangBayar, availableCustomerDeposit);
        setPopupAmountStr(prefill > 0 ? String(prefill) : '0');
      } else {
        setPopupAmountStr(String(kurangBayar));
      }
    } else if (method === 'Tunai') {
      // If adding Payment 2, automatically pre-fill remaining balance so cashier doesn't retype!
      setPopupAmountStr(addedPayments.length === 1 ? String(kurangBayar) : '');
    } else {
      setPopupAmountStr(String(kurangBayar));
    }
  };

  const handleConfirmPopup = () => {
    if (!popupMethod) return;

    if (popupNumericAmount <= 0) {
      notify('Masukkan nominal pembayaran lebih dari Rp 0.', 'error');
      return;
    }

    if (popupMethod === 'Deposit') {
      if (!linkedCustomer) {
        notify('Pilih pelanggan terdaftar terlebih dahulu untuk menggunakan Deposit.', 'error');
        return;
      }
      if (availableCustomerDeposit <= 0) {
        notify('Saldo deposit pelanggan kosong (Rp 0).', 'error');
        return;
      }
      if (popupNumericAmount > availableCustomerDeposit) {
        notify(
          `Nominal melebihi saldo deposit (${formatRupiah(availableCustomerDeposit)}).`,
          'error'
        );
        return;
      }
      if (popupNumericAmount > kurangBayar) {
        notify(
          `Nominal Deposit tidak boleh melebihi sisa tagihan (${formatRupiah(kurangBayar)}).`,
          'error'
        );
        return;
      }
    } else if (popupMethod !== 'Tunai' && popupNumericAmount > kurangBayar) {
      notify(
        `Nominal ${popupMethod} maksimal sebesar sisa tagihan (${formatRupiah(kurangBayar)}).`,
        'error'
      );
      return;
    }

    const row: AddedPaymentRow = {
      id: `${popupMethod}_${Date.now()}`,
      method: popupMethod,
      amountEntered: popupNumericAmount,
      reference: popupRef.trim() || undefined,
    };

    setAddedPayments((prev) => [...prev, row]);
    setPopupMethod(null);
    setPopupAmountStr('');
    setPopupRef('');
  };

  const handleRemovePaymentRow = (id: string) => {
    setAddedPayments((prev) => prev.filter((p) => p.id !== id));
  };

  const buildPaymentEntries = (): {
    finalEntries: PaymentEntry[];
    effectiveMethod: PaymentMethod;
    totalCashEntered: number;
  } | null => {
    const nonCashRows = addedPayments.filter((p) => p.method !== 'Tunai');
    const cashRows = addedPayments.filter((p) => p.method === 'Tunai');

    const totalDepositUsed = nonCashRows
      .filter((p) => p.method === 'Deposit')
      .reduce((s, p) => s + p.amountEntered, 0);
    if (totalDepositUsed > 0 && (!linkedCustomer || totalDepositUsed > linkedCustomer.depositBalance)) {
      notify('Saldo deposit pelanggan tidak mencukupi.', 'error');
      return null;
    }

    let remainingToCover = totalDue;
    const finalEntries: PaymentEntry[] = [];

    for (const row of nonCashRows) {
      const applied = Math.min(row.amountEntered, remainingToCover);
      if (applied > 0) {
        finalEntries.push({
          method: row.method,
          amount: applied,
          reference: row.reference,
        });
        remainingToCover = Math.max(0, remainingToCover - applied);
      }
    }

    const totalCashEntered = cashRows.reduce((s, p) => s + p.amountEntered, 0);
    if (cashRows.length > 0) {
      const appliedCash = Math.min(totalCashEntered, remainingToCover);
      if (appliedCash > 0) {
        finalEntries.push({
          method: 'Tunai',
          amount: appliedCash,
          reference: cashRows[0].reference,
        });
        remainingToCover = Math.max(0, remainingToCover - appliedCash);
      }
    }

    const effectiveMethod: PaymentMethod =
      finalEntries.length > 1 ? 'Split Payment' : finalEntries[0]?.method || 'Tunai';

    return { finalEntries, effectiveMethod, totalCashEntered };
  };

  const handleFinalPay = () => {
    if (totalDue > 0 && kurangBayar > 0) {
      notify(`Masih kurang bayar ${formatRupiah(kurangBayar)}.`, 'error');
      return;
    }

    if (totalDue === 0 && addedPayments.length === 0) {
      if (priorPaid > 0 && existingOrder && grandTotal === existingOrder.total) {
        if (spkDeadline || spkOperator || spkNotes) {
          updateOrderSpk(existingOrder.id, { spkDeadline, spkOperator, spkNotes });
        }
        const paidOrder = addOrderInstallmentPayment({
          orderId: existingOrder.id,
          paymentMethod: existingOrder.paymentMethod || 'Tunai',
          payments: [],
        });
        if (paidOrder) {
          setAddedPayments([]);
          onPaymentSuccess(paidOrder);
          return;
        }
      }
      const order = completePayment({
        paymentMethod: 'Tunai',
        payments: [{ method: 'Tunai', amount: 0 }],
        cashReceived: 0,
        changeAmount: 0,
        pointsToRedeem: draft.pointsToRedeem || 0,
      });
      setAddedPayments([]);
      onPaymentSuccess(order);
      return;
    }

    const built = buildPaymentEntries();
    if (!built) return;
    const { finalEntries, effectiveMethod, totalCashEntered } = built;

    if (priorPaid > 0 && existingOrder) {
      if (grandTotal === existingOrder.total) {
        if (
          spkDeadline !== (existingOrder.spkDeadline || '') ||
          spkOperator !== (existingOrder.spkOperator || '') ||
          spkNotes !== (existingOrder.spkNotes || '')
        ) {
          updateOrderSpk(existingOrder.id, { spkDeadline, spkOperator, spkNotes });
        }
        const paidOrder = addOrderInstallmentPayment({
          orderId: existingOrder.id,
          paymentMethod: effectiveMethod,
          payments: finalEntries,
          cashReceived: totalCashEntered > 0 ? totalCashEntered : undefined,
          changeAmount: kembalian,
          note: 'Pelunasan',
        });
        if (paidOrder) {
          setAddedPayments([]);
          onPaymentSuccess(paidOrder);
        }
        return;
      }
      const updatedFullOrder = recordDpOrUnpaidOrder({
        paymentMethod: effectiveMethod,
        payments: finalEntries,
        cashReceived: totalCashEntered > 0 ? totalCashEntered : undefined,
        changeAmount: kembalian,
        spkDeadline,
        spkOperator,
        spkNotes,
      });
      if (updatedFullOrder) {
        setAddedPayments([]);
        onPaymentSuccess(updatedFullOrder);
      }
      return;
    }

    const order = completePayment({
      paymentMethod: effectiveMethod,
      payments: finalEntries,
      cashReceived: totalCashEntered > 0 ? totalCashEntered : undefined,
      changeAmount: kembalian,
      pointsToRedeem: draft.pointsToRedeem || 0,
    });

    if (
      isSpkCheckoutEnabled &&
      order &&
      (spkDeadline.trim() || spkOperator.trim() || spkNotes.trim())
    ) {
      updateOrderSpk(order.id, {
        spkDeadline: spkDeadline.trim() || undefined,
        spkOperator: spkOperator.trim() || undefined,
        spkNotes: spkNotes.trim() || undefined,
      });
    }

    setAddedPayments([]);
    onPaymentSuccess(order);
  };

  const handleSaveDpOrSpk = () => {
    if (!isSpkCheckoutEnabled) return;
    const built = buildPaymentEntries();
    if (!built) return;
    const { finalEntries, effectiveMethod, totalCashEntered } = built;

    if (
      priorPaid > 0 &&
      existingOrder &&
      grandTotal === existingOrder.total &&
      finalEntries.length > 0
    ) {
      if (
        spkDeadline !== (existingOrder.spkDeadline || '') ||
        spkOperator !== (existingOrder.spkOperator || '') ||
        spkNotes !== (existingOrder.spkNotes || '')
      ) {
        updateOrderSpk(existingOrder.id, { spkDeadline, spkOperator, spkNotes });
      }
      const instOrder = addOrderInstallmentPayment({
        orderId: existingOrder.id,
        paymentMethod: effectiveMethod,
        payments: finalEntries,
        cashReceived: totalCashEntered > 0 ? totalCashEntered : undefined,
        changeAmount: 0,
        note: 'Tambah DP / Cicilan',
      });
      if (instOrder) {
        setAddedPayments([]);
        onPaymentSuccess(instOrder);
      }
      return;
    }

    const saved = recordDpOrUnpaidOrder({
      paymentMethod: finalEntries.length > 0 ? effectiveMethod : undefined,
      payments: finalEntries,
      cashReceived: totalCashEntered > 0 ? totalCashEntered : undefined,
      changeAmount: 0,
      pointsToRedeem: draft.pointsToRedeem || 0,
      spkDeadline: spkDeadline.trim() || undefined,
      spkOperator: spkOperator.trim() || undefined,
      spkNotes: spkNotes.trim() || undefined,
    });
    if (saved) {
      setAddedPayments([]);
      onPaymentSuccess(saved);
    }
  };

  const handleMergeConfirm = () => {
    if (selectedMergeIds.length === 0) {
      notify('Pilih minimal 1 order tersimpan untuk digabungkan.', 'error');
      return;
    }
    mergeOpenOrders(selectedMergeIds);
    setSelectedMergeIds([]);
    setAddedPayments([]);
    setActiveSubModal(null);
  };

  const handleSplitBillConfirm = () => {
    const selectedLines = Object.entries(splitQtyMap)
      .filter(([, qty]) => qty > 0)
      .map(([lineId, qty]) => ({ lineId, qty }));
    if (selectedLines.length === 0) {
      notify('Pilih minimal 1 item untuk dibayar terpisah.', 'error');
      return;
    }
    const cashVal =
      splitBillMethod === 'Tunai'
        ? Number(splitBillCash.replace(/\D/g, '')) || splitBillTotal
        : undefined;
    if (splitBillMethod === 'Tunai' && (cashVal || 0) < splitBillTotal) {
      notify('Uang tunai Split Bill kurang dari total item dipilih.', 'error');
      return;
    }
    if (splitBillMethod === 'Deposit') {
      if (!linkedCustomer || linkedCustomer.depositBalance < splitBillTotal) {
        notify('Saldo deposit pelanggan tidak cukup untuk Split Bill ini.', 'error');
        return;
      }
    }

    const { paidOrder } = splitBillPay({
      selectedLines,
      paymentMethod: splitBillMethod,
      payments: [{ method: splitBillMethod, amount: splitBillTotal }],
      cashReceived: cashVal,
      changeAmount:
        splitBillMethod === 'Tunai' ? Math.max(0, (cashVal || 0) - splitBillTotal) : undefined,
    });
    setSplitQtyMap({});
    setSplitBillCash('');
    setAddedPayments([]);
    setActiveSubModal(null);
    onPaymentSuccess(paidOrder);
  };

  const canCompletePay = (totalDue === 0 && addedPayments.length === 0) || (kurangBayar === 0 && addedPayments.length > 0);
  const splitDisabledByMax = addedPayments.length >= 2 || (kurangBayar === 0 && totalDue > 0);

  return (
    <div className="fixed inset-0 z-50 bg-[#e9f1fc] bg-[radial-gradient(ellipse_at_top_left,_rgba(29,91,214,0.16),_transparent_52%),radial-gradient(ellipse_at_bottom_right,_rgba(14,165,233,0.16),_transparent_52%),radial-gradient(ellipse_at_top_right,_rgba(99,102,241,0.11),_transparent_46%)] flex flex-col">
      {/* Top Bar EZ POS */}
      <header className="h-14 bg-[#1d5bd6]/95 backdrop-blur-md border-b border-white/20 text-white px-4 flex items-center justify-between shrink-0 shadow-[0_4px_20px_rgba(29,91,214,0.18)]">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-2 rounded-xl px-2.5 py-2 hover:bg-white/15 transition-colors text-sm font-bold"
          aria-label="Kembali ke POS"
        >
          <ArrowLeft className="w-5 h-5" />
          <span className="hidden sm:inline">Kembali</span>
        </button>

        <h2 className="text-base font-extrabold tracking-tight">Pembayaran</h2>

        <div className="w-10 sm:w-24 text-right text-xs font-mono-num text-blue-100 truncate">
          {draft.editingOrderNumber || 'Baru'}
        </div>
      </header>

      {/* Shift Gate if Kasir hasn't opened shift */}
      {!activeShift ? (
        <div className="flex-1 flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-md rounded-2xl bg-white/95 border border-white/90 ring-1 ring-blue-200/50 p-6 space-y-5 shadow-[0_20px_50px_rgba(29,91,214,0.12)]">
            <div className="rounded-xl border border-amber-300/75 bg-amber-50/90 p-4 flex items-start gap-3">
              <PlayCircle className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <h4 className="text-sm font-bold text-amber-950">
                  Shift {currentUser?.name || 'Kasir'} Belum Dimulai
                </h4>
                <p className="text-xs text-amber-800 mt-1 leading-relaxed">
                  Buka shift terlebih dahulu agar transaksi tercatat ke laci kas dan laporan shift Anda.
                </p>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                openShift(Number(shiftOpeningInput.replace(/\D/g, '')) || 0);
              }}
              className="space-y-4"
            >
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Modal Awal Kas Laci — {currentUser?.name || 'Kasir'} (Rp)
                </label>
                <input
                  type="number"
                  min="0"
                  value={shiftOpeningInput}
                  onChange={(e) => setShiftOpeningInput(e.target.value)}
                  className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-4 py-3 text-lg font-extrabold font-mono-num focus:border-[#1d5bd6] focus:outline-none"
                  required
                />
              </div>

              <button
                type="submit"
                className="w-full rounded-xl bg-[#1d5bd6] hover:bg-blue-700 text-white font-bold py-3.5 text-sm transition-colors min-h-[48px]"
              >
                Mulai Shift &amp; Lanjutkan Pembayaran
              </button>
            </form>
          </div>
        </div>
      ) : (
        /* Main 2-Column Payment Layout */
        <main className="flex-1 min-h-0 max-w-6xl w-full mx-auto p-3 sm:p-4 grid grid-cols-1 lg:grid-cols-12 gap-3.5 overflow-y-auto lg:overflow-hidden">
          {/* LEFT COLUMN: Order Summary & Cost Breakdown */}
          <section className="lg:col-span-5 bg-white/90 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm flex flex-col min-h-[340px] lg:min-h-0 overflow-hidden">
            {/* Order Header Metadata */}
            <div className="px-4 py-3.5 border-b border-blue-200/50 bg-white/35 space-y-1.5 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-extrabold text-slate-900">
                  {draft.editingOrderNumber ? `#${draft.editingOrderNumber}` : '#Pesanan Baru'}
                </span>
                <span className="text-xs font-mono-num text-slate-500">{orderTimeLabel}</span>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                  <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="truncate font-semibold text-slate-700">
                    {linkedCustomer ? linkedCustomer.name : draft.customerName.trim() || '-'}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5 shrink-0 font-semibold text-slate-700">
                  <Utensils className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>
                    {draft.orderType === 'Dine In' && activeTable
                      ? activeTable.name
                      : draft.orderType}
                  </span>
                </span>
              </div>
            </div>

            {/* Active Point Redemption Info if applied */}
            {linkedCustomer &&
              loyaltyEnabled &&
              (draftTotals.pointsDiscountAmount > 0 || draftTotals.rewardPointsUsed > 0) && (
                <div className="px-4 py-2 bg-blue-50/70 border-b border-blue-100 flex items-center justify-between gap-2 text-xs shrink-0">
                  <div className="flex items-center gap-1.5 min-w-0 text-[#1d5bd6] font-bold">
                    <Award className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      Tukar Poin ({draftTotals.pointsRedeemed} poin)
                      {draftTotals.pointDiscountRewardLabel
                        ? ` · ${draftTotals.pointDiscountRewardLabel}`
                        : ''}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={onClose}
                    className="text-[11px] font-bold text-[#1d5bd6] hover:underline shrink-0"
                  >
                    Ubah
                  </button>
                </div>
              )}

            {/* Itemized List */}
            <div className="flex-1 overflow-y-auto pos-scroll divide-y divide-blue-100/70 px-4">
              {draft.items.map((it) => {
                const lineGross = it.unitPrice * it.qty;
                const lineDisc = calcCartLineDiscount(it);
                const lineNet = Math.max(0, lineGross - lineDisc);
                const isFree = Boolean(it.isPromoGift || it.isPointReward);
                const printSummary = formatPrintSpecSummary(it);
                return (
                  <div key={it.lineId} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className="font-mono-num font-bold text-slate-500 w-7 shrink-0">
                        x{it.qty}
                      </span>
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 leading-snug">
                          {it.name}
                          {!printSummary && it.variantName ? (
                            <span className="text-slate-500 font-normal"> · {it.variantName}</span>
                          ) : null}
                        </p>
                        {printSummary && (
                          <p className="text-[11px] font-medium text-[#1d5bd6] mt-0.5">
                            {printSummary}
                          </p>
                        )}
                        {it.modifiers && it.modifiers.length > 0 && (
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            + {it.modifiers.map((m) => formatModifierLabel(m)).join(', ')}
                          </p>
                        )}
                        {it.note && (
                          <p className="text-[11px] text-slate-400 italic mt-0.5">“{it.note}”</p>
                        )}
                        {lineDisc > 0 && !isFree && (
                          <p className="text-[11px] text-emerald-600 font-medium mt-0.5 font-mono-num">
                            Diskon -{formatRupiah(lineDisc)}
                          </p>
                        )}
                      </div>
                    </div>
                    <span
                      className={`font-mono-num font-bold shrink-0 ${
                        isFree ? 'text-emerald-600' : 'text-slate-800'
                      }`}
                    >
                      {isFree ? 'Gratis' : formatRupiah(lineNet)}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Breakdown Footer */}
            <div className="px-4 py-3.5 border-t border-blue-200/55 bg-white/85 space-y-1.5 text-xs shrink-0">
              <div className="flex items-center justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="font-mono-num font-semibold text-slate-800">
                  {formatRupiah(draftTotals.subtotal)}
                </span>
              </div>
              {draftTotals.itemDiscountTotal > 0 && (
                <div className="flex items-center justify-between text-emerald-700">
                  <span>Diskon Item</span>
                  <span className="font-mono-num font-semibold">
                    -{formatRupiah(draftTotals.itemDiscountTotal)}
                  </span>
                </div>
              )}
              {draftTotals.promoDiscountAmount > 0 && (
                <div className="flex items-center justify-between text-emerald-700">
                  <span>Promo Aktif</span>
                  <span className="font-mono-num font-semibold">
                    -{formatRupiah(draftTotals.promoDiscountAmount)}
                  </span>
                </div>
              )}
              {draftTotals.billDiscountAmount > 0 && (
                <div className="flex items-center justify-between text-emerald-700">
                  <span>Diskon Bill</span>
                  <span className="font-mono-num font-semibold">
                    -{formatRupiah(draftTotals.billDiscountAmount)}
                  </span>
                </div>
              )}
              {draftTotals.pointsDiscountAmount > 0 && (
                <div className="flex items-center justify-between text-[#1d5bd6]">
                  <span>Potongan Tukar Poin</span>
                  <span className="font-mono-num font-semibold">
                    -{formatRupiah(draftTotals.pointsDiscountAmount)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between text-slate-600">
                <span>Biaya Layanan ({state.settings.servicePercent || 0}%)</span>
                <span className="font-mono-num font-semibold text-slate-800">
                  {formatRupiah(draftTotals.serviceAmount)}
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-600">
                <span>Pajak ({state.settings.taxPercent || 0}%)</span>
                <span className="font-mono-num font-semibold text-slate-800">
                  {formatRupiah(draftTotals.taxAmount)}
                </span>
              </div>
              <div className="pt-2.5 mt-1 border-t border-blue-200/60 flex items-center justify-between">
                <span className="text-sm font-extrabold text-slate-900">
                  Total ({totalItemsQty} Item)
                </span>
                <span className="text-base font-extrabold font-mono-num text-slate-900">
                  {formatRupiah(grandTotal)}
                </span>
              </div>
              {priorPaid > 0 && (
                <>
                  <div className="flex items-center justify-between text-emerald-700">
                    <span>Sudah Dibayar (DP)</span>
                    <span className="font-mono-num font-bold">-{formatRupiah(priorPaid)}</span>
                  </div>
                  <div className="flex items-center justify-between pt-1 border-t border-dashed border-blue-200">
                    <span className="text-sm font-extrabold text-[#1d5bd6]">Sisa Tagihan</span>
                    <span className="text-base font-extrabold font-mono-num text-[#1d5bd6]">
                      {formatRupiah(totalDue)}
                    </span>
                  </div>
                </>
              )}
            </div>
          </section>

          {/* RIGHT COLUMN: TOTAL Banner, Payment Methods Grid, Added Split Rows & Pay Bar */}
          <section className="lg:col-span-7 flex flex-col gap-3 min-h-0">
            {/* Top Row: Cobalt TOTAL Box + Bagi Per Pax / Gabung Bill */}
            <div className="flex items-stretch gap-2.5 shrink-0">
              <div className="flex-1 rounded-xl bg-[#1d5bd6] border border-white/25 text-white px-4 py-3 flex flex-col items-center justify-center shadow-[0_8px_24px_rgba(29,91,214,0.2)]">
                <span className="text-[11px] font-bold uppercase tracking-wider text-blue-100">
                  {priorPaid > 0 ? 'SISA TAGIHAN' : 'TOTAL'}
                </span>
                <span className="text-2xl font-extrabold font-mono-num leading-tight mt-0.5">
                  {formatRupiah(totalDue)}
                </span>
              </div>

              {!hiddenTools.includes('Split Bill') && (
                <button
                  type="button"
                  onClick={() => setActiveSubModal('split_bill')}
                  className="rounded-xl border border-white/85 ring-1 ring-blue-200/45 bg-white/88 hover:border-[#1d5bd6] hover:bg-white px-3.5 py-2.5 flex flex-col items-center justify-center gap-1 text-slate-700 hover:text-[#1d5bd6] transition-colors shrink-0 min-w-[88px] shadow-2xs"
                >
                  <Scissors className="w-4 h-4" />
                  <span className="text-xs font-bold whitespace-nowrap">Split Bill</span>
                </button>
              )}

              {!hiddenTools.includes('Merge Bill') && (
                <button
                  type="button"
                  onClick={() => setActiveSubModal('merge_bill')}
                  className="rounded-xl border border-white/85 ring-1 ring-blue-200/45 bg-white/88 hover:border-[#1d5bd6] hover:bg-white px-3.5 py-2.5 flex flex-col items-center justify-center gap-1 text-slate-700 hover:text-[#1d5bd6] transition-colors shrink-0 min-w-[88px] shadow-2xs"
                >
                  <GitMerge className="w-4 h-4" />
                  <span className="text-xs font-bold whitespace-nowrap">Merge Bill</span>
                </button>
              )}
            </div>

            {/* Payment Method Grid (Boxes) */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 shrink-0">
              {visiblePaymentMethods.map((methodDef) => {
                const alreadyAdded = addedPayments.some((p) => p.method === methodDef.id);
                const disabled = alreadyAdded || splitDisabledByMax;
                return (
                  <button
                    key={methodDef.id}
                    type="button"
                    onClick={() => openMethodDialog(methodDef.id)}
                    disabled={disabled}
                    className={`rounded-xl border px-3 py-3.5 text-center transition-colors min-h-[54px] flex flex-col items-center justify-center ${
                      alreadyAdded
                        ? 'border-[#1d5bd6] bg-blue-500/15 text-[#1d5bd6] ring-1 ring-[#1d5bd6]/30'
                        : disabled
                        ? 'border-white/75 bg-white/40 text-slate-400 cursor-not-allowed'
                        : 'border-white/85 ring-1 ring-blue-200/45 bg-white/70 text-slate-800 hover:border-[#1d5bd6] hover:bg-white/90 shadow-[0_4px_16px_rgba(29,91,214,0.05)]'
                    }`}
                  >
                    <span className="text-sm font-bold whitespace-nowrap">{methodDef.label}</span>
                    {methodDef.id === 'Deposit' && linkedCustomer && (
                      <span className="text-[10px] font-mono-num font-semibold text-emerald-700 mt-0.5">
                        Saldo: {formatRupiah(availableCustomerDeposit)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Added Payment Rows Area (Max 2 Split Payment) */}
            <div className="flex-1 min-h-[96px] overflow-y-auto pos-scroll space-y-2">
              {addedPayments.length > 0 && (
                <>
                  {addedPayments.map((entry, idx) => {
                    const label =
                      PAYMENT_METHOD_DEFS.find((m) => m.id === entry.method)?.label || entry.method;
                    return (
                      <div
                        key={entry.id}
                        className="rounded-xl bg-white/88 border border-white/90 ring-1 ring-blue-200/45 px-4 py-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-slate-900">
                            {label}
                            {addedPayments.length > 1 && (
                              <span className="ml-1.5 text-[11px] font-semibold text-slate-400">
                                ({idx === 0 ? 'Bayar 1' : 'Bayar 2'})
                              </span>
                            )}
                          </p>
                          {entry.method === 'Deposit' && linkedCustomer && (
                            <p className="text-[11px] text-emerald-700 font-medium truncate">
                              Pelanggan: {linkedCustomer.name}
                            </p>
                          )}
                          {entry.reference && (
                            <p className="text-[11px] text-slate-500 truncate">
                              Ref: {entry.reference}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <span className="text-sm font-extrabold font-mono-num text-slate-900">
                            {formatRupiah(entry.amountEntered)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemovePaymentRow(entry.id)}
                            className="w-7 h-7 rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center justify-center transition-colors"
                            aria-label={`Hapus ${entry.method}`}
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  {addedPayments.length === 1 && kurangBayar > 0 && (
                    <div className="rounded-xl bg-blue-50/90 border border-blue-200/75 px-3.5 py-2.5 text-xs text-[#1d5bd6] font-semibold flex items-center justify-between">
                      <span>Pilih 1 metode lagi untuk pelunasan otomatis sisa</span>
                      <span className="font-mono-num font-extrabold">{formatRupiah(kurangBayar)}</span>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Percetakan: Compact SPK & Production Info */}
            {isSpkCheckoutEnabled && (
              <div className="rounded-xl bg-white/85 border border-blue-200/60 px-3.5 py-2.5 shrink-0 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold text-[#1d5bd6] uppercase tracking-wider">
                    Detail Produksi &amp; SPK {existingOrder?.spkNumber ? `(${existingOrder.spkNumber})` : ''}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Bisa simpan DP parsial atau Piutang Rp 0
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                      Deadline Selesai
                    </label>
                    <input
                      type="datetime-local"
                      value={spkDeadline}
                      onChange={(e) => setSpkDeadline(e.target.value)}
                      className="w-full rounded-lg border border-blue-200/75 bg-white px-2.5 py-1.5 text-xs focus:border-[#1d5bd6] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                      Operator / Desainer
                    </label>
                    <input
                      type="text"
                      list="spk-operator-list"
                      value={spkOperator}
                      onChange={(e) => setSpkOperator(e.target.value)}
                      placeholder="Nama operator..."
                      className="w-full rounded-lg border border-blue-200/75 bg-white px-2.5 py-1.5 text-xs focus:border-[#1d5bd6] focus:outline-none"
                    />
                    {state.employees.length > 0 && (
                      <datalist id="spk-operator-list">
                        {state.employees
                          .filter((emp) => emp.active)
                          .map((emp) => (
                            <option key={emp.id} value={emp.name} />
                          ))}
                      </datalist>
                    )}
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                      Catatan Produksi SPK
                    </label>
                    <input
                      type="text"
                      value={spkNotes}
                      onChange={(e) => setSpkNotes(e.target.value)}
                      placeholder="Acc file, finishing khusus..."
                      className="w-full rounded-lg border border-blue-200/75 bg-white px-2.5 py-1.5 text-xs focus:border-[#1d5bd6] focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Bottom 3-Column Payment Summary & Bayar CTA */}
            <div className="space-y-2.5 shrink-0 mt-auto">
              <div className="rounded-xl bg-white/90 border border-white/90 ring-1 ring-blue-200/45 px-3 py-3 grid grid-cols-3 gap-2 text-center shadow-xs">
                <div>
                  <p className="text-[11px] font-semibold text-slate-500">Total Bayar</p>
                  <p className="text-sm sm:text-base font-extrabold font-mono-num text-slate-900 mt-0.5">
                    {formatRupiah(totalEntered)}
                  </p>
                </div>
                <div className="border-x border-blue-200/60 px-1">
                  <p className="text-[11px] font-semibold text-slate-500">
                    {isSpkCheckoutEnabled ? 'Sisa / Piutang' : 'Kurang Bayar'}
                  </p>
                  <p
                    className={`text-sm sm:text-base font-extrabold font-mono-num mt-0.5 ${
                      kurangBayar > 0 ? 'text-red-600' : 'text-emerald-600'
                    }`}
                  >
                    {formatRupiah(kurangBayar)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold text-slate-500">Kembalian</p>
                  <p
                    className={`text-sm sm:text-base font-extrabold font-mono-num mt-0.5 ${
                      kembalian > 0 ? 'text-emerald-600' : 'text-slate-900'
                    }`}
                  >
                    {formatRupiah(kembalian)}
                  </p>
                </div>
              </div>

              <div className={`grid gap-2.5 ${isSpkCheckoutEnabled && kurangBayar > 0 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
                {isSpkCheckoutEnabled && kurangBayar > 0 && (
                  <button
                    type="button"
                    onClick={handleSaveDpOrSpk}
                    className="w-full rounded-xl py-3.5 px-3 text-sm font-extrabold border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 transition min-h-[48px]"
                  >
                    {totalEntered > 0
                      ? `Simpan DP (${formatRupiah(totalEntered)}) & SPK`
                      : 'Simpan Piutang (Rp 0) & SPK'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleFinalPay}
                  disabled={!canCompletePay}
                  className={`w-full rounded-xl py-3.5 text-sm font-extrabold transition min-h-[48px] ${
                    canCompletePay
                      ? 'bg-[#1d5bd6] hover:bg-blue-700 text-white shadow-xs'
                      : 'bg-white/55 border border-white/85 text-slate-400 cursor-not-allowed'
                  }`}
                >
                  {priorPaid > 0 ? 'Lunasi Sekarang' : 'Bayar Lunas'}
                </button>
              </div>
            </div>
          </section>
        </main>
      )}

      {/* PAYMENT METHOD POPUP MODAL (Reference Image 2) */}
      {popupMethod && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white/95 border border-white/90 ring-1 ring-blue-200/50 shadow-[0_24px_60px_rgba(15,23,42,0.22)] overflow-hidden flex flex-col max-h-[92vh]">
            {/* Popup Blue Header */}
            <div className="bg-[#1d5bd6] border-b border-white/20 text-white px-4 py-3 flex items-center justify-between shrink-0">
              <button
                type="button"
                onClick={() => setPopupMethod(null)}
                className="p-1.5 rounded-lg hover:bg-white/15"
                aria-label="Tutup dialog metode bayar"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <h3 className="text-base font-extrabold">
                {PAYMENT_METHOD_DEFS.find((m) => m.id === popupMethod)?.popupTitle || popupMethod}
              </h3>
              <div className="w-8" />
            </div>

            {/* Popup Body */}
            <div className="p-4 sm:p-5 space-y-4 overflow-y-auto pos-scroll">
              {/* Total Remaining Due */}
              <div className="text-center">
                <p className="text-xs font-semibold text-slate-500">
                  {addedPayments.length > 0 ? 'Sisa Tagihan (Otomatis)' : 'Total'}
                </p>
                <p className="text-2xl font-extrabold font-mono-num text-slate-900 mt-0.5">
                  {formatRupiah(kurangBayar)}
                </p>
              </div>

              {/* CASH (TUNAI) 3x3 PRESETS */}
              {popupMethod === 'Tunai' && (
                <div className="grid grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setPopupAmountStr(String(kurangBayar))}
                    className="rounded-xl border border-white/85 ring-1 ring-blue-200/45 bg-white/75 hover:border-[#1d5bd6] hover:bg-white py-3 px-2 text-xs sm:text-sm font-bold text-slate-800 transition min-h-[46px]"
                  >
                    Uang Pas
                  </button>
                  {CASH_PRESET_AMOUNTS.map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() =>
                        setPopupAmountStr(String(popupNumericAmount + amt))
                      }
                      className="rounded-xl border border-white/85 ring-1 ring-blue-200/45 bg-white/75 hover:border-[#1d5bd6] hover:bg-white py-3 px-2 text-xs sm:text-sm font-bold font-mono-num text-slate-800 transition min-h-[46px]"
                    >
                      {formatRupiah(amt)}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setPopupAmountStr('')}
                    className="rounded-xl border border-red-600 bg-red-600 hover:bg-red-700 py-3 px-2 text-xs sm:text-sm font-bold text-white transition min-h-[46px]"
                  >
                    Hapus Semua
                  </button>
                </div>
              )}

              {/* QRIS PREVIEW */}
              {popupMethod === 'QRIS' && (
                <div className="rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/85 p-3.5 flex flex-col sm:flex-row items-center gap-4">
                  {state.settings.showQrisOnPayment !== false && (
                    <div className="p-2.5 rounded-xl bg-white border border-slate-200 shrink-0">
                      {state.settings.qrisImage ? (
                        <img
                          src={state.settings.qrisImage}
                          alt="QRIS Outlet"
                          className="w-28 h-28 object-contain"
                        />
                      ) : (
                        <QRCodeSVG
                          value={`00020101021126570011ID.CO.QRIS.WWW0118936009143000000000520458125303360540${Math.round(
                            popupNumericAmount || kurangBayar
                          )}5802ID5912${(state.settings.qrisMerchantName || 'EZPOS').slice(
                            0,
                            12
                          )}6304EZ01`}
                          size={112}
                        />
                      )}
                    </div>
                  )}
                  <div className="flex-1 space-y-1 text-xs text-slate-600">
                    <p className="font-bold text-slate-900">
                      {state.settings.qrisMerchantName || state.settings.outletName}
                    </p>
                    <p>
                      Nominal otomatis terisi sesuai sisa tagihan. Ubah jika ingin bayar sebagian
                      (Split Payment).
                    </p>
                  </div>
                </div>
              )}

              {/* TRANSFER BANK / DEBIT INFO */}
              {(popupMethod === 'Transfer Bank' || popupMethod === 'Debit') && (
                <div className="rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/60 backdrop-blur-md p-3.5 text-xs space-y-1">
                  <p className="text-slate-500">
                    {popupMethod === 'Transfer Bank'
                      ? 'Rekening Tujuan Transfer'
                      : 'Terminal Mesin EDC Debit'}
                  </p>
                  <p className="text-sm font-bold text-slate-900">
                    {popupMethod === 'Transfer Bank'
                      ? state.settings.bankInfo || 'BCA 8801-2233-44 a.n. EZ POS'
                      : 'EDC BCA / Mandiri / BRI'}
                  </p>
                </div>
              )}

              {/* DEPOSIT CUSTOMER PICKER & BALANCE */}
              {popupMethod === 'Deposit' && (
                <div className="space-y-3">
                  {!linkedCustomer ? (
                    <div className="rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/60 backdrop-blur-md p-3 space-y-2.5">
                      <p className="text-xs font-bold text-slate-800">
                        Pilih Pelanggan untuk Pembayaran Deposit (DP)
                      </p>
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={depositCustomerQuery}
                          onChange={(e) => setDepositCustomerQuery(e.target.value)}
                          placeholder="Cari nama atau nomor HP pelanggan..."
                          className="w-full rounded-lg border border-blue-200/75 bg-white/80 focus:bg-white pl-8 pr-3 py-2 text-xs focus:border-[#1d5bd6] focus:outline-none"
                        />
                      </div>
                      {filteredCustomers.length === 0 ? (
                        <p className="text-xs text-slate-500 py-2">
                          Pelanggan tidak ditemukan. Tambah pelanggan &amp; isi deposit melalui menu{' '}
                          <strong>Pelanggan</strong> di sidebar kiri.
                        </p>
                      ) : (
                        <div className="max-h-44 overflow-y-auto pos-scroll space-y-1.5">
                          {filteredCustomers.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => {
                                selectDraftCustomer(c.id);
                                const prefill = Math.min(kurangBayar, c.depositBalance);
                                setPopupAmountStr(prefill > 0 ? String(prefill) : '0');
                              }}
                              className="w-full flex items-center justify-between gap-2 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/75 hover:bg-white hover:border-[#1d5bd6] px-3 py-2 text-left text-xs transition"
                            >
                              <div className="min-w-0">
                                <p className="font-bold text-slate-900 truncate">{c.name}</p>
                                <p className="text-[11px] text-slate-500 font-mono-num">{c.phone}</p>
                              </div>
                              <span
                                className={`font-mono-num font-bold shrink-0 ${
                                  c.depositBalance > 0 ? 'text-emerald-700' : 'text-slate-400'
                                }`}
                              >
                                {formatRupiah(c.depositBalance)}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-emerald-300/75 bg-emerald-50/90 p-3.5 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">
                          {linkedCustomer.name} ({linkedCustomer.phone})
                        </span>
                        <button
                          type="button"
                          onClick={() => selectDraftCustomer(null)}
                          className="text-[11px] font-bold text-[#1d5bd6] hover:underline"
                        >
                          Ganti Pelanggan
                        </button>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-emerald-900">Saldo Deposit Tersedia</span>
                        <span className="font-mono-num font-extrabold text-sm text-emerald-700">
                          {formatRupiah(availableCustomerDeposit)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between pt-1 border-t border-emerald-200/80">
                        <button
                          type="button"
                          onClick={() =>
                            setPopupAmountStr(
                              String(Math.min(kurangBayar, availableCustomerDeposit))
                            )
                          }
                          className="font-bold text-[#1d5bd6] hover:underline"
                        >
                          Pakai Maksimal ({formatRupiah(Math.min(kurangBayar, availableCustomerDeposit))})
                        </button>
                        {availableCustomerDeposit < kurangBayar && (
                          <span className="text-[11px] font-semibold text-amber-700">
                            Sisa dibayar metode ke-2
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Amount Input Box (Reference Image 2 bottom input) */}
              <div>
                <div className="flex items-center rounded-xl border border-blue-200/75 bg-white/80 focus-within:bg-white px-3.5 py-2.5 focus-within:border-[#1d5bd6]">
                  <span className="text-base font-bold text-slate-500 mr-2">Rp</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={popupAmountStr === '' ? '' : formatPlainNumber(popupNumericAmount)}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, '');
                      setPopupAmountStr(digits);
                    }}
                    placeholder="0"
                    className="w-full text-lg font-extrabold font-mono-num text-slate-900 focus:outline-none bg-transparent"
                  />
                </div>
                {popupMethod === 'Tunai' && popupNumericAmount > kurangBayar && (
                  <p className="text-xs font-semibold text-emerald-600 mt-1.5 font-mono-num">
                    Kembalian: {formatRupiah(popupNumericAmount - kurangBayar)}
                  </p>
                )}
              </div>

              {/* Optional Reference Input for non-cash */}
              {(popupMethod === 'QRIS' ||
                popupMethod === 'Transfer Bank' ||
                popupMethod === 'Debit') && (
                <input
                  type="text"
                  value={popupRef}
                  onChange={(e) => setPopupRef(e.target.value)}
                  placeholder="Catatan / No. Referensi (opsional)"
                  className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3.5 py-2 text-xs focus:border-[#1d5bd6] focus:outline-none"
                />
              )}

              {/* Popup Actions: Batal | Ok */}
              <div className="grid grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setPopupMethod(null)}
                  className="rounded-xl border border-blue-200/75 bg-white/75 hover:bg-white py-3 text-sm font-bold text-slate-700 min-h-[46px]"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleConfirmPopup}
                  disabled={
                    popupMethod === 'Deposit' &&
                    (!linkedCustomer ||
                      availableCustomerDeposit <= 0 ||
                      popupNumericAmount <= 0 ||
                      popupNumericAmount > availableCustomerDeposit)
                  }
                  className="rounded-xl bg-[#1d5bd6] hover:bg-blue-700 disabled:bg-white/55 disabled:text-slate-400 py-3 text-sm font-extrabold text-white min-h-[46px]"
                >
                  Ok
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUB-MODAL: SPLIT BILL PER ITEM */}
      {activeSubModal === 'split_bill' && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-xl rounded-2xl bg-white/82 backdrop-blur-2xl border border-white/85 ring-1 ring-blue-200/50 shadow-[0_24px_60px_rgba(15,23,42,0.22)] overflow-hidden flex flex-col max-h-[90vh]">
            <div className="bg-[#1d5bd6]/90 backdrop-blur-xl border-b border-white/20 text-white px-4 py-3 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <Scissors className="w-4 h-4" />
                <h3 className="text-sm font-extrabold">Split Bill</h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveSubModal(null)}
                className="text-xs font-bold hover:underline"
              >
                Tutup
              </button>
            </div>

            <div className="p-4 space-y-4 overflow-y-auto pos-scroll">
              <p className="text-xs text-slate-600">
                Pilih item &amp; jumlah yang dibayar sekarang. Sisa item tetap tersimpan sebagai
                Open Order.
              </p>

              <div className="divide-y divide-blue-100/70 border border-white/85 ring-1 ring-blue-200/40 bg-white/55 rounded-xl overflow-hidden max-h-56 overflow-y-auto pos-scroll">
                {draft.items.map((it) => {
                  const chosen = splitQtyMap[it.lineId] || 0;
                  return (
                    <div
                      key={it.lineId}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-2 bg-white/55"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-slate-900 truncate">{it.name}</p>
                        <p className="text-xs text-slate-500 font-mono-num">
                          Maks {it.qty} · {formatRupiah(it.unitPrice)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setSplitQtyMap((prev) => ({
                              ...prev,
                              [it.lineId]: Math.max(0, chosen - 1),
                            }))
                          }
                          className="w-8 h-8 rounded-lg border border-blue-200/75 bg-white/75 font-bold text-slate-700"
                        >
                          -
                        </button>
                        <input
                          type="number"
                          min={0}
                          max={it.qty}
                          inputMode="numeric"
                          value={chosen}
                          onChange={(e) => {
                            const val = Math.min(
                              it.qty,
                              Math.max(0, parseInt(e.target.value, 10) || 0)
                            );
                            setSplitQtyMap((prev) => ({ ...prev, [it.lineId]: val }));
                          }}
                          onFocus={(e) => e.target.select()}
                          className="w-11 h-8 text-center text-sm font-bold font-mono-num rounded-lg border border-blue-200/75 bg-white/80 focus:border-[#1d5bd6] focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setSplitQtyMap((prev) => ({
                              ...prev,
                              [it.lineId]: Math.min(it.qty, chosen + 1),
                            }))
                          }
                          className="w-8 h-8 rounded-lg border border-blue-200/75 bg-white/75 font-bold text-slate-700"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Metode Bayar Split Bill
                  </label>
                  <select
                    value={splitBillMethod}
                    onChange={(e) => setSplitBillMethod(e.target.value as SinglePayMethod)}
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2.5 text-sm font-semibold"
                  >
                    {visiblePaymentMethods.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
                {splitBillMethod === 'Tunai' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Tunai Diterima (Kosong = Pas)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={splitBillCash}
                      onChange={(e) => setSplitBillCash(e.target.value)}
                      placeholder={String(splitBillTotal)}
                      className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2.5 text-sm font-mono-num font-bold"
                    />
                  </div>
                )}
              </div>

              <div className="rounded-xl bg-blue-50/90 border border-blue-200/75 p-3.5 flex items-center justify-between">
                <span className="text-xs font-semibold text-blue-900">Total Split Dipilih</span>
                <span className="text-lg font-extrabold font-mono-num text-[#1d5bd6]">
                  {formatRupiah(splitBillTotal)}
                </span>
              </div>
            </div>

            <div className="px-4 py-3 bg-white/90 border-t border-blue-200/55 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setActiveSubModal(null)}
                className="rounded-xl border border-blue-200/75 bg-white/75 hover:bg-white py-3 text-sm font-bold text-slate-700"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleSplitBillConfirm}
                className="rounded-xl bg-[#1d5bd6] hover:bg-blue-700 py-3 text-sm font-extrabold text-white"
              >
                Bayar {formatRupiah(splitBillTotal)}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SUB-MODAL: MERGE BILL (MERGE OPEN ORDERS) */}
      {activeSubModal === 'merge_bill' && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white border border-blue-200/75 shadow-[0_24px_60px_rgba(15,23,42,0.24)] overflow-hidden flex flex-col max-h-[88vh]">
            <div className="bg-[#1d5bd6] border-b border-blue-700 text-white px-4 py-3 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <GitMerge className="w-4 h-4" />
                <h3 className="text-sm font-extrabold">Merge Bill</h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveSubModal(null)}
                className="text-xs font-bold hover:underline"
              >
                Tutup
              </button>
            </div>

            <div className="px-4 pt-3.5 pb-2 shrink-0 border-b border-blue-100 bg-blue-50/40">
              <p className="text-xs text-slate-600">
                Pilih pesanan tersimpan (Open Order) yang ingin digabungkan ke tagihan aktif:
              </p>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto pos-scroll overscroll-contain p-4 space-y-2">
              {openOrdersToMerge.length === 0 ? (
                <div className="rounded-xl border border-blue-200/60 bg-slate-50 p-6 text-center text-xs text-slate-500">
                  Belum ada pesanan tersimpan lain yang tersedia untuk digabungkan.
                </div>
              ) : (
                openOrdersToMerge.map((ord) => {
                  const checked = selectedMergeIds.includes(ord.id);
                  return (
                    <button
                      key={ord.id}
                      type="button"
                      onClick={() =>
                        setSelectedMergeIds((prev) =>
                          checked ? prev.filter((id) => id !== ord.id) : [...prev, ord.id]
                        )
                      }
                      className={`w-full flex items-center justify-between p-3.5 rounded-xl border text-left transition-colors min-h-[56px] ${
                        checked
                          ? 'border-[#1d5bd6] bg-blue-50'
                          : 'border-blue-200/70 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                            checked
                              ? 'bg-[#1d5bd6] border-[#1d5bd6] text-white'
                              : 'border-blue-200 bg-white'
                          }`}
                        >
                          {checked && <Check className="w-3.5 h-3.5" />}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-slate-900 truncate">
                            {ord.orderNumber} · {ord.tableName || ord.orderType}
                          </p>
                          <p className="text-xs text-slate-500 truncate">
                            {ord.customerName?.trim() || '-'} · {ord.items.length} item
                          </p>
                        </div>
                      </div>
                      <span className="text-sm font-extrabold font-mono-num text-[#1d5bd6] shrink-0 pl-2">
                        {formatRupiah(ord.total)}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <div className="px-4 py-3 bg-slate-50 border-t border-blue-200/55 grid grid-cols-2 gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setActiveSubModal(null)}
                className="rounded-xl border border-blue-200/75 bg-white hover:bg-slate-100 py-3 text-sm font-bold text-slate-700"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={selectedMergeIds.length === 0}
                onClick={handleMergeConfirm}
                className="rounded-xl bg-[#1d5bd6] hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 py-3 text-sm font-extrabold text-white"
              >
                Gabungkan ({selectedMergeIds.length})
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
