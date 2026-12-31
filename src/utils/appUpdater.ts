import { getNativeAppVersion, getNativePlatform, isNativeApp } from './nativePrint';
import { APP_VERSION } from './version';

export const GITHUB_RELEASES_API =
  'https://api.github.com/repos/darkknight404-error/EZ-POS/releases/latest';
export const GITHUB_RELEASES_PAGE =
  'https://github.com/darkknight404-error/EZ-POS/releases/latest';

export interface WebUpdateInfo {
  kind: 'web';
  currentVersion: string;
  latestVersion: string;
  builtAt?: string;
}

export interface NativeUpdateInfo {
  kind: 'native';
  platform: 'windows' | 'android';
  currentVersion: string;
  latestVersion: string;
  downloadUrl: string;
  releaseUrl: string;
}

export type AppUpdateInfo = WebUpdateInfo | NativeUpdateInfo;

function parseSemverParts(raw: string): number[] {
  const clean = (raw || '').trim().replace(/^v/i, '').split('-')[0];
  return clean
    .split('.')
    .map((p) => {
      const n = parseInt(p, 10);
      return Number.isFinite(n) && n >= 0 ? n : 0;
    });
}

export function isVersionNewer(candidate: string, current: string): boolean {
  const a = parseSemverParts(candidate);
  const b = parseSemverParts(current);
  const len = Math.max(a.length, b.length, 3);
  for (let i = 0; i < len; i++) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    if (va > vb) return true;
    if (va < vb) return false;
  }
  return false;
}

function isSafeHttpsUrl(raw?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export async function checkWebUpdate(): Promise<WebUpdateInfo | null> {
  if (typeof window === 'undefined') return null;
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? window.setTimeout(() => ctrl.abort(), 5000) : null;
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, {
      cache: 'no-store',
      signal: ctrl?.signal,
    });
    const ct = res.headers.get('content-type') || '';
    if (!res.ok || !ct.includes('application/json')) {
      return null;
    }
    const data = (await res.json().catch(() => null)) as {
      version?: string;
      builtAt?: string;
    } | null;
    const latest = typeof data?.version === 'string' ? data.version.trim() : '';
    if (!latest || !isVersionNewer(latest, APP_VERSION)) {
      return null;
    }
    return {
      kind: 'web',
      currentVersion: APP_VERSION,
      latestVersion: latest,
      builtAt: data?.builtAt,
    };
  } catch {
    return null;
  } finally {
    if (timer) window.clearTimeout(timer);
  }
}

export async function checkNativeInstallerUpdate(): Promise<NativeUpdateInfo | null> {
  if (!isNativeApp()) return null;
  const platform = getNativePlatform();
  const localVersion = getNativeAppVersion();
  if (!platform || !localVersion) return null;

  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? window.setTimeout(() => ctrl.abort(), 6500) : null;
  try {
    const res = await fetch(GITHUB_RELEASES_API, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
      signal: ctrl?.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as {
      tag_name?: string;
      html_url?: string;
      assets?: Array<{ name?: string; browser_download_url?: string }>;
    } | null;
    const tag = typeof data?.tag_name === 'string' ? data.tag_name.trim() : '';
    const latest = tag.replace(/^v/i, '');
    if (!latest || !isVersionNewer(latest, localVersion)) {
      return null;
    }
    const ext = platform === 'windows' ? '.msi' : '.apk';
    const matchingAsset = (data?.assets || []).find(
      (a) => typeof a?.name === 'string' && a.name.toLowerCase().endsWith(ext)
    );
    const releaseUrl = isSafeHttpsUrl(data?.html_url) || GITHUB_RELEASES_PAGE;
    const downloadUrl = isSafeHttpsUrl(matchingAsset?.browser_download_url) || releaseUrl;

    return {
      kind: 'native',
      platform,
      currentVersion: localVersion,
      latestVersion: latest,
      downloadUrl,
      releaseUrl,
    };
  } catch {
    return null;
  } finally {
    if (timer) window.clearTimeout(timer);
  }
}

export async function applyWebUpdate(): Promise<void> {
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        regs.map(async (reg) => {
          try {
            await reg.update();
          } catch {
            // ignore update error
          }
          if (reg.waiting) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          }
        })
      );
    }
  } catch {
    // ignore SW errors
  }

  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {
    // ignore cache deletion errors
  }

  const url = new URL(window.location.href);
  url.searchParams.set('v', String(Date.now()));
  window.location.replace(url.toString());
}

export function triggerManualUpdateCheck(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('ezpos:check-update'));
}
