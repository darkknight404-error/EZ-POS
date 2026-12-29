import { Product, ProductType, ProductUnitOption } from '../types/pos';

export function roundStock(val: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 10000) / 10000;
}

export function getUnitFactorToBase(unit?: ProductUnitOption | null): number {
  if (!unit) return 1;
  if (unit.ratioMode === 'sub' && unit.displayRatio && unit.displayRatio > 0) {
    return 1 / unit.displayRatio;
  }
  if (unit.ratioMode === 'super' && unit.displayRatio && unit.displayRatio > 0) {
    return unit.displayRatio;
  }
  const f = Number(unit.baseUnitsPerUnit);
  return Number.isFinite(f) && f > 0 ? f : 1;
}

export function formatStockNumber(val: number): string {
  const clean = Math.round((Number(val) || 0) * 100) / 100;
  return clean.toLocaleString('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

export function formatMultiUnitStock(product: Product, stockOverride?: number): string {
  const rawStock = roundStock(stockOverride !== undefined ? stockOverride : product.stock || 0);
  const baseUnit = (product.unit || 'pcs').trim();
  const units = (product.multiUnits || []).filter(
    (u) => u && u.name.trim() && getUnitFactorToBase(u) > 0
  );
  // Find the largest sub-unit (factor < 1, i.e., smaller than base unit like Batang vs Bungkus)
  const subUnits = units
    .filter((u) => {
      const f = getUnitFactorToBase(u);
      return f > 0 && f < 0.9999;
    })
    .sort((a, b) => getUnitFactorToBase(b) - getUnitFactorToBase(a));

  if (subUnits.length > 0) {
    const sub = subUnits[0];
    const itemsPerBase =
      sub.ratioMode === 'sub' && sub.displayRatio && sub.displayRatio > 0
        ? sub.displayRatio
        : Math.round(1 / getUnitFactorToBase(sub));
    if (itemsPerBase > 1) {
      const sign = rawStock < 0 ? '-' : '';
      const absStock = Math.abs(rawStock);
      const totalSub = Math.round(absStock * itemsPerBase);
      const wholeBase = Math.floor(totalSub / itemsPerBase);
      const remSub = totalSub % itemsPerBase;
      if (wholeBase === 0 && remSub === 0) return `0 ${baseUnit}`;
      if (remSub === 0) return `${sign}${wholeBase} ${baseUnit}`;
      if (wholeBase === 0) return `${sign}${remSub} ${sub.name}`;
      return `${sign}${wholeBase} ${baseUnit} ${remSub} ${sub.name}`;
    }
  }
  return `${formatStockNumber(rawStock)} ${baseUnit}`;
}

export function formatSignedStockDelta(delta: number, unit?: string): string {
  const clean = roundStock(delta);
  const prefix = clean > 0 ? '+' : '';
  return `${prefix}${formatStockNumber(clean)}${unit ? ` ${unit}` : ''}`;
}

export function getProductType(product: Product): ProductType {
  if (product.productType) return product.productType;
  if (product.isBundle || (product.bundleItems && product.bundleItems.length > 0)) {
    return 'bundle';
  }
  if (product.trackStock === false) {
    return 'regular';
  }
  return 'stocked';
}

export function getProductTypeLabel(product: Product): string {
  const t = getProductType(product);
  if (t === 'bundle') return 'Produk Bundle';
  if (t === 'regular') return 'Produk Biasa';
  return 'Produk Stok';
}

export function isProductUsingBundle(product: Product): boolean {
  return (
    getProductType(product) === 'bundle' ||
    Boolean(product.isBundle || (product.bundleItems && product.bundleItems.length > 0))
  );
}

export function isProductTrackedStock(product: Product): boolean {
  const t = getProductType(product);
  if (t === 'bundle' || t === 'regular') return false;
  return product.trackStock !== false;
}

export function isProductVisibleInPOS(product: Product): boolean {
  return product.showInPOS !== false;
}

export function getBundleComponentStock(product: Product, allProducts: Product[]): number {
  if (!product.bundleItems || product.bundleItems.length === 0) {
    return product.stock;
  }
  let minAvailable = Infinity;
  for (const item of product.bundleItems) {
    const comp = allProducts.find((p) => p.id === item.productId);
    if (!comp || item.qty <= 0) {
      return 0;
    }
    if (!isProductTrackedStock(comp)) {
      continue;
    }
    const possible = Math.floor(comp.stock / item.qty);
    if (possible < minAvailable) {
      minAvailable = possible;
    }
  }
  return Number.isFinite(minAvailable) ? Math.max(0, minAvailable) : product.stock;
}

