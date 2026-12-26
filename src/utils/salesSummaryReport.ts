import { Expense, Order, PriceCategory, Product } from '../types/pos';
import { formatRupiah } from './format';
import { resolvePriceCategoryForOrderType } from './pricing';

export type SalesSummaryMode = 'detail' | 'ringkas';

export interface SalesSummaryTypeRow {
  label: string;
  count: number;
  total: number;
}

export interface SalesSummaryPaymentRow {
  method: string;
  count: number;
  amount: number;
}

export interface SalesSummaryProductRow {
  name: string;
  priceTier: string;
  qty: number;
  gross: number;
}

export interface SalesSummaryCategoryGroup {
  category: string;
  totalQty: number;
  totalGross: number;
  items: SalesSummaryProductRow[];
}

export interface SalesSummaryReportData {
  outletName: string;
  startDateStr: string;
  endDateStr: string;
  periodLabel: string;
  fileDateTag: string;

  // Section 1: Ringkasan Keuangan (tanpa Tip)
  totalPenjualan: number;
  totalDiskon: number;
  totalBiayaLayanan: number;
  totalPajak: number;
  totalPembulatan: number;
  totalAkhir: number;

  // Section 2: Invoices
  jumlahInvoices: number;
  rataRataTagihanPerInv: number;

  // Section 3: Ringkasan Pembatalan
  voidJumlahInvoices: number;
  voidJumlahItemQty: number;
  voidJumlahItemNominal: number;
  voidTotal: number;

  // Section 4: Ringkasan Berdasarkan Tipe Penjualan
  salesByType: SalesSummaryTypeRow[];
  salesByTypeTotal: number;

  // Section 5: Ringkasan Berdasarkan Tamu
  totalTamu: number;
  rataRataOrangPerHari: number;
  rataRataPenjualanPerOrang: number;

  // Section 6: Ringkasan Berdasarkan Pembayaran
  paymentRows: SalesSummaryPaymentRow[];
  totalPaymentAmount: number;

  // Section 7: Ringkasan Berdasarkan Produk (Gross)
  productGroups: SalesSummaryCategoryGroup[];
  totalProductQty: number;
  totalProductGross: number;

  // Extra info for Excel profit tracking
  totalHpp: number;
  totalExpenses: number;
}

function formatDmy(yyyyMmDd: string): string {
  const parts = yyyyMmDd.split('-');
  if (parts.length !== 3) return yyyyMmDd;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatCompactDmy(yyyyMmDd: string): string {
  const parts = yyyyMmDd.split('-');
  if (parts.length !== 3) return yyyyMmDd.replace(/[^0-9]/g, '');
  return `${parts[2]}${parts[1]}${parts[0].slice(-2)}`;
}

export function buildSalesSummaryReport(params: {
  outletName: string;
  startDate: string;
  endDate: string;
  periodLabelOverride?: string;
  numDaysOverride?: number;
  paidOrders: Order[];
  voidedOrders: Order[];
  products: Product[];
  priceCategories?: PriceCategory[];
  expenses?: Expense[];
}): SalesSummaryReportData {
  const {
    outletName,
    startDate,
    endDate,
    periodLabelOverride,
    numDaysOverride,
    paidOrders,
    voidedOrders,
    products,
    priceCategories,
    expenses = [],
  } = params;

  const productCatById = new Map<string, string>();
  for (const p of products) {
    productCatById.set(p.id, p.category);
  }

  let totalPenjualan = 0;
  let totalDiskon = 0;
  let totalBiayaLayanan = 0;
  let totalPajak = 0;
  let totalPembulatan = 0;
  let totalAkhir = 0;
  let totalTamu = 0;
  let totalHpp = 0;

  const typeMap = new Map<string, SalesSummaryTypeRow>();
  const paymentMap = new Map<string, SalesSummaryPaymentRow>();
  const catGroupMap = new Map<
    string,
    {
      category: string;
      totalQty: number;
      totalGross: number;
      itemMap: Map<string, SalesSummaryProductRow>;
    }
  >();

  for (const o of paidOrders) {
    const orderDisc = (o.discountAmount || 0) + (o.pointsDiscountAmount || 0);
    const svc = o.serviceAmount || 0;
    const tax = o.taxAmount || 0;
    const expectedExact = Math.max(0, o.subtotal - orderDisc + svc + tax);
    const rounding = o.total - expectedExact;

    totalPenjualan += o.subtotal;
    totalDiskon += orderDisc;
    totalBiayaLayanan += svc;
    totalPajak += tax;
    totalPembulatan += rounding;
    totalAkhir += o.total;
    totalTamu += Math.max(1, o.guestCount || 1);

    // Tipe Penjualan
    const typeLabel = o.orderType?.trim() || 'Normal';
    const existingType = typeMap.get(typeLabel) || { label: typeLabel, count: 0, total: 0 };
    existingType.count += 1;
    existingType.total += o.total;
    typeMap.set(typeLabel, existingType);

    // Pembayaran
    if (o.payments && o.payments.length > 0) {
      for (const p of o.payments) {
        const cur = paymentMap.get(p.method) || { method: p.method, count: 0, amount: 0 };
        cur.count += 1;
        cur.amount += p.amount;
        paymentMap.set(p.method, cur);
      }
    } else {
      const m = o.paymentMethod || 'Tunai';
      const cur = paymentMap.get(m) || { method: m, count: 0, amount: 0 };
      cur.count += 1;
      cur.amount += o.total;
      paymentMap.set(m, cur);
    }

    // Produk per Kategori (Gross)
    const matchedPriceCat = resolvePriceCategoryForOrderType(typeLabel, priceCategories);
    const priceTier = matchedPriceCat?.name || typeLabel || 'Normal';

    for (const it of o.items) {
      totalHpp += (it.cost || 0) * it.qty;
      const catRaw = productCatById.get(it.productId) || (it.isCustom ? 'Custom' : 'Lainnya');
      const catKey = catRaw.trim().toUpperCase() || 'LAINNYA';

      const group = catGroupMap.get(catKey) || {
        category: catKey,
        totalQty: 0,
        totalGross: 0,
        itemMap: new Map<string, SalesSummaryProductRow>(),
      };

      const displayName = `${it.name}${it.variantName ? ` (${it.variantName})` : ''}`;
      const itemKey = `${displayName}::${priceTier}`;
      const lineGross = it.isPointReward || it.isPromoGift ? 0 : it.unitPrice * it.qty;

      const row = group.itemMap.get(itemKey) || {
        name: displayName,
        priceTier,
        qty: 0,
        gross: 0,
      };
      row.qty += it.qty;
      row.gross += lineGross;
      group.itemMap.set(itemKey, row);

      group.totalQty += it.qty;
      group.totalGross += lineGross;
      catGroupMap.set(catKey, group);
    }
  }

  let voidJumlahItemQty = 0;
  let voidJumlahItemNominal = 0;
  let voidTotal = 0;
  for (const vo of voidedOrders) {
    voidTotal += vo.total;
    voidJumlahItemNominal += vo.subtotal;
    for (const it of vo.items) {
      voidJumlahItemQty += it.qty;
    }
  }

  const startD = startDate ? new Date(`${startDate}T00:00:00`) : new Date();
  const endD = endDate ? new Date(`${endDate}T00:00:00`) : new Date();
  const diffDays =
    !Number.isNaN(startD.getTime()) && !Number.isNaN(endD.getTime()) && endD >= startD
      ? Math.floor((endD.getTime() - startD.getTime()) / (24 * 3600 * 1000)) + 1
      : 1;
  const numDays = Math.max(1, numDaysOverride ?? diffDays);

  const salesByType = Array.from(typeMap.values()).sort((a, b) => b.total - a.total);
  const paymentRows = Array.from(paymentMap.values()).sort((a, b) => b.amount - a.amount);
  const totalPaymentAmount = paymentRows.reduce((s, r) => s + r.amount, 0);

  const productGroups: SalesSummaryCategoryGroup[] = Array.from(catGroupMap.values())
    .map((g) => ({
      category: g.category,
      totalQty: g.totalQty,
      totalGross: g.totalGross,
      items: Array.from(g.itemMap.values()).sort(
        (a, b) => b.gross - a.gross || a.name.localeCompare(b.name)
      ),
    }))
    .sort((a, b) => a.category.localeCompare(b.category));

  const totalProductQty = productGroups.reduce((s, g) => s + g.totalQty, 0);
  const totalProductGross = productGroups.reduce((s, g) => s + g.totalGross, 0);
  const totalExpenses = expenses.reduce((s, e) => s + e.amount, 0);

  const startDmy = formatDmy(startDate);
  const endDmy = formatDmy(endDate);

  return {
    outletName: outletName || 'EZ POS',
    startDateStr: startDmy,
    endDateStr: endDmy,
    periodLabel: periodLabelOverride || `(${startDmy} - ${endDmy})`,
    fileDateTag: `${formatCompactDmy(startDate)}-${formatCompactDmy(endDate)}`,
    totalPenjualan,
    totalDiskon,
    totalBiayaLayanan,
    totalPajak,
    totalPembulatan,
    totalAkhir,
    jumlahInvoices: paidOrders.length,
    rataRataTagihanPerInv: paidOrders.length > 0 ? totalAkhir / paidOrders.length : 0,
    voidJumlahInvoices: voidedOrders.length,
    voidJumlahItemQty,
    voidJumlahItemNominal,
    voidTotal,
    salesByType,
    salesByTypeTotal: totalAkhir,
    totalTamu,
    rataRataOrangPerHari: totalTamu / numDays,
    rataRataPenjualanPerOrang: totalTamu > 0 ? totalAkhir / totalTamu : 0,
    paymentRows,
    totalPaymentAmount: paymentRows.length > 0 ? totalPaymentAmount : totalAkhir,
    productGroups,
    totalProductQty,
    totalProductGross,
    totalHpp,
    totalExpenses,
  };
}

export function buildSalesSummaryExcelRows(
  data: SalesSummaryReportData,
  mode: SalesSummaryMode = 'detail',
  title = 'RINGKASAN PENJUALAN'
): (string | number)[][] {
  const rows: (string | number)[][] = [
    [title, data.periodLabel, mode === 'ringkas' ? 'Mode: Ringkas' : 'Mode: Detail'],
    ['Outlet', data.outletName],
    [],
    ['Total Penjualan', data.totalPenjualan],
    ['Total Diskon', -data.totalDiskon],
    ['Total Biaya Layanan', data.totalBiayaLayanan],
    ['Total Pajak', data.totalPajak],
    ['Total Pembulatan', data.totalPembulatan],
    ['Total', data.totalAkhir],
    [],
    ['Invoices', ''],
    ['Jumlah Invoices', data.jumlahInvoices],
    ['Rata-rata Tagihan Per Inv', Math.round(data.rataRataTagihanPerInv)],
    [],
    ['Ringkasan Pembatalan', ''],
    ['Jumlah Invoices', data.voidJumlahInvoices],
    [
      data.voidJumlahItemQty > 0 ? `Jumlah Item (${data.voidJumlahItemQty}x)` : 'Jumlah Item',
      data.voidJumlahItemNominal,
    ],
    ['Total', data.voidTotal],
    [],
    ['Ringkasan Berdasarkan Tipe Penjualan', ''],
    ...(data.salesByType.length > 0
      ? data.salesByType.map((r) => [r.label, r.total])
      : [['Normal', 0]]),
    ['Total', data.salesByTypeTotal],
    [],
    ['Ringkasan Berdasarkan Tamu', ''],
    ['Total Tamu', data.totalTamu],
    ['Rata-rata Orang Per Hari', Number(data.rataRataOrangPerHari.toFixed(2))],
    ['Rata-rata Penjualan Per Orang', Math.round(data.rataRataPenjualanPerOrang)],
    [],
    ['Ringkasan Berdasarkan Pembayaran', ''],
    ...(data.paymentRows.length > 0
      ? data.paymentRows.map((p) => [`${p.method} (${p.count})`, p.amount])
      : [['Belum ada pembayaran (0)', 0]]),
    [`Total Penjualan (${data.jumlahInvoices})`, data.totalAkhir],
    ['Total', data.totalPaymentAmount],
    [],
  ];

  if (mode === 'ringkas') {
    rows.push(['Ringkasan Berdasarkan Kategori (Gross)', '', 'Qty', 'Total Gross']);
    if (data.productGroups.length === 0) {
      rows.push(['Belum ada produk terjual pada periode ini', '', 0, 0]);
    } else {
      for (const grp of data.productGroups) {
        rows.push([grp.category, '', grp.totalQty, grp.totalGross]);
      }
      rows.push(['Total', '', data.totalProductQty, data.totalProductGross]);
    }
  } else {
    rows.push(['Ringkasan Berdasarkan Produk (Gross)', 'Tipe/Harga', 'Qty', 'Total Gross']);
    if (data.productGroups.length === 0) {
      rows.push(['Belum ada produk terjual pada periode ini', '', 0, 0]);
    } else {
      for (const grp of data.productGroups) {
        rows.push([grp.category, '', '', '']);
        for (const item of grp.items) {
          rows.push([item.name, item.priceTier, item.qty, item.gross]);
        }
        rows.push(['Total', '', grp.totalQty, grp.totalGross]);
        rows.push([]);
      }
    }
  }

  return rows;
}

function createMultiPagePdfFromJpegs(
  pages: Array<{ jpegBytes: Uint8Array; widthPx: number; heightPx: number }>,
  pageWidthPt = 595,
  pageHeightPt = 842
): Blob {
  const encoder = new TextEncoder();
  const objects: Array<{ id: number; content: Uint8Array }> = [];
  const addObj = (id: number, str: string) => {
    objects.push({ id, content: encoder.encode(str) });
  };

  const pageObjIds: number[] = [];
  let nextObjId = 3;

  const pageEntries: Array<{
    pageObjId: number;
    imgObjId: number;
    streamObjId: number;
    jpegBytes: Uint8Array;
    widthPx: number;
    heightPx: number;
  }> = [];

  for (const p of pages) {
    const pageObjId = nextObjId++;
    const imgObjId = nextObjId++;
    const streamObjId = nextObjId++;
    pageObjIds.push(pageObjId);
    pageEntries.push({
      pageObjId,
      imgObjId,
      streamObjId,
      jpegBytes: p.jpegBytes,
      widthPx: p.widthPx,
      heightPx: p.heightPx,
    });
  }

  addObj(1, '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  addObj(
    2,
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjIds.length} >>\nendobj\n`
  );

  for (const entry of pageEntries) {
    addObj(
      entry.pageObjId,
      `${entry.pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidthPt} ${pageHeightPt}] /Resources << /XObject << /Im0 ${entry.imgObjId} 0 R >> >> /Contents ${entry.streamObjId} 0 R >>\nendobj\n`
    );

    const imgHeader = encoder.encode(
      `${entry.imgObjId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${entry.widthPx} /Height ${entry.heightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${entry.jpegBytes.length} >>\nstream\n`
    );
    const imgFooter = encoder.encode('\nendstream\nendobj\n');
    const imgObj = new Uint8Array(imgHeader.length + entry.jpegBytes.length + imgFooter.length);
    imgObj.set(imgHeader, 0);
    imgObj.set(entry.jpegBytes, imgHeader.length);
    imgObj.set(imgFooter, imgHeader.length + entry.jpegBytes.length);
    objects.push({ id: entry.imgObjId, content: imgObj });

    const streamCmd = `q\n${pageWidthPt} 0 0 ${pageHeightPt} 0 0 cm\n/Im0 Do\nQ\n`;
    addObj(
      entry.streamObjId,
      `${entry.streamObjId} 0 obj\n<< /Length ${streamCmd.length} >>\nstream\n${streamCmd}endstream\nendobj\n`
    );
  }

  objects.sort((a, b) => a.id - b.id);

  const header = encoder.encode('%PDF-1.4\n');
  const offsets: number[] = [0];
  let cursor = header.length;

  for (const obj of objects) {
    offsets.push(cursor);
    cursor += obj.content.length;
  }

  const xrefOffset = cursor;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  const xrefBytes = encoder.encode(xref + trailer);

  const totalLen = cursor + xrefBytes.length;
  const pdfBuffer = new Uint8Array(totalLen);
  pdfBuffer.set(header, 0);
  let pos = header.length;
  for (const obj of objects) {
    pdfBuffer.set(obj.content, pos);
    pos += obj.content.length;
  }
  pdfBuffer.set(xrefBytes, pos);

  return new Blob([pdfBuffer], { type: 'application/pdf' });
}

function wrapCanvasText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    const test = current ? `${current} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = w;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export async function downloadSalesSummaryPDF(
  data: SalesSummaryReportData,
  options?: { mode?: SalesSummaryMode; title?: string; subtitle?: string }
): Promise<void> {
  const mode: SalesSummaryMode = options?.mode || 'detail';
  const docTitle = options?.title || 'RINGKASAN PENJUALAN';

  // Crisp A4 150 DPI canvas dimensions
  const pageW = 1240;
  const pageH = 1754;
  const padX = 72;
  const topY = 74;
  const bottomLimit = pageH - 84;
  const contentW = pageW - padX * 2;
  const rightX = pageW - padX;
  const midTierX = padX + Math.round(contentW * 0.45);
  const qtyColX = padX + Math.round(contentW * 0.72);

  const canvases: HTMLCanvasElement[] = [];

  const createNewPage = (): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; y: number } => {
    const canvas = document.createElement('canvas');
    canvas.width = pageW;
    canvas.height = pageH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas context tidak tersedia');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, pageW, pageH);
    ctx.fillStyle = '#0f172a';
    canvases.push(canvas);
    return { canvas, ctx, y: topY };
  };

  let page = createNewPage();
  let ctx = page.ctx;
  let y = page.y;

  const ensureSpace = (neededH: number) => {
    if (y + neededH > bottomLimit) {
      page = createNewPage();
      ctx = page.ctx;
      y = page.y;
    }
  };

  const drawRule = (thick = false) => {
    ctx.save();
    ctx.strokeStyle = thick ? '#0f172a' : '#64748b';
    ctx.lineWidth = thick ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(padX, y);
    ctx.lineTo(rightX, y);
    ctx.stroke();
    ctx.restore();
  };

  const drawKeyValRow = (
    left: string,
    right: string,
    opts?: { bold?: boolean; topLine?: boolean; bottomLine?: boolean }
  ) => {
    const rowH = 34;
    ensureSpace(rowH + 10);
    if (opts?.topLine) {
      y -= 6;
      drawRule(true);
      y += 26;
    }
    ctx.font = `${opts?.bold ? '700' : '400'} 21px "Plus Jakarta Sans", -apple-system, sans-serif`;
    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'left';
    ctx.fillText(left, padX, y);
    ctx.textAlign = 'right';
    ctx.fillText(right, rightX, y);
    if (opts?.bottomLine) {
      y += 10;
      drawRule(true);
      y += 26;
    } else {
      y += rowH;
    }
  };

  const drawSectionHeading = (title: string) => {
    ensureSpace(58);
    y += 16;
    ctx.font = '700 22px "Plus Jakarta Sans", -apple-system, sans-serif';
    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'left';
    ctx.fillText(title, padX, y);
    y += 38;
  };

  // Document Title
  ctx.textAlign = 'center';
  ctx.font = '700 32px "Plus Jakarta Sans", -apple-system, sans-serif';
  ctx.fillStyle = '#0f172a';
  ctx.fillText(docTitle, pageW / 2, y);
  y += 34;
  ctx.font = '500 22px "Plus Jakarta Sans", -apple-system, sans-serif';
  ctx.fillStyle = '#334155';
  ctx.fillText(data.periodLabel, pageW / 2, y);
  if (options?.subtitle) {
    y += 28;
    ctx.font = '600 19px "Plus Jakarta Sans", -apple-system, sans-serif';
    ctx.fillStyle = '#334155';
    ctx.fillText(options.subtitle, pageW / 2, y);
  }
  if (data.outletName) {
    y += 28;
    ctx.font = '600 19px "Plus Jakarta Sans", -apple-system, sans-serif';
    ctx.fillStyle = '#475569';
    ctx.fillText(
      `${data.outletName} · ${mode === 'ringkas' ? 'Ringkas' : 'Detail'}`,
      pageW / 2,
      y
    );
  }
  y += 46;

  // Section 1: Main Totals (Tanpa Tip)
  drawKeyValRow('Total Penjualan', formatRupiah(data.totalPenjualan));
  drawKeyValRow('Total Diskon', `-(${formatRupiah(data.totalDiskon)})`);
  drawKeyValRow('Total Biaya Layanan', formatRupiah(data.totalBiayaLayanan));
  drawKeyValRow('Total Pajak', formatRupiah(data.totalPajak));
  drawKeyValRow('Total Pembulatan', formatRupiah(data.totalPembulatan));
  y += 4;
  drawKeyValRow('Total', formatRupiah(data.totalAkhir), {
    bold: true,
    topLine: true,
    bottomLine: true,
  });

  // Section 2: Invoices
  drawSectionHeading('Invoices');
  drawKeyValRow('Jumlah Invoices', String(data.jumlahInvoices));
  drawKeyValRow('Rata-rata Tagihan Per Inv', formatRupiah(data.rataRataTagihanPerInv));

  // Section 3: Ringkasan Pembatalan
  drawSectionHeading('Ringkasan Pembatalan');
  drawKeyValRow('Jumlah Invoices', String(data.voidJumlahInvoices));
  drawKeyValRow(
    data.voidJumlahItemQty > 0 ? `Jumlah Item (${data.voidJumlahItemQty}x)` : 'Jumlah Item',
    formatRupiah(data.voidJumlahItemNominal)
  );
  y += 4;
  drawKeyValRow('Total', formatRupiah(data.voidTotal), { bold: true, topLine: true });

  // Section 4: Ringkasan Berdasarkan Tipe Penjualan
  drawSectionHeading('Ringkasan Berdasarkan Tipe Penjualan');
  if (data.salesByType.length === 0) {
    drawKeyValRow('Normal', formatRupiah(0));
  } else {
    for (const row of data.salesByType) {
      drawKeyValRow(row.label, formatRupiah(row.total));
    }
  }
  y += 4;
  drawKeyValRow('Total', formatRupiah(data.salesByTypeTotal), { bold: true, topLine: true });

  // Section 5: Ringkasan Berdasarkan Tamu
  drawSectionHeading('Ringkasan Berdasarkan Tamu');
  drawKeyValRow('Total Tamu', String(data.totalTamu));
  drawKeyValRow('Rata-rata Orang Per Hari', data.rataRataOrangPerHari.toFixed(2));
  drawKeyValRow('Rata-rata Penjualan Per Orang', formatRupiah(data.rataRataPenjualanPerOrang));

  // Section 6: Ringkasan Berdasarkan Pembayaran
  drawSectionHeading('Ringkasan Berdasarkan Pembayaran');
  if (data.paymentRows.length === 0) {
    drawKeyValRow('Belum ada transaksi (0)', formatRupiah(0));
  } else {
    for (const pm of data.paymentRows) {
      drawKeyValRow(`${pm.method} (${pm.count})`, formatRupiah(pm.amount));
    }
  }
  drawKeyValRow(`Total Penjualan (${data.jumlahInvoices})`, formatRupiah(data.totalAkhir));
  y += 4;
  drawKeyValRow('Total', formatRupiah(data.totalPaymentAmount), { bold: true, topLine: true });

  // Section 7: Ringkasan Berdasarkan Produk / Kategori (Gross)
  if (mode === 'ringkas') {
    drawSectionHeading('Ringkasan Berdasarkan Kategori (Gross)');
    if (data.productGroups.length === 0) {
      drawKeyValRow('Belum ada produk terjual pada periode ini', formatRupiah(0));
    } else {
      for (const group of data.productGroups) {
        ensureSpace(38);
        ctx.font = '400 20px "Plus Jakarta Sans", -apple-system, sans-serif';
        ctx.fillStyle = '#0f172a';
        ctx.textAlign = 'left';
        ctx.fillText(group.category, padX, y);
        ctx.textAlign = 'right';
        ctx.fillText(`${group.totalQty}x`, qtyColX, y);
        ctx.fillText(formatRupiah(group.totalGross), rightX, y);
        y += 32;
      }
      ensureSpace(46);
      y += 2;
      drawRule(true);
      y += 26;
      ctx.font = '700 21px "Plus Jakarta Sans", -apple-system, sans-serif';
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'left';
      ctx.fillText('Total', padX, y);
      ctx.textAlign = 'right';
      ctx.fillText(`${data.totalProductQty}x`, qtyColX, y);
      ctx.fillText(formatRupiah(data.totalProductGross), rightX, y);
      y += 34;
    }
  } else {
    drawSectionHeading('Ringkasan Berdasarkan Produk (Gross)');
    if (data.productGroups.length === 0) {
      drawKeyValRow('Belum ada produk terjual pada periode ini', formatRupiah(0));
    } else {
      for (const group of data.productGroups) {
        ensureSpace(95);
        y += 8;
        ctx.font = '700 21px "Plus Jakarta Sans", -apple-system, sans-serif';
        ctx.fillStyle = '#0f172a';
        ctx.textAlign = 'left';
        ctx.fillText(group.category, padX, y);
        y += 34;

        const maxNameW = midTierX - padX - 24;
        for (const item of group.items) {
          ctx.font = '400 20px "Plus Jakarta Sans", -apple-system, sans-serif';
          const wrapped = wrapCanvasText(ctx, item.name, maxNameW);
          const itemH = wrapped.length * 28 + 8;
          ensureSpace(itemH + 10);

          ctx.fillStyle = '#0f172a';
          ctx.textAlign = 'left';
          wrapped.forEach((line, idx) => {
            ctx.fillText(line, padX, y + idx * 28);
          });

          const midY = y + ((wrapped.length - 1) * 28) / 2;
          ctx.textAlign = 'left';
          ctx.fillText(item.priceTier, midTierX, midY);
          ctx.textAlign = 'right';
          ctx.fillText(`${item.qty}x`, qtyColX, midY);
          ctx.fillText(formatRupiah(item.gross), rightX, midY);

          y += itemH;
        }

        // Category Total Line
        ensureSpace(46);
        y += 2;
        drawRule(true);
        y += 26;
        ctx.font = '700 21px "Plus Jakarta Sans", -apple-system, sans-serif';
        ctx.fillStyle = '#0f172a';
        ctx.textAlign = 'left';
        ctx.fillText('Total', padX, y);
        ctx.textAlign = 'right';
        ctx.fillText(`${group.totalQty}x`, qtyColX, y);
        ctx.fillText(formatRupiah(group.totalGross), rightX, y);
        y += 34;
      }
    }
  }

  // Footer page numbers
  const totalPages = canvases.length;
  canvases.forEach((c, idx) => {
    const pctx = c.getContext('2d');
    if (!pctx) return;
    pctx.font = '500 16px "Plus Jakarta Sans", -apple-system, sans-serif';
    pctx.fillStyle = '#64748b';
    pctx.textAlign = 'right';
    pctx.fillText(`Halaman ${idx + 1} / ${totalPages}`, rightX, pageH - 36);
    pctx.textAlign = 'left';
    pctx.fillText(`${data.outletName} · EZ POS`, padX, pageH - 36);
  });

  const jpegPages = canvases.map((c) => {
    const dataUrl = c.toDataURL('image/jpeg', 0.92);
    const base64 = dataUrl.split(',')[1] || '';
    const binStr = atob(base64);
    const jpegBytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) {
      jpegBytes[i] = binStr.charCodeAt(i);
    }
    return { jpegBytes, widthPx: pageW, heightPx: pageH };
  });

  const pdfBlob = createMultiPagePdfFromJpegs(jpegPages);
  const url = URL.createObjectURL(pdfBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `ringkasanPenjualan_${mode}_${data.fileDateTag}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
