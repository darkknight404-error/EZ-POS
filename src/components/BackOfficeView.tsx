import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Armchair,
  ArrowLeft,
  Award,
  BadgePercent,
  BarChart2,
  Briefcase,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Clock,
  CreditCard,
  Download,
  Edit3,
  FileSpreadsheet,
  Globe,
  HeartHandshake,
  Landmark,
  Layers,
  Lock,
  LogIn,
  LogOut,
  Menu,
  Package,
  Plus,
  Printer,
  QrCode,
  Search,
  Shirt,
  ShoppingBasket,
  Star,
  Store,
  Tag,
  Trash2,
  Upload,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { usePOS } from '../context/POSContext';
import {
  Ingredient,
  PaymentMethod,
  Product,
  ProductType,
  ProductUnitOption,
  ProductVariant,
  ShiftSession,
  User,
  UserRole,
  WholesaleTier,
} from '../types/pos';
import {
  compressImageFile,
  formatDateShort,
  formatDateTime,
  formatRupiah,
  uid,
} from '../utils/format';
import {
  getBundleComponentStock,
  getProductType,
  getProductTypeLabel,
  isProductUsingBundle,
  isProductVisibleInPOS,
} from '../utils/stock';
import { BUSINESS_PROFILES, getBusinessFeatures } from '../utils/businessMode';
import { QRCodeSVG } from './QRCodeSVG';
import { BackOfficeReportsTab } from './BackOfficeReportsTab';
import { BackOfficeCustomersTab } from './BackOfficeCustomersTab';
import { BackOfficePromosTab } from './BackOfficePromosTab';
import { BackOfficeCommissionsTab } from './BackOfficeCommissionsTab';
import { BackOfficePriceCategoriesTab } from './BackOfficePriceCategoriesTab';
import { AttendanceCaptureModal } from './AttendanceCaptureModal';
import { PercetakanLogoMark } from './PercetakanLogoMark';
import { ProductEditorModal } from './ProductEditorModal';
import { BackOfficeOnlineOrderTab } from './BackOfficeOnlineOrderTab';
import { getEffectiveShiftSessions } from '../utils/attendance';

type BackOfficeTab =
  | 'charts'
  | 'reports'
  | 'business_mode'
  | 'products'
  | 'price_categories'
  | 'promos'
  | 'customers'
  | 'commissions'
  | 'online_order'
  | 'inventory'
  | 'coa'
  | 'users'
  | 'attendance'
  | 'payment_methods'
  | 'qris';

const DEFAULT_CATEGORIES_BY_BUSINESS: Record<string, string[]> = {
  fnb: ['Makanan', 'Minuman', 'Snack', 'Tambahan'],
  retail: ['Atasan', 'Bawahan', 'Parfum & Kosmetik', 'Aksesoris'],
  toko_umum: ['Umum', 'Makanan & Minuman', 'Kebutuhan Harian', 'Sembako'],
  jasa: ['Doorsmeer / Cuci', 'Pangkas Rambut', 'Laundry', 'Perawatan / Servis'],
  percetakan: ['Spanduk & Banner', 'Stiker & Label', 'Brosur & Kertas', 'Sablon & Merchandise'],
};

export interface BackOfficeViewProps {
  standaloneMode?: boolean;
  cloudEmail?: string;
  cloudSyncStatus?: 'disconnected' | 'connecting' | 'syncing' | 'synced' | 'error';
  cloudLastSyncedAt?: string | null;
  onForceSync?: () => void;
  onSignOutGoogle?: () => void;
}

export const BackOfficeView: React.FC<BackOfficeViewProps> = ({
  standaloneMode = false,
  cloudEmail,
  cloudSyncStatus = 'disconnected',
  cloudLastSyncedAt,
  onForceSync,
  onSignOutGoogle,
}) => {
  const {
    state,
    currentUser,
    setActiveNav,
    requestedBackOfficeTab,
    setRequestedBackOfficeTab,
    upsertProduct,
    deleteProduct,
    deleteProducts,
    setProductsAvailable,
    toggleProductFavorite,
    toggleProductAvailable,
    assignProductsToPrinterAreas,
    upsertIngredient,
    addStockPurchase,
    performStockOpname,
    adjustCOABalance,
    recordZakatPayment,
    upsertUser,
    deleteUser,
    updateSettings,
    getUserTodayAttendance,
    loadPercetakanSampleProducts,
    separateNonPercetakanProducts,
    notify,
  } = usePOS();

  const isOwner =
    Boolean(standaloneMode) ||
    currentUser?.role === 'owner' ||
    Boolean(currentUser?.permissions?.canAccessBackOffice);
  const canViewReports =
    Boolean(standaloneMode) || currentUser?.permissions?.canViewReports !== false;
  const businessFeatures = getBusinessFeatures(state.settings);
  const { supportsPrinterAreas, isPercetakan } = businessFeatures;
  const [tab, setTab] = useState<BackOfficeTab>(canViewReports ? 'charts' : 'products');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (requestedBackOfficeTab) {
      const req = requestedBackOfficeTab as BackOfficeTab;
      if (!canViewReports && (req === 'charts' || req === 'reports')) {
        setTab('products');
      } else {
        setTab(req);
      }
      setRequestedBackOfficeTab(null);
    }
  }, [requestedBackOfficeTab, setRequestedBackOfficeTab, canViewReports]);

  useEffect(() => {
    if (!canViewReports && (tab === 'charts' || tab === 'reports')) {
      setTab('products');
    }
  }, [canViewReports, tab]);

  const categoryFilterOptions = useMemo(
    () =>
      Array.from(
        new Set(state.products.map((p) => p.category.trim()).filter(Boolean))
      ),
    [state.products]
  );

  const categorySuggestions = useMemo(() => {
    const bizDefaults =
      DEFAULT_CATEGORIES_BY_BUSINESS[businessFeatures.businessType] ||
      DEFAULT_CATEGORIES_BY_BUSINESS.retail;
    return Array.from(new Set([...categoryFilterOptions, 'Promo', ...bizDefaults]));
  }, [categoryFilterOptions, businessFeatures.businessType]);

  // Product Manager State
  const [prodSearch, setProdSearch] = useState('');
  const [prodCatFilter, setProdCatFilter] = useState('Semua');
  const [prodTypeFilter, setProdTypeFilter] = useState<
    'all' | 'regular' | 'stocked' | 'bundle' | 'hidden_pos' | 'out_of_stock'
  >('all');
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [showProductModal, setShowProductModal] = useState(false);
  const [confirmDeleteProdId, setConfirmDeleteProdId] = useState<string | null>(null);
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [showBulkActionMenu, setShowBulkActionMenu] = useState(false);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [prodVisibleLimit, setProdVisibleLimit] = useState(50);
  const [attendanceVisibleLimit, setAttendanceVisibleLimit] = useState(25);
  const csvImportRef = useRef<HTMLInputElement | null>(null);

  // Attendance Filter State
  const todayKey = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
  }, []);
  const [attendanceDateFilter, setAttendanceDateFilter] = useState<string>(todayKey);
  const [attendanceUserFilter, setAttendanceUserFilter] = useState<string>('all');
  const [attendanceNote, setAttendanceNote] = useState('');
  const [attendanceCaptureTarget, setAttendanceCaptureTarget] = useState<{
    user: User;
    mode: 'clock_in' | 'clock_out';
  } | null>(null);
  const [attendancePhotoPreview, setAttendancePhotoPreview] = useState<{
    url: string;
    title: string;
  } | null>(null);
  const [showShiftSessionForm, setShowShiftSessionForm] = useState(false);
  const [shiftSessionForm, setShiftSessionForm] = useState<{
    id?: string;
    name: string;
    startTime: string;
    endTime: string;
    graceMinutes: string;
    active: boolean;
  }>({
    name: '',
    startTime: '08:00',
    endTime: '16:00',
    graceMinutes: '10',
    active: true,
  });

  // Inventory & Opname State
  const [showIngModal, setShowIngModal] = useState(false);
  const [editingIng, setEditingIng] = useState<Ingredient>({
    id: '',
    name: '',
    unit: 'gr',
    stock: 0,
    minStock: 100,
    costPerUnit: 0,
  });
  const [purchaseForm, setPurchaseForm] = useState({
    supplier: '',
    ingredientId: state.ingredients[0]?.id || '',
    qty: '1',
    totalCost: '',
    accountId: 'coa_kas_kecil',
  });
  const [opnameForm, setOpnameForm] = useState({
    targetType: 'ingredient' as 'product' | 'ingredient',
    targetId: state.ingredients[0]?.id || '',
    physicalStock: '0',
    note: '',
  });

  // COA & Zakat State
  const [coaMutation, setCoaMutation] = useState({
    accountId: 'coa_kas_laci',
    direction: 'in' as 'in' | 'out',
    amount: '',
    note: '',
  });
  const [zakatAccountId, setZakatAccountId] = useState('coa_bank_bca');
  const [zakatNote, setZakatNote] = useState('Zakat Perniagaan 2,5%');
  const [zakatBaseMode, setZakatBaseMode] = useState<'profit' | 'assets'>('profit');

  // Users RBAC State
  const [showUserModal, setShowUserModal] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);

  // QRIS & Google Review State
  const [qrisMerchantName, setQrisMerchantName] = useState(state.settings.qrisMerchantName);
  const [qrisImage, setQrisImage] = useState(state.settings.qrisImage);
  const [showQrisOnPayment, setShowQrisOnPayment] = useState(
    state.settings.showQrisOnPayment !== false
  );
  const [showQrisOnReceipt, setShowQrisOnReceipt] = useState(
    state.settings.showQrisOnReceipt !== false
  );
  const [googleReviewUrl, setGoogleReviewUrl] = useState(state.settings.googleReviewUrl);

  // Analytics Computations
  const analytics = useMemo(() => {
    const paidOrders = state.orders.filter((o) => o.status === 'paid');
    const totalRevenue = paidOrders.reduce((s, o) => s + o.total, 0);
    const totalHpp = paidOrders.reduce(
      (s, o) => s + o.items.reduce((is, it) => is + (it.cost || 0) * it.qty, 0),
      0
    );
    const totalExpenses = state.expenses.reduce((s, ex) => s + ex.amount, 0);
    const netProfit = totalRevenue - totalHpp - totalExpenses;

    // Last 7 days daily sales
    const days: { key: string; label: string; total: number; count: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 24 * 3600 * 1000);
      const pad = (n: number) => String(n).padStart(2, '0');
      const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      const label = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
      days.push({ key, label, total: 0, count: 0 });
    }
    const dayMap = new Map(days.map((d) => [d.key, d]));

    const categoryTotals: Record<string, number> = {};
    const productCatById = new Map(state.products.map((p) => [p.id, p.category]));

    for (const o of paidOrders) {
      const dt = new Date(o.paidAt || o.createdAt);
      const pad = (n: number) => String(n).padStart(2, '0');
      const key = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
      const dayEntry = dayMap.get(key);
      if (dayEntry) {
        dayEntry.total += o.total;
        dayEntry.count += 1;
      }

      for (const it of o.items) {
        const cat = productCatById.get(it.productId) || 'Lainnya';
        categoryTotals[cat] = (categoryTotals[cat] || 0) + it.unitPrice * it.qty;
      }
    }

    const maxDay = Math.max(1, ...days.map((d) => d.total));
    const categorySeries = Object.entries(categoryTotals)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);
    const maxCat = Math.max(1, ...categorySeries.map((c) => c.value));

    return {
      totalRevenue,
      totalHpp,
      totalExpenses,
      netProfit,
      orderCount: paidOrders.length,
      days,
      maxDay,
      categorySeries,
      maxCat,
    };
  }, [state.orders, state.expenses, state.products]);

  const filteredProducts = useMemo(() => {
    const q = prodSearch.trim().toLowerCase();
    return state.products.filter((p) => {
      if (prodCatFilter !== 'Semua' && p.category !== prodCatFilter) return false;
      if (prodTypeFilter === 'regular' && getProductType(p) !== 'regular') return false;
      if (prodTypeFilter === 'stocked' && getProductType(p) !== 'stocked') return false;
      if (prodTypeFilter === 'bundle' && getProductType(p) !== 'bundle') return false;
      if (prodTypeFilter === 'hidden_pos' && isProductVisibleInPOS(p)) return false;
      if (prodTypeFilter === 'out_of_stock' && p.available) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q);
    });
  }, [state.products, prodSearch, prodCatFilter, prodTypeFilter]);

  useEffect(() => {
    setProdVisibleLimit(50);
  }, [prodSearch, prodCatFilter, prodTypeFilter, tab]);

  useEffect(() => {
    setAttendanceVisibleLimit(25);
  }, [attendanceDateFilter, attendanceUserFilter, tab]);

  const visibleBackOfficeProducts = useMemo(
    () => filteredProducts.slice(0, prodVisibleLimit),
    [filteredProducts, prodVisibleLimit]
  );

  const existingProductIdSet = useMemo(
    () => new Set(state.products.map((p) => p.id)),
    [state.products]
  );
  const validSelectedProductIds = useMemo(
    () => selectedProductIds.filter((id) => existingProductIdSet.has(id)),
    [selectedProductIds, existingProductIdSet]
  );
  const selectedIdSet = useMemo(
    () => new Set(validSelectedProductIds),
    [validSelectedProductIds]
  );
  const filteredSelectedCount = useMemo(
    () => filteredProducts.filter((p) => selectedIdSet.has(p.id)).length,
    [filteredProducts, selectedIdSet]
  );
  const allFilteredSelected =
    filteredProducts.length > 0 && filteredSelectedCount === filteredProducts.length;

  const toggleSelectAllFilteredProducts = () => {
    setConfirmBulkDelete(false);
    if (allFilteredSelected) {
      const visibleIds = new Set(filteredProducts.map((p) => p.id));
      setSelectedProductIds((prev) => prev.filter((id) => !visibleIds.has(id)));
    } else {
      setSelectedProductIds((prev) =>
        Array.from(new Set([...prev.filter((id) => existingProductIdSet.has(id)), ...filteredProducts.map((p) => p.id)]))
      );
    }
  };

  const toggleSelectSingleProduct = (id: string) => {
    setConfirmBulkDelete(false);
    setSelectedProductIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const liquidCashBankTotal = useMemo(() => {
    return state.coa
      .filter((c) => c.type === 'Kas' || c.type === 'Bank')
      .reduce((s, c) => s + c.balance, 0);
  }, [state.coa]);

  const zakatBaseAmount =
    zakatBaseMode === 'profit'
      ? Math.max(0, analytics.netProfit)
      : Math.max(0, liquidCashBankTotal);
  const zakatCalculated = Math.round(zakatBaseAmount * 0.025);

  if (!isOwner) {
    return (
      <div className="flex-1 h-full flex items-center justify-center bg-[#e9f1fc] bg-[radial-gradient(ellipse_at_top_left,_rgba(29,91,214,0.16),_transparent_52%),radial-gradient(ellipse_at_bottom_right,_rgba(14,165,233,0.16),_transparent_52%),radial-gradient(ellipse_at_top_right,_rgba(99,102,241,0.11),_transparent_46%)] p-6">
        <div className="max-w-sm bg-white/75 backdrop-blur-xl rounded-2xl border border-white/85 ring-1 ring-blue-200/50 shadow-[0_12px_40px_rgba(29,91,214,0.08)] p-6 text-center space-y-3">
          <Lock className="w-10 h-10 text-red-500 mx-auto" />
          <h3 className="text-base font-bold text-slate-900">Akses Khusus Owner</h3>
          <p className="text-xs text-slate-500">
            Menu Back Office hanya dapat diakses oleh akun Owner atau user dengan izin khusus.
          </p>
          <button
            type="button"
            onClick={() => setActiveNav('pos')}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white py-2.5 px-4 text-xs font-bold min-h-[42px]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali ke Kasir (POS)</span>
          </button>
        </div>
      </div>
    );
  }

  // Open new/edit product modal
  const openProductEditor = (prod?: Product) => {
    setEditingProduct(prod || null);
    setShowProductModal(true);
  };

  const parseNumCell = (v: unknown): number => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
    const s = String(v ?? '').trim();
    if (!s) return 0;
    const cleaned = s.replace(/[^\d.,-]/g, '');
    if (!cleaned) return 0;
    if (/^-?\d{1,3}(\.\d{3})+$/.test(cleaned)) {
      return Number(cleaned.replace(/\./g, '')) || 0;
    }
    if (/^-?\d{1,3}(,\d{3})+$/.test(cleaned)) {
      return Number(cleaned.replace(/,/g, '')) || 0;
    }
    return Number(cleaned.replace(',', '.')) || 0;
  };

  const handleDownloadMenuCsvTemplate = async () => {
    const XLSX = await import('xlsx');
    const infoRow1 = ['/// Kolom dengan tanda "*" wajib diisi'];
    const infoRow2 = [
      '/// Attribut Varian diisi jika produk memiliki varian. Contoh isi: Ukuran, Warna, dll',
    ];
    const headers = [
      'No',
      'SKU',
      '*Nama Produk',
      'Tersedia di POS (Y/N)',
      'Bundle(Y/N)',
      '*Harga Jual',
      '*Harga Modal',
      '*Barang distok (Y/N)',
      'Stok',
      'Minimum stok',
      'Kategori',
      'Unit',
      'Attribut Varian',
      'Varian',
      'Link Foto',
      'Harga Nego (Y/N)',
      'Harga Min Nego',
      'Multi Satuan (Nama=Rasio:Harga)',
      'Harga Grosir (MinQty:Harga)',
    ];

    const serializeMultiUnits = (units?: ProductUnitOption[]) => {
      if (!units || units.length === 0) return '';
      return units
        .map((u) => {
          const ratioStr =
            u.ratioMode === 'sub' && u.displayRatio && u.displayRatio > 0
              ? `1/${u.displayRatio}`
              : String(u.displayRatio || u.baseUnitsPerUnit);
          return `${u.name}=${ratioStr}:${u.price}`;
        })
        .join(';');
    };

    const serializeWholesaleTiers = (tiers?: WholesaleTier[]) => {
      if (!tiers || tiers.length === 0) return '';
      return tiers.map((t) => `${t.minQty}:${t.unitPrice}`).join(';');
    };

    const defaultSamplesByBiz: Record<string, (string | number)[][]> = {
      fnb: [
        [1, 'PRD001', 'Jahe Madu', 'Y', 'N', 17000, 0, 'N', 0, 0, 'MINUMAN HERBAL', 'PCS', 'Varian', 'Hot', '', 'N', '', '', ''],
        [2, 'PRD001', 'Jahe Madu', 'Y', 'N', 20000, 0, 'N', 0, 0, 'MINUMAN HERBAL', 'PCS', 'Varian', 'Ice', '', 'N', '', '', ''],
        [3, 'PRD002', 'Nasi Goreng Spesial', 'Y', 'N', 28000, 12000, 'Y', 30, 5, 'MAKANAN', 'PORSI', '', '', '', 'N', '', '', ''],
      ],
      retail: [
        [1, 'RTL001', 'Kemeja Linen Polos', 'Y', 'N', 165000, 95000, 'Y', 25, 5, 'ATASAN', 'PCS', 'Ukuran', 'M', '', 'Y', 145000, '', '3:150000;10:135000'],
        [2, 'RTL001', 'Kemeja Linen Polos', 'Y', 'N', 175000, 95000, 'Y', 25, 5, 'ATASAN', 'PCS', 'Ukuran', 'L', '', 'Y', 155000, '', ''],
        [3, 'RTL002', 'Parfum Vanilla', 'Y', 'N', 85000, 35000, 'Y', 40, 5, 'PARFUM & KOSMETIK', 'BOTOL', 'Ukuran', '30ml', '', 'N', '', '', ''],
      ],
      toko_umum: [
        [1, 'TKU001', 'Air Mineral 600ml', 'Y', 'N', 4000, 2500, 'Y', 100, 12, 'MINUMAN', 'BOTOL', '', '', '', 'N', '', 'Dus=24:72000', '6:3500;12:3200'],
        [2, 'TKU002', 'Rokok Filter 15', 'Y', 'N', 27000, 23000, 'Y', 10, 2, 'ROKOK', 'BUNGKUS', '', '', '', 'N', '', 'Batang=1/15:2000;Slop=10:255000', '3:26000'],
        [3, 'TKU003', 'Tisu Wajah 250s', 'Y', 'N', 15000, 10500, 'Y', 40, 6, 'KEBUTUHAN HARIAN', 'PACK', '', '', '', 'Y', 12000, '', '5:13500'],
      ],
      jasa: [
        [1, 'JSA001', 'Cuci Mobil Hidrolik', 'Y', 'N', 55000, 10000, 'N', 0, 0, 'DOORSMEER / CUCI', 'UNIT', '', '', '', 'N', '', '', ''],
        [2, 'JSA002', 'Pangkas Rambut + Cuci', 'Y', 'N', 35000, 5000, 'N', 0, 0, 'PANGKAS RAMBUT', 'SESI', '', '', '', 'N', '', '', ''],
      ],
      percetakan: [
        [1, 'PRT001', 'Cetak Spanduk Outdoor', 'Y', 'N', 25000, 12000, 'Y', 120, 15, 'SPANDUK & BANNER', 'm²', 'Bahan', 'Flexi 280gr (Standar)', '', 'Y', 20000, '', ''],
        [2, 'PRT001', 'Cetak Spanduk Outdoor', 'Y', 'N', 35000, 16000, 'Y', 85, 10, 'SPANDUK & BANNER', 'm²', 'Bahan', 'Flexi 340gr (Tebal)', '', 'Y', 28000, '', ''],
        [3, 'PRT002', 'Cetak Stiker Vinyl', 'Y', 'N', 65000, 28000, 'Y', 50, 8, 'STIKER & LABEL', 'm²', 'Bahan', 'Vinyl Glossy', '', 'N', '', '', ''],
      ],
    };

    const existingRows: (string | number)[][] = [];
    if (state.products.length > 0) {
      let rowNum = 1;
      for (const p of state.products.slice(0, 25)) {
        const negoFlag = p.allowNego ? 'Y' : 'N';
        const minNegoVal = p.minNegoPrice && p.minNegoPrice > 0 ? p.minNegoPrice : '';
        const multiStr = serializeMultiUnits(p.multiUnits);
        const wholesaleStr = serializeWholesaleTiers(p.wholesaleTiers);
        if (p.variants && p.variants.length > 0) {
          p.variants.forEach((v, vIdx) => {
            existingRows.push([
              rowNum++,
              p.sku,
              p.name,
              p.showInPOS === false ? 'N' : 'Y',
              p.isBundle || p.productType === 'bundle' ? 'Y' : 'N',
              Math.max(0, p.price + v.priceDelta),
              p.cost,
              p.trackStock === false ? 'N' : 'Y',
              p.stock,
              p.minStock || 0,
              p.category,
              p.unit,
              p.variantAttributeName || 'Varian',
              v.name,
              vIdx === 0 && p.image && !p.image.startsWith('data:') ? p.image : '',
              vIdx === 0 ? negoFlag : '',
              vIdx === 0 ? minNegoVal : '',
              vIdx === 0 ? multiStr : '',
              vIdx === 0 ? wholesaleStr : '',
            ]);
          });
        } else {
          existingRows.push([
            rowNum++,
            p.sku,
            p.name,
            p.showInPOS === false ? 'N' : 'Y',
            p.isBundle || p.productType === 'bundle' ? 'Y' : 'N',
            p.price,
            p.cost,
            p.trackStock === false ? 'N' : 'Y',
            p.stock,
            p.minStock || 0,
            p.category,
            p.unit,
            p.variantAttributeName || '',
            '',
            p.image && !p.image.startsWith('data:') ? p.image : '',
            negoFlag,
            minNegoVal,
            multiStr,
            wholesaleStr,
          ]);
        }
      }
    }

    const rows: (string | number)[][] =
      existingRows.length > 0
        ? existingRows
        : defaultSamplesByBiz[businessFeatures.businessType] || defaultSamplesByBiz.retail;

    const wb = XLSX.utils.book_new();
    const wsTemplate = XLSX.utils.aoa_to_sheet([infoRow1, infoRow2, headers, ...rows]);
    wsTemplate['!cols'] = [
      { wch: 6 },  // No
      { wch: 14 }, // SKU
      { wch: 28 }, // *Nama Produk
      { wch: 20 }, // Tersedia di POS (Y/N)
      { wch: 12 }, // Bundle(Y/N)
      { wch: 14 }, // *Harga Jual
      { wch: 14 }, // *Harga Modal
      { wch: 20 }, // *Barang distok (Y/N)
      { wch: 10 }, // Stok
      { wch: 14 }, // Minimum stok
      { wch: 20 }, // Kategori
      { wch: 10 }, // Unit
      { wch: 16 }, // Attribut Varian
      { wch: 18 }, // Varian
      { wch: 32 }, // Link Foto
      { wch: 16 }, // Harga Nego (Y/N)
      { wch: 16 }, // Harga Min Nego
      { wch: 34 }, // Multi Satuan
      { wch: 28 }, // Harga Grosir
    ];
    XLSX.utils.book_append_sheet(wb, wsTemplate, 'Template Produk');

    const guideRows: string[][] = [
      ['Nama Kolom', 'Status', 'Keterangan & Aturan Pengisian', 'Contoh Isi'],
      ['No', 'OPSIONAL', 'Nomor urut baris data.', '1'],
      ['SKU', 'OPSIONAL', 'Kode unik produk. Jika kosong, sistem membuat SKU otomatis.', 'PRD001'],
      ['*Nama Produk', 'WAJIB', 'Nama produk. Untuk produk bervarian, tulis Nama Produk yang sama pada tiap baris varian.', 'Jahe Madu'],
      ['Tersedia di POS (Y/N)', 'OPSIONAL', 'Isi Y agar tampil di katalog kasir POS, atau N untuk disembunyikan. Default: Y.', 'Y'],
      ['Bundle(Y/N)', 'OPSIONAL', 'Isi Y jika produk berupa paket bundle, atau N jika produk satuan. Default: N.', 'N'],
      ['*Harga Jual', 'WAJIB', 'Angka harga jual ke pelanggan (tanpa Rp/titik). Untuk varian, isi harga jual final varian tsb.', '17000'],
      ['*Harga Modal', 'WAJIB', 'Angka HPP / harga modal produk (isi 0 jika belum ada).', '9000'],
      ['*Barang distok (Y/N)', 'WAJIB', 'Isi Y jika stok barang dihitung & dipotong otomatis, atau N untuk non-stok.', 'Y'],
      ['Stok', 'OPSIONAL', 'Jumlah stok awal (berlaku jika Barang distok = Y).', '50'],
      ['Minimum stok', 'OPSIONAL', 'Batas minimum stok untuk peringatan stok menipis.', '5'],
      ['Kategori', 'OPSIONAL', 'Nama kategori produk di POS. Default: Umum.', 'MINUMAN HERBAL'],
      ['Unit', 'OPSIONAL', 'Satuan utama stok produk (PCS, BUNGKUS, BOTOL, PORSI, KG). Default: PCS.', 'BUNGKUS'],
      ['Attribut Varian', 'OPSIONAL', 'Label kelompok varian jika produk memiliki varian (misal: Varian, Ukuran, Warna).', 'Varian'],
      ['Varian', 'OPSIONAL', 'Nama pilihan varian untuk baris ini (misal: Hot, Ice, S, M, L).', 'Hot'],
      ['Link Foto', 'OPSIONAL', 'URL link gambar produk (https://...). Untuk produk bervarian, cukup isi Link Foto di salah satu baris varian saja.', 'https://.../foto.jpg'],
      ['Harga Nego (Y/N)', 'OPSIONAL', 'Isi Y agar kasir bisa menegosiasikan harga produk ini di keranjang POS.', 'Y'],
      ['Harga Min Nego', 'OPSIONAL', 'Batas harga terendah yang diizinkan saat nego (angka tanpa Rp/titik).', '14000'],
      ['Multi Satuan (Nama=Rasio:Harga)', 'OPSIONAL', 'Pisahkan dengan titik koma (;). Gunakan 1/X untuk pecahan satuan lebih kecil (misal 1 bungkus = 15 batang), atau angka bulat untuk satuan lebih besar (misal 1 slop = 10 bungkus).', 'Batang=1/15:2000;Slop=10:255000'],
      ['Harga Grosir (MinQty:Harga)', 'OPSIONAL', 'Daftar harga grosir bertingkat dipisahkan titik koma (;). Format: MinimalQty:HargaPerSatuan.', '3:26000;10:24000'],
    ];
    const wsGuide = XLSX.utils.aoa_to_sheet(guideRows);
    wsGuide['!cols'] = [{ wch: 30 }, { wch: 14 }, { wch: 76 }, { wch: 34 }];
    XLSX.utils.book_append_sheet(wb, wsGuide, 'Panduan Pengisian');

    XLSX.writeFile(wb, 'Template-Produk-EZPOS.xlsx');
    notify(
      'Template Excel (.xlsx) 19 kolom berhasil diunduh (termasuk Nego, Multi Satuan & Grosir).',
      'success'
    );
  };

  const handleImportMenuXlsx = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      let rows: string[][] = [];
      const lowerName = file.name.toLowerCase();

      if (!lowerName.endsWith('.xlsx') && !lowerName.endsWith('.xls')) {
        notify(
          'Format file harus Excel (.xlsx). Gunakan tombol Template Excel (.xlsx) untuk contoh format.',
          'error'
        );
        e.target.value = '';
        return;
      }

      const XLSX = await import('xlsx');
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array' });
      const targetSheetName = wb.SheetNames.includes('Template Produk')
        ? 'Template Produk'
        : wb.SheetNames[0];
      const sheet = wb.Sheets[targetSheetName];
      if (sheet) {
        const rawAoA = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
        rows = rawAoA.map((r) => r.map((cell) => String(cell ?? '').trim()));
      }

      if (rows.length < 2) {
        notify('File kosong atau tidak memiliki baris data produk.', 'error');
        e.target.value = '';
        return;
      }

      const normHeader = (h: string) =>
        h
          .toLowerCase()
          .replace(/\*|wajib|opsional|\(|\)|\/|:/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();

      // Skip leading /// instruction rows & locate header row containing Nama Produk
      let headerIdx = rows.findIndex((r) => {
        const joined = r.map(normHeader).join(' ');
        return (
          !String(r[0] || '').trim().startsWith('///') &&
          (joined.includes('nama produk') || joined.includes('harga jual'))
        );
      });
      if (headerIdx < 0) headerIdx = 0;

      const headerRow = rows[headerIdx].map(normHeader);
      const findCol = (keywords: string[], fallbackIdx: number, excludeWords: string[] = []) => {
        // Prioritize exact header match first so "Varian" never collides with "Attribut Varian"
        // and "Stok" never collides with "Barang distok (Y/N)"
        const exactIdx = headerRow.findIndex((h) => keywords.some((k) => h === k));
        if (exactIdx >= 0) return exactIdx;
        const partialIdx = headerRow.findIndex(
          (h) =>
            !excludeWords.some((ex) => h.includes(ex)) &&
            keywords.some((k) => h.includes(k))
        );
        return partialIdx >= 0 ? partialIdx : fallbackIdx;
      };

      const colSku = findCol(['sku', 'kode'], 1);
      const colName = findCol(['nama produk', 'nama menu', 'produk'], 2);
      const colPosVisible = findCol(['tersedia di pos y n', 'tersedia di pos', 'pos'], 3);
      const colBundle = findCol(['bundle y n', 'bundle'], 4);
      const colPrice = findCol(['harga jual', 'harga', 'price'], 5, ['modal']);
      const colCost = findCol(['harga modal', 'hpp', 'modal', 'cost'], 6);
      const colTrackStock = findCol(['barang distok y n', 'barang distok', 'distok', 'tipe stok'], 7);
      const colStock = findCol(['stok', 'stock'], 8, ['distok', 'minimum', 'min']);
      const colMinStock = findCol(['minimum stok', 'min stok', 'minimum'], 9);
      const colCat = findCol(['kategori', 'category'], 10);
      const colUnit = findCol(['unit', 'satuan'], 11);
      const colVarAttr = findCol(['attribut varian', 'atribut varian', 'attribut', 'atribut'], 12);
      const colVariant = findCol(['varian', 'nama varian', 'variant'], 13, ['attribut', 'atribut']);
      const colPhoto = findCol(['link foto', 'url foto', 'foto', 'image', 'gambar'], 14);
      const colAllowNego = findCol(['harga nego y n', 'harga nego', 'nego'], -1, ['min']);
      const colMinNego = findCol(['harga min nego', 'min nego'], -1);
      const colMultiUnits = findCol(['multi satuan', 'satuan tambahan'], -1);
      const colWholesale = findCol(['harga grosir', 'grosir'], -1);

      const parseMultiUnitsCell = (raw: string): ProductUnitOption[] | undefined => {
        if (!raw.trim()) return undefined;
        const parsed: ProductUnitOption[] = [];
        for (const chunk of raw.split(';')) {
          const part = chunk.trim();
          if (!part) continue;
          const eqIdx = part.indexOf('=');
          const colonIdx = part.indexOf(':', eqIdx >= 0 ? eqIdx + 1 : 0);
          if (eqIdx <= 0 || colonIdx <= eqIdx + 1) continue;
          const name = part.slice(0, eqIdx).trim();
          const ratioToken = part.slice(eqIdx + 1, colonIdx).trim();
          const priceVal = Math.max(0, Math.round(parseNumCell(part.slice(colonIdx + 1))));
          if (!name || priceVal <= 0) continue;
          let ratioMode: 'sub' | 'super' = 'super';
          let displayRatio = 1;
          let baseUnitsPerUnit = 1;
          if (ratioToken.includes('/')) {
            const [numS, denS] = ratioToken.split('/');
            const num = parseNumCell(numS) || 1;
            const den = parseNumCell(denS);
            if (den > 0) {
              ratioMode = num < den ? 'sub' : 'super';
              displayRatio = num < den ? den / num : num / den;
              baseUnitsPerUnit = Number((num / den).toFixed(6));
            }
          } else {
            const factor = parseNumCell(ratioToken);
            if (factor > 0) {
              if (factor < 1) {
                ratioMode = 'sub';
                displayRatio = Math.round((1 / factor) * 1000) / 1000;
                baseUnitsPerUnit = factor;
              } else {
                ratioMode = 'super';
                displayRatio = factor;
                baseUnitsPerUnit = factor;
              }
            }
          }
          if (baseUnitsPerUnit > 0) {
            parsed.push({
              id: uid('unit'),
              name,
              ratioMode,
              displayRatio,
              baseUnitsPerUnit,
              price: priceVal,
            });
          }
        }
        return parsed.length > 0 ? parsed : undefined;
      };

      const parseWholesaleCell = (raw: string): WholesaleTier[] | undefined => {
        if (!raw.trim()) return undefined;
        const parsed: WholesaleTier[] = [];
        for (const chunk of raw.split(';')) {
          const part = chunk.trim();
          if (!part) continue;
          const [qtyS, priceS] = part.split(':');
          const minQty = Math.max(2, Math.round(parseNumCell(qtyS)));
          const unitPrice = Math.max(0, Math.round(parseNumCell(priceS)));
          if (minQty >= 2 && unitPrice > 0) {
            parsed.push({ id: uid('ws'), minQty, unitPrice });
          }
        }
        return parsed.length > 0 ? parsed.sort((a, b) => a.minQty - b.minQty) : undefined;
      };

      const parseYN = (val: unknown, defaultVal: boolean): boolean => {
        const s = String(val ?? '').trim().toUpperCase();
        if (!s) return defaultVal;
        if (s === 'N' || s === 'NO' || s === 'TIDAK' || s === '0' || s.includes('NON')) {
          return false;
        }
        if (s === 'Y' || s === 'YES' || s === 'YA' || s === '1') {
          return true;
        }
        return defaultVal;
      };

      interface ParsedImportRow {
        sku: string;
        name: string;
        showInPOS: boolean;
        isBundle: boolean;
        price: number;
        cost: number;
        trackStock: boolean;
        stock: number;
        minStock: number;
        rawCategory: string;
        rawUnit: string;
        variantAttr: string;
        variantName: string;
        photoUrl: string;
        rawAllowNego?: string;
        minNegoPrice?: number;
        multiUnitsRaw?: string;
        wholesaleRaw?: string;
      }

      const grouped = new Map<string, ParsedImportRow[]>();
      const keyBySku = new Map<string, string>();
      const lastKeyByName = new Map<string, string>();
      let skipped = 0;

      for (let i = headerIdx + 1; i < rows.length; i++) {
        const cols = rows[i];
        if (!cols || cols.every((c) => !String(c || '').trim())) continue;
        if (String(cols[0] ?? '').trim().startsWith('///')) continue;

        const name = String(cols[colName] ?? '').trim();
        if (!name) {
          skipped++;
          continue;
        }

        const rawSku = String(cols[colSku] ?? '').trim();
        const variantName = colVariant >= 0 ? String(cols[colVariant] ?? '').trim() : '';
        const variantAttr = colVarAttr >= 0 ? String(cols[colVarAttr] ?? '').trim() : '';
        const showInPOS = parseYN(cols[colPosVisible], true);
        const isBundle = parseYN(cols[colBundle], false);
        const price = Math.max(0, Math.round(parseNumCell(cols[colPrice])));
        const cost = Math.max(0, Math.round(parseNumCell(cols[colCost])));
        const trackStock = isBundle ? false : parseYN(cols[colTrackStock], false);
        const stock = trackStock ? Math.max(0, Math.round(parseNumCell(cols[colStock]))) : 0;
        const minStock =
          colMinStock >= 0 ? Math.max(0, Math.round(parseNumCell(cols[colMinStock]))) : 0;
        const rawCategory = String(cols[colCat] ?? '').trim();
        const rawUnit = String(cols[colUnit] ?? '').trim();
        const photoUrl = colPhoto >= 0 ? String(cols[colPhoto] ?? '').trim() : '';
        const rawAllowNego = colAllowNego >= 0 ? String(cols[colAllowNego] ?? '').trim() : '';
        const minNegoPrice =
          colMinNego >= 0 && String(cols[colMinNego] ?? '').trim()
            ? Math.max(0, Math.round(parseNumCell(cols[colMinNego])))
            : undefined;
        const multiUnitsRaw = colMultiUnits >= 0 ? String(cols[colMultiUnits] ?? '').trim() : '';
        const wholesaleRaw = colWholesale >= 0 ? String(cols[colWholesale] ?? '').trim() : '';

        const nameLower = name.toLowerCase();
        let groupKey: string;
        if (rawSku) {
          const skuLower = rawSku.toLowerCase();
          groupKey = keyBySku.get(skuLower) || `sku:${skuLower}`;
          keyBySku.set(skuLower, groupKey);
          lastKeyByName.set(nameLower, groupKey);
        } else {
          groupKey = lastKeyByName.get(nameLower) || `name:${nameLower}`;
          lastKeyByName.set(nameLower, groupKey);
        }

        const list = grouped.get(groupKey) || [];
        list.push({
          sku: rawSku,
          name,
          showInPOS,
          isBundle,
          price,
          cost,
          trackStock,
          stock,
          minStock,
          rawCategory,
          rawUnit,
          variantAttr,
          variantName,
          photoUrl,
          rawAllowNego,
          minNegoPrice,
          multiUnitsRaw,
          wholesaleRaw,
        });
        grouped.set(groupKey, list);
      }

      const usedSkus = new Set(state.products.map((p) => p.sku.toLowerCase()));
      let autoSeq = state.products.length + 1;
      let count = 0;

      for (const rowsForProduct of grouped.values()) {
        const first = rowsForProduct[0];
        const skuCandidate = rowsForProduct.find((r) => Boolean(r.sku))?.sku || '';
        const existing = state.products.find(
          (p) =>
            (skuCandidate && p.sku.toLowerCase() === skuCandidate.toLowerCase()) ||
            p.name.toLowerCase() === first.name.toLowerCase()
        );

        let sku = skuCandidate || existing?.sku || '';
        if (!sku) {
          do {
            sku = `PRD${String(autoSeq).padStart(3, '0')}`;
            autoSeq++;
          } while (usedSkus.has(sku.toLowerCase()));
        }
        usedSkus.add(sku.toLowerCase());

        const variantRows = rowsForProduct.filter((r) => Boolean(r.variantName));
        const basePrice =
          variantRows.length > 0 ? Math.min(...variantRows.map((r) => r.price)) : first.price;
        const variants: ProductVariant[] | undefined =
          variantRows.length > 0
            ? variantRows.map((vr, idx) => ({
                id: existing?.variants?.[idx]?.id || uid('var'),
                name: vr.variantName,
                priceDelta: vr.price - basePrice,
              }))
            : existing?.variants;

        const resolvedType: ProductType = first.isBundle
          ? 'bundle'
          : rowsForProduct.some((r) => r.trackStock)
          ? 'stocked'
          : 'regular';

        const photoCandidate = rowsForProduct.find((r) => Boolean(r.photoUrl))?.photoUrl;
        const attrCandidate = rowsForProduct.find((r) => Boolean(r.variantAttr))?.variantAttr;
        const categoryCandidate =
          rowsForProduct.find((r) => Boolean(r.rawCategory))?.rawCategory ||
          categorySuggestions[0] ||
          'Umum';
        const unitCandidate = rowsForProduct.find((r) => Boolean(r.rawUnit))?.rawUnit || 'pcs';
        const costCandidate = rowsForProduct.find((r) => r.cost > 0)?.cost ?? first.cost;
        const stockCandidate = rowsForProduct.find((r) => r.stock > 0)?.stock ?? first.stock;
        const minStockCandidate =
          rowsForProduct.find((r) => r.minStock > 0)?.minStock ?? first.minStock;
        const allowNegoRow = rowsForProduct.find((r) => Boolean(r.rawAllowNego));
        const allowNegoVal =
          colAllowNego >= 0 && allowNegoRow
            ? parseYN(allowNegoRow.rawAllowNego, existing?.allowNego || false)
            : existing?.allowNego;
        const minNegoVal =
          rowsForProduct.find((r) => r.minNegoPrice && r.minNegoPrice > 0)?.minNegoPrice ??
          existing?.minNegoPrice;
        const multiUnitsRow = rowsForProduct.find((r) => Boolean(r.multiUnitsRaw))?.multiUnitsRaw;
        const parsedMultiUnits = multiUnitsRow
          ? parseMultiUnitsCell(multiUnitsRow)
          : existing?.multiUnits;
        const wholesaleRow = rowsForProduct.find((r) => Boolean(r.wholesaleRaw))?.wholesaleRaw;
        const parsedWholesale = wholesaleRow
          ? parseWholesaleCell(wholesaleRow)
          : existing?.wholesaleTiers;

        upsertProduct({
          id: existing?.id || `prd_${sku}`,
          sku,
          name: first.name,
          category: categoryCandidate,
          price: basePrice,
          cost: costCandidate,
          stock: stockCandidate,
          minStock: minStockCandidate,
          unit: unitCandidate,
          favorite: existing?.favorite || false,
          available: existing?.available !== false,
          showInPOS: first.showInPOS,
          trackStock: resolvedType === 'stocked',
          productType: resolvedType,
          color: existing?.color || '#1d5bd6',
          variantAttributeName: attrCandidate || existing?.variantAttributeName,
          variants,
          modifiers: existing?.modifiers,
          modifierRequired: existing?.modifierRequired,
          modifierMax: existing?.modifierMax,
          recipe: existing?.recipe,
          isBundle: resolvedType === 'bundle',
          bundleItems: existing?.bundleItems,
          image: photoCandidate || existing?.image,
          printerAreaId: existing?.printerAreaId,
          printerAreaIds: existing?.printerAreaIds,
          commissionEnabled: existing?.commissionEnabled,
          commissionType: existing?.commissionType,
          commissionValue: existing?.commissionValue,
          allowNego: allowNegoVal,
          minNegoPrice: allowNegoVal ? minNegoVal : existing?.minNegoPrice,
          multiUnits: parsedMultiUnits,
          wholesaleTiers: parsedWholesale,
          businessType: businessFeatures.businessType,
          ...(isPercetakan
            ? {
                printPricingMode:
                  existing?.printPricingMode ||
                  (unitCandidate.toLowerCase() === 'm²' || unitCandidate.toLowerCase() === 'm2'
                    ? 'area'
                    : 'fixed'),
              }
            : {}),
        });
        count++;
      }

      if (count === 0) {
        notify(
          'Tidak ada produk yang berhasil diimpor. Pastikan kolom *Nama Produk terisi.',
          'error'
        );
      } else {
        notify(
          skipped > 0
            ? `${count} produk berhasil diimpor (${skipped} baris dilewati karena Nama Produk kosong).`
            : `${count} produk berhasil diimpor!`,
          'success'
        );
      }
    } catch {
      notify(
        'Gagal membaca file Excel. Pastikan menggunakan file .xlsx sesuai template.',
        'error'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleRecordPurchase = (e: React.FormEvent) => {
    e.preventDefault();
    const ing = state.ingredients.find((i) => i.id === purchaseForm.ingredientId);
    const qty = Number(purchaseForm.qty) || 0;
    const totalCost = Number(purchaseForm.totalCost) || 0;
    if (!ing || qty <= 0 || totalCost <= 0) {
      notify('Pilih bahan baku, jumlah, dan total biaya yang valid.', 'error');
      return;
    }
    addStockPurchase({
      supplier: purchaseForm.supplier.trim() || 'Supplier Umum',
      ingredientId: ing.id,
      ingredientName: ing.name,
      qty,
      unit: ing.unit,
      totalCost,
      accountId: purchaseForm.accountId,
    });
    setPurchaseForm((f) => ({ ...f, supplier: '', totalCost: '' }));
  };

  const handlePerformOpname = (e: React.FormEvent) => {
    e.preventDefault();
    const physicalStock = Math.max(0, Number(opnameForm.physicalStock) || 0);
    if (opnameForm.targetType === 'ingredient') {
      const ing = state.ingredients.find((i) => i.id === opnameForm.targetId);
      if (!ing) return;
      performStockOpname({
        targetType: 'ingredient',
        targetId: ing.id,
        targetName: ing.name,
        systemStock: ing.stock,
        physicalStock,
        note: opnameForm.note.trim() || 'Opname berkala',
      });
    } else {
      const prd = state.products.find((p) => p.id === opnameForm.targetId);
      if (!prd) return;
      performStockOpname({
        targetType: 'product',
        targetId: prd.id,
        targetName: prd.name,
        systemStock: prd.stock,
        physicalStock,
        note: opnameForm.note.trim() || 'Opname produk',
      });
    }
    setOpnameForm((f) => ({ ...f, note: '' }));
  };

  const handleCoaMutate = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(coaMutation.amount) || 0;
    if (amt <= 0) {
      notify('Masukkan nominal mutasi > 0.', 'error');
      return;
    }
    const signed = coaMutation.direction === 'in' ? amt : -amt;
    adjustCOABalance(
      coaMutation.accountId,
      signed,
      coaMutation.note.trim() || (coaMutation.direction === 'in' ? 'Setoran Kas/Bank' : 'Penarikan Kas/Bank')
    );
    setCoaMutation((m) => ({ ...m, amount: '', note: '' }));
  };

  const openUserEditor = (u?: User) => {
    if (u) {
      setEditingUser({
        ...u,
        permissions: {
          ...u.permissions,
          canGiveDiscount: u.permissions?.canGiveDiscount ?? true,
          hideOrderTotal: u.permissions?.hideOrderTotal ?? false,
          canViewBackOfficeLink: u.permissions?.canViewBackOfficeLink ?? u.role === 'owner',
          attendanceOnly: u.permissions?.attendanceOnly ?? u.role === 'absensi',
          canViewStockIn: u.permissions?.canViewStockIn ?? true,
          canViewStockOut: u.permissions?.canViewStockOut ?? true,
        },
      });
    } else {
      setEditingUser({
        id: uid('usr'),
        username: '',
        password: '123',
        name: '',
        role: 'kasir',
        pin: '1234',
        active: true,
        photoUrl: undefined,
        permissions: {
          canAccessBackOffice: false,
          canVoidWithoutOtp: false,
          canEditSavedOrderWithoutOtp: false,
          canManageProducts: false,
          canViewReports: true,
          canManageExpenses: true,
          canGiveDiscount: true,
          hideOrderTotal: false,
          canViewBackOfficeLink: false,
          attendanceOnly: false,
          canViewStockIn: true,
          canViewStockOut: true,
        },
      });
    }
    setShowUserModal(true);
  };

  const handleSaveUser = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    if (!editingUser.name.trim()) {
      notify('Nama lengkap wajib diisi.', 'error');
      return;
    }

    const isAttendanceOnly =
      editingUser.role === 'absensi' || Boolean(editingUser.permissions.attendanceOnly);
    let finalUsername = editingUser.username.trim();
    let finalPassword = editingUser.password;
    let finalPin = editingUser.pin;

    if (isAttendanceOnly) {
      if (!finalUsername) {
        const slug = editingUser.name
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '')
          .slice(0, 10);
        finalUsername = `${slug || 'staff'}_${Math.random().toString(36).slice(2, 6)}`;
      }
      if (!finalPassword) {
        finalPassword = Math.random().toString(36).slice(2, 10);
      }
      if (!/^\d{4}$/.test(finalPin)) {
        finalPin = '0000';
      }
    } else {
      if (!finalUsername) {
        notify('Username wajib diisi untuk user POS.', 'error');
        return;
      }
      if (!/^\d{4}$/.test(finalPin)) {
        notify('PIN harus tepat 4 digit angka.', 'error');
        return;
      }
    }

    upsertUser({
      ...editingUser,
      role: isAttendanceOnly ? 'absensi' : editingUser.role,
      username: finalUsername,
      password: finalPassword,
      pin: finalPin,
      name: editingUser.name.trim(),
      photoUrl: editingUser.photoUrl || undefined,
      permissions: {
        ...editingUser.permissions,
        attendanceOnly: isAttendanceOnly,
      },
    });
    setShowUserModal(false);
  };

  const menuGroups: Array<{
    groupLabel: string;
    items: Array<{
      id: BackOfficeTab;
      label: string;
      desc: string;
      icon: React.ComponentType<{ className?: string }>;
    }>;
  }> = [
    ...(canViewReports
      ? [
          {
            groupLabel: 'Analitik & Laporan',
            items: [
              {
                id: 'charts' as const,
                label: 'Grafik Penjualan',
                desc: 'Ringkasan omzet, HPP, biaya, dan grafik harian 7 hari terakhir.',
                icon: BarChart2,
              },
              {
                id: 'reports' as const,
                label: 'Laporan & Tutup Buku',
                desc: 'Laporan penjualan lengkap, rekap kas, serta arsip tutup buku.',
                icon: FileSpreadsheet,
              },
            ],
          },
        ]
      : []),
    {
      groupLabel: 'Katalog & Penjualan',
      items: [
        {
          id: 'products',
          label: 'Produk, Foto & Resep',
          desc: 'Kelola menu, harga, stok, varian, bundle, dan resep BOM.',
          icon: Package,
        },
        {
          id: 'price_categories',
          label: 'Kategori Harga',
          desc: 'Bedakan harga otomatis berdasarkan tipe penjualan (GoFood, GrabFood, dll).',
          icon: Layers,
        },
        {
          id: 'promos',
          label: 'Promo Diskon',
          desc: 'Atur promo otomatis, diskon nominal/persen, dan paket bonus.',
          icon: Tag,
        },
        {
          id: 'customers',
          label: 'Pelanggan, Poin & Deposit',
          desc: 'Database member, poin loyalitas, dan saldo deposit pelanggan.',
          icon: Award,
        },
        {
          id: 'commissions',
          label: 'Komisi Karyawan',
          desc: 'Kelola daftar petugas pelaksana & rekap komisi layanan/produk.',
          icon: BadgePercent,
        },
        {
          id: 'online_order',
          label: 'Order Online & QR Meja',
          desc: 'Link katalog publik /order-online/nama-toko serta cetak barcode QR order meja.',
          icon: Globe,
        },
      ],
    },
    {
      groupLabel: 'Stok & Keuangan',
      items: [
        {
          id: 'inventory',
          label: 'Stok, Belanja & Opname',
          desc: 'Bahan baku, catatan belanja stok masuk, dan stock opname.',
          icon: ShoppingBasket,
        },
        {
          id: 'coa',
          label: 'COA & Zakat 2,5%',
          desc: 'Akun kas/bank, mutasi saldo, pengeluaran, serta perhitungan zakat.',
          icon: Landmark,
        },
        {
          id: 'payment_methods',
          label: 'Metode Pembayaran',
          desc: 'Aktifkan atau sembunyikan metode pembayaran dan alat checkout.',
          icon: CreditCard,
        },
        {
          id: 'qris',
          label: 'QRIS & Google Review',
          desc: 'Unggah QRIS merchant dan tautan ulasan Google Maps.',
          icon: QrCode,
        },
      ],
    },
    {
      groupLabel: 'Karyawan & Sistem',
      items: [
        {
          id: 'users',
          label: 'Hak Akses User',
          desc: 'Atur akun kasir, PIN, izin edit/batal, serta visibilitas total & laporan.',
          icon: Users,
        },
        {
          id: 'attendance',
          label: 'Absensi Kasir',
          desc: 'Pantau jam masuk/pulang dan riwayat kehadiran karyawan.',
          icon: ClipboardCheck,
        },
        {
          id: 'business_mode',
          label: 'Penggunaan POS',
          desc: 'Pilih mode usaha (F&B, Retail, Toko Umum, atau Jasa).',
          icon: Store,
        },
      ],
    },
  ];

  const flatMenuItems = menuGroups.flatMap((g) => g.items);
  const currentMenuMeta =
    flatMenuItems.find((m) => m.id === tab) || flatMenuItems[0];

  return (
    <div className="relative flex-1 h-full flex flex-col md:flex-row bg-[#e9f1fc] overflow-hidden">
      <div
        aria-hidden="true"
        className="fixed inset-0 -z-10 pointer-events-none bg-[#e9f1fc] bg-[radial-gradient(ellipse_at_top_left,_rgba(29,91,214,0.16),_transparent_52%),radial-gradient(ellipse_at_bottom_right,_rgba(14,165,233,0.16),_transparent_52%),radial-gradient(ellipse_at_top_right,_rgba(99,102,241,0.11),_transparent_46%)]"
      />
      {/* Desktop Left Vertical Back Office Sidebar (Fullscreen, No Horizontal Scrolling) */}
      <aside className="hidden md:flex w-64 lg:w-72 bg-white/92 border-r border-blue-200/60 shadow-sm flex-col shrink-0">
        <div className="p-4 border-b border-blue-200/50 space-y-3">
          {standaloneMode ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-base font-extrabold tracking-tight text-slate-900">
                    Back Office
                  </h2>
                  <p className="text-[11px] text-slate-500 truncate">
                    {state.settings.outletName}
                  </p>
                </div>
                {onForceSync && (
                  <button
                    type="button"
                    onClick={onForceSync}
                    title="Sinkronkan sekarang"
                    className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-blue-200/80 bg-blue-50 hover:bg-blue-100 text-[#1d5bd6] shrink-0"
                  >
                    <Download className="w-3.5 h-3.5 rotate-180" />
                  </button>
                )}
              </div>
              <div className="rounded-xl bg-slate-50 border border-blue-200/60 px-2.5 py-2 text-[11px] space-y-1">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1.5 font-bold text-slate-700">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        cloudSyncStatus === 'synced'
                          ? 'bg-emerald-500'
                          : cloudSyncStatus === 'error'
                          ? 'bg-red-500'
                          : 'bg-amber-500 animate-pulse'
                      }`}
                    />
                    {cloudSyncStatus === 'synced'
                      ? 'Cloud Tersinkron'
                      : cloudSyncStatus === 'syncing'
                      ? 'Menyinkronkan...'
                      : cloudSyncStatus === 'connecting'
                      ? 'Menghubungkan...'
                      : cloudSyncStatus === 'error'
                      ? 'Sync Bermasalah'
                      : 'Lokal'}
                  </span>
                  {cloudLastSyncedAt && (
                    <span className="font-mono-num text-[10px] text-slate-400">
                      {new Date(cloudLastSyncedAt).toLocaleTimeString('id-ID', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  )}
                </div>
                {cloudEmail && (
                  <p className="text-[10px] text-slate-500 truncate">{cloudEmail}</p>
                )}
              </div>
              {onSignOutGoogle && (
                <button
                  type="button"
                  onClick={onSignOutGoogle}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50/80 hover:bg-red-100 text-red-700 px-3 py-2 text-xs font-bold transition min-h-[38px]"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Keluar Akun Google</span>
                </button>
              )}
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setActiveNav('pos')}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-3.5 py-2.5 text-xs font-bold shadow-xs transition min-h-[42px]"
              >
                <ArrowLeft className="w-4 h-4 shrink-0" />
                <span>Kembali ke Kasir (POS)</span>
              </button>

              <div className="px-1">
                <h2 className="text-base font-extrabold tracking-tight text-slate-900">
                  Back Office
                </h2>
                <p className="text-[11px] text-slate-500 truncate">
                  {state.settings.outletName} · {currentUser?.name || 'Owner'}
                </p>
              </div>
            </>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto pos-scroll p-3 space-y-4">
          {menuGroups.map((group) => (
            <div key={group.groupLabel} className="space-y-1">
              <p className="px-2.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                {group.groupLabel}
              </p>
              <div className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTab(item.id)}
                      className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold text-left transition min-h-[40px] ${
                        active
                          ? 'bg-blue-500/12 text-[#1d5bd6] border border-blue-300/70 font-bold shadow-2xs'
                          : 'text-slate-700 hover:bg-white/65 hover:text-slate-900 border border-transparent'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-[#1d5bd6]' : 'text-slate-500'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </aside>

      {/* Mobile Top Bar & Vertical Menu Drawer (< md) */}
      <div className="md:hidden bg-white/95 border-b border-blue-200/60 shrink-0">
        <div className="px-3 py-2.5 flex items-center justify-between gap-2">
          {standaloneMode && onSignOutGoogle ? (
            <button
              type="button"
              onClick={onSignOutGoogle}
              title="Keluar Akun Google"
              className="inline-flex items-center gap-1.5 rounded-xl bg-red-50 border border-red-200 text-red-700 px-3 py-2 text-xs font-bold shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Keluar</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setActiveNav('pos')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1d5bd6] text-white px-3 py-2 text-xs font-bold shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>POS</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="flex-1 min-w-0 inline-flex items-center justify-between gap-2 rounded-xl border border-white/85 ring-1 ring-blue-200/45 bg-white/90 px-3 py-2 text-xs font-bold text-slate-900"
          >
            <span className="inline-flex items-center gap-2 truncate">
              <Menu className="w-4 h-4 text-[#1d5bd6] shrink-0" />
              <span className="truncate">{currentMenuMeta?.label || 'Menu Back Office'}</span>
            </span>
            <ChevronDown
              className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${
                mobileMenuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>
        </div>

        {mobileMenuOpen && (
          <div className="border-t border-blue-200/50 bg-white/95 p-3 max-h-[60vh] overflow-y-auto pos-scroll space-y-3">
            {menuGroups.map((group) => (
              <div key={group.groupLabel} className="space-y-1">
                <p className="px-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                  {group.groupLabel}
                </p>
                <div className="grid grid-cols-1 gap-1">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = tab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setTab(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold text-left border ${
                          active
                            ? 'bg-[#1d5bd6] text-white border-[#1d5bd6] font-bold'
                            : 'bg-white/70 text-slate-700 border-blue-200/65'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Right Workspace Column */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
        {/* Desktop Active Section Header */}
        <div className="hidden md:flex items-center justify-between gap-4 bg-white/95 border-b border-blue-200/60 px-6 py-4 shrink-0">
          <div className="min-w-0">
            <h2 className="text-lg font-extrabold text-slate-900 truncate">
              {currentMenuMeta?.label || 'Back Office'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 truncate">
              {currentMenuMeta?.desc || 'Kelola seluruh operasional dan pengaturan outlet.'}
            </p>
          </div>
          <span className="inline-flex items-center gap-2 rounded-full bg-white/90 border border-white/85 ring-1 ring-blue-200/40 px-3 py-1.5 text-xs font-bold text-slate-700 shrink-0">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            <span>{currentUser?.name || 'Owner'}</span>
          </span>
        </div>

        {/* Scrollable Section Body */}
        <div className="flex-1 overflow-y-auto pos-scroll p-4 sm:p-6 space-y-5">

      {/* TAB 1: GRAFIK PENJUALAN */}
      {tab === 'charts' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4">
              <p className="text-xs font-semibold text-slate-500">Total Omzet Lunas</p>
              <p className="text-xl font-extrabold font-mono-num text-[#1d5bd6] mt-1">
                {formatRupiah(analytics.totalRevenue)}
              </p>
              <p className="text-[11px] text-slate-500 mt-1 font-mono-num">
                {analytics.orderCount} transaksi
              </p>
            </div>
            <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4">
              <p className="text-xs font-semibold text-slate-500">Estimasi HPP</p>
              <p className="text-xl font-extrabold font-mono-num text-slate-900 mt-1">
                {formatRupiah(analytics.totalHpp)}
              </p>
              <p className="text-[11px] text-slate-500 mt-1 font-mono-num">Harga pokok menu</p>
            </div>
            <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4">
              <p className="text-xs font-semibold text-slate-500">Pengeluaran Operasional</p>
              <p className="text-xl font-extrabold font-mono-num text-red-600 mt-1">
                {formatRupiah(analytics.totalExpenses)}
              </p>
              <p className="text-[11px] text-slate-500 mt-1 font-mono-num">
                {state.expenses.length} entri biaya
              </p>
            </div>
            <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4">
              <p className="text-xs font-semibold text-slate-500">Laba Bersih</p>
              <p
                className={`text-xl font-extrabold font-mono-num mt-1 ${
                  analytics.netProfit >= 0 ? 'text-emerald-700' : 'text-red-600'
                }`}
              >
                {formatRupiah(analytics.netProfit)}
              </p>
              <p className="text-[11px] text-slate-500 mt-1 font-mono-num">
                Dasar Zakat 2,5%
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* 7-Day Vertical Bar Chart */}
            <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Omzet Harian (7 Hari Terakhir)</h3>
                  <p className="text-[11px] text-slate-500">Grafik pendapatan harian transaksi lunas</p>
                </div>
              </div>
              <div className="h-56 flex items-end justify-between gap-2 pt-4 border-b border-blue-200/50 pb-2">
                {analytics.days.map((d) => {
                  const pct = Math.max(4, Math.round((d.total / analytics.maxDay) * 100));
                  return (
                    <div key={d.key} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                      <span className="text-[10px] font-mono-num font-bold text-slate-600 truncate max-w-full">
                        {d.total > 0 ? `${Math.round(d.total / 1000)}rb` : '0'}
                      </span>
                      <div className="w-full max-w-[40px] flex-1 flex items-end">
                        <div
                          className={`w-full rounded-t-lg transition-all ${
                            d.total > 0 ? 'bg-[#1d5bd6]' : 'bg-slate-200'
                          }`}
                          style={{ height: `${d.total > 0 ? pct : 6}%` }}
                          title={`${d.label}: ${formatRupiah(d.total)} (${d.count} order)`}
                        />
                      </div>
                      <span className="text-[11px] font-mono-num text-slate-500">{d.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Category Revenue Bar Chart */}
            <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Penjualan per Kategori</h3>
                <p className="text-[11px] text-slate-500">Kontribusi omzet berdasarkan kategori menu</p>
              </div>
              {analytics.categorySeries.length === 0 ? (
                <p className="text-xs text-slate-500 py-10 text-center">Belum ada data penjualan.</p>
              ) : (
                <div className="space-y-3">
                  {analytics.categorySeries.map((c) => {
                    const pct = Math.round((c.value / analytics.maxCat) * 100);
                    return (
                      <div key={c.name} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-800">{c.name}</span>
                          <span className="font-mono-num font-bold text-slate-900">
                            {formatRupiah(c.value)}
                          </span>
                        </div>
                        <div className="h-2.5 rounded-full bg-blue-100/70 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-emerald-600"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 1B: LAPORAN OWNER DETAIL */}
      {tab === 'reports' && <BackOfficeReportsTab />}

      {/* TAB: PROMO DISKON */}
      {tab === 'promos' && <BackOfficePromosTab />}

      {/* TAB: PELANGGAN, POIN & DEPOSIT */}
      {tab === 'customers' && <BackOfficeCustomersTab />}

      {/* TAB: KOMISI KARYAWAN */}
      {tab === 'commissions' && <BackOfficeCommissionsTab />}

      {/* TAB: ORDER ONLINE & QR MEJA */}
      {tab === 'online_order' && <BackOfficeOnlineOrderTab />}

      {/* TAB 2: PRODUK, FOTO & RESEP */}
      {tab === 'products' && (
        <div className="space-y-4">
          <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex flex-col sm:flex-row gap-2.5 flex-1">
              <div className="relative flex-1 max-w-xs">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={prodSearch}
                  onChange={(e) => setProdSearch(e.target.value)}
                  placeholder="Cari nama / SKU..."
                  className="w-full rounded-xl border border-blue-200/75 bg-white/80 focus:bg-white pl-9 pr-3 py-2 text-sm focus:border-[#1d5bd6] focus:outline-none min-h-[42px]"
                />
              </div>
              <select
                value={prodCatFilter}
                onChange={(e) => setProdCatFilter(e.target.value)}
                className="rounded-xl border border-blue-200/75 bg-white/80 focus:bg-white px-3 py-2 text-sm font-medium focus:border-[#1d5bd6] focus:outline-none min-h-[42px]"
              >
                <option value="Semua">Semua Kategori ({state.products.length})</option>
                {categoryFilterOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                value={prodTypeFilter}
                onChange={(e) =>
                  setProdTypeFilter(
                    e.target.value as
                      | 'all'
                      | 'regular'
                      | 'stocked'
                      | 'bundle'
                      | 'hidden_pos'
                      | 'out_of_stock'
                  )
                }
                className="rounded-xl border border-blue-200/75 bg-white/80 focus:bg-white px-3 py-2 text-sm font-medium focus:border-[#1d5bd6] focus:outline-none min-h-[42px]"
              >
                <option value="all">Semua Jenis &amp; POS</option>
                <option value="stocked">Produk Stok</option>
                <option value="regular">Produk Biasa (Non-Stok)</option>
                <option value="bundle">Produk Bundle</option>
                <option value="out_of_stock">Produk Habis</option>
                <option value="hidden_pos">Tidak Tampil di POS</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={toggleSelectAllFilteredProducts}
                disabled={filteredProducts.length === 0}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold min-h-[42px] transition-colors disabled:opacity-50 ${
                  allFilteredSelected
                    ? 'border-[#1d5bd6] bg-blue-50 text-[#1d5bd6]'
                    : 'border-white/85 ring-1 ring-blue-200/40 bg-white/75 hover:border-[#1d5bd6] text-slate-700'
                }`}
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {allFilteredSelected
                    ? `Batal Semua (${filteredProducts.length})`
                    : `Pilih Semua (${filteredProducts.length})`}
                </span>
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowBulkActionMenu((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold min-h-[42px] transition-colors ${
                    validSelectedProductIds.length > 0
                      ? 'border-[#1d5bd6] bg-blue-50/90 text-[#1d5bd6]'
                      : 'border-white/85 ring-1 ring-blue-200/40 bg-white/75 hover:border-[#1d5bd6] text-slate-700'
                  }`}
                >
                  <span>
                    Tindakan
                    {validSelectedProductIds.length > 0
                      ? ` (${validSelectedProductIds.length})`
                      : ''}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>

                {showBulkActionMenu && (
                  <>
                    <div
                      className="fixed inset-0 z-20"
                      onClick={() => setShowBulkActionMenu(false)}
                      aria-hidden="true"
                    />
                    <div className="absolute right-0 mt-1.5 w-60 rounded-xl bg-white/95 border border-blue-200/80 shadow-xl z-30 py-1.5 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        toggleSelectAllFilteredProducts();
                        setShowBulkActionMenu(false);
                      }}
                      disabled={filteredProducts.length === 0}
                      className="w-full px-3.5 py-2 text-left font-semibold text-slate-700 hover:bg-blue-50 disabled:opacity-45"
                    >
                      {allFilteredSelected
                        ? `Batal Pilih Semua (${filteredProducts.length})`
                        : `Pilih Semua Produk Tampil (${filteredProducts.length})`}
                    </button>

                    {validSelectedProductIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedProductIds([]);
                          setConfirmBulkDelete(false);
                          setShowBulkActionMenu(false);
                        }}
                        className="w-full px-3.5 py-2 text-left font-medium text-slate-500 hover:bg-slate-50"
                      >
                        Kosongkan Pilihan ({validSelectedProductIds.length})
                      </button>
                    )}

                    <div className="my-1 border-t border-blue-100" />

                    <button
                      type="button"
                      disabled={validSelectedProductIds.length === 0}
                      onClick={() => {
                        setProductsAvailable(validSelectedProductIds, true);
                        setShowBulkActionMenu(false);
                      }}
                      className="w-full px-3.5 py-2 text-left font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-40"
                    >
                      Tandai Tersedia ({validSelectedProductIds.length})
                    </button>

                    <button
                      type="button"
                      disabled={validSelectedProductIds.length === 0}
                      onClick={() => {
                        setProductsAvailable(validSelectedProductIds, false);
                        setShowBulkActionMenu(false);
                      }}
                      className="w-full px-3.5 py-2 text-left font-semibold text-amber-700 hover:bg-amber-50 disabled:opacity-40"
                    >
                      Tandai Produk Habis ({validSelectedProductIds.length})
                    </button>

                    <div className="my-1 border-t border-blue-100" />

                    <button
                      type="button"
                      disabled={validSelectedProductIds.length === 0}
                      onClick={() => {
                        setConfirmBulkDelete(true);
                        setShowBulkActionMenu(false);
                      }}
                      className="w-full px-3.5 py-2 text-left font-bold text-red-600 hover:bg-red-50 disabled:opacity-40 flex items-center gap-2"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus Produk Terpilih ({validSelectedProductIds.length})</span>
                    </button>
                    </div>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={handleDownloadMenuCsvTemplate}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/75 hover:border-[#1d5bd6] px-3 py-2 text-xs font-semibold text-slate-700 min-h-[42px]"
              >
                <Download className="w-4 h-4" />
                <span>Template Excel (.xlsx)</span>
              </button>
              <input
                ref={csvImportRef}
                type="file"
                accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                onChange={handleImportMenuXlsx}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => csvImportRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/75 hover:border-[#1d5bd6] px-3 py-2 text-xs font-semibold text-slate-700 min-h-[42px]"
              >
                <Upload className="w-4 h-4" />
                <span>Import Excel (.xlsx)</span>
              </button>
              <button
                type="button"
                onClick={() => openProductEditor()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-4 py-2 text-xs font-bold text-white min-h-[42px]"
              >
                <Plus className="w-4 h-4" />
                <span>{isPercetakan ? 'Tambah Produk Cetak' : 'Tambah Produk'}</span>
              </button>
              {isPercetakan && (
                <button
                  type="button"
                  onClick={loadPercetakanSampleProducts}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 px-3.5 py-2 text-xs font-bold text-[#1d5bd6] min-h-[42px]"
                >
                  <Plus className="w-4 h-4" />
                  <span>Isi Contoh Cetak</span>
                </button>
              )}
            </div>
          </div>

          {isPercetakan && (() => {
            const nonPrintCount = state.products.filter((p) => {
              const looksLikePrint =
                p.businessType === 'percetakan' ||
                Boolean(p.printPricingMode) ||
                p.unit === 'm²' ||
                p.variants?.some((v) => typeof v.stock === 'number');
              return !looksLikePrint;
            }).length;
            if (nonPrintCount === 0) return null;
            return (
              <div className="rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-3 flex flex-wrap items-center justify-between gap-2.5 text-xs">
                <p className="font-semibold text-amber-900">
                  Terdeteksi {nonPrintCount} menu dari mode usaha lain (non-percetakan) masih tersimpan di katalog ini.
                </p>
                <button
                  type="button"
                  onClick={separateNonPercetakanProducts}
                  className="rounded-xl bg-amber-600 hover:bg-amber-700 text-white px-3.5 py-2 font-bold shrink-0"
                >
                  Pisahkan Menu Non-Percetakan
                </button>
              </div>
            );
          })()}

          {validSelectedProductIds.length > 0 && (
            <div className="bg-white/95 rounded-2xl border border-blue-200/80 shadow-sm px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center rounded-lg bg-[#1d5bd6] text-white px-2.5 py-1 font-bold font-mono-num">
                  {validSelectedProductIds.length} produk dipilih
                </span>
                <button
                  type="button"
                  onClick={toggleSelectAllFilteredProducts}
                  className="font-semibold text-[#1d5bd6] hover:underline px-1.5 py-1"
                >
                  {allFilteredSelected
                    ? 'Batal pilih yang tampil'
                    : `Pilih semua (${filteredProducts.length})`}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedProductIds([]);
                    setConfirmBulkDelete(false);
                  }}
                  className="font-medium text-slate-500 hover:text-slate-800 underline px-1.5 py-1"
                >
                  Reset Pilihan
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setProductsAvailable(validSelectedProductIds, true)}
                  className="rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-700 min-h-[36px]"
                >
                  Tandai Tersedia
                </button>
                <button
                  type="button"
                  onClick={() => setProductsAvailable(validSelectedProductIds, false)}
                  className="rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 px-3 py-1.5 text-xs font-bold text-amber-800 min-h-[36px]"
                >
                  Tandai Produk Habis
                </button>
                {confirmBulkDelete ? (
                  <div className="inline-flex items-center gap-1.5 rounded-xl border border-red-300 bg-red-50 px-2.5 py-1">
                    <span className="text-xs font-bold text-red-700">
                      Hapus {validSelectedProductIds.length} produk?
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        deleteProducts(validSelectedProductIds);
                        setSelectedProductIds([]);
                        setConfirmBulkDelete(false);
                      }}
                      className="rounded-lg bg-red-600 hover:bg-red-700 text-white px-2.5 py-1 text-xs font-bold"
                    >
                      Ya, Hapus
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmBulkDelete(false)}
                      className="rounded-lg bg-white border border-slate-200 text-slate-700 px-2 py-1 text-xs font-semibold"
                    >
                      Batal
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmBulkDelete(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white px-3.5 py-1.5 text-xs font-bold min-h-[36px]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Hapus Terpilih ({validSelectedProductIds.length})</span>
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-blue-200/60 bg-white/55 text-xs font-semibold text-slate-500">
                    <th className="py-3 pl-4 pr-2 w-10 text-center">
                      <input
                        type="checkbox"
                        checked={allFilteredSelected}
                        ref={(el) => {
                          if (el) {
                            el.indeterminate =
                              filteredSelectedCount > 0 && !allFilteredSelected;
                          }
                        }}
                        onChange={toggleSelectAllFilteredProducts}
                        aria-label="Pilih semua produk tampil"
                        className="w-4 h-4 accent-[#1d5bd6] cursor-pointer"
                      />
                    </th>
                    <th className="py-3 px-4">Produk</th>
                    <th className="py-3 px-4">Kategori</th>
                    {supportsPrinterAreas && <th className="py-3 px-4">Printer Area (Centang)</th>}
                    <th className="py-3 px-4 text-right">Harga</th>
                    <th className="py-3 px-4 text-right">HPP</th>
                    <th className="py-3 px-4 text-right">Stok</th>
                    <th className="py-3 px-4">Varian / Modifier / Resep</th>
                    <th className="py-3 px-4 text-right sticky right-0 bg-blue-50 z-10 shadow-[-6px_0_10px_-6px_rgba(15,23,42,0.12)]">
                      Aksi
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-100/70 text-xs">
                  {filteredProducts.length === 0 ? (
                    <tr>
                      <td
                        colSpan={supportsPrinterAreas ? 9 : 8}
                        className="py-10 px-4 text-center space-y-2"
                      >
                        <p className="text-sm font-bold text-slate-700">
                          {state.products.length === 0
                            ? 'Belum Ada Produk / Menu'
                            : 'Produk tidak ditemukan'}
                        </p>
                        <p className="text-xs text-slate-500">
                          {state.products.length === 0
                            ? 'Tambahkan produk pertama Anda secara manual atau import melalui Template Excel (.xlsx).'
                            : 'Ubah kata kunci pencarian atau filter kategori.'}
                        </p>
                        {state.products.length === 0 && (
                          <div className="pt-1">
                            <button
                              type="button"
                              onClick={() => openProductEditor()}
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
                  {visibleBackOfficeProducts.map((p) => {
                    const isProdSelected = selectedIdSet.has(p.id);
                    const isNone = p.printerAreaId === 'none';
                    const explicitIds =
                      p.printerAreaIds && p.printerAreaIds.length > 0
                        ? p.printerAreaIds
                        : p.printerAreaId && p.printerAreaId !== 'none'
                        ? [p.printerAreaId]
                        : [];
                    const autoIds = state.printerAreas
                      .filter(
                        (pa) =>
                          pa.active &&
                          pa.defaultCategories.some(
                            (c) => c.toLowerCase() === p.category.toLowerCase()
                          )
                      )
                      .map((pa) => pa.id);
                    const effectiveIds = isNone
                      ? []
                      : explicitIds.length > 0
                      ? explicitIds
                      : autoIds;

                    return (
                    <tr
                      key={p.id}
                      className={`hover:bg-blue-50/45 ${
                        isProdSelected ? 'bg-blue-50/55' : ''
                      }`}
                    >
                      <td className="py-2.5 pl-4 pr-2 text-center">
                        <input
                          type="checkbox"
                          checked={isProdSelected}
                          onChange={() => toggleSelectSingleProduct(p.id)}
                          aria-label={`Pilih ${p.name}`}
                          className="w-4 h-4 accent-[#1d5bd6] cursor-pointer"
                        />
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-2.5">
                          {p.image ? (
                            <img
                              src={p.image}
                              alt={p.name}
                              loading="lazy"
                              decoding="async"
                              className={`w-9 h-9 rounded-lg object-cover border border-white/85 ring-1 ring-blue-200/40 bg-white/75 shrink-0 ${
                                !p.available ? 'opacity-60 grayscale-[40%]' : ''
                              }`}
                            />
                          ) : (
                            <div
                              className={`w-9 h-9 rounded-lg text-white font-bold flex items-center justify-center text-[11px] shrink-0 ${
                                !p.available ? 'opacity-60' : ''
                              }`}
                              style={{ backgroundColor: p.color || '#1d5bd6' }}
                            >
                              {p.name.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <p className="font-bold text-slate-900 truncate max-w-[200px]">{p.name}</p>
                              {!p.available && (
                                <span className="inline-flex items-center rounded-md bg-red-50 border border-red-200 px-1.5 py-0.5 text-[10px] font-extrabold text-red-600 shrink-0">
                                  Produk Habis
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 font-mono-num">
                              SKU {p.sku} ·{' '}
                              <span
                                className={`font-sans font-semibold ${
                                  getProductType(p) === 'bundle'
                                    ? 'text-indigo-600'
                                    : getProductType(p) === 'regular'
                                    ? 'text-slate-600'
                                    : 'text-[#1d5bd6]'
                                }`}
                              >
                                {getProductTypeLabel(p)}
                              </span>
                              {!isProductVisibleInPOS(p) && (
                                <span className="font-sans font-semibold text-amber-700">
                                  {' '}
                                  · Non-POS
                                </span>
                              )}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">{p.category}</td>
                      {supportsPrinterAreas && (
                        <td className="py-2.5 px-4">
                          <div className="flex flex-wrap items-center gap-1 max-w-[260px]">
                            {state.printerAreas.map((pa) => {
                              const checked = effectiveIds.includes(pa.id);
                              return (
                                <label
                                  key={pa.id}
                                  className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold cursor-pointer select-none ${
                                    checked
                                      ? 'border-[#1d5bd6] bg-blue-50 text-[#1d5bd6]'
                                      : 'border-white/85 ring-1 ring-blue-200/40 bg-white/75 text-slate-600 hover:bg-white'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => {
                                      const nextIds = checked
                                        ? effectiveIds.filter((id) => id !== pa.id)
                                        : [...effectiveIds, pa.id];
                                      if (nextIds.length === 0) {
                                        assignProductsToPrinterAreas([p.id], [], 'none');
                                      } else {
                                        assignProductsToPrinterAreas([p.id], nextIds, 'custom');
                                      }
                                    }}
                                    className="w-3 h-3 accent-[#1d5bd6]"
                                  />
                                  <span>{pa.tenantName}</span>
                                </label>
                              );
                            })}
                            <label
                              className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold cursor-pointer select-none ${
                                isNone
                                  ? 'border-red-300 bg-red-50 text-red-600'
                                  : 'border-white/85 ring-1 ring-blue-200/40 bg-white/75 text-slate-500'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={isNone}
                                onChange={() => {
                                  assignProductsToPrinterAreas(
                                    [p.id],
                                    [],
                                    isNone ? 'auto' : 'none'
                                  );
                                }}
                                className="w-3 h-3 accent-red-600"
                              />
                              <span>Off</span>
                            </label>
                          </div>
                        </td>
                      )}
                      <td className="py-2.5 px-4 text-right font-mono-num font-bold text-slate-900">
                        {p.variants && p.variants.length > 0
                          ? formatRupiah(Math.max(0, p.price + (p.variants[0].priceDelta || 0)))
                          : formatRupiah(p.price)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-num text-slate-500">
                        {formatRupiah(p.cost)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-num font-semibold">
                        <div>
                          {getProductType(p) === 'regular' ? (
                            <>
                              <span className="text-slate-600">Non-Stok</span>
                              <div className="text-[10px] font-sans font-medium text-slate-500 mt-0.5">
                                Produk Biasa
                              </div>
                            </>
                          ) : isProductUsingBundle(p) ? (
                            <>
                              <span className="text-indigo-700">
                                {(() => {
                                  const bMax = getBundleComponentStock(p, state.products);
                                  return `${bMax} pkt`;
                                })()}
                              </span>
                              <div className="text-[10px] font-sans font-semibold text-indigo-600 mt-0.5">
                                Bundle · Tanpa stok POS
                              </div>
                            </>
                          ) : (
                            <>
                              <span>
                                {p.stock} {p.unit}
                              </span>
                              <div className="text-[10px] font-sans font-medium text-emerald-700 mt-0.5">
                                Produk Stok
                              </div>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-slate-500">
                        <div>
                          {p.variants?.length ? `${p.variants.length} varian` : 'Reguler'} ·{' '}
                          {p.modifiers?.length ? `${p.modifiers.length} modifier` : 'Tanpa modifier'} ·{' '}
                          {p.bundleItems?.length
                            ? `Bundle ${p.bundleItems.length} menu`
                            : p.isBundle
                            ? 'Bundle'
                            : p.recipe?.length
                            ? `${p.recipe.length} bahan`
                            : 'Tanpa resep'}
                        </div>
                        {p.commissionEnabled && (
                          <div className="text-[11px] font-bold text-emerald-700 mt-0.5 font-mono-num">
                            Komisi:{' '}
                            {p.commissionType === 'amount'
                              ? `${formatRupiah(p.commissionValue || 0)}/qty`
                              : `${p.commissionValue || 0}%`}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right sticky right-0 bg-white/95 z-10 shadow-[-6px_0_10px_-6px_rgba(15,23,42,0.12)]">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => toggleProductAvailable(p.id)}
                            title={p.available ? 'Klik untuk tandai Produk Habis' : 'Klik untuk tandai Tersedia'}
                            className={`px-2 py-1.5 rounded-lg border font-bold text-[11px] transition-colors ${
                              p.available
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                : 'border-red-200 bg-red-50 text-red-600 hover:bg-red-100'
                            }`}
                          >
                            {p.available ? 'Tersedia' : 'Habis'}
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleProductFavorite(p.id)}
                            title="Favorit"
                            className={`p-2 rounded-lg border ${
                              p.favorite
                                ? 'border-amber-300 bg-amber-50 text-amber-600'
                                : 'border-blue-200/65 text-slate-400'
                            }`}
                          >
                            <Star className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openProductEditor(p)}
                            className="inline-flex items-center gap-1 rounded-lg border border-white/85 ring-1 ring-blue-200/40 bg-white/75 hover:border-[#1d5bd6] px-2.5 py-1.5 font-semibold text-slate-700"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          {confirmDeleteProdId === p.id ? (
                            <button
                              type="button"
                              onClick={() => {
                                deleteProduct(p.id);
                                setConfirmDeleteProdId(null);
                              }}
                              className="rounded-lg bg-red-600 text-white px-2.5 py-1.5 font-bold"
                            >
                              Hapus?
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteProdId(p.id)}
                              className="p-2 rounded-lg border border-red-200 text-red-600 hover:bg-red-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {filteredProducts.length > visibleBackOfficeProducts.length && (
              <div className="px-4 py-3 border-t border-blue-100/80 bg-blue-50/40 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-500 font-medium">
                  Menampilkan {visibleBackOfficeProducts.length} dari {filteredProducts.length} produk
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setProdVisibleLimit((n) => n + 50)}
                    className="rounded-xl border border-blue-200 bg-white hover:bg-blue-50 px-3 py-1.5 font-bold text-[#1d5bd6]"
                  >
                    Muat +50 Produk Lagi
                  </button>
                  <button
                    type="button"
                    onClick={() => setProdVisibleLimit(filteredProducts.length)}
                    className="rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 font-semibold text-slate-700"
                  >
                    Tampilkan Semua
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: STOK, BELANJA & OPNAME */}
      {tab === 'inventory' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Stock Purchase Form */}
            <form
              onSubmit={handleRecordPurchase}
              className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-3.5"
            >
              <div className="flex items-center gap-2">
                <ShoppingBasket className="w-5 h-5 text-[#1d5bd6]" />
                <h3 className="text-base font-bold text-slate-900">Pembelian Stok Bahan Baku</h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Bahan Baku
                  </label>
                  <select
                    value={purchaseForm.ingredientId}
                    onChange={(e) =>
                      setPurchaseForm((f) => ({ ...f, ingredientId: e.target.value }))
                    }
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm min-h-[42px]"
                  >
                    {state.ingredients.length === 0 && (
                      <option value="">-- Belum ada bahan baku --</option>
                    )}
                    {state.ingredients.map((ig) => (
                      <option key={ig.id} value={ig.id}>
                        {ig.name} ({ig.stock} {ig.unit})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Supplier / Toko
                  </label>
                  <input
                    type="text"
                    value={purchaseForm.supplier}
                    onChange={(e) => setPurchaseForm((f) => ({ ...f, supplier: e.target.value }))}
                    placeholder="Contoh: Pasar Induk / Agen"
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm min-h-[42px]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Qty Masuk
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={purchaseForm.qty}
                    onChange={(e) => setPurchaseForm((f) => ({ ...f, qty: e.target.value }))}
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm font-mono-num min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Total Belanja (Rp)
                  </label>
                  <input
                    type="number"
                    min={100}
                    required
                    value={purchaseForm.totalCost}
                    onChange={(e) =>
                      setPurchaseForm((f) => ({ ...f, totalCost: e.target.value }))
                    }
                    placeholder="150000"
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm font-mono-num min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Bayar dari COA
                  </label>
                  <select
                    value={purchaseForm.accountId}
                    onChange={(e) =>
                      setPurchaseForm((f) => ({ ...f, accountId: e.target.value }))
                    }
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm min-h-[42px]"
                  >
                    {state.coa
                      .filter((c) => c.type === 'Kas' || c.type === 'Bank')
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <button
                type="submit"
                className="w-full rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] py-2.5 text-sm font-bold text-white min-h-[44px]"
              >
                Catat Pembelian &amp; Tambah Stok
              </button>
            </form>

            {/* Stock Opname Form */}
            <form
              onSubmit={handlePerformOpname}
              className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-3.5"
            >
              <div className="flex items-center gap-2">
                <ClipboardCheck className="w-5 h-5 text-emerald-600" />
                <h3 className="text-base font-bold text-slate-900">Stok Opname (Penyesuaian Fisik)</h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tipe Item
                  </label>
                  <select
                    value={opnameForm.targetType}
                    onChange={(e) => {
                      const nextType = e.target.value as 'product' | 'ingredient';
                      const firstId =
                        nextType === 'ingredient'
                          ? state.ingredients[0]?.id || ''
                          : state.products[0]?.id || '';
                      setOpnameForm((f) => ({
                        ...f,
                        targetType: nextType,
                        targetId: firstId,
                      }));
                    }}
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm min-h-[42px]"
                  >
                    <option value="ingredient">Bahan Baku</option>
                    <option value="product">Produk Jadi</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Pilih Item
                  </label>
                  <select
                    value={opnameForm.targetId}
                    onChange={(e) => setOpnameForm((f) => ({ ...f, targetId: e.target.value }))}
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm min-h-[42px]"
                  >
                    {opnameForm.targetType === 'ingredient'
                      ? state.ingredients.map((ig) => (
                          <option key={ig.id} value={ig.id}>
                            {ig.name} (Sistem: {ig.stock} {ig.unit})
                          </option>
                        ))
                      : state.products.map((pr) => (
                          <option key={pr.id} value={pr.id}>
                            {pr.name} (Sistem: {pr.stock} {pr.unit})
                          </option>
                        ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Stok Fisik Hasil Hitung
                  </label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={opnameForm.physicalStock}
                    onChange={(e) =>
                      setOpnameForm((f) => ({ ...f, physicalStock: e.target.value }))
                    }
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm font-mono-num min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Catatan Opname
                  </label>
                  <input
                    type="text"
                    value={opnameForm.note}
                    onChange={(e) => setOpnameForm((f) => ({ ...f, note: e.target.value }))}
                    placeholder="Contoh: Selisih susut dapur"
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm min-h-[42px]"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 py-2.5 text-sm font-bold text-white min-h-[44px]"
              >
                Simpan Hasil Stok Opname
              </button>
            </form>
          </div>

          {/* Ingredients Table */}
          <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Daftar Bahan Baku ({state.ingredients.length})
              </h3>
              <button
                type="button"
                onClick={() => {
                  setEditingIng({
                    id: uid('ing'),
                    name: '',
                    unit: 'gr',
                    stock: 0,
                    minStock: 100,
                    costPerUnit: 0,
                  });
                  setShowIngModal(true);
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 hover:border-[#1d5bd6] px-3 py-2 text-xs font-bold text-[#1d5bd6]"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah Bahan</span>
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-blue-200/60 bg-blue-50/75 text-slate-500">
                    <th className="py-2.5 px-3">Nama Bahan</th>
                    <th className="py-2.5 px-3 text-right">Stok</th>
                    <th className="py-2.5 px-3 text-right">Min. Stok</th>
                    <th className="py-2.5 px-3 text-right">HPP / Unit</th>
                    <th className="py-2.5 px-3 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-100/70">
                  {state.ingredients.map((ig) => {
                    const low = ig.stock <= ig.minStock;
                    return (
                      <tr key={ig.id}>
                        <td className="py-2.5 px-3 font-semibold text-slate-900">{ig.name}</td>
                        <td className="py-2.5 px-3 text-right font-mono-num font-bold">
                          {ig.stock} {ig.unit}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num text-slate-500">
                          {ig.minStock} {ig.unit}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num">
                          {formatRupiah(ig.costPerUnit)}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-bold ${
                            low ? 'text-red-600' : 'text-emerald-700'
                          }`}
                        >
                          {low ? 'Stok Menipis' : 'Aman'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Purchase & Opname History */}
          {(state.stockPurchases.length > 0 || state.stockOpnames.length > 0) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4 space-y-2">
                <h4 className="text-xs font-bold text-slate-900 uppercase">Riwayat Pembelian Stok</h4>
                <div className="divide-y divide-blue-100/70 max-h-52 overflow-y-auto pos-scroll text-xs">
                  {state.stockPurchases.map((sp) => (
                    <div key={sp.id} className="py-2 flex items-center justify-between">
                      <div>
                        <p className="font-semibold text-slate-900">
                          {sp.ingredientName} (+{sp.qty} {sp.unit})
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {sp.supplier} · {formatDateTime(sp.createdAt)}
                        </p>
                      </div>
                      <span className="font-mono-num font-bold text-slate-900">
                        {formatRupiah(sp.totalCost)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4 space-y-2">
                <h4 className="text-xs font-bold text-slate-900 uppercase">Riwayat Stok Opname</h4>
                <div className="divide-y divide-blue-100/70 max-h-52 overflow-y-auto pos-scroll text-xs">
                  {state.stockOpnames.map((op) => (
                    <div key={op.id} className="py-2 flex items-center justify-between">
                      <div>
                        <p className="font-semibold text-slate-900">{op.targetName}</p>
                        <p className="text-[11px] text-slate-500">
                          {op.note} · {formatDateTime(op.createdAt)}
                        </p>
                      </div>
                      <div className="text-right font-mono-num">
                        <p className="font-bold text-slate-900">
                          {op.systemStock} → {op.physicalStock}
                        </p>
                        <p
                          className={`text-[11px] font-bold ${
                            op.diff === 0
                              ? 'text-emerald-700'
                              : op.diff > 0
                              ? 'text-blue-700'
                              : 'text-red-600'
                          }`}
                        >
                          Selisih {op.diff > 0 ? `+${op.diff}` : op.diff}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: COA & ZAKAT 2,5% */}
      {tab === 'coa' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* COA Table */}
            <div className="lg:col-span-2 bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">
                  Chart of Account (COA Kas, Bank &amp; Laba Rugi)
                </h3>
                <span className="text-xs font-mono-num font-bold text-[#1d5bd6]">
                  Total Kas &amp; Bank: {formatRupiah(liquidCashBankTotal)}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-blue-200/60 bg-blue-50/75 text-slate-500">
                      <th className="py-2.5 px-3">Kode</th>
                      <th className="py-2.5 px-3">Nama Akun</th>
                      <th className="py-2.5 px-3">Tipe</th>
                      <th className="py-2.5 px-3 text-right">Saldo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-100/70">
                    {state.coa.map((c) => (
                      <tr key={c.id}>
                        <td className="py-2.5 px-3 font-mono-num text-slate-500">{c.code}</td>
                        <td className="py-2.5 px-3 font-semibold text-slate-900">{c.name}</td>
                        <td className="py-2.5 px-3 text-slate-600">{c.type}</td>
                        <td className="py-2.5 px-3 text-right font-mono-num font-bold text-slate-900">
                          {formatRupiah(c.balance)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Manual COA Mutation */}
              <form
                onSubmit={handleCoaMutate}
                className="pt-3 border-t border-blue-200/50 grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end"
              >
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Akun COA
                  </label>
                  <select
                    value={coaMutation.accountId}
                    onChange={(e) => setCoaMutation((m) => ({ ...m, accountId: e.target.value }))}
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-2.5 py-2 text-xs min-h-[40px]"
                  >
                    {state.coa.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Mutasi
                  </label>
                  <select
                    value={coaMutation.direction}
                    onChange={(e) =>
                      setCoaMutation((m) => ({ ...m, direction: e.target.value as 'in' | 'out' }))
                    }
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-2.5 py-2 text-xs min-h-[40px]"
                  >
                    <option value="in">Tambah (+)</option>
                    <option value="out">Kurangi (-)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Nominal (Rp)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={coaMutation.amount}
                    onChange={(e) => setCoaMutation((m) => ({ ...m, amount: e.target.value }))}
                    placeholder="100000"
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-2.5 py-2 text-xs font-mono-num min-h-[40px]"
                  />
                </div>
                <button
                  type="submit"
                  className="rounded-xl bg-slate-900 hover:bg-slate-800 text-white py-2 px-3 text-xs font-bold min-h-[40px]"
                >
                  Catat Mutasi
                </button>
              </form>
            </div>

            {/* Zakat 2.5% Calculator */}
            <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
              <div className="flex items-center gap-2">
                <HeartHandshake className="w-5 h-5 text-emerald-600" />
                <h3 className="text-base font-bold text-slate-900">Kalkulator Zakat 2,5%</h3>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setZakatBaseMode('profit')}
                  className={`rounded-xl border py-2 px-3 text-xs font-bold min-h-[40px] ${
                    zakatBaseMode === 'profit'
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                      : 'border-blue-200/65 text-slate-600'
                  }`}
                >
                  Dari Laba Bersih
                </button>
                <button
                  type="button"
                  onClick={() => setZakatBaseMode('assets')}
                  className={`rounded-xl border py-2 px-3 text-xs font-bold min-h-[40px] ${
                    zakatBaseMode === 'assets'
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                      : 'border-blue-200/65 text-slate-600'
                  }`}
                >
                  Dari Kas &amp; Bank
                </button>
              </div>

              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 space-y-1.5">
                <div className="flex justify-between text-xs text-emerald-900">
                  <span>Dasar Perhitungan</span>
                  <span className="font-mono-num font-bold">{formatRupiah(zakatBaseAmount)}</span>
                </div>
                <div className="flex justify-between items-center pt-1 border-t border-emerald-200">
                  <span className="text-xs font-bold text-emerald-900">Zakat 2,5%</span>
                  <span className="text-lg font-extrabold font-mono-num text-emerald-700">
                    {formatRupiah(zakatCalculated)}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Sumber Akun COA
                </label>
                <select
                  value={zakatAccountId}
                  onChange={(e) => setZakatAccountId(e.target.value)}
                  className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-xs min-h-[42px]"
                >
                  {state.coa
                    .filter((c) => c.type === 'Kas' || c.type === 'Bank')
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({formatRupiah(c.balance)})
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Keterangan / Lembaga Penyalur
                </label>
                <input
                  type="text"
                  value={zakatNote}
                  onChange={(e) => setZakatNote(e.target.value)}
                  className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-xs min-h-[42px]"
                />
              </div>

              <button
                type="button"
                disabled={zakatCalculated <= 0}
                onClick={() => recordZakatPayment(zakatBaseAmount, zakatAccountId, zakatNote)}
                className="w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 py-2.5 text-sm font-bold text-white min-h-[44px]"
              >
                Bayar &amp; Catat Zakat 2,5%
              </button>

              {state.zakatRecords.length > 0 && (
                <div className="pt-3 border-t border-blue-200/50 space-y-2">
                  <p className="text-[11px] font-bold text-slate-500 uppercase">Riwayat Zakat</p>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pos-scroll text-xs">
                    {state.zakatRecords.map((z) => (
                      <div key={z.id} className="flex justify-between">
                        <div>
                          <p className="font-semibold text-slate-800">{z.note}</p>
                          <p className="text-[11px] text-slate-500">
                            {formatDateShort(z.paidAt)} · {z.accountName}
                          </p>
                        </div>
                        <span className="font-mono-num font-bold text-emerald-700">
                          {formatRupiah(z.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: HAK AKSES USER */}
      {tab === 'users' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Manajemen User &amp; Hak Akses (RBAC)
              </h3>
              <p className="text-xs text-slate-500">
                Atur username, password, 4-digit PIN kasir, dan izin akses edit/hapus order.
              </p>
            </div>
            <button
              type="button"
              onClick={() => openUserEditor()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-4 py-2.5 text-xs font-bold text-white min-h-[42px]"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah User</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {state.users.map((u) => {
              const isAttendanceOnly = u.role === 'absensi' || Boolean(u.permissions.attendanceOnly);
              return (
              <div
                key={u.id}
                className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4 flex flex-col justify-between space-y-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-full bg-blue-50 text-[#1d5bd6] font-extrabold text-xs flex items-center justify-center shrink-0 overflow-hidden border border-white/85 ring-1 ring-blue-200/40 bg-white/55">
                      {u.photoUrl ? (
                        <img
                          src={u.photoUrl}
                          alt={u.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        u.name
                          .split(' ')
                          .map((w) => w[0])
                          .slice(0, 2)
                          .join('')
                          .toUpperCase()
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-bold text-slate-900 truncate">{u.name}</p>
                        <span
                          className={`text-[11px] font-bold uppercase shrink-0 ${
                            isAttendanceOnly ? 'text-slate-600' : 'text-[#1d5bd6]'
                          }`}
                        >
                          {u.role === 'owner'
                            ? 'Owner'
                            : isAttendanceOnly
                            ? 'Hanya Absensi'
                            : 'Kasir'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 font-mono-num truncate">
                        {isAttendanceOnly
                          ? `Staff Non-POS · ${u.active ? 'Aktif' : 'Nonaktif'}`
                          : `@${u.username} · PIN: ${u.pin} · ${u.active ? 'Aktif' : 'Nonaktif'}`}
                      </p>
                    </div>
                  </div>
                  {isAttendanceOnly ? (
                    <div className="pt-2 text-[11px] text-slate-600 space-y-0.5">
                      <p>Akses Login POS: Tidak (Non-POS)</p>
                      <p>Absensi Foto &amp; Sesi Shift: Ya</p>
                    </div>
                  ) : (
                    <div className="pt-2 text-[11px] text-slate-600 space-y-0.5">
                      <p>Back Office: {u.permissions.canAccessBackOffice ? 'Ya' : 'Tidak'}</p>
                      <p>Akses Edit/Kurangi Item Bill: {u.permissions.canEditSavedOrderWithoutOtp ? 'Ya' : 'Tidak'}</p>
                      <p>Akses Hapus / Batalkan Order: {u.permissions.canVoidWithoutOtp ? 'Ya' : 'Tidak'}</p>
                      <p>Beri Diskon: {u.permissions.canGiveDiscount !== false ? 'Ya' : 'Tidak'}</p>
                      <p>Laporan Penjualan: {u.permissions.canViewReports !== false ? 'Tampil' : 'Disembunyikan'}</p>
                      <p>
                        Stok Masuk / Keluar:{' '}
                        {u.permissions.canViewStockIn !== false ? 'IN Tampil' : 'IN Disembunyikan'} ·{' '}
                        {u.permissions.canViewStockOut !== false ? 'OUT Tampil' : 'OUT Disembunyikan'}
                      </p>
                      <p>Total di Pesanan: {u.permissions.hideOrderTotal ? 'Disembunyikan' : 'Tampil'}</p>
                      <p>
                        Link Back Office di Pengaturan:{' '}
                        {(
                          u.role === 'owner'
                            ? u.permissions.canViewBackOfficeLink !== false
                            : Boolean(u.permissions.canViewBackOfficeLink)
                        )
                          ? 'Tampil'
                          : 'Disembunyikan'}
                      </p>
                    </div>
                  )}
                </div>

                <div className="flex gap-2 pt-2 border-t border-blue-200/50">
                  <button
                    type="button"
                    onClick={() => openUserEditor(u)}
                    className="flex-1 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 hover:border-[#1d5bd6] py-2 text-xs font-bold text-slate-700 min-h-[38px]"
                  >
                    Edit Hak Akses
                  </button>
                  {u.id !== currentUser?.id && (
                    <button
                      type="button"
                      onClick={() => deleteUser(u.id)}
                      className="rounded-xl border border-red-200 hover:bg-red-50 px-3 py-2 text-xs font-bold text-red-600 min-h-[38px]"
                    >
                      Hapus
                    </button>
                  )}
                </div>
              </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 5B: ABSENSI KASIR & SESI SHIFT */}
      {tab === 'attendance' && (() => {
        const activeStaff = state.users.filter((u) => u.active);
        const todayLogs = state.attendanceRecords.filter((r) => r.dateKey === todayKey);
        const onDutyCount = todayLogs.filter((r) => !r.clockOutAt).length;
        const lateTodayCount = todayLogs.filter((r) => r.isLate).length;
        const notCheckedInCount = Math.max(0, activeStaff.length - todayLogs.length);
        const shiftSessions = getEffectiveShiftSessions(state.settings.shiftSessions);
        const requirePhoto = state.settings.requireAttendancePhoto !== false;

        const handleSaveShiftSession = (e: React.FormEvent) => {
          e.preventDefault();
          const cleanName = shiftSessionForm.name.trim();
          if (!cleanName) {
            notify('Nama sesi shift wajib diisi.', 'error');
            return;
          }
          const grace = Math.max(0, Number(shiftSessionForm.graceMinutes) || 0);
          const nextItem: ShiftSession = {
            id: shiftSessionForm.id || uid('shs'),
            name: cleanName,
            startTime: shiftSessionForm.startTime || '08:00',
            endTime: shiftSessionForm.endTime || '16:00',
            graceMinutes: grace,
            active: shiftSessionForm.active,
          };
          const nextList = shiftSessionForm.id
            ? shiftSessions.map((s) => (s.id === shiftSessionForm.id ? nextItem : s))
            : [...shiftSessions, nextItem];
          updateSettings({ shiftSessions: nextList });
          setShowShiftSessionForm(false);
          setShiftSessionForm({
            name: '',
            startTime: '08:00',
            endTime: '16:00',
            graceMinutes: '10',
            active: true,
          });
        };

        const handleToggleShiftSessionActive = (sessionId: string) => {
          const nextList = shiftSessions.map((s) =>
            s.id === sessionId ? { ...s, active: !s.active } : s
          );
          updateSettings({ shiftSessions: nextList });
        };

        const handleDeleteShiftSession = (sessionId: string) => {
          const nextList = shiftSessions.filter((s) => s.id !== sessionId);
          updateSettings({ shiftSessions: nextList });
        };

        const filteredAttendance = state.attendanceRecords
          .filter((rec) => {
            if (attendanceDateFilter && rec.dateKey !== attendanceDateFilter) return false;
            if (attendanceUserFilter !== 'all' && rec.userId !== attendanceUserFilter) return false;
            return true;
          })
          .sort((a, b) => new Date(b.clockInAt).getTime() - new Date(a.clockInAt).getTime());

        const formatTimeOnly = (iso?: string) => {
          if (!iso) return '-';
          const d = new Date(iso);
          if (Number.isNaN(d.getTime())) return '-';
          return new Intl.DateTimeFormat('id-ID', {
            hour: '2-digit',
            minute: '2-digit',
          }).format(d);
        };

        const formatDuration = (startIso: string, endIso?: string) => {
          const start = new Date(startIso).getTime();
          const end = endIso ? new Date(endIso).getTime() : Date.now();
          if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return '-';
          const mins = Math.floor((end - start) / 60000);
          const hrs = Math.floor(mins / 60);
          const remMins = mins % 60;
          return hrs > 0 ? `${hrs}j ${remMins}m` : `${remMins}m`;
        };

        const handleExportAttendanceXlsx = async () => {
          const XLSX = await import('xlsx');
          const header = [
            'Tanggal',
            'Nama Staff',
            'Role',
            'Sesi Shift',
            'Jadwal Masuk',
            'Jam Masuk',
            'Jam Pulang',
            'Durasi',
            'Ketepatan Waktu',
            'Status',
            'Catatan',
          ];
          const rows = filteredAttendance.map((r) => [
            r.dateKey,
            r.userName,
            r.userRole,
            r.shiftSessionName || '-',
            r.scheduledStartTime || '-',
            formatTimeOnly(r.clockInAt),
            formatTimeOnly(r.clockOutAt),
            formatDuration(r.clockInAt, r.clockOutAt),
            r.isLate ? `Terlambat ${r.lateMinutes || 0} mnt` : 'Tepat Waktu',
            r.clockOutAt ? 'Pulang' : 'Bertugas',
            r.notes || '',
          ]);
          const wb = XLSX.utils.book_new();
          const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
          ws['!cols'] = [
            { wch: 14 },
            { wch: 22 },
            { wch: 10 },
            { wch: 16 },
            { wch: 13 },
            { wch: 12 },
            { wch: 12 },
            { wch: 12 },
            { wch: 20 },
            { wch: 12 },
            { wch: 28 },
          ];
          XLSX.utils.book_append_sheet(wb, ws, 'Absensi Kasir');
          XLSX.writeFile(wb, `Absensi-Kasir-${attendanceDateFilter || 'Semua'}.xlsx`);
          notify('File Excel (.xlsx) absensi kasir diunduh.', 'success');
        };

        return (
          <div className="space-y-5">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4">
                <p className="text-xs font-semibold text-slate-500">Hadir Hari Ini</p>
                <p className="text-xl font-extrabold font-mono-num text-[#1d5bd6] mt-1">
                  {todayLogs.length} / {activeStaff.length}
                </p>
                <p className="text-[11px] text-slate-500 mt-1">Staff aktif outlet</p>
              </div>
              <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4">
                <p className="text-xs font-semibold text-slate-500">Sedang Bertugas</p>
                <p className="text-xl font-extrabold font-mono-num text-emerald-700 mt-1">
                  {onDutyCount}
                </p>
                <p className="text-[11px] text-slate-500 mt-1">Belum absen pulang</p>
              </div>
              <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4">
                <p className="text-xs font-semibold text-slate-500">Terlambat Hari Ini</p>
                <p className="text-xl font-extrabold font-mono-num text-red-600 mt-1">
                  {lateTodayCount}
                </p>
                <p className="text-[11px] text-slate-500 mt-1">Melebihi toleransi sesi shift</p>
              </div>
              <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4">
                <p className="text-xs font-semibold text-slate-500">Belum Absen</p>
                <p className="text-xl font-extrabold font-mono-num text-amber-600 mt-1">
                  {notCheckedInCount}
                </p>
                <p className="text-[11px] text-slate-500 mt-1">Tanggal {todayKey}</p>
              </div>
            </div>

            {/* Pengaturan Sesi Shift & Wajib Foto Selfie */}
            <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Pengaturan Sesi Shift &amp; Foto Absensi
                  </h3>
                  <p className="text-xs text-slate-500">
                    Atur jam masuk masing-masing shift dan toleransi keterlambatan. Sistem otomatis
                    menandai kasir tepat waktu atau terlambat saat absen.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-2 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/90 px-3 py-2 text-xs font-bold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={requirePhoto}
                      onChange={(e) =>
                        updateSettings({ requireAttendancePhoto: e.target.checked })
                      }
                      className="w-4 h-4 accent-[#1d5bd6]"
                    />
                    <span>Wajib Foto Selfie Absen</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setShiftSessionForm({
                        name: '',
                        startTime: '08:00',
                        endTime: '16:00',
                        graceMinutes: '10',
                        active: true,
                      });
                      setShowShiftSessionForm((v) => !v);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-3.5 py-2 text-xs font-bold min-h-[38px]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Tambah Sesi Shift</span>
                  </button>
                </div>
              </div>

              {showShiftSessionForm && (
                <form
                  onSubmit={handleSaveShiftSession}
                  className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
                >
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Nama Sesi Shift *
                    </label>
                    <input
                      type="text"
                      required
                      value={shiftSessionForm.name}
                      onChange={(e) =>
                        setShiftSessionForm((f) => ({ ...f, name: e.target.value }))
                      }
                      placeholder="Contoh: Shift Pagi / Shift Malam"
                      className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-xs focus:border-[#1d5bd6] focus:outline-none min-h-[38px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Jam Masuk
                    </label>
                    <input
                      type="time"
                      required
                      value={shiftSessionForm.startTime}
                      onChange={(e) =>
                        setShiftSessionForm((f) => ({ ...f, startTime: e.target.value }))
                      }
                      className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-xs font-mono-num focus:border-[#1d5bd6] focus:outline-none min-h-[38px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Jam Pulang
                    </label>
                    <input
                      type="time"
                      required
                      value={shiftSessionForm.endTime}
                      onChange={(e) =>
                        setShiftSessionForm((f) => ({ ...f, endTime: e.target.value }))
                      }
                      className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-xs font-mono-num focus:border-[#1d5bd6] focus:outline-none min-h-[38px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Toleransi Telat (Mnt)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={180}
                      value={shiftSessionForm.graceMinutes}
                      onChange={(e) =>
                        setShiftSessionForm((f) => ({ ...f, graceMinutes: e.target.value }))
                      }
                      className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-xs font-mono-num focus:border-[#1d5bd6] focus:outline-none min-h-[38px]"
                    />
                  </div>
                  <div className="sm:col-span-5 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowShiftSessionForm(false)}
                      className="rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/70 px-3.5 py-2 text-xs font-bold text-slate-700"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      className="rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-4 py-2 text-xs font-bold"
                    >
                      {shiftSessionForm.id ? 'Simpan Perubahan' : 'Simpan Sesi Shift'}
                    </button>
                  </div>
                </form>
              )}

              {shiftSessions.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Belum ada sesi shift. Klik &ldquo;Tambah Sesi Shift&rdquo; untuk membuat jadwal masuk kasir.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {shiftSessions.map((ses) => (
                    <div
                      key={ses.id}
                      className={`rounded-xl border p-3.5 flex items-center justify-between gap-2 ${
                        ses.active
                          ? 'border-white/85 ring-1 ring-blue-200/40 bg-white/90'
                          : 'border-blue-200/65 bg-white/40 opacity-65'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-sm text-slate-900 truncate">
                            {ses.name}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                              ses.active
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            {ses.active ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </div>
                        <p className="text-xs font-mono-num text-slate-600 mt-0.5">
                          {ses.startTime} – {ses.endTime} · Toleransi {ses.graceMinutes} mnt
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleShiftSessionActive(ses.id)}
                          className="rounded-lg border border-white/85 ring-1 ring-blue-200/40 bg-white/70 hover:border-[#1d5bd6] px-2 py-1 text-[11px] font-bold text-slate-700"
                        >
                          {ses.active ? 'Off' : 'On'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShiftSessionForm({
                              id: ses.id,
                              name: ses.name,
                              startTime: ses.startTime,
                              endTime: ses.endTime,
                              graceMinutes: String(ses.graceMinutes),
                              active: ses.active,
                            });
                            setShowShiftSessionForm(true);
                          }}
                          className="p-1.5 rounded-lg border border-white/85 ring-1 ring-blue-200/40 bg-white/70 text-slate-600 hover:text-[#1d5bd6]"
                          title="Edit Sesi Shift"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteShiftSession(ses.id)}
                          className="p-1.5 rounded-lg border border-white/85 ring-1 ring-blue-200/40 bg-white/70 text-slate-500 hover:text-red-600"
                          title="Hapus Sesi Shift"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Today's Staff Attendance Controls */}
            <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Absensi Kasir &amp; Staff Hari Ini
                  </h3>
                  <p className="text-xs text-slate-500">
                    Kasir wajib klik tombol Absen Masuk untuk memilih sesi shift &amp; mengambil foto absensi.
                  </p>
                </div>
                <input
                  type="text"
                  value={attendanceNote}
                  onChange={(e) => setAttendanceNote(e.target.value)}
                  placeholder="Catatan absensi (opsional, cth: Shift pagi)"
                  className="rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-xs min-h-[40px] w-full sm:w-72 focus:border-[#1d5bd6] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {activeStaff.map((u) => {
                  const rec = getUserTodayAttendance(u.id);
                  const isWorking = Boolean(rec && !rec.clockOutAt);
                  const isDone = Boolean(rec && rec.clockOutAt);
                  return (
                    <div
                      key={u.id}
                      className="rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/90 p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {rec?.clockInPhoto && (
                          <button
                            type="button"
                            onClick={() =>
                              setAttendancePhotoPreview({
                                url: rec.clockInPhoto || '',
                                title: `Foto Absen · ${u.name}`,
                              })
                            }
                            className="w-10 h-10 rounded-lg overflow-hidden border border-white/85 ring-1 ring-blue-200/40 bg-white/55 shrink-0 hover:ring-2 hover:ring-[#1d5bd6]"
                          >
                            <img
                              src={rec.clockInPhoto}
                              alt={u.name}
                              className="w-full h-full object-cover"
                            />
                          </button>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-sm text-slate-900 truncate">
                              {u.name}
                            </span>
                            <span className="text-[10px] font-semibold uppercase text-slate-500">
                              {u.role}
                            </span>
                          </div>
                          <p className="text-xs font-mono-num text-slate-600 mt-0.5 truncate">
                            {isWorking && rec
                              ? `Masuk ${formatTimeOnly(rec.clockInAt)}${
                                  rec.shiftSessionName ? ` · ${rec.shiftSessionName}` : ''
                                }`
                              : isDone && rec
                              ? `${formatTimeOnly(rec.clockInAt)} – ${formatTimeOnly(
                                  rec.clockOutAt
                                )} · Pulang`
                              : 'Belum absen hari ini'}
                          </p>
                          {rec && (
                            <span
                              className={`inline-block mt-1 text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                rec.isLate
                                  ? 'bg-red-100 text-red-700'
                                  : 'bg-emerald-100 text-emerald-700'
                              }`}
                            >
                              {rec.isLate
                                ? `Terlambat ${rec.lateMinutes || 0} mnt`
                                : 'Tepat Waktu'}
                            </span>
                          )}
                        </div>
                      </div>

                      {!rec ? (
                        <button
                          type="button"
                          onClick={() =>
                            setAttendanceCaptureTarget({ user: u, mode: 'clock_in' })
                          }
                          className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-2 text-xs font-bold shrink-0 min-h-[38px]"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          <span>Masuk</span>
                        </button>
                      ) : isWorking ? (
                        <button
                          type="button"
                          onClick={() =>
                            setAttendanceCaptureTarget({ user: u, mode: 'clock_out' })
                          }
                          className="inline-flex items-center gap-1 rounded-xl bg-slate-900 hover:bg-slate-800 text-white px-3 py-2 text-xs font-bold shrink-0 min-h-[38px]"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          <span>Pulang</span>
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 shrink-0">
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Selesai</span>
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Attendance History Table */}
            <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm overflow-hidden">
              <div className="p-4 border-b border-blue-200/65 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Riwayat Absensi Kasir</h3>
                  <p className="text-xs text-slate-500">
                    Total {filteredAttendance.length} catatan sesuai filter
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="date"
                    value={attendanceDateFilter}
                    onChange={(e) => setAttendanceDateFilter(e.target.value)}
                    className="rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-xs font-mono-num min-h-[40px]"
                  />
                  {attendanceDateFilter && (
                    <button
                      type="button"
                      onClick={() => setAttendanceDateFilter('')}
                      className="rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 px-3 py-2 text-xs font-semibold text-slate-700 hover:border-[#1d5bd6] min-h-[40px]"
                    >
                      Semua Tanggal
                    </button>
                  )}
                  <select
                    value={attendanceUserFilter}
                    onChange={(e) => setAttendanceUserFilter(e.target.value)}
                    className="rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-xs font-semibold min-h-[40px]"
                  >
                    <option value="all">Semua Kasir / Staff</option>
                    {state.users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleExportAttendanceXlsx}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 hover:border-[#1d5bd6] px-3 py-2 text-xs font-semibold text-slate-700 min-h-[40px]"
                  >
                    <Download className="w-4 h-4" />
                    <span>Export Excel (.xlsx)</span>
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-blue-200/60 bg-blue-50/75 font-semibold text-slate-500">
                      <th className="py-3 px-4">Tanggal</th>
                      <th className="py-3 px-4">Foto</th>
                      <th className="py-3 px-4">Nama &amp; Role</th>
                      <th className="py-3 px-4">Sesi Shift</th>
                      <th className="py-3 px-4">Jam Masuk</th>
                      <th className="py-3 px-4">Jam Pulang</th>
                      <th className="py-3 px-4">Durasi</th>
                      <th className="py-3 px-4">Ketepatan Waktu</th>
                      <th className="py-3 px-4">Catatan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-100/70">
                    {filteredAttendance.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-8 text-center text-slate-500">
                          Belum ada data absensi pada filter ini.
                        </td>
                      </tr>
                    ) : (
                      filteredAttendance.slice(0, attendanceVisibleLimit).map((r) => (
                        <tr key={r.id} className="hover:bg-blue-50/45">
                          <td className="py-3 px-4 font-mono-num text-slate-700">{r.dateKey}</td>
                          <td className="py-3 px-4">
                            {r.clockInPhoto ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setAttendancePhotoPreview({
                                    url: r.clockInPhoto || '',
                                    title: `${r.userName} · ${r.dateKey} (${formatTimeOnly(
                                      r.clockInAt
                                    )})`,
                                  })
                                }
                                className="w-10 h-10 rounded-lg overflow-hidden border border-white/85 ring-1 ring-blue-200/40 bg-white/55 hover:ring-2 hover:ring-[#1d5bd6]"
                                title="Perbesar foto absensi"
                              >
                                <img
                                  src={r.clockInPhoto}
                                  alt={r.userName}
                                  loading="lazy"
                                  decoding="async"
                                  className="w-full h-full object-cover"
                                />
                              </button>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-bold text-slate-900">{r.userName}</p>
                            <p className="text-[11px] uppercase text-slate-500">{r.userRole}</p>
                          </td>
                          <td className="py-3 px-4">
                            {r.shiftSessionName ? (
                              <div>
                                <p className="font-semibold text-slate-800">{r.shiftSessionName}</p>
                                {r.scheduledStartTime && (
                                  <p className="text-[11px] font-mono-num text-slate-500">
                                    {r.scheduledStartTime}–{r.scheduledEndTime || ''}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono-num font-semibold text-emerald-700">
                            {formatTimeOnly(r.clockInAt)}
                          </td>
                          <td className="py-3 px-4 font-mono-num font-semibold text-slate-700">
                            {formatTimeOnly(r.clockOutAt)}
                          </td>
                          <td className="py-3 px-4 font-mono-num text-slate-700">
                            {formatDuration(r.clockInAt, r.clockOutAt)}
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex flex-wrap items-center gap-1">
                              {r.isLate ? (
                                <span className="inline-flex items-center gap-1 rounded-md bg-red-50 border border-red-200 px-2 py-0.5 text-[11px] font-bold text-red-700">
                                  Terlambat {r.lateMinutes || 0} mnt
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                                  Tepat Waktu
                                </span>
                              )}
                              {r.clockOutAt ? (
                                <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                                  Pulang
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-[#1d5bd6]">
                                  Bertugas
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-slate-600">{r.notes || '-'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              {filteredAttendance.length > attendanceVisibleLimit && (
                <div className="px-4 py-3 border-t border-blue-100/80 bg-blue-50/40 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-500 font-medium">
                    Menampilkan {Math.min(attendanceVisibleLimit, filteredAttendance.length)} dari {filteredAttendance.length} catatan
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setAttendanceVisibleLimit((n) => n + 25)}
                      className="rounded-xl border border-blue-200 bg-white hover:bg-blue-50 px-3 py-1.5 font-bold text-[#1d5bd6]"
                    >
                      Muat +25 Absensi Lagi
                    </button>
                    <button
                      type="button"
                      onClick={() => setAttendanceVisibleLimit(filteredAttendance.length)}
                      className="rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 font-semibold text-slate-700"
                    >
                      Tampilkan Semua
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* TAB: METODE PEMBAYARAN (TAMPILKAN / HIDE) */}
      {tab === 'payment_methods' && (() => {
        const hiddenMethods = state.settings.hiddenPaymentMethods || [];
        const hiddenTools = state.settings.hiddenCheckoutTools || [];
        const methodItems: Array<{ id: PaymentMethod; title: string; desc: string }> = [
          { id: 'Tunai', title: 'Tunai (Cash)', desc: 'Pembayaran uang tunai langsung di laci kasir' },
          { id: 'QRIS', title: 'QRIS', desc: 'Scan QRIS statis/dinamis di layar bayar & struk' },
          { id: 'Transfer Bank', title: 'Transfer Bank', desc: 'Transfer ke rekening bank toko/outlet' },
          { id: 'Debit', title: 'Debit / EDC', desc: 'Pembayaran menggunakan mesin kartu EDC' },
          { id: 'Deposit', title: 'Deposit Pelanggan', desc: 'Potong langsung dari saldo DP pelanggan terdaftar' },
          { id: 'Split Payment', title: 'Split Payment', desc: 'Kombinasi lebih dari 1 metode bayar dalam 1 bill' },
        ];
        const toolItems: Array<{ id: 'Merge Bill' | 'Split Bill'; title: string; desc: string }> = [
          { id: 'Merge Bill', title: 'Merge Bill (Gabung Tagihan)', desc: 'Gabungkan beberapa pesanan tersimpan jadi 1 pembayaran' },
          { id: 'Split Bill', title: 'Split Bill (Pisah Item)', desc: 'Bayar sebagian item terlebih dahulu pada meja/pesanan' },
        ];

        const toggleMethod = (id: PaymentMethod) => {
          const isCurrentlyHidden = hiddenMethods.includes(id);
          if (!isCurrentlyHidden) {
            const visiblePrimaryCount = methodItems.filter(
              (m) => m.id !== id && !hiddenMethods.includes(m.id)
            ).length;
            if (visiblePrimaryCount === 0) {
              notify('Minimal 1 metode pembayaran harus tetap ditampilkan.', 'error');
              return;
            }
            updateSettings({ hiddenPaymentMethods: [...hiddenMethods, id] });
          } else {
            updateSettings({
              hiddenPaymentMethods: hiddenMethods.filter((m) => m !== id),
            });
          }
        };

        const toggleTool = (id: 'Merge Bill' | 'Split Bill') => {
          const isHidden = hiddenTools.includes(id);
          updateSettings({
            hiddenCheckoutTools: isHidden
              ? hiddenTools.filter((t) => t !== id)
              : [...hiddenTools, id],
          });
        };

        return (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
            <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Metode Pembayaran di Layar Checkout
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pilih metode pembayaran yang ingin ditampilkan atau disembunyikan (Hide) pada layar kasir.
                </p>
              </div>
              <div className="space-y-2.5">
                {methodItems.map((m) => {
                  const visible = !hiddenMethods.includes(m.id);
                  return (
                    <label
                      key={m.id}
                      className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 cursor-pointer transition ${
                        visible
                          ? 'border-blue-200 bg-blue-50/30'
                          : 'border-white/85 ring-1 ring-blue-200/40 bg-white/90 opacity-75'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-bold text-slate-900">{m.title}</p>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                              visible
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            {visible ? 'Tampil' : 'Disembunyikan'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">{m.desc}</p>
                      </div>
                      <input
                        type="checkbox"
                        checked={visible}
                        onChange={() => toggleMethod(m.id)}
                        className="w-4 h-4 accent-[#1d5bd6] shrink-0"
                      />
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Fitur Gabung / Pisah Bill di Checkout
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Atur apakah tombol Merge Bill dan Split Bill ditampilkan pada grid pembayaran kasir.
                </p>
              </div>
              <div className="space-y-2.5">
                {toolItems.map((tool) => {
                  const visible = !hiddenTools.includes(tool.id);
                  return (
                    <label
                      key={tool.id}
                      className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 cursor-pointer transition ${
                        visible
                          ? 'border-blue-200 bg-blue-50/30'
                          : 'border-white/85 ring-1 ring-blue-200/40 bg-white/90 opacity-75'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-bold text-slate-900">{tool.title}</p>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                              visible
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            {visible ? 'Tampil' : 'Disembunyikan'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">{tool.desc}</p>
                      </div>
                      <input
                        type="checkbox"
                        checked={visible}
                        onChange={() => toggleTool(tool.id)}
                        className="w-4 h-4 accent-[#1d5bd6] shrink-0"
                      />
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })()}

      {/* TAB: KATEGORI HARGA */}
      {tab === 'price_categories' && <BackOfficePriceCategoriesTab />}

      {/* TAB 6: QRIS STATIS & GOOGLE REVIEW */}
      {tab === 'qris' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Static QRIS Card */}
          <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900">QRIS Statis Outlet</h3>
            <p className="text-xs text-slate-500">
              Unggah foto QRIS resmi toko Anda. Akan ditampilkan di Modal Bayar QRIS dan dicetak
              pada bagian atas struk saat pelanggan membayar dengan QRIS.
            </p>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nama Merchant QRIS
              </label>
              <input
                type="text"
                value={qrisMerchantName}
                onChange={(e) => setQrisMerchantName(e.target.value)}
                className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3.5 py-2.5 text-sm min-h-[44px]"
              />
            </div>

            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-blue-200/75 bg-white/90 p-5 space-y-3">
              {qrisImage ? (
                <img
                  src={qrisImage}
                  alt="Preview QRIS Statis"
                  className="w-48 h-48 object-contain rounded-xl bg-white p-2 border border-slate-200"
                />
              ) : (
                <div className="text-center py-4">
                  <QrCode className="w-12 h-12 text-slate-300 mx-auto mb-1" />
                  <p className="text-xs text-slate-500">Belum ada gambar QRIS statis diunggah</p>
                </div>
              )}

              <div className="flex items-center gap-2">
                <label className="cursor-pointer rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-4 py-2 text-xs font-bold inline-flex items-center gap-1.5 min-h-[40px]">
                  <Upload className="w-4 h-4" />
                  <span>Unggah Gambar QRIS</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const dataUrl = await compressImageFile(file, 520, 0.85);
                      setQrisImage(dataUrl);
                    }}
                  />
                </label>
                {qrisImage && (
                  <button
                    type="button"
                    onClick={() => setQrisImage('')}
                    className="rounded-xl border border-red-200 px-3 py-2 text-xs font-bold text-red-600 min-h-[40px]"
                  >
                    Hapus Gambar
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <label className="flex items-center justify-between gap-3 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 px-3.5 py-3 cursor-pointer hover:bg-white/55 text-xs">
                <div className="min-w-0">
                  <p className="font-bold text-slate-900">Tampilkan QRIS di Layar Pembayaran</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Nonaktifkan jika kasir memakai akrilik QRIS fisik atau mesin EDC tersendiri
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={showQrisOnPayment}
                  onChange={(e) => setShowQrisOnPayment(e.target.checked)}
                  className="w-4 h-4 accent-[#1d5bd6] shrink-0"
                />
              </label>

              <label className="flex items-center justify-between gap-3 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 px-3.5 py-3 cursor-pointer hover:bg-white/55 text-xs">
                <div className="min-w-0">
                  <p className="font-bold text-slate-900">Tampilkan / Cetak QRIS di Struk</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Cetak gambar/barcode QRIS di bagian atas struk thermal &amp; PDF saat transaksi QRIS
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={showQrisOnReceipt}
                  onChange={(e) => setShowQrisOnReceipt(e.target.checked)}
                  className="w-4 h-4 accent-[#1d5bd6] shrink-0"
                />
              </label>
            </div>
          </div>

          {/* Google Review QR Card */}
          <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900">QR Google Review Struk</h3>
            <p className="text-xs text-slate-500">
              URL ulasan Google Maps toko Anda akan otomatis diubah menjadi barcode QR di bagian
              bawah setiap struk thermal &amp; PDF.
            </p>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Link Google Review (Maps)
              </label>
              <input
                type="url"
                value={googleReviewUrl}
                onChange={(e) => setGoogleReviewUrl(e.target.value)}
                placeholder="https://g.page/r/..."
                className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3.5 py-2.5 text-sm min-h-[44px]"
              />
            </div>

            <div className="flex flex-col items-center justify-center rounded-2xl bg-white/90 border border-white/85 ring-1 ring-blue-200/40 p-5 space-y-2">
              {googleReviewUrl.trim() ? (
                <>
                  <QRCodeSVG
                    value={googleReviewUrl.trim()}
                    size={140}
                    className="bg-white p-2 rounded-xl border border-slate-200"
                  />
                  <p className="text-[11px] font-semibold text-slate-600 text-center break-all max-w-xs">
                    {googleReviewUrl}
                  </p>
                </>
              ) : (
                <p className="text-xs text-slate-500 py-8">
                  Kosongkan jika tidak ingin mencetak QR Google Review di struk.
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() =>
                updateSettings({
                  qrisMerchantName: qrisMerchantName.trim() || state.settings.outletName,
                  qrisImage,
                  showQrisOnPayment,
                  showQrisOnReceipt,
                  googleReviewUrl: googleReviewUrl.trim(),
                })
              }
              className="w-full rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] py-3 text-sm font-bold text-white min-h-[46px]"
            >
              Simpan Konfigurasi QRIS &amp; Review
            </button>
          </div>
        </div>
      )}

      {/* TAB: PENGGUNAAN POS (PROFIL BIDANG USAHA) */}
      {tab === 'business_mode' && (
        <div className="space-y-5">
          {/* Active Business Mode Summary Banner */}
          <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-blue-50 border border-blue-200 px-2.5 py-1 text-xs font-bold text-[#1d5bd6]">
                  <Store className="w-3.5 h-3.5" />
                  Mode Aktif: {businessFeatures.profile.title}
                </span>
                <span
                  className={`inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                    businessFeatures.tablesEnabled
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      : 'bg-white/90 border-blue-200/65 text-slate-600'
                  }`}
                >
                  {businessFeatures.tablesEnabled ? 'Meja: Aktif' : 'Tanpa Meja'}
                </span>
                <span
                  className={`inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                    businessFeatures.supportsPrinterAreas
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      : 'bg-white/90 border-blue-200/65 text-slate-600'
                  }`}
                >
                  {businessFeatures.supportsPrinterAreas
                    ? 'Printer Area Dapur/Bar: Aktif'
                    : 'Tanpa Printer Area'}
                </span>
              </div>
              <h3 className="text-base font-bold text-slate-900 pt-1">
                Sesuaikan Penggunaan POS Berdasarkan Jenis Usaha
              </h3>
              <p className="text-xs text-slate-500 max-w-3xl">
                Pilih jenis usaha Anda agar tampilan kasir, tipe layanan order, menu meja, dan
                pengaturan printer area otomatis menyesuaikan kebutuhan operasional toko.
              </p>
            </div>
          </div>

          {/* Business Profiles Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {BUSINESS_PROFILES.map((prof) => {
              const isSelected = businessFeatures.businessType === prof.id;
              const Icon =
                prof.id === 'fnb'
                  ? UtensilsCrossed
                  : prof.id === 'retail'
                  ? Shirt
                  : prof.id === 'jasa'
                  ? Briefcase
                  : prof.id === 'percetakan'
                  ? Printer
                  : Store;

              return (
                <div
                  key={prof.id}
                  className={`rounded-2xl border bg-white/95 shadow-sm p-5 flex flex-col justify-between gap-4 transition ${
                    isSelected
                      ? 'border-[#1d5bd6] ring-2 ring-[#1d5bd6]/15 shadow-xs'
                      : 'border-blue-200/65 hover:border-blue-200/75'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                            prof.id === 'percetakan'
                              ? 'bg-transparent'
                              : isSelected
                              ? 'bg-[#1d5bd6] text-white'
                              : 'bg-blue-50 text-[#1d5bd6]'
                          }`}
                        >
                          {prof.id === 'percetakan' ? (
                            <PercetakanLogoMark className="w-11 h-11" />
                          ) : (
                            <Icon className="w-5 h-5" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <h4 className="text-sm font-extrabold text-slate-900 truncate">
                            {prof.title}
                          </h4>
                          <p className="text-[11px] text-slate-500 truncate">{prof.subtitle}</p>
                        </div>
                      </div>
                      {isSelected && (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-2 py-1 text-[10px] font-bold text-emerald-700 shrink-0">
                          <Check className="w-3 h-3" />
                          Aktif
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-slate-600 leading-relaxed">{prof.description}</p>

                    <ul className="space-y-1.5 pt-1">
                      {prof.highlights.map((hl) => (
                        <li
                          key={hl}
                          className="flex items-start gap-2 text-[11px] font-medium text-slate-700"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#1d5bd6] shrink-0 mt-0.5" />
                          <span>{hl}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={() => updateSettings({ businessType: prof.id })}
                    disabled={isSelected}
                    className={`w-full rounded-xl py-2.5 px-4 text-xs font-bold transition min-h-[42px] ${
                      isSelected
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-default'
                        : 'bg-[#1d5bd6] hover:bg-[#1749b0] text-white'
                    }`}
                  >
                    {isSelected ? 'Sedang Digunakan' : `Gunakan Mode ${prof.title}`}
                  </button>
                </div>
              );
            })}
          </div>

          {/* F&B Optional Table Configuration vs Non-F&B Clean Feature Note */}
          {businessFeatures.isFnb ? (
            <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    businessFeatures.tablesEnabled
                      ? 'bg-blue-50 text-[#1d5bd6]'
                      : 'bg-white/90 text-slate-500'
                  }`}
                >
                  <Armchair className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    Opsi Meja pada Mode F&amp;B / Kuliner
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5 max-w-2xl">
                    Khusus usaha F&amp;B, Anda bebas memilih apakah menggunakan denah Meja
                    (restoran/kafe) atau tanpa Meja (gerobak, booth minuman, kedai take-away).
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
                <button
                  type="button"
                  onClick={() => updateSettings({ enableTables: true })}
                  className={`rounded-xl px-3.5 py-2 text-xs font-bold border min-h-[40px] transition ${
                    businessFeatures.tablesEnabled
                      ? 'bg-[#1d5bd6] border-[#1d5bd6] text-white'
                      : 'bg-white/70 border-blue-200/65 text-slate-700 hover:border-[#1d5bd6]'
                  }`}
                >
                  Pakai Meja
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateSettings({ enableTables: false, requireTableForDineIn: false })
                  }
                  className={`rounded-xl px-3.5 py-2 text-xs font-bold border min-h-[40px] transition ${
                    !businessFeatures.tablesEnabled
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-white/70 border-blue-200/65 text-slate-700 hover:border-slate-400'
                  }`}
                >
                  Tanpa Meja
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-blue-50/70 rounded-2xl border border-blue-200 p-4 text-xs text-slate-700 space-y-1">
              <p className="font-bold text-[#1d5bd6]">
                Fitur Disesuaikan Otomatis untuk {businessFeatures.profile.title}
              </p>
              <p className="leading-relaxed">
                Menu Meja, Dine In, jumlah tamu, dan Printer Area / Tenant (Dapur &amp; Bar)
                disembunyikan otomatis agar tampilan kasir lebih rapi. Pencetakan struk utama ke
                printer Bluetooth/PDF tetap aktif penuh, dan kolom nama pelanggan di kasir opsional
                (kosong / <strong>-</strong> jika tidak diisi).
              </p>
            </div>
          )}
        </div>
      )}
        </div>
      </div>

      {/* PRODUCT EDIT / ADD MODAL */}
      <ProductEditorModal
        open={showProductModal}
        product={editingProduct}
        onClose={() => {
          setShowProductModal(false);
          setEditingProduct(null);
        }}
      />

      {/* INGREDIENT ADD MODAL */}
      {showIngModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-md">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!editingIng.name.trim()) return;
              upsertIngredient({ ...editingIng, name: editingIng.name.trim() });
              setShowIngModal(false);
            }}
            className="w-full max-w-md rounded-2xl bg-white/82 backdrop-blur-2xl border border-white/85 ring-1 ring-blue-200/50 shadow-[0_24px_60px_rgba(15,23,42,0.22)] p-5 space-y-3.5"
          >
            <h3 className="text-base font-bold text-slate-900">Tambah Bahan Baku</h3>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Bahan</label>
              <input
                type="text"
                required
                value={editingIng.name}
                onChange={(e) => setEditingIng((i) => ({ ...i, name: e.target.value }))}
                className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm min-h-[42px]"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Satuan</label>
                <input
                  type="text"
                  required
                  value={editingIng.unit}
                  onChange={(e) => setEditingIng((i) => ({ ...i, unit: e.target.value }))}
                  className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Stok Awal</label>
                <input
                  type="number"
                  min={0}
                  value={editingIng.stock}
                  onChange={(e) =>
                    setEditingIng((i) => ({ ...i, stock: Number(e.target.value) || 0 }))
                  }
                  className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm font-mono-num min-h-[42px]"
                />
              </div>
            </div>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowIngModal(false)}
                className="flex-1 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 py-2.5 text-sm font-semibold min-h-[44px]"
              >
                Batal
              </button>
              <button
                type="submit"
                className="flex-1 rounded-xl bg-[#1d5bd6] text-white py-2.5 text-sm font-bold min-h-[44px]"
              >
                Simpan Bahan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* USER RBAC MODAL */}
      {showUserModal && editingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-md">
          <form
            onSubmit={handleSaveUser}
            className="w-full max-w-md rounded-2xl bg-white/82 backdrop-blur-2xl border border-white/85 ring-1 ring-blue-200/50 shadow-[0_24px_60px_rgba(15,23,42,0.22)] overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-blue-200/50 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Pengaturan User &amp; PIN</h3>
              <button
                type="button"
                onClick={() => setShowUserModal(false)}
                className="p-2 text-slate-400"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-3 max-h-[80vh] overflow-y-auto pos-scroll">
              {/* Foto Profil User */}
              <div className="flex items-center gap-3.5 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 backdrop-blur-md p-3">
                <div className="w-14 h-14 rounded-full bg-white border-2 border-white/90 ring-1 ring-blue-200/50 text-[#1d5bd6] font-extrabold text-sm flex items-center justify-center shrink-0 overflow-hidden">
                  {editingUser.photoUrl ? (
                    <img
                      src={editingUser.photoUrl}
                      alt={editingUser.name || 'Foto Profil'}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    (editingUser.name || 'US')
                      .split(' ')
                      .map((w) => w[0])
                      .slice(0, 2)
                      .join('')
                      .toUpperCase()
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className="text-xs font-bold text-slate-800">Foto Profil User</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 rounded-lg bg-white/70 border border-blue-200/75 hover:border-[#1d5bd6] px-2.5 py-1.5 text-[11px] font-bold text-slate-700 cursor-pointer transition">
                      <Upload className="w-3.5 h-3.5 text-[#1d5bd6]" />
                      <span>{editingUser.photoUrl ? 'Ganti Foto' : 'Upload Foto'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file) return;
                          try {
                            const dataUrl = await compressImageFile(file, 360, 0.8);
                            setEditingUser((u) => (u ? { ...u, photoUrl: dataUrl } : u));
                          } catch {
                            notify('Gagal memuat foto profil.', 'error');
                          }
                        }}
                      />
                    </label>
                    {editingUser.photoUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          setEditingUser((u) => (u ? { ...u, photoUrl: undefined } : u))
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 px-2.5 py-1.5 text-[11px] font-bold text-red-600 transition"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Hapus</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Lengkap
                  </label>
                  <input
                    type="text"
                    required
                    value={editingUser.name}
                    onChange={(e) =>
                      setEditingUser((u) => (u ? { ...u, name: e.target.value } : u))
                    }
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Role</label>
                  <select
                    value={
                      editingUser.permissions.attendanceOnly ? 'absensi' : editingUser.role
                    }
                    onChange={(e) => {
                      const role = e.target.value as UserRole;
                      setEditingUser((u) =>
                        u
                          ? {
                              ...u,
                              role,
                              permissions:
                                role === 'owner'
                                  ? {
                                      canAccessBackOffice: true,
                                      canVoidWithoutOtp: true,
                                      canEditSavedOrderWithoutOtp: true,
                                      canManageProducts: true,
                                      canViewReports: true,
                                      canManageExpenses: true,
                                      canGiveDiscount: true,
                                      hideOrderTotal: false,
                                      canViewBackOfficeLink: true,
                                      attendanceOnly: false,
                                      canViewStockIn: true,
                                      canViewStockOut: true,
                                    }
                                  : role === 'absensi'
                                  ? {
                                      canAccessBackOffice: false,
                                      canVoidWithoutOtp: false,
                                      canEditSavedOrderWithoutOtp: false,
                                      canManageProducts: false,
                                      canViewReports: false,
                                      canManageExpenses: false,
                                      canGiveDiscount: false,
                                      hideOrderTotal: false,
                                      canViewBackOfficeLink: false,
                                      attendanceOnly: true,
                                      canViewStockIn: false,
                                      canViewStockOut: false,
                                    }
                                  : {
                                      ...u.permissions,
                                      attendanceOnly: false,
                                    },
                            }
                          : u
                      );
                    }}
                    className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm min-h-[42px]"
                  >
                    <option value="kasir">Kasir</option>
                    <option value="absensi">Hanya Absensi (Non-POS)</option>
                    <option value="owner">Owner</option>
                  </select>
                </div>
              </div>

              {editingUser.role === 'absensi' || editingUser.permissions.attendanceOnly ? (
                <div className="rounded-xl bg-white/55 backdrop-blur-md border border-white/85 ring-1 ring-blue-200/40 p-3 text-xs text-slate-600 space-y-1">
                  <p className="font-bold text-slate-800">Mode Karyawan Non-POS (Hanya Absensi)</p>
                  <p>
                    User ini tidak dapat login ke layar kasir POS atau Back Office, dan hanya muncul di daftar Absensi Foto &amp; Sesi Shift.
                  </p>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Username
                      </label>
                      <input
                        type="text"
                        required
                        value={editingUser.username}
                        onChange={(e) =>
                          setEditingUser((u) => (u ? { ...u, username: e.target.value } : u))
                        }
                        className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm min-h-[42px]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Password
                      </label>
                      <input
                        type="text"
                        required
                        value={editingUser.password}
                        onChange={(e) =>
                          setEditingUser((u) => (u ? { ...u, password: e.target.value } : u))
                        }
                        className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm min-h-[42px]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        PIN 4 Digit
                      </label>
                      <input
                        type="text"
                        maxLength={4}
                        required
                        value={editingUser.pin}
                        onChange={(e) =>
                          setEditingUser((u) =>
                            u ? { ...u, pin: e.target.value.replace(/\D/g, '').slice(0, 4) } : u
                          )
                        }
                        className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-sm font-mono-num min-h-[42px]"
                      />
                    </div>
                  </div>

                  <div className="rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 p-3 space-y-2 text-xs">
                    <p className="font-bold text-slate-800">Hak Akses Spesifik</p>
                    {(
                      [
                        ['canAccessBackOffice', 'Akses Menu Back Office'],
                        ['canViewBackOfficeLink', 'Tampilkan Link Back Office di Pengaturan'],
                        ['canEditSavedOrderWithoutOtp', 'Akses Edit / Kurangi Item Bill Tersimpan'],
                        ['canVoidWithoutOtp', 'Akses Hapus / Batalkan Order'],
                        ['canGiveDiscount', 'Dapat Memberikan Diskon'],
                        ['canManageProducts', 'Kelola Katalog Produk'],
                        ['canManageExpenses', 'Catat Pengeluaran'],
                      ] as const
                    ).map(([key, label]) => (
                      <label key={key} className="flex items-center justify-between cursor-pointer">
                        <span className="text-slate-700">{label}</span>
                        <input
                          type="checkbox"
                          checked={Boolean(editingUser.permissions[key])}
                          onChange={(e) =>
                            setEditingUser((u) =>
                              u
                                ? {
                                    ...u,
                                    permissions: { ...u.permissions, [key]: e.target.checked },
                                  }
                                : u
                            )
                          }
                          className="w-4 h-4 accent-[#1d5bd6]"
                        />
                      </label>
                    ))}

                    <div className="pt-2 mt-2 border-t border-blue-200/50 space-y-2">
                      <p className="font-bold text-slate-800">Pengaturan Sembunyikan (Hide)</p>
                      <label className="flex items-center justify-between gap-2 cursor-pointer">
                        <span className="text-slate-700">
                          Sembunyikan Jumlah Total di Menu Pesanan
                        </span>
                        <input
                          type="checkbox"
                          checked={Boolean(editingUser.permissions.hideOrderTotal)}
                          onChange={(e) =>
                            setEditingUser((u) =>
                              u
                                ? {
                                    ...u,
                                    permissions: {
                                      ...u.permissions,
                                      hideOrderTotal: e.target.checked,
                                    },
                                  }
                                : u
                            )
                          }
                          className="w-4 h-4 accent-[#1d5bd6]"
                        />
                      </label>

                      <label className="flex items-center justify-between gap-2 cursor-pointer">
                        <span className="text-slate-700">
                          Sembunyikan Laporan Penjualan
                        </span>
                        <input
                          type="checkbox"
                          checked={editingUser.permissions.canViewReports === false}
                          onChange={(e) =>
                            setEditingUser((u) =>
                              u
                                ? {
                                    ...u,
                                    permissions: {
                                      ...u.permissions,
                                      canViewReports: !e.target.checked,
                                    },
                                  }
                                : u
                            )
                          }
                          className="w-4 h-4 accent-[#1d5bd6]"
                        />
                      </label>

                      <label className="flex items-center justify-between gap-2 cursor-pointer">
                        <span className="text-slate-700">
                          Sembunyikan Stok Masuk (Stock IN)
                        </span>
                        <input
                          type="checkbox"
                          checked={editingUser.permissions.canViewStockIn === false}
                          onChange={(e) =>
                            setEditingUser((u) =>
                              u
                                ? {
                                    ...u,
                                    permissions: {
                                      ...u.permissions,
                                      canViewStockIn: !e.target.checked,
                                    },
                                  }
                                : u
                            )
                          }
                          className="w-4 h-4 accent-[#1d5bd6]"
                        />
                      </label>

                      <label className="flex items-center justify-between gap-2 cursor-pointer">
                        <span className="text-slate-700">
                          Sembunyikan Stok Keluar (Stock OUT)
                        </span>
                        <input
                          type="checkbox"
                          checked={editingUser.permissions.canViewStockOut === false}
                          onChange={(e) =>
                            setEditingUser((u) =>
                              u
                                ? {
                                    ...u,
                                    permissions: {
                                      ...u.permissions,
                                      canViewStockOut: !e.target.checked,
                                    },
                                  }
                                : u
                            )
                          }
                          className="w-4 h-4 accent-[#1d5bd6]"
                        />
                      </label>
                    </div>
                  </div>
                </>
              )}

              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setShowUserModal(false)}
                  className="flex-1 rounded-xl border border-white/85 ring-1 ring-blue-200/40 bg-white/55 py-2.5 text-sm font-semibold min-h-[44px]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 rounded-xl bg-[#1d5bd6] text-white py-2.5 text-sm font-bold min-h-[44px]"
                >
                  Simpan User
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Photo + Shift Session Attendance Capture Modal */}
      <AttendanceCaptureModal
        open={Boolean(attendanceCaptureTarget)}
        mode={attendanceCaptureTarget?.mode || 'clock_in'}
        user={attendanceCaptureTarget?.user || null}
        initialNotes={attendanceNote}
        onClose={() => setAttendanceCaptureTarget(null)}
        onComplete={() => setAttendanceNote('')}
      />

      {/* Attendance Photo Zoom Modal */}
      {attendancePhotoPreview && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-md"
          onClick={() => setAttendancePhotoPreview(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white/82 backdrop-blur-2xl border border-white/85 ring-1 ring-blue-200/50 overflow-hidden shadow-[0_24px_60px_rgba(15,23,42,0.22)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-blue-200/50 flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-800 truncate">
                {attendancePhotoPreview.title}
              </p>
              <button
                type="button"
                onClick={() => setAttendancePhotoPreview(null)}
                className="p-1 rounded-lg text-slate-400 hover:bg-white/70"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={attendancePhotoPreview.url}
              alt={attendancePhotoPreview.title}
              className="w-full max-h-[70vh] object-contain bg-slate-900"
            />
          </div>
        </div>
      )}
    </div>
  );
};
