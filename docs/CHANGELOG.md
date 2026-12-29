# CHANGELOG — Dashboard Mukesra BRIN

Seluruh perubahan penting pada proyek Dashboard Mukesra BRIN dicatat di dokumen ini mengikuti format [Keep a Changelog](https://keepachangelog.com/) dan penomoran versi semantik (*Semantic Versioning*).

---

## [Unreleased]

### Added — Fase 7: Verification & Document Management (`7.1`–`7.6 IMPLEMENTED`) (2026-12-29)
- **Verification Backend (`src/backend/verification/`: `Verification_Validator.gs`, `Verification_Workflow.gs`, `Verification_Finalization.gs`, `Verification_Service.gs`)**: Engine terpadu lintas Pensiun/Mutasi/KP dengan RBAC ketat per tim, 5 status standar (`BELUM_DIVERIFIKASI`, `DALAM_PROSES`, `PERLU_PERBAIKAN`, `TERVERIFIKASI`, `TIDAK_BERLAKU`), alur `requestRevision` → `resubmitVerification` dengan histori `AUDIT_LOG` tanpa menimpa catatan lama, finalisasi `FINAL` (terkunci), dan `reopenRecord` khusus `ADMIN`/`SUPER_ADMIN` dengan alasan wajib.
- **Document Management Drive Privat (`src/backend/documents/`: `Document_Permission.gs`, `Document_Upload.gs`, `Document_Repository.gs`, `Document_Service.gs`)**: Upload PDF/JPG/JPEG/PNG (maks. 10 MB) ke struktur folder privat `{ROOT}/{processType}/{teamCode}/{year}/{nip}` (`Access.PRIVATE`, `Permission.NONE`), penautan `LINK` aman (blokir `javascript:`/`data:`) & `SIMPEG`, serta `replaceDocument` dengan *soft-archive* `DOCUMENT_RECORDS`.
- **Integrasi Core & Frontend (`App_Constants.gs`, `App_Validator.gs`, `App_Router.gs`, `RBAC_Guard.gs`, `Master_Pensiun.gs`, `Styles_Verification.html`, `Page_Verification.html`, `Script_Document.html`, `Script_Verification.html`, `Index.html`, `Component_Table.html`, `Script_App.html`, `Script_MasterData.html`)**: 5 label status bahasa Indonesia baku, tombol `Verifikasi`/`Lihat` di sel tim, tombol `Finalisasi`/`Buka Kunci`, modal verifikasi 3 komponen + timeline riwayat, dan antrean verifikasi berpaginasi.
- **Pengujian**: Menambahkan `tests/unit/Test_Fase7_Verification_Documents.mock.test.js` (`7.1`–`7.7 PASS`); regresi penuh **34 suite: `255/255 PASS`** (`0 fail, 0 skipped`, `5.19 s`); flatten **`71` file** (`1 manifest, 35 .gs, 35 .html`). Belum di-`clasp push` (menunggu persetujuan pengguna).

### Completed — Fase 6 Checkpoint (2026-12-29)
- Seluruh modul Fase 6 (`6.1`–`6.5`) beserta penyempurnaan file besar >12.000 baris, prioritas `PRIMARY`/`PENDUKUNG`, lookup `Database Master Pegawai`, default nilai statis `BUP`/`Perlu Ditinjau`, UX A1–A6, Dashboard Publik bertab B1–B4, wrap text + cache 2 lapis, dan 7 poin penyempurnaan UI/UX/auto-header/real-time SWR resmi dinaikkan ke **`COMPLETED`** (`34/60` modul `COMPLETED`, `249/249` mock `PASS`, flatten `59` file) sebelum memulai Fase 7.

### Added & Refined — 7 Poin UI/UX, Navigasi Ringkas, Auto-Header Excel, & Real-Time Sync (2026-12-29)
- **Pagination Bernomor (`Component_Table.html`, `Styles_Table.html`, `Page_Pegawai.html`, `Script_MasterData.html`, `Page_Import.html`, `Script_Import.html`, `Page_Users.html`, `Script_RBAC.html`)**: Menambahkan `MukesraTable.renderPaginationControls` (`Halaman X dari Y (Z baris)`, `<`/`>`, deretan angka halaman, elipsis `...` bila > 7 halaman, highlight halaman aktif) ke seluruh tabel berpaginasi.
- **Viewport Tabel Tinggi ~10 Baris (`Styles_Table.html`)**: Mengatur `.ui-table-viewport` ke `min-height: clamp(420px, 56vh, 560px); max-height: clamp(500px, 68vh, 760px)` (dengan penyesuaian mobile) dan padding sel ringkas; sticky header & freeze `No`/`NIP`/`Nama` tetap utuh.
- **Splash Verifikasi Sesi (`Script_Auth.html`, `Index.html`, `Styles_Layout.html`, `Script_App.html`)**: Menambahkan `hasStoredSession()`/`isRestoring()` dan `#app-auth-splash` (*"Memverifikasi sesi..."*) agar refresh browser saat sesi aktif tidak menampilkan *flash* Dashboard Publik maupun memanggil `getPublicMonitoringDashboard`.
- **Label Resmi Nama Berkas per Tim (`Component_Table.html`, `Styles_Table.html`)**: Menambahkan sub-header nama berkas resmi dari `DB_Initializer.gs` pada `<th>` dan kartu detail (`Surat Bebas BMN`, `Surat Bebas Temuan`, `Surat Bebas TGR`, `Surat Bebas Laptop Sewa`, `Surat Bebas Sewa Kendaraan`, `SKPP`).
- **Navigasi Ringkas & Migrasi Aksi ke Tab Dashboard (`Component_Sidebar.html`, `Script_Router.html`, `Script_App.html`, `Script_MasterData.html`, `Script_MasterForms.html`)**: Menyembunyikan menu duplikat (`pensiun`, `mutasi`, `mutasi-input`, `kp`, `kp-input`) dari sidebar sambil mempertahankan `Master Pegawai`, `Import & Rekonsiliasi`, dan `Riwayat Import Log` (`switchMainTab('history')`). Memindahkan tombol `+ Tambah Pensiun` (hosting inline `#pensiun-form-panel`), `+ Input Mutasi`, `+ Input KP`, serta banner provisional `OPEN-02` langsung ke tab Dashboard Utama masing-masing.
- **Auto-Detect Baris Header Excel (`Import_Parser.gs`, `Script_Import.html`)**: Menambahkan algoritma skoring `detectImportHeaderRow` / `detectBestHeaderRow_` (20 baris pertama) yang otomatis memilih baris header pada upload & ganti sheet dengan badge `Header terdeteksi otomatis: Baris X` dan tetap mendukung override manual.
- **Real-Time Sync `data_version` + SWR + Force Refresh (`DB_Repository.gs`, `App_Router.gs`, `Master_*.gs`, `Script_App.html`, `Page_Pegawai.html`, `Script_MasterData.html`)**: Counter monotonik `DB_DATA_VER_<ENV>` (`CacheService` + fallback `PropertiesService`), route ringan `getDashboardDataVersion` (`requiresAuth: false`, 0 baca Sheet, 0 PII), `meta.dataVersion`, bypass cache `forceRefresh: true`, tombol `Muat Ulang Data`, serta sinkronisasi SWR saat `visibilitychange` dan interval `45s` (auto-refresh halus bila bersih, banner non-intrusif bila ada perubahan *dirty*).
- **Pengujian**: Menambahkan `tests/unit/Test_Fase6_UI_Nav_AutoHeader_Realtime.mock.test.js` (`T1`–`T8`) dan memperbarui ekspektasi jumlah menu sidebar di `Test_UI_Navigation_Layout` (`13/12/11/5`) & `Test_UI_Responsive_States_App` (`5/12`); regresi penuh **33 suite: `249/249 PASS`** (`0 fail, 0 skipped`, `5.18 s`); flatten **`59` file** (`1 manifest, 27 .gs, 31 .html`). Belum di-`clasp push` (menunggu persetujuan pengguna).

### Added & Optimized — Wrap Text Kolom Panjang & Percepatan Loading Google Sheets (2026-12-29)
- **Wrap Text 2–3 Baris (`Styles_Table.html`, `Styles_Import.html`, `Component_Table.html`, `Script_MasterData.html`, `Script_Import.html`)**: Menambahkan class utility `.ui-cell-wrap`, `.ui-cell-wrap--wide`, dan `.ui-cell-clamp` (`-webkit-line-clamp: 3; white-space: normal; word-break: break-word; overflow-wrap: anywhere`) lengkap dengan tooltip `title` teks penuh pada kolom panjang (`Unit Kerja`/`Existing`, `Instansi Asal`/`Penerima`, `Jabatan`, `Jenis Pemberhentian`, `No. SK`, `Dokumen SK`, `Email`, `Pangkat/Golongan`, `Unor`, `Keterangan`) di seluruh tabel Master & Preview Import tanpa mengganggu freeze kolom `NIP`/`NAMA`.
- **Cache 2 Lapis Ber-Chunk & Auto-Invalidation (`DB_Repository.gs`, `Import_Service.gs`)**: Tier-1 cache memori per-eksekusi (`DB_EXEC_SHEET_CACHE_`) + Tier-2 `CacheService` ber-chunk (`85 KB`/chunk, maks 12 chunk) untuk 6 tabel operasional (`MASTER_PEGAWAI`, `MASTER_PENSIUN`, `MASTER_MUTASI`, `MASTER_KP`, `VERIFICATION_RECORDS`, `PERIODS`; TTL `240s`). Invalidasi otomatis pada seluruh `INSERT`/`UPDATE`/`DELETE`/commit/rollback + counter generasi `DB_PUB_VER_<ENV>` untuk cache publik terisolasi (`PUB_DASH_<ENV>_*`, TTL `180s`).
- **Single-Call KPI Bootstrap, Slim DTO, & Telemetri (`Master_Pensiun.gs`, `Master_Mutasi.gs`, `Master_KP.gs`, `Master_Pegawai.gs`, `App_Router.gs`, `Script_App.html`)**: Menghilangkan baca ulang duplikat di `getPublicMonitoringDashboard`, menambahkan `includeKpi: true` pada `getPensiunList`/`getMutasiList`/`getKPList`, memangkas field internal berat via `slimProcessListItem_()`, menaikkan default pagination tabel menjadi `25` baris/halaman, dan menambahkan `meta.durationMs` + `meta.cache` (`[API_PERF]` / `[DAMUS_PERF]`).
- **Pengujian**: Menambahkan `tests/unit/Test_Fase6_Perf_WrapText.mock.test.js` (`3/3 PASS`); regresi penuh **32 suite: `241/241 PASS`** (`0 fail, 0 skipped`, `4.86 s`); flatten **`59` file** (`1 manifest, 27 .gs, 31 .html`). Belum di-`clasp push` (menunggu persetujuan pengguna).

### Added & Fixed — Penyempurnaan UX Fase 6 (A1–A6) & Dashboard Publik Bertab (B1–B4) (2026-12-28)
- **UJI-01 s.d. UJI-08 PASS** dikonfirmasi pengguna pada lingkungan DEV.
- **A1 (Freeze Ringkas & Toggle)**: Memperkecil lebar sticky `No` (`2.65rem`), `NIP` (`9.75rem`, `ellipsis` + tooltip `title`), `Nama` (`9.5rem`, `ellipsis` + tooltip `title`), serta menambahkan tombol **`Lepas Freeze` / `Bekukan Kolom`** (`.ui-table--unfrozen`) pada `Component_Table.html` & `Page_Pegawai.html`/`Script_MasterData.html`.
- **A2 (Standarisasi Bahasa Indonesia)**: Menyelaraskan label tombol, tab, stepper, header tabel, dan status di `Page_Import.html`, `Component_Table.html`, dan `Page_Pegawai.html`.
- **A3 (Indikator Mode Abaikan Error & Batal)**: Menambahkan `#import-ignore-errors-active-box` dengan badge **`Mode Abaikan Error: AKTIF (X baris peringatan tetap diikutsertakan)`** dan tombol **`Nonaktifkan Mode Abaikan Error`** (`DISABLE_IGNORE_ERRORS` di `Import_Validator.gs`).
- **A4 (Mulai Ulang Import)**: Menambahkan tombol **`Mulai Ulang Import / Ubah Target Data`** (`MukesraImport.resetWizard`) yang tersedia di semua tahap wizard tanpa refresh browser.
- **A5 (Fix Kebocoran Pesan Error Lintas Akun)**: Menambahkan `clearAllSessionUiState_()` di `Script_App.html` yang dipanggil pada logout maupun pergantian akun untuk mereset wizard import, Master Data, Master Forms, RBAC, modal, toast, dan cache tab dashboard.
- **A6 (Detail Pegawai 360° Pop-up Modal)**: Mengubah `#page-pegawai-detail-section` menjadi modal pop-up responsif dengan scroll vertikal, 4 tab (`Ringkasan`, `Pensiun`, `Mutasi`, `KP`), tombol swipe kiri/kanan + gesture sentuh, dan tutup via `×`/backdrop/`Escape` tanpa meninggalkan tabel di belakangnya.
- **B1–B4 (Dashboard Awal Publik & Tab `Pensiun` → `Mutasi` → `KP`)**: Menambahkan endpoint publik read-only **`getPublicMonitoringDashboard`** (`Master_Pensiun.gs`, strict allowlist tanpa `NIP`/`No. HP`/`No. SK`/dokumen, mendukung `CONFIG.PUBLIC_MASK_NAMA`). Halaman awal langsung membuka dashboard bertab (`Master Pensiun` default → `Master Mutasi` → `Master KP`) dengan cache per tab, indikator `Memuat data...`, tombol **`Masuk (Login)`** di navbar (`Component_Navbar.html` + `Styles_Layout.html` + `Page_Login.html`), dan KPI/slot statistik dinamis.
- **Pengujian**: Menambahkan `tests/unit/Test_Fase6_UX_PublicDashboard.mock.test.js` (`6/6 PASS`) & memperbarui `Test_UI_Responsive_States_App.mock.test.js`; regresi penuh **31 suite: `238/238 PASS`** (`0 fail, 0 skipped`, `5.06 s`); flatten **`59` file** (`1 manifest, 27 .gs, 31 .html`). Belum di-`clasp push` (menunggu persetujuan pengguna).

### Fixed & Changed — Fase 6: Validasi Mapping `NIP`, Lockout Nilai Statis, & Urutan Dropdown Target Entitas (2026-12-28)
- **Root Cause & Proteksi Kolom `NIP` (`Script_Import.html`, `Import_Mapping.gs`, `Import_Service.gs`)**: `syncMappingsFromChecklist_()` sebelumnya menulis `nextMaps[srcId][entry.header] = fName` berurutan sehingga kolom non-`nip` (mis. `jenis_pemberhentian`) yang masih memegang `'NIP'` menimpa `'nip'` secara diam-diam dan memicu `MISSING_NIP_MAPPING`. Kini `syncMappingsFromChecklist_()` selalu mengabaikan field dengan nilai statis aktif dan memetakan `'nip'` paling akhir; frontend menambahkan `detectSourceColumnCollisions_()` & `buildTargetMappingsPayload_()`; backend `validateImportMappings()` menerima `targetMappings`, mengembalikan error spesifik **`DUPLICATE_SOURCE_COLUMN_MAPPING`**, serta menambahkan `sanitizeEffectiveMappingsFromTarget_()` pada `handleImportInitBatch_` & `handleImportPreview_`.
- **Lockout Dropdown Saat Nilai Statis Aktif & Peringatan Konflik (`Script_Import.html`, `Styles_Import.html`)**: Ketika checkbox **`Tetapkan Nilai Statis`** aktif pada suatu field/file, dropdown kolom Excel dan checkbox sumbernya otomatis dikosongkan (`""`) serta dinonaktifkan (`disabled = true`), sehingga tidak dapat mengirim kolom `NIP`. Seluruh dropdown unmapped eksplisit default `""` (`— Tidak Dipetakan —`). Menambahkan styling token tema `.import-source-pick-row--conflict`, `.import-source-conflict-warn`, dan `.import-source-pick-row--static-active .ui-select:disabled` (zero hex).
- **Urutan Dropdown `Target Data / Entitas Damus*` (`Page_Import.html`, `Script_Import.html`)**: Diurutkan menjadi **`Master Pensiun` (`PENSIUN`, default)**, **`Master Mutasi` (`MUTASI`)**, **`Master KP` (`KP`)**, **`Master Pegawai` (`PEGAWAI`)** dengan guard UX `TIM_MUKESRA` tetap diarahkan ke `MUTASI`.
- **Sinkronisasi Checklist & Pengujian**: Menyinkronkan checklist saat `roleSel`/`shSel`/`hdrInp` berubah dan setelah `loadPresetsAndEntities_()` selesai. Menambahkan `tests/unit/Test_Import_Mapping_NipFix.mock.test.js` (`3/3 PASS`); regresi penuh **30 suite: `232/232 PASS`** (`0 fail, 0 skipped`, `5.26 s`); flatten **`59` file** (`1 manifest, 27 .gs, 31 .html`). Belum di-`clasp push` ulang (menunggu persetujuan pengguna).

### Removed & Deployed — Hapus Fisik 5 Kolom Legacy & `clasp push` Fase 6 ke GAS DEV (2026-12-28)
- **Penghapusan Fisik 5 Kolom (`DB_Schema.gs`, `Master_Pensiun.gs`, `Master_Mutasi.gs`, `Import_Mapping.gs`, `Import_Service.gs`, `Page_Mutasi.html`, `Script_Import.html`, `Script_MasterData.html`)**: Menghapus `jenis_detail_siasn`, `status_usulan_siasn`, `tmt_berhenti`, `no_pertek` dari `MASTER_PENSIUN` serta `no_sk_mutasi` dari `MASTER_MUTASI` (digantikan oleh `sk_mutasi_url` / `sk_mutasi_doc_id`). Preset `BUILTIN-MUTASI-EXCEL` kini memetakan `'DOKUMEN SK MUTASI': 'sk_mutasi_url'`.
- **Migrasi Spreadsheet DEV (`DB_Migration.gs`)**: Menambahkan `dropApprovedLegacyColumnsDev(options)` (hapus dari kanan ke kiri, terapkan ulang format Plain Text `'@'`, idempoten, ditolak di `PROD`, mendukung `dryRun`) dan fungsi publik 1-klik **`runDropLegacyColumnsDev()`** untuk Apps Script Editor DEV (tidak ditambahkan ke registry default agar baseline `20261223_001` tetap utuh).
- **Pengujian & Deployment DEV**: Menambahkan uji `T6` pada `Test_Import_SchemaAudit_And_StaticDefaults.mock.test.js` dan memperbarui 3 file test lama (`Test_Import_Enhancements_Rollback`, `Test_Master_Frontend_E2E`, `Test_Master_Process_Services`); regresi penuh **29 suite: `229/229 PASS`** (`0 fail, 0 skipped`, `5.23 s`); flatten **`59` file**; **`clasp push --force` SUKSES (`Pushed 59 files at 15.26.11.`)** ke GAS DEV.

### Added & Changed — Fase 6 Penyesuaian Skema Kolom Utama & Default Nilai File `JENIS PEMBERHENTIAN` (2026-12-28)
- **Audit & Penyelarasan Kolom Utama (`Script_MasterData.html`, `Import_Mapping.gs`, `docs/DATABASE.md`)**: Menyelaraskan tabel harian & checklist mapping utama menjadi **10 kolom Master Pensiun** (`NO`, `NIP`, `NAMA`, `NO HP`, `JENIS PEMBERHENTIAN`, `TMT PENSIUN`, `INSTANSI ASAL`, `UNIT KERJA`, `LKSDM`, `NO SK PENSIUN`) dan **12 kolom Master Mutasi** (`NO`, `NIP`, `NAMA`, `NO HP`, `JABATAN`, `INSTANSI PENERIMA`, `TMT MUTASI`, `TMT SK PEMBERHENTIAN`, `INSTANSI ASAL`, `UNIT KERJA EXISTING`, `LKSDM`, `DOKUMEN SK MUTASI`). Kolom tambahan/SIASN tetap aman di `DB_Schema.gs` (belum dihapus fisik menunggu persetujuan audit) dan ditempatkan di bagian *collapsible* **"Kolom Tambahan / SIASN"** pada Langkah 2 Import.
- **Nilai Tetap / Default per File (`Import_Mapping.gs`, `Import_Reconciliation.gs`, `Import_Service.gs`, `Styles_Import.html`, `Script_Import.html`)**: Menambahkan profil sumber **`NOMINATIF_PROYEKSI_BUP`** (saran otomatis `'BUP'`, tetap dapat diubah admin) dan opsi checkbox **`"Tetapkan Nilai Statis (Berlaku untuk Semua Baris di File Ini)"`** untuk `jenis_pemberhentian` serta kolom kategori/status serupa (`jenis_kp`, `status_kepegawaian`, `instansi_asal`, `instansi_penerima`). **Aturan ketat:** file pensiun non-`NOMINATIF_PROYEKSI_BUP` tanpa kolom `JENIS PEMBERHENTIAN` dan tanpa nilai statis **tidak pernah** otomatis menjadi `'BUP'`, melainkan ditandai **`'Perlu Ditinjau'`**. Seluruh nilai default file ditandai badge **`Default File: ...`** pada preview dan dicatat ke `IMPORT_LOG.source_files_json`, `summary_notes`, serta `rollbackMeta`.
- **Pengujian**: Menambahkan `Test_Import_SchemaAudit_And_StaticDefaults.mock.test.js` (`4/4 PASS`); regresi penuh **29 suite: `228/228 PASS`** (`0 fail, 0 skipped`, `5.04 s`); flatten **`59` file** (`1 manifest, 27 .gs, 31 .html`).

### Added & Fixed — Fase 6 Lanjutan: Lookup Otomatis `Database Master Pegawai` & Retensi Scroll/Posisi Kolom (2026-12-28)
- **Lookup `Database Master Pegawai` (`Import_Mapping.gs`, `Import_Reconciliation.gs`, `Import_Service.gs`, `Page_Import.html`, `Script_Import.html`)**: Menambahkan sumber referensi bawaan `__DB_MASTER_PEGAWAI__` (`IMPORT_MASTER_PEGAWAI_LOOKUP_MAP`) untuk import **Master Pensiun**, **Master Mutasi**, dan **Master KP** (read-only batch 1× terindeks NIP string). Prioritas pengisian: `1. PRIMARY` → `2. PENDUKUNG` → `3. Database Master Pegawai` (bisa diaktifkan global maupun per kolom di checklist mapping, termasuk override DB-only). Field wajib seperti `nama` dapat dipenuhi dari DB lookup; nilai terisi otomatis bertanda badge `DB Pegawai`; NIP yang tidak ditemukan tidak menyebabkan crash dan menampilkan status informatif `NIP belum ada di Master Pegawai`.
- **Retensi Scroll, Posisi Kolom, & Partial DOM Update (`Component_Table.html`, `Styles_Table.html`, `Styles_Import.html`, `Script_Import.html`, `Script_MasterData.html`, `Script_MasterForms.html`, `Script_RBAC.html`)**: Menambahkan utilitas global `window.MukesraScrollState` (`capture`, `restore`, `preserve`, `flashElement` dengan sinkron + `requestAnimationFrame`). Memperbaiki `Component_Table.markDirty_()` agar memperbarui `.ui-table-dirty-slot`, kelas baris kotor, dan badge `"Diubah"` secara *in-place* tanpa membuat ulang `.ui-table-viewport` (menghilangkan reset `scrollLeft`/`scrollTop` saat edit sel). Menerapkan *in-place DOM patch* dan highlight singkat pada `moveSource()`, `modeSel`, toggle DB lookup, serta resolusi konflik satu baris; memperbaiki `hdrInp` agar mempertahankan `sourceMode` & `priorityOrder`; mempertahankan halaman aktif pada `updateMasterPegawai`; dan membungkus render ulang tabel dengan `MukesraScrollState.preserve()`.
- **Pengujian**: Menambahkan `Test_Import_DbLookup_And_ScrollState.mock.test.js` (`6/6 PASS`); regresi penuh **28 suite: `224/224 PASS`** (`0 fail, 0 skipped`, `5.17 s`); flatten **`59` file** (`1 manifest, 27 .gs, 31 .html`).

### Added & Fixed — Fase 6: Sinkronisasi Kolom Master Data, Prioritas PRIMARY/PENDUKUNG, Checklist Mapping, Update Parsial, Abaikan Error, & Rollback Import Log (2026-12-28)
- **Root Cause Kolom Master Tidak Lengkap**: `Page_Pegawai.html`/`Script_MasterData.html` hanya merender 5 dari 13 kolom bisnis `MASTER_PEGAWAI`; `Component_Table.html` mengabaikan `opts.columns` dan meng-hardcode `unit_kerja` + `lksdm` sehingga kolom spesifik Pensiun/Mutasi/KP tersembunyi (dan `unit_kerja_existing` pada Mutasi tampil `-`).
- **Master Data Full Columns (`Page_Pegawai.html`, `Script_MasterForms.html`, `Component_Table.html`, `Script_MasterData.html`)**: Menampilkan seluruh 13 kolom bisnis `MASTER_PEGAWAI`, menambahkan dukungan `opts.columns` dinamis pada `Component_Table.html` (termasuk detail view & export CSV), dan memasang definisi kolom penuh `DB_Schema.gs` untuk Master Pensiun, Mutasi, dan KP.
- **Prioritas `PRIMARY` vs `PENDUKUNG` & Reorder (`Import_Parser.gs`, `Import_Reconciliation.gs`, `Script_Import.html`)**: Menambahkan tombol ↑ Naik / ↓ Turun (`priorityOrder`), isolasi file `PENDUKUNG` (orphan & invalid di-skip, tidak menambah baris), dan merge multi-`PRIMARY` dengan prioritas teratas menang + pengisian kolom kosong lintas sumber.
- **UI Checklist Mapping Dinamis & Mode Update Parsial (`Import_Mapping.gs`, `Page_Import.html`, `Styles_Import.html`, `Script_Import.html`)**: Sinkronisasi kolom target dari `getDynamicImportTargetEntities()` (`DB_Schema.gs`), checkbox kolom & checkbox pemilihan file sumber, indikator visual terang/aktif (`--active`) vs abu-abu/redup (`--mapped`), pilihan **Mode 1 (Data Awal)** vs **Mode 2 (Update Data)** + checkbox **"Sinkronkan ke data NIP yang di database"** untuk update parsial lintas 4 entitas.
- **Abaikan Error & Rollback Penuh Import Log (`Import_Validator.gs`, `Import_Service.gs`, `DB_Repository.gs`, `Master_Pensiun.gs`, `RBAC_Guard.gs`)**: Menambahkan aksi `IGNORE_ERRORS_IMPORT_ALL` (tercatat di `IMPORT_LOG` & `AUDIT_LOG`), sheet tersembunyi non-kanonik `_IMPORT_ROLLBACK_LOG` (`META`, `INSERTED_IDS`, `AUTO_PEGAWAI_IDS`, `UPDATED_SNAPSHOTS`, split `45.000` char/sel), helper `dbHardDeleteRowsByIds`/`dbRestoreRowsFromSnapshots`, proteksi rollback record `FINAL`/terverifikasi, serta tombol aksi `Detail`, `Edit`, dan `Hapus/Rollback` terlindungi RBAC (`updateImportLogMetadata`, `deleteImportBatchAndRollback`).
- **Pengujian**: Menambahkan `Test_Import_Enhancements_Rollback.mock.test.js` (`5/5 PASS`); regresi penuh **27 suite: `218/218 PASS`** (`0 fail, 0 skipped`, `5.12 s`); flatten **`59` file** (`1 manifest, 27 .gs, 31 .html`).

### Fixed & Changed — Fase 6: File Besar (>12.000 Baris), HTTP 400, Chunked Staging, & Mode Enrichment (2026-12-28)
- **Root Cause**: (1) `Script_Import.html` mengirim seluruh baris (termasuk kolom tak termapping) dari semua file dalam satu RPC `importPreview`, serta `Import_Service.gs` mengembalikan seluruh `items[]` sekaligus dan memakai `CacheService` (batas `1,6 MB`), memicu HTTP 400; (2) `Import_Parser.gs` memiliki batas statis `2.000` baris/sumber (`3.000` total, `5 MB`); (3) belum ada mode `ENRICHMENT` fill-empty-only untuk menggabungkan file pelengkap dengan jumlah baris berbeda.
- **Chunked Staging (`DB_Repository.gs`, `Import_Service.gs`, `RBAC_Guard.gs`)**: Menambahkan helper sheet sementara tersembunyi non-kanonik `_IMPORT_STAGING_CHUNKS` (split otomatis `45.000` karakter/sel, Plain Text `'@'`, di bawah `LockService`; 17 sheet kanonik tidak berubah), status `STAGING`, commit slice `2.000` baris, paginasi preview (`50` baris/hal), serta 4 endpoint baru (`importInitBatch`, `importUploadChunk`, `importFinalizePreview`, `getImportPreviewPage`).
- **Batas Baru & Enrichment (`Import_Parser.gs`, `Import_Mapping.gs`, `Import_Reconciliation.gs`)**: Menaikkan batas ke `25 MB` client (`5 MB` fallback server), `25.000` baris/sumber, `50.000` total, chunk `500` baris (maks `1.000`); menambahkan `IMPORT_SOURCE_MODES` (`PRIMARY`/`ENRICHMENT`) fill-empty-only dengan tagging `'ENRICHMENT:' + sourceRole` (termasuk perbaikan early-return saat `nonEmpty.length === 1`), membiarkan baris `PRIMARY` tanpa pasangan tetap valid, dan melewati NIP orphan `ENRICHMENT` tanpa error.
- **UI & Error Classification (`Script_API.html`, `Styles_Import.html`, `Page_Import.html`, `Script_Import.html`)**: Menambahkan progress bar chunk upload + tombol batal (auto-`cancelImportBatch`), kontrol paginasi preview Step 3, dropdown `PRIMARY`/`ENRICHMENT`, alias auto-suggest tambahan, proyeksi kolom termapping saja, serta klasifikasi error transport eksplisit (`HTTP 400`/`413`, timeout GAS, auth `401`/`403`, jaringan) beserta log non-PII `[MUKESRA_RPC_FAILURE]`.
- **Pengujian**: Menambahkan `Test_Import_LargeFile_Enrichment.mock.test.js` (`6.L-1`, `6.L-2`) dan memperbarui batas uji `6.1-A2` ke `26 MB`. Regresi penuh **26 suite: `213/213 PASS`** (`0 fail, 0 skipped`, `5.05 s`); flatten **`59` file** (`1 manifest, 27 .gs, 31 .html`).

### Added — Fase 6 Modul 6.1–6.5: Import & Reconciliation (2026-12-28)
- **Penutupan Fase 5**: Commit checkpoint **`8342b05`** (`docs(fase-5): finalize Fase 5 COMPLETED checkpoint before Fase 6`).
- **Backend (`src/backend/import/`)**: Menambahkan `Import_Parser.gs` (`6.1` pure-JS `.xlsx` parser via `Utilities.unzip`, NIP string safety, tanggal Excel/ID, deteksi formula error), `Import_Mapping.gs` (`6.2` auto-suggest, validasi duplikat/wajib, `OPEN-04`, CRUD preset di `CONFIG`), `Import_Reconciliation.gs` (`6.3` matching/merging berbasis NIP dengan provenance & read-only enrichment), `Import_Validator.gs` (`6.4` validasi ulang, kunci `FINAL`/`PERIOD_CLOSED`, resolusi per baris/per field/massal), dan `Import_Service.gs` (`6.5` `CacheService` chunked staging, `LockService`, idempotency, batch write, `IMPORT_LOG` & `AUDIT_LOG`). Tanpa menambah sheet ke-18.
- **Hook Aditif**: `Master_Pensiun.gs` (`ensureInitialVerificationRecordsBatch_`), `RBAC_Guard.gs` (route Fase 6 + resolusi otoritatif `IMPORT_LOG.process_type` anti-spoofing), `App_Router.gs`, `Index.html`, `Script_App.html`.
- **Frontend**: Menambahkan `Styles_Import.html`, `Page_Import.html`, dan `Script_Import.html` (4-step wizard, browser `.xlsx` parser + server fallback, diff side-by-side, perlindungan double-submit, tab Riwayat Import Log; bebas hex & `innerHTML`).
- **Pengujian**: Menambahkan 4 suite baru (`Test_Import_Parser_Mapping`, `Test_Import_Reconciliation_Validator`, `Test_Import_Commit_Service`, `Test_Import_Frontend_E2E`); regresi penuh **25 suite: `211/211 PASS`** (`0 fail, 0 skipped`); flatten **`59` file** (`1 manifest, 27 .gs, 31 .html`). Status Fase 6: **`PARTIALLY COMPLETED`** (menunggu `clasp push` & Manual Test Live GAS DEV `TC-IMP-6.1-03`–`6.5-03`).

### Completed — Fase 5 Modul 5.1–5.6: Master Data Management (`TC-MST-5.1-03`–`5.6-03` Run #2) (2026-12-27)
- Mengonfirmasi kelulusan Manual Re-Test Run #2 di Web App DEV pasca-bugfix serialisasi `Date` Sheets: `Master Pensiun`, `Master Mutasi`, `Master KP` (provisional `OPEN-02`), dan `Detail Pegawai 360°` (NIP `197001011995031000`) seluruhnya **`PASS`**, serta verifikasi RBAC backend `bmnp.verif1` pada Console iframe `userHtmlFrame` **`5/5 PASS` (`RBAC_FORBIDDEN`)**.
- Menaikkan **Modul 5.1–5.6** dan seluruh **Fase 5 — Master Data Management (`6/6`, dengan `5.5` tetap tercatat provisional `OPEN-02`)** menjadi **`COMPLETED`** (total **`29/60`** modul `COMPLETED`) beserta commit checkpoint Git lokal.

### Fixed — Fase 5 Bugfix Serialisasi `Date` Google Sheets & Unhandled Promise Rejection (2026-12-26)
- **Root Cause (`Respons server tidak valid.`)**: `DB_Schema.gs` tidak mengonversi objek `Date` native yang dikembalikan Google Sheets `getValues()` untuk kolom `DATE`/`TIMESTAMP` (`tmt_pensiun`, `tmt_mutasi`, `tmt_kp`, `tmt_golongan`, `created_at`, dll.), sehingga `google.script.run` diam-diam mengembalikan `null`.
- **`src/backend/database/DB_Schema.gs`**: Menambahkan `formatDbDateValue_(value, dateOnly)` (cross-realm safe, format ISO-8601 WIB) dan menerapkannya pada `serializeRecordToRow()` & `deserializeRowToRecord()` untuk kolom `DATE`/`TIMESTAMP` tanpa mengubah `getDbPlainTextColumns()`.
- **`src/backend/core/App_Response.gs` & `src/backend/core/App_Router.gs`**: Menambahkan defense-in-depth `sanitizeForGasRpc(value, depth)` pada keluaran akhir `dispatchApiRequest()` agar seluruh respons RPC bebas `Date`/`undefined`/`NaN`/`function`.
- **`src/frontend/scripts/Script_MasterData.html`**: Menambahkan `ignoreHandledRejection_()` pada pemanggilan fire-and-forget route/event/retry untuk menghilangkan `Uncaught (in promise) MukesraApiError` di Console.
- **Pengujian**: Menambahkan regression test `C3` (`Test_DB_Schema_Config.mock.test.js`) dan `5.1-5.6-E1` (`Test_Master_Process_Services.mock.test.js`) yang mensimulasikan auto-parse `Date` Google Sheets dan penegakan `RBAC_FORBIDDEN` untuk `bmnp.verif1`. Regresi **21 suite: `197/197 PASS`** (`0 fail`); rebuild `dist/` **`51` file** (`1 manifest, 22 .gs, 28 .html`). Status Modul `5.1`–`5.6`: tetap **`IMPLEMENTED`** menunggu Manual Re-Test Run #2 pasca-`clasp push`.

### Added — Fase 5 Modul 5.1–5.6: Master Data Management (2026-12-25)
- **Backend (`src/backend/master-data/`)**: Menambahkan `Master_Pegawai.gs` (`5.1` & `5.6` `getPegawaiDetail` 360°), `Master_Pensiun.gs` (`5.2` + helper bersama anti-duplikasi & pembuatan 6 baris `VERIFICATION_RECORDS`), `Master_Mutasi.gs` (`5.3`–`5.4` auto-fill NIP), dan `Master_KP.gs` (`5.5` provisional `OPEN-02` + `CONFIG.KP_REQUIRED_TEAMS` dinamis). Tanpa mengubah skema 17 sheet `DB_Schema.gs`.
- **Frontend**: Menambahkan `Page_Pegawai.html`, `Page_Pensiun.html`, `Page_Mutasi.html`, `Page_KP.html`, `Script_MasterData.html`, dan `Script_MasterForms.html` (bebas hex, anti-XSS `textContent`, anti-double-submit, konfirmasi modal).
- **Hook Aditif**: `App_Router.gs`, `Component_Table.html` (selaraskan `BAGIAN_GAJI` & hoist `readTeamVerif_`), `Script_Router.html`, `Index.html`, `Script_App.html`.
- **Pengujian**: Menambahkan 3 suite test (`Test_Master_Pegawai`, `Test_Master_Process_Services`, `Test_Master_Frontend_E2E`); regresi penuh 21 suite **`195/195 PASS`** (`0 fail`); flatten **`1 manifest, 22 .gs, 28 .html` (`51` file)**. Status Modul `5.1`–`5.6`: **`IMPLEMENTED`** (`TC-MST-5.1-03`–`5.6-03` `NOT RUN`).

### Completed — Fase 4 Modul 4.2–4.5 & Penutupan Fase 4: UI/UX Design System (2026-12-25)
- Mengonfirmasi kelulusan seluruh pengujian manual browser **`TC-UI-4.2-03` s.d. `TC-UI-4.5-03`** di Web App DEV.
- Menaikkan **Modul 4.2–4.5** dan seluruh **Fase 4 — UI/UX Design System (`5/5`)** menjadi **`COMPLETED`** (total **`23/60`** modul `COMPLETED`) beserta commit checkpoint Git lokal.

### Added — Fase 4 Modul 4.2–4.5: UI/UX Design System Lengkap (2026-12-25)
- **4.2 (Sidebar, Navbar, Layout, & Router)**: Menambahkan `Styles_Layout.html`, `Component_Sidebar.html` (`window.MukesraSidebar`), `Component_Navbar.html` (`window.MukesraNavbar`), `Script_Router.html` (`window.MukesraRouter`), serta pembaruan aditif `Script_Auth.html` (`activePeriod` + `getActivePeriod()`).
- **4.3 (Button, Card, Modal, & Form)**: Menambahkan `Styles_Components.html`, `Component_Modal.html` (`window.MukesraModal`), dan `Component_Form.html` (`window.MukesraForm` termasuk validasi `NIP`/URL/email & kontrol verifikasi `OPEN-01`).
- **4.4 (Spreadsheet Table)**: Menambahkan `Styles_Table.html` dan `Component_Table.html` (`window.MukesraTable` dengan 16 fitur wajib, *Mode Detail Pegawai* 6 kartu tim, RBAC kolom, proteksi `ARSIP`/`FINAL`, dan CSV Plain Text NIP/No HP/LKSDM).
- **4.5 (Responsive, Loading, Toast, & App Wiring)**: Menambahkan `Styles_Responsive.html`, `Component_Loading.html` (`window.MukesraLoading`), `Component_Toast.html` (`window.MukesraToast`), `Script_App.html` (`window.MukesraApp`), dan wiring `Index.html`.
- Menambahkan 4 suite uji mock (`Test_UI_Navigation_Layout`, `Test_UI_Components_Modal_Form`, `Test_UI_Spreadsheet_Table`, `Test_UI_Responsive_States_App`); regresi penuh 18 suite **`185/185 PASS`** (`0 fail`); audit anti-hex `src/` & `0` duplikat DOM `id` `PASS`; flatten **`1 manifest, 18 .gs, 22 .html` (`41` file)**. Status Modul 4.2–4.5: **`IMPLEMENTED`** (`TC-UI-4.2-03`–`4.5-03` `NOT RUN`).

### Completed — Fase 4 Modul 4.1: Theme & Color Palette Terpusat (`TC-UI-4.1-05`) (2026-12-25)
- Mengonfirmasi kelulusan verifikasi visual & DevTools Console di Web App DEV **`TC-UI-4.1-05`** (`allTokensPass: true`, `allStylesLoaded: true`, `bodyFontPass: true`, kontras & navigasi keyboard jelas, `0` error merah di Console).
- Menaikkan **Modul 4.1** menjadi **`COMPLETED`** (`5/5` kategori uji `PASS`, total **`19/60`** modul `COMPLETED`) beserta commit checkpoint Git lokal.

### Added — Fase 4 Modul 4.1: Theme & Color Palette Terpusat (2026-12-25)
- Menambahkan `src/frontend/styles/Styles_Theme.html` (`<style id="styles-theme">`, *Single Source of Truth* seluruh warna hex sesuai `ADR-006`: 12 token wajib `docs/UI_GUIDELINES.md` Bagian 2 + token brand interaktif, netral, 5 paket status badge WCAG AA `≥ 4.5:1`, tipografi `≥ 14px`, spacing, radius, shadows, focus ring, transisi, & z-index).
- Menambahkan `src/frontend/styles/Styles_Base.html` (`<style id="styles-base">`, `0` kode warna hex: reset `box-sizing`, `[hidden]`, tipografi dasar, normalisasi form/tabel, `:focus-visible`, `.sr-only`, `prefers-reduced-motion: reduce`, utilitas teks semantik, & `.status-badge--*`). Tanpa mengubah `Index.html` atau file `.gs`/`.html` lama.
- Menambahkan `tests/unit/Test_Styles_Theme_Base.mock.test.js` (`8/8 PASS`: validasi token wajib, kontras WCAG AA 20 pasangan `≥ 4.5:1`, audit anti-hex seluruh `src/`, render `doGet()` & `0` duplikat DOM `id`); regresi 14 suite **`168/168 PASS`**; flatten `1 manifest, 18 .gs, 9 .html` (`28` file).
- Status Modul 4.1: **`IMPLEMENTED`** (`TC-UI-4.1-05` visual Web App DEV `NOT RUN`).

### Completed — Fase 3 Modul 3.5 & Penutupan Fase 3: Smoke Test Live GAS DEV (`TC-RBAC-3.5-05`) (2026-12-25)
- Mengonfirmasi kelulusan Live GAS DEV **`TC-RBAC-3.5-05`** (seluruh 5 cek `runSmokeTestModul35()` `pass: true` + regresi Web App DEV bersih dengan `0` error Console).
- Menaikkan **Modul 3.5** dan seluruh **Fase 3 — Authentication & Authorization (`5/5`)** menjadi **`COMPLETED`** (`5/5` kategori uji `PASS`, total **`18/60`** modul `COMPLETED`).

### Added — Fase 3 Modul 3.5: Pembatasan Akses Menu, Data, & Kolom (2026-12-25)
- Menambahkan `src/backend/authorization/RBAC_Guard.gs` (hook global `authorizeApiRequest()` fail-closed 6 lapis sesuai `PERMISSIONS.md` Bagian 7: sesi, user aktif, role/action, `PERIOD_CLOSED`, `RECORD_FINALIZED_LOCKED`, `RBAC_COLUMN_FORBIDDEN`, dynamic `IMPORT_MUTASI`/`PENSIUN` & `SK_DOCUMENTS`/`DOCUMENTS`, alias `reason` untuk `REOPEN`, helper `guardMenuAndPageAccess`, `getRecordEditPermissionsMetadata`, `assertMutablePeriodAndRecord`, `assertAuthorizedRequest`). Tanpa mengubah file `.gs`/`.html` lama.
- Menambahkan `tests/unit/Test_RBAC_Guard.mock.test.js` (`8/8 PASS`); regresi 13 suite **`160/160 PASS`**; flatten `1 manifest, 18 .gs, 7 .html` (`26` file).
- Status Modul 3.5: **`IMPLEMENTED`** (`TC-RBAC-3.5-05` Live GAS DEV `NOT RUN`).

### Completed — Fase 3 Modul 3.4: Manajemen Pengguna (`TC-RBAC-3.4-05`) (2026-12-25)
- Mengonfirmasi kelulusan Live GAS DEV **`TC-RBAC-3.4-05A`** (run pertama tanpa hambatan; re-run `08:31:43` `3/7` murni karena duplikat `smoke.user34` eksisting) dan **`TC-RBAC-3.4-05B`** (langkah 1–7, `0` error Console).
- Menaikkan **Modul 3.4** menjadi **`COMPLETED`** (`5/5` kategori uji `PASS`, total **`17/60`** modul `COMPLETED`, `TC-RBAC-03` → `PASS`) beserta commit checkpoint Git lokal.

### Added — Fase 3 Modul 3.4: Manajemen Pengguna (2026-12-24)
- Memperluas `src/backend/authorization/RBAC_Service.gs` dengan `listManagedUsers`, `createManagedUser`, `updateManagedUser`, `toggleManagedUserStatus` serta route `getUserList`, `createUser`, `updateUser`, `toggleUserStatus` (`OPEN-06`: guard `ADMIN` tak boleh kelola `SUPER_ADMIN`, optimistic locking `VERSION_CONFLICT`, cabut sesi seketika saat `NONAKTIF`, audit `USER_CHANGE` tanpa password/hash/salt).
- Menambahkan `src/frontend/pages/Page_Users.html`, `src/frontend/scripts/Script_RBAC.html` (bebas kode hex, anti-XSS `textContent`), serta edit aditif `Script_Auth.html` (ekspos `permissions`/`allowedMenus`) dan `Index.html`.
- Menambahkan `tests/unit/Test_User_Management.mock.test.js` (`8/8 PASS`); regresi 12 suite **`152/152 PASS`**; flatten `1 manifest, 17 .gs, 7 .html`.
- Status Modul 3.4: **`IMPLEMENTED`** (`TC-RBAC-3.4-05` Manual Test Live GAS DEV `NOT RUN`).

### Completed — Fase 3 Modul 3.3: Smoke Test Live GAS DEV `TC-RBAC-3.3-04` (2026-12-24)
- Mengonfirmasi seluruh pengujian Live GAS DEV Modul 3.3 **`PASS`** (342 baris `ROLE_PERMISSIONS` ter-seed di `DB_MUKESRA_DEV`).
- Menaikkan **Modul 3.3** menjadi **`COMPLETED`** (`4/4` kategori uji `PASS`, total **`16/60`** modul `COMPLETED`; `TC-AUTH-02` → `PASS`).

### Added — Fase 3 Modul 3.3: Role-Based Access Control (2026-12-24)
- Menambahkan `src/backend/authorization/RBAC_Permissions.gs` (9 role, 342 baris kanonik `ROLE_PERMISSIONS` = `9×38` operasi, 16 menu dinamis dengan `OPEN-02` pada KP) dan `src/backend/authorization/RBAC_Service.gs` (`ensureRolePermissionsSeeded` idempoten, cache referensi `DB_Repository`, toggle `OPEN-06-IMPORT`, `evaluateRoleAccess` fail-closed + `RBAC_COLUMN_FORBIDDEN` lintas tim, `canManageTargetUserRole`, route `checkAccess` & `getRolePermissions` khusus `SUPER_ADMIN`).
- Edit aditif: `App_Router.gs` (+3 baris pemanggil `registerRbacRoutes`) dan `Auth_Service.gs` (+7/-2 baris pengisian `permissions` & `allowedMenus` pada respons sesi).
- Menambahkan `tests/unit/Test_RBAC.mock.test.js` (`9/9 PASS`); regresi 11 suite **`144/144 PASS`**; flatten `1 manifest, 17 .gs, 5 .html`.
- Status Modul 3.3: **`IMPLEMENTED`** (`TC-RBAC-3.3-04` Live GAS DEV `NOT_TESTED`).

### Completed — Fase 3 Modul 3.2: Smoke Test Live GAS DEV `TC-AUTH-3.2-05B` (2026-12-24)
- Mengonfirmasi keberhasilan uji UI Web App DEV (`TC-AUTH-3.2-05B`, termasuk buka tab baru & sinkronisasi logout lintas tab via `localStorage` Opsi B) bersama `TC-AUTH-3.2-05A` (`7/7 PASS`).
- Menaikkan **Modul 3.2** menjadi **`COMPLETED`** (`5/5` kategori uji `PASS`, total **`15/60`** modul `COMPLETED`).

### Changed — Fase 3 Modul 3.2: Persistensi Sesi Lintas Tab (Opsi B) & `TC-AUTH-3.2-05A` `PASS` (2026-12-24)
- Mengubah penyimpanan token klien di `src/frontend/scripts/Script_Auth.html` dari `sessionStorage` menjadi **`localStorage`** (dengan fallback `sessionStorage`/memori jika diblokir) serta menambahkan sinkronisasi login/logout lintas tab melalui event `storage`, sesuai persetujuan pengguna (**Opsi B**). Memperbarui `docs/PERMISSIONS.md` & `docs/DECISIONS.md` (`ADR-011`).
- Memperluas `tests/unit/Test_Auth_Service.mock.test.js` (`18/18 PASS`: tambah uji `C5` lintas tab baru, sinkronisasi logout/login, & fallback `sessionStorage`); regresi 10 suite **`135/135 PASS`**, flatten `1 manifest, 15 .gs, 5 .html`.
- Mencatat hasil Live GAS DEV **`TC-AUTH-3.2-05A` = `7/7 PASS`** pada `DB_MUKESRA_DEV`; status Modul 3.2 tetap **`IMPLEMENTED`** menunggu re-push & uji tab baru **`TC-AUTH-3.2-05B`**.

### Added — Fase 3 Modul 3.2: Login dan Validasi Akses (2026-12-24)
- Menambahkan `Auth_Session.gs` (token sesi 64 hex di `CacheService`, hook `authenticateSessionToken` fail-closed dengan verifikasi ulang akun/role, sliding refresh, pembatas 5 login gagal/15 menit), `Auth_Service.gs` (route `loginUser`, `logoutUser`, `getSessionContext`, audit `LOGIN`/`LOGIN_FAILED`/`LOGOUT`, `last_login_at`), `Page_Login.html`, `Script_Auth.html` (`window.MukesraAuth`), dan `Styles_Login.html` (tanpa hex).
- Perubahan aditif: `App_Router.gs` (+4 baris pemanggil `registerAuthRoutes`) dan `Index.html` (+2 baris include).
- Menambahkan `tests/unit/Test_Auth_Service.mock.test.js` (`17/17 PASS`); regresi 10 suite **`134/134 PASS`**; flatten `15 .gs, 5 .html`.
- Status Modul 3.2: **`IMPLEMENTED`** (`TC-AUTH-3.2-05` Live GAS DEV `NOT_TESTED`).

### Completed — Fase 3 Modul 3.1: Smoke Test Live GAS DEV (`TC-AUTH-3.1-04`) (2026-12-24)
- Memverifikasi `clasp push` 16 file dari `D:\MUKESRA\dist` ke lingkungan GAS DEV dengan akses Spreadsheet `DB_MUKESRA_DEV` & Web App tetap Restricted/**`MYSELF`**.
- Mencatat hasil **`PASS`** untuk `TC-AUTH-3.1-04A` (`runSmokeTestModul31()` `7/7 PASS` read-only: `SHEET_PROVISIONAL`, 3 akun aktif valid `noLeak=true`, tolak `bmnp.nonaktif` `AUTH_USER_INACTIVE`, tolak password salah/user tak dikenal `AUTH_INVALID_CREDENTIALS`, `reverifyUserIdentityById`/lookup, `WORKSPACE_SSO` fail-closed & `routerReady=true`) dan `TC-AUTH-3.1-04B` (**Cek Koneksi Backend**: `Router siap | REQ-20261224-4E1AD379`).
- Menaikkan status **Modul 3.1** dari `IMPLEMENTED` menjadi **`COMPLETED`** (`4/4` kategori uji `PASS`, 12 kriteria DoD terpenuhi; total **`14/60`** modul `COMPLETED`).

### Added — Fase 3 Modul 3.1: Identifikasi Akun Pengguna (2026-12-24)
- Menambahkan `src/backend/auth/Auth_Identity.gs` (Provisional Sheet Auth `ADR-011` + abstraksi provider `SHEET_PROVISIONAL` dan stub fail-closed `WORKSPACE_SSO` untuk `OPEN-03-PROD`, `generatePasswordSalt`, `validatePasswordStrength`, `computePasswordHash` reuse `computeSaltedSha256Hex_()` dari `DB_Initializer.gs`, `createPasswordCredential`, `verifyPasswordAgainstHash` constant-time compare, `sanitizeUserIdentity`, `findUserByUsername`/`findUserById`/`findUserByEmail`, `assertUserAccountActive`, `identifyUser`, dan `reverifyUserIdentityById`).
- Menambahkan `tests/unit/Test_Auth_Identity.mock.test.js` (`13/13 PASS`, zero-dependency + `node:crypto` SHA-256 nyata); regresi gabungan 9 suite menghasilkan **`117/117 PASS`** (`0 fail, 0 skipped`) pada Node.js `v26.15.1`.
- Memverifikasi `deployment/flatten-for-clasp.ps1` (default & `-IncludeTests`): `ExitCode=0`, tepat `1 manifest (appsscript.json), 13 file .gs, 2 file .html`.
- Menetapkan status Modul 3.1 menjadi **`IMPLEMENTED`** (`TC-AUTH-3.1-04` Smoke Test Live GAS DEV masih `NOT_TESTED`).

### Completed — Fase 2 Modul 2.5 & Penutupan Fase 2: Smoke Test Live GAS DEV (`TC-DB-2.5-04`) (2026-12-23)
- Memverifikasi `clasp push` 15 file dari `D:\MUKESRA\dist` ke lingkungan GAS DEV dengan akses Spreadsheet `DB_MUKESRA_DEV` & Web App tetap Restricted/**`MYSELF`** (non-publik).
- Mencatat hasil **`PASS`** untuk `TC-DB-2.5-04A` (`runSmokeTestModul25()` `6/6 PASS`: validasi 17 sheet + `@` Plain Text + 0 `securityIssues`, `dryRun` align/migrasi, apply baseline `v1.0.0` + idempotency Run #2, `getDatabaseHealthReport` tanpa bocor raw ID, penolakan sheet asing `VALIDATION_ERROR`, regresi 12 file backend; `Temp_SmokeTest_25.gs` telah dihapus) dan `TC-DB-2.5-04B` (regresi tombol **Cek Koneksi Backend** menampilkan `Router siap`).
- Menaikkan **Modul 2.5** dan **seluruh Fase 2 — Database Foundation (`5/5`)** dari `IMPLEMENTED`/`IN_PROGRESS` menjadi **`COMPLETED`** (`4/4` kategori uji `PASS`, 12 kriteria DoD terpenuhi; total **`13/60`** modul `COMPLETED`).

### Added — Fase 2 Modul 2.5: Database Migration & Validasi Skema (2026-12-23)
- Menambahkan `src/backend/database/DB_Migration.gs` (registry migrasi terversi `registerDbMigration`, `listRegisteredDbMigrations`, `getDbMigrationState`, validasi read-only `validateSheetSchema`/`validateDatabaseSchema`/`getDatabaseHealthReport` tanpa bocor raw ID, penyelarasan non-destruktif `alignMissingSchemaColumns`, dan eksekutor idempotent `runPendingMigrations` terlindung `withDbScriptLock()`).
- Menambahkan `tests/unit/Test_DB_Migration.mock.test.js` (`9/9 PASS`, zero-dependency); regresi gabungan 8 suite menghasilkan **`104/104 PASS`** (`0 fail, 0 skipped`) pada Node.js `v26.8.1`.
- Memverifikasi `deployment/flatten-for-clasp.ps1` (default & `-IncludeTests`): `ExitCode=0`, tepat `1 manifest (appsscript.json), 12 file .gs, 2 file .html`.
- Menetapkan status Modul 2.5 menjadi **`IMPLEMENTED`** (`TC-DB-2.5-04` Smoke Test Live GAS DEV masih `NOT_TESTED`).

### Completed — Fase 2 Modul 2.4: Smoke Test Live GAS DEV (`TC-DB-2.4-04`) (2026-12-23)
- Memverifikasi `clasp push` 14 file dari `D:\MUKESRA\dist` ke lingkungan GAS DEV dengan akses Spreadsheet `DB_MUKESRA_DEV` & Web App tetap Restricted/**`MYSELF`** (non-publik).
- Mencatat hasil **`PASS`** untuk `TC-DB-2.4-04A` (`runSmokeTestModul24()` `6/6 PASS`: `withDbScriptLock` + re-entrancy guard, 12 format ID unik & batch allocation, `dbInsertRowLocked` + `dbUpdateRowWithVersion` + `VERSION_CONFLICT`, `dbSoftDeleteRowWithVersion` v2→v3 + tolak stale v1, proteksi `AUDIT_LOG` `appendOnly` `RBAC_FORBIDDEN`, regresi 11 file backend; cleanup baris dummy `MASTER_PEGAWAI` & `Temp_SmokeTest_24.gs`) dan `TC-DB-2.4-04B` (regresi tombol **Cek Koneksi Backend** menampilkan `Router siap`).
- Menaikkan status Modul 2.4 dari `IMPLEMENTED` menjadi **`COMPLETED`** (`4/4` kategori uji `PASS`, 12 kriteria DoD terpenuhi; total **`12/60`** modul `COMPLETED`).

### Added — Fase 2 Modul 2.4: ID Unik, Locking, & Version Checking (2026-12-23)
- Menambahkan `src/backend/database/DB_Lock.gs` (`DB_ENTITY_TYPES`, `withDbScriptLock` dengan re-entrancy guard & pemetaan lock timeout ke `INTERNAL_ERROR`, generator 12 format ID unik sesuai `docs/DATABASE.md`, `generateDbBatchIds` 1 kali baca kolom batch, `validateExpectedVersion`, `computeNextVersion`, `assertExpectedVersion`, serta wrapper tulis terkunci/berversi `dbInsertRowLocked`, `dbInsertRowsLocked`, `dbUpdateRowWithVersion`, `dbBatchUpdateRowsWithVersion`, `dbSoftDeleteRowWithVersion`).
- Memperluas `src/backend/database/DB_Repository.gs` secara aditif dan *backwards-compatible* dengan `dbReadColumnValues(sheetName, fieldName)` serta dukungan `expectedVersion` / `incrementVersion` pada `dbUpdateRow`, `dbBatchUpdateRows` (atomic pre-check sebelum `setValues`), dan `dbSoftDeleteRow`.
- Menambahkan `tests/unit/Test_DB_Lock.mock.test.js` (`15/15 PASS`, zero-dependency); regresi gabungan 7 suite menghasilkan **`95/95 PASS`** (`0 fail, 0 skipped`) pada Node.js `v26.8.1`.
- Memverifikasi `deployment/flatten-for-clasp.ps1` (default & `-IncludeTests`): `ExitCode=0`, tepat `1 manifest (appsscript.json), 11 file .gs, 2 file .html`.
- Menetapkan status Modul 2.4 menjadi **`IMPLEMENTED`** (`TC-DB-2.4-04` Smoke Test Live GAS DEV masih `NOT_TESTED`).

### Completed — Fase 2 Modul 2.3: Smoke Test Live GAS DEV (`TC-DB-2.3-04`) (2026-12-23)
- Memverifikasi `clasp push` 13 file dari `D:\MUKESRA\dist` ke lingkungan GAS DEV dengan akses Spreadsheet `DB_MUKESRA_DEV` & Web App tetap Restricted/**`MYSELF`** (non-publik).
- Mencatat hasil **`PASS`** untuk `TC-DB-2.3-04A` (`runSmokeTestModul23()` `6/6 PASS`: `dbGetReferenceTable` + `CacheService`, composite PK, `dbQuery` `USERS` anti-hash search, Plain Text `'@'` digit nol NIP/HP/LKSDM, `dbUpdateRow`/`dbSoftDeleteRow`, proteksi `AUDIT_LOG` `appendOnly`, regresi 10 file backend; cleanup `PGW-SMK23` & `Temp_SmokeTest_23.gs`) dan `TC-DB-2.3-04B` (regresi tombol **Cek Koneksi Backend** menampilkan `Router siap`).
- Menaikkan status Modul 2.3 dari `IMPLEMENTED` menjadi **`COMPLETED`** (`4/4` kategori uji `PASS`, 12 kriteria DoD terpenuhi; total **`11/60`** modul `COMPLETED`).

### Added — Fase 2 Modul 2.3: Repository & Operasi Batch CRUD (2026-12-23)
- Menambahkan `src/backend/database/DB_Repository.gs` (`dbFindAll`, `dbGetReferenceTable`, `dbFindById` tunggal/composite PK, `dbFindByField`, `dbFindOne`, `dbQuery` dengan filter IN/search non-sensitif/sort/pagination, `dbInsertRows`, `dbInsertRow`, `dbUpdateRow`, `dbBatchUpdateRows`, `dbSoftDeleteRow`, `invalidateDbReferenceCache`) — 100% batch `getValues`/`setValues`, non-destruktif, proteksi `AUDIT_LOG` `appendOnly` (`RBAC_FORBIDDEN`), dan cache referensi `CacheService` dengan auto-invalidation.
- Menambahkan `tests/unit/Test_DB_Repository.mock.test.js` (`6/6 PASS`, zero-dependency); regresi gabungan 6 suite menghasilkan **`80/80 PASS`** (`0 fail, 0 skipped`) pada Node.js `v26.8.1`.
- Memverifikasi `deployment/flatten-for-clasp.ps1` (default & `-IncludeTests`): `ExitCode=0`, tepat `1 manifest (appsscript.json), 10 file .gs, 2 file .html`.
- Menetapkan status Modul 2.3 menjadi **`IMPLEMENTED`** (`TC-DB-2.3-04` Smoke Test Live GAS DEV masih `NOT_TESTED`).

### Completed — Fase 2 Modul 2.2: Smoke Test Live GAS DEV (`TC-DB-2.2-04`) (2026-12-23)
- Memverifikasi `clasp push` 12 file dari `D:\MUKESRA\dist` serta kesiapan Spreadsheet `DB_MUKESRA_DEV` & `ScriptProperties` (`APP_ENV`, `DB_SPREADSHEET_ID`, `DEV_DUMMY_SEED_PASSWORD`) dengan akses tetap Restricted/**`MYSELF`** (non-publik).
- Mencatat hasil **`PASS`** untuk `TC-DB-2.2-04A` (`runSmokeTestModul22()` `5/5 PASS`: 17 sheet + seed `9/8/24/7` + 20 akun dummy SHA-256 salted hash, idempotency 0 duplikat, Plain Text `'@'` & freeze row 1 pada `MASTER_PEGAWAI`, regresi 9 file backend; `Temp_SmokeTest_22.gs` telah dihapus) dan `TC-DB-2.2-04B` (regresi tombol **Cek Koneksi Backend** menampilkan `Router siap`).
- Menaikkan status Modul 2.2 dari `IMPLEMENTED` menjadi **`COMPLETED`** (`4/4` kategori uji `PASS`, 12 kriteria DoD terpenuhi; total **`10/60`** modul `COMPLETED`).

### Added — Fase 2 Modul 2.2: Database Initializer & Seed 20 Akun Dummy DEV (2026-12-23)
- Menambahkan `src/backend/database/DB_Initializer.gs` (inisialisasi idempotent & non-destruktif `17` sheet `DB_MUKESRA`, freeze header baris 1, format Plain Text `'@'`, batch-only `getValues`/`setValues`, terlindung `LockService.waitLock()` dengan pemetaan timeout ke `INTERNAL_ERROR`).
- Menyediakan seeding idempotent `ROLES` (`9`), `DOCUMENT_TYPES` (`8`), `STATUS_REFERENCE` (`24`), `CONFIG` (`7`), serta `seedDummyUsers` (`20` akun dummy `19 AKTIF`/`1 NONAKTIF` dengan SHA-256 salted hash unik, tanpa hardcode password, dan ditolak tegas di `PROD`).
- Menambahkan `tests/unit/Test_DB_Initializer.mock.test.js` (`7/7 PASS`, zero-dependency + `node:crypto` SHA-256 nyata); regresi gabungan 5 suite menghasilkan **`74/74 PASS`** (`0 fail, 0 skipped`) pada Node.js `v26.8.1`.
- Memverifikasi `deployment/flatten-for-clasp.ps1`: `ExitCode=0`, tepat `1 manifest (appsscript.json), 9 file .gs, 2 file .html`.
- Menetapkan status Modul 2.2 menjadi **`IMPLEMENTED`** (`TC-DB-2.2-04` Smoke Test Live GAS DEV pada `DB_MUKESRA_DEV` nyata masih `NOT_TESTED`).

### Completed — Fase 2 Modul 2.1: Smoke Test Live GAS DEV (`TC-DB-2.1-04`) (2026-12-23)
- Memverifikasi `clasp push` 11 file dari `D:\MUKESRA\dist` (pasca-`clasp login` ulang) ke lingkungan GAS DEV dengan akses tetap **`MYSELF`** (non-publik).
- Mencatat hasil **`PASS`** untuk `TC-DB-2.1-04A` (`runSmokeTestModul21()` `6/6 PASS`; `Temp_SmokeTest_21.gs` telah dihapus) dan `TC-DB-2.1-04B` (regresi tombol **Cek Koneksi Backend** menampilkan `Router siap`).
- Menaikkan status Modul 2.1 dari `IMPLEMENTED` menjadi **`COMPLETED`** (`4/4` kategori uji `PASS`, 12 kriteria DoD terpenuhi; total **`9/60`** modul `COMPLETED`).

### Added — Fase 2 Modul 2.1: Database Schema & Data Dictionary (2026-12-23)
- Menambahkan `src/backend/database/DB_Config.gs` (konfigurasi koneksi `DB_MUKESRA_DEV`/`STG`/`PROD`, `MUKESRA_DOCS_DEV`/`STG`/`PROD`, cache handle spreadsheet per eksekusi tanpa membocorkan raw ID, dan `getDbSheet` tervalidasi).
- Menambahkan `src/backend/database/DB_Schema.gs` (Single Source of Truth skema `17` sheet `DB_MUKESRA`: perlindungan Plain Text `'@'` untuk `nip`/`no_hp`/`lksdm`, `USERS` tanpa kolom plaintext `password`, `MASTER_KP` provisional `OPEN-02`, `AUDIT_LOG` `appendOnly`, utilitas validasi header, serialisasi/deserialisasi aman, dan `stripSensitiveDbFields`).
- Menambahkan `tests/unit/Test_DB_Schema_Config.mock.test.js` (`11/11 PASS`, zero-dependency); regresi gabungan 4 suite menghasilkan **`67/67 PASS`** (`0 fail, 0 skipped`) pada Node.js `v26.8.1`.
- Memverifikasi `deployment/flatten-for-clasp.ps1` (default & `-IncludeTests`): `ExitCode=0`, tepat `1 manifest (appsscript.json), 8 file .gs, 2 file .html`.
- Menetapkan status Modul 2.1 menjadi **`IMPLEMENTED`** (`TC-DB-2.1-04` Smoke Test Live GAS DEV masih `NOT_TESTED`).

### Completed — Fase 1 Modul 1.4 & Penutupan Fase 1: Smoke Test Live GAS DEV (`TC-CORE-1.4-04`) (2026-12-23)
- Memverifikasi `clasp push` 9 file dari `D:\MUKESRA\dist` ke lingkungan GAS DEV dengan akses tetap **`MYSELF`** (non-publik).
- Mencatat hasil **`PASS`** untuk `TC-CORE-1.4-04A` (`runSmokeTestModul14()` `7/7 PASS`, verifikasi server log `[API_ERROR][REQ-20261223-5B938B75]` tanpa kebocoran ke respons API, `Public Config Summary` `env: DEV` & `maxUploadMb: 10`, `Runtime Config Check` `missingKeys` wajar pra-Fase 2 + warning `OPEN-05-SLA`; `Temp_SmokeTest_14.gs` telah dihapus) dan `TC-CORE-1.4-04B` (regresi tombol **Cek Koneksi Backend** menampilkan `Router siap`).
- Menaikkan **Modul 1.4** dan **seluruh Fase 1 — Core Application (`4/4`)** menjadi **`COMPLETED`** (12 kriteria DoD terpenuhi; total **`8/60`** modul `COMPLETED`).

### Added — Fase 1 Modul 1.4: Konfigurasi, Validasi, dan Error Handler (2026-12-23)
- Menambahkan `src/backend/core/App_Constants.gs` (konstanta global frozen: `17` sheet, `9` role, `6` tim verifikator, aturan `OPEN-01` & `OPEN-07`, regex standar, dan default aman `OPEN-05-SLA`/`OPEN-06-IMPORT`).
- Menambahkan `src/backend/core/App_Config.gs` (pemisahan environment `DEV`/`STG`/`PROD` berbasis `PropertiesService.getScriptProperties()`, clamping, validasi kelengkapan, peringatan `OPEN-03-PROD`, masking ID diagnostik, dan `setEnvironmentConfig` terkendali tanpa hardcode ID/rahasia).
- Menambahkan `src/backend/core/App_Validator.gs` (error handler `assertValidOrThrow`/`runWithErrorHandler`, validator field `NIP`/`noHp`/`lksdm`/tanggal kabisat/`periodId`/`derivePeriodIdFromTmt`/URL aman/email/username/pagination, serta domain validator `OPEN-01` dan `OPEN-07` dengan reuse `App_Response.gs`).
- Menambahkan `tests/unit/Test_Core_Config_Validator.mock.test.js` (`15/15 PASS`, zero-dependency); regresi gabungan 3 suite menghasilkan **`56/56 PASS`** (`0 fail, 0 skipped`) pada Node.js `v26.8.1`.
- Memverifikasi `deployment/flatten-for-clasp.ps1` (default & `-IncludeTests`): `ExitCode=0`, tepat `1 manifest (appsscript.json), 6 file .gs, 2 file .html`.
- Menetapkan status Modul 1.4 menjadi **`IMPLEMENTED`** (`TC-CORE-1.4-04` Smoke Test Live GAS DEV masih `NOT_TESTED`).

### Completed — Fase 1 Modul 1.3: Smoke Test Live GAS DEV (`TC-CORE-1.3-04`) (2026-12-23)
- Memverifikasi `clasp push` 6 file dari `D:\MUKESRA\dist` ke lingkungan GAS DEV dengan akses tetap **`MYSELF`** (non-publik).
- Mencatat hasil **`PASS`** untuk `TC-CORE-1.3-04A` (tombol **Cek Koneksi Backend** menampilkan `Router siap`), `TC-CORE-1.3-04B` (`runSmokeTestModul13()` `5/5 PASS`; `Temp_SmokeTest_13.gs` telah dihapus), dan `TC-CORE-1.3-04C` (DevTools `userHtmlFrame`: `MukesraAPI.ping()`, `health()`, dan `system.routes` dengan `rawEnvelope: true`).
- Menaikkan status Modul 1.3 dari `IMPLEMENTED` menjadi **`COMPLETED`** (`4/4` kategori uji `PASS`, 12 kriteria DoD terpenuhi; total **`7/60`** modul `COMPLETED`).

### Added — Fase 1 Modul 1.3: Router dan API Gateway (2026-12-23)
- Menambahkan `src/backend/core/App_Response.gs` (16 kode error `API_ERROR_CODES` sesuai `API_CONTRACT.md`, amplop respons 7-field, `createPaginationMeta`, `createApiException`, `normalizeExceptionToApiError` tanpa kebocoran error internal, serta reuse helper `requestId` & timestamp WIB dari `Code.gs`).
- Menambahkan `src/backend/core/App_Router.gs` (`dispatchApiRequest`, registry route, route bawaan `system.ping`/`system.health`/`system.routes`, validasi amplop permintaan, dan middleware auth/RBAC *fail-closed* siap terhubung ke hook Fase 3).
- Menambahkan `src/frontend/scripts/Script_API.html` (wrapper klien RPC `window.MukesraAPI` bebas kode hex, state `sessionToken` & `activePeriodId`, `onAuthError`, `buildRequestEnvelope`, `request` berbasis Promise dengan timeout, `ping`, `health`, dan `healthCheckDirect`).
- Menambahkan `tests/unit/Test_Router_API.mock.test.js` (`21/21 PASS`, zero-dependency); regresi gabungan dengan `Test_Code.mock.test.js` menghasilkan **`41/41 PASS`** (`0 fail, 0 skipped`) pada Node.js `v26.8.1`.
- Memverifikasi `deployment/flatten-for-clasp.ps1` (default & `-IncludeTests`): `ExitCode=0`, tepat `1 manifest (appsscript.json), 3 file .gs, 2 file .html`.
- Menetapkan status Modul 1.3 menjadi **`IMPLEMENTED`** (`TC-CORE-1.3-04` Smoke Test Live GAS DEV masih `NOT_TESTED`).

### Completed — Fase 1 Modul 1.2: Unit Test Runtime JS Mock (`TC-CORE-1.2-04`) (2026-12-23)
- Menambahkan `tests/unit/Test_Code.mock.test.js` (zero-dependency `node:test`, `node:assert/strict`, `node:vm`, `node:fs`, `node:path`) yang memuat `src/backend/core/Code.gs` ke sandbox VM terisolasi tanpa mengubah kode utama.
- Mencatat hasil **`20/20 PASS`** (`0 fail, 0 skipped`, Node.js `v26.8.1`) untuk seluruh Grup A–G (`doGet`, `include`, `includeOptional`, `apiRequest` pre/post-1.3, `healthCheck` pre/post-1.3, helper privat, dan isolasi arsitektur tanpa akses `SpreadsheetApp`/`DriveApp`/`CacheService`/`LockService`/`PropertiesService`).
- Memverifikasi regresi `deployment/flatten-for-clasp.ps1` (default dan `-IncludeTests`): `ExitCode=0`, tetap menghasilkan tepat `1 manifest (appsscript.json), 1 file .gs, 1 file .html` (`.test.js` tidak ikut tersalin ke `dist/`).
- Menaikkan status Modul 1.2 dari `TESTED` menjadi **`COMPLETED`** (`5/5` kategori uji `PASS`, 12 kriteria DoD terpenuhi; total `6/60` modul `COMPLETED`).

### Tested — Fase 1 Modul 1.2: Smoke Test Live GAS DEV (2026-12-23)
- Mencatat hasil **`4/4 PASS`** untuk `TC-CORE-1.2-05A` (`doGet`, sanitasi path traversal & anti-XSS), `TC-CORE-1.2-05B` (`healthCheck` Web App & Editor via pembungkus sementara `testHealthCheck()`), `TC-CORE-1.2-05C` (`include`, `includeOptional`, `apiRequest` pre-1.3 via `runTempSmokeTest()`), dan `TC-CORE-1.2-05D` (pembatasan akses `MYSELF` di Incognito) menggunakan `clasp` dan Node.js `v26.8.1`.
- Mencatat penghapusan `Temp_SmokeTest.gs` pasca-uji dan konfirmasi tidak ada perubahan pada kode utama (`Code.gs`, `Index.html`) maupun konfigurasi deployment.
- Menaikkan status Modul 1.2 dari `IMPLEMENTED` menjadi `TESTED` di `docs/PROGRESS.md` dan `docs/HANDOFF.md` (`TC-CORE-1.2-04` unit test runtime JS mock lokal masih `NOT_TESTED`, sehingga belum `COMPLETED`).

### Added — Fase 1 Modul 1.2: Entry Point Google Apps Script
- Menambahkan `src/backend/core/Code.gs` (`doGet`, `include`, `includeOptional`, `apiRequest`, `healthCheck`, dan helper privat `generateEntryRequestId_`, `formatWibTimestamp_`, `escapeHtml_`) dengan `XFrameOptionsMode.DEFAULT` dan tanpa logika bisnis/akses data langsung.
- Menambahkan `src/frontend/Index.html` (shell HTML5 SPA bebas kode warna hex, slot `includeOptional` untuk CSS & Script, mount point modal/toast/loading, `MUKESRA_BOOTSTRAP`, dan tombol diagnostik **Cek Koneksi Backend**).
- Memverifikasi 3/3 pemeriksaan statis & flatten build lokal (`PASS`); mencatat pengujian runtime mock JS & live GAS Web App sebagai `NOT_TESTED`.

### Added — Fase 1 Modul 1.1: Struktur Folder & File Proyek
- Membuat struktur folder standar `src/backend/*` (13 modul), `src/frontend/*` (4 subfolder), `src/config/`, `tests/{unit,integration,acceptance}/`, `templates/{pensiun,mutasi,kp}/`, `sample-data/`, dan `deployment/` beserta 25 file `.gitkeep`.
- Menambahkan `.gitignore` (perlindungan anti-PII untuk `*.xlsx`, `/*.pdf`, `.clasp.json`, kredensial, dan `dist/`), `appsscript.json` (runtime V8, `Asia/Jakarta`, `access: MYSELF`), `.clasp.json.example`, dan skrip `deployment/flatten-for-clasp.ps1` dengan validasi keunikan nama file global.
- Menginisialisasi repository Git lokal (`git init`) dan memverifikasi 4/4 pengujian aktual Modul 1.1 (`PASS`).

---

## [0.2.0-docs] - 2026-12-22

### Changed — Hasil Konfirmasi Fase 0
- Menetapkan **`ADR-001` s.d. `ADR-010`** menjadi **`ACCEPTED`** dan menambahkan **`ADR-011` (`ACCEPTED Provisional Dev`)** untuk autentikasi berbasis Google Sheets (`USERS` dengan *salted SHA-256 hash* & token sesi `CacheService`) + spesifikasi **20 akun pengguna dummy** lintas 9 role.
- **`OPEN-01` (`ACCEPTED`)**: Menetapkan model verifikasi Excel — **Checkbox (`TRUE`/`FALSE`) + dropdown metode pemenuhan (`LINK | UNGGAH | SIMPEG`)** + `needs_revision` & `verification_notes` beserta aturan transisi status & validasi backend di `DATABASE.md`, `BUSINESS_PROCESS.md`, `API_CONTRACT.md`, dan `UI_GUIDELINES.md`.
- **`OPEN-04` (`ACCEPTED`)**: Memperbarui prioritas sumber data import Pensiun (**Nominatif Data Pensiun** sebagai sumber utama `NIP`, `Nama`, `Jenis Pemberhentian`, dan **`TMT Pensiun`**; `SIMPEG` untuk `No. HP`, `Unit Kerja`, `LKSDM`; `Eks-Instansi` untuk `Instansi Asal`; `Inbox SIASN – SIASN Pemberhentian` untuk `No. SK Pensiun`).
- **`OPEN-05` (`ACCEPTED` inti)**: Menetapkan `period_id` berbasis **Bulan TMT**, *Carry Forward* untuk proses belum selesai, otoritas **Reopen** pada **`ADMIN` / `SUPER_ADMIN`**, serta pencatatan wajib di `AUDIT_LOG`. Memisahkan **`OPEN-05-SLA`** sebagai masih terbuka (menunggu mentor).
- **`OPEN-06` (`ACCEPTED` inti)**: Menetapkan **Import Excel Mutasi** resmi bagi `ADMIN` & `TIM_MUKESRA`; akses **Verifikator** boleh melihat semua kolom & export laporan (*read-only*) tetapi hanya mengedit sel timnya; **Kelola Pengguna** bagi `SUPER_ADMIN` & `ADMIN` (`ADMIN` tidak boleh mengubah `SUPER_ADMIN`). Memisahkan **`OPEN-06-IMPORT`** (izin Import Pensiun bagi `TIM_MUKESRA`).
- **`OPEN-07` (`ACCEPTED`)**: Menetapkan penyimpanan Google Drive `Restricted`, format **`PDF, JPG, JPEG, PNG`**, maksimal **`10 MB`**, dan **`Soft archive`** untuk dokumen lama.
- **`OPEN-08` (`ACCEPTED`)**: Memprioritaskan notifikasi internal in-app; email opsional lanjutan.
- Mempertahankan status **`OPEN / NEEDS CONFIRMATION`** untuk: `OPEN-02` (Master KP), `OPEN-05-SLA`, `OPEN-06-IMPORT`, dan `OPEN-03-PROD` (SSO produksi & retensi Drive).
- Menandai **Fase 0 — Project Initialization** (`0.1`–`0.4`) sebagai **`COMPLETED`** di `PROGRESS.md` & `HANDOFF.md`.

---

## [0.1.0-docs] - 2026-12-22

### Added — Fase 0: Project Initialization (Dokumentasi)
- Menganalisis 3 dokumen sumber: `DATA NOMINATIF TAHUN 2027.xlsx` (6 sheet), `Rencana Pengembangan Dashboard Mukesra-01.pdf`, dan `Panduan Eksekusi Pengembangan Dashboard-02.pdf`.
- Menyusun 14 dokumen fondasi proyek (13 file di `docs/` + `README.md` di root):
  - `README.md` — Panduan utama repository & peta dokumentasi.
  - `docs/PROJECT_BRIEF.md` — Tujuan, ruang lingkup, prinsip, dan aturan pengembangan.
  - `docs/ARCHITECTURE.md` — Arsitektur 4-lapis, struktur `src/`, pembagian 18 peran agent, locking, caching, & Git strategy.
  - `docs/DATABASE.md` — Skema `DB_MUKESRA` 17 sheet ternormalisasi, ER diagram, data dictionary, dan mapping Excel sumber.
  - `docs/UI_GUIDELINES.md` — Standar tema terpusat `Styles_Theme.html`, navigasi, dashboard, dan 16 fitur tabel spreadsheet.
  - `docs/ROADMAP.md` — Rencana 12 fase (`Fase 0`–`Fase 11`) dan 60 modul kecil beserta kriteria penerimaan & DoD.
  - `docs/PROGRESS.md` — Pelacakan status aktual proyek (Fase 0 `IMPLEMENTED`, Fase 1–11 `NOT_STARTED`).
  - `docs/HANDOFF.md` — Dokumen *checkpoint & handoff* lengkap untuk melanjutkan sesi baru.
  - `docs/BUSINESS_PROCESS.md` — Alur Pensiun, Mutasi, KP, verifikasi 6 tim, re-import protection, dan periode historis.
  - `docs/PERMISSIONS.md` — Autentikasi & matriks RBAC 9 role beserta pembatasan akses kolom di backend.
  - `docs/API_CONTRACT.md` — Amplop request/response baku, katalog kode error, dan kontrak endpoint per domain.
  - `docs/DECISIONS.md` — 10 Architecture Decision Records (`ADR-001` s.d. `ADR-010`, status `PROPOSED`) dan 8 keputusan terbuka (`OPEN-01` s.d. `OPEN-08`, status `NEEDS CONFIRMATION`).
  - `docs/TESTING.md` — Strategi QA berlapis dan 19 skenario uji kritis (seluruhnya `NOT_TESTED`).
  - `docs/CHANGELOG.md` — Riwayat perubahan versi proyek.
- Mencatat temuan teknis pada template `Mutasi 2027` di Excel eksisting (kolom `DOKUMEN SK MUTASI` masih memuat rumus sisa salinan `VLOOKUP` ke `SIASN_PEMBERHENTIAN`).
