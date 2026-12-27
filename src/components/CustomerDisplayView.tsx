import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Maximize2,
  Minimize2,
  QrCode,
  ShoppingBag,
  Sparkles,
  Store,
  User,
  Utensils,
} from 'lucide-react';
import {
  DUAL_DISPLAY_AUTH_CODE,
  DualDisplaySnapshot,
  getDisplayWsRoomCode,
  loadDualDisplayLocal,
  subscribeDualDisplayCloud,
  subscribeDualDisplayLocal,
} from '../utils/dualDisplay';
import {
  fetchServerRoomSnapshot,
  getDefaultServerOrigin,
  getOrCreateClientId,
  isLikelyStaticCloudHost,
  toWebSocketUrl,
} from '../utils/clientServerSync';
import { formatRupiah, setActiveCurrencyCode } from '../utils/format';
import { QRCodeSVG } from './QRCodeSVG';

function formatClockTime(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function formatClockDate(d: Date): string {
  const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const months = [
    'Januari',
    'Februari',
    'Maret',
    'April',
    'Mei',
    'Juni',
    'Juli',
    'Agustus',
    'September',
    'Oktober',
    'November',
    'Desember',
  ];
  return `${days[d.getDay()]}, ${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

export const CustomerDisplayView: React.FC = () => {
  const roomCode = useMemo(() => {
    if (typeof window === 'undefined') return 'DISP-EZ01';
    const params = new URLSearchParams(window.location.search);
    return getDisplayWsRoomCode(params.get('room') || 'DISP-EZ01');
  }, []);

  const [snapshot, setSnapshot] = useState<DualDisplaySnapshot | null>(() => loadDualDisplayLocal());
  const [wsConnected, setWsConnected] = useState(false);
  const [cloudConnected, setCloudConnected] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [isFullscreen, setIsFullscreen] = useState(false);

  const isSnapshotNewerOrEqual = (prev: DualDisplaySnapshot | null, incoming: DualDisplaySnapshot): boolean => {
    if (!prev) return true;
    const prevTs = Date.parse(prev.updatedAt || '');
    const nextTs = Date.parse(incoming.updatedAt || '');
    if (Number.isNaN(prevTs) || Number.isNaN(nextTs)) return true;
    return nextTs >= prevTs;
  };

  // Live clock
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Track browser fullscreen state
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Keep currency formatting aligned with outlet snapshot
  useEffect(() => {
    if (snapshot?.currencyCode) {
      setActiveCurrencyCode(snapshot.currencyCode);
    }
  }, [snapshot?.currencyCode]);

  // 1) Local same-device sync (BroadcastChannel + localStorage)
  useEffect(() => {
    const unsub = subscribeDualDisplayLocal((next) => {
      setSnapshot((prev) => (isSnapshotNewerOrEqual(prev, next) ? next : prev));
    });
    return unsub;
  }, []);

  // 2) Cloud real-time sync via Firestore /cs_rooms relay (works on Vercel & any device)
  useEffect(() => {
    const unsub = subscribeDualDisplayCloud(
      roomCode,
      (incoming) => {
        setSnapshot((prev) => (isSnapshotNewerOrEqual(prev, incoming) ? incoming : prev));
      },
      (connected) => {
        setCloudConnected(connected);
      }
    );
    return unsub;
  }, [roomCode]);

  // 3) Optional local LAN WebSocket + HTTP fallback sync (skipped on static hosts like Vercel)
  useEffect(() => {
    const serverOrigin = getDefaultServerOrigin();
    if (isLikelyStaticCloudHost(serverOrigin)) {
      setWsConnected(false);
      return;
    }

    let closed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    const clientId = `${getOrCreateClientId()}_disp`;

    const applyRemote = (data: unknown) => {
      if (!data || typeof data !== 'object') return;
      const incoming = data as DualDisplaySnapshot;
      if (!incoming.mode) return;
      setSnapshot((prev) => (isSnapshotNewerOrEqual(prev, incoming) ? incoming : prev));
    };

    const pullHttp = async () => {
      const res = await fetchServerRoomSnapshot(serverOrigin, roomCode, DUAL_DISPLAY_AUTH_CODE);
      if (!closed && res.ok && res.sharedState) {
        applyRemote(res.sharedState);
      }
    };

    const connect = () => {
      if (closed) return;
      try {
        const wsUrl = toWebSocketUrl(serverOrigin, roomCode);
        ws = new WebSocket(wsUrl);

        ws.onopen = () => {
          if (closed) return;
          ws?.send(
            JSON.stringify({
              type: 'join',
              roomCode,
              authCode: DUAL_DISPLAY_AUTH_CODE,
              clientId,
              deviceName: 'Customer Display',
              role: 'client',
            })
          );
          if (pingTimer) window.clearInterval(pingTimer);
          pingTimer = window.setInterval(() => {
            if (ws?.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'ping' }));
            }
          }, 15000);
        };

        ws.onmessage = (evt) => {
          try {
            const msg = JSON.parse(String(evt.data)) as {
              type?: string;
              sharedState?: unknown;
            };
            if (msg.type === 'init') {
              setWsConnected(true);
              if (msg.sharedState) applyRemote(msg.sharedState);
            } else if (msg.type === 'state:sync' && msg.sharedState) {
              applyRemote(msg.sharedState);
            } else if (msg.type === 'auth_error') {
              setWsConnected(false);
            }
          } catch {
            // ignore invalid frames
          }
        };

        ws.onerror = () => {
          setWsConnected(false);
        };

        ws.onclose = () => {
          if (closed) return;
          setWsConnected(false);
          if (pingTimer) {
            window.clearInterval(pingTimer);
            pingTimer = null;
          }
          reconnectTimer = window.setTimeout(() => {
            void pullHttp();
            connect();
          }, 2500);
        };
      } catch {
        setWsConnected(false);
        reconnectTimer = window.setTimeout(connect, 3000);
      }
    };

    void pullHttp();
    connect();

    return () => {
      closed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (pingTimer) window.clearInterval(pingTimer);
      try {
        ws?.close();
      } catch {
        // ignore close errors
      }
    };
  }, [roomCode]);

  const toggleFullscreen = () => {
    try {
      if (!document.fullscreenElement) {
        void document.documentElement.requestFullscreen?.();
      } else {
        void document.exitFullscreen?.();
      }
    } catch {
      // ignore fullscreen restrictions
    }
  };

  const outletName = snapshot?.outletName || 'EZ POS';
  const outletAddress = snapshot?.outletAddress || '';
  const outletPhone = snapshot?.outletPhone || '';
  const title = snapshot?.title || 'Selamat Datang!';
  const subtitle =
    snapshot?.subtitle || 'Silakan periksa kembali pesanan Anda di layar ini';
  const promoText = snapshot?.promoText || '';
  const mode = snapshot?.mode || 'idle';

  const qrAmount = Math.max(
    0,
    Math.round(
      (snapshot?.activeCheckoutMethod === 'QRIS' && snapshot.activeCheckoutAmount > 0
        ? snapshot.activeCheckoutAmount
        : snapshot?.remainingAmount || snapshot?.total || 0)
    )
  );
  const qrisPayload = `00020101021126570011ID.CO.QRIS.WWW0118936009143000000000520458125303360540${qrAmount}5802ID5912${(
    snapshot?.qrisMerchantName ||
    outletName ||
    'EZPOS'
  ).slice(0, 12)}6304EZ01`;

  const shouldShowQris =
    mode === 'checkout' &&
    Boolean(snapshot?.showQrisOnCheckout) &&
    (snapshot?.activeCheckoutMethod === 'QRIS' ||
      (!snapshot?.activeCheckoutMethod && (snapshot?.remainingAmount ?? 0) > 0));

  return (
    <div className="h-dvh w-full flex flex-col bg-[#e9f1fc] bg-[radial-gradient(ellipse_at_top_left,_rgba(29,91,214,0.18),_transparent_52%),radial-gradient(ellipse_at_bottom_right,_rgba(14,165,233,0.18),_transparent_52%),radial-gradient(ellipse_at_top_right,_rgba(99,102,241,0.12),_transparent_46%)] text-slate-900 overflow-hidden select-none">
      {/* Cobalt-Blue Frosted EZ POS Header */}
      <header className="h-14 sm:h-16 bg-gradient-to-r from-[#1a56d4] via-[#154cc2] to-[#113ea3] border-b border-white/25 text-white px-4 sm:px-6 flex items-center justify-between gap-3 shrink-0 shadow-md">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-white/95 flex items-center justify-center shrink-0 overflow-hidden p-1 shadow-2xs">
            {snapshot?.outletLogo ? (
              <img
                src={snapshot.outletLogo}
                alt={outletName}
                className="w-full h-full object-contain"
              />
            ) : (
              <Store className="w-5 h-5 text-[#154cc2]" />
            )}
          </div>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-extrabold tracking-tight truncate leading-tight">
              {outletName}
            </h1>
            {(outletAddress || outletPhone) && (
              <p className="text-[11px] text-blue-100 truncate">
                {[outletAddress, outletPhone].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="hidden sm:flex flex-col items-end leading-tight mr-1">
            <span className="text-sm font-extrabold font-mono-num">
              {formatClockTime(now)}
            </span>
            <span className="text-[11px] text-blue-100">{formatClockDate(now)}</span>
          </div>

          <span
            title={
              cloudConnected
                ? `Terhubung Live Cloud (${roomCode})`
                : wsConnected
                ? `Terhubung Live LAN (${roomCode})`
                : snapshot
                ? `Sinkronisasi Lokal (${roomCode})`
                : `Menunggu Kasir (${roomCode})`
            }
            className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 px-2.5 py-1.5 text-[11px] font-bold"
          >
            <span
              className={`w-2 h-2 rounded-full ${
                cloudConnected || wsConnected || snapshot
                  ? 'bg-emerald-400'
                  : 'bg-amber-300 animate-pulse'
              }`}
            />
            <span className="hidden md:inline">{roomCode}</span>
          </span>

          <button
            type="button"
            onClick={toggleFullscreen}
            title={isFullscreen ? 'Keluar Layar Penuh' : 'Layar Penuh'}
            className="w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 flex items-center justify-center transition-colors"
          >
            {isFullscreen ? (
              <Minimize2 className="w-4 h-4" />
            ) : (
              <Maximize2 className="w-4 h-4" />
            )}
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 min-h-0 p-3 sm:p-5 overflow-hidden flex flex-col">
        {/* STATE 1: IDLE / WELCOME */}
        {mode === 'idle' && (
          <div className="flex-1 min-h-0 max-w-5xl w-full mx-auto flex flex-col justify-center gap-4 sm:gap-5">
            <div className="bg-white/90 rounded-3xl border border-blue-200/60 shadow-md p-6 sm:p-10 text-center space-y-5">
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-white border border-blue-200/70 text-[#1d5bd6] flex items-center justify-center mx-auto overflow-hidden p-2 shadow-xs">
                {snapshot?.outletLogo ? (
                  <img
                    src={snapshot.outletLogo}
                    alt={outletName}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <Store className="w-8 h-8 sm:w-10 sm:h-10" />
                )}
              </div>

              <div className="space-y-2 max-w-2xl mx-auto">
                <h2 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-slate-900">
                  {title}
                </h2>
                <p className="text-sm sm:text-base text-slate-500 font-medium leading-relaxed">
                  {subtitle}
                </p>
              </div>

              <div className="pt-2 flex flex-col items-center">
                <p className="text-3xl sm:text-5xl font-extrabold font-mono-num text-[#1d5bd6] tracking-tight">
                  {formatClockTime(now)}
                </p>
                <p className="text-xs sm:text-sm font-semibold text-slate-400 mt-1">
                  {formatClockDate(now)}
                </p>
              </div>

              {promoText.trim() && (
                <div className="max-w-2xl mx-auto rounded-2xl bg-[#1d5bd6] text-white px-5 py-4 flex items-center justify-center gap-3 text-left shadow-xs">
                  <Sparkles className="w-5 h-5 text-blue-100 shrink-0" />
                  <p className="text-sm sm:text-base font-bold leading-snug">{promoText}</p>
                </div>
              )}

              <p className="text-xs font-semibold text-slate-400 pt-1">
                {snapshot
                  ? 'Layar siap menampilkan rincian pesanan Anda'
                  : 'Menunggu kasir memulai transaksi...'}
              </p>
            </div>
          </div>
        )}

        {/* STATE 2 & 3: ORDERING / CHECKOUT */}
        {(mode === 'ordering' || mode === 'checkout') && snapshot && (
          <div className="flex-1 min-h-0 max-w-6xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* LEFT: Live Cart Items & Breakdown */}
            <section className="lg:col-span-7 bg-white/88 rounded-2xl border border-blue-200/60 shadow-sm flex flex-col min-h-0 overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-blue-200/60 flex flex-wrap items-center justify-between gap-2 shrink-0 bg-blue-50/40">
                <div className="flex items-center gap-2.5">
                  <ShoppingBag className="w-5 h-5 text-[#1d5bd6]" />
                  <div>
                    <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                      {snapshot.orderNumber ? `Pesanan #${snapshot.orderNumber}` : 'Pesanan Anda'}
                    </h2>
                    <p className="text-xs text-slate-500 font-semibold">
                      {snapshot.itemCount} Item
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 text-xs font-semibold text-slate-600">
                  {snapshot.customerName && (
                    <span className="inline-flex items-center gap-1.5 bg-white/75 border border-blue-200/60 rounded-lg px-2.5 py-1">
                      <User className="w-3.5 h-3.5 text-[#1d5bd6]" />
                      <span>{snapshot.customerName}</span>
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1.5 bg-white/75 border border-blue-200/60 rounded-lg px-2.5 py-1">
                    <Utensils className="w-3.5 h-3.5 text-[#1d5bd6]" />
                    <span>
                      {snapshot.tableName
                        ? `${snapshot.orderType} · ${snapshot.tableName}`
                        : snapshot.orderType}
                    </span>
                  </span>
                </div>
              </div>

              {/* Items List */}
              <div className="flex-1 min-h-0 overflow-y-auto pos-scroll divide-y divide-blue-100/70 px-4 sm:px-5">
                {snapshot.items.map((item) => (
                  <div
                    key={item.lineId}
                    className="py-3 flex items-start justify-between gap-3"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <span className="inline-flex items-center justify-center min-w-[34px] h-7 rounded-lg bg-blue-50 border border-blue-100 text-[#1d5bd6] font-mono-num font-extrabold text-xs px-2 shrink-0">
                        {item.qty}x
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm sm:text-base font-bold text-slate-900 leading-snug">
                          {item.name}
                          {item.variantName ? (
                            <span className="text-slate-500 font-medium">
                              {' '}
                              · {item.variantName}
                            </span>
                          ) : null}
                        </p>
                        {item.modifiersText && (
                          <p className="text-xs text-slate-500 mt-0.5">+ {item.modifiersText}</p>
                        )}
                      </div>
                    </div>

                    <span
                      className={`text-sm sm:text-base font-extrabold font-mono-num shrink-0 ${
                        item.isFree ? 'text-emerald-600' : 'text-slate-900'
                      }`}
                    >
                      {item.isFree ? 'Gratis' : formatRupiah(item.lineTotal)}
                    </span>
                  </div>
                ))}
              </div>

              {/* Price Summary Footer */}
              <div className="px-4 sm:px-5 py-3.5 border-t border-blue-200/60 bg-blue-50/40 space-y-1.5 text-xs sm:text-sm shrink-0">
                <div className="flex items-center justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span className="font-mono-num font-bold text-slate-800">
                    {formatRupiah(snapshot.subtotal)}
                  </span>
                </div>
                {snapshot.discountTotal > 0 && (
                  <div className="flex items-center justify-between text-emerald-700">
                    <span>Diskon / Promo</span>
                    <span className="font-mono-num font-bold">
                      -{formatRupiah(snapshot.discountTotal)}
                    </span>
                  </div>
                )}
                {snapshot.serviceAmount > 0 && (
                  <div className="flex items-center justify-between text-slate-600">
                    <span>Biaya Layanan</span>
                    <span className="font-mono-num font-bold text-slate-800">
                      {formatRupiah(snapshot.serviceAmount)}
                    </span>
                  </div>
                )}
                {snapshot.taxAmount > 0 && (
                  <div className="flex items-center justify-between text-slate-600">
                    <span>Pajak</span>
                    <span className="font-mono-num font-bold text-slate-800">
                      {formatRupiah(snapshot.taxAmount)}
                    </span>
                  </div>
                )}
              </div>
            </section>

            {/* RIGHT: Total Banner + Checkout QRIS / Payment Progress */}
            <section className="lg:col-span-5 flex flex-col gap-3.5 min-h-0">
              {/* Cobalt TOTAL Card */}
              <div className="rounded-2xl bg-gradient-to-br from-[#1d5bd6] to-[#113ea3] text-white px-5 py-5 text-center shadow-[0_10px_28px_rgba(29,91,214,0.25)] border border-white/20 shrink-0">
                <p className="text-xs font-bold uppercase tracking-wider text-blue-100">
                  {mode === 'checkout' ? 'Total Tagihan' : 'Total Sementara'}
                </p>
                <p className="text-3xl sm:text-4xl font-extrabold font-mono-num mt-1 leading-tight">
                  {formatRupiah(snapshot.total)}
                </p>
              </div>

              {mode === 'ordering' ? (
                <div className="flex-1 min-h-0 bg-white/88 rounded-2xl border border-blue-200/60 shadow-sm p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <h3 className="text-lg font-extrabold text-slate-900">{title}</h3>
                    <p className="text-sm text-slate-500 leading-relaxed">{subtitle}</p>
                  </div>

                  {promoText.trim() && (
                    <div className="rounded-xl bg-blue-50/75 border border-blue-200/80 p-4 flex items-start gap-3">
                      <Sparkles className="w-5 h-5 text-[#1d5bd6] shrink-0 mt-0.5" />
                      <p className="text-xs sm:text-sm font-bold text-slate-800 leading-snug">
                        {promoText}
                      </p>
                    </div>
                  )}

                  <div className="rounded-xl bg-white/55 border border-blue-200/60 px-4 py-3 text-xs font-semibold text-slate-500 flex items-center justify-between">
                    <span>Status Pesanan</span>
                    <span className="text-[#1d5bd6] font-bold">Sedang diinput kasir</span>
                  </div>
                </div>
              ) : (
                <div className="flex-1 min-h-0 bg-white/88 rounded-2xl border border-blue-200/60 shadow-sm p-4 sm:p-5 flex flex-col gap-3.5 overflow-y-auto pos-scroll">
                  {/* Payment Totals Grid */}
                  <div className="grid grid-cols-3 gap-2 rounded-xl bg-blue-50/60 border border-blue-200/60 p-3 text-center shrink-0">
                    <div>
                      <p className="text-[11px] font-semibold text-slate-500">Dibayar</p>
                      <p className="text-sm sm:text-base font-extrabold font-mono-num text-slate-900 mt-0.5">
                        {formatRupiah(snapshot.paidAmount)}
                      </p>
                    </div>
                    <div className="border-x border-slate-200 px-1">
                      <p className="text-[11px] font-semibold text-slate-500">Sisa Bayar</p>
                      <p
                        className={`text-sm sm:text-base font-extrabold font-mono-num mt-0.5 ${
                          snapshot.remainingAmount > 0 ? 'text-red-600' : 'text-emerald-600'
                        }`}
                      >
                        {formatRupiah(snapshot.remainingAmount)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold text-slate-500">Kembalian</p>
                      <p
                        className={`text-sm sm:text-base font-extrabold font-mono-num mt-0.5 ${
                          snapshot.changeAmount > 0 ? 'text-emerald-600' : 'text-slate-900'
                        }`}
                      >
                        {formatRupiah(snapshot.changeAmount)}
                      </p>
                    </div>
                  </div>

                  {/* Added payment rows */}
                  {snapshot.addedPayments.length > 0 && (
                    <div className="space-y-1.5 shrink-0">
                      {snapshot.addedPayments.map((p, i) => (
                        <div
                          key={`${p.method}_${i}`}
                          className="rounded-xl border border-slate-200 px-3.5 py-2.5 flex items-center justify-between text-xs sm:text-sm"
                        >
                          <span className="font-bold text-slate-700 inline-flex items-center gap-2">
                            <CreditCard className="w-4 h-4 text-[#1d5bd6]" />
                            {p.method}
                          </span>
                          <span className="font-extrabold font-mono-num text-slate-900">
                            {formatRupiah(p.amount)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* QRIS Scan Panel */}
                  {shouldShowQris && (
                    <div className="flex-1 min-h-0 rounded-2xl border border-blue-200 bg-blue-50/50 p-4 flex flex-col items-center justify-center text-center gap-2.5">
                      <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#1d5bd6]">
                        <QrCode className="w-4 h-4" />
                        <span>SCAN QRIS UNTUK MEMBAYAR</span>
                      </div>
                      <div className="p-3 rounded-2xl bg-white border border-slate-200 shadow-xs">
                        {snapshot.qrisImage ? (
                          <img
                            src={snapshot.qrisImage}
                            alt="QRIS Outlet"
                            className="w-40 h-40 sm:w-44 sm:h-44 object-contain"
                          />
                        ) : (
                          <QRCodeSVG value={qrisPayload} size={164} />
                        )}
                      </div>
                      <div>
                        <p className="text-xs font-extrabold text-slate-900">
                          {snapshot.qrisMerchantName || outletName}
                        </p>
                        <p className="text-sm font-extrabold font-mono-num text-[#1d5bd6] mt-0.5">
                          {formatRupiah(qrAmount)}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Bank Transfer Info */}
                  {snapshot.activeCheckoutMethod === 'Transfer Bank' && (
                    <div className="rounded-2xl border border-blue-200/70 bg-blue-50/50 p-4 text-center space-y-1">
                      <p className="text-xs font-semibold text-slate-500">
                        Rekening Tujuan Transfer Bank
                      </p>
                      <p className="text-base font-extrabold text-slate-900">
                        {snapshot.bankInfo || 'Silakan konfirmasi rekening ke kasir'}
                      </p>
                      <p className="text-sm font-extrabold font-mono-num text-[#1d5bd6] pt-1">
                        {formatRupiah(
                          snapshot.activeCheckoutAmount || snapshot.remainingAmount
                        )}
                      </p>
                    </div>
                  )}

                  {!shouldShowQris &&
                    snapshot.activeCheckoutMethod !== 'Transfer Bank' && (
                      <div className="flex-1 flex items-center justify-center rounded-xl bg-white/55 border border-blue-200/60 p-4 text-center">
                        <p className="text-xs sm:text-sm font-semibold text-slate-600">
                          {snapshot.remainingAmount === 0 && snapshot.total > 0
                            ? 'Pembayaran sudah sesuai, menunggu konfirmasi kasir...'
                            : 'Silakan lakukan pembayaran di kasir'}
                        </p>
                      </div>
                    )}
                </div>
              )}
            </section>
          </div>
        )}

        {/* STATE 4: PAID / THANK YOU */}
        {mode === 'paid' && snapshot && (
          <div className="flex-1 min-h-0 max-w-3xl w-full mx-auto flex flex-col justify-center">
            <div className="bg-white/90 rounded-3xl border border-blue-200/60 shadow-md p-6 sm:p-10 text-center space-y-6">
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-emerald-50/85 border border-emerald-200 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-9 h-9 sm:w-11 sm:h-11" />
              </div>

              <div className="space-y-1.5">
                <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
                  Pembayaran Berhasil
                </h2>
                <p className="text-sm sm:text-base font-medium text-slate-500">
                  Terima kasih atas kunjungan Anda di {outletName}!
                </p>
                {snapshot.paidOrderNumber && (
                  <p className="text-xs font-extrabold font-mono-num text-[#1d5bd6] pt-1">
                    No. Order #{snapshot.paidOrderNumber} · {snapshot.paidPaymentMethod}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-2xl bg-blue-50/60 border border-blue-200/60 p-4 text-center">
                <div>
                  <p className="text-xs font-semibold text-slate-500">Total Tagihan</p>
                  <p className="text-lg font-extrabold font-mono-num text-slate-900 mt-0.5">
                    {formatRupiah(snapshot.total)}
                  </p>
                </div>
                <div className="sm:border-x border-slate-200">
                  <p className="text-xs font-semibold text-slate-500">Dibayar</p>
                  <p className="text-lg font-extrabold font-mono-num text-[#1d5bd6] mt-0.5">
                    {formatRupiah(snapshot.paidAmount)}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-semibold text-slate-500">Kembalian</p>
                  <p
                    className={`text-lg font-extrabold font-mono-num mt-0.5 ${
                      snapshot.changeAmount > 0 ? 'text-emerald-600' : 'text-slate-900'
                    }`}
                  >
                    {formatRupiah(snapshot.changeAmount)}
                  </p>
                </div>
              </div>

              {promoText.trim() && (
                <div className="rounded-xl bg-blue-50 border border-blue-200 px-4 py-3 text-xs sm:text-sm font-bold text-[#1d5bd6]">
                  {promoText}
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
