const { app, BrowserWindow, ipcMain, Menu, shell, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');

const DEFAULT_SERVER_URL = process.env.EZPOS_URL || 'https://ez-pos-blush.vercel.app';
const ALLOWED_HOST_SUFFIXES = ['ez-pos-blush.vercel.app', 'vercel.app', 'localhost', '127.0.0.1'];
const CONFIG_PATH = () => path.join(app.getPath('userData'), 'server-config.json');

function readServerUrl() {
  try {
    const raw = fs.readFileSync(CONFIG_PATH(), 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.url === 'string' && /^https?:\/\//i.test(parsed.url)) {
      return parsed.url.trim();
    }
  } catch {
    // Use default URL
  }
  return DEFAULT_SERVER_URL;
}

function isTrustedSender(senderFrame) {
  if (!senderFrame || !senderFrame.url) return false;
  if (senderFrame.url.startsWith('file://')) return true;
  try {
    const u = new URL(senderFrame.url);
    const host = u.hostname.toLowerCase();
    return (
      ALLOWED_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith('.' + suffix)) ||
      senderFrame.url.startsWith(readServerUrl())
    );
  } catch {
    return false;
  }
}

function isValidTargetHost(rawIp) {
  if (typeof rawIp !== 'string') return '';
  const cleaned = rawIp.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  if (!cleaned || cleaned.length > 253) return '';
  if (!/^[a-zA-Z0-9.:-]+$/.test(cleaned)) return '';
  return cleaned;
}

function isPrivateIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return false;
  if (parts[0] === 10) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  return false;
}

function formatSocketError(err, ip, port) {
  const code = err && err.code ? err.code : '';
  if (code === 'ECONNREFUSED') {
    return `Koneksi ditolak oleh ${ip}:${port}. Pastikan port 9100 printer aktif.`;
  }
  if (code === 'ETIMEDOUT') {
    return `Timeout — printer ${ip}:${port} tidak merespons.`;
  }
  if (code === 'EHOSTUNREACH' || code === 'ENETUNREACH') {
    return `IP ${ip} tidak terjangkau. Pastikan PC & printer berada di WiFi/LAN yang sama.`;
  }
  return (err && err.message) || `Gagal terhubung ke ${ip}:${port}.`;
}

function sendTcpRaw(ip, port, buffer, timeoutMs = 4500) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const socket = new net.Socket();
    socket.setTimeout(timeoutMs);

    socket.on('timeout', () => {
      socket.destroy();
      done({
        ok: false,
        message: `Timeout — printer ${ip}:${port} tidak merespons dalam ${Math.round(timeoutMs / 1000)} detik.`,
      });
    });

    socket.on('error', (err) => {
      socket.destroy();
      done({ ok: false, message: formatSocketError(err, ip, port) });
    });

    socket.connect(port, ip, () => {
      socket.write(buffer, (writeErr) => {
        if (writeErr) {
          socket.destroy();
          done({ ok: false, message: formatSocketError(writeErr, ip, port) });
          return;
        }
        socket.end();
        done({ ok: true, message: `Terkirim langsung ke ${ip}:${port}.` });
      });
    });
  });
}

function probePort(ip, port, timeoutMs = 320) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (open) => {
      if (done) return;
      done = true;
      resolve(open);
    };
    const socket = new net.Socket();
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => {
      socket.destroy();
      finish(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      finish(false);
    });
    socket.once('error', () => {
      socket.destroy();
      finish(false);
    });
    socket.connect(port, ip);
  });
}

async function scanLocalSubnet(port = 9100) {
  const interfaces = os.networkInterfaces();
  const candidates = [];

  for (const name of Object.keys(interfaces)) {
    const list = interfaces[name] || [];
    for (const info of list) {
      if (!info || info.family !== 'IPv4' || info.internal) continue;
      if (isPrivateIpv4(info.address)) {
        candidates.push({ name, address: info.address });
      }
    }
  }

  if (candidates.length === 0) {
    return {
      ok: false,
      printers: [],
      message: 'Tidak ada koneksi LAN/WiFi lokal terdeteksi di komputer ini.',
    };
  }

  const primary = candidates[0];
  const parts = primary.address.split('.');
  const prefix = `${parts[0]}.${parts[1]}.${parts[2]}`;
  const subnet = `${prefix}.0/24`;
  const printers = [];
  const batchSize = 32;

  for (let start = 1; start <= 254; start += batchSize) {
    const end = Math.min(254, start + batchSize - 1);
    const jobs = [];
    for (let i = start; i <= end; i++) {
      const ip = `${prefix}.${i}`;
      if (ip === primary.address) continue;
      jobs.push(
        probePort(ip, port, 320).then((open) => {
          if (open) {
            printers.push({ ip, port, source: 'LAN Port 9100' });
          }
        })
      );
    }
    await Promise.all(jobs);
  }

  printers.sort((a, b) => {
    const na = Number(a.ip.split('.')[3] || 0);
    const nb = Number(b.ip.split('.')[3] || 0);
    return na - nb;
  });

  return {
    ok: true,
    subnet,
    printers,
  };
}

function registerIpc() {
  ipcMain.handle('ezpos:printTcp', async (event, payload) => {
    if (!isTrustedSender(event.senderFrame)) {
      return { ok: false, message: 'Akses cetak ditolak untuk origin tidak dikenal.' };
    }
    const ip = isValidTargetHost(payload && payload.ip);
    const port = Math.max(1, Math.min(65535, Math.round(Number(payload && payload.port) || 9100)));
    const b64 = payload && typeof payload.dataBase64 === 'string' ? payload.dataBase64 : '';
    if (!ip) {
      return { ok: false, message: 'Alamat IP printer tidak valid.' };
    }
    if (!b64) {
      return { ok: false, message: 'Data cetak kosong.' };
    }
    let buffer;
    try {
      buffer = Buffer.from(b64, 'base64');
    } catch {
      return { ok: false, message: 'Format data cetak tidak valid.' };
    }
    return sendTcpRaw(ip, port, buffer, 5000);
  });

  ipcMain.handle('ezpos:scanLan', async (event, payload) => {
    if (!isTrustedSender(event.senderFrame)) {
      return { ok: false, printers: [], message: 'Akses pemindaian ditolak.' };
    }
    const port = Math.max(1, Math.min(65535, Math.round(Number(payload && payload.port) || 9100)));
    return scanLocalSubnet(port);
  });
}

function createMainWindow() {
  const iconPath = path.join(__dirname, 'assets', 'icon.png');
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 600,
    title: 'EZ POS',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    backgroundColor: '#1d5bd6',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  Menu.setApplicationMenu(null);

  const serverUrl = readServerUrl();
  const bundledIndex = path.join(__dirname, 'web', 'index.html');

  // Allow OAuth popups (Firebase Google Sign-In) & dual display popups to stay in app windows
  win.webContents.setWindowOpenHandler(({ url }) => {
    const isAuthOrInternal =
      url.startsWith(serverUrl) ||
      url.includes('accounts.google.com') ||
      url.includes('firebaseapp.com') ||
      url.includes('googleapis.com');
    if (isAuthOrInternal) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
          },
        },
      };
    }
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  // Fallback to local offline screen if initial load fails
  win.webContents.on('did-fail-load', (_event, errorCode, _desc, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return;
    if (validatedURL && validatedURL.startsWith('file://')) return;
    if (fs.existsSync(bundledIndex)) {
      win.loadFile(bundledIndex).catch(() => {
        win.loadFile(path.join(__dirname, 'offline.html')).catch(() => {});
      });
      return;
    }
    win.loadFile(path.join(__dirname, 'offline.html'), {
      query: { url: serverUrl },
    }).catch(() => {});
  });

  win.webContents.on('before-input-event', (_event, input) => {
    if (input.type !== 'keyDown') return;
    if ((input.control || input.meta) && input.key.toLowerCase() === 'r') {
      win.reload();
    } else if (input.key === 'F11') {
      win.setFullScreen(!win.isFullScreen());
    }
  });

  win.loadURL(serverUrl).catch(() => {
    win.loadFile(path.join(__dirname, 'offline.html'), {
      query: { url: serverUrl },
    }).catch(() => {});
  });

  return win;
}

app.whenReady().then(() => {
  // Permit camera/USB/media requests for QR scanning and POS peripherals
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    const allowed = new Set(['media', 'clipboard-read', 'clipboard-sanitized-write', 'notifications']);
    callback(allowed.has(permission));
  });

  registerIpc();
  session.defaultSession.clearCache().catch(() => {}).finally(() => {
    createMainWindow();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
