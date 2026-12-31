export type UserRole = 'owner' | 'kasir' | 'absensi';

export interface UserPermissions {
  canAccessBackOffice: boolean;
  canVoidWithoutOtp: boolean;
  canEditSavedOrderWithoutOtp: boolean;
  canManageProducts: boolean;
  canViewReports: boolean;
  canManageExpenses: boolean;
  canGiveDiscount?: boolean;
  hideOrderTotal?: boolean;
  canViewBackOfficeLink?: boolean;
  attendanceOnly?: boolean;
  canViewStockIn?: boolean;
  canViewStockOut?: boolean;
}

export interface User {
  id: string;
  name: string;
  username: string;
  password: string;
  pin: string;
  role: UserRole;
  active: boolean;
  photoUrl?: string;
  permissions: UserPermissions;
}

export type AppLanguage =
  | 'id'
  | 'ace'
  | 'jv'
  | 'su'
  | 'min'
  | 'ban'
  | 'btk'
  | 'bug'
  | 'bjn'
  | 'en'
  | 'ms'
  | 'ar'
  | 'zh'
  | 'ja'
  | 'ko'
  | 'th'
  | 'vi'
  | 'hi'
  | 'tl'
  | 'es'
  | 'fr'
  | 'de'
  | 'pt'
  | 'nl'
  | 'it'
  | 'ru'
  | 'tr';

export type NavSection =
  | 'pos'
  | 'order'
  | 'spk'
  | 'produk'
  | 'pelanggan'
  | 'shift'
  | 'laporan'
  | 'lainnya'
  | 'setting'
  | 'backoffice';

export type BusinessType = 'fnb' | 'retail' | 'toko_umum' | 'jasa' | 'percetakan';
export type CommissionType = 'percent' | 'amount';
export type PrintPricingMode = 'fixed' | 'area' | 'tiered';
export type PrintUnit = 'm' | 'cm';
export type SpkProductionStatus =
  | 'antri_desain'
  | 'proses_cetak'
  | 'finishing'
  | 'siap_ambil'
  | 'selesai_diambil';
export type PaymentStatus = 'unpaid' | 'dp' | 'paid';

export type BuiltInOrderType =
  | 'Dine In'
  | 'Take Away'
  | 'GoFood'
  | 'GrabFood'
  | 'ShopeeFood'
  | 'Toko'
  | 'Online'
  | 'Reguler'
  | 'Express'
  | 'Antar Jemput'
  | 'Cetak'
  | 'Urgent / Kilat'
  | 'Ambil Sendiri'
  | 'Kirim';
export type OrderType = BuiltInOrderType | (string & {});
export type OrderStatus = 'open' | 'paid' | 'voided';
export type PaymentMethod =
  | 'Tunai'
  | 'QRIS'
  | 'Transfer Bank'
  | 'Debit'
  | 'Deposit'
  | 'Split Payment';
export type DiscountType = 'percent' | 'amount';

export interface Employee {
  id: string;
  name: string;
  roleTitle?: string;
  phone?: string;
  active: boolean;
  createdAt: string;
}

export interface ProductVariant {
  id: string;
  name: string;
  priceDelta: number;
  categoryPrices?: Record<string, number>;
  /** Stok khusus per bahan/varian (misal sisa gulungan m² di usaha Percetakan) */
  stock?: number;
  minStock?: number;
}

export interface PrintPriceTier {
  id?: string;
  minQty: number;
  unitPrice: number;
  label?: string;
}

export interface ProductModifier {
  id: string;
  name: string;
  price: number;
}

export interface RecipeItem {
  ingredientId: string;
  qty: number;
}

export interface BundleItem {
  productId: string;
  qty: number;
}

export type ProductType = 'regular' | 'bundle' | 'stocked';

export interface ProductUnitOption {
  id: string;
  name: string;
  /** Mode rasio untuk UI mudah dipahami: 'sub' = 1 satuan utama berisi X satuan ini (misal 1 bungkus = 15 batang), 'super' = 1 satuan ini berisi X satuan utama (misal 1 slop = 10 bungkus) */
  ratioMode?: 'sub' | 'super';
  displayRatio?: number;
  /** Faktor pengali ke stok satuan utama (misal Batang = 1/15 = 0.066667, Slop = 10) */
  baseUnitsPerUnit: number;
  price: number;
  cost?: number;
  sku?: string;
}

export interface WholesaleTier {
  id?: string;
  minQty: number;
  unitPrice: number;
  label?: string;
  /** Kosong = berlaku untuk satuan utama; isi unitId untuk satuan tambahan tertentu */
  unitId?: string;
}

export type StockMovementType = 'in' | 'out' | 'sale' | 'void' | 'opname' | 'edit';

export interface StockMovement {
  id: string;
  createdAt: string;
  createdBy: string;
  targetType: 'product' | 'ingredient';
  targetId: string;
  targetName: string;
  movementType: StockMovementType;
  qtyBefore: number;
  qtyChange: number;
  qtyAfter: number;
  unit: string;
  reference?: string;
  note?: string;
}

export type ReceiptTemplateId = 'classic' | 'compact' | 'modern' | 'warung';
export type ReceiptFontSize = 'small' | 'normal' | 'large';
export type ReceiptFontFamily = 'mono' | 'sans' | 'serif';
export type EscPosFontMode = 'font_a' | 'font_b' | 'double_w';

export interface Product {
  id: string;
  sku: string;
  name: string;
  category: string;
  price: number;
  cost: number;
  stock: number;
  minStock?: number;
  unit: string;
  favorite: boolean;
  available: boolean;
  showInPOS?: boolean;
  trackStock?: boolean;
  productType?: ProductType;
  color?: string;
  image?: string;
  printerAreaId?: string;
  printerAreaIds?: string[];
  printLabel?: boolean;
  kdsStationIds?: string[];
  variantAttributeName?: string;
  variants?: ProductVariant[];
  modifiers?: ProductModifier[];
  modifierRequired?: boolean;
  modifierMax?: number;
  recipe?: RecipeItem[];
  isBundle?: boolean;
  bundleItems?: BundleItem[];
  commissionEnabled?: boolean;
  commissionType?: CommissionType;
  commissionValue?: number;
  categoryPrices?: Record<string, number>;
  /** Harga Nego */
  allowNego?: boolean;
  minNegoPrice?: number;
  /** Produk Multi Satuan (misal 1 bungkus = 15 batang) */
  multiUnits?: ProductUnitOption[];
  /** Harga Grosir Bertingkat */
  wholesaleTiers?: WholesaleTier[];
  /** Khusus Percetakan: cara hitung harga & default ukuran P x L */
  businessType?: BusinessType;
  printPricingMode?: PrintPricingMode;
  printDefaultLength?: number;
  printDefaultWidth?: number;
  printDefaultUnit?: PrintUnit;
  printMinAreaM2?: number;
  printTiers?: PrintPriceTier[];
}

export interface PriceCategory {
  id: string;
  name: string;
  active: boolean;
  linkedOrderTypes: string[];
  adjustmentMode?: 'manual_only' | 'percent_markup' | 'amount_markup';
  adjustmentValue?: number;
}

export interface Ingredient {
  id: string;
  name: string;
  unit: string;
  stock: number;
  minStock: number;
  costPerUnit: number;
}

export interface CartItemModifier {
  id: string;
  name: string;
  price: number;
  qty?: number;
}

export interface CartItem {
  lineId: string;
  productId: string;
  sku: string;
  name: string;
  variantName?: string;
  modifiers?: CartItemModifier[];
  unitPrice: number;
  cost: number;
  qty: number;
  note?: string;
  isCustom?: boolean;
  isSavedLine?: boolean;
  addedById?: string;
  addedByName?: string;
  addedByRole?: UserRole;
  isPointReward?: boolean;
  pointRewardId?: string;
  pointsCost?: number;
  isPromoGift?: boolean;
  promoRuleId?: string;
  discountType?: DiscountType;
  discountValue?: number;
  commissionEmployeeId?: string;
  commissionEmployeeName?: string;
  commissionType?: CommissionType;
  commissionValue?: number;
  commissionAmount?: number;
  /** Multi satuan, harga nego, & grosir */
  unitId?: string;
  unitName?: string;
  unitFactorToBase?: number;
  originalUnitPrice?: number;
  isNegotiated?: boolean;
  appliedWholesaleMinQty?: number;
  allowNego?: boolean;
  minNegoPrice?: number;
  /** Khusus Percetakan: detail ukuran cetak & bahan */
  printLength?: number;
  printWidth?: number;
  printUnit?: PrintUnit;
  printAreaM2?: number;
  printMaterialName?: string;
  printPricePerM2?: number;
  printTierLabel?: string;
}

export interface PaymentEntry {
  method: Exclude<PaymentMethod, 'Split Payment'>;
  amount: number;
  reference?: string;
}

export interface OrderPaymentHistoryEntry {
  id?: string;
  paidAt: string;
  amount: number;
  method: PaymentMethod;
  reference?: string;
  payments?: PaymentEntry[];
  shiftId?: string;
  cashierId?: string;
  cashierName?: string;
  note?: string;
}

export interface Order {
  id: string;
  orderNumber: string;
  queueNumber?: number;
  createdAt: string;
  updatedAt: string;
  paidAt?: string;
  voidedAt?: string;
  voidReason?: string;
  status: OrderStatus;
  orderType: OrderType;
  tableId?: string;
  tableName?: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  guestCount: number;
  cashierId: string;
  cashierName: string;
  shiftId?: string;
  items: CartItem[];
  subtotal: number;
  discountAmount: number;
  itemDiscountTotal?: number;
  promoDiscountAmount?: number;
  appliedPromos?: PromoApplication[];
  couponId?: string;
  couponCode?: string;
  couponDiscountAmount?: number;
  pointsRedeemed?: number;
  pointsDiscountAmount?: number;
  pointRewardPointsUsed?: number;
  pointDiscountRewardId?: string;
  pointDiscountRewardLabel?: string;
  pointDiscountRewardPoints?: number;
  pointsEarned?: number;
  billDiscountType?: DiscountType;
  billDiscountValue?: number;
  billDiscountAmount?: number;
  taxAmount: number;
  serviceAmount: number;
  total: number;
  commissionTotal?: number;
  paymentMethod?: PaymentMethod;
  payments: PaymentEntry[];
  cashReceived?: number;
  changeAmount?: number;
  notes?: string;
  approvedBy?: string;
  /** Khusus Percetakan: DP / Piutang & SPK Produksi */
  paymentStatus?: PaymentStatus;
  paidTotal?: number;
  remainingBalance?: number;
  paymentHistory?: OrderPaymentHistoryEntry[];
  spkNumber?: string;
  spkStatus?: SpkProductionStatus;
  spkDeadline?: string;
  spkOperator?: string;
  spkNotes?: string;
  stockDeducted?: boolean;
  /** Order Online & QR Meja */
  isOnlineOrder?: boolean;
  onlineOrderId?: string;
  onlineOrderSource?: 'web' | 'qr_table';
  onlinePaymentChoice?: 'QRIS' | 'Bayar di Kasir';
}

export interface TableTimer {
  mode: 'countdown' | 'stopwatch';
  startedAt: string;
  durationMinutes: number;
  addedMinutes?: number;
  hourlyRate?: number;
}

export interface TableItem {
  id: string;
  name: string;
  area: string;
  capacity: number;
  status: 'available' | 'occupied';
  activeOrderId?: string;
  timer?: TableTimer;
}

export interface DailyClosingBook {
  id: string;
  closedAt: string;
  closedBy: string;
  periodStart: string;
  periodEnd: string;
  cutoffTime: string;
  label: string;
  orderCount: number;
  voidedCount: number;
  grossSales: number;
  discountTotal: number;
  taxServiceTotal: number;
  netSales: number;
  totalHpp: number;
  expensesTotal: number;
  netProfit: number;
  cashSales: number;
  nonCashSales: number;
  notes?: string;
}

export interface Shift {
  id: string;
  cashierId: string;
  cashierName: string;
  openedAt: string;
  closedAt?: string;
  status: 'open' | 'closed';
  openingCash: number;
  cashSales: number;
  nonCashSales: number;
  depositCashTopup?: number;
  depositNonCashTopup?: number;
  cashExpenses: number;
  expectedCash: number;
  actualCash?: number;
  variance?: number;
  totalOrders: number;
  notes?: string;
}

export type ExpenseCategory =
  | 'Bahan Baku'
  | 'Operasional'
  | 'Utilitas'
  | 'Gaji & Kasbon'
  | 'Lainnya';

export interface Expense {
  id: string;
  createdAt: string;
  category: ExpenseCategory;
  description: string;
  amount: number;
  accountId: string;
  accountName: string;
  shiftId?: string;
  cashierId: string;
  cashierName: string;
}

export type ActivityCategory =
  | 'auth'
  | 'order'
  | 'shift'
  | 'security'
  | 'inventory'
  | 'finance'
  | 'settings';

export interface ActivityLog {
  id: string;
  timestamp: string;
  userId: string;
  userName: string;
  category: ActivityCategory;
  action: string;
  detail: string;
}

export interface COAAccount {
  id: string;
  code: string;
  name: string;
  type: 'Kas' | 'Bank' | 'Piutang' | 'Pendapatan' | 'Beban';
  balance: number;
}

export interface ZakatRecord {
  id: string;
  paidAt: string;
  baseProfit: number;
  ratePercent: number;
  amount: number;
  accountId: string;
  accountName: string;
  note: string;
  paidBy?: string;
}

export interface StockPurchase {
  id: string;
  createdAt: string;
  createdBy?: string;
  ingredientId: string;
  ingredientName: string;
  qty: number;
  unit: string;
  totalCost: number;
  supplier: string;
  accountId?: string;
}

export interface StockOpname {
  id: string;
  createdAt: string;
  createdBy?: string;
  targetType: 'ingredient' | 'product';
  targetId: string;
  targetName: string;
  systemStock: number;
  physicalStock: number;
  diff: number;
  note: string;
}

export type PrinterConnectionType = 'LAN' | 'WiFi' | 'Bluetooth' | 'USB' | 'Browser';
export type NetworkTransportMode = 'bridge' | 'epos' | 'rawbt' | 'queue';
export type PrinterRole = 'Tenant' | 'CO' | 'Bill' | 'Main' | 'Label';
export type PrinterType = 'thermal' | 'label';
export type PrinterModule =
  | 'bluetooth_general'
  | 'bluetooth_general_l'
  | 'network'
  | 'network_l'
  | 'wifi'
  | 'usb';
export type LabelPaperSize = '30x20mm' | '40x30mm' | '50x30mm' | '58x40mm';

export interface PrinterSlotConfig {
  enabled: boolean;
  printerType: PrinterType;
  printerModule: PrinterModule;
  paperSize: '58mm' | '80mm';
  labelSize?: LabelPaperSize;
  labelProtocol?: 'tspl' | 'escpos';
  bluetoothDeviceId?: string;
  bluetoothDeviceName?: string;
  ipAddress?: string;
  port?: number;
  transportMode?: NetworkTransportMode;
  bridgeUrl?: string;
  usbDeviceId?: string;
  usbDeviceName?: string;
  disconnectAfterPrint?: boolean;
  feedLines?: number;
  copyCount: number;
  autoCut?: boolean;
  autoPrintOnPayment?: boolean;
  autoPrintOnOrder?: boolean;
  openCashDrawer?: boolean;
  cashDrawerPin?: 2 | 5;
}

export interface PrinterArea {
  id: string;
  name: string;
  tenantName: string;
  connectionType: PrinterConnectionType;
  printerType?: PrinterType;
  printerModule?: PrinterModule;
  ipAddress: string;
  port: number;
  transportMode: NetworkTransportMode;
  bridgeUrl: string;
  bluetoothDeviceId?: string;
  bluetoothDeviceName?: string;
  usbDeviceId?: string;
  usbDeviceName?: string;
  paperSize: '58mm' | '80mm';
  labelSize?: LabelPaperSize;
  labelProtocol?: 'tspl' | 'escpos';
  printerRole?: PrinterRole;
  autoCut: boolean;
  autoPrintOnOrder: boolean;
  disconnectAfterPrint?: boolean;
  openCashDrawer?: boolean;
  cashDrawerPin?: 2 | 5;
  feedLines?: number;
  copyCount?: number;
  active: boolean;
  defaultCategories: string[];
}

export interface TenantPrintJob {
  id: string;
  createdAt: string;
  orderNumber: string;
  orderType: OrderType;
  tableName?: string;
  customerName: string;
  cashierName: string;
  printerAreaId: string;
  printerName: string;
  tenantName: string;
  connectionType: PrinterConnectionType;
  targetEndpoint: string;
  paperSize: '58mm' | '80mm';
  items: CartItem[];
  status: 'sent' | 'queued' | 'failed';
  statusMessage: string;
}

export interface KdsStation {
  id: string;
  name: string;
  active: boolean;
}

export type PointRewardType = 'product' | 'discount_percent' | 'discount_amount';

export interface PointProductReward {
  id: string;
  rewardType?: PointRewardType;
  productId: string;
  label?: string;
  discountValue?: number;
  pointsRequired: number;
  qty: number;
  active: boolean;
}

export interface ShiftSession {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  graceMinutes: number;
  active: boolean;
}

export interface POSSettings {
  outletName: string;
  outletLogo?: string;
  outletAddress: string;
  outletPhone: string;
  receiptFooter: string;
  taxPercent: number;
  servicePercent: number;
  bankInfo: string;
  qrisMerchantName: string;
  qrisImage: string;
  googleReviewUrl: string;
  gasWebhookUrl: string;
  authEmail: string;
  autoSync: boolean;
  lastSyncedAt?: string;
  language: AppLanguage;
  currencyCode: string;
  autoQueueNumber: boolean;
  queueLastDate?: string;
  queueCounter?: number;
  requireShiftBeforeOrder: boolean;
  businessType?: BusinessType;
  enableTables?: boolean;
  requireTableForDineIn: boolean;
  businessDayCutoffTime?: string;
  preventCloseShiftWithOpenOrders: boolean;
  showDrawerCountOnCloseShift: boolean;
  showLogoInApp?: boolean;
  showLogoOnReceipt?: boolean;
  showCashierAndTimeOnReceipt: boolean;
  showGoogleReviewOnReceipt: boolean;
  showQrisOnPayment?: boolean;
  showQrisOnReceipt?: boolean;
  showStockInPOS: boolean;
  orderNumberPrefix: string;
  orderNumberIncludeDate: boolean;
  orderNumberNext: number;
  autoPrintMain?: boolean;
  autoPrintBill?: boolean;
  autoPrintCO?: boolean;
  mainPrinterDeviceId?: string;
  billPrinterDeviceId?: string;
  coPrinterDeviceId?: string;
  primaryPrinterMode?: 'bluetooth' | 'network';
  primaryNetworkPrinterId?: string;
  mainPrinterConfig?: PrinterSlotConfig;
  coPrinterConfig?: PrinterSlotConfig;
  labelPrinterConfig?: PrinterSlotConfig;
  enableLoyaltyPoints?: boolean;
  pointEarnPerAmount?: number;
  pointEarnValue?: number;
  pointRedeemValueRupiah?: number;
  pointProductRewards?: PointProductReward[];
  hiddenPaymentMethods?: PaymentMethod[];
  hiddenCheckoutTools?: ('Merge Bill' | 'Split Bill')[];
  scannerHidEnabled?: boolean;
  scannerSppBaudRate?: number;
  dualDisplayEnabled?: boolean;
  dualDisplayTitle?: string;
  dualDisplaySubtitle?: string;
  dualDisplayPromoText?: string;
  dualDisplayShowQris?: boolean;
  dualDisplayRoomCode?: string;
  /** Kitchen Display System (KDS) */
  kdsEnabled?: boolean;
  kdsRoomCode?: string;
  kdsStations?: KdsStation[];
  kdsSoundEnabled?: boolean;
  posInitialView?: 'products' | 'tables' | 'categories';
  enableTableTimer?: boolean;
  priceCategories?: PriceCategory[];
  shiftSessions?: ShiftSession[];
  requireAttendancePhoto?: boolean;
  requirePinOnAppClose?: boolean;
  autoLockIdleMinutes?: number;
  /** Order Online & QR Barcode Meja (dikelola dari Back Office) */
  onlineOrderEnabled?: boolean;
  outletSlug?: string;
  onlineOrderOwnerKey?: string;
  onlineOrderCustomDomain?: string;
  onlineOrderQrUseLiveHost?: boolean;
  onlineOrderOpenHours?: string;
  onlineOrderBannerText?: string;
  onlineOrderRequirePhone?: boolean;
  onlineOrderAllowQris?: boolean;
  onlineOrderAllowPayAtCashier?: boolean;
  /** Template struk & pengaturan font printer */
  receiptTemplate?: ReceiptTemplateId;
  receiptFontSize?: ReceiptFontSize;
  receiptFontFamily?: ReceiptFontFamily;
  escposFontMode?: EscPosFontMode;
}

export type AttendanceStatus = 'hadir' | 'terlambat' | 'pulang';

export interface AttendanceRecord {
  id: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  dateKey: string;
  clockInAt: string;
  clockOutAt?: string;
  status: AttendanceStatus;
  notes?: string;
  shiftSessionId?: string;
  shiftSessionName?: string;
  scheduledStartTime?: string;
  scheduledEndTime?: string;
  graceMinutes?: number;
  lateMinutes?: number;
  isLate?: boolean;
  clockInPhoto?: string;
  clockOutPhoto?: string;
}

export type ApprovalRequestType =
  | 'void_order'
  | 'reduce_saved_item'
  | 'remove_saved_item'
  | 'update_saved_item';

export interface ApprovalRequest {
  id: string;
  createdAt: string;
  resolvedAt?: string;
  status: 'pending' | 'approved' | 'rejected';
  type: ApprovalRequestType;
  orderId: string;
  orderNumber: string;
  requestedById: string;
  requestedByName: string;
  resolvedById?: string;
  resolvedByName?: string;
  reason: string;
  actionSummary: string;
  targetLineId?: string;
  targetItemName?: string;
  fromQty?: number;
  toQty?: number;
  nextVariantName?: string;
  nextUnitPrice?: number;
  nextModifiers?: CartItemModifier[];
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  email?: string;
  notes?: string;
  points: number;
  depositBalance: number;
  totalSpent: number;
  visitCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface DepositTransaction {
  id: string;
  createdAt: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  type: 'topup' | 'payment' | 'refund';
  amount: number;
  paymentMethod?: Exclude<PaymentMethod, 'Split Payment' | 'Deposit'>;
  accountId?: string;
  shiftId?: string;
  orderId?: string;
  orderNumber?: string;
  note?: string;
  cashierId: string;
  cashierName: string;
}

export interface PointTransaction {
  id: string;
  createdAt: string;
  customerId: string;
  customerName: string;
  type: 'earn' | 'redeem' | 'adjust';
  points: number;
  orderId?: string;
  orderNumber?: string;
  note?: string;
}

export type PromoType = 'buy_x_get_y' | 'buy_x_discount';

export interface PromoRule {
  id: string;
  name: string;
  active: boolean;
  type: PromoType;
  targetProductId?: string;
  targetCategory?: string;
  buyQty: number;
  getQty?: number;
  freeProductId?: string;
  discountType?: DiscountType;
  discountValue?: number;
  applyPerMultiple?: boolean;
  description?: string;
  createdAt: string;
}

export interface PromoApplication {
  promoId: string;
  promoName: string;
  type: PromoType;
  discountAmount: number;
  freeQty?: number;
  summary: string;
}

export interface Coupon {
  id: string;
  code: string;
  name: string;
  description?: string;
  active: boolean;
  discountType: DiscountType;
  discountValue: number;
  maxDiscountAmount?: number;
  minOrderAmount?: number;
  usageLimit?: number;
  usedCount: number;
  startDate?: string;
  endDate?: string;
  allowOnlineOrder?: boolean;
  createdAt: string;
}
