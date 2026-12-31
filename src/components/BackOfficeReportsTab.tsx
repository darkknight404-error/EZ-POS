import React, { useEffect, useMemo, useState } from 'react';
import {
  Armchair,
  Ban,
  BarChart3,
  BookCheck,
  CalendarRange,
  Clock,
  Download,
  FileText,
  Layers,
  Loader2,
  Package,
  Plus,
  Printer,
  SlidersHorizontal,
  Tag,
  Trash2,
  User,
} from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { DailyClosingBook, Shift } from '../types/pos';
import { buildEscPosSalesSummary, useBluetoothPrinter } from '../utils/bluetoothPrinter';
import { getBusinessFeatures } from '../utils/businessMode';
import {
  calcCartLineDiscount,
  formatDateShort,
  formatDateTime,
  formatRupiah,
} from '../utils/format';
import { dispatchBytesToSlot, resolvePrinterSlotConfig } from '../utils/printerDispatcher';
import {
  buildSalesSummaryExcelRows,
  buildSalesSummaryReport,
  downloadSalesSummaryPDF,
  SalesSummaryMode,
} from '../utils/salesSummaryReport';
import { SalesSummarySheet } from './SalesSummarySheet';
import { ShiftDetailPanel } from './ShiftDetailPanel';
import { ShiftReportModal } from './ShiftReportModal';
import { computeShiftReportData, exportShiftReportXlsx } from '../utils/shiftReportData';

type OwnerReportType =
  | 'summary'
  | 'daily'
  | 'closing'
  | 'products'
  | 'categories'
  | 'variants'
  | 'voided'
  | 'shifts'
  | 'tables';

function toLocalDateInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function toLocalDateTimeInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${toLocalDateInput(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function parseCutoffMinutes(cutoffTime?: string): number {
  if (!cutoffTime || !/^\d{2}:\d{2}$/.test(cutoffTime)) return 0;
  const [hh, mm] = cutoffTime.split(':').map(Number);
  return Math.max(0, Math.min(23, hh || 0)) * 60 + Math.max(0, Math.min(59, mm || 0));
}

function getOperationalDateKey(iso: string, cutoffTime?: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const cutoffMins = parseCutoffMinutes(cutoffTime);
  if (cutoffMins === 0) return toLocalDateInput(d);
  const shifted = new Date(d.getTime() - cutoffMins * 60 * 1000);
  return toLocalDateInput(shifted);
}

function getOperationalDayBounds(
  baseDate: Date,
  cutoffTime?: string
): { start: Date; end: Date; opDateKey: string } {
  const cutoffMins = parseCutoffMinutes(cutoffTime);
  const shifted = new Date(baseDate.getTime() - cutoffMins * 60 * 1000);
  const opDateKey = toLocalDateInput(shifted);
  const [y, m, d] = opDateKey.split('-').map(Number);
  const start = new Date(y, (m || 1) - 1, d || 1, Math.floor(cutoffMins / 60), cutoffMins % 60, 0, 0);
  const end = new Date(start.getTime() + 24 * 3600 * 1000 - 1000);
  return { start, end, opDateKey };
}

function formatDurationLabel(startIsoOrLocal: string, endIsoOrLocal: string): string {
  const s = new Date(startIsoOrLocal).getTime();
  const e = new Date(endIsoOrLocal).getTime();
  if (Number.isNaN(s) || Number.isNaN(e) || e <= s) return '0 jam';
  const totalMins = Math.round((e - s) / 60000);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return mins > 0 ? `${hours} jam ${mins} mnt` : `${hours} jam`;
}

export const BackOfficeReportsTab: React.FC = () => {
  const { state, updateSettings, recordClosingBook, deleteClosingBook, notify, triggerPrinterAlert } = usePOS();
  const bt = useBluetoothPrinter();
  const { tablesEnabled } = getBusinessFeatures(state.settings);
  const savedCutoff = state.settings.businessDayCutoffTime || '00:00';
  const [printingSummary, setPrintingSummary] = useState(false);

  const mainSlot = useMemo(
    () => resolvePrinterSlotConfig(state.settings, 'main', state.printerAreas),
    [state.settings, state.printerAreas]
  );

  const initialBounds = useMemo(() => getOperationalDayBounds(new Date(), savedCutoff), [savedCutoff]);

  const [reportType, setReportType] = useState<OwnerReportType>('daily');
  const [dateFrom, setDateFrom] = useState<string>(() => toLocalDateInput(initialBounds.start));
  const [timeFrom, setTimeFrom] = useState<string>(() => savedCutoff);
  const [dateTo, setDateTo] = useState<string>(() => toLocalDateInput(initialBounds.end));
  const [timeTo, setTimeTo] = useState<string>(() => {
    const d = initialBounds.end;
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  });
  const [useAllDates, setUseAllDates] = useState<boolean>(false);
  const [summaryMode, setSummaryMode] = useState<SalesSummaryMode>('detail');
  const [shiftMode, setShiftMode] = useState<SalesSummaryMode>('detail');
  const [selectedShiftId, setSelectedShiftId] = useState<string>('');
  const [selectedTableId, setSelectedTableId] = useState<string>('all');
  const [rowVisibleLimit, setRowVisibleLimit] = useState<number>(80);

  // Closing book state
  const [cutoffDraft, setCutoffDraft] = useState<string>(savedCutoff);
  const [closingStart, setClosingStart] = useState<string>(() =>
    toLocalDateTimeInput(initialBounds.start)
  );
  const [closingEnd, setClosingEnd] = useState<string>(() => toLocalDateTimeInput(new Date()));
  const [closingLabel, setClosingLabel] = useState<string>(
    `Tutup Buku ${formatDateShort(new Date().toISOString())}`
  );
  const [closingNotes, setClosingNotes] = useState<string>('');
  const [inspectShift, setInspectShift] = useState<{
    shift: Shift;
    initialTab: 'products' | 'print';
  } | null>(null);

  useEffect(() => {
    setCutoffDraft(savedCutoff);
  }, [savedCutoff]);

  useEffect(() => {
    if (!tablesEnabled && reportType === 'tables') {
      setReportType('daily');
    }
  }, [tablesEnabled, reportType]);

  const applyPreset = (
    preset: 'today' | '24h' | '36h' | 'overnight' | 'yesterday' | '7d' | '30d' | 'all'
  ) => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    if (preset === 'all') {
      setUseAllDates(true);
      return;
    }
    setUseAllDates(false);
    if (preset === 'today') {
      const b = getOperationalDayBounds(now, savedCutoff);
      setDateFrom(toLocalDateInput(b.start));
      setTimeFrom(hhmm(b.start));
      setDateTo(toLocalDateInput(b.end));
      setTimeTo(hhmm(b.end));
    } else if (preset === '24h') {
      const start = new Date(now.getTime() - 24 * 3600 * 1000);
      setDateFrom(toLocalDateInput(start));
      setTimeFrom(hhmm(start));
      setDateTo(toLocalDateInput(now));
      setTimeTo(hhmm(now));
    } else if (preset === '36h') {
      const start = new Date(now.getTime() - 36 * 3600 * 1000);
      setDateFrom(toLocalDateInput(start));
      setTimeFrom(hhmm(start));
      setDateTo(toLocalDateInput(now));
      setTimeTo(hhmm(now));
    } else if (preset === 'overnight') {
      const yesterday = new Date(now.getTime() - 24 * 3600 * 1000);
      setDateFrom(toLocalDateInput(yesterday));
      setTimeFrom('00:00');
      setDateTo(toLocalDateInput(now));
      setTimeTo('23:59');
    } else if (preset === 'yesterday') {
      const b = getOperationalDayBounds(new Date(now.getTime() - 24 * 3600 * 1000), savedCutoff);
      setDateFrom(toLocalDateInput(b.start));
      setTimeFrom(hhmm(b.start));
      setDateTo(toLocalDateInput(b.end));
      setTimeTo(hhmm(b.end));
    } else if (preset === '7d') {
      const start = new Date(now.getTime() - 6 * 24 * 3600 * 1000);
      setDateFrom(toLocalDateInput(start));
      setTimeFrom('00:00');
      setDateTo(toLocalDateInput(now));
      setTimeTo('23:59');
    } else if (preset === '30d') {
      const start = new Date(now.getTime() - 29 * 24 * 3600 * 1000);
      setDateFrom(toLocalDateInput(start));
      setTimeFrom('00:00');
      setDateTo(toLocalDateInput(now));
      setTimeTo('23:59');
    }
  };

  const rangeStartMs = useMemo(() => {
    if (!dateFrom) return 0;
    const t = new Date(`${dateFrom}T${timeFrom || '00:00'}:00`).getTime();
    return Number.isNaN(t) ? 0 : t;
  }, [dateFrom, timeFrom]);

  const rangeEndMs = useMemo(() => {
    if (!dateTo) return Number.MAX_SAFE_INTEGER;
    const t = new Date(`${dateTo}T${timeTo || '23:59'}:59.999`).getTime();
    return Number.isNaN(t) ? Number.MAX_SAFE_INTEGER : t;
  }, [dateTo, timeTo]);

  useEffect(() => {
    setRowVisibleLimit(80);
  }, [reportType, rangeStartMs, rangeEndMs, useAllDates, selectedTableId]);

  const inRange = (iso?: string): boolean => {
    if (!iso) return false;
    if (useAllDates) return true;
    const ms = new Date(iso).getTime();
    if (Number.isNaN(ms)) return false;
    return ms >= rangeStartMs && ms <= rangeEndMs;
  };

  const rangePaidOrders = useMemo(() => {
    if (
      reportType !== 'summary' &&
      reportType !== 'daily' &&
      reportType !== 'products' &&
      reportType !== 'categories' &&
      reportType !== 'variants'
    ) {
      return [];
    }
    return state.orders.filter((o) => o.status === 'paid' && inRange(o.paidAt || o.createdAt));
  }, [reportType, state.orders, rangeStartMs, rangeEndMs, useAllDates]);

  const rangeVoidedOrders = useMemo(() => {
    if (reportType !== 'voided' && reportType !== 'summary') return [];
    return state.orders.filter((o) => o.status === 'voided' && inRange(o.updatedAt || o.createdAt));
  }, [reportType, state.orders, rangeStartMs, rangeEndMs, useAllDates]);

  const salesSummaryData = useMemo(() => {
    const paidForSummary =
      reportType === 'summary'
        ? rangePaidOrders
        : state.orders.filter((o) => o.status === 'paid' && inRange(o.paidAt || o.createdAt));
    const voidedForSummary =
      reportType === 'summary'
        ? rangeVoidedOrders
        : state.orders.filter((o) => o.status === 'voided' && inRange(o.updatedAt || o.createdAt));
    const expensesForSummary = state.expenses.filter((ex) => inRange(ex.createdAt));

    let effectiveStart = dateFrom;
    let effectiveEnd = dateTo;
    if (useAllDates && paidForSummary.length > 0) {
      const timestamps = paidForSummary
        .map((o) => new Date(o.paidAt || o.createdAt).getTime())
        .filter((ms) => Number.isFinite(ms));
      if (timestamps.length > 0) {
        effectiveStart = toLocalDateInput(new Date(Math.min(...timestamps)));
        effectiveEnd = toLocalDateInput(new Date(Math.max(...timestamps)));
      }
    }

    return buildSalesSummaryReport({
      outletName: state.settings.outletName,
      startDate: effectiveStart,
      endDate: effectiveEnd,
      paidOrders: paidForSummary,
      voidedOrders: voidedForSummary,
      products: state.products,
      priceCategories: state.settings.priceCategories,
      expenses: expensesForSummary,
    });
  }, [
    reportType,
    rangePaidOrders,
    rangeVoidedOrders,
    state.orders,
    state.expenses,
    state.settings.outletName,
    state.products,
    state.settings.priceCategories,
    dateFrom,
    dateTo,
    useAllDates,
    rangeStartMs,
    rangeEndMs,
  ]);

  const summaryKpis = useMemo(() => {
    const grossProfit = salesSummaryData.totalAkhir - salesSummaryData.totalHpp;
    const netProfit = grossProfit - salesSummaryData.totalExpenses;
    return {
      grossSales: salesSummaryData.totalPenjualan,
      totalDiscount: salesSummaryData.totalDiskon,
      totalTaxService: salesSummaryData.totalBiayaLayanan + salesSummaryData.totalPajak,
      netSales: salesSummaryData.totalAkhir,
      totalHpp: salesSummaryData.totalHpp,
      grossProfit,
      totalExpenses: salesSummaryData.totalExpenses,
      netProfit,
      avgOrder: Math.round(salesSummaryData.rataRataTagihanPerInv),
    };
  }, [salesSummaryData]);

  const rangeShifts = useMemo(() => {
    if (reportType !== 'shifts') return [];
    return state.shifts.filter((s) => inRange(s.openedAt));
  }, [reportType, state.shifts, rangeStartMs, rangeEndMs, useAllDates]);

  const selectedBoShift = useMemo(
    () => rangeShifts.find((s) => s.id === selectedShiftId) || rangeShifts[0] || null,
    [rangeShifts, selectedShiftId]
  );

  const selectedBoShiftData = useMemo(() => {
    if (!selectedBoShift) return null;
    return computeShiftReportData({
      shift: selectedBoShift,
      orders: state.orders,
      expenses: state.expenses,
      products: state.products,
      outletName: state.settings.outletName,
      priceCategories: state.settings.priceCategories,
    });
  }, [
    selectedBoShift,
    state.orders,
    state.expenses,
    state.products,
    state.settings.outletName,
    state.settings.priceCategories,
  ]);

  const rangeAllOrders = useMemo(() => {
    if (reportType !== 'tables') return [];
    return state.orders.filter((o) => inRange(o.paidAt || o.createdAt));
  }, [reportType, state.orders, rangeStartMs, rangeEndMs, useAllDates]);

  const productCatById = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of state.products) {
      map.set(p.id, p.category);
    }
    return map;
  }, [state.products]);

  // 1. Daily Sales Report (grouped by operational business day according to savedCutoff)
  const dailyReport = useMemo(() => {
    if (reportType !== 'daily') {
      return {
        rows: [] as {
          dateKey: string;
          label: string;
          count: number;
          subtotal: number;
          discount: number;
          taxService: number;
          total: number;
        }[],
        maxTotal: 1,
        totalNet: 0,
        totalCount: 0,
        totalDiscount: 0,
        avgOrder: 0,
      };
    }
    const map = new Map<
      string,
      {
        dateKey: string;
        label: string;
        count: number;
        subtotal: number;
        discount: number;
        taxService: number;
        total: number;
      }
    >();

    for (const o of rangePaidOrders) {
      const iso = o.paidAt || o.createdAt;
      const key = getOperationalDateKey(iso, savedCutoff);
      const cur = map.get(key) || {
        dateKey: key,
        label: formatDateShort(`${key}T12:00:00`),
        count: 0,
        subtotal: 0,
        discount: 0,
        taxService: 0,
        total: 0,
      };
      cur.count += 1;
      cur.subtotal += o.subtotal;
      cur.discount += o.discountAmount || 0;
      cur.taxService += (o.taxAmount || 0) + (o.serviceAmount || 0);
      cur.total += o.total;
      map.set(key, cur);
    }

    const rows = Array.from(map.values()).sort((a, b) => b.dateKey.localeCompare(a.dateKey));
    const maxTotal = Math.max(1, ...rows.map((r) => r.total));
    const totalNet = rows.reduce((s, r) => s + r.total, 0);
    const totalCount = rows.reduce((s, r) => s + r.count, 0);
    const totalDiscount = rows.reduce((s, r) => s + r.discount, 0);

    return {
      rows,
      maxTotal,
      totalNet,
      totalCount,
      totalDiscount,
      avgOrder: totalCount > 0 ? Math.round(totalNet / totalCount) : 0,
    };
  }, [reportType, rangePaidOrders, savedCutoff]);

  // Custom Closing Book Live Calculation
  const closingPreview = useMemo(() => {
    if (reportType !== 'closing') {
      return {
        valid: false,
        durationHours: 0,
        durationLabel: '0 jam',
        orderCount: 0,
        voidedCount: 0,
        grossSales: 0,
        discountTotal: 0,
        taxServiceTotal: 0,
        netSales: 0,
        totalHpp: 0,
        expensesTotal: 0,
        netProfit: 0,
        cashSales: 0,
        nonCashSales: 0,
        methodBreakdown: [] as [string, number][],
      };
    }
    const startMs = new Date(closingStart).getTime();
    const endMs = new Date(closingEnd).getTime();
    const valid = !Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs >= startMs;

    const paid = valid
      ? state.orders.filter((o) => {
          if (o.status !== 'paid') return false;
          const ms = new Date(o.paidAt || o.createdAt).getTime();
          return ms >= startMs && ms <= endMs;
        })
      : [];

    const voided = valid
      ? state.orders.filter((o) => {
          if (o.status !== 'voided') return false;
          const ms = new Date(o.updatedAt || o.createdAt).getTime();
          return ms >= startMs && ms <= endMs;
        })
      : [];

    const expenses = valid
      ? state.expenses.filter((ex) => {
          const ms = new Date(ex.createdAt).getTime();
          return ms >= startMs && ms <= endMs;
        })
      : [];

    let grossSales = 0;
    let discountTotal = 0;
    let taxServiceTotal = 0;
    let netSales = 0;
    let totalHpp = 0;
    let cashSales = 0;
    let nonCashSales = 0;
    const methodMap: Record<string, number> = {};

    for (const o of paid) {
      grossSales += o.subtotal;
      discountTotal += o.discountAmount || 0;
      taxServiceTotal += (o.taxAmount || 0) + (o.serviceAmount || 0);
      netSales += o.total;
      for (const it of o.items) {
        totalHpp += (it.cost || 0) * it.qty;
      }
      if (o.payments && o.payments.length > 0) {
        for (const p of o.payments) {
          methodMap[p.method] = (methodMap[p.method] || 0) + p.amount;
          if (p.method === 'Tunai') cashSales += p.amount;
          else nonCashSales += p.amount;
        }
      } else if (o.paymentMethod === 'Tunai') {
        cashSales += o.total;
        methodMap['Tunai'] = (methodMap['Tunai'] || 0) + o.total;
      } else {
        nonCashSales += o.total;
        const m = o.paymentMethod || 'Non-Tunai';
        methodMap[m] = (methodMap[m] || 0) + o.total;
      }
    }

    const expensesTotal = expenses.reduce((s, e) => s + e.amount, 0);
    const netProfit = netSales - totalHpp - expensesTotal;
    const durationHours = valid ? (endMs - startMs) / 3600000 : 0;

    return {
      valid,
      durationHours,
      durationLabel: formatDurationLabel(closingStart, closingEnd),
      orderCount: paid.length,
      voidedCount: voided.length,
      grossSales,
      discountTotal,
      taxServiceTotal,
      netSales,
      totalHpp,
      expensesTotal,
      netProfit,
      cashSales,
      nonCashSales,
      methodBreakdown: Object.entries(methodMap).sort((a, b) => b[1] - a[1]),
    };
  }, [reportType, state.orders, state.expenses, closingStart, closingEnd]);

  const setClosingSpanHours = (hours: number) => {
    const start = new Date(closingStart);
    const base = Number.isNaN(start.getTime()) ? new Date() : start;
    if (Number.isNaN(start.getTime())) {
      setClosingStart(toLocalDateTimeInput(base));
    }
    const end = new Date(base.getTime() + hours * 3600 * 1000);
    setClosingEnd(toLocalDateTimeInput(end));
  };

  const handleContinueFromLastClosing = () => {
    const last = state.closingBooks[0];
    if (!last) {
      notify('Belum ada riwayat tutup buku sebelumnya.', 'info');
      return;
    }
    const s = new Date(last.periodEnd);
    const now = new Date();
    setClosingStart(toLocalDateTimeInput(s));
    setClosingEnd(toLocalDateTimeInput(now));
    setClosingLabel(`Tutup Buku Lanjutan (${formatDateShort(now.toISOString())})`);
  };

  const handleSaveCutoffSetting = () => {
    updateSettings({ businessDayCutoffTime: cutoffDraft || '00:00' });
  };

  const handleSaveClosingBook = (e: React.FormEvent) => {
    e.preventDefault();
    if (!closingPreview.valid) {
      notify('Waktu tutup buku harus lebih besar atau sama dengan waktu buka buku.', 'error');
      return;
    }
    const startIso = new Date(closingStart).toISOString();
    const endIso = new Date(closingEnd).toISOString();
    recordClosingBook({
      periodStart: startIso,
      periodEnd: endIso,
      cutoffTime: cutoffDraft || savedCutoff,
      label: closingLabel.trim() || `Tutup Buku ${formatDateShort(endIso)}`,
      orderCount: closingPreview.orderCount,
      voidedCount: closingPreview.voidedCount,
      grossSales: closingPreview.grossSales,
      discountTotal: closingPreview.discountTotal,
      taxServiceTotal: closingPreview.taxServiceTotal,
      netSales: closingPreview.netSales,
      totalHpp: closingPreview.totalHpp,
      expensesTotal: closingPreview.expensesTotal,
      netProfit: closingPreview.netProfit,
      cashSales: closingPreview.cashSales,
      nonCashSales: closingPreview.nonCashSales,
      notes: closingNotes.trim() || undefined,
    });
    setClosingNotes('');
  };

  const handleExportSingleClosingXlsx = async (book: DailyClosingBook) => {
    const XLSX = await import('xlsx');
    const rows = [
      [
        'Label',
        'Waktu Buka Buku',
        'Waktu Tutup Buku',
        'Durasi',
        'Jam Cutoff',
        'Ditutup Oleh',
        'Order Lunas',
        'Order Batal',
        'Bruto',
        'Diskon',
        'Pajak & Service',
        'Omzet Bersih',
        'Tunai',
        'Non-Tunai',
        'HPP',
        'Pengeluaran',
        'Laba Bersih',
        'Catatan',
      ],
      [
        book.label,
        formatDateTime(book.periodStart),
        formatDateTime(book.periodEnd),
        formatDurationLabel(book.periodStart, book.periodEnd),
        book.cutoffTime,
        book.closedBy,
        book.orderCount,
        book.voidedCount,
        book.grossSales,
        book.discountTotal,
        book.taxServiceTotal,
        book.netSales,
        book.cashSales,
        book.nonCashSales,
        book.totalHpp,
        book.expensesTotal,
        book.netProfit,
        book.notes || '',
      ],
    ];
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = rows[0].map(() => ({ wch: 18 }));
    XLSX.utils.book_append_sheet(wb, ws, 'Tutup Buku');
    XLSX.writeFile(wb, `Tutup-Buku-${book.id}.xlsx`);
  };

  // 2. Sales per Product
  const productReport = useMemo(() => {
    if (reportType !== 'products') return [];
    const map = new Map<
      string,
      {
        key: string;
        sku: string;
        name: string;
        category: string;
        qty: number;
        gross: number;
        discount: number;
        net: number;
        hpp: number;
      }
    >();

    for (const o of rangePaidOrders) {
      for (const it of o.items) {
        const key = it.isCustom ? `custom:${it.name}` : it.productId;
        const cur = map.get(key) || {
          key,
          sku: it.sku,
          name: it.name,
          category: productCatById.get(it.productId) || (it.isCustom ? 'Custom' : 'Lainnya'),
          qty: 0,
          gross: 0,
          discount: 0,
          net: 0,
          hpp: 0,
        };
        const gross = it.unitPrice * it.qty;
        const disc = calcCartLineDiscount(it);
        cur.qty += it.qty;
        cur.gross += gross;
        cur.discount += disc;
        cur.net += Math.max(0, gross - disc);
        cur.hpp += (it.cost || 0) * it.qty;
        map.set(key, cur);
      }
    }

    return Array.from(map.values()).sort((a, b) => b.net - a.net || b.qty - a.qty);
  }, [reportType, rangePaidOrders, productCatById]);

  // 3. Sales per Category
  const categoryReport = useMemo(() => {
    if (reportType !== 'categories') return [];
    const map = new Map<
      string,
      { category: string; itemCount: number; qty: number; total: number }
    >();
    const seenProducts = new Map<string, Set<string>>();

    for (const o of rangePaidOrders) {
      for (const it of o.items) {
        const cat = productCatById.get(it.productId) || (it.isCustom ? 'Custom' : 'Lainnya');
        const cur = map.get(cat) || { category: cat, itemCount: 0, qty: 0, total: 0 };
        const gross = it.unitPrice * it.qty;
        const net = Math.max(0, gross - calcCartLineDiscount(it));
        cur.qty += it.qty;
        cur.total += net;

        const set = seenProducts.get(cat) || new Set<string>();
        set.add(it.name);
        seenProducts.set(cat, set);
        cur.itemCount = set.size;

        map.set(cat, cur);
      }
    }

    const rows = Array.from(map.values()).sort((a, b) => b.total - a.total);
    const grandTotal = Math.max(
      1,
      rows.reduce((s, r) => s + r.total, 0)
    );
    return rows.map((r) => ({
      ...r,
      sharePct: Math.round((r.total / grandTotal) * 100),
    }));
  }, [reportType, rangePaidOrders, productCatById]);

  // 4. Sales per Product Variant
  const variantReport = useMemo(() => {
    if (reportType !== 'variants') return [];
    const map = new Map<
      string,
      {
        key: string;
        productName: string;
        variantName: string;
        category: string;
        qty: number;
        total: number;
      }
    >();

    for (const o of rangePaidOrders) {
      for (const it of o.items) {
        const vName = it.variantName?.trim() || 'Regular / Standar';
        const key = `${it.name}::${vName}`;
        const cur = map.get(key) || {
          key,
          productName: it.name,
          variantName: vName,
          category: productCatById.get(it.productId) || (it.isCustom ? 'Custom' : 'Lainnya'),
          qty: 0,
          total: 0,
        };
        const gross = it.unitPrice * it.qty;
        const net = Math.max(0, gross - calcCartLineDiscount(it));
        cur.qty += it.qty;
        cur.total += net;
        map.set(key, cur);
      }
    }

    return Array.from(map.values()).sort((a, b) => b.qty - a.qty || b.total - a.total);
  }, [reportType, rangePaidOrders, productCatById]);

  // 7. Table Management Summary & Orders per Table
  const tableReport = useMemo(() => {
    if (reportType !== 'tables') {
      return {
        rows: [] as {
          table: (typeof state.tables)[number];
          activeOrder: (typeof state.orders)[number] | undefined;
          orders: typeof rangeAllOrders;
          orderCount: number;
          itemQty: number;
          paidTotal: number;
          openTotal: number;
          combinedTotal: number;
        }[],
        filteredOrders: [] as typeof rangeAllOrders,
        occupiedCount: 0,
        totalTurnover: 0,
      };
    }
    const ordersByTable = new Map<string, typeof rangeAllOrders>();
    for (const o of rangeAllOrders) {
      if (o.orderType !== 'Dine In' && !o.tableId) continue;
      if (o.status === 'voided') continue;
      const tid = o.tableId || o.tableName || 'tanpa_meja';
      const arr = ordersByTable.get(tid) || [];
      arr.push(o);
      ordersByTable.set(tid, arr);
    }

    const rows = state.tables.map((t) => {
      const orders = (ordersByTable.get(t.id) || []).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      const activeOrder = state.orders.find(
        (o) => o.id === t.activeOrderId && o.status === 'open'
      );
      const paidTotal = orders
        .filter((o) => o.status === 'paid')
        .reduce((s, o) => s + o.total, 0);
      const openTotal = orders
        .filter((o) => o.status === 'open')
        .reduce((s, o) => s + o.total, 0);
      const itemQty = orders.reduce(
        (s, o) => s + o.items.reduce((is, it) => is + it.qty, 0),
        0
      );

      return {
        table: t,
        activeOrder,
        orders,
        orderCount: orders.length,
        itemQty,
        paidTotal,
        openTotal,
        combinedTotal: paidTotal + openTotal,
      };
    });

    const filteredOrders =
      selectedTableId === 'all'
        ? rows.flatMap((r) => r.orders)
        : rows.find((r) => r.table.id === selectedTableId)?.orders || [];

    return {
      rows,
      filteredOrders: filteredOrders.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      ),
      occupiedCount: rows.filter((r) => r.table.status !== 'available' || Boolean(r.activeOrder))
        .length,
      totalTurnover: rows.reduce((s, r) => s + r.combinedTotal, 0),
    };
  }, [reportType, state.tables, state.orders, rangeAllOrders, selectedTableId]);

  const handleDownloadSummaryPdf = async () => {
    await downloadSalesSummaryPDF(salesSummaryData, { mode: summaryMode });
    notify('PDF Ringkasan Penjualan berhasil diunduh.', 'success');
  };

  const handleExportXlsx = async () => {
    const XLSX = await import('xlsx');
    const aoa: (string | number)[][] = [];
    if (reportType === 'summary') {
      aoa.push(...buildSalesSummaryExcelRows(salesSummaryData, summaryMode));
    } else if (reportType === 'daily') {
      aoa.push(['Hari Operasional', 'Transaksi', 'Subtotal', 'Diskon', 'Pajak & Service', 'Total Bersih']);
      for (const r of dailyReport.rows) {
        aoa.push([r.label, r.count, r.subtotal, r.discount, r.taxService, r.total]);
      }
    } else if (reportType === 'closing') {
      aoa.push([
        'Label',
        'Waktu Buka',
        'Waktu Tutup',
        'Durasi',
        'Jam Cutoff',
        'Ditutup Oleh',
        'Order Lunas',
        'Void',
        'Bruto',
        'Diskon',
        'Pajak & Service',
        'Omzet Bersih',
        'Tunai',
        'Non-Tunai',
        'HPP',
        'Pengeluaran',
        'Laba Bersih',
        'Catatan',
      ]);
      for (const b of state.closingBooks) {
        aoa.push([
          b.label,
          formatDateTime(b.periodStart),
          formatDateTime(b.periodEnd),
          formatDurationLabel(b.periodStart, b.periodEnd),
          b.cutoffTime,
          b.closedBy,
          b.orderCount,
          b.voidedCount,
          b.grossSales,
          b.discountTotal,
          b.taxServiceTotal,
          b.netSales,
          b.cashSales,
          b.nonCashSales,
          b.totalHpp,
          b.expensesTotal,
          b.netProfit,
          b.notes || '',
        ]);
      }
    } else if (reportType === 'products') {
      aoa.push(['SKU', 'Produk', 'Kategori', 'Qty', 'Bruto', 'Diskon', 'Net Penjualan', 'HPP']);
      for (const r of productReport) {
        aoa.push([r.sku, r.name, r.category, r.qty, r.gross, r.discount, r.net, r.hpp]);
      }
    } else if (reportType === 'categories') {
      aoa.push(['Kategori', 'Menu Unik', 'Qty', 'Total Penjualan', 'Kontribusi %']);
      for (const r of categoryReport) {
        aoa.push([r.category, r.itemCount, r.qty, r.total, `${r.sharePct}%`]);
      }
    } else if (reportType === 'variants') {
      aoa.push(['Produk', 'Varian', 'Kategori', 'Qty', 'Total Penjualan']);
      for (const r of variantReport) {
        aoa.push([r.productName, r.variantName, r.category, r.qty, r.total]);
      }
    } else if (reportType === 'voided') {
      aoa.push(['No Order', 'Waktu', 'Meja/Tipe', 'Kasir', 'Pelanggan', 'Nilai Batal', 'Alasan']);
      for (const o of rangeVoidedOrders) {
        aoa.push([
          o.orderNumber,
          formatDateTime(o.updatedAt || o.createdAt),
          o.tableName || o.orderType,
          o.cashierName,
          o.customerName || '-',
          o.total,
          o.voidReason || '',
        ]);
      }
    } else if (reportType === 'shifts') {
      aoa.push([
        'Kasir',
        'Waktu Buka',
        'Waktu Tutup',
        'Status',
        'Modal',
        'Tunai',
        'Non-Tunai',
        'Pengeluaran',
        'Kas Sistem',
        'Kas Fisik',
        'Selisih',
      ]);
      for (const s of rangeShifts) {
        aoa.push([
          s.cashierName,
          formatDateTime(s.openedAt),
          s.closedAt ? formatDateTime(s.closedAt) : '-',
          s.status,
          s.openingCash,
          s.cashSales,
          s.nonCashSales,
          s.cashExpenses,
          s.expectedCash,
          s.actualCash ?? '',
          s.variance ?? '',
        ]);
      }
    } else {
      aoa.push([
        'Meja',
        'Area',
        'Status Sekarang',
        'Jml Order',
        'Qty Item',
        'Total Lunas',
        'Total Aktif',
        'Total Keseluruhan',
      ]);
      for (const r of tableReport.rows) {
        aoa.push([
          r.table.name,
          r.table.area,
          r.table.status,
          r.orderCount,
          r.itemQty,
          r.paidTotal,
          r.openTotal,
          r.combinedTotal,
        ]);
      }
    }

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = (aoa[0] || []).map(() => ({ wch: 18 }));
    XLSX.utils.book_append_sheet(wb, ws, 'Laporan Owner');
    XLSX.writeFile(
      wb,
      `Laporan-Owner-${reportType}-${useAllDates ? 'Semua' : `${dateFrom}_${dateTo}`}.xlsx`
    );
  };

  const reportTabs: {
    id: OwnerReportType;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'daily', label: 'Penjualan Harian', icon: BarChart3 },
    { id: 'summary', label: 'Ringkasan Penjualan', icon: FileText },
    { id: 'closing', label: 'Tutup Buku Custom', icon: BookCheck },
    { id: 'products', label: 'Per Produk', icon: Package },
    { id: 'categories', label: 'Per Kategori', icon: Layers },
    { id: 'variants', label: 'Per Varian', icon: Tag },
    { id: 'voided', label: 'Dibatalkan (Void)', icon: Ban },
    { id: 'shifts', label: 'Sesi Shift POS', icon: Clock },
    ...(tablesEnabled ? [{ id: 'tables' as const, label: 'Manajemen Meja', icon: Armchair }] : []),
  ];

  return (
    <div className="space-y-4">
      {/* Filter & Custom Date + Time Range Bar */}
      <div className="bg-white/88 rounded-2xl border border-white/85 ring-1 ring-blue-200/45 shadow-sm p-4 space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CalendarRange className="w-4 h-4 text-[#1d5bd6] shrink-0" />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900">Laporan Detail Owner</h3>
                <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 border border-blue-200 px-2 py-0.5 text-[10px] font-bold text-[#1d5bd6]">
                  Cutoff Harian: {savedCutoff}
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                Mendukung filter tanggal + jam (termasuk operasional lewat tengah malam / &gt;24 jam) serta Tutup Buku Custom.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              <span className="text-xs font-semibold text-slate-500">Dari</span>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setUseAllDates(false);
                  setDateFrom(e.target.value);
                }}
                className="rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs font-mono-num min-h-[38px]"
              />
              <input
                type="time"
                value={timeFrom}
                onChange={(e) => {
                  setUseAllDates(false);
                  setTimeFrom(e.target.value);
                }}
                className="rounded-xl border border-slate-300 px-2 py-1.5 text-xs font-mono-num min-h-[38px]"
              />
            </div>
            <div className="flex items-center gap-1">
              <span className="text-xs font-semibold text-slate-500">Sampai</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setUseAllDates(false);
                  setDateTo(e.target.value);
                }}
                className="rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs font-mono-num min-h-[38px]"
              />
              <input
                type="time"
                value={timeTo}
                onChange={(e) => {
                  setUseAllDates(false);
                  setTimeTo(e.target.value);
                }}
                className="rounded-xl border border-slate-300 px-2 py-1.5 text-xs font-mono-num min-h-[38px]"
              />
            </div>
            <button
              type="button"
              onClick={() => void handleDownloadSummaryPdf()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-3 py-2 text-xs font-bold min-h-[38px]"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>PDF Ringkasan</span>
            </button>
            <button
              type="button"
              onClick={handleExportXlsx}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-2 text-xs font-bold min-h-[38px]"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Excel (.xlsx)</span>
            </button>
          </div>
        </div>

        {/* Quick Presets */}
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'today', label: `Hari Operasional (${savedCutoff})` },
            { id: '24h', label: '24 Jam Terakhir' },
            { id: '36h', label: '36 Jam Terakhir (>24j)' },
            { id: 'overnight', label: 'Semalam & Hari Ini' },
            { id: 'yesterday', label: 'Kemarin' },
            { id: '7d', label: '7 Hari' },
            { id: '30d', label: '30 Hari' },
            { id: 'all', label: 'Semua Waktu' },
          ].map((p) => {
            const isActive = p.id === 'all' && useAllDates;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() =>
                  applyPreset(
                    p.id as
                      | 'today'
                      | '24h'
                      | '36h'
                      | 'overnight'
                      | 'yesterday'
                      | '7d'
                      | '30d'
                      | 'all'
                  )
                }
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition ${
                  isActive
                    ? 'bg-blue-50 text-[#1d5bd6] border-[#1d5bd6]'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-slate-300'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        {/* Sub-Report Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pt-1 pb-0.5 pos-scroll border-t border-slate-100">
          {reportTabs.map((t) => {
            const Icon = t.icon;
            const active = reportType === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setReportType(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition min-h-[38px] border ${
                  active
                    ? 'bg-[#1d5bd6] text-white border-[#1d5bd6]'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-[#1d5bd6]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 0. RINGKASAN PENJUALAN (SESUAI FORMAT RESMI, TANPA TIP, DETAIL / RINGKAS) */}
      {reportType === 'summary' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white/88 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-600">Tampilan Laporan:</span>
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-xl">
                <button
                  type="button"
                  onClick={() => setSummaryMode('detail')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    summaryMode === 'detail'
                      ? 'bg-[#1d5bd6] text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Detail
                </button>
                <button
                  type="button"
                  onClick={() => setSummaryMode('ringkas')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    summaryMode === 'ringkas'
                      ? 'bg-[#1d5bd6] text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Ringkas
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleDownloadSummaryPdf()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-white hover:border-[#1d5bd6] px-3.5 py-2 text-xs font-bold text-slate-700 min-h-[38px]"
              >
                <FileText className="w-4 h-4 text-[#1d5bd6]" />
                <span>Download PDF</span>
              </button>
              <button
                type="button"
                disabled={printingSummary}
                onClick={async () => {
                  setPrintingSummary(true);
                  try {
                    const paperSize = mainSlot.paperSize || '58mm';
                    const bytes = buildEscPosSalesSummary(
                      salesSummaryData,
                      state.settings,
                      summaryMode,
                      paperSize,
                      {
                        ...bt.prefs,
                        paperSize,
                        autoCut: mainSlot.autoCut !== false,
                        autoDisconnectAfterPrint: Boolean(mainSlot.disconnectAfterPrint),
                      }
                    );
                    const res = await dispatchBytesToSlot(mainSlot, bytes, 'Laporan Penjualan');
                    notify(res.message, res.ok ? 'success' : res.noPrinterConnected ? 'info' : 'error');
                    if (!res.ok && !res.noPrinterConnected) {
                      triggerPrinterAlert(res.message);
                    }
                  } finally {
                    setPrintingSummary(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-3.5 py-2 text-xs font-bold text-white min-h-[38px] disabled:opacity-60"
              >
                {printingSummary ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Printer className="w-4 h-4" />
                )}
                <span>{printingSummary ? 'Mencetak...' : 'Cetak Laporan'}</span>
              </button>
            </div>
          </div>

          {/* KPI Cards (Sama dengan Ringkasan Penjualan Kasir) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4">
              <p className="text-xs font-semibold text-slate-500">Omzet Bersih (Net Sales)</p>
              <p className="text-xl font-extrabold font-mono-num text-[#1d5bd6] mt-1">
                {formatRupiah(summaryKpis.netSales)}
              </p>
              <p className="text-[11px] text-slate-500 mt-1 font-mono-num">
                {salesSummaryData.jumlahInvoices} transaksi lunas ·{' '}
                {salesSummaryData.voidJumlahInvoices} batal
              </p>
            </div>

            <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4">
              <p className="text-xs font-semibold text-slate-500">Penjualan Kotor &amp; Diskon</p>
              <p className="text-xl font-extrabold font-mono-num text-slate-900 mt-1">
                {formatRupiah(summaryKpis.grossSales)}
              </p>
              <p className="text-[11px] text-slate-500 mt-1 font-mono-num">
                Diskon {formatRupiah(summaryKpis.totalDiscount)} · Tax/Svc{' '}
                {formatRupiah(summaryKpis.totalTaxService)}
              </p>
            </div>

            <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4">
              <p className="text-xs font-semibold text-slate-500">Estimasi Laba Kotor</p>
              <p className="text-xl font-extrabold font-mono-num text-emerald-700 mt-1">
                {formatRupiah(summaryKpis.grossProfit)}
              </p>
              <p className="text-[11px] text-slate-500 mt-1 font-mono-num">
                HPP {formatRupiah(summaryKpis.totalHpp)} · Avg {formatRupiah(summaryKpis.avgOrder)}
              </p>
            </div>

            <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4">
              <p className="text-xs font-semibold text-slate-500">Laba Bersih Operasional</p>
              <p
                className={`text-xl font-extrabold font-mono-num mt-1 ${
                  summaryKpis.netProfit >= 0 ? 'text-slate-900' : 'text-red-600'
                }`}
              >
                {formatRupiah(summaryKpis.netProfit)}
              </p>
              <p className="text-[11px] text-slate-500 mt-1 font-mono-num">
                Biaya/Pengeluaran {formatRupiah(summaryKpis.totalExpenses)}
              </p>
            </div>
          </div>

          <SalesSummarySheet data={salesSummaryData} mode={summaryMode} />
        </div>
      )}

      {/* 1. PENJUALAN HARIAN */}
      {reportType === 'daily' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4">
              <p className="text-xs font-semibold text-slate-500">Total Penjualan Bersih</p>
              <p className="text-lg font-extrabold font-mono-num text-[#1d5bd6] mt-1">
                {formatRupiah(dailyReport.totalNet)}
              </p>
            </div>
            <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4">
              <p className="text-xs font-semibold text-slate-500">Jumlah Transaksi Lunas</p>
              <p className="text-lg font-extrabold font-mono-num text-slate-900 mt-1">
                {dailyReport.totalCount} order
              </p>
            </div>
            <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4">
              <p className="text-xs font-semibold text-slate-500">Total Diskon Diberikan</p>
              <p className="text-lg font-extrabold font-mono-num text-amber-600 mt-1">
                {formatRupiah(dailyReport.totalDiscount)}
              </p>
            </div>
            <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4">
              <p className="text-xs font-semibold text-slate-500">Rata-Rata Nilai Order</p>
              <p className="text-lg font-extrabold font-mono-num text-emerald-700 mt-1">
                {formatRupiah(dailyReport.avgOrder)}
              </p>
            </div>
          </div>

          <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm overflow-hidden">
            {dailyReport.rows.length === 0 ? (
              <p className="p-8 text-center text-xs text-slate-500">
                Tidak ada transaksi lunas pada rentang waktu yang dipilih.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-blue-50/60 border-b border-blue-200/60 text-xs font-semibold text-slate-500">
                      <th className="py-3 px-4">
                        Hari Operasional {savedCutoff !== '00:00' ? `(Mulai ${savedCutoff})` : ''}
                      </th>
                      <th className="py-3 px-4 text-right">Order</th>
                      <th className="py-3 px-4 text-right">Subtotal</th>
                      <th className="py-3 px-4 text-right">Diskon</th>
                      <th className="py-3 px-4 text-right">Pajak &amp; Service</th>
                      <th className="py-3 px-4 text-right">Omzet Bersih</th>
                      <th className="py-3 px-4 w-36">Grafik</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-100/70 text-xs sm:text-sm">
                    {dailyReport.rows.map((r) => {
                      const pct = Math.max(4, Math.round((r.total / dailyReport.maxTotal) * 100));
                      return (
                        <tr key={r.dateKey} className="hover:bg-white/75 transition-colors">
                          <td className="py-3 px-4 font-mono-num font-bold text-slate-900">
                            {r.label}
                          </td>
                          <td className="py-3 px-4 text-right font-mono-num">{r.count}</td>
                          <td className="py-3 px-4 text-right font-mono-num">
                            {formatRupiah(r.subtotal)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono-num text-amber-600">
                            {r.discount > 0 ? `-${formatRupiah(r.discount)}` : '-'}
                          </td>
                          <td className="py-3 px-4 text-right font-mono-num">
                            {formatRupiah(r.taxService)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono-num font-bold text-[#1d5bd6]">
                            {formatRupiah(r.total)}
                          </td>
                          <td className="py-3 px-4">
                            <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[#1d5bd6]"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {state.closingBooks.length > rowVisibleLimit && (
                  <div className="px-4 py-3 border-t border-blue-200/50 bg-blue-50/40 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-slate-500">
                      Menampilkan {Math.min(rowVisibleLimit, state.closingBooks.length)} dari{' '}
                      {state.closingBooks.length} tutup buku
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setRowVisibleLimit((n) => n + 80)}
                        className="rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-3 py-1.5 font-bold"
                      >
                        Muat +80 Baris Lagi
                      </button>
                      <button
                        type="button"
                        onClick={() => setRowVisibleLimit(state.closingBooks.length)}
                        className="rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-slate-700 px-3 py-1.5 font-semibold"
                      >
                        Tampilkan Semua
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 1B. TUTUP BUKU CUSTOM (OPERASIONAL 24 JAM / >24 JAM) */}
      {reportType === 'closing' && (
        <div className="space-y-4">
          {/* Jam Cutoff Harian Setting */}
          <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#1d5bd6]" />
                <h4 className="text-sm font-bold text-slate-900">
                  Jam Tutup Buku Harian (Cutoff Operasional)
                </h4>
              </div>
              <p className="text-xs text-slate-500 max-w-2xl">
                Cocok untuk usaha yang buka lewat tengah malam atau 24 jam. Misalnya jam tutup buku{' '}
                <strong>05:00</strong>, maka transaksi jam 00:00–04:59 pagi otomatis tetap dihitung ke buku hari sebelumnya.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {['00:00', '02:00', '04:00', '05:00', '06:00'].map((presetTime) => (
                <button
                  key={presetTime}
                  type="button"
                  onClick={() => setCutoffDraft(presetTime)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-mono-num font-bold border transition ${
                    cutoffDraft === presetTime
                      ? 'bg-[#1d5bd6] text-white border-[#1d5bd6]'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-[#1d5bd6]'
                  }`}
                >
                  {presetTime}
                </button>
              ))}
              <input
                type="time"
                value={cutoffDraft}
                onChange={(e) => setCutoffDraft(e.target.value)}
                className="rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs font-mono-num min-h-[38px]"
              />
              <button
                type="button"
                onClick={handleSaveCutoffSetting}
                className="rounded-xl bg-slate-900 hover:bg-slate-800 text-white px-3.5 py-2 text-xs font-bold min-h-[38px]"
              >
                Simpan Jam Cutoff
              </button>
            </div>
          </div>

          {/* Form Tutup Buku Custom Rentang Jam Bebas (>24 Jam didukung) */}
          <form
            onSubmit={handleSaveClosingBook}
            className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4 sm:p-5 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  Buat Tutup Buku Custom (Dukung &lt; 24 Jam hingga &gt; 24 Jam)
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Tentukan jam buka buku dan jam tutup buku secara bebas untuk mengunci laporan harian atau shift panjang.
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold font-mono-num self-start ${
                  closingPreview.durationHours > 24
                    ? 'bg-amber-50 text-amber-800 border border-amber-200'
                    : 'bg-blue-50 text-[#1d5bd6] border border-blue-200'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Durasi: {closingPreview.durationLabel}</span>
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama / Label Tutup Buku
                </label>
                <input
                  type="text"
                  required
                  value={closingLabel}
                  onChange={(e) => setClosingLabel(e.target.value)}
                  placeholder="Contoh: Tutup Buku Operasional 30 Jam"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium min-h-[40px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Waktu Buka Buku
                </label>
                <input
                  type="datetime-local"
                  required
                  value={closingStart}
                  onChange={(e) => setClosingStart(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono-num min-h-[40px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Waktu Tutup Buku
                </label>
                <input
                  type="datetime-local"
                  required
                  value={closingEnd}
                  onChange={(e) => setClosingEnd(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono-num min-h-[40px]"
                />
              </div>
            </div>

            {/* Quick Duration Helpers (>24h friendly) */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-500 mr-1">Shortcut Durasi:</span>
              <button
                type="button"
                onClick={handleContinueFromLastClosing}
                className="px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50 text-[#1d5bd6] text-[11px] font-bold hover:bg-blue-100"
              >
                Dari Tutup Buku Terakhir → Sekarang
              </button>
              {[12, 24, 30, 36, 48].map((hrs) => (
                <button
                  key={hrs}
                  type="button"
                  onClick={() => setClosingSpanHours(hrs)}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 text-[11px] font-bold hover:border-[#1d5bd6]"
                >
                  +{hrs} Jam
                </button>
              ))}
            </div>

            {/* Live Closing Preview Metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
              <div className="rounded-xl bg-blue-50/70 border border-blue-200 p-3">
                <p className="text-[11px] font-semibold text-slate-600">Omzet Bersih Periode</p>
                <p className="text-base font-extrabold font-mono-num text-[#1d5bd6] mt-0.5">
                  {formatRupiah(closingPreview.netSales)}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {closingPreview.orderCount} lunas · {closingPreview.voidedCount} batal
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                <p className="text-[11px] font-semibold text-slate-600">Tunai vs Non-Tunai</p>
                <p className="text-xs font-bold font-mono-num text-emerald-700 mt-1">
                  Tunai: {formatRupiah(closingPreview.cashSales)}
                </p>
                <p className="text-xs font-bold font-mono-num text-slate-700">
                  Non-Tunai: {formatRupiah(closingPreview.nonCashSales)}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                <p className="text-[11px] font-semibold text-slate-600">Diskon, Pajak &amp; Keluar</p>
                <p className="text-xs font-mono-num text-amber-700 mt-1">
                  Diskon: -{formatRupiah(closingPreview.discountTotal)}
                </p>
                <p className="text-xs font-mono-num text-red-600">
                  Keluar: -{formatRupiah(closingPreview.expensesTotal)}
                </p>
              </div>
              <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3">
                <p className="text-[11px] font-semibold text-slate-600">Estimasi Laba Bersih</p>
                <p
                  className={`text-base font-extrabold font-mono-num mt-0.5 ${
                    closingPreview.netProfit >= 0 ? 'text-emerald-700' : 'text-red-600'
                  }`}
                >
                  {formatRupiah(closingPreview.netProfit)}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5 font-mono-num">
                  HPP: {formatRupiah(closingPreview.totalHpp)}
                </p>
              </div>
            </div>

            {closingPreview.methodBreakdown.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                <span className="font-semibold text-slate-600">Rincian Metode Bayar:</span>
                {closingPreview.methodBreakdown.map(([method, amt]) => (
                  <span
                    key={method}
                    className="inline-flex items-center gap-1 rounded-md bg-white border border-slate-200 px-2 py-0.5 font-mono-num text-[11px] font-bold text-slate-800"
                  >
                    <span>{method}:</span>
                    <span className="text-[#1d5bd6]">{formatRupiah(amt)}</span>
                  </span>
                ))}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <input
                type="text"
                value={closingNotes}
                onChange={(e) => setClosingNotes(e.target.value)}
                placeholder="Catatan tutup buku (opsional, misal: shift malam lembur weekend)..."
                className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs min-h-[42px]"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-4 py-2.5 text-xs font-bold min-h-[42px] shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Simpan Tutup Buku</span>
              </button>
            </div>
          </form>

          {/* Riwayat Tutup Buku Tersimpan */}
          <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b border-blue-200/60 bg-blue-50/75 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BookCheck className="w-4 h-4 text-[#1d5bd6]" />
                <h4 className="text-xs sm:text-sm font-bold text-slate-900">
                  Riwayat Tutup Buku Custom ({state.closingBooks.length})
                </h4>
              </div>
            </div>

            {state.closingBooks.length === 0 ? (
              <p className="p-8 text-center text-xs text-slate-500">
                Belum ada arsip tutup buku custom. Atur rentang waktu di atas lalu klik Simpan Tutup Buku.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-blue-50/75 border-b border-blue-200/60 text-xs font-semibold text-slate-500">
                      <th className="py-3 px-4">Label &amp; Periode</th>
                      <th className="py-3 px-4 text-right">Order</th>
                      <th className="py-3 px-4 text-right">Tunai</th>
                      <th className="py-3 px-4 text-right">Non-Tunai</th>
                      <th className="py-3 px-4 text-right">Pengeluaran</th>
                      <th className="py-3 px-4 text-right">Omzet Bersih</th>
                      <th className="py-3 px-4 text-right">Laba Bersih</th>
                      <th className="py-3 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-100/70 text-xs">
                    {state.closingBooks.slice(0, rowVisibleLimit).map((book) => (
                      <tr key={book.id} className="hover:bg-white/55 transition">
                        <td className="py-3 px-4">
                          <p className="font-bold text-slate-900">{book.label}</p>
                          <p className="text-[11px] text-slate-500 font-mono-num">
                            {formatDateTime(book.periodStart)} s/d {formatDateTime(book.periodEnd)} ·{' '}
                            <span className="font-bold text-[#1d5bd6]">
                              {formatDurationLabel(book.periodStart, book.periodEnd)}
                            </span>
                          </p>
                          {book.notes && (
                            <p className="text-[11px] text-slate-500 mt-0.5 italic">
                              {book.notes}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num">
                          <p className="font-bold text-slate-800">{book.orderCount} lunas</p>
                          {book.voidedCount > 0 && (
                            <p className="text-[11px] text-red-600">{book.voidedCount} batal</p>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num text-emerald-700 font-semibold">
                          {formatRupiah(book.cashSales)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num text-slate-700 font-semibold">
                          {formatRupiah(book.nonCashSales)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num text-red-600">
                          {formatRupiah(book.expensesTotal)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num font-bold text-[#1d5bd6]">
                          {formatRupiah(book.netSales)}
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono-num font-bold ${
                            book.netProfit >= 0 ? 'text-emerald-700' : 'text-red-600'
                          }`}
                        >
                          {formatRupiah(book.netProfit)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleExportSingleClosingXlsx(book)}
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:border-[#1d5bd6] hover:text-[#1d5bd6]"
                              title="Download Excel (.xlsx) Tutup Buku"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteClosingBook(book.id)}
                              className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50"
                              title="Hapus Riwayat Tutup Buku"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. PENJUALAN PER PRODUK */}
      {reportType === 'products' && (
        <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm overflow-hidden">
          {productReport.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-500">
              Belum ada penjualan produk pada rentang ini.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-blue-50/75 border-b border-blue-200/60 text-xs font-semibold text-slate-500">
                    <th className="py-3 px-4">SKU</th>
                    <th className="py-3 px-4">Nama Produk</th>
                    <th className="py-3 px-4">Kategori</th>
                    <th className="py-3 px-4 text-right">Qty Terjual</th>
                    <th className="py-3 px-4 text-right">Bruto</th>
                    <th className="py-3 px-4 text-right">Diskon</th>
                    <th className="py-3 px-4 text-right">Net Penjualan</th>
                    <th className="py-3 px-4 text-right">Est. Laba</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-100/70 text-xs sm:text-sm">
                  {productReport.slice(0, rowVisibleLimit).map((p) => {
                    const margin = p.net - p.hpp;
                    return (
                      <tr key={p.key} className="hover:bg-white/55 transition">
                        <td className="py-3 px-4 font-mono-num text-slate-500">{p.sku}</td>
                        <td className="py-3 px-4 font-bold text-slate-900">{p.name}</td>
                        <td className="py-3 px-4 text-slate-600">{p.category}</td>
                        <td className="py-3 px-4 text-right font-mono-num font-bold">{p.qty}</td>
                        <td className="py-3 px-4 text-right font-mono-num">
                          {formatRupiah(p.gross)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num text-amber-600">
                          {p.discount > 0 ? `-${formatRupiah(p.discount)}` : '-'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num font-bold text-[#1d5bd6]">
                          {formatRupiah(p.net)}
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono-num font-bold ${
                            margin >= 0 ? 'text-emerald-700' : 'text-red-600'
                          }`}
                        >
                          {formatRupiah(margin)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {productReport.length > rowVisibleLimit && (
                <div className="px-4 py-3 border-t border-blue-200/50 bg-blue-50/40 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-500">
                    Menampilkan {Math.min(rowVisibleLimit, productReport.length)} dari{' '}
                    {productReport.length} produk
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setRowVisibleLimit((n) => n + 80)}
                      className="rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-3 py-1.5 font-bold"
                    >
                      Muat +80 Baris Lagi
                    </button>
                    <button
                      type="button"
                      onClick={() => setRowVisibleLimit(productReport.length)}
                      className="rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-slate-700 px-3 py-1.5 font-semibold"
                    >
                      Tampilkan Semua
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 3. PENJUALAN PER KATEGORI */}
      {reportType === 'categories' && (
        <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm overflow-hidden">
          {categoryReport.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-500">
              Belum ada penjualan kategori pada rentang ini.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-blue-50/75 border-b border-blue-200/60 text-xs font-semibold text-slate-500">
                    <th className="py-3 px-4">Kategori Menu</th>
                    <th className="py-3 px-4 text-right">Menu Terjual</th>
                    <th className="py-3 px-4 text-right">Qty</th>
                    <th className="py-3 px-4 text-right">Total Penjualan</th>
                    <th className="py-3 px-4 w-48">Kontribusi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-100/70 text-xs sm:text-sm">
                  {categoryReport.map((c) => (
                    <tr key={c.category} className="hover:bg-white/55 transition">
                      <td className="py-3 px-4 font-bold text-slate-900">{c.category}</td>
                      <td className="py-3 px-4 text-right font-mono-num">{c.itemCount} menu</td>
                      <td className="py-3 px-4 text-right font-mono-num font-bold">{c.qty}</td>
                      <td className="py-3 px-4 text-right font-mono-num font-bold text-[#1d5bd6]">
                        {formatRupiah(c.total)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-2.5 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-emerald-600"
                              style={{ width: `${c.sharePct}%` }}
                            />
                          </div>
                          <span className="font-mono-num text-xs font-bold text-slate-700 w-9 text-right">
                            {c.sharePct}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {variantReport.length > rowVisibleLimit && (
                <div className="px-4 py-3 border-t border-blue-200/50 bg-blue-50/40 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-500">
                    Menampilkan {Math.min(rowVisibleLimit, variantReport.length)} dari{' '}
                    {variantReport.length} varian
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setRowVisibleLimit((n) => n + 80)}
                      className="rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-3 py-1.5 font-bold"
                    >
                      Muat +80 Baris Lagi
                    </button>
                    <button
                      type="button"
                      onClick={() => setRowVisibleLimit(variantReport.length)}
                      className="rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-slate-700 px-3 py-1.5 font-semibold"
                    >
                      Tampilkan Semua
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 4. PENJUALAN PER VARIAN PRODUK */}
      {reportType === 'variants' && (
        <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm overflow-hidden">
          {variantReport.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-500">
              Belum ada data penjualan varian pada rentang ini.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-blue-50/75 border-b border-blue-200/60 text-xs font-semibold text-slate-500">
                    <th className="py-3 px-4">Produk</th>
                    <th className="py-3 px-4">Varian</th>
                    <th className="py-3 px-4">Kategori</th>
                    <th className="py-3 px-4 text-right">Qty Terjual</th>
                    <th className="py-3 px-4 text-right">Total Penjualan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-100/70 text-xs sm:text-sm">
                  {variantReport.slice(0, rowVisibleLimit).map((v) => (
                    <tr key={v.key} className="hover:bg-white/55 transition">
                      <td className="py-3 px-4 font-bold text-slate-900">{v.productName}</td>
                      <td className="py-3 px-4">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-blue-50 text-[#1d5bd6] text-xs font-semibold">
                          {v.variantName}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-600">{v.category}</td>
                      <td className="py-3 px-4 text-right font-mono-num font-bold">{v.qty}</td>
                      <td className="py-3 px-4 text-right font-mono-num font-bold text-[#1d5bd6]">
                        {formatRupiah(v.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {rangeVoidedOrders.length > rowVisibleLimit && (
                <div className="px-4 py-3 border-t border-blue-200/50 bg-blue-50/40 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-500">
                    Menampilkan {Math.min(rowVisibleLimit, rangeVoidedOrders.length)} dari{' '}
                    {rangeVoidedOrders.length} transaksi batal
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setRowVisibleLimit((n) => n + 80)}
                      className="rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-3 py-1.5 font-bold"
                    >
                      Muat +80 Baris Lagi
                    </button>
                    <button
                      type="button"
                      onClick={() => setRowVisibleLimit(rangeVoidedOrders.length)}
                      className="rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-slate-700 px-3 py-1.5 font-semibold"
                    >
                      Tampilkan Semua
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 5. PENJUALAN YANG DIBATALKAN */}
      {reportType === 'voided' && (
        <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm overflow-hidden">
          {rangeVoidedOrders.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-500">
              Tidak ada transaksi yang dibatalkan (void) pada rentang waktu ini.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-blue-50/75 border-b border-blue-200/60 text-xs font-semibold text-slate-500">
                    <th className="py-3 px-4">No. Order &amp; Waktu</th>
                    <th className="py-3 px-4">Pelanggan / Meja</th>
                    <th className="py-3 px-4">Kasir</th>
                    <th className="py-3 px-4">Menu Dibatalkan</th>
                    <th className="py-3 px-4">Alasan Pembatalan</th>
                    <th className="py-3 px-4 text-right">Nilai Batal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-100/70 text-xs sm:text-sm">
                  {rangeVoidedOrders.slice(0, rowVisibleLimit).map((o) => (
                    <tr key={o.id} className="hover:bg-red-50/40">
                      <td className="py-3 px-4">
                        <p className="font-mono-num font-bold text-slate-900">{o.orderNumber}</p>
                        <p className="text-[11px] text-slate-500 font-mono-num">
                          {formatDateTime(o.updatedAt || o.createdAt)}
                        </p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-800">{o.customerName}</p>
                        <p className="text-[11px] text-slate-500">
                          {o.orderType}
                          {o.tableName ? ` · ${o.tableName}` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-slate-700">{o.cashierName}</td>
                      <td className="py-3 px-4 text-xs text-slate-600 max-w-xs">
                        {o.items
                          .map(
                            (it) =>
                              `${it.qty}x ${it.name}${it.variantName ? ` (${it.variantName})` : ''}`
                          )
                          .join(', ')}
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold text-red-600">
                        {o.voidReason || '-'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num font-bold text-red-600">
                        {formatRupiah(o.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {rangeShifts.length > rowVisibleLimit && (
                <div className="px-4 py-3 border-t border-blue-200/50 bg-blue-50/40 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-500">
                    Menampilkan {Math.min(rowVisibleLimit, rangeShifts.length)} dari{' '}
                    {rangeShifts.length} sesi shift
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setRowVisibleLimit((n) => n + 80)}
                      className="rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-3 py-1.5 font-bold"
                    >
                      Muat +80 Baris Lagi
                    </button>
                    <button
                      type="button"
                      onClick={() => setRowVisibleLimit(rangeShifts.length)}
                      className="rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-slate-700 px-3 py-1.5 font-semibold"
                    >
                      Tampilkan Semua
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 6. SESI SHIFT POS (MASTER-DETAIL RINGKASAN SHIFT) */}
      {reportType === 'shifts' && (
        <div className="flex flex-col lg:flex-row gap-4 items-start">
          <div className="w-full lg:w-[340px] xl:w-[370px] shrink-0 bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b border-blue-100/80 bg-blue-50/40 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800">Daftar Sesi Shift</span>
              <span className="text-[11px] font-mono-num text-slate-500">
                {rangeShifts.length} sesi
              </span>
            </div>
            <div className="max-h-[420px] lg:max-h-[calc(100vh-240px)] overflow-y-auto pos-scroll p-2.5 space-y-2">
              {rangeShifts.length === 0 ? (
                <p className="p-8 text-center text-xs text-slate-500">
                  Belum ada sesi shift POS pada rentang waktu ini.
                </p>
              ) : (
                rangeShifts.map((s) => {
                  const active = selectedBoShift?.id === s.id;
                  const varVal = s.variance ?? 0;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSelectedShiftId(s.id)}
                      className={`w-full text-left rounded-xl border p-3 transition-all ${
                        active
                          ? 'border-[#1d5bd6] ring-1 ring-[#1d5bd6]/35 bg-blue-50/45 shadow-xs'
                          : 'border-slate-200/90 bg-white hover:border-blue-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="font-bold text-xs sm:text-sm text-slate-900 truncate">
                            {s.cashierName}
                          </span>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                            s.status === 'open'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {s.status === 'open' ? 'Sedang Aktif' : 'Ditutup'}
                        </span>
                      </div>
                      <p className="text-[11px] font-mono-num text-slate-500 mt-1">
                        {formatDateTime(s.openedAt)}
                        {s.closedAt ? ` → ${formatDateTime(s.closedAt)}` : ''}
                      </p>
                      <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                        <span className="text-slate-500 font-mono-num">
                          Tunai {formatRupiah(s.cashSales)} · Non {formatRupiah(s.nonCashSales)}
                        </span>
                        <span
                          className={`font-mono-num font-bold ${
                            s.variance === undefined
                              ? 'text-slate-500'
                              : varVal < 0
                              ? 'text-red-600'
                              : 'text-emerald-700'
                          }`}
                        >
                          {s.variance !== undefined
                            ? varVal > 0
                              ? `+${formatRupiah(varVal)}`
                              : formatRupiah(varVal)
                            : 'Aktif'}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div className="flex-1 min-w-0 w-full">
            {selectedBoShift && selectedBoShiftData ? (
              <ShiftDetailPanel
                shift={selectedBoShift}
                shiftData={selectedBoShiftData}
                mode={shiftMode}
                onModeChange={setShiftMode}
                onExportExcel={() => {
                  void exportShiftReportXlsx({
                    shift: selectedBoShift,
                    shiftData: selectedBoShiftData,
                    outletName: state.settings.outletName,
                    mode: shiftMode,
                  }).then(() => notify('Laporan shift (.xlsx) berhasil diunduh.', 'success'));
                }}
                onPrintShift={() =>
                  setInspectShift({ shift: selectedBoShift, initialTab: 'print' })
                }
              />
            ) : (
              <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-12 text-center">
                <Clock className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                <p className="text-sm font-bold text-slate-700">
                  Belum ada sesi shift POS pada rentang waktu ini.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 7. MANAJEMEN MEJA (STATUS LIVE & RIWAYAT PESANAN PER MEJA) */}
      {tablesEnabled && reportType === 'tables' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4">
              <p className="text-xs font-semibold text-slate-500">Meja Terisi Saat Ini</p>
              <p className="text-lg font-extrabold font-mono-num text-rose-600 mt-1">
                {tableReport.occupiedCount} / {tableReport.rows.length} Meja
              </p>
            </div>
            <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4">
              <p className="text-xs font-semibold text-slate-500">Total Omzet Meja (Periode)</p>
              <p className="text-lg font-extrabold font-mono-num text-[#1d5bd6] mt-1">
                {formatRupiah(tableReport.totalTurnover)}
              </p>
            </div>
            <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4 flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-slate-500">Filter Detail Meja</p>
                <p className="text-[11px] text-slate-400">Klik meja atau pilih di bawah</p>
              </div>
              <select
                value={selectedTableId}
                onChange={(e) => setSelectedTableId(e.target.value)}
                className="rounded-xl border border-blue-200/70 bg-white/75 px-2.5 py-1.5 text-xs font-semibold min-h-[38px]"
              >
                <option value="all">Semua Meja</option>
                {state.tables.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.area})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Grid Status & Total per Meja */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {tableReport.rows.map((r) => {
              const isOccupied = r.table.status !== 'available' || Boolean(r.activeOrder);
              const isSelected = selectedTableId === r.table.id;
              return (
                <button
                  key={r.table.id}
                  type="button"
                  onClick={() =>
                    setSelectedTableId((prev) => (prev === r.table.id ? 'all' : r.table.id))
                  }
                  className={`text-left rounded-2xl border p-3.5 transition ${
                    isSelected
                      ? 'border-[#1d5bd6] ring-2 ring-[#1d5bd6]/20 bg-blue-50/75'
                      : isOccupied
                      ? 'border-rose-300/80 bg-rose-50/85 hover:border-rose-400'
                      : 'border-white/85 ring-1 ring-blue-200/40 bg-white/80 hover:bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm text-slate-900">{r.table.name}</span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                        isOccupied
                          ? 'bg-rose-600 text-white'
                          : 'bg-white text-slate-600 border border-blue-200/50'
                      }`}
                    >
                      {isOccupied ? 'Terisi' : 'Kosong'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {r.table.area} · Kap. {r.table.capacity}
                  </p>

                  {r.activeOrder && (
                    <div className="mt-2 rounded-lg bg-white/90 border border-rose-200 px-2 py-1.5 text-[11px]">
                      <p className="font-bold text-rose-700 truncate">
                        Aktif: {r.activeOrder.customerName}
                      </p>
                      <p className="font-mono-num font-bold text-slate-900">
                        {formatRupiah(r.activeOrder.total)} ({r.activeOrder.items.length} menu)
                      </p>
                    </div>
                  )}

                  <div className="mt-2.5 pt-2 border-t border-blue-100/70 flex items-center justify-between text-[11px]">
                    <span className="text-slate-500">
                      {r.orderCount} order · {r.itemQty} item
                    </span>
                    <span className="font-mono-num font-bold text-[#1d5bd6]">
                      {formatRupiah(r.combinedTotal)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Detail Pesanan Meja */}
          <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b border-blue-200/60 bg-blue-50/75 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-[#1d5bd6]" />
                <h4 className="text-xs sm:text-sm font-bold text-slate-900">
                  Rincian Menu &amp; Total Order di{' '}
                  {selectedTableId === 'all'
                    ? 'Semua Meja'
                    : state.tables.find((t) => t.id === selectedTableId)?.name}
                </h4>
              </div>
              <span className="text-xs font-mono-num font-bold text-slate-600">
                {tableReport.filteredOrders.length} order
              </span>
            </div>

            {tableReport.filteredOrders.length === 0 ? (
              <p className="p-8 text-center text-xs text-slate-500">
                Belum ada order meja pada rentang waktu yang dipilih. Coba pilih preset &quot;Semalam &amp; Hari Ini&quot; atau &quot;Semua Waktu&quot;.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {tableReport.filteredOrders.slice(0, rowVisibleLimit).map((ord) => (
                  <div
                    key={ord.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                  >
                    <div className="space-y-1 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono-num font-bold text-sm text-slate-900">
                          {ord.tableName || 'Dine In'}
                        </span>
                        <span className="font-mono-num text-xs font-semibold text-[#1d5bd6]">
                          {ord.orderNumber}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                            ord.status === 'paid'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {ord.status === 'paid' ? 'Lunas' : 'Aktif / Belum Bayar'}
                        </span>
                        <span className="text-[11px] text-slate-500 font-mono-num">
                          {formatDateTime(ord.paidAt || ord.createdAt)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600">
                        Pelanggan:{' '}
                        <span className="font-semibold text-slate-800">
                          {ord.customerName?.trim() || '-'}
                        </span>{' '}
                        ({ord.guestCount}) · Kasir: {ord.cashierName}
                      </p>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {ord.items.map((it) => (
                          <span
                            key={it.lineId}
                            className="inline-flex items-center px-2 py-1 rounded-lg bg-slate-100 text-[11px] text-slate-700"
                          >
                            <span className="font-bold font-mono-num mr-1">{it.qty}x</span>
                            {it.name}
                            {it.variantName ? ` (${it.variantName})` : ''}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="text-left sm:text-right shrink-0">
                      <p className="text-sm font-extrabold font-mono-num text-slate-900">
                        {formatRupiah(ord.total)}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {ord.paymentMethod || 'Menunggu Bayar'}
                      </p>
                    </div>
                  </div>
                ))}
                {tableReport.filteredOrders.length > rowVisibleLimit && (
                  <div className="px-4 py-3 bg-blue-50/40 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-slate-500">
                      Menampilkan {Math.min(rowVisibleLimit, tableReport.filteredOrders.length)} dari{' '}
                      {tableReport.filteredOrders.length} order meja
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setRowVisibleLimit((n) => n + 80)}
                        className="rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-3 py-1.5 font-bold"
                      >
                        Muat +80 Baris Lagi
                      </button>
                      <button
                        type="button"
                        onClick={() => setRowVisibleLimit(tableReport.filteredOrders.length)}
                        className="rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-slate-700 px-3 py-1.5 font-semibold"
                      >
                        Tampilkan Semua
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {inspectShift && (
        <ShiftReportModal
          shift={inspectShift.shift}
          initialTab={inspectShift.initialTab}
          onClose={() => setInspectShift(null)}
        />
      )}
    </div>
  );
};
