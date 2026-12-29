import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Coins,
  Copy,
  Edit3,
  ExternalLink,
  Gift,
  Phone,
  Plus,
  QrCode,
  Search,
  Trash2,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { Customer, PaymentMethod, PointProductReward, PointRewardType } from '../types/pos';
import { buildCustomerPortalUrl, buildLiveCustomerPortalUrl } from '../utils/customerPortal';
import { formatDateTime, formatRupiah, uid } from '../utils/format';
import { getEffectiveOutletSlug } from '../utils/onlineOrder';
import { QRCodeSVG } from './QRCodeSVG';

export const BackOfficeCustomersTab: React.FC = () => {
  const {
    state,
    upsertCustomer,
    deleteCustomer,
    topUpCustomerDeposit,
    adjustCustomerPoints,
    updateSettings,
    notify,
  } = usePOS();

  const [showPortalQr, setShowPortalQr] = useState(false);
  const outletSlug = getEffectiveOutletSlug(state.settings);
  const portalDisplayUrl = buildCustomerPortalUrl(outletSlug, state.settings.onlineOrderCustomDomain);
  const portalLiveUrl = buildLiveCustomerPortalUrl(outletSlug);

  const [search, setSearch] = useState('');
  const [subTab, setSubTab] = useState<'list' | 'deposits' | 'points' | 'rules'>('list');
  const [visibleLimit, setVisibleLimit] = useState<number>(80);

  useEffect(() => {
    setVisibleLimit(80);
  }, [subTab, search]);

  // Customer Modal
  const [showCustomerModal, setShowCustomerModal] = useState(false);
  const [custForm, setCustForm] = useState<{
    id?: string;
    name: string;
    phone: string;
    email: string;
    notes: string;
  }>({ id: undefined, name: '', phone: '', email: '', notes: '' });

  // Deposit Top-up Modal
  const [depositTarget, setDepositTarget] = useState<Customer | null>(null);
  const [depositAmount, setDepositAmount] = useState('');
  const [depositMethod, setDepositMethod] =
    useState<Exclude<PaymentMethod, 'Split Payment' | 'Deposit'>>('Tunai');
  const [depositAccountId, setDepositAccountId] = useState('coa_kas_laci');
  const [depositNote, setDepositNote] = useState('');

  // Points Adjust Modal
  const [pointsTarget, setPointsTarget] = useState<Customer | null>(null);
  const [pointsDelta, setPointsDelta] = useState('');
  const [pointsNote, setPointsNote] = useState('');

  // Loyalty Rules
  const [loyaltyEnabled, setLoyaltyEnabled] = useState(
    state.settings.enableLoyaltyPoints !== false
  );
  const [earnPerAmount, setEarnPerAmount] = useState(
    String(state.settings.pointEarnPerAmount || 10000)
  );
  const [earnValue, setEarnValue] = useState(String(state.settings.pointEarnValue ?? 1));
  const [redeemValue, setRedeemValue] = useState(
    String(state.settings.pointRedeemValueRupiah || 500)
  );
  const [rewardType, setRewardType] = useState<PointRewardType>('discount_percent');
  const [rewardProductId, setRewardProductId] = useState(state.products[0]?.id || '');
  const [rewardDiscountValue, setRewardDiscountValue] = useState('10');
  const [rewardPointsReq, setRewardPointsReq] = useState('10');
  const [rewardQty, setRewardQty] = useState('1');

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.customers.filter((c) => {
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q)
      );
    });
  }, [state.customers, search]);

  const totalDepositHeld = useMemo(
    () => state.customers.reduce((s, c) => s + (c.depositBalance || 0), 0),
    [state.customers]
  );
  const totalPointsActive = useMemo(
    () => state.customers.reduce((s, c) => s + (c.points || 0), 0),
    [state.customers]
  );

  const cashBankAccounts = useMemo(
    () => state.coa.filter((a) => a.type === 'Kas' || a.type === 'Bank' || a.type === 'Piutang'),
    [state.coa]
  );

  const openNewCustomer = () => {
    setCustForm({ id: undefined, name: '', phone: '', email: '', notes: '' });
    setShowCustomerModal(true);
  };

  const openEditCustomer = (c: Customer) => {
    setCustForm({
      id: c.id,
      name: c.name,
      phone: c.phone,
      email: c.email || '',
      notes: c.notes || '',
    });
    setShowCustomerModal(true);
  };

  const handleSaveCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    const res = upsertCustomer(custForm);
    if (res) setShowCustomerModal(false);
  };

  const openTopUp = (c: Customer) => {
    setDepositTarget(c);
    setDepositAmount('');
    setDepositMethod('Tunai');
    setDepositAccountId('coa_kas_laci');
    setDepositNote('');
  };

  const handleConfirmTopUp = (e: React.FormEvent) => {
    e.preventDefault();
    if (!depositTarget) return;
    const amt = Math.max(0, Number(depositAmount) || 0);
    const tx = topUpCustomerDeposit({
      customerId: depositTarget.id,
      amount: amt,
      paymentMethod: depositMethod,
      accountId: depositAccountId,
      note: depositNote,
    });
    if (tx) setDepositTarget(null);
  };

  const handleConfirmPointAdjust = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pointsTarget) return;
    const delta = Math.round(Number(pointsDelta) || 0);
    if (!delta) return;
    adjustCustomerPoints(pointsTarget.id, delta, pointsNote);
    setPointsTarget(null);
    setPointsDelta('');
    setPointsNote('');
  };

  return (
    <div className="space-y-5">
      {/* KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white/88 rounded-2xl border border-white/85 ring-1 ring-blue-200/45 shadow-sm p-4">
          <p className="text-xs font-semibold text-slate-500">Pelanggan Terdaftar</p>
          <p className="text-xl font-extrabold font-mono-num text-[#1d5bd6] mt-1">
            {state.customers.length}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Wajib Nama &amp; No. HP</p>
        </div>
        <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4">
          <p className="text-xs font-semibold text-slate-500">Total Saldo Deposit Pelanggan</p>
          <p className="text-xl font-extrabold font-mono-num text-emerald-700 mt-1">
            {formatRupiah(totalDepositHeld)}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Tersedia sebagai metode bayar di POS
          </p>
        </div>
        <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4">
          <p className="text-xs font-semibold text-slate-500">Total Poin Loyalitas Beredar</p>
          <p className="text-xl font-extrabold font-mono-num text-amber-600 mt-1">
            {totalPointsActive.toLocaleString('id-ID')} poin
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            1 poin = {formatRupiah(state.settings.pointRedeemValueRupiah || 500)} potongan
          </p>
        </div>
      </div>

      {/* Portal Cek Poin Pelanggan (/customer) Share Bar */}
      <div className="bg-gradient-to-r from-[#1d5bd6] to-[#1749b0] rounded-2xl p-4 text-white shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <p className="text-xs font-extrabold flex items-center gap-1.5">
            <QrCode className="w-4 h-4 text-amber-300 shrink-0" />
            <span>Link Cek Poin, Voucher &amp; Kupon Pelanggan</span>
          </p>
          <p className="text-[11px] font-mono-num text-blue-100 truncate">{portalDisplayUrl}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(portalDisplayUrl).catch(() => undefined);
              notify('Link portal pelanggan disalin.', 'success');
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 px-3 py-2 text-xs font-bold text-white transition"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>Salin Link</span>
          </button>
          <button
            type="button"
            onClick={() => setShowPortalQr(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white text-[#1d5bd6] hover:bg-blue-50 px-3 py-2 text-xs font-extrabold transition"
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>Lihat QR</span>
          </button>
          <a
            href={portalLiveUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 px-3 py-2 text-xs font-extrabold transition"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Buka</span>
          </a>
        </div>
      </div>

      {/* Toolbar & Sub-tabs */}
      <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'list', label: 'Daftar Pelanggan' },
              { id: 'deposits', label: `Mutasi Deposit (${state.depositTransactions.length})` },
              { id: 'points', label: `Mutasi Poin (${state.pointTransactions.length})` },
              { id: 'rules', label: 'Aturan Poin Loyalitas' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3 py-2 rounded-xl text-xs font-bold border transition min-h-[38px] ${
                subTab === t.id
                  ? 'bg-[#1d5bd6] text-white border-[#1d5bd6]'
                  : 'bg-white/60 text-slate-700 border-blue-200/60 hover:bg-white/90 hover:border-[#1d5bd6]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama atau No. HP..."
              className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2 text-xs min-h-[40px]"
            />
          </div>
          <button
            type="button"
            onClick={openNewCustomer}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-4 py-2 text-xs font-bold text-white min-h-[40px] shrink-0"
          >
            <UserPlus className="w-4 h-4" />
            <span>Daftar Pelanggan</span>
          </button>
        </div>
      </div>

      {/* Customer List */}
      {subTab === 'list' && (
        <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm overflow-hidden">
          {filteredCustomers.length === 0 ? (
            <div className="py-12 px-4 text-center space-y-2">
              <p className="text-sm font-bold text-slate-800">
                {state.customers.length === 0
                  ? 'Belum Ada Pelanggan Terdaftar'
                  : 'Pelanggan tidak ditemukan'}
              </p>
              <p className="text-xs text-slate-500">
                Daftarkan pelanggan (wajib Nama &amp; No. HP) untuk mengaktifkan fitur Poin Loyalitas
                dan Pembayaran Deposit.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-blue-200/60 bg-blue-50/60 text-xs font-semibold text-slate-500">
                    <th className="py-3 px-4">Pelanggan</th>
                    <th className="py-3 px-4">No. HP</th>
                    <th className="py-3 px-4 text-right">Saldo Deposit</th>
                    <th className="py-3 px-4 text-right">Poin</th>
                    <th className="py-3 px-4 text-right">Total Belanja</th>
                    <th className="py-3 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-100/70 text-xs">
                  {filteredCustomers.slice(0, visibleLimit).map((c) => (
                    <tr key={c.id} className="hover:bg-white/75 transition-colors">
                      <td className="py-3 px-4">
                        <p className="font-bold text-slate-900">{c.name}</p>
                        {c.notes && (
                          <p className="text-[11px] text-slate-500 truncate max-w-[200px]">
                            {c.notes}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono-num text-slate-700">{c.phone}</td>
                      <td className="py-3 px-4 text-right font-mono-num font-bold text-emerald-700">
                        {formatRupiah(c.depositBalance)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num font-bold text-amber-600">
                        {c.points.toLocaleString('id-ID')} pts
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num text-slate-700">
                        {formatRupiah(c.totalSpent)} ({c.visitCount}x)
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openTopUp(c)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 px-2.5 py-1.5 text-[11px] font-bold text-emerald-700"
                          >
                            <Wallet className="w-3.5 h-3.5" />
                            <span>+ Deposit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPointsTarget(c);
                              setPointsDelta('');
                              setPointsNote('');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-amber-50 border border-amber-200 hover:bg-amber-100 px-2.5 py-1.5 text-[11px] font-bold text-amber-700"
                          >
                            <Award className="w-3.5 h-3.5" />
                            <span>Poin</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditCustomer(c)}
                            className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:border-[#1d5bd6]"
                            title="Edit Pelanggan"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteCustomer(c.id)}
                            className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50"
                            title="Hapus Pelanggan"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredCustomers.length > visibleLimit && (
                <div className="px-4 py-3 border-t border-blue-200/50 bg-blue-50/40 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-500">
                    Menampilkan {Math.min(visibleLimit, filteredCustomers.length)} dari{' '}
                    {filteredCustomers.length} pelanggan
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setVisibleLimit((n) => n + 80)}
                      className="rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-3 py-1.5 font-bold"
                    >
                      Muat +80 Pelanggan Lagi
                    </button>
                    <button
                      type="button"
                      onClick={() => setVisibleLimit(filteredCustomers.length)}
                      className="rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-slate-700 px-3 py-1.5 font-semibold"
                    >
                      Tampilkan Semua
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Deposit History */}
      {subTab === 'deposits' && (
        <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm overflow-hidden">
          {state.depositTransactions.length === 0 ? (
            <p className="py-12 text-center text-xs text-slate-500">
              Belum ada riwayat transaksi deposit pelanggan.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-blue-200/60 bg-blue-50/75 font-semibold text-slate-500">
                    <th className="py-3 px-4">Waktu</th>
                    <th className="py-3 px-4">Pelanggan</th>
                    <th className="py-3 px-4">Jenis</th>
                    <th className="py-3 px-4">Metode / Order</th>
                    <th className="py-3 px-4">Kasir</th>
                    <th className="py-3 px-4 text-right">Nominal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-100/70">
                  {state.depositTransactions.slice(0, visibleLimit).map((tx) => (
                    <tr key={tx.id} className="hover:bg-white/55 transition">
                      <td className="py-2.5 px-4 font-mono-num text-slate-600">
                        {formatDateTime(tx.createdAt)}
                      </td>
                      <td className="py-2.5 px-4">
                        <p className="font-bold text-slate-900">{tx.customerName}</p>
                        <p className="text-[11px] text-slate-500 font-mono-num">{tx.customerPhone}</p>
                      </td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`inline-block rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                            tx.type === 'topup'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-blue-50 text-[#1d5bd6]'
                          }`}
                        >
                          {tx.type === 'topup' ? 'Top Up Deposit' : 'Bayar Pakai Deposit'}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">
                        {tx.paymentMethod || tx.orderNumber || tx.note || '-'}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">{tx.cashierName}</td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono-num font-bold ${
                          tx.type === 'topup' ? 'text-emerald-700' : 'text-red-600'
                        }`}
                      >
                        {tx.type === 'topup' ? '+' : '-'}
                        {formatRupiah(tx.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {state.depositTransactions.length > visibleLimit && (
                <div className="px-4 py-3 border-t border-blue-200/50 bg-blue-50/40 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-500">
                    Menampilkan {Math.min(visibleLimit, state.depositTransactions.length)} dari{' '}
                    {state.depositTransactions.length} mutasi deposit
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setVisibleLimit((n) => n + 80)}
                      className="rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-3 py-1.5 font-bold"
                    >
                      Muat +80 Baris Lagi
                    </button>
                    <button
                      type="button"
                      onClick={() => setVisibleLimit(state.depositTransactions.length)}
                      className="rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-slate-700 px-3 py-1.5 font-semibold"
                    >
                      Tampilkan Semua
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Point History */}
      {subTab === 'points' && (
        <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm overflow-hidden">
          {state.pointTransactions.length === 0 ? (
            <p className="py-12 text-center text-xs text-slate-500">
              Belum ada riwayat perolehan atau penukaran poin pelanggan.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-blue-200/60 bg-blue-50/75 font-semibold text-slate-500">
                    <th className="py-3 px-4">Waktu</th>
                    <th className="py-3 px-4">Pelanggan</th>
                    <th className="py-3 px-4">Tipe</th>
                    <th className="py-3 px-4">Keterangan</th>
                    <th className="py-3 px-4 text-right">Poin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-100/70">
                  {state.pointTransactions.slice(0, visibleLimit).map((pt) => (
                    <tr key={pt.id} className="hover:bg-white/55 transition">
                      <td className="py-2.5 px-4 font-mono-num text-slate-600">
                        {formatDateTime(pt.createdAt)}
                      </td>
                      <td className="py-2.5 px-4 font-bold text-slate-900">{pt.customerName}</td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`inline-block rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                            pt.type === 'earn'
                              ? 'bg-emerald-50 text-emerald-700'
                              : pt.type === 'redeem'
                              ? 'bg-amber-50 text-amber-700'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {pt.type === 'earn'
                            ? 'Dapat Poin'
                            : pt.type === 'redeem'
                            ? 'Tukar Poin'
                            : 'Penyesuaian'}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">{pt.note || pt.orderNumber || '-'}</td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono-num font-bold ${
                          pt.type === 'redeem' || pt.points < 0 ? 'text-red-600' : 'text-emerald-700'
                        }`}
                      >
                        {pt.type === 'redeem' ? `-${pt.points}` : pt.points >= 0 ? `+${pt.points}` : pt.points}{' '}
                        pts
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {state.pointTransactions.length > visibleLimit && (
                <div className="px-4 py-3 border-t border-blue-200/50 bg-blue-50/40 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-500">
                    Menampilkan {Math.min(visibleLimit, state.pointTransactions.length)} dari{' '}
                    {state.pointTransactions.length} mutasi poin
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setVisibleLimit((n) => n + 80)}
                      className="rounded-lg bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-3 py-1.5 font-bold"
                    >
                      Muat +80 Baris Lagi
                    </button>
                    <button
                      type="button"
                      onClick={() => setVisibleLimit(state.pointTransactions.length)}
                      className="rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-slate-700 px-3 py-1.5 font-semibold"
                    >
                      Tampilkan Semua
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Loyalty Rules */}
      {subTab === 'rules' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
            <div className="flex items-center gap-2.5">
              <Coins className="w-5 h-5 text-amber-600" />
              <div>
                <h3 className="text-base font-bold text-slate-900">Pengaturan Poin Loyalitas</h3>
                <p className="text-xs text-slate-500">
                  Poin otomatis dihitung saat pelanggan terdaftar melakukan pembayaran lunas di POS.
                </p>
              </div>
            </div>

            <label className="flex items-center justify-between rounded-xl border border-slate-200 p-3.5 cursor-pointer">
              <div>
                <p className="text-xs font-bold text-slate-900">Aktifkan Poin Pelanggan</p>
                <p className="text-[11px] text-slate-500">
                  Pelanggan terdaftar otomatis mendapat poin dan bisa menukar poin saat checkout.
                </p>
              </div>
              <input
                type="checkbox"
                checked={loyaltyEnabled}
                onChange={(e) => setLoyaltyEnabled(e.target.checked)}
                className="w-4 h-4 accent-[#1d5bd6]"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Setiap Belanja (Rp)
                </label>
                <input
                  type="number"
                  min={1000}
                  step={1000}
                  value={earnPerAmount}
                  onChange={(e) => setEarnPerAmount(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono-num min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Poin Didapat
                </label>
                <input
                  type="number"
                  min={1}
                  value={earnValue}
                  onChange={(e) => setEarnValue(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono-num min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Diskon per 1 Poin (Rp)
                </label>
                <input
                  type="number"
                  min={100}
                  step={100}
                  value={redeemValue}
                  onChange={(e) => setRedeemValue(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono-num min-h-[42px]"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                updateSettings({
                  enableLoyaltyPoints: loyaltyEnabled,
                  pointEarnPerAmount: Math.max(1000, Number(earnPerAmount) || 10000),
                  pointEarnValue: Math.max(0, Number(earnValue) || 1),
                  pointRedeemValueRupiah: Math.max(1, Number(redeemValue) || 500),
                })
              }
              className="rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] px-5 py-2.5 text-xs font-bold text-white min-h-[42px]"
            >
              Simpan Aturan Poin
            </button>
          </div>

          {/* Tukar Poin -> Diskon (%) / Potongan (Rp) / Produk Gratis Rules */}
          <div className="bg-white/95 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-4">
            <div className="flex items-center gap-2.5">
              <Gift className="w-5 h-5 text-emerald-600" />
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Pilihan Penukaran Poin (Produk / Diskon % / Rp)
                </h3>
                <p className="text-xs text-slate-500">
                  Atur paket tukar poin di Back Office (misal 10 poin = Diskon 10%, 20 poin = Diskon
                  20%, potongan Rp, atau produk gratis).
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-blue-50/40 border border-blue-200/60 p-3.5 space-y-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Jenis Penukaran Poin
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'discount_percent' as PointRewardType, label: 'Diskon (%)' },
                      { id: 'discount_amount' as PointRewardType, label: 'Diskon (Rp)' },
                      { id: 'product' as PointRewardType, label: 'Produk Gratis' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setRewardType(opt.id);
                        if (opt.id === 'discount_percent') {
                          setRewardDiscountValue('10');
                          setRewardPointsReq('10');
                        } else if (opt.id === 'discount_amount') {
                          setRewardDiscountValue('10000');
                          setRewardPointsReq('15');
                        } else {
                          setRewardPointsReq('20');
                        }
                      }}
                      className={`rounded-xl border py-2 px-2 text-xs font-bold transition min-h-[38px] ${
                        rewardType === opt.id
                          ? 'bg-[#1d5bd6] text-white border-[#1d5bd6]'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-[#1d5bd6]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {rewardType === 'product' ? (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Pilih Produk Hadiah
                  </label>
                  <select
                    value={rewardProductId}
                    onChange={(e) => setRewardProductId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold min-h-[40px]"
                  >
                    {state.products.length === 0 ? (
                      <option value="">Belum ada produk</option>
                    ) : (
                      state.products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({formatRupiah(p.price)})
                        </option>
                      ))
                    )}
                  </select>
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {rewardType === 'discount_percent'
                      ? 'Persentase Diskon (%)'
                      : 'Nominal Potongan Harga (Rp)'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={rewardType === 'discount_percent' ? 100 : undefined}
                    value={rewardDiscountValue}
                    onChange={(e) => setRewardDiscountValue(e.target.value)}
                    placeholder={rewardType === 'discount_percent' ? 'cth: 10' : 'cth: 10000'}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono-num min-h-[40px]"
                  />
                </div>
              )}

              <div className={`grid ${rewardType === 'product' ? 'grid-cols-2' : 'grid-cols-1'} gap-2.5`}>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Poin Dibutuhkan
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={rewardPointsReq}
                    onChange={(e) => setRewardPointsReq(e.target.value)}
                    placeholder="cth: 10"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono-num min-h-[40px]"
                  />
                </div>
                {rewardType === 'product' && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Jumlah Hadiah (Qty)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={rewardQty}
                      onChange={(e) => setRewardQty(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono-num min-h-[40px]"
                    />
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={rewardType === 'product' ? !rewardProductId : (Number(rewardDiscountValue) || 0) <= 0}
                onClick={() => {
                  const pts = Math.max(1, Math.round(Number(rewardPointsReq) || 1));
                  const currentList = state.settings.pointProductRewards || [];
                  if (rewardType === 'product') {
                    const qty = Math.max(1, Math.round(Number(rewardQty) || 1));
                    const entry: PointProductReward = {
                      id: uid('prw'),
                      rewardType: 'product',
                      productId: rewardProductId,
                      pointsRequired: pts,
                      qty,
                      active: true,
                    };
                    updateSettings({ pointProductRewards: [...currentList, entry] });
                  } else {
                    const rawVal = Math.max(1, Number(rewardDiscountValue) || 0);
                    const val = rewardType === 'discount_percent' ? Math.min(100, rawVal) : Math.round(rawVal);
                    const label =
                      rewardType === 'discount_percent'
                        ? `Diskon ${val}%`
                        : `Potongan ${formatRupiah(val)}`;
                    const entry: PointProductReward = {
                      id: uid('prw'),
                      rewardType,
                      productId: '',
                      label,
                      discountValue: val,
                      pointsRequired: pts,
                      qty: 1,
                      active: true,
                    };
                    updateSettings({ pointProductRewards: [...currentList, entry] });
                  }
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white py-2 text-xs font-bold min-h-[40px]"
              >
                <Plus className="w-4 h-4" />
                <span>Tambah Aturan Tukar Poin</span>
              </button>
            </div>

            {(state.settings.pointProductRewards || []).length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-4">
                Belum ada pilihan penukaran poin yang dikonfigurasi.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {(state.settings.pointProductRewards || []).map((rule) => {
                  const rType = rule.rewardType || 'product';
                  const prod = rType === 'product' ? state.products.find((p) => p.id === rule.productId) : undefined;
                  const title =
                    rType === 'discount_percent'
                      ? rule.label || `Diskon ${rule.discountValue || 0}%`
                      : rType === 'discount_amount'
                      ? rule.label || `Potongan ${formatRupiah(rule.discountValue || 0)}`
                      : `${rule.qty}x ${prod?.name || 'Produk tidak ditemukan'}`;
                  const typeBadge =
                    rType === 'discount_percent'
                      ? 'Diskon %'
                      : rType === 'discount_amount'
                      ? 'Diskon Rp'
                      : 'Produk Gratis';

                  return (
                    <div
                      key={rule.id}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-2 bg-white text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="font-bold text-slate-900 truncate">{title}</p>
                          <span className="rounded bg-blue-50 text-[#1d5bd6] px-1.5 py-0.5 text-[10px] font-bold shrink-0">
                            {typeBadge}
                          </span>
                        </div>
                        <p className="text-[11px] font-mono-num text-amber-700 font-semibold">
                          Tukar {rule.pointsRequired} poin
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            const next = (state.settings.pointProductRewards || []).map((r) =>
                              r.id === rule.id ? { ...r, active: !r.active } : r
                            );
                            updateSettings({ pointProductRewards: next });
                          }}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-bold border ${
                            rule.active
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'border-slate-200 bg-slate-100 text-slate-500'
                          }`}
                        >
                          {rule.active ? 'Aktif' : 'Nonaktif'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const next = (state.settings.pointProductRewards || []).filter(
                              (r) => r.id !== rule.id
                            );
                            updateSettings({ pointProductRewards: next });
                          }}
                          className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50"
                          title="Hapus Aturan"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal Register / Edit Customer */}
      {showCustomerModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveCustomer}
            className="w-full max-w-md rounded-2xl bg-white/95 border border-white/85 ring-1 ring-blue-200/50 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-blue-200/50 bg-blue-50/40 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {custForm.id ? 'Edit Pelanggan' : 'Daftar Pelanggan Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setShowCustomerModal(false)}
                className="p-2 text-slate-400"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Pelanggan <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={custForm.name}
                  onChange={(e) => setCustForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="cth: Budi Santoso"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  No. HP / WhatsApp <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    required
                    value={custForm.phone}
                    onChange={(e) => setCustForm((f) => ({ ...f, phone: e.target.value }))}
                    placeholder="cth: 081234567890"
                    className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2 text-sm font-mono-num min-h-[42px]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Email (Opsional)
                </label>
                <input
                  type="email"
                  value={custForm.email}
                  onChange={(e) => setCustForm((f) => ({ ...f, email: e.target.value }))}
                  placeholder="pelanggan@email.com"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[42px]"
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
                  placeholder="Preferensi member / alamat..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCustomerModal(false)}
                  className="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-semibold min-h-[44px]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 rounded-xl bg-[#1d5bd6] text-white py-2.5 text-sm font-bold min-h-[44px]"
                >
                  Simpan Pelanggan
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Modal Top Up Deposit */}
      {depositTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-md">
          <form
            onSubmit={handleConfirmTopUp}
            className="w-full max-w-md rounded-2xl bg-white/82 backdrop-blur-2xl border border-white/85 ring-1 ring-blue-200/50 shadow-[0_24px_60px_rgba(15,23,42,0.22)] overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-blue-200/50 bg-white/45 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Top Up Deposit Pelanggan</h3>
                <p className="text-xs text-slate-500">
                  {depositTarget.name} · {depositTarget.phone}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDepositTarget(null)}
                className="p-2 text-slate-400"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 flex items-center justify-between text-xs">
                <span className="font-semibold text-emerald-800">Saldo Deposit Saat Ini</span>
                <span className="font-extrabold font-mono-num text-emerald-700">
                  {formatRupiah(depositTarget.depositBalance)}
                </span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nominal Deposit (Rp)
                </label>
                <input
                  type="number"
                  min={1000}
                  required
                  value={depositAmount}
                  onChange={(e) => setDepositAmount(e.target.value)}
                  placeholder="cth: 100000"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-base font-bold font-mono-num min-h-[44px]"
                />
                <div className="grid grid-cols-4 gap-1.5 mt-2">
                  {[50000, 100000, 200000, 500000].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setDepositAmount(String(v))}
                      className="rounded-lg border border-slate-200 bg-slate-50 hover:border-[#1d5bd6] py-1.5 text-[11px] font-bold font-mono-num"
                    >
                      {formatRupiah(v)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Metode Setor
                  </label>
                  <select
                    value={depositMethod}
                    onChange={(e) => {
                      const m = e.target.value as Exclude<
                        PaymentMethod,
                        'Split Payment' | 'Deposit'
                      >;
                      setDepositMethod(m);
                      if (m === 'Tunai') setDepositAccountId('coa_kas_laci');
                      else if (m === 'Transfer Bank') setDepositAccountId('coa_bank_bca');
                      else setDepositAccountId('coa_piutang_qris');
                    }}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold min-h-[42px]"
                  >
                    <option value="Tunai">Tunai</option>
                    <option value="QRIS">QRIS</option>
                    <option value="Transfer Bank">Transfer Bank</option>
                    <option value="Debit">Debit</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Masuk ke Akun COA
                  </label>
                  <select
                    value={depositAccountId}
                    onChange={(e) => setDepositAccountId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold min-h-[42px]"
                  >
                    {cashBankAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.code} · {a.name}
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
                  value={depositNote}
                  onChange={(e) => setDepositNote(e.target.value)}
                  placeholder="cth: Deposit awal paket member"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>

              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setDepositTarget(null)}
                  className="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-semibold min-h-[44px]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 text-sm font-bold min-h-[44px]"
                >
                  <Plus className="w-4 h-4" />
                  <span>Simpan Deposit</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Modal Adjust Points */}
      {pointsTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-md">
          <form
            onSubmit={handleConfirmPointAdjust}
            className="w-full max-w-sm rounded-2xl bg-white/82 backdrop-blur-2xl border border-white/85 ring-1 ring-blue-200/50 shadow-[0_24px_60px_rgba(15,23,42,0.22)] overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-blue-200/50 bg-white/45 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Sesuaikan Poin Pelanggan</h3>
                <p className="text-xs text-slate-500">
                  {pointsTarget.name} · Saldo: {pointsTarget.points} poin
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPointsTarget(null)}
                className="p-2 text-slate-400"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tambah / Kurangi Poin (gunakan tanda - untuk mengurangi)
                </label>
                <input
                  type="number"
                  required
                  value={pointsDelta}
                  onChange={(e) => setPointsDelta(e.target.value)}
                  placeholder="cth: 10 atau -5"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono-num min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Catatan Penyesuaian
                </label>
                <input
                  type="text"
                  value={pointsNote}
                  onChange={(e) => setPointsNote(e.target.value)}
                  placeholder="Bonus member / koreksi..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setPointsTarget(null)}
                  className="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-semibold min-h-[42px]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 rounded-xl bg-amber-600 text-white py-2.5 text-sm font-bold min-h-[42px]"
                >
                  Update Poin
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* QR Portal Pelanggan Modal */}
      {showPortalQr && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-3xl bg-white shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-[#1d5bd6] text-white flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold">QR Cek Poin Member</h3>
                <p className="text-[11px] text-blue-100">{state.settings.outletName}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowPortalQr(false)}
                className="p-1 rounded-lg hover:bg-white/15"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 text-center space-y-4">
              <div className="inline-flex p-3 rounded-2xl bg-white border-2 border-blue-100 shadow-xs">
                <QRCodeSVG value={portalDisplayUrl} size={200} />
              </div>
              <div className="space-y-1">
                <p className="text-xs font-bold text-slate-800">
                  Scan untuk cek poin, voucher &amp; kupon
                </p>
                <p className="text-[11px] font-mono-num text-slate-500 break-all">
                  {portalDisplayUrl}
                </p>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Pelanggan cukup memasukkan No. HP terdaftar untuk melihat saldo poin, riwayat poin,
                voucher tukar poin, dan kode kupon promo yang sedang aktif.
              </p>
              <button
                type="button"
                onClick={() => setShowPortalQr(false)}
                className="w-full rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white py-2.5 text-xs font-extrabold transition"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
