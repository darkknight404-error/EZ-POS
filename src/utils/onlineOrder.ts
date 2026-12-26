import {
  BusinessType,
  CartItem,
  OrderStatus,
  OrderType,
  POSSettings,
  PriceCategory,
  Product,
  SpkProductionStatus,
  TableItem,
} from '../types/pos';
import { getDefaultServerOrigin } from './clientServerSync';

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

export async function checkSlugAvailabilityApi(
  slug: string,
  ownerKey: string
): Promise<{
  ok: boolean;
  available: boolean;
  slug: string;
  suggestion?: string;
  message?: string;
}> {
  const safeSlug = slugifyOutletName(slug);
  try {
    const res = await fetch(
      `${getApiBase()}/api/online-order/check-slug?slug=${encodeURIComponent(
        safeSlug
      )}&ownerKey=${encodeURIComponent(ownerKey)}`
    );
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
      message: 'Server sedang offline; pengecekan memakai cache lokal.',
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
  try {
    const res = await fetch(
      `${getApiBase()}/api/online-order/storefront/${encodeURIComponent(safeSlug)}`
    );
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
    if (res.status === 404) {
      const local = loadLocalStorefrontSnapshot(safeSlug);
      if (local) {
        return local.enabled
          ? { ok: true, storefront: local }
          : { ok: false, disabled: true, message: 'Order Online sedang ditutup sementara.' };
      }
      return { ok: false, notFound: true, message: data.message || 'Toko tidak ditemukan.' };
    }
  } catch {
    // fallback to local snapshot
  }
  const local = loadLocalStorefrontSnapshot(safeSlug);
  if (local) {
    return local.enabled
      ? { ok: true, storefront: local }
      : { ok: false, disabled: true, message: 'Order Online sedang ditutup sementara.' };
  }
  return { ok: false, notFound: true, message: 'Storefront tidak ditemukan atau offline.' };
}

export async function submitOnlineOrderApi(
  slug: string,
  order: IncomingOnlineOrderPayload
): Promise<{ ok: boolean; order: IncomingOnlineOrderPayload; message?: string }> {
  const safeSlug = slugifyOutletName(slug);
  queueLocalPendingOnlineOrder(order);
  try {
    const res = await fetch(
      `${getApiBase()}/api/online-order/storefront/${encodeURIComponent(safeSlug)}/orders`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(order),
      }
    );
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
  } catch {
    // Still stored in local queue for same-browser delivery
    return { ok: true, order };
  }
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
    if (!res.ok) return [];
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
  try {
    const res = await fetch(
      `${getApiBase()}/api/online-order/storefront/${encodeURIComponent(
        safeSlug
      )}/orders/${encodeURIComponent(orderId)}`
    );
    if (res.ok) {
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
