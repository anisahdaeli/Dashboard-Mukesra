# DATABASE — Skema Database & Data Dictionary (`DB_MUKESRA`)

| Informasi Dokumen | Keterangan |
| --- | --- |
| **Versi Dokumen** | `0.2.0-docs` (Fase 0 — Diperbarui sesuai Konfirmasi `OPEN-01`, `OPEN-03`, `OPEN-04`, `OPEN-05`, `OPEN-07`) |
| **Tanggal Pembaruan** | 30 Desember 2026 |
| **Status** | `ACCEPTED` (kecuali `MASTER_KP` menunggu `OPEN-02` & SLA menunggu `OPEN-05-SLA`) |
| **Pemilik Dokumen** | Agent 01 — Database Engineer |
| **Platform** | Google Sheets (`DB_MUKESRA` — 17 Sheet Ternormalisasi) |

---

## 1. Prinsip & Aturan Data Global

1. **Akses Terpusat**: Seluruh operasi baca/tulis wajib melalui `DB_Repository.gs`. Agent atau layanan lain dilarang memanggil `SpreadsheetApp` secara langsung.
2. **Primary Key & Foreign Key**:
   - **Dilarang** menggunakan kolom urut tampilan (`No`) sebagai *primary key*.
   - Setiap proses administrasi memiliki `record_id` unik yang tidak pernah berubah.
   - `nip` digunakan sebagai kunci pencocokan identitas pegawai lintas sumber data, **bukan** satu-satunya *primary key* tabel transaksi.
3. **Perlindungan Format Teks**:
   - Kolom `nip` (18 digit), `no_hp`, dan `lksdm` (kode `'1'`–`'8'`) **wajib diformat sebagai Plain Text (`@`)** di Google Sheets maupun saat parsing Excel agar tidak terkonversi menjadi notasi ilmiah atau kehilangan digit nol.
4. **Standar Waktu & Tanggal**:
   - Tanggal efektif/TMT: format ISO `YYYY-MM-DD` (misal `2027-01-01`).
   - Timestamp sistem (`created_at`, `updated_at`, `verified_at`): format ISO-8601 WIB `YYYY-MM-DDTHH:mm:ss+07:00`.
5. **Kolom Sistem & Optimistic Locking**:
   - Setiap tabel transaksi utama memiliki `created_at`, `created_by`, `updated_at`, `updated_by`, `version` (integer mulai dari `1`, bertambah `+1` setiap update).
6. **Penghapusan Aman (*Soft Delete / Soft Archive*)**:
   - Data historis dan dokumen lama tidak dihapus secara fisik; gunakan flag (`status = 'NONAKTIF'`, `record_status = 'VOID'`, `is_current = false`).
7. **Larangan PII Nyata & Password Plaintext**:
   - Contoh dokumentasi hanya memakai data dummy (`197001011995031001`, `Pegawai Dummy A`, `081200000001`).
   - Password pengguna **wajib di-hash** (`password_hash` + `password_salt`, SHA-256).

### Konvensi Format ID Unik

| Entitas | Prefix & Format | Contoh Dummy |
| --- | --- | --- |
| Pegawai | `PGW-{sequence6}` | `PGW-000001` |
| Proses Pensiun | `PSN-{YYYYMM}-{sequence4}` | `PSN-202701-0001` |
| Proses Mutasi | `MUT-{YYYYMM}-{sequence4}` | `MUT-202701-0001` |
| Proses KP | `KP-{YYYYMM}-{sequence4}` | `KP-202701-0001` |
| Verifikasi | `VER-{record_id}-{TEAM_CODE}` | `VER-PSN-202701-0001-BMNP` |
| Dokumen | `DOC-{YYYYMM}-{sequence5}` | `DOC-202701-00001` |
| Periode | `PRD-{YYYY}-{MM}` *(Bulan TMT)* | `PRD-2027-01` |
| Snapshot | `SNP-{period_id}-{sequence3}` | `SNP-PRD-2027-01-001` |
| Import Log | `IMP-{YYYYMMDD}-{sequence4}` | `IMP-20270105-0001` |
| Audit Log | `AUD-{YYYYMMDD}-{sequence6}` | `AUD-20270105-000001` |
| Notifikasi | `NTF-{YYYYMMDD}-{sequence5}` | `NTF-20270105-00001` |
| Pengguna | `USR-{sequence3}` | `USR-001` |

---

## 2. Diagram Relasi Antar-Tabel (Entity-Relationship)

```mermaid
erDiagram
    MASTER_PEGAWAI ||--o{ MASTER_PENSIUN : "pegawai_id / nip"
    MASTER_PEGAWAI ||--o{ MASTER_MUTASI : "pegawai_id / nip"
    MASTER_PEGAWAI ||--o{ MASTER_KP : "pegawai_id / nip"

    PERIODS ||--o{ MASTER_PENSIUN : "period_id (Bulan TMT)"
    PERIODS ||--o{ MASTER_MUTASI : "period_id (Bulan TMT)"
    PERIODS ||--o{ MASTER_KP : "period_id (Bulan TMT)"
    PERIODS ||--o{ PERIOD_SNAPSHOTS : "period_id"
    PERIODS ||--o{ IMPORT_LOG : "period_id"

    MASTER_PENSIUN ||--|{ VERIFICATION_RECORDS : "record_id"
    MASTER_MUTASI ||--|{ VERIFICATION_RECORDS : "record_id"
    MASTER_KP ||--|{ VERIFICATION_RECORDS : "record_id"

    VERIFICATION_RECORDS ||--o{ DOCUMENT_RECORDS : "verification_id / record_id"
    DOCUMENT_TYPES ||--o{ VERIFICATION_RECORDS : "document_type_code"

    ROLES ||--o{ USERS : "role_code"
    ROLES ||--o{ ROLE_PERMISSIONS : "role_code"
    USERS ||--o{ AUDIT_LOG : "actor_username"
    USERS ||--o{ NOTIFICATIONS : "recipient_username"
```

---

## 3. Daftar 17 Sheet dalam `DB_MUKESRA`

| No | Nama Sheet | Kategori | Fungsi Utama |
| --- | --- | --- | --- |
| 1 | `MASTER_PEGAWAI` | Master Data | Identitas dasar pegawai (sumber auto-fill NIP) |
| 2 | `MASTER_PENSIUN` | Master Data | Transaksi administrasi Pensiun per periode Bulan TMT |
| 3 | `MASTER_MUTASI` | Master Data | Transaksi administrasi Mutasi per periode Bulan TMT |
| 4 | `MASTER_KP` | Master Data | Transaksi administrasi Kenaikan Pangkat `[NEEDS CONFIRMATION — OPEN-02]` |
| 5 | `VERIFICATION_RECORDS` | Verifikasi | Hasil verifikasi 6 tim model Checkbox + `LINK/UNGGAH/SIMPEG` (`OPEN-01`) |
| 6 | `DOCUMENT_RECORDS` | Verifikasi | Metadata, link/Drive ID, & histori *soft archive* dokumen (`OPEN-07`) |
| 7 | `USERS` | Pengguna & Akses | Master akun pengguna (`username`, `nama`, `role`, `password_hash`, `status`) (`OPEN-03`) |
| 8 | `ROLES` | Pengguna & Akses | Referensi 9 role resmi sistem |
| 9 | `ROLE_PERMISSIONS` | Pengguna & Akses | Matriks izin fitur, aksi, dan kolom per role |
| 10 | `PERIODS` | Periode | Periode bulanan berbasis Bulan TMT (`OPEN-05`) |
| 11 | `PERIOD_SNAPSHOTS` | Periode | Snapshot ringkasan/data akhir periode untuk histori cepat |
| 12 | `IMPORT_LOG` | Operasional | Riwayat upload Excel, statistik validasi, konflik, dan commit |
| 13 | `AUDIT_LOG` | Operasional | Log aktivitas sistem bersifat *append-only* |
| 14 | `NOTIFICATIONS` | Operasional | Notifikasi internal in-app per pengguna/role (`OPEN-08`) |
| 15 | `CONFIG` | Konfigurasi | Parameter operasional aplikasi (non-kredensial) |
| 16 | `DOCUMENT_TYPES` | Konfigurasi | Master tim verifikator & jenis dokumen wajib |
| 17 | `STATUS_REFERENCE` | Konfigurasi | Daftar kode & label status resmi sistem |

---

## 4. Data Dictionary Lengkap (17 Sheet)

### 4.1 `MASTER_PEGAWAI`
| Kolom | Tipe | Wajib | Keterangan |
| --- | --- | --- | --- |
| `pegawai_id` | String (PK) | Ya | ID unik internal (`PGW-000001`) |
| `nip` | String (TEXT, Unique) | Ya | NIP 18 digit sebagai teks |
| `nama` | String | Ya | Nama lengkap pegawai |
| `no_hp` | String (TEXT) | Tidak | Nomor HP pegawai (sumber utama: `SIMPEG`) |
| `email` | String | Tidak | Email dinas pegawai |
| `jabatan` | String | Tidak | Jabatan terakhir |
| `pangkat_golongan` | String | Tidak | Pangkat dan golongan ruang terakhir |
| `tmt_golongan` | Date (ISO) | Tidak | TMT golongan terakhir |
| `tgl_pensiun_simpeg` | Date (ISO) | Tidak | Estimasi tanggal pensiun referensi SIMPEG (**bukan** sumber utama `tmt_pensiun` sesuai `OPEN-04`) |
| `instansi_asal` | String | Tidak | Instansi asal sebelum BRIN (sumber utama: `Eks-Instansi`) |
| `unit_kerja` | String | Tidak | Nama Satker / Unit kerja (sumber utama: `SIMPEG`) |
| `unor` | String | Tidak | Unit organisasi (opsional referensi) |
| `lksdm` | String (TEXT) | Tidak | Kode Layanan Kawasan SDM `'1'`–`'8'` (sumber utama: `SIMPEG KAWASAN SDM`) |
| `status_kepegawaian` | String | Tidak | Status pegawai / kedudukan hukum |
| `data_source` | String | Ya | Misal `SIMPEG`, `MANUAL` |
| `is_active` | Boolean | Ya | Status aktif di master pegawai |
| `created_at` / `updated_at` / `version` | Standar | Ya | Metadata & optimistic locking |

### 4.2 `MASTER_PENSIUN`
Menyimpan data administrasi Pensiun per periode Bulan TMT (terpisah dari kolom verifikasi).

| Kolom | Tipe | Wajib | Keterangan |
| --- | --- | --- | --- |
| `record_id` | String (PK) | Ya | ID unik (`PSN-YYYYMM-XXXX`) |
| `pegawai_id` | String (FK) | Tidak | Referensi `MASTER_PEGAWAI.pegawai_id` |
| `nip` | String (TEXT) | Ya | Sumber utama: **Nominatif Data Pensiun** (`OPEN-04`) |
| `nama` | String | Ya | Sumber utama: **Nominatif Data Pensiun** (`OPEN-04`) |
| `no_hp` | String (TEXT) | Tidak | Sumber utama: **SIMPEG** (`OPEN-04`) |
| `jenis_pemberhentian` | String | Ya | Sumber utama: **Nominatif Data Pensiun** (`OPEN-04`) |
| `tmt_pensiun` | Date (ISO) | Ya | Sumber utama: **Nominatif Data Pensiun** (`OPEN-04`) |
| `instansi_asal` | String | Tidak | Sumber utama: **Eks-Instansi** (`OPEN-04`) |
| `unit_kerja` | String | Tidak | Sumber utama: **SIMPEG** (`OPEN-04`) |
| `lksdm` | String (TEXT) | Tidak | Sumber utama: **SIMPEG** (`OPEN-04`) |
| `no_sk_pensiun` | String | Tidak | Sumber utama: **Inbox SIASN – SIASN Pemberhentian** (`OPEN-04`) |
| `period_id` | String (FK) | Ya | `PRD-YYYY-MM` berdasarkan **Bulan `tmt_pensiun`** (`OPEN-05`) |
| `process_type` | String | Ya | Konstanta `'PENSIUN'` |
| `source_record_id` | String | Tidak | Diisi `record_id` asal jika hasil *Carry Forward* |
| `keterangan` | String | Tidak | Catatan umum Tim Mukesra |
| `record_status` | String | Ya | `DRAFT`, `AKTIF`, `SIAP_FINAL`, `FINAL`, `REOPENED`, `VOID` |
| `finalized_at` / `finalized_by` / `reopen_reason` | Standar | Tidak | Informasi finalisasi/reopen |
| `data_source` | String | Ya | `IMPORT_MULTI`, `MANUAL`, `CARRY_FORWARD` |
| `created_at` / `created_by` / `updated_at` / `updated_by` / `version` | Standar | Ya | Metadata audit & locking |

### 4.3 `MASTER_MUTASI`
| Kolom | Tipe | Wajib | Keterangan |
| --- | --- | --- | --- |
| `record_id` | String (PK) | Ya | ID unik (`MUT-YYYYMM-XXXX`) |
| `pegawai_id` | String (FK) | Tidak | Referensi `MASTER_PEGAWAI.pegawai_id` |
| `nip` | String (TEXT) | Ya | NIP 18 digit teks |
| `nama` | String | Ya | Nama pegawai |
| `no_hp` | String (TEXT) | Tidak | Nomor HP |
| `jabatan` | String | Tidak | Jabatan berdasarkan SK Mutasi / SIMPEG |
| `instansi_penerima` | String | Ya | Instansi tujuan mutasi |
| `tmt_mutasi` | Date (ISO) | Ya | Tanggal mulai berlaku mutasi (dasar `period_id` Bulan TMT) |
| `tmt_sk_pemberhentian` | Date (ISO) | Tidak | TMT SK Pemberhentian terkait |
| `instansi_asal` | String | Tidak | Instansi asal sebelum BRIN |
| `unit_kerja_existing` | String | Tidak | Unit kerja saat ini di BRIN |
| `lksdm` | String (TEXT) | Tidak | Kode LKSDM (`'1'`–`'8'`) |
| `sk_mutasi_doc_id` | String (FK) | Tidak | Referensi `DOCUMENT_RECORDS.document_id` (upload/link SK Mutasi) |
| `sk_mutasi_url` | String | Tidak | URL/link Dokumen SK Mutasi |
| `period_id` | String (FK) | Ya | `PRD-YYYY-MM` berdasarkan **Bulan `tmt_mutasi`** (`OPEN-05`) |
| `process_type` | String | Ya | Konstanta `'MUTASI'` |
| `source_record_id` | String | Tidak | Diisi `record_id` asal jika hasil *Carry Forward* |
| `keterangan` | String | Tidak | Catatan umum Tim Mukesra |
| `record_status` | String | Ya | `DRAFT`, `AKTIF`, `SIAP_FINAL`, `FINAL`, `REOPENED`, `VOID` |
| `finalized_at` / `finalized_by` / `reopen_reason` | Standar | Tidak | Informasi finalisasi/reopen |
| `data_source` | String | Ya | `MANUAL`, `IMPORT_EXCEL`, `CARRY_FORWARD` |
| `created_at` / `created_by` / `updated_at` / `updated_by` / `version` | Standar | Ya | Metadata audit & locking |

### 4.4 `MASTER_KP` — `[NEEDS CONFIRMATION — OPEN-02]`
> **Belum disetujui final.** Struktur kolom dan kewajiban tim verifikator menunggu konfirmasi mentor sebelum implementasi **Modul 5.5**.

Kolom baseline sementara (usulan `Rencana-01.pdf` Bab 2.3): `record_id`, `pegawai_id`, `nip`, `nama`, `no_hp`, `jabatan`, `jenis_kp` `[OPEN-02]`, `tmt_kp` `[OPEN-02]`, `golongan_lama` `[OPEN-02]`, `golongan_baru` `[OPEN-02]`, `instansi_asal`, `unit_kerja`, `lksdm`, `no_sk_kp` `[OPEN-02]`, `sk_kp_doc_id`, `sk_kp_url`, `period_id`, `process_type` (`'KP'`), `source_record_id`, `keterangan`, `record_status`, `finalized_at`, `finalized_by`, `reopen_reason`, `data_source`, `created_at`, `created_by`, `updated_at`, `updated_by`, `version`.

### 4.5 `VERIFICATION_RECORDS` — Model Excel Disetujui (`OPEN-01` — `ACCEPTED`)
Satu tabel verifikasi terpadu untuk seluruh jenis proses dan seluruh tim menggunakan pola **Checkbox (`TRUE`/`FALSE`) + Metode Pemenuhan (`LINK | UNGGAH | SIMPEG`)**.

| Kolom | Tipe | Wajib | Keterangan |
| --- | --- | --- | --- |
| `verification_id` | String (PK) | Ya | `VER-{record_id}-{team_code}` |
| `record_id` | String (FK) | Ya | Referensi ke `MASTER_PENSIUN`/`MUTASI`/`KP` |
| `period_id` | String (FK) | Ya | Referensi `PERIODS.period_id` |
| `process_type` | String | Ya | `PENSIUN`, `MUTASI`, `KP` |
| `nip` | String (TEXT) | Ya | Denormalisasi terkontrol untuk pencarian cepat |
| `team_code` | String | Ya | `BMNP`, `INSPEKTORAT`, `BPK`, `PUSDATIN`, `BKPUK`, `BAGIAN_GAJI` |
| `document_type_code` | String (FK) | Ya | Referensi `DOCUMENT_TYPES.document_type_code` |
| `is_checked` | Boolean | Ya | Flag internal kelengkapan dokumen: **diturunkan otomatis di backend** (`true` bila status = `Diunggah`/`TERVERIFIKASI`, `false` untuk status lainnya; checkbox UI redundan telah dihapus pada Fase 7) |
| `fulfillment_method` | String | Tidak | **Metode pemenuhan**: `""` (kosong), `LINK` (*Tautan*), `UNGGAH` (*Unggah*, alias `UPLOAD`), atau `SIMPEG` *(wajib diisi saat status `Diunggah`; dropdown UI terkunci/`disabled` bila status ≠ `Diunggah`, backend menolak pengiriman metode baru pada status non-`Diunggah`)* |
| `active_document_id` | String (FK) | Tidak | Referensi `DOCUMENT_RECORDS.document_id` aktif (wajib bila `UNGGAH` & `Diunggah`; **Opsi 1 Fase 7:** pointer tetap disimpan di *background* saat status diganti dari `Diunggah` agar otomatis pulih bila kembali ke `Diunggah`, namun tampilan/filter/KPI murni membaca `derived_status`) |
| `document_url` | String | Tidak | URL/referensi bukti aktif (wajib bila `LINK`/`SIMPEG` & `Diunggah`; turut dipertahankan di *background* sesuai Opsi 1) |
| `needs_revision` | Boolean | Ya | Penanda kendala/perlu perbaikan saat `is_checked = FALSE` (default `false`) |
| `derived_status` | String | Ya | Kode kanonik 5 status (`BELUM_DIVERIFIKASI`, `DALAM_PROSES`, `PERLU_PERBAIKAN`, `TERVERIFIKASI`, `TIDAK_BERLAKU`). Pada tampilan `Status Berkas Tim` digunakan 4 kategori berurutan: **`Diunggah`** (`TERVERIFIKASI`), **`Dalam Proses`** (`DALAM_PROSES`), **`Belum Ada`** (`BELUM_DIVERIFIKASI`), **`Tidak Diterbitkan`** (`TIDAK_BERLAKU`); `Status Verifikasi` agregat 6 tim tetap memakai 5 label standar |
| `verification_notes` | String | Tidak | Catatan verifikator (wajib saat `needs_revision = true` atau saat batal centang `TRUE → FALSE`) |
| `verified_by` | String | Tidak | `username` verifikator terakhir |
| `verified_at` | Timestamp (ISO) | Tidak | Waktu verifikasi terakhir |
| `updated_at` / `updated_by` / `version` | Standar | Ya | Metadata & optimistic locking |

### 4.6 `DOCUMENT_RECORDS` — Soft Archive & Batas 10 MB (`OPEN-07` — `ACCEPTED`)
| Kolom | Tipe | Wajib | Keterangan |
| --- | --- | --- | --- |
| `document_id` | String (PK) | Ya | ID unik (`DOC-YYYYMM-XXXXX`) |
| `record_id` | String (FK) | Ya | ID proses terkait |
| `verification_id` | String (FK) | Tidak | Diisi jika dokumen verifikasi tim; kosong jika SK Mutasi/KP |
| `period_id` | String (FK) | Ya | Periode dokumen |
| `process_type` | String | Ya | `PENSIUN`, `MUTASI`, `KP` |
| `team_code` | String | Tidak | Kode tim atau `'MUKESRA'` untuk SK |
| `document_type_code` | String | Ya | Kode jenis dokumen |
| `storage_type` | String | Ya | `DRIVE_UPLOAD`, `EXTERNAL_LINK`, `SIMPEG_LINK` |
| `drive_file_id` | String | Tidak | ID file Google Drive (izin `Restricted`) |
| `document_url` | String | Ya | URL akses terbatas / tautan resmi |
| `original_filename` | String | Tidak | Nama asli file |
| `stored_filename` | String | Tidak | `{period}_{process}_{nip}_{team}_v{n}.{ext}` |
| `mime_type` | String | Tidak | Wajib salah satu: `application/pdf`, `image/jpeg`, `image/png` |
| `file_size_bytes` | Integer | Tidak | Wajib `<= 10485760` (**10 MB**) |
| `doc_version` | Integer | Ya | Versi dokumen (`1`, `2`, ...) |
| `is_current` | Boolean | Ya | `true` untuk versi aktif terbaru; `false` untuk **soft archive** |
| `archived_at` | Timestamp (ISO) | Tidak | Waktu diarsipkan saat diganti |
| `replaced_by_doc_id` | String | Tidak | ID dokumen pengganti (tanpa hapus fisik file lama) |
| `uploaded_by` / `uploaded_at` | Standar | Ya | `username` pengunggah dan waktu unggah |

> **Catatan Implementasi Fase 7 (`COMPLETED`, 30 Des 2026)**:
> - Struktur folder Google Drive privat aktual: **`{ROOT}/{JENIS_LAYANAN}/{TIM}/{TAHUN}/{NIP}`** (diakses via `DRIVE_ROOT_FOLDER_ID`, izin `PRIVATE`/`Restricted`, tanpa pernah dipublikasikan).
> - `DOCUMENT_RECORDS` termasuk dalam 7 tabel cache operasional Tier-2 di `DB_Repository.gs` dan di-invalidate otomatis pada setiap operasi tulis/upload/`forceRefresh`.
> - **`AUDIT_LOG` (kolom kanonik)**: `Verification_Workflow.gs` dan `Document_Service.gs` menulis `old_value`, `new_value`, `process_type`, `period_id`, `field_name`, dan `reason` sehingga setiap aksi (`UPLOAD_DOCUMENT`, `REGISTER_DOCUMENT_LINK`, `VERIFY_UPDATE`, `REQUEST_REVISION`, `RESUBMIT_VERIFICATION`, `FINALIZE_RECORD`, `REOPEN_RECORD`) memiliki transisi `status_lama → status_baru` lengkap beserta catatan pelestarian dokumen latar belakang (Opsi 1).

### 4.7 `USERS` — Provisional Sheet Auth (`OPEN-03` / `ADR-011`)
Struktur logis sesuai arahan pengguna (`username | nama | role | password | status`) dengan pengamanan **hash + salt** (tanpa password plaintext):

| Kolom | Tipe | Wajib | Keterangan |
| --- | --- | --- | --- |
| `user_id` | String (PK) | Ya | ID unik pengguna (`USR-001` s.d. `USR-020` dummy) |
| `username` | String (Unique) | Ya | Username login (lowercase, tanpa spasi) |
| `nama` | String | Ya | Nama lengkap tampilan pengguna |
| `email` | String | Tidak | Email dinas opsional (persiapan transisi `OPEN-03-PROD`) |
| `role_code` | String (FK) | Ya | Referensi `ROLES.role_code` (9 role) |
| `team_code` | String | Tidak | Wajib untuk 6 role verifikator (`BMNP`, `INSPEKTORAT`, `BPK`, `PUSDATIN`, `BKPUK`, `BAGIAN_GAJI`) |
| `password_hash` | String | Ya | **SHA-256 salted hash** (dilarang menyimpan password plaintext) |
| `password_salt` | String | Ya | Salt unik acak per pengguna |
| `status` | String | Ya | `AKTIF` atau `NONAKTIF` |
| `last_login_at` | Timestamp (ISO) | Tidak | Waktu login berhasil terakhir |
| `created_at` / `created_by` / `updated_at` / `updated_by` / `version` | Standar | Ya | Metadata audit |

### 4.8 `ROLES`
Kolom: `role_code` (PK), `role_name`, `team_code`, `description`, `is_verifier`, `is_active`. Berisi 9 role resmi sistem.

### 4.9 `ROLE_PERMISSIONS`
Kolom: `permission_id` (PK), `role_code` (FK), `resource`, `action`, `scope` (`ALL`/`OWN_TEAM`/`READ_ONLY`/`NONE`), `allowed_fields_json`, `is_allowed`.

### 4.10 `PERIODS`
Kolom: `period_id` (PK, `PRD-YYYY-MM` untuk `Bulanan`, `PRD-YYYY-Q1..Q4` untuk `Triwulan`, `PRD-YYYY-S1..S2` untuk `Semester`, `PRD-YYYY-ALL` untuk `Tahunan`), `year`, `month` (*bulan awal rentang*), `quarter` (`Q1`–`Q4`), `semester` (`S1`–`S2`), `label` (**Plain Text `@`**, format baku Indonesia mis. `April 2027` atau `Triwulan 1 2027 (Jan – Mar)` agar kebal Date parsing Sheets), `period_status` (`DRAFT`/`AKTIF`/`DITUTUP`/`ARSIP`/`DIBUKA_KEMBALI`), `activated_at`, `activated_by`, `closed_at`, `closed_by`, `reopen_reason`, `notes`, `created_at`, `created_by`, `updated_at`, `updated_by`, `version`.
- **Metadata Rentang Fleksibel (Zero Schema Migration)**: Disimpan pada sheet `CONFIG` dengan kunci `PERIOD_SCOPE::{periodId}` (JSON `{ scopeType, year, startMonth, endMonth, quarter, semester }`). **Periode Data** di `MASTER_PENSIUN`, `MASTER_MUTASI`, `MASTER_KP`, `VERIFICATION_RECORDS`, dan `DOCUMENT_RECORDS` **tetap berformat bulanan TMT (`PRD-YYYY-MM`)** agar histori per bulan tidak saling menimpa.

### 4.11 `PERIOD_SNAPSHOTS`
Kolom: `snapshot_id` (PK), `period_id` (FK), `snapshot_type` (`CLOSE_SUMMARY`/`MANUAL_BACKUP`/`TEAM_SUMMARY`), `process_type`, `summary_json`, `total_records`, `unique_nip_count`, `created_at`, `created_by`.

### 4.12 `IMPORT_LOG`
Kolom: `import_id` (PK), `period_id` (FK), `process_type`, `source_files_json` *(metadata file/sheet/role/rowCount tanpa PII)*, `total_rows`, `valid_rows`, `review_rows`, `duplicate_rows`, `error_rows`, `inserted_count`, `updated_count`, `skipped_count`, `status` (`STAGING`/`PREVIEWED`/`COMMITTED`/`PARTIAL`/`CANCELLED`/`FAILED`/`REJECTED`), `imported_by`, `imported_at`, `summary_notes`.

- **Staging sementara skala besar (Fase 6 — non-kanonik)**: Menggunakan sheet sementara tersembunyi **`_IMPORT_STAGING_CHUNKS`** (`batch_id`, `record_kind`, `source_id`, `chunk_index`, `payload_json`, `updated_at`, format Plain Text `'@'`, otomatis dibuat/disembunyikan oleh `DB_Repository.gs` di bawah `LockService`). Nilai JSON panjang otomatis dipecah per **`45.000` karakter/sel** (`DB_IMPORT_STAGING_CELL_MAX_CHARS_`) agar aman di bawah batas `50.000` karakter Google Sheets, dan seluruh baris milik `batch_id` dihapus otomatis saat `importCommit` atau `cancelImportBatch` selesai. **Tidak mengubah 17 sheet kanonik di `APP_SHEET_NAMES`/`DB_Schema.gs`.**
- **Jejak Rollback / Change Log Import (Fase 6 — non-kanonik)**: Menggunakan sheet tersembunyi **`_IMPORT_ROLLBACK_LOG`** (`batch_id`, `record_kind`, `chunk_index`, `payload_json`, `updated_at`, format Plain Text `'@'`, split otomatis `45.000` karakter/sel di bawah `LockService`). Menyimpan record per `batch_id` dalam 4 jenis `record_kind`:
  - `META`: `importMode`, `syncExistingOnly`, `selectedFields`, `mappings`, `sourceMeta`, `ignoreErrorsMode`, `ignoredErrorsCount`, `committedAt`, `committedBy`.
  - `INSERTED_IDS`: daftar chunked PK (`pegawai_id`/`record_id`) yang ditambahkan (`INSERT`) oleh batch tersebut.
  - `AUTO_PEGAWAI_IDS`: daftar `pegawai_id` yang dibuat otomatis pada `MASTER_PEGAWAI` (hanya dihapus saat rollback jika tidak lagi dirujuk oleh tabel proses lain).
  - `UPDATED_SNAPSHOTS`: daftar chunked `{ id, prevRecord }` nilai lengkap baris **sebelum** `UPDATE` agar aksi `Hapus/Rollback` di Riwayat Import Log dapat mengembalikan data ke kondisi semula.
  - Baris `_IMPORT_ROLLBACK_LOG` untuk `batch_id` dibersihkan setelah rollback selesai; jejak tindakan rollback dicatat permanen pada `AUDIT_LOG` (*append-only*). **Tetap menjaga tepat 17 sheet kanonik.**
- **Preset mapping kustom (Fase 6)**: Disimpan di sheet **`CONFIG`** eksisting dengan prefiks `config_key` = `IMPORT_MAPPING_PRESET::{presetId}` (JSON metadata + peta kolom, soft delete `{ deleted: true }`).

### 4.13 `AUDIT_LOG` (*Append-Only*)
Kolom: `audit_id` (PK), `timestamp`, `actor_username`, `actor_role`, `action_type` (`LOGIN`, `LOGIN_FAILED`, `LOGOUT`, `CREATE`, `UPDATE`, `IMPORT`, `VERIFY`, `UPLOAD_DOC`, `FINALIZE`, `REOPEN`, `PERIOD_CHANGE`, `RBAC_CHANGE`, `USER_CHANGE`, `EXPORT`), `entity_type`, `entity_id`, `nip`, `process_type`, `period_id`, `field_name`, `old_value`, `new_value`, `reason`, `request_id`.

### 4.14 `NOTIFICATIONS`
Kolom: `notification_id` (PK), `recipient_username`, `recipient_role`, `event_type` (`DATA_BARU`, `PERMINTAAN_VERIFIKASI`, `DOKUMEN_KURANG`, `PERLU_PERBAIKAN`, `FINALISASI`, `PERIODE_DITUTUP`, `REOPEN_REQUEST`), `title`, `message`, `entity_type`, `entity_id`, `period_id`, `is_read`, `read_at`, `created_at`.

### 4.15 `CONFIG`
Nilai awal yang disetujui untuk seeding `DB_Initializer.gs`:

| `config_key` | `config_value` | Keterangan |
| --- | --- | --- |
| `APP_TIMEZONE` | `Asia/Jakarta` | Zona waktu WIB (+07:00) |
| `MAX_UPLOAD_MB` | `10` | Batas maksimum upload file (`OPEN-07`) |
| `ALLOWED_MIME_TYPES` | `application/pdf,image/jpeg,image/png` | Format diizinkan (`OPEN-07`) |
| `DOC_ARCHIVE_MODE` | `SOFT_ARCHIVE` | Arsip lunak saat penggantian dokumen (`OPEN-07`) |
| `ENABLE_EMAIL_NOTIFICATIONS` | `false` | Notifikasi email lanjutan opsional (`OPEN-08`) |
| `SESSION_TTL_SECONDS` | `21600` | Masa aktif sesi token (6 jam) |
| `SLA_DAYS_BEFORE_TMT` | `""` | `[NEEDS CONFIRMATION — OPEN-05-SLA]` |

### 4.16 `DOCUMENT_TYPES`
6 tim verifikator (`BMNP`, `INSPEKTORAT`, `BPK`, `PUSDATIN`, `BKPUK`, `BAGIAN_GAJI`) + `SK_MUTASI` (`MUKESRA`) + `SK_KP` (`MUKESRA`, `[OPEN-02]`). Kolom: `document_type_code` (PK), `team_code`, `document_name`, `process_types`, `is_required_default`, `sort_order`.

### 4.17 `STATUS_REFERENCE`
Kolom: `category`, `code`, `label`, `badge_variant`, `sort_order`, `is_active`, `description`.

---

## 5. Pemetaan Resmi Sumber Data Import Pensiun (`OPEN-04` — `ACCEPTED`)

Berdasarkan keputusan resmi pengguna (`OPEN-04`), **`SIMPEG 26112026` BUKAN sumber utama `TMT Pensiun`**:

| Atribut | Sumber Data Utama Resmi | Kolom Excel Sumber | Keterangan |
| --- | --- | --- | --- |
| **NIP** | **Nominatif Data Pensiun** | `NIP` (Sheet `Monev Pemberhentian` / Nominatif) | Identitas & daftar utama pegawai pensiun (TEXT 18 digit) |
| **Nama** | **Nominatif Data Pensiun** | `NAMA` | Nama pegawai |
| **Jenis Pemberhentian** | **Nominatif Data Pensiun** | `JENIS PEMBERHENTIAN` | Mengikuti nilai pada nominatif |
| **TMT Pensiun** | **Nominatif Data Pensiun** | `TMT PENSIUN` | Tanggal pensiun utama (dasar `period_id` Bulan TMT) |
| **No. HP** | **SIMPEG** | `NOMOR HP` (kol `AK`, `SIMPEG 26112026`) | Kontak pegawai |
| **Unit Kerja** | **SIMPEG** | `NAMA SATKER` (kol `AI`, `SIMPEG 26112026`) | Unit kerja pegawai |
| **LKSDM** | **SIMPEG** | `KAWASAN SDM` (kol `AO`, `SIMPEG 26112026`) | Kode LKSDM (`'1'`–`'8'`) dari SIMPEG |
| **Instansi Asal** | **Eks-Instansi** | `INSTANSI ASAL SEBELUM BRIN` (kol `R`, `eks-instansi`) | Riwayat instansi asal sebelum BRIN |
| **No. SK Pensiun** | **Inbox SIASN – SIASN Pemberhentian** | `No SK` (kol `P`, `SIASN_PEMBERHENTIAN`) | Nomor SK pemberhentian |

*(Temuan Template Lama: Pada sheet `Mutasi 2027` di `DATA NOMINATIF TAHUN 2027.xlsx`, kolom 12 `DOKUMEN SK MUTASI` masih memuat rumus sisa salinan `VLOOKUP` ke `SIASN_PEMBERHENTIAN`; pada aplikasi web kolom ini diperbaiki menjadi upload/link dokumen SK Mutasi sesungguhnya.)*

---

## 6. Audit Kolom Utama vs Kolom Tambahan (`_`) — `MASTER_PENSIUN` & `MASTER_MUTASI` *(Status: `EXECUTED` di `DB_Schema.gs`)*

> **Status Eksekusi (28 Des 2026):** Atas persetujuan eksplisit pengguna, **5 kolom legacy** (`jenis_detail_siasn`, `status_usulan_siasn`, `tmt_berhenti`, `no_pertek` pada `MASTER_PENSIUN`; `no_sk_mutasi` pada `MASTER_MUTASI`) telah **dihapus fisik dari `DB_Schema.gs`, backend, frontend, dan test**. Untuk menghapus 5 kolom tersebut secara fisik dari Spreadsheet `DB_MUKESRA_DEV` nyata, jalankan fungsi **`runDropLegacyColumnsDev()`** dari Apps Script Editor DEV (menghapus dari kanan ke kiri + menerapkan ulang format Plain Text `'@'` + idempoten + ditolak di `PROD`).

### 6.1 Kolom Utama Bisnis (Acuan UI & Checklist Mapping)
- **`MASTER_PENSIUN` (10 kolom utama):** `NO` *(nomor urut UI)*, `NIP`, `NAMA`, `NO HP`, `JENIS PEMBERHENTIAN`, `TMT PENSIUN`, `INSTANSI ASAL`, `UNIT KERJA`, `LKSDM`, `NO SK PENSIUN`.
- **`MASTER_MUTASI` (12 kolom utama):** `NO` *(nomor urut UI)*, `NIP`, `NAMA`, `NO HP`, `JABATAN`, `INSTANSI PENERIMA`, `TMT MUTASI`, `TMT SK PEMBERHENTIAN`, `INSTANSI ASAL`, `UNIT KERJA EXISTING`, `LKSDM`, `DOKUMEN SK MUTASI` (`sk_mutasi_url`).

### 6.2 Hasil Audit Kolom Tambahan pada `MASTER_PENSIUN` (20 kolom non-utama)
| Kolom | Kategori | Dipakai Oleh / Fungsi | Rekomendasi |
| --- | --- | --- | --- |
| `record_id`, `pegawai_id`, `period_id`, `process_type` | Teknis Inti | Primary/Foreign Key, composite key `(period_id, process_type, nip)`, `DB_Lock`, `RBAC_Guard`, `Master_*`, `Import_*` | **WAJIB DIPERTAHANKAN** |
| `record_status`, `finalized_at`, `finalized_by`, `reopen_reason` | Teknis Workflow | Kunci `FINAL`, audit finalisasi/reopen (`OPEN-05`), `RBAC_Guard`, `Component_Table`, `Import_Validator` | **WAJIB DIPERTAHANKAN** |
| `source_record_id`, `data_source` | Teknis Lineage | Carry-forward antar-periode (`OPEN-05`) & penanda sumber `MANUAL`/`IMPORT` | **WAJIB DIPERTAHANKAN** |
| `created_at`, `created_by`, `updated_at`, `updated_by`, `version` | Teknis Audit & Lock | Audit trail & optimistic concurrency locking (`DB_Lock`/`DB_Repository`) | **WAJIB DIPERTAHANKAN** |
| `keterangan` | Catatan Operasional | Form manual `Page_Pensiun.html`, `Master_Pensiun.gs`, `RBAC_Guard` | **PERTAHANKAN (Opsional UI)** |
| `jenis_detail_siasn`, `status_usulan_siasn`, `tmt_berhenti`, `no_pertek` | Tambahan SIASN | Sebelumnya hanya dipetakan dari preset `BUILTIN-SIASN-PENSIUN` & `Master_Pensiun.gs`; **tidak dipakai** di verifikasi/RBAC/audit | **`DIHAPUS FISIK`** *(28 Des 2026 — jalankan `runDropLegacyColumnsDev()` di Spreadsheet DEV)* |

### 6.3 Hasil Audit Kolom Tambahan pada `MASTER_MUTASI` (18 kolom non-utama)
| Kolom | Kategori | Dipakai Oleh / Fungsi | Rekomendasi |
| --- | --- | --- | --- |
| `record_id`, `pegawai_id`, `period_id`, `process_type` | Teknis Inti | Primary/Foreign Key, composite key, `DB_Lock`, `RBAC_Guard`, `Master_Mutasi`, `Import_*` | **WAJIB DIPERTAHANKAN** |
| `record_status`, `finalized_at`, `finalized_by`, `reopen_reason` | Teknis Workflow | Kunci `FINAL`, workflow finalisasi/reopen (`OPEN-05`), `RBAC_Guard` | **WAJIB DIPERTAHANKAN** |
| `source_record_id`, `data_source` | Teknis Lineage | Carry-forward antar-periode & penanda sumber `MANUAL`/`IMPORT` | **WAJIB DIPERTAHANKAN** |
| `sk_mutasi_doc_id` | Teknis Dokumen | Foreign Key ke `DOCUMENT_RECORDS.document_id` (Fase 7 upload SK Mutasi ke Drive) | **WAJIB DIPERTAHANKAN** |
| `created_at`, `created_by`, `updated_at`, `updated_by`, `version` | Teknis Audit & Lock | Audit trail & optimistic concurrency locking (`DB_Lock`/`DB_Repository`) | **WAJIB DIPERTAHANKAN** |
| `keterangan` | Catatan Operasional | Form manual `Page_Mutasi.html`, `Master_Mutasi.gs`, `RBAC_Guard` | **PERTAHANKAN (Opsional UI)** |
| `no_sk_mutasi` | Tambahan Opsional | Sebelumnya terpisah dari `sk_mutasi_url` / `DOKUMEN SK MUTASI`; kini digantikan oleh `sk_mutasi_url` & `sk_mutasi_doc_id` | **`DIHAPUS FISIK`** *(28 Des 2026 — jalankan `runDropLegacyColumnsDev()` di Spreadsheet DEV)* |


---

## Pembaruan Fase 7 — Status Verifikasi 5 Nilai & Struktur Folder Google Drive Privat (2026-12-29)

- Tidak ada sheet baru maupun penghapusan kolom pada 17 sheet kanonik `DB_MUKESRA`. Seluruh fitur Fase 7 menggunakan kembali **`VERIFICATION_RECORDS`**, **`DOCUMENT_RECORDS`**, **`AUDIT_LOG`**, dan **`NOTIFICATIONS`**.
- **5 Status Verifikasi Standar** pada `VERIFICATION_RECORDS.derived_status`: `BELUM_DIVERIFIKASI` (`Belum Diverifikasi`), `DALAM_PROSES` (`Dalam Proses`), `PERLU_PERBAIKAN` (`Perlu Perbaikan`), `TERVERIFIKASI` (`Terverifikasi`), dan `TIDAK_BERLAKU` (`Tidak Berlaku`).
- **Riwayat Perubahan & Perbaikan** direkonstruksi dari `AUDIT_LOG` (append-only) melalui `entity_id` (`verification_id` / `record_id`) tanpa menimpa catatan lama.
- **Struktur Folder Google Drive Privat** di bawah `ScriptProperties.DRIVE_ROOT_FOLDER_ID`:
  `{ROOT}/{Jenis_Layanan}/{Kode_Tim}/{Tahun_TMT}/{NIP}/{Layanan}_{Tim}_{NIP}_{Timestamp}_{NamaFile}`
  Seluruh folder & file wajib disetel `DriveApp.Access.PRIVATE` + `DriveApp.Permission.NONE`.

---

## Pembaruan Fase 8 — Penyelarasan `PERIODS`, `PERIOD_SNAPSHOTS`, Deteksi Otomatis, & Periode Kerja Fleksibel (2026-12-30)

- **Tidak ada sheet baru maupun perubahan kolom** pada 17 sheet kanonik `DB_MUKESRA`. Seluruh fitur Fase 8 menggunakan kembali **`PERIODS`** (wadah periode kerja: `PRD-YYYY-MM`, `PRD-YYYY-Q#`, `PRD-YYYY-S#`, `PRD-YYYY-ALL`, `PRD-ALL`, maupun rentang kustom lintas tahun **`PRD-YYYYMM-YYYYMM`**), **`CONFIG`** (`PERIOD_SCOPE::{periodId}` menyimpan `{ scopeType, year, startYear, endYear, startMonth, endMonth, quarter, semester }`), **`PERIOD_SNAPSHOTS`** (`SNP-{period_id}-XXX`), **`AUDIT_LOG`**, serta kolom `period_id` (selalu bulan TMT `PRD-YYYY-MM`), `source_record_id`, dan `data_source` (`'CARRY_FORWARD'`) di `MASTER_PENSIUN`, `MASTER_MUTASI`, dan `MASTER_KP`.
- **Format `PERIODS.label`**: Ditetapkan bertipe `DB_COLUMN_TYPES.TEXT` (Plain Text `'@'`) dan selalu dibentuk ulang dari `(tahun, bulan)` menggunakan nama bulan Indonesia baku (`April`, `September`, `November` aman dari auto-parsing `Date` Google Sheets).
- **Deteksi Otomatis Periode**: `getPeriodList` memindai seluruh `PRD-YYYY-MM` dari `MASTER_PENSIUN`, `MASTER_MUTASI`, dan `MASTER_KP` ke dalam `detectedOptions` (`months`, `quarters`, `semesters`, `years`, `allSummary`). `activateWorkPeriod` melakukan auto-upsert & aktivasi 1-klik tanpa mewajibkan pembuatan manual.
- **Aturan *Carry Forward* (`OPEN-05`)**:
  - Default mengecualikan record berstatus `FINAL` (dan selalu mengecualikan `VOID`).
  - Idempoten berdasarkan pasangan `(targetPeriodId, process_type, nip)` maupun `source_record_id`.
  - Pointer dokumen aktif (`DOCUMENT_RECORDS.is_current === true`) dikloning metadatanya ke `document_id` baru milik record tujuan (merujuk `drive_file_id` & `document_url` yang sama) agar penggantian/*soft-archive* dokumen di periode tujuan tidak pernah memodifikasi dokumen periode asal.
- **Snapshot Akhir Periode (`PERIOD_SNAPSHOTS.summary_json`)**: Menyimpan agregat non-PII (`totalRecords`, `uniqueNipCount`, `overall`, `byProcess`, dan capaian 6 tim `byTeam`: `diunggah`, `dalamProses`, `belumAda`, `tidakDiterbitkan`, `perluPerbaikan`, `completionPercent`).
- **Sinkronisasi Data Eksisting Fase 6/7**: `syncPeriodsFromData` mendaftarkan otomatis setiap `period_id` valid dari tabel proses yang belum ada di `PERIODS` tanpa mengubah baris master/verifikasi.

---

## Pembaruan Fase 10 — Operasional `NOTIFICATIONS`, `AUDIT_LOG` Append-Only, & Kunci Digest `CONFIG` (`IMPLEMENTED`, 2026-12-30)

- **Zero Schema Migration**: Tetap menggunakan **17 sheet kanonik `DB_MUKESRA`** tanpa penambahan atau penghapusan kolom.
- **`NOTIFICATIONS`**:
  - Mendukung kategori `REVISION_REQUESTED`, `VERIFICATION_UPDATED`, `DOCUMENT_UPLOADED`, `RECORD_LOCKED`, `RECORD_REOPENED`, `PERIOD_CHANGED`, `IMPORT_COMPLETED`, `IMPORT_ERROR`, `SECURITY_ALERT`, `SYSTEM_REMINDER`.
  - Anti-duplikasi retry berbasis jendela waktu default **10 menit** (menggunakan perbandingan timestamp WIB terhadap `(recipient_username, recipient_role, event_type, entity_id, period_id, title)`).
  - Isolasi lintas 6 tim verifikator ditegakkan di backend (`isNotificationVisibleToSession_`): `VERIFIKATOR_*` tidak dapat melihat tag tim lain (`[INSPEKTORAT]`, dll.) maupun `SECURITY_ALERT`/`IMPORT_ERROR` yang bukan ditujukan ke dirinya.
- **`AUDIT_LOG` (Append-Only & Redaksi Sensitif)**:
  - Tetap menolak seluruh operasi update/soft-delete di `DB_Repository.gs`.
  - `Verification_Workflow.gs` diselaraskan ke kolom kanonik `AUDIT_LOG` (menghapus kolom non-skema `actor_user_id`).
  - `Audit_Logger.gs` menyamarkan otomatis field `password/salt/secret/token/cookie/authorization/api_key/base64/drive_file_id/credential` menjadi `'[TERSAMARKAN]'` dan URL Google Drive mentah menjadi `'[Tautan Drive Privat Tersamarkan]'`.
- **`CONFIG`**: Kunci baru opsional **`LAST_DAILY_REMINDER_DIGEST_DATE`** (`YYYY-MM-DD` WIB) untuk memastikan fungsi opsional `runDailyReminderDigestOptional()` bersifat idempotent (1×/hari tanpa mengirim email keluar; upsert dilindungi `withDbScriptLock` sejak Fase 11 `11.5`).

---

## Verifikasi Skema & Integritas Fase 11 (`11.3`–`11.5`, 2026-12-31)

- **17 sheet kanonik tervalidasi**: `validateDatabaseSchema()` dan `getDatabaseHealthReport()` lulus (`healthy: true`, `securityIssueCount: 0`, tanpa kebocoran Spreadsheet ID mentah).
- **Plain Text (`@`) terkonfirmasi**: `nip`, `no_hp`, `lksdm` di `MASTER_PEGAWAI` serta `label` di `PERIODS` (mencegah auto-parse `Date` Google Sheets pada `April`, `September`, `November`; pemulihan via `repairPeriodLabels`).
- **Sheet kerja sementara Import**: `_IMPORT_STAGING_CHUNKS` & `_IMPORT_ROLLBACK_LOG` digunakan oleh `Import_Service.gs` secara internal (tidak mengubah 17 sheet kanonik; staging dibersihkan otomatis pasca commit/cancel).
