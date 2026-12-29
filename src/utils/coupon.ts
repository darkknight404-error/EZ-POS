import { Coupon } from '../types/pos';
import { formatRupiah } from './format';

export function normalizeCouponCode(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

export interface CouponEvaluationResult {
  valid: boolean;
  discountAmount: number;
  reason?: string;
}

/**
 * Validasi dan hitung potongan kupon terhadap nilai belanja setelah diskon item & promo.
 */
export function evaluateCoupon(
  coupon: Coupon | undefined | null,
  eligibleAmount: number,
  options?: {
    now?: Date;
    channel?: 'pos' | 'online';
    ignoreUsageLimit?: boolean;
  }
): CouponEvaluationResult {
  if (!coupon) {
    return { valid: false, discountAmount: 0, reason: 'Kode kupon tidak ditemukan.' };
  }
  if (!coupon.active) {
    return { valid: false, discountAmount: 0, reason: `Kupon ${coupon.code} sedang nonaktif.` };
  }
  if (options?.channel === 'online' && coupon.allowOnlineOrder === false) {
    return {
      valid: false,
      discountAmount: 0,
      reason: `Kupon ${coupon.code} hanya berlaku untuk transaksi di kasir.`,
    };
  }

  const now = options?.now || new Date();
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;

  if (coupon.startDate && coupon.startDate.trim() && todayKey < coupon.startDate.trim()) {
    return {
      valid: false,
      discountAmount: 0,
      reason: `Kupon ${coupon.code} baru berlaku mulai ${coupon.startDate}.`,
    };
  }
  if (coupon.endDate && coupon.endDate.trim() && todayKey > coupon.endDate.trim()) {
    return {
      valid: false,
      discountAmount: 0,
      reason: `Kupon ${coupon.code} sudah kedaluwarsa (${coupon.endDate}).`,
    };
  }

  if (
    !options?.ignoreUsageLimit &&
    coupon.usageLimit &&
    coupon.usageLimit > 0 &&
    (coupon.usedCount || 0) >= coupon.usageLimit
  ) {
    return {
      valid: false,
      discountAmount: 0,
      reason: `Kuota pemakaian kupon ${coupon.code} sudah habis.`,
    };
  }

  const base = Math.max(0, eligibleAmount || 0);
  const minAmt = Math.max(0, coupon.minOrderAmount || 0);
  if (minAmt > 0 && base < minAmt) {
    return {
      valid: false,
      discountAmount: 0,
      reason: `Minimal belanja ${formatRupiah(minAmt)} untuk kupon ${coupon.code}.`,
    };
  }

  const rawVal = Math.max(0, Number(coupon.discountValue) || 0);
  let discountAmount = 0;
  if (coupon.discountType === 'percent') {
    const pct = Math.min(100, rawVal);
    discountAmount = Math.round((base * pct) / 100);
    if (coupon.maxDiscountAmount && coupon.maxDiscountAmount > 0) {
      discountAmount = Math.min(discountAmount, coupon.maxDiscountAmount);
    }
  } else {
    discountAmount = Math.round(rawVal);
  }
  discountAmount = Math.min(base, Math.max(0, discountAmount));

  return { valid: true, discountAmount };
}
