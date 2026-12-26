import { INITIAL_SHIFT_SESSIONS } from '../data/initialData';
import { ShiftSession } from '../types/pos';

export function getEffectiveShiftSessions(sessions?: ShiftSession[]): ShiftSession[] {
  if (Array.isArray(sessions)) {
    return sessions;
  }
  return INITIAL_SHIFT_SESSIONS;
}

export function parseTimeToMinutes(hhmm: string): number {
  const [hStr, mStr] = (hhmm || '').split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return 8 * 60;
  return Math.max(0, Math.min(23, h)) * 60 + Math.max(0, Math.min(59, m));
}

export interface LatenessEvaluation {
  isLate: boolean;
  lateMinutes: number;
  earlyOrRemainingLabel: string;
}

export function evaluateShiftLateness(
  session: ShiftSession | undefined,
  nowDate = new Date()
): LatenessEvaluation {
  if (!session) {
    return {
      isLate: false,
      lateMinutes: 0,
      earlyOrRemainingLabel: 'Tanpa jadwal shift',
    };
  }

  const startMinutes = parseTimeToMinutes(session.startTime);
  const endMinutes = parseTimeToMinutes(session.endTime);
  const grace = Math.max(0, Number(session.graceMinutes) || 0);

  const scheduledStart = new Date(nowDate);
  scheduledStart.setSeconds(0, 0);
  scheduledStart.setHours(Math.floor(startMinutes / 60), startMinutes % 60, 0, 0);

  // If overnight shift (e.g. 22:00 - 06:00) and current time is after midnight before endMinutes
  const nowMinutes = nowDate.getHours() * 60 + nowDate.getMinutes();
  if (endMinutes < startMinutes && nowMinutes <= endMinutes + 120) {
    scheduledStart.setDate(scheduledStart.getDate() - 1);
  }

  const deadlineMs = scheduledStart.getTime() + grace * 60000;
  const nowMs = nowDate.getTime();

  if (nowMs > deadlineMs) {
    const lateMinutes = Math.max(1, Math.floor((nowMs - scheduledStart.getTime()) / 60000));
    return {
      isLate: true,
      lateMinutes,
      earlyOrRemainingLabel: `Terlambat ${lateMinutes} menit`,
    };
  }

  if (nowMs > scheduledStart.getTime()) {
    const withinGrace = Math.max(0, Math.floor((nowMs - scheduledStart.getTime()) / 60000));
    return {
      isLate: false,
      lateMinutes: 0,
      earlyOrRemainingLabel:
        withinGrace === 0 ? 'Tepat waktu' : `Dalam toleransi (+${withinGrace} mnt)`,
    };
  }

  return {
    isLate: false,
    lateMinutes: 0,
    earlyOrRemainingLabel: 'Tepat waktu',
  };
}

export function suggestClosestShiftSession(
  sessions: ShiftSession[],
  nowDate = new Date()
): ShiftSession | undefined {
  const active = sessions.filter((s) => s.active);
  if (active.length === 0) return undefined;

  const nowMinutes = nowDate.getHours() * 60 + nowDate.getMinutes();

  // Prefer a session currently in progress (within start - 60m to end)
  const inWindow = active.find((s) => {
    const start = parseTimeToMinutes(s.startTime);
    const end = parseTimeToMinutes(s.endTime);
    if (end >= start) {
      return nowMinutes >= start - 60 && nowMinutes <= end;
    }
    return nowMinutes >= start - 60 || nowMinutes <= end;
  });
  if (inWindow) return inWindow;

  // Otherwise pick closest startTime
  let best = active[0];
  let bestDiff = Infinity;
  for (const s of active) {
    const start = parseTimeToMinutes(s.startTime);
    const rawDiff = Math.abs(nowMinutes - start);
    const circularDiff = Math.min(rawDiff, 1440 - rawDiff);
    if (circularDiff < bestDiff) {
      bestDiff = circularDiff;
      best = s;
    }
  }
  return best;
}

export function captureVideoFrameAsDataUrl(
  videoEl: HTMLVideoElement,
  mirrorHorizontal = true,
  maxDim = 480,
  quality = 0.72
): string {
  const vw = videoEl.videoWidth || 640;
  const vh = videoEl.videoHeight || 480;
  const scale = Math.min(1, maxDim / Math.max(vw, vh));
  const w = Math.max(1, Math.round(vw * scale));
  const h = Math.max(1, Math.round(vh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  if (mirrorHorizontal) {
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(videoEl, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', quality);
}

export function compressImageFileAsDataUrl(
  file: File,
  maxDim = 480,
  quality = 0.72
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file foto.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format gambar tidak valid.'));
      img.onload = () => {
        const iw = img.naturalWidth || img.width || 480;
        const ih = img.naturalHeight || img.height || 480;
        const scale = Math.min(1, maxDim / Math.max(iw, ih));
        const w = Math.max(1, Math.round(iw * scale));
        const h = Math.max(1, Math.round(ih * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas tidak tersedia.'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}
