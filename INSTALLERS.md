# EZ POS — Installer Windows (.msi) & Android (.apk)

Aplikasi desktop Windows (`.msi`) dan Android (`.apk`) tetap terhubung ke server & database cloud yang sama (`https://ez-pos-blush.vercel.app` + Firestore), sekaligus membuka akses **cetak LAN/WiFi langsung (TCP port 9100)** dan **Pindai IP otomatis** tanpa perlu menjalankan script `bridge-printer.mjs`.

## Cara Build Otomatis di GitHub

1. Push/sync project ini ke branch `main` di repository GitHub Anda.
2. GitHub Actions otomatis menjalankan **Build Installers (MSI & APK)** (±3–5 menit) — tidak perlu klik manual lagi.
3. Setelah selesai, buka halaman **Releases** di sisi kanan halaman utama repo GitHub Anda dan langsung download versi terbaru:
   - `EZ-POS-Setup-2.15.2.msi` (Windows)
   - `EZ-POS-Android.apk` (Android)

> Setiap kali Anda push update ke `main` (atau klik **Actions → Run workflow**), versi terbaru otomatis di-build ulang dan dipublikasikan ke halaman **Releases**.

## Cara Pakai Printer LAN / WiFi

1. Install **EZ-POS-Setup-2.15.0.msi** (Windows) atau **EZ-POS-Android.apk** (Android — izinkan *Install unknown apps*).
2. Pastikan perangkat kasir dan printer berada pada jaringan WiFi/LAN yang sama.
3. Buka **Pengaturan → Printer**, pilih modul **Network (LAN)** atau **WiFi**.
4. Akan muncul status hijau **Cetak LAN Langsung Aktif** — klik **Pindai IP** atau langsung ketik IP printer (contoh: `192.168.1.17`, port `9100`), klik **Simpan**, lalu **Tes Cetak**.
