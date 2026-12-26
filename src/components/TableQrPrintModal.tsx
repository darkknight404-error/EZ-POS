import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  CheckSquare,
  Copy,
  Download,
  Printer,
  QrCode,
  Square,
  Store,
  Utensils,
} from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { getBusinessFeatures } from '../utils/businessMode';
import {
  buildDisplayOnlineOrderUrl,
  buildLiveOnlineOrderUrl,
  getEffectiveOutletSlug,
} from '../utils/onlineOrder';
import { QRCodeSVG } from './QRCodeSVG';

interface PrintableCardSpec {
  id: string;
  title: string;
  subtitle: string;
  qrValue: string;
  displayUrl: string;
  isGeneral?: boolean;
}

export const TableQrPrintPanel: React.FC = () => {
  const { state, notify } = usePOS();
  const { isPercetakan, tablesEnabled } = getBusinessFeatures(state.settings);
  const slug = getEffectiveOutletSlug(state.settings);
  const customDomain = state.settings.onlineOrderCustomDomain || '';
  const [useLiveHostForQr, setUseLiveHostForQr] = useState<boolean>(
    state.settings.onlineOrderQrUseLiveHost !== false
  );

  const cards = useMemo<PrintableCardSpec[]>(() => {
    const buildQrTarget = (tableName?: string) =>
      useLiveHostForQr
        ? buildLiveOnlineOrderUrl(slug, tableName)
        : buildDisplayOnlineOrderUrl(slug, tableName, customDomain);

    const generalCard: PrintableCardSpec = {
      id: '__general__',
      title: isPercetakan ? 'ORDER CETAK ONLINE' : 'ORDER ONLINE UMUM',
      subtitle: isPercetakan
        ? 'Order Cetak / Kasir / Media Sosial'
        : tablesEnabled
        ? 'Takeaway / Kasir / Media Sosial'
        : 'Kasir / Etalase / Media Sosial',
      qrValue: buildQrTarget(),
      displayUrl: buildDisplayOnlineOrderUrl(slug, undefined, customDomain),
      isGeneral: true,
    };

    if (!tablesEnabled) {
      return [generalCard];
    }

    return [
      generalCard,
      ...state.tables.map((tbl) => ({
        id: tbl.id,
        title: tbl.name,
        subtitle: `${tbl.area || 'Meja'} · ${tbl.capacity} Kursi`,
        qrValue: buildQrTarget(tbl.name),
        displayUrl: buildDisplayOnlineOrderUrl(slug, tbl.name, customDomain),
      })),
    ];
  }, [state.tables, slug, customDomain, useLiveHostForQr, tablesEnabled, isPercetakan]);

  const [selectedIds, setSelectedIds] = useState<string[]>(() => cards.map((c) => c.id));

  useEffect(() => {
    const validIds = new Set(cards.map((c) => c.id));
    setSelectedIds((prev) => {
      const filtered = prev.filter((id) => validIds.has(id));
      return filtered.length > 0 ? filtered : cards.map((c) => c.id);
    });
  }, [cards]);

  const activeCards = useMemo(() => {
    const set = new Set(selectedIds);
    const chosen = cards.filter((c) => set.has(c.id));
    return chosen.length > 0 ? chosen : cards;
  }, [cards, selectedIds]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handlePrintCards = () => {
    document.body.setAttribute('data-print-target', 'table-qr');
    const cleanup = () => {
      document.body.removeAttribute('data-print-target');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    setTimeout(cleanup, 1500);
  };

  const handleDownloadCardPng = async (card: PrintableCardSpec) => {
    try {
      const qrDataUrl = await QRCode.toDataURL(card.qrValue, {
        width: 520,
        margin: 2,
        color: { dark: '#0f172a', light: '#ffffff' },
      });
      const canvas = document.createElement('canvas');
      canvas.width = 680;
      canvas.height = 880;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Crisp white card background
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 4;
      ctx.strokeRect(12, 12, canvas.width - 24, canvas.height - 24);

      // Header bar
      ctx.fillStyle = '#1d5bd6';
      ctx.fillRect(12, 12, canvas.width - 24, 128);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 30px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(state.settings.outletName.toUpperCase(), canvas.width / 2, 72);
      ctx.fillStyle = '#dbeafe';
      ctx.font = '600 20px sans-serif';
      ctx.fillText('SCAN QR UNTUK ORDER ONLINE', canvas.width / 2, 112);

      // Table title
      ctx.fillStyle = '#0f172a';
      ctx.font = '800 44px sans-serif';
      ctx.fillText(card.title.toUpperCase(), canvas.width / 2, 206);
      ctx.fillStyle = '#64748b';
      ctx.font = '600 22px sans-serif';
      ctx.fillText(card.subtitle, canvas.width / 2, 242);

      // QR image
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = reject;
        img.src = qrDataUrl;
      });
      ctx.drawImage(img, (canvas.width - 480) / 2, 270, 480, 480);

      // Footer URL
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText('Scan QR / Buka Link:', canvas.width / 2, 795);
      ctx.fillStyle = '#1d5bd6';
      ctx.font = '600 18px sans-serif';
      ctx.fillText(card.displayUrl.replace(/^https?:\/\//, '').slice(0, 56), canvas.width / 2, 830);

      const pngUrl = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = pngUrl;
      a.download = `QR-${slug}-${card.title.replace(/\s+/g, '-').toLowerCase()}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      notify(`QR ${card.title} berhasil diunduh (PNG).`, 'success');
    } catch {
      notify('Gagal membuat file gambar QR.', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <QrCode className="w-5 h-5 text-[#1d5bd6]" />
              <span>
                {tablesEnabled
                  ? 'Cetak Barcode / QR Code Order Meja'
                  : isPercetakan
                  ? 'Cetak QR Code Order Cetak Online'
                  : 'Cetak QR Code Order Online'}
              </span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {tablesEnabled
                ? 'Setiap QR meja langsung mengisi nomor meja otomatis saat di-scan kamera HP pelanggan.'
                : isPercetakan
                ? 'Tempel QR ini di meja kasir, etalase workshop, atau bagikan ke media sosial agar pelanggan bisa langsung pesan cetak.'
                : 'Tempel QR ini di meja kasir atau bagikan ke media sosial agar pelanggan bisa langsung pesan online.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setSelectedIds(
                  selectedIds.length === cards.length ? [] : cards.map((c) => c.id)
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700"
            >
              {selectedIds.length === cards.length ? (
                <CheckSquare className="w-4 h-4 text-[#1d5bd6]" />
              ) : (
                <Square className="w-4 h-4 text-slate-400" />
              )}
              <span>
                {selectedIds.length === cards.length ? 'Batal Pilih Semua' : 'Pilih Semua'}
              </span>
            </button>

            <button
              type="button"
              onClick={handlePrintCards}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-4 py-2 text-xs font-bold shadow-xs"
            >
              <Printer className="w-4 h-4" />
              <span>Cetak QR Terpilih ({activeCards.length})</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-blue-50/60 border border-blue-200/70 px-3.5 py-2.5 text-xs">
          <div>
            <p className="font-bold text-slate-800">Target URL di dalam QR Code:</p>
            <p className="text-[11px] text-slate-500">
              Gunakan <strong>Host Server Aktif</strong> agar kamera HP langsung membuka aplikasi ini saat di-scan.
            </p>
          </div>
          <div className="inline-flex rounded-xl bg-white border border-blue-200/80 p-1">
            <button
              type="button"
              onClick={() => setUseLiveHostForQr(true)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition ${
                useLiveHostForQr ? 'bg-[#1d5bd6] text-white' : 'text-slate-600'
              }`}
            >
              Host Aktif (Siap Scan)
            </button>
            <button
              type="button"
              onClick={() => setUseLiveHostForQr(false)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition ${
                !useLiveHostForQr ? 'bg-[#1d5bd6] text-white' : 'text-slate-600'
              }`}
            >
              Domain Custom
            </button>
          </div>
        </div>

        {/* Interactive Screen Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
          {cards.map((card) => {
            const isChecked = selectedIds.includes(card.id);
            return (
              <div
                key={card.id}
                className={`rounded-2xl border p-4 flex flex-col items-center text-center space-y-2.5 transition ${
                  isChecked
                    ? 'border-[#1d5bd6] bg-blue-50/25 ring-1 ring-[#1d5bd6]/30'
                    : 'border-slate-200 bg-white opacity-75'
                }`}
              >
                <div className="w-full flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => toggleSelect(card.id)}
                    className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700"
                  >
                    {isChecked ? (
                      <CheckSquare className="w-4 h-4 text-[#1d5bd6]" />
                    ) : (
                      <Square className="w-4 h-4 text-slate-400" />
                    )}
                    <span>Cetak</span>
                  </button>
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-500">
                    {card.isGeneral ? (
                      <Store className="w-3 h-3" />
                    ) : (
                      <Utensils className="w-3 h-3" />
                    )}
                    {card.isGeneral ? (tablesEnabled ? 'Umum' : 'Order Online') : 'Meja'}
                  </span>
                </div>

                <div>
                  <p className="text-sm font-extrabold text-slate-900 uppercase">{card.title}</p>
                  <p className="text-[11px] text-slate-500">{card.subtitle}</p>
                </div>

                <div className="rounded-xl bg-white border border-slate-200 p-2 shadow-2xs">
                  <QRCodeSVG value={card.qrValue} size={136} />
                </div>

                <p className="text-[10px] text-slate-500 break-all line-clamp-2 px-1 font-mono-num">
                  {card.displayUrl.replace(/^https?:\/\//, '')}
                </p>

                <div className="w-full grid grid-cols-2 gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(card.displayUrl);
                      notify(`Link ${card.title} disalin.`, 'success');
                    }}
                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 hover:bg-slate-50 py-1.5 text-[11px] font-bold text-slate-700"
                  >
                    <Copy className="w-3 h-3" />
                    <span>Salin</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDownloadCardPng(card)}
                    className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white py-1.5 text-[11px] font-bold"
                  >
                    <Download className="w-3 h-3" />
                    <span>PNG</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Hidden A4 Print Sheet (Only visible during @media print with data-print-target="table-qr") */}
      <div id="table-qr-print" className="hidden print:block bg-white">
        <div className="grid grid-cols-2 gap-4">
          {activeCards.map((card) => (
            <div
              key={`print-${card.id}`}
              className="border-2 border-dashed border-slate-400 rounded-2xl p-5 flex flex-col items-center text-center break-inside-avoid space-y-2.5 bg-white"
            >
              <div className="w-full bg-[#1d5bd6] text-white rounded-xl py-2 px-3">
                <p className="text-xs font-extrabold uppercase tracking-wider">
                  {state.settings.outletName}
                </p>
                <p className="text-[10px] text-blue-100">SCAN QR UNTUK ORDER &amp; BAYAR</p>
              </div>
              <div>
                <p className="text-xl font-extrabold text-slate-900 uppercase">{card.title}</p>
                <p className="text-[11px] text-slate-500">{card.subtitle}</p>
              </div>
              <div className="p-2 border border-slate-200 rounded-xl bg-white">
                <QRCodeSVG value={card.qrValue} size={172} />
              </div>
              <p className="text-[10px] font-mono-num text-slate-600 break-all">
                {card.displayUrl}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
