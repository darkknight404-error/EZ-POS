import {
  BusinessType,
  OrderType,
  PriceCategory,
  Product,
  ProductUnitOption,
  ProductVariant,
  WholesaleTier,
} from '../types/pos';
import { getOrderTypeOptions } from './businessMode';

export function resolvePriceCategoryForOrderType(
  orderType: string,
  priceCategories?: PriceCategory[]
): PriceCategory | undefined {
  if (!priceCategories || priceCategories.length === 0) return undefined;
  const cleanType = orderType.trim().toLowerCase();
  if (!cleanType) return undefined;
  return priceCategories.find(
    (pc) =>
      pc.active &&
      pc.linkedOrderTypes.some((lt) => lt.trim().toLowerCase() === cleanType)
  );
}

export function getEffectiveOrderTypeOptions(
  businessType: BusinessType,
  tablesEnabled: boolean,
  priceCategories?: PriceCategory[]
): Array<{ value: OrderType; label: string; priceCategoryName?: string }> {
  const base = getOrderTypeOptions(businessType, tablesEnabled);
  const seen = new Set(base.map((b) => b.value.trim().toLowerCase()));
  const result: Array<{ value: OrderType; label: string; priceCategoryName?: string }> =
    base.map((b) => {
      const matched = resolvePriceCategoryForOrderType(b.value, priceCategories);
      return {
        ...b,
        priceCategoryName: matched?.name,
      };
    });

  if (priceCategories && priceCategories.length > 0) {
    for (const pc of priceCategories) {
      if (!pc.active) continue;
      for (const rawType of pc.linkedOrderTypes) {
        const clean = rawType.trim();
        if (!clean) continue;
        const lower = clean.toLowerCase();
        if (seen.has(lower)) continue;
        seen.add(lower);
        result.push({
          value: clean as OrderType,
          label: clean,
          priceCategoryName: pc.name,
        });
      }
    }
  }

  return result;
}

export function applyPriceCategoryRule(
  basePrice: number,
  priceCat?: PriceCategory
): number {
  const cleanBase = Math.max(0, Number(basePrice) || 0);
  if (!priceCat) return cleanBase;
  const val = Number(priceCat.adjustmentValue || 0);
  if (priceCat.adjustmentMode === 'percent_markup' && val !== 0) {
    return Math.max(0, Math.round(cleanBase * (1 + val / 100)));
  }
  if (priceCat.adjustmentMode === 'amount_markup' && val !== 0) {
    return Math.max(0, Math.round(cleanBase + val));
  }
  return cleanBase;
}

export function computeProductSellPrice(
  product: Product,
  orderType: string,
  priceCategories?: PriceCategory[],
  variantName?: string
): number {
  const variant = variantName
    ? product.variants?.find((v) => v.name === variantName)
    : undefined;
  const normalPrice = Math.max(0, (product.price || 0) + (variant?.priceDelta || 0));
  const priceCat = resolvePriceCategoryForOrderType(orderType, priceCategories);
  if (!priceCat) return normalPrice;

  if (variant) {
    const varOverride = variant.categoryPrices?.[priceCat.id];
    if (typeof varOverride === 'number' && Number.isFinite(varOverride) && varOverride >= 0) {
      return Math.max(0, Math.round(varOverride));
    }
    const prodOverride = product.categoryPrices?.[priceCat.id];
    if (typeof prodOverride === 'number' && Number.isFinite(prodOverride) && prodOverride >= 0) {
      return Math.max(0, Math.round(prodOverride + (variant.priceDelta || 0)));
    }
    return applyPriceCategoryRule(normalPrice, priceCat);
  }

  const prodOverride = product.categoryPrices?.[priceCat.id];
  if (typeof prodOverride === 'number' && Number.isFinite(prodOverride) && prodOverride >= 0) {
    return Math.max(0, Math.round(prodOverride));
  }
  return applyPriceCategoryRule(normalPrice, priceCat);
}

export function getVariantSellPrice(
  product: Product,
  variant: ProductVariant,
  orderType: string,
  priceCategories?: PriceCategory[]
): number {
  return computeProductSellPrice(product, orderType, priceCategories, variant.name);
}

export function getDisplayPriceForProduct(
  product: Product,
  orderType: string,
  priceCategories?: PriceCategory[]
): {
  displayPrice: number;
  normalPrice: number;
  activeCategory?: PriceCategory;
  hasPriceDifference: boolean;
} {
  const activeCategory = resolvePriceCategoryForOrderType(orderType, priceCategories);
  const firstVar = product.variants && product.variants.length > 0 ? product.variants[0] : undefined;
  const normalPrice = Math.max(0, (product.price || 0) + (firstVar?.priceDelta || 0));
  const displayPrice = firstVar
    ? computeProductSellPrice(product, orderType, priceCategories, firstVar.name)
    : computeProductSellPrice(product, orderType, priceCategories);
  return {
    displayPrice,
    normalPrice,
    activeCategory,
    hasPriceDifference: Boolean(activeCategory && displayPrice !== normalPrice),
  };
}

export function resolveWholesaleTierPrice(
  product: Product | undefined,
  qty: number,
  normalUnitPrice: number,
  unitId?: string
): { unitPrice: number; matchedTier?: WholesaleTier } {
  const cleanPrice = Math.max(0, Math.round(normalUnitPrice || 0));
  const cleanQty = Math.max(0, Number(qty) || 0);
  if (!product || !product.wholesaleTiers || product.wholesaleTiers.length === 0 || cleanQty <= 0) {
    return { unitPrice: cleanPrice };
  }
  const eligible = product.wholesaleTiers
    .filter((t) => {
      if (!t || !(t.minQty > 0) || !(t.unitPrice >= 0)) return false;
      if (unitId) {
        return t.unitId === unitId;
      }
      return !t.unitId;
    })
    .sort((a, b) => b.minQty - a.minQty);
  const matched = eligible.find((t) => cleanQty >= t.minQty);
  if (!matched) return { unitPrice: cleanPrice };
  return {
    unitPrice: Math.max(0, Math.round(matched.unitPrice)),
    matchedTier: matched,
  };
}

export function getUnitBaseSellPrice(
  product: Product,
  orderType: string,
  priceCategories?: PriceCategory[],
  variantName?: string,
  unitOption?: ProductUnitOption | null
): number {
  if (unitOption) {
    const variant = variantName
      ? product.variants?.find((v) => v.name === variantName)
      : undefined;
    return Math.max(0, Math.round((unitOption.price || 0) + (variant?.priceDelta || 0)));
  }
  return computeProductSellPrice(product, orderType, priceCategories, variantName);
}

