import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  LogIn,
  LogOut,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import { usePOS } from '../context/POSContext';
import { AttendanceRecord, ShiftSession, User } from '../types/pos';
import {
  captureVideoFrameAsDataUrl,
  compressImageFileAsDataUrl,
  evaluateShiftLateness,
  getEffectiveShiftSessions,
  suggestClosestShiftSession,
} from '../utils/attendance';

interface AttendanceCaptureModalProps {
  open: boolean;
  mode: 'clock_in' | 'clock_out';
  user: User | null;
  initialNotes?: string;
  onClose: () => void;
  onComplete?: (record: AttendanceRecord) => void;
}

export const AttendanceCaptureModal: React.FC<AttendanceCaptureModalProps> = ({
  open,
  mode,
  user,
  initialNotes = '',
  onClose,
  onComplete,
}) => {
  const { state, clockInCashier, clockOutCashier, notify } = usePOS();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const shiftSessions = useMemo(
    () => getEffectiveShiftSessions(state.settings.shiftSessions),
    [state.settings.shiftSessions]
  );
  const activeSessions = useMemo(
    () => shiftSessions.filter((s) => s.active),
    [shiftSessions]
  );

  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [notes, setNotes] = useState(initialNotes);
  const [photoDataUrl, setPhotoDataUrl] = useState<string>('');
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string>('');
  const [nowDate, setNowDate] = useState(() => new Date());

  const requirePhoto = state.settings.requireAttendancePhoto !== false;

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  };

  const startCamera = async () => {
    stopCamera();
    setCameraError('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Browser atau perangkat ini belum mendukung akses kamera langsung.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setCameraReady(true);
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Izin kamera ditolak. Aktifkan izin kamera atau gunakan tombol upload foto.'
          : 'Kamera tidak ditemukan atau sedang dipakai aplikasi lain.';
      setCameraError(msg);
    }
  };

  useEffect(() => {
    if (!open) {
      stopCamera();
      return;
    }
    setNotes(initialNotes);
    setPhotoDataUrl('');
    const suggested = suggestClosestShiftSession(shiftSessions, new Date());
    setSelectedSessionId(suggested?.id || '');
    setNowDate(new Date());
    void startCamera();

    const timer = window.setInterval(() => setNowDate(new Date()), 1000);
    return () => {
      window.clearInterval(timer);
      stopCamera();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, user?.id]);

  if (!open || !user) return null;

  const selectedSession: ShiftSession | undefined =
    activeSessions.find((s) => s.id === selectedSessionId) || undefined;
  const latenessPreview =
    mode === 'clock_in' ? evaluateShiftLateness(selectedSession, nowDate) : null;

  const handleCaptureFromCamera = () => {
    if (!videoRef.current) return;
    const dataUrl = captureVideoFrameAsDataUrl(videoRef.current, true, 480, 0.72);
    if (!dataUrl) {
      notify('Gagal mengambil gambar dari kamera.', 'error');
      return;
    }
    setPhotoDataUrl(dataUrl);
    stopCamera();
  };

  const handleRetakePhoto = () => {
    setPhotoDataUrl('');
    void startCamera();
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressImageFileAsDataUrl(file, 480, 0.72);
      setPhotoDataUrl(compressed);
      stopCamera();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal memproses foto.', 'error');
    }
  };

  const canSubmitWithoutPhoto = !requirePhoto || Boolean(cameraError);
  const submitDisabled = !photoDataUrl && !canSubmitWithoutPhoto;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'clock_in' && requirePhoto && !photoDataUrl && !cameraError) {
      notify('Silakan ambil foto absensi terlebih dahulu.', 'error');
      return;
    }

    const result =
      mode === 'clock_in'
        ? clockInCashier(user.id, {
            notes: notes.trim() || undefined,
            shiftSessionId: selectedSessionId || undefined,
            photoDataUrl: photoDataUrl || undefined,
          })
        : clockOutCashier(user.id, {
            notes: notes.trim() || undefined,
            photoDataUrl: photoDataUrl || undefined,
          });

    if (result) {
      stopCamera();
      onComplete?.(result);
      onClose();
    }
  };

  const liveClockLabel = nowDate.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl bg-white/95 border border-white/85 ring-1 ring-blue-200/50 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-blue-200/50 bg-blue-50/40 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="text-base font-extrabold text-slate-900">
              {mode === 'clock_in' ? 'Absen Masuk & Foto Kasir' : 'Absen Pulang Kasir'}
            </h3>
            <p className="text-xs text-slate-500 truncate">
              {user.name} · <span className="font-mono-num font-bold text-[#1d5bd6]">{liveClockLabel}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-white/70"
            aria-label="Tutup modal absensi"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto pos-scroll p-5 space-y-4">
          {/* Camera / Photo Preview Area */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800">
                Foto Selfie Absensi{' '}
                {requirePhoto ? (
                  <span className="text-red-600">*</span>
                ) : (
                  <span className="text-slate-400 font-normal">(Opsional)</span>
                )}
              </span>
              {photoDataUrl && (
                <button
                  type="button"
                  onClick={handleRetakePhoto}
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#1d5bd6] hover:underline"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Foto Ulang</span>
                </button>
              )}
            </div>

            <div className="relative rounded-2xl overflow-hidden border border-white/85 ring-1 ring-blue-200/45 bg-slate-900 aspect-[4/3] flex items-center justify-center">
              {photoDataUrl ? (
                <img
                  src={photoDataUrl}
                  alt={`Foto absen ${user.name}`}
                  className="w-full h-full object-cover"
                />
              ) : cameraError ? (
                <div className="p-5 text-center space-y-3 text-white">
                  <Camera className="w-9 h-9 text-slate-400 mx-auto" />
                  <p className="text-xs text-slate-300 max-w-xs mx-auto leading-relaxed">
                    {cameraError}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] text-white px-3.5 py-2 text-xs font-bold"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Ambil / Pilih Foto</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void startCamera()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white px-3 py-2 text-xs font-bold"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Coba Kamera Lagi</span>
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    autoPlay
                    className="w-full h-full object-cover scale-x-[-1]"
                  />
                  {!cameraReady && (
                    <div className="absolute inset-0 flex items-center justify-center bg-slate-900/80 text-white text-xs font-semibold">
                      Mengaktifkan kamera...
                    </div>
                  )}
                </>
              )}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="user"
              onChange={handleUploadFile}
              className="hidden"
            />

            {!photoDataUrl && !cameraError && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!cameraReady}
                  onClick={handleCaptureFromCamera}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-[#1d5bd6] hover:bg-[#1749b0] disabled:opacity-50 text-white px-4 py-2.5 text-xs font-bold min-h-[42px]"
                >
                  <Camera className="w-4 h-4" />
                  <span>Ambil Foto Sekarang</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/85 ring-1 ring-blue-200/45 bg-white/75 hover:bg-white hover:border-[#1d5bd6] px-3 py-2.5 text-xs font-bold text-slate-700 min-h-[42px]"
                  title="Pilih foto dari galeri / kamera HP"
                >
                  <Upload className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {/* Shift Session Selector (for Clock In) */}
          {mode === 'clock_in' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-slate-800">Pilih Sesi Shift</label>
                {latenessPreview && selectedSession && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold ${
                      latenessPreview.isLate
                        ? 'bg-red-50 border border-red-200 text-red-700'
                        : 'bg-emerald-50 border border-emerald-200 text-emerald-700'
                    }`}
                  >
                    {latenessPreview.isLate ? (
                      <AlertTriangle className="w-3 h-3" />
                    ) : (
                      <CheckCircle2 className="w-3 h-3" />
                    )}
                    <span>{latenessPreview.earlyOrRemainingLabel}</span>
                  </span>
                )}
              </div>

              {activeSessions.length === 0 ? (
                <div className="rounded-xl border border-blue-200/60 bg-blue-50/40 px-3 py-2.5 text-xs text-slate-600">
                  Belum ada jadwal sesi shift aktif. Anda tetap bisa absen masuk atau atur sesi
                  shift di Back Office &rarr; Absensi Kasir.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {activeSessions.map((ses) => {
                    const isSelected = selectedSessionId === ses.id;
                    const evalSes = evaluateShiftLateness(ses, nowDate);
                    return (
                      <button
                        key={ses.id}
                        type="button"
                        onClick={() => setSelectedSessionId(ses.id)}
                        className={`rounded-xl border p-3 text-left transition-colors ${
                          isSelected
                            ? 'border-[#1d5bd6] bg-blue-50 ring-2 ring-[#1d5bd6]/25'
                            : 'border-blue-200/60 bg-white hover:bg-blue-50/40 hover:border-[#1d5bd6]/60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-xs font-extrabold text-slate-900 truncate">
                            {ses.name}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                              evalSes.isLate
                                ? 'bg-red-100 text-red-700'
                                : 'bg-emerald-100 text-emerald-700'
                            }`}
                          >
                            {evalSes.isLate ? `Telat ${evalSes.lateMinutes}m` : 'Tepat'}
                          </span>
                        </div>
                        <p className="text-[11px] font-mono-num text-slate-600 mt-1 flex items-center gap-1">
                          <Clock className="w-3 h-3 text-slate-400" />
                          <span>
                            {ses.startTime} – {ses.endTime} · Tol. {ses.graceMinutes} mnt
                          </span>
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Optional Note */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Catatan Absensi (Opsional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Misal: Tukar jadwal / keterangan izin..."
              className="w-full rounded-xl border border-blue-200/75 bg-white/75 focus:bg-white px-3 py-2 text-xs focus:border-[#1d5bd6] focus:outline-none min-h-[40px]"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-blue-200/50">
            <button
              type="button"
              onClick={() => {
                stopCamera();
                onClose();
              }}
              className="rounded-xl border border-blue-200/75 bg-white/75 hover:bg-white px-4 py-2.5 text-xs font-bold text-slate-700 min-h-[42px]"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitDisabled}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-bold text-white transition-colors min-h-[42px] disabled:opacity-45 disabled:cursor-not-allowed ${
                mode === 'clock_in'
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : 'bg-slate-900 hover:bg-slate-800'
              }`}
            >
              {mode === 'clock_in' ? (
                <>
                  <LogIn className="w-4 h-4" />
                  <span>Simpan Absen Masuk</span>
                </>
              ) : (
                <>
                  <LogOut className="w-4 h-4" />
                  <span>Simpan Absen Pulang</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
