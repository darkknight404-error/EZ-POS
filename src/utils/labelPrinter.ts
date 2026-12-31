import { CartItem, LabelPaperSize, Order, POSSettings } from '../types/pos';
import { formatDateTime } from './format';

/**
 * Cleanly converts Unicode punctuation/accents to safe thermal-printer ASCII
 * so printers never show stray "?" characters (e.g. from middle dots, dashes, emojis).
 */
export function sanitizePrintText(txt: string): string {
  return (txt || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u00A0\u2000-\u200B\u202F\u205F\u3000]/g, ' ')
    .replace(/[\u00B7\u2022\u2219\u25CF\u25E6]/g, '-')
    .replace(/[\u2013\u2014\u2015\u2212]/g, '-')
    .replace(/[\u00D7]/g, 'x')
    .replace(/[\u2192]/g, '->')
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u2026]/g, '...')
    .replace(/[\u00B2]/g, '2')
    .replace(/[\u00B3]/g, '3')
    .replace(/[^\x20-\x7E\n]/g, '');
}

function padPair(left: string, right: string, cols: number): string {
  const l = sanitizePrintText(left).trim();
  const r = sanitizePrintText(right).trim();
  const gap = cols - l.length - r.length;
  if (gap >= 1) return l + ' '.repeat(gap) + r;
  return `${l.slice(0, Math.max(1, cols - r.length - 1))} ${r}`;
}

function centerLine(text: string, cols: number): string {
  const clean = sanitizePrintText(text).trim();
  if (clean.length >= cols) return clean;
  const leftPad = Math.floor((cols - clean.length) / 2);
  return ' '.repeat(leftPad) + clean;
}

function parseLabelDimensions(size?: LabelPaperSize): { w: number; h: number } {
  switch (size) {
    case '30x20mm':
      return { w: 30, h: 20 };
    case '50x30mm':
      return { w: 50, h: 30 };
    case '58x40mm':
      return { w: 58, h: 40 };
    case '40x30mm':
    default:
      return { w: 40, h: 30 };
  }
}

function wrapLines(text: string, maxChars: number): string[] {
  const words = sanitizePrintText(text).trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (next.length > maxChars && cur) {
      lines.push(cur);
      cur = w.slice(0, maxChars);
    } else {
      cur = next.slice(0, maxChars);
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

export interface LabelStickerItem {
  item: CartItem;
  cupIndex: number;
  cupTotal: number;
}

export interface LabelBuildOptions {
  labelSize?: LabelPaperSize;
  labelProtocol?: 'tspl' | 'escpos';
  paperSize?: '58mm' | '80mm';
  autoCut?: boolean;
  items?: CartItem[];
}

function expandOrderLabels(order: Order, itemsOverride?: CartItem[]): LabelStickerItem[] {
  const source = itemsOverride && itemsOverride.length > 0 ? itemsOverride : order.items;
  const totalStickers = source.reduce((s, it) => s + Math.max(1, Math.round(it.qty || 1)), 0);
  const labels: LabelStickerItem[] = [];
  let idx = 0;
  for (const item of source) {
    const qty = Math.max(1, Math.round(item.qty || 1));
    for (let i = 0; i < qty; i++) {
      idx += 1;
      labels.push({ item, cupIndex: idx, cupTotal: totalStickers });
    }
  }
  return labels;
}

function buildSingleTsplLabel(
  entry: LabelStickerItem,
  order: Order,
  settings: POSSettings,
  opts?: LabelBuildOptions
): Uint8Array {
  const enc = new TextEncoder();
  const { w, h } = parseLabelDimensions(opts?.labelSize);
  const wDots = w * 8;
  const maxChars = w >= 55 ? 30 : w >= 48 ? 26 : w >= 38 ? 22 : 16;
  const { item, cupIndex, cupTotal } = entry;

  const queueValue = order.queueNumber ? `#${order.queueNumber}` : '-';
  const counterText = `(${cupIndex}/${cupTotal})`;
  const customerText = sanitizePrintText(order.customerName || '') || '-';
  const orderNoText = sanitizePrintText(order.orderNumber || '-') || '-';
  const mods =
    item.modifiers && item.modifiers.length > 0
      ? item.modifiers
          .map((m) => (m.qty && m.qty > 1 ? `${m.name} x${m.qty}` : m.name))
          .join(', ')
      : '';
  const itemTitle = `${item.name}${item.variantName ? ` (${item.variantName})` : ''}`;
  const titleLines = wrapLines(itemTitle, maxChars).slice(0, 2);
  const extraLines = [
    ...(mods ? wrapLines(`+ ${mods}`, maxChars).slice(0, 2) : []),
    ...(item.note ? wrapLines(`* ${item.note}`, maxChars).slice(0, 1) : []),
  ];

  const esc = (s: string) => sanitizePrintText(s).replace(/"/g, "'");
  const cmds: string[] = [
    `SIZE ${w} mm,${h} mm`,
    'GAP 2 mm,0 mm',
    'DIRECTION 1',
    'CLS',
    `TEXT 12,12,"2",0,1,1,"${esc(padPair(`Antrian: ${queueValue}`, counterText, maxChars))}"`,
    `TEXT 12,34,"1",0,1,1,"${esc(`No. Pesanan: ${orderNoText}`).slice(0, maxChars + 6)}"`,
    `TEXT 12,52,"1",0,1,1,"${esc(`Pelanggan: ${customerText}`).slice(0, maxChars + 6)}"`,
    `BAR 12,70,${Math.max(80, wDots - 24)},2`,
  ];

  let yDot = 80;
  for (const ln of titleLines) {
    cmds.push(`TEXT 12,${yDot},"3",0,1,1,"${esc(ln)}"`);
    yDot += 28;
  }
  for (const ln of extraLines) {
    cmds.push(`TEXT 12,${yDot},"1",0,1,1,"${esc(ln)}"`);
    yDot += 18;
  }

  const bottomBarY = Math.min(h * 8 - 32, Math.max(yDot + 4, 118));
  cmds.push(`BAR 12,${bottomBarY},${Math.max(80, wDots - 24)},2`);
  const footerText = esc(
    `${settings.outletName || 'EZ POS'} - ${order.orderType || ''}`.replace(/\s*-\s*$/, '')
  ).slice(0, maxChars + 6);
  if (bottomBarY + 8 <= h * 8 - 16) {
    cmds.push(`TEXT 12,${bottomBarY + 8},"1",0,1,1,"${footerText}"`);
  }
  cmds.push('PRINT 1,1');

  return enc.encode(cmds.join('\r\n') + '\r\n');
}

function buildSingleEscPosLabel(
  entry: LabelStickerItem,
  order: Order,
  _settings: POSSettings,
  opts?: LabelBuildOptions
): Uint8Array {
  const enc = new TextEncoder();
  const cols = opts?.paperSize === '80mm' ? 42 : 32;
  const chunks: Uint8Array[] = [];
  const push = (...b: number[]) => chunks.push(new Uint8Array(b));
  const line = (s: string) => chunks.push(enc.encode(`${sanitizePrintText(s)}\n`));
  const sep = () => line('-'.repeat(cols));

  const { item, cupIndex, cupTotal } = entry;
  const queueValue = order.queueNumber ? `#${order.queueNumber}` : '-';
  const counterText = `(${cupIndex}/${cupTotal})`;
  const orderNoText = sanitizePrintText(order.orderNumber || '-') || '-';
  const customerText = sanitizePrintText(order.customerName || '') || '-';
  const mods =
    item.modifiers && item.modifiers.length > 0
      ? `+ ${item.modifiers.map((m) => (m.qty && m.qty > 1 ? `${m.name} x${m.qty}` : m.name)).join(', ')}`
      : '';
  const itemTitle = `${item.name}${item.variantName ? ` (${item.variantName})` : ''}`;

  push(0x1b, 0x40); // Initialize printer
  push(0x1b, 0x61, 0x00, 0x1b, 0x45, 0x00); // Left align, normal weight
  line(padPair(`Antrian: ${queueValue}`, counterText, cols));
  line(`No. Pesanan: ${orderNoText}`.slice(0, cols));
  line(`Pelanggan: ${customerText}`.slice(0, cols));
  if (order.tableName?.trim()) {
    line(`Meja: ${sanitizePrintText(order.tableName)}`.slice(0, cols));
  }

  sep();
  push(0x1b, 0x61, 0x00, 0x1b, 0x45, 0x01); // Left align + space-pad center (bold) matches divider width on all printers
  for (const ln of wrapLines(itemTitle, cols)) {
    line(centerLine(ln, cols));
  }
  push(0x1b, 0x45, 0x00); // Normal weight
  if (mods) {
    for (const ln of wrapLines(mods, cols)) line(centerLine(ln, cols));
  }
  if (item.note) {
    for (const ln of wrapLines(`* ${item.note}`, cols)) line(centerLine(ln, cols));
  }
  sep();

  // Feed slightly and cut EVERY individual label cleanly
  line('\n');
  if (opts?.autoCut !== false) {
    push(0x1d, 0x56, 0x41, 0x03);
  }

  return concatUint8Arrays(chunks);
}

/**
 * Returns one separate print payload per unit/sticker (e.g. (1/2), (2/2))
 * so printers and LAN TCP 9100 receivers output each label individually instead of joined.
 */
export function buildLabelStickerJobs(
  order: Order,
  settings: POSSettings,
  opts?: LabelBuildOptions
): Uint8Array[] {
  const protocol = opts?.labelProtocol || 'tspl';
  const labels = expandOrderLabels(order, opts?.items);
  if (protocol === 'tspl') {
    return labels.map((entry) => buildSingleTsplLabel(entry, order, settings, opts));
  }
  return labels.map((entry) => buildSingleEscPosLabel(entry, order, settings, opts));
}

export function buildLabelStickerBytes(
  order: Order,
  settings: POSSettings,
  opts?: LabelBuildOptions
): Uint8Array {
  return concatUint8Arrays(buildLabelStickerJobs(order, settings, opts));
}

export function buildTestLabelJobs(
  settings: POSSettings,
  opts?: Omit<LabelBuildOptions, 'items'>
): Uint8Array[] {
  const sampleOrder: Order = {
    id: 'test_label',
    orderNumber: 'TES-BERHASIL',
    queueNumber: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    status: 'open',
    orderType: 'Take Away',
    customerName: 'Tes Label',
    guestCount: 1,
    cashierId: 'usr_owner',
    cashierName: 'Kasir',
    items: [
      {
        lineId: 'lbl_1',
        productId: 'prd_1',
        sku: '001',
        name: 'TES BERHASIL',
        note: `Format ${formatDateTime(new Date().toISOString())}`,
        unitPrice: 0,
        cost: 0,
        qty: 1,
      },
    ],
    subtotal: 0,
    discountAmount: 0,
    taxAmount: 0,
    serviceAmount: 0,
    total: 0,
    payments: [],
  };
  return buildLabelStickerJobs(sampleOrder, settings, opts);
}

export function buildTestLabelBytes(
  settings: POSSettings,
  opts?: Omit<LabelBuildOptions, 'items'>
): Uint8Array {
  return concatUint8Arrays(buildTestLabelJobs(settings, opts));
}
