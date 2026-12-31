export type NativePlatform = 'windows' | 'android';

export interface NativePrintResult {
  ok: boolean;
  message: string;
}

export interface NativeDiscoveredPrinter {
  ip: string;
  port: number;
  source?: string;
}

export interface NativeScanResult {
  ok: boolean;
  subnet?: string;
  printers: NativeDiscoveredPrinter[];
  message?: string;
}

interface ElectronNativeBridge {
  platform: 'windows';
  version?: string;
  printTcp: (ip: string, port: number, dataBase64: string) => Promise<NativePrintResult>;
  scanLan: (port?: number) => Promise<NativeScanResult>;
}

interface AndroidNativeBridge {
  getPlatform?: () => string;
  getVersionName?: () => string;
  printHtml?: (jobName: string, htmlContent: string) => void;
  printTcp: (callbackId: string, ip: string, port: number, dataBase64: string) => void;
  scanLan: (callbackId: string, port: number) => void;
}

declare global {
  interface Window {
    ezposNative?: ElectronNativeBridge;
    EzPosAndroidBridge?: AndroidNativeBridge;
    __ezposNativeCb?: (callbackId: string, payload: unknown) => void;
  }
}

const pendingCallbacks = new Map<
  string,
  {
    resolve: (val: unknown) => void;
    timer: ReturnType<typeof setTimeout>;
  }
>();

let cbCounter = 0;

function ensureAndroidCallbackDispatcher() {
  if (typeof window === 'undefined') return;
  if (window.__ezposNativeCb) return;
  window.__ezposNativeCb = (callbackId: string, payload: unknown) => {
    const entry = pendingCallbacks.get(callbackId);
    if (!entry) return;
    clearTimeout(entry.timer);
    pendingCallbacks.delete(callbackId);
    entry.resolve(payload);
  };
}

function callAndroidAsync<T>(
  timeoutMs: number,
  fallbackValue: T,
  invoke: (callbackId: string) => void
): Promise<T> {
  ensureAndroidCallbackDispatcher();
  const id = `cb_${Date.now()}_${++cbCounter}`;
  return new Promise<T>((resolve) => {
    const timer = setTimeout(() => {
      pendingCallbacks.delete(id);
      resolve(fallbackValue);
    }, timeoutMs);
    pendingCallbacks.set(id, {
      resolve: (val) => resolve((val as T) ?? fallbackValue),
      timer,
    });
    try {
      invoke(id);
    } catch (err) {
      clearTimeout(timer);
      pendingCallbacks.delete(id);
      console.warn('Android native bridge invocation failed:', err);
      resolve(fallbackValue);
    }
  });
}

function uint8ToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

export function getNativePlatform(): NativePlatform | null {
  if (typeof window === 'undefined') return null;
  if (window.ezposNative && typeof window.ezposNative.printTcp === 'function') {
    return 'windows';
  }
  if (window.EzPosAndroidBridge && typeof window.EzPosAndroidBridge.printTcp === 'function') {
    return 'android';
  }
  return null;
}

export function isNativeApp(): boolean {
  return getNativePlatform() !== null;
}

export function getNativePlatformLabel(): string | null {
  const p = getNativePlatform();
  if (p === 'windows') return 'Windows Desktop';
  if (p === 'android') return 'Android App';
  return null;
}

export function getNativeAppVersion(): string | null {
  if (typeof window === 'undefined') return null;
  if (window.ezposNative?.version && typeof window.ezposNative.version === 'string') {
    return window.ezposNative.version.trim() || null;
  }
  if (window.EzPosAndroidBridge && typeof window.EzPosAndroidBridge.getVersionName === 'function') {
    try {
      const v = window.EzPosAndroidBridge.getVersionName();
      return typeof v === 'string' && v.trim() ? v.trim() : null;
    } catch {
      return null;
    }
  }
  return null;
}

export async function printTcpNative(
  ip: string,
  port: number,
  bytes: Uint8Array
): Promise<NativePrintResult> {
  const cleanIp = ip.trim();
  const cleanPort = Math.max(1, Math.min(65535, Math.round(port) || 9100));
  const base64 = uint8ToBase64(bytes);

  if (typeof window !== 'undefined' && window.ezposNative?.printTcp) {
    try {
      const res = await window.ezposNative.printTcp(cleanIp, cleanPort, base64);
      if (res && typeof res.ok === 'boolean') return res;
      return { ok: false, message: 'Respons bridge desktop tidak valid.' };
    } catch (err) {
      return {
        ok: false,
        message: (err as Error)?.message || 'Gagal mengirim TCP langsung dari aplikasi Windows.',
      };
    }
  }

  if (typeof window !== 'undefined' && window.EzPosAndroidBridge?.printTcp) {
    return callAndroidAsync<NativePrintResult>(
      7500,
      { ok: false, message: `Timeout koneksi TCP ke ${cleanIp}:${cleanPort}.` },
      (cbId) => window.EzPosAndroidBridge!.printTcp(cbId, cleanIp, cleanPort, base64)
    );
  }

  return {
    ok: false,
    message: 'Cetak TCP langsung hanya tersedia di aplikasi EZ POS (.msi / .apk).',
  };
}

export async function scanLanNative(port = 9100): Promise<NativeScanResult> {
  const cleanPort = Math.max(1, Math.min(65535, Math.round(port) || 9100));

  if (typeof window !== 'undefined' && window.ezposNative?.scanLan) {
    try {
      const res = await window.ezposNative.scanLan(cleanPort);
      if (res && Array.isArray(res.printers)) return res;
      return { ok: false, printers: [], message: 'Hasil pemindaian desktop tidak valid.' };
    } catch (err) {
      return {
        ok: false,
        printers: [],
        message: (err as Error)?.message || 'Gagal memindai jaringan lokal.',
      };
    }
  }

  if (typeof window !== 'undefined' && window.EzPosAndroidBridge?.scanLan) {
    return callAndroidAsync<NativeScanResult>(
      15000,
      { ok: false, printers: [], message: 'Pemindaian WiFi timeout.' },
      (cbId) => window.EzPosAndroidBridge!.scanLan(cbId, cleanPort)
    );
  }

  return {
    ok: false,
    printers: [],
    message: 'Pemindaian LAN langsung hanya tersedia di aplikasi EZ POS (.msi / .apk).',
  };
}

export function canPrintHtmlNative(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.EzPosAndroidBridge?.printHtml === 'function'
  );
}

/**
 * Mencetak dokumen HTML laporan secara andal di semua platform:
 * - Android APK: menggunakan native Android PrintManager (bebas bug window.print()).
 * - Web / Windows Electron: menggunakan iframe tersembunyi (bebas popup blocker).
 */
export function printHtmlDocument(title: string, html: string): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;

  if (canPrintHtmlNative()) {
    try {
      window.EzPosAndroidBridge!.printHtml!(title || 'Laporan EZ POS', html);
      return true;
    } catch (err) {
      console.warn('Android printHtml failed:', err);
    }
  }

  try {
    const existing = document.getElementById('ezpos-hidden-print-frame');
    if (existing) existing.remove();

    const iframe = document.createElement('iframe');
    iframe.id = 'ezpos-hidden-print-frame';
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';
    document.body.appendChild(iframe);

    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc || !iframe.contentWindow) {
      iframe.remove();
      return false;
    }

    doc.open();
    doc.write(html);
    doc.close();

    let printed = false;
    const triggerPrint = () => {
      if (printed) return;
      printed = true;
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch (err) {
        console.warn('Iframe print failed:', err);
      } finally {
        setTimeout(() => {
          iframe.remove();
        }, 60000);
      }
    };

    iframe.onload = () => setTimeout(triggerPrint, 120);
    setTimeout(triggerPrint, 350);
    return true;
  } catch (err) {
    console.warn('printHtmlDocument failed:', err);
    return false;
  }
}
