# TESTING — Strategi, Skenario, & Log Pengujian

| Informasi Dokumen | Keterangan |
| --- | --- |
| **Versi Dokumen** | `0.2.0-docs` (Fase 0 — Diperbarui sesuai Konfirmasi `OPEN-01`, `OPEN-03`, `OPEN-04`, `OPEN-05`, `OPEN-06`, `OPEN-07`) |
| **Tanggal Penyusunan** | 22 Desember 2026 |
| **Pemilik Dokumen** | Agent 15 — Quality Assurance & Testing |
| **Status Pengujian Aplikasi** | **Fase 1–9 (`COMPLETED`)**; **Fase 10 (`IMPLEMENTED`, commit `942903e`, browser live `NOT RUN`)**; **Fase 11 (`11.1`–`11.5` uji otomatis & audit `PASS`, ditambah penguatan RouteLeak/Cache/Perf & Import Upsert/RBAC/Hard-Delete; regresi penuh lokal `324/324 PASS` [`0 fail, 0 skipped`, `77` suite], flatten `101` file `dist/`; `11.6` UAT `NOT RUN`, `11.7` PROD `BLOCKED`)** |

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
| `TC-DB-01` | Database | Menyimpan NIP 18 digit diawali/diakhiri nol | Disimpan sebagai Plain Text utuh, tidak menjadi notasi ilmiah | `PASS` |
| `TC-DB-02` | Database | Dua request memperbarui baris sama dengan `expectedVersion` lama | Request kedua ditolak dengan `VERSION_CONFLICT` | `PASS` |
| `TC-AUTH-01` | Auth | Login salah password atau akun dummy `bmnp.nonaktif` (`status = NONAKTIF`) | Ditolak (`AUTH_INVALID_CREDENTIALS` / `AUTH_USER_INACTIVE`), password tidak tampil | `PASS` |
| `TC-AUTH-02` | Auth | Login dengan ke-19 akun dummy aktif lintas 9 role | Token sesi valid dibuat, menu sesuai role, password di sheet tersimpan sebagai hash+salt (bukan plaintext) | `PASS` |
| `TC-RBAC-01` | RBAC | `VERIFIKATOR_BMNP` memanggil API `submitVerification` untuk `teamCode: "BPK"` | Ditolak backend dengan `RBAC_COLUMN_FORBIDDEN` | `PASS` *(integrasi 49-file `11.2`)* |
| `TC-RBAC-02` | RBAC | `VERIFIKATOR_BMNP` melihat Master Data & export laporan, tetapi mencoba `finalizeRecord` / `createUser` | Baca & export diizinkan (*read-only*); aksi ubah ditolak `RBAC_FORBIDDEN` | `PASS` *(integrasi 49-file `11.2`)* |
| `TC-RBAC-03` | RBAC | `ADMIN` mengelola user biasa vs mencoba menonaktifkan akun `SUPER_ADMIN` | User biasa berhasil; target `SUPER_ADMIN` ditolak backend (`RBAC_FORBIDDEN`) | `PASS` |
| `TC-MST-01` | Master Data | Input NIP valid pada Form Mutasi | Identitas pegawai terisi otomatis dari `MASTER_PEGAWAI` | `PASS` |
| `TC-MST-02` | Master Data | Input NIP duplikat pada periode & jenis proses yang sama | Ditolak dengan `DUPLICATE_NIP_PROCESS` | `PASS` |
| `TC-IMP-01` | Import | Import Pensiun dari 4 file sumber dengan `TMT Pensiun` berbeda antara Nominatif vs SIMPEG | Menggunakan `TMT Pensiun` dari **Nominatif Data Pensiun** (`OPEN-04`); `No HP/Unit Kerja/LKSDM` dari SIMPEG; `Instansi Asal` dari Eks-Instansi; `No SK` dari SIASN | `PASS` *(integrasi 49-file `11.3`)* |
| `TC-IMP-02` | Import | Import ulang periode berjalan yang sudah memiliki hasil verifikasi & upload | 0% hasil verifikasi, dokumen, catatan, dan status `FINAL` terhapus | `PASS` *(integrasi 49-file `11.3`)* |
| `TC-VER-01` | Verifikasi | Centang checkbox `TRUE` saat metode pemenuhan kosong atau bukti belum tersedia | Ditolak backend dengan `INVALID_STATUS_COMBINATION` | `PASS` *(integrasi 49-file `11.4`)* |
| `TC-VER-02` | Verifikasi | Finalisasi saat salah satu tim wajib masih `FALSE` atau `needs_revision = TRUE` | Ditolak backend; finalisasi gagal | `PASS` *(integrasi 49-file `11.4`)* |
| `TC-VER-03` | Verifikasi | Edit biasa terhadap record berstatus `FINAL` | Ditolak backend dengan `RECORD_FINALIZED_LOCKED` | `PASS` *(integrasi 49-file `11.4`)* |
| `TC-VER-04` | Verifikasi | `TIM_MUKESRA` mencoba `reopenRecord` langsung vs `ADMIN`/`SUPER_ADMIN` tanpa alasan | `TIM_MUKESRA` ditolak `RBAC_FORBIDDEN`; tanpa alasan ditolak `VALIDATION_ERROR` | `PASS` *(integrasi 49-file `11.4`)* |
| `TC-VER-05` | Verifikasi | Mengubah status dari `Diunggah` ke status lain sebelum `FINAL` (Opsi 1) | Pointer berkas tersimpan di *background*; KPI membaca status aktual; tercatat di `AUDIT_LOG` | `PASS` *(integrasi 49-file `11.4`)* |
| `TC-DOC-01` | Dokumen | Upload file format terlarang (misal `.exe`/`.docx`) atau ukuran `> 10 MB` | Ditolak dengan `FILE_TYPE_INVALID` / `FILE_SIZE_EXCEEDED` | `PASS` *(integrasi 49-file `11.4`)* |
| `TC-DOC-02` | Dokumen | Penggantian dokumen lama & pemeriksaan izin file Drive | File lama berstatus `soft archive` (`is_current = false`); izin file tetap `Restricted` (non-publik) | `PASS` *(mock `11.4`)* |
| `TC-PRD-01` | Periode | *Carry Forward* dari Nov 2026 ke Des 2026 lalu ubah status di Des | Data Nov 2026 tidak ikut berubah | `PASS` *(integrasi 49-file `11.4`)* |
| `TC-PRD-02` | Periode | Pegawai yang sama muncul di Jan, Feb, dan Mar 2027 | Laporan tahunan menghitung `uniqueEmployees = 1` (bukan 3) | `PASS` *(integrasi 49-file `11.4`)* |
| `TC-AUD-01` | Audit Log | Setiap perubahan master, verifikasi, finalisasi, reopen, & RBAC | Baris audit baru tercatat dengan nilai lama, nilai baru, & pelaku | `PASS` *(integrasi 49-file `11.1`)* |
| `TC-PERF-01` | Performa | Pencarian/pagination pada 1.000 baris transaksi & lookup 12.000+ pegawai | Selesai jauh di bawah batas eksekusi 6 menit GAS | `PASS` *(mock 49-file `11.5`; uji beban live GAS: `NOT RUN`)* |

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


---

## 15. Log Pengujian Aktual — Fase 3 Modul 3.2 (`Login dan Validasi Akses`)

Dijalankan pada **24 Desember 2026** menggunakan Node.js **`v26.15.1`** dan PowerShell 5.1:

| ID Uji | Deskripsi | Hasil Aktual | Status |
| --- | --- | --- | :---: |
| `TC-AUTH-3.2-01` | Validasi statis & isolasi (`Auth_Session.gs`, `Auth_Service.gs`, frontend) | Tanpa `SpreadsheetApp`/`DriveApp` (kode, di luar komentar); `Auth_Service.gs` tanpa `CacheService`/`LockService`; `Page_Login.html`, `Styles_Login.html`, `Script_Auth.html` bebas kode hex & tanpa menyimpan password (`localStorage` khusus `STORAGE_KEY` dengan fallback `sessionStorage`); perubahan file lama hanya `App_Router.gs` (+4 baris hook `registerAuthRoutes`) dan `Index.html` (+2 baris `includeOptional`) | `PASS` |
| `TC-AUTH-3.2-02` | Unit & integrasi mock lokal `tests/unit/Test_Auth_Service.mock.test.js` (Grup A–C) | **`18/18 PASS`** (`0 fail, 0 skipped`, 744 ms): sesi (token 64 hex, cache key hash, TTL ≤ 6 jam, `AUTH_SESSION_EXPIRED` masa tenggang, sliding refresh, akun nonaktif/role berubah, revoke); route `loginUser` (19 akun aktif lintas 9 role, gagal/nonaktif/validasi, kunci 5 gagal → 15 menit), `getSessionContext`, `logoutUser`, enforcement gateway (`RBAC_FORBIDDEN`, `AUTH_USER_INACTIVE`), `AUDIT_LOG` `LOGIN`/`LOGIN_FAILED`/`LOGOUT` tanpa password, `last_login_at` tanpa menaikkan `version`, audit best-effort; frontend `Script_Auth.html` (form, validasi klien, toggle password, login/logout, pemulihan `localStorage`, berbagi sesi lintas tab baru, sinkronisasi logout/login via event `storage`, fallback `sessionStorage`) | `PASS` |
| `TC-AUTH-3.2-03` | Regresi 9 suite sebelumnya & flatten | `node --test` 10 suite: **`135/135 PASS`** (`117` + `18`, `0 fail, 0 skipped`, 495 ms). Flatten default: `ExitCode=0`, `1 manifest, 15 file .gs, 5 file .html` | `PASS` |
| `TC-AUTH-3.2-04` | Router regresi: route Auth terdaftar via hook & gateway tetap fail-closed | `loginUser`/`logoutUser`/`getSessionContext` terdaftar; suite Router `21/21` & Core tetap `PASS` | `PASS` |
| `TC-AUTH-3.2-05A` | Smoke test backend Live GAS DEV (`runSmokeTestModul32()` pada `DB_MUKESRA_DEV` nyata, `slice(-15)`) | **`7/7 PASS`** (awal `6/7` karena batas potong `logs.slice(-8)` pada skrip uji memotong 2 baris `LOGIN` dari 12 event; pasca-perluasan `slice(-15)` dikonfirmasi **`7/7 PASS`** oleh pengguna; `auditNoPw=true`, `last_login_at=2026-12-24T16:29:28+07:00`) | `PASS` |
| `TC-AUTH-3.2-05B` | Uji UI Login & Sesi lintas tab di Web App DEV (`MYSELF`) | **`PASS`** (dikonfirmasi pengguna 24 Des 2026): Login, tolak `NONAKTIF`, refresh (`F5`), duplicate tab, buka URL di **tab baru** (`localStorage` Opsi B), & sinkronisasi logout lintas tab berhasil penuh | `PASS` |

> **Catatan**: `TC-AUTH-01` (matriks Bagian 3) dinaikkan menjadi `PASS`. `TC-AUTH-02` tetap menunggu verifikasi menu dinamis RBAC (terhubung di Modul 3.3).


---

## 16. Log Pengujian Aktual — Fase 3 Modul 3.3 (`Role-Based Access Control`)

Dijalankan pada **24 Desember 2026** menggunakan Node.js **`v26.15.1`** dan PowerShell 5.1:

| ID Uji | Deskripsi | Hasil Aktual | Status |
| --- | --- | --- | :---: |
| `TC-RBAC-3.3-01` | Validasi statis & isolasi (`RBAC_Permissions.gs`, `RBAC_Service.gs`) | `0` referensi `SpreadsheetApp`/`DriveApp`/`CacheService`/`LockService` pada kode; `authorizeApiRequest` tidak didaftarkan (dicadangkan untuk Modul 3.5); perubahan file lama hanya hook aditif di `App_Router.gs` (+3 baris) & `Auth_Service.gs` (+7/-2 baris) | `PASS` |
| `TC-RBAC-3.3-02` | Unit & integrasi mock lokal `tests/unit/Test_RBAC.mock.test.js` (Grup A–E, 17 file `.gs`) | **`9/9 PASS`** (`0 fail, 0 skipped`, 435 ms): 9 role & 342 baris kanonik (`9×38`, `< 95 KB` aman `CacheService`), 16 menu valid (`KP` `OPEN-02`), fallback vs seeding batch idempoten (`inserted: 342` → `0/342`), cache referensi & otoritas sheet, role nonaktif fail-closed, 6 role verifikator (`READ_ONLY` master/export, `OWN_TEAM` verify/upload, lintas tim `RBAC_COLUMN_FORBIDDEN`), `TIM_MUKESRA` + toggle `OPEN-06-IMPORT`, `ADMIN` vs `SUPER_ADMIN`, `loginUser`/`getSessionContext` berisi `permissions` & `allowedMenus` untuk seluruh 19 akun aktif, `checkAccess` & `getRolePermissions` ditegakkan gateway, isolasi arsitektur | `PASS` |
| `TC-RBAC-3.3-03` | Regresi 10 suite sebelumnya & build flatten `deployment/flatten-for-clasp.ps1` | `node --test` 11 suite: **`144/144 PASS`** (`135` + `9`, `0 fail, 0 skipped`, 711 ms). Flatten default & `-IncludeTests`: `ExitCode=0`, tepat `1 manifest (appsscript.json), 17 file .gs, 5 file .html` | `PASS` |
| `TC-RBAC-3.3-04` | Smoke test Live GAS DEV pada `DB_MUKESRA_DEV` nyata (`clasp push` 23 file, `ensureRolePermissionsSeeded()`, `checkAccess`, `getRolePermissions`) | **`PASS`** (dikonfirmasi pengguna 24 Des 2026: seluruh pengujian `runSmokeTestModul33()` & regresi Web App DEV `PASS`, 342 baris `ROLE_PERMISSIONS` ter-seed) | `PASS` |


---

## 17. Log Pengujian Aktual — Fase 3 Modul 3.4 (`Manajemen Pengguna`)

Dijalankan pada **24 Desember 2026** menggunakan Node.js **`v26.15.1`** dan PowerShell 5.1:

| ID Uji | Deskripsi | Hasil Aktual | Status |
| --- | --- | --- | :---: |
| `TC-RBAC-3.4-01` | Validasi statis & isolasi (`RBAC_Service.gs`, `Page_Users.html`, `Script_RBAC.html`) | `0` referensi `SpreadsheetApp`/`DriveApp`/`CacheService`/`LockService` pada kode `RBAC_Service.gs`; `0` kode warna hex di `Page_Users.html` & `Script_RBAC.html`; rendering tabel memakai `textContent`/`createElement` (tanpa `innerHTML`); `Index.html` menyertakan `Page_Users` & `Script_RBAC` | `PASS` |
| `TC-RBAC-3.4-02` | Unit & integration test mock lokal `tests/unit/Test_User_Management.mock.test.js` (Grup A–E) | **`8/8 PASS`** (`0 fail, 0 skipped`, 342 ms): `getUserList` (filter/search/pagination/`assignableRoles`/anti-leak/RBAC), `createUser` (`USR-021` hash+salt, auto-map `teamCode`, langsung login, tolak duplikat/lemah/salah tim/`ADMIN` buat `SUPER_ADMIN`, `AUDIT_LOG` `USER_CHANGE`), `updateUser` (optimistic locking `VERSION_CONFLICT`, reset password rotasi hash, tolak ubah `username`/role sendiri/`ADMIN` ubah `SUPER_ADMIN`), `toggleUserStatus` (cabut sesi seketika `AUTH_USER_INACTIVE`, aktifkan ulang, wajib alasan, tolak diri sendiri/`SUPER_ADMIN`), & DOM tiruan E2E (`VERIFIKATOR_BMNP` tak melihat menu, `ADMIN` CRUD lengkap) | `PASS` |
| `TC-RBAC-3.4-03` | Regresi 11 suite sebelumnya & build flatten `deployment/flatten-for-clasp.ps1` | `node --test` 12 suite: **`152/152 PASS`** (`144` + `8`, `0 fail, 0 skipped`, 597 ms). Flatten default & `-IncludeTests`: `ExitCode=0`, tepat `1 manifest (appsscript.json), 17 file .gs, 7 file .html` | `PASS` |
| `TC-RBAC-3.4-04` | Kontrak API & guard `TC-RBAC-03` di level mock terintegrasi | Route `getUserList`, `createUser`, `updateUser`, `toggleUserStatus` sesuai `docs/API_CONTRACT.md` Bagian 3.2; amplop respons 7-field; `ADMIN` ditolak `RBAC_FORBIDDEN` pada target `SUPER_ADMIN` | `PASS` |
| `TC-RBAC-3.4-05` | Manual test Live GAS DEV (`05A` backend API smoke test & `05B` UI Manajemen Pengguna di Web App DEV) | **`PASS`** (dikonfirmasi pengguna 25 Des 2026: eksekusi awal `05A` berjalan tanpa hambatan; re-run `08:31:43` menampilkan `3/7` murni karena duplikat `smoke.user34` yang sudah tersimpan dari run pertama sehingga `0–2` & `routes=12` tetap `PASS`. `05B` langkah 1–7 **`PASS`** dengan `0` error Console) | `PASS` |

> **Catatan**: `TC-RBAC-03` pada matriks Bagian 3 dinaikkan menjadi **`PASS`**.


---

## 18. Log Pengujian Aktual — Fase 3 Modul 3.5 (`Pembatasan Akses Menu, Data, & Kolom`)

Dijalankan pada **25 Desember 2026** menggunakan Node.js **`v26.15.1`** dan PowerShell 5.1:

| ID Uji | Deskripsi | Hasil Aktual | Status |
| --- | --- | --- | :---: |
| `TC-RBAC-3.5-01` | Validasi statis & isolasi (`src/backend/authorization/RBAC_Guard.gs`) | `0` referensi `SpreadsheetApp`/`DriveApp`/`CacheService`/`LockService` pada kode; `0` perubahan pada file `.gs`/`.html` lama (terhubung otomatis lewat hook `authorizeApiRequest()` di `App_Router.gs`) | `PASS` |
| `TC-RBAC-3.5-02` | Unit & integration test mock lokal `tests/unit/Test_RBAC_Guard.mock.test.js` (Grup A–D, 18 file `.gs`) | **`8/8 PASS`** (`0 fail, 0 skipped`, 358 ms): 6 lapis pemeriksaan (`AUTH_UNAUTHENTICATED`, `AUTH_SESSION_EXPIRED`, `AUTH_USER_INACTIVE`, `RBAC_FORBIDDEN`, `PERIOD_CLOSED`, `RECORD_FINALIZED_LOCKED`, `RBAC_COLUMN_FORBIDDEN`), seluruh 12 route eksisting kompatibel, `TC-RBAC-01` & `TC-RBAC-02` (lintas tim `BPK`, `verificationId` tim lain, `bpk_*`, kolom master/admin, `OPEN-06-IMPORT`, `SK_DOCUMENTS` vs `DOCUMENTS`), resolusi implisit `recordId`/`verificationId`, alias `reason` untuk `REOPEN`, helper `guardMenuAndPageAccess`, `getRecordEditPermissionsMetadata`, `assertMutablePeriodAndRecord`, `assertAuthorizedRequest` | `PASS` |
| `TC-RBAC-3.5-03` | Regresi 12 suite sebelumnya & build flatten `deployment/flatten-for-clasp.ps1` | `node --test` 13 suite: **`160/160 PASS`** (`152` + `8`, `0 fail, 0 skipped`, 683 ms). Flatten default & `-IncludeTests`: `ExitCode=0`, tepat `1 manifest (appsscript.json), 18 file .gs, 7 file .html` (`26` file) | `PASS` |
| `TC-RBAC-3.5-04` | Regresi integrasi alias API `reopenRecord`/`reopenPeriod` (perbaikan 1 kali iterasi) | Pada uji awal C1–C2, `reason` tertolak `RBAC_COLUMN_FORBIDDEN` karena whitelist `RBAC_Permissions.gs` memakai `reopen_reason`. Diperbaiki di `RBAC_Guard.gs` (alias `reason` diizinkan khusus `normAction === 'REOPEN'` saat whitelist memuat `reopen_reason`) → `8/8` & `160/160 PASS` | `PASS` |
| `TC-RBAC-3.5-05` | Manual test Live GAS DEV (`runSmokeTestModul35()` + regresi Web App DEV) | **`PASS`** (dikonfirmasi pengguna 25 Des 2026: seluruh 5 cek `pass: true` + regresi Web App DEV bersih dengan `0` error Console) | `PASS` |

> **Catatan**: Verifikasi level RBAC guard `TC-RBAC-01` dan `TC-RBAC-02` telah lulus pada mock lokal dan Live GAS DEV `TC-RBAC-3.5-05` (`runSmokeTestModul35()`); integrasi endpoint bisnis akhir (`submitVerification`/`finalizeRecord`) tetap menunggu Fase 7 sehingga kedua ID skenario end-to-end pada matriks Bagian 3 tetap `NOT_TESTED`.

---

## 19. Log Pengujian Aktual — Fase 4 Modul 4.1 (`Theme & Color Palette Terpusat`)

Dijalankan pada **25 Desember 2026** menggunakan Node.js **`v26.15.1`** dan PowerShell 5.1:

| ID Uji | Deskripsi | Hasil Aktual | Status |
| --- | --- | --- | :---: |
| `TC-UI-4.1-01` | Validasi token wajib, skala pendukung, & kontras WCAG AA di `Styles_Theme.html` (`Test_Styles_Theme_Base.mock.test.js` `A1`–`A3`) | **`3/3 PASS`**: wrapper `<style id="styles-theme">` & kurung kurawal seimbang; seluruh 12 token wajib `UI_GUIDELINES.md` Bagian 2 cocok persis (`#17365D`, `#2563EB`, `#0891B2`, `#16A34A`, `#D97706`, `#DC2626`, `#F1F5F9`, `#FFFFFF`, `#1E293B`, `10px`, `260px`, `"Inter", Arial, sans-serif`); token pendukung lengkap (`--font-size-sm` 14px, `--font-size-base` 15px ≥ 14px); seluruh 20 pasangan warna foreground/background lulus kontras WCAG 2.1 AA (`≥ 4.5:1`) | `PASS` |
| `TC-UI-4.1-02` | Validasi reset, tipografi, aksesibilitas, badge status, & referensi silang token di `Styles_Base.html` (`B1`–`B2`) | **`2/2 PASS`**: wrapper `<style id="styles-base">`, kurung kurawal seimbang, `0` kode warna hex, `box-sizing: border-box`, `[hidden]`, `:focus-visible`, `prefers-reduced-motion: reduce`, `.sr-only`, `.font-mono`, 5 modifier `.status-badge--*`, serta `0` variabel `var(--...)` tak terdefinisi di `Styles_Base.html`, `Styles_Login.html`, `Page_Users.html`, dan `Index.html` | `PASS` |
| `TC-UI-4.1-03` | Audit anti-hex seluruh repository `src/` (`ADR-006`) (`C1`) | **`PASS`**: seluruh file `.html` dan `.gs` di bawah `src/` dipindai; hanya `Styles_Theme.html` yang memuat literal warna hex (`0` pelanggaran di file lain) | `PASS` |
| `TC-UI-4.1-04` | Integrasi render `Code.gs` `doGet()` + `includeOptional()`, keunikan DOM `id`, regresi 14 suite, & build flatten (`D1`–`D2`) | **`PASS`**: `Styles_Theme` dimuat sebelum `Styles_Base`, `Styles_Login`, dan `entry-shell-fallback` (`0` scriptlet tersisa, `0` duplikat HTML `id`). Regresi **`14` suite: `168/168 PASS`** (`0 fail, 0 skipped`, 648,99 ms). Flatten default & `-IncludeTests`: `ExitCode=0`, tepat `1 manifest (appsscript.json), 18 file .gs, 9 file .html` (`28` file di `D:\MUKESRA\dist`) | `PASS` |
| `TC-UI-4.1-05` | Manual test visual & computed CSS di browser Web App DEV (halaman Login & Manajemen Pengguna) | **`PASS`** (dikonfirmasi pengguna 25 Des 2026: seluruh nilai Console `true`, tampilan kontras & rapi di Login dan Manajemen Pengguna, navigasi keyboard jelas, `0` error merah di Console) | `PASS` |

---

## 20. Log Pengujian Aktual — Fase 4 Modul 4.2 (`Sidebar & Navbar Dinamis`)

Dijalankan pada **25 Desember 2026** menggunakan Node.js **`v26.15.1`**:

| ID Uji | Deskripsi | Hasil Aktual | Status |
| --- | --- | --- | :---: |
| `TC-UI-4.2-01` | Validasi CSS `Styles_Layout.html` (wrapper `<style id="styles-layout">`, kurung seimbang, `0` hex, token valid) | **`PASS`** (`Test_UI_Navigation_Layout.mock.test.js` `4.2-A1`) | `PASS` |
| `TC-UI-4.2-02` | Filter menu RBAC (`SUPER_ADMIN` `16`, `ADMIN` `15`, `TIM_MUKESRA` `14`, `VERIFIKATOR_BMNP` `8`, badge `OPEN-02`, `aria-current="page"`), collapse `localStorage`, drawer `Escape`/backdrop, Navbar periode (`AKTIF`/`ARSIP`/`null`), unread badge, logout, & guard `MukesraRouter` | **`4/4 PASS`** (`4.2-B1`, `4.2-B2`, `4.2-C1`, `4.2-D1`) | `PASS` |
| `TC-UI-4.2-03` | Manual test visual Sidebar, Navbar, indikator periode, & navigasi lintas role di Web App DEV | **`PASS`** (dikonfirmasi pengguna 25 Des 2026: seluruh uji coba di browser lulus) | `PASS` |

---

## 21. Log Pengujian Aktual — Fase 4 Modul 4.3 (`Button, Card, Modal, & Form`)

| ID Uji | Deskripsi | Hasil Aktual | Status |
| --- | --- | --- | :---: |
| `TC-UI-4.3-01` | Validasi CSS `Styles_Components.html` (`0` hex, kurung seimbang, token valid) | **`PASS`** (`Test_UI_Components_Modal_Form.mock.test.js` `4.3-A1`) | `PASS` |
| `TC-UI-4.3-02` | Modal (`requireReason`, `Escape`, focus restore), Form validator (`NIP` 18 digit, email, safe URL, loading button), & kontrol verifikasi `OPEN-01` (`INVALID_STATUS_COMBINATION` guard + lock `FINAL`) | **`3/3 PASS`** (`4.3-B1`, `4.3-C1`, `4.3-C2`) | `PASS` |
| `TC-UI-4.3-03` | Manual test interaksi Modal, Toast, & Form di browser Web App DEV | **`PASS`** (dikonfirmasi pengguna 25 Des 2026: seluruh uji coba di browser lulus) | `PASS` |

---

## 22. Log Pengujian Aktual — Fase 4 Modul 4.4 (`Spreadsheet Table Component`)

| ID Uji | Deskripsi | Hasil Aktual | Status |
| --- | --- | --- | :---: |
| `TC-UI-4.4-01` | Validasi CSS `Styles_Table.html` (sticky header & kolom `No`/`NIP`/`Nama`, `0` hex, token valid) | **`PASS`** (`Test_UI_Spreadsheet_Table.mock.test.js` `4.4-A1`) | `PASS` |
| `TC-UI-4.4-02` | 16 fitur wajib tabel: sticky identity/header, `NIP` mono, search, filter, sort, pagination `10/25/50/100` + `localStorage` prefs, RBAC kolom (`VERIFIKATOR_BMNP` hanya edit `BMNP`), proteksi `ARSIP`/`FINAL`, *Mode Detail Pegawai* (6 kartu tim), export CSV teks NIP/No HP/LKSDM, dirty bar + konfirmasi Modal + Toast, loading/error/empty | **`4/4 PASS`** (`4.4-B1`–`4.4-B4`) | `PASS` |
| `TC-UI-4.4-03` | Manual test scroll horizontal/vertikal, freeze kolom, Mode Detail Pegawai, & Export CSV di browser Web App DEV | **`PASS`** (dikonfirmasi pengguna 25 Des 2026: seluruh uji coba di browser lulus) | `PASS` |

---

## 23. Log Pengujian Aktual — Fase 4 Modul 4.5 (`Responsive Layout, Loading, & Toast`) & Regresi Penuh Fase 4

| ID Uji | Deskripsi | Hasil Aktual | Status |
| --- | --- | --- | :---: |
| `TC-UI-4.5-01` | Audit seluruh `Styles_*.html` (`0` hex di luar `Styles_Theme.html`, token valid, breakpoint `1023px`/`767px`/`639px`, `overflow-x: clip`) & uji `Component_Loading` + `Component_Toast` | **`2/2 PASS`** (`Test_UI_Responsive_States_App.mock.test.js` `4.5-A1`, `4.5-B1`) | `PASS` |
| `TC-UI-4.5-02` | E2E Fase 4 terintegrasi 18 `.gs` backend (login → `VERIFIKATOR_BMNP` 8 menu & blokir `settings-users` → `ADMIN` 15 menu & `Manajemen Pengguna` 20 user → kembali Dashboard) + regresi penuh **18 suite** + flatten `dist/` | **`PASS`**: **`185/185 PASS`** (`0 fail, 0 skipped`, Node.js `v26.15.1`); anti-hex `src/` & `0` duplikat DOM `id` `PASS`; flatten default & `-IncludeTests` **`1 manifest (appsscript.json), 18 file .gs, 22 file .html` (`41` file)** | `PASS` |
| `TC-UI-4.5-03` | Manual test responsif Desktop/Tablet/Mobile & Loading/Toast di Web App DEV | **`PASS`** (dikonfirmasi pengguna 25 Des 2026: seluruh uji coba di browser lulus) | `PASS` |

---

## 24. Log Pengujian Aktual — Fase 5 (`Master Data Management`, Modul 5.1–5.6)

Dijalankan pada **25 Desember 2026** menggunakan Node.js **`v26.15.1`** dan PowerShell 5.1:

| ID Uji | Modul | Deskripsi | Hasil Aktual | Status |
| --- | :---: | --- | --- | :---: |
| `TC-MST-5.1-01` | 5.1 | Isolasi I/O `Master_Pegawai.gs` (`0` akses langsung Sheets/Drive/Cache/Lock) | **`PASS`** (`Test_Master_Pegawai.mock.test.js` `5.1-A1`) | `PASS` |
| `TC-MST-5.1-02` | 5.1 | CRUD `createMasterPegawai`/`searchPegawaiByNip`/`listMasterPegawai`/`updateMasterPegawai`, tolak NIP duplikat/number, `VERSION_CONFLICT`, larang ubah NIP, RBAC Verifikator ditolak, audit `AUDIT_LOG` | **`2/2 PASS`** (`5.1-B1`, `5.1-C1`) | `PASS` |
| `TC-MST-5.2-01` | 5.2 | Isolasi I/O `Master_Pensiun.gs`, `Master_Mutasi.gs`, `Master_KP.gs` | **`PASS`** (`Test_Master_Process_Services.mock.test.js` `5.2-5.5-A1`) | `PASS` |
| `TC-MST-5.2-02` | 5.2 | `createPensiun` (`PSN-YYYYMM-XXXX` + 6 baris `VERIFICATION_RECORDS`), `DUPLICATE_NIP_PROCESS` (`TC-MST-02`), `PERIOD_CLOSED`, `RECORD_FINALIZED_LOCKED`, `MASTER_PEGAWAI` tak tersentuh, RBAC Verifikator read-only | **`PASS`** (`5.2-B1`) | `PASS` |
| `TC-MST-5.3/5.4-02` | 5.3–5.4 | `createMutasi` auto-fill dari `MASTER_PEGAWAI` (`TC-MST-01`), tolak `NIP_NOT_FOUND` & URL berbahaya (`javascript:`), `6` baris `VERIFICATION_RECORDS`, `updateMutasi`, `MASTER_PEGAWAI` tak tersentuh | **`PASS`** (`5.3-5.4-C1`) | `PASS` |
| `TC-MST-5.5-02` | 5.5 | `Master_KP` provisional (`OPEN-02`) + pembacaan dinamis `CONFIG.KP_REQUIRED_TEAMS` (`BMNP,BKPUK` → `2` baris verifikasi) | **`PASS`** (`5.5-D1`) | `PASS` |
| `TC-MST-5.6-02` | 5.6 | `getPegawaiDetail` 360° (Pensiun + Mutasi + KP), flag RBAC read-only Verifikator, `NIP_NOT_FOUND` | **`PASS`** (`5.6-D1`) | `PASS` |
| `TC-MST-5.1-5.6-E2E` | 5.1–5.6 | E2E frontend + 22 `.gs` backend (`Input Mutasi` auto-fill, submit, `Detail Pegawai` 360°, Verifikator read-only), `0` hex & `0` duplikat HTML `id`, regresi **21 suite**, & flatten `dist/` | **`PASS`**: **`195/195 PASS`** (`0 fail, 0 skipped`, `4.61 s`); flatten **`1 manifest (appsscript.json), 22 file .gs, 28 file .html` (`51` file)** | `PASS` |
| `TC-MST-5.1-03`–`5.6-03` (Run #1) | 5.1–5.6 | Manual test Live GAS DEV & browser Web App DEV (26 Des 2026, NIP dummy `197001011995031000`) | **Parsial**: Simpan `Master Pegawai` + Plain Text NIP `@` + simpan `Pensiun`/`Mutasi`/`KP` + 18 baris `VERIFICATION_RECORDS` + isolasi UI `BMNP` + `Cek Koneksi Backend` berhasil. **FAIL**: `getPensiunList`, `getMutasiList`, `getKPList`, `getPegawaiDetail` gagal `MukesraApiError: Respons server tidak valid.` (karena objek `Date` native dari Google Sheets `getValues()` membuat `google.script.run` mengirim `null`). **BLOCKED**: Uji Console RBAC `bmnp.verif1` gagal `TypeError: Cannot read properties of undefined (reading 'request')` karena snippet dijalankan di luar iframe `userHtmlFrame`. | `FAIL` |
| `TC-MST-5.1-5.6-DATEFIX` | 2.1, 1.3, 5.1–5.6 | Regression test bugfix serialisasi `Date` native Google Sheets (`DB_Schema.gs` `formatDbDateValue_`, `App_Response.gs` `sanitizeForGasRpc`, `App_Router.gs`, `Script_MasterData.html` unhandled rejection) & RBAC backend `bmnp.verif1` | **`PASS`**: `Test_DB_Schema_Config` `C3` & `Test_Master_Process_Services` `5.1-5.6-E1` membuktikan `0` instance `Date` pada pohon respons `getPensiunList`/`getMutasiList`/`getKPList`/`getPegawaiDetail`, NIP tetap string `'197001011995031000'`, `tmt_*` string `'YYYY-MM-DD'`, dan `bmnp.verif1` ditolak `RBAC_FORBIDDEN` pada 6 operasi tulis/admin. Regresi penuh **21 suite**: **`197/197 PASS`** (`0 fail, 0 skipped`, `4.84 s`, Node.js `v26.15.1`); flatten **`1 manifest (appsscript.json), 22 file .gs, 28 file .html` (`51` file)**. | `PASS` |
| `TC-MST-5.1-03`–`5.6-03` (Run #2) | 5.1–5.6 | Manual re-test Live GAS DEV & browser Web App DEV pasca-bugfix `Date` (termasuk verifikasi Console `userHtmlFrame` RBAC `bmnp.verif1`) | **`PASS`** (dikonfirmasi pengguna 27 Des 2026): Langkah A (`Master Pensiun`, `Master Mutasi`, `Master KP` [provisional `OPEN-02`], `Detail Pegawai 360°` NIP `197001011995031000`) seluruhnya **`PASS`**; Langkah B Console `userHtmlFrame` (`bmnp.verif1`): `listMasterPegawai`, `createMasterPegawai`, `createPensiun`, `createMutasi`, `createKP` seluruhnya `success: false`, `code: 'RBAC_FORBIDDEN'`, `pass: true` (**`SUMMARY: 5/5 PASS`**). | `PASS` |

---

## Hasil Pengujian Fase 6 — Import & Reconciliation (Modul 6.1–6.5)

Dijalankan pada **28 Desember 2026** menggunakan Node.js **`v26.15.1`** dan PowerShell (`flatten-for-clasp.ps1`).

| ID Uji | Modul | Deskripsi | Hasil Aktual | Status |
| --- | :---: | --- | --- | :---: |
| `TC-IMP-6.1-02` | 6.1 | Parsing `.xlsx` multi-sheet (headerRow=3), NIP 18 digit & leading-zero tetap string, konversi tanggal Excel/Indonesia, deteksi `#REF!`, penolakan ekstensi salah/kosong/>25 MB/korup | **`4/4 PASS`** (`Test_Import_Parser_Mapping.mock.test.js` `6.1-A1`–`A4`) | `PASS` |
| `TC-IMP-6.2-02` | 6.2 | Auto-suggest lintas urutan kolom (pengecualian `tmt_pensiun` SIMPEG `OPEN-04`), tolak duplikat target & field wajib hilang, CRUD preset mapping kustom di `CONFIG` (built-in tak boleh dihapus) | **`3/3 PASS`** (`Test_Import_Parser_Mapping.mock.test.js` `6.2-B1`–`B3`) | `PASS` |
| `TC-IMP-6.3/6.4-02` | 6.3–6.4 | `TC-IMP-01` merge 4 sumber Pensiun (`OPEN-04`), klasifikasi `NEW`/`MATCHED_SAME`/`CONFLICT`/`DUPLICATE_IN_FILE`/`DUPLICATE_CROSS_SOURCE`/`INVALID`, kunci `FINAL` & `PERIOD_CLOSED`, blokir commit & resolusi per field `USE_CUSTOM_FIELDS` | **`2/2 PASS`** (`Test_Import_Reconciliation_Validator.mock.test.js` `6.3-A1`–`A2`) | `PASS` |
| `TC-IMP-6.5-01` | 6.5 | Audit statis `Import_*.gs`: nol `SpreadsheetApp`/`DriveApp`/`.setValue`/`.appendRow`/tulis langsung `VERIFICATION_RECORDS`/`DOCUMENT_RECORDS` | **`PASS`** (`Test_Import_Commit_Service.mock.test.js` `6.5-S1`) | `PASS` |
| `TC-IMP-6.5-02` | 6.5 | `TC-IMP-01` & `TC-IMP-02`: commit batch + auto-create `MASTER_PEGAWAI` + 6 baris `VERIFICATION_RECORDS` baru, **0% verifikasi/dokumen lama terhapus**, blokir replay/idempotency, `IMPORT_LOG` & `AUDIT_LOG`, RBAC `VERIFIKATOR` ditolak, `TIM_MUKESRA` hanya `MUTASI` + anti-spoofing `importId` + toggle `OPEN-06-IMPORT`, cancel batch | **`2/2 PASS`** (`Test_Import_Commit_Service.mock.test.js` `6.5-E1`, `6.5-SEC`) | `PASS` |
| `TC-IMP-6.L-1` | 6.1–6.5 | Skala besar & `ENRICHMENT`: `12.500` `PRIMARY` + `5.000` `ENRICHMENT` + `100` orphan NIP (chunk `500` baris via `_IMPORT_STAGING_CHUNKS`), fill-empty-only (`instansi_asal`/`lksdm`), NIP leading-zero `001234567890123456`, commit ke `MASTER_PEGAWAI`, staging bersih, lookup Fase 5 `searchPegawaiByNip` valid, tetap `17` sheet kanonik | **`PASS`** (`Test_Import_LargeFile_Enrichment.mock.test.js` `6.L-1`) | `PASS` |
| `TC-IMP-6.L-2` | 6.1, 6.5 | Batal/abort di tengah upload membersihkan `_IMPORT_STAGING_CHUNKS`, serta klasifikasi error transport `Script_API.html` (`HTTP 400`, timeout GAS, jaringan) | **`PASS`** (`Test_Import_LargeFile_Enrichment.mock.test.js` `6.L-2`) | `PASS` |
| `TC-IMP-6.E-1..8` | 6.1–6.5, 5.1–5.6 | Penyempurnaan Bagian B–G: `2 PRIMARY` + `1 PENDUKUNG` (duplikat NIP, fill-empty, orphan/invalid pendukung skip, reorder priority), UI checklist dinamis aktif/redup, Update Parsial (`UPDATE` + `syncExistingOnly`) di 4 master table, render penuh 13 kolom Pegawai & `state.columns` Mutasi/Pensiun/KP + CSV export, `IGNORE_ERRORS_IMPORT_ALL`, aksi Import Log `Detail`/`Edit`/`Hapus+Rollback` penuh (+6 verifikasi awal + auto-pegawai + restore `UPDATE` + RBAC), & regresi Detail 360° | **`5/5 PASS`** (`Test_Import_Enhancements_Rollback.mock.test.js`) | `PASS` |
| `TC-IMP-6.D-1..2` | 6.2–6.4, 4.4, 5.1, 3.4 | Lookup otomatis `Database Master Pegawai` (read-only batch 1×) pada `PENSIUN`, `MUTASI`, `KP` + prioritas `PRIMARY` → `PENDUKUNG` → `DB Pegawai` + override DB-only + status `NOT_FOUND_IN_MASTER_PEGAWAI`, serta `MukesraScrollState` & update DOM *in-place* `Component_Table.markDirty()` (node `.ui-table-viewport` tetap, `scrollLeft`/`scrollTop` utuh), zero-hex & zero-`innerHTML` | **`6/6 PASS`** (`Test_Import_DbLookup_And_ScrollState.mock.test.js`) | `PASS` |
| `TC-IMP-6.S-1..6` | 6.2–6.5, 2.5, 5.2–5.3 | Penyesuaian skema kolom utama (10 kolom Pensiun, 12 kolom Mutasi), Nilai Tetap/Default File (`NOMINATIF_PROYEKSI_BUP` → `BUP`, file umum → `Perlu Ditinjau`), hapus fisik 5 kolom legacy dari `DB_Schema.gs`/kode, serta migrasi kanan-ke-kiri `dropApprovedLegacyColumnsDev()` (dryRun + drop + re-apply `@` + idempoten) | **`5/5 PASS`** (`Test_Import_SchemaAudit_And_StaticDefaults.mock.test.js`) | `PASS` |
| `TC-IMP-6.F-E2E` | 6.1–6.5 | Audit statis `Styles_Import`/`Page_Import`/`Script_Import` (0 hex, 0 `innerHTML`, balanced CSS, token valid) + E2E 27 `.gs` + full regresi **29 suite** + flatten `dist/` + `clasp push --force` | **`PASS`**: **`229/229 PASS`** (`0 fail, 0 skipped`, `5.23 s`); flatten **`59` file**; **`clasp push` `59` file ke GAS DEV SUKSES (`15.26.11`)** | `PASS` |
| `TC-IMP-6.1-03`–`6.5-03` | 6.1–6.5 | Manual test Live GAS DEV & browser Web App DEV (setelah menjalankan `runDropLegacyColumnsDev()` di Editor GAS DEV): upload `.xlsx` dummy `12.500` baris, 2 `PRIMARY` + `PENDUKUNG` + reorder, checklist dinamis, lookup `Database Master Pegawai`, *Nominatif Proyeksi BUP* (`BUP`) vs file umum (`Perlu Ditinjau`), retensi scroll/posisi kolom, Update Parsial, Abaikan Error, Detail/Edit/Hapus-Rollback Import Log, kolom utama Master Pensiun/Mutasi, & RBAC `userHtmlFrame` | Kode sudah di-push (`59` file, `15.26.11`); menunggu eksekusi `runDropLegacyColumnsDev()` & pengujian manual pengguna | `NOT RUN` |

---

## Hasil Pengujian Fase 8 — Period & History (`2026-12-30`)

| ID Uji | Modul | Skenario | Hasil / Bukti | Status |
| --- | :---: | --- | --- | :---: |
| `TC-PRD-8.1-01` | 8.1 | Buat `Januari`/`Februari`/`Maret 2027`, pemetaan otomatis `Q1` & `S1`, cegah duplikasi, aturan 1 periode `AKTIF`, `syncPeriodsFromData` idempoten, `AUDIT_LOG`, & kenaikan `data_version` | `tests/unit/Test_Fase8_Period_History.mock.test.js` (`8.1`) | **`PASS`** |
| `TC-PRD-8.2-01` | 8.2 | Isolasi histori & *carry forward* idempoten (`Jan → Feb → Mar`), default kecualikan `FINAL`, kloning metadata pointer dokumen aktif, data Januari & Februari tetap utuh, eksekusi ulang 0 duplikasi | `tests/unit/Test_Fase8_Period_History.mock.test.js` (`8.2`) | **`PASS`** |
| `TC-PRD-8.3-01` | 8.3 | `closePeriod` membuat `PERIOD_SNAPSHOTS`, penolakan `PERIOD_CLOSED` pada `submitVerification`, `uploadDocument`, `registerDocumentLink`, `createPensiun` (termasuk `DRAFT`), verifikator tetap bisa kerja di periode aktif, `reopenPeriod` khusus `ADMIN`/`SUPER_ADMIN` wajib alasan & tercatat di `AUDIT_LOG` | `tests/unit/Test_Fase8_Period_History.mock.test.js` (`8.3`) | **`PASS`** |
| `TC-PRD-8.4-01` | 8.4 | Matriks `Detail Pegawai 360°` (`periodMatrix` Jan–Mar 6 tim akurat) & agregasi `MONTH`, `QUARTER` (`Q1`), `SEMESTER` (`S1`), `YEAR` (`2027`) tanpa *double count* NIP unik | `tests/unit/Test_Fase8_Period_History.mock.test.js` (`8.4`) | **`PASS`** |
| `TC-PRD-8.5-01` | 8.1–8.4 | Privasi mode belum login (`getPublicPeriodAnalytics` & `getPublicMonitoringDashboard` bebas NIP/No. HP/tautan dokumen/catatan) + audit statis (zero direct GAS I/O di `src/backend/periods/*.gs`, zero hex, zero `.innerHTML`, zero duplicate HTML `id`) | `tests/unit/Test_Fase8_Period_History.mock.test.js` (`8.5`) | **`PASS`** |
| `TC-PRD-8-FIX` | 8.1, 8.4 | `PERIODS.label` Plain Text `@` (`April`/`September`/`November` anti `Date` Sheets) + `repairPeriodLabels`/`repairPeriodLabelsDev()`, `bulkCreatePeriods` (`QUARTER`/`YEAR` idempoten), Q1 satu tahun = `3` bulan, sidebar terpadu `Periode Rekonsiliasi`, navbar 1 baris tanpa badge duplikat, `Bersihkan Filter`, & `docs/BUKU_SAKU_PERIODE.md` | `tests/unit/Test_Fase8_Period_History.mock.test.js` (`8-FIX-1`, `8-FIX-2`, `8-FIX-3`) | **`PASS`** |
| `TC-PRD-8-ARCH` | 8.1–8.4 | Periode Kerja fleksibel (`MONTH` → `Edit` ke `QUARTER`), penegakan `PERIOD_CLOSED` di luar rentang aktif, `Semua Periode` *read-only*, `deletePeriod` aman (`Draft` kosong OK, Snapshot/aktivitas ditolak, `SUPER_ADMIN` `forceDelete` wajib alasan), & scoping `Period Switcher` hanya di Dashboard/Laporan | `tests/unit/Test_Fase8_Period_History.mock.test.js` (`8-ARCH-1`, `8-ARCH-2`, `8-ARCH-3`) | **`PASS`** |
| `TC-PRD-8-AUTO` | 8.1, 8.3, 8.4 | Deteksi otomatis `detectedOptions` (termasuk `April`/`September`/`November` bebas string `Date`), `activateWorkPeriod` 1-klik tanpa manual `createPeriod`, `Edit Rentang` ke `CUSTOM` lintas tahun (`Nov 2026–Feb 2027`), fix `exactDataPeriod` anti *double-counting* (`3` record tetap `3`), `closePeriod` snapshot, & `PRD-ALL` | `tests/unit/Test_Fase8_Period_History.mock.test.js` (`8-AUTO-1`) | **`PASS`** |
| `TC-REG-8.0-01` | 1.1–8.4 | Regresi penuh 77 suite mock lokal + build flatten `dist/` | **`278/278 PASS`** (`0 fail, 0 skipped`, `5.56 s`), flatten **`78` file** (`1 manifest, 39 .gs, 38 .html`) | **`PASS`** |
| `TC-PRD-8.0-LIVE` | 8.1–8.4 | Push & verifikasi Live GAS DEV (`clasp push --force` `78` file pukul `14.51.19`) dan konfirmasi uji manual DEV untuk penutupan Fase 8 | **`PASS`** (`Pushed 78 files at 14.51.19`, disetujui pengguna untuk naik status `COMPLETED`) | **`PASS`** |

---

## Hasil Pengujian Fase 9 — Dashboard & Reporting (`2026-12-30`)

| ID Uji | Modul | Skenario | Hasil / Bukti | Status |
| --- | :---: | --- | --- | :---: |
| `TC-DASH-9.1-01` | 9.1–9.2 | Konsistensi 100% angka KPI lintas `getDashboardSummary`, `generateReport`, `getPensiunList`/`getMutasiList`/`getKPList`, & jumlah baris tabel pada `Semua Periode`, `PRD-2027-01`, dan `PRD-202611-202702`; `uniqueNipCount`; Opsi 1 background preservation tetap membaca `derived_status` aktual; invalidasi cache via `data_version`; `sla.enabled=false` & `thresholdDays=null` (`OPEN-05-SLA`) | `tests/unit/Test_Fase9_Dashboard_Reporting.mock.test.js` | **`PASS`** |
| `TC-DASH-9.3-01` | 9.3 | Grafik & analisis 6 tim (`BMNP`, `Inspektorat`, `BPK`, `Pusdatin`, `BKPUK`, `Bagian Gaji`), peringkat, tren bulanan, & rendering DOM `Script_Dashboard.html` (termasuk klik segmen drill-down) | `tests/unit/Test_Fase9_Dashboard_Reporting.mock.test.js` | **`PASS`** |
| `TC-DASH-9.4-01` | 9.4 | `App_Router.gs` menerima `periodId` fleksibel (`PRD-ALL`, `Q1`, `S1`, `ALL`, `CUSTOM`) & menolak ilegal; dialog `Rentang Kustom...` batal aman & validasi `Sampai < Dari`; filter drill-down `BMNP — Diunggah` & `Perlu Perbaikan` cocok 100% | `tests/unit/Test_Fase9_Dashboard_Reporting.mock.test.js` | **`PASS`** |
| `TC-RPT-9.5-01` | 9.5 | Export CSV UTF-8 BOM (`\uFEFF`), anti formula injection (`=SUM`), Plain Text NIP (`="1970..."`), quote koma RFC-4180, redaksi RBAC `VERIFIKATOR_BMNP` (tanpa `No. HP`, URL Drive, & catatan tim lain), `TEAM_SUMMARY`, `PRINT_DATA`, & 4 baris `EXPORT` tercatat di `AUDIT_LOG` | `tests/unit/Test_Fase9_Dashboard_Reporting.mock.test.js` | **`PASS`** |
| `TC-SEC-9.0-01` | 9.1–9.5 | Mode Publik (`getPublicDashboardSummary` zero-PII, `generateReport`/`exportFilteredData` ditolak `AUTH_UNAUTHENTICATED`) + audit statis (zero direct GAS I/O di `dashboard/` & `reports/`, zero `.innerHTML`, zero hex di luar `Styles_Theme.html`, seluruh token `var(--...)` valid, zero duplicate HTML `id` di `doGet()`) | `tests/unit/Test_Fase9_Dashboard_Reporting.mock.test.js` & `Test_Styles_Theme_Base.mock.test.js` | **`PASS`** |
| `TC-REG-9.0-01` | 1.1–9.5 | Regresi penuh 77 suite mock lokal + build flatten `dist/` | **`283/283 PASS`** (`0 fail, 0 skipped`, `5.46 s`), flatten **`89` file** (`1 manifest, 45 .gs, 43 .html`) | **`PASS`** |
| `TC-DASH-9.0-LIVE` | 9.1–9.5 | Uji manual browser & Live GAS DEV (1280px/1440px, drill-down UI & `Bersihkan Filter`, unduh CSV/PDF, incognito publik) | Selesai & disetujui pengguna (`089455d`, pushed GitHub & GAS DEV `89` file) | **`PASS`** |

---

## Hasil Pengujian Fase 10 — Notification & Audit (`2026-12-30`)

| ID Uji | Modul | Skenario | Hasil / Bukti | Status |
| --- | :---: | --- | --- | :---: |
| `TC-NTF-10.1-01` | 10.1 | Notifikasi internal: publik ditolak (`AUTH_UNAUTHENTICATED`), anti-duplikasi retry (jendela waktu WIB), isolasi ketat lintas 6 tim verifikator, penyamaran URL Drive mentah, anti-IDOR `markNotificationRead` (`RBAC_FORBIDDEN`), `getNotificationUnreadCount`, & `markAllNotificationsRead` | `tests/unit/Test_Fase10_Notification_Audit.mock.test.js` | **`PASS`** |
| `TC-AUD-10.2-01` | 10.2 | `AUDIT_LOG` append-only (tolak update/soft-delete, tanpa route edit/hapus), RBAC ketat (`VERIFIKATOR_BMNP` & publik ditolak, `TIM_MUKESRA` hanya read, `ADMIN` boleh export CSV), filter kombinasi, sanitasi password/token/URL Drive, diff `Nilai Lama → Nilai Baru`, CSV UTF-8 BOM anti formula injection + tercatat `EXPORT_AUDIT_LOG`, & sinkronisasi `auditHistory` Detail Pegawai 360° | `tests/unit/Test_Fase10_Notification_Audit.mock.test.js` | **`PASS`** |
| `TC-MON-10.3-01` | 10.3 | Pengingat faktual cocok 100% dengan `getDashboardSummary` (`Single Source of Truth`: `Perlu Perbaikan`, `totalRecords`, & 6 tim), `OPEN-05-SLA` nonaktif (`enabled=false`, `thresholdDays=null`), & idempotency `runDailyReminderDigestOptional()` tanpa email keluar | `tests/unit/Test_Fase10_Notification_Audit.mock.test.js` | **`PASS`** |
| `TC-SEC-10.0-01` | 10.1–10.3 | Audit statis & scoping Navbar: zero hex di luar `Styles_Theme.html`, seluruh token `var(--...)` valid, zero `.innerHTML`, zero duplicate HTML `id`, zero direct GAS I/O (`SpreadsheetApp`/`DriveApp`/`CacheService`/`LockService`/`MailApp`/`GmailApp`/`ScriptApp`) di `notifications/` & `audit/`, serta `Period Switcher` tidak tampil di `notifications`/`settings-audit` | `tests/unit/Test_Fase10_Notification_Audit.mock.test.js` & `Test_Styles_Theme_Base.mock.test.js` | **`PASS`** |
| `TC-UIX-10.4-01` | 10.1–10.3 | 7 penyempurnaan UI/UX & audit perbaikan: RBAC `getTeamPerformanceLogs` (dipaksa `OWN_TEAM`), `getVerificationQueue` blokir Verifikator, popover lonceng Navbar + `[hidden]` badge, `Pusat Monitoring Kinerja` tanpa tabel kerja redundan, ikon aksi + `tooltipAlign: 'right'`, pensil sel tim, fullscreen fokus Dashboard tunggal, & fix spesifisitas kolom *sticky* (`th.`/`td.`) | `tests/unit/Test_Fase10_Notification_Audit.mock.test.js` | **`PASS`** |
| `TC-REG-10.0-01` | 1.1–10.3 | Regresi penuh 77 suite mock lokal + build flatten `dist/` | **`289/289 PASS`** (`0 fail, 0 skipped`, `5.59 s`), flatten **`100` file** (`1 manifest, 49 .gs, 50 .html`) | **`PASS`** |
| `TC-NTF-10.0-LIVE` | 10.1–10.3 | Push GAS DEV & uji manual browser live DEV (sticky columns, fullscreen + `Esc`, popover lonceng notifikasi, `Pusat Monitoring Kinerja` `bmnp.verif1`, `Audit Log` `admin.data1`, & incognito) | **`clasp push --force` `100` file `PASS`** (`23.23.25`, commit `942903e`); verifikasi visual browser live DEV menunggu pengecekan pengguna | `NOT RUN` |

---

## Hasil Pengujian Fase 11 — Testing & Deployment (`2026-12-31`)

Dijalankan menggunakan Node.js **`v26.15.1`** dan `tests/integration/_Fase11_Harness.js` (memuat penuh seluruh **`49` file `.gs`** backend tanpa kolisi global).

| ID Uji | Modul | Skenario | Hasil / Bukti | Status |
| --- | :---: | --- | --- | :---: |
| `TC-F11-INT-01` | 11.1 | Bootstrap 17 sheet + 20 dummy users + 342 `ROLE_PERMISSIONS`, validasi skema, & `system.health` (`93` route) | `tests/integration/Test_Fase11_Integration.mock.test.js` (`11.1-E2E-01`) | **`PASS`** |
| `TC-F11-INT-02` | 11.1 | E2E penuh: Import Apr/Sep/Nov 2027 → Deteksi Periode Otomatis → Aktivasi → Verifikasi 6 Tim + Drive privat `PRIVATE`/`NONE` → KPI/Grafik/Drill-Down → Export CSV UTF-8 BOM → Popover Notifikasi → `AUDIT_LOG` → `Pusat Monitoring Kinerja` | `tests/integration/Test_Fase11_Integration.mock.test.js` (`11.1-E2E-02`) | **`PASS`** |
| `TC-F11-AUTH-01` | 11.2 | Login 9 role tanpa kebocoran `password_hash`/`salt`, tolak `bmnp.nonaktif` (`AUTH_USER_INACTIVE`), isolasi `Verifikasi Dokumen` vs `Pusat Monitoring Kinerja` + anti-IDOR, cross-team `RBAC_COLUMN_FORBIDDEN`, privilege escalation `RBAC_FORBIDDEN`, Mode Publik zero-PII deep scan, & redaksi CSV/`PRINT_DATA` Verifikator | `tests/integration/Test_Fase11_Auth_RBAC.mock.test.js` (`4/4`) | **`PASS`** |
| `TC-F11-IMP-01` | 11.3 | Import 32+31 kolom prioritas `OPEN-04` + leading-zero NIP/HP/LKSDM, UI pencarian kolom, Plain Text `@` `April`/`September`/`November` + `repairPeriodLabels`, re-import 0% *data loss*, tolak replay & file invalid, & `getDatabaseHealthReport()` (`healthy: true`, `securityIssueCount: 0`) | `tests/integration/Test_Fase11_Import_DB.mock.test.js` (`4/4`) | **`PASS`** |
| `TC-F11-VER-01` | 11.4 | 4 `Status Berkas Tim` + Opsi 1 pointer latar belakang, tolak `.exe`/`> 10 MB`, `replaceDocument` soft-archive, `FINAL`/reopen wajib alasan, audit ikon pensil & tooltip kanan, `Periode Rekonsiliasi` (auto-detect, `Edit Rentang`, `CUSTOM` lintas tahun, `uniqueEmployees.totalUniqueNip = 1`, `PERIOD_CLOSED`, `reopenPeriod`, & *Carry Forward* idempoten) | `tests/integration/Test_Fase11_Verification_Period.mock.test.js` (`4/4`) | **`PASS`** |
| `TC-F11-PERF-01` | 11.5 | Skala `12.000` pegawai + `1.000` pensiun + `6.000` verifikasi (`1.51 s` mock), payload paginasi ramping, `CacheService` hit + invalidasi `data_version`, `LockService` busy/graceful fail + `VERSION_CONFLICT` + hardening lock `Notification_Trigger.gs`, & audit layout (`1280px`/`1440px`, Fullscreen + `Esc`, Navbar 1 baris, `Bersihkan Filter`, sticky geometry bebas overlap, zero hex luar theme, zero `.innerHTML`, zero duplikat HTML `id`) | `tests/integration/Test_Fase11_Perf_Concurrency_UI.mock.test.js` (`3/3`) | **`PASS`** |
| `TC-F11-REG-01` | 1.1–11.5 | Regresi penuh seluruh suite `tests/unit/*.test.js` + `tests/integration/*.test.js` + flatten build `dist/` | **`306/306 PASS`** (`0 fail, 0 skipped`, `5.52 s`), flatten **`100` file** (`1 manifest, 49 .gs, 50 .html`) | **`PASS`** |
| `TC-F11-UAT-01` | 11.6 | Pelaksanaan UAT operasional 4 grup peran di browser DEV (`1280px`/`1440px` + Incognito) | Dokumen siap pakai di [UAT_CHECKLIST.md](UAT_CHECKLIST.md) | `NOT RUN` |
| `TC-F11-PROD-01` | 11.7 | *Deployment* **PRODUCTION**, backup awal, & smoke test PROD | Runbook siap di [DEPLOYMENT_PRODUCTION.md](DEPLOYMENT_PRODUCTION.md); menunggu persetujuan eksplisit & `OPEN-03-PROD` | `BLOCKED` |

---

## Log Pengujian — Perbaikan `Verifikasi Dokumen` Data Real & Penyederhanaan Sidebar (`2026-12-31`)

| ID Uji | Skenario | Hasil / Bukti | Status |
| --- | --- | --- | :---: |
| `TC-FIX-01` | `admin.data1` & `mukesra.koord` membuka `getVerificationQueue`: 0 baris dummy saat DB kosong; data real Spreadsheet muncul saat ada data; filter `PERLU_PERBAIKAN` + `forceRefresh`; approve/verify (`VERIFY_UPDATE`) & minta revisi (`REQUEST_REVISION` + Opsi 1) tercatat di `AUDIT_LOG` & memicu notifikasi tim | `tests/integration/Test_Fase11_Fixes_Verif_Sidebar.mock.test.js` (`FIX-1A`, `FIX-1B`) | **`PASS`** |
| `TC-FIX-02` | Sidebar seluruh role tanpa `Riwayat Import Log` (`import-log`); route lama redirect ke `import` (`tab: 'history'`); deep-link notifikasi import diperbarui; `getImportHistory` & `IMPORT_LOG` utuh | `Test_Fase11_Fixes_Verif_Sidebar.mock.test.js` (`FIX-2 & FIX-3`), `Test_UI_Navigation_Layout.mock.test.js`, `Test_Fase6_UI_Nav_AutoHeader_Realtime.mock.test.js` | **`PASS`** |
| `TC-FIX-03` | Sidebar & `allowedMenus` seluruh 9 role tanpa `Referensi Status` (`settings-status`); `STATUS_REFERENCE` & enum status backend tetap utuh | `Test_Fase11_Fixes_Verif_Sidebar.mock.test.js`, `Test_RBAC.mock.test.js` (`15` menu katalog) | **`PASS`** |
| `TC-FIX-04` | Regresi: `bmnp.verif1` tetap diarahkan ke `Pusat Monitoring Kinerja` (ditolak `getVerificationQueue` `RBAC_FORBIDDEN`), `DOCUMENTS:UPLOAD` tetap *least-privilege* (`Test_RBAC_Guard` utuh), & mode publik `AUTH_UNAUTHENTICATED` zero-PII | `Test_Fase11_Fixes_Verif_Sidebar.mock.test.js` (`FIX-4`), `Test_RBAC_Guard.mock.test.js` | **`PASS`** |
| `TC-FIX-REG` | Regresi penuh lokal seluruh suite unit + integrasi + flatten `dist/` | **`310/310 PASS`** (`0 fail, 0 skipped`), flatten **`100` file** (`1 manifest, 49 .gs, 50 .html`) | **`PASS`** |
| `TC-FIX-LIVE` | Uji manual browser DEV pasca-push (`admin.data1`, `mukesra.koord`, `bmnp.verif1`, Incognito) | Menunggu persetujuan `clasp push` ke DEV | `NOT RUN` |

---

## Log Pengujian — Penutupan Kebocoran Route/Sesi, RAM Store, & Akselerasi Database (`2026-12-31`)

| ID Uji | Skenario | Hasil / Bukti | Status |
| --- | --- | --- | :---: |
| `TC-RL-01..03` | Penguncian eksklusif `team-monitoring`/`getActivityMonitoring`/`getTeamPerformanceLogs` untuk `VERIFIKATOR_*` (`RBAC_FORBIDDEN` bagi non-verifikator), guard `AND` `customRoutes.canAccess`, reset state/DOM/URL saat logout/ganti akun, & penolakan respons async usang via `sessionEpoch` (`SESSION_SUPERSEDED`) | `tests/integration/Test_Fase11_RouteLeak_Cache_Perf.mock.test.js` (`RL-1`–`RL-3`) | **`PASS`** |
| `TC-PF-01..02` | RAM Store `window.MukesraStore` (Smart Dataset `<= 2.500` baris, drill-down lokal `0` RPC), 1-RPC `getWorkspaceBootstrap`, Sheets API v4 `batchGet` fallback, & serialisasi cache 2D gzip/Base64 terikat `data_version` | `tests/integration/Test_Fase11_RouteLeak_Cache_Perf.mock.test.js` (`PF-1`–`PF-2`) | **`PASS`** |
| `TC-RL-REG` | Regresi penuh lokal seluruh suite unit + integrasi + flatten `dist/` | **`319/319 PASS`** (`0 fail, 0 skipped`), flatten **`101` file** (`1 manifest, 49 .gs, 51 .html`) | **`PASS`** |

---

## Log Pengujian — Import Upsert Terpadu, RBAC Eksklusif Admin, Hard-Delete Nominasi, & Panduan Operasional (`2026-12-31`)

| ID Uji | Skenario | Hasil / Bukti | Status |
| --- | --- | --- | :---: |
| `TC-IH-01..05` | RBAC eksklusif `SUPER_ADMIN`/`ADMIN` (`369` aturan kanonik, `TIM_MUKESRA` read-only Master & tolak Import), hard-delete terisolasi `deletePensiun`/`deleteMutasi`/`deleteKP` (tolak `FINAL`/periode terkunci, alasan wajib ≥ 5 karakter, pindah Drive ke Trash, `AUDIT_LOG`), alur tunggal Upsert Non-Destructive (`USE_INCOMING`) + checkbox `Hanya perbarui data NIP yang sudah ada` (`NOT_FOUND_IN_DB`/`SKIP` & partial update), Revisi TMT Pensiun (+ rollback) vs Transaksi Baru Mutasi/KP, badge `Input/Edit Manual`, Radio Button error (`VALID_ONLY`/`BYPASS_ERROR`), & diff per-record `AUDIT_LOG` | `tests/unit/Test_Import_Hardening_And_Delete_Nominasi.mock.test.js` (`IH-1`–`IH-5`, `5/5 PASS`) + pembaruan 8 suite unit RBAC/Import/Master/UI | **`PASS`** |
| `TC-IH-REG` | Regresi penuh lokal seluruh suite unit + integrasi + flatten `dist/` | **`324/324 PASS`** (`0 fail, 0 skipped`, `77` suite), flatten **`101` file** (`1 manifest, 49 .gs, 51 .html`) | **`PASS`** |
| `TC-IH-LIVE` | Uji manual browser DEV pasca-push & pelaksanaan dataset uji lokal di `Contoh dokumen Pensiun/testing_import/` | Menunggu persetujuan `clasp push` ke DEV | `NOT RUN` |
