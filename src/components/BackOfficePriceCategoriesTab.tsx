import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Edit3,
  Layers,
  Plus,
  Search,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { PriceCategory, Product } from '../types/pos';
import { getBusinessFeatures, getOrderTypeOptions } from '../utils/businessMode';
import { formatRupiah, uid } from '../utils/format';
import { applyPriceCategoryRule } from '../utils/pricing';

const QUICK_PRICE_PRESETS: Array<{
  name: string;
  orderTypes: string[];
  mode: 'manual_only' | 'percent_markup' | 'amount_markup';
  value: number;
}> = [
  { name: 'Harga GoFood / Gojek', orderTypes: ['GoFood'], mode: 'percent_markup', value: 20 },
  { name: 'Harga GrabFood', orderTypes: ['GrabFood'], mode: 'percent_markup', value: 20 },
  { name: 'Harga ShopeeFood', orderTypes: ['ShopeeFood'], mode: 'percent_markup', value: 20 },
  { name: 'Harga Online / Delivery', orderTypes: ['Online'], mode: 'manual_only', value: 0 },
  { name: 'Harga Reseller / Grosir', orderTypes: ['Reseller'], mode: 'manual_only', value: 0 },
];

export const BackOfficePriceCategoriesTab: React.FC = () => {
  const { state, updateSettings, upsertProduct, notify } = usePOS();
  const { businessType, tablesEnabled } = getBusinessFeatures(state.settings);
  const priceCategories = useMemo(
    () => state.settings.priceCategories || [],
    [state.settings.priceCategories]
  );

  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<PriceCategory | null>(null);
  const [customOrderTypeInput, setCustomOrderTypeInput] = useState('');

  // Per-product matrix controls
  const [selectedCatId, setSelectedCatId] = useState<string>('');
  const [prodSearch, setProdSearch] = useState('');
  const [prodCatFilter, setProdCatFilter] = useState('Semua');
  const [visibleLimit, setVisibleLimit] = useState(60);

  useEffect(() => {
    setVisibleLimit(60);
  }, [selectedCatId, prodSearch, prodCatFilter]);

  const activeCategoryId = useMemo(() => {
    if (selectedCatId && priceCategories.some((c) => c.id === selectedCatId)) {
      return selectedCatId;
    }
    return priceCategories[0]?.id || '';
  }, [selectedCatId, priceCategories]);

  const activePriceCat = useMemo(
    () => priceCategories.find((c) => c.id === activeCategoryId),
    [priceCategories, activeCategoryId]
  );

  const baseOrderTypes = useMemo(() => {
    const bizOpts = getOrderTypeOptions(businessType, tablesEnabled).map((o) => o.value as string);
    const commonExtras = ['GoFood', 'GrabFood', 'ShopeeFood', 'Take Away', 'Online', 'Express'];
    const linkedFromCats = priceCategories.flatMap((c) => c.linkedOrderTypes);
    return Array.from(new Set([...bizOpts, ...commonExtras, ...linkedFromCats]));
  }, [businessType, tablesEnabled, priceCategories]);

  const productCategories = useMemo(
    () => Array.from(new Set(state.products.map((p) => p.category.trim()).filter(Boolean))),
    [state.products]
  );

  const filteredProducts = useMemo(() => {
    const q = prodSearch.trim().toLowerCase();
    return state.products.filter((p) => {
      if (prodCatFilter !== 'Semua' && p.category !== prodCatFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [state.products, prodSearch, prodCatFilter]);

  const openEditor = (cat?: PriceCategory) => {
    if (cat) {
      setEditing({
        ...cat,
        linkedOrderTypes: [...cat.linkedOrderTypes],
        adjustmentMode: cat.adjustmentMode || 'manual_only',
        adjustmentValue: cat.adjustmentValue || 0,
      });
    } else {
      setEditing({
        id: uid('prc'),
        name: '',
        active: true,
        linkedOrderTypes: [],
        adjustmentMode: 'manual_only',
        adjustmentValue: 0,
      });
    }
    setCustomOrderTypeInput('');
    setShowModal(true);
  };

  const handleQuickAddPreset = (preset: (typeof QUICK_PRICE_PRESETS)[number]) => {
    const exists = priceCategories.find(
      (c) =>
        c.name.toLowerCase() === preset.name.toLowerCase() ||
        preset.orderTypes.some((ot) =>
          c.linkedOrderTypes.some((lt) => lt.toLowerCase() === ot.toLowerCase())
        )
    );
    if (exists) {
      setSelectedCatId(exists.id);
      notify(`Kategori "${exists.name}" sudah ada dan dipilih.`, 'info');
      return;
    }
    const created: PriceCategory = {
      id: uid('prc'),
      name: preset.name,
      active: true,
      linkedOrderTypes: [...preset.orderTypes],
      adjustmentMode: preset.mode,
      adjustmentValue: preset.value,
    };
    updateSettings({ priceCategories: [...priceCategories, created] });
    setSelectedCatId(created.id);
    notify(`Kategori harga "${created.name}" ditambahkan.`, 'success');
  };

  const handleSaveCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    if (!editing.name.trim()) {
      notify('Nama kategori harga wajib diisi.', 'error');
      return;
    }
    const cleanLinked = Array.from(
      new Set(editing.linkedOrderTypes.map((x) => x.trim()).filter(Boolean))
    );
    const cleaned: PriceCategory = {
      ...editing,
      name: editing.name.trim(),
      linkedOrderTypes: cleanLinked,
      adjustmentMode: editing.adjustmentMode || 'manual_only',
      adjustmentValue:
        editing.adjustmentMode === 'manual_only'
          ? 0
          : Math.round(Number(editing.adjustmentValue) || 0),
    };
    const exists = priceCategories.some((c) => c.id === cleaned.id);
    const nextList = exists
      ? priceCategories.map((c) => (c.id === cleaned.id ? cleaned : c))
      : [...priceCategories, cleaned];
    updateSettings({ priceCategories: nextList });
    setSelectedCatId(cleaned.id);
    setShowModal(false);
  };

  const handleToggleActive = (catId: string) => {
    updateSettings({
      priceCategories: priceCategories.map((c) =>
        c.id === catId ? { ...c, active: !c.active } : c
      ),
    });
  };

  const handleDeleteCategory = (catId: string) => {
    updateSettings({
      priceCategories: priceCategories.filter((c) => c.id !== catId),
    });
  };

  const handleAddCustomOrderType = () => {
    const clean = customOrderTypeInput.trim();
    if (!clean || !editing) return;
    if (!editing.linkedOrderTypes.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      setEditing({
        ...editing,
        linkedOrderTypes: [...editing.linkedOrderTypes, clean],
      });
    }
    setCustomOrderTypeInput('');
  };

  const handleUpdateProductCategoryPrice = (
    product: Product,
    catId: string,
    rawVal: string
  ) => {
    const trimmed = rawVal.trim();
    const nextMap = { ...(product.categoryPrices || {}) };
    if (trimmed === '') {
      delete nextMap[catId];
    } else {
      nextMap[catId] = Math.max(0, Math.round(Number(trimmed) || 0));
    }
    upsertProduct({
      ...product,
      categoryPrices: Object.keys(nextMap).length > 0 ? nextMap : undefined,
    });
  };

  const handleUpdateVariantCategoryPrice = (
    product: Product,
    variantId: string,
    catId: string,
    rawVal: string
  ) => {
    const trimmed = rawVal.trim();
    const nextVariants = (product.variants || []).map((v) => {
      if (v.id !== variantId) return v;
      const nextMap = { ...(v.categoryPrices || {}) };
      if (trimmed === '') {
        delete nextMap[catId];
      } else {
        nextMap[catId] = Math.max(0, Math.round(Number(trimmed) || 0));
      }
      return {
        ...v,
        categoryPrices: Object.keys(nextMap).length > 0 ? nextMap : undefined,
      };
    });
    upsertProduct({
      ...product,
      variants: nextVariants,
    });
  };

  return (
    <div className="space-y-5">
      {/* Header & Quick Add */}
      <div className="bg-white/88 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Kategori Harga &amp; Koneksi Tipe Penjualan POS
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Bedakan harga jual otomatis berdasarkan tipe penjualan di kasir (seperti GoFood / Gojek, GrabFood, ShopeeFood, Online, atau Reseller).
            </p>
          </div>
          <button
            type="button"
            onClick={() => openEditor()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-4 py-2.5 text-xs font-bold text-white min-h-[42px] shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Kategori Harga</span>
          </button>
        </div>

        {/* Quick Preset Chips */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="text-[11px] font-semibold text-slate-500 mr-1">
            Preset Cepat:
          </span>
          {QUICK_PRICE_PRESETS.map((preset) => (
            <button
              key={preset.name}
              type="button"
              onClick={() => handleQuickAddPreset(preset)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 hover:border-[#1d5bd6] hover:bg-blue-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:text-[#1d5bd6] transition-colors"
            >
              <Plus className="w-3 h-3" />
              <span>{preset.name}</span>
            </button>
          ))}
        </div>

        {/* Category Cards Grid */}
        {priceCategories.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center space-y-1.5">
            <Layers className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-bold text-slate-700">
              Belum Ada Kategori Harga Khusus
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Klik <strong>Tambah Kategori Harga</strong> atau pilih salah satu{' '}
              <strong>Preset Cepat</strong> di atas (misal Harga GoFood / GrabFood) untuk mulai membedakan harga per tipe penjualan.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {priceCategories.map((cat) => {
              const isSelected = cat.id === activeCategoryId;
              const ruleLabel =
                cat.adjustmentMode === 'percent_markup' && (cat.adjustmentValue || 0) !== 0
                  ? `Default Otomatis: ${(cat.adjustmentValue || 0) > 0 ? '+' : ''}${cat.adjustmentValue}%`
                  : cat.adjustmentMode === 'amount_markup' && (cat.adjustmentValue || 0) !== 0
                  ? `Default Otomatis: ${(cat.adjustmentValue || 0) > 0 ? '+' : ''}${formatRupiah(cat.adjustmentValue || 0)}`
                  : 'Harga Khusus per Produk (Manual)';

              return (
                <div
                  key={cat.id}
                  onClick={() => setSelectedCatId(cat.id)}
                  className={`rounded-xl border p-4 flex flex-col justify-between gap-3 cursor-pointer transition-colors ${
                    isSelected
                      ? 'border-[#1d5bd6] bg-blue-50/55 ring-1 ring-[#1d5bd6]/25'
                      : cat.active
                      ? 'border-white/85 ring-1 ring-blue-200/40 bg-white/80 hover:bg-white'
                      : 'border-white/70 bg-white/55 opacity-70'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-extrabold text-slate-900 truncate">
                          {cat.name}
                        </p>
                        <p className="text-[11px] font-medium text-slate-500 mt-0.5">
                          {ruleLabel}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleActive(cat.id);
                        }}
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold border shrink-0 ${
                          cat.active
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                            : 'bg-slate-100 border-slate-200 text-slate-500'
                        }`}
                      >
                        {cat.active ? 'Aktif' : 'Nonaktif'}
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-1">
                      {cat.linkedOrderTypes.length === 0 ? (
                        <span className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-2 py-0.5 font-semibold">
                          Belum dihubungkan ke Tipe Penjualan
                        </span>
                      ) : (
                        cat.linkedOrderTypes.map((ot) => (
                          <span
                            key={ot}
                            className="inline-flex items-center gap-1 rounded-md bg-blue-50 border border-blue-200 px-2 py-0.5 text-[11px] font-bold text-[#1d5bd6]"
                          >
                            <Tag className="w-3 h-3" />
                            <span>{ot}</span>
                          </span>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[#1d5bd6]">
                      {isSelected ? 'Sedang diatur di tabel bawah' : 'Klik untuk atur harga menu'}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditor(cat);
                        }}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white hover:border-[#1d5bd6] text-slate-600 hover:text-[#1d5bd6]"
                        title="Edit kategori harga"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteCategory(cat.id);
                        }}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white hover:border-red-300 text-slate-500 hover:text-red-600"
                        title="Hapus kategori harga"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Per-Product Price Override Table */}
      {activePriceCat && (
        <div className="bg-white/88 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-bold text-slate-900">
                Daftar Harga Khusus: <span className="text-[#1d5bd6]">{activePriceCat.name}</span>
              </h4>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Isi angka langsung untuk menentukan harga khusus produk/varian ini. Kosongkan jika ingin mengikuti aturan default kategori harga ({activePriceCat.adjustmentMode === 'percent_markup' ? `+${activePriceCat.adjustmentValue || 0}%` : activePriceCat.adjustmentMode === 'amount_markup' ? `+${formatRupiah(activePriceCat.adjustmentValue || 0)}` : 'Harga Normal'}).
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {priceCategories.length > 1 && (
                <select
                  value={activeCategoryId}
                  onChange={(e) => setSelectedCatId(e.target.value)}
                  className="rounded-xl border border-[#1d5bd6] bg-blue-50/60 px-3 py-2 text-xs font-bold text-[#1d5bd6] min-h-[38px]"
                >
                  {priceCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={prodSearch}
                  onChange={(e) => setProdSearch(e.target.value)}
                  placeholder="Cari produk / SKU..."
                  className="rounded-xl border border-slate-300 pl-8 pr-3 py-1.5 text-xs min-h-[38px] w-44 sm:w-56"
                />
              </div>
              <select
                value={prodCatFilter}
                onChange={(e) => setProdCatFilter(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold min-h-[38px]"
              >
                <option value="Semua">Semua Kategori</option>
                {productCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-white/85 ring-1 ring-blue-200/45 bg-white/80">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-blue-50/60 border-b border-blue-200/60 text-slate-500 font-semibold">
                  <th className="py-2.5 px-3">Produk / Varian</th>
                  <th className="py-2.5 px-3">Kategori</th>
                  <th className="py-2.5 px-3 text-right">Harga Normal</th>
                  <th className="py-2.5 px-3 w-44">Harga Khusus ({activePriceCat.name})</th>
                  <th className="py-2.5 px-3 text-right">Harga Aktif di POS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-100/70">
                {filteredProducts.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      Tidak ada produk yang cocok.
                    </td>
                  </tr>
                ) : (
                  filteredProducts.slice(0, visibleLimit).map((p) => {
                    const hasVars = Boolean(p.variants && p.variants.length > 0);
                    if (!hasVars) {
                      const overrideVal = p.categoryPrices?.[activePriceCat.id];
                      const effective =
                        typeof overrideVal === 'number' && Number.isFinite(overrideVal)
                          ? Math.max(0, overrideVal)
                          : applyPriceCategoryRule(p.price, activePriceCat);
                      return (
                        <tr key={p.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3">
                            <p className="font-bold text-slate-900">{p.name}</p>
                            <p className="text-[11px] font-mono-num text-slate-400">{p.sku}</p>
                          </td>
                          <td className="py-2.5 px-3 text-slate-600">{p.category}</td>
                          <td className="py-2.5 px-3 text-right font-mono-num font-semibold text-slate-700">
                            {formatRupiah(p.price)}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="relative">
                              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                                Rp
                              </span>
                              <input
                                type="number"
                                min={0}
                                value={overrideVal ?? ''}
                                onChange={(e) =>
                                  handleUpdateProductCategoryPrice(
                                    p,
                                    activePriceCat.id,
                                    e.target.value
                                  )
                                }
                                placeholder={String(applyPriceCategoryRule(p.price, activePriceCat))}
                                className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-2.5 py-1.5 text-xs font-mono-num font-bold min-h-[34px] focus:border-[#1d5bd6] focus:outline-none"
                              />
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-num font-extrabold text-[#1d5bd6]">
                            {formatRupiah(effective)}
                          </td>
                        </tr>
                      );
                    }

                    return (
                      <React.Fragment key={p.id}>
                        <tr className="bg-slate-50/50">
                          <td className="py-2 px-3" colSpan={5}>
                            <span className="font-bold text-slate-900">{p.name}</span>
                            <span className="ml-2 text-[11px] text-slate-500">
                              ({p.variants!.length} varian · {p.category})
                            </span>
                          </td>
                        </tr>
                        {p.variants!.map((v) => {
                          const normalVarPrice = Math.max(0, p.price + (v.priceDelta || 0));
                          const overrideVal = v.categoryPrices?.[activePriceCat.id];
                          const effective =
                            typeof overrideVal === 'number' && Number.isFinite(overrideVal)
                              ? Math.max(0, overrideVal)
                              : applyPriceCategoryRule(normalVarPrice, activePriceCat);
                          return (
                            <tr key={`${p.id}_${v.id}`} className="hover:bg-slate-50/70">
                              <td className="py-2 px-3 pl-7 text-slate-700 font-semibold">
                                ↳ {v.name}
                              </td>
                              <td className="py-2 px-3 text-slate-500">{p.category}</td>
                              <td className="py-2 px-3 text-right font-mono-num font-semibold text-slate-700">
                                {formatRupiah(normalVarPrice)}
                              </td>
                              <td className="py-2 px-3">
                                <div className="relative">
                                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                                    Rp
                                  </span>
                                  <input
                                    type="number"
                                    min={0}
                                    value={overrideVal ?? ''}
                                    onChange={(e) =>
                                      handleUpdateVariantCategoryPrice(
                                        p,
                                        v.id,
                                        activePriceCat.id,
                                        e.target.value
                                      )
                                    }
                                    placeholder={String(
                                      applyPriceCategoryRule(normalVarPrice, activePriceCat)
                                    )}
                                    className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-2.5 py-1.5 text-xs font-mono-num font-bold min-h-[34px] focus:border-[#1d5bd6] focus:outline-none"
                                  />
                                </div>
                              </td>
                              <td className="py-2 px-3 text-right font-mono-num font-extrabold text-[#1d5bd6]">
                                {formatRupiah(effective)}
                              </td>
                            </tr>
                          );
                        })}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {filteredProducts.length > visibleLimit && (
            <div className="px-4 py-3 border border-blue-200/50 bg-blue-50/40 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-600 font-medium">
                Menampilkan <strong>{Math.min(visibleLimit, filteredProducts.length)}</strong> dari{' '}
                <strong>{filteredProducts.length}</strong> produk
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((v) => v + 60)}
                  className="rounded-lg border border-blue-200 bg-white hover:border-[#1d5bd6] px-3 py-1.5 font-bold text-[#1d5bd6]"
                >
                  Muat +60 Produk Lagi
                </button>
                <button
                  type="button"
                  onClick={() => setVisibleLimit(filteredProducts.length)}
                  className="rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] px-3 py-1.5 font-bold text-white"
                >
                  Tampilkan Semua ({filteredProducts.length})
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal Add / Edit Price Category */}
      {showModal && editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveCategory}
            className="w-full max-w-lg rounded-2xl bg-white/95 border border-white/90 ring-1 ring-blue-200/50 shadow-[0_24px_60px_rgba(15,23,42,0.22)] overflow-hidden flex flex-col max-h-[92vh]"
          >
            <div className="px-5 py-4 border-b border-blue-200/50 bg-blue-50/40 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {priceCategories.some((c) => c.id === editing.id)
                  ? 'Edit Kategori Harga'
                  : 'Tambah Kategori Harga'}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto pos-scroll space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Kategori Harga
                </label>
                <input
                  type="text"
                  required
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  placeholder="Misal: Harga GoFood / GrabFood / Grosir"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
                <div>
                  <label className="block text-xs font-bold text-slate-800">
                    Hubungkan ke Tipe Penjualan di Kasir POS
                  </label>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Saat kasir memilih tipe penjualan di bawah ini pada layar Bill POS, harga seluruh produk otomatis berubah ke kategori harga ini.
                  </p>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {baseOrderTypes.map((ot) => {
                    const selected = editing.linkedOrderTypes.some(
                      (t) => t.toLowerCase() === ot.toLowerCase()
                    );
                    return (
                      <button
                        key={ot}
                        type="button"
                        onClick={() => {
                          setEditing((prev) => {
                            if (!prev) return prev;
                            const next = selected
                              ? prev.linkedOrderTypes.filter(
                                  (t) => t.toLowerCase() !== ot.toLowerCase()
                                )
                              : [...prev.linkedOrderTypes, ot];
                            return { ...prev, linkedOrderTypes: next };
                          });
                        }}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition-colors ${
                          selected
                            ? 'bg-[#1d5bd6] border-[#1d5bd6] text-white'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-[#1d5bd6]'
                        }`}
                      >
                        {selected && <Check className="w-3.5 h-3.5" />}
                        <span>{ot}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={customOrderTypeInput}
                    onChange={(e) => setCustomOrderTypeInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddCustomOrderType();
                      }
                    }}
                    placeholder="Tambah tipe penjualan lain (misal: MaximFood, Reseller)..."
                    className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs min-h-[38px]"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomOrderType}
                    className="rounded-xl border border-[#1d5bd6] bg-blue-50 text-[#1d5bd6] hover:bg-blue-100 px-3 py-1.5 text-xs font-bold min-h-[38px]"
                  >
                    + Tambah
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 p-3.5 space-y-2.5">
                <label className="block text-xs font-bold text-slate-800">
                  Aturan Harga Default (Jika Produk Belum Diisi Harga Manual)
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'manual_only', label: 'Manual per Produk' },
                      { id: 'percent_markup', label: 'Markup Persen (%)' },
                      { id: 'amount_markup', label: 'Tambah Nominal (Rp)' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setEditing({ ...editing, adjustmentMode: opt.id })}
                      className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                        (editing.adjustmentMode || 'manual_only') === opt.id
                          ? 'border-[#1d5bd6] bg-blue-50 text-[#1d5bd6]'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {(editing.adjustmentMode === 'percent_markup' ||
                  editing.adjustmentMode === 'amount_markup') && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      {editing.adjustmentMode === 'percent_markup'
                        ? 'Persentase Penyesuaian (misal 20 untuk +20%, -10 untuk diskon 10%)'
                        : 'Nominal Penambahan per Item (misal 5000 untuk +Rp 5.000)'}
                    </label>
                    <input
                      type="number"
                      value={editing.adjustmentValue ?? 0}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          adjustmentValue: Number(e.target.value) || 0,
                        })
                      }
                      className="w-full sm:w-48 rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono-num min-h-[40px]"
                    />
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editing.active}
                  onChange={(e) => setEditing({ ...editing, active: e.target.checked })}
                  className="w-4 h-4 accent-[#1d5bd6]"
                />
                <span>Aktifkan Kategori Harga Ini di POS</span>
              </label>
            </div>

            <div className="px-5 py-3.5 bg-white/90 border-t border-blue-200/50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="rounded-xl border border-blue-200/70 bg-white/75 hover:bg-white px-4 py-2 text-xs font-bold text-slate-700 min-h-[40px]"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-5 py-2 text-xs font-bold text-white min-h-[40px]"
              >
                Simpan Kategori Harga
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
