import { Order, POSSettings, Product, KdsStation } from '../types/pos';
import {
  publishCsRoomStateFirestore,
  subscribeCsRoomFirestore,
} from './csFirestoreSync';

export const KDS_AUTH_CODE = 'KDSDISPLAY';
const KDS_ORDERS_CHANNEL = 'ezpos-kds-orders-v1';
const KDS_ACK_CHANNEL = 'ezpos-kds-ack-v1';
const KDS_ORDERS_STORAGE_KEY = 'ezpos_kds_orders_snapshot_v1';
const KDS_ACK_STORAGE_KEY = 'ezpos_kds_ack_state_v1';

export const DEFAULT_KDS_STATIONS: KdsStation[] = [
  { id: 'kds_dapur', name: 'Dapur Utama', active: true },
  { id: 'kds_bar', name: 'Bar / Minuman', active: true },
];

export interface KdsOrderItem {
  key: string; // `${orderId}::${lineId}`
  lineId: string;
  productId: string;
  name: string;
  variantName?: string;
  modifiersText?: string;
  note?: string;
  qty: number;
  stationIds: string[]; // empty means visible on all stations
}

export interface KdsOrderTicket {
  orderId: string;
  orderNumber: string;
  queueNumber?: number;
  orderType: string;
  tableName?: string;
  customerName: string;
  note?: string;
  createdAt: string;
  orderStatus: 'open' | 'paid';
  items: KdsOrderItem[];
}

export interface KdsOrdersSnapshot {
  roomCode: string;
  outletName: string;
  stations: KdsStation[];
  soundEnabled: boolean;
  updatedAt: string;
  tickets: KdsOrderTicket[];
}

export interface KdsAckState {
  updatedAt: string;
  /** `${orderId}::${lineId}` -> ISO timestamp when marked ready */
  itemDone: Record<string, string>;
  /** `${orderId}` -> ISO timestamp when whole ticket marked done */
  ticketDone: Record<string, string>;
}

export function getKdsRoomCode(roomCode?: string): string {
  const cleaned = (roomCode || 'KDS-EZ01')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '');
  if (!cleaned) return 'KDS-EZ01';
  return cleaned.startsWith('KDS-') ? cleaned : `KDS-${cleaned}`;
}

export function getKdsAckRoomCode(roomCode?: string): string {
  return `${getKdsRoomCode(roomCode)}_ACK`;
}

export function getKdsStations(settings: POSSettings): KdsStation[] {
  if (Array.isArray(settings.kdsStations) && settings.kdsStations.length > 0) {
    return settings.kdsStations;
  }
  return DEFAULT_KDS_STATIONS;
}

export function buildKdsUrl(roomCode?: string, stationId = 'all'): string {
  if (typeof window === 'undefined') return '?display=kds';
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('display', 'kds');
  url.searchParams.set('room', getKdsRoomCode(roomCode));
  if (stationId && stationId !== 'all') {
    url.searchParams.set('station', stationId);
  }
  return url.toString();
}

export function buildKdsOrdersSnapshot(
  orders: Order[],
  products: Product[],
  settings: POSSettings
): KdsOrdersSnapshot {
  const stations = getKdsStations(settings).filter((s) => s.active);
  const productMap = new Map<string, Product>();
  for (const p of products) {
    productMap.set(p.id, p);
  }

  const now = Date.now();
  const maxPaidAgeMs = 3 * 60 * 60 * 1000; // keep paid orders visible for 3h so kitchen can confirm

  const tickets: KdsOrderTicket[] = [];
  for (const o of orders) {
    if (o.status === 'voided') continue;
    if (o.status === 'paid') {
      const ts = new Date(o.paidAt || o.createdAt).getTime();
      if (!Number.isNaN(ts) && now - ts > maxPaidAgeMs) continue;
    }

    const items: KdsOrderItem[] = [];
    for (const it of o.items) {
      const prod = productMap.get(it.productId);
      const assigned = prod?.kdsStationIds;
      // Explicitly opted out from KDS
      if (Array.isArray(assigned) && assigned.includes('none')) {
        continue;
      }
      const stationIds = Array.isArray(assigned)
        ? assigned.filter((id) => id && id !== 'none')
        : [];
      const modText =
        it.modifiers && it.modifiers.length > 0
          ? it.modifiers.map((m) => m.name).join(', ')
          : undefined;
      items.push({
        key: `${o.id}::${it.lineId}`,
        lineId: it.lineId,
        productId: it.productId,
        name: it.name,
        variantName: it.variantName,
        modifiersText: modText,
        note: it.note,
        qty: it.qty,
        stationIds,
      });
    }

    if (items.length === 0) continue;

    tickets.push({
      orderId: o.id,
      orderNumber: o.orderNumber,
      queueNumber: o.queueNumber,
      orderType: o.orderType,
      tableName: o.tableName,
      customerName: o.customerName?.trim() || '-',
      note: o.notes,
      createdAt: o.createdAt,
      orderStatus: o.status === 'paid' ? 'paid' : 'open',
      items,
    });
  }

  tickets.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  return {
    roomCode: getKdsRoomCode(settings.kdsRoomCode),
    outletName: settings.outletName || 'EZ POS',
    stations,
    soundEnabled: settings.kdsSoundEnabled !== false,
    updatedAt: new Date().toISOString(),
    tickets: tickets.slice(0, 80),
  };
}

export function createEmptyKdsAck(): KdsAckState {
  return {
    updatedAt: new Date().toISOString(),
    itemDone: {},
    ticketDone: {},
  };
}

export function broadcastKdsOrdersLocal(snapshot: KdsOrdersSnapshot): void {
  try {
    localStorage.setItem(KDS_ORDERS_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore
  }
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(KDS_ORDERS_CHANNEL);
      ch.postMessage({ type: 'kds_orders', snapshot });
      ch.close();
    }
  } catch {
    // ignore
  }
}

export function loadKdsOrdersLocal(): KdsOrdersSnapshot | null {
  try {
    const raw = localStorage.getItem(KDS_ORDERS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as KdsOrdersSnapshot;
    if (parsed && Array.isArray(parsed.tickets)) return parsed;
    return null;
  } catch {
    return null;
  }
}

export function subscribeKdsOrdersLocal(
  onSnapshot: (snapshot: KdsOrdersSnapshot) => void
): () => void {
  let ch: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      ch = new BroadcastChannel(KDS_ORDERS_CHANNEL);
      ch.onmessage = (event) => {
        const data = event.data as { type?: string; snapshot?: KdsOrdersSnapshot } | null;
        if (data?.type === 'kds_orders' && data.snapshot) {
          onSnapshot(data.snapshot);
        }
      };
    }
  } catch {
    ch = null;
  }

  const onStorage = (e: StorageEvent) => {
    if (e.key === KDS_ORDERS_STORAGE_KEY && e.newValue) {
      try {
        const parsed = JSON.parse(e.newValue) as KdsOrdersSnapshot;
        if (parsed && Array.isArray(parsed.tickets)) onSnapshot(parsed);
      } catch {
        // ignore
      }
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener('storage', onStorage);
    try {
      ch?.close();
    } catch {
      // ignore
    }
  };
}

export function broadcastKdsAckLocal(ack: KdsAckState): void {
  try {
    localStorage.setItem(KDS_ACK_STORAGE_KEY, JSON.stringify(ack));
  } catch {
    // ignore
  }
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(KDS_ACK_CHANNEL);
      ch.postMessage({ type: 'kds_ack', ack });
      ch.close();
    }
  } catch {
    // ignore
  }
}

export function loadKdsAckLocal(): KdsAckState {
  try {
    const raw = localStorage.getItem(KDS_ACK_STORAGE_KEY);
    if (!raw) return createEmptyKdsAck();
    const parsed = JSON.parse(raw) as KdsAckState;
    if (parsed && typeof parsed === 'object') {
      return {
        updatedAt: parsed.updatedAt || new Date().toISOString(),
        itemDone: parsed.itemDone && typeof parsed.itemDone === 'object' ? parsed.itemDone : {},
        ticketDone: parsed.ticketDone && typeof parsed.ticketDone === 'object' ? parsed.ticketDone : {},
      };
    }
  } catch {
    // ignore
  }
  return createEmptyKdsAck();
}

export function subscribeKdsAckLocal(onAck: (ack: KdsAckState) => void): () => void {
  let ch: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      ch = new BroadcastChannel(KDS_ACK_CHANNEL);
      ch.onmessage = (event) => {
        const data = event.data as { type?: string; ack?: KdsAckState } | null;
        if (data?.type === 'kds_ack' && data.ack) onAck(data.ack);
      };
    }
  } catch {
    ch = null;
  }

  const onStorage = (e: StorageEvent) => {
    if (e.key === KDS_ACK_STORAGE_KEY && e.newValue) {
      try {
        const parsed = JSON.parse(e.newValue) as KdsAckState;
        if (parsed && typeof parsed === 'object') onAck(parsed);
      } catch {
        // ignore
      }
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener('storage', onStorage);
    try {
      ch?.close();
    } catch {
      // ignore
    }
  };
}

export async function publishKdsOrdersCloud(
  roomCode: string,
  clientId: string,
  snapshot: KdsOrdersSnapshot
): Promise<{ ok: boolean; error?: string }> {
  return publishCsRoomStateFirestore({
    roomCode: getKdsRoomCode(roomCode),
    authCode: KDS_AUTH_CODE,
    clientId,
    deviceName: `${snapshot.outletName} (POS)`,
    role: 'server',
    sharedState: snapshot as unknown as Record<string, unknown>,
  });
}

export function subscribeKdsOrdersCloud(
  roomCode: string,
  onSnapshot: (snapshot: KdsOrdersSnapshot) => void,
  onError?: (err: Error) => void
): () => void {
  return subscribeCsRoomFirestore({
    roomCode: getKdsRoomCode(roomCode),
    authCode: KDS_AUTH_CODE,
    onData: (remote) => {
      const s = remote.sharedState as unknown as KdsOrdersSnapshot;
      if (s && Array.isArray(s.tickets)) {
        onSnapshot(s);
      }
    },
    onError,
  });
}

export async function publishKdsAckCloud(
  roomCode: string,
  clientId: string,
  ack: KdsAckState
): Promise<{ ok: boolean; error?: string }> {
  // Trim very old ack entries (> 24h) to keep doc compact
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  const itemDone: Record<string, string> = {};
  for (const [k, v] of Object.entries(ack.itemDone)) {
    const ts = new Date(v).getTime();
    if (Number.isNaN(ts) || ts >= cutoff) itemDone[k] = v;
  }
  const ticketDone: Record<string, string> = {};
  for (const [k, v] of Object.entries(ack.ticketDone)) {
    const ts = new Date(v).getTime();
    if (Number.isNaN(ts) || ts >= cutoff) ticketDone[k] = v;
  }
  const cleanAck: KdsAckState = {
    updatedAt: new Date().toISOString(),
    itemDone,
    ticketDone,
  };
  return publishCsRoomStateFirestore({
    roomCode: getKdsAckRoomCode(roomCode),
    authCode: KDS_AUTH_CODE,
    clientId,
    deviceName: 'Kitchen Display (KDS)',
    role: 'client',
    sharedState: cleanAck as unknown as Record<string, unknown>,
  });
}

export function subscribeKdsAckCloud(
  roomCode: string,
  onAck: (ack: KdsAckState) => void,
  onError?: (err: Error) => void
): () => void {
  return subscribeCsRoomFirestore({
    roomCode: getKdsAckRoomCode(roomCode),
    authCode: KDS_AUTH_CODE,
    onData: (remote) => {
      const s = remote.sharedState as unknown as KdsAckState;
      if (s && typeof s === 'object') {
        onAck({
          updatedAt: s.updatedAt || new Date().toISOString(),
          itemDone: s.itemDone && typeof s.itemDone === 'object' ? s.itemDone : {},
          ticketDone: s.ticketDone && typeof s.ticketDone === 'object' ? s.ticketDone : {},
        });
      }
    },
    onError,
  });
}

export function playKdsChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = [587.33, 880]; // D5 -> A5 pleasant kitchen ding
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + idx * 0.14);
      gain.gain.setValueAtTime(0.001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.22, now + idx * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.42);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.45);
    });
  } catch {
    // ignore autoplay restriction
  }
}
