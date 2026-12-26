import React, { useState } from 'react';
import { Receipt, Wallet } from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { PaymentMethod } from '../types/pos';
import { formatDateTime, formatRupiah } from '../utils/format';
import { ExpensesView } from './ExpensesView';

export const OthersView: React.FC = () => {
  const { state, topUpCustomerDeposit } = usePOS();
  const [subTab, setSubTab] = useState<'expenses' | 'deposit'>('expenses');

  const [selectedCustId, setSelectedCustId] = useState<string>(state.customers[0]?.id || '');
  const [depAmount, setDepAmount] = useState('');
  const [depMethod, setDepMethod] = useState<Exclude<PaymentMethod, 'Split Payment' | 'Deposit'>>('Tunai');
  const [depAccountId, setDepAccountId] = useState('coa_kas_laci');
  const [depNote, setDepNote] = useState('');

  const kasBankAccounts = state.coa.filter((c) => c.type === 'Kas' || c.type === 'Bank');

  const handleDepositSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const targetId = selectedCustId || state.customers[0]?.id || '';
    const amt = Number(depAmount.replace(/\D/g, '')) || 0;
    const res = topUpCustomerDeposit({
      customerId: targetId,
      amount: amt,
      paymentMethod: depMethod,
      accountId: depAccountId,
      note: depNote,
    });
    if (res) {
      setDepAmount('');
      setDepNote('');
    }
  };

  return (
    <div className="flex-1 h-full flex flex-col bg-transparent overflow-hidden">
      {/* Top Sub-Tab Strip: Pengeluaran Lain-lain | Deposit */}
      <div className="bg-white/95 border-b border-blue-200/60 px-4 sm:px-6 py-2.5 flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => setSubTab('expenses')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition min-h-[38px] ${
            subTab === 'expenses'
              ? 'bg-gradient-to-r from-[#1d5bd6] to-[#1549b8] text-white shadow-xs'
              : 'text-slate-600 hover:bg-white/70'
          }`}
        >
          <Receipt className="w-4 h-4" />
          <span>Pengeluaran Lain-lain</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('deposit')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition min-h-[38px] ${
            subTab === 'deposit'
              ? 'bg-gradient-to-r from-[#1d5bd6] to-[#1549b8] text-white shadow-xs'
              : 'text-slate-600 hover:bg-white/70'
          }`}
        >
          <Wallet className="w-4 h-4" />
          <span>Deposit Pelanggan</span>
        </button>
      </div>

      {subTab === 'expenses' ? (
        <ExpensesView />
      ) : (
        <div className="flex-1 h-full overflow-y-auto pos-scroll p-4 sm:p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-xl font-bold text-slate-900">Deposit Pelanggan (DP)</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Catat setoran deposit pelanggan (tunai/non-tunai) dan pantau seluruh mutasi pemakaian deposit.
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs text-slate-500">Total Saldo Deposit Aktif</p>
              <p className="text-lg font-extrabold font-mono-num text-emerald-700">
                {formatRupiah(state.customers.reduce((s, c) => s + (c.depositBalance || 0), 0))}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <form
              onSubmit={handleDepositSubmit}
              className="bg-white/88 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-3.5 h-fit"
            >
              <div className="flex items-center gap-2">
                <Wallet className="w-5 h-5 text-emerald-600" />
                <h3 className="text-base font-bold text-slate-900">Input Setoran Deposit</h3>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Pilih Pelanggan
                </label>
                <select
                  value={selectedCustId || state.customers[0]?.id || ''}
                  onChange={(e) => setSelectedCustId(e.target.value)}
                  className="w-full rounded-xl border border-blue-200/70 px-3 py-2.5 text-sm font-medium bg-white/75"
                  required
                >
                  <option value="">-- Pilih Pelanggan --</option>
                  {state.customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.phone}) · Saldo {formatRupiah(c.depositBalance)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Metode Bayar
                </label>
                <select
                  value={depMethod}
                  onChange={(e) =>
                    setDepMethod(
                      e.target.value as Exclude<PaymentMethod, 'Split Payment' | 'Deposit'>
                    )
                  }
                  className="w-full rounded-xl border border-blue-200/70 px-3 py-2.5 text-sm font-medium bg-white/75"
                >
                  <option value="Tunai">Tunai</option>
                  <option value="QRIS">QRIS</option>
                  <option value="Transfer Bank">Transfer Bank</option>
                  <option value="Debit">Debit</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Masuk ke Akun
                </label>
                <select
                  value={depAccountId}
                  onChange={(e) => setDepAccountId(e.target.value)}
                  className="w-full rounded-xl border border-blue-200/70 px-3 py-2.5 text-sm font-medium bg-white/75"
                >
                  {kasBankAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name}
                    </option>
                  ))}
                </select>
              </div>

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
                  className="w-full rounded-xl border border-blue-200/70 bg-white/75 px-3.5 py-2.5 text-sm font-mono-num font-bold"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Keterangan
                </label>
                <input
                  type="text"
                  value={depNote}
                  onChange={(e) => setDepNote(e.target.value)}
                  placeholder="Misal: DP reservasi / top up member..."
                  className="w-full rounded-xl border border-blue-200/70 bg-white/75 px-3.5 py-2.5 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={state.customers.length === 0}
                className="w-full rounded-xl bg-emerald-600/95 hover:bg-emerald-700 disabled:opacity-50 text-white py-3 text-sm font-bold min-h-[46px] shadow-xs"
              >
                Simpan Deposit
              </button>
            </form>

            <div className="lg:col-span-2 bg-white/88 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-blue-200/60 bg-blue-50/55 text-xs font-semibold text-slate-500">
                      <th className="py-3 px-4">Waktu &amp; Kasir</th>
                      <th className="py-3 px-4">Pelanggan</th>
                      <th className="py-3 px-4">Keterangan</th>
                      <th className="py-3 px-4 text-right">Nominal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-100/70">
                    {state.depositTransactions.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-10 text-center text-slate-500 text-sm">
                          Belum ada mutasi deposit.
                        </td>
                      </tr>
                    ) : (
                      state.depositTransactions.map((tx) => (
                        <tr key={tx.id} className="hover:bg-blue-50/40 transition-colors">
                          <td className="py-3 px-4">
                            <p className="text-xs font-mono-num text-slate-700">
                              {formatDateTime(tx.createdAt)}
                            </p>
                            <p className="text-xs text-slate-500">{tx.cashierName}</p>
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-semibold text-slate-900">{tx.customerName}</p>
                            <p className="text-xs font-mono-num text-slate-500">
                              {tx.customerPhone}
                            </p>
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-600">
                            {tx.note}
                            {tx.paymentMethod ? ` (${tx.paymentMethod})` : ''}
                          </td>
                          <td
                            className={`py-3 px-4 text-right font-mono-num font-bold ${
                              tx.type === 'payment' ? 'text-red-600' : 'text-emerald-700'
                            }`}
                          >
                            {tx.type === 'payment' ? '-' : '+'}
                            {formatRupiah(tx.amount)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
