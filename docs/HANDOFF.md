# PROJECT HANDOFF — Dashboard Mukesra BRIN

Dokumen serah terima (*checkpoint & handoff*) versi **`0.2.0-docs`** agar AI maupun pengembang pada percakapan baru dapat langsung melanjutkan pekerjaan tanpa membaca riwayat percakapan sebelumnya.

---

## 1. Tujuan Proyek & Teknologi

- **Tujuan**: Membangun aplikasi web **Dashboard Mukesra BRIN** untuk pengelolaan dan monitoring verifikasi administrasi kepegawaian (Pensiun, Mutasi, Kenaikan Pangkat/KP) oleh 6 tim verifikator dengan histori bulanan berbasis Bulan TMT dan kilas balik lintas tahun.
- **Teknologi**: Google Apps Script, Google Sheets (`DB_MUKESRA` — 17 sheet), Google Drive (`MUKESRA_DOCUMENTS/`), HTML5, CSS3 (`Styles_Theme.html`), Vanilla JavaScript, GitHub (repository privat).

## 2. Keputusan Arsitektur & Bisnis (`v0.2.0-docs`)

- **Disetujui (`ACCEPTED`)**: `ADR-001` s.d. `ADR-010`, `ADR-011` *(Provisional Sheet Auth Dev)*, `OPEN-01` (Checkbox + `LINK/UNGGAH/SIMPEG`), `OPEN-03` Dev (Sheet `USERS` hashed password + 20 akun dummy), `OPEN-04` (Nominatif Data Pensiun sebagai sumber utama `NIP`, `Nama`, `Jenis Pemberhentian`, **`TMT Pensiun`**; `SIMPEG` untuk `No. HP`, `Unit Kerja`, `LKSDM`; `Eks-Instansi` untuk `Instansi Asal`; `SIASN` untuk `No. SK Pensiun`), `OPEN-05` inti (Bulan TMT, Carry Forward belum selesai, Reopen oleh `ADMIN`/`SUPER_ADMIN`), `OPEN-06` inti (Import Mutasi `ADMIN`/`TIM_MUKESRA`, Verifikator lihat semua & export *read-only*, Kelola User `SUPER_ADMIN`/`ADMIN`), `OPEN-07` (`PDF/JPG/JPEG/PNG`, maks `10 MB`, `Restricted`, `Soft archive`), `OPEN-08` (Notifikasi internal prioritas awal).
- **Masih Terbuka (`NEEDS CONFIRMATION`)**:
  - `OPEN-02`: Kolom & kewajiban 6 tim pada **Master KP** *(menunggu mentor — hanya menahan Modul 5.5)*.
  - `OPEN-05-SLA`: Ketentuan SLA / target waktu KPI *"Melewati Target"* *(menunggu mentor — hanya menahan 1 metrik opsional di Modul 9.1)*.
  - `OPEN-06-IMPORT`: Hak `TIM_MUKESRA` untuk import Pensiun / umum non-Mutasi *(default sementara: `ADMIN`/`SUPER_ADMIN`)*.
  - `OPEN-03-PROD`: Kebijakan SSO Google Workspace BRIN & retensi Drive produksi *(sebelum Fase 11 Modul 11.7)*.

## 3. Posisi Terakhir Proyek

- **Current Phase**: Fase 1 — Core Application (`IN_PROGRESS`: `1.1 & 1.2 COMPLETED`)
- **Last Completed Module**: **Modul 1.2 — Entry point Google Apps Script (`COMPLETED`)** (`6/60 modul`) — `5/5` kategori uji `PASS` (`3/3` statis/build, `20/20` unit test runtime JS mock lokal `TC-CORE-1.2-04`, `4/4` Smoke Test Live GAS DEV `TC-CORE-1.2-05A`–`05D`); **bebas penghambat teknis untuk Modul 1.3**.
- **Next Module**: **Fase 1 — Modul 1.3 (Router dan API Gateway)**
- **Git**: Commit terakhir `67817b8` (`Fase 1 Modul 1.2 - GAS Entry Point implemented`); `tests/unit/Test_Code.mock.test.js`, pembaruan dokumentasi penutupan Modul 1.2, dan panduan `clasp` belum di-commit (menunggu instruksi commit pengguna).

## 4. File yang Telah Dibuat / Diperbarui (Sesi Modul 1.2)

- **Dibuat pada Modul 1.2**:
  - `src/backend/core/Code.gs` — Entry point GAS (`doGet`, `include`, `includeOptional`, `apiRequest`, `healthCheck`, `generateEntryRequestId_`, `formatWibTimestamp_`, `escapeHtml_`; `XFrameOptionsMode.DEFAULT`, tanpa logika bisnis/akses Sheets/Drive)
  - `src/frontend/Index.html` — Shell HTML5 SPA tanpa kode warna hex (`#app-root`, `#app-shell`, `#app-sidebar`, `#app-header`, `#app-main`, mount points modal/toast/loading, slot `includeOptional` CSS & Script, bootstrap `MUKESRA_BOOTSTRAP`, tombol **Cek Koneksi Backend**)
- **Dibuat sebelumnya pada Modul 1.1**: `.gitignore`, `appsscript.json`, `.clasp.json.example`, `deployment/flatten-for-clasp.ps1`, 25 `.gitkeep`.
- **Diperbarui pada Modul 1.2**: `docs/TESTING.md`, `docs/PROGRESS.md`, `docs/HANDOFF.md`, `docs/CHANGELOG.md`.
- **Panduan Manual Ditambahkan**: `deployment/CLASP_SETUP_AND_SMOKE_TEST.md` (setup `clasp` dev & prosedur smoke test `TC-CORE-1.2-05`; tidak mengubah kode Modul 1.2).
- **Pembaruan Sesi Pelaporan Smoke Test Modul 1.2 (23 Desember 2026)**: Pembaruan dokumentasi (`docs/TESTING.md`, `docs/PROGRESS.md`, `docs/HANDOFF.md`, `docs/CHANGELOG.md`, `deployment/CLASP_SETUP_AND_SMOKE_TEST.md`); tidak ada perubahan pada kode utama (`Code.gs`, `Index.html`), manifest `appsscript.json`, atau konfigurasi deployment aman.
- **Pembaruan Penutupan Modul 1.2 — `TC-CORE-1.2-04` (23 Desember 2026)**: Menambahkan `tests/unit/Test_Code.mock.test.js` (zero-dependency `node:test`/`node:assert`/`node:vm`, 20 sub-uji Grup A–G) dan memperbarui dokumentasi penutupan (`docs/TESTING.md`, `docs/PROGRESS.md`, `docs/HANDOFF.md`, `docs/CHANGELOG.md`). Tidak ada perubahan pada `src/`, `appsscript.json`, `.clasp.json`, `deployment/flatten-for-clasp.ps1`, atau `.gitignore`.
- **Tidak diubah**: 3 file sumber asli (`DATA NOMINATIF TAHUN 2027.xlsx`, `Rencana Pengembangan Dashboard Mukesra-01.pdf`, `Panduan Eksekusi Pengembangan Dashboard-02.pdf`).

## 5. Existing Functions & Testing Result

- **Existing Functions (`src/backend/core/Code.gs`)**:
  - `doGet(e)` — Menyajikan `Index.html` dengan sanitasi `page`, viewport meta, dan `XFrameOptionsMode.DEFAULT`.
  - `include(filename)` — Memuat HTML partial wajib dengan validasi nama file ketat.
  - `includeOptional(filename)` — Memuat HTML partial opsional dengan validasi nama file ketat (fallback `''` jika file belum tersedia).
  - `apiRequest(requestEnvelope)` — Delegasi ke `dispatchApiRequest` (Modul 1.3) atau amplop error `INTERNAL_ERROR` baku jika router belum terpasang.
  - `healthCheck()` — Diagnostik kesiapan entry point berformat amplop `API_CONTRACT.md`.
- **Testing Result Modul 1.1**: **`4/4 PASS`** (`TC-CORE-1.1-01`–`04`).
- **Testing Result Modul 1.2**: **`5/5` kategori uji `PASS`** — `3/3 PASS` statis/build (`TC-CORE-1.2-01`–`03`), **`20/20 PASS` unit test runtime JS mock lokal** (`TC-CORE-1.2-04` di `tests/unit/Test_Code.mock.test.js`, Node.js `v26.8.1`, `0 fail, 0 skipped`; regresi `flatten-for-clasp.ps1` default & `-IncludeTests` menghasilkan `1 manifest, 1 .gs, 1 .html`), dan **`4/4 PASS` Smoke Test Live GAS DEV** (`TC-CORE-1.2-05A`–`05D` via `clasp` + Node.js `v26.8.1`, akses `MYSELF`, `healthCheck()` diverifikasi via `testHealthCheck()` sementara di Editor, `runTempSmokeTest()` dijalankan tanpa akhiran `_`, dan `Temp_SmokeTest.gs` telah dihapus). Lihat [TESTING.md](TESTING.md).
- **Testing Result Modul Lain**: `NOT_TESTED` (belum diimplementasikan).

## 6. Analisis Hambatan (*Blocker Analysis*)

- **Fase 1, Fase 2, Fase 3, Fase 4, Fase 5 (`5.1`–`5.4`, `5.6`), Fase 7, Fase 8, Fase 10**: **BEBAS BLOCKER** — dapat langsung dikerjakan bertahap.
- **Modul yang Ditahan**: `5.5` Master KP (`OPEN-02`), sebagian tombol Import Pensiun bagi `TIM_MUKESRA` (`OPEN-06-IMPORT`), metrik opsional SLA (`OPEN-05-SLA`), dan rilis produksi (`OPEN-03-PROD`).

## 7. Aturan Penting untuk Sesi Berikutnya

1. Kerjakan satu modul kecil per giliran (*single module focus*).
2. Jangan pernah meng-commit `*.xlsx`, `*.pdf` internal, `.clasp.json`, atau kredensial ke GitHub.
3. Simpan password di sheet `USERS` sebagai **SHA-256 salted hash**, jangan pernah *plaintext*.
4. Jangan menganggap item `OPEN-02`, `OPEN-05-SLA`, `OPEN-06-IMPORT`, atau `OPEN-03-PROD` sebagai keputusan final tanpa konfirmasi tertulis pengguna.
5. Perbarui `PROGRESS.md` dan `HANDOFF.md` di akhir setiap modul.
6. Untuk `clasp push` di Windows gunakan casing direktori asli NTFS (`cd D:\MUKESRA`), dan di Apps Script Editor fungsi pengujian yang akan dijalankan langsung lewat dropdown tidak boleh berakhiran `_`.

## 8. Next Action & Resume Instruction

- **Next Action**: Modul 1.2 telah `COMPLETED`. Lanjutkan ke **Fase 1 — Core Application, Modul 1.3 (Router dan API Gateway: `src/backend/core/App_Router.gs`, `src/backend/core/App_Response.gs`, `src/frontend/scripts/Script_API.html`)**. Catatan: gunakan kembali fungsi `apiRequest(requestEnvelope)` pada `Code.gs` yang sudah mendelegasikan ke `dispatchApiRequest(requestEnvelope)`.
- **Prompt Singkat (`PROMPT 03`)**:
  > Lanjutkan Dashboard Mukesra BRIN. Fase 1 — Core Application, Modul 1.3 — Router dan API Gateway. Baca `docs/PROJECT_BRIEF.md`, `docs/HANDOFF.md`, `docs/PROGRESS.md`, `docs/ROADMAP.md`, `docs/ARCHITECTURE.md`, dan `docs/API_CONTRACT.md`. Kerjakan modul ini saja.
