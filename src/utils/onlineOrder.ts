import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  BusinessType,
  CartItem,
  Coupon,
  OrderStatus,
  OrderType,
  POSSettings,
  PriceCategory,
  Product,
  SpkProductionStatus,
  TableItem,
} from '../types/pos';
import { getDefaultServerOrigin } from './clientServerSync';
import type { PublicPointReward } from './customerPortal';
import {
  estimateJsonBytes,
  sanitizeForFirestore,
  toSafeFirestoreId,
} from './firebaseSync';

export function getDefaultOnlineOrderDomain(): string {
  const envUrl =
    typeof import.meta !== 'undefined' && import.meta.env
      ? String(import.meta.env.VITE_PUBLIC_APP_URL || '').trim().replace(/\/+$/, '')
      : '';
  if (envUrl) {
    return /^https?:\/\//i.test(envUrl) ? envUrl : `https://${envUrl}`;
  }
  if (typeof window !== 'undefined' && window.location.origin) {
    return window.location.origin.replace(/\/+$/, '');
  }
  return getDefaultServerOrigin();
}

export const LEGACY_ONLINE_ORDER_DOMAIN = 'https://ez-kasir.ai.studio';
const STOREFRONT_LOCAL_PREFIX = 'ezpos_online_storefront_v1:';
const PENDING_LOCAL_ORDERS_PREFIX = 'ezpos_online_pending_orders_v1:';
const ORDER_TRACKING_LOCAL_PREFIX = 'ezpos_online_order_track_v1:';
const OWNER_KEY_STORAGE = 'ezpos_online_owner_key_v1';
export const ONLINE_ORDER_CHANNEL_NAME = 'ezpos_online_orders_v1';

export interface PublicStorefrontPayload {
  slug: string;
  ownerKey?: string;
  enabled: boolean;
  updatedAt: string;
  outletName: string;
  outletLogo?: string;
  outletAddress: string;
  outletPhone: string;
  businessType: BusinessType;
  tablesEnabled: boolean;
  taxPercent: number;
  servicePercent: number;
  currencyCode: string;
  qrisMerchantName: string;
  qrisImage: string;
  bankInfo: string;
  googleReviewUrl: string;
  openHours: string;
  bannerText: string;
  requirePhone: boolean;
  allowQris: boolean;
  allowPayAtCashier: boolean;
  customDomain: string;
  products: Product[];
  tables: Array<Pick<TableItem, 'id' | 'name' | 'area' | 'capacity'>>;
  priceCategories: PriceCategory[];
  coupons?: Coupon[];
  loyaltyEnabled?: boolean;
  pointEarnPerAmount?: number;
  pointEarnValue?: number;
  pointRedeemValueRupiah?: number;
  pointRewards?: PublicPointReward[];
}

export interface IncomingOnlineOrderPayload {
  id: string;
  slug: string;
  createdAt: string;
  orderType: OrderType;
  tableId?: string;
  tableName?: string;
  customerName: string;
  customerPhone?: string;
  notes?: string;
  items: CartItem[];
  subtotal: number;
  couponId?: string;
  couponCode?: string;
  couponDiscountAmount?: number;
  serviceAmount: number;
  taxAmount: number;
  total: number;
  paymentChoice: 'QRIS' | 'Bayar di Kasir';
  source: 'web' | 'qr_table';
  status: 'menunggu_konfirmasi' | 'diterima' | 'selesai' | 'dibatalkan';
  posOrderNumber?: string;
  posQueueNumber?: number;
  posStatus?: OrderStatus;
  spkStatus?: SpkProductionStatus;
}

export function slugifyOutletName(raw: string, fallback = 'toko-ezpos'): string {
  const cleaned = (raw || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || fallback;
}

export function getEffectiveOutletSlug(settings: Pick<POSSettings, 'outletSlug' | 'outletName'>): string {
  const candidate = settings.outletSlug?.trim() || settings.outletName || 'toko-ezpos';
  return slugifyOutletName(candidate);
}

export function getOrCreateOnlineOwnerKey(existingKey?: string): string {
  const trimmed = existingKey?.trim();
  if (trimmed) return trimmed;
  try {
    const saved = localStorage.getItem(OWNER_KEY_STORAGE);
    if (saved && saved.trim()) return saved.trim();
    const created = `own_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(OWNER_KEY_STORAGE, created);
    return created;
  } catch {
    return `own_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function normalizeBaseDomain(domain?: string): string {
  const raw = (domain || '').trim().replace(/\/+$/, '');
  if (!raw || raw.toLowerCase() === LEGACY_ONLINE_ORDER_DOMAIN.toLowerCase()) {
    return getDefaultOnlineOrderDomain();
  }
  if (/^https?:\/\//i.test(raw)) return raw;
  return `https://${raw}`;
}

export function buildDisplayOnlineOrderUrl(
  slug: string,
  tableName?: string,
  customDomain?: string
): string {
  const safeSlug = slugifyOutletName(slug);
  const base = normalizeBaseDomain(customDomain);
  const url = `${base}/order-online/${encodeURIComponent(safeSlug)}`;
  if (tableName && tableName.trim()) {
    return `${url}?meja=${encodeURIComponent(tableName.trim())}`;
  }
  return url;
}

export function buildLiveOnlineOrderUrl(slug: string, tableName?: string): string {
  const safeSlug = slugifyOutletName(slug);
  const origin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin.replace(/\/+$/, '')
      : getDefaultServerOrigin();
  const url = `${origin}/order-online/${encodeURIComponent(safeSlug)}`;
  if (tableName && tableName.trim()) {
    return `${url}?meja=${encodeURIComponent(tableName.trim())}`;
  }
  return url;
}

export function parseOnlineOrderRoute(pathname?: string): { slug: string; mejaQuery: string } | null {
  if (typeof window === 'undefined' && !pathname) return null;
  const path = pathname ?? window.location.pathname;
  const match = path.match(/^\/order-online\/([^/?#]+)\/?$/i);
  if (!match) return null;
  let slug = '';
  try {
    slug = slugifyOutletName(decodeURIComponent(match[1]));
  } catch {
    slug = slugifyOutletName(match[1]);
  }
  if (!slug) return null;
  const params =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const mejaQuery = params?.get('meja')?.trim() || params?.get('table')?.trim() || '';
  return { slug, mejaQuery };
}

export function saveLocalStorefrontSnapshot(payload: PublicStorefrontPayload): void {
  try {
    const publicCopy = { ...payload };
    delete publicCopy.ownerKey;
    localStorage.setItem(
      `${STOREFRONT_LOCAL_PREFIX}${payload.slug}`,
      JSON.stringify(publicCopy)
    );
  } catch {
    // ignore storage quota errors
  }
}

export function loadLocalStorefrontSnapshot(slug: string): PublicStorefrontPayload | null {
  try {
    const safeSlug = slugifyOutletName(slug);
    const raw = localStorage.getItem(`${STOREFRONT_LOCAL_PREFIX}${safeSlug}`);
    if (!raw) return null;
    return JSON.parse(raw) as PublicStorefrontPayload;
  } catch {
    return null;
  }
}

export function queueLocalPendingOnlineOrder(order: IncomingOnlineOrderPayload): void {
  try {
    const safeSlug = slugifyOutletName(order.slug);
    const key = `${PENDING_LOCAL_ORDERS_PREFIX}${safeSlug}`;
    const existingRaw = localStorage.getItem(key);
    const existing: IncomingOnlineOrderPayload[] = existingRaw ? JSON.parse(existingRaw) : [];
    const deduped = [order, ...existing.filter((o) => o.id !== order.id)].slice(0, 60);
    localStorage.setItem(key, JSON.stringify(deduped));
    localStorage.setItem(`${ORDER_TRACKING_LOCAL_PREFIX}${order.id}`, JSON.stringify(order));

    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(ONLINE_ORDER_CHANNEL_NAME);
      ch.postMessage({ type: 'online:new_order', slug: safeSlug, order });
      ch.close();
    }
  } catch {
    // ignore
  }
}

export function consumeLocalPendingOnlineOrders(slug: string): IncomingOnlineOrderPayload[] {
  try {
    const safeSlug = slugifyOutletName(slug);
    const key = `${PENDING_LOCAL_ORDERS_PREFIX}${safeSlug}`;
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    localStorage.removeItem(key);
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalOrderTracking(order: IncomingOnlineOrderPayload): void {
  try {
    localStorage.setItem(`${ORDER_TRACKING_LOCAL_PREFIX}${order.id}`, JSON.stringify(order));
  } catch {
    // ignore
  }
}

export function loadLocalOrderTracking(orderId: string): IncomingOnlineOrderPayload | null {
  try {
    const raw = localStorage.getItem(`${ORDER_TRACKING_LOCAL_PREFIX}${orderId}`);
    if (!raw) return null;
    return JSON.parse(raw) as IncomingOnlineOrderPayload;
  } catch {
    return null;
  }
}

function getApiBase(): string {
  if (typeof window !== 'undefined' && window.location.origin) {
    return window.location.origin.replace(/\/+$/, '');
  }
  return getDefaultServerOrigin();
}

function stripNestedArrays<T>(value: T, insideArray = false): T {
  if (Array.isArray(value)) {
    const cleaned = value
      .filter((item) => item !== undefined)
      .map((item) =>
        Array.isArray(item) && insideArray
          ? item.map((sub) => String(sub ?? '')).join(', ')
          : stripNestedArrays(item, true)
      );
    return cleaned as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined || typeof v === 'function') continue;
      out[k] = stripNestedArrays(v, false);
    }
    return out as T;
  }
  return value;
}

function stripLargeDataUrls<T>(value: T, maxLen: number): T {
  if (typeof value === 'string') {
    if (value.startsWith('data:image/') && value.length > maxLen) {
      return '' as unknown as T;
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripLargeDataUrls(item, maxLen)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = stripLargeDataUrls(v, maxLen);
    }
    return out as T;
  }
  return value;
}

function buildFirestoreSafeStorefrontMap(
  payload: PublicStorefrontPayload
): Record<string, unknown> {
  const cleanCopy: PublicStorefrontPayload = {
    ...payload,
    slug: slugifyOutletName(payload.slug),
  };
  delete cleanCopy.ownerKey;
  let sanitized = stripNestedArrays(
    sanitizeForFirestore(cleanCopy)
  ) as unknown as Record<string, unknown>;

  if (estimateJsonBytes(sanitized) > 620_000) {
    // Strip inline base64 product images over 24KB first
    sanitized = stripNestedArrays(
      sanitizeForFirestore({
        ...cleanCopy,
        products: (payload.products || []).map((p) => ({
          ...p,
          image:
            typeof p.image === 'string' &&
            p.image.startsWith('data:image/') &&
            p.image.length > 24_000
              ? ''
              : p.image || '',
        })),
      })
    ) as unknown as Record<string, unknown>;
  }

  if (estimateJsonBytes(sanitized) > 680_000) {
    // Strip all inline base64 product images
    sanitized = stripNestedArrays(
      sanitizeForFirestore({
        ...cleanCopy,
        products: (payload.products || []).map((p) => ({
          ...p,
          image:
            typeof p.image === 'string' && p.image.startsWith('data:image/')
              ? ''
              : p.image || '',
        })),
      })
    ) as unknown as Record<string, unknown>;
  }

  if (estimateJsonBytes(sanitized) > 720_000) {
    // Strip oversized inline logo/QRIS and cap products to stay safely under 1MB Firestore limit
    const stripped = stripLargeDataUrls(
      {
        ...cleanCopy,
        products: (payload.products || []).slice(0, 350).map((p) => ({
          ...p,
          image:
            typeof p.image === 'string' && p.image.startsWith('data:image/')
              ? ''
              : p.image || '',
        })),
      },
      60_000
    );
    sanitized = stripNestedArrays(
      sanitizeForFirestore(stripped)
    ) as unknown as Record<string, unknown>;
  }
  return sanitized;
}

export async function checkSlugAvailabilityFirestore(
  slug: string,
  firebaseOwnerId: string
): Promise<{
  checked: boolean;
  available: boolean;
  slug: string;
  suggestion?: string;
  message?: string;
}> {
  const safeSlug = slugifyOutletName(slug);
  const safeOwnerId = toSafeFirestoreId(firebaseOwnerId, 'owner');
  try {
    const snap = await getDoc(doc(db, 'storefronts', safeSlug));
    if (!snap.exists()) {
      return {
        checked: true,
        available: true,
        slug: safeSlug,
        message: `Link /order-online/${safeSlug} tersedia dan siap digunakan.`,
      };
    }
    const existingOwnerId = String(snap.data()?.ownerId || '');
    if (existingOwnerId === safeOwnerId) {
      return {
        checked: true,
        available: true,
        slug: safeSlug,
        message: `Link /order-online/${safeSlug} milik outlet Anda dan aktif di cloud.`,
      };
    }
    return {
      checked: true,
      available: false,
      slug: safeSlug,
      suggestion: `${safeSlug}-${Math.random().toString(36).slice(2, 5)}`,
      message: `Link /order-online/${safeSlug} sudah digunakan oleh outlet lain.`,
    };
  } catch {
    return {
      checked: false,
      available: true,
      slug: safeSlug,
    };
  }
}

export async function publishStorefrontToFirestore(
  firebaseOwnerId: string,
  payload: PublicStorefrontPayload
): Promise<{
  ok: boolean;
  conflict?: boolean;
  suggestion?: string;
  message?: string;
}> {
  const safeSlug = slugifyOutletName(payload.slug);
  const safeOwnerId = toSafeFirestoreId(firebaseOwnerId, 'owner');
  const path = `storefronts/${safeSlug}`;
  const ref = doc(db, 'storefronts', safeSlug);
  const safePayload = buildFirestoreSafeStorefrontMap(payload);
  const nowIso = new Date().toISOString().slice(0, 64);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const existingOwner = String(snap.data()?.ownerId || '');
      if (existingOwner && existingOwner !== safeOwnerId) {
        return {
          ok: false,
          conflict: true,
          suggestion: `${safeSlug}-${Math.random().toString(36).slice(2, 5)}`,
          message: `Link /order-online/${safeSlug} sudah digunakan oleh outlet lain.`,
        };
      }
      await updateDoc(ref, {
        enabled: Boolean(payload.enabled),
        updatedAtIso: nowIso,
        payload: safePayload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        slug: safeSlug,
        ownerId: safeOwnerId,
        enabled: Boolean(payload.enabled),
        updatedAtIso: nowIso,
        payload: safePayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return { ok: true, message: 'Storefront tersinkron ke cloud.' };
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code || '')
        : '';
    const raw = error instanceof Error ? error.message : String(error || '');
    console.warn('publishStorefrontToFirestore failed:', path, code, raw);
    const bytes = estimateJsonBytes(safePayload);
    return {
      ok: false,
      message: `Gagal publish ke cloud (${code || 'error'}${bytes > 700_000 ? `, ${Math.round(bytes / 1024)}KB` : ''}): ${raw}`,
    };
  }
}

export async function checkStorefrontPublishedFirestore(
  slug: string,
  firebaseOwnerId?: string
): Promise<{
  status: 'online' | 'disabled' | 'not_found' | 'conflict' | 'error';
  updatedAtIso?: string;
  productCount?: number;
  message?: string;
}> {
  const safeSlug = slugifyOutletName(slug);
  try {
    const snap = await getDoc(doc(db, 'storefronts', safeSlug));
    if (!snap.exists()) {
      return {
        status: 'not_found',
        message: `Link /order-online/${safeSlug} belum ada di cloud.`,
      };
    }
    const raw = snap.data();
    const ownerId = String(raw?.ownerId || '');
    if (firebaseOwnerId && ownerId && ownerId !== toSafeFirestoreId(firebaseOwnerId, 'owner')) {
      return {
        status: 'conflict',
        message: `Slug /order-online/${safeSlug} sedang dipakai akun/toko lain.`,
      };
    }
    const payload = raw?.payload as PublicStorefrontPayload | undefined;
    const productCount = Array.isArray(payload?.products) ? payload.products.length : 0;
    if (raw?.enabled === false) {
      return {
        status: 'disabled',
        updatedAtIso: String(raw?.updatedAtIso || ''),
        productCount,
        message: `Storefront /order-online/${safeSlug} terbit tetapi sedang dinonaktifkan.`,
      };
    }
    return {
      status: 'online',
      updatedAtIso: String(raw?.updatedAtIso || ''),
      productCount,
      message: `Online di cloud (${productCount} produk siap dipesan dari HP pelanggan).`,
    };
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code || '')
        : '';
    return {
      status: 'error',
      message: `Gagal memeriksa status cloud (${code || 'network'}).`,
    };
  }
}

export async function fetchStorefrontFromFirestore(slug: string): Promise<{
  found: boolean;
  ok: boolean;
  disabled?: boolean;
  errorCode?: string;
  errorMessage?: string;
  storefront?: PublicStorefrontPayload;
  message?: string;
}> {
  const safeSlug = slugifyOutletName(slug);
  try {
    const snap = await getDoc(doc(db, 'storefronts', safeSlug));
    if (!snap.exists()) {
      return { found: false, ok: false };
    }
    const raw = snap.data();
    const enabled = raw?.enabled !== false;
    const payload = raw?.payload as PublicStorefrontPayload | undefined;
    if (!enabled) {
      return {
        found: true,
        ok: false,
        disabled: true,
        message: 'Order Online sedang ditutup sementara oleh outlet.',
      };
    }
    if (payload && typeof payload === 'object') {
      const normalized: PublicStorefrontPayload = {
        ...payload,
        slug: safeSlug,
        enabled: true,
        products: Array.isArray(payload.products) ? payload.products : [],
        tables: Array.isArray(payload.tables) ? payload.tables : [],
        priceCategories: Array.isArray(payload.priceCategories)
          ? payload.priceCategories
          : [],
      };
      saveLocalStorefrontSnapshot(normalized);
      return { found: true, ok: true, storefront: normalized };
    }
    return { found: false, ok: false };
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code || '')
        : '';
    const msg = error instanceof Error ? error.message : String(error || '');
    console.warn('fetchStorefrontFromFirestore failed:', safeSlug, code, msg);
    return { found: false, ok: false, errorCode: code, errorMessage: msg };
  }
}

export async function submitOnlineOrderToFirestore(
  slug: string,
  order: IncomingOnlineOrderPayload
): Promise<{
  ok: boolean;
  tried: boolean;
  order: IncomingOnlineOrderPayload;
  message?: string;
}> {
  const safeSlug = slugifyOutletName(slug);
  const safeOrderId = toSafeFirestoreId(order.id, 'ol');
  try {
    const storeSnap = await getDoc(doc(db, 'storefronts', safeSlug));
    if (!storeSnap.exists()) {
      return { ok: false, tried: false, order };
    }
    const storeData = storeSnap.data();
    if (storeData?.enabled === false) {
      return {
        ok: false,
        tried: true,
        order,
        message: 'Order Online sedang ditutup sementara oleh outlet.',
      };
    }
    const ownerId = String(storeData?.ownerId || '');
    if (!ownerId) {
      return { ok: false, tried: false, order };
    }
    const normalizedOrder: IncomingOnlineOrderPayload = {
      ...order,
      id: safeOrderId,
      slug: safeSlug,
      status: 'menunggu_konfirmasi',
    };
    const safeData = sanitizeForFirestore(normalizedOrder) as unknown as Record<string, unknown>;
    const safeTotal = Math.max(
      0,
      Number.isFinite(Number(order.total)) ? Number(order.total) : 0
    );
    const paymentChoice: 'QRIS' | 'Bayar di Kasir' =
      order.paymentChoice === 'QRIS' ? 'QRIS' : 'Bayar di Kasir';
    const source: 'web' | 'qr_table' =
      order.source === 'qr_table' ? 'qr_table' : 'web';

    await setDoc(doc(db, 'storefronts', safeSlug, 'orders', safeOrderId), {
      orderId: safeOrderId,
      slug: safeSlug,
      ownerId,
      status: 'menunggu_konfirmasi',
      ackedByPos: false,
      total: safeTotal,
      paymentChoice,
      source,
      data: safeData,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    saveLocalOrderTracking(normalizedOrder);
    return { ok: true, tried: true, order: normalizedOrder };
  } catch (error) {
    console.warn('submitOnlineOrderToFirestore failed:', safeSlug, error);
    return {
      ok: false,
      tried: true,
      order,
      message: 'Pesanan gagal dikirim ke cloud. Mencoba jalur cadangan...',
    };
  }
}

export async function fetchOnlineOrderStatusFromFirestore(
  slug: string,
  orderId: string
): Promise<IncomingOnlineOrderPayload | null> {
  const safeSlug = slugifyOutletName(slug);
  const safeOrderId = toSafeFirestoreId(orderId, 'ol');
  try {
    const snap = await getDoc(doc(db, 'storefronts', safeSlug, 'orders', safeOrderId));
    if (!snap.exists()) return null;
    const raw = snap.data();
    const d = raw?.data as IncomingOnlineOrderPayload | undefined;
    if (!d || typeof d !== 'object') return null;
    const merged: IncomingOnlineOrderPayload = {
      ...d,
      status: (raw?.status as IncomingOnlineOrderPayload['status']) || d.status,
    };
    saveLocalOrderTracking(merged);
    return merged;
  } catch {
    return null;
  }
}

export function subscribeOnlineOrderStatusFirestore(
  slug: string,
  orderId: string,
  onUpdate: (order: IncomingOnlineOrderPayload) => void
): () => void {
  const safeSlug = slugifyOutletName(slug);
  const safeOrderId = toSafeFirestoreId(orderId, 'ol');
  const path = `storefronts/${safeSlug}/orders/${safeOrderId}`;
  try {
    return onSnapshot(
      doc(db, 'storefronts', safeSlug, 'orders', safeOrderId),
      (snap) => {
        if (!snap.exists()) return;
        const raw = snap.data();
        const d = raw?.data as IncomingOnlineOrderPayload | undefined;
        if (!d || typeof d !== 'object') return;
        const merged: IncomingOnlineOrderPayload = {
          ...d,
          status: (raw?.status as IncomingOnlineOrderPayload['status']) || d.status,
        };
        saveLocalOrderTracking(merged);
        onUpdate(merged);
      },
      (err) => {
        console.warn('Online order status listener warning:', path, err);
      }
    );
  } catch {
    return () => {};
  }
}

export async function ackOnlineOrdersInFirestore(
  slug: string,
  orderIds: string[]
): Promise<void> {
  if (!orderIds.length) return;
  const safeSlug = slugifyOutletName(slug);
  await Promise.all(
    orderIds.map(async (rawId) => {
      const safeOrderId = toSafeFirestoreId(rawId, 'ol');
      const path = `storefronts/${safeSlug}/orders/${safeOrderId}`;
      try {
        await updateDoc(doc(db, 'storefronts', safeSlug, 'orders', safeOrderId), {
          ackedByPos: true,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        console.warn('ackOnlineOrdersInFirestore warning:', path, error);
      }
    })
  );
}

export async function updateOnlineOrderStatusInFirestore(
  slug: string,
  orderId: string,
  patch: {
    status: IncomingOnlineOrderPayload['status'];
    posOrderNumber?: string;
    posQueueNumber?: number;
    posStatus?: OrderStatus;
    spkStatus?: SpkProductionStatus;
    ackedByPos?: boolean;
  }
): Promise<void> {
  const safeSlug = slugifyOutletName(slug);
  const safeOrderId = toSafeFirestoreId(orderId, 'ol');
  const path = `storefronts/${safeSlug}/orders/${safeOrderId}`;
  const ref = doc(db, 'storefronts', safeSlug, 'orders', safeOrderId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const raw = snap.data();
    const existingData = (raw?.data && typeof raw.data === 'object'
      ? (raw.data as Record<string, unknown>)
      : {}) as Record<string, unknown>;
    const mergedData = sanitizeForFirestore({
      ...existingData,
      status: patch.status,
      ...(patch.posOrderNumber !== undefined
        ? { posOrderNumber: patch.posOrderNumber }
        : {}),
      ...(patch.posQueueNumber !== undefined
        ? { posQueueNumber: patch.posQueueNumber }
        : {}),
      ...(patch.posStatus !== undefined ? { posStatus: patch.posStatus } : {}),
      ...(patch.spkStatus !== undefined ? { spkStatus: patch.spkStatus } : {}),
    });
    const updateBody: Record<string, unknown> = {
      status: patch.status,
      data: mergedData,
      updatedAt: serverTimestamp(),
    };
    if (patch.ackedByPos !== undefined) {
      updateBody.ackedByPos = patch.ackedByPos;
    }
    await updateDoc(ref, updateBody);
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.UPDATE, path);
    } catch {
      console.warn('updateOnlineOrderStatusInFirestore warning:', path);
    }
  }
}

export async function checkSlugAvailabilityApi(
  slug: string,
  ownerKey: string,
  firebaseOwnerId?: string
): Promise<{
  ok: boolean;
  available: boolean;
  slug: string;
  suggestion?: string;
  message?: string;
}> {
  const safeSlug = slugifyOutletName(slug);
  if (firebaseOwnerId) {
    const fsRes = await checkSlugAvailabilityFirestore(safeSlug, firebaseOwnerId);
    if (fsRes.checked) {
      return {
        ok: true,
        available: fsRes.available,
        slug: fsRes.slug,
        suggestion: fsRes.suggestion,
        message: fsRes.message,
      };
    }
  }
  try {
    const res = await fetch(
      `${getApiBase()}/api/online-order/check-slug?slug=${encodeURIComponent(
        safeSlug
      )}&ownerKey=${encodeURIComponent(ownerKey)}`
    );
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      throw new Error('Non-JSON response');
    }
    const data = await res.json();
    return {
      ok: Boolean(res.ok),
      available: Boolean(data.available),
      slug: data.slug || safeSlug,
      suggestion: data.suggestion,
      message: data.message,
    };
  } catch {
    return {
      ok: false,
      available: true,
      slug: safeSlug,
      message: firebaseOwnerId
        ? 'Siap digunakan (tersimpan di cloud saat Anda menekan Simpan).'
        : 'Login Akun Google agar link Order Online bisa dibuka pelanggan dari HP lain.',
    };
  }
}

export async function publishStorefrontApi(
  payload: PublicStorefrontPayload
): Promise<{
  ok: boolean;
  conflict?: boolean;
  suggestion?: string;
  message?: string;
}> {
  saveLocalStorefrontSnapshot(payload);
  try {
    const res = await fetch(`${getApiBase()}/api/online-order/storefront`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return { ok: false, message: 'Server lokal tidak aktif (mode static hosting).' };
    }
    const data = await res.json();
    if (res.status === 409) {
      return {
        ok: false,
        conflict: true,
        suggestion: data.suggestion,
        message:
          data.message ||
          `Link /order-online/${payload.slug} sudah digunakan oleh outlet lain.`,
      };
    }
    return {
      ok: Boolean(res.ok && data.ok),
      message: data.message,
    };
  } catch {
    return { ok: false, message: 'Gagal menyinkronkan storefront ke server.' };
  }
}

export async function fetchStorefrontApi(slug: string): Promise<{
  ok: boolean;
  disabled?: boolean;
  notFound?: boolean;
  storefront?: PublicStorefrontPayload;
  message?: string;
}> {
  const safeSlug = slugifyOutletName(slug);

  // 1. Utamakan Firestore agar berfungsi di Vercel & semua HP/perangkat pelanggan
  const fsRes = await fetchStorefrontFromFirestore(safeSlug);
  if (fsRes.found) {
    if (fsRes.ok && fsRes.storefront) {
      return { ok: true, storefront: fsRes.storefront };
    }
    if (fsRes.disabled) {
      return {
        ok: false,
        disabled: true,
        message: fsRes.message || 'Order Online sedang ditutup sementara oleh outlet.',
      };
    }
  }

  // 2. Fallback ke server lokal (jika berjalan di dev / LAN)
  try {
    const res = await fetch(
      `${getApiBase()}/api/online-order/storefront/${encodeURIComponent(safeSlug)}`
    );
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = await res.json();
      if (res.ok && data.ok && data.storefront) {
        saveLocalStorefrontSnapshot(data.storefront);
        return { ok: true, storefront: data.storefront as PublicStorefrontPayload };
      }
      if (res.status === 403 || data.disabled) {
        return {
          ok: false,
          disabled: true,
          message: data.message || 'Order Online sedang ditutup sementara oleh outlet.',
        };
      }
    }
  } catch {
    // fallback to local snapshot
  }

  // 3. Fallback ke cache browser yang sama
  const local = loadLocalStorefrontSnapshot(safeSlug);
  if (local) {
    return local.enabled
      ? { ok: true, storefront: local }
      : { ok: false, disabled: true, message: 'Order Online sedang ditutup sementara.' };
  }
  return {
    ok: false,
    notFound: true,
    message: fsRes.errorCode
      ? `Gagal menghubungi server toko (${fsRes.errorCode}). Periksa koneksi internet lalu coba muat ulang.`
      : `Halaman toko "/order-online/${safeSlug}" belum dipublikasikan ke cloud. Buka Back Office → Order Online (sudah login Akun Google) lalu klik Simpan / Publikasikan.`,
  };
}

export async function submitOnlineOrderApi(
  slug: string,
  order: IncomingOnlineOrderPayload
): Promise<{ ok: boolean; order: IncomingOnlineOrderPayload; message?: string }> {
  const safeSlug = slugifyOutletName(slug);
  queueLocalPendingOnlineOrder(order);

  // 1. Utamakan Firestore agar pesanan dari HP pelanggan langsung masuk ke kasir
  const fsRes = await submitOnlineOrderToFirestore(safeSlug, order);
  if (fsRes.ok) {
    return { ok: true, order: fsRes.order };
  }
  if (fsRes.tried && fsRes.message?.includes('ditutup')) {
    return { ok: false, order: fsRes.order, message: fsRes.message };
  }

  // 2. Fallback ke Express server lokal
  try {
    const res = await fetch(
      `${getApiBase()}/api/online-order/storefront/${encodeURIComponent(safeSlug)}/orders`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(order),
      }
    );
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = await res.json();
      if (res.ok && data.ok && data.order) {
        saveLocalOrderTracking(data.order);
        return { ok: true, order: data.order as IncomingOnlineOrderPayload };
      }
      return {
        ok: false,
        order,
        message: data.message || 'Pesanan gagal dikirim ke kasir.',
      };
    }
  } catch {
    // Still stored in local queue for same-browser delivery
  }

  return fsRes.tried
    ? {
        ok: false,
        order,
        message: fsRes.message || 'Pesanan gagal dikirim ke kasir. Pastikan koneksi internet aktif.',
      }
    : { ok: true, order };
}

export async function fetchPendingOnlineOrdersApi(
  slug: string,
  ownerKey: string
): Promise<IncomingOnlineOrderPayload[]> {
  const safeSlug = slugifyOutletName(slug);
  try {
    const res = await fetch(
      `${getApiBase()}/api/online-order/storefront/${encodeURIComponent(
        safeSlug
      )}/orders?ownerKey=${encodeURIComponent(ownerKey)}`
    );
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('application/json')) return [];
    const data = await res.json();
    return Array.isArray(data.orders) ? (data.orders as IncomingOnlineOrderPayload[]) : [];
  } catch {
    return [];
  }
}

export async function ackOnlineOrdersApi(
  slug: string,
  ownerKey: string,
  orderIds: string[]
): Promise<void> {
  if (!orderIds.length) return;
  const safeSlug = slugifyOutletName(slug);
  try {
    await fetch(
      `${getApiBase()}/api/online-order/storefront/${encodeURIComponent(safeSlug)}/orders/ack`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ownerKey, orderIds }),
      }
    );
  } catch {
    // ignore
  }
}

export async function updateOnlineOrderStatusApi(
  slug: string,
  ownerKey: string,
  orderId: string,
  patch: {
    status: IncomingOnlineOrderPayload['status'];
    posOrderNumber?: string;
    posQueueNumber?: number;
    posStatus?: OrderStatus;
    spkStatus?: SpkProductionStatus;
  }
): Promise<void> {
  const safeSlug = slugifyOutletName(slug);
  try {
    await fetch(
      `${getApiBase()}/api/online-order/storefront/${encodeURIComponent(
        safeSlug
      )}/orders/${encodeURIComponent(orderId)}/status`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ownerKey, ...patch }),
      }
    );
  } catch {
    // ignore
  }
}

export async function fetchOnlineOrderStatusApi(
  slug: string,
  orderId: string
): Promise<IncomingOnlineOrderPayload | null> {
  const safeSlug = slugifyOutletName(slug);
  const fsOrder = await fetchOnlineOrderStatusFromFirestore(safeSlug, orderId);
  if (fsOrder) return fsOrder;

  try {
    const res = await fetch(
      `${getApiBase()}/api/online-order/storefront/${encodeURIComponent(
        safeSlug
      )}/orders/${encodeURIComponent(orderId)}`
    );
    const contentType = res.headers.get('content-type') || '';
    if (res.ok && contentType.includes('application/json')) {
      const data = await res.json();
      if (data.ok && data.order) {
        saveLocalOrderTracking(data.order);
        return data.order as IncomingOnlineOrderPayload;
      }
    }
  } catch {
    // ignore
  }
  return loadLocalOrderTracking(orderId);
}

/**
 * Bunyi notifikasi dua nada singkat saat ada Order Online masuk.
 * Aman di semua browser (tidak error jika autoplay belum diizinkan).
 */
export function playOnlineOrderChime(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const notes = [
      { freq: 880, start: 0, dur: 0.16 },
      { freq: 1174.66, start: 0.14, dur: 0.24 },
      { freq: 1318.5, start: 0.3, dur: 0.3 },
    ];
    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.freq, now + n.start);
      gain.gain.setValueAtTime(0.0001, now + n.start);
      gain.gain.exponentialRampToValueAtTime(0.18, now + n.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.start);
      osc.stop(now + n.start + n.dur + 0.02);
    }
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 900);
  } catch {
    // Abaikan jika audio diblokir browser
  }
}

