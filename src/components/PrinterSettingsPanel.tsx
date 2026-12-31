import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bluetooth,
  Cable,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Inbox,
  Loader2,
  Minus,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Tag,
  Trash2,
  Unplug,
  Usb,
  Wifi,
  X,
} from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { MENU_CATEGORIES } from '../data/initialData';
import {
  EscPosFontMode,
  LabelPaperSize,
  NetworkTransportMode,
  PrinterArea,
  PrinterConnectionType,
  PrinterModule,
  PrinterSlotConfig,
  PrinterType,
  ReceiptFontFamily,
  ReceiptFontSize,
  ReceiptTemplateId,
  TenantPrintJob,
} from '../types/pos';
import { useBluetoothPrinter } from '../utils/bluetoothPrinter';
import { formatDateTime, uid } from '../utils/format';
import {
  DiscoveredPrinterHost,
  discoverNetworkPrinters,
} from '../utils/networkPrinterDiscovery';
import { getNativePlatformLabel, isNativeApp } from '../utils/nativePrint';
import {
  isBluetoothModule,
  isNetworkModule,
  isUsbModule,
  kickCashDrawerOnSlot,
  PRINTER_MODULE_LABELS,
  resolvePrinterSlotConfig,
  testSlotPrinter,
} from '../utils/printerDispatcher';
import {
  kickCashDrawerOnArea,
  NODE_LAN_BRIDGE_SCRIPT,
  resolveProductPrinterAreas,
  testTenantPrinter,
} from '../utils/tenantPrinter';
import { useUsbPrinters } from '../utils/usbPrinter';

const ALL_MENU_CATS = MENU_CATEGORIES.filter((c) => c !== 'Semua Menu' && c !== 'Favorit');
const LABEL_SIZES: LabelPaperSize[] = ['30x20mm', '40x30mm', '50x30mm', '58x40mm'];

function inferModuleFromArea(area: PrinterArea): PrinterModule {
  if (area.printerModule) return area.printerModule;
  if (area.connectionType === 'Bluetooth') return 'bluetooth_general';
  if (area.connectionType === 'USB') return 'usb';
  if (area.connectionType === 'WiFi') return 'wifi';
  return 'network';
}

function moduleToConnectionType(mod: PrinterModule): PrinterConnectionType {
  if (mod === 'bluetooth_general' || mod === 'bluetooth_general_l') return 'Bluetooth';
  if (mod === 'usb') return 'USB';
  if (mod === 'wifi') return 'WiFi';
  return 'LAN';
}

function normalizeLanIpAndPort(rawIp: string, fallbackPort = 9100): { ip: string; port: number } {
  let clean = (rawIp || '').trim();
  clean = clean.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').trim();
  const colonIdx = clean.lastIndexOf(':');
  if (colonIdx > 0 && /^\d+$/.test(clean.slice(colonIdx + 1))) {
    const parsedPort = Number(clean.slice(colonIdx + 1));
    return {
      ip: clean.slice(0, colonIdx).trim(),
      port: parsedPort > 0 && parsedPort <= 65535 ? parsedPort : fallbackPort,
    };
  }
  return { ip: clean, port: fallbackPort };
}

type ModalTarget =
  | { kind: 'slot'; slotKey: 'main' | 'co' | 'label'; label: string; draft: PrinterSlotConfig; billAutoPrint: boolean }
  | { kind: 'area'; isNew: boolean; draft: PrinterArea };

function createEmptyArea(): PrinterArea {
  return {
    id: uid('prt'),
    name: '',
    tenantName: '',
    connectionType: 'Bluetooth',
    printerType: 'thermal',
    printerModule: 'bluetooth_general',
    ipAddress: '',
    port: 9100,
    transportMode: 'bridge',
    bridgeUrl: 'http://localhost:9101/print',
    paperSize: '58mm',
    labelSize: '40x30mm',
    labelProtocol: 'tspl',
    printerRole: 'Tenant',
    autoCut: true,
    autoPrintOnOrder: true,
    disconnectAfterPrint: false,
    openCashDrawer: false,
    cashDrawerPin: 2,
    copyCount: 1,
    feedLines: 0,
    active: true,
    defaultCategories: [],
  };
}

export const PrinterSettingsPanel: React.FC = () => {
  const {
    state,
    updateSettings,
    upsertPrinterArea,
    deletePrinterArea,
    reprintTenantJob,
    clearTenantPrintJobs,
    notify,
    triggerPrinterAlert,
  } = usePOS();
  const bt = useBluetoothPrinter();
  const usb = useUsbPrinters();

  const [modal, setModal] = useState<ModalTarget | null>(null);
  const [testingKey, setTestingKey] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [scanningIp, setScanningIp] = useState(false);
  const [detectedIps, setDetectedIps] = useState<DiscoveredPrinterHost[]>([]);
  const [showAreaCats, setShowAreaCats] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [showBridge, setShowBridge] = useState(false);
  const [copiedBridge, setCopiedBridge] = useState(false);
  const [previewJob, setPreviewJob] = useState<TenantPrintJob | null>(null);

  const mainSlot = resolvePrinterSlotConfig(state.settings, 'main', state.printerAreas);
  const coSlot = resolvePrinterSlotConfig(state.settings, 'co', state.printerAreas);
  const labelSlot = resolvePrinterSlotConfig(state.settings, 'label', state.printerAreas);

  const productCountByArea = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of state.products) {
      const resolved = resolveProductPrinterAreas(p, state.printerAreas);
      for (const r of resolved) {
        map.set(r.id, (map.get(r.id) || 0) + 1);
      }
    }
    return map;
  }, [state.products, state.printerAreas]);

  const getSlotDisplay = (slot: PrinterSlotConfig, isLabelSlot = false) => {
    if (isLabelSlot && !slot.enabled && !slot.bluetoothDeviceId && !slot.ipAddress?.trim() && !slot.usbDeviceId) {
      return { name: '-', connected: false, hasValue: false, icon: Tag };
    }
    if (isUsbModule(slot.printerModule)) {
      const dev = slot.usbDeviceId
        ? usb.devices.find((d) => d.id === slot.usbDeviceId)
        : undefined;
      const name = dev?.name || slot.usbDeviceName || '-';
      return {
        name,
        connected: Boolean(dev),
        hasValue: Boolean(slot.usbDeviceId || slot.usbDeviceName),
        icon: Usb,
      };
    }
    if (isNetworkModule(slot.printerModule)) {
      const ip = (slot.ipAddress || '').trim();
      return {
        name: ip ? `${ip}:${slot.port || 9100}` : '-',
        connected: Boolean(ip),
        hasValue: Boolean(ip),
        icon: slot.printerModule === 'wifi' ? Wifi : Cable,
      };
    }
    const dev = slot.bluetoothDeviceId
      ? bt.devices.find((d) => d.id === slot.bluetoothDeviceId)
      : undefined;
    const name = dev?.name || slot.bluetoothDeviceName || '-';
    return {
      name,
      connected: Boolean(dev?.connected),
      hasValue: Boolean(slot.bluetoothDeviceId || slot.bluetoothDeviceName),
      icon: slot.printerType === 'label' ? Tag : Bluetooth,
    };
  };

  const getAreaDisplay = (area: PrinterArea) => {
    const mod = inferModuleFromArea(area);
    if (isUsbModule(mod)) {
      const dev = area.usbDeviceId
        ? usb.devices.find((d) => d.id === area.usbDeviceId)
        : undefined;
      return {
        name: dev?.name || area.usbDeviceName || '-',
        connected: Boolean(dev),
        hasValue: Boolean(area.usbDeviceId || area.usbDeviceName),
        icon: Usb,
      };
    }
    if (isNetworkModule(mod)) {
      const ip = (area.ipAddress || '').trim();
      return {
        name: ip ? `${ip}:${area.port || 9100}` : '-',
        connected: Boolean(ip),
        hasValue: Boolean(ip),
        icon: mod === 'wifi' ? Wifi : Cable,
      };
    }
    const dev = area.bluetoothDeviceId
      ? bt.devices.find((d) => d.id === area.bluetoothDeviceId)
      : undefined;
    return {
      name: dev?.name || area.bluetoothDeviceName || '-',
      connected: Boolean(dev?.connected),
      hasValue: Boolean(area.bluetoothDeviceId || area.bluetoothDeviceName),
      icon: area.printerType === 'label' ? Tag : Bluetooth,
    };
  };

  const saveSlotConfig = (slotKey: 'main' | 'co' | 'label', next: PrinterSlotConfig, billAutoPrint?: boolean) => {
    if (slotKey === 'main') {
      bt.updatePrefs({
        paperSize: next.paperSize,
        autoCut: next.autoCut !== false,
        autoDisconnectAfterPrint: Boolean(next.disconnectAfterPrint),
        openCashDrawer: Boolean(next.openCashDrawer),
        cashDrawerPin: next.cashDrawerPin === 5 ? 5 : 2,
      });
      updateSettings({
        mainPrinterConfig: next,
        autoPrintMain: Boolean(next.autoPrintOnPayment),
        mainPrinterDeviceId: next.bluetoothDeviceId || '',
        primaryPrinterMode: isNetworkModule(next.printerModule) ? 'network' : 'bluetooth',
        ...(billAutoPrint !== undefined ? { autoPrintBill: billAutoPrint } : {}),
      });
      return;
    }
    if (slotKey === 'co') {
      updateSettings({
        coPrinterConfig: next,
        autoPrintCO: Boolean(next.autoPrintOnOrder),
        coPrinterDeviceId:
          next.bluetoothDeviceId || next.ipAddress?.trim() || next.usbDeviceId ? next.bluetoothDeviceId || '' : 'none',
      });
      return;
    }
    updateSettings({ labelPrinterConfig: next });
  };

  const handleClearSlot = (slotKey: 'main' | 'co' | 'label', current: PrinterSlotConfig) => {
    const cleared: PrinterSlotConfig = {
      ...current,
      enabled: slotKey === 'label' ? false : current.enabled,
      bluetoothDeviceId: undefined,
      bluetoothDeviceName: undefined,
      ipAddress: '',
      usbDeviceId: undefined,
      usbDeviceName: undefined,
    };
    saveSlotConfig(slotKey, cleared);
    notify('Printer dikosongkan.', 'info');
  };

  const handleClearArea = (area: PrinterArea) => {
    upsertPrinterArea({
      ...area,
      bluetoothDeviceId: undefined,
      bluetoothDeviceName: undefined,
      ipAddress: '',
      usbDeviceId: undefined,
      usbDeviceName: undefined,
    });
    notify(`Perangkat ${area.name} dikosongkan.`, 'info');
  };

  const handleTestSlot = async (slotKey: 'main' | 'co' | 'label', slot: PrinterSlotConfig, label: string) => {
    setTestingKey(slotKey);
    try {
      const res = await testSlotPrinter(slot, state.settings, label);
      notify(res.message, res.ok ? 'success' : res.noPrinterConnected ? 'info' : 'error');
      if (!res.ok && !res.noPrinterConnected) {
        triggerPrinterAlert(res.message);
      }
    } finally {
      setTestingKey(null);
    }
  };

  const handleTestArea = async (area: PrinterArea) => {
    setTestingKey(area.id);
    try {
      const res = await testTenantPrinter(area, state.settings);
      notify(res.statusMessage, res.status === 'failed' ? (res.noPrinterConnected ? 'info' : 'error') : 'success');
      if (res.status === 'failed' && !res.noPrinterConnected) {
        triggerPrinterAlert(res.statusMessage);
      }
    } finally {
      setTestingKey(null);
    }
  };

  const handleKickDrawerSlot = async (slotKey: 'main' | 'co' | 'label', slot: PrinterSlotConfig, label: string) => {
    setTestingKey(`drawer_${slotKey}`);
    try {
      const res = await kickCashDrawerOnSlot(slot, label);
      notify(res.message, res.ok ? 'success' : res.noPrinterConnected ? 'info' : 'error');
      if (!res.ok && !res.noPrinterConnected) {
        triggerPrinterAlert(res.message);
      }
    } finally {
      setTestingKey(null);
    }
  };

  const handleKickDrawerArea = async (area: PrinterArea) => {
    setTestingKey(`drawer_${area.id}`);
    try {
      const res = await kickCashDrawerOnArea(area);
      notify(res.message, res.ok ? 'success' : res.noPrinterConnected ? 'info' : 'error');
      if (!res.ok && !res.noPrinterConnected) {
        triggerPrinterAlert(res.message);
      }
    } finally {
      setTestingKey(null);
    }
  };

  const openSlotModal = (slotKey: 'main' | 'co' | 'label', label: string, slot: PrinterSlotConfig) => {
    setDetectedIps([]);
    setShowAreaCats(false);
    setModal({
      kind: 'slot',
      slotKey,
      label,
      draft: {
        ...slot,
        copyCount: Math.max(1, Math.round(slot.copyCount || 1)),
        feedLines: slot.feedLines ?? 0,
      },
      billAutoPrint: Boolean(state.settings.autoPrintBill),
    });
  };

  const openAreaModal = (area?: PrinterArea) => {
    setDetectedIps([]);
    setShowAreaCats(false);
    if (area) {
      setModal({
        kind: 'area',
        isNew: false,
        draft: {
          ...area,
          printerType: area.printerType || 'thermal',
          printerModule: inferModuleFromArea(area),
          labelSize: area.labelSize || '40x30mm',
          labelProtocol: area.labelProtocol || 'tspl',
          copyCount: Math.max(1, Math.round(area.copyCount || 1)),
          feedLines: area.feedLines ?? 0,
          disconnectAfterPrint: Boolean(area.disconnectAfterPrint),
          openCashDrawer: Boolean(area.openCashDrawer),
          cashDrawerPin: area.cashDrawerPin === 5 ? 5 : 2,
        },
      });
    } else {
      setModal({ kind: 'area', isNew: true, draft: createEmptyArea() });
    }
  };

  const handleModalSave = (e?: React.FormEvent | React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    if (!modal) return;
    const rawIp = modal.draft.ipAddress || '';
    const parsedNet = normalizeLanIpAndPort(rawIp, Number(modal.draft.port) || 9100);
    if (modal.kind === 'slot') {
      const mod = modal.draft.printerModule || 'bluetooth_general';
      const hasDevice = Boolean(
        modal.draft.bluetoothDeviceId ||
          parsedNet.ip ||
          modal.draft.usbDeviceId
      );
      const nextDraft: PrinterSlotConfig = {
        ...modal.draft,
        printerModule: mod,
        ...(isNetworkModule(mod)
          ? { ipAddress: parsedNet.ip, port: parsedNet.port }
          : { ipAddress: parsedNet.ip }),
        bridgeUrl: (modal.draft.bridgeUrl || 'http://localhost:9101/print').trim(),
        enabled:
          modal.slotKey === 'label'
            ? Boolean(modal.draft.autoPrintOnOrder || hasDevice)
            : modal.draft.enabled !== false,
        copyCount: Math.max(1, Math.min(10, Math.round(modal.draft.copyCount || 1))),
        feedLines: Math.max(0, Math.min(10, Math.round(modal.draft.feedLines || 0))),
      };
      saveSlotConfig(
        modal.slotKey,
        nextDraft,
        modal.slotKey === 'main' ? modal.billAutoPrint : undefined
      );
      notify(`Pengaturan printer ${modal.label} disimpan.`, 'success');
      setModal(null);
      return;
    }

    const name = modal.draft.name.trim();
    if (!name) {
      notify('Nama printer area wajib diisi.', 'error');
      return;
    }
    const mod = inferModuleFromArea(modal.draft);
    upsertPrinterArea({
      ...modal.draft,
      name,
      tenantName: (modal.draft.tenantName.trim() || name).toUpperCase(),
      printerModule: mod,
      connectionType: moduleToConnectionType(mod),
      printerType: modal.draft.printerType || 'thermal',
      ipAddress: parsedNet.ip,
      port: parsedNet.port,
      bridgeUrl: (modal.draft.bridgeUrl || 'http://localhost:9101/print').trim(),
      copyCount: Math.max(1, Math.min(10, Math.round(modal.draft.copyCount || 1))),
      feedLines: Math.max(0, Math.min(10, Math.round(modal.draft.feedLines || 0))),
    });
    setModal(null);
  };

  const handleScanIp = async () => {
    if (!modal) return;
    setScanningIp(true);
    try {
      const existingIps = state.printerAreas
        .filter((a) => a.ipAddress)
        .map((a) => ({ ip: a.ipAddress, port: a.port || 9100, label: a.name }));
      if (modal.draft.ipAddress?.trim()) {
        existingIps.unshift({
          ip: modal.draft.ipAddress.trim(),
          port: modal.draft.port || 9100,
          label: 'IP Tersimpan',
        });
      }
      const res = await discoverNetworkPrinters({ existingIps });
      setDetectedIps(res.printers);
      if (res.printers.length > 0 && !modal.draft.ipAddress?.trim()) {
        updateModalDraft({ ipAddress: res.printers[0].ip, port: res.printers[0].port });
      }
      notify(res.message, res.ok ? 'success' : 'info');
    } finally {
      setScanningIp(false);
    }
  };

  const updateModalDraft = (patch: Partial<PrinterSlotConfig & PrinterArea>) => {
    setModal((prev) => {
      if (!prev) return prev;
      if (prev.kind === 'slot') {
        return { ...prev, draft: { ...prev.draft, ...patch } };
      }
      const nextMod = patch.printerModule || prev.draft.printerModule;
      return {
        ...prev,
        draft: {
          ...prev.draft,
          ...patch,
          ...(nextMod ? { connectionType: moduleToConnectionType(nextMod) } : {}),
        },
      };
    });
  };

  const handleCopyBridge = async () => {
    try {
      await navigator.clipboard.writeText(NODE_LAN_BRIDGE_SCRIPT);
      setCopiedBridge(true);
      notify('Script bridge-printer.mjs disalin.', 'success');
      setTimeout(() => setCopiedBridge(false), 2500);
    } catch {
      notify('Gagal menyalin script bridge.', 'error');
    }
  };

  const renderPrinterRow = (params: {
    rowKey: string;
    label: string;
    subtitle?: string;
    displayName: string;
    connected: boolean;
    hasValue: boolean;
    Icon: React.FC<{ className?: string }>;
    onSelect: () => void;
    onClear: () => void;
    onTest: () => void;
    onKickDrawer?: () => void;
    onDelete?: () => void;
    isCustom?: boolean;
  }) => {
    const isTesting = testingKey === params.rowKey;
    const isKicking = testingKey === `drawer_${params.rowKey}`;
    const isConfirmingDel = params.isCustom && confirmDeleteId === params.rowKey;
    const RowIcon = params.Icon;

    return (
      <div key={params.rowKey} className="space-y-1.5">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-slate-700">{params.label}</span>
          {params.subtitle && (
            <span className="text-[11px] font-medium text-slate-400">· {params.subtitle}</span>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          <div
            role="button"
            tabIndex={0}
            onClick={params.onSelect}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                params.onSelect();
              }
            }}
            className="flex-1 min-w-0 flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/80 hover:bg-white hover:border-[#1d5bd6] px-3.5 py-2.5 min-h-[50px] transition-colors cursor-pointer"
          >
            <div className="relative shrink-0">
              <RowIcon
                className={`w-5 h-5 ${params.connected ? 'text-[#1d5bd6]' : 'text-slate-400'}`}
              />
              {params.connected && (
                <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-white" />
              )}
            </div>
            <span
              className={`flex-1 min-w-0 truncate text-sm font-semibold ${
                params.hasValue ? 'text-slate-800' : 'text-slate-400'
              }`}
            >
              {params.displayName}
            </span>
            {params.hasValue && (
              <button
                type="button"
                aria-label={`Kosongkan ${params.label}`}
                onClick={(e) => {
                  e.stopPropagation();
                  params.onClear();
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {params.onKickDrawer && (
            <button
              type="button"
              disabled={isKicking}
              onClick={params.onKickDrawer}
              title="Tes Buka Laci Kasir"
              className="shrink-0 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-2.5 text-xs font-bold text-slate-700 min-h-[50px] inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
            >
              {isKicking ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#1d5bd6]" />
              ) : (
                <Inbox className="w-4 h-4 text-[#1d5bd6]" />
              )}
              <span className="hidden sm:inline">Buka Laci</span>
            </button>
          )}

          <button
            type="button"
            disabled={isTesting}
            onClick={params.onTest}
            className="shrink-0 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-4 sm:px-6 py-2.5 text-xs sm:text-sm font-bold text-white min-h-[50px] min-w-[96px] sm:min-w-[126px] inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
          >
            {isTesting && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{isTesting ? 'Kirim...' : 'Tes Cetak'}</span>
          </button>

          {params.onDelete &&
            (isConfirmingDel ? (
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    params.onDelete?.();
                    setConfirmDeleteId(null);
                  }}
                  className="rounded-xl bg-red-600 hover:bg-red-700 text-white px-3 min-h-[50px] text-xs font-bold"
                >
                  Hapus
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(null)}
                  className="rounded-xl border border-slate-200 bg-white text-slate-600 px-2.5 min-h-[50px] text-xs font-semibold"
                >
                  Batal
                </button>
              </div>
            ) : (
              <button
                type="button"
                aria-label={`Hapus ${params.label}`}
                title="Hapus Printer Area"
                onClick={() => setConfirmDeleteId(params.rowKey)}
                className="shrink-0 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-red-500 w-[44px] min-h-[50px] inline-flex items-center justify-center transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            ))}
        </div>
      </div>
    );
  };

  const mainDisplay = getSlotDisplay(mainSlot);
  const coDisplay = getSlotDisplay(coSlot);
  const labelDisplay = getSlotDisplay(labelSlot, true);

  const modalModule: PrinterModule = modal
    ? modal.kind === 'slot'
      ? modal.draft.printerModule || 'bluetooth_general'
      : inferModuleFromArea(modal.draft)
    : 'bluetooth_general';
  const modalIsBt = isBluetoothModule(modalModule);
  const modalIsNet = isNetworkModule(modalModule);
  const modalIsUsb = isUsbModule(modalModule);
  const modalType: PrinterType = modal?.draft.printerType || 'thermal';

  const matchedModalBtDev =
    modal && modal.draft.bluetoothDeviceId
      ? bt.devices.find((d) => d.id === modal.draft.bluetoothDeviceId)
      : undefined;

  return (
    <div className="space-y-4">
      {/* Main Simplified Card */}
      <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/50 shadow-sm p-5 sm:p-6 space-y-5">
        <div>
          <h3 className="text-lg font-extrabold text-slate-900">Pengaturan Printer</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Klik baris printer untuk memilih perangkat dan mengatur opsi cetak.
          </p>
        </div>

        <div className="space-y-4">
          {renderPrinterRow({
            rowKey: 'main',
            label: 'Main',
            subtitle: 'Struk & Laporan Shift',
            displayName: mainDisplay.name,
            connected: mainDisplay.connected,
            hasValue: mainDisplay.hasValue,
            Icon: mainDisplay.hasValue ? mainDisplay.icon : Printer,
            onSelect: () => openSlotModal('main', 'Main', mainSlot),
            onClear: () => handleClearSlot('main', mainSlot),
            onTest: () => void handleTestSlot('main', mainSlot, 'Printer Main'),
            onKickDrawer:
              mainSlot.printerType !== 'label' && mainSlot.openCashDrawer
                ? () => void handleKickDrawerSlot('main', mainSlot, 'Printer Main')
                : undefined,
          })}

          {renderPrinterRow({
            rowKey: 'co',
            label: 'Captain Order',
            subtitle: 'Tiket Dapur / Checker',
            displayName: coDisplay.name,
            connected: coDisplay.connected,
            hasValue: coDisplay.hasValue,
            Icon: coDisplay.hasValue ? coDisplay.icon : Printer,
            onSelect: () => openSlotModal('co', 'Captain Order', coSlot),
            onClear: () => handleClearSlot('co', coSlot),
            onTest: () => void handleTestSlot('co', coSlot, 'Captain Order'),
          })}

          {renderPrinterRow({
            rowKey: 'label',
            label: 'Label',
            subtitle: 'Stiker Menu / Cup',
            displayName: labelDisplay.name,
            connected: labelDisplay.connected,
            hasValue: labelDisplay.hasValue,
            Icon: labelDisplay.hasValue ? labelDisplay.icon : Printer,
            onSelect: () => openSlotModal('label', 'Label', labelSlot),
            onClear: () => handleClearSlot('label', labelSlot),
            onTest: () => void handleTestSlot('label', labelSlot, 'Printer Label'),
          })}

          {state.printerAreas.map((area) => {
            const disp = getAreaDisplay(area);
            const count = productCountByArea.get(area.id) || 0;
            const roleText =
              area.printerRole === 'Main'
                ? 'Main'
                : area.printerRole === 'Bill'
                ? 'Bill'
                : area.printerRole === 'CO'
                ? 'CO'
                : area.printerRole === 'Label'
                ? 'Label'
                : `${count} menu`;
            return renderPrinterRow({
              rowKey: area.id,
              label: area.name,
              subtitle: roleText,
              displayName: disp.name,
              connected: disp.connected,
              hasValue: disp.hasValue,
              Icon: disp.hasValue ? disp.icon : Printer,
              isCustom: true,
              onSelect: () => openAreaModal(area),
              onClear: () => handleClearArea(area),
              onTest: () => void handleTestArea(area),
              onKickDrawer:
                area.printerType !== 'label' && area.openCashDrawer
                  ? () => void handleKickDrawerArea(area)
                  : undefined,
              onDelete: () => deletePrinterArea(area.id),
            });
          })}
        </div>

        <div className="pt-2">
          <button
            type="button"
            onClick={() => openAreaModal()}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-5 py-3 text-sm font-bold text-white min-h-[48px] shadow-xs transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Printer Area</span>
          </button>
        </div>
      </div>

      {/* Receipt Template & Printer Font Settings */}
      {(() => {
        const activeTemplate: ReceiptTemplateId = state.settings.receiptTemplate || 'classic';
        const activeFontSize: ReceiptFontSize = state.settings.receiptFontSize || 'normal';
        const activeFontFamily: ReceiptFontFamily = state.settings.receiptFontFamily || 'mono';
        const activeEscMode: EscPosFontMode = state.settings.escposFontMode || 'font_a';

        const templates: Array<{ id: ReceiptTemplateId; title: string; desc: string }> = [
          { id: 'classic', title: 'Klasik', desc: 'Standar kasir garis putus-putus' },
          { id: 'compact', title: 'Kompak', desc: 'Hemat kertas & spasi rapat' },
          { id: 'modern', title: 'Modern', desc: 'Header tegas dengan garis solid' },
          { id: 'warung', title: 'Toko / Warung', desc: 'Tampilkan tag Nego, Grosir & Hemat' },
        ];
        const fontSizes: Array<{ id: ReceiptFontSize; label: string }> = [
          { id: 'small', label: 'Kecil' },
          { id: 'normal', label: 'Normal' },
          { id: 'large', label: 'Besar' },
        ];
        const fontFamilies: Array<{ id: ReceiptFontFamily; label: string; sampleClass: string }> = [
          { id: 'mono', label: 'Monospace', sampleClass: 'font-mono' },
          { id: 'sans', label: 'Sans-Serif', sampleClass: 'font-sans' },
          { id: 'serif', label: 'Serif', sampleClass: 'font-serif' },
        ];
        const escModes: Array<{ id: EscPosFontMode; label: string; hint: string }> = [
          { id: 'font_a', label: 'Font A (Standar)', hint: '32 / 48 kolom · jelas & seimbang' },
          { id: 'font_b', label: 'Font B (Padat)', hint: '42 / 64 kolom · kecil & hemat kertas' },
          { id: 'double_w', label: 'Tinggi Ganda', hint: 'Header & TOTAL diperbesar agar jelas' },
        ];

        const previewFontClass =
          activeFontFamily === 'sans'
            ? 'font-sans'
            : activeFontFamily === 'serif'
            ? 'font-serif'
            : 'font-mono';
        const previewSizeClass =
          activeFontSize === 'small'
            ? 'text-[10px]'
            : activeFontSize === 'large'
            ? 'text-[13px]'
            : 'text-[11px]';
        const previewBorderClass =
          activeTemplate === 'modern'
            ? 'border-b-2 border-slate-800'
            : activeTemplate === 'compact'
            ? 'border-b border-dotted border-slate-400'
            : 'border-b border-dashed border-slate-400';

        return (
          <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/50 shadow-sm p-5 sm:p-6 space-y-5">
            <div>
              <h3 className="text-lg font-extrabold text-slate-900">Tampilan &amp; Font Struk</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Pilih template struk, ukuran/jenis huruf preview &amp; PDF, serta mode font printer thermal ESC/POS.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-[1fr_240px] gap-5">
              <div className="space-y-4">
                {/* Template Struk */}
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-700">Template Struk</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {templates.map((tpl) => {
                      const active = activeTemplate === tpl.id;
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => updateSettings({ receiptTemplate: tpl.id })}
                          className={`rounded-xl border p-2.5 text-left transition-colors ${
                            active
                              ? 'border-[#1d5bd6] bg-blue-50/70 ring-1 ring-[#1d5bd6]/30'
                              : 'border-slate-200 bg-white hover:border-blue-200 hover:bg-blue-50/30'
                          }`}
                        >
                          <p className={`text-xs font-extrabold ${active ? 'text-[#1d5bd6]' : 'text-slate-900'}`}>
                            {tpl.title}
                          </p>
                          <p className="text-[10px] text-slate-500 mt-0.5 leading-snug">{tpl.desc}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Ukuran & Jenis Font Preview/PDF */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-700">Ukuran Font (Struk &amp; PDF)</label>
                    <div className="flex rounded-xl border border-slate-200 bg-slate-50/60 p-1 gap-1">
                      {fontSizes.map((sz) => {
                        const active = activeFontSize === sz.id;
                        return (
                          <button
                            key={sz.id}
                            type="button"
                            onClick={() => updateSettings({ receiptFontSize: sz.id })}
                            className={`flex-1 rounded-lg py-2 text-xs font-bold transition-colors ${
                              active
                                ? 'bg-[#1d5bd6] text-white shadow-xs'
                                : 'text-slate-600 hover:bg-white hover:text-slate-900'
                            }`}
                          >
                            {sz.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-700">Jenis Font (Struk &amp; PDF)</label>
                    <div className="flex rounded-xl border border-slate-200 bg-slate-50/60 p-1 gap-1">
                      {fontFamilies.map((fm) => {
                        const active = activeFontFamily === fm.id;
                        return (
                          <button
                            key={fm.id}
                            type="button"
                            onClick={() => updateSettings({ receiptFontFamily: fm.id })}
                            className={`flex-1 rounded-lg py-2 text-xs font-bold transition-colors ${fm.sampleClass} ${
                              active
                                ? 'bg-[#1d5bd6] text-white shadow-xs'
                                : 'text-slate-600 hover:bg-white hover:text-slate-900'
                            }`}
                          >
                            {fm.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Font Thermal ESC/POS */}
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-700">
                    Font Printer Thermal (ESC/POS)
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {escModes.map((mode) => {
                      const active = activeEscMode === mode.id;
                      return (
                        <button
                          key={mode.id}
                          type="button"
                          onClick={() => updateSettings({ escposFontMode: mode.id })}
                          className={`rounded-xl border p-2.5 text-left transition-colors ${
                            active
                              ? 'border-[#1d5bd6] bg-blue-50/70 ring-1 ring-[#1d5bd6]/30'
                              : 'border-slate-200 bg-white hover:border-blue-200 hover:bg-blue-50/30'
                          }`}
                        >
                          <p className={`text-xs font-extrabold ${active ? 'text-[#1d5bd6]' : 'text-slate-900'}`}>
                            {mode.label}
                          </p>
                          <p className="text-[10px] text-slate-500 mt-0.5">{mode.hint}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Live Mini Preview */}
              <div className="rounded-xl bg-slate-100 border border-slate-200/80 p-3 flex flex-col justify-between">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                  Contoh Struk ({activeTemplate})
                </p>
                <div
                  className={`bg-white border border-slate-200 rounded-lg shadow-xs text-slate-900 ${previewFontClass} ${previewSizeClass} ${
                    activeTemplate === 'compact' ? 'p-2.5 leading-tight' : 'p-3 leading-snug'
                  }`}
                >
                  <div className={`text-center pb-1.5 mb-1.5 ${previewBorderClass}`}>
                    <p
                      className={`font-extrabold ${
                        activeEscMode === 'double_w' ? 'text-sm tracking-wide' : 'text-[12px]'
                      }`}
                    >
                      {state.settings.outletName || 'EZ POS'}
                    </p>
                    {activeTemplate !== 'compact' && (
                      <p className="text-[9px] text-slate-500 truncate">
                        {state.settings.outletAddress || 'Jl. Contoh Outlet No. 1'}
                      </p>
                    )}
                  </div>
                  <div className={`space-y-1 pb-1.5 mb-1.5 ${previewBorderClass}`}>
                    <div>
                      <p className="font-bold">Rokok Surya (Batang)</p>
                      <div className="flex justify-between">
                        <span>
                          5 x Rp2.000
                          {activeTemplate === 'warung' ? ' [GROSIR]' : ''}
                        </span>
                        <span>Rp10.000</span>
                      </div>
                    </div>
                    <div>
                      <p className="font-bold">Kopi Susu</p>
                      <div className="flex justify-between">
                        <span>1 x Rp15.000</span>
                        <span>Rp15.000</span>
                      </div>
                      {activeTemplate === 'warung' && (
                        <p className="text-[9px] text-slate-500">Hemat Nego: -Rp3.000</p>
                      )}
                    </div>
                  </div>
                  <div
                    className={`flex justify-between font-extrabold ${
                      activeEscMode === 'double_w' ? 'text-sm' : ''
                    }`}
                  >
                    <span>TOTAL</span>
                    <span>Rp25.000</span>
                  </div>
                  <p className="text-center text-[9px] text-slate-500 mt-2">
                    Terima kasih telah berbelanja!
                  </p>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Collapsible Secondary Tools: Ticket Log & LAN Bridge */}
      <div className="bg-white/90 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm overflow-hidden divide-y divide-slate-100">
        <div>
          <button
            type="button"
            onClick={() => setShowLog((v) => !v)}
            className="w-full px-5 py-3.5 flex items-center justify-between gap-2 text-left hover:bg-blue-50/40 transition-colors"
          >
            <span className="text-xs font-bold text-slate-700 inline-flex items-center gap-2">
              <Printer className="w-4 h-4 text-[#1d5bd6]" />
              Antrean &amp; Log Tiket ({state.tenantPrintJobs.length})
            </span>
            {showLog ? (
              <ChevronUp className="w-4 h-4 text-slate-400" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-400" />
            )}
          </button>

          {showLog && (
            <div className="px-5 pb-4 space-y-3">
              {state.tenantPrintJobs.length > 0 && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={clearTenantPrintJobs}
                    className="text-xs font-semibold text-slate-500 hover:text-red-600"
                  >
                    Bersihkan Log
                  </button>
                </div>
              )}

              {state.tenantPrintJobs.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Belum ada log pengiriman cetak ke printer area atau checker.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-blue-200/55 bg-white">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-blue-50/60 border-b border-blue-200/60 text-slate-500 font-semibold">
                        <th className="py-2.5 px-3">Waktu / Order</th>
                        <th className="py-2.5 px-3">Printer</th>
                        <th className="py-2.5 px-3">Menu</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 px-3 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-blue-100/70">
                      {state.tenantPrintJobs.slice(0, 20).map((job) => (
                        <tr key={job.id} className="hover:bg-blue-50/30 transition-colors">
                          <td className="py-2.5 px-3 font-mono-num">
                            <p className="font-bold text-slate-900">{job.orderNumber}</p>
                            <p className="text-[11px] text-slate-500">{formatDateTime(job.createdAt)}</p>
                          </td>
                          <td className="py-2.5 px-3">
                            <p className="font-bold text-[#1d5bd6]">{job.tenantName}</p>
                            <p className="text-[11px] text-slate-500">
                              {job.printerName} · {job.targetEndpoint}
                            </p>
                          </td>
                          <td className="py-2.5 px-3">
                            {job.items.map((it) => (
                              <p key={it.lineId} className="text-slate-700">
                                <strong>{it.qty}x</strong> {it.name}
                                {it.variantName ? ` (${it.variantName})` : ''}
                              </p>
                            ))}
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`inline-block rounded-md px-2 py-0.5 text-[10px] font-bold ${
                                job.status === 'sent'
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : job.status === 'queued'
                                  ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                  : 'bg-red-50 text-red-700 border border-red-200'
                              }`}
                            >
                              {job.status === 'sent'
                                ? 'Terkirim'
                                : job.status === 'queued'
                                ? 'Antrean'
                                : 'Gagal'}
                            </span>
                            <p className="text-[10px] text-slate-500 mt-0.5 max-w-[200px]">
                              {job.statusMessage}
                            </p>
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1.5">
                            <button
                              type="button"
                              onClick={() => reprintTenantJob(job.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white hover:border-[#1d5bd6] px-2.5 py-1.5 text-[11px] font-bold text-slate-700"
                            >
                              <RefreshCw className="w-3 h-3 text-[#1d5bd6]" />
                              <span>Kirim</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setPreviewJob(job)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white hover:border-[#1d5bd6] px-2.5 py-1.5 text-[11px] font-bold text-slate-700"
                            >
                              <Printer className="w-3 h-3 text-emerald-600" />
                              <span>Tiket</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>

        <div>
          <button
            type="button"
            onClick={() => setShowBridge((v) => !v)}
            className="w-full px-5 py-3.5 flex items-center justify-between gap-2 text-left hover:bg-blue-50/40 transition-colors"
          >
            <span className="text-xs font-bold text-slate-700 inline-flex items-center gap-2">
              <Code2 className="w-4 h-4 text-[#1d5bd6]" />
              Script Bridge LAN / WiFi (Port 9100)
            </span>
            {showBridge ? (
              <ChevronUp className="w-4 h-4 text-slate-400" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-400" />
            )}
          </button>

          {showBridge && (
            <div className="px-5 pb-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] text-slate-500">
                  Jalankan di PC atau Termux pada WiFi/LAN yang sama untuk mencetak langsung ke IP printer port 9100.
                </p>
                <button
                  type="button"
                  onClick={handleCopyBridge}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 text-white px-3 py-1.5 text-xs font-semibold shrink-0"
                >
                  {copiedBridge ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedBridge ? 'Tersalin' : 'Salin'}</span>
                </button>
              </div>
              <pre className="rounded-xl bg-slate-900 text-slate-100 p-3 text-[11px] font-mono-num overflow-x-auto max-h-56 pos-scroll">
                {NODE_LAN_BRIDGE_SCRIPT}
              </pre>
            </div>
          )}
        </div>
      </div>

      {/* Simple "Pilih Printer" Modal (Portaled to document.body to avoid nesting inside SettingsView's <form>) */}
      {modal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-3 sm:p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) setModal(null);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              onKeyDown={(e) => {
                if (e.key === 'Escape') setModal(null);
                if (
                  e.key === 'Enter' &&
                  e.target instanceof HTMLInputElement &&
                  e.target.type !== 'checkbox'
                ) {
                  e.preventDefault();
                  handleModalSave();
                }
              }}
              className="w-full max-w-lg max-h-[92vh] rounded-2xl bg-white border border-blue-200/75 shadow-2xl flex flex-col overflow-hidden"
            >
            {/* Header */}
            <div className="bg-[#1d5bd6] px-5 py-4 flex items-center justify-between text-white shrink-0">
              <div className="min-w-0">
                <h3 className="text-base font-extrabold leading-tight">
                  {modal.kind === 'area' && modal.isNew ? 'Tambah Printer Area' : 'Pilih Printer'}
                </h3>
                <p className="text-[11px] text-blue-100 mt-0.5 truncate">
                  {modal.kind === 'slot' ? modal.label : modal.draft.name || 'Printer Area Baru'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModal(null)}
                className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 min-h-0 overflow-y-auto pos-scroll overscroll-contain p-5 space-y-4">
              {modal.kind === 'area' && (
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pb-3 border-b border-slate-100">
                  <div className="sm:col-span-5">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Nama Area
                    </label>
                    <input
                      type="text"
                      required
                      value={modal.draft.name}
                      onChange={(e) => updateModalDraft({ name: e.target.value })}
                      placeholder="Dapur / Bar"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[42px] focus:border-[#1d5bd6] focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Judul Tiket
                    </label>
                    <input
                      type="text"
                      value={modal.draft.tenantName}
                      onChange={(e) => updateModalDraft({ tenantName: e.target.value })}
                      placeholder="DAPUR"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[42px] focus:border-[#1d5bd6] focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Role</label>
                    <select
                      value={modal.draft.printerRole || 'Tenant'}
                      onChange={(e) =>
                        updateModalDraft({
                          printerRole: e.target.value as PrinterArea['printerRole'],
                          ...(e.target.value === 'Label' ? { printerType: 'label' } : {}),
                        })
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-2 py-2 text-xs font-bold min-h-[42px]"
                    >
                      <option value="Tenant">Tenant</option>
                      <option value="CO">CO</option>
                      <option value="Bill">Bill</option>
                      <option value="Main">Main</option>
                      <option value="Label">Label</option>
                    </select>
                  </div>
                </div>
              )}

              {/* Tipe Printer & Module Printer */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Tipe Printer
                  </label>
                  <select
                    value={modalType}
                    onChange={(e) =>
                      updateModalDraft({ printerType: e.target.value as PrinterType })
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-800 min-h-[44px] focus:border-[#1d5bd6] focus:outline-none"
                  >
                    <option value="thermal">Escpos (Thermal)</option>
                    <option value="label">Label</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Module Printer
                  </label>
                  <select
                    value={modalModule}
                    onChange={(e) =>
                      updateModalDraft({ printerModule: e.target.value as PrinterModule })
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-800 min-h-[44px] focus:border-[#1d5bd6] focus:outline-none"
                  >
                    {PRINTER_MODULE_LABELS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Printer Picker */}
              {modalIsBt && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-700">Printer</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={!bt.supported || bt.connecting}
                        onClick={async () => {
                          const res = await bt.connectNew();
                          notify(res.message, res.ok ? 'success' : 'error');
                          if (res.ok && res.deviceId) {
                            updateModalDraft({
                              bluetoothDeviceId: res.deviceId,
                              bluetoothDeviceName: res.deviceName || 'Printer Bluetooth',
                            });
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                      >
                        {bt.connecting ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Bluetooth className="w-3.5 h-3.5" />
                        )}
                        <span>{bt.connecting ? 'Menyambung...' : 'Hubungkan'}</span>
                      </button>
                      {matchedModalBtDev?.connected && (
                        <button
                          type="button"
                          onClick={() => {
                            bt.disconnect(matchedModalBtDev.id);
                            notify(`Bluetooth ${matchedModalBtDev.name} diputuskan.`, 'info');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white hover:bg-red-50 px-2.5 py-1.5 text-xs font-bold text-red-600"
                          title="Putuskan"
                        >
                          <Unplug className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <select
                    value={modal.draft.bluetoothDeviceId || ''}
                    onChange={(e) => {
                      const id = e.target.value;
                      const dev = bt.devices.find((d) => d.id === id);
                      updateModalDraft({
                        bluetoothDeviceId: id || undefined,
                        bluetoothDeviceName: dev?.name || undefined,
                      });
                    }}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold min-h-[42px]"
                  >
                    <option value="">-</option>
                    {modal.draft.bluetoothDeviceId &&
                      !bt.devices.some((d) => d.id === modal.draft.bluetoothDeviceId) && (
                        <option value={modal.draft.bluetoothDeviceId}>
                          {modal.draft.bluetoothDeviceName || 'Printer Tersimpan'} (Terputus)
                        </option>
                      )}
                    {bt.devices.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({d.connected ? 'Terhubung' : 'Terputus'})
                      </option>
                    ))}
                  </select>
                  {!bt.supported && (
                    <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                      Browser ini tidak mendukung Web Bluetooth. Gunakan Chrome/Edge atau module Network / USB.
                    </p>
                  )}
                </div>
              )}

              {modalIsNet && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-700">
                      Alamat IP ({modalModule === 'wifi' ? 'WiFi' : 'Network'})
                    </span>
                    <button
                      type="button"
                      disabled={scanningIp}
                      onClick={handleScanIp}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] px-2.5 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                    >
                      {scanningIp ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Search className="w-3.5 h-3.5" />
                      )}
                      <span>{scanningIp ? 'Memindai...' : 'Pindai IP'}</span>
                    </button>
                  </div>

                  {detectedIps.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {detectedIps.map((host) => (
                        <button
                          key={`${host.ip}:${host.port}`}
                          type="button"
                          onClick={() => updateModalDraft({ ipAddress: host.ip, port: host.port })}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-mono-num font-bold ${
                            modal.draft.ipAddress === host.ip
                              ? 'bg-[#1d5bd6] text-white border-[#1d5bd6]'
                              : 'bg-white text-[#1d5bd6] border-blue-200'
                          }`}
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          <span>{host.label}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-12 gap-2">
                    <input
                      type="text"
                      value={modal.draft.ipAddress || ''}
                      onChange={(e) => updateModalDraft({ ipAddress: e.target.value })}
                      placeholder="192.168.1.100"
                      className="col-span-8 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono-num min-h-[40px]"
                    />
                    <input
                      type="number"
                      value={modal.draft.port || 9100}
                      onChange={(e) => updateModalDraft({ port: Number(e.target.value) || 9100 })}
                      className="col-span-4 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono-num min-h-[40px]"
                      placeholder="9100"
                    />
                  </div>

                  {isNativeApp() && (modal.draft.transportMode || 'bridge') === 'bridge' ? (
                    <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] leading-relaxed text-emerald-800">
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                      <span>
                        <strong>Cetak LAN Langsung Aktif ({getNativePlatformLabel()})</strong> — Cukup masukkan IP printer lalu klik <strong>Simpan</strong> atau <strong>Pindai IP</strong>. Tidak perlu script bridge tambahan.
                      </span>
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <select
                          value={modal.draft.transportMode || 'bridge'}
                          onChange={(e) =>
                            updateModalDraft({ transportMode: e.target.value as NetworkTransportMode })
                          }
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold min-h-[38px]"
                        >
                          <option value="bridge">Print Bridge HTTP (9100)</option>
                          <option value="epos">Epson ePOS Langsung</option>
                          <option value="rawbt">Android RawBT</option>
                          <option value="queue">Simpan ke Antrean</option>
                        </select>
                        {(modal.draft.transportMode || 'bridge') === 'bridge' && (
                          <input
                            type="text"
                            value={modal.draft.bridgeUrl || 'http://localhost:9101/print'}
                            onChange={(e) => updateModalDraft({ bridgeUrl: e.target.value })}
                            placeholder="http://localhost:9101/print"
                            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono-num min-h-[38px]"
                          />
                        )}
                      </div>

                      <p className="text-[11px] leading-relaxed text-slate-600 bg-blue-50/70 border border-blue-200/60 rounded-lg px-3 py-2">
                        {(modal.draft.transportMode || 'bridge') === 'rawbt' ? (
                          <>
                            Ketik IP printer dari struk self-test (misal <strong className="font-mono-num">192.168.1.100</strong>) — tidak wajib klik Pindai IP. Mode <strong>RawBT</strong> cocok untuk HP/Tablet Android (langsung jalan dari Vercel/HTTPS).
                          </>
                        ) : (modal.draft.transportMode || 'bridge') === 'epos' ? (
                          <>
                            Ketik IP printer Epson ePOS (misal <strong className="font-mono-num">192.168.1.100</strong>). Pastikan fitur ePOS-Print aktif; pada HTTPS (Vercel) browser dapat memblokir HTTP lokal.
                          </>
                        ) : (modal.draft.transportMode || 'bridge') === 'queue' ? (
                          <>
                            Tiket disimpan ke antrean cetak lokal tanpa mengirim langsung ke jaringan.
                          </>
                        ) : (
                          <>
                            Ketik IP printer langsung (misal <strong className="font-mono-num">192.168.1.100</strong>, port <strong className="font-mono-num">9100</strong>). Di browser web perlu script <em>bridge-printer.mjs</em>; atau pasang aplikasi <strong>EZ POS Windows (.msi) / Android (.apk)</strong> untuk cetak LAN langsung tanpa bridge.
                          </>
                        )}
                      </p>
                    </>
                  )}
                </div>
              )}

              {modalIsUsb && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-700">Printer USB</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void usb.refresh()}
                        className="p-1.5 rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-100"
                        title="Refresh"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={!usb.supported}
                        onClick={async () => {
                          const res = await usb.requestPrinter();
                          notify(res.message, res.ok ? 'success' : 'info');
                          if (res.ok && res.device) {
                            updateModalDraft({
                              usbDeviceId: res.device.id,
                              usbDeviceName: res.device.name,
                            });
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] px-2.5 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                      >
                        <Usb className="w-3.5 h-3.5" />
                        <span>Deteksi USB</span>
                      </button>
                    </div>
                  </div>
                  <select
                    value={modal.draft.usbDeviceId || ''}
                    onChange={(e) => {
                      const id = e.target.value;
                      const dev = usb.devices.find((d) => d.id === id);
                      updateModalDraft({
                        usbDeviceId: id || undefined,
                        usbDeviceName: dev?.name || undefined,
                      });
                    }}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold min-h-[40px]"
                  >
                    <option value="">-</option>
                    {usb.devices.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Paper / Label Size & Feed Lines */}
              <div className="grid grid-cols-2 gap-3">
                {modalType === 'thermal' ? (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Ukuran Kertas
                    </label>
                    <select
                      value={modal.draft.paperSize}
                      onChange={(e) =>
                        updateModalDraft({ paperSize: e.target.value as '58mm' | '80mm' })
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold min-h-[42px]"
                    >
                      <option value="58mm">58mm</option>
                      <option value="80mm">80mm</option>
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Ukuran Label
                    </label>
                    <div className="flex gap-1.5">
                      <select
                        value={modal.draft.labelSize || '40x30mm'}
                        onChange={(e) =>
                          updateModalDraft({ labelSize: e.target.value as LabelPaperSize })
                        }
                        className="flex-1 min-w-0 rounded-xl border border-slate-300 bg-white px-2 py-2 text-xs font-bold min-h-[42px]"
                      >
                        {LABEL_SIZES.map((ls) => (
                          <option key={ls} value={ls}>
                            {ls}
                          </option>
                        ))}
                      </select>
                      <select
                        value={modal.draft.labelProtocol || 'tspl'}
                        onChange={(e) =>
                          updateModalDraft({ labelProtocol: e.target.value as 'tspl' | 'escpos' })
                        }
                        className="rounded-xl border border-slate-300 bg-white px-2 py-2 text-xs font-bold min-h-[42px]"
                      >
                        <option value="tspl">TSPL</option>
                        <option value="escpos">ESC/POS</option>
                      </select>
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Jarak Setelah Cetak
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={modal.draft.feedLines ?? 0}
                    onChange={(e) =>
                      updateModalDraft({
                        feedLines: Math.max(0, Math.min(10, Number(e.target.value) || 0)),
                      })
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold font-mono-num min-h-[42px]"
                  />
                </div>
              </div>

              {/* Copy Count Stepper */}
              <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3.5 py-2.5">
                <span className="text-xs font-bold text-slate-700">Jumlah Copy</span>
                <div className="inline-flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      updateModalDraft({ copyCount: Math.max(1, (modal.draft.copyCount || 1) - 1) })
                    }
                    className="w-9 h-9 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-700"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={modal.draft.copyCount || 1}
                    onChange={(e) =>
                      updateModalDraft({
                        copyCount: Math.max(1, Math.min(10, Number(e.target.value) || 1)),
                      })
                    }
                    className="w-12 h-9 rounded-lg border border-slate-300 bg-white text-center text-sm font-bold font-mono-num"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateModalDraft({ copyCount: Math.min(10, (modal.draft.copyCount || 1) + 1) })
                    }
                    className="w-9 h-9 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-700"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Simple Checkboxes */}
              <div className="space-y-2">
                {(modalType === 'thermal' || modal.draft.labelProtocol === 'escpos') && (
                  <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3.5 py-2.5 cursor-pointer hover:bg-slate-50">
                    <span className="text-xs font-semibold text-slate-800">Potong Otomatis</span>
                    <input
                      type="checkbox"
                      checked={modal.draft.autoCut !== false}
                      onChange={(e) => updateModalDraft({ autoCut: e.target.checked })}
                      className="w-4 h-4 accent-[#1d5bd6]"
                    />
                  </label>
                )}

                {modalType === 'thermal' && (
                  <div className="rounded-xl border border-slate-200 px-3.5 py-2.5 space-y-2">
                      <label className="flex items-center justify-between gap-3 cursor-pointer">
                        <div>
                          <span className="block text-xs font-semibold text-slate-800">
                            Buka Laci Kasir Otomatis (Cash Drawer)
                          </span>
                          <span className="block text-[11px] text-slate-500">
                            Otomatis terbuka saat bayar Tunai (tidak untuk QRIS/Transfer/Debit) atau Tes Cetak.
                          </span>
                        </div>
                        <input
                          type="checkbox"
                          checked={Boolean(modal.draft.openCashDrawer)}
                          onChange={(e) =>
                            updateModalDraft({
                              openCashDrawer: e.target.checked,
                              cashDrawerPin: modal.draft.cashDrawerPin === 5 ? 5 : 2,
                            })
                          }
                          className="w-4 h-4 shrink-0 accent-[#1d5bd6]"
                        />
                      </label>
                      {modal.draft.openCashDrawer && (
                        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
                          <span className="text-[11px] font-semibold text-slate-600">
                            Pin Laci Kasir
                          </span>
                          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                            {([2, 5] as const).map((pin) => {
                              const active = (modal.draft.cashDrawerPin === 5 ? 5 : 2) === pin;
                              return (
                                <button
                                  key={pin}
                                  type="button"
                                  onClick={() => updateModalDraft({ cashDrawerPin: pin })}
                                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                                    active
                                      ? 'bg-[#1d5bd6] text-white'
                                      : 'text-slate-600 hover:text-slate-900'
                                  }`}
                                >
                                  Pin {pin}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                )}

                <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3.5 py-2.5 cursor-pointer hover:bg-slate-50">
                  <span className="text-xs font-semibold text-slate-800">
                    Disconnect Setelah Print
                  </span>
                  <input
                    type="checkbox"
                    checked={Boolean(modal.draft.disconnectAfterPrint)}
                    onChange={(e) => updateModalDraft({ disconnectAfterPrint: e.target.checked })}
                    className="w-4 h-4 accent-[#1d5bd6]"
                  />
                </label>

                {modal.kind === 'slot' && modal.slotKey === 'main' ? (
                  <>
                    <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3.5 py-2.5 cursor-pointer hover:bg-slate-50">
                      <span className="text-xs font-semibold text-slate-800">
                        Cetak otomatis saat pembayaran
                      </span>
                      <input
                        type="checkbox"
                        checked={Boolean(modal.draft.autoPrintOnPayment)}
                        onChange={(e) => updateModalDraft({ autoPrintOnPayment: e.target.checked })}
                        className="w-4 h-4 accent-[#1d5bd6]"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3.5 py-2.5 cursor-pointer hover:bg-slate-50">
                      <span className="text-xs font-semibold text-slate-800">
                        Cetak otomatis tagihan (Pre-Bill)
                      </span>
                      <input
                        type="checkbox"
                        checked={modal.billAutoPrint}
                        onChange={(e) =>
                          setModal((prev) =>
                            prev && prev.kind === 'slot'
                              ? { ...prev, billAutoPrint: e.target.checked }
                              : prev
                          )
                        }
                        className="w-4 h-4 accent-[#1d5bd6]"
                      />
                    </label>
                  </>
                ) : (
                  <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3.5 py-2.5 cursor-pointer hover:bg-slate-50">
                    <span className="text-xs font-semibold text-slate-800">Cetak otomatis</span>
                    <input
                      type="checkbox"
                      checked={Boolean(modal.draft.autoPrintOnOrder)}
                      onChange={(e) => updateModalDraft({ autoPrintOnOrder: e.target.checked })}
                      className="w-4 h-4 accent-[#1d5bd6]"
                    />
                  </label>
                )}

                {modal.kind === 'area' && (
                  <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3.5 py-2.5 cursor-pointer hover:bg-slate-50">
                    <span className="text-xs font-semibold text-slate-800">Aktif</span>
                    <input
                      type="checkbox"
                      checked={modal.draft.active}
                      onChange={(e) => updateModalDraft({ active: e.target.checked })}
                      className="w-4 h-4 accent-[#1d5bd6]"
                    />
                  </label>
                )}
              </div>

              {/* Optional Category Routing (collapsed by default inside modal) */}
              {modal.kind === 'area' && (
                <div className="pt-1 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setShowAreaCats((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1d5bd6] hover:underline"
                  >
                    <span>
                      Kategori Menu Otomatis
                      {modal.draft.defaultCategories.length > 0
                        ? ` (${modal.draft.defaultCategories.length})`
                        : ''}
                    </span>
                    {showAreaCats ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                  {showAreaCats && (
                    <div className="flex flex-wrap gap-1.5 mt-2.5">
                      {ALL_MENU_CATS.map((cat) => {
                        const selected = modal.draft.defaultCategories.includes(cat);
                        return (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => {
                              const next = selected
                                ? modal.draft.defaultCategories.filter((c) => c !== cat)
                                : [...modal.draft.defaultCategories, cat];
                              updateModalDraft({ defaultCategories: next });
                            }}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                              selected
                                ? 'bg-blue-50 border-[#1d5bd6] text-[#1d5bd6]'
                                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            {cat}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 bg-slate-50/90 border-t border-slate-200 flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setModal(null)}
                className="rounded-xl border border-slate-300 bg-white hover:bg-slate-100 px-5 py-2.5 text-sm font-bold text-slate-700 min-h-[44px]"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleModalSave}
                className="rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-6 py-2.5 text-sm font-bold text-white min-h-[44px]"
              >
                Simpan
              </button>
            </div>
          </div>
        </div>,
          document.body
        )}

      {/* Ticket Preview Modal */}
      {previewJob && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4">
          <div className="w-full max-w-md max-h-[90vh] rounded-2xl bg-white border border-blue-200/75 shadow-2xl flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-blue-200/50 bg-blue-50/40 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Tiket · {previewJob.tenantName}
                </h3>
                <p className="text-xs text-slate-500 font-mono-num">{previewJob.orderNumber}</p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewJob(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto pos-scroll bg-slate-100 p-5">
              <div
                className={`mx-auto h-fit bg-white text-slate-900 border border-slate-200 shadow-md px-4 py-5 font-mono-num text-xs leading-relaxed ${
                  previewJob.paperSize === '58mm' ? 'w-[252px]' : 'w-[336px]'
                }`}
              >
                <div className="text-center pb-2.5 mb-2.5 border-b border-dashed border-slate-400">
                  <p className="text-[11px] text-slate-500">{state.settings.outletName}</p>
                  <p className="text-sm font-extrabold tracking-wide">
                    TIKET {previewJob.tenantName}
                  </p>
                </div>
                <div className="space-y-1 text-[11px] pb-2.5 mb-2.5 border-b border-dashed border-slate-400">
                  <p>Order : <strong>{previewJob.orderNumber}</strong></p>
                  <p>Waktu : {formatDateTime(previewJob.createdAt)}</p>
                  <p>
                    Tipe :{' '}
                    {previewJob.tableName
                      ? `${previewJob.orderType} (${previewJob.tableName})`
                      : previewJob.orderType}
                  </p>
                  <p>Tamu : {previewJob.customerName}</p>
                  <p>Kasir : {previewJob.cashierName}</p>
                </div>
                <div className="space-y-2 pb-2.5 mb-2.5 border-b border-dashed border-slate-400">
                  {previewJob.items.map((it) => (
                    <div key={it.lineId}>
                      <p className="text-sm font-extrabold">
                        {it.qty}x {it.name}
                        {it.variantName ? ` (${it.variantName})` : ''}
                      </p>
                      {it.note && <p className="text-[11px] text-slate-600">* {it.note}</p>}
                    </div>
                  ))}
                </div>
                <p className="text-center text-[10px] text-slate-500">
                  Printer: {previewJob.printerName} ({previewJob.connectionType})
                </p>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-blue-50/40 border-t border-blue-200/50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => reprintTenantJob(previewJob.id)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-blue-700 px-4 py-2 text-xs font-bold text-white min-h-[40px]"
              >
                <Printer className="w-4 h-4" />
                <span>Cetak Ulang</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewJob(null)}
                className="rounded-xl border border-blue-200/70 bg-white hover:bg-slate-50 px-4 py-2 text-xs font-bold text-slate-700 min-h-[40px]"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
