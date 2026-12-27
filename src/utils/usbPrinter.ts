import { useCallback, useEffect, useState } from 'react';

export interface UsbPrinterDeviceInfo {
  id: string;
  name: string;
  vendorId: number;
  productId: number;
  serialNumber?: string;
  connected: boolean;
}

interface UsbEndpointLike {
  endpointNumber: number;
  direction: 'in' | 'out';
  type: 'bulk' | 'interrupt' | 'isochronous';
}

interface UsbAlternateLike {
  interfaceClass: number;
  endpoints: UsbEndpointLike[];
}

interface UsbInterfaceLike {
  interfaceNumber: number;
  alternates: UsbAlternateLike[];
  claimed?: boolean;
}

interface UsbConfigurationLike {
  configurationValue: number;
  interfaces: UsbInterfaceLike[];
}

interface UsbDeviceLike {
  vendorId: number;
  productId: number;
  productName?: string;
  manufacturerName?: string;
  serialNumber?: string;
  opened: boolean;
  configuration?: UsbConfigurationLike | null;
  configurations?: UsbConfigurationLike[];
  open: () => Promise<void>;
  close: () => Promise<void>;
  selectConfiguration: (configurationValue: number) => Promise<void>;
  claimInterface: (interfaceNumber: number) => Promise<void>;
  releaseInterface: (interfaceNumber: number) => Promise<void>;
  transferOut: (endpointNumber: number, data: BufferSource) => Promise<{ status: string }>;
}

interface NavigatorWithUsb extends Navigator {
  usb?: {
    getDevices: () => Promise<UsbDeviceLike[]>;
    requestDevice: (opts: {
      filters: Array<{ classCode?: number; vendorId?: number }>;
    }) => Promise<UsbDeviceLike>;
    addEventListener: (event: 'connect' | 'disconnect', cb: () => void) => void;
    removeEventListener: (event: 'connect' | 'disconnect', cb: () => void) => void;
  };
}

const PRINTER_USB_FILTERS: Array<{ classCode?: number; vendorId?: number }> = [
  { classCode: 7 }, // Standard USB Printer Class
  { vendorId: 0x04b8 }, // Epson
  { vendorId: 0x0519 }, // Star Micronics
  { vendorId: 0x0fe6 }, // ICS Advent / Xprinter / POS58
  { vendorId: 0x0483 }, // STMicroelectronics thermal printers
  { vendorId: 0x1fc9 }, // NXP thermal printers
  { vendorId: 0x1504 }, // Bixolon
  { vendorId: 0x0416 }, // Winbond / Xprinter
  { vendorId: 0x20d1 }, // HPRT / SimpSon
  { vendorId: 0x28e9 }, // Rongta / Gprinter
  { vendorId: 0x0dd4 }, // Custom Engineering
  { vendorId: 0x1a86 }, // QinHeng CH340 USB-Serial
  { vendorId: 0x0a5f }, // Zebra Label Printers
];

export function isWebUsbSupported(): boolean {
  if (typeof navigator === 'undefined') return false;
  return Boolean((navigator as NavigatorWithUsb).usb);
}

export function getUsbDeviceId(dev: UsbDeviceLike): string {
  return `${dev.vendorId}:${dev.productId}:${dev.serialNumber || '0'}`;
}

export function formatUsbDeviceName(dev: UsbDeviceLike): string {
  const parts = [dev.manufacturerName, dev.productName]
    .map((s) => (s || '').trim())
    .filter(Boolean);
  if (parts.length > 0) return parts.join(' ');
  return `USB Printer (${dev.vendorId.toString(16)}:${dev.productId.toString(16)})`;
}

export async function getDetectedUsbPrinters(): Promise<UsbPrinterDeviceInfo[]> {
  const nav = navigator as NavigatorWithUsb;
  if (!nav.usb) return [];
  try {
    const devs = await nav.usb.getDevices();
    return devs.map((d) => ({
      id: getUsbDeviceId(d),
      name: formatUsbDeviceName(d),
      vendorId: d.vendorId,
      productId: d.productId,
      serialNumber: d.serialNumber,
      connected: true,
    }));
  } catch {
    return [];
  }
}

export async function requestUsbPrinter(): Promise<{
  ok: boolean;
  device?: UsbPrinterDeviceInfo;
  message: string;
}> {
  const nav = navigator as NavigatorWithUsb;
  if (!nav.usb) {
    return {
      ok: false,
      message: 'WebUSB tidak didukung di browser ini. Gunakan Chrome / Edge Desktop atau Android.',
    };
  }
  try {
    const dev = await nav.usb.requestDevice({ filters: PRINTER_USB_FILTERS });
    const info: UsbPrinterDeviceInfo = {
      id: getUsbDeviceId(dev),
      name: formatUsbDeviceName(dev),
      vendorId: dev.vendorId,
      productId: dev.productId,
      serialNumber: dev.serialNumber,
      connected: true,
    };
    return {
      ok: true,
      device: info,
      message: `Printer USB "${info.name}" berhasil terdeteksi.`,
    };
  } catch (err) {
    const msg = (err as Error)?.message || '';
    if (msg.toLowerCase().includes('no device selected') || msg.toLowerCase().includes('abort')) {
      return { ok: false, message: 'Pemilihan perangkat USB dibatalkan.' };
    }
    return { ok: false, message: msg || 'Gagal menghubungkan printer USB.' };
  }
}

export async function printRawViaUsb(
  bytes: Uint8Array,
  usbDeviceId?: string,
  disconnectAfterPrint = false
): Promise<{ ok: boolean; message: string; deviceName?: string; noPrinterConnected?: boolean }> {
  const nav = navigator as NavigatorWithUsb;
  if (!nav.usb) {
    return {
      ok: false,
      noPrinterConnected: true,
      message: 'WebUSB tidak didukung pada browser perangkat ini.',
    };
  }

  let devs: UsbDeviceLike[] = [];
  try {
    devs = await nav.usb.getDevices();
  } catch {
    devs = [];
  }

  const target =
    (usbDeviceId ? devs.find((d) => getUsbDeviceId(d) === usbDeviceId) : undefined) || devs[0];

  if (!target) {
    return {
      ok: false,
      noPrinterConnected: true,
      message:
        'Printer USB belum terdeteksi atau belum diberi izin. Colokkan kabel USB lalu klik "Deteksi / Pilih USB" di Pengaturan Printer.',
    };
  }

  const name = formatUsbDeviceName(target);
  let claimedInterface: number | null = null;
  try {
    if (!target.opened) {
      await target.open();
    }
    if (!target.configuration) {
      const firstCfg = target.configurations?.[0]?.configurationValue || 1;
      await target.selectConfiguration(firstCfg);
    }

    const interfaces = target.configuration?.interfaces || [];
    let outEndpoint: number | null = null;
    for (const iface of interfaces) {
      for (const alt of iface.alternates || []) {
        const ep = alt.endpoints?.find((e) => e.direction === 'out' && e.type === 'bulk') ||
          alt.endpoints?.find((e) => e.direction === 'out');
        if (ep) {
          claimedInterface = iface.interfaceNumber;
          outEndpoint = ep.endpointNumber;
          break;
        }
      }
      if (outEndpoint !== null) break;
    }

    if (claimedInterface === null || outEndpoint === null) {
      return {
        ok: false,
        deviceName: name,
        message: `Endpoint cetak USB tidak ditemukan pada ${name}.`,
      };
    }

    await target.claimInterface(claimedInterface);
    const copyBuffer = new Uint8Array(bytes.byteLength);
    copyBuffer.set(bytes);
    await target.transferOut(outEndpoint, copyBuffer.buffer);

    if (disconnectAfterPrint) {
      try {
        await target.releaseInterface(claimedInterface);
      } catch {
        // ignore release errors
      }
      try {
        await target.close();
      } catch {
        // ignore close errors
      }
    }

    return { ok: true, deviceName: name, message: `Berhasil mencetak via USB ke ${name}.` };
  } catch (err) {
    return {
      ok: false,
      deviceName: name,
      message: (err as Error)?.message || `Gagal mencetak via USB ke ${name}.`,
    };
  } finally {
    if (disconnectAfterPrint && claimedInterface !== null && target.opened) {
      try {
        await target.releaseInterface(claimedInterface);
        await target.close();
      } catch {
        // ignore cleanup errors
      }
    }
  }
}

export function useUsbPrinters() {
  const [devices, setDevices] = useState<UsbPrinterDeviceInfo[]>([]);
  const supported = isWebUsbSupported();

  const refresh = useCallback(async () => {
    if (!supported) return [];
    const list = await getDetectedUsbPrinters();
    setDevices(list);
    return list;
  }, [supported]);

  useEffect(() => {
    if (!supported) return;
    void refresh();
    const nav = navigator as NavigatorWithUsb;
    const onChange = () => {
      void refresh();
    };
    nav.usb?.addEventListener('connect', onChange);
    nav.usb?.addEventListener('disconnect', onChange);
    return () => {
      nav.usb?.removeEventListener('connect', onChange);
      nav.usb?.removeEventListener('disconnect', onChange);
    };
  }, [supported, refresh]);

  return {
    supported,
    devices,
    refresh,
    requestPrinter: async () => {
      const res = await requestUsbPrinter();
      await refresh();
      return res;
    },
  };
}
