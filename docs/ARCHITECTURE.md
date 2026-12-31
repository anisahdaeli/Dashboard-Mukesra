# ARCHITECTURE — Dashboard Mukesra BRIN

| Informasi Dokumen | Keterangan |
| --- | --- |
| **Versi Dokumen** | `0.2.0-docs` (Fase 0 — Diperbarui & Disetujui sebagai Fondasi) |
| **Tanggal Pembaruan** | 30 Desember 2026 |
| **Status** | `ACCEPTED` (`ADR-001` s.d. `ADR-010` disetujui; `ADR-011` Provisional Dev) |
| **Pemilik Dokumen** | Agent 00 — Project Orchestrator & System Architect |

---

## 1. Gambaran Arsitektur Sistem (4 Lapisan)

Sistem Dashboard Mukesra BRIN menggunakan arsitektur berlapis (*layered architecture*) dengan pemisahan tanggung jawab (*separation of concerns*) yang tegas:

```mermaid
flowchart TD
    subgraph USER["1. USER LAYER"]
        U1["Super Admin / Admin"]
        U2["Tim Mukesra"]
        U3["6 Tim Verifikator\n(BMNP, Inspektorat, BPK,\nPusdatin, BKPUK, Bagian Gaji)"]
    end

    subgraph PRES["2. PRESENTATION LAYER (Web App Frontend)"]
        UI["HTML5 + CSS3 (Styles_Theme.html) + Vanilla JS"]
        API_CLIENT["Script_API.html\n(Wrapper google.script.run + sessionToken)"]
    end

    subgraph APP["3. APPLICATION LAYER (Google Apps Script)"]
        GW["Code.gs & App_Router.gs\n(API Gateway & Request Envelope)"]
        AUTH["Auth_Service.gs / Auth_Identity.gs / Auth_Session.gs\n(Provisional Sheet Auth + Salted SHA-256 + Token Cache)"]
        RBAC["RBAC_Guard.gs\n(Role, Action & Column-Level Guard)"]
        SVC["Business Services\n(Master, Import, Verification, Document,\nPeriod, Dashboard, Report, Notification)"]
        AUDIT["Audit_Logger.gs\n(Append-Only Activity Log)"]
        LOCK["DB_Lock.gs\n(LockService + Version Checking)"]
    end

    subgraph DATA["4. DATA LAYER"]
        GS[("Google Sheets: DB_MUKESRA\n(17 Sheet Ternormalisasi)")]
        GD[("Google Drive: MUKESRA_DOCUMENTS\n(Restricted · PDF/JPG/JPEG/PNG · Maks 10 MB · Soft Archive)")]
        CACHE[("CacheService\n(Referensi & Session Tokens)")]
    end

    USER --> UI
    UI --> API_CLIENT
    API_CLIENT -->|"Async RPC"| GW
    GW --> AUTH
    AUTH --> RBAC
    RBAC --> SVC
    SVC --> LOCK
    LOCK --> GS
    SVC --> GD
    SVC --> CACHE
    AUTH --> CACHE
    SVC --> AUDIT
    AUDIT --> GS
```

### Alur Komunikasi Modul Wajib

- **Mode Monitoring Publik (Belum Login)**:
  - Frontend memuat **Dashboard Utama** (`Master Pensiun` → `Master Mutasi` → `Master KP`) dengan `sessionToken: null` menuju route publik read-only **`getPublicMonitoringDashboard`** (`requiresAuth: false`).
  - Backend menerapkan **strict allowlist sanitizer** (`sanitizePublicProcessItem_` di `Master_Pensiun.gs`): tidak pernah mengirim `nip`, `no_hp`, `email`, `no_sk_pensiun`, `no_sk_kp`, `sk_mutasi_url`, `sk_kp_url`, `evidenceRef`, `documentUrl`, `verifiedBy`, atau `notes`. Pencarian publik hanya mencocokkan kolom non-sensitif.
  - Penyamaran nama sebagian (`B*** S***`) dikendalikan via `CONFIG.PUBLIC_MASK_NAMA === 'true'` (**direkomendasikan aktif bila deployment Web App diset *Anyone***).
- **Mode Terautentikasi & Isolasi State Sesi**:
  - Endpoint privat (`getPensiunList`, `getMutasiList`, `getKPList`, `getPegawaiDetail`, dll.) tetap mewajibkan sesi valid & RBAC di backend (`AUTH_UNAUTHENTICATED` / `RBAC_FORBIDDEN`).
  - Saat **logout** maupun **pergantian akun**, `Script_App.html` (`clearAllSessionUiState_()`) wajib membersihkan seluruh state sementara frontend (`MukesraImport.resetWizard`, `MukesraMasterData.resetSessionState`, `MukesraMasterForms.resetSessionState`, `MukesraRBAC.resetSessionState`, `MukesraModal.close`, `MukesraToast.clearAll`, dan cache tab dashboard) agar pesan error atau data sesi sebelumnya tidak pernah bocor ke pengguna berikutnya.
- **Strategi Caching 2 Lapis & Telemetri Performa (`DB_Repository.gs`, `App_Router.gs`)**:
  - **Tier-1 (Per-Execution Memory Cache):** `DB_EXEC_SHEET_CACHE_` direset pada awal `dispatchApiRequest()` agar satu request tidak pernah membaca sheet yang sama dua kali.
  - **Tier-2 (`CacheService` Ber-Chunk):** mendukung 5 tabel referensi (`DB_REF_*`, TTL `300s`) dan 7 tabel operasional (`DB_OPS_*`: `MASTER_PEGAWAI`, `MASTER_PENSIUN`, `MASTER_MUTASI`, `MASTER_KP`, `VERIFICATION_RECORDS`, `DOCUMENT_RECORDS`, `PERIODS`, TTL `240s`). Payload `> 85 KB` otomatis dipecah (`_C0.._C{n-1}`, maks 12 chunk / ~1 MB) menggunakan `getAll`/`putAll`.
  - **Auto-Invalidation:** seluruh operasi tulis (`dbInsertRows`, `dbUpdateRow`, `dbBatchUpdateRows`, `dbHardDeleteRowsByIds`, `dbRestoreRowsFromSnapshots`, `importCommit`, `deleteImportBatchAndRollback`) memanggil `invalidateDbSheetCache()`, menghapus Tier-1 + seluruh chunk Tier-2, serta menaikkan generasi `DB_PUB_VER_<ENV>` (invalidasi O(1) bagi cache publik).
  - **Isolasi Cache Publik vs Privat:** response `getPublicMonitoringDashboard` disimpan di namespace terpisah `PUB_DASH_<ENV>_<ver>_*` (TTL `180s`) hanya setelah lolos *strict allowlist sanitizer* (`sanitizePublicProcessItem_`), sehingga tidak pernah bercampur dengan data sensitif sesi login.
  - **Single-Call Bootstrap & Payload Ramping:** `getPensiunList`/`getMutasiList`/`getKPList` menerima `includeKpi: true` untuk mengembalikan KPI + data tab pertama dalam 1 RPC (`pageSize` default `25`), dan `slimProcessListItem_()` memangkas field internal yang tidak dipakai tabel. Setiap respons menyertakan `meta.durationMs` & `meta.cache` (`[API_PERF]` di DEV).

Setiap permintaan mutasi maupun pembacaan dari frontend wajib melewati jalur standar tanpa pintasan:

`Frontend (Script_API.html)` → `API Gateway (App_Router.gs)` → `Authentication (Auth_Service.gs)` → `Authorization (RBAC_Guard.gs)` → `Business Service` → `Database Repository (DB_Repository.gs)` → `Audit Log (Audit_Logger.gs)`

Tidak ada komponen frontend yang diizinkan mengakses atau memodifikasi Google Sheets maupun Google Drive secara langsung.

---

## 2. Struktur Folder Repository & Pemetaan Google Apps Script

### 2.1 Struktur Repository Lokal / GitHub (Standar `Panduan-02.pdf`)

Struktur berikut akan dibuat pada **Fase 1 Modul 1.1** (belum dibuat pada Fase 0):

```text
DASHBOARD-MUKESRA/
├── docs/                           # 13 file dokumentasi proyek (aktif sejak Fase 0)
│   ├── PROJECT_BRIEF.md
│   ├── ARCHITECTURE.md
│   ├── DATABASE.md
│   ├── UI_GUIDELINES.md
│   ├── ROADMAP.md
│   ├── PROGRESS.md
│   ├── HANDOFF.md
│   ├── BUSINESS_PROCESS.md
│   ├── PERMISSIONS.md
│   ├── API_CONTRACT.md
│   ├── DECISIONS.md
│   ├── TESTING.md
│   └── CHANGELOG.md
├── src/                            # Kode sumber aplikasi (mulai Fase 1)
│   ├── backend/
│   │   ├── core/                   # Code.gs, App_Config.gs, App_Router.gs, App_Response.gs, App_Validator.gs, App_Constants.gs
│   │   ├── database/               # DB_Config.gs, DB_Schema.gs, DB_Repository.gs, DB_Initializer.gs, DB_Lock.gs, DB_Migration.gs
│   │   ├── auth/                   # Auth_Service.gs, Auth_Identity.gs, Auth_Session.gs
│   │   ├── authorization/          # RBAC_Service.gs, RBAC_Permissions.gs, RBAC_Guard.gs
│   │   ├── master-data/            # Master_Pegawai.gs, Master_Pensiun.gs, Master_Mutasi.gs, Master_KP.gs
│   │   ├── import/                 # Import_Service.gs, Import_Parser.gs, Import_Mapping.gs, Import_Validator.gs, Import_Reconciliation.gs
│   │   ├── verification/           # Verification_Service.gs, Verification_Workflow.gs, Verification_Validator.gs, Verification_Finalization.gs
│   │   ├── documents/              # Document_Service.gs, Document_Upload.gs, Document_Permission.gs, Document_Repository.gs
│   │   ├── periods/                # Period_Service.gs, Period_Snapshot.gs, Period_CarryForward.gs, Period_Analytics.gs
│   │   ├── dashboard/              # Dashboard_Service.gs, Dashboard_Aggregation.gs, Dashboard_Metrics.gs
│   │   ├── reports/                # Report_Service.gs, Report_Generator.gs, Export_Service.gs
│   │   ├── notifications/          # Notification_Service.gs, Notification_Trigger.gs
│   │   └── audit/                  # Audit_Service.gs, Audit_Logger.gs
│   ├── frontend/
│   │   ├── Index.html              # Shell SPA utama
│   │   ├── pages/                  # Page_*.html (Login, Users, Pegawai, Pensiun, Mutasi, KP, Import, Verification)
│   │   ├── components/             # Component_*.html (Sidebar, Navbar, Modal, Form, Table, Loading, Toast)
│   │   ├── styles/                 # Styles_Theme.html, Styles_Base/Layout/Components/Table/Responsive/Login/Import/Verification.html
│   │   └── scripts/                # Script_App, Script_API, Script_Auth, Script_RBAC, Script_Router, Script_MasterData, Script_MasterForms, Script_Import, Script_Document, Script_Verification
│   └── config/                     # Env_Development.gs, Env_Production.gs (tanpa rahasia di repo publik)
├── tests/                          # Unit, integration, dan acceptance tests (data dummy)
│   ├── unit/
│   ├── integration/
│   └── acceptance/
├── templates/                      # Template Excel kosong (tanpa data asli pegawai)
│   ├── pensiun/
│   ├── mutasi/
│   └── kp/
├── sample-data/                    # Data dummy sintetis untuk pengujian (+ seed 20 user dummy)
├── deployment/                     # Deploy_*.gs, Backup_Service.gs, Release_Manager.gs, skrip clasp
├── appsscript.json                 # Manifest Google Apps Script (mulai Fase 1)
├── .gitignore                      # Wajib mengabaikan *.xlsx asli, PDF internal, kredensial, .clasp.json lokal
└── README.md                       # Panduan umum repository (aktif sejak Fase 0)
```

### 2.2 Abstraksi Autentikasi & Penyimpanan Dokumen

- **Autentikasi (`Auth_Identity.gs`)**: Menggunakan provider *Sheet-Based Auth* (`USERS` dengan *salted SHA-256 hash* & token sesi di `CacheService`) selama pengembangan & pengujian (`ADR-011`). Didesain di balik antarmuka abstrak agar dapat beralih ke Google Workspace SSO (`Session.getActiveUser().getEmail()`) pada produksi apabila diputuskan (`OPEN-03-PROD`).
- **Dokumen (`Document_Upload.gs`, `Document_Repository.gs`, `Document_Permission.gs`)**: Memvalidasi ekstensi/MIME (`PDF`, `JPG`, `JPEG`, `PNG`) dan ukuran file (maksimal `10 MB`), menyimpan ke Google Drive privat berdasarkan ScriptProperties `DRIVE_ROOT_FOLDER_ID` dalam struktur **`{ROOT}/{JENIS_LAYANAN}/{TIM}/{TAHUN}/{NIP}`** dengan izin **`PRIVATE` / `Restricted`**, serta menerapkan **`Soft archive`** untuk dokumen lama (`OPEN-07`). Diagnostik DEV menggunakan `testDriveRootFolderDev()` (uji baca + buat subfolder sementara lalu di-trash di `finally`) dan `classifyDriveAccessError_()` dengan pesan aman yang menyertakan detail teknis tersanitasi (tanpa membocorkan Drive ID/URL/NIP/email).

### 2.3 Strategi Deployment ke Google Apps Script (`clasp`)

Google Apps Script editor tidak mendukung sub-folder bertingkat. Oleh karena itu:
1. Repository GitHub menyimpan file dalam struktur folder rapi di `src/`.
2. Penamaan file wajib **unik secara global** dengan prefix modul (`DB_`, `Auth_`, `RBAC_`, `Master_`, `Import_`, `Verification_`, `Document_`, `Period_`, `Dashboard_`, `Report_`, `Notification_`, `Audit_`, `Page_`, `Component_`, `Styles_`, `Script_`, `Test_`, `Deploy_`).
3. Saat sinkronisasi melalui `clasp` (atau skrip build/copy pada folder `deployment/`), seluruh file `.gs` dan `.html` diratakan (*flattened*) ke satu direktori staging deployment bersama `appsscript.json`.
4. `Code.gs` hanya berfungsi sebagai *entry point* (`doGet()`, `include()`, dan penghubung ke `App_Router.gs`), bukan tempat menumpuk logika bisnis.

### 2.4 Alur Import & Rekonsiliasi Multi-Sumber Excel (Fase 6)

`Upload (.xlsx, maks 25 MB / 25.000 baris per sumber / 50.000 total; status PRIMARY vs PENDUKUNG + urutan prioritas ↑/↓; Skenario INITIAL vs UPDATE + Update Parsial "Sinkronkan ke data NIP yang di database")` → `Parse Client-Side (Browser DecompressionStream, proyeksi kolom termapping; server Import_Parser.gs fallback maks 5 MB)` → `Checklist Mapping Dinamis Berbasis DB_Schema.gs (Import_Mapping.gs: auto-detect + override, checkbox kolom & sumber referensi termasuk opsi "Lookup Database Master Pegawai" read-only untuk PENSIUN/MUTASI/KP, indikator terang/aktif vs abu-abu/redup + preset CONFIG)` → `Chunked Staging (importInitBatch → importUploadChunk 500 baris/req → hidden temp sheet _IMPORT_STAGING_CHUNKS split 45.000 char/sel, LockService, tombol batal)` → `Matching, Priority Merge & Lookup NIP (importFinalizePreview → Import_Reconciliation.gs: prioritas 1. PRIMARY teratas → 2. PENDUKUNG → 3. Database Master Pegawai [batch read 1×, read-only, tag 'DB Pegawai', status informatif 'NOT_FOUND_IN_MASTER_PEGAWAI' jika NIP belum ada], orphan & invalid PENDUKUNG di-skip, OPEN-04)` → `Preview Terpaginasi (getImportPreviewPage, 50 baris/hal), Resolusi Konflik, & Aksi Opsional "Abaikan Error & Tetap Import Semua" (IGNORE_ERRORS_IMPORT_ALL)` → `Commit Terkontrol (Import_Service.gs: LockService + idempotency + batch write slice 2.000 baris + delegasi ensureInitialVerificationRecordsBatch_ + jejak rollback ke hidden sheet _IMPORT_ROLLBACK_LOG + purge staging)` → `IMPORT_LOG (Aksi: Detail, Edit, Hapus/Rollback Penuh) & AUDIT_LOG`.

> **Strategi Partial DOM Update & Scroll Retention (`MukesraScrollState` di `Component_Table.html`)**: Untuk mencegah lompatan `scrollTop = 0` dan reset `scrollLeft` horizontal, aksi edit sel pada tabel (`markDirty_`) memperbarui slot `.ui-table-dirty-slot`, kelas baris kotor, dan badge `"Diubah"` secara *in-place* terhadap snapshot `originalCellsByKey` (otomatis menyembunyikan banner bila nilai kembali ke nilai awal) tanpa membuat ulang `.ui-table-viewport`. Reorder file `PRIMARY`/`PENDUKUNG`, perubahan status file, toggle checklist mapping & DB lookup, serta resolusi konflik satu baris pada `Script_Import.html` melakukan *in-place DOM patch* disertai highlight singkat. Render ulang tabel/halaman (`Component_Table`, `Script_Import`, `Script_MasterData`, `Script_RBAC`) dibungkus `MukesraScrollState.preserve()` dengan pemulihan `scrollLeft`/`scrollTop`/`window.scrollY`/fokus (sinkron + `requestAnimationFrame`), sementara `updateMasterPegawai` mempertahankan halaman aktif.

### 2.5 Alur Verifikasi 6 Tim & Manajemen Dokumen Privat (Fase 7 — `COMPLETED`, 30 Des 2026)

1. **Verification Engine Terpadu & RBAC 6 Tim (`Verification_Service.gs`, `Verification_Workflow.gs`, `Verification_Validator.gs`, `Verification_Finalization.gs`, `RBAC_Guard.gs`)**:
   - Satu engine melayani `PENSIUN`, `MUTASI`, dan `KP` untuk 6 tim (`BMNP`, `INSPEKTORAT`, `BPK`, `PUSDATIN`, `BKPUK`, `BAGIAN_GAJI`). Verifikator hanya dapat mengubah tim miliknya; `TIM_MUKESRA` dapat meminta perbaikan & memfinalisasi; `ADMIN`/`SUPER_ADMIN` mengelola pembukaan kunci darurat (`FINAL` → `REOPENED`) dengan alasan wajib.
2. **Integritas Data, *Partial Merge*, & Opsi 1 Pelestarian Dokumen**:
   - Seluruh aksi tulis (`submitVerification`, `requestRevision`, `resubmitVerification`, `uploadDocument`, `registerDocumentLink`, `finalizeRecord`, `reopenRecord`) memakai *partial merge*, `LockService`, dan auto-invalidasi cache + kenaikan `data_version`.
   - `is_checked` diturunkan otomatis di backend (`true` untuk `Diunggah`/`TERVERIFIKASI`). Jika status diganti dari `Diunggah` ke status lain, pointer dokumen aktif & `DOCUMENT_RECORDS` tetap dipertahankan di latar belakang (Opsi 1) dan catatan pelestarian ditulis ke `AUDIT_LOG`, sementara tampilan tabel/filter/KPI/progres tetap murni membaca `derived_status` aktual.
   - `AUDIT_LOG` mencatat transisi `status_lama → status_baru` untuk seluruh aksi termasuk `UPLOAD_DOCUMENT` & `REQUEST_REVISION`.
3. **Sinkronisasi Tabel, `defaultTabCache`, & Keamanan Publik**:
   - Setelah modal verifikasi ditutup, `patchRowVerification()` melakukan *partial/deep merge* langsung ke baris tabel (tanpa reset baris lain atau posisi scroll) sementara `state.tabLoadSeq` mencegah respons usang menimpa tampilan.
   - `Script_App.html` menyimpan `state.defaultTabCache` sehingga tombol **`Bersihkan Filter`** memulihkan tampilan default dari cache lokal bila `data_version` server belum berubah (dibersihkan otomatis saat `checkForUpdates()` mendeteksi versi baru, `forceRefresh`, atau mutasi data).
   - Mode belum login tetap melewati *strict allowlist sanitizer* (`NIP`, `No. HP`, tautan/pointer berkas *background*, catatan internal, dan tombol aksi tidak pernah dikirim).

> **Penanganan Error Transport (`Script_API.html`)**: Kegagalan `google.script.run` diklasifikasikan eksplisit menjadi payload terlalu besar (`HTTP 400`/`413` → `VALIDATION_ERROR`), timeout GAS, sesi/auth (`401`/`403` → `AUTH_UNAUTHENTICATED`), atau error jaringan sambil menyertakan pesan teknis asli dan log non-PII `[MUKESRA_RPC_FAILURE]`.

---

## 3. Pembagian 18 Peran Agent & Matriks Kepemilikan File

| ID | Nama Agent | Tim | Kepemilikan File Utama | Tanggung Jawab Inti | Ref. `Rencana-01.pdf` |
| --- | --- | --- | --- | --- | --- |
| **00** | Project Orchestrator | Koordinator | `docs/*`, `App_*.gs`, `Code.gs`, integrasi lintas modul | Arsitektur, kontrak API, standar penamaan, review & integrasi antar-agent | Agent 00 |
| **01** | Database Engineer | Foundation | `DB_*.gs` | Skema 17 sheet, initializer, repository batch CRUD, ID unik, lock, version, migrasi | Agent 01 |
| **02** | Authentication Engineer | Foundation | `Auth_*.gs`, `Page_Login.html`, `Script_Auth.html`, `Styles_Login.html` | Login `username/password` (salted SHA-256), validasi status aktif, token sesi `CacheService`, abstraksi SSO | Agent 02 |
| **03** | Authorization Engineer | Foundation | `RBAC_*.gs`, `Page_Users.html`, `Script_RBAC.html` | 9 role, izin menu/halaman/aksi/kolom di backend, manajemen user (`SUPER_ADMIN`/`ADMIN`) | Agent 03 |
| **04** | UI Design System | Frontend | `Styles_*.html` (pusat: `Styles_Theme.html`) | Palet warna CSS variables, tipografi, layout, responsivitas, aksesibilitas | Agent 04 (bagian style) |
| **05** | UI Components | Frontend | `Component_*.html`, `Index.html`, `Script_App.html`, `Script_Router.html`, `Script_API.html` | Sidebar, navbar, modal, tabel spreadsheet, form, loading, toast | Agent 04 (bagian komponen) |
| **06** | Master Data | Business | `Master_*.gs`, `Page_Pensiun.html`, `Page_Mutasi.html`, `Page_KP.html`, `Script_Master*.html` | CRUD Pegawai/Pensiun/Mutasi/KP, auto-fill NIP, tabel master & detail pegawai | Agent 05 |
| **07** | Import & Reconciliation | Business | `Import_*.gs`, `Page_Import.html`, `Script_Import.html` | Upload/parse Excel, mapping kolom (`OPEN-04`), matching NIP, konflik, preview, commit, log | Agent 06 |
| **08** | Verification Workflow | Business | `Verification_*.gs`, `Page_Verification.html`, `Script_Verification.html` | Mesin verifikasi Checkbox + `LINK/UNGGAH/SIMPEG`, validasi, perbaikan, finalisasi, reopen | Agent 07 |
| **09** | Document Management | Business | `Document_*.gs`, `Script_Document.html` | Upload Drive (PDF/JPG/JPEG/PNG, maks 10 MB), folder terstruktur, izin Restricted, soft archive | Agent 08 |
| **10** | Period & History | Analytics | `Period_*.gs`, `Page_Period.html`, `Script_Period.html` | Periode bulanan berbasis Bulan TMT, carry forward, snapshot, kunci/reopen periode | Agent 09 |
| **11** | Dashboard Analytics | Analytics | `Dashboard_*.gs`, `Page_Dashboard.html`, `Script_Dashboard.html`, `Styles_Dashboard.html` | KPI, statistik, grafik tren, progres tim/unit kerja, filter & drill-down | Agent 10 |
| **12** | Reporting | Analytics | `Report_*.gs`, `Export_Service.gs`, `Page_Reports.html`, `Script_Reports.html` | Generator laporan bulanan/triwulan/semester/tahunan, ringkasan eksekutif, export Excel/CSV | Agent 11 |
| **13** | Notification | System Support | `Notification_*.gs`, `Page_Notifications.html`, `Script_Notifications.html` | Notifikasi internal in-app, penanda dibaca, trigger pengingat (email opsional nonaktif) | Agent 12 |
| **14** | Audit Log | System Support | `Audit_*.gs`, `Page_Audit.html`, `Script_Audit.html` | Logger append-only semua aktivitas kritis, tampilan & filter audit log | Agent 13 |
| **15** | Quality Assurance | Quality & Release | `Test_*.gs`, `tests/**/*` | Unit/integration/RBAC/concurrency/performance test, UAT, penolakan modul gagal DoD | Agent 14 |
| **16** | Deployment | Quality & Release | `deployment/*`, `Deploy_*.gs`, `Backup_Service.gs`, `Release_Manager.gs` | Config dev/staging/prod, deployment GAS, backup, rollback, monitoring kuota | Agent 15 |
| **17** | Documentation | Quality & Release | `docs/*.md`, `README.md`, panduan pengguna/admin | Dokumentasi teknis, panduan operasional, changelog, pemeliharaan dokumen | Agent 16 |

### Aturan Koordinasi Antar-Agent

1. Tidak ada agent yang boleh mengubah file milik agent lain tanpa koordinasi melalui Agent 00.
2. Agent 01 (Database) tidak mengatur desain UI; Agent 04/05 (UI) tidak mengubah skema database.
3. Agent 02 (Auth) hanya menentukan *siapa pengguna*; Agent 03 (RBAC) menentukan *apa yang boleh dilakukan pengguna*.
4. Agent 07 (Import) dilarang keras menulis atau menghapus data pada sheet `VERIFICATION_RECORDS` dan `DOCUMENT_RECORDS`.
5. Agent 11 (Dashboard) dan Agent 12 (Reporting) bersifat *read-only* terhadap data master dan verifikasi.
6. Agent 15 (QA) dilarang mengubah spesifikasi agar pengujian terlihat lulus.

---

## 4. Strategi Konkurensi, Performa, dan Kuota Google Apps Script

1. **Perlindungan Akses Bersamaan (*Concurrency*)**:
   - Setiap operasi tulis ke Google Sheets wajib menggunakan `LockService.getScriptLock()` (`waitLock(15000)`) di dalam blok `try { ... } finally { lock.releaseLock(); }`.
   - Menerapkan *Optimistic Concurrency Control* melalui kolom `version`. Konflik versi ditolak dengan kode `VERSION_CONFLICT`.
2. **Optimasi Batch Google Sheets**:
   - Dilarang melakukan `getValue()`/`setValue()` di dalam loop baris; wajib menggunakan `getValues()`/`setValues()`.
3. **Strategi Caching (`CacheService`)**:
   - Menyimpan tabel referensi statis (`CONFIG`, `ROLES`, `ROLE_PERMISSIONS`, `DOCUMENT_TYPES`, `STATUS_REFERENCE`) dan *session tokens* pada `CacheService.getScriptCache()` dengan invalidasi otomatis saat konfigurasi berubah.
4. **Penanganan Data Besar & Batas Eksekusi 6 Menit**:
   - Pagination, search, dan filter di backend; `nip`, `no_hp`, dan `lksdm` wajib diformat sebagai Plain Text (`@`).

---

## 5. Manajemen Environment, Backup, dan Git Strategy

| Environment | Spreadsheet DB | Folder Drive | Tujuan |
| --- | --- | --- | --- |
| **Development** | `DB_MUKESRA_DEV` (data dummy + 20 user dummy) | `MUKESRA_DOCS_DEV` | Pengembangan & unit testing per modul |
| **Testing / Staging** | `DB_MUKESRA_STG` (data dummy + 20 user dummy) | `MUKESRA_DOCS_STG` | Integration test, RBAC test, & UAT |
| **Production** | `DB_MUKESRA_PROD` (data resmi BRIN) | `MUKESRA_DOCS_PROD` | Operasional resmi setelah persetujuan instansi & `OPEN-03-PROD` |

ID Spreadsheet dan ID Folder Drive disimpan terpusat di `PropertiesService.getScriptProperties()` — **tidak di-hardcode di frontend maupun di-commit ke repository publik**.

- **Backup**: Salinan terjadwal `DB_MUKESRA` bertanggal melalui `Backup_Service.gs` + `PERIOD_SNAPSHOTS`.
- **Git Branching**: `main` (produksi), `develop` (integrasi), `feature/phase-XX-<modul>`, `fix/*`, `hotfix/*` dengan *Conventional Commits*.


---

## Arsitektur Real-Time Sync (`data_version` + SWR) & Auto-Detect Header Excel (2026-12-29)

- **Monotonic `data_version` (`DB_Repository.gs`)**:
  - Setiap pemanggilan `invalidateDbSheetCache()` (dipicu otomatis pada seluruh operasi tulis `INSERT`, `UPDATE`, `DELETE`, `COMMIT IMPORT`, `ROLLBACK`, dan perubahan sel verifikasi) menaikkan counter monotonik `DB_DATA_VER_<ENV>` yang disimpan di memori, `CacheService`, dan fallback `PropertiesService`.
  - `App_Router.gs` menyertakan `meta.dataVersion` pada setiap respons API dan mengekspos endpoint ringan **`getDashboardDataVersion`** (`requiresAuth: false`, **0 pembacaan Spreadsheet**, **0 PII**) yang hanya mengembalikan `{ dataVersion }`.
- **Force Refresh & SWR Client Sync (`Master_*.gs`, `Script_App.html`, `Script_MasterData.html`)**:
  - Parameter `forceRefresh: true` pada `getPublicMonitoringDashboard`, `getPensiunList`, `getMutasiList`, `getKPList`, dan `listMasterPegawai` mem-bypass cache dan membaca ulang data segar dari Google Sheets.
  - Frontend menyimpan `displayedDataVersion` dan menjalankan pengecekan versi ringan (`getDashboardDataVersion`) saat tab kembali aktif (`visibilitychange`) serta interval `45 detik` (hanya saat halaman visible, bukan splash/login, dan berada di route `dashboard`).
  - Jika `dataVersion` server lebih baru: bila tidak ada sel kotor (*dirty*), tab aktif di-refresh halus (*silent*) dengan retensi scroll dan badge `"Data diperbarui"`; bila ada perubahan belum tersimpan, muncul banner non-intrusif *"Data baru tersedia di server"* tanpa menimpa input pengguna.
  - Tombol **`Muat Ulang Data`** selalu tersedia di header tab Dashboard & Master Pegawai untuk *force refresh* (`forceRefresh: true`).
- **Auto-Detect Baris Header Excel (`Import_Parser.gs` & `Script_Import.html`)**:
  - Fungsi deterministik identik `detectImportHeaderRow(matrixRows, 20)` / `detectBestHeaderRow_(matrixRows, 20)` memberi skor pada 20 baris pertama berdasarkan kata kunci kepegawaian (`NIP`, `Nama`, `Jabatan`, `Unit Kerja`, `Instansi`, `TMT`, `LKSDM`, `Golongan`, `No. HP`, `No. SK`, dll.), kepadatan & keunikan sel teks, serta penalti untuk baris judul (*merged banner*) maupun baris data (`18 digit NIP`/tanggal ISO).
  - Otomatis dijalankan saat upload file dan pergantian sheet, menampilkan indikator `Header terdeteksi otomatis: Baris X`, sambil tetap mengizinkan *override* manual (`Baris Header 1–25`).


---

## Arsitektur Fase 7 — Verification Engine & Private Drive Document Management (2026-12-29)

- **Lapisan Verifikasi (`src/backend/verification/`)**:
  - `Verification_Validator.gs` — matriks transisi 5 status standar, normalisasi `UPLOAD` → `UNGGAH`, validasi 3 komponen utama & keamanan URL (`http/https`).
  - `Verification_Workflow.gs` — engine terpadu lintas `PENSIUN`/`MUTASI`/`KP`, `LockService`, sinkronisasi otomatis `AKTIF`/`REOPENED` ↔ `SIAP_FINAL`, invalidasi cache + bump `data_version`, penulisan `AUDIT_LOG` & notifikasi `NOTIFICATIONS` (*best-effort*).
  - `Verification_Finalization.gs` — kunci `FINAL`, blokir mutasi pasca-final (`RECORD_FINALIZED_LOCKED`), serta `reopenRecord` khusus `ADMIN`/`SUPER_ADMIN`.
  - `Verification_Service.gs` — registrasi 8 endpoint API pada `App_Router.gs`.
- **Lapisan Dokumen Privat (`src/backend/documents/`)**:
  - `Document_Permission.gs` — penegakan `DriveApp.Access.PRIVATE` + `DriveApp.Permission.NONE` & cek autentikasi.
  - `Document_Upload.gs` — sanitasi nama file, validasi ekstensi/MIME (`PDF/JPG/JPEG/PNG`), batas 10 MB, blokir skema URL berbahaya.
  - `Document_Repository.gs` — hirarki folder `{ROOT}/{processType}/{teamCode}/{year}/{nip}` dan *soft-archive* di `DOCUMENT_RECORDS` (tanpa hapus file permanen).
  - `Document_Service.gs` — registrasi 4 endpoint API dokumen & penautan otomatis ke `VERIFICATION_RECORDS`.
- **Isolasi Runtime**: Hanya `Document_Repository.gs` dan `Document_Permission.gs` yang memanggil `DriveApp`; seluruh file `verification/` bebas akses langsung `SpreadsheetApp`/`DriveApp`.

---

## Arsitektur Fase 8 — Deteksi Otomatis, `Periode Rekonsiliasi`, Snapshot & Analytics (`COMPLETED`, 2026-12-30)

- **Lapisan Periode (`src/backend/periods/`)** — *zero schema migration* (tetap 17 sheet kanonik `DB_MUKESRA`):
  - `Period_Service.gs` — deteksi otomatis bulan TMT (`detectedOptions`: `MONTH`/`QUARTER`/`SEMESTER`/`YEAR`/`ALL`/`CUSTOM` lintas tahun `PRD-YYYYMM-YYYYMM`), penyimpanan metadata jendela kerja di `CONFIG` (`PERIOD_SCOPE::{periodId}`), label `PERIODS.label` Plain Text `@` anti `Date` Sheets + `repairPeriodLabels`/`repairPeriodLabelsDev()`, siklus hidup (`DRAFT`/`AKTIF`/`DITUTUP`/`ARSIP`/`DIBUKA_KEMBALI`), aturan *single active period*, route 1-klik `activateWorkPeriod`, `updatePeriod` (`Edit Rentang` termasuk cek duplikasi `endYear`), `deletePeriod` aman (`forceDelete` khusus `SUPER_ADMIN` + alasan), `getPeriodAuditLogs`, `bulkCreatePeriods`, dan `syncPeriodsFromData`.
  - `Period_CarryForward.gs` — pratinjau & eksekusi *carry forward* idempoten di bawah `LockService` (`source_record_id`, `data_source = 'CARRY_FORWARD'`), default skip `FINAL`, kloning metadata pointer `DOCUMENT_RECORDS` tanpa mengubah dokumen sumber.
  - `Period_Snapshot.gs` — pembuatan & pembacaan snapshot agregat non-PII (`PERIOD_SNAPSHOTS`); mendukung opsi `exactDataPeriod: true` agar agregasi bulanan tidak menghitung ganda bulan dalam jendela kerja yang diperluas.
  - `Period_Analytics.gs` — agregasi hierarkis (`ALL`/`MONTH`/`QUARTER`/`SEMESTER`/`YEAR`/`CUSTOM` lintas tahun) memakai `exactDataPeriod: true`, membedakan `endPosition`, `uniqueEmployees` (NIP unik), dan `verificationActivities`, plus `getPublicPeriodAnalytics` (zero PII) & `buildEmployeePeriodHistoryMatrix_`.
- **UI Terpadu & Scoping Navbar (`Page_Period.html`, `Script_Period.html`, `Styles_Period.html`, `Component_Navbar.html`, `Script_App.html`)**:
  - Satu menu sidebar **`Periode Rekonsiliasi`** dengan 3 tab (`Periode Aktif`, `Riwayat Rekonsiliasi`, `Analisis Lintas Periode`), duplikat `settings-periods` disembunyikan, dan `Period Switcher` hanya tampil di Dashboard Utama & Laporan & Analisis (`PERIOD_SWITCHER_VISIBLE_PAGES`).
- **Defense-in-Depth Penguncian Periode (`PERIOD_CLOSED`)**:
  - Selain `RBAC_Guard.gs`, pemeriksaan `assertMutablePeriodAndRecord(session, { periodId, allowFinalizedRecord: true })` ditegakkan langsung di `Verification_Workflow.gs`, `Verification_Finalization.gs`, `Document_Service.gs`, dan `Import_Service.gs` (commit & rollback).
- **Isolasi Runtime**: Seluruh file `src/backend/periods/*.gs` bebas akses langsung `SpreadsheetApp`, `DriveApp`, `CacheService`, dan `LockService`.

---

## Arsitektur Fase 9 — Single Source of Truth KPI, Cache Terversi, & Export Aman (`IMPLEMENTED`, 2026-12-30)

- **Lapisan Dashboard & Reporting (`src/backend/dashboard/` & `src/backend/reports/`)** — *zero schema migration* (tetap 17 sheet kanonik `DB_MUKESRA`):
  - `Dashboard_Aggregation.gs` — satu mesin agregasi & filtering kanonik (`aggregateOperationalDataset_`) lintas `PENSIUN`, `MUTASI`, `KP`, 6 tim (`derived_status` aktual, bukan pointer background Opsi 1), dan periode kerja fleksibel.
  - `Dashboard_Metrics.gs` — perhitungan KPI tunggal (`computeUnifiedDashboardMetrics_`: berbasis baris layanan/pegawai + `uniqueNipCount` + `lockStatus` + `byProcess` + `byTeam`/`teamRanking` + `attention` + `monthlyTrend` + `sla` *feature-flagged* `OPEN-05-SLA`).
  - `Dashboard_Service.gs` — registrasi route `getDashboardSummary`, `getTeamProgress`, `getTrendAnalytics`, & `getPublicDashboardSummary` (zero-PII).
  - `Report_Generator.gs` — penyusunan laporan eksekutif/nominatif dengan `redactReportRowForRole_()` (`FULL_OPERATIONAL` untuk `SUPER_ADMIN`/`ADMIN`/`TIM_MUKESRA`, `VERIFIER_REDACTED` tanpa `no_hp`, URL/ID Drive mentah, & catatan internal 5 tim lain).
  - `Export_Service.gs` — export CSV **UTF-8 BOM (`\uFEFF`)** dengan `sanitizeCsvExportCell_()` (anti formula injection `^[=+\-@\t\r]` dan `/^\s+[=+\-@]/`, Plain Text `="<digits>"`), dukungan `PRINT_DATA`, serta pencatatan wajib ke **`AUDIT_LOG`** (`action_type: 'EXPORT'`).
  - `Report_Service.gs` — registrasi route `generateReport` dan `exportFilteredData` (keduanya wajib autentikasi).
- **Cache Metrik Terversi (`DB_Repository.gs`)**: `dbReadVersionedMetricsCache()` dan `dbWriteVersionedMetricsCache()` mengikat kunci cache pada `getGlobalDataVersion_()` sehingga otomatis terinvalidasi O(1) setiap kali ada mutasi data atau perubahan `Periode Kerja Aktif`.
- **Isolasi Runtime**: Seluruh file `src/backend/dashboard/*.gs` dan `src/backend/reports/*.gs` **100% bebas** akses langsung `SpreadsheetApp`, `DriveApp`, `CacheService`, dan `LockService`.

---

## Arsitektur Fase 10 — Notification Center, Append-Only Audit, Monitoring, & UI/UX (`IMPLEMENTED`, 2026-12-30, commit `942903e`)

- **Lapisan Notifikasi (`src/backend/notifications/`)**:
  - `Notification_Service.gs` — pusat notifikasi in-app (`createSystemNotification_`, `dispatchRoleNotifications_`), anti-duplikasi jendela waktu WIB (10 menit default), isolasi RBAC lintas 6 tim verifikator (`isNotificationVisibleToSession_`), deep-link builder, serta perlindungan IDOR pada `markNotificationRead`.
  - `Notification_Trigger.gs` — pengingat faktual, monitoring aktivitas (`getActivityMonitoring` / `computeFactualRemindersAndActivityMonitoring_`), dan **`getTeamPerformanceLogs`** (filter paksa `OWN_TEAM` di backend bagi `VERIFIKATOR_*`). Menggunakan kembali `computeUnifiedDashboardMetrics_()` (*Single Source of Truth* dengan Dashboard Utama), `OPEN-05-SLA` nonaktif default, serta fungsi opsional idempotent `runDailyReminderDigestOptional()` tanpa mengirim email atau memasang trigger otomatis.
  - Pemicu best-effort dipasang di `Verification_Workflow.gs`, `Verification_Finalization.gs`, `Document_Service.gs`, `Period_Service.gs`, `Import_Service.gs`, dan `Auth_Service.gs` (`SECURITY_ALERT` saat akun `LOCKED`).
- **Lapisan Audit (`src/backend/audit/`)**:
  - `Audit_Logger.gs` — helper append-only `writeSystemAuditLog_()`, redaksi otomatis field sensitif & URL Google Drive mentah, kamus label Bahasa Indonesia, dan `buildAuditDiffItems_()` untuk tampilan `Nilai Lama → Nilai Baru`.
  - `Audit_Service.gs` — route read-only `getAuditLogs`, `getAuditLogDetail`, serta `exportAuditLogs` (CSV UTF-8 BOM anti formula injection khusus `SUPER_ADMIN`/`ADMIN`, otomatis mencatat `EXPORT_AUDIT_LOG` ke `AUDIT_LOG`). Tidak ada route edit/hapus `AUDIT_LOG`.
- **Pemisahan RBAC Notifikasi vs `Pusat Monitoring Kinerja`**:
  - **Notifikasi** dilepas dari sidebar kiri (`SIDEBAR_HIDDEN_MENU_IDS.notifications = true` di `Component_Sidebar.html`) dan dirender sebagai **ikon lonceng + popover card** `#navbar-notif-popover` di Navbar atas (`Component_Navbar.html`, `Script_Notifications.html`).
  - **Admin / Mukesra** tetap mengakses **`Verifikasi Dokumen`** (`getVerificationQueue`); **6 Tim Verifikator** dialihkan ke **`Pusat Monitoring Kinerja`** (`team-monitoring`, `Page_Monitoring.html`, `Script_Monitoring.html`) yang memuat 3 Kartu Ringkasan Kinerja & `Riwayat Log Kinerja Tim` (tanpa tabel kerja redundan; pengerjaan data terpusat di Dashboard Utama). Backend `RBAC_Guard.gs` / `Verification_Service.gs` memblokir `VERIFIKATOR_*` dari `getVerificationQueue`.
- **Utilitas UI Terpusat (`MukesraIcons`, Fullscreen Fokus, & Kolom Sticky)**:
  - `Component_Form.html` menyediakan `window.MukesraIcons` (`createIcon`, `createIconButton` dengan opsi `tooltipAlign: 'right'`), dipakai bersama di Navbar, Dashboard, `Component_Table.html`, dan Modal.
  - Mode `.app-shell--workspace-fullscreen` (`Styles_Layout.html`, `Script_App.html`) menyembunyikan sidebar, header, KPI, dan grafik sehingga fokus penuh pada area kerja Master Data dengan **1 tombol tunggal** (`#dash-btn-fullscreen`, opt-in di `Component_Table.html`).
  - `Styles_Table.html` & `Styles_Responsive.html` mengkualifikasi seluruh aturan sticky dengan `th.`/`td.` (tanpa `position: relative` di sel dasar) agar kolom `No`, `NIP`, dan `Nama` tetap terkunci rapi lintas halaman.
- **Sinkronisasi Detail Pegawai 360°**: `Master_Pegawai.gs` mengembalikan `auditHistory[]` yang tersinkron langsung dengan `AUDIT_LOG` sambil menyembunyikan catatan internal tim lain dari `VERIFIKATOR_*`.
- **Pola Mount SPA Aman**: `Script_Monitoring.html` & `Script_Audit.html` menggunakan pola `mountInto_` / `restoreToHome_` di dalam `#router-module-view` dengan listener `MukesraRouter.onRouteChange` agar DOM tidak bocor antar halaman.
- **Isolasi Runtime**: Seluruh file `src/backend/notifications/*.gs` dan `src/backend/audit/*.gs` **100% bebas** akses langsung `SpreadsheetApp`, `DriveApp`, `CacheService`, `LockService`, `MailApp`, `GmailApp`, dan `ScriptApp`.

---

## Ringkasan Verifikasi Arsitektur & Hardening Fase 11 (2026-12-31)

- **49 file `.gs` terintegrasi penuh** tanpa kolisi nama fungsi/variabel global (`tests/integration/_Fase11_Harness.js`).
- **Concurrency & LockService**: Seluruh jalur tulis kritikal (`submitVerification`, `uploadDocument`, `finalizeRecord`, `reopenRecord`, `importCommit`, `activateWorkPeriod`, `closePeriod`, `reopenPeriod`, serta upsert `CONFIG` digest opsional di `Notification_Trigger.gs`) dilindungi `withDbScriptLock` dan `VERSION_CONFLICT`.
- **Caching & Skala**: Teruji pada `12.000` `MASTER_PEGAWAI` + `1.000` `MASTER_PENSIUN` + `6.000` `VERIFICATION_RECORDS`; warm cache `CacheService` menghindari baca ulang tabel besar (hanya verifikasi sesi/status akun) dan terinvalidasi seketika melalui `data_version`.
- **Catatan Keamanan Pra-PROD**: **`217` fungsi global `.gs` tanpa akhiran `_`** terdokumentasi di [DEPLOYMENT_PRODUCTION.md](DEPLOYMENT_PRODUCTION.md) untuk kajian *hardening* sebelum memperluas akses Web App di luar `MYSELF`.

---

## Penutupan Kebocoran Jalur/Sesi, RAM Store, & Akselerasi Database (2026-12-31)

- **Isolasi Eksklusif `Pusat Monitoring Kinerja` & Penutupan Kebocoran Sesi**:
  - `team-monitoring`, `getActivityMonitoring`, dan `getTeamPerformanceLogs` dikunci **khusus untuk 6 role `VERIFIKATOR_*`** (`allowedRoles` + `assertVerifierOnlyMonitoring_()` di `Notification_Trigger.gs`, serta `canAccessMonitoring_()` di `Script_Monitoring.html`). `ADMIN`, `SUPER_ADMIN`, `TIM_MUKESRA`, dan Mode Publik ditolak dengan `RBAC_FORBIDDEN` / `AUTH_UNAUTHENTICATED`.
  - `Script_Router.html` menegakkan `VERIFIER_ONLY_CUSTOM_PAGES`, evaluasi `AND` ketat antara `customRoutes.canAccess` dan `allowedMenus`, serta `resetToDefault()` (reset `currentPage`, sembunyikan section standalone, dan `history.replace` ke `dashboard`).
  - `Script_API.html` menerapkan `sessionEpoch` (`bumpSessionEpoch` / `SESSION_SUPERSEDED`) untuk membuang respons async usang lintas sesi/role serta invalidasi terarah (`WRITE_ACTIONS_INVALIDATE`) pada operasi tulis.
- **In-Memory RAM Store (`Script_Store.html`) & Smart Dataset**:
  - `window.MukesraStore` murni di memori RAM JS (nol `localStorage`/`sessionStorage`/`IndexedDB`), terikat pada `(sessionEpoch, userId, roleCode, dataVersion)`, dan dikosongkan total saat logout/ganti akun.
  - `Smart Dataset` (`SMART_DATASET_MAX_ROWS_ = 2500` di `Master_Pensiun.gs`): jika jumlah baris per layanan `<= 2500`, backend mengirimkan dataset ter-redaksi per RBAC/Publik untuk pencarian (debounce `135 ms`), filter, sort, drill-down 3 tab, dan pagination lokal instan (`0` RPC) di `Component_Table.html`. Otomatis fallback ke server-side pagination jika `> 2500` baris.
  - Background prefetch berbasis RBAC (`350 ms` pasca bootstrap) menyiapkan tab `Mutasi`/`KP` dan halaman berizin (`verification` / `team-monitoring` / `reports`).
- **Akselerasi Pembacaan Google Sheets (`appsscript.json`, `DB_Repository.gs`, `Code.gs`, `Dashboard_Service.gs`)**:
  - **Sheets API v4 (`Sheets.Spreadsheets.Values.batchGet`)** diaktifkan sebagai Advanced Service dengan fallback otomatis ke `SpreadsheetApp` (`dbWarmSheetsBatch`).
  - **2D Matrix + Gzip Cache (`CacheService`)**: penyimpanan chunked `[headers, ...rows]` dengan kompresi opsional `Utilities.gzip`/Base64 (TTL `6 jam` / `21600s`, terikat `data_version`) dan **partisi cache per `process_type`** (`__PENSIUN`/`__MUTASI`/`__KP`) untuk `VERIFICATION_RECORDS` & `DOCUMENT_RECORDS`.
  - **1-RPC Bootstrap (`getWorkspaceBootstrap`)**: menghangatkan 7 sheet inti sekali jalan dan mengembalikan `mode` (`AUTH`/`PUBLIC`), `dataVersion`, periode aktif, `unreadCount`, KPI, dan `smartDataset` tab `Pensiun`.
  - **`onEdit(e)` Sync (`Code.gs` → `handleSpreadsheetManualEditSync`)**: memantau edit manual pada sheet inti saja (mengabaikan `AUDIT_LOG`, dsb.) untuk menginvalidasi cache sheet terkait dan menaikkan `data_version`.
