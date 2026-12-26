import { CommissionType, DiscountType } from '../types/pos';

export interface WorldCurrency {
  code: string;
  name: string;
  symbol: string;
  locale: string;
  decimals: number;
}

export const WORLD_CURRENCIES: WorldCurrency[] = [
  { code: 'IDR', name: 'Indonesian Rupiah', symbol: 'Rp', locale: 'id-ID', decimals: 0 },
  { code: 'USD', name: 'US Dollar', symbol: '$', locale: 'en-US', decimals: 2 },
  { code: 'SGD', name: 'Singapore Dollar', symbol: 'S$', locale: 'en-SG', decimals: 2 },
  { code: 'MYR', name: 'Malaysian Ringgit', symbol: 'RM', locale: 'ms-MY', decimals: 2 },
  { code: 'EUR', name: 'Euro', symbol: '€', locale: 'de-DE', decimals: 2 },
  { code: 'GBP', name: 'British Pound', symbol: '£', locale: 'en-GB', decimals: 2 },
  { code: 'JPY', name: 'Japanese Yen', symbol: '¥', locale: 'ja-JP', decimals: 0 },
  { code: 'KRW', name: 'South Korean Won', symbol: '₩', locale: 'ko-KR', decimals: 0 },
  { code: 'THB', name: 'Thai Baht', symbol: '฿', locale: 'th-TH', decimals: 2 },
  { code: 'VND', name: 'Vietnamese Dong', symbol: '₫', locale: 'vi-VN', decimals: 0 },
  { code: 'PHP', name: 'Philippine Peso', symbol: '₱', locale: 'en-PH', decimals: 2 },
  { code: 'AUD', name: 'Australian Dollar', symbol: 'A$', locale: 'en-AU', decimals: 2 },
  { code: 'SAR', name: 'Saudi Riyal', symbol: 'SAR', locale: 'ar-SA', decimals: 2 },
  { code: 'AED', name: 'UAE Dirham', symbol: 'AED', locale: 'ar-AE', decimals: 2 },
  { code: 'CNY', name: 'Chinese Yuan', symbol: '¥', locale: 'zh-CN', decimals: 2 },
];

let activeCurrencyCode = 'IDR';

export function setActiveCurrencyCode(code?: string): void {
  if (!code) return;
  const exists = WORLD_CURRENCIES.some((c) => c.code === code);
  if (exists) activeCurrencyCode = code;
}

export function getActiveCurrency(): WorldCurrency {
  return WORLD_CURRENCIES.find((c) => c.code === activeCurrencyCode) || WORLD_CURRENCIES[0];
}

export function formatCurrency(
  amount: number,
  currencyOrCode?: WorldCurrency | string
): string {
  const cur =
    typeof currencyOrCode === 'string'
      ? WORLD_CURRENCIES.find((c) => c.code === currencyOrCode) || WORLD_CURRENCIES[0]
      : currencyOrCode || getActiveCurrency();

  const val = Number.isFinite(amount) ? amount : 0;
  const formatted = new Intl.NumberFormat(cur.locale, {
    minimumFractionDigits: cur.decimals,
    maximumFractionDigits: cur.decimals,
  }).format(Math.round(val * 10 ** cur.decimals) / 10 ** cur.decimals);

  if (cur.code === 'IDR') {
    return val < 0 ? `-Rp ${formatted.replace('-', '')}` : `Rp ${formatted}`;
  }
  return val < 0
    ? `-${cur.symbol} ${formatted.replace('-', '')}`
    : `${cur.symbol} ${formatted}`;
}

export function formatRupiah(amount: number): string {
  return formatCurrency(amount);
}

export function formatDateTime(iso?: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function formatDateShort(iso?: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function uid(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 7);
  const ts = Date.now().toString(36).slice(-5);
  return `${prefix}_${ts}${rand}`;
}

export function generateOrderNumber(): string {
  const d = new Date();
  const yy = String(d.getFullYear()).slice(-2);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const seq = Math.floor(1000 + Math.random() * 9000);
  return `EZ-${yy}${mm}${dd}-${seq}`;
}

export function formatCustomOrderNumber(
  prefixOrOpts?:
    | string
    | { prefix?: string; includeDate?: boolean; seqNumber?: number },
  includeDateArg = true,
  seqArg = 1
): string {
  const prefix =
    typeof prefixOrOpts === 'object' ? prefixOrOpts?.prefix ?? 'EZ' : prefixOrOpts ?? 'EZ';
  const includeDate =
    typeof prefixOrOpts === 'object'
      ? prefixOrOpts?.includeDate ?? true
      : includeDateArg;
  const seq =
    typeof prefixOrOpts === 'object' ? prefixOrOpts?.seqNumber ?? 1 : seqArg;

  const cleanPrefix = (prefix || 'EZ').trim().toUpperCase().replace(/\s+/g, '') || 'EZ';
  const seqStr = String(Math.max(1, Math.floor(seq))).padStart(4, '0');
  if (!includeDate) {
    return `${cleanPrefix}-${seqStr}`;
  }
  const d = new Date();
  const yy = String(d.getFullYear()).slice(-2);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${cleanPrefix}-${yy}${mm}${dd}-${seqStr}`;
}

export function calcCartLineDiscount(item: {
  unitPrice: number;
  qty: number;
  discountType?: DiscountType;
  discountValue?: number;
}): number {
  const gross = Math.max(0, item.unitPrice * item.qty);
  const rawVal = Math.max(0, Number(item.discountValue || 0));
  if (rawVal <= 0 || gross <= 0) return 0;

  if (item.discountType === 'percent') {
    return Math.min(gross, Math.round((gross * Math.min(100, rawVal)) / 100));
  }
  return Math.min(gross, Math.round(rawVal));
}

export function calcCartItemCommission(item: {
  unitPrice: number;
  qty: number;
  discountType?: DiscountType;
  discountValue?: number;
  commissionEmployeeId?: string;
  commissionType?: CommissionType;
  commissionValue?: number;
}): number {
  if (!item.commissionEmployeeId) return 0;
  const val = Math.max(0, Number(item.commissionValue || 0));
  if (val <= 0) return 0;
  if (item.commissionType === 'amount') {
    return Math.round(val * Math.max(0, item.qty));
  }
  const lineNet = Math.max(0, item.unitPrice * item.qty - calcCartLineDiscount(item));
  return Math.round((lineNet * Math.min(100, val)) / 100);
}

export function formatModifierLabel(mod: { name: string; qty?: number }): string {
  const q = mod.qty && mod.qty > 1 ? mod.qty : 1;
  return q > 1 ? `${mod.name} x${q}` : mod.name;
}

export function compressImageFile(
  file: File,
  maxDimension = 480,
  quality = 0.82,
  preserveTransparency = false
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format gambar tidak valid'));
      img.onload = () => {
        const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        const supportsAlpha =
          preserveTransparency &&
          (file.type === 'image/png' ||
            file.type === 'image/webp' ||
            file.type === 'image/svg+xml');
        if (supportsAlpha) {
          ctx.clearRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/png'));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export function getOrderStaffLabel(order: {
  cashierName?: string;
  items?: { addedByName?: string; addedByRole?: string }[];
}): string {
  const inputters = Array.from(
    new Set(
      (order.items || [])
        .map((it) => {
          const name = (it.addedByName || '').trim();
          if (!name) return '';
          const roleTag = it.addedByRole === 'owner' ? 'Owner' : it.addedByRole === 'kasir' ? 'Kasir/Staff' : '';
          return roleTag ? `${name}` : name;
        })
        .filter(Boolean)
    )
  );
  const cashier = (order.cashierName || '').trim();
  if (inputters.length === 0) {
    return cashier || 'Kasir';
  }
  if (inputters.length === 1 && inputters[0] === cashier) {
    return cashier;
  }
  if (!cashier) {
    return inputters.join(', ');
  }
  const extraInputters = inputters.filter((n) => n !== cashier);
  if (extraInputters.length === 0) return cashier;
  return `${cashier} (Input: ${inputters.join(', ')})`;
}

