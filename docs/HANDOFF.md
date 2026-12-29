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

- **Current Phase**: Fase 7 — Verification & Document Management **`PARTIALLY_COMPLETED`** (`6/6` modul `7.1`–`7.6 IMPLEMENTED`, **`255/255`** mock `PASS`, flatten **`71` file**; menunggu persetujuan `clasp push` & uji manual Drive/Browser DEV) · Fase 0–6 `COMPLETED`
- **Modul Selesai (`34/60` — `COMPLETED`)**: Fase 0 (`0.1`–`0.4`), Fase 1 (`1.1`–`1.4`), Fase 2 (`2.1`–`2.5`), Fase 3 (`3.1`–`3.5`), Fase 4 (`4.1`–`4.5`), Fase 5 (`5.1`–`5.6`, `5.5` provisional `OPEN-02`), Fase 6 (`6.1`–`6.5`, commit checkpoint **`8f6b374`**).
- **Modul Sedang Berjalan (`6/60` — `IMPLEMENTED`)**: **Fase 7 (`7.1`–`7.6`)** — `Verification_Validator.gs`, `Verification_Workflow.gs`, `Verification_Finalization.gs`, `Verification_Service.gs`, `Document_Permission.gs`, `Document_Upload.gs`, `Document_Repository.gs`, `Document_Service.gs`, `Styles_Verification.html`, `Page_Verification.html`, `Script_Document.html`, `Script_Verification.html` + integrasi `App_Constants.gs`, `App_Validator.gs`, `App_Router.gs`, `RBAC_Guard.gs`, `Master_Pensiun.gs`, `Index.html`, `Component_Table.html`, `Script_App.html`, `Script_MasterData.html` + `Test_Fase7_Verification_Documents.mock.test.js` (`255/255 PASS`).
- **Modul Belum Dikerjakan (`20/60` — `NOT_STARTED`)**: Fase 8 (`8.1`) s.d. Fase 11 (`11.8`).
- **Last Completed Module**: **Fase 6 (`6.1`–`6.5`) Import & Reconciliation (`COMPLETED`, 29 Des 2026; commit checkpoint `8f6b374`)**.
- **Next Module**: Push `dist/` (`71` file) ke GAS DEV setelah persetujuan pengguna, konfigurasikan `DRIVE_ROOT_FOLDER_ID` DEV (folder privat), lakukan uji manual Fase 7 di browser & Drive DEV, lalu naikkan Fase 7 → `COMPLETED` & lanjut **Fase 8 (`8.1`–`8.4`)**.
- **Git**: Branch `main`, commit checkpoint Fase 5 **`8342b05`** (`docs(fase-5): finalize Fase 5 COMPLETED checkpoint before Fase 6`); perubahan Fase 6 belum di-commit (menunggu manual test Live GAS DEV).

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
  - Dokumentasi diperbarui: `docs/TESTING.md`, `docs/PROGRESS.md`, `docs/HANDOFF.md`, `docs/CHANGELOG.md`, `docs/PERMISSIONS.md`, `docs/DECISIONS.md`.
  - **Penutupan Modul 1.3 — `TC-CORE-1.3-04` (23 Desember 2026)**: Smoke Test Live GAS DEV lulus penuh (`clasp push` 6 file, `04A`–`04C` `PASS`, `Temp_SmokeTest_13.gs` dihapus, akses tetap `MYSELF`); status Modul 1.3 dinaikkan ke **`COMPLETED`**.
- **Dibuat pada Modul 1.4 (23 Desember 2026)**:
  - `src/backend/core/App_Constants.gs` — Konstanta frozen global (`APP_META`, `APP_ENVIRONMENTS`, `APP_PROPERTY_KEYS`, 17 `APP_SHEET_NAMES`, `APP_PROCESS_TYPES`, 9 `APP_ROLES`, 6 `APP_VERIFIER_TEAMS`, `APP_ROLE_TO_TEAM_MAP`, `APP_USER_STATUS`, `APP_RECORD_STATUS`, `APP_PERIOD_STATUS`, `APP_MUTABLE_PERIOD_STATUSES`, `APP_FULFILLMENT_METHODS`, `APP_DERIVED_VERIFICATION_STATUS`, `APP_DOCUMENT_RULES`, `APP_PAGINATION_DEFAULTS`, `APP_SESSION_DEFAULTS`, `APP_LOCK_DEFAULTS`, `APP_LKSDM_CODES`, `APP_ID_PREFIXES`, `APP_PATTERNS`, `APP_CONFIG_DEFAULTS`).
  - `src/backend/core/App_Config.gs` — Konfigurasi environment `DEV`/`STG`/`PROD` berbasis `PropertiesService.getScriptProperties()` (`getAppEnvironment`, `isProductionEnvironment`, `isDevelopmentEnvironment`, `isStagingEnvironment`, `getScriptProperty`, `getRequiredScriptProperty`, `getAppConfig`, `validateRuntimeConfig`, `getPublicConfigSummary`, `setEnvironmentConfig`).
  - `src/backend/core/App_Validator.gs` — Validator & error handler terpusat (`createValidationResult`, `assertValidOrThrow`, `runWithErrorHandler`, `validateRequiredFields`, `validateNip`, `validateNoHp`, `validateLksdm`, `validateIsoDate`, `validatePeriodId`, `derivePeriodIdFromTmt`, `validateEnum`, `validateEmail`, `validateSafeHttpUrl`, `validateUsername`, `validatePaginationParams`, `validateVerificationCombination` `OPEN-01`, `validateUploadFileMeta` `OPEN-07`).
  - `tests/unit/Test_Core_Config_Validator.mock.test.js` — 15 sub-uji unit & integrasi 6 file `.gs` core (Grup A–E, zero-dependency).
  - Dokumentasi diperbarui: `docs/TESTING.md`, `docs/PROGRESS.md`, `docs/HANDOFF.md`, `docs/CHANGELOG.md`, `docs/PERMISSIONS.md`, `docs/DECISIONS.md`.
  - **Penutupan Modul 1.4 & Fase 1 — `TC-CORE-1.4-04` (23 Desember 2026)**: Smoke Test Live GAS DEV lulus penuh (`clasp push` 9 file, `04A` `7/7 PASS`, `04B` `Router siap`, `Temp_SmokeTest_14.gs` dihapus, akses tetap `MYSELF`, tidak ada perubahan kode utama); status Modul 1.4 dan seluruh Fase 1 (`4/4`) dinaikkan ke **`COMPLETED`**.
- **Dibuat pada Modul 2.1 (23 Desember 2026)**:
  - `src/backend/database/DB_Config.gs` — Konfigurasi koneksi database per environment (`DB_CONFIG_CONSTANTS`, `getDbDatabaseName`, `getDbDriveFolderName`, `getDbConfig`, `isDbConfigured`, `getDbSpreadsheetId`, `getDbSpreadsheet` dengan cache per eksekusi & tanpa bocor raw ID, `getDbSheet`, `resetDbConnectionCache_`).
  - `src/backend/database/DB_Schema.gs` — Single Source of Truth skema **17 sheet** `DB_MUKESRA` (`DB_COLUMN_TYPES`, `getDbSheetNamesOrdered`, `isKnownDbSheet`, `getDbSheetSchema`, `getAllDbSheetSchemas`, `getDbSheetHeaders`, `getDbColumnIndexMap`, `getDbPlainTextColumns`, `getDbPlainTextColumnIndexes`, `getDbSensitiveColumns`, `validateSheetHeadersAgainstSchema`, `serializeRecordToRow`, `deserializeRowToRecord`, `stripSensitiveDbFields`). Kolom `nip`/`no_hp`/`lksdm` bertipe `TEXT` (`@`), `USERS` tanpa plaintext `password`, `MASTER_KP` bertanda `OPEN-02`, `AUDIT_LOG` bertanda `appendOnly: true`.
  - `tests/unit/Test_DB_Schema_Config.mock.test.js` — `11` sub-uji unit & integrasi seluruh `8` file `.gs` backend (Grup A–E, zero-dependency).
  - Dokumentasi diperbarui: `docs/TESTING.md`, `docs/PROGRESS.md`, `docs/HANDOFF.md`, `docs/CHANGELOG.md`, `docs/PERMISSIONS.md`, `docs/DECISIONS.md`.
  - **Penutupan Modul 2.1 — `TC-DB-2.1-04` (23 Desember 2026)**: Smoke Test Live GAS DEV lulus penuh (`clasp push` 11 file pasca-`clasp login` ulang, `04A` `6/6 PASS`, `04B` `Router siap`, `Temp_SmokeTest_21.gs` dihapus, akses tetap `MYSELF`, kode utama tidak diubah); status Modul 2.1 dinaikkan ke **`COMPLETED`**.
- **Dibuat pada Modul 2.2 (23 Desember 2026)**:
  - `src/backend/database/DB_Initializer.gs` — Inisialisasi idempotent 17 sheet, freeze header baris 1, Plain Text `'@'` (`nip`/`no_hp`/`lksdm`), batch-only (`0` `.setValue`/`.appendRow`), terlindung `LockService.waitLock()`, seed referensi (`9` role, `8` doc types, `24` status, `7` config), & `seedDummyUsers` (`20` akun dummy `19 AKTIF`/`1 NONAKTIF`, SHA-256 salted hash, ditolak di `PROD`, password dari parameter atau `DEV_DUMMY_SEED_PASSWORD`).
  - `tests/unit/Test_DB_Initializer.mock.test.js` — `7` sub-uji unit & integrasi seluruh `9` file `.gs` backend (Grup A–E, SHA-256 nyata via `node:crypto`).
  - Dokumentasi diperbarui: `docs/TESTING.md`, `docs/PROGRESS.md`, `docs/HANDOFF.md`, `docs/CHANGELOG.md`, `docs/PERMISSIONS.md`, `docs/DECISIONS.md`.
  - **Penutupan Modul 2.2 — `TC-DB-2.2-04` (23 Desember 2026)**: Smoke Test Live GAS DEV lulus penuh pada Google Spreadsheet `DB_MUKESRA_DEV` nyata (`clasp push` 12 file, `04A` `5/5 PASS`, `04B` `Router siap`, `Temp_SmokeTest_22.gs` dihapus, Spreadsheet & Web App tetap Restricted/`MYSELF`, kode utama tidak diubah); status Modul 2.2 dinaikkan ke **`COMPLETED`**.
- **Dibuat pada Modul 2.3 (23 Desember 2026)**:
  - `src/backend/database/DB_Repository.gs` — Operasi baca/tulis 100% batch (`getValues`/`setValues`), Plain Text `'@'`, cache referensi `CacheService` + auto-invalidation, search non-sensitif (mengecualikan `password_hash`/`password_salt`), composite PK, soft delete non-destruktif, dan proteksi keras `AUDIT_LOG` `appendOnly` (`RBAC_FORBIDDEN`).
  - `tests/unit/Test_DB_Repository.mock.test.js` — `6` sub-uji unit & integrasi seluruh `10` file `.gs` backend (Grup A–F, zero-dependency).
  - Dokumentasi diperbarui: `docs/TESTING.md`, `docs/PROGRESS.md`, `docs/HANDOFF.md`, `docs/CHANGELOG.md`, `docs/PERMISSIONS.md`, `docs/DECISIONS.md`.
  - **Penutupan Modul 2.3 — `TC-DB-2.3-04` (23 Desember 2026)**: Smoke Test Live GAS DEV lulus penuh pada `DB_MUKESRA_DEV` nyata (`clasp push` 13 file, `04A` `6/6 PASS`, `04B` `Router siap`, baris dummy `PGW-SMK23` & `Temp_SmokeTest_23.gs` dibersihkan, Spreadsheet & Web App tetap Restricted/`MYSELF`, kode utama tidak diubah); status Modul 2.3 dinaikkan ke **`COMPLETED`**.
- **Dibuat/Diperbarui pada Modul 2.4 (23 Desember 2026)**:
  - `src/backend/database/DB_Lock.gs` — Utilitas `LockService.getScriptLock()` dengan re-entrancy guard (`withDbScriptLock`, `isDbScriptLockHeld`, `resetDbLockState_`), generator **12 format ID unik** sesuai `docs/DATABASE.md` (`generateDbEntityId`, `generateDbBatchIds`, `buildVerificationId`, `buildPeriodId`, `getDbEntityIdSpec`), optimistic version checking (`validateExpectedVersion`, `computeNextVersion`, `assertExpectedVersion`), dan wrapper tulis terkunci/berversi (`dbInsertRowLocked`, `dbInsertRowsLocked`, `dbUpdateRowWithVersion`, `dbBatchUpdateRowsWithVersion`, `dbSoftDeleteRowWithVersion`).
  - `src/backend/database/DB_Repository.gs` — Edit aditif backwards-compatible: `dbReadColumnValues(sheetName, fieldName)` (1 kali batch baca kolom) serta dukungan opsional `expectedVersion` / `incrementVersion` pada `dbUpdateRow`, `dbBatchUpdateRows` (atomic pre-check sebelum `setValues`), dan `dbSoftDeleteRow`.
  - `tests/unit/Test_DB_Lock.mock.test.js` — `15` sub-uji unit & integrasi seluruh `11` file `.gs` backend (Grup A–E, zero-dependency).
  - Dokumentasi diperbarui: `docs/TESTING.md`, `docs/PROGRESS.md`, `docs/HANDOFF.md`, `docs/CHANGELOG.md`, `docs/PERMISSIONS.md`, `docs/DECISIONS.md`.
  - **Penutupan Modul 2.4 — `TC-DB-2.4-04` (23 Desember 2026)**: Smoke Test Live GAS DEV lulus penuh pada `DB_MUKESRA_DEV` nyata (`clasp push` 14 file, `04A` `6/6 PASS`, `04B` `Router siap`, baris dummy `MASTER_PEGAWAI` & `Temp_SmokeTest_24.gs` dibersihkan, Spreadsheet & Web App tetap Restricted/`MYSELF`, kode utama tidak diubah); status Modul 2.4 dinaikkan ke **`COMPLETED`**.
- **Dibuat pada Modul 2.5 (23 Desember 2026)**:
  - `src/backend/database/DB_Migration.gs` — Registry migrasi terversi (`DB_MIGRATION_CONFIG_KEYS`, `registerDbMigration`, `listRegisteredDbMigrations`, `getDbMigrationState`, `resetDbMigrationsForTest_`), validasi skema read-only (`validateSheetSchema`, `validateDatabaseSchema`, `getDatabaseHealthReport` tanpa bocor raw ID), penyelarasan non-destruktif (`alignMissingSchemaColumns`), dan eksekutor migrasi idempotent terlindung `withDbScriptLock()` (`runPendingMigrations`).
  - `tests/unit/Test_DB_Migration.mock.test.js` — `9` sub-uji unit & integrasi seluruh `12` file `.gs` backend (Grup A–D, zero-dependency).
  - Dokumentasi diperbarui: `docs/TESTING.md`, `docs/PROGRESS.md`, `docs/HANDOFF.md`, `docs/CHANGELOG.md`, `docs/PERMISSIONS.md`, `docs/DECISIONS.md`.
  - **Penutupan Modul 2.5 & Fase 2 (`5/5`) — `TC-DB-2.5-04` (23 Desember 2026)**: Smoke Test Live GAS DEV lulus penuh pada `DB_MUKESRA_DEV` nyata (`clasp push` 15 file, `04A` `6/6 PASS`, `04B` `Router siap`, `Temp_SmokeTest_25.gs` dihapus, Spreadsheet & Web App tetap Restricted/`MYSELF`, kode utama tidak diubah); Modul 2.5 dan seluruh Fase 2 dinaikkan ke **`COMPLETED`**.
- **Dibuat pada Modul 3.1 (24 Desember 2026)**:
  - `src/backend/auth/Auth_Identity.gs` — Identifikasi akun pengguna Provisional Sheet Auth (`ADR-011`) + abstraksi provider (`SHEET_PROVISIONAL`, stub fail-closed `WORKSPACE_SSO` untuk `OPEN-03-PROD`, `registerAuthIdentityProvider`), hashing SHA-256 salted (reuse `computeSaltedSha256Hex_()` dari `DB_Initializer.gs`), perbandingan waktu konstan (`constantTimeEquals_`), kebijakan password, pencarian aman (`findUserByUsername`, `findUserById`, `findUserByEmail`, `sanitizeUserIdentity` tanpa hash/salt), validasi akun aktif (`assertUserAccountActive`), `identifyUser`, dan `reverifyUserIdentityById`. Tanpa akses langsung `SpreadsheetApp`/`DriveApp`/`CacheService`/`LockService`.
  - `tests/unit/Test_Auth_Identity.mock.test.js` — `13` sub-uji unit & integrasi seluruh `13` file `.gs` backend (Grup A–E, zero-dependency + `node:crypto` SHA-256 nyata).
  - Dokumentasi diperbarui: `docs/TESTING.md`, `docs/PROGRESS.md`, `docs/HANDOFF.md`, `docs/CHANGELOG.md`, `docs/PERMISSIONS.md`, `docs/DECISIONS.md`.
  - **Penutupan Modul 3.1 — `TC-AUTH-3.1-04` (24 Desember 2026)**: Smoke Test Live GAS DEV lulus penuh pada `DB_MUKESRA_DEV` nyata (`clasp push` 16 file, `04A` `runSmokeTestModul31()` `7/7 PASS` read-only, `04B` `Cek Koneksi Backend` `Router siap` / `REQ-20261224-4E1AD379`, Restricted/`MYSELF`, kode utama tidak diubah); Modul 3.1 dinaikkan ke **`COMPLETED`**.
  - **Tidak diubah**: seluruh file Fase 1 & Fase 2, `appsscript.json`, `.clasp.json`, `deployment/flatten-for-clasp.ps1`, dan `.gitignore`.
- **Dibuat/Diubah pada Modul 3.2 (24 Desember 2026)**:
  - `src/backend/auth/Auth_Session.gs` — Sesi token acak 64 hex di `CacheService` (cache key = hash SHA-256 token via `computePasswordHash`; TTL cache = TTL sesi + 300 dtk, maks 21600), `generateSessionToken`, `createSession`, `revokeSession`, **`authenticateSessionToken`** (hook `App_Router.gs`; fail-closed, tidak melempar; verifikasi ulang akun/role tiap request lewat `reverifyUserIdentityById`; `AUTH_SESSION_EXPIRED` pada masa tenggang; sliding refresh bila sisa < 50%), pembatas login gagal (`getLoginFailureCount`, `isLoginLocked`, `recordLoginFailure`, `clearLoginFailures`; 5 gagal/jendela 15 menit per username, mencakup username tak dikenal).
  - `src/backend/auth/Auth_Service.gs` — `registerAuthRoutes()` (route `loginUser` publik, `logoutUser`, `getSessionContext`; handler privat `handle*_` agar tidak terekspos `google.script.run`), audit `LOGIN`/`LOGIN_FAILED`/`LOGOUT` ke `AUDIT_LOG` (best-effort, tanpa password), `last_login_at` diperbarui tanpa menaikkan `version`, `activePeriod` dari `PERIODS` berstatus `AKTIF`. `permissions` & `allowedMenus` dikembalikan `[]` sampai Modul 3.3.
  - `src/frontend/pages/Page_Login.html`, `scripts/Script_Auth.html` (`window.MukesraAuth`: `init`, `login`, `logout`, `restoreSession`, `getCurrentUser`, `getCurrentRole`, `isAuthenticated`, `onAuthChange`; token di **`localStorage`** dengan fallback `sessionStorage`/memori + sinkronisasi event `storage` lintas tab — Opsi B disetujui pengguna 24 Des 2026), `styles/Styles_Login.html` (tanpa hex; memakai variabel tema dengan fallback warna sistem sampai `Styles_Theme.html` Modul 4.1).
  - `tests/unit/Test_Auth_Service.mock.test.js` — `18` sub-uji (backend 15 file `.gs` + frontend DOM tiruan termasuk simulasi tab baru & sync lintas tab).
  - **Diubah (aditif)**: `src/backend/core/App_Router.gs` (+4 baris: `registerAuthRoutes()` dipanggil di akhir `ensureSystemRoutesRegistered_` bila tersedia) dan `src/frontend/Index.html` (+2 baris `includeOptional('Styles_Login')` & `includeOptional('Page_Login')`).
  - Dokumentasi diperbarui: `docs/TESTING.md`, `docs/PROGRESS.md`, `docs/HANDOFF.md`, `docs/CHANGELOG.md`, `docs/PERMISSIONS.md`, `docs/DECISIONS.md`.
  - **Penutupan Modul 3.2 — `TC-AUTH-3.2-05` (24 Desember 2026)**: Live GAS DEV `05A` (`7/7 PASS`) dan `05B` (UI Web App DEV + buka tab baru & sync logout lintas tab via `localStorage` Opsi B) dikonfirmasi **`PASS`**; Modul 3.2 dinaikkan menjadi **`COMPLETED`**.
- **Dibuat/Diubah pada Modul 3.3 (24 Desember 2026)**:
  - `src/backend/authorization/RBAC_Permissions.gs` — Konstanta frozen (`RBAC_SCOPES`, `RBAC_RESOURCES`, `RBAC_ACTIONS`, `RBAC_VERIFIER_EDITABLE_FIELDS`, `RBAC_VERIFIER_UPLOAD_FIELDS`), helper role, matriks kanonik **`342` baris (`9 role × 38 operasi`)**, katalog **`16` menu sidebar** (`OPEN-02` pada KP), dan `parseAllowedFieldsJson`. Murni deklaratif (zero I/O).
  - `src/backend/authorization/RBAC_Service.gs` — `ensureRolePermissionsSeeded()`, `invalidateRbacCache()`, `getRolesCatalog()`, `getRolePermissionsMatrix()`, `evaluateRoleAccess()`, `getEffectivePermissionsForRole()`, `getAllowedMenusForRole()`, `canAccessPage()`, `canManageTargetUserRole()`, dan `registerRbacRoutes()`.
  - **Diubah (aditif)**: `src/backend/core/App_Router.gs`, `src/backend/auth/Auth_Service.gs`.
  - `tests/unit/Test_RBAC.mock.test.js` — `9` sub-uji unit & integrasi 17 file `.gs` (Grup A–E).
  - **Penutupan Modul 3.3 — `TC-RBAC-3.3-04` (24 Desember 2026)**: Seluruh pengujian Live GAS DEV dikonfirmasi **`PASS`** (342 baris `ROLE_PERMISSIONS` ter-seed di `DB_MUKESRA_DEV`); Modul 3.3 dinaikkan menjadi **`COMPLETED`** (`16/60`).
- **Dibuat/Diubah pada Modul 3.4 (24 Desember 2026)**:
  - `src/backend/authorization/RBAC_Service.gs` (diperluas) — `listManagedUsers()`, `createManagedUser()`, `updateManagedUser()`, `toggleManagedUserStatus()` beserta route `getUserList`, `createUser`, `updateUser`, `toggleUserStatus`.
  - `src/frontend/pages/Page_Users.html`, `src/frontend/scripts/Script_RBAC.html`, edit aditif `Script_Auth.html` & `Index.html`.
  - `tests/unit/Test_User_Management.mock.test.js` — `8` sub-uji unit & integrasi.
  - **Penutupan Modul 3.4 — `TC-RBAC-3.4-05` (25 Desember 2026)**: Live GAS DEV `05A` dan `05B` **`PASS`**; Modul 3.4 **`COMPLETED`** (`17/60`, `TC-RBAC-03` → `PASS`).
- **Dibuat pada Modul 3.5 (25 Desember 2026)**:
  - `src/backend/authorization/RBAC_Guard.gs` — Hook global `authorizeApiRequest()` dengan 6 lapis pemeriksaan `PERMISSIONS.md` Bagian 7.
  - `tests/unit/Test_RBAC_Guard.mock.test.js` — `8` sub-uji unit & integrasi seluruh `18` file `.gs`.
  - **Penutupan Modul 3.5 & Fase 3 — `TC-RBAC-3.5-05` (25 Desember 2026)**: Live GAS DEV `5/5 PASS`; Fase 3 (`5/5`) **`COMPLETED`** (`18/60`, commit `2fc4faf`).
- **Dibuat pada Modul 4.1 (25 Desember 2026)**:
  - `src/frontend/styles/Styles_Theme.html` — `:root` *Single Source of Truth* seluruh warna hex (`ADR-006`).
  - `src/frontend/styles/Styles_Base.html` — reset, tipografi, a11y, & `.status-badge` tanpa kode warna hex.
  - `tests/unit/Test_Styles_Theme_Base.mock.test.js` — `8` uji unit/statis/aksesibilitas/anti-hex/integrasi `doGet()`.
  - **Penutupan Modul 4.1 — `TC-UI-4.1-05` (25 Desember 2026)**: **`COMPLETED`** (`19/60`, commit `e4bdeeb`).
- **Dibuat/Diubah pada Fase 4 Modul 4.2–4.5 (25 Desember 2026)**:
  - **4.2**: `Styles_Layout.html`, `Component_Sidebar.html`, `Component_Navbar.html`, `Script_Router.html`, edit aditif `Script_Auth.html`, & `Test_UI_Navigation_Layout.mock.test.js` (`5/5 PASS`).
  - **4.3**: `Styles_Components.html`, `Component_Modal.html`, `Component_Form.html`, & `Test_UI_Components_Modal_Form.mock.test.js` (`4/4 PASS`).
  - **4.4**: `Styles_Table.html`, `Component_Table.html`, & `Test_UI_Spreadsheet_Table.mock.test.js` (`5/5 PASS`).
  - **4.5**: `Styles_Responsive.html`, `Component_Loading.html`, `Component_Toast.html`, `Script_App.html`, wiring `Index.html`, & `Test_UI_Responsive_States_App.mock.test.js` (`3/3 PASS`).
  - **Penutupan Fase 4 — `TC-UI-4.2-03`–`4.5-03` (25 Desember 2026)**: Modul `4.2`–`4.5` & Fase 4 (`5/5`) **`COMPLETED`** (`23/60`, commit `9ee687c`).
- **Dibuat/Diubah pada Fase 5 — Master Data Management (25–27 Desember 2026)**:
  - **Backend (`src/backend/master-data/`)**: `Master_Pegawai.gs` (`5.1` & `5.6`), `Master_Pensiun.gs` (`5.2` + shared process helpers), `Master_Mutasi.gs` (`5.3` & `5.4`), `Master_KP.gs` (`5.5` provisional `OPEN-02` + `CONFIG.KP_REQUIRED_TEAMS` dinamis).
  - **Bugfix Serialisasi `Date` Sheets (26 Des 2026)**: `DB_Schema.gs` (`formatDbDateValue_`), `App_Response.gs` (`sanitizeForGasRpc`), `App_Router.gs`, & `Script_MasterData.html` (`ignoreHandledRejection_`).
  - **Frontend**: `Page_Pegawai.html`, `Page_Pensiun.html`, `Page_Mutasi.html`, `Page_KP.html`, `Script_MasterData.html`, `Script_MasterForms.html`.
  - **Hook Aditif**: `App_Router.gs`, `Component_Table.html`, `Script_Router.html`, `Index.html`, `Script_App.html`.
  - **Pengujian**: `Test_Master_Pegawai.mock.test.js`, `Test_Master_Process_Services.mock.test.js`, `Test_Master_Frontend_E2E.mock.test.js` (`197/197 PASS` lokal + Manual Re-Test Run #2 Live GAS DEV & RBAC `5/5 PASS`).
  - **Penutupan Fase 5 — `TC-MST-5.1-03`–`5.6-03` (27 Des 2026)**: Seluruh Modul `5.1`–`5.6` (`5.5` provisional `OPEN-02`) **`COMPLETED`** (`29/60`, commit `4e5141a`).
  - **Tidak diubah**: seluruh `DB_*`, `Auth_Identity.gs`, `Auth_Session.gs`, `Auth_Service.gs`, `RBAC_Permissions.gs`, `App_Router.gs`, `Code.gs`, `Script_API.html`, dan 11 file test lama.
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
- **Existing Functions (`src/backend/database/DB_Migration.gs`)**:
  - `DB_MIGRATION_CONFIG_KEYS`, `registerDbMigration()`, `listRegisteredDbMigrations()`, `resetDbMigrationsForTest_()`, `getDbMigrationState()`, `validateSheetSchema()`, `validateDatabaseSchema()`, `getDatabaseHealthReport()`, `alignMissingSchemaColumns()`, `runPendingMigrations()`.
- **Testing Result Modul 2.2**: **`4/4` kategori uji `PASS`** — `TC-DB-2.2-01` statis/batch-only, `TC-DB-2.2-02` **`7/7 PASS`** unit+integrasi JS mock di `tests/unit/Test_DB_Initializer.mock.test.js`, `TC-DB-2.2-03` regresi **`74/74 PASS`** + flatten `1 manifest, 9 .gs, 2 .html`, dan **`TC-DB-2.2-04` (`04A`–`04B`) `PASS`** Smoke Test Live GAS DEV pada `DB_MUKESRA_DEV` nyata (`runSmokeTestModul22()` `5/5 PASS`, idempotency, Plain Text `'@'`, 20 SHA-256 salted hash tanpa plaintext, `Router siap`, Restricted/`MYSELF`, `Temp_SmokeTest_22.gs` dihapus). Lihat [TESTING.md](TESTING.md).
- **Testing Result Modul 2.3**: **`4/4` kategori uji `PASS`** — `TC-DB-2.3-01` statis/batch-only, `TC-DB-2.3-02` **`6/6 PASS`** unit+integrasi JS mock di `tests/unit/Test_DB_Repository.mock.test.js`, `TC-DB-2.3-03` regresi **`80/80 PASS`** + flatten `1 manifest, 10 .gs, 2 .html`, dan **`TC-DB-2.3-04` (`04A`–`04B`) `PASS`** Smoke Test Live GAS DEV pada `DB_MUKESRA_DEV` nyata (`runSmokeTestModul23()` `6/6 PASS`, cleanup `PGW-SMK23` & `Temp_SmokeTest_23.gs`, `Router siap`, Restricted/`MYSELF`). Lihat [TESTING.md](TESTING.md).
- **Testing Result Modul 2.4**: **`4/4` kategori uji `PASS`** — `TC-DB-2.4-01` statis/batch-only (`FORBIDDEN_SINGLE_OPS: 0`), `TC-DB-2.4-02` **`15/15 PASS`** unit+integrasi JS mock di `tests/unit/Test_DB_Lock.mock.test.js`, `TC-DB-2.4-03` regresi **`95/95 PASS`** + flatten `1 manifest, 11 .gs, 2 .html`, dan **`TC-DB-2.4-04` (`04A`–`04B`) `PASS`** Smoke Test Live GAS DEV pada `DB_MUKESRA_DEV` nyata (`runSmokeTestModul24()` `6/6 PASS`, cleanup baris dummy `MASTER_PEGAWAI` & `Temp_SmokeTest_24.gs`, `Router siap`, Restricted/`MYSELF`). Lihat [TESTING.md](TESTING.md).
- **Testing Result Modul 2.5**: **`4/4` kategori uji `PASS`** — `TC-DB-2.5-01` statis/batch-only (`FORBIDDEN_SINGLE_OPS: 0`), `TC-DB-2.5-02` **`9/9 PASS`** unit+integrasi JS mock di `tests/unit/Test_DB_Migration.mock.test.js`, `TC-DB-2.5-03` regresi **`104/104 PASS`** + flatten `1 manifest, 12 .gs, 2 .html`, dan **`TC-DB-2.5-04` (`04A`–`04B`) `PASS`** Smoke Test Live GAS DEV pada `DB_MUKESRA_DEV` nyata (`runSmokeTestModul25()` `6/6 PASS`, `Temp_SmokeTest_25.gs` dihapus, `Router siap`, Restricted/`MYSELF`). Lihat [TESTING.md](TESTING.md).
- **Existing Functions (`src/backend/auth/Auth_Identity.gs`)**:
  - `AUTH_IDENTITY_PROVIDERS`, `AUTH_PASSWORD_POLICY`, `getActiveAuthProviderMode()`, `getAuthIdentityProviderInfo()`, `registerAuthIdentityProvider()`, `resetAuthIdentityProviders_()`, `generatePasswordSalt()`, `validatePasswordStrength()`, `computePasswordHash()`, `createPasswordCredential()`, `verifyPasswordAgainstHash()`, `sanitizeUserIdentity()`, `findUserByUsername()`, `findUserById()`, `findUserByEmail()`, `assertUserAccountActive()`, `identifyUser()`, `reverifyUserIdentityById()`.
- **Testing Result Modul 3.1**: **`4/4` kategori uji `PASS`** — `TC-AUTH-3.1-01` statis/isolasi (`0` referensi terlarang), `TC-AUTH-3.1-02` **`13/13 PASS`** unit+integrasi JS mock di `tests/unit/Test_Auth_Identity.mock.test.js` (Node.js `v26.15.1`), `TC-AUTH-3.1-03` regresi **`117/117 PASS`** (`0 fail, 0 skipped`) + flatten `1 manifest (appsscript.json), 13 file .gs, 2 file .html`, dan **`TC-AUTH-3.1-04` (`04A`–`04B`) `PASS`** Smoke Test Live GAS DEV pada `DB_MUKESRA_DEV` nyata (`runSmokeTestModul31()` `7/7 PASS`, `Router siap`, Restricted/`MYSELF`). Lihat [TESTING.md](TESTING.md).
- **Existing Functions (`src/backend/authorization/RBAC_Permissions.gs` & `RBAC_Service.gs`)**:
  - `RBAC_SCOPES`, `RBAC_RESOURCES`, `RBAC_ACTIONS`, `RBAC_VERIFIER_EDITABLE_FIELDS`, `RBAC_VERIFIER_UPLOAD_FIELDS`, `getOrderedRbacRoleCodes()`, `isValidRbacRole()`, `getTeamCodeForRole()`, `isVerifierRole()`, `getCanonicalRolesDefinitions()`, `getCanonicalRolePermissionsData()`, `getRbacMenuCatalog()`, `parseAllowedFieldsJson()`.
  - `ensureRolePermissionsSeeded()`, `invalidateRbacCache()`, `getRolesCatalog()`, `getRolePermissionsMatrix()`, `evaluateRoleAccess()`, `getEffectivePermissionsForRole()`, `getAllowedMenusForRole()`, `canAccessPage()`, `canManageTargetUserRole()`, `registerRbacRoutes()`.
- **Testing Result Modul 3.2**: **`5/5` kategori uji `PASS`** — `TC-AUTH-3.2-01`–`04`, `05A` (`7/7 PASS`), & `05B` (Opsi B `localStorage` lintas tab `PASS`).
- **Existing Functions (`RBAC_Service.gs` — Modul 3.4 tambahan)**:
  - `listManagedUsers()`, `createManagedUser()`, `updateManagedUser()`, `toggleManagedUserStatus()`. Route baru: `getUserList`, `createUser`, `updateUser`, `toggleUserStatus` (total `12` route terdaftar di `App_Router.gs`).
- **Existing Client RBAC (`Script_RBAC.html` & `Script_Auth.html`)**:
  - `window.MukesraRBAC`: `init`, `hasPermission`, `canAccessMenu`, `openUsersView`, `openHomeView`, `loadUsers`, `openCreateForm`, `openEditForm`, `submitUserForm`, `openToggleStatusForm`, `submitToggleStatus`, `getUsersSnapshot`.
  - `window.MukesraAuth` tambahan: `getPermissions`, `getAllowedMenus`.
- **Testing Result Modul 3.3**: **`4/4` kategori uji `PASS`** — `TC-RBAC-3.3-01`–`04` `PASS` (342 baris `ROLE_PERMISSIONS` ter-seed di `DB_MUKESRA_DEV`).
- **Existing Functions (`src/backend/authorization/RBAC_Guard.gs`)**:
  - `authorizeApiRequest()`, `assertAuthorizedRequest()`, `validateColumnAccess()`, `assertMutablePeriodAndRecord()`, `guardMenuAndPageAccess()`, `getRecordEditPermissionsMetadata()`.
- **Testing Result Modul 3.4**: **`5/5` kategori uji `PASS`** — `TC-RBAC-3.4-01`–`05` `PASS`.
- **Testing Result Modul 3.5**: **`5/5` kategori uji `PASS`** — `TC-RBAC-3.5-01` statis/isolasi, `TC-RBAC-3.5-02` **`8/8 PASS`** (`Test_RBAC_Guard.mock.test.js`, 18 `.gs`), `TC-RBAC-3.5-03` regresi **`160/160 PASS`** + flatten `1 manifest, 18 .gs, 7 .html` (`26` file), `TC-RBAC-3.5-04` perbaikan alias `reason` pada `REOPEN` `PASS`, **`TC-RBAC-3.5-05` `PASS`** (dikonfirmasi pengguna 25 Des 2026: `5/5 PASS` + regresi Web App DEV bersih, `0` error Console). Lihat [TESTING.md](TESTING.md).
- **Testing Result Modul 4.1**: **`5/5` kategori uji `PASS`** — `TC-UI-4.1-01`–`04` `PASS` (`8/8` di `Test_Styles_Theme_Base.mock.test.js`: 12 token wajib, 20 pasangan kontras WCAG AA `≥ 4.5:1`, audit anti-hex seluruh `src/`, render `doGet()` & `0` duplikat DOM `id`), regresi 14 suite **`168/168 PASS`** (Node.js `v26.15.1`), flatten default & `-IncludeTests` **`1 manifest, 18 .gs, 9 .html` (`28` file)**; **`TC-UI-4.1-05` `PASS`** (dikonfirmasi pengguna 25 Des 2026: seluruh nilai Console `true`, tampilan kontras & rapi, fokus keyboard jelas, `0` error Console). Lihat [TESTING.md](TESTING.md).
- **Ringkasan Pengujian Kumulatif (Fase 1–6)**: `27` suite mock lokal = **`218/218 PASS`** (`0 fail, 0 skipped`, Node.js `v26.15.1`); flatten **`59` file (`1 manifest, 27 .gs, 31 .html`)** di `D:\MUKESRA\dist`; Live GAS DEV / Browser Modul `1.2`–`5.6` = **`PASS`**; Manual Test Fase 6 (`TC-IMP-6.1-03`–`6.5-03`) = **`NOT RUN`**.
- **Catatan Hitungan Menu Aktual (`RBAC_Permissions.gs`)**: `SUPER_ADMIN = 16`, `ADMIN = 15` (memiliki `AUDIT_LOG`, `CONFIG`, `PERIODS`, `USERS`, tanpa `settings-rbac`), `TIM_MUKESRA = 14` (tanpa `settings-users`/`settings-rbac`), `VERIFIKATOR_BMNP = 8` (`dashboard`, `pensiun`, `mutasi`, `kp`, `verification`, `reports`, `periods`, `notifications`).
- **Ringkasan Pengujian Kumulatif (lama, s.d. Modul 3.1)**: `9` suite unit/integrasi JS mock lokal = **`117/117 PASS`** (`0 fail, 0 skipped`, Node.js `v26.15.1`); seluruh Smoke Test Live GAS DEV Modul `1.2`–`3.1` = **`PASS`** (`DB_MUKESRA_DEV` nyata, 17 sheet + `20` akun dummy DEV + baseline migrasi `v1.0.0`, akses Restricted/`MYSELF`).
- **Pengujian yang Belum Dilakukan (`NOT_TESTED`)**: `TC-AUTH-3.2-05` (Live GAS DEV Modul 3.2 termasuk tampilan UI nyata di browser), seluruh modul `3.3`–`11.8`, serta skenario end-to-end matriks Bagian 3 `docs/TESTING.md` (`TC-AUTH-01`/`02` sudah teruji di unit mock & live identity smoke test namun menunggu alur sesi/login Modul 3.2; `TC-RBAC-*`, `TC-MST-*`, `TC-IMP-*`, `TC-VER-*`, `TC-DOC-*`, `TC-PRD-*`, `TC-AUD-*`, `TC-PERF-01`).

## 6. Analisis Hambatan, Bug/Masalah Terbuka, & Pekerjaan Belum Selesai

- **Bug / Masalah Kode Terbuka**:
  - **Root cause Fase 5 Run #1 sudah diperbaiki lokal (26 Des 2026)**:
    1. `DB_Schema.gs`: `deserializeRowToRecord()` sebelumnya membiarkan objek `Date` native dari Google Sheets `getValues()` pada kolom `DATE`/`TIMESTAMP`, membuat `google.script.run` diam-diam mengembalikan `null` (`Respons server tidak valid.`). Diperbaiki dengan helper `formatDbDateValue_(value, dateOnly)` (ISO WIB) tanpa mengubah `getDbPlainTextColumns()`.
    2. `App_Response.gs` + `App_Router.gs`: ditambahkan defense-in-depth `sanitizeForGasRpc(value, depth)` pada hasil akhir `dispatchApiRequest()` agar seluruh respons RPC Fase 1–11 bebas `Date`/`undefined`/`NaN`/`function`.
    3. `Script_MasterData.html`: ditambahkan `ignoreHandledRejection_(promise)` pada pemanggilan fire-and-forget route/event agar tidak muncul `Uncaught (in promise)` di Console.
  - **Klarifikasi Non-Bug**: *Pratinjau Tabel Master Pensiun (Data Dummy)* di Dashboard (`Script_App.html`) sengaja menampilkan 3 baris statis contoh Fase 4, bukan data live `MASTER_PENSIUN`. Data live berada di menu sidebar **Pemberhentian → Master Pensiun**.
  - **Data Dummy Eksisting di `DB_MUKESRA_DEV`**: Baris NIP `197001011995031000` (di `MASTER_PEGAWAI`, `MASTER_PENSIUN`, `MASTER_MUTASI`, `MASTER_KP`) dan 18 baris `VERIFICATION_RECORDS` **jangan dihapus** — perbaikan membuat baris tersebut langsung terbaca normal.
- **Pekerjaan yang Belum Selesai**:
  - Persetujuan pengguna untuk `clasp push` **`59` file** (`1 manifest, 27 .gs, 31 .html`) dari `D:\MUKESRA\dist`, lalu Manual Test Live GAS DEV & browser **`TC-IMP-6.1-03` s.d. `TC-IMP-6.5-03`** (termasuk verifikasi RBAC Console `userHtmlFrame` untuk `bmnp.verif1` & `mukesra.koord`).
  - Konfirmasi mentor **`OPEN-02`** (kolom & tim wajib `MASTER_KP`) dan **`OPEN-06-IMPORT`** (izin Import Pensiun bagi `TIM_MUKESRA`).
  - `26` modul implementasi belum dimulai (Fase 7 `7.1` s.d. Fase 11 `11.8`).
  - **Catatan keamanan untuk fase hardening/deployment (pra-existing, bukan dari 3.2)**: fungsi global `.gs` tanpa akhiran `_` (mis. `dbFindAll`, `identifyUser`, `seedDummyUsers`) dapat dipanggil langsung oleh klien lewat `google.script.run`, melewati gateway & RBAC. Wajib ditinjau (mis. akhiran `_`/namespace) sebelum produksi (Fase 11); akses Web App DEV saat ini `MYSELF`.
- **Risiko & Catatan Operasional**:
  - Windows `clasp`: selalu jalankan `cd D:\MUKESRA` (casing asli NTFS) agar terhindar dari *false-positive* symlink error.
  - Sesi OAuth `clasp`: jalankan `clasp login` ulang bila token kedaluwarsa, lalu selalu *refresh* (`F5`) Apps Script Editor setelah `clasp push`.
  - Apps Script Editor: fungsi uji sementara yang dijalankan lewat dropdown **Run** tidak boleh berakhiran `_`.
  - Lingkungan DEV: `DB_MUKESRA_DEV` berisi data/akun dummy saja; akses Spreadsheet & Web App wajib tetap Restricted/`MYSELF`.
- **Dependensi & Kesiapan Fase**:
  - **Fase 3 (`3.1`–`3.5`), Fase 4, Fase 5 (`5.1`–`5.4`, `5.6`), Fase 7, Fase 8, Fase 10**: **BEBAS BLOCKER** — dapat langsung dikerjakan bertahap.
  - **Item Terbuka (`NEEDS CONFIRMATION`)**: `OPEN-02` (kolom/tim Master KP — menahan Modul `5.5`), `OPEN-06-IMPORT` (izin Import Pensiun bagi `TIM_MUKESRA`), `OPEN-05-SLA` (metrik opsional SLA — Modul `9.1`), dan `OPEN-03-PROD` (SSO Google Workspace BRIN & retensi Drive — wajib sebelum Fase 11 Modul `11.7`).

## 7. Aturan Penting untuk Sesi Berikutnya

1. Kerjakan satu modul kecil per giliran (*single module focus*).
2. Jangan pernah meng-commit `*.xlsx`, `*.pdf` internal, `.clasp.json`, atau kredensial ke GitHub.
3. Simpan password di sheet `USERS` sebagai **SHA-256 salted hash**, jangan pernah *plaintext*.
4. Jangan menganggap item `OPEN-02`, `OPEN-05-SLA`, `OPEN-06-IMPORT`, atau `OPEN-03-PROD` sebagai keputusan final tanpa konfirmasi tertulis pengguna.
5. Perbarui `PROGRESS.md` dan `HANDOFF.md` di akhir setiap modul.
6. Untuk `clasp push` di Windows gunakan casing direktori asli NTFS (`cd D:\MUKESRA`); bila sesi OAuth `clasp` kedaluwarsa jalankan `clasp login` ulang sebelum `clasp push`; selalu *refresh* (`F5`) tab Apps Script Editor setelah `clasp push`; dan fungsi pengujian yang akan dijalankan langsung lewat dropdown Editor tidak boleh berakhiran `_`.

## 8. Next Action & Resume Instruction

- **Next Action**: Setujui **`clasp push`** untuk **`59` file** di `D:\MUKESRA\dist` (`1 manifest, 27 .gs, 31 .html`), lalu jalankan Manual Test Live GAS DEV **`TC-IMP-6.1-03`–`6.5-03`** (termasuk upload dummy `Nominatif Pegawai` `12.500` baris + `ENRICHMENT` `5.000` baris via chunk `500`, mapping, preview paginasi & konflik, commit, idempotency replay, Import Log, dan uji RBAC Console `userHtmlFrame`). Setelah seluruh manual test `PASS`, naikkan Fase 6 menjadi `COMPLETED` & commit checkpoint sebelum lanjut ke **Fase 7 (`7.1`–`7.6`)**.
- **Prompt Singkat untuk Sesi Baru (Pasca-Manual Test Fase 6)**:
  > Lanjutkan Dashboard Mukesra BRIN berdasarkan `docs/HANDOFF.md` & `docs/PROGRESS.md`. Jika manual test `TC-IMP-6.1-03`–`6.5-03` sudah PASS, naikkan Fase 6 ke `COMPLETED`, commit checkpoint, lalu lanjut ke Fase 7 — Verification & Document Management (`7.1`–`7.6`).