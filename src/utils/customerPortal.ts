import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../firebase';
import { Customer, PointRewardType, PointTransaction } from '../types/pos';
import { getDefaultServerOrigin } from './clientServerSync';
import { sanitizeForFirestore, toSafeFirestoreId } from './firebaseSync';
import { normalizeBaseDomain, slugifyOutletName } from './onlineOrder';

const LAST_OUTLET_STORAGE_KEY = 'ezpos_customer_portal_last_slug_v1';
const LAST_PHONE_PREFIX = 'ezpos_customer_portal_last_phone_v1:';
const LOCAL_MEMBERS_PREFIX = 'ezpos_public_members_v1:';

export interface PublicPointReward {
  id: string;
  rewardType: PointRewardType;
  productId: string;
  productName?: string;
  label?: string;
  discountValue?: number;
  pointsRequired: number;
  qty: number;
  active: boolean;
}

export interface PublicMemberPointHistoryItem {
  createdAt: string;
  type: 'earn' | 'redeem' | 'adjust';
  points: number;
  orderNumber?: string;
  note?: string;
}

export interface PublicMemberSnapshot {
  memberKey: string;
  slug: string;
  displayName: string;
  phoneMasked: string;
  points: number;
  depositBalance: number;
  visitCount: number;
  totalSpent: number;
  recentPointHistory: PublicMemberPointHistoryItem[];
  updatedAtIso: string;
}

export function normalizeCustomerPhone(raw: string): string {
  const digits = String(raw || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('62') && digits.length >= 10) {
    return `0${digits.slice(2)}`;
  }
  if (digits.startsWith('8') && digits.length >= 8 && digits.length <= 13) {
    return `0${digits}`;
  }
  return digits;
}

export function maskCustomerPhone(raw: string): string {
  const norm = normalizeCustomerPhone(raw);
  if (!norm) return '-';
  if (norm.length <= 6) {
    return `${norm.slice(0, 2)}***${norm.slice(-1)}`;
  }
  return `${norm.slice(0, 4)}****${norm.slice(-3)}`;
}

async function sha256Hex(input: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(input);
    const buf = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic hash for non-HTTPS local preview environments
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const p1 = (h2 >>> 0).toString(16).padStart(8, '0');
  const p2 = (h1 >>> 0).toString(16).padStart(8, '0');
  return `${p1}${p2}${p1}${p2}`;
}

export async function computeCustomerMemberKey(slug: string, phone: string): Promise<string> {
  const safeSlug = slugifyOutletName(slug);
  const normPhone = normalizeCustomerPhone(phone);
  if (!normPhone) return '';
  const digest = await sha256Hex(`ezpos_member_v1|${safeSlug}|${normPhone}`);
  return `m_${digest.slice(0, 32)}`;
}

export function parseCustomerPortalRoute(pathname?: string): {
  matched: boolean;
  slug: string;
  phoneQuery: string;
} | null {
  if (typeof window === 'undefined' && !pathname) return null;
  const path = pathname ?? window.location.pathname;
  const m = path.match(/^\/customer(?:\/([^/?#]+))?\/?$/i);
  if (!m) return null;
  const params =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const rawSlug = m[1]
    ? (() => {
        try {
          return decodeURIComponent(m[1]);
        } catch {
          return m[1];
        }
      })()
    : params?.get('outlet')?.trim() || params?.get('slug')?.trim() || '';
  const slug = rawSlug ? slugifyOutletName(rawSlug, '') : '';
  const phoneQuery =
    params?.get('hp')?.trim() || params?.get('phone')?.trim() || params?.get('wa')?.trim() || '';
  return { matched: true, slug, phoneQuery };
}

export function buildCustomerPortalUrl(slug: string, customDomain?: string): string {
  const safeSlug = slugifyOutletName(slug);
  const base = customDomain
    ? normalizeBaseDomain(customDomain)
    : typeof window !== 'undefined' && window.location.origin
    ? window.location.origin.replace(/\/+$/, '')
    : getDefaultServerOrigin();
  return `${base}/customer/${encodeURIComponent(safeSlug)}`;
}

export function buildLiveCustomerPortalUrl(slug: string): string {
  const safeSlug = slugifyOutletName(slug);
  const origin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin.replace(/\/+$/, '')
      : getDefaultServerOrigin();
  return `${origin}/customer/${encodeURIComponent(safeSlug)}`;
}

export function saveLastCustomerPortalSlug(slug: string): void {
  try {
    const clean = slugifyOutletName(slug, '');
    if (clean) localStorage.setItem(LAST_OUTLET_STORAGE_KEY, clean);
  } catch {
    // ignore
  }
}

export function loadLastCustomerPortalSlug(): string {
  try {
    return slugifyOutletName(localStorage.getItem(LAST_OUTLET_STORAGE_KEY) || '', '');
  } catch {
    return '';
  }
}

export function saveLastCustomerPortalPhone(slug: string, phone: string): void {
  try {
    const clean = slugifyOutletName(slug, '');
    if (!clean) return;
    const norm = normalizeCustomerPhone(phone);
    if (norm) {
      localStorage.setItem(`${LAST_PHONE_PREFIX}${clean}`, norm);
    } else {
      localStorage.removeItem(`${LAST_PHONE_PREFIX}${clean}`);
    }
  } catch {
    // ignore
  }
}

export function loadLastCustomerPortalPhone(slug: string): string {
  try {
    const clean = slugifyOutletName(slug, '');
    if (!clean) return '';
    return localStorage.getItem(`${LAST_PHONE_PREFIX}${clean}`) || '';
  } catch {
    return '';
  }
}

export function buildMemberSnapshot(
  slug: string,
  memberKey: string,
  customer: Customer,
  pointTransactions: PointTransaction[]
): PublicMemberSnapshot {
  const recentPointHistory: PublicMemberPointHistoryItem[] = (pointTransactions || [])
    .filter((tx) => tx.customerId === customer.id)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 15)
    .map((tx) => ({
      createdAt: String(tx.createdAt || new Date().toISOString()).slice(0, 64),
      type: tx.type,
      points: Number.isFinite(Number(tx.points)) ? Number(tx.points) : 0,
      ...(tx.orderNumber ? { orderNumber: String(tx.orderNumber).slice(0, 64) } : {}),
      ...(tx.note ? { note: String(tx.note).slice(0, 140) } : {}),
    }));

  return {
    memberKey,
    slug: slugifyOutletName(slug),
    displayName: String(customer.name || 'Pelanggan').trim().slice(0, 120) || 'Pelanggan',
    phoneMasked: maskCustomerPhone(customer.phone),
    points: Math.max(0, Number(customer.points) || 0),
    depositBalance: Math.max(0, Number(customer.depositBalance) || 0),
    visitCount: Math.max(0, Math.floor(Number(customer.visitCount) || 0)),
    totalSpent: Math.max(0, Number(customer.totalSpent) || 0),
    recentPointHistory,
    updatedAtIso: new Date().toISOString().slice(0, 64),
  };
}

export function saveLocalMemberMirror(slug: string, map: Record<string, PublicMemberSnapshot>): void {
  try {
    const safeSlug = slugifyOutletName(slug);
    localStorage.setItem(`${LOCAL_MEMBERS_PREFIX}${safeSlug}`, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function loadLocalMemberMirror(slug: string, memberKey: string): PublicMemberSnapshot | null {
  try {
    const safeSlug = slugifyOutletName(slug);
    const raw = localStorage.getItem(`${LOCAL_MEMBERS_PREFIX}${safeSlug}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, PublicMemberSnapshot>;
    return parsed?.[memberKey] || null;
  } catch {
    return null;
  }
}

export function findLocalStorefrontSlugs(): string[] {
  const out: string[] = [];
  try {
    const prefix = 'ezpos_online_storefront_v1:';
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(prefix)) {
        const s = slugifyOutletName(key.slice(prefix.length), '');
        if (s && !out.includes(s)) out.push(s);
      }
    }
  } catch {
    // ignore
  }
  return out;
}

const memberSyncFingerprints = new Map<string, string>();

export async function syncCustomerMembersToPortal(
  slug: string,
  firebaseOwnerId: string | null | undefined,
  customers: Customer[],
  pointTransactions: PointTransaction[]
): Promise<void> {
  const safeSlug = slugifyOutletName(slug);
  const localMap: Record<string, PublicMemberSnapshot> = {};

  const withPhone = (customers || []).filter((c) => normalizeCustomerPhone(c.phone).length >= 7);
  if (!withPhone.length) {
    saveLocalMemberMirror(safeSlug, {});
    return;
  }

  const prepared: Array<{ memberKey: string; snapshot: PublicMemberSnapshot; fp: string }> = [];
  for (const c of withPhone) {
    const memberKey = await computeCustomerMemberKey(safeSlug, c.phone);
    if (!memberKey) continue;
    const snapshot = buildMemberSnapshot(safeSlug, memberKey, c, pointTransactions);
    localMap[memberKey] = snapshot;
    const fp = JSON.stringify({
      d: snapshot.displayName,
      m: snapshot.phoneMasked,
      p: snapshot.points,
      b: snapshot.depositBalance,
      v: snapshot.visitCount,
      t: snapshot.totalSpent,
      h: snapshot.recentPointHistory,
    });
    prepared.push({ memberKey, snapshot, fp });
  }

  saveLocalMemberMirror(safeSlug, localMap);

  if (!firebaseOwnerId) return;
  const safeOwnerId = toSafeFirestoreId(firebaseOwnerId, 'owner');

  // Ensure parent storefront doc exists & is owned before syncing subcollection
  try {
    const storeSnap = await getDoc(doc(db, 'storefronts', safeSlug));
    if (!storeSnap.exists()) return;
    if (String(storeSnap.data()?.ownerId || '') !== safeOwnerId) return;
  } catch {
    return;
  }

  const changed = prepared.filter((item) => {
    const cacheKey = `${safeOwnerId}:${safeSlug}:${item.memberKey}`;
    return memberSyncFingerprints.get(cacheKey) !== item.fp;
  });

  if (!changed.length) return;

  // Limit batch burst per cycle to be gentle on quota
  for (const item of changed.slice(0, 60)) {
    const cacheKey = `${safeOwnerId}:${safeSlug}:${item.memberKey}`;
    const ref = doc(db, 'storefronts', safeSlug, 'members', item.memberKey);
    const body = sanitizeForFirestore({
      memberKey: item.memberKey,
      slug: safeSlug,
      ownerId: safeOwnerId,
      displayName: item.snapshot.displayName,
      phoneMasked: item.snapshot.phoneMasked,
      points: item.snapshot.points,
      depositBalance: item.snapshot.depositBalance,
      visitCount: item.snapshot.visitCount,
      totalSpent: item.snapshot.totalSpent,
      recentPointHistory: item.snapshot.recentPointHistory,
      updatedAtIso: item.snapshot.updatedAtIso,
    }) as Record<string, unknown>;

    try {
      const existing = await getDoc(ref);
      if (existing.exists()) {
        await updateDoc(ref, {
          displayName: body.displayName,
          phoneMasked: body.phoneMasked,
          points: body.points,
          depositBalance: body.depositBalance,
          visitCount: body.visitCount,
          totalSpent: body.totalSpent,
          recentPointHistory: body.recentPointHistory,
          updatedAtIso: body.updatedAtIso,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          ...body,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      memberSyncFingerprints.set(cacheKey, item.fp);
    } catch (err) {
      console.warn('syncCustomerMembersToPortal warning:', safeSlug, item.memberKey, err);
    }
  }
}

export async function lookupCustomerMember(
  slug: string,
  phone: string
): Promise<{
  ok: boolean;
  found: boolean;
  member?: PublicMemberSnapshot;
  errorMessage?: string;
}> {
  const safeSlug = slugifyOutletName(slug);
  const norm = normalizeCustomerPhone(phone);
  if (!norm || norm.length < 7) {
    return {
      ok: false,
      found: false,
      errorMessage: 'Masukkan nomor HP / WhatsApp yang valid (minimal 7 digit).',
    };
  }
  const memberKey = await computeCustomerMemberKey(safeSlug, norm);
  if (!memberKey) {
    return { ok: false, found: false, errorMessage: 'Nomor HP tidak valid.' };
  }

  // 1. Try Firestore first (cross-device / Vercel)
  try {
    const snap = await getDoc(doc(db, 'storefronts', safeSlug, 'members', memberKey));
    if (snap.exists()) {
      const d = snap.data();
      const member: PublicMemberSnapshot = {
        memberKey,
        slug: safeSlug,
        displayName: String(d?.displayName || 'Pelanggan'),
        phoneMasked: String(d?.phoneMasked || maskCustomerPhone(norm)),
        points: Math.max(0, Number(d?.points) || 0),
        depositBalance: Math.max(0, Number(d?.depositBalance) || 0),
        visitCount: Math.max(0, Math.floor(Number(d?.visitCount) || 0)),
        totalSpent: Math.max(0, Number(d?.totalSpent) || 0),
        recentPointHistory: Array.isArray(d?.recentPointHistory)
          ? (d.recentPointHistory as PublicMemberPointHistoryItem[])
          : [],
        updatedAtIso: String(d?.updatedAtIso || ''),
      };
      return { ok: true, found: true, member };
    }
  } catch (err) {
    console.warn('lookupCustomerMember Firestore warning:', safeSlug, err);
  }

  // 2. Fallback to same-browser local mirror (for instant offline/dev check)
  const local = loadLocalMemberMirror(safeSlug, memberKey);
  if (local) {
    return { ok: true, found: true, member: local };
  }

  return { ok: true, found: false };
}
