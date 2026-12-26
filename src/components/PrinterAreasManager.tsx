import React, { useMemo, useState } from 'react';
import {
  Bluetooth,
  Cable,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Edit3,
  Loader2,
  Monitor,
  Play,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Trash2,
  Usb,
  Wifi,
  X,
} from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { MENU_CATEGORIES } from '../data/initialData';
import {
  LabelPaperSize,
  NetworkTransportMode,
  PrinterArea,
  PrinterConnectionType,
  PrinterModule,
  PrinterType,
  TenantPrintJob,
} from '../types/pos';
import { useBluetoothPrinter } from '../utils/bluetoothPrinter';
import { formatDateTime, uid } from '../utils/format';
import {
  DiscoveredPrinterHost,
  discoverNetworkPrinters,
} from '../utils/networkPrinterDiscovery';
import {
  isBluetoothModule,
  isNetworkModule,
  isUsbModule,
  PRINTER_MODULE_LABELS,
} from '../utils/printerDispatcher';
import {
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

const EMPTY_AREA: PrinterArea = {
  id: '',
  name: '',
  tenantName: '',
  connectionType: 'WiFi',
  printerType: 'thermal',
  printerModule: 'wifi',
  ipAddress: '192.168.1.105',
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
  copyCount: 1,
  active: true,
  defaultCategories: [],
};

export const PrinterAreasManager: React.FC = () => {
  const {
    state,
    upsertPrinterArea,
    deletePrinterArea,
    reprintTenantJob,
    clearTenantPrintJobs,
    notify,
    triggerPrinterAlert,
  } = usePOS();
  const bt = useBluetoothPrinter();
  const usb = useUsbPrinters();

  const [editingArea, setEditingArea] = useState<PrinterArea | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [showBridgeScript, setShowBridgeScript] = useState(false);
  const [copiedBridge, setCopiedBridge] = useState(false);
  const [previewJob, setPreviewJob] = useState<TenantPrintJob | null>(null);
  const [scanningIp, setScanningIp] = useState(false);
  const [detectedIps, setDetectedIps] = useState<DiscoveredPrinterHost[]>([]);

  const productCountByArea = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of state.products) {
      const resolvedAreas = resolveProductPrinterAreas(p, state.printerAreas);
      for (const resolved of resolvedAreas) {
        map.set(resolved.id, (map.get(resolved.id) || 0) + 1);
      }
    }
    return map;
  }, [state.products, state.printerAreas]);

  const handleOpenAdd = () => {
    setDetectedIps([]);
    setEditingArea({
      ...EMPTY_AREA,
      id: uid('prt'),
    });
  };

  const handleSaveArea = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingArea) return;
    if (!editingArea.name.trim() || !editingArea.tenantName.trim()) {
      notify('Nama printer dan nama area/tenant wajib diisi.', 'error');
      return;
    }
    const mod = inferModuleFromArea(editingArea);
    upsertPrinterArea({
      ...editingArea,
      printerModule: mod,
      connectionType: moduleToConnectionType(mod),
      printerType: editingArea.printerType || 'thermal',
      name: editingArea.name.trim(),
      tenantName: editingArea.tenantName.trim().toUpperCase(),
      ipAddress: editingArea.ipAddress.trim(),
      port: Number(editingArea.port) || 9100,
      bridgeUrl: editingArea.bridgeUrl.trim() || 'http://localhost:9101/print',
      copyCount: Math.max(1, Math.min(10, Math.round(editingArea.copyCount || 1))),
    });
    setEditingArea(null);
  };

  const handleAutoDetectIp = async () => {
    setScanningIp(true);
    try {
      const existingIps = state.printerAreas
        .filter((a) => a.ipAddress)
        .map((a) => ({ ip: a.ipAddress, port: a.port || 9100, label: a.name }));
      const res = await discoverNetworkPrinters({ existingIps });
      setDetectedIps(res.printers);
      if (res.printers.length > 0 && editingArea && !editingArea.ipAddress) {
        setEditingArea((a) =>
          a ? { ...a, ipAddress: res.printers[0].ip, port: res.printers[0].port } : a
        );
      }
      notify(res.message, res.ok ? 'success' : 'info');
    } finally {
      setScanningIp(false);
    }
  };

  const handleTestArea = async (area: PrinterArea) => {
    setTestingId(area.id);
    const res = await testTenantPrinter(area, state.settings);
    setTestingId(null);
    notify(res.statusMessage, res.status === 'failed' ? 'error' : 'info');
    if (res.status === 'failed') {
      triggerPrinterAlert(res.statusMessage);
    }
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

  const renderConnBadge = (area: PrinterArea) => {
    const conn = area.connectionType;
    const modLabel =
      PRINTER_MODULE_LABELS.find((m) => m.id === inferModuleFromArea(area))?.label || conn;
    const cls =
      conn === 'LAN'
        ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
        : conn === 'WiFi'
        ? 'bg-sky-50 text-sky-700 border-sky-200'
        : conn === 'Bluetooth'
        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
        : conn === 'USB'
        ? 'bg-violet-50 text-violet-700 border-violet-200'
        : 'bg-slate-100 text-slate-700 border-slate-200';
    const Icon =
      conn === 'LAN'
        ? Cable
        : conn === 'WiFi'
        ? Wifi
        : conn === 'Bluetooth'
        ? Bluetooth
        : conn === 'USB'
        ? Usb
        : Monitor;
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold shrink-0 ${cls}`}
      >
        <Icon className="w-3 h-3" />
        {modLabel}
      </span>
    );
  };

  const editingMod = editingArea ? inferModuleFromArea(editingArea) : 'wifi';

  return (
    <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/50 shadow-sm p-5 space-y-5">
      {/* Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-block rounded-md bg-blue-50 border border-blue-200 px-2 py-0.5 text-[10px] font-extrabold text-[#1d5bd6]">
              PRINTER AREA
            </span>
            <h3 className="text-base font-bold text-slate-900">
              Tambah &amp; Kelola Printer Area / Tenant
            </h3>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Atur printer tambahan per area (Bar, Kitchen, Booth, Stiker Label) dengan konfigurasi lengkap seperti Printer Main.
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenAdd}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-4 py-2.5 text-xs font-bold text-white min-h-[42px] shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Tambah Printer Area</span>
        </button>
      </div>

      {/* Printer Areas Grid */}
      {state.printerAreas.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
          Belum ada printer area / tenant. Klik <strong>Tambah Printer Area</strong> untuk membuat printer baru.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {state.printerAreas.map((area) => {
            const count = productCountByArea.get(area.id) || 0;
            const copies = Math.max(1, Math.round(area.copyCount || 1));
            return (
              <div
                key={area.id}
                className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition-colors ${
                  area.active
                    ? 'border-blue-200/60 bg-white shadow-2xs'
                    : 'border-slate-200 bg-slate-50/80 opacity-70'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-extrabold text-slate-900 truncate">{area.name}</p>
                      <div className="flex flex-wrap items-center gap-1 mt-0.5">
                        <span className="inline-block rounded-md bg-blue-50 border border-blue-200 px-2 py-0.5 text-[10px] font-bold text-[#1d5bd6]">
                          AREA: {area.tenantName}
                        </span>
                        <span
                          className={`inline-block rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${
                            area.printerRole === 'Main'
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                              : area.printerRole === 'Bill'
                              ? 'bg-amber-50 border-amber-200 text-amber-700'
                              : area.printerRole === 'CO'
                              ? 'bg-purple-50 border-purple-200 text-purple-700'
                              : area.printerRole === 'Label'
                              ? 'bg-orange-50 border-orange-200 text-orange-700'
                              : 'bg-slate-100 border-slate-200 text-slate-700'
                          }`}
                        >
                          {area.printerRole === 'Main'
                            ? 'MAIN'
                            : area.printerRole === 'Bill'
                            ? 'BILL'
                            : area.printerRole === 'CO'
                            ? 'CO CHECKER'
                            : area.printerRole === 'Label'
                            ? 'LABEL'
                            : 'TENANT'}
                        </span>
                      </div>
                    </div>
                    {renderConnBadge(area)}
                  </div>

                  <div className="text-[11px] text-slate-600 font-mono-num space-y-0.5">
                    {(area.connectionType === 'LAN' || area.connectionType === 'WiFi') && (
                      <p>
                        IP: <strong>{area.ipAddress || '-'}</strong>:{area.port} ({area.transportMode})
                      </p>
                    )}
                    {area.connectionType === 'USB' && (
                      <p className="truncate">
                        USB: <strong>{area.usbDeviceName || 'Auto USB Terdeteksi'}</strong>
                      </p>
                    )}
                    {area.connectionType === 'Bluetooth' && (() => {
                      const matchedDev = area.bluetoothDeviceId
                        ? bt.devices.find((d) => d.id === area.bluetoothDeviceId)
                        : bt.devices.find((d) => d.id === bt.defaultDeviceId);
                      const isDevOnline = Boolean(matchedDev?.connected);
                      return (
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate">
                            BT: <strong>{area.bluetoothDeviceName || 'Default Bluetooth'}</strong>{' '}
                            <span className={isDevOnline ? 'text-emerald-600' : 'text-amber-600'}>
                              ({isDevOnline ? 'Terhubung' : 'Terputus'})
                            </span>
                          </p>
                          {!isDevOnline && bt.supported && (
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await bt.connectNew();
                                notify(res.message, res.ok ? 'success' : 'error');
                                if (!res.ok) {
                                  triggerPrinterAlert(res.message);
                                }
                                if (res.ok && res.deviceId) {
                                  upsertPrinterArea({
                                    ...area,
                                    bluetoothDeviceId: res.deviceId,
                                    bluetoothDeviceName: res.deviceName || area.bluetoothDeviceName,
                                  });
                                }
                              }}
                              className="text-[10px] font-bold text-[#1d5bd6] hover:underline shrink-0"
                            >
                              Hubungkan
                            </button>
                          )}
                        </div>
                      );
                    })()}
                    <p>
                      {(area.printerType || 'thermal') === 'label'
                        ? `Label ${area.labelSize || '40x30mm'}`
                        : `Kertas ${area.paperSize}`}{' '}
                      · {copies} copy ·{' '}
                      {area.autoPrintOnOrder ? 'Auto Print' : 'Manual'} ·{' '}
                      <strong>{count} menu</strong>
                    </p>
                  </div>

                  {area.defaultCategories.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {area.defaultCategories.map((cat) => (
                        <span
                          key={cat}
                          className="rounded-md bg-blue-50/60 border border-blue-200/60 px-1.5 py-0.5 text-[10px] font-medium text-slate-600"
                        >
                          {cat}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="pt-2.5 border-t border-blue-100/70 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={testingId === area.id}
                    onClick={() => handleTestArea(area)}
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-200/70 bg-white hover:border-[#1d5bd6] px-2.5 py-1.5 text-[11px] font-bold text-slate-700 disabled:opacity-50"
                  >
                    <Play className="w-3 h-3 text-[#1d5bd6]" />
                    <span>{testingId === area.id ? 'Mengirim...' : 'Test Print'}</span>
                  </button>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setDetectedIps([]);
                        setEditingArea({
                          ...area,
                          printerType: area.printerType || 'thermal',
                          printerModule: inferModuleFromArea(area),
                          labelSize: area.labelSize || '40x30mm',
                          labelProtocol: area.labelProtocol || 'tspl',
                          copyCount: Math.max(1, Math.round(area.copyCount || 1)),
                          disconnectAfterPrint: Boolean(area.disconnectAfterPrint),
                        });
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-blue-200/70 bg-white hover:bg-blue-50/40 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700"
                    >
                      <Edit3 className="w-3 h-3" />
                      <span>Edit</span>
                    </button>

                    {confirmDeleteId === area.id ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            deletePrinterArea(area.id);
                            setConfirmDeleteId(null);
                          }}
                          className="rounded-lg bg-red-600 text-white px-2 py-1 text-[10px] font-bold"
                        >
                          Hapus
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-600"
                        >
                          Batal
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(area.id)}
                        className="p-1.5 rounded-lg border border-red-200 bg-white text-red-500 hover:bg-red-50"
                        title="Hapus Printer Area"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Optional LAN/WiFi Local Print Bridge Script */}
      <div className="pt-2 border-t border-slate-100">
        <button
          type="button"
          onClick={() => setShowBridgeScript((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1d5bd6] hover:underline"
        >
          <Code2 className="w-4 h-4" />
          <span>
            {showBridgeScript
              ? 'Sembunyikan Script LAN/WiFi Print Bridge'
              : 'Lihat Script Bridge LAN/WiFi Port 9100 (bridge-printer.mjs)'}
          </span>
        </button>

        {showBridgeScript && (
          <div className="mt-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] text-slate-500">
                Jalankan file ini dengan Node.js di PC/Android Termux pada WiFi/LAN yang sama untuk mencetak langsung ke IP printer port 9100.
              </p>
              <button
                type="button"
                onClick={handleCopyBridge}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 text-white px-3 py-1.5 text-xs font-semibold shrink-0"
              >
                {copiedBridge ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedBridge ? 'Tersalin' : 'Salin Script'}</span>
              </button>
            </div>
            <pre className="rounded-xl bg-slate-900 text-slate-100 p-3 text-[11px] font-mono-num overflow-x-auto max-h-56 pos-scroll">
              {NODE_LAN_BRIDGE_SCRIPT}
            </pre>
          </div>
        )}
      </div>

      {/* Tenant Print Queue & History */}
      <div className="pt-3 border-t border-slate-200 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-sm font-bold text-slate-900">
            Antrean &amp; Log Tiket Tenant ({state.tenantPrintJobs.length})
          </h4>
          {state.tenantPrintJobs.length > 0 && (
            <button
              type="button"
              onClick={clearTenantPrintJobs}
              className="text-xs font-semibold text-slate-500 hover:text-red-600"
            >
              Bersihkan Log
            </button>
          )}
        </div>

        {state.tenantPrintJobs.length === 0 ? (
          <p className="text-xs text-slate-500">
            Belum ada tiket pesanan yang dikirim ke area/tenant. Saat pesanan disimpan/dibayar, tiket otomatis muncul di sini &amp; dikirim ke printer area.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-blue-200/55 bg-white">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-blue-50/60 border-b border-blue-200/60 text-slate-500 font-semibold">
                  <th className="py-2.5 px-3">Waktu / Order</th>
                  <th className="py-2.5 px-3">Tenant &amp; Printer</th>
                  <th className="py-2.5 px-3">Menu Dikirim</th>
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
                        title="Kirim ulang ke printer"
                      >
                        <RefreshCw className="w-3 h-3 text-[#1d5bd6]" />
                        <span>Kirim</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewJob(job)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white hover:border-[#1d5bd6] px-2.5 py-1.5 text-[11px] font-bold text-slate-700"
                        title="Pratinjau Tiket"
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

      {/* Add/Edit Printer Area Modal (Same Settings Pattern as Printer Main) */}
      {editingArea && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-3 sm:p-4">
          <form
            onSubmit={handleSaveArea}
            className="w-full max-w-xl max-h-[92vh] rounded-2xl bg-white border border-blue-200/75 shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-blue-200/50 bg-blue-50/40 flex items-center justify-between shrink-0">
              <h3 className="text-base font-bold text-slate-900">
                {state.printerAreas.some((pa) => pa.id === editingArea.id)
                  ? 'Edit Printer Area'
                  : 'Tambah Printer Area Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingArea(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto pos-scroll overscroll-contain p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Printer Area
                  </label>
                  <input
                    type="text"
                    required
                    value={editingArea.name}
                    onChange={(e) =>
                      setEditingArea((a) => (a ? { ...a, name: e.target.value } : a))
                    }
                    placeholder="Contoh: Printer Dapur Sate"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Area / Tenant (Judul Tiket)
                  </label>
                  <input
                    type="text"
                    required
                    value={editingArea.tenantName}
                    onChange={(e) =>
                      setEditingArea((a) => (a ? { ...a, tenantName: e.target.value } : a))
                    }
                    placeholder="Contoh: SATE PADANG / BAR"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[42px]"
                  />
                </div>
              </div>

              {/* Tipe Printer & Fungsi Role */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-5">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Tipe Printer
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 bg-slate-100 border border-blue-200/50 p-1 rounded-xl">
                    {(
                      [
                        ['thermal', 'Thermal'],
                        ['label', 'Label'],
                      ] as Array<[PrinterType, string]>
                    ).map(([tVal, tLabel]) => (
                      <button
                        key={tVal}
                        type="button"
                        onClick={() =>
                          setEditingArea((a) =>
                            a
                              ? {
                                  ...a,
                                  printerType: tVal,
                                  printerRole:
                                    tVal === 'label' && (!a.printerRole || a.printerRole === 'Tenant')
                                      ? 'Label'
                                      : a.printerRole,
                                }
                              : a
                          )
                        }
                        className={`py-1.5 rounded-lg text-xs font-bold transition-colors ${
                          (editingArea.printerType || 'thermal') === tVal
                            ? 'bg-white text-[#1d5bd6] shadow-xs'
                            : 'text-slate-600'
                        }`}
                      >
                        {tLabel}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="sm:col-span-7">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Module Printer
                  </label>
                  <select
                    value={editingMod}
                    onChange={(e) => {
                      const nextMod = e.target.value as PrinterModule;
                      setEditingArea((a) =>
                        a
                          ? {
                              ...a,
                              printerModule: nextMod,
                              connectionType: moduleToConnectionType(nextMod),
                            }
                          : a
                      );
                    }}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold min-h-[40px]"
                  >
                    {PRINTER_MODULE_LABELS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Fungsi / Role Printer Area
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {(
                    [
                      ['Tenant', 'Tenant Area'],
                      ['CO', 'CO Checker'],
                      ['Bill', 'Bill Tagihan'],
                      ['Main', 'Main Kasir'],
                      ['Label', 'Stiker Label'],
                    ] as const
                  ).map(([roleKey, roleLabel]) => {
                    const activeRole = (editingArea.printerRole || 'Tenant') === roleKey;
                    return (
                      <button
                        key={roleKey}
                        type="button"
                        onClick={() =>
                          setEditingArea((a) =>
                            a
                              ? {
                                  ...a,
                                  printerRole: roleKey,
                                  printerType: roleKey === 'Label' ? 'label' : a.printerType,
                                }
                              : a
                          )
                        }
                        className={`py-2 px-2 rounded-xl border text-[11px] font-bold transition-colors min-h-[38px] ${
                          activeRole
                            ? 'bg-[#1d5bd6] text-white border-[#1d5bd6]'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {roleLabel}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Network / WiFi Config + Auto IP Detect */}
              {isNetworkModule(editingMod) && (
                <div className="rounded-xl bg-blue-50/40 border border-blue-200/70 p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800">
                      Alamat IP Printer ({editingMod === 'wifi' ? 'WiFi' : 'Network'})
                    </span>
                    <button
                      type="button"
                      disabled={scanningIp}
                      onClick={handleAutoDetectIp}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] px-2.5 py-1.5 text-[11px] font-bold text-white disabled:opacity-50"
                    >
                      {scanningIp ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Search className="w-3 h-3" />
                      )}
                      <span>{scanningIp ? 'Memindai...' : 'Auto Deteksi Alamat IP'}</span>
                    </button>
                  </div>

                  {detectedIps.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {detectedIps.map((host) => (
                        <button
                          key={`${host.ip}:${host.port}`}
                          type="button"
                          onClick={() =>
                            setEditingArea((a) =>
                              a ? { ...a, ipAddress: host.ip, port: host.port } : a
                            )
                          }
                          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-mono-num font-bold ${
                            editingArea.ipAddress === host.ip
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

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        IP Address Printer
                      </label>
                      <input
                        type="text"
                        value={editingArea.ipAddress}
                        onChange={(e) =>
                          setEditingArea((a) => (a ? { ...a, ipAddress: e.target.value } : a))
                        }
                        placeholder="192.168.1.105"
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono-num min-h-[38px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Port
                      </label>
                      <input
                        type="number"
                        value={editingArea.port}
                        onChange={(e) =>
                          setEditingArea((a) =>
                            a ? { ...a, port: Number(e.target.value) || 9100 } : a
                          )
                        }
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono-num min-h-[38px]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Protokol Pengiriman
                      </label>
                      <select
                        value={editingArea.transportMode}
                        onChange={(e) =>
                          setEditingArea((a) =>
                            a
                              ? { ...a, transportMode: e.target.value as NetworkTransportMode }
                              : a
                          )
                        }
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold min-h-[38px]"
                      >
                        <option value="bridge">Print Bridge HTTP -&gt; Port 9100</option>
                        <option value="epos">Epson ePOS LAN/WiFi Langsung</option>
                        <option value="rawbt">Android RawBT Service</option>
                        <option value="queue">Simpan ke Antrean Tiket</option>
                      </select>
                    </div>
                    {editingArea.transportMode === 'bridge' && (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          URL Bridge Lokal
                        </label>
                        <input
                          type="text"
                          value={editingArea.bridgeUrl}
                          onChange={(e) =>
                            setEditingArea((a) => (a ? { ...a, bridgeUrl: e.target.value } : a))
                          }
                          placeholder="http://localhost:9101/print"
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono-num min-h-[38px]"
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Bluetooth Config */}
              {isBluetoothModule(editingMod) && (
                <div className="rounded-xl bg-emerald-50/50 border border-emerald-200 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-slate-900">
                        Perangkat Printer Bluetooth
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Pilih perangkat Bluetooth terhubung atau hubungkan printer Bluetooth baru.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={!bt.supported || bt.connecting}
                      onClick={async () => {
                        const res = await bt.connectNew();
                        notify(res.message, res.ok ? 'success' : 'error');
                        if (res.ok && res.deviceId) {
                          setEditingArea((a) =>
                            a
                              ? {
                                  ...a,
                                  bluetoothDeviceId: res.deviceId,
                                  bluetoothDeviceName: res.deviceName || 'Printer Thermal BT',
                                }
                              : a
                          );
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-2 text-[11px] font-bold text-white shrink-0 disabled:opacity-50"
                    >
                      <Bluetooth className="w-3.5 h-3.5" />
                      <span>{bt.connecting ? 'Menyambung...' : '+ Hubungkan BT'}</span>
                    </button>
                  </div>

                  <select
                    value={editingArea.bluetoothDeviceId || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      const found = bt.devices.find((d) => d.id === val);
                      setEditingArea((a) =>
                        a
                          ? {
                              ...a,
                              bluetoothDeviceId: val || undefined,
                              bluetoothDeviceName: found ? found.name : undefined,
                            }
                          : a
                      );
                    }}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold min-h-[40px]"
                  >
                    <option value="">Printer Bluetooth Utama (Default Kasir)</option>
                    {editingArea.bluetoothDeviceId &&
                      !bt.devices.some((d) => d.id === editingArea.bluetoothDeviceId) && (
                        <option value={editingArea.bluetoothDeviceId}>
                          {editingArea.bluetoothDeviceName || 'Perangkat Tersimpan'} (Terputus)
                        </option>
                      )}
                    {bt.devices.map((dev) => (
                      <option key={dev.id} value={dev.id}>
                        {dev.name} ({dev.connected ? 'Terhubung' : 'Terputus'})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* USB Config */}
              {isUsbModule(editingMod) && (
                <div className="rounded-xl bg-indigo-50/40 border border-indigo-200 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-slate-900">Deteksi Printer USB</p>
                      <p className="text-[11px] text-slate-600">
                        {usb.devices.length > 0
                          ? `${usb.devices.length} perangkat USB terdeteksi.`
                          : 'Belum ada perangkat USB terdeteksi.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={!usb.supported}
                      onClick={async () => {
                        const res = await usb.requestPrinter();
                        notify(res.message, res.ok ? 'success' : 'info');
                        if (res.ok && res.device) {
                          setEditingArea((a) =>
                            a
                              ? {
                                  ...a,
                                  usbDeviceId: res.device!.id,
                                  usbDeviceName: res.device!.name,
                                }
                              : a
                          );
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] px-3 py-2 text-[11px] font-bold text-white shrink-0 disabled:opacity-50"
                    >
                      <Usb className="w-3.5 h-3.5" />
                      <span>Deteksi / Pilih USB</span>
                    </button>
                  </div>

                  <select
                    value={editingArea.usbDeviceId || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      const found = usb.devices.find((d) => d.id === val);
                      setEditingArea((a) =>
                        a
                          ? {
                              ...a,
                              usbDeviceId: val || undefined,
                              usbDeviceName: found?.name || undefined,
                            }
                          : a
                      );
                    }}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold min-h-[40px]"
                  >
                    <option value="">
                      {usb.devices.length > 0
                        ? `Otomatis (${usb.devices[0].name})`
                        : 'Belum ada USB terdeteksi'}
                    </option>
                    {usb.devices.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} (USB Terdeteksi)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Paper / Label Size, Copy Count, Disconnect After Print, Auto Print */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {(editingArea.printerType || 'thermal') === 'thermal' ? (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Ukuran Kertas
                    </label>
                    <select
                      value={editingArea.paperSize}
                      onChange={(e) =>
                        setEditingArea((a) =>
                          a ? { ...a, paperSize: e.target.value as '58mm' | '80mm' } : a
                        )
                      }
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold min-h-[40px]"
                    >
                      <option value="58mm">58mm</option>
                      <option value="80mm">80mm</option>
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Ukuran Label
                    </label>
                    <select
                      value={editingArea.labelSize || '40x30mm'}
                      onChange={(e) =>
                        setEditingArea((a) =>
                          a ? { ...a, labelSize: e.target.value as LabelPaperSize } : a
                        )
                      }
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold min-h-[40px]"
                    >
                      {LABEL_SIZES.map((ls) => (
                        <option key={ls} value={ls}>
                          {ls}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Jumlah Copy
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={editingArea.copyCount || 1}
                    onChange={(e) =>
                      setEditingArea((a) =>
                        a
                          ? {
                              ...a,
                              copyCount: Math.max(1, Math.min(10, Number(e.target.value) || 1)),
                            }
                          : a
                      )
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold font-mono-num min-h-[40px]"
                  />
                </div>

                <label className="rounded-xl border border-slate-200 px-3 py-2 flex items-center justify-between text-xs font-semibold cursor-pointer">
                  <span>Diskonek Usai Print</span>
                  <input
                    type="checkbox"
                    checked={Boolean(editingArea.disconnectAfterPrint)}
                    onChange={(e) =>
                      setEditingArea((a) =>
                        a ? { ...a, disconnectAfterPrint: e.target.checked } : a
                      )
                    }
                    className="w-4 h-4 accent-[#1d5bd6]"
                  />
                </label>

                <label className="rounded-xl border border-slate-200 px-3 py-2 flex items-center justify-between text-xs font-semibold cursor-pointer">
                  <span>Auto Print</span>
                  <input
                    type="checkbox"
                    checked={editingArea.autoPrintOnOrder}
                    onChange={(e) =>
                      setEditingArea((a) =>
                        a ? { ...a, autoPrintOnOrder: e.target.checked } : a
                      )
                    }
                    className="w-4 h-4 accent-[#1d5bd6]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="rounded-xl border border-slate-200 px-3 py-2 flex items-center justify-between text-xs font-semibold cursor-pointer">
                  <span>Auto-Cut Kertas</span>
                  <input
                    type="checkbox"
                    checked={editingArea.autoCut}
                    onChange={(e) =>
                      setEditingArea((a) => (a ? { ...a, autoCut: e.target.checked } : a))
                    }
                    className="w-4 h-4 accent-[#1d5bd6]"
                  />
                </label>
                <label className="rounded-xl border border-slate-200 px-3 py-2 flex items-center justify-between text-xs font-semibold cursor-pointer">
                  <span>Status Printer Aktif</span>
                  <input
                    type="checkbox"
                    checked={editingArea.active}
                    onChange={(e) =>
                      setEditingArea((a) => (a ? { ...a, active: e.target.checked } : a))
                    }
                    className="w-4 h-4 accent-[#1d5bd6]"
                  />
                </label>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Kategori Menu Otomatis (Opsional — bisa juga diatur per produk di menu Produk)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_MENU_CATS.map((cat) => {
                    const selected = editingArea.defaultCategories.includes(cat);
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() =>
                          setEditingArea((a) => {
                            if (!a) return a;
                            const next = selected
                              ? a.defaultCategories.filter((c) => c !== cat)
                              : [...a.defaultCategories, cat];
                            return { ...a, defaultCategories: next };
                          })
                        }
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
              </div>
            </div>

            <div className="px-5 py-3.5 bg-blue-50/40 border-t border-blue-200/50 flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setEditingArea(null)}
                className="rounded-xl border border-blue-200/70 bg-white hover:bg-slate-50 px-4 py-2 text-xs font-bold text-slate-700 min-h-[40px]"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-5 py-2 text-xs font-bold text-white min-h-[40px]"
              >
                Simpan Printer Area
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Tenant Ticket Thermal Preview Modal */}
      {previewJob && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4">
          <div className="w-full max-w-md max-h-[90vh] rounded-2xl bg-white border border-blue-200/75 shadow-2xl flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-blue-200/50 bg-blue-50/40 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Tiket Area · {previewJob.tenantName}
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
                id="thermal-receipt-print"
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
                  <div className="grid grid-cols-[62px_10px_1fr] items-baseline">
                    <span className="text-slate-500">Order</span>
                    <span className="text-slate-500 text-center">:</span>
                    <span className="font-bold">{previewJob.orderNumber}</span>
                  </div>
                  <div className="grid grid-cols-[62px_10px_1fr] items-baseline">
                    <span className="text-slate-500">Waktu</span>
                    <span className="text-slate-500 text-center">:</span>
                    <span>{formatDateTime(previewJob.createdAt)}</span>
                  </div>
                  <div className="grid grid-cols-[62px_10px_1fr] items-baseline">
                    <span className="text-slate-500">Tipe</span>
                    <span className="text-slate-500 text-center">:</span>
                    <span>
                      {previewJob.tableName
                        ? `${previewJob.orderType} (${previewJob.tableName})`
                        : previewJob.orderType}
                    </span>
                  </div>
                  <div className="grid grid-cols-[62px_10px_1fr] items-baseline">
                    <span className="text-slate-500">Pelanggan</span>
                    <span className="text-slate-500 text-center">:</span>
                    <span>{previewJob.customerName}</span>
                  </div>
                  <div className="grid grid-cols-[62px_10px_1fr] items-baseline">
                    <span className="text-slate-500">Kasir</span>
                    <span className="text-slate-500 text-center">:</span>
                    <span>{previewJob.cashierName}</span>
                  </div>
                </div>

                <div className="space-y-2 pb-2.5 mb-2.5 border-b border-dashed border-slate-400">
                  {previewJob.items.map((it) => (
                    <div key={it.lineId}>
                      <p className="text-sm font-extrabold">
                        {it.qty}x {it.name}
                        {it.variantName ? ` (${it.variantName})` : ''}
                      </p>
                      {it.modifiers && it.modifiers.length > 0 && (
                        <p className="text-[11px] text-slate-700">
                          +{' '}
                          {it.modifiers
                            .map((m) => (m.qty && m.qty > 1 ? `${m.name} x${m.qty}` : m.name))
                            .join(', ')}
                        </p>
                      )}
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
                <span>Kirim Cetak Ulang</span>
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
