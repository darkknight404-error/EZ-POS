import React, { useState } from 'react';
import { Plus, Trash2, Wallet } from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { ExpenseCategory } from '../types/pos';
import { formatDateTime, formatRupiah } from '../utils/format';

const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'Bahan Baku',
  'Operasional',
  'Utilitas',
  'Gaji & Kasbon',
  'Lainnya',
];

export const ExpensesView: React.FC = () => {
  const { state, addExpense, deleteExpense } = usePOS();
  const [category, setCategory] = useState<ExpenseCategory>('Operasional');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState('coa_kas_laci');

  const kasBankAccounts = state.coa.filter((c) => c.type === 'Kas' || c.type === 'Bank');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amount.replace(/\D/g, '')) || 0;
    if (!description.trim() || num <= 0) return;
    addExpense({ category, description, amount: num, accountId });
    setDescription('');
    setAmount('');
  };

  const totalExpenses = state.expenses.reduce((s, e) => s + e.amount, 0);

  return (
    <div className="flex-1 h-full overflow-y-auto pos-scroll bg-transparent p-4 sm:p-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Pengeluaran Kas Operasional</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Pengeluaran dari Kas Laci otomatis mengurangi estimasi uang laci shift berjalan.
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-slate-500">Total Pengeluaran Tercatat</p>
          <p className="text-lg font-extrabold font-mono-num text-red-600">
            {formatRupiah(totalExpenses)}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Form */}
        <form
          onSubmit={handleSubmit}
          className="bg-white/88 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm p-5 space-y-3.5 h-fit"
        >
          <div className="flex items-center gap-2">
            <Wallet className="w-5 h-5 text-[#1d5bd6]" />
            <h3 className="text-base font-bold text-slate-900">Catat Pengeluaran Baru</h3>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Kategori</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
              className="w-full rounded-xl border border-blue-200/70 bg-white/75 px-3 py-2.5 text-sm font-medium"
            >
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Sumber Dana</label>
            <select
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className="w-full rounded-xl border border-blue-200/70 bg-white/75 px-3 py-2.5 text-sm font-medium"
            >
              {kasBankAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Nominal (Rp)</label>
            <input
              type="number"
              min="1"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="50000"
              className="w-full rounded-xl border border-blue-200/70 bg-white/75 px-3.5 py-2.5 text-sm font-mono-num font-bold"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Keterangan</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Misal: Beli gas LPG, plastik kemasan..."
              className="w-full rounded-xl border border-blue-200/70 bg-white/75 px-3.5 py-2.5 text-sm"
              required
            />
          </div>

          <button
            type="submit"
            className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#1d5bd6] to-[#1549b8] hover:from-[#1749b0] hover:to-[#113ea3] text-white py-3 text-sm font-bold min-h-[46px] shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Simpan Pengeluaran</span>
          </button>
        </form>

        {/* Expense Table */}
        <div className="lg:col-span-2 bg-white/88 rounded-2xl border border-white/90 ring-1 ring-blue-200/45 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-blue-200/60 bg-blue-50/55 text-xs font-semibold text-slate-500">
                  <th className="py-3 px-4">Waktu &amp; Kasir</th>
                  <th className="py-3 px-4">Kategori &amp; Keterangan</th>
                  <th className="py-3 px-4">Sumber Dana</th>
                  <th className="py-3 px-4 text-right">Nominal</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-100/70">
                {state.expenses.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-500 text-sm">
                      Belum ada pengeluaran tercatat.
                    </td>
                  </tr>
                ) : (
                  state.expenses.map((ex) => (
                    <tr key={ex.id} className="hover:bg-blue-50/40 transition-colors">
                      <td className="py-3 px-4">
                        <p className="text-xs font-mono-num text-slate-700">
                          {formatDateTime(ex.createdAt)}
                        </p>
                        <p className="text-xs text-slate-500">{ex.cashierName}</p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900">{ex.description}</p>
                        <p className="text-xs text-slate-500">{ex.category}</p>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">{ex.accountName}</td>
                      <td className="py-3 px-4 text-right font-mono-num font-bold text-red-600">
                        {formatRupiah(ex.amount)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => deleteExpense(ex.id)}
                          className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                          title="Hapus"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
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
  );
};
