import { useCallback, useEffect, useState } from 'react';
import { Order, POSSettings, Shift } from '../types/pos';
import { calcCartLineDiscount, formatDateTime, formatRupiah, getOrderStaffLabel } from './format';
import {
  formatPrintSpecSummary,
  getOrderPaidTotal,
  getOrderRemainingBalance,
  getSpkStatusMeta,
} from './printing';
import { generateQRMatrix } from './qrCode';
import { SalesSummaryMode, SalesSummaryReportData } from './salesSummaryReport';

export interface BluetoothPrinterPrefs {
  paperSize: '58mm' | '80mm';
  qrMode: 'raster' | 'native';
  autoCut: boolean;
  autoDisconnectAfterPrint?: boolean;
  openCashDrawer?: boolean;
  cashDrawerPin?: 2 | 5;
  lastDeviceName?: string;
}

export interface BluetoothPrinterDeviceEntry {
  id: string;
  name: string;
  connected: boolean;
}

interface GattCharacteristicLike {
  properties?: {
    write?: boolean;
    writeWithoutResponse?: boolean;
  };
  writeValueWithResponse?: (data: BufferSource) => Promise<void>;
  writeValueWithoutResponse?: (data: BufferSource) => Promise<void>;
  writeValue?: (data: BufferSource) => Promise<void>;
}

interface GattServiceLike {
  getCharacteristics: () => Promise<GattCharacteristicLike[]>;
}

interface GattServerLike {
  connected: boolean;
  connect: () => Promise<GattServerLike>;
  disconnect: () => void;
  getPrimaryServices: () => Promise<GattServiceLike[]>;
}

interface BluetoothDeviceLike {
  id: string;
  name?: string;
  gatt?: GattServerLike;
  addEventListener: (event: string, cb: () => void) => void;
}

interface NavigatorWithBluetooth extends Navigator {
  bluetooth?: {
    requestDevice: (opts: {
      acceptAllDevices?: boolean;
      filters?: Array<{ services?: Array<string | number>; namePrefix?: string }>;
      optionalServices?: Array<string | number>;
    }) => Promise<BluetoothDeviceLike>;
  };
}

interface InternalDeviceState {
  id: string;
  name: string;
  device: BluetoothDeviceLike;
  characteristic: GattCharacteristicLike | null;
  connected: boolean;
}

const BT_PREFS_KEY = 'ezpos_bt_printer_prefs_v1';
const COMMON_PRINTER_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
];

const deviceRegistry = new Map<string, InternalDeviceState>();
let defaultBtDeviceId = '';
let globalError = '';
let globalConnecting = false;
let globalPrinting = false;
const listeners = new Set<() => void>();

function notifyRegistryListeners() {
  for (const cb of listeners) cb();
}

export function getBluetoothPrefs(): BluetoothPrinterPrefs {
  const defaults: BluetoothPrinterPrefs = {
    paperSize: '58mm',
    qrMode: 'raster',
    autoCut: true,
    autoDisconnectAfterPrint: false,
    openCashDrawer: false,
    cashDrawerPin: 2,
  };
  try {
    const raw = localStorage.getItem(BT_PREFS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<BluetoothPrinterPrefs>;
    return {
      paperSize: parsed.paperSize === '80mm' ? '80mm' : '58mm',
      qrMode: parsed.qrMode === 'native' ? 'native' : 'raster',
      autoCut: parsed.autoCut !== false,
      autoDisconnectAfterPrint: Boolean(parsed.autoDisconnectAfterPrint),
      openCashDrawer: Boolean(parsed.openCashDrawer),
      cashDrawerPin: parsed.cashDrawerPin === 5 ? 5 : 2,
      lastDeviceName: parsed.lastDeviceName,
    };
  } catch {
    return defaults;
  }
}

function saveBluetoothPrefs(prefs: BluetoothPrinterPrefs): void {
  try {
    localStorage.setItem(BT_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

export function isWebBluetoothSupported(): boolean {
  if (typeof navigator === 'undefined') return false;
  return Boolean((navigator as NavigatorWithBluetooth).bluetooth);
}

async function resolveWritableCharacteristic(
  device: BluetoothDeviceLike
): Promise<GattCharacteristicLike> {
  if (!device.gatt) throw new Error('Perangkat Bluetooth tidak mendukung GATT.');
  const server = device.gatt.connected ? device.gatt : await device.gatt.connect();
  const services = await server.getPrimaryServices();
  for (const svc of services) {
    const chars = await svc.getCharacteristics();
    for (const ch of chars) {
      if (ch.properties?.writeWithoutResponse || ch.properties?.write) {
        return ch;
      }
    }
  }
  throw new Error('Characteristic tulis ESC/POS tidak ditemukan pada printer ini.');
}

async function writeBytesToCharacteristic(
  ch: GattCharacteristicLike,
  bytes: Uint8Array,
  largeMode = false
): Promise<void> {
  const chunkSize = largeMode ? 200 : 90;
  const delayMs = largeMode ? 10 : 18;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.slice(offset, offset + chunkSize);
    if (ch.writeValueWithoutResponse && ch.properties?.writeWithoutResponse) {
      await ch.writeValueWithoutResponse(chunk);
    } else if (ch.writeValueWithResponse) {
      await ch.writeValueWithResponse(chunk);
    } else if (ch.writeValue) {
      await ch.writeValue(chunk);
    } else {
      throw new Error('Printer Bluetooth tidak memiliki metode tulis.');
    }
    await new Promise((r) => setTimeout(r, delayMs));
  }
}

export function canAutoPrintBluetoothDevice(deviceId?: string): boolean {
  const targetId = deviceId || defaultBtDeviceId;
  if (!targetId) {
    return Array.from(deviceRegistry.values()).some((d) => d.connected);
  }
  const entry = deviceRegistry.get(targetId);
  return Boolean(entry && entry.connected);
}

export function hasAnyRegisteredBluetoothDevice(): boolean {
  if (deviceRegistry.size > 0) return true;
  return Boolean(getBluetoothPrefs().lastDeviceName?.trim());
}

export function getBluetoothDeviceLabel(deviceId?: string, explicitName?: string): string {
  if (explicitName?.trim()) return explicitName.trim();
  if (deviceId) {
    const entry = deviceRegistry.get(deviceId);
    if (entry?.name) return entry.name;
  }
  const defaultEntry = defaultBtDeviceId ? deviceRegistry.get(defaultBtDeviceId) : undefined;
  if (defaultEntry?.name) return defaultEntry.name;
  const anyConnected = Array.from(deviceRegistry.values()).find((d) => d.connected);
  if (anyConnected?.name) return anyConnected.name;
  const prefs = getBluetoothPrefs();
  if (prefs.lastDeviceName?.trim()) return prefs.lastDeviceName.trim();
  return deviceId ? `ID ${deviceId.slice(0, 8)}` : 'Default Bluetooth';
}

export function formatBluetoothPrinterError(
  areaOrRole: string,
  rawReason: string,
  deviceId?: string,
  explicitName?: string
): string {
  const devLabel = getBluetoothDeviceLabel(deviceId, explicitName);
  const reason = rawReason?.trim() || 'Printer Bluetooth belum terhubung atau tidak ditemukan.';
  return `Printer Bluetooth [${areaOrRole} · ${devLabel}] belum terhubung atau tidak ditemukan: ${reason}`;
}

export async function printRawViaBluetooth(
  bytes: Uint8Array,
  deviceId?: string,
  options?: {
    disconnectAfterPrint?: boolean;
    largeMode?: boolean;
    copyCount?: number;
  }
): Promise<{ ok: boolean; message: string; deviceName?: string; noPrinterConnected?: boolean }> {
  const target = deviceId
    ? deviceRegistry.get(deviceId)
    : (defaultBtDeviceId ? deviceRegistry.get(defaultBtDeviceId) : undefined) ||
      Array.from(deviceRegistry.values()).find((d) => d.connected);

  if (!target) {
    return {
      ok: false,
      noPrinterConnected: true,
      message: 'Printer Bluetooth belum terhubung atau tidak ditemukan.',
      deviceName: getBluetoothDeviceLabel(deviceId),
    };
  }

  const wasConnected = Boolean(target.connected || target.device.gatt?.connected);

  globalPrinting = true;
  globalError = '';
  notifyRegistryListeners();

  try {
    let ch = target.characteristic;
    if (!target.device.gatt?.connected || !ch) {
      ch = await resolveWritableCharacteristic(target.device);
      target.characteristic = ch;
      target.connected = true;
    }

    const copies = Math.max(1, Math.min(10, Math.round(options?.copyCount || 1)));
    for (let c = 0; c < copies; c++) {
      await writeBytesToCharacteristic(ch, bytes, Boolean(options?.largeMode));
      if (c < copies - 1) {
        await new Promise((r) => setTimeout(r, 180));
      }
    }

    const prefs = getBluetoothPrefs();
    const shouldDisconnect =
      options?.disconnectAfterPrint !== undefined
        ? options.disconnectAfterPrint
        : Boolean(prefs.autoDisconnectAfterPrint);
    if (shouldDisconnect && target.device.gatt?.connected) {
      target.device.gatt.disconnect();
      target.connected = false;
      target.characteristic = null;
    }

    globalPrinting = false;
    notifyRegistryListeners();
    return {
      ok: true,
      message:
        copies > 1
          ? `Berhasil mencetak ${copies} copy ke ${target.name}.`
          : `Berhasil mencetak ke ${target.name}.`,
      deviceName: target.name,
    };
  } catch (err) {
    const msg = (err as Error)?.message || 'Gagal mengirim data ke printer Bluetooth.';
    globalError = msg;
    globalPrinting = false;
    notifyRegistryListeners();
    return {
      ok: false,
      noPrinterConnected: !wasConnected,
      message: msg,
      deviceName: target.name,
    };
  }
}

// ESC/POS byte builder
function sanitizeAscii(text: string): string {
  return (text || '')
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

function padLine(left: string, right: string, cols: number): string {
  const l = sanitizeAscii(left);
  const r = sanitizeAscii(right);
  const space = cols - l.length - r.length;
  if (space >= 1) return l + ' '.repeat(space) + r;
  const trimmedLeft = l.slice(0, Math.max(1, cols - r.length - 1));
  return trimmedLeft + ' ' + r;
}

function encodeQrRasterEscPos(matrix: boolean[][], scale = 4): Uint8Array {
  const quiet = 2;
  const modules = matrix.length + quiet * 2;
  const widthDots = Math.ceil((modules * scale) / 8) * 8;
  const heightDots = modules * scale;
  const widthBytes = widthDots / 8;

  const header = new Uint8Array([
    0x1d,
    0x76,
    0x30,
    0x00,
    widthBytes & 0xff,
    (widthBytes >> 8) & 0xff,
    heightDots & 0xff,
    (heightDots >> 8) & 0xff,
  ]);
  const raster = new Uint8Array(widthBytes * heightDots);

  for (let mr = 0; mr < matrix.length; mr++) {
    for (let mc = 0; mc < matrix.length; mc++) {
      if (!matrix[mr][mc]) continue;
      for (let sy = 0; sy < scale; sy++) {
        const py = (mr + quiet) * scale + sy;
        for (let sx = 0; sx < scale; sx++) {
          const px = (mc + quiet) * scale + sx;
          const byteIndex = py * widthBytes + (px >> 3);
          raster[byteIndex] |= 1 << (7 - (px & 7));
        }
      }
    }
  }

  const out = new Uint8Array(header.length + raster.length);
  out.set(header, 0);
  out.set(raster, header.length);
  return out;
}

function encodeQrNativeEscPos(data: string): Uint8Array {
  const payload = new TextEncoder().encode(data);
  const len = payload.length + 3;
  const pL = len & 0xff;
  const pH = (len >> 8) & 0xff;
  const cmds = [
    0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00, // Model 2
    0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, 0x05,       // Module size 5
    0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x30,       // ECC L
    0x1d, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30,           // Store data
  ];
  const printCmd = [0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30];
  const out = new Uint8Array(cmds.length + payload.length + printCmd.length);
  out.set(cmds, 0);
  out.set(payload, cmds.length);
  out.set(printCmd, cmds.length + payload.length);
  return out;
}

export function buildEscPosOrderReceipt(
  order: Order,
  settings: POSSettings,
  paperSize: '58mm' | '80mm' = '58mm',
  isPreBill = false,
  prefsOverride?: BluetoothPrinterPrefs
): Uint8Array {
  const prefs = prefsOverride || getBluetoothPrefs();
  const tpl = settings.receiptTemplate || 'classic';
  const fontMode = settings.escposFontMode || 'font_a';
  const isCompact = tpl === 'compact';
  const isModern = tpl === 'modern';
  const isWarung = tpl === 'warung';
  const cols =
    fontMode === 'font_b'
      ? paperSize === '80mm'
        ? 64
        : 42
      : paperSize === '80mm'
      ? 48
      : 32;
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const push = (...bytes: number[]) => chunks.push(new Uint8Array(bytes));
  const text = (str: string) => chunks.push(enc.encode(`${sanitizeAscii(str)}\n`));
  const sep = (ch?: string) =>
    text((ch || (isModern ? '=' : isCompact ? '.' : '-')).repeat(cols));

  // ESC @ init
  push(0x1b, 0x40);
  // Select thermal font A (standard) or font B (compact/dense)
  if (fontMode === 'font_b') {
    push(0x1b, 0x4d, 0x01);
  } else {
    push(0x1b, 0x4d, 0x00);
  }
  // Center + Bold (+ double height when double_w or modern title)
  push(0x1b, 0x61, 0x01, 0x1b, 0x45, 0x01);
  if (fontMode === 'double_w' || isModern) {
    push(0x1d, 0x21, 0x01); // Double height
  }
  text(settings.outletName || 'EZ POS');
  if (fontMode === 'double_w' || isModern) {
    push(0x1d, 0x21, 0x00); // Normal size
  }
  push(0x1b, 0x45, 0x00);
  if (!isCompact && settings.outletAddress) text(settings.outletAddress);
  if (settings.outletPhone) text(`Telp: ${settings.outletPhone}`);
  if (isPreBill) {
    push(0x1b, 0x45, 0x01);
    text('*** TAGIHAN / PRE-BILL ***');
    push(0x1b, 0x45, 0x00);
  }
  push(0x1b, 0x61, 0x00);
  sep(isModern ? '=' : undefined);

  const fmtMeta = (label: string, val: string) => {
    const padded = sanitizeAscii(label).padEnd(9, ' ');
    return `${padded} : ${sanitizeAscii(val)}`;
  };

  text(fmtMeta('Order', order.orderNumber));
  if (order.spkNumber) {
    text(fmtMeta('No. SPK', order.spkNumber));
  }
  if (settings.showCashierAndTimeOnReceipt !== false) {
    text(fmtMeta('Waktu', formatDateTime(order.paidAt || order.createdAt)));
    if (!isCompact) {
      text(fmtMeta('Kasir', order.cashierName || getOrderStaffLabel(order) || 'Kasir'));
    }
  } else if (!isCompact) {
    text(fmtMeta('Kasir', order.cashierName || 'Kasir'));
  }
  text(
    fmtMeta(
      'Tipe',
      `${order.orderType}${order.tableName ? ` (${order.tableName})` : ''}`
    )
  );
  if (!isCompact || order.customerName?.trim()) {
    text(fmtMeta('Pelanggan', order.customerName?.trim() || '-'));
  }
  if (order.spkDeadline) {
    text(fmtMeta('Deadline', order.spkDeadline.replace('T', ' ')));
  }
  if (order.notes?.trim()) {
    order.notes
      .trim()
      .split('\n')
      .forEach((ln, idx) => text(idx === 0 ? fmtMeta('Catatan', ln) : `            ${ln}`));
  }
  sep();

  if (order.queueNumber) {
    push(0x1b, 0x61, 0x01, 0x1b, 0x45, 0x01);
    text(`Antrian : ${order.queueNumber}`);
    push(0x1b, 0x45, 0x00, 0x1b, 0x61, 0x00);
    sep();
  }

  let totalSavingsWarung = 0;

  for (const item of order.items) {
    const lineDisc = calcCartLineDiscount(item);
    const lineNet =
      item.isPointReward || item.isPromoGift
        ? 0
        : Math.max(0, item.unitPrice * item.qty - lineDisc);
    const origPrice = item.originalUnitPrice || item.unitPrice;
    const priceDiffSavings =
      !item.isPointReward && !item.isPromoGift && origPrice > item.unitPrice
        ? (origPrice - item.unitPrice) * item.qty
        : 0;
    totalSavingsWarung += priceDiffSavings + lineDisc;

    const modTxt =
      item.modifiers && item.modifiers.length > 0
        ? ` (+${item.modifiers
            .map((m) => (m.qty && m.qty > 1 ? `${m.name} x${m.qty}` : m.name))
            .join(', ')})`
        : '';
    const unitSuffix = item.unitName ? ` [${item.unitName}]` : '';
    const printSpec = formatPrintSpecSummary(item);
    push(0x1b, 0x45, 0x01);
    text(
      `${item.name}${!printSpec && item.variantName ? ` [${item.variantName}]` : ''}${unitSuffix}${modTxt}`
    );
    push(0x1b, 0x45, 0x00);
    if (printSpec) {
      text(`  ${printSpec}`);
    }
    const priceTag = item.isNegotiated
      ? ' [NEGO]'
      : item.appliedWholesaleMinQty
      ? ' [GROSIR]'
      : '';
    text(
      padLine(
        item.isPointReward
          ? `${item.qty}x Hadiah (-${item.pointsCost || 0} pts)`
          : item.isPromoGift
          ? `${item.qty}x Promo Gratis`
          : `${item.qty}${item.unitName ? ` ${item.unitName}` : ''} x ${formatRupiah(item.unitPrice)}${priceTag}`,
        item.isPointReward || item.isPromoGift ? 'Gratis' : formatRupiah(lineNet),
        cols
      )
    );
    if (priceDiffSavings > 0 && (isWarung || item.isNegotiated)) {
      text(
        padLine(
          item.isNegotiated ? '  Harga Normal/Hemat' : '  Hemat Grosir',
          `-${formatRupiah(priceDiffSavings)}`,
          cols
        )
      );
    }
    if (lineDisc > 0) {
      text(padLine('  Diskon Item', `-${formatRupiah(lineDisc)}`, cols));
    }
    if (item.note) {
      item.note.split('\n').forEach((ln, idx) => text(idx === 0 ? `  Note: ${ln}` : `        ${ln}`));
    }
  }

  sep();
  if (!isCompact) {
    text(padLine('Subtotal', formatRupiah(order.subtotal), cols));
  }
  if ((order.promoDiscountAmount || 0) > 0) {
    text(padLine('Promo', `-${formatRupiah(order.promoDiscountAmount || 0)}`, cols));
  }
  if ((order.couponDiscountAmount || 0) > 0) {
    text(
      padLine(
        `Kupon${order.couponCode ? ` (${order.couponCode})` : ''}`,
        `-${formatRupiah(order.couponDiscountAmount || 0)}`,
        cols
      )
    );
  }
  if ((order.pointsDiscountAmount || 0) > 0) {
    text(padLine(`Tukar Poin (${order.pointsRedeemed || 0})`, `-${formatRupiah(order.pointsDiscountAmount || 0)}`, cols));
  }
  if (order.discountAmount > 0) text(padLine('Diskon', `-${formatRupiah(order.discountAmount)}`, cols));
  if (order.serviceAmount > 0) text(padLine('Service', formatRupiah(order.serviceAmount), cols));
  if (order.taxAmount > 0) text(padLine('Pajak', formatRupiah(order.taxAmount), cols));
  if (isModern) sep('=');
  push(0x1b, 0x45, 0x01);
  if (fontMode === 'double_w') {
    push(0x1d, 0x21, 0x01);
  }
  text(padLine('TOTAL', formatRupiah(order.total), cols));
  if (fontMode === 'double_w') {
    push(0x1d, 0x21, 0x00);
  }
  push(0x1b, 0x45, 0x00);
  if (
    isWarung &&
    totalSavingsWarung +
      (order.discountAmount || 0) +
      (order.promoDiscountAmount || 0) +
      (order.couponDiscountAmount || 0) >
      0
  ) {
    const grandSave =
      totalSavingsWarung +
      (order.discountAmount || 0) +
      (order.promoDiscountAmount || 0) +
      (order.couponDiscountAmount || 0);
    text(padLine('TOTAL HEMAT', formatRupiah(grandSave), cols));
  }

  const paidTotal = getOrderPaidTotal(order);
  const remainingBalance = getOrderRemainingBalance(order);
  const hasDpOrReceivable = remainingBalance > 0 || order.paymentStatus === 'dp' || order.paymentStatus === 'unpaid';

  if (!isPreBill || hasDpOrReceivable) {
    sep();
    for (const p of order.payments) {
      text(padLine(`Bayar ${p.method}`, formatRupiah(p.amount), cols));
    }
    if (hasDpOrReceivable) {
      text(padLine('Dibayar (DP)', formatRupiah(paidTotal), cols));
      push(0x1b, 0x45, 0x01);
      text(padLine('SISA PIUTANG', formatRupiah(remainingBalance), cols));
      push(0x1b, 0x45, 0x00);
    }
    if (order.cashReceived && order.cashReceived > 0 && remainingBalance <= 0) {
      text(padLine('Tunai', formatRupiah(order.cashReceived), cols));
      text(padLine('Kembali', formatRupiah(order.changeAmount || 0), cols));
    }
  }

  sep(isModern ? '=' : undefined);
  push(0x1b, 0x61, 0x01);
  for (const line of (settings.receiptFooter || 'Terima kasih!').split('\n')) {
    text(line);
  }

  if (
    settings.showGoogleReviewOnReceipt !== false &&
    settings.googleReviewUrl?.trim()
  ) {
    const url = settings.googleReviewUrl.trim();
    text('');
    text('Scan untuk Google Review:');
    if (prefs.qrMode === 'native') {
      chunks.push(encodeQrNativeEscPos(url));
    } else {
      chunks.push(encodeQrRasterEscPos(generateQRMatrix(url), paperSize === '80mm' ? 5 : 4));
    }
  }

  push(0x1b, 0x61, 0x00);
  text('\n\n');
  if (prefs.autoCut) {
    push(0x1d, 0x56, 0x41, 0x03);
  }

  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

export function buildEscPosSpkTicket(
  order: Order,
  settings: POSSettings,
  paperSize: '58mm' | '80mm' = '58mm',
  prefsOverride?: BluetoothPrinterPrefs
): Uint8Array {
  const prefs = prefsOverride || getBluetoothPrefs();
  const cols = paperSize === '80mm' ? 48 : 32;
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const push = (...bytes: number[]) => chunks.push(new Uint8Array(bytes));
  const text = (str: string) => chunks.push(enc.encode(`${sanitizeAscii(str)}\n`));
  const sep = () => text('-'.repeat(cols));
  const fmtMeta = (label: string, val: string) =>
    `${sanitizeAscii(label).padEnd(9, ' ')} : ${sanitizeAscii(val)}`;

  push(0x1b, 0x40);
  push(0x1b, 0x61, 0x01, 0x1b, 0x45, 0x01);
  text(settings.outletName || 'EZ POS');
  text('SURAT PERINTAH KERJA (SPK)');
  text(order.spkNumber || `SPK-${order.orderNumber}`);
  push(0x1b, 0x45, 0x00, 0x1b, 0x61, 0x00);
  sep();

  text(fmtMeta('Order', order.orderNumber));
  text(fmtMeta('Masuk', formatDateTime(order.createdAt)));
  text(fmtMeta('Pelanggan', order.customerName?.trim() || 'Umum'));
  if (order.customerPhone) text(fmtMeta('HP / WA', order.customerPhone));
  text(fmtMeta('Status', getSpkStatusMeta(order.spkStatus).label));
  if (order.spkDeadline) text(fmtMeta('Deadline', order.spkDeadline.replace('T', ' ')));
  if (order.spkOperator) text(fmtMeta('Operator', order.spkOperator));
  sep();

  if (order.queueNumber) {
    push(0x1b, 0x61, 0x01, 0x1b, 0x45, 0x01);
    text(`Antrian : ${order.queueNumber}`);
    push(0x1b, 0x45, 0x00, 0x1b, 0x61, 0x00);
    sep();
  }

  for (const item of order.items) {
    const printSpec = formatPrintSpecSummary(item);
    push(0x1b, 0x45, 0x01);
    text(`${item.qty}x ${item.name}`);
    push(0x1b, 0x45, 0x00);
    if (printSpec) {
      text(`  Spec : ${printSpec}`);
    } else if (item.variantName) {
      text(`  Varian : ${item.variantName}`);
    }
    if (item.modifiers && item.modifiers.length > 0) {
      text(
        `  Finishing : ${item.modifiers
          .map((m) => (m.qty && m.qty > 1 ? `${m.name} x${m.qty}` : m.name))
          .join(', ')}`
      );
    }
    if (item.note) {
      item.note.split('\n').forEach((ln, idx) => text(idx === 0 ? `  *Ket : ${ln}` : `         ${ln}`));
    }
  }

  if (order.spkNotes?.trim() || order.notes?.trim()) {
    sep();
    if (order.spkNotes?.trim()) text(`Catatan Produksi: ${order.spkNotes.trim()}`);
    if (order.notes?.trim()) text(`Catatan Order: ${order.notes.trim()}`);
  }

  sep();
  const rem = getOrderRemainingBalance(order);
  text(fmtMeta('Bayar', rem > 0 ? `SISA PIUTANG ${formatRupiah(rem)}` : 'LUNAS'));
  text('');
  text('QC / Paraf Operator : __________');
  text('\n\n');
  if (prefs.autoCut) {
    push(0x1d, 0x56, 0x41, 0x03);
  }

  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

export function buildCashDrawerPulse(pin: 2 | 5 = 2): Uint8Array {
  // Standard ESC/POS drawer kick: ESC p m t1 t2 (m=0 pin2, m=1 pin5, 50ms ON, 500ms OFF)
  return new Uint8Array([0x1b, 0x70, pin === 5 ? 0x01 : 0x00, 0x19, 0xfa]);
}

export function appendCashDrawerPulse(bytes: Uint8Array, pin: 2 | 5 = 2): Uint8Array {
  const pulse = buildCashDrawerPulse(pin);
  const out = new Uint8Array(bytes.length + pulse.length);
  out.set(bytes, 0);
  out.set(pulse, bytes.length);
  return out;
}

export function buildEscPosTestPrint(
  settings: POSSettings,
  roleLabel = 'Printer Utama',
  paperSize: '58mm' | '80mm' = '58mm',
  prefsOverride?: BluetoothPrinterPrefs
): Uint8Array {
  const prefs = prefsOverride || getBluetoothPrefs();
  const cols = paperSize === '80mm' ? 48 : 32;
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const push = (...bytes: number[]) => chunks.push(new Uint8Array(bytes));
  const text = (str: string) => chunks.push(enc.encode(`${sanitizeAscii(str)}\n`));
  const sep = () => text('-'.repeat(cols));

  push(0x1b, 0x40); // Initialize printer
  push(0x1b, 0x61, 0x01); // Center align
  text(settings.outletName || 'EZ POS');
  sep();

  // Double-height + double-width bold banner: TES BERHASIL
  push(0x1d, 0x21, 0x11, 0x1b, 0x45, 0x01);
  text('TES BERHASIL');
  push(0x1d, 0x21, 0x00, 0x1b, 0x45, 0x00);

  sep();
  push(0x1b, 0x61, 0x00); // Left align
  text(padLine('Printer', roleLabel, cols));
  text(padLine('Kertas', paperSize, cols));
  text(padLine('Waktu', formatDateTime(new Date().toISOString()), cols));
  sep();

  push(0x1b, 0x61, 0x01);
  text('Koneksi printer normal');
  text('\n\n');
  if (prefs.autoCut) {
    push(0x1d, 0x56, 0x41, 0x03);
  }

  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

export function orderHasCashPayment(order: Order): boolean {
  if (order.payments && order.payments.length > 0) {
    return order.payments.some((p) => p.method === 'Tunai' && (p.amount || 0) > 0);
  }
  return order.paymentMethod === 'Tunai';
}

export async function printReceiptViaBluetooth(
  order: Order,
  settings: POSSettings,
  paperSize: '58mm' | '80mm' = '58mm',
  isPreBill = false,
  deviceId?: string
): Promise<{ ok: boolean; message: string; deviceName?: string }> {
  const prefs = getBluetoothPrefs();
  let bytes = buildEscPosOrderReceipt(order, settings, paperSize, isPreBill);
  if (!isPreBill && prefs.openCashDrawer && orderHasCashPayment(order)) {
    bytes = appendCashDrawerPulse(bytes, prefs.cashDrawerPin === 5 ? 5 : 2);
  }
  return printRawViaBluetooth(bytes, deviceId);
}

export interface ShiftReportEscPosPayload {
  shift: Shift;
  summary: SalesSummaryReportData;
  mode: SalesSummaryMode;
  expenses: Array<{ description: string; category: string; amount: number }>;
  totalExpensesAll: number;
  depositCashTopup: number;
  commissionByEmp: Array<{ name: string; count: number; amount: number }>;
  totalCommission: number;
}

export function buildEscPosShiftReport(
  payload: ShiftReportEscPosPayload,
  settings: POSSettings,
  paperSize: '58mm' | '80mm' = '58mm',
  prefsOverride?: BluetoothPrinterPrefs
): Uint8Array {
  const prefs = prefsOverride || getBluetoothPrefs();
  const cols = paperSize === '80mm' ? 48 : 32;
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const push = (...bytes: number[]) => chunks.push(new Uint8Array(bytes));
  const text = (str: string) => chunks.push(enc.encode(`${sanitizeAscii(str)}\n`));
  const sep = () => text('-'.repeat(cols));
  const { shift, summary, mode } = payload;

  push(0x1b, 0x40);
  push(0x1b, 0x61, 0x01, 0x1b, 0x45, 0x01);
  text(settings.outletName || 'EZ POS');
  text('LAPORAN TUTUP SHIFT');
  push(0x1b, 0x45, 0x00, 0x1b, 0x61, 0x00);
  sep();

  const fmtMeta = (label: string, val: string) =>
    `${sanitizeAscii(label).padEnd(9, ' ')} : ${sanitizeAscii(val)}`;
  text(fmtMeta('Kasir', shift.cashierName));
  text(fmtMeta('Mulai', formatDateTime(shift.openedAt)));
  text(fmtMeta('Selesai', shift.closedAt ? formatDateTime(shift.closedAt) : 'Shift Aktif'));
  text(fmtMeta('Tampilan', mode === 'ringkas' ? 'Ringkas' : 'Detail'));
  sep();

  // 1. Ringkasan Penjualan (Tanpa Tip)
  push(0x1b, 0x45, 0x01);
  text('RINGKASAN PENJUALAN');
  push(0x1b, 0x45, 0x00);
  text(padLine('Total Penjualan', formatRupiah(summary.totalPenjualan), cols));
  text(padLine('Total Diskon', `-(${formatRupiah(summary.totalDiskon)})`, cols));
  text(padLine('Biaya Layanan', formatRupiah(summary.totalBiayaLayanan), cols));
  text(padLine('Total Pajak', formatRupiah(summary.totalPajak), cols));
  text(padLine('Pembulatan', formatRupiah(summary.totalPembulatan), cols));
  push(0x1b, 0x45, 0x01);
  text(padLine('Total', formatRupiah(summary.totalAkhir), cols));
  push(0x1b, 0x45, 0x00);
  sep();

  // 2. Invoices
  push(0x1b, 0x45, 0x01);
  text('INVOICES');
  push(0x1b, 0x45, 0x00);
  text(padLine('Jumlah Invoices', String(summary.jumlahInvoices), cols));
  text(padLine('Rata2 Tagihan/Inv', formatRupiah(summary.rataRataTagihanPerInv), cols));
  sep();

  // 3. Ringkasan Pembatalan
  push(0x1b, 0x45, 0x01);
  text('RINGKASAN PEMBATALAN');
  push(0x1b, 0x45, 0x00);
  text(padLine('Jumlah Invoices', String(summary.voidJumlahInvoices), cols));
  text(
    padLine(
      summary.voidJumlahItemQty > 0 ? `Jml Item (${summary.voidJumlahItemQty}x)` : 'Jumlah Item',
      formatRupiah(summary.voidJumlahItemNominal),
      cols
    )
  );
  push(0x1b, 0x45, 0x01);
  text(padLine('Total Batal', formatRupiah(summary.voidTotal), cols));
  push(0x1b, 0x45, 0x00);
  sep();

  // 4. Tipe Penjualan
  push(0x1b, 0x45, 0x01);
  text('BERDASARKAN TIPE PENJUALAN');
  push(0x1b, 0x45, 0x00);
  if (summary.salesByType.length === 0) {
    text(padLine('Normal', formatRupiah(0), cols));
  } else {
    for (const row of summary.salesByType) {
      text(padLine(row.label, formatRupiah(row.total), cols));
    }
  }
  push(0x1b, 0x45, 0x01);
  text(padLine('Total', formatRupiah(summary.salesByTypeTotal), cols));
  push(0x1b, 0x45, 0x00);
  sep();

  // 5. Tamu
  push(0x1b, 0x45, 0x01);
  text('BERDASARKAN TAMU');
  push(0x1b, 0x45, 0x00);
  text(padLine('Total Tamu', String(summary.totalTamu), cols));
  text(padLine('Rata2 Orang/Hari', summary.rataRataOrangPerHari.toFixed(2), cols));
  text(padLine('Rata2 Jual/Orang', formatRupiah(summary.rataRataPenjualanPerOrang), cols));
  sep();

  // 6. Pembayaran
  push(0x1b, 0x45, 0x01);
  text('BERDASARKAN PEMBAYARAN');
  push(0x1b, 0x45, 0x00);
  if (summary.paymentRows.length === 0) {
    text(padLine('Belum ada pembayaran (0)', formatRupiah(0), cols));
  } else {
    for (const pm of summary.paymentRows) {
      text(padLine(`${pm.method} (${pm.count})`, formatRupiah(pm.amount), cols));
    }
  }
  text(padLine(`Total Penjualan (${summary.jumlahInvoices})`, formatRupiah(summary.totalAkhir), cols));
  push(0x1b, 0x45, 0x01);
  text(padLine('Total', formatRupiah(summary.totalPaymentAmount), cols));
  push(0x1b, 0x45, 0x00);
  sep();

  // 7. Ringkasan Kas Shift
  push(0x1b, 0x45, 0x01);
  text('RINGKASAN KAS SHIFT');
  push(0x1b, 0x45, 0x00);
  text(padLine('Uang Mulai (Modal)', formatRupiah(shift.openingCash), cols));
  text(padLine('Penjualan Tunai', formatRupiah(shift.cashSales), cols));
  if (payload.depositCashTopup > 0) {
    text(padLine('Top Up Deposit Tunai', formatRupiah(payload.depositCashTopup), cols));
  }
  text(padLine('Pengeluaran Kas', `-${formatRupiah(shift.cashExpenses)}`, cols));
  push(0x1b, 0x45, 0x01);
  text(padLine('Total Akhir Sistem', formatRupiah(shift.expectedCash), cols));
  text(
    padLine(
      'Kas Saat Selesai',
      shift.actualCash !== undefined ? formatRupiah(shift.actualCash) : '-',
      cols
    )
  );
  const varianceText =
    shift.variance !== undefined
      ? shift.variance > 0
        ? `+${formatRupiah(shift.variance)}`
        : formatRupiah(shift.variance)
      : '-';
  text(padLine('Selisih', varianceText, cols));
  push(0x1b, 0x45, 0x00);
  sep();

  // 8. Produk / Kategori (Gross)
  if (mode === 'ringkas') {
    push(0x1b, 0x45, 0x01);
    text('KATEGORI (GROSS)');
    push(0x1b, 0x45, 0x00);
    if (summary.productGroups.length === 0) {
      text('Belum ada produk terjual');
    } else {
      for (const grp of summary.productGroups) {
        text(padLine(`${grp.category} (${grp.totalQty}x)`, formatRupiah(grp.totalGross), cols));
      }
      push(0x1b, 0x45, 0x01);
      text(padLine(`Total (${summary.totalProductQty}x)`, formatRupiah(summary.totalProductGross), cols));
      push(0x1b, 0x45, 0x00);
    }
    sep();
  } else {
    push(0x1b, 0x45, 0x01);
    text('PRODUK TERJUAL (GROSS)');
    push(0x1b, 0x45, 0x00);
    if (summary.productGroups.length === 0) {
      text('Belum ada produk terjual');
    } else {
      for (const grp of summary.productGroups) {
        push(0x1b, 0x45, 0x01);
        text(grp.category);
        push(0x1b, 0x45, 0x00);
        for (const it of grp.items) {
          text(it.name);
          text(padLine(` ${it.priceTier} (${it.qty}x)`, formatRupiah(it.gross), cols));
        }
        push(0x1b, 0x45, 0x01);
        text(padLine(`Total (${grp.totalQty}x)`, formatRupiah(grp.totalGross), cols));
        push(0x1b, 0x45, 0x00);
      }
    }
    sep();
  }

  // 9. Rincian Pengeluaran
  push(0x1b, 0x45, 0x01);
  text('RINCIAN PENGELUARAN');
  push(0x1b, 0x45, 0x00);
  if (payload.expenses.length === 0) {
    text('Tidak ada pengeluaran');
  } else {
    for (const ex of payload.expenses) {
      text(padLine(ex.description, formatRupiah(ex.amount), cols));
    }
  }
  push(0x1b, 0x45, 0x01);
  text(padLine('Total Pengeluaran', formatRupiah(payload.totalExpensesAll), cols));
  push(0x1b, 0x45, 0x00);
  sep();

  if (payload.totalCommission > 0) {
    push(0x1b, 0x45, 0x01);
    text('KOMISI KARYAWAN');
    push(0x1b, 0x45, 0x00);
    for (const c of payload.commissionByEmp) {
      text(padLine(`${c.name} (${c.count}x)`, formatRupiah(c.amount), cols));
    }
    push(0x1b, 0x45, 0x01);
    text(padLine('Total Komisi', formatRupiah(payload.totalCommission), cols));
    push(0x1b, 0x45, 0x00);
    sep();
  }

  if (shift.notes) {
    text(`Catatan: ${shift.notes}`);
  }
  push(0x1b, 0x61, 0x01);
  text(`Dicetak: ${formatDateTime(new Date().toISOString())}`);
  push(0x1b, 0x61, 0x00);
  text('\n\n');
  if (prefs.autoCut) {
    push(0x1d, 0x56, 0x41, 0x03);
  }

  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

export function buildEscPosSalesSummary(
  summary: SalesSummaryReportData,
  settings: POSSettings,
  mode: SalesSummaryMode = 'detail',
  paperSize: '58mm' | '80mm' = '58mm',
  prefsOverride?: BluetoothPrinterPrefs
): Uint8Array {
  const prefs = prefsOverride || getBluetoothPrefs();
  const cols = paperSize === '80mm' ? 48 : 32;
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const push = (...bytes: number[]) => chunks.push(new Uint8Array(bytes));
  const text = (str: string) => chunks.push(enc.encode(`${sanitizeAscii(str)}\n`));
  const sep = () => text('-'.repeat(cols));

  push(0x1b, 0x40);
  push(0x1b, 0x61, 0x01, 0x1b, 0x45, 0x01);
  text(settings.outletName || summary.outletName || 'EZ POS');
  text('RINGKASAN PENJUALAN');
  push(0x1b, 0x45, 0x00);
  text(summary.periodLabel);
  text(mode === 'ringkas' ? 'Mode: Ringkas' : 'Mode: Detail');
  push(0x1b, 0x61, 0x00);
  sep();

  // 1. Keuangan
  text(padLine('Total Penjualan', formatRupiah(summary.totalPenjualan), cols));
  text(padLine('Total Diskon', `-(${formatRupiah(summary.totalDiskon)})`, cols));
  text(padLine('Biaya Layanan', formatRupiah(summary.totalBiayaLayanan), cols));
  text(padLine('Total Pajak', formatRupiah(summary.totalPajak), cols));
  text(padLine('Pembulatan', formatRupiah(summary.totalPembulatan), cols));
  push(0x1b, 0x45, 0x01);
  text(padLine('Total', formatRupiah(summary.totalAkhir), cols));
  push(0x1b, 0x45, 0x00);
  sep();

  // 2. Invoices
  push(0x1b, 0x45, 0x01);
  text('INVOICES');
  push(0x1b, 0x45, 0x00);
  text(padLine('Jumlah Invoices', String(summary.jumlahInvoices), cols));
  text(padLine('Rata2 Tagihan/Inv', formatRupiah(summary.rataRataTagihanPerInv), cols));
  sep();

  // 3. Pembatalan
  push(0x1b, 0x45, 0x01);
  text('RINGKASAN PEMBATALAN');
  push(0x1b, 0x45, 0x00);
  text(padLine('Jumlah Invoices', String(summary.voidJumlahInvoices), cols));
  text(
    padLine(
      summary.voidJumlahItemQty > 0 ? `Jml Item (${summary.voidJumlahItemQty}x)` : 'Jumlah Item',
      formatRupiah(summary.voidJumlahItemNominal),
      cols
    )
  );
  push(0x1b, 0x45, 0x01);
  text(padLine('Total Batal', formatRupiah(summary.voidTotal), cols));
  push(0x1b, 0x45, 0x00);
  sep();

  // 4. Tipe Penjualan
  push(0x1b, 0x45, 0x01);
  text('TIPE PENJUALAN');
  push(0x1b, 0x45, 0x00);
  if (summary.salesByType.length === 0) {
    text(padLine('Normal', formatRupiah(0), cols));
  } else {
    for (const row of summary.salesByType) {
      text(padLine(row.label, formatRupiah(row.total), cols));
    }
  }
  push(0x1b, 0x45, 0x01);
  text(padLine('Total', formatRupiah(summary.salesByTypeTotal), cols));
  push(0x1b, 0x45, 0x00);
  sep();

  // 5. Tamu
  push(0x1b, 0x45, 0x01);
  text('RINGKASAN TAMU');
  push(0x1b, 0x45, 0x00);
  text(padLine('Total Tamu', String(summary.totalTamu), cols));
  text(padLine('Rata2 Orang/Hari', summary.rataRataOrangPerHari.toFixed(2), cols));
  text(padLine('Rata2 Jual/Orang', formatRupiah(summary.rataRataPenjualanPerOrang), cols));
  sep();

  // 6. Pembayaran
  push(0x1b, 0x45, 0x01);
  text('METODE PEMBAYARAN');
  push(0x1b, 0x45, 0x00);
  if (summary.paymentRows.length === 0) {
    text(padLine('Belum ada bayar (0)', formatRupiah(0), cols));
  } else {
    for (const pm of summary.paymentRows) {
      text(padLine(`${pm.method} (${pm.count})`, formatRupiah(pm.amount), cols));
    }
  }
  text(padLine(`Total Penjualan (${summary.jumlahInvoices})`, formatRupiah(summary.totalAkhir), cols));
  push(0x1b, 0x45, 0x01);
  text(padLine('Total', formatRupiah(summary.totalPaymentAmount), cols));
  push(0x1b, 0x45, 0x00);
  sep();

  // 7. Kategori / Produk
  if (mode === 'ringkas') {
    push(0x1b, 0x45, 0x01);
    text('KATEGORI (GROSS)');
    push(0x1b, 0x45, 0x00);
    if (summary.productGroups.length === 0) {
      text('Belum ada produk terjual');
    } else {
      for (const grp of summary.productGroups) {
        text(padLine(`${grp.category} (${grp.totalQty}x)`, formatRupiah(grp.totalGross), cols));
      }
      push(0x1b, 0x45, 0x01);
      text(padLine(`Total (${summary.totalProductQty}x)`, formatRupiah(summary.totalProductGross), cols));
      push(0x1b, 0x45, 0x00);
    }
  } else {
    push(0x1b, 0x45, 0x01);
    text('PRODUK TERJUAL (GROSS)');
    push(0x1b, 0x45, 0x00);
    if (summary.productGroups.length === 0) {
      text('Belum ada produk terjual');
    } else {
      for (const grp of summary.productGroups) {
        push(0x1b, 0x45, 0x01);
        text(grp.category);
        push(0x1b, 0x45, 0x00);
        for (const it of grp.items) {
          text(it.name);
          text(padLine(` ${it.priceTier} (${it.qty}x)`, formatRupiah(it.gross), cols));
        }
        push(0x1b, 0x45, 0x01);
        text(padLine(`Total (${grp.totalQty}x)`, formatRupiah(grp.totalGross), cols));
        push(0x1b, 0x45, 0x00);
      }
    }
  }
  sep();

  if (summary.totalExpenses > 0) {
    text(padLine('Total Pengeluaran', formatRupiah(summary.totalExpenses), cols));
  }
  push(0x1b, 0x61, 0x01);
  text(`Dicetak: ${formatDateTime(new Date().toISOString())}`);
  push(0x1b, 0x61, 0x00);
  text('\n\n');
  if (prefs.autoCut) {
    push(0x1d, 0x56, 0x41, 0x03);
  }

  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

export interface StockCardEscPosPayload {
  startDate: string;
  endDate: string;
  totalIn?: number;
  totalOut?: number;
  totalSale: number;
  movements: Array<{
    createdAt: string;
    targetName: string;
    label: string;
    qtyChangeText: string;
    qtyAfterText: string;
    note?: string;
  }>;
}

export function buildEscPosStockCard(
  payload: StockCardEscPosPayload,
  settings: POSSettings,
  paperSize: '58mm' | '80mm' = '58mm',
  prefsOverride?: BluetoothPrinterPrefs
): Uint8Array {
  const prefs = prefsOverride || getBluetoothPrefs();
  const cols = paperSize === '80mm' ? 48 : 32;
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const push = (...bytes: number[]) => chunks.push(new Uint8Array(bytes));
  const text = (str: string) => chunks.push(enc.encode(`${sanitizeAscii(str)}\n`));
  const sep = () => text('-'.repeat(cols));

  push(0x1b, 0x40);
  push(0x1b, 0x61, 0x01, 0x1b, 0x45, 0x01);
  text(settings.outletName || 'EZ POS');
  text('LAPORAN KARTU STOK');
  push(0x1b, 0x45, 0x00);
  text(`${payload.startDate} s/d ${payload.endDate}`);
  push(0x1b, 0x61, 0x00);
  sep();

  if (payload.totalIn !== undefined) {
    text(padLine('Total Stok Masuk', `+${payload.totalIn}`, cols));
  }
  if (payload.totalOut !== undefined) {
    text(padLine('Stok Keluar Manual', `-${payload.totalOut}`, cols));
  }
  text(padLine('Keluar Penjualan', `-${payload.totalSale}`, cols));
  text(padLine('Jumlah Mutasi', String(payload.movements.length), cols));
  sep();

  if (payload.movements.length === 0) {
    text('Belum ada mutasi stok');
  } else {
    const shown = payload.movements.slice(0, 80);
    for (const mv of shown) {
      push(0x1b, 0x45, 0x01);
      text(mv.targetName);
      push(0x1b, 0x45, 0x00);
      text(padLine(`${mv.label}`, mv.qtyChangeText, cols));
      text(padLine(formatDateTime(mv.createdAt).slice(0, 16), `Sisa ${mv.qtyAfterText}`, cols));
      if (mv.note && mv.note !== '-') {
        text(`Ket: ${mv.note}`);
      }
    }
    if (payload.movements.length > shown.length) {
      text(`... dan ${payload.movements.length - shown.length} mutasi lainnya`);
    }
  }

  sep();
  push(0x1b, 0x61, 0x01);
  text(`Dicetak: ${formatDateTime(new Date().toISOString())}`);
  push(0x1b, 0x61, 0x00);
  text('\n\n');
  if (prefs.autoCut) {
    push(0x1d, 0x56, 0x41, 0x03);
  }

  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

export function useBluetoothPrinter() {
  const [, setTick] = useState(0);
  const [prefs, setPrefs] = useState<BluetoothPrinterPrefs>(() => getBluetoothPrefs());

  useEffect(() => {
    const fn = () => setTick((t) => t + 1);
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);

  const connectNew = useCallback(async (): Promise<{
    ok: boolean;
    message: string;
    deviceId?: string;
    deviceName?: string;
  }> => {
    const nav = navigator as NavigatorWithBluetooth;
    if (!nav.bluetooth) {
      const msg = 'Browser ini belum mendukung Web Bluetooth (gunakan Chrome/Edge Android atau Desktop).';
      globalError = msg;
      notifyRegistryListeners();
      return { ok: false, message: msg };
    }

    globalConnecting = true;
    globalError = '';
    notifyRegistryListeners();

    try {
      const device = await nav.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: COMMON_PRINTER_SERVICES,
      });
      const ch = await resolveWritableCharacteristic(device);
      const name = device.name || `Printer (${device.id.slice(0, 6)})`;

      device.addEventListener('gattserverdisconnected', () => {
        const reg = deviceRegistry.get(device.id);
        if (reg) {
          reg.connected = false;
          reg.characteristic = null;
          notifyRegistryListeners();
        }
      });

      deviceRegistry.set(device.id, {
        id: device.id,
        name,
        device,
        characteristic: ch,
        connected: true,
      });
      if (!defaultBtDeviceId) defaultBtDeviceId = device.id;

      const nextPrefs = { ...getBluetoothPrefs(), lastDeviceName: name };
      saveBluetoothPrefs(nextPrefs);
      setPrefs(nextPrefs);

      globalConnecting = false;
      notifyRegistryListeners();
      return { ok: true, message: `Terhubung ke ${name}`, deviceId: device.id, deviceName: name };
    } catch (err) {
      const msg = (err as Error)?.message || 'Koneksi printer Bluetooth dibatalkan.';
      globalError = msg;
      globalConnecting = false;
      notifyRegistryListeners();
      return { ok: false, message: msg };
    }
  }, []);

  const connect = useCallback(async () => {
    return connectNew();
  }, [connectNew]);

  const disconnect = useCallback((deviceId?: string) => {
    if (deviceId) {
      const reg = deviceRegistry.get(deviceId);
      if (reg) {
        if (reg.device.gatt?.connected) reg.device.gatt.disconnect();
        reg.connected = false;
        reg.characteristic = null;
        deviceRegistry.delete(deviceId);
        if (defaultBtDeviceId === deviceId) {
          defaultBtDeviceId = Array.from(deviceRegistry.keys())[0] || '';
        }
      }
    } else {
      for (const reg of deviceRegistry.values()) {
        if (reg.device.gatt?.connected) reg.device.gatt.disconnect();
      }
      deviceRegistry.clear();
      defaultBtDeviceId = '';
    }
    notifyRegistryListeners();
  }, []);

  const setDefaultDevice = useCallback((deviceId: string) => {
    if (deviceRegistry.has(deviceId)) {
      defaultBtDeviceId = deviceId;
      notifyRegistryListeners();
    }
  }, []);

  const updatePrefs = useCallback((partial: Partial<BluetoothPrinterPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...partial };
      saveBluetoothPrefs(next);
      return next;
    });
  }, []);

  const printOrder = useCallback(
    async (
      order: Order,
      settings: POSSettings,
      paperSize: '58mm' | '80mm' = '58mm',
      isPreBill = false,
      deviceId?: string
    ) => {
      return printReceiptViaBluetooth(order, settings, paperSize, isPreBill, deviceId);
    },
    []
  );

  const printTest = useCallback(
    async (settings: POSSettings, paperSize: '58mm' | '80mm' = '58mm') => {
      const currentPrefs = getBluetoothPrefs();
      let bytes = buildEscPosTestPrint(settings, 'Printer Utama', paperSize, {
        ...currentPrefs,
        paperSize,
      });
      if (currentPrefs.openCashDrawer) {
        bytes = appendCashDrawerPulse(bytes, currentPrefs.cashDrawerPin === 5 ? 5 : 2);
      }
      return printRawViaBluetooth(bytes);
    },
    []
  );

  const devices: BluetoothPrinterDeviceEntry[] = Array.from(deviceRegistry.values()).map((d) => ({
    id: d.id,
    name: d.name,
    connected: d.connected,
  }));

  const defaultDev =
    (defaultBtDeviceId ? deviceRegistry.get(defaultBtDeviceId) : undefined) ||
    Array.from(deviceRegistry.values()).find((d) => d.connected);

  return {
    supported: isWebBluetoothSupported(),
    connected: devices.some((d) => d.connected),
    connecting: globalConnecting,
    printing: globalPrinting,
    deviceName: defaultDev?.name || prefs.lastDeviceName || '',
    devices,
    defaultDeviceId: defaultBtDeviceId,
    prefs,
    error: globalError,
    connect,
    connectNew,
    disconnect,
    setDefaultDevice,
    updatePrefs,
    printOrder,
    printTest,
  };
}
