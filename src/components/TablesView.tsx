import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Check,
  ClipboardList,
  Plus,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { Order, TableItem } from '../types/pos';
import { formatRupiah } from '../utils/format';

interface TableGraphicProps {
  name: string;
  capacity: number;
  stateType: 'available' | 'occupied' | 'target';
}

const TableGraphic: React.FC<TableGraphicProps> = ({ name, capacity, stateType }) => {
  const palette =
    stateType === 'occupied'
      ? {
          tableFill: '#ffe4e6',
          tableStroke: '#f43f5e',
          chairFill: '#fecdd3',
          chairStroke: '#e11d48',
          textPrimary: '#881337',
          textSecondary: '#be123c',
        }
      : stateType === 'target'
      ? {
          tableFill: '#d1fae5',
          tableStroke: '#10b981',
          chairFill: '#a7f3d0',
          chairStroke: '#059669',
          textPrimary: '#064e3b',
          textSecondary: '#047857',
        }
      : {
          tableFill: '#eff6ff',
          tableStroke: '#1d5bd6',
          chairFill: '#e2e8f0',
          chairStroke: '#64748b',
          textPrimary: '#0f172a',
          textSecondary: '#1d5bd6',
        };

  const renderChairs = () => {
    if (capacity <= 2) {
      return (
        <>
          <rect
            x="17"
            y="36"
            width="10"
            height="20"
            rx="4"
            fill={palette.chairFill}
            stroke={palette.chairStroke}
            strokeWidth="1.6"
          />
          <rect
            x="93"
            y="36"
            width="10"
            height="20"
            rx="4"
            fill={palette.chairFill}
            stroke={palette.chairStroke}
            strokeWidth="1.6"
          />
        </>
      );
    }
    if (capacity <= 4) {
      return (
        <>
          <rect
            x="50"
            y="8"
            width="20"
            height="9"
            rx="4"
            fill={palette.chairFill}
            stroke={palette.chairStroke}
            strokeWidth="1.6"
          />
          <rect
            x="50"
            y="75"
            width="20"
            height="9"
            rx="4"
            fill={palette.chairFill}
            stroke={palette.chairStroke}
            strokeWidth="1.6"
          />
          <rect
            x="17"
            y="36"
            width="9"
            height="20"
            rx="4"
            fill={palette.chairFill}
            stroke={palette.chairStroke}
            strokeWidth="1.6"
          />
          <rect
            x="94"
            y="36"
            width="9"
            height="20"
            rx="4"
            fill={palette.chairFill}
            stroke={palette.chairStroke}
            strokeWidth="1.6"
          />
        </>
      );
    }
    if (capacity <= 6) {
      return (
        <>
          <rect
            x="33"
            y="8"
            width="20"
            height="9"
            rx="4"
            fill={palette.chairFill}
            stroke={palette.chairStroke}
            strokeWidth="1.6"
          />
          <rect
            x="67"
            y="8"
            width="20"
            height="9"
            rx="4"
            fill={palette.chairFill}
            stroke={palette.chairStroke}
            strokeWidth="1.6"
          />
          <rect
            x="33"
            y="75"
            width="20"
            height="9"
            rx="4"
            fill={palette.chairFill}
            stroke={palette.chairStroke}
            strokeWidth="1.6"
          />
          <rect
            x="67"
            y="75"
            width="20"
            height="9"
            rx="4"
            fill={palette.chairFill}
            stroke={palette.chairStroke}
            strokeWidth="1.6"
          />
          <rect
            x="10"
            y="36"
            width="9"
            height="20"
            rx="4"
            fill={palette.chairFill}
            stroke={palette.chairStroke}
            strokeWidth="1.6"
          />
          <rect
            x="101"
            y="36"
            width="9"
            height="20"
            rx="4"
            fill={palette.chairFill}
            stroke={palette.chairStroke}
            strokeWidth="1.6"
          />
        </>
      );
    }
    return (
      <>
        {[24, 50, 76].map((cx) => (
          <React.Fragment key={cx}>
            <rect
              x={cx}
              y="8"
              width="20"
              height="9"
              rx="4"
              fill={palette.chairFill}
              stroke={palette.chairStroke}
              strokeWidth="1.6"
            />
            <rect
              x={cx}
              y="75"
              width="20"
              height="9"
              rx="4"
              fill={palette.chairFill}
              stroke={palette.chairStroke}
              strokeWidth="1.6"
            />
          </React.Fragment>
        ))}
        <rect
          x="5"
          y="36"
          width="8"
          height="20"
          rx="4"
          fill={palette.chairFill}
          stroke={palette.chairStroke}
          strokeWidth="1.6"
        />
        <rect
          x="107"
          y="36"
          width="8"
          height="20"
          rx="4"
          fill={palette.chairFill}
          stroke={palette.chairStroke}
          strokeWidth="1.6"
        />
      </>
    );
  };

  const shortName = name.length > 11 ? `${name.slice(0, 10)}…` : name;

  return (
    <svg
      viewBox="0 0 120 92"
      className="w-full max-w-[136px] h-[94px] mx-auto select-none"
      aria-hidden="true"
    >
      {renderChairs()}
      {capacity <= 2 ? (
        <circle
          cx="60"
          cy="46"
          r="26"
          fill={palette.tableFill}
          stroke={palette.tableStroke}
          strokeWidth="2.2"
        />
      ) : capacity <= 4 ? (
        <rect
          x="32"
          y="22"
          width="56"
          height="48"
          rx="12"
          fill={palette.tableFill}
          stroke={palette.tableStroke}
          strokeWidth="2.2"
        />
      ) : capacity <= 6 ? (
        <rect
          x="24"
          y="22"
          width="72"
          height="48"
          rx="12"
          fill={palette.tableFill}
          stroke={palette.tableStroke}
          strokeWidth="2.2"
        />
      ) : (
        <rect
          x="17"
          y="22"
          width="86"
          height="48"
          rx="12"
          fill={palette.tableFill}
          stroke={palette.tableStroke}
          strokeWidth="2.2"
        />
      )}

      <text
        x="60"
        y="44"
        textAnchor="middle"
        fill={palette.textPrimary}
        fontSize="10.5"
        fontWeight="800"
      >
        {shortName}
      </text>
      <text
        x="60"
        y="57"
        textAnchor="middle"
        fill={palette.textSecondary}
        fontSize="8.5"
        fontWeight="700"
      >
        {capacity} kursi
      </text>
    </svg>
  );
};

export const TablesView: React.FC = () => {
  const {
    state,
    setDraftMeta,
    setActiveNav,
    setRequestedSettingsTab,
    loadOrderToDraft,
    moveTableOrder,
    assignOrderToTable,
    clearDraft,
  } = usePOS();
  const [areaFilter, setAreaFilter] = useState<string>('Semua');
  const [movingFrom, setMovingFrom] = useState<TableItem | null>(null);
  const [movingOrder, setMovingOrder] = useState<Order | null>(null);
  const [showOrderPickerModal, setShowOrderPickerModal] = useState(false);

  const areas = useMemo(() => {
    const unique = Array.from(
      new Set([...(state.tableAreas || []), ...state.tables.map((t) => t.area).filter(Boolean)])
    );
    return ['Semua', ...unique];
  }, [state.tableAreas, state.tables]);

  useEffect(() => {
    if (areaFilter !== 'Semua' && !areas.includes(areaFilter)) {
      setAreaFilter('Semua');
    }
  }, [areas, areaFilter]);

  const filtered = state.tables.filter((t) => areaFilter === 'Semua' || t.area === areaFilter);

  const openOrders = state.orders.filter((o) => o.status === 'open');
  const occupiedCount = state.tables.filter((t) => t.status !== 'available').length;
  const availableCount = state.tables.length - occupiedCount;

  const handleTableClick = (tbl: TableItem) => {
    if (movingOrder) {
      if (tbl.status === 'available' && tbl.id !== movingOrder.tableId) {
        const ok = assignOrderToTable(movingOrder.id, tbl.id);
        if (ok) setMovingOrder(null);
      }
      return;
    }

    if (movingFrom) {
      if (tbl.id === movingFrom.id) {
        setMovingFrom(null);
        return;
      }
      if (tbl.status === 'available') {
        moveTableOrder(movingFrom.id, tbl.id);
        setMovingFrom(null);
      }
      return;
    }

    if (tbl.status !== 'available' && tbl.activeOrderId) {
      loadOrderToDraft(tbl.activeOrderId);
    } else {
      clearDraft();
      setDraftMeta({ orderType: 'Dine In', tableId: tbl.id });
      setActiveNav('pos');
    }
  };

  return (
    <div className="flex-1 h-full overflow-y-auto pos-scroll bg-transparent p-4 sm:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Denah &amp; Manajemen Meja</h2>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 mt-1">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-blue-50 border border-[#1d5bd6] inline-block" />
              <span>{availableCount} meja kosong</span>
            </span>
            <span className="inline-flex items-center gap-1.5 font-semibold text-rose-700">
              <span className="w-2.5 h-2.5 rounded-xs bg-rose-500 inline-block" />
              <span>{occupiedCount} meja terisi</span>
            </span>
            <span className="hidden sm:inline text-slate-400">·</span>
            <span>Ketuk gambar meja untuk mulai atau buka tagihan</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start">
          {openOrders.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setMovingFrom(null);
                setShowOrderPickerModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200/80 bg-white/88 hover:bg-blue-50 text-[#1d5bd6] px-3.5 py-2 text-xs font-bold transition-colors min-h-[38px]"
            >
              <ClipboardList className="w-3.5 h-3.5" />
              <span>Order Tersimpan → Meja ({openOrders.length})</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setRequestedSettingsTab('tables');
              setActiveNav('setting');
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/90 ring-1 ring-blue-200/45 bg-white/88 hover:border-[#1d5bd6] text-slate-700 hover:text-[#1d5bd6] px-3 py-2 text-xs font-bold transition-colors min-h-[38px]"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Atur Meja &amp; Area</span>
          </button>

          <div className="flex items-center gap-1 p-1 bg-white/85 border border-white/90 ring-1 ring-blue-200/45 rounded-xl overflow-x-auto max-w-full">
            {areas.map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => setAreaFilter(a)}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors min-h-[36px] ${
                  areaFilter === a
                    ? 'bg-gradient-to-r from-[#1d5bd6] to-[#1549b8] text-white shadow-xs'
                    : 'text-slate-600 hover:bg-blue-50/70 hover:text-slate-900'
                }`}
              >
                {a}
              </button>
            ))}
          </div>
        </div>
      </div>

      {movingFrom && (
        <div className="rounded-xl bg-rose-50/90 border border-rose-200 p-3.5 flex items-center justify-between gap-3">
          <p className="text-xs sm:text-sm font-semibold text-rose-900">
            Mode Pindah Meja: Pilih gambar meja tujuan yang kosong untuk memindahkan{' '}
            <strong>{movingFrom.name}</strong>.
          </p>
          <button
            type="button"
            onClick={() => setMovingFrom(null)}
            className="text-xs font-bold text-rose-700 hover:underline shrink-0"
          >
            Batal Pindah
          </button>
        </div>
      )}

      {movingOrder && (
        <div className="rounded-xl bg-blue-50/90 border border-blue-200 p-3.5 flex items-center justify-between gap-3">
          <p className="text-xs sm:text-sm font-semibold text-slate-900">
            Pilih gambar meja kosong tujuan untuk pesanan{' '}
            <strong className="text-[#1d5bd6]">{movingOrder.orderNumber}</strong> (
            {movingOrder.customerName}
            {movingOrder.tableName ? ` · dari ${movingOrder.tableName}` : ' · Tanpa Meja'}).
          </p>
          <button
            type="button"
            onClick={() => setMovingOrder(null)}
            className="text-xs font-bold text-[#1d5bd6] hover:underline shrink-0"
          >
            Batal
          </button>
        </div>
      )}

      {/* Visual Floor Plan Grid */}
      {filtered.length === 0 ? (
        <div className="bg-white/88 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-10 text-center space-y-2">
          <p className="text-sm font-bold text-slate-800">Belum ada meja di area ini</p>
          <button
            type="button"
            onClick={() => {
              setRequestedSettingsTab('tables');
              setActiveNav('setting');
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#1d5bd6] to-[#1549b8] text-white px-4 py-2 text-xs font-bold"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Tambah Meja di Pengaturan</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-3.5">
          {filtered.map((tbl) => {
            const activeOrder = tbl.activeOrderId
              ? state.orders.find((o) => o.id === tbl.activeOrderId && o.status === 'open')
              : null;
            const isOccupied = tbl.status !== 'available' && Boolean(activeOrder);
            const isTargetMode = !isOccupied && Boolean(movingFrom || movingOrder);
            const graphicState: TableGraphicProps['stateType'] = isOccupied
              ? 'occupied'
              : isTargetMode
              ? 'target'
              : 'available';

            return (
              <div
                key={tbl.id}
                className={`rounded-2xl overflow-hidden flex flex-col justify-between transition-colors ${
                  isOccupied
                    ? 'bg-rose-50/85 border-2 border-rose-400/90 shadow-sm hover:border-rose-500'
                    : isTargetMode
                    ? 'bg-emerald-50/85 border-2 border-emerald-400/90 hover:border-emerald-500'
                    : 'bg-white/82 border border-white/90 ring-1 ring-blue-200/45 hover:border-[#1d5bd6] hover:bg-white shadow-[0_8px_30px_rgba(29,91,214,0.06)]'
                }`}
              >
                <div className="p-3.5 flex-1 flex flex-col justify-between">
                  <button
                    type="button"
                    onClick={() => handleTableClick(tbl)}
                    className="text-center flex-1 flex flex-col justify-between w-full group"
                  >
                    <div className="flex items-center justify-between gap-1.5 mb-1">
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                          isOccupied
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {tbl.area}
                      </span>
                      {isOccupied ? (
                        <span className="inline-flex items-center rounded-md bg-rose-500 px-2 py-0.5 text-[10px] font-bold text-white shrink-0">
                          Terisi
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-slate-400">
                          <Users className="w-3 h-3" />
                          {tbl.capacity}
                        </span>
                      )}
                    </div>

                    {/* Top-down SVG Table & Chairs Illustration */}
                    <div className="my-1 transition-transform group-hover:scale-[1.03]">
                      <TableGraphic
                        name={tbl.name}
                        capacity={tbl.capacity}
                        stateType={graphicState}
                      />
                    </div>

                    {isOccupied && activeOrder ? (
                      <div className="mt-1.5 pt-2 border-t border-rose-200/80 space-y-0.5 text-left">
                        <p className="text-xs font-bold text-rose-950 truncate">
                          {activeOrder.customerName}
                        </p>
                        <div className="flex items-center justify-between gap-1">
                          <p className="text-xs font-extrabold font-mono-num text-rose-600">
                            {formatRupiah(activeOrder.total)}
                          </p>
                          <p className="text-[10px] text-rose-700/80 font-mono-num shrink-0">
                            {activeOrder.items.length} item ·{' '}
                            {Math.max(
                              1,
                              Math.floor(
                                (Date.now() - new Date(activeOrder.createdAt).getTime()) / 60000
                              )
                            )}
                            m
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div
                        className={`mt-1.5 pt-2 border-t flex items-center justify-center gap-1 text-[11px] font-bold ${
                          isTargetMode
                            ? 'border-emerald-200 text-emerald-700'
                            : 'border-slate-100 text-[#1d5bd6]'
                        }`}
                      >
                        {isTargetMode ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Pilih Meja Ini</span>
                          </>
                        ) : (
                          <>
                            <Plus className="w-3.5 h-3.5" />
                            <span>Kosong · Buat Order</span>
                          </>
                        )}
                      </div>
                    )}
                  </button>

                  {isOccupied && !movingFrom && !movingOrder && (
                    <button
                      type="button"
                      onClick={() => setMovingFrom(tbl)}
                      className="mt-2 pt-2 border-t border-rose-200/80 w-full flex items-center justify-center gap-1 text-[11px] font-bold text-rose-700 hover:text-rose-900 hover:underline"
                    >
                      <ArrowRightLeft className="w-3 h-3" />
                      <span>Pindah Meja</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Saved Order Picker Modal to Move to a Table */}
      {showOrderPickerModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white/95 border border-white/90 ring-1 ring-blue-200/50 shadow-2xl overflow-hidden flex flex-col max-h-[80vh]">
            <div className="px-5 py-4 border-b border-blue-100/70 bg-blue-50/40 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Pilih Order Tersimpan untuk Pindah Meja
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pilih pesanan lalu ketuk gambar meja kosong tujuan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowOrderPickerModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-white/70"
                aria-label="Tutup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto pos-scroll divide-y divide-blue-100/70">
              {openOrders
                .slice()
                .sort((a, b) => Number(Boolean(a.tableId)) - Number(Boolean(b.tableId)))
                .map((ord) => (
                  <button
                    key={ord.id}
                    type="button"
                    onClick={() => {
                      setMovingOrder(ord);
                      setShowOrderPickerModal(false);
                    }}
                    className="w-full py-3 px-2 flex items-center justify-between gap-3 text-left hover:bg-blue-50/60 rounded-xl transition"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {ord.orderNumber} · {ord.customerName}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {ord.tableName ? `Saat ini: ${ord.tableName}` : 'Belum ada meja'} ·{' '}
                        {ord.items.length} item
                      </p>
                    </div>
                    <span className="text-xs font-extrabold font-mono-num text-[#1d5bd6] shrink-0">
                      {formatRupiah(ord.total)}
                    </span>
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
