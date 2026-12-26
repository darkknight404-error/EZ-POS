import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, Layers, Minus, Plus, Ruler, UserCheck, X } from 'lucide-react';
import { PrintCartSpec, usePOS } from '../context/POSContext';
import { DiscountType, PrintUnit, Product } from '../types/pos';
import { formatRupiah } from '../utils/format';
import {
  calculatePrintAreaM2,
  formatAreaNumber,
  formatStockWithUnit,
  getMaterialStock,
  resolveTieredUnitPrice,
} from '../utils/printing';
import { getDisplayPriceForProduct, getVariantSellPrice } from '../utils/pricing';
import { isProductTrackedStock } from '../utils/stock';

interface PrintOrderItemModalProps {
  product: Product | null;
  onClose: () => void;
}

export const PrintOrderItemModal: React.FC<PrintOrderItemModalProps> = ({
  product,
  onClose,
}) => {
  const { state, draft, addToCart, notify } = usePOS();
  const activeEmployees = useMemo(
    () => state.employees.filter((e) => e.active),
    [state.employees]
  );

  const [selectedVariantId, setSelectedVariantId] = useState<string>('');
  const [lengthInput, setLengthInput] = useState<string>('1');
  const [widthInput, setWidthInput] = useState<string>('1');
  const [printUnit, setPrintUnit] = useState<PrintUnit>('m');
  const [qtyInput, setQtyInput] = useState<string>('1');
  const [note, setNote] = useState<string>('');
  const [discType, setDiscType] = useState<DiscountType>('amount');
  const [discValueInput, setDiscValueInput] = useState<string>('');
  const [selectedModifierCounts, setSelectedModifierCounts] = useState<Record<string, number>>({});
  const [employeeId, setEmployeeId] = useState<string>('');

  useEffect(() => {
    if (!product) return;
    setSelectedVariantId(product.variants?.[0]?.id || '');
    const initUnit: PrintUnit = product.printDefaultUnit || 'm';
    setPrintUnit(initUnit);
    setLengthInput(String(product.printDefaultLength ?? 1));
    setWidthInput(String(product.printDefaultWidth ?? 1));
    setQtyInput('1');
    setNote('');
    setDiscType('amount');
    setDiscValueInput('');
    setSelectedModifierCounts({});
    setEmployeeId(draft.defaultCommissionEmployeeId || '');
  }, [product, draft.defaultCommissionEmployeeId]);

  if (!product) return null;

  const mode = product.printPricingMode || 'fixed';
  const isAreaMode = mode === 'area';
  const isTieredMode = mode === 'tiered';

  const selectedVariant = product.variants?.find((v) => v.id === selectedVariantId);
  const baseUnitOrM2Price = selectedVariant
    ? getVariantSellPrice(product, selectedVariant, draft.orderType, state.settings.priceCategories)
    : getDisplayPriceForProduct(product, draft.orderType, state.settings.priceCategories)
        .displayPrice;

  const qtyNum = Math.max(1, Math.round(Number(qtyInput) || 1));
  const lenNum = Math.max(0, Number(String(lengthInput).replace(',', '.')) || 0);
  const widNum = Math.max(0, Number(String(widthInput).replace(',', '.')) || 0);

  const areaResult = calculatePrintAreaM2(
    lenNum,
    widNum,
    printUnit,
    product.printMinAreaM2 || 0
  );

  const tierResult = isTieredMode
    ? resolveTieredUnitPrice(baseUnitOrM2Price, qtyNum, product.printTiers)
    : { unitPrice: baseUnitOrM2Price, matchedTier: undefined };

  const modsPerPcs = (product.modifiers || []).reduce(
    (s, m) => s + (m.price || 0) * (selectedModifierCounts[m.id] || 0),
    0
  );

  const basePricePerPcs = isAreaMode
    ? Math.round(areaResult.billedAreaM2 * baseUnitOrM2Price)
    : tierResult.unitPrice;
  const unitPrice = Math.max(0, basePricePerPcs + modsPerPcs);
  const grossTotal = unitPrice * qtyNum;

  const cleanDiscVal = Math.max(0, Number(discValueInput) || 0);
  const computedDiscount =
    cleanDiscVal > 0
      ? discType === 'percent'
        ? Math.round((grossTotal * Math.min(100, cleanDiscVal)) / 100)
        : Math.min(grossTotal, Math.round(cleanDiscVal))
      : 0;
  const finalSubTotal = Math.max(0, grossTotal - computedDiscount);

  const trackedStock = isProductTrackedStock(product);
  const materialStock = getMaterialStock(product, selectedVariant);
  const neededStock = isAreaMode ? areaResult.billedAreaM2 * qtyNum : qtyNum;
  const stockShortage = trackedStock && materialStock < neededStock;

  const handleConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (isAreaMode && (lenNum <= 0 || widNum <= 0)) {
      notify('Masukkan ukuran Panjang (P) dan Lebar (L) yang valid.', 'error');
      return;
    }

    const hasMods = (product.modifiers?.length || 0) > 0;
    const isModRequired = Boolean(product.modifierRequired);
    const modMax = product.modifierMax && product.modifierMax > 0 ? product.modifierMax : 0;
    const totalSelectedMods = Object.values(selectedModifierCounts).reduce((s, q) => s + q, 0);
    if (hasMods && isModRequired && totalSelectedMods === 0) {
      notify('Wajib memilih minimal 1 finishing / modifier untuk produk ini.', 'error');
      return;
    }
    if (hasMods && modMax > 0 && totalSelectedMods > modMax) {
      notify(`Maksimal pilih ${modMax} finishing / modifier untuk produk ini.`, 'error');
      return;
    }

    const chosenMods = (product.modifiers || [])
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

    const printSpec: PrintCartSpec = {
      ...(isAreaMode
        ? {
            printLength: lenNum,
            printWidth: widNum,
            printUnit,
            printAreaM2: areaResult.billedAreaM2,
            printMaterialName: selectedVariant?.name,
            printPricePerM2: baseUnitOrM2Price,
            unitPriceOverride: unitPrice,
          }
        : {
            printMaterialName: selectedVariant?.name,
            printTierLabel: tierResult.matchedTier
              ? tierResult.matchedTier.label || `Grosir ≥${tierResult.matchedTier.minQty} pcs`
              : undefined,
            unitPriceOverride: unitPrice,
          }),
      ...(computedDiscount > 0
        ? {
            discountType: discType,
            discountValue: discType === 'percent' ? Math.min(100, cleanDiscVal) : cleanDiscVal,
          }
        : {}),
    };

    addToCart(
      product,
      selectedVariant?.name,
      selectedVariant?.priceDelta || 0,
      note.trim(),
      chosenMods,
      qtyNum,
      employeeId || undefined,
      printSpec
    );
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 sm:p-4 backdrop-blur-xs">
      <form
        onSubmit={handleConfirm}
        className="w-full max-w-2xl rounded-2xl bg-white border border-blue-200/70 shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-blue-200/60 bg-blue-50/45 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#1d5bd6] text-white flex items-center justify-center shrink-0">
              {isAreaMode ? <Ruler className="w-4 h-4" /> : <Calculator className="w-4 h-4" />}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[11px] font-mono-num text-slate-500">
                <span>#{product.sku}</span>
                <span>·</span>
                <span className="font-sans font-bold text-[#1d5bd6]">
                  {isAreaMode
                    ? 'Kalkulasi Luas P × L'
                    : isTieredMode
                    ? 'Harga Bertingkat (Qty)'
                    : 'Pilih Bahan & Cetak'}
                </span>
              </div>
              <h3 className="text-base font-extrabold text-slate-900 truncate">{product.name}</h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-white/70"
            aria-label="Tutup kalkulator cetak"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-4 sm:p-5 overflow-y-auto pos-scroll space-y-4 flex-1 min-h-0">
          {/* Material / Bahan Variant Selector */}
          {product.variants && product.variants.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-slate-800">
                  {product.variantAttributeName
                    ? `Pilih ${product.variantAttributeName}`
                    : isAreaMode
                    ? 'Pilih Bahan Cetak'
                    : 'Pilih Varian / Spesifikasi'}
                </label>
                {trackedStock && (
                  <span
                    className={`text-[11px] font-mono-num font-bold ${
                      stockShortage ? 'text-amber-600' : 'text-slate-600'
                    }`}
                  >
                    Stok {selectedVariant?.name || 'Produk'}:{' '}
                    {formatStockWithUnit(materialStock, product.unit || (isAreaMode ? 'm²' : 'pcs'))}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {product.variants.map((v) => {
                  const selected = selectedVariantId === v.id;
                  const vPrice = getVariantSellPrice(
                    product,
                    v,
                    draft.orderType,
                    state.settings.priceCategories
                  );
                  const vStock =
                    typeof v.stock === 'number' && Number.isFinite(v.stock) ? v.stock : null;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setSelectedVariantId(v.id)}
                      className={`p-2.5 rounded-xl border text-left transition-colors ${
                        selected
                          ? 'border-[#1d5bd6] bg-blue-50/90 text-[#1d5bd6] ring-1 ring-[#1d5bd6]/30'
                          : 'border-slate-200 bg-white hover:border-blue-300 text-slate-800'
                      }`}
                    >
                      <p className="text-xs font-extrabold truncate">{v.name}</p>
                      <p className="text-xs font-mono-num font-bold mt-0.5 text-slate-700">
                        {formatRupiah(vPrice)}
                        {isAreaMode ? '/m²' : ''}
                      </p>
                      {trackedStock && vStock !== null && (
                        <p
                          className={`text-[10px] font-mono-num mt-0.5 ${
                            vStock <= 0 ? 'text-red-600 font-bold' : 'text-slate-500'
                          }`}
                        >
                          Sisa: {formatStockWithUnit(vStock, product.unit || 'm²')}
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Tier Table Display when Tiered Mode */}
          {isTieredMode && (
            <div className="rounded-xl border border-blue-200/80 bg-blue-50/40 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  <Layers className="w-3.5 h-3.5 text-[#1d5bd6]" />
                  <span>Daftar Harga Bertingkat</span>
                </span>
                <span className="text-[11px] font-mono-num font-bold text-[#1d5bd6]">
                  Aktif: {formatRupiah(tierResult.unitPrice)}/pcs
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                <div
                  className={`rounded-lg border px-2.5 py-1.5 text-[11px] ${
                    !tierResult.matchedTier
                      ? 'border-[#1d5bd6] bg-white font-bold text-[#1d5bd6]'
                      : 'border-slate-200 bg-white/75 text-slate-600'
                  }`}
                >
                  <p>1+ pcs (Normal)</p>
                  <p className="font-mono-num">{formatRupiah(baseUnitOrM2Price)}</p>
                </div>
                {(product.printTiers || []).map((t, idx) => {
                  const isMatched = tierResult.matchedTier?.minQty === t.minQty;
                  return (
                    <button
                      key={`${t.minQty}-${idx}`}
                      type="button"
                      onClick={() => setQtyInput(String(t.minQty))}
                      className={`rounded-lg border px-2.5 py-1.5 text-[11px] text-left transition ${
                        isMatched
                          ? 'border-[#1d5bd6] bg-white font-bold text-[#1d5bd6]'
                          : 'border-slate-200 bg-white/75 hover:border-blue-300 text-slate-700'
                      }`}
                    >
                      <p>≥ {t.minQty} pcs</p>
                      <p className="font-mono-num font-bold">{formatRupiah(t.unitPrice)}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Core 2-Column Calculator Grid (P×L, QTY, Keterangan | Harga Produk, Diskon, Sub Total) */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 sm:p-4">
            {/* Left Side: Ukuran, QTY, Keterangan */}
            <div className="md:col-span-7 space-y-3">
              {isAreaMode && (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="w-20 text-xs font-bold text-slate-700 shrink-0">Ukuran</span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <label className="text-xs font-bold text-slate-600">P</label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={lengthInput}
                        onChange={(e) => setLengthInput(e.target.value)}
                        onFocus={(e) => e.target.select()}
                        className="w-20 rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-sm font-mono-num font-bold text-slate-900 focus:border-[#1d5bd6] focus:outline-none"
                      />
                      <span className="text-xs font-bold text-slate-500">×</span>
                      <label className="text-xs font-bold text-slate-600">L</label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={widthInput}
                        onChange={(e) => setWidthInput(e.target.value)}
                        onFocus={(e) => e.target.select()}
                        className="w-20 rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-sm font-mono-num font-bold text-slate-900 focus:border-[#1d5bd6] focus:outline-none"
                      />
                      <div className="inline-flex items-center gap-2 ml-1 bg-white border border-slate-200 rounded-lg px-2 py-1">
                        {(['cm', 'm'] as PrintUnit[]).map((u) => (
                          <label
                            key={u}
                            className="inline-flex items-center gap-1 text-xs font-bold text-slate-700 cursor-pointer select-none"
                          >
                            <input
                              type="radio"
                              name="printUnitModal"
                              checked={printUnit === u}
                              onChange={() => setPrintUnit(u)}
                              className="accent-[#1d5bd6]"
                            />
                            <span className="uppercase">{u}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="pl-0 sm:pl-22 text-[11px] font-mono-num text-slate-600 flex flex-wrap items-center gap-x-2">
                    <span>
                      Luas: <strong>{formatAreaNumber(areaResult.rawAreaM2)} m²</strong>
                    </span>
                    {areaResult.minApplied && (
                      <span className="text-[#1d5bd6] font-semibold">
                        (Min. tagih {formatAreaNumber(areaResult.billedAreaM2)} m²)
                      </span>
                    )}
                    {qtyNum > 1 && (
                      <span>· Total bahan: {formatAreaNumber(neededStock)} m²</span>
                    )}
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2">
                <span className="w-20 text-xs font-bold text-slate-700 shrink-0">QTY</span>
                <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() => setQtyInput(String(Math.max(1, qtyNum - 1)))}
                    disabled={qtyNum <= 1}
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                    aria-label="Kurangi qty"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="number"
                    min={1}
                    value={qtyInput}
                    onChange={(e) => setQtyInput(e.target.value)}
                    onFocus={(e) => e.target.select()}
                    className="w-16 text-center text-sm font-extrabold font-mono-num text-slate-900 bg-transparent focus:outline-none py-1"
                  />
                  <button
                    type="button"
                    onClick={() => setQtyInput(String(qtyNum + 1))}
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-[#1d5bd6] bg-blue-50 hover:bg-blue-100"
                    aria-label="Tambah qty"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex items-start gap-2">
                <label className="w-20 text-xs font-bold text-slate-700 pt-2 shrink-0">
                  *Keterangan
                </label>
                <textarea
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Contoh: Mata ayam 4 sudut, lipat pas, file via WA..."
                  className="flex-1 rounded-xl border border-blue-200 bg-white px-3 py-2 text-xs text-slate-800 focus:border-[#1d5bd6] focus:outline-none resize-y min-h-[56px]"
                />
              </div>
            </div>

            {/* Right Side: Harga Produk, Diskon, Sub Total */}
            <div className="md:col-span-5 space-y-2.5 md:border-l md:border-slate-200 md:pl-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700">Harga Produk</span>
                <div className="text-right">
                  <div className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-mono-num font-bold text-slate-900 min-w-[130px] text-right">
                    {formatRupiah(unitPrice)}
                  </div>
                  {isAreaMode && (
                    <p className="text-[10px] font-mono-num text-slate-500 mt-0.5">
                      {formatAreaNumber(areaResult.billedAreaM2)} m² × {formatRupiah(baseUnitOrM2Price)}
                      {modsPerPcs > 0 ? ` + ${formatRupiah(modsPerPcs)}` : ''}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700">Diskon</span>
                <div className="flex items-center gap-1">
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[10px] font-bold">
                    <button
                      type="button"
                      onClick={() => setDiscType('amount')}
                      className={`px-1.5 py-1 rounded ${
                        discType === 'amount' ? 'bg-[#1d5bd6] text-white' : 'text-slate-600'
                      }`}
                    >
                      Rp
                    </button>
                    <button
                      type="button"
                      onClick={() => setDiscType('percent')}
                      className={`px-1.5 py-1 rounded ${
                        discType === 'percent' ? 'bg-[#1d5bd6] text-white' : 'text-slate-600'
                      }`}
                    >
                      %
                    </button>
                  </div>
                  <input
                    type="number"
                    min={0}
                    value={discValueInput}
                    onChange={(e) => setDiscValueInput(e.target.value)}
                    placeholder="0"
                    className="w-24 rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-xs font-mono-num font-bold text-right text-slate-900 focus:border-[#1d5bd6] focus:outline-none"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-slate-900">Sub Total</span>
                <div className="text-right">
                  {computedDiscount > 0 && (
                    <p className="text-[10px] font-mono-num text-slate-400 line-through">
                      {formatRupiah(grossTotal)}
                    </p>
                  )}
                  <p className="text-lg font-extrabold font-mono-num text-[#1d5bd6]">
                    {formatRupiah(finalSubTotal)}
                  </p>
                </div>
              </div>

              {stockShortage && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-800">
                  Stok {selectedVariant?.name || product.name} tersisa{' '}
                  {formatStockWithUnit(materialStock, product.unit || 'm²')} (kebutuhan{' '}
                  {formatStockWithUnit(neededStock, product.unit || 'm²')}).
                </p>
              )}
            </div>
          </div>

          {/* Finishing / Modifiers */}
          {product.modifiers && product.modifiers.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800">Finishing / Tambahan</span>
                <span className="text-[11px] text-slate-500">
                  {product.modifierRequired ? 'Wajib pilih' : 'Opsional'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {product.modifiers.map((mod) => {
                  const modQty = selectedModifierCounts[mod.id] || 0;
                  const checked = modQty > 0;
                  return (
                    <div
                      key={mod.id}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
                        checked
                          ? 'border-[#1d5bd6] bg-blue-50/70 text-[#1d5bd6]'
                          : 'border-slate-200 bg-white text-slate-800'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate">{mod.name}</p>
                        <p className="text-[11px] font-mono-num text-slate-500">
                          {mod.price > 0 ? `+${formatRupiah(mod.price)}/pcs` : 'Gratis'}
                        </p>
                      </div>
                      <div className="inline-flex items-center gap-1 bg-white border border-slate-200 rounded-lg p-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedModifierCounts((prev) => {
                              const cur = prev[mod.id] || 0;
                              if (cur <= 1) {
                                const c = { ...prev };
                                delete c[mod.id];
                                return c;
                              }
                              return { ...prev, [mod.id]: cur - 1 };
                            })
                          }
                          disabled={modQty <= 0}
                          className="w-6 h-6 flex items-center justify-center text-slate-700 disabled:opacity-35"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="w-5 text-center text-xs font-mono-num font-bold">
                          {modQty}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedModifierCounts((prev) => ({
                              ...prev,
                              [mod.id]: (prev[mod.id] || 0) + 1,
                            }))
                          }
                          className="w-6 h-6 flex items-center justify-center text-[#1d5bd6]"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Optional Commission Operator */}
          {product.commissionEnabled && activeEmployees.length > 0 && (
            <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/50 p-3 flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-900">
                <UserCheck className="w-3.5 h-3.5 text-indigo-600" />
                <span>Desainer / Operator</span>
              </label>
              <select
                value={employeeId}
                onChange={(e) => setEmployeeId(e.target.value)}
                className="rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 focus:border-[#1d5bd6] focus:outline-none"
              >
                <option value="">Pilih Operator (Opsional)</option>
                {activeEmployees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name}
                    {emp.roleTitle ? ` · ${emp.roleTitle}` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-28 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 py-2.5 text-sm font-semibold text-slate-700 min-h-[44px]"
          >
            Batal
          </button>
          <button
            type="submit"
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] py-2.5 px-4 text-sm font-bold text-white min-h-[44px]"
          >
            <Plus className="w-4 h-4" />
            <span>
              Tambah ke Pesanan (+{qtyNum}) · {formatRupiah(finalSubTotal)}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
};
