import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Armchair,
  ArrowRightLeft,
  Camera,
  Clock,
  Coffee,
  Gift,
  Heart,
  Layers,
  Minus,
  Plus,
  ScanBarcode,
  Search,
  Star,
  Tag,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { PrintUnit, Product, PromoRule, TableItem } from '../types/pos';
import { decodeBarcodeFromCanvas, useBarcodeScanner } from '../utils/barcodeScanner';
import { getBusinessFeatures } from '../utils/businessMode';
import { formatRupiah } from '../utils/format';
import {
  getDisplayPriceForProduct,
  getUnitBaseSellPrice,
  getVariantSellPrice,
  resolvePriceCategoryForOrderType,
  resolveWholesaleTierPrice,
} from '../utils/pricing';
import {
  calculatePrintAreaM2,
  formatAreaNumber,
  formatStockWithUnit,
  getDisplayProductStock,
} from '../utils/printing';
import { getProductCardPatternDataUri } from '../utils/productPattern';
import {
  formatMultiUnitStock,
  isProductTrackedStock,
  isProductUsingBundle,
  isProductVisibleInPOS,
} from '../utils/stock';
import { getTableTimerMetrics } from '../utils/tableTimer';
import { PrintOrderItemModal } from './PrintOrderItemModal';
import { PercetakanLogoMark } from './PercetakanLogoMark';
import { TableTimerModal } from './TableTimerModal';


const EzVariantBadgeIcon: React.FC = () => (
  <svg
    viewBox="0 0 20 20"
    fill="none"
    className="w-4 h-4 text-[#1d5bd6]"
    aria-hidden="true"
  >
    <rect x="2.5" y="4" width="9" height="12" rx="2.2" fill="currentColor" />
    <path
      d="M13.5 6.2H15.3C16.5 6.2 17.5 7.2 17.5 8.4V11.6C17.5 12.8 16.5 13.8 15.3 13.8H13.5"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    />
    <circle cx="7" cy="10" r="1.6" fill="white" />
  </svg>
);

const EzModifierBadgeIcon: React.FC = () => (
  <svg
    viewBox="0 0 20 20"
    fill="none"
    className="w-4 h-4 text-slate-800"
    aria-hidden="true"
  >
    <path
      d="M3.5 6.5H12.5M3.5 13.5H9.5"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    />
    <circle cx="7" cy="6.5" r="2" fill="white" stroke="currentColor" strokeWidth="1.8" />
    <path
      d="M14.5 10.5V16.5M11.5 13.5H17.5"
      stroke="#1d5bd6"
      strokeWidth="2.2"
      strokeLinecap="round"
    />
  </svg>
);

const EzCategoryGridIcon: React.FC<{ className?: string }> = ({
  className = 'text-slate-900',
}) => (
  <svg
    viewBox="0 0 18 18"
    fill="currentColor"
    className={`w-4 h-4 shrink-0 ${className}`}
    aria-hidden="true"
  >
    <rect x="1" y="1" width="4.2" height="4.2" rx="1" />
    <rect x="6.9" y="1" width="4.2" height="4.2" rx="1" />
    <rect x="12.8" y="1" width="4.2" height="4.2" rx="1" />
    <rect x="1" y="6.9" width="4.2" height="4.2" rx="1" />
    <rect x="6.9" y="6.9" width="4.2" height="4.2" rx="1" />
    <rect x="12.8" y="6.9" width="4.2" height="4.2" rx="1" />
    <rect x="1" y="12.8" width="4.2" height="4.2" rx="1" />
    <rect x="6.9" y="12.8" width="4.2" height="4.2" rx="1" />
    <rect x="12.8" y="12.8" width="4.2" height="4.2" rx="1" />
  </svg>
);

export const POSCatalog: React.FC = () => {
  const {
    state,
    draft,
    currentUser,
    addToCart,
    addCustomProductToCart,
    setDraftMeta,
    loadOrderToDraft,
    moveTableOrder,
    setActiveNav,
    setRequestedBackOfficeTab,
    setRequestedSettingsTab,
    loadPercetakanSampleProducts,
    separateNonPercetakanProducts,
    notify,
  } = usePOS();
  const activeEmployees = useMemo(
    () => state.employees.filter((e) => e.active),
    [state.employees]
  );
  const { businessType, tablesEnabled, isPercetakan } = getBusinessFeatures(state.settings);
  const tableTimerEnabled = tablesEnabled && Boolean(state.settings.enableTableTimer);
  const hideOrderTotal = Boolean(currentUser?.permissions?.hideOrderTotal);
  const configuredInitialView: 'products' | 'tables' | 'categories' =
    state.settings.posInitialView === 'tables' && !tablesEnabled
      ? 'products'
      : state.settings.posInitialView || 'products';

  const [catalogViewMode, setCatalogViewMode] = useState<'products' | 'tables' | 'categories'>(
    () => (draft.items.length > 0 || draft.editingOrderId ? 'products' : configuredInitialView)
  );
  const [tableAreaFilter, setTableAreaFilter] = useState<string>('Semua');
  const [movingFromTableId, setMovingFromTableId] = useState<string | null>(null);
  const [timerModalTable, setTimerModalTable] = useState<TableItem | null>(null);
  const [timerNowMs, setTimerNowMs] = useState(() => Date.now());
  const [search, setSearch] = useState('');
  const [showSearchInput, setShowSearchInput] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('Semua Menu');

  useEffect(() => {
    if (!tableTimerEnabled || catalogViewMode !== 'tables') return;
    setTimerNowMs(Date.now());
    const id = window.setInterval(() => setTimerNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [tableTimerEnabled, catalogViewMode]);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const sppScanner = useBarcodeScanner();
  const prevDraftLenRef = useRef<number>(draft.items.length);

  useEffect(() => {
    if (showSearchInput) {
      searchInputRef.current?.focus();
    }
  }, [showSearchInput]);

  // Sync if initial view setting changes
  useEffect(() => {
    if (draft.items.length === 0 && !draft.editingOrderId) {
      setCatalogViewMode(configuredInitialView);
    }
  }, [configuredInitialView]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reset back to configured initial view after an order completes/saves/clears
  useEffect(() => {
    const prevLen = prevDraftLenRef.current;
    prevDraftLenRef.current = draft.items.length;
    if (prevLen > 0 && draft.items.length === 0 && !draft.editingOrderId) {
      setCatalogViewMode(configuredInitialView);
      if (configuredInitialView === 'categories' || configuredInitialView === 'tables') {
        setSelectedCategory('Semua Menu');
      }
    }
  }, [draft.items.length, draft.editingOrderId, configuredInitialView]);

  const canManageMenu =
    currentUser?.role === 'owner' ||
    Boolean(currentUser?.permissions.canAccessBackOffice) ||
    Boolean(currentUser?.permissions.canManageProducts);

  const activePromos = useMemo(
    () => state.promos.filter((p) => p.active),
    [state.promos]
  );

  const hasExplicitPromoProducts = useMemo(
    () =>
      state.products.some(
        (p) => isProductVisibleInPOS(p) && p.category.trim().toLowerCase() === 'promo'
      ),
    [state.products]
  );

  const showPromoCategoryTab = activePromos.length > 0 || hasExplicitPromoProducts;

  const productPromoMap = useMemo(() => {
    const map = new Map<string, PromoRule[]>();
    if (activePromos.length === 0) return map;
    for (const p of state.products) {
      if (!isProductVisibleInPOS(p)) continue;
      const matched = activePromos.filter((prm) => {
        if (prm.targetProductId) return prm.targetProductId === p.id;
        if (prm.targetCategory) {
          return p.category.trim().toLowerCase() === prm.targetCategory.trim().toLowerCase();
        }
        return true;
      });
      if (matched.length > 0) {
        map.set(p.id, matched);
      }
    }
    return map;
  }, [activePromos, state.products]);

  const freeGiftProductIds = useMemo(() => {
    const set = new Set<string>();
    for (const prm of activePromos) {
      if (prm.type === 'buy_x_get_y' && prm.freeProductId) {
        set.add(prm.freeProductId);
      }
    }
    return set;
  }, [activePromos]);

  const regularCategories = useMemo(
    () =>
      Array.from(
        new Set(
          state.products
            .filter((p) => isProductVisibleInPOS(p))
            .map((p) => p.category.trim())
            .filter((c) => Boolean(c) && (!showPromoCategoryTab || c.toLowerCase() !== 'promo'))
        )
      ),
    [state.products, showPromoCategoryTab]
  );

  const dynamicCategories = useMemo(() => {
    const hasBundles = state.products.some(
      (p) => isProductVisibleInPOS(p) && isProductUsingBundle(p)
    );
    const specials = [
      'Semua Menu',
      ...(showPromoCategoryTab ? ['Promo'] : []),
      'Favorit',
      ...(hasBundles ? ['Combo Set'] : []),
    ];
    return [...specials, ...regularCategories];
  }, [state.products, showPromoCategoryTab, regularCategories]);

  const specialCategoryKeys = ['Semua Menu', 'Promo', 'Favorit', 'Combo Set'];
  const activeCategory =
    dynamicCategories.includes(selectedCategory) || specialCategoryKeys.includes(selectedCategory)
      ? selectedCategory
      : 'Semua Menu';

  const categoryCounts = useMemo(() => {
    const visibleProducts = state.products.filter((p) => isProductVisibleInPOS(p));
    const counts = new Map<string, number>();
    counts.set('Semua Menu', visibleProducts.length);
    counts.set(
      'Promo',
      visibleProducts.filter(
        (p) => productPromoMap.has(p.id) || p.category.trim().toLowerCase() === 'promo'
      ).length
    );
    counts.set(
      'Favorit',
      visibleProducts.filter((p) => p.favorite).length
    );
    counts.set(
      'Combo Set',
      visibleProducts.filter((p) => isProductUsingBundle(p)).length
    );
    for (const p of visibleProducts) {
      const cat = p.category.trim();
      if (!cat) continue;
      if (showPromoCategoryTab && cat.toLowerCase() === 'promo') continue;
      counts.set(cat, (counts.get(cat) || 0) + 1);
    }
    return counts;
  }, [state.products, showPromoCategoryTab, productPromoMap]);

  // Variant & Modifier modal state
  const [variantProduct, setVariantProduct] = useState<Product | null>(null);
  const [printCalcProduct, setPrintCalcProduct] = useState<Product | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState<string>('');
  const [selectedUnitId, setSelectedUnitId] = useState<string>('');
  const [selectedModifierCounts, setSelectedModifierCounts] = useState<Record<string, number>>({});
  const [variantNote, setVariantNote] = useState('');
  const [variantQty, setVariantQty] = useState<number>(1);
  const [variantQtyInput, setVariantQtyInput] = useState<string>('1');
  const [variantEmployeeId, setVariantEmployeeId] = useState<string>('');

  // Custom product modal state
  const [showCustomModal, setShowCustomModal] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customPrice, setCustomPrice] = useState('');
  const [customQty, setCustomQty] = useState('1');
  const [customNote, setCustomNote] = useState('');
  const [customUseArea, setCustomUseArea] = useState(false);
  const [customLength, setCustomLength] = useState('1');
  const [customWidth, setCustomWidth] = useState('1');
  const [customUnit, setCustomUnit] = useState<PrintUnit>('m');

  // Camera barcode scanner modal state
  const [showCameraScanner, setShowCameraScanner] = useState(false);
  const [cameraContinuous, setCameraContinuous] = useState(false);
  const [cameraStatusMsg, setCameraStatusMsg] = useState('Mengarahkan kamera ke barcode produk...');
  const [cameraError, setCameraError] = useState('');
  const [lastCameraCode, setLastCameraCode] = useState('');
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cameraFileInputRef = useRef<HTMLInputElement | null>(null);
  const lastCameraDecodeRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.products.filter((p) => {
      if (!isProductVisibleInPOS(p)) return false;
      if (activeCategory === 'Promo') {
        if (!productPromoMap.has(p.id) && p.category.trim().toLowerCase() !== 'promo') {
          return false;
        }
      } else if (activeCategory === 'Favorit') {
        if (!p.favorite) return false;
      } else if (activeCategory === 'Combo Set') {
        if (!isProductUsingBundle(p)) return false;
      } else if (activeCategory !== 'Semua Menu' && p.category.trim() !== activeCategory) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [state.products, activeCategory, search, productPromoMap]);

  const nonPercetakanCount = useMemo(() => {
    if (!isPercetakan) return 0;
    return state.products.filter((p) => {
      const looksLikePrint =
        p.businessType === 'percetakan' ||
        Boolean(p.printPricingMode) ||
        p.unit === 'm²' ||
        p.variants?.some((v) => typeof v.stock === 'number');
      return !looksLikePrint;
    }).length;
  }, [isPercetakan, state.products]);

  const handleProductTap = (p: Product) => {
    if (!p.available) {
      notify(
        isPercetakan
          ? `Produk "${p.name}" sedang nonaktif/kosong.`
          : `Menu "${p.name}" sedang habis/nonaktif.`,
        'error'
      );
      return;
    }
    if (
      isPercetakan &&
      (p.printPricingMode === 'area' ||
        p.printPricingMode === 'tiered' ||
        (p.variants && p.variants.length > 0) ||
        (p.modifiers && p.modifiers.length > 0))
    ) {
      setPrintCalcProduct(p);
      return;
    }
    const hasVariants = Boolean(p.variants && p.variants.length > 0);
    const hasModifiers = Boolean(p.modifiers && p.modifiers.length > 0);
    const hasMultiUnits = Boolean(p.multiUnits && p.multiUnits.length > 0);
    if (hasVariants || hasModifiers || hasMultiUnits) {
      setVariantProduct(p);
      setSelectedVariantId(p.variants?.[0]?.id || '');
      setSelectedUnitId('');
      setSelectedModifierCounts({});
      setVariantNote('');
      setVariantQty(1);
      setVariantQtyInput('1');
      setVariantEmployeeId(draft.defaultCommissionEmployeeId || '');
    } else {
      addToCart(p);
    }
  };

  const handleConfirmVariant = () => {
    if (!variantProduct) return;
    const hasMods = (variantProduct.modifiers?.length || 0) > 0;
    const isModRequired = Boolean(variantProduct.modifierRequired);
    const modMax =
      variantProduct.modifierMax && variantProduct.modifierMax > 0
        ? variantProduct.modifierMax
        : 0;
    const totalSelectedMods = Object.values(selectedModifierCounts).reduce((s, q) => s + q, 0);
    if (hasMods && isModRequired && totalSelectedMods === 0) {
      notify('Wajib memilih minimal 1 modifier untuk produk ini.', 'error');
      return;
    }
    if (hasMods && modMax > 0 && totalSelectedMods > modMax) {
      notify(`Maksimal pilih ${modMax} modifier untuk produk ini.`, 'error');
      return;
    }
    const v = variantProduct.variants?.find((x) => x.id === selectedVariantId);
    const chosenMods = (variantProduct.modifiers || [])
      .filter((m) => (selectedModifierCounts[m.id] || 0) > 0)
      .map((m) => {
        const count = selectedModifierCounts[m.id] || 1;
        return {
          id: m.id,
          name: m.name,
          price: m.price,
          ...(count > 1 ? { qty: count } : {}),
        };
      });
    const finalQty = Math.max(1, Number(variantQtyInput) || variantQty || 1);
    const chosenUnit = selectedUnitId
      ? variantProduct.multiUnits?.find((u) => u.id === selectedUnitId)
      : undefined;
    addToCart(
      variantProduct,
      v?.name,
      v?.priceDelta || 0,
      variantNote.trim(),
      chosenMods,
      finalQty,
      variantEmployeeId || undefined,
      undefined,
      chosenUnit
    );
    setVariantProduct(null);
  };

  const handleCameraDetectedCode = useCallback(
    (code: string) => {
      const clean = code.trim();
      if (!clean) return;
      const now = Date.now();
      if (
        lastCameraDecodeRef.current.code === clean &&
        now - lastCameraDecodeRef.current.at < 1500
      ) {
        return;
      }
      lastCameraDecodeRef.current = { code: clean, at: now };
      setLastCameraCode(clean);

      const found = state.products.find(
        (p) => isProductVisibleInPOS(p) && p.sku.trim().toLowerCase() === clean.toLowerCase()
      );
      if (!found) {
        setCameraStatusMsg(`Kode "${clean}" terbaca, namun belum ada menu dengan SKU tersebut.`);
        notify(`Barcode "${clean}" tidak ditemukan di daftar menu.`, 'error');
        return;
      }
      if (!found.available) {
        setCameraStatusMsg(`Menu "${found.name}" sedang habis/nonaktif.`);
        notify(`Menu "${found.name}" sedang habis/nonaktif.`, 'error');
        return;
      }
      const defaultVar = found.variants?.[0];
      addToCart(found, defaultVar?.name, defaultVar?.priceDelta || 0, '', undefined, 1);
      setCameraStatusMsg(`Ditambahkan: ${found.name} (${clean})`);
      notify(`Scan Kamera: ${found.name} masuk ke pesanan.`, 'success');
      if (!cameraContinuous) {
        setShowCameraScanner(false);
      }
    },
    [state.products, addToCart, notify, cameraContinuous]
  );

  const cameraDetectRef = useRef(handleCameraDetectedCode);
  cameraDetectRef.current = handleCameraDetectedCode;

  useEffect(() => {
    if (!showCameraScanner) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let decoding = false;

    const startCamera = async () => {
      setCameraError('');
      setCameraStatusMsg('Mengaktifkan kamera barcode...');
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('Kamera tidak didukung browser ini. Gunakan Upload Foto Barcode di bawah.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const vid = cameraVideoRef.current;
        if (vid) {
          vid.srcObject = stream;
          await vid.play().catch(() => undefined);
          setCameraStatusMsg('Arahkan kamera ke barcode atau QR produk...');
        }

        const scanFrame = async () => {
          if (cancelled) return;
          const v = cameraVideoRef.current;
          const c = cameraCanvasRef.current;
          if (v && c && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0 && !decoding) {
            decoding = true;
            try {
              const targetW = Math.min(720, v.videoWidth);
              const targetH = Math.round((v.videoHeight / v.videoWidth) * targetW);
              if (c.width !== targetW || c.height !== targetH) {
                c.width = targetW;
                c.height = targetH;
              }
              const ctx = c.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(v, 0, 0, targetW, targetH);
                const code = await decodeBarcodeFromCanvas(c);
                if (code && !cancelled) {
                  cameraDetectRef.current(code);
                }
              }
            } finally {
              decoding = false;
            }
          }
          if (!cancelled) {
            timerId = setTimeout(scanFrame, 140);
          }
        };
        timerId = setTimeout(scanFrame, 250);
      } catch {
        if (!cancelled) {
          setCameraError(
            'Izin kamera ditolak atau tidak tersedia. Gunakan tombol Upload Foto Barcode di bawah.'
          );
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [showCameraScanner]);

  const handleCameraPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = async () => {
        try {
          const c = cameraCanvasRef.current || document.createElement('canvas');
          const maxDim = 1000;
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          c.width = Math.max(1, Math.round(img.width * scale));
          c.height = Math.max(1, Math.round(img.height * scale));
          const ctx = c.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(img, 0, 0, c.width, c.height);
            const code = await decodeBarcodeFromCanvas(c);
            if (code) {
              handleCameraDetectedCode(code);
            } else {
              notify('Barcode tidak terbaca dari foto ini. Coba foto lebih jelas/dekat.', 'error');
            }
          }
        } finally {
          URL.revokeObjectURL(url);
        }
      };
      img.src = url;
    } catch {
      notify('Gagal membaca gambar barcode.', 'error');
    }
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && search.trim()) {
      e.preventDefault();
      if (state.settings.scannerHidEnabled === false) return;
      const q = search.trim().toLowerCase();
      const exactInScope = filteredProducts.find(
        (p) => p.sku.trim().toLowerCase() === q
      );
      if (exactInScope) {
        handleProductTap(exactInScope);
        setSearch('');
        return;
      }
      if (activeCategory !== 'Semua Menu') {
        const inOtherCategory = state.products.find(
          (p) => isProductVisibleInPOS(p) && p.sku.trim().toLowerCase() === q
        );
        if (inOtherCategory) {
          notify(
            `Produk "${inOtherCategory.name}" ada di kategori "${inOtherCategory.category}". Pindah ke "Semua Menu" untuk scan semua kategori.`,
            'info'
          );
          return;
        }
      }
      if (filteredProducts.length === 1) {
        handleProductTap(filteredProducts[0]);
        setSearch('');
      } else {
        notify(`Menu/SKU "${search.trim()}" tidak ditemukan di kategori ${activeCategory}.`, 'error');
      }
    }
  };

  const handleAddCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const priceNum = Number(customPrice.replace(/\D/g, '')) || 0;
    const qtyNum = Math.max(1, Number(customQty) || 1);
    if (!customName.trim() || priceNum <= 0) {
      notify('Isi nama produk dan harga valid.', 'error');
      return;
    }
    if (isPercetakan && customUseArea) {
      const lenNum = Math.max(0, Number(String(customLength).replace(',', '.')) || 0);
      const widNum = Math.max(0, Number(String(customWidth).replace(',', '.')) || 0);
      if (lenNum <= 0 || widNum <= 0) {
        notify('Masukkan Panjang (P) dan Lebar (L) yang valid.', 'error');
        return;
      }
      const areaRes = calculatePrintAreaM2(lenNum, widNum, customUnit, 0);
      const unitTotal = Math.round(areaRes.billedAreaM2 * priceNum);
      addCustomProductToCart(customName, unitTotal, qtyNum, customNote, {
        printLength: lenNum,
        printWidth: widNum,
        printUnit: customUnit,
        printAreaM2: areaRes.billedAreaM2,
        printPricePerM2: priceNum,
      });
    } else {
      addCustomProductToCart(customName, priceNum, qtyNum, customNote);
    }
    setCustomName('');
    setCustomPrice('');
    setCustomQty('1');
    setCustomNote('');
    setCustomUseArea(false);
    setCustomLength('1');
    setCustomWidth('1');
    setCustomUnit('m');
    setShowCustomModal(false);
  };

  const searchPlaceholder =
    activeCategory === 'Semua Menu'
      ? isPercetakan
        ? 'Cari produk cetak, bahan, atau SKU...'
        : state.settings.scannerHidEnabled !== false
        ? 'Cari di Semua Menu atau klik & scan HID...'
        : 'Cari menu atau ketik kode SKU...'
      : `Cari di kategori ${activeCategory}...`;

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full bg-[#f4f7fb] bg-[radial-gradient(ellipse_at_top_left,_rgba(29,91,214,0.08),_transparent_55%),radial-gradient(ellipse_at_bottom_right,_rgba(56,189,248,0.09),_transparent_55%)]">
      {/* Top Bar: Category Grid Button (or Expanded Search) + Search Icon + Scan Icon + + Custom */}
      <div
        className={`px-3 sm:px-4 py-2 bg-white/90 flex items-center justify-between gap-2 shrink-0 ${
          catalogViewMode !== 'products' ? 'border-b border-blue-200/60' : ''
        }`}
      >
        {showSearchInput || search ? (
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(e) => {
                const val = e.target.value;
                setSearch(val);
                if (val.trim() && catalogViewMode !== 'products') {
                  setCatalogViewMode('products');
                }
              }}
              onKeyDown={handleSearchKeyDown}
              placeholder={searchPlaceholder}
              className="w-full rounded-xl border border-blue-200/70 bg-white/95 focus:bg-white pl-10 pr-16 py-2 text-sm text-slate-900 focus:border-[#1d5bd6] focus:outline-none min-h-[40px]"
            />
            <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
              {sppScanner.connected && (
                <span
                  className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700"
                  title="Scanner SPP terhubung — scan langsung masuk ke pesanan"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  SPP
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setShowSearchInput(false);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60"
                aria-label="Tutup pencarian"
                title="Tutup pencarian"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() =>
              setCatalogViewMode((m) => (m === 'categories' ? 'products' : 'categories'))
            }
            title="Lihat Tampilan per Kategori"
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm whitespace-nowrap shrink-0 transition-colors min-h-[40px] border ${
              catalogViewMode === 'categories'
                ? 'bg-gradient-to-r from-[#1d5bd6] to-[#1546ad] border-[#1d5bd6] text-white font-bold shadow-sm shadow-blue-600/20'
                : 'bg-white/90 border-blue-200/70 text-slate-800 font-bold hover:border-[#1d5bd6] hover:bg-white shadow-2xs'
            }`}
          >
            <EzCategoryGridIcon
              className={catalogViewMode === 'categories' ? 'text-white' : 'text-slate-900'}
            />
            <span>
              {activeCategory === 'Semua Menu'
                ? isPercetakan
                  ? 'Semua Produk'
                  : 'Semua'
                : activeCategory}
            </span>
            <span
              className={`font-mono-num font-semibold ${
                catalogViewMode === 'categories' ? 'text-blue-100' : 'text-slate-400'
              }`}
            >
              ({categoryCounts.get(activeCategory) ?? filteredProducts.length})
            </span>
          </button>
        )}

        <div className="flex items-center gap-2 shrink-0">
          {!(showSearchInput || search) && (
            <button
              type="button"
              onClick={() => setShowSearchInput(true)}
              className="w-10 h-10 rounded-xl border border-blue-200/70 bg-white/90 hover:bg-white hover:border-[#1d5bd6] text-slate-700 hover:text-[#1d5bd6] flex items-center justify-center shrink-0 shadow-2xs transition-colors relative"
              title={isPercetakan ? 'Cari produk cetak atau SKU' : 'Cari menu atau scan barcode'}
              aria-label={isPercetakan ? 'Cari produk cetak' : 'Cari menu'}
            >
              <Search className="w-4 h-4" />
              {sppScanner.connected && (
                <span className="w-2 h-2 rounded-full bg-emerald-500 absolute top-1.5 right-1.5" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowCameraScanner(true)}
            className="w-10 h-10 rounded-xl border border-blue-200/70 bg-white/90 hover:bg-white hover:border-[#1d5bd6] text-slate-700 hover:text-[#1d5bd6] flex items-center justify-center shrink-0 shadow-2xs transition-colors"
            title="Scan Barcode Produk via Kamera"
            aria-label="Scan Barcode Produk via Kamera"
          >
            <Camera className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setShowCustomModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#1d5bd6] to-[#1546ad] hover:from-[#1749b0] hover:to-[#113a91] text-white px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 transition-colors min-h-[40px] shadow-sm shadow-blue-600/20"
          >
            <Plus className="w-4 h-4" />
            <span>{isPercetakan ? 'Order Custom' : 'Custom'}</span>
          </button>
        </div>
      </div>

      {/* Horizontal Scrollable Category Pills (shown only in Product grid mode) */}
      {catalogViewMode === 'products' && (
        <div className="bg-white/90 border-b border-blue-100/80 px-3 sm:px-4 pb-3 pt-0.5 flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0">
          {dynamicCategories.map((cat) => {
            const isActive = activeCategory === cat;
            const isPromoTab = cat === 'Promo';
            const label =
              cat === 'Semua Menu'
                ? isPercetakan
                  ? 'Semua Produk'
                  : 'Semua Menu'
                : cat === 'Promo'
                ? 'Promo'
                : cat === 'Favorit'
                ? '★ Favorit'
                : cat === 'Combo Set'
                ? isPercetakan
                  ? 'Paket Cetak'
                  : 'Combo Set'
                : cat.toUpperCase();
            return (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  setSelectedCategory(cat);
                  setCatalogViewMode('products');
                }}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs whitespace-nowrap shrink-0 transition-colors min-h-[36px] ${
                  isActive
                    ? isPromoTab
                      ? 'bg-emerald-600 text-white font-bold shadow-sm shadow-emerald-600/20'
                      : 'bg-gradient-to-r from-[#1d5bd6] to-[#1546ad] text-white font-bold shadow-sm shadow-blue-600/20'
                    : isPromoTab
                    ? 'bg-emerald-50/85 border border-emerald-200/80 text-emerald-700 font-bold hover:border-emerald-400 hover:bg-emerald-50'
                    : 'bg-white/80 hover:bg-white border border-blue-200/65 text-slate-600 font-semibold hover:border-[#1d5bd6] hover:text-[#1d5bd6] shadow-2xs'
                }`}
              >
                {isPromoTab && <Tag className="w-3.5 h-3.5 shrink-0" />}
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Main Content Area: Tampilan Meja (Full Screen) / Tampilan Kategori / Tampilan Produk */}
      {catalogViewMode === 'tables' && tablesEnabled ? (
        (() => {
          const allAreas = Array.from(
            new Set([
              ...(state.tableAreas || []),
              ...state.tables.map((t) => t.area).filter(Boolean),
            ])
          );
          const areaTabs = ['Semua', ...allAreas];
          const activeArea = areaTabs.includes(tableAreaFilter) ? tableAreaFilter : 'Semua';
          const visibleTables = state.tables.filter(
            (t) => activeArea === 'Semua' || t.area === activeArea
          );
          const occupiedTotal = state.tables.filter((t) => t.status !== 'available').length;
          const emptyTotal = state.tables.length - occupiedTotal;

          return (
            <div className="fixed inset-0 z-50 bg-[#e9f1fc] bg-[radial-gradient(ellipse_at_top_left,_rgba(29,91,214,0.16),_transparent_52%),radial-gradient(ellipse_at_bottom_right,_rgba(14,165,233,0.16),_transparent_52%),radial-gradient(ellipse_at_top_right,_rgba(99,102,241,0.11),_transparent_46%)] flex flex-col overflow-hidden">
              {/* Top Fullscreen Bar (Glass) */}
              <div className="px-4 sm:px-6 py-3.5 bg-white/90 border-b border-blue-200/60 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-blue-50/90 border border-blue-200/60 text-[#1d5bd6] flex items-center justify-center shrink-0 shadow-2xs">
                    <Armchair className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">
                      {movingFromTableId ? 'Pilih Meja Tujuan (Kosong)' : 'Pilih atau Kelola Meja'}
                    </h3>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                      <span>
                        {movingFromTableId
                          ? 'Ketuk langsung kotak meja kosong untuk memindahkan bill.'
                          : 'Ketuk langsung kotak meja kosong untuk memilih, atau meja terisi untuk buka bill.'}
                      </span>
                      <span className="hidden sm:inline text-slate-300">·</span>
                      <span className="font-semibold text-emerald-700 font-mono-num">
                        {emptyTotal} Kosong
                      </span>
                      <span className="font-semibold text-[#1d5bd6] font-mono-num">
                        {occupiedTotal} Terisi
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setCatalogViewMode('products');
                    setMovingFromTableId(null);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200/70 bg-white/90 hover:bg-white hover:border-[#1d5bd6] px-3 py-2 text-xs font-bold text-slate-700 shadow-2xs transition-colors shrink-0"
                  aria-label="Tutup tampilan meja"
                >
                  <X className="w-4 h-4" />
                  <span className="hidden sm:inline">Tutup</span>
                </button>
              </div>

              {/* Split Body: Left Glass Table Area Selector + Right Fullscreen Glass Table Grid */}
              <div className="flex-1 flex min-h-0 overflow-hidden">
                {/* Left Table Area Sidebar (Glass) */}
                <aside className="w-36 sm:w-44 md:w-52 bg-white/88 border-r border-blue-200/60 flex flex-col shrink-0">
                  <div className="px-3.5 py-3 border-b border-blue-100/80">
                    <p className="text-sm sm:text-base font-extrabold tracking-tight text-slate-800">
                      Table Area
                    </p>
                  </div>
                  <div className="flex-1 overflow-y-auto pos-scroll p-2 sm:p-2.5 space-y-1.5">
                    {areaTabs.map((area) => {
                      const areaTables =
                        area === 'Semua'
                          ? state.tables
                          : state.tables.filter((t) => t.area === area);
                      const areaOccupied = areaTables.filter(
                        (t) => t.status !== 'available'
                      ).length;
                      const isActive = activeArea === area;
                      return (
                        <button
                          key={area}
                          type="button"
                          onClick={() => setTableAreaFilter(area)}
                          className={`w-full rounded-xl px-3 py-2.5 text-left transition-colors flex flex-col gap-0.5 ${
                            isActive
                              ? 'bg-gradient-to-r from-[#1d5bd6] to-[#1546ad] text-white shadow-md shadow-blue-600/20 border border-[#1d5bd6]'
                              : 'bg-white/85 hover:bg-white border border-blue-200/65 hover:border-[#1d5bd6] text-slate-800 shadow-2xs'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-sm font-extrabold leading-tight truncate">
                              {area}
                            </span>
                            <span
                              className={`text-[11px] font-mono-num font-bold px-1.5 py-0.5 rounded-md shrink-0 ${
                                isActive
                                  ? 'bg-white/20 text-white'
                                  : 'bg-white/90 text-slate-700 border border-blue-100'
                              }`}
                            >
                              {areaTables.length}
                            </span>
                          </div>
                          <span
                            className={`text-[10px] font-semibold font-mono-num ${
                              isActive
                                ? 'text-blue-100'
                                : areaOccupied > 0
                                ? 'text-[#1d5bd6]'
                                : 'text-slate-500'
                            }`}
                          >
                            {areaOccupied > 0
                              ? `${areaOccupied} terisi · ${areaTables.length - areaOccupied} kosong`
                              : `${areaTables.length} kosong`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </aside>

                {/* Right Table Grid + Bottom Glass Options Bar */}
                <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
                  <div className="flex-1 overflow-y-auto pos-scroll p-3 sm:p-4 lg:p-5">
                    {movingFromTableId && (
                      <div className="mb-3 rounded-xl border border-blue-200 bg-blue-50/90 px-3.5 py-2 flex items-center justify-between gap-3">
                        <p className="text-xs font-semibold text-blue-900">
                          Mode Pindah Meja: ketuk kotak meja kosong untuk memindahkan pesanan.
                        </p>
                        <button
                          type="button"
                          onClick={() => setMovingFromTableId(null)}
                          className="text-xs font-bold text-[#1d5bd6] hover:underline shrink-0"
                        >
                          Batal
                        </button>
                      </div>
                    )}

                    {visibleTables.length === 0 ? (
                      <div className="bg-white/90 rounded-2xl border border-blue-200/60 shadow-sm p-10 text-center space-y-3">
                        <Armchair className="w-10 h-10 text-slate-300 mx-auto" />
                        <div className="space-y-1">
                          <p className="text-sm font-bold text-slate-800">
                            Belum ada meja di area {activeArea}
                          </p>
                          <p className="text-xs text-slate-500">
                            Tambahkan meja pada area ini di Setting &rarr; Meja &amp; Area.
                          </p>
                        </div>
                        {state.tables.length === 0 && (
                          <div className="pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                setRequestedSettingsTab('tables');
                                setActiveNav('setting');
                              }}
                              className="rounded-xl bg-gradient-to-r from-[#1d5bd6] to-[#1546ad] hover:from-[#1749b0] hover:to-[#113a91] text-white px-4 py-2 text-xs font-bold shadow-sm transition"
                            >
                              Kelola Meja di Setting
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5 sm:gap-3">
                        {visibleTables.map((tbl) => {
                          const isCurrent = draft.tableId === tbl.id;
                          const isOccupied = tbl.status !== 'available';
                          const activeOrd = tbl.activeOrderId
                            ? state.orders.find((o) => o.id === tbl.activeOrderId)
                            : undefined;
                          const timerMetrics =
                            tableTimerEnabled && tbl.timer
                              ? getTableTimerMetrics(tbl.timer, timerNowMs)
                              : null;
                          const canClickCard = movingFromTableId
                            ? !isOccupied
                            : !isOccupied || Boolean(activeOrd);
                          const isBlueCard = isOccupied && !timerMetrics?.isExpired;

                          const handleCardAction = () => {
                            if (movingFromTableId) {
                              if (isOccupied) return;
                              const ok = moveTableOrder(movingFromTableId, tbl.id);
                              if (ok) {
                                setMovingFromTableId(null);
                              }
                              return;
                            }
                            if (isOccupied && activeOrd) {
                              loadOrderToDraft(activeOrd.id);
                              setCatalogViewMode('products');
                              return;
                            }
                            if (!isOccupied) {
                              setDraftMeta({ orderType: 'Dine In', tableId: tbl.id });
                              setCatalogViewMode('products');
                            }
                          };

                          return (
                            <div
                              key={tbl.id}
                              role={canClickCard ? 'button' : undefined}
                              tabIndex={canClickCard ? 0 : undefined}
                              onClick={canClickCard ? handleCardAction : undefined}
                              onKeyDown={
                                canClickCard
                                  ? (e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        handleCardAction();
                                      }
                                    }
                                  : undefined
                              }
                              className={`rounded-2xl border p-2.5 sm:p-3 flex flex-col justify-between gap-2 transition-colors ${
                                tableTimerEnabled ? 'min-h-[132px]' : 'min-h-[108px]'
                              } ${
                                canClickCard
                                  ? 'cursor-pointer active:scale-[0.98]'
                                  : 'opacity-60 cursor-not-allowed'
                              } ${
                                timerMetrics?.isExpired
                                  ? 'border-red-500 bg-red-600/95 text-white ring-2 ring-red-200 shadow-md'
                                  : isOccupied
                                  ? `border-[#1d5bd6] bg-gradient-to-br from-[#1d5bd6]/95 to-[#1546ad]/95 hover:from-[#1749b0] hover:to-[#113a91] text-white shadow-md shadow-blue-600/20 ${
                                      isCurrent ? 'ring-2 ring-blue-300 ring-offset-1' : ''
                                    }`
                                  : isCurrent
                                  ? 'border-[#1d5bd6] bg-blue-50/85 text-slate-900 ring-2 ring-[#1d5bd6]/30 shadow-sm'
                                  : 'border-blue-200/65 bg-white/90 hover:bg-white hover:border-[#1d5bd6] text-slate-900 shadow-sm hover:shadow-md'
                              }`}
                            >
                              <div className="min-w-0 space-y-1.5">
                                <div className="flex items-start justify-between gap-1">
                                  <span
                                    className={`text-base sm:text-lg font-extrabold leading-tight truncate ${
                                      isBlueCard || timerMetrics?.isExpired
                                        ? 'text-white'
                                        : 'text-slate-900'
                                    }`}
                                  >
                                    {tbl.name}
                                  </span>
                                  <span
                                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md shrink-0 leading-tight ${
                                      isBlueCard || timerMetrics?.isExpired
                                        ? 'bg-white/20 text-white'
                                        : isCurrent
                                        ? 'bg-[#1d5bd6] text-white'
                                        : 'bg-emerald-50 text-emerald-700'
                                    }`}
                                  >
                                    {movingFromTableId
                                      ? isOccupied
                                        ? 'Terisi'
                                        : 'Pindah'
                                      : isCurrent
                                      ? 'Dipilih'
                                      : isOccupied
                                      ? 'Terisi'
                                      : 'Kosong'}
                                  </span>
                                </div>

                                {timerMetrics && (
                                  <div
                                    className={`rounded-lg px-2 py-1 space-y-0.5 ${
                                      timerMetrics.isExpired
                                        ? 'bg-white/15 text-white'
                                        : isBlueCard
                                        ? 'bg-white/15 text-white'
                                        : timerMetrics.isWarning
                                        ? 'bg-amber-100/80 text-amber-900'
                                        : 'bg-blue-50 text-slate-900'
                                    }`}
                                  >
                                    <div className="flex items-center justify-between gap-1 text-[10px] font-bold">
                                      <span className="inline-flex items-center gap-1 uppercase truncate">
                                        <Clock className="w-2.5 h-2.5 shrink-0" />
                                        <span>{timerMetrics.statusLabel}</span>
                                      </span>
                                      <span className="font-mono-num font-extrabold">
                                        {timerMetrics.displayClock}
                                      </span>
                                    </div>
                                    {timerMetrics.estimatedCharge > 0 && (
                                      <p
                                        className={`text-[10px] font-bold font-mono-num ${
                                          isBlueCard || timerMetrics.isExpired
                                            ? 'text-blue-100'
                                            : 'text-[#1d5bd6]'
                                        }`}
                                      >
                                        Est. {formatRupiah(timerMetrics.estimatedCharge)}
                                      </p>
                                    )}
                                  </div>
                                )}

                                {activeOrd && (
                                  <div className="text-[11px] leading-tight space-y-0.5 min-w-0">
                                    <p
                                      className={`font-semibold truncate ${
                                        isBlueCard || timerMetrics?.isExpired
                                          ? 'text-blue-100'
                                          : 'text-slate-700'
                                      }`}
                                    >
                                      {activeOrd.customerName?.trim() || activeOrd.orderNumber}
                                    </p>
                                    {!hideOrderTotal && (
                                      <p
                                        className={`font-mono-num font-extrabold text-xs ${
                                          isBlueCard || timerMetrics?.isExpired
                                            ? 'text-white'
                                            : 'text-[#1d5bd6]'
                                        }`}
                                      >
                                        {formatRupiah(activeOrd.total)}
                                      </p>
                                    )}
                                  </div>
                                )}
                              </div>

                              {((isOccupied && activeOrd && !movingFromTableId) ||
                                (tableTimerEnabled && !movingFromTableId)) && (
                                <div
                                  className="flex items-center gap-1 pt-0.5"
                                  onClick={(e) => e.stopPropagation()}
                                  onKeyDown={(e) => e.stopPropagation()}
                                >
                                  {isOccupied && activeOrd && !movingFromTableId && (
                                    <button
                                      type="button"
                                      onClick={() => setMovingFromTableId(tbl.id)}
                                      className={`flex-1 min-w-0 inline-flex items-center justify-center gap-1 rounded-lg border py-1 px-1.5 text-[10px] font-bold transition-colors min-h-[28px] ${
                                        isBlueCard || timerMetrics?.isExpired
                                          ? 'border-white/30 bg-white/15 hover:bg-white/25 text-white'
                                          : 'border-slate-200 bg-slate-50/80 hover:bg-blue-50 text-slate-700'
                                      }`}
                                    >
                                      <ArrowRightLeft className="w-3 h-3 shrink-0" />
                                      <span className="truncate">Pindah</span>
                                    </button>
                                  )}

                                  {tableTimerEnabled && !movingFromTableId && (
                                    <button
                                      type="button"
                                      onClick={() => setTimerModalTable(tbl)}
                                      className={`flex-1 min-w-0 inline-flex items-center justify-center gap-1 rounded-lg border py-1 px-1.5 text-[10px] font-bold transition-colors min-h-[28px] ${
                                        isBlueCard || timerMetrics?.isExpired
                                          ? 'border-white/30 bg-white/15 hover:bg-white/25 text-white'
                                          : timerMetrics
                                          ? 'border-blue-200 bg-blue-50 text-[#1d5bd6]'
                                          : 'border-slate-200 bg-slate-50/80 hover:border-[#1d5bd6] hover:bg-blue-50 text-slate-700 hover:text-[#1d5bd6]'
                                      }`}
                                    >
                                      <Clock className="w-3 h-3 shrink-0" />
                                      <span className="truncate">
                                        {timerMetrics ? '+ Timer' : 'Timer'}
                                      </span>
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Bottom Table Options Bar (Glass) */}
                  <div className="border-t border-blue-200/60 bg-white/90 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2 shrink-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {movingFromTableId && (
                        <button
                          type="button"
                          onClick={() => setMovingFromTableId(null)}
                          className="rounded-xl border border-amber-300 bg-amber-50/90 hover:bg-amber-100 px-3.5 py-2 text-xs font-bold text-amber-800 transition-colors min-h-[38px]"
                        >
                          Batal Pindah Meja
                        </button>
                      )}
                      {draft.tableId && !movingFromTableId && (
                        <button
                          type="button"
                          onClick={() => {
                            setDraftMeta({ tableId: '' });
                            setCatalogViewMode('products');
                          }}
                          className="rounded-xl border border-blue-200/70 hover:border-[#1d5bd6] bg-white/90 hover:bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:text-[#1d5bd6] transition-colors min-h-[38px]"
                        >
                          Lepas Meja
                        </button>
                      )}
                      {!movingFromTableId && (
                        <button
                          type="button"
                          onClick={() => {
                            setDraftMeta({ orderType: 'Take Away', tableId: '' });
                            setCatalogViewMode('products');
                          }}
                          className="rounded-xl border border-blue-200/70 hover:border-[#1d5bd6] bg-white/90 hover:bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:text-[#1d5bd6] transition-colors min-h-[38px]"
                        >
                          Order Tanpa Meja / Take Away
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setCatalogViewMode('products');
                        setMovingFromTableId(null);
                      }}
                      className="rounded-xl bg-slate-900 hover:bg-slate-800 text-white px-4 py-2 text-xs font-bold shadow-sm transition min-h-[38px] ml-auto"
                    >
                      Tutup
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })()
      ) : (
      <div className="flex-1 overflow-y-auto pos-scroll p-3 sm:p-4 pb-24 lg:pb-4">
        {catalogViewMode === 'categories' ? (
          <div className="space-y-4">
            {/* Top Special Categories (Semua, Favorit, Promo & Diskon, Combo Set) */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {[
                {
                  key: 'Semua Menu',
                  label: isPercetakan ? 'Semua Produk' : 'Semua',
                  count: categoryCounts.get('Semua Menu') ?? 0,
                  icon: null,
                },
                {
                  key: 'Favorit',
                  label: 'Favorit',
                  count: categoryCounts.get('Favorit') ?? 0,
                  icon: <Heart className="w-4 h-4 text-rose-500 fill-rose-500 shrink-0" />,
                },
                {
                  key: 'Promo',
                  label: 'Promo & Diskon',
                  count: categoryCounts.get('Promo') ?? 0,
                  icon: (
                    <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
                      <Tag className="w-3 h-3" />
                    </span>
                  ),
                },
                {
                  key: 'Combo Set',
                  label: isPercetakan ? 'Paket Cetak' : 'Combo Set',
                  count: categoryCounts.get('Combo Set') ?? 0,
                  icon: (
                    <span className="w-5 h-5 rounded-md bg-blue-50 text-[#1d5bd6] flex items-center justify-center shrink-0">
                      <Layers className="w-3.5 h-3.5" />
                    </span>
                  ),
                },
              ].map((item) => {
                const isSelected = activeCategory === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setSelectedCategory(item.key);
                      setCatalogViewMode('products');
                    }}
                    className={`rounded-2xl border px-4 py-3.5 text-left transition-colors hover:border-[#1d5bd6] hover:shadow-md active:scale-[0.99] flex flex-col justify-between min-h-[76px] ${
                      isSelected
                        ? 'border-[#1d5bd6] bg-blue-50/90 shadow-sm'
                        : 'border-blue-200/65 bg-white/90 hover:bg-white shadow-sm'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {item.icon}
                      <span className="text-sm font-bold text-slate-800 truncate">
                        {item.label}
                      </span>
                    </div>
                    <p className="text-xs font-mono-num font-medium text-slate-400 mt-1.5">
                      {item.count} Item
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Subtle Horizontal Divider */}
            <div className="border-t border-slate-200/70" />

            {/* Regular Product Categories Grid */}
            {regularCategories.length === 0 ? (
              <div className="bg-white/90 rounded-2xl border border-slate-200/80 p-6 text-center text-xs text-slate-500">
                Belum ada kategori produk. Tambahkan produk beserta kategorinya di Back Office.
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {regularCategories.map((cat) => {
                  const count = categoryCounts.get(cat) ?? 0;
                  const isSelected = activeCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        setSelectedCategory(cat);
                        setCatalogViewMode('products');
                      }}
                      className={`pos-cv-card rounded-2xl border px-4 py-3.5 text-left transition-colors hover:border-[#1d5bd6] hover:shadow-md active:scale-[0.99] flex flex-col justify-between min-h-[80px] ${
                        isSelected
                          ? 'border-[#1d5bd6] bg-blue-50/95 shadow-sm'
                          : 'border-blue-200/65 bg-white/95 hover:bg-white shadow-xs'
                      }`}
                    >
                      <p className="text-sm font-bold text-slate-800 leading-snug line-clamp-2">
                        {cat}
                      </p>
                      <p className="text-xs font-mono-num font-medium text-slate-400 mt-1.5">
                        {count} Item
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="bg-white/88 rounded-2xl border border-blue-200/60 shadow-sm p-8 sm:p-10 text-center space-y-3">
            {isPercetakan ? (
              <PercetakanLogoMark className="w-12 h-12 mx-auto" />
            ) : (
              <Coffee className="w-10 h-10 text-slate-400 mx-auto" />
            )}
            <div>
              <p className="text-sm font-bold text-slate-800">
                {state.products.length === 0
                  ? isPercetakan
                    ? 'Belum Ada Produk Percetakan'
                    : 'Belum Ada Menu / Produk'
                  : isPercetakan
                  ? 'Produk cetak tidak ditemukan'
                  : 'Menu tidak ditemukan'}
              </p>
              <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto leading-relaxed">
                {state.products.length === 0
                  ? isPercetakan
                    ? 'Katalog Percetakan khusus terpisah dari usaha lain. Klik "Isi Contoh Produk Percetakan" untuk langsung mencoba Spanduk (Bahan A/B/C), Stiker, Brosur & Kartu Nama.'
                    : 'Katalog masih kosong. Silakan input produk pertama Anda di Back Office atau pakai tombol + Custom untuk transaksi langsung.'
                  : 'Coba kata kunci lain atau tambahkan lewat tombol + Custom.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {isPercetakan && state.products.length === 0 && (
                <button
                  type="button"
                  onClick={loadPercetakanSampleProducts}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-4 py-2.5 text-xs font-bold shadow-sm shadow-blue-600/20 min-h-[40px]"
                >
                  <Plus className="w-4 h-4" />
                  <span>Isi Contoh Produk Percetakan</span>
                </button>
              )}
              {state.products.length === 0 && canManageMenu && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveNav('produk');
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold min-h-[40px] ${
                    isPercetakan
                      ? 'border border-blue-200/70 bg-white/90 hover:bg-white text-[#1d5bd6]'
                      : 'bg-[#1d5bd6] hover:bg-[#1749b0] text-white shadow-sm shadow-blue-600/20'
                  }`}
                >
                  <Plus className="w-4 h-4" />
                  <span>{isPercetakan ? 'Kelola Produk Cetak' : 'Buka Menu Produk'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowCustomModal(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200/70 hover:border-[#1d5bd6] bg-white/90 hover:bg-white text-slate-700 px-4 py-2.5 text-xs font-bold transition-colors min-h-[40px]"
              >
                <Plus className="w-4 h-4 text-[#1d5bd6]" />
                <span>{isPercetakan ? 'Order Custom' : 'Transaksi Custom'}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {isPercetakan && nonPercetakanCount > 0 && canManageMenu && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/90 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <p className="font-semibold text-amber-900">
                  Terdeteksi {nonPercetakanCount} menu dari mode usaha lain tercampur di katalog Percetakan.
                </p>
                <button
                  type="button"
                  onClick={separateNonPercetakanProducts}
                  className="rounded-lg bg-amber-600 hover:bg-amber-700 text-white px-3 py-1.5 font-bold shrink-0"
                >
                  Pisahkan Menu Non-Percetakan
                </button>
              </div>
            )}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3">
            {filteredProducts.map((p) => {
              const showStockBadge =
                state.settings.showStockInPOS !== false && isProductTrackedStock(p);
              const isBundleProd = isProductUsingBundle(p);
              const promoList = productPromoMap.get(p.id) || [];
              const topPromo = promoList[0];
              const isPromoProduct = promoList.length > 0;
              const isDiscountPromo = topPromo?.type === 'buy_x_discount';
              const isFreeGiftTarget = !isPromoProduct && freeGiftProductIds.has(p.id);
              const promoBadgeText = topPromo
                ? topPromo.type === 'buy_x_get_y'
                  ? (() => {
                      const freeProdName = topPromo.freeProductId
                        ? state.products.find((pr) => pr.id === topPromo.freeProductId)?.name
                        : undefined;
                      return `Beli ${topPromo.buyQty} Gratis ${topPromo.getQty || 1}${
                        freeProdName ? ` ${freeProdName}` : ''
                      }`;
                    })()
                  : `Beli ${topPromo.buyQty} Disc ${
                      topPromo.discountType === 'percent'
                        ? `${topPromo.discountValue || 0}%`
                        : formatRupiah(topPromo.discountValue || 0)
                    }`
                : null;
              const hasVariants = Boolean(p.variants && p.variants.length > 0);
              const hasModifiers = Boolean(p.modifiers && p.modifiers.length > 0);

              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleProductTap(p)}
                  disabled={!p.available}
                  className={`pos-cv-card group text-center bg-white/95 hover:bg-white rounded-2xl overflow-hidden flex flex-col shadow-xs hover:shadow-md active:scale-[0.98] ${
                    !p.available
                      ? 'border border-red-200/90 opacity-80 cursor-not-allowed'
                      : isPromoProduct
                      ? isDiscountPromo
                        ? 'border border-amber-300/90 hover:border-amber-500'
                        : 'border border-emerald-300/90 hover:border-emerald-500'
                      : isFreeGiftTarget
                      ? 'border border-teal-300/90 hover:border-teal-500'
                      : 'border border-blue-200/65 hover:border-[#1d5bd6]'
                  }`}
                >
                  {/* Top Image / Glass Card with Business Doodle Pattern & Blue Title */}
                  <div
                    className="w-full aspect-[4/3] relative flex items-center justify-center overflow-hidden"
                    style={
                      p.image
                        ? { backgroundColor: 'rgba(241, 245, 249, 0.85)' }
                        : {
                            backgroundColor: 'rgba(255, 255, 255, 0.65)',
                            backgroundImage: getProductCardPatternDataUri(
                              businessType,
                              '#64748b'
                            ),
                            backgroundSize: '88px 88px',
                            backgroundRepeat: 'repeat',
                          }
                    }
                  >
                    {p.image ? (
                      <img
                        src={p.image}
                        alt={p.name}
                        loading="lazy"
                        decoding="async"
                        className={`w-full h-full object-cover ${!p.available ? 'grayscale-[40%] opacity-75' : ''}`}
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <span
                        className={`relative z-10 text-sm sm:text-base font-extrabold leading-snug text-center line-clamp-3 px-4 ${
                          !p.available ? 'text-slate-400' : 'text-[#1d5bd6]'
                        }`}
                      >
                        {p.name}
                      </span>
                    )}

                    {/* Produk Habis Overlay Banner */}
                    {!p.available && (
                      <div className="absolute inset-0 z-20 bg-slate-900/30 flex items-center justify-center p-2 pointer-events-none">
                        <span className="inline-flex items-center rounded-lg bg-red-600/95 border border-red-400/60 text-white px-2.5 py-1 text-[11px] font-extrabold tracking-wide shadow-md">
                          Produk Habis
                        </span>
                      </div>
                    )}

                    {/* Top-Left Compact Status (Stock / Bundle / Promo / Favorite) */}
                    <div className="absolute top-2 left-2 z-10 flex items-center gap-1">
                      {showStockBadge ? (() => {
                        const dispStock = getDisplayProductStock(p);
                        const stockVal = dispStock.stock;
                        const hasMultiSub = Boolean(
                          p.multiUnits && p.multiUnits.length > 0
                        );
                        const unitSuffix = isPercetakan && p.unit ? ` ${p.unit}` : '';
                        return (
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold font-mono-num shadow-xs max-w-[140px] truncate ${
                              stockVal <= 0
                                ? 'bg-red-600 text-white'
                                : stockVal <= (p.minStock ?? 5)
                                ? 'bg-amber-100/95 text-amber-800 border border-amber-300'
                                : 'bg-white/90 text-slate-700 border border-white'
                            }`}
                          >
                            {stockVal <= 0
                              ? `Stok: 0${unitSuffix}`
                              : hasMultiSub
                              ? formatMultiUnitStock(p, stockVal)
                              : `Stok ${formatStockWithUnit(stockVal, unitSuffix.trim() || undefined)}`}
                          </span>
                        );
                      })() : isBundleProd ? (
                        <span className="rounded-md px-1.5 py-0.5 text-[10px] font-bold bg-indigo-600/95 text-white shadow-xs">
                          Bundle
                        </span>
                      ) : null}

                      {(isPromoProduct || isFreeGiftTarget) && (
                        <span
                          className={`w-6 h-6 rounded-lg flex items-center justify-center text-white shadow-xs ${
                            isDiscountPromo
                              ? 'bg-amber-500/95'
                              : isFreeGiftTarget
                              ? 'bg-teal-600/95'
                              : 'bg-emerald-600/95'
                          }`}
                          title={promoBadgeText || 'Produk Promo / Hadiah'}
                        >
                          <Gift className="w-3.5 h-3.5" />
                        </span>
                      )}

                      {p.favorite && (
                        <span
                          className="w-6 h-6 rounded-lg bg-white/90 border border-white shadow-xs flex items-center justify-center"
                          title="Favorit"
                        >
                          <Star className="w-3 h-3 text-amber-500 fill-amber-400" />
                        </span>
                      )}
                    </div>

                    {/* Top-Right EZ POS Variant & Modifier Icon Stack */}
                    {(hasVariants || hasModifiers) && (
                      <div className="absolute top-2 right-2 z-10 flex flex-col gap-1">
                        {hasVariants && (
                          <span
                            className="w-7 h-7 rounded-lg bg-white/90 border border-white shadow-xs flex items-center justify-center"
                            title={`Varian: ${p.variants!.map((v) => v.name).join(', ')}`}
                          >
                            <EzVariantBadgeIcon />
                          </span>
                        )}
                        {hasModifiers && (
                          <span
                            className="w-7 h-7 rounded-lg bg-white/90 border border-white shadow-xs flex items-center justify-center"
                            title={`Modifier: ${p.modifiers!.map((m) => m.name).join(', ')}`}
                          >
                            <EzModifierBadgeIcon />
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Compact Bottom Glass Strip: Name, Price & Habis Indicator */}
                  {(() => {
                    const priceInfo = getDisplayPriceForProduct(
                      p,
                      draft.orderType,
                      state.settings.priceCategories
                    );
                    return (
                      <div className="px-3 py-2.5 flex flex-col items-start justify-center w-full bg-slate-100/75 border-t border-white/85 text-left">
                        <h4
                          className={`text-[13px] font-semibold leading-snug truncate w-full ${
                            !p.available
                              ? 'text-slate-500'
                              : 'text-slate-800 group-hover:text-[#1d5bd6]'
                          }`}
                        >
                          {p.name}
                        </h4>
                        <div className="flex items-baseline justify-between gap-1.5 mt-0.5 w-full">
                          <div className="flex items-baseline gap-1.5 min-w-0">
                            <p
                              className={`text-[13px] font-extrabold font-mono-num ${
                                !p.available ? 'text-slate-400' : 'text-[#1d5bd6]'
                              }`}
                            >
                              {formatRupiah(priceInfo.displayPrice)}
                              {isPercetakan && p.printPricingMode === 'area' && (
                                <span className="text-[10px] font-semibold text-slate-500">/m²</span>
                              )}
                            </p>
                            {priceInfo.hasPriceDifference && (
                              <span className="text-[10px] font-mono-num text-slate-400 line-through truncate">
                                {formatRupiah(priceInfo.normalPrice)}
                              </span>
                            )}
                          </div>
                          {!p.available ? (
                            <span className="text-[10px] font-extrabold text-red-600 shrink-0">
                              Habis
                            </span>
                          ) : isPercetakan && p.printPricingMode === 'area' ? (
                            <span className="text-[10px] font-bold text-[#1d5bd6] shrink-0">
                              P×L
                            </span>
                          ) : isPercetakan && p.printPricingMode === 'tiered' ? (
                            <span className="text-[10px] font-bold text-indigo-600 shrink-0">
                              Grosir
                            </span>
                          ) : p.wholesaleTiers && p.wholesaleTiers.length > 0 ? (
                            <span className="text-[10px] font-bold text-indigo-600 shrink-0">
                              Grosir
                            </span>
                          ) : p.allowNego ? (
                            <span className="text-[10px] font-bold text-amber-600 shrink-0">
                              Nego
                            </span>
                          ) : p.multiUnits && p.multiUnits.length > 0 ? (
                            <span className="text-[10px] font-bold text-[#1d5bd6] shrink-0">
                              +{p.multiUnits.length} sat
                            </span>
                          ) : null}
                        </div>
                      </div>
                    );
                  })()}
                </button>
              );
            })}
          </div>
          </div>
        )}
      </div>
      )}

      {/* Variant & Modifier Picker Modal (sticky footer with - 1 + & Tambah always visible) */}
      {variantProduct && (() => {
        const selectedVariant = variantProduct.variants?.find(
          (x) => x.id === selectedVariantId
        );
        const selectedUnitOpt = selectedUnitId
          ? variantProduct.multiUnits?.find((u) => u.id === selectedUnitId)
          : undefined;
        const resolvedBasePrice = getUnitBaseSellPrice(
          variantProduct,
          draft.orderType,
          state.settings.priceCategories,
          selectedVariant?.name,
          selectedUnitOpt
        );
        const wsRes = resolveWholesaleTierPrice(
          variantProduct,
          variantQty,
          resolvedBasePrice,
          selectedUnitOpt?.id
        );
        const unitPrice =
          wsRes.unitPrice +
          (variantProduct.modifiers || []).reduce(
            (s, m) => s + (m.price || 0) * (selectedModifierCounts[m.id] || 0),
            0
          );
        const lineTotal = unitPrice * variantQty;

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-3 sm:p-4 backdrop-blur-xs">
            <div className="w-full max-w-md rounded-2xl bg-white/95 border border-blue-200/60 shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]">
              {/* Header */}
              <div className="px-4 py-3.5 border-b border-blue-200/50 flex items-center justify-between shrink-0 bg-blue-50/40">
                <div className="min-w-0">
                  <p className="text-[11px] font-mono-num text-slate-500">#{variantProduct.sku}</p>
                  <h3 className="text-base font-bold text-slate-900 truncate">
                    {variantProduct.name}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setVariantProduct(null)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-white/70 shrink-0"
                  aria-label="Tutup modal varian"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Scrollable Middle Options */}
              <div className="p-4 space-y-3.5 overflow-y-auto pos-scroll flex-1 min-h-0">
                {variantProduct.multiUnits && variantProduct.multiUnits.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-slate-700 mb-2">
                      Pilih Satuan Jual
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedUnitId('')}
                        className={`p-2.5 rounded-xl border text-left transition-colors min-h-[50px] ${
                          selectedUnitId === ''
                            ? 'border-[#1d5bd6] bg-blue-500/12 text-[#1d5bd6] ring-1 ring-[#1d5bd6]/25'
                            : 'border-white/85 ring-1 ring-blue-200/40 bg-white/65 hover:bg-white/90 text-slate-800'
                        }`}
                      >
                        <p className="text-sm font-bold">{variantProduct.unit || 'Utama'}</p>
                        <p className="text-xs font-mono-num mt-0.5 text-slate-600">
                          {formatRupiah(
                            getUnitBaseSellPrice(
                              variantProduct,
                              draft.orderType,
                              state.settings.priceCategories,
                              selectedVariant?.name,
                              undefined
                            )
                          )}
                        </p>
                      </button>
                      {variantProduct.multiUnits.map((u) => {
                        const selected = selectedUnitId === u.id;
                        return (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() => setSelectedUnitId(u.id)}
                            className={`p-2.5 rounded-xl border text-left transition-colors min-h-[50px] ${
                              selected
                                ? 'border-[#1d5bd6] bg-blue-500/12 text-[#1d5bd6] ring-1 ring-[#1d5bd6]/25'
                                : 'border-white/85 ring-1 ring-blue-200/40 bg-white/65 hover:bg-white/90 text-slate-800'
                            }`}
                          >
                            <p className="text-sm font-bold">{u.name}</p>
                            <p className="text-xs font-mono-num mt-0.5 text-slate-600">
                              {formatRupiah(
                                getUnitBaseSellPrice(
                                  variantProduct,
                                  draft.orderType,
                                  state.settings.priceCategories,
                                  selectedVariant?.name,
                                  u
                                )
                              )}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {wsRes.matchedTier && (
                  <p className="text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg px-2.5 py-1.5">
                    Harga Grosir aktif (min. {wsRes.matchedTier.minQty}): {formatRupiah(wsRes.unitPrice)} / {selectedUnitOpt?.name || variantProduct.unit || 'pcs'}
                  </p>
                )}

                {variantProduct.variants && variantProduct.variants.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-slate-700 mb-2">
                      {variantProduct.variantAttributeName
                        ? `Pilih ${variantProduct.variantAttributeName}`
                        : 'Pilih Varian'}
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {variantProduct.variants.map((v) => {
                        const selected = selectedVariantId === v.id;
                        const vPrice = getVariantSellPrice(
                          variantProduct,
                          v,
                          draft.orderType,
                          state.settings.priceCategories
                        );
                        return (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => setSelectedVariantId(v.id)}
                            className={`p-2.5 rounded-xl border text-left transition-colors min-h-[50px] ${
                              selected
                                ? 'border-[#1d5bd6] bg-blue-500/12 text-[#1d5bd6] ring-1 ring-[#1d5bd6]/25'
                                : 'border-white/85 ring-1 ring-blue-200/40 bg-white/65 hover:bg-white/90 text-slate-800'
                            }`}
                          >
                            <p className="text-sm font-bold">{v.name}</p>
                            <p className="text-xs font-mono-num mt-0.5 text-slate-600">
                              {formatRupiah(vPrice)}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {variantProduct.modifiers && variantProduct.modifiers.length > 0 && (() => {
                  const isModRequired = Boolean(variantProduct.modifierRequired);
                  const modMax =
                    variantProduct.modifierMax && variantProduct.modifierMax > 0
                      ? variantProduct.modifierMax
                      : 0;
                  const ruleLabel = [
                    isModRequired ? 'Wajib Pilih' : 'Opsional',
                    modMax === 1
                      ? 'Pilih 1'
                      : modMax > 1
                      ? `Maks ${modMax}`
                      : 'Boleh > 1',
                  ].join(' · ');

                  return (
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <p className="text-xs font-semibold text-slate-700">
                          Pilih Modifier / Tambahan
                        </p>
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                            isModRequired
                              ? 'bg-amber-500/12 text-amber-700 border border-amber-300/75'
                              : 'bg-white/65 border border-white/85 text-slate-600'
                          }`}
                        >
                          {ruleLabel}
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        {variantProduct.modifiers.map((mod) => {
                          const modQty = selectedModifierCounts[mod.id] || 0;
                          const checked = modQty > 0;
                          const totalSelectedMods = Object.values(selectedModifierCounts).reduce(
                            (s, q) => s + q,
                            0
                          );

                          if (modMax === 1) {
                            return (
                              <label
                                key={mod.id}
                                className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2 cursor-pointer transition-colors select-none ${
                                  checked
                                    ? 'border-[#1d5bd6] bg-blue-500/12 text-[#1d5bd6]'
                                    : 'border-white/85 ring-1 ring-blue-200/40 bg-white/75 hover:bg-white text-slate-800'
                                }`}
                              >
                                <span className="flex items-center gap-2.5 text-sm font-semibold">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => {
                                      if (checked) {
                                        setSelectedModifierCounts({});
                                      } else {
                                        setSelectedModifierCounts({ [mod.id]: 1 });
                                      }
                                    }}
                                    className="w-4 h-4 accent-[#1d5bd6]"
                                  />
                                  <span>{mod.name}</span>
                                </span>
                                <span className="text-xs font-mono-num font-bold">
                                  {mod.price > 0 ? `+${formatRupiah(mod.price)}` : 'Gratis'}
                                </span>
                              </label>
                            );
                          }

                          return (
                            <div
                              key={mod.id}
                              className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2 transition-colors select-none ${
                                checked
                                  ? 'border-[#1d5bd6] bg-blue-500/12 text-[#1d5bd6]'
                                  : 'border-white/85 ring-1 ring-blue-200/40 bg-white/75 hover:bg-white text-slate-800'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-semibold truncate">{mod.name}</p>
                                <p className="text-xs font-mono-num font-bold text-slate-500">
                                  {mod.price > 0 ? `+${formatRupiah(mod.price)}` : 'Gratis'}
                                  {modQty > 1 && mod.price > 0
                                    ? ` · Subtotal +${formatRupiah(mod.price * modQty)}`
                                    : ''}
                                </p>
                              </div>
                              <div className="inline-flex items-center rounded-xl border border-white/85 ring-1 ring-blue-200/45 bg-white/80 p-0.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSelectedModifierCounts((prev) => {
                                      const cur = prev[mod.id] || 0;
                                      if (cur <= 1) {
                                        const copy = { ...prev };
                                        delete copy[mod.id];
                                        return copy;
                                      }
                                      return { ...prev, [mod.id]: cur - 1 };
                                    })
                                  }
                                  disabled={modQty <= 0}
                                  className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-700 hover:bg-white disabled:opacity-35"
                                  aria-label={`Kurangi ${mod.name}`}
                                >
                                  <Minus className="w-3.5 h-3.5" />
                                </button>
                                <span className="w-8 text-center text-sm font-extrabold font-mono-num text-slate-900">
                                  {modQty}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (modMax > 1 && totalSelectedMods >= modMax) {
                                      notify(
                                        `Maksimal total ${modMax} modifier untuk menu ini.`,
                                        'error'
                                      );
                                      return;
                                    }
                                    setSelectedModifierCounts((prev) => ({
                                      ...prev,
                                      [mod.id]: (prev[mod.id] || 0) + 1,
                                    }));
                                  }}
                                  className="w-8 h-8 rounded-lg flex items-center justify-center text-[#1d5bd6] bg-blue-500/12 hover:bg-blue-500/20"
                                  aria-label={`Tambah ${mod.name}`}
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                {variantProduct.commissionEnabled && activeEmployees.length > 0 && (
                  <div className="rounded-xl border border-indigo-200/75 bg-indigo-500/10 p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-800">
                        <UserCheck className="w-3.5 h-3.5 text-indigo-600" />
                        <span>Petugas Pelaksana (Komisi)</span>
                      </label>
                      <span className="text-[11px] font-bold font-mono-num text-indigo-700">
                        {variantProduct.commissionType === 'amount'
                          ? `${formatRupiah(variantProduct.commissionValue || 0)}/qty`
                          : `${variantProduct.commissionValue || 0}%`}
                      </span>
                    </div>
                    <select
                      value={variantEmployeeId}
                      onChange={(e) => setVariantEmployeeId(e.target.value)}
                      className="w-full rounded-xl border border-indigo-200/75 bg-white/80 focus:bg-white px-3 py-2 text-sm font-semibold text-slate-800 focus:border-[#1d5bd6] focus:outline-none min-h-[40px]"
                    >
                      <option value="">Pilih Petugas (Opsional)</option>
                      {activeEmployees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.name}
                          {emp.roleTitle ? ` (${emp.roleTitle})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Catatan
                  </label>
                  <textarea
                    rows={2}
                    value={variantNote}
                    onChange={(e) => setVariantNote(e.target.value)}
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm focus:border-[#1d5bd6] focus:outline-none resize-y min-h-[60px]"
                  />
                </div>
              </div>

              {/* Pinned Always-Visible Footer: - 1 + Stepper + Tambah Button */}
              <div className="px-4 py-3 border-t border-blue-200/55 bg-blue-50/40 space-y-2.5 shrink-0">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-700">Jumlah</span>
                    <div className="inline-flex items-center rounded-xl border border-white/85 ring-1 ring-blue-200/45 bg-white/80 p-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          const next = Math.max(1, variantQty - 1);
                          setVariantQty(next);
                          setVariantQtyInput(String(next));
                        }}
                        disabled={variantQty <= 1}
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-700 hover:bg-white disabled:opacity-40"
                        aria-label="Kurangi jumlah"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <input
                        type="number"
                        min={1}
                        inputMode="numeric"
                        value={variantQtyInput}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setVariantQtyInput(raw);
                          const parsed = parseInt(raw, 10);
                          if (!Number.isNaN(parsed) && parsed >= 1) {
                            setVariantQty(parsed);
                          }
                        }}
                        onBlur={() => {
                          const parsed = Math.max(1, parseInt(variantQtyInput, 10) || 1);
                          setVariantQty(parsed);
                          setVariantQtyInput(String(parsed));
                        }}
                        onFocus={(e) => e.target.select()}
                        aria-label="Ketik jumlah item"
                        className="w-12 text-center text-sm font-extrabold font-mono-num text-slate-900 bg-transparent focus:bg-blue-50/70 rounded-md focus:outline-none py-1 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const next = variantQty + 1;
                          setVariantQty(next);
                          setVariantQtyInput(String(next));
                        }}
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-[#1d5bd6] bg-blue-500/12 hover:bg-blue-500/20"
                        aria-label="Tambah jumlah"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="text-right">
                    <p className="text-[10px] font-semibold text-slate-500">
                      {variantQty > 1 ? `${variantQty} × ${formatRupiah(unitPrice)}` : 'Total Harga'}
                    </p>
                    <p className="text-base font-extrabold font-mono-num text-[#1d5bd6]">
                      {formatRupiah(lineTotal)}
                    </p>
                  </div>
                </div>

                <div className="flex gap-2.5">
                  <button
                    type="button"
                    onClick={() => setVariantProduct(null)}
                    className="w-28 rounded-xl border border-blue-200/75 bg-white/75 py-2.5 text-sm font-semibold text-slate-700 hover:bg-white min-h-[44px]"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmVariant}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] py-2.5 px-4 text-sm font-bold text-white min-h-[44px] shadow-xs"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Tambah (+{variantQty})</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Custom Product Modal */}
      {showCustomModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white/95 border border-blue-200/60 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-blue-200/50 bg-blue-50/40 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Tambah Custom Produk</h3>
              <button
                type="button"
                onClick={() => setShowCustomModal(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-white/70"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddCustomSubmit} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Item / Menu Custom
                </label>
                <input
                  type="text"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="Misal: Paket Nasi Box Acara"
                  className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3.5 py-2.5 text-sm focus:border-[#1d5bd6] focus:outline-none"
                  required
                />
              </div>

              {isPercetakan && (
                <div className="rounded-xl border border-blue-200/80 bg-blue-50/45 p-3 space-y-2">
                  <label className="flex items-center justify-between gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                    <span>Hitung Luas P × L (Otomatis m²)</span>
                    <input
                      type="checkbox"
                      checked={customUseArea}
                      onChange={(e) => setCustomUseArea(e.target.checked)}
                      className="w-4 h-4 accent-[#1d5bd6]"
                    />
                  </label>
                  {customUseArea && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <span className="text-xs font-bold text-slate-600">P</span>
                      <input
                        type="number"
                        min={0.01}
                        step="0.01"
                        value={customLength}
                        onChange={(e) => setCustomLength(e.target.value)}
                        className="w-20 rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-xs font-mono-num font-bold"
                      />
                      <span className="text-xs font-bold text-slate-500">× L</span>
                      <input
                        type="number"
                        min={0.01}
                        step="0.01"
                        value={customWidth}
                        onChange={(e) => setCustomWidth(e.target.value)}
                        className="w-20 rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-xs font-mono-num font-bold"
                      />
                      <div className="inline-flex items-center gap-2 ml-1 bg-white border border-slate-200 rounded-lg px-2 py-1">
                        {(['cm', 'm'] as PrintUnit[]).map((u) => (
                          <label
                            key={u}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700 cursor-pointer"
                          >
                            <input
                              type="radio"
                              checked={customUnit === u}
                              onChange={() => setCustomUnit(u)}
                              className="accent-[#1d5bd6]"
                            />
                            <span className="uppercase">{u}</span>
                          </label>
                        ))}
                      </div>
                      <p className="w-full text-[11px] font-mono-num text-[#1d5bd6] font-bold">
                        Luas:{' '}
                        {formatAreaNumber(
                          calculatePrintAreaM2(
                            Number(customLength) || 0,
                            Number(customWidth) || 0,
                            customUnit
                          ).billedAreaM2
                        )}{' '}
                        m² · Satuan Harga = Harga per m²
                      </p>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {isPercetakan && customUseArea ? 'Harga per m² (Rp)' : 'Harga Satuan (Rp)'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={customPrice}
                    onChange={(e) => setCustomPrice(e.target.value)}
                    placeholder="25000"
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3.5 py-2.5 text-sm font-mono-num focus:border-[#1d5bd6] focus:outline-none"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jumlah</label>
                  <input
                    type="number"
                    min="1"
                    value={customQty}
                    onChange={(e) => setCustomQty(e.target.value)}
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3.5 py-2.5 text-sm font-mono-num focus:border-[#1d5bd6] focus:outline-none"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Catatan
                </label>
                <textarea
                  rows={2}
                  value={customNote}
                  onChange={(e) => setCustomNote(e.target.value)}
                  className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3.5 py-2.5 text-sm focus:border-[#1d5bd6] focus:outline-none resize-y min-h-[64px]"
                />
              </div>

              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCustomModal(false)}
                  className="flex-1 rounded-xl border border-blue-200/75 bg-white/75 hover:bg-white py-3 text-sm font-semibold text-slate-700 min-h-[46px]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 rounded-xl bg-[#1d5bd6] hover:bg-blue-700 py-3 text-sm font-semibold text-white min-h-[46px]"
                >
                  Masukkan Bill
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Camera Barcode Scanner Modal */}
      {showCameraScanner && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white/95 border border-blue-200/60 shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-blue-200/50 bg-blue-50/40 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ScanBarcode className="w-5 h-5 text-[#1d5bd6]" />
                <h3 className="text-base font-bold text-slate-900">Scan Barcode Produk</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCameraScanner(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-white/70"
                aria-label="Tutup kamera scanner"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              <div className="relative w-full aspect-[4/3] rounded-xl bg-slate-900 overflow-hidden flex items-center justify-center">
                <video
                  ref={cameraVideoRef}
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />
                <canvas ref={cameraCanvasRef} className="hidden" />
                {!cameraError && (
                  <div className="pointer-events-none absolute inset-6 rounded-xl border-2 border-emerald-400/80 shadow-[0_0_0_9999px_rgba(15,23,42,0.35)]" />
                )}
              </div>

              {cameraError ? (
                <p className="rounded-xl border border-amber-200 bg-amber-50/90 px-3 py-2 text-xs text-amber-800">
                  {cameraError}
                </p>
              ) : (
                <div className="rounded-xl border border-blue-200/60 bg-blue-50/70 px-3 py-2 text-xs text-slate-700 flex items-center justify-between gap-2">
                  <span className="truncate">{cameraStatusMsg}</span>
                  {lastCameraCode && (
                    <span className="font-mono-num font-bold text-emerald-700 shrink-0">
                      #{lastCameraCode}
                    </span>
                  )}
                </div>
              )}

              <label className="flex items-center justify-between gap-2 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/60 px-3 py-2 text-xs cursor-pointer">
                <span className="font-semibold text-slate-700">
                  Scan Berkelanjutan (Tidak otomatis tutup setelah terbaca)
                </span>
                <input
                  type="checkbox"
                  checked={cameraContinuous}
                  onChange={(e) => setCameraContinuous(e.target.checked)}
                  className="w-4 h-4 accent-[#1d5bd6]"
                />
              </label>

              <div className="flex gap-2">
                <input
                  ref={cameraFileInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleCameraPhotoUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => cameraFileInputRef.current?.click()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-blue-200/75 bg-white/75 hover:bg-white py-2.5 px-3 text-xs font-bold text-slate-700 min-h-[42px]"
                >
                  <Upload className="w-4 h-4" />
                  <span>Upload / Foto Barcode</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowCameraScanner(false)}
                  className="rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-5 py-2.5 text-xs font-bold min-h-[42px]"
                >
                  Selesai
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      <TableTimerModal
        table={timerModalTable}
        onClose={() => setTimerModalTable(null)}
        onInsertedToBill={() => setCatalogViewMode('products')}
      />
      <PrintOrderItemModal
        product={printCalcProduct}
        onClose={() => setPrintCalcProduct(null)}
      />
    </div>
  );
};
