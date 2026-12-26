import { CartItem, LabelPaperSize, Order, POSSettings } from '../types/pos';
import { formatDateTime } from './format';

function sanitizeAscii(txt: string): string {
  return (txt || '').replace(/[^\x20-\x7E\n]/g, '?');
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
  const words = sanitizeAscii(text).trim().split(/\s+/).filter(Boolean);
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

export interface LabelStickerItem {
  item: CartItem;
  cupIndex: number;
  cupTotal: number;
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

export function buildLabelStickerBytes(
  order: Order,
  settings: POSSettings,
  opts?: {
    labelSize?: LabelPaperSize;
    labelProtocol?: 'tspl' | 'escpos';
    paperSize?: '58mm' | '80mm';
    autoCut?: boolean;
    items?: CartItem[];
  }
): Uint8Array {
  const protocol = opts?.labelProtocol || 'tspl';
  const labels = expandOrderLabels(order, opts?.items);
  const enc = new TextEncoder();

  if (protocol === 'tspl') {
    const { w, h } = parseLabelDimensions(opts?.labelSize);
    const maxChars = w >= 55 ? 28 : w >= 48 ? 24 : w >= 38 ? 20 : 15;
    const cmds: string[] = [];

    for (const entry of labels) {
      const { item, cupIndex, cupTotal } = entry;
      const queueLabel = order.queueNumber ? `#${order.queueNumber}` : order.orderNumber;
      const mods =
        item.modifiers && item.modifiers.length > 0
          ? item.modifiers.map((m) => (m.qty && m.qty > 1 ? `${m.name} x${m.qty}` : m.name)).join(', ')
          : '';
      const itemTitle = `${item.name}${item.variantName ? ` (${item.variantName})` : ''}`;
      const titleLines = wrapLines(itemTitle, maxChars).slice(0, 2);
      const extraLines = [
        ...(mods ? wrapLines(`+ ${mods}`, maxChars).slice(0, 2) : []),
        ...(item.note ? wrapLines(`* ${item.note}`, maxChars).slice(0, 1) : []),
      ];

      cmds.push(`SIZE ${w} mm,${h} mm`);
      cmds.push('GAP 2 mm,0 mm');
      cmds.push('DIRECTION 1');
      cmds.push('CLS');
      cmds.push(
        `TEXT 16,14,"2",0,1,1,"${sanitizeAscii(settings.outletName || 'EZ POS').replace(/"/g, "'").slice(0, maxChars)}"`
      );
      cmds.push(
        `TEXT 16,42,"2",0,1,1,"${sanitizeAscii(`${queueLabel}  (${cupIndex}/${cupTotal})`).replace(/"/g, "'")}"`
      );
      let yDot = 74;
      for (const ln of titleLines) {
        cmds.push(`TEXT 16,${yDot},"3",0,1,1,"${ln.replace(/"/g, "'")}"`);
        yDot += 30;
      }
      for (const ln of extraLines) {
        cmds.push(`TEXT 16,${yDot},"1",0,1,1,"${ln.replace(/"/g, "'")}"`);
        yDot += 20;
      }
      if (order.customerName?.trim()) {
        cmds.push(
          `TEXT 16,${Math.max(yDot, h * 8 - 34)},"1",0,1,1,"${sanitizeAscii(`${order.customerName.trim()} · ${order.orderType}`).replace(/"/g, "'").slice(0, maxChars)}"`
        );
      }
      cmds.push('PRINT 1,1');
    }

    return enc.encode(cmds.join('\r\n') + '\r\n');
  }

  // ESC/POS label mode (for 58mm/80mm continuous sticker / thermal mini printers)
  const cols = opts?.paperSize === '80mm' ? 40 : 30;
  const chunks: Uint8Array[] = [];
  const push = (...b: number[]) => chunks.push(new Uint8Array(b));
  const line = (s: string) => chunks.push(enc.encode(`${sanitizeAscii(s)}\n`));

  push(0x1b, 0x40);
  for (const entry of labels) {
    const { item, cupIndex, cupTotal } = entry;
    const queueLabel = order.queueNumber ? `Antrian #${order.queueNumber}` : order.orderNumber;
    const mods =
      item.modifiers && item.modifiers.length > 0
        ? `+ ${item.modifiers.map((m) => (m.qty && m.qty > 1 ? `${m.name} x${m.qty}` : m.name)).join(', ')}`
        : '';

    push(0x1b, 0x61, 0x00, 0x1b, 0x45, 0x01);
    line(`${settings.outletName || 'EZ POS'}`.slice(0, cols));
    push(0x1b, 0x45, 0x00);
    line(`${queueLabel} | ${cupIndex}/${cupTotal}`);
    line('-'.repeat(cols));
    push(0x1b, 0x45, 0x01);
    for (const ln of wrapLines(`${item.name}${item.variantName ? ` (${item.variantName})` : ''}`, cols)) {
      line(ln);
    }
    push(0x1b, 0x45, 0x00);
    if (mods) {
      for (const ln of wrapLines(mods, cols)) line(ln);
    }
    if (item.note) {
      for (const ln of wrapLines(`* ${item.note}`, cols)) line(ln);
    }
    line(`${order.customerName?.trim() || '-'} · ${formatDateTime(order.createdAt)}`.slice(0, cols));
    line('\n');
    if (opts?.autoCut) {
      push(0x1d, 0x56, 0x41, 0x03);
    }
  }

  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

export function buildTestLabelBytes(
  settings: POSSettings,
  opts?: {
    labelSize?: LabelPaperSize;
    labelProtocol?: 'tspl' | 'escpos';
    paperSize?: '58mm' | '80mm';
    autoCut?: boolean;
  }
): Uint8Array {
  const sampleOrder: Order = {
    id: 'test_label',
    orderNumber: 'TEST-LBL',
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
        name: 'Kopi Susu Gula Aren',
        variantName: 'Large',
        modifiers: [{ id: 'm1', name: 'Less Sugar', price: 0 }],
        note: 'Es Sedikit',
        unitPrice: 22000,
        cost: 8000,
        qty: 1,
      },
    ],
    subtotal: 22000,
    discountAmount: 0,
    taxAmount: 0,
    serviceAmount: 0,
    total: 22000,
    payments: [],
  };
  return buildLabelStickerBytes(sampleOrder, settings, opts);
}
