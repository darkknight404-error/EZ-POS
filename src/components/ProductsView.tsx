import React, { useMemo, useState } from 'react';
import { Edit3, Plus, Printer, RotateCcw, Search, Star, Trash2 } from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { Product } from '../types/pos';
import { getBusinessFeatures } from '../utils/businessMode';
import { formatRupiah } from '../utils/format';
import {
  getProductType,
  getProductTypeLabel,
  isProductTrackedStock,
  isProductVisibleInPOS,
} from '../utils/stock';
import { formatStockWithUnit, getDisplayProductStock } from '../utils/printing';
import { ProductEditorModal } from './ProductEditorModal';

export const ProductsView: React.FC = () => {
  const {
    state,
    currentUser,
    toggleProductFavorite,
    toggleProductAvailable,
    deleteProduct,
    assignProductsToPrinterAreas,
    loadPercetakanSampleProducts,
    separateNonPercetakanProducts,
    setActiveNav,
  } = usePOS();
  const { supportsPrinterAreas, isPercetakan } = getBusinessFeatures(state.settings);
  const canManageProducts =
    currentUser?.role === 'owner' ||
    Boolean(currentUser?.permissions.canAccessBackOffice) ||
    Boolean(currentUser?.permissions.canManageProducts);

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
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('Semua Menu');
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [bulkMode, setBulkMode] = useState<'auto' | 'none' | 'custom'>('custom');
  const [bulkAreaIds, setBulkAreaIds] = useState<string[]>(() =>
    state.printerAreas[0]?.id ? [state.printerAreas[0].id] : []
  );
  const [visibleLimit, setVisibleLimit] = useState(40);
  const [editorState, setEditorState] = useState<{
    open: boolean;
    product: Product | null;
  }>({ open: false, product: null });
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const dynamicCategories = useMemo(() => {
    const cats = Array.from(
      new Set(state.products.map((p) => p.category.trim()).filter(Boolean))
    );
    return ['Semua Menu', 'Favorit', ...cats];
  }, [state.products]);

  const items = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.products.filter((p) => {
      if (category === 'Favorit' && !p.favorite) return false;
      if (category !== 'Semua Menu' && category !== 'Favorit' && p.category !== category) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q);
    });
  }, [state.products, category, search]);

  const visibleItems = useMemo(() => items.slice(0, visibleLimit), [items, visibleLimit]);

  const selectedProductIdSet = useMemo(() => new Set(selectedProductIds), [selectedProductIds]);
  const visibleIdSet = useMemo(() => new Set(items.map((p) => p.id)), [items]);
  const selectedVisibleCount = useMemo(
    () => selectedProductIds.filter((id) => visibleIdSet.has(id)).length,
    [selectedProductIds, visibleIdSet]
  );
  const allVisibleSelected = items.length > 0 && selectedVisibleCount === items.length;

  const autoIdsByCategory = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const pa of state.printerAreas) {
      if (!pa.active) continue;
      for (const cat of pa.defaultCategories) {
        const key = cat.toLowerCase();
        const existing = map.get(key);
        if (existing) {
          existing.push(pa.id);
        } else {
          map.set(key, [pa.id]);
        }
      }
    }
    return map;
  }, [state.printerAreas]);

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedProductIds((prev) => prev.filter((id) => !visibleIdSet.has(id)));
    } else {
      setSelectedProductIds((prev) => Array.from(new Set([...prev, ...items.map((p) => p.id)])));
    }
  };

  const toggleSelectProduct = (id: string) => {
    setSelectedProductIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const getProductAreaState = (p: Product) => {
    const isNone = p.printerAreaId === 'none';
    const explicitIds =
      p.printerAreaIds && p.printerAreaIds.length > 0
        ? p.printerAreaIds
        : p.printerAreaId && p.printerAreaId !== 'none'
        ? [p.printerAreaId]
        : [];
    const autoIds = autoIdsByCategory.get(p.category.toLowerCase()) || [];
    const isCustom = isNone || explicitIds.length > 0;
    const effectiveIds = isNone ? [] : explicitIds.length > 0 ? explicitIds : autoIds;
    return { isNone, isCustom, explicitIds, autoIds, effectiveIds };
  };

  const handleToggleProductArea = (p: Product, areaId: string) => {
    const { effectiveIds } = getProductAreaState(p);
    const has = effectiveIds.includes(areaId);
    const nextIds = has
      ? effectiveIds.filter((id) => id !== areaId)
      : [...effectiveIds, areaId];

    if (nextIds.length === 0) {
      assignProductsToPrinterAreas([p.id], [], 'none');
    } else {
      assignProductsToPrinterAreas([p.id], nextIds, 'custom');
    }
  };

  const handleApplyBulk = () => {
    const targetIds =
      selectedProductIds.length > 0 ? selectedProductIds : items.map((it) => it.id);
    if (targetIds.length === 0) return;
    if (bulkMode === 'custom' && bulkAreaIds.length === 0) {
      assignProductsToPrinterAreas(targetIds, [], 'none');
    } else {
      assignProductsToPrinterAreas(targetIds, bulkAreaIds, bulkMode);
    }
  };

  return (
    <div className="flex-1 h-full overflow-y-auto pos-scroll bg-transparent p-4 sm:p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            {supportsPrinterAreas
              ? 'Daftar Produk & Pengaturan Tenant'
              : isPercetakan
              ? 'Daftar Produk & Bahan Percetakan'
              : 'Daftar Produk & Ketersediaan'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {supportsPrinterAreas
              ? `${state.products.length} total menu · Centang printer area langsung per produk (bisa berbeda meski satu kategori) atau pilih beberapa produk sekaligus.`
              : isPercetakan
              ? `${state.products.length} produk cetak · Katalog Percetakan terpisah dari jenis usaha lain (kelola bahan, harga/m², & stok m²).`
              : `${state.products.length} total produk · Kelola status ketersediaan dan produk favorit kasir.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setVisibleLimit(40);
              }}
              placeholder="Cari nama atau SKU..."
              className="w-full rounded-xl border border-white/90 ring-1 ring-blue-200/50 bg-white/88 pl-10 pr-4 py-2.5 text-sm focus:border-[#1d5bd6] focus:bg-white focus:outline-none min-h-[44px]"
            />
          </div>
          {isPercetakan && canManageProducts && (
            <button
              type="button"
              onClick={loadPercetakanSampleProducts}
              className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200/80 bg-white/90 hover:bg-blue-50 px-3 py-2.5 text-xs font-bold text-[#1d5bd6] shrink-0 min-h-[44px]"
            >
              <Plus className="w-4 h-4" />
              <span>Isi Contoh Cetak</span>
            </button>
          )}
          {canManageProducts && (
            <button
              type="button"
              onClick={() => setEditorState({ open: true, product: null })}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-3.5 py-2.5 text-xs font-bold text-white shrink-0 min-h-[44px] shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>{isPercetakan ? 'Tambah Produk Cetak' : 'Tambah Produk'}</span>
            </button>
          )}
          {supportsPrinterAreas && (
            <button
              type="button"
              onClick={() => setActiveNav('setting')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200/80 bg-white/88 hover:bg-blue-50 px-3.5 py-2.5 text-xs font-bold text-[#1d5bd6] shrink-0 min-h-[44px] transition-colors"
              title="Tambah atau hapus printer area LAN / WiFi / Bluetooth"
            >
              <Printer className="w-4 h-4" />
              <span className="hidden md:inline">Atur Printer Tenant</span>
            </button>
          )}
        </div>
      </div>

      {isPercetakan && nonPercetakanCount > 0 && canManageProducts && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-3 flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <p className="font-semibold text-amber-900">
            Ada {nonPercetakanCount} produk/menu dari mode usaha lain di daftar ini. Pisahkan agar katalog Percetakan lebih rapi.
          </p>
          <button
            type="button"
            onClick={separateNonPercetakanProducts}
            className="rounded-xl bg-amber-600 hover:bg-amber-700 text-white px-3.5 py-2 font-bold shrink-0"
          >
            Pisahkan Menu Non-Percetakan
          </button>
        </div>
      )}

      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {dynamicCategories.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => {
              setCategory(c);
              setVisibleLimit(40);
            }}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors min-h-[36px] ${
              category === c
                ? 'bg-gradient-to-r from-[#1d5bd6] to-[#1549b8] text-white shadow-xs'
                : 'bg-white/85 border border-white/90 ring-1 ring-blue-200/45 text-slate-700 hover:bg-white'
            }`}
          >
            {c === 'Semua Menu' && isPercetakan ? 'Semua Produk' : c}
          </button>
        ))}
      </div>

      {/* Bulk Tenant Assignment Toolbar (F&B only) */}
      {supportsPrinterAreas && (
      <div className="bg-white/88 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm px-4 py-3 space-y-2.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 flex-wrap text-xs text-slate-600">
            {selectedProductIds.length > 0 ? (
              <>
                <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-200 font-bold text-[#1d5bd6]">
                  {selectedProductIds.length} produk dicentang
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedProductIds([])}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800 underline"
                >
                  Batal Pilih
                </button>
              </>
            ) : (
              <span>
                Centang produk di tabel, atau terapkan ke semua <strong>{items.length} menu</strong> tampil:
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {state.printerAreas.map((pa) => {
              const checked = bulkMode === 'custom' && bulkAreaIds.includes(pa.id);
              return (
                <label
                  key={pa.id}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer transition select-none ${
                    checked
                      ? 'border-[#1d5bd6] bg-blue-50 text-[#1d5bd6]'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => {
                      setBulkMode('custom');
                      setBulkAreaIds((prev) =>
                        prev.includes(pa.id) ? prev.filter((x) => x !== pa.id) : [...prev, pa.id]
                      );
                    }}
                    className="w-3.5 h-3.5 accent-[#1d5bd6]"
                  />
                  <span>
                    {pa.tenantName} ({pa.connectionType})
                  </span>
                </label>
              );
            })}

            <button
              type="button"
              onClick={() => setBulkMode('auto')}
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                bulkMode === 'auto'
                  ? 'border-[#1d5bd6] bg-blue-50/90 text-[#1d5bd6]'
                  : 'border-blue-200/60 bg-white/65 text-slate-600 hover:bg-white/90'
              }`}
            >
              Otomatis Kategori
            </button>
            <button
              type="button"
              onClick={() => setBulkMode('none')}
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                bulkMode === 'none'
                  ? 'border-red-300 bg-red-50/90 text-red-600'
                  : 'border-blue-200/60 bg-white/65 text-slate-600 hover:bg-white/90'
              }`}
            >
              Tidak Cetak
            </button>

            <button
              type="button"
              disabled={items.length === 0 && selectedProductIds.length === 0}
              onClick={handleApplyBulk}
              className="rounded-xl bg-gradient-to-r from-[#1d5bd6] to-[#1549b8] hover:from-[#1749b0] hover:to-[#113ea3] px-3.5 py-2 text-xs font-bold text-white min-h-[36px] disabled:opacity-50 shrink-0 shadow-xs"
            >
              {selectedProductIds.length > 0
                ? `Terapkan (${selectedProductIds.length})`
                : 'Terapkan Semua'}
            </button>
          </div>
        </div>
      </div>
      )}

      <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-blue-200/60 bg-blue-50 text-xs font-semibold text-slate-500">
                {supportsPrinterAreas && (
                  <th className="py-3 px-3 w-10 text-center">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAllVisible}
                      aria-label="Pilih semua produk tampil"
                      className="w-4 h-4 accent-[#1d5bd6] cursor-pointer"
                    />
                  </th>
                )}
                <th className="py-3 px-3">SKU</th>
                <th className="py-3 px-3">Nama Produk</th>
                <th className="py-3 px-3">Kategori</th>
                {supportsPrinterAreas && (
                  <th className="py-3 px-3">Printer Area / Tenant (Centang)</th>
                )}
                <th className="py-3 px-3 text-right">Harga Jual</th>
                <th className="py-3 px-3 text-right">Stok</th>
                <th className="py-3 px-3 text-center">Favorit</th>
                <th className="py-3 px-3 text-center">Status</th>
                {canManageProducts && (
                  <th className="py-3 px-3 text-right sticky right-0 bg-blue-50 z-10 shadow-[-6px_0_10px_-6px_rgba(15,23,42,0.12)]">
                    Aksi
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-blue-100/70 text-sm">
              {items.length === 0 ? (
                <tr>
                  <td
                    colSpan={(supportsPrinterAreas ? 9 : 7) + (canManageProducts ? 1 : 0)}
                    className="py-10 px-4 text-center text-xs text-slate-500 space-y-2"
                  >
                    <p>
                      {state.products.length === 0
                        ? 'Belum ada produk. Tambahkan produk pertama Anda sekarang.'
                        : 'Tidak ada produk yang cocok dengan filter atau pencarian.'}
                    </p>
                    {state.products.length === 0 && canManageProducts && (
                      <div>
                        <button
                          type="button"
                          onClick={() => setEditorState({ open: true, product: null })}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-4 py-2 text-xs font-bold text-white"
                        >
                          <Plus className="w-4 h-4" />
                          <span>Tambah Produk Pertama</span>
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ) : null}
              {visibleItems.map((p) => {
                const isSelected = selectedProductIdSet.has(p.id);
                const { isNone, isCustom, effectiveIds } = getProductAreaState(p);

                return (
                  <tr
                    key={p.id}
                    className={`hover:bg-blue-50/50 ${isSelected ? 'bg-blue-50/60' : ''}`}
                  >
                    {supportsPrinterAreas && (
                      <td className="py-2.5 px-3 text-center">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectProduct(p.id)}
                          aria-label={`Pilih ${p.name}`}
                          className="w-4 h-4 accent-[#1d5bd6] cursor-pointer"
                        />
                      </td>
                    )}
                    <td className="py-2.5 px-3 font-mono-num text-xs text-slate-500">{p.sku}</td>
                    <td className="py-2.5 px-3">
                      <p className="font-semibold text-slate-900">{p.name}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {getProductTypeLabel(p)}
                        {!isProductVisibleInPOS(p) && (
                          <span className="text-red-600 font-semibold"> · Tidak tampil di POS</span>
                        )}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-xs text-slate-600">{p.category}</td>
                    {supportsPrinterAreas && (
                      <td className="py-2.5 px-3">
                        {state.printerAreas.length === 0 ? (
                          <span className="text-[11px] text-slate-400">Belum ada printer area</span>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1.5 max-w-[340px]">
                            {state.printerAreas.map((pa) => {
                              const checked = effectiveIds.includes(pa.id);
                              return (
                                <label
                                  key={pa.id}
                                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold cursor-pointer select-none ${
                                    checked
                                      ? 'border-[#1d5bd6] bg-blue-50 text-[#1d5bd6]'
                                      : 'border-blue-200/70 bg-white text-slate-600 hover:bg-slate-50'
                                  } ${!pa.active ? 'opacity-50' : ''}`}
                                  title={`${pa.name} (${pa.connectionType})`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => handleToggleProductArea(p, pa.id)}
                                    className="w-3.5 h-3.5 accent-[#1d5bd6]"
                                  />
                                  <span>{pa.tenantName}</span>
                                </label>
                              );
                            })}

                            <label
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold cursor-pointer select-none ${
                                isNone
                                  ? 'border-red-300 bg-red-50 text-red-600'
                                  : 'border-blue-200/70 bg-white text-slate-500 hover:bg-slate-50'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={isNone}
                                onChange={() => {
                                  if (isNone) {
                                    assignProductsToPrinterAreas([p.id], [], 'auto');
                                  } else {
                                    assignProductsToPrinterAreas([p.id], [], 'none');
                                  }
                                }}
                                className="w-3.5 h-3.5 accent-red-600"
                              />
                              <span>Off</span>
                            </label>

                            {isCustom ? (
                              <button
                                type="button"
                                onClick={() => assignProductsToPrinterAreas([p.id], [], 'auto')}
                                className="inline-flex items-center gap-0.5 text-[10px] font-bold text-slate-400 hover:text-[#1d5bd6] px-1"
                                title="Kembalikan ke otomatis sesuai kategori"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Auto</span>
                              </button>
                            ) : (
                              <span className="text-[10px] font-medium text-slate-400">Auto</span>
                            )}
                          </div>
                        )}
                      </td>
                    )}
                    <td className="py-2.5 px-3 text-right font-mono-num font-bold text-[#1d5bd6]">
                      {formatRupiah(p.price)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-xs text-slate-700">
                      {getProductType(p) === 'bundle' ? (
                        <span className="text-[11px] font-sans font-semibold text-indigo-600">
                          Bundle (Tanpa stok POS)
                        </span>
                      ) : !isProductTrackedStock(p) ? (
                        <span className="text-[11px] font-sans font-medium text-slate-400">
                          Non-Stok (Produk Biasa)
                        </span>
                      ) : (() => {
                        const disp = getDisplayProductStock(p);
                        return formatStockWithUnit(disp.stock, p.unit);
                      })()}
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <button
                        type="button"
                        onClick={() => toggleProductFavorite(p.id)}
                        className="p-2 rounded-lg hover:bg-slate-100 inline-flex"
                        title="Toggle Favorit"
                      >
                        <Star
                          className={`w-4 h-4 ${
                            p.favorite ? 'text-amber-500 fill-amber-400' : 'text-slate-300'
                          }`}
                        />
                      </button>
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <button
                        type="button"
                        onClick={() => toggleProductAvailable(p.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold min-h-[34px] ${
                          p.available
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-red-50 text-red-600 border border-red-200'
                        }`}
                      >
                        {p.available ? 'Tersedia' : 'Habis'}
                      </button>
                    </td>
                    {canManageProducts && (
                      <td className="py-2.5 px-3 text-right sticky right-0 bg-white/95 z-10 shadow-[-6px_0_10px_-6px_rgba(15,23,42,0.12)]">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditorState({ open: true, product: p })}
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-200/80 bg-white hover:border-[#1d5bd6] hover:bg-blue-50 px-2.5 py-1.5 text-xs font-bold text-[#1d5bd6]"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          {confirmDeleteId === p.id ? (
                            <button
                              type="button"
                              onClick={() => {
                                deleteProduct(p.id);
                                setConfirmDeleteId(null);
                              }}
                              className="rounded-lg bg-red-600 text-white px-2.5 py-1.5 text-xs font-bold"
                            >
                              Hapus?
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(p.id)}
                              className="p-2 rounded-lg border border-red-200 text-red-600 hover:bg-red-50"
                              title="Hapus produk"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {items.length > visibleItems.length && (
          <div className="px-4 py-3 border-t border-blue-100/80 bg-blue-50/40 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-500 font-medium">
              Menampilkan {visibleItems.length} dari {items.length} produk
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setVisibleLimit((n) => n + 40)}
                className="rounded-xl border border-blue-200 bg-white hover:bg-blue-50 px-3 py-1.5 font-bold text-[#1d5bd6]"
              >
                Muat +40 Produk Lagi
              </button>
              <button
                type="button"
                onClick={() => setVisibleLimit(items.length)}
                className="rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 font-semibold text-slate-700 transition-colors"
              >
                Tampilkan Semua
              </button>
            </div>
          </div>
        )}
      </div>

      <ProductEditorModal
        open={editorState.open}
        product={editorState.product}
        onClose={() => setEditorState({ open: false, product: null })}
      />
    </div>
  );
};
