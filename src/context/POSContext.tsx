import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  isQuotaExceededError,
  signInWithGoogle,
  signOutGoogle,
} from '../firebase';
import {
  ALL_SECTION_IDS,
  buildSectionPayloads,
  deleteExpenseDoc,
  deleteOrderDoc,
  ensureOutletMeta,
  fastFingerprint,
  loadCloudOutletSnapshot,
  OutletSectionId,
  pushExpenseDoc,
  pushOrderDoc,
  pushSectionDoc,
  pushShiftDoc,
  toSafeFirestoreId,
} from '../utils/firebaseSync';
import { evaluateCoupon, normalizeCouponCode } from '../utils/coupon';
import {
  INITIAL_COA,
  INITIAL_INGREDIENTS,
  INITIAL_PRINTER_AREAS,
  INITIAL_PRODUCTS,
  INITIAL_SETTINGS,
  INITIAL_SHIFT_SESSIONS,
  INITIAL_TABLE_AREAS,
  INITIAL_TABLES,
  INITIAL_USERS,
} from '../data/initialData';
import {
  ActivityLog,
  ApprovalRequest,
  ApprovalRequestType,
  AttendanceRecord,
  BusinessType,
  CartItem,
  CartItemModifier,
  COAAccount,
  CommissionType,
  Coupon,
  Customer,
  DailyClosingBook,
  DepositTransaction,
  DiscountType,
  Employee,
  Expense,
  Ingredient,
  NavSection,
  Order,
  OrderPaymentHistoryEntry,
  OrderType,
  PaymentEntry,
  PaymentMethod,
  PaymentStatus,
  PointTransaction,
  POSSettings,
  PrinterArea,
  PrintUnit,
  Product,
  ProductUnitOption,
  PromoApplication,
  PromoRule,
  Shift,
  SpkProductionStatus,
  StockMovement,
  StockMovementType,
  StockOpname,
  StockPurchase,
  TableItem,
  TableTimer,
  TenantPrintJob,
  User,
  ZakatRecord,
} from '../types/pos';
import {
  getBusinessFeatures,
  getDefaultOrderTypeForBusiness,
  normalizeBusinessType,
} from '../utils/businessMode';
import { evaluateShiftLateness, getEffectiveShiftSessions } from '../utils/attendance';
import {
  computeProductSellPrice,
  getUnitBaseSellPrice,
  resolveWholesaleTierPrice,
} from '../utils/pricing';
import { evaluatePromos, syncAutoPromoGiftItems } from '../utils/promoEngine';
import { subscribeBarcodeScans } from '../utils/barcodeScanner';
import {
  getUnitFactorToBase,
  isProductTrackedStock,
  isProductVisibleInPOS,
  roundStock,
} from '../utils/stock';
import {
  createDefaultPercetakanProducts,
  getOrderPaidTotal,
  resolveTieredUnitPrice,
  roundAreaM2,
} from '../utils/printing';
import {
  calcCartItemCommission,
  calcCartLineDiscount,
  formatCustomOrderNumber,
  generateOrderNumber,
  setActiveCurrencyCode,
  uid,
} from '../utils/format';
import {
  flushSyncQueue,
  loadSyncQueue,
  syncExpenseToGAS,
  syncOrderToGAS,
  syncProductsToGAS,
  syncShiftToGAS,
} from '../utils/gasSync';
import {
  canAutoPrintBluetoothDevice,
  getBluetoothPrefs,
} from '../utils/bluetoothPrinter';
import {
  ClientServerConfig,
  ClientServerMode,
  ClientServerPeer,
  ClientServerStatus,
  fetchServerRoomSnapshot,
  getOrCreateClientId,
  isLikelyStaticCloudHost,
  loadClientServerConfig,
  normalizeAuthCode,
  normalizeRoomCode,
  normalizeServerHttpUrl,
  pairClientWithServer,
  parseClientJoinUrl,
  pushRoomStateHttp,
  saveClientServerConfig,
  testClientServerHealth,
  toWebSocketUrl,
} from '../utils/clientServerSync';
import {
  fetchCsRoomFirestore,
  pairCsRoomFirestore,
  publishCsRoomStateFirestore,
  subscribeCsRoomFirestore,
} from '../utils/csFirestoreSync';
import {
  buildEscPosTenantTicket,
  dispatchFullReceiptToPrinterArea,
  groupOrderItemsByPrinterArea,
  sendJobToTenantPrinter,
} from '../utils/tenantPrinter';
import {
  dispatchBytesToSlot,
  dispatchMultipleJobsToSlot,
  dispatchOrderToLabelSlot,
  dispatchOrderToMainSlot,
  isBluetoothModule,
  isNetworkModule,
  isUsbModule,
  resolvePrinterSlotConfig,
} from '../utils/printerDispatcher';
import { buildLabelStickerJobs } from '../utils/labelPrinter';
import {
  ackOnlineOrdersApi,
  ackOnlineOrdersInFirestore,
  consumeLocalPendingOnlineOrders,
  fetchPendingOnlineOrdersApi,
  getDefaultOnlineOrderDomain,
  getEffectiveOutletSlug,
  getOrCreateOnlineOwnerKey,
  IncomingOnlineOrderPayload,
  LEGACY_ONLINE_ORDER_DOMAIN,
  normalizeBaseDomain,
  ONLINE_ORDER_CHANNEL_NAME,
  playOnlineOrderChime,
  PublicStorefrontPayload,
  publishStorefrontApi,
  publishStorefrontToFirestore,
  saveLocalOrderTracking,
  slugifyOutletName,
  updateOnlineOrderStatusApi,
  updateOnlineOrderStatusInFirestore,
} from '../utils/onlineOrder';
import {
  PublicPointReward,
  syncCustomerMembersToPortal,
} from '../utils/customerPortal';

const STORAGE_KEY = 'ezpos_state_v3';
const CLIENT_CACHE_STORAGE_KEY = 'ezpos_client_cache_state_v1';
const LEGACY_STORAGE_KEY_V2 = 'ezpos_state_v2';
const TAB_UNLOCKED_USER_KEY = 'ezpos_tab_unlocked_user_id_v1';
const LAST_ACTIVITY_KEY = 'ezpos_last_activity_at_v1';

function readTabUnlockedUserId(): string | null {
  try {
    return sessionStorage.getItem(TAB_UNLOCKED_USER_KEY) || null;
  } catch {
    return null;
  }
}

function writeTabUnlockedUserId(userId: string | null): void {
  try {
    if (userId) {
      sessionStorage.setItem(TAB_UNLOCKED_USER_KEY, userId);
    } else {
      sessionStorage.removeItem(TAB_UNLOCKED_USER_KEY);
    }
  } catch {
    // ignore sessionStorage unavailable
  }
}

function readSessionLastActivityAt(): number | null {
  try {
    const raw = sessionStorage.getItem(LAST_ACTIVITY_KEY);
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

function writeSessionLastActivityAt(ts: number | null): void {
  try {
    if (ts && ts > 0) {
      sessionStorage.setItem(LAST_ACTIVITY_KEY, String(ts));
    } else {
      sessionStorage.removeItem(LAST_ACTIVITY_KEY);
    }
  } catch {
    // ignore
  }
}

export interface PrintCartSpec {
  printLength?: number;
  printWidth?: number;
  printUnit?: PrintUnit;
  printAreaM2?: number;
  printMaterialName?: string;
  printPricePerM2?: number;
  printTierLabel?: string;
  unitPriceOverride?: number;
  discountType?: DiscountType;
  discountValue?: number;
}

export interface ActiveDraft {
  editingOrderId: string | null;
  editingOrderNumber: string | null;
  orderType: OrderType;
  tableId: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  guestCount: number;
  defaultCommissionEmployeeId?: string;
  discountAmount: number;
  billDiscountType: DiscountType;
  billDiscountValue: number;
  couponCode?: string;
  pointsToRedeem: number;
  selectedPointDiscountRewardId?: string;
  notes: string;
  items: CartItem[];
}

function createEmptyDraft(businessType: BusinessType = 'fnb'): ActiveDraft {
  return {
    editingOrderId: null,
    editingOrderNumber: null,
    orderType: getDefaultOrderTypeForBusiness(businessType),
    tableId: '',
    customerId: undefined,
    customerName: '',
    customerPhone: '',
    guestCount: 1,
    defaultCommissionEmployeeId: undefined,
    discountAmount: 0,
    billDiscountType: 'amount',
    billDiscountValue: 0,
    couponCode: undefined,
    pointsToRedeem: 0,
    selectedPointDiscountRewardId: undefined,
    notes: '',
    items: [],
  };
}

interface PersistedState {
  users: User[];
  products: Product[];
  productsByBusiness?: Partial<Record<BusinessType, Product[]>>;
  ingredients: Ingredient[];
  tableAreas: string[];
  tables: TableItem[];
  orders: Order[];
  shifts: Shift[];
  expenses: Expense[];
  logs: ActivityLog[];
  coa: COAAccount[];
  zakatRecords: ZakatRecord[];
  closingBooks: DailyClosingBook[];
  stockPurchases: StockPurchase[];
  stockOpnames: StockOpname[];
  stockMovements: StockMovement[];
  printerAreas: PrinterArea[];
  tenantPrintJobs: TenantPrintJob[];
  attendanceRecords: AttendanceRecord[];
  approvalRequests: ApprovalRequest[];
  customers: Customer[];
  depositTransactions: DepositTransaction[];
  pointTransactions: PointTransaction[];
  promos: PromoRule[];
  coupons: Coupon[];
  employees: Employee[];
  settings: POSSettings;
  accountSessionActive: boolean;
  currentUserId: string | null;
}

type SharedOutletState = Omit<PersistedState, 'accountSessionActive' | 'currentUserId'>;

function extractSharedOutletState(s: PersistedState): SharedOutletState {
  return {
    users: s.users,
    products: s.products,
    ...(s.productsByBusiness ? { productsByBusiness: s.productsByBusiness } : {}),
    ingredients: s.ingredients,
    tableAreas: s.tableAreas,
    tables: s.tables,
    orders: s.orders,
    shifts: s.shifts,
    expenses: s.expenses,
    logs: s.logs,
    coa: s.coa,
    zakatRecords: s.zakatRecords,
    closingBooks: s.closingBooks,
    stockPurchases: s.stockPurchases,
    stockOpnames: s.stockOpnames,
    stockMovements: s.stockMovements,
    printerAreas: s.printerAreas,
    tenantPrintJobs: s.tenantPrintJobs,
    attendanceRecords: s.attendanceRecords,
    approvalRequests: s.approvalRequests,
    customers: s.customers,
    depositTransactions: s.depositTransactions,
    pointTransactions: s.pointTransactions,
    promos: s.promos,
    coupons: s.coupons,
    employees: s.employees,
    settings: s.settings,
  };
}

function mergeRemoteSharedState(
  prev: PersistedState,
  remote: Partial<SharedOutletState>
): PersistedState {
  const mergedSettings: POSSettings = {
    ...INITIAL_SETTINGS,
    ...(remote.settings || prev.settings),
    mainPrinterDeviceId: prev.settings.mainPrinterDeviceId,
    billPrinterDeviceId: prev.settings.billPrinterDeviceId,
    coPrinterDeviceId: prev.settings.coPrinterDeviceId,
  };
  return {
    ...prev,
    users: Array.isArray(remote.users) && remote.users.length ? remote.users : prev.users,
    products: Array.isArray(remote.products) ? remote.products : prev.products,
    productsByBusiness: remote.productsByBusiness || prev.productsByBusiness,
    ingredients: Array.isArray(remote.ingredients) ? remote.ingredients : prev.ingredients,
    tableAreas:
      Array.isArray(remote.tableAreas) && remote.tableAreas.length
        ? remote.tableAreas
        : prev.tableAreas,
    tables: Array.isArray(remote.tables) ? remote.tables : prev.tables,
    orders: Array.isArray(remote.orders) ? remote.orders : prev.orders,
    shifts: Array.isArray(remote.shifts) ? remote.shifts : prev.shifts,
    expenses: Array.isArray(remote.expenses) ? remote.expenses : prev.expenses,
    logs: Array.isArray(remote.logs) ? remote.logs : prev.logs,
    coa: Array.isArray(remote.coa) ? remote.coa : prev.coa,
    zakatRecords: Array.isArray(remote.zakatRecords) ? remote.zakatRecords : prev.zakatRecords,
    closingBooks: Array.isArray(remote.closingBooks) ? remote.closingBooks : prev.closingBooks,
    stockPurchases: Array.isArray(remote.stockPurchases) ? remote.stockPurchases : prev.stockPurchases,
    stockOpnames: Array.isArray(remote.stockOpnames) ? remote.stockOpnames : prev.stockOpnames,
    stockMovements: Array.isArray(remote.stockMovements) ? remote.stockMovements : prev.stockMovements,
    printerAreas: Array.isArray(remote.printerAreas) ? remote.printerAreas : prev.printerAreas,
    tenantPrintJobs: Array.isArray(remote.tenantPrintJobs) ? remote.tenantPrintJobs : prev.tenantPrintJobs,
    attendanceRecords: Array.isArray(remote.attendanceRecords)
      ? remote.attendanceRecords
      : prev.attendanceRecords,
    approvalRequests: Array.isArray(remote.approvalRequests)
      ? remote.approvalRequests
      : prev.approvalRequests,
    customers: Array.isArray(remote.customers) ? remote.customers : prev.customers,
    depositTransactions: Array.isArray(remote.depositTransactions)
      ? remote.depositTransactions
      : prev.depositTransactions,
    pointTransactions: Array.isArray(remote.pointTransactions)
      ? remote.pointTransactions
      : prev.pointTransactions,
    promos: Array.isArray(remote.promos) ? remote.promos : prev.promos,
    coupons: Array.isArray(remote.coupons) ? remote.coupons : prev.coupons,
    employees: Array.isArray(remote.employees) ? remote.employees : prev.employees,
    settings: mergedSettings,
  };
}

export interface PendingApprovalDraftAction {
  orderId: string;
  orderNumber: string;
  type: ApprovalRequestType;
  actionSummary: string;
  defaultReason?: string;
  targetLineId?: string;
  targetItemName?: string;
  fromQty?: number;
  toQty?: number;
  nextVariantName?: string;
  nextUnitPrice?: number;
  nextModifiers?: CartItemModifier[];
}

interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}

export interface PrinterAlertState {
  title: string;
  messages: string[];
}

function createFreshPersistedState(): PersistedState {
  setActiveCurrencyCode(INITIAL_SETTINGS.currencyCode || 'IDR');
  return {
    users: INITIAL_USERS,
    products: INITIAL_PRODUCTS,
    productsByBusiness: {},
    ingredients: INITIAL_INGREDIENTS,
    tableAreas: INITIAL_TABLE_AREAS,
    tables: INITIAL_TABLES,
    orders: [],
    shifts: [],
    expenses: [],
    logs: [],
    coa: INITIAL_COA,
    zakatRecords: [],
    closingBooks: [],
    stockPurchases: [],
    stockOpnames: [],
    stockMovements: [],
    printerAreas: INITIAL_PRINTER_AREAS,
    tenantPrintJobs: [],
    attendanceRecords: [],
    approvalRequests: [],
    customers: [],
    depositTransactions: [],
    pointTransactions: [],
    promos: [],
    coupons: [],
    employees: [],
    settings: { ...INITIAL_SETTINGS },
    accountSessionActive: false,
    currentUserId: null,
  };
}

function loadPersistedStateFromStorage(
  storageKey: string,
  allowLegacyV2 = false
): PersistedState {
  try {
    const rawPrimary = localStorage.getItem(storageKey);
    const raw =
      rawPrimary || (allowLegacyV2 ? localStorage.getItem(LEGACY_STORAGE_KEY_V2) : null);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      const rawUsers = Array.isArray(parsed.users) ? parsed.users : INITIAL_USERS;
      const hydratedUsers = rawUsers.map((u) => {
        const p: Partial<User['permissions']> = u.permissions || {};
        return {
          ...u,
          permissions: {
            canAccessBackOffice: p.canAccessBackOffice ?? u.role === 'owner',
            canVoidWithoutOtp: p.canVoidWithoutOtp ?? u.role === 'owner',
            canEditSavedOrderWithoutOtp: p.canEditSavedOrderWithoutOtp ?? u.role === 'owner',
            canManageProducts: p.canManageProducts ?? u.role === 'owner',
            canViewReports: p.canViewReports ?? true,
            canManageExpenses: p.canManageExpenses ?? true,
            canGiveDiscount: p.canGiveDiscount ?? true,
            hideOrderTotal: p.hideOrderTotal ?? false,
            canViewBackOfficeLink: p.canViewBackOfficeLink ?? u.role === 'owner',
            attendanceOnly: p.attendanceOnly ?? u.role === 'absensi',
          },
        };
      });
      const mergedSettings: POSSettings = { ...INITIAL_SETTINGS, ...(parsed.settings || {}) };
      if (!mergedSettings.outletSlug?.trim()) {
        mergedSettings.outletSlug = slugifyOutletName(mergedSettings.outletName);
      }
      if (!mergedSettings.onlineOrderOwnerKey?.trim()) {
        mergedSettings.onlineOrderOwnerKey = getOrCreateOnlineOwnerKey();
      }
      if (
        mergedSettings.onlineOrderCustomDomain?.trim().toLowerCase() ===
        LEGACY_ONLINE_ORDER_DOMAIN.toLowerCase()
      ) {
        mergedSettings.onlineOrderCustomDomain = '';
      }
      setActiveCurrencyCode(mergedSettings.currencyCode || 'IDR');
      const loadedTables = Array.isArray(parsed.tables) ? parsed.tables : INITIAL_TABLES;
      const derivedAreas = Array.from(
        new Set([
          ...(Array.isArray(parsed.tableAreas) && parsed.tableAreas.length
            ? parsed.tableAreas
            : INITIAL_TABLE_AREAS),
          ...loadedTables.map((t) => t.area).filter(Boolean),
        ])
      );

      const cleanOrders = Array.isArray(parsed.orders)
        ? parsed.orders.filter((o) => !String(o.id || '').startsWith('ord_seed_'))
        : [];
      const cleanShifts = Array.isArray(parsed.shifts)
        ? parsed.shifts.filter((s) => !String(s.id || '').startsWith('shf_seed_'))
        : [];
      const cleanExpenses = Array.isArray(parsed.expenses)
        ? parsed.expenses.filter((ex) => !String(ex.id || '').startsWith('exp_seed_'))
        : [];
      const cleanLogs = Array.isArray(parsed.logs)
        ? parsed.logs.filter((l) => !String(l.id || '').startsWith('log_seed_'))
        : [];

      const accountSessionActive = Boolean(parsed.accountSessionActive);
      let resolvedUserId: string | null = parsed.currentUserId || null;

      if (accountSessionActive && resolvedUserId) {
        if (mergedSettings.requirePinOnAppClose) {
          const tabUserId = readTabUnlockedUserId();
          const tabUserValid = Boolean(
            tabUserId &&
              hydratedUsers.some(
                (u) =>
                  u.id === tabUserId &&
                  u.active &&
                  u.role !== 'absensi' &&
                  !u.permissions?.attendanceOnly
              )
          );
          resolvedUserId = tabUserValid ? tabUserId : null;
          if (!tabUserValid) {
            writeTabUnlockedUserId(null);
          }
        } else {
          writeTabUnlockedUserId(resolvedUserId);
        }

        const idleMins = Math.max(0, Number(mergedSettings.autoLockIdleMinutes || 0));
        if (resolvedUserId && idleMins > 0) {
          const lastActive = readSessionLastActivityAt();
          if (lastActive && Date.now() - lastActive >= idleMins * 60_000) {
            resolvedUserId = null;
            writeTabUnlockedUserId(null);
          }
        }
      } else {
        writeTabUnlockedUserId(null);
      }

      return {
        users: hydratedUsers,
        products: Array.isArray(parsed.products) ? parsed.products : INITIAL_PRODUCTS,
        productsByBusiness:
          parsed.productsByBusiness && typeof parsed.productsByBusiness === 'object'
            ? parsed.productsByBusiness
            : {},
        ingredients: Array.isArray(parsed.ingredients) ? parsed.ingredients : INITIAL_INGREDIENTS,
        tableAreas: derivedAreas,
        tables: loadedTables,
        orders: cleanOrders,
        shifts: cleanShifts,
        expenses: cleanExpenses,
        logs: cleanLogs,
        coa: Array.isArray(parsed.coa) && parsed.coa.length ? parsed.coa : INITIAL_COA,
        zakatRecords: Array.isArray(parsed.zakatRecords) ? parsed.zakatRecords : [],
        closingBooks: Array.isArray(parsed.closingBooks) ? parsed.closingBooks : [],
        stockPurchases: Array.isArray(parsed.stockPurchases) ? parsed.stockPurchases : [],
        stockOpnames: Array.isArray(parsed.stockOpnames) ? parsed.stockOpnames : [],
        stockMovements: Array.isArray(parsed.stockMovements) ? parsed.stockMovements : [],
        printerAreas: Array.isArray(parsed.printerAreas)
          ? parsed.printerAreas
          : INITIAL_PRINTER_AREAS,
        tenantPrintJobs: Array.isArray(parsed.tenantPrintJobs) ? parsed.tenantPrintJobs : [],
        attendanceRecords: Array.isArray(parsed.attendanceRecords) ? parsed.attendanceRecords : [],
        approvalRequests: Array.isArray(parsed.approvalRequests) ? parsed.approvalRequests : [],
        customers: Array.isArray(parsed.customers) ? parsed.customers : [],
        depositTransactions: Array.isArray(parsed.depositTransactions)
          ? parsed.depositTransactions
          : [],
        pointTransactions: Array.isArray(parsed.pointTransactions) ? parsed.pointTransactions : [],
        promos: Array.isArray(parsed.promos) ? parsed.promos : [],
        coupons: Array.isArray(parsed.coupons) ? parsed.coupons : [],
        employees: Array.isArray(parsed.employees) ? parsed.employees : [],
        settings: mergedSettings,
        accountSessionActive,
        currentUserId: resolvedUserId,
      };
    }
  } catch {
    // ignore corrupted localStorage
  }

  return createFreshPersistedState();
}

function getInitialPersistedState(mode: ClientServerMode = 'standalone'): PersistedState {
  if (mode === 'client') {
    return loadPersistedStateFromStorage(CLIENT_CACHE_STORAGE_KEY, false);
  }
  return loadPersistedStateFromStorage(STORAGE_KEY, true);
}

interface POSContextValue {
  state: PersistedState;
  currentUser: User | null;
  activeShift: Shift | null;
  activeNav: NavSection;
  setActiveNav: (nav: NavSection) => void;
  pendingNavTarget: NavSection | null;
  confirmPendingNav: (saveFirst: boolean) => void;
  cancelPendingNav: () => void;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (v: boolean) => void;
  draft: ActiveDraft;
  draftTotals: {
    subtotal: number;
    itemDiscountTotal: number;
    promoDiscountAmount: number;
    appliedPromos: PromoApplication[];
    couponId?: string;
    couponCode?: string;
    couponDiscountAmount: number;
    couponError?: string;
    billDiscountAmount: number;
    pointsRedeemed: number;
    rewardPointsUsed: number;
    pointDiscountRewardPoints: number;
    pointDiscountRewardLabel?: string;
    pointsDiscountAmount: number;
    discountAmount: number;
    serviceAmount: number;
    taxAmount: number;
    total: number;
  };
  pendingSyncCount: number;
  toasts: ToastMessage[];
  notify: (text: string, type?: ToastMessage['type']) => void;
  printerAlert: PrinterAlertState | null;
  triggerPrinterAlert: (message: string, title?: string) => void;
  dismissPrinterAlert: () => void;
  onlineOrderAlert: Order | null;
  dismissOnlineOrderAlert: () => void;

  // Auth & Registration
  registerOwnerAccount: (params: {
    outletName: string;
    businessType: BusinessType;
    ownerName: string;
    username: string;
    password: string;
    pin: string;
    email?: string;
    phone?: string;
  }) => { ok: boolean; user?: User; error?: string };
  loginWithCredentials: (username: string, password: string) => { ok: boolean; user?: User; error?: string };
  resetUserPassword: (params: {
    username: string;
    pin: string;
    newPassword: string;
  }) => { ok: boolean; error?: string };
  unlockWithPin: (userId: string, pin: string) => { ok: boolean; error?: string };
  changeUserPin: (params: {
    userId: string;
    verifierPin: string;
    newPin: string;
  }) => { ok: boolean; error?: string };
  lockToProfileScreen: () => void;
  logoutAccount: () => void;

  // Cart & Orders
  addToCart: (
    product: Product,
    variantName?: string,
    priceDelta?: number,
    note?: string,
    modifiers?: CartItemModifier[],
    qty?: number,
    commissionEmployeeId?: string,
    printSpec?: PrintCartSpec,
    unitOption?: ProductUnitOption
  ) => void;
  addCustomProductToCart: (
    name: string,
    price: number,
    qty: number,
    note?: string,
    printSpec?: PrintCartSpec
  ) => void;
  togglePointRewardInCart: (rewardId: string) => void;
  togglePointDiscountReward: (rewardId: string) => void;
  updateCartQty: (lineId: string, delta: number) => void;
  setCartItemQty: (lineId: string, nextQty: number) => void;
  removeCartItem: (lineId: string) => void;
  updateCartItemNote: (lineId: string, note: string) => void;
  updateCartItemDiscount: (lineId: string, discountType: DiscountType, discountValue: number) => void;
  updateCartItemNegotiatedPrice: (lineId: string, nextPrice: number | null) => void;
  updateCartItemUnit: (lineId: string, unitId: string | null) => void;
  updateCartItemVariant: (lineId: string, variantName: string, priceDelta: number) => void;
  updateCartItemModifiers: (lineId: string, modifiers: CartItemModifier[]) => void;
  setCartItemCommissionEmployee: (lineId: string, employeeId: string | null) => void;
  setDraftDefaultCommissionEmployee: (employeeId: string | null) => void;
  setDraftMeta: (patch: Partial<Omit<ActiveDraft, 'items'>>) => void;
  selectDraftCustomer: (customerId: string | null) => void;
  clearDraft: () => void;
  saveDraftAsOpenOrder: () => Order | null;
  loadOrderToDraft: (orderId: string) => void;
  buildPreviewOrder: () => Order;
  completePayment: (params: {
    paymentMethod: PaymentMethod;
    payments: PaymentEntry[];
    cashReceived?: number;
    changeAmount?: number;
    pointsToRedeem?: number;
  }) => Order;
  recordDpOrUnpaidOrder: (params: {
    paymentMethod?: PaymentMethod;
    payments: PaymentEntry[];
    cashReceived?: number;
    changeAmount?: number;
    pointsToRedeem?: number;
    spkDeadline?: string;
    spkOperator?: string;
    spkNotes?: string;
  }) => Order | null;
  addOrderInstallmentPayment: (params: {
    orderId: string;
    paymentMethod: PaymentMethod;
    payments: PaymentEntry[];
    cashReceived?: number;
    changeAmount?: number;
    note?: string;
  }) => Order | null;
  updateOrderSpk: (
    orderId: string,
    patch: {
      spkStatus?: SpkProductionStatus;
      spkDeadline?: string;
      spkOperator?: string;
      spkNotes?: string;
    }
  ) => void;
  mergeOpenOrders: (orderIds: string[]) => Order | null;
  mergeOnlineOrderIntoTableBill: (
    onlineOrderId: string,
    targetOrderId?: string,
    fallbackOnlineOrder?: Order | null,
    loadIntoDraft?: boolean
  ) => Order | null;
  splitBillPay: (params: {
    selectedLines: { lineId: string; qty: number }[];
    paymentMethod: PaymentMethod;
    payments: PaymentEntry[];
    cashReceived?: number;
    changeAmount?: number;
  }) => { paidOrder: Order; remainingOrder: Order | null };
  voidOrder: (orderId: string, reason: string) => void;

  // Account-Based PIN Authorization Control
  canVoidOrders: boolean;
  canEditSavedBills: boolean;
  pendingApprovalCount: number;
  pendingApprovalPrompt: PendingApprovalDraftAction | null;
  authorizePinAction: (
    authorizerUserId: string,
    pin: string,
    reason?: string
  ) => { ok: boolean; error?: string };
  submitApprovalPrompt: (reason: string) => void;
  cancelApprovalPrompt: () => void;
  approveApprovalRequest: (requestId: string) => void;
  rejectApprovalRequest: (requestId: string, note?: string) => void;
  clearResolvedApprovalRequests: () => void;

  // Customers, Deposit & Points
  upsertCustomer: (data: {
    id?: string;
    name: string;
    phone: string;
    email?: string;
    notes?: string;
  }) => Customer | null;
  deleteCustomer: (id: string) => void;
  topUpCustomerDeposit: (params: {
    customerId: string;
    amount: number;
    paymentMethod: Exclude<PaymentMethod, 'Split Payment' | 'Deposit'>;
    accountId: string;
    note?: string;
  }) => DepositTransaction | null;
  adjustCustomerPoints: (customerId: string, delta: number, note?: string) => void;

  // Promos
  upsertPromo: (promo: PromoRule) => void;
  deletePromo: (id: string) => void;
  togglePromoActive: (id: string) => void;

  // Coupons / Vouchers
  upsertCoupon: (coupon: Coupon) => void;
  deleteCoupon: (id: string) => void;
  toggleCouponActive: (id: string) => void;
  applyCouponToDraft: (rawCode: string) => { ok: boolean; message: string };
  removeCouponFromDraft: () => void;

  // Employees & Product Commissions
  upsertEmployee: (employee: Employee) => void;
  deleteEmployee: (id: string) => void;
  toggleEmployeeActive: (id: string) => void;
  updateProductCommission: (
    productId: string,
    patch: { commissionEnabled: boolean; commissionType: CommissionType; commissionValue: number }
  ) => void;
  bulkUpdateProductCommission: (
    productIds: string[],
    patch: { commissionEnabled: boolean; commissionType: CommissionType; commissionValue: number }
  ) => void;

  // Shift & Attendance
  openedShiftPopup: Shift | null;
  dismissOpenedShiftPopup: () => void;
  openShift: (openingCash: number, cashierId?: string) => Shift;
  closeShift: (actualCash: number, notes?: string) => Shift | null;
  clockInCashier: (
    userId: string,
    notesOrOptions?:
      | string
      | {
          notes?: string;
          shiftSessionId?: string;
          photoDataUrl?: string;
        }
  ) => AttendanceRecord | null;
  clockOutCashier: (
    userId: string,
    notesOrOptions?:
      | string
      | {
          notes?: string;
          photoDataUrl?: string;
        }
  ) => AttendanceRecord | null;
  getUserTodayAttendance: (userId: string) => AttendanceRecord | undefined;

  // Expenses
  addExpense: (data: {
    category: Expense['category'];
    description: string;
    amount: number;
    accountId: string;
  }) => Expense;
  deleteExpense: (id: string) => void;

  // Tables & Areas
  moveTableOrder: (fromTableId: string, toTableId: string) => boolean;
  assignOrderToTable: (orderId: string, toTableId: string) => boolean;
  upsertTable: (
    table: Omit<TableItem, 'id' | 'status' | 'activeOrderId'> & { id?: string }
  ) => TableItem | null;
  deleteTable: (id: string) => boolean;
  addTableArea: (name: string) => boolean;
  deleteTableArea: (name: string) => boolean;
  startTableTimer: (
    tableId: string,
    params: { mode: TableTimer['mode']; durationMinutes: number; hourlyRate?: number }
  ) => boolean;
  extendTableTimer: (tableId: string, addMinutes: number) => boolean;
  stopTableTimer: (tableId: string) => boolean;

  // Closing Book
  recordClosingBook: (
    entry: Omit<DailyClosingBook, 'id' | 'closedAt' | 'closedBy'>
  ) => DailyClosingBook;
  deleteClosingBook: (id: string) => void;

  // Navigation Helper for Settings & Back Office Sub-Tabs
  requestedSettingsTab: string | null;
  setRequestedSettingsTab: (tab: string | null) => void;
  requestedBackOfficeTab: string | null;
  setRequestedBackOfficeTab: (tab: string | null) => void;

  // Back Office & Settings
  upsertProduct: (product: Product) => void;
  loadPercetakanSampleProducts: () => void;
  separateNonPercetakanProducts: () => void;
  deleteProduct: (id: string) => void;
  deleteProducts: (ids: string[]) => void;
  setProductsAvailable: (ids: string[], available: boolean) => void;
  toggleProductFavorite: (id: string) => void;
  toggleProductAvailable: (id: string) => void;
  upsertIngredient: (ing: Ingredient) => void;
  addStockPurchase: (p: Omit<StockPurchase, 'id' | 'createdAt' | 'createdBy'>) => void;
  performStockOpname: (op: Omit<StockOpname, 'id' | 'createdAt' | 'createdBy' | 'diff'>) => void;
  addStockMovement: (input: {
    targetType: 'product' | 'ingredient';
    targetId: string;
    movementType: 'in' | 'out' | 'opname';
    qty: number;
    unitId?: string;
    reference?: string;
    note?: string;
  }) => void;
  adjustCOABalance: (accountId: string, amount: number, note: string) => void;
  recordZakatPayment: (baseProfit: number, accountId: string, note: string) => void;
  upsertUser: (user: User) => void;
  deleteUser: (id: string) => void;
  updateSettings: (patch: Partial<POSSettings>) => void;
  buildPublicStorefrontSnapshot: () => PublicStorefrontPayload;
  syncAllPendingToGAS: () => Promise<void>;
  resetDemoData: () => void;
  importFullBackup: (jsonText: string) => boolean;
  exportFullBackup: () => string;

  // Tenant / Printer Areas (LAN, WiFi, Bluetooth, Browser)
  upsertPrinterArea: (area: PrinterArea) => void;
  deletePrinterArea: (id: string) => void;
  assignProductsToPrinterArea: (productIds: string[], printerAreaId: string) => void;
  assignProductsToPrinterAreas: (
    productIds: string[],
    printerAreaIds: string[],
    mode?: 'auto' | 'none' | 'custom'
  ) => void;
  assignProductsToKdsStations: (
    productIds: string[],
    stationIds: string[],
    mode?: 'all' | 'none' | 'custom'
  ) => void;
  assignProductsPrintLabel: (productIds: string[], enabled: boolean) => void;
  dispatchOrderToTenants: (order: Order, onlyNewItems?: boolean) => Promise<TenantPrintJob[]>;
  reprintTenantJob: (jobId: string) => Promise<void>;
  clearTenantPrintJobs: () => void;

  // Client-Server Multi-Device Real-Time Sync
  clientServerConfig: ClientServerConfig;
  clientServerStatus: ClientServerStatus;
  updateClientServerConfig: (patch: Partial<ClientServerConfig>) => void;
  connectAsClient: (params: {
    serverUrl: string;
    roomCode?: string;
    authCode: string;
    deviceName?: string;
  }) => Promise<{ ok: boolean; message: string }>;
  pushStateToServer: () => void;
  pullStateFromServer: () => Promise<void>;

  // Google Cloud Sync (Firebase Auth + Firestore)
  firebaseUser: FirebaseUser | null;
  firebaseAuthReady: boolean;
  cloudSyncStatus: 'disconnected' | 'connecting' | 'syncing' | 'synced' | 'error';
  cloudSyncError: string | null;
  cloudLastSyncedAt: string | null;
  signInCloudGoogle: () => Promise<{ ok: boolean; error?: string }>;
  signOutCloudGoogle: () => Promise<void>;
  syncNowToCloud: () => Promise<void>;
  enterBackOfficeCloudSession: (displayName?: string | null, email?: string | null) => void;
}

const POSContext = createContext<POSContextValue | null>(null);

export const POSProvider: React.FC<{
  children: React.ReactNode;
  standaloneBackOffice?: boolean;
}> = ({ children, standaloneBackOffice = false }) => {
  const clientIdRef = useRef<string>(getOrCreateClientId());
  const [clientServerConfig, setClientServerConfig] = useState<ClientServerConfig>(() =>
    loadClientServerConfig()
  );
  const clientServerModeRef = useRef<ClientServerMode>(clientServerConfig.mode);
  clientServerModeRef.current = clientServerConfig.mode;
  const clientHasSyncedOnceRef = useRef<boolean>(false);

  const [state, setState] = useState<PersistedState>(() =>
    getInitialPersistedState(clientServerConfig.mode)
  );
  const [activeNav, _setActiveNav] = useState<NavSection>(
    standaloneBackOffice ? 'backoffice' : 'pos'
  );
  const [pendingNavTarget, setPendingNavTarget] = useState<NavSection | null>(null);
  const [openedShiftPopup, setOpenedShiftPopup] = useState<Shift | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(true);
  const [requestedSettingsTab, setRequestedSettingsTab] = useState<string | null>(null);
  const [requestedBackOfficeTab, setRequestedBackOfficeTab] = useState<string | null>(null);
  const [draft, setDraft] = useState<ActiveDraft>(() =>
    createEmptyDraft(state.settings.businessType || 'fnb')
  );
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(() => loadSyncQueue().length);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [printerAlert, setPrinterAlert] = useState<PrinterAlertState | null>(null);
  const [onlineOrderAlert, setOnlineOrderAlert] = useState<Order | null>(null);
  const seenOnlineOrderIdsRef = useRef<Set<string>>(new Set());
  const dismissOnlineOrderAlert = useCallback(() => setOnlineOrderAlert(null), []);

  // Pending Approval Request Prompt (when kasir without delete permission reduces/removes saved bill lines)
  const [pendingApprovalPrompt, setPendingApprovalPrompt] =
    useState<PendingApprovalDraftAction | null>(null);

  // Client-Server Multi-Device Sync State
  const [clientServerStatus, setClientServerStatus] = useState<ClientServerStatus>(() => ({
    connectionState: clientServerConfig.mode === 'standalone' ? 'standalone' : 'connecting',
    revision: 0,
    lastSyncedAt: null,
    peers: [],
    error: null,
    clientId: clientIdRef.current,
  }));
  const wsRef = useRef<WebSocket | null>(null);
  const lastBroadcastJsonRef = useRef<string>('');
  const stateRef = useRef<PersistedState>(state);
  stateRef.current = state;
  const lastActivityAtRef = useRef<number>(readSessionLastActivityAt() || Date.now());
  const prevIdleMinsRef = useRef<number>(Math.max(0, Number(state.settings.autoLockIdleMinutes || 0)));
  const prevRequirePinOnCloseRef = useRef<boolean>(Boolean(state.settings.requirePinOnAppClose));

  // Google Cloud Sync State (Firebase Auth + Firestore)
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [firebaseAuthReady, setFirebaseAuthReady] = useState(false);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<
    'disconnected' | 'connecting' | 'syncing' | 'synced' | 'error'
  >('disconnected');
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const [cloudLastSyncedAt, setCloudLastSyncedAt] = useState<string | null>(null);
  const cloudReadyForWritesRef = useRef<boolean>(false);
  const cloudOutletMetaExistsRef = useRef<boolean>(false);
  const cloudRevisionRef = useRef<number>(0);
  const cloudPushedSectionsRef = useRef<Partial<Record<OutletSectionId, string>>>({});
  const cloudKnownSectionsRef = useRef<Set<OutletSectionId>>(new Set());
  const cloudPushedOrdersRef = useRef<Map<string, string>>(new Map());
  const cloudPushedShiftsRef = useRef<Map<string, string>>(new Map());
  const cloudPushedExpensesRef = useRef<Map<string, string>>(new Map());
  const cloudSyncInFlightRef = useRef<boolean>(false);
  const cloudDebounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressNextCloudPushRef = useRef<boolean>(false);
  const flushCloudDiffRef = useRef<((uid: string, forceMeta?: boolean) => Promise<void>) | null>(null);
  const clientServerTransportRef = useRef<'ws' | 'cloud'>('ws');
  const cloudCsPushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const markUserActivity = useCallback(() => {
    const now = Date.now();
    lastActivityAtRef.current = now;
    writeSessionLastActivityAt(now);
  }, []);

  // Sync active currency formatter whenever setting changes
  useEffect(() => {
    setActiveCurrencyCode(state.settings.currencyCode || 'IDR');
  }, [state.settings.currencyCode]);

  // Persist state automatically to mode-isolated localStorage key
  useEffect(() => {
    try {
      const targetKey =
        clientServerConfig.mode === 'client' ? CLIENT_CACHE_STORAGE_KEY : STORAGE_KEY;
      localStorage.setItem(targetKey, JSON.stringify(state));
    } catch {
      // ignore storage overflow
    }
  }, [state, clientServerConfig.mode]);

  const sharedStateJson = useMemo(
    () => JSON.stringify(extractSharedOutletState(state)),
    [state]
  );

  // WebSocket Client-Server multi-device lifecycle (with automatic Firebase Cloud fallback on static hosts like Vercel)
  useEffect(() => {
    if (clientServerConfig.mode === 'standalone') {
      clientServerTransportRef.current = 'ws';
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
        wsRef.current = null;
      }
      setClientServerStatus({
        connectionState: 'standalone',
        revision: 0,
        lastSyncedAt: null,
        peers: [],
        error: null,
        clientId: clientIdRef.current,
        transport: 'ws',
      });
      return;
    }

    let disposed = false;
    let authRejected = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
    let cloudUnsubscribe: (() => void) | null = null;

    const activateCloudTransport = () => {
      if (disposed) return;
      clientServerTransportRef.current = 'cloud';
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
        wsRef.current = null;
      }

      const activeRole: 'server' | 'client' =
        clientServerConfig.mode === 'server' ? 'server' : 'client';
      const roomCode = normalizeRoomCode(clientServerConfig.roomCode);
      const authCode = normalizeAuthCode(clientServerConfig.authCode);

      setClientServerStatus((prev) => ({
        ...prev,
        connectionState: 'connecting',
        error: null,
        transport: 'cloud',
      }));

      const seedServerIfNeeded = () => {
        if (activeRole !== 'server') return;
        const shared = extractSharedOutletState(stateRef.current);
        lastBroadcastJsonRef.current = JSON.stringify(shared);
        void publishCsRoomStateFirestore({
          roomCode,
          authCode,
          clientId: clientIdRef.current,
          deviceName: clientServerConfig.deviceName || 'Kasir Utama',
          role: 'server',
          sharedState: shared as unknown as Record<string, unknown>,
        }).then((pubRes) => {
          if (disposed) return;
          if (!pubRes.ok) {
            setClientServerStatus((prev) => ({
              ...prev,
              connectionState: 'error',
              error: pubRes.error || 'Gagal mengaktifkan room Cloud.',
              transport: 'cloud',
            }));
            return;
          }
          setClientServerStatus((prev) => ({
            ...prev,
            connectionState: 'connected',
            revision: pubRes.revision ?? prev.revision,
            peers: pubRes.peers ?? prev.peers,
            lastSyncedAt: new Date().toISOString(),
            error: null,
            transport: 'cloud',
          }));
        });
      };

      if (activeRole === 'server') {
        seedServerIfNeeded();
      }

      cloudUnsubscribe = subscribeCsRoomFirestore({
        roomCode,
        authCode,
        onData: (snap) => {
          if (disposed || clientServerModeRef.current === 'standalone') return;
          const isSelfEcho = snap.senderClientId === clientIdRef.current;
          const hasRemotePayload =
            snap.sharedState && Object.keys(snap.sharedState).length > 0;
          if (!isSelfEcho && hasRemotePayload) {
            clientHasSyncedOnceRef.current = true;
            setState((prev) => {
              if (clientServerModeRef.current === 'standalone') return prev;
              const next = mergeRemoteSharedState(
                prev,
                snap.sharedState as Partial<SharedOutletState>
              );
              if (clientServerModeRef.current === 'client' && !prev.accountSessionActive) {
                next.accountSessionActive = true;
              }
              lastBroadcastJsonRef.current = JSON.stringify(extractSharedOutletState(next));
              return next;
            });
          } else if (activeRole === 'client' && hasRemotePayload) {
            clientHasSyncedOnceRef.current = true;
          }
          setClientServerStatus({
            connectionState: 'connected',
            revision: snap.revision,
            peers: snap.peers,
            lastSyncedAt: snap.updatedAtIso,
            error: null,
            clientId: clientIdRef.current,
            transport: 'cloud',
          });
        },
        onMissing: () => {
          if (disposed) return;
          if (activeRole === 'server') {
            seedServerIfNeeded();
          } else {
            setClientServerStatus((prev) => ({
              ...prev,
              connectionState: 'error',
              error:
                'Room belum aktif. Pastikan kasir utama sudah mengaktifkan Mode Server dengan Kode Room & Kode Autentikasi yang sama.',
              transport: 'cloud',
            }));
          }
        },
        onError: (err) => {
          if (disposed) return;
          setClientServerStatus((prev) => ({
            ...prev,
            connectionState: 'error',
            error: err.message || 'Gagal terhubung ke Cloud Room.',
            transport: 'cloud',
          }));
        },
      });
    };

    const connectWs = (isReconnect = false) => {
      if (disposed || authRejected || clientServerTransportRef.current === 'cloud') return;
      setClientServerStatus((prev) => ({
        ...prev,
        connectionState: isReconnect ? 'reconnecting' : 'connecting',
        error: null,
        transport: 'ws',
      }));

      let ws: WebSocket;
      try {
        ws = new WebSocket(toWebSocketUrl(clientServerConfig.serverUrl));
      } catch (err) {
        setClientServerStatus((prev) => ({
          ...prev,
          connectionState: 'error',
          error: err instanceof Error ? err.message : 'URL WebSocket server tidak valid.',
        }));
        return;
      }
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) {
          ws.close();
          return;
        }
        clientServerTransportRef.current = 'ws';
        const shared = extractSharedOutletState(stateRef.current);
        lastBroadcastJsonRef.current = JSON.stringify(shared);
        ws.send(
          JSON.stringify({
            type: 'join',
            roomCode: normalizeRoomCode(clientServerConfig.roomCode),
            authCode: normalizeAuthCode(clientServerConfig.authCode),
            role: clientServerConfig.mode,
            deviceName: clientServerConfig.deviceName,
            clientId: clientIdRef.current,
            sharedState: clientServerConfig.mode === 'server' ? shared : undefined,
          })
        );
        heartbeatTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 20000);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            type: string;
            message?: string;
            revision?: number;
            senderClientId?: string;
            sharedState?: Partial<SharedOutletState> | null;
            peers?: ClientServerPeer[];
            updatedAt?: string;
          };

          if (msg.type === 'auth_error') {
            authRejected = true;
            setClientServerStatus((prev) => ({
              ...prev,
              connectionState: 'error',
              error: msg.message || 'Kode Autentikasi Server tidak cocok.',
              transport: 'ws',
            }));
            return;
          }

          if (clientServerModeRef.current === 'standalone') {
            return;
          }

          if (msg.type === 'init') {
            if (msg.sharedState) {
              clientHasSyncedOnceRef.current = true;
              setState((prev) => {
                if (clientServerModeRef.current === 'standalone') return prev;
                const next = mergeRemoteSharedState(prev, msg.sharedState!);
                if (clientServerModeRef.current === 'client' && !prev.accountSessionActive) {
                  next.accountSessionActive = true;
                }
                lastBroadcastJsonRef.current = JSON.stringify(extractSharedOutletState(next));
                return next;
              });
            }
            setClientServerStatus((prev) => ({
              ...prev,
              connectionState: 'connected',
              revision: msg.revision ?? prev.revision,
              peers: msg.peers ?? prev.peers,
              lastSyncedAt: new Date().toISOString(),
              error: null,
              transport: 'ws',
            }));
            return;
          }

          if (msg.type === 'state:sync') {
            if (msg.senderClientId && msg.senderClientId === clientIdRef.current) {
              return;
            }
            if (msg.sharedState) {
              clientHasSyncedOnceRef.current = true;
              setState((prev) => {
                if (clientServerModeRef.current === 'standalone') return prev;
                const next = mergeRemoteSharedState(prev, msg.sharedState!);
                if (clientServerModeRef.current === 'client' && !prev.accountSessionActive) {
                  next.accountSessionActive = true;
                }
                lastBroadcastJsonRef.current = JSON.stringify(extractSharedOutletState(next));
                return next;
              });
              setClientServerStatus((prev) => ({
                ...prev,
                connectionState: 'connected',
                revision: msg.revision ?? prev.revision,
                lastSyncedAt: msg.updatedAt || new Date().toISOString(),
                error: null,
                transport: 'ws',
              }));
            }
            return;
          }

          if (msg.type === 'presence:update') {
            setClientServerStatus((prev) => ({
              ...prev,
              connectionState: 'connected',
              peers: msg.peers ?? prev.peers,
              transport: 'ws',
            }));
            return;
          }

          if (msg.type === 'ack') {
            setClientServerStatus((prev) => ({
              ...prev,
              connectionState: 'connected',
              revision: msg.revision ?? prev.revision,
              lastSyncedAt: new Date().toISOString(),
              error: null,
              transport: 'ws',
            }));
          }
        } catch {
          // ignore malformed incoming packets
        }
      };

      ws.onerror = () => {
        if (disposed || clientServerTransportRef.current === 'cloud') return;
        setClientServerStatus((prev) => ({
          ...prev,
          connectionState: 'error',
          error:
            prev.error ||
            'Gagal terhubung ke server multi-perangkat. Pastikan Server aktif & alamat URL benar.',
          transport: 'ws',
        }));
      };

      ws.onclose = (ev) => {
        if (heartbeatTimer) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        if (disposed || clientServerTransportRef.current === 'cloud') return;
        if (ev.code === 4001 || authRejected) {
          authRejected = true;
          return;
        }
        setClientServerStatus((prev) => ({
          ...prev,
          connectionState: 'reconnecting',
        }));
        reconnectTimer = setTimeout(() => connectWs(true), 2500);
      };
    };

    const startTransport = async () => {
      if (isLikelyStaticCloudHost(clientServerConfig.serverUrl)) {
        activateCloudTransport();
        return;
      }
      const probe = await testClientServerHealth(clientServerConfig.serverUrl);
      if (disposed) return;
      if (probe.isStaticHost) {
        activateCloudTransport();
        return;
      }
      clientServerTransportRef.current = 'ws';
      connectWs(false);
    };

    void startTransport();

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      if (cloudUnsubscribe) {
        try {
          cloudUnsubscribe();
        } catch {
          // ignore
        }
        cloudUnsubscribe = null;
      }
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
        wsRef.current = null;
      }
    };
  }, [
    clientServerConfig.mode,
    clientServerConfig.serverUrl,
    clientServerConfig.roomCode,
    clientServerConfig.authCode,
    clientServerConfig.deviceName,
  ]);

  // Broadcast local shared-state changes to Server/Clients (WebSocket on LAN or Firestore /cs_rooms on Vercel)
  useEffect(() => {
    if (clientServerConfig.mode === 'standalone') return;
    if (clientServerConfig.mode === 'client' && !clientHasSyncedOnceRef.current) return;
    if (sharedStateJson === lastBroadcastJsonRef.current) return;

    const useCloudRelay =
      clientServerTransportRef.current === 'cloud' ||
      isLikelyStaticCloudHost(clientServerConfig.serverUrl);

    if (useCloudRelay) {
      if (cloudCsPushTimerRef.current) {
        clearTimeout(cloudCsPushTimerRef.current);
      }
      cloudCsPushTimerRef.current = setTimeout(() => {
        if (sharedStateJson === lastBroadcastJsonRef.current) return;
        lastBroadcastJsonRef.current = sharedStateJson;
        const payloadObj = JSON.parse(sharedStateJson) as Record<string, unknown>;
        void publishCsRoomStateFirestore({
          roomCode: clientServerConfig.roomCode,
          authCode: clientServerConfig.authCode,
          clientId: clientIdRef.current,
          deviceName: clientServerConfig.deviceName || 'Perangkat POS',
          role: clientServerConfig.mode === 'server' ? 'server' : 'client',
          sharedState: payloadObj,
        });
      }, 450);
      return;
    }

    lastBroadcastJsonRef.current = sharedStateJson;
    const payloadObj = JSON.parse(sharedStateJson) as Record<string, unknown>;
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: 'state:update',
          roomCode: normalizeRoomCode(clientServerConfig.roomCode),
          clientId: clientIdRef.current,
          sharedState: payloadObj,
        })
      );
    } else {
      void pushRoomStateHttp(
        clientServerConfig.serverUrl,
        clientServerConfig.roomCode,
        clientIdRef.current,
        payloadObj,
        clientServerConfig.authCode,
        clientServerConfig.mode === 'server' ? 'server' : 'client'
      );
    }
  }, [
    sharedStateJson,
    clientServerConfig.mode,
    clientServerConfig.roomCode,
    clientServerConfig.serverUrl,
    clientServerConfig.authCode,
    clientServerConfig.deviceName,
  ]);

  const notify = useCallback((text: string, type: ToastMessage['type'] = 'info') => {
    const id = uid('tst');
    setToasts((prev) => [...prev, { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3500);
  }, []);

  const triggerPrinterAlert = useCallback(
    (message: string, title = 'Printer Belum Terhubung / Tidak Ditemukan') => {
      const clean = message.trim();
      if (!clean) return;
      setPrinterAlert((prev) => {
        if (!prev) {
          return { title, messages: [clean] };
        }
        if (prev.messages.includes(clean)) return prev;
        return {
          title: prev.title || title,
          messages: [...prev.messages, clean],
        };
      });
    },
    []
  );

  const dismissPrinterAlert = useCallback(() => {
    setPrinterAlert(null);
  }, []);

  // Keep sessionStorage tab-unlock and idle timer aligned when settings sync or change
  useEffect(() => {
    const reqPinOnClose = Boolean(state.settings.requirePinOnAppClose);
    if (!prevRequirePinOnCloseRef.current && reqPinOnClose) {
      if (state.accountSessionActive && state.currentUserId) {
        writeTabUnlockedUserId(state.currentUserId);
      }
    }
    prevRequirePinOnCloseRef.current = reqPinOnClose;

    const currentIdleMins = Math.max(0, Number(state.settings.autoLockIdleMinutes || 0));
    if (prevIdleMinsRef.current <= 0 && currentIdleMins > 0 && state.currentUserId) {
      markUserActivity();
    }
    prevIdleMinsRef.current = currentIdleMins;
  }, [
    state.settings.requirePinOnAppClose,
    state.settings.autoLockIdleMinutes,
    state.accountSessionActive,
    state.currentUserId,
    markUserActivity,
  ]);

  // Auto-lock to PIN profile screen after prolonged inactivity or screen sleep
  useEffect(() => {
    const idleMinutes = Math.max(0, Number(state.settings.autoLockIdleMinutes || 0));
    if (!state.accountSessionActive || !state.currentUserId || idleMinutes <= 0) {
      return;
    }

    const idleLimitMs = idleMinutes * 60_000;
    let lastThrottleWriteAt = 0;

    const formatIdleLabel = (mins: number) => {
      if (mins >= 60 && mins % 60 === 0) {
        return `${mins / 60} jam`;
      }
      return `${mins} menit`;
    };

    const lockIfTimedOut = (): boolean => {
      const cur = stateRef.current;
      if (!cur.accountSessionActive || !cur.currentUserId) return false;
      const elapsed = Date.now() - lastActivityAtRef.current;
      if (elapsed >= idleLimitMs) {
        writeTabUnlockedUserId(null);
        setState((prev) => ({
          ...prev,
          accountSessionActive: true,
          currentUserId: null,
        }));
        notify(
          `Layar dikunci otomatis setelah ${formatIdleLabel(idleMinutes)} tanpa aktivitas. Masukkan PIN user untuk lanjut.`,
          'info'
        );
        return true;
      }
      return false;
    };

    if (lockIfTimedOut()) return;

    const handleActivity = () => {
      const now = Date.now();
      if (now - lastThrottleWriteAt < 4000) return;
      lastThrottleWriteAt = now;
      if (lockIfTimedOut()) return;
      lastActivityAtRef.current = now;
      writeSessionLastActivityAt(now);
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'hidden') return;
      lockIfTimedOut();
    };

    const activityEvents: Array<keyof WindowEventMap> = [
      'pointerdown',
      'keydown',
      'touchstart',
      'wheel',
      'scroll',
    ];
    activityEvents.forEach((evt) => {
      window.addEventListener(evt, handleActivity, { passive: true, capture: true });
    });
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    const checkTimer = window.setInterval(() => {
      lockIfTimedOut();
    }, 15000);

    return () => {
      activityEvents.forEach((evt) => {
        window.removeEventListener(evt, handleActivity, true);
      });
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.clearInterval(checkTimer);
    };
  }, [
    state.accountSessionActive,
    state.currentUserId,
    state.settings.autoLockIdleMinutes,
    notify,
  ]);

  const currentUser = useMemo(
    () => state.users.find((u) => u.id === state.currentUserId && u.active) || null,
    [state.users, state.currentUserId]
  );

  const activeShift = useMemo(
    () =>
      currentUser
        ? state.shifts.find((s) => s.status === 'open' && s.cashierId === currentUser.id) || null
        : null,
    [state.shifts, currentUser]
  );

  const appendLog = useCallback(
    (
      action: string,
      detail: string,
      category: ActivityLog['category'],
      userOverride?: User | null
    ) => {
      const actor = userOverride || currentUser;
      const entry: ActivityLog = {
        id: uid('log'),
        timestamp: new Date().toISOString(),
        userId: actor?.id || 'system',
        userName: actor?.name || 'System',
        action,
        detail,
        category,
      };
      setState((prev) => ({
        ...prev,
        logs: [entry, ...prev.logs].slice(0, 500),
      }));
    },
    [currentUser]
  );

  const canVoidOrders = Boolean(
    currentUser?.role === 'owner' || currentUser?.permissions.canVoidWithoutOtp
  );
  const canEditSavedBills = Boolean(
    currentUser?.role === 'owner' || currentUser?.permissions.canEditSavedOrderWithoutOtp
  );
  const pendingApprovalCount = useMemo(
    () => state.approvalRequests.filter((r) => r.status === 'pending').length,
    [state.approvalRequests]
  );

  const draftTotals = useMemo(() => {
    const subtotal = draft.items.reduce((acc, it) => acc + it.unitPrice * it.qty, 0);
    const itemDiscountTotal = draft.items.reduce((acc, it) => acc + calcCartLineDiscount(it), 0);
    const promoEval = evaluatePromos(draft.items, state.products, state.promos);
    const promoDiscountAmount = Math.min(
      Math.max(0, subtotal - itemDiscountTotal),
      promoEval.promoDiscountAmount
    );
    const afterItemAndPromo = Math.max(0, subtotal - itemDiscountTotal - promoDiscountAmount);
    const activeCouponObj = draft.couponCode
      ? state.coupons.find((c) => normalizeCouponCode(c.code) === normalizeCouponCode(draft.couponCode || ''))
      : undefined;
    const couponEval = draft.couponCode
      ? evaluateCoupon(activeCouponObj, afterItemAndPromo, {
          channel: 'pos',
          ignoreUsageLimit: Boolean(
            draft.editingOrderId &&
              state.orders.some(
                (o) =>
                  o.id === draft.editingOrderId &&
                  o.couponId &&
                  activeCouponObj &&
                  o.couponId === activeCouponObj.id
              )
          ),
        })
      : { valid: false, discountAmount: 0, reason: undefined };
    const couponDiscountAmount = couponEval.valid ? couponEval.discountAmount : 0;
    const afterItemPromoCoupon = Math.max(0, afterItemAndPromo - couponDiscountAmount);
    let billDiscountAmount = 0;
    if ((draft.billDiscountValue || 0) > 0) {
      if (draft.billDiscountType === 'percent') {
        const pct = Math.min(100, Math.max(0, draft.billDiscountValue || 0));
        billDiscountAmount = Math.round((afterItemPromoCoupon * pct) / 100);
      } else {
        billDiscountAmount = Math.min(
          afterItemPromoCoupon,
          Math.max(0, draft.billDiscountValue || 0)
        );
      }
    } else if ((draft.discountAmount || 0) > 0) {
      billDiscountAmount = Math.min(afterItemPromoCoupon, Math.max(0, draft.discountAmount || 0));
    }
    const discountAmount = Math.min(
      subtotal,
      itemDiscountTotal + promoDiscountAmount + couponDiscountAmount + billDiscountAmount
    );
    const afterDisc = Math.max(0, subtotal - discountAmount);
    const serviceAmount = Math.round((afterDisc * (state.settings.servicePercent || 0)) / 100);
    const taxAmount = Math.round(((afterDisc + serviceAmount) * (state.settings.taxPercent || 0)) / 100);
    const grossTotalBeforePoints = Math.max(0, afterDisc + serviceAmount + taxAmount);

    const linkedCustomer = draft.customerId
      ? state.customers.find((c) => c.id === draft.customerId)
      : undefined;
    const rewardPointsUsed = draft.items.reduce(
      (s, it) => s + (it.isPointReward ? Math.max(0, it.pointsCost || 0) : 0),
      0
    );

    const activeDiscountRule =
      linkedCustomer && draft.selectedPointDiscountRewardId
        ? (state.settings.pointProductRewards || []).find(
            (r) =>
              r.id === draft.selectedPointDiscountRewardId &&
              r.active &&
              (r.rewardType === 'discount_percent' || r.rewardType === 'discount_amount')
          )
        : undefined;

    let pointDiscountRewardPoints = 0;
    let pointDiscountRewardLabel: string | undefined;
    let voucherDiscountAmount = 0;

    if (
      linkedCustomer &&
      activeDiscountRule &&
      linkedCustomer.points - rewardPointsUsed >= activeDiscountRule.pointsRequired
    ) {
      pointDiscountRewardPoints = activeDiscountRule.pointsRequired;
      const val = Math.max(0, activeDiscountRule.discountValue || 0);
      if (activeDiscountRule.rewardType === 'discount_percent') {
        const pct = Math.min(100, val);
        voucherDiscountAmount = Math.round((grossTotalBeforePoints * pct) / 100);
        pointDiscountRewardLabel = activeDiscountRule.label?.trim() || `Diskon ${pct}%`;
      } else {
        voucherDiscountAmount = Math.min(grossTotalBeforePoints, val);
        pointDiscountRewardLabel = activeDiscountRule.label?.trim() || `Diskon Rp ${val.toLocaleString('id-ID')}`;
      }
    }

    const remainingPointsForDiscount = linkedCustomer
      ? Math.max(0, linkedCustomer.points - rewardPointsUsed - pointDiscountRewardPoints)
      : 0;
    const remainingTotalAfterVoucher = Math.max(0, grossTotalBeforePoints - voucherDiscountAmount);
    const redeemValuePerPoint = Math.max(1, state.settings.pointRedeemValueRupiah || 500);
    const maxRedeemablePointsByTotal = Math.floor(remainingTotalAfterVoucher / redeemValuePerPoint);
    const requestedPoints =
      linkedCustomer && (draft.pointsToRedeem || 0) > 0
        ? Math.min(
            remainingPointsForDiscount,
            Math.max(0, Math.round(draft.pointsToRedeem || 0)),
            maxRedeemablePointsByTotal
          )
        : 0;
    const manualPointsDiscountAmount = requestedPoints * redeemValuePerPoint;
    const pointsDiscountAmount = Math.min(
      grossTotalBeforePoints,
      voucherDiscountAmount + manualPointsDiscountAmount
    );
    const total = Math.max(0, grossTotalBeforePoints - pointsDiscountAmount);

    return {
      subtotal,
      itemDiscountTotal,
      promoDiscountAmount,
      appliedPromos: promoEval.appliedPromos,
      couponId: couponEval.valid ? activeCouponObj?.id : undefined,
      couponCode: couponEval.valid ? activeCouponObj?.code : draft.couponCode,
      couponDiscountAmount,
      couponError: draft.couponCode && !couponEval.valid ? couponEval.reason : undefined,
      billDiscountAmount,
      pointsRedeemed: requestedPoints + rewardPointsUsed + pointDiscountRewardPoints,
      rewardPointsUsed,
      pointDiscountRewardPoints,
      pointDiscountRewardLabel,
      pointsDiscountAmount,
      discountAmount,
      serviceAmount,
      taxAmount,
      total,
    };
  }, [
    draft.items,
    draft.discountAmount,
    draft.billDiscountType,
    draft.billDiscountValue,
    draft.couponCode,
    draft.editingOrderId,
    draft.customerId,
    draft.pointsToRedeem,
    draft.selectedPointDiscountRewardId,
    state.products,
    state.promos,
    state.coupons,
    state.orders,
    state.customers,
    state.settings.servicePercent,
    state.settings.taxPercent,
    state.settings.pointRedeemValueRupiah,
    state.settings.pointProductRewards,
  ]);

  const hasUnsavedDraft = useMemo(() => {
    if (activeNav !== 'pos' || draft.items.length === 0) return false;
    return !draft.editingOrderId || draft.items.some((it) => !it.isSavedLine);
  }, [activeNav, draft.items, draft.editingOrderId]);

  const setActiveNav = useCallback(
    (nav: NavSection) => {
      if (nav === 'backoffice' && !standaloneBackOffice) {
        return;
      }
      if (nav === activeNav) return;
      if (nav !== 'pos' && hasUnsavedDraft) {
        setPendingNavTarget(nav);
        return;
      }
      _setActiveNav(nav);
    },
    [activeNav, hasUnsavedDraft, standaloneBackOffice]
  );

  // Enforce separation: Back Office can only open on /backoffice route
  useEffect(() => {
    if (!standaloneBackOffice && activeNav === 'backoffice') {
      _setActiveNav('pos');
    } else if (standaloneBackOffice && activeNav !== 'backoffice') {
      _setActiveNav('backoffice');
    }
  }, [standaloneBackOffice, activeNav]);

  // === Auth & Registration ===
  const registerOwnerAccount = useCallback(
    (params: {
      outletName: string;
      businessType: BusinessType;
      ownerName: string;
      username: string;
      password: string;
      pin: string;
      email?: string;
      phone?: string;
    }) => {
      const cleanOutlet = params.outletName.trim();
      const cleanOwner = params.ownerName.trim();
      const cleanUsername = params.username.trim();
      const cleanPin = params.pin.replace(/\D/g, '').slice(0, 4);

      if (!cleanOutlet || !cleanOwner || !cleanUsername || !params.password) {
        return {
          ok: false,
          error: 'Nama usaha, nama pemilik, username, dan password wajib diisi.',
        };
      }
      if (!/^\d{4}$/.test(cleanPin)) {
        return { ok: false, error: 'PIN Owner harus terdiri dari 4 digit angka.' };
      }

      const ownerUser: User = {
        id: uid('usr'),
        name: cleanOwner,
        username: cleanUsername,
        password: params.password,
        pin: cleanPin,
        role: 'owner',
        active: true,
        permissions: {
          canAccessBackOffice: true,
          canVoidWithoutOtp: true,
          canEditSavedOrderWithoutOtp: true,
          canManageProducts: true,
          canViewReports: true,
          canManageExpenses: true,
          canGiveDiscount: true,
          hideOrderTotal: false,
          canViewBackOfficeLink: true,
        },
      };

      const isFnb = params.businessType === 'fnb';
      const nowIso = new Date().toISOString();
      const regLog: ActivityLog = {
        id: uid('log'),
        timestamp: nowIso,
        userId: ownerUser.id,
        userName: ownerUser.name,
        action: 'Registrasi Akun Usaha Baru',
        detail: `${cleanOutlet} (${params.businessType.toUpperCase()}) · @${cleanUsername}`,
        category: 'auth',
      };

      // Registrasi akun baru selalu membuat workspace usaha/outlet baru yang bersih
      // dalam Mode Standalone (tidak ikut menempel ke user/produk/order outlet lama atau Server).
      if (clientServerModeRef.current !== 'standalone') {
        clientServerModeRef.current = 'standalone';
        clientHasSyncedOnceRef.current = false;
        const standaloneCfg: ClientServerConfig = {
          ...clientServerConfig,
          mode: 'standalone',
        };
        saveClientServerConfig(standaloneCfg);
        setClientServerConfig(standaloneCfg);
      }

      const baseFresh = createFreshPersistedState();
      const freshState: PersistedState = {
        ...baseFresh,
        users: [ownerUser],
        logs: [regLog],
        settings: {
          ...baseFresh.settings,
          outletName: cleanOutlet,
          outletSlug: slugifyOutletName(cleanOutlet),
          onlineOrderOwnerKey: getOrCreateOnlineOwnerKey(),
          onlineOrderEnabled: true,
          businessType: params.businessType,
          enableTables: isFnb,
          requireTableForDineIn: false,
          authEmail: params.email?.trim() || '',
          outletPhone: params.phone?.trim() || '',
          qrisMerchantName: cleanOutlet.toUpperCase(),
        },
        accountSessionActive: true,
        currentUserId: ownerUser.id,
      };
      lastBroadcastJsonRef.current = JSON.stringify(extractSharedOutletState(freshState));
      writeTabUnlockedUserId(ownerUser.id);
      markUserActivity();
      setState(freshState);
      setDraft(createEmptyDraft(params.businessType));
      _setActiveNav('pos');
      return { ok: true, user: ownerUser };
    },
    [clientServerConfig, markUserActivity]
  );

  const loginWithCredentials = useCallback(
    (username: string, password: string) => {
      if (state.users.length === 0) {
        return {
          ok: false,
          error: 'Belum ada akun terdaftar. Klik "Belum punya akun? Klik untuk daftar" di bawah.',
        };
      }
      const found = state.users.find(
        (u) =>
          u.active &&
          u.username.toLowerCase() === username.trim().toLowerCase() &&
          u.password === password
      );
      if (!found) {
        return { ok: false, error: 'Username atau password salah, atau akun nonaktif.' };
      }
      if (found.role === 'absensi' || found.permissions?.attendanceOnly) {
        return {
          ok: false,
          error: 'Akun khusus Absensi (Non-POS) tidak memiliki akses masuk kasir POS.',
        };
      }
      writeTabUnlockedUserId(null);
      writeSessionLastActivityAt(null);
      setState((prev) => ({
        ...prev,
        accountSessionActive: true,
        currentUserId: null,
      }));
      appendLog('Login Akun', `Masuk sesi outlet menggunakan akun ${found.username}`, 'auth', found);
      _setActiveNav('pos');
      return { ok: true, user: found };
    },
    [state.users, appendLog]
  );

  const resetUserPassword = useCallback(
    (params: { username: string; pin: string; newPassword: string }) => {
      const cleanUsername = params.username.trim();
      const cleanPin = params.pin.replace(/\D/g, '').slice(0, 4);
      const cleanPassword = params.newPassword;

      if (state.users.length === 0) {
        return {
          ok: false,
          error: 'Belum ada akun terdaftar. Silakan daftar usaha baru terlebih dahulu.',
        };
      }
      if (!cleanUsername) {
        return { ok: false, error: 'Masukkan username akun Anda.' };
      }
      if (!/^\d{4}$/.test(cleanPin)) {
        return { ok: false, error: 'Masukkan 4 digit angka PIN untuk verifikasi.' };
      }
      if (!cleanPassword || cleanPassword.length < 3) {
        return { ok: false, error: 'Password baru minimal 3 karakter.' };
      }

      const target = state.users.find(
        (u) => u.active && u.username.toLowerCase() === cleanUsername.toLowerCase()
      );
      if (!target) {
        return { ok: false, error: `Username "@${cleanUsername}" tidak ditemukan atau nonaktif.` };
      }

      const ownerPinMatch = state.users.some(
        (u) => u.active && u.role === 'owner' && u.pin === cleanPin
      );
      if (target.pin !== cleanPin && !ownerPinMatch) {
        return { ok: false, error: 'PIN 4 digit tidak cocok dengan PIN akun maupun PIN Owner.' };
      }

      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.id === target.id ? { ...u, password: cleanPassword } : u
        ),
      }));
      appendLog('Reset Password', `Password akun @${target.username} diperbarui`, 'auth', target);
      return { ok: true };
    },
    [state.users, appendLog]
  );

  const unlockWithPin = useCallback(
    (userId: string, pin: string) => {
      const found = state.users.find((u) => u.id === userId && u.active);
      if (!found) return { ok: false, error: 'Profil kasir tidak ditemukan.' };
      if (found.role === 'absensi' || found.permissions?.attendanceOnly) {
        return {
          ok: false,
          error: 'User ini khusus Absensi (Non-POS) dan tidak dapat masuk ke POS.',
        };
      }
      if (found.pin !== pin) return { ok: false, error: 'PIN 4 digit salah.' };
      writeTabUnlockedUserId(found.id);
      markUserActivity();
      setState((prev) => ({
        ...prev,
        accountSessionActive: true,
        currentUserId: found.id,
      }));
      if (found.role !== 'owner' && activeNav === 'backoffice') {
        _setActiveNav('pos');
      }
      appendLog('Verifikasi PIN', `Profil ${found.name} masuk ke POS`, 'auth', found);
      return { ok: true };
    },
    [state.users, activeNav, appendLog, markUserActivity]
  );

  const lockToProfileScreen = useCallback(() => {
    writeTabUnlockedUserId(null);
    setState((prev) => ({
      ...prev,
      accountSessionActive: true,
      currentUserId: null,
    }));
  }, []);

  const logoutAccount = useCallback(() => {
    writeTabUnlockedUserId(null);
    writeSessionLastActivityAt(null);
    appendLog('Logout', 'Keluar dari sesi outlet', 'auth');
    setState((prev) => ({
      ...prev,
      accountSessionActive: false,
      currentUserId: null,
    }));
  }, [appendLog]);

  const changeUserPin = useCallback(
    (params: { userId: string; verifierPin: string; newPin: string }) => {
      const target = state.users.find((u) => u.id === params.userId && u.active);
      if (!target) {
        return { ok: false, error: 'Akun user tidak ditemukan.' };
      }
      const cleanOld = params.verifierPin.replace(/\D/g, '').slice(0, 4);
      const cleanNew = params.newPin.replace(/\D/g, '').slice(0, 4);
      if (!/^\d{4}$/.test(cleanNew)) {
        return { ok: false, error: 'PIN baru harus 4 digit angka.' };
      }
      const ownerMatches = state.users.some(
        (u) => u.active && u.role === 'owner' && u.pin === cleanOld
      );
      if (target.pin !== cleanOld && !ownerMatches) {
        return { ok: false, error: 'PIN lama atau PIN Owner tidak cocok.' };
      }
      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) => (u.id === target.id ? { ...u, pin: cleanNew } : u)),
      }));
      appendLog('Ganti PIN User', `PIN akun ${target.name} diperbarui`, 'security', target);
      notify(`PIN untuk ${target.name} berhasil diperbarui.`, 'success');
      return { ok: true };
    },
    [state.users, appendLog, notify]
  );

  // === Account-Based PIN Authorization Control ===
  const submitApprovalPrompt = useCallback(
    (reason: string) => {
      if (!pendingApprovalPrompt) return;
      const cleanReason = reason.trim() || 'Permintaan perubahan/pembatalan kasir';
      const req: ApprovalRequest = {
        id: uid('apr'),
        createdAt: new Date().toISOString(),
        status: 'pending',
        type: pendingApprovalPrompt.type,
        orderId: pendingApprovalPrompt.orderId,
        orderNumber: pendingApprovalPrompt.orderNumber,
        requestedById: currentUser?.id || 'usr_kasir',
        requestedByName: currentUser?.name || 'Kasir',
        reason: cleanReason,
        actionSummary: pendingApprovalPrompt.actionSummary,
        targetLineId: pendingApprovalPrompt.targetLineId,
        targetItemName: pendingApprovalPrompt.targetItemName,
        fromQty: pendingApprovalPrompt.fromQty,
        toQty: pendingApprovalPrompt.toQty,
        nextVariantName: pendingApprovalPrompt.nextVariantName,
        nextUnitPrice: pendingApprovalPrompt.nextUnitPrice,
        nextModifiers: pendingApprovalPrompt.nextModifiers,
      };
      setState((prev) => ({
        ...prev,
        approvalRequests: [req, ...prev.approvalRequests].slice(0, 200),
      }));
      appendLog(
        'Ajukan Persetujuan Edit/Hapus',
        `${req.orderNumber}: ${req.actionSummary} (${cleanReason})`,
        'security'
      );
      setPendingApprovalPrompt(null);
      notify(
        'Permintaan dikirim ke akun yang memiliki akses hapus/ubah di menu Order.',
        'info'
      );
    },
    [pendingApprovalPrompt, currentUser, appendLog, notify]
  );

  const cancelApprovalPrompt = useCallback(() => {
    setPendingApprovalPrompt(null);
  }, []);

  const approveApprovalRequest = useCallback(
    (requestId: string) => {
      if (!canVoidOrders && !canEditSavedBills && currentUser?.role !== 'owner') {
        notify('Akun ini tidak memiliki akses untuk menyetujui pembatalan/hapus.', 'error');
        return;
      }
      const req = state.approvalRequests.find((r) => r.id === requestId && r.status === 'pending');
      if (!req) return;

      const nowIso = new Date().toISOString();
      const approverName = currentUser?.name || 'Owner';

      setState((prev) => {
        const targetOrder = prev.orders.find((o) => o.id === req.orderId);
        let nextOrders = prev.orders;
        let nextTables = prev.tables;

        if (targetOrder) {
          if (req.type === 'void_order') {
            nextOrders = prev.orders.map((o) =>
              o.id === req.orderId
                ? {
                    ...o,
                    status: 'voided' as const,
                    voidReason: req.reason,
                    voidedAt: nowIso,
                    approvedBy: approverName,
                    updatedAt: nowIso,
                  }
                : o
            );
            nextTables = prev.tables.map((t) =>
              t.activeOrderId === req.orderId || t.id === targetOrder.tableId
                ? { ...t, status: 'available' as const, activeOrderId: undefined, timer: undefined }
                : t
            );
          } else if (targetOrder.status === 'open') {
            let nextItems = [...targetOrder.items];
            if (req.type === 'reduce_saved_item' && req.targetLineId) {
              const desiredQty = Math.max(0, req.toQty ?? 0);
              nextItems = nextItems
                .map((it) => (it.lineId === req.targetLineId ? { ...it, qty: desiredQty } : it))
                .filter((it) => it.qty > 0);
            } else if (req.type === 'remove_saved_item' && req.targetLineId) {
              nextItems = nextItems.filter((it) => it.lineId !== req.targetLineId);
            } else if (req.type === 'update_saved_item' && req.targetLineId) {
              nextItems = nextItems.map((it) =>
                it.lineId === req.targetLineId
                  ? {
                      ...it,
                      variantName: req.nextVariantName,
                      unitPrice: req.nextUnitPrice ?? it.unitPrice,
                      modifiers: req.nextModifiers,
                    }
                  : it
              );
            }

            nextItems = syncAutoPromoGiftItems(nextItems, prev.products, prev.promos);
            if (nextItems.length === 0) {
              nextOrders = prev.orders.map((o) =>
                o.id === req.orderId
                  ? {
                      ...o,
                      items: [],
                      status: 'voided' as const,
                      voidReason: `${req.reason} (Semua item dihapus)`,
                      voidedAt: nowIso,
                      approvedBy: approverName,
                      updatedAt: nowIso,
                    }
                  : o
              );
              nextTables = prev.tables.map((t) =>
                t.activeOrderId === req.orderId || t.id === targetOrder.tableId
                  ? { ...t, status: 'available' as const, activeOrderId: undefined, timer: undefined }
                  : t
              );
            } else {
              nextItems = nextItems.map((it) =>
                it.commissionEmployeeId
                  ? { ...it, commissionAmount: calcCartItemCommission(it) }
                  : it
              );
              const commissionTotal = nextItems.reduce(
                (s, it) => s + (it.commissionAmount || 0),
                0
              );
              const subtotal = nextItems.reduce((s, it) => s + it.unitPrice * it.qty, 0);
              const itemDiscountTotal = nextItems.reduce(
                (s, it) => s + calcCartLineDiscount(it),
                0
              );
              const promoEval = evaluatePromos(nextItems, prev.products, prev.promos);
              const promoDiscountAmount = Math.min(
                Math.max(0, subtotal - itemDiscountTotal),
                promoEval.promoDiscountAmount
              );
              const couponDiscountAmount = Math.min(
                Math.max(0, subtotal - itemDiscountTotal - promoDiscountAmount),
                targetOrder.couponDiscountAmount || 0
              );
              const afterItemPromo = Math.max(
                0,
                subtotal - itemDiscountTotal - promoDiscountAmount - couponDiscountAmount
              );
              let billDiscountAmount = 0;
              if ((targetOrder.billDiscountValue || 0) > 0) {
                billDiscountAmount =
                  targetOrder.billDiscountType === 'percent'
                    ? Math.round((afterItemPromo * Math.min(100, targetOrder.billDiscountValue || 0)) / 100)
                    : Math.min(afterItemPromo, targetOrder.billDiscountValue || 0);
              }
              const discountAmount = Math.min(
                subtotal,
                itemDiscountTotal + promoDiscountAmount + couponDiscountAmount + billDiscountAmount
              );
              const afterDisc = Math.max(0, subtotal - discountAmount);
              const serviceAmount = Math.round(
                (afterDisc * (prev.settings.servicePercent || 0)) / 100
              );
              const taxAmount = Math.round(
                ((afterDisc + serviceAmount) * (prev.settings.taxPercent || 0)) / 100
              );
              const total = Math.max(
                0,
                afterDisc + serviceAmount + taxAmount - (targetOrder.pointsDiscountAmount || 0)
              );
              nextOrders = prev.orders.map((o) =>
                o.id === req.orderId
                  ? {
                      ...o,
                      items: nextItems,
                      subtotal,
                      itemDiscountTotal,
                      promoDiscountAmount,
                      appliedPromos: promoEval.appliedPromos,
                      billDiscountAmount,
                      discountAmount,
                      serviceAmount,
                      taxAmount,
                      total,
                      commissionTotal,
                      approvedBy: approverName,
                      updatedAt: nowIso,
                    }
                  : o
              );
            }
          }
        }

        return {
          ...prev,
          orders: nextOrders,
          tables: nextTables,
          approvalRequests: prev.approvalRequests.map((r) =>
            r.id === req.id
              ? {
                  ...r,
                  status: 'approved' as const,
                  resolvedAt: nowIso,
                  resolvedById: currentUser?.id || 'owner',
                  resolvedByName: approverName,
                }
              : r
          ),
        };
      });

      if (draft.editingOrderId === req.orderId) {
        if (req.type === 'void_order') {
          setDraft(createEmptyDraft(state.settings.businessType || 'fnb'));
        } else if (req.type === 'reduce_saved_item' && req.targetLineId) {
          setDraft((prev) => ({
            ...prev,
            items: syncAutoPromoGiftItems(
              prev.items
                .map((it) =>
                  it.lineId === req.targetLineId ? { ...it, qty: Math.max(0, req.toQty ?? 0) } : it
                )
                .filter((it) => it.qty > 0),
              state.products,
              state.promos,
              currentUser || undefined
            ),
          }));
        } else if (req.type === 'remove_saved_item' && req.targetLineId) {
          setDraft((prev) => ({
            ...prev,
            items: syncAutoPromoGiftItems(
              prev.items.filter((it) => it.lineId !== req.targetLineId),
              state.products,
              state.promos,
              currentUser || undefined
            ),
          }));
        } else if (req.type === 'update_saved_item' && req.targetLineId) {
          setDraft((prev) => ({
            ...prev,
            items: syncAutoPromoGiftItems(
              prev.items.map((it) =>
                it.lineId === req.targetLineId
                  ? {
                      ...it,
                      variantName: req.nextVariantName,
                      unitPrice: req.nextUnitPrice ?? it.unitPrice,
                      modifiers: req.nextModifiers,
                    }
                  : it
              ),
              state.products,
              state.promos,
              currentUser || undefined
            ),
          }));
        }
      }

      appendLog(
        'Setujui Permintaan Hapus/Ubah',
        `${req.orderNumber}: ${req.actionSummary} disetujui oleh ${approverName}`,
        'security'
      );
      notify(`Permintaan pada ${req.orderNumber} disetujui.`, 'success');
    },
    [
      canVoidOrders,
      canEditSavedBills,
      currentUser,
      state.approvalRequests,
      state.products,
      state.promos,
      state.settings.businessType,
      draft.editingOrderId,
      appendLog,
      notify,
    ]
  );

  const rejectApprovalRequest = useCallback(
    (requestId: string, note = '') => {
      if (!canVoidOrders && !canEditSavedBills && currentUser?.role !== 'owner') {
        notify('Akun ini tidak memiliki akses untuk menolak permintaan.', 'error');
        return;
      }
      const req = state.approvalRequests.find((r) => r.id === requestId && r.status === 'pending');
      if (!req) return;
      const nowIso = new Date().toISOString();
      const approverName = currentUser?.name || 'Owner';
      setState((prev) => ({
        ...prev,
        approvalRequests: prev.approvalRequests.map((r) =>
          r.id === requestId
            ? {
                ...r,
                status: 'rejected' as const,
                resolvedAt: nowIso,
                resolvedById: currentUser?.id || 'owner',
                resolvedByName: approverName,
                reason: note.trim() ? `${r.reason} · Ditolak: ${note.trim()}` : r.reason,
              }
            : r
        ),
      }));
      appendLog(
        'Tolak Permintaan Hapus/Ubah',
        `${req.orderNumber}: ${req.actionSummary} ditolak oleh ${approverName}`,
        'security'
      );
      notify(`Permintaan pada ${req.orderNumber} ditolak.`, 'info');
    },
    [canVoidOrders, canEditSavedBills, currentUser, state.approvalRequests, appendLog, notify]
  );

  const clearResolvedApprovalRequests = useCallback(() => {
    setState((prev) => ({
      ...prev,
      approvalRequests: prev.approvalRequests.filter((r) => r.status === 'pending'),
    }));
    notify('Riwayat permintaan yang sudah diproses dibersihkan.', 'info');
  }, [notify]);

  // === Cart & Order Mutations ===
  const addToCart = useCallback(
    (
      product: Product,
      variantName?: string,
      priceDelta = 0,
      note = '',
      modifiers?: CartItemModifier[],
      qty = 1,
      commissionEmployeeId?: string,
      printSpec?: PrintCartSpec,
      unitOption?: ProductUnitOption
    ) => {
      if (state.settings.requireShiftBeforeOrder && !activeShift) {
        notify('Wajib mulai shift terlebih dahulu sebelum membuat orderan.', 'error');
        return;
      }
      if (!product.available) {
        notify(`Menu "${product.name}" sedang nonaktif/habis.`, 'error');
        return;
      }
      const addQty = Math.max(1, Math.round(qty || 1));
      const cleanMods = modifiers && modifiers.length > 0 ? modifiers : undefined;
      const modsKey = (cleanMods || [])
        .map((m) => `${m.id}:${m.qty || 1}`)
        .sort()
        .join(',');
      const modsTotal = (cleanMods || []).reduce(
        (s, m) => s + (m.price || 0) * (m.qty || 1),
        0
      );
      const selectedUnitId = unitOption?.id || '';
      const selectedUnitName = unitOption?.name || (product.multiUnits?.length ? product.unit : undefined);
      const selectedFactor = unitOption ? getUnitFactorToBase(unitOption) : 1;

      setDraft((prev) => {
        const targetEmpId =
          product.commissionEnabled
            ? commissionEmployeeId || prev.defaultCommissionEmployeeId || ''
            : '';
        const emp = targetEmpId
          ? state.employees.find((e) => e.id === targetEmpId && e.active)
          : undefined;
        const commType = product.commissionEnabled
          ? product.commissionType || 'percent'
          : undefined;
        const commVal = product.commissionEnabled
          ? Math.max(0, Number(product.commissionValue || 0))
          : undefined;

        const existingIdx = prev.items.findIndex((it) => {
          const itModsKey = (it.modifiers || [])
            .map((m) => `${m.id}:${m.qty || 1}`)
            .sort()
            .join(',');
          return (
            it.productId === product.id &&
            !it.isPointReward &&
            !it.isPromoGift &&
            (it.unitId || '') === selectedUnitId &&
            (it.variantName || '') === (variantName || '') &&
            (it.note || '') === note &&
            (it.printLength || 0) === (printSpec?.printLength || 0) &&
            (it.printWidth || 0) === (printSpec?.printWidth || 0) &&
            (it.printUnit || '') === (printSpec?.printUnit || '') &&
            (it.printAreaM2 || 0) === (printSpec?.printAreaM2 || 0) &&
            (it.printMaterialName || '') === (printSpec?.printMaterialName || '') &&
            itModsKey === modsKey &&
            (it.commissionEmployeeId || '') === (emp?.id || '') &&
            (it.addedById || '') === (currentUser?.id || '') &&
            !it.isSavedLine
          );
        });
        const actor = currentUser
          ? { id: currentUser.id, name: currentUser.name, role: currentUser.role }
          : undefined;
        const resolvedBase = getUnitBaseSellPrice(
          product,
          prev.orderType,
          state.settings.priceCategories,
          variantName,
          unitOption
        );
        const nextQtyForPrice = existingIdx >= 0 ? prev.items[existingIdx].qty + addQty : addQty;
        const normalBase = resolvedBase + (!unitOption && !variantName && priceDelta ? priceDelta : 0);
        let effectiveBase = normalBase;
        let derivedTierLabel = printSpec?.printTierLabel;
        let appliedWholesaleMinQty: number | undefined;

        if (printSpec?.unitPriceOverride === undefined) {
          if (
            product.printPricingMode === 'tiered' &&
            product.printTiers &&
            product.printTiers.length > 0 &&
            !unitOption
          ) {
            const tierRes = resolveTieredUnitPrice(
              effectiveBase,
              nextQtyForPrice,
              product.printTiers
            );
            effectiveBase = tierRes.unitPrice;
            derivedTierLabel = tierRes.matchedTier
              ? tierRes.matchedTier.label || `Grosir ≥${tierRes.matchedTier.minQty} pcs`
              : undefined;
          } else if (product.wholesaleTiers && product.wholesaleTiers.length > 0) {
            const wsRes = resolveWholesaleTierPrice(
              product,
              nextQtyForPrice,
              effectiveBase,
              selectedUnitId || undefined
            );
            if (wsRes.matchedTier) {
              effectiveBase = wsRes.unitPrice;
              appliedWholesaleMinQty = wsRes.matchedTier.minQty;
            }
          }
        }
        const computedUnitPrice =
          printSpec?.unitPriceOverride !== undefined
            ? Math.max(0, Math.round(printSpec.unitPriceOverride))
            : Math.max(0, effectiveBase + modsTotal);
        const normalUnitWithMods = Math.max(0, normalBase + modsTotal);
        const itemCost = unitOption
          ? unitOption.cost !== undefined && Number.isFinite(unitOption.cost)
            ? Math.max(0, Math.round(unitOption.cost))
            : Math.round((product.cost || 0) * selectedFactor)
          : product.cost;

        if (existingIdx >= 0) {
          const next = [...prev.items];
          const prevLine = next[existingIdx];
          const keepNego = Boolean(prevLine.isNegotiated);
          const updated: CartItem = {
            ...prevLine,
            unitPrice: keepNego ? prevLine.unitPrice : computedUnitPrice,
            originalUnitPrice: normalUnitWithMods,
            appliedWholesaleMinQty: keepNego ? undefined : appliedWholesaleMinQty,
            qty: nextQtyForPrice,
            ...(derivedTierLabel !== undefined ? { printTierLabel: derivedTierLabel } : {}),
          };
          updated.commissionAmount = calcCartItemCommission(updated);
          next[existingIdx] = updated;
          return {
            ...prev,
            items: syncAutoPromoGiftItems(next, state.products, state.promos, actor),
          };
        }
        const unitPrice = computedUnitPrice;
        const newLine: CartItem = {
          lineId: uid('ln'),
          productId: product.id,
          sku: unitOption?.sku || product.sku,
          name: product.name,
          variantName,
          modifiers: cleanMods,
          unitPrice,
          originalUnitPrice: normalUnitWithMods,
          cost: itemCost,
          qty: addQty,
          note,
          ...(selectedUnitId ? { unitId: selectedUnitId } : {}),
          ...(selectedUnitName ? { unitName: selectedUnitName } : {}),
          ...(selectedFactor !== 1 ? { unitFactorToBase: selectedFactor } : {}),
          ...(appliedWholesaleMinQty ? { appliedWholesaleMinQty } : {}),
          ...(product.allowNego ? { allowNego: true } : {}),
          ...(product.allowNego && product.minNegoPrice && product.minNegoPrice > 0
            ? { minNegoPrice: unitOption ? Math.round(product.minNegoPrice * selectedFactor) : product.minNegoPrice }
            : {}),
          ...(printSpec?.printLength ? { printLength: printSpec.printLength } : {}),
          ...(printSpec?.printWidth ? { printWidth: printSpec.printWidth } : {}),
          ...(printSpec?.printUnit ? { printUnit: printSpec.printUnit } : {}),
          ...(printSpec?.printAreaM2 ? { printAreaM2: printSpec.printAreaM2 } : {}),
          ...(printSpec?.printMaterialName ? { printMaterialName: printSpec.printMaterialName } : {}),
          ...(printSpec?.printPricePerM2 ? { printPricePerM2: printSpec.printPricePerM2 } : {}),
          ...(derivedTierLabel ? { printTierLabel: derivedTierLabel } : {}),
          ...(printSpec?.discountValue && printSpec.discountValue > 0
            ? {
                discountType: printSpec.discountType || 'amount',
                discountValue: printSpec.discountValue,
              }
            : {}),
          addedById: currentUser?.id,
          addedByName: currentUser?.name || 'Kasir',
          addedByRole: currentUser?.role || 'kasir',
          ...(product.commissionEnabled
            ? {
                commissionEmployeeId: emp?.id,
                commissionEmployeeName: emp?.name,
                commissionType: commType,
                commissionValue: commVal,
                commissionAmount: calcCartItemCommission({
                  unitPrice,
                  qty: addQty,
                  commissionEmployeeId: emp?.id,
                  commissionType: commType,
                  commissionValue: commVal,
                }),
              }
            : {}),
        };
        return {
          ...prev,
          items: syncAutoPromoGiftItems([...prev.items, newLine], state.products, state.promos, actor),
        };
      });
    },
    [
      state.settings.requireShiftBeforeOrder,
      state.settings.priceCategories,
      state.employees,
      state.products,
      state.promos,
      activeShift,
      currentUser,
      notify,
    ]
  );

  const sppScanHandlerRef = useRef<(code: string) => void>(() => {});
  sppScanHandlerRef.current = (code: string) => {
    if (!state.accountSessionActive || !currentUser) return;
    const clean = code.trim().toLowerCase();
    if (!clean) return;
    const found = state.products.find(
      (p) => isProductVisibleInPOS(p) && p.sku.trim().toLowerCase() === clean
    );
    if (!found) {
      notify(`Barcode SPP "${code}" tidak ditemukan di daftar menu.`, 'error');
      return;
    }
    if (!found.available) {
      notify(`Menu "${found.name}" sedang habis/nonaktif.`, 'error');
      return;
    }
    const defaultVar = found.variants?.[0];
    addToCart(found, defaultVar?.name, defaultVar?.priceDelta || 0, '', undefined, 1);
    notify(
      `SPP Scan: ${found.name}${defaultVar ? ` (${defaultVar.name})` : ''} masuk ke pesanan.`,
      'success'
    );
  };

  useEffect(() => {
    return subscribeBarcodeScans((code, source) => {
      if (source !== 'spp') return;
      sppScanHandlerRef.current(code);
    });
  }, []);

  const addCustomProductToCart = useCallback(
    (name: string, price: number, qty: number, note = '', printSpec?: PrintCartSpec) => {
      if (state.settings.requireShiftBeforeOrder && !activeShift) {
        notify('Wajib mulai shift terlebih dahulu sebelum membuat orderan.', 'error');
        return;
      }
      const line: CartItem = {
        lineId: uid('cst'),
        productId: 'custom',
        sku: 'CUSTOM',
        name: name.trim(),
        unitPrice: Math.max(0, Math.round(price)),
        cost: 0,
        qty: Math.max(1, qty),
        note,
        isCustom: true,
        ...(printSpec?.printLength ? { printLength: printSpec.printLength } : {}),
        ...(printSpec?.printWidth ? { printWidth: printSpec.printWidth } : {}),
        ...(printSpec?.printUnit ? { printUnit: printSpec.printUnit } : {}),
        ...(printSpec?.printAreaM2 ? { printAreaM2: printSpec.printAreaM2 } : {}),
        ...(printSpec?.printMaterialName ? { printMaterialName: printSpec.printMaterialName } : {}),
        ...(printSpec?.printPricePerM2 ? { printPricePerM2: printSpec.printPricePerM2 } : {}),
        ...(printSpec?.printTierLabel ? { printTierLabel: printSpec.printTierLabel } : {}),
        addedById: currentUser?.id,
        addedByName: currentUser?.name || 'Kasir',
        addedByRole: currentUser?.role || 'kasir',
      };
      setDraft((prev) => ({ ...prev, items: [...prev.items, line] }));
      notify(`Custom produk "${line.name}" ditambahkan.`, 'success');
    },
    [state.settings.requireShiftBeforeOrder, activeShift, currentUser, notify]
  );

  const togglePointRewardInCart = useCallback(
    (rewardId: string) => {
      const reward = (state.settings.pointProductRewards || []).find((r) => r.id === rewardId && r.active);
      if (!reward) return;
      const existingLine = draft.items.find((it) => it.isPointReward && it.pointRewardId === rewardId);
      if (existingLine) {
        setDraft((prev) => ({
          ...prev,
          items: prev.items.filter((it) => it.lineId !== existingLine.lineId),
        }));
        notify('Tukar produk gratis dari poin dibatalkan.', 'info');
        return;
      }
      const linkedCust = draft.customerId
        ? state.customers.find((c) => c.id === draft.customerId)
        : undefined;
      if (!linkedCust) {
        notify('Pilih pelanggan terdaftar terlebih dahulu untuk tukar poin.', 'error');
        return;
      }
      const voucherRule = draft.selectedPointDiscountRewardId
        ? (state.settings.pointProductRewards || []).find(
            (r) =>
              r.id === draft.selectedPointDiscountRewardId &&
              r.active &&
              (r.rewardType === 'discount_percent' || r.rewardType === 'discount_amount')
          )
        : undefined;
      const voucherPts = voucherRule ? voucherRule.pointsRequired : 0;
      const usedPoints =
        draft.items.reduce((s, it) => s + (it.isPointReward ? (it.pointsCost || 0) : 0), 0) +
        voucherPts +
        (draft.pointsToRedeem || 0);
      if (linkedCust.points - usedPoints < reward.pointsRequired) {
        notify(
          `Poin pelanggan belum cukup (Butuh ${reward.pointsRequired} poin).`,
          'error'
        );
        return;
      }
      const prod = state.products.find((p) => p.id === reward.productId);
      if (!prod) {
        notify('Produk reward tidak ditemukan di katalog.', 'error');
        return;
      }
      const line: CartItem = {
        lineId: uid('rew'),
        productId: prod.id,
        sku: prod.sku,
        name: `${prod.name} (Tukar Poin)`,
        unitPrice: 0,
        cost: prod.cost,
        qty: Math.max(1, reward.qty || 1),
        note: `Tukar ${reward.pointsRequired} poin`,
        isPointReward: true,
        pointRewardId: reward.id,
        pointsCost: reward.pointsRequired,
        addedById: currentUser?.id,
        addedByName: currentUser?.name || 'Kasir',
        addedByRole: currentUser?.role || 'kasir',
      };
      setDraft((prev) => ({ ...prev, items: [...prev.items, line] }));
      notify(`${prod.name} gratis ditambahkan (${reward.pointsRequired} poin).`, 'success');
    },
    [
      state.settings.pointProductRewards,
      state.customers,
      state.products,
      draft.items,
      draft.customerId,
      draft.pointsToRedeem,
      draft.selectedPointDiscountRewardId,
      currentUser,
      notify,
    ]
  );

  const togglePointDiscountReward = useCallback(
    (rewardId: string) => {
      const rule = (state.settings.pointProductRewards || []).find(
        (r) =>
          r.id === rewardId &&
          r.active &&
          (r.rewardType === 'discount_percent' || r.rewardType === 'discount_amount')
      );
      if (!rule) return;

      if (draft.selectedPointDiscountRewardId === rewardId) {
        setDraft((prev) => ({ ...prev, selectedPointDiscountRewardId: undefined }));
        notify('Penukaran diskon poin dibatalkan.', 'info');
        return;
      }

      const linkedCust = draft.customerId
        ? state.customers.find((c) => c.id === draft.customerId)
        : undefined;
      if (!linkedCust) {
        notify('Pilih pelanggan terlebih dahulu untuk tukar poin.', 'error');
        return;
      }

      const productRewardPoints = draft.items.reduce(
        (s, it) => s + (it.isPointReward ? Math.max(0, it.pointsCost || 0) : 0),
        0
      );
      const otherUsedPoints = productRewardPoints + (draft.pointsToRedeem || 0);
      if (linkedCust.points - otherUsedPoints < rule.pointsRequired) {
        notify(`Poin Anda belum mencukupi (Butuh ${rule.pointsRequired} poin).`, 'error');
        return;
      }

      const rewardDesc =
        rule.label?.trim() ||
        (rule.rewardType === 'discount_percent'
          ? `Diskon ${rule.discountValue || 0}%`
          : `Diskon Rp ${(rule.discountValue || 0).toLocaleString('id-ID')}`);
      setDraft((prev) => ({ ...prev, selectedPointDiscountRewardId: rule.id }));
      notify(`${rewardDesc} diterapkan (-${rule.pointsRequired} poin).`, 'success');
    },
    [
      state.settings.pointProductRewards,
      state.customers,
      draft.customerId,
      draft.selectedPointDiscountRewardId,
      draft.items,
      draft.pointsToRedeem,
      notify,
    ]
  );

  const setCartItemQty = useCallback(
    (lineId: string, nextQtyRaw: number) => {
      const target = draft.items.find((it) => it.lineId === lineId);
      if (!target) return;
      const nextQty = Math.max(0, Math.round(Number(nextQtyRaw) || 0));

      if (nextQty <= 0) {
        if (draft.editingOrderId && target.isSavedLine && !canEditSavedBills && !canVoidOrders) {
          setPendingApprovalPrompt({
            orderId: draft.editingOrderId,
            orderNumber: draft.editingOrderNumber || draft.editingOrderId,
            type: 'remove_saved_item',
            actionSummary: `Hapus item "${target.name}" (${target.qty}x)`,
            targetLineId: target.lineId,
            targetItemName: target.name,
            fromQty: target.qty,
            toQty: 0,
          });
          return;
        }
        setDraft((prev) => ({
          ...prev,
          items: syncAutoPromoGiftItems(
            prev.items.filter((it) => it.lineId !== lineId),
            state.products,
            state.promos,
            currentUser || undefined
          ),
        }));
        return;
      }

      if (
        draft.editingOrderId &&
        target.isSavedLine &&
        nextQty < target.qty &&
        !canEditSavedBills &&
        !canVoidOrders
      ) {
        setPendingApprovalPrompt({
          orderId: draft.editingOrderId,
          orderNumber: draft.editingOrderNumber || draft.editingOrderId,
          type: 'reduce_saved_item',
          actionSummary: `Kurangi "${target.name}" (${target.qty}x -> ${nextQty}x)`,
          targetLineId: target.lineId,
          targetItemName: target.name,
          fromQty: target.qty,
          toQty: nextQty,
        });
        return;
      }

      setDraft((prev) => ({
        ...prev,
        items: syncAutoPromoGiftItems(
          prev.items.map((it) => {
            if (it.lineId !== lineId) return it;
            let nextUnitPrice = it.unitPrice;
            let nextTierLabel = it.printTierLabel;
            let nextWholesaleMin = it.appliedWholesaleMinQty;
            let nextOriginalPrice = it.originalUnitPrice;
            if (!it.isCustom && !it.isPointReward && !it.isPromoGift && !it.printAreaM2 && !it.isNegotiated) {
              const prod = state.products.find((p) => p.id === it.productId);
              if (prod) {
                const modsTotal = (it.modifiers || []).reduce(
                  (s, m) => s + (m.price || 0) * (m.qty || 1),
                  0
                );
                const unitOpt = it.unitId
                  ? prod.multiUnits?.find((u) => u.id === it.unitId)
                  : undefined;
                const base = getUnitBaseSellPrice(
                  prod,
                  prev.orderType,
                  state.settings.priceCategories,
                  it.variantName,
                  unitOpt
                );
                nextOriginalPrice = Math.max(0, base + modsTotal);
                if (prod.printPricingMode === 'tiered' && prod.printTiers?.length && !unitOpt) {
                  const tierRes = resolveTieredUnitPrice(base, nextQty, prod.printTiers);
                  nextUnitPrice = Math.max(0, tierRes.unitPrice + modsTotal);
                  nextTierLabel = tierRes.matchedTier
                    ? tierRes.matchedTier.label || `Grosir ≥${tierRes.matchedTier.minQty} pcs`
                    : undefined;
                } else if (prod.wholesaleTiers && prod.wholesaleTiers.length > 0) {
                  const wsRes = resolveWholesaleTierPrice(prod, nextQty, base, it.unitId);
                  nextUnitPrice = Math.max(0, wsRes.unitPrice + modsTotal);
                  nextWholesaleMin = wsRes.matchedTier?.minQty;
                }
              }
            }
            const updated: CartItem = {
              ...it,
              qty: nextQty,
              unitPrice: nextUnitPrice,
              originalUnitPrice: nextOriginalPrice,
              appliedWholesaleMinQty: nextWholesaleMin,
              printTierLabel: nextTierLabel,
            };
            if (updated.commissionEmployeeId) {
              updated.commissionAmount = calcCartItemCommission(updated);
            }
            return updated;
          }),
          state.products,
          state.promos,
          currentUser || undefined
        ),
      }));
    },
    [
      draft.items,
      draft.editingOrderId,
      draft.editingOrderNumber,
      state.products,
      state.promos,
      state.settings.priceCategories,
      currentUser,
      canEditSavedBills,
      canVoidOrders,
    ]
  );

  const updateCartQty = useCallback(
    (lineId: string, delta: number) => {
      const target = draft.items.find((it) => it.lineId === lineId);
      if (!target) return;
      setCartItemQty(lineId, target.qty + delta);
    },
    [draft.items, setCartItemQty]
  );

  const removeCartItem = useCallback(
    (lineId: string) => {
      const target = draft.items.find((it) => it.lineId === lineId);
      if (!target) return;

      if (draft.editingOrderId && target.isSavedLine && !canEditSavedBills && !canVoidOrders) {
        setPendingApprovalPrompt({
          orderId: draft.editingOrderId,
          orderNumber: draft.editingOrderNumber || draft.editingOrderId,
          type: 'remove_saved_item',
          actionSummary: `Hapus item "${target.name}" (${target.qty}x)`,
          targetLineId: target.lineId,
          targetItemName: target.name,
          fromQty: target.qty,
          toQty: 0,
        });
        return;
      }

      setDraft((prev) => ({
        ...prev,
        items: syncAutoPromoGiftItems(
          prev.items.filter((it) => it.lineId !== lineId),
          state.products,
          state.promos,
          currentUser || undefined
        ),
      }));
    },
    [
      draft.items,
      draft.editingOrderId,
      draft.editingOrderNumber,
      state.products,
      state.promos,
      currentUser,
      canEditSavedBills,
      canVoidOrders,
    ]
  );

  const updateCartItemNote = useCallback((lineId: string, note: string) => {
    setDraft((prev) => ({
      ...prev,
      items: prev.items.map((it) => (it.lineId === lineId ? { ...it, note } : it)),
    }));
  }, []);

  const updateCartItemNegotiatedPrice = useCallback(
    (lineId: string, nextPrice: number | null) => {
      const target = draft.items.find((it) => it.lineId === lineId);
      if (!target) return;
      const prod = state.products.find((p) => p.id === target.productId);

      if (nextPrice === null) {
        setDraft((prev) => ({
          ...prev,
          items: prev.items.map((it) => {
            if (it.lineId !== lineId) return it;
            const modsTotal = (it.modifiers || []).reduce(
              (s, m) => s + (m.price || 0) * (m.qty || 1),
              0
            );
            const unitOpt = it.unitId
              ? prod?.multiUnits?.find((u) => u.id === it.unitId)
              : undefined;
            const base = prod
              ? getUnitBaseSellPrice(
                  prod,
                  prev.orderType,
                  state.settings.priceCategories,
                  it.variantName,
                  unitOpt
                )
              : Math.max(0, (it.originalUnitPrice ?? it.unitPrice) - modsTotal);
            const wsRes = resolveWholesaleTierPrice(prod, it.qty, base, it.unitId);
            const updated: CartItem = {
              ...it,
              unitPrice: Math.max(0, wsRes.unitPrice + modsTotal),
              originalUnitPrice: Math.max(0, base + modsTotal),
              isNegotiated: false,
              appliedWholesaleMinQty: wsRes.matchedTier?.minQty,
            };
            if (updated.commissionEmployeeId) {
              updated.commissionAmount = calcCartItemCommission(updated);
            }
            return updated;
          }),
        }));
        return;
      }

      const cleanPrice = Math.max(0, Math.round(Number(nextPrice) || 0));
      const minFloor =
        target.minNegoPrice !== undefined
          ? target.minNegoPrice
          : prod?.minNegoPrice
          ? target.unitFactorToBase
            ? Math.round(prod.minNegoPrice * target.unitFactorToBase)
            : prod.minNegoPrice
          : 0;
      if (minFloor > 0 && cleanPrice < minFloor) {
        notify(
          `Harga nego minimal untuk "${target.name}" adalah Rp ${minFloor.toLocaleString('id-ID')}.`,
          'error'
        );
        return;
      }

      setDraft((prev) => ({
        ...prev,
        items: prev.items.map((it) => {
          if (it.lineId !== lineId) return it;
          const updated: CartItem = {
            ...it,
            originalUnitPrice: it.originalUnitPrice ?? it.unitPrice,
            unitPrice: cleanPrice,
            isNegotiated: true,
            appliedWholesaleMinQty: undefined,
          };
          if (updated.commissionEmployeeId) {
            updated.commissionAmount = calcCartItemCommission(updated);
          }
          return updated;
        }),
      }));
    },
    [draft.items, state.products, state.settings.priceCategories, notify]
  );

  const updateCartItemUnit = useCallback(
    (lineId: string, unitId: string | null) => {
      const target = draft.items.find((it) => it.lineId === lineId);
      if (!target) return;
      const prod = state.products.find((p) => p.id === target.productId);
      if (!prod) return;
      const unitOpt = unitId ? prod.multiUnits?.find((u) => u.id === unitId) : undefined;
      const nextFactor = unitOpt ? getUnitFactorToBase(unitOpt) : 1;
      const nextUnitName = unitOpt ? unitOpt.name : prod.unit;
      const modsTotal = (target.modifiers || []).reduce(
        (s, m) => s + (m.price || 0) * (m.qty || 1),
        0
      );

      setDraft((prev) => ({
        ...prev,
        items: prev.items.map((it) => {
          if (it.lineId !== lineId) return it;
          const base = getUnitBaseSellPrice(
            prod,
            prev.orderType,
            state.settings.priceCategories,
            it.variantName,
            unitOpt
          );
          const wsRes = resolveWholesaleTierPrice(prod, it.qty, base, unitOpt?.id);
          const nextCost = unitOpt
            ? unitOpt.cost !== undefined && Number.isFinite(unitOpt.cost)
              ? Math.max(0, Math.round(unitOpt.cost))
              : Math.round((prod.cost || 0) * nextFactor)
            : prod.cost;
          const updated: CartItem = {
            ...it,
            sku: unitOpt?.sku || prod.sku,
            unitId: unitOpt?.id,
            unitName: nextUnitName,
            unitFactorToBase: nextFactor !== 1 ? nextFactor : undefined,
            originalUnitPrice: Math.max(0, base + modsTotal),
            unitPrice: Math.max(0, wsRes.unitPrice + modsTotal),
            cost: nextCost,
            isNegotiated: false,
            appliedWholesaleMinQty: wsRes.matchedTier?.minQty,
            minNegoPrice:
              prod.allowNego && prod.minNegoPrice && prod.minNegoPrice > 0
                ? unitOpt
                  ? Math.round(prod.minNegoPrice * nextFactor)
                  : prod.minNegoPrice
                : undefined,
          };
          if (updated.commissionEmployeeId) {
            updated.commissionAmount = calcCartItemCommission(updated);
          }
          return updated;
        }),
      }));
    },
    [draft.items, state.products, state.settings.priceCategories]
  );

  const updateCartItemDiscount = useCallback(
    (lineId: string, discountType: DiscountType, discountValue: number) => {
      const cleanVal = Math.max(0, discountValue || 0);
      setDraft((prev) => ({
        ...prev,
        items: prev.items.map((it) => {
          if (it.lineId !== lineId) return it;
          const updated: CartItem = {
            ...it,
            discountType,
            discountValue: discountType === 'percent' ? Math.min(100, cleanVal) : cleanVal,
          };
          if (updated.commissionEmployeeId) {
            updated.commissionAmount = calcCartItemCommission(updated);
          }
          return updated;
        }),
      }));
    },
    []
  );

  const updateCartItemVariant = useCallback(
    (lineId: string, variantName: string, priceDelta: number) => {
      const target = draft.items.find((it) => it.lineId === lineId);
      if (!target) return;
      const product = state.products.find((p) => p.id === target.productId);
      const modsTotal = (target.modifiers || []).reduce(
        (s, m) => s + (m.price || 0) * (m.qty || 1),
        0
      );
      const resolvedBase = product
        ? computeProductSellPrice(
            product,
            draft.orderType,
            state.settings.priceCategories,
            variantName || undefined
          )
        : Math.max(0, target.unitPrice - modsTotal + priceDelta);
      const nextUnitPrice = Math.max(0, resolvedBase + modsTotal);

      if (draft.editingOrderId && target.isSavedLine && !canEditSavedBills && !canVoidOrders) {
        setPendingApprovalPrompt({
          orderId: draft.editingOrderId,
          orderNumber: draft.editingOrderNumber || draft.editingOrderId,
          type: 'update_saved_item',
          actionSummary: `Ubah varian "${target.name}" -> ${variantName || 'Reguler'}`,
          targetLineId: target.lineId,
          targetItemName: target.name,
          nextVariantName: variantName || undefined,
          nextUnitPrice,
          nextModifiers: target.modifiers,
        });
        return;
      }

      setDraft((prev) => ({
        ...prev,
        items: prev.items.map((it) => {
          if (it.lineId !== lineId) return it;
          const updated: CartItem = {
            ...it,
            variantName: variantName || undefined,
            unitPrice: nextUnitPrice,
          };
          if (updated.commissionEmployeeId) {
            updated.commissionAmount = calcCartItemCommission(updated);
          }
          return updated;
        }),
      }));
      notify(`Varian "${target.name}" diubah ke ${variantName || 'Reguler'}.`, 'info');
    },
    [
      draft.items,
      draft.orderType,
      draft.editingOrderId,
      draft.editingOrderNumber,
      state.products,
      state.settings.priceCategories,
      canEditSavedBills,
      canVoidOrders,
      notify,
    ]
  );

  const updateCartItemModifiers = useCallback(
    (lineId: string, modifiers: CartItemModifier[]) => {
      const target = draft.items.find((it) => it.lineId === lineId);
      if (!target) return;
      const product = state.products.find((p) => p.id === target.productId);
      const oldModsTotal = (target.modifiers || []).reduce(
        (s, m) => s + (m.price || 0) * (m.qty || 1),
        0
      );
      const baseWithVariant = product
        ? computeProductSellPrice(
            product,
            draft.orderType,
            state.settings.priceCategories,
            target.variantName
          )
        : Math.max(0, target.unitPrice - oldModsTotal);
      const nextMods = modifiers.map((m) => ({
        id: m.id,
        name: m.name,
        price: m.price,
        ...(m.qty && m.qty > 1 ? { qty: m.qty } : {}),
      }));
      const nextModsTotal = nextMods.reduce(
        (s, m) => s + (m.price || 0) * (m.qty || 1),
        0
      );
      const nextUnitPrice = Math.max(0, baseWithVariant + nextModsTotal);

      if (draft.editingOrderId && target.isSavedLine && !canEditSavedBills && !canVoidOrders) {
        setPendingApprovalPrompt({
          orderId: draft.editingOrderId,
          orderNumber: draft.editingOrderNumber || draft.editingOrderId,
          type: 'update_saved_item',
          actionSummary: `Ubah modifier "${target.name}"`,
          targetLineId: target.lineId,
          targetItemName: target.name,
          nextVariantName: target.variantName,
          nextUnitPrice,
          nextModifiers: nextMods.length > 0 ? nextMods : undefined,
        });
        return;
      }

      setDraft((prev) => ({
        ...prev,
        items: prev.items.map((it) => {
          if (it.lineId !== lineId) return it;
          const updated: CartItem = {
            ...it,
            modifiers: nextMods.length > 0 ? nextMods : undefined,
            unitPrice: nextUnitPrice,
          };
          if (updated.commissionEmployeeId) {
            updated.commissionAmount = calcCartItemCommission(updated);
          }
          return updated;
        }),
      }));
    },
    [
      draft.items,
      draft.orderType,
      draft.editingOrderId,
      draft.editingOrderNumber,
      state.products,
      state.settings.priceCategories,
      canEditSavedBills,
      canVoidOrders,
    ]
  );

  const setCartItemCommissionEmployee = useCallback(
    (lineId: string, employeeId: string | null) => {
      const emp = employeeId
        ? state.employees.find((e) => e.id === employeeId)
        : undefined;
      setDraft((prev) => ({
        ...prev,
        items: prev.items.map((it) => {
          if (it.lineId !== lineId) return it;
          const prod = state.products.find((p) => p.id === it.productId);
          const commType = it.commissionType || prod?.commissionType || 'percent';
          const commVal = it.commissionValue ?? prod?.commissionValue ?? 0;
          if (!emp) {
            return {
              ...it,
              commissionEmployeeId: undefined,
              commissionEmployeeName: undefined,
              commissionAmount: 0,
            };
          }
          const updated: CartItem = {
            ...it,
            commissionEmployeeId: emp.id,
            commissionEmployeeName: emp.name,
            commissionType: commType,
            commissionValue: commVal,
          };
          updated.commissionAmount = calcCartItemCommission(updated);
          return updated;
        }),
      }));
    },
    [state.employees, state.products]
  );

  const setDraftDefaultCommissionEmployee = useCallback(
    (employeeId: string | null) => {
      const emp = employeeId
        ? state.employees.find((e) => e.id === employeeId)
        : undefined;
      setDraft((prev) => ({
        ...prev,
        defaultCommissionEmployeeId: emp?.id,
        items: prev.items.map((it) => {
          if (!emp || it.commissionEmployeeId) return it;
          const prod = state.products.find((p) => p.id === it.productId);
          if (!prod?.commissionEnabled) return it;
          const commType = it.commissionType || prod.commissionType || 'percent';
          const commVal = it.commissionValue ?? prod.commissionValue ?? 0;
          const updated: CartItem = {
            ...it,
            commissionEmployeeId: emp.id,
            commissionEmployeeName: emp.name,
            commissionType: commType,
            commissionValue: commVal,
          };
          updated.commissionAmount = calcCartItemCommission(updated);
          return updated;
        }),
      }));
    },
    [state.employees, state.products]
  );

  const setDraftMeta = useCallback(
    (patch: Partial<Omit<ActiveDraft, 'items'>>) => {
      setDraft((prev) => {
        const nextOrderType = patch.orderType ?? prev.orderType;
        const shouldRecalcPrices = Boolean(
          patch.orderType && patch.orderType !== prev.orderType
        );
        const nextItems = shouldRecalcPrices
          ? prev.items.map((it) => {
              if (it.isCustom || it.isPointReward || it.isPromoGift) return it;
              const prod = state.products.find((p) => p.id === it.productId);
              if (!prod) return it;
              const modsTotal = (it.modifiers || []).reduce(
                (s, m) => s + (m.price || 0) * (m.qty || 1),
                0
              );
              if (it.printAreaM2 && it.printAreaM2 > 0) {
                const nextPerM2 = computeProductSellPrice(
                  prod,
                  nextOrderType,
                  state.settings.priceCategories,
                  it.printMaterialName || it.variantName
                );
                const nextUnitPrice = Math.max(
                  0,
                  Math.round(it.printAreaM2 * nextPerM2) + modsTotal
                );
                const updated: CartItem = {
                  ...it,
                  unitPrice: nextUnitPrice,
                  printPricePerM2: nextPerM2,
                };
                if (updated.commissionEmployeeId) {
                  updated.commissionAmount = calcCartItemCommission(updated);
                }
                return updated;
              }
              const nextBase = computeProductSellPrice(
                prod,
                nextOrderType,
                state.settings.priceCategories,
                it.variantName
              );
              const resolvedBase =
                prod.printPricingMode === 'tiered' && prod.printTiers?.length
                  ? resolveTieredUnitPrice(nextBase, it.qty, prod.printTiers).unitPrice
                  : nextBase;
              const nextUnitPrice = Math.max(0, resolvedBase + modsTotal);
              const updated: CartItem = { ...it, unitPrice: nextUnitPrice };
              if (updated.commissionEmployeeId) {
                updated.commissionAmount = calcCartItemCommission(updated);
              }
              return updated;
            })
          : prev.items;
        return { ...prev, ...patch, items: nextItems };
      });
    },
    [state.products, state.settings.priceCategories]
  );

  const selectDraftCustomer = useCallback(
    (customerId: string | null) => {
      if (!customerId) {
        setDraft((prev) => ({
          ...prev,
          customerId: undefined,
          customerPhone: '',
          pointsToRedeem: 0,
          selectedPointDiscountRewardId: undefined,
        }));
        return;
      }
      const cust = state.customers.find((c) => c.id === customerId);
      if (!cust) return;
      setDraft((prev) => ({
        ...prev,
        customerId: cust.id,
        customerName: cust.name,
        customerPhone: cust.phone,
        pointsToRedeem: 0,
        selectedPointDiscountRewardId: undefined,
      }));
    },
    [state.customers]
  );

  const clearDraft = useCallback(() => {
    setDraft(createEmptyDraft(state.settings.businessType || 'fnb'));
  }, [state.settings.businessType]);

  const getNextOrderMeta = useCallback(() => {
    const today = new Date().toISOString().slice(0, 10);
    const nextOrderNumber = formatCustomOrderNumber({
      prefix: state.settings.orderNumberPrefix,
      includeDate: state.settings.orderNumberIncludeDate,
      seqNumber: state.settings.orderNumberNext,
    });
    const nextQueue = state.settings.autoQueueNumber
      ? state.settings.queueLastDate === today
        ? (state.settings.queueCounter || 0) + 1
        : 1
      : undefined;
    return { nextOrderNumber, nextQueue, today };
  }, [state.settings]);

  const buildPreviewOrder = useCallback((): Order => {
    const { tablesEnabled } = getBusinessFeatures(state.settings);
    const tableObj = tablesEnabled ? state.tables.find((t) => t.id === draft.tableId) : undefined;
    const { nextOrderNumber, nextQueue } = getNextOrderMeta();
    const existing = draft.editingOrderId
      ? state.orders.find((o) => o.id === draft.editingOrderId)
      : null;
    return {
      id: draft.editingOrderId || uid('ord'),
      orderNumber: draft.editingOrderNumber || nextOrderNumber,
      queueNumber: existing?.queueNumber ?? nextQueue,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: 'open',
      orderType: draft.orderType,
      tableId: tablesEnabled && draft.orderType === 'Dine In' ? draft.tableId || undefined : undefined,
      tableName: tablesEnabled && draft.orderType === 'Dine In' ? tableObj?.name : undefined,
      customerId: draft.customerId,
      customerName: draft.customerName.trim(),
      customerPhone: draft.customerPhone?.trim() || undefined,
      guestCount: Math.max(1, draft.guestCount || 1),
      cashierId: currentUser?.id || 'usr_kasir1',
      cashierName: currentUser?.name || 'Kasir',
      shiftId: activeShift?.id,
      items: draft.items.map((it) =>
        it.commissionEmployeeId
          ? { ...it, commissionAmount: calcCartItemCommission(it) }
          : it
      ),
      subtotal: draftTotals.subtotal,
      discountAmount: draftTotals.discountAmount,
      itemDiscountTotal: draftTotals.itemDiscountTotal,
      promoDiscountAmount: draftTotals.promoDiscountAmount,
      appliedPromos: draftTotals.appliedPromos.length ? draftTotals.appliedPromos : undefined,
      couponId: draftTotals.couponId,
      couponCode: draftTotals.couponDiscountAmount > 0 ? draftTotals.couponCode : undefined,
      couponDiscountAmount: draftTotals.couponDiscountAmount || undefined,
      pointsRedeemed: draftTotals.pointsRedeemed || undefined,
      pointsDiscountAmount: draftTotals.pointsDiscountAmount || undefined,
      pointRewardPointsUsed: draftTotals.rewardPointsUsed || undefined,
      pointDiscountRewardId: draft.selectedPointDiscountRewardId || undefined,
      pointDiscountRewardLabel: draftTotals.pointDiscountRewardLabel || undefined,
      pointDiscountRewardPoints: draftTotals.pointDiscountRewardPoints || undefined,
      billDiscountType: draft.billDiscountType,
      billDiscountValue: draft.billDiscountValue,
      billDiscountAmount: draftTotals.billDiscountAmount,
      taxAmount: draftTotals.taxAmount,
      serviceAmount: draftTotals.serviceAmount,
      total: draftTotals.total,
      commissionTotal: draft.items.reduce(
        (s, it) => s + (it.commissionEmployeeId ? calcCartItemCommission(it) : 0),
        0
      ),
      payments: [],
      notes: draft.notes,
    };
  }, [draft, draftTotals, state.tables, state.orders, state.settings, getNextOrderMeta, currentUser, activeShift]);

    const dispatchTenantOrder = useCallback(
      async (
        order: Order,
        onlyNewItems = true,
        allCombinedItems?: CartItem[]
      ): Promise<TenantPrintJob[]> => {
        const supportsAreas = getBusinessFeatures(state.settings).supportsPrinterAreas;
        const createdJobs: TenantPrintJob[] = [];

        // 1. Per-tenant / area printers (Bar, Dapur, Booth, Label, etc.) controlled by each area's autoPrintOnOrder
        if (state.printerAreas.length > 0) {
          const grouped = groupOrderItemsByPrinterArea(
            order,
            state.products,
            state.printerAreas,
            onlyNewItems
          );

          for (const { printer, items } of grouped) {
            const targetEndpoint =
              printer.connectionType === 'LAN' || printer.connectionType === 'WiFi'
                ? `${printer.ipAddress}:${printer.port}`
                : printer.connectionType === 'USB'
                ? `USB: ${printer.usbDeviceName || 'Auto USB'}`
                : printer.connectionType === 'Bluetooth' && printer.bluetoothDeviceName
                ? `BT: ${printer.bluetoothDeviceName}`
                : printer.connectionType;
            const baseJob = {
              id: uid('tpj'),
              createdAt: new Date().toISOString(),
              orderNumber: order.orderNumber,
              orderType: order.orderType,
              tableName: order.tableName,
              customerName: order.customerName?.trim() || '-',
              cashierName: order.cashierName || currentUser?.name || 'Kasir',
              printerAreaId: printer.id,
              printerName: printer.name,
              tenantName: printer.tenantName,
              connectionType: printer.connectionType,
              targetEndpoint,
              paperSize: printer.paperSize,
              items,
            };
            const res = await sendJobToTenantPrinter(printer, baseJob, state.settings);
            if (res.status === 'failed' && res.noPrinterConnected) {
              continue;
            }
            if (res.status === 'failed') {
              notify(res.statusMessage, 'error');
              triggerPrinterAlert(res.statusMessage);
            }
            createdJobs.push({
              ...baseJob,
              status: res.status,
              statusMessage: res.statusMessage,
            });
          }
        }

        // 2. Combined Checker Order (CO)
        const combinedItems =
          allCombinedItems && allCombinedItems.length > 0 ? allCombinedItems : order.items;
        const coSlot = resolvePrinterSlotConfig(state.settings, 'co', state.printerAreas);
        const coAreas = state.printerAreas.filter(
          (pa) => pa.active && pa.autoPrintOnOrder && pa.printerRole === 'CO'
        );
        const coHasExplicitSlotTarget = Boolean(
          state.settings.coPrinterConfig?.bluetoothDeviceId ||
            state.settings.coPrinterConfig?.ipAddress?.trim() ||
            state.settings.coPrinterConfig?.usbDeviceId
        );
        if (
          (supportsAreas || coHasExplicitSlotTarget || coAreas.length > 0) &&
          coSlot.enabled &&
          coSlot.autoPrintOnOrder &&
          state.settings.coPrinterDeviceId !== 'none' &&
          combinedItems.length > 0
        ) {
          for (const coArea of coAreas) {
            const targetEndpoint =
              coArea.connectionType === 'LAN' || coArea.connectionType === 'WiFi'
                ? `${coArea.ipAddress}:${coArea.port}`
                : coArea.connectionType === 'USB'
                ? `USB: ${coArea.usbDeviceName || 'Auto USB'}`
                : coArea.connectionType === 'Bluetooth' && coArea.bluetoothDeviceName
                ? `BT: ${coArea.bluetoothDeviceName}`
                : coArea.connectionType;
            const coJobBase = {
              id: uid('tpj'),
              createdAt: new Date().toISOString(),
              orderNumber: order.orderNumber,
              orderType: order.orderType,
              tableName: order.tableName,
              customerName: order.customerName?.trim() || '-',
              cashierName: order.cashierName || currentUser?.name || 'Kasir',
              printerAreaId: coArea.id,
              printerName: coArea.name,
              tenantName: 'CHECKER (CO)',
              connectionType: coArea.connectionType,
              targetEndpoint,
              paperSize: coArea.paperSize,
              items: combinedItems,
            };
            const res = await sendJobToTenantPrinter(coArea, coJobBase, state.settings);
            if (res.status === 'failed' && res.noPrinterConnected) {
              continue;
            }
            if (res.status === 'failed') {
              notify(res.statusMessage, 'error');
              triggerPrinterAlert(res.statusMessage);
            }
            createdJobs.push({
              ...coJobBase,
              status: res.status,
              statusMessage: res.statusMessage,
            });
          }

          const shouldDispatchCoSlot =
            coAreas.length === 0 ||
            coHasExplicitSlotTarget ||
            (isBluetoothModule(coSlot.printerModule) &&
              canAutoPrintBluetoothDevice(coSlot.bluetoothDeviceId));

          if (shouldDispatchCoSlot) {
            const btPrefs = getBluetoothPrefs();
            const coOrderForBytes: Order = { ...order, items: combinedItems };
            const coConnType = isUsbModule(coSlot.printerModule)
              ? ('USB' as const)
              : isNetworkModule(coSlot.printerModule)
              ? coSlot.printerModule === 'wifi'
                ? ('WiFi' as const)
                : ('LAN' as const)
              : ('Bluetooth' as const);

            const coEndpoint = isUsbModule(coSlot.printerModule)
              ? `USB: ${coSlot.usbDeviceName || 'Auto USB'}`
              : isNetworkModule(coSlot.printerModule)
              ? `${coSlot.ipAddress || '-'}:${coSlot.port || 9100}`
              : coSlot.bluetoothDeviceName
              ? `BT: ${coSlot.bluetoothDeviceName}`
              : 'Bluetooth Kasir';

            const coRes =
              coSlot.printerType === 'label'
                ? await dispatchMultipleJobsToSlot(
                    coSlot,
                    buildLabelStickerJobs(coOrderForBytes, state.settings, {
                      labelSize: coSlot.labelSize || '40x30mm',
                      labelProtocol: coSlot.labelProtocol || 'tspl',
                      paperSize: coSlot.paperSize,
                      autoCut: coSlot.autoCut !== false,
                    }),
                    'Captain Order (CO)'
                  )
                : await dispatchBytesToSlot(
                    coSlot,
                    buildEscPosTenantTicket({
                      tenantName: 'CHECKER (CO)',
                      printerName: 'Printer Captain Order (CO)',
                      orderNumber: order.orderNumber,
                      createdAt: order.createdAt,
                      orderType: order.orderType,
                      tableName: order.tableName,
                      customerName: order.customerName?.trim() || '-',
                      cashierName: order.cashierName || currentUser?.name || 'Kasir',
                      items: combinedItems,
                      paperSize: coSlot.paperSize || btPrefs.paperSize,
                      autoCut: coSlot.autoCut !== false,
                      outletName: state.settings.outletName,
                    }),
                    'Captain Order (CO)'
                  );
            if (!coRes.ok && !coRes.noPrinterConnected) {
              createdJobs.push({
                id: uid('tpj'),
                createdAt: new Date().toISOString(),
                orderNumber: order.orderNumber,
                orderType: order.orderType,
                tableName: order.tableName,
                customerName: order.customerName?.trim() || '-',
                cashierName: order.cashierName || currentUser?.name || 'Kasir',
                printerAreaId: 'co_kasir_slot',
                printerName: 'Captain Order (CO)',
                tenantName: 'CHECKER (CO)',
                connectionType: coConnType,
                targetEndpoint: coEndpoint,
                paperSize: coSlot.paperSize || btPrefs.paperSize,
                items: combinedItems,
                status: 'failed',
                statusMessage: coRes.message,
              });
              notify(coRes.message, 'error');
              triggerPrinterAlert(coRes.message);
            } else if (coRes.ok) {
              createdJobs.push({
                id: uid('tpj'),
                createdAt: new Date().toISOString(),
                orderNumber: order.orderNumber,
                orderType: order.orderType,
                tableName: order.tableName,
                customerName: order.customerName?.trim() || '-',
                cashierName: order.cashierName || currentUser?.name || 'Kasir',
                printerAreaId: 'co_kasir_slot',
                printerName: 'Captain Order (CO)',
                tenantName: 'CHECKER (CO)',
                connectionType: coConnType,
                targetEndpoint: coEndpoint,
                paperSize: coSlot.paperSize || btPrefs.paperSize,
                items: combinedItems,
                status: 'sent',
                statusMessage: coRes.message,
              });
            }
          }
        }

        // 3. Dedicated Label Printer (Sticker per cup / menu item)
        const labelSlot = resolvePrinterSlotConfig(state.settings, 'label', state.printerAreas);
        const labelItems = order.items.filter((it) => {
          const prod = state.products.find((p) => p.id === it.productId);
          return prod?.printLabel !== false;
        });
        if (labelSlot.enabled && labelSlot.autoPrintOnOrder && labelItems.length > 0) {
          const labelOrder =
            labelItems.length === order.items.length ? order : { ...order, items: labelItems };
          const lblRes = await dispatchOrderToLabelSlot(labelOrder, state.settings);
          const lblConnType = isUsbModule(labelSlot.printerModule)
            ? ('USB' as const)
            : isNetworkModule(labelSlot.printerModule)
            ? labelSlot.printerModule === 'wifi'
              ? ('WiFi' as const)
              : ('LAN' as const)
            : ('Bluetooth' as const);
          if (lblRes.ok || !lblRes.noPrinterConnected) {
            createdJobs.push({
              id: uid('tpj'),
              createdAt: new Date().toISOString(),
              orderNumber: order.orderNumber,
              orderType: order.orderType,
              tableName: order.tableName,
              customerName: order.customerName?.trim() || '-',
              cashierName: order.cashierName || currentUser?.name || 'Kasir',
              printerAreaId: 'label_slot',
              printerName: 'Printer Label',
              tenantName: 'LABEL MENU',
              connectionType: lblConnType,
              targetEndpoint: isNetworkModule(labelSlot.printerModule)
                ? `${labelSlot.ipAddress || '-'}:${labelSlot.port || 9100}`
                : isUsbModule(labelSlot.printerModule)
                ? `USB: ${labelSlot.usbDeviceName || 'Auto USB'}`
                : labelSlot.bluetoothDeviceName || 'Bluetooth Label',
              paperSize: labelSlot.paperSize || '58mm',
              items: labelItems,
              status: lblRes.ok ? 'sent' : 'failed',
              statusMessage: lblRes.message,
            });
            if (!lblRes.ok) {
              notify(lblRes.message, 'error');
              triggerPrinterAlert(lblRes.message);
            }
          }
        }

        if (createdJobs.length > 0) {
          setState((prev) => ({
            ...prev,
            tenantPrintJobs: [...createdJobs, ...prev.tenantPrintJobs].slice(0, 100),
          }));
        }
        return createdJobs;
      },
      [state.products, state.printerAreas, state.settings, currentUser, notify, triggerPrinterAlert]
    );

    const saveDraftAsOpenOrder = useCallback((): Order | null => {
    if (state.settings.requireShiftBeforeOrder && !activeShift) {
      notify('Wajib mulai shift terlebih dahulu sebelum membuat orderan.', 'error');
      return null;
    }
    if (draft.items.length === 0) {
      notify('Keranjang masih kosong.', 'error');
      return null;
    }
    const { tablesEnabled, supportsPrinterAreas } = getBusinessFeatures(state.settings);
    if (tablesEnabled && state.settings.requireTableForDineIn && draft.orderType === 'Dine In' && !draft.tableId) {
      notify('Wajib pilih meja untuk pesanan Dine In.', 'error');
      return null;
    }
    const nowIso = new Date().toISOString();
    const tableObj = tablesEnabled ? state.tables.find((t) => t.id === draft.tableId) : undefined;
    const isUpdate = Boolean(draft.editingOrderId);
    const existing = isUpdate ? state.orders.find((o) => o.id === draft.editingOrderId) : null;
    const rawItemsSnapshot = draft.items;
    const { nextOrderNumber, nextQueue, today } = getNextOrderMeta();

    const order: Order = {
      id: existing?.id || uid('ord'),
      orderNumber: existing?.orderNumber || nextOrderNumber,
      queueNumber: existing?.queueNumber ?? nextQueue,
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
      status: 'open',
      orderType: draft.orderType,
      tableId: tablesEnabled && draft.orderType === 'Dine In' ? draft.tableId || undefined : undefined,
      tableName: tablesEnabled && draft.orderType === 'Dine In' ? tableObj?.name : undefined,
      customerId: draft.customerId,
      customerName: draft.customerName.trim(),
      customerPhone: draft.customerPhone?.trim() || undefined,
      guestCount: Math.max(1, draft.guestCount || 1),
      cashierId: currentUser?.id || 'usr_kasir1',
      cashierName: currentUser?.name || 'Kasir',
      shiftId: activeShift?.id,
      items: rawItemsSnapshot.map((it) => ({
        ...it,
        isSavedLine: true,
        ...(it.commissionEmployeeId
          ? { commissionAmount: calcCartItemCommission(it) }
          : {}),
      })),
      subtotal: draftTotals.subtotal,
      discountAmount: draftTotals.discountAmount,
      itemDiscountTotal: draftTotals.itemDiscountTotal,
      promoDiscountAmount: draftTotals.promoDiscountAmount,
      appliedPromos: draftTotals.appliedPromos.length ? draftTotals.appliedPromos : undefined,
      pointsRedeemed: draftTotals.pointsRedeemed || undefined,
      pointsDiscountAmount: draftTotals.pointsDiscountAmount || undefined,
      pointRewardPointsUsed: draftTotals.rewardPointsUsed || undefined,
      pointDiscountRewardId: draft.selectedPointDiscountRewardId || undefined,
      pointDiscountRewardLabel: draftTotals.pointDiscountRewardLabel || undefined,
      pointDiscountRewardPoints: draftTotals.pointDiscountRewardPoints || undefined,
      billDiscountType: draft.billDiscountType,
      billDiscountValue: draft.billDiscountValue,
      billDiscountAmount: draftTotals.billDiscountAmount,
      taxAmount: draftTotals.taxAmount,
      serviceAmount: draftTotals.serviceAmount,
      total: draftTotals.total,
      commissionTotal: rawItemsSnapshot.reduce(
        (s, it) => s + (it.commissionEmployeeId ? calcCartItemCommission(it) : 0),
        0
      ),
      payments: [],
      notes: draft.notes,
    };

    setState((prev) => {
      const filteredOrders = prev.orders.filter((o) => o.id !== order.id);
      const nextTables = prev.tables.map((t) => {
        if (existing?.tableId && t.id === existing.tableId && t.id !== order.tableId) {
          return { ...t, status: 'available' as const, activeOrderId: undefined, timer: undefined };
        }
        if (order.tableId && t.id === order.tableId) {
          return { ...t, status: 'occupied' as const, activeOrderId: order.id };
        }
        return t;
      });
      const nextSettings = !existing
        ? {
            ...prev.settings,
            orderNumberNext: (prev.settings.orderNumberNext || 1) + 1,
            ...(nextQueue !== undefined ? { queueLastDate: today, queueCounter: nextQueue } : {}),
          }
        : prev.settings;
      return {
        ...prev,
        orders: [order, ...filteredOrders],
        tables: nextTables,
        settings: nextSettings,
      };
    });

    appendLog(
      isUpdate ? 'Update Order Tersimpan' : 'Simpan Order',
      `${order.orderNumber} (${order.tableName || order.orderType}) total ${order.total}`,
      'order'
    );

    if (state.settings.autoSync && state.settings.gasWebhookUrl.trim()) {
      syncOrderToGAS(state.settings.gasWebhookUrl, order).then(() => {
        setPendingSyncCount(loadSyncQueue().length);
      });
    }

    // Dispatch newly inputted items to area printers, CO, and dedicated Label printer
    void dispatchTenantOrder({ ...order, items: rawItemsSnapshot }, true, order.items);

    // Auto-print Pre-Bill if autoPrintBill enabled (all modules: BT General/L, Network/L, WiFi, USB)
    if (state.settings.autoPrintBill) {
      const billAreas = state.printerAreas.filter(
        (pa) => pa.active && pa.autoPrintOnOrder && pa.printerRole === 'Bill'
      );
      for (const area of billAreas) {
        void dispatchFullReceiptToPrinterArea(area, order, state.settings, true).then((res) => {
          if (!res.ok && !res.noPrinterConnected) {
            notify(res.message, 'error');
            triggerPrinterAlert(res.message);
          }
        });
      }
      if (billAreas.length === 0 || Boolean(state.settings.mainPrinterConfig)) {
        void dispatchOrderToMainSlot(order, state.settings, state.printerAreas, true).then((res) => {
          if (!res.ok && !res.noPrinterConnected) {
            notify(res.message, 'error');
            triggerPrinterAlert(res.message);
          }
        });
      }
    }

    setDraft(createEmptyDraft(state.settings.businessType || 'fnb'));
    return order;
  }, [
    draft,
    draftTotals,
    state.tables,
    state.orders,
    state.printerAreas,
    state.settings,
    currentUser,
    activeShift,
    getNextOrderMeta,
    appendLog,
    notify,
    triggerPrinterAlert,
    dispatchTenantOrder,
  ]);

  const confirmPendingNav = useCallback(
    (saveFirst: boolean) => {
      const target = pendingNavTarget;
      if (!target) return;
      if (saveFirst) {
        const saved = saveDraftAsOpenOrder();
        if (!saved) return;
      } else {
        setDraft(createEmptyDraft(state.settings.businessType || 'fnb'));
      }
      setPendingNavTarget(null);
      _setActiveNav(target);
    },
    [pendingNavTarget, saveDraftAsOpenOrder, state.settings.businessType]
  );

  const cancelPendingNav = useCallback(() => {
    setPendingNavTarget(null);
  }, []);

  const loadOrderToDraft = useCallback(
    (orderId: string) => {
      const ord = stateRef.current.orders.find(
        (o) => o.id === orderId || (o.onlineOrderId && o.onlineOrderId === orderId)
      );
      if (!ord) return;
      const legacyItemSum = ord.items.reduce((s, it) => s + calcCartLineDiscount(it), 0);
      const fallbackBillAmt = Math.max(
        0,
        (ord.discountAmount || 0) -
          legacyItemSum -
          (ord.promoDiscountAmount || 0) -
          (ord.couponDiscountAmount || 0)
      );
      setDraft({
        editingOrderId: ord.id,
        editingOrderNumber: ord.orderNumber,
        orderType: ord.orderType,
        tableId: ord.tableId || '',
        customerId: ord.customerId,
        customerName: ord.customerName,
        customerPhone: ord.customerPhone || '',
        guestCount: ord.guestCount || 1,
        discountAmount: ord.billDiscountAmount ?? fallbackBillAmt,
        billDiscountType: ord.billDiscountType || 'amount',
        billDiscountValue: ord.billDiscountValue ?? (ord.billDiscountAmount ?? fallbackBillAmt),
        couponCode: ord.couponCode || undefined,
        pointsToRedeem: Math.max(
          0,
          (ord.pointsRedeemed || 0) -
            (ord.pointRewardPointsUsed || 0) -
            (ord.pointDiscountRewardPoints || 0)
        ),
        selectedPointDiscountRewardId: ord.pointDiscountRewardId || undefined,
        notes: ord.notes || '',
        items: syncAutoPromoGiftItems(
          ord.items.map((it) => ({ ...it, isSavedLine: true })),
          state.products,
          state.promos,
          currentUser || undefined
        ),
      });
      _setActiveNav('pos');
      notify(`Order ${ord.orderNumber} dimuat ke kasir.`, 'info');
    },
    [state.orders, state.products, state.promos, currentUser, notify]
  );

  // Helper to apply/restore multi-unit + m² + material variant + recipe + bundle stock cleanly and generate StockMovement records
  const adjustInventoryForOrder = useCallback(
    (
      prevProducts: Product[],
      prevIngredients: Ingredient[],
      orderItems: CartItem[],
      direction: 'deduct' | 'restore',
      meta?: { orderNumber?: string; actorName?: string; note?: string }
    ): { nextProducts: Product[]; nextIngredients: Ingredient[]; movements: StockMovement[] } => {
      const sign = direction === 'deduct' ? -1 : 1;
      const moveType: StockMovementType = direction === 'deduct' ? 'sale' : 'void';
      const nowIso = new Date().toISOString();
      const actorName = meta?.actorName || currentUser?.name || 'Kasir';
      const movements: StockMovement[] = [];

      const getItemStockQty = (it: CartItem) =>
        it.qty *
        (it.printAreaM2 && it.printAreaM2 > 0 ? it.printAreaM2 : 1) *
        (it.unitFactorToBase && it.unitFactorToBase > 0 ? it.unitFactorToBase : 1);

      const bundleComponentTotals = new Map<string, number>();
      for (const p of prevProducts) {
        const soldUnits = orderItems
          .filter((it) => it.productId === p.id)
          .reduce((s, it) => s + getItemStockQty(it), 0);
        if (soldUnits > 0 && p.bundleItems && p.bundleItems.length > 0) {
          for (const b of p.bundleItems) {
            if (!b.productId || b.qty <= 0) continue;
            bundleComponentTotals.set(
              b.productId,
              roundStock((bundleComponentTotals.get(b.productId) || 0) + b.qty * soldUnits)
            );
          }
        }
      }

      const nextIngredients = [...prevIngredients];
      const nextProducts = prevProducts.map((p) => {
        const directItems = orderItems.filter((it) => it.productId === p.id);
        const directUnits = roundStock(
          directItems.reduce((s, it) => s + getItemStockQty(it), 0)
        );
        const compUnits = bundleComponentTotals.get(p.id) || 0;

        if (directUnits > 0 && p.recipe && p.recipe.length > 0) {
          for (const rec of p.recipe) {
            const ingIdx = nextIngredients.findIndex((ig) => ig.id === rec.ingredientId);
            if (ingIdx >= 0) {
              const before = nextIngredients[ingIdx].stock;
              const delta = roundStock(rec.qty * directUnits) * sign;
              const after = Math.max(0, roundStock(before + delta));
              nextIngredients[ingIdx] = {
                ...nextIngredients[ingIdx],
                stock: after,
              };
              if (meta && delta !== 0) {
                movements.push({
                  id: uid('mv'),
                  createdAt: nowIso,
                  createdBy: actorName,
                  targetType: 'ingredient',
                  targetId: nextIngredients[ingIdx].id,
                  targetName: nextIngredients[ingIdx].name,
                  movementType: moveType,
                  qtyBefore: before,
                  qtyChange: roundStock(after - before),
                  qtyAfter: after,
                  unit: nextIngredients[ingIdx].unit,
                  reference: meta.orderNumber,
                  note: meta.note || `Resep ${p.name}`,
                });
              }
            }
          }
        }

        if (!isProductTrackedStock(p) || (directUnits <= 0 && compUnits <= 0)) {
          return p;
        }

        const unitSummary = directItems
          .map((it) => `${it.qty} ${it.unitName || p.unit}`)
          .join(', ');

        const hasPerVariantStock = (p.variants || []).some(
          (v) => typeof v.stock === 'number' && Number.isFinite(v.stock)
        );
        if (hasPerVariantStock && p.variants) {
          let fallbackProductDelta = compUnits;
          const nextVariants = p.variants.map((v) => {
            const matchingUnits = roundStock(
              directItems
                .filter((it) => (it.printMaterialName || it.variantName) === v.name)
                .reduce((s, it) => s + getItemStockQty(it), 0)
            );
            if (matchingUnits <= 0) return v;
            if (typeof v.stock === 'number' && Number.isFinite(v.stock)) {
              return {
                ...v,
                stock: Math.max(0, roundStock(v.stock + matchingUnits * sign)),
              };
            }
            fallbackProductDelta = roundStock(fallbackProductDelta + matchingUnits);
            return v;
          });

          const untrackedItemUnits = roundStock(
            directItems
              .filter(
                (it) =>
                  !nextVariants.some((v) => v.name === (it.printMaterialName || it.variantName))
              )
              .reduce((s, it) => s + getItemStockQty(it), 0)
          );
          fallbackProductDelta = roundStock(fallbackProductDelta + untrackedItemUnits);

          const trackedVariantSum = roundStock(
            nextVariants.reduce(
              (s, v) =>
                s +
                (typeof v.stock === 'number' && Number.isFinite(v.stock)
                  ? Math.max(0, v.stock)
                  : 0),
              0
            )
          );
          const allVariantsTracked = nextVariants.every(
            (v) => typeof v.stock === 'number' && Number.isFinite(v.stock)
          );
          const before = p.stock;
          const nextProductStock = allVariantsTracked
            ? Math.max(0, roundStock(trackedVariantSum + fallbackProductDelta * sign))
            : Math.max(0, roundStock(p.stock + (directUnits + compUnits) * sign));

          if (meta && nextProductStock !== before) {
            movements.push({
              id: uid('mv'),
              createdAt: nowIso,
              createdBy: actorName,
              targetType: 'product',
              targetId: p.id,
              targetName: p.name,
              movementType: moveType,
              qtyBefore: before,
              qtyChange: roundStock(nextProductStock - before),
              qtyAfter: nextProductStock,
              unit: p.unit || 'pcs',
              reference: meta.orderNumber,
              note: meta.note || (unitSummary ? `${direction === 'deduct' ? 'Terjual' : 'Batal'} ${unitSummary}` : undefined),
            });
          }

          return {
            ...p,
            stock: nextProductStock,
            variants: nextVariants,
          };
        }

        const before = p.stock;
        const totalDelta = roundStock(directUnits + compUnits) * sign;
        const after = Math.max(0, roundStock(before + totalDelta));
        if (meta && after !== before) {
          movements.push({
            id: uid('mv'),
            createdAt: nowIso,
            createdBy: actorName,
            targetType: 'product',
            targetId: p.id,
            targetName: p.name,
            movementType: moveType,
            qtyBefore: before,
            qtyChange: roundStock(after - before),
            qtyAfter: after,
            unit: p.unit || 'pcs',
            reference: meta.orderNumber,
            note:
              meta.note ||
              (compUnits > 0 && directUnits <= 0
                ? `${direction === 'deduct' ? 'Komponen bundle terjual' : 'Komponen bundle batal'}`
                : `${direction === 'deduct' ? 'Terjual' : 'Batal'} ${unitSummary}`),
          });
        }
        return { ...p, stock: after };
      });

      return { nextProducts, nextIngredients, movements };
    },
    [currentUser?.name]
  );

  // Helper to cleanly void an order (and reverse stock, COA, shift cash, deposit, & points if already paid or DP/stock reserved)
  const applyVoidOrderState = useCallback(
    (prev: PersistedState, targetOrder: Order, cleanReason: string, approverName: string): PersistedState => {
      const nowIso = new Date().toISOString();
      const wasPaid = targetOrder.status === 'paid';
      const paidAlready = getOrderPaidTotal(targetOrder);
      const hadStockDeducted = wasPaid || Boolean(targetOrder.stockDeducted);

      let nextProducts = prev.products;
      let nextIngredients = prev.ingredients;
      let nextShifts = prev.shifts;
      let nextCoa = prev.coa;
      let nextCustomers = prev.customers;
      let nextDepositTx = prev.depositTransactions;
      let nextPointTx = prev.pointTransactions;

      let nextStockMovements = prev.stockMovements;
      if (hadStockDeducted) {
        const restored = adjustInventoryForOrder(
          prev.products,
          prev.ingredients,
          targetOrder.items,
          'restore',
          { orderNumber: targetOrder.orderNumber, actorName: approverName, note: `Void: ${cleanReason}` }
        );
        nextProducts = restored.nextProducts;
        nextIngredients = restored.nextIngredients;
        if (restored.movements.length > 0) {
          nextStockMovements = [...restored.movements, ...prev.stockMovements].slice(0, 500);
        }
      }

      if (wasPaid || paidAlready > 0) {
        const cashPortion = (targetOrder.payments || [])
          .filter((p) => p.method === 'Tunai')
          .reduce((s, p) => s + p.amount, 0);
        const nonCashPortion = (targetOrder.payments || [])
          .filter((p) => p.method !== 'Tunai' && p.method !== 'Deposit')
          .reduce((s, p) => s + p.amount, 0);
        const qrisDebit = (targetOrder.payments || [])
          .filter((p) => p.method === 'QRIS' || p.method === 'Debit')
          .reduce((s, p) => s + p.amount, 0);
        const bankTransfer = (targetOrder.payments || [])
          .filter((p) => p.method === 'Transfer Bank')
          .reduce((s, p) => s + p.amount, 0);
        const depositPortion = (targetOrder.payments || [])
          .filter((p) => p.method === 'Deposit')
          .reduce((s, p) => s + p.amount, 0);
        const revenueToReverse = wasPaid ? targetOrder.total : paidAlready;

        nextShifts = prev.shifts.map((sh) => {
          if (sh.status !== 'open' || !targetOrder.shiftId || sh.id !== targetOrder.shiftId) {
            return sh;
          }
          const cashSales = Math.max(0, sh.cashSales - cashPortion);
          const nonCashSales = Math.max(0, sh.nonCashSales - nonCashPortion);
          return {
            ...sh,
            cashSales,
            nonCashSales,
            expectedCash: Math.max(
              0,
              sh.openingCash + cashSales + (sh.depositCashTopup || 0) - sh.cashExpenses
            ),
            totalOrders: Math.max(0, sh.totalOrders - 1),
          };
        });

        nextCoa = prev.coa.map((acc) => {
          if (acc.id === 'coa_kas_laci') return { ...acc, balance: Math.max(0, acc.balance - cashPortion) };
          if (acc.id === 'coa_piutang_qris') return { ...acc, balance: Math.max(0, acc.balance - qrisDebit) };
          if (acc.id === 'coa_bank_bca') return { ...acc, balance: Math.max(0, acc.balance - bankTransfer) };
          if (acc.id === 'coa_pendapatan') return { ...acc, balance: Math.max(0, acc.balance - revenueToReverse) };
          return acc;
        });

        if (targetOrder.customerId) {
          const custObj = prev.customers.find((c) => c.id === targetOrder.customerId);
          const redeemed = Math.max(0, targetOrder.pointsRedeemed || 0);
          const earned = Math.max(0, targetOrder.pointsEarned || 0);
          if (custObj) {
            nextCustomers = prev.customers.map((c) => {
              if (c.id !== targetOrder.customerId) return c;
              return {
                ...c,
                depositBalance: c.depositBalance + depositPortion,
                points: Math.max(0, c.points + redeemed - earned),
                totalSpent: Math.max(0, c.totalSpent - revenueToReverse),
                visitCount: Math.max(0, c.visitCount - 1),
                updatedAt: nowIso,
              };
            });
            if (depositPortion > 0) {
              nextDepositTx = [
                {
                  id: uid('dpt'),
                  createdAt: nowIso,
                  customerId: custObj.id,
                  customerName: custObj.name,
                  customerPhone: custObj.phone,
                  type: 'refund',
                  amount: depositPortion,
                  orderId: targetOrder.id,
                  orderNumber: targetOrder.orderNumber,
                  note: `Refund pembatalan order ${targetOrder.orderNumber}`,
                  cashierId: currentUser?.id || targetOrder.cashierId,
                  cashierName: approverName,
                },
                ...nextDepositTx,
              ];
            }
            if (redeemed > 0 || earned > 0) {
              nextPointTx = [
                {
                  id: uid('ptx'),
                  createdAt: nowIso,
                  customerId: custObj.id,
                  customerName: custObj.name,
                  type: 'adjust',
                  points: redeemed - earned,
                  orderId: targetOrder.id,
                  orderNumber: targetOrder.orderNumber,
                  note: `Koreksi poin pembatalan ${targetOrder.orderNumber}`,
                },
                ...nextPointTx,
              ];
            }
          }
        }
      }

      const nextCoupons =
        targetOrder.status === 'paid' && targetOrder.couponId
          ? prev.coupons.map((c) =>
              c.id === targetOrder.couponId
                ? { ...c, usedCount: Math.max(0, (c.usedCount || 0) - 1) }
                : c
            )
          : prev.coupons;

      return {
        ...prev,
        products: nextProducts,
        ingredients: nextIngredients,
        stockMovements: nextStockMovements,
        shifts: nextShifts,
        coa: nextCoa,
        customers: nextCustomers,
        depositTransactions: nextDepositTx,
        pointTransactions: nextPointTx,
        coupons: nextCoupons,
        orders: prev.orders.map((o) =>
          o.id === targetOrder.id
            ? {
                ...o,
                status: 'voided' as const,
                voidReason: cleanReason,
                voidedAt: nowIso,
                approvedBy: approverName,
                updatedAt: nowIso,
              }
            : o
        ),
        tables: prev.tables.map((t) =>
          t.activeOrderId === targetOrder.id || t.id === targetOrder.tableId
            ? { ...t, status: 'available' as const, activeOrderId: undefined, timer: undefined }
            : t
        ),
      };
    },
    [currentUser?.id, adjustInventoryForOrder]
  );

  // Helper to apply stock, COA, shift, customer deposit, & loyalty points when order is paid
  const applyPaidOrderSideEffects = useCallback(
    (prev: PersistedState, paidOrder: Order): PersistedState => {
      const existingOrd = prev.orders.find((o) => o.id === paidOrder.id);
      const alreadyDeducted = Boolean(paidOrder.stockDeducted || existingOrd?.stockDeducted);
      const { nextProducts, nextIngredients, movements: saleMovements } = alreadyDeducted
        ? { nextProducts: prev.products, nextIngredients: prev.ingredients, movements: [] as StockMovement[] }
        : adjustInventoryForOrder(prev.products, prev.ingredients, paidOrder.items, 'deduct', {
            orderNumber: paidOrder.orderNumber,
            actorName: paidOrder.cashierName || currentUser?.name || 'Kasir',
          });

      // Release Table if Dine In
      const nextTables = prev.tables.map((t) =>
        t.id === paidOrder.tableId || t.activeOrderId === paidOrder.id
          ? { ...t, status: 'available' as const, activeOrderId: undefined, timer: undefined }
          : t
      );

      // Update Open Shift cash/non-cash totals (Deposit already collected upon top-up)
      const cashPortion = paidOrder.payments
        .filter((p) => p.method === 'Tunai')
        .reduce((s, p) => s + p.amount, 0);
      const nonCashPortion = paidOrder.payments
        .filter((p) => p.method !== 'Tunai' && p.method !== 'Deposit')
        .reduce((s, p) => s + p.amount, 0);

      const nextShifts = prev.shifts.map((sh) => {
        if (sh.status !== 'open') return sh;
        if (!paidOrder.shiftId || sh.id !== paidOrder.shiftId) return sh;
        const cashSales = sh.cashSales + cashPortion;
        const nonCashSales = sh.nonCashSales + nonCashPortion;
        return {
          ...sh,
          cashSales,
          nonCashSales,
          expectedCash:
            sh.openingCash + cashSales + (sh.depositCashTopup || 0) - sh.cashExpenses,
          totalOrders: sh.totalOrders + 1,
        };
      });

      // Update COA balances (Deposit payments settle prepayments, not fresh drawer/bank inflows)
      const qrisDebit = paidOrder.payments
        .filter((p) => p.method === 'QRIS' || p.method === 'Debit')
        .reduce((s, p) => s + p.amount, 0);
      const bankTransfer = paidOrder.payments
        .filter((p) => p.method === 'Transfer Bank')
        .reduce((s, p) => s + p.amount, 0);

      const nextCoa = prev.coa.map((acc) => {
        if (acc.id === 'coa_kas_laci') return { ...acc, balance: acc.balance + cashPortion };
        if (acc.id === 'coa_piutang_qris') return { ...acc, balance: acc.balance + qrisDebit };
        if (acc.id === 'coa_bank_bca') return { ...acc, balance: acc.balance + bankTransfer };
        if (acc.id === 'coa_pendapatan') return { ...acc, balance: acc.balance + paidOrder.total };
        return acc;
      });

      // Update Customer Deposit Balance & Loyalty Points
      const depositPortion = paidOrder.payments
        .filter((p) => p.method === 'Deposit')
        .reduce((s, p) => s + p.amount, 0);
      let nextCustomers = prev.customers;
      let nextDepositTx = prev.depositTransactions;
      let nextPointTx = prev.pointTransactions;

      if (paidOrder.customerId) {
        const nowIso = paidOrder.paidAt || paidOrder.updatedAt || new Date().toISOString();
        const redeemed = Math.max(0, paidOrder.pointsRedeemed || 0);
        const earned = Math.max(0, paidOrder.pointsEarned || 0);
        const custObj = prev.customers.find((c) => c.id === paidOrder.customerId);

        if (custObj) {
          nextCustomers = prev.customers.map((c) => {
            if (c.id !== paidOrder.customerId) return c;
            return {
              ...c,
              depositBalance: Math.max(0, c.depositBalance - depositPortion),
              points: Math.max(0, c.points - redeemed + earned),
              totalSpent: c.totalSpent + paidOrder.total,
              visitCount: c.visitCount + 1,
              updatedAt: nowIso,
            };
          });

          if (depositPortion > 0) {
            nextDepositTx = [
              {
                id: uid('dpt'),
                createdAt: nowIso,
                customerId: custObj.id,
                customerName: custObj.name,
                customerPhone: custObj.phone,
                type: 'payment',
                amount: depositPortion,
                shiftId: paidOrder.shiftId,
                orderId: paidOrder.id,
                orderNumber: paidOrder.orderNumber,
                note: `Pembayaran order ${paidOrder.orderNumber}`,
                cashierId: paidOrder.cashierId,
                cashierName: paidOrder.cashierName,
              },
              ...nextDepositTx,
            ];
          }

          if (redeemed > 0) {
            nextPointTx = [
              {
                id: uid('ptx'),
                createdAt: nowIso,
                customerId: custObj.id,
                customerName: custObj.name,
                type: 'redeem',
                points: redeemed,
                orderId: paidOrder.id,
                orderNumber: paidOrder.orderNumber,
                note: paidOrder.pointDiscountRewardLabel
                  ? `Tukar poin (${paidOrder.pointDiscountRewardLabel}) order ${paidOrder.orderNumber}`
                  : `Tukar poin untuk order ${paidOrder.orderNumber}`,
              },
              ...nextPointTx,
            ];
          }

          if (earned > 0) {
            nextPointTx = [
              {
                id: uid('ptx'),
                createdAt: nowIso,
                customerId: custObj.id,
                customerName: custObj.name,
                type: 'earn',
                points: earned,
                orderId: paidOrder.id,
                orderNumber: paidOrder.orderNumber,
                note: `Bonus poin transaksi ${paidOrder.orderNumber}`,
              },
              ...nextPointTx,
            ];
          }
        }
      }

      const finalOrder: Order = { ...paidOrder, stockDeducted: true };
      const wasAlreadyPaid = prev.orders.some((o) => o.id === finalOrder.id && o.status === 'paid');
      const nextCoupons =
        !wasAlreadyPaid && finalOrder.couponId
          ? prev.coupons.map((c) =>
              c.id === finalOrder.couponId ? { ...c, usedCount: (c.usedCount || 0) + 1 } : c
            )
          : prev.coupons;
      const filteredOrders = prev.orders.filter((o) => o.id !== finalOrder.id);

      return {
        ...prev,
        products: nextProducts,
        ingredients: nextIngredients,
        stockMovements:
          saleMovements.length > 0
            ? [...saleMovements, ...prev.stockMovements].slice(0, 500)
            : prev.stockMovements,
        tables: nextTables,
        shifts: nextShifts,
        coa: nextCoa,
        customers: nextCustomers,
        depositTransactions: nextDepositTx,
        pointTransactions: nextPointTx,
        coupons: nextCoupons,
        orders: [finalOrder, ...filteredOrders],
      };
    },
    [adjustInventoryForOrder]
  );

  const completePayment = useCallback(
    ({
      paymentMethod,
      payments,
      cashReceived,
      changeAmount,
      pointsToRedeem,
    }: {
      paymentMethod: PaymentMethod;
      payments: PaymentEntry[];
      cashReceived?: number;
      changeAmount?: number;
      pointsToRedeem?: number;
    }): Order => {
      const { tablesEnabled, supportsPrinterAreas, isPercetakan } = getBusinessFeatures(
        state.settings
      );
      const nowIso = new Date().toISOString();
      const tableObj = tablesEnabled ? state.tables.find((t) => t.id === draft.tableId) : undefined;
      const existing = draft.editingOrderId
        ? state.orders.find((o) => o.id === draft.editingOrderId)
        : null;

      const linkedCust = draft.customerId
        ? state.customers.find((c) => c.id === draft.customerId)
        : undefined;
      const rewardPointsUsed = draft.items.reduce(
        (s, it) => s + (it.isPointReward ? Math.max(0, it.pointsCost || 0) : 0),
        0
      );
      const grossBeforePoints = Math.max(
        0,
        draftTotals.total + draftTotals.pointsDiscountAmount
      );
      const activeDiscountRule =
        linkedCust && draft.selectedPointDiscountRewardId
          ? (state.settings.pointProductRewards || []).find(
              (r) =>
                r.id === draft.selectedPointDiscountRewardId &&
                r.active &&
                (r.rewardType === 'discount_percent' || r.rewardType === 'discount_amount')
            )
          : undefined;
      let voucherPointsUsed = 0;
      let voucherDiscountAmount = 0;
      let voucherLabel: string | undefined;
      if (
        linkedCust &&
        activeDiscountRule &&
        linkedCust.points - rewardPointsUsed >= activeDiscountRule.pointsRequired
      ) {
        voucherPointsUsed = activeDiscountRule.pointsRequired;
        const val = Math.max(0, activeDiscountRule.discountValue || 0);
        if (activeDiscountRule.rewardType === 'discount_percent') {
          const pct = Math.min(100, val);
          voucherDiscountAmount = Math.round((grossBeforePoints * pct) / 100);
          voucherLabel = activeDiscountRule.label?.trim() || `Diskon ${pct}%`;
        } else {
          voucherDiscountAmount = Math.min(grossBeforePoints, val);
          voucherLabel = activeDiscountRule.label?.trim() || `Diskon Rp ${val.toLocaleString('id-ID')}`;
        }
      }

      const remainingPointsForDiscount = linkedCust
        ? Math.max(0, linkedCust.points - rewardPointsUsed - voucherPointsUsed)
        : 0;
      const remainingAfterVoucher = Math.max(0, grossBeforePoints - voucherDiscountAmount);
      const redeemUnitRp = Math.max(1, state.settings.pointRedeemValueRupiah || 500);
      const effectiveManualPointsRedeemed = linkedCust
        ? Math.min(
            remainingPointsForDiscount,
            Math.max(0, Math.round(pointsToRedeem ?? draft.pointsToRedeem ?? 0)),
            Math.floor(remainingAfterVoucher / redeemUnitRp)
          )
        : 0;
      const effectivePointsDiscount = Math.min(
        grossBeforePoints,
        voucherDiscountAmount + effectiveManualPointsRedeemed * redeemUnitRp
      );
      const finalTotal = Math.max(0, grossBeforePoints - effectivePointsDiscount);
      const totalPointsUsed = effectiveManualPointsRedeemed + rewardPointsUsed + voucherPointsUsed;

      const loyaltyEnabled = state.settings.enableLoyaltyPoints !== false;
      const earnPer = Math.max(1000, state.settings.pointEarnPerAmount || 10000);
      const earnVal = Math.max(0, state.settings.pointEarnValue ?? 1);
      const pointsEarned =
        linkedCust && loyaltyEnabled && earnVal > 0
          ? Math.floor(finalTotal / earnPer) * earnVal
          : 0;

      const rawItemsSnapshot = draft.items.map((it) => ({
        ...it,
        isSavedLine: true,
        ...(it.commissionEmployeeId
          ? { commissionAmount: calcCartItemCommission(it) }
          : {}),
      }));
      const commissionTotal = rawItemsSnapshot.reduce(
        (s, it) => s + (it.commissionAmount || 0),
        0
      );
      const { nextOrderNumber, nextQueue, today } = getNextOrderMeta();
      const orderNum = existing?.orderNumber || nextOrderNumber;
      const spkNumber = isPercetakan
        ? existing?.spkNumber || `SPK-${orderNum}`
        : existing?.spkNumber;
      const spkStatus = isPercetakan
        ? existing?.spkStatus || 'antri_desain'
        : existing?.spkStatus;

      const paidOrder: Order = {
        id: existing?.id || uid('ord'),
        orderNumber: orderNum,
        queueNumber: existing?.queueNumber ?? nextQueue,
        createdAt: existing?.createdAt || nowIso,
        updatedAt: nowIso,
        paidAt: nowIso,
        status: 'paid',
        orderType: draft.orderType,
        tableId: tablesEnabled && draft.orderType === 'Dine In' ? draft.tableId || undefined : undefined,
        tableName: tablesEnabled && draft.orderType === 'Dine In' ? tableObj?.name : undefined,
        customerId: linkedCust?.id,
        customerName: linkedCust?.name || draft.customerName.trim(),
        customerPhone: linkedCust?.phone || draft.customerPhone?.trim() || undefined,
        guestCount: Math.max(1, draft.guestCount || 1),
        cashierId: currentUser?.id || 'usr_kasir1',
        cashierName: currentUser?.name || 'Kasir',
        shiftId: activeShift?.id,
        items: rawItemsSnapshot,
        subtotal: draftTotals.subtotal,
        discountAmount: draftTotals.discountAmount,
        itemDiscountTotal: draftTotals.itemDiscountTotal,
        promoDiscountAmount: draftTotals.promoDiscountAmount,
        appliedPromos: draftTotals.appliedPromos.length ? draftTotals.appliedPromos : undefined,
        couponId: draftTotals.couponId,
        couponCode: draftTotals.couponDiscountAmount > 0 ? draftTotals.couponCode : undefined,
        couponDiscountAmount: draftTotals.couponDiscountAmount || undefined,
        pointsRedeemed: totalPointsUsed || undefined,
        pointsDiscountAmount: effectivePointsDiscount || undefined,
        pointRewardPointsUsed: rewardPointsUsed || undefined,
        pointDiscountRewardId: voucherPointsUsed > 0 ? activeDiscountRule?.id : undefined,
        pointDiscountRewardLabel: voucherPointsUsed > 0 ? voucherLabel : undefined,
        pointDiscountRewardPoints: voucherPointsUsed || undefined,
        pointsEarned: pointsEarned || undefined,
        billDiscountType: draft.billDiscountType,
        billDiscountValue: draft.billDiscountValue,
        billDiscountAmount: draftTotals.billDiscountAmount,
        taxAmount: draftTotals.taxAmount,
        serviceAmount: draftTotals.serviceAmount,
        total: finalTotal,
        commissionTotal: commissionTotal || undefined,
        paymentMethod,
        payments,
        cashReceived,
        changeAmount,
        notes: draft.notes,
        paymentStatus: 'paid',
        paidTotal: finalTotal,
        remainingBalance: 0,
        paymentHistory: isPercetakan
          ? [
              ...(existing?.paymentHistory || []),
              {
                id: uid('pay'),
                paidAt: nowIso,
                amount: finalTotal,
                method: paymentMethod,
                payments,
                shiftId: activeShift?.id,
                cashierId: currentUser?.id || 'usr_kasir1',
                cashierName: currentUser?.name || 'Kasir',
                note: 'Pembayaran Lunas',
              },
            ]
          : existing?.paymentHistory,
        spkNumber,
        spkStatus,
        spkDeadline: existing?.spkDeadline,
        spkOperator: existing?.spkOperator,
        spkNotes: existing?.spkNotes,
        stockDeducted: Boolean(existing?.stockDeducted),
      };

      setState((prev) => {
        const next = applyPaidOrderSideEffects(prev, paidOrder);
        if (!existing) {
          return {
            ...next,
            settings: {
              ...next.settings,
              orderNumberNext: (next.settings.orderNumberNext || 1) + 1,
              ...(nextQueue !== undefined ? { queueLastDate: today, queueCounter: nextQueue } : {}),
            },
          };
        }
        return next;
      });
      const finalizedPaidOrder: Order = { ...paidOrder, stockDeducted: true };
      appendLog(
        'Transaksi Lunas',
        `${finalizedPaidOrder.orderNumber} (${paymentMethod}) total ${finalizedPaidOrder.total}`,
        'order'
      );

      if (state.settings.autoSync && state.settings.gasWebhookUrl.trim()) {
        syncOrderToGAS(state.settings.gasWebhookUrl, finalizedPaidOrder).then(() => {
          setPendingSyncCount(loadSyncQueue().length);
        });
      }

      // Dispatch newly inputted items to area printers, CO, and dedicated Label printer
      void dispatchTenantOrder(
        { ...finalizedPaidOrder, items: rawItemsSnapshot },
        true,
        finalizedPaidOrder.items
      );

      // Auto-print Main receipt when payment succeeds
      const mainSlot = resolvePrinterSlotConfig(state.settings, 'main', state.printerAreas);
      if (mainSlot.autoPrintOnPayment || state.settings.autoPrintMain) {
        const mainAreas = state.printerAreas.filter(
          (pa) => pa.active && pa.autoPrintOnOrder && pa.printerRole === 'Main'
        );
        for (const area of mainAreas) {
          void dispatchFullReceiptToPrinterArea(
            area,
            finalizedPaidOrder,
            state.settings,
            false
          ).then((res) => {
            if (!res.ok && !res.noPrinterConnected) {
              notify(res.message, 'error');
              triggerPrinterAlert(res.message);
            }
          });
        }
        if (mainAreas.length === 0 || Boolean(state.settings.mainPrinterConfig)) {
          void dispatchOrderToMainSlot(
            finalizedPaidOrder,
            state.settings,
            state.printerAreas,
            false
          ).then((res) => {
            if (!res.ok && !res.noPrinterConnected) {
              notify(res.message, 'error');
              triggerPrinterAlert(res.message);
            }
          });
        }
      }

      setDraft(createEmptyDraft(state.settings.businessType || 'fnb'));
      return finalizedPaidOrder;
    },
    [
      state.tables,
      state.orders,
      state.customers,
      state.printerAreas,
      state.settings,
      draft,
      draftTotals,
      currentUser,
      activeShift,
      getNextOrderMeta,
      applyPaidOrderSideEffects,
      appendLog,
      dispatchTenantOrder,
      notify,
      triggerPrinterAlert,
    ]
  );

  // === Percetakan: Save Order as DP / Piutang + Generate SPK ===
  const recordDpOrUnpaidOrder = useCallback(
    ({
      paymentMethod,
      payments,
      cashReceived,
      changeAmount,
      spkDeadline,
      spkOperator,
      spkNotes,
    }: {
      paymentMethod?: PaymentMethod;
      payments: PaymentEntry[];
      cashReceived?: number;
      changeAmount?: number;
      pointsToRedeem?: number;
      spkDeadline?: string;
      spkOperator?: string;
      spkNotes?: string;
    }): Order | null => {
      if (state.settings.requireShiftBeforeOrder && !activeShift) {
        notify('Wajib mulai shift terlebih dahulu sebelum membuat orderan.', 'error');
        return null;
      }
      if (draft.items.length === 0) {
        notify('Keranjang masih kosong.', 'error');
        return null;
      }
      const nowIso = new Date().toISOString();
      const existing = draft.editingOrderId
        ? state.orders.find((o) => o.id === draft.editingOrderId)
        : null;
      const linkedCust = draft.customerId
        ? state.customers.find((c) => c.id === draft.customerId)
        : undefined;
      const finalTotal = Math.max(0, draftTotals.total);
      const dpSum = Math.min(
        finalTotal,
        Math.max(
          0,
          payments.reduce((s, p) => s + (p.amount || 0), 0)
        )
      );
      const priorPaid = existing ? getOrderPaidTotal(existing) : 0;
      const newPaidTotal = Math.min(finalTotal, priorPaid + dpSum);
      const remaining = Math.max(0, finalTotal - newPaidTotal);
      const paymentStatus: PaymentStatus =
        remaining <= 0 ? 'paid' : newPaidTotal > 0 ? 'dp' : 'unpaid';

      const { nextOrderNumber, nextQueue, today } = getNextOrderMeta();
      const orderNum = existing?.orderNumber || nextOrderNumber;
      const spkNum = existing?.spkNumber || `SPK-${orderNum}`;

      const rawItemsSnapshot = draft.items.map((it) => ({
        ...it,
        isSavedLine: true,
        ...(it.commissionEmployeeId
          ? { commissionAmount: calcCartItemCommission(it) }
          : {}),
      }));
      const commissionTotal = rawItemsSnapshot.reduce(
        (s, it) => s + (it.commissionAmount || 0),
        0
      );

      const historyEntry: OrderPaymentHistoryEntry | null =
        dpSum > 0
          ? {
              id: uid('pay'),
              paidAt: nowIso,
              amount: dpSum,
              method: paymentMethod || payments[0]?.method || 'Tunai',
              payments,
              shiftId: activeShift?.id,
              cashierId: currentUser?.id || 'usr_kasir1',
              cashierName: currentUser?.name || 'Kasir',
              note: priorPaid > 0 ? 'Cicilan / Tambah DP' : 'DP Awal',
            }
          : null;

      const mergedPayments = [...(existing?.payments || []), ...payments];
      const spkOrder: Order = {
        id: existing?.id || uid('ord'),
        orderNumber: orderNum,
        queueNumber: existing?.queueNumber ?? nextQueue,
        createdAt: existing?.createdAt || nowIso,
        updatedAt: nowIso,
        ...(paymentStatus === 'paid' ? { paidAt: nowIso } : {}),
        status: paymentStatus === 'paid' ? 'paid' : 'open',
        orderType: draft.orderType,
        customerId: linkedCust?.id || existing?.customerId,
        customerName: linkedCust?.name || draft.customerName.trim(),
        customerPhone:
          linkedCust?.phone || draft.customerPhone?.trim() || existing?.customerPhone,
        guestCount: Math.max(1, draft.guestCount || 1),
        cashierId: currentUser?.id || 'usr_kasir1',
        cashierName: currentUser?.name || 'Kasir',
        shiftId: existing?.shiftId || activeShift?.id,
        items: rawItemsSnapshot,
        subtotal: draftTotals.subtotal,
        discountAmount: draftTotals.discountAmount,
        itemDiscountTotal: draftTotals.itemDiscountTotal,
        promoDiscountAmount: draftTotals.promoDiscountAmount,
        appliedPromos: draftTotals.appliedPromos.length ? draftTotals.appliedPromos : undefined,
        couponId: draftTotals.couponId,
        couponCode: draftTotals.couponDiscountAmount > 0 ? draftTotals.couponCode : undefined,
        couponDiscountAmount: draftTotals.couponDiscountAmount || undefined,
        billDiscountType: draft.billDiscountType,
        billDiscountValue: draft.billDiscountValue,
        billDiscountAmount: draftTotals.billDiscountAmount,
        taxAmount: draftTotals.taxAmount,
        serviceAmount: draftTotals.serviceAmount,
        total: finalTotal,
        commissionTotal: commissionTotal || undefined,
        paymentMethod:
          mergedPayments.length > 1
            ? 'Split Payment'
            : mergedPayments[0]?.method || paymentMethod,
        payments: mergedPayments,
        cashReceived,
        changeAmount,
        notes: draft.notes,
        paymentStatus,
        paidTotal: newPaidTotal,
        remainingBalance: remaining,
        paymentHistory: historyEntry
          ? [...(existing?.paymentHistory || []), historyEntry]
          : existing?.paymentHistory || [],
        spkNumber: spkNum,
        spkStatus: existing?.spkStatus || 'antri_desain',
        spkDeadline: spkDeadline?.trim() || existing?.spkDeadline,
        spkOperator: spkOperator?.trim() || existing?.spkOperator,
        spkNotes: spkNotes?.trim() || existing?.spkNotes,
        stockDeducted: true,
      };

      setState((prev) => {
        const alreadyDeducted = Boolean(existing?.stockDeducted);
        const { nextProducts, nextIngredients, movements: spkMovements } = alreadyDeducted
          ? { nextProducts: prev.products, nextIngredients: prev.ingredients, movements: [] as StockMovement[] }
          : adjustInventoryForOrder(prev.products, prev.ingredients, rawItemsSnapshot, 'deduct', {
              orderNumber: spkOrder.orderNumber,
              actorName: currentUser?.name || 'Kasir',
            });

        const cashPortion = payments
          .filter((p) => p.method === 'Tunai')
          .reduce((s, p) => s + p.amount, 0);
        const nonCashPortion = payments
          .filter((p) => p.method !== 'Tunai' && p.method !== 'Deposit')
          .reduce((s, p) => s + p.amount, 0);
        const qrisDebit = payments
          .filter((p) => p.method === 'QRIS' || p.method === 'Debit')
          .reduce((s, p) => s + p.amount, 0);
        const bankTransfer = payments
          .filter((p) => p.method === 'Transfer Bank')
          .reduce((s, p) => s + p.amount, 0);
        const depositPortion = payments
          .filter((p) => p.method === 'Deposit')
          .reduce((s, p) => s + p.amount, 0);

        const nextShifts =
          dpSum > 0 && activeShift
            ? prev.shifts.map((sh) => {
                if (sh.status !== 'open' || sh.id !== activeShift.id) return sh;
                const cashSales = sh.cashSales + cashPortion;
                const nonCashSales = sh.nonCashSales + nonCashPortion;
                return {
                  ...sh,
                  cashSales,
                  nonCashSales,
                  expectedCash:
                    sh.openingCash + cashSales + (sh.depositCashTopup || 0) - sh.cashExpenses,
                  totalOrders: priorPaid === 0 ? sh.totalOrders + 1 : sh.totalOrders,
                };
              })
            : prev.shifts;

        const nextCoa =
          dpSum > 0
            ? prev.coa.map((acc) => {
                if (acc.id === 'coa_kas_laci') return { ...acc, balance: acc.balance + cashPortion };
                if (acc.id === 'coa_piutang_qris') return { ...acc, balance: acc.balance + qrisDebit };
                if (acc.id === 'coa_bank_bca') return { ...acc, balance: acc.balance + bankTransfer };
                if (acc.id === 'coa_pendapatan') return { ...acc, balance: acc.balance + dpSum };
                return acc;
              })
            : prev.coa;

        let nextCustomers = prev.customers;
        let nextDepositTx = prev.depositTransactions;
        if (spkOrder.customerId && dpSum > 0) {
          const custObj = prev.customers.find((c) => c.id === spkOrder.customerId);
          if (custObj) {
            nextCustomers = prev.customers.map((c) =>
              c.id === custObj.id
                ? {
                    ...c,
                    depositBalance: Math.max(0, c.depositBalance - depositPortion),
                    totalSpent: c.totalSpent + dpSum,
                    visitCount: priorPaid === 0 ? c.visitCount + 1 : c.visitCount,
                    updatedAt: nowIso,
                  }
                : c
            );
            if (depositPortion > 0) {
              nextDepositTx = [
                {
                  id: uid('dpt'),
                  createdAt: nowIso,
                  customerId: custObj.id,
                  customerName: custObj.name,
                  customerPhone: custObj.phone,
                  type: 'payment',
                  amount: depositPortion,
                  shiftId: activeShift?.id,
                  orderId: spkOrder.id,
                  orderNumber: spkOrder.orderNumber,
                  note: `DP SPK ${spkOrder.spkNumber}`,
                  cashierId: currentUser?.id || 'usr_kasir1',
                  cashierName: currentUser?.name || 'Kasir',
                },
                ...nextDepositTx,
              ];
            }
          }
        }

        const nextSettings = !existing
          ? {
              ...prev.settings,
              orderNumberNext: (prev.settings.orderNumberNext || 1) + 1,
              ...(nextQueue !== undefined ? { queueLastDate: today, queueCounter: nextQueue } : {}),
            }
          : prev.settings;

        return {
          ...prev,
          products: nextProducts,
          ingredients: nextIngredients,
          stockMovements:
            spkMovements.length > 0
              ? [...spkMovements, ...prev.stockMovements].slice(0, 500)
              : prev.stockMovements,
          shifts: nextShifts,
          coa: nextCoa,
          customers: nextCustomers,
          depositTransactions: nextDepositTx,
          orders: [spkOrder, ...prev.orders.filter((o) => o.id !== spkOrder.id)],
          settings: nextSettings,
        };
      });

      appendLog(
        dpSum > 0 ? 'Simpan DP & SPK' : 'Simpan Piutang & SPK',
        `${spkNum} (${spkOrder.customerName || 'Umum'}) · Bayar ${dpSum} · Sisa ${remaining}`,
        'order'
      );
      notify(
        dpSum > 0
          ? `${spkNum} disimpan! DP diterima, sisa tagihan ${remaining.toLocaleString('id-ID')}.`
          : `${spkNum} disimpan sebagai Piutang & masuk antrean produksi.`,
        'success'
      );
      setDraft(createEmptyDraft(state.settings.businessType || 'percetakan'));
      return spkOrder;
    },
    [
      state.settings,
      state.orders,
      state.customers,
      draft,
      draftTotals,
      activeShift,
      currentUser,
      getNextOrderMeta,
      adjustInventoryForOrder,
      appendLog,
      notify,
    ]
  );

  // === Percetakan: Pay Installment / Pelunasan for Existing Order ===
  const addOrderInstallmentPayment = useCallback(
    ({
      orderId,
      paymentMethod,
      payments,
      cashReceived,
      changeAmount,
      note,
    }: {
      orderId: string;
      paymentMethod: PaymentMethod;
      payments: PaymentEntry[];
      cashReceived?: number;
      changeAmount?: number;
      note?: string;
    }): Order | null => {
      const target = state.orders.find((o) => o.id === orderId);
      if (!target || target.status === 'voided') return null;

      const prevPaid = getOrderPaidTotal(target);
      const prevRemaining = Math.max(0, target.total - prevPaid);
      const rawPaidSum = Math.max(
        0,
        payments.reduce((s, p) => s + (p.amount || 0), 0)
      );
      const appliedAmount = Math.min(prevRemaining, rawPaidSum);
      if (appliedAmount <= 0) {
        notify('Nominal pembayaran harus lebih dari Rp 0.', 'error');
        return null;
      }

      const nowIso = new Date().toISOString();
      const nextPaidTotal = Math.min(target.total, prevPaid + appliedAmount);
      const nextRemaining = Math.max(0, target.total - nextPaidTotal);
      const isNowFull = nextRemaining <= 0;
      const nextPaymentStatus: PaymentStatus = isNowFull ? 'paid' : 'dp';
      const mergedPayments = [...(target.payments || []), ...payments];

      const histEntry: OrderPaymentHistoryEntry = {
        id: uid('pay'),
        paidAt: nowIso,
        amount: appliedAmount,
        method: paymentMethod,
        payments,
        shiftId: activeShift?.id,
        cashierId: currentUser?.id || 'usr_kasir1',
        cashierName: currentUser?.name || 'Kasir',
        note: note?.trim() || (isNowFull ? 'Pelunasan' : 'Cicilan / Tambah DP'),
      };

      const linkedCust = target.customerId
        ? state.customers.find((c) => c.id === target.customerId)
        : undefined;
      const loyaltyEnabled = state.settings.enableLoyaltyPoints !== false;
      const earnPer = Math.max(1000, state.settings.pointEarnPerAmount || 10000);
      const earnVal = Math.max(0, state.settings.pointEarnValue ?? 1);
      const newPointsEarned =
        isNowFull && linkedCust && loyaltyEnabled && earnVal > 0 && !target.pointsEarned
          ? Math.floor(target.total / earnPer) * earnVal
          : 0;

      const updatedOrder: Order = {
        ...target,
        updatedAt: nowIso,
        ...(isNowFull ? { paidAt: nowIso } : {}),
        status: isNowFull ? 'paid' : 'open',
        paymentMethod:
          mergedPayments.length > 1 ? 'Split Payment' : mergedPayments[0]?.method || paymentMethod,
        payments: mergedPayments,
        cashReceived: cashReceived ?? target.cashReceived,
        changeAmount: changeAmount ?? target.changeAmount,
        paymentStatus: nextPaymentStatus,
        paidTotal: nextPaidTotal,
        remainingBalance: nextRemaining,
        paymentHistory: [...(target.paymentHistory || []), histEntry],
        ...(newPointsEarned > 0 ? { pointsEarned: newPointsEarned } : {}),
        stockDeducted: true,
      };

      setState((prev) => {
        const { nextProducts, nextIngredients, movements: instMovements } = target.stockDeducted
          ? { nextProducts: prev.products, nextIngredients: prev.ingredients, movements: [] as StockMovement[] }
          : adjustInventoryForOrder(prev.products, prev.ingredients, target.items, 'deduct', {
              orderNumber: target.orderNumber,
              actorName: currentUser?.name || 'Kasir',
            });

        const cashPortion = payments
          .filter((p) => p.method === 'Tunai')
          .reduce((s, p) => s + p.amount, 0);
        const nonCashPortion = payments
          .filter((p) => p.method !== 'Tunai' && p.method !== 'Deposit')
          .reduce((s, p) => s + p.amount, 0);
        const qrisDebit = payments
          .filter((p) => p.method === 'QRIS' || p.method === 'Debit')
          .reduce((s, p) => s + p.amount, 0);
        const bankTransfer = payments
          .filter((p) => p.method === 'Transfer Bank')
          .reduce((s, p) => s + p.amount, 0);
        const depositPortion = payments
          .filter((p) => p.method === 'Deposit')
          .reduce((s, p) => s + p.amount, 0);

        const nextShifts = activeShift
          ? prev.shifts.map((sh) => {
              if (sh.status !== 'open' || sh.id !== activeShift.id) return sh;
              const cashSales = sh.cashSales + cashPortion;
              const nonCashSales = sh.nonCashSales + nonCashPortion;
              return {
                ...sh,
                cashSales,
                nonCashSales,
                expectedCash:
                  sh.openingCash + cashSales + (sh.depositCashTopup || 0) - sh.cashExpenses,
                totalOrders: prevPaid === 0 ? sh.totalOrders + 1 : sh.totalOrders,
              };
            })
          : prev.shifts;

        const nextCoa = prev.coa.map((acc) => {
          if (acc.id === 'coa_kas_laci') return { ...acc, balance: acc.balance + cashPortion };
          if (acc.id === 'coa_piutang_qris') return { ...acc, balance: acc.balance + qrisDebit };
          if (acc.id === 'coa_bank_bca') return { ...acc, balance: acc.balance + bankTransfer };
          if (acc.id === 'coa_pendapatan') return { ...acc, balance: acc.balance + appliedAmount };
          return acc;
        });

        let nextCustomers = prev.customers;
        let nextDepositTx = prev.depositTransactions;
        let nextPointTx = prev.pointTransactions;
        if (target.customerId) {
          const custObj = prev.customers.find((c) => c.id === target.customerId);
          if (custObj) {
            nextCustomers = prev.customers.map((c) =>
              c.id === custObj.id
                ? {
                    ...c,
                    depositBalance: Math.max(0, c.depositBalance - depositPortion),
                    points: Math.max(0, c.points + newPointsEarned),
                    totalSpent: c.totalSpent + appliedAmount,
                    visitCount: prevPaid === 0 ? c.visitCount + 1 : c.visitCount,
                    updatedAt: nowIso,
                  }
                : c
            );
            if (depositPortion > 0) {
              nextDepositTx = [
                {
                  id: uid('dpt'),
                  createdAt: nowIso,
                  customerId: custObj.id,
                  customerName: custObj.name,
                  customerPhone: custObj.phone,
                  type: 'payment',
                  amount: depositPortion,
                  shiftId: activeShift?.id,
                  orderId: target.id,
                  orderNumber: target.orderNumber,
                  note: `Pelunasan ${target.spkNumber || target.orderNumber}`,
                  cashierId: currentUser?.id || 'usr_kasir1',
                  cashierName: currentUser?.name || 'Kasir',
                },
                ...nextDepositTx,
              ];
            }
            if (newPointsEarned > 0) {
              nextPointTx = [
                {
                  id: uid('ptx'),
                  createdAt: nowIso,
                  customerId: custObj.id,
                  customerName: custObj.name,
                  type: 'earn',
                  points: newPointsEarned,
                  orderId: target.id,
                  orderNumber: target.orderNumber,
                  note: `Bonus poin pelunasan ${target.orderNumber}`,
                },
                ...nextPointTx,
              ];
            }
          }
        }

        return {
          ...prev,
          products: nextProducts,
          ingredients: nextIngredients,
          stockMovements:
            instMovements.length > 0
              ? [...instMovements, ...prev.stockMovements].slice(0, 500)
              : prev.stockMovements,
          shifts: nextShifts,
          coa: nextCoa,
          customers: nextCustomers,
          depositTransactions: nextDepositTx,
          pointTransactions: nextPointTx,
          orders: [updatedOrder, ...prev.orders.filter((o) => o.id !== target.id)],
        };
      });

      if (draft.editingOrderId === orderId) {
        setDraft(createEmptyDraft(state.settings.businessType || 'percetakan'));
      }

      appendLog(
        isNowFull ? 'Pelunasan Piutang' : 'Cicilan Piutang',
        `${updatedOrder.spkNumber || updatedOrder.orderNumber}: bayar ${appliedAmount}, sisa ${nextRemaining}`,
        'order'
      );
      notify(
        isNowFull
          ? `${updatedOrder.spkNumber || updatedOrder.orderNumber} LUNAS!`
          : `Pembayaran diterima. Sisa tagihan Rp ${nextRemaining.toLocaleString('id-ID')}.`,
        'success'
      );
      return updatedOrder;
    },
    [
      state.orders,
      state.customers,
      state.settings.enableLoyaltyPoints,
      state.settings.pointEarnPerAmount,
      state.settings.pointEarnValue,
      state.settings.businessType,
      draft.editingOrderId,
      activeShift,
      currentUser,
      adjustInventoryForOrder,
      appendLog,
      notify,
    ]
  );

  // === Percetakan: Update SPK Production Stage / Deadline / Operator ===
  const updateOrderSpk = useCallback(
    (
      orderId: string,
      patch: {
        spkStatus?: SpkProductionStatus;
        spkDeadline?: string;
        spkOperator?: string;
        spkNotes?: string;
      }
    ) => {
      const target = state.orders.find((o) => o.id === orderId);
      if (!target) return;
      const nowIso = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) =>
          o.id === orderId
            ? {
                ...o,
                spkNumber: o.spkNumber || `SPK-${o.orderNumber}`,
                ...(patch.spkStatus !== undefined ? { spkStatus: patch.spkStatus } : {}),
                ...(patch.spkDeadline !== undefined ? { spkDeadline: patch.spkDeadline } : {}),
                ...(patch.spkOperator !== undefined ? { spkOperator: patch.spkOperator } : {}),
                ...(patch.spkNotes !== undefined ? { spkNotes: patch.spkNotes } : {}),
                updatedAt: nowIso,
              }
            : o
        ),
      }));
      appendLog(
        'Update Produksi SPK',
        `${target.spkNumber || target.orderNumber} diperbarui`,
        'order'
      );
      notify('Status SPK produksi diperbarui.', 'success');
    },
    [state.orders, appendLog, notify]
  );

  const mergeOpenOrders = useCallback(
    (orderIds: string[]): Order | null => {
      const targets = state.orders.filter((o) => orderIds.includes(o.id) && o.status === 'open');
      if (targets.length === 0) return null;

      const mergedItems: CartItem[] = [...draft.items];
      for (const ord of targets) {
        for (const it of ord.items) {
          mergedItems.push({ ...it, lineId: uid('mrg'), isSavedLine: true });
        }
      }

      const primary = targets[0];
      setDraft((prev) => ({
        ...prev,
        editingOrderId: prev.editingOrderId || primary.id,
        editingOrderNumber: prev.editingOrderNumber || primary.orderNumber,
        customerName: prev.customerName.trim()
          ? prev.customerName
          : targets
              .map((t) => t.customerName.trim())
              .filter(Boolean)
              .join(' + '),
        guestCount: targets.reduce((s, t) => s + (t.guestCount || 1), prev.items.length ? prev.guestCount : 0),
        items: syncAutoPromoGiftItems(mergedItems, state.products, state.promos, currentUser || undefined),
      }));

      // Remove merged open orders & free their tables (except primary if used)
      const mergedIds = new Set(targets.map((t) => t.id));
      setState((prev) => ({
        ...prev,
        orders: prev.orders.filter((o) => !mergedIds.has(o.id) || o.id === primary.id),
        tables: prev.tables.map((tb) =>
          tb.activeOrderId && mergedIds.has(tb.activeOrderId) && tb.activeOrderId !== primary.id
            ? { ...tb, status: 'available' as const, activeOrderId: undefined, timer: undefined }
            : tb
        ),
      }));

      appendLog(
        'Merge Bill',
        `Menggabungkan ${targets.map((t) => t.orderNumber).join(', ')}`,
        'order'
      );
      notify(`${targets.length} tagihan berhasil digabung ke bill aktif.`, 'success');
      return primary;
    },
    [state.orders, state.products, state.promos, currentUser, draft.items, appendLog, notify]
  );

  const mergeOnlineOrderIntoTableBill = useCallback(
    (
      onlineOrderId: string,
      targetOrderId?: string,
      fallbackOnlineOrder?: Order | null,
      loadIntoDraft = false
    ): Order | null => {
      const curState = stateRef.current;
      const onlineKey = fallbackOnlineOrder?.onlineOrderId || onlineOrderId;

      let onlineOrd = curState.orders.find(
        (o) => o.id === onlineOrderId && o.status === 'open'
      );
      if (!onlineOrd && onlineKey) {
        onlineOrd = curState.orders.find(
          (o) => o.onlineOrderId && o.onlineOrderId === onlineKey && o.status === 'open'
        );
      }
      if (!onlineOrd && fallbackOnlineOrder && fallbackOnlineOrder.status === 'open') {
        const alreadyClosed = curState.orders.some(
          (o) =>
            o.status !== 'open' &&
            (o.id === fallbackOnlineOrder.id ||
              (fallbackOnlineOrder.onlineOrderId &&
                o.onlineOrderId === fallbackOnlineOrder.onlineOrderId))
        );
        if (!alreadyClosed) {
          onlineOrd = fallbackOnlineOrder;
        }
      }
      if (!onlineOrd) {
        notify('Pesanan online tidak ditemukan atau sudah selesai.', 'error');
        return null;
      }

      const isSameOnlineOrder = (o: Order) =>
        o.id === onlineOrd!.id ||
        Boolean(onlineOrd!.onlineOrderId && o.onlineOrderId === onlineOrd!.onlineOrderId);

      const tableMatch = onlineOrd.tableId
        ? curState.tables.find((t) => t.id === onlineOrd!.tableId)
        : onlineOrd.tableName
        ? curState.tables.find(
            (t) => t.name.toLowerCase() === (onlineOrd!.tableName || '').toLowerCase()
          )
        : undefined;

      let targetOrd: Order | undefined;
      if (targetOrderId) {
        targetOrd = curState.orders.find(
          (o) => o.id === targetOrderId && o.status === 'open' && !isSameOnlineOrder(o)
        );
      }
      if (!targetOrd && tableMatch?.activeOrderId && tableMatch.activeOrderId !== onlineOrd.id) {
        targetOrd = curState.orders.find(
          (o) =>
            o.id === tableMatch.activeOrderId &&
            o.status === 'open' &&
            !isSameOnlineOrder(o)
        );
      }
      if (!targetOrd && (onlineOrd.tableId || onlineOrd.tableName)) {
        targetOrd = curState.orders.find((o) => {
          if (o.status !== 'open' || isSameOnlineOrder(o)) return false;
          if (onlineOrd!.tableId && o.tableId === onlineOrd!.tableId) return true;
          if (
            onlineOrd!.tableName &&
            o.tableName &&
            o.tableName.toLowerCase() === onlineOrd!.tableName.toLowerCase()
          ) {
            return true;
          }
          return false;
        });
      }

      if (!targetOrd) {
        notify('Tidak ditemukan bill aktif lain di meja yang sama.', 'error');
        return null;
      }

      const taggedNewItems: CartItem[] = onlineOrd.items.map((it) => {
        const cleanNote = (it.note || '').trim();
        const nextNote = cleanNote.includes('[Tambahan Online]')
          ? cleanNote
          : cleanNote
          ? `[Tambahan Online] ${cleanNote}`
          : '[Tambahan Online]';
        return {
          ...it,
          lineId: uid('onl_mrg'),
          isSavedLine: true,
          note: nextNote,
        };
      });

      const mergedItems: CartItem[] = [...targetOrd.items, ...taggedNewItems];
      const sub = mergedItems.reduce((s, i) => s + i.unitPrice * i.qty, 0);
      const itemDisc = mergedItems.reduce((s, i) => s + calcCartLineDiscount(i), 0);
      const oldItemDisc = targetOrd.items.reduce((s, i) => s + calcCartLineDiscount(i), 0);
      const existingOrderLevelDisc = Math.max(0, (targetOrd.discountAmount || 0) - oldItemDisc);
      const totalDisc = Math.min(sub, itemDisc + existingOrderLevelDisc);
      const pointsDisc = Math.min(
        Math.max(0, sub - totalDisc),
        targetOrd.pointsDiscountAmount || 0
      );
      const afterDisc = Math.max(0, sub - totalDisc - pointsDisc);
      const srv = Math.round((afterDisc * (curState.settings.servicePercent || 0)) / 100);
      const tax = Math.round(((afterDisc + srv) * (curState.settings.taxPercent || 0)) / 100);
      const total = afterDisc + srv + tax;

      const addedNoteParts = [
        `Tambahan Online #${onlineOrd.orderNumber}`,
        onlineOrd.customerName &&
        onlineOrd.customerName !== 'Pelanggan Online' &&
        onlineOrd.customerName !== targetOrd.customerName
          ? `(${onlineOrd.customerName})`
          : '',
      ]
        .filter(Boolean)
        .join(' ');
      const mergedNotes = [targetOrd.notes, addedNoteParts].filter(Boolean).join(' · ');
      const nowIso = new Date().toISOString();

      const updatedTarget: Order = {
        ...targetOrd,
        items: mergedItems,
        subtotal: sub,
        itemDiscountTotal: itemDisc,
        discountAmount: totalDisc,
        pointsDiscountAmount: pointsDisc,
        serviceAmount: srv,
        taxAmount: tax,
        total,
        notes: mergedNotes,
        updatedAt: nowIso,
      };

      setState((prev) => ({
        ...prev,
        orders: prev.orders
          .filter((o) => !isSameOnlineOrder(o))
          .map((o) => (o.id === targetOrd!.id ? updatedTarget : o)),
        tables: prev.tables.map((tb) => {
          const isTargetTable =
            (targetOrd!.tableId && tb.id === targetOrd!.tableId) ||
            (tableMatch && tb.id === tableMatch.id);
          if (isTargetTable) {
            return { ...tb, status: 'occupied' as const, activeOrderId: updatedTarget.id };
          }
          return tb;
        }),
      }));

      // Perbarui tampilan draft langsung jika kasir memilih gabung dari popup atau sedang membuka salah satu order
      setDraft((prev) => {
        if (
          loadIntoDraft ||
          prev.editingOrderId === targetOrd!.id ||
          prev.editingOrderId === onlineOrd!.id
        ) {
          return {
            ...prev,
            editingOrderId: updatedTarget.id,
            editingOrderNumber: updatedTarget.orderNumber,
            orderType: updatedTarget.orderType,
            tableId: updatedTarget.tableId || '',
            tableName: updatedTarget.tableName || '',
            customerId: updatedTarget.customerId,
            customerName: updatedTarget.customerName,
            customerPhone: updatedTarget.customerPhone || '',
            guestCount: updatedTarget.guestCount || 1,
            notes: updatedTarget.notes || '',
            items: updatedTarget.items.map((it) => ({ ...it })),
          };
        }
        return prev;
      });

      // Sinkronkan status pelacakan ke bill tujuan (tanpa memunculkan status "Dibatalkan" ke pelanggan)
      if (onlineOrd.onlineOrderId) {
        const slug = getEffectiveOutletSlug(curState.settings);
        const ownerKey = getOrCreateOnlineOwnerKey(curState.settings.onlineOrderOwnerKey);
        const statusPatch = {
          status: 'diterima' as const,
          posOrderNumber: updatedTarget.orderNumber,
          posQueueNumber: updatedTarget.queueNumber,
          posStatus: 'open' as const,
        };
        void updateOnlineOrderStatusApi(slug, ownerKey, onlineOrd.onlineOrderId, statusPatch);
        if (firebaseUser?.uid) {
          void updateOnlineOrderStatusInFirestore(slug, onlineOrd.onlineOrderId, {
            ...statusPatch,
            ackedByPos: true,
          });
        }
        saveLocalOrderTracking({
          id: onlineOrd.onlineOrderId,
          slug,
          createdAt: onlineOrd.createdAt,
          source: onlineOrd.onlineOrderSource || 'web',
          orderType: onlineOrd.orderType,
          tableId: onlineOrd.tableId,
          tableName: onlineOrd.tableName,
          customerName: onlineOrd.customerName,
          customerPhone: onlineOrd.customerPhone,
          notes: onlineOrd.notes,
          paymentChoice: onlineOrd.onlinePaymentChoice || 'Bayar di Kasir',
          items: onlineOrd.items,
          subtotal: onlineOrd.subtotal,
          serviceAmount: onlineOrd.serviceAmount,
          taxAmount: onlineOrd.taxAmount,
          total: onlineOrd.total,
          status: 'diterima',
          posOrderNumber: updatedTarget.orderNumber,
          posQueueNumber: updatedTarget.queueNumber,
          posStatus: 'open',
        });
      }

      setOnlineOrderAlert((prev) => (prev?.id === onlineOrd.id ? null : prev));

      appendLog(
        'Gabung Tambahan Online',
        `${onlineOrd.orderNumber} digabung ke bill ${updatedTarget.orderNumber}${updatedTarget.tableName ? ` (${updatedTarget.tableName})` : ''}`,
        'order'
      );
      notify(
        `Tambahan online #${onlineOrd.orderNumber} berhasil digabung ke bill #${updatedTarget.orderNumber}${updatedTarget.tableName ? ` (${updatedTarget.tableName})` : ''}.`,
        'success'
      );
      return updatedTarget;
    },
    [appendLog, notify, firebaseUser?.uid]
  );

  const splitBillPay = useCallback(
    ({
      selectedLines,
      paymentMethod,
      payments,
      cashReceived,
      changeAmount,
    }: {
      selectedLines: { lineId: string; qty: number }[];
      paymentMethod: PaymentMethod;
      payments: PaymentEntry[];
      cashReceived?: number;
      changeAmount?: number;
    }) => {
      const nowIso = new Date().toISOString();
      const splitItems: CartItem[] = [];
      const remainingItems: CartItem[] = [];

      for (const item of draft.items) {
        const pick = selectedLines.find((s) => s.lineId === item.lineId);
        if (!pick || pick.qty <= 0) {
          remainingItems.push(item);
        } else {
          const takeQty = Math.min(item.qty, pick.qty);
          splitItems.push({ ...item, lineId: uid('spl'), qty: takeQty });
          const leftQty = item.qty - takeQty;
          if (leftQty > 0) {
            remainingItems.push({ ...item, qty: leftQty });
          }
        }
      }

      const calcTotals = (items: CartItem[]) => {
        const sub = items.reduce((s, i) => s + i.unitPrice * i.qty, 0);
        const itemDisc = items.reduce((s, i) => s + calcCartLineDiscount(i), 0);
        const afterDisc = Math.max(0, sub - itemDisc);
        const srv = Math.round((afterDisc * (state.settings.servicePercent || 0)) / 100);
        const tax = Math.round(((afterDisc + srv) * (state.settings.taxPercent || 0)) / 100);
        return {
          subtotal: sub,
          discountAmount: itemDisc,
          itemDiscountTotal: itemDisc,
          serviceAmount: srv,
          taxAmount: tax,
          total: afterDisc + srv + tax,
        };
      };

      const { tablesEnabled, supportsPrinterAreas } = getBusinessFeatures(state.settings);
      const splitCalc = calcTotals(splitItems);
      const tableObj = tablesEnabled ? state.tables.find((t) => t.id === draft.tableId) : undefined;
      const cleanCustomer = draft.customerName.trim();

      const splitItemsWithComm = splitItems.map((it) =>
        it.commissionEmployeeId
          ? { ...it, commissionAmount: calcCartItemCommission(it) }
          : it
      );
      const paidOrder: Order = {
        id: uid('ord'),
        orderNumber: generateOrderNumber(),
        createdAt: nowIso,
        updatedAt: nowIso,
        paidAt: nowIso,
        status: 'paid',
        orderType: draft.orderType,
        tableId: tablesEnabled && draft.orderType === 'Dine In' ? draft.tableId || undefined : undefined,
        tableName: tablesEnabled && draft.orderType === 'Dine In' ? tableObj?.name : undefined,
        customerName: cleanCustomer ? `${cleanCustomer} (Split)` : '- (Split)',
        guestCount: 1,
        cashierId: currentUser?.id || 'usr_kasir1',
        cashierName: currentUser?.name || 'Kasir',
        shiftId: activeShift?.id,
        items: splitItemsWithComm,
        subtotal: splitCalc.subtotal,
        discountAmount: splitCalc.discountAmount,
        itemDiscountTotal: splitCalc.itemDiscountTotal,
        taxAmount: splitCalc.taxAmount,
        serviceAmount: splitCalc.serviceAmount,
        total: splitCalc.total,
        commissionTotal:
          splitItemsWithComm.reduce((s, it) => s + (it.commissionAmount || 0), 0) || undefined,
        paymentMethod,
        payments,
        cashReceived,
        changeAmount,
      };

      const syncedRemaining = syncAutoPromoGiftItems(
        remainingItems,
        state.products,
        state.promos,
        currentUser || undefined
      );
      let remainingOrder: Order | null = null;
      if (syncedRemaining.length > 0) {
        const remItemsWithComm = syncedRemaining.map((it) => ({
          ...it,
          isSavedLine: true,
          ...(it.commissionEmployeeId
            ? { commissionAmount: calcCartItemCommission(it) }
            : {}),
        }));
        const remCalc = calcTotals(remItemsWithComm);
        const existing = draft.editingOrderId
          ? state.orders.find((o) => o.id === draft.editingOrderId)
          : null;
        remainingOrder = {
          id: existing?.id || uid('ord'),
          orderNumber: existing?.orderNumber || generateOrderNumber(),
          createdAt: existing?.createdAt || nowIso,
          updatedAt: nowIso,
          status: 'open',
          orderType: draft.orderType,
          tableId: tablesEnabled && draft.orderType === 'Dine In' ? draft.tableId || undefined : undefined,
          tableName: tablesEnabled && draft.orderType === 'Dine In' ? tableObj?.name : undefined,
          customerName: cleanCustomer,
          guestCount: draft.guestCount,
          cashierId: currentUser?.id || 'usr_kasir1',
          cashierName: currentUser?.name || 'Kasir',
          shiftId: activeShift?.id,
          items: remItemsWithComm,
          subtotal: remCalc.subtotal,
          discountAmount: remCalc.discountAmount,
          itemDiscountTotal: remCalc.itemDiscountTotal,
          taxAmount: remCalc.taxAmount,
          serviceAmount: remCalc.serviceAmount,
          total: remCalc.total,
          commissionTotal:
            remItemsWithComm.reduce((s, it) => s + (it.commissionAmount || 0), 0) || undefined,
          payments: [],
        };

        const rem = remainingOrder;
        setState((prev) => {
          const next = applyPaidOrderSideEffects(prev, paidOrder);
          const withoutRem = next.orders.filter((o) => o.id !== rem.id);
          return {
            ...next,
            orders: [rem, ...withoutRem],
            tables: next.tables.map((t) =>
              rem.tableId && t.id === rem.tableId
                ? { ...t, status: 'occupied' as const, activeOrderId: rem.id }
                : t
            ),
          };
        });

      setDraft({
          editingOrderId: rem.id,
          editingOrderNumber: rem.orderNumber,
          orderType: rem.orderType,
          tableId: rem.tableId || '',
          customerId: draft.customerId,
          customerName: rem.customerName,
          customerPhone: draft.customerPhone || '',
          guestCount: rem.guestCount,
          discountAmount: 0,
          billDiscountType: 'amount',
          billDiscountValue: 0,
          pointsToRedeem: 0,
          selectedPointDiscountRewardId: undefined,
          notes: draft.notes,
          items: rem.items,
        });
      } else {
        setState((prev) => applyPaidOrderSideEffects(prev, paidOrder));
        setDraft(createEmptyDraft(state.settings.businessType || 'fnb'));
      }

      appendLog('Split Bill', `Split payment ${paidOrder.orderNumber} (${paidOrder.total})`, 'order');
      if (state.settings.autoSync && state.settings.gasWebhookUrl.trim()) {
        syncOrderToGAS(state.settings.gasWebhookUrl, paidOrder);
      }
      if (supportsPrinterAreas) {
        void dispatchTenantOrder(
          { ...paidOrder, items: [...splitItems, ...syncedRemaining] },
          true,
          [...splitItems, ...syncedRemaining]
        );
      }
      return { paidOrder, remainingOrder };
    },
    [
      draft,
      state.tables,
      state.orders,
      state.products,
      state.promos,
      state.settings,
      currentUser,
      activeShift,
      applyPaidOrderSideEffects,
      appendLog,
      dispatchTenantOrder,
    ]
  );

  const authorizePinAction = useCallback(
    (authorizerUserId: string, pin: string, reason = ''): { ok: boolean; error?: string } => {
      if (!pendingApprovalPrompt) {
        return { ok: false, error: 'Tidak ada tindakan yang perlu otorisasi.' };
      }
      const authorizer = state.users.find(
        (u) =>
          u.id === authorizerUserId &&
          u.active &&
          (u.role === 'owner' ||
            u.permissions.canVoidWithoutOtp ||
            u.permissions.canEditSavedOrderWithoutOtp)
      );
      if (!authorizer) {
        return { ok: false, error: 'Pilih akun Owner atau Supervisor yang memiliki akses hapus.' };
      }
      const cleanPin = pin.replace(/\D/g, '').slice(0, 4);
      if (authorizer.pin !== cleanPin) {
        return { ok: false, error: `PIN ${authorizer.name} salah.` };
      }

      const prompt = pendingApprovalPrompt;
      const cleanReason =
        reason.trim() || prompt.defaultReason?.trim() || 'Otorisasi PIN di kasir';
      const nowIso = new Date().toISOString();

      if (prompt.type === 'void_order') {
        const target = state.orders.find((o) => o.id === prompt.orderId);
        if (target) {
          setState((prev) => applyVoidOrderState(prev, target, cleanReason, authorizer.name));
          if (draft.editingOrderId === target.id) {
            setDraft(createEmptyDraft(state.settings.businessType || 'fnb'));
          }
          appendLog(
            'Batalkan Order (PIN Otorisasi)',
            `${target.orderNumber} dibatalkan oleh ${authorizer.name}: ${cleanReason}`,
            'security',
            authorizer
          );
          notify(`Order ${target.orderNumber} dibatalkan (${authorizer.name}).`, 'info');
        }
        setPendingApprovalPrompt(null);
        return { ok: true };
      }

      // Apply immediate draft line modification
      if (prompt.type === 'reduce_saved_item' && prompt.targetLineId) {
        const desiredQty = Math.max(0, prompt.toQty ?? 0);
        setDraft((prev) => ({
          ...prev,
          items: syncAutoPromoGiftItems(
            prev.items
              .map((it) => {
                if (it.lineId !== prompt.targetLineId) return it;
                const updated: CartItem = { ...it, qty: desiredQty };
                if (updated.commissionEmployeeId) {
                  updated.commissionAmount = calcCartItemCommission(updated);
                }
                return updated;
              })
              .filter((it) => it.qty > 0),
            state.products,
            state.promos,
            currentUser || undefined
          ),
        }));
      } else if (prompt.type === 'remove_saved_item' && prompt.targetLineId) {
        setDraft((prev) => ({
          ...prev,
          items: syncAutoPromoGiftItems(
            prev.items.filter((it) => it.lineId !== prompt.targetLineId),
            state.products,
            state.promos,
            currentUser || undefined
          ),
        }));
      } else if (prompt.type === 'update_saved_item' && prompt.targetLineId) {
        setDraft((prev) => ({
          ...prev,
          items: syncAutoPromoGiftItems(
            prev.items.map((it) => {
              if (it.lineId !== prompt.targetLineId) return it;
              const updated: CartItem = {
                ...it,
                variantName: prompt.nextVariantName,
                unitPrice: prompt.nextUnitPrice ?? it.unitPrice,
                modifiers: prompt.nextModifiers,
              };
              if (updated.commissionEmployeeId) {
                updated.commissionAmount = calcCartItemCommission(updated);
              }
              return updated;
            }),
            state.products,
            state.promos,
            currentUser || undefined
          ),
        }));
      }

      // Mirror change directly into the saved open order so DB/tabs stay synced immediately
      setState((prev) => {
        const targetOrder = prev.orders.find((o) => o.id === prompt.orderId);
        if (!targetOrder || targetOrder.status !== 'open') return prev;
        let nextItems = [...targetOrder.items];
        if (prompt.type === 'reduce_saved_item' && prompt.targetLineId) {
          const desiredQty = Math.max(0, prompt.toQty ?? 0);
          nextItems = nextItems
            .map((it) => (it.lineId === prompt.targetLineId ? { ...it, qty: desiredQty } : it))
            .filter((it) => it.qty > 0);
        } else if (prompt.type === 'remove_saved_item' && prompt.targetLineId) {
          nextItems = nextItems.filter((it) => it.lineId !== prompt.targetLineId);
        } else if (prompt.type === 'update_saved_item' && prompt.targetLineId) {
          nextItems = nextItems.map((it) =>
            it.lineId === prompt.targetLineId
              ? {
                  ...it,
                  variantName: prompt.nextVariantName,
                  unitPrice: prompt.nextUnitPrice ?? it.unitPrice,
                  modifiers: prompt.nextModifiers,
                }
              : it
          );
        }
        nextItems = syncAutoPromoGiftItems(nextItems, prev.products, prev.promos);
        if (nextItems.length === 0) {
          return applyVoidOrderState(
            prev,
            targetOrder,
            `${cleanReason} (Semua item dihapus)`,
            authorizer.name
          );
        }
        nextItems = nextItems.map((it) =>
          it.commissionEmployeeId
            ? { ...it, commissionAmount: calcCartItemCommission(it) }
            : it
        );
        const commissionTotal = nextItems.reduce((s, it) => s + (it.commissionAmount || 0), 0);
        const subtotal = nextItems.reduce((s, it) => s + it.unitPrice * it.qty, 0);
        const itemDiscountTotal = nextItems.reduce((s, it) => s + calcCartLineDiscount(it), 0);
        const promoEval = evaluatePromos(nextItems, prev.products, prev.promos);
        const promoDiscountAmount = Math.min(
          Math.max(0, subtotal - itemDiscountTotal),
          promoEval.promoDiscountAmount
        );
        const afterItemPromo = Math.max(0, subtotal - itemDiscountTotal - promoDiscountAmount);
        const billDiscountAmount =
          (targetOrder.billDiscountValue || 0) > 0
            ? targetOrder.billDiscountType === 'percent'
              ? Math.round(
                  (afterItemPromo * Math.min(100, targetOrder.billDiscountValue || 0)) / 100
                )
              : Math.min(afterItemPromo, targetOrder.billDiscountValue || 0)
            : 0;
        const discountAmount = Math.min(
          subtotal,
          itemDiscountTotal + promoDiscountAmount + billDiscountAmount
        );
        const afterDisc = Math.max(0, subtotal - discountAmount);
        const serviceAmount = Math.round((afterDisc * (prev.settings.servicePercent || 0)) / 100);
        const taxAmount = Math.round(
          ((afterDisc + serviceAmount) * (prev.settings.taxPercent || 0)) / 100
        );
        const total = Math.max(
          0,
          afterDisc + serviceAmount + taxAmount - (targetOrder.pointsDiscountAmount || 0)
        );
        return {
          ...prev,
          orders: prev.orders.map((o) =>
            o.id === targetOrder.id
              ? {
                  ...o,
                  items: nextItems,
                  subtotal,
                  itemDiscountTotal,
                  promoDiscountAmount,
                  appliedPromos: promoEval.appliedPromos,
                  billDiscountAmount,
                  discountAmount,
                  serviceAmount,
                  taxAmount,
                  total,
                  commissionTotal,
                  approvedBy: authorizer.name,
                  updatedAt: nowIso,
                }
              : o
          ),
        };
      });

      appendLog(
        'Otorisasi Edit/Hapus (PIN)',
        `${prompt.orderNumber}: ${prompt.actionSummary} disetujui ${authorizer.name} (${cleanReason})`,
        'security',
        authorizer
      );
      setPendingApprovalPrompt(null);
      notify(`Berhasil (${authorizer.name}): ${prompt.actionSummary}`, 'success');
      return { ok: true };
    },
    [
      pendingApprovalPrompt,
      state.users,
      state.orders,
      state.products,
      state.promos,
      state.settings.businessType,
      currentUser,
      draft.editingOrderId,
      applyVoidOrderState,
      appendLog,
      notify,
    ]
  );

  const voidOrder = useCallback(
    (orderId: string, reason: string) => {
      const target = state.orders.find((o) => o.id === orderId);
      if (!target) return;
      const cleanReason = reason.trim() || 'Dibatalkan oleh kasir';

      if (canVoidOrders) {
        setState((prev) =>
          applyVoidOrderState(prev, target, cleanReason, currentUser?.name || 'Owner')
        );
        if (draft.editingOrderId === orderId) {
          setDraft(createEmptyDraft(state.settings.businessType || 'fnb'));
        }
        appendLog('Batalkan Order', `${target.orderNumber} dibatalkan: ${cleanReason}`, 'order');
        notify(`Order ${target.orderNumber} dibatalkan.`, 'info');
        return;
      }

      setPendingApprovalPrompt({
        orderId: target.id,
        orderNumber: target.orderNumber,
        type: 'void_order',
        actionSummary: `Batalkan Order ${target.orderNumber} (${target.items.length} item)`,
        defaultReason: cleanReason,
      });
    },
    [
      state.orders,
      state.settings.businessType,
      canVoidOrders,
      currentUser,
      draft.editingOrderId,
      applyVoidOrderState,
      appendLog,
      notify,
    ]
  );

  // === Customers, Deposit & Loyalty Points ===
  const upsertCustomer = useCallback(
    (data: {
      id?: string;
      name: string;
      phone: string;
      email?: string;
      notes?: string;
    }): Customer | null => {
      const cleanName = data.name.trim();
      const cleanPhone = data.phone.trim();
      if (!cleanName || !cleanPhone) {
        notify('Nama pelanggan dan No. HP wajib diisi.', 'error');
        return null;
      }
      const normPhone = cleanPhone.replace(/\D/g, '');
      const duplicate = state.customers.find(
        (c) =>
          c.id !== data.id &&
          (c.phone.replace(/\D/g, '') === normPhone ||
            c.phone.trim().toLowerCase() === cleanPhone.toLowerCase())
      );
      if (duplicate) {
        notify(`No. HP "${cleanPhone}" sudah terdaftar atas nama ${duplicate.name}.`, 'error');
        return null;
      }

      const nowIso = new Date().toISOString();
      const existing = data.id ? state.customers.find((c) => c.id === data.id) : undefined;
      const saved: Customer = existing
        ? {
            ...existing,
            name: cleanName,
            phone: cleanPhone,
            email: data.email?.trim() || undefined,
            notes: data.notes?.trim() || undefined,
            updatedAt: nowIso,
          }
        : {
            id: uid('cst'),
            name: cleanName,
            phone: cleanPhone,
            email: data.email?.trim() || undefined,
            notes: data.notes?.trim() || undefined,
            points: 0,
            depositBalance: 0,
            totalSpent: 0,
            visitCount: 0,
            createdAt: nowIso,
            updatedAt: nowIso,
          };

      setState((prev) => ({
        ...prev,
        customers: existing
          ? prev.customers.map((c) => (c.id === saved.id ? saved : c))
          : [saved, ...prev.customers],
      }));
      if (draft.customerId === saved.id) {
        setDraft((prev) => ({
          ...prev,
          customerName: saved.name,
          customerPhone: saved.phone,
        }));
      }
      appendLog(
        existing ? 'Ubah Pelanggan' : 'Daftar Pelanggan Baru',
        `${saved.name} (${saved.phone})`,
        'order'
      );
      notify(`Pelanggan "${saved.name}" berhasil disimpan.`, 'success');
      return saved;
    },
    [state.customers, draft.customerId, appendLog, notify]
  );

  const deleteCustomer = useCallback(
    (id: string) => {
      const target = state.customers.find((c) => c.id === id);
      if (!target) return;
      if (target.depositBalance > 0) {
        notify(
          `Pelanggan "${target.name}" masih memiliki saldo deposit aktif dan tidak dapat dihapus.`,
          'error'
        );
        return;
      }
      setState((prev) => ({
        ...prev,
        customers: prev.customers.filter((c) => c.id !== id),
      }));
      if (draft.customerId === id) {
        setDraft((prev) => ({
          ...prev,
          customerId: undefined,
          customerPhone: '',
          pointsToRedeem: 0,
          selectedPointDiscountRewardId: undefined,
        }));
      }
      notify(`Pelanggan "${target.name}" dihapus.`, 'info');
    },
    [state.customers, draft.customerId, notify]
  );

  const topUpCustomerDeposit = useCallback(
    (params: {
      customerId: string;
      amount: number;
      paymentMethod: Exclude<PaymentMethod, 'Split Payment' | 'Deposit'>;
      accountId: string;
      note?: string;
    }): DepositTransaction | null => {
      const cust = state.customers.find((c) => c.id === params.customerId);
      const amt = Math.max(0, Math.round(Number(params.amount) || 0));
      if (!cust) {
        notify('Pilih pelanggan terdaftar terlebih dahulu.', 'error');
        return null;
      }
      if (amt <= 0) {
        notify('Nominal deposit harus lebih dari 0.', 'error');
        return null;
      }

      const nowIso = new Date().toISOString();
      const tx: DepositTransaction = {
        id: uid('dpt'),
        createdAt: nowIso,
        customerId: cust.id,
        customerName: cust.name,
        customerPhone: cust.phone,
        type: 'topup',
        amount: amt,
        paymentMethod: params.paymentMethod,
        accountId: params.accountId,
        shiftId: activeShift?.id,
        note: params.note?.trim() || `Top up deposit (${params.paymentMethod})`,
        cashierId: currentUser?.id || 'usr_kasir',
        cashierName: currentUser?.name || 'Kasir',
      };

      const isCashDrawer = params.paymentMethod === 'Tunai' || params.accountId === 'coa_kas_laci';

      setState((prev) => ({
        ...prev,
        customers: prev.customers.map((c) =>
          c.id === cust.id
            ? { ...c, depositBalance: c.depositBalance + amt, updatedAt: nowIso }
            : c
        ),
        depositTransactions: [tx, ...prev.depositTransactions],
        coa: prev.coa.map((acc) =>
          acc.id === params.accountId ? { ...acc, balance: acc.balance + amt } : acc
        ),
        shifts: prev.shifts.map((sh) => {
          if (sh.status !== 'open' || !activeShift || sh.id !== activeShift.id) return sh;
          if (isCashDrawer) {
            const nextDepCash = (sh.depositCashTopup || 0) + amt;
            return {
              ...sh,
              depositCashTopup: nextDepCash,
              expectedCash: sh.openingCash + sh.cashSales + nextDepCash - sh.cashExpenses,
            };
          }
          return {
            ...sh,
            depositNonCashTopup: (sh.depositNonCashTopup || 0) + amt,
          };
        }),
      }));

      appendLog(
        'Top Up Deposit Pelanggan',
        `${cust.name} (${cust.phone}) +${amt} via ${params.paymentMethod}`,
        'finance'
      );
      notify(`Deposit ${cust.name} bertambah.`, 'success');
      return tx;
    },
    [state.customers, activeShift, currentUser, appendLog, notify]
  );

  const adjustCustomerPoints = useCallback(
    (customerId: string, delta: number, note = '') => {
      const cust = state.customers.find((c) => c.id === customerId);
      if (!cust || !delta) return;
      const nowIso = new Date().toISOString();
      const nextPoints = Math.max(0, cust.points + Math.round(delta));
      setState((prev) => ({
        ...prev,
        customers: prev.customers.map((c) =>
          c.id === customerId ? { ...c, points: nextPoints, updatedAt: nowIso } : c
        ),
        pointTransactions: [
          {
            id: uid('ptx'),
            createdAt: nowIso,
            customerId: cust.id,
            customerName: cust.name,
            type: 'adjust',
            points: Math.round(delta),
            note: note.trim() || 'Penyesuaian poin manual',
          },
          ...prev.pointTransactions,
        ],
      }));
      notify(`Poin ${cust.name} diperbarui menjadi ${nextPoints} poin.`, 'success');
    },
    [state.customers, notify]
  );

  // === Promos ===
  const upsertPromo = useCallback(
    (promo: PromoRule) => {
      const exists = state.promos.some((p) => p.id === promo.id);
      const nextPromos = exists
        ? state.promos.map((p) => (p.id === promo.id ? promo : p))
        : [promo, ...state.promos];
      setState((prev) => ({
        ...prev,
        promos: nextPromos,
      }));
      setDraft((prev) => ({
        ...prev,
        items: syncAutoPromoGiftItems(
          prev.items,
          state.products,
          nextPromos,
          currentUser || undefined
        ),
      }));
      appendLog('Simpan Promo', `${promo.name} (${promo.type})`, 'settings');
      notify(`Promo "${promo.name}" disimpan.`, 'success');
    },
    [state.promos, state.products, currentUser, appendLog, notify]
  );

  const deletePromo = useCallback(
    (id: string) => {
      const nextPromos = state.promos.filter((p) => p.id !== id);
      setState((prev) => ({
        ...prev,
        promos: nextPromos,
      }));
      setDraft((prev) => ({
        ...prev,
        items: syncAutoPromoGiftItems(
          prev.items,
          state.products,
          nextPromos,
          currentUser || undefined
        ),
      }));
      notify('Promo dihapus.', 'info');
    },
    [state.promos, state.products, currentUser, notify]
  );

  const togglePromoActive = useCallback(
    (id: string) => {
      const nextPromos = state.promos.map((p) => (p.id === id ? { ...p, active: !p.active } : p));
      setState((prev) => ({
        ...prev,
        promos: nextPromos,
      }));
      setDraft((prev) => ({
        ...prev,
        items: syncAutoPromoGiftItems(
          prev.items,
          state.products,
          nextPromos,
          currentUser || undefined
        ),
      }));
    },
    [state.promos, state.products, currentUser]
  );

  // === Coupons / Vouchers ===
  const upsertCoupon = useCallback(
    (coupon: Coupon) => {
      const normalizedCode = normalizeCouponCode(coupon.code);
      if (!normalizedCode) {
        notify('Kode kupon wajib diisi.', 'error');
        return;
      }
      const cleanCoupon: Coupon = {
        ...coupon,
        code: normalizedCode,
        name: coupon.name.trim() || normalizedCode,
        discountValue: Math.max(0, Number(coupon.discountValue) || 0),
        maxDiscountAmount:
          coupon.maxDiscountAmount && coupon.maxDiscountAmount > 0
            ? Math.round(coupon.maxDiscountAmount)
            : undefined,
        minOrderAmount:
          coupon.minOrderAmount && coupon.minOrderAmount > 0
            ? Math.round(coupon.minOrderAmount)
            : undefined,
        usageLimit:
          coupon.usageLimit && coupon.usageLimit > 0
            ? Math.round(coupon.usageLimit)
            : undefined,
        usedCount: Math.max(0, Math.round(coupon.usedCount || 0)),
        allowOnlineOrder: coupon.allowOnlineOrder !== false,
      };
      const dup = state.coupons.find(
        (c) => normalizeCouponCode(c.code) === normalizedCode && c.id !== cleanCoupon.id
      );
      if (dup) {
        notify(`Kode kupon "${normalizedCode}" sudah digunakan.`, 'error');
        return;
      }
      setState((prev) => {
        const exists = prev.coupons.some((c) => c.id === cleanCoupon.id);
        const nextCoupons = exists
          ? prev.coupons.map((c) => (c.id === cleanCoupon.id ? cleanCoupon : c))
          : [cleanCoupon, ...prev.coupons];
        return { ...prev, coupons: nextCoupons };
      });
      appendLog('Simpan Kupon', `${cleanCoupon.code} (${cleanCoupon.name})`, 'settings');
      notify(`Kupon "${cleanCoupon.code}" disimpan.`, 'success');
    },
    [state.coupons, appendLog, notify]
  );

  const deleteCoupon = useCallback(
    (id: string) => {
      const target = state.coupons.find((c) => c.id === id);
      setState((prev) => ({
        ...prev,
        coupons: prev.coupons.filter((c) => c.id !== id),
      }));
      if (target && draft.couponCode && normalizeCouponCode(draft.couponCode) === normalizeCouponCode(target.code)) {
        setDraft((prev) => ({ ...prev, couponCode: undefined }));
      }
      notify('Kupon dihapus.', 'info');
    },
    [state.coupons, draft.couponCode, notify]
  );

  const toggleCouponActive = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      coupons: prev.coupons.map((c) => (c.id === id ? { ...c, active: !c.active } : c)),
    }));
  }, []);

  const applyCouponToDraft = useCallback(
    (rawCode: string): { ok: boolean; message: string } => {
      const code = normalizeCouponCode(rawCode);
      if (!code) {
        return { ok: false, message: 'Masukkan kode kupon terlebih dahulu.' };
      }
      const coupon = state.coupons.find((c) => normalizeCouponCode(c.code) === code);
      const subtotal = draft.items.reduce((acc, it) => acc + it.unitPrice * it.qty, 0);
      const itemDiscountTotal = draft.items.reduce((acc, it) => acc + calcCartLineDiscount(it), 0);
      const promoEval = evaluatePromos(draft.items, state.products, state.promos);
      const promoDiscountAmount = Math.min(
        Math.max(0, subtotal - itemDiscountTotal),
        promoEval.promoDiscountAmount
      );
      const eligible = Math.max(0, subtotal - itemDiscountTotal - promoDiscountAmount);
      const check = evaluateCoupon(coupon, eligible, {
        channel: 'pos',
        ignoreUsageLimit: Boolean(
          draft.editingOrderId &&
            state.orders.some(
              (o) => o.id === draft.editingOrderId && coupon && o.couponId === coupon.id
            )
        ),
      });
      if (!check.valid || !coupon) {
        const msg = check.reason || 'Kode kupon tidak valid.';
        notify(msg, 'error');
        return { ok: false, message: msg };
      }
      setDraft((prev) => ({ ...prev, couponCode: coupon.code }));
      const msg = `Kupon ${coupon.code} terpasang (-Rp ${check.discountAmount.toLocaleString('id-ID')}).`;
      notify(msg, 'success');
      return { ok: true, message: msg };
    },
    [state.coupons, state.products, state.promos, state.orders, draft.items, draft.editingOrderId, notify]
  );

  const removeCouponFromDraft = useCallback(() => {
    setDraft((prev) => ({ ...prev, couponCode: undefined }));
    notify('Kupon dihapus dari transaksi.', 'info');
  }, [notify]);

  // === Shift ===
  const openShift = useCallback(
    (openingCash: number, cashierId?: string): Shift => {
      const actor = (cashierId && state.users.find((u) => u.id === cashierId)) || currentUser;
      const actorId = actor?.id || 'usr_kasir1';
      const existingOpen = state.shifts.find((s) => s.status === 'open' && s.cashierId === actorId);
      if (existingOpen) {
        notify(`Shift untuk ${actor?.name || 'kasir ini'} masih aktif.`, 'info');
        _setActiveNav('pos');
        return existingOpen;
      }
      const newShift: Shift = {
        id: uid('shf'),
        cashierId: actorId,
        cashierName: actor?.name || 'Kasir',
        openedAt: new Date().toISOString(),
        status: 'open',
        openingCash: Math.max(0, openingCash),
        cashSales: 0,
        nonCashSales: 0,
        depositCashTopup: 0,
        depositNonCashTopup: 0,
        cashExpenses: 0,
        expectedCash: Math.max(0, openingCash),
        totalOrders: 0,
      };
      setState((prev) => ({
        ...prev,
        shifts: [newShift, ...prev.shifts],
      }));
      appendLog('Buka Shift', `${newShift.cashierName} membuka shift modal ${openingCash}`, 'shift');
      if (state.settings.autoSync && state.settings.gasWebhookUrl.trim()) {
        syncShiftToGAS(state.settings.gasWebhookUrl, newShift);
      }
      setOpenedShiftPopup(newShift);
      _setActiveNav('pos');
      notify(`Shift ${newShift.cashierName} berhasil dibuka.`, 'success');
      return newShift;
    },
    [state.users, state.shifts, state.settings, currentUser, appendLog, notify]
  );

  const dismissOpenedShiftPopup = useCallback(() => {
    setOpenedShiftPopup(null);
  }, []);

  const closeShift = useCallback(
    (actualCash: number, notes = ''): Shift | null => {
      if (!activeShift) return null;
      if (state.settings.preventCloseShiftWithOpenOrders) {
        const openCount = state.orders.filter((o) => o.status === 'open').length;
        if (openCount > 0) {
          notify(
            `Tidak dapat tutup shift: masih ada ${openCount} order aktif yang belum selesai.`,
            'error'
          );
          return null;
        }
      }
      const effectiveCash =
        state.settings.showDrawerCountOnCloseShift === false
          ? activeShift.expectedCash
          : Math.max(0, actualCash);
      const closed: Shift = {
        ...activeShift,
        status: 'closed',
        closedAt: new Date().toISOString(),
        actualCash: effectiveCash,
        variance: effectiveCash - activeShift.expectedCash,
        notes,
      };
      setState((prev) => ({
        ...prev,
        shifts: prev.shifts.map((s) => (s.id === activeShift.id ? closed : s)),
      }));
      appendLog(
        'Tutup Shift',
        `${closed.cashierName} menutup shift. Kas fisik: ${effectiveCash}, Selisih: ${closed.variance}`,
        'shift'
      );
      if (state.settings.autoSync && state.settings.gasWebhookUrl.trim()) {
        syncShiftToGAS(state.settings.gasWebhookUrl, closed);
      }
      notify('Shift kasir ditutup & laporan tersimpan.', 'success');
      return closed;
    },
    [activeShift, state.orders, state.settings, appendLog, notify]
  );

  // === Cashier Attendance ===
  const getTodayDateKey = () => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  };

  const getUserTodayAttendance = useCallback(
    (userId: string): AttendanceRecord | undefined => {
      const todayKey = getTodayDateKey();
      return state.attendanceRecords.find(
        (rec) => rec.userId === userId && rec.dateKey === todayKey
      );
    },
    [state.attendanceRecords]
  );

  const clockInCashier = useCallback(
    (
      userId: string,
      notesOrOptions?:
        | string
        | {
            notes?: string;
            shiftSessionId?: string;
            photoDataUrl?: string;
          }
    ): AttendanceRecord | null => {
      const user = state.users.find((u) => u.id === userId);
      if (!user) return null;
      const todayKey = getTodayDateKey();
      const activeToday = state.attendanceRecords.find(
        (rec) => rec.userId === userId && rec.dateKey === todayKey && !rec.clockOutAt
      );
      if (activeToday) {
        notify(`${user.name} sudah absen masuk hari ini.`, 'info');
        return activeToday;
      }

      const opts =
        typeof notesOrOptions === 'string'
          ? { notes: notesOrOptions }
          : notesOrOptions || {};
      const cleanNotes = (opts.notes || '').trim();
      const nowDate = new Date();
      const sessions = getEffectiveShiftSessions(state.settings.shiftSessions);
      const selectedSession = opts.shiftSessionId
        ? sessions.find((s) => s.id === opts.shiftSessionId)
        : undefined;
      const lateness = evaluateShiftLateness(selectedSession, nowDate);

      const record: AttendanceRecord = {
        id: uid('att'),
        userId: user.id,
        userName: user.name,
        userRole: user.role,
        dateKey: todayKey,
        clockInAt: nowDate.toISOString(),
        status: lateness.isLate ? 'terlambat' : 'hadir',
        notes: cleanNotes || undefined,
        shiftSessionId: selectedSession?.id,
        shiftSessionName: selectedSession?.name,
        scheduledStartTime: selectedSession?.startTime,
        scheduledEndTime: selectedSession?.endTime,
        graceMinutes: selectedSession?.graceMinutes,
        lateMinutes: lateness.lateMinutes,
        isLate: lateness.isLate,
        clockInPhoto: opts.photoDataUrl || undefined,
      };
      setState((prev) => ({
        ...prev,
        attendanceRecords: [record, ...prev.attendanceRecords],
      }));
      const sessionSummary = selectedSession
        ? ` (${selectedSession.name} · ${
            lateness.isLate ? `Terlambat ${lateness.lateMinutes} mnt` : 'Tepat waktu'
          })`
        : '';
      appendLog('Absen Masuk Kasir', `${user.name} melakukan absen masuk${sessionSummary}`, 'auth');
      if (lateness.isLate) {
        notify(
          `Absen masuk ${user.name} dicatat — Terlambat ${lateness.lateMinutes} menit (${selectedSession?.name}).`,
          'info'
        );
      } else {
        notify(
          `Absen masuk ${user.name} berhasil dicatat${selectedSession ? ` (${selectedSession.name})` : ''}.`,
          'success'
        );
      }
      return record;
    },
    [state.users, state.attendanceRecords, state.settings.shiftSessions, appendLog, notify]
  );

  const clockOutCashier = useCallback(
    (
      userId: string,
      notesOrOptions?:
        | string
        | {
            notes?: string;
            photoDataUrl?: string;
          }
    ): AttendanceRecord | null => {
      const user = state.users.find((u) => u.id === userId);
      if (!user) return null;
      const todayKey = getTodayDateKey();
      const target =
        state.attendanceRecords.find(
          (rec) => rec.userId === userId && rec.dateKey === todayKey && !rec.clockOutAt
        ) || state.attendanceRecords.find((rec) => rec.userId === userId && !rec.clockOutAt);
      if (!target) {
        notify(`${user.name} belum melakukan absen masuk.`, 'error');
        return null;
      }

      const opts =
        typeof notesOrOptions === 'string'
          ? { notes: notesOrOptions }
          : notesOrOptions || {};
      const cleanNotes = (opts.notes || '').trim();

      const updated: AttendanceRecord = {
        ...target,
        clockOutAt: new Date().toISOString(),
        status: 'pulang',
        notes: cleanNotes ? [target.notes, cleanNotes].filter(Boolean).join(' · ') : target.notes,
        clockOutPhoto: opts.photoDataUrl || target.clockOutPhoto,
      };
      setState((prev) => ({
        ...prev,
        attendanceRecords: prev.attendanceRecords.map((rec) =>
          rec.id === target.id ? updated : rec
        ),
      }));
      appendLog('Absen Pulang Kasir', `${user.name} melakukan absen pulang`, 'auth');
      notify(`Absen pulang ${user.name} berhasil dicatat.`, 'success');
      return updated;
    },
    [state.users, state.attendanceRecords, appendLog, notify]
  );

  // === Expenses ===
  const addExpense = useCallback(
    (data: { category: Expense['category']; description: string; amount: number; accountId: string }) => {
      const acc = state.coa.find((c) => c.id === data.accountId);
      const expense: Expense = {
        id: uid('exp'),
        createdAt: new Date().toISOString(),
        category: data.category,
        description: data.description.trim(),
        amount: Math.max(0, data.amount),
        accountId: data.accountId,
        accountName: acc?.name || 'Kas Laci Kasir',
        shiftId: activeShift?.id,
        cashierId: currentUser?.id || 'usr_kasir1',
        cashierName: currentUser?.name || 'Kasir',
      };

      setState((prev) => {
        const isCashDrawer = data.accountId === 'coa_kas_laci';
        const nextShifts = prev.shifts.map((sh) => {
          if (sh.status !== 'open' || !isCashDrawer) return sh;
          if (!expense.shiftId || sh.id !== expense.shiftId) return sh;
          const cashExpenses = sh.cashExpenses + expense.amount;
          return {
            ...sh,
            cashExpenses,
            expectedCash: sh.openingCash + sh.cashSales - cashExpenses,
          };
        });
        const nextCoa = prev.coa.map((c) => {
          if (c.id === data.accountId) return { ...c, balance: c.balance - expense.amount };
          if (c.id === 'coa_beban_ops') return { ...c, balance: c.balance + expense.amount };
          return c;
        });
        return {
          ...prev,
          expenses: [expense, ...prev.expenses],
          shifts: nextShifts,
          coa: nextCoa,
        };
      });

      appendLog('Pengeluaran Kas', `${expense.category}: ${expense.description} (${expense.amount})`, 'finance');
      if (state.settings.autoSync && state.settings.gasWebhookUrl.trim()) {
        syncExpenseToGAS(state.settings.gasWebhookUrl, expense);
      }
      notify('Pengeluaran operasional dicatat.', 'success');
      return expense;
    },
    [state.coa, state.settings, activeShift, currentUser, appendLog, notify]
  );

  const deleteExpense = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        expenses: prev.expenses.filter((e) => e.id !== id),
      }));
      notify('Catatan pengeluaran dihapus.', 'info');
    },
    [notify]
  );

  // === Tables ===
  const moveTableOrder = useCallback(
    (fromTableId: string, toTableId: string) => {
      const fromTbl = state.tables.find((t) => t.id === fromTableId);
      const toTbl = state.tables.find((t) => t.id === toTableId);
      if (!fromTbl?.activeOrderId || !toTbl || toTbl.status !== 'available') return false;

      const ordId = fromTbl.activeOrderId;
      setState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) =>
          o.id === ordId ? { ...o, tableId: toTbl.id, tableName: toTbl.name } : o
        ),
        tables: prev.tables.map((t) => {
          if (t.id === fromTableId) {
            return { ...t, status: 'available' as const, activeOrderId: undefined, timer: undefined };
          }
          if (t.id === toTableId) {
            return {
              ...t,
              status: 'occupied' as const,
              activeOrderId: ordId,
              timer: fromTbl.timer,
            };
          }
          return t;
        }),
      }));
      setDraft((prev) =>
        prev.editingOrderId === ordId || prev.tableId === fromTableId
          ? { ...prev, tableId: toTbl.id }
          : prev
      );
      appendLog('Pindah Meja', `${fromTbl.name} -> ${toTbl.name}`, 'order');
      notify(`Order dipindahkan ke ${toTbl.name}.`, 'success');
      return true;
    },
    [state.tables, appendLog, notify]
  );

  const assignOrderToTable = useCallback(
    (orderId: string, toTableId: string) => {
      const ord = state.orders.find((o) => o.id === orderId && o.status === 'open');
      const toTbl = state.tables.find((t) => t.id === toTableId);
      if (!ord || !toTbl) return false;
      if (ord.tableId === toTbl.id) {
        notify(`Pesanan ${ord.orderNumber} sudah berada di ${toTbl.name}.`, 'info');
        return false;
      }
      if (toTbl.status !== 'available' && toTbl.activeOrderId !== ord.id) {
        notify(`${toTbl.name} sedang terisi pesanan lain.`, 'error');
        return false;
      }

      const oldTableLabel = ord.tableName || 'Tanpa Meja';
      const nowIso = new Date().toISOString();

      setState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) =>
          o.id === ord.id
            ? {
                ...o,
                orderType: 'Dine In',
                tableId: toTbl.id,
                tableName: toTbl.name,
                updatedAt: nowIso,
              }
            : o
        ),
        tables: prev.tables.map((t) => {
          if (t.id === toTbl.id) {
            return { ...t, status: 'occupied' as const, activeOrderId: ord.id };
          }
          if (t.id === ord.tableId || t.activeOrderId === ord.id) {
            return { ...t, status: 'available' as const, activeOrderId: undefined, timer: undefined };
          }
          return t;
        }),
      }));

      setDraft((prev) =>
        prev.editingOrderId === ord.id
          ? { ...prev, orderType: 'Dine In', tableId: toTbl.id }
          : prev
      );

      appendLog(
        'Pindah Order ke Meja',
        `${ord.orderNumber} (${oldTableLabel} -> ${toTbl.name})`,
        'order'
      );
      notify(`Pesanan ${ord.orderNumber} dipindahkan ke ${toTbl.name}.`, 'success');
      return true;
    },
    [state.orders, state.tables, appendLog, notify]
  );

  const upsertTable = useCallback(
    (
      table: Omit<TableItem, 'id' | 'status' | 'activeOrderId'> & { id?: string }
    ): TableItem | null => {
      const cleanName = table.name.trim();
      const cleanArea = table.area.trim() || state.tableAreas[0] || 'Indoor';
      const cleanCap = Math.max(1, Math.min(40, Math.round(Number(table.capacity) || 2)));
      if (!cleanName) {
        notify('Nama meja wajib diisi.', 'error');
        return null;
      }

      const duplicate = state.tables.some(
        (t) => t.id !== table.id && t.name.trim().toLowerCase() === cleanName.toLowerCase()
      );
      if (duplicate) {
        notify(`Nama meja "${cleanName}" sudah ada.`, 'error');
        return null;
      }

      let savedTable: TableItem | null = null;
      setState((prev) => {
        const existing = table.id ? prev.tables.find((t) => t.id === table.id) : undefined;
        savedTable = existing
          ? { ...existing, name: cleanName, area: cleanArea, capacity: cleanCap }
          : {
              id: uid('tbl'),
              name: cleanName,
              area: cleanArea,
              capacity: cleanCap,
              status: 'available',
            };
        const nextTables = existing
          ? prev.tables.map((t) => (t.id === existing.id ? savedTable! : t))
          : [...prev.tables, savedTable];
        const nextAreas = prev.tableAreas.some(
          (a) => a.toLowerCase() === cleanArea.toLowerCase()
        )
          ? prev.tableAreas
          : [...prev.tableAreas, cleanArea];
        const nextOrders =
          existing && existing.name !== cleanName
            ? prev.orders.map((o) =>
                o.tableId === existing.id && o.status === 'open'
                  ? { ...o, tableName: cleanName }
                  : o
              )
            : prev.orders;
        return {
          ...prev,
          tables: nextTables,
          tableAreas: nextAreas,
          orders: nextOrders,
        };
      });

      appendLog(
        table.id ? 'Ubah Meja' : 'Tambah Meja',
        `${cleanName} (${cleanArea} · ${cleanCap} kursi)`,
        'settings'
      );
      notify(`Meja "${cleanName}" disimpan.`, 'success');
      return savedTable;
    },
    [state.tableAreas, state.tables, appendLog, notify]
  );

  const deleteTable = useCallback(
    (id: string): boolean => {
      const target = state.tables.find((t) => t.id === id);
      if (!target) return false;
      const hasActiveOrder =
        target.status !== 'available' ||
        state.orders.some((o) => o.status === 'open' && o.tableId === id);
      if (hasActiveOrder) {
        notify(`Meja "${target.name}" sedang terisi order aktif dan tidak bisa dihapus.`, 'error');
        return false;
      }
      setState((prev) => ({
        ...prev,
        tables: prev.tables.filter((t) => t.id !== id),
      }));
      setDraft((prev) => (prev.tableId === id ? { ...prev, tableId: '' } : prev));
      appendLog('Hapus Meja', `${target.name} (${target.area})`, 'settings');
      notify(`Meja "${target.name}" dihapus.`, 'info');
      return true;
    },
    [state.tables, state.orders, appendLog, notify]
  );

  const addTableArea = useCallback(
    (name: string): boolean => {
      const clean = name.trim();
      if (!clean) {
        notify('Nama area wajib diisi.', 'error');
        return false;
      }
      if (state.tableAreas.some((a) => a.toLowerCase() === clean.toLowerCase())) {
        notify(`Area "${clean}" sudah ada.`, 'error');
        return false;
      }
      setState((prev) => ({
        ...prev,
        tableAreas: [...prev.tableAreas, clean],
      }));
      appendLog('Tambah Area Meja', clean, 'settings');
      notify(`Area "${clean}" ditambahkan.`, 'success');
      return true;
    },
    [state.tableAreas, appendLog, notify]
  );

  const deleteTableArea = useCallback(
    (name: string): boolean => {
      if (state.tableAreas.length <= 1) {
        notify('Minimal harus tersisa 1 area meja.', 'error');
        return false;
      }
      const usedBy = state.tables.filter((t) => t.area === name).length;
      if (usedBy > 0) {
        notify(
          `Area "${name}" masih dipakai oleh ${usedBy} meja. Pindahkan atau hapus mejanya terlebih dahulu.`,
          'error'
        );
        return false;
      }
      setState((prev) => ({
        ...prev,
        tableAreas: prev.tableAreas.filter((a) => a !== name),
      }));
      appendLog('Hapus Area Meja', name, 'settings');
      notify(`Area "${name}" dihapus.`, 'info');
      return true;
    },
    [state.tableAreas, state.tables, appendLog, notify]
  );

  const startTableTimer = useCallback(
    (
      tableId: string,
      params: { mode: TableTimer['mode']; durationMinutes: number; hourlyRate?: number }
    ): boolean => {
      const target = state.tables.find((t) => t.id === tableId);
      if (!target) return false;
      const mode = params.mode === 'stopwatch' ? 'stopwatch' : 'countdown';
      const durationMinutes =
        mode === 'countdown' ? Math.max(1, Math.round(params.durationMinutes || 60)) : 0;
      const hourlyRate = Math.max(0, Math.round(params.hourlyRate || 0));
      const timer: TableTimer = {
        mode,
        startedAt: new Date().toISOString(),
        durationMinutes,
        addedMinutes: 0,
        ...(hourlyRate > 0 ? { hourlyRate } : {}),
      };
      setState((prev) => ({
        ...prev,
        tables: prev.tables.map((t) => (t.id === tableId ? { ...t, timer } : t)),
      }));
      const durLabel = mode === 'stopwatch' ? 'Open Time (Stopwatch)' : `${durationMinutes} menit`;
      appendLog('Mulai Timer Meja', `${target.name} (${durLabel})`, 'order');
      notify(`Timer ${target.name} dimulai (${durLabel}).`, 'success');
      return true;
    },
    [state.tables, appendLog, notify]
  );

  const extendTableTimer = useCallback(
    (tableId: string, addMinutes: number): boolean => {
      const target = state.tables.find((t) => t.id === tableId);
      if (!target || !target.timer) return false;
      const cleanAdd = Math.max(1, Math.round(addMinutes || 0));
      const currentTimer = target.timer;
      let nextTimer: TableTimer;

      if (currentTimer.mode === 'stopwatch') {
        const elapsedMins = Math.max(
          0,
          Math.round((Date.now() - new Date(currentTimer.startedAt).getTime()) / 60000)
        );
        nextTimer = {
          ...currentTimer,
          mode: 'countdown',
          durationMinutes: elapsedMins + cleanAdd,
          addedMinutes: (currentTimer.addedMinutes || 0) + cleanAdd,
        };
      } else {
        nextTimer = {
          ...currentTimer,
          durationMinutes: Math.max(1, currentTimer.durationMinutes + cleanAdd),
          addedMinutes: (currentTimer.addedMinutes || 0) + cleanAdd,
        };
      }

      setState((prev) => ({
        ...prev,
        tables: prev.tables.map((t) => (t.id === tableId ? { ...t, timer: nextTimer } : t)),
      }));
      appendLog('Tambah Timer Meja', `${target.name} (+${cleanAdd} menit)`, 'order');
      notify(`Timer ${target.name} ditambah +${cleanAdd} menit.`, 'success');
      return true;
    },
    [state.tables, appendLog, notify]
  );

  const stopTableTimer = useCallback(
    (tableId: string): boolean => {
      const target = state.tables.find((t) => t.id === tableId);
      if (!target || !target.timer) return false;
      setState((prev) => ({
        ...prev,
        tables: prev.tables.map((t) => (t.id === tableId ? { ...t, timer: undefined } : t)),
      }));
      appendLog('Hentikan Timer Meja', target.name, 'order');
      notify(`Timer ${target.name} dihentikan.`, 'info');
      return true;
    },
    [state.tables, appendLog, notify]
  );

  const recordClosingBook = useCallback(
    (entry: Omit<DailyClosingBook, 'id' | 'closedAt' | 'closedBy'>): DailyClosingBook => {
      const record: DailyClosingBook = {
        ...entry,
        id: uid('cls'),
        closedAt: new Date().toISOString(),
        closedBy: currentUser?.name || 'Owner',
      };
      setState((prev) => ({
        ...prev,
        closingBooks: [record, ...prev.closingBooks],
      }));
      appendLog(
        'Tutup Buku Custom',
        `${record.label} · Omzet ${record.netSales} (${record.orderCount} order)`,
        'finance'
      );
      notify(`Tutup buku "${record.label}" berhasil disimpan.`, 'success');
      return record;
    },
    [currentUser, appendLog, notify]
  );

  const deleteClosingBook = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        closingBooks: prev.closingBooks.filter((c) => c.id !== id),
      }));
      notify('Riwayat tutup buku dihapus.', 'info');
    },
    [notify]
  );

  // === Back Office & Settings ===
  const upsertProduct = useCallback(
    (product: Product) => {
      setState((prev) => {
        const activeBiz = normalizeBusinessType(prev.settings.businessType);
        const taggedProduct: Product = {
          ...product,
          businessType: product.businessType || activeBiz,
        };
        const prevProd = prev.products.find((p) => p.id === taggedProduct.id);
        const exists = Boolean(prevProd);
        const nextProducts = exists
          ? prev.products.map((p) => (p.id === taggedProduct.id ? taggedProduct : p))
          : [taggedProduct, ...prev.products];
        let nextMovements = prev.stockMovements;
        if (isProductTrackedStock(taggedProduct)) {
          const before = prevProd ? roundStock(prevProd.stock || 0) : 0;
          const after = roundStock(taggedProduct.stock || 0);
          const diff = roundStock(after - before);
          if ((!prevProd && after !== 0) || (prevProd && diff !== 0)) {
            nextMovements = [
              {
                id: uid('mv'),
                createdAt: new Date().toISOString(),
                createdBy: currentUser?.name || 'Owner',
                targetType: 'product' as const,
                targetId: taggedProduct.id,
                targetName: taggedProduct.name,
                movementType: (prevProd ? 'edit' : 'in') as StockMovementType,
                qtyBefore: before,
                qtyChange: diff,
                qtyAfter: after,
                unit: taggedProduct.unit || 'pcs',
                note: prevProd ? 'Perubahan stok dari edit produk' : 'Stok awal produk baru',
              },
              ...prev.stockMovements,
            ].slice(0, 500);
          }
        }
        if (prev.settings.autoSync && prev.settings.gasWebhookUrl.trim()) {
          syncProductsToGAS(prev.settings.gasWebhookUrl, nextProducts);
        }
        return {
          ...prev,
          products: nextProducts,
          stockMovements: nextMovements,
          productsByBusiness: {
            ...(prev.productsByBusiness || {}),
            [activeBiz]: nextProducts,
          },
        };
      });
      appendLog('Simpan Produk', `${product.sku} - ${product.name}`, 'inventory');
      notify(`Produk "${product.name}" disimpan.`, 'success');
    },
    [appendLog, notify, currentUser?.name]
  );

  const loadPercetakanSampleProducts = useCallback(() => {
    const samples = createDefaultPercetakanProducts();
    let addedCount = 0;
    setState((prev) => {
      const existingIds = new Set(prev.products.map((p) => p.id));
      const existingSkus = new Set(prev.products.map((p) => p.sku.trim().toLowerCase()));
      const toAdd = samples.filter(
        (s) => !existingIds.has(s.id) && !existingSkus.has(s.sku.trim().toLowerCase())
      );
      addedCount = toAdd.length;
      if (toAdd.length === 0) return prev;
      const nextProducts = [...prev.products, ...toAdd];
      return {
        ...prev,
        products: nextProducts,
        productsByBusiness: {
          ...(prev.productsByBusiness || {}),
          percetakan: nextProducts,
        },
      };
    });
    if (addedCount > 0) {
      appendLog('Contoh Produk Percetakan', `${addedCount} produk cetak & bahan ditambahkan`, 'inventory');
      notify(`${addedCount} contoh produk Percetakan (Spanduk, Stiker, Brosur, Kartu Nama) berhasil ditambahkan.`, 'success');
    } else {
      notify('Semua contoh produk Percetakan sudah ada di katalog.', 'info');
    }
  }, [appendLog, notify]);

  const separateNonPercetakanProducts = useCallback(() => {
    let movedCount = 0;
    setState((prev) => {
      const percetakanOnly: Product[] = [];
      const nonPercetakan: Product[] = [];
      for (const p of prev.products) {
        const looksLikePrint =
          p.businessType === 'percetakan' ||
          Boolean(p.printPricingMode) ||
          p.unit === 'm²' ||
          p.variants?.some((v) => typeof v.stock === 'number');
        if (looksLikePrint) {
          percetakanOnly.push({ ...p, businessType: 'percetakan' });
        } else {
          nonPercetakan.push(p);
        }
      }
      movedCount = nonPercetakan.length;
      if (movedCount === 0) return prev;
      const existingFnb = prev.productsByBusiness?.fnb || [];
      const mergedFnbIds = new Set(existingFnb.map((x) => x.id));
      const archivedFnb = [
        ...existingFnb,
        ...nonPercetakan.filter((x) => !mergedFnbIds.has(x.id)),
      ];
      return {
        ...prev,
        products: percetakanOnly,
        productsByBusiness: {
          ...(prev.productsByBusiness || {}),
          fnb: archivedFnb,
          percetakan: percetakanOnly,
        },
      };
    });
    if (movedCount > 0) {
      appendLog('Pisahkan Produk Non-Percetakan', `${movedCount} menu non-percetakan diarsipkan`, 'inventory');
      notify(`${movedCount} menu non-percetakan dipisahkan dari katalog Percetakan.`, 'success');
    } else {
      notify('Katalog sudah khusus berisi produk Percetakan.', 'info');
    }
  }, [appendLog, notify]);

  const deleteProduct = useCallback(
    (id: string) => {
      setState((prev) => {
        const activeBiz = normalizeBusinessType(prev.settings.businessType);
        const nextProducts = prev.products.filter((p) => p.id !== id);
        return {
          ...prev,
          products: nextProducts,
          productsByBusiness: {
            ...(prev.productsByBusiness || {}),
            [activeBiz]: nextProducts,
          },
        };
      });
      notify('Produk dihapus.', 'info');
    },
    [notify]
  );

  const deleteProducts = useCallback(
    (ids: string[]) => {
      const idSet = new Set(ids);
      if (idSet.size === 0) return;
      setState((prev) => ({
        ...prev,
        products: prev.products.filter((p) => !idSet.has(p.id)),
      }));
      appendLog('Hapus Produk Massal', `${idSet.size} produk dihapus sekaligus`, 'inventory');
      notify(`${idSet.size} produk berhasil dihapus.`, 'info');
    },
    [appendLog, notify]
  );

  const setProductsAvailable = useCallback(
    (ids: string[], available: boolean) => {
      const idSet = new Set(ids);
      if (idSet.size === 0) return;
      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) => (idSet.has(p.id) ? { ...p, available } : p)),
      }));
      notify(
        `${idSet.size} produk ditandai ${available ? 'Tersedia' : 'Produk Habis'}.`,
        'success'
      );
    },
    [notify]
  );

  const toggleProductFavorite = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      products: prev.products.map((p) => (p.id === id ? { ...p, favorite: !p.favorite } : p)),
    }));
  }, []);

  const toggleProductAvailable = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      products: prev.products.map((p) => (p.id === id ? { ...p, available: !p.available } : p)),
    }));
  }, []);

  const upsertIngredient = useCallback(
    (ing: Ingredient) => {
      setState((prev) => {
        const exists = prev.ingredients.some((i) => i.id === ing.id);
        return {
          ...prev,
          ingredients: exists
            ? prev.ingredients.map((i) => (i.id === ing.id ? ing : i))
            : [...prev.ingredients, ing],
        };
      });
      notify(`Bahan baku "${ing.name}" disimpan.`, 'success');
    },
    [notify]
  );

  const addStockPurchase = useCallback(
    (p: Omit<StockPurchase, 'id' | 'createdAt' | 'createdBy'>) => {
      const purchase: StockPurchase = {
        ...p,
        id: uid('pur'),
        createdAt: new Date().toISOString(),
        createdBy: currentUser?.name || 'Owner',
      };
      setState((prev) => {
        const targetIng = prev.ingredients.find((ig) => ig.id === p.ingredientId);
        const before = targetIng ? roundStock(targetIng.stock) : 0;
        const after = roundStock(before + p.qty);
        const mv: StockMovement = {
          id: uid('mv'),
          createdAt: purchase.createdAt,
          createdBy: purchase.createdBy || 'Owner',
          targetType: 'ingredient',
          targetId: p.ingredientId,
          targetName: p.ingredientName,
          movementType: 'in',
          qtyBefore: before,
          qtyChange: roundStock(p.qty),
          qtyAfter: after,
          unit: p.unit,
          note: p.supplier ? `Pembelian dari ${p.supplier}` : 'Pembelian stok bahan',
        };
        return {
          ...prev,
          stockPurchases: [purchase, ...prev.stockPurchases],
          stockMovements: [mv, ...prev.stockMovements].slice(0, 500),
          ingredients: prev.ingredients.map((ig) =>
            ig.id === p.ingredientId
              ? {
                  ...ig,
                  stock: after,
                  costPerUnit: p.qty > 0 ? Math.round(p.totalCost / p.qty) : ig.costPerUnit,
                }
              : ig
          ),
          coa: prev.coa.map((c) => {
            if (c.id === p.accountId) return { ...c, balance: c.balance - p.totalCost };
            if (c.id === 'coa_beban_ops') return { ...c, balance: c.balance + p.totalCost };
            return c;
          }),
        };
      });
      appendLog('Pembelian Stok', `${p.ingredientName} +${p.qty} ${p.unit} (${p.totalCost})`, 'inventory');
      notify('Pembelian stok dicatat & saldo bahan diperbarui.', 'success');
    },
    [currentUser, appendLog, notify]
  );

  const performStockOpname = useCallback(
    (op: Omit<StockOpname, 'id' | 'createdAt' | 'createdBy' | 'diff'>) => {
      const diff = roundStock(op.physicalStock - op.systemStock);
      const entry: StockOpname = {
        ...op,
        id: uid('opn'),
        diff,
        createdAt: new Date().toISOString(),
        createdBy: currentUser?.name || 'Owner',
      };
      setState((prev) => {
        const unitLabel =
          op.targetType === 'product'
            ? prev.products.find((pr) => pr.id === op.targetId)?.unit || 'pcs'
            : prev.ingredients.find((ig) => ig.id === op.targetId)?.unit || 'unit';
        const mv: StockMovement = {
          id: uid('mv'),
          createdAt: entry.createdAt,
          createdBy: entry.createdBy || 'Owner',
          targetType: op.targetType,
          targetId: op.targetId,
          targetName: op.targetName,
          movementType: 'opname',
          qtyBefore: roundStock(op.systemStock),
          qtyChange: diff,
          qtyAfter: roundStock(op.physicalStock),
          unit: unitLabel,
          note: op.note || 'Stok opname',
        };
        return {
          ...prev,
          stockOpnames: [entry, ...prev.stockOpnames],
          stockMovements: [mv, ...prev.stockMovements].slice(0, 500),
          products:
            op.targetType === 'product'
              ? prev.products.map((pr) => (pr.id === op.targetId ? { ...pr, stock: roundStock(op.physicalStock) } : pr))
              : prev.products,
          ingredients:
            op.targetType === 'ingredient'
              ? prev.ingredients.map((ig) => (ig.id === op.targetId ? { ...ig, stock: roundStock(op.physicalStock) } : ig))
              : prev.ingredients,
        };
      });
      appendLog('Stok Opname', `${op.targetName}: Sistem ${op.systemStock} -> Fisik ${op.physicalStock}`, 'inventory');
      notify('Stok opname tersimpan.', 'success');
    },
    [currentUser, appendLog, notify]
  );

  const addStockMovement = useCallback(
    (input: {
      targetType: 'product' | 'ingredient';
      targetId: string;
      movementType: 'in' | 'out' | 'opname';
      qty: number;
      unitId?: string;
      reference?: string;
      note?: string;
    }) => {
      const cleanQty = Number(input.qty);
      if (!Number.isFinite(cleanQty) || (input.movementType !== 'opname' && cleanQty <= 0) || cleanQty < 0) {
        notify('Jumlah stok tidak valid.', 'error');
        return;
      }
      const nowIso = new Date().toISOString();
      const actorName = currentUser?.name || 'Owner';

      setState((prev) => {
        if (input.targetType === 'product') {
          const prod = prev.products.find((p) => p.id === input.targetId);
          if (!prod) return prev;
          const unitOpt = input.unitId
            ? prod.multiUnits?.find((u) => u.id === input.unitId)
            : undefined;
          const factor = unitOpt ? getUnitFactorToBase(unitOpt) : 1;
          const baseDelta = roundStock(cleanQty * factor);
          const before = roundStock(prod.stock || 0);
          const after =
            input.movementType === 'opname'
              ? Math.max(0, roundStock(baseDelta))
              : input.movementType === 'in'
              ? Math.max(0, roundStock(before + baseDelta))
              : Math.max(0, roundStock(before - baseDelta));
          const actualChange = roundStock(after - before);
          const unitNote = unitOpt ? ` (${cleanQty} ${unitOpt.name})` : '';
          const mv: StockMovement = {
            id: uid('mv'),
            createdAt: nowIso,
            createdBy: actorName,
            targetType: 'product',
            targetId: prod.id,
            targetName: prod.name,
            movementType: input.movementType,
            qtyBefore: before,
            qtyChange: actualChange,
            qtyAfter: after,
            unit: prod.unit || 'pcs',
            reference: input.reference?.trim() || undefined,
            note: `${input.note?.trim() || (input.movementType === 'in' ? 'Stok masuk' : input.movementType === 'out' ? 'Stok keluar' : 'Penyesuaian stok')}${unitNote}`,
          };
          const activeBiz = normalizeBusinessType(prev.settings.businessType);
          const nextProducts = prev.products.map((p) => (p.id === prod.id ? { ...p, stock: after } : p));
          return {
            ...prev,
            products: nextProducts,
            productsByBusiness: {
              ...(prev.productsByBusiness || {}),
              [activeBiz]: nextProducts,
            },
            stockMovements: [mv, ...prev.stockMovements].slice(0, 500),
          };
        }

        const ing = prev.ingredients.find((i) => i.id === input.targetId);
        if (!ing) return prev;
        const before = roundStock(ing.stock || 0);
        const after =
          input.movementType === 'opname'
            ? Math.max(0, roundStock(cleanQty))
            : input.movementType === 'in'
            ? Math.max(0, roundStock(before + cleanQty))
            : Math.max(0, roundStock(before - cleanQty));
        const mv: StockMovement = {
          id: uid('mv'),
          createdAt: nowIso,
          createdBy: actorName,
          targetType: 'ingredient',
          targetId: ing.id,
          targetName: ing.name,
          movementType: input.movementType,
          qtyBefore: before,
          qtyChange: roundStock(after - before),
          qtyAfter: after,
          unit: ing.unit || 'unit',
          reference: input.reference?.trim() || undefined,
          note:
            input.note?.trim() ||
            (input.movementType === 'in'
              ? 'Stok masuk bahan'
              : input.movementType === 'out'
              ? 'Stok keluar bahan'
              : 'Penyesuaian stok bahan'),
        };
        return {
          ...prev,
          ingredients: prev.ingredients.map((i) => (i.id === ing.id ? { ...i, stock: after } : i)),
          stockMovements: [mv, ...prev.stockMovements].slice(0, 500),
        };
      });
      appendLog(
        input.movementType === 'in'
          ? 'Stok Masuk'
          : input.movementType === 'out'
          ? 'Stok Keluar'
          : 'Penyesuaian Stok',
        `${input.qty} · ${input.note || '-'}`,
        'inventory'
      );
      notify(
        input.movementType === 'in'
          ? 'Stok masuk berhasil dicatat.'
          : input.movementType === 'out'
          ? 'Stok keluar berhasil dicatat.'
          : 'Penyesuaian stok tersimpan.',
        'success'
      );
    },
    [currentUser, appendLog, notify]
  );

  const adjustCOABalance = useCallback(
    (accountId: string, amount: number, note: string) => {
      setState((prev) => ({
        ...prev,
        coa: prev.coa.map((c) => (c.id === accountId ? { ...c, balance: c.balance + amount } : c)),
      }));
      appendLog('Mutasi COA', `${accountId} mutasi ${amount} (${note})`, 'finance');
      notify('Saldo akun COA diperbarui.', 'success');
    },
    [appendLog, notify]
  );

  const recordZakatPayment = useCallback(
    (baseProfit: number, accountId: string, note: string) => {
      const amount = Math.round(Math.max(0, baseProfit) * 0.025);
      const acc = state.coa.find((c) => c.id === accountId);
      const rec: ZakatRecord = {
        id: uid('zkt'),
        paidAt: new Date().toISOString(),
        baseProfit,
        ratePercent: 2.5,
        amount,
        accountId,
        accountName: acc?.name || 'Bank',
        note: note || 'Pembayaran Zakat Perniagaan 2,5%',
        paidBy: currentUser?.name || 'Owner',
      };
      setState((prev) => ({
        ...prev,
        zakatRecords: [rec, ...prev.zakatRecords],
        coa: prev.coa.map((c) => {
          if (c.id === accountId) return { ...c, balance: c.balance - amount };
          if (c.id === 'coa_beban_zakat') return { ...c, balance: c.balance + amount };
          return c;
        }),
      }));
      appendLog('Bayar Zakat 2,5%', `Nominal ${amount} dari ${rec.accountName}`, 'finance');
      notify('Pembayaran Zakat 2,5% berhasil dicatat.', 'success');
    },
    [state.coa, currentUser, appendLog, notify]
  );

  const upsertUser = useCallback(
    (user: User) => {
      setState((prev) => {
        const exists = prev.users.some((u) => u.id === user.id);
        return {
          ...prev,
          users: exists ? prev.users.map((u) => (u.id === user.id ? user : u)) : [...prev.users, user],
        };
      });
      appendLog('Manajemen User', `Simpan akun ${user.username} (${user.role})`, 'settings');
      notify(`User "${user.name}" disimpan.`, 'success');
    },
    [appendLog, notify]
  );

  const deleteUser = useCallback(
    (id: string) => {
      if (id === currentUser?.id) {
        notify('Tidak dapat menghapus user yang sedang aktif.', 'error');
        return;
      }
      setState((prev) => ({
        ...prev,
        users: prev.users.filter((u) => u.id !== id),
      }));
      notify('User dihapus.', 'info');
    },
    [currentUser, notify]
  );

  // === Employee & Commission Management ===
  const upsertEmployee = useCallback(
    (employee: Employee) => {
      const cleanName = employee.name.trim();
      if (!cleanName) {
        notify('Nama karyawan wajib diisi.', 'error');
        return;
      }
      setState((prev) => {
        const exists = prev.employees.some((e) => e.id === employee.id);
        const nextEmp: Employee = {
          ...employee,
          name: cleanName,
          roleTitle: employee.roleTitle?.trim() || undefined,
          phone: employee.phone?.trim() || undefined,
        };
        return {
          ...prev,
          employees: exists
            ? prev.employees.map((e) => (e.id === employee.id ? nextEmp : e))
            : [nextEmp, ...prev.employees],
        };
      });
      appendLog('Karyawan Komisi', `Simpan karyawan "${cleanName}"`, 'settings');
      notify(`Data karyawan "${cleanName}" disimpan.`, 'success');
    },
    [appendLog, notify]
  );

  const deleteEmployee = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        employees: prev.employees.filter((e) => e.id !== id),
      }));
      notify('Karyawan dihapus.', 'info');
    },
    [notify]
  );

  const toggleEmployeeActive = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      employees: prev.employees.map((e) => (e.id === id ? { ...e, active: !e.active } : e)),
    }));
  }, []);

  const updateProductCommission = useCallback(
    (
      productId: string,
      patch: { commissionEnabled: boolean; commissionType: CommissionType; commissionValue: number }
    ) => {
      const cleanVal =
        patch.commissionType === 'percent'
          ? Math.min(100, Math.max(0, Number(patch.commissionValue || 0)))
          : Math.max(0, Math.round(Number(patch.commissionValue || 0)));
      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) =>
          p.id === productId
            ? {
                ...p,
                commissionEnabled: patch.commissionEnabled,
                commissionType: patch.commissionType,
                commissionValue: cleanVal,
              }
            : p
        ),
      }));
    },
    []
  );

  const bulkUpdateProductCommission = useCallback(
    (
      productIds: string[],
      patch: { commissionEnabled: boolean; commissionType: CommissionType; commissionValue: number }
    ) => {
      const idSet = new Set(productIds);
      const cleanVal =
        patch.commissionType === 'percent'
          ? Math.min(100, Math.max(0, Number(patch.commissionValue || 0)))
          : Math.max(0, Math.round(Number(patch.commissionValue || 0)));
      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) =>
          idSet.has(p.id)
            ? {
                ...p,
                commissionEnabled: patch.commissionEnabled,
                commissionType: patch.commissionType,
                commissionValue: cleanVal,
              }
            : p
        ),
      }));
      notify(`Pengaturan komisi diterapkan ke ${productIds.length} produk.`, 'success');
    },
    [notify]
  );

  const updateSettings = useCallback(
    (patch: Partial<POSSettings>) => {
      const normalizedPatch: Partial<POSSettings> = { ...patch };
      if (patch.businessType && patch.businessType !== 'fnb') {
        normalizedPatch.enableTables = false;
        normalizedPatch.requireTableForDineIn = false;
      }
      if (normalizedPatch.requirePinOnAppClose === true && stateRef.current.currentUserId) {
        writeTabUnlockedUserId(stateRef.current.currentUserId);
      }
      if (normalizedPatch.autoLockIdleMinutes !== undefined) {
        normalizedPatch.autoLockIdleMinutes = Math.max(
          0,
          Math.round(Number(normalizedPatch.autoLockIdleMinutes) || 0)
        );
        markUserActivity();
      }
      setState((prev) => {
        const prevBiz = normalizeBusinessType(prev.settings.businessType);
        const nextBiz = patch.businessType ? normalizeBusinessType(patch.businessType) : prevBiz;
        if (patch.businessType && nextBiz !== prevBiz) {
          const prevMap = { ...(prev.productsByBusiness || {}) };
          prevMap[prevBiz] = prev.products;
          const nextProducts = Array.isArray(prevMap[nextBiz]) ? prevMap[nextBiz]! : [];
          return {
            ...prev,
            products: nextProducts,
            productsByBusiness: prevMap,
            settings: { ...prev.settings, ...normalizedPatch },
          };
        }
        return {
          ...prev,
          settings: { ...prev.settings, ...normalizedPatch },
        };
      });
      if (patch.businessType) {
        const nextType = patch.businessType;
        setDraft((prev) => {
          if (prev.editingOrderId) return prev;
          return {
            ...prev,
            orderType: getDefaultOrderTypeForBusiness(nextType),
            tableId: nextType === 'fnb' ? prev.tableId : '',
          };
        });
      }
      appendLog('Ubah Pengaturan', 'Memperbarui konfigurasi outlet/integrasi', 'settings');
      notify('Pengaturan disimpan.', 'success');
    },
    [appendLog, notify, markUserActivity]
  );

  const syncAllPendingToGAS = useCallback(async () => {
    const url = state.settings.gasWebhookUrl.trim();
    if (!url) {
      notify('Masukkan URL Google Apps Script terlebih dahulu.', 'error');
      return;
    }
    const queueRes = await flushSyncQueue(url);
    const prodRes = await syncProductsToGAS(url, state.products);
    setPendingSyncCount(loadSyncQueue().length);
    if (prodRes.ok) {
      setState((prev) => ({
        ...prev,
        settings: { ...prev.settings, lastSyncedAt: new Date().toISOString() },
      }));
      notify(
        `Sync selesai! ${queueRes.synced} antrean & ${state.products.length} produk terkirim.`,
        'success'
      );
    } else {
      notify(prodRes.message, 'error');
    }
  }, [state.settings.gasWebhookUrl, state.products, notify]);

  const resetDemoData = useCallback(() => {
    writeTabUnlockedUserId(null);
    writeSessionLastActivityAt(null);
    setState({
      users: INITIAL_USERS,
      products: INITIAL_PRODUCTS,
      ingredients: INITIAL_INGREDIENTS,
      tableAreas: INITIAL_TABLE_AREAS,
      tables: INITIAL_TABLES,
      orders: [],
      shifts: [],
      expenses: [],
      logs: [],
      coa: INITIAL_COA,
      zakatRecords: [],
      closingBooks: [],
      stockPurchases: [],
      stockOpnames: [],
      stockMovements: [],
      printerAreas: INITIAL_PRINTER_AREAS,
      tenantPrintJobs: [],
      attendanceRecords: [],
      approvalRequests: [],
      customers: [],
      depositTransactions: [],
      pointTransactions: [],
      promos: [],
      coupons: [],
      employees: [],
      settings: INITIAL_SETTINGS,
      accountSessionActive: false,
      currentUserId: null,
    });
    setDraft(createEmptyDraft('fnb'));
    _setActiveNav('pos');
    notify('Aplikasi dikosongkan ke pengaturan awal. Silakan registrasi ulang.', 'info');
  }, [notify]);

  const exportFullBackup = useCallback(() => {
    return JSON.stringify(state, null, 2);
  }, [state]);

  const importFullBackup = useCallback(
    (jsonText: string) => {
      try {
        const parsed = JSON.parse(jsonText) as PersistedState;
        if (!Array.isArray(parsed.products) || !Array.isArray(parsed.users)) {
          notify('Format file backup tidak valid.', 'error');
          return false;
        }
      const hydratedUsers = parsed.users.map((u) => {
        const p: Partial<User['permissions']> = u.permissions || {};
        return {
          ...u,
          permissions: {
            canAccessBackOffice: p.canAccessBackOffice ?? u.role === 'owner',
            canVoidWithoutOtp: p.canVoidWithoutOtp ?? u.role === 'owner',
            canEditSavedOrderWithoutOtp: p.canEditSavedOrderWithoutOtp ?? u.role === 'owner',
            canManageProducts: p.canManageProducts ?? u.role === 'owner',
            canViewReports: p.canViewReports ?? true,
            canManageExpenses: p.canManageExpenses ?? true,
            canGiveDiscount: p.canGiveDiscount ?? true,
            hideOrderTotal: p.hideOrderTotal ?? false,
            canViewBackOfficeLink: p.canViewBackOfficeLink ?? u.role === 'owner',
            attendanceOnly: p.attendanceOnly ?? u.role === 'absensi',
          },
        };
      });
      setState((prev) => ({
        ...prev,
        ...parsed,
        users: hydratedUsers,
        tableAreas:
          Array.isArray(parsed.tableAreas) && parsed.tableAreas.length
            ? parsed.tableAreas
            : prev.tableAreas || INITIAL_TABLE_AREAS,
        closingBooks: Array.isArray(parsed.closingBooks)
          ? parsed.closingBooks
          : prev.closingBooks || [],
        settings: { ...INITIAL_SETTINGS, ...(parsed.settings || {}) },
        printerAreas: Array.isArray(parsed.printerAreas)
          ? parsed.printerAreas
          : prev.printerAreas || INITIAL_PRINTER_AREAS,
        tenantPrintJobs: Array.isArray(parsed.tenantPrintJobs)
          ? parsed.tenantPrintJobs
          : prev.tenantPrintJobs || [],
        approvalRequests: Array.isArray(parsed.approvalRequests)
          ? parsed.approvalRequests
          : prev.approvalRequests || [],
        customers: Array.isArray(parsed.customers) ? parsed.customers : prev.customers || [],
        depositTransactions: Array.isArray(parsed.depositTransactions)
          ? parsed.depositTransactions
          : prev.depositTransactions || [],
        pointTransactions: Array.isArray(parsed.pointTransactions)
          ? parsed.pointTransactions
          : prev.pointTransactions || [],
        promos: Array.isArray(parsed.promos) ? parsed.promos : prev.promos || [],
        coupons: Array.isArray(parsed.coupons) ? parsed.coupons : prev.coupons || [],
        employees: Array.isArray(parsed.employees) ? parsed.employees : prev.employees || [],
      }));
      notify('Backup data berhasil dipulihkan.', 'success');
      return true;
    } catch {
      notify('Gagal membaca JSON backup.', 'error');
      return false;
    }
  },
  [notify]
);

  const upsertPrinterArea = useCallback(
    (area: PrinterArea) => {
      setState((prev) => {
        const exists = prev.printerAreas.some((pa) => pa.id === area.id);
        return {
          ...prev,
          printerAreas: exists
            ? prev.printerAreas.map((pa) => (pa.id === area.id ? area : pa))
            : [...prev.printerAreas, area],
        };
      });
      appendLog(
        'Printer Area',
        `Simpan printer ${area.name} (${area.tenantName} · ${area.connectionType})`,
        'settings'
      );
      notify(`Printer area "${area.name}" disimpan.`, 'success');
    },
    [appendLog, notify]
  );

  const deletePrinterArea = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        printerAreas: prev.printerAreas.filter((pa) => pa.id !== id),
        products: prev.products.map((p) => {
          const nextIds = p.printerAreaIds?.filter((aid) => aid !== id);
          const nextPrimary = p.printerAreaId === id ? nextIds?.[0] || '' : p.printerAreaId;
          return {
            ...p,
            printerAreaId: nextPrimary,
            printerAreaIds: nextIds && nextIds.length > 0 ? nextIds : undefined,
          };
        }),
      }));
      appendLog('Printer Area', `Hapus printer area ${id}`, 'settings');
      notify('Printer area dihapus.', 'info');
    },
    [appendLog, notify]
  );

  const assignProductsToPrinterArea = useCallback(
    (productIds: string[], printerAreaId: string) => {
      const idSet = new Set(productIds);
      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) => {
          if (!idSet.has(p.id)) return p;
          if (printerAreaId === '') {
            return { ...p, printerAreaId: '', printerAreaIds: undefined };
          }
          if (printerAreaId === 'none') {
            return { ...p, printerAreaId: 'none', printerAreaIds: [] };
          }
          return { ...p, printerAreaId, printerAreaIds: [printerAreaId] };
        }),
      }));
      const targetName =
        printerAreaId === ''
          ? 'Otomatis (Kategori)'
          : printerAreaId === 'none'
          ? 'Tidak Cetak Tenant'
          : state.printerAreas.find((pa) => pa.id === printerAreaId)?.tenantName || 'Tenant';
      notify(`${productIds.length} produk diarahkan ke ${targetName}.`, 'success');
    },
    [state.printerAreas, notify]
  );

  const assignProductsToPrinterAreas = useCallback(
    (
      productIds: string[],
      printerAreaIds: string[],
      mode: 'auto' | 'none' | 'custom' = 'custom'
    ) => {
      const idSet = new Set(productIds);
      const uniqueIds = Array.from(new Set(printerAreaIds.filter((id) => id && id !== 'none')));
      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) => {
          if (!idSet.has(p.id)) return p;
          if (mode === 'none') {
            return { ...p, printerAreaId: 'none', printerAreaIds: [] };
          }
          if (mode === 'auto' || uniqueIds.length === 0) {
            return { ...p, printerAreaId: '', printerAreaIds: undefined };
          }
          return { ...p, printerAreaId: uniqueIds[0], printerAreaIds: uniqueIds };
        }),
      }));
      const targetLabel =
        mode === 'none'
          ? 'Tidak Cetak Tenant'
          : mode === 'auto' || uniqueIds.length === 0
          ? 'Otomatis (Kategori)'
          : uniqueIds
              .map((id) => state.printerAreas.find((pa) => pa.id === id)?.tenantName || id)
              .join(', ');
      notify(`${productIds.length} produk diarahkan ke ${targetLabel}.`, 'success');
    },
    [state.printerAreas, notify]
  );

  const assignProductsToKdsStations = useCallback(
    (
      productIds: string[],
      stationIds: string[],
      mode: 'all' | 'none' | 'custom' = 'custom'
    ) => {
      const idSet = new Set(productIds);
      const uniqueIds = Array.from(new Set(stationIds.filter((id) => id && id !== 'none')));
      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) => {
          if (!idSet.has(p.id)) return p;
          if (mode === 'none') {
            return { ...p, kdsStationIds: ['none'] };
          }
          if (mode === 'all' || uniqueIds.length === 0) {
            return { ...p, kdsStationIds: undefined };
          }
          return { ...p, kdsStationIds: uniqueIds };
        }),
      }));
      notify(
        mode === 'none'
          ? `${productIds.length} produk dinonaktifkan dari Kitchen Display.`
          : mode === 'all' || uniqueIds.length === 0
          ? `${productIds.length} produk dikirim ke semua station KDS.`
          : `${productIds.length} produk dihubungkan ke ${uniqueIds.length} station KDS.`,
        'success'
      );
    },
    [notify]
  );

  const assignProductsPrintLabel = useCallback(
    (productIds: string[], enabled: boolean) => {
      const idSet = new Set(productIds);
      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) => (idSet.has(p.id) ? { ...p, printLabel: enabled } : p)),
      }));
      notify(
        enabled
          ? `Cetak Label diaktifkan untuk ${productIds.length} produk.`
          : `Cetak Label dinonaktifkan untuk ${productIds.length} produk.`,
        'success'
      );
    },
    [notify]
  );

  const reprintTenantJob = useCallback(
    async (jobId: string) => {
      const job = state.tenantPrintJobs.find((j) => j.id === jobId);
      if (!job) return;
      if (
        job.printerAreaId === 'co_kasir_slot' ||
        job.printerAreaId === 'co_kasir_bt' ||
        job.printerAreaId === 'co_kasir'
      ) {
        const coSlot = resolvePrinterSlotConfig(state.settings, 'co', state.printerAreas);
        const btPrefs = getBluetoothPrefs();
        const coOrderForBytes: Order = {
          id: job.id,
          orderNumber: job.orderNumber,
          createdAt: job.createdAt,
          updatedAt: job.createdAt,
          status: 'open',
          orderType: job.orderType,
          tableName: job.tableName,
          customerName: job.customerName,
          guestCount: 1,
          cashierId: 'kasir',
          cashierName: job.cashierName || 'Kasir',
          items: job.items,
          subtotal: 0,
          discountAmount: 0,
          taxAmount: 0,
          serviceAmount: 0,
          total: 0,
          payments: [],
        };
        const res =
          coSlot.printerType === 'label'
            ? await dispatchMultipleJobsToSlot(
                coSlot,
                buildLabelStickerJobs(coOrderForBytes, state.settings, {
                  labelSize: coSlot.labelSize || '40x30mm',
                  labelProtocol: coSlot.labelProtocol || 'tspl',
                  paperSize: coSlot.paperSize,
                  autoCut: coSlot.autoCut !== false,
                }),
                'Captain Order (CO)'
              )
            : await dispatchBytesToSlot(
                coSlot,
                buildEscPosTenantTicket({
                  tenantName: 'CHECKER (CO)',
                  printerName: 'Printer Captain Order (CO)',
                  orderNumber: job.orderNumber,
                  createdAt: job.createdAt,
                  orderType: job.orderType,
                  tableName: job.tableName,
                  customerName: job.customerName,
                  cashierName: job.cashierName || 'Kasir',
                  items: job.items,
                  paperSize: coSlot.paperSize || btPrefs.paperSize,
                  autoCut: coSlot.autoCut !== false,
                  outletName: state.settings.outletName,
                }),
                'Captain Order (CO)'
              );
        setState((prev) => ({
          ...prev,
          tenantPrintJobs: prev.tenantPrintJobs.map((j) =>
            j.id === jobId
              ? { ...j, status: res.ok ? 'sent' : 'failed', statusMessage: res.message }
              : j
          ),
        }));
        if (!res.ok) {
          notify(res.message, res.noPrinterConnected ? 'info' : 'error');
          if (!res.noPrinterConnected) {
            triggerPrinterAlert(res.message);
          }
        }
        return;
      }

      if (job.printerAreaId === 'label_slot') {
        const labelSlot = resolvePrinterSlotConfig(state.settings, 'label', state.printerAreas);
        const labelOrder: Order = {
          id: job.id,
          orderNumber: job.orderNumber,
          createdAt: job.createdAt,
          updatedAt: job.createdAt,
          status: 'open',
          orderType: job.orderType,
          tableName: job.tableName,
          customerName: job.customerName,
          guestCount: 1,
          cashierId: 'kasir',
          cashierName: job.cashierName || 'Kasir',
          items: job.items,
          subtotal: 0,
          discountAmount: 0,
          taxAmount: 0,
          serviceAmount: 0,
          total: 0,
          payments: [],
        };
        const lblJobs = buildLabelStickerJobs(labelOrder, state.settings, {
          labelSize: labelSlot.labelSize || '40x30mm',
          labelProtocol: labelSlot.labelProtocol || 'tspl',
          paperSize: labelSlot.paperSize,
          autoCut: labelSlot.autoCut !== false,
        });
        const res = await dispatchMultipleJobsToSlot(labelSlot, lblJobs, 'Printer Label');
        setState((prev) => ({
          ...prev,
          tenantPrintJobs: prev.tenantPrintJobs.map((j) =>
            j.id === jobId
              ? { ...j, status: res.ok ? 'sent' : 'failed', statusMessage: res.message }
              : j
          ),
        }));
        if (!res.ok) {
          notify(res.message, res.noPrinterConnected ? 'info' : 'error');
          if (!res.noPrinterConnected) {
            triggerPrinterAlert(res.message);
          }
        }
        return;
      }
      const printer = state.printerAreas.find((pa) => pa.id === job.printerAreaId);
      if (!printer) {
        const msg = 'Printer area untuk tiket ini sudah dihapus atau tidak ditemukan.';
        notify(msg, 'error');
        triggerPrinterAlert(msg);
        return;
      }
      const res = await sendJobToTenantPrinter(printer, job, state.settings);
      setState((prev) => ({
        ...prev,
        tenantPrintJobs: prev.tenantPrintJobs.map((j) =>
          j.id === jobId ? { ...j, status: res.status, statusMessage: res.statusMessage } : j
        ),
      }));
      if (res.status === 'failed') {
        notify(res.statusMessage, res.noPrinterConnected ? 'info' : 'error');
        if (!res.noPrinterConnected) {
          triggerPrinterAlert(res.statusMessage);
        }
      }
    },
    [state.tenantPrintJobs, state.printerAreas, state.settings, notify, triggerPrinterAlert]
  );

  const clearTenantPrintJobs = useCallback(() => {
    setState((prev) => ({ ...prev, tenantPrintJobs: [] }));
    notify('Riwayat tiket tenant dibersihkan.', 'info');
  }, [notify]);

  const updateClientServerConfig = useCallback(
    (patch: Partial<ClientServerConfig>) => {
      const prevCfg = clientServerConfig;
      const next: ClientServerConfig = {
        ...prevCfg,
        ...patch,
        serverUrl: normalizeServerHttpUrl(patch.serverUrl ?? prevCfg.serverUrl),
        roomCode: normalizeRoomCode(patch.roomCode ?? prevCfg.roomCode),
        authCode: normalizeAuthCode(patch.authCode ?? prevCfg.authCode),
        deviceName: (patch.deviceName ?? prevCfg.deviceName).trim() || 'Perangkat POS',
      };

      const leavingClientToLocal = prevCfg.mode === 'client' && next.mode !== 'client';
      clientServerModeRef.current = next.mode;
      if (next.mode === 'standalone') {
        clientHasSyncedOnceRef.current = false;
      }

      saveClientServerConfig(next);
      setClientServerConfig(next);

      if (leavingClientToLocal) {
        // Pulihkan data lokal milik perangkat ini sendiri (agar data Server/Client tidak terbawa ke Standalone/Server lokal)
        const localRestored = loadPersistedStateFromStorage(STORAGE_KEY, true);
        lastBroadcastJsonRef.current = JSON.stringify(extractSharedOutletState(localRestored));
        setState(localRestored);
        setDraft(createEmptyDraft(localRestored.settings.businessType || 'fnb'));
        _setActiveNav('pos');
        if (next.mode === 'server') {
          if (isLikelyStaticCloudHost(next.serverUrl) || clientServerTransportRef.current === 'cloud') {
            clientServerTransportRef.current = 'cloud';
            const shared = extractSharedOutletState(localRestored);
            void publishCsRoomStateFirestore({
              roomCode: next.roomCode,
              authCode: next.authCode,
              clientId: clientIdRef.current,
              deviceName: next.deviceName,
              role: 'server',
              sharedState: shared as unknown as Record<string, unknown>,
            });
          } else {
            const shared = extractSharedOutletState(localRestored);
            void pushRoomStateHttp(
              next.serverUrl,
              next.roomCode,
              clientIdRef.current,
              shared,
              next.authCode,
              'server'
            );
          }
        }
      } else if (next.mode === 'server') {
        if (isLikelyStaticCloudHost(next.serverUrl) || clientServerTransportRef.current === 'cloud') {
          clientServerTransportRef.current = 'cloud';
          const shared = extractSharedOutletState(stateRef.current);
          lastBroadcastJsonRef.current = JSON.stringify(shared);
          void publishCsRoomStateFirestore({
            roomCode: next.roomCode,
            authCode: next.authCode,
            clientId: clientIdRef.current,
            deviceName: next.deviceName,
            role: 'server',
            sharedState: shared as unknown as Record<string, unknown>,
          });
        } else {
          const shared = extractSharedOutletState(stateRef.current);
          lastBroadcastJsonRef.current = JSON.stringify(shared);
          void pushRoomStateHttp(
            next.serverUrl,
            next.roomCode,
            clientIdRef.current,
            shared,
            next.authCode,
            'server'
          );
        }
      }

      notify('Konfigurasi Client-Server diperbarui.', 'info');
    },
    [clientServerConfig, notify]
  );

  const connectAsClient = useCallback(
    async (params: {
      serverUrl: string;
      roomCode?: string;
      authCode: string;
      deviceName?: string;
    }): Promise<{ ok: boolean; message: string }> => {
      const targetUrl = normalizeServerHttpUrl(params.serverUrl);
      const auth = normalizeAuthCode(params.authCode);
      const room = normalizeRoomCode(params.roomCode || 'EZPOS-01');
      const devName = params.deviceName?.trim() || 'Perangkat Kasir Client';

      let useCloudRelay = isLikelyStaticCloudHost(targetUrl);
      let res: {
        ok: boolean;
        message: string;
        roomCode?: string;
        revision?: number;
        sharedState?: unknown;
        peers?: ClientServerPeer[];
        isStaticHost?: boolean;
      };

      if (useCloudRelay) {
        res = await pairCsRoomFirestore({
          roomCode: room,
          authCode: auth,
          clientId: clientIdRef.current,
          deviceName: devName,
        });
      } else {
        res = await pairClientWithServer({
          serverUrl: targetUrl,
          roomCode: room,
          authCode: auth,
          deviceName: devName,
        });
        if (!res.ok && res.isStaticHost) {
          useCloudRelay = true;
          res = await pairCsRoomFirestore({
            roomCode: room,
            authCode: auth,
            clientId: clientIdRef.current,
            deviceName: devName,
          });
        }
      }

      if (!res.ok) {
        return {
          ok: false,
          message: res.message || 'Gagal terhubung ke Server multi-perangkat.',
        };
      }

      const resolvedRoom = res.roomCode || room;
      const baseClientCache = loadPersistedStateFromStorage(CLIENT_CACHE_STORAGE_KEY, false);
      clientServerModeRef.current = 'client';
      clientServerTransportRef.current = useCloudRelay ? 'cloud' : 'ws';
      clientHasSyncedOnceRef.current = Boolean(res.sharedState);

      if (res.sharedState) {
        const next = mergeRemoteSharedState(
          baseClientCache,
          res.sharedState as Partial<SharedOutletState>
        );
        next.accountSessionActive = true;
        if (next.settings.requirePinOnAppClose && !readTabUnlockedUserId()) {
          next.currentUserId = null;
        }
        lastBroadcastJsonRef.current = JSON.stringify(extractSharedOutletState(next));
        setState(next);
      } else {
        setState({
          ...baseClientCache,
          accountSessionActive: true,
        });
      }

      const nextCfg: ClientServerConfig = {
        mode: 'client',
        serverUrl: targetUrl,
        roomCode: resolvedRoom,
        authCode: auth,
        deviceName: devName,
      };
      saveClientServerConfig(nextCfg);
      setClientServerConfig(nextCfg);
      setClientServerStatus((prev) => ({
        ...prev,
        connectionState: 'connected',
        revision: res.revision ?? prev.revision,
        peers: res.peers ?? prev.peers,
        lastSyncedAt: new Date().toISOString(),
        error: null,
        transport: useCloudRelay ? 'cloud' : 'ws',
      }));
      notify(
        `Terhubung ke Server Room ${resolvedRoom}${useCloudRelay ? ' (Cloud)' : ''}!`,
        'success'
      );
      return {
        ok: true,
        message: `Berhasil terhubung ke Server Room ${resolvedRoom}.`,
      };
    },
    [notify]
  );

  const autoJoinAttemptedRef = useRef(false);
  useEffect(() => {
    if (autoJoinAttemptedRef.current) return;
    autoJoinAttemptedRef.current = true;
    if (typeof window === 'undefined' || !window.location.search) return;
    const parsed = parseClientJoinUrl(window.location.href);
    if (!parsed || parsed.mode !== 'client') return;
    const cleanUrl = `${window.location.pathname}${window.location.hash || ''}`;
    window.history.replaceState({}, '', cleanUrl || '/');
    void connectAsClient({
      serverUrl: parsed.serverUrl,
      roomCode: parsed.roomCode,
      authCode: parsed.authCode,
      deviceName: parsed.deviceName || 'Perangkat Kasir Client',
    }).then((res) => {
      if (!res.ok) {
        notify(res.message, 'error');
      }
    });
  }, [connectAsClient, notify]);

  const pushStateToServer = useCallback(() => {
    if (clientServerConfig.mode === 'standalone') {
      notify('Aktifkan mode Server atau Client terlebih dahulu.', 'error');
      return;
    }
    if (
      clientServerTransportRef.current === 'cloud' ||
      isLikelyStaticCloudHost(clientServerConfig.serverUrl)
    ) {
      const shared = extractSharedOutletState(stateRef.current);
      lastBroadcastJsonRef.current = JSON.stringify(shared);
      void publishCsRoomStateFirestore({
        roomCode: clientServerConfig.roomCode,
        authCode: clientServerConfig.authCode,
        clientId: clientIdRef.current,
        deviceName: clientServerConfig.deviceName || 'Perangkat POS',
        role: clientServerConfig.mode === 'server' ? 'server' : 'client',
        sharedState: shared as unknown as Record<string, unknown>,
      }).then((res) => {
        if (!res.ok) {
          notify(res.error || 'Gagal mengirim data ke Server Cloud.', 'error');
          return;
        }
        setClientServerStatus((prev) => ({
          ...prev,
          connectionState: 'connected',
          revision: res.revision ?? prev.revision,
          peers: res.peers ?? prev.peers,
          lastSyncedAt: new Date().toISOString(),
          error: null,
          transport: 'cloud',
        }));
        notify('Seluruh data outlet berhasil dikirim ke Server Cloud!', 'success');
      });
      return;
    }
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      notify('Koneksi ke Server belum aktif.', 'error');
      return;
    }
    const shared = extractSharedOutletState(stateRef.current);
    lastBroadcastJsonRef.current = JSON.stringify(shared);
    ws.send(
      JSON.stringify({
        type: 'state:push',
        roomCode: normalizeRoomCode(clientServerConfig.roomCode),
        clientId: clientIdRef.current,
        sharedState: shared,
      })
    );
    notify('Seluruh data outlet dikirim ke Server.', 'success');
  }, [
    clientServerConfig.mode,
    clientServerConfig.roomCode,
    clientServerConfig.authCode,
    clientServerConfig.deviceName,
    clientServerConfig.serverUrl,
    notify,
  ]);

  const pullStateFromServer = useCallback(async () => {
    if (clientServerConfig.mode === 'standalone') return;
    if (
      clientServerTransportRef.current === 'cloud' ||
      isLikelyStaticCloudHost(clientServerConfig.serverUrl)
    ) {
      const res = await fetchCsRoomFirestore({
        roomCode: clientServerConfig.roomCode,
        authCode: clientServerConfig.authCode,
      });
      if (!res.ok) {
        notify(res.message || 'Gagal menarik data dari Server Cloud.', 'error');
        return;
      }
      if (!res.sharedState) {
        notify('Data outlet di Server Cloud masih kosong.', 'info');
        return;
      }
      clientHasSyncedOnceRef.current = true;
      setState((prev) => {
        const next = mergeRemoteSharedState(prev, res.sharedState as Partial<SharedOutletState>);
        lastBroadcastJsonRef.current = JSON.stringify(extractSharedOutletState(next));
        return next;
      });
      setClientServerStatus((prev) => ({
        ...prev,
        connectionState: 'connected',
        revision: res.revision ?? prev.revision,
        peers: res.peers ?? prev.peers,
        lastSyncedAt: new Date().toISOString(),
        error: null,
        transport: 'cloud',
      }));
      notify('Data terbaru berhasil disinkronkan dari Server Cloud.', 'success');
      return;
    }
    const res = await fetchServerRoomSnapshot(
      clientServerConfig.serverUrl,
      clientServerConfig.roomCode
    );
    if (!res.ok) {
      notify(res.message || 'Gagal menarik data dari Server.', 'error');
      return;
    }
    if (!res.sharedState) {
      notify('Data outlet di Server masih kosong.', 'info');
      return;
    }
    setState((prev) => {
      const next = mergeRemoteSharedState(prev, res.sharedState as Partial<SharedOutletState>);
      lastBroadcastJsonRef.current = JSON.stringify(extractSharedOutletState(next));
      return next;
    });
    setClientServerStatus((prev) => ({
      ...prev,
      revision: res.revision ?? prev.revision,
      peers: res.peers ?? prev.peers,
      lastSyncedAt: new Date().toISOString(),
    }));
    notify('Data terbaru berhasil disinkronkan dari Server.', 'success');
  }, [clientServerConfig.mode, clientServerConfig.serverUrl, clientServerConfig.roomCode, firebaseUser?.uid, notify]);

  // === Google Cloud Sync (Firebase Auth + Firestore Real-Time) ===
  const applyCloudSectionToState = useCallback(
    (prev: PersistedState, sectionId: OutletSectionId, payload: Record<string, unknown>): PersistedState => {
      switch (sectionId) {
        case 'settings': {
          const remoteSettings = payload.value as Partial<POSSettings> | undefined;
          if (!remoteSettings || typeof remoteSettings !== 'object') return prev;
          const mergedSettings: POSSettings = {
            ...INITIAL_SETTINGS,
            ...prev.settings,
            ...remoteSettings,
            mainPrinterDeviceId: prev.settings.mainPrinterDeviceId,
            billPrinterDeviceId: prev.settings.billPrinterDeviceId,
            coPrinterDeviceId: prev.settings.coPrinterDeviceId,
          };
          if (
            mergedSettings.onlineOrderCustomDomain?.trim().toLowerCase() ===
            LEGACY_ONLINE_ORDER_DOMAIN.toLowerCase()
          ) {
            mergedSettings.onlineOrderCustomDomain = '';
          }
          return { ...prev, settings: mergedSettings };
        }
        case 'products':
          return Array.isArray(payload.items)
            ? { ...prev, products: payload.items as Product[] }
            : prev;
        case 'products_by_business':
          return payload.value && typeof payload.value === 'object'
            ? { ...prev, productsByBusiness: payload.value as Partial<Record<BusinessType, Product[]>> }
            : prev;
        case 'ingredients':
          return Array.isArray(payload.items)
            ? { ...prev, ingredients: payload.items as Ingredient[] }
            : prev;
        case 'tables':
          return {
            ...prev,
            tableAreas: Array.isArray(payload.tableAreas)
              ? (payload.tableAreas as string[])
              : prev.tableAreas,
            tables: Array.isArray(payload.tables)
              ? (payload.tables as TableItem[])
              : prev.tables,
          };
        case 'users': {
          if (!Array.isArray(payload.items) || payload.items.length === 0) return prev;
          const nextUsers = payload.items as User[];
          if (standaloneBackOffice) {
            const currentMatch = nextUsers.find(
              (u) => u.id === prev.currentUserId && u.active && u.role === 'owner'
            );
            if (currentMatch) {
              return { ...prev, users: nextUsers };
            }
            const cloudOwner = nextUsers.find((u) => u.active && u.role === 'owner');
            if (cloudOwner) {
              return {
                ...prev,
                users: nextUsers,
                accountSessionActive: true,
                currentUserId: cloudOwner.id,
              };
            }
            const prevSynthetic = prev.users.find((u) => u.id === 'owner_cloud_google');
            if (prevSynthetic) {
              return {
                ...prev,
                users: [prevSynthetic, ...nextUsers],
                accountSessionActive: true,
                currentUserId: prevSynthetic.id,
              };
            }
          }
          return { ...prev, users: nextUsers };
        }
        case 'customers':
          return Array.isArray(payload.items)
            ? { ...prev, customers: payload.items as Customer[] }
            : prev;
        case 'finance':
          return {
            ...prev,
            coa: Array.isArray(payload.coa) ? (payload.coa as COAAccount[]) : prev.coa,
            zakatRecords: Array.isArray(payload.zakatRecords)
              ? (payload.zakatRecords as ZakatRecord[])
              : prev.zakatRecords,
            closingBooks: Array.isArray(payload.closingBooks)
              ? (payload.closingBooks as DailyClosingBook[])
              : prev.closingBooks,
          };
        case 'promos':
          return {
            ...prev,
            promos: Array.isArray(payload.items) ? (payload.items as PromoRule[]) : prev.promos,
            coupons: Array.isArray(payload.coupons) ? (payload.coupons as Coupon[]) : prev.coupons,
          };
        case 'employees':
          return Array.isArray(payload.items)
            ? { ...prev, employees: payload.items as Employee[] }
            : prev;
        case 'printer_areas':
          return {
            ...prev,
            printerAreas: Array.isArray(payload.printerAreas)
              ? (payload.printerAreas as PrinterArea[])
              : prev.printerAreas,
            tenantPrintJobs: Array.isArray(payload.tenantPrintJobs)
              ? (payload.tenantPrintJobs as TenantPrintJob[])
              : prev.tenantPrintJobs,
          };
        case 'stock_movements':
          return {
            ...prev,
            stockPurchases: Array.isArray(payload.stockPurchases)
              ? (payload.stockPurchases as StockPurchase[])
              : prev.stockPurchases,
            stockOpnames: Array.isArray(payload.stockOpnames)
              ? (payload.stockOpnames as StockOpname[])
              : prev.stockOpnames,
            stockMovements: Array.isArray(payload.stockMovements)
              ? (payload.stockMovements as StockMovement[])
              : prev.stockMovements,
          };
        case 'attendance':
          return Array.isArray(payload.items)
            ? { ...prev, attendanceRecords: payload.items as AttendanceRecord[] }
            : prev;
        case 'approvals':
          return Array.isArray(payload.items)
            ? { ...prev, approvalRequests: payload.items as ApprovalRequest[] }
            : prev;
        case 'deposit_tx':
          return Array.isArray(payload.items)
            ? { ...prev, depositTransactions: payload.items as DepositTransaction[] }
            : prev;
        case 'point_tx':
          return Array.isArray(payload.items)
            ? { ...prev, pointTransactions: payload.items as PointTransaction[] }
            : prev;
        case 'logs':
          return Array.isArray(payload.items)
            ? { ...prev, logs: payload.items as ActivityLog[] }
            : prev;
        default:
          return prev;
      }
    },
    []
  );

  const flushCloudDiff = useCallback(
    async (uid: string, forceMeta = false) => {
      if (cloudSyncInFlightRef.current) return;
      cloudSyncInFlightRef.current = true;
      setCloudSyncStatus('syncing');
      setCloudSyncError(null);
      try {
        const cur = stateRef.current;
        const safeClientId = clientIdRef.current.slice(0, 128);
        const sectionPayloads = buildSectionPayloads(cur);

        let dirtyCount = 0;
        const changedSections: OutletSectionId[] = [];
        for (const sid of ALL_SECTION_IDS) {
          const fp = fastFingerprint(sectionPayloads[sid]);
          if (cloudPushedSectionsRef.current[sid] !== fp) {
            changedSections.push(sid);
            dirtyCount++;
          }
        }

        const recentOrders = cur.orders.slice(0, 200);
        const currentOrderIds = new Set<string>();
        const changedOrders: Array<{ order: Order; fp: string; safeId: string; knownExists: boolean }> = [];
        for (const ord of recentOrders) {
          const safeId = toSafeFirestoreId(ord.id, 'ord');
          currentOrderIds.add(safeId);
          const fp = fastFingerprint(ord);
          const prevFp = cloudPushedOrdersRef.current.get(safeId);
          if (prevFp !== fp) {
            changedOrders.push({ order: ord, fp, safeId, knownExists: prevFp !== undefined });
            dirtyCount++;
          }
        }
        const deletedOrderIds: string[] = [];
        if (cloudOutletMetaExistsRef.current) {
          for (const existingId of cloudPushedOrdersRef.current.keys()) {
            if (!currentOrderIds.has(existingId)) {
              deletedOrderIds.push(existingId);
              dirtyCount++;
            }
          }
        }

        const recentShifts = cur.shifts.slice(0, 80);
        const changedShifts: Array<{ shift: Shift; fp: string; safeId: string; knownExists: boolean }> = [];
        for (const sh of recentShifts) {
          const safeId = toSafeFirestoreId(sh.id, 'shf');
          const fp = fastFingerprint(sh);
          const prevFp = cloudPushedShiftsRef.current.get(safeId);
          if (prevFp !== fp) {
            changedShifts.push({ shift: sh, fp, safeId, knownExists: prevFp !== undefined });
            dirtyCount++;
          }
        }

        const recentExpenses = cur.expenses.slice(0, 120);
        const currentExpenseIds = new Set<string>();
        const changedExpenses: Array<{ expense: Expense; fp: string; safeId: string; knownExists: boolean }> = [];
        for (const ex of recentExpenses) {
          const safeId = toSafeFirestoreId(ex.id, 'exp');
          currentExpenseIds.add(safeId);
          const fp = fastFingerprint(ex);
          const prevFp = cloudPushedExpensesRef.current.get(safeId);
          if (prevFp !== fp) {
            changedExpenses.push({ expense: ex, fp, safeId, knownExists: prevFp !== undefined });
            dirtyCount++;
          }
        }
        const deletedExpenseIds: string[] = [];
        if (cloudOutletMetaExistsRef.current) {
          for (const existingId of cloudPushedExpensesRef.current.keys()) {
            if (!currentExpenseIds.has(existingId)) {
              deletedExpenseIds.push(existingId);
              dirtyCount++;
            }
          }
        }

        if (dirtyCount === 0 && !forceMeta && cloudOutletMetaExistsRef.current) {
          setCloudSyncStatus('synced');
          return;
        }

        const nextRev = cloudRevisionRef.current + 1;
        await ensureOutletMeta({
          ownerId: uid,
          outletName: cur.settings.outletName,
          businessType: cur.settings.businessType || 'fnb',
          clientId: safeClientId,
          revision: nextRev,
        });
        cloudOutletMetaExistsRef.current = true;
        cloudRevisionRef.current = nextRev;

        for (const sid of changedSections) {
          const payload = sectionPayloads[sid];
          await pushSectionDoc({
            ownerId: uid,
            sectionId: sid,
            payload,
            clientId: safeClientId,
            revision: nextRev,
            knownExists: cloudKnownSectionsRef.current.has(sid),
          });
          cloudKnownSectionsRef.current.add(sid);
          cloudPushedSectionsRef.current[sid] = fastFingerprint(payload);
        }

        for (const item of changedOrders) {
          await pushOrderDoc({
            ownerId: uid,
            order: item.order,
            clientId: safeClientId,
            knownExists: item.knownExists,
          });
          cloudPushedOrdersRef.current.set(item.safeId, item.fp);
        }

        for (const delId of deletedOrderIds) {
          await deleteOrderDoc(uid, delId);
          cloudPushedOrdersRef.current.delete(delId);
        }

        for (const item of changedShifts) {
          await pushShiftDoc({
            ownerId: uid,
            shift: item.shift,
            clientId: safeClientId,
            knownExists: item.knownExists,
          });
          cloudPushedShiftsRef.current.set(item.safeId, item.fp);
        }

        for (const item of changedExpenses) {
          await pushExpenseDoc({
            ownerId: uid,
            expense: item.expense,
            clientId: safeClientId,
            knownExists: item.knownExists,
          });
          cloudPushedExpensesRef.current.set(item.safeId, item.fp);
        }

        for (const delId of deletedExpenseIds) {
          await deleteExpenseDoc(uid, delId);
          cloudPushedExpensesRef.current.delete(delId);
        }

        setCloudSyncStatus('synced');
        setCloudLastSyncedAt(new Date().toISOString());
      } catch (err) {
        console.error('Cloud sync write error:', err);
        const detail = err instanceof Error ? err.message : String(err || '');
        setCloudSyncStatus('error');
        setCloudSyncError(
          isQuotaExceededError(err)
            ? 'Kuota harian Google Firebase sudah penuh. Akan direset otomatis besok.'
            : detail.includes('Missing or insufficient permissions') || detail.includes('PERMISSION_DENIED')
            ? 'Akses database ditolak oleh aturan keamanan Firestore.'
            : 'Gagal menyinkronkan ke Google Cloud. Coba lagi.'
        );
      } finally {
        cloudSyncInFlightRef.current = false;
      }
    },
    []
  );

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setFirebaseAuthReady(true);
      if (!user) {
        cloudReadyForWritesRef.current = false;
        cloudOutletMetaExistsRef.current = false;
        cloudPushedSectionsRef.current = {};
        cloudKnownSectionsRef.current = new Set();
        cloudPushedOrdersRef.current.clear();
        cloudPushedShiftsRef.current.clear();
        cloudPushedExpensesRef.current.clear();
        setCloudSyncStatus('disconnected');
        setCloudSyncError(null);
      }
    });
    return unsub;
  }, []);

  // Load initial cloud outlet snapshot & attach real-time listeners once authenticated
  useEffect(() => {
    if (!firebaseAuthReady || !firebaseUser?.uid) return;
    const uid = firebaseUser.uid;
    let cancelled = false;
    const unsubscribers: Array<() => void> = [];

    const startSync = async () => {
      setCloudSyncStatus('connecting');
      setCloudSyncError(null);
      cloudReadyForWritesRef.current = false;
      cloudPushedSectionsRef.current = {};
      cloudKnownSectionsRef.current = new Set();
      cloudPushedOrdersRef.current.clear();
      cloudPushedShiftsRef.current.clear();
      cloudPushedExpensesRef.current.clear();

      try {
        const loaded = await loadCloudOutletSnapshot(uid);
        if (cancelled) return;

        if (loaded.exists) {
          cloudOutletMetaExistsRef.current = true;
          cloudRevisionRef.current = loaded.revision;

          for (const sid of Object.keys(loaded.sections) as OutletSectionId[]) {
            const payload = loaded.sections[sid];
            if (payload) {
              cloudKnownSectionsRef.current.add(sid);
              cloudPushedSectionsRef.current[sid] = fastFingerprint(payload);
            }
          }
          for (const ord of loaded.orders) {
            cloudPushedOrdersRef.current.set(
              toSafeFirestoreId(ord.id, 'ord'),
              fastFingerprint(ord)
            );
          }
          for (const sh of loaded.shifts) {
            cloudPushedShiftsRef.current.set(
              toSafeFirestoreId(sh.id, 'shf'),
              fastFingerprint(sh)
            );
          }
          for (const ex of loaded.expenses) {
            cloudPushedExpensesRef.current.set(
              toSafeFirestoreId(ex.id, 'exp'),
              fastFingerprint(ex)
            );
          }

          suppressNextCloudPushRef.current = true;
          setState((prev) => {
            let next = { ...prev };
            for (const sid of ALL_SECTION_IDS) {
              const payload = loaded.sections[sid];
              if (payload) {
                next = applyCloudSectionToState(next, sid, payload);
              }
            }
            if (loaded.orders.length > 0 || Object.keys(loaded.sections).length > 0) {
              next.orders = loaded.orders;
              next.shifts = loaded.shifts;
              next.expenses = loaded.expenses;
            }
            return next;
          });

          cloudReadyForWritesRef.current = true;
          setCloudSyncStatus('synced');
          setCloudLastSyncedAt(new Date().toISOString());
        } else {
          cloudOutletMetaExistsRef.current = false;
          if (!standaloneBackOffice) {
            cloudReadyForWritesRef.current = true;
            await flushCloudDiff(uid, true);
          } else {
            // Wait for owner edit or manual sync on fresh /backoffice so blank device never wipes POS
            cloudReadyForWritesRef.current = false;
            setCloudSyncStatus('synced');
            setCloudLastSyncedAt(null);
          }
        }
      } catch (err) {
        if (cancelled) return;
        console.error('Initial cloud load error:', err);
        const detail = err instanceof Error ? err.message : String(err || '');
        setCloudSyncStatus('error');
        setCloudSyncError(
          isQuotaExceededError(err)
            ? 'Kuota harian Google Firebase sudah penuh. Akan direset otomatis besok.'
            : detail.includes('Missing or insufficient permissions') || detail.includes('PERMISSION_DENIED')
            ? 'Akses database ditolak oleh aturan keamanan Firestore.'
            : detail.includes('offline')
            ? 'Tidak dapat terhubung ke server Google Firebase.'
            : 'Gagal memuat data dari Google Cloud.'
        );
        return;
      }

      if (cancelled) return;

      // Live listener: Sections
      const secQuery = query(
        collection(db, 'outlets', uid, 'sections'),
        where('ownerId', '==', uid),
        limit(30)
      );
      unsubscribers.push(
        onSnapshot(
          secQuery,
          (snapshot) => {
            if (cancelled) return;
            const incomingSections: Array<{ sid: OutletSectionId; payload: Record<string, unknown> }> = [];
            snapshot.docChanges().forEach((change) => {
              if (change.type === 'removed') return;
              const data = change.doc.data();
              const sid = change.doc.id as OutletSectionId;
              if (!ALL_SECTION_IDS.includes(sid)) return;
              cloudKnownSectionsRef.current.add(sid);
              if (data?.clientId === clientIdRef.current) return;
              if (data?.payload && typeof data.payload === 'object') {
                incomingSections.push({ sid, payload: data.payload as Record<string, unknown> });
              }
            });
            if (incomingSections.length > 0) {
              suppressNextCloudPushRef.current = true;
              setState((prev) => {
                let next = { ...prev };
                for (const item of incomingSections) {
                  cloudPushedSectionsRef.current[item.sid] = fastFingerprint(item.payload);
                  next = applyCloudSectionToState(next, item.sid, item.payload);
                }
                return next;
              });
              setCloudLastSyncedAt(new Date().toISOString());
              setCloudSyncStatus('synced');
            }
          },
          (error) => {
            if (cancelled) return;
            console.error('Sections listener error:', error);
            setCloudSyncStatus('error');
            setCloudSyncError(
              isQuotaExceededError(error)
                ? 'Kuota harian Google Firebase sudah penuh.'
                : 'Koneksi sinkronisasi cloud terputus.'
            );
          }
        )
      );

      // Live listener: Orders (bounded 200)
      const ordQuery = query(
        collection(db, 'outlets', uid, 'orders'),
        where('ownerId', '==', uid),
        limit(200)
      );
      unsubscribers.push(
        onSnapshot(
          ordQuery,
          (snapshot) => {
            if (cancelled) return;
            let hasRemoteChange = false;
            const nextOrders: Order[] = [];
            snapshot.forEach((docSnap) => {
              const row = docSnap.data();
              if (row?.data && typeof row.data === 'object') {
                nextOrders.push(row.data as Order);
              }
            });
            nextOrders.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
            snapshot.docChanges().forEach((change) => {
              if (change.doc.data()?.clientId !== clientIdRef.current) {
                hasRemoteChange = true;
              }
            });
            if (hasRemoteChange) {
              cloudPushedOrdersRef.current.clear();
              for (const ord of nextOrders) {
                cloudPushedOrdersRef.current.set(
                  toSafeFirestoreId(ord.id, 'ord'),
                  fastFingerprint(ord)
                );
              }
              suppressNextCloudPushRef.current = true;
              setState((prev) => ({ ...prev, orders: nextOrders }));
              setCloudLastSyncedAt(new Date().toISOString());
              setCloudSyncStatus('synced');
            }
          },
          (error) => {
            if (cancelled) return;
            console.error('Orders listener error:', error);
          }
        )
      );

      // Live listener: Shifts (bounded 80)
      const shQuery = query(
        collection(db, 'outlets', uid, 'shifts'),
        where('ownerId', '==', uid),
        limit(80)
      );
      unsubscribers.push(
        onSnapshot(
          shQuery,
          (snapshot) => {
            if (cancelled) return;
            let hasRemoteChange = false;
            const nextShifts: Shift[] = [];
            snapshot.forEach((docSnap) => {
              const row = docSnap.data();
              if (row?.data && typeof row.data === 'object') {
                nextShifts.push(row.data as Shift);
              }
            });
            nextShifts.sort((a, b) => String(b.openedAt || '').localeCompare(String(a.openedAt || '')));
            snapshot.docChanges().forEach((change) => {
              if (change.doc.data()?.clientId !== clientIdRef.current) {
                hasRemoteChange = true;
              }
            });
            if (hasRemoteChange) {
              cloudPushedShiftsRef.current.clear();
              for (const sh of nextShifts) {
                cloudPushedShiftsRef.current.set(
                  toSafeFirestoreId(sh.id, 'shf'),
                  fastFingerprint(sh)
                );
              }
              suppressNextCloudPushRef.current = true;
              setState((prev) => ({ ...prev, shifts: nextShifts }));
              setCloudLastSyncedAt(new Date().toISOString());
              setCloudSyncStatus('synced');
            }
          },
          (error) => {
            if (cancelled) return;
            console.error('Shifts listener error:', error);
          }
        )
      );

      // Live listener: Expenses (bounded 120)
      const expQuery = query(
        collection(db, 'outlets', uid, 'expenses'),
        where('ownerId', '==', uid),
        limit(120)
      );
      unsubscribers.push(
        onSnapshot(
          expQuery,
          (snapshot) => {
            if (cancelled) return;
            let hasRemoteChange = false;
            const nextExpenses: Expense[] = [];
            snapshot.forEach((docSnap) => {
              const row = docSnap.data();
              if (row?.data && typeof row.data === 'object') {
                nextExpenses.push(row.data as Expense);
              }
            });
            nextExpenses.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
            snapshot.docChanges().forEach((change) => {
              if (change.doc.data()?.clientId !== clientIdRef.current) {
                hasRemoteChange = true;
              }
            });
            if (hasRemoteChange) {
              cloudPushedExpensesRef.current.clear();
              for (const ex of nextExpenses) {
                cloudPushedExpensesRef.current.set(
                  toSafeFirestoreId(ex.id, 'exp'),
                  fastFingerprint(ex)
                );
              }
              suppressNextCloudPushRef.current = true;
              setState((prev) => ({ ...prev, expenses: nextExpenses }));
              setCloudLastSyncedAt(new Date().toISOString());
              setCloudSyncStatus('synced');
            }
          },
          (error) => {
            if (cancelled) return;
            console.error('Expenses listener error:', error);
          }
        )
      );
    };

    void startSync();

    return () => {
      cancelled = true;
      unsubscribers.forEach((u) => {
        try {
          u();
        } catch {
          // ignore
        }
      });
    };
  }, [firebaseAuthReady, firebaseUser?.uid, standaloneBackOffice, applyCloudSectionToState, flushCloudDiff]);

  // Debounced auto-push to Firestore whenever state changes while signed in
  useEffect(() => {
    if (!firebaseUser?.uid || !cloudReadyForWritesRef.current) return;
    if (suppressNextCloudPushRef.current) {
      suppressNextCloudPushRef.current = false;
      return;
    }
    if (cloudDebounceTimerRef.current) {
      clearTimeout(cloudDebounceTimerRef.current);
    }
    cloudDebounceTimerRef.current = setTimeout(() => {
      if (firebaseUser?.uid && cloudReadyForWritesRef.current) {
        void flushCloudDiff(firebaseUser.uid);
      }
    }, 1800);
    return () => {
      if (cloudDebounceTimerRef.current) {
        clearTimeout(cloudDebounceTimerRef.current);
      }
    };
  }, [state, firebaseUser?.uid, flushCloudDiff]);

  const signInCloudGoogle = useCallback(async () => {
    try {
      await signInWithGoogle();
      notify('Berhasil terhubung ke Akun Google. Data sedang disinkronkan.', 'success');
      return { ok: true };
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      const rawMsg = err instanceof Error ? err.message : '';
      const combined = `${code} ${rawMsg}`;
      if (combined.includes('popup-closed-by-user') || combined.includes('cancelled-popup-request')) {
        return { ok: false, error: 'Login Google dibatalkan.' };
      }
      if (combined.includes('unauthorized-domain')) {
        const host =
          typeof window !== 'undefined' ? window.location.hostname : 'domain hosting Anda';
        const friendly = `Domain "${host}" belum didaftarkan di Firebase Authentication → Settings → Authorized domains.`;
        notify(friendly, 'error');
        return { ok: false, error: friendly };
      }
      if (combined.includes('popup-blocked')) {
        const friendly = 'Popup login Google diblokir oleh browser. Izinkan popup untuk situs ini lalu coba lagi.';
        notify(friendly, 'error');
        return { ok: false, error: friendly };
      }
      if (combined.includes('network-request-failed')) {
        const friendly = 'Koneksi internet bermasalah saat menghubungi Google. Periksa jaringan lalu coba lagi.';
        notify(friendly, 'error');
        return { ok: false, error: friendly };
      }
      const friendly = `Login Google gagal${code ? ` (${code})` : ''}. Pastikan domain sudah terdaftar di Firebase.`;
      notify(friendly, 'error');
      return { ok: false, error: friendly };
    }
  }, [notify]);

  const signOutCloudGoogle = useCallback(async () => {
    try {
      await signOutGoogle();
      notify('Akun Google dilepas dari perangkat ini.', 'info');
    } catch {
      notify('Gagal keluar dari Akun Google.', 'error');
    }
  }, [notify]);

  flushCloudDiffRef.current = flushCloudDiff;

  const syncNowToCloud = useCallback(async () => {
    if (!firebaseUser?.uid) {
      notify('Masuk dengan Akun Google terlebih dahulu.', 'info');
      return;
    }
    cloudReadyForWritesRef.current = true;
    await flushCloudDiff(firebaseUser.uid, true);
    notify('Data berhasil disinkronkan ke Google Cloud.', 'success');
  }, [firebaseUser?.uid, flushCloudDiff, notify]);

  const enterBackOfficeCloudSession = useCallback(
    (displayName?: string | null, email?: string | null) => {
      setState((prev) => {
        const existingOwner = prev.users.find((u) => u.active && u.role === 'owner');
        if (existingOwner) {
          return {
            ...prev,
            accountSessionActive: true,
            currentUserId: existingOwner.id,
          };
        }
        const syntheticOwner: User = {
          id: 'owner_cloud_google',
          name: displayName?.trim() || 'Owner',
          username: (email?.split('@')[0] || 'owner').toLowerCase(),
          password: '',
          pin: '0000',
          role: 'owner',
          active: true,
          permissions: {
            canAccessBackOffice: true,
            canVoidWithoutOtp: true,
            canEditSavedOrderWithoutOtp: true,
            canManageProducts: true,
            canViewReports: true,
            canManageExpenses: true,
            canGiveDiscount: true,
            hideOrderTotal: false,
            canViewBackOfficeLink: true,
            attendanceOnly: false,
            canViewStockIn: true,
            canViewStockOut: true,
          },
        };
        return {
          ...prev,
          users: [syntheticOwner, ...prev.users],
          accountSessionActive: true,
          currentUserId: syntheticOwner.id,
        };
      });
      _setActiveNav('backoffice');
    },
    []
  );

  // === Order Online Storefront Publishing & Real-Time Order Ingestion ===
  const buildPublicStorefrontSnapshot = useCallback((): PublicStorefrontPayload => {
    const s = stateRef.current.settings;
    const features = getBusinessFeatures(s);
    const slug = getEffectiveOutletSlug(s);
    const ownerKey = getOrCreateOnlineOwnerKey(s.onlineOrderOwnerKey);
    return {
      slug,
      ownerKey,
      enabled: s.onlineOrderEnabled !== false,
      updatedAt: new Date().toISOString(),
      outletName: s.outletName,
      outletLogo: s.outletLogo,
      outletAddress: s.outletAddress,
      outletPhone: s.outletPhone,
      businessType: features.businessType,
      tablesEnabled: features.tablesEnabled,
      taxPercent: Math.max(0, s.taxPercent || 0),
      servicePercent: Math.max(0, s.servicePercent || 0),
      currencyCode: s.currencyCode || 'IDR',
      qrisMerchantName: s.qrisMerchantName || s.outletName,
      qrisImage: s.qrisImage || '',
      bankInfo: s.bankInfo || '',
      googleReviewUrl: s.googleReviewUrl || '',
      openHours: s.onlineOrderOpenHours || '08:00 - 22:00',
      bannerText:
        s.onlineOrderBannerText ||
        (features.isPercetakan
          ? 'PILIH LAYANAN CETAK'
          : features.isFnb
          ? 'PILIH MENU FAVORITMU'
          : 'PILIH PRODUK & LAYANAN'),
      requirePhone: Boolean(s.onlineOrderRequirePhone),
      allowQris: s.onlineOrderAllowQris !== false,
      allowPayAtCashier: s.onlineOrderAllowPayAtCashier !== false,
      customDomain: s.onlineOrderCustomDomain?.trim()
        ? normalizeBaseDomain(s.onlineOrderCustomDomain)
        : getDefaultOnlineOrderDomain(),
      products: stateRef.current.products.filter((p) => p.available && p.showInPOS !== false),
      tables: features.tablesEnabled
        ? stateRef.current.tables.map((t) => ({
            id: t.id,
            name: t.name,
            area: t.area,
            capacity: t.capacity,
          }))
        : [],
      priceCategories: stateRef.current.settings.priceCategories || [],
      coupons: (stateRef.current.coupons || []).filter((c) => c.active),
      loyaltyEnabled: s.enableLoyaltyPoints !== false,
      pointEarnPerAmount: Math.max(0, Number(s.pointEarnPerAmount) || 10000),
      pointEarnValue: Math.max(0, Number(s.pointEarnValue ?? 1)),
      pointRedeemValueRupiah: Math.max(0, Number(s.pointRedeemValueRupiah) || 500),
      pointRewards: (s.pointProductRewards || [])
        .filter((r) => r.active)
        .map<PublicPointReward>((r) => {
          const prod = stateRef.current.products.find((p) => p.id === r.productId);
          return {
            id: r.id,
            rewardType: r.rewardType || 'product',
            productId: r.productId,
            ...(prod?.name ? { productName: prod.name } : {}),
            ...(r.label ? { label: r.label } : {}),
            ...(r.discountValue !== undefined ? { discountValue: r.discountValue } : {}),
            pointsRequired: Math.max(0, Number(r.pointsRequired) || 0),
            qty: Math.max(1, Number(r.qty) || 1),
            active: true,
          };
        }),
    };
  }, []);

  const ingestIncomingOnlineOrders = useCallback(
    (incomingList: IncomingOnlineOrderPayload[]) => {
      if (!incomingList.length) return;
      const curState = stateRef.current;
      const slug = getEffectiveOutletSlug(curState.settings);
      const ownerKey = getOrCreateOnlineOwnerKey(curState.settings.onlineOrderOwnerKey);
      const existingOnlineIds = new Set(
        curState.orders.flatMap((o) => [o.id, o.onlineOrderId].filter(Boolean) as string[])
      );
      const fresh = incomingList.filter(
        (inc) =>
          inc &&
          inc.id &&
          !existingOnlineIds.has(inc.id) &&
          !seenOnlineOrderIdsRef.current.has(inc.id)
      );
      if (!fresh.length) {
        const dupIds = incomingList.map((o) => o.id).filter(Boolean);
        if (dupIds.length > 0) {
          void ackOnlineOrdersApi(slug, ownerKey, dupIds);
          if (firebaseUser?.uid) {
            void ackOnlineOrdersInFirestore(slug, dupIds);
          }
        }
        return;
      }

      const nowIso = new Date().toISOString();
      const today = nowIso.slice(0, 10);
      let seqNext = curState.settings.orderNumberNext || 1;
      let qLastDate = curState.settings.queueLastDate;
      let qCounter = curState.settings.queueCounter || 0;
      const ingestFeatures = getBusinessFeatures(curState.settings);
      const activeShiftId = curState.shifts.find((sh) => sh.status === 'open')?.id;

      const createdOrders: Order[] = [];
      const trackingUpdates: Array<{
        inc: IncomingOnlineOrderPayload;
        ord: Order;
      }> = [];

      for (const inc of fresh) {
        if (seenOnlineOrderIdsRef.current.has(inc.id)) continue;
        seenOnlineOrderIdsRef.current.add(inc.id);

        const nextOrderNumber = formatCustomOrderNumber({
          prefix: curState.settings.orderNumberPrefix,
          includeDate: curState.settings.orderNumberIncludeDate,
          seqNumber: seqNext,
        });
        seqNext += 1;

        let nextQueue: number | undefined;
        if (curState.settings.autoQueueNumber) {
          qCounter = qLastDate === today ? qCounter + 1 : 1;
          qLastDate = today;
          nextQueue = qCounter;
        }

        const matchedTable =
          ingestFeatures.tablesEnabled && (inc.tableId || inc.tableName)
            ? curState.tables.find(
                (t) =>
                  (inc.tableId && t.id === inc.tableId) ||
                  (inc.tableName && t.name.toLowerCase() === inc.tableName.toLowerCase())
              )
            : undefined;

        const ord: Order = {
          id: uid('ord'),
          orderNumber: nextOrderNumber,
          queueNumber: nextQueue,
          createdAt: inc.createdAt || nowIso,
          updatedAt: nowIso,
          status: 'open',
          orderType:
            inc.orderType ||
            (ingestFeatures.tablesEnabled && matchedTable
              ? 'Dine In'
              : ingestFeatures.profile.defaultOrderType),
          tableId: ingestFeatures.tablesEnabled ? matchedTable?.id : undefined,
          tableName: ingestFeatures.tablesEnabled
            ? matchedTable?.name || inc.tableName
            : undefined,
          customerName: inc.customerName || 'Pelanggan Online',
          customerPhone: inc.customerPhone,
          guestCount: 1,
          cashierId: 'online_order',
          cashierName: 'Order Online',
          shiftId: activeShiftId,
          items: (inc.items || []).map((it) => ({ ...it, isSavedLine: true })),
          subtotal: inc.subtotal || 0,
          discountAmount: inc.couponDiscountAmount || 0,
          couponId: inc.couponId || undefined,
          couponCode: inc.couponCode || undefined,
          couponDiscountAmount: inc.couponDiscountAmount || undefined,
          taxAmount: inc.taxAmount || 0,
          serviceAmount: inc.serviceAmount || 0,
          total: inc.total || 0,
          payments: [],
          notes: [
            inc.notes,
            `Order Online (${inc.paymentChoice})`,
          ]
            .filter(Boolean)
            .join(' · '),
          isOnlineOrder: true,
          onlineOrderId: inc.id,
          onlineOrderSource:
            ingestFeatures.tablesEnabled && (inc.source === 'qr_table' || matchedTable)
              ? 'qr_table'
              : 'web',
          onlinePaymentChoice: inc.paymentChoice,
        };

        createdOrders.push(ord);
        trackingUpdates.push({ inc, ord });
      }

      if (!createdOrders.length) return;

      setState((prev) => {
        const curExisting = new Set(
          prev.orders.flatMap((o) => [o.id, o.onlineOrderId].filter(Boolean) as string[])
        );
        const toAdd = createdOrders.filter(
          (o) => !curExisting.has(o.id) && !(o.onlineOrderId && curExisting.has(o.onlineOrderId))
        );
        if (!toAdd.length) return prev;

        let nextTables = [...prev.tables];
        for (const ord of toAdd) {
          if (ord.tableId) {
            nextTables = nextTables.map((t) =>
              t.id === ord.tableId && t.status === 'available'
                ? { ...t, status: 'occupied' as const, activeOrderId: ord.id }
                : t
            );
          }
        }

        return {
          ...prev,
          orders: [...toAdd, ...prev.orders],
          tables: nextTables,
          settings: {
            ...prev.settings,
            orderNumberNext: Math.max(prev.settings.orderNumberNext || 1, seqNext),
            ...(prev.settings.autoQueueNumber
              ? { queueLastDate: qLastDate, queueCounter: qCounter }
              : {}),
          },
        };
      });

      // Jalankan notifikasi, bunyi lonceng, log, dan konfirmasi cloud di luar setState
      for (const { inc, ord } of trackingUpdates) {
        const updatedTracking: IncomingOnlineOrderPayload = {
          ...inc,
          status: 'diterima',
          posOrderNumber: ord.orderNumber,
          posQueueNumber: ord.queueNumber,
          posStatus: 'open',
        };
        saveLocalOrderTracking(updatedTracking);
        const statusPatch = {
          status: 'diterima' as const,
          posOrderNumber: ord.orderNumber,
          posQueueNumber: ord.queueNumber,
          posStatus: 'open' as const,
        };
        void updateOnlineOrderStatusApi(slug, ownerKey, inc.id, statusPatch);
        if (firebaseUser?.uid) {
          void updateOnlineOrderStatusInFirestore(slug, inc.id, {
            ...statusPatch,
            ackedByPos: true,
          });
        }
        notify(
          `Order Online masuk: ${ord.orderNumber} (${ord.tableName || ord.customerName})`,
          'info'
        );
        appendLog(
          'Order Online Masuk',
          `${ord.orderNumber} dari ${ord.customerName}${ord.tableName ? ` (${ord.tableName})` : ''} · ${ord.onlinePaymentChoice || 'Bayar di Kasir'}`,
          'order'
        );
      }

      const latest = createdOrders[createdOrders.length - 1];
      setOnlineOrderAlert(latest);
      playOnlineOrderChime();
      try {
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          new Notification('Order Online Masuk!', {
            body: `${latest.orderNumber} · ${latest.customerName} · ${latest.items.length} item`,
            tag: latest.onlineOrderId || latest.id,
          });
        }
      } catch {
        // Abaikan jika Notification API tidak tersedia
      }
      const ackIds = Array.from(
        new Set(createdOrders.map((o) => o.onlineOrderId).filter(Boolean) as string[])
      );
      if (ackIds.length > 0) {
        void ackOnlineOrdersApi(slug, ownerKey, ackIds);
        if (firebaseUser?.uid) {
          void ackOnlineOrdersInFirestore(slug, ackIds);
        }
      }
    },
    [appendLog, notify, firebaseUser?.uid]
  );

  // Debounced publish public storefront snapshot (local cache + Express + Firestore)
  const lastPublishedStorefrontFpRef = useRef<string>('');
  const lastStorefrontErrorToastRef = useRef<string>('');
  useEffect(() => {
    if (clientServerConfig.mode === 'client' && !standaloneBackOffice) return;
    const timer = window.setTimeout(() => {
      const snapshot = buildPublicStorefrontSnapshot();
      void publishStorefrontApi(snapshot);

      if (firebaseUser?.uid) {
        const { updatedAt: _u, ownerKey: _k, ...comparable } = snapshot;
        const fp = fastFingerprint({ uid: firebaseUser.uid, ...comparable });
        if (lastPublishedStorefrontFpRef.current !== fp) {
          lastPublishedStorefrontFpRef.current = fp;
          void publishStorefrontToFirestore(firebaseUser.uid, snapshot).then((res) => {
            if (res.ok) {
              lastStorefrontErrorToastRef.current = '';
              return;
            }
            lastPublishedStorefrontFpRef.current = '';
            const msg = res.message || `Gagal mempublikasikan /order-online/${snapshot.slug}.`;
            if (res.conflict || lastStorefrontErrorToastRef.current !== msg) {
              lastStorefrontErrorToastRef.current = msg;
              notify(msg, 'error');
            }
          });
        }
      }
    }, 650);
    return () => window.clearTimeout(timer);
  }, [
    clientServerConfig.mode,
    standaloneBackOffice,
    firebaseUser?.uid,
    buildPublicStorefrontSnapshot,
    notify,
    state.products,
    state.tables,
    state.settings,
    state.coupons,
  ]);

  // Debounced sync hashed customer loyalty snapshots to /storefronts/{slug}/members/{memberKey} for /customer portal
  useEffect(() => {
    if (clientServerConfig.mode === 'client' && !standaloneBackOffice) return;
    const timer = window.setTimeout(() => {
      const slug = getEffectiveOutletSlug(stateRef.current.settings);
      void syncCustomerMembersToPortal(
        slug,
        firebaseUser?.uid,
        stateRef.current.customers,
        stateRef.current.pointTransactions
      );
    }, 1400);
    return () => window.clearTimeout(timer);
  }, [
    clientServerConfig.mode,
    standaloneBackOffice,
    firebaseUser?.uid,
    state.settings.outletSlug,
    state.settings.outletName,
    state.customers,
    state.pointTransactions,
  ]);

  // Listen & poll for incoming online orders (Firestore real-time + WebSocket + HTTP poll + BroadcastChannel)
  useEffect(() => {
    if (clientServerConfig.mode === 'client') return;
    const slug = getEffectiveOutletSlug(state.settings);
    const ownerKey = getOrCreateOnlineOwnerKey(state.settings.onlineOrderOwnerKey);

    const flushLocal = () => {
      const localPending = consumeLocalPendingOnlineOrders(slug);
      if (localPending.length) ingestIncomingOnlineOrders(localPending);
    };
    flushLocal();

    let ch: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      ch = new BroadcastChannel(ONLINE_ORDER_CHANNEL_NAME);
      ch.onmessage = (ev) => {
        if (ev.data?.type === 'online:new_order' && ev.data?.slug === slug && ev.data?.order) {
          ingestIncomingOnlineOrders([ev.data.order as IncomingOnlineOrderPayload]);
        }
      };
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key === `ezpos_online_pending_orders_v1:${slug}`) {
        flushLocal();
      }
    };
    window.addEventListener('storage', onStorage);

    let ws: WebSocket | null = null;
    let disposed = false;
    try {
      const wsUrl = toWebSocketUrl(clientServerConfig.serverUrl || window.location.origin, 'ONLINE');
      ws = new WebSocket(wsUrl);
      ws.onopen = () => {
        if (!disposed && ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'online:subscribe', slug, ownerKey }));
        }
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as {
            type?: string;
            slug?: string;
            order?: IncomingOnlineOrderPayload;
            orders?: IncomingOnlineOrderPayload[];
          };
          if (msg.type === 'online:new_order' && msg.order && msg.slug === slug) {
            ingestIncomingOnlineOrders([msg.order]);
          } else if (msg.type === 'online:pending' && Array.isArray(msg.orders) && msg.slug === slug) {
            ingestIncomingOnlineOrders(msg.orders);
          }
        } catch {
          // ignore
        }
      };
    } catch {
      // ignore ws failure, poll covers it
    }

    let unsubFirestoreOrders: (() => void) | null = null;
    if (firebaseUser?.uid) {
      try {
        const ordersQuery = query(
          collection(db, 'storefronts', slug, 'orders'),
          where('ownerId', '==', firebaseUser.uid),
          where('ackedByPos', '==', false),
          limit(50)
        );
        unsubFirestoreOrders = onSnapshot(
          ordersQuery,
          (snap) => {
            if (disposed || snap.empty) return;
            const list: IncomingOnlineOrderPayload[] = [];
            snap.forEach((d) => {
              const raw = d.data();
              const payload = raw?.data as IncomingOnlineOrderPayload | undefined;
              if (payload && typeof payload === 'object' && payload.id) {
                list.push({
                  ...payload,
                  status: (raw?.status as IncomingOnlineOrderPayload['status']) || payload.status,
                });
              }
            });
            if (list.length > 0) {
              ingestIncomingOnlineOrders(list);
            }
          },
          (err) => {
            console.warn('Firestore storefront orders listener warning:', err);
          }
        );
      } catch (err) {
        console.warn('Unable to attach storefront orders listener:', err);
      }
    }

    const poll = async () => {
      flushLocal();
      const serverPending = await fetchPendingOnlineOrdersApi(slug, ownerKey);
      if (!disposed && serverPending.length > 0) {
        ingestIncomingOnlineOrders(serverPending);
      }
    };
    void poll();
    const timer = window.setInterval(() => {
      void poll();
    }, 6000);

    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener('storage', onStorage);
      if (unsubFirestoreOrders) unsubFirestoreOrders();
      if (ch) ch.close();
      if (ws) {
        try {
          ws.close();
        } catch {
          // ignore
        }
      }
    };
  }, [
    clientServerConfig.mode,
    clientServerConfig.serverUrl,
    firebaseUser?.uid,
    state.settings.outletSlug,
    state.settings.outletName,
    state.settings.onlineOrderOwnerKey,
    ingestIncomingOnlineOrders,
  ]);

  // Sync POS status changes for online orders back to storefront server & Firestore
  const lastOnlineStatusSigRef = useRef<Map<string, string>>(new Map());
  useEffect(() => {
    if (clientServerConfig.mode === 'client') return;
    const slug = getEffectiveOutletSlug(state.settings);
    const ownerKey = getOrCreateOnlineOwnerKey(state.settings.onlineOrderOwnerKey);

    for (const o of state.orders) {
      if (!o.isOnlineOrder || !o.onlineOrderId) continue;
      const sig = `${o.status}|${o.spkStatus || ''}|${o.orderNumber}|${o.queueNumber || ''}`;
      if (lastOnlineStatusSigRef.current.get(o.onlineOrderId) === sig) continue;
      lastOnlineStatusSigRef.current.set(o.onlineOrderId, sig);

      const trackedStatus: IncomingOnlineOrderPayload['status'] =
        o.status === 'paid'
          ? 'selesai'
          : o.status === 'voided'
          ? 'dibatalkan'
          : 'diterima';

      const patch = {
        status: trackedStatus,
        posOrderNumber: o.orderNumber,
        posQueueNumber: o.queueNumber,
        posStatus: o.status,
        spkStatus: o.spkStatus,
      };
      void updateOnlineOrderStatusApi(slug, ownerKey, o.onlineOrderId, patch);
      if (firebaseUser?.uid) {
        void updateOnlineOrderStatusInFirestore(slug, o.onlineOrderId, patch);
      }
    }
  }, [clientServerConfig.mode, firebaseUser?.uid, state.orders, state.settings]);

  return (
    <POSContext.Provider
      value={{
        state,
        currentUser,
        activeShift,
        activeNav,
        setActiveNav,
        pendingNavTarget,
        confirmPendingNav,
        cancelPendingNav,
        sidebarCollapsed,
        setSidebarCollapsed,
        draft,
        draftTotals,
        pendingSyncCount,
        toasts,
        notify,
        printerAlert,
        triggerPrinterAlert,
        dismissPrinterAlert,
        onlineOrderAlert,
        dismissOnlineOrderAlert,
        registerOwnerAccount,
        loginWithCredentials,
        resetUserPassword,
        unlockWithPin,
        changeUserPin,
        lockToProfileScreen,
        logoutAccount,
        addToCart,
        addCustomProductToCart,
        togglePointRewardInCart,
        togglePointDiscountReward,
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
        setDraftMeta,
        selectDraftCustomer,
        clearDraft,
        saveDraftAsOpenOrder,
        loadOrderToDraft,
        buildPreviewOrder,
        completePayment,
        recordDpOrUnpaidOrder,
        addOrderInstallmentPayment,
        updateOrderSpk,
        mergeOpenOrders,
        mergeOnlineOrderIntoTableBill,
        splitBillPay,
        voidOrder,
        canVoidOrders,
        canEditSavedBills,
        pendingApprovalCount,
        pendingApprovalPrompt,
        authorizePinAction,
        submitApprovalPrompt,
        cancelApprovalPrompt,
        approveApprovalRequest,
        rejectApprovalRequest,
        clearResolvedApprovalRequests,
        upsertCustomer,
        deleteCustomer,
        topUpCustomerDeposit,
        adjustCustomerPoints,
        upsertPromo,
        deletePromo,
        togglePromoActive,
        upsertCoupon,
        deleteCoupon,
        toggleCouponActive,
        applyCouponToDraft,
        removeCouponFromDraft,
        upsertEmployee,
        deleteEmployee,
        toggleEmployeeActive,
        updateProductCommission,
        bulkUpdateProductCommission,
        openedShiftPopup,
        dismissOpenedShiftPopup,
        openShift,
        closeShift,
        clockInCashier,
        clockOutCashier,
        getUserTodayAttendance,
        addExpense,
        deleteExpense,
        moveTableOrder,
        assignOrderToTable,
        upsertTable,
        deleteTable,
        addTableArea,
        deleteTableArea,
        startTableTimer,
        extendTableTimer,
        stopTableTimer,
        recordClosingBook,
        deleteClosingBook,
        requestedSettingsTab,
        setRequestedSettingsTab,
        requestedBackOfficeTab,
        setRequestedBackOfficeTab,
        upsertProduct,
        loadPercetakanSampleProducts,
        separateNonPercetakanProducts,
        deleteProduct,
        deleteProducts,
        setProductsAvailable,
        toggleProductFavorite,
        toggleProductAvailable,
        upsertIngredient,
        addStockPurchase,
        performStockOpname,
        addStockMovement,
        adjustCOABalance,
        recordZakatPayment,
        upsertUser,
        deleteUser,
        updateSettings,
        buildPublicStorefrontSnapshot,
        syncAllPendingToGAS,
        resetDemoData,
        importFullBackup,
        exportFullBackup,
        upsertPrinterArea,
        deletePrinterArea,
        assignProductsToPrinterArea,
        assignProductsToPrinterAreas,
        assignProductsToKdsStations,
        assignProductsPrintLabel,
        dispatchOrderToTenants: dispatchTenantOrder,
        reprintTenantJob,
        clearTenantPrintJobs,
        clientServerConfig,
        clientServerStatus,
        updateClientServerConfig,
        connectAsClient,
        pushStateToServer,
        pullStateFromServer,
        firebaseUser,
        firebaseAuthReady,
        cloudSyncStatus,
        cloudSyncError,
        cloudLastSyncedAt,
        signInCloudGoogle,
        signOutCloudGoogle,
        syncNowToCloud,
        enterBackOfficeCloudSession,
      }}
    >
      {children}
    </POSContext.Provider>
  );
};

export function usePOS() {
  const ctx = useContext(POSContext);
  if (!ctx) throw new Error('usePOS must be used within POSProvider');
  return ctx;
}
