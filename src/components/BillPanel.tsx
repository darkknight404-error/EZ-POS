import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Armchair,
  ArrowLeft,
  ArrowRightLeft,
  Award,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  CreditCard,
  Gift,
  Globe,
  Lock,
  Minus,
  Percent,
  Plus,
  Printer,
  ReceiptText,
  RefreshCw,
  Save,
  Search,
  ShoppingBag,
  StickyNote,
  Tag,
  Ticket,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { CartItem, DiscountType, Order, OrderType, TableItem } from '../types/pos';
import { getBusinessFeatures } from '../utils/businessMode';
import {
  calcCartItemCommission,
  calcCartLineDiscount,
  formatModifierLabel,
  formatRupiah,
  getActiveCurrency,
} from '../utils/format';
import { tr } from '../utils/i18n';
import {
  getEffectiveOrderTypeOptions,
  getVariantSellPrice,
} from '../utils/pricing';
import { formatPrintSpecSummary } from '../utils/printing';
import { getTableTimerMetrics } from '../utils/tableTimer';
import { TableTimerModal } from './TableTimerModal';

interface BillPanelProps {
  onOpenPayment: () => void;
  onPrintPreBill: (order: Order) => void;
}

interface SwipeSession {
  lineId: string;
  startX: number;
  startY: number;
  lockedAxis: 'none' | 'x' | 'y';
  currentOffset: number;
}

export const BillPanel: React.FC<BillPanelProps> = ({ onOpenPayment, onPrintPreBill }) => {
  const {
    state,
    currentUser,
    activeShift,
    draft,
    draftTotals,
    setDraftMeta,
    selectDraftCustomer,
    togglePointRewardInCart,
    togglePointDiscountReward,
    applyCouponToDraft,
    removeCouponFromDraft,
    upsertCustomer,
    topUpCustomerDeposit,
    setActiveNav,
    updateCartQty,
    setCartItemQty,
    removeCartItem,
    updateCartItemNote,
    updateCartItemDiscount,
    updateCartItemNegotiatedPrice,
    updateCartItemUnit,
    updateCartItemVariant,
    updateCartItemModifiers,
    setCartItemCommissionEmployee,
    setDraftDefaultCommissionEmployee,
    clearDraft,
    saveDraftAsOpenOrder,
    loadOrderToDraft,
    mergeOnlineOrderIntoTableBill,
    moveTableOrder,
    buildPreviewOrder,
    notify,
  } = usePOS();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [billView, setBillView] = useState<'bill' | 'more' | 'points'>('bill');
  const [showOpenOrdersModal, setShowOpenOrdersModal] = useState(false);
  const [pesananTab, setPesananTab] = useState<'pos' | 'online'>('pos');
  const [pesananSearch, setPesananSearch] = useState('');
  const [pesananSortDir, setPesananSortDir] = useState<'desc' | 'asc'>('desc');
  const [dismissedMergeIds, setDismissedMergeIds] = useState<string[]>([]);
  const [showTableModal, setShowTableModal] = useState(false);
  const [tableAreaFilter, setTableAreaFilter] = useState<string>('Semua');
  const [movingFromTableId, setMovingFromTableId] = useState<string | null>(null);
  const [timerModalTable, setTimerModalTable] = useState<TableItem | null>(null);
  const [timerNowMs, setTimerNowMs] = useState(() => Date.now());
  const [showOrderNoteInput, setShowOrderNoteInput] = useState(false);
  const [showCustomerInput, setShowCustomerInput] = useState(false);
  const [custSearch, setCustSearch] = useState('');
  const [showQuickRegisterCust, setShowQuickRegisterCust] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [showQuickDeposit, setShowQuickDeposit] = useState(false);
  const [quickDepAmount, setQuickDepAmount] = useState('');
  const [quickDepMethod, setQuickDepMethod] = useState<'Tunai' | 'QRIS' | 'Transfer Bank' | 'Debit'>('Tunai');
  const [expandedLineId, setExpandedLineId] = useState<string | null>(null);
  const [qtyEditMap, setQtyEditMap] = useState<Record<string, string>>({});
  const [showItemDiscount, setShowItemDiscount] = useState(false);
  const [noteBuffer, setNoteBuffer] = useState('');
  const [itemDiscType, setItemDiscType] = useState<DiscountType>('percent');
  const [itemDiscVal, setItemDiscVal] = useState('');
  const [negoInput, setNegoInput] = useState('');
  const [couponInput, setCouponInput] = useState('');
  const [couponFeedback, setCouponFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [showBillSummary, setShowBillSummary] = useState(false);

  // Horizontal swipe-left state to remove entire item line
  const [swipeVisual, setSwipeVisual] = useState<{ lineId: string; offset: number } | null>(null);
  const swipeRef = useRef<SwipeSession | null>(null);
  const suppressClickRef = useRef(false);
  const removeCartItemRef = useRef(removeCartItem);
  removeCartItemRef.current = removeCartItem;

  const lang = state.settings.language;
  const currency = getActiveCurrency();
  const canGiveDiscount =
    currentUser?.role === 'owner' || Boolean(currentUser?.permissions?.canGiveDiscount);
  const hideOrderTotal = Boolean(currentUser?.permissions?.hideOrderTotal);

  const totalQty = draft.items.reduce((s, it) => s + it.qty, 0);
  const openOrders = state.orders
    .filter((o) => o.status === 'open')
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const openPosOrders = openOrders.filter((o) => !o.isOnlineOrder);
  const openOnlineOrders = openOrders.filter((o) => o.isOnlineOrder);
  const openOrdersCount = openOrders.length;
  const openOnlineOrdersCount = openOnlineOrders.length;
  const openOrdersView = () => {
    if (openOnlineOrders.length > 0 && openPosOrders.length === 0) {
      setPesananTab('online');
    } else if (openPosOrders.length > 0) {
      setPesananTab('pos');
    }
    setPesananSearch('');
    setShowOpenOrdersModal(true);
  };
  const activeEmployees = state.employees.filter((e) => e.active);
  const hasCommissionFeature =
    activeEmployees.length > 0 &&
    (state.products.some((p) => p.commissionEnabled) ||
      draft.items.some((it) => Boolean(it.commissionEmployeeId || it.commissionValue)));

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const s = swipeRef.current;
      if (!s) return;
      const dx = e.clientX - s.startX;
      const dy = e.clientY - s.startY;

      if (s.lockedAxis === 'none') {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
          s.lockedAxis = 'y';
          return;
        }
        if (dx < -10 && Math.abs(dx) > Math.abs(dy)) {
          s.lockedAxis = 'x';
          suppressClickRef.current = true;
        } else {
          return;
        }
      }

      if (s.lockedAxis !== 'x') return;
      const clamped = Math.max(-96, Math.min(0, dx));
      s.currentOffset = clamped;
      setSwipeVisual({ lineId: s.lineId, offset: clamped });
    };

    const handlePointerEnd = () => {
      const s = swipeRef.current;
      if (!s) return;
      const shouldRemove = s.lockedAxis === 'x' && s.currentOffset <= -52;
      const targetLineId = s.lineId;
      swipeRef.current = null;
      setSwipeVisual(null);

      if (shouldRemove) {
        removeCartItemRef.current(targetLineId);
        setExpandedLineId((prev) => (prev === targetLineId ? null : prev));
      }
      if (suppressClickRef.current) {
        setTimeout(() => {
          suppressClickRef.current = false;
        }, 60);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerEnd);
    window.addEventListener('pointercancel', handlePointerEnd);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerEnd);
      window.removeEventListener('pointercancel', handlePointerEnd);
    };
  }, []);

  const handleRowPointerDown = (lineId: string, e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    swipeRef.current = {
      lineId,
      startX: e.clientX,
      startY: e.clientY,
      lockedAxis: 'none',
      currentOffset: 0,
    };
  };

  const toggleExpandItem = (item: CartItem) => {
    if (suppressClickRef.current) return;
    if (expandedLineId === item.lineId) {
      setExpandedLineId(null);
      setShowItemDiscount(false);
      return;
    }
    setExpandedLineId(item.lineId);
    setShowItemDiscount(false);
    setNoteBuffer(item.note || '');
    setNegoInput(String(item.unitPrice));
    setItemDiscType(item.discountType || 'percent');
    setItemDiscVal(item.discountValue && item.discountValue > 0 ? String(item.discountValue) : '');
  };

  const handleSaveOrder = () => {
    const saved = saveDraftAsOpenOrder();
    if (saved) setMobileOpen(false);
  };

  const handlePreBill = () => {
    if (draft.items.length === 0) {
      notify('Keranjang masih kosong.', 'error');
      return;
    }
    const preview = buildPreviewOrder();
    onPrintPreBill(preview);
  };

  const { businessType, tablesEnabled, supportsGuestCount } = getBusinessFeatures(state.settings);
  const tableTimerEnabled = tablesEnabled && Boolean(state.settings.enableTableTimer);
  const hasAnyActiveTimer = tableTimerEnabled && state.tables.some((t) => Boolean(t.timer));

  useEffect(() => {
    if (!tableTimerEnabled || (!showTableModal && !hasAnyActiveTimer)) return;
    setTimerNowMs(Date.now());
    const id = window.setInterval(() => setTimerNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [tableTimerEnabled, showTableModal, hasAnyActiveTimer]);

  const activeTimerCount = tableTimerEnabled
    ? state.tables.filter((t) => Boolean(t.timer)).length
    : 0;
  const expiredTimerCount = tableTimerEnabled
    ? state.tables.filter(
        (t) => t.timer && getTableTimerMetrics(t.timer, timerNowMs).isExpired
      ).length
    : 0;
  const orderTypeOptions = getEffectiveOrderTypeOptions(
    businessType,
    tablesEnabled,
    state.settings.priceCategories
  );

  useEffect(() => {
    if (!draft.editingOrderId && !orderTypeOptions.some((o) => o.value === draft.orderType)) {
      setDraftMeta({ orderType: orderTypeOptions[0]?.value || 'Toko', tableId: '' });
    }
  }, [draft.editingOrderId, draft.orderType, orderTypeOptions, setDraftMeta]);

  const handlePayClick = () => {
    if (state.settings.requireShiftBeforeOrder && !activeShift) {
      notify('Wajib mulai shift terlebih dahulu sebelum membuat orderan.', 'error');
      return;
    }
    if (draft.items.length === 0) {
      notify('Pilih menu terlebih dahulu sebelum bayar.', 'error');
      return;
    }
    if (tablesEnabled && state.settings.requireTableForDineIn && draft.orderType === 'Dine In' && !draft.tableId) {
      notify('Wajib pilih meja untuk pesanan Dine In.', 'error');
      return;
    }
    setMobileOpen(false);
    onOpenPayment();
  };

  const linkedCustomer = draft.customerId
    ? state.customers.find((c) => c.id === draft.customerId)
    : undefined;
  const cleanCustomerName = linkedCustomer?.name || draft.customerName.trim();
  const hasCustomCustomer = Boolean(cleanCustomerName);

  useEffect(() => {
    if (!linkedCustomer && billView === 'points') {
      setBillView('more');
    }
  }, [linkedCustomer, billView]);

  const loyaltyEnabled = state.settings.enableLoyaltyPoints !== false;
  const pointRedeemUnit = Math.max(1, state.settings.pointRedeemValueRupiah || 500);
  const grossBeforePoints = Math.max(0, draftTotals.total + draftTotals.pointsDiscountAmount);
  const voucherPointsUsed = draftTotals.pointDiscountRewardPoints || 0;
  const rewardPointsUsed = draftTotals.rewardPointsUsed || 0;
  const remainingPointsForDiscount = linkedCustomer
    ? Math.max(0, linkedCustomer.points - rewardPointsUsed - voucherPointsUsed)
    : 0;
  const maxRedeemablePoints = linkedCustomer
    ? Math.min(remainingPointsForDiscount, Math.floor(grossBeforePoints / pointRedeemUnit))
    : 0;
  const activePointRewards = (state.settings.pointProductRewards || []).filter((r) => r.active);
  const totalUsedPoints = draftTotals.pointsRedeemed || 0;
  const remainingCustomerPoints = linkedCustomer
    ? Math.max(0, linkedCustomer.points - totalUsedPoints)
    : 0;

  const filteredCustomers = state.customers.filter((c) => {
    const q = custSearch.trim().toLowerCase();
    if (!q) return true;
    return c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q);
  });

  const handleQuickRegisterCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    const created = upsertCustomer({
      name: newCustName,
      phone: newCustPhone,
    });
    if (created) {
      selectDraftCustomer(created.id);
      setNewCustName('');
      setNewCustPhone('');
      setShowQuickRegisterCust(false);
      setCustSearch('');
    }
  };

  const handleQuickDepositSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkedCustomer) return;
    const amt = Number(quickDepAmount.replace(/\D/g, '')) || 0;
    const targetAccId =
      quickDepMethod === 'Tunai'
        ? 'coa_kas_laci'
        : state.coa.find((a) => a.type === 'Bank')?.id || 'coa_bank_bca';
    const res = topUpCustomerDeposit({
      customerId: linkedCustomer.id,
      amount: amt,
      paymentMethod: quickDepMethod,
      accountId: targetAccId,
    });
    if (res) {
      setQuickDepAmount('');
      setShowQuickDeposit(false);
    }
  };

  const activeTableObj =
    tablesEnabled && draft.tableId
      ? state.tables.find((t) => t.id === draft.tableId)
      : undefined;

  const billBody = (
    <div className="flex flex-col h-full bg-white/75 backdrop-blur-xl">
      {/* Top Boxed Header Bar: PESANAN | MEJA | MORE (Tanpa Icon) */}
      <div
        className={`grid ${tablesEnabled ? 'grid-cols-3' : 'grid-cols-2'} w-full shrink-0 border-b border-blue-200/60`}
      >
        <button
          type="button"
          onClick={() => {
            if (billView !== 'bill') {
              setBillView('bill');
            } else {
              openOrdersView();
            }
          }}
          title={
            openOrdersCount > 0
              ? `Lihat ${openOrdersCount} pesanan aktif`
              : 'Buka daftar pesanan'
          }
          className={`relative flex items-center justify-center gap-1.5 py-3 px-2 text-xs font-extrabold tracking-wide uppercase transition border-b-4 ${
            billView === 'bill' && !showTableModal
              ? 'bg-[#1d5bd6] hover:bg-[#1749b0] text-white border-b-white'
              : 'bg-[#1d5bd6] hover:bg-[#1749b0] text-white/95 border-b-transparent'
          }`}
        >
          <span>PESANAN</span>
          {openOrdersCount > 0 && (
            <span
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation();
                openOrdersView();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.stopPropagation();
                  e.preventDefault();
                  openOrdersView();
                }
              }}
              title="Lihat Daftar Pesanan"
              className={`inline-flex items-center justify-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold font-mono-num leading-none transition ${
                openOnlineOrdersCount > 0
                  ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                  : 'bg-white/25 hover:bg-white/35 text-white'
              }`}
            >
              {openOnlineOrdersCount > 0 && (
                <span className="w-1.5 h-1.5 rounded-full bg-red-600 animate-ping" />
              )}
              {openOrdersCount}
            </span>
          )}
        </button>

        {tablesEnabled && (
          <button
            type="button"
            onClick={() => {
              setMovingFromTableId(null);
              setShowTableModal(true);
            }}
            className={`flex items-center justify-center gap-1.5 py-3 px-2 text-xs font-extrabold tracking-wide uppercase transition bg-[#1d5bd6] hover:bg-[#1749b0] text-white border-l border-white/20 border-b-4 ${
              showTableModal ? 'border-b-white' : 'border-b-transparent'
            }`}
            title="Pilih atau Kelola Meja"
          >
            <span className="truncate max-w-[92px]">
              {activeTableObj ? activeTableObj.name : 'MEJA'}
            </span>
            {expiredTimerCount > 0 ? (
              <span
                className="inline-flex items-center gap-0.5 rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-bold font-mono-num text-white leading-none animate-pulse shrink-0"
                title={`${expiredTimerCount} timer meja sudah habis`}
              >
                <Clock className="w-2.5 h-2.5" />
                {expiredTimerCount}
              </span>
            ) : activeTimerCount > 0 ? (
              <span
                className="inline-flex items-center gap-0.5 rounded-full bg-white/20 px-1.5 py-0.5 text-[10px] font-bold font-mono-num text-white leading-none shrink-0"
                title={`${activeTimerCount} timer meja berjalan`}
              >
                <Clock className="w-2.5 h-2.5" />
                {activeTimerCount}
              </span>
            ) : null}
          </button>
        )}

        <button
          type="button"
          onClick={() => setBillView((v) => (v === 'bill' ? 'more' : 'bill'))}
          className={`flex items-center justify-center py-3 px-2 text-xs font-extrabold tracking-wide uppercase transition border-l border-white/20 border-b-4 ${
            billView === 'more' || billView === 'points'
              ? 'bg-[#ea580c] text-white border-b-white'
              : 'bg-[#f97316] hover:bg-[#ea580c] text-white border-b-transparent'
          }`}
        >
          <span>MORE</span>
        </button>
      </div>

      {/* Sub-Header Order Meta Rows */}
      <div className="px-3.5 pt-2.5 pb-2 border-b border-blue-100/80 space-y-2 shrink-0 bg-white/60 backdrop-blur-md">
        {/* Row 1: #Pesanan Baru | Pilih Pelanggan */}
        <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-xs font-bold text-slate-800 truncate">
              {draft.editingOrderNumber ? `#${draft.editingOrderNumber}` : '#Pesanan Baru'}
            </span>
            {draft.items.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setExpandedLineId(null);
                  clearDraft();
                  setBillView('bill');
                }}
                className="p-1 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 transition shrink-0"
                title="Kosongkan Bill"
                aria-label="Kosongkan Bill"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0 min-w-0">
            <button
              type="button"
              onClick={() => {
                setBillView('bill');
                setShowCustomerInput((v) => !v);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold transition ${
                hasCustomCustomer || showCustomerInput
                  ? 'bg-blue-50 text-[#1d5bd6]'
                  : 'text-slate-700 hover:bg-slate-100 hover:text-[#1d5bd6]'
              }`}
              title="Pilih atau Tambah Pelanggan"
            >
              <UserPlus className="w-3.5 h-3.5 shrink-0 text-[#1d5bd6]" />
              <span className="truncate max-w-[115px]">
                {hasCustomCustomer ? cleanCustomerName : 'Pilih Pelanggan'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 shrink-0"
              aria-label="Tutup panel bill"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Registered Customer / Walk-in Drawer */}
        {billView === 'bill' && showCustomerInput && (
          <div className="rounded-xl border border-blue-200/75 bg-blue-50/55 backdrop-blur-md p-2.5 space-y-2 text-xs">
            {linkedCustomer && (
              <div className="rounded-lg bg-white/75 backdrop-blur-md border border-blue-200/75 p-2 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 truncate">{linkedCustomer.name}</p>
                    <p className="text-[11px] text-slate-500 font-mono-num">{linkedCustomer.phone}</p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowQuickDeposit((v) => !v)}
                      className="rounded-lg bg-emerald-50/90 border border-emerald-200 px-2 py-1 text-[10px] font-bold text-emerald-700 hover:bg-emerald-100"
                    >
                      + Deposit
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        selectDraftCustomer(null);
                        setShowQuickDeposit(false);
                      }}
                      className="rounded-lg border border-blue-200/70 bg-white/70 px-2 py-1 text-[10px] font-bold text-slate-600 hover:bg-white"
                    >
                      Lepas
                    </button>
                  </div>
                </div>
                <div className="flex items-center gap-3 text-[11px]">
                  <span className="inline-flex items-center gap-1 font-bold text-emerald-700 font-mono-num">
                    <Wallet className="w-3 h-3" />
                    Deposit: {formatRupiah(linkedCustomer.depositBalance)}
                  </span>
                  <span className="inline-flex items-center gap-1 font-bold text-amber-700 font-mono-num">
                    <Award className="w-3 h-3" />
                    {linkedCustomer.points} Poin
                  </span>
                </div>

                {showQuickDeposit && (
                  <form onSubmit={handleQuickDepositSubmit} className="pt-1.5 border-t border-blue-100/70 space-y-1.5">
                    <div className="flex gap-1.5">
                      <input
                        type="number"
                        min={1000}
                        value={quickDepAmount}
                        onChange={(e) => setQuickDepAmount(e.target.value)}
                        placeholder="Nominal deposit (Rp)"
                        className="flex-1 min-w-0 rounded-lg border border-blue-200/75 bg-white/80 focus:bg-white px-2 py-1 text-xs font-mono-num focus:border-[#1d5bd6] focus:outline-none"
                        required
                      />
                      <select
                        value={quickDepMethod}
                        onChange={(e) =>
                          setQuickDepMethod(
                            e.target.value as 'Tunai' | 'QRIS' | 'Transfer Bank' | 'Debit'
                          )
                        }
                        className="rounded-lg border border-blue-200/75 bg-white/80 focus:bg-white px-2 py-1 text-[11px] font-semibold focus:border-[#1d5bd6] focus:outline-none"
                      >
                        <option value="Tunai">Tunai</option>
                        <option value="QRIS">QRIS</option>
                        <option value="Transfer Bank">Transfer</option>
                        <option value="Debit">Debit</option>
                      </select>
                      <button
                        type="submit"
                        className="rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 text-[11px] font-bold shrink-0"
                      >
                        Isi
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={custSearch}
                onChange={(e) => setCustSearch(e.target.value)}
                placeholder="Cari pelanggan (Nama / No. HP)..."
                className="flex-1 min-w-0 rounded-lg border border-blue-200/75 bg-white/80 focus:bg-white px-2.5 py-1.5 text-xs focus:border-[#1d5bd6] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowQuickRegisterCust((v) => !v)}
                className="rounded-lg bg-[#1d5bd6] text-white px-2.5 py-1.5 text-[11px] font-bold shrink-0"
              >
                {showQuickRegisterCust ? 'Tutup' : '+ Daftar'}
              </button>
              <button
                type="button"
                onClick={() => setShowCustomerInput(false)}
                className="rounded-lg border border-blue-200/70 bg-white/75 hover:bg-white text-slate-600 px-2 py-1.5 text-[11px] font-bold shrink-0"
              >
                OK
              </button>
            </div>

            {showQuickRegisterCust && (
              <form
                onSubmit={handleQuickRegisterCustomer}
                className="rounded-lg bg-white/75 backdrop-blur-md border border-blue-200/75 p-2 space-y-1.5"
              >
                <p className="text-[11px] font-bold text-slate-700">
                  Daftar Pelanggan Baru (Nama &amp; No. HP Wajib)
                </p>
                <input
                  type="text"
                  required
                  value={newCustName}
                  onChange={(e) => setNewCustName(e.target.value)}
                  placeholder="Nama Lengkap Pelanggan *"
                  className="w-full rounded-lg border border-blue-200/75 bg-white/80 focus:bg-white px-2.5 py-1.5 text-xs focus:border-[#1d5bd6] focus:outline-none"
                />
                <div className="flex gap-1.5">
                  <input
                    type="tel"
                    required
                    value={newCustPhone}
                    onChange={(e) => setNewCustPhone(e.target.value)}
                    placeholder="No. HP / WhatsApp *"
                    className="flex-1 min-w-0 rounded-lg border border-blue-200/75 bg-white/80 focus:bg-white px-2.5 py-1.5 text-xs font-mono-num focus:border-[#1d5bd6] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-[#1d5bd6] text-white px-3 py-1.5 text-[11px] font-bold shrink-0"
                  >
                    Simpan
                  </button>
                </div>
              </form>
            )}

            {state.customers.length > 0 && (
              <div className="max-h-28 overflow-y-auto pos-scroll space-y-1">
                {filteredCustomers.slice(0, 6).map((c) => {
                  const selected = draft.customerId === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        selectDraftCustomer(c.id);
                        setShowCustomerInput(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left transition ${
                        selected
                          ? 'border-[#1d5bd6] bg-blue-100/70 text-[#1d5bd6]'
                          : 'border-blue-200/65 bg-white/70 hover:bg-white hover:border-[#1d5bd6]'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-[11px] text-slate-900 truncate">{c.name}</p>
                        <p className="text-[10px] text-slate-500 font-mono-num">{c.phone}</p>
                      </div>
                      <div className="text-right shrink-0 text-[10px] font-mono-num">
                        {c.depositBalance > 0 && (
                          <p className="font-bold text-emerald-700">
                            Dep {formatRupiah(c.depositBalance)}
                          </p>
                        )}
                        <p className="text-amber-700 font-semibold">{c.points} Poin</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {!linkedCustomer && (
              <div className="flex items-center gap-1.5 pt-1 border-t border-blue-200/70">
                <input
                  type="text"
                  value={draft.customerName}
                  onChange={(e) => setDraftMeta({ customerName: e.target.value })}
                  placeholder="Atau ketik nama tamu cepat (opsional)..."
                  className="flex-1 min-w-0 rounded-lg border border-blue-200/75 bg-white/80 focus:bg-white px-2.5 py-1 text-[11px] focus:border-[#1d5bd6] focus:outline-none"
                />
                {hasCustomCustomer && (
                  <button
                    type="button"
                    onClick={() => setDraftMeta({ customerName: '' })}
                    className="px-2 py-1 rounded-lg border border-blue-200/70 bg-white/75 hover:bg-white text-slate-500 text-[10px] font-bold"
                  >
                    Reset
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {billView === 'bill' && linkedCustomer && !showCustomerInput && (
          <div className="flex items-center justify-between gap-2 rounded-lg bg-blue-50/70 border border-blue-200 px-2.5 py-1 text-[11px]">
            <span className="font-semibold text-slate-700 truncate">
              {linkedCustomer.name} ({linkedCustomer.phone})
            </span>
            <div className="flex items-center gap-2 shrink-0 font-mono-num font-bold">
              {linkedCustomer.depositBalance > 0 && (
                <span className="text-emerald-700">Dep: {formatRupiah(linkedCustomer.depositBalance)}</span>
              )}
              <span className="text-amber-700">{linkedCustomer.points} Poin</span>
            </div>
          </div>
        )}

        {/* Second Row: Guest Counter + Catatan Toggle + EZ POS Blue Order Type (Dine In / Take Away) */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            {supportsGuestCount ? (
              <div className="inline-flex items-center gap-0.5 text-slate-700 shrink-0">
                <Users className="w-3.5 h-3.5 text-[#1d5bd6] mr-0.5" />
                <button
                  type="button"
                  onClick={() => setDraftMeta({ guestCount: Math.max(1, draft.guestCount - 1) })}
                  className="w-5 h-6 rounded-md hover:bg-slate-100 flex items-center justify-center text-slate-500"
                  aria-label="Kurangi tamu"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <span className="text-xs font-bold font-mono-num min-w-[16px] text-center text-slate-800">
                  {draft.guestCount}
                </span>
                <button
                  type="button"
                  onClick={() => setDraftMeta({ guestCount: draft.guestCount + 1 })}
                  className="w-5 h-6 rounded-md hover:bg-slate-100 flex items-center justify-center text-slate-500"
                  aria-label="Tambah tamu"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            ) : (
              <span className="text-[11px] font-semibold text-slate-500">Layanan</span>
            )}

            <button
              type="button"
              onClick={() => {
                setBillView('bill');
                setShowOrderNoteInput((v) => !v);
              }}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition shrink-0 ${
                showOrderNoteInput || draft.notes.trim()
                  ? 'border-[#1d5bd6] bg-blue-50/80 text-[#1d5bd6]'
                  : 'border-blue-200/70 bg-white/75 hover:bg-white text-slate-600 hover:border-[#1d5bd6]'
              }`}
              title="Tambah Catatan Orderan (Bisa Enter)"
            >
              <StickyNote className="w-3 h-3 shrink-0" />
              <span>Catatan</span>
            </button>
          </div>

          <select
            value={
              orderTypeOptions.some((o) => o.value === draft.orderType)
                ? draft.orderType
                : orderTypeOptions[0]?.value || 'Toko'
            }
            onChange={(e) => setDraftMeta({ orderType: e.target.value as OrderType })}
            className="rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] px-3 py-1.5 text-xs font-bold text-white focus:outline-none cursor-pointer transition min-h-[30px] shrink-0"
          >
            {orderTypeOptions.map((opt) => (
              <option key={opt.value} value={opt.value} className="bg-white text-slate-900">
                {opt.priceCategoryName ? `${opt.label} (${opt.priceCategoryName})` : opt.label}
              </option>
            ))}
          </select>
        </div>

        {billView === 'bill' && (showOrderNoteInput || draft.notes.trim().length > 0) && (
          <div className="pt-0.5">
            <textarea
              rows={2}
              value={draft.notes}
              onChange={(e) => setDraftMeta({ notes: e.target.value })}
              placeholder="Catatan orderan (tekan Enter untuk baris baru)..."
              className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#1d5bd6] focus:outline-none resize-y min-h-[52px]"
            />
          </div>
        )}


        {billView === 'bill' && hasCommissionFeature && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-indigo-200/80 bg-indigo-50/65 backdrop-blur-sm px-2.5 py-1.5 text-xs">
            <span className="inline-flex items-center gap-1.5 font-bold text-indigo-800 shrink-0">
              <UserCheck className="w-3.5 h-3.5 text-indigo-600" />
              <span>Petugas Komisi</span>
            </span>
            <select
              value={draft.defaultCommissionEmployeeId || ''}
              onChange={(e) => setDraftDefaultCommissionEmployee(e.target.value || null)}
              className="min-w-0 max-w-[175px] rounded-lg border border-indigo-200/80 bg-white/80 focus:bg-white px-2 py-1 text-[11px] font-semibold text-slate-800 focus:border-[#1d5bd6] focus:outline-none"
            >
              <option value="">Pilih per item</option>
              {activeEmployees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.name}
                  {emp.roleTitle ? ` (${emp.roleTitle})` : ''}
                </option>
              ))}
            </select>
          </div>
        )}

      </div>

      {/* Middle Body: MORE Boxed Menu, TUKAR POIN Sub-Screen, or Cart Items */}
      <div className="flex-1 overflow-y-auto pos-scroll divide-y divide-blue-100/70">
        {billView === 'more' ? (
          <div className="p-3.5 bg-transparent min-h-full">
            <div className="grid grid-cols-2 gap-2.5">
              {/* 1. Diskon Bill */}
              <button
                type="button"
                onClick={() => {
                  setBillView('bill');
                  setShowBillSummary(true);
                }}
                className="rounded-xl border border-white/85 ring-1 ring-blue-200/50 bg-white/65 hover:bg-white/90 hover:border-[#1d5bd6] backdrop-blur-md shadow-2xs px-2.5 py-3 min-h-[60px] flex flex-col items-center justify-center text-center transition"
              >
                <span className="text-xs font-extrabold text-[#1d5bd6]">Diskon Bill</span>
                {draftTotals.billDiscountAmount > 0 && (
                  <span className="text-[10px] font-bold text-emerald-700 mt-0.5 font-mono-num">
                    -{formatRupiah(draftTotals.billDiscountAmount)}
                  </span>
                )}
              </button>

              {/* 2. Pelanggan & DP */}
              <button
                type="button"
                onClick={() => {
                  setBillView('bill');
                  setShowCustomerInput(true);
                }}
                className="rounded-xl border border-white/85 ring-1 ring-blue-200/50 bg-white/65 hover:bg-white/90 hover:border-[#1d5bd6] backdrop-blur-md shadow-2xs px-2.5 py-3 min-h-[60px] flex flex-col items-center justify-center text-center transition"
              >
                <span className="text-xs font-extrabold text-[#1d5bd6]">Pelanggan &amp; DP</span>
                {linkedCustomer && (
                  <span className="text-[10px] font-semibold text-slate-600 mt-0.5 truncate max-w-full">
                    {linkedCustomer.name}
                  </span>
                )}
              </button>

              {/* 3. Catatan Order */}
              <button
                type="button"
                onClick={() => {
                  setBillView('bill');
                  setShowOrderNoteInput(true);
                }}
                className="rounded-xl border border-white/85 ring-1 ring-blue-200/50 bg-white/65 hover:bg-white/90 hover:border-[#1d5bd6] backdrop-blur-md shadow-2xs px-2.5 py-3 min-h-[60px] flex flex-col items-center justify-center text-center transition"
              >
                <span className="text-xs font-extrabold text-[#1d5bd6]">Catatan Order</span>
                {draft.notes.trim() && (
                  <span className="text-[10px] font-semibold text-slate-600 mt-0.5 truncate max-w-full">
                    Terisi
                  </span>
                )}
              </button>

              {/* 4. Tukar Poin (Disabled gray until customer selected) */}
              <button
                type="button"
                disabled={!linkedCustomer}
                onClick={() => {
                  if (!linkedCustomer) return;
                  setBillView('points');
                }}
                className={`rounded-xl border backdrop-blur-md px-2.5 py-3 min-h-[60px] flex flex-col items-center justify-center text-center transition ${
                  !linkedCustomer
                    ? 'border-white/70 bg-white/40 text-slate-500 cursor-not-allowed'
                    : totalUsedPoints > 0
                    ? 'border-emerald-300 bg-emerald-50/85 hover:border-emerald-500 text-emerald-800 shadow-2xs'
                    : 'border-white/85 ring-1 ring-blue-200/50 bg-white/65 hover:bg-white/90 hover:border-[#1d5bd6] text-[#1d5bd6] shadow-2xs'
                }`}
              >
                <span className="text-xs font-extrabold">Tukar Poin</span>
                {!linkedCustomer ? (
                  <span className="text-[10px] font-bold text-red-600 mt-0.5 leading-tight">
                    *Pilih pelanggan terlebih dahulu
                  </span>
                ) : (
                  <span className="text-[10px] font-bold mt-0.5 font-mono-num">
                    {totalUsedPoints > 0
                      ? `${totalUsedPoints} Poin dipakai`
                      : `${linkedCustomer.points} Poin`}
                  </span>
                )}
              </button>

              {/* 5. Daftar Order */}
              <button
                type="button"
                onClick={() => setActiveNav('order')}
                className="rounded-xl border border-white/85 ring-1 ring-blue-200/50 bg-white/65 hover:bg-white/90 hover:border-[#1d5bd6] backdrop-blur-md shadow-2xs px-2.5 py-3 min-h-[60px] flex flex-col items-center justify-center text-center transition"
              >
                <span className="text-xs font-extrabold text-[#1d5bd6]">
                  Daftar Order{openOrdersCount > 0 ? ` (${openOrdersCount})` : ''}
                </span>
              </button>

              {/* 6. Kosongkan Bill */}
              <button
                type="button"
                disabled={draft.items.length === 0}
                onClick={() => {
                  setExpandedLineId(null);
                  clearDraft();
                  setBillView('bill');
                }}
                className={`rounded-xl border backdrop-blur-md px-2.5 py-3 min-h-[60px] flex flex-col items-center justify-center text-center transition ${
                  draft.items.length === 0
                    ? 'border-white/70 bg-white/40 text-slate-400 cursor-not-allowed'
                    : 'border-red-200/80 bg-red-50/75 hover:border-red-400 hover:bg-red-50 text-red-600 shadow-2xs'
                }`}
              >
                <span className="text-xs font-extrabold">Kosongkan Bill</span>
              </button>
            </div>
          </div>
        ) : billView === 'points' && linkedCustomer ? (
          <div className="p-3.5 space-y-3 bg-transparent min-h-full">
            {/* Tukar Poin Header */}
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setBillView('more')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200/70 bg-white/75 hover:bg-white hover:border-[#1d5bd6] px-2.5 py-1.5 text-xs font-bold text-slate-700 backdrop-blur-sm"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Kembali</span>
              </button>
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#1d5bd6]">
                Tukar Poin
              </h3>
              <button
                type="button"
                onClick={() => setBillView('bill')}
                className="rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] px-2.5 py-1.5 text-[11px] font-bold text-white"
              >
                Ke Bill
              </button>
            </div>

            {/* Customer Points Balance Card (Top) */}
            <div className="rounded-xl bg-gradient-to-br from-[#1d5bd6] to-[#1545a8] text-white p-3.5 shadow-sm space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] text-blue-100 font-semibold">Pelanggan Terpilih</p>
                  <p className="text-sm font-extrabold truncate">{linkedCustomer.name}</p>
                  <p className="text-[11px] text-blue-100 font-mono-num">{linkedCustomer.phone}</p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-[11px] text-blue-100 font-semibold">Poin Saat Ini</p>
                  <p className="text-xl font-extrabold font-mono-num leading-tight">
                    {linkedCustomer.points} <span className="text-xs font-bold">Poin</span>
                  </p>
                </div>
              </div>
              <div className="pt-2 border-t border-white/20 flex items-center justify-between text-[11px] font-semibold">
                <span>Dipakai di bill: {totalUsedPoints} Poin</span>
                <span className="font-mono-num font-bold">
                  Sisa: {remainingCustomerPoints} Poin
                </span>
              </div>
            </div>

            {!loyaltyEnabled ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50/85 backdrop-blur-md p-3 text-xs text-amber-900">
                Sistem poin loyalitas sedang dinonaktifkan di Back Office.
              </div>
            ) : (
              <>
                {/* Preset Point Reward Rules (Diskon %, Diskon Rp, Produk Gratis) */}
                <div className="space-y-2">
                  <p className="text-xs font-bold text-slate-800">
                    Pilihan Penukaran Poin
                  </p>

                  {activePointRewards.length === 0 ? (
                    <div className="rounded-xl border border-white/85 ring-1 ring-blue-200/45 bg-white/65 backdrop-blur-md p-3 text-xs text-slate-500">
                      Belum ada daftar hadiah / diskon tukar poin yang diatur di Back Office &rarr; Pelanggan &amp; Poin.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {activePointRewards.map((rule) => {
                        const rType = rule.rewardType || 'product';
                        const prod =
                          rType === 'product'
                            ? state.products.find((p) => p.id === rule.productId)
                            : undefined;
                        if (rType === 'product' && !prod) return null;

                        const isDiscountVoucher =
                          rType === 'discount_percent' || rType === 'discount_amount';
                        const isSelected = isDiscountVoucher
                          ? draft.selectedPointDiscountRewardId === rule.id
                          : draft.items.some(
                              (it) => it.isPointReward && it.pointRewardId === rule.id
                            );

                        // For discount vouchers, picking a new voucher replaces the currently selected voucher
                        const availablePointsForRule = isDiscountVoucher
                          ? Math.max(
                              0,
                              linkedCustomer.points - rewardPointsUsed - (draft.pointsToRedeem || 0)
                            )
                          : remainingCustomerPoints;

                        const enoughPoints =
                          isSelected || availablePointsForRule >= rule.pointsRequired;

                        const discountVal = Math.max(0, rule.discountValue || 0);
                        const titleText =
                          rType === 'discount_percent'
                            ? rule.label?.trim() || `Diskon ${discountVal}%`
                            : rType === 'discount_amount'
                            ? rule.label?.trim() || `Potongan ${formatRupiah(discountVal)}`
                            : `${rule.qty}x ${prod?.name || ''}`;

                        const subDesc =
                          rType === 'discount_percent'
                            ? `Potongan ${Math.min(100, discountVal)}% total tagihan (${formatRupiah(
                                Math.round((grossBeforePoints * Math.min(100, discountVal)) / 100)
                              )})`
                            : rType === 'discount_amount'
                            ? `Potongan langsung ${formatRupiah(discountVal)}`
                            : `Gratis ${rule.qty}x ${prod?.name || 'Produk'}`;

                        const typeLabel =
                          rType === 'discount_percent'
                            ? 'Diskon %'
                            : rType === 'discount_amount'
                            ? 'Diskon Rp'
                            : 'Produk Gratis';

                        return (
                          <button
                            key={rule.id}
                            type="button"
                            disabled={!enoughPoints}
                            onClick={() => {
                              if (isDiscountVoucher) {
                                togglePointDiscountReward(rule.id);
                              } else {
                                togglePointRewardInCart(rule.id);
                              }
                            }}
                            className={`w-full rounded-xl border p-3 text-left transition flex items-start justify-between gap-2.5 ${
                              isSelected
                                ? 'border-emerald-500 bg-emerald-50/80 shadow-2xs'
                                : !enoughPoints
                                ? 'border-slate-200 bg-slate-100/70 opacity-85 cursor-not-allowed'
                                : 'border-slate-200 bg-white hover:border-[#1d5bd6] hover:bg-blue-50/30 shadow-2xs'
                            }`}
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                    isSelected
                                      ? 'bg-emerald-600 text-white'
                                      : rType === 'product'
                                      ? 'bg-amber-100 text-amber-800'
                                      : 'bg-blue-100 text-[#1d5bd6]'
                                  }`}
                                >
                                  {typeLabel}
                                </span>
                                <span className="text-[11px] font-extrabold font-mono-num text-amber-700">
                                  {rule.pointsRequired} Poin
                                </span>
                              </div>
                              <p className="text-xs font-extrabold text-slate-900 truncate">
                                {titleText}
                              </p>
                              <p className="text-[11px] text-slate-500 leading-snug">{subDesc}</p>
                              {!enoughPoints && (
                                <p className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600 pt-0.5">
                                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                  <span>Poin Anda belum mencukupi</span>
                                </p>
                              )}
                            </div>

                            <div className="shrink-0 pt-0.5">
                              {isSelected ? (
                                <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 text-white px-2.5 py-1 text-[11px] font-bold">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>Dipakai</span>
                                </span>
                              ) : enoughPoints ? (
                                <span className="inline-flex items-center rounded-lg bg-[#1d5bd6] text-white px-2.5 py-1 text-[11px] font-bold">
                                  Tukar
                                </span>
                              ) : (
                                <span className="inline-flex items-center rounded-lg bg-slate-200 text-slate-500 px-2 py-1 text-[10px] font-bold">
                                  Kurang
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Optional Manual Points-to-Rupiah Converter */}
                <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800">
                      Tukar Poin Manual (Rp)
                    </span>
                    <span className="text-[10px] font-semibold text-slate-500 font-mono-num">
                      1 Poin = {formatRupiah(pointRedeemUnit)}
                    </span>
                  </div>
                  {linkedCustomer.points <= 0 ? (
                    <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>Poin Anda belum mencukupi</span>
                    </p>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={0}
                        max={maxRedeemablePoints}
                        value={draft.pointsToRedeem || ''}
                        onChange={(e) => {
                          const v = Math.min(
                            maxRedeemablePoints,
                            Math.max(0, parseInt(e.target.value, 10) || 0)
                          );
                          setDraftMeta({ pointsToRedeem: v });
                        }}
                        placeholder={`Maks ${maxRedeemablePoints} poin`}
                        className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-num font-bold text-slate-900 focus:border-[#1d5bd6] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setDraftMeta({
                            pointsToRedeem:
                              (draft.pointsToRedeem || 0) === maxRedeemablePoints
                                ? 0
                                : maxRedeemablePoints,
                          })
                        }
                        disabled={maxRedeemablePoints <= 0 && (draft.pointsToRedeem || 0) === 0}
                        className="rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] disabled:opacity-40 text-white px-2.5 py-1.5 text-[11px] font-bold shrink-0"
                      >
                        {(draft.pointsToRedeem || 0) === maxRedeemablePoints &&
                        maxRedeemablePoints > 0
                          ? 'Reset'
                          : 'Maks'}
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        ) : draft.items.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-8 px-4">
            <ShoppingBag className="w-10 h-10 text-slate-200 mb-2" />
            <p className="text-sm font-bold text-slate-600">{tr(lang, 'bill_empty')}</p>
            <p className="text-xs text-slate-400 mt-1 max-w-[220px]">
              {tr(lang, 'bill_empty_hint')}
            </p>
          </div>
        ) : (
          <>
            {draft.items.map((item) => {
              const productObj = state.products.find((p) => p.id === item.productId);
              const productVariants = productObj?.variants || [];
              const productModifiers = productObj?.modifiers || [];
              const lineGross = item.unitPrice * item.qty;
              const lineDisc = calcCartLineDiscount(item);
              const lineNet = Math.max(0, lineGross - lineDisc);
              const itemComm = calcCartItemCommission(item);
              const isCommissionEligible = Boolean(
                productObj?.commissionEnabled || item.commissionEmployeeId || item.commissionValue
              );
              const isExpanded = expandedLineId === item.lineId;
              const swipeOffset =
                swipeVisual?.lineId === item.lineId ? swipeVisual.offset : 0;

              const printSummary = formatPrintSpecSummary(item);
              const subParts: string[] = [];
              if (printSummary) {
                subParts.push(printSummary);
              } else if (item.variantName) {
                subParts.push(item.variantName);
              }
              if (item.unitName) {
                subParts.push(item.unitName);
              }
              if (item.modifiers && item.modifiers.length > 0) {
                subParts.push(
                  item.modifiers.map((m) => `+${formatModifierLabel(m)}`).join(', ')
                );
              }

              return (
                <div key={item.lineId} className="relative overflow-hidden bg-transparent">
                  {/* Swipe Right-to-Left Reveal Background */}
                  {swipeOffset < -2 && (
                    <div
                      className="absolute inset-y-0 right-0 flex items-center justify-end pr-4 text-xs font-extrabold text-white select-none bg-red-500"
                      style={{ width: `${Math.max(76, Math.abs(swipeOffset) + 12)}px` }}
                    >
                      Hapus
                    </div>
                  )}

                  {/* Clickable & Swipeable Compact Row */}
                  <div
                    role="button"
                    tabIndex={0}
                    onPointerDown={(e) => {
                      if (!item.isPromoGift) {
                        handleRowPointerDown(item.lineId, e);
                      }
                    }}
                    onClick={() => toggleExpandItem(item)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        toggleExpandItem(item);
                      }
                    }}
                    style={{
                      transform: swipeOffset ? `translateX(${swipeOffset}px)` : undefined,
                      transition: swipeOffset ? 'none' : 'transform 160ms ease-out',
                    }}
                    className={`relative z-10 flex items-center justify-between gap-2.5 px-3.5 py-2.5 cursor-pointer select-none touch-pan-y transition-colors ${
                      item.isPromoGift
                        ? 'bg-emerald-50/85 border-l-4 border-l-emerald-500 hover:bg-emerald-50'
                        : isExpanded
                        ? 'bg-blue-50/80'
                        : 'bg-white/65 hover:bg-white/90'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span
                        className={`w-6 h-6 rounded-full text-white text-[11px] font-extrabold font-mono-num flex items-center justify-center shrink-0 shadow-2xs ${
                          item.isPromoGift ? 'bg-emerald-600' : 'bg-[#1d5bd6]'
                        }`}
                      >
                        {item.qty}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="text-[13px] font-semibold text-slate-900 truncate">
                            {item.name}
                          </p>
                          {item.isPromoGift && (
                            <span className="rounded bg-emerald-100 text-emerald-800 px-1.5 py-0.5 text-[10px] font-bold shrink-0">
                              Gratis Promo
                            </span>
                          )}
                          {item.isPointReward && (
                            <span className="rounded bg-amber-100 text-amber-800 px-1.5 py-0.5 text-[10px] font-bold shrink-0">
                              -{item.pointsCost || 0} Poin
                            </span>
                          )}
                          {item.isNegotiated && !item.isPromoGift && !item.isPointReward && (
                            <span className="rounded bg-amber-100 text-amber-800 px-1.5 py-0.5 text-[10px] font-bold shrink-0">
                              Nego
                            </span>
                          )}
                          {!item.isNegotiated && item.appliedWholesaleMinQty && !item.isPromoGift && !item.isPointReward && (
                            <span className="rounded bg-indigo-100 text-indigo-700 px-1.5 py-0.5 text-[10px] font-bold shrink-0">
                              Grosir ≥{item.appliedWholesaleMinQty}
                            </span>
                          )}
                        </div>

                        {(subParts.length > 0 || lineDisc > 0) && (
                          <div className="flex items-center gap-1.5 text-[11px] leading-tight mt-0.5 truncate">
                            {subParts.length > 0 && (
                              <span className="text-slate-500 truncate">
                                {subParts.join(' · ')}
                              </span>
                            )}
                            {lineDisc > 0 && (
                              <span className="font-semibold text-emerald-700 font-mono-num shrink-0">
                                {item.discountType === 'percent'
                                  ? `Disc ${item.discountValue}%`
                                  : `-${formatRupiah(lineDisc)}`}
                              </span>
                            )}
                          </div>
                        )}

                        {item.note && (
                          <p className="text-[11px] text-slate-500 whitespace-pre-line leading-snug mt-0.5">
                            {item.note}
                          </p>
                        )}

                        {isCommissionEligible && activeEmployees.length > 0 && (
                          <p
                            className={`text-[10px] leading-tight mt-0.5 truncate ${
                              item.commissionEmployeeName
                                ? 'font-semibold text-indigo-700'
                                : 'font-medium text-amber-600'
                            }`}
                          >
                            {item.commissionEmployeeName
                              ? `Petugas: ${item.commissionEmployeeName} · Komisi ${formatRupiah(itemComm)}`
                              : 'Petugas komisi belum dipilih (ketuk)'}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      {lineDisc > 0 && !item.isPromoGift && !item.isPointReward && (
                        <p className="text-[10px] font-mono-num text-slate-400 line-through leading-none mb-0.5">
                          {formatRupiah(lineGross)}
                        </p>
                      )}
                      <p
                        className={`text-[13px] font-bold font-mono-num ${
                          item.isPromoGift || item.isPointReward
                            ? 'text-emerald-700'
                            : 'text-slate-900'
                        }`}
                      >
                        {item.isPromoGift || item.isPointReward
                          ? 'Gratis'
                          : formatRupiah(lineNet)}
                      </p>
                    </div>
                  </div>

                  {/* Expanded Inline Controls (- 1 +, Variant, Item Discount, Note) */}
                  {isExpanded && item.isPromoGift ? (
                    <div className="bg-emerald-50/70 border-t border-emerald-100 px-3.5 py-2.5 text-[11px] text-emerald-900 flex items-center gap-2">
                      <Gift className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                      <span>
                        Item gratis otomatis dari promo aktif. Jumlah menyesuaikan produk syarat di
                        keranjang.
                      </span>
                    </div>
                  ) : isExpanded && (
                    <div className="bg-white/80 border-t border-blue-100/80 px-3.5 py-2.5 space-y-2.5">
                      {/* - 1 + Stepper & Delete (Editable Qty Input) */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-bold text-slate-600 mr-1">Jumlah</span>
                          <button
                            type="button"
                            onClick={() => {
                              setQtyEditMap((m) => {
                                const copy = { ...m };
                                delete copy[item.lineId];
                                return copy;
                              });
                              updateCartQty(item.lineId, -1);
                            }}
                            className="w-8 h-8 rounded-lg border border-blue-200/70 bg-white/80 hover:bg-white flex items-center justify-center text-slate-700"
                            aria-label="Kurangi jumlah"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <input
                            type="number"
                            min={0}
                            inputMode="numeric"
                            value={qtyEditMap[item.lineId] ?? String(item.qty)}
                            onChange={(e) => {
                              const val = e.target.value;
                              setQtyEditMap((m) => ({ ...m, [item.lineId]: val }));
                            }}
                            onFocus={(e) => {
                              setQtyEditMap((m) => ({ ...m, [item.lineId]: String(item.qty) }));
                              e.target.select();
                            }}
                            onBlur={() => {
                              const raw = qtyEditMap[item.lineId];
                              setQtyEditMap((m) => {
                                const copy = { ...m };
                                delete copy[item.lineId];
                                return copy;
                              });
                              if (raw !== undefined) {
                                const parsed = parseInt(raw, 10);
                                if (!Number.isNaN(parsed) && parsed !== item.qty) {
                                  setCartItemQty(item.lineId, parsed);
                                }
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                (e.currentTarget as HTMLInputElement).blur();
                              }
                            }}
                            aria-label="Ketik jumlah item"
                            className="w-12 h-8 text-center text-xs font-extrabold font-mono-num text-slate-900 rounded-lg border border-blue-200/75 bg-white/80 focus:bg-white focus:border-[#1d5bd6] focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              setQtyEditMap((m) => {
                                const copy = { ...m };
                                delete copy[item.lineId];
                                return copy;
                              });
                              updateCartQty(item.lineId, 1);
                            }}
                            className="w-8 h-8 rounded-lg border border-[#1d5bd6]/30 bg-blue-50/90 hover:bg-blue-100 flex items-center justify-center text-[#1d5bd6]"
                            aria-label="Tambah jumlah"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            removeCartItem(item.lineId);
                            setExpandedLineId(null);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white/80 hover:bg-red-50 px-2.5 py-1.5 text-[11px] font-bold text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Hapus</span>
                        </button>
                      </div>

                      {/* Variant Selector (if product has variants) */}
                      {productVariants.length > 0 && productObj && (
                        <div className="space-y-1">
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600">
                            <RefreshCw className="w-3 h-3 text-[#1d5bd6]" />
                            <span>Varian</span>
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {productVariants.map((v) => {
                              const isSelected = item.variantName === v.name;
                              const modsSum = (item.modifiers || []).reduce(
                                (s, m) => s + (m.price || 0) * (m.qty || 1),
                                0
                              );
                              const previewPrice =
                                getVariantSellPrice(
                                  productObj,
                                  v,
                                  draft.orderType,
                                  state.settings.priceCategories
                                ) + modsSum;
                              return (
                                <button
                                  key={v.id}
                                  type="button"
                                  onClick={() =>
                                    updateCartItemVariant(item.lineId, v.name, v.priceDelta)
                                  }
                                  className={`px-2 py-1 rounded-lg border text-[11px] font-semibold transition ${
                                    isSelected
                                      ? 'border-[#1d5bd6] bg-[#1d5bd6] text-white'
                                      : 'border-blue-200/70 bg-white/75 hover:bg-white text-slate-700 hover:border-[#1d5bd6]'
                                  }`}
                                >
                                  {v.name} ·{' '}
                                  <span className="font-mono-num">{formatRupiah(previewPrice)}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Inline Modifier Selector (if product has modifiers) */}
                      {productModifiers.length > 0 && productObj && (() => {
                        const isModRequired = Boolean(productObj.modifierRequired);
                        const modMax =
                          productObj.modifierMax && productObj.modifierMax > 0
                            ? productObj.modifierMax
                            : 0;
                        const modRuleHint = [
                          isModRequired ? 'Wajib' : 'Opsional',
                          modMax === 1
                            ? 'Maks 1'
                            : modMax > 1
                            ? `Maks ${modMax}`
                            : 'Boleh > 1',
                        ].join(' · ');

                        return (
                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600">
                                <Plus className="w-3 h-3 text-[#1d5bd6]" />
                                <span>Modifier / Tambahan</span>
                              </span>
                              <span
                                className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                  isModRequired
                                    ? 'bg-amber-50 text-amber-700'
                                    : 'bg-slate-200/70 text-slate-600'
                                }`}
                              >
                                {modRuleHint}
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {productModifiers.map((mod) => {
                                const currentMods = item.modifiers || [];
                                const existingMod = currentMods.find((m) => m.id === mod.id);
                                const modQty = existingMod ? existingMod.qty || 1 : 0;
                                const isSelected = modQty > 0;
                                const totalModQty = currentMods.reduce(
                                  (s, m) => s + (m.qty || 1),
                                  0
                                );

                                if (modMax === 1) {
                                  return (
                                    <button
                                      key={mod.id}
                                      type="button"
                                      onClick={() => {
                                        if (isSelected) {
                                          if (isModRequired && totalModQty <= 1) {
                                            notify(
                                              'Minimal 1 modifier wajib dipilih untuk menu ini.',
                                              'error'
                                            );
                                            return;
                                          }
                                          updateCartItemModifiers(
                                            item.lineId,
                                            currentMods.filter((m) => m.id !== mod.id)
                                          );
                                          return;
                                        }
                                        updateCartItemModifiers(item.lineId, [
                                          { id: mod.id, name: mod.name, price: mod.price },
                                        ]);
                                      }}
                                      className={`px-2 py-1 rounded-lg border text-[11px] font-semibold transition ${
                                        isSelected
                                          ? 'border-[#1d5bd6] bg-[#1d5bd6] text-white'
                                          : 'border-blue-200/70 bg-white/75 hover:bg-white text-slate-700 hover:border-[#1d5bd6]'
                                      }`}
                                    >
                                      {mod.name}{' '}
                                      <span className="font-mono-num">
                                        {mod.price > 0 ? `+${formatRupiah(mod.price)}` : 'Gratis'}
                                      </span>
                                    </button>
                                  );
                                }

                                return (
                                  <div
                                    key={mod.id}
                                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
                                      isSelected
                                        ? 'border-[#1d5bd6] bg-blue-50/85 text-[#1d5bd6]'
                                        : 'border-blue-200/70 bg-white/75 text-slate-700'
                                    }`}
                                  >
                                    <span>
                                      {mod.name}{' '}
                                      <span className="font-mono-num text-[10px] opacity-80">
                                        {mod.price > 0 ? `+${formatRupiah(mod.price)}` : 'Gratis'}
                                      </span>
                                    </span>
                                    <div className="inline-flex items-center gap-0.5 ml-1 bg-white/85 rounded-md border border-blue-200/70 px-0.5">
                                      <button
                                        type="button"
                                        disabled={modQty <= 0}
                                        onClick={() => {
                                          if (modQty <= 0) return;
                                          if (isModRequired && totalModQty <= 1) {
                                            notify(
                                              'Minimal 1 modifier wajib dipilih untuk menu ini.',
                                              'error'
                                            );
                                            return;
                                          }
                                          if (modQty <= 1) {
                                            updateCartItemModifiers(
                                              item.lineId,
                                              currentMods.filter((m) => m.id !== mod.id)
                                            );
                                          } else {
                                            updateCartItemModifiers(
                                              item.lineId,
                                              currentMods.map((m) =>
                                                m.id === mod.id ? { ...m, qty: modQty - 1 } : m
                                              )
                                            );
                                          }
                                        }}
                                        className="w-5 h-5 flex items-center justify-center text-slate-700 disabled:opacity-35"
                                        aria-label={`Kurangi ${mod.name}`}
                                      >
                                        -
                                      </button>
                                      <span className="w-4 text-center font-mono-num font-bold text-slate-900">
                                        {modQty}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (modMax > 1 && totalModQty >= modMax) {
                                            notify(
                                              `Maksimal total ${modMax} modifier untuk menu ini.`,
                                              'error'
                                            );
                                            return;
                                          }
                                          if (existingMod) {
                                            updateCartItemModifiers(
                                              item.lineId,
                                              currentMods.map((m) =>
                                                m.id === mod.id ? { ...m, qty: modQty + 1 } : m
                                              )
                                            );
                                          } else {
                                            updateCartItemModifiers(item.lineId, [
                                              ...currentMods,
                                              { id: mod.id, name: mod.name, price: mod.price },
                                            ]);
                                          }
                                        }}
                                        className="w-5 h-5 flex items-center justify-center text-[#1d5bd6] font-bold"
                                        aria-label={`Tambah ${mod.name}`}
                                      >
                                        +
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })()}

                      {isCommissionEligible && activeEmployees.length > 0 && (
                        <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/75 p-2 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-800">
                              <UserCheck className="w-3 h-3 text-indigo-600" />
                              <span>Petugas Pelaksana (Komisi)</span>
                            </span>
                            <span className="text-[10px] font-bold font-mono-num text-indigo-700">
                              {item.commissionEmployeeId
                                ? formatRupiah(itemComm)
                                : (productObj?.commissionType || item.commissionType) === 'percent'
                                ? `${productObj?.commissionValue ?? item.commissionValue ?? 0}%`
                                : `${formatRupiah(productObj?.commissionValue ?? item.commissionValue ?? 0)}/qty`}
                            </span>
                          </div>
                          <select
                            value={item.commissionEmployeeId || ''}
                            onChange={(e) =>
                              setCartItemCommissionEmployee(item.lineId, e.target.value || null)
                            }
                            className="w-full rounded-lg border border-indigo-200/80 bg-white/80 focus:bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-[#1d5bd6] focus:outline-none"
                          >
                            <option value="">Tanpa Petugas / Tanpa Komisi</option>
                            {activeEmployees.map((emp) => (
                              <option key={emp.id} value={emp.id}>
                                {emp.name}
                                {emp.roleTitle ? ` · ${emp.roleTitle}` : ''}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {/* Item Note (Multiline with Enter) */}
                      <div className="flex items-start gap-1.5">
                        <StickyNote className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-2" />
                        <textarea
                          rows={2}
                          value={noteBuffer}
                          onChange={(e) => setNoteBuffer(e.target.value)}
                          placeholder="Catatan item (bisa tekan Enter)..."
                          className="flex-1 min-w-0 rounded-lg border border-blue-200/75 bg-white/80 focus:bg-white px-2.5 py-1.5 text-xs focus:border-[#1d5bd6] focus:outline-none resize-y min-h-[50px]"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            updateCartItemNote(item.lineId, noteBuffer.trim());
                            notify('Catatan disimpan.', 'info');
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-blue-200/75 bg-white/80 hover:bg-white text-slate-700 text-xs font-bold shrink-0"
                        >
                          Simpan
                        </button>
                      </div>

                      {/* Multi-Unit Switcher */}
                      {productObj?.multiUnits && productObj.multiUnits.length > 0 && (
                        <div className="space-y-1">
                          <span className="text-[11px] font-bold text-slate-600">Satuan Jual</span>
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => updateCartItemUnit(item.lineId, null)}
                              className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition ${
                                !item.unitId
                                  ? 'bg-[#1d5bd6] text-white border-[#1d5bd6]'
                                  : 'bg-white text-slate-700 border-blue-200/70 hover:border-[#1d5bd6]'
                              }`}
                            >
                              {productObj.unit || 'Utama'}
                            </button>
                            {productObj.multiUnits.map((u) => (
                              <button
                                key={u.id}
                                type="button"
                                onClick={() => updateCartItemUnit(item.lineId, u.id)}
                                className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition ${
                                  item.unitId === u.id
                                    ? 'bg-[#1d5bd6] text-white border-[#1d5bd6]'
                                    : 'bg-white text-slate-700 border-blue-200/70 hover:border-[#1d5bd6]'
                                }`}
                              >
                                {u.name} ({formatRupiah(u.price)})
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Harga Nego */}
                      {(item.allowNego || productObj?.allowNego) && !item.isPointReward && !item.isPromoGift && (
                        <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 p-2 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-amber-800">
                              Harga Nego / {item.unitName || productObj?.unit || 'pcs'}
                            </span>
                            {(item.minNegoPrice || productObj?.minNegoPrice) ? (
                              <span className="text-[10px] font-mono-num text-amber-700">
                                Min:{' '}
                                {formatRupiah(
                                  item.minNegoPrice ??
                                    (productObj?.minNegoPrice
                                      ? item.unitFactorToBase
                                        ? Math.round(productObj.minNegoPrice * item.unitFactorToBase)
                                        : productObj.minNegoPrice
                                      : 0)
                                )}
                              </span>
                            ) : null}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min={0}
                              value={negoInput}
                              onChange={(e) => setNegoInput(e.target.value)}
                              placeholder={String(item.unitPrice)}
                              className="flex-1 min-w-0 rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-xs font-mono-num focus:border-amber-500 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const parsed = Number(negoInput);
                                if (!Number.isFinite(parsed) || parsed < 0) return;
                                updateCartItemNegotiatedPrice(item.lineId, parsed);
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0"
                            >
                              Terapkan
                            </button>
                            {item.isNegotiated && (
                              <button
                                type="button"
                                onClick={() => {
                                  updateCartItemNegotiatedPrice(item.lineId, null);
                                  setNegoInput(String(item.originalUnitPrice ?? item.unitPrice));
                                }}
                                className="px-2 py-1.5 rounded-lg border border-amber-300 bg-white text-amber-800 text-[11px] font-bold shrink-0"
                              >
                                Normal
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Product Discount Toggle Button + Collapsible Editor */}
                      {canGiveDiscount && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => setShowItemDiscount((v) => !v)}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition ${
                                lineDisc > 0
                                  ? 'border-emerald-200 bg-emerald-50/90 text-emerald-700 hover:bg-emerald-100'
                                  : showItemDiscount
                                  ? 'border-[#1d5bd6] bg-blue-50/85 text-[#1d5bd6]'
                                  : 'border-blue-200/70 bg-white/75 hover:bg-white text-slate-700 hover:border-[#1d5bd6] hover:text-[#1d5bd6]'
                              }`}
                            >
                              <Tag className="w-3 h-3 shrink-0" />
                              <span>
                                {lineDisc > 0
                                  ? `Diskon: ${
                                      item.discountType === 'percent'
                                        ? `${item.discountValue}%`
                                        : formatRupiah(lineDisc)
                                    } · ${showItemDiscount ? 'Tutup' : 'Ubah'}`
                                  : showItemDiscount
                                  ? 'Tutup Menu Diskon'
                                  : '+ Diskon Produk'}
                              </span>
                            </button>

                            {lineDisc > 0 && !showItemDiscount && (
                              <button
                                type="button"
                                onClick={() => {
                                  updateCartItemDiscount(item.lineId, 'amount', 0);
                                  setItemDiscVal('');
                                }}
                                className="px-2 py-1 rounded-lg border border-red-200 bg-white/80 text-red-600 text-[11px] font-bold hover:bg-red-50"
                              >
                                Hapus Diskon
                              </button>
                            )}
                          </div>

                          {showItemDiscount && (
                            <div className="flex items-center gap-1.5 pt-0.5">
                              <div className="flex rounded-lg border border-blue-200/70 bg-white/75 p-0.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setItemDiscType('percent')}
                                  className={`px-2 py-1 rounded-md text-[11px] font-bold ${
                                    itemDiscType === 'percent'
                                      ? 'bg-[#1d5bd6] text-white'
                                      : 'text-slate-500'
                                  }`}
                                >
                                  %
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setItemDiscType('amount')}
                                  className={`px-2 py-1 rounded-md text-[11px] font-bold ${
                                    itemDiscType === 'amount'
                                      ? 'bg-[#1d5bd6] text-white'
                                      : 'text-slate-500'
                                  }`}
                                >
                                  {currency.symbol}
                                </button>
                              </div>
                              <input
                                type="number"
                                min="0"
                                max={itemDiscType === 'percent' ? 100 : undefined}
                                step="any"
                                value={itemDiscVal}
                                onChange={(e) => setItemDiscVal(e.target.value)}
                                placeholder={
                                  itemDiscType === 'percent' ? 'Diskon %' : 'Nominal diskon'
                                }
                                autoFocus
                                className="flex-1 min-w-0 rounded-lg border border-blue-200/75 bg-white/80 focus:bg-white px-2.5 py-1.5 text-xs font-mono-num focus:border-[#1d5bd6] focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  updateCartItemDiscount(
                                    item.lineId,
                                    itemDiscType,
                                    Math.max(0, Number(itemDiscVal) || 0)
                                  );
                                  setShowItemDiscount(false);
                                  notify('Diskon produk diterapkan.', 'success');
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] text-white text-xs font-bold shrink-0"
                              >
                                OK
                              </button>
                              {lineDisc > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    updateCartItemDiscount(item.lineId, 'amount', 0);
                                    setItemDiscVal('');
                                    setShowItemDiscount(false);
                                  }}
                                  className="px-2 py-1.5 rounded-lg border border-red-200 bg-white/80 text-red-600 text-[11px] font-bold shrink-0"
                                >
                                  Reset
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </>
        )}
      </div>

      {/* Collapsible Total Summary + Bill Discount + Primary Action Buttons */}
      <div className="border-t border-blue-200/60 bg-white/60 backdrop-blur-xl shrink-0">
        {/* Expanded Summary & Bill Discount Drawer (opened by clicking the Total bar) */}
        {showBillSummary && (
          <div className="px-3.5 pt-2.5 pb-2 border-b border-blue-100/80 bg-white/45 backdrop-blur-md space-y-2">
            <div className="space-y-1 text-xs">
              <div className="flex justify-between text-slate-500">
                <span>{tr(lang, 'subtotal')}</span>
                <span className="font-mono-num font-semibold text-slate-800">
                  {formatRupiah(draftTotals.subtotal)}
                </span>
              </div>

              {draftTotals.itemDiscountTotal > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Diskon Item</span>
                  <span className="font-mono-num font-semibold">
                    -{formatRupiah(draftTotals.itemDiscountTotal)}
                  </span>
                </div>
              )}

              {draftTotals.appliedPromos.length > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span className="truncate pr-2 font-semibold">
                    Promo ({draftTotals.appliedPromos.map((p) => p.promoName).join(', ')})
                  </span>
                  <span className="font-mono-num font-semibold shrink-0">
                    {draftTotals.promoDiscountAmount > 0
                      ? `-${formatRupiah(draftTotals.promoDiscountAmount)}`
                      : 'Gratis Item'}
                  </span>
                </div>
              )}

              {draftTotals.couponDiscountAmount > 0 && draftTotals.couponCode && (
                <div className="flex justify-between text-blue-700">
                  <span className="truncate pr-2 font-semibold">
                    Kupon ({draftTotals.couponCode})
                  </span>
                  <span className="font-mono-num font-semibold shrink-0">
                    -{formatRupiah(draftTotals.couponDiscountAmount)}
                  </span>
                </div>
              )}

              {(draftTotals.pointsDiscountAmount > 0 || draftTotals.rewardPointsUsed > 0) && (
                <div className="flex justify-between text-amber-700">
                  <span>
                    Tukar Poin ({draftTotals.pointsRedeemed} poin)
                  </span>
                  <span className="font-mono-num font-semibold">
                    {draftTotals.pointsDiscountAmount > 0
                      ? `-${formatRupiah(draftTotals.pointsDiscountAmount)}`
                      : 'Produk Gratis'}
                  </span>
                </div>
              )}

              {draftTotals.billDiscountAmount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>
                    Diskon Bill{' '}
                    {draft.billDiscountType === 'percent' && draft.billDiscountValue > 0
                      ? `(${draft.billDiscountValue}%)`
                      : ''}
                  </span>
                  <span className="font-mono-num font-semibold">
                    -{formatRupiah(draftTotals.billDiscountAmount)}
                  </span>
                </div>
              )}

              <div className="flex justify-between text-slate-500">
                <span>{tr(lang, 'tax_service')}</span>
                <span className="font-mono-num font-semibold text-slate-800">
                  {formatRupiah(draftTotals.taxAmount + draftTotals.serviceAmount)}
                </span>
              </div>
            </div>

            {/* Kode Kupon / Voucher */}
            <div className="rounded-xl bg-white/70 backdrop-blur-md border border-blue-200/65 p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700">
                  <Ticket className="w-3 h-3 text-[#1d5bd6]" />
                  <span>Kode Kupon</span>
                </span>
                {draft.couponCode && (
                  <button
                    type="button"
                    onClick={() => {
                      removeCouponFromDraft();
                      setCouponInput('');
                      setCouponFeedback(null);
                    }}
                    className="text-[10px] font-bold text-red-600 hover:underline"
                  >
                    Hapus Kupon
                  </button>
                )}
              </div>
              {draft.couponCode && draftTotals.couponDiscountAmount > 0 ? (
                <div className="flex items-center justify-between rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 text-[11px]">
                  <span className="font-mono-num font-extrabold text-emerald-800">
                    {draft.couponCode} aktif
                  </span>
                  <span className="font-mono-num font-bold text-emerald-700">
                    -{formatRupiah(draftTotals.couponDiscountAmount)}
                  </span>
                </div>
              ) : (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={couponInput}
                    onChange={(e) => {
                      setCouponInput(e.target.value.toUpperCase().replace(/\s+/g, ''));
                      setCouponFeedback(null);
                    }}
                    placeholder="Ketik kode (mis. HEMAT10)"
                    className="flex-1 min-w-0 rounded-lg border border-blue-200/75 bg-white/85 focus:bg-white px-2.5 py-1.5 text-xs font-mono-num uppercase focus:border-[#1d5bd6] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const res = applyCouponToDraft(couponInput);
                      setCouponFeedback({ ok: res.ok, msg: res.message });
                      if (res.ok) setCouponInput('');
                    }}
                    className="rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] px-3 py-1.5 text-[11px] font-bold text-white shrink-0"
                  >
                    Pasang
                  </button>
                </div>
              )}
              {(draftTotals.couponError || (couponFeedback && !couponFeedback.ok)) && (
                <p className="text-[10px] font-semibold text-red-600">
                  {draftTotals.couponError || couponFeedback?.msg}
                </p>
              )}
            </div>

            {canGiveDiscount ? (
              <div className="rounded-xl bg-white/70 backdrop-blur-md border border-blue-200/65 p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700">
                    <Percent className="w-3 h-3 text-[#1d5bd6]" />
                    <span>Diskon per Bill</span>
                  </span>
                  <div className="flex rounded-lg border border-blue-200/70 bg-white/65 p-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        setDraftMeta({
                          billDiscountType: 'percent',
                          billDiscountValue: Math.min(100, draft.billDiscountValue || 0),
                          discountAmount: 0,
                        })
                      }
                      className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                        draft.billDiscountType === 'percent'
                          ? 'bg-[#1d5bd6] text-white'
                          : 'text-slate-600'
                      }`}
                    >
                      %
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDraftMeta({
                          billDiscountType: 'amount',
                          discountAmount: 0,
                        })
                      }
                      className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                        draft.billDiscountType !== 'percent'
                          ? 'bg-[#1d5bd6] text-white'
                          : 'text-slate-600'
                      }`}
                    >
                      {currency.symbol}
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min="0"
                    max={draft.billDiscountType === 'percent' ? 100 : undefined}
                    step="any"
                    value={draft.billDiscountValue || ''}
                    onChange={(e) => {
                      const rawVal = Math.max(0, Number(e.target.value) || 0);
                      setDraftMeta({
                        billDiscountValue:
                          draft.billDiscountType === 'percent' ? Math.min(100, rawVal) : rawVal,
                        discountAmount: 0,
                      });
                    }}
                    placeholder={
                      draft.billDiscountType === 'percent'
                        ? 'Masukkan 0 - 100 %'
                        : `Nominal (${currency.symbol})`
                    }
                    className="flex-1 min-w-0 rounded-lg border border-blue-200/75 bg-white/80 focus:bg-white px-2.5 py-1.5 text-xs font-mono-num focus:border-[#1d5bd6] focus:outline-none"
                  />
                  {draft.billDiscountValue > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setDraftMeta({
                          billDiscountValue: 0,
                          discountAmount: 0,
                        })
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-red-200 bg-white/80 text-[11px] font-bold text-red-600 shrink-0"
                    >
                      Reset
                    </button>
                  )}
                </div>

                {draft.billDiscountType === 'percent' && (
                  <div className="flex items-center gap-1.5">
                    {[5, 10, 15, 20].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() =>
                          setDraftMeta({
                            billDiscountType: 'percent',
                            billDiscountValue: pct,
                            discountAmount: 0,
                          })
                        }
                        className={`flex-1 py-1 rounded-lg border text-[11px] font-bold font-mono-num transition ${
                          draft.billDiscountValue === pct
                            ? 'border-[#1d5bd6] bg-blue-50/90 text-[#1d5bd6]'
                            : 'border-blue-200/65 bg-white/65 hover:bg-white text-slate-600 hover:border-[#1d5bd6]'
                        }`}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <p className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                <Lock className="w-3 h-3" />
                <span>Izin diskon bill dinonaktifkan oleh Owner</span>
              </p>
            )}

          </div>
        )}

        {/* Clickable Total Bar (Click to open Bill Discount & Rincian) */}
        <button
          type="button"
          onClick={() => setShowBillSummary((v) => !v)}
          className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 hover:bg-white/55 transition text-left"
          title="Ketuk untuk lihat rincian & Diskon per Bill"
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
            {showBillSummary ? (
              <ChevronDown className="w-4 h-4 text-slate-700 shrink-0" />
            ) : (
              <ChevronUp className="w-4 h-4 text-slate-700 shrink-0" />
            )}
            <span className="text-sm font-extrabold text-slate-900 truncate">
              Total ({totalQty} Item)
            </span>
            {draftTotals.promoDiscountAmount > 0 && (
              <span className="rounded-md bg-blue-50 border border-blue-200 px-1.5 py-0.5 text-[10px] font-bold text-[#1d5bd6] font-mono-num shrink-0">
                Promo -{formatRupiah(draftTotals.promoDiscountAmount)}
              </span>
            )}
            {draftTotals.billDiscountAmount > 0 && (
              <span className="rounded-md bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 font-mono-num shrink-0">
                {draft.billDiscountType === 'percent'
                  ? `-${draft.billDiscountValue}%`
                  : `-${formatRupiah(draftTotals.billDiscountAmount)}`}
              </span>
            )}
            {linkedCustomer && loyaltyEnabled && totalUsedPoints > 0 && (
              <span className="rounded-md bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 font-mono-num shrink-0">
                {draftTotals.pointsDiscountAmount > 0
                  ? `Poin -${formatRupiah(draftTotals.pointsDiscountAmount)}`
                  : `Poin (${totalUsedPoints} pts)`}
              </span>
            )}
          </div>
          <span className="text-base font-extrabold font-mono-num text-[#1d5bd6] shrink-0">
            {formatRupiah(draftTotals.total)}
          </span>
        </button>

        {/* Bottom Action Buttons (Matching Reference Layout with EZ POS Frosted Glass) */}
        <div className="px-3.5 pb-3 pt-1 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handlePreBill}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-[#1d5bd6]/35 bg-white/80 hover:bg-white backdrop-blur-md text-[#1d5bd6] py-2.5 px-3 text-xs font-bold shadow-2xs transition min-h-[40px]"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{tr(lang, 'prebill_btn')}</span>
            </button>
            <button
              type="button"
              onClick={handleSaveOrder}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-blue-200/70 bg-blue-100/75 hover:bg-blue-100 backdrop-blur-md text-[#1d5bd6] py-2.5 px-3 text-xs font-extrabold shadow-2xs transition min-h-[40px]"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{tr(lang, 'save_btn')}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handlePayClick}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#1d5bd6] to-[#1546ad] hover:from-[#1749b0] hover:to-[#113a91] active:scale-[0.99] text-white py-3 px-4 text-sm font-extrabold shadow-md shadow-blue-600/20 transition min-h-[44px]"
          >
            <CreditCard className="w-4 h-4" />
            <span>
              {tr(lang, 'pay_btn')} {formatRupiah(draftTotals.total)}
            </span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop & Landscape Tablet Dedicated Right Panel */}
      <aside className="hidden lg:flex w-[328px] xl:w-[360px] border-l border-blue-200/60 shrink-0 h-full flex-col">
        {billBody}
      </aside>

      {/* Mobile Sticky Bottom Bill Bar (< lg) */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/85 backdrop-blur-xl border-t border-blue-200/60 px-3 py-2.5 shadow-lg flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          className="flex items-center gap-2.5 text-left min-w-0 flex-1 min-h-[44px]"
        >
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#1d5bd6] flex items-center justify-center shrink-0">
            <ShoppingBag className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs text-slate-500 flex items-center gap-1">
              <span>{totalQty} item</span>
              <ChevronUp className="w-3.5 h-3.5" />
            </p>
            <p className="text-sm font-extrabold font-mono-num text-slate-900 truncate">
              {formatRupiah(draftTotals.total)}
            </p>
          </div>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="rounded-xl border border-slate-300 px-3 py-2.5 text-xs font-bold text-slate-700 min-h-[44px]"
          >
            Lihat Bill
          </button>
          <button
            type="button"
            onClick={handlePayClick}
            className="rounded-xl bg-[#1d5bd6] text-white px-4 py-2.5 text-xs font-bold min-h-[44px]"
          >
            Bayar
          </button>
        </div>
      </div>

      {/* Mobile Full Slide-Up Bill Sheet */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-40 bg-slate-950/45 backdrop-blur-md flex flex-col justify-end">
          <div className="h-[88vh] rounded-t-2xl overflow-hidden bg-white/85 backdrop-blur-2xl border-t border-white/85 shadow-2xl">
            {billBody}
          </div>
        </div>
      )}

      {/* Fullscreen Table Picker & Manager (Triggered from Meja button in Bill Header) */}
      {showTableModal &&
        tablesEnabled &&
        (() => {
          const allTableAreas = Array.from(
            new Set([
              ...(state.tableAreas || []),
              ...state.tables.map((t) => t.area).filter(Boolean),
            ])
          );
          const areaTabs = ['Semua', ...allTableAreas];
          const activeArea = areaTabs.includes(tableAreaFilter) ? tableAreaFilter : 'Semua';
          const visibleTables = state.tables.filter(
            (t) => activeArea === 'Semua' || t.area === activeArea
          );
          const occupiedTotal = state.tables.filter((t) => t.status !== 'available').length;
          const emptyTotal = state.tables.length - occupiedTotal;

          return (
            <div className="fixed inset-0 z-50 bg-[#e9f1fc] bg-[radial-gradient(ellipse_at_top_left,_rgba(29,91,214,0.16),_transparent_52%),radial-gradient(ellipse_at_bottom_right,_rgba(14,165,233,0.16),_transparent_52%),radial-gradient(ellipse_at_top_right,_rgba(99,102,241,0.11),_transparent_46%)] flex flex-col overflow-hidden">
              {/* Top Fullscreen Bar (Glass) */}
              <div className="px-4 sm:px-6 py-3.5 bg-white/70 backdrop-blur-xl border-b border-blue-200/60 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-blue-50/90 border border-blue-200/60 text-[#1d5bd6] flex items-center justify-center shrink-0 shadow-2xs">
                    <Armchair className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">
                      {movingFromTableId ? 'Pilih Meja Tujuan (Kosong)' : 'Pilih atau Kelola Meja'}
                    </h3>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                      <span>
                        {movingFromTableId
                          ? 'Ketuk langsung kotak meja kosong untuk memindahkan bill.'
                          : 'Ketuk langsung kotak meja kosong untuk memilih, atau meja terisi untuk buka bill.'}
                      </span>
                      <span className="hidden sm:inline text-slate-300">·</span>
                      <span className="font-semibold text-emerald-700 font-mono-num">
                        {emptyTotal} Kosong
                      </span>
                      <span className="font-semibold text-[#1d5bd6] font-mono-num">
                        {occupiedTotal} Terisi
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setShowTableModal(false);
                    setMovingFromTableId(null);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200/70 bg-white/75 backdrop-blur-md hover:bg-white hover:border-[#1d5bd6] px-3 py-2 text-xs font-bold text-slate-700 shadow-2xs transition shrink-0"
                  aria-label="Tutup tampilan meja"
                >
                  <X className="w-4 h-4" />
                  <span className="hidden sm:inline">Tutup</span>
                </button>
              </div>

              {/* Split Body: Left Glass Table Area Selector + Right Glass Table Grid */}
              <div className="flex-1 flex min-h-0 overflow-hidden">
                {/* Left Sidebar: Pilihan Table Area (Glass) */}
                <aside className="w-36 sm:w-44 md:w-52 bg-white/60 backdrop-blur-xl border-r border-blue-200/60 flex flex-col shrink-0">
                  <div className="px-3.5 py-3 border-b border-blue-100/80">
                    <p className="text-sm sm:text-base font-extrabold tracking-tight text-slate-800">
                      Table Area
                    </p>
                  </div>
                  <div className="flex-1 overflow-y-auto pos-scroll p-2 sm:p-2.5 space-y-1.5">
                    {areaTabs.map((area) => {
                      const areaTables =
                        area === 'Semua'
                          ? state.tables
                          : state.tables.filter((t) => t.area === area);
                      const areaOccupied = areaTables.filter(
                        (t) => t.status !== 'available'
                      ).length;
                      const isActiveArea = activeArea === area;

                      return (
                        <button
                          key={area}
                          type="button"
                          onClick={() => setTableAreaFilter(area)}
                          className={`w-full rounded-xl px-3 py-2.5 text-left transition-colors flex flex-col gap-0.5 ${
                            isActiveArea
                              ? 'bg-gradient-to-r from-[#1d5bd6] to-[#1546ad] text-white shadow-md shadow-blue-600/20 border border-[#1d5bd6]'
                              : 'bg-white/85 hover:bg-white border border-blue-200/65 hover:border-[#1d5bd6] text-slate-800 shadow-2xs'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-sm font-extrabold leading-tight truncate">
                              {area}
                            </span>
                            <span
                              className={`text-[11px] font-mono-num font-bold px-1.5 py-0.5 rounded-md shrink-0 ${
                                isActiveArea
                                  ? 'bg-white/20 text-white'
                                  : 'bg-white/90 text-slate-700 border border-blue-100'
                              }`}
                            >
                              {areaTables.length}
                            </span>
                          </div>
                          <span
                            className={`text-[10px] font-semibold font-mono-num ${
                              isActiveArea
                                ? 'text-blue-100'
                                : areaOccupied > 0
                                ? 'text-[#1d5bd6]'
                                : 'text-slate-500'
                            }`}
                          >
                            {areaOccupied > 0
                              ? `${areaOccupied} terisi · ${areaTables.length - areaOccupied} kosong`
                              : `${areaTables.length} kosong`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </aside>

                {/* Right Panel: Glass Table Cards Grid + Bottom Glass Options Bar */}
                <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
                  <div className="flex-1 overflow-y-auto pos-scroll p-3 sm:p-4 lg:p-5">
                    {movingFromTableId && (
                      <div className="mb-3 rounded-xl border border-blue-200 bg-blue-50/80 backdrop-blur-md px-3.5 py-2 flex items-center justify-between gap-3">
                        <p className="text-xs font-semibold text-blue-900">
                          Mode Pindah Meja: ketuk kotak meja kosong untuk memindahkan pesanan.
                        </p>
                        <button
                          type="button"
                          onClick={() => setMovingFromTableId(null)}
                          className="text-xs font-bold text-[#1d5bd6] hover:underline shrink-0"
                        >
                          Batal
                        </button>
                      </div>
                    )}

                    {visibleTables.length === 0 ? (
                      <div className="bg-white/70 backdrop-blur-md rounded-2xl border border-blue-200/60 shadow-[0_8px_24px_-10px_rgba(29,91,214,0.12)] p-10 text-center space-y-2">
                        <Armchair className="w-10 h-10 text-slate-300 mx-auto" />
                        <p className="text-sm font-bold text-slate-800">
                          Belum ada meja di area {activeArea}
                        </p>
                        <p className="text-xs text-slate-500">
                          Tambahkan meja pada area ini di Setting &rarr; Meja &amp; Area.
                        </p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5 sm:gap-3">
                        {visibleTables.map((tbl) => {
                          const isCurrent = draft.tableId === tbl.id;
                          const isOccupied = tbl.status !== 'available';
                          const activeOrd = tbl.activeOrderId
                            ? state.orders.find((o) => o.id === tbl.activeOrderId)
                            : undefined;
                          const timerMetrics =
                            tableTimerEnabled && tbl.timer
                              ? getTableTimerMetrics(tbl.timer, timerNowMs)
                              : null;
                          const canClickCard = movingFromTableId
                            ? !isOccupied
                            : !isOccupied || Boolean(activeOrd);
                          const isBlueCard = isOccupied && !timerMetrics?.isExpired;

                          const handleCardAction = () => {
                            if (movingFromTableId) {
                              if (isOccupied) return;
                              const ok = moveTableOrder(movingFromTableId, tbl.id);
                              if (ok) {
                                setMovingFromTableId(null);
                              }
                              return;
                            }
                            if (isOccupied && activeOrd) {
                              loadOrderToDraft(activeOrd.id);
                              setShowTableModal(false);
                              setMobileOpen(false);
                              return;
                            }
                            if (!isOccupied) {
                              setDraftMeta({ orderType: 'Dine In', tableId: tbl.id });
                              setShowTableModal(false);
                            }
                          };

                          return (
                            <div
                              key={tbl.id}
                              role={canClickCard ? 'button' : undefined}
                              tabIndex={canClickCard ? 0 : undefined}
                              onClick={canClickCard ? handleCardAction : undefined}
                              onKeyDown={
                                canClickCard
                                  ? (e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        handleCardAction();
                                      }
                                    }
                                  : undefined
                              }
                              className={`rounded-2xl border p-2.5 sm:p-3 flex flex-col justify-between gap-2 transition-colors ${
                                tableTimerEnabled ? 'min-h-[132px]' : 'min-h-[108px]'
                              } ${
                                canClickCard
                                  ? 'cursor-pointer active:scale-[0.98]'
                                  : 'opacity-60 cursor-not-allowed'
                              } ${
                                timerMetrics?.isExpired
                                  ? 'border-red-500 bg-red-600/95 text-white ring-2 ring-red-200 shadow-md'
                                  : isOccupied
                                  ? `border-[#1d5bd6] bg-gradient-to-br from-[#1d5bd6]/95 to-[#1546ad]/95 hover:from-[#1749b0] hover:to-[#113a91] text-white shadow-md shadow-blue-600/20 ${
                                      isCurrent ? 'ring-2 ring-blue-300 ring-offset-1' : ''
                                    }`
                                  : isCurrent
                                  ? 'border-[#1d5bd6] bg-blue-50/75 text-slate-900 ring-2 ring-[#1d5bd6]/30 shadow-sm'
                                  : 'border-blue-200/60 bg-white/70 hover:bg-white/95 hover:border-[#1d5bd6] text-slate-900 shadow-[0_8px_22px_-10px_rgba(29,91,214,0.12)] hover:shadow-[0_12px_26px_-10px_rgba(29,91,214,0.22)]'
                              }`}
                            >
                              <div className="min-w-0 space-y-1.5">
                                <div className="flex items-start justify-between gap-1">
                                  <span
                                    className={`text-base sm:text-lg font-extrabold leading-tight truncate ${
                                      isBlueCard || timerMetrics?.isExpired
                                        ? 'text-white'
                                        : 'text-slate-900'
                                    }`}
                                  >
                                    {tbl.name}
                                  </span>
                                  <span
                                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md shrink-0 leading-tight ${
                                      isBlueCard || timerMetrics?.isExpired
                                        ? 'bg-white/20 text-white'
                                        : isCurrent
                                        ? 'bg-[#1d5bd6] text-white'
                                        : 'bg-emerald-50 text-emerald-700'
                                    }`}
                                  >
                                    {movingFromTableId
                                      ? isOccupied
                                        ? 'Terisi'
                                        : 'Pindah'
                                      : isCurrent
                                      ? 'Dipilih'
                                      : isOccupied
                                      ? 'Terisi'
                                      : 'Kosong'}
                                  </span>
                                </div>

                                {timerMetrics && (
                                  <div
                                    className={`rounded-lg px-2 py-1 space-y-0.5 ${
                                      timerMetrics.isExpired
                                        ? 'bg-white/15 text-white'
                                        : isBlueCard
                                        ? 'bg-white/15 text-white'
                                        : timerMetrics.isWarning
                                        ? 'bg-amber-100/80 text-amber-900'
                                        : 'bg-blue-50 text-slate-900'
                                    }`}
                                  >
                                    <div className="flex items-center justify-between gap-1 text-[10px] font-bold">
                                      <span className="inline-flex items-center gap-1 uppercase truncate">
                                        <Clock className="w-2.5 h-2.5 shrink-0" />
                                        <span>{timerMetrics.statusLabel}</span>
                                      </span>
                                      <span className="font-mono-num font-extrabold">
                                        {timerMetrics.displayClock}
                                      </span>
                                    </div>
                                    {timerMetrics.estimatedCharge > 0 && (
                                      <p
                                        className={`text-[10px] font-bold font-mono-num ${
                                          isBlueCard || timerMetrics.isExpired
                                            ? 'text-blue-100'
                                            : 'text-[#1d5bd6]'
                                        }`}
                                      >
                                        Est. {formatRupiah(timerMetrics.estimatedCharge)}
                                      </p>
                                    )}
                                  </div>
                                )}

                                {activeOrd && (
                                  <div className="text-[11px] leading-tight space-y-0.5 min-w-0">
                                    <p
                                      className={`font-semibold truncate ${
                                        isBlueCard || timerMetrics?.isExpired
                                          ? 'text-blue-100'
                                          : 'text-slate-700'
                                      }`}
                                    >
                                      {activeOrd.customerName?.trim() || activeOrd.orderNumber}
                                    </p>
                                    {!hideOrderTotal && (
                                      <p
                                        className={`font-mono-num font-extrabold text-xs ${
                                          isBlueCard || timerMetrics?.isExpired
                                            ? 'text-white'
                                            : 'text-[#1d5bd6]'
                                        }`}
                                      >
                                        {formatRupiah(activeOrd.total)}
                                      </p>
                                    )}
                                  </div>
                                )}
                              </div>

                              {((isOccupied && activeOrd && !movingFromTableId) ||
                                (tableTimerEnabled && !movingFromTableId)) && (
                                <div
                                  className="flex items-center gap-1 pt-0.5"
                                  onClick={(e) => e.stopPropagation()}
                                  onKeyDown={(e) => e.stopPropagation()}
                                >
                                  {isOccupied && activeOrd && !movingFromTableId && (
                                    <button
                                      type="button"
                                      onClick={() => setMovingFromTableId(tbl.id)}
                                      className={`flex-1 min-w-0 inline-flex items-center justify-center gap-1 rounded-lg border py-1 px-1.5 text-[10px] font-bold transition min-h-[28px] ${
                                        isBlueCard || timerMetrics?.isExpired
                                          ? 'border-white/30 bg-white/15 hover:bg-white/25 text-white'
                                          : 'border-blue-200/70 bg-white/75 hover:bg-white text-slate-700'
                                      }`}
                                    >
                                      <ArrowRightLeft className="w-3 h-3 shrink-0" />
                                      <span className="truncate">Pindah</span>
                                    </button>
                                  )}

                                  {tableTimerEnabled && !movingFromTableId && (
                                    <button
                                      type="button"
                                      onClick={() => setTimerModalTable(tbl)}
                                      className={`flex-1 min-w-0 inline-flex items-center justify-center gap-1 rounded-lg border py-1 px-1.5 text-[10px] font-bold transition min-h-[28px] ${
                                        isBlueCard || timerMetrics?.isExpired
                                          ? 'border-white/30 bg-white/15 hover:bg-white/25 text-white'
                                          : timerMetrics
                                          ? 'border-blue-200 bg-blue-50/90 text-[#1d5bd6]'
                                          : 'border-blue-200/70 bg-white/75 hover:border-[#1d5bd6] hover:bg-white text-slate-700 hover:text-[#1d5bd6]'
                                      }`}
                                    >
                                      <Clock className="w-3 h-3 shrink-0" />
                                      <span className="truncate">
                                        {timerMetrics ? '+ Timer' : 'Timer'}
                                      </span>
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Bottom Table Options Bar (Glass) */}
                  <div className="border-t border-blue-200/60 bg-white/70 backdrop-blur-xl px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2 shrink-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {movingFromTableId && (
                        <button
                          type="button"
                          onClick={() => setMovingFromTableId(null)}
                          className="rounded-xl border border-amber-300 bg-amber-50/90 hover:bg-amber-100 backdrop-blur-md px-3.5 py-2 text-xs font-bold text-amber-800 transition min-h-[38px]"
                        >
                          Batal Pindah Meja
                        </button>
                      )}
                      {draft.tableId && !movingFromTableId && (
                        <button
                          type="button"
                          onClick={() => {
                            setDraftMeta({ tableId: '' });
                            setShowTableModal(false);
                          }}
                          className="rounded-xl border border-blue-200/70 hover:border-[#1d5bd6] bg-white/75 hover:bg-white backdrop-blur-md px-3.5 py-2 text-xs font-bold text-slate-700 hover:text-[#1d5bd6] transition min-h-[38px]"
                        >
                          Lepas Meja
                        </button>
                      )}
                      {!movingFromTableId && (
                        <button
                          type="button"
                          onClick={() => {
                            setDraftMeta({ orderType: 'Take Away', tableId: '' });
                            setShowTableModal(false);
                          }}
                          className="rounded-xl border border-blue-200/70 hover:border-[#1d5bd6] bg-white/75 hover:bg-white backdrop-blur-md px-3.5 py-2 text-xs font-bold text-slate-700 hover:text-[#1d5bd6] transition min-h-[38px]"
                        >
                          Order Tanpa Meja / Take Away
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setShowTableModal(false);
                        setMovingFromTableId(null);
                      }}
                      className="rounded-xl bg-slate-900 hover:bg-slate-800 text-white px-4 py-2 text-xs font-bold shadow-sm transition min-h-[38px] ml-auto"
                    >
                      Tutup
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

      <TableTimerModal
        table={timerModalTable}
        onClose={() => setTimerModalTable(null)}
        onInsertedToBill={() => {
          setShowTableModal(false);
          setMobileOpen(false);
        }}
      />

      {/* Full-Screen Pesanan View (POS | Pesanan Online) */}
      {showOpenOrdersModal && (() => {
        const formatPesananDate = (iso: string) => {
          const d = new Date(iso);
          if (Number.isNaN(d.getTime())) return '-';
          const pad = (n: number) => String(n).padStart(2, '0');
          return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} - ${pad(d.getHours())}:${pad(d.getMinutes())}`;
        };
        const sourceList = pesananTab === 'pos' ? openPosOrders : openOnlineOrders;
        const q = pesananSearch.trim().toLowerCase();
        const filteredList = sourceList
          .filter((ord) => {
            if (!q) return true;
            return (
              ord.orderNumber.toLowerCase().includes(q) ||
              (ord.customerName || '').toLowerCase().includes(q) ||
              (ord.tableName || '').toLowerCase().includes(q) ||
              (ord.orderType || '').toLowerCase().includes(q) ||
              String(ord.queueNumber || '').includes(q)
            );
          })
          .sort((a, b) => {
            const diff = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
            return pesananSortDir === 'asc' ? diff : -diff;
          });

        const findTableConflict = (ord: Order): Order | null => {
          if (!tablesEnabled || !ord.isOnlineOrder) return null;
          if (!ord.tableId && !ord.tableName) return null;
          const tableObj = ord.tableId
            ? state.tables.find((t) => t.id === ord.tableId)
            : state.tables.find(
                (t) => t.name.toLowerCase() === (ord.tableName || '').toLowerCase()
              );
          if (tableObj?.activeOrderId && tableObj.activeOrderId !== ord.id) {
            const byActive = openOrders.find((o) => o.id === tableObj.activeOrderId);
            if (byActive) return byActive;
          }
          return (
            openOrders.find((o) => {
              if (o.id === ord.id) return false;
              if (ord.tableId && o.tableId === ord.tableId) return true;
              if (
                ord.tableName &&
                o.tableName &&
                o.tableName.toLowerCase() === ord.tableName.toLowerCase()
              ) {
                return true;
              }
              return false;
            }) || null
          );
        };
        const showMergeActionCol = pesananTab === 'online' && tablesEnabled;

        return (
          <div className="fixed inset-0 z-50 flex flex-col bg-[#eef2f7]">
            {/* Top Header Bar */}
            <div className="h-14 bg-gradient-to-r from-[#1a56d4] via-[#154cc2] to-[#113ea3] text-white px-4 sm:px-6 flex items-center gap-3 shrink-0 shadow-sm">
              <button
                type="button"
                onClick={() => setShowOpenOrdersModal(false)}
                className="w-9 h-9 rounded-xl hover:bg-white/15 flex items-center justify-center transition"
                aria-label="Kembali"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <h2 className="text-base sm:text-lg font-extrabold tracking-tight">
                Pesanan
              </h2>
            </div>

            {/* Segmented Tabs + Search Bar */}
            <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
              <div className="inline-flex w-full sm:w-auto sm:min-w-[440px] rounded-full bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setPesananTab('pos')}
                  className={`flex-1 inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-xs sm:text-sm font-bold transition ${
                    pesananTab === 'pos'
                      ? 'bg-[#1d5bd6] text-white shadow-sm'
                      : 'text-slate-700 hover:text-slate-950'
                  }`}
                >
                  <span>POS</span>
                  <span
                    className={`inline-flex items-center justify-center min-w-[22px] h-[22px] px-1.5 rounded-full text-[11px] font-extrabold font-mono-num ${
                      openPosOrders.length > 0
                        ? 'bg-red-600 text-white'
                        : 'bg-slate-300 text-slate-700'
                    }`}
                  >
                    {openPosOrders.length}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setPesananTab('online')}
                  className={`flex-1 inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-xs sm:text-sm font-bold transition ${
                    pesananTab === 'online'
                      ? 'bg-[#1d5bd6] text-white shadow-sm'
                      : 'text-slate-700 hover:text-slate-950'
                  }`}
                >
                  <span>Pesanan Online</span>
                  <span
                    className={`inline-flex items-center justify-center min-w-[22px] h-[22px] px-1.5 rounded-full text-[11px] font-extrabold font-mono-num ${
                      openOnlineOrders.length > 0
                        ? 'bg-red-600 text-white'
                        : 'bg-slate-300 text-slate-700'
                    }`}
                  >
                    {openOnlineOrders.length}
                  </span>
                </button>
              </div>

              <div className="relative w-full sm:w-80">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={pesananSearch}
                  onChange={(e) => setPesananSearch(e.target.value)}
                  placeholder="Cari Order"
                  className="w-full rounded-full border border-slate-300 bg-white pl-10 pr-9 py-2 text-xs sm:text-sm focus:border-[#1d5bd6] focus:outline-none min-h-[40px]"
                />
                {pesananSearch && (
                  <button
                    type="button"
                    onClick={() => setPesananSearch('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    aria-label="Hapus pencarian"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Full-Width Orders Table */}
            <div className="flex-1 overflow-auto pos-scroll bg-white m-0 sm:m-3 sm:rounded-xl sm:border sm:border-slate-200 sm:shadow-2xs">
              <table className="w-full text-left border-collapse min-w-[680px]">
                <thead className="sticky top-0 z-10 bg-slate-100 border-b border-slate-200">
                  <tr className="text-xs font-extrabold text-slate-800">
                    <th className="py-3.5 px-4 text-center">No. Pesanan</th>
                    <th className="py-3.5 px-4 text-center">
                      <button
                        type="button"
                        onClick={() =>
                          setPesananSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))
                        }
                        className="inline-flex items-center gap-1 hover:text-[#1d5bd6]"
                      >
                        <span>Tanggal</span>
                        <span>{pesananSortDir === 'desc' ? '↓' : '↑'}</span>
                      </button>
                    </th>
                    <th className="py-3.5 px-4 text-center">Nomor Antrian</th>
                    <th className="py-3.5 px-4 text-center">Pelanggan</th>
                    <th className="py-3.5 px-4 text-center">Tipe Penjualan</th>
                    {tablesEnabled && (
                      <th className="py-3.5 px-4 text-center">No Meja</th>
                    )}
                    {!hideOrderTotal && (
                      <th className="py-3.5 px-4 text-right">Total</th>
                    )}
                    {showMergeActionCol && (
                      <th className="py-3.5 px-4 text-center">Bill Meja</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs sm:text-sm">
                  {filteredList.length === 0 ? (
                    <tr>
                      <td
                        colSpan={
                          5 +
                          (tablesEnabled ? 1 : 0) +
                          (!hideOrderTotal ? 1 : 0) +
                          (showMergeActionCol ? 1 : 0)
                        }
                        className="py-16 px-6 text-center"
                      >
                        <div className="flex flex-col items-center gap-2 text-slate-400">
                          {pesananTab === 'online' ? (
                            <Globe className="w-10 h-10 text-blue-200" />
                          ) : (
                            <ReceiptText className="w-10 h-10 text-blue-200" />
                          )}
                          <p className="text-sm font-bold text-slate-600">
                            {pesananTab === 'online'
                              ? 'Belum ada pesanan online aktif'
                              : 'Belum ada pesanan POS aktif'}
                          </p>
                          <p className="text-xs text-slate-400">
                            {pesananSearch
                              ? 'Coba kata kunci pencarian lain.'
                              : pesananTab === 'online'
                              ? 'Pesanan baru dari pelanggan Order Online akan langsung muncul di sini.'
                              : 'Pesanan yang disimpan dari layar kasir akan muncul di sini.'}
                          </p>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredList.map((ord) => {
                      const isCurrentEditing = draft.editingOrderId === ord.id;
                      const conflictBill = showMergeActionCol ? findTableConflict(ord) : null;
                      const isDismissed = dismissedMergeIds.includes(ord.id);
                      return (
                        <tr
                          key={ord.id}
                          onClick={() => {
                            loadOrderToDraft(ord.id);
                            setShowOpenOrdersModal(false);
                            setBillView('bill');
                            setMobileOpen(true);
                          }}
                          className={`cursor-pointer transition ${
                            isCurrentEditing
                              ? 'bg-blue-50/90 hover:bg-blue-100/80'
                              : 'hover:bg-blue-50/60'
                          }`}
                        >
                          <td className="py-4 px-4 text-center font-mono-num font-bold text-slate-900">
                            <div className="inline-flex items-center gap-1.5">
                              <span>{ord.orderNumber}</span>
                              {ord.isOnlineOrder && (
                                <span className="inline-flex items-center rounded-md bg-blue-100 text-[#1d5bd6] px-1.5 py-0.5 text-[10px] font-bold">
                                  Online
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-4 px-4 text-center font-mono-num text-slate-700 whitespace-nowrap">
                            {formatPesananDate(ord.createdAt)}
                          </td>
                          <td className="py-4 px-4 text-center font-mono-num text-slate-700">
                            {ord.queueNumber ? `#${ord.queueNumber}` : '-'}
                          </td>
                          <td className="py-4 px-4 text-center text-slate-800 font-medium">
                            {ord.customerName && ord.customerName !== 'Pelanggan Umum'
                              ? ord.customerName
                              : '-'}
                          </td>
                          <td className="py-4 px-4 text-center text-slate-700">
                            {ord.orderType || 'Normal'}
                            {ord.onlinePaymentChoice ? (
                              <span className="block text-[11px] text-slate-400">
                                {ord.onlinePaymentChoice}
                              </span>
                            ) : null}
                          </td>
                          {tablesEnabled && (
                            <td className="py-4 px-4 text-center font-bold text-slate-800">
                              <div>{ord.tableName || '-'}</div>
                              {conflictBill && !isDismissed && (
                                <span className="mt-1 inline-block rounded-md bg-amber-100 text-amber-800 border border-amber-200 px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap">
                                  Ada bill #{conflictBill.orderNumber}
                                </span>
                              )}
                            </td>
                          )}
                          {!hideOrderTotal && (
                            <td className="py-4 px-4 text-right font-mono-num font-bold text-slate-900 whitespace-nowrap">
                              {formatRupiah(ord.total)}
                            </td>
                          )}
                          {showMergeActionCol && (
                            <td
                              className="py-3 px-3 text-center whitespace-nowrap"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {conflictBill && !isDismissed ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      mergeOnlineOrderIntoTableBill(
                                        ord.id,
                                        conflictBill.id,
                                        ord,
                                        true
                                      );
                                    }}
                                    className="rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-2.5 py-1.5 text-[11px] font-bold transition"
                                  >
                                    Gabung ke Meja
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDismissedMergeIds((prev) =>
                                        prev.includes(ord.id) ? prev : [...prev, ord.id]
                                      )
                                    }
                                    className="rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 px-2.5 py-1.5 text-[11px] font-bold transition"
                                  >
                                    Pisah Bill
                                  </button>
                                </div>
                              ) : conflictBill && isDismissed ? (
                                <span className="inline-block rounded-md bg-slate-100 text-slate-600 px-2 py-1 text-[10px] font-bold">
                                  Dipisah
                                </span>
                              ) : (
                                <span className="text-xs text-slate-400">-</span>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}
    </>
  );
};
