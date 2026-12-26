import { useEffect, useState } from 'react';
import {
  BarcodeFormat,
  BinaryBitmap,
  DecodeHintType,
  HybridBinarizer,
  MultiFormatReader,
  RGBLuminanceSource,
} from '@zxing/library';
import jsQR from 'jsqr';

export type BarcodeScanSource = 'spp' | 'hid' | 'camera';

export interface SppScannerSnapshot {
  supported: boolean;
  connected: boolean;
  connecting: boolean;
  portLabel: string;
  baudRate: number;
  error: string;
  lastScannedCode: string;
  lastScanSource: BarcodeScanSource | null;
  lastScanAt: string | null;
}

interface SerialPortLike {
  open: (options: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  getInfo?: () => { usbVendorId?: number; usbProductId?: number };
  addEventListener?: (type: string, listener: () => void) => void;
}

type StateListener = () => void;
type ScanEventListener = (code: string, source: BarcodeScanSource) => void;

let activePort: SerialPortLike | null = null;
let activeReader: ReadableStreamDefaultReader<string> | null = null;
let pipeAbort: AbortController | null = null;
let readLoopActive = false;

let sppConnected = false;
let sppConnecting = false;
let sppPortLabel = '';
let sppBaudRate = 9600;
let sppError = '';
let lastScannedCode = '';
let lastScanSource: BarcodeScanSource | null = null;
let lastScanAt: string | null = null;

const stateListeners = new Set<StateListener>();
const scanListeners = new Set<ScanEventListener>();

function notifyStateListeners() {
  stateListeners.forEach((fn) => fn());
}

export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator;
}

export function emitBarcodeScan(code: string, source: BarcodeScanSource) {
  const clean = code.replace(/[\r\n\x00-\x1F\x7F]/g, '').trim();
  if (!clean) return;
  lastScannedCode = clean;
  lastScanSource = source;
  lastScanAt = new Date().toISOString();
  notifyStateListeners();
  scanListeners.forEach((fn) => fn(clean, source));
}

export function subscribeBarcodeScans(listener: ScanEventListener): () => void {
  scanListeners.add(listener);
  return () => {
    scanListeners.delete(listener);
  };
}

export function getSppScannerSnapshot(): SppScannerSnapshot {
  return {
    supported: isWebSerialSupported(),
    connected: sppConnected,
    connecting: sppConnecting,
    portLabel: sppPortLabel,
    baudRate: sppBaudRate,
    error: sppError,
    lastScannedCode,
    lastScanSource,
    lastScanAt,
  };
}

function formatSerialPortLabel(port: SerialPortLike): string {
  const info = port.getInfo?.();
  if (info?.usbVendorId && info?.usbProductId) {
    const vid = info.usbVendorId.toString(16).padStart(4, '0').toUpperCase();
    const pid = info.usbProductId.toString(16).padStart(4, '0').toUpperCase();
    return `Serial Port (${vid}:${pid})`;
  }
  return 'Bluetooth SPP / Serial Scanner';
}

export async function disconnectSppScanner(): Promise<void> {
  readLoopActive = false;
  try {
    if (activeReader) {
      await activeReader.cancel().catch(() => undefined);
      activeReader.releaseLock();
      activeReader = null;
    }
  } catch {
    activeReader = null;
  }
  try {
    if (pipeAbort) {
      pipeAbort.abort();
      pipeAbort = null;
    }
  } catch {
    pipeAbort = null;
  }
  try {
    if (activePort) {
      await activePort.close().catch(() => undefined);
      activePort = null;
    }
  } catch {
    activePort = null;
  }
  sppConnected = false;
  sppConnecting = false;
  sppPortLabel = '';
  notifyStateListeners();
}

export async function connectSppScanner(
  baudRate = 9600
): Promise<{ ok: boolean; message: string }> {
  if (!isWebSerialSupported()) {
    const msg =
      'Web Serial (SPP) belum didukung di browser ini. Gunakan Chrome/Edge Desktop atau browser dengan Web Serial API.';
    sppError = msg;
    notifyStateListeners();
    return { ok: false, message: msg };
  }

  sppConnecting = true;
  sppError = '';
  sppBaudRate = baudRate;
  notifyStateListeners();

  try {
    if (activePort) {
      await disconnectSppScanner();
    }
    const serialNav = navigator as unknown as {
      serial: { requestPort: () => Promise<SerialPortLike> };
    };
    const port = await serialNav.serial.requestPort();

    try {
      await port.open({ baudRate });
    } catch (openErr) {
      const msg = (openErr as Error)?.message || '';
      if (!/already open/i.test(msg)) {
        throw openErr;
      }
    }

    activePort = port;
    sppPortLabel = formatSerialPortLabel(port);
    sppConnected = true;
    sppConnecting = false;
    sppError = '';
    notifyStateListeners();

    port.addEventListener?.('disconnect', () => {
      void disconnectSppScanner();
    });

    if (port.readable) {
      readLoopActive = true;
      const decoder = new TextDecoderStream();
      const abortCtrl = new AbortController();
      pipeAbort = abortCtrl;

      void port.readable
        .pipeTo(decoder.writable as unknown as WritableStream<Uint8Array>, {
          signal: abortCtrl.signal,
        })
        .catch(() => undefined);

      const reader = decoder.readable.getReader();
      activeReader = reader;

      let buffer = '';
      let flushTimer: ReturnType<typeof setTimeout> | null = null;

      const flushBuffer = () => {
        if (flushTimer) {
          clearTimeout(flushTimer);
          flushTimer = null;
        }
        const trimmed = buffer.replace(/[\r\n\x00-\x1F\x7F]/g, '').trim();
        buffer = '';
        if (trimmed) {
          emitBarcodeScan(trimmed, 'spp');
        }
      };

      void (async () => {
        try {
          while (readLoopActive) {
            const { value, done } = await reader.read();
            if (done) break;
            if (!value) continue;
            buffer += value;

            const parts = buffer.split(/[\r\n]+/);
            if (parts.length > 1) {
              for (let i = 0; i < parts.length - 1; i++) {
                const seg = parts[i].trim();
                if (seg) emitBarcodeScan(seg, 'spp');
              }
              buffer = parts[parts.length - 1];
            }

            if (flushTimer) clearTimeout(flushTimer);
            if (buffer.trim()) {
              flushTimer = setTimeout(flushBuffer, 110);
            }
          }
        } catch {
          // Ignore read abort on manual disconnect
        } finally {
          if (flushTimer) clearTimeout(flushTimer);
          if (readLoopActive) {
            await disconnectSppScanner();
          }
        }
      })();
    }

    return { ok: true, message: `Scanner SPP terhubung (${sppPortLabel}).` };
  } catch (err) {
    const rawMsg = (err as Error)?.message || '';
    const msg = /no port selected|cancelled|aborted/i.test(rawMsg)
      ? 'Pemilihan port scanner SPP dibatalkan.'
      : rawMsg || 'Gagal menghubungkan scanner SPP.';
    sppError = msg;
    sppConnected = false;
    sppConnecting = false;
    notifyStateListeners();
    return { ok: false, message: msg };
  }
}

export function useBarcodeScanner() {
  const [snap, setSnap] = useState<SppScannerSnapshot>(() => getSppScannerSnapshot());

  useEffect(() => {
    const update = () => setSnap(getSppScannerSnapshot());
    stateListeners.add(update);
    update();
    return () => {
      stateListeners.delete(update);
    };
  }, []);

  return {
    ...snap,
    connect: connectSppScanner,
    disconnect: disconnectSppScanner,
    testSppScan: (code: string) => emitBarcodeScan(code, 'spp'),
  };
}

// === Camera 1D & 2D Barcode Decoder ===
const SUPPORTED_FORMATS = [
  BarcodeFormat.EAN_13,
  BarcodeFormat.EAN_8,
  BarcodeFormat.UPC_A,
  BarcodeFormat.UPC_E,
  BarcodeFormat.CODE_128,
  BarcodeFormat.CODE_39,
  BarcodeFormat.CODE_93,
  BarcodeFormat.ITF,
  BarcodeFormat.CODABAR,
  BarcodeFormat.QR_CODE,
];

let sharedZxingReader: MultiFormatReader | null = null;
function getZxingReader(): MultiFormatReader {
  if (!sharedZxingReader) {
    const hints = new Map<DecodeHintType, unknown>();
    hints.set(DecodeHintType.POSSIBLE_FORMATS, SUPPORTED_FORMATS);
    hints.set(DecodeHintType.TRY_HARDER, true);
    const reader = new MultiFormatReader();
    reader.setHints(hints);
    sharedZxingReader = reader;
  }
  return sharedZxingReader;
}

interface NativeBarcodeDetector {
  detect: (source: HTMLCanvasElement | ImageBitmap | HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
}

let sharedNativeDetector: NativeBarcodeDetector | null | undefined;
function getNativeBarcodeDetector(): NativeBarcodeDetector | null {
  if (sharedNativeDetector !== undefined) return sharedNativeDetector;
  try {
    const win = window as unknown as {
      BarcodeDetector?: new (opts?: { formats?: string[] }) => NativeBarcodeDetector;
    };
    if (win.BarcodeDetector) {
      sharedNativeDetector = new win.BarcodeDetector({
        formats: [
          'ean_13',
          'ean_8',
          'upc_a',
          'upc_e',
          'code_128',
          'code_39',
          'code_93',
          'itf',
          'codabar',
          'qr_code',
        ],
      });
      return sharedNativeDetector;
    }
  } catch {
    // Fallback to ZXing
  }
  sharedNativeDetector = null;
  return null;
}

export async function decodeBarcodeFromCanvas(canvas: HTMLCanvasElement): Promise<string | null> {
  // 1. Fast native BarcodeDetector when available (Chrome/Android)
  const nativeDetector = getNativeBarcodeDetector();
  if (nativeDetector) {
    try {
      const results = await nativeDetector.detect(canvas);
      const found = results.find((r) => r.rawValue && r.rawValue.trim().length > 0);
      if (found?.rawValue) {
        return found.rawValue.trim();
      }
    } catch {
      // Continue to ZXing fallback
    }
  }

  // 2. Universal ZXing 1D + 2D decoder
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || w <= 0 || h <= 0) return null;

  const imgData = ctx.getImageData(0, 0, w, h);
  const rgba = imgData.data;

  const luminances = new Uint8ClampedArray(w * h);
  for (let i = 0, p = 0; i < luminances.length; i++, p += 4) {
    luminances[i] = (rgba[p] + rgba[p + 1] * 2 + rgba[p + 2]) >> 2;
  }

  try {
    const source = new RGBLuminanceSource(luminances, w, h);
    const bitmap = new BinaryBitmap(new HybridBinarizer(source));
    const result = getZxingReader().decode(bitmap);
    const text = result.getText()?.trim();
    if (text) return text;
  } catch {
    // Not found by ZXing on this frame
  }

  // 3. jsQR fast check for dense QR codes
  try {
    const qr = jsQR(rgba, w, h, { inversionAttempts: 'attemptBoth' });
    if (qr?.data?.trim()) return qr.data.trim();
  } catch {
    // Ignore
  }

  return null;
}
