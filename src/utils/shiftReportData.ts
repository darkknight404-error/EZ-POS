import { Expense, Order, PriceCategory, Product, Shift } from '../types/pos';
import { calcCartItemCommission, formatDateTime } from './format';
import {
  buildSalesSummaryExcelRows,
  buildSalesSummaryReport,
  SalesSummaryMode,
  SalesSummaryReportData,
} from './salesSummaryReport';

export interface ComputedShiftReportData {
  orders: Order[];
  voidedOrders: Order[];
  expenses: Expense[];
  summary: SalesSummaryReportData;
  totalExpensesAll: number;
  depositCashTopup: number;
  commissionByEmp: { name: string; count: number; amount: number }[];
  totalCommission: number;
}

function toLocalYmd(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function computeShiftReportData(params: {
  shift: Shift;
  orders: Order[];
  expenses: Expense[];
  products: Product[];
  outletName: string;
  priceCategories?: PriceCategory[];
}): ComputedShiftReportData {
  const { shift, orders: allOrders, expenses: allExpenses, products, outletName, priceCategories } =
    params;

  const startMs = new Date(shift.openedAt).getTime();
  const endMs = shift.closedAt ? new Date(shift.closedAt).getTime() : Date.now() + 60000;

  const inShiftWindow = (iso?: string) => {
    if (!iso) return false;
    const ms = new Date(iso).getTime();
    return ms >= startMs && ms <= endMs;
  };

  const orders = allOrders.filter((o) => {
    if (o.status !== 'paid') return false;
    if (o.shiftId) return o.shiftId === shift.id;
    return o.cashierId === shift.cashierId && inShiftWindow(o.paidAt || o.createdAt);
  });

  const voidedOrders = allOrders.filter((o) => {
    if (o.status !== 'voided') return false;
    if (o.shiftId) return o.shiftId === shift.id;
    return o.cashierId === shift.cashierId && inShiftWindow(o.updatedAt || o.createdAt);
  });

  const expenses = allExpenses.filter((ex) => {
    if (ex.shiftId) return ex.shiftId === shift.id;
    return ex.cashierName === shift.cashierName && inShiftWindow(ex.createdAt);
  });

  const commByEmpMap = new Map<string, { name: string; count: number; amount: number }>();
  let totalCommission = 0;

  for (const o of orders) {
    for (const it of o.items) {
      const itemComm =
        it.commissionAmount !== undefined ? it.commissionAmount : calcCartItemCommission(it);
      if (itemComm > 0 && it.commissionEmployeeName) {
        totalCommission += itemComm;
        const empKey = it.commissionEmployeeId || it.commissionEmployeeName;
        const prevEmp = commByEmpMap.get(empKey) || {
          name: it.commissionEmployeeName,
          count: 0,
          amount: 0,
        };
        prevEmp.count += it.qty;
        prevEmp.amount += itemComm;
        commByEmpMap.set(empKey, prevEmp);
      }
    }
  }

  const startYmd = toLocalYmd(shift.openedAt);
  const endYmd = toLocalYmd(shift.closedAt);
  const shiftSpanDays = Math.max(
    1,
    Math.ceil(Math.max(1, endMs - startMs) / (24 * 3600 * 1000))
  );
  const periodLabel = `(${formatDateTime(shift.openedAt)} - ${
    shift.closedAt ? formatDateTime(shift.closedAt) : 'Shift Aktif'
  })`;

  const summary = buildSalesSummaryReport({
    outletName,
    startDate: startYmd,
    endDate: endYmd,
    periodLabelOverride: periodLabel,
    numDaysOverride: shiftSpanDays,
    paidOrders: orders,
    voidedOrders,
    products,
    priceCategories,
    expenses,
  });

  const totalExpensesAll = expenses.reduce((s, e) => s + e.amount, 0);
  const depositCashTopup = shift.depositCashTopup || 0;
  const commissionByEmp = Array.from(commByEmpMap.values()).sort((a, b) => b.amount - a.amount);

  return {
    orders,
    voidedOrders,
    expenses,
    summary,
    totalExpensesAll,
    depositCashTopup,
    commissionByEmp,
    totalCommission,
  };
}

export async function exportShiftReportXlsx(params: {
  shift: Shift;
  shiftData: ComputedShiftReportData;
  outletName: string;
  mode: SalesSummaryMode;
}): Promise<void> {
  const { shift, shiftData, outletName, mode } = params;
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  const { summary } = shiftData;

  const shiftInfoRows: (string | number)[][] = [
    ['LAPORAN SHIFT KASIR', outletName],
    ['Kasir', shift.cashierName],
    ['Waktu Buka', formatDateTime(shift.openedAt)],
    ['Waktu Tutup', shift.closedAt ? formatDateTime(shift.closedAt) : 'Shift Aktif'],
    ['Tampilan', mode === 'ringkas' ? 'Ringkas' : 'Detail'],
    [],
    ['RINGKASAN KAS SHIFT', 'Nominal (Rp)'],
    ['Modal Awal (Uang Mulai)', shift.openingCash],
    ['Penjualan Tunai', shift.cashSales],
    ...(shiftData.depositCashTopup > 0
      ? [['Top Up Deposit Tunai', shiftData.depositCashTopup]]
      : []),
    ['Pengeluaran Kas Laci', -shift.cashExpenses],
    ['Total Akhir Sistem', shift.expectedCash],
    ['Kas Saat Selesai (Fisik)', shift.actualCash ?? '-'],
    ['Selisih Kas', shift.variance ?? '-'],
    [],
    ...buildSalesSummaryExcelRows(summary, mode, 'RINGKASAN PENJUALAN SHIFT'),
    [],
    ['RINCIAN PENGELUARAN', 'Nominal (Rp)'],
    ...(shiftData.expenses.length > 0
      ? shiftData.expenses.map((ex) => [`${ex.description} (${ex.category})`, ex.amount])
      : [['Tidak ada pengeluaran', 0]]),
    ['Total Pengeluaran', shiftData.totalExpensesAll],
    ...(shiftData.totalCommission > 0
      ? [
          [],
          ['KOMISI KARYAWAN SHIFT', 'Nominal (Rp)'],
          ...shiftData.commissionByEmp.map((c) => [`${c.name} (${c.count} item)`, c.amount]),
          ['Total Komisi Karyawan', shiftData.totalCommission],
        ]
      : []),
  ];

  const wsSummary = XLSX.utils.aoa_to_sheet(shiftInfoRows);
  wsSummary['!cols'] = [{ wch: 38 }, { wch: 22 }, { wch: 10 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Laporan Shift');

  const catHeader = ['Kategori', 'Qty (x)', 'Total Gross (Rp)'];
  const catRows = summary.productGroups.map((g) => [g.category, g.totalQty, g.totalGross]);
  const wsCats = XLSX.utils.aoa_to_sheet([catHeader, ...catRows]);
  wsCats['!cols'] = [{ wch: 28 }, { wch: 14 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(wb, wsCats, 'Kategori Per Shift');

  const prodHeader = ['Kategori', 'Produk / Varian', 'Tipe/Harga', 'Qty (x)', 'Total Gross (Rp)'];
  const prodRows = summary.productGroups.flatMap((g) =>
    g.items.map((it) => [g.category, it.name, it.priceTier, it.qty, it.gross])
  );
  const wsProducts = XLSX.utils.aoa_to_sheet([prodHeader, ...prodRows]);
  wsProducts['!cols'] = [{ wch: 22 }, { wch: 32 }, { wch: 16 }, { wch: 12 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(wb, wsProducts, 'Produk Per Shift');

  XLSX.writeFile(wb, `Laporan-Shift-${shift.cashierName.replace(/\s+/g, '-')}.xlsx`);
}
