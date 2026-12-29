import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  BusinessType,
  Expense,
  Order,
  POSSettings,
  Shift,
} from '../types/pos';

export const CLOUD_SCHEMA_VERSION = 1;

export type OutletSectionId =
  | 'settings'
  | 'products'
  | 'products_by_business'
  | 'ingredients'
  | 'tables'
  | 'users'
  | 'customers'
  | 'finance'
  | 'promos'
  | 'employees'
  | 'printer_areas'
  | 'stock_movements'
  | 'attendance'
  | 'approvals'
  | 'deposit_tx'
  | 'point_tx'
  | 'logs';

export const ALL_SECTION_IDS: OutletSectionId[] = [
  'settings',
  'products',
  'products_by_business',
  'ingredients',
  'tables',
  'users',
  'customers',
  'finance',
  'promos',
  'employees',
  'printer_areas',
  'stock_movements',
  'attendance',
  'approvals',
  'deposit_tx',
  'point_tx',
  'logs',
];

const VALID_BUSINESS_TYPES: BusinessType[] = [
  'fnb',
  'retail',
  'toko_umum',
  'jasa',
  'percetakan',
];

const MAX_INLINE_DATA_URL_LENGTH = 160_000;

export function toSafeFirestoreId(raw: string, fallbackPrefix = 'id'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 120);
  return cleaned || `${fallbackPrefix}_${Date.now().toString(36)}`;
}

export function sanitizeForFirestore<T>(value: T, dropOversizedDataUrls = true): T {
  if (value === undefined) return null as unknown as T;
  if (value === null) return value;
  if (typeof value === 'number') {
    return (Number.isFinite(value) ? value : 0) as unknown as T;
  }
  if (typeof value === 'string') {
    if (
      dropOversizedDataUrls &&
      value.startsWith('data:image/') &&
      value.length > MAX_INLINE_DATA_URL_LENGTH
    ) {
      return '' as unknown as T;
    }
    return value;
  }
  if (typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => sanitizeForFirestore(item, dropOversizedDataUrls)) as unknown as T;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue;
      if (typeof v === 'function') continue;
      out[k] = sanitizeForFirestore(v, dropOversizedDataUrls);
    }
    return out as T;
  }
  return value;
}

export function normalizeBusinessType(bt?: string): BusinessType {
  if (bt && VALID_BUSINESS_TYPES.includes(bt as BusinessType)) {
    return bt as BusinessType;
  }
  return 'fnb';
}

export function normalizeOrderStatus(st?: string): 'open' | 'paid' | 'voided' {
  if (st === 'paid' || st === 'voided' || st === 'open') return st;
  return 'open';
}

export function normalizeShiftStatus(st?: string): 'open' | 'closed' {
  return st === 'closed' ? 'closed' : 'open';
}

export function estimateJsonBytes(val: unknown): number {
  try {
    return new Blob([JSON.stringify(val)]).size;
  } catch {
    return 0;
  }
}

export interface SyncableOutletState {
  users: unknown[];
  products: unknown[];
  productsByBusiness?: Partial<Record<BusinessType, unknown[]>>;
  ingredients: unknown[];
  tableAreas: string[];
  tables: unknown[];
  orders: Order[];
  shifts: Shift[];
  expenses: Expense[];
  logs: unknown[];
  coa: unknown[];
  zakatRecords: unknown[];
  closingBooks: unknown[];
  stockPurchases: unknown[];
  stockOpnames: unknown[];
  stockMovements?: unknown[];
  printerAreas: unknown[];
  tenantPrintJobs: unknown[];
  attendanceRecords: unknown[];
  approvalRequests: unknown[];
  customers: unknown[];
  depositTransactions: unknown[];
  pointTransactions: unknown[];
  promos: unknown[];
  coupons?: unknown[];
  employees: unknown[];
  settings: POSSettings;
}

export function buildSectionPayloads(
  state: SyncableOutletState
): Record<OutletSectionId, Record<string, unknown>> {
  const sanitizedSettings = sanitizeForFirestore(state.settings);
  // Keep hardware-local printer device IDs out of cloud overwrites by keeping them on settings
  // (merge on receive preserves local printerDeviceId).
  return {
    settings: { value: sanitizedSettings },
    products: { items: sanitizeForFirestore(state.products.slice(0, 800)) },
    products_by_business: {
      value: sanitizeForFirestore(state.productsByBusiness || {}),
    },
    ingredients: { items: sanitizeForFirestore(state.ingredients.slice(0, 800)) },
    tables: {
      tableAreas: sanitizeForFirestore(state.tableAreas.slice(0, 80)),
      tables: sanitizeForFirestore(state.tables.slice(0, 300)),
    },
    users: { items: sanitizeForFirestore(state.users.slice(0, 120)) },
    customers: { items: sanitizeForFirestore(state.customers.slice(0, 1000)) },
    finance: {
      coa: sanitizeForFirestore(state.coa.slice(0, 200)),
      zakatRecords: sanitizeForFirestore(state.zakatRecords.slice(0, 200)),
      closingBooks: sanitizeForFirestore(state.closingBooks.slice(0, 200)),
    },
    promos: {
      items: sanitizeForFirestore(state.promos.slice(0, 200)),
      coupons: sanitizeForFirestore((state.coupons || []).slice(0, 200)),
    },
    employees: { items: sanitizeForFirestore(state.employees.slice(0, 300)) },
    printer_areas: {
      printerAreas: sanitizeForFirestore(state.printerAreas.slice(0, 60)),
      tenantPrintJobs: sanitizeForFirestore(state.tenantPrintJobs.slice(0, 100)),
    },
    stock_movements: {
      stockPurchases: sanitizeForFirestore(state.stockPurchases.slice(0, 250)),
      stockOpnames: sanitizeForFirestore(state.stockOpnames.slice(0, 250)),
      stockMovements: sanitizeForFirestore((state.stockMovements || []).slice(0, 350)),
    },
    attendance: {
      // Drop inline selfie photos in cloud array to avoid 1MB doc overflow
      items: sanitizeForFirestore(
        state.attendanceRecords.slice(0, 250).map((rec) => {
          const obj = rec as Record<string, unknown>;
          return {
            ...obj,
            photoDataUrl:
              typeof obj.photoDataUrl === 'string' && obj.photoDataUrl.length <= 24_000
                ? obj.photoDataUrl
                : '',
          };
        }),
        false
      ),
    },
    approvals: { items: sanitizeForFirestore(state.approvalRequests.slice(0, 200)) },
    deposit_tx: { items: sanitizeForFirestore(state.depositTransactions.slice(0, 300)) },
    point_tx: { items: sanitizeForFirestore(state.pointTransactions.slice(0, 300)) },
    logs: { items: sanitizeForFirestore(state.logs.slice(0, 250)) },
  };
}

export function fastFingerprint(val: unknown): string {
  try {
    return JSON.stringify(val);
  } catch {
    return String(Date.now());
  }
}

export async function ensureOutletMeta(params: {
  ownerId: string;
  outletName: string;
  businessType: BusinessType;
  clientId: string;
  revision: number;
}): Promise<boolean> {
  const safeOwnerId = toSafeFirestoreId(params.ownerId, 'owner');
  const path = `outlets/${safeOwnerId}`;
  const ref = doc(db, 'outlets', safeOwnerId);
  const safeName = (params.outletName || 'EZ POS').trim().slice(0, 120) || 'EZ POS';
  const safeBt = normalizeBusinessType(params.businessType);
  const safeClient = String(params.clientId || 'web').slice(0, 128);
  const safeRev = Math.max(0, Math.floor(params.revision || 0));

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: safeOwnerId,
        outletName: safeName,
        businessType: safeBt,
        schemaVersion: CLOUD_SCHEMA_VERSION,
        updatedByDevice: safeClient,
        revision: safeRev,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return true;
    }
    await updateDoc(ref, {
      outletName: safeName,
      businessType: safeBt,
      schemaVersion: CLOUD_SCHEMA_VERSION,
      updatedByDevice: safeClient,
      revision: safeRev,
      updatedAt: serverTimestamp(),
    });
    return false;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function pushSectionDoc(params: {
  ownerId: string;
  sectionId: OutletSectionId;
  payload: Record<string, unknown>;
  clientId: string;
  revision: number;
  knownExists?: boolean;
}): Promise<void> {
  const safeOwnerId = toSafeFirestoreId(params.ownerId, 'owner');
  const path = `outlets/${safeOwnerId}/sections/${params.sectionId}`;
  const ref = doc(db, 'outlets', safeOwnerId, 'sections', params.sectionId);
  const sanitizedPayload = sanitizeForFirestore(params.payload);

  // Guard against Firestore 1MB document limit
  if (estimateJsonBytes(sanitizedPayload) > 850_000) {
    console.warn(`Skipping oversized Firestore section "${params.sectionId}" (>850KB)`);
    return;
  }

  const safeClient = String(params.clientId || 'web').slice(0, 128);
  const safeRev = Math.max(0, Math.floor(params.revision || 0));

  try {
    let existsNow = params.knownExists;
    if (existsNow === undefined) {
      const snap = await getDoc(ref);
      existsNow = snap.exists();
    }
    if (!existsNow) {
      await setDoc(ref, {
        ownerId: safeOwnerId,
        sectionId: params.sectionId,
        payload: sanitizedPayload,
        clientId: safeClient,
        revision: safeRev,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        payload: sanitizedPayload,
        clientId: safeClient,
        revision: safeRev,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function pushOrderDoc(params: {
  ownerId: string;
  order: Order;
  clientId: string;
  knownExists?: boolean;
}): Promise<void> {
  const safeOwnerId = toSafeFirestoreId(params.ownerId, 'owner');
  const safeOrderId = toSafeFirestoreId(params.order.id, 'ord');
  const path = `outlets/${safeOwnerId}/orders/${safeOrderId}`;
  const ref = doc(db, 'outlets', safeOwnerId, 'orders', safeOrderId);
  const sanitizedData = sanitizeForFirestore(params.order) as unknown as Record<string, unknown>;
  const safeClient = String(params.clientId || 'web').slice(0, 128);
  const safeNumber = String(params.order.orderNumber || '').slice(0, 64);
  const safeStatus = normalizeOrderStatus(params.order.status);
  const safeTotal = Math.max(0, Number.isFinite(Number(params.order.total)) ? Number(params.order.total) : 0);
  const safeIso = String(params.order.createdAt || new Date().toISOString()).slice(0, 64);

  if (estimateJsonBytes(sanitizedData) > 850_000) {
    console.warn(`Skipping oversized order "${safeOrderId}" (>850KB)`);
    return;
  }

  try {
    let existsNow = params.knownExists;
    if (existsNow === undefined) {
      const snap = await getDoc(ref);
      existsNow = snap.exists();
    }
    if (!existsNow) {
      await setDoc(ref, {
        ownerId: safeOwnerId,
        orderId: safeOrderId,
        orderNumber: safeNumber,
        status: safeStatus,
        total: safeTotal,
        orderCreatedAtIso: safeIso,
        data: sanitizedData,
        clientId: safeClient,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        orderNumber: safeNumber,
        status: safeStatus,
        total: safeTotal,
        orderCreatedAtIso: safeIso,
        data: sanitizedData,
        clientId: safeClient,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteOrderDoc(ownerId: string, orderId: string): Promise<void> {
  const safeOwnerId = toSafeFirestoreId(ownerId, 'owner');
  const safeOrderId = toSafeFirestoreId(orderId, 'ord');
  const path = `outlets/${safeOwnerId}/orders/${safeOrderId}`;
  try {
    await deleteDoc(doc(db, 'outlets', safeOwnerId, 'orders', safeOrderId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function pushShiftDoc(params: {
  ownerId: string;
  shift: Shift;
  clientId: string;
  knownExists?: boolean;
}): Promise<void> {
  const safeOwnerId = toSafeFirestoreId(params.ownerId, 'owner');
  const safeShiftId = toSafeFirestoreId(params.shift.id, 'shf');
  const path = `outlets/${safeOwnerId}/shifts/${safeShiftId}`;
  const ref = doc(db, 'outlets', safeOwnerId, 'shifts', safeShiftId);
  const sanitizedData = sanitizeForFirestore(params.shift) as unknown as Record<string, unknown>;
  const safeClient = String(params.clientId || 'web').slice(0, 128);
  const safeStatus = normalizeShiftStatus(params.shift.status);
  const safeIso = String(params.shift.openedAt || new Date().toISOString()).slice(0, 64);

  try {
    let existsNow = params.knownExists;
    if (existsNow === undefined) {
      const snap = await getDoc(ref);
      existsNow = snap.exists();
    }
    if (!existsNow) {
      await setDoc(ref, {
        ownerId: safeOwnerId,
        shiftId: safeShiftId,
        status: safeStatus,
        openedAtIso: safeIso,
        data: sanitizedData,
        clientId: safeClient,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        status: safeStatus,
        openedAtIso: safeIso,
        data: sanitizedData,
        clientId: safeClient,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function pushExpenseDoc(params: {
  ownerId: string;
  expense: Expense;
  clientId: string;
  knownExists?: boolean;
}): Promise<void> {
  const safeOwnerId = toSafeFirestoreId(params.ownerId, 'owner');
  const safeExpenseId = toSafeFirestoreId(params.expense.id, 'exp');
  const path = `outlets/${safeOwnerId}/expenses/${safeExpenseId}`;
  const ref = doc(db, 'outlets', safeOwnerId, 'expenses', safeExpenseId);
  const sanitizedData = sanitizeForFirestore(params.expense) as unknown as Record<string, unknown>;
  const safeClient = String(params.clientId || 'web').slice(0, 128);
  const safeAmount = Math.max(0, Number.isFinite(Number(params.expense.amount)) ? Number(params.expense.amount) : 0);
  const safeIso = String(params.expense.createdAt || new Date().toISOString()).slice(0, 64);

  try {
    let existsNow = params.knownExists;
    if (existsNow === undefined) {
      const snap = await getDoc(ref);
      existsNow = snap.exists();
    }
    if (!existsNow) {
      await setDoc(ref, {
        ownerId: safeOwnerId,
        expenseId: safeExpenseId,
        amount: safeAmount,
        createdAtIso: safeIso,
        data: sanitizedData,
        clientId: safeClient,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        amount: safeAmount,
        createdAtIso: safeIso,
        data: sanitizedData,
        clientId: safeClient,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteExpenseDoc(ownerId: string, expenseId: string): Promise<void> {
  const safeOwnerId = toSafeFirestoreId(ownerId, 'owner');
  const safeExpenseId = toSafeFirestoreId(expenseId, 'exp');
  const path = `outlets/${safeOwnerId}/expenses/${safeExpenseId}`;
  try {
    await deleteDoc(doc(db, 'outlets', safeOwnerId, 'expenses', safeExpenseId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface LoadedCloudOutlet {
  exists: boolean;
  revision: number;
  sections: Partial<Record<OutletSectionId, Record<string, unknown>>>;
  orders: Order[];
  shifts: Shift[];
  expenses: Expense[];
}

export async function loadCloudOutletSnapshot(ownerId: string): Promise<LoadedCloudOutlet> {
  const safeOwnerId = toSafeFirestoreId(ownerId, 'owner');
  const metaPath = `outlets/${safeOwnerId}`;

  let metaExists = false;
  let revision = 0;
  try {
    const metaSnap = await getDoc(doc(db, 'outlets', safeOwnerId));
    metaExists = metaSnap.exists();
    if (metaExists) {
      revision = Number(metaSnap.data()?.revision || 0);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, metaPath);
  }

  if (!metaExists) {
    return {
      exists: false,
      revision: 0,
      sections: {},
      orders: [],
      shifts: [],
      expenses: [],
    };
  }

  const sections: Partial<Record<OutletSectionId, Record<string, unknown>>> = {};
  const sectionsPath = `outlets/${safeOwnerId}/sections`;
  try {
    const secSnap = await getDocs(
      query(
        collection(db, 'outlets', safeOwnerId, 'sections'),
        where('ownerId', '==', safeOwnerId),
        limit(30)
      )
    );
    secSnap.forEach((docSnap) => {
      const data = docSnap.data();
      const sid = docSnap.id as OutletSectionId;
      if (ALL_SECTION_IDS.includes(sid) && data?.payload && typeof data.payload === 'object') {
        sections[sid] = data.payload as Record<string, unknown>;
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, sectionsPath);
  }

  const orders: Order[] = [];
  const ordersPath = `outlets/${safeOwnerId}/orders`;
  try {
    const ordSnap = await getDocs(
      query(
        collection(db, 'outlets', safeOwnerId, 'orders'),
        where('ownerId', '==', safeOwnerId),
        limit(200)
      )
    );
    ordSnap.forEach((docSnap) => {
      const d = docSnap.data()?.data;
      if (d && typeof d === 'object') orders.push(d as Order);
    });
    orders.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, ordersPath);
  }

  const shifts: Shift[] = [];
  const shiftsPath = `outlets/${safeOwnerId}/shifts`;
  try {
    const shSnap = await getDocs(
      query(
        collection(db, 'outlets', safeOwnerId, 'shifts'),
        where('ownerId', '==', safeOwnerId),
        limit(80)
      )
    );
    shSnap.forEach((docSnap) => {
      const d = docSnap.data()?.data;
      if (d && typeof d === 'object') shifts.push(d as Shift);
    });
    shifts.sort((a, b) => String(b.openedAt || '').localeCompare(String(a.openedAt || '')));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, shiftsPath);
  }

  const expenses: Expense[] = [];
  const expensesPath = `outlets/${safeOwnerId}/expenses`;
  try {
    const expSnap = await getDocs(
      query(
        collection(db, 'outlets', safeOwnerId, 'expenses'),
        where('ownerId', '==', safeOwnerId),
        limit(120)
      )
    );
    expSnap.forEach((docSnap) => {
      const d = docSnap.data()?.data;
      if (d && typeof d === 'object') expenses.push(d as Expense);
    });
    expenses.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, expensesPath);
  }

  return {
    exists: true,
    revision,
    sections,
    orders,
    shifts,
    expenses,
  };
}
