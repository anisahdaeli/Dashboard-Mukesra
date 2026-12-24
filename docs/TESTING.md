# TESTING — Strategi, Skenario, & Log Pengujian

| Informasi Dokumen | Keterangan |
| --- | --- |
| **Versi Dokumen** | `0.2.0-docs` (Fase 0 — Diperbarui sesuai Konfirmasi `OPEN-01`, `OPEN-03`, `OPEN-04`, `OPEN-05`, `OPEN-06`, `OPEN-07`) |
| **Tanggal Penyusunan** | 22 Desember 2026 |
| **Pemilik Dokumen** | Agent 15 — Quality Assurance & Testing |
| **Status Pengujian Aplikasi** | **Fase 1 (`COMPLETED`):** `1.1`–`1.4`; **Fase 2 (`COMPLETED`):** `2.1`–`2.5`; **Fase 3 (`IN_PROGRESS`):** `3.1` (`COMPLETED` — `4/4` kategori uji `PASS`, termasuk Smoke Test Live GAS DEV `TC-AUTH-3.1-04A`–`04B` pada `DB_MUKESRA_DEV` nyata); modul `3.2`–`11.8` `NOT_TESTED` |

---

## 1. Kebijakan Utama Pengujian

1. **Kejujuran Status Pengujian**: Dilarang mengklaim fitur/modul berhasil diuji apabila pengujian belum benar-benar dijalankan.
2. **Kode Status Resmi**:
   - `PASS` — Pengujian sudah dijalankan dan sesuai hasil yang diharapkan.
   - `FAIL` — Pengujian sudah dijalankan dan ditemukan kegagalan/bug.
   - `NOT_TESTED` — Pengujian belum dijalankan.
   - `BLOCKED` — Pengujian tertahan oleh dependensi atau keputusan `OPEN` yang belum selesai.
3. **100% Data Dummy Non-PII**: Seluruh pengujian pada Development dan Staging wajib menggunakan **data dummy sintetis** (contoh: NIP dummy `197001011995031001`, nama `Pegawai Dummy A`). Dilarang menyalin data asli pegawai BRIN ke script pengujian atau repository GitHub.
4. **Kewenangan QA**: Agent 15 berhak menolak kelulusan modul yang belum memenuhi *Definition of Done*.

---

## 2. Strategi Pengujian Berlapis

| Lapisan | Lokasi Target | Cakupan |
| --- | --- | --- |
| **Unit Testing** | `tests/unit/` (`Test_*.gs`) | Validasi format NIP, mapper status, rule RBAC, rumus agregasi KPI |
| **Integration Testing** | `tests/integration/` | Alur end-to-end Master → Import → Verifikasi → Dokumen → Finalisasi → Periode |
| **Security & RBAC Testing** | `Test_Auth.gs`, `Test_RBAC.gs` | Percobaan bypass frontend ke API backend, uji akses kolom antar-tim, cek izin Drive |
| **Concurrency & Resilience** | `tests/integration/` | Simulasi edit bersamaan (`LockService` & `VERSION_CONFLICT`), kegagalan simpan |
| **Performance & Quota** | `tests/integration/` | Operasi batch pada 1.000+ baris transaksi & lookup 12.000+ baris `MASTER_PEGAWAI` |
| **UAT (User Acceptance)** | `tests/acceptance/` | Uji skenario nyata bersama Admin, Tim Mukesra, dan perwakilan 6 tim |

---

## 3. Matriks Skenario Uji Kritis

| ID | Modul | Skenario Pengujian | Hasil yang Diharapkan | Status Aktual |
| --- | --- | --- | --- | :---: |
| `TC-DB-01` | Database | Menyimpan NIP 18 digit diawali/diakhiri nol | Disimpan sebagai Plain Text utuh, tidak menjadi notasi ilmiah | `NOT_TESTED` |
| `TC-DB-02` | Database | Dua request memperbarui baris sama dengan `expectedVersion` lama | Request kedua ditolak dengan `VERSION_CONFLICT` | `NOT_TESTED` |
| `TC-AUTH-01` | Auth | Login salah password atau akun dummy `bmnp.nonaktif` (`status = NONAKTIF`) | Ditolak (`AUTH_INVALID_CREDENTIALS` / `AUTH_USER_INACTIVE`), password tidak tampil | `NOT_TESTED` |
| `TC-AUTH-02` | Auth | Login dengan ke-19 akun dummy aktif lintas 9 role | Token sesi valid dibuat, menu sesuai role, password di sheet tersimpan sebagai hash+salt (bukan plaintext) | `NOT_TESTED` |
| `TC-RBAC-01` | RBAC | `VERIFIKATOR_BMNP` memanggil API `submitVerification` untuk `teamCode: "BPK"` | Ditolak backend dengan `RBAC_COLUMN_FORBIDDEN` | `NOT_TESTED` |
| `TC-RBAC-02` | RBAC | `VERIFIKATOR_BMNP` melihat Master Data & export laporan, tetapi mencoba `finalizeRecord` / `createUser` | Baca & export diizinkan (*read-only*); aksi ubah ditolak `RBAC_FORBIDDEN` | `NOT_TESTED` |
| `TC-RBAC-03` | RBAC | `ADMIN` mengelola user biasa vs mencoba menonaktifkan akun `SUPER_ADMIN` | User biasa berhasil; target `SUPER_ADMIN` ditolak backend (`RBAC_FORBIDDEN`) | `NOT_TESTED` |
| `TC-MST-01` | Master Data | Input NIP valid pada Form Mutasi | Identitas pegawai terisi otomatis dari `MASTER_PEGAWAI` | `NOT_TESTED` |
| `TC-MST-02` | Master Data | Input NIP duplikat pada periode & jenis proses yang sama | Ditolak dengan `DUPLICATE_NIP_PROCESS` | `NOT_TESTED` |
| `TC-IMP-01` | Import | Import Pensiun dari 4 file sumber dengan `TMT Pensiun` berbeda antara Nominatif vs SIMPEG | Menggunakan `TMT Pensiun` dari **Nominatif Data Pensiun** (`OPEN-04`); `No HP/Unit Kerja/LKSDM` dari SIMPEG; `Instansi Asal` dari Eks-Instansi; `No SK` dari SIASN | `NOT_TESTED` |
| `TC-IMP-02` | Import | Import ulang periode berjalan yang sudah memiliki hasil verifikasi & upload | 0% hasil verifikasi, dokumen, catatan, dan status `FINAL` terhapus | `NOT_TESTED` |
| `TC-VER-01` | Verifikasi | Centang checkbox `TRUE` saat metode pemenuhan kosong atau bukti belum tersedia | Ditolak backend dengan `INVALID_STATUS_COMBINATION` | `NOT_TESTED` |
| `TC-VER-02` | Verifikasi | Finalisasi saat salah satu tim wajib masih `FALSE` atau `needs_revision = TRUE` | Ditolak backend; finalisasi gagal | `NOT_TESTED` |
| `TC-VER-03` | Verifikasi | Edit biasa terhadap record berstatus `FINAL` | Ditolak backend dengan `RECORD_FINALIZED_LOCKED` | `NOT_TESTED` |
| `TC-VER-04` | Verifikasi | `TIM_MUKESRA` mencoba `reopenRecord` langsung vs `ADMIN`/`SUPER_ADMIN` tanpa alasan | `TIM_MUKESRA` ditolak `RBAC_FORBIDDEN`; tanpa alasan ditolak `VALIDATION_ERROR` | `NOT_TESTED` |
| `TC-VER-05` | Verifikasi | Membatalkan centang `TRUE → FALSE` sebelum `FINAL` | Wajib mengisi catatan alasan; bukti lama tetap tersimpan; tercatat di `AUDIT_LOG` | `NOT_TESTED` |
| `TC-DOC-01` | Dokumen | Upload file format terlarang (misal `.exe`/`.docx`) atau ukuran `> 10 MB` | Ditolak dengan `FILE_TYPE_INVALID` / `FILE_SIZE_EXCEEDED` | `NOT_TESTED` |
| `TC-DOC-02` | Dokumen | Penggantian dokumen lama & pemeriksaan izin file Drive | File lama berstatus `soft archive` (`is_current = false`); izin file tetap `Restricted` (non-publik) | `NOT_TESTED` |
| `TC-PRD-01` | Periode | *Carry Forward* dari Jan 2027 ke Feb 2027 lalu ubah status di Feb | Data Jan 2027 tidak ikut berubah | `NOT_TESTED` |
| `TC-PRD-02` | Periode | Pegawai yang sama muncul di Jan, Feb, dan Mar 2027 | Laporan tahunan menghitung `uniqueEmployees = 1` (bukan 3) | `NOT_TESTED` |
| `TC-AUD-01` | Audit Log | Setiap perubahan master, verifikasi, finalisasi, reopen, & RBAC | Baris audit baru tercatat dengan nilai lama, nilai baru, & pelaku | `NOT_TESTED` |
| `TC-PERF-01` | Performa | Pencarian/pagination pada 1.000 baris transaksi & lookup 12.000+ pegawai | Selesai jauh di bawah batas eksekusi 6 menit GAS | `NOT_TESTED` |

---

## 4. Log Pemeriksaan Kualitas Dokumentasi Fase 0

*(Terpisah dari pengujian kode aplikasi — dicatat sebagai verifikasi dokumentasi)*

| Tanggal | Pemeriksa | Objek Pemeriksaan | Status | Catatan |
| --- | --- | --- | :---: | --- |
| 22 Des 2026 | Agent 00 | Fase 0 v0.2.0-docs: Konsistensi 14 dokumen pasca-konfirmasi `OPEN-01` s.d. `OPEN-08`, pemisahan `ACCEPTED` vs `OPEN`, dan cek bebas PII asli | Selesai (lihat laporan v0.2.0-docs) | Belum ada pengujian kode aplikasi |

---

## 5. Log Pengujian Aktual — Fase 1 Modul 1.1 (`Struktur Folder & File Proyek`)

Dijalankan pada **22 Desember 2026** menggunakan PowerShell & Git (`git version 2.52.0.windows.1`):

| ID Uji | Deskripsi | Hasil Aktual | Status |
| --- | --- | --- | :---: |
| `TC-CORE-1.1-01` | Verifikasi keberadaan seluruh 27 direktori (`docs/`, `src/*`, `tests/*`, `templates/*`, `sample-data/`, `deployment/`) | `Expected dirs: 27 \| Missing: 0` | `PASS` |
| `TC-CORE-1.1-02` | Validasi JSON & nilai default aman `appsscript.json` | `timeZone=Asia/Jakarta`, `runtimeVersion=V8`, `exceptionLogging=STACKDRIVER`, `access=MYSELF`, `executeAs=USER_DEPLOYING` | `PASS` |
| `TC-CORE-1.1-03` | Verifikasi `.gitignore` mengecualikan Excel, PDF internal, `.clasp.json`, dan `dist/` (`git check-ignore -v` + `git status --short`) | Seluruh 5 target terabaikan; `PII/secret leaks in git status: 0` | `PASS` |
| `TC-CORE-1.1-04` | Eksekusi `deployment/flatten-for-clasp.ps1` | `ExitCode=0`, `dist/appsscript.json exists=True`, `0 file .gs`, `0 file .html`, `dist/` terabaikan Git (dibersihkan pasca-uji) | `PASS` |

---

## 6. Log Pengujian Aktual — Fase 1 Modul 1.2 (`Entry Point Google Apps Script`)

Dijalankan pada **23 Desember 2026** menggunakan Python 3.14, PowerShell 5.1, dan Git (`git version 2.52.0.windows.1`):

| ID Uji | Deskripsi | Hasil Aktual | Status |
| --- | --- | --- | :---: |
| `TC-CORE-1.2-01` | Validasi statis & kontrak `src/backend/core/Code.gs` | 8/8 fungsi tersedia (`doGet`, `include`, `includeOptional`, `apiRequest`, `healthCheck`, `generateEntryRequestId_`, `formatWibTimestamp_`, `escapeHtml_`), keseimbangan kurung `OK`, `XFrameOptionsMode.DEFAULT=True`, `ALLOWALL=False`, tanpa akses `SpreadsheetApp`/`DriveApp`, 7/7 field amplop `API_CONTRACT.md` lengkap | `PASS` |
| `TC-CORE-1.2-02` | Validasi struktur & kepatuhan anti-hex `src/frontend/Index.html` | 22/22 elemen/token wajib ada, **0** kode warna hex, keseimbangan kurung inline JS `OK` | `PASS` |
| `TC-CORE-1.2-03` | Build flatten `deployment/flatten-for-clasp.ps1`, batas modul, & anti-PII | `ExitCode=0`, `dist/appsscript.json`, `dist/Code.gs`, `dist/Index.html` terbentuk (`1 manifest, 1 file .gs, 1 file .html`), `dist/` dibersihkan pasca-uji, hanya 2 file `.gs`/`.html` di `src/`, `0` kebocoran PII/secret di `git status` | `PASS` |
| `TC-CORE-1.2-04` | Unit test runtime JS mock untuk `Code.gs` | `20/20` sub-uji (Grup A–G: `doGet`, `include`, `includeOptional`, `apiRequest` pre/post-1.3, `healthCheck` pre/post-1.3, helper privat, & isolasi arsitektur tanpa akses Sheets/Drive) lulus melalui `node --test tests/unit/Test_Code.mock.test.js` pada Node.js `v26.8.1` (`0 fail, 0 skipped, 187 ms`, zero-dependency). Regresi `deployment/flatten-for-clasp.ps1` (default & `-IncludeTests`): `ExitCode=0`, tepat `1 manifest (appsscript.json), 1 file .gs, 1 file .html` (`.test.js` tidak ikut tersalin ke `dist/`). | `PASS` |
| `TC-CORE-1.2-05` | Smoke test live Web App Google Apps Script (`doGet()` / `include()` / `includeOptional()` / `healthCheck()` / `apiRequest()` / `MYSELF`) | `4/4` sub-skenario Live GAS DEV lulus melalui `clasp`, Node.js `v26.8.1`, akses `MYSELF`, tanpa data pegawai asli, dan tanpa perubahan kode utama (lihat rincian `TC-CORE-1.2-05A` s.d. `TC-CORE-1.2-05D` di bawah). | `PASS` |
| `TC-CORE-1.2-05A` | Smoke test `doGet(e)` di Web App DEV (tanpa parameter, `?page=pensiun`, `?page=../hack!`, `?page=<script>alert(1)</script>`) | Seluruh skenario tampil sesuai ekspektasi; sanitasi path traversal & anti-XSS fallback aman ke `dashboard` tanpa eksekusi skrip | `PASS` |
| `TC-CORE-1.2-05B` | Smoke test `healthCheck()` di Web App & Apps Script Editor | Web App menampilkan respons `OK` sesuai format. Di Editor, `healthCheck()` tidak otomatis mencetak nilai `return` ke Execution log (`Execution started`/`Execution completed`); diverifikasi via pembungkus sementara `testHealthCheck()` (`console.log(JSON.stringify(result, null, 2))`), seluruh properti JSON sesuai `API_CONTRACT.md` tanpa mengubah `healthCheck()` | `PASS` |
| `TC-CORE-1.2-05C` | Smoke test `include()`, `includeOptional()`, dan `apiRequest()` (pre-1.3) di Apps Script Editor | Seluruh pengecekan lulus `PASS` melalui skrip sementara di Editor setelah nama fungsi `runTempSmokeTest_()` diubah menjadi `runTempSmokeTest()` (karena akhiran `_` membuat fungsi dianggap privat dan tidak dikenali dropdown Editor). File sementara `Temp_SmokeTest.gs` sudah dihapus pasca-uji | `PASS` |
| `TC-CORE-1.2-05D` | Uji pembatasan akses deployment `MYSELF` di Incognito | Akses ditolak / dibatasi hanya untuk akun pemilik (non-publik); halaman dashboard tidak terbuka untuk publik | `PASS` |

### Catatan Lingkungan & Klarifikasi Teknis Smoke Test Live GAS DEV (23 Desember 2026)

1. **Lingkungan Pengujian**: Metode koneksi menggunakan **`clasp`** dengan **Node.js `v26.8.1`** pada lingkungan **DEV** (`access: MYSELF`, non-publik, tanpa data pegawai asli).
2. **Klarifikasi `healthCheck()` di Apps Script Editor**: Saat `healthCheck()` dijalankan langsung dari Apps Script Editor, Execution log hanya menampilkan `Execution started` dan `Execution completed` karena Apps Script tidak otomatis mencetak nilai `return` ke Execution log. Verifikasi isi objek `return` dilakukan menggunakan fungsi pembungkus sementara:
   ```javascript
   function testHealthCheck() {
     var result = healthCheck();
     console.log(JSON.stringify(result, null, 2));
   }
   ```
   Seluruh properti JSON hasil `healthCheck()` tampil sesuai kontrak `API_CONTRACT.md` tanpa mengubah fungsi utama `healthCheck()`.
3. **Klarifikasi Akhiran Underscore (`_`)**: Fungsi berakhiran `_` (seperti `runTempSmokeTest_()`) diperlakukan sebagai fungsi privat oleh Apps Script Editor sehingga tidak dikenali pada dropdown pemilihan fungsi **Run**. Nama fungsi sementara diubah menjadi `runTempSmokeTest()` dan seluruh hasil pengujian `PASS`.
4. **Pembersihan Artefak**: `Temp_SmokeTest.gs` (beserta fungsi pembungkus sementara) telah dihapus dari Apps Script Editor. Tidak ada perubahan pada kode utama (`Code.gs`, `Index.html`) maupun konfigurasi deployment yang sudah aman.
5. **Catatan Operasional Windows `clasp`**: Terminal harus menggunakan casing folder asli NTFS (`D:\MUKESRA`, bukan `D:\Mukesra`) agar `clasp push` tidak memicu *false-positive* `Security Error: Content directory is a symlink`.

---

## 7. Log Pengujian Aktual — Fase 1 Modul 1.3 (`Router dan API Gateway`)

Dijalankan pada **23 Desember 2026** menggunakan Node.js **`v26.8.1`** dan PowerShell 5.1:

| ID Uji | Deskripsi | Hasil Aktual | Status |
| --- | --- | --- | :---: |
| `TC-CORE-1.3-01` | Validasi statis & isolasi arsitektur (`App_Response.gs`, `App_Router.gs`, `Script_API.html`) | 3/3 file target tersedia (`STATIC_MISSING: 0`), **0** kode warna hex di `Script_API.html`, **0** pemanggilan kode `SpreadsheetApp`/`DriveApp` di `App_Response.gs` & `App_Router.gs` (hanya teks keterangan JSDoc di baris 9 & 11), **0** perubahan pada file Modul 1.1/1.2 (`Code.gs`, `Index.html`, `appsscript.json`, `.clasp.json`, `.gitignore`, `flatten-for-clasp.ps1`) | `PASS` |
| `TC-CORE-1.3-02` | Unit & integration test runtime JS mock lokal (`tests/unit/Test_Router_API.mock.test.js`, Grup A–F) | **`21/21 PASS`** (`0 fail, 0 skipped`, Node.js `v26.8.1`, zero-dependency): `App_Response.gs` (16 kode error, amplop 7-field, pagination, exception tanpa bocor rahasia, standalone helper), `App_Router.gs` (validasi amplop, `system.ping`/`system.health`/`system.routes`, registrasi & override, auth & RBAC *fail-closed* termasuk `RBAC_COLUMN_FORBIDDEN`), integrasi `Code.gs` + `App_Response.gs` + `App_Router.gs` (`routerReady: true`), dan `Script_API.html` (`window.MukesraAPI` frozen, state, `onAuthError`, `rawEnvelope`, `failureHandler`, timeout) | `PASS` |
| `TC-CORE-1.3-03` | Uji regresi Modul 1.2 & build flatten `deployment/flatten-for-clasp.ps1` | Regresi `node --test tests/unit/Test_Code.mock.test.js tests/unit/Test_Router_API.mock.test.js`: **`41/41 PASS`** (`20/20` Modul 1.2 + `21/21` Modul 1.3, `0 fail, 0 skipped, 287 ms`). Flatten default & `-IncludeTests`: `ExitCode=0`, tepat `1 manifest (appsscript.json), 3 file .gs, 2 file .html` (`.test.js` tidak ikut tersalin ke `dist/`) | `PASS` |
| `TC-CORE-1.3-04` | Smoke test Live GAS DEV pasca-`clasp push` (6 file dari `D:\MUKESRA\dist`, `access: MYSELF`) | `PASS` pada **23 Desember 2026** tanpa error: `clasp push` 6 file berhasil, akses tetap `MYSELF` (non-publik), dan `Temp_SmokeTest_13.gs` telah dihapus pasca-uji (lihat rincian `TC-CORE-1.3-04A` s.d. `TC-CORE-1.3-04C` di bawah) | `PASS` |
| `TC-CORE-1.3-04A` | Tombol **Cek Koneksi Backend** di Web App DEV | Menampilkan `OK: ... \| Router siap \| REQ-...` (membuktikan `Code.gs` mendeteksi `dispatchApiRequest` dari `App_Router.gs`) | `PASS` |
| `TC-CORE-1.3-04B` | `runSmokeTestModul13()` di Apps Script Editor (`5/5` pengecekan: `system.ping`, `system.health`, `system.routes` tanpa token → `AUTH_UNAUTHENTICATED`, `unknown.action` → `VALIDATION_ERROR`, `bad periodId` → `VALIDATION_ERROR`) | **`5/5 PASS`**; file sementara `Temp_SmokeTest_13.gs` telah dihapus pasca-uji | `PASS` |
| `TC-CORE-1.3-04C` | DevTools Console Web App DEV (konteks iframe `userHtmlFrame`: `MukesraAPI.ping()`, `MukesraAPI.health()`, `MukesraAPI.request('system.routes', {}, { rawEnvelope: true })`) | Seluruh panggilan sukses sesuai kontrak `API_CONTRACT.md`; akses Web App tetap `MYSELF` (non-publik) | `PASS` |

---

## 8. Log Pengujian Aktual — Fase 1 Modul 1.4 (`Konfigurasi, Validasi, dan Error Handler`)

Dijalankan pada **23 Desember 2026** menggunakan Node.js **`v26.8.1`** dan PowerShell 5.1:

| ID Uji | Deskripsi | Hasil Aktual | Status |
| --- | --- | --- | :---: |
| `TC-CORE-1.4-01` | Validasi statis & isolasi arsitektur (`App_Constants.gs`, `App_Config.gs`, `App_Validator.gs`) | 3/3 file target tersedia (`STATIC_MISSING: 0`), **0** referensi `SpreadsheetApp`/`DriveApp` (`FORBIDDEN_REFS: 0`), **0** hardcode ID/kredensial, **0** perubahan pada file Modul 1.1–1.3 | `PASS` |
| `TC-CORE-1.4-02` | Unit & integration test runtime JS mock lokal (`tests/unit/Test_Core_Config_Validator.mock.test.js`, Grup A–E) | **`15/15 PASS`** (`0 fail, 0 skipped`, Node.js `v26.8.1`, zero-dependency): konstanta frozen (`17` sheet, `9` role, `6` tim, default aman `OPEN-05-SLA`/`OPEN-06-IMPORT`), `App_Config.gs` (`DEV`/`STG`/`PROD`, clamping, `getRequiredScriptProperty`, peringatan `OPEN-03-PROD`, masking ID, `setEnvironmentConfig`), validator field (`NIP`, `noHp`, `lksdm`, tanggal kabisat, `periodId`/`derivePeriodIdFromTmt`, URL aman, email, username, pagination), domain validator (`OPEN-01` & `OPEN-07`), `runWithErrorHandler`, & integrasi 6 file `.gs` core | `PASS` |
| `TC-CORE-1.4-03` | Uji regresi Modul 1.2–1.3 & build flatten `deployment/flatten-for-clasp.ps1` | Regresi `node --test` gabungan 3 suite: **`56/56 PASS`** (`20/20` Modul 1.2 + `21/21` Modul 1.3 + `15/15` Modul 1.4, `0 fail, 0 skipped, 437 ms`). Flatten default & `-IncludeTests`: `ExitCode=0`, tepat `1 manifest (appsscript.json), 6 file .gs, 2 file .html` (`.test.js` tidak ikut tersalin ke `dist/`) | `PASS` |
| `TC-CORE-1.4-04` | Smoke test Live GAS DEV pasca-`clasp push` (9 file dari `D:\MUKESRA\dist`, `access: MYSELF`) | `PASS` pada **23 Desember 2026**: `clasp push` 9 file berhasil, akses tetap `MYSELF` (non-publik), dan `Temp_SmokeTest_14.gs` telah dihapus pasca-uji (lihat rincian `TC-CORE-1.4-04A` s.d. `TC-CORE-1.4-04B` di bawah) | `PASS` |
| `TC-CORE-1.4-04A` | `runSmokeTestModul14()` di Apps Script Editor (`7/7` pengecekan: `App_Constants`, `App_Config` + `PropertiesService` DEV & tolak key ilegal, field validators, `OPEN-01`, `OPEN-07`, `runWithErrorHandler` tanpa kebocoran ke respons, regresi 6 file core) | **`7/7 PASS`**; `[API_ERROR][REQ-20261223-5B938B75]` tercatat hanya di server log; `Public Config Summary` (`env: DEV`, `maxUploadMb: 10`) & `Runtime Config Check` (`missingKeys: DB_SPREADSHEET_ID, DRIVE_ROOT_FOLDER_ID` wajar pra-Fase 2, warning `OPEN-05-SLA`) sesuai ekspektasi; `Temp_SmokeTest_14.gs` telah dihapus | `PASS` |
| `TC-CORE-1.4-04B` | Regresi Web App DEV (tombol **Cek Koneksi Backend**) | Menampilkan `OK: ... \| Router siap \| REQ-...` tanpa error; akses tetap `MYSELF` (non-publik) | `PASS` |

---

## 9. Log Pengujian Aktual — Fase 2 Modul 2.1 (`Database Schema & Data Dictionary`)

Dijalankan pada **23 Desember 2026** menggunakan Node.js **`v26.8.1`** dan PowerShell 5.1:

| ID Uji | Deskripsi | Hasil Aktual | Status |
| --- | --- | --- | :---: |
| `TC-DB-2.1-01` | Validasi statis & keamanan skema (`DB_Config.gs`, `DB_Schema.gs`) | 2/2 file tersedia, `DB_SCHEMA_FORBIDDEN_REFS: 0` (tanpa akses `SpreadsheetApp`/`DriveApp` di `DB_Schema.gs`), `USERS_PLAINTEXT_PW_COL: 0`, `0` hardcode ID/kredensial, `0` perubahan pada file Fase 1 | `PASS` |
| `TC-DB-2.1-02` | Unit & integration test runtime JS mock lokal (`tests/unit/Test_DB_Schema_Config.mock.test.js`, Grup A–E) | **`11/11 PASS`** (`0 fail, 0 skipped`, Node.js `v26.8.1`, zero-dependency): `DB_Config.gs` (nama DB/Drive per env, `getDbSpreadsheetId`, cache handle + `forceRefresh` + error tanpa bocor ID, `getDbSheet`), `DB_Schema.gs` (tepat `17` sheet cocok dengan `APP_SHEET_NAMES`, `MASTER_KP` `OPEN-02`, `AUDIT_LOG` `appendOnly`, `USERS` hash+salt, `OPEN-01`, `OPEN-07`), perlindungan Plain Text `'@'` untuk `nip`/`no_hp`/`lksdm`, round-trip serialisasi, validasi header, `stripSensitiveDbFields`, & integrasi `8` file `.gs` backend | `PASS` |
| `TC-DB-2.1-03` | Uji regresi Fase 1 & build flatten `deployment/flatten-for-clasp.ps1` | Regresi `node --test` 4 suite: **`67/67 PASS`** (`20/20` Modul 1.2 + `21/21` Modul 1.3 + `15/15` Modul 1.4 + `11/11` Modul 2.1, `0 fail, 0 skipped, 404 ms`). Flatten default & `-IncludeTests`: `ExitCode=0`, tepat `1 manifest (appsscript.json), 8 file .gs, 2 file .html` | `PASS` |
| `TC-DB-2.1-04` | Smoke test Live GAS DEV pasca-`clasp push` (11 file dari `D:\MUKESRA\dist`, `access: MYSELF`) | `PASS` pada **23 Desember 2026**: `clasp push` 11 file berhasil (setelah `clasp login` ulang), akses tetap `MYSELF` (non-publik), dan `Temp_SmokeTest_21.gs` telah dihapus pasca-uji (lihat rincian `TC-DB-2.1-04A` s.d. `TC-DB-2.1-04B` di bawah) | `PASS` |
| `TC-DB-2.1-04A` | `runSmokeTestModul21()` di Apps Script Editor (`6/6`: `DB_Config`, `DB_Schema` 17 sheet/`OPEN-02`/`appendOnly`/`USERS` hash+salt, Plain Text `@`, serialize/deserialize + `stripSensitiveDbFields`, `validateSheetHeadersAgainstSchema`, regresi 8 file backend) | **`6/6 PASS`** setelah login ulang `clasp` (`clasp login`) & push 11 file; `Temp_SmokeTest_21.gs` telah dihapus pasca-uji | `PASS` |
| `TC-DB-2.1-04B` | Regresi Web App DEV (tombol **Cek Koneksi Backend**) | Menampilkan `OK: ... \| Router siap \| REQ-...` tanpa error; akses tetap `MYSELF` (non-publik) | `PASS` |

> **Catatan operasional `clasp`**: Bila sesi OAuth `clasp` kedaluwarsa, jalankan `clasp login` ulang sebelum `clasp push`. Setelah `clasp push`, selalu *refresh* (`F5`) tab Apps Script Editor agar file baru terbaca pada sidebar kiri.

---

## 10. Log Pengujian Aktual — Fase 2 Modul 2.2 (`Database Initializer`)

Dijalankan pada **23 Desember 2026** menggunakan Node.js **`v26.8.1`** dan PowerShell 5.1:

| ID Uji | Deskripsi | Hasil Aktual | Status |
| --- | --- | --- | :---: |
| `TC-DB-2.2-01` | Validasi statis & kepatuhan batch/keamanan (`DB_Initializer.gs`) | `DB_INIT_EXISTS: True`, `SINGLE_ROW_WRITES: 0` (tanpa `.setValue(` / `.appendRow(`), `0` hardcode password/ID/PII, `0` perubahan pada file Fase 1 & Modul 2.1 | `PASS` |
| `TC-DB-2.2-02` | Unit & integration test runtime JS mock lokal (`tests/unit/Test_DB_Initializer.mock.test.js`, Grup A–E) | **`7/7 PASS`** (`0 fail, 0 skipped`, Node.js `v26.8.1`, zero-dependency): dataset seed (`9` roles, `8` doc types, `24` status, `7` config, `20` dummy users `19 AKTIF`/`1 NONAKTIF`), pembuatan 17 sheet + freeze row 1 + Plain Text `'@'` + `LockService.waitLock()`, idempotency & non-destructive `headerWarnings`, tolak dummy di `PROD` (`RBAC_FORBIDDEN`), tolak password `< 8` (`VALIDATION_ERROR`), SHA-256 salted hash unik tanpa plaintext password, & integrasi `9` file `.gs` + penanganan lock timeout (`INTERNAL_ERROR`) | `PASS` |
| `TC-DB-2.2-03` | Uji regresi 4 suite sebelumnya & build flatten `deployment/flatten-for-clasp.ps1` | Regresi `node --test` 5 suite: **`74/74 PASS`** (`20/20` + `21/21` + `15/15` + `11/11` + `7/7`, `0 fail, 0 skipped, 309 ms`). Flatten default & `-IncludeTests`: `ExitCode=0`, tepat `1 manifest (appsscript.json), 9 file .gs, 2 file .html` | `PASS` |
| `TC-DB-2.2-04` | Smoke test Live GAS DEV pada Google Spreadsheet `DB_MUKESRA_DEV` nyata (`clasp push` 12 file dari `D:\MUKESRA\dist`, `ScriptProperties` siap, Restricted/`MYSELF`) | `PASS` pada **23 Desember 2026**: `clasp push` 12 file berhasil, `DB_MUKESRA_DEV` & `ScriptProperties` (`APP_ENV`, `DB_SPREADSHEET_ID`, `DEV_DUMMY_SEED_PASSWORD`) siap, akses Spreadsheet & Web App tetap Restricted/`MYSELF` (non-publik), dan `Temp_SmokeTest_22.gs` telah dihapus pasca-uji (lihat rincian `TC-DB-2.2-04A` s.d. `TC-DB-2.2-04B` di bawah) | `PASS` |
| `TC-DB-2.2-04A` | `runSmokeTestModul22()` di Apps Script Editor (`5/5`: run #1 `17` sheet + seed `9/8/24/7` + `20` dummy users, run #2 idempotency `0` duplikat, Plain Text `'@'` & freeze row 1 pada `MASTER_PEGAWAI`, keamanan `20` SHA-256 salted hash tanpa plaintext di `USERS`, regresi `9` file backend) | **`5/5 PASS`** pada Google Spreadsheet `DB_MUKESRA_DEV` nyata; `Temp_SmokeTest_22.gs` telah dihapus pasca-uji | `PASS` |
| `TC-DB-2.2-04B` | Regresi Web App DEV (tombol **Cek Koneksi Backend**) | Menampilkan `OK: ... \| Router siap \| REQ-...` tanpa error; Spreadsheet `DB_MUKESRA_DEV` & Web App tetap Restricted/`MYSELF` (non-publik) | `PASS` |

---

## 11. Log Pengujian Aktual — Fase 2 Modul 2.3 (`Repository & Operasi Batch CRUD`)

Dijalankan pada **23 Desember 2026** menggunakan Node.js **`v26.8.1`** dan PowerShell 5.1:

| ID Uji | Deskripsi | Hasil Aktual | Status |
| --- | --- | --- | :---: |
| `TC-DB-2.3-01` | Validasi statis & kepatuhan batch (`DB_Repository.gs`) | `DB_REPO_EXISTS: True`, `FORBIDDEN_SINGLE_OPS: 0` (tanpa `.setValue(`, `.getValue(`, `.appendRow(`, `.deleteRow(`), `0` perubahan pada file Fase 1 & Modul 2.1–2.2 | `PASS` |
| `TC-DB-2.3-02` | Unit & integration test runtime JS mock lokal (`tests/unit/Test_DB_Repository.mock.test.js`, Grup A–F) | **`6/6 PASS`** (`0 fail, 0 skipped`, Node.js `v26.8.1`, zero-dependency): batch insert & Plain Text `'@'` (digit nol NIP/HP/LKSDM terjaga), composite PK `STATUS_REFERENCE`, `dbQuery` (filter IN, search non-sensitif tanpa `password_hash`/`salt`, sort, pagination), single & batch update (`1 getValues + 1 setValues`, tolak ubah PK/kolom asing), soft delete non-destruktif & proteksi `AUDIT_LOG` `appendOnly` (`RBAC_FORBIDDEN`), cache referensi `CacheService` + auto-invalidation, & integrasi `10` file `.gs` | `PASS` |
| `TC-DB-2.3-03` | Uji regresi 5 suite sebelumnya & build flatten `deployment/flatten-for-clasp.ps1` | Regresi `node --test` 6 suite: **`80/80 PASS`** (`20/20` + `21/21` + `15/15` + `11/11` + `7/7` + `6/6`, `0 fail, 0 skipped, 525 ms`). Flatten default & `-IncludeTests`: `ExitCode=0`, tepat `1 manifest (appsscript.json), 10 file .gs, 2 file .html` | `PASS` |
| `TC-DB-2.3-04` | Smoke test Live GAS DEV pada `DB_MUKESRA_DEV` nyata (`clasp push` 13 file dari `D:\MUKESRA\dist`, Restricted/`MYSELF`) | `PASS` pada **23 Desember 2026**: `clasp push` 13 file berhasil, baris dummy `PGW-SMK23` & `Temp_SmokeTest_23.gs` telah dibersihkan, dan Spreadsheet `DB_MUKESRA_DEV` serta Web App tetap Restricted/`MYSELF` (non-publik) (lihat rincian `TC-DB-2.3-04A` s.d. `TC-DB-2.3-04B` di bawah) | `PASS` |
| `TC-DB-2.3-04A` | `runSmokeTestModul23()` di Apps Script Editor (`6/6`: `dbGetReferenceTable` + `CacheService` & composite PK, `dbQuery` `USERS` filter/pagination/`stripSensitive`/anti-hash search, `dbInsertRow` + Plain Text `'@'` digit nol NIP/HP/LKSDM, `dbUpdateRow` + `dbSoftDeleteRow`, proteksi `AUDIT_LOG` `appendOnly` `RBAC_FORBIDDEN`, regresi 10 file backend) | **`6/6 PASS`** pada `DB_MUKESRA_DEV` nyata; baris dummy `PGW-SMK23` & `Temp_SmokeTest_23.gs` telah dibersihkan | `PASS` |
| `TC-DB-2.3-04B` | Regresi Web App DEV (tombol **Cek Koneksi Backend**) | Menampilkan `OK: ... \| Router siap \| REQ-...` tanpa error; Spreadsheet `DB_MUKESRA_DEV` & Web App tetap Restricted/`MYSELF` (non-publik) | `PASS` |

---

## 12. Log Pengujian Aktual — Fase 2 Modul 2.4 (`ID Unik, Locking, & Version Checking`)

Dijalankan pada **23 Desember 2026** menggunakan Node.js **`v26.8.1`** dan PowerShell 5.1:

| ID Uji | Deskripsi | Hasil Aktual | Status |
| --- | --- | --- | :---: |
| `TC-DB-2.4-01` | Validasi statis & kepatuhan batch (`DB_Lock.gs` & helper `DB_Repository.gs`) | `DB_LOCK_EXISTS: True`, `FORBIDDEN_SINGLE_OPS: 0` (tanpa `.setValue(`, `.getValue(`, `.appendRow(`, `.deleteRow(`), `0` hardcode ID/PII/rahasia, `0` perubahan pada file Fase 1 & Modul 2.1–2.2 | `PASS` |
| `TC-DB-2.4-02` | Unit & integration test runtime JS mock lokal (`tests/unit/Test_DB_Lock.mock.test.js`, Grup A–E) | **`15/15 PASS`** (`0 fail, 0 skipped`, Node.js `v26.8.1`, zero-dependency): `withDbScriptLock` (`waitLock(15000)`, release on error, re-entrancy guard, timeout/`LockService` hilang → `INTERNAL_ERROR`), seluruh 12 format ID unik `docs/DATABASE.md` + sequence lanjut abaikan non-numerik + `generateDbBatchIds` (`1` kali `getValues`), optimistic locking (`v1→v2`, stale `v1` ditolak `VERSION_CONFLICT` mencakup simulasi unit `TC-DB-02`, atomic batch update `0` tulis saat konflik), `dbInsertRowsLocked` & `dbSoftDeleteRowWithVersion`, proteksi `AUDIT_LOG` `appendOnly` (`RBAC_FORBIDDEN`), & integrasi `11` file `.gs` | `PASS` |
| `TC-DB-2.4-03` | Uji regresi 6 suite sebelumnya & build flatten `deployment/flatten-for-clasp.ps1` | Regresi `node --test` 7 suite: **`95/95 PASS`** (`20/20` + `21/21` + `15/15` + `11/11` + `7/7` + `6/6` + `15/15`, `0 fail, 0 skipped, 370 ms`). Flatten default & `-IncludeTests`: `ExitCode=0`, tepat `1 manifest (appsscript.json), 11 file .gs, 2 file .html` (`.test.js` tidak ikut tersalin ke `dist/`) | `PASS` |
| `TC-DB-2.4-04` | Smoke test Live GAS DEV pada `DB_MUKESRA_DEV` nyata (`clasp push` 14 file dari `D:\MUKESRA\dist`, Restricted/`MYSELF`) | `PASS` pada **23 Desember 2026**: `clasp push` 14 file berhasil, baris dummy `MASTER_PEGAWAI` & `Temp_SmokeTest_24.gs` telah dibersihkan, dan Spreadsheet `DB_MUKESRA_DEV` serta Web App tetap Restricted/`MYSELF` (non-publik) (lihat rincian `TC-DB-2.4-04A` s.d. `TC-DB-2.4-04B` di bawah) | `PASS` |
| `TC-DB-2.4-04A` | `runSmokeTestModul24()` di Apps Script Editor (`6/6`: `withDbScriptLock` + re-entrancy guard, 12 format ID unik & batch allocation, `dbInsertRowLocked` + `dbUpdateRowWithVersion` + `VERSION_CONFLICT`, `dbSoftDeleteRowWithVersion` v2→v3 + tolak stale v1, proteksi `AUDIT_LOG` `appendOnly` `RBAC_FORBIDDEN`, regresi 11 file backend) | **`6/6 PASS`** pada `DB_MUKESRA_DEV` nyata; baris dummy `MASTER_PEGAWAI` & `Temp_SmokeTest_24.gs` telah dibersihkan | `PASS` |
| `TC-DB-2.4-04B` | Regresi Web App DEV (tombol **Cek Koneksi Backend**) | Menampilkan `OK: ... \| Router siap \| REQ-...` tanpa error; Spreadsheet `DB_MUKESRA_DEV` & Web App tetap Restricted/`MYSELF` (non-publik) | `PASS` |

> **Catatan cakupan `TC-DB-02`**: Skenario konflik versi (`VERSION_CONFLICT`) telah terverifikasi baik pada **unit test runtime JS mock lokal** (`TC-DB-2.4-02`, Grup C1–C2) maupun **smoke test Live GAS DEV** (`TC-DB-2.4-04A`, skenario 3–4).

---

## 13. Log Pengujian Aktual — Fase 2 Modul 2.5 (`Database Migration & Validasi Skema`)

Dijalankan pada **23 Desember 2026** menggunakan Node.js **`v26.8.1`** dan PowerShell 5.1:

| ID Uji | Deskripsi | Hasil Aktual | Status |
| --- | --- | --- | :---: |
| `TC-DB-2.5-01` | Validasi statis & kepatuhan batch (`DB_Migration.gs`) | `DB_MIG_EXISTS: True`, `FORBIDDEN_SINGLE_OPS: 0` (tanpa `.setValue(`, `.getValue(`, `.appendRow(`, `.deleteRow(`), `0` hardcode ID/PII/rahasia, `0` perubahan pada file Fase 1 & Modul 2.1–2.4 | `PASS` |
| `TC-DB-2.5-02` | Unit & integration test runtime JS mock lokal (`tests/unit/Test_DB_Migration.mock.test.js`, Grup A–D) | **`9/9 PASS`** (`0 fail, 0 skipped`, Node.js `v26.8.1`, zero-dependency): validasi read-only 17 sheet (`valid: true` & deteksi sheet hilang, kolom hilang/ekstra/urutan, unfrozen header, format `@`, `USERS` plaintext `password`), `alignMissingSchemaColumns` (`dryRun` & non-destruktif append kanan + preservasi baris 2+/kolom ekstra), `runPendingMigrations` (`dryRun`, apply baseline v1.0.0 di bawah `ScriptLock`, idempotent run #2, tolak duplikat ID, kegagalan tidak tercatat `APPLIED`), `getDatabaseHealthReport` tanpa bocor raw ID, & integrasi `12` file `.gs` | `PASS` |
| `TC-DB-2.5-03` | Uji regresi 7 suite sebelumnya & build flatten `deployment/flatten-for-clasp.ps1` | Regresi `node --test` 8 suite: **`104/104 PASS`** (`20/20` + `21/21` + `15/15` + `11/11` + `7/7` + `6/6` + `15/15` + `9/9`, `0 fail, 0 skipped, 332 ms`). Flatten default & `-IncludeTests`: `ExitCode=0`, tepat `1 manifest (appsscript.json), 12 file .gs, 2 file .html` (`.test.js` tidak ikut tersalin ke `dist/`) | `PASS` |
| `TC-DB-2.5-04` | Smoke test Live GAS DEV pada `DB_MUKESRA_DEV` nyata (`clasp push` 15 file dari `D:\MUKESRA\dist`, Restricted/`MYSELF`) | `PASS` pada **23 Desember 2026**: `clasp push` 15 file berhasil, `Temp_SmokeTest_25.gs` telah dihapus, dan Spreadsheet `DB_MUKESRA_DEV` serta Web App tetap Restricted/`MYSELF` (non-publik) (lihat rincian `TC-DB-2.5-04A` s.d. `TC-DB-2.5-04B` di bawah) | `PASS` |
| `TC-DB-2.5-04A` | `runSmokeTestModul25()` di Apps Script Editor (`6/6`: validasi 17 sheet + `@` Plain Text + 0 `securityIssues`, `dryRun` align/migrasi, apply baseline `v1.0.0` + idempotency Run #2, `getDatabaseHealthReport` tanpa bocor raw ID, penolakan sheet asing `VALIDATION_ERROR`, regresi 12 file backend) | **`6/6 PASS`** pada `DB_MUKESRA_DEV` nyata; `Temp_SmokeTest_25.gs` telah dihapus pasca-uji | `PASS` |
| `TC-DB-2.5-04B` | Regresi Web App DEV (tombol **Cek Koneksi Backend**) | Menampilkan `OK: ... \| Router siap \| REQ-...` tanpa error; Spreadsheet `DB_MUKESRA_DEV` & Web App tetap Restricted/`MYSELF` (non-publik) | `PASS` |

---

## 14. Log Pengujian Aktual — Fase 3 Modul 3.1 (`Identifikasi Akun Pengguna`)

Dijalankan pada **24 Desember 2026** menggunakan Node.js **`v26.15.1`** (`C:\Users\Lenovo\AppData\Roaming\fnm\node-versions\v26.15.1\installation\node.exe`) dan PowerShell 5.1:

| ID Uji | Deskripsi | Hasil Aktual | Status |
| --- | --- | --- | :---: |
| `TC-AUTH-3.1-01` | Validasi statis & isolasi arsitektur (`src/backend/auth/Auth_Identity.gs`) | File tersedia; `0` referensi terlarang (`SpreadsheetApp`, `DriveApp`, `CacheService`, `LockService`, `authenticateSessionToken`, `authorizeApiRequest`); `0` hardcode password/ID/PII; `git status --short` hanya menampilkan 2 file baru Modul 3.1 (`0` perubahan pada Fase 1–2) | `PASS` |
| `TC-AUTH-3.1-02` | Unit & integration test runtime JS mock lokal (`tests/unit/Test_Auth_Identity.mock.test.js`, Grup A–E) | **`13/13 PASS`** (`0 fail, 0 skipped, 303 ms`, Node.js `v26.15.1`, zero-dependency + `node:crypto` SHA-256 nyata): `generatePasswordSalt`, `validatePasswordStrength`, `createPasswordCredential`/`computePasswordHash`/`verifyPasswordAgainstHash` kompatibel `DB_Initializer.gs` (constant-time compare), `findUserByUsername`/`findUserById`/`findUserByEmail`/`sanitizeUserIdentity` tanpa bocor hash/salt/password + duplikasi gagal tertutup `INTERNAL_ERROR`, **19/19** akun dummy `AKTIF` lintas 9 role lulus `identifyUser`, `bmnp.nonaktif` ditolak `AUTH_USER_INACTIVE`, password salah/pendek/user tak dikenal `AUTH_INVALID_CREDENTIALS`, baris korup & role nonaktif gagal tertutup, `reverifyUserIdentityById`, abstraksi provider (`SHEET_PROVISIONAL`, `WORKSPACE_SSO` fail-closed `OPEN-03-PROD`, custom provider), isolasi arsitektur, & integrasi `13` file `.gs` | `PASS` |
| `TC-AUTH-3.1-03` | Uji regresi 8 suite sebelumnya & build flatten `deployment/flatten-for-clasp.ps1` | Regresi `node --test` 9 suite: **`117/117 PASS`** (`104` Fase 1–2 + `13` Modul 3.1, `0 fail, 0 skipped, 397 ms`). Flatten default & `-IncludeTests`: `ExitCode=0`, tepat `1 manifest (appsscript.json), 13 file .gs, 2 file .html` (`.test.js` tidak ikut tersalin ke `dist/`) | `PASS` |
| `TC-AUTH-3.1-04` | Smoke test Live GAS DEV pada `DB_MUKESRA_DEV` nyata (`clasp push` 16 file dari `D:\MUKESRA\dist`, Restricted/`MYSELF`) | `PASS` pada **24 Desember 2026**: `clasp push` 16 file berhasil, `runSmokeTestModul31()` `7/7 PASS` (read-only) & regresi Web App DEV `PASS`, akses Spreadsheet & Web App tetap Restricted/`MYSELF` (pastikan `Temp_SmokeTest_31.gs` sudah dihapus pasca-uji) | `PASS` |
| `TC-AUTH-3.1-04A` | `runSmokeTestModul31()` di Apps Script Editor (`7/7`: `0_prereq_pw`, `1_provider_info` `SHEET_PROVISIONAL`, `2_identify_active_noleak` 3 akun aktif `noLeak=true`, `3_reject_nonaktif` `AUTH_USER_INACTIVE`, `4_reject_invalid_creds` `AUTH_INVALID_CREDENTIALS`, `5_reverify_lookup`, `6_sso_failclosed_and_health` `INTERNAL_ERROR`/`routerReady=true`) | **`7/7 PASS`** (`Execution started` 08:09:47 → `Execution completed` 08:09:55) pada `DB_MUKESRA_DEV` nyata tanpa mengubah data | `PASS` |
| `TC-AUTH-3.1-04B` | Regresi Web App DEV (tombol **Cek Koneksi Backend**) | Menampilkan `OK: Entry point Dashboard Mukesra BRIN aktif \| Router siap \| REQ-20261224-4E1AD379` tanpa error; Spreadsheet `DB_MUKESRA_DEV` & Web App tetap Restricted/`MYSELF` | `PASS` |

> **Catatan cakupan `TC-AUTH-01` & `TC-AUTH-02`**: Verifikasi kredensial, penolakan akun `NONAKTIF`, dan pemeriksaan hash+salt untuk ke-20 akun dummy sudah terverifikasi pada **level unit test mock lokal** (`TC-AUTH-3.1-02`, Grup C1–C2). Status `TC-AUTH-01` dan `TC-AUTH-02` pada matriks Bagian 3 tetap `NOT_TESTED` hingga alur login/sesi penuh & UI selesai pada **Modul 3.2**.
