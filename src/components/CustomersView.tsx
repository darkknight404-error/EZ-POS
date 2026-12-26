import React, { useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Edit3,
  Gift,
  Plus,
  Search,
  Trash2,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { Customer, PaymentMethod } from '../types/pos';
import { formatDateTime, formatRupiah } from '../utils/format';

export const CustomersView: React.FC = () => {
  const {
    state,
    currentUser,
    upsertCustomer,
    deleteCustomer,
    topUpCustomerDeposit,
    selectDraftCustomer,
    setActiveNav,
  } = usePOS();

  const isOwner = currentUser?.role === 'owner' || Boolean(currentUser?.permissions.canAccessBackOffice);
  const [search, setSearch] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [showCustModal, setShowCustModal] = useState(false);
  const [editingCustId, setEditingCustId] = useState<string | undefined>(undefined);
  const [custForm, setCustForm] = useState({ name: '', phone: '', email: '', notes: '' });

  const [showDepositModal, setShowDepositModal] = useState(false);
  const [depAmount, setDepAmount] = useState('');
  const [depMethod, setDepMethod] = useState<Exclude<PaymentMethod, 'Split Payment' | 'Deposit'>>('Tunai');
  const [depAccountId, setDepAccountId] = useState('coa_kas_laci');
  const [depNote, setDepNote] = useState('');

  const kasBankAccounts = state.coa.filter((c) => c.type === 'Kas' || c.type === 'Bank');

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.customers.filter((c) => {
      if (!q) return true;
      return c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q);
    });
  }, [state.customers, search]);

  const selectedCustomer = useMemo(
    () => state.customers.find((c) => c.id === selectedCustomerId) || null,
    [state.customers, selectedCustomerId]
  );

  const selectedDepositTx = useMemo(
    () =>
      selectedCustomer
        ? state.depositTransactions.filter((t) => t.customerId === selectedCustomer.id)
        : [],
    [state.depositTransactions, selectedCustomer]
  );

  const selectedPointTx = useMemo(
    () =>
      selectedCustomer
        ? state.pointTransactions.filter((t) => t.customerId === selectedCustomer.id)
        : [],
    [state.pointTransactions, selectedCustomer]
  );

  const totalDepositAll = state.customers.reduce((s, c) => s + (c.depositBalance || 0), 0);
  const totalPointsAll = state.customers.reduce((s, c) => s + (c.points || 0), 0);
  const activeRewards = (state.settings.pointProductRewards || []).filter((r) => r.active);

  const openAddModal = () => {
    setEditingCustId(undefined);
    setCustForm({ name: '', phone: '', email: '', notes: '' });
    setShowCustModal(true);
  };

  const openEditModal = (c: Customer) => {
    setEditingCustId(c.id);
    setCustForm({ name: c.name, phone: c.phone, email: c.email || '', notes: c.notes || '' });
    setShowCustModal(true);
  };

  const handleSaveCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    const res = upsertCustomer({ id: editingCustId, ...custForm });
    if (res) {
      setSelectedCustomerId(res.id);
      setShowCustModal(false);
    }
  };

  const handleTopUpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomer) return;
    const amt = Number(depAmount.replace(/\D/g, '')) || 0;
    const res = topUpCustomerDeposit({
      customerId: selectedCustomer.id,
      amount: amt,
      paymentMethod: depMethod,
      accountId: depAccountId,
      note: depNote,
    });
    if (res) {
      setDepAmount('');
      setDepNote('');
      setShowDepositModal(false);
    }
  };

  return (
    <div className="flex-1 h-full overflow-y-auto pos-scroll bg-transparent p-4 sm:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Pelanggan &amp; Deposit (DP)</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Kelola data pelanggan, isi saldo Deposit (DP), serta pantau poin loyalitas langsung dari kasir.
          </p>
        </div>

        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#1d5bd6] to-[#1549b8] hover:from-[#1749b0] hover:to-[#113ea3] text-white px-4 py-2.5 text-xs font-bold shadow-xs min-h-[42px]"
        >
          <UserPlus className="w-4 h-4" />
          <span>Tambah Pelanggan Baru</span>
        </button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="bg-white/88 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50/85 border border-blue-100 text-[#1d5bd6] flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold text-slate-500">Total Pelanggan</p>
            <p className="text-lg font-extrabold font-mono-num text-slate-900">
              {state.customers.length}
            </p>
          </div>
        </div>
        <div className="bg-white/88 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50/85 border border-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold text-slate-500">Total Saldo Deposit</p>
            <p className="text-lg font-extrabold font-mono-num text-emerald-700">
              {formatRupiah(totalDepositAll)}
            </p>
          </div>
        </div>
        <div className="bg-white/88 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50/85 border border-amber-100 text-amber-700 flex items-center justify-center shrink-0">
            <Award className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold text-slate-500">Total Poin Pelanggan</p>
            <p className="text-lg font-extrabold font-mono-num text-amber-700">
              {totalPointsAll} Poin
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Customer Directory */}
        <div className="lg:col-span-7 bg-white/88 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-blue-100/70 bg-blue-50/35 flex items-center gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama pelanggan atau nomor HP..."
                className="w-full rounded-xl border border-blue-200/60 bg-white/60 focus:bg-white/90 pl-9 pr-3 py-2 text-xs focus:border-[#1d5bd6] focus:outline-none min-h-[38px]"
              />
            </div>
          </div>

          <div className="divide-y divide-blue-100/70 max-h-[520px] overflow-y-auto pos-scroll">
            {filteredCustomers.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500 space-y-2">
                <p>Belum ada data pelanggan.</p>
                <button
                  type="button"
                  onClick={openAddModal}
                  className="inline-flex items-center gap-1 rounded-xl bg-blue-50 text-[#1d5bd6] px-3 py-2 font-bold"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Daftarkan Pelanggan Pertama</span>
                </button>
              </div>
            ) : (
              filteredCustomers.map((c) => {
                const selected = selectedCustomer?.id === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedCustomerId(c.id)}
                    className={`w-full px-4 py-3.5 text-left flex items-center justify-between gap-3 transition-colors ${
                      selected ? 'bg-blue-50/70' : 'hover:bg-blue-50/35'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">{c.name}</p>
                      <p className="text-xs text-slate-500 font-mono-num">{c.phone}</p>
                      {c.notes && (
                        <p className="text-[11px] text-slate-400 truncate mt-0.5">{c.notes}</p>
                      )}
                    </div>

                    <div className="text-right shrink-0 space-y-0.5">
                      <p className="text-xs font-extrabold font-mono-num text-emerald-700">
                        DP: {formatRupiah(c.depositBalance)}
                      </p>
                      <p className="text-[11px] font-bold font-mono-num text-amber-700">
                        {c.points} Poin · {c.visitCount}x order
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Selected Customer Detail & Quick Actions */}
        <div className="lg:col-span-5 space-y-4">
          {selectedCustomer ? (
            <div className="bg-white/88 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-base font-extrabold text-slate-900 truncate">
                    {selectedCustomer.name}
                  </h3>
                  <p className="text-xs font-mono-num text-slate-500">{selectedCustomer.phone}</p>
                  {selectedCustomer.email && (
                    <p className="text-xs text-slate-400">{selectedCustomer.email}</p>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditModal(selectedCustomer)}
                    className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:border-[#1d5bd6] hover:text-[#1d5bd6]"
                    title="Ubah Pelanggan"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  {isOwner && (
                    <button
                      type="button"
                      onClick={() => deleteCustomer(selectedCustomer.id)}
                      className="p-2 rounded-lg border border-red-200 text-red-600 hover:bg-red-50"
                      title="Hapus Pelanggan"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
                  <p className="text-[11px] font-semibold text-emerald-700">Saldo Deposit (DP)</p>
                  <p className="text-base font-extrabold font-mono-num text-emerald-800 mt-0.5">
                    {formatRupiah(selectedCustomer.depositBalance)}
                  </p>
                </div>
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3">
                  <p className="text-[11px] font-semibold text-amber-700">Poin Loyalitas</p>
                  <p className="text-base font-extrabold font-mono-num text-amber-800 mt-0.5">
                    {selectedCustomer.points} Poin
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowDepositModal(true)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 px-3 text-xs font-bold min-h-[42px]"
                >
                  <Wallet className="w-4 h-4" />
                  <span>Isi Deposit (DP)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    selectDraftCustomer(selectedCustomer.id);
                    setActiveNav('pos');
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white py-2.5 px-3 text-xs font-bold min-h-[42px]"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Pakai di Bill POS</span>
                </button>
              </div>

              {/* Active Point Rewards Info */}
              {activeRewards.length > 0 && (
                <div className="rounded-xl bg-amber-50/60 border border-amber-200 p-3 space-y-1.5">
                  <p className="text-xs font-bold text-amber-900 inline-flex items-center gap-1.5">
                    <Gift className="w-3.5 h-3.5 text-amber-700" />
                    <span>Pilihan Tukar Poin Aktif</span>
                  </p>
                  <div className="space-y-1">
                    {activeRewards.map((rw) => {
                      const rType = rw.rewardType || 'product';
                      const prod = rType === 'product' ? state.products.find((p) => p.id === rw.productId) : undefined;
                      if (rType === 'product' && !prod) return null;
                      const eligible = selectedCustomer.points >= rw.pointsRequired;
                      const rewardText =
                        rType === 'discount_percent'
                          ? `${rw.label?.trim() || `Diskon ${rw.discountValue || 0}%`}`
                          : rType === 'discount_amount'
                          ? `${rw.label?.trim() || `Potongan ${formatRupiah(rw.discountValue || 0)}`}`
                          : `${rw.qty}x ${prod?.name || ''}`;
                      return (
                        <div
                          key={rw.id}
                          className="flex items-center justify-between text-[11px] bg-white/70 rounded-lg border border-amber-200/80 px-2.5 py-1.5"
                        >
                          <span className="font-semibold text-slate-800">{rewardText}</span>
                          <span
                            className={`font-bold font-mono-num ${
                              eligible ? 'text-emerald-700' : 'text-slate-400'
                            }`}
                          >
                            {rw.pointsRequired} Poin {eligible ? '✓' : ''}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Recent Deposit & Point History */}
              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-700">Riwayat Deposit &amp; Poin Terakhir</p>
                {selectedDepositTx.length === 0 && selectedPointTx.length === 0 ? (
                  <p className="text-xs text-slate-400">Belum ada riwayat deposit atau poin.</p>
                ) : (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto pos-scroll">
                    {selectedDepositTx.slice(0, 6).map((tx) => (
                      <div
                        key={tx.id}
                        className="rounded-xl border border-blue-200/60 bg-white/55 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-800 truncate">{tx.note}</p>
                          <p className="text-[10px] text-slate-400">{formatDateTime(tx.createdAt)}</p>
                        </div>
                        <span
                          className={`font-mono-num font-bold shrink-0 ${
                            tx.type === 'payment' ? 'text-red-600' : 'text-emerald-700'
                          }`}
                        >
                          {tx.type === 'payment' ? '-' : '+'}
                          {formatRupiah(tx.amount)}
                        </span>
                      </div>
                    ))}
                    {selectedPointTx.slice(0, 6).map((tx) => (
                      <div
                        key={tx.id}
                        className="rounded-xl border border-amber-200/60 bg-amber-50/55 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-800 truncate">{tx.note}</p>
                          <p className="text-[10px] text-slate-400">{formatDateTime(tx.createdAt)}</p>
                        </div>
                        <span
                          className={`font-mono-num font-bold shrink-0 ${
                            tx.type === 'redeem' ? 'text-red-600' : 'text-amber-700'
                          }`}
                        >
                          {tx.type === 'redeem' ? '-' : '+'}
                          {tx.points} Poin
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="bg-white/88 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-8 text-center text-xs text-slate-500">
              Pilih salah satu pelanggan di sebelah kiri untuk isi Deposit (DP), melihat riwayat poin, atau memakai pelanggan di bill kasir.
            </div>
          )}
        </div>
      </div>

      {/* Add/Edit Customer Modal */}
      {showCustModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveCustomer}
            className="w-full max-w-md rounded-2xl bg-white/95 border border-white/90 ring-1 ring-blue-200/50 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-blue-100/70 bg-blue-50/40 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingCustId ? 'Ubah Data Pelanggan' : 'Daftar Pelanggan Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setShowCustModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-white/70"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Lengkap *
                </label>
                <input
                  type="text"
                  required
                  value={custForm.name}
                  onChange={(e) => setCustForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="Nama pelanggan..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  No. HP / WhatsApp *
                </label>
                <input
                  type="tel"
                  required
                  value={custForm.phone}
                  onChange={(e) => setCustForm((f) => ({ ...f, phone: e.target.value }))}
                  placeholder="0812xxxxxxxx"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Email (Opsional)
                </label>
                <input
                  type="email"
                  value={custForm.email}
                  onChange={(e) => setCustForm((f) => ({ ...f, email: e.target.value }))}
                  placeholder="email@contoh.com"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Catatan (Opsional)
                </label>
                <input
                  type="text"
                  value={custForm.notes}
                  onChange={(e) => setCustForm((f) => ({ ...f, notes: e.target.value }))}
                  placeholder="Member VIP, alamat, dll..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
              </div>
              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCustModal(false)}
                  className="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-semibold text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 rounded-xl bg-[#1d5bd6] text-white py-2.5 text-sm font-bold"
                >
                  Simpan
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Top Up Deposit Modal */}
      {showDepositModal && selectedCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleTopUpSubmit}
            className="w-full max-w-md rounded-2xl bg-white/95 border border-white/90 ring-1 ring-blue-200/50 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-blue-100/70 bg-blue-50/40 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Isi Saldo Deposit (DP)</h3>
                <p className="text-xs text-slate-500">
                  {selectedCustomer.name} ({selectedCustomer.phone})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDepositModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-white/70"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nominal Deposit (Rp)
                </label>
                <input
                  type="number"
                  min={1000}
                  required
                  value={depAmount}
                  onChange={(e) => setDepAmount(e.target.value)}
                  placeholder="100000"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-base font-mono-num font-bold"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Metode Bayar DP
                  </label>
                  <select
                    value={depMethod}
                    onChange={(e) =>
                      setDepMethod(
                        e.target.value as Exclude<PaymentMethod, 'Split Payment' | 'Deposit'>
                      )
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                  >
                    <option value="Tunai">Tunai</option>
                    <option value="QRIS">QRIS</option>
                    <option value="Transfer Bank">Transfer Bank</option>
                    <option value="Debit">Debit</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Masuk ke Akun Kas/Bank
                  </label>
                  <select
                    value={depAccountId}
                    onChange={(e) => setDepAccountId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                  >
                    {kasBankAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Catatan (Opsional)
                </label>
                <input
                  type="text"
                  value={depNote}
                  onChange={(e) => setDepNote(e.target.value)}
                  placeholder="Misal: DP booking meja / acara..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-xs"
                />
              </div>
              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowDepositModal(false)}
                  className="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-semibold text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 text-sm font-bold"
                >
                  Simpan Deposit
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
