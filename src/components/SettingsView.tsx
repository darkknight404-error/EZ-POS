import React, { useEffect, useRef, useState } from 'react';
import {
  Armchair,
  Bluetooth,
  Camera,
  Check,
  ChefHat,
  ChevronDown,
  Clock,
  Cloud,
  Code2,
  Copy,
  Database,
  Download,
  Edit3,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  Info,
  KeyRound,
  Laptop,
  LayoutGrid,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Mail,
  Monitor,
  Network,
  Package,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  RotateCcw,
  Save,
  ScanBarcode,
  Server,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  Store,
  Trash2,
  Unplug,
  Upload,
  UserCheck,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { PWAInstallButton } from '../hooks/usePWAInstall';
import { AppLanguage, KdsStation, TableItem } from '../types/pos';
import { useBarcodeScanner } from '../utils/barcodeScanner';
import { useBluetoothPrinter } from '../utils/bluetoothPrinter';
import {
  buildClientJoinLink,
  ClientServerMode,
  generatePairingAuthCode,
  isLikelyStaticCloudHost,
  testClientServerHealth,
} from '../utils/clientServerSync';
import {
  compressImageFile,
  formatCurrency,
  formatCustomOrderNumber,
  formatDateTime,
  setActiveCurrencyCode,
  WORLD_CURRENCIES,
} from '../utils/format';
import { GOOGLE_APPS_SCRIPT_TEMPLATE, testGASConnection } from '../utils/gasSync';
import { tr, WORLD_LANGUAGES } from '../utils/i18n';
import { getBusinessFeatures } from '../utils/businessMode';
import { buildCustomerDisplayUrl, getDisplayWsRoomCode } from '../utils/dualDisplay';
import {
  buildKdsUrl,
  DEFAULT_KDS_STATIONS,
  getKdsRoomCode,
  getKdsStations,
} from '../utils/kdsSync';
import { APP_VERSION } from '../utils/version';
import { triggerManualUpdateCheck } from '../utils/appUpdater';
import { PrinterSettingsPanel } from './PrinterSettingsPanel';
import { QRCodeSVG } from './QRCodeSVG';

type SettingsTab =
  | 'outlet'
  | 'operational'
  | 'tables'
  | 'printer'
  | 'scanner'
  | 'network'
  | 'dual_display'
  | 'kds'
  | 'integrations'
  | 'account';

export const SettingsView: React.FC = () => {
  const {
    state,
    currentUser,
    pendingSyncCount,
    updateSettings,
    changeUserPin,
    lockToProfileScreen,
    logoutAccount,
    upsertTable,
    deleteTable,
    addTableArea,
    deleteTableArea,
    upsertUser,
    setActiveNav,
    setRequestedBackOfficeTab,
    requestedSettingsTab,
    setRequestedSettingsTab,
    syncAllPendingToGAS,
    exportFullBackup,
    importFullBackup,
    resetDemoData,
    clientServerConfig,
    clientServerStatus,
    updateClientServerConfig,
    pushStateToServer,
    pullStateFromServer,
    firebaseUser,
    cloudSyncStatus,
    cloudSyncError,
    cloudLastSyncedAt,
    signInCloudGoogle,
    signOutCloudGoogle,
    syncNowToCloud,
    notify,
    triggerPrinterAlert,
  } = usePOS();
  const bt = useBluetoothPrinter();
  const sppScanner = useBarcodeScanner();
  const { isFnb, tablesEnabled, supportsPrinterAreas } = getBusinessFeatures(state.settings);

  const [activeTab, setActiveTab] = useState<SettingsTab>('outlet');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [pinOld, setPinOld] = useState('');
  const [pinNew, setPinNew] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [pinErr, setPinErr] = useState('');
  const [sppTestCode, setSppTestCode] = useState('');
  const [hidTestCode, setHidTestCode] = useState('');
  const [hidTestMsg, setHidTestMsg] = useState('');

  useEffect(() => {
    if (
      requestedSettingsTab &&
      [
        'outlet',
        'operational',
        'tables',
        'printer',
        'scanner',
        'network',
        'dual_display',
        'kds',
        'integrations',
        'account',
      ].includes(requestedSettingsTab)
    ) {
      if (requestedSettingsTab === 'tables' && !isFnb) {
        setActiveTab('outlet');
      } else {
        setActiveTab(requestedSettingsTab as SettingsTab);
      }
      setRequestedSettingsTab(null);
    }
  }, [requestedSettingsTab, setRequestedSettingsTab, isFnb]);

  useEffect(() => {
    if (!isFnb && activeTab === 'tables') {
      setActiveTab('outlet');
    }
  }, [isFnb, activeTab]);

  const [csForm, setCsForm] = useState({
    mode: clientServerConfig.mode as ClientServerMode,
    serverUrl: clientServerConfig.serverUrl,
    roomCode: clientServerConfig.roomCode,
    authCode: clientServerConfig.authCode || '1234',
    deviceName: clientServerConfig.deviceName,
  });
  useEffect(() => {
    setCsForm({
      mode: clientServerConfig.mode,
      serverUrl: clientServerConfig.serverUrl,
      roomCode: clientServerConfig.roomCode,
      authCode: clientServerConfig.authCode || '1234',
      deviceName: clientServerConfig.deviceName,
    });
  }, [clientServerConfig]);
  const [testingCs, setTestingCs] = useState(false);
  const [copiedJoinLink, setCopiedJoinLink] = useState(false);
  const [copiedDisplayLink, setCopiedDisplayLink] = useState(false);
  const [copiedKdsLink, setCopiedKdsLink] = useState(false);
  const [kdsQrStationId, setKdsQrStationId] = useState<string>('all');
  const [newKdsStationName, setNewKdsStationName] = useState('');

  const [form, setForm] = useState({
    outletName: state.settings.outletName,
    outletLogo: state.settings.outletLogo || '',
    outletAddress: state.settings.outletAddress,
    outletPhone: state.settings.outletPhone,
    receiptFooter: state.settings.receiptFooter,
    taxPercent: String(state.settings.taxPercent),
    servicePercent: String(state.settings.servicePercent),
    bankInfo: state.settings.bankInfo,
    googleReviewUrl: state.settings.googleReviewUrl || '',
    gasWebhookUrl: state.settings.gasWebhookUrl,
    authEmail: state.settings.authEmail,
    autoSync: state.settings.autoSync,
    language: (state.settings.language || 'id') as AppLanguage,
    currencyCode: state.settings.currencyCode || 'IDR',
    autoQueueNumber: Boolean(state.settings.autoQueueNumber),
    requireShiftBeforeOrder: Boolean(state.settings.requireShiftBeforeOrder),
    enableTables: state.settings.enableTables !== false,
    requireTableForDineIn: Boolean(state.settings.requireTableForDineIn),
    businessDayCutoffTime: state.settings.businessDayCutoffTime || '00:00',
    preventCloseShiftWithOpenOrders: Boolean(state.settings.preventCloseShiftWithOpenOrders),
    showDrawerCountOnCloseShift: state.settings.showDrawerCountOnCloseShift !== false,
    showLogoInApp: state.settings.showLogoInApp !== false,
    showLogoOnReceipt: state.settings.showLogoOnReceipt !== false,
    showCashierAndTimeOnReceipt: state.settings.showCashierAndTimeOnReceipt !== false,
    showGoogleReviewOnReceipt: state.settings.showGoogleReviewOnReceipt !== false,
    showQrisOnPayment: state.settings.showQrisOnPayment !== false,
    showQrisOnReceipt: state.settings.showQrisOnReceipt !== false,
    showStockInPOS: state.settings.showStockInPOS !== false,
    orderNumberPrefix: state.settings.orderNumberPrefix || 'EZ',
    orderNumberIncludeDate: state.settings.orderNumberIncludeDate !== false,
    orderNumberNext: String(state.settings.orderNumberNext || 1),
    dualDisplayEnabled: Boolean(state.settings.dualDisplayEnabled),
    dualDisplayTitle: state.settings.dualDisplayTitle || 'Selamat Datang!',
    dualDisplaySubtitle:
      state.settings.dualDisplaySubtitle ||
      'Silakan periksa kembali pesanan Anda di layar ini',
    dualDisplayPromoText: state.settings.dualDisplayPromoText || '',
    dualDisplayShowQris: state.settings.dualDisplayShowQris !== false,
    dualDisplayRoomCode: getDisplayWsRoomCode(state.settings.dualDisplayRoomCode),
    kdsEnabled: Boolean(state.settings.kdsEnabled),
    kdsRoomCode: getKdsRoomCode(state.settings.kdsRoomCode),
    kdsSoundEnabled: state.settings.kdsSoundEnabled !== false,
    kdsStations: getKdsStations(state.settings) as KdsStation[],
    posInitialView: (state.settings.posInitialView || 'products') as
      | 'products'
      | 'tables'
      | 'categories',
    enableTableTimer: Boolean(state.settings.enableTableTimer),
    requirePinOnAppClose: Boolean(state.settings.requirePinOnAppClose),
    autoLockIdleMinutes: Math.max(0, Number(state.settings.autoLockIdleMinutes || 0)),
  });
  const [customIdleInput, setCustomIdleInput] = useState<string>(() =>
    String(Math.max(0, Number(state.settings.autoLockIdleMinutes || 0)) || 60)
  );

  useEffect(() => {
    const idleMins = Math.max(0, Number(state.settings.autoLockIdleMinutes || 0));
    setForm((f) => ({
      ...f,
      outletLogo: state.settings.outletLogo || '',
      showLogoInApp: state.settings.showLogoInApp !== false,
      showLogoOnReceipt: state.settings.showLogoOnReceipt !== false,
      requirePinOnAppClose: Boolean(state.settings.requirePinOnAppClose),
      autoLockIdleMinutes: idleMins,
    }));
    if (idleMins > 0) {
      setCustomIdleInput(String(idleMins));
    }
  }, [
    state.settings.outletLogo,
    state.settings.showLogoInApp,
    state.settings.showLogoOnReceipt,
    state.settings.requirePinOnAppClose,
    state.settings.autoLockIdleMinutes,
  ]);

  // Table & Area Management local inputs
  const [newAreaName, setNewAreaName] = useState('');
  const [tableForm, setTableForm] = useState<{
    id?: string;
    name: string;
    area: string;
    capacity: string;
  }>({
    name: '',
    area: state.tableAreas[0] || 'Indoor',
    capacity: '4',
  });
  const [tableAreaFilter, setTableAreaFilter] = useState<string>('Semua');

  const [testingGas, setTestingGas] = useState(false);
  const [syncingGas, setSyncingGas] = useState(false);
  const [showScript, setShowScript] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const lang = state.settings.language;

  const selectedCurrencyObj =
    WORLD_CURRENCIES.find((c) => c.code === form.currencyCode) || WORLD_CURRENCIES[0];

  const handleOutletLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      notify('Pilih file gambar (PNG, JPG, WebP) untuk logo outlet.', 'error');
      return;
    }
    try {
      const dataUrl = await compressImageFile(file, 260, 0.88, true);
      setForm((f) => ({ ...f, outletLogo: dataUrl }));
      updateSettings({ outletLogo: dataUrl });
      notify('Logo cafe / outlet berhasil diunggah.', 'success');
    } catch {
      notify('Gagal memproses file logo.', 'error');
    }
  };

  const handleRemoveOutletLogo = () => {
    setForm((f) => ({ ...f, outletLogo: '' }));
    updateSettings({ outletLogo: '' });
    notify('Logo cafe / outlet dihapus.', 'info');
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setActiveCurrencyCode(form.currencyCode);
    updateSettings({
      outletName: form.outletName.trim() || 'EZ POS RESTO & CAFE',
      outletLogo: form.outletLogo,
      outletAddress: form.outletAddress.trim(),
      outletPhone: form.outletPhone.trim(),
      receiptFooter: form.receiptFooter.trim(),
      taxPercent: Math.max(0, Number(form.taxPercent) || 0),
      servicePercent: Math.max(0, Number(form.servicePercent) || 0),
      bankInfo: form.bankInfo.trim(),
      googleReviewUrl: form.googleReviewUrl.trim(),
      gasWebhookUrl: form.gasWebhookUrl.trim(),
      authEmail: form.authEmail.trim() || 'arie.lunapos@gmail.com',
      autoSync: form.autoSync,
      language: form.language,
      currencyCode: form.currencyCode,
      autoQueueNumber: form.autoQueueNumber,
      requireShiftBeforeOrder: form.requireShiftBeforeOrder,
      enableTables: form.enableTables,
      requireTableForDineIn: form.requireTableForDineIn,
      businessDayCutoffTime: form.businessDayCutoffTime || '00:00',
      preventCloseShiftWithOpenOrders: form.preventCloseShiftWithOpenOrders,
      showDrawerCountOnCloseShift: form.showDrawerCountOnCloseShift,
      showLogoInApp: form.showLogoInApp,
      showLogoOnReceipt: form.showLogoOnReceipt,
      showCashierAndTimeOnReceipt: form.showCashierAndTimeOnReceipt,
      showGoogleReviewOnReceipt: form.showGoogleReviewOnReceipt,
      showQrisOnPayment: form.showQrisOnPayment,
      showQrisOnReceipt: form.showQrisOnReceipt,
      showStockInPOS: form.showStockInPOS,
      orderNumberPrefix: form.orderNumberPrefix.trim().toUpperCase() || 'EZ',
      orderNumberIncludeDate: form.orderNumberIncludeDate,
      orderNumberNext: Math.max(1, Number(form.orderNumberNext) || 1),
      dualDisplayEnabled: form.dualDisplayEnabled,
      dualDisplayTitle: form.dualDisplayTitle.trim() || 'Selamat Datang!',
      dualDisplaySubtitle:
        form.dualDisplaySubtitle.trim() ||
        'Silakan periksa kembali pesanan Anda di layar ini',
      dualDisplayPromoText: form.dualDisplayPromoText.trim(),
      dualDisplayShowQris: form.dualDisplayShowQris,
      dualDisplayRoomCode: getDisplayWsRoomCode(form.dualDisplayRoomCode),
      kdsEnabled: form.kdsEnabled,
      kdsRoomCode: getKdsRoomCode(form.kdsRoomCode),
      kdsSoundEnabled: form.kdsSoundEnabled,
      kdsStations: form.kdsStations.length > 0 ? form.kdsStations : DEFAULT_KDS_STATIONS,
      posInitialView:
        form.posInitialView === 'tables' && (!isFnb || !form.enableTables)
          ? 'products'
          : form.posInitialView,
      enableTableTimer: Boolean(form.enableTableTimer),
      requirePinOnAppClose: Boolean(form.requirePinOnAppClose),
      autoLockIdleMinutes: Math.max(0, Number(form.autoLockIdleMinutes || 0)),
    });
  };

  const handleTestGAS = async () => {
    setTestingGas(true);
    updateSettings({ gasWebhookUrl: form.gasWebhookUrl.trim() });
    const res = await testGASConnection(form.gasWebhookUrl.trim());
    setTestingGas(false);
    notify(res.message, res.ok ? 'success' : 'error');
  };

  const handleSyncNow = async () => {
    setSyncingGas(true);
    updateSettings({
      gasWebhookUrl: form.gasWebhookUrl.trim(),
      authEmail: form.authEmail.trim() || 'arie.lunapos@gmail.com',
      autoSync: form.autoSync,
    });
    await syncAllPendingToGAS();
    setSyncingGas(false);
  };

  const handleCopyScript = async () => {
    try {
      await navigator.clipboard.writeText(GOOGLE_APPS_SCRIPT_TEMPLATE);
      setCopiedScript(true);
      notify('Kode Code.gs disalin ke clipboard.', 'success');
      setTimeout(() => setCopiedScript(false), 2500);
    } catch {
      notify('Gagal menyalin otomatis. Silakan blok & salin manual.', 'error');
    }
  };

  const handleDownloadBackup = () => {
    const json = exportFullBackup();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `EZ-POS-Backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify('Backup JSON berhasil diunduh.', 'success');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    importFullBackup(text);
    e.target.value = '';
  };

  const tabGroups: Array<{
    groupLabel: string;
    items: Array<{
      id: SettingsTab;
      label: string;
      subtitle: string;
      icon: React.ComponentType<{ className?: string }>;
    }>;
  }> = [
    {
      groupLabel: 'Operasional',
      items: [
        { id: 'outlet', label: 'Umum & Outlet', subtitle: 'Profil toko & pajak', icon: Store },
        {
          id: 'operational',
          label: 'Order, Shift & Struk',
          subtitle: 'Aturan transaksi & cetak',
          icon: SlidersHorizontal,
        },
        ...(isFnb
          ? [
              {
                id: 'tables' as SettingsTab,
                label: 'Meja & Area',
                subtitle: 'Denah & QR meja',
                icon: Armchair,
              },
            ]
          : []),
      ],
    },
    {
      groupLabel: 'Perangkat & Koneksi',
      items: [
        {
          id: 'printer',
          label: supportsPrinterAreas ? 'Printer & Tenant' : 'Printer Struk',
          subtitle: 'Thermal & pembagian area',
          icon: Printer,
        },
        {
          id: 'scanner',
          label: 'Scanner Barcode',
          subtitle: 'USB / Bluetooth scanner',
          icon: ScanBarcode,
        },
        {
          id: 'network',
          label: 'Client-Server',
          subtitle: 'Multi-perangkat real-time',
          icon: Network,
        },
        {
          id: 'dual_display',
          label: 'Dual Display',
          subtitle: 'Layar pelanggan',
          icon: Monitor,
        },
        {
          id: 'kds',
          label: 'Kitchen Display',
          subtitle: 'Layar & QR dapur',
          icon: ChefHat,
        },
      ],
    },
    {
      groupLabel: 'Data & Akun',
      items: [
        {
          id: 'integrations',
          label: 'Sheets & Backup',
          subtitle: 'Export, import & reset',
          icon: Database,
        },
        { id: 'account', label: 'Akun', subtitle: 'Profil & akses login', icon: UserCheck },
      ],
    },
  ];

  const handleToggleTablesEnabled = (enabled: boolean) => {
    setForm((f) => ({ ...f, enableTables: enabled }));
    updateSettings({ enableTables: enabled });
  };

  const handleToggleTableTimerEnabled = (enabled: boolean) => {
    setForm((f) => ({ ...f, enableTableTimer: enabled }));
    updateSettings({ enableTableTimer: enabled });
  };

  const handleSaveTableItem = () => {
    const saved = upsertTable({
      id: tableForm.id,
      name: tableForm.name,
      area: tableForm.area || state.tableAreas[0] || 'Indoor',
      capacity: Math.max(1, Number(tableForm.capacity) || 4),
    });
    if (saved) {
      setTableForm({
        id: undefined,
        name: '',
        area: saved.area,
        capacity: '4',
      });
    }
  };

  const handleEditTableItem = (tbl: TableItem) => {
    setTableForm({
      id: tbl.id,
      name: tbl.name,
      area: tbl.area,
      capacity: String(tbl.capacity),
    });
  };

  const handleAddArea = () => {
    if (addTableArea(newAreaName)) {
      setTableForm((f) => ({ ...f, area: newAreaName.trim() }));
      setNewAreaName('');
    }
  };

  return (
    <div className="flex-1 h-full overflow-y-auto pos-scroll bg-transparent p-4 sm:p-6">
      <form onSubmit={handleSave} className="max-w-7xl mx-auto space-y-5">
        {/* Clean Header Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-xl font-bold text-slate-900">{tr(lang, 'settings_title')}</h2>
              <span className="inline-flex items-center rounded-lg bg-white/85 border border-white/85 ring-1 ring-blue-200/45 px-2 py-0.5 text-[11px] font-bold text-slate-700 font-mono-num">
                Version {APP_VERSION}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Kelola profil outlet, bahasa &amp; mata uang, aturan order/shift, meja &amp; area, printer
              multi-perangkat, sinkronisasi Client-Server, serta integrasi data.
            </p>
          </div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <PWAInstallButton variant="light" />
            {activeTab !== 'printer' &&
              activeTab !== 'scanner' &&
              activeTab !== 'network' &&
              activeTab !== 'tables' &&
              activeTab !== 'account' && (
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-4 py-2.5 text-xs font-bold text-white min-h-[42px] shadow-xs"
              >
                <Save className="w-4 h-4" />
                <span>{tr(lang, 'save_settings')}</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile Category Selector & Bottom Sheet (< lg) */}
        {(() => {
          const allItems = tabGroups.flatMap((g) =>
            g.items.map((item) => ({ ...item, groupLabel: g.groupLabel }))
          );
          const currentItem = allItems.find((i) => i.id === activeTab) || allItems[0];
          const CurrentIcon = currentItem?.icon || Settings;
          return (
            <>
              <div className="lg:hidden space-y-2.5">
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(true)}
                  className="w-full flex items-center justify-between gap-3 rounded-2xl bg-white/95 border border-blue-200/70 ring-1 ring-blue-100 shadow-sm px-3.5 py-3 text-left active:scale-[0.99] transition"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#1d5bd6] to-[#1549b8] text-white flex items-center justify-center shrink-0 shadow-xs">
                      <CurrentIcon className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#1d5bd6]">
                        {currentItem?.groupLabel || 'Pengaturan'}
                      </p>
                      <p className="text-sm font-extrabold text-slate-900 truncate leading-tight">
                        {currentItem?.label}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate mt-0.5">
                        {currentItem?.subtitle}
                      </p>
                    </div>
                  </div>
                  <div className="inline-flex items-center gap-1 rounded-xl bg-blue-50 border border-blue-200/70 px-2.5 py-1.5 text-[11px] font-bold text-[#1d5bd6] shrink-0">
                    <span>Menu</span>
                    <ChevronDown className="w-3.5 h-3.5" />
                  </div>
                </button>

                {/* Quick horizontal chips for instant switching */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  {allItems.map((t) => {
                    const Icon = t.icon;
                    const active = activeTab === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setActiveTab(t.id)}
                        className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-3 py-2 text-xs font-bold border transition ${
                          active
                            ? 'bg-[#1d5bd6] text-white border-[#1d5bd6] shadow-xs'
                            : 'bg-white/90 text-slate-700 border-blue-200/60 hover:bg-blue-50'
                        }`}
                      >
                        <Icon className={`w-3.5 h-3.5 ${active ? 'text-white' : 'text-slate-400'}`} />
                        <span>{t.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {mobileMenuOpen && (
                <div
                  className="lg:hidden fixed inset-0 z-50 flex items-end bg-slate-950/45 backdrop-blur-[2px]"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  <div
                    className="w-full max-h-[82vh] bg-white rounded-t-3xl shadow-2xl flex flex-col overflow-hidden"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex justify-center pt-2.5 pb-1 shrink-0">
                      <span className="w-10 h-1 rounded-full bg-slate-300" />
                    </div>
                    <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between shrink-0">
                      <div>
                        <h3 className="text-base font-extrabold text-slate-900">
                          Menu Pengaturan POS
                        </h3>
                        <p className="text-[11px] text-slate-500">
                          Pilih bagian yang ingin diatur
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setMobileMenuOpen(false)}
                        aria-label="Tutup menu pengaturan"
                        className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="overflow-y-auto pos-scroll p-4 space-y-5 pb-8">
                      {tabGroups.map((group) => (
                        <div key={group.groupLabel} className="space-y-1.5">
                          <p className="px-2 text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                            {group.groupLabel}
                          </p>
                          <div className="space-y-1">
                            {group.items.map((t) => {
                              const Icon = t.icon;
                              const active = activeTab === t.id;
                              return (
                                <button
                                  key={t.id}
                                  type="button"
                                  onClick={() => {
                                    setActiveTab(t.id);
                                    setMobileMenuOpen(false);
                                  }}
                                  className={`w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-2xl border text-left transition ${
                                    active
                                      ? 'bg-blue-50/90 border-[#1d5bd6] ring-1 ring-[#1d5bd6]/20'
                                      : 'bg-white border-slate-100 hover:bg-slate-50'
                                  }`}
                                >
                                  <div className="flex items-center gap-3 min-w-0">
                                    <div
                                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                                        active
                                          ? 'bg-[#1d5bd6] text-white'
                                          : 'bg-slate-100 text-slate-500'
                                      }`}
                                    >
                                      <Icon className="w-5 h-5" />
                                    </div>
                                    <div className="min-w-0">
                                      <p
                                        className={`text-sm font-bold leading-tight truncate ${
                                          active ? 'text-[#1d5bd6]' : 'text-slate-900'
                                        }`}
                                      >
                                        {t.label}
                                      </p>
                                      <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                        {t.subtitle}
                                      </p>
                                    </div>
                                  </div>
                                  {active && (
                                    <div className="w-6 h-6 rounded-full bg-[#1d5bd6] text-white flex items-center justify-center shrink-0">
                                      <Check className="w-3.5 h-3.5" />
                                    </div>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </>
          );
        })()}

        {/* Main 2-Column Settings Body: Vertical Nav Sidebar + Right Content */}
        <div className="flex flex-col lg:flex-row gap-5 items-start">
          {/* Desktop Left Grouped Vertical Navigation */}
          <aside className="hidden lg:block w-64 shrink-0 sticky top-0">
            <nav
              aria-label="Menu Pengaturan"
              className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-3 space-y-4"
            >
              {tabGroups.map((group, groupIdx) => (
                <div
                  key={group.groupLabel}
                  className={groupIdx > 0 ? 'pt-3 border-t border-slate-100' : ''}
                >
                  <p className="px-3 mb-1.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                    {group.groupLabel}
                  </p>
                  <div className="space-y-1">
                    {group.items.map((t) => {
                      const Icon = t.icon;
                      const active = activeTab === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setActiveTab(t.id)}
                          className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-colors ${
                            active
                              ? 'bg-[#1d5bd6] text-white shadow-xs'
                              : 'text-slate-700 hover:bg-blue-50/80 hover:text-slate-900'
                          }`}
                        >
                          <Icon
                            className={`w-4 h-4 shrink-0 ${
                              active ? 'text-white' : 'text-slate-400'
                            }`}
                          />
                          <div className="min-w-0">
                            <p
                              className={`text-xs font-bold leading-tight truncate ${
                                active ? 'text-white' : 'text-slate-800'
                              }`}
                            >
                              {t.label}
                            </p>
                            <p
                              className={`text-[10px] leading-tight truncate mt-0.5 ${
                                active ? 'text-blue-100' : 'text-slate-400'
                              }`}
                            >
                              {t.subtitle}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </nav>
          </aside>

          {/* Right Active Setting Content Area */}
          <div className="flex-1 min-w-0 w-full">
        {/* TAB 1: UMUM & OUTLET */}
        {activeTab === 'outlet' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-7 bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
              <div className="flex items-center gap-2 border-b border-blue-200/50 pb-3">
                <Store className="w-5 h-5 text-[#1d5bd6]" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Profil Outlet &amp; Pajak</h3>
                  <p className="text-[11px] text-slate-500">
                    Informasi identitas toko yang tercetak pada header dan footer struk.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2 rounded-xl border border-blue-200/70 bg-blue-50/45 p-3.5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-16 h-16 rounded-xl bg-white border border-blue-200/80 flex items-center justify-center overflow-hidden p-1.5 shrink-0 shadow-2xs">
                        {form.outletLogo ? (
                          <img
                            src={form.outletLogo}
                            alt="Logo Outlet"
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <ImageIcon className="w-7 h-7 text-slate-300" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900">Logo Cafe / Outlet</p>
                        <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                          Tampil di header aplikasi, layar pelanggan, dan struk thermal/PDF. PNG
                          transparan didukung.
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 flex-wrap">
                      <input
                        ref={logoInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleOutletLogoUpload}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => logoInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-3 py-2 text-xs font-bold text-white min-h-[38px] shadow-2xs transition"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{form.outletLogo ? 'Ganti Logo' : 'Upload Logo'}</span>
                      </button>
                      {form.outletLogo && (
                        <button
                          type="button"
                          onClick={handleRemoveOutletLogo}
                          className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-white hover:bg-red-50 px-3 py-2 text-xs font-semibold text-red-600 min-h-[38px] transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Hapus</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-blue-200/50">
                    <label className="flex items-center justify-between gap-2.5 rounded-lg bg-white/85 border border-blue-200/55 px-3 py-2 cursor-pointer text-xs">
                      <span className="font-semibold text-slate-800">
                        Tampilkan logo cafe di aplikasi
                      </span>
                      <input
                        type="checkbox"
                        checked={Boolean(form.showLogoInApp)}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setForm((f) => ({ ...f, showLogoInApp: checked }));
                          updateSettings({ showLogoInApp: checked });
                        }}
                        className="w-4 h-4 accent-[#1d5bd6] shrink-0"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2.5 rounded-lg bg-white/85 border border-blue-200/55 px-3 py-2 cursor-pointer text-xs">
                      <span className="font-semibold text-slate-800">
                        Tampilkan logo cafe di struk &amp; PDF
                      </span>
                      <input
                        type="checkbox"
                        checked={Boolean(form.showLogoOnReceipt)}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setForm((f) => ({ ...f, showLogoOnReceipt: checked }));
                          updateSettings({ showLogoOnReceipt: checked });
                        }}
                        className="w-4 h-4 accent-[#1d5bd6] shrink-0"
                      />
                    </label>
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Nama Outlet
                  </label>
                  <input
                    type="text"
                    value={form.outletName}
                    onChange={(e) => setForm((f) => ({ ...f, outletName: e.target.value }))}
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3.5 py-2.5 text-sm focus:border-[#1d5bd6] focus:outline-none min-h-[44px]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Alamat Outlet
                  </label>
                  <input
                    type="text"
                    value={form.outletAddress}
                    onChange={(e) => setForm((f) => ({ ...f, outletAddress: e.target.value }))}
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3.5 py-2.5 text-sm focus:border-[#1d5bd6] focus:outline-none min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    No. Telepon / WA
                  </label>
                  <input
                    type="text"
                    value={form.outletPhone}
                    onChange={(e) => setForm((f) => ({ ...f, outletPhone: e.target.value }))}
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3.5 py-2.5 text-sm font-mono-num focus:border-[#1d5bd6] focus:outline-none min-h-[44px]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Pajak / PB1 (%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      step="0.5"
                      value={form.taxPercent}
                      onChange={(e) => setForm((f) => ({ ...f, taxPercent: e.target.value }))}
                      className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2.5 text-sm font-mono-num focus:border-[#1d5bd6] focus:outline-none min-h-[44px]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Service (%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      step="0.5"
                      value={form.servicePercent}
                      onChange={(e) => setForm((f) => ({ ...f, servicePercent: e.target.value }))}
                      className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2.5 text-sm font-mono-num focus:border-[#1d5bd6] focus:outline-none min-h-[44px]"
                    />
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Info Rekening Transfer Bank
                  </label>
                  <input
                    type="text"
                    value={form.bankInfo}
                    onChange={(e) => setForm((f) => ({ ...f, bankInfo: e.target.value }))}
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3.5 py-2.5 text-sm focus:border-[#1d5bd6] focus:outline-none min-h-[44px]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Catatan Kaki Struk
                  </label>
                  <input
                    type="text"
                    value={form.receiptFooter}
                    onChange={(e) => setForm((f) => ({ ...f, receiptFooter: e.target.value }))}
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3.5 py-2.5 text-sm focus:border-[#1d5bd6] focus:outline-none min-h-[44px]"
                  />
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
              <div className="flex items-center gap-2 border-b border-blue-200/50 pb-3">
                <Globe className="w-5 h-5 text-[#1d5bd6]" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {tr(lang, 'language_currency_title')}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Sesuaikan bahasa antarmuka kasir dan format mata uang global.
                  </p>
                </div>
              </div>

              <div className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {tr(lang, 'language_label')}
                  </label>
                  <select
                    value={form.language}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, language: e.target.value as AppLanguage }))
                    }
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2.5 text-sm min-h-[44px]"
                  >
                    {WORLD_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.flag} {l.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {tr(lang, 'currency_label')}
                  </label>
                  <select
                    value={form.currencyCode}
                    onChange={(e) => setForm((f) => ({ ...f, currencyCode: e.target.value }))}
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2.5 text-sm min-h-[44px]"
                  >
                    {WORLD_CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} — {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="rounded-xl bg-white/80 border border-white/85 ring-1 ring-blue-200/40 px-3.5 py-3 flex items-center justify-between text-xs">
                  <span className="text-slate-600 font-medium">Preview Format Harga:</span>
                  <span className="font-mono-num font-extrabold text-[#1d5bd6] text-sm">
                    {formatCurrency(25000, selectedCurrencyObj)}
                  </span>
                </div>
              </div>

              <button
                type="submit"
                className="w-full rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] py-3 text-xs font-bold text-white inline-flex items-center justify-center gap-2 min-h-[44px]"
              >
                <Save className="w-4 h-4" />
                <span>{tr(lang, 'save_settings')}</span>
              </button>
            </div>
          </div>
        )}

        {/* TAB 2: ORDER, SHIFT & STRUK */}
        {activeTab === 'operational' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-6 bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-3.5">
              <div className="flex items-center gap-2 border-b border-blue-200/50 pb-3">
                <SlidersHorizontal className="w-5 h-5 text-[#1d5bd6]" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Operasional Orderan &amp; Shift Kasir
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Aturan alur kasir saat membuka shift, menerima order, dan menutup kasir.
                  </p>
                </div>
              </div>

              <div className="space-y-2.5 text-xs">
                {(
                  [
                    [
                      'autoQueueNumber',
                      'Gunakan nomor antrian otomatis',
                      'Nomor urut antrian harian (#1, #2, ...) pada setiap order & struk',
                    ],
                    [
                      'requireShiftBeforeOrder',
                      'Wajib mulai shift sebelum membuat orderan',
                      'Kasir harus membuka shift terlebih dahulu sebelum input pesanan',
                    ],
                    ...(isFnb
                      ? ([
                          [
                            'enableTables',
                            'Tampilkan fitur & menu Meja di POS',
                            'Nonaktifkan jika F&B tidak menggunakan meja (take-away/booth)',
                          ],
                          [
                            'requireTableForDineIn',
                            'Wajib pilih meja untuk pesanan Dine In',
                            'Pesanan Dine In tidak bisa disimpan/dibayar sebelum memilih meja (berlaku jika fitur meja aktif)',
                          ],
                          ...(form.enableTables
                            ? ([
                                [
                                  'enableTableTimer',
                                  'Aktifkan Timer Meja & Tambah Waktu',
                                  'Cocok untuk Billiard, Karaoke, Olahraga/Lapangan & VIP Room — menampilkan hitung mundur, alarm waktu habis, dan tombol tambah timer di menu Meja',
                                ],
                              ] as const)
                            : []),
                        ] as const)
                      : []),
                    [
                      'preventCloseShiftWithOpenOrders',
                      'Tutup shift tanpa order aktif',
                      'Shift tidak bisa ditutup selama masih ada pesanan open/belum bayar',
                    ],
                    [
                      'showDrawerCountOnCloseShift',
                      'Tampilkan input hitung uang laci saat akhiri shift',
                      'Munculkan kolom jumlah uang fisik laci & selisih saat tutup shift',
                    ],
                    [
                      'showStockInPOS',
                      'Tampilkan stok produk di menu POS',
                      'Tampilkan sisa stok di kartu menu POS (produk yang memakai Bundle / Resep otomatis tanpa stok di POS, stok tetap ada di Back Office)',
                    ],
                  ] as const
                ).map(([key, title, desc]) => (
                  <label
                    key={key}
                    className="flex items-center justify-between gap-3 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 px-3.5 py-3 cursor-pointer hover:bg-white/55"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900">{title}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">{desc}</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={Boolean(form[key])}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setForm((f) => ({ ...f, [key]: checked }));
                        if (key === 'enableTableTimer') {
                          updateSettings({ enableTableTimer: checked });
                        }
                      }}
                      className="w-4 h-4 accent-[#1d5bd6] shrink-0"
                    />
                  </label>
                ))}

                <div className="rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 px-3.5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900">Jam Tutup Buku Harian (Cutoff)</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Jam batas pergantian hari laporan POS (misal 05:00 untuk toko buka lewat tengah malam / 24 jam)
                    </p>
                  </div>
                  <input
                    type="time"
                    value={form.businessDayCutoffTime}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, businessDayCutoffTime: e.target.value }))
                    }
                    className="rounded-lg border border-blue-200/75 bg-white/75 focus:bg-white px-2.5 py-1.5 text-xs font-mono-num shrink-0 min-h-[38px]"
                  />
                </div>

                {/* Tampilan Awal POS Saat Mulai Order */}
                <div className="rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/90 p-3.5 space-y-2.5">
                  <div>
                    <p className="font-bold text-slate-900">
                      Tampilan Awal POS (Saat Mulai Order)
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Pilih layar pertama yang muncul saat kasir membuka POS atau memulai transaksi
                      baru.
                    </p>
                  </div>
                  <div
                    className={`grid gap-2 ${
                      isFnb && form.enableTables ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2'
                    }`}
                  >
                    {(
                      [
                        {
                          id: 'products' as const,
                          label: 'Tampilan Produk',
                          desc: 'Langsung daftar menu',
                          icon: Package,
                        },
                        ...(isFnb && form.enableTables
                          ? [
                              {
                                id: 'tables' as const,
                                label: 'Tampilan Meja',
                                desc: 'Pilih meja dahulu',
                                icon: Armchair,
                              },
                            ]
                          : []),
                        {
                          id: 'categories' as const,
                          label: 'Tampilan Kategori',
                          desc: 'Pilih kategori dahulu',
                          icon: LayoutGrid,
                        },
                      ] as const
                    ).map((opt) => {
                      const Icon = opt.icon;
                      const active =
                        (form.posInitialView === 'tables' && (!isFnb || !form.enableTables)
                          ? 'products'
                          : form.posInitialView) === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setForm((f) => ({ ...f, posInitialView: opt.id }));
                            updateSettings({ posInitialView: opt.id });
                          }}
                          className={`rounded-xl border p-3 text-left transition flex flex-col gap-1.5 ${
                            active
                              ? 'border-[#1d5bd6] bg-blue-50/80 ring-1 ring-[#1d5bd6]/30'
                              : 'border-white/85 ring-1 ring-blue-200/40 bg-white/70 hover:border-blue-200/75'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <Icon
                              className={`w-4 h-4 shrink-0 ${
                                active ? 'text-[#1d5bd6]' : 'text-slate-500'
                              }`}
                            />
                            {active && (
                              <span className="w-2 h-2 rounded-full bg-[#1d5bd6] shrink-0" />
                            )}
                          </div>
                          <div>
                            <p
                              className={`text-xs font-bold leading-tight ${
                                active ? 'text-[#1d5bd6]' : 'text-slate-900'
                              }`}
                            >
                              {opt.label}
                            </p>
                            <p className="text-[10px] text-slate-500 mt-0.5">{opt.desc}</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6 space-y-5">
              {/* Struk & QR Google Review Card */}
              <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-3.5">
                <div className="flex items-center gap-2 border-b border-blue-200/50 pb-3">
                  <QrCode className="w-5 h-5 text-[#1d5bd6]" />
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Konten Struk &amp; QR Google Review
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Atur info kasir, jam transaksi, dan barcode QR ulasan Google di struk.
                    </p>
                  </div>
                </div>

                <label className="flex items-center justify-between gap-3 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 px-3.5 py-3 cursor-pointer hover:bg-white/55 text-xs">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900">
                      Tampilkan logo cafe / outlet di struk
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Cetak logo cafe yang sudah diunggah pada bagian atas struk thermal &amp; PDF
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(form.showLogoOnReceipt)}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setForm((f) => ({ ...f, showLogoOnReceipt: checked }));
                      updateSettings({ showLogoOnReceipt: checked });
                    }}
                    className="w-4 h-4 accent-[#1d5bd6] shrink-0"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 px-3.5 py-3 cursor-pointer hover:bg-white/55 text-xs">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900">
                      Tampilkan nama kasir dan waktu di struk
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Cetak info nama kasir &amp; jam transaksi pada struk thermal maupun PDF
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(form.showCashierAndTimeOnReceipt)}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, showCashierAndTimeOnReceipt: e.target.checked }))
                    }
                    className="w-4 h-4 accent-[#1d5bd6] shrink-0"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 px-3.5 py-3 cursor-pointer hover:bg-white/55 text-xs">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900">
                      Tampilkan QRIS di layar pembayaran
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Tampilkan barcode QRIS pada modal bayar saat kasir memilih metode QRIS
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(form.showQrisOnPayment)}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, showQrisOnPayment: e.target.checked }))
                    }
                    className="w-4 h-4 accent-[#1d5bd6] shrink-0"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 px-3.5 py-3 cursor-pointer hover:bg-white/55 text-xs">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900">
                      Tampilkan / cetak QRIS di struk
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Cetak gambar/barcode QRIS di bagian atas struk thermal &amp; PDF
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(form.showQrisOnReceipt)}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, showQrisOnReceipt: e.target.checked }))
                    }
                    className="w-4 h-4 accent-[#1d5bd6] shrink-0"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 px-3.5 py-3 cursor-pointer hover:bg-white/55 text-xs">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 inline-flex items-center gap-1.5">
                      <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-400" />
                      <span>Tampilkan QR Google Review di struk</span>
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Cetak QR Code link ulasan Google Maps pelanggan di bagian bawah struk
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(form.showGoogleReviewOnReceipt)}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, showGoogleReviewOnReceipt: e.target.checked }))
                    }
                    className="w-4 h-4 accent-[#1d5bd6] shrink-0"
                  />
                </label>

                <div className="rounded-xl bg-white/90 border border-white/85 ring-1 ring-blue-200/40 p-3.5 space-y-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Link Google Review (Google Maps)
                    </label>
                    <input
                      type="url"
                      value={form.googleReviewUrl}
                      onChange={(e) => setForm((f) => ({ ...f, googleReviewUrl: e.target.value }))}
                      placeholder="https://g.page/r/..."
                      className="w-full rounded-lg border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-xs min-h-[40px]"
                    />
                  </div>
                  {form.showGoogleReviewOnReceipt && form.googleReviewUrl.trim() && (
                    <div className="flex items-center gap-3 pt-1">
                      <div className="bg-white p-1.5 rounded-lg border border-slate-200 shrink-0">
                        <QRCodeSVG value={form.googleReviewUrl.trim()} size={64} />
                      </div>
                      <div className="min-w-0 text-[11px]">
                        <p className="font-bold text-slate-800">QR Google Review Aktif</p>
                        <p className="text-slate-500 truncate">{form.googleReviewUrl.trim()}</p>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Custom Nomor Order Card */}
              <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Custom Nomor Order</h3>
                    <p className="text-[11px] text-slate-500">
                      Format penomoran struk &amp; nota pesanan otomatis.
                    </p>
                  </div>
                  <span className="text-[11px] font-mono-num font-bold text-[#1d5bd6] bg-blue-50 border border-blue-200 rounded-lg px-2.5 py-1">
                    {formatCustomOrderNumber({
                      prefix: form.orderNumberPrefix,
                      includeDate: form.orderNumberIncludeDate,
                      seqNumber: Number(form.orderNumberNext) || 1,
                    })}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Prefix Order
                    </label>
                    <input
                      type="text"
                      maxLength={10}
                      value={form.orderNumberPrefix}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          orderNumberPrefix: e.target.value.toUpperCase(),
                        }))
                      }
                      placeholder="EZ"
                      className="w-full rounded-lg border border-blue-200/75 bg-white/75 focus:bg-white px-2.5 py-1.5 text-xs font-mono-num font-bold min-h-[38px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      No. Urut Berikutnya
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={form.orderNumberNext}
                      onChange={(e) => setForm((f) => ({ ...f, orderNumberNext: e.target.value }))}
                      className="w-full rounded-lg border border-blue-200/75 bg-white/75 focus:bg-white px-2.5 py-1.5 text-xs font-mono-num min-h-[38px]"
                    />
                  </div>
                  <label className="col-span-2 sm:col-span-1 flex items-center gap-2 rounded-lg border border-white/85 ring-1 ring-blue-200/40 bg-white/90 px-2.5 py-1.5 cursor-pointer min-h-[38px]">
                    <input
                      type="checkbox"
                      checked={form.orderNumberIncludeDate}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, orderNumberIncludeDate: e.target.checked }))
                      }
                      className="w-4 h-4 accent-[#1d5bd6]"
                    />
                    <span className="text-[11px] font-semibold text-slate-700">Pakai Tanggal</span>
                  </label>
                </div>

                <button
                  type="submit"
                  className="w-full rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] py-2.5 text-xs font-bold text-white inline-flex items-center justify-center gap-2 min-h-[42px]"
                >
                  <Save className="w-4 h-4" />
                  <span>{tr(lang, 'save_settings')}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB: MEJA & AREA */}
        {isFnb && activeTab === 'tables' && (
          <div className="space-y-5">
            {/* Visibility Toggle Banner (Resto vs Take-away) */}
            <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    tablesEnabled
                      ? 'bg-blue-50 text-[#1d5bd6]'
                      : 'bg-white/80 text-slate-500'
                  }`}
                >
                  <Armchair className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Tampilkan Fitur Meja di Aplikasi POS
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 max-w-2xl">
                    Aktifkan untuk restoran, kafe, atau tempat makan. Jika gerai F&amp;B Anda
                    berupa booth/take-away tanpa meja, nonaktifkan opsi ini agar menu Meja
                    disembunyikan.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0 self-start sm:self-center">
                <span
                  className={`text-xs font-bold px-2.5 py-1 rounded-lg ${
                    tablesEnabled
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-white/90 text-slate-600'
                  }`}
                >
                  {tablesEnabled ? 'Meja Aktif' : 'Meja Disembunyikan'}
                </span>
                <button
                  type="button"
                  onClick={() => handleToggleTablesEnabled(!tablesEnabled)}
                  className={`rounded-xl px-4 py-2 text-xs font-bold transition min-h-[40px] ${
                    tablesEnabled
                      ? 'bg-slate-900 hover:bg-slate-800 text-white'
                      : 'bg-[#1d5bd6] hover:bg-[#1749b0] text-white'
                  }`}
                >
                  {tablesEnabled ? 'Nonaktifkan Menu Meja' : 'Aktifkan Menu Meja'}
                </button>
              </div>
            </div>

            {/* Table Timer Toggle Banner (Billiard, Karaoke, Olahraga) */}
            {tablesEnabled && (
              <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      form.enableTableTimer
                        ? 'bg-blue-50 text-[#1d5bd6]'
                        : 'bg-white/90 text-slate-500'
                    }`}
                  >
                    <Clock className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Timer Meja &amp; Tambah Waktu (Billiard / Karaoke / Olahraga)
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5 max-w-2xl">
                      Aktifkan fitur timer hitung mundur / open time per meja lengkap dengan tombol
                      <strong> + Tambah Timer</strong> serta opsi hitung tarif per jam langsung ke
                      bill.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0 self-start sm:self-center">
                  <span
                    className={`text-xs font-bold px-2.5 py-1 rounded-lg ${
                      form.enableTableTimer
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-white/90 text-slate-600'
                    }`}
                  >
                    {form.enableTableTimer ? 'Timer Aktif' : 'Timer Nonaktif'}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleToggleTableTimerEnabled(!form.enableTableTimer)}
                    className={`rounded-xl px-4 py-2 text-xs font-bold transition min-h-[40px] ${
                      form.enableTableTimer
                        ? 'bg-slate-900 hover:bg-slate-800 text-white'
                        : 'bg-[#1d5bd6] hover:bg-[#1749b0] text-white'
                    }`}
                  >
                    {form.enableTableTimer ? 'Nonaktifkan Timer' : 'Aktifkan Timer Meja'}
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left: Area Meja Management */}
              <div className="lg:col-span-5 bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Area Meja</h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Tambahkan area ruangan baru (misal: Lantai 2, Rooftop, Teras, Ruang AC).
                  </p>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newAreaName}
                    onChange={(e) => setNewAreaName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddArea();
                      }
                    }}
                    placeholder="Nama area baru (misal: Lantai 2)"
                    className="flex-1 rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-xs min-h-[40px] focus:border-[#1d5bd6] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddArea}
                    className="inline-flex items-center gap-1 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-3.5 py-2 text-xs font-bold min-h-[40px] shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Tambah</span>
                  </button>
                </div>

                <div className="divide-y divide-blue-100/70 border border-white/85 ring-1 ring-blue-200/40 bg-white/55 rounded-xl overflow-hidden">
                  {state.tableAreas.map((areaName) => {
                    const count = state.tables.filter((t) => t.area === areaName).length;
                    return (
                      <div
                        key={areaName}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-2 bg-white/70 hover:bg-white/75"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 truncate">{areaName}</p>
                          <p className="text-[11px] text-slate-500 font-mono-num">
                            {count} meja terdaftar
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => deleteTableArea(areaName)}
                          className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 shrink-0"
                          title="Hapus Area"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Right: Table CRUD */}
              <div className="lg:col-span-7 bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      {tableForm.id ? 'Ubah Data Meja' : 'Tambah & Kelola Meja'}
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Tambah meja baru, pilih areanya, serta atur jumlah kursi per meja.
                    </p>
                  </div>
                  <span className="text-xs font-mono-num font-bold text-[#1d5bd6] bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-lg self-start">
                    Total {state.tables.length} meja
                  </span>
                </div>

                {/* Add / Edit Table Inline Form */}
                <div className="rounded-xl bg-white/90 border border-white/85 ring-1 ring-blue-200/40 p-3.5 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <div className="sm:col-span-5">
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Nama / Nomor Meja
                      </label>
                      <input
                        type="text"
                        value={tableForm.name}
                        onChange={(e) => setTableForm((f) => ({ ...f, name: e.target.value }))}
                        placeholder="Contoh: Meja 13 / Sofa VIP 3"
                        className="w-full rounded-lg border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-xs min-h-[38px]"
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Area Meja
                      </label>
                      <select
                        value={tableForm.area}
                        onChange={(e) => setTableForm((f) => ({ ...f, area: e.target.value }))}
                        className="w-full rounded-lg border border-blue-200/75 bg-white/75 focus:bg-white px-2.5 py-2 text-xs min-h-[38px]"
                      >
                        {state.tableAreas.map((a) => (
                          <option key={a} value={a}>
                            {a}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Kapasitas (Kursi)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={40}
                        value={tableForm.capacity}
                        onChange={(e) => setTableForm((f) => ({ ...f, capacity: e.target.value }))}
                        className="w-full rounded-lg border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-xs font-mono-num min-h-[38px]"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    {tableForm.id && (
                      <button
                        type="button"
                        onClick={() =>
                          setTableForm({
                            id: undefined,
                            name: '',
                            area: state.tableAreas[0] || 'Indoor',
                            capacity: '4',
                          })
                        }
                        className="rounded-lg border border-blue-200/75 bg-white/75 focus:bg-white hover:bg-white/70 px-3 py-1.5 text-xs font-semibold text-slate-700"
                      >
                        Batal Ubah
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleSaveTableItem}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-4 py-2 text-xs font-bold min-h-[36px]"
                    >
                      {tableForm.id ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                      <span>{tableForm.id ? 'Simpan Perubahan Meja' : 'Tambah Meja'}</span>
                    </button>
                  </div>
                </div>

                {/* Area Filter Pills */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {['Semua', ...state.tableAreas].map((a) => (
                    <button
                      key={a}
                      type="button"
                      onClick={() => setTableAreaFilter(a)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                        tableAreaFilter === a
                          ? 'bg-blue-50 text-[#1d5bd6] border-[#1d5bd6]'
                          : 'bg-white/90 text-slate-600 border-blue-200/65 hover:border-blue-200/75'
                      }`}
                    >
                      {a}
                    </button>
                  ))}
                </div>

                {/* Tables Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[380px] overflow-y-auto pos-scroll pr-1">
                  {state.tables
                    .filter((t) => tableAreaFilter === 'Semua' || t.area === tableAreaFilter)
                    .map((tbl) => {
                      const isOccupied = tbl.status !== 'available';
                      return (
                        <div
                          key={tbl.id}
                          className={`rounded-xl border p-3 flex items-center justify-between gap-2 ${
                            tableForm.id === tbl.id
                              ? 'border-[#1d5bd6] bg-blue-50/40'
                              : isOccupied
                              ? 'border-rose-200 bg-rose-50/40'
                              : 'border-white/85 ring-1 ring-blue-200/40 bg-white/70'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <p className="text-xs font-extrabold text-slate-900 truncate">
                                {tbl.name}
                              </p>
                              <span
                                className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                  isOccupied
                                    ? 'bg-rose-100 text-rose-700'
                                    : 'bg-emerald-50 text-emerald-700'
                                }`}
                              >
                                {isOccupied ? 'Terisi' : 'Kosong'}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1">
                              <span>{tbl.area}</span>
                              <span>·</span>
                              <Users className="w-3 h-3" />
                              <span>{tbl.capacity} kursi</span>
                            </p>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleEditTableItem(tbl)}
                              className="p-1.5 rounded-lg border border-white/85 ring-1 ring-blue-200/40 bg-white/55 text-slate-600 hover:border-[#1d5bd6] hover:text-[#1d5bd6]"
                              title="Ubah Meja"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteTable(tbl.id)}
                              className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50"
                              title="Hapus Meja"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: PRINTER (SIMPLIFIED LIST + MODAL) */}
        {activeTab === 'printer' && <PrinterSettingsPanel />}

        {/* TAB: SCANNER BARCODE (SPP & HID & KAMERA) */}
        {activeTab === 'scanner' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left: Scanner SPP (Bluetooth SPP / USB Serial) */}
            <div className="lg:col-span-6 bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
              <div className="flex items-start justify-between gap-3 border-b border-blue-200/50 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                    <Bluetooth className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Scanner SPP (Bluetooth Serial / USB COM)
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Saat terhubung via mode SPP, hasil scan barcode <strong>langsung masuk ke
                      pesanan</strong> otomatis tanpa perlu klik kolom pencarian.
                    </p>
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold shrink-0 ${
                    sppScanner.connected
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-white/90 text-slate-600'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      sppScanner.connected ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                    }`}
                  />
                  {sppScanner.connected ? 'Terhubung' : 'Belum Terhubung'}
                </span>
              </div>

              {!sppScanner.supported && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                  Browser perangkat ini belum mendukung Web Serial API untuk koneksi port SPP.
                  Gunakan Chrome / Edge Desktop, atau pakai mode <strong>Scanner HID</strong> /{' '}
                  <strong>Kamera Scan Barcode</strong> di layar POS.
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Baud Rate SPP
                  </label>
                  <select
                    value={state.settings.scannerSppBaudRate || 9600}
                    onChange={(e) =>
                      updateSettings({ scannerSppBaudRate: Number(e.target.value) || 9600 })
                    }
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-xs font-semibold min-h-[42px]"
                  >
                    {[9600, 19200, 38400, 57600, 115200].map((rate) => (
                      <option key={rate} value={rate}>
                        {rate} bps {rate === 9600 ? '(Default)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Port Aktif
                  </label>
                  <div className="rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/90 px-3 py-2.5 text-xs font-mono-num text-slate-700 min-h-[42px] truncate">
                    {sppScanner.connected
                      ? sppScanner.portLabel || 'Serial Port SPP'
                      : 'Tidak ada port aktif'}
                  </div>
                </div>
              </div>

              {sppScanner.error && (
                <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                  {sppScanner.error}
                </p>
              )}

              <div className="flex flex-wrap gap-2">
                {sppScanner.connected ? (
                  <button
                    type="button"
                    onClick={() => void sppScanner.disconnect()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 px-4 py-2.5 text-xs font-bold min-h-[42px]"
                  >
                    <Unplug className="w-4 h-4" />
                    <span>Putuskan Scanner SPP</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={sppScanner.connecting}
                    onClick={async () => {
                      const res = await sppScanner.connect(
                        state.settings.scannerSppBaudRate || 9600
                      );
                      notify(res.message, res.ok ? 'success' : 'error');
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 text-xs font-bold min-h-[42px] disabled:opacity-60"
                  >
                    {sppScanner.connecting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <ScanBarcode className="w-4 h-4" />
                    )}
                    <span>
                      {sppScanner.connecting ? 'Menghubungkan...' : 'Hubungkan Scanner SPP'}
                    </span>
                  </button>
                )}
              </div>

              {/* Simulasi / Tes SPP */}
              <div className="rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/90 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-700">
                    Tes Scan SPP (Langsung Masuk Pesanan)
                  </span>
                  {sppScanner.lastScannedCode && sppScanner.lastScanSource === 'spp' && (
                    <span className="text-[11px] font-mono-num text-emerald-700 font-bold">
                      Terakhir: {sppScanner.lastScannedCode}
                    </span>
                  )}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={sppTestCode}
                    onChange={(e) => setSppTestCode(e.target.value)}
                    placeholder="Masukkan kode SKU produk untuk simulasi scan SPP..."
                    className="flex-1 min-w-0 rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-xs font-mono-num"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!sppTestCode.trim()) {
                        notify('Ketik kode SKU produk terlebih dahulu.', 'error');
                        return;
                      }
                      sppScanner.testSppScan(sppTestCode.trim());
                      setSppTestCode('');
                    }}
                    className="rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-3.5 py-2 text-xs font-bold shrink-0"
                  >
                    Tes Kirim
                  </button>
                </div>
              </div>
            </div>

            {/* Right: Scanner HID (Keyboard Mode) & Kamera Barcode */}
            <div className="lg:col-span-6 space-y-5">
              <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
                <div className="flex items-start justify-between gap-3 border-b border-blue-200/50 pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#1d5bd6] flex items-center justify-center shrink-0">
                      <ScanBarcode className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        Scanner HID (USB / Bluetooth Keyboard Mode)
                      </h3>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Untuk scanner mode HID, klik kolom <strong>Pencarian Menu</strong> di layar
                        POS lalu scan barcode (diikuti tombol Enter otomatis dari scanner).
                      </p>
                    </div>
                  </div>
                </div>

                <label className="flex items-center justify-between gap-3 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 p-3.5 cursor-pointer">
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      Aktifkan Scanner HID di Pencarian POS
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Otomatis tambahkan item saat kode SKU di-scan &amp; tekan Enter di kolom
                      pencarian sesuai kategori yang sedang dibuka.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={state.settings.scannerHidEnabled !== false}
                    onChange={(e) => updateSettings({ scannerHidEnabled: e.target.checked })}
                    className="w-4 h-4 accent-[#1d5bd6] shrink-0"
                  />
                </label>

                <div className="rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/90 p-3.5 space-y-2">
                  <label className="block text-xs font-bold text-slate-700">
                    Tes Scanner HID (Klik di kotak ini lalu scan barcode)
                  </label>
                  <input
                    type="text"
                    value={hidTestCode}
                    onChange={(e) => {
                      setHidTestCode(e.target.value);
                      setHidTestMsg('');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const q = hidTestCode.trim();
                        if (!q) return;
                        const matched = state.products.find(
                          (p) => p.sku.trim().toLowerCase() === q.toLowerCase()
                        );
                        setHidTestMsg(
                          matched
                            ? `Terbaca "${q}" -> Cocok produk: ${matched.name} (${matched.category})`
                            : `Terbaca "${q}" -> Belum ada produk dengan SKU ini`
                        );
                        setHidTestCode('');
                      }
                    }}
                    placeholder="Klik di sini, lalu tembak barcode dengan scanner HID..."
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-xs font-mono-num focus:border-[#1d5bd6] focus:outline-none"
                  />
                  {hidTestMsg && (
                    <p className="text-[11px] font-semibold text-[#1d5bd6]">{hidTestMsg}</p>
                  )}
                </div>
              </div>

              <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-2.5">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
                    <Camera className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">
                      Kamera Scan Barcode Produk
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      Tersedia langsung tombol <strong>Kamera</strong> di sebelah kolom pencarian POS.
                      Mendukung EAN-13, EAN-8, UPC, Code-128, Code-39, ITF, dan QR Code.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'account' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-6 bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
              <div className="flex items-center gap-3 border-b border-blue-200/50 pb-3">
                <div className="w-11 h-11 rounded-full bg-[#1d5bd6] text-white font-extrabold text-sm flex items-center justify-center shrink-0 overflow-hidden border border-white/85 ring-1 ring-blue-200/40 bg-white/55">
                  {currentUser?.photoUrl ? (
                    <img
                      src={currentUser.photoUrl}
                      alt={currentUser.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    (currentUser?.name || 'EZ')
                      .split(' ')
                      .map((w) => w[0])
                      .slice(0, 2)
                      .join('')
                      .toUpperCase()
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-slate-900 truncate">
                    {currentUser?.name || 'Pengguna POS'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {currentUser?.role === 'owner'
                      ? 'Owner / Admin'
                      : currentUser?.role === 'absensi'
                      ? 'Staff (Hanya Absensi)'
                      : 'Kasir'}{' '}
                    · @{currentUser?.username || '-'}
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#1d5bd6]" />
                  <h4 className="text-sm font-bold text-slate-900">Ganti PIN User (4 Digit)</h4>
                </div>

                {pinErr && (
                  <p className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                    {pinErr}
                  </p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      PIN Lama / PIN Owner
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      value={pinOld}
                      onChange={(e) => {
                        setPinOld(e.target.value.replace(/\D/g, '').slice(0, 4));
                        setPinErr('');
                      }}
                      placeholder="••••"
                      className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-center text-sm font-mono-num font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      PIN Baru (4 Digit)
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      value={pinNew}
                      onChange={(e) => {
                        setPinNew(e.target.value.replace(/\D/g, '').slice(0, 4));
                        setPinErr('');
                      }}
                      placeholder="••••"
                      className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-center text-sm font-mono-num font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Ulangi PIN Baru
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      value={pinConfirm}
                      onChange={(e) => {
                        setPinConfirm(e.target.value.replace(/\D/g, '').slice(0, 4));
                        setPinErr('');
                      }}
                      placeholder="••••"
                      className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-center text-sm font-mono-num font-bold"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (!currentUser) return;
                    if (pinNew.length < 4) {
                      setPinErr('PIN baru harus 4 digit angka.');
                      return;
                    }
                    if (pinNew !== pinConfirm) {
                      setPinErr('Konfirmasi PIN baru tidak cocok.');
                      return;
                    }
                    const res = changeUserPin({
                      userId: currentUser.id,
                      verifierPin: pinOld,
                      newPin: pinNew,
                    });
                    if (!res.ok) {
                      setPinErr(res.error || 'Gagal mengganti PIN.');
                    } else {
                      setPinOld('');
                      setPinNew('');
                      setPinConfirm('');
                      setPinErr('');
                    }
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-4 py-2.5 text-xs font-bold min-h-[42px]"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>Simpan PIN Baru</span>
                </button>
              </div>
            </div>

            <div className="lg:col-span-6 bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Sesi Akun &amp; Pergantian Kasir</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Beralih ke kasir lain menggunakan PIN atau keluar dari akun outlet perangkat ini.
                </p>
              </div>

              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={lockToProfileScreen}
                  className="w-full flex items-center justify-center gap-2 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 hover:border-[#1d5bd6] hover:bg-blue-50/50 text-slate-800 py-3 px-4 text-xs font-bold min-h-[46px]"
                >
                  <UserCheck className="w-4 h-4 text-[#1d5bd6]" />
                  <span>Ganti User POS (Kunci ke Pilih Profil PIN)</span>
                </button>

                <button
                  type="button"
                  onClick={logoutAccount}
                  className="w-full flex items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 py-3 px-4 text-xs font-bold min-h-[46px]"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Keluar dari Akun Outlet</span>
                </button>
              </div>

              <div className="pt-4 border-t border-blue-200/50 space-y-3">
                <div className="flex items-start gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-blue-50 text-[#1d5bd6] flex items-center justify-center shrink-0 mt-0.5">
                    <Lock className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">
                      Keamanan Kunci PIN Otomatis
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Kunci layar kembali ke input PIN user tanpa mengeluarkan akun outlet atau menghapus order terbuka.
                    </p>
                  </div>
                </div>

                <label className="flex items-center justify-between gap-3 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/70 px-3.5 py-3 cursor-pointer hover:bg-white/90 text-xs">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900">
                      Minta PIN user lagi saat aplikasi / tab ditutup
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Jika aplikasi ditutup lalu dibuka kembali, kasir wajib isi PIN user. Selama tidak ditutup, posisi menu tetap terjaga.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(form.requirePinOnAppClose)}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setForm((f) => ({ ...f, requirePinOnAppClose: checked }));
                      updateSettings({ requirePinOnAppClose: checked });
                    }}
                    className="w-4 h-4 accent-[#1d5bd6] shrink-0"
                  />
                </label>

                <div className="rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/70 p-3.5 space-y-2.5">
                  <div>
                    <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-[#1d5bd6]" />
                      <span>Kunci PIN otomatis saat layar mati / tidak aktif</span>
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Jika tablet mati atau tidak ada sentuhan/gerakan selama durasi ini, aplikasi otomatis meminta PIN user kembali.
                    </p>
                  </div>

                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                    {(
                      [
                        { mins: 0, label: 'Nonaktif' },
                        { mins: 15, label: '15 Menit' },
                        { mins: 30, label: '30 Menit' },
                        { mins: 60, label: '1 Jam' },
                        { mins: 120, label: '2 Jam' },
                      ] as const
                    ).map((opt) => {
                      const active = form.autoLockIdleMinutes === opt.mins;
                      return (
                        <button
                          key={opt.mins}
                          type="button"
                          onClick={() => {
                            setForm((f) => ({ ...f, autoLockIdleMinutes: opt.mins }));
                            if (opt.mins > 0) setCustomIdleInput(String(opt.mins));
                            updateSettings({ autoLockIdleMinutes: opt.mins });
                          }}
                          className={`rounded-xl border px-2 py-2 text-[11px] font-bold transition min-h-[38px] ${
                            active
                              ? 'border-[#1d5bd6] bg-[#1d5bd6] text-white shadow-sm'
                              : 'border-blue-200/75 bg-white/80 text-slate-700 hover:border-[#1d5bd6]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-600">
                      <span className="font-semibold">Durasi khusus (menit):</span>
                      <input
                        type="number"
                        min={1}
                        max={1440}
                        value={customIdleInput}
                        onChange={(e) => setCustomIdleInput(e.target.value)}
                        className="w-20 rounded-lg border border-blue-200/75 bg-white px-2.5 py-1.5 text-xs font-mono-num font-bold text-slate-800 focus:border-[#1d5bd6] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const parsed = Math.min(
                            1440,
                            Math.max(1, Math.round(Number(customIdleInput) || 60))
                          );
                          setCustomIdleInput(String(parsed));
                          setForm((f) => ({ ...f, autoLockIdleMinutes: parsed }));
                          updateSettings({ autoLockIdleMinutes: parsed });
                        }}
                        className="rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[#1d5bd6] px-2.5 py-1.5 text-[11px] font-bold"
                      >
                        Terapkan
                      </button>
                    </div>
                    <span className="text-[11px] font-semibold text-[#1d5bd6]">
                      {form.autoLockIdleMinutes > 0
                        ? `Aktif: ${
                            form.autoLockIdleMinutes >= 60 && form.autoLockIdleMinutes % 60 === 0
                              ? `${form.autoLockIdleMinutes / 60} jam (${form.autoLockIdleMinutes} mnt)`
                              : `${form.autoLockIdleMinutes} menit`
                          }`
                        : 'Status: Nonaktif'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {(currentUser?.role === 'owner' || currentUser?.permissions.canAccessBackOffice) && (
              <div className="lg:col-span-12 bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-blue-200/50 pb-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Pengaturan Visibilitas Laporan &amp; Pesanan Pengguna
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Sembunyikan menu Laporan Penjualan atau jumlah total pada Daftar Pesanan untuk user tertentu.
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 text-[#1d5bd6] px-3 py-2 text-[11px] font-bold shrink-0">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Kelola di link /backoffice</span>
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {state.users
                    .filter((u) => u.role !== 'absensi' && !u.permissions?.attendanceOnly)
                    .map((u) => {
                    const reportsHidden = u.permissions.canViewReports === false;
                    const orderTotalHidden = Boolean(u.permissions.hideOrderTotal);
                    return (
                      <div
                        key={u.id}
                        className="rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/90 p-3.5 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-extrabold text-slate-900 truncate">
                              {u.name}
                            </p>
                            <p className="text-[11px] text-slate-500 font-mono-num truncate">
                              @{u.username} ·{' '}
                              {u.role === 'owner'
                                ? 'Owner'
                                : u.role === 'absensi'
                                ? 'Hanya Absensi'
                                : 'Kasir'}
                            </p>
                          </div>
                          {!u.active && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-200 text-slate-600">
                              Nonaktif
                            </span>
                          )}
                        </div>

                        <label className="flex items-center justify-between gap-2 rounded-lg bg-white/70 border border-white/85 ring-1 ring-blue-200/40 px-3 py-2 text-xs cursor-pointer">
                          <span className="font-semibold text-slate-700">
                            Sembunyikan Laporan Penjualan
                          </span>
                          <input
                            type="checkbox"
                            checked={reportsHidden}
                            onChange={(e) =>
                              upsertUser({
                                ...u,
                                permissions: {
                                  ...u.permissions,
                                  canViewReports: !e.target.checked,
                                },
                              })
                            }
                            className="w-4 h-4 accent-[#1d5bd6] shrink-0"
                          />
                        </label>

                        <label className="flex items-center justify-between gap-2 rounded-lg bg-white/70 border border-white/85 ring-1 ring-blue-200/40 px-3 py-2 text-xs cursor-pointer">
                          <span className="font-semibold text-slate-700">
                            Sembunyikan Total di Pesanan
                          </span>
                          <input
                            type="checkbox"
                            checked={orderTotalHidden}
                            onChange={(e) =>
                              upsertUser({
                                ...u,
                                permissions: {
                                  ...u.permissions,
                                  hideOrderTotal: e.target.checked,
                                },
                              })
                            }
                            className="w-4 h-4 accent-[#1d5bd6] shrink-0"
                          />
                        </label>

                        <label className="flex items-center justify-between gap-2 rounded-lg bg-white/70 border border-white/85 ring-1 ring-blue-200/40 px-3 py-2 text-xs cursor-pointer">
                          <span className="font-semibold text-slate-700">
                            Tampilkan Link Back Office
                          </span>
                          <input
                            type="checkbox"
                            checked={
                              u.role === 'owner'
                                ? u.permissions.canViewBackOfficeLink !== false
                                : Boolean(u.permissions.canViewBackOfficeLink)
                            }
                            onChange={(e) =>
                              upsertUser({
                                ...u,
                                permissions: {
                                  ...u.permissions,
                                  canViewBackOfficeLink: e.target.checked,
                                },
                              })
                            }
                            className="w-4 h-4 accent-[#1d5bd6] shrink-0"
                          />
                        </label>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 4: CLIENT-SERVER MULTI-PERANGKAT */}
        {activeTab === 'network' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-7 bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
              <div className="flex items-start justify-between gap-3 border-b border-blue-200/50 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#1d5bd6] flex items-center justify-center shrink-0">
                    <Network className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      Mode Client-Server (Multi-Perangkat Real-Time)
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Hubungkan beberapa HP, tablet kasir, waiter, atau PC Back Office secara real-time untuk berbagi pesanan, status meja, stok produk, dan shift.
                    </p>
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold shrink-0 ${
                    clientServerStatus.connectionState === 'connected'
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : clientServerStatus.connectionState === 'standalone'
                      ? 'bg-white/90 text-slate-600'
                      : 'bg-amber-50 text-amber-700 border border-amber-200'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      clientServerStatus.connectionState === 'connected'
                        ? 'bg-emerald-500'
                        : clientServerStatus.connectionState === 'standalone'
                        ? 'bg-slate-400'
                        : 'bg-amber-500 animate-pulse'
                    }`}
                  />
                  {clientServerStatus.connectionState === 'connected'
                    ? clientServerStatus.transport === 'cloud'
                      ? 'Terhubung (Cloud)'
                      : 'Terhubung'
                    : clientServerStatus.connectionState === 'standalone'
                    ? 'Standalone (Lokal)'
                    : clientServerStatus.connectionState === 'error'
                    ? 'Terputus'
                    : 'Menghubungkan...'}
                </span>
              </div>

              {(clientServerStatus.transport === 'cloud' ||
                isLikelyStaticCloudHost(csForm.serverUrl)) && (
                <div className="rounded-xl border border-blue-200 bg-blue-50/80 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <Cloud className="w-5 h-5 text-[#1d5bd6] shrink-0 mt-0.5" />
                    <div className="text-xs text-slate-800 leading-relaxed">
                      <p className="font-extrabold text-[#1d5bd6]">
                        Mode Client–Server Cloud Aktif (Berfungsi Langsung di Vercel)
                      </p>
                      <p className="text-[11px] text-slate-600 mt-0.5">
                        Aktifkan <strong>Server (Host Utama)</strong> di kasir utama, lalu di HP / tablet / PC
                        lain cukup <strong>Scan QR Code</strong> atau masuk lewat{' '}
                        <strong>Login &rarr; Mode Client</strong> dengan Kode Room &amp; Kode Autentikasi yang
                        sama. Tidak perlu login Google di perangkat client!
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* 3 Mode Picker */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-2">
                  Peran Perangkat Ini
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {[
                    {
                      id: 'standalone' as const,
                      title: 'Standalone (Lokal)',
                      desc: 'Hanya 1 perangkat, data tersimpan lokal di browser ini.',
                      Icon: Laptop,
                    },
                    {
                      id: 'server' as const,
                      title: 'Server (Host Utama)',
                      desc: 'Perangkat utama kasir / host yang membagikan data ke client.',
                      Icon: Server,
                    },
                    {
                      id: 'client' as const,
                      title: 'Client (Tambahan)',
                      desc: 'Tablet kasir 2 / waiter / dapur yang terhubung ke Server.',
                      Icon: Wifi,
                    },
                  ].map((opt) => {
                    const active = csForm.mode === opt.id;
                    const OptIcon = opt.Icon;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          const nextCfg = { ...csForm, mode: opt.id };
                          setCsForm(nextCfg);
                          if (opt.id === 'server' || opt.id === 'standalone') {
                            updateClientServerConfig(nextCfg);
                          }
                        }}
                        className={`rounded-xl border p-3 text-left transition ${
                          active
                            ? 'border-[#1d5bd6] bg-blue-50/70 ring-1 ring-[#1d5bd6]/20'
                            : 'border-blue-200/65 hover:border-blue-200/75 bg-white/75 focus:bg-white'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <OptIcon
                            className={`w-4 h-4 ${
                              active ? 'text-[#1d5bd6]' : 'text-slate-500'
                            }`}
                          />
                          <span
                            className={`text-xs font-bold ${
                              active ? 'text-[#1d5bd6]' : 'text-slate-900'
                            }`}
                          >
                            {opt.title}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-1 leading-snug">{opt.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Nama Perangkat Ini
                  </label>
                  <input
                    type="text"
                    value={csForm.deviceName}
                    onChange={(e) => setCsForm((f) => ({ ...f, deviceName: e.target.value }))}
                    placeholder="Contoh: Kasir Utama / Tablet Waiter 1"
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3.5 py-2.5 text-sm focus:border-[#1d5bd6] focus:outline-none min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Kode Outlet / Room Sinkronisasi
                  </label>
                  <input
                    type="text"
                    value={csForm.roomCode}
                    onChange={(e) =>
                      setCsForm((f) => ({ ...f, roomCode: e.target.value.toUpperCase() }))
                    }
                    placeholder="EZPOS-01"
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3.5 py-2.5 text-sm font-mono-num font-bold focus:border-[#1d5bd6] focus:outline-none min-h-[44px]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Kode Autentikasi Client (Untuk Masuk Mode Client di HP / Tab / PC Lain)
                  </label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={csForm.authCode}
                        onChange={(e) =>
                          setCsForm((f) => ({ ...f, authCode: e.target.value.toUpperCase() }))
                        }
                        placeholder="1234"
                        className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white pl-10 pr-3.5 py-2.5 text-sm font-mono-num font-bold tracking-wider focus:border-[#1d5bd6] focus:outline-none min-h-[44px]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const nextAuth = generatePairingAuthCode();
                        const nextCfg = { ...csForm, authCode: nextAuth };
                        setCsForm(nextCfg);
                        if (csForm.mode === 'server') {
                          updateClientServerConfig(nextCfg);
                        }
                      }}
                      className="rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/90 hover:bg-white/70 px-3.5 py-2.5 text-xs font-bold text-slate-700 shrink-0 min-h-[44px]"
                    >
                      Acak Kode Baru
                    </button>
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Alamat URL Server (LAN IP / Domain App)
                  </label>
                  <input
                    type="url"
                    value={csForm.serverUrl}
                    onChange={(e) => setCsForm((f) => ({ ...f, serverUrl: e.target.value }))}
                    placeholder="http://192.168.1.10:3000"
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3.5 py-2.5 text-xs sm:text-sm font-mono-num focus:border-[#1d5bd6] focus:outline-none min-h-[44px]"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Gunakan URL aplikasi yang sama pada Server &amp; Client (jika pakai perangkat berbeda di internet gunakan Shared App URL, atau IP LAN lokal seperti http://192.168.1.10:3000).
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => updateClientServerConfig(csForm)}
                  className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-4 py-2.5 text-xs font-bold text-white min-h-[44px]"
                >
                  <Save className="w-4 h-4" />
                  <span>Terapkan Mode {csForm.mode.toUpperCase()}</span>
                </button>

                <button
                  type="button"
                  disabled={testingCs}
                  onClick={async () => {
                    setTestingCs(true);
                    const res = await testClientServerHealth(csForm.serverUrl);
                    setTestingCs(false);
                    notify(res.message, res.ok ? 'success' : 'error');
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 hover:border-[#1d5bd6] px-4 py-2.5 text-xs font-bold text-slate-700 min-h-[44px] disabled:opacity-50"
                >
                  <Wifi className="w-4 h-4 text-[#1d5bd6]" />
                  <span>{testingCs ? 'Menguji...' : 'Test Koneksi Server'}</span>
                </button>

                {clientServerConfig.mode === 'server' && (
                  <button
                    type="button"
                    onClick={pushStateToServer}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white min-h-[44px]"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Kirim Data Lokal ke Server</span>
                  </button>
                )}

                {clientServerConfig.mode === 'client' && (
                  <button
                    type="button"
                    onClick={() => void pullStateFromServer()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white min-h-[44px]"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>Tarik Data Terbaru</span>
                  </button>
                )}
              </div>

              {clientServerStatus.error && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">
                  {clientServerStatus.error}
                </p>
              )}
            </div>

            {/* Right Panel: Connected Devices & QR Quick Join */}
            <div className="lg:col-span-5 space-y-4">
              <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-3.5">
                <div className="flex items-center justify-between border-b border-blue-200/50 pb-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Perangkat Online ({clientServerStatus.peers.length})
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Room {clientServerConfig.roomCode} · Revisi #{clientServerStatus.revision}
                    </p>
                  </div>
                  {clientServerStatus.lastSyncedAt && (
                    <span className="text-[10px] font-mono-num text-slate-500">
                      {formatDateTime(clientServerStatus.lastSyncedAt)}
                    </span>
                  )}
                </div>

                {clientServerConfig.mode === 'standalone' ? (
                  <p className="text-xs text-slate-500 py-2">
                    Saat ini perangkat berada di mode <strong>Standalone</strong>. Pilih{' '}
                    <strong>Server (Host Utama)</strong> di perangkat kasir utama, lalu pilih{' '}
                    <strong>Client</strong> di perangkat lainnya untuk terhubung.
                  </p>
                ) : clientServerStatus.peers.length === 0 ? (
                  <p className="text-xs text-slate-500 py-2">
                    Belum ada perangkat aktif di room ini atau sedang menghubungkan...
                  </p>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto pos-scroll">
                    {clientServerStatus.peers.map((peer) => {
                      const isSelf = peer.clientId === clientServerStatus.clientId;
                      return (
                        <div
                          key={peer.clientId}
                          className="rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                            <div className="min-w-0">
                              <p className="font-bold text-slate-900 truncate">
                                {peer.deviceName} {isSelf ? '(Perangkat Ini)' : ''}
                              </p>
                              <p className="text-[10px] text-slate-500 font-mono-num">
                                {peer.role.toUpperCase()} · {peer.clientId}
                              </p>
                            </div>
                          </div>
                          <span
                            className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                              peer.role === 'server'
                                ? 'bg-blue-50 text-[#1d5bd6] border border-blue-200'
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            }`}
                          >
                            {peer.role === 'server' ? 'SERVER' : 'CLIENT'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* QR Quick Join Card */}
              <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <QrCode className="w-4 h-4 text-[#1d5bd6]" />
                    <h3 className="text-sm font-bold text-slate-900">
                      Scan / Salin Link Client Cepat
                    </h3>
                  </div>
                  {clientServerConfig.mode === 'server' ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      Server Siap Scan
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-[10px] font-bold text-amber-700">
                      Mode Server Belum Aktif
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500">
                  Scan QR Code ini langsung pakai kamera HP atau dari halaman{' '}
                  <strong>Login &rarr; Mode Client</strong> di tablet/PC lain untuk langsung terhubung
                  otomatis tanpa ketik kode (berfungsi langsung di Vercel &amp; LAN).
                </p>
                {clientServerConfig.mode !== 'server' && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextCfg = { ...csForm, mode: 'server' as ClientServerMode };
                      setCsForm(nextCfg);
                      updateClientServerConfig(nextCfg);
                    }}
                    className="w-full rounded-xl bg-amber-50 border border-amber-300 hover:bg-amber-100 px-3 py-2 text-xs font-bold text-amber-800 transition-colors"
                  >
                    Aktifkan Mode Server Sekarang agar QR Bisa Di-scan Client
                  </button>
                )}
                <div className="grid grid-cols-2 gap-2 rounded-xl bg-blue-50/70 border border-blue-200 px-3 py-2 text-xs">
                  <div>
                    <span className="text-[10px] font-semibold text-slate-500 block">Kode Room</span>
                    <span className="font-mono-num font-extrabold text-slate-900">
                      {csForm.roomCode || 'EZPOS-01'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] font-semibold text-slate-500 block">Kode Autentikasi</span>
                    <span className="font-mono-num font-extrabold text-[#1d5bd6]">
                      {csForm.authCode || '1234'}
                    </span>
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row items-center gap-3.5 bg-white/90 border border-white/85 ring-1 ring-blue-200/40 rounded-xl p-3">
                  <div className="bg-white p-2 rounded-lg border border-slate-200 shrink-0">
                    <QRCodeSVG
                      value={buildClientJoinLink({
                        mode: 'client',
                        serverUrl: csForm.serverUrl,
                        roomCode: csForm.roomCode,
                        authCode: csForm.authCode,
                        deviceName: 'Client',
                      })}
                      size={144}
                    />
                  </div>
                  <div className="flex-1 min-w-0 space-y-2 w-full">
                    <p className="text-[10px] font-mono-num text-slate-600 break-all line-clamp-3">
                      {buildClientJoinLink({
                        mode: 'client',
                        serverUrl: csForm.serverUrl,
                        roomCode: csForm.roomCode,
                        authCode: csForm.authCode,
                        deviceName: 'Client',
                      })}
                    </p>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(
                            buildClientJoinLink({
                              mode: 'client',
                              serverUrl: csForm.serverUrl,
                              roomCode: csForm.roomCode,
                              authCode: csForm.authCode,
                              deviceName: 'Client',
                            })
                          );
                          setCopiedJoinLink(true);
                          notify('Link Client disalin ke clipboard.', 'success');
                          setTimeout(() => setCopiedJoinLink(false), 2500);
                        } catch {
                          notify('Gagal menyalin link Client.', 'error');
                        }
                      }}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 text-white px-3 py-2 text-xs font-bold"
                    >
                      {copiedJoinLink ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedJoinLink ? 'Link Tersalin' : 'Salin Link Client'}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB: DUAL DISPLAY (CUSTOMER SCREEN) */}
        {activeTab === 'dual_display' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left Panel: Toggle & Tampilan Layar Pelanggan */}
            <div className="lg:col-span-7 space-y-4">
              <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
                <div className="flex items-center justify-between gap-3 border-b border-blue-200/50 pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#1d5bd6] flex items-center justify-center shrink-0">
                      <Monitor className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        Dual Display (Layar Pelanggan)
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Opsional: tampilkan rincian keranjang, total, QRIS &amp; kembalian secara
                        real-time di layar kedua.
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={form.dualDisplayEnabled}
                    onClick={() => {
                      const next = !form.dualDisplayEnabled;
                      setForm((f) => ({ ...f, dualDisplayEnabled: next }));
                      updateSettings({
                        dualDisplayEnabled: next,
                        dualDisplayRoomCode: getDisplayWsRoomCode(form.dualDisplayRoomCode),
                      });
                    }}
                    className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                      form.dualDisplayEnabled ? 'bg-[#1d5bd6]' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-xs transition ${
                        form.dualDisplayEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div
                  className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 ${
                    form.dualDisplayEnabled
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-white/90 border-blue-200/65 text-slate-600'
                  }`}
                >
                  <span className="font-semibold">
                    {form.dualDisplayEnabled
                      ? 'Dual Display Aktif — layar pelanggan menerima update pesanan secara langsung.'
                      : 'Dual Display Nonaktif — tampilan kasir berjalan standar tanpa koneksi layar ke-2.'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Judul Sambutan (Layar Idle &amp; Keranjang)
                    </label>
                    <input
                      type="text"
                      value={form.dualDisplayTitle}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, dualDisplayTitle: e.target.value }))
                      }
                      placeholder="Selamat Datang!"
                      className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3.5 py-2.5 text-sm focus:border-[#1d5bd6] focus:outline-none min-h-[44px]"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Subjudul Sambutan
                    </label>
                    <input
                      type="text"
                      value={form.dualDisplaySubtitle}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, dualDisplaySubtitle: e.target.value }))
                      }
                      placeholder="Silakan periksa kembali pesanan Anda di layar ini"
                      className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3.5 py-2.5 text-sm focus:border-[#1d5bd6] focus:outline-none min-h-[44px]"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Teks Banner / Promo Outlet (Opsional)
                    </label>
                    <div className="relative">
                      <Sparkles className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={form.dualDisplayPromoText}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, dualDisplayPromoText: e.target.value }))
                        }
                        placeholder="Contoh: Diskon 10% untuk Member · Follow IG @ezpos"
                        className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white pl-10 pr-3.5 py-2.5 text-sm focus:border-[#1d5bd6] focus:outline-none min-h-[44px]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Kode Room Dual Display
                    </label>
                    <input
                      type="text"
                      value={form.dualDisplayRoomCode}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          dualDisplayRoomCode: e.target.value.toUpperCase(),
                        }))
                      }
                      placeholder="DISP-EZ01"
                      className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3.5 py-2.5 text-sm font-mono-num uppercase focus:border-[#1d5bd6] focus:outline-none min-h-[44px]"
                    />
                  </div>

                  <div className="flex items-end">
                    <label className="w-full flex items-center justify-between gap-2 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 px-3.5 py-2.5 min-h-[44px] cursor-pointer">
                      <span className="text-xs font-bold text-slate-800">
                        Tampilkan QRIS saat Checkout
                      </span>
                      <input
                        type="checkbox"
                        checked={form.dualDisplayShowQris}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, dualDisplayShowQris: e.target.checked }))
                        }
                        className="w-5 h-5 accent-[#1d5bd6]"
                      />
                    </label>
                  </div>
                </div>

                <div className="pt-1 flex justify-end">
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-5 py-2.5 text-xs font-bold text-white min-h-[42px]"
                  >
                    <Save className="w-4 h-4" />
                    <span>Simpan Pengaturan Dual Display</span>
                  </button>
                </div>
              </div>

              <div className="bg-blue-50/70 rounded-2xl border border-blue-200 p-4 space-y-2 text-xs text-slate-700">
                <div className="flex items-center gap-2 font-bold text-[#1d5bd6]">
                  <Info className="w-4 h-4 shrink-0" />
                  <span>Cara Menghubungkan Dual Display</span>
                </div>
                <ul className="space-y-1.5 list-disc pl-5 text-[11px] leading-relaxed">
                  <li>
                    <strong>PC / Laptop 2 Monitor (Extended Screen):</strong> Aktifkan toggle di
                    atas, klik <strong>Buka Layar Dual Display</strong>, lalu seret tab/jendela baru
                    tersebut ke monitor pelanggan dan tekan tombol Fullscreen di pojok kanan atas.
                  </li>
                  <li>
                    <strong>Tablet / HP Kedua:</strong> Scan QR Code di samping dari kamera tablet
                    atau HP yang menghadap pelanggan — layar otomatis sinkron real-time tanpa login
                    PIN kasir.
                  </li>
                  <li>
                    <strong>Mesin POS Sunmi / iMin Dual Screen:</strong> Browser web mengikuti mode
                    layar sistem. Jika layar belakang bawaan hanya mirroring layar utama, gunakan
                    tablet/HP kedua (scan QR) atau aktifkan mode Extended Display jika didukung
                    perangkat.
                  </li>
                </ul>
              </div>
            </div>

            {/* Right Panel: Launch Link & QR Code */}
            <div className="lg:col-span-5 bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-blue-200/50 pb-3">
                <div className="flex items-center gap-2">
                  <QrCode className="w-5 h-5 text-[#1d5bd6]" />
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Buka / Scan Layar Pelanggan
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Room{' '}
                      <span className="font-mono-num font-bold">
                        {getDisplayWsRoomCode(form.dualDisplayRoomCode)}
                      </span>
                    </p>
                  </div>
                </div>
              </div>

              {(() => {
                const displayUrl = buildCustomerDisplayUrl(form.dualDisplayRoomCode);
                return (
                  <div className="space-y-4">
                    <div className="flex flex-col items-center justify-center bg-white/90 border border-white/85 ring-1 ring-blue-200/40 rounded-2xl p-4 gap-3">
                      <div className="bg-white p-3 rounded-xl border border-slate-200">
                        <QRCodeSVG value={displayUrl} size={152} />
                      </div>
                      <p className="text-[10px] font-mono-num text-slate-500 break-all text-center px-2">
                        {displayUrl}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <a
                        href={displayUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => {
                          if (!form.dualDisplayEnabled) {
                            setForm((f) => ({ ...f, dualDisplayEnabled: true }));
                            updateSettings({
                              dualDisplayEnabled: true,
                              dualDisplayRoomCode: getDisplayWsRoomCode(form.dualDisplayRoomCode),
                            });
                          }
                        }}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-4 py-2.5 text-xs font-bold text-white min-h-[44px]"
                      >
                        <ExternalLink className="w-4 h-4" />
                        <span>Buka Layar Dual Display</span>
                      </a>

                      <button
                        type="button"
                        onClick={async () => {
                          if (!form.dualDisplayEnabled) {
                            setForm((f) => ({ ...f, dualDisplayEnabled: true }));
                            updateSettings({
                              dualDisplayEnabled: true,
                              dualDisplayRoomCode: getDisplayWsRoomCode(form.dualDisplayRoomCode),
                            });
                          }
                          try {
                            await navigator.clipboard.writeText(displayUrl);
                            setCopiedDisplayLink(true);
                            notify('Link Dual Display disalin ke clipboard.', 'success');
                            setTimeout(() => setCopiedDisplayLink(false), 2500);
                          } catch {
                            notify('Gagal menyalin link Dual Display.', 'error');
                          }
                        }}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 hover:border-[#1d5bd6] px-4 py-2.5 text-xs font-bold text-slate-700 min-h-[44px]"
                      >
                        {copiedDisplayLink ? (
                          <Check className="w-4 h-4 text-emerald-600" />
                        ) : (
                          <Copy className="w-4 h-4 text-[#1d5bd6]" />
                        )}
                        <span>{copiedDisplayLink ? 'Link Tersalin' : 'Salin Link'}</span>
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        )}

        {/* TAB: KITCHEN DISPLAY SYSTEM (KDS) */}
        {activeTab === 'kds' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left Panel: KDS Settings & Station Manager */}
            <div className="lg:col-span-7 space-y-5">
              <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-blue-200/50 pb-3">
                  <div className="flex items-start gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#1d5bd6] flex items-center justify-center shrink-0">
                      <ChefHat className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        Kitchen Display System (KDS)
                      </h3>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Layar dapur khusus via link atau scan QR Code. Konfirmasi pesanan selesai
                        terpisah dari kasir, sedangkan printer tetap berjalan seperti biasa.
                      </p>
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-2 rounded-xl border border-blue-200/70 bg-blue-50/50 px-3 py-2 text-xs font-bold text-slate-800 cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={form.kdsEnabled}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setForm((f) => ({ ...f, kdsEnabled: checked }));
                        updateSettings({
                          kdsEnabled: checked,
                          kdsRoomCode: getKdsRoomCode(form.kdsRoomCode),
                          kdsStations:
                            form.kdsStations.length > 0 ? form.kdsStations : DEFAULT_KDS_STATIONS,
                        });
                      }}
                      className="w-4 h-4 accent-[#1d5bd6]"
                    />
                    <span>{form.kdsEnabled ? 'Aktif' : 'Nonaktif'}</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Kode Room KDS
                    </label>
                    <input
                      type="text"
                      value={form.kdsRoomCode}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, kdsRoomCode: e.target.value.toUpperCase() }))
                      }
                      placeholder="KDS-EZ01"
                      className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3.5 py-2.5 text-sm font-mono-num uppercase focus:border-[#1d5bd6] focus:outline-none min-h-[44px]"
                    />
                  </div>
                  <div className="flex items-end">
                    <label className="w-full flex items-center justify-between gap-2 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 px-3.5 py-2.5 min-h-[44px] cursor-pointer">
                      <span className="text-xs font-bold text-slate-800">
                        Bunyi Notifikasi Pesanan Baru
                      </span>
                      <input
                        type="checkbox"
                        checked={form.kdsSoundEnabled}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, kdsSoundEnabled: e.target.checked }))
                        }
                        className="w-5 h-5 accent-[#1d5bd6]"
                      />
                    </label>
                  </div>
                </div>

                {/* Station List Manager */}
                <div className="pt-2 border-t border-slate-100 space-y-3">
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      Station Kitchen Display ({form.kdsStations.length})
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Pisahkan layar dapur berdasarkan area (misal: Dapur Utama, Bar / Minuman,
                      Dessert). Hubungkan tiap produk ke station di menu Produk.
                    </p>
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newKdsStationName}
                      onChange={(e) => setNewKdsStationName(e.target.value)}
                      placeholder="Tambah station baru (misal: Bar / Kopi)..."
                      className="flex-1 rounded-xl border border-blue-200/75 bg-white px-3 py-2 text-xs min-h-[40px] focus:border-[#1d5bd6] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const trimmed = newKdsStationName.trim();
                        if (!trimmed) return;
                        const slug = trimmed
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, '_')
                          .replace(/^_+|_+$/g, '')
                          .slice(0, 24);
                        const id = `kds_${slug || Date.now()}`;
                        if (form.kdsStations.some((s) => s.id === id)) {
                          notify('Nama station sudah ada.', 'info');
                          return;
                        }
                        const nextStations = [
                          ...form.kdsStations,
                          { id, name: trimmed, active: true },
                        ];
                        setForm((f) => ({ ...f, kdsStations: nextStations }));
                        updateSettings({ kdsStations: nextStations });
                        setNewKdsStationName('');
                        notify(`Station "${trimmed}" ditambahkan.`, 'success');
                      }}
                      className="inline-flex items-center gap-1 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-3.5 py-2 text-xs font-bold text-white shrink-0 min-h-[40px]"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Tambah</span>
                    </button>
                  </div>

                  <div className="space-y-2">
                    {form.kdsStations.map((st) => (
                      <div
                        key={st.id}
                        className="rounded-xl border border-blue-200/60 bg-slate-50/70 px-3 py-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={st.active}
                            onChange={(e) => {
                              const nextStations = form.kdsStations.map((s) =>
                                s.id === st.id ? { ...s, active: e.target.checked } : s
                              );
                              setForm((f) => ({ ...f, kdsStations: nextStations }));
                              updateSettings({ kdsStations: nextStations });
                            }}
                            className="w-4 h-4 accent-[#1d5bd6] shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 truncate">{st.name}</p>
                            <p className="text-[10px] font-mono-num text-slate-400">
                              ID: {st.id} ·{' '}
                              {
                                state.products.filter((p) =>
                                  p.kdsStationIds?.includes(st.id)
                                ).length
                              }{' '}
                              produk khusus
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setKdsQrStationId(st.id)}
                            className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                              kdsQrStationId === st.id
                                ? 'bg-[#1d5bd6] text-white border-[#1d5bd6]'
                                : 'bg-white border-blue-200 text-[#1d5bd6] hover:bg-blue-50'
                            }`}
                          >
                            QR
                          </button>
                          {form.kdsStations.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                const nextStations = form.kdsStations.filter(
                                  (s) => s.id !== st.id
                                );
                                setForm((f) => ({ ...f, kdsStations: nextStations }));
                                updateSettings({ kdsStations: nextStations });
                                if (kdsQrStationId === st.id) setKdsQrStationId('all');
                                notify(`Station "${st.name}" dihapus.`, 'info');
                              }}
                              className="p-1.5 rounded-lg border border-red-200 bg-white text-red-500 hover:bg-red-50"
                              title="Hapus station"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="pt-1 flex justify-end">
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-5 py-2.5 text-xs font-bold text-white min-h-[42px]"
                  >
                    <Save className="w-4 h-4" />
                    <span>Simpan Pengaturan KDS</span>
                  </button>
                </div>
              </div>

              <div className="bg-blue-50/70 rounded-2xl border border-blue-200 p-4 space-y-2 text-xs text-slate-700">
                <div className="flex items-center gap-2 font-bold text-[#1d5bd6]">
                  <Info className="w-4 h-4 shrink-0" />
                  <span>Cara Menggunakan Kitchen Display (KDS)</span>
                </div>
                <ul className="space-y-1.5 list-disc pl-5 text-[11px] leading-relaxed">
                  <li>
                    Aktifkan toggle KDS di atas, lalu scan <strong>QR Code</strong> di samping dari
                    tablet/HP/TV di dapur atau bar — tidak perlu login PIN kasir.
                  </li>
                  <li>
                    Di menu <strong>Produk</strong>, Anda bisa centang produk mana yang masuk ke
                    station KDS tertentu (produk yang belum diatur otomatis tampil di semua station).
                  </li>
                  <li>
                    Staf dapur tinggal tap tiap item untuk menandai selesai atau klik{' '}
                    <strong>Selesai Semua</strong>. Status ini hanya berlaku di KDS, sementara
                    cetak struk &amp; printer area tetap berjalan normal.
                  </li>
                </ul>
              </div>
            </div>

            {/* Right Panel: Launch Link & QR Code */}
            <div className="lg:col-span-5 bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
              <div className="flex items-center gap-2 border-b border-blue-200/50 pb-3">
                <QrCode className="w-5 h-5 text-[#1d5bd6]" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Buka / Scan Kitchen Display
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Room{' '}
                    <span className="font-mono-num font-bold">
                      {getKdsRoomCode(form.kdsRoomCode)}
                    </span>
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Pilih Station untuk Link / QR
                </label>
                <select
                  value={kdsQrStationId}
                  onChange={(e) => setKdsQrStationId(e.target.value)}
                  className="w-full rounded-xl border border-blue-200/75 bg-white px-3 py-2 text-xs font-bold text-slate-800 min-h-[40px]"
                >
                  <option value="all">Semua Station (Master KDS)</option>
                  {form.kdsStations.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name} {!st.active ? '(Nonaktif)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              {(() => {
                const kdsUrl = buildKdsUrl(form.kdsRoomCode, kdsQrStationId);
                return (
                  <div className="space-y-4">
                    <div className="flex flex-col items-center justify-center bg-white/90 border border-white/85 ring-1 ring-blue-200/40 rounded-2xl p-4 gap-3">
                      <div className="bg-white p-3 rounded-xl border border-slate-200">
                        <QRCodeSVG value={kdsUrl} size={156} />
                      </div>
                      <p className="text-[10px] font-mono-num text-slate-500 break-all text-center px-2">
                        {kdsUrl}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <a
                        href={kdsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => {
                          if (!form.kdsEnabled) {
                            setForm((f) => ({ ...f, kdsEnabled: true }));
                            updateSettings({
                              kdsEnabled: true,
                              kdsRoomCode: getKdsRoomCode(form.kdsRoomCode),
                              kdsStations:
                                form.kdsStations.length > 0
                                  ? form.kdsStations
                                  : DEFAULT_KDS_STATIONS,
                            });
                          }
                        }}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-4 py-2.5 text-xs font-bold text-white min-h-[44px]"
                      >
                        <ExternalLink className="w-4 h-4" />
                        <span>Buka Kitchen Display</span>
                      </a>

                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(kdsUrl);
                            setCopiedKdsLink(true);
                            notify('Link Kitchen Display disalin.', 'success');
                            setTimeout(() => setCopiedKdsLink(false), 2500);
                          } catch {
                            notify('Gagal menyalin link KDS.', 'error');
                          }
                        }}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 hover:border-[#1d5bd6] px-4 py-2.5 text-xs font-bold text-slate-700 min-h-[44px]"
                      >
                        {copiedKdsLink ? (
                          <Check className="w-4 h-4 text-emerald-600" />
                        ) : (
                          <Copy className="w-4 h-4 text-[#1d5bd6]" />
                        )}
                        <span>{copiedKdsLink ? 'Link Tersalin' : 'Salin Link'}</span>
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        )}

        {/* TAB 5: GOOGLE SHEETS & BACKUP */}
        {activeTab === 'integrations' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Google Cloud Sync (Firebase) Card */}
            <div className="lg:col-span-12 bg-white/95 rounded-2xl border border-blue-200/70 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-blue-200/50 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-200 text-[#1d5bd6] flex items-center justify-center shrink-0">
                    <Cloud className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Google Cloud Sync (Firebase)
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Simpan &amp; sinkronkan penjualan, stok, dan pengaturan secara real-time dengan link Back Office terpisah.
                    </p>
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold shrink-0 ${
                    !firebaseUser
                      ? 'bg-slate-100 text-slate-600'
                      : cloudSyncStatus === 'synced'
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : cloudSyncStatus === 'error'
                      ? 'bg-red-50 text-red-700 border border-red-200'
                      : 'bg-amber-50 text-amber-700 border border-amber-200'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      !firebaseUser
                        ? 'bg-slate-400'
                        : cloudSyncStatus === 'synced'
                        ? 'bg-emerald-500'
                        : cloudSyncStatus === 'error'
                        ? 'bg-red-500'
                        : 'bg-amber-500 animate-pulse'
                    }`}
                  />
                  {!firebaseUser
                    ? 'Belum Terhubung'
                    : cloudSyncStatus === 'synced'
                    ? 'Tersinkronisasi'
                    : cloudSyncStatus === 'syncing'
                    ? 'Menyinkronkan...'
                    : cloudSyncStatus === 'connecting'
                    ? 'Menghubungkan...'
                    : 'Sync Bermasalah'}
                </span>
              </div>

              {cloudSyncError && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-red-700">
                  {cloudSyncError}
                </div>
              )}

              {(() => {
                const canSeeBackOfficeLink =
                  currentUser?.role === 'owner'
                    ? currentUser?.permissions?.canViewBackOfficeLink !== false
                    : Boolean(currentUser?.permissions?.canViewBackOfficeLink);
                return (
                  <div
                    className={`grid grid-cols-1 gap-4 items-center ${
                      canSeeBackOfficeLink ? 'md:grid-cols-2' : ''
                    }`}
                  >
                    <div className="space-y-2 text-xs text-slate-600">
                      {firebaseUser ? (
                        <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/80 p-3 space-y-1">
                          <p className="font-bold text-emerald-900 truncate">
                            Akun Google: {firebaseUser.email}
                          </p>
                          <p className="text-[11px] text-emerald-700">
                            {cloudLastSyncedAt
                              ? `Sinkron terakhir: ${new Date(cloudLastSyncedAt).toLocaleString('id-ID')}`
                              : 'Menunggu sinkronisasi pertama...'}
                          </p>
                        </div>
                      ) : (
                        <p className="leading-relaxed">
                          Hubungkan perangkat kasir ini ke <strong>Akun Google</strong> agar Owner dapat
                          memantau penjualan dari jauh lewat halaman Back Office terpisah.
                        </p>
                      )}

                      <div className="flex flex-wrap gap-2 pt-1">
                        {!firebaseUser ? (
                          <button
                            type="button"
                            onClick={() => void signInCloudGoogle()}
                            className="inline-flex items-center gap-2 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-4 py-2.5 text-xs font-bold shadow-xs transition min-h-[40px]"
                          >
                            <LogIn className="w-4 h-4" />
                            <span>Masuk dengan Akun Google</span>
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => void syncNowToCloud()}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-3.5 py-2 text-xs font-bold transition min-h-[38px]"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              <span>Sinkronkan Sekarang</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void signOutCloudGoogle()}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 px-3.5 py-2 text-xs font-bold transition min-h-[38px]"
                            >
                              <LogOut className="w-3.5 h-3.5" />
                              <span>Lepas Akun</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {canSeeBackOfficeLink && (
                      <div className="rounded-xl bg-slate-50 border border-blue-200/60 p-3.5 space-y-2">
                        <p className="text-[11px] font-bold text-slate-700">
                          Link Khusus Back Office (Untuk Owner)
                        </p>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            readOnly
                            value={
                              typeof window !== 'undefined'
                                ? `${window.location.origin}/backoffice`
                                : '/backoffice'
                            }
                            className="flex-1 min-w-0 rounded-lg border border-blue-200/70 bg-white px-2.5 py-2 text-[11px] font-mono-num text-slate-700"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const url = `${window.location.origin}/backoffice`;
                              navigator.clipboard?.writeText(url).catch(() => {});
                              notify('Link Back Office disalin.', 'success');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-white hover:bg-blue-50 border border-blue-200 px-2.5 py-2 text-[11px] font-bold text-[#1d5bd6] shrink-0"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>Salin</span>
                          </button>
                        </div>
                        <p className="text-[10px] text-slate-500">
                          Back Office sudah dipisahkan dari layar kasir agar lebih aman. Buka link di atas dan login dengan Akun Google yang sama.
                        </p>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Google Sheets Integration Card */}
            <div className="lg:col-span-7 bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-blue-200/50 pb-3">
                <div className="flex items-center gap-2">
                  <Database className="w-5 h-5 text-[#1d5bd6]" />
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Google Apps Script &amp; Google Sheets
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Sinkronisasi otomatis transaksi, shift, dan pengeluaran ke Google Sheets.
                    </p>
                  </div>
                </div>
                <span className="text-xs font-mono-num font-semibold text-slate-500 bg-white/90 px-2.5 py-1 rounded-lg">
                  Antrean: {pendingSyncCount}
                </span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  URL Google Apps Script Web App
                </label>
                <input
                  type="url"
                  value={form.gasWebhookUrl}
                  onChange={(e) => setForm((f) => ({ ...f, gasWebhookUrl: e.target.value }))}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3.5 py-2.5 text-xs sm:text-sm font-mono-num focus:border-[#1d5bd6] focus:outline-none min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Email Notifikasi / Owner Outlet
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    value={form.authEmail}
                    onChange={(e) => setForm((f) => ({ ...f, authEmail: e.target.value }))}
                    placeholder="arie.lunapos@gmail.com"
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white pl-10 pr-3.5 py-2.5 text-sm focus:border-[#1d5bd6] focus:outline-none min-h-[44px]"
                  />
                </div>
              </div>

              <label className="flex items-center justify-between rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 px-3.5 py-3 cursor-pointer">
                <div>
                  <p className="text-xs font-bold text-slate-900">Auto-Sync Otomatis</p>
                  <p className="text-[11px] text-slate-500">
                    Kirim data ke Google Sheets setiap transaksi, shift, pengeluaran, &amp; update
                    menu
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={form.autoSync}
                  onChange={(e) => setForm((f) => ({ ...f, autoSync: e.target.checked }))}
                  className="w-5 h-5 accent-[#1d5bd6]"
                />
              </label>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={testingGas}
                  onClick={handleTestGAS}
                  className="flex-1 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 hover:border-[#1d5bd6] py-2.5 px-3 text-xs font-bold text-slate-700 inline-flex items-center justify-center gap-1.5 min-h-[44px] disabled:opacity-50"
                >
                  <Wifi className="w-4 h-4 text-[#1d5bd6]" />
                  <span>{testingGas ? 'Menguji...' : 'Test Koneksi'}</span>
                </button>

                <button
                  type="button"
                  disabled={syncingGas}
                  onClick={handleSyncNow}
                  className="flex-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 py-2.5 px-3 text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 min-h-[44px] disabled:opacity-50"
                >
                  <RefreshCw className={`w-4 h-4 ${syncingGas ? 'animate-spin' : ''}`} />
                  <span>{syncingGas ? 'Menyinkron...' : 'Sync Sekarang'}</span>
                </button>
              </div>

              {state.settings.lastSyncedAt && (
                <p className="text-[11px] text-slate-500 font-mono-num">
                  Sinkronisasi terakhir: {formatDateTime(state.settings.lastSyncedAt)}
                </p>
              )}

              {/* Collapsible Code.gs Viewer */}
              <div className="pt-2 border-t border-blue-200/50">
                <button
                  type="button"
                  onClick={() => setShowScript((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1d5bd6] hover:underline"
                >
                  <Code2 className="w-4 h-4" />
                  <span>
                    {showScript ? 'Sembunyikan Template Code.gs' : 'Lihat & Salin Script Code.gs'}
                  </span>
                </button>

                {showScript && (
                  <div className="mt-3 space-y-2">
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={handleCopyScript}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 text-white px-3 py-1.5 text-xs font-semibold"
                      >
                        {copiedScript ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedScript ? 'Tersalin' : 'Salin Code.gs'}</span>
                      </button>
                    </div>
                    <pre className="rounded-xl bg-slate-900 text-slate-100 p-3 text-[11px] font-mono-num overflow-x-auto max-h-64 pos-scroll">
                      {GOOGLE_APPS_SCRIPT_TEMPLATE}
                    </pre>
                  </div>
                )}
              </div>
            </div>

            {/* Backup & Reset Data Card */}
            <div className="lg:col-span-5 bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
              <div className="flex items-start gap-2.5 border-b border-blue-200/50 pb-3">
                <Settings className="w-5 h-5 text-[#1d5bd6] mt-0.5 shrink-0" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Backup &amp; Pemulihan Data Lokal
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Semua transaksi, produk, shift, dan COA tersimpan otomatis di browser perangkat
                    ini (`localStorage`).
                  </p>
                </div>
              </div>

              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={handleDownloadBackup}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 hover:border-[#1d5bd6] px-4 py-2.5 text-xs font-bold text-slate-700 min-h-[44px]"
                >
                  <Download className="w-4 h-4 text-[#1d5bd6]" />
                  <span>Export Data Backup (JSON)</span>
                </button>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleImportFile}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 hover:border-[#1d5bd6] px-4 py-2.5 text-xs font-bold text-slate-700 min-h-[44px]"
                >
                  <Upload className="w-4 h-4 text-emerald-600" />
                  <span>Import / Pulihkan Backup (JSON)</span>
                </button>

                <div className="pt-2 border-t border-blue-200/50">
                  {!confirmReset ? (
                    <button
                      type="button"
                      onClick={() => setConfirmReset(true)}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-red-200 hover:bg-red-50 px-4 py-2.5 text-xs font-bold text-red-600 min-h-[44px]"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>Reset Aplikasi (Kosongkan Semua Data)</span>
                    </button>
                  ) : (
                    <div className="flex items-center justify-between gap-2 rounded-xl bg-red-50 border border-red-200 px-3 py-2.5">
                      <span className="text-xs font-semibold text-red-700">
                        Yakin hapus semua menu, transaksi &amp; akun?
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            resetDemoData();
                            setConfirmReset(false);
                          }}
                          className="rounded-lg bg-red-600 text-white px-3 py-1.5 text-xs font-bold"
                        >
                          Ya, Reset
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmReset(false)}
                          className="rounded-lg bg-white/70 border border-white/85 ring-1 ring-blue-200/40 px-3 py-1.5 text-xs font-semibold text-slate-700"
                        >
                          Batal
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="pt-3 border-t border-blue-200/50 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span className="font-semibold">Versi Aplikasi</span>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-slate-700 font-mono-num">Version {APP_VERSION}</span>
                  <button
                    type="button"
                    onClick={triggerManualUpdateCheck}
                    className="rounded-lg border border-blue-200/80 bg-white hover:bg-blue-50 hover:border-[#1d5bd6] px-2.5 py-1 text-[11px] font-bold text-[#1d5bd6] transition-colors"
                  >
                    Cek Update
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
          </div>
        </div>
      </form>
    </div>
  );
};
