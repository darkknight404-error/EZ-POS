import React, { useEffect, useMemo, useState } from 'react';
import { Image as ImageIcon, Trash2, X } from 'lucide-react';
import { usePOS } from '../context/POSContext';
import {
  BundleItem,
  CommissionType,
  PrintPricingMode,
  PrintPriceTier,
  PrintUnit,
  Product,
  ProductModifier,
  ProductType,
  ProductUnitOption,
  ProductVariant,
  RecipeItem,
  WholesaleTier,
} from '../types/pos';
import { getBusinessFeatures } from '../utils/businessMode';
import { compressImageFile, formatRupiah, uid } from '../utils/format';
import { applyPriceCategoryRule } from '../utils/pricing';
import { getProductType, getUnitFactorToBase } from '../utils/stock';

const DEFAULT_CATEGORIES_BY_BUSINESS: Record<string, string[]> = {
  fnb: ['Makanan', 'Minuman', 'Snack', 'Tambahan'],
  retail: ['Atasan', 'Bawahan', 'Parfum & Kosmetik', 'Aksesoris'],
  toko_umum: ['Umum', 'Makanan & Minuman', 'Kebutuhan Harian', 'Sembako'],
  jasa: ['Doorsmeer / Cuci', 'Pangkas Rambut', 'Laundry', 'Perawatan / Servis'],
  percetakan: [
    'Spanduk & Banner',
    'Stiker & Label',
    'Brosur & Cetak Kertas',
    'Kartu Nama & ID',
    'Merchandise & Custom',
    'Finishing & Jasa',
  ],
};

interface ProductEditorModalProps {
  open: boolean;
  product: Product | null;
  onClose: () => void;
}

function buildEditableProduct(
  prod: Product | null,
  productsCount: number,
  defaultCategory: string,
  isPercetakan = false
): Product {
  if (prod) {
    const inferredType = getProductType(prod);
    const initIds =
      prod.printerAreaIds && prod.printerAreaIds.length > 0
        ? [...prod.printerAreaIds]
        : prod.printerAreaId && prod.printerAreaId !== 'none'
        ? [prod.printerAreaId]
        : [];
    return {
      ...prod,
      productType: inferredType,
      trackStock: inferredType === 'stocked',
      showInPOS: prod.showInPOS !== false,
      available: prod.available !== false,
      printerAreaIds: initIds,
      variants: prod.variants
        ? prod.variants.map((v) => ({
            ...v,
            ...(v.categoryPrices ? { categoryPrices: { ...v.categoryPrices } } : {}),
          }))
        : [],
      modifiers: prod.modifiers ? prod.modifiers.map((m) => ({ ...m })) : [],
      modifierRequired: Boolean(prod.modifierRequired),
      modifierMax: Math.max(0, Math.round(Number(prod.modifierMax) || 0)),
      recipe: prod.recipe ? prod.recipe.map((r) => ({ ...r })) : [],
      isBundle: inferredType === 'bundle',
      bundleItems: prod.bundleItems ? prod.bundleItems.map((b) => ({ ...b })) : [],
      commissionEnabled: Boolean(prod.commissionEnabled),
      commissionType: prod.commissionType || 'percent',
      commissionValue: prod.commissionValue ?? 0,
      printPricingMode: prod.printPricingMode || 'fixed',
      printDefaultUnit: prod.printDefaultUnit || 'm',
      printDefaultLength: prod.printDefaultLength ?? 1,
      printDefaultWidth: prod.printDefaultWidth ?? 1,
      printMinAreaM2: prod.printMinAreaM2 ?? 0,
      printTiers: prod.printTiers ? prod.printTiers.map((t) => ({ ...t })) : [],
      allowNego: Boolean(prod.allowNego),
      minNegoPrice: prod.minNegoPrice ?? 0,
      multiUnits: prod.multiUnits ? prod.multiUnits.map((u) => ({ ...u })) : [],
      wholesaleTiers: prod.wholesaleTiers ? prod.wholesaleTiers.map((t) => ({ ...t })) : [],
      ...(prod.categoryPrices ? { categoryPrices: { ...prod.categoryPrices } } : {}),
    };
  }
  const nextNum = String(productsCount + 1).padStart(6, '0');
  return {
    id: uid('prd'),
    sku: nextNum,
    name: '',
    category: defaultCategory || 'Umum',
    price: isPercetakan ? 25000 : 15000,
    cost: isPercetakan ? 10000 : 6000,
    stock: 50,
    unit: isPercetakan ? 'm²' : 'porsi',
    favorite: false,
    available: true,
    showInPOS: true,
    trackStock: true,
    productType: 'stocked',
    color: '#1d5bd6',
    printerAreaId: '',
    printerAreaIds: [],
    variants: [],
    modifiers: [],
    modifierRequired: false,
    modifierMax: 0,
    recipe: [],
    isBundle: false,
    bundleItems: [],
    commissionEnabled: false,
    commissionType: 'percent',
    commissionValue: 10,
    printPricingMode: 'fixed',
    printDefaultUnit: 'm',
    printDefaultLength: 1,
    printDefaultWidth: 1,
    printMinAreaM2: 0,
    printTiers: [],
    allowNego: false,
    minNegoPrice: 0,
    multiUnits: [],
    wholesaleTiers: [],
  };
}

export const ProductEditorModal: React.FC<ProductEditorModalProps> = ({
  open,
  product,
  onClose,
}) => {
  const { state, upsertProduct, notify } = usePOS();
  const businessFeatures = getBusinessFeatures(state.settings);
  const { supportsPrinterAreas, isPercetakan } = businessFeatures;

  const categorySuggestions = useMemo(() => {
    const existing = Array.from(
      new Set(state.products.map((p) => p.category.trim()).filter(Boolean))
    );
    const bizDefaults =
      DEFAULT_CATEGORIES_BY_BUSINESS[businessFeatures.businessType] ||
      DEFAULT_CATEGORIES_BY_BUSINESS.retail;
    return Array.from(new Set([...existing, 'Promo', ...bizDefaults]));
  }, [state.products, businessFeatures.businessType]);

  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [varPriceInputs, setVarPriceInputs] = useState<Record<string, string>>({});
  const [numInputs, setNumInputs] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) {
      setEditingProduct(null);
      setVarPriceInputs({});
      setNumInputs({});
      return;
    }
    setEditingProduct(
      buildEditableProduct(
        product,
        state.products.length,
        categorySuggestions[0] || 'Umum',
        isPercetakan
      )
    );
    setVarPriceInputs({});
    setNumInputs({});
  }, [open, product]);

  const getNumInputVal = (key: string, num: number | undefined, blankIfZero = false) => {
    if (numInputs[key] !== undefined) return numInputs[key];
    if (num === undefined || num === null) return '';
    if (blankIfZero && num === 0) return '';
    return String(num);
  };

  const clearNumInput = (key: string) => {
    setNumInputs((prev) => {
      if (!(key in prev)) return prev;
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
  };

  if (!open || !editingProduct) return null;

  const isExisting = state.products.some((p) => p.id === editingProduct.id);

  const handleSaveProduct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct.name.trim() || !editingProduct.sku.trim()) {
      notify('SKU dan Nama Produk wajib diisi.', 'error');
      return;
    }
    const rawNamedVariants = (editingProduct.variants || []).filter((v) => v.name.trim());
    let finalPrice = Math.max(0, Number(editingProduct.price) || 0);
    let cleanVariants: ProductVariant[] | undefined = undefined;
    if (rawNamedVariants.length > 0) {
      const resolvedPrices = rawNamedVariants.map((v) => {
        const typed = varPriceInputs[v.id];
        if (typed !== undefined) {
          return Math.max(0, Number(typed) || 0);
        }
        return Math.max(0, (editingProduct.price || 0) + (v.priceDelta || 0));
      });
      finalPrice = Math.min(...resolvedPrices);
      cleanVariants = rawNamedVariants.map((v, i) => ({
        ...v,
        name: v.name.trim(),
        priceDelta: resolvedPrices[i] - finalPrice,
      }));
    }
    const cleanModifiers = (editingProduct.modifiers || [])
      .filter((m) => m.name.trim())
      .map((m) => ({ ...m, name: m.name.trim(), price: Math.max(0, Number(m.price) || 0) }));
    const cleanRecipe = (editingProduct.recipe || []).filter(
      (r) => r.ingredientId && r.qty > 0
    );
    const cleanBundleItems = (editingProduct.bundleItems || []).filter(
      (b) => b.productId && b.productId !== editingProduct.id && b.qty > 0
    );
    const chosenType: ProductType =
      editingProduct.productType ||
      (editingProduct.isBundle || cleanBundleItems.length > 0
        ? 'bundle'
        : editingProduct.trackStock === false
        ? 'regular'
        : 'stocked');
    const isNone = editingProduct.printerAreaId === 'none';
    const cleanAreaIds = isNone
      ? []
      : Array.from(new Set((editingProduct.printerAreaIds || []).filter((id) => id && id !== 'none')));
    const commEnabled = Boolean(editingProduct.commissionEnabled);
    const commType: CommissionType = editingProduct.commissionType || 'percent';
    const commVal =
      commType === 'percent'
        ? Math.min(100, Math.max(0, Number(editingProduct.commissionValue) || 0))
        : Math.max(0, Math.round(Number(editingProduct.commissionValue) || 0));

    const cleanTiers = (editingProduct.printTiers || [])
      .filter((t) => Number(t.minQty) > 0 && Number(t.unitPrice) >= 0)
      .map((t) => ({
        minQty: Math.max(1, Math.round(Number(t.minQty) || 1)),
        unitPrice: Math.max(0, Math.round(Number(t.unitPrice) || 0)),
        ...(t.label?.trim() ? { label: t.label.trim() } : {}),
      }))
      .sort((a, b) => a.minQty - b.minQty);

    const trackedVariantSum =
      chosenType === 'stocked' &&
      cleanVariants &&
      cleanVariants.some((v) => typeof v.stock === 'number' && Number.isFinite(v.stock))
        ? Math.round(
            cleanVariants.reduce(
              (s, v) => s + (typeof v.stock === 'number' ? Math.max(0, v.stock) : 0),
              0
            ) * 100
          ) / 100
        : undefined;

    const cleanMultiUnits: ProductUnitOption[] = (editingProduct.multiUnits || [])
      .filter((u) => u.name.trim())
      .map((u) => {
        const mode: 'sub' | 'super' = u.ratioMode === 'super' ? 'super' : 'sub';
        const ratio = Math.max(1, Number(u.displayRatio) || 1);
        const factor = mode === 'sub' ? 1 / ratio : ratio;
        return {
          id: u.id || uid('unit'),
          name: u.name.trim(),
          ratioMode: mode,
          displayRatio: ratio,
          baseUnitsPerUnit: Math.round(factor * 1000000) / 1000000,
          price: Math.max(0, Math.round(Number(u.price) || 0)),
          ...(u.cost !== undefined && Number(u.cost) > 0
            ? { cost: Math.round(Number(u.cost) || 0) }
            : {}),
          ...(u.sku?.trim() ? { sku: u.sku.trim() } : {}),
        };
      });

    const cleanWholesaleTiers: WholesaleTier[] = (editingProduct.wholesaleTiers || [])
      .filter((t) => Number(t.minQty) > 0 && Number(t.unitPrice) >= 0)
      .map((t) => ({
        id: t.id || uid('ws'),
        minQty: Math.max(1, Math.round(Number(t.minQty) || 1)),
        unitPrice: Math.max(0, Math.round(Number(t.unitPrice) || 0)),
        ...(t.label?.trim() ? { label: t.label.trim() } : {}),
        ...(t.unitId ? { unitId: t.unitId } : {}),
      }))
      .sort((a, b) => a.minQty - b.minQty);

    upsertProduct({
      ...editingProduct,
      name: editingProduct.name.trim(),
      sku: editingProduct.sku.trim(),
      price: finalPrice,
      stock:
        trackedVariantSum !== undefined
          ? trackedVariantSum
          : Math.max(0, Number(editingProduct.stock) || 0),
      productType: chosenType,
      trackStock: chosenType === 'stocked',
      showInPOS: editingProduct.showInPOS !== false,
      available: editingProduct.available !== false,
      printerAreaId: isNone ? 'none' : cleanAreaIds[0] || '',
      printerAreaIds: isNone ? [] : cleanAreaIds.length > 0 ? cleanAreaIds : undefined,
      variants: cleanVariants,
      modifiers: cleanModifiers.length ? cleanModifiers : undefined,
      modifierRequired:
        cleanModifiers.length > 0 ? Boolean(editingProduct.modifierRequired) : undefined,
      modifierMax:
        cleanModifiers.length > 0
          ? Math.max(0, Math.round(Number(editingProduct.modifierMax) || 0))
          : undefined,
      recipe: cleanRecipe.length ? cleanRecipe : undefined,
      isBundle: chosenType === 'bundle',
      bundleItems:
        chosenType === 'bundle' && cleanBundleItems.length ? cleanBundleItems : undefined,
      commissionEnabled: commEnabled,
      commissionType: commType,
      commissionValue: commEnabled ? commVal : 0,
      allowNego: Boolean(editingProduct.allowNego),
      minNegoPrice:
        editingProduct.allowNego && Number(editingProduct.minNegoPrice) > 0
          ? Math.round(Number(editingProduct.minNegoPrice))
          : undefined,
      multiUnits: cleanMultiUnits.length > 0 ? cleanMultiUnits : undefined,
      wholesaleTiers: cleanWholesaleTiers.length > 0 ? cleanWholesaleTiers : undefined,
      ...(isPercetakan
        ? {
            printPricingMode: editingProduct.printPricingMode || 'fixed',
            printDefaultUnit: editingProduct.printDefaultUnit || 'm',
            printDefaultLength: Math.max(0.01, Number(editingProduct.printDefaultLength) || 1),
            printDefaultWidth: Math.max(0.01, Number(editingProduct.printDefaultWidth) || 1),
            printMinAreaM2: Math.max(0, Number(editingProduct.printMinAreaM2) || 0),
            printTiers: cleanTiers.length > 0 ? cleanTiers : undefined,
          }
        : {}),
      categoryPrices:
        editingProduct.categoryPrices &&
        Object.keys(editingProduct.categoryPrices).length > 0
          ? editingProduct.categoryPrices
          : undefined,
    });
    setVarPriceInputs({});
    setNumInputs({});
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-md">
      <form
        onSubmit={handleSaveProduct}
        className="w-full max-w-2xl rounded-2xl bg-white/82 backdrop-blur-2xl border border-white/85 ring-1 ring-blue-200/50 shadow-[0_24px_60px_rgba(15,23,42,0.22)] overflow-hidden flex flex-col max-h-[92vh]"
      >
        <div className="px-5 py-4 border-b border-blue-200/50 flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-900">
            {isExisting ? 'Edit Produk & Resep' : 'Tambah Produk Baru'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto pos-scroll space-y-4">
          {/* Photo Upload + Basic Fields */}
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="shrink-0 flex flex-col items-center gap-2">
              {editingProduct.image ? (
                <img
                  src={editingProduct.image}
                  alt="Foto Produk"
                  className="w-24 h-24 rounded-2xl object-cover border border-white/85 ring-1 ring-blue-200/40 bg-white/55"
                />
              ) : (
                <div className="w-24 h-24 rounded-2xl bg-white/90 border border-white/85 ring-1 ring-blue-200/40 flex items-center justify-center text-slate-400">
                  <ImageIcon className="w-8 h-8" />
                </div>
              )}
              <label className="cursor-pointer rounded-lg border border-white/85 ring-1 ring-blue-200/40 bg-white/55 hover:border-[#1d5bd6] px-2.5 py-1.5 text-[11px] font-bold text-[#1d5bd6]">
                Upload Foto
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const dataUrl = await compressImageFile(f, 360, 0.8);
                    setEditingProduct((p) => (p ? { ...p, image: dataUrl } : p));
                  }}
                />
              </label>
              <input
                type="url"
                value={
                  editingProduct.image && !editingProduct.image.startsWith('data:')
                    ? editingProduct.image
                    : ''
                }
                onChange={(e) =>
                  setEditingProduct((p) => (p ? { ...p, image: e.target.value } : p))
                }
                placeholder="Atau link URL foto..."
                className="w-28 rounded-lg border border-white/85 ring-1 ring-blue-200/40 bg-white/55 px-2 py-1 text-[10px] focus:border-[#1d5bd6] focus:outline-none"
              />
            </div>

            <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">SKU</label>
                <input
                  type="text"
                  required
                  value={editingProduct.sku}
                  onChange={(e) =>
                    setEditingProduct((p) => (p ? { ...p, sku: e.target.value } : p))
                  }
                  className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm font-mono-num min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Kategori
                </label>
                <input
                  type="text"
                  required
                  list="ezpos-cat-suggestions"
                  value={editingProduct.category}
                  onChange={(e) =>
                    setEditingProduct((p) => (p ? { ...p, category: e.target.value } : p))
                  }
                  placeholder="Ketik atau pilih kategori..."
                  className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm min-h-[42px]"
                />
                <datalist id="ezpos-cat-suggestions">
                  {categorySuggestions.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Menu / Produk
                </label>
                <input
                  type="text"
                  required
                  value={editingProduct.name}
                  onChange={(e) =>
                    setEditingProduct((p) => (p ? { ...p, name: e.target.value } : p))
                  }
                  className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm min-h-[42px]"
                />
              </div>

              {/* POS Visibility & Availability Status */}
              <div className="sm:col-span-2 grid grid-cols-1 gap-3 pt-1">
                <div className="rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/75 p-3 space-y-2.5">
                  <label className="block text-xs font-bold text-slate-800">
                    Ketersediaan di Layar POS Kasir
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setEditingProduct((p) => (p ? { ...p, showInPOS: true } : p))
                      }
                      className={`rounded-xl border px-3 py-2.5 text-left transition min-h-[44px] ${
                        editingProduct.showInPOS !== false
                          ? 'border-[#1d5bd6] bg-blue-50 text-[#1d5bd6]'
                          : 'border-white/85 ring-1 ring-blue-200/40 bg-white/80 text-slate-700 hover:border-blue-200/75'
                      }`}
                    >
                      <p className="text-xs font-bold">Tampil di POS</p>
                      <p className="text-[11px] opacity-80">
                        Muncul di katalog order kasir
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingProduct((p) => (p ? { ...p, showInPOS: false } : p))
                      }
                      className={`rounded-xl border px-3 py-2.5 text-left transition min-h-[44px] ${
                        editingProduct.showInPOS === false
                          ? 'border-amber-500 bg-amber-50 text-amber-900'
                          : 'border-white/85 ring-1 ring-blue-200/40 bg-white/80 text-slate-700 hover:border-blue-200/75'
                      }`}
                    >
                      <p className="text-xs font-bold">Sembunyikan di POS</p>
                      <p className="text-[11px] opacity-80">
                        Disembunyikan dari kasir (khusus BO / komponen)
                      </p>
                    </button>
                  </div>

                  {editingProduct.showInPOS !== false && (
                    <div className="pt-1 border-t border-blue-100/80 space-y-1.5">
                      <label className="block text-[11px] font-bold text-slate-700">
                        Status Menu saat Ini di Kasir
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setEditingProduct((p) => (p ? { ...p, available: true } : p))
                          }
                          className={`rounded-xl border px-3 py-2 text-left transition min-h-[40px] ${
                            editingProduct.available !== false
                              ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                              : 'border-slate-200 bg-white text-slate-600 hover:border-emerald-300'
                          }`}
                        >
                          <p className="text-xs font-bold">Menu Tersedia</p>
                          <p className="text-[10px] opacity-80">Bisa langsung dipesan kasir</p>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setEditingProduct((p) => (p ? { ...p, available: false } : p))
                          }
                          className={`rounded-xl border px-3 py-2 text-left transition min-h-[40px] ${
                            editingProduct.available === false
                              ? 'border-red-500 bg-red-50 text-red-700'
                              : 'border-slate-200 bg-white text-slate-600 hover:border-red-300'
                          }`}
                        >
                          <p className="text-xs font-bold">Produk Habis</p>
                          <p className="text-[10px] opacity-80">
                            Tampil label &ldquo;Produk Habis&rdquo; di menu kasir
                          </p>
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/75 p-3 space-y-2">
                  <label className="block text-xs font-bold text-slate-800">
                    {isPercetakan
                      ? 'Tipe Produk Cetak & Stok Bahan'
                      : 'Jenis Produk & Pengelolaan Stok'}
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(
                      [
                        {
                          type: 'regular' as ProductType,
                          title: isPercetakan ? 'Jasa / Non-Stok' : 'Produk Biasa',
                          desc: isPercetakan
                            ? 'Tanpa potong stok bahan otomatis'
                            : 'Tidak di-stok (tanpa potong stok)',
                        },
                        {
                          type: 'stocked' as ProductType,
                          title: isPercetakan ? 'Pakai Stok Bahan' : 'Produk Stok',
                          desc: isPercetakan
                            ? 'Stok m² / lembar terpotong otomatis'
                            : 'Di-stok & dipotong otomatis saat terjual',
                        },
                        {
                          type: 'bundle' as ProductType,
                          title: isPercetakan ? 'Paket Cetak' : 'Produk Bundle',
                          desc: isPercetakan
                            ? 'Gabungan beberapa item cetak'
                            : 'Paket menu (stok ikut komponen)',
                        },
                      ] as const
                    ).map((opt) => {
                      const currentType = getProductType(editingProduct);
                      const selected = currentType === opt.type;
                      return (
                        <button
                          key={opt.type}
                          type="button"
                          onClick={() =>
                            setEditingProduct((p) =>
                              p
                                ? {
                                    ...p,
                                    productType: opt.type,
                                    trackStock: opt.type === 'stocked',
                                    isBundle: opt.type === 'bundle',
                                  }
                                : p
                            )
                          }
                          className={`rounded-xl border px-3 py-2.5 text-left transition min-h-[54px] ${
                            selected
                              ? 'border-[#1d5bd6] bg-blue-50 text-[#1d5bd6]'
                              : 'border-white/85 ring-1 ring-blue-200/40 bg-white/70 text-slate-700 hover:border-blue-200/75'
                          }`}
                        >
                          <p className="text-xs font-bold">{opt.title}</p>
                          <p className="text-[11px] opacity-80 leading-snug mt-0.5">
                            {opt.desc}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
              {supportsPrinterAreas && (
                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-semibold text-slate-700">
                      Printer Area / Tenant Tujuan (Centang per Produk)
                    </label>
                    {(editingProduct.printerAreaIds?.length ||
                      editingProduct.printerAreaId === 'none') && (
                      <button
                        type="button"
                        onClick={() =>
                          setEditingProduct((p) =>
                            p ? { ...p, printerAreaId: '', printerAreaIds: [] } : p
                          )
                        }
                        className="text-[11px] font-bold text-[#1d5bd6] hover:underline"
                      >
                        Reset ke Otomatis Kategori
                      </button>
                    )}
                  </div>

                  <div className="rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/90 p-3 space-y-2">
                    <div className="flex flex-wrap gap-2">
                      {state.printerAreas.map((pa) => {
                        const isNone = editingProduct.printerAreaId === 'none';
                        const checked =
                          !isNone && (editingProduct.printerAreaIds || []).includes(pa.id);
                        return (
                          <label
                            key={pa.id}
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer select-none ${
                              checked
                                ? 'border-[#1d5bd6] bg-blue-50 text-[#1d5bd6]'
                                : 'border-white/85 ring-1 ring-blue-200/40 bg-white/70 text-slate-700 hover:bg-white/70'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setEditingProduct((p) => {
                                  if (!p) return p;
                                  const current = p.printerAreaIds || [];
                                  const next = e.target.checked
                                    ? Array.from(new Set([...current, pa.id]))
                                    : current.filter((x) => x !== pa.id);
                                  return {
                                    ...p,
                                    printerAreaId: next[0] || '',
                                    printerAreaIds: next,
                                  };
                                })
                              }
                              className="w-4 h-4 accent-[#1d5bd6]"
                            />
                            <span>
                              {pa.tenantName} — {pa.name} ({pa.connectionType})
                            </span>
                          </label>
                        );
                      })}

                      <label
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer select-none ${
                          editingProduct.printerAreaId === 'none'
                            ? 'border-red-300 bg-red-50 text-red-600'
                            : 'border-white/85 ring-1 ring-blue-200/40 bg-white/70 text-slate-600 hover:bg-white/70'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={editingProduct.printerAreaId === 'none'}
                          onChange={(e) =>
                            setEditingProduct((p) =>
                              p
                                ? {
                                    ...p,
                                    printerAreaId: e.target.checked ? 'none' : '',
                                    printerAreaIds: [],
                                  }
                                : p
                            )
                          }
                          className="w-4 h-4 accent-red-600"
                        />
                        <span>Tidak Cetak Tenant</span>
                      </label>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {editingProduct.printerAreaId === 'none'
                        ? 'Produk ini tidak akan mencetak tiket ke tenant manapun.'
                        : (editingProduct.printerAreaIds?.length || 0) > 0
                        ? `Dicentang khusus ke ${editingProduct.printerAreaIds?.length} printer area.`
                        : 'Belum ada yang dicentang khusus — otomatis mengikuti kategori printer area.'}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {(editingProduct.variants || []).length > 0
                  ? 'Harga Jual (Per Varian)'
                  : 'Harga Jual'}
              </label>
              {(editingProduct.variants || []).length > 0 ? (
                (() => {
                  const varPrices = (editingProduct.variants || []).map((v) =>
                    varPriceInputs[v.id] !== undefined
                      ? Math.max(0, Number(varPriceInputs[v.id]) || 0)
                      : Math.max(0, (editingProduct.price || 0) + (v.priceDelta || 0))
                  );
                  const minVarP = Math.min(...varPrices);
                  const maxVarP = Math.max(...varPrices);
                  return (
                    <>
                      <div className="w-full rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/90 px-3 py-2 text-sm font-mono-num font-bold text-slate-600 min-h-[42px] flex items-center truncate">
                        {minVarP === maxVarP
                          ? formatRupiah(minVarP)
                          : `${formatRupiah(minVarP)} – ${formatRupiah(maxVarP)}`}
                      </div>
                      <p className="text-[10px] text-slate-500 mt-1">
                        Harga diatur di kolom varian di bawah
                      </p>
                    </>
                  );
                })()
              ) : (
                <input
                  type="number"
                  min={0}
                  value={getNumInputVal('price', editingProduct.price)}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setNumInputs((prev) => ({ ...prev, price: raw }));
                    setEditingProduct((p) =>
                      p ? { ...p, price: raw === '' ? 0 : Math.max(0, Number(raw) || 0) } : p
                    );
                  }}
                  onBlur={() => clearNumInput('price')}
                  className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm font-mono-num min-h-[42px]"
                />
              )}
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">HPP</label>
              <input
                type="number"
                min={0}
                value={getNumInputVal('cost', editingProduct.cost)}
                onChange={(e) => {
                  const raw = e.target.value;
                  setNumInputs((prev) => ({ ...prev, cost: raw }));
                  setEditingProduct((p) =>
                    p ? { ...p, cost: raw === '' ? 0 : Math.max(0, Number(raw) || 0) } : p
                  );
                }}
                onBlur={() => clearNumInput('cost')}
                className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm font-mono-num min-h-[42px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {getProductType(editingProduct) === 'stocked'
                  ? isPercetakan && editingProduct.printPricingMode === 'area'
                    ? 'Stok Total (m²)'
                    : 'Stok'
                  : 'Stok (Non-Aktif)'}
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                disabled={getProductType(editingProduct) !== 'stocked'}
                value={getNumInputVal('stock', editingProduct.stock)}
                onChange={(e) => {
                  const raw = e.target.value;
                  setNumInputs((prev) => ({ ...prev, stock: raw }));
                  setEditingProduct((p) =>
                    p ? { ...p, stock: raw === '' ? 0 : Math.max(0, Number(raw) || 0) } : p
                  );
                }}
                onBlur={() => clearNumInput('stock')}
                className={`w-full rounded-xl border px-3 py-2 text-sm font-mono-num min-h-[42px] ${
                  getProductType(editingProduct) !== 'stocked'
                    ? 'border-blue-200/65 bg-white/90 text-slate-400 cursor-not-allowed'
                    : 'border-blue-200/75 bg-white/75 focus:bg-white text-slate-900'
                }`}
              />
              {getProductType(editingProduct) !== 'stocked' && (
                <p className="text-[10px] text-slate-500 mt-1">
                  {getProductType(editingProduct) === 'bundle'
                    ? 'Mengikuti komponen bundle'
                    : 'Produk Biasa tidak memakai stok'}
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Satuan</label>
              <input
                type="text"
                value={editingProduct.unit}
                onChange={(e) =>
                  setEditingProduct((p) => (p ? { ...p, unit: e.target.value } : p))
                }
                placeholder={isPercetakan ? 'm² / pcs / lembar' : 'porsi / pcs'}
                className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm min-h-[42px]"
              />
            </div>
            {getProductType(editingProduct) === 'stocked' && (
              <div className="col-span-2 sm:col-span-4">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Minimum Stok (Peringatan Stok Menipis)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={getNumInputVal('minStock', editingProduct.minStock ?? 0, true)}
                  placeholder="0"
                  onChange={(e) => {
                    const raw = e.target.value;
                    setNumInputs((prev) => ({ ...prev, minStock: raw }));
                    setEditingProduct((p) =>
                      p ? { ...p, minStock: raw === '' ? 0 : Math.max(0, Number(raw) || 0) } : p
                    );
                  }}
                  onBlur={() => clearNumInput('minStock')}
                  className="w-full sm:w-44 rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm font-mono-num min-h-[40px]"
                />
              </div>
            )}
          </div>

          {/* Percetakan Print Pricing Mode Config (Exclusive to Percetakan) */}
          {isPercetakan && (
            <div className="rounded-xl border border-blue-200/80 bg-blue-50/45 p-3.5 space-y-3">
              <div>
                <p className="text-xs font-extrabold text-slate-900">
                  Kalkulasi Harga Cetak (Khusus Usaha Percetakan)
                </p>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Pilih cara hitung harga di kasir: harga tetap, hitung luas P × L (m²/cm²), atau harga bertingkat per QTY.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(
                  [
                    {
                      mode: 'fixed' as PrintPricingMode,
                      title: 'Harga Tetap',
                      desc: 'Harga per pcs / unit normal',
                    },
                    {
                      mode: 'area' as PrintPricingMode,
                      title: 'Luas P × L (m²/cm²)',
                      desc: 'Harga otomatis = P × L × Harga Bahan/m²',
                    },
                    {
                      mode: 'tiered' as PrintPricingMode,
                      title: 'Harga Bertingkat',
                      desc: 'Diskon grosir otomatis sesuai QTY',
                    },
                  ] as const
                ).map((opt) => {
                  const selected = (editingProduct.printPricingMode || 'fixed') === opt.mode;
                  return (
                    <button
                      key={opt.mode}
                      type="button"
                      onClick={() =>
                        setEditingProduct((p) => {
                          if (!p) return p;
                          return {
                            ...p,
                            printPricingMode: opt.mode,
                            unit:
                              opt.mode === 'area' && (!p.unit || p.unit === 'porsi' || p.unit === 'pcs')
                                ? 'm²'
                                : p.unit,
                          };
                        })
                      }
                      className={`rounded-xl border px-3 py-2 text-left transition ${
                        selected
                          ? 'border-[#1d5bd6] bg-white text-[#1d5bd6] ring-1 ring-[#1d5bd6]/30'
                          : 'border-slate-200 bg-white/75 hover:border-blue-300 text-slate-700'
                      }`}
                    >
                      <p className="text-xs font-bold">{opt.title}</p>
                      <p className="text-[10px] text-slate-500 mt-0.5 leading-snug">{opt.desc}</p>
                    </button>
                  );
                })}
              </div>

              {(editingProduct.printPricingMode || 'fixed') === 'area' && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Satuan Default
                    </label>
                    <select
                      value={editingProduct.printDefaultUnit || 'm'}
                      onChange={(e) =>
                        setEditingProduct((p) =>
                          p ? { ...p, printDefaultUnit: e.target.value as PrintUnit } : p
                        )
                      }
                      className="w-full rounded-lg border border-blue-200 bg-white px-2.5 py-2 text-xs font-bold min-h-[38px]"
                    >
                      <option value="m">Meter (M)</option>
                      <option value="cm">Sentimeter (CM)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Default P
                    </label>
                    <input
                      type="number"
                      min={0.01}
                      step="0.01"
                      value={getNumInputVal('printDefaultLength', editingProduct.printDefaultLength ?? 1)}
                      placeholder="1"
                      onChange={(e) => {
                        const raw = e.target.value;
                        setNumInputs((prev) => ({ ...prev, printDefaultLength: raw }));
                        const parsed = Number(raw);
                        setEditingProduct((p) =>
                          p
                            ? {
                                ...p,
                                printDefaultLength:
                                  raw === '' || !Number.isFinite(parsed) || parsed <= 0
                                    ? 1
                                    : parsed,
                              }
                            : p
                        );
                      }}
                      onBlur={() => clearNumInput('printDefaultLength')}
                      className="w-full rounded-lg border border-blue-200 bg-white px-2.5 py-2 text-xs font-mono-num min-h-[38px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Default L
                    </label>
                    <input
                      type="number"
                      min={0.01}
                      step="0.01"
                      value={getNumInputVal('printDefaultWidth', editingProduct.printDefaultWidth ?? 1)}
                      placeholder="1"
                      onChange={(e) => {
                        const raw = e.target.value;
                        setNumInputs((prev) => ({ ...prev, printDefaultWidth: raw }));
                        const parsed = Number(raw);
                        setEditingProduct((p) =>
                          p
                            ? {
                                ...p,
                                printDefaultWidth:
                                  raw === '' || !Number.isFinite(parsed) || parsed <= 0
                                    ? 1
                                    : parsed,
                              }
                            : p
                        );
                      }}
                      onBlur={() => clearNumInput('printDefaultWidth')}
                      className="w-full rounded-lg border border-blue-200 bg-white px-2.5 py-2 text-xs font-mono-num min-h-[38px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Min. Tagih (m²)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.1"
                      value={getNumInputVal('printMinAreaM2', editingProduct.printMinAreaM2 ?? 0, true)}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setNumInputs((prev) => ({ ...prev, printMinAreaM2: raw }));
                        setEditingProduct((p) =>
                          p
                            ? {
                                ...p,
                                printMinAreaM2: raw === '' ? 0 : Math.max(0, Number(raw) || 0),
                              }
                            : p
                        );
                      }}
                      onBlur={() => clearNumInput('printMinAreaM2')}
                      placeholder="0 = tanpa min"
                      className="w-full rounded-lg border border-blue-200 bg-white px-2.5 py-2 text-xs font-mono-num min-h-[38px]"
                    />
                  </div>
                  <p className="col-span-2 sm:col-span-4 text-[11px] text-[#1d5bd6] font-medium">
                    Harga Jual &amp; Varian Bahan di bawah berlaku sebagai tarif per m². Stok bahan (m²) terpotong otomatis sesuai luas P × L × Qty.
                  </p>
                </div>
              )}

              {(editingProduct.printPricingMode || 'fixed') === 'tiered' && (
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-700">
                      Tingkatan Harga Berdasarkan Jumlah (QTY)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingProduct((p) => {
                          if (!p) return p;
                          const next: PrintPriceTier[] = [
                            ...(p.printTiers || []),
                            { minQty: 50, unitPrice: Math.max(0, Math.round((p.price || 0) * 0.9)) },
                          ];
                          return { ...p, printTiers: next };
                        })
                      }
                      className="text-xs font-bold text-[#1d5bd6] hover:underline"
                    >
                      + Tambah Tingkat Qty
                    </button>
                  </div>
                  {(editingProduct.printTiers || []).length === 0 ? (
                    <p className="text-[11px] text-slate-500">
                      Belum ada aturan bertingkat. Klik &ldquo;+ Tambah Tingkat Qty&rdquo; (contoh: ≥50 pcs Rp 4.500, ≥100 pcs Rp 3.500).
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {(editingProduct.printTiers || []).map((t, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                          <div className="w-28">
                            <input
                              type="number"
                              min={1}
                              value={getNumInputVal(`tierMin_${idx}`, t.minQty)}
                              onChange={(e) => {
                                const raw = e.target.value;
                                setNumInputs((prev) => ({ ...prev, [`tierMin_${idx}`]: raw }));
                                setEditingProduct((p) => {
                                  if (!p) return p;
                                  const copy = [...(p.printTiers || [])];
                                  copy[idx] = {
                                    ...copy[idx],
                                    minQty:
                                      raw === ''
                                        ? 1
                                        : Math.max(1, Math.round(Number(raw) || 1)),
                                  };
                                  return { ...p, printTiers: copy };
                                });
                              }}
                              onBlur={() => clearNumInput(`tierMin_${idx}`)}
                              placeholder="Min Qty"
                              className="w-full rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-xs font-mono-num"
                            />
                          </div>
                          <div className="relative flex-1">
                            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                              Rp
                            </span>
                            <input
                              type="number"
                              min={0}
                              value={getNumInputVal(`tierPrice_${idx}`, t.unitPrice)}
                              onChange={(e) => {
                                const raw = e.target.value;
                                setNumInputs((prev) => ({ ...prev, [`tierPrice_${idx}`]: raw }));
                                setEditingProduct((p) => {
                                  if (!p) return p;
                                  const copy = [...(p.printTiers || [])];
                                  copy[idx] = {
                                    ...copy[idx],
                                    unitPrice:
                                      raw === ''
                                        ? 0
                                        : Math.max(0, Math.round(Number(raw) || 0)),
                                  };
                                  return { ...p, printTiers: copy };
                                });
                              }}
                              onBlur={() => clearNumInput(`tierPrice_${idx}`)}
                              placeholder="Harga/pcs"
                              className="w-full rounded-lg border border-blue-200 bg-white pl-8 pr-2.5 py-1.5 text-xs font-mono-num font-bold"
                            />
                          </div>
                          <input
                            type="text"
                            value={t.label || ''}
                            onChange={(e) =>
                              setEditingProduct((p) => {
                                if (!p) return p;
                                const copy = [...(p.printTiers || [])];
                                copy[idx] = { ...copy[idx], label: e.target.value };
                                return { ...p, printTiers: copy };
                              })
                            }
                            placeholder="Label opsional (cth: Partai)"
                            className="flex-1 rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-xs hidden sm:block"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setEditingProduct((p) =>
                                p
                                  ? {
                                      ...p,
                                      printTiers: (p.printTiers || []).filter(
                                        (_, i) => i !== idx
                                      ),
                                    }
                                  : p
                              )
                            }
                            className="p-1.5 text-red-500"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Percetakan Material / Bahan Selector (Prominent right under print pricing config) */}
          {isPercetakan && (
            <div className="rounded-xl border border-blue-200/80 bg-white/95 p-3.5 space-y-3 shadow-2xs">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-0.5 flex-1 min-w-[200px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-xs font-extrabold text-slate-900">
                      Pilihan Bahan Cetak (Misal: Bahan A, B, C)
                    </p>
                    <input
                      type="text"
                      value={editingProduct.variantAttributeName || ''}
                      onChange={(e) =>
                        setEditingProduct((p) =>
                          p ? { ...p, variantAttributeName: e.target.value } : p
                        )
                      }
                      placeholder="Label pilihan (cth: Bahan)"
                      className="w-40 rounded-lg border border-blue-200/70 bg-blue-50/40 px-2.5 py-1 text-xs focus:border-[#1d5bd6] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Tambahkan pilihan bahan dengan harga{' '}
                    {editingProduct.printPricingMode === 'area' ? 'per m²' : 'jual'} &amp; stok
                    masing-masing. Saat kasir tap produk (misal Cetak Banner 2×2), kasir langsung
                    pilih bahan yang dipakai.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {(editingProduct.variants || []).length === 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setEditingProduct((p) => {
                          if (!p) return p;
                          return {
                            ...p,
                            variantAttributeName: p.variantAttributeName || 'Bahan',
                            price: 25000,
                            variants: [
                              {
                                id: uid('var'),
                                name: 'Bahan A (Flexy 280gr)',
                                priceDelta: 0,
                                stock: 100,
                              },
                              {
                                id: uid('var'),
                                name: 'Bahan B (Flexy 340gr)',
                                priceDelta: 5000,
                                stock: 80,
                              },
                              {
                                id: uid('var'),
                                name: 'Bahan C (Korcin)',
                                priceDelta: 10000,
                                stock: 60,
                              },
                            ],
                          };
                        })
                      }
                      className="rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 px-2.5 py-1.5 text-[11px] font-bold text-[#1d5bd6]"
                    >
                      + Isi Contoh Bahan (A/B/C)
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setEditingProduct((p) => {
                        if (!p) return p;
                        const next: ProductVariant[] = [
                          ...(p.variants || []),
                          { id: uid('var'), name: '', priceDelta: 0 },
                        ];
                        return {
                          ...p,
                          variantAttributeName: p.variantAttributeName || 'Bahan',
                          variants: next,
                        };
                      })
                    }
                    className="rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] px-3 py-1.5 text-xs font-bold text-white"
                  >
                    + Tambah Bahan
                  </button>
                </div>
              </div>

              {(editingProduct.variants || []).length === 0 ? (
                <p className="rounded-lg border border-dashed border-blue-200 bg-blue-50/30 px-3 py-2 text-[11px] text-slate-500">
                  Belum ada pilihan bahan. Jika produk punya beberapa jenis bahan (misal Bahan A
                  Rp 25.000/m², Bahan B Rp 30.000/m², Bahan C Rp 35.000/m²), klik{' '}
                  <strong>+ Tambah Bahan</strong> atau <strong>+ Isi Contoh Bahan (A/B/C)</strong>.
                </p>
              ) : (
                <>
                  <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-500 px-0.5">
                    <span className="flex-1">Nama Bahan</span>
                    <span className="w-32 sm:w-36">
                      {editingProduct.printPricingMode === 'area'
                        ? 'Harga / m² (Rp)'
                        : 'Harga Jual (Rp)'}
                    </span>
                    {getProductType(editingProduct) === 'stocked' && (
                      <span className="w-24">Stok ({editingProduct.unit || 'm²'})</span>
                    )}
                    <span className="w-8" />
                  </div>

                  {(editingProduct.variants || []).map((v, idx) => {
                    const directPrice = Math.max(
                      0,
                      (editingProduct.price || 0) + (v.priceDelta || 0)
                    );
                    return (
                      <div key={v.id} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={v.name}
                          onChange={(e) =>
                            setEditingProduct((p) => {
                              if (!p) return p;
                              const copy = [...(p.variants || [])];
                              copy[idx] = { ...copy[idx], name: e.target.value };
                              return { ...p, variants: copy };
                            })
                          }
                          placeholder="cth: Bahan A (Flexy 280gr)"
                          className="flex-1 rounded-lg border border-blue-200/75 bg-white px-2.5 py-1.5 text-xs min-h-[38px]"
                        />
                        <div className="relative w-32 sm:w-36 shrink-0">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-slate-400">
                            Rp
                          </span>
                          <input
                            type="number"
                            min={0}
                            value={varPriceInputs[v.id] ?? String(directPrice)}
                            onFocus={(e) => {
                              setVarPriceInputs((prev) => ({
                                ...prev,
                                [v.id]: String(directPrice),
                              }));
                              e.target.select();
                            }}
                            onChange={(e) => {
                              const raw = e.target.value;
                              setVarPriceInputs((prev) => ({ ...prev, [v.id]: raw }));
                              const parsed =
                                raw === '' ? 0 : Math.max(0, Number(raw) || 0);
                              setEditingProduct((p) => {
                                if (!p) return p;
                                const oldBase = p.price || 0;
                                const allPrices = (p.variants || []).map((item, i) =>
                                  i === idx
                                    ? parsed
                                    : varPriceInputs[item.id] !== undefined
                                    ? Math.max(0, Number(varPriceInputs[item.id]) || 0)
                                    : Math.max(0, oldBase + (item.priceDelta || 0))
                                );
                                const nextBase =
                                  allPrices.length > 0 ? Math.min(...allPrices) : oldBase;
                                const nextVariants = (p.variants || []).map((item, i) => ({
                                  ...item,
                                  priceDelta: allPrices[i] - nextBase,
                                }));
                                return { ...p, price: nextBase, variants: nextVariants };
                              });
                            }}
                            onBlur={() => {
                              setVarPriceInputs((prev) => {
                                const copy = { ...prev };
                                delete copy[v.id];
                                return copy;
                              });
                            }}
                            placeholder="25000"
                            className="w-full rounded-lg border border-blue-200/75 bg-white pl-8 pr-2.5 py-1.5 text-xs font-mono-num font-bold min-h-[38px]"
                          />
                        </div>
                        {getProductType(editingProduct) === 'stocked' && (
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            value={getNumInputVal(`varStock_${v.id}`, v.stock)}
                            onChange={(e) => {
                              const raw = e.target.value;
                              setNumInputs((prev) => ({
                                ...prev,
                                [`varStock_${v.id}`]: raw,
                              }));
                              setEditingProduct((p) => {
                                if (!p) return p;
                                const copy = [...(p.variants || [])];
                                copy[idx] = {
                                  ...copy[idx],
                                  stock:
                                    raw === ''
                                      ? undefined
                                      : Math.max(0, Number(raw) || 0),
                                };
                                return { ...p, variants: copy };
                              });
                            }}
                            onBlur={() => clearNumInput(`varStock_${v.id}`)}
                            placeholder={String(editingProduct.stock ?? 0)}
                            title="Stok bahan (m² / pcs)"
                            className="w-24 shrink-0 rounded-lg border border-blue-200/75 bg-white px-2.5 py-1.5 text-xs font-mono-num font-bold min-h-[38px]"
                          />
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setVarPriceInputs((prev) => {
                              const copy = { ...prev };
                              delete copy[v.id];
                              return copy;
                            });
                            setEditingProduct((p) => {
                              if (!p) return p;
                              const oldBase = p.price || 0;
                              const remainingWithPrices = (p.variants || [])
                                .filter((_, i) => i !== idx)
                                .map((item) => ({
                                  item,
                                  direct: Math.max(0, oldBase + (item.priceDelta || 0)),
                                }));
                              if (remainingWithPrices.length === 0) {
                                return { ...p, variants: [] };
                              }
                              const nextBase = Math.min(
                                ...remainingWithPrices.map((x) => x.direct)
                              );
                              return {
                                ...p,
                                price: nextBase,
                                variants: remainingWithPrices.map((x) => ({
                                  ...x.item,
                                  priceDelta: x.direct - nextBase,
                                })),
                              };
                            });
                          }}
                          className="p-2 text-red-500"
                          aria-label="Hapus bahan"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </>
              )}
            </div>
          )}

          {/* Per-PriceCategory Overrides (for non-variant product) */}
          {(state.settings.priceCategories || []).filter((c) => c.active).length > 0 &&
            (editingProduct.variants || []).length === 0 && (
              <div className="rounded-xl border border-blue-200/80 bg-blue-50/40 p-3.5 space-y-2">
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    Harga per Kategori Harga (Tipe Penjualan POS)
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Kosongkan jika mengikuti aturan otomatis kategori atau harga normal.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {(state.settings.priceCategories || [])
                    .filter((c) => c.active)
                    .map((pc) => {
                      const val = editingProduct.categoryPrices?.[pc.id];
                      const fallbackVal = applyPriceCategoryRule(editingProduct.price, pc);
                      return (
                        <div key={pc.id}>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            {pc.name}{' '}
                            <span className="text-slate-400">
                              ({pc.linkedOrderTypes.join(', ') || 'Belum terhubung'})
                            </span>
                          </label>
                          <div className="relative">
                            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                              Rp
                            </span>
                            <input
                              type="number"
                              min={0}
                              value={val ?? ''}
                              placeholder={String(fallbackVal)}
                              onChange={(e) => {
                                const raw = e.target.value.trim();
                                setEditingProduct((p) => {
                                  if (!p) return p;
                                  const nextMap = { ...(p.categoryPrices || {}) };
                                  if (raw === '') {
                                    delete nextMap[pc.id];
                                  } else {
                                    nextMap[pc.id] = Math.max(0, Math.round(Number(raw) || 0));
                                  }
                                  return {
                                    ...p,
                                    categoryPrices:
                                      Object.keys(nextMap).length > 0 ? nextMap : undefined,
                                  };
                                });
                              }}
                              className="w-full rounded-lg border border-blue-200/75 bg-white/75 focus:bg-white pl-8 pr-2.5 py-1.5 text-xs font-mono-num font-bold min-h-[38px]"
                            />
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            )}

          {/* Commission Config on Product Modal */}
          <div className="rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/90 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-slate-900">
                  Komisi Karyawan untuk Produk / Layanan Ini
                </p>
                <p className="text-[11px] text-slate-500">
                  Cocok untuk Doorsmeer, Pangkas Rambut, Jasa, atau bonus penjualan staf.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-800">
                <input
                  type="checkbox"
                  checked={Boolean(editingProduct.commissionEnabled)}
                  onChange={(e) =>
                    setEditingProduct((p) =>
                      p
                        ? {
                            ...p,
                            commissionEnabled: e.target.checked,
                            commissionType: p.commissionType || 'percent',
                            commissionValue:
                              e.target.checked && !p.commissionValue ? 10 : p.commissionValue || 0,
                          }
                        : p
                    )
                  }
                  className="w-4 h-4 accent-[#1d5bd6]"
                />
                <span>Aktifkan Komisi</span>
              </label>
            </div>

            {editingProduct.commissionEnabled && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Jenis Komisi
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['percent', 'amount'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() =>
                          setEditingProduct((p) =>
                            p ? { ...p, commissionType: t } : p
                          )
                        }
                        className={`rounded-lg border px-2.5 py-2 text-xs font-bold transition ${
                          (editingProduct.commissionType || 'percent') === t
                            ? 'border-[#1d5bd6] bg-[#1d5bd6] text-white'
                            : 'border-white/85 ring-1 ring-blue-200/40 bg-white/70 text-slate-700 hover:border-blue-200/75'
                        }`}
                      >
                        {t === 'percent' ? 'Persen (%)' : 'Nominal (Rp)'}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    {(editingProduct.commissionType || 'percent') === 'percent'
                      ? 'Persentase Komisi (%)'
                      : 'Nominal Komisi per Qty (Rp)'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={
                      (editingProduct.commissionType || 'percent') === 'percent'
                        ? 100
                        : undefined
                    }
                    value={getNumInputVal('commissionValue', editingProduct.commissionValue ?? 0, true)}
                    placeholder="0"
                    onChange={(e) => {
                      const raw = e.target.value;
                      setNumInputs((prev) => ({ ...prev, commissionValue: raw }));
                      setEditingProduct((p) =>
                        p
                          ? {
                              ...p,
                              commissionValue: raw === '' ? 0 : Math.max(0, Number(raw) || 0),
                            }
                          : p
                      );
                    }}
                    onBlur={() => clearNumInput('commissionValue')}
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm font-mono-num min-h-[40px]"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Variants Editor (Non-Percetakan; Percetakan uses prominent Bahan Cetak above) */}
          {!isPercetakan && (
          <div className="rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <p className="text-xs font-bold text-slate-900 shrink-0">
                  Varian Menu
                </p>
                <input
                  type="text"
                  value={editingProduct.variantAttributeName || ''}
                  onChange={(e) =>
                    setEditingProduct((p) =>
                      p ? { ...p, variantAttributeName: e.target.value } : p
                    )
                  }
                  placeholder="Attribut Varian (cth: Ukuran / Suhu)"
                  className="flex-1 max-w-[220px] rounded-lg border border-white/85 ring-1 ring-blue-200/40 bg-white/55 px-2.5 py-1 text-xs focus:border-[#1d5bd6] focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() =>
                  setEditingProduct((p) => {
                    if (!p) return p;
                    const next: ProductVariant[] = [
                      ...(p.variants || []),
                      { id: uid('var'), name: '', priceDelta: 0 },
                    ];
                    return { ...p, variants: next };
                  })
                }
                className="text-xs font-bold text-[#1d5bd6] hover:underline"
              >
                + Tambah Varian
              </button>
            </div>

            {(editingProduct.variants || []).length > 0 && (
              <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-500 px-0.5">
                <span className="flex-1">
                  {isPercetakan ? 'Nama Bahan / Varian' : 'Nama Varian'}
                </span>
                <span className="w-32 sm:w-36">
                  {isPercetakan && editingProduct.printPricingMode === 'area'
                    ? 'Harga / m² (Rp)'
                    : 'Harga Jual (Rp)'}
                </span>
                {isPercetakan && getProductType(editingProduct) === 'stocked' && (
                  <span className="w-24">Stok ({editingProduct.unit || 'm²'})</span>
                )}
                <span className="w-8" />
              </div>
            )}

            {(editingProduct.variants || []).map((v, idx) => {
              const directPrice = Math.max(
                0,
                (editingProduct.price || 0) + (v.priceDelta || 0)
              );
              return (
                <div key={v.id} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={v.name}
                    onChange={(e) =>
                      setEditingProduct((p) => {
                        if (!p) return p;
                        const copy = [...(p.variants || [])];
                        copy[idx] = { ...copy[idx], name: e.target.value };
                        return { ...p, variants: copy };
                      })
                    }
                    placeholder={isPercetakan ? 'cth: Bahan A (Flexy 280)' : 'Nama Varian (cth: Hot / Ice)'}
                    className="flex-1 rounded-lg border border-blue-200/75 bg-white/75 focus:bg-white px-2.5 py-1.5 text-xs min-h-[38px]"
                  />
                  <div className="relative w-32 sm:w-36 shrink-0">
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-slate-400">
                      Rp
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={varPriceInputs[v.id] ?? String(directPrice)}
                      onFocus={(e) => {
                        setVarPriceInputs((prev) => ({
                          ...prev,
                          [v.id]: String(directPrice),
                        }));
                        e.target.select();
                      }}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setVarPriceInputs((prev) => ({ ...prev, [v.id]: raw }));
                        const parsed = raw === '' ? 0 : Math.max(0, Number(raw) || 0);
                        setEditingProduct((p) => {
                          if (!p) return p;
                          const oldBase = p.price || 0;
                          const allPrices = (p.variants || []).map((item, i) =>
                            i === idx
                              ? parsed
                              : varPriceInputs[item.id] !== undefined
                              ? Math.max(0, Number(varPriceInputs[item.id]) || 0)
                              : Math.max(0, oldBase + (item.priceDelta || 0))
                          );
                          const nextBase = allPrices.length > 0 ? Math.min(...allPrices) : oldBase;
                          const nextVariants = (p.variants || []).map((item, i) => ({
                            ...item,
                            priceDelta: allPrices[i] - nextBase,
                          }));
                          return { ...p, price: nextBase, variants: nextVariants };
                        });
                      }}
                      onBlur={() => {
                        setVarPriceInputs((prev) => {
                          const copy = { ...prev };
                          delete copy[v.id];
                          return copy;
                        });
                      }}
                      placeholder="Harga varian"
                      className="w-full rounded-lg border border-blue-200/75 bg-white/75 focus:bg-white pl-8 pr-2.5 py-1.5 text-xs font-mono-num font-bold min-h-[38px]"
                    />
                  </div>
                  {isPercetakan && getProductType(editingProduct) === 'stocked' && (
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={getNumInputVal(`varStock_${v.id}`, v.stock)}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setNumInputs((prev) => ({ ...prev, [`varStock_${v.id}`]: raw }));
                        setEditingProduct((p) => {
                          if (!p) return p;
                          const copy = [...(p.variants || [])];
                          copy[idx] = {
                            ...copy[idx],
                            stock: raw === '' ? undefined : Math.max(0, Number(raw) || 0),
                          };
                          return { ...p, variants: copy };
                        });
                      }}
                      onBlur={() => clearNumInput(`varStock_${v.id}`)}
                      placeholder={String(editingProduct.stock ?? 0)}
                      title="Stok bahan varian (m² / pcs)"
                      className="w-24 shrink-0 rounded-lg border border-blue-200/75 bg-white/75 focus:bg-white px-2.5 py-1.5 text-xs font-mono-num font-bold min-h-[38px]"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setVarPriceInputs((prev) => {
                        const copy = { ...prev };
                        delete copy[v.id];
                        return copy;
                      });
                      setEditingProduct((p) => {
                        if (!p) return p;
                        const oldBase = p.price || 0;
                        const remainingWithPrices = (p.variants || [])
                          .filter((_, i) => i !== idx)
                          .map((item) => ({
                            item,
                            direct: Math.max(0, oldBase + (item.priceDelta || 0)),
                          }));
                        if (remainingWithPrices.length === 0) {
                          return { ...p, variants: [] };
                        }
                        const nextBase = Math.min(
                          ...remainingWithPrices.map((x) => x.direct)
                        );
                        return {
                          ...p,
                          price: nextBase,
                          variants: remainingWithPrices.map((x) => ({
                            ...x.item,
                            priceDelta: x.direct - nextBase,
                          })),
                        };
                      });
                    }}
                    className="p-2 text-red-500"
                    aria-label="Hapus varian"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })}

            {(state.settings.priceCategories || []).filter((c) => c.active).length > 0 &&
              (editingProduct.variants || []).length > 0 && (
                <div className="rounded-xl border border-blue-200/80 bg-blue-50/40 p-3 space-y-2 mt-2">
                  <p className="text-[11px] font-bold text-slate-800">
                    Harga Varian per Kategori Harga (Opsional)
                  </p>
                  <div className="space-y-2">
                    {(editingProduct.variants || []).map((v, idx) => {
                      const normalDirect = Math.max(
                        0,
                        (editingProduct.price || 0) + (v.priceDelta || 0)
                      );
                      return (
                        <div
                          key={`${v.id}_pc`}
                          className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center"
                        >
                          <span className="text-xs font-bold text-slate-700 truncate">
                            {v.name || `Varian ${idx + 1}`}
                          </span>
                          <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {(state.settings.priceCategories || [])
                              .filter((c) => c.active)
                              .map((pc) => (
                                <div key={pc.id} className="flex items-center gap-1.5">
                                  <span className="text-[10px] font-semibold text-slate-500 truncate w-20">
                                    {pc.name}
                                  </span>
                                  <input
                                    type="number"
                                    min={0}
                                    value={v.categoryPrices?.[pc.id] ?? ''}
                                    placeholder={String(
                                      applyPriceCategoryRule(normalDirect, pc)
                                    )}
                                    onChange={(e) => {
                                      const raw = e.target.value.trim();
                                      setEditingProduct((p) => {
                                        if (!p) return p;
                                        const copy = [...(p.variants || [])];
                                        const targetVar = copy[idx];
                                        if (!targetVar) return p;
                                        const nextMap = {
                                          ...(targetVar.categoryPrices || {}),
                                        };
                                        if (raw === '') {
                                          delete nextMap[pc.id];
                                        } else {
                                          nextMap[pc.id] = Math.max(
                                            0,
                                            Math.round(Number(raw) || 0)
                                          );
                                        }
                                        copy[idx] = {
                                          ...targetVar,
                                          categoryPrices:
                                            Object.keys(nextMap).length > 0
                                              ? nextMap
                                              : undefined,
                                        };
                                        return { ...p, variants: copy };
                                      });
                                    }}
                                    className="flex-1 rounded-lg border border-blue-200/75 bg-white/75 focus:bg-white px-2 py-1 text-xs font-mono-num font-bold min-h-[32px]"
                                  />
                                </div>
                              ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
          </div>
          )}

          {/* Modifiers Editor */}
          <div className="rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-slate-900">
                  {isPercetakan ? 'Finishing / Tambahan Cetak' : 'Modifier / Tambahan Menu'}
                </p>
                <p className="text-[11px] text-slate-500">
                  {isPercetakan
                    ? 'Misal: Mata Ayam / Ring, Laminasi Glossy/Doff, Lipat / Lem, Selongsong Bambu.'
                    : 'Misal: Extra Shot, Topping Keju, Telur Mata Sapi, Less Ice, Extra Pedas.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setEditingProduct((p) => {
                    if (!p) return p;
                    const next: ProductModifier[] = [
                      ...(p.modifiers || []),
                      { id: uid('mod'), name: '', price: 0 },
                    ];
                    return { ...p, modifiers: next };
                  })
                }
                className="text-xs font-bold text-[#1d5bd6] hover:underline"
              >
                {isPercetakan ? '+ Tambah Finishing' : '+ Tambah Modifier'}
              </button>
            </div>

            <div className="rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/90 p-3 space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <p className="text-[11px] font-bold text-slate-700 mb-1.5">
                    Aturan Wajib Pilih
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setEditingProduct((p) =>
                          p ? { ...p, modifierRequired: false } : p
                        )
                      }
                      className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition ${
                        !editingProduct.modifierRequired
                          ? 'border-[#1d5bd6] bg-[#1d5bd6] text-white'
                          : 'border-white/85 ring-1 ring-blue-200/40 bg-white/70 text-slate-700 hover:border-blue-200/75'
                      }`}
                    >
                      Opsional
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingProduct((p) =>
                          p ? { ...p, modifierRequired: true } : p
                        )
                      }
                      className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition ${
                        editingProduct.modifierRequired
                          ? 'border-[#1d5bd6] bg-[#1d5bd6] text-white'
                          : 'border-white/85 ring-1 ring-blue-200/40 bg-white/70 text-slate-700 hover:border-blue-200/75'
                      }`}
                    >
                      Wajib (Min. 1)
                    </button>
                  </div>
                </div>

                <div>
                  <p className="text-[11px] font-bold text-slate-700 mb-1.5">
                    Maksimum Pilihan Modifier
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { label: 'Bebas (> 1)', val: 0 },
                      { label: 'Maks 1', val: 1 },
                      { label: 'Maks 2', val: 2 },
                      { label: 'Maks 3', val: 3 },
                    ].map((opt) => {
                      const active = (editingProduct.modifierMax || 0) === opt.val;
                      return (
                        <button
                          key={opt.val}
                          type="button"
                          onClick={() =>
                            setEditingProduct((p) =>
                              p ? { ...p, modifierMax: opt.val } : p
                            )
                          }
                          className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition ${
                            active
                              ? 'border-[#1d5bd6] bg-[#1d5bd6] text-white'
                              : 'border-white/85 ring-1 ring-blue-200/40 bg-white/70 text-slate-700 hover:border-blue-200/75'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                    <div className="inline-flex items-center gap-1 ml-auto">
                      <span className="text-[11px] text-slate-500">Lainnya:</span>
                      <input
                        type="number"
                        min={0}
                        value={getNumInputVal('modifierMax', editingProduct.modifierMax || 0, true)}
                        placeholder="0"
                        onChange={(e) => {
                          const raw = e.target.value;
                          setNumInputs((prev) => ({ ...prev, modifierMax: raw }));
                          setEditingProduct((p) =>
                            p
                              ? {
                                  ...p,
                                  modifierMax:
                                    raw === '' ? 0 : Math.max(0, Math.round(Number(raw) || 0)),
                                }
                              : p
                          );
                        }}
                        onBlur={() => clearNumInput('modifierMax')}
                        title="0 = Bebas tanpa batas maksimum"
                        className="w-14 rounded-lg border border-blue-200/75 bg-white/75 focus:bg-white px-2 py-1 text-xs font-mono-num text-center"
                      />
                    </div>
                  </div>
                  <p className="text-[10px] text-slate-500 mt-1">
                    Isi 0 untuk bebas pilih lebih dari 1 modifier.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(isPercetakan
                ? [
                    { name: 'Mata Ayam / Ring', price: 2000 },
                    { name: 'Laminasi Glossy', price: 15000 },
                    { name: 'Laminasi Doff', price: 15000 },
                    { name: 'Lipat / Lem', price: 0 },
                    { name: 'Selongsong Bambu', price: 5000 },
                  ]
                : [
                    { name: 'Extra Shot', price: 5000 },
                    { name: 'Topping Keju', price: 6000 },
                    { name: 'Telur', price: 5000 },
                    { name: 'Less Ice', price: 0 },
                    { name: 'Extra Pedas', price: 2000 },
                  ]
              ).map((preset) => (
                <button
                  key={preset.name}
                  type="button"
                  onClick={() =>
                    setEditingProduct((p) => {
                      if (!p) return p;
                      const exists = (p.modifiers || []).some(
                        (m) => m.name.toLowerCase() === preset.name.toLowerCase()
                      );
                      if (exists) return p;
                      return {
                        ...p,
                        modifiers: [
                          ...(p.modifiers || []),
                          { id: uid('mod'), name: preset.name, price: preset.price },
                        ],
                      };
                    })
                  }
                  className="rounded-lg border border-white/85 ring-1 ring-blue-200/40 bg-white/90 hover:border-[#1d5bd6] hover:bg-blue-50 px-2 py-1 text-[11px] font-semibold text-slate-700"
                >
                  + {preset.name}
                  {preset.price > 0 ? ` (+${formatRupiah(preset.price)})` : ''}
                </button>
              ))}
            </div>

            {(editingProduct.modifiers || []).length > 0 && (
              <div className="space-y-2 pt-1">
                {(editingProduct.modifiers || []).map((m, idx) => (
                  <div key={m.id} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={m.name}
                      onChange={(e) =>
                        setEditingProduct((p) => {
                          if (!p) return p;
                          const copy = [...(p.modifiers || [])];
                          copy[idx] = { ...copy[idx], name: e.target.value };
                          return { ...p, modifiers: copy };
                        })
                      }
                      placeholder={
                        isPercetakan
                          ? 'Nama Finishing (cth: Mata Ayam / Laminasi)'
                          : 'Nama Modifier (cth: Extra Shot)'
                      }
                      className="flex-1 rounded-lg border border-blue-200/75 bg-white/75 focus:bg-white px-2.5 py-1.5 text-xs min-h-[38px]"
                    />
                    <div className="relative w-32">
                      <span className="text-[11px] text-slate-400 font-semibold absolute left-2.5 top-1/2 -translate-y-1/2">
                        +Rp
                      </span>
                      <input
                        type="number"
                        min={0}
                        value={getNumInputVal(`modPrice_${m.id}`, m.price, true)}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setNumInputs((prev) => ({ ...prev, [`modPrice_${m.id}`]: raw }));
                          setEditingProduct((p) => {
                            if (!p) return p;
                            const copy = [...(p.modifiers || [])];
                            copy[idx] = {
                              ...copy[idx],
                              price: raw === '' ? 0 : Math.max(0, Number(raw) || 0),
                            };
                            return { ...p, modifiers: copy };
                          });
                        }}
                        onBlur={() => clearNumInput(`modPrice_${m.id}`)}
                        placeholder="0"
                        className="w-full rounded-lg border border-blue-200/75 bg-white/75 focus:bg-white pl-9 pr-2.5 py-1.5 text-xs font-mono-num min-h-[38px]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingProduct((p) =>
                          p
                            ? {
                                ...p,
                                modifiers: (p.modifiers || []).filter((_, i) => i !== idx),
                              }
                            : p
                        )
                      }
                      className="p-2 text-red-500 hover:bg-red-50 rounded-lg"
                      aria-label="Hapus modifier"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Bundle / Paket Editor */}
          {getProductType(editingProduct) === 'bundle' && (
            <div className="rounded-xl border border-indigo-200 p-3.5 space-y-2.5 bg-indigo-50/30">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    Komponen Produk Bundle / Paket
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Pilih produk penyusun paket ini. Saat paket terjual, stok komponen (yang memakai stok) terpotong otomatis.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setEditingProduct((p) => {
                      if (!p) return p;
                      const firstComp = state.products.find((pr) => pr.id !== p.id)?.id || '';
                      const next: BundleItem[] = [
                        ...(p.bundleItems || []),
                        { productId: firstComp, qty: 1 },
                      ];
                      return {
                        ...p,
                        productType: 'bundle',
                        trackStock: false,
                        isBundle: true,
                        bundleItems: next,
                      };
                    })
                  }
                  className="text-xs font-bold text-[#1d5bd6] hover:underline"
                >
                  + Tambah Item Bundle
                </button>
              </div>

              {(editingProduct.bundleItems || []).map((b, idx) => (
                <div key={`${b.productId}-${idx}`} className="flex items-center gap-2">
                  <select
                    value={b.productId}
                    onChange={(e) =>
                      setEditingProduct((p) => {
                        if (!p) return p;
                        const copy = [...(p.bundleItems || [])];
                        copy[idx] = { ...copy[idx], productId: e.target.value };
                        return { ...p, bundleItems: copy };
                      })
                    }
                    className="flex-1 rounded-lg border border-blue-200/75 bg-white/75 focus:bg-white px-2.5 py-1.5 text-xs min-h-[38px]"
                  >
                    {state.products
                      .filter((pr) => pr.id !== editingProduct.id)
                      .map((pr) => (
                        <option key={pr.id} value={pr.id}>
                          {pr.name} (Stok: {pr.stock} {pr.unit})
                        </option>
                      ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    step="1"
                    value={getNumInputVal(`bundleQty_${idx}`, b.qty)}
                    placeholder="1"
                    onChange={(e) => {
                      const raw = e.target.value;
                      setNumInputs((prev) => ({ ...prev, [`bundleQty_${idx}`]: raw }));
                      setEditingProduct((p) => {
                        if (!p) return p;
                        const copy = [...(p.bundleItems || [])];
                        copy[idx] = {
                          ...copy[idx],
                          qty: raw === '' ? 1 : Math.max(1, Number(raw) || 1),
                        };
                        return { ...p, bundleItems: copy };
                      });
                    }}
                    onBlur={() => clearNumInput(`bundleQty_${idx}`)}
                    className="w-20 rounded-lg border border-blue-200/75 bg-white/75 focus:bg-white px-2.5 py-1.5 text-xs font-mono-num min-h-[38px]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setEditingProduct((p) =>
                        p
                          ? {
                              ...p,
                              bundleItems: (p.bundleItems || []).filter((_, i) => i !== idx),
                            }
                          : p
                      )
                    }
                    className="p-2 text-red-500 hover:bg-red-50 rounded-lg"
                    aria-label="Hapus komponen bundle"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Recipe / BOM Editor */}
          <div className="rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-slate-900">
                {isPercetakan
                  ? 'Pemakaian Bahan Tambahan / Tinta (BOM Otomatis)'
                  : 'Resep / BOM (Potong Stok Bahan Baku Otomatis)'}
              </p>
              <button
                type="button"
                onClick={() =>
                  setEditingProduct((p) => {
                    if (!p) return p;
                    const firstIng = state.ingredients[0]?.id || '';
                    const next: RecipeItem[] = [
                      ...(p.recipe || []),
                      { ingredientId: firstIng, qty: 1 },
                    ];
                    return { ...p, recipe: next };
                  })
                }
                className="text-xs font-bold text-[#1d5bd6] hover:underline"
              >
                + Tambah Bahan
              </button>
            </div>
            {(editingProduct.recipe || []).map((r, idx) => (
              <div key={`${r.ingredientId}-${idx}`} className="flex items-center gap-2">
                <select
                  value={r.ingredientId}
                  onChange={(e) =>
                    setEditingProduct((p) => {
                      if (!p) return p;
                      const copy = [...(p.recipe || [])];
                      copy[idx] = { ...copy[idx], ingredientId: e.target.value };
                      return { ...p, recipe: copy };
                    })
                  }
                  className="flex-1 rounded-lg border border-blue-200/75 bg-white/75 focus:bg-white px-2.5 py-1.5 text-xs min-h-[38px]"
                >
                  {state.ingredients.map((ig) => (
                    <option key={ig.id} value={ig.id}>
                      {ig.name} ({ig.unit})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={0.1}
                  step="0.5"
                  value={getNumInputVal(`recipeQty_${idx}`, r.qty)}
                  placeholder="1"
                  onChange={(e) => {
                    const raw = e.target.value;
                    setNumInputs((prev) => ({ ...prev, [`recipeQty_${idx}`]: raw }));
                    setEditingProduct((p) => {
                      if (!p) return p;
                      const copy = [...(p.recipe || [])];
                      copy[idx] = { ...copy[idx], qty: raw === '' ? 0 : Number(raw) || 0 };
                      return { ...p, recipe: copy };
                    });
                  }}
                  onBlur={() => clearNumInput(`recipeQty_${idx}`)}
                  className="w-24 rounded-lg border border-blue-200/75 bg-white/75 focus:bg-white px-2.5 py-1.5 text-xs font-mono-num min-h-[38px]"
                />
                <button
                  type="button"
                  onClick={() =>
                    setEditingProduct((p) =>
                      p
                        ? {
                            ...p,
                            recipe: (p.recipe || []).filter((_, i) => i !== idx),
                          }
                        : p
                    )
                  }
                  className="p-2 text-red-500"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>

          {/* === Harga Nego === */}
          <div className="rounded-xl border border-blue-200/70 bg-blue-50/40 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-extrabold text-slate-900">Harga Nego</p>
                <p className="text-[11px] text-slate-500">
                  Izinkan kasir menawar / mengubah harga jual langsung di keranjang.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={Boolean(editingProduct.allowNego)}
                  onChange={(e) =>
                    setEditingProduct((p) => (p ? { ...p, allowNego: e.target.checked } : p))
                  }
                  className="w-4 h-4 accent-[#1d5bd6]"
                />
                <span className="text-xs font-bold text-slate-700">Aktif</span>
              </label>
            </div>
            {editingProduct.allowNego && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Harga Minimum Nego (Opsional)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={getNumInputVal('minNegoPrice', editingProduct.minNegoPrice, true)}
                    placeholder="0 = bebas nego"
                    onChange={(e) => {
                      const raw = e.target.value;
                      setNumInputs((prev) => ({ ...prev, minNegoPrice: raw }));
                      setEditingProduct((p) =>
                        p ? { ...p, minNegoPrice: raw === '' ? 0 : Math.max(0, Number(raw) || 0) } : p
                      );
                    }}
                    onBlur={() => clearNumInput('minNegoPrice')}
                    className="w-full rounded-lg border border-blue-200/75 bg-white px-2.5 py-2 text-xs font-mono-num min-h-[38px]"
                  />
                </div>
                <p className="text-[11px] text-slate-500 self-end pb-1">
                  Jika diisi, kasir tidak bisa menego harga di bawah batas ini (per satuan utama).
                </p>
              </div>
            )}
          </div>

          {/* === Produk Multi Satuan === */}
          <div className="rounded-xl border border-blue-200/70 bg-blue-50/40 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-extrabold text-slate-900">
                  Produk Multi Satuan (Jual Eceran / Grosir Satuan)
                </p>
                <p className="text-[11px] text-slate-500">
                  Stok tetap dihitung dalam <strong>{editingProduct.unit || 'satuan utama'}</strong>.
                  Contoh: 1 bungkus = 15 batang, atau 1 slop = 10 bungkus.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setEditingProduct((p) =>
                    p
                      ? {
                          ...p,
                          multiUnits: [
                            ...(p.multiUnits || []),
                            {
                              id: uid('unit'),
                              name: '',
                              ratioMode: 'sub',
                              displayRatio: 15,
                              baseUnitsPerUnit: 1 / 15,
                              price: Math.round((p.price || 0) / 15),
                            },
                          ],
                        }
                      : p
                  )
                }
                className="shrink-0 rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] px-2.5 py-1.5 text-[11px] font-bold text-white"
              >
                + Satuan
              </button>
            </div>

            {(editingProduct.multiUnits || []).map((u, idx) => {
              const mode = u.ratioMode === 'super' ? 'super' : 'sub';
              const ratio = Math.max(1, Number(u.displayRatio) || 1);
              const baseLabel = editingProduct.unit || 'pcs';
              return (
                <div
                  key={u.id}
                  className="rounded-lg border border-blue-200/75 bg-white p-2.5 space-y-2"
                >
                  <div className="grid grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      value={u.name}
                      onChange={(e) =>
                        setEditingProduct((p) => {
                          if (!p) return p;
                          const copy = [...(p.multiUnits || [])];
                          copy[idx] = { ...copy[idx], name: e.target.value };
                          return { ...p, multiUnits: copy };
                        })
                      }
                      placeholder="Nama satuan (Batang / Slop)"
                      className="col-span-5 sm:col-span-4 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs min-h-[36px]"
                    />
                    <select
                      value={mode}
                      onChange={(e) => {
                        const nextMode = e.target.value === 'super' ? 'super' : 'sub';
                        setEditingProduct((p) => {
                          if (!p) return p;
                          const copy = [...(p.multiUnits || [])];
                          const r = Math.max(1, Number(copy[idx].displayRatio) || 1);
                          copy[idx] = {
                            ...copy[idx],
                            ratioMode: nextMode,
                            baseUnitsPerUnit: nextMode === 'sub' ? 1 / r : r,
                          };
                          return { ...p, multiUnits: copy };
                        });
                      }}
                      className="col-span-4 sm:col-span-4 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold min-h-[36px]"
                    >
                      <option value="sub">Lebih kecil ({baseLabel} berisi)</option>
                      <option value="super">Lebih besar (satuan berisi)</option>
                    </select>
                    <input
                      type="number"
                      min={1}
                      step="1"
                      value={getNumInputVal(`muRatio_${idx}`, u.displayRatio ?? 1)}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const r = Math.max(1, Number(raw) || 1);
                        setNumInputs((prev) => ({ ...prev, [`muRatio_${idx}`]: raw }));
                        setEditingProduct((p) => {
                          if (!p) return p;
                          const copy = [...(p.multiUnits || [])];
                          const m = copy[idx].ratioMode === 'super' ? 'super' : 'sub';
                          copy[idx] = {
                            ...copy[idx],
                            displayRatio: r,
                            baseUnitsPerUnit: m === 'sub' ? 1 / r : r,
                          };
                          return { ...p, multiUnits: copy };
                        });
                      }}
                      onBlur={() => clearNumInput(`muRatio_${idx}`)}
                      placeholder="Isi"
                      className="col-span-2 sm:col-span-3 rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-mono-num min-h-[36px]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setEditingProduct((p) =>
                          p
                            ? {
                                ...p,
                                multiUnits: (p.multiUnits || []).filter((_, i) => i !== idx),
                              }
                            : p
                        )
                      }
                      className="col-span-1 p-1.5 text-red-500 flex justify-center"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 items-center">
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                        Harga Jual / {u.name || 'satuan'}
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={getNumInputVal(`muPrice_${idx}`, u.price)}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setNumInputs((prev) => ({ ...prev, [`muPrice_${idx}`]: raw }));
                          setEditingProduct((p) => {
                            if (!p) return p;
                            const copy = [...(p.multiUnits || [])];
                            copy[idx] = { ...copy[idx], price: raw === '' ? 0 : Math.max(0, Number(raw) || 0) };
                            return { ...p, multiUnits: copy };
                          });
                        }}
                        onBlur={() => clearNumInput(`muPrice_${idx}`)}
                        className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-mono-num min-h-[34px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                        HPP (Opsional)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={getNumInputVal(`muCost_${idx}`, u.cost, true)}
                        placeholder={`Otomatis ~${formatRupiah(
                          Math.round((editingProduct.cost || 0) * getUnitFactorToBase(u))
                        )}`}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setNumInputs((prev) => ({ ...prev, [`muCost_${idx}`]: raw }));
                          setEditingProduct((p) => {
                            if (!p) return p;
                            const copy = [...(p.multiUnits || [])];
                            copy[idx] = {
                              ...copy[idx],
                              cost: raw === '' ? undefined : Math.max(0, Number(raw) || 0),
                            };
                            return { ...p, multiUnits: copy };
                          });
                        }}
                        onBlur={() => clearNumInput(`muCost_${idx}`)}
                        className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-mono-num min-h-[34px]"
                      />
                    </div>
                    <p className="col-span-2 sm:col-span-1 text-[10px] font-semibold text-[#1d5bd6] bg-blue-50 rounded-lg px-2 py-1.5">
                      {mode === 'sub'
                        ? `1 ${baseLabel} = ${ratio} ${u.name || 'satuan'}`
                        : `1 ${u.name || 'satuan'} = ${ratio} ${baseLabel}`}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* === Harga Grosir Bertingkat === */}
          <div className="rounded-xl border border-blue-200/70 bg-blue-50/40 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-extrabold text-slate-900">Harga Grosir Bertingkat</p>
                <p className="text-[11px] text-slate-500">
                  Harga satuan otomatis turun saat jumlah beli mencapai minimal qty.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setEditingProduct((p) =>
                    p
                      ? {
                          ...p,
                          wholesaleTiers: [
                            ...(p.wholesaleTiers || []),
                            {
                              id: uid('ws'),
                              minQty: 3,
                              unitPrice: Math.max(0, Math.round((p.price || 0) * 0.9)),
                            },
                          ],
                        }
                      : p
                  )
                }
                className="shrink-0 rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] px-2.5 py-1.5 text-[11px] font-bold text-white"
              >
                + Tier Grosir
              </button>
            </div>

            {(editingProduct.wholesaleTiers || []).map((t, idx) => (
              <div
                key={t.id || idx}
                className="grid grid-cols-12 gap-2 items-center bg-white border border-blue-200/70 rounded-lg p-2"
              >
                <div className="col-span-3">
                  <label className="block text-[10px] font-semibold text-slate-500">Min Qty</label>
                  <input
                    type="number"
                    min={1}
                    value={getNumInputVal(`wsMin_${idx}`, t.minQty)}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setNumInputs((prev) => ({ ...prev, [`wsMin_${idx}`]: raw }));
                      setEditingProduct((p) => {
                        if (!p) return p;
                        const copy = [...(p.wholesaleTiers || [])];
                        copy[idx] = { ...copy[idx], minQty: Math.max(1, Number(raw) || 1) };
                        return { ...p, wholesaleTiers: copy };
                      });
                    }}
                    onBlur={() => clearNumInput(`wsMin_${idx}`)}
                    className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-mono-num min-h-[34px]"
                  />
                </div>
                <div className="col-span-4">
                  <label className="block text-[10px] font-semibold text-slate-500">
                    Harga Grosir / pcs
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={getNumInputVal(`wsPrice_${idx}`, t.unitPrice)}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setNumInputs((prev) => ({ ...prev, [`wsPrice_${idx}`]: raw }));
                      setEditingProduct((p) => {
                        if (!p) return p;
                        const copy = [...(p.wholesaleTiers || [])];
                        copy[idx] = {
                          ...copy[idx],
                          unitPrice: raw === '' ? 0 : Math.max(0, Number(raw) || 0),
                        };
                        return { ...p, wholesaleTiers: copy };
                      });
                    }}
                    onBlur={() => clearNumInput(`wsPrice_${idx}`)}
                    className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-mono-num min-h-[34px]"
                  />
                </div>
                <div className="col-span-4">
                  <label className="block text-[10px] font-semibold text-slate-500">Satuan</label>
                  <select
                    value={t.unitId || ''}
                    onChange={(e) =>
                      setEditingProduct((p) => {
                        if (!p) return p;
                        const copy = [...(p.wholesaleTiers || [])];
                        copy[idx] = { ...copy[idx], unitId: e.target.value || undefined };
                        return { ...p, wholesaleTiers: copy };
                      })
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs min-h-[34px]"
                  >
                    <option value="">{editingProduct.unit || 'Utama'}</option>
                    {(editingProduct.multiUnits || [])
                      .filter((u) => u.name.trim())
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name}
                        </option>
                      ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setEditingProduct((p) =>
                      p
                        ? {
                            ...p,
                            wholesaleTiers: (p.wholesaleTiers || []).filter((_, i) => i !== idx),
                          }
                        : p
                    )
                  }
                  className="col-span-1 pt-4 text-red-500 flex justify-center"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-blue-200/50 flex gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 py-2.5 text-sm font-semibold text-slate-700 min-h-[44px]"
          >
            Batal
          </button>
          <button
            type="submit"
            className="flex-1 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] py-2.5 text-sm font-bold text-white min-h-[44px]"
          >
            Simpan Produk
          </button>
        </div>
      </form>
    </div>
  );
};
