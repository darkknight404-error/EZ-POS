import React, { useMemo, useState } from 'react';
import { Edit3, Gift, Percent, Plus, Tag, Trash2, X } from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { DiscountType, PromoRule, PromoType } from '../types/pos';
import { formatRupiah, uid } from '../utils/format';

export const BackOfficePromosTab: React.FC = () => {
  const { state, upsertPromo, deletePromo, togglePromoActive } = usePOS();
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<PromoRule | null>(null);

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
    </div>
  );
};
