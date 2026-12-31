import { getNativePlatformLabel, isNativeApp, scanLanNative } from './nativePrint';

export interface DiscoveredPrinterHost {
  ip: string;
  port: number;
  label: string;
}

export async function discoverNetworkPrinters(options?: {
  existingIps?: Array<{ ip: string; port?: number; label?: string }>;
}): Promise<{
  ok: boolean;
  printers: DiscoveredPrinterHost[];
  message: string;
}> {
  const found = new Map<string, DiscoveredPrinterHost>();

  if (options?.existingIps) {
    for (const item of options.existingIps) {
      const cleanIp = (item.ip || '').trim();
      if (!cleanIp) continue;
      const port = item.port || 9100;
      found.set(`${cleanIp}:${port}`, {
        ip: cleanIp,
        port,
        label: item.label ? `${cleanIp}:${port} (${item.label})` : `${cleanIp}:${port}`,
      });
    }
  }

  if (isNativeApp()) {
    const nativeScan = await scanLanNative(9100);
    const platLabel = getNativePlatformLabel() || 'Aplikasi';
    if (nativeScan.printers && Array.isArray(nativeScan.printers)) {
      for (const p of nativeScan.printers) {
        if (!p?.ip) continue;
        const port = p.port || 9100;
        found.set(`${p.ip}:${port}`, {
          ip: p.ip,
          port,
          label: p.source ? `${p.ip}:${port} (${p.source})` : `${p.ip}:${port}`,
        });
      }
    }
    const list = Array.from(found.values());
    return {
      ok: nativeScan.ok || list.length > 0,
      printers: list,
      message:
        list.length > 0
          ? `Ditemukan ${list.length} printer di jaringan lokal${nativeScan.subnet ? ` (${nativeScan.subnet})` : ''} via ${platLabel}.`
          : nativeScan.message ||
            `Pemindaian ${platLabel} selesai${nativeScan.subnet ? ` (${nativeScan.subnet})` : ''}. Tidak ada printer port 9100 terdeteksi; pastikan printer menyala dan satu WiFi/LAN lalu ketik IP manual.`,
    };
  }

  try {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 6500) : null;
    const res = await fetch('/api/printers/scan', {
      signal: ctrl?.signal,
    });
    if (timer) clearTimeout(timer);
    const contentType = res.headers.get('content-type') || '';
    if (res.ok && contentType.includes('application/json')) {
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        printers?: Array<{ ip: string; port: number; source?: string }>;
        subnet?: string;
      } | null;
      if (data?.printers && Array.isArray(data.printers)) {
        for (const p of data.printers) {
          if (!p?.ip) continue;
          const port = p.port || 9100;
          found.set(`${p.ip}:${port}`, {
            ip: p.ip,
            port,
            label: p.source ? `${p.ip}:${port} (${p.source})` : `${p.ip}:${port}`,
          });
        }
      }
      const list = Array.from(found.values());
      return {
        ok: true,
        printers: list,
        message:
          list.length > 0
            ? `Ditemukan ${list.length} alamat IP printer di jaringan lokal${data?.subnet ? ` (${data.subnet})` : ''}.`
            : `Pemindaian selesai${data?.subnet ? ` pada ${data.subnet}` : ''}. Tidak ada printer port 9100 aktif terdeteksi; silakan ketik IP printer secara manual.`,
      };
    }
  } catch {
    // Fallback when running without backend LAN scan access
  }

  const fallbackList = Array.from(found.values());
  return {
    ok: fallbackList.length > 0,
    printers: fallbackList,
    message:
      fallbackList.length > 0
        ? `Menampilkan ${fallbackList.length} IP printer tersimpan. Browser web tidak bisa memindai jaringan lokal otomatis; Anda bisa langsung ketik IP printer lalu Simpan.`
        : 'Browser web/cloud tidak dapat memindai LAN otomatis. Langsung ketik IP printer dari struk self-test (contoh: 192.168.1.100) lalu klik Simpan.',
  };
}
