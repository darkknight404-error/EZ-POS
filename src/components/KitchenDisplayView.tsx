import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  Maximize2,
  Minimize2,
  RotateCcw,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { getOrCreateClientId } from '../utils/clientServerSync';
import {
  broadcastKdsAckLocal,
  createEmptyKdsAck,
  DEFAULT_KDS_STATIONS,
  getKdsRoomCode,
  KdsAckState,
  KdsOrderTicket,
  KdsOrdersSnapshot,
  loadKdsAckLocal,
  loadKdsOrdersLocal,
  playKdsChime,
  publishKdsAckCloud,
  subscribeKdsAckCloud,
  subscribeKdsAckLocal,
  subscribeKdsOrdersCloud,
  subscribeKdsOrdersLocal,
} from '../utils/kdsSync';

function formatElapsed(createdAtIso: string, nowMs: number): { label: string; minutes: number } {
  const start = new Date(createdAtIso).getTime();
  if (Number.isNaN(start)) return { label: '00:00', minutes: 0 };
  const diffSec = Math.max(0, Math.floor((nowMs - start) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  const hrs = Math.floor(mins / 60);
  if (hrs > 0) {
    return {
      label: `${hrs}:${String(mins % 60).padStart(2, '0')}:${String(secs).padStart(2, '0')}`,
      minutes: mins,
    };
  }
  return {
    label: `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`,
    minutes: mins,
  };
}

function formatClock(nowMs: number): string {
  const d = new Date(nowMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export const KitchenDisplayView: React.FC = () => {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const roomCode = useMemo(() => getKdsRoomCode(params.get('room') || undefined), [params]);
  const initialStation = params.get('station') || 'all';

  const [snapshot, setSnapshot] = useState<KdsOrdersSnapshot | null>(() => loadKdsOrdersLocal());
  const [ack, setAck] = useState<KdsAckState>(() => loadKdsAckLocal());
  const [selectedStation, setSelectedStation] = useState<string>(initialStation);
  const [filterTab, setFilterTab] = useState<'pending' | 'done' | 'all'>('pending');
  const [cloudConnected, setCloudConnected] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const clientIdRef = useRef<string>(`${getOrCreateClientId()}_kds`);
  const seenOrderIdsRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef(false);

  // Live 1-second timer for kitchen ticket timers & clock
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Track fullscreen state
  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // ignore unsupported fullscreen
    }
  };

  // Subscribe to incoming orders (Local + Cloud Firestore)
  useEffect(() => {
    const handleIncomingOrders = (next: KdsOrdersSnapshot) => {
      // Play alert chime when brand new order ticket arrives
      if (initializedRef.current && soundEnabled && next.soundEnabled !== false) {
        const hasNew = next.tickets.some((t) => !seenOrderIdsRef.current.has(t.orderId));
        if (hasNew) {
          playKdsChime();
        }
      }
      const nextIds = new Set<string>();
      for (const t of next.tickets) nextIds.add(t.orderId);
      seenOrderIdsRef.current = nextIds;
      initializedRef.current = true;
      setSnapshot(next);
    };

    const unsubLocal = subscribeKdsOrdersLocal(handleIncomingOrders);
    const unsubCloud = subscribeKdsOrdersCloud(
      roomCode,
      (remote) => {
        setCloudConnected(true);
        handleIncomingOrders(remote);
      },
      () => {
        setCloudConnected(false);
      }
    );

    return () => {
      unsubLocal();
      unsubCloud();
    };
  }, [roomCode, soundEnabled]);

  // Subscribe to KDS confirmations from other kitchen tablets / tabs
  useEffect(() => {
    const mergeAck = (incoming: KdsAckState) => {
      setAck((prev) => {
        const prevTs = new Date(prev.updatedAt).getTime() || 0;
        const nextTs = new Date(incoming.updatedAt).getTime() || 0;
        if (nextTs >= prevTs) return incoming;
        return prev;
      });
    };

    const unsubLocal = subscribeKdsAckLocal(mergeAck);
    const unsubCloud = subscribeKdsAckCloud(roomCode, mergeAck);

    return () => {
      unsubLocal();
      unsubCloud();
    };
  }, [roomCode]);

  const commitAck = useCallback(
    (nextAck: KdsAckState) => {
      setAck(nextAck);
      broadcastKdsAckLocal(nextAck);
      void publishKdsAckCloud(roomCode, clientIdRef.current, nextAck);
    },
    [roomCode]
  );

  const stations = useMemo(() => {
    if (snapshot?.stations && snapshot.stations.length > 0) return snapshot.stations;
    return DEFAULT_KDS_STATIONS;
  }, [snapshot]);

  // Filter tickets & items by selected KDS station
  const stationTickets = useMemo(() => {
    const raw = snapshot?.tickets || [];
    const result: Array<KdsOrderTicket & { doneCount: number; isComplete: boolean }> = [];

    for (const ticket of raw) {
      const filteredItems =
        selectedStation === 'all'
          ? ticket.items
          : ticket.items.filter(
              (it) => it.stationIds.length === 0 || it.stationIds.includes(selectedStation)
            );
      if (filteredItems.length === 0) continue;

      const ticketMarkedDone = Boolean(ack.ticketDone[ticket.orderId]);
      const doneCount = filteredItems.filter(
        (it) => ticketMarkedDone || Boolean(ack.itemDone[it.key])
      ).length;
      const isComplete = ticketMarkedDone || doneCount === filteredItems.length;

      result.push({
        ...ticket,
        items: filteredItems,
        doneCount,
        isComplete,
      });
    }
    return result;
  }, [snapshot, selectedStation, ack]);

  const pendingCount = useMemo(
    () => stationTickets.filter((t) => !t.isComplete).length,
    [stationTickets]
  );
  const doneCountTotal = useMemo(
    () => stationTickets.filter((t) => t.isComplete).length,
    [stationTickets]
  );

  const displayedTickets = useMemo(() => {
    if (filterTab === 'pending') return stationTickets.filter((t) => !t.isComplete);
    if (filterTab === 'done') {
      return stationTickets
        .filter((t) => t.isComplete)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }
    return stationTickets;
  }, [stationTickets, filterTab]);

  const handleToggleItem = (ticket: KdsOrderTicket, itemKey: string) => {
    const nowIso = new Date().toISOString();
    const nextItemDone = { ...ack.itemDone };
    const nextTicketDone = { ...ack.ticketDone };

    const currentlyDone = Boolean(nextTicketDone[ticket.orderId] || nextItemDone[itemKey]);

    if (currentlyDone) {
      delete nextItemDone[itemKey];
      delete nextTicketDone[ticket.orderId];
    } else {
      nextItemDone[itemKey] = nowIso;
    }

    commitAck({
      updatedAt: nowIso,
      itemDone: nextItemDone,
      ticketDone: nextTicketDone,
    });
  };

  const handleCompleteTicket = (ticket: KdsOrderTicket) => {
    const nowIso = new Date().toISOString();
    const nextItemDone = { ...ack.itemDone };
    const nextTicketDone = { ...ack.ticketDone };
    for (const it of ticket.items) {
      nextItemDone[it.key] = nowIso;
    }
    // Only mark whole ticket done if viewing all stations or all ticket items done
    if (selectedStation === 'all') {
      nextTicketDone[ticket.orderId] = nowIso;
    }
    commitAck({
      updatedAt: nowIso,
      itemDone: nextItemDone,
      ticketDone: nextTicketDone,
    });
  };

  const handleReopenTicket = (ticket: KdsOrderTicket) => {
    const nowIso = new Date().toISOString();
    const nextItemDone = { ...ack.itemDone };
    const nextTicketDone = { ...ack.ticketDone };
    for (const it of ticket.items) {
      delete nextItemDone[it.key];
    }
    delete nextTicketDone[ticket.orderId];
    commitAck({
      updatedAt: nowIso,
      itemDone: nextItemDone,
      ticketDone: nextTicketDone,
    });
  };

  const handleClearCompletedHistory = () => {
    commitAck(createEmptyKdsAck());
  };

  const activeStationLabel =
    selectedStation === 'all'
      ? 'Semua Station'
      : stations.find((s) => s.id === selectedStation)?.name || selectedStation;

  return (
    <div className="min-h-dvh h-dvh flex flex-col bg-[#0b1220] text-slate-100 select-none overflow-hidden">
      {/* Top Bar */}
      <header className="shrink-0 bg-[#111c33] border-b border-slate-700/70 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#1d5bd6] text-white flex items-center justify-center shrink-0 shadow-sm">
            <ChefHat className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-sm sm:text-base font-extrabold tracking-tight text-white truncate">
                Kitchen Display — {snapshot?.outletName || 'EZ POS'}
              </h1>
              <span className="hidden sm:inline-flex items-center rounded-md bg-blue-500/20 border border-blue-400/30 px-2 py-0.5 text-[10px] font-bold text-blue-200">
                {activeStationLabel}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 font-mono-num flex items-center gap-2">
              <span>Room: {roomCode}</span>
              <span className="inline-flex items-center gap-1">
                {cloudConnected ? (
                  <>
                    <Wifi className="w-3 h-3 text-emerald-400" />
                    <span className="text-emerald-400 font-semibold">Live</span>
                  </>
                ) : (
                  <>
                    <WifiOff className="w-3 h-3 text-amber-400" />
                    <span className="text-amber-300 font-semibold">Lokal</span>
                  </>
                )}
              </span>
            </p>
          </div>
        </div>

        {/* Center Status Tabs */}
        <div className="flex items-center gap-1 bg-slate-900/70 border border-slate-700/70 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setFilterTab('pending')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
              filterTab === 'pending'
                ? 'bg-[#1d5bd6] text-white'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            Menunggu ({pendingCount})
          </button>
          <button
            type="button"
            onClick={() => setFilterTab('done')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
              filterTab === 'done'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            Selesai ({doneCountTotal})
          </button>
          <button
            type="button"
            onClick={() => setFilterTab('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
              filterTab === 'all'
                ? 'bg-slate-700 text-white'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            Semua ({stationTickets.length})
          </button>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden md:flex items-center gap-1.5 rounded-lg bg-slate-900/70 border border-slate-700/70 px-2.5 py-1.5 text-xs font-mono-num font-bold text-slate-200">
            <Clock className="w-3.5 h-3.5 text-blue-400" />
            <span>{formatClock(nowMs)}</span>
          </div>

          <button
            type="button"
            onClick={() => {
              const next = !soundEnabled;
              setSoundEnabled(next);
              if (next) playKdsChime();
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
              soundEnabled
                ? 'bg-blue-500/20 border-blue-400/40 text-blue-200'
                : 'bg-slate-800 border-slate-700 text-slate-400'
            }`}
            title={soundEnabled ? 'Bisukan notifikasi' : 'Aktifkan bunyi pesanan masuk'}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            <span className="hidden sm:inline">{soundEnabled ? 'Suara' : 'Bisu'}</span>
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200"
            title={isFullscreen ? 'Keluar Fullscreen' : 'Fullscreen'}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Station Switcher Strip */}
      <div className="shrink-0 bg-[#0e172a] border-b border-slate-800 px-4 py-2 flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedStation('all')}
            className={`shrink-0 rounded-full px-3.5 py-1 text-xs font-bold transition ${
              selectedStation === 'all'
                ? 'bg-[#1d5bd6] text-white'
                : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
            }`}
          >
            Semua Station
          </button>
          {stations.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => setSelectedStation(st.id)}
              className={`shrink-0 rounded-full px-3.5 py-1 text-xs font-bold transition ${
                selectedStation === st.id
                  ? 'bg-[#1d5bd6] text-white'
                  : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
              }`}
            >
              {st.name}
            </button>
          ))}
        </div>

        {filterTab === 'done' && doneCountTotal > 0 && (
          <button
            type="button"
            onClick={handleClearCompletedHistory}
            className="shrink-0 text-[11px] font-bold text-slate-400 hover:text-amber-300 underline"
          >
            Reset Konfirmasi KDS
          </button>
        )}
      </div>

      {/* Tickets Grid */}
      <main className="flex-1 min-h-0 overflow-y-auto pos-scroll p-4">
        {displayedTickets.length === 0 ? (
          <div className="h-full min-h-[280px] flex flex-col items-center justify-center text-center text-slate-400 space-y-2">
            <div className="w-16 h-16 rounded-2xl bg-slate-800/80 border border-slate-700 flex items-center justify-center mb-1">
              <ChefHat className="w-8 h-8 text-slate-500" />
            </div>
            <p className="text-base font-bold text-slate-200">
              {filterTab === 'pending'
                ? 'Tidak ada pesanan menunggu'
                : filterTab === 'done'
                ? 'Belum ada pesanan selesai dikonfirmasi'
                : 'Belum ada pesanan masuk'}
            </p>
            <p className="text-xs text-slate-500 max-w-md">
              Pesanan baru dari kasir atau Order Online yang diarahkan ke{' '}
              <span className="font-semibold text-slate-300">{activeStationLabel}</span> akan
              langsung muncul otomatis di layar ini.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5 items-start">
            {displayedTickets.map((ticket) => {
              const elapsed = formatElapsed(ticket.createdAt, nowMs);
              const timerClass = ticket.isComplete
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                : elapsed.minutes >= 20
                ? 'bg-red-500/25 text-red-200 border-red-500/40 animate-pulse'
                : elapsed.minutes >= 10
                ? 'bg-amber-500/25 text-amber-200 border-amber-500/40'
                : 'bg-blue-500/20 text-blue-200 border-blue-400/30';

              const progressPct = Math.round((ticket.doneCount / ticket.items.length) * 100);

              return (
                <article
                  key={ticket.orderId}
                  className={`rounded-2xl border overflow-hidden flex flex-col shadow-lg transition-colors ${
                    ticket.isComplete
                      ? 'bg-[#122620] border-emerald-600/40'
                      : 'bg-[#162238] border-slate-700/80'
                  }`}
                >
                  {/* Ticket Header */}
                  <div className="px-4 py-3 border-b border-slate-700/60 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-base font-extrabold font-mono-num text-white">
                          {ticket.queueNumber ? `#${ticket.queueNumber}` : ticket.orderNumber}
                        </span>
                        <span className="rounded-md bg-slate-800 border border-slate-600/60 px-1.5 py-0.5 text-[10px] font-bold text-slate-200">
                          {ticket.orderType}
                        </span>
                      </div>
                      <p className="text-xs font-bold text-blue-300 mt-0.5 truncate">
                        {ticket.tableName ? `Meja: ${ticket.tableName}` : ticket.customerName}
                      </p>
                      <p className="text-[10px] font-mono-num text-slate-400 truncate">
                        {ticket.orderNumber}
                        {ticket.tableName && ticket.customerName !== '-'
                          ? ` · ${ticket.customerName}`
                          : ''}
                      </p>
                    </div>

                    <div
                      className={`shrink-0 inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-mono-num font-extrabold ${timerClass}`}
                    >
                      <Clock className="w-3.5 h-3.5" />
                      <span>{ticket.isComplete ? 'Selesai' : elapsed.label}</span>
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div className="h-1 bg-slate-800 w-full">
                    <div
                      className={`h-full transition-all duration-200 ${
                        ticket.isComplete ? 'bg-emerald-500' : 'bg-[#1d5bd6]'
                      }`}
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>

                  {/* Order Note */}
                  {ticket.note && (
                    <div className="mx-3 mt-2.5 rounded-lg bg-amber-500/15 border border-amber-400/30 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200">
                      Catatan: {ticket.note}
                    </div>
                  )}

                  {/* Items Checklist */}
                  <div className="p-3 space-y-1.5 flex-1">
                    {ticket.items.map((it) => {
                      const itemDone =
                        Boolean(ack.ticketDone[ticket.orderId]) || Boolean(ack.itemDone[it.key]);
                      return (
                        <button
                          key={it.key}
                          type="button"
                          onClick={() => handleToggleItem(ticket, it.key)}
                          className={`w-full text-left rounded-xl border px-3 py-2.5 flex items-start gap-2.5 transition active:scale-[0.98] ${
                            itemDone
                              ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-200'
                              : 'bg-slate-800/75 border-slate-700/80 hover:border-blue-400/50 text-white'
                          }`}
                        >
                          <span
                            className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                              itemDone
                                ? 'bg-emerald-500 border-emerald-400 text-white'
                                : 'border-slate-500 bg-slate-900/60'
                            }`}
                          >
                            {itemDone && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-sm font-bold leading-snug ${
                                itemDone ? 'line-through opacity-75' : ''
                              }`}
                            >
                              <span className="font-mono-num text-blue-300 mr-1.5">{it.qty}x</span>
                              {it.name}
                            </p>
                            {it.variantName && (
                              <p className="text-[11px] text-slate-300 mt-0.5">
                                {it.variantName}
                              </p>
                            )}
                            {it.modifiersText && (
                              <p className="text-[11px] text-sky-300/90 mt-0.5">
                                + {it.modifiersText}
                              </p>
                            )}
                            {it.note && (
                              <p className="text-[11px] font-semibold text-amber-300 mt-0.5">
                                Note: {it.note}
                              </p>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Footer Action */}
                  <div className="px-3 pb-3 pt-1 flex items-center justify-between gap-2">
                    {ticket.isComplete ? (
                      <button
                        type="button"
                        onClick={() => handleReopenTicket(ticket)}
                        className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-600 bg-slate-800 hover:bg-slate-700 py-2.5 text-xs font-bold text-slate-200 transition"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Kembalikan ke Menunggu</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleCompleteTicket(ticket)}
                        className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98] py-2.5 text-xs font-extrabold text-white shadow-sm transition"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>
                          Selesai Semua ({ticket.doneCount}/{ticket.items.length})
                        </span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
};
