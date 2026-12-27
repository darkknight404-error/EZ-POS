import React, { useCallback, useMemo, useState } from 'react';
import {
  BarChart3,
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
import { PercetakanLogoMark } from './PercetakanLogoMark';

interface NavItemConfig {
  id: NavSection;
  labelKey: TranslationKey;
  shortLabel: string;
  expandedTitle: string;
  expandedSubtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}

const SIDEBAR_STORAGE_KEY = 'ezpos_sidebar_collapsed';

const NAV_ITEMS: NavItemConfig[] = [
  {
    id: 'pos',
    labelKey: 'nav_pos',
    shortLabel: 'POS',
    expandedTitle: 'Kasir POS',
    expandedSubtitle: 'Transaksi & meja',
    icon: LayoutGrid,
  },
  {
    id: 'order',
    labelKey: 'nav_order',
    shortLabel: 'Order',
    expandedTitle: 'Daftar Order',
    expandedSubtitle: 'Bill aktif & riwayat',
    icon: ReceiptText,
  },
  {
    id: 'spk',
    labelKey: 'nav_spk',
    shortLabel: 'SPK',
    expandedTitle: 'Antrian SPK',
    expandedSubtitle: 'Produksi & DP',
    icon: ClipboardList,
  },
  {
    id: 'produk',
    labelKey: 'nav_produk',
    shortLabel: 'Produk',
    expandedTitle: 'Kelola Produk',
    expandedSubtitle: 'Menu, harga & stok',
    icon: Package,
  },
  {
    id: 'pelanggan',
    labelKey: 'nav_pelanggan',
    shortLabel: 'Pelanggan',
    expandedTitle: 'Data Pelanggan',
    expandedSubtitle: 'Member & riwayat',
    icon: Users,
  },
  {
    id: 'shift',
    labelKey: 'nav_shift',
    shortLabel: 'Shift',
    expandedTitle: 'Shift Kasir',
    expandedSubtitle: 'Modal & rekap kas',
    icon: Clock,
  },
  {
    id: 'laporan',
    labelKey: 'nav_laporan',
    shortLabel: 'Laporan',
    expandedTitle: 'Laporan Usaha',
    expandedSubtitle: 'Omzet & analisa',
    icon: BarChart3,
  },
  {
    id: 'lainnya',
    labelKey: 'nav_lainnya',
    shortLabel: 'Lainnya',
    expandedTitle: 'Menu Lainnya',
    expandedSubtitle: 'Pengeluaran & fitur',
    icon: Layers,
  },
  {
    id: 'setting',
    labelKey: 'nav_setting',
    shortLabel: 'Pengaturan',
    expandedTitle: 'Pengaturan',
    expandedSubtitle: 'Outlet, printer & sync',
    icon: Settings,
  },
];

const readInitialCollapsed = (): boolean => {
  try {
    const raw = localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
};

export const Sidebar: React.FC = React.memo(() => {
  const { state, currentUser, activeNav, setActiveNav } = usePOS();

  // Keep collapse state local to avoid re-rendering the entire POSContext tree on toggle.
  const [collapsed, setCollapsed] = useState<boolean>(readInitialCollapsed);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  }, []);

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
      const translated = tr('en', item.labelKey);
      return translated === 'Settings' ? 'Settings' : translated;
    }
    return item.shortLabel;
  };

  const getExpandedTitle = (item: NavItemConfig) => {
    if (isPercetakan) {
      if (item.id === 'pos') return 'Kasir Cetak';
      if (item.id === 'order') return 'Order Cetak';
      if (item.id === 'produk') return 'Produk & Bahan';
    }
    if (state.settings.language === 'en') {
      return tr('en', item.labelKey);
    }
    return item.expandedTitle;
  };

  const getBadgeCount = (id: NavSection) => {
    if (id === 'order') return openOrdersCount;
    if (id === 'spk') return activeSpkCount;
    return 0;
  };

  const renderDesktopNavButton = (item: NavItemConfig) => {
    const Icon = item.icon;
    const isActive = activeNav === item.id;
    const shortLabel = getShortLabel(item);
    const expandedTitle = getExpandedTitle(item);
    const badgeCount = getBadgeCount(item.id);

    return (
      <button
        type="button"
        onClick={() => setActiveNav(item.id)}
        title={expandedTitle}
        className={`relative w-full h-[60px] flex items-center rounded-xl transition-colors duration-150 ${
          isActive
            ? 'bg-white text-[#1552d0] shadow-md'
            : 'text-blue-100 hover:bg-white/12 hover:text-white'
        }`}
      >
        {/* Fixed-width icon + label column so icons NEVER shift horizontally or vertically */}
        <div className="w-[68px] h-full shrink-0 flex flex-col items-center justify-center gap-1 relative">
          <Icon className="w-5 h-5 shrink-0" />
          <span
            className={`text-[10px] leading-none tracking-tight whitespace-nowrap max-w-[66px] truncate ${
              isActive ? 'font-extrabold text-[#1552d0]' : 'font-semibold text-blue-50/95'
            }`}
          >
            {shortLabel}
          </span>
          {badgeCount > 0 && collapsed && (
            <span
              className={`absolute top-1.5 right-2 min-w-[17px] h-[17px] px-1 rounded-full text-[9px] font-mono-num font-extrabold flex items-center justify-center shadow-xs ${
                isActive ? 'bg-[#1d5bd6] text-white' : 'bg-white text-[#1552d0]'
              }`}
            >
              {badgeCount > 99 ? '99+' : badgeCount}
            </span>
          )}
        </div>

        {/* Expanded detail column (GPU fade only, no layout thrash) */}
        {!collapsed && (
          <div className="sidebar-detail-enter flex-1 min-w-0 pr-3 flex items-center justify-between gap-2 text-left">
            <div className="min-w-0">
              <p
                className={`text-[13px] font-bold leading-tight truncate ${
                  isActive ? 'text-[#1552d0]' : 'text-white'
                }`}
              >
                {expandedTitle}
              </p>
              <p
                className={`text-[10px] leading-tight truncate mt-0.5 ${
                  isActive ? 'text-blue-600/80' : 'text-blue-100/80'
                }`}
              >
                {item.expandedSubtitle}
              </p>
            </div>
            {badgeCount > 0 && (
              <span
                className={`shrink-0 text-[11px] font-mono-num font-extrabold px-2 py-0.5 rounded-full ${
                  isActive ? 'bg-blue-100 text-[#1d5bd6]' : 'bg-white text-[#1552d0]'
                }`}
              >
                {badgeCount}
              </span>
            )}
          </div>
        )}
      </button>
    );
  };

  return (
    <>
      {/* Tablet & Desktop Left Collapsible Cobalt Blue Sidebar */}
      <aside
        className={`hidden md:flex flex-col bg-gradient-to-b from-[#1a56d4] via-[#154cc2] to-[#113ea3] text-white shrink-0 select-none overflow-hidden ${
          collapsed ? 'w-[80px]' : 'w-[240px]'
        }`}
      >
        {/* Top Bar: Toggle stays locked in the exact 80px slot so icons & button never jump */}
        <div className="h-[64px] shrink-0 flex items-center border-b border-white/15">
          <div className="w-[80px] h-full shrink-0 flex items-center justify-center">
            <button
              type="button"
              onClick={toggleCollapsed}
              className="w-10 h-10 rounded-full bg-white text-[#1552d0] hover:bg-blue-50 active:scale-95 flex items-center justify-center shadow-sm transition-transform duration-150 shrink-0"
              title={collapsed ? 'Perlebar Sidebar' : 'Perkecil Sidebar'}
              aria-label={collapsed ? 'Perlebar Sidebar' : 'Perkecil Sidebar'}
            >
              <ChevronsRight
                className={`w-5 h-5 transition-transform duration-200 ease-out ${
                  collapsed ? 'rotate-0' : 'rotate-180'
                }`}
              />
            </button>
          </div>

          {!collapsed && (
            <div className="sidebar-detail-enter flex-1 min-w-0 pr-3 flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-white text-[#1552d0] font-extrabold flex items-center justify-center text-xs shrink-0 shadow-xs overflow-hidden p-1">
                {state.settings.outletLogo && state.settings.showLogoInApp !== false ? (
                  <img
                    src={state.settings.outletLogo}
                    alt={state.settings.outletName}
                    className="w-full h-full object-contain"
                  />
                ) : isPercetakan && state.settings.showLogoInApp !== false ? (
                  <PercetakanLogoMark className="w-7 h-7" />
                ) : (
                  'EZ'
                )}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-extrabold tracking-tight truncate leading-tight">
                  EZ POS
                </p>
                <p className="text-[10px] text-blue-100 truncate mt-0.5">
                  {state.settings.outletName}
                </p>
              </div>
            </div>
          )}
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
                <div className="py-[2px]">{renderDesktopNavButton(item)}</div>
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
            {renderDesktopNavButton(settingItem)}
          </div>
        )}
      </aside>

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
