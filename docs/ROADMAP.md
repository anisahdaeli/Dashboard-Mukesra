# ROADMAP — Tahapan Pembangunan (12 Fase & 60 Modul)

| Informasi Dokumen | Keterangan |
| --- | --- |
| **Versi Dokumen** | `0.2.0-docs` (Fase 0 — `COMPLETED`, siap masuk Fase 1 setelah persetujuan rencana) |
| **Tanggal Penyusunan** | 22 Desember 2026 |
| **Pemilik Dokumen** | Agent 00 — Project Orchestrator & System Architect |
| **Total Skala Proyek** | **12 Fase (`Fase 0` s.d. `Fase 11`) · 60 Modul Kecil** |

Pengembangan dilakukan **secara berurutan berdasarkan dependensi**. Satu sesi kerja fokus pada satu modul kecil dan wajib memenuhi *Definition of Done* sebelum melangkah ke modul berikutnya.

---

## Global Definition of Done (DoD — 12 Kriteria)

Setiap modul hanya boleh berstatus `COMPLETED` bila seluruh kriteria berikut terpenuhi (atau ditandai `N/A` beserta alasannya):

1. Kode/dokumen diimplementasikan secara lengkap (bukan placeholder).
2. Sesuai spesifikasi bisnis pada `BUSINESS_PROCESS.md` & `PROJECT_BRIEF.md`.
3. Sesuai arsitektur proyek pada `ARCHITECTURE.md` & `DECISIONS.md`.
4. Tidak terdapat duplikasi fungsi atau pelanggaran kepemilikan file agent.
5. Validasi input berjalan di backend dan frontend.
6. Hak akses (RBAC & kolom) sesuai kewenangan di backend.
7. Penanganan error menggunakan amplop respons & kode standar `API_CONTRACT.md`.
8. Pengujian fungsi berhasil dijalankan dan dicatat di `TESTING.md`.
9. Pengujian integrasi dengan modul sebelumnya berhasil.
10. Tidak merusak fitur yang sudah berjalan (*regression safety*).
11. Dokumentasi teknis terkait diperbarui.
12. `PROGRESS.md` dan `HANDOFF.md` diperbarui.

---

## Rincian 12 Fase & 60 Modul

### Fase 0 — Project Initialization (4 Modul)
**Tujuan**: Menyiapkan seluruh fondasi perencanaan dan 14 dokumen spesifikasi sebelum coding. **Agent Utama**: `00`, `17`.

| Modul | Pekerjaan | Dependensi | Kriteria Penerimaan |
| --- | --- | --- | --- |
| **0.1** | Analisis kebutuhan & Project Brief | 3 file sumber | `PROJECT_BRIEF.md` & `README.md` lengkap, bebas PII asli |
| **0.2** | Arsitektur & desain database | 0.1 | `ARCHITECTURE.md`, `DATABASE.md` (17 sheet), `DECISIONS.md` lengkap |
| **0.3** | Business process & hak akses | 0.2 | `BUSINESS_PROCESS.md`, `PERMISSIONS.md` (9 role) lengkap & item `OPEN` ditandai |
| **0.4** | Roadmap, standar UI, kontrak API, QA, tracking | 0.3 | `UI_GUIDELINES.md`, `API_CONTRACT.md`, `ROADMAP.md`, `TESTING.md`, `PROGRESS.md`, `HANDOFF.md`, `CHANGELOG.md` konsisten |

### Fase 1 — Core Application (4 Modul)
**Tujuan**: Membangun kerangka dasar proyek & API Gateway. **Agent Utama**: `00`, `01`, `17`.

| Modul | Pekerjaan | File Utama | Kriteria Penerimaan |
| --- | --- | --- | --- |
| **1.1** | Struktur folder & file proyek (+ `.gitignore`, `appsscript.json`, init Git) | Struktur `src/`, `tests/`, `templates/`, `deployment/` | Struktur sesuai `ARCHITECTURE.md`; `.xlsx` & PDF internal diabaikan Git |
| **1.2** | Entry point Google Apps Script | `Code.gs`, `Index.html` | `doGet()` & `include()` berjalan tanpa error di Apps Script |
| **1.3** | Router & API Gateway | `App_Router.gs`, `App_Response.gs`, `Script_API.html` | Request/response envelope & `requestId` sesuai `API_CONTRACT.md` |
| **1.4** | Konfigurasi, validasi, & error handler | `App_Config.gs`, `App_Constants.gs`, `App_Validator.gs` | Pemisahan dev/prod via `PropertiesService`; format error baku |

### Fase 2 — Database Foundation (5 Modul)
**Tujuan**: Menyiapkan database Google Sheets `DB_MUKESRA` (17 sheet). **Agent Utama**: `01`. **Status Blocker**: Bebas blocker (dapat dikerjakan langsung).

| Modul | Pekerjaan | File Utama | Kriteria Penerimaan |
| --- | --- | --- | --- |
| **2.1** | Database schema & data dictionary | `DB_Config.gs`, `DB_Schema.gs` | Definisi 17 sheet + format teks `@` untuk `nip`, `no_hp`, `lksdm` + `USERS` hash/salt |
| **2.2** | Database initializer (+ seed 20 akun dummy) | `DB_Initializer.gs` | Membuat 17 sheet + header + seed `ROLES`, `DOCUMENT_TYPES`, `STATUS_REFERENCE`, `CONFIG`, & 20 akun dummy dev (`OPEN-03`) |
| **2.3** | Repository & operasi batch CRUD | `DB_Repository.gs` | Read/write batch (`getValues`/`setValues`), filter, pagination, cache referensi |
| **2.4** | ID unik, locking, & version checking | `DB_Lock.gs` (dan helper di `DB_Repository.gs`) | `LockService` + increment `version` + deteksi `VERSION_CONFLICT` |
| **2.5** | Database migration & validasi skema | `DB_Migration.gs` | Verifikasi kelengkapan kolom & skrip migrasi aman |

### Fase 3 — Authentication & Authorization (5 Modul)
**Tujuan**: Mengatur identitas dan kewenangan 9 role menggunakan Provisional Sheet Auth + 20 akun dummy (`ADR-011`). **Agent Utama**: `02`, `03`. **Status Blocker**: Bebas blocker untuk dev/testing (`OPEN-03-PROD` hanya sebelum rilis produksi).

| Modul | Pekerjaan | File Utama | Kriteria Penerimaan |
| --- | --- | --- | --- |
| **3.1** | Identifikasi akun pengguna (Sheet Auth) | `Auth_Identity.gs` | Verifikasi `username` + SHA-256 salted hash; abstraksi provider untuk SSO masa depan |
| **3.2** | Login & validasi akses | `Auth_Service.gs`, `Auth_Session.gs`, `Page_Login.html`, `Script_Auth.html`, `Styles_Login.html` | Token sesi `CacheService`, tolak user salah/`NONAKTIF`, catat event login |
| **3.3** | Role-Based Access Control (RBAC) | `RBAC_Permissions.gs`, `RBAC_Service.gs` | 9 role + izin menu/aksi termuat dari `ROLE_PERMISSIONS` + cache |
| **3.4** | Manajemen pengguna | `Page_Users.html`, `Script_RBAC.html` | CRUD & aktif/nonaktif user oleh `SUPER_ADMIN` & `ADMIN` (`ADMIN` tak boleh ubah `SUPER_ADMIN`) |
| **3.5** | Pembatasan akses menu, data, & kolom | `RBAC_Guard.gs` | Verifikator boleh baca semua & export, edit hanya sel tim sendiri (`RBAC_COLUMN_FORBIDDEN`) |

### Fase 4 — UI/UX Design System (5 Modul)
**Tujuan**: Membangun antarmuka terpusat dan komponen reusable. **Agent Utama**: `04`, `05`.

| Modul | Pekerjaan | File Utama | Kriteria Penerimaan |
| --- | --- | --- | --- |
| **4.1** | Theme & color palette terpusat **`[COMPLETED]`** | `Styles_Theme.html`, `Styles_Base.html` | Seluruh token di `UI_GUIDELINES.md`; tidak ada hex hardcode di file lain (`TC-UI-4.1-01`–`05` `PASS`) |
| **4.2** | Sidebar & navbar dinamis **`[COMPLETED]`** | `Component_Sidebar.html`, `Component_Navbar.html`, `Styles_Layout.html`, `Script_Router.html` | Menu tampil sesuai role; indikator periode aktif di header (`TC-UI-4.2-01`–`03` `PASS`) |
| **4.3** | Button, card, modal, & form **`[COMPLETED]`** | `Component_Modal.html`, `Component_Form.html`, `Styles_Components.html` | Komponen reusable teruji di semua halaman uji (`TC-UI-4.3-01`–`03` `PASS`) |
| **4.4** | Spreadsheet table component **`[COMPLETED]`** | `Component_Table.html`, `Styles_Table.html` | 16 fitur wajib tabel (`TC-UI-4.4-01`–`03` `PASS`) |
| **4.5** | Responsive layout, loading, & toast **`[COMPLETED]`** | `Styles_Responsive.html`, `Component_Loading.html`, `Component_Toast.html`, `Script_App.html` | Loading/empty/error state & toast notifikasi konsisten (`TC-UI-4.5-01`–`03` `PASS`) |

### Fase 5 — Master Data Management (6 Modul)
**Tujuan**: Membangun pengelolaan data Pegawai, Pensiun, Mutasi, dan KP. **Agent Utama**: `06`. **Status**: **`COMPLETED` (`6/6`, 27 Des 2026)** — **`5.5` KP berstatus `COMPLETED · PROVISIONAL OPEN-02`** menunggu konfirmasi akhir mentor.

| Modul | Pekerjaan | File Utama | Kriteria Penerimaan |
| --- | --- | --- | --- |
| **5.1** | Master pegawai & pencarian NIP **`[COMPLETED]`** | `Master_Pegawai.gs`, `Page_Pegawai.html` | Pencarian NIP 18 digit teks akurat & cepat (`TC-MST-5.1-01`–`03` `PASS`) |
| **5.2** | Master Pensiun **`[COMPLETED]`** | `Master_Pensiun.gs`, `Page_Pensiun.html`, `Script_MasterData.html` | CRUD Pensiun + 6 verifikasi + cegah duplikasi (`TC-MST-5.2-01`–`03` `PASS`) |
| **5.3** | Master Mutasi **`[COMPLETED]`** | `Master_Mutasi.gs`, `Page_Mutasi.html` | Tabel ter-join 6 verifikasi + filter/search/sort/pagination (`TC-MST-5.3-01`–`03` `PASS`) |
| **5.4** | Form input Mutasi **`[COMPLETED]`** | `Script_MasterForms.html`, `Page_Mutasi.html` | Auto-fill NIP + validasi + link SK + anti-double-submit (`TC-MST-5.4-01`–`03` `PASS`) |
| **5.5** | Master KP & form input **`[COMPLETED · PROVISIONAL OPEN-02]`** | `Master_KP.gs`, `Page_KP.html` | Baseline fleksibel `OPEN-02` + `KP_REQUIRED_TEAMS` dinamis (`TC-MST-5.5-01`–`03` `PASS`) |
| **5.6** | Detail pegawai & pengelolaan data **`[COMPLETED]`** | `Page_Pegawai.html`, `Script_MasterData.html`, `Master_Pegawai.gs` | Detail 360° identitas + riwayat Pensiun/Mutasi/KP sesuai RBAC (`TC-MST-5.6-01`–`03` `PASS`) |

### Fase 6 — Import & Reconciliation (5 Modul)
**Tujuan**: Integrasi multi-sumber Excel berbasis NIP sesuai prioritas `OPEN-04` tanpa menghapus verifikasi. **Agent Utama**: `07`. **Status**: **`COMPLETED` (`5/5`, 29 Des 2026; diperkuat & disederhanakan 31 Des 2026)** — `OPEN-06-IMPORT` resmi diputuskan **`ACCEPTED`**: seluruh Import & tulis/hapus Master Data eksklusif **`SUPER_ADMIN`/`ADMIN`** (`TIM_MUKESRA` *read-only* Master & tanpa akses Import); alur tunggal **Upsert Non-Destructive (`USE_INCOMING`)** + 1 checkbox `Hanya perbarui data NIP yang sudah ada`.

| Modul | Pekerjaan | File Utama | Kriteria Penerimaan |
| --- | --- | --- | --- |
| **6.1** | Upload & parsing Excel **`[COMPLETED]`** | `Import_Parser.gs`, `Page_Import.html`, `Script_Import.html` | Multi-file Excel, NIP teks, auto-detect baris header, chunked >12.000 baris (`PASS`) |
| **6.2** | Mapping kolom sumber data **`[COMPLETED]`** | `Import_Mapping.gs` | Mapping dinamis, nilai statis per file, lookup `Database Master Pegawai`, preset `CONFIG` (`PASS`) |
| **6.3** | Matching & merging berbasis NIP **`[COMPLETED]`** | `Import_Reconciliation.gs` | Pencocokan NIP, prioritas `PRIMARY` → `PENDUKUNG` → `DB Pegawai` + `OPEN-04` (`PASS`) |
| **6.4** | Preview, validasi, & konflik data **`[COMPLETED]`** | `Import_Validator.gs`, UI Preview di `Page_Import.html` | Side-by-side diff, `Abaikan Error` + batal, retensi scroll (`PASS`) |
| **6.5** | Commit import & import log **`[COMPLETED]`** | `Import_Service.gs` | Commit batch aman, idempotency, `LockService`, `_IMPORT_STAGING_CHUNKS`, `_IMPORT_ROLLBACK_LOG`, `IMPORT_LOG` & `AUDIT_LOG` (`PASS`) |

### Fase 7 — Verification & Document Management (6 Modul)
**Tujuan**: Mesin verifikasi model Checkbox + `LINK/UPLOAD (UNGGAH)/SIMPEG` (`OPEN-01`), 5 `Status Verifikasi` agregat + `Status Kunci` + 4 `Status Berkas Tim`, dan pengelolaan dokumen Drive `Restricted`, `PDF/JPG/JPEG/PNG`, maks `10 MB`, `Soft archive` (`OPEN-07`). **Agent Utama**: `08`, `09`. **Status**: **`COMPLETED` (`6/6`, 30 Des 2026; `266/266` mock `PASS`, flatten `71` file, uji manual Drive privat & browser DEV `PASS`)**.

| Modul | Pekerjaan | File Utama | Kriteria Penerimaan |
| --- | --- | --- | --- |
| **7.1** | Verification engine terpadu **`[COMPLETED]`** | `Verification_Service.gs`, `Verification_Workflow.gs` | Satu engine untuk Pensiun, Mutasi, dan KP; RBAC ketat 6 tim, *partial/deep merge* anti data-loss, `AUDIT_LOG` transisi lengkap (`PASS`) |
| **7.2** | Form verifikasi masing-masing tim **`[COMPLETED]`** | `Page_Verification.html`, `Script_Verification.html`, `Styles_Verification.html` | Sel 2 baris `152px`, modal sticky footer maks 1 tombol aksi utama + `Tutup`, accordion tertutup default, soft highlight `Tim Anda`, `withButtonLoading` global, `Bersihkan Filter`, & pencarian kolom Import (`PASS`) |
| **7.3** | Upload & penyimpanan dokumen Drive **`[COMPLETED]`** | `Document_Service.gs`, `Document_Upload.gs`, `Document_Permission.gs`, `Document_Repository.gs`, `Script_Document.html` | Folder `{ROOT}/{JENIS_LAYANAN}/{TIM}/{TAHUN}/{NIP}`, privat, validasi tipe/ukuran, soft-archive, `testDriveRootFolderDev()` & `classifyDriveAccessError_()` aman (`PASS`) |
| **7.4** | Validasi status & kelengkapan **`[COMPLETED]`** | `Verification_Validator.gs` | 4 `Status Berkas Tim` berurutan (`Diunggah`/`Dalam Proses`/`Belum Ada`/`Tidak Diterbitkan`), auto-derive `is_checked`, kunci `Pemenuhan Dokumen` non-`Diunggah` (Opsi 1 preserve/restore), filter multi-tim `ANY`/`ALL`/`SELECTED` (DAN) (`PASS`) |
| **7.5** | Perbaikan & pengajuan ulang **`[COMPLETED]`** | Alur di `Verification_Workflow.gs` | `PERLU_PERBAIKAN` → `resubmitVerification` (`DALAM_PROSES`) + histori lengkap `AUDIT_LOG` termasuk `UPLOAD_DOCUMENT` & `REQUEST_REVISION` (`PASS`) |
| **7.6** | Finalisasi & penguncian data **`[COMPLETED]`** | `Verification_Finalization.gs` | Kunci `FINAL` saat 6 tim `Terverifikasi`/`Tidak Berlaku`; `reopenRecord` khusus Admin/Super Admin wajib alasan & audit (`PASS`) |

### Fase 8 — Period & History (4 Modul)
**Tujuan**: Isolasi data historis bulanan berbasis Bulan TMT, deteksi otomatis jendela kerja fleksibel (`Bulanan`/`Triwulan`/`Semester`/`Tahunan`/`Semua Periode`/`Rentang Kustom` lintas tahun), *carry forward* proses belum selesai, snapshot & penguncian, reopen oleh `ADMIN`/`SUPER_ADMIN` (`OPEN-05`). **Agent Utama**: `10`. **Status**: **`COMPLETED` (`4/4`, 30 Des 2026; `278/278` mock `PASS`, flatten `78` file, `clasp push --force` `78` file `14.51.19` & uji manual DEV `PASS`)**.

| Modul | Pekerjaan | File Utama | Kriteria Penerimaan |
| --- | --- | --- | --- |
| **8.1** | Deteksi otomatis & manajemen `Periode Rekonsiliasi` **`[COMPLETED]`** | `Period_Service.gs`, `Page_Period.html`, `Script_Period.html`, `Styles_Period.html` | Deteksi otomatis bulan TMT (`detectedOptions`), 3 tab ringkas (`Periode Aktif`/`Riwayat Rekonsiliasi`/`Analisis Lintas Periode`), `activateWorkPeriod` 1-klik, `Edit Rentang` (`CUSTOM` lintas tahun), `Hapus` aman, `PERIODS.label` Plain Text `@`, scoping `Period Switcher` (`PASS`) |
| **8.2** | Carry forward data **`[COMPLETED]`** | `Period_CarryForward.gs` | Pratinjau & salin idempoten record belum `FINAL` + kloning metadata pointer dokumen tanpa mengubah periode asal (panel lipat di Tab `Riwayat Rekonsiliasi`) (`PASS`) |
| **8.3** | Snapshot & penguncian periode **`[COMPLETED]`** | `Period_Snapshot.gs` + guard backend lintas service | Generate `PERIOD_SNAPSHOTS` saat penutupan; fix `exactDataPeriod` anti *double-counting*; tolak mutasi `PERIOD_CLOSED` di backend & UI; reopen khusus Admin wajib alasan (`PASS`) |
| **8.4** | Analisis lintas periode **`[COMPLETED]`** | `Period_Analytics.gs`, tab `Riwayat Periode` Detail 360°, `docs/BUKU_SAKU_PERIODE.md` | Bedakan *Posisi Akhir*, *Pegawai Unik*, & *Aktivitas Verifikasi*; filter `Semua`/`Bulan`/`T1–T4`/`S1–S2`/`Tahun`/`Rentang Kustom` lintas tahun; endpoint publik agregat non-PII; Buku Saku pengguna (`PASS`) |

### Fase 9 — Dashboard & Reporting (5 Modul)
**Tujuan**: KPI real-time, visualisasi tren, filter, drill-down, dan export *read-only* untuk semua role. **Agent Utama**: `11`, `12`. **Status**: **`COMPLETED` (`5/5`, 30 Des 2026; `283/283` mock `PASS`, commit `089455d`, pushed GitHub & GAS DEV `89` file)**. **Catatan**: Kartu KPI opsional *Melewati Target (SLA)* tetap nonaktif menunggu `OPEN-05-SLA`.

| Modul | Pekerjaan | File Utama | Kriteria Penerimaan |
| --- | --- | --- | --- |
| **9.1** | KPI & perhitungan statistik **`[COMPLETED]`** | `Dashboard_Metrics.gs`, `Dashboard_Aggregation.gs`, cache terversi `DB_Repository.gs` | Agregasi terpadu (basis baris layanan/pegawai), invalidasi otomatis via `data_version`, SLA feature-flagged `OPEN-05-SLA` (`PASS`) |
| **9.2** | Dashboard utama **`[COMPLETED]`** | `Dashboard_Service.gs`, `Page_Dashboard.html`, `Styles_Dashboard.html`, `Script_App.html` | Tata letak kompak 3 baris (KPI 5 kolom sejajar, grafik 2 kolom 65%/35% collapsible, tab + aksi 1 baris) (`PASS`) |
| **9.3** | Grafik progres & analisis tim **`[COMPLETED]`** | `Script_Dashboard.html` | Stacked bar 6 tim (4 status aktual + `Perlu Perbaikan`), perbandingan 3 layanan, tren bulanan, & tabel peringkat tim (`PASS`) |
| **9.4** | Filter periode & drill-down **`[COMPLETED]`** | `Component_Navbar.html`, `Component_Table.html`, `Script_App.html`, `App_Router.gs` | `<optgroup>` + dialog `Rentang Kustom...` 1 baris Navbar, drill-down lintas 3 tab + badge & auto-switch, reset `Bersihkan Filter` (`PASS`) |
| **9.5** | Export & laporan **`[COMPLETED]`** | `Report_Service.gs`, `Report_Generator.gs`, `Export_Service.gs`, `Page_Reports.html`, `Script_Reports.html` | CSV UTF-8 BOM anti formula injection + cetak/PDF ber-kop + redaksi kolom RBAC Verifikator + `AUDIT_LOG` `EXPORT` (`PASS`) |

### Fase 10 — Notification & Audit (3 Modul)
**Tujuan**: Pemantauan aktivitas menyeluruh dan pemberitahuan internal in-app (`OPEN-08` email bersifat opsional lanjutan). **Agent Utama**: `13`, `14`. **Status**: **`IMPLEMENTED` (`3/3`, 30 Des 2026; `289/289` mock `PASS`, `100` file di-push ke GAS DEV `23.23.25`, commit `942903e`; menunggu uji manual browser DEV)**.

| Modul | Pekerjaan | File Utama | Kriteria Penerimaan |
| --- | --- | --- | --- |
| **10.1** | Notifikasi internal **`[IMPLEMENTED]`** | `Notification_Service.gs`, `Component_Navbar.html`, `Script_Notifications.html`, `Styles_Notifications.html`, `Page_Notifications.html` (placeholder) | Event revisi/verifikasi/dokumen/kunci/periode/import/keamanan, anti-duplikasi, isolasi 6 tim, **ikon lonceng + popover card Navbar** (menu dihapus dari sidebar), mark read/all, deep-link (`PASS` mock) |
| **10.2** | Audit log & riwayat perubahan **`[IMPLEMENTED]`** | `Audit_Service.gs`, `Audit_Logger.gs`, `Page_Audit.html`, `Script_Audit.html` | Log append-only terfilter, redaksi sensitif/URL Drive, modal diff `Nilai Lama → Nilai Baru`, export CSV UTF-8 BOM khusus Admin tercatat `EXPORT_AUDIT_LOG`, sinkron `Detail 360°` (`PASS` mock) |
| **10.3** | Pengingat, monitoring aktivitas, & UI/UX **`[IMPLEMENTED]`** | `Notification_Trigger.gs`, `Page_Monitoring.html`, `Script_Monitoring.html`, `Component_Form.html`, `Styles_Layout.html`, `Styles_Table.html` | Pengingat faktual (*Single Source of Truth* KPI), `OPEN-05-SLA` nonaktif, `Pusat Monitoring Kinerja` khusus Verifikator (3 Kartu Ringkasan + `Riwayat Log Kinerja Tim`, tanpa tabel kerja redundan), ikon aksi + tooltip anti-clip, pensil sel 6 tim, fullscreen fokus Dashboard tunggal, fix *sticky columns*, digest opsional idempotent tanpa email/auto-trigger (`PASS` mock) |

### Fase 11 — Testing & Deployment (8 Modul)
**Tujuan**: Memvalidasi kualitas menyeluruh dan menyiapkan rilis ke produksi. **Agent Utama**: `15`, `16`, `17`. **Status**: **Pengujian otomatis & audit lokal `11.1`–`11.5 PASS` (ditambah penguatan RouteLeak/Cache/Perf & Import Upsert/RBAC/Hard-Delete 31 Des 2026; regresi penuh `324/324 PASS`, `101` file `dist/`), paket UAT (`11.6`) & runbook PROD/backup/rollback (`11.7`) & sinkronisasi dokumen final (`11.8`) selesai; pelaksanaan UAT manual `NOT RUN` dan *deployment* PROD `BLOCKED` menunggu persetujuan eksplisit & `OPEN-03-PROD`.**

| Modul | Pekerjaan | File Utama | Kriteria Penerimaan |
| --- | --- | --- | --- |
| **11.1** | Integration testing **`[PASS — Otomatis]`** | `tests/integration/_Fase11_Harness.js`, `Test_Fase11_Integration.mock.test.js` | E2E penuh 49 `.gs` lulus dengan data dummy (`2/2 PASS`) |
| **11.2** | Authentication & permission testing **`[PASS — Otomatis]`** | `tests/integration/Test_Fase11_Auth_RBAC.mock.test.js` | 9 role, publik zero-PII, anti-IDOR, isolasi menu, & redaksi CSV (`4/4 PASS`) |
| **11.3** | Import & database testing **`[PASS — Otomatis]`** | `tests/integration/Test_Fase11_Import_DB.mock.test.js` | ≥30 kolom + cari kolom, Plain Text `@` Apr/Sep/Nov, re-import aman (`4/4 PASS`) |
| **11.4** | Verification & period testing **`[PASS — Otomatis]`** | `tests/integration/Test_Fase11_Verification_Period.mock.test.js` | Opsi 1, `FINAL`/reopen, pensil/tooltip, periode lintas tahun & snapshot (`4/4 PASS`) |
| **11.5** | Performance & concurrency testing **`[PASS — Otomatis]`** | `tests/integration/Test_Fase11_Perf_Concurrency_UI.mock.test.js`, `Notification_Trigger.gs` | 12k pegawai + 1k transaksi, cache/`data_version`, `LockService`, audit layout `1280px`/`1440px` (`3/3 PASS`) |
| **11.6** | User Acceptance Testing (UAT) **`[READY / NOT RUN]`** | `docs/UAT_CHECKLIST.md` | Checklist 4 grup peran + defect log + sign-off siap dipakai |
| **11.7** | Deployment production & backup **`[READY / BLOCKED]`** | `docs/DEPLOYMENT_PRODUCTION.md` | Matriks DEV/PROD, runbook, backup/restore, rollback siap (belum dieksekusi ke PROD) |
| **11.8** | Dokumentasi final & serah terima **`[PASS]`** | `docs/*.md`, `docs/BUKU_SAKU_PERIODE.md`, `docs/PANDUAN_IMPORT_DATA.md`, `docs/CHANGELOG.md` | Seluruh dokumentasi selaras 100% dengan kode & hasil pengujian final |
