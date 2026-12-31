# DECISIONS — Architecture Decision Log (ADR)

| Informasi Dokumen | Keterangan |
| --- | --- |
| **Versi Dokumen** | `0.2.0-docs` (Fase 0 — Dikonfirmasi & Diperbarui) |
| **Tanggal Pembaruan** | 22 Desember 2026 |
| **Pemilik Dokumen** | Agent 00 — Project Orchestrator & System Architect |

Dokumen ini mencatat seluruh keputusan arsitektur (*Architecture Decision Records* / ADR), keputusan bisnis Fase 0 yang **telah disetujui**, serta daftar keputusan yang **masih terbuka (`OPEN / NEEDS CONFIRMATION`)** agar setiap sesi pengembangan AI maupun pengembang manusia mengambil keputusan yang konsisten.

---

## 1. Decision Change Policy

Setiap perubahan terhadap keputusan arsitektur yang telah berstatus `ACCEPTED` wajib mencatat:
1. Keputusan sebelumnya.
2. Keputusan baru.
3. Alasan perubahan.
4. Dampak terhadap modul, database, kontrak API, dan pengujian lain.
5. Pihak yang menyetujui.
6. Tanggal perubahan (serta diperbarui di `CHANGELOG.md`).

Legenda Status ADR: `PROPOSED` | `ACCEPTED` | `ACCEPTED (Provisional Dev)` | `SUPERSEDED` | `DEPRECATED`.

---

## 2. Architecture Decision Records (ADR)

### ADR-001 — Backend Technology
- **Status**: `ACCEPTED` (22 Des 2026)
- **Konteks**: Sistem membutuhkan backend ringan yang terintegrasi langsung dengan ekosistem Google yang sudah digunakan tim tanpa tambahan biaya lisensi atau infrastruktur server berbayar.
- **Keputusan**: Menggunakan **Google Apps Script (GAS)** sebagai runtime backend dan HTML Service untuk menyajikan web app.
- **Alasan**: Tanpa biaya tambahan, integrasi native dengan Google Sheets/Drive/Workspace, mudah dipelihara oleh tim internal.
- **Konsekuensi**: Wajib memperhatikan batas eksekusi (6 menit), kuota harian Google, serta menerapkan optimasi batch dan caching.

### ADR-002 — Primary Database
- **Status**: `ACCEPTED` (22 Des 2026)
- **Konteks**: Sumber data awal berupa workbook Excel (`DATA NOMINATIF TAHUN 2027.xlsx`) dan perlu diubah menjadi database terstruktur yang tidak diedit langsung oleh pengguna umum.
- **Keputusan**: Menggunakan **Google Sheets (`DB_MUKESRA`)** dengan skema **17 sheet ternormalisasi** yang hanya boleh diakses melalui `DB_Repository.gs`.
- **Alasan**: Gratis, transparan untuk keperluan audit/backup darurat oleh admin, serta memadai untuk skala ribuan baris pegawai per tahun bila menggunakan operasi batch.
- **Konsekuensi**: Tidak boleh ada penulisan langsung ke sheet di luar lapisan Repository. Skrip migrasi (`DB_Migration.gs`) disiapkan untuk evolusi skema masa depan.

### ADR-003 — Employee & Process Identifier
- **Status**: `ACCEPTED` (22 Des 2026)
- **Konteks**: Satu pegawai (dengan NIP yang sama) dapat mengalami lebih dari satu proses administrasi lintas waktu atau muncul di beberapa periode pemantauan. Pada spreadsheet lama, kolom `No` sering bergeser saat diurutkan.
- **Keputusan**:
  1. Menggunakan **`nip`** (disimpan mutlak sebagai **teks/string 18 digit**) sebagai kunci pencocokan identitas pegawai antar-sumber data.
  2. Menggunakan **`record_id`** unik (contoh: `PSN-202701-0001`, `MUT-202701-0001`, `KP-202701-0001`) sebagai *primary key* setiap transaksi proses administrasi.
  3. **Melarang keras** penggunaan kolom `No` urut tampilan sebagai *primary key*.
- **Alasan**: Mencegah kerusakan digit NIP (notasi ilmiah) dan mencegah data pegawai yang memiliki lebih dari satu proses saling menimpa.
- **Konsekuensi**: Seluruh fungsi import, form, dan repository wajib melakukan sanitasi NIP ke string teks (`@` Plain Text di Sheets).

### ADR-004 — Period Management & Historical Isolation
- **Status**: `ACCEPTED` (22 Des 2026)
- **Konteks**: Kebutuhan utama mentor adalah dapat meninjau kembali data bulan-bulan dan tahun-tahun sebelumnya tanpa tertimpa data baru.
- **Keputusan**:
  1. Menggunakan **periode bulanan (`period_id` format `PRD-YYYY-MM`)** berdasarkan **Bulan TMT** (`OPEN-05`) sebagai basis penyimpanan utama.
  2. Triwulan, semester, dan tahunan dihasilkan melalui agregasi analitik lintas `period_id`.
  3. Menyediakan mekanisme *Carry Forward* selektif untuk proses yang belum selesai (`record_status != FINAL`) dan penyimpanan *snapshot* di `PERIOD_SNAPSHOTS`.
- **Alasan**: Menjamin data historis bersifat *immutable* setelah periode ditutup/diarsipkan.
- **Konsekuensi**: Laporan lintas periode wajib membedakan 3 metrik: *Posisi Akhir Periode*, *Pegawai Unik*, dan *Aktivitas Verifikasi*.

### ADR-005 — Unified Verification Engine (Excel Checkbox Model)
- **Status**: `ACCEPTED` (22 Des 2026 — diperbarui sesuai `OPEN-01`)
- **Konteks**: Proses Pensiun, Mutasi, dan KP menggunakan struktur verifikasi 6 tim yang serupa. Pengguna menyetujui mempertahankan pola input akrab seperti Excel.
- **Keputusan**: Menggunakan **satu Verification Engine terpadu** pada tabel terpisah `VERIFICATION_RECORDS` dan `DOCUMENT_RECORDS` yang direlasikan via `record_id`, dengan **model input Checkbox (`TRUE`/`FALSE`) + dropdown metode pemenuhan (`LINK | UNGGAH | SIMPEG`) + bukti dokumen/link + flag `needs_revision` & `verification_notes`**.
- **Alasan**: (1) Mudah diadopsi verifikator karena menyerupai Excel eksisting; (2) Memudahkan penambahan tim/dokumen baru cukup lewat konfigurasi `DOCUMENT_TYPES`; (3) Melindungi hasil verifikasi dari penghapusan saat import ulang master data.
- **Konsekuensi**: Backend wajib menegakkan aturan validasi konsistensi (`is_checked = TRUE` wajib memiliki `fulfillment_method` valid dan bukti terlampir; `needs_revision = TRUE` wajib memiliki catatan).

### ADR-006 — Centralized Design System
- **Status**: `ACCEPTED` (22 Des 2026)
- **Konteks**: Aplikasi memiliki banyak halaman dan komponen UI yang berisiko tidak konsisten bila warna ditulis ulang di banyak file.
- **Keputusan**: Mengelola seluruh variabel warna, tipografi, radius, lebar sidebar, dan token desain dalam **satu file `Styles_Theme.html`**.
- **Alasan**: Perubahan tema di masa depan cukup dilakukan pada satu file tanpa menyentuh puluhan komponen.
- **Konsekuensi**: Dilarang *hardcode* kode warna hex di luar `Styles_Theme.html`.

### ADR-007 — Backend-Enforced RBAC & Column-Level Security
- **Status**: `ACCEPTED` (22 Des 2026 — diperbarui sesuai `OPEN-05` & `OPEN-06`)
- **Konteks**: Verifikator hanya boleh mengubah kolom dokumen timnya sendiri, namun tetap dapat melihat seluruh kolom data pegawai dan status tim lain serta mengekspor laporan (*read-only*).
- **Keputusan**: Menerapkan **Role-Based Access Control (RBAC)** dengan 9 role dan pembatasan akses tingkat kolom yang **wajib divalidasi di backend (`RBAC_Guard.gs`)** pada setiap request.
- **Alasan**: Memenuhi prinsip *Least Privilege* dan menjaga integritas data antar-tim.
- **Konsekuensi**: Setiap API mutasi wajib menerima `sessionToken` valid dan memeriksa role, status aktif user, status periode, status kunci record, serta daftar *allowed fields*.

### ADR-008 — Restricted Google Drive Document Storage & Soft Archive
- **Status**: `ACCEPTED` (22 Des 2026 — diperbarui sesuai `OPEN-07`)
- **Konteks**: Dokumen pendukung (Surat Bebas BMN, Temuan, TGR, SKPP, SK Mutasi, dll.) bersifat sensitif dan riwayat administrasi harus terjaga saat dokumen diganti.
- **Keputusan**: Menyimpan file pada akun Google Drive dengan struktur folder `MUKESRA_DOCUMENTS/{YYYY}/{MM_BULAN}/{PENSIUN|MUTASI|KP}/`, format **`PDF, JPG, JPEG, PNG`**, ukuran maksimum **`10 MB` per file**, izin **`Restricted` (non-publik)**, dan kebijakan **`Soft archive`** (dokumen lama tidak dihapus langsung, ditandai `is_current = false` dan ditautkan ke `replaced_by_doc_id`).
- **Alasan**: Mencegah kebocoran dokumen pribadi melalui link publik (`ANYONE_WITH_LINK`) dan menjaga jejak histori administrasi.
- **Konsekuensi**: Akses akhir produksi tetap harus selaras dengan kebijakan retensi dan keamanan data instansi BRIN (`OPEN-03-PROD`).

### ADR-009 — Concurrency Control, Batch I/O, & Auditability
- **Status**: `ACCEPTED` (22 Des 2026)
- **Konteks**: Multi-pengguna akan mengakses dan memperbarui baris verifikasi secara bersamaan.
- **Keputusan**: Wajib menerapkan `LockService.getScriptLock()`, kolom `version` (*optimistic locking*), operasi batch (`getValues()`/`setValues()`), serta pencatatan aktivitas *append-only* di `AUDIT_LOG`.
- **Alasan**: Mencegah *race condition* (*lost update*), meningkatkan kecepatan baca/tulis Google Sheets, dan menjamin akuntabilitas perubahan.
- **Konsekuensi**: Frontend wajib mengirim `expectedVersion` pada setiap pembaruan record dan menangani respons `VERSION_CONFLICT` secara informatif.

### ADR-010 — Standarisasi 18 Peran Agent & Struktur `src/`
- **Status**: `ACCEPTED` (22 Des 2026)
- **Konteks**: Terdapat sedikit perbedaan penomoran antara `Rencana-01.pdf` (17 agent: `00`–`16`) dan `Panduan-02.pdf` / `PROMPT 01` (18 agent: `00`–`17`).
- **Keputusan**: Mengadopsi standar resmi **`Panduan-02.pdf` & `PROMPT 01` (18 peran agent `00`–`17` dan struktur folder `docs/`, `src/`, `tests/`, `templates/`, `sample-data/`, `deployment/`)**.
- **Alasan**: Pemisahan `UI Design System` dan `UI Components` lebih modular dan sesuai instruksi resmi proyek.
- **Konsekuensi**: Tabel pemetaan terhadap `Rencana-01.pdf` terdokumentasi di `ARCHITECTURE.md`.

### ADR-011 — Provisional Sheet-Based Authentication & Hashed Credentials (Dev/Testing)
- **Status**: `ACCEPTED (Provisional Dev)` (22 Des 2026 — berdasarkan arahan `OPEN-03`)
- **Konteks**: Pengembangan seluruh modul tidak boleh terhambat oleh proses konfirmasi konfigurasi SSO Google Workspace produksi BRIN. Pengguna meminta database master user di Google Sheets agar mudah dikelola Super Admin/Admin selama pengembangan dan pengujian.
- **Keputusan**:
  1. Menggunakan sheet `USERS` di Google Sheets sebagai master pengguna dengan struktur logis `username | nama | role | password | status` (diperluas kolom internal aman: `user_id`, `email` opsional, `team_code`, `password_hash`, `password_salt`, `last_login_at`, metadata audit & `version`).
  2. **Wajib keamanan**: Kolom password **tidak boleh disimpan dalam bentuk teks biasa (*plaintext*)**; backend GAS wajib menyimpan **SHA-256 salted hash** (`Utilities.computeDigest`) dan memverifikasi kredensial di sisi server.
  3. Mengelola sesi login menggunakan token acak sementara (`Utilities.getUuid()`) yang disimpan pada `CacheService.getScriptCache()`. *(Pembaruan 24 Des 2026 — Opsi B disetujui pengguna: klien menyimpan `sessionToken` pada `localStorage` dengan fallback `sessionStorage`/memori dan sinkronisasi event `storage` lintas tab agar membuka URL di tab baru tetap mempertahankan sesi aktif hingga TTL 6 jam habis atau logout eksplisit.)*
  4. Menyiapkan **20 akun pengguna dummy** lintas 9 role (19 `AKTIF` + 1 `NONAKTIF`) untuk pengembangan dan pengujian.
  5. Membungkus logika identitas di balik abstraksi `Auth_Identity.gs` agar pada fase produksi kelak dapat disambungkan ke SSO Google Workspace BRIN bila diputuskan (`OPEN-03-PROD`).
- **Alasan**: Memungkinkan pengembangan dan pengujian menyeluruh 9 role segera berjalan tanpa blocker infrastruktur SSO, sambil tetap menjaga standar keamanan dasar (hashing password & validasi token backend).
- **Konsekuensi**: Penggunaan kredensial sheet di lingkungan produksi wajib dikaji ulang terhadap kebijakan keamanan TI BRIN sebelum rilis produksi (`OPEN-03-PROD`).

---

## 3. Status Keputusan Bisnis Fase 0

### 3A. Keputusan yang TELAH DISETUJUI (`ACCEPTED`)

| Kode | Topik | Ringkasan Keputusan Resmi | Status |
| --- | --- | --- | :---: |
| **OPEN-01** | **Model Status Verifikasi** | Menggunakan model Excel: **Checkbox (`TRUE`/`FALSE`)** + **Dropdown Metode Pemenuhan (`LINK \| UNGGAH \| SIMPEG`)** + bukti dokumen/link + flag `needs_revision` & `verification_notes` untuk penanda kendala/perbaikan. Aturan transisi lengkap di `BUSINESS_PROCESS.md`. | `ACCEPTED` |
| **OPEN-03 (Dev)** | **Autentikasi Pengembangan** | Master user disimpan di sheet `USERS` (`username`, `nama`, `role`, `password_hash` + `password_salt`, `status`) dengan **20 akun dummy** lintas 9 role agar pengujian tidak terhambat oleh SSO produksi. | `ACCEPTED (Provisional Dev)` |
| **OPEN-04** | **Prioritas Sumber Data Pensiun** | `NIP`, `Nama`, `Jenis Pemberhentian`, **`TMT Pensiun`** → **Nominatif Data Pensiun** (`SIMPEG 26112026` **bukan** sumber utama `TMT Pensiun`); `No. HP`, `Unit Kerja`, `LKSDM` → **SIMPEG**; `Instansi Asal` → **Eks-Instansi**; `No. SK Pensiun` → **Inbox SIASN – SIASN Pemberhentian**. | `ACCEPTED` |
| **OPEN-05 (Inti)** | **Periode, Carry Forward, Reopen, Audit** | `period_id` berbasis **Bulan TMT** (`PRD-YYYY-MM`); *Carry Forward* meneruskan **proses yang belum selesai** (`!= FINAL`); **Reopen** hanya oleh **`ADMIN` atau `SUPER_ADMIN`**; seluruh riwayat perubahan wajib dicatat di `AUDIT_LOG`. | `ACCEPTED` |
| **OPEN-06 (Inti)** | **Hak Akses Inti & Eksklusif Admin** | Seluruh aksi **Import & Rekonsiliasi** (Pensiun, Mutasi, KP, Pegawai) serta **`CREATE`/`UPDATE`/`DELETE` Master Data** adalah hak eksklusif **`SUPER_ADMIN` dan `ADMIN`** (*diperbarui 31 Des 2026, menuntaskan `OPEN-06-IMPORT`*). `TIM_MUKESRA` bersifat *read-only* pada Master Data dan tidak mengakses Import. **Verifikator** boleh melihat seluruh Master Data, status tim lain, dan export laporan (*read-only*), serta hanya boleh mengedit sel penugasan timnya sendiri. **Kelola Pengguna** diizinkan bagi **`SUPER_ADMIN` dan `ADMIN`** (`ADMIN` tidak dapat mengubah akun `SUPER_ADMIN`). | `ACCEPTED` |
| **OPEN-07** | **Penyimpanan Dokumen (Rancangan Awal)** | Akun Google Drive; format **`PDF, JPG, JPEG, PNG`**; maksimal **`10 MB` per file**; izin **`Restricted`** (non-publik); dokumen lama di-**`soft archive`** (tidak dihapus langsung, riwayat disimpan sesuai kebijakan retensi instansi). | `ACCEPTED` |
| **OPEN-08** | **Notifikasi** | Prioritas utama **notifikasi internal (in-app)**. Notifikasi **email** dijadikan fitur lanjutan opsional (default nonaktif). | `ACCEPTED` |

### 3B. Keputusan yang MASIH TERBUKA (`OPEN / NEEDS CONFIRMATION`)

> Item di bawah ini **BELUM FINAL** dan **tidak boleh dikarang atau diasumsikan resmi** sebelum dikonfirmasi oleh mentor/instansi.

| Kode | Topik yang Belum Final | Detail yang Harus Dikonfirmasi | Status | Apakah Menghambat Fase Berikutnya? |
| --- | --- | --- | :---: | --- |
| **OPEN-02** | **Master Data KP** | Struktur kolom administrasi KP dan apakah ke-6 tim verifikator seluruhnya wajib untuk KP atau hanya sebagian. | `NEEDS CONFIRMATION` *(menunggu mentor)* | **TIDAK menghambat Fase 1–4 & Modul 5.1–5.4.** Hanya menahan **Modul 5.5 (`Master_KP.gs` & `Page_KP.html`)**, Import KP (sebagian Fase 6), dan aturan wajib tim KP (Fase 7). |
| **OPEN-05-SLA** | **Ketentuan SLA / Target Waktu** | Jumlah hari target waktu penyelesaian verifikasi (misal H-30 sebelum TMT) untuk KPI *"Jumlah Proses Melewati Target"*. | `NEEDS CONFIRMATION` *(menunggu mentor)* | **TIDAK menghambat Fase 1–8.** Hanya menahan 1 metrik opsional SLA pada **Modul 9.1 (`Dashboard_Metrics.gs`)**. |
| **OPEN-06-IMPORT** | **Izin Import Non-Mutasi oleh `TIM_MUKESRA`** | Diputuskan final (**31 Des 2026**): seluruh proses **Import & Rekonsiliasi** (Pensiun, Mutasi, KP, Pegawai) serta **`CREATE`/`UPDATE`/`DELETE` Master Data** dikunci eksklusif untuk **`SUPER_ADMIN` & `ADMIN`** (`TIM_MUKESRA` *read-only* pada Master Data dan tidak mengakses Import). | `ACCEPTED` *(31 Des 2026)* | Sudah diimplementasikan & diuji di `RBAC_Permissions.gs`, `RBAC_Service.gs`, dan `RBAC_Guard.gs` (`369` aturan). |
| **OPEN-03-PROD** | **Autentikasi & Retensi Data Produksi BRIN** | Apakah lingkungan produksi kelak wajib beralih ke SSO Google Workspace domain `@brin.go.id`, mode deployment Web App GAS resmi, serta kebijakan retensi jangka panjang file Drive instansi. | `NEEDS CONFIRMATION` *(sebelum produksi)* | **TIDAK menghambat Fase 1–10.** Hanya wajib dikonfirmasi sebelum **Fase 11 Modul 11.7 (`Deployment Production`)**. |
