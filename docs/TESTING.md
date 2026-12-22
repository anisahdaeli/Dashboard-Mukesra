# TESTING — Strategi, Skenario, & Log Pengujian

| Informasi Dokumen | Keterangan |
| --- | --- |
| **Versi Dokumen** | `0.2.0-docs` (Fase 0 — Diperbarui sesuai Konfirmasi `OPEN-01`, `OPEN-03`, `OPEN-04`, `OPEN-05`, `OPEN-06`, `OPEN-07`) |
| **Tanggal Penyusunan** | 22 Desember 2026 |
| **Pemilik Dokumen** | Agent 15 — Quality Assurance & Testing |
| **Status Pengujian Aplikasi** | Modul `1.1` (`4/4 PASS`); Modul `1.2` (`3/3 PASS` statis/build, `2 NOT_TESTED` runtime/live GAS); modul lainnya `NOT_TESTED` |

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
| `TC-CORE-1.2-04` | Unit test runtime JS mock untuk `Code.gs` | Belum dijalankan karena `node` / `deno` / `bun` tidak tersedia pada lingkungan lokal | `NOT_TESTED` |
| `TC-CORE-1.2-05` | Smoke test live Web App Google Apps Script (`doGet()` / `include()` / `healthCheck()`) | Belum dijalankan karena proyek lokal belum dihubungkan ke `scriptId` GAS nyata melalui `.clasp.json` | `NOT_TESTED` |
