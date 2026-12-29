import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  Check,
  CheckCircle2,
  Clock,
  Info,
  Layers,
  MapPin,
  Minus,
  Phone,
  Plus,
  QrCode,
  ReceiptText,
  RefreshCw,
  Search,
  ShoppingBag,
  Store,
  Trash2,
  Truck,
  User,
  Utensils,
  Wallet,
  X,
} from 'lucide-react';
import { CartItem, CartItemModifier, Coupon, OrderType, PrintUnit, Product, ProductVariant } from '../types/pos';
import { getOrderTypeOptions, normalizeBusinessType } from '../utils/businessMode';
import { evaluateCoupon, normalizeCouponCode } from '../utils/coupon';
import { calcCartLineDiscount, formatModifierLabel, formatRupiah, uid } from '../utils/format';
import {
  fetchOnlineOrderStatusApi,
  fetchStorefrontApi,
  IncomingOnlineOrderPayload,
  PublicStorefrontPayload,
  slugifyOutletName,
  submitOnlineOrderApi,
  subscribeOnlineOrderStatusFirestore,
} from '../utils/onlineOrder';
import { calculatePrintAreaM2 } from '../utils/printing';

interface OnlineOrderViewProps {
  slug: string;
  initialMeja?: string;
  previewStorefront?: PublicStorefrontPayload | null;
  onClosePreview?: () => void;
}

type StorefrontStep = 'landing' | 'catalog' | 'cart' | 'payment' | 'success';
type SortOption = 'az' | 'za' | 'price_desc' | 'price_asc';

interface OnlineCartLine extends CartItem {
  selected: boolean;
  image?: string;
}

function getProductDisplayPriceRange(p: Product): { min: number; max: number; label: string } {
  const base = Math.max(0, Number(p.price) || 0);
  if (p.printPricingMode === 'area') {
    if (p.variants && p.variants.length > 0) {
      const prices = p.variants.map((v) => Math.max(0, base + (v.priceDelta || 0)));
      const min = Math.min(...prices);
      const max = Math.max(...prices);
      return {
        min,
        max,
        label: min === max ? `${formatRupiah(min)}/m²` : `${formatRupiah(min)} - ${formatRupiah(max)}/m²`,
      };
    }
    return { min: base, max: base, label: `${formatRupiah(base)}/m²` };
  }
  if (p.variants && p.variants.length > 0) {
    const prices = p.variants.map((v) => Math.max(0, base + (v.priceDelta || 0)));
    const min = Math.min(base, ...prices);
    const max = Math.max(base, ...prices);
    return {
      min,
      max,
      label: min === max ? formatRupiah(min) : `${formatRupiah(min)} - ${formatRupiah(max)}`,
    };
  }
  return { min: base, max: base, label: formatRupiah(base) };
}

const ProductPlaceholderArt: React.FC<{ hasVariants?: boolean }> = ({ hasVariants }) => (
  <div className="relative w-full h-full bg-[#e4e6ed] flex items-center justify-center overflow-hidden select-none">
    <svg
      className="w-full h-full opacity-35 text-slate-400"
      viewBox="0 0 160 160"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="32" cy="36" r="14" stroke="currentColor" strokeWidth="2.2" />
      <rect x="92" y="20" width="32" height="24" rx="6" stroke="currentColor" strokeWidth="2.2" />
      <path d="M22 104L46 80L70 104" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      <rect x="94" y="92" width="36" height="42" rx="7" stroke="currentColor" strokeWidth="2.2" />
      <path d="M62 46H78M70 38V54" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="52" cy="128" r="11" stroke="currentColor" strokeWidth="2.2" />
    </svg>
    {hasVariants && (
      <span className="absolute bottom-2 left-1/2 -translate-x-1/2 inline-flex items-center justify-center w-8 h-5 rounded-full bg-white/95 shadow-xs border border-slate-200/80 text-slate-700">
        <Layers className="w-3 h-3" />
      </span>
    )}
  </div>
);

export const OnlineOrderView: React.FC<OnlineOrderViewProps> = ({
  slug,
  initialMeja = '',
  previewStorefront = null,
  onClosePreview,
}) => {
  const cleanSlug = useMemo(() => slugifyOutletName(slug), [slug]);
  const [loading, setLoading] = useState(!previewStorefront);
  const [errorState, setErrorState] = useState<{ disabled?: boolean; message: string } | null>(null);
  const [storefront, setStorefront] = useState<PublicStorefrontPayload | null>(
    previewStorefront || null
  );

  const [step, setStep] = useState<StorefrontStep>(
    initialMeja && (!previewStorefront || (normalizeBusinessType(previewStorefront.businessType) === 'fnb' && previewStorefront.tablesEnabled))
      ? 'catalog'
      : 'landing'
  );
  const [selectedOrderType, setSelectedOrderType] = useState<OrderType>(
    initialMeja ? 'Dine In' : 'Take Away'
  );
  const [selectedTableName, setSelectedTableName] = useState<string>(initialMeja);
  const [selectedTableId, setSelectedTableId] = useState<string>('');
  const [showOutletInfoModal, setShowOutletInfoModal] = useState(false);

  // Catalog Filters
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('Semua Produk');
  const [sortBy, setSortBy] = useState<SortOption>('az');

  // Product Options Modal
  const [configProduct, setConfigProduct] = useState<Product | null>(null);
  const [optVariant, setOptVariant] = useState<ProductVariant | null>(null);
  const [optModifiers, setOptModifiers] = useState<CartItemModifier[]>([]);
  const [optQty, setOptQty] = useState(1);
  const [optNote, setOptNote] = useState('');
  const [optPrintLength, setOptPrintLength] = useState('1');
  const [optPrintWidth, setOptPrintWidth] = useState('1');
  const [optPrintUnit, setOptPrintUnit] = useState<PrintUnit>('m');

  // Cart & Customer Identification
  const [cart, setCart] = useState<OnlineCartLine[]>([]);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCouponCode, setAppliedCouponCode] = useState('');
  const [couponMessage, setCouponMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [phoneModalOpen, setPhoneModalOpen] = useState(false);
  const [phoneModalMode, setPhoneModalMode] = useState<'checkout' | 'header'>('header');
  const [hasIdentifiedOrSkipped, setHasIdentifiedOrSkipped] = useState(false);

  // Payment & Submitted Order
  const [paymentChoice, setPaymentChoice] = useState<'QRIS' | 'Bayar di Kasir'>('Bayar di Kasir');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submittedOrder, setSubmittedOrder] = useState<IncomingOnlineOrderPayload | null>(null);

  const biz = normalizeBusinessType(storefront?.businessType);
  const isFnb = biz === 'fnb';
  const isPercetakan = biz === 'percetakan';
  const isFnbWithTables = isFnb && Boolean(storefront?.tablesEnabled);

  const loadStorefront = useCallback(async () => {
    if (previewStorefront) {
      setStorefront(previewStorefront);
      setLoading(false);
      setErrorState(null);
      return;
    }
    setLoading(true);
    setErrorState(null);
    const res = await fetchStorefrontApi(cleanSlug);
    if (res.ok && res.storefront) {
      setStorefront(res.storefront);
    } else {
      setErrorState({
        disabled: res.disabled,
        message: res.message || 'Halaman order online tidak ditemukan.',
      });
    }
    setLoading(false);
  }, [cleanSlug, previewStorefront]);

  useEffect(() => {
    void loadStorefront();
  }, [loadStorefront]);

  // Resolve initial order type & table once storefront loads
  useEffect(() => {
    if (!storefront) return;
    const loadedBiz = normalizeBusinessType(storefront.businessType);
    const loadedFnbWithTables = loadedBiz === 'fnb' && Boolean(storefront.tablesEnabled);
    const options = getOrderTypeOptions(loadedBiz, loadedFnbWithTables);
    if (loadedFnbWithTables && initialMeja) {
      const matched = storefront.tables.find(
        (t) =>
          t.id.toLowerCase() === initialMeja.toLowerCase() ||
          t.name.toLowerCase() === initialMeja.toLowerCase()
      );
      setSelectedTableId(matched?.id || '');
      setSelectedTableName(matched?.name || initialMeja);
      setSelectedOrderType('Dine In');
    } else {
      setSelectedTableId('');
      setSelectedTableName('');
      if (loadedBiz !== 'fnb' && initialMeja) {
        setStep('landing');
      }
      if (options.length > 0) {
        const preferred =
          loadedBiz === 'fnb'
            ? options.find((o) => o.value === 'Take Away') || options[0]
            : options[0];
        setSelectedOrderType(preferred.value);
      }
    }
    if (!storefront.allowPayAtCashier && storefront.allowQris) {
      setPaymentChoice('QRIS');
    } else {
      setPaymentChoice('Bayar di Kasir');
    }
  }, [storefront, initialMeja]);

  // Live order status tracking (Firestore real-time + fallback poll)
  useEffect(() => {
    if (step !== 'success' || !submittedOrder || !storefront) return;
    const unsub = subscribeOnlineOrderStatusFirestore(
      storefront.slug,
      submittedOrder.id,
      (fresh) => setSubmittedOrder(fresh)
    );
    const timer = window.setInterval(async () => {
      const fresh = await fetchOnlineOrderStatusApi(storefront.slug, submittedOrder.id);
      if (fresh) setSubmittedOrder(fresh);
    }, 8000);
    return () => {
      unsub();
      window.clearInterval(timer);
    };
  }, [step, submittedOrder?.id, storefront?.slug]);

  const categories = useMemo(() => {
    if (!storefront) return [];
    const map = new Map<string, number>();
    for (const p of storefront.products) {
      if (!p.available || p.showInPOS === false) continue;
      const cat = p.category?.trim() || 'Lainnya';
      map.set(cat, (map.get(cat) || 0) + 1);
    }
    return Array.from(map.entries()).map(([name, count]) => ({ name, count }));
  }, [storefront]);

  const filteredProducts = useMemo(() => {
    if (!storefront) return [];
    const q = search.trim().toLowerCase();
    const list = storefront.products.filter((p) => {
      if (!p.available || p.showInPOS === false) return false;
      if (selectedCategory !== 'Semua Produk' && (p.category?.trim() || 'Lainnya') !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q) ||
        (p.sku || '').toLowerCase().includes(q)
      );
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'az') {
        const catCmp = (a.category || '').localeCompare(b.category || '', 'id');
        return catCmp !== 0 ? catCmp : a.name.localeCompare(b.name, 'id');
      }
      if (sortBy === 'za') {
        const catCmp = (a.category || '').localeCompare(b.category || '', 'id');
        return catCmp !== 0 ? catCmp : b.name.localeCompare(a.name, 'id');
      }
      if (sortBy === 'price_desc') {
        return getProductDisplayPriceRange(b).min - getProductDisplayPriceRange(a).min;
      }
      return getProductDisplayPriceRange(a).min - getProductDisplayPriceRange(b).min;
    });
    return sorted;
  }, [storefront, search, selectedCategory, sortBy]);

  const activeCartLines = useMemo(() => cart.filter((c) => c.selected), [cart]);
  const totalCartItemsCount = useMemo(
    () => cart.reduce((s, it) => s + it.qty, 0),
    [cart]
  );

  const financials = useMemo(() => {
    const subtotal = activeCartLines.reduce((s, it) => {
      const gross = it.unitPrice * it.qty;
      return s + Math.max(0, gross - calcCartLineDiscount(it));
    }, 0);
    const availableCoupons: Coupon[] = (storefront?.coupons || []).filter(
      (c) => c.active && c.allowOnlineOrder !== false
    );
    const matchedCoupon = appliedCouponCode
      ? availableCoupons.find(
          (c) => normalizeCouponCode(c.code) === normalizeCouponCode(appliedCouponCode)
        )
      : undefined;
    const couponEval = appliedCouponCode
      ? evaluateCoupon(matchedCoupon, subtotal, { channel: 'online' })
      : { valid: false, discountAmount: 0, reason: undefined };
    const couponDiscountAmount = couponEval.valid ? couponEval.discountAmount : 0;
    const afterCoupon = Math.max(0, subtotal - couponDiscountAmount);
    const servicePercent = Math.max(0, storefront?.servicePercent || 0);
    const taxPercent = Math.max(0, storefront?.taxPercent || 0);
    const serviceAmount = Math.round((afterCoupon * servicePercent) / 100);
    const taxAmount = Math.round(((afterCoupon + serviceAmount) * taxPercent) / 100);
    const total = afterCoupon + serviceAmount + taxAmount;
    return {
      subtotal,
      couponId: couponEval.valid ? matchedCoupon?.id : undefined,
      couponCode: couponEval.valid ? matchedCoupon?.code : undefined,
      couponDiscountAmount,
      couponError: appliedCouponCode && !couponEval.valid ? couponEval.reason : undefined,
      serviceAmount,
      taxAmount,
      total,
      selectedQty: activeCartLines.reduce((s, it) => s + it.qty, 0),
    };
  }, [activeCartLines, storefront, appliedCouponCode]);

  const handleApplyOnlineCoupon = () => {
    const code = normalizeCouponCode(couponInput);
    if (!code) {
      setCouponMessage({ ok: false, text: 'Masukkan kode kupon terlebih dahulu.' });
      return;
    }
    const found = (storefront?.coupons || [])
      .filter((c) => c.active && c.allowOnlineOrder !== false)
      .find((c) => normalizeCouponCode(c.code) === code);
    const res = evaluateCoupon(found, financials.subtotal, { channel: 'online' });
    if (!res.valid || !found) {
      setCouponMessage({ ok: false, text: res.reason || 'Kode kupon tidak valid.' });
      return;
    }
    setAppliedCouponCode(found.code);
    setCouponInput('');
    setCouponMessage({
      ok: true,
      text: `Kupon ${found.code} terpasang (-${formatRupiah(res.discountAmount)}).`,
    });
  };

  const openProductConfig = (product: Product) => {
    const hasVariants = Boolean(product.variants && product.variants.length > 0);
    const hasModifiers = Boolean(product.modifiers && product.modifiers.length > 0);
    const isAreaPrint =
      storefront?.businessType === 'percetakan' && product.printPricingMode === 'area';

    if (!hasVariants && !hasModifiers && !isAreaPrint) {
      addDirectToCart(product);
      return;
    }

    setConfigProduct(product);
    setOptVariant(product.variants?.[0] || null);
    setOptModifiers([]);
    setOptQty(1);
    setOptNote('');
    setOptPrintLength(String(product.printDefaultLength ?? 1));
    setOptPrintWidth(String(product.printDefaultWidth ?? 1));
    setOptPrintUnit(product.printDefaultUnit || 'm');
  };

  const addDirectToCart = (product: Product) => {
    const unitPrice = Math.max(0, Number(product.price) || 0);
    setCart((prev) => {
      const existing = prev.find(
        (l) => l.productId === product.id && !l.variantName && !l.modifiers?.length && !l.printAreaM2
      );
      if (existing) {
        return prev.map((l) =>
          l.lineId === existing.lineId ? { ...l, qty: l.qty + 1, selected: true } : l
        );
      }
      const line: OnlineCartLine = {
        lineId: uid('oln'),
        productId: product.id,
        sku: product.sku,
        name: product.name,
        unitPrice,
        cost: product.cost || 0,
        qty: 1,
        selected: true,
        image: product.image,
      };
      return [...prev, line];
    });
  };

  const confirmProductModalAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!configProduct || !storefront) return;
    const isAreaPrint =
      storefront.businessType === 'percetakan' && configProduct.printPricingMode === 'area';
    const modSum = optModifiers.reduce((s, m) => s + (m.price || 0) * (m.qty || 1), 0);

    let unitPrice = Math.max(0, (configProduct.price || 0) + (optVariant?.priceDelta || 0)) + modSum;
    let printPayload: Partial<OnlineCartLine> = {};

    if (isAreaPrint) {
      const len = Math.max(0.01, Number(optPrintLength) || 1);
      const wid = Math.max(0.01, Number(optPrintWidth) || 1);
      const minArea = Math.max(0, Number(configProduct.printMinAreaM2) || 0);
      const { billedAreaM2 } = calculatePrintAreaM2(len, wid, optPrintUnit, minArea);
      const pricePerM2 = Math.max(0, (configProduct.price || 0) + (optVariant?.priceDelta || 0));
      unitPrice = Math.round(billedAreaM2 * pricePerM2) + modSum;
      printPayload = {
        printLength: len,
        printWidth: wid,
        printUnit: optPrintUnit,
        printAreaM2: billedAreaM2,
        printMaterialName: optVariant?.name,
        printPricePerM2: pricePerM2,
      };
    }

    const variantKey = optVariant?.name || '';
    const modKey = optModifiers.map((m) => `${m.id}:${m.qty || 1}`).sort().join('|');

    setCart((prev) => {
      const match = !isAreaPrint
        ? prev.find(
            (l) =>
              l.productId === configProduct.id &&
              (l.variantName || '') === variantKey &&
              (l.modifiers || []).map((m) => `${m.id}:${m.qty || 1}`).sort().join('|') === modKey &&
              (l.note || '') === optNote.trim()
          )
        : undefined;

      if (match) {
        return prev.map((l) =>
          l.lineId === match.lineId ? { ...l, qty: l.qty + optQty, selected: true } : l
        );
      }

      const newLine: OnlineCartLine = {
        lineId: uid('oln'),
        productId: configProduct.id,
        sku: configProduct.sku,
        name: configProduct.name,
        variantName: optVariant?.name,
        modifiers: optModifiers.length ? optModifiers : undefined,
        unitPrice,
        cost: configProduct.cost || 0,
        qty: Math.max(1, optQty),
        note: optNote.trim() || undefined,
        selected: true,
        image: configProduct.image,
        ...printPayload,
      };
      return [...prev, newLine];
    });

    setConfigProduct(null);
  };

  const handleCheckoutFromCart = () => {
    if (activeCartLines.length === 0) return;
    if (!hasIdentifiedOrSkipped && !customerPhone.trim()) {
      setPhoneModalMode('checkout');
      setPhoneModalOpen(true);
      return;
    }
    if (storefront?.requirePhone && !customerPhone.trim()) {
      setPhoneModalMode('checkout');
      setPhoneModalOpen(true);
      return;
    }
    setStep('payment');
  };

  const handleSubmitOrder = async () => {
    if (!storefront || activeCartLines.length === 0 || submitting) return;
    setSubmitting(true);
    setSubmitError('');

    const displayTable =
      isFnbWithTables && selectedOrderType === 'Dine In' ? selectedTableName : undefined;
    const matchedTable = displayTable
      ? storefront.tables.find((t) => t.id === selectedTableId || t.name === displayTable)
      : undefined;

    const cleanItems: CartItem[] = activeCartLines.map(({ selected: _s, image: _i, ...item }) => item);

    const payload: IncomingOnlineOrderPayload = {
      id: `ol_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      slug: storefront.slug,
      createdAt: new Date().toISOString(),
      orderType: selectedOrderType,
      tableId: isFnbWithTables ? matchedTable?.id || selectedTableId || undefined : undefined,
      tableName: isFnbWithTables ? matchedTable?.name || displayTable || undefined : undefined,
      customerName:
        customerName.trim() ||
        (displayTable ? `Meja ${displayTable}` : 'Pelanggan Online'),
      customerPhone: customerPhone.trim() || undefined,
      notes: orderNotes.trim() || undefined,
      items: cleanItems,
      subtotal: financials.subtotal,
      couponId: financials.couponId,
      couponCode: financials.couponCode,
      couponDiscountAmount: financials.couponDiscountAmount || undefined,
      serviceAmount: financials.serviceAmount,
      taxAmount: financials.taxAmount,
      total: financials.total,
      paymentChoice,
      source: isFnbWithTables && (initialMeja || displayTable) ? 'qr_table' : 'web',
      status: 'menunggu_konfirmasi',
    };

    const res = await submitOnlineOrderApi(storefront.slug, payload);
    setSubmitting(false);

    if (!res.ok) {
      setSubmitError(res.message || 'Gagal mengirim pesanan. Silakan coba lagi.');
      return;
    }

    setSubmittedOrder(res.order);
    setCart((prev) => prev.filter((c) => !c.selected));
    setStep('success');
  };

  const allSelected = cart.length > 0 && cart.every((c) => c.selected);

  const methodCards = useMemo(() => {
    if (!storefront) return [];
    if (isFnb) {
      if (isFnbWithTables) {
        return [
          {
            value: 'Dine In' as OrderType,
            title: 'Dine-In',
            subtitle: selectedTableName ? `Meja ${selectedTableName}` : 'Makan di tempat',
            icon: Utensils,
          },
          {
            value: 'Take Away' as OrderType,
            title: 'Takeaway',
            subtitle: 'Bungkus / bawa pulang',
            icon: ShoppingBag,
          },
        ];
      }
      return [
        {
          value: 'Take Away' as OrderType,
          title: 'Takeaway',
          subtitle: 'Ambil pesanan langsung',
          icon: ShoppingBag,
        },
        {
          value: 'Dine In' as OrderType,
          title: 'Makan di Tempat',
          subtitle: 'Pesanan langsung di outlet',
          icon: Utensils,
        },
      ];
    }
    if (isPercetakan) {
      return [
        {
          value: 'Cetak' as OrderType,
          title: 'Order Cetak',
          subtitle: 'Spanduk, stiker, brosur & cetak custom',
          icon: Layers,
        },
        {
          value: 'Urgent / Kilat' as OrderType,
          title: 'Express / Kilat',
          subtitle: 'Prioritas produksi lebih cepat',
          icon: Clock,
        },
        {
          value: 'Ambil Sendiri' as OrderType,
          title: 'Ambil di Toko',
          subtitle: 'Ambil hasil cetak langsung di workshop',
          icon: ShoppingBag,
        },
        {
          value: 'Kirim' as OrderType,
          title: 'Kirim / Kurir',
          subtitle: 'Antar hasil cetak ke alamat tujuan',
          icon: Truck,
        },
      ];
    }
    if (biz === 'jasa') {
      return [
        {
          value: 'Reguler' as OrderType,
          title: 'Layanan Reguler',
          subtitle: 'Antrian standar outlet',
          icon: Clock,
        },
        {
          value: 'Express' as OrderType,
          title: 'Layanan Express',
          subtitle: 'Prioritas pengerjaan lebih cepat',
          icon: RefreshCw,
        },
      ];
    }
    return [
      {
        value: 'Toko' as OrderType,
        title: 'Beli di Toko',
        subtitle: 'Ambil pesanan di kasir toko',
        icon: Store,
      },
      {
        value: 'Take Away' as OrderType,
        title: 'Ambil Sendiri',
        subtitle: 'Siapkan barang untuk diambil',
        icon: ShoppingBag,
      },
    ];
  }, [storefront, biz, isFnb, isPercetakan, isFnbWithTables, selectedTableName]);

  const modalAreaEstimate = useMemo(() => {
    if (!configProduct || !isPercetakan || configProduct.printPricingMode !== 'area') {
      return null;
    }
    const len = Math.max(0.01, Number(optPrintLength) || 0);
    const wid = Math.max(0.01, Number(optPrintWidth) || 0);
    const minArea = Math.max(0, Number(configProduct.printMinAreaM2) || 0);
    const { rawAreaM2, billedAreaM2, minApplied } = calculatePrintAreaM2(
      len,
      wid,
      optPrintUnit,
      minArea
    );
    const pricePerM2 = Math.max(0, (configProduct.price || 0) + (optVariant?.priceDelta || 0));
    const modSum = optModifiers.reduce((s, m) => s + (m.price || 0) * (m.qty || 1), 0);
    const unitEstimate = Math.round(billedAreaM2 * pricePerM2) + modSum;
    return {
      rawAreaM2,
      billedAreaM2,
      minApplied,
      minArea,
      pricePerM2,
      unitEstimate,
      totalEstimate: unitEstimate * Math.max(1, optQty),
    };
  }, [configProduct, isPercetakan, optPrintLength, optPrintWidth, optPrintUnit, optVariant, optModifiers, optQty]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#e9f1fc] flex flex-col items-center justify-center p-6 text-center">
        <div className="w-12 h-12 rounded-2xl bg-[#1d5bd6] text-white flex items-center justify-center animate-pulse mb-3 shadow-sm">
          <Store className="w-6 h-6" />
        </div>
        <p className="text-sm font-bold text-slate-800">Memuat Menu Toko...</p>
        <p className="text-xs text-slate-500 mt-1">/order-online/{cleanSlug}</p>
      </div>
    );
  }

  if (errorState || !storefront) {
    return (
      <div className="min-h-screen bg-[#e9f1fc] flex items-center justify-center p-5">
        <div className="w-full max-w-md rounded-2xl bg-white border border-blue-200/70 shadow-sm p-6 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 text-[#1d5bd6] flex items-center justify-center mx-auto">
            <Store className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-extrabold text-slate-900">
            {errorState?.disabled ? 'Order Online Sedang Tutup' : 'Halaman Toko Tidak Ditemukan'}
          </h1>
          <p className="text-xs text-slate-500 leading-relaxed">
            {errorState?.message ||
              `Pastikan link /order-online/${cleanSlug} sudah diaktifkan di Back Office pemilik usaha.`}
          </p>
          <div className="pt-2 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => void loadStorefront()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-4 py-2.5 text-xs font-bold"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Muat Ulang</span>
            </button>
            {onClosePreview && (
              <button
                type="button"
                onClick={onClosePreview}
                className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-700"
              >
                Tutup Preview
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const mapHref = storefront.googleReviewUrl?.trim()
    ? storefront.googleReviewUrl.trim()
    : storefront.outletAddress?.trim()
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        `${storefront.outletName} ${storefront.outletAddress}`
      )}`
    : '';

  return (
    <div className="min-h-screen bg-[#e9f1fc] text-slate-900 flex flex-col">
      {onClosePreview && (
        <div className="bg-[#113ea3] text-white px-4 py-2 flex items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-bold text-blue-200">Mode Preview Storefront</span>
            <span className="text-blue-100/80 truncate">/order-online/{storefront.slug}</span>
          </div>
          <button
            type="button"
            onClick={onClosePreview}
            className="rounded-lg bg-white/15 hover:bg-white/25 px-3 py-1 font-bold text-white shrink-0"
          >
            Tutup Preview
          </button>
        </div>
      )}

      {/* TOP HEADER BAR (Catalog / Cart / Payment) */}
      {step !== 'landing' && (
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-blue-200/70 px-3 sm:px-6 py-2.5 shadow-2xs">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => {
                  if (step === 'payment') setStep('cart');
                  else if (step === 'cart') setStep('catalog');
                  else if (step === 'success') setStep('catalog');
                  else setStep('landing');
                }}
                className="w-9 h-9 rounded-xl border border-blue-200/80 hover:bg-blue-50 flex items-center justify-center shrink-0 transition"
                aria-label="Kembali"
              >
                <ArrowLeft className="w-4 h-4 text-[#1d5bd6]" />
              </button>

              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#1d5bd6] text-white flex items-center justify-center overflow-hidden shrink-0">
                  {storefront.outletLogo ? (
                    <img
                      src={storefront.outletLogo}
                      alt={storefront.outletName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Store className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-extrabold text-slate-900 truncate">
                    {storefront.outletName}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {selectedOrderType}
                    {isFnbWithTables && selectedOrderType === 'Dine In' && selectedTableName
                      ? ` · ${selectedTableName}`
                      : ''}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {step === 'catalog' && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setPhoneModalMode('header');
                      setPhoneModalOpen(true);
                    }}
                    className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700"
                  >
                    <User className="w-3.5 h-3.5 text-slate-500" />
                    <span>{customerPhone ? customerPhone : customerName || 'Masuk / No. HP'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setStep('cart')}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white font-extrabold px-3.5 py-2 text-xs shadow-xs transition"
                  >
                    <ShoppingBag className="w-4 h-4" />
                    <span className="font-mono-num">{totalCartItemsCount} Produk</span>
                    {cart.length > 0 && (
                      <span className="hidden sm:inline font-mono-num border-l border-white/25 pl-2">
                        {formatRupiah(
                          cart.reduce((s, it) => s + it.unitPrice * it.qty, 0)
                        )}
                      </span>
                    )}
                  </button>
                </>
              )}
            </div>
          </div>
        </header>
      )}

      {/* STEP 1: LANDING ("Mau Order Apa nih?") */}
      {step === 'landing' && (
        <main className="flex-1 flex flex-col">
          <div className="max-w-5xl w-full mx-auto px-4 pt-5 pb-12 space-y-8">
            {/* Store Info Card */}
            <div className="rounded-2xl bg-white border border-blue-200/70 shadow-xs p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                <div className="w-12 h-12 rounded-xl bg-[#1d5bd6] text-white flex items-center justify-center overflow-hidden shrink-0">
                  {storefront.outletLogo ? (
                    <img
                      src={storefront.outletLogo}
                      alt={storefront.outletName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Store className="w-6 h-6" />
                  )}
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h1 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">
                      {storefront.outletName}
                    </h1>
                    <button
                      type="button"
                      onClick={() => setShowOutletInfoModal(true)}
                      className="text-slate-400 hover:text-slate-700"
                      aria-label="Info toko"
                    >
                      <Info className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate max-w-xs sm:max-w-md">
                        {storefront.outletAddress || 'Alamat toko'}
                      </span>
                    </span>
                    {mapHref && (
                      <a
                        href={mapHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-bold text-[#1d5bd6] hover:underline"
                      >
                        Buka Peta
                      </a>
                    )}
                  </div>
                </div>
              </div>

              <div className="inline-flex items-center gap-2.5 rounded-xl border border-blue-200/80 bg-blue-50/70 px-3.5 py-2 self-start sm:self-center shrink-0">
                <span className="w-7 h-7 rounded-lg bg-[#1d5bd6] text-white flex items-center justify-center">
                  <Clock className="w-4 h-4" />
                </span>
                <div className="text-xs">
                  <p className="font-bold text-[#1549b8] leading-tight">Buka</p>
                  <p className="text-[11px] font-mono-num text-slate-600">
                    {storefront.openHours || '08:00 - 22:00'}
                  </p>
                </div>
              </div>
            </div>

            {isFnbWithTables && selectedTableName && (
              <div className="rounded-2xl bg-blue-50 border border-blue-200 px-4 py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-xs sm:text-sm font-bold text-[#1d5bd6]">
                  <QrCode className="w-4 h-4 shrink-0" />
                  <span>Meja Terdeteksi dari QR: {selectedTableName}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedOrderType('Dine In');
                    setStep('catalog');
                  }}
                  className="rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-3.5 py-2 text-xs font-bold shrink-0"
                >
                  Langsung Pilih Menu
                </button>
              </div>
            )}

            {/* Main Mode Selection */}
            <div className="text-center space-y-6 pt-2">
              <div className="space-y-1.5">
                <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900">
                  {isPercetakan
                    ? 'Mau Cetak Apa nih?'
                    : biz === 'jasa'
                    ? 'Pilih Layanan'
                    : isFnb
                    ? 'Mau Order Apa nih?'
                    : 'Mau Belanja Apa nih?'}
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
                  {isPercetakan
                    ? 'Pilih jenis layanan cetak di bawah ini untuk memulai pesanan.'
                    : 'Pilih salah satu metode pemesanan di bawah ini untuk memulai transaksi kamu.'}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-3xl mx-auto">
                {methodCards.map((mc) => {
                  const Icon = mc.icon;
                  return (
                    <button
                      key={mc.value}
                      type="button"
                      onClick={() => {
                        setSelectedOrderType(mc.value);
                        setStep('catalog');
                      }}
                      className="rounded-2xl bg-white border border-blue-200/70 hover:border-[#1d5bd6] hover:shadow-md p-6 sm:p-8 flex flex-col items-center justify-center gap-3 transition group"
                    >
                      <span className="w-12 h-12 rounded-2xl bg-[#1d5bd6] text-white flex items-center justify-center group-hover:scale-105 transition-transform shadow-xs">
                        <Icon className="w-6 h-6" />
                      </span>
                      <div className="text-center">
                        <p className="text-sm sm:text-base font-extrabold text-slate-900">
                          {mc.title}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">{mc.subtitle}</p>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2.5 pt-2">
                <p className="text-xs font-bold text-slate-700">
                  {isPercetakan ? 'Katalog Cetak' : 'Layanan Lainnya'}
                </p>
                <button
                  type="button"
                  onClick={() => setStep('catalog')}
                  className="inline-flex items-center gap-2 rounded-full bg-white border border-blue-200/80 hover:border-[#1d5bd6] px-5 py-2.5 text-xs font-bold text-slate-800 shadow-2xs transition"
                >
                  <span className="w-6 h-6 rounded-full bg-[#1d5bd6] text-white flex items-center justify-center">
                    <ReceiptText className="w-3.5 h-3.5" />
                  </span>
                  <span>
                    {isPercetakan ? 'Lihat Semua Layanan Cetak' : 'Lihat Semua Produk'} (
                    {storefront.products.filter((p) => p.available && p.showInPOS !== false).length})
                  </span>
                </button>
              </div>
            </div>
          </div>
        </main>
      )}

      {/* STEP 2: CATALOG */}
      {step === 'catalog' && (
        <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-4 pb-24 sm:pb-8">
          {/* Store Promo Banner (if configured) */}
          {storefront.bannerText && (
            <div className="rounded-2xl bg-gradient-to-r from-[#1a56d4] via-[#154cc2] to-[#113ea3] text-white px-4 py-3.5 sm:px-5 sm:py-4 flex items-center justify-between gap-3 shadow-sm">
              <div className="min-w-0">
                <p className="hidden sm:block text-[11px] font-bold uppercase tracking-wider text-blue-100">
                  {storefront.outletName}
                </p>
                <p className="text-sm sm:text-lg font-extrabold tracking-tight leading-snug truncate">
                  {storefront.bannerText}
                </p>
              </div>
              {isFnbWithTables && selectedOrderType === 'Dine In' && (
                <div className="shrink-0">
                  <select
                    value={selectedTableName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSelectedTableName(val);
                      const found = storefront.tables.find((t) => t.name === val);
                      setSelectedTableId(found?.id || '');
                    }}
                    className="rounded-xl bg-white/15 border border-white/30 text-white text-xs font-bold px-3 py-2 focus:outline-none max-w-[155px] sm:max-w-none"
                    aria-label="Pilih Meja"
                  >
                    <option value="" className="text-slate-900">
                      Pilih Meja...
                    </option>
                    {storefront.tables.map((tbl) => (
                      <option key={tbl.id} value={tbl.name} className="text-slate-900">
                        {tbl.name} ({tbl.area})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {/* Mobile Search, Sort & Horizontal Category Tabs */}
          <div className="lg:hidden space-y-2.5">
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={isPercetakan ? 'Cari layanan cetak...' : 'Cari menu atau produk...'}
                  className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-8 py-2.5 text-xs sm:text-sm focus:border-[#1d5bd6] focus:outline-none h-[40px]"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    aria-label="Hapus pencarian"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  const order: SortOption[] = ['az', 'za', 'price_asc', 'price_desc'];
                  setSortBy(order[(order.indexOf(sortBy) + 1) % order.length]);
                }}
                className="w-10 h-10 rounded-xl border border-slate-200 bg-white hover:border-[#1d5bd6] flex items-center justify-center text-[#1d5bd6] shrink-0"
                title="Ubah urutan"
                aria-label="Ubah urutan"
              >
                <ArrowUpDown className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 -mx-3 px-3">
              <button
                type="button"
                onClick={() => setSelectedCategory('Semua Produk')}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold border transition ${
                  selectedCategory === 'Semua Produk'
                    ? 'bg-[#1d5bd6] text-white border-[#1d5bd6] shadow-2xs'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300'
                }`}
              >
                Semua ({storefront.products.filter((p) => p.available && p.showInPOS !== false).length})
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.name}
                  type="button"
                  onClick={() => setSelectedCategory(cat.name)}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold border transition ${
                    selectedCategory === cat.name
                      ? 'bg-[#1d5bd6] text-white border-[#1d5bd6] shadow-2xs'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300'
                  }`}
                >
                  {cat.name} ({cat.count})
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col lg:flex-row gap-5 items-stretch lg:items-start">
            {/* Desktop Left Sidebar: Sort + Categories */}
            <aside className="hidden lg:block w-64 shrink-0 space-y-4 sticky top-20">
              <div className="px-1">
                <div className="flex items-center gap-1.5">
                  <p className="text-base font-extrabold text-slate-900 truncate">
                    {storefront.slug}
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowOutletInfoModal(true)}
                    className="text-slate-400 hover:text-slate-700"
                    aria-label="Detail Toko"
                  >
                    <Info className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5 truncate">
                  <Store className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{storefront.outletName}</span>
                </p>
              </div>

              {/* Sort Card */}
              <div className="rounded-2xl bg-white border border-slate-200/80 p-4 space-y-2.5 shadow-2xs">
                <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900">
                  <ArrowUpDown className="w-3.5 h-3.5 text-slate-500" />
                  <span>Urutkan Berdasarkan</span>
                </div>
                <div className="space-y-1.5">
                  {(
                    [
                      { id: 'az', label: 'A-Z Per kategori' },
                      { id: 'za', label: 'Z-A Per kategori' },
                      { id: 'price_desc', label: 'Harga Tertinggi' },
                      { id: 'price_asc', label: 'Harga Terendah' },
                    ] as const
                  ).map((opt) => (
                    <label
                      key={opt.id}
                      className="flex items-center gap-2.5 py-1 text-xs cursor-pointer text-slate-700 hover:text-slate-950"
                    >
                      <input
                        type="radio"
                        name="storefront_sort"
                        checked={sortBy === opt.id}
                        onChange={() => setSortBy(opt.id)}
                        className="w-4 h-4 accent-[#1d5bd6]"
                      />
                      <span className={sortBy === opt.id ? 'font-bold text-slate-900' : ''}>
                        {opt.label}
                      </span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Categories Card */}
              <div className="rounded-2xl bg-white border border-blue-200/70 p-4 space-y-2.5 shadow-2xs">
                <p className="text-xs font-extrabold text-slate-900">Kategori</p>
                <div className="space-y-1.5 max-h-72 overflow-y-auto pos-scroll">
                  <label className="flex items-center justify-between gap-2 py-1 text-xs cursor-pointer text-slate-700">
                    <span className="flex items-center gap-2.5">
                      <input
                        type="radio"
                        name="storefront_cat"
                        checked={selectedCategory === 'Semua Produk'}
                        onChange={() => setSelectedCategory('Semua Produk')}
                        className="w-4 h-4 accent-[#1d5bd6]"
                      />
                      <span
                        className={
                          selectedCategory === 'Semua Produk' ? 'font-bold text-slate-900' : ''
                        }
                      >
                        Semua Produk
                      </span>
                    </span>
                  </label>
                  {categories.map((cat) => (
                    <label
                      key={cat.name}
                      className="flex items-center justify-between gap-2 py-1 text-xs cursor-pointer text-slate-700"
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="radio"
                          name="storefront_cat"
                          checked={selectedCategory === cat.name}
                          onChange={() => setSelectedCategory(cat.name)}
                          className="w-4 h-4 accent-[#1d5bd6] shrink-0"
                        />
                        <span
                          className={`truncate ${
                            selectedCategory === cat.name ? 'font-bold text-slate-900' : ''
                          }`}
                        >
                          {cat.name}
                        </span>
                      </span>
                      <span className="text-[11px] font-mono-num text-slate-400">{cat.count}</span>
                    </label>
                  ))}
                </div>
              </div>
            </aside>

            {/* Right Main Column: Search + Product Grid */}
            <section className="w-full flex-1 min-w-0 space-y-4">
              {/* Desktop Search Bar */}
              <div className="hidden lg:block relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari Produk"
                  className="w-full rounded-2xl border border-slate-200 bg-white pl-11 pr-10 py-3 text-sm focus:border-slate-400 focus:outline-none shadow-2xs"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {filteredProducts.length === 0 ? (
                <div className="rounded-2xl bg-white border border-slate-200 p-12 text-center">
                  <Store className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                  <p className="text-sm font-bold text-slate-700">Produk tidak ditemukan</p>
                  <p className="text-xs text-slate-500 mt-1">
                    Coba kata kunci lain atau pilih kategori Semua Produk.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-2.5 sm:gap-3.5">
                  {filteredProducts.map((p) => {
                    const priceInfo = getProductDisplayPriceRange(p);
                    const hasOpts =
                      Boolean(p.variants?.length) ||
                      Boolean(p.modifiers?.length) ||
                      (storefront.businessType === 'percetakan' && p.printPricingMode === 'area');
                    const qtyInCart = cart
                      .filter((c) => c.productId === p.id)
                      .reduce((s, c) => s + c.qty, 0);

                    return (
                      <div
                        key={p.id}
                        className="rounded-2xl bg-white border border-slate-200/90 hover:border-blue-300 shadow-2xs overflow-hidden flex flex-col transition"
                      >
                        {/* Product Image Top */}
                        <button
                          type="button"
                          onClick={() => openProductConfig(p)}
                          className="relative w-full aspect-square sm:aspect-[4/3] bg-slate-100 overflow-hidden shrink-0 text-left"
                        >
                          {p.image ? (
                            <img
                              src={p.image}
                              alt={p.name}
                              className="w-full h-full object-cover"
                              referrerPolicy="no-referrer"
                            />
                          ) : (
                            <ProductPlaceholderArt hasVariants={hasOpts} />
                          )}
                          {qtyInCart > 0 && (
                            <span className="absolute top-2 right-2 inline-flex items-center justify-center min-w-[24px] h-6 px-1.5 rounded-full bg-[#1d5bd6] text-white text-[11px] font-extrabold font-mono-num shadow-sm">
                              {qtyInCart}
                            </span>
                          )}
                          {hasOpts && (
                            <span className="absolute bottom-2 left-2 rounded-md bg-slate-900/65 backdrop-blur-xs text-white px-1.5 py-0.5 text-[10px] font-bold">
                              {p.variants?.length
                                ? `${p.variants.length} Varian`
                                : storefront.businessType === 'percetakan' && p.printPricingMode === 'area'
                                ? 'Custom Ukuran'
                                : 'Opsi'}
                            </span>
                          )}
                        </button>

                        {/* Clean Title, Price & Full-Width Bottom CTA */}
                        <div className="p-2.5 sm:p-3.5 flex-1 flex flex-col justify-between gap-2">
                          <div className="space-y-0.5">
                            <h3 className="text-xs sm:text-[13px] font-extrabold text-slate-900 leading-snug line-clamp-2 min-h-[2.4em]">
                              {p.name}
                            </h3>
                            <p className="text-xs sm:text-sm font-extrabold font-mono-num text-[#1d5bd6] leading-tight">
                              {priceInfo.label}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => openProductConfig(p)}
                            className="w-full inline-flex items-center justify-center gap-1 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] active:scale-[0.98] text-white font-extrabold py-2 text-xs transition"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>{qtyInCart > 0 ? `Tambah (${qtyInCart})` : 'Tambah'}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Mobile Sticky Cart Footer */}
          {cart.length > 0 && (
            <div className="sm:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-blue-200/80 px-4 py-3 shadow-lg">
              <button
                type="button"
                onClick={() => setStep('cart')}
                className="w-full rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white font-extrabold py-3 px-4 flex items-center justify-between text-xs shadow-sm"
              >
                <span className="flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4" />
                  <span>Lihat Keranjang ({totalCartItemsCount} Produk)</span>
                </span>
                <span className="font-mono-num">
                  {formatRupiah(cart.reduce((s, it) => s + it.unitPrice * it.qty, 0))}
                </span>
              </button>
            </div>
          )}
        </main>
      )}

      {/* STEP 3: CART ("Keranjang") */}
      {step === 'cart' && (
        <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Items List */}
            <div className="lg:col-span-8 space-y-4">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-5 h-5 text-slate-800" />
                <h2 className="text-lg font-extrabold text-slate-900">
                  Keranjang{' '}
                  <span className="text-[#1d5bd6] font-mono-num">
                    ({totalCartItemsCount} Produk)
                  </span>
                </h2>
              </div>

              {cart.length === 0 ? (
                <div className="rounded-2xl bg-white border border-blue-200/70 p-10 text-center space-y-3">
                  <ShoppingBag className="w-10 h-10 text-blue-200 mx-auto" />
                  <p className="text-sm font-bold text-slate-700">Keranjang masih kosong</p>
                  <button
                    type="button"
                    onClick={() => setStep('catalog')}
                    className="rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white font-extrabold px-5 py-2.5 text-xs"
                  >
                    Pilih Produk Sekarang
                  </button>
                </div>
              ) : (
                <div className="rounded-2xl bg-white border border-blue-200/70 divide-y divide-slate-100 overflow-hidden shadow-2xs">
                  <div className="px-4 py-3 flex items-center justify-between gap-3 bg-blue-50/60">
                    <label className="inline-flex items-center gap-2.5 text-xs font-bold text-[#1d5bd6] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allSelected}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setCart((prev) => prev.map((c) => ({ ...c, selected: checked })));
                        }}
                        className="w-4 h-4 accent-[#1d5bd6] rounded"
                      />
                      <span>Pilih Semua</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setCart([])}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-red-600 hover:underline"
                    >
                      <span>Bersihkan Keranjang</span>
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {cart.map((line) => (
                    <div key={line.lineId} className="p-4 space-y-3">
                      <div className="flex items-start gap-3">
                        <input
                          type="checkbox"
                          checked={line.selected}
                          onChange={(e) =>
                            setCart((prev) =>
                              prev.map((c) =>
                                c.lineId === line.lineId
                                  ? { ...c, selected: e.target.checked }
                                  : c
                              )
                            )
                          }
                          className="w-4 h-4 accent-[#1d5bd6] rounded mt-1 shrink-0"
                        />

                        <div className="w-16 h-16 rounded-xl overflow-hidden bg-slate-100 shrink-0">
                          {line.image ? (
                            <img
                              src={line.image}
                              alt={line.name}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <ProductPlaceholderArt />
                          )}
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-xs sm:text-sm font-extrabold text-slate-900 uppercase">
                                {line.name}
                              </p>
                              {(line.variantName || line.printAreaM2) && (
                                <p className="text-[11px] text-[#1d5bd6] font-semibold mt-0.5">
                                  {line.printAreaM2
                                    ? `${line.printLength}×${line.printWidth} ${line.printUnit} (${line.printAreaM2} m²)${
                                        line.printMaterialName ? ` · ${line.printMaterialName}` : ''
                                      }`
                                    : line.variantName}
                                </p>
                              )}
                              {line.modifiers && line.modifiers.length > 0 && (
                                <p className="text-[11px] text-slate-500 mt-0.5">
                                  + {line.modifiers.map((m) => formatModifierLabel(m)).join(', ')}
                                </p>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() =>
                                setCart((prev) => prev.filter((c) => c.lineId !== line.lineId))
                              }
                              className="text-slate-400 hover:text-red-600 p-1"
                              aria-label="Hapus item"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>

                          <p className="text-xs sm:text-sm font-extrabold font-mono-num text-slate-900 mt-1">
                            {formatRupiah(line.unitPrice)}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-3 pl-7">
                        <div>
                          <p className="text-[10px] text-slate-400">Subtotal</p>
                          <p className="text-xs sm:text-sm font-extrabold font-mono-num text-[#1d5bd6]">
                            {formatRupiah(line.unitPrice * line.qty)}
                          </p>
                        </div>

                        <div className="inline-flex items-center gap-2 rounded-xl border border-blue-200/80 p-1 bg-white">
                          <button
                            type="button"
                            onClick={() =>
                              setCart((prev) =>
                                prev
                                  .map((c) =>
                                    c.lineId === line.lineId ? { ...c, qty: c.qty - 1 } : c
                                  )
                                  .filter((c) => c.qty > 0)
                              )
                            }
                            className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center"
                            aria-label="Kurangi"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="w-7 text-center text-xs font-extrabold font-mono-num">
                            {line.qty}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setCart((prev) =>
                                prev.map((c) =>
                                  c.lineId === line.lineId ? { ...c, qty: c.qty + 1 } : c
                                )
                              )
                            }
                            className="w-7 h-7 rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] text-white flex items-center justify-center"
                            aria-label="Tambah"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="pl-7">
                        <input
                          type="text"
                          value={line.note || ''}
                          onChange={(e) =>
                            setCart((prev) =>
                              prev.map((c) =>
                                c.lineId === line.lineId ? { ...c, note: e.target.value } : c
                              )
                            )
                          }
                          placeholder={
                            isPercetakan
                              ? 'Catatan file / ukuran / finishing (opsional)'
                              : 'Catatan Produk (Optional)'
                          }
                          className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3.5 py-2 text-xs focus:border-slate-400 focus:outline-none"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Right Summary */}
            <div className="lg:col-span-4 rounded-2xl bg-white border border-slate-200/90 p-5 space-y-4 shadow-2xs sticky top-20">
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                Ringkasan Pesanan
              </h3>

              {isFnbWithTables && selectedOrderType === 'Dine In' && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Pilih / Konfirmasi Meja
                  </label>
                  <select
                    value={selectedTableName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSelectedTableName(val);
                      const found = storefront.tables.find((t) => t.name === val);
                      setSelectedTableId(found?.id || '');
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold"
                  >
                    <option value="">-- Pilih Meja --</option>
                    {storefront.tables.map((t) => (
                      <option key={t.id} value={t.name}>
                        {t.name} ({t.area})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex items-center justify-between text-xs sm:text-sm text-slate-600">
                <span>Subtotal ({financials.selectedQty} item)</span>
                <span className="font-extrabold font-mono-num text-slate-900">
                  {formatRupiah(financials.subtotal)}
                </span>
              </div>

              <button
                type="button"
                disabled={activeCartLines.length === 0}
                onClick={handleCheckoutFromCart}
                className="w-full rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] disabled:opacity-50 text-white font-extrabold py-3.5 px-4 flex items-center justify-between text-xs sm:text-sm transition shadow-sm"
              >
                <span>Checkout</span>
                <span className="font-mono-num">{formatRupiah(financials.subtotal)}</span>
              </button>
            </div>
          </div>
        </main>
      )}

      {/* STEP 4: PAYMENT ("Pilih Pembayaran") */}
      {step === 'payment' && (
        <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-6 sm:py-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Payment Options */}
            <div className="lg:col-span-7 rounded-2xl bg-white border border-slate-200/90 p-5 sm:p-6 space-y-5 shadow-2xs">
              <div>
                <h2 className="text-lg sm:text-xl font-extrabold text-slate-900">
                  Pilih Pembayaran
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Silakan pilih salah satu opsi pembayaran {storefront.outletName} di bawah ini.
                </p>
              </div>

              <div className="space-y-3">
                {storefront.allowQris !== false && (
                  <div
                    className={`rounded-2xl border transition ${
                      paymentChoice === 'QRIS'
                        ? 'border-[#1d5bd6] bg-blue-50/60 ring-1 ring-[#1d5bd6]/30'
                        : 'border-slate-200 bg-white hover:border-blue-200'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setPaymentChoice('QRIS')}
                      className="w-full p-4 flex items-center gap-3.5 text-left"
                    >
                      <span className="w-10 h-10 rounded-xl bg-blue-50 text-[#1d5bd6] flex items-center justify-center shrink-0">
                        <QrCode className="w-5 h-5" />
                      </span>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-extrabold text-slate-900">QRIS</p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Bayar instan via GoPay, OVO, ShopeePay, Dana, atau m-Banking
                        </p>
                      </div>
                      <span
                        className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                          paymentChoice === 'QRIS'
                            ? 'border-[#1d5bd6] bg-[#1d5bd6] text-white'
                            : 'border-slate-300'
                        }`}
                      >
                        {paymentChoice === 'QRIS' && <Check className="w-3 h-3" />}
                      </span>
                    </button>

                    {paymentChoice === 'QRIS' && storefront.qrisImage && (
                      <div className="px-4 pb-4 pt-1 border-t border-blue-100 flex flex-col items-center text-center space-y-2">
                        <p className="text-[11px] font-bold text-slate-600 mt-2">
                          {storefront.qrisMerchantName || storefront.outletName}
                        </p>
                        <img
                          src={storefront.qrisImage}
                          alt="QRIS Merchant"
                          className="w-44 h-44 object-contain rounded-xl bg-white p-2 border border-blue-200/70"
                        />
                        <p className="text-[11px] text-slate-500 max-w-xs">
                          Scan QRIS di atas sebesar{' '}
                          <strong className="text-slate-900 font-mono-num">
                            {formatRupiah(financials.total)}
                          </strong>
                          , lalu klik tombol <strong>Bayar</strong> untuk mengirim pesanan ke kasir.
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {storefront.allowPayAtCashier !== false && (
                  <button
                    type="button"
                    onClick={() => setPaymentChoice('Bayar di Kasir')}
                    className={`w-full rounded-2xl border p-4 flex items-center gap-3.5 text-left transition ${
                      paymentChoice === 'Bayar di Kasir'
                        ? 'border-[#1d5bd6] bg-blue-50/60 ring-1 ring-[#1d5bd6]/30'
                        : 'border-slate-200 bg-white hover:border-blue-200'
                    }`}
                  >
                    <span className="w-10 h-10 rounded-xl bg-blue-50 text-[#1d5bd6] flex items-center justify-center shrink-0">
                      <Wallet className="w-5 h-5" />
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-extrabold text-slate-900">Bayar di Kasir</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Selesaikan pembayaran langsung melalui kasir toko kami
                      </p>
                    </div>
                    <span
                      className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                        paymentChoice === 'Bayar di Kasir'
                          ? 'border-[#1d5bd6] bg-[#1d5bd6] text-white'
                          : 'border-slate-300'
                      }`}
                    >
                      {paymentChoice === 'Bayar di Kasir' && <Check className="w-3 h-3" />}
                    </span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Nama Pemesan
                  </label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder={
                      isFnbWithTables && selectedTableName
                        ? `Meja ${selectedTableName}`
                        : 'Nama Anda'
                    }
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 focus:bg-white px-3.5 py-2.5 text-xs focus:border-slate-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    No. Handphone / WhatsApp
                  </label>
                  <input
                    type="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="08xxxxxxxxxx"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 focus:bg-white px-3.5 py-2.5 text-xs font-mono-num focus:border-slate-400 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Catatan Pesanan (Opsional)
                  </label>
                  <input
                    type="text"
                    value={orderNotes}
                    onChange={(e) => setOrderNotes(e.target.value)}
                    placeholder={
                      isPercetakan
                        ? 'Contoh: Ukuran file, deadline ambil, link desain...'
                        : 'Catatan tambahan untuk kasir...'
                    }
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 focus:bg-white px-3.5 py-2.5 text-xs focus:border-slate-400 focus:outline-none"
                  />
                </div>
              </div>

              {submitError && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-red-700">
                  {submitError}
                </div>
              )}
            </div>

            {/* Right Checkout Summary Card (Matched to EZ POS Cobalt Blue) */}
            <div className="lg:col-span-5 rounded-2xl bg-gradient-to-br from-[#1a56d4] via-[#154cc2] to-[#113ea3] text-white p-5 sm:p-6 space-y-4 shadow-md">
              {(storefront.coupons || []).filter((c) => c.active && c.allowOnlineOrder !== false)
                .length > 0 && (
                <div className="rounded-xl bg-white/12 border border-white/20 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-blue-50">Punya Kode Kupon?</span>
                    {appliedCouponCode && (
                      <button
                        type="button"
                        onClick={() => {
                          setAppliedCouponCode('');
                          setCouponMessage(null);
                        }}
                        className="text-[10px] font-bold text-amber-200 hover:underline"
                      >
                        Hapus
                      </button>
                    )}
                  </div>
                  {financials.couponCode ? (
                    <p className="text-xs font-extrabold text-emerald-200 font-mono-num">
                      {financials.couponCode} aktif (-{formatRupiah(financials.couponDiscountAmount)})
                    </p>
                  ) : (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={couponInput}
                        onChange={(e) => {
                          setCouponInput(e.target.value.toUpperCase().replace(/\s+/g, ''));
                          setCouponMessage(null);
                        }}
                        placeholder="Contoh: HEMAT10"
                        className="flex-1 min-w-0 rounded-lg bg-white text-slate-900 px-3 py-2 text-xs font-mono-num font-bold uppercase focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleApplyOnlineCoupon}
                        className="rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 px-3.5 py-2 text-xs font-extrabold shrink-0"
                      >
                        Pakai
                      </button>
                    </div>
                  )}
                  {(financials.couponError || couponMessage) && (
                    <p
                      className={`text-[11px] font-semibold ${
                        financials.couponError || !couponMessage?.ok
                          ? 'text-amber-200'
                          : 'text-emerald-200'
                      }`}
                    >
                      {financials.couponError || couponMessage?.text}
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-2.5 text-xs sm:text-sm">
                <div className="flex items-center justify-between text-blue-100">
                  <span>Total Belanja ({financials.selectedQty} Barang)</span>
                  <span className="font-mono-num font-bold text-white">
                    {formatRupiah(financials.subtotal)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-blue-100">
                  <span>
                    {financials.couponCode ? `Diskon Kupon (${financials.couponCode})` : 'Diskon'}
                  </span>
                  <span className="font-mono-num font-bold text-white">
                    {financials.couponDiscountAmount > 0
                      ? `-${formatRupiah(financials.couponDiscountAmount)}`
                      : formatRupiah(0)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-blue-100">
                  <span>Biaya Layanan</span>
                  <span className="font-mono-num font-bold text-white">
                    {formatRupiah(financials.serviceAmount)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-blue-100">
                  <span>Biaya Pajak</span>
                  <span className="font-mono-num font-bold text-white">
                    {formatRupiah(financials.taxAmount)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-blue-100">
                  <span>Adjustment</span>
                  <span className="font-mono-num font-bold text-white">{formatRupiah(0)}</span>
                </div>
              </div>

              <div className="border-t border-white/20 pt-4 flex items-center justify-between">
                <span className="text-sm font-bold text-white">Total Pembayaran</span>
                <span className="text-lg sm:text-xl font-extrabold font-mono-num text-white">
                  {formatRupiah(financials.total)}
                </span>
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSubmitOrder()}
                className="w-full rounded-xl bg-white hover:bg-blue-50 text-[#1549b8] font-extrabold py-3.5 text-sm transition disabled:opacity-60 shadow-sm"
              >
                {submitting ? 'Mengirim Pesanan...' : 'Bayar'}
              </button>
            </div>
          </div>
        </main>
      )}

      {/* STEP 5: SUCCESS & LIVE TRACKING */}
      {step === 'success' && submittedOrder && (
        <main className="flex-1 max-w-2xl w-full mx-auto px-4 py-8">
          <div className="rounded-2xl bg-white border border-blue-200/70 shadow-sm p-6 sm:p-8 space-y-5 text-center">
            <div className="w-14 h-14 rounded-2xl bg-blue-50 text-[#1d5bd6] flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-8 h-8" />
            </div>

            <div>
              <h2 className="text-xl font-extrabold text-slate-900">
                Pesanan Berhasil Dikirim!
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 mt-1">
                Pesanan Anda sudah masuk ke sistem kasir <strong>{storefront.outletName}</strong>.
              </p>
            </div>

            <div className="rounded-2xl bg-blue-50/40 border border-blue-200/70 p-4 text-left space-y-2.5 text-xs sm:text-sm">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Status Pesanan</span>
                <span
                  className={`font-bold px-2.5 py-1 rounded-lg text-xs ${
                    submittedOrder.posStatus === 'paid' || submittedOrder.status === 'selesai'
                      ? 'bg-[#1d5bd6] text-white'
                      : submittedOrder.posStatus === 'voided' ||
                        submittedOrder.status === 'dibatalkan'
                      ? 'bg-red-100 text-red-700'
                      : submittedOrder.status === 'diterima'
                      ? 'bg-blue-100 text-[#1d5bd6]'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {submittedOrder.posStatus === 'paid' || submittedOrder.status === 'selesai'
                    ? 'Lunas / Selesai'
                    : submittedOrder.posStatus === 'voided' ||
                      submittedOrder.status === 'dibatalkan'
                    ? 'Dibatalkan'
                    : submittedOrder.status === 'diterima'
                    ? 'Diterima & Diproses Kasir'
                    : 'Menunggu Konfirmasi Kasir'}
                </span>
              </div>

              {submittedOrder.posOrderNumber && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">No. Order Kasir</span>
                  <span className="font-mono-num font-extrabold text-slate-900">
                    {submittedOrder.posOrderNumber}
                    {submittedOrder.posQueueNumber ? ` · Antrian #${submittedOrder.posQueueNumber}` : ''}
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between">
                <span className="text-slate-500">
                  {isFnbWithTables ? 'Tipe & Meja' : 'Tipe Order'}
                </span>
                <span className="font-bold text-slate-900">
                  {submittedOrder.orderType}
                  {isFnbWithTables && submittedOrder.tableName
                    ? ` · ${submittedOrder.tableName}`
                    : ''}
                </span>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-slate-500">Metode Bayar</span>
                <span className="font-bold text-slate-900">{submittedOrder.paymentChoice}</span>
              </div>

              <div className="border-t border-slate-200 pt-2.5 space-y-1.5">
                {submittedOrder.items.map((it) => (
                  <div key={it.lineId} className="flex items-start justify-between gap-2 text-xs">
                    <div className="text-slate-700 min-w-0">
                      <p>
                        {it.qty}x {it.name}
                        {it.variantName ? ` (${it.variantName})` : ''}
                      </p>
                      {it.printAreaM2 ? (
                        <p className="text-[11px] text-[#1d5bd6] font-mono-num">
                          {it.printLength}×{it.printWidth} {it.printUnit} ({it.printAreaM2} m²)
                        </p>
                      ) : null}
                    </div>
                    <span className="font-mono-num font-semibold text-slate-900 shrink-0">
                      {formatRupiah(it.unitPrice * it.qty)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="border-t border-blue-200/70 pt-2.5 flex items-center justify-between font-extrabold text-slate-900">
                <span>Total Pembayaran</span>
                <span className="font-mono-num text-[#1d5bd6]">
                  {formatRupiah(submittedOrder.total)}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setStep('catalog')}
              className="w-full rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white font-extrabold py-3 text-sm transition"
            >
              Pesan Lagi
            </button>
          </div>
        </main>
      )}

      {/* PRODUCT OPTIONS MODAL (Variants / Modifiers / Percetakan P x L) */}
      {configProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs">
          <form
            onSubmit={confirmProductModalAdd}
            className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base font-extrabold text-slate-900 truncate">
                  {configProduct.name}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">{configProduct.category}</p>
              </div>
              <button
                type="button"
                onClick={() => setConfigProduct(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto pos-scroll space-y-4">
              {storefront.businessType === 'percetakan' &&
                configProduct.printPricingMode === 'area' && (
                  <div className="rounded-xl bg-blue-50/70 border border-blue-200 p-3.5 space-y-3">
                    <p className="text-xs font-extrabold text-[#1d5bd6]">
                      Ukuran Cetak (Panjang × Lebar)
                    </p>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Panjang
                        </label>
                        <input
                          type="number"
                          step="any"
                          min="0.01"
                          value={optPrintLength}
                          onChange={(e) => setOptPrintLength(e.target.value)}
                          className="w-full rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Lebar
                        </label>
                        <input
                          type="number"
                          step="any"
                          min="0.01"
                          value={optPrintWidth}
                          onChange={(e) => setOptPrintWidth(e.target.value)}
                          className="w-full rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Satuan
                        </label>
                        <select
                          value={optPrintUnit}
                          onChange={(e) => setOptPrintUnit(e.target.value as PrintUnit)}
                          className="w-full rounded-xl border border-blue-200 bg-white px-2.5 py-2 text-sm font-bold"
                        >
                          <option value="m">Meter (M)</option>
                          <option value="cm">CM</option>
                        </select>
                      </div>
                    </div>
                    {modalAreaEstimate && (
                      <div className="rounded-xl bg-white border border-blue-200/80 px-3 py-2.5 text-xs space-y-1">
                        <div className="flex items-center justify-between text-slate-600">
                          <span>Estimasi Luas</span>
                          <span className="font-mono-num font-bold text-slate-900">
                            {modalAreaEstimate.billedAreaM2} m²
                            {modalAreaEstimate.minApplied
                              ? ` (min. ${modalAreaEstimate.minArea} m²)`
                              : ''}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-slate-600">
                          <span>Harga / m²</span>
                          <span className="font-mono-num font-semibold text-slate-800">
                            {formatRupiah(modalAreaEstimate.pricePerM2)}
                          </span>
                        </div>
                        <div className="border-t border-blue-100 pt-1.5 flex items-center justify-between">
                          <span className="font-bold text-[#1549b8]">
                            Estimasi Subtotal ({optQty}x)
                          </span>
                          <span className="font-mono-num font-extrabold text-[#1d5bd6]">
                            {formatRupiah(modalAreaEstimate.totalEstimate)}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                )}

              {configProduct.variants && configProduct.variants.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-extrabold text-slate-800">
                    {configProduct.variantAttributeName || 'Pilih Varian / Bahan'}
                  </p>
                  <div className="space-y-1.5">
                    {configProduct.variants.map((v) => {
                      const active = optVariant?.id === v.id;
                      const vPrice = Math.max(0, (configProduct.price || 0) + (v.priceDelta || 0));
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => setOptVariant(v)}
                          className={`w-full rounded-xl border px-3.5 py-2.5 flex items-center justify-between text-xs transition ${
                            active
                              ? 'border-[#1d5bd6] bg-blue-50/70 font-bold text-slate-900'
                              : 'border-slate-200 text-slate-700'
                          }`}
                        >
                          <span>{v.name}</span>
                          <span className="font-mono-num text-[#1d5bd6] font-bold">
                            {formatRupiah(vPrice)}
                            {storefront.businessType === 'percetakan' &&
                            configProduct.printPricingMode === 'area'
                              ? '/m²'
                              : ''}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {configProduct.modifiers && configProduct.modifiers.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-extrabold text-slate-800">
                    {isPercetakan
                      ? 'Finishing / Tambahan'
                      : biz === 'jasa'
                      ? 'Layanan Tambahan'
                      : isFnb
                      ? 'Tambahan / Topping'
                      : 'Tambahan / Opsional'}
                  </p>
                  <div className="space-y-1.5">
                    {configProduct.modifiers.map((m) => {
                      const checked = optModifiers.some((om) => om.id === m.id);
                      return (
                        <label
                          key={m.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs cursor-pointer"
                        >
                          <span className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setOptModifiers((prev) => [
                                    ...prev,
                                    { id: m.id, name: m.name, price: m.price, qty: 1 },
                                  ]);
                                } else {
                                  setOptModifiers((prev) =>
                                    prev.filter((om) => om.id !== m.id)
                                  );
                                }
                              }}
                              className="w-4 h-4 accent-[#1d5bd6]"
                            />
                            <span className="font-semibold text-slate-800">{m.name}</span>
                          </span>
                          <span className="font-mono-num text-slate-600">
                            +{formatRupiah(m.price)}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Catatan (Opsional)
                </label>
                <input
                  type="text"
                  value={optNote}
                  onChange={(e) => setOptNote(e.target.value)}
                  placeholder={
                    isPercetakan
                      ? 'Contoh: Finishing mata ayam, laminasi doff, potong pas'
                      : biz === 'jasa'
                      ? 'Contoh: Wangi khusus / instruksi pengerjaan'
                      : isFnb
                      ? 'Contoh: Sedikit es / tidak pedas'
                      : 'Contoh: Warna / ukuran / catatan untuk kasir'
                  }
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs focus:border-slate-400 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-between pt-2">
                <div className="inline-flex items-center gap-2 rounded-xl border border-slate-200 p-1">
                  <button
                    type="button"
                    onClick={() => setOptQty((q) => Math.max(1, q - 1))}
                    className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="w-8 text-center text-sm font-extrabold font-mono-num">
                    {optQty}
                  </span>
                  <button
                    type="button"
                    onClick={() => setOptQty((q) => q + 1)}
                    className="w-8 h-8 rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] text-white flex items-center justify-center"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>

                <button
                  type="submit"
                  className="rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white font-extrabold px-5 py-3 text-xs transition"
                >
                  + Tambah ke Keranjang
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* CUSTOMER PHONE / MASUK MODAL */}
      {phoneModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl bg-white shadow-2xl p-6 space-y-4 relative">
            <button
              type="button"
              onClick={() => setPhoneModalOpen(false)}
              className="absolute right-4 top-4 text-slate-400 hover:text-slate-700"
            >
              <X className="w-5 h-5" />
            </button>

            <h3 className="text-xl font-extrabold text-[#1d5bd6] text-center tracking-wide pt-1">
              MASUK
            </h3>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Pemesan
                </label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Nama panggilan"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#1d5bd6] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Masukkan No. HP
                </label>
                <input
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="08xxxxxxxxxx"
                  className="w-full rounded-xl border-2 border-blue-200 px-3.5 py-2.5 text-sm font-mono-num focus:border-[#1d5bd6] focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={() => {
                  if (storefront.requirePhone && !customerPhone.trim()) return;
                  setHasIdentifiedOrSkipped(true);
                  setPhoneModalOpen(false);
                  if (phoneModalMode === 'checkout') setStep('payment');
                }}
                className="w-full rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white font-extrabold py-3 text-sm transition"
              >
                MASUK
              </button>

              {!storefront.requirePhone && (
                <button
                  type="button"
                  onClick={() => {
                    setHasIdentifiedOrSkipped(true);
                    setPhoneModalOpen(false);
                    if (phoneModalMode === 'checkout') setStep('payment');
                  }}
                  className="w-full text-center text-xs font-bold text-[#1d5bd6] hover:underline py-1"
                >
                  Lewati
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* OUTLET INFO MODAL */}
      {showOutletInfoModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">{storefront.outletName}</h3>
              <button
                type="button"
                onClick={() => setShowOutletInfoModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-2.5 text-xs text-slate-600">
              <p className="flex items-start gap-2">
                <MapPin className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                <span>{storefront.outletAddress || 'Alamat outlet belum diatur'}</span>
              </p>
              {storefront.outletPhone && (
                <p className="flex items-center gap-2 font-mono-num">
                  <Phone className="w-4 h-4 text-slate-400 shrink-0" />
                  <span>{storefront.outletPhone}</span>
                </p>
              )}
              <p className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-slate-400 shrink-0" />
                <span>Jam Buka: {storefront.openHours || '08:00 - 22:00'}</span>
              </p>
            </div>
          </div>
        </div>
      )}

      {/* FOOTER */}
      <footer className="mt-auto border-t border-blue-200/70 bg-white/90 px-4 py-4 text-center text-[11px] text-slate-500">
        © {new Date().getFullYear()} {storefront.outletName} · Order Online (/order-online/{storefront.slug})
      </footer>
    </div>
  );
};
