import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Award,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Coins,
  Copy,
  Gift,
  History,
  MapPin,
  Phone,
  RefreshCw,
  Search,
  ShoppingBag,
  Store,
  Ticket,
  TrendingDown,
  TrendingUp,
  User,
  Wallet,
} from 'lucide-react';
import { Coupon } from '../types/pos';
import {
  findLocalStorefrontSlugs,
  loadLastCustomerPortalPhone,
  loadLastCustomerPortalSlug,
  lookupCustomerMember,
  normalizeCustomerPhone,
  PublicMemberSnapshot,
  PublicPointReward,
  saveLastCustomerPortalPhone,
  saveLastCustomerPortalSlug,
} from '../utils/customerPortal';
import { formatDateShort, formatDateTime, formatRupiah } from '../utils/format';
import {
  fetchStorefrontApi,
  PublicStorefrontPayload,
  slugifyOutletName,
} from '../utils/onlineOrder';

interface CustomerPortalViewProps {
  initialSlug?: string;
  initialPhone?: string;
}

type PromoTab = 'voucher' | 'coupon';

function getTodayIsoDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getCouponAvailabilityStatus(
  coupon: Coupon
): { usable: boolean; label: string } {
  if (!coupon.active) return { usable: false, label: 'Nonaktif' };
  const today = getTodayIsoDate();
  if (coupon.startDate && coupon.startDate > today) {
    return { usable: false, label: `Mulai ${formatDateShort(coupon.startDate)}` };
  }
  if (coupon.endDate && coupon.endDate < today) {
    return { usable: false, label: 'Sudah Berakhir' };
  }
  if (
    typeof coupon.usageLimit === 'number' &&
    coupon.usageLimit > 0 &&
    coupon.usedCount >= coupon.usageLimit
  ) {
    return { usable: false, label: 'Kuota Habis' };
  }
  return { usable: true, label: 'Aktif' };
}

function getRewardTitle(r: PublicPointReward): string {
  if (r.label && r.label.trim()) return r.label.trim();
  const type = r.rewardType || 'product';
  if (type === 'discount_percent') {
    return `Voucher Diskon ${r.discountValue || 0}%`;
  }
  if (type === 'discount_amount') {
    return `Voucher Potongan ${formatRupiah(r.discountValue || 0)}`;
  }
  const prodName = r.productName || 'Produk Pilihan';
  return r.qty > 1 ? `Gratis ${r.qty}x ${prodName}` : `Gratis ${prodName}`;
}

function getRewardSubtitle(r: PublicPointReward): string {
  const type = r.rewardType || 'product';
  if (type === 'discount_percent') {
    return 'Potongan persentase untuk total tagihan saat transaksi di kasir.';
  }
  if (type === 'discount_amount') {
    return 'Potongan nominal langsung saat pembayaran di kasir.';
  }
  return 'Tukar poin langsung dengan menu/produk gratis di kasir.';
}

export const CustomerPortalView: React.FC<CustomerPortalViewProps> = ({
  initialSlug = '',
  initialPhone = '',
}) => {
  const localSlugs = useMemo(() => findLocalStorefrontSlugs(), []);
  const resolvedInitialSlug = useMemo(() => {
    if (initialSlug) return slugifyOutletName(initialSlug, '');
    const saved = loadLastCustomerPortalSlug();
    if (saved) return saved;
    if (localSlugs.length === 1) return localSlugs[0];
    return '';
  }, [initialSlug, localSlugs]);

  const [activeSlug, setActiveSlug] = useState(resolvedInitialSlug);
  const [slugDraft, setSlugDraft] = useState(resolvedInitialSlug);
  const [switchingOutlet, setSwitchingOutlet] = useState(!resolvedInitialSlug);

  const [loadingStore, setLoadingStore] = useState(Boolean(resolvedInitialSlug));
  const [storeError, setStoreError] = useState('');
  const [storefront, setStorefront] = useState<PublicStorefrontPayload | null>(null);

  const [phoneInput, setPhoneInput] = useState('');
  const [checkingMember, setCheckingMember] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [memberError, setMemberError] = useState('');
  const [member, setMember] = useState<PublicMemberSnapshot | null>(null);

  const [promoTab, setPromoTab] = useState<PromoTab>('voucher');
  const [showHistory, setShowHistory] = useState(true);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const loadOutlet = useCallback(async (slug: string) => {
    const clean = slugifyOutletName(slug, '');
    if (!clean) {
      setStorefront(null);
      setStoreError('Masukkan kode/link outlet yang valid.');
      setSwitchingOutlet(true);
      return;
    }
    setLoadingStore(true);
    setStoreError('');
    const res = await fetchStorefrontApi(clean);
    if (res.ok && res.storefront) {
      setStorefront(res.storefront);
      setActiveSlug(clean);
      setSlugDraft(clean);
      setSwitchingOutlet(false);
      saveLastCustomerPortalSlug(clean);
    } else if (res.disabled) {
      // Allow portal to show friendly disabled message
      setStorefront(null);
      setStoreError(res.message || 'Halaman outlet sedang dinonaktifkan sementara.');
      setSwitchingOutlet(true);
    } else {
      setStorefront(null);
      setStoreError(
        `Outlet "${clean}" belum ditemukan. Periksa kembali kode outlet dari struk atau QR toko.`
      );
      setSwitchingOutlet(true);
    }
    setLoadingStore(false);
  }, []);

  const performLookup = useCallback(
    async (slug: string, rawPhone: string, persistPhone = true) => {
      const clean = slugifyOutletName(slug, '');
      const norm = normalizeCustomerPhone(rawPhone);
      if (!clean) return;
      if (!norm || norm.length < 7) {
        setMemberError('Masukkan nomor HP / WhatsApp yang valid (minimal 7 digit).');
        setMember(null);
        setHasSearched(false);
        return;
      }
      setCheckingMember(true);
      setMemberError('');
      setHasSearched(true);
      const res = await lookupCustomerMember(clean, norm);
      if (!res.ok) {
        setMember(null);
        setMemberError(res.errorMessage || 'Gagal mengecek data member.');
      } else if (res.found && res.member) {
        setMember(res.member);
        if (persistPhone) saveLastCustomerPortalPhone(clean, norm);
      } else {
        setMember(null);
      }
      setCheckingMember(false);
    },
    []
  );

  useEffect(() => {
    if (resolvedInitialSlug) {
      void loadOutlet(resolvedInitialSlug);
    }
  }, [resolvedInitialSlug, loadOutlet]);

  // Auto-load phone from URL query or remembered phone when storefront finishes loading
  useEffect(() => {
    if (!storefront) return;
    const presetPhone = initialPhone || loadLastCustomerPortalPhone(storefront.slug);
    if (presetPhone && !hasSearched && !member) {
      setPhoneInput(presetPhone);
      void performLookup(storefront.slug, presetPhone, false);
    }
    const hasVouchers = (storefront.pointRewards || []).length > 0;
    const hasCoupons = (storefront.coupons || []).length > 0;
    if (!hasVouchers && hasCoupons) {
      setPromoTab('coupon');
    }
  }, [storefront, initialPhone, hasSearched, member, performLookup]);

  const handleOpenOutlet = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = slugifyOutletName(slugDraft, '');
    if (!clean) {
      setStoreError('Masukkan kode outlet terlebih dahulu.');
      return;
    }
    setMember(null);
    setHasSearched(false);
    setPhoneInput('');
    setMemberError('');
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `/customer/${encodeURIComponent(clean)}`);
    }
    void loadOutlet(clean);
  };

  const handleLookupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!storefront) return;
    void performLookup(storefront.slug, phoneInput, true);
  };

  const handleResetMember = () => {
    setMember(null);
    setHasSearched(false);
    setMemberError('');
    setPhoneInput('');
    if (storefront) saveLastCustomerPortalPhone(storefront.slug, '');
  };

  const handleCopyCoupon = (code: string) => {
    try {
      void navigator.clipboard?.writeText(code);
    } catch {
      // ignore clipboard errors
    }
    setCopiedCode(code);
    window.setTimeout(() => {
      setCopiedCode((prev) => (prev === code ? null : prev));
    }, 2000);
  };

  const activeRewards = useMemo(
    () =>
      (storefront?.pointRewards || [])
        .filter((r) => r.active !== false)
        .sort((a, b) => a.pointsRequired - b.pointsRequired),
    [storefront]
  );

  const visibleCoupons = useMemo(() => {
    const list = (storefront?.coupons || []).filter((c) => c.active);
    const today = getTodayIsoDate();
    return list
      .filter((c) => !c.endDate || c.endDate >= today)
      .sort((a, b) => {
        const sa = getCouponAvailabilityStatus(a).usable ? 0 : 1;
        const sb = getCouponAvailabilityStatus(b).usable ? 0 : 1;
        return sa - sb;
      });
  }, [storefront]);

  const pointRedeemValue = Math.max(0, Number(storefront?.pointRedeemValueRupiah) || 500);
  const earnPerAmount = Math.max(0, Number(storefront?.pointEarnPerAmount) || 10000);
  const earnValue = Math.max(0, Number(storefront?.pointEarnValue ?? 1));
  const loyaltyEnabled = storefront?.loyaltyEnabled !== false;

  const estimatedPointRupiah = member ? Math.round(member.points * pointRedeemValue) : 0;

  return (
    <div className="min-h-dvh bg-[#eef4fd] text-slate-900 flex flex-col">
      {/* Decorative soft cobalt radial background */}
      <div
        aria-hidden="true"
        className="fixed inset-0 -z-10 pointer-events-none bg-[#eef4fd] bg-[radial-gradient(ellipse_at_top_left,_rgba(29,91,214,0.14),_transparent_52%),radial-gradient(ellipse_at_bottom_right,_rgba(14,165,233,0.12),_transparent_52%)]"
      />

      {/* Top Header */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-blue-200/60">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#1d5bd6] text-white flex items-center justify-center overflow-hidden shrink-0 shadow-xs">
              {storefront?.outletLogo ? (
                <img
                  src={storefront.outletLogo}
                  alt={storefront.outletName}
                  className="w-full h-full object-contain bg-white p-0.5"
                />
              ) : (
                <Store className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-slate-900 truncate">
                {storefront?.outletName || 'Portal Member & Poin'}
              </p>
              <p className="text-[11px] font-medium text-slate-500 truncate">
                {storefront ? 'Cek Poin, Voucher & Kupon' : 'Pilih outlet untuk mengecek poin Anda'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {storefront && !switchingOutlet && (
              <>
                <button
                  type="button"
                  onClick={() => setSwitchingOutlet(true)}
                  className="hidden sm:inline-flex items-center rounded-xl border border-blue-200/80 bg-white hover:bg-blue-50 px-3 py-2 text-[11px] font-bold text-slate-700 transition"
                >
                  Ganti Outlet
                </button>
                {storefront.enabled && (
                  <a
                    href={`/order-online/${encodeURIComponent(storefront.slug)}`}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-3 py-2 text-xs font-bold text-white shadow-xs transition"
                  >
                    <ShoppingBag className="w-3.5 h-3.5" />
                    <span className="hidden xs:inline">Pesan Online</span>
                    <span className="xs:hidden">Pesan</span>
                  </a>
                )}
              </>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 py-5 sm:py-7 space-y-5">
        {/* Loading Storefront State */}
        {loadingStore && (
          <div className="bg-white rounded-3xl border border-blue-100 shadow-sm p-10 text-center space-y-3">
            <RefreshCw className="w-7 h-7 text-[#1d5bd6] animate-spin mx-auto" />
            <p className="text-sm font-bold text-slate-800">Memuat info outlet...</p>
          </div>
        )}

        {/* Outlet Selector Card */}
        {!loadingStore && (switchingOutlet || !storefront) && (
          <div className="bg-white rounded-3xl border border-blue-100 ring-1 ring-blue-200/40 shadow-sm p-5 sm:p-7 space-y-5">
            <div className="space-y-1.5">
              <div className="w-11 h-11 rounded-2xl bg-blue-50 border border-blue-100 text-[#1d5bd6] flex items-center justify-center">
                <Award className="w-6 h-6" />
              </div>
              <h1 className="text-xl font-extrabold text-slate-900 tracking-tight pt-1">
                Cek Poin, Voucher &amp; Kupon Anda
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 leading-relaxed">
                Masukkan kode outlet (sama dengan link Order Online toko, contoh:{' '}
                <span className="font-mono-num font-bold text-slate-700">coffee-kita</span>) untuk
                melihat poin loyalitas, voucher tukar poin, dan kupon promo yang tersedia.
              </p>
            </div>

            <form onSubmit={handleOpenOutlet} className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Store className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={slugDraft}
                  onChange={(e) => {
                    setSlugDraft(e.target.value.toLowerCase().replace(/[^a-z0-9-\s]/g, ''));
                    setStoreError('');
                  }}
                  placeholder="Contoh: coffee-kita"
                  className="w-full rounded-xl border border-slate-300 focus:border-[#1d5bd6] focus:ring-2 focus:ring-blue-100 pl-10 pr-3 py-3 text-sm font-semibold text-slate-900 outline-none"
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-5 py-3 text-sm font-extrabold shadow-xs transition shrink-0"
              >
                <span>Buka Outlet</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            {storeError && (
              <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 flex items-start gap-2 text-xs font-semibold text-red-700">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{storeError}</span>
              </div>
            )}

            {localSlugs.length > 0 && (
              <div className="pt-1 space-y-2">
                <p className="text-[11px] font-bold text-slate-500">Outlet di perangkat ini:</p>
                <div className="flex flex-wrap gap-2">
                  {localSlugs.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => {
                        setSlugDraft(s);
                        if (typeof window !== 'undefined') {
                          window.history.replaceState(null, '', `/customer/${encodeURIComponent(s)}`);
                        }
                        void loadOutlet(s);
                      }}
                      className="rounded-xl border border-blue-200 bg-blue-50/70 hover:bg-blue-100 px-3 py-1.5 text-xs font-bold text-[#1d5bd6] transition"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {storefront && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setSwitchingOutlet(false)}
                  className="text-xs font-bold text-slate-500 hover:text-slate-800"
                >
                  ← Kembali ke {storefront.outletName}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Active Outlet Portal */}
        {!loadingStore && storefront && !switchingOutlet && (
          <>
            {/* Outlet Info Strip */}
            {(storefront.outletAddress || storefront.openHours || storefront.outletPhone) && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-1 text-[11px] font-medium text-slate-600">
                {storefront.outletAddress && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-[#1d5bd6] shrink-0" />
                    <span className="truncate max-w-[280px] sm:max-w-md">
                      {storefront.outletAddress}
                    </span>
                  </span>
                )}
                {storefront.openHours && (
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-[#1d5bd6] shrink-0" />
                    <span>{storefront.openHours}</span>
                  </span>
                )}
                {storefront.outletPhone && (
                  <span className="inline-flex items-center gap-1 font-mono-num">
                    <Phone className="w-3.5 h-3.5 text-[#1d5bd6] shrink-0" />
                    <span>{storefront.outletPhone}</span>
                  </span>
                )}
              </div>
            )}

            {/* Member Lookup / Digital Member Card */}
            {!member ? (
              <section className="rounded-3xl bg-gradient-to-br from-[#1d5bd6] via-[#184fc2] to-[#113ea3] text-white p-5 sm:p-7 shadow-md space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
                      Cek Poin Member Anda
                    </h1>
                    <p className="text-xs sm:text-sm text-blue-100 leading-relaxed max-w-lg">
                      Masukkan nomor HP / WhatsApp yang terdaftar di kasir untuk melihat saldo
                      poin, riwayat transaksi poin, dan voucher yang bisa langsung ditukar.
                    </p>
                  </div>
                  <div className="w-11 h-11 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
                    <Coins className="w-6 h-6 text-amber-300" />
                  </div>
                </div>

                <form onSubmit={handleLookupSubmit} className="flex flex-col sm:flex-row gap-2.5">
                  <div className="relative flex-1">
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="tel"
                      inputMode="tel"
                      value={phoneInput}
                      onChange={(e) => {
                        setPhoneInput(e.target.value);
                        setMemberError('');
                        setHasSearched(false);
                      }}
                      placeholder="Contoh: 081234567890"
                      className="w-full rounded-xl bg-white text-slate-900 pl-10 pr-3 py-3 text-sm font-bold font-mono-num placeholder:font-sans placeholder:font-normal placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-300"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={checkingMember}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-70 text-slate-950 px-5 py-3 text-sm font-extrabold shadow-xs transition shrink-0"
                  >
                    {checkingMember ? (
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    ) : (
                      <Search className="w-4 h-4" />
                    )}
                    <span>{checkingMember ? 'Mencari...' : 'Cek Poin'}</span>
                  </button>
                </form>

                {memberError && (
                  <div className="rounded-xl bg-red-500/20 border border-red-200/40 px-3.5 py-2.5 flex items-start gap-2 text-xs font-semibold text-white">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-200" />
                    <span>{memberError}</span>
                  </div>
                )}

                {hasSearched && !checkingMember && !memberError && (
                  <div className="rounded-xl bg-white/15 border border-white/25 px-4 py-3 text-xs text-blue-50 space-y-1">
                    <p className="font-extrabold text-white">Nomor belum terdaftar sebagai member</p>
                    <p className="leading-relaxed">
                      Pastikan nomor HP sudah benar (contoh: <span className="font-mono-num">0812...</span>), atau
                      minta kasir mendaftarkan nomor Anda saat transaksi berikutnya untuk mulai
                      mengumpulkan poin!
                    </p>
                  </div>
                )}

                {loyaltyEnabled && earnPerAmount > 0 && earnValue > 0 && (
                  <p className="text-[11px] font-medium text-blue-100/90 pt-0.5">
                    Info: Setiap belanja {formatRupiah(earnPerAmount)} mendapatkan{' '}
                    <strong className="text-amber-300">{earnValue} poin</strong>
                    {pointRedeemValue > 0
                      ? ` · 1 poin setara potongan ${formatRupiah(pointRedeemValue)}.`
                      : '.'}
                  </p>
                )}
              </section>
            ) : (
              /* Loaded Digital Member Card */
              <section className="space-y-3">
                <div className="rounded-3xl bg-gradient-to-br from-[#1d5bd6] via-[#184fc2] to-[#113ea3] text-white p-5 sm:p-7 shadow-md space-y-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-2xl bg-white/18 border border-white/30 flex items-center justify-center shrink-0">
                        <User className="w-5 h-5 text-white" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-blue-200">
                          Member {storefront.outletName}
                        </p>
                        <h1 className="text-lg sm:text-xl font-extrabold truncate">
                          {member.displayName}
                        </h1>
                        <p className="text-xs font-mono-num text-blue-100">{member.phoneMasked}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void performLookup(storefront.slug, phoneInput, false)}
                        disabled={checkingMember}
                        title="Segarkan saldo poin"
                        className="w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 flex items-center justify-center transition"
                      >
                        <RefreshCw
                          className={`w-4 h-4 ${checkingMember ? 'animate-spin' : ''}`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={handleResetMember}
                        className="rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 px-3 py-2 text-[11px] font-bold transition"
                      >
                        Ganti Nomor
                      </button>
                    </div>
                  </div>

                  {/* Balance Highlight */}
                  <div className="rounded-2xl bg-white/12 border border-white/20 p-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wider text-blue-100 flex items-center gap-1.5">
                        <Coins className="w-3.5 h-3.5 text-amber-300" />
                        <span>Saldo Poin Aktif</span>
                      </p>
                      <p className="text-4xl font-extrabold font-mono-num tracking-tight mt-1">
                        {member.points.toLocaleString('id-ID')}{' '}
                        <span className="text-base font-bold text-blue-100">poin</span>
                      </p>
                      {pointRedeemValue > 0 && member.points > 0 && (
                        <p className="text-xs font-semibold text-amber-200 mt-1">
                          Setara potongan {formatRupiah(estimatedPointRupiah)} di kasir
                        </p>
                      )}
                    </div>

                    {activeRewards.length > 0 && (
                      <div className="text-left sm:text-right">
                        <p className="text-[11px] font-semibold text-blue-100">
                          Voucher siap ditukar:
                        </p>
                        <p className="text-lg font-extrabold font-mono-num text-emerald-300">
                          {
                            activeRewards.filter((r) => member.points >= r.pointsRequired).length
                          }{' '}
                          <span className="text-xs font-bold text-blue-100">
                            / {activeRewards.length}
                          </span>
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Stats Grid */}
                  <div
                    className={`grid gap-2.5 ${
                      member.depositBalance > 0 ? 'grid-cols-3' : 'grid-cols-2'
                    }`}
                  >
                    <div className="rounded-xl bg-white/10 border border-white/15 px-3 py-2.5">
                      <p className="text-[10px] font-semibold text-blue-200">Kunjungan</p>
                      <p className="text-sm font-extrabold font-mono-num mt-0.5">
                        {member.visitCount}x
                      </p>
                    </div>
                    <div className="rounded-xl bg-white/10 border border-white/15 px-3 py-2.5">
                      <p className="text-[10px] font-semibold text-blue-200">Total Belanja</p>
                      <p className="text-sm font-extrabold font-mono-num mt-0.5 truncate">
                        {formatRupiah(member.totalSpent)}
                      </p>
                    </div>
                    {member.depositBalance > 0 && (
                      <div className="rounded-xl bg-emerald-400/20 border border-emerald-200/35 px-3 py-2.5">
                        <p className="text-[10px] font-semibold text-emerald-100 inline-flex items-center gap-1">
                          <Wallet className="w-3 h-3" />
                          <span>Deposit</span>
                        </p>
                        <p className="text-sm font-extrabold font-mono-num text-emerald-200 mt-0.5 truncate">
                          {formatRupiah(member.depositBalance)}
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Recent Point History */}
                {member.recentPointHistory.length > 0 && (
                  <div className="bg-white rounded-2xl border border-blue-100 ring-1 ring-blue-200/40 shadow-sm overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setShowHistory((v) => !v)}
                      className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-slate-50 transition"
                    >
                      <span className="inline-flex items-center gap-2 text-xs font-extrabold text-slate-800">
                        <History className="w-4 h-4 text-[#1d5bd6]" />
                        <span>Riwayat Poin Terakhir ({member.recentPointHistory.length})</span>
                      </span>
                      <span className="text-[11px] font-bold text-[#1d5bd6]">
                        {showHistory ? 'Tutup' : 'Lihat'}
                      </span>
                    </button>
                    {showHistory && (
                      <div className="divide-y divide-slate-100 border-t border-slate-100 max-h-64 overflow-y-auto">
                        {member.recentPointHistory.map((tx, idx) => {
                          const isEarn = tx.type === 'earn' || (tx.type === 'adjust' && tx.points > 0);
                          const absPts = Math.abs(tx.points);
                          return (
                            <div
                              key={`${tx.createdAt}-${idx}`}
                              className="px-4 py-2.5 flex items-center justify-between gap-3"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div
                                  className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                                    isEarn
                                      ? 'bg-emerald-50 text-emerald-600'
                                      : 'bg-amber-50 text-amber-600'
                                  }`}
                                >
                                  {isEarn ? (
                                    <TrendingUp className="w-4 h-4" />
                                  ) : (
                                    <TrendingDown className="w-4 h-4" />
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <p className="text-xs font-bold text-slate-800 truncate">
                                    {tx.note ||
                                      (tx.type === 'earn'
                                        ? 'Poin dari transaksi'
                                        : tx.type === 'redeem'
                                        ? 'Tukar poin'
                                        : 'Penyesuaian poin')}
                                  </p>
                                  <p className="text-[10px] text-slate-400 font-mono-num truncate">
                                    {formatDateTime(tx.createdAt)}
                                    {tx.orderNumber ? ` · #${tx.orderNumber}` : ''}
                                  </p>
                                </div>
                              </div>
                              <span
                                className={`text-xs font-extrabold font-mono-num shrink-0 ${
                                  isEarn ? 'text-emerald-600' : 'text-amber-600'
                                }`}
                              >
                                {isEarn ? '+' : '-'}
                                {absPts.toLocaleString('id-ID')} pts
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}

            {/* Promo Tabs: Voucher Tukar Poin & Kupon Promo */}
            <section className="space-y-3 pt-1">
              <div className="grid grid-cols-2 gap-2 bg-white p-1.5 rounded-2xl border border-blue-100 ring-1 ring-blue-200/40 shadow-xs">
                <button
                  type="button"
                  onClick={() => setPromoTab('voucher')}
                  className={`flex items-center justify-center gap-2 rounded-xl py-2.5 px-3 text-xs font-extrabold transition ${
                    promoTab === 'voucher'
                      ? 'bg-[#1d5bd6] text-white shadow-xs'
                      : 'text-slate-600 hover:bg-blue-50/70'
                  }`}
                >
                  <Gift className="w-4 h-4" />
                  <span>Voucher Poin ({activeRewards.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPromoTab('coupon')}
                  className={`flex items-center justify-center gap-2 rounded-xl py-2.5 px-3 text-xs font-extrabold transition ${
                    promoTab === 'coupon'
                      ? 'bg-[#1d5bd6] text-white shadow-xs'
                      : 'text-slate-600 hover:bg-blue-50/70'
                  }`}
                >
                  <Ticket className="w-4 h-4" />
                  <span>Kupon Promo ({visibleCoupons.length})</span>
                </button>
              </div>

              {/* Tab 1: Voucher Tukar Poin */}
              {promoTab === 'voucher' && (
                <div className="space-y-3">
                  {activeRewards.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-blue-100 p-8 text-center space-y-1.5">
                      <Gift className="w-7 h-7 text-slate-300 mx-auto" />
                      <p className="text-sm font-bold text-slate-700">
                        Belum ada voucher tukar poin saat ini
                      </p>
                      <p className="text-xs text-slate-500">
                        {pointRedeemValue > 0 && loyaltyEnabled
                          ? `Poin Anda tetap dapat ditukar langsung menjadi potongan harga (1 poin = ${formatRupiah(
                              pointRedeemValue
                            )}) di kasir.`
                          : 'Pantau terus halaman ini untuk promo voucher terbaru.'}
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {activeRewards.map((r) => {
                        const req = Math.max(0, r.pointsRequired);
                        const memberPts = member?.points ?? 0;
                        const unlocked = Boolean(member && memberPts >= req);
                        const lacking = Math.max(0, req - memberPts);
                        const pct = req > 0 ? Math.min(100, Math.round((memberPts / req) * 100)) : 100;

                        return (
                          <div
                            key={r.id}
                            className={`bg-white rounded-2xl border p-4 shadow-xs flex flex-col gap-3 ${
                              unlocked
                                ? 'border-emerald-300 ring-1 ring-emerald-200/70'
                                : 'border-blue-100 ring-1 ring-blue-200/40'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200/70 text-amber-600 flex items-center justify-center shrink-0">
                                <Gift className="w-5 h-5" />
                              </div>
                              <span
                                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-extrabold font-mono-num shrink-0 ${
                                  unlocked
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : 'bg-blue-50 text-[#1d5bd6] border border-blue-200/70'
                                }`}
                              >
                                <Coins className="w-3 h-3" />
                                {req.toLocaleString('id-ID')} pts
                              </span>
                            </div>

                            <div className="space-y-1 flex-1">
                              <h3 className="text-sm font-extrabold text-slate-900">
                                {getRewardTitle(r)}
                              </h3>
                              <p className="text-xs text-slate-500 leading-relaxed">
                                {getRewardSubtitle(r)}
                              </p>
                            </div>

                            {member ? (
                              <div className="space-y-1.5 pt-1 border-t border-slate-100">
                                {unlocked ? (
                                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-700">
                                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                                    <span>Siap ditukar di kasir!</span>
                                  </div>
                                ) : (
                                  <>
                                    <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
                                      <span>Progress poin Anda</span>
                                      <span className="font-mono-num font-bold text-slate-700">
                                        Kurang {lacking.toLocaleString('id-ID')} pts
                                      </span>
                                    </div>
                                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                                      <div
                                        className="h-full rounded-full bg-[#1d5bd6] transition-all duration-300"
                                        style={{ width: `${pct}%` }}
                                      />
                                    </div>
                                  </>
                                )}
                              </div>
                            ) : (
                              <p className="text-[11px] font-semibold text-slate-400 pt-1 border-t border-slate-100">
                                Cek nomor HP di atas untuk melihat status penukaran Anda.
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Tab 2: Kupon Promo */}
              {promoTab === 'coupon' && (
                <div className="space-y-3">
                  {visibleCoupons.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-blue-100 p-8 text-center space-y-1.5">
                      <Ticket className="w-7 h-7 text-slate-300 mx-auto" />
                      <p className="text-sm font-bold text-slate-700">
                        Belum ada kupon promo aktif saat ini
                      </p>
                      <p className="text-xs text-slate-500">
                        Nantikan kode kupon diskon menarik dari {storefront.outletName}.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {visibleCoupons.map((c) => {
                        const status = getCouponAvailabilityStatus(c);
                        const isCopied = copiedCode === c.code;
                        const remainingQuota =
                          typeof c.usageLimit === 'number' && c.usageLimit > 0
                            ? Math.max(0, c.usageLimit - c.usedCount)
                            : null;
                        const allowsOnline = c.allowOnlineOrder !== false && storefront.enabled;

                        return (
                          <div
                            key={c.id}
                            className={`bg-white rounded-2xl border overflow-hidden shadow-xs flex flex-col ${
                              status.usable
                                ? 'border-blue-200/80 ring-1 ring-blue-100'
                                : 'border-slate-200 opacity-70'
                            }`}
                          >
                            <div className="p-4 flex-1 space-y-2.5">
                              <div className="flex items-start justify-between gap-2">
                                <span className="inline-flex items-center rounded-lg bg-blue-50 border border-blue-200/70 px-2.5 py-1 text-xs font-extrabold text-[#1d5bd6] font-mono-num">
                                  {c.discountType === 'percent'
                                    ? `Diskon ${c.discountValue}%`
                                    : `Potongan ${formatRupiah(c.discountValue)}`}
                                </span>
                                <span
                                  className={`inline-flex items-center rounded-lg px-2 py-0.5 text-[10px] font-bold border ${
                                    !status.usable
                                      ? 'bg-slate-100 text-slate-500 border-slate-200'
                                      : allowsOnline
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                      : 'bg-amber-50 text-amber-700 border-amber-200'
                                  }`}
                                >
                                  {!status.usable
                                    ? status.label
                                    : allowsOnline
                                    ? 'Online & Kasir'
                                    : 'Khusus Kasir'}
                                </span>
                              </div>

                              <div>
                                <h3 className="text-sm font-extrabold text-slate-900">{c.name}</h3>
                                {c.description && (
                                  <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                                    {c.description}
                                  </p>
                                )}
                              </div>

                              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-medium text-slate-500">
                                {c.discountType === 'percent' &&
                                  typeof c.maxDiscountAmount === 'number' &&
                                  c.maxDiscountAmount > 0 && (
                                    <span>Maks. {formatRupiah(c.maxDiscountAmount)}</span>
                                  )}
                                {typeof c.minOrderAmount === 'number' && c.minOrderAmount > 0 && (
                                  <span>Min. belanja {formatRupiah(c.minOrderAmount)}</span>
                                )}
                                {remainingQuota !== null && (
                                  <span className="font-mono-num">Sisa {remainingQuota}x pakai</span>
                                )}
                                {c.endDate && (
                                  <span className="inline-flex items-center gap-1">
                                    <Calendar className="w-3 h-3" />
                                    s/d {formatDateShort(c.endDate)}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Coupon Code Action Footer */}
                            <div className="border-t border-dashed border-blue-200 bg-slate-50/80 px-4 py-3 flex items-center justify-between gap-2">
                              <span className="font-mono-num text-sm font-extrabold tracking-wider text-slate-900 truncate">
                                {c.code}
                              </span>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  disabled={!status.usable}
                                  onClick={() => handleCopyCoupon(c.code)}
                                  className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-[11px] font-extrabold transition ${
                                    !status.usable
                                      ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                                      : isCopied
                                      ? 'bg-emerald-600 text-white'
                                      : 'bg-[#1d5bd6] hover:bg-[#1749b0] text-white'
                                  }`}
                                >
                                  {isCopied ? (
                                    <>
                                      <Check className="w-3.5 h-3.5" />
                                      <span>Tersalin</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3.5 h-3.5" />
                                      <span>Salin</span>
                                    </>
                                  )}
                                </button>
                                {status.usable && allowsOnline && (
                                  <a
                                    href={`/order-online/${encodeURIComponent(storefront.slug)}`}
                                    className="inline-flex items-center rounded-lg border border-blue-200 bg-white hover:bg-blue-50 px-2.5 py-1.5 text-[11px] font-bold text-[#1d5bd6] transition"
                                  >
                                    Pakai
                                  </a>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      <footer className="py-5 px-4 text-center text-[11px] font-medium text-slate-500">
        {storefront ? (
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
            <span>Portal Member · {storefront.outletName}</span>
            <button
              type="button"
              onClick={() => setSwitchingOutlet(true)}
              className="font-bold text-[#1d5bd6] hover:underline"
            >
              Ganti Outlet ({activeSlug})
            </button>
          </div>
        ) : (
          <span>Portal Cek Poin, Voucher &amp; Kupon Pelanggan</span>
        )}
      </footer>
    </div>
  );
};
