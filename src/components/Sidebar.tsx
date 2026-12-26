import React from 'react';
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
import { PercetakanLogoMark } from './PercetakanLogoMark';

interface NavItemConfig {
  id: NavSection;
  labelKey: TranslationKey;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItemConfig[] = [
  { id: 'pos', labelKey: 'nav_pos', icon: LayoutGrid },
  { id: 'order', labelKey: 'nav_order', icon: ReceiptText },
  { id: 'spk', labelKey: 'nav_spk', icon: ClipboardList },
  { id: 'produk', labelKey: 'nav_produk', icon: Package },
  { id: 'pelanggan', labelKey: 'nav_pelanggan', icon: Users },
  { id: 'shift', labelKey: 'nav_shift', icon: Clock },
  { id: 'laporan', labelKey: 'nav_laporan', icon: BarChart3 },
  { id: 'lainnya', labelKey: 'nav_lainnya', icon: Layers },
  { id: 'setting', labelKey: 'nav_setting', icon: Settings },
];

export const Sidebar: React.FC = () => {
  const {
    state,
    currentUser,
    activeNav,
    setActiveNav,
    sidebarCollapsed,
    setSidebarCollapsed,
  } = usePOS();

  const canViewReports = currentUser?.permissions?.canViewReports !== false;
  const { supportsSpkAndDp, isPercetakan } = getBusinessFeatures(state.settings);
  const openOrdersCount = state.orders.filter((o) => o.status === 'open').length;
  const activeSpkCount = supportsSpkAndDp
    ? state.orders.filter(
        (o) =>
          o.status !== 'voided' &&
          (isPercetakanSpkOrDpOrder(o) || o.orderType === 'Cetak') &&
          (getOrderRemainingBalance(o) > 0 || o.spkStatus !== 'selesai_diambil')
      ).length
    : 0;
  const visibleItems = NAV_ITEMS.filter((item) => {
    if (item.id === 'laporan' && !canViewReports) return false;
    if (item.id === 'spk' && !supportsSpkAndDp) return false;
    return true;
  });

  const getNavLabel = (item: NavItemConfig) => {
    if (isPercetakan) {
      if (item.id === 'pos') return 'Kasir Cetak';
      if (item.id === 'order') return 'Order Cetak';
      if (item.id === 'produk') return 'Produk & Bahan';
    }
    return tr(state.settings.language, item.labelKey);
  };

  return (
    <>
      {/* Tablet & Desktop Left Collapsible Cobalt Blue Sidebar */}
      <aside
        className={`hidden md:flex flex-col bg-gradient-to-b from-[#1a56d4] via-[#154cc2] to-[#113ea3] text-white shrink-0 transition-[width] duration-200 select-none ${
          sidebarCollapsed ? 'w-[68px]' : 'w-[216px]'
        }`}
      >
        {/* Top Collapse / Brand Bar */}
        <div
          className={`flex items-center px-3 py-3.5 ${
            sidebarCollapsed ? 'justify-center' : 'justify-between'
          }`}
        >
          {!sidebarCollapsed && (
            <div className="flex items-center gap-2.5 min-w-0">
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
                <p className="text-sm font-extrabold tracking-tight truncate">
                  EZ POS
                </p>
                <p className="text-[10px] text-blue-100 truncate">{state.settings.outletName}</p>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            className="w-10 h-10 rounded-full bg-white text-[#1552d0] hover:bg-blue-50 flex items-center justify-center shadow-sm transition-colors shrink-0"
            title={sidebarCollapsed ? 'Perlebar Sidebar' : 'Perkecil Sidebar'}
          >
            {sidebarCollapsed ? (
              <ChevronsRight className="w-5 h-5" />
            ) : (
              <ChevronsLeft className="w-5 h-5" />
            )}
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto pos-scroll py-2 px-2.5 space-y-1.5">
          {visibleItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeNav === item.id;
            const label = getNavLabel(item);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveNav(item.id)}
                title={label}
                className={`relative w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold transition-colors min-h-[44px] ${
                  isActive
                    ? 'bg-white text-[#1552d0] shadow-md'
                    : 'text-blue-100 hover:bg-white/15 hover:text-white'
                } ${sidebarCollapsed ? 'justify-center px-0' : ''}`}
              >
                <Icon className="w-5 h-5 shrink-0" />
                {!sidebarCollapsed && (
                  <span className="flex-1 text-left truncate whitespace-nowrap">{label}</span>
                )}
                {!sidebarCollapsed && item.id === 'order' && openOrdersCount > 0 && (
                  <span
                    className={`text-xs font-mono-num font-bold px-1.5 py-0.5 rounded-md ${
                      isActive ? 'bg-blue-100 text-[#1d5bd6]' : 'bg-white/20 text-white'
                    }`}
                  >
                    {openOrdersCount}
                  </span>
                )}
                {!sidebarCollapsed && item.id === 'spk' && activeSpkCount > 0 && (
                  <span
                    className={`text-xs font-mono-num font-bold px-1.5 py-0.5 rounded-md ${
                      isActive ? 'bg-blue-100 text-[#1d5bd6]' : 'bg-white/20 text-white'
                    }`}
                  >
                    {activeSpkCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Mobile Horizontal Scrollable Navigation Strip (< md) */}
      <div className="md:hidden bg-gradient-to-r from-[#1a56d4] to-[#154cc2] text-white px-2 py-1.5 flex items-center gap-1 overflow-x-auto no-scrollbar shrink-0">
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeNav === item.id;
          const label = getNavLabel(item);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveNav(item.id)}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 min-h-[38px] ${
                isActive ? 'bg-white text-[#1552d0] shadow-xs' : 'text-blue-100 hover:bg-white/15'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{label}</span>
              {item.id === 'order' && openOrdersCount > 0 && (
                <span className="font-mono-num text-[11px] opacity-90">({openOrdersCount})</span>
              )}
              {item.id === 'spk' && activeSpkCount > 0 && (
                <span className="font-mono-num text-[11px] opacity-90">({activeSpkCount})</span>
              )}
            </button>
          );
        })}
      </div>
    </>
  );
};
