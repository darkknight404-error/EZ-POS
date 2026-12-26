import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  ClientServerPeer,
  normalizeAuthCode,
  normalizeRoomCode,
} from './clientServerSync';

const MAX_ROOM_JSON_BYTES = 750_000;
const MAX_INLINE_IMAGE_LEN = 80_000;
const MAX_PEERS_IN_MAP = 24;
const PEER_STALE_MS = 10 * 60 * 1000;

export interface CsRoomRemoteSnapshot {
  roomKey: string;
  roomCode: string;
  revision: number;
  senderClientId: string;
  sharedState: Record<string, unknown>;
  peers: ClientServerPeer[];
  updatedAtIso: string;
}

/**
 * Deterministic pure-JS 128-bit digest (works identically in HTTPS, HTTP LAN, Safari & Chrome).
 */
function deterministicHex16(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  let h3 = 0x9e3779b9 ^ input.length;
  let h4 = 0x85ebca6b ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
    h3 = Math.imul(h3 ^ (ch + i), 2246822507);
    h4 = Math.imul(h4 ^ (ch * 31), 3266489909);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  h3 = Math.imul(h3 ^ (h3 >>> 16), 2246822507) ^ Math.imul(h4 ^ (h4 >>> 13), 3266489909);
  h4 = Math.imul(h4 ^ (h4 >>> 16), 2246822507) ^ Math.imul(h3 ^ (h3 >>> 13), 3266489909);
  return (
    (h1 >>> 0).toString(16).padStart(8, '0') +
    (h2 >>> 0).toString(16).padStart(8, '0') +
    (h3 >>> 0).toString(16).padStart(8, '0') +
    (h4 >>> 0).toString(16).padStart(8, '0')
  ).slice(0, 20);
}

export function buildFirestoreRoomKey(roomCode: string, authCode: string): string {
  const room = normalizeRoomCode(roomCode);
  const auth = normalizeAuthCode(authCode);
  const safeRoom = room.replace(/[^A-Z0-9_-]/g, '').slice(0, 40) || 'EZPOS01';
  const digest = deterministicHex16(`ezpos_cs_v1|${room}|${auth}`);
  return `rm_${safeRoom}_${digest}`;
}

function sanitizeNode(value: unknown, stripAllDataImages: boolean, insideArray: boolean): unknown {
  if (value === undefined) return null;
  if (value === null) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    if (value.startsWith('data:image/')) {
      if (stripAllDataImages || value.length > MAX_INLINE_IMAGE_LEN) return '';
    }
    return value;
  }
  if (typeof value === 'function') return null;
  if (Array.isArray(value)) {
    const cleaned = value
      .filter((item) => item !== undefined && typeof item !== 'function')
      .map((item) => sanitizeNode(item, stripAllDataImages, true));
    // Firestore forbids directly nested arrays; collapse inner arrays into safe map wrapper
    if (insideArray) {
      return { _list: cleaned.map((v) => (Array.isArray(v) ? String(v) : v)) };
    }
    return cleaned;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined || typeof v === 'function') continue;
      out[k] = sanitizeNode(v, stripAllDataImages, false);
    }
    return out;
  }
  return null;
}

export function sanitizeSharedStateForRoom(raw: Record<string, unknown>): Record<string, unknown> {
  const trimmed: Record<string, unknown> = { ...raw };

  // Prioritize ALL open orders so active bills are never lost when trimming history for relay size
  if (Array.isArray(trimmed.orders)) {
    const allOrders = trimmed.orders as Array<Record<string, unknown>>;
    const openOrders = allOrders.filter((o) => o?.status === 'open');
    const closedOrders = allOrders.filter((o) => o?.status !== 'open').slice(0, 100);
    trimmed.orders = [...openOrders, ...closedOrders];
  }
  if (Array.isArray(trimmed.logs)) {
    trimmed.logs = (trimmed.logs as unknown[]).slice(0, 80);
  }
  if (Array.isArray(trimmed.tenantPrintJobs)) {
    trimmed.tenantPrintJobs = (trimmed.tenantPrintJobs as unknown[]).slice(0, 50);
  }
  if (Array.isArray(trimmed.approvalRequests)) {
    trimmed.approvalRequests = (trimmed.approvalRequests as unknown[]).slice(0, 50);
  }
  if (Array.isArray(trimmed.depositTransactions)) {
    trimmed.depositTransactions = (trimmed.depositTransactions as unknown[]).slice(0, 80);
  }
  if (Array.isArray(trimmed.pointTransactions)) {
    trimmed.pointTransactions = (trimmed.pointTransactions as unknown[]).slice(0, 80);
  }

  let safe = sanitizeNode(trimmed, false, false) as Record<string, unknown>;
  try {
    const size = JSON.stringify(safe).length;
    if (size > MAX_ROOM_JSON_BYTES) {
      safe = sanitizeNode(trimmed, true, false) as Record<string, unknown>;
    }
    // Second safety trim if still large (e.g. huge order history)
    if (JSON.stringify(safe).length > MAX_ROOM_JSON_BYTES && Array.isArray(safe.orders)) {
      const allOrders = safe.orders as Array<Record<string, unknown>>;
      const openOnly = allOrders.filter((o) => o?.status === 'open');
      const recentClosed = allOrders.filter((o) => o?.status !== 'open').slice(0, 30);
      safe = {
        ...safe,
        orders: [...openOnly, ...recentClosed],
        logs: Array.isArray(safe.logs) ? safe.logs.slice(0, 20) : [],
      };
    }
  } catch {
    // fallback keep safe
  }
  return safe;
}

function peersMapToList(rawPeers: unknown): ClientServerPeer[] {
  if (!rawPeers || typeof rawPeers !== 'object') return [];
  const now = Date.now();
  return Object.values(rawPeers as Record<string, unknown>)
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((p) => ({
      clientId: String(p.clientId || ''),
      deviceName: String(p.deviceName || 'Perangkat'),
      role: p.role === 'server' ? ('server' as const) : ('client' as const),
      connectedAt: String(p.connectedAt || new Date().toISOString()),
    }))
    .filter((p) => {
      if (!p.clientId) return false;
      const ts = new Date(p.connectedAt).getTime();
      return Number.isNaN(ts) || now - ts <= PEER_STALE_MS * 6;
    });
}

function mergePeerMap(
  existingPeers: unknown,
  selfPeer: { clientId: string; deviceName: string; role: 'server' | 'client' }
): Record<string, ClientServerPeer> {
  const now = Date.now();
  const next: Record<string, ClientServerPeer> = {};
  if (existingPeers && typeof existingPeers === 'object') {
    const entries = Object.entries(existingPeers as Record<string, unknown>)
      .filter(([, val]) => val && typeof val === 'object')
      .map(([k, val]) => {
        const p = val as Record<string, unknown>;
        return [
          k.slice(0, 64),
          {
            clientId: String(p.clientId || k),
            deviceName: String(p.deviceName || 'Perangkat').slice(0, 80),
            role: p.role === 'server' ? ('server' as const) : ('client' as const),
            connectedAt: String(p.connectedAt || new Date().toISOString()),
          },
        ] as const;
      })
      .filter(([, p]) => {
        const ts = new Date(p.connectedAt).getTime();
        return Number.isNaN(ts) || now - ts <= PEER_STALE_MS * 6;
      })
      .slice(0, MAX_PEERS_IN_MAP - 1);

    for (const [k, p] of entries) {
      next[k] = p;
    }
  }
  const safeSelfKey = selfPeer.clientId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'self';
  next[safeSelfKey] = {
    clientId: selfPeer.clientId.slice(0, 128),
    deviceName: (selfPeer.deviceName || 'Perangkat POS').slice(0, 80),
    role: selfPeer.role,
    connectedAt: new Date().toISOString(),
  };
  return next;
}

export async function publishCsRoomStateFirestore(params: {
  roomCode: string;
  authCode: string;
  clientId: string;
  deviceName: string;
  role: 'server' | 'client';
  sharedState: Record<string, unknown>;
}): Promise<{ ok: boolean; revision?: number; peers?: ClientServerPeer[]; error?: string }> {
  const room = normalizeRoomCode(params.roomCode);
  const roomKey = buildFirestoreRoomKey(room, params.authCode);
  const ref = doc(db, 'cs_rooms', roomKey);
  const cleanState = sanitizeSharedStateForRoom(params.sharedState);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const peersMap = mergePeerMap({}, {
        clientId: params.clientId,
        deviceName: params.deviceName,
        role: params.role,
      });
      await setDoc(ref, {
        roomKey,
        roomCode: room,
        revision: 1,
        senderClientId: params.clientId.slice(0, 128),
        sharedState: cleanState,
        peers: peersMap,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return { ok: true, revision: 1, peers: peersMapToList(peersMap) };
    }

    const cur = snap.data() as Record<string, unknown>;
    const nextRev = (typeof cur.revision === 'number' ? cur.revision : 0) + 1;
    const peersMap = mergePeerMap(cur.peers, {
      clientId: params.clientId,
      deviceName: params.deviceName,
      role: params.role,
    });
    await updateDoc(ref, {
      revision: nextRev,
      senderClientId: params.clientId.slice(0, 128),
      sharedState: cleanState,
      peers: peersMap,
      updatedAt: serverTimestamp(),
    });
    return { ok: true, revision: nextRev, peers: peersMapToList(peersMap) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal menyinkronkan room ke Cloud.',
    };
  }
}

export async function pairCsRoomFirestore(params: {
  roomCode: string;
  authCode: string;
  clientId: string;
  deviceName?: string;
}): Promise<{
  ok: boolean;
  message: string;
  roomCode?: string;
  revision?: number;
  sharedState?: Record<string, unknown>;
  peers?: ClientServerPeer[];
}> {
  const room = normalizeRoomCode(params.roomCode);
  const roomKey = buildFirestoreRoomKey(room, params.authCode);
  const ref = doc(db, 'cs_rooms', roomKey);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      return {
        ok: false,
        message:
          'Room tidak ditemukan atau Kode Autentikasi salah. Pastikan perangkat kasir utama sudah mengaktifkan Mode Server dengan Kode Room & Kode Autentikasi yang sama.',
      };
    }

    const data = snap.data() as Record<string, unknown>;
    const peersMap = mergePeerMap(data.peers, {
      clientId: params.clientId,
      deviceName: params.deviceName || 'Perangkat Client',
      role: 'client',
    });

    try {
      await updateDoc(ref, {
        peers: peersMap,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Tetap izinkan masuk meski update presence gagal sesaat
    }

    return {
      ok: true,
      message: `Berhasil terhubung ke Server Room ${room} (Cloud).`,
      roomCode: typeof data.roomCode === 'string' ? data.roomCode : room,
      revision: typeof data.revision === 'number' ? data.revision : 1,
      sharedState:
        data.sharedState && typeof data.sharedState === 'object'
          ? (data.sharedState as Record<string, unknown>)
          : undefined,
      peers: peersMapToList(peersMap),
    };
  } catch (err) {
    return {
      ok: false,
      message: `Gagal menghubungi Cloud Room: ${(err as Error)?.message || 'Koneksi bermasalah'}`,
    };
  }
}

export async function fetchCsRoomFirestore(params: {
  roomCode: string;
  authCode: string;
}): Promise<{
  ok: boolean;
  roomCode?: string;
  revision?: number;
  sharedState?: Record<string, unknown>;
  peers?: ClientServerPeer[];
  message?: string;
}> {
  const room = normalizeRoomCode(params.roomCode);
  const roomKey = buildFirestoreRoomKey(room, params.authCode);
  const ref = doc(db, 'cs_rooms', roomKey);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      return {
        ok: false,
        message:
          'Room belum aktif di Cloud. Aktifkan Mode Server di perangkat kasir utama terlebih dahulu.',
      };
    }
    const data = snap.data() as Record<string, unknown>;
    return {
      ok: true,
      roomCode: typeof data.roomCode === 'string' ? data.roomCode : room,
      revision: typeof data.revision === 'number' ? data.revision : 1,
      sharedState:
        data.sharedState && typeof data.sharedState === 'object'
          ? (data.sharedState as Record<string, unknown>)
          : undefined,
      peers: peersMapToList(data.peers),
    };
  } catch (err) {
    return {
      ok: false,
      message: (err as Error)?.message || 'Gagal mengambil data room dari Cloud.',
    };
  }
}

export function subscribeCsRoomFirestore(params: {
  roomCode: string;
  authCode: string;
  onData: (snapshot: CsRoomRemoteSnapshot) => void;
  onMissing?: () => void;
  onError?: (err: Error) => void;
}): () => void {
  const room = normalizeRoomCode(params.roomCode);
  const roomKey = buildFirestoreRoomKey(room, params.authCode);
  const ref = doc(db, 'cs_rooms', roomKey);

  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        params.onMissing?.();
        return;
      }
      const data = snap.data() as Record<string, unknown>;
      params.onData({
        roomKey,
        roomCode: typeof data.roomCode === 'string' ? data.roomCode : room,
        revision: typeof data.revision === 'number' ? data.revision : 0,
        senderClientId: String(data.senderClientId || ''),
        sharedState:
          data.sharedState && typeof data.sharedState === 'object'
            ? (data.sharedState as Record<string, unknown>)
            : {},
        peers: peersMapToList(data.peers),
        updatedAtIso: new Date().toISOString(),
      });
    },
    (err) => {
      params.onError?.(err instanceof Error ? err : new Error(String(err)));
    }
  );
}
