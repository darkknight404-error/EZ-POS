import {
  publishCsRoomStateFirestore,
  subscribeCsRoomFirestore,
} from './csFirestoreSync';

export type DualDisplayMode = 'idle' | 'ordering' | 'checkout' | 'paid';

export interface DualDisplayCartItem {
  lineId: string;
  name: string;
  variantName?: string;
  modifiersText?: string;
  qty: number;
  lineTotal: number;
  isFree?: boolean;
}

export interface DualDisplayPaymentRow {
  method: string;
  amount: number;
}

export interface DualDisplaySnapshot {
  mode: DualDisplayMode;
  updatedAt: string;
  outletName: string;
  outletLogo?: string;
  outletAddress: string;
  outletPhone: string;
  title: string;
  subtitle: string;
  promoText: string;
  showQrisOnCheckout: boolean;
  qrisImage: string;
  qrisMerchantName: string;
  bankInfo: string;
  currencyCode: string;
  orderNumber: string;
  orderType: string;
  customerName: string;
  tableName: string;
  items: DualDisplayCartItem[];
  subtotal: number;
  discountTotal: number;
  serviceAmount: number;
  taxAmount: number;
  total: number;
  itemCount: number;
  activeCheckoutMethod: string | null;
  activeCheckoutAmount: number;
  addedPayments: DualDisplayPaymentRow[];
  paidAmount: number;
  remainingAmount: number;
  changeAmount: number;
  paidOrderNumber: string;
  paidPaymentMethod: string;
}

const DUAL_DISPLAY_CHANNEL = 'ezpos-dual-display-v1';
const DUAL_DISPLAY_STORAGE_KEY = 'ezpos_dual_display_snapshot_v1';
export const DUAL_DISPLAY_AUTH_CODE = 'DISPLAY';

export function getDisplayWsRoomCode(roomCode?: string): string {
  const cleaned = (roomCode || 'DISP-EZ01')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '');
  if (!cleaned) return 'DISP-EZ01';
  return cleaned.startsWith('DISP-') ? cleaned : `DISP-${cleaned}`;
}

export function buildCustomerDisplayUrl(roomCode?: string): string {
  if (typeof window === 'undefined') return '?display=customer';
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('display', 'customer');
  url.searchParams.set('room', getDisplayWsRoomCode(roomCode));
  return url.toString();
}

export function broadcastDualDisplayLocal(snapshot: DualDisplaySnapshot): void {
  try {
    localStorage.setItem(DUAL_DISPLAY_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore storage quota errors
  }
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(DUAL_DISPLAY_CHANNEL);
      ch.postMessage({ type: 'snapshot', snapshot });
      ch.close();
    }
  } catch {
    // ignore BroadcastChannel errors on unsupported contexts
  }
}

export function loadDualDisplayLocal(): DualDisplaySnapshot | null {
  try {
    const raw = localStorage.getItem(DUAL_DISPLAY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DualDisplaySnapshot;
    if (parsed && typeof parsed === 'object' && parsed.mode) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function subscribeDualDisplayLocal(
  onSnapshot: (snapshot: DualDisplaySnapshot) => void
): () => void {
  let ch: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      ch = new BroadcastChannel(DUAL_DISPLAY_CHANNEL);
      ch.onmessage = (event) => {
        const data = event.data as { type?: string; snapshot?: DualDisplaySnapshot } | null;
        if (data?.type === 'snapshot' && data.snapshot) {
          onSnapshot(data.snapshot);
        }
      };
    }
  } catch {
    ch = null;
  }

  const onStorage = (e: StorageEvent) => {
    if (e.key === DUAL_DISPLAY_STORAGE_KEY && e.newValue) {
      try {
        const parsed = JSON.parse(e.newValue) as DualDisplaySnapshot;
        if (parsed?.mode) {
          onSnapshot(parsed);
        }
      } catch {
        // ignore parse errors
      }
    }
  };

  window.addEventListener('storage', onStorage);

  return () => {
    window.removeEventListener('storage', onStorage);
    try {
      ch?.close();
    } catch {
      // ignore close errors
    }
  };
}

export async function publishDualDisplayCloud(
  roomCode: string,
  clientId: string,
  snapshot: DualDisplaySnapshot
): Promise<{ ok: boolean; error?: string }> {
  const res = await publishCsRoomStateFirestore({
    roomCode: getDisplayWsRoomCode(roomCode),
    authCode: DUAL_DISPLAY_AUTH_CODE,
    clientId,
    deviceName: `${snapshot.outletName || 'EZ POS'} (Kasir)`,
    role: 'server',
    sharedState: snapshot as unknown as Record<string, unknown>,
  });
  return { ok: res.ok, error: res.error };
}

export function subscribeDualDisplayCloud(
  roomCode: string,
  onSnapshot: (snapshot: DualDisplaySnapshot) => void,
  onStatus?: (connected: boolean) => void
): () => void {
  return subscribeCsRoomFirestore({
    roomCode: getDisplayWsRoomCode(roomCode),
    authCode: DUAL_DISPLAY_AUTH_CODE,
    onData: (remote) => {
      onStatus?.(true);
      const data = remote.sharedState as unknown as DualDisplaySnapshot | null;
      if (data && typeof data === 'object' && data.mode) {
        onSnapshot(data);
      }
    },
    onMissing: () => {
      onStatus?.(false);
    },
    onError: () => {
      onStatus?.(false);
    },
  });
}
