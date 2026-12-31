import {
  Order,
  POSSettings,
  PrinterArea,
  PrinterModule,
  PrinterSlotConfig,
} from '../types/pos';
import {
  appendCashDrawerPulse,
  buildCashDrawerPulse,
  buildEscPosOrderReceipt,
  buildEscPosTestPrint,
  formatBluetoothPrinterError,
  getBluetoothPrefs,
  orderHasCashPayment,
  printRawViaBluetooth,
} from './bluetoothPrinter';
import {
  buildLabelStickerJobs,
  buildTestLabelJobs,
} from './labelPrinter';
import { sendBytesViaNetwork } from './tenantPrinter';
import { printRawViaUsb } from './usbPrinter';

export const PRINTER_MODULE_LABELS: Array<{ id: PrinterModule; label: string; group: 'bt' | 'net' | 'usb' }> = [
  { id: 'bluetooth_general', label: 'Bluetooth General', group: 'bt' },
  { id: 'bluetooth_general_l', label: 'Bluetooth General L (Large)', group: 'bt' },
  { id: 'network', label: 'Network (LAN)', group: 'net' },
  { id: 'network_l', label: 'Network L (Large)', group: 'net' },
  { id: 'wifi', label: 'WiFi', group: 'net' },
  { id: 'usb', label: 'USB', group: 'usb' },
];

export function isBluetoothModule(mod?: PrinterModule): boolean {
  return !mod || mod === 'bluetooth_general' || mod === 'bluetooth_general_l';
}

export function isNetworkModule(mod?: PrinterModule): boolean {
  return mod === 'network' || mod === 'network_l' || mod === 'wifi';
}

export function isUsbModule(mod?: PrinterModule): boolean {
  return mod === 'usb';
}

export function resolvePrinterSlotConfig(
  settings: POSSettings,
  slotName: 'main' | 'co' | 'label',
  printerAreas: PrinterArea[] = []
): PrinterSlotConfig {
  const btPrefs = getBluetoothPrefs();

  if (slotName === 'main') {
    const base = settings.mainPrinterConfig;
    if (base) {
      return {
        ...base,
        enabled: base.enabled !== false,
        printerType: base.printerType || 'thermal',
        printerModule: base.printerModule || 'bluetooth_general',
        paperSize: base.paperSize || btPrefs.paperSize || '58mm',
        copyCount: Math.max(1, Math.round(base.copyCount || 1)),
        autoPrintOnPayment:
          base.autoPrintOnPayment !== undefined
            ? base.autoPrintOnPayment
            : Boolean(settings.autoPrintMain),
      };
    }

    const legacyNet =
      settings.primaryPrinterMode === 'network'
        ? printerAreas.find(
            (a) =>
              a.active &&
              (a.id === settings.primaryNetworkPrinterId ||
                a.connectionType === 'LAN' ||
                a.connectionType === 'WiFi')
          )
        : undefined;

    return {
      enabled: true,
      printerType: 'thermal',
      printerModule: legacyNet
        ? legacyNet.connectionType === 'WiFi'
          ? 'wifi'
          : 'network'
        : 'bluetooth_general',
      paperSize: legacyNet?.paperSize || btPrefs.paperSize || '58mm',
      bluetoothDeviceId: settings.mainPrinterDeviceId || undefined,
      ipAddress: legacyNet?.ipAddress || '',
      port: legacyNet?.port || 9100,
      transportMode: legacyNet?.transportMode || 'bridge',
      bridgeUrl: legacyNet?.bridgeUrl || 'http://localhost:9101/print',
      disconnectAfterPrint: btPrefs.autoDisconnectAfterPrint,
      openCashDrawer: Boolean(btPrefs.openCashDrawer),
      cashDrawerPin: btPrefs.cashDrawerPin === 5 ? 5 : 2,
      copyCount: 1,
      autoCut: legacyNet?.autoCut ?? btPrefs.autoCut,
      autoPrintOnPayment: Boolean(settings.autoPrintMain),
    };
  }

  if (slotName === 'co') {
    const base = settings.coPrinterConfig;
    if (base) {
      return {
        ...base,
        enabled: base.enabled !== false,
        printerType: base.printerType || 'thermal',
        printerModule: base.printerModule || 'bluetooth_general',
        paperSize: base.paperSize || btPrefs.paperSize || '58mm',
        copyCount: Math.max(1, Math.round(base.copyCount || 1)),
        autoPrintOnOrder:
          base.autoPrintOnOrder !== undefined
            ? base.autoPrintOnOrder
            : settings.autoPrintCO !== false,
      };
    }
    return {
      enabled: true,
      printerType: 'thermal',
      printerModule: 'bluetooth_general',
      paperSize: btPrefs.paperSize || '58mm',
      bluetoothDeviceId:
        settings.coPrinterDeviceId && settings.coPrinterDeviceId !== 'none'
          ? settings.coPrinterDeviceId
          : undefined,
      ipAddress: '',
      port: 9100,
      transportMode: 'bridge',
      bridgeUrl: 'http://localhost:9101/print',
      disconnectAfterPrint: btPrefs.autoDisconnectAfterPrint,
      copyCount: 1,
      autoCut: btPrefs.autoCut,
      autoPrintOnOrder: settings.autoPrintCO !== false,
    };
  }

  // label
  const base = settings.labelPrinterConfig;
  return {
    enabled: Boolean(base?.enabled),
    printerType: base?.printerType || 'label',
    printerModule: base?.printerModule || 'bluetooth_general',
    paperSize: base?.paperSize || '58mm',
    labelSize: base?.labelSize || '40x30mm',
    labelProtocol: base?.labelProtocol || 'tspl',
    bluetoothDeviceId: base?.bluetoothDeviceId,
    bluetoothDeviceName: base?.bluetoothDeviceName,
    ipAddress: base?.ipAddress || '',
    port: base?.port || 9100,
    transportMode: base?.transportMode || 'bridge',
    bridgeUrl: base?.bridgeUrl || 'http://localhost:9101/print',
    usbDeviceId: base?.usbDeviceId,
    usbDeviceName: base?.usbDeviceName,
    disconnectAfterPrint: Boolean(base?.disconnectAfterPrint),
    copyCount: Math.max(1, Math.round(base?.copyCount || 1)),
    feedLines: base?.feedLines,
    autoCut: base?.autoCut !== false,
    autoPrintOnOrder: Boolean(base?.autoPrintOnOrder),
  };
}

function insertFeedLines(bytes: Uint8Array, feedLines?: number): Uint8Array {
  const count = Math.max(0, Math.min(10, Math.round(feedLines || 0)));
  if (count <= 0) return bytes;
  const feed = new Uint8Array(count).fill(0x0a);
  // Insert right before trailing GS V auto-cut command if present
  const len = bytes.length;
  const hasCut4 = len >= 4 && bytes[len - 4] === 0x1d && bytes[len - 3] === 0x56;
  const hasCut3 = !hasCut4 && len >= 3 && bytes[len - 3] === 0x1d && bytes[len - 2] === 0x56;
  const cutIdx = hasCut4 ? len - 4 : hasCut3 ? len - 3 : len;
  const out = new Uint8Array(len + feed.length);
  out.set(bytes.subarray(0, cutIdx), 0);
  out.set(feed, cutIdx);
  if (cutIdx < len) {
    out.set(bytes.subarray(cutIdx), cutIdx + feed.length);
  }
  return out;
}

export interface DispatchSlotOptions {
  kickDrawer?: boolean;
  drawerPin?: 2 | 5;
  overrideCopies?: number;
}

export async function dispatchBytesToSlot(
  slot: PrinterSlotConfig,
  bytes: Uint8Array,
  roleLabel: string,
  options?: DispatchSlotOptions
): Promise<{ ok: boolean; message: string; noPrinterConnected?: boolean }> {
  const copies = Math.max(
    1,
    Math.min(10, Math.round(options?.overrideCopies ?? slot.copyCount ?? 1))
  );
  const disconnectAfter = Boolean(slot.disconnectAfterPrint);
  const basePayload =
    slot.printerType === 'thermal' && (slot.feedLines || 0) > 0
      ? insertFeedLines(bytes, slot.feedLines)
      : bytes;
  const shouldKick = Boolean(options?.kickDrawer) && slot.printerType !== 'label';
  const drawerPin: 2 | 5 = (options?.drawerPin ?? slot.cashDrawerPin) === 5 ? 5 : 2;
  const firstPayload = shouldKick ? appendCashDrawerPulse(basePayload, drawerPin) : basePayload;

  if (isUsbModule(slot.printerModule)) {
    for (let c = 0; c < copies; c++) {
      const res = await printRawViaUsb(
        c === 0 ? firstPayload : basePayload,
        slot.usbDeviceId,
        c === copies - 1 ? disconnectAfter : false
      );
      if (!res.ok) {
        return {
          ok: false,
          noPrinterConnected: res.noPrinterConnected,
          message: `[${roleLabel}] ${res.message}`,
        };
      }
    }
    return {
      ok: true,
      message:
        copies > 1
          ? `Berhasil mencetak ${copies} copy ke Printer USB (${roleLabel}).`
          : `Berhasil mencetak ke Printer USB (${roleLabel}).`,
    };
  }

  if (isNetworkModule(slot.printerModule)) {
    const netArea: PrinterArea = {
      id: `slot_${roleLabel.toLowerCase().replace(/\s+/g, '_')}`,
      name: roleLabel,
      tenantName: roleLabel.toUpperCase(),
      connectionType: slot.printerModule === 'wifi' ? 'WiFi' : 'LAN',
      printerType: slot.printerType,
      printerModule: slot.printerModule,
      ipAddress: (slot.ipAddress || '').trim(),
      port: Number(slot.port) || 9100,
      transportMode: slot.transportMode || 'bridge',
      bridgeUrl: (slot.bridgeUrl || 'http://localhost:9101/print').trim(),
      paperSize: slot.paperSize || '58mm',
      autoCut: slot.autoCut !== false,
      autoPrintOnOrder: Boolean(slot.autoPrintOnOrder),
      disconnectAfterPrint: disconnectAfter,
      copyCount: copies,
      feedLines: slot.feedLines,
      active: true,
      defaultCategories: [],
    };
    let lastMsg = '';
    for (let c = 0; c < copies; c++) {
      const res = await sendBytesViaNetwork(netArea, c === 0 ? firstPayload : basePayload);
      lastMsg = res.statusMessage;
      if (res.status === 'failed') {
        return {
          ok: false,
          noPrinterConnected: res.noPrinterConnected,
          message: res.statusMessage,
        };
      }
    }
    return {
      ok: true,
      message: copies > 1 ? `${lastMsg} (${copies} copy)` : lastMsg,
    };
  }

  // Bluetooth General or Bluetooth General L
  if (shouldKick && copies > 1) {
    const firstRes = await printRawViaBluetooth(firstPayload, slot.bluetoothDeviceId, {
      disconnectAfterPrint: false,
      largeMode: slot.printerModule === 'bluetooth_general_l',
      copyCount: 1,
    });
    if (!firstRes.ok) {
      return {
        ok: false,
        noPrinterConnected: firstRes.noPrinterConnected,
        message: formatBluetoothPrinterError(
          roleLabel,
          firstRes.message,
          slot.bluetoothDeviceId,
          slot.bluetoothDeviceName || firstRes.deviceName
        ),
      };
    }
    const restRes = await printRawViaBluetooth(basePayload, slot.bluetoothDeviceId, {
      disconnectAfterPrint: disconnectAfter,
      largeMode: slot.printerModule === 'bluetooth_general_l',
      copyCount: copies - 1,
    });
    if (!restRes.ok) {
      return {
        ok: false,
        noPrinterConnected: restRes.noPrinterConnected,
        message: formatBluetoothPrinterError(
          roleLabel,
          restRes.message,
          slot.bluetoothDeviceId,
          slot.bluetoothDeviceName || restRes.deviceName
        ),
      };
    }
    return { ok: true, message: `Berhasil mencetak ${copies} copy (${roleLabel}).` };
  }

  const btRes = await printRawViaBluetooth(firstPayload, slot.bluetoothDeviceId, {
    disconnectAfterPrint: disconnectAfter,
    largeMode: slot.printerModule === 'bluetooth_general_l',
    copyCount: copies,
  });
  if (!btRes.ok) {
    return {
      ok: false,
      noPrinterConnected: btRes.noPrinterConnected,
      message: formatBluetoothPrinterError(
        roleLabel,
        btRes.message,
        slot.bluetoothDeviceId,
        slot.bluetoothDeviceName || btRes.deviceName
      ),
    };
  }
  return { ok: true, message: btRes.message };
}

export async function kickCashDrawerOnSlot(
  slot: PrinterSlotConfig,
  roleLabel = 'Printer Main'
): Promise<{ ok: boolean; message: string; noPrinterConnected?: boolean }> {
  const pulse = buildCashDrawerPulse(slot.cashDrawerPin === 5 ? 5 : 2);
  const bytes = new Uint8Array(2 + pulse.length);
  bytes[0] = 0x1b;
  bytes[1] = 0x40;
  bytes.set(pulse, 2);
  const res = await dispatchBytesToSlot(slot, bytes, roleLabel, { overrideCopies: 1 });
  return {
    ...res,
    message: res.ok ? `Sinyal buka laci kasir dikirim ke ${roleLabel}.` : res.message,
  };
}

export async function dispatchMultipleJobsToSlot(
  slot: PrinterSlotConfig,
  jobs: Uint8Array[],
  roleLabel: string
): Promise<{ ok: boolean; message: string; noPrinterConnected?: boolean }> {
  if (jobs.length === 0) {
    return { ok: true, message: `Tidak ada data untuk dicetak (${roleLabel}).` };
  }
  const copies = Math.max(1, Math.min(10, Math.round(slot.copyCount || 1)));
  const flatJobs: Uint8Array[] = [];
  for (let c = 0; c < copies; c++) {
    for (const job of jobs) flatJobs.push(job);
  }
  if (flatJobs.length === 1) {
    return dispatchBytesToSlot(slot, flatJobs[0], roleLabel, { overrideCopies: 1 });
  }

  const keepConnectedSlot: PrinterSlotConfig = {
    ...slot,
    disconnectAfterPrint: false,
  };
  let lastRes: { ok: boolean; message: string; noPrinterConnected?: boolean } = {
    ok: true,
    message: '',
  };
  for (let i = 0; i < flatJobs.length; i++) {
    const isLast = i === flatJobs.length - 1;
    lastRes = await dispatchBytesToSlot(
      isLast ? slot : keepConnectedSlot,
      flatJobs[i],
      roleLabel,
      { overrideCopies: 1 }
    );
    if (!lastRes.ok) return lastRes;
    if (!isLast) {
      await new Promise((r) => setTimeout(r, isNetworkModule(slot.printerModule) ? 90 : 80));
    }
  }
  return {
    ok: true,
    message: `Berhasil mencetak ${flatJobs.length} label satuan (${roleLabel}).`,
  };
}

export async function dispatchOrderToMainSlot(
  order: Order,
  settings: POSSettings,
  printerAreas: PrinterArea[],
  isPreBill = false
): Promise<{ ok: boolean; message: string; noPrinterConnected?: boolean }> {
  const slot = resolvePrinterSlotConfig(settings, 'main', printerAreas);
  if (slot.printerType === 'label') {
    const jobs = buildLabelStickerJobs(order, settings, {
      labelSize: slot.labelSize || '40x30mm',
      labelProtocol: slot.labelProtocol || 'tspl',
      paperSize: slot.paperSize,
      autoCut: slot.autoCut !== false,
    });
    return dispatchMultipleJobsToSlot(slot, jobs, isPreBill ? 'Bill / Tagihan' : 'Printer Main');
  }
  const btPrefs = getBluetoothPrefs();
  const bytes = buildEscPosOrderReceipt(order, settings, slot.paperSize, isPreBill, {
    ...btPrefs,
    paperSize: slot.paperSize,
    autoCut: slot.autoCut !== false,
    autoDisconnectAfterPrint: Boolean(slot.disconnectAfterPrint),
  });
  return dispatchBytesToSlot(
    slot,
    bytes,
    isPreBill ? 'Bill / Tagihan' : 'Printer Main',
    {
      kickDrawer:
        !isPreBill &&
        Boolean(slot.openCashDrawer) &&
        orderHasCashPayment(order),
      drawerPin: slot.cashDrawerPin === 5 ? 5 : 2,
    }
  );
}

export async function dispatchOrderToLabelSlot(
  order: Order,
  settings: POSSettings
): Promise<{ ok: boolean; message: string; noPrinterConnected?: boolean }> {
  const slot = resolvePrinterSlotConfig(settings, 'label');
  const jobs = buildLabelStickerJobs(order, settings, {
    labelSize: slot.labelSize || '40x30mm',
    labelProtocol: slot.labelProtocol || 'tspl',
    paperSize: slot.paperSize,
    autoCut: slot.autoCut !== false,
  });
  return dispatchMultipleJobsToSlot(slot, jobs, 'Printer Label');
}

export async function testSlotPrinter(
  slot: PrinterSlotConfig,
  settings: POSSettings,
  roleLabel: string
): Promise<{ ok: boolean; message: string; noPrinterConnected?: boolean }> {
  const btPrefs = getBluetoothPrefs();
  if (slot.printerType === 'label') {
    const jobs = buildTestLabelJobs(settings, {
      labelSize: slot.labelSize || '40x30mm',
      labelProtocol: slot.labelProtocol || 'tspl',
      paperSize: slot.paperSize,
      autoCut: slot.autoCut !== false,
    });
    return dispatchBytesToSlot(slot, jobs[0], roleLabel, { overrideCopies: 1 });
  }
  const bytes = buildEscPosTestPrint(settings, roleLabel, slot.paperSize, {
    ...btPrefs,
    paperSize: slot.paperSize,
    autoCut: slot.autoCut !== false,
  });
  return dispatchBytesToSlot(slot, bytes, roleLabel, {
    overrideCopies: 1,
    kickDrawer: Boolean(slot.openCashDrawer),
    drawerPin: slot.cashDrawerPin === 5 ? 5 : 2,
  });
}
