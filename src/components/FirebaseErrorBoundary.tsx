import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class FirebaseErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Terjadi kendala saat menghubungkan ke cloud.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('Application ErrorBoundary caught:', error);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isQuota =
      this.state.message.includes('Quota exceeded') ||
      this.state.message.includes('Free daily');

    return (
      <div className="min-h-dvh w-full flex items-center justify-center bg-[#e9f1fc] p-4">
        <div className="w-full max-w-md rounded-2xl bg-white border border-blue-200/70 shadow-xl p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-base font-extrabold text-slate-900">
              {isQuota ? 'Batas Kuota Harian Cloud Tercapai' : 'Terjadi Gangguan Koneksi'}
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              {isQuota
                ? 'Kuota harian penyimpanan Google Firebase sudah penuh dan akan direset otomatis besok.'
                : 'Muat ulang halaman untuk mencoba menghubungkan kembali aplikasi.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-5 py-2.5 text-xs font-bold shadow-xs transition min-h-[42px]"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Muat Ulang</span>
          </button>
        </div>
      </div>
    );
  }
}
