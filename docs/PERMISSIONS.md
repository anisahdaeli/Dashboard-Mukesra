# PERMISSIONS — Autentikasi & Matriks Hak Akses (RBAC)

| Informasi Dokumen | Keterangan |
| --- | --- |
| **Versi Dokumen** | `0.2.0-docs` (Fase 0 — Diperbarui sesuai Konfirmasi `OPEN-03`, `OPEN-05`, `OPEN-06`) |
| **Tanggal Pembaruan** | 31 Desember 2026 |
| **Status** | `ACCEPTED` untuk pengembangan (`OPEN-06-IMPORT` selesai; tersisa `OPEN-03-PROD`) |
| **Pemilik Dokumen** | Agent 02 (Authentication) & Agent 03 (Authorization/RBAC) |

---

## 1. Pemisahan Tanggung Jawab Keamanan

- **Agent 02 (`Auth_*.gs`)**: Menentukan **siapa** pengguna (autentikasi kredensial, validasi status aktif, pengelolaan token sesi).
- **Agent 03 (`RBAC_*.gs`)**: Menentukan **apa yang boleh dilakukan** pengguna (menu, halaman, aksi API, batas ruang lingkup data, dan pembatasan kolom).

> **Prinsip Utama**: Menyembunyikan tombol/menu di frontend hanya untuk kenyamanan UI. **Seluruh pemeriksaan hak akses wajib dieksekusi di backend (`RBAC_Guard.gs`)** pada setiap permintaan API.

---

## 2. Mekanisme Autentikasi

### 2.1 Autentikasi Pengembangan & Pengujian (`OPEN-03` / `ADR-011` — `ACCEPTED Provisional Dev`)
Agar pengembangan seluruh modul dapat berjalan tanpa menunggu konfigurasi SSO produksi BRIN, proyek menggunakan **sheet `USERS` di Google Sheets sebagai master pengguna**.

- **Struktur Logis** sesuai arahan pengguna: `username | nama | role | password | status`.
- **Implementasi Aman di Sheet `USERS`**:
  - `user_id`, `username` (unik, lowercase), `nama`, `email` (opsional), `role_code`, `team_code`, `password_hash`, `password_salt`, `status` (`AKTIF` | `NONAKTIF`), `last_login_at`, metadata audit & `version`.
  - **Aturan Keamanan Mutlak**: Password **tidak pernah disimpan dalam bentuk teks biasa (*plaintext*)** di Google Sheets maupun di kode frontend. Backend GAS (`Auth_Identity.gs`) menyimpan **`password_hash = SHA-256(password_salt + password)`** menggunakan `Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, ...)`.
- **Alur Login & Sesi**:
  1. Pengguna memasukkan `username` dan `password` pada `Page_Login.html`.
  2. Backend (`Auth_Service.gs`) mencari `username` di `USERS`.
     - Tidak ditemukan → tolak (`AUTH_INVALID_CREDENTIALS`).
     - `status != 'AKTIF'` → tolak (`AUTH_USER_INACTIVE`).
     - Hash password tidak cocok → tolak (`AUTH_INVALID_CREDENTIALS`).
  3. Jika valid, `Auth_Session.gs` membuat token sesi acak (`Utilities.getUuid()`) dan menyimpannya di `CacheService.getScriptCache()` dengan masa kedaluwarsa terukur (misal 6 jam, diperpanjang saat aktivitas valid).
  4. Frontend menyimpan `sessionToken` di `localStorage` (fallback `sessionStorage`/memori jika `localStorage` diblokir) dengan sinkronisasi login/logout lintas tab melalui event `storage`, mengirimkannya pada setiap `requestEnvelope`, dan dapat memanggil `logoutUser()` untuk mencabut token. *(Diperbarui 24 Des 2026 atas persetujuan pengguna — Opsi B agar buka URL di tab baru tetap menjaga sesi login selama token belum kedaluwarsa/logout.)*
  5. Event login/gagal login dicatat di `AUDIT_LOG` (tanpa pernah mencatat password!).

### 2.2 Transisi ke Produksi (`OPEN-03-PROD` — `NEEDS CONFIRMATION`)
Logika identifikasi diisolasi di `Auth_Identity.gs`. Sebelum **Deployment Production (Fase 11 Modul 11.7)**, kebijakan apakah produksi tetap memakai akun terdaftar atau beralih ke SSO Google Workspace `@brin.go.id` (`Session.getActiveUser().getEmail()`) wajib dikonfirmasi kepada pihak TI BRIN.

---

## 3. Spesifikasi 20 Akun Pengguna Dummy (Untuk Pengembangan & Pengujian)

Data berikut **100% dummy sintetis** untuk di-seed pada sheet `USERS` di environment **Development & Testing** (tidak mengandung data pegawai asli BRIN). Password awal pengujian disimpan dalam konfigurasi seeding privat/lokal (tidak di-commit ke repository publik sebagai kredensial produksi).

| No | `user_id` | `username` | Nama Dummy | `role_code` | `team_code` | `status` | Catatan Uji |
| :---: | --- | --- | --- | --- | --- | :---: | --- |
| 1 | `USR-001` | `superadmin.dev` | Super Admin Demo | `SUPER_ADMIN` | — | `AKTIF` | Akses penuh sistem |
| 2 | `USR-002` | `admin.data1` | Admin Data Satu | `ADMIN` | — | `AKTIF` | Kelola master, import, user, reopen |
| 3 | `USR-003` | `admin.data2` | Admin Data Dua | `ADMIN` | — | `AKTIF` | Uji konkurensi admin |
| 4 | `USR-004` | `mukesra.koord` | Koordinator Mukesra | `TIM_MUKESRA` | — | `AKTIF` | Finalisasi, monitoring, mutasi |
| 5 | `USR-005` | `mukesra.staf1` | Staf Mukesra Satu | `TIM_MUKESRA` | — | `AKTIF` | Input manual & verifikasi kelengkapan |
| 6 | `USR-006` | `mukesra.staf2` | Staf Mukesra Dua | `TIM_MUKESRA` | — | `AKTIF` | Uji multi-user Mukesra |
| 7 | `USR-007` | `bmnp.verif1` | Verifikator BMNP Satu | `VERIFIKATOR_BMNP` | `BMNP` | `AKTIF` | Uji edit kolom BMNP saja |
| 8 | `USR-008` | `bmnp.verif2` | Verifikator BMNP Dua | `VERIFIKATOR_BMNP` | `BMNP` | `AKTIF` | Uji konkurensi sesama BMNP |
| 9 | `USR-009` | `bmnp.nonaktif` | Verifikator BMNP Nonaktif | `VERIFIKATOR_BMNP` | `BMNP` | `NONAKTIF` | **Uji penolakan user nonaktif** |
| 10 | `USR-010` | `inspektorat.verif1` | Verifikator Inspektorat Satu | `VERIFIKATOR_INSPEKTORAT` | `INSPEKTORAT` | `AKTIF` | Uji edit kolom Inspektorat |
| 11 | `USR-011` | `inspektorat.verif2` | Verifikator Inspektorat Dua | `VERIFIKATOR_INSPEKTORAT` | `INSPEKTORAT` | `AKTIF` | Uji multi-user Inspektorat |
| 12 | `USR-012` | `inspektorat.verif3` | Verifikator Inspektorat Tiga | `VERIFIKATOR_INSPEKTORAT` | `INSPEKTORAT` | `AKTIF` | Uji beban tim Inspektorat |
| 13 | `USR-013` | `bpk.verif1` | Verifikator BPK Satu | `VERIFIKATOR_BPK` | `BPK` | `AKTIF` | Uji edit kolom BPK |
| 14 | `USR-014` | `bpk.verif2` | Verifikator BPK Dua | `VERIFIKATOR_BPK` | `BPK` | `AKTIF` | Uji multi-user BPK |
| 15 | `USR-015` | `pusdatin.verif1` | Verifikator Pusdatin Satu | `VERIFIKATOR_PUSDATIN` | `PUSDATIN` | `AKTIF` | Uji edit kolom Pusdatin |
| 16 | `USR-016` | `pusdatin.verif2` | Verifikator Pusdatin Dua | `VERIFIKATOR_PUSDATIN` | `PUSDATIN` | `AKTIF` | Uji multi-user Pusdatin |
| 17 | `USR-017` | `bkpuk.verif1` | Verifikator BKPUK Satu | `VERIFIKATOR_BKPUK` | `BKPUK` | `AKTIF` | Uji edit kolom BKPUK |
| 18 | `USR-018` | `bkpuk.verif2` | Verifikator BKPUK Dua | `VERIFIKATOR_BKPUK` | `BKPUK` | `AKTIF` | Uji multi-user BKPUK |
| 19 | `USR-019` | `gaji.verif1` | Verifikator Gaji Satu | `VERIFIKATOR_GAJI` | `BAGIAN_GAJI` | `AKTIF` | Uji edit kolom Bagian Gaji |
| 20 | `USR-020` | `gaji.verif2` | Verifikator Gaji Dua | `VERIFIKATOR_GAJI` | `BAGIAN_GAJI` | `AKTIF` | Uji multi-user Bagian Gaji |

---

## 4. Daftar 9 Role Resmi

| No | Kode Role | Nama Role | Tanggung Jawab Utama |
| --- | --- | --- | --- |
| 1 | `SUPER_ADMIN` | Super Admin | Mengelola keseluruhan sistem, konfigurasi, pengguna, role, periode, reopen, audit log |
| 2 | `ADMIN` | Admin | Mengelola master data, import/rekonsiliasi Excel, pengguna (non-Super Admin), reopen |
| 3 | `TIM_MUKESRA` | Tim Mukesra | Monitoring, verifikasi dokumen/kelengkapan, finalisasi, kelola periode, laporan (*read-only* pada Master Data, tanpa akses Import) |
| 4 | `VERIFIKATOR_BMNP` | Verifikator BMNP | Verifikasi Surat Bebas BMN |
| 5 | `VERIFIKATOR_INSPEKTORAT` | Verifikator Inspektorat | Verifikasi Surat Bebas Temuan |
| 6 | `VERIFIKATOR_BPK` | Verifikator BPK | Verifikasi Surat Bebas TGR |
| 7 | `VERIFIKATOR_PUSDATIN` | Verifikator Pusdatin | Verifikasi Surat Bebas Laptop Sewa |
| 8 | `VERIFIKATOR_BKPUK` | Verifikator BKPUK | Verifikasi Surat Bebas Sewa Kendaraan |
| 9 | `VERIFIKATOR_GAJI` | Verifikator Bagian Gaji | Verifikasi SKPP |

---

## 5. Matriks Hak Akses Fitur (Diperbarui sesuai `OPEN-05` & `OPEN-06`)

Legenda: ✅ Diizinkan | ❌ Tidak Diizinkan | ⚠️ Sesuai Batasan Role/Tim | `OPEN` Menunggu Konfirmasi

| Fitur / Aksi | `SUPER_ADMIN` | `ADMIN` | `TIM_MUKESRA` | `VERIFIKATOR_*` (6 Tim) |
| --- | :---: | :---: | :---: | :---: |
| Melihat Dashboard Utama | ✅ | ✅ | ✅ | ✅ |
| Melihat Master Data (Pensiun/Mutasi/KP) | ✅ | ✅ | ✅ | ✅ *(Read-Only penuh lintas kolom)* |
| Input Manual Pensiun / Mutasi / KP | ✅ | ✅ | ❌ | ❌ |
| Edit Master Data (Identitas/Admin) | ✅ | ✅ | ❌ | ❌ |
| Hapus Nominasi Master (Pensiun/Mutasi/KP — Hard-Delete Terisolasi) | ✅ | ✅ *(tolak `FINAL`/periode terkunci, wajib alasan)* | ❌ | ❌ |
| **Import Excel Mutasi** | ✅ | ✅ | ❌ | ❌ |
| **Import Excel Pensiun / Umum** | ✅ | ✅ | ❌ | ❌ |
| **Verifikasi Dokumen (Checkbox/Metode/Bukti)** | ⚠️ Sesuai role | ⚠️ Sesuai role *(non-tim)* | ⚠️ Sesuai role *(SK & cek kelengkapan)* | ✅ *(hanya sel tim sendiri)* |
| Upload/Link Dokumen Verifikasi | ⚠️ Sesuai role | ❌ | ❌ | ✅ *(hanya sel tim sendiri)* |
| Upload/Link SK Mutasi / SK KP | ✅ | ✅ | ✅ | ❌ |
| Finalisasi Record | ✅ | ❌ | ✅ | ❌ |
| **Reopen Record Final & Periode Tertutup** | ✅ | ✅ *(wajib alasan)* | ❌ *(hanya mengajukan)* | ❌ |
| **Kelola Pengguna (`USERS`)** | ✅ | ✅ *(kecuali akun `SUPER_ADMIN`)* | ❌ | ❌ |
| Kelola Periode (Buat/Aktifkan/Tutup/Carry Forward) | ✅ | ✅ *(sesuai tugas)* | ✅ | ❌ |
| **Export Laporan** | ✅ | ✅ | ✅ | ✅ *(Read-Only export)* |
| Melihat Audit Log | ✅ | ✅ *(monitor perubahan)* | ✅ | ❌ |
| Mengubah Konfigurasi Sistem & Role Master | ✅ | ❌ | ❌ | ❌ |

> **Penjelasan Hak Akses Verifikator (`OPEN-06` — `ACCEPTED`)**: Verifikator dapat **melihat** seluruh data pegawai dan status verifikasi tim lain serta **mengekspor** laporan (*read-only*). Pembatasan berlaku ketat pada **aksi ubah (*edit*)**: mereka tidak dapat mengubah data master maupun kolom verifikasi tim lain.
>
> **Matriks Kanonik Backend (`RBAC_Permissions.gs`, diperbarui 31 Des 2026)**: Berjumlah **`369` baris (`9 role × 41 operasi`)** dengan penambahan `RBAC_ACTIONS.DELETE` pada `MASTER_PENSIUN`, `MASTER_MUTASI`, dan `MASTER_KP`. `OPEN-06-IMPORT` resmi dikunci eksklusif untuk **`ADMIN` & `SUPER_ADMIN`** (`TIM_MUKESRA` *read-only* pada seluruh Master Data dan tidak mengakses `Import & Rekonsiliasi`).

---

## 6. Pembatasan Akses Tingkat Kolom (*Column-Level Security*)

Contoh ketika **`VERIFIKATOR_BMNP`** login dan membuka record Pensiun/Mutasi/KP:

| Kelompok Kolom | Hak Akses | Kondisi Tambahan |
| --- | :---: | --- |
| Identitas & Administrasi (`No`, `NIP`, `Nama`, `No HP`, `TMT`, `Instansi Asal`, `Unit Kerja`, `LKSDM`, `No SK`, dll.) | **Read-Only (Boleh Dilihat)** | Tidak dapat diedit |
| **3 Kolom BMNP** (`Checkbox Status`, `Pemenuhan Dokumen`, `Link/Upload` + `needs_revision` & `Catatan BMNP`) | **Editable** | Hanya jika `period_status` ∈ {`AKTIF`, `DIBUKA_KEMBALI`} **dan** `record_status != FINAL` |
| **15 Kolom 5 Tim Lain** (Inspektorat, BPK, Pusdatin, BKPUK, Bagian Gaji) | **Read-Only (Boleh Dilihat)** | Ditolak backend (`RBAC_COLUMN_FORBIDDEN`) jika dicoba ubah |
| Kolom `Keterangan` umum Mukesra | **Read-Only (Boleh Dilihat)** | Hanya dapat diubah oleh `TIM_MUKESRA` / `ADMIN` / `SUPER_ADMIN` |

Aturan identik berlaku untuk kelima tim verifikator lainnya sesuai `team_code` masing-masing.

---

## 7. Validasi Wajib di `RBAC_Guard.gs`

Setiap panggilan API terproteksi wajib melewati 6 pemeriksaan berurutan:

1. **Token sesi valid** (`AUTH_UNAUTHENTICATED` / `AUTH_SESSION_EXPIRED`).
2. **User terdaftar & `status === 'AKTIF'`** (`AUTH_USER_INACTIVE`).
3. **Role diizinkan untuk `action` & `resource`** (`RBAC_FORBIDDEN`).
4. **Status periode mengizinkan mutasi** (`PERIOD_CLOSED` jika `DRAFT`/`DITUTUP`/`ARSIP`, kecuali aksi `REOPEN` periode oleh `ADMIN`/`SUPER_ADMIN`).
5. **Status record tidak terkunci** (`RECORD_FINALIZED_LOCKED` jika `record_status === 'FINAL'`, kecuali aksi `REOPEN` oleh `ADMIN`/`SUPER_ADMIN`).
6. **Field/kolom yang dikirim termasuk dalam *whitelist* role & `team_code`** (`RBAC_COLUMN_FORBIDDEN`).

*(Pengaman tambahan: pada endpoint manajemen pengguna, `ADMIN` dilarang mengubah/menonaktifkan akun dengan `role_code === 'SUPER_ADMIN'`.)*

---

## 8. Keamanan Dokumen Google Drive (`OPEN-07` — `ACCEPTED`)

- Penyimpanan: akun Google Drive (`MUKESRA_DOCUMENTS/`), izin **`Restricted` (non-publik)** — dilarang `ANYONE_WITH_LINK` / `ANYONE`.
- Format yang diizinkan: **`PDF, JPG, JPEG, PNG`**.
- Ukuran maksimal: **`10 MB` per file** (`10.485.760` byte).
- Penggantian dokumen: **`Soft archive`** (dokumen lama tidak langsung dihapus; disimpan riwayatnya di `DOCUMENT_RECORDS` dengan `is_current = false`).
