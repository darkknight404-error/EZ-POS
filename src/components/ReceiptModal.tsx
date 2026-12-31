import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ExternalLink,
  Loader2,
  MessageCircle,
  Printer,
  Share2,
  X,
} from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { Order } from '../types/pos';
import { getBluetoothPrefs, useBluetoothPrinter } from '../utils/bluetoothPrinter';
import { getBusinessFeatures } from '../utils/businessMode';
import {
  calcCartLineDiscount,
  formatDateTime,
  formatModifierLabel,
  formatRupiah,
  getOrderStaffLabel,
} from '../utils/format';
import { createThermalReceiptPDFFile } from '../utils/pdfReceipt';
import {
  dispatchBytesToSlot,
  dispatchMultipleJobsToSlot,
  dispatchOrderToMainSlot,
  isBluetoothModule,
  resolvePrinterSlotConfig,
} from '../utils/printerDispatcher';
import {
  buildEscPosOrderReceipt,
  buildEscPosSpkTicket,
} from '../utils/bluetoothPrinter';
import { buildLabelStickerJobs } from '../utils/labelPrinter';
import {
  formatPrintSpecSummary,
  getOrderPaidTotal,
  getOrderRemainingBalance,
  getSpkStatusMeta,
  isPercetakanSpkOrDpOrder,
} from '../utils/printing';
import { QRCodeSVG } from './QRCodeSVG';

interface ReceiptModalProps {
  order: Order | null;
  isPreBill?: boolean;
  startInPreview?: boolean;
  mode?: 'receipt' | 'spk';
  onClose: () => void;
}

function formatWaPhone(raw?: string): string {
  const digits = (raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('62')) return digits;
  return digits;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  order,
  isPreBill = false,
  startInPreview = false,
  mode = 'receipt',
  onClose,
}) => {
  const { state, notify, triggerPrinterAlert } = usePOS();
  const bt = useBluetoothPrinter();
  const [showPreview, setShowPreview] = useState(startInPreview || isPreBill);
  const [viewMode, setViewMode] = useState<'receipt' | 'spk'>(mode);
  const [sharingWa, setSharingWa] = useState(false);
  const [printingMain, setPrintingMain] = useState(false);
  const [hasPrinted, setHasPrinted] = useState(false);
  const [waFallbackUrl, setWaFallbackUrl] = useState<string | null>(null);

  const mainSlot = useMemo(
    () => resolvePrinterSlotConfig(state.settings, 'main', state.printerAreas),
    [state.settings, state.printerAreas]
  );
  const paperSize: '58mm' | '80mm' = mainSlot.paperSize || '58mm';

  useEffect(() => {
    setShowPreview(startInPreview || isPreBill);
    setViewMode(mode);
    setHasPrinted(false);
    setWaFallbackUrl(null);
  }, [order?.id, startInPreview, isPreBill, mode]);

  if (!order) return null;

  const hasQris =
    !isPreBill &&
    state.settings.showQrisOnReceipt !== false &&
    (order.paymentMethod === 'QRIS' || order.payments.some((p) => p.method === 'QRIS'));
  const hasGoogleReview =
    state.settings.showGoogleReviewOnReceipt !== false &&
    Boolean(state.settings.googleReviewUrl?.trim());
  const showCashierAndTime = state.settings.showCashierAndTimeOnReceipt !== false;
  const { supportsGuestCount, supportsSpkAndDp } = getBusinessFeatures(state.settings);
  const paidTotal = getOrderPaidTotal(order);
  const remainingBalance = getOrderRemainingBalance(order);
  const isDpOrReceivable =
    remainingBalance > 0 || order.paymentStatus === 'dp' || order.paymentStatus === 'unpaid';
  const hasSpkCapability = supportsSpkAndDp || isPercetakanSpkOrDpOrder(order);

  const cashierDisplay = order.cashierName || getOrderStaffLabel(order) || 'Kasir';

  const handlePrimaryPrint = async (overrideMode?: 'receipt' | 'spk') => {
    const activeMode = overrideMode || viewMode;
    setPrintingMain(true);
    try {
      let res: { ok: boolean; message: string; noPrinterConnected?: boolean };
      if (activeMode === 'spk') {
        const btPrefs = getBluetoothPrefs();
        const bytes = buildEscPosSpkTicket(order, state.settings, mainSlot.paperSize, {
          ...btPrefs,
          paperSize: mainSlot.paperSize,
          autoCut: mainSlot.autoCut !== false,
          autoDisconnectAfterPrint: Boolean(mainSlot.disconnectAfterPrint),
        });
        res = await dispatchBytesToSlot(mainSlot, bytes, 'Tiket SPK Produksi');
      } else if (
        isPreBill &&
        state.settings.billPrinterDeviceId &&
        isBluetoothModule(mainSlot.printerModule)
      ) {
        const billSlot = {
          ...mainSlot,
          bluetoothDeviceId: state.settings.billPrinterDeviceId,
        };
        const btPrefs = getBluetoothPrefs();
        if (billSlot.printerType === 'label') {
          const jobs = buildLabelStickerJobs(order, state.settings, {
            labelSize: billSlot.labelSize || '40x30mm',
            labelProtocol: billSlot.labelProtocol || 'tspl',
            paperSize: billSlot.paperSize,
            autoCut: billSlot.autoCut !== false,
          });
          res = await dispatchMultipleJobsToSlot(billSlot, jobs, 'Bill / Tagihan');
        } else {
          const bytes = buildEscPosOrderReceipt(order, state.settings, billSlot.paperSize, true, {
            ...btPrefs,
            paperSize: billSlot.paperSize,
            autoCut: billSlot.autoCut !== false,
            autoDisconnectAfterPrint: Boolean(billSlot.disconnectAfterPrint),
          });
          res = await dispatchBytesToSlot(billSlot, bytes, 'Bill / Tagihan');
        }
      } else {
        res = await dispatchOrderToMainSlot(order, state.settings, state.printerAreas, isPreBill);
      }
      notify(res.message, res.ok ? 'success' : res.noPrinterConnected ? 'info' : 'error');
      if (res.ok) {
        setHasPrinted(true);
      } else if (!res.noPrinterConnected) {
        triggerPrinterAlert(res.message);
      }
    } finally {
      setPrintingMain(false);
    }
  };

  const handleShareWhatsApp = async () => {
    setSharingWa(true);
    setWaFallbackUrl(null);
    try {
      const { file, blob, filename } = await createThermalReceiptPDFFile(
        order,
        state.settings,
        paperSize,
        isPreBill
      );

      const linkedCust = order.customerId
        ? state.customers.find((c) => c.id === order.customerId)
        : undefined;
      const waPhone = formatWaPhone(order.customerPhone || linkedCust?.phone);
      const waMessage = `Terima kasih telah berbelanja di ${state.settings.outletName}, belanjaanmu sebesar ${formatRupiah(order.total)} (No. ${order.orderNumber}). Lampirkan/simpan PDF struk transaksi Anda.`;

      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [file] })
      ) {
        try {
          await navigator.share({
            title: `Struk ${order.orderNumber} - ${state.settings.outletName}`,
            text: waMessage,
            files: [file],
          });
          notify('Struk PDF siap dibagikan ke WhatsApp.', 'success');
          return;
        } catch (err) {
          if ((err as Error)?.name === 'AbortError') {
            return;
          }
        }
      }

      const pdfUrl = URL.createObjectURL(blob);
      const dlLink = document.createElement('a');
      dlLink.href = pdfUrl;
      dlLink.download = filename;
      document.body.appendChild(dlLink);
      dlLink.click();
      document.body.removeChild(dlLink);
      URL.revokeObjectURL(pdfUrl);

      const encodedText = encodeURIComponent(waMessage);
      const waUrl = waPhone
        ? `https://wa.me/${waPhone}?text=${encodedText}`
        : `https://wa.me/?text=${encodedText}`;
      setWaFallbackUrl(waUrl);

      const waAnchor = document.createElement('a');
      waAnchor.href = waUrl;
      waAnchor.target = '_blank';
      waAnchor.rel = 'noopener noreferrer';
      document.body.appendChild(waAnchor);
      waAnchor.click();
      document.body.removeChild(waAnchor);

      notify(
        'PDF struk diunduh & pesan WhatsApp siap — lampirkan file PDF tersebut di chat WA.',
        'success'
      );
    } catch {
      notify('Gagal menyiapkan PDF struk untuk WhatsApp.', 'error');
    } finally {
      setSharingWa(false);
    }
  };

  const isPrintBusy = bt.printing || bt.connecting || printingMain;
  const printButtonText = bt.connecting
    ? 'Menyambung...'
    : isPrintBusy
    ? 'Mencetak...'
    : viewMode === 'spk'
    ? hasPrinted
      ? 'REPRINT SPK'
      : 'PRINT SPK'
    : hasPrinted
    ? isPreBill
      ? 'REPRINT BILL'
      : 'REPRINT STRUK'
    : isPreBill
    ? 'PRINT BILL'
    : 'PRINT STRUK';

  const totalBayarAmount = isDpOrReceivable ? paidTotal : order.total + (order.changeAmount || 0);
  const hasDirectThermalPrinter =
    !isBluetoothModule(mainSlot.printerModule) || bt.connected;

  const handleQuickShareReceipt = async () => {
    const receiptSummary = [
      `*${state.settings.outletName}*`,
      `No. Order: ${order.orderNumber}`,
      `Total: ${formatRupiah(order.total)}`,
      `Bayar (${order.paymentMethod || '-'}): ${formatRupiah(totalBayarAmount)}`,
      `Kembalian: ${formatRupiah(order.changeAmount || 0)}`,
      '',
      'Terima kasih telah berbelanja!',
    ].join('\n');

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `Struk ${order.orderNumber} - ${state.settings.outletName}`,
          text: receiptSummary,
        });
        return;
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
      }
    }

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(receiptSummary);
        notify('Ringkasan struk disalin ke clipboard.', 'success');
        return;
      }
    } catch {
      // fall through to preview
    }
    setShowPreview(true);
  };

  // Post-payment popup before opening receipt preview (EZ POS Cobalt Theme)
  if (!showPreview) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4">
        <div className="w-full max-w-lg rounded-2xl bg-white border border-blue-200/75 shadow-2xl p-6 sm:p-7 text-center space-y-5">
          {/* Cobalt Checkmark Badge */}
          <div className="w-16 h-16 rounded-full bg-[#1d5bd6] text-white flex items-center justify-center mx-auto shadow-sm">
            <Check className="w-8 h-8 stroke-[3]" />
          </div>

          {/* Title & Order Number */}
          <div>
            <h3 className="text-xl font-extrabold text-[#1d5bd6]">
              {order.paymentStatus === 'unpaid'
                ? 'Order Piutang & SPK Disimpan'
                : isDpOrReceivable
                ? 'DP & SPK Berhasil Dicatat'
                : 'Pembayaran Berhasil'}
            </h3>
            <p className="text-xs font-medium text-slate-500 mt-1 font-mono-num">
              Order : {order.orderNumber}
              {order.spkNumber ? ` · ${order.spkNumber}` : ''}
            </p>
          </div>

          {/* 3-Column Summary Card: Total | Bayar | Kembalian (atau Sisa Piutang) */}
          <div className="rounded-2xl border border-blue-200/60 bg-blue-50/40 grid grid-cols-3 divide-x divide-blue-200/55 overflow-hidden">
            <div className="px-2.5 py-3.5">
              <p className="text-xs font-medium text-slate-500">Total</p>
              <p className="text-sm sm:text-base font-extrabold font-mono-num text-slate-900 mt-1 truncate">
                {formatRupiah(order.total)}
              </p>
            </div>
            <div className="px-2.5 py-3.5">
              <p className="text-xs font-medium text-slate-500">
                {isDpOrReceivable ? 'Dibayar (DP)' : 'Bayar'}
              </p>
              <p className="text-sm sm:text-base font-extrabold font-mono-num text-slate-900 mt-1 truncate">
                {formatRupiah(totalBayarAmount)}
              </p>
            </div>
            <div className="px-2.5 py-3.5">
              <p
                className={`text-xs font-medium ${
                  isDpOrReceivable ? 'text-amber-700' : 'text-[#1d5bd6]'
                }`}
              >
                {isDpOrReceivable ? 'Sisa Piutang' : 'Kembalian'}
              </p>
              <p
                className={`text-sm sm:text-base font-extrabold font-mono-num mt-1 truncate ${
                  isDpOrReceivable ? 'text-amber-700' : 'text-[#1d5bd6]'
                }`}
              >
                {formatRupiah(isDpOrReceivable ? remainingBalance : order.changeAmount || 0)}
              </p>
            </div>
          </div>

          {/* Fallback Direct WhatsApp Link Banner */}
          {waFallbackUrl && (
            <div className="rounded-xl px-3.5 py-2.5 bg-emerald-50 border border-emerald-300/70 flex items-center justify-between gap-2 text-xs text-left">
              <span className="text-emerald-900 font-semibold">
                PDF terunduh. Kirim ke WhatsApp:
              </span>
              <a
                href={waFallbackUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 font-bold shrink-0"
              >
                <span>Buka WA</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          )}

          {/* Action Row: Print Struk | Kirim Struk via WhatsApp | Share */}
          <div className="flex flex-col sm:flex-row items-stretch gap-2.5">
            <button
              type="button"
              disabled={isPrintBusy}
              onClick={() => {
                if (hasDirectThermalPrinter) {
                  void handlePrimaryPrint();
                } else {
                  setShowPreview(true);
                }
              }}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-blue-200/70 bg-white hover:border-[#1d5bd6] hover:bg-blue-50/40 px-3.5 py-3 text-xs font-bold text-slate-800 transition-colors min-h-[46px] disabled:opacity-60"
            >
              {isPrintBusy ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#1d5bd6]" />
              ) : (
                <Printer className="w-4 h-4 text-slate-700" />
              )}
              <span>{hasDirectThermalPrinter && hasPrinted ? 'Reprint Struk' : 'Print Struk'}</span>
            </button>

            <div className="flex items-stretch gap-2 flex-1">
              <button
                type="button"
                onClick={handleShareWhatsApp}
                disabled={sharingWa}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-blue-200/70 bg-white hover:border-[#1d5bd6] hover:bg-blue-50/40 px-3 py-3 text-xs font-bold text-slate-800 transition-colors min-h-[46px] disabled:opacity-60"
              >
                {sharingWa ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#1d5bd6]" />
                ) : (
                  <MessageCircle className="w-4 h-4 text-[#1d5bd6]" />
                )}
                <span className="truncate">
                  {sharingWa ? 'Menyiapkan...' : 'Kirim Struk via WhatsApp'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleQuickShareReceipt}
                className="w-12 rounded-xl border border-blue-200/70 bg-white hover:border-[#1d5bd6] hover:bg-blue-50/40 flex items-center justify-center text-[#1d5bd6] transition-colors shrink-0 min-h-[46px]"
                title="Bagikan Ringkasan Struk"
                aria-label="Bagikan Ringkasan Struk"
              >
                <Share2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Primary Full-Width Selesai Button + Secondary Preview Link */}
          <div className="space-y-2">
            <button
              type="button"
              onClick={onClose}
              className="w-full rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white py-3.5 text-sm font-extrabold transition-colors min-h-[48px] shadow-xs"
            >
              Selesai
            </button>
            <div className="flex items-center justify-center gap-4">
              <button
                type="button"
                onClick={() => {
                  setViewMode('receipt');
                  setShowPreview(true);
                }}
                className="text-[11px] font-semibold text-slate-500 hover:text-[#1d5bd6] hover:underline"
              >
                Lihat Pratinjau Struk / Nota
              </button>
              {hasSpkCapability && (
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('spk');
                    setShowPreview(true);
                  }}
                  className="text-[11px] font-bold text-[#1d5bd6] hover:underline"
                >
                  Pratinjau &amp; Cetak Tiket SPK
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-3 sm:p-4">
      <div className="w-full max-w-xl max-h-[94vh] rounded-2xl bg-white border border-blue-200/75 shadow-2xl flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 py-3.5 border-b border-blue-200/50 bg-blue-50/40 flex items-center justify-between gap-3 shrink-0">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {viewMode === 'spk'
                ? 'Pratinjau Tiket SPK Produksi'
                : isPreBill
                ? 'Pratinjau Cetak Bill / Nota DP'
                : 'Pratinjau Struk'}
            </h3>
            <p className="text-xs text-slate-500 font-mono-num">
              {viewMode === 'spk' ? order.spkNumber || order.orderNumber : order.orderNumber} ·{' '}
              {paperSize}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {hasSpkCapability && (
              <div className="flex items-center rounded-lg border border-blue-200 bg-white p-0.5 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setViewMode('receipt')}
                  className={`px-2.5 py-1 rounded-md transition ${
                    viewMode === 'receipt'
                      ? 'bg-[#1d5bd6] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Struk
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('spk')}
                  className={`px-2.5 py-1 rounded-md transition ${
                    viewMode === 'spk'
                      ? 'bg-[#1d5bd6] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  SPK
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-white"
              aria-label="Tutup pratinjau"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Thermal Receipt Scroll Area */}
        <div className="flex-1 min-h-0 overflow-y-auto pos-scroll overscroll-contain bg-slate-100 p-4 sm:p-6">
          {(() => {
            const tpl = state.settings.receiptTemplate || 'classic';
            const fontSize = state.settings.receiptFontSize || 'normal';
            const fontFamily = state.settings.receiptFontFamily || 'mono';
            const isCompact = tpl === 'compact';
            const isModern = tpl === 'modern';
            const isWarung = tpl === 'warung';
            const fontClass =
              fontFamily === 'sans'
                ? 'font-sans'
                : fontFamily === 'serif'
                ? 'font-serif'
                : 'font-mono-num';
            const sizeClass =
              fontSize === 'small'
                ? 'text-[10px]'
                : fontSize === 'large'
                ? 'text-[13px]'
                : 'text-xs';
            const dividerClass = isModern
              ? 'border-b-2 border-slate-900'
              : isCompact
              ? 'border-b border-dotted border-slate-400'
              : 'border-b border-dashed border-slate-400';
            const warungSavings =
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
            return (
          <div
            id="thermal-receipt-print"
            className={`mx-auto h-fit bg-white text-slate-900 shadow-md border border-slate-200/90 ${
              isCompact ? 'px-3 py-3.5 leading-snug' : 'px-4 py-5 leading-relaxed'
            } ${fontClass} ${sizeClass} ${
              paperSize === '58mm' ? 'w-[252px]' : 'w-[336px]'
            }`}
          >
            {viewMode === 'spk' ? (
              <>
                <div className="text-center pb-2.5 mb-2.5 border-b border-dashed border-slate-400">
                  <p className="text-sm font-extrabold tracking-tight">
                    {state.settings.outletName}
                  </p>
                  <p className="text-xs font-extrabold tracking-wider mt-1">
                    SURAT PERINTAH KERJA (SPK)
                  </p>
                  <p className="text-xs font-bold text-[#1d5bd6]">
                    {order.spkNumber || `SPK-${order.orderNumber}`}
                  </p>
                </div>

                <div className="space-y-1 text-[11px] pb-2.5 mb-2.5 border-b border-dashed border-slate-400">
                  <div className="grid grid-cols-[68px_10px_1fr] items-baseline">
                    <span className="text-slate-500">Order</span>
                    <span className="text-slate-500 text-center">:</span>
                    <span className="font-bold">{order.orderNumber}</span>
                  </div>
                  <div className="grid grid-cols-[68px_10px_1fr] items-baseline">
                    <span className="text-slate-500">Masuk</span>
                    <span className="text-slate-500 text-center">:</span>
                    <span>{formatDateTime(order.createdAt)}</span>
                  </div>
                  <div className="grid grid-cols-[68px_10px_1fr] items-baseline">
                    <span className="text-slate-500">Pelanggan</span>
                    <span className="text-slate-500 text-center">:</span>
                    <span className="font-bold break-words">
                      {order.customerName?.trim() || 'Umum'}
                    </span>
                  </div>
                  <div className="grid grid-cols-[68px_10px_1fr] items-baseline">
                    <span className="text-slate-500">Status</span>
                    <span className="text-slate-500 text-center">:</span>
                    <span className="font-bold">{getSpkStatusMeta(order.spkStatus).label}</span>
                  </div>
                  {order.spkDeadline && (
                    <div className="grid grid-cols-[68px_10px_1fr] items-baseline">
                      <span className="text-slate-500">Deadline</span>
                      <span className="text-slate-500 text-center">:</span>
                      <span className="font-bold">{order.spkDeadline.replace('T', ' ')}</span>
                    </div>
                  )}
                  {order.spkOperator && (
                    <div className="grid grid-cols-[68px_10px_1fr] items-baseline">
                      <span className="text-slate-500">Operator</span>
                      <span className="text-slate-500 text-center">:</span>
                      <span>{order.spkOperator}</span>
                    </div>
                  )}
                </div>

                {order.queueNumber ? (
                  <div className="text-center pb-2.5 mb-2.5 border-b border-dashed border-slate-400">
                    <p className="text-xs font-extrabold tracking-wide text-slate-900">
                      Antrian : {order.queueNumber}
                    </p>
                  </div>
                ) : null}

                <div className="space-y-2.5 pb-2.5 mb-2.5 border-b border-dashed border-slate-400">
                  {order.items.map((it) => {
                    const spec = formatPrintSpecSummary(it);
                    return (
                      <div key={it.lineId} className="space-y-0.5">
                        <p className="font-extrabold break-words">
                          {it.qty}x {it.name}
                        </p>
                        {spec ? (
                          <p className="text-[11px] font-semibold text-slate-800 pl-2">
                            Spec: {spec}
                          </p>
                        ) : it.variantName ? (
                          <p className="text-[11px] text-slate-700 pl-2">Varian: {it.variantName}</p>
                        ) : null}
                        {it.modifiers && it.modifiers.length > 0 && (
                          <p className="text-[10px] text-slate-700 pl-2">
                            Finishing: {it.modifiers.map((m) => formatModifierLabel(m)).join(', ')}
                          </p>
                        )}
                        {it.note && (
                          <p className="text-[10px] font-semibold text-slate-800 pl-2">
                            *Ket: {it.note}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>

                {(order.spkNotes?.trim() || order.notes?.trim()) && (
                  <div className="text-[11px] pb-2.5 mb-2.5 border-b border-dashed border-slate-400 space-y-1">
                    {order.spkNotes?.trim() && (
                      <p>
                        <strong>Catatan Produksi:</strong> {order.spkNotes.trim()}
                      </p>
                    )}
                    {order.notes?.trim() && (
                      <p>
                        <strong>Catatan Order:</strong> {order.notes.trim()}
                      </p>
                    )}
                  </div>
                )}

                <div className="text-[11px] space-y-2">
                  <div className="flex justify-between font-bold">
                    <span>Pembayaran</span>
                    <span>
                      {remainingBalance > 0
                        ? `PIUTANG ${formatRupiah(remainingBalance)}`
                        : 'LUNAS'}
                    </span>
                  </div>
                  <p className="pt-2 text-[10px] text-slate-600 text-center">
                    QC / Paraf Operator : ________________
                  </p>
                </div>
              </>
            ) : (
              <>
            {/* Top QRIS Barcode (only when paid via QRIS) */}
            {hasQris && (
              <div className="text-center pb-3 mb-3 border-b border-dashed border-slate-400">
                <p className="font-bold text-[11px] mb-1.5">SCAN QRIS PEMBAYARAN</p>
                <div className="inline-block p-1.5 bg-white border border-slate-200">
                  {state.settings.qrisImage ? (
                    <img
                      src={state.settings.qrisImage}
                      alt="QRIS"
                      className="w-32 h-32 object-contain mx-auto"
                    />
                  ) : (
                    <QRCodeSVG
                      value={`00020101021126570011ID.CO.QRIS.WWW0118936009143000000000520458125303360540${Math.round(
                        order.total
                      )}5802ID5912${(state.settings.qrisMerchantName || 'EZPOS').slice(0, 12)}6304EZ01`}
                      size={124}
                    />
                  )}
                </div>
                <p className="text-[10px] text-slate-600 mt-1">
                  {state.settings.qrisMerchantName || state.settings.outletName}
                </p>
              </div>
            )}

            {/* Outlet Info */}
            <div className={`text-center pb-2.5 mb-2.5 ${dividerClass}`}>
              {state.settings.outletLogo && state.settings.showLogoOnReceipt !== false && (
                <img
                  src={state.settings.outletLogo}
                  alt={state.settings.outletName}
                  className="max-h-14 max-w-[140px] object-contain mx-auto mb-1.5"
                />
              )}
              <p className={`${isModern ? 'text-base tracking-wide' : 'text-sm tracking-tight'} font-extrabold`}>
                {state.settings.outletName}
              </p>
              {!isCompact && (
                <p className="text-[11px] text-slate-600 break-words">
                  {state.settings.outletAddress}
                </p>
              )}
              {state.settings.outletPhone && (
                <p className="text-[11px] text-slate-600">Telp: {state.settings.outletPhone}</p>
              )}
              {isPreBill && (
                <p className="mt-1.5 font-bold text-xs tracking-wider">*** TAGIHAN / BILL ***</p>
              )}
            </div>

            {/* Order Metadata (Aligned colons ':' vertically) */}
            <div className={`space-y-1 text-[11px] pb-2.5 mb-2.5 ${dividerClass}`}>
              <div className="grid grid-cols-[68px_10px_1fr] items-baseline">
                <span className="text-slate-500">Order</span>
                <span className="text-slate-500 text-center">:</span>
                <span className="font-bold break-all">{order.orderNumber}</span>
              </div>
              {order.spkNumber && (
                <div className="grid grid-cols-[68px_10px_1fr] items-baseline">
                  <span className="text-slate-500">No. SPK</span>
                  <span className="text-slate-500 text-center">:</span>
                  <span className="font-bold break-all">{order.spkNumber}</span>
                </div>
              )}
              {showCashierAndTime && (
                <div className="grid grid-cols-[68px_10px_1fr] items-baseline">
                  <span className="text-slate-500">Waktu</span>
                  <span className="text-slate-500 text-center">:</span>
                  <span>{formatDateTime(order.paidAt || order.createdAt)}</span>
                </div>
              )}
              <div className="grid grid-cols-[68px_10px_1fr] items-baseline">
                <span className="text-slate-500">Kasir</span>
                <span className="text-slate-500 text-center">:</span>
                <span className="break-words">{cashierDisplay}</span>
              </div>
              <div className="grid grid-cols-[68px_10px_1fr] items-baseline">
                <span className="text-slate-500">Tipe</span>
                <span className="text-slate-500 text-center">:</span>
                <span>
                  {order.tableName ? `${order.orderType} (${order.tableName})` : order.orderType}
                </span>
              </div>
              <div className="grid grid-cols-[68px_10px_1fr] items-baseline">
                <span className="text-slate-500">Pelanggan</span>
                <span className="text-slate-500 text-center">:</span>
                <span className="break-words">
                  {order.customerName?.trim() || '-'}
                  {supportsGuestCount ? ` (${order.guestCount})` : ''}
                </span>
              </div>
              {order.spkDeadline && (
                <div className="grid grid-cols-[68px_10px_1fr] items-baseline">
                  <span className="text-slate-500">Deadline</span>
                  <span className="text-slate-500 text-center">:</span>
                  <span>{order.spkDeadline.replace('T', ' ')}</span>
                </div>
              )}
              {order.notes?.trim() && (
                <div className="pt-1 text-[10px] text-slate-700 whitespace-pre-line break-words">
                  Catatan : {order.notes.trim()}
                </div>
              )}
            </div>

            {/* Queue Number Centered Between Header & Items */}
            {order.queueNumber ? (
              <div className="text-center pb-2.5 mb-2.5 border-b border-dashed border-slate-400">
                <p className="text-xs font-extrabold tracking-wide text-slate-900">
                  Antrian : {order.queueNumber}
                </p>
              </div>
            ) : null}

            {/* Items (No per-item 'Input:' clutter) */}
            <div className={`${isCompact ? 'space-y-1.5' : 'space-y-2'} pb-2.5 mb-2.5 ${dividerClass}`}>
              {order.items.map((it) => {
                const lineDisc = calcCartLineDiscount(it);
                const spec = formatPrintSpecSummary(it);
                const origPrice = it.originalUnitPrice || it.unitPrice;
                const savedFromPrice =
                  !it.isPointReward && !it.isPromoGift && origPrice > it.unitPrice
                    ? (origPrice - it.unitPrice) * it.qty
                    : 0;
                return (
                  <div key={it.lineId}>
                    <p className="font-bold break-words">
                      {it.name}
                      {!spec && it.variantName ? ` (${it.variantName})` : ''}
                      {it.unitName ? ` [${it.unitName}]` : ''}
                    </p>
                    {spec && (
                      <p className="text-[10px] text-slate-700">{spec}</p>
                    )}
                    {it.modifiers && it.modifiers.length > 0 && (
                      <p className="text-[10px] text-slate-600">
                        +{' '}
                        {it.modifiers
                          .map((m) => {
                            const modTotal = m.price * (m.qty || 1);
                            const label = formatModifierLabel(m);
                            return modTotal > 0 ? `${label} (+${formatRupiah(modTotal)})` : label;
                          })
                          .join(', ')}
                      </p>
                    )}
                    {it.note && (
                      <p className="text-[10px] text-slate-600 whitespace-pre-line">
                        * {it.note}
                      </p>
                    )}
                    <div className="flex justify-between gap-2 text-[11px]">
                      <span className="whitespace-nowrap">
                        {it.isPointReward
                          ? `${it.qty}x Hadiah (-${it.pointsCost || 0} Poin)`
                          : it.isPromoGift
                          ? `${it.qty}x Promo Gratis`
                          : `${it.qty}${it.unitName ? ` ${it.unitName}` : ''} x ${formatRupiah(it.unitPrice)}`}
                        {it.isNegotiated && (
                          <span className="ml-1 text-[9px] font-bold uppercase text-amber-700">
                            [Nego]
                          </span>
                        )}
                        {!it.isNegotiated && it.appliedWholesaleMinQty && (
                          <span className="ml-1 text-[9px] font-bold uppercase text-emerald-700">
                            [Grosir]
                          </span>
                        )}
                      </span>
                      <span className="font-semibold whitespace-nowrap">
                        {it.isPointReward || it.isPromoGift
                          ? 'Gratis'
                          : formatRupiah(it.qty * it.unitPrice)}
                      </span>
                    </div>
                    {savedFromPrice > 0 && (isWarung || it.isNegotiated) && (
                      <div className="flex justify-between gap-2 text-[10px] text-slate-500">
                        <span>
                          {it.isNegotiated ? 'Harga normal ' : 'Hemat grosir '}
                          <span className="line-through">{formatRupiah(origPrice)}</span>
                        </span>
                        <span className="whitespace-nowrap">-{formatRupiah(savedFromPrice)}</span>
                      </div>
                    )}
                    {lineDisc > 0 && (
                      <div className="flex justify-between gap-2 text-[10px] text-slate-600">
                        <span>
                          Diskon Item
                          {it.discountType === 'percent' && it.discountValue
                            ? ` (${it.discountValue}%)`
                            : ''}
                        </span>
                        <span className="whitespace-nowrap">-{formatRupiah(lineDisc)}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Totals */}
            <div className="space-y-1 text-[11px]">
              <div className="flex justify-between gap-2">
                <span>Subtotal</span>
                <span className="whitespace-nowrap">{formatRupiah(order.subtotal)}</span>
              </div>
              {(order.promoDiscountAmount || 0) > 0 && (
                <div className="flex justify-between gap-2">
                  <span className="truncate">
                    Promo
                    {order.appliedPromos?.length
                      ? ` (${order.appliedPromos.map((p) => p.promoName).join(', ')})`
                      : ''}
                  </span>
                  <span className="whitespace-nowrap">
                    -{formatRupiah(order.promoDiscountAmount || 0)}
                  </span>
                </div>
              )}
              {(order.couponDiscountAmount || 0) > 0 && (
                <div className="flex justify-between gap-2">
                  <span className="truncate">
                    Kupon{order.couponCode ? ` (${order.couponCode})` : ''}
                  </span>
                  <span className="whitespace-nowrap">
                    -{formatRupiah(order.couponDiscountAmount || 0)}
                  </span>
                </div>
              )}
              {(order.pointsDiscountAmount || 0) > 0 && (
                <div className="flex justify-between gap-2">
                  <span>Tukar Poin ({order.pointsRedeemed || 0})</span>
                  <span className="whitespace-nowrap">
                    -{formatRupiah(order.pointsDiscountAmount || 0)}
                  </span>
                </div>
              )}
              {order.discountAmount > 0 && (
                <div className="flex justify-between gap-2">
                  <span>Diskon</span>
                  <span className="whitespace-nowrap">-{formatRupiah(order.discountAmount)}</span>
                </div>
              )}
              {order.serviceAmount > 0 && (
                <div className="flex justify-between gap-2">
                  <span>Service ({state.settings.servicePercent}%)</span>
                  <span className="whitespace-nowrap">{formatRupiah(order.serviceAmount)}</span>
                </div>
              )}
              {order.taxAmount > 0 && (
                <div className="flex justify-between gap-2">
                  <span>Pajak ({state.settings.taxPercent}%)</span>
                  <span className="whitespace-nowrap">{formatRupiah(order.taxAmount)}</span>
                </div>
              )}
              <div className={`flex justify-between gap-2 text-sm font-extrabold pt-1.5 mt-1 ${isModern ? 'border-t-2 border-slate-900' : 'border-t border-slate-300'}`}>
                <span>TOTAL</span>
                <span className="whitespace-nowrap">{formatRupiah(order.total)}</span>
              </div>
              {isWarung && warungSavings > 0 && (
                <div className="flex justify-between gap-2 text-[11px] font-bold text-emerald-700 pt-0.5">
                  <span>TOTAL HEMAT</span>
                  <span className="whitespace-nowrap">{formatRupiah(warungSavings)}</span>
                </div>
              )}
            </div>

            {/* Payment Details */}
            {(!isPreBill || isDpOrReceivable) && (order.payments.length > 0 || isDpOrReceivable) && (
              <div className="space-y-1 text-[11px] pt-2.5 mt-2.5 border-t border-dashed border-slate-400">
                {order.payments.map((p, idx) => (
                  <div key={idx} className="flex justify-between gap-2">
                    <span>Bayar ({p.method})</span>
                    <span className="whitespace-nowrap">{formatRupiah(p.amount)}</span>
                  </div>
                ))}
                {isDpOrReceivable && (
                  <>
                    <div className="flex justify-between gap-2">
                      <span>Dibayar (DP)</span>
                      <span className="whitespace-nowrap">{formatRupiah(paidTotal)}</span>
                    </div>
                    <div className="flex justify-between gap-2 font-extrabold">
                      <span>SISA PIUTANG</span>
                      <span className="whitespace-nowrap">{formatRupiah(remainingBalance)}</span>
                    </div>
                  </>
                )}
                {(order.cashReceived || 0) > 0 && remainingBalance <= 0 && (
                  <div className="flex justify-between gap-2">
                    <span>Tunai Diterima</span>
                    <span className="whitespace-nowrap">
                      {formatRupiah(order.cashReceived || 0)}
                    </span>
                  </div>
                )}
                {(order.changeAmount || 0) > 0 && remainingBalance <= 0 && (
                  <div className="flex justify-between gap-2 font-bold">
                    <span>Kembalian</span>
                    <span className="whitespace-nowrap">
                      {formatRupiah(order.changeAmount || 0)}
                    </span>
                  </div>
                )}
                {(order.pointsEarned || 0) > 0 && (
                  <div className="flex justify-between gap-2 pt-1 font-bold">
                    <span>Poin Didapat</span>
                    <span className="whitespace-nowrap">+{order.pointsEarned} Poin</span>
                  </div>
                )}
              </div>
            )}

            {/* Bottom Google Review QR Barcode */}
            {hasGoogleReview && (
              <div className="text-center pt-3 mt-3 border-t border-dashed border-slate-400">
                <p className="font-bold text-[11px]">PUAS DENGAN LAYANAN KAMI?</p>
                <p className="text-[10px] text-slate-600 mb-1.5">Scan untuk Google Review</p>
                <div className="inline-block p-1 bg-white">
                  <QRCodeSVG value={state.settings.googleReviewUrl} size={108} />
                </div>
              </div>
            )}

            {/* Footer */}
            <div className="text-center pt-3 mt-3 border-t border-dashed border-slate-400 text-[10px] text-slate-600">
              <p className="break-words whitespace-pre-line">{state.settings.receiptFooter}</p>
            </div>
              </>
            )}
          </div>
            );
          })()}
        </div>

        {/* Fallback Direct WhatsApp Link Banner */}
        {waFallbackUrl && (
          <div className="px-4 sm:px-5 py-2.5 bg-emerald-50 border-t border-emerald-200 flex items-center justify-between gap-2 text-xs shrink-0">
            <span className="text-emerald-900 font-semibold">
              PDF terunduh. Klik link di kanan untuk kirim ke WhatsApp:
            </span>
            <a
              href={waFallbackUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 font-bold shrink-0"
            >
              <span>Buka WhatsApp</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        )}

        {/* Footer Action Buttons (Single PRINT/REPRINT + Bagikan ke WA + Selesai) */}
        <div className="px-4 sm:px-5 py-3.5 bg-blue-50/40 border-t border-blue-200/55 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <button
              type="button"
              disabled={isPrintBusy}
              onClick={() => void handlePrimaryPrint()}
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2.5 text-xs font-extrabold tracking-wide text-white min-h-[44px] disabled:opacity-60"
            >
              {isPrintBusy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Printer className="w-4 h-4" />
              )}
              <span>{printButtonText}</span>
            </button>

            <button
              type="button"
              onClick={handleShareWhatsApp}
              disabled={sharingWa}
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-300/80 bg-emerald-50 hover:bg-emerald-100 px-3.5 py-2.5 text-xs font-bold text-emerald-800 min-h-[44px]"
            >
              {sharingWa ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Share2 className="w-4 h-4" />
              )}
              <span>{sharingWa ? 'Menyiapkan...' : 'Bagikan ke WA'}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto rounded-xl bg-[#1d5bd6] hover:bg-blue-700 px-6 py-2.5 text-xs font-bold text-white min-h-[44px]"
          >
            Selesai
          </button>
        </div>
      </div>
    </div>
  );
};
