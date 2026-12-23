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

- **Current Phase**: Fase 2 — Database Foundation (`IN_PROGRESS`: `2.1–2.4 COMPLETED`) · Fase 0 & Fase 1 `COMPLETED`
- **Last Completed Module**: **Modul 2.4 — ID unik, locking, dan version checking (`COMPLETED`)** (`12/60 modul`) — `4/4` kategori uji `PASS` (statis/batch-only, `15/15` JS mock, regresi `95/95` + flatten `11 .gs, 2 .html`, & Live GAS DEV `TC-DB-2.4-04A`–`04B`); **bebas penghambat teknis untuk Modul 2.5**.
- **Next Module**: **Fase 2 — Modul 2.5 (Migration & Backup Helpers: `DB_Migration.gs`)**
- **Git**: Branch `main`, remote `origin` (`https://github.com/anisahdaeli/Dashboard-Mukesra.git`); commit terakhir `16ca13b` (`feat(database): complete Modul 2.3 DB Repository & batch CRUD`); seluruh `7` file Modul 2.4 (`DB_Lock.gs`, `DB_Repository.gs`, `Test_DB_Lock.mock.test.js`, 4 file `docs/*.md`) siap di-commit sebagai checkpoint Modul 2.4.

## 4. File yang Telah Dibuat / Diperbarui (Sesi Modul 1.2)

- **Dibuat pada Modul 1.2**:
  - `src/backend/core/Code.gs` — Entry point GAS (`doGet`, `include`, `includeOptional`, `apiRequest`, `healthCheck`, `generateEntryRequestId_`, `formatWibTimestamp_`, `escapeHtml_`; `XFrameOptionsMode.DEFAULT`, tanpa logika bisnis/akses Sheets/Drive)
  - `src/frontend/Index.html` — Shell HTML5 SPA tanpa kode warna hex (`#app-root`, `#app-shell`, `#app-sidebar`, `#app-header`, `#app-main`, mount points modal/toast/loading, slot `includeOptional` CSS & Script, bootstrap `MUKESRA_BOOTSTRAP`, tombol **Cek Koneksi Backend**)
- **Dibuat sebelumnya pada Modul 1.1**: `.gitignore`, `appsscript.json`, `.clasp.json.example`, `deployment/flatten-for-clasp.ps1`, 25 `.gitkeep`.
- **Diperbarui pada Modul 1.2**: `docs/TESTING.md`, `docs/PROGRESS.md`, `docs/HANDOFF.md`, `docs/CHANGELOG.md`.
- **Panduan Manual Ditambahkan**: `deployment/CLASP_SETUP_AND_SMOKE_TEST.md` (setup `clasp` dev & prosedur smoke test `TC-CORE-1.2-05`; tidak mengubah kode Modul 1.2).
- **Pembaruan Sesi Pelaporan Smoke Test Modul 1.2 (23 Desember 2026)**: Pembaruan dokumentasi (`docs/TESTING.md`, `docs/PROGRESS.md`, `docs/HANDOFF.md`, `docs/CHANGELOG.md`, `deployment/CLASP_SETUP_AND_SMOKE_TEST.md`); tidak ada perubahan pada kode utama (`Code.gs`, `Index.html`), manifest `appsscript.json`, atau konfigurasi deployment aman.
- **Pembaruan Penutupan Modul 1.2 — `TC-CORE-1.2-04` (23 Desember 2026)**: Menambahkan `tests/unit/Test_Code.mock.test.js` (zero-dependency `node:test`/`node:assert`/`node:vm`, 20 sub-uji Grup A–G) dan memperbarui dokumentasi penutupan (`docs/TESTING.md`, `docs/PROGRESS.md`, `docs/HANDOFF.md`, `docs/CHANGELOG.md`). Tidak ada perubahan pada `src/`, `appsscript.json`, `.clasp.json`, `deployment/flatten-for-clasp.ps1`, atau `.gitignore`.
- **Dibuat pada Modul 1.3 (23 Desember 2026)**:
  - `src/backend/core/App_Response.gs` — Katalog 16 kode error `API_ERROR_CODES`, generator `requestId` & timestamp WIB (reuse helper `Code.gs`), `createApiSuccessResponse`, `createApiErrorResponse`, `createPaginationMeta`, `createApiException`, `normalizeExceptionToApiError`, `isApiResponseEnvelope`.
  - `src/backend/core/App_Router.gs` — API Gateway `dispatchApiRequest`, registry route (`registerApiRoute`, `getApiRoute`, `listRegisteredApiActions`, `resetApiRoutes_`), route bawaan (`system.ping`, `system.health`, `system.routes`), validasi amplop, serta middleware auth & RBAC *fail-closed* (siap terhubung ke hook Fase 3 `authenticateSessionToken` & `authorizeApiRequest`).
  - `src/frontend/scripts/Script_API.html` — Wrapper klien RPC `window.MukesraAPI` (frozen, bebas hex, manajemen `sessionToken` & `activePeriodId`, `onAuthError`, `generateClientRequestId`, `buildRequestEnvelope`, `request` Promise + timeout, `ping`, `health`, `healthCheckDirect`).
  - `tests/unit/Test_Router_API.mock.test.js` — 21 sub-uji unit & integrasi JS mock (Grup A–F, zero-dependency).
  - Dokumentasi diperbarui: `docs/TESTING.md`, `docs/PROGRESS.md`, `docs/HANDOFF.md`, `docs/CHANGELOG.md`.
  - **Penutupan Modul 1.3 — `TC-CORE-1.3-04` (23 Desember 2026)**: Smoke Test Live GAS DEV lulus penuh (`clasp push` 6 file, `04A`–`04C` `PASS`, `Temp_SmokeTest_13.gs` dihapus, akses tetap `MYSELF`); status Modul 1.3 dinaikkan ke **`COMPLETED`**.
- **Dibuat pada Modul 1.4 (23 Desember 2026)**:
  - `src/backend/core/App_Constants.gs` — Konstanta frozen global (`APP_META`, `APP_ENVIRONMENTS`, `APP_PROPERTY_KEYS`, 17 `APP_SHEET_NAMES`, `APP_PROCESS_TYPES`, 9 `APP_ROLES`, 6 `APP_VERIFIER_TEAMS`, `APP_ROLE_TO_TEAM_MAP`, `APP_USER_STATUS`, `APP_RECORD_STATUS`, `APP_PERIOD_STATUS`, `APP_MUTABLE_PERIOD_STATUSES`, `APP_FULFILLMENT_METHODS`, `APP_DERIVED_VERIFICATION_STATUS`, `APP_DOCUMENT_RULES`, `APP_PAGINATION_DEFAULTS`, `APP_SESSION_DEFAULTS`, `APP_LOCK_DEFAULTS`, `APP_LKSDM_CODES`, `APP_ID_PREFIXES`, `APP_PATTERNS`, `APP_CONFIG_DEFAULTS`).
  - `src/backend/core/App_Config.gs` — Konfigurasi environment `DEV`/`STG`/`PROD` berbasis `PropertiesService.getScriptProperties()` (`getAppEnvironment`, `isProductionEnvironment`, `isDevelopmentEnvironment`, `isStagingEnvironment`, `getScriptProperty`, `getRequiredScriptProperty`, `getAppConfig`, `validateRuntimeConfig`, `getPublicConfigSummary`, `setEnvironmentConfig`).
  - `src/backend/core/App_Validator.gs` — Validator & error handler terpusat (`createValidationResult`, `assertValidOrThrow`, `runWithErrorHandler`, `validateRequiredFields`, `validateNip`, `validateNoHp`, `validateLksdm`, `validateIsoDate`, `validatePeriodId`, `derivePeriodIdFromTmt`, `validateEnum`, `validateEmail`, `validateSafeHttpUrl`, `validateUsername`, `validatePaginationParams`, `validateVerificationCombination` `OPEN-01`, `validateUploadFileMeta` `OPEN-07`).
  - `tests/unit/Test_Core_Config_Validator.mock.test.js` — 15 sub-uji unit & integrasi 6 file `.gs` core (Grup A–E, zero-dependency).
  - Dokumentasi diperbarui: `docs/TESTING.md`, `docs/PROGRESS.md`, `docs/HANDOFF.md`, `docs/CHANGELOG.md`.
  - **Penutupan Modul 1.4 & Fase 1 — `TC-CORE-1.4-04` (23 Desember 2026)**: Smoke Test Live GAS DEV lulus penuh (`clasp push` 9 file, `04A` `7/7 PASS`, `04B` `Router siap`, `Temp_SmokeTest_14.gs` dihapus, akses tetap `MYSELF`, tidak ada perubahan kode utama); status Modul 1.4 dan seluruh Fase 1 (`4/4`) dinaikkan ke **`COMPLETED`**.
- **Dibuat pada Modul 2.1 (23 Desember 2026)**:
  - `src/backend/database/DB_Config.gs` — Konfigurasi koneksi database per environment (`DB_CONFIG_CONSTANTS`, `getDbDatabaseName`, `getDbDriveFolderName`, `getDbConfig`, `isDbConfigured`, `getDbSpreadsheetId`, `getDbSpreadsheet` dengan cache per eksekusi & tanpa bocor raw ID, `getDbSheet`, `resetDbConnectionCache_`).
  - `src/backend/database/DB_Schema.gs` — Single Source of Truth skema **17 sheet** `DB_MUKESRA` (`DB_COLUMN_TYPES`, `getDbSheetNamesOrdered`, `isKnownDbSheet`, `getDbSheetSchema`, `getAllDbSheetSchemas`, `getDbSheetHeaders`, `getDbColumnIndexMap`, `getDbPlainTextColumns`, `getDbPlainTextColumnIndexes`, `getDbSensitiveColumns`, `validateSheetHeadersAgainstSchema`, `serializeRecordToRow`, `deserializeRowToRecord`, `stripSensitiveDbFields`). Kolom `nip`/`no_hp`/`lksdm` bertipe `TEXT` (`@`), `USERS` tanpa plaintext `password`, `MASTER_KP` bertanda `OPEN-02`, `AUDIT_LOG` bertanda `appendOnly: true`.
  - `tests/unit/Test_DB_Schema_Config.mock.test.js` — `11` sub-uji unit & integrasi seluruh `8` file `.gs` backend (Grup A–E, zero-dependency).
  - Dokumentasi diperbarui: `docs/TESTING.md`, `docs/PROGRESS.md`, `docs/HANDOFF.md`, `docs/CHANGELOG.md`.
  - **Penutupan Modul 2.1 — `TC-DB-2.1-04` (23 Desember 2026)**: Smoke Test Live GAS DEV lulus penuh (`clasp push` 11 file pasca-`clasp login` ulang, `04A` `6/6 PASS`, `04B` `Router siap`, `Temp_SmokeTest_21.gs` dihapus, akses tetap `MYSELF`, kode utama tidak diubah); status Modul 2.1 dinaikkan ke **`COMPLETED`**.
- **Dibuat pada Modul 2.2 (23 Desember 2026)**:
  - `src/backend/database/DB_Initializer.gs` — Inisialisasi idempotent 17 sheet, freeze header baris 1, Plain Text `'@'` (`nip`/`no_hp`/`lksdm`), batch-only (`0` `.setValue`/`.appendRow`), terlindung `LockService.waitLock()`, seed referensi (`9` role, `8` doc types, `24` status, `7` config), & `seedDummyUsers` (`20` akun dummy `19 AKTIF`/`1 NONAKTIF`, SHA-256 salted hash, ditolak di `PROD`, password dari parameter atau `DEV_DUMMY_SEED_PASSWORD`).
  - `tests/unit/Test_DB_Initializer.mock.test.js` — `7` sub-uji unit & integrasi seluruh `9` file `.gs` backend (Grup A–E, SHA-256 nyata via `node:crypto`).
  - Dokumentasi diperbarui: `docs/TESTING.md`, `docs/PROGRESS.md`, `docs/HANDOFF.md`, `docs/CHANGELOG.md`.
  - **Penutupan Modul 2.2 — `TC-DB-2.2-04` (23 Desember 2026)**: Smoke Test Live GAS DEV lulus penuh pada Google Spreadsheet `DB_MUKESRA_DEV` nyata (`clasp push` 12 file, `04A` `5/5 PASS`, `04B` `Router siap`, `Temp_SmokeTest_22.gs` dihapus, Spreadsheet & Web App tetap Restricted/`MYSELF`, kode utama tidak diubah); status Modul 2.2 dinaikkan ke **`COMPLETED`**.
- **Dibuat pada Modul 2.3 (23 Desember 2026)**:
  - `src/backend/database/DB_Repository.gs` — Operasi baca/tulis 100% batch (`getValues`/`setValues`), Plain Text `'@'`, cache referensi `CacheService` + auto-invalidation, search non-sensitif (mengecualikan `password_hash`/`password_salt`), composite PK, soft delete non-destruktif, dan proteksi keras `AUDIT_LOG` `appendOnly` (`RBAC_FORBIDDEN`).
  - `tests/unit/Test_DB_Repository.mock.test.js` — `6` sub-uji unit & integrasi seluruh `10` file `.gs` backend (Grup A–F, zero-dependency).
  - Dokumentasi diperbarui: `docs/TESTING.md`, `docs/PROGRESS.md`, `docs/HANDOFF.md`, `docs/CHANGELOG.md`.
  - **Penutupan Modul 2.3 — `TC-DB-2.3-04` (23 Desember 2026)**: Smoke Test Live GAS DEV lulus penuh pada `DB_MUKESRA_DEV` nyata (`clasp push` 13 file, `04A` `6/6 PASS`, `04B` `Router siap`, baris dummy `PGW-SMK23` & `Temp_SmokeTest_23.gs` dibersihkan, Spreadsheet & Web App tetap Restricted/`MYSELF`, kode utama tidak diubah); status Modul 2.3 dinaikkan ke **`COMPLETED`**.
- **Dibuat/Diperbarui pada Modul 2.4 (23 Desember 2026)**:
  - `src/backend/database/DB_Lock.gs` — Utilitas `LockService.getScriptLock()` dengan re-entrancy guard (`withDbScriptLock`, `isDbScriptLockHeld`, `resetDbLockState_`), generator **12 format ID unik** sesuai `docs/DATABASE.md` (`generateDbEntityId`, `generateDbBatchIds`, `buildVerificationId`, `buildPeriodId`, `getDbEntityIdSpec`), optimistic version checking (`validateExpectedVersion`, `computeNextVersion`, `assertExpectedVersion`), dan wrapper tulis terkunci/berversi (`dbInsertRowLocked`, `dbInsertRowsLocked`, `dbUpdateRowWithVersion`, `dbBatchUpdateRowsWithVersion`, `dbSoftDeleteRowWithVersion`).
  - `src/backend/database/DB_Repository.gs` — Edit aditif backwards-compatible: `dbReadColumnValues(sheetName, fieldName)` (1 kali batch baca kolom) serta dukungan opsional `expectedVersion` / `incrementVersion` pada `dbUpdateRow`, `dbBatchUpdateRows` (atomic pre-check sebelum `setValues`), dan `dbSoftDeleteRow`.
  - `tests/unit/Test_DB_Lock.mock.test.js` — `15` sub-uji unit & integrasi seluruh `11` file `.gs` backend (Grup A–E, zero-dependency).
  - Dokumentasi diperbarui: `docs/TESTING.md`, `docs/PROGRESS.md`, `docs/HANDOFF.md`, `docs/CHANGELOG.md`.
  - **Penutupan Modul 2.4 — `TC-DB-2.4-04` (23 Desember 2026)**: Smoke Test Live GAS DEV lulus penuh pada `DB_MUKESRA_DEV` nyata (`clasp push` 14 file, `04A` `6/6 PASS`, `04B` `Router siap`, baris dummy `MASTER_PEGAWAI` & `Temp_SmokeTest_24.gs` dibersihkan, Spreadsheet & Web App tetap Restricted/`MYSELF`, kode utama tidak diubah); status Modul 2.4 dinaikkan ke **`COMPLETED`**.
  - **Tidak diubah**: seluruh file Fase 1 & Modul 2.1–2.2, `appsscript.json`, `.clasp.json`, `deployment/flatten-for-clasp.ps1`, dan `.gitignore`.
- **Tidak diubah**: 3 file sumber asli (`DATA NOMINATIF TAHUN 2027.xlsx`, `Rencana Pengembangan Dashboard Mukesra-01.pdf`, `Panduan Eksekusi Pengembangan Dashboard-02.pdf`).

## 5. Existing Functions & Testing Result

- **Existing Functions (`src/backend/core/Code.gs`)**:
  - `doGet(e)` — Menyajikan `Index.html` dengan sanitasi `page`, viewport meta, dan `XFrameOptionsMode.DEFAULT`.
  - `include(filename)` — Memuat HTML partial wajib dengan validasi nama file ketat.
  - `includeOptional(filename)` — Memuat HTML partial opsional dengan validasi nama file ketat (fallback `''` jika file belum tersedia).
  - `apiRequest(requestEnvelope)` — Delegasi ke `dispatchApiRequest` (Modul 1.3) atau amplop error `INTERNAL_ERROR` baku jika router belum terpasang.
  - `healthCheck()` — Diagnostik kesiapan entry point berformat amplop `API_CONTRACT.md`.
- **Existing Functions (`src/backend/core/App_Response.gs`)**:
  - `API_ERROR_CODES`, `generateRequestId()`, `getWibTimestamp()`, `isValidApiErrorCode()`, `createApiErrorItem()`, `createPaginationMeta()`, `createApiSuccessResponse()`, `createApiErrorResponse()`, `createApiException()`, `normalizeExceptionToApiError()`, `isApiResponseEnvelope()`.
- **Existing Functions (`src/backend/core/App_Router.gs`)**:
  - `registerApiRoute()`, `getApiRoute()`, `listRegisteredApiActions()`, `dispatchApiRequest()`, `resetApiRoutes_()`. Route bawaan: `system.ping`, `system.health`, `system.routes`.
- **Existing Client API (`src/frontend/scripts/Script_API.html`)**:
  - `window.MukesraAPI`: `isGasAvailable`, `setSessionToken`, `getSessionToken`, `clearSessionToken`, `setActivePeriodId`, `getActivePeriodId`, `onAuthError`, `generateClientRequestId`, `buildRequestEnvelope`, `request`, `ping`, `health`, `healthCheckDirect`.
- **Testing Result Modul 1.1**: **`4/4 PASS`** (`TC-CORE-1.1-01`–`04`).
- **Testing Result Modul 1.2**: **`5/5` kategori uji `PASS`** — `3/3 PASS` statis/build (`TC-CORE-1.2-01`–`03`), **`20/20 PASS` unit test runtime JS mock lokal** (`TC-CORE-1.2-04` di `tests/unit/Test_Code.mock.test.js`, Node.js `v26.8.1`, `0 fail, 0 skipped`; regresi `flatten-for-clasp.ps1` default & `-IncludeTests` menghasilkan `1 manifest, 1 .gs, 1 .html`), dan **`4/4 PASS` Smoke Test Live GAS DEV** (`TC-CORE-1.2-05A`–`05D` via `clasp` + Node.js `v26.8.1`, akses `MYSELF`, `healthCheck()` diverifikasi via `testHealthCheck()` sementara di Editor, `runTempSmokeTest()` dijalankan tanpa akhiran `_`, dan `Temp_SmokeTest.gs` telah dihapus). Lihat [TESTING.md](TESTING.md).
- **Existing Functions (`src/backend/core/App_Config.gs`)**:
  - `getAppEnvironment()`, `isProductionEnvironment()`, `isDevelopmentEnvironment()`, `isStagingEnvironment()`, `getScriptProperty()`, `getRequiredScriptProperty()`, `getAppConfig()`, `validateRuntimeConfig()`, `getPublicConfigSummary()`, `setEnvironmentConfig()`.
- **Existing Functions (`src/backend/core/App_Validator.gs`)**:
  - `createValidationResult()`, `assertValidOrThrow()`, `runWithErrorHandler()`, `validateRequiredFields()`, `validateNip()`, `validateNoHp()`, `validateLksdm()`, `validateIsoDate()`, `validatePeriodId()`, `derivePeriodIdFromTmt()`, `validateEnum()`, `validateEmail()`, `validateSafeHttpUrl()`, `validateUsername()`, `validatePaginationParams()`, `validateVerificationCombination()`, `validateUploadFileMeta()`.
- **Testing Result Modul 1.3**: **`4/4` kategori uji `PASS`** — `TC-CORE-1.3-01` statis/isolasi, `TC-CORE-1.3-02` **`21/21 PASS`** unit+integrasi JS mock di `tests/unit/Test_Router_API.mock.test.js`, `TC-CORE-1.3-03` regresi **`41/41 PASS`** + flatten `1 manifest, 3 .gs, 2 .html`, dan **`TC-CORE-1.3-04` (`04A`–`04C`) `PASS`** Smoke Test Live GAS DEV via `clasp` (6 file, tombol **Cek Koneksi Backend** menampilkan `Router siap`, `runSmokeTestModul13()` `5/5 PASS`, `userHtmlFrame` `MukesraAPI.ping()`/`health()`/`system.routes` sesuai kontrak, akses tetap `MYSELF`, `Temp_SmokeTest_13.gs` dihapus). Lihat [TESTING.md](TESTING.md).
- **Existing Functions (`src/backend/database/DB_Config.gs`)**:
  - `DB_CONFIG_CONSTANTS`, `getDbDatabaseName()`, `getDbDriveFolderName()`, `getDbConfig()`, `isDbConfigured()`, `getDbSpreadsheetId()`, `getDbSpreadsheet()`, `getDbSheet()`, `resetDbConnectionCache_()`.
- **Existing Functions (`src/backend/database/DB_Schema.gs`)**:
  - `DB_COLUMN_TYPES`, `getDbSheetNamesOrdered()`, `isKnownDbSheet()`, `getDbSheetSchema()`, `getAllDbSheetSchemas()`, `getDbSheetHeaders()`, `getDbColumnIndexMap()`, `getDbPlainTextColumns()`, `getDbPlainTextColumnIndexes()`, `getDbSensitiveColumns()`, `validateSheetHeadersAgainstSchema()`, `serializeRecordToRow()`, `deserializeRowToRecord()`, `stripSensitiveDbFields()`.
- **Testing Result Modul 1.4**: **`4/4` kategori uji `PASS`** — `TC-CORE-1.4-01` statis/isolasi, `TC-CORE-1.4-02` **`15/15 PASS`** unit+integrasi JS mock di `tests/unit/Test_Core_Config_Validator.mock.test.js`, `TC-CORE-1.4-03` regresi **`56/56 PASS`** + flatten `1 manifest, 6 .gs, 2 .html`, dan **`TC-CORE-1.4-04` (`04A`–`04B`) `PASS`** Smoke Test Live GAS DEV via `clasp` (9 file, `runSmokeTestModul14()` `7/7 PASS`, `[API_ERROR]` tercatat hanya di server log, `Router siap` di Web App DEV, akses tetap `MYSELF`, `Temp_SmokeTest_14.gs` dihapus). Lihat [TESTING.md](TESTING.md).
- **Existing Functions (`src/backend/database/DB_Initializer.gs`)**:
  - `getSeedRolesData()`, `getSeedDocumentTypesData()`, `getSeedStatusReferenceData()`, `getSeedConfigData()`, `getDummyUsersSeedSpecs()`, `ensureAllDbSheets()`, `seedReferenceTables()`, `seedDummyUsers()`, `initializeDatabase()`.
- **Testing Result Modul 2.1**: **`4/4` kategori uji `PASS`** — `TC-DB-2.1-01` statis/keamanan skema, `TC-DB-2.1-02` **`11/11 PASS`** unit+integrasi JS mock di `tests/unit/Test_DB_Schema_Config.mock.test.js`, `TC-DB-2.1-03` regresi **`67/67 PASS`** + flatten `1 manifest, 8 .gs, 2 .html`, dan **`TC-DB-2.1-04` (`04A`–`04B`) `PASS`** Smoke Test Live GAS DEV via `clasp` (11 file pasca-`clasp login` ulang, `runSmokeTestModul21()` `6/6 PASS`, `Router siap` di Web App DEV, akses tetap `MYSELF`, `Temp_SmokeTest_21.gs` dihapus). Lihat [TESTING.md](TESTING.md).
- **Existing Functions (`src/backend/database/DB_Repository.gs`)**:
  - `dbFindAll()`, `dbReadColumnValues()`, `dbGetReferenceTable()`, `dbFindById()`, `dbFindByField()`, `dbFindOne()`, `dbQuery()`, `dbInsertRows()`, `dbInsertRow()`, `dbUpdateRow()`, `dbBatchUpdateRows()`, `dbSoftDeleteRow()`, `invalidateDbReferenceCache()`.
- **Existing Functions (`src/backend/database/DB_Lock.gs`)**:
  - `DB_ENTITY_TYPES`, `withDbScriptLock()`, `isDbScriptLockHeld()`, `resetDbLockState_()`, `getDbEntityIdSpec()`, `buildVerificationId()`, `buildPeriodId()`, `generateDbBatchIds()`, `generateDbEntityId()`, `validateExpectedVersion()`, `computeNextVersion()`, `assertExpectedVersion()`, `dbInsertRowLocked()`, `dbInsertRowsLocked()`, `dbUpdateRowWithVersion()`, `dbBatchUpdateRowsWithVersion()`, `dbSoftDeleteRowWithVersion()`.
- **Testing Result Modul 2.2**: **`4/4` kategori uji `PASS`** — `TC-DB-2.2-01` statis/batch-only, `TC-DB-2.2-02` **`7/7 PASS`** unit+integrasi JS mock di `tests/unit/Test_DB_Initializer.mock.test.js`, `TC-DB-2.2-03` regresi **`74/74 PASS`** + flatten `1 manifest, 9 .gs, 2 .html`, dan **`TC-DB-2.2-04` (`04A`–`04B`) `PASS`** Smoke Test Live GAS DEV pada `DB_MUKESRA_DEV` nyata (`runSmokeTestModul22()` `5/5 PASS`, idempotency, Plain Text `'@'`, 20 SHA-256 salted hash tanpa plaintext, `Router siap`, Restricted/`MYSELF`, `Temp_SmokeTest_22.gs` dihapus). Lihat [TESTING.md](TESTING.md).
- **Testing Result Modul 2.3**: **`4/4` kategori uji `PASS`** — `TC-DB-2.3-01` statis/batch-only, `TC-DB-2.3-02` **`6/6 PASS`** unit+integrasi JS mock di `tests/unit/Test_DB_Repository.mock.test.js`, `TC-DB-2.3-03` regresi **`80/80 PASS`** + flatten `1 manifest, 10 .gs, 2 .html`, dan **`TC-DB-2.3-04` (`04A`–`04B`) `PASS`** Smoke Test Live GAS DEV pada `DB_MUKESRA_DEV` nyata (`runSmokeTestModul23()` `6/6 PASS`, cleanup `PGW-SMK23` & `Temp_SmokeTest_23.gs`, `Router siap`, Restricted/`MYSELF`). Lihat [TESTING.md](TESTING.md).
- **Testing Result Modul 2.4**: **`4/4` kategori uji `PASS`** — `TC-DB-2.4-01` statis/batch-only (`FORBIDDEN_SINGLE_OPS: 0`), `TC-DB-2.4-02` **`15/15 PASS`** unit+integrasi JS mock di `tests/unit/Test_DB_Lock.mock.test.js`, `TC-DB-2.4-03` regresi **`95/95 PASS`** + flatten `1 manifest, 11 .gs, 2 .html`, dan **`TC-DB-2.4-04` (`04A`–`04B`) `PASS`** Smoke Test Live GAS DEV pada `DB_MUKESRA_DEV` nyata (`runSmokeTestModul24()` `6/6 PASS`, cleanup baris dummy `MASTER_PEGAWAI` & `Temp_SmokeTest_24.gs`, `Router siap`, Restricted/`MYSELF`). Lihat [TESTING.md](TESTING.md).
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
6. Untuk `clasp push` di Windows gunakan casing direktori asli NTFS (`cd D:\MUKESRA`); bila sesi OAuth `clasp` kedaluwarsa jalankan `clasp login` ulang sebelum `clasp push`; selalu *refresh* (`F5`) tab Apps Script Editor setelah `clasp push`; dan fungsi pengujian yang akan dijalankan langsung lewat dropdown Editor tidak boleh berakhiran `_`.

## 8. Next Action & Resume Instruction

- **Next Action**: Modul 2.4 telah **`COMPLETED`**. Siap melanjutkan ke **Fase 2 — Database Foundation, Modul 2.5 (`src/backend/database/DB_Migration.gs`)**.
- **Prompt Singkat (Fase 2 Modul 2.5)**:
  > Lanjutkan Dashboard Mukesra BRIN. Fase 2 — Database Foundation, Modul 2.5 — Migration & Backup Helpers (`DB_Migration.gs`). Baca `docs/PROJECT_BRIEF.md`, `docs/HANDOFF.md`, `docs/PROGRESS.md`, `docs/ROADMAP.md`, `docs/DATABASE.md`, dan kode lapisan `database/`. Kerjakan modul ini saja.
