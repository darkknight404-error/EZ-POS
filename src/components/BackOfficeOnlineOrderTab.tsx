import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  Globe,
  RefreshCw,
  Save,
  ShieldCheck,
} from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { getBusinessFeatures } from '../utils/businessMode';
import {
  buildDisplayOnlineOrderUrl,
  buildLiveOnlineOrderUrl,
  checkSlugAvailabilityApi,
  checkStorefrontPublishedFirestore,
  getDefaultOnlineOrderDomain,
  getEffectiveOutletSlug,
  getOrCreateOnlineOwnerKey,
  LEGACY_ONLINE_ORDER_DOMAIN,
  publishStorefrontToFirestore,
  slugifyOutletName,
} from '../utils/onlineOrder';
import { OnlineOrderView } from './OnlineOrderView';
import { TableQrPrintPanel } from './TableQrPrintModal';

export const BackOfficeOnlineOrderTab: React.FC = () => {
  const { state, updateSettings, buildPublicStorefrontSnapshot, firebaseUser, notify } = usePOS();
  const s = state.settings;
  const features = getBusinessFeatures(s);
  const defaultBannerText = features.isPercetakan
    ? 'PILIH LAYANAN CETAK'
    : features.isFnb
    ? 'PILIH MENU FAVORITMU'
    : 'PILIH PRODUK & LAYANAN';

  const sanitizeDomainSetting = (val?: string) => {
    const trimmed = (val || '').trim();
    if (!trimmed || trimmed.toLowerCase() === LEGACY_ONLINE_ORDER_DOMAIN.toLowerCase()) {
      return '';
    }
    return trimmed;
  };

  const [enabled, setEnabled] = useState<boolean>(s.onlineOrderEnabled !== false);
  const [slugInput, setSlugInput] = useState<string>(getEffectiveOutletSlug(s));
  const [customDomain, setCustomDomain] = useState<string>(() =>
    sanitizeDomainSetting(s.onlineOrderCustomDomain)
  );
  const [openHours, setOpenHours] = useState<string>(s.onlineOrderOpenHours || '08:00 - 22:00');
  const [bannerText, setBannerText] = useState<string>(
    s.onlineOrderBannerText || defaultBannerText
  );
  const [requirePhone, setRequirePhone] = useState<boolean>(Boolean(s.onlineOrderRequirePhone));
  const [allowQris, setAllowQris] = useState<boolean>(s.onlineOrderAllowQris !== false);
  const [allowPayAtCashier, setAllowPayAtCashier] = useState<boolean>(
    s.onlineOrderAllowPayAtCashier !== false
  );

  const [slugCheckState, setSlugCheckState] = useState<{
    checking: boolean;
    available: boolean | null;
    message: string;
    suggestion?: string;
  }>({ checking: false, available: null, message: '' });

  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [cloudStatus, setCloudStatus] = useState<{
    checking: boolean;
    publishing: boolean;
    status: 'idle' | 'online' | 'disabled' | 'not_found' | 'conflict' | 'error';
    message: string;
  }>({ checking: false, publishing: false, status: 'idle', message: '' });

  useEffect(() => {
    setEnabled(s.onlineOrderEnabled !== false);
    setSlugInput(getEffectiveOutletSlug(s));
    setCustomDomain(sanitizeDomainSetting(s.onlineOrderCustomDomain));
    setOpenHours(s.onlineOrderOpenHours || '08:00 - 22:00');
    setBannerText(s.onlineOrderBannerText || defaultBannerText);
    setRequirePhone(Boolean(s.onlineOrderRequirePhone));
    setAllowQris(s.onlineOrderAllowQris !== false);
    setAllowPayAtCashier(s.onlineOrderAllowPayAtCashier !== false);
  }, [s, defaultBannerText]);

  const ownerKey = getOrCreateOnlineOwnerKey(s.onlineOrderOwnerKey);
  const cleanSlug = slugifyOutletName(slugInput || s.outletName);
  const activeHostOrigin = getDefaultOnlineOrderDomain();
  const displayUrl = buildDisplayOnlineOrderUrl(cleanSlug, undefined, customDomain);
  const liveUrl = buildLiveOnlineOrderUrl(cleanSlug);

  useEffect(() => {
    let active = true;
    setCloudStatus((prev) => ({ ...prev, checking: true }));
    void checkStorefrontPublishedFirestore(cleanSlug, firebaseUser?.uid).then((res) => {
      if (!active) return;
      setCloudStatus({
        checking: false,
        publishing: false,
        status: res.status,
        message: res.message || '',
      });
    });
    return () => {
      active = false;
    };
  }, [cleanSlug, firebaseUser?.uid]);

  const handleManualPublish = async () => {
    if (!firebaseUser?.uid) {
      notify('Masuk dengan Akun Google terlebih dahulu untuk mempublikasikan ke cloud.', 'error');
      return;
    }
    setCloudStatus((prev) => ({ ...prev, publishing: true, message: 'Mempublikasikan ke cloud...' }));
    const snapshot = {
      ...buildPublicStorefrontSnapshot(),
      slug: cleanSlug,
      enabled,
      openHours: openHours.trim() || '08:00 - 22:00',
      bannerText: bannerText.trim(),
      requirePhone,
      allowQris: allowQris || !allowPayAtCashier,
      allowPayAtCashier,
      customDomain: customDomain.trim().replace(/\/+$/, '') || activeHostOrigin,
    };
    const pubRes = await publishStorefrontToFirestore(firebaseUser.uid, snapshot);
    if (!pubRes.ok) {
      setCloudStatus({
        checking: false,
        publishing: false,
        status: pubRes.conflict ? 'conflict' : 'error',
        message: pubRes.message || 'Gagal mempublikasikan storefront ke cloud.',
      });
      notify(pubRes.message || 'Gagal mempublikasikan storefront ke cloud.', 'error');
      return;
    }
    const verify = await checkStorefrontPublishedFirestore(cleanSlug, firebaseUser.uid);
    setCloudStatus({
      checking: false,
      publishing: false,
      status: verify.status,
      message: verify.message || 'Berhasil dipublikasikan ke cloud.',
    });
    notify(`Storefront /order-online/${cleanSlug} berhasil dipublikasikan ke cloud.`, 'success');
  };

  const handleCheckSlug = async (candidate?: string) => {
    const targetSlug = slugifyOutletName(candidate ?? slugInput);
    setSlugInput(targetSlug);
    setSlugCheckState({ checking: true, available: null, message: 'Memeriksa ketersediaan link...' });
    const res = await checkSlugAvailabilityApi(targetSlug, ownerKey, firebaseUser?.uid);
    setSlugCheckState({
      checking: false,
      available: res.available,
      suggestion: res.suggestion,
      message: res.message || (res.available ? 'Link tersedia.' : 'Link sudah dipakai toko lain.'),
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = await checkSlugAvailabilityApi(cleanSlug, ownerKey, firebaseUser?.uid);
    if (!check.available) {
      setSlugCheckState({
        checking: false,
        available: false,
        suggestion: check.suggestion,
        message: check.message || 'Slug sudah digunakan toko lain.',
      });
      notify(check.message || 'Slug sudah dipakai oleh toko lain.', 'error');
      return;
    }

    const nextSettings = {
      onlineOrderEnabled: enabled,
      outletSlug: cleanSlug,
      onlineOrderOwnerKey: ownerKey,
      onlineOrderCustomDomain: customDomain.trim().replace(/\/+$/, ''),
      onlineOrderOpenHours: openHours.trim() || '08:00 - 22:00',
      onlineOrderBannerText: bannerText.trim(),
      onlineOrderRequirePhone: requirePhone,
      onlineOrderAllowQris: allowQris || !allowPayAtCashier,
      onlineOrderAllowPayAtCashier: allowPayAtCashier,
    };
    updateSettings(nextSettings);

    if (firebaseUser?.uid) {
      const snapshot = {
        ...buildPublicStorefrontSnapshot(),
        slug: cleanSlug,
        enabled,
        openHours: nextSettings.onlineOrderOpenHours,
        bannerText: nextSettings.onlineOrderBannerText,
        requirePhone,
        allowQris: nextSettings.onlineOrderAllowQris,
        allowPayAtCashier,
        customDomain: nextSettings.onlineOrderCustomDomain || activeHostOrigin,
      };
      const pubRes = await publishStorefrontToFirestore(firebaseUser.uid, snapshot);
      if (!pubRes.ok) {
        setSlugCheckState({
          checking: false,
          available: pubRes.conflict ? false : null,
          suggestion: pubRes.suggestion,
          message: pubRes.message || 'Gagal mempublikasikan storefront ke cloud.',
        });
        setCloudStatus({
          checking: false,
          publishing: false,
          status: pubRes.conflict ? 'conflict' : 'error',
          message: pubRes.message || 'Gagal mempublikasikan storefront ke cloud.',
        });
        notify(pubRes.message || 'Gagal mempublikasikan storefront ke cloud.', 'error');
        return;
      }
      const verify = await checkStorefrontPublishedFirestore(cleanSlug, firebaseUser.uid);
      setCloudStatus({
        checking: false,
        publishing: false,
        status: verify.status,
        message: verify.message || 'Online di cloud.',
      });
    }

    setSlugCheckState({
      checking: false,
      available: true,
      message: firebaseUser?.uid
        ? `Link /order-online/${cleanSlug} aktif & tersinkron online untuk HP pelanggan.`
        : `Link /order-online/${cleanSlug} tersimpan lokal. Login Google agar bisa dibuka dari HP pelanggan.`,
    });
  };

  return (
    <div className="space-y-6">
      {/* Main Configuration Card */}
      <form
        onSubmit={(e) => void handleSave(e)}
        className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-blue-100/80 pb-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#1d5bd6] flex items-center justify-center shrink-0">
              <Globe className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                Pengaturan Order Online Outlet
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Halaman ini hanya tampil di Back Office agar pengaturan tidak diubah kasir di layar POS.
              </p>
            </div>
          </div>

          <label className="inline-flex items-center gap-2.5 rounded-xl border border-blue-200/70 bg-blue-50/45 px-3.5 py-2 cursor-pointer self-start">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="w-4 h-4 accent-[#1d5bd6]"
            />
            <span className="text-xs font-bold text-slate-800">
              {enabled ? 'Order Online Aktif' : 'Order Online Nonaktif'}
            </span>
          </label>
        </div>

        {/* Unique Slug & Link Builder */}
        <div className="rounded-2xl border border-blue-200/75 bg-blue-50/35 p-4 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-end gap-3">
            <div className="flex-1 min-w-0">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Nama Slug Link Toko (Unik agar tidak bentrok dengan toko lain)
              </label>
              <div className="flex items-center rounded-xl border border-blue-200 bg-white overflow-hidden">
                <span className="px-3 py-2.5 text-xs font-mono-num text-slate-500 bg-slate-50 border-r border-slate-200 shrink-0">
                  /order-online/
                </span>
                <input
                  type="text"
                  value={slugInput}
                  onChange={(e) => {
                    setSlugInput(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'));
                    setSlugCheckState({ checking: false, available: null, message: '' });
                  }}
                  placeholder={slugifyOutletName(s.outletName)}
                  className="flex-1 min-w-0 px-3 py-2.5 text-sm font-bold text-slate-900 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleCheckSlug()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-white hover:bg-blue-50 px-3.5 py-2.5 text-xs font-bold text-[#1d5bd6] min-h-[42px]"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${slugCheckState.checking ? 'animate-spin' : ''}`}
                />
                <span>Cek Ketersediaan</span>
              </button>
              <button
                type="button"
                onClick={() => void handleCheckSlug(slugifyOutletName(s.outletName))}
                className="rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-700 min-h-[42px]"
              >
                Dari Nama Outlet
              </button>
            </div>
          </div>

          {slugCheckState.message && (
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold ${
                slugCheckState.available === false
                  ? 'bg-red-50 text-red-700 border border-red-200'
                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                {slugCheckState.available === false ? (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                )}
                <span>{slugCheckState.message}</span>
              </span>
              {slugCheckState.suggestion && slugCheckState.available === false && (
                <button
                  type="button"
                  onClick={() => void handleCheckSlug(slugCheckState.suggestion)}
                  className="underline font-extrabold"
                >
                  Pakai {slugCheckState.suggestion}
                </button>
              )}
            </div>
          )}

          {/* Live Cloud Publication Status */}
          <div
            className={`flex flex-wrap items-center justify-between gap-2.5 rounded-xl px-3.5 py-2.5 text-xs border ${
              cloudStatus.status === 'online'
                ? 'bg-blue-50/70 border-blue-200/80 text-[#1549b8]'
                : cloudStatus.status === 'error' || cloudStatus.status === 'conflict'
                ? 'bg-red-50 border-red-200 text-red-700'
                : 'bg-amber-50 border-amber-200 text-amber-800'
            }`}
          >
            <div className="flex items-start gap-2 min-w-0">
              {cloudStatus.status === 'online' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#1d5bd6]" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0">
                <p className="font-bold">
                  {cloudStatus.checking
                    ? 'Memeriksa status online...'
                    : cloudStatus.status === 'online'
                    ? 'Status Cloud: Aktif & Siap Di-scan'
                    : cloudStatus.status === 'disabled'
                    ? 'Status Cloud: Sedang Dinonaktifkan'
                    : cloudStatus.status === 'conflict'
                    ? 'Status Cloud: Slug Sudah Dipakai Toko Lain'
                    : cloudStatus.status === 'error'
                    ? 'Status Cloud: Gagal Terhubung'
                    : 'Status Cloud: Belum Terbit Online'}
                </p>
                {cloudStatus.message && (
                  <p className="text-[11px] opacity-90 break-words mt-0.5">{cloudStatus.message}</p>
                )}
              </div>
            </div>
            <button
              type="button"
              disabled={cloudStatus.publishing}
              onClick={() => void handleManualPublish()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] disabled:opacity-60 text-white px-3 py-1.5 text-[11px] font-bold shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${cloudStatus.publishing ? 'animate-spin' : ''}`} />
              <span>{cloudStatus.publishing ? 'Mempublikasikan...' : 'Publikasikan Sekarang'}</span>
            </button>
          </div>

          {/* Shareable Link Box */}
          <div className="rounded-xl bg-white border border-blue-200/70 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-slate-500">Link Order Online Toko Anda:</p>
              <p className="text-xs sm:text-sm font-extrabold font-mono-num text-[#1d5bd6] break-all mt-0.5">
                {displayUrl}
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                URL Server Aktif: {liveUrl}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(displayUrl);
                  notify('Link Order Online berhasil disalin.', 'success');
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Salin Link</span>
              </button>

              <button
                type="button"
                onClick={() => setShowPreviewModal(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white px-3 py-2 text-xs font-bold"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Preview &amp; Test</span>
              </button>

              <a
                href={liveUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-3 py-2 text-xs font-bold"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Buka Tab</span>
              </a>
            </div>
          </div>
        </div>

        {/* Storefront Preferences */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Domain Hosting / Custom (Opsional)
              </label>
              {customDomain && (
                <button
                  type="button"
                  onClick={() => setCustomDomain('')}
                  className="text-[11px] font-bold text-[#1d5bd6] hover:underline"
                >
                  Ikuti Hosting Aktif
                </button>
              )}
            </div>
            <input
              type="url"
              value={customDomain}
              onChange={(e) => setCustomDomain(e.target.value)}
              placeholder={`Otomatis: ${activeHostOrigin}`}
              className="w-full rounded-xl border border-blue-200/75 bg-white px-3.5 py-2.5 text-sm min-h-[42px]"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              Kosongkan agar link otomatis mengikuti domain hosting tempat aplikasi dijalankan.
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Jam Buka Outlet
            </label>
            <input
              type="text"
              value={openHours}
              onChange={(e) => setOpenHours(e.target.value)}
              placeholder="08:00 - 22:00"
              className="w-full rounded-xl border border-blue-200/75 bg-white px-3.5 py-2.5 text-sm font-mono-num min-h-[42px]"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Teks Banner Promo Storefront
            </label>
            <input
              type="text"
              value={bannerText}
              onChange={(e) => setBannerText(e.target.value)}
              placeholder={defaultBannerText}
              className="w-full rounded-xl border border-blue-200/75 bg-white px-3.5 py-2.5 text-sm min-h-[42px]"
            />
          </div>
        </div>

        {/* Payment & Phone Rules */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className="flex items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 cursor-pointer text-xs">
            <span className="font-bold text-slate-800">Aktifkan Bayar QRIS</span>
            <input
              type="checkbox"
              checked={allowQris}
              onChange={(e) => setAllowQris(e.target.checked)}
              className="w-4 h-4 accent-[#1d5bd6]"
            />
          </label>
          <label className="flex items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 cursor-pointer text-xs">
            <span className="font-bold text-slate-800">Aktifkan Bayar di Kasir</span>
            <input
              type="checkbox"
              checked={allowPayAtCashier}
              onChange={(e) => setAllowPayAtCashier(e.target.checked)}
              className="w-4 h-4 accent-[#1d5bd6]"
            />
          </label>
          <label className="flex items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 cursor-pointer text-xs">
            <span className="font-bold text-slate-800">Wajibkan No. HP Pemesan</span>
            <input
              type="checkbox"
              checked={requirePhone}
              onChange={(e) => setRequirePhone(e.target.checked)}
              className="w-4 h-4 accent-[#1d5bd6]"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>Kunci kepemilikan slug aktif untuk mencegah bentrok antar outlet.</span>
          </p>
          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-5 py-2.5 text-xs font-bold min-h-[42px]"
          >
            <Save className="w-4 h-4" />
            <span>Simpan Pengaturan Order Online</span>
          </button>
        </div>
      </form>

      {/* QR Code Table Printing Section (Back Office Only) */}
      <TableQrPrintPanel />

      {/* Live Preview Modal */}
      {showPreviewModal && (
        <div className="fixed inset-0 z-50 bg-white overflow-y-auto">
          <OnlineOrderView
            slug={cleanSlug}
            previewStorefront={buildPublicStorefrontSnapshot()}
            onClosePreview={() => setShowPreviewModal(false)}
          />
        </div>
      )}
    </div>
  );
};
