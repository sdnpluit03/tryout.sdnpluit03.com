# Simulasi TKA — SDN Pluit 03 (`tryout.sdnpluit03.com`)

Paket lengkap sistem CBT Simulasi TKA berbasis **Google Sheets + Google Apps Script + GitHub Pages**.

## Isi Paket File
1. `Code.gs` — Backend Google Apps Script (keamanan kunci jawaban, acak paket, auto-sync dropdown saat tab `SOAL_` di-rename, koreksi otomatis, dan `LockService`).
2. `index.html` — Antarmuka ujian siswa (auto-fullscreen, deteksi pindah tab maks 3x, acak nomor soal per siswa, simpan lokal tahan Wi-Fi mati) & Dashboard Guru/Pengawas.
3. `CNAME` — Konfigurasi custom domain GitHub Pages (`tryout.sdnpluit03.com`).

## Urutan Pemasangan
1. Buka Google Spreadsheet `Simulasi_TKA_SDN_Pluit_03` -> klik **Ekstensi -> Apps Script**.
2. Tempel seluruh isi `Code.gs` (sesuaikan `TEACHER_PASSWORD` jika perlu) -> Simpan (`Ctrl+S`).
3. Pilih fungsi **`setupTriggers`** di toolbar atas -> klik **Run** dan berikan izin akses.
4. Klik **Terapkan (Deploy) -> Deployment baru -> Aplikasi web**:
   - **Jalankan sebagai:** Saya (*Me*)
   - **Yang memiliki akses:** Siapa saja (*Anyone*)
5. Salin URL Web App (`https://script.google.com/macros/s/.../exec`), buka `index.html`, dan ganti `PASTE_URL_WEB_APP_APPS_SCRIPT_DISINI` dengan URL tersebut.
6. Upload `index.html` dan `CNAME` ke repository GitHub baru (misal `tryout-sdnpluit03`), aktifkan **GitHub Pages**, dan tambahkan record **CNAME** `tryout` -> `<username>.github.io` di Cloudflare DNS.
