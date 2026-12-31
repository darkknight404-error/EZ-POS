# EZ POS — Installer Windows (.msi) & Android (.apk)

Aplikasi desktop Windows (`.msi`) dan Android (`.apk`) tetap terhubung ke server & database cloud yang sama (`https://ez-pos-blush.vercel.app` + Firestore), sekaligus membuka akses **cetak LAN/WiFi langsung (TCP port 9100)** dan **Pindai IP otomatis** tanpa perlu menjalankan script `bridge-printer.mjs`.

## Cara Build Otomatis di GitHub

1. Push/sync project ini ke repository GitHub Anda.
2. Buka tab **Actions** → pilih workflow **Build Installers (MSI & APK)** → klik **Run workflow**.
3. Setelah selesai (±3–5 menit), download file installer dari bagian **Artifacts**:
   - **EZ-POS-Windows-MSI** → `EZ-POS-Setup-2.15.0.msi`
   - **EZ-POS-Android-APK** → `EZ-POS-Android.apk`

> **Otomatis ke GitHub Releases:** Jika Anda membuat/push tag versi (contoh: `git tag v2.15.0 && git push origin v2.15.0`), kedua file `.msi` dan `.apk` otomatis dipublikasikan di halaman **Releases**.

## Cara Pakai Printer LAN / WiFi

1. Install **EZ-POS-Setup-2.15.0.msi** (Windows) atau **EZ-POS-Android.apk** (Android — izinkan *Install unknown apps*).
2. Pastikan perangkat kasir dan printer berada pada jaringan WiFi/LAN yang sama.
3. Buka **Pengaturan → Printer**, pilih modul **Network (LAN)** atau **WiFi**.
4. Akan muncul status hijau **Cetak LAN Langsung Aktif** — klik **Pindai IP** atau langsung ketik IP printer (contoh: `192.168.1.17`, port `9100`), klik **Simpan**, lalu **Tes Cetak**.
