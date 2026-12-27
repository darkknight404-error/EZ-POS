import React, { useMemo, useSyncExternalStore } from 'react';
import {
  BarChart3,
  ChevronsLeft,
  ChevronsRight,
  ClipboardList,
  Clock,
  Layers,
  LayoutGrid,
  Package,
  ReceiptText,
  Settings,
  Users,
} from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { NavSection } from '../types/pos';
import { getBusinessFeatures } from '../utils/businessMode';
import { tr, TranslationKey } from '../utils/i18n';
import { getOrderRemainingBalance, isPercetakanSpkOrDpOrder } from '../utils/printing';

interface NavItemConfig {
  id: NavSection;
  labelKey: TranslationKey;
  shortLabel: string;
  fullLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}

const SIDEBAR_HIDDEN_STORAGE_KEY = 'ezpos_sidebar_hidden';

const readInitialHidden = (): boolean => {
  try {
    const raw = localStorage.getItem(SIDEBAR_HIDDEN_STORAGE_KEY);
    return raw === '1' || raw === 'true';
  } catch {
    return false;
  }
};

// Lightweight external store so toggling sidebar visibility ONLY re-renders
// Sidebar and SidebarShowButton — never POSContext, App, or the product grid.
let sidebarHiddenState: boolean = readInitialHidden();
const sidebarListeners = new Set<() => void>();

const subscribeSidebarHidden = (listener: () => void) => {
  sidebarListeners.add(listener);
  return () => {
    sidebarListeners.delete(listener);
  };
};

const getSidebarHiddenSnapshot = () => sidebarHiddenState;

const setSidebarHidden = (next: boolean) => {
  if (sidebarHiddenState === next) return;
  sidebarHiddenState = next;
  try {
    localStorage.setItem(SIDEBAR_HIDDEN_STORAGE_KEY, next ? '1' : '0');
  } catch {
    // Ignore storage quota errors
  }
  sidebarListeners.forEach((l) => l());
};

export const useSidebarHidden = () =>
  useSyncExternalStore(subscribeSidebarHidden, getSidebarHiddenSnapshot, () => false);

const NAV_ITEMS: NavItemConfig[] = [
  { id: 'pos', labelKey: 'nav_pos', shortLabel: 'POS', fullLabel: 'Kasir POS', icon: LayoutGrid },
  { id: 'order', labelKey: 'nav_order', shortLabel: 'Order', fullLabel: 'Daftar Order', icon: ReceiptText },
  { id: 'spk', labelKey: 'nav_spk', shortLabel: 'SPK', fullLabel: 'Antrian SPK', icon: ClipboardList },
  { id: 'produk', labelKey: 'nav_produk', shortLabel: 'Produk', fullLabel: 'Kelola Produk', icon: Package },
  { id: 'pelanggan', labelKey: 'nav_pelanggan', shortLabel: 'Pelanggan', fullLabel: 'Data Pelanggan', icon: Users },
  { id: 'shift', labelKey: 'nav_shift', shortLabel: 'Shift', fullLabel: 'Shift Kasir', icon: Clock },
  { id: 'laporan', labelKey: 'nav_laporan', shortLabel: 'Laporan', fullLabel: 'Laporan Usaha', icon: BarChart3 },
  { id: 'lainnya', labelKey: 'nav_lainnya', shortLabel: 'Lainnya', fullLabel: 'Menu Lainnya', icon: Layers },
  { id: 'setting', labelKey: 'nav_setting', shortLabel: 'Pengaturan', fullLabel: 'Pengaturan', icon: Settings },
];

/**
 * Compact header button shown only on desktop/tablet when the left sidebar is hidden.
 */
export const SidebarShowButton: React.FC = React.memo(() => {
  const hidden = useSidebarHidden();
  if (!hidden) return null;

  return (
    <button
      type="button"
      onClick={() => setSidebarHidden(false)}
      title="Tampilkan Menu"
      aria-label="Tampilkan Menu"
      className="hidden md:inline-flex items-center gap-1 h-7 px-2 rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] active:scale-95 text-white text-[11px] font-bold shadow-xs transition-colors shrink-0 mr-1"
    >
      <ChevronsRight className="w-4 h-4 shrink-0" />
      <span>Menu</span>
    </button>
  );
});

SidebarShowButton.displayName = 'SidebarShowButton';

export const Sidebar: React.FC = React.memo(() => {
  const { state, currentUser, activeNav, setActiveNav } = usePOS();
  const hidden = useSidebarHidden();

  const canViewReports = currentUser?.permissions?.canViewReports !== false;
  const { supportsSpkAndDp, isPercetakan } = getBusinessFeatures(state.settings);

  const openOrdersCount = useMemo(
    () => state.orders.filter((o) => o.status === 'open').length,
    [state.orders]
  );

  const activeSpkCount = useMemo(
    () =>
      supportsSpkAndDp
        ? state.orders.filter(
            (o) =>
              o.status !== 'voided' &&
              (isPercetakanSpkOrDpOrder(o) || o.orderType === 'Cetak') &&
              (getOrderRemainingBalance(o) > 0 || o.spkStatus !== 'selesai_diambil')
          ).length
        : 0,
    [state.orders, supportsSpkAndDp]
  );

  const visibleItems = useMemo(
    () =>
      NAV_ITEMS.filter((item) => {
        if (item.id === 'laporan' && !canViewReports) return false;
        if (item.id === 'spk' && !supportsSpkAndDp) return false;
        return true;
      }),
    [canViewReports, supportsSpkAndDp]
  );

  const mainItems = useMemo(
    () => visibleItems.filter((item) => item.id !== 'setting'),
    [visibleItems]
  );
  const settingItem = useMemo(
    () => visibleItems.find((item) => item.id === 'setting') || null,
    [visibleItems]
  );

  const getShortLabel = (item: NavItemConfig) => {
    if (isPercetakan) {
      if (item.id === 'pos') return 'Kasir';
      if (item.id === 'order') return 'Order';
      if (item.id === 'produk') return 'Produk';
    }
    if (state.settings.language === 'en') {
      return tr('en', item.labelKey);
    }
    return item.shortLabel;
  };

  const getFullLabel = (item: NavItemConfig) => {
    if (isPercetakan) {
      if (item.id === 'pos') return 'Kasir Cetak';
      if (item.id === 'order') return 'Order Cetak';
      if (item.id === 'produk') return 'Produk & Bahan';
    }
    if (state.settings.language === 'en') {
      return tr('en', item.labelKey);
    }
    return item.fullLabel;
  };

  const getBadgeCount = (id: NavSection) => {
    if (id === 'order') return openOrdersCount;
    if (id === 'spk') return activeSpkCount;
    return 0;
  };

  const renderRailButton = (item: NavItemConfig) => {
    const Icon = item.icon;
    const isActive = activeNav === item.id;
    const shortLabel = getShortLabel(item);
    const fullLabel = getFullLabel(item);
    const badgeCount = getBadgeCount(item.id);

    return (
      <button
        type="button"
        onClick={() => setActiveNav(item.id)}
        title={fullLabel}
        className={`relative w-full h-[60px] flex flex-col items-center justify-center gap-1 rounded-xl transition-colors duration-150 ${
          isActive
            ? 'bg-white text-[#1552d0] shadow-md'
            : 'text-blue-100 hover:bg-white/12 hover:text-white'
        }`}
      >
        <Icon className="w-5 h-5 shrink-0" />
        <span
          className={`text-[10px] leading-none tracking-tight whitespace-nowrap max-w-[66px] truncate ${
            isActive ? 'font-extrabold text-[#1552d0]' : 'font-semibold text-blue-50/95'
          }`}
        >
          {shortLabel}
        </span>
        {badgeCount > 0 && (
          <span
            className={`absolute top-1.5 right-2 min-w-[17px] h-[17px] px-1 rounded-full text-[9px] font-mono-num font-extrabold flex items-center justify-center shadow-xs ${
              isActive ? 'bg-[#1d5bd6] text-white' : 'bg-white text-[#1552d0]'
            }`}
          >
            {badgeCount > 99 ? '99+' : badgeCount}
          </span>
        )}
      </button>
    );
  };

  return (
    <>
      {/* Tablet & Desktop Left Hideable Cobalt Blue Icon Rail */}
      {!hidden && (
        <aside className="hidden md:flex flex-col w-[80px] bg-gradient-to-b from-[#1a56d4] via-[#154cc2] to-[#113ea3] text-white shrink-0 select-none overflow-hidden">
          {/* Top Hide Button */}
          <div className="h-[64px] shrink-0 flex items-center justify-center border-b border-white/15">
            <button
              type="button"
              onClick={() => setSidebarHidden(true)}
              className="w-10 h-10 rounded-full bg-white text-[#1552d0] hover:bg-blue-50 active:scale-95 flex items-center justify-center shadow-sm transition-transform duration-150 shrink-0"
              title="Sembunyikan Menu"
              aria-label="Sembunyikan Menu"
            >
              <ChevronsLeft className="w-5 h-5" />
            </button>
          </div>

          {/* Main Navigation Links with subtle dividers between items */}
          <nav className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-1.5 py-2 flex flex-col">
            {mainItems.map((item, idx) => {
              const nextItem = mainItems[idx + 1];
              const isActive = activeNav === item.id;
              const isNextActive = nextItem ? activeNav === nextItem.id : false;
              const showDivider = Boolean(nextItem) && !isActive && !isNextActive;

              return (
                <div key={item.id} className="shrink-0">
                  <div className="py-[2px]">{renderRailButton(item)}</div>
                  {showDivider && (
                    <div className="mx-3 border-b border-white/15" aria-hidden="true" />
                  )}
                </div>
              );
            })}
          </nav>

          {/* Bottom Pinned Setting Button */}
          {settingItem && (
            <div className="shrink-0 border-t border-white/20 bg-black/10 px-1.5 py-2">
              {renderRailButton(settingItem)}
            </div>
          )}
        </aside>
      )}

      {/* Mobile Horizontal Scrollable Navigation Strip (< md) */}
      <div className="md:hidden bg-gradient-to-r from-[#1a56d4] to-[#154cc2] text-white px-2 py-1.5 flex items-center gap-1 overflow-x-auto no-scrollbar shrink-0">
        {mainItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeNav === item.id;
          const label = getShortLabel(item);
          const badgeCount = getBadgeCount(item.id);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveNav(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 px-3 py-1.5 rounded-lg text-[10px] font-semibold whitespace-nowrap shrink-0 min-w-[56px] relative ${
                isActive ? 'bg-white text-[#1552d0] shadow-xs font-bold' : 'text-blue-100 hover:bg-white/15'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{label}</span>
              {badgeCount > 0 && (
                <span
                  className={`absolute top-1 right-1.5 min-w-[14px] h-[14px] px-0.5 rounded-full text-[9px] font-mono-num font-bold flex items-center justify-center ${
                    isActive ? 'bg-[#1d5bd6] text-white' : 'bg-white text-[#1552d0]'
                  }`}
                >
                  {badgeCount > 99 ? '99+' : badgeCount}
                </span>
              )}
            </button>
          );
        })}

        {settingItem && (
          <>
            <div className="w-px h-7 bg-white/25 mx-1 shrink-0" aria-hidden="true" />
            <button
              type="button"
              onClick={() => setActiveNav(settingItem.id)}
              className={`flex flex-col items-center justify-center gap-0.5 px-3 py-1.5 rounded-lg text-[10px] font-semibold whitespace-nowrap shrink-0 min-w-[56px] ${
                activeNav === settingItem.id
                  ? 'bg-white text-[#1552d0] shadow-xs font-bold'
                  : 'text-blue-100 hover:bg-white/15'
              }`}
            >
              <settingItem.icon className="w-4 h-4 shrink-0" />
              <span>{getShortLabel(settingItem)}</span>
            </button>
          </>
        )}
      </div>
    </>
  );
});

Sidebar.displayName = 'Sidebar';
