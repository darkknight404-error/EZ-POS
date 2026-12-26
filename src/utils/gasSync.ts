import { Expense, Order, Product, Shift } from '../types/pos';

const SYNC_QUEUE_KEY = 'ezpos_gas_sync_queue_v1';

export interface SyncQueueItem {
  id: string;
  action: 'order' | 'shift' | 'expense' | 'products';
  payload: unknown;
  createdAt: string;
}

export const GOOGLE_APPS_SCRIPT_TEMPLATE = `// Tempel script ini di Google Apps Script (script.google.com) -> Deploy sebagai Web App
function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents || '{}');
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var action = body.action || 'ping';

    if (action === 'ping') {
      return ContentService.createTextOutput(JSON.stringify({ ok: true, message: 'Terhubung ke Google Sheets!' }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'send_otp') {
      var email = body.email;
      var code = body.otp || body.otpCode;
      if (email && code) {
        MailApp.sendEmail({
          to: email,
          subject: '[EZ POS] Kode OTP Otorisasi: ' + code,
          body: 'Kode OTP Anda: ' + code + '\\nOrder: ' + (body.orderNumber || '-') + '\\nAksi: ' + (body.actionType || '-') + '\\nKasir: ' + (body.cashierName || '-')
        });
      }
      return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
    }

    var sheetName = action === 'order' ? 'Orders' : action === 'shift' ? 'Shifts' : action === 'expense' ? 'Expenses' : 'Products';
    var sheet = ss.getSheetByName(sheetName) || ss.insertSheet(sheetName);
    sheet.appendRow([new Date().toISOString(), action, JSON.stringify(body.payload || {})]);
    return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}`;

export function loadSyncQueue(): SyncQueueItem[] {
  try {
    const raw = localStorage.getItem(SYNC_QUEUE_KEY);
    return raw ? (JSON.parse(raw) as SyncQueueItem[]) : [];
  } catch {
    return [];
  }
}

function saveSyncQueue(items: SyncQueueItem[]): void {
  try {
    localStorage.setItem(SYNC_QUEUE_KEY, JSON.stringify(items));
  } catch {
    // ignore
  }
}

function enqueueSync(action: SyncQueueItem['action'], payload: unknown): void {
  const queue = loadSyncQueue();
  queue.push({
    id: `${action}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    action,
    payload,
    createdAt: new Date().toISOString(),
  });
  saveSyncQueue(queue.slice(-200));
}

async function postToGAS(webhookUrl: string, body: Record<string, unknown>): Promise<boolean> {
  if (!webhookUrl || !webhookUrl.startsWith('http')) return false;
  try {
    await fetch(webhookUrl, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
    });
    return true;
  } catch {
    return false;
  }
}

export async function testGASConnection(
  webhookUrl: string
): Promise<{ ok: boolean; message: string }> {
  const url = webhookUrl.trim();
  if (!url) {
    return { ok: false, message: 'URL Google Apps Script belum diisi.' };
  }
  if (!url.startsWith('https://')) {
    return { ok: false, message: 'URL Google Apps Script harus diawali https://.' };
  }
  const sent = await postToGAS(url, { action: 'ping', timestamp: new Date().toISOString() });
  return sent
    ? { ok: true, message: 'Permintaan uji koneksi terkirim ke Google Apps Script.' }
    : { ok: false, message: 'Gagal menghubungi URL Google Apps Script.' };
}

export async function sendOtpViaGAS(
  webhookUrl: string,
  params: {
    email: string;
    otpCode: string;
    orderNumber: string;
    actionType: string;
    cashierName?: string;
    outletName?: string;
  }
): Promise<{ ok: boolean; message: string; simulated?: boolean }> {
  const cleanUrl = (webhookUrl || '').trim();
  if (!cleanUrl || !params.email?.trim()) {
    return {
      ok: true,
      simulated: true,
      message: 'Mode OTP Lokal aktif (URL GAS belum dikonfigurasi).',
    };
  }
  const ok = await postToGAS(cleanUrl, {
    action: 'send_otp',
    email: params.email.trim(),
    otp: params.otpCode,
    otpCode: params.otpCode,
    orderNumber: params.orderNumber,
    actionType: params.actionType,
    cashierName: params.cashierName || 'Kasir',
    outletName: params.outletName || 'EZ POS',
  });
  return ok
    ? { ok: true, simulated: false, message: `OTP dikirim ke ${params.email.trim()}` }
    : {
        ok: false,
        simulated: true,
        message: 'Gagal kirim email via GAS; gunakan OTP demo lokal.',
      };
}

export async function syncOrderToGAS(webhookUrl: string, order: Order): Promise<boolean> {
  if (!webhookUrl?.trim()) {
    enqueueSync('order', order);
    return false;
  }
  const ok = await postToGAS(webhookUrl.trim(), { action: 'order', payload: order });
  if (!ok) enqueueSync('order', order);
  return ok;
}

export async function syncShiftToGAS(webhookUrl: string, shift: Shift): Promise<boolean> {
  if (!webhookUrl?.trim()) {
    enqueueSync('shift', shift);
    return false;
  }
  const ok = await postToGAS(webhookUrl.trim(), { action: 'shift', payload: shift });
  if (!ok) enqueueSync('shift', shift);
  return ok;
}

export async function syncExpenseToGAS(webhookUrl: string, expense: Expense): Promise<boolean> {
  if (!webhookUrl?.trim()) {
    enqueueSync('expense', expense);
    return false;
  }
  const ok = await postToGAS(webhookUrl.trim(), { action: 'expense', payload: expense });
  if (!ok) enqueueSync('expense', expense);
  return ok;
}

export async function syncProductsToGAS(
  webhookUrl: string,
  products: Product[]
): Promise<{ ok: boolean; message: string }> {
  if (!webhookUrl?.trim()) {
    enqueueSync('products', products);
    return { ok: false, message: 'URL Google Apps Script belum diatur.' };
  }
  const ok = await postToGAS(webhookUrl.trim(), { action: 'products', payload: products });
  if (!ok) {
    enqueueSync('products', products);
    return { ok: false, message: 'Gagal sinkronisasi katalog ke Google Sheets.' };
  }
  return { ok: true, message: 'Katalog produk berhasil dikirim ke Google Sheets.' };
}

export async function flushSyncQueue(
  webhookUrl: string
): Promise<{ synced: number; remaining: number }> {
  const queue = loadSyncQueue();
  if (!webhookUrl?.trim() || queue.length === 0) {
    return { synced: 0, remaining: queue.length };
  }
  const remaining: SyncQueueItem[] = [];
  let synced = 0;
  for (const item of queue) {
    const ok = await postToGAS(webhookUrl.trim(), {
      action: item.action,
      payload: item.payload,
    });
    if (ok) synced++;
    else remaining.push(item);
  }
  saveSyncQueue(remaining);
  return { synced, remaining: remaining.length };
}
