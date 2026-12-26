import express from 'express';
import fs from 'fs';
import http from 'http';
import net from 'net';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';

interface PeerInfo {
  clientId: string;
  deviceName: string;
  role: 'server' | 'client';
  connectedAt: string;
}

interface RoomData {
  roomCode: string;
  authCode: string;
  revision: number;
  sharedState: unknown | null;
  updatedAt: string;
  sockets: Map<WebSocket, PeerInfo>;
}

interface StorefrontOrderRecord {
  id: string;
  slug: string;
  createdAt: string;
  orderType: string;
  tableId?: string;
  tableName?: string;
  customerName: string;
  customerPhone?: string;
  notes?: string;
  items: unknown[];
  subtotal: number;
  serviceAmount: number;
  taxAmount: number;
  total: number;
  paymentChoice: 'QRIS' | 'Bayar di Kasir';
  source: 'web' | 'qr_table';
  status: 'menunggu_konfirmasi' | 'diterima' | 'selesai' | 'dibatalkan';
  posOrderNumber?: string;
  posQueueNumber?: number;
  posStatus?: string;
  spkStatus?: string;
  ackedByPos?: boolean;
}

interface StorefrontRecord {
  slug: string;
  ownerKey: string;
  enabled: boolean;
  updatedAt: string;
  payload: Record<string, unknown>;
  orders: StorefrontOrderRecord[];
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const rooms = new Map<string, RoomData>();
const storefronts = new Map<string, StorefrontRecord>();
const onlineOrderSubscribers = new Map<string, Set<WebSocket>>();
const STOREFRONT_PERSIST_PATH = path.join(os.tmpdir(), 'ezpos-online-storefronts.json');

function normalizeOutletSlug(raw?: string): string {
  const cleaned = (raw || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || 'toko-ezpos';
}

function loadStorefrontsFromDisk(): void {
  try {
    if (!fs.existsSync(STOREFRONT_PERSIST_PATH)) return;
    const raw = fs.readFileSync(STOREFRONT_PERSIST_PATH, 'utf8');
    if (!raw.trim()) return;
    const parsed = JSON.parse(raw) as Record<string, StorefrontRecord>;
    for (const [slug, rec] of Object.entries(parsed)) {
      if (rec && rec.slug && rec.ownerKey) {
        storefronts.set(slug, {
          ...rec,
          orders: Array.isArray(rec.orders) ? rec.orders : [],
        });
      }
    }
  } catch {
    // ignore corrupt/unavailable cache file
  }
}

let persistTimer: NodeJS.Timeout | null = null;
function schedulePersistStorefronts(): void {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    try {
      const obj: Record<string, StorefrontRecord> = {};
      for (const [slug, rec] of storefronts.entries()) {
        obj[slug] = {
          ...rec,
          orders: rec.orders.slice(0, 120),
        };
      }
      fs.writeFileSync(STOREFRONT_PERSIST_PATH, JSON.stringify(obj), 'utf8');
    } catch {
      // ignore write failure
    }
  }, 250);
}

loadStorefrontsFromDisk();

function suggestAvailableSlug(baseSlug: string): string {
  const cleanBase = normalizeOutletSlug(baseSlug);
  for (let i = 2; i <= 99; i++) {
    const candidate = `${cleanBase}-${i}`;
    if (!storefronts.has(candidate)) return candidate;
  }
  return `${cleanBase}-${Date.now().toString(36).slice(-4)}`;
}

function notifyOnlineOrderSubscribers(slug: string, payload: unknown): void {
  const subs = onlineOrderSubscribers.get(slug);
  if (!subs || subs.size === 0) return;
  const serialized = JSON.stringify(payload);
  for (const ws of subs) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(serialized);
    }
  }
}

function normalizeRoom(room?: string): string {
  return (room || 'EZPOS-01').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '') || 'EZPOS-01';
}

function normalizeAuth(auth?: string): string {
  return (auth || '1234').trim().toUpperCase().replace(/\s+/g, '') || '1234';
}

function getOrCreateRoom(roomCode: string, authCode = '1234'): RoomData {
  const key = normalizeRoom(roomCode);
  let room = rooms.get(key);
  if (!room) {
    room = {
      roomCode: key,
      authCode: normalizeAuth(authCode),
      revision: 0,
      sharedState: null,
      updatedAt: new Date().toISOString(),
      sockets: new Map(),
    };
    rooms.set(key, room);
  }
  return room;
}

function getPeersList(room: RoomData): PeerInfo[] {
  const deduped = new Map<string, PeerInfo>();
  for (const peer of room.sockets.values()) {
    deduped.set(peer.clientId, peer);
  }
  return Array.from(deduped.values());
}

function broadcastRoom(room: RoomData, payload: unknown, excludeSocket?: WebSocket): void {
  const msg = JSON.stringify(payload);
  for (const [sock] of room.sockets.entries()) {
    if (sock !== excludeSocket && sock.readyState === WebSocket.OPEN) {
      sock.send(msg);
    }
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  app.use((_req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    next();
  });

  app.get('/api/cs/health', (_req, res) => {
    res.json({
      ok: true,
      rooms: rooms.size,
      uptime: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/printers/scan', async (_req, res) => {
    try {
      const ifaces = os.networkInterfaces();
      const subnets = new Set<string>();
      for (const entries of Object.values(ifaces)) {
        for (const info of entries || []) {
          if (info.family === 'IPv4' && !info.internal && info.address) {
            const parts = info.address.split('.');
            if (parts.length === 4) {
              subnets.add(`${parts[0]}.${parts[1]}.${parts[2]}`);
            }
          }
        }
      }
      const subnetList = Array.from(subnets).slice(0, 2);
      const found: Array<{ ip: string; port: number; source: string }> = [];

      const checkPort = (ip: string, port: number, timeoutMs = 240): Promise<boolean> =>
        new Promise((resolve) => {
          const sock = new net.Socket();
          let settled = false;
          const finish = (ok: boolean) => {
            if (settled) return;
            settled = true;
            sock.destroy();
            resolve(ok);
          };
          sock.setTimeout(timeoutMs);
          sock.once('connect', () => finish(true));
          sock.once('timeout', () => finish(false));
          sock.once('error', () => finish(false));
          sock.connect(port, ip);
        });

      for (const prefix of subnetList) {
        const hosts: string[] = [];
        for (let i = 1; i <= 254; i++) hosts.push(`${prefix}.${i}`);
        const batchSize = 40;
        for (let i = 0; i < hosts.length; i += batchSize) {
          const slice = hosts.slice(i, i + batchSize);
          const results = await Promise.all(
            slice.map(async (ip) => ({ ip, ok: await checkPort(ip, 9100, 240) }))
          );
          for (const r of results) {
            if (r.ok) found.push({ ip: r.ip, port: 9100, source: 'Port 9100' });
          }
        }
      }

      res.json({
        ok: true,
        subnet: subnetList.map((s) => `${s}.0/24`).join(', ') || 'Tidak ada subnet lokal',
        printers: found,
      });
    } catch (err) {
      res.status(500).json({ ok: false, printers: [], message: String(err) });
    }
  });

  app.post('/api/cs/pair', (req, res) => {
    const roomCode = normalizeRoom(req.body?.roomCode);
    const authCode = normalizeAuth(req.body?.authCode);
    const room = rooms.get(roomCode);

    if (!room) {
      res.status(404).json({
        ok: false,
        message: `Room ${roomCode} belum aktif di Server. Pastikan perangkat Server sudah online.`,
      });
      return;
    }

    if (room.authCode !== authCode) {
      res.status(401).json({
        ok: false,
        message: 'Kode Autentikasi Client tidak sesuai dengan perangkat Server.',
      });
      return;
    }

    res.json({
      ok: true,
      roomCode: room.roomCode,
      message: `Terhubung ke Server Room ${roomCode}`,
      revision: room.revision,
      sharedState: room.sharedState,
      peers: getPeersList(room),
    });
  });

  app.get('/api/cs/room/:roomCode', (req, res) => {
    const roomCode = normalizeRoom(req.params.roomCode);
    const authQuery = req.query.authCode ? normalizeAuth(String(req.query.authCode)) : '';
    const room = rooms.get(roomCode);
    if (!room) {
      res.status(404).json({ ok: false, message: 'Room tidak ditemukan.' });
      return;
    }
    if (authQuery && room.authCode !== authQuery) {
      res.status(401).json({ ok: false, message: 'Kode Autentikasi salah.' });
      return;
    }
    res.json({
      ok: true,
      roomCode: room.roomCode,
      revision: room.revision,
      sharedState: room.sharedState,
      peers: getPeersList(room),
    });
  });

  app.post('/api/cs/room/:roomCode/state', (req, res) => {
    const roomCode = normalizeRoom(req.params.roomCode);
    const authCode = req.body?.authCode ? normalizeAuth(req.body.authCode) : '';
    const role = req.body?.role === 'server' ? 'server' : 'client';
    const clientId = String(req.body?.clientId || '');
    const room = getOrCreateRoom(roomCode, authCode || '1234');

    if (role === 'server' && authCode) {
      room.authCode = authCode;
    } else if (authCode && room.authCode !== authCode) {
      res.status(401).json({ ok: false, message: 'Kode Autentikasi salah.' });
      return;
    }

    room.revision += 1;
    room.sharedState = req.body?.sharedState ?? req.body?.state ?? room.sharedState;
    room.updatedAt = new Date().toISOString();

    broadcastRoom(room, {
      type: 'state:sync',
      revision: room.revision,
      sharedState: room.sharedState,
      senderClientId: clientId,
      updatedAt: room.updatedAt,
    });

    res.json({ ok: true, revision: room.revision });
  });

  // === Order Online Storefront & QR Table Ordering APIs ===
  app.get('/api/online-order/check-slug', (req, res) => {
    const slug = normalizeOutletSlug(String(req.query.slug || ''));
    const ownerKey = String(req.query.ownerKey || '').trim();
    const existing = storefronts.get(slug);

    if (!existing || !ownerKey || existing.ownerKey === ownerKey) {
      res.json({
        ok: true,
        slug,
        available: true,
        message: `Link /order-online/${slug} tersedia dan siap digunakan.`,
      });
      return;
    }

    const suggestion = suggestAvailableSlug(slug);
    res.json({
      ok: true,
      slug,
      available: false,
      suggestion,
      message: `Link /order-online/${slug} sudah dipakai oleh toko lain. Saran: /order-online/${suggestion}`,
    });
  });

  app.post('/api/online-order/storefront', (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const slug = normalizeOutletSlug(String(body.slug || body.outletName || ''));
    const ownerKey = String(body.ownerKey || '').trim();
    if (!ownerKey) {
      res.status(400).json({ ok: false, message: 'ownerKey outlet wajib disertakan.' });
      return;
    }

    const existing = storefronts.get(slug);
    if (existing && existing.ownerKey !== ownerKey) {
      const suggestion = suggestAvailableSlug(slug);
      res.status(409).json({
        ok: false,
        slug,
        suggestion,
        message: `Link /order-online/${slug} sudah terdaftar oleh outlet lain. Gunakan slug unik (misal: ${suggestion}).`,
      });
      return;
    }

    const sanitizedPayload: Record<string, unknown> = { ...body, slug };
    delete sanitizedPayload.ownerKey;

    const record: StorefrontRecord = {
      slug,
      ownerKey,
      enabled: body.enabled !== false,
      updatedAt: new Date().toISOString(),
      payload: sanitizedPayload,
      orders: existing?.orders || [],
    };
    storefronts.set(slug, record);
    schedulePersistStorefronts();

    res.json({ ok: true, slug, updatedAt: record.updatedAt });
  });

  app.get('/api/online-order/storefront/:slug', (req, res) => {
    const slug = normalizeOutletSlug(req.params.slug);
    const rec = storefronts.get(slug);
    if (!rec) {
      res.status(404).json({
        ok: false,
        notFound: true,
        message: `Toko /order-online/${slug} tidak ditemukan atau belum diaktifkan.`,
      });
      return;
    }
    if (!rec.enabled) {
      res.status(403).json({
        ok: false,
        disabled: true,
        message: 'Layanan Order Online untuk toko ini sedang ditutup sementara.',
      });
      return;
    }
    res.json({ ok: true, storefront: rec.payload });
  });

  app.post('/api/online-order/storefront/:slug/orders', (req, res) => {
    const slug = normalizeOutletSlug(req.params.slug);
    const rec = storefronts.get(slug);
    if (!rec) {
      res.status(404).json({ ok: false, message: 'Storefront toko tidak ditemukan.' });
      return;
    }
    if (!rec.enabled) {
      res.status(403).json({ ok: false, message: 'Order Online sedang ditutup oleh toko.' });
      return;
    }

    const body = (req.body || {}) as Partial<StorefrontOrderRecord>;
    if (!Array.isArray(body.items) || body.items.length === 0) {
      res.status(400).json({ ok: false, message: 'Keranjang pesanan kosong.' });
      return;
    }

    const orderId = String(
      body.id || `ol_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
    );
    const existingOrder = rec.orders.find((o) => o.id === orderId);
    if (existingOrder) {
      res.json({ ok: true, order: existingOrder });
      return;
    }

    const order: StorefrontOrderRecord = {
      id: orderId,
      slug,
      createdAt: body.createdAt || new Date().toISOString(),
      orderType: String(body.orderType || 'Take Away'),
      tableId: body.tableId ? String(body.tableId) : undefined,
      tableName: body.tableName ? String(body.tableName) : undefined,
      customerName: String(body.customerName || 'Pelanggan Online').trim() || 'Pelanggan Online',
      customerPhone: body.customerPhone ? String(body.customerPhone).trim() : undefined,
      notes: body.notes ? String(body.notes).trim() : undefined,
      items: body.items,
      subtotal: Number(body.subtotal) || 0,
      serviceAmount: Number(body.serviceAmount) || 0,
      taxAmount: Number(body.taxAmount) || 0,
      total: Number(body.total) || 0,
      paymentChoice: body.paymentChoice === 'QRIS' ? 'QRIS' : 'Bayar di Kasir',
      source: body.source === 'qr_table' ? 'qr_table' : 'web',
      status: 'menunggu_konfirmasi',
      ackedByPos: false,
    };

    rec.orders = [order, ...rec.orders].slice(0, 120);
    schedulePersistStorefronts();

    notifyOnlineOrderSubscribers(slug, {
      type: 'online:new_order',
      slug,
      order,
    });

    res.json({ ok: true, order });
  });

  app.get('/api/online-order/storefront/:slug/orders', (req, res) => {
    const slug = normalizeOutletSlug(req.params.slug);
    const ownerKey = String(req.query.ownerKey || '').trim();
    const rec = storefronts.get(slug);
    if (!rec) {
      res.json({ ok: true, orders: [] });
      return;
    }
    if (ownerKey && rec.ownerKey !== ownerKey) {
      res.status(401).json({ ok: false, message: 'Akses ditolak.' });
      return;
    }
    const pending = rec.orders.filter((o) => !o.ackedByPos);
    res.json({ ok: true, orders: pending });
  });

  app.post('/api/online-order/storefront/:slug/orders/ack', (req, res) => {
    const slug = normalizeOutletSlug(req.params.slug);
    const ownerKey = String(req.body?.ownerKey || '').trim();
    const orderIds = Array.isArray(req.body?.orderIds) ? (req.body.orderIds as string[]) : [];
    const rec = storefronts.get(slug);
    if (!rec || (ownerKey && rec.ownerKey !== ownerKey)) {
      res.status(404).json({ ok: false });
      return;
    }
    const idSet = new Set(orderIds);
    rec.orders = rec.orders.map((o) =>
      idSet.has(o.id)
        ? { ...o, ackedByPos: true, status: o.status === 'menunggu_konfirmasi' ? 'diterima' : o.status }
        : o
    );
    schedulePersistStorefronts();
    res.json({ ok: true });
  });

  app.post('/api/online-order/storefront/:slug/orders/:orderId/status', (req, res) => {
    const slug = normalizeOutletSlug(req.params.slug);
    const orderId = String(req.params.orderId || '');
    const ownerKey = String(req.body?.ownerKey || '').trim();
    const rec = storefronts.get(slug);
    if (!rec || (ownerKey && rec.ownerKey !== ownerKey)) {
      res.status(404).json({ ok: false });
      return;
    }
    rec.orders = rec.orders.map((o) =>
      o.id === orderId
        ? {
            ...o,
            ackedByPos: true,
            status: req.body?.status || o.status,
            posOrderNumber: req.body?.posOrderNumber || o.posOrderNumber,
            posQueueNumber: req.body?.posQueueNumber ?? o.posQueueNumber,
            posStatus: req.body?.posStatus || o.posStatus,
            spkStatus: req.body?.spkStatus || o.spkStatus,
          }
        : o
    );
    schedulePersistStorefronts();
    res.json({ ok: true });
  });

  app.get('/api/online-order/storefront/:slug/orders/:orderId', (req, res) => {
    const slug = normalizeOutletSlug(req.params.slug);
    const orderId = String(req.params.orderId || '');
    const rec = storefronts.get(slug);
    const found = rec?.orders.find((o) => o.id === orderId);
    if (!found) {
      res.status(404).json({ ok: false, message: 'Pesanan tidak ditemukan.' });
      return;
    }
    res.json({ ok: true, order: found });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const pathname = new URL(
      request.url || '/',
      `http://${request.headers.host || 'localhost'}`
    ).pathname;
    if (pathname === '/ws') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  if (isProduction) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) {
          next();
          return;
        }
        const safeCode = result.code.replace(
          /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
          'const transport = normalizeModuleRunnerTransport({ async connect() {}, async disconnect() {}, send() {} });'
        );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(safeCode);
      } catch {
        next();
      }
    });

    app.use(vite.middlewares);
  }

  wss.on('connection', (ws, req) => {
    let joinedRoom: RoomData | null = null;
    let subscribedOnlineSlug: string | null = null;
    const url = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
    const queryRoom = normalizeRoom(url.searchParams.get('room') || 'EZPOS-01');

    ws.on('message', (rawData) => {
      try {
        const msg = JSON.parse(String(rawData)) as {
          type?: string;
          roomCode?: string;
          authCode?: string;
          clientId?: string;
          deviceName?: string;
          role?: 'server' | 'client';
          sharedState?: unknown;
          state?: unknown;
          slug?: string;
          ownerKey?: string;
        };

        if (msg.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', timestamp: Date.now() }));
          return;
        }

        if (msg.type === 'online:subscribe' && msg.slug) {
          const slug = normalizeOutletSlug(msg.slug);
          const rec = storefronts.get(slug);
          if (rec && msg.ownerKey && rec.ownerKey !== msg.ownerKey) {
            return;
          }
          if (subscribedOnlineSlug && subscribedOnlineSlug !== slug) {
            onlineOrderSubscribers.get(subscribedOnlineSlug)?.delete(ws);
          }
          subscribedOnlineSlug = slug;
          let subs = onlineOrderSubscribers.get(slug);
          if (!subs) {
            subs = new Set();
            onlineOrderSubscribers.set(slug, subs);
          }
          subs.add(ws);
          if (rec) {
            const pending = rec.orders.filter((o) => !o.ackedByPos);
            if (pending.length > 0) {
              ws.send(JSON.stringify({ type: 'online:pending', slug, orders: pending }));
            }
          }
          return;
        }

        if (msg.type === 'join') {
          const roomCode = normalizeRoom(msg.roomCode || queryRoom);
          const authCode = normalizeAuth(msg.authCode || '1234');
          const role = msg.role === 'server' ? 'server' : 'client';

          let room = rooms.get(roomCode);
          if (role === 'server') {
            room = getOrCreateRoom(roomCode, authCode);
            room.authCode = authCode;
          } else if (!room) {
            ws.send(
              JSON.stringify({
                type: 'auth_error',
                message: `Room ${roomCode} belum aktif di perangkat Server.`,
              })
            );
            return;
          } else if (room.authCode !== authCode) {
            ws.send(
              JSON.stringify({
                type: 'auth_error',
                message: 'Kode Autentikasi Client tidak cocok dengan Server.',
              })
            );
            return;
          }

          joinedRoom = room;
          const peer: PeerInfo = {
            clientId: msg.clientId || `peer_${Date.now().toString(36)}`,
            deviceName: msg.deviceName || (role === 'server' ? 'Server Utama' : 'Client'),
            role,
            connectedAt: new Date().toISOString(),
          };
          room.sockets.set(ws, peer);

          const initialShared = msg.sharedState ?? msg.state;
          if (role === 'server' && initialShared && (room.sharedState === null || room.revision <= 1)) {
            room.sharedState = initialShared;
            room.revision = Math.max(1, room.revision);
          }

          ws.send(
            JSON.stringify({
              type: 'init',
              roomCode: room.roomCode,
              revision: room.revision,
              sharedState: room.sharedState,
              peers: getPeersList(room),
            })
          );

          broadcastRoom(room, {
            type: 'presence:update',
            peers: getPeersList(room),
          });
          return;
        }

        if ((msg.type === 'state:push' || msg.type === 'state:update') && joinedRoom) {
          const sender = joinedRoom.sockets.get(ws);
          joinedRoom.revision += 1;
          joinedRoom.sharedState = msg.sharedState ?? msg.state ?? joinedRoom.sharedState;
          joinedRoom.updatedAt = new Date().toISOString();

          ws.send(
            JSON.stringify({
              type: 'ack',
              revision: joinedRoom.revision,
            })
          );

          broadcastRoom(
            joinedRoom,
            {
              type: 'state:sync',
              revision: joinedRoom.revision,
              sharedState: joinedRoom.sharedState,
              senderClientId: sender?.clientId || msg.clientId || '',
              updatedAt: joinedRoom.updatedAt,
            },
            ws
          );
        }
      } catch {
        // ignore malformed frames
      }
    });

    ws.on('close', () => {
      if (subscribedOnlineSlug) {
        onlineOrderSubscribers.get(subscribedOnlineSlug)?.delete(ws);
      }
      if (joinedRoom) {
        joinedRoom.sockets.delete(ws);
        broadcastRoom(joinedRoom, {
          type: 'presence:update',
          peers: getPeersList(joinedRoom),
        });
      }
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`EZ POS Server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
