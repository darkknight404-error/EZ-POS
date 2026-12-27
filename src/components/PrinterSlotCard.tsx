import React, { useState } from 'react';
import {
  Bluetooth,
  Cable,
  CheckCircle2,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Search,
  Tag,
  Unplug,
  Usb,
  Wifi,
} from 'lucide-react';
import { usePOS } from '../context/POSContext';
import {
  LabelPaperSize,
  NetworkTransportMode,
  PrinterModule,
  PrinterSlotConfig,
  PrinterType,
} from '../types/pos';
import { useBluetoothPrinter } from '../utils/bluetoothPrinter';
import {
  DiscoveredPrinterHost,
  discoverNetworkPrinters,
} from '../utils/networkPrinterDiscovery';
import {
  isBluetoothModule,
  isNetworkModule,
  isUsbModule,
  PRINTER_MODULE_LABELS,
  testSlotPrinter,
} from '../utils/printerDispatcher';
import { useUsbPrinters } from '../utils/usbPrinter';

interface PrinterSlotCardProps {
  slotKey: 'main' | 'co' | 'label';
  badge: string;
  badgeColorClass: string;
  title: string;
  subtitle: string;
  config: PrinterSlotConfig;
  onChange: (next: PrinterSlotConfig) => void;
  billAutoPrint?: boolean;
  onToggleBillAutoPrint?: (checked: boolean) => void;
}

const LABEL_SIZES: LabelPaperSize[] = ['30x20mm', '40x30mm', '50x30mm', '58x40mm'];

export const PrinterSlotCard: React.FC<PrinterSlotCardProps> = ({
  slotKey,
  badge,
  badgeColorClass,
  title,
  subtitle,
  config,
  onChange,
  billAutoPrint,
  onToggleBillAutoPrint,
}) => {
  const { state, notify, triggerPrinterAlert } = usePOS();
  const bt = useBluetoothPrinter();
  const usb = useUsbPrinters();

  const [scanningIp, setScanningIp] = useState(false);
  const [detectedIps, setDetectedIps] = useState<DiscoveredPrinterHost[]>([]);
  const [testing, setTesting] = useState(false);

  const isBt = isBluetoothModule(config.printerModule);
  const isNet = isNetworkModule(config.printerModule);
  const isUsb = isUsbModule(config.printerModule);

  const matchedBtDev = config.bluetoothDeviceId
    ? bt.devices.find((d) => d.id === config.bluetoothDeviceId)
    : bt.devices.find((d) => d.id === bt.defaultDeviceId) || bt.devices[0];

  const matchedUsbDev = config.usbDeviceId
    ? usb.devices.find((d) => d.id === config.usbDeviceId)
    : usb.devices[0];

  const update = (partial: Partial<PrinterSlotConfig>) => {
    onChange({ ...config, ...partial });
  };

  const handleAutoDetectIp = async () => {
    setScanningIp(true);
    try {
      const existingIps = state.printerAreas
        .filter((a) => a.ipAddress)
        .map((a) => ({ ip: a.ipAddress, port: a.port || 9100, label: a.name }));
      if (config.ipAddress) {
        existingIps.unshift({
          ip: config.ipAddress,
          port: config.port || 9100,
          label: 'IP Tersimpan',
        });
      }
      const res = await discoverNetworkPrinters({ existingIps });
      setDetectedIps(res.printers);
      if (res.printers.length > 0 && !config.ipAddress) {
        update({ ipAddress: res.printers[0].ip, port: res.printers[0].port });
      }
      notify(res.message, res.ok ? 'success' : 'info');
    } finally {
      setScanningIp(false);
    }
  };

  const handleTestPrint = async () => {
    setTesting(true);
    try {
      const res = await testSlotPrinter(config, state.settings, title);
      notify(res.message, res.ok ? 'success' : 'error');
      if (!res.ok) {
        triggerPrinterAlert(res.message);
      }
    } finally {
      setTesting(false);
    }
  };

  const statusText = isBt
    ? matchedBtDev?.connected
      ? `Terhubung: ${matchedBtDev.name}`
      : config.bluetoothDeviceName
      ? `Tersimpan: ${config.bluetoothDeviceName}`
      : 'Belum terhubung'
    : isNet
    ? config.ipAddress
      ? `${config.ipAddress}:${config.port || 9100}`
      : 'IP belum diisi'
    : matchedUsbDev
    ? `USB Terdeteksi: ${matchedUsbDev.name}`
    : 'Belum ada USB terdeteksi';

  const statusOk = isBt
    ? Boolean(matchedBtDev?.connected)
    : isNet
    ? Boolean(config.ipAddress?.trim())
    : Boolean(matchedUsbDev);

  return (
    <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/50 shadow-sm p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-blue-200/50 pb-3.5">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#1d5bd6] flex items-center justify-center shrink-0">
            {config.printerType === 'label' ? (
              <Tag className="w-5 h-5" />
            ) : isUsb ? (
              <Usb className="w-5 h-5" />
            ) : isNet ? (
              config.printerModule === 'wifi' ? (
                <Wifi className="w-5 h-5" />
              ) : (
                <Cable className="w-5 h-5" />
              )
            ) : (
              <Bluetooth className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-block rounded-md border px-2 py-0.5 text-[10px] font-extrabold tracking-wide ${badgeColorClass}`}
              >
                {badge}
              </span>
              <h3 className="text-base font-bold text-slate-900">{title}</h3>
              <span
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold border ${
                  statusOk
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-slate-50 text-slate-600 border-slate-200'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    statusOk ? 'bg-emerald-500' : 'bg-slate-400'
                  }`}
                />
                {statusText}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {slotKey === 'label' && (
            <label className="inline-flex items-center gap-2 rounded-xl border border-blue-200/70 bg-blue-50/40 px-3 py-2 text-xs font-bold text-slate-800 cursor-pointer min-h-[40px]">
              <input
                type="checkbox"
                checked={config.enabled}
                onChange={(e) => update({ enabled: e.target.checked })}
                className="w-4 h-4 accent-[#1d5bd6]"
              />
              <span>Aktifkan</span>
            </label>
          )}
          <button
            type="button"
            disabled={testing}
            onClick={handleTestPrint}
            className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200/75 bg-white hover:border-[#1d5bd6] hover:bg-blue-50/40 px-3.5 py-2 text-xs font-bold text-slate-700 min-h-[40px] disabled:opacity-50"
          >
            {testing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1d5bd6]" />
            ) : (
              <Play className="w-3.5 h-3.5 text-[#1d5bd6]" />
            )}
            <span>{testing ? 'Mengirim...' : 'Test Print'}</span>
          </button>
        </div>
      </div>

      {/* Row 1: Tipe Printer & Module Printer */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
        <div className="md:col-span-4">
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            Tipe Printer
          </label>
          <div className="grid grid-cols-2 gap-1.5 bg-slate-100/80 border border-blue-200/50 p-1 rounded-xl">
            {(
              [
                ['thermal', 'Thermal'],
                ['label', 'Label'],
              ] as Array<[PrinterType, string]>
            ).map(([tVal, tLabel]) => (
              <button
                key={tVal}
                type="button"
                onClick={() => update({ printerType: tVal })}
                className={`py-2 rounded-lg text-xs font-bold transition-colors ${
                  config.printerType === tVal
                    ? 'bg-white text-[#1d5bd6] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tLabel}
              </button>
            ))}
          </div>
        </div>

        <div className="md:col-span-8">
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            Module Printer
          </label>
          <select
            value={config.printerModule}
            onChange={(e) => update({ printerModule: e.target.value as PrinterModule })}
            className="w-full rounded-xl border border-blue-200/75 bg-white px-3 py-2.5 text-xs font-bold text-slate-800 min-h-[42px] focus:border-[#1d5bd6] focus:outline-none"
          >
            {PRINTER_MODULE_LABELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Row 2: Device Selection (Bluetooth / Network & WiFi / USB) */}
      {isBt && (
        <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3.5 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-slate-900">
                Pilih Printer Bluetooth ({config.printerModule === 'bluetooth_general_l' ? 'General L / Large' : 'General'})
              </p>
              <p className="text-[11px] text-slate-500">
                Pilih perangkat Bluetooth yang sudah terkoneksi atau pasangkan printer baru.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={!bt.supported || bt.connecting}
                onClick={async () => {
                  const res = await bt.connectNew();
                  notify(res.message, res.ok ? 'success' : 'error');
                  if (!res.ok) triggerPrinterAlert(res.message);
                  if (res.ok && res.deviceId) {
                    update({
                      bluetoothDeviceId: res.deviceId,
                      bluetoothDeviceName: res.deviceName || 'Printer Bluetooth',
                    });
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                {bt.connecting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                <span>{bt.devices.length > 0 ? 'Hubungkan / Tambah BT' : 'Hubungkan Bluetooth'}</span>
              </button>

              {matchedBtDev?.connected && (
                <button
                  type="button"
                  onClick={() => {
                    bt.disconnect(matchedBtDev.id);
                    notify(`Bluetooth ${matchedBtDev.name} diputuskan.`, 'info');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white hover:bg-red-50 px-2.5 py-2 text-xs font-bold text-red-600"
                  title="Putuskan Bluetooth"
                >
                  <Unplug className="w-3.5 h-3.5" />
                  <span>Putuskan</span>
                </button>
              )}
            </div>
          </div>

          <select
            value={config.bluetoothDeviceId || ''}
            onChange={(e) => {
              const id = e.target.value;
              const dev = bt.devices.find((d) => d.id === id);
              update({
                bluetoothDeviceId: id || undefined,
                bluetoothDeviceName: dev?.name || undefined,
              });
            }}
            className="w-full rounded-xl border border-blue-200/75 bg-white px-3 py-2.5 text-xs font-semibold min-h-[40px]"
          >
            <option value="">Otomatis (Gunakan Bluetooth Utama Terkoneksi)</option>
            {config.bluetoothDeviceId &&
              !bt.devices.some((d) => d.id === config.bluetoothDeviceId) && (
                <option value={config.bluetoothDeviceId}>
                  {config.bluetoothDeviceName || 'Printer Tersimpan'} (Terputus)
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
              Web Bluetooth tidak tersedia di browser ini. Gunakan Chrome Android/Desktop (HTTPS) atau ganti ke module Network / WiFi / USB.
            </p>
          )}
        </div>
      )}

      {isNet && (
        <div className="rounded-xl border border-blue-200/75 bg-blue-50/40 p-3.5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-slate-900">
                Konfigurasi IP {config.printerModule === 'wifi' ? 'WiFi' : config.printerModule === 'network_l' ? 'Network L (Large)' : 'Network / LAN'}
              </p>
              <p className="text-[11px] text-slate-500">
                Masukkan alamat IP printer secara manual atau klik Auto Deteksi IP di jaringan lokal.
              </p>
            </div>
            <button
              type="button"
              disabled={scanningIp}
              onClick={handleAutoDetectIp}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] px-3 py-2 text-xs font-bold text-white shrink-0 disabled:opacity-50"
            >
              {scanningIp ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Search className="w-3.5 h-3.5" />
              )}
              <span>{scanningIp ? 'Memindai IP...' : 'Auto Deteksi Alamat IP'}</span>
            </button>
          </div>

          {detectedIps.length > 0 && (
            <div className="rounded-lg bg-white border border-blue-200/75 p-2.5 space-y-1.5">
              <p className="text-[11px] font-bold text-slate-600">
                IP Printer Terdeteksi (klik untuk pilih):
              </p>
              <div className="flex flex-wrap gap-1.5">
                {detectedIps.map((host) => {
                  const selected =
                    config.ipAddress === host.ip && (config.port || 9100) === host.port;
                  return (
                    <button
                      key={`${host.ip}:${host.port}`}
                      type="button"
                      onClick={() => update({ ipAddress: host.ip, port: host.port })}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-mono-num font-bold transition-colors ${
                        selected
                          ? 'bg-[#1d5bd6] text-white border-[#1d5bd6]'
                          : 'bg-blue-50/70 text-[#1d5bd6] border-blue-200 hover:bg-blue-100'
                      }`}
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      <span>{host.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <div className="sm:col-span-5">
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Alamat IP Printer
              </label>
              <input
                type="text"
                value={config.ipAddress || ''}
                onChange={(e) => update({ ipAddress: e.target.value })}
                placeholder="192.168.1.100"
                className="w-full rounded-xl border border-blue-200/75 bg-white px-3 py-2 text-xs font-mono-num min-h-[40px]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Port</label>
              <input
                type="number"
                value={config.port || 9100}
                onChange={(e) => update({ port: Number(e.target.value) || 9100 })}
                className="w-full rounded-xl border border-blue-200/75 bg-white px-3 py-2 text-xs font-mono-num min-h-[40px]"
              />
            </div>
            <div className="sm:col-span-5">
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Protokol Pengiriman
              </label>
              <select
                value={config.transportMode || 'bridge'}
                onChange={(e) =>
                  update({ transportMode: e.target.value as NetworkTransportMode })
                }
                className="w-full rounded-xl border border-blue-200/75 bg-white px-3 py-2 text-xs font-semibold min-h-[40px]"
              >
                <option value="bridge">Print Bridge HTTP -&gt; Port 9100</option>
                <option value="epos">Epson ePOS LAN/WiFi Langsung</option>
                <option value="rawbt">Android RawBT Service</option>
                <option value="queue">Simpan ke Antrean Tiket</option>
              </select>
            </div>
          </div>

          {(config.transportMode || 'bridge') === 'bridge' && (
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                URL Bridge Lokal
              </label>
              <input
                type="text"
                value={config.bridgeUrl || 'http://localhost:9101/print'}
                onChange={(e) => update({ bridgeUrl: e.target.value })}
                placeholder="http://localhost:9101/print"
                className="w-full rounded-xl border border-blue-200/75 bg-white px-3 py-2 text-xs font-mono-num min-h-[38px]"
              />
            </div>
          )}
        </div>
      )}

      {isUsb && (
        <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-3.5 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-slate-900">Deteksi Printer USB Otomatis</p>
              <p className="text-[11px] text-slate-600">
                {usb.devices.length > 0
                  ? `${usb.devices.length} perangkat printer USB sudah terdeteksi siap cetak.`
                  : 'Colokkan printer USB lalu klik Deteksi USB untuk memberi izin perangkat.'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void usb.refresh()}
                className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white hover:bg-blue-50 px-2.5 py-2 text-xs font-bold text-slate-700"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                disabled={!usb.supported}
                onClick={async () => {
                  const res = await usb.requestPrinter();
                  notify(res.message, res.ok ? 'success' : 'info');
                  if (res.ok && res.device) {
                    update({
                      usbDeviceId: res.device.id,
                      usbDeviceName: res.device.name,
                    });
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                <Usb className="w-3.5 h-3.5" />
                <span>Deteksi / Pilih USB</span>
              </button>
            </div>
          </div>

          <select
            value={config.usbDeviceId || ''}
            onChange={(e) => {
              const id = e.target.value;
              const dev = usb.devices.find((d) => d.id === id);
              update({
                usbDeviceId: id || undefined,
                usbDeviceName: dev?.name || undefined,
              });
            }}
            className="w-full rounded-xl border border-blue-200/75 bg-white px-3 py-2 text-xs font-semibold min-h-[40px]"
          >
            <option value="">
              {usb.devices.length > 0
                ? `Otomatis (${usb.devices[0].name})`
                : 'Belum ada perangkat USB terdeteksi'}
            </option>
            {usb.devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} (USB Terdeteksi)
              </option>
            ))}
          </select>

          {!usb.supported && (
            <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
              WebUSB memerlukan Chrome / Edge Desktop atau Android.
            </p>
          )}
        </div>
      )}

      {/* Row 3: Ukuran Kertas / Label, Jumlah Copy, Putuskan Koneksi */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {config.printerType === 'thermal' ? (
          <div className="rounded-xl border border-blue-200/55 bg-slate-50/70 p-3">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1.5">
              Ukuran Kertas
            </label>
            <div className="grid grid-cols-2 gap-1 bg-white border border-blue-200/60 p-0.5 rounded-lg">
              {(['58mm', '80mm'] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => update({ paperSize: sz })}
                  className={`py-1.5 rounded-md text-xs font-bold font-mono-num ${
                    config.paperSize === sz
                      ? 'bg-[#1d5bd6] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {sz}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-blue-200/55 bg-slate-50/70 p-3 space-y-1.5">
            <label className="block text-[11px] font-semibold text-slate-600">
              Ukuran Stiker Label
            </label>
            <div className="flex gap-1.5">
              <select
                value={config.labelSize || '40x30mm'}
                onChange={(e) => update({ labelSize: e.target.value as LabelPaperSize })}
                className="flex-1 rounded-lg border border-blue-200/75 bg-white px-2 py-1.5 text-xs font-bold font-mono-num"
              >
                {LABEL_SIZES.map((ls) => (
                  <option key={ls} value={ls}>
                    {ls}
                  </option>
                ))}
              </select>
              <select
                value={config.labelProtocol || 'tspl'}
                onChange={(e) =>
                  update({ labelProtocol: e.target.value as 'tspl' | 'escpos' })
                }
                className="rounded-lg border border-blue-200/75 bg-white px-2 py-1.5 text-xs font-bold"
              >
                <option value="tspl">TSPL</option>
                <option value="escpos">ESC/POS</option>
              </select>
            </div>
          </div>
        )}

        {/* Jumlah Copy & Jarak Setelah Cetak */}
        <div className="rounded-xl border border-blue-200/55 bg-slate-50/70 p-3 space-y-2">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Jumlah Copy Cetak
            </label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => update({ copyCount: Math.max(1, (config.copyCount || 1) - 1) })}
                className="w-8 h-8 rounded-lg border border-blue-200/75 bg-white font-bold text-slate-700"
              >
                -
              </button>
              <input
                type="number"
                min={1}
                max={10}
                value={config.copyCount || 1}
                onChange={(e) =>
                  update({ copyCount: Math.max(1, Math.min(10, Number(e.target.value) || 1)) })
                }
                className="w-full h-8 rounded-lg border border-blue-200/75 bg-white text-center text-xs font-bold font-mono-num"
              />
              <button
                type="button"
                onClick={() => update({ copyCount: Math.min(10, (config.copyCount || 1) + 1) })}
                className="w-8 h-8 rounded-lg border border-blue-200/75 bg-white font-bold text-slate-700"
              >
                +
              </button>
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 pt-1 border-t border-blue-100/80">
            <label className="text-[10px] font-semibold text-slate-600">
              Jarak Setelah Cetak
            </label>
            <input
              type="number"
              min={0}
              max={10}
              value={config.feedLines ?? 0}
              onChange={(e) =>
                update({ feedLines: Math.max(0, Math.min(10, Number(e.target.value) || 0)) })
              }
              className="w-14 h-7 rounded-md border border-blue-200/75 bg-white text-center text-xs font-bold font-mono-num"
              title="Jumlah baris spasi kosong setelah cetak"
            />
          </div>
        </div>

        {/* Disconnect After Print */}
        <label className="rounded-xl border border-blue-200/55 bg-slate-50/70 p-3 flex items-center justify-between gap-2 cursor-pointer">
          <div>
            <p className="text-xs font-bold text-slate-900">Putuskan Setelah Print</p>
            <p className="text-[10px] text-slate-500">Lepas koneksi selesai cetak</p>
          </div>
          <input
            type="checkbox"
            checked={Boolean(config.disconnectAfterPrint)}
            onChange={(e) => update({ disconnectAfterPrint: e.target.checked })}
            className="w-4 h-4 accent-[#1d5bd6] shrink-0"
          />
        </label>

        {/* Auto-Cut (for thermal) / Auto-Print for CO & Label */}
        {slotKey === 'main' ? (
          <label className="rounded-xl border border-blue-200/55 bg-slate-50/70 p-3 flex items-center justify-between gap-2 cursor-pointer">
            <div>
              <p className="text-xs font-bold text-slate-900">Auto-Cut Kertas</p>
              <p className="text-[10px] text-slate-500">Potong otomatis (80mm)</p>
            </div>
            <input
              type="checkbox"
              checked={config.autoCut !== false}
              onChange={(e) => update({ autoCut: e.target.checked })}
              className="w-4 h-4 accent-[#1d5bd6] shrink-0"
            />
          </label>
        ) : (
          <label className="rounded-xl border border-blue-200/55 bg-slate-50/70 p-3 flex items-center justify-between gap-2 cursor-pointer">
            <div>
              <p className="text-xs font-bold text-slate-900">
                {slotKey === 'co' ? 'Cetak Otomatis CO' : 'Cetak Otomatis Label'}
              </p>
              <p className="text-[10px] text-slate-500">
                {slotKey === 'co'
                  ? 'Cetak saat simpan / bayar order'
                  : 'Cetak stiker per item pesanan'}
              </p>
            </div>
            <input
              type="checkbox"
              checked={Boolean(config.autoPrintOnOrder)}
              onChange={(e) => update({ autoPrintOnOrder: e.target.checked })}
              className="w-4 h-4 accent-[#1d5bd6] shrink-0"
            />
          </label>
        )}
      </div>

      {/* Row 4: Main-only auto-print options when payment & pre-bill */}
      {slotKey === 'main' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <p className="text-xs font-bold text-slate-900">
                Cetak Otomatis Bill / Struk Ketika Pembayaran
              </p>
              <p className="text-[11px] text-slate-600">
                Langsung mencetak struk ke Printer Main saat transaksi selesai dibayar
              </p>
            </div>
            <input
              type="checkbox"
              checked={Boolean(config.autoPrintOnPayment)}
              onChange={(e) => update({ autoPrintOnPayment: e.target.checked })}
              className="w-4 h-4 accent-[#1d5bd6] shrink-0"
            />
          </label>

          {onToggleBillAutoPrint && (
            <label className="rounded-xl border border-amber-200/80 bg-amber-50/40 px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-xs font-bold text-slate-900">
                  Cetak Otomatis Tagihan (Pre-Bill) Saat Simpan Order
                </p>
                <p className="text-[11px] text-slate-600">
                  Cetak tagihan sementara ke Main saat order disimpan (belum bayar)
                </p>
              </div>
              <input
                type="checkbox"
                checked={Boolean(billAutoPrint)}
                onChange={(e) => onToggleBillAutoPrint(e.target.checked)}
                className="w-4 h-4 accent-[#1d5bd6] shrink-0"
              />
            </label>
          )}
        </div>
      )}
    </div>
  );
};
