import { BusinessType, OrderType, POSSettings } from '../types/pos';

export interface BusinessProfileMeta {
  id: BusinessType;
  title: string;
  subtitle: string;
  description: string;
  defaultOrderType: OrderType;
  highlights: string[];
}

export const BUSINESS_PROFILES: BusinessProfileMeta[] = [
  {
    id: 'fnb',
    title: 'F&B',
    subtitle: 'Restoran, Kafe, Warung, Bakery, Kedai',
    description:
      'Dirancang untuk usaha kuliner & minuman. Mendukung denah meja, Dine In / Take Away / GoFood, serta cetak otomatis ke Printer Area Dapur & Bar.',
    defaultOrderType: 'Dine In',
    highlights: [
      'Opsional pakai Meja atau tanpa Meja',
      'Dine In, Take Away & GoFood',
      'Printer Area / Tenant (Dapur & Bar)',
    ],
  },
  {
    id: 'retail',
    title: 'RETAIL',
    subtitle: 'Butik, Fashion, Parfum, Kosmetik, Elektronik',
    description:
      'Tampilan kasir cepat untuk penjualan produk ritel tanpa meja maupun printer dapur. Fokus pada varian ukuran/warna, barcode SKU, diskon, dan pelanggan.',
    defaultOrderType: 'Toko',
    highlights: [
      'Tanpa Meja, Dine In & Printer Area',
      'Layanan Beli di Toko, Ambil & Online',
      'Fokus Varian Produk, Promo & Stok SKU',
    ],
  },
  {
    id: 'toko_umum',
    title: 'Toko Umum',
    subtitle: 'Minimarket, Kelontong, Grosir, Perlengkapan',
    description:
      'Mode serbaguna untuk toko harian, minimarket, dan grosir. Transaksi cepat dengan kontrol stok, poin pelanggan, deposit, dan laporan laba rugi lengkap.',
    defaultOrderType: 'Toko',
    highlights: [
      'Tanpa Meja, Dine In & Printer Area',
      'Kasir Cepat (Toko / Ambil / Online)',
      'Mendukung Promo, Poin & Deposit Member',
    ],
  },
  {
    id: 'jasa',
    title: 'Jasa',
    subtitle: 'Doorsmeer, Pangkas Rambut, Laundry, Bengkel, Salon',
    description:
      'Khusus usaha layanan & jasa tanpa meja maupun printer dapur. Mendukung layanan Reguler, Express, Antar Jemput, serta pembagian komisi karyawan otomatis.',
    defaultOrderType: 'Reguler',
    highlights: [
      'Tanpa Meja, Dine In & Printer Area',
      'Layanan Reguler, Express & Antar Jemput',
      'Mendukung Komisi Karyawan (% atau Rp)',
    ],
  },
  {
    id: 'percetakan',
    title: 'Percetakan',
    subtitle: 'Digital Printing, Spanduk, Stiker, Brosur, Sablon',
    description:
      'Dirancang khusus untuk usaha percetakan & digital printing. Mendukung kalkulasi ukuran P × L (m² / cm²), variasi harga per bahan & bertingkat, stok bahan m², DP/Piutang, serta alur SPK produksi.',
    defaultOrderType: 'Cetak',
    highlights: [
      'Hitung Harga Luas P × L (M / CM) & Pilihan Bahan',
      'Harga Bertingkat (Qty), Stok Bahan m², serta DP & Piutang',
      'Alur SPK & Status Produksi (Antri / Cetak / Finishing / Siap)',
    ],
  },
];

export function normalizeBusinessType(raw?: string): BusinessType {
  if (raw === 'fnb') return 'fnb';
  if (raw === 'retail' || raw === 'butik' || raw === 'parfum') return 'retail';
  if (raw === 'toko_umum') return 'toko_umum';
  if (raw === 'jasa' || raw === 'laundry') return 'jasa';
  if (raw === 'percetakan' || raw === 'printing') return 'percetakan';
  return 'fnb';
}

export function getBusinessType(settings: POSSettings): BusinessType {
  return normalizeBusinessType(settings.businessType);
}

export function getBusinessFeatures(settings: POSSettings) {
  const businessType = getBusinessType(settings);
  const isFnb = businessType === 'fnb';
  const isPercetakan = businessType === 'percetakan';
  const tablesEnabled = isFnb && settings.enableTables !== false;
  const supportsPrinterAreas = isFnb;
  const supportsDineIn = isFnb;
  const supportsGuestCount = isFnb;
  const supportsPrintCalculator = isPercetakan;
  const supportsSpkAndDp = isPercetakan;
  const profile =
    BUSINESS_PROFILES.find((p) => p.id === businessType) || BUSINESS_PROFILES[0];

  return {
    businessType,
    profile,
    isFnb,
    isPercetakan,
    tablesEnabled,
    supportsPrinterAreas,
    supportsDineIn,
    supportsGuestCount,
    supportsPrintCalculator,
    supportsSpkAndDp,
  };
}

export function getDefaultOrderTypeForBusiness(businessType: BusinessType): OrderType {
  const normalized = normalizeBusinessType(businessType);
  const found = BUSINESS_PROFILES.find((p) => p.id === normalized);
  return found ? found.defaultOrderType : 'Toko';
}

export function getOrderTypeOptions(
  businessType: BusinessType,
  tablesEnabled: boolean
): Array<{ value: OrderType; label: string }> {
  const normalized = normalizeBusinessType(businessType);
  if (normalized === 'fnb') {
    return [
      { value: 'Dine In', label: 'Dine In' },
      { value: 'Take Away', label: 'Take Away' },
      { value: 'GoFood', label: 'GoFood' },
    ];
  }
  if (normalized === 'jasa') {
    return [
      { value: 'Reguler', label: 'Reguler' },
      { value: 'Express', label: 'Express / Kilat' },
      { value: 'Antar Jemput', label: 'Antar Jemput' },
    ];
  }
  if (normalized === 'percetakan') {
    return [
      { value: 'Cetak', label: 'Order Cetak' },
      { value: 'Urgent / Kilat', label: 'Express / Kilat' },
      { value: 'Ambil Sendiri', label: 'Ambil di Toko' },
      { value: 'Kirim', label: 'Kirim / Kurir' },
    ];
  }
  return [
    { value: 'Toko', label: 'Beli di Toko' },
    { value: 'Take Away', label: 'Ambil Sendiri' },
    { value: 'Online', label: 'Kirim / Online' },
  ];
}
