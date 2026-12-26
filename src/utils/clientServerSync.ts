export type ClientServerMode = 'standalone' | 'server' | 'client';

export interface ClientServerConfig {
  mode: ClientServerMode;
  serverUrl: string;
  roomCode: string;
  authCode: string;
  deviceName: string;
}

export interface ClientServerPeer {
  clientId: string;
  deviceName: string;
  role: 'server' | 'client';
  connectedAt: string;
}

export interface ClientServerStatus {
  connectionState: 'standalone' | 'connecting' | 'reconnecting' | 'connected' | 'error';
  revision: number;
  peers: ClientServerPeer[];
  lastSyncedAt?: string | null;
  error?: string | null;
  clientId: string;
  transport?: 'ws' | 'cloud';
}

const CS_CONFIG_KEY = 'ezpos_client_server_config_v1';
const CS_TAB_CONFIG_KEY = 'ezpos_tab_client_server_config_v1';
const CS_TAB_CLIENT_ID_KEY = 'ezpos_tab_client_server_device_id_v1';

export function getDefaultServerOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return 'http://localhost:3000';
}

export function getOrCreateClientId(): string {
  try {
    const existing = sessionStorage.getItem(CS_TAB_CLIENT_ID_KEY);
    if (existing) return existing;
    const next = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    sessionStorage.setItem(CS_TAB_CLIENT_ID_KEY, next);
    return next;
  } catch {
    return `dev_${Math.random().toString(36).slice(2, 8)}`;
  }
}

export function normalizeRoomCode(code?: string): string {
  const clean = (code || 'EZPOS-01')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '');
  return clean || 'EZPOS-01';
}

export function normalizeAuthCode(code?: string): string {
  const clean = (code || '1234').trim().toUpperCase().replace(/\s+/g, '');
  return clean || '1234';
}

export function normalizeServerHttpUrl(url?: string): string {
  const fallback = getDefaultServerOrigin();
  const raw = (url || fallback).trim();
  if (!raw) return fallback;
  const withProto = /^https?:\/\//i.test(raw) ? raw : `http://${raw}`;
  return withProto.replace(/\/+$/, '');
}

export function toWebSocketUrl(httpUrl: string, roomCode?: string): string {
  const base = normalizeServerHttpUrl(httpUrl);
  const wsBase = base.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:');
  return roomCode
    ? `${wsBase}/ws?room=${encodeURIComponent(normalizeRoomCode(roomCode))}`
    : `${wsBase}/ws`;
}

export function generatePairingAuthCode(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

function normalizeParsedConfig(
  parsed: Partial<ClientServerConfig>,
  defaults: ClientServerConfig
): ClientServerConfig {
  return {
    mode:
      parsed.mode === 'server' || parsed.mode === 'client' ? parsed.mode : 'standalone',
    serverUrl: normalizeServerHttpUrl(parsed.serverUrl || defaults.serverUrl),
    roomCode: normalizeRoomCode(parsed.roomCode || defaults.roomCode),
    authCode: normalizeAuthCode(parsed.authCode || defaults.authCode),
    deviceName: (parsed.deviceName || defaults.deviceName).trim() || 'Kasir Utama',
  };
}

export function loadClientServerConfig(): ClientServerConfig {
  const defaults: ClientServerConfig = {
    mode: 'standalone',
    serverUrl: getDefaultServerOrigin(),
    roomCode: 'EZPOS-01',
    authCode: '1234',
    deviceName: 'Kasir Utama',
  };
  try {
    // 1. Jika tab ini punya konfigurasi aktif di sessionStorage, selalu prioritaskan
    //    agar tab lain (misal tab Client) tidak menimpa mode Standalone/Server di tab ini.
    const tabRaw = sessionStorage.getItem(CS_TAB_CONFIG_KEY);
    if (tabRaw) {
      return normalizeParsedConfig(JSON.parse(tabRaw) as Partial<ClientServerConfig>, defaults);
    }

    // 2. Jika tab baru dibuka lewat link ?mode=client, mulai sebagai standalone dulu
    //    sampai auto-join memvalidasi pairing ke room client.
    if (typeof window !== 'undefined' && window.location?.search) {
      const urlParsed = parseClientJoinUrl(window.location.href);
      if (urlParsed?.mode === 'client') {
        sessionStorage.setItem(CS_TAB_CONFIG_KEY, JSON.stringify(defaults));
        return defaults;
      }
    }

    const globalRaw = localStorage.getItem(CS_CONFIG_KEY);
    if (!globalRaw) {
      sessionStorage.setItem(CS_TAB_CONFIG_KEY, JSON.stringify(defaults));
      return defaults;
    }
    const resolved = normalizeParsedConfig(
      JSON.parse(globalRaw) as Partial<ClientServerConfig>,
      defaults
    );
    sessionStorage.setItem(CS_TAB_CONFIG_KEY, JSON.stringify(resolved));
    return resolved;
  } catch {
    return defaults;
  }
}

export function saveClientServerConfig(cfg: ClientServerConfig): void {
  try {
    sessionStorage.setItem(CS_TAB_CONFIG_KEY, JSON.stringify(cfg));
    localStorage.setItem(CS_CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage errors
  }
}

export function buildClientJoinLink(cfg: ClientServerConfig): string {
  const origin = getDefaultServerOrigin();
  const url = new URL(origin);
  const normalizedTarget = normalizeServerHttpUrl(cfg.serverUrl);
  url.searchParams.set('mode', 'client');
  if (normalizedTarget !== normalizeServerHttpUrl(origin)) {
    url.searchParams.set('server', normalizedTarget);
  }
  url.searchParams.set('room', normalizeRoomCode(cfg.roomCode));
  url.searchParams.set('auth', normalizeAuthCode(cfg.authCode));
  return url.toString();
}

export function parseClientJoinUrl(rawUrl: string): {
  mode: 'client' | 'server';
  serverUrl: string;
  roomCode: string;
  authCode: string;
  deviceName?: string;
} | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      const room = typeof obj.roomCode === 'string' ? obj.roomCode : typeof obj.room === 'string' ? obj.room : undefined;
      const auth = typeof obj.authCode === 'string' ? obj.authCode : typeof obj.auth === 'string' ? obj.auth : undefined;
      const server = typeof obj.serverUrl === 'string' ? obj.serverUrl : typeof obj.server === 'string' ? obj.server : undefined;
      if (room || auth || server) {
        return {
          mode: obj.mode === 'server' ? 'server' : 'client',
          serverUrl: server ? normalizeServerHttpUrl(server) : getDefaultServerOrigin(),
          roomCode: room ? normalizeRoomCode(room) : 'EZPOS-01',
          authCode: auth ? normalizeAuthCode(auth) : '1234',
          deviceName: typeof obj.deviceName === 'string' ? obj.deviceName : undefined,
        };
      }
    } catch {
      // fall through to URL parsing
    }
  }

  try {
    const candidate = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : trimmed.startsWith('?')
      ? `https://dummy.local/${trimmed}`
      : trimmed.includes('=')
      ? `https://dummy.local/?${trimmed.replace(/^\/+/, '')}`
      : trimmed;
    const u = new URL(candidate);
    const room =
      u.searchParams.get('room') ||
      u.searchParams.get('csRoom') ||
      u.searchParams.get('roomCode');
    const auth =
      u.searchParams.get('auth') ||
      u.searchParams.get('csAuth') ||
      u.searchParams.get('authCode');
    const server =
      u.searchParams.get('server') ||
      u.searchParams.get('csServer') ||
      u.searchParams.get('serverUrl');
    const mode = u.searchParams.get('mode') || u.searchParams.get('csMode');
    if (!room && !server && !auth && mode !== 'client') return null;
    return {
      mode: mode === 'server' ? 'server' : 'client',
      serverUrl: server ? normalizeServerHttpUrl(server) : getDefaultServerOrigin(),
      roomCode: room ? normalizeRoomCode(room) : 'EZPOS-01',
      authCode: auth ? normalizeAuthCode(auth) : '1234',
      deviceName: u.searchParams.get('device') || undefined,
    };
  } catch {
    return null;
  }
}

export function isLikelyStaticCloudHost(serverUrl?: string): boolean {
  const raw = (serverUrl || getDefaultServerOrigin()).trim().toLowerCase();
  try {
    const withProto = /^https?:\/\//i.test(raw) ? raw : `http://${raw}`;
    const host = new URL(withProto).hostname;
    return (
      host.endsWith('.vercel.app') ||
      host.endsWith('.netlify.app') ||
      host.endsWith('.pages.dev') ||
      host.endsWith('.web.app') ||
      host.endsWith('.firebaseapp.com') ||
      host.endsWith('.github.io')
    );
  } catch {
    return false;
  }
}

export async function testClientServerHealth(
  serverUrl: string
): Promise<{ ok: boolean; message: string; isStaticHost?: boolean }> {
  const base = normalizeServerHttpUrl(serverUrl);
  try {
    const res = await fetch(`${base}/api/cs/health`, { method: 'GET' });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (res.status === 404 || res.status === 405 || !contentType.includes('application/json')) {
      return {
        ok: false,
        isStaticHost: true,
        message:
          'Hosting ini tidak menjalankan server LAN lokal. Gunakan Google Cloud Sync (Firebase) dengan Akun Google yang sama untuk multi-perangkat.',
      };
    }
    if (!res.ok) {
      return { ok: false, message: `Server merespons HTTP ${res.status}.` };
    }
    const json = (await res.json()) as { ok?: boolean; rooms?: number };
    return {
      ok: Boolean(json.ok),
      message: json.ok
        ? `Server aktif & siap (${json.rooms ?? 0} room sinkronisasi).`
        : 'Server tidak merespons dengan benar.',
    };
  } catch (err) {
    if (isLikelyStaticCloudHost(base)) {
      return {
        ok: false,
        isStaticHost: true,
        message:
          'Hosting ini tidak menjalankan server LAN lokal. Gunakan Google Cloud Sync (Firebase) dengan Akun Google yang sama untuk multi-perangkat.',
      };
    }
    return {
      ok: false,
      message: `Gagal terhubung ke ${base}: ${(err as Error)?.message || 'Network error'}`,
    };
  }
}

export async function pairClientWithServer(params: {
  serverUrl: string;
  roomCode?: string;
  authCode: string;
  deviceName?: string;
}): Promise<{
  ok: boolean;
  message: string;
  roomCode?: string;
  revision?: number;
  sharedState?: unknown;
  peers?: ClientServerPeer[];
  isStaticHost?: boolean;
}> {
  const base = normalizeServerHttpUrl(params.serverUrl);
  const room = normalizeRoomCode(params.roomCode);
  try {
    const res = await fetch(`${base}/api/cs/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomCode: room,
        authCode: normalizeAuthCode(params.authCode),
        deviceName: params.deviceName || 'Client',
      }),
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (res.status === 404 || res.status === 405 || !contentType.includes('application/json')) {
      return {
        ok: false,
        isStaticHost: true,
        message:
          'Hosting statis (seperti Vercel) tidak menjalankan server LAN lokal. Masuk dengan Akun Google yang sama di menu Pengaturan → Integrasi untuk sinkronisasi multi-perangkat Cloud, atau masukkan IP server LAN lokal.',
      };
    }
    const json = (await res.json()) as {
      ok?: boolean;
      message?: string;
      roomCode?: string;
      revision?: number;
      sharedState?: unknown;
      state?: unknown;
      peers?: ClientServerPeer[];
    };
    if (!res.ok || !json.ok) {
      return {
        ok: false,
        message: json.message || 'Kode Room atau Kode Autentikasi tidak cocok.',
      };
    }
    return {
      ok: true,
      message: json.message || 'Berhasil pairing dengan Server.',
      roomCode: json.roomCode || room,
      revision: json.revision,
      sharedState: json.sharedState ?? json.state,
      peers: json.peers || [],
    };
  } catch (err) {
    return {
      ok: false,
      isStaticHost: isLikelyStaticCloudHost(base),
      message: isLikelyStaticCloudHost(base)
        ? 'Hosting statis (seperti Vercel) tidak menjalankan server LAN lokal. Masuk dengan Akun Google yang sama untuk sinkronisasi multi-perangkat Cloud.'
        : `Gagal menghubungi Server: ${(err as Error)?.message || 'Network error'}`,
    };
  }
}

export async function fetchServerRoomSnapshot(
  serverUrl: string,
  roomCode: string,
  authCode?: string
): Promise<{
  ok: boolean;
  roomCode?: string;
  revision?: number;
  sharedState?: unknown;
  peers?: ClientServerPeer[];
  message?: string;
}> {
  const base = normalizeServerHttpUrl(serverUrl);
  const room = normalizeRoomCode(roomCode);
  const authQuery = authCode
    ? `?authCode=${encodeURIComponent(normalizeAuthCode(authCode))}`
    : '';
  try {
    const res = await fetch(`${base}/api/cs/room/${encodeURIComponent(room)}${authQuery}`);
    const json = (await res.json()) as {
      ok?: boolean;
      roomCode?: string;
      revision?: number;
      sharedState?: unknown;
      state?: unknown;
      peers?: ClientServerPeer[];
      message?: string;
    };
    if (!res.ok || !json.ok) {
      return { ok: false, message: json.message || 'Gagal mengambil data room.' };
    }
    return {
      ok: true,
      roomCode: json.roomCode || room,
      revision: json.revision,
      sharedState: json.sharedState ?? json.state,
      peers: json.peers || [],
    };
  } catch (err) {
    return { ok: false, message: (err as Error)?.message || 'Network error' };
  }
}

export async function pushRoomStateHttp(
  serverUrl: string,
  roomCode: string,
  clientId: string,
  sharedState: unknown,
  authCode?: string,
  role?: 'server' | 'client'
): Promise<{ ok: boolean; revision?: number }> {
  const base = normalizeServerHttpUrl(serverUrl);
  const room = encodeURIComponent(normalizeRoomCode(roomCode));
  try {
    const res = await fetch(`${base}/api/cs/room/${room}/state`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        authCode: authCode ? normalizeAuthCode(authCode) : undefined,
        role,
        clientId,
        sharedState,
      }),
    });
    if (!res.ok) return { ok: false };
    const json = (await res.json()) as { ok?: boolean; revision?: number };
    return { ok: Boolean(json.ok), revision: json.revision };
  } catch {
    return { ok: false };
  }
}
