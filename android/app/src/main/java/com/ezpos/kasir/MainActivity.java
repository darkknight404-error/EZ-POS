package com.ezpos.kasir;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.AlertDialog;
import android.app.Dialog;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Message;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.util.Base64;
import android.view.ViewGroup;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.Socket;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

public class MainActivity extends AppCompatActivity {

    private static final String DEFAULT_SERVER_URL = BuildConfig.START_URL;
    private static final String PREFS_NAME = "ezpos_native_prefs";
    private static final String KEY_LAST_VERSION_CODE = "last_version_code";
    private static final String KEY_PERMISSIONS_PROMPTED = "permissions_prompted_v1";
    private static final int REQ_CAMERA = 1001;
    private static final int REQ_STARTUP_PERMISSIONS = 1002;
    private static final Pattern HOST_PATTERN = Pattern.compile("^[a-zA-Z0-9.:-]+$");

    private WebView webView;
    private WebView printWebView;
    private ExecutorService ioExecutor;
    private boolean needsSwCacheReset = false;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        ioExecutor = Executors.newCachedThreadPool();

        FrameLayout root = new FrameLayout(this);
        root.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        webView = new WebView(this);
        webView.setLayoutParams(new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));
        root.addView(webView);
        setContentView(root);

        int currentVersionCode = getCurrentVersionCode();
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        int lastVersionCode = prefs.getInt(KEY_LAST_VERSION_CODE, -1);
        if (lastVersionCode != currentVersionCode) {
            needsSwCacheReset = true;
            webView.clearCache(true);
            prefs.edit().putInt(KEY_LAST_VERSION_CODE, currentVersionCode).apply();
        }

        configureWebView(webView, true);

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (webView != null && webView.canGoBack()) {
                    webView.goBack();
                } else {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                }
            }
        });

        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-cache, no-store, must-revalidate");
        headers.put("Pragma", "no-cache");
        webView.loadUrl(DEFAULT_SERVER_URL, headers);

        promptStartupPermissionsIfNeeded(prefs);
    }

    private List<String> getMissingStartupPermissions() {
        List<String> needed = new ArrayList<>();
        String[] base = new String[]{
                Manifest.permission.CAMERA,
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION
        };
        for (String perm : base) {
            if (ContextCompat.checkSelfPermission(this, perm) != PackageManager.PERMISSION_GRANTED) {
                needed.add(perm);
            }
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_CONNECT)
                    != PackageManager.PERMISSION_GRANTED) {
                needed.add(Manifest.permission.BLUETOOTH_CONNECT);
            }
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_SCAN)
                    != PackageManager.PERMISSION_GRANTED) {
                needed.add(Manifest.permission.BLUETOOTH_SCAN);
            }
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                needed.add(Manifest.permission.POST_NOTIFICATIONS);
            }
        }
        return needed;
    }

    private void promptStartupPermissionsIfNeeded(SharedPreferences prefs) {
        if (prefs.getBoolean(KEY_PERMISSIONS_PROMPTED, false)) {
            return;
        }
        List<String> missing = getMissingStartupPermissions();
        if (missing.isEmpty()) {
            prefs.edit().putBoolean(KEY_PERMISSIONS_PROMPTED, true).apply();
            return;
        }
        final String[] permArray = missing.toArray(new String[0]);
        final String appLabel = "bo".equals(BuildConfig.APP_FLAVOR) ? "EZ POS Owner" : "EZ POS";
        webView.postDelayed(() -> {
            if (isFinishing() || isDestroyed()) return;
            new AlertDialog.Builder(this)
                    .setTitle("Izin Perangkat " + appLabel)
                    .setMessage("Agar semua fitur berjalan lancar, izinkan akses berikut:\n\n"
                            + "• Kamera — scan QR/barcode & foto absensi\n"
                            + "• Lokasi & Bluetooth — deteksi printer thermal & scanner\n"
                            + "• Notifikasi — info pesanan & update aplikasi")
                    .setCancelable(false)
                    .setPositiveButton("Izinkan Sekarang", (dialog, which) -> {
                        prefs.edit().putBoolean(KEY_PERMISSIONS_PROMPTED, true).apply();
                        ActivityCompat.requestPermissions(this, permArray, REQ_STARTUP_PERMISSIONS);
                    })
                    .setNegativeButton("Nanti Saja", (dialog, which) ->
                            prefs.edit().putBoolean(KEY_PERMISSIONS_PROMPTED, true).apply())
                    .show();
        }, 650);
    }

    private int getCurrentVersionCode() {
        try {
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.P) {
                return (int) getPackageManager().getPackageInfo(getPackageName(), 0).getLongVersionCode();
            }
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
        } catch (Exception ignored) {
            return 0;
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebView(WebView target, boolean isPrimary) {
        WebSettings settings = target.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setSupportMultipleWindows(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);

        String ua = settings.getUserAgentString();
        if (ua != null) {
            settings.setUserAgentString(ua.replace("; wv", ""));
        }

        if (isPrimary) {
            target.addJavascriptInterface(new EzPosAndroidBridge(), "EzPosAndroidBridge");
        }

        target.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri == null) return false;
                String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.ROOT) : "";
                if ("http".equals(scheme) || "https".equals(scheme)) {
                    String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.ROOT) : "";
                    boolean stayInside = isTrustedHost(host)
                            || host.contains("accounts.google.com")
                            || host.contains("firebaseapp.com")
                            || host.contains("googleapis.com")
                            || host.contains("gstatic.com");
                    if (stayInside) {
                        return false;
                    }
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    return true;
                } catch (Exception ignored) {
                    return false;
                }
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (!isPrimary || !needsSwCacheReset || !isTrustedUrl(url)) return;
                needsSwCacheReset = false;
                String cleanupJs = "(async function(){"
                        + "try{"
                        + "if('serviceWorker' in navigator){"
                        + "const regs=await navigator.serviceWorker.getRegistrations();"
                        + "await Promise.all(regs.map(r=>r.unregister()));"
                        + "}"
                        + "if('caches' in window){"
                        + "const keys=await caches.keys();"
                        + "await Promise.all(keys.map(k=>caches.delete(k)));"
                        + "}"
                        + "const u=new URL(location.href);"
                        + "if(!u.searchParams.has('refreshed')){"
                        + "u.searchParams.set('refreshed',Date.now());"
                        + "location.replace(u.toString());"
                        + "}"
                        + "}catch(e){}"
                        + "})();";
                view.evaluateJavascript(cleanupJs, null);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (!isPrimary || !request.isForMainFrame()) return;
                String html = "<!doctype html><html lang='id'><head><meta charset='utf-8'>"
                        + "<meta name='viewport' content='width=device-width,initial-scale=1'>"
                        + "<style>body{margin:0;min-height:100vh;display:flex;align-items:center;"
                        + "justify-content:center;font-family:sans-serif;background:#1d5bd6;padding:20px}"
                        + ".card{background:#fff;border-radius:18px;padding:28px;max-width:360px;"
                        + "width:100%;text-align:center}h2{margin:0 0 8px;color:#0f172a}"
                        + "p{margin:0 0 20px;color:#475569;font-size:14px}"
                        + "button{background:#1d5bd6;color:#fff;border:0;border-radius:12px;"
                        + "padding:12px 24px;font-weight:700;font-size:14px;width:100%}</style></head>"
                        + "<body><div class='card'><h2>Tidak Ada Koneksi</h2>"
                        + "<p>Pastikan internet aktif untuk memuat EZ POS.</p>"
                        + "<button onclick=\"location.href='" + DEFAULT_SERVER_URL + "'\">Coba Lagi</button>"
                        + "</div></body></html>";
                view.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
            }
        });

        target.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> {
                    if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.CAMERA)
                            != PackageManager.PERMISSION_GRANTED) {
                        ActivityCompat.requestPermissions(
                                MainActivity.this,
                                new String[]{Manifest.permission.CAMERA},
                                REQ_CAMERA
                        );
                    }
                    request.grant(request.getResources());
                });
            }

            @Override
            public void onGeolocationPermissionsShowPrompt(final String origin, final GeolocationPermissions.Callback callback) {
                runOnUiThread(() -> {
                    boolean trusted = isTrustedUrl(origin);
                    boolean hasFine = ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.ACCESS_FINE_LOCATION)
                            == PackageManager.PERMISSION_GRANTED;
                    boolean hasCoarse = ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.ACCESS_COARSE_LOCATION)
                            == PackageManager.PERMISSION_GRANTED;
                    if (trusted && !hasFine && !hasCoarse) {
                        ActivityCompat.requestPermissions(
                                MainActivity.this,
                                new String[]{
                                        Manifest.permission.ACCESS_FINE_LOCATION,
                                        Manifest.permission.ACCESS_COARSE_LOCATION
                                },
                                REQ_STARTUP_PERMISSIONS
                        );
                    }
                    callback.invoke(origin, trusted, false);
                });
            }

            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
                final WebView popupWebView = new WebView(MainActivity.this);
                configureWebView(popupWebView, false);

                final Dialog popupDialog = new Dialog(MainActivity.this, android.R.style.Theme_DeviceDefault_Light_NoActionBar);
                popupDialog.setContentView(popupWebView);
                popupDialog.show();

                popupWebView.setWebChromeClient(new WebChromeClient() {
                    @Override
                    public void onCloseWindow(WebView window) {
                        popupDialog.dismiss();
                        popupWebView.destroy();
                    }
                });

                WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
                transport.setWebView(popupWebView);
                resultMsg.sendToTarget();
                return true;
            }
        });
    }

    private boolean isTrustedHost(String host) {
        if (host == null || host.isEmpty()) return false;
        String h = host.toLowerCase(Locale.ROOT);
        return h.equals("ezpos-kasir.vercel.app")
                || h.endsWith(".vercel.app")
                || h.equals("localhost")
                || h.equals("127.0.0.1");
    }

    private boolean isTrustedUrl(String url) {
        if (url == null || url.isEmpty()) return false;
        try {
            Uri uri = Uri.parse(url);
            return isTrustedHost(uri.getHost());
        } catch (Exception e) {
            return false;
        }
    }

    private void postCallback(String callbackId, JSONObject payload) {
        final String js = "window.__ezposNativeCb && window.__ezposNativeCb("
                + JSONObject.quote(callbackId) + ", "
                + payload.toString() + ");";
        runOnUiThread(() -> {
            if (webView != null) {
                webView.evaluateJavascript(js, null);
            }
        });
    }

    private static boolean isPrivateIpv4(String ip) {
        String[] parts = ip.split("\\.");
        if (parts.length != 4) return false;
        try {
            int a = Integer.parseInt(parts[0]);
            int b = Integer.parseInt(parts[1]);
            if (a == 10) return true;
            if (a == 192 && b == 168) return true;
            if (a == 172 && b >= 16 && b <= 31) return true;
        } catch (NumberFormatException ignored) {
            return false;
        }
        return false;
    }

    private static String findLocalPrivateIp() {
        try {
            Enumeration<NetworkInterface> ifaces = NetworkInterface.getNetworkInterfaces();
            while (ifaces != null && ifaces.hasMoreElements()) {
                NetworkInterface iface = ifaces.nextElement();
                if (!iface.isUp() || iface.isLoopback()) continue;
                Enumeration<InetAddress> addrs = iface.getInetAddresses();
                while (addrs.hasMoreElements()) {
                    InetAddress addr = addrs.nextElement();
                    if (addr instanceof Inet4Address && !addr.isLoopbackAddress()) {
                        String ip = addr.getHostAddress();
                        if (ip != null && isPrivateIpv4(ip)) {
                            return ip;
                        }
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    @Override
    protected void onDestroy() {
        if (ioExecutor != null) {
            ioExecutor.shutdownNow();
        }
        if (printWebView != null) {
            printWebView.destroy();
            printWebView = null;
        }
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }

    public class EzPosAndroidBridge {

        @JavascriptInterface
        public String getPlatform() {
            return "android";
        }

        @JavascriptInterface
        public String getVersionName() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (Exception ignored) {
                return "";
            }
        }

        @JavascriptInterface
        public String getAppFlavor() {
            return BuildConfig.APP_FLAVOR;
        }

        @JavascriptInterface
        public void printHtml(final String jobName, final String htmlContent) {
            runOnUiThread(() -> {
                String currentUrl = webView != null ? webView.getUrl() : "";
                if (!isTrustedUrl(currentUrl) || htmlContent == null || htmlContent.isEmpty()) {
                    return;
                }
                try {
                    if (printWebView != null) {
                        printWebView.destroy();
                    }
                    final WebView pw = new WebView(MainActivity.this);
                    printWebView = pw;
                    WebSettings s = pw.getSettings();
                    s.setJavaScriptEnabled(false);
                    s.setDomStorageEnabled(false);
                    s.setAllowFileAccess(false);
                    final String safeName = (jobName == null || jobName.trim().isEmpty())
                            ? "Laporan EZ POS"
                            : jobName.trim();
                    pw.setWebViewClient(new WebViewClient() {
                        @Override
                        public void onPageFinished(WebView view, String url) {
                            try {
                                PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                                if (pm != null) {
                                    PrintDocumentAdapter adapter = view.createPrintDocumentAdapter(safeName);
                                    pm.print(safeName, adapter, new PrintAttributes.Builder().build());
                                }
                            } catch (Exception ignored) {
                            }
                        }
                    });
                    pw.loadDataWithBaseURL(DEFAULT_SERVER_URL, htmlContent, "text/html", "UTF-8", null);
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public void printTcp(final String callbackId, final String rawIp, final int rawPort, final String dataBase64) {
            runOnUiThread(() -> {
                String currentUrl = webView != null ? webView.getUrl() : "";
                if (!isTrustedUrl(currentUrl)) {
                    try {
                        JSONObject err = new JSONObject();
                        err.put("ok", false);
                        err.put("message", "Akses cetak ditolak untuk origin tidak dikenal.");
                        postCallback(callbackId, err);
                    } catch (Exception ignored) {
                    }
                    return;
                }

                ioExecutor.execute(() -> {
                    JSONObject res = new JSONObject();
                    String ip = rawIp == null ? "" : rawIp.trim()
                            .replaceFirst("^https?://", "")
                            .replaceFirst("/.*$", "");
                    int port = Math.max(1, Math.min(65535, rawPort > 0 ? rawPort : 9100));

                    try {
                        if (ip.isEmpty() || ip.length() > 253 || !HOST_PATTERN.matcher(ip).matches()) {
                            res.put("ok", false);
                            res.put("message", "Alamat IP printer tidak valid.");
                            postCallback(callbackId, res);
                            return;
                        }
                        if (dataBase64 == null || dataBase64.isEmpty()) {
                            res.put("ok", false);
                            res.put("message", "Data cetak kosong.");
                            postCallback(callbackId, res);
                            return;
                        }

                        byte[] bytes = Base64.decode(dataBase64, Base64.DEFAULT);
                        try (Socket socket = new Socket()) {
                            socket.connect(new InetSocketAddress(ip, port), 4500);
                            socket.setSoTimeout(4500);
                            OutputStream out = socket.getOutputStream();
                            out.write(bytes);
                            out.flush();
                        }

                        res.put("ok", true);
                        res.put("message", "Terkirim langsung ke " + ip + ":" + port + ".");
                    } catch (Exception ex) {
                        try {
                            res.put("ok", false);
                            String msg = ex.getMessage() != null ? ex.getMessage() : "Gagal terhubung.";
                            res.put("message", "Gagal konek ke " + ip + ":" + port + " (" + msg + ")");
                        } catch (Exception ignored) {
                        }
                    }
                    postCallback(callbackId, res);
                });
            });
        }

        @JavascriptInterface
        public void scanLan(final String callbackId, final int rawPort) {
            runOnUiThread(() -> {
                String currentUrl = webView != null ? webView.getUrl() : "";
                if (!isTrustedUrl(currentUrl)) {
                    try {
                        JSONObject err = new JSONObject();
                        err.put("ok", false);
                        err.put("printers", new JSONArray());
                        err.put("message", "Akses pemindaian ditolak.");
                        postCallback(callbackId, err);
                    } catch (Exception ignored) {
                    }
                    return;
                }

                final int port = Math.max(1, Math.min(65535, rawPort > 0 ? rawPort : 9100));
                ioExecutor.execute(() -> {
                    JSONObject res = new JSONObject();
                    JSONArray foundArray = new JSONArray();
                    try {
                        String localIp = findLocalPrivateIp();
                        if (localIp == null) {
                            res.put("ok", false);
                            res.put("printers", foundArray);
                            res.put("message", "Tidak ada koneksi WiFi lokal terdeteksi di perangkat Android.");
                            postCallback(callbackId, res);
                            return;
                        }

                        String[] parts = localIp.split("\\.");
                        String prefix = parts[0] + "." + parts[1] + "." + parts[2];
                        String subnet = prefix + ".0/24";

                        ExecutorService pool = Executors.newFixedThreadPool(24);
                        List<Callable<String>> tasks = new ArrayList<>();
                        for (int i = 1; i <= 254; i++) {
                            final String candidate = prefix + "." + i;
                            if (candidate.equals(localIp)) continue;
                            tasks.add(() -> {
                                try (Socket s = new Socket()) {
                                    s.connect(new InetSocketAddress(candidate, port), 300);
                                    return candidate;
                                } catch (Exception ignored) {
                                    return null;
                                }
                            });
                        }

                        List<String> openIps = new ArrayList<>();
                        List<Future<String>> futures = pool.invokeAll(tasks, 12, TimeUnit.SECONDS);
                        for (Future<String> f : futures) {
                            try {
                                if (!f.isCancelled()) {
                                    String ip = f.get();
                                    if (ip != null) openIps.add(ip);
                                }
                            } catch (Exception ignored) {
                            }
                        }
                        pool.shutdownNow();

                        Collections.sort(openIps, Comparator.comparingInt(ip -> {
                            String[] p = ip.split("\\.");
                            return p.length == 4 ? Integer.parseInt(p[3]) : 0;
                        }));

                        for (String ip : openIps) {
                            JSONObject item = new JSONObject();
                            item.put("ip", ip);
                            item.put("port", port);
                            item.put("source", "WiFi Port " + port);
                            foundArray.put(item);
                        }

                        res.put("ok", true);
                        res.put("subnet", subnet);
                        res.put("printers", foundArray);
                    } catch (Exception ex) {
                        try {
                            res.put("ok", false);
                            res.put("printers", foundArray);
                            res.put("message", "Gagal memindai WiFi: " + ex.getMessage());
                        } catch (Exception ignored) {
                        }
                    }
                    postCallback(callbackId, res);
                });
            });
        }
    }
}
