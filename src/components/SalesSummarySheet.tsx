import React from 'react';
import { formatRupiah } from '../utils/format';
import { printHtmlDocument } from '../utils/nativePrint';
import { SalesSummaryMode, SalesSummaryReportData } from '../utils/salesSummaryReport';

interface SalesSummarySheetProps {
  data: SalesSummaryReportData;
  mode?: SalesSummaryMode;
  title?: string;
  subtitle?: string;
}

export const triggerSalesSummaryPrint = (): void => {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const el = document.getElementById('sales-summary-print');
  if (!el) return;

  const styleTags = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'))
    .map((node) => node.outerHTML)
    .join('\n');

  const html = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>Ringkasan Penjualan EZ POS</title>
  ${styleTags}
  <style>
    @page { size: auto; margin: 8mm; }
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      background: #ffffff !important;
      color: #0f172a !important;
      height: auto !important;
      overflow: visible !important;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    #sales-summary-print {
      visibility: visible !important;
      position: static !important;
      box-shadow: none !important;
      border: none !important;
      max-width: none !important;
      width: 100% !important;
      padding: 4mm !important;
      margin: 0 !important;
    }
    #sales-summary-print * {
      visibility: visible !important;
    }
  </style>
</head>
<body>
  ${el.outerHTML}
</body>
</html>`;

  const ok = printHtmlDocument('Ringkasan Penjualan EZ POS', html);
  if (ok) return;

  document.body.dataset.printTarget = 'sales-summary';
  const cleanup = () => {
    delete document.body.dataset.printTarget;
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  window.print();
  setTimeout(cleanup, 30000);
};

export const SalesSummarySheet: React.FC<SalesSummarySheetProps> = ({
  data,
  mode = 'detail',
  title = 'RINGKASAN PENJUALAN',
  subtitle,
}) => {
  return (
    <div
      id="sales-summary-print"
      className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-5 sm:p-8 max-w-4xl mx-auto text-slate-900 text-xs sm:text-sm space-y-6"
    >
      {/* Document Header */}
      <div className="text-center space-y-1">
        <h3 className="text-lg sm:text-xl font-extrabold tracking-wide text-slate-900 uppercase">
          {title}
        </h3>
        <p className="text-xs sm:text-sm font-medium text-slate-600 tabular-nums">
          {data.periodLabel}
        </p>
        {subtitle && (
          <p className="text-xs font-semibold text-slate-700">{subtitle}</p>
        )}
        {data.outletName && (
          <p className="text-xs font-semibold text-slate-500">
            {data.outletName} · {mode === 'ringkas' ? 'Tampilan Ringkas' : 'Tampilan Detail'}
          </p>
        )}
      </div>

      {/* Section 1: Main Financial Breakdown (Tanpa Tip) */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-700">Total Penjualan</span>
          <span className="font-mono-num text-right text-slate-900">
            {formatRupiah(data.totalPenjualan)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-700">Total Diskon</span>
          <span className="font-mono-num text-right text-slate-900">
            -({formatRupiah(data.totalDiskon)})
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-700">Total Biaya Layanan</span>
          <span className="font-mono-num text-right text-slate-900">
            {formatRupiah(data.totalBiayaLayanan)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-700">Total Pajak</span>
          <span className="font-mono-num text-right text-slate-900">
            {formatRupiah(data.totalPajak)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-700">Total Pembulatan</span>
          <span className="font-mono-num text-right text-slate-900">
            {formatRupiah(data.totalPembulatan)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-b border-slate-900 py-1.5 font-bold mt-1.5">
          <span>Total</span>
          <span className="font-mono-num text-right">{formatRupiah(data.totalAkhir)}</span>
        </div>
      </div>

      {/* Section 2: Invoices */}
      <div className="space-y-1.5">
        <h4 className="font-bold text-slate-900">Invoices</h4>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-700">Jumlah Invoices</span>
          <span className="font-mono-num text-right">{data.jumlahInvoices}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-700">Rata-rata Tagihan Per Inv</span>
          <span className="font-mono-num text-right">
            {formatRupiah(data.rataRataTagihanPerInv)}
          </span>
        </div>
      </div>

      {/* Section 3: Ringkasan Pembatalan */}
      <div className="space-y-1.5">
        <h4 className="font-bold text-slate-900">Ringkasan Pembatalan</h4>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-700">Jumlah Invoices</span>
          <span className="font-mono-num text-right">{data.voidJumlahInvoices}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-700">
            {data.voidJumlahItemQty > 0
              ? `Jumlah Item (${data.voidJumlahItemQty}x)`
              : 'Jumlah Item'}
          </span>
          <span className="font-mono-num text-right">
            {formatRupiah(data.voidJumlahItemNominal)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-slate-900 pt-1.5 font-bold">
          <span>Total</span>
          <span className="font-mono-num text-right">{formatRupiah(data.voidTotal)}</span>
        </div>
      </div>

      {/* Section 4: Ringkasan Berdasarkan Tipe Penjualan */}
      <div className="space-y-1.5">
        <h4 className="font-bold text-slate-900">Ringkasan Berdasarkan Tipe Penjualan</h4>
        {data.salesByType.length === 0 ? (
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-500">Normal</span>
            <span className="font-mono-num text-right">{formatRupiah(0)}</span>
          </div>
        ) : (
          data.salesByType.map((row) => (
            <div key={row.label} className="flex items-center justify-between gap-4">
              <span className="text-slate-700">{row.label}</span>
              <span className="font-mono-num text-right">{formatRupiah(row.total)}</span>
            </div>
          ))
        )}
        <div className="flex items-center justify-between gap-4 border-t border-slate-900 pt-1.5 font-bold">
          <span>Total</span>
          <span className="font-mono-num text-right">{formatRupiah(data.salesByTypeTotal)}</span>
        </div>
      </div>

      {/* Section 5: Ringkasan Berdasarkan Tamu */}
      <div className="space-y-1.5">
        <h4 className="font-bold text-slate-900">Ringkasan Berdasarkan Tamu</h4>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-700">Total Tamu</span>
          <span className="font-mono-num text-right">{data.totalTamu}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-700">Rata-rata Orang Per Hari</span>
          <span className="font-mono-num text-right">{data.rataRataOrangPerHari.toFixed(2)}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-700">Rata-rata Penjualan Per Orang</span>
          <span className="font-mono-num text-right">
            {formatRupiah(data.rataRataPenjualanPerOrang)}
          </span>
        </div>
      </div>

      {/* Section 6: Ringkasan Berdasarkan Pembayaran */}
      <div className="space-y-1.5">
        <h4 className="font-bold text-slate-900">Ringkasan Berdasarkan Pembayaran</h4>
        {data.paymentRows.length === 0 ? (
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-500">Belum ada pembayaran (0)</span>
            <span className="font-mono-num text-right">{formatRupiah(0)}</span>
          </div>
        ) : (
          data.paymentRows.map((pm) => (
            <div key={pm.method} className="flex items-center justify-between gap-4">
              <span className="text-slate-700">
                {pm.method} ({pm.count})
              </span>
              <span className="font-mono-num text-right">{formatRupiah(pm.amount)}</span>
            </div>
          ))
        )}
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-700">Total Penjualan ({data.jumlahInvoices})</span>
          <span className="font-mono-num text-right">{formatRupiah(data.totalAkhir)}</span>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-slate-900 pt-1.5 font-bold">
          <span>Total</span>
          <span className="font-mono-num text-right">{formatRupiah(data.totalPaymentAmount)}</span>
        </div>
      </div>

      {/* Section 7: Ringkasan Berdasarkan Kategori (Ringkas) atau Produk (Detail) */}
      {mode === 'ringkas' ? (
        <div className="space-y-2.5">
          <h4 className="font-bold text-slate-900">Ringkasan Berdasarkan Kategori (Gross)</h4>
          {data.productGroups.length === 0 ? (
            <p className="text-slate-500 py-2">Belum ada produk terjual pada periode ini.</p>
          ) : (
            <div className="space-y-1.5">
              {data.productGroups.map((group) => (
                <div
                  key={group.category}
                  className="grid grid-cols-[minmax(0,1.8fr)_64px_minmax(100px,1fr)] items-baseline gap-2 py-0.5"
                >
                  <span className="font-semibold text-slate-800 uppercase">{group.category}</span>
                  <span className="font-mono-num text-right text-slate-800">{group.totalQty}x</span>
                  <span className="font-mono-num text-right text-slate-900">
                    {formatRupiah(group.totalGross)}
                  </span>
                </div>
              ))}
              <div className="grid grid-cols-[minmax(0,1.8fr)_64px_minmax(100px,1fr)] items-baseline gap-2 border-t border-slate-900 pt-1.5 font-bold">
                <span>Total</span>
                <span className="font-mono-num text-right">{data.totalProductQty}x</span>
                <span className="font-mono-num text-right">
                  {formatRupiah(data.totalProductGross)}
                </span>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <h4 className="font-bold text-slate-900">Ringkasan Berdasarkan Produk (Gross)</h4>

          {data.productGroups.length === 0 ? (
            <p className="text-slate-500 py-2">Belum ada produk terjual pada periode ini.</p>
          ) : (
            <div className="space-y-5">
              {data.productGroups.map((group) => (
                <div key={group.category} className="space-y-1.5">
                  <h5 className="font-bold text-slate-900 uppercase tracking-wide">
                    {group.category}
                  </h5>

                  <div className="space-y-1">
                    {group.items.map((item, idx) => (
                      <div
                        key={`${group.category}-${item.name}-${item.priceTier}-${idx}`}
                        className="grid grid-cols-[minmax(0,1.7fr)_minmax(64px,0.9fr)_56px_minmax(96px,1fr)] items-baseline gap-2 py-0.5"
                      >
                        <span className="text-slate-800 break-words">{item.name}</span>
                        <span className="text-slate-600 truncate">{item.priceTier}</span>
                        <span className="font-mono-num text-right text-slate-800">{item.qty}x</span>
                        <span className="font-mono-num text-right text-slate-900">
                          {formatRupiah(item.gross)}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-[minmax(0,1.7fr)_minmax(64px,0.9fr)_56px_minmax(96px,1fr)] items-baseline gap-2 border-t border-slate-900 pt-1.5 font-bold">
                    <span className="col-span-2">Total</span>
                    <span className="font-mono-num text-right">{group.totalQty}x</span>
                    <span className="font-mono-num text-right">
                      {formatRupiah(group.totalGross)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
