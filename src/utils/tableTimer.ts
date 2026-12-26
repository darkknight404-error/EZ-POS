import { TableTimer } from '../types/pos';

export interface TableTimerMetrics {
  mode: TableTimer['mode'];
  elapsedMs: number;
  remainingMs: number;
  displayClock: string;
  isExpired: boolean;
  isWarning: boolean;
  statusLabel: string;
  durationLabel: string;
  billableMinutes: number;
  estimatedCharge: number;
}

export function formatTimerClock(totalMs: number): string {
  const safeSecs = Math.max(0, Math.floor(totalMs / 1000));
  const hrs = Math.floor(safeSecs / 3600);
  const mins = Math.floor((safeSecs % 3600) / 60);
  const secs = safeSecs % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
}

export function formatDurationBadge(minutes: number): string {
  const safeMins = Math.max(0, Math.round(minutes));
  if (safeMins < 60) return `${safeMins} mnt`;
  const hrs = Math.floor(safeMins / 60);
  const rem = safeMins % 60;
  return rem === 0 ? `${hrs} Jam` : `${hrs}j ${rem}m`;
}

export function getTableTimerMetrics(timer: TableTimer, nowMs: number): TableTimerMetrics {
  const startedMs = new Date(timer.startedAt).getTime();
  const elapsedMs = Number.isFinite(startedMs) ? Math.max(0, nowMs - startedMs) : 0;
  const rate = Math.max(0, timer.hourlyRate || 0);

  if (timer.mode === 'stopwatch') {
    const billableMinutes = Math.max(1, Math.ceil(elapsedMs / 60000));
    const estimatedCharge =
      rate > 0 ? Math.round(((billableMinutes / 60) * rate) / 100) * 100 : 0;
    return {
      mode: 'stopwatch',
      elapsedMs,
      remainingMs: 0,
      displayClock: formatTimerClock(elapsedMs),
      isExpired: false,
      isWarning: false,
      statusLabel: 'Open Time',
      durationLabel: 'Stopwatch',
      billableMinutes,
      estimatedCharge,
    };
  }

  const totalMs = Math.max(60000, timer.durationMinutes * 60000);
  const remainingMs = totalMs - elapsedMs;
  const isExpired = remainingMs <= 0;
  const isWarning = !isExpired && remainingMs <= 10 * 60000;
  const displayClock = isExpired
    ? `+${formatTimerClock(Math.abs(remainingMs))}`
    : formatTimerClock(remainingMs);
  const billableMinutes = Math.max(timer.durationMinutes, Math.ceil(elapsedMs / 60000));
  const estimatedCharge =
    rate > 0 ? Math.round(((billableMinutes / 60) * rate) / 100) * 100 : 0;

  return {
    mode: 'countdown',
    elapsedMs,
    remainingMs,
    displayClock,
    isExpired,
    isWarning,
    statusLabel: isExpired ? 'Waktu Habis' : isWarning ? 'Hampir Habis' : 'Berjalan',
    durationLabel: formatDurationBadge(timer.durationMinutes),
    billableMinutes,
    estimatedCharge,
  };
}
