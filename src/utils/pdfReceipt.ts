import { Order, POSSettings, Shift } from '../types/pos';
import { calcCartLineDiscount, formatDateTime, formatRupiah, getOrderStaffLabel } from './format';
import { formatPrintSpecSummary, getOrderPaidTotal, getOrderRemainingBalance } from './printing';
import { generateQRMatrix } from './qrCode';

function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];
  for (const para of paragraphs) {
    const words = para.split(' ');
    let current = '';
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = word;
      } else {
        current = test;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function createSinglePagePdfFromJpeg(
  jpegBytes: Uint8Array,
  imgWidthPx: number,
  imgHeightPx: number,
  pageWidthPt: number
): Blob {
  const pageHeightPt = Math.max(180, Math.round((imgHeightPx / imgWidthPx) * pageWidthPt));
  const encoder = new TextEncoder();

  const objects: Array<{ id: number; content: Uint8Array }> = [];
  const addObj = (id: number, str: string) => {
    objects.push({ id, content: encoder.encode(str) });
  };

  addObj(1, '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  addObj(2, '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');
  addObj(
    3,
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidthPt} ${pageHeightPt}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
  );

  const imgHeader = encoder.encode(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgWidthPx} /Height ${imgHeightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
  );
  const imgFooter = encoder.encode('\nendstream\nendobj\n');
  const imgObj = new Uint8Array(imgHeader.length + jpegBytes.length + imgFooter.length);
  imgObj.set(imgHeader, 0);
  imgObj.set(jpegBytes, imgHeader.length);
  imgObj.set(imgFooter, imgHeader.length + jpegBytes.length);
  objects.push({ id: 4, content: imgObj });

  const streamCmd = `q\n${pageWidthPt} 0 0 ${pageHeightPt} 0 0 cm\n/Im0 Do\nQ\n`;
  addObj(
    5,
    `5 0 obj\n<< /Length ${streamCmd.length} >>\nstream\n${streamCmd}endstream\nendobj\n`
  );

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

export async function createThermalReceiptPDFFile(
  order: Order,
  settings: POSSettings,
  paperSize: '58mm' | '80mm' = '58mm',
  isPreBill = false
): Promise<{ file: File; blob: Blob; filename: string }> {
  const widthPx = paperSize === '80mm' ? 576 : 384;
  const tpl = settings.receiptTemplate || 'classic';
  const fontSize = settings.receiptFontSize || 'normal';
  const fontFamily = settings.receiptFontFamily || 'mono';
  const isCompact = tpl === 'compact';
  const isModern = tpl === 'modern';
  const isWarung = tpl === 'warung';
  const fontCss =
    fontFamily === 'sans'
      ? 'sans-serif'
      : fontFamily === 'serif'
      ? 'serif'
      : 'monospace';
  const basePx = fontSize === 'small' ? 12 : fontSize === 'large' ? 15 : 13;
  const pad = isCompact ? 14 : 20;
  const contentW = widthPx - pad * 2;
  const lineH = isCompact ? Math.max(17, basePx + 5) : basePx + 9;

  const hasQris =
    !isPreBill &&
    settings.showQrisOnReceipt !== false &&
    (order.paymentMethod === 'QRIS' || order.payments.some((p) => p.method === 'QRIS')) &&
    Boolean(settings.qrisImage);
  const qrisImg = hasQris ? await loadImage(settings.qrisImage) : null;
  const hasReviewQr =
    settings.showGoogleReviewOnReceipt !== false && Boolean(settings.googleReviewUrl?.trim());

  const cashierDisplay = order.cashierName || getOrderStaffLabel(order) || 'Kasir';

  // Measure height with temporary canvas
  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = widthPx;
  measureCanvas.height = 100;
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) throw new Error('Canvas tidak tersedia');

  mctx.font = '14px monospace';
  const addrLines = wrapTextLines(mctx, settings.outletAddress || '', contentW);
  const footerLines = wrapTextLines(mctx, settings.receiptFooter || 'Terima kasih!', contentW);
  const orderNoteLines = order.notes?.trim()
    ? wrapTextLines(mctx, `Catatan: ${order.notes.trim()}`, contentW)
    : [];

  let itemsEstH = 0;
  for (const item of order.items) {
    itemsEstH += 62;
    const specTxt = formatPrintSpecSummary(item);
    if (specTxt) {
      itemsEstH += wrapTextLines(mctx, specTxt, contentW).length * 18;
    }
    if (item.note) {
      itemsEstH += wrapTextLines(mctx, `Catatan: ${item.note}`, contentW).length * 18;
    }
  }

  const logoImg =
    settings.showLogoOnReceipt !== false && settings.outletLogo
      ? await loadImage(settings.outletLogo)
      : null;
  const logoBox = (() => {
    if (!logoImg || !logoImg.width || !logoImg.height) return null;
    const maxW = paperSize === '80mm' ? 180 : 140;
    const maxH = 72;
    const scale = Math.min(maxW / logoImg.width, maxH / logoImg.height, 1);
    return {
      w: Math.max(1, Math.round(logoImg.width * scale)),
      h: Math.max(1, Math.round(logoImg.height * scale)),
    };
  })();

  let estHeight = 260 + addrLines.length * 18 + footerLines.length * 18 + orderNoteLines.length * 18;
  if (logoBox) estHeight += logoBox.h + 14;
  if (qrisImg) estHeight += 210;
  if (hasReviewQr) estHeight += 180;
  estHeight += itemsEstH;
  estHeight += Math.max(2, order.payments.length) * 26;
  estHeight = Math.max(540, estHeight + 140);

  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = estHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context error');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, widthPx, estHeight);
  ctx.fillStyle = '#0f172a';

  let y = 26;
  const centerText = (txt: string, font: string, step = lineH) => {
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.fillText(txt, widthPx / 2, y);
    y += step;
  };
  const drawDashedLine = () => {
    ctx.save();
    ctx.strokeStyle = isModern ? '#0f172a' : '#64748b';
    ctx.lineWidth = isModern ? 2 : 1;
    ctx.setLineDash(isModern ? [] : isCompact ? [2, 3] : [4, 4]);
    ctx.beginPath();
    ctx.moveTo(pad, y - 8);
    ctx.lineTo(widthPx - pad, y - 8);
    ctx.stroke();
    ctx.restore();
    y += isCompact ? 8 : 12;
  };
  const drawRow = (left: string, right: string, bold = false) => {
    ctx.font = `${bold ? 'bold ' : ''}${basePx + (bold ? 1 : 0)}px ${fontCss}`;
    ctx.textAlign = 'left';
    ctx.fillText(left, pad, y);
    ctx.textAlign = 'right';
    ctx.fillText(right, widthPx - pad, y);
    y += lineH;
  };
  const drawAlignedMeta = (label: string, val: string, boldVal = false) => {
    const colonX = pad + 86;
    ctx.font = `${Math.max(11, basePx - 1)}px ${fontCss}`;
    ctx.textAlign = 'left';
    ctx.fillText(label, pad, y);
    ctx.fillText(':', colonX, y);
    ctx.font = `${boldVal ? 'bold ' : ''}${Math.max(11, basePx - 1)}px ${fontCss}`;
    ctx.fillText(val, colonX + 12, y);
    y += lineH;
  };

  if (logoImg && logoBox) {
    ctx.drawImage(logoImg, (widthPx - logoBox.w) / 2, y - 10, logoBox.w, logoBox.h);
    y += logoBox.h + 8;
  }

  centerText(settings.outletName || 'EZ POS', `bold ${basePx + 5}px ${fontCss}`, lineH + 4);
  if (!isCompact) {
    for (const al of addrLines) centerText(al, `${Math.max(10, basePx - 1)}px ${fontCss}`, lineH - 4);
  }
  if (settings.outletPhone) {
    centerText(`Telp: ${settings.outletPhone}`, `${Math.max(10, basePx - 1)}px ${fontCss}`, lineH - 3);
  }
  if (isPreBill) {
    centerText('*** TAGIHAN / PRE-BILL ***', `bold ${basePx}px ${fontCss}`, lineH);
  }
  drawDashedLine();

  if (qrisImg) {
    centerText('SCAN QRIS UNTUK PEMBAYARAN', 'bold 12px monospace', 18);
    const qrSize = 150;
    ctx.drawImage(qrisImg, (widthPx - qrSize) / 2, y, qrSize, qrSize);
    y += qrSize + 16;
    drawDashedLine();
  }

  drawAlignedMeta('Order', order.orderNumber, true);
  if (order.spkNumber) {
    drawAlignedMeta('No. SPK', order.spkNumber, true);
  }
  if (settings.showCashierAndTimeOnReceipt !== false) {
    drawAlignedMeta('Waktu', formatDateTime(order.paidAt || order.createdAt));
    drawAlignedMeta('Kasir', cashierDisplay);
  } else {
    drawAlignedMeta('Kasir', cashierDisplay);
  }
  drawAlignedMeta('Tipe', `${order.orderType}${order.tableName ? ` (${order.tableName})` : ''}`);
  drawAlignedMeta('Pelanggan', order.customerName?.trim() || '-');
  if (order.spkDeadline) {
    drawAlignedMeta('Deadline', order.spkDeadline.replace('T', ' '));
  }
  if (orderNoteLines.length > 0) {
    ctx.font = 'italic 12px sans-serif';
    ctx.textAlign = 'left';
    for (const nl of orderNoteLines) {
      ctx.fillText(nl, pad, y);
      y += 17;
    }
  }
  drawDashedLine();

  if (order.queueNumber) {
    centerText(`Antrian : ${order.queueNumber}`, 'bold 15px monospace', 22);
    drawDashedLine();
  }

  for (const item of order.items) {
    const lineDisc = calcCartLineDiscount(item);
    const lineNet =
      item.isPointReward || item.isPromoGift
        ? 0
        : Math.max(0, item.unitPrice * item.qty - lineDisc);
    const modTxt =
      item.modifiers && item.modifiers.length > 0
        ? ` (+${item.modifiers
            .map((m) => (m.qty && m.qty > 1 ? `${m.name} x${m.qty}` : m.name))
            .join(', ')})`
        : '';
    const specTxt = formatPrintSpecSummary(item);
    const unitTxt = item.unitName ? ` [${item.unitName}]` : '';
    const title = `${item.name}${!specTxt && item.variantName ? ` (${item.variantName})` : ''}${unitTxt}${modTxt}`;
    const wrappedTitle = wrapTextLines(ctx, title, contentW);
    ctx.font = `bold ${basePx + 1}px ${fontCss}`;
    ctx.textAlign = 'left';
    for (const wt of wrappedTitle) {
      ctx.fillText(wt, pad, y);
      y += lineH - 4;
    }
    if (specTxt) {
      ctx.font = `${Math.max(10, basePx - 1)}px ${fontCss}`;
      ctx.textAlign = 'left';
      const specWrapped = wrapTextLines(ctx, specTxt, contentW - 4);
      for (const sw of specWrapped) {
        ctx.fillText(`  ${sw}`, pad, y);
        y += lineH - 5;
      }
    }
    const priceTag = item.isNegotiated
      ? ' [NEGO]'
      : item.appliedWholesaleMinQty
      ? ' [GROSIR]'
      : '';
    drawRow(
      item.isPointReward
        ? `${item.qty}x Hadiah Poin (-${item.pointsCost || 0} pts)`
        : item.isPromoGift
        ? `${item.qty}x Promo Gratis`
        : `${item.qty}${item.unitName ? ` ${item.unitName}` : ''} x ${formatRupiah(item.unitPrice)}${priceTag}`,
      item.isPointReward || item.isPromoGift ? 'Gratis' : formatRupiah(lineNet)
    );
    const origPrice = item.originalUnitPrice || item.unitPrice;
    const savedFromPrice =
      !item.isPointReward && !item.isPromoGift && origPrice > item.unitPrice
        ? (origPrice - item.unitPrice) * item.qty
        : 0;
    if (savedFromPrice > 0 && (isWarung || item.isNegotiated)) {
      drawRow(
        item.isNegotiated ? '  Harga Normal/Hemat' : '  Hemat Grosir',
        `-${formatRupiah(savedFromPrice)}`
      );
    }
    if (lineDisc > 0) {
      drawRow('  Diskon Item', `-${formatRupiah(lineDisc)}`);
    }
    if (item.note) {
      ctx.font = 'italic 12px sans-serif';
      ctx.textAlign = 'left';
      const noteWrapped = wrapTextLines(ctx, `Catatan: ${item.note}`, contentW - 8);
      for (const nwl of noteWrapped) {
        ctx.fillText(`  ${nwl}`, pad, y);
        y += 17;
      }
    }
  }

  drawDashedLine();
  drawRow('Subtotal', formatRupiah(order.subtotal));
  if ((order.promoDiscountAmount || 0) > 0) {
    drawRow('Promo', `-${formatRupiah(order.promoDiscountAmount || 0)}`);
  }
  if ((order.couponDiscountAmount || 0) > 0) {
    drawRow(
      `Kupon${order.couponCode ? ` (${order.couponCode})` : ''}`,
      `-${formatRupiah(order.couponDiscountAmount || 0)}`
    );
  }
  if ((order.pointsDiscountAmount || 0) > 0) {
    drawRow(`Tukar Poin (${order.pointsRedeemed || 0})`, `-${formatRupiah(order.pointsDiscountAmount || 0)}`);
  }
  if (order.discountAmount > 0) drawRow('Diskon', `-${formatRupiah(order.discountAmount)}`);
  if (order.serviceAmount > 0) drawRow(`Service (${settings.servicePercent}%)`, formatRupiah(order.serviceAmount));
  if (order.taxAmount > 0) drawRow(`Pajak (${settings.taxPercent}%)`, formatRupiah(order.taxAmount));
  drawRow('TOTAL', formatRupiah(order.total), true);
  if (isWarung) {
    const totalSave =
      order.items.reduce((acc, it) => {
        const orig = it.originalUnitPrice || it.unitPrice;
        const diff =
          !it.isPointReward && !it.isPromoGift && orig > it.unitPrice
            ? (orig - it.unitPrice) * it.qty
            : 0;
        return acc + diff + calcCartLineDiscount(it);
      }, 0) +
      (order.discountAmount || 0) +
      (order.promoDiscountAmount || 0) +
      (order.couponDiscountAmount || 0);
    if (totalSave > 0) {
      drawRow('TOTAL HEMAT', formatRupiah(totalSave), true);
    }
  }

  const paidTotal = getOrderPaidTotal(order);
  const remainingBalance = getOrderRemainingBalance(order);
  const hasDpOrReceivable =
    remainingBalance > 0 || order.paymentStatus === 'dp' || order.paymentStatus === 'unpaid';

  if (!isPreBill || hasDpOrReceivable) {
    drawDashedLine();
    for (const p of order.payments) {
      drawRow(`Bayar (${p.method})`, formatRupiah(p.amount));
    }
    if (hasDpOrReceivable) {
      drawRow('Dibayar (DP)', formatRupiah(paidTotal));
      drawRow('SISA PIUTANG', formatRupiah(remainingBalance), true);
    }
    if (order.cashReceived && order.cashReceived > 0 && remainingBalance <= 0) {
      drawRow('Uang Diterima', formatRupiah(order.cashReceived));
      drawRow('Kembalian', formatRupiah(order.changeAmount || 0), true);
    }
  }

  drawDashedLine();
  for (const fl of footerLines) {
    centerText(fl, '12px sans-serif', 18);
  }

  if (hasReviewQr) {
    y += 6;
    centerText('Scan untuk Google Review:', 'bold 12px sans-serif', 16);
    const matrix = generateQRMatrix(settings.googleReviewUrl.trim());
    const qrPx = 112;
    const modSize = qrPx / matrix.length;
    const startX = (widthPx - qrPx) / 2;
    ctx.fillStyle = '#0f172a';
    matrix.forEach((row, rIdx) => {
      row.forEach((cell, cIdx) => {
        if (cell) {
          ctx.fillRect(
            startX + cIdx * modSize,
            y + rIdx * modSize,
            Math.ceil(modSize),
            Math.ceil(modSize)
          );
        }
      });
    });
    y += qrPx + 18;
  }

  const finalHeight = Math.min(estHeight, y + 20);
  const cropped = document.createElement('canvas');
  cropped.width = widthPx;
  cropped.height = finalHeight;
  const cctx = cropped.getContext('2d');
  if (!cctx) throw new Error('Crop canvas error');
  cctx.fillStyle = '#ffffff';
  cctx.fillRect(0, 0, widthPx, finalHeight);
  cctx.drawImage(canvas, 0, 0);

  const dataUrl = cropped.toDataURL('image/jpeg', 0.92);
  const base64 = dataUrl.split(',')[1] || '';
  const binStr = atob(base64);
  const jpegBytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) {
    jpegBytes[i] = binStr.charCodeAt(i);
  }

  const pageWidthPt = paperSize === '80mm' ? 226 : 164;
  const pdfBlob = createSinglePagePdfFromJpeg(jpegBytes, widthPx, finalHeight, pageWidthPt);
  const filename = `Struk-${order.orderNumber}-${paperSize}.pdf`;
  const file = new File([pdfBlob], filename, { type: 'application/pdf' });
  return { file, blob: pdfBlob, filename };
}

export async function downloadThermalReceiptPDF(
  order: Order,
  settings: POSSettings,
  paperSize: '58mm' | '80mm' = '58mm',
  isPreBill = false
): Promise<void> {
  const { blob, filename } = await createThermalReceiptPDFFile(
    order,
    settings,
    paperSize,
    isPreBill
  );
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export interface ShiftReportPdfPayload {
  shift: Shift;
  ordersCount: number;
  categorySales?: Array<{ category: string; qty: number; revenue: number }>;
  productsSold: Array<{ name: string; qty: number; revenue: number }>;
  totalQtySold: number;
  totalOrdersNet: number;
  otherPayments: Array<{ method: string; count: number; amount: number }>;
  otherPaymentsTotal: number;
  expenses: Array<{ description: string; category: string; amount: number }>;
  totalExpensesAll: number;
  depositCashTopup: number;
  commissionByEmp: Array<{ name: string; count: number; amount: number }>;
  totalCommission: number;
  includeProducts: boolean;
}

export async function downloadShiftReportPDF(
  payload: ShiftReportPdfPayload,
  settings: POSSettings,
  paperSize: '58mm' | '80mm' = '58mm'
): Promise<void> {
  const { shift } = payload;
  const widthPx = paperSize === '80mm' ? 576 : 384;
  const pad = 20;
  const contentW = widthPx - pad * 2;
  const lineH = 22;

  const logoImg =
    settings.showLogoOnReceipt !== false && settings.outletLogo
      ? await loadImage(settings.outletLogo)
      : null;
  const logoBox = (() => {
    if (!logoImg || !logoImg.width || !logoImg.height) return null;
    const maxW = paperSize === '80mm' ? 180 : 140;
    const maxH = 72;
    const scale = Math.min(maxW / logoImg.width, maxH / logoImg.height, 1);
    return {
      w: Math.max(1, Math.round(logoImg.width * scale)),
      h: Math.max(1, Math.round(logoImg.height * scale)),
    };
  })();

  const extraCatRows = payload.categorySales ? Math.max(1, payload.categorySales.length) + 3 : 0;
  const extraProductRows = payload.includeProducts ? Math.max(1, payload.productsSold.length) + 2 : 0;
  const extraCommRows = payload.totalCommission > 0 ? payload.commissionByEmp.length + 3 : 0;
  const estHeight = Math.max(
    640,
    460 +
      (logoBox ? logoBox.h + 14 : 0) +
      Math.max(1, payload.otherPayments.length) * 24 +
      Math.max(1, payload.expenses.length) * 26 +
      extraCatRows * 24 +
      extraProductRows * 26 +
      extraCommRows * 24 +
      160
  );

  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = estHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context error');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, widthPx, estHeight);
  ctx.fillStyle = '#0f172a';

  let y = 28;
  const centerText = (txt: string, font: string, step = lineH) => {
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.fillText(txt, widthPx / 2, y);
    y += step;
  };
  const sectionHeader = (title: string) => {
    ctx.font = 'bold 13px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(title, pad, y);
    y += lineH;
  };
  const drawDashedLine = () => {
    ctx.save();
    ctx.strokeStyle = '#64748b';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(pad, y - 8);
    ctx.lineTo(widthPx - pad, y - 8);
    ctx.stroke();
    ctx.restore();
    y += 12;
  };
  const drawRow = (left: string, right: string, bold = false) => {
    ctx.font = `${bold ? 'bold ' : ''}13px monospace`;
    const rightWidth = ctx.measureText(right).width;
    const maxLeftW = Math.max(80, contentW - rightWidth - 10);
    let trimmedLeft = left;
    while (ctx.measureText(trimmedLeft).width > maxLeftW && trimmedLeft.length > 3) {
      trimmedLeft = trimmedLeft.slice(0, -1);
    }
    if (trimmedLeft !== left) trimmedLeft = `${trimmedLeft.slice(0, -1)}…`;
    ctx.textAlign = 'left';
    ctx.fillText(trimmedLeft, pad, y);
    ctx.textAlign = 'right';
    ctx.fillText(right, widthPx - pad, y);
    y += lineH;
  };
  const drawAlignedMeta = (label: string, val: string, boldVal = false) => {
    const colonX = pad + 86;
    ctx.font = '13px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(label, pad, y);
    ctx.fillText(':', colonX, y);
    ctx.font = `${boldVal ? 'bold ' : ''}13px monospace`;
    ctx.fillText(val, colonX + 12, y);
    y += lineH;
  };

  if (logoImg && logoBox) {
    ctx.drawImage(logoImg, (widthPx - logoBox.w) / 2, y - 10, logoBox.w, logoBox.h);
    y += logoBox.h + 8;
  }

  centerText(settings.outletName || 'EZ POS', 'bold 18px sans-serif', 24);
  centerText('LAPORAN TUTUP SHIFT', 'bold 14px monospace', 22);
  drawDashedLine();

  drawAlignedMeta('Kasir', shift.cashierName, true);
  drawAlignedMeta('Mulai', formatDateTime(shift.openedAt));
  drawAlignedMeta('Selesai', shift.closedAt ? formatDateTime(shift.closedAt) : 'Shift Aktif');
  drawAlignedMeta('Transaksi', `${payload.ordersCount} order`, true);
  drawDashedLine();

  sectionHeader('RINGKASAN KAS SHIFT');
  drawRow('Uang Mulai (Modal)', formatRupiah(shift.openingCash));
  drawRow('Penjualan Tunai', formatRupiah(shift.cashSales));
  if (payload.depositCashTopup > 0) {
    drawRow('Top Up Deposit Tunai', formatRupiah(payload.depositCashTopup));
  }
  drawRow('Pengeluaran Kas', `-${formatRupiah(shift.cashExpenses)}`);
  drawRow('Total Akhir (Sistem)', formatRupiah(shift.expectedCash), true);
  drawRow(
    'Kas Saat Selesai',
    shift.actualCash !== undefined ? formatRupiah(shift.actualCash) : '-',
    true
  );
  const varTxt =
    shift.variance !== undefined
      ? shift.variance > 0
        ? `+${formatRupiah(shift.variance)}`
        : formatRupiah(shift.variance)
      : '-';
  drawRow('Selisih', varTxt, true);
  drawDashedLine();

  sectionHeader('PEMBAYARAN LAINNYA');
  if (payload.otherPayments.length === 0) {
    ctx.font = '12px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('Tidak ada pembayaran non-tunai', pad, y);
    y += lineH;
  } else {
    for (const pm of payload.otherPayments) {
      drawRow(`${pm.method} (${pm.count}x)`, formatRupiah(pm.amount));
    }
  }
  drawRow('Total Lainnya', formatRupiah(payload.otherPaymentsTotal), true);
  drawDashedLine();

  sectionHeader('RINCIAN PENGELUARAN');
  if (payload.expenses.length === 0) {
    ctx.font = '12px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('Tidak ada pengeluaran', pad, y);
    y += lineH;
  } else {
    for (const ex of payload.expenses) {
      drawRow(ex.description, formatRupiah(ex.amount));
    }
  }
  drawRow('Total Pengeluaran', formatRupiah(payload.totalExpensesAll), true);
  drawDashedLine();

  if (payload.categorySales && payload.categorySales.length > 0) {
    sectionHeader('PENJUALAN PER KATEGORI');
    for (const cat of payload.categorySales) {
      drawRow(`${cat.category} (${cat.qty} pcs)`, formatRupiah(cat.revenue));
    }
    drawRow('Total Kategori', formatRupiah(payload.totalOrdersNet), true);
    drawDashedLine();
  }

  if (payload.includeProducts) {
    sectionHeader(`PRODUK TERJUAL (${payload.totalQtySold} ITEM)`);
    if (payload.productsSold.length === 0) {
      ctx.font = '12px monospace';
      ctx.textAlign = 'left';
      ctx.fillText('Belum ada produk terjual', pad, y);
      y += lineH;
    } else {
      for (const p of payload.productsSold) {
        drawRow(`${p.qty}x ${p.name}`, formatRupiah(p.revenue));
      }
    }
    drawRow('Total Penjualan Shift', formatRupiah(payload.totalOrdersNet), true);
    drawDashedLine();
  }

  if (payload.totalCommission > 0) {
    sectionHeader('KOMISI KARYAWAN');
    for (const c of payload.commissionByEmp) {
      drawRow(`${c.name} (${c.count}x)`, formatRupiah(c.amount));
    }
    drawRow('Total Komisi', formatRupiah(payload.totalCommission), true);
    drawDashedLine();
  }

  if (shift.notes) {
    const noteLines = wrapTextLines(ctx, `Catatan: ${shift.notes}`, contentW);
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'left';
    for (const nl of noteLines) {
      ctx.fillText(nl, pad, y);
      y += 18;
    }
  }
  centerText(`Dicetak: ${formatDateTime(new Date().toISOString())}`, '11px monospace', 18);

  const finalHeight = Math.min(estHeight, y + 20);
  const cropped = document.createElement('canvas');
  cropped.width = widthPx;
  cropped.height = finalHeight;
  const cctx = cropped.getContext('2d');
  if (!cctx) throw new Error('Crop canvas error');
  cctx.fillStyle = '#ffffff';
  cctx.fillRect(0, 0, widthPx, finalHeight);
  cctx.drawImage(canvas, 0, 0);

  const dataUrl = cropped.toDataURL('image/jpeg', 0.92);
  const base64 = dataUrl.split(',')[1] || '';
  const binStr = atob(base64);
  const jpegBytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) {
    jpegBytes[i] = binStr.charCodeAt(i);
  }

  const pageWidthPt = paperSize === '80mm' ? 226 : 164;
  const pdfBlob = createSinglePagePdfFromJpeg(jpegBytes, widthPx, finalHeight, pageWidthPt);
  const url = URL.createObjectURL(pdfBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Laporan-Shift-${shift.cashierName.replace(/\s+/g, '-')}-${paperSize}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
