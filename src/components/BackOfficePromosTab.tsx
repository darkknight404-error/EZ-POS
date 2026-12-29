import React, { useMemo, useState } from 'react';
import { Copy, Edit3, Gift, Percent, Plus, Tag, Ticket, Trash2, X } from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { Coupon, DiscountType, PromoRule, PromoType } from '../types/pos';
import { formatRupiah, uid } from '../utils/format';

export const BackOfficePromosTab: React.FC = () => {
  const {
    state,
    upsertPromo,
    deletePromo,
    togglePromoActive,
    upsertCoupon,
    deleteCoupon,
    toggleCouponActive,
    notify,
  } = usePOS();
  const [subTab, setSubTab] = useState<'promo' | 'coupon'>('promo');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<PromoRule | null>(null);
  const [showCouponModal, setShowCouponModal] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState<Coupon | null>(null);

  const openCouponEditor = (coupon?: Coupon) => {
    if (coupon) {
      setEditingCoupon({ ...coupon });
    } else {
      setEditingCoupon({
        id: uid('cpn'),
        code: '',
        name: '',
        description: '',
        active: true,
        discountType: 'percent',
        discountValue: 10,
        maxDiscountAmount: undefined,
        minOrderAmount: undefined,
        usageLimit: undefined,
        usedCount: 0,
        startDate: '',
        endDate: '',
        allowOnlineOrder: true,
        createdAt: new Date().toISOString(),
      });
    }
    setShowCouponModal(true);
  };

  const handleSaveCoupon = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCoupon) return;
    const cleanCode = editingCoupon.code.trim().toUpperCase().replace(/\s+/g, '');
    if (!cleanCode) {
      notify('Kode kupon wajib diisi.', 'error');
      return;
    }
    upsertCoupon({
      ...editingCoupon,
      code: cleanCode,
      name: editingCoupon.name.trim() || cleanCode,
      discountValue: Math.max(0, Number(editingCoupon.discountValue) || 0),
    });
    setShowCouponModal(false);
  };

  const handleCopyCouponCode = (code: string) => {
    navigator.clipboard?.writeText(code).catch(() => undefined);
    notify(`Kode "${code}" disalin.`, 'success');
  };

  const categories = useMemo(
    () =>
      Array.from(
        new Set([
          ...state.products.map((p) => p.category.trim()).filter(Boolean),
          'Promo',
        ])
      ),
    [state.products]
  );

  const openEditor = (promo?: PromoRule) => {
    if (promo) {
      setEditing({ ...promo });
    } else {
      setEditing({
        id: uid('prm'),
        name: '',
        active: true,
        type: 'buy_x_get_y',
        targetProductId: '',
        targetCategory: '',
        buyQty: 2,
        getQty: 1,
        freeProductId: '',
        discountType: 'percent',
        discountValue: 10,
        applyPerMultiple: true,
        description: '',
        createdAt: new Date().toISOString(),
      });
    }
    setShowModal(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.name.trim()) return;
    upsertPromo({
      ...editing,
      name: editing.name.trim(),
      buyQty: Math.max(1, Math.round(editing.buyQty || 1)),
      getQty:
        editing.type === 'buy_x_get_y' ? Math.max(1, Math.round(editing.getQty || 1)) : undefined,
      discountValue:
        editing.type === 'buy_x_discount'
          ? Math.max(0, Number(editing.discountValue) || 0)
          : undefined,
      targetProductId: editing.targetProductId || undefined,
      targetCategory: !editing.targetProductId ? editing.targetCategory || undefined : undefined,
      freeProductId:
        editing.type === 'buy_x_get_y' && editing.freeProductId
          ? editing.freeProductId
          : undefined,
    });
    setShowModal(false);
  };

  const describePromo = (p: PromoRule) => {
    const prodName = p.targetProductId
      ? state.products.find((pr) => pr.id === p.targetProductId)?.name || 'Produk tertentu'
      : p.targetCategory
      ? `Kategori ${p.targetCategory}`
      : 'Semua Menu';

    if (p.type === 'buy_x_get_y') {
      const freeName = p.freeProductId
        ? state.products.find((pr) => pr.id === p.freeProductId)?.name || 'produk pilihan'
        : 'item termurah';
      return `${prodName}: Beli ${p.buyQty} Gratis ${p.getQty || 1} (${freeName})`;
    }
    const discText =
      p.discountType === 'percent'
        ? `${p.discountValue || 0}%`
        : formatRupiah(p.discountValue || 0);
    return `${prodName}: Beli min. ${p.buyQty} dapat Diskon ${discText}`;
  };

  return (
    <div className="space-y-5">
      {/* Sub-tab Switcher */}
      <div className="inline-flex rounded-xl bg-white/90 border border-white/90 ring-1 ring-blue-200/45 p-1 shadow-xs gap-1">
        <button
          type="button"
          onClick={() => setSubTab('promo')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold transition ${
            subTab === 'promo'
              ? 'bg-[#1d5bd6] text-white shadow-xs'
              : 'text-slate-600 hover:bg-blue-50/60 hover:text-slate-900'
          }`}
        >
          <Tag className="w-3.5 h-3.5" />
          <span>Promo Otomatis ({state.promos.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('coupon')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold transition ${
            subTab === 'coupon'
              ? 'bg-[#1d5bd6] text-white shadow-xs'
              : 'text-slate-600 hover:bg-blue-50/60 hover:text-slate-900'
          }`}
        >
          <Ticket className="w-3.5 h-3.5" />
          <span>Kode Kupon ({state.coupons.length})</span>
        </button>
      </div>

      {subTab === 'coupon' ? (
        <>
          <div className="bg-white/88 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Manajemen Kode Kupon &amp; Voucher
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Buat kode kupon unik (misal <strong>HEMAT10</strong> atau <strong>DISKON20K</strong>)
                yang bisa dimasukkan kasir di POS maupun pelanggan di Order Online.
              </p>
            </div>
            <button
              type="button"
              onClick={() => openCouponEditor()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-4 py-2.5 text-xs font-bold text-white min-h-[42px] shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Buat Kupon Baru</span>
            </button>
          </div>

          {state.coupons.length === 0 ? (
            <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-12 text-center space-y-2">
              <Ticket className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="text-sm font-bold text-slate-800">Belum Ada Kode Kupon</p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Tambahkan kupon diskon <strong>persen (%)</strong> atau <strong>nominal (Rp)</strong>{' '}
                lengkap dengan minimal belanja, kuota pemakaian, dan masa berlaku.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {state.coupons.map((c) => {
                const quotaText =
                  c.usageLimit && c.usageLimit > 0
                    ? `${c.usedCount || 0} / ${c.usageLimit} dipakai`
                    : `${c.usedCount || 0} dipakai (tanpa batas)`;
                const discLabel =
                  c.discountType === 'percent'
                    ? `Diskon ${c.discountValue}%${
                        c.maxDiscountAmount ? ` (maks ${formatRupiah(c.maxDiscountAmount)})` : ''
                      }`
                    : `Potongan ${formatRupiah(c.discountValue)}`;
                const isExhausted = Boolean(c.usageLimit && c.usageLimit > 0 && c.usedCount >= c.usageLimit);
                return (
                  <div
                    key={c.id}
                    className={`bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4 flex flex-col justify-between space-y-3 ${
                      c.active && !isExhausted ? '' : 'opacity-65'
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#1d5bd6] flex items-center justify-center shrink-0">
                            <Ticket className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono-num text-sm font-extrabold text-[#1d5bd6] tracking-wide truncate">
                                {c.code}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopyCouponCode(c.code)}
                                className="p-1 rounded text-slate-400 hover:text-[#1d5bd6]"
                                title="Salin kode"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <p className="text-xs font-bold text-slate-800 truncate">{c.name}</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleCouponActive(c.id)}
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold border shrink-0 ${
                            c.active
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-slate-100 text-slate-500 border-slate-200'
                          }`}
                        >
                          {c.active ? 'Aktif' : 'Nonaktif'}
                        </button>
                      </div>

                      <div className="rounded-xl bg-slate-50 border border-slate-200/70 px-3 py-2 text-xs space-y-1">
                        <p className="font-extrabold text-slate-900">{discLabel}</p>
                        {c.minOrderAmount && c.minOrderAmount > 0 ? (
                          <p className="text-[11px] text-slate-600">
                            Min. belanja: <strong className="font-mono-num">{formatRupiah(c.minOrderAmount)}</strong>
                          </p>
                        ) : null}
                        <p className="text-[11px] text-slate-600">
                          Kuota: <strong className={isExhausted ? 'text-red-600' : 'text-slate-800'}>{quotaText}</strong>
                        </p>
                        {(c.startDate || c.endDate) && (
                          <p className="text-[11px] text-slate-500">
                            Berlaku: {c.startDate || 'Sekarang'} s/d {c.endDate || 'Seterusnya'}
                          </p>
                        )}
                        <p className="text-[10px] font-semibold text-[#1d5bd6]">
                          {c.allowOnlineOrder !== false
                            ? 'Kasir POS + Order Online'
                            : 'Hanya Kasir POS'}
                        </p>
                      </div>

                      {c.description && (
                        <p className="text-[11px] text-slate-500 leading-snug">{c.description}</p>
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => openCouponEditor(c)}
                        className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white hover:bg-blue-50 px-2.5 py-1.5 text-[11px] font-bold text-[#1d5bd6]"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteCoupon(c.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white hover:bg-red-50 px-2.5 py-1.5 text-[11px] font-bold text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Hapus</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <>
      <div className="bg-white/88 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-slate-900">
            Manajemen Promo Otomatis (Beli X Gratis Y &amp; Beli X Diskon)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Kategori <strong>Promo</strong> otomatis muncul di POS saat ada promo aktif. Saat
            produk syarat diinput sesuai jumlah X, produk gratis langsung otomatis bertambah di
            pesanan atau diskon Y langsung terpotong otomatis.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openEditor()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-4 py-2.5 text-xs font-bold text-white min-h-[42px] shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Buat Promo Baru</span>
        </button>
      </div>

      {state.promos.length === 0 ? (
        <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-12 text-center space-y-2">
          <Tag className="w-10 h-10 text-slate-300 mx-auto" />
          <p className="text-sm font-bold text-slate-800">Belum Ada Promo Aktif</p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Tambahkan promo <strong>Beli X Gratis Y</strong> atau{' '}
            <strong>Beli X Diskon (% / Rp)</strong> untuk meningkatkan transaksi pelanggan.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {state.promos.map((p) => (
            <div
              key={p.id}
              className={`bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4 flex flex-col justify-between space-y-3 ${
                p.active ? '' : 'opacity-65'
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        p.type === 'buy_x_get_y'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-blue-50 text-[#1d5bd6]'
                      }`}
                    >
                      {p.type === 'buy_x_get_y' ? (
                        <Gift className="w-4 h-4" />
                      ) : (
                        <Percent className="w-4 h-4" />
                      )}
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-slate-900">{p.name}</h4>
                      <span className="text-[11px] font-semibold text-slate-500">
                        {p.type === 'buy_x_get_y' ? 'Beli X Gratis Y' : 'Beli X Diskon'}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => togglePromoActive(p.id)}
                    className={`rounded-lg px-2 py-1 text-[11px] font-bold border ${
                      p.active
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        : 'bg-slate-100 border-slate-200 text-slate-600'
                    }`}
                  >
                    {p.active ? 'Aktif' : 'Nonaktif'}
                  </button>
                </div>

                <p className="text-xs font-semibold text-slate-700 bg-white/80 rounded-xl p-2.5 border border-white/85 ring-1 ring-blue-100/60">
                  {describePromo(p)}
                </p>
                <p className="text-[11px] text-slate-500">
                  {p.applyPerMultiple !== false ? 'Berlaku kelipatan' : 'Berlaku 1x per tagihan'}
                  {p.description ? ` · ${p.description}` : ''}
                </p>
              </div>

              <div className="flex gap-2 pt-2 border-t border-blue-100/70">
                <button
                  type="button"
                  onClick={() => openEditor(p)}
                  className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 hover:border-[#1d5bd6] py-2 text-xs font-bold text-slate-700"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>
                <button
                  type="button"
                  onClick={() => deletePromo(p.id)}
                  className="rounded-xl border border-red-200 hover:bg-red-50 px-3 py-2 text-xs font-bold text-red-600"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Promo Editor Modal */}
      {showModal && editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSave}
            className="w-full max-w-lg rounded-2xl bg-white/95 border border-white/90 ring-1 ring-blue-200/50 shadow-[0_24px_60px_rgba(15,23,42,0.22)] overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-blue-200/50 bg-blue-50/40 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Pengaturan Aturan Promo</h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-2 text-slate-400"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3.5 max-h-[82vh] overflow-y-auto pos-scroll">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Promo
                </label>
                <input
                  type="text"
                  required
                  value={editing.name}
                  onChange={(e) => setEditing((p) => (p ? { ...p, name: e.target.value } : p))}
                  placeholder="cth: Promo Beli 2 Gratis 1 Kopi"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Jenis Promo
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'buy_x_get_y' as PromoType, label: 'Beli X Gratis Y' },
                      { id: 'buy_x_discount' as PromoType, label: 'Beli X Diskon' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setEditing((p) => (p ? { ...p, type: opt.id } : p))}
                      className={`rounded-xl border py-2.5 text-xs font-bold transition-colors min-h-[42px] ${
                        editing.type === opt.id
                          ? 'bg-[#1d5bd6] text-white border-[#1d5bd6]'
                          : 'bg-white text-slate-700 border-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Produk Syarat (Opsional)
                  </label>
                  <select
                    value={editing.targetProductId || ''}
                    onChange={(e) =>
                      setEditing((p) =>
                        p ? { ...p, targetProductId: e.target.value, targetCategory: '' } : p
                      )
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs min-h-[42px]"
                  >
                    <option value="">-- Gunakan Kategori / Semua Menu --</option>
                    {state.products.map((pr) => (
                      <option key={pr.id} value={pr.id}>
                        {pr.name} ({formatRupiah(pr.price)})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Atau Kategori Target
                  </label>
                  <select
                    disabled={Boolean(editing.targetProductId)}
                    value={editing.targetCategory || ''}
                    onChange={(e) =>
                      setEditing((p) => (p ? { ...p, targetCategory: e.target.value } : p))
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs min-h-[42px] disabled:bg-slate-100"
                  >
                    <option value="">Semua Menu / Kategori</option>
                    {categories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {editing.type === 'buy_x_get_y' ? (
                <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Beli (Qty X)
                      </label>
                      <input
                        type="number"
                        min={1}
                        required
                        value={editing.buyQty}
                        onChange={(e) =>
                          setEditing((p) =>
                            p ? { ...p, buyQty: Math.max(1, Number(e.target.value) || 1) } : p
                          )
                        }
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono-num min-h-[42px] bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Gratis (Qty Y)
                      </label>
                      <input
                        type="number"
                        min={1}
                        required
                        value={editing.getQty || 1}
                        onChange={(e) =>
                          setEditing((p) =>
                            p ? { ...p, getQty: Math.max(1, Number(e.target.value) || 1) } : p
                          )
                        }
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono-num min-h-[42px] bg-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Produk Gratis Khusus (Opsional)
                    </label>
                    <select
                      value={editing.freeProductId || ''}
                      onChange={(e) =>
                        setEditing((p) => (p ? { ...p, freeProductId: e.target.value } : p))
                      }
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs min-h-[42px] bg-white"
                    >
                      <option value="">Sama dengan produk / kategori yang dibeli</option>
                      {state.products.map((pr) => (
                        <option key={pr.id} value={pr.id}>
                          Gratis: {pr.name} ({formatRupiah(pr.price)})
                        </option>
                      ))}
                    </select>
                    <p className="text-[11px] text-emerald-800 mt-1">
                      Contoh Beli 2 Gratis 1: masukkan 2 produk syarat ke keranjang, maka 1 produk
                      gratis langsung otomatis ditambahkan ke pesanan (dan otomatis menyesuaikan jika
                      qty diubah).
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5 rounded-xl border border-blue-200 bg-blue-50/50 p-3.5">
                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Min. Beli (X)
                      </label>
                      <input
                        type="number"
                        min={1}
                        required
                        value={editing.buyQty}
                        onChange={(e) =>
                          setEditing((p) =>
                            p ? { ...p, buyQty: Math.max(1, Number(e.target.value) || 1) } : p
                          )
                        }
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono-num min-h-[42px] bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Tipe Diskon
                      </label>
                      <select
                        value={editing.discountType || 'percent'}
                        onChange={(e) =>
                          setEditing((p) =>
                            p ? { ...p, discountType: e.target.value as DiscountType } : p
                          )
                        }
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs min-h-[42px] bg-white"
                      >
                        <option value="percent">Persen (%)</option>
                        <option value="amount">Nominal (Rp)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Nilai Diskon (Y)
                      </label>
                      <input
                        type="number"
                        min={1}
                        required
                        value={editing.discountValue || 0}
                        onChange={(e) =>
                          setEditing((p) =>
                            p ? { ...p, discountValue: Math.max(0, Number(e.target.value) || 0) } : p
                          )
                        }
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono-num min-h-[42px] bg-white"
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-blue-800">
                    Contoh Beli 2 Diskon 20%: ketika 2 produk syarat masuk keranjang, diskon Y
                    langsung terpotong otomatis di bill.
                  </p>
                </div>
              )}

              <label className="flex items-center justify-between rounded-xl border border-slate-200 p-3 text-xs cursor-pointer">
                <span className="font-semibold text-slate-700">Berlaku Kelipatan</span>
                <input
                  type="checkbox"
                  checked={editing.applyPerMultiple !== false}
                  onChange={(e) =>
                    setEditing((p) => (p ? { ...p, applyPerMultiple: e.target.checked } : p))
                  }
                  className="w-4 h-4 accent-[#1d5bd6]"
                />
              </label>

              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-semibold min-h-[44px]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 rounded-xl bg-[#1d5bd6] text-white py-2.5 text-sm font-bold min-h-[44px]"
                >
                  Simpan Promo
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
        </>
      )}

      {showCouponModal && editingCoupon && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-3 sm:p-4">
          <form
            onSubmit={handleSaveCoupon}
            className="w-full max-w-md max-h-[92vh] rounded-2xl bg-white border border-blue-200/75 shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-blue-200/50 bg-blue-50/40 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {state.coupons.some((c) => c.id === editingCoupon.id)
                  ? 'Edit Kode Kupon'
                  : 'Buat Kode Kupon Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setShowCouponModal(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Kode Kupon *
                  </label>
                  <input
                    type="text"
                    required
                    value={editingCoupon.code}
                    onChange={(e) =>
                      setEditingCoupon((p) =>
                        p ? { ...p, code: e.target.value.toUpperCase().replace(/\s+/g, '') } : p
                      )
                    }
                    placeholder="HEMAT10"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono-num font-bold uppercase focus:border-[#1d5bd6] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Nama Kupon
                  </label>
                  <input
                    type="text"
                    value={editingCoupon.name}
                    onChange={(e) =>
                      setEditingCoupon((p) => (p ? { ...p, name: e.target.value } : p))
                    }
                    placeholder="Diskon Akhir Pekan"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-[#1d5bd6] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Jenis Diskon
                  </label>
                  <select
                    value={editingCoupon.discountType}
                    onChange={(e) =>
                      setEditingCoupon((p) =>
                        p ? { ...p, discountType: e.target.value as DiscountType } : p
                      )
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white focus:border-[#1d5bd6] focus:outline-none"
                  >
                    <option value="percent">Persen (%)</option>
                    <option value="amount">Nominal (Rp)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Nilai Diskon *
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={editingCoupon.discountType === 'percent' ? 100 : undefined}
                    value={editingCoupon.discountValue || ''}
                    onChange={(e) =>
                      setEditingCoupon((p) =>
                        p ? { ...p, discountValue: Number(e.target.value) || 0 } : p
                      )
                    }
                    placeholder={editingCoupon.discountType === 'percent' ? '10' : '20000'}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono-num focus:border-[#1d5bd6] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {editingCoupon.discountType === 'percent' && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Maks. Potongan (Rp)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={editingCoupon.maxDiscountAmount || ''}
                      onChange={(e) =>
                        setEditingCoupon((p) =>
                          p
                            ? {
                                ...p,
                                maxDiscountAmount: Number(e.target.value) || undefined,
                              }
                            : p
                        )
                      }
                      placeholder="Opsional"
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono-num focus:border-[#1d5bd6] focus:outline-none"
                    />
                  </div>
                )}
                <div className={editingCoupon.discountType === 'percent' ? '' : 'col-span-2'}>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Minimal Belanja (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editingCoupon.minOrderAmount || ''}
                    onChange={(e) =>
                      setEditingCoupon((p) =>
                        p ? { ...p, minOrderAmount: Number(e.target.value) || undefined } : p
                      )
                    }
                    placeholder="Opsional (0 = tanpa min.)"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono-num focus:border-[#1d5bd6] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Kuota Total Pakai
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editingCoupon.usageLimit || ''}
                    onChange={(e) =>
                      setEditingCoupon((p) =>
                        p ? { ...p, usageLimit: Number(e.target.value) || undefined } : p
                      )
                    }
                    placeholder="Kosong = bebas"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono-num focus:border-[#1d5bd6] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Sudah Terpakai
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editingCoupon.usedCount || 0}
                    onChange={(e) =>
                      setEditingCoupon((p) =>
                        p ? { ...p, usedCount: Math.max(0, Number(e.target.value) || 0) } : p
                      )
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono-num focus:border-[#1d5bd6] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Mulai Berlaku
                  </label>
                  <input
                    type="date"
                    value={editingCoupon.startDate || ''}
                    onChange={(e) =>
                      setEditingCoupon((p) => (p ? { ...p, startDate: e.target.value } : p))
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-[#1d5bd6] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Berakhir Pada
                  </label>
                  <input
                    type="date"
                    value={editingCoupon.endDate || ''}
                    onChange={(e) =>
                      setEditingCoupon((p) => (p ? { ...p, endDate: e.target.value } : p))
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-[#1d5bd6] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Catatan / Keterangan
                </label>
                <input
                  type="text"
                  value={editingCoupon.description || ''}
                  onChange={(e) =>
                    setEditingCoupon((p) => (p ? { ...p, description: e.target.value } : p))
                  }
                  placeholder="Contoh: Khusus pembelian di atas Rp50.000"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-[#1d5bd6] focus:outline-none"
                />
              </div>

              <label className="flex items-center justify-between rounded-xl border border-slate-200 p-3 text-xs cursor-pointer">
                <span className="font-semibold text-slate-700">
                  Berlaku juga di Order Online / QR Meja
                </span>
                <input
                  type="checkbox"
                  checked={editingCoupon.allowOnlineOrder !== false}
                  onChange={(e) =>
                    setEditingCoupon((p) =>
                      p ? { ...p, allowOnlineOrder: e.target.checked } : p
                    )
                  }
                  className="w-4 h-4 accent-[#1d5bd6]"
                />
              </label>

              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCouponModal(false)}
                  className="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-semibold min-h-[44px]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 rounded-xl bg-[#1d5bd6] text-white py-2.5 text-sm font-bold min-h-[44px]"
                >
                  Simpan Kupon
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
