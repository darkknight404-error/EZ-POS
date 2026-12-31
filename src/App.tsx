import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  CheckCircle2,
  Info,
  KeyRound,
  PlayCircle,
  Printer,
} from 'lucide-react';
import { ApprovalRequestModal } from './components/ApprovalRequestModal';
import { AppSplash } from './components/AppSplash';
import { BackOfficePortal } from './components/BackOfficePortal';
import { BillPanel } from './components/BillPanel';
import { CustomerDisplayView } from './components/CustomerDisplayView';
import { CustomerPortalView } from './components/CustomerPortalView';
import { CustomersView } from './components/CustomersView';
import { FirebaseErrorBoundary } from './components/FirebaseErrorBoundary';
import { KitchenDisplayView } from './components/KitchenDisplayView';
import { LoginScreen } from './components/LoginScreen';
import { OrdersView } from './components/OrdersView';
import { OnlineOrderView } from './components/OnlineOrderView';
import { OthersView } from './components/OthersView';
import { CheckoutDisplayInfo, PaymentModal } from './components/PaymentModal';
import { POSCatalog } from './components/POSCatalog';
import { ProductsView } from './components/ProductsView';
import { ReceiptModal } from './components/ReceiptModal';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { ShiftView } from './components/ShiftView';
import { Sidebar, SidebarShowButton } from './components/Sidebar';
import { SpkProduksiView } from './components/SpkProduksiView';
import { UpdateBanner } from './components/UpdateBanner';
import { PercetakanLogoMark } from './components/PercetakanLogoMark';
import { POSProvider, usePOS } from './context/POSContext';
import { PWAInstallButton, WifiStatusBadge } from './hooks/usePWAInstall';
import { Order } from './types/pos';
import { getBusinessFeatures } from './utils/businessMode';
import { dispatchOrderToMainSlot } from './utils/printerDispatcher';
import { dispatchFullReceiptToPrinterArea } from './utils/tenantPrinter';
import {
  getDefaultServerOrigin,
  getOrCreateClientId,
  isLikelyStaticCloudHost,
  pushRoomStateHttp,
  toWebSocketUrl,
} from './utils/clientServerSync';
import {
  broadcastDualDisplayLocal,
  DUAL_DISPLAY_AUTH_CODE,
  DualDisplaySnapshot,
  getDisplayWsRoomCode,
  publishDualDisplayCloud,
} from './utils/dualDisplay';
import {
  calcCartLineDiscount,
  formatDateTime,
  formatModifierLabel,
  formatRupiah,
} from './utils/format';
import { tr } from './utils/i18n';
import { parseOnlineOrderRoute } from './utils/onlineOrder';
import { parseCustomerPortalRoute } from './utils/customerPortal';
import {
  broadcastKdsOrdersLocal,
  buildKdsOrdersSnapshot,
  getKdsRoomCode,
  publishKdsOrdersCloud,
} from './utils/kdsSync';

function formatLiveHeaderClock(d: Date): string {
  const days = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${days[d.getDay()]}, ${pad(d.getDate())} ${months[d.getMonth()]} ${d.getFullYear()}, ${pad(
    d.getHours()
  )}.${pad(d.getMinutes())}.${pad(d.getSeconds())}`;
}

const LiveHeaderClock: React.FC = React.memo(() => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <span className="hidden sm:inline text-[11px] font-mono-num text-slate-400 shrink-0">
      {formatLiveHeaderClock(now)}
    </span>
  );
});

const POSShell: React.FC = () => {
  const {
    state,
    currentUser,
    activeShift,
    activeNav,
    setActiveNav,
    draft,
    draftTotals,
    pendingNavTarget,
    confirmPendingNav,
    cancelPendingNav,
    openedShiftPopup,
    dismissOpenedShiftPopup,
    lockToProfileScreen,
    canVoidOrders,
    canEditSavedBills,
    pendingApprovalCount,
    clientServerConfig,
    toasts,
    notify,
    printerAlert,
    triggerPrinterAlert,
    dismissPrinterAlert,
    onlineOrderAlert,
    dismissOnlineOrderAlert,
    loadOrderToDraft,
    mergeOnlineOrderIntoTableBill,
    setRequestedSettingsTab,
  } = usePOS();
  const lang = state.settings.language;
  const { supportsSpkAndDp, isPercetakan, tablesEnabled } = getBusinessFeatures(state.settings);
  const openOnlineOrdersCount = useMemo(
    () => state.orders.filter((o) => o.status === 'open' && o.isOnlineOrder).length,
    [state.orders]
  );
  const matchingTableBill = useMemo(() => {
    if (!onlineOrderAlert || !tablesEnabled) return null;
    if (!onlineOrderAlert.tableId && !onlineOrderAlert.tableName) return null;
    const tableObj = onlineOrderAlert.tableId
      ? state.tables.find((t) => t.id === onlineOrderAlert.tableId)
      : state.tables.find(
          (t) => t.name.toLowerCase() === (onlineOrderAlert.tableName || '').toLowerCase()
        );
    const isSameOnline = (o: Order) =>
      o.id === onlineOrderAlert.id ||
      Boolean(onlineOrderAlert.onlineOrderId && o.onlineOrderId === onlineOrderAlert.onlineOrderId);
    if (tableObj?.activeOrderId && tableObj.activeOrderId !== onlineOrderAlert.id) {
      const byActive = state.orders.find(
        (o) => o.id === tableObj.activeOrderId && o.status === 'open' && !isSameOnline(o)
      );
      if (byActive) return byActive;
    }
    return (
      state.orders.find((o) => {
        if (o.status !== 'open' || isSameOnline(o)) return false;
        if (onlineOrderAlert.tableId && o.tableId === onlineOrderAlert.tableId) return true;
        if (
          onlineOrderAlert.tableName &&
          o.tableName &&
          o.tableName.toLowerCase() === onlineOrderAlert.tableName.toLowerCase()
        ) {
          return true;
        }
        return false;
      }) || null
    );
  }, [onlineOrderAlert, state.orders, state.tables, tablesEnabled]);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [receiptState, setReceiptState] = useState<{
    order: Order | null;
    isPreBill: boolean;
    startInPreview: boolean;
    mode?: 'receipt' | 'spk';
  }>({ order: null, isPreBill: false, startInPreview: false, mode: 'receipt' });

  useEffect(() => {
    if (activeNav === 'spk' && !supportsSpkAndDp) {
      setActiveNav('pos');
    }
  }, [activeNav, supportsSpkAndDp, setActiveNav]);
  const [checkoutDisplayInfo, setCheckoutDisplayInfo] = useState<CheckoutDisplayInfo>({
    isOpen: false,
    activeMethod: null,
    activeAmount: 0,
    addedPayments: [],
    paidAmount: 0,
    remainingAmount: 0,
    changeAmount: 0,
  });
  const [paidDisplayOrder, setPaidDisplayOrder] = useState<Order | null>(null);

  // Clear paid splash on Customer Display once cashier starts a new order or after 10s
  useEffect(() => {
    if (draft.items.length > 0 || paymentOpen) {
      setPaidDisplayOrder(null);
    }
  }, [draft.items.length, paymentOpen]);

  useEffect(() => {
    if (!paidDisplayOrder) return;
    const timer = window.setTimeout(() => setPaidDisplayOrder(null), 10000);
    return () => window.clearTimeout(timer);
  }, [paidDisplayOrder]);

  const dualDisplayEnabled = Boolean(state.settings.dualDisplayEnabled);
  const dualDisplayRoomCode = getDisplayWsRoomCode(state.settings.dualDisplayRoomCode);

  const dualDisplaySnapshot = useMemo<DualDisplaySnapshot | null>(() => {
    if (!dualDisplayEnabled || !currentUser) return null;

    const activeTable = draft.tableId
      ? state.tables.find((t) => t.id === draft.tableId)
      : undefined;
    const linkedCustomer = draft.customerId
      ? state.customers.find((c) => c.id === draft.customerId)
      : undefined;

    const mode: DualDisplaySnapshot['mode'] = paymentOpen
      ? 'checkout'
      : draft.items.length > 0
      ? 'ordering'
      : paidDisplayOrder
      ? 'paid'
      : 'idle';

    const sourceItems =
      mode === 'paid' && paidDisplayOrder ? paidDisplayOrder.items : draft.items;

    const mappedItems = sourceItems.map((it) => {
      const lineGross = it.unitPrice * it.qty;
      const lineDisc = calcCartLineDiscount(it);
      const isFree = Boolean(it.isPromoGift || it.isPointReward);
      return {
        lineId: it.lineId,
        name: it.name,
        variantName: it.variantName,
        modifiersText:
          it.modifiers && it.modifiers.length > 0
            ? it.modifiers.map((m) => formatModifierLabel(m)).join(', ')
            : undefined,
        qty: it.qty,
        lineTotal: isFree ? 0 : Math.max(0, lineGross - lineDisc),
        isFree,
      };
    });

    const discountTotal =
      mode === 'paid' && paidDisplayOrder
        ? paidDisplayOrder.discountAmount || 0
        : draftTotals.discountAmount + (draftTotals.pointsDiscountAmount || 0);

    const paidTotalEntered =
      mode === 'paid' && paidDisplayOrder
        ? (paidDisplayOrder.cashReceived || 0) > 0
          ? (paidDisplayOrder.payments || [])
              .filter((p) => p.method !== 'Tunai')
              .reduce((s, p) => s + p.amount, 0) + (paidDisplayOrder.cashReceived || 0)
          : paidDisplayOrder.total
        : checkoutDisplayInfo.paidAmount;

    return {
      mode,
      updatedAt: new Date().toISOString(),
      outletName: state.settings.outletName || 'EZ POS',
      outletLogo:
        state.settings.showLogoInApp !== false ? state.settings.outletLogo || '' : '',
      outletAddress: state.settings.outletAddress || '',
      outletPhone: state.settings.outletPhone || '',
      title: state.settings.dualDisplayTitle || 'Selamat Datang!',
      subtitle:
        state.settings.dualDisplaySubtitle ||
        'Silakan periksa kembali pesanan Anda di layar ini',
      promoText: state.settings.dualDisplayPromoText || '',
      showQrisOnCheckout: state.settings.dualDisplayShowQris !== false,
      qrisImage: state.settings.qrisImage || '',
      qrisMerchantName: state.settings.qrisMerchantName || state.settings.outletName || '',
      bankInfo: state.settings.bankInfo || '',
      currencyCode: state.settings.currencyCode || 'IDR',
      orderNumber:
        mode === 'paid' && paidDisplayOrder
          ? paidDisplayOrder.orderNumber
          : draft.editingOrderNumber || '',
      orderType:
        mode === 'paid' && paidDisplayOrder ? paidDisplayOrder.orderType : draft.orderType,
      customerName:
        mode === 'paid' && paidDisplayOrder
          ? paidDisplayOrder.customerName || ''
          : linkedCustomer?.name || draft.customerName.trim() || '',
      tableName:
        mode === 'paid' && paidDisplayOrder
          ? paidDisplayOrder.tableName || ''
          : activeTable?.name || '',
      items: mappedItems,
      subtotal:
        mode === 'paid' && paidDisplayOrder ? paidDisplayOrder.subtotal : draftTotals.subtotal,
      discountTotal,
      serviceAmount:
        mode === 'paid' && paidDisplayOrder
          ? paidDisplayOrder.serviceAmount
          : draftTotals.serviceAmount,
      taxAmount:
        mode === 'paid' && paidDisplayOrder ? paidDisplayOrder.taxAmount : draftTotals.taxAmount,
      total: mode === 'paid' && paidDisplayOrder ? paidDisplayOrder.total : draftTotals.total,
      itemCount: mappedItems.reduce((s, it) => s + it.qty, 0),
      activeCheckoutMethod: checkoutDisplayInfo.activeMethod,
      activeCheckoutAmount: checkoutDisplayInfo.activeAmount,
      addedPayments: checkoutDisplayInfo.addedPayments,
      paidAmount: paidTotalEntered,
      remainingAmount: checkoutDisplayInfo.remainingAmount,
      changeAmount:
        mode === 'paid' && paidDisplayOrder
          ? paidDisplayOrder.changeAmount || 0
          : checkoutDisplayInfo.changeAmount,
      paidOrderNumber: paidDisplayOrder?.orderNumber || '',
      paidPaymentMethod: paidDisplayOrder?.paymentMethod || '',
    };
  }, [
    dualDisplayEnabled,
    currentUser,
    state.tables,
    state.customers,
    state.settings,
    draft,
    draftTotals,
    paymentOpen,
    paidDisplayOrder,
    checkoutDisplayInfo,
  ]);

  const latestDualDisplayRef = useRef<DualDisplaySnapshot | null>(null);
  const dualDisplayWsRef = useRef<WebSocket | null>(null);
  latestDualDisplayRef.current = dualDisplaySnapshot;

  // Broadcast locally, via Firestore cloud relay (cross-device / Vercel), and optionally via LAN WS/HTTP
  useEffect(() => {
    if (!dualDisplaySnapshot) return;
    broadcastDualDisplayLocal(dualDisplaySnapshot);

    const serverOrigin = getDefaultServerOrigin();
    const displayHostId = `${getOrCreateClientId()}_disphost`;

    const cloudTimer = window.setTimeout(() => {
      void publishDualDisplayCloud(dualDisplayRoomCode, displayHostId, dualDisplaySnapshot);
    }, 250);

    if (!isLikelyStaticCloudHost(serverOrigin)) {
      const ws = dualDisplayWsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'state:push',
            roomCode: dualDisplayRoomCode,
            sharedState: dualDisplaySnapshot,
          })
        );
      } else {
        void pushRoomStateHttp(
          serverOrigin,
          dualDisplayRoomCode,
          displayHostId,
          dualDisplaySnapshot,
          DUAL_DISPLAY_AUTH_CODE,
          'server'
        );
      }
    }

    return () => window.clearTimeout(cloudTimer);
  }, [dualDisplaySnapshot, dualDisplayRoomCode]);

  // Maintain lightweight WebSocket server room for local LAN Customer Display (skipped on static hosts like Vercel)
  useEffect(() => {
    const serverOrigin = getDefaultServerOrigin();
    if (!dualDisplayEnabled || !currentUser || isLikelyStaticCloudHost(serverOrigin)) {
      dualDisplayWsRef.current = null;
      return;
    }

    let closed = false;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    const displayHostId = `${getOrCreateClientId()}_disphost`;

    const connect = () => {
      if (closed) return;
      try {
        const ws = new WebSocket(toWebSocketUrl(serverOrigin, dualDisplayRoomCode));
        dualDisplayWsRef.current = ws;

        ws.onopen = () => {
          if (closed) return;
          ws.send(
            JSON.stringify({
              type: 'join',
              roomCode: dualDisplayRoomCode,
              authCode: DUAL_DISPLAY_AUTH_CODE,
              clientId: displayHostId,
              deviceName: `${state.settings.outletName || 'EZ POS'} (Kasir)`,
              role: 'server',
              sharedState: latestDualDisplayRef.current,
            })
          );
          if (latestDualDisplayRef.current) {
            ws.send(
              JSON.stringify({
                type: 'state:push',
                roomCode: dualDisplayRoomCode,
                sharedState: latestDualDisplayRef.current,
              })
            );
          }
          if (pingTimer) window.clearInterval(pingTimer);
          pingTimer = window.setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'ping' }));
            }
          }, 15000);
        };

        ws.onclose = () => {
          if (dualDisplayWsRef.current === ws) {
            dualDisplayWsRef.current = null;
          }
          if (pingTimer) {
            window.clearInterval(pingTimer);
            pingTimer = null;
          }
          if (!closed) {
            reconnectTimer = window.setTimeout(connect, 3000);
          }
        };

        ws.onerror = () => {
          // handled by onclose reconnect
        };
      } catch {
        if (!closed) {
          reconnectTimer = window.setTimeout(connect, 3500);
        }
      }
    };

    if (latestDualDisplayRef.current) {
      void pushRoomStateHttp(
        serverOrigin,
        dualDisplayRoomCode,
        displayHostId,
        latestDualDisplayRef.current,
        DUAL_DISPLAY_AUTH_CODE,
        'server'
      );
    }
    connect();

    return () => {
      closed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (pingTimer) window.clearInterval(pingTimer);
      try {
        dualDisplayWsRef.current?.close();
      } catch {
        // ignore close errors
      }
      dualDisplayWsRef.current = null;
    };
  }, [dualDisplayEnabled, dualDisplayRoomCode, currentUser, state.settings.outletName]);

  // Publish live Kitchen Display System (KDS) tickets locally & via Firestore relay
  const kdsEnabled = Boolean(state.settings.kdsEnabled);
  const kdsRoomCode = useMemo(
    () => getKdsRoomCode(state.settings.kdsRoomCode),
    [state.settings.kdsRoomCode]
  );
  const kdsSnapshot = useMemo(() => {
    if (!kdsEnabled || !currentUser) return null;
    return buildKdsOrdersSnapshot(state.orders, state.products, state.settings);
  }, [kdsEnabled, currentUser, state.orders, state.products, state.settings]);

  useEffect(() => {
    if (!kdsSnapshot) return;
    broadcastKdsOrdersLocal(kdsSnapshot);
    const timer = window.setTimeout(() => {
      void publishKdsOrdersCloud(
        kdsRoomCode,
        `${getOrCreateClientId()}_kdshost`,
        kdsSnapshot
      );
    }, 300);
    return () => window.clearTimeout(timer);
  }, [kdsSnapshot, kdsRoomCode]);

  const userInitials = currentUser
    ? currentUser.name
        .split(' ')
        .map((w) => w[0])
        .slice(0, 2)
        .join('')
        .toUpperCase()
    : 'EZ';

  const renderMain = () => {
    switch (activeNav) {
      case 'pos':
        return (
          <div className="flex-1 flex min-w-0 h-full overflow-hidden">
            <POSCatalog />
            <BillPanel
              onOpenPayment={() => setPaymentOpen(true)}
              onPrintPreBill={(ord) => {
                setReceiptState({ order: ord, isPreBill: true, startInPreview: true });
                if (state.settings.autoPrintBill) {
                  const billAreas = state.printerAreas.filter(
                    (pa) => pa.active && pa.autoPrintOnOrder && pa.printerRole === 'Bill'
                  );
                  for (const area of billAreas) {
                    void dispatchFullReceiptToPrinterArea(area, ord, state.settings, true).then(
                      (res) => {
                        if (!res.ok && !res.noPrinterConnected) {
                          notify(res.message, 'error');
                          triggerPrinterAlert(res.message);
                        }
                      }
                    );
                  }
                  if (billAreas.length === 0 || Boolean(state.settings.mainPrinterConfig)) {
                    void dispatchOrderToMainSlot(ord, state.settings, state.printerAreas, true).then(
                      (res) => {
                        if (!res.ok && !res.noPrinterConnected) {
                          notify(res.message, 'error');
                          triggerPrinterAlert(res.message);
                        }
                      }
                    );
                  }
                }
              }}
            />
          </div>
        );
      case 'order':
        return (
          <OrdersView
            onPrintOrder={(ord, mode) =>
              setReceiptState({
                order: ord,
                isPreBill: ord.status === 'open',
                startInPreview: true,
                mode: mode || 'receipt',
              })
            }
          />
        );
      case 'spk':
        return supportsSpkAndDp ? (
          <SpkProduksiView
            onPrintOrder={(ord, mode) =>
              setReceiptState({
                order: ord,
                isPreBill: ord.status === 'open',
                startInPreview: true,
                mode: mode || 'receipt',
              })
            }
          />
        ) : (
          <POSCatalog />
        );
      case 'produk':
        return <ProductsView />;
      case 'pelanggan':
        return <CustomersView />;
      case 'shift':
        return <ShiftView />;
      case 'laporan':
        return <ReportsView />;
      case 'lainnya':
        return <OthersView />;
      case 'setting':
        return <SettingsView />;
      default:
        return null;
    }
  };

  return (
    <div className="relative h-dvh w-full flex flex-col bg-[#e9f1fc] text-slate-900 overflow-hidden">
      <div
        aria-hidden="true"
        className="fixed inset-0 -z-10 pointer-events-none bg-[#e9f1fc] bg-[radial-gradient(ellipse_at_top_left,_rgba(29,91,214,0.16),_transparent_52%),radial-gradient(ellipse_at_bottom_right,_rgba(14,165,233,0.16),_transparent_52%),radial-gradient(ellipse_at_top_right,_rgba(99,102,241,0.11),_transparent_46%)]"
      />
      {!state.accountSessionActive || !currentUser ? (
        <LoginScreen key={state.accountSessionActive ? 'profiles' : 'login'} />
      ) : (
        <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
          <Sidebar />

          <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
            {/* Top Bar Header */}
            <header className="h-10 bg-white/95 border-b border-blue-200/60 shadow-2xs px-3 sm:px-4 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <SidebarShowButton />
                {state.settings.outletLogo && state.settings.showLogoInApp !== false ? (
                  <div className="w-6 h-6 rounded-md bg-white border border-blue-200/70 flex items-center justify-center overflow-hidden p-0.5 shrink-0">
                    <img
                      src={state.settings.outletLogo}
                      alt={state.settings.outletName}
                      className="w-full h-full object-contain"
                    />
                  </div>
                ) : isPercetakan && state.settings.showLogoInApp !== false ? (
                  <div
                    className="w-6 h-6 rounded-md bg-blue-50 border border-blue-200/70 flex items-center justify-center overflow-hidden p-0.5 shrink-0"
                    title="Mode Percetakan"
                  >
                    <PercetakanLogoMark className="w-5 h-5" />
                  </div>
                ) : null}
                <div className="flex items-baseline gap-2 min-w-0">
                  <span className="text-xs sm:text-sm font-extrabold tracking-tight text-slate-900 truncate">
                    {state.settings.outletName}
                  </span>
                  {isPercetakan && (
                    <span className="hidden md:inline-flex items-center rounded-md bg-blue-50 border border-blue-200/80 px-1.5 py-0.5 text-[10px] font-bold text-[#1d5bd6] shrink-0">
                      Percetakan
                    </span>
                  )}
                  <LiveHeaderClock />
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {openOnlineOrdersCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveNav('order')}
                    title="Ada pesanan online masuk yang menunggu diproses"
                    className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold bg-[#1d5bd6] text-white hover:bg-[#1749b0] transition-colors shadow-xs animate-pulse"
                  >
                    <Bell className="w-3 h-3" />
                    <span>{openOnlineOrdersCount} Order Online</span>
                  </button>
                )}

                {(canVoidOrders || canEditSavedBills) && pendingApprovalCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveNav('order')}
                    title="Permintaan pembatalan / edit item menunggu persetujuan"
                    className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold bg-red-50 border border-red-200 text-red-700 hover:bg-red-100 transition-colors animate-pulse"
                  >
                    <Bell className="w-3 h-3" />
                    <span>{pendingApprovalCount} Acc Hapus</span>
                  </button>
                )}

                <WifiStatusBadge variant="light" />

                <PWAInstallButton variant="header" />

                <button
                  type="button"
                  onClick={lockToProfileScreen}
                  title="Ganti User POS (PIN)"
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/85 hover:bg-white border border-white/90 ring-1 ring-blue-200/50 pl-1 pr-2.5 py-0.5 text-xs font-bold text-slate-800 shadow-xs transition-colors"
                >
                  <span className="w-6 h-6 rounded-full bg-[#1d5bd6] text-white text-[10px] font-extrabold flex items-center justify-center shrink-0 overflow-hidden">
                    {currentUser.photoUrl ? (
                      <img
                        src={currentUser.photoUrl}
                        alt={currentUser.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      userInitials
                    )}
                  </span>
                  <span className="hidden sm:inline truncate max-w-[120px]">
                    {currentUser.name}
                  </span>
                  <KeyRound className="w-3 h-3 text-slate-400 shrink-0" />
                </button>
              </div>
            </header>

            <main className="flex-1 flex min-w-0 min-h-0 overflow-hidden">{renderMain()}</main>
          </div>
        </div>
      )}

      {/* Global Modals */}
      <PaymentModal
        open={paymentOpen}
        onClose={() => setPaymentOpen(false)}
        onDisplayUpdate={setCheckoutDisplayInfo}
        onPaymentSuccess={(paidOrder) => {
          setPaymentOpen(false);
          setPaidDisplayOrder(paidOrder);
          setReceiptState({
            order: paidOrder,
            isPreBill: false,
            startInPreview: false,
            mode: 'receipt',
          });
        }}
      />

      <ReceiptModal
        order={receiptState.order}
        isPreBill={receiptState.isPreBill}
        startInPreview={receiptState.startInPreview}
        mode={receiptState.mode}
        onClose={() =>
          setReceiptState({ order: null, isPreBill: false, startInPreview: false, mode: 'receipt' })
        }
      />

      <ApprovalRequestModal />

      {/* Unsaved Order Confirmation Modal when leaving POS */}
      {pendingNavTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white/95 border border-white/90 ring-1 ring-blue-200/50 shadow-2xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-xl bg-amber-50/85 border border-amber-200/80 text-amber-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  {tr(lang, 'unsaved_order_title')}
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  {tr(lang, 'unsaved_order_msg')}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-1">
              <button
                type="button"
                onClick={cancelPendingNav}
                className="rounded-xl border border-blue-200/70 bg-white/80 hover:bg-white py-2.5 px-3 text-xs font-semibold text-slate-700 min-h-[42px] transition-colors"
              >
                {tr(lang, 'stay_here')}
              </button>
              <button
                type="button"
                onClick={() => confirmPendingNav(false)}
                className="rounded-xl border border-red-200/80 bg-red-50/85 hover:bg-red-100/85 py-2.5 px-3 text-xs font-bold text-red-600 min-h-[42px] transition-colors"
              >
                {tr(lang, 'no_discard')}
              </button>
              <button
                type="button"
                onClick={() => confirmPendingNav(true)}
                className="rounded-xl bg-gradient-to-r from-[#1d5bd6] to-[#1549b8] hover:from-[#1749b0] hover:to-[#113ea3] py-2.5 px-3 text-xs font-bold text-white min-h-[42px] shadow-xs transition-colors"
              >
                {tr(lang, 'yes_save')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Shift Started Info Pop-up */}
      {openedShiftPopup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl bg-white/95 border border-white/90 ring-1 ring-blue-200/50 shadow-2xl p-6 text-center space-y-4">
            <div className="w-14 h-14 rounded-full bg-emerald-50/85 border border-emerald-200/70 text-emerald-600 flex items-center justify-center mx-auto">
              <PlayCircle className="w-8 h-8" />
            </div>
            <div>
              <h3 className="text-lg font-extrabold text-slate-900">
                {tr(lang, 'shift_started_title')}
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Kasir <strong>{openedShiftPopup.cashierName}</strong> siap menerima transaksi.
              </p>
            </div>
            <div className="rounded-xl bg-slate-50/80 border border-blue-200/60 p-3.5 text-xs space-y-1.5 text-left">
              <div className="flex justify-between">
                <span className="text-slate-500">Waktu Mulai</span>
                <span className="font-mono-num font-bold text-slate-800">
                  {formatDateTime(openedShiftPopup.openedAt)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Modal Laci</span>
                <span className="font-mono-num font-extrabold text-[#1d5bd6]">
                  {formatRupiah(openedShiftPopup.openingCash)}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={dismissOpenedShiftPopup}
              className="w-full rounded-xl bg-gradient-to-r from-[#1d5bd6] to-[#1549b8] hover:from-[#1749b0] hover:to-[#113ea3] text-white py-3 text-sm font-bold min-h-[44px] shadow-xs transition-colors"
            >
              OK, Mulai Transaksi
            </button>
          </div>
        </div>
      )}

      {/* Printer Not Connected / Not Found Alert Modal */}
      {printerAlert && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="printer-alert-title"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl bg-white/95 border border-red-200/80 shadow-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-xl bg-red-50/85 border border-red-200 text-red-600 flex items-center justify-center shrink-0">
                <Printer className="w-6 h-6" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 id="printer-alert-title" className="text-base font-extrabold text-slate-900">
                  {printerAlert.title}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Periksa koneksi Bluetooth atau jaringan/IP printer LAN Anda sebelum mencetak ulang.
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-red-200/80 bg-red-50/80 p-3.5 space-y-2 max-h-56 overflow-y-auto pos-scroll">
              {printerAlert.messages.map((msg, idx) => (
                <div
                  key={idx}
                  className="flex items-start gap-2 text-xs font-semibold text-red-800 leading-relaxed"
                >
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{msg}</span>
                </div>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setRequestedSettingsTab('printer');
                  setActiveNav('setting');
                  dismissPrinterAlert();
                }}
                className="flex-1 rounded-xl border border-blue-200/70 hover:border-[#1d5bd6] bg-white/65 hover:bg-blue-50/80 py-2.5 px-3 text-xs font-bold text-slate-800 hover:text-[#1d5bd6] min-h-[42px] transition"
              >
                Buka Pengaturan Printer
              </button>
              <button
                type="button"
                onClick={dismissPrinterAlert}
                className="flex-1 rounded-xl bg-red-600/95 hover:bg-red-700 py-2.5 px-3 text-xs font-bold text-white min-h-[42px] transition"
              >
                Mengerti
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Live Incoming Online Order Alert Card */}
      {onlineOrderAlert && (
        <div
          role="alert"
          aria-live="assertive"
          className="fixed bottom-20 md:bottom-5 right-3 left-3 md:left-auto md:right-5 z-[65] md:w-[360px] rounded-2xl bg-white border-2 border-[#1d5bd6] shadow-2xl overflow-hidden"
        >
          <div className="bg-gradient-to-r from-[#1a56d4] to-[#113ea3] text-white px-4 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-extrabold">
              <Bell className="w-4 h-4 text-amber-300 animate-bounce" />
              <span>Order Online Baru Masuk!</span>
            </div>
            <span className="text-[11px] font-mono-num font-bold text-blue-100">
              #{onlineOrderAlert.orderNumber}
            </span>
          </div>
          <div className="p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-extrabold text-slate-900 truncate">
                  {onlineOrderAlert.customerName || 'Pelanggan Online'}
                  {tablesEnabled && onlineOrderAlert.tableName
                    ? ` · ${onlineOrderAlert.tableName}`
                    : ''}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  {onlineOrderAlert.orderType} ·{' '}
                  {onlineOrderAlert.items.reduce((s, it) => s + it.qty, 0)} item
                  {onlineOrderAlert.onlinePaymentChoice
                    ? ` · ${onlineOrderAlert.onlinePaymentChoice}`
                    : ''}
                </p>
              </div>
              <span className="text-sm font-extrabold font-mono-num text-[#1d5bd6] shrink-0">
                {formatRupiah(onlineOrderAlert.total)}
              </span>
            </div>
            {matchingTableBill ? (
              <>
                <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] font-semibold text-amber-900 leading-snug">
                  Meja <span className="font-extrabold">{onlineOrderAlert.tableName || matchingTableBill.tableName}</span>{' '}
                  sudah punya bill aktif{' '}
                  <span className="font-mono-num font-extrabold">#{matchingTableBill.orderNumber}</span>{' '}
                  ({formatRupiah(matchingTableBill.total)}). Pilih gabung atau pisah bill:
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const merged = mergeOnlineOrderIntoTableBill(
                        onlineOrderAlert.id,
                        matchingTableBill.id,
                        onlineOrderAlert,
                        true
                      );
                      if (merged) {
                        setActiveNav('pos');
                      }
                      dismissOnlineOrderAlert();
                    }}
                    className="flex-1 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white py-2.5 px-3 text-xs font-extrabold transition"
                  >
                    Gabung ke Bill Meja
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      loadOrderToDraft(onlineOrderAlert.id);
                      setActiveNav('pos');
                      dismissOnlineOrderAlert();
                    }}
                    className="rounded-xl border border-blue-200 hover:bg-blue-50 text-[#1d5bd6] py-2.5 px-3 text-xs font-bold transition"
                  >
                    Pisah Bill
                  </button>
                  <button
                    type="button"
                    onClick={dismissOnlineOrderAlert}
                    className="rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-600 py-2.5 px-2.5 text-xs font-bold transition"
                  >
                    Tutup
                  </button>
                </div>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    loadOrderToDraft(onlineOrderAlert.id);
                    setActiveNav('pos');
                    dismissOnlineOrderAlert();
                  }}
                  className="flex-1 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white py-2.5 px-3 text-xs font-extrabold transition"
                >
                  Buka Pesanan
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveNav('order');
                    dismissOnlineOrderAlert();
                  }}
                  className="rounded-xl border border-blue-200 hover:bg-blue-50 text-[#1d5bd6] py-2.5 px-3 text-xs font-bold transition"
                >
                  Semua
                </button>
                <button
                  type="button"
                  onClick={dismissOnlineOrderAlert}
                  className="rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-600 py-2.5 px-3 text-xs font-bold transition"
                >
                  Tutup
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Toast Stack */}
      {toasts.length > 0 && (
        <div className="fixed top-4 right-4 z-[60] flex flex-col gap-2 max-w-xs w-full pointer-events-none">
          {toasts.map((t) => {
            const cls =
              t.type === 'error'
                ? 'bg-red-600/90 backdrop-blur-xl border border-red-400/50 text-white'
                : t.type === 'success'
                ? 'bg-emerald-600/90 backdrop-blur-xl border border-emerald-400/50 text-white'
                : 'bg-slate-900/90 backdrop-blur-xl border border-slate-700/60 text-white';
            const Icon =
              t.type === 'error'
                ? AlertCircle
                : t.type === 'success'
                ? CheckCircle2
                : Info;
            return (
              <div
                key={t.id}
                className={`pointer-events-auto rounded-xl px-4 py-3 shadow-lg flex items-center gap-2.5 text-xs font-semibold ${cls}`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{t.text}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

const isCustomerDisplayMode =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('display') === 'customer';

const isKitchenDisplayMode =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('display') === 'kds';

const isBackOfficeRoute =
  typeof window !== 'undefined' &&
  /^\/backoffice(\/|$)/i.test(window.location.pathname || '');

const onlineOrderRoute =
  typeof window !== 'undefined' ? parseOnlineOrderRoute(window.location.pathname) : null;

const customerPortalRoute =
  typeof window !== 'undefined' ? parseCustomerPortalRoute(window.location.pathname) : null;

export default function App() {
  if (customerPortalRoute?.matched) {
    return (
      <CustomerPortalView
        initialSlug={customerPortalRoute.slug}
        initialPhone={customerPortalRoute.phoneQuery}
      />
    );
  }

  if (onlineOrderRoute) {
    return (
      <OnlineOrderView
        slug={onlineOrderRoute.slug}
        initialMeja={onlineOrderRoute.mejaQuery}
      />
    );
  }

  if (isKitchenDisplayMode) {
    return <KitchenDisplayView />;
  }

  if (isCustomerDisplayMode) {
    return <CustomerDisplayView />;
  }

  if (isBackOfficeRoute) {
    return (
      <FirebaseErrorBoundary>
        <POSProvider standaloneBackOffice>
          <BackOfficePortal />
          <UpdateBanner />
          <AppSplash />
        </POSProvider>
      </FirebaseErrorBoundary>
    );
  }

  return (
    <FirebaseErrorBoundary>
      <POSProvider>
        <POSShell />
        <UpdateBanner />
        <AppSplash />
      </POSProvider>
    </FirebaseErrorBoundary>
  );
}
