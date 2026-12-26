import { Product, ProductType } from '../types/pos';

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
