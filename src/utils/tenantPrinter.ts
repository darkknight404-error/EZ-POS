import { CartItem, Order, POSSettings, PrinterArea, Product, TenantPrintJob } from '../types/pos';
import { formatDateTime } from './format';
import {
  appendCashDrawerPulse,
  buildCashDrawerPulse,
  buildEscPosOrderReceipt,
  buildEscPosTestPrint,
  formatBluetoothPrinterError,
  orderHasCashPayment,
  printRawViaBluetooth,
} from './bluetoothPrinter';
import { buildLabelStickerJobs } from './labelPrinter';
import { getNativePlatformLabel, isNativeApp, printTcpNative } from './nativePrint';
import { printRawViaUsb } from './usbPrinter';

export const NODE_LAN_BRIDGE_SCRIPT = `// Simpan sebagai bridge-printer.mjs lalu jalankan: node bridge-printer.mjs
import http from 'node:http';
import net from 'node:net';

const PORT = 9101;
const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  if (req.method !== 'POST' || req.url !== '/print') { res.writeHead(404); res.end('Not found'); return; }

  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    try {
      const { ip, port = 9100, dataBase64 } = JSON.parse(body);
      const buffer = Buffer.from(dataBase64, 'base64');
      const socket = net.createConnection({ host: ip, port: Number(port), timeout: 4000 }, () => {
        socket.write(buffer, () => {
          socket.end();
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, message: 'Terkirim ke ' + ip + ':' + port }));
        });
      });
      socket.on('error', (err) => {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, message: err.message }));
      });
    } catch (e) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, message: String(e) }));
    }
  });
});
server.listen(PORT, '127.0.0.1', () => console.log('EZ POS LAN/WiFi Printer Bridge ready on http://localhost:' + PORT + '/print'));
`;

export function resolveProductPrinterAreas(
  product: Product,
  printerAreas: PrinterArea[]
): PrinterArea[] {
  if (product.printerAreaId === 'none') return [];

  const activeAreas = printerAreas.filter((pa) => pa.active);
  const explicitIds = new Set<string>(product.printerAreaIds || []);
  if (product.printerAreaId) explicitIds.add(product.printerAreaId);

  if (explicitIds.size > 0) {
    return activeAreas.filter((pa) => explicitIds.has(pa.id));
  }

  return activeAreas.filter(
    (pa) =>
      (!pa.printerRole || pa.printerRole === 'Tenant') &&
      pa.defaultCategories.includes(product.category)
  );
}

export function groupOrderItemsByPrinterArea(
  order: Order,
  products: Product[],
  printerAreas: PrinterArea[],
  onlyNewItems = true
): Array<{ printer: PrinterArea; items: CartItem[] }> {
  const productMap = new Map(products.map((p) => [p.id, p]));
  const grouped = new Map<string, { printer: PrinterArea; items: CartItem[] }>();

  for (const item of order.items) {
    if (onlyNewItems && item.isSavedLine) continue;
    const prod = productMap.get(item.productId);
    if (!prod) continue;
    const areas = resolveProductPrinterAreas(prod, printerAreas);
    for (const area of areas) {
      if (!area.autoPrintOnOrder) continue;
      if (area.printerRole && area.printerRole !== 'Tenant') continue;
      const existing = grouped.get(area.id);
      if (existing) {
        existing.items.push(item);
      } else {
        grouped.set(area.id, { printer: area, items: [item] });
      }
    }
  }

  return Array.from(grouped.values());
}

function sanitizeAscii(txt: string): string {
  return (txt || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u00A0\u2000-\u200B\u202F\u205F\u3000]/g, ' ')
    .replace(/[\u00B7\u2022\u2219\u25CF\u25E6]/g, '-')
    .replace(/[\u2013\u2014\u2015\u2212]/g, '-')
    .replace(/[\u00D7]/g, 'x')
    .replace(/[\u2192]/g, '->')
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u2026]/g, '...')
    .replace(/[\u00B2]/g, '2')
    .replace(/[\u00B3]/g, '3')
    .replace(/[^\x20-\x7E\n]/g, '');
}

export function buildEscPosTenantTicket(params: {
  tenantName: string;
  printerName: string;
  orderNumber: string;
  createdAt: string;
  orderType: string;
  tableName?: string;
  customerName: string;
  cashierName: string;
  items: CartItem[];
  paperSize: '58mm' | '80mm';
  autoCut: boolean;
  feedLines?: number;
  outletName?: string;
  escposFontMode?: 'font_a' | 'font_b' | 'double_w';
}): Uint8Array {
  const fontMode = params.escposFontMode || 'font_a';
  const cols =
    fontMode === 'font_b'
      ? params.paperSize === '80mm'
        ? 64
        : 42
      : params.paperSize === '80mm'
      ? 48
      : 32;
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const push = (...b: number[]) => chunks.push(new Uint8Array(b));
  const text = (s: string) => chunks.push(enc.encode(`${sanitizeAscii(s)}\n`));
  const sep = () => text('-'.repeat(cols));

  push(0x1b, 0x40);
  if (fontMode === 'font_b') {
    push(0x1b, 0x4d, 0x01);
  } else {
    push(0x1b, 0x4d, 0x00);
  }
  push(0x1b, 0x61, 0x01, 0x1b, 0x45, 0x01);
  if (params.outletName) text(params.outletName);
  text(`[ ${params.tenantName} ]`);
  push(0x1b, 0x45, 0x00);
  text(params.printerName);
  push(0x1b, 0x61, 0x00);
  sep();

  text(`Order  : ${params.orderNumber}`);
  text(`Waktu  : ${formatDateTime(params.createdAt)}`);
  text(`Tipe   : ${params.orderType}${params.tableName ? ` - ${params.tableName}` : ''}`);
  text(`Tamu   : ${params.customerName}`);
  text(`Kasir  : ${params.cashierName}`);
  sep();

  for (const item of params.items) {
    const mods =
      item.modifiers && item.modifiers.length > 0
        ? ` (+${item.modifiers
            .map((m) => (m.qty && m.qty > 1 ? `${m.name} x${m.qty}` : m.name))
            .join(', ')})`
        : '';
    const unitLabel = item.unitName ? ` ${item.unitName}` : '';
    push(0x1b, 0x45, 0x01);
    text(`${item.qty}${unitLabel} x ${item.name}${item.variantName ? ` (${item.variantName})` : ''}${mods}`);
    push(0x1b, 0x45, 0x00);
    if (item.note) {
      item.note.split('\n').forEach((ln, idx) => text(idx === 0 ? `   CATATAN: ${ln}` : `            ${ln}`));
    }
  }

  sep();
  text('\n'.repeat(Math.max(2, Math.min(12, 2 + (params.feedLines || 0)))));
  if (params.autoCut) {
    push(0x1d, 0x56, 0x41, 0x03);
  }

  const len = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(len);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

export function formatNetworkPrinterError(printer: PrinterArea, reason: string): string {
  const areaLabel =
    printer.tenantName && printer.tenantName.toUpperCase() !== printer.name.toUpperCase()
      ? `${printer.name} (${printer.tenantName})`
      : printer.name;
  const ipTrimmed = (printer.ipAddress || '').trim();
  const ipPort = ipTrimmed ? `IP ${ipTrimmed}:${printer.port || 9100}` : 'IP belum diisi';
  return `Printer ${printer.connectionType} [${areaLabel} · ${ipPort}] belum terhubung atau tidak ditemukan: ${reason}`;
}

export async function sendBytesViaNetwork(
  printer: PrinterArea,
  bytes: Uint8Array
): Promise<{ status: 'sent' | 'queued' | 'failed'; statusMessage: string; noPrinterConnected?: boolean }> {
  if (printer.transportMode === 'queue' || printer.connectionType === 'Browser') {
    return {
      status: 'queued',
      statusMessage: `Tiket masuk antrean cetak lokal (${printer.printerNameWithFallback || printer.name}).`,
    };
  }

  if (printer.transportMode === 'rawbt') {
    const b64 = uint8ToBase64(bytes);
    const link = document.createElement('a');
    link.href = `rawbt:base64,${b64}`;
    link.click();
    return {
      status: 'sent',
      statusMessage: `Dikirim ke aplikasi RawBT (${printer.ipAddress || printer.name}).`,
    };
  }

  const cleanLanTarget = (raw: string, fallbackPort = 9100) => {
    const stripped = (raw || '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '').trim();
    const idx = stripped.lastIndexOf(':');
    if (idx > 0 && /^\d+$/.test(stripped.slice(idx + 1))) {
      const p = Number(stripped.slice(idx + 1));
      return { ip: stripped.slice(0, idx).trim(), port: p > 0 && p <= 65535 ? p : fallbackPort };
    }
    return { ip: stripped, port: fallbackPort };
  };

  if (printer.transportMode === 'epos') {
    const { ip: ipTrimmed } = cleanLanTarget(printer.ipAddress || '', printer.port || 9100);
    if (!ipTrimmed) {
      return {
        status: 'failed',
        noPrinterConnected: true,
        statusMessage: formatNetworkPrinterError(printer, 'Alamat IP printer ePOS belum diisi.'),
      };
    }
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 6000) : null;
    try {
      await fetch(`http://${ipTrimmed}/cgi-bin/epos/service.cgi?devid=local_printer&timeout=5000`, {
        method: 'POST',
        mode: 'no-cors',
        signal: ctrl?.signal,
        headers: { 'Content-Type': 'text/xml; charset=utf-8' },
        body: '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><epos-print xmlns="http://www.epson-pos.com/schemas/2011/03/epos-print"><feed line="1"/></epos-print></s:Body></s:Envelope>',
      });
      return {
        status: 'sent',
        statusMessage: `Perintah ePOS dikirim ke ${ipTrimmed}.`,
      };
    } catch (err) {
      const isTimeout = (err as Error)?.name === 'AbortError';
      return {
        status: 'failed',
        noPrinterConnected: false,
        statusMessage: formatNetworkPrinterError(
          printer,
          isTimeout
            ? 'Timeout — printer ePOS tidak merespons.'
            : 'Koneksi ke printer ePOS gagal / tidak terjangkau.'
        ),
      };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  // Default: Native direct TCP 9100 (Windows .msi / Android .apk) or HTTP Bridge fallback
  const { ip: ipTrimmed, port: resolvedPort } = cleanLanTarget(
    printer.ipAddress || '',
    printer.port || 9100
  );
  if (!ipTrimmed) {
    return {
      status: 'failed',
      noPrinterConnected: true,
      statusMessage: formatNetworkPrinterError(printer, 'Alamat IP printer belum diisi.'),
    };
  }

  if (isNativeApp()) {
    const nativeRes = await printTcpNative(ipTrimmed, resolvedPort, bytes);
    const label = getNativePlatformLabel() || 'Aplikasi';
    if (!nativeRes.ok) {
      return {
        status: 'failed',
        noPrinterConnected: false,
        statusMessage: formatNetworkPrinterError(
          printer,
          nativeRes.message || `Gagal terhubung langsung ke ${ipTrimmed}:${resolvedPort}.`
        ),
      };
    }
    return {
      status: 'sent',
      statusMessage: `Terkirim langsung ke ${ipTrimmed}:${resolvedPort} (${label}).`,
    };
  }

  const bridgeUrl = (printer.bridgeUrl || 'http://localhost:9101/print').trim();
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 6500) : null;
  try {
    const res = await fetch(bridgeUrl, {
      method: 'POST',
      signal: ctrl?.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ip: ipTrimmed,
        port: resolvedPort,
        dataBase64: uint8ToBase64(bytes),
      }),
    });
    const payload = (await res.json().catch(() => null)) as
      | { ok?: boolean; message?: string }
      | null;
    if (!res.ok || payload?.ok === false) {
      const serverMsg = payload?.message?.trim();
      return {
        status: 'failed',
        statusMessage: formatNetworkPrinterError(
          printer,
          serverMsg
            ? `Gagal terhubung (${serverMsg})`
            : `Bridge merespons HTTP ${res.status}`
        ),
      };
    }
    return {
      status: 'sent',
      statusMessage: `Terkirim ke ${ipTrimmed}:${printer.port || 9100} via Bridge.`,
    };
  } catch (err) {
    const isTimeout = (err as Error)?.name === 'AbortError';
    return {
      status: 'failed',
      statusMessage: formatNetworkPrinterError(
        printer,
        isTimeout
          ? 'Timeout koneksi ke printer/bridge.'
          : 'Printer Bridge offline atau kabel/jaringan printer terputus.'
      ),
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

declare module '../types/pos' {
  interface PrinterArea {
    printerNameWithFallback?: string;
  }
}

export async function sendJobToTenantPrinter(
  printer: PrinterArea,
  job: Omit<TenantPrintJob, 'status' | 'statusMessage'> | TenantPrintJob,
  settings: POSSettings
): Promise<{ status: 'sent' | 'queued' | 'failed'; statusMessage: string; noPrinterConnected?: boolean }> {
  const isLabel = printer.printerType === 'label' || printer.printerRole === 'Label';
  const syntheticOrder: Order = {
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
    cashierName: job.cashierName,
    items: job.items,
    subtotal: 0,
    discountAmount: 0,
    taxAmount: 0,
    serviceAmount: 0,
    total: 0,
    payments: [],
  };

  const jobPayloads: Uint8Array[] = isLabel
    ? buildLabelStickerJobs(syntheticOrder, settings, {
        labelSize: printer.labelSize || '40x30mm',
        labelProtocol: printer.labelProtocol || 'tspl',
        paperSize: printer.paperSize,
        autoCut: printer.autoCut !== false,
        items: job.items,
      })
    : [
        buildEscPosTenantTicket({
          tenantName: job.tenantName || printer.tenantName,
          printerName: printer.name,
          orderNumber: job.orderNumber,
          createdAt: job.createdAt,
          orderType: job.orderType,
          tableName: job.tableName,
          customerName: job.customerName,
          cashierName: job.cashierName,
          items: job.items,
          paperSize: printer.paperSize,
          autoCut: printer.autoCut,
          feedLines: printer.feedLines,
          outletName: settings.outletName,
        }),
      ];

  const copies = Math.max(1, Math.min(10, Math.round(printer.copyCount || 1)));
  const flatPayloads: Uint8Array[] = [];
  for (let c = 0; c < copies; c++) {
    for (const p of jobPayloads) flatPayloads.push(p);
  }
  const isBt = printer.connectionType === 'Bluetooth' || printer.printerModule === 'bluetooth_general' || printer.printerModule === 'bluetooth_general_l';
  const isUsb = printer.connectionType === 'USB' || printer.printerModule === 'usb';

  if (isBt) {
    const areaLabel =
      printer.tenantName && printer.tenantName.toUpperCase() !== printer.name.toUpperCase()
        ? `${printer.name} (${printer.tenantName})`
        : printer.name;
    let lastMsg = '';
    for (let i = 0; i < flatPayloads.length; i++) {
      const isLast = i === flatPayloads.length - 1;
      const res = await printRawViaBluetooth(flatPayloads[i], printer.bluetoothDeviceId, {
        disconnectAfterPrint: isLast ? printer.disconnectAfterPrint : false,
        largeMode: printer.printerModule === 'bluetooth_general_l',
        copyCount: 1,
      });
      if (!res.ok) {
        return {
          status: 'failed',
          noPrinterConnected: res.noPrinterConnected,
          statusMessage: formatBluetoothPrinterError(
            areaLabel,
            res.message,
            printer.bluetoothDeviceId,
            printer.bluetoothDeviceName || res.deviceName
          ),
        };
      }
      lastMsg = res.message;
      if (!isLast) await new Promise((r) => setTimeout(r, 80));
    }
    return {
      status: 'sent',
      statusMessage: isLabel && flatPayloads.length > 1
        ? `Berhasil mencetak ${flatPayloads.length} label ke ${areaLabel}.`
        : lastMsg,
    };
  }

  if (isUsb) {
    for (let i = 0; i < flatPayloads.length; i++) {
      const isLast = i === flatPayloads.length - 1;
      const usbRes = await printRawViaUsb(
        flatPayloads[i],
        printer.usbDeviceId,
        isLast ? Boolean(printer.disconnectAfterPrint) : false
      );
      if (!usbRes.ok) {
        return {
          status: 'failed',
          noPrinterConnected: usbRes.noPrinterConnected,
          statusMessage: usbRes.message,
        };
      }
      if (!isLast) await new Promise((r) => setTimeout(r, 80));
    }
    return {
      status: 'sent',
      statusMessage: isLabel
        ? `Berhasil mencetak ${flatPayloads.length} label ke USB Printer ${printer.usbDeviceName || printer.name}.`
        : `Berhasil mengirim ${copies} copy ke USB Printer ${printer.usbDeviceName || printer.name}.`,
    };
  }

  let lastRes: { status: 'sent' | 'queued' | 'failed'; statusMessage: string; noPrinterConnected?: boolean } = {
    status: 'failed',
    statusMessage: 'Gagal mengirim tiket jaringan.',
  };
  for (let i = 0; i < flatPayloads.length; i++) {
    lastRes = await sendBytesViaNetwork(printer, flatPayloads[i]);
    if (lastRes.status === 'failed') break;
    if (i < flatPayloads.length - 1) await new Promise((r) => setTimeout(r, 90));
  }
  if (lastRes.status !== 'failed' && isLabel && flatPayloads.length > 1) {
    return {
      ...lastRes,
      statusMessage: `Berhasil mencetak ${flatPayloads.length} label ke ${printer.name}.`,
    };
  }
  return lastRes;
}

async function sendRawBytesToPrinterArea(
  area: PrinterArea,
  bytes: Uint8Array,
  options?: { kickDrawer?: boolean; overrideCopies?: number }
): Promise<{ ok: boolean; message: string; noPrinterConnected?: boolean }> {
  const copies = Math.max(
    1,
    Math.min(10, Math.round(options?.overrideCopies ?? area.copyCount ?? 1))
  );
  const shouldKick = Boolean(options?.kickDrawer) && area.printerType !== 'label';
  const drawerPin: 2 | 5 = area.cashDrawerPin === 5 ? 5 : 2;
  const firstPayload = shouldKick ? appendCashDrawerPulse(bytes, drawerPin) : bytes;

  const isBt =
    area.connectionType === 'Bluetooth' ||
    area.printerModule === 'bluetooth_general' ||
    area.printerModule === 'bluetooth_general_l';
  const isUsb = area.connectionType === 'USB' || area.printerModule === 'usb';

  if (isBt) {
    const areaLabel =
      area.tenantName && area.tenantName.toUpperCase() !== area.name.toUpperCase()
        ? `${area.name} (${area.tenantName})`
        : area.name;
    if (shouldKick && copies > 1) {
      const firstRes = await printRawViaBluetooth(firstPayload, area.bluetoothDeviceId, {
        disconnectAfterPrint: false,
        largeMode: area.printerModule === 'bluetooth_general_l',
        copyCount: 1,
      });
      if (!firstRes.ok) {
        return {
          ok: false,
          noPrinterConnected: firstRes.noPrinterConnected,
          message: formatBluetoothPrinterError(
            areaLabel,
            firstRes.message,
            area.bluetoothDeviceId,
            area.bluetoothDeviceName || firstRes.deviceName
          ),
        };
      }
      const restRes = await printRawViaBluetooth(bytes, area.bluetoothDeviceId, {
        disconnectAfterPrint: area.disconnectAfterPrint,
        largeMode: area.printerModule === 'bluetooth_general_l',
        copyCount: copies - 1,
      });
      if (!restRes.ok) {
        return {
          ok: false,
          noPrinterConnected: restRes.noPrinterConnected,
          message: formatBluetoothPrinterError(
            areaLabel,
            restRes.message,
            area.bluetoothDeviceId,
            area.bluetoothDeviceName || restRes.deviceName
          ),
        };
      }
      return { ok: true, message: `Berhasil mencetak ${copies} copy (${areaLabel}).` };
    }

    const res = await printRawViaBluetooth(firstPayload, area.bluetoothDeviceId, {
      disconnectAfterPrint: area.disconnectAfterPrint,
      largeMode: area.printerModule === 'bluetooth_general_l',
      copyCount: copies,
    });
    if (!res.ok) {
      return {
        ok: false,
        noPrinterConnected: res.noPrinterConnected,
        message: formatBluetoothPrinterError(
          areaLabel,
          res.message,
          area.bluetoothDeviceId,
          area.bluetoothDeviceName || res.deviceName
        ),
      };
    }
    return { ok: true, message: res.message };
  }

  if (isUsb) {
    for (let c = 0; c < copies; c++) {
      const usbRes = await printRawViaUsb(
        c === 0 ? firstPayload : bytes,
        area.usbDeviceId,
        c === copies - 1 ? Boolean(area.disconnectAfterPrint) : false
      );
      if (!usbRes.ok) {
        return {
          ok: false,
          noPrinterConnected: usbRes.noPrinterConnected,
          message: usbRes.message,
        };
      }
    }
    return { ok: true, message: `Berhasil mencetak ${copies} copy via USB Printer.` };
  }

  let res: { status: 'sent' | 'queued' | 'failed'; statusMessage: string; noPrinterConnected?: boolean } = {
    status: 'failed',
    statusMessage: 'Gagal mengirim ke printer jaringan.',
  };
  for (let c = 0; c < copies; c++) {
    res = await sendBytesViaNetwork(area, c === 0 ? firstPayload : bytes);
    if (res.status === 'failed') break;
  }
  return {
    ok: res.status !== 'failed',
    noPrinterConnected: res.noPrinterConnected,
    message: res.statusMessage,
  };
}

export async function kickCashDrawerOnArea(
  area: PrinterArea
): Promise<{ ok: boolean; message: string; noPrinterConnected?: boolean }> {
  const pulse = buildCashDrawerPulse(area.cashDrawerPin === 5 ? 5 : 2);
  const bytes = new Uint8Array(2 + pulse.length);
  bytes[0] = 0x1b;
  bytes[1] = 0x40;
  bytes.set(pulse, 2);
  const res = await sendRawBytesToPrinterArea(area, bytes, { overrideCopies: 1 });
  return {
    ...res,
    message: res.ok ? `Sinyal buka laci kasir dikirim ke ${area.name}.` : res.message,
  };
}

export async function dispatchFullReceiptToPrinterArea(
  area: PrinterArea,
  order: Order,
  settings: POSSettings,
  isPreBill = false
): Promise<{ ok: boolean; message: string; noPrinterConnected?: boolean }> {
  const bytes = buildEscPosOrderReceipt(order, settings, area.paperSize, isPreBill, {
    paperSize: area.paperSize,
    qrMode: 'raster',
    autoCut: area.autoCut,
  });

  return sendRawBytesToPrinterArea(area, bytes, {
    kickDrawer:
      !isPreBill &&
      area.printerType !== 'label' &&
      Boolean(area.openCashDrawer) &&
      orderHasCashPayment(order),
  });
}

export async function testTenantPrinter(
  area: PrinterArea,
  settings: POSSettings
): Promise<{ status: 'sent' | 'queued' | 'failed'; statusMessage: string; noPrinterConnected?: boolean }> {
  if (area.printerType !== 'label') {
    const bytes = buildEscPosTestPrint(settings, area.name || area.tenantName || 'Printer Area', area.paperSize, {
      paperSize: area.paperSize,
      qrMode: 'raster',
      autoCut: area.autoCut !== false,
    });
    const res = await sendRawBytesToPrinterArea(area, bytes, {
      overrideCopies: 1,
      kickDrawer: Boolean(area.openCashDrawer),
    });
    return {
      status: res.ok ? 'sent' : 'failed',
      statusMessage: res.message,
      noPrinterConnected: res.noPrinterConnected,
    };
  }

  const testJob: Omit<TenantPrintJob, 'status' | 'statusMessage'> = {
    id: `test_${Date.now()}`,
    createdAt: new Date().toISOString(),
    orderNumber: 'TES-BERHASIL',
    orderType: 'Dine In',
    tableName: 'Meja 01',
    customerName: 'TES BERHASIL',
    cashierName: 'Admin',
    printerAreaId: area.id,
    printerName: area.name,
    tenantName: area.tenantName,
    connectionType: area.connectionType,
    targetEndpoint:
      area.connectionType === 'LAN' || area.connectionType === 'WiFi'
        ? `${area.ipAddress}:${area.port}`
        : area.connectionType,
    paperSize: area.paperSize,
    items: [
      {
        lineId: 'test_line',
        productId: 'test_prod',
        sku: '000001',
        name: 'TES BERHASIL',
        unitPrice: 0,
        cost: 0,
        qty: 1,
        note: `Printer ${area.name} normal`,
      },
    ],
  };

  return sendJobToTenantPrinter(area, testJob, settings);
}
