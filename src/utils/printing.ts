import {
  CartItem,
  Order,
  PrintPriceTier,
  PrintUnit,
  Product,
  ProductVariant,
  SpkProductionStatus,
} from '../types/pos';

export interface SpkStatusMeta {
  id: SpkProductionStatus;
  label: string;
  shortLabel: string;
  textCls: string;
  bgCls: string;
}

export const SPK_STATUS_STEPS: SpkStatusMeta[] = [
  {
    id: 'antri_desain',
    label: 'Antri Desain / File',
    shortLabel: 'Antri Desain',
    textCls: 'text-slate-700',
    bgCls: 'bg-slate-100 border-slate-200',
  },
  {
    id: 'proses_cetak',
    label: 'Proses Cetak',
    shortLabel: 'Proses Cetak',
    textCls: 'text-[#1d5bd6]',
    bgCls: 'bg-blue-50 border-blue-200',
  },
  {
    id: 'finishing',
    label: 'Finishing',
    shortLabel: 'Finishing',
    textCls: 'text-amber-700',
    bgCls: 'bg-amber-50 border-amber-200',
  },
  {
    id: 'siap_ambil',
    label: 'Siap Diambil',
    shortLabel: 'Siap Diambil',
    textCls: 'text-emerald-700',
    bgCls: 'bg-emerald-50 border-emerald-200',
  },
  {
    id: 'selesai_diambil',
    label: 'Selesai / Diambil',
    shortLabel: 'Selesai',
    textCls: 'text-emerald-800',
    bgCls: 'bg-emerald-100/80 border-emerald-300',
  },
];

export function getSpkStatusMeta(status?: SpkProductionStatus): SpkStatusMeta {
  return SPK_STATUS_STEPS.find((s) => s.id === status) || SPK_STATUS_STEPS[0];
}

export function roundAreaM2(val: number): number {
  if (!Number.isFinite(val) || val <= 0) return 0;
  return Math.round(val * 10000) / 10000;
}

export function formatAreaNumber(val: number): string {
  const clean = Math.round((Number(val) || 0) * 100) / 100;
  return clean.toLocaleString('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

export function formatStockWithUnit(stock: number, unit?: string): string {
  const clean = Math.round((Number(stock) || 0) * 100) / 100;
  const formatted = clean.toLocaleString('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  return unit ? `${formatted} ${unit}` : formatted;
}

export function calculatePrintAreaM2(
  length: number,
  width: number,
  unit: PrintUnit = 'm',
  minAreaM2 = 0
): { rawAreaM2: number; billedAreaM2: number; minApplied: boolean } {
  const p = Math.max(0, Number(length) || 0);
  const l = Math.max(0, Number(width) || 0);
  const raw = unit === 'cm' ? (p / 100) * (l / 100) : p * l;
  const rawRounded = roundAreaM2(raw);
  const minVal = Math.max(0, Number(minAreaM2) || 0);
  const billed = minVal > 0 && rawRounded > 0 && rawRounded < minVal ? minVal : rawRounded;
  return {
    rawAreaM2: rawRounded,
    billedAreaM2: roundAreaM2(billed),
    minApplied: minVal > 0 && rawRounded > 0 && rawRounded < minVal,
  };
}

export function resolveTieredUnitPrice(
  basePrice: number,
  qty: number,
  tiers?: PrintPriceTier[]
): { unitPrice: number; matchedTier?: PrintPriceTier } {
  const cleanQty = Math.max(1, Number(qty) || 1);
  if (!tiers || tiers.length === 0) {
    return { unitPrice: Math.max(0, Math.round(basePrice)) };
  }
  const sorted = [...tiers]
    .filter((t) => t.minQty > 0 && t.unitPrice >= 0)
    .sort((a, b) => b.minQty - a.minQty);
  const matched = sorted.find((t) => cleanQty >= t.minQty);
  if (!matched) {
    return { unitPrice: Math.max(0, Math.round(basePrice)) };
  }
  return { unitPrice: Math.max(0, Math.round(matched.unitPrice)), matchedTier: matched };
}

export function getMaterialStock(
  product: Product,
  variant?: ProductVariant | string
): number {
  const varObj =
    typeof variant === 'string'
      ? product.variants?.find((v) => v.name === variant)
      : variant;
  if (varObj && typeof varObj.stock === 'number' && Number.isFinite(varObj.stock)) {
    return Math.max(0, varObj.stock);
  }
  return Math.max(0, Number(product.stock) || 0);
}

export function getDisplayProductStock(product: Product): {
  stock: number;
  hasPerVariantStock: boolean;
} {
  const variants = product.variants || [];
  const trackedVariants = variants.filter(
    (v) => typeof v.stock === 'number' && Number.isFinite(v.stock)
  );
  if (trackedVariants.length > 0) {
    const sum = trackedVariants.reduce((s, v) => s + Math.max(0, v.stock || 0), 0);
    return { stock: roundAreaM2(sum), hasPerVariantStock: true };
  }
  return {
    stock: roundAreaM2(Math.max(0, Number(product.stock) || 0)),
    hasPerVariantStock: false,
  };
}

export function formatPrintSpecSummary(item: CartItem): string | null {
  const parts: string[] = [];
  if (item.printLength && item.printWidth && item.printAreaM2) {
    const u = item.printUnit || 'm';
    const dim = `${formatAreaNumber(item.printLength)}×${formatAreaNumber(item.printWidth)}${u}`;
    const totalM2 = roundAreaM2(item.printAreaM2 * item.qty);
    parts.push(
      item.qty > 1
        ? `${dim} (${formatAreaNumber(item.printAreaM2)} m²/pcs · Total ${formatAreaNumber(totalM2)} m²)`
        : `${dim} (${formatAreaNumber(item.printAreaM2)} m²)`
    );
  }
  const mat = item.printMaterialName || item.variantName;
  if (mat && item.printPricePerM2) {
    parts.push(`${mat} @Rp ${item.printPricePerM2.toLocaleString('id-ID')}/m²`);
  } else if (item.printTierLabel) {
    parts.push(item.printTierLabel);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

export function getOrderPaidTotal(order: Order): number {
  if (typeof order.paidTotal === 'number' && Number.isFinite(order.paidTotal)) {
    return Math.max(0, order.paidTotal);
  }
  if (order.status === 'paid') return order.total;
  const fromPayments = (order.payments || []).reduce((s, p) => s + (p.amount || 0), 0);
  return Math.max(0, fromPayments);
}

export function getOrderRemainingBalance(order: Order): number {
  if (order.status === 'voided') return 0;
  if (typeof order.remainingBalance === 'number' && Number.isFinite(order.remainingBalance)) {
    return Math.max(0, order.remainingBalance);
  }
  if (order.status === 'paid') return 0;
  return Math.max(0, order.total - getOrderPaidTotal(order));
}

export function isPercetakanSpkOrDpOrder(order: Order): boolean {
  return Boolean(
    order.spkNumber ||
      order.spkStatus ||
      order.paymentStatus === 'dp' ||
      order.paymentStatus === 'unpaid' ||
      order.items.some((it) => Boolean(it.printAreaM2))
  );
}

export function createDefaultPercetakanProducts(): Product[] {
  return [
    {
      id: 'prd_prt_banner',
      sku: 'PRT-BNR-01',
      name: 'Cetak Spanduk / Banner',
      category: 'Spanduk & Banner',
      price: 25000,
      cost: 12000,
      stock: 240,
      minStock: 15,
      unit: 'm²',
      favorite: true,
      available: true,
      showInPOS: true,
      trackStock: true,
      productType: 'stocked',
      businessType: 'percetakan',
      printPricingMode: 'area',
      printDefaultUnit: 'm',
      printDefaultLength: 2,
      printDefaultWidth: 1,
      printMinAreaM2: 1,
      variantAttributeName: 'Bahan',
      variants: [
        { id: 'var_prt_flexy280', name: 'Bahan A (Flexy 280gr)', priceDelta: 0, stock: 100 },
        { id: 'var_prt_flexy340', name: 'Bahan B (Flexy 340gr)', priceDelta: 5000, stock: 80 },
        { id: 'var_prt_korcin', name: 'Bahan C (Korcin / Korea)', priceDelta: 10000, stock: 60 },
      ],
      modifiers: [
        { id: 'mod_prt_mataayam', name: 'Mata Ayam / Ring', price: 2000 },
        { id: 'mod_prt_selongsong', name: 'Selongsong Bambu', price: 5000 },
        { id: 'mod_prt_lipatpas', name: 'Lipat Pas / Lem', price: 0 },
      ],
    },
    {
      id: 'prd_prt_stiker',
      sku: 'PRT-STK-01',
      name: 'Cetak Stiker Meteran',
      category: 'Stiker & Label',
      price: 65000,
      cost: 28000,
      stock: 120,
      minStock: 10,
      unit: 'm²',
      favorite: true,
      available: true,
      showInPOS: true,
      trackStock: true,
      productType: 'stocked',
      businessType: 'percetakan',
      printPricingMode: 'area',
      printDefaultUnit: 'm',
      printDefaultLength: 1,
      printDefaultWidth: 1,
      printMinAreaM2: 0.5,
      variantAttributeName: 'Bahan',
      variants: [
        { id: 'var_prt_vinylgloss', name: 'Vinyl Glossy', priceDelta: 0, stock: 50 },
        { id: 'var_prt_vinyldoff', name: 'Vinyl Matte / Doff', priceDelta: 5000, stock: 40 },
        { id: 'var_prt_transparan', name: 'Stiker Transparan', priceDelta: 10000, stock: 30 },
      ],
      modifiers: [
        { id: 'mod_prt_lamgloss', name: 'Laminasi Glossy', price: 15000 },
        { id: 'mod_prt_lamdoff', name: 'Laminasi Doff', price: 15000 },
        { id: 'mod_prt_kisscut', name: 'Cutting Kiss-Cut', price: 10000 },
      ],
    },
    {
      id: 'prd_prt_brosur',
      sku: 'PRT-BRS-01',
      name: 'Cetak Brosur A4 (Art Paper 150gr)',
      category: 'Brosur & Kertas',
      price: 2500,
      cost: 900,
      stock: 2000,
      minStock: 100,
      unit: 'lembar',
      favorite: false,
      available: true,
      showInPOS: true,
      trackStock: true,
      productType: 'stocked',
      businessType: 'percetakan',
      printPricingMode: 'tiered',
      printTiers: [
        { id: 'tier_brs_50', minQty: 50, unitPrice: 2000, label: 'Min. 50 lbr' },
        { id: 'tier_brs_100', minQty: 100, unitPrice: 1500, label: 'Paket 100+' },
        { id: 'tier_brs_500', minQty: 500, unitPrice: 1000, label: 'Partai 500+' },
      ],
      modifiers: [
        { id: 'mod_prt_lipat2', name: 'Lipat 2 / Lipat 3', price: 200 },
      ],
    },
    {
      id: 'prd_prt_kartunama',
      sku: 'PRT-KRT-01',
      name: 'Cetak Kartu Nama (1 Box = 100 lbr)',
      category: 'Brosur & Kertas',
      price: 35000,
      cost: 15000,
      stock: 100,
      minStock: 10,
      unit: 'box',
      favorite: false,
      available: true,
      showInPOS: true,
      trackStock: true,
      productType: 'stocked',
      businessType: 'percetakan',
      printPricingMode: 'tiered',
      printTiers: [
        { id: 'tier_krt_5', minQty: 5, unitPrice: 30000, label: 'Grosir ≥5 box' },
        { id: 'tier_krt_10', minQty: 10, unitPrice: 25000, label: 'Partai ≥10 box' },
      ],
      modifiers: [
        { id: 'mod_prt_round', name: 'Sudut Tumpul (Rounded)', price: 5000 },
      ],
    },
  ];
}
