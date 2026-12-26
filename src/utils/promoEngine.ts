import { CartItem, Product, PromoApplication, PromoRule, UserRole } from '../types/pos';
import { calcCartLineDiscount } from './format';

export interface PromoEvaluationResult {
  promoDiscountAmount: number;
  appliedPromos: PromoApplication[];
}

function doesItemMatchPromo(
  item: CartItem,
  promo: PromoRule,
  productCatMap: Map<string, string>
): boolean {
  if (item.qty <= 0 || item.isPromoGift || item.isPointReward || item.isCustom) {
    return false;
  }
  if (promo.targetProductId) {
    return item.productId === promo.targetProductId;
  }
  if (promo.targetCategory) {
    return (productCatMap.get(item.productId) || '').trim() === promo.targetCategory.trim();
  }
  return true;
}

export function syncAutoPromoGiftItems(
  items: CartItem[],
  products: Product[],
  promos: PromoRule[],
  defaultActor?: { id?: string; name?: string; role?: UserRole }
): CartItem[] {
  const existingGifts = items.filter((it) => Boolean(it.isPromoGift));
  const regularItems = items.filter((it) => !it.isPromoGift);

  const productMap = new Map(products.map((p) => [p.id, p]));
  const productCatMap = new Map(products.map((p) => [p.id, p.category]));
  const nextGiftLines: CartItem[] = [];

  for (const promo of promos) {
    if (!promo.active || promo.type !== 'buy_x_get_y') continue;

    const buyQty = Math.max(1, Math.round(promo.buyQty || 1));
    const getQty = Math.max(1, Math.round(promo.getQty || 1));
    const perMultiple = promo.applyPerMultiple !== false;

    const matchingLines = regularItems.filter((it) =>
      doesItemMatchPromo(it, promo, productCatMap)
    );
    const totalMatchingQty = matchingLines.reduce((s, it) => s + it.qty, 0);
    if (totalMatchingQty < buyQty) continue;

    const freeQty = perMultiple
      ? Math.floor(totalMatchingQty / buyQty) * getQty
      : getQty;
    if (freeQty <= 0) continue;

    let freeProd: Product | undefined;
    if (promo.freeProductId) {
      freeProd = productMap.get(promo.freeProductId);
    } else {
      const sortedMatches = [...matchingLines].sort((a, b) => {
        if (b.qty !== a.qty) return b.qty - a.qty;
        return a.unitPrice - b.unitPrice;
      });
      for (const candidate of sortedMatches) {
        const found = productMap.get(candidate.productId);
        if (found) {
          freeProd = found;
          break;
        }
      }
    }

    if (!freeProd) continue;

    const existingGift = existingGifts.find(
      (g) => g.promoRuleId === promo.id && g.productId === freeProd!.id
    );
    const firstMatch = matchingLines[0];

    nextGiftLines.push({
      lineId: existingGift?.lineId || `pgift_${promo.id}`,
      productId: freeProd.id,
      sku: freeProd.sku,
      name: freeProd.name,
      unitPrice: 0,
      cost: freeProd.cost,
      qty: freeQty,
      note: `Gratis Promo: ${promo.name}`,
      isPromoGift: true,
      promoRuleId: promo.id,
      isSavedLine: existingGift?.isSavedLine,
      addedById: existingGift?.addedById ?? defaultActor?.id ?? firstMatch?.addedById,
      addedByName:
        existingGift?.addedByName ??
        defaultActor?.name ??
        firstMatch?.addedByName ??
        'Promo Otomatis',
      addedByRole: existingGift?.addedByRole ?? defaultActor?.role ?? firstMatch?.addedByRole,
    });
  }

  return [...regularItems, ...nextGiftLines];
}

export function evaluatePromos(
  items: CartItem[],
  products: Product[],
  promos: PromoRule[]
): PromoEvaluationResult {
  if (!items.length || !promos.length) {
    return { promoDiscountAmount: 0, appliedPromos: [] };
  }

  const productCatMap = new Map(products.map((p) => [p.id, p.category]));
  const appliedPromos: PromoApplication[] = [];
  let totalPromoDiscount = 0;

  for (const promo of promos) {
    if (!promo.active) continue;
    const buyQty = Math.max(1, Math.round(promo.buyQty || 1));

    const matchingLines = items.filter((it) => doesItemMatchPromo(it, promo, productCatMap));
    const totalMatchingQty = matchingLines.reduce((s, it) => s + it.qty, 0);
    if (totalMatchingQty <= 0) continue;

    if (promo.type === 'buy_x_get_y') {
      const getQty = Math.max(1, Math.round(promo.getQty || 1));
      const perMultiple = promo.applyPerMultiple !== false;

      // When auto-gift line is present in cart (unitPrice 0), record applied promo without double-discounting
      const autoGiftLines = items.filter(
        (it) => it.isPromoGift && it.promoRuleId === promo.id && it.qty > 0
      );
      if (autoGiftLines.length > 0) {
        const autoQty = autoGiftLines.reduce((s, g) => s + g.qty, 0);
        const giftNames = Array.from(new Set(autoGiftLines.map((g) => g.name))).join(', ');
        appliedPromos.push({
          promoId: promo.id,
          promoName: promo.name,
          type: promo.type,
          discountAmount: 0,
          freeQty: autoQty,
          summary: `Gratis ${autoQty}x ${giftNames} (Otomatis)`,
        });
        continue;
      }

      if (promo.freeProductId && promo.freeProductId !== promo.targetProductId) {
        const freeLines = items.filter(
          (it) =>
            it.productId === promo.freeProductId &&
            it.qty > 0 &&
            !it.isPromoGift &&
            !it.isPointReward
        );
        if (freeLines.length === 0 || totalMatchingQty < buyQty) continue;
        const eligibleFreeQty = perMultiple
          ? Math.floor(totalMatchingQty / buyQty) * getQty
          : getQty;
        if (eligibleFreeQty <= 0) continue;

        const unitPrices: number[] = [];
        for (const fl of freeLines) {
          for (let i = 0; i < fl.qty; i++) {
            unitPrices.push(Math.max(0, fl.unitPrice));
          }
        }
        unitPrices.sort((a, b) => a - b);
        const granted = Math.min(eligibleFreeQty, unitPrices.length);
        const disc = unitPrices.slice(0, granted).reduce((s, p) => s + p, 0);
        if (disc > 0) {
          totalPromoDiscount += disc;
          appliedPromos.push({
            promoId: promo.id,
            promoName: promo.name,
            type: promo.type,
            discountAmount: disc,
            freeQty: granted,
            summary: `Gratis ${granted}x item promo`,
          });
        }
      } else {
        const groupSize = buyQty + getQty;
        if (totalMatchingQty < groupSize) continue;
        const freeUnits = perMultiple
          ? Math.floor(totalMatchingQty / groupSize) * getQty
          : getQty;
        if (freeUnits <= 0) continue;

        const unitPrices: number[] = [];
        for (const ml of matchingLines) {
          for (let i = 0; i < ml.qty; i++) {
            unitPrices.push(Math.max(0, ml.unitPrice));
          }
        }
        unitPrices.sort((a, b) => a - b);
        const granted = Math.min(freeUnits, unitPrices.length);
        const disc = unitPrices.slice(0, granted).reduce((s, p) => s + p, 0);
        if (disc > 0) {
          totalPromoDiscount += disc;
          appliedPromos.push({
            promoId: promo.id,
            promoName: promo.name,
            type: promo.type,
            discountAmount: disc,
            freeQty: granted,
            summary: `Beli ${buyQty} Gratis ${getQty} (${granted} item gratis)`,
          });
        }
      }
    } else if (promo.type === 'buy_x_discount') {
      if (totalMatchingQty < buyQty) continue;
      const matchedNetValue = matchingLines.reduce(
        (s, it) => s + Math.max(0, it.unitPrice * it.qty - calcCartLineDiscount(it)),
        0
      );
      if (matchedNetValue <= 0) continue;

      const dType = promo.discountType || 'percent';
      const dVal = Math.max(0, promo.discountValue || 0);
      if (dVal <= 0) continue;

      let disc = 0;
      if (dType === 'percent') {
        const pct = Math.min(100, dVal);
        disc = Math.round((matchedNetValue * pct) / 100);
      } else {
        const multiples =
          promo.applyPerMultiple !== false ? Math.floor(totalMatchingQty / buyQty) : 1;
        disc = Math.min(matchedNetValue, Math.round(multiples * dVal));
      }

      if (disc > 0) {
        totalPromoDiscount += disc;
        appliedPromos.push({
          promoId: promo.id,
          promoName: promo.name,
          type: promo.type,
          discountAmount: disc,
          summary:
            dType === 'percent'
              ? `Beli ${buyQty} Diskon ${Math.min(100, dVal)}%`
              : `Beli ${buyQty} Potongan`,
        });
      }
    }
  }

  return {
    promoDiscountAmount: totalPromoDiscount,
    appliedPromos,
  };
}
