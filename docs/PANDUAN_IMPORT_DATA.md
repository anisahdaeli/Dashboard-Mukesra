# Panduan Operasional Import & Rekonsiliasi Data — Dashboard Mukesra BRIN (Damus)

| Informasi | Keterangan |
| --- | --- |
| **Versi Panduan** | `1.0.0` (sinkron dengan kode aktual `Page_Import.html`, `Script_Import.html`, `Import_Service.gs`, `Import_Reconciliation.gs`, `Import_Validator.gs`, dan RBAC terbaru) |
| **Menu Aplikasi** | Sidebar **Data & Import** → **Import & Rekonsiliasi** |
| **Tab di Halaman** | **Panduan Import** (wizard 4 langkah) · **Riwayat Import** |
| **Format File Resmi** | **Hanya `.xlsx`** (maks. **25 MB**, **25.000 baris/file**, **50.000 baris/batch**, maks. **6 file/batch**). File `.csv` **tidak didukung** oleh validasi parser aktual. |
| **Strategi Default** | **Non-destructive Upsert** — baris di database yang tidak muncul di file unggahan **tidak pernah ikut terhapus**. |

---

## 1. Tabel Ringkasan Cepat (Cheat Sheet)

| Situasi Operasional | Target Data | Checkbox `Hanya perbarui data NIP yang sudah ada` | Case & File Testing |
| --- | --- | :---: | --- |
| Upload data pegawai pertama kali (database masih kosong) | `Master Pegawai` | Tidak dicentang (default) | **Case 1** — `01_import_awal_master.xlsx` |
| File berisi gabungan NIP baru dan NIP yang sudah ada | `Master Pegawai` / proses | Tidak dicentang (default) | **Case 2** — `02_campuran_nip_baru_dan_lama.xlsx` |
| Hanya ingin memperbarui 1–3 kolom tertentu tanpa mengosongkan kolom lain | `Master Pegawai` / proses | **Dicentang** | **Case 3** — `03_partial_update_kolom_tertentu.xlsx` |
| Satu file Excel memiliki NIP ganda (identik atau beda 1 kolom) | `Master Pegawai` / proses | Tidak dicentang (default) | **Case 4** — `04_duplikat_dalam_satu_file.xlsx` |
| NIP sama muncul di bulan TMT berbeda atau layanan berbeda (`Mutasi`/`KP`) | `Master Pensiun` / `Master Mutasi` / `Master KP` | Tidak dicentang (default) | **Case 5** — `05_periode_atau_layanan_berbeda.xlsx`, `05b_...`, `05c_...` |
| File memiliki ≥ 30 kolom dan/atau nama header tidak sama dengan Damus | `Master Pegawai` / proses | Tidak dicentang (default) | **Case 6** — `06_kolom_banyak_header_beda.xlsx` |
| Sebagian baris valid dan sebagian error (NIP ≠ 18 digit, nama kosong, HP/tanggal salah) | `Master Pegawai` / proses | Tidak dicentang + radio error | **Case 7** — `07_campuran_valid_dan_error.xlsx` |
| File memuat NIP berstatus `FINAL` atau berada di periode terkunci (`DITUTUP`/`ARSIP`) | `Master Pensiun` / proses | Sesuai kebutuhan (terkunci otomatis `SKIP`) | **Case 8** — `08_pensiun_record_final_atau_periode_terkunci.xlsx` |
| Salah memilih dropdown `Target Data / Entitas Damus` sebelum simpan | Semua target | Batal di Langkah 4 (**Batalkan Batch**) atau **Hapus** (Rollback) di Riwayat | **Case 9** — `09_salah_target_master.xlsx` |
| Tidak sengaja mengunggah file yang persis sama dua kali | Semua target | Otomatis `MATCHED_SAME` → `SKIP` (idempoten) | **Case 10** — unggah ulang `01_import_awal_master.xlsx` |
| Record pernah ditambah/diedit manual atau jadwal TMT Pensiun direvisi | `Master Pensiun` | Tidak dicentang (default) | **Case 11** — `10_revisi_tmt_pensiun_dan_update_manual.xlsx` |
| Pegawai dihilangkan dari file baru / nominasi ingin dibatalkan permanen | `Master Pensiun` / `Mutasi` / `KP` | Import tidak menghapus data lama; hapus lewat tombol **Hapus** di halaman Master | **Case 12** — tanpa file khusus (aksi di tabel Master) |

---

## 2. Tabel Inventaris File Testing

Seluruh file pecahan disimpan di folder `Contoh dokumen Pensiun/testing_import/`. **File asli di `Contoh dokumen Pensiun/` tidak diubah atau ditimpa.**

| Nama File (`Contoh dokumen Pensiun/testing_import/`) | Baris Header | Jumlah Baris Data | Jml Kolom | Target Uji | Cakupan Case | Catatan Variasi Data |
| --- | :---: | :---: | :---: | --- | --- | --- |
| `01_import_awal_master.xlsx` | Baris 2 | 30 | 45 | `Master Pegawai` | Case 1 & Case 10 | 30 baris bersih pertama, seluruh NIP 18 digit tersimpan sebagai teks (0 notasi ilmiah). |
| `02_campuran_nip_baru_dan_lama.xlsx` | Baris 2 | 30 | 45 | `Master Pegawai` | Case 2 | 5 NIP lama identik, 5 NIP lama dengan nilai berubah, 20 NIP baru. |
| `03_partial_update_kolom_tertentu.xlsx` | Baris 1 | 10 | 4 | `Master Pegawai` | Case 3 | Hanya kolom `NIP`, `NAMA SATKER`, `NOMOR HP`, `TMT GOLONGAN`. |
| `04_duplikat_dalam_satu_file.xlsx` | Baris 2 | 10 | 45 | `Master Pegawai` | Case 4 | 3 NIP duplikat dalam satu file (identik pada baris 4/7 & 8/11/12; beda `NAMA SATKER` pada baris 5/9). |
| `05_periode_atau_layanan_berbeda.xlsx` | Baris 1 | 12 | 12 | `Master Pensiun` | Case 5 | Mencakup TMT `Februari`, `April`, `Mei`, `Juli`, `September`, `November` 2027, & `Januari` 2028. |
| `05b_periode_berbeda_nip_sama.xlsx` | Baris 1 | 6 | 12 | `Master Pensiun` | Case 5 | NIP sama dari file `05` dengan TMT bergeser (`April`, `Juni`, `Juli`, `September` 2027). |
| `05c_layanan_mutasi_nip_sama.xlsx` | Baris 1 | 4 | 5 | `Master Mutasi` | Case 5 | NIP sama dari file `05` diuji pada layanan `Master Mutasi` (`Februari` & `April` 2027). |
| `06_kolom_banyak_header_beda.xlsx` | Baris 2 | 8 | 55 | `Master Pegawai` | Case 6 | 7 nama header diubah + 10 kolom ekstra (`KOLOM EKSTRA 01`–`10`) → total 55 kolom. |
| `07_campuran_valid_dan_error.xlsx` | Baris 2 | 12 | 45 | `Master Pegawai` | Case 7 | Baris valid + error terkontrol: NIP 17 digit (baris Excel 11), `NAMA PEGAWAI` kosong (baris 12), `NOMOR HP` non-angka `0812-ABCD` (baris 14). |
| `08_pensiun_record_final_atau_periode_terkunci.xlsx` | Baris 1 | 6 | 12 | `Master Pensiun` | Case 8 | NIP dari bulan `Februari`, `April`, `Juli`, `September`, `November` 2027 untuk diuji terhadap record `FINAL` / periode `DITUTUP`/`ARSIP`. |
| `09_salah_target_master.xlsx` | Baris 1 | 5 | 12 | Salah target | Case 9 | Format `Master Pensiun` (12 kolom, TMT `1 Februari 2027`) untuk simulasi salah pilih target `Master KP` / `Master Mutasi`. |
| `10_revisi_tmt_pensiun_dan_update_manual.xlsx` | Baris 1 | 5 | 12 | `Master Pensiun` | Case 11 | 5 NIP dari file `05` dengan revisi TMT ke `1 April 2027`, `1 September 2027`, dan `1 November 2027` serta pembaruan kolom satuan kerja (NIP & TMT bertipe teks `@`). |

> **Sumber asli di `Contoh dokumen Pensiun/` (tidak diubah):**
> `01 - 16-12-2026_Nominatif_pegawai.xlsx` (12.187 baris data, 45 kolom, header baris 2),
> `02 - 17 DES 26-Nominatif Pensiun  2027.xlsx` (503 baris data, 12 kolom, header baris 1),
> `03 - Nominatif_pegawai_2026-11-25 - eks instansi asal.xlsx` (12.238 baris data, 26 kolom, header baris 6),
> `04 - SIASN Pemberhentian.xlsx` (552 baris data, 22 kolom, header baris 4), dan
> `6. Pemberhentian_Usulan_Juni 26.xlsx` (94 baris data, 22 kolom, header baris 4).

---

## 3. Catatan Hak Akses (RBAC)

| Role | `Import & Rekonsiliasi` (Semua Target) | Lihat Master (`Pegawai`/`Pensiun`/`Mutasi`/`KP`) | Tambah Manual, Edit, & Hapus Permanen Nominasi |
| --- | :---: | :---: | :---: |
| **`SUPER_ADMIN`** | Diizinkan | Diizinkan | Diizinkan |
| **`ADMIN`** | Diizinkan | Diizinkan | Diizinkan |
| **`TIM_MUKESRA`** | **Ditolak** (menu disembunyikan & API `RBAC_FORBIDDEN`) | **Hanya Baca (Read-Only)** | **Ditolak** (UI disembunyikan & API `RBAC_FORBIDDEN`) |
| **6 Role Verifikator** (`BMNP`, `INSPEKTORAT`, `BPK`, `PUSDATIN`, `BKPUK`, `GAJI`) | **Ditolak** | **Hanya Baca** (data kontak sensitif disaring) | **Ditolak** |

> Kebijakan ini ditegakkan di dua sisi: antarmuka (sidebar/tombol/route guard) **dan** backend (`RBAC_Permissions.gs`, `RBAC_Service.gs`, `RBAC_Guard.gs`, `Import_Service.gs`, serta seluruh handler `Master_*.gs`).

---

## 4. Prosedur Wizard 4 Langkah (Referensi Label Aktual)

1. **Langkah 1 — Unggah & Baca File**: pilih `Target Data / Entitas Damus`. Sistem memakai **1 alur otomatis (*Upsert Non-Destructive*)** — NIP baru otomatis ditambah dan NIP yang cocok otomatis diperbarui. Centang **`Hanya perbarui data NIP yang sudah ada`** hanya jika ingin *partial update* (melewatkan NIP baru). Atur opsi **`Lengkapi kolom kosong dari Master Pegawai`** bila perlu, klik **`Pilih File Excel (.xlsx)`**, lalu klik **`Lanjut ke Pemetaan Kolom`**.
2. **Langkah 2 — Pemetaan Kolom**: gunakan **`Deteksi Otomatis Semua`** atau **`Templat Pemetaan`**, cari header lewat kotak **`Cari nama kolom file Excel (berlaku ke semua daftar kolom)...`**, lalu klik **`Jalankan Pencocokan & Pratinjau`**.
3. **Langkah 3 — Pratinjau & Konflik**: tinjau KPI, filter status (`Data Baru`, `Sama (Tidak Berubah)`, `Konflik Data`, `Tidak Ditemukan di DB`, `Duplikat Lintas File`, `Duplikat Dalam File`, `Tidak Valid (Error)`), tentukan keputusan per baris atau tombol massal, pilih radio penanganan error bila muncul, lalu klik **`Lanjut ke Konfirmasi Simpan`**.
4. **Langkah 4 — Simpan & Riwayat**: isi `Catatan Persetujuan / Riwayat Import`, cek opsi penyimpanan (`Buat otomatis baris Master Pegawai untuk NIP baru`, `Mode ketat (batalkan simpan bila ada baris tidak valid)`), lalu klik **`Konfirmasi & Simpan Import`**.

---

## 5. Skenario Operasional Lengkap (Case 1 – Case 12)

### Case 1 — Import Data Awal (Database Masih Kosong)

1. **Kondisi Awal, File Testing, & Contoh Isi File**
   - Sheet `MASTER_PEGAWAI` masih kosong (atau belum memuat 30 NIP pertama).
   - File testing: `Contoh dokumen Pensiun/testing_import/01_import_awal_master.xlsx` (header baris 2, 45 kolom, 30 baris data).
   - Contoh struktur kolom (nilai ilustratif non-PII):

   | NO. | NAMA PEGAWAI | NIP | TGL. LAHIR | TGL. PENSIUN | NAMA SATKER | NOMOR HP | KAWASAN SDM |
   | --- | --- | --- | --- | --- | --- | --- | --- |
   | 1 | Pegawai Contoh A | `197204302000032001` | `1972-04-30` | `2042-05-01` | Pusat Riset Contoh A | `081200000001` | 4 |
   | 2 | Pegawai Contoh B | `199310012020121011` | `1993-10-01` | `2051-11-01` | Pusat Riset Contoh B | `081200000002` | 1 |

2. **Langkah-Langkah Klik Demi Klik**
   1. Login sebagai `ADMIN` atau `SUPER_ADMIN` → klik sidebar **Import & Rekonsiliasi** → tab **Panduan Import**.
   2. Pada `Target Data / Entitas Damus`, pilih **`Master Pegawai`**.
   3. Biarkan checkbox **`Hanya perbarui data NIP yang sudah ada`** **tidak dicentang** (default *Upsert Non-Destructive*).
   4. Klik **`Pilih File Excel (.xlsx)`** → pilih `01_import_awal_master.xlsx`. Pastikan `Baris Header` terdeteksi otomatis **`2`** (bisa diubah manual bila perlu).
   5. Klik **`Lanjut ke Pemetaan Kolom`**.
   6. Karena file memiliki 45 kolom, klik **`Deteksi Otomatis Semua`**, lalu ketik kata kunci (mis. `NIP`, `SATKER`, `HP`, `LKSDM`) pada **`Cari nama kolom file Excel (berlaku ke semua daftar kolom)...`** untuk memverifikasi kolom terpetakan.
   7. Klik **`Jalankan Pencocokan & Pratinjau`**.
   8. Pastikan seluruh 30 baris berstatus **`NEW`** dengan keputusan default **`INSERT (Tambah Baru)`**.
   9. Klik **`Lanjut ke Konfirmasi Simpan`** → isi `Catatan Persetujuan / Riwayat Import` (mis. `Import awal Master Pegawai batch DEV`) → klik **`Konfirmasi & Simpan Import`**.

3. **Hasil yang Diharapkan di Database & UI**
   - `MASTER_PEGAWAI`: +30 baris baru (`data_source = 'IMPORT_EXCEL'`), seluruh NIP 18 digit tersimpan sebagai teks.
   - `IMPORT_LOG`: 1 baris berstatus `COMMITTED` (`ModeError=VALID_ONLY`, `Inserted=30, Updated=0, Skipped=0`).
   - `CacheService` di-invalidate dan `data_version` bertambah otomatis.
   - `AUDIT_LOG`: 1 entri ringkasan batch (`action_type = 'IMPORT'`).
   - `Dashboard Utama` & `Periode Rekonsiliasi`: tidak bertambah karena `Master Pegawai` adalah tabel induk identitas, bukan transaksi layanan.

4. **Hal yang Harus Diwaspadai**
   - Jangan biarkan Excel mengubah NIP menjadi angka/notasi ilmiah (`1.97E+17`) — sistem akan menandai baris tersebut `INVALID` (`SCIENTIFIC_NOTATION_NIP`).
   - Pastikan baris header pada file ini adalah **baris 2**, bukan baris 1 yang berisi judul `UNIT KERJA`.

5. **Cara Cek Keberhasilan Setelah Simpan**
   - Buka tab **Riwayat Import** → pastikan status batch `COMMITTED` dan klik **`Detail`** untuk memeriksa ringkasan.
   - Buka menu **Master Pegawai** → pastikan total baris bertambah 30 dan cari salah satu NIP 18 digit.

---

### Case 2 — Import Data Campuran (NIP Baru + NIP Lama dalam Satu File)

1. **Kondisi Awal, File Testing, & Contoh Isi File**
   - `01_import_awal_master.xlsx` sudah tersimpan di `MASTER_PEGAWAI`.
   - File testing: `Contoh dokumen Pensiun/testing_import/02_campuran_nip_baru_dan_lama.xlsx` (header baris 2, 30 baris: **5 NIP lama identik**, **5 NIP lama berubah**, **20 NIP baru**).

   | Tipe Baris | NIP (Ilustratif) | NAMA PEGAWAI | Perubahan terhadap File `01` |
   | --- | --- | --- | --- |
   | NIP lama identik | `197204302000032001` | Pegawai Contoh A | Tidak ada perubahan |
   | NIP lama berubah | `198001012005011001` | Pegawai Contoh C | Kolom satker/HP/jabatan diperbarui ringan |
   | NIP baru | `198805122015041002` | Pegawai Contoh Baru | Belum ada di `MASTER_PEGAWAI` |

2. **Langkah-Langkah Klik Demi Klik**
   1. Masuk **Import & Rekonsiliasi** → **Panduan Import** → target **`Master Pegawai`**.
   2. Biarkan checkbox **`Hanya perbarui data NIP yang sudah ada`** **tidak dicentang** (default otomatis *Upsert Non-Destructive*: NIP baru ditambah, NIP yang sudah ada diperbarui dengan data file terbaru `USE_INCOMING`).
   3. Unggah `02_campuran_nip_baru_dan_lama.xlsx` → **`Lanjut ke Pemetaan Kolom`** → **`Deteksi Otomatis Semua`** → **`Jalankan Pencocokan & Pratinjau`**.
   4. Pada Langkah 3, gunakan filter status untuk memeriksa:
      - `Data Baru` (**20** baris `NEW`) → default `INSERT (Tambah Baru)`.
      - `Sama (Tidak Berubah)` (**5** baris `MATCHED_SAME`) → otomatis `SKIP`.
      - `Konflik Data` (**5** baris `CONFLICT`) → otomatis diset ke **`Gunakan Data Sumber Baru`** (`USE_INCOMING`), dan admin tetap dapat meng-override baris tertentu ke **`Pertahankan Data Damus`** atau **`Lewati Baris`**.
   5. Klik **`Lanjut ke Konfirmasi Simpan`** → **`Konfirmasi & Simpan Import`**.

3. **Hasil yang Diharapkan di Database & UI**
   - 20 NIP baru ditambahkan (`INSERT`), 5 NIP lama identik dilewati (`SKIP`), 5 NIP lama berubah diperbarui (`UPDATE`) sesuai keputusan. Tidak terjadi duplikasi NIP.
   - `AUDIT_LOG` mencatat ringkasan batch **dan** detail `old_value → new_value` untuk setiap record yang di-`UPDATE`.
   - `CacheService` di-invalidate dan `data_version` naik.

4. **Hal yang Harus Diwaspadai**
   - Perubahan dari file sumber tunggal langsung disiapkan sebagai `USE_INCOMING` sehingga tombol **`Lanjut ke Konfirmasi Simpan`** langsung aktif; tinjau baris `Konflik Data` bila ada nilai tertentu yang ingin tetap dipertahankan.
   - Kolom hasil kerja 6 tim verifikator (pada layanan `Pensiun`/`Mutasi`/`KP`) **tidak pernah** disentuh oleh import master.

5. **Cara Cek Keberhasilan Setelah Simpan**
   - Cek tab **Riwayat Import** (`+20 / ~5 / 5` atau sesuai keputusan konflik).
   - Cek **Master Pegawai** dan **Audit Log** untuk memastikan nilai lama → baru tercatat rapi.

---

### Case 3 — Update Sebagian Kolom Tertentu Saja (Partial Update)

1. **Kondisi Awal, File Testing, & Contoh Isi File**
   - NIP target sudah ada di `MASTER_PEGAWAI`.
   - File testing: `Contoh dokumen Pensiun/testing_import/03_partial_update_kolom_tertentu.xlsx` (header baris 1, 10 baris, hanya 4 kolom).

   | NIP | NAMA SATKER | NOMOR HP | TMT GOLONGAN |
   | --- | --- | --- | --- |
   | `196401211990031002` | Pusat Riset UJI PARTIAL A | `081319697517` | `2024-07-01` |
   | `197210012006042030` | Sekretariat Deputi Bidang ... | `08170783327` | `2021-04-01` |

2. **Langkah-Langkah Klik Demi Klik**
   1. Masuk **Import & Rekonsiliasi** → pilih **`Master Pegawai`**.
   2. Centang kotak **`Hanya perbarui data NIP yang sudah ada`** — hanya kolom yang tercentang & dipetakan yang akan diperbarui, field wajib lain seperti `NAMA PEGAWAI` tidak wajib dipetakan, dan NIP baru akan dilewati (`NOT_FOUND_IN_DB` / `SKIP`).
   4. Unggah `03_partial_update_kolom_tertentu.xlsx` → **`Lanjut ke Pemetaan Kolom`**.
   5. Pastikan hanya **`NIP`**, **`Unit Kerja / Satker`**, **`No. HP`**, dan **`TMT Golongan`** yang terpetakan/tercentang. Biarkan kolom lain tidak dicentang.
   6. Klik **`Jalankan Pencocokan & Pratinjau`**.
   7. Periksa status tiap baris: NIP yang ada berubah menjadi `CONFLICT` (`USE_INCOMING`) atau `MATCHED_SAME` (`SKIP`). Bila ada NIP yang belum terdaftar di DB, sistem menandainya dengan badge **`Tidak Ditemukan di DB`** (`NOT_FOUND_IN_DB`) dan otomatis **`SKIP`**.
   8. Klik **`Lanjut ke Konfirmasi Simpan`** → **`Konfirmasi & Simpan Import`**.

3. **Hasil yang Diharapkan di Database & UI**
   - Hanya kolom `unit_kerja`, `no_hp`, dan `tmt_golongan` yang berubah; kolom lain (`nama`, `email`, `jabatan`, `lksdm`, dst.) **tetap utuh** dan tidak dikosongkan.
   - Sel kosong di dalam file Excel juga tidak akan pernah menimpa nilai yang sudah ada di database (`nextVal !== ''`).
   - `AUDIT_LOG` mencatat rincian kolom yang berubah per record.

4. **Hal yang Harus Diwaspadai**
   - Jangan lupa mencentang **`Hanya perbarui data NIP yang sudah ada`**. Tanpa opsi itu, field wajib seperti `nama` akan diminta untuk dipetakan.
   - Gunakan filter **`Tidak Ditemukan di DB`** di Langkah 3 untuk melihat NIP yang dilewati karena tidak ada di database.

5. **Cara Cek Keberhasilan Setelah Simpan**
   - Buka salah satu pegawai hasil update di **Master Pegawai** → klik **Edit** atau **Detail** → pastikan hanya 3 kolom yang berubah dan kolom lain masih terisi lengkap.

---

### Case 4 — Data Duplikat di Dalam Satu File Import

1. **Kondisi Awal, File Testing, & Contoh Isi File**
   - File testing: `Contoh dokumen Pensiun/testing_import/04_duplikat_dalam_satu_file.xlsx` (header baris 2, 10 baris data, terdapat **3 kelompok NIP duplikat**: 2 kelompok identik & 1 kelompok berbeda `NAMA SATKER`).

   | Baris Excel | NIP (Ilustratif) | NAMA SATKER | Keterangan Variasi |
   | --- | --- | --- | --- |
   | 5 | `197011011998031002` | Pusat Riset Teknologi Bahan Bakar | Versi 1 |
   | 9 | `197011011998031002` | Pusat Riset Teknologi Bahan Bakar (VERSI-2) | Versi 2 (beda 1 kolom) |

2. **Langkah-Langkah Klik Demi Klik**
   1. Masuk **Import & Rekonsiliasi** → pilih **`Master Pegawai`** (biarkan checkbox **`Hanya perbarui data NIP yang sudah ada`** tidak dicentang).
   2. Unggah `04_duplikat_dalam_satu_file.xlsx` → **`Lanjut ke Pemetaan Kolom`** → **`Deteksi Otomatis Semua`** → **`Jalankan Pencocokan & Pratinjau`**.
   3. Pada Langkah 3, filter status **`Duplikat Dalam File`**. Seluruh baris dari NIP ganda diberi status **`DUPLICATE_IN_FILE`**, pesan error menyebutkan daftar nomor baris Excel yang bertabrakan, dan dropdown tindakan dikunci ke **`SKIP (Terkunci/Invalid)`**.
   4. Pilih salah satu dari **2 Radio Button penanganan error**:
      - **`Simpan Data Valid Saja (Lewati Error)`** *(default, direkomendasikan)* → hanya baris non-duplikat yang masuk; perbaiki baris duplikat di file Excel sumber lalu unggah ulang.
      - **`Abaikan Error & Tetap Import Semua`** → mengambil 1 baris pertama per NIP duplikat; banner peringatan kuning/oranye muncul di dekat tombol lanjut dan simpan.
   5. Klik **`Lanjut ke Konfirmasi Simpan`** → **`Konfirmasi & Simpan Import`**.

3. **Hasil yang Diharapkan di Database & UI**
   - Pada mode default **`Simpan Data Valid Saja`**, baris duplikat dilewati (`SKIP`) sehingga database bebas dari konflik versi ganda.
   - `IMPORT_LOG.summary_notes` dan `AUDIT_LOG` mencatat `ModeError=VALID_ONLY` atau `ModeError=BYPASS_ERROR` beserta `DupInFile`.

4. **Hal yang Harus Diwaspadai**
   - Untuk kasus **beda isi** seperti baris 5 vs baris 9, mode bypass akan memilih baris yang muncul lebih dulu — perbaiki file Excel terlebih dahulu agar nilai yang dipilih benar-benar sesuai.

5. **Cara Cek Keberhasilan Setelah Simpan**
   - Cek tab **Riwayat Import** → klik **`Detail`** → pastikan `Mode Import`, `Abaikan Error`, dan statistik `+ / ~ / Skip` sesuai mode radio yang dipilih.

---

### Case 5 — Import Data Pegawai yang Sama pada Periode / Layanan Berbeda

1. **Kondisi Awal, File Testing, & Contoh Isi File**
   - File testing:
     - `05_periode_atau_layanan_berbeda.xlsx` (12 baris `Master Pensiun`, TMT mencakup `Februari`, `April`, `Mei`, `Juli`, `September`, `November` 2027, dan `Januari` 2028)
     - `05b_periode_berbeda_nip_sama.xlsx` (6 baris NIP sama dari `05` dengan TMT bergeser)
     - `05c_layanan_mutasi_nip_sama.xlsx` (4 baris NIP sama dari `05` untuk target `Master Mutasi`)

   | File | Contoh NIP | Kolom TMT | Bulan / `period_id` Otomatis |
   | --- | --- | --- | --- |
   | `05` | `196201311989031003` | `1 Februari 2027` | `PRD-2027-02` |
   | `05b` | `196201311989031003` | `1 April 2027` | `PRD-2027-04` |
   | `05c` | `196201311989031003` | `1 Februari 2027` | `PRD-2027-02` (sheet `MASTER_MUTASI`) |

2. **Langkah-Langkah Klik Demi Klik**
   1. **Tahap A (`Master Pensiun` awal)**: unggah `05_periode_atau_layanan_berbeda.xlsx` → target **`Master Pensiun`** (checkbox **`Hanya perbarui data NIP yang sudah ada`** tidak dicentang) → petakan `NIP`, `Nama`, `TMT Pensiun`, `Satuan Kerja` (dan pilih **Nilai Default File** untuk `jenis_pemberhentian` bila file tidak memiliki kolomnya, atau biarkan fallback `Perlu Ditinjau`) → simpan.
   2. **Tahap B (`Master Pensiun` beda bulan TMT)**: unggah `05b_periode_berbeda_nip_sama.xlsx` → target **`Master Pensiun`**. Karena satu pegawai umumnya pensiun satu kali, sistem menandai NIP tersebut dengan badge **`Revisi TMT (PRD-old → PRD-new)`** dan default **`Pindahkan TMT & Sinkronkan Periode (Default)`**. Admin tetap dapat mengganti opsi ke **`Buat Record Baru (Periode Baru)`** bila kasus khusus memang membutuhkan dua baris terpisah.
   3. **Tahap C (`Master Mutasi` NIP sama)**: unggah `05c_layanan_mutasi_nip_sama.xlsx` → target **`Master Mutasi`**. Untuk `Mutasi` dan `KP`, NIP yang sama di periode berbeda **tetap diproses sebagai `NEW` (Transaksi Baru)** dengan badge info **`Sudah ada di periode lain: ...`** (tanpa memindahkan atau mengubah record lama).
   4. Simpan masing-masing batch, lalu buka menu **Periode Rekonsiliasi** dan jalankan sinkronisasi bila ingin melihat daftar periode terdeteksi otomatis.

3. **Hasil yang Diharapkan di Database & UI**
   - `parseImportDateValue` membaca bulan teks Indonesia baku (`April`, `September`, `November`, dll.) ke format ISO `YYYY-MM-DD`, lalu menurunkan `period_id` (`PRD-2027-04`, `PRD-2027-09`, `PRD-2027-11`).
   - Pada **Revisi TMT `Master Pensiun`**, `period_id` diperbarui di `MASTER_PENSIUN` sekaligus disinkronkan ke `VERIFICATION_RECORDS` dan `DOCUMENT_RECORDS` milik `record_id` terkait, dan tercatat di `AUDIT_LOG`.
   - `Periode Rekonsiliasi` mendeteksi seluruh bulan TMT yang memiliki data transaksi dan menjaga label Indonesia baku.

4. **Hal yang Harus Diwaspadai**
   - Jangan pernah mengganti nama bulan menjadi angka yang tertukar format `MM/DD/YYYY` vs `DD/MM/YYYY` di Excel. Gunakan format `YYYY-MM-DD` atau teks Indonesia baku (`1 April 2027`, `1 September 2027`, `1 November 2027`).
   - Pemindahan TMT Pensiun otomatis **ditolak / di-`SKIP`** apabila record lama berstatus `FINAL` atau periode asalnya berstatus `DITUTUP`/`ARSIP`.

5. **Cara Cek Keberhasilan Setelah Simpan**
   - Buka **Master Pensiun** & **Master Mutasi** → filter berdasarkan bulan TMT / periode.
   - Buka **Periode Rekonsiliasi** → pastikan periode `April 2027`, `September 2027`, dan `November 2027` muncul sebagai teks Indonesia baku (bukan objek tanggal rusak).

---

### Case 6 — File Memiliki Kolom Sangat Banyak (≥ 30 Kolom) atau Nama Header Berbeda

1. **Kondisi Awal, File Testing, & Contoh Isi File**
   - File testing: `Contoh dokumen Pensiun/testing_import/06_kolom_banyak_header_beda.xlsx` (header baris 2, **55 kolom**, 8 baris data).
   - 7 header yang sengaja diubah: `NIP Baru`, `Jabatan Saat Ini`, `Pangkat/Gol. Ruang`, `Penempatan Terkini`, `Kontak Seluler Pegawai`, `Surel Dinas`, `Wilayah Layanan SDM` + 10 kolom ekstra `KOLOM EKSTRA 01`–`10`.

2. **Langkah-Langkah Klik Demi Klik**
   1. Masuk **Import & Rekonsiliasi** → target **`Master Pegawai`** (checkbox **`Hanya perbarui data NIP yang sudah ada`** tidak dicentang).
   2. Unggah `06_kolom_banyak_header_beda.xlsx` → **`Lanjut ke Pemetaan Kolom`**.
   3. Klik **`Deteksi Otomatis Semua`** untuk memetakan alias yang dikenali (`NIP Baru`, `Surel Dinas`, dll.).
   4. Gunakan kotak **`Cari nama kolom file Excel (berlaku ke semua daftar kolom)...`** di bagian atas Langkah 2 (mis. ketik `Penempatan`, `Kontak`, `Wilayah`, atau `Saat Ini`) untuk mempersempit pilihan di semua dropdown dari 55 kolom.
   5. Petakan kolom yang belum otomatis cocok secara manual. Biarkan `KOLOM EKSTRA 01`–`10` **tidak dipetakan** (aman diabaikan oleh sistem).
   6. (Opsional) Klik **`Simpan Templat`** agar pemetaan ini dapat dipakai ulang di bulan berikutnya lewat **`Templat Pemetaan`**.
   7. Klik **`Jalankan Pencocokan & Pratinjau`** → **`Lanjut ke Konfirmasi Simpan`** → **`Konfirmasi & Simpan Import`**.

3. **Hasil yang Diharapkan di Database & UI**
   - Hanya kolom yang dipetakan ke skema Damus yang dibaca dan disimpan; kolom ekstra tidak menimbulkan error atau menambah kolom baru di spreadsheet.
   - Templat kustom tersimpan di sheet `CONFIG` (prefiks `IMPORT_MAPPING_PRESET::`).

4. **Hal yang Harus Diwaspadai**
   - Satu kolom Excel tidak boleh dipetakan ke dua field target berbeda (`DUPLICATE_SOURCE_COLUMN_MAPPING`), dan dua kolom Excel tidak boleh dipetakan ke satu field target yang sama (`DUPLICATE_TARGET_MAPPING`).

5. **Cara Cek Keberhasilan Setelah Simpan**
   - Periksa kembali **`Templat Pemetaan`** bila Anda menyimpannya, dan pastikan nilai `unit_kerja`, `no_hp`, `email`, dan `lksdm` tampil benar di **Master Pegawai**.

---

### Case 7 — Sebagian Baris Valid & Sebagian Baris Error / Format Tidak Sesuai

1. **Kondisi Awal, File Testing, & Contoh Isi File**
   - File testing: `Contoh dokumen Pensiun/testing_import/07_campuran_valid_dan_error.xlsx` (header baris 2, 45 kolom, 12 baris data).
   - Variasi error terkontrol di dalam file:
     - Baris Excel **11**: NIP hanya **17 digit** (`19711018199203100`).
     - Baris Excel **12**: `NAMA PEGAWAI` **kosong**.
     - Baris Excel **14**: `NOMOR HP` berisi karakter huruf (`0812-ABCD`).

2. **Langkah-Langkah Klik Demi Klik**
   1. Masuk **Import & Rekonsiliasi** → target **`Master Pegawai`** (checkbox **`Hanya perbarui data NIP yang sudah ada`** tidak dicentang).
   2. Unggah `07_campuran_valid_dan_error.xlsx` → **`Lanjut ke Pemetaan Kolom`** → pastikan `NIP`, `Nama Pegawai`, dan `No. HP` terpetakan → **`Jalankan Pencocokan & Pratinjau`**.
   3. Pada Langkah 3, filter **`Tidak Valid (Error)`** untuk membaca pesan error merah pada setiap baris bermasalah.
   4. Pilih salah satu **2 Radio Button**:
      - **`Simpan Data Valid Saja (Lewati Error)`** *(default)* → hanya baris valid yang masuk; baris error otomatis `SKIP`.
      - **`Abaikan Error & Tetap Import Semua`** → bypass validasi aktif; **banner peringatan kuning/oranye** langsung tampil di dekat tombol **`Lanjut ke Konfirmasi Simpan`** (Langkah 3) maupun **`Konfirmasi & Simpan Import`** (Langkah 4).
   5. Klik **`Lanjut ke Konfirmasi Simpan`**. Jika ingin membatalkan seluruh batch apabila ada 1 saja baris invalid, centang **`Mode ketat (batalkan simpan bila ada baris tidak valid)`** (hanya berlaku saat radio bypass tidak aktif).
   6. Klik **`Konfirmasi & Simpan Import`**.

3. **Hasil yang Diharapkan di Database & UI**
   - Radio **`Simpan Data Valid Saja`**: baris valid masuk (`INSERT`), baris error dilewati (`SKIP`), `IMPORT_LOG` mencatat `ModeError=VALID_ONLY`.
   - Radio **`Abaikan Error & Tetap Import Semua`**: seluruh baris tetap diimport (kecuali `FINAL`/periode terkunci), `IMPORT_LOG` & `AUDIT_LOG` mencatat `ModeError=BYPASS_ERROR` beserta jumlah `Invalid`/`IgnoredErrors`.

4. **Hal yang Harus Diwaspadai**
   - Mode bypass sebaiknya hanya digunakan pada kondisi darurat terkontrol karena NIP 17 digit atau format HP tidak baku dapat mengganggu pencarian NIP di fitur auto-fill dan verifikasi.

5. **Cara Cek Keberhasilan Setelah Simpan**
   - Buka **Riwayat Import** → klik **`Detail`** → verifikasi kolom **`Abaikan Error`** dan ringkasan `ModeError=...` di `Catatan / Ringkasan`, serta cek **Audit Log**.

---

### Case 8 — Import Data yang Menyentuh Record Berstatus `FINAL` / Terkunci atau Periode Terkunci

1. **Kondisi Awal, File Testing, & Contoh Isi File**
   - Siapkan minimal 1 record di `Master Pensiun` yang sudah berstatus **`FINAL`** (melalui proses verifikasi 6 tim & `Finalisasi`), **atau** ubah status satu periode bulan (mis. `PRD-2027-04` atau `PRD-2027-09`) menjadi **`DITUTUP`/`ARSIP`** di menu **Periode**.
   - File testing: `Contoh dokumen Pensiun/testing_import/08_pensiun_record_final_atau_periode_terkunci.xlsx` (6 baris, header baris 1, TMT `Februari`, `April`, `Juli`, `September`, `November` 2027).

2. **Langkah-Langkah Klik Demi Klik**
   1. Masuk **Import & Rekonsiliasi** → target **`Master Pensiun`** (checkbox **`Hanya perbarui data NIP yang sudah ada`** boleh dicentang atau tidak sesuai kebutuhan).
   2. Unggah `08_pensiun_record_final_atau_periode_terkunci.xlsx` → petakan kolom → **`Jalankan Pencocokan & Pratinjau`**.
   3. Pada Langkah 3, baris yang berstatus `FINAL` atau periode asalnya terkunci:
      - Dropdown tindakannya **dikunci** ke **`SKIP (Terkunci/Invalid)`**.
      - Bahkan bila radio **`Abaikan Error & Tetap Import Semua`** dipilih, record `FINAL` dan periode terkunci **tetap dilindungi dan tidak dapat ditimpa/dipindahkan**.
   4. Jika perubahan benar-benar diperlukan:
      - Untuk record **`FINAL`**: buka **Master Pensiun** → klik tombol **`Buka Kunci`** (khusus `ADMIN`/`SUPER_ADMIN`) + isi alasan → lalu jalankan ulang import.
      - Untuk **periode terkunci** (`DITUTUP`/`ARSIP`): buka menu **Periode** → buka kembali periode terkait → lalu jalankan ulang import.

3. **Hasil yang Diharapkan di Database & UI**
   - Record `FINAL` dan record di periode terkunci **tidak berubah sedikit pun**; baris lain yang tidak terkunci tetap dapat diproses normal.
   - Jika seluruh baris valid yang dipaksa commit menyentuh periode terkunci, backend menolak dengan `PERIOD_CLOSED` atau `RECORD_FINALIZED_LOCKED`.

4. **Hal yang Harus Diwaspadai**
   - Jangan lupa mengunci kembali periode/record setelah perbaikan selesai agar laporan historis tetap konsisten.

5. **Cara Cek Keberhasilan Setelah Simpan**
   - Buka **Master Pensiun** → periksa kolom status & versi (`version`) record `FINAL` tidak berubah dan hasil verifikasi 6 tim tetap utuh.

---

### Case 9 — Import File Berbeda dari Layanan yang Dipilih / Salah Pilih Target Master

1. **Kondisi Awal, File Testing, & Contoh Isi File**
   - File testing: `Contoh dokumen Pensiun/testing_import/09_salah_target_master.xlsx` (5 baris format `Master Pensiun`, TMT `1 Februari 2027`).
   - Simulasi: admin tidak sengaja memilih target **`Master KP`** atau **`Master Mutasi`** untuk file Pensiun.

2. **Langkah-Langkah Klik Demi Klik**
   1. **Sebelum Commit (Pencegahan di Langkah 1–4)**:
      - Di Langkah 2, kolom wajib target salah (mis. `Instansi Penerima` untuk `Master Mutasi`) tidak tersedia di file → validasi memblokir lanjut ke pratinjau.
      - Bila sempat lanjut ke Langkah 4, klik tombol **`Batalkan Batch`** (menghapus staging & mengubah status `IMPORT_LOG` menjadi `CANCELLED`), atau klik **`Mulai Ulang Import / Ubah Target Data`** di kanan atas.
   2. **Sesudah Terlanjur Commit (Pemulihan)**:
      - Buka tab **Riwayat Import** di halaman **Import & Rekonsiliasi**.
      - Cari batch yang salah → klik tombol merah **`Hapus`** (`Hapus & Rollback Penuh`).
      - Isi **Alasan Rollback / Penghapusan** → konfirmasi.

3. **Hasil yang Diharapkan di Database & UI**
   - Pembatalan sebelum commit: **0 perubahan** di tabel master, status batch `CANCELLED`.
   - Rollback sesudah commit: seluruh baris `INSERT` batch tersebut dihapus kembali (termasuk 6 baris verifikasi awal yang belum disentuh), nilai lama baris `UPDATE` dipulihkan, `period_id` hasil revisi TMT dipulihkan, cache di-invalidate, dan jejak rollback dicatat ke `AUDIT_LOG`.

4. **Hal yang Harus Diwaspadai**
   - Rollback **ditolak otomatis** bila ada record hasil import yang sudah berstatus `FINAL`, sudah memiliki verifikasi/dokumen tim, atau berada di periode yang sudah terkunci.

5. **Cara Cek Keberhasilan Setelah Simpan**
   - Periksa tab **Riwayat Import** (batch `CANCELLED` atau terhapus setelah rollback) dan pastikan jumlah baris di layanan yang salah kembali ke angka semula.

---

### Case 10 — Re-Import File yang Sama (Idempotensi)

1. **Kondisi Awal, File Testing, & Contoh Isi File**
   - File `01_import_awal_master.xlsx` sudah pernah diimport dan berhasil di-`COMMIT`.
   - File testing: gunakan kembali **`01_import_awal_master.xlsx`** apa adanya (tidak perlu file duplikat).

2. **Langkah-Langkah Klik Demi Klik**
   1. Masuk **Import & Rekonsiliasi** → **`Master Pegawai`** (checkbox **`Hanya perbarui data NIP yang sudah ada`** tidak dicentang).
   2. Unggah ulang `01_import_awal_master.xlsx` → **`Lanjut ke Pemetaan Kolom`** → **`Deteksi Otomatis Semua`** → **`Jalankan Pencocokan & Pratinjau`**.
   3. Pada Langkah 3, seluruh 30 baris akan berstatus **`MATCHED_SAME`** (`Sama (Tidak Berubah)`) dengan keputusan **`SKIP`**.
   4. Tombol **`Konfirmasi & Simpan Import`** akan **nonaktif** (`readyToInsertCount + readyToUpdateCount === 0`), sehingga tidak ada penulisan ulang yang sia-sia.
   5. Klik **`Batalkan Batch`** di Langkah 4 (atau **`Mulai Ulang Import / Ubah Target Data`**) untuk menutup preview.

3. **Hasil yang Diharapkan di Database & UI**
   - **0 baris baru**, **0 baris diperbarui**, tidak ada duplikasi, `version` tidak naik.
   - Commit ulang `importId` yang sama juga ditolak backend dengan pesan `sudah pernah di-commit`.

4. **Hal yang Harus Diwaspadai**
   - Pastikan pemetaan kolom saat re-import sama dengan import pertama agar tidak muncul `CONFLICT` semu akibat salah kolom.

5. **Cara Cek Keberhasilan Setelah Simpan**
   - Pastikan total baris di **Master Pegawai** tetap sama seperti sebelum re-import.

---

### Case 11 — Record Tambahan/Editan Manual Bertemu File Import Terbaru & Revisi TMT Pensiun

1. **Kondisi Awal, File Testing, & Contoh Isi File**
   - Tambahkan atau edit 1–2 pegawai dari file `05` secara manual di halaman **Master Pensiun** (record otomatis bertanda `data_source = 'MANUAL'` atau `'MANUAL_EDITED'`).
   - File testing: `Contoh dokumen Pensiun/testing_import/10_revisi_tmt_pensiun_dan_update_manual.xlsx` (header baris 1, 5 baris NIP dari file `05` dengan TMT direvisi ke `1 April 2027`, `1 September 2027`, dan `1 November 2027`).

   | NIP (Ilustratif) | TMT Lama | TMT Baru (File `10`) | Dampak Rekonsiliasi |
   | --- | --- | --- | --- |
   | `196201311989031003` | `1 Februari 2027` | `1 September 2027` | Badge `Input/Edit Manual` + `Revisi TMT (PRD-2027-02 → PRD-2027-09)` |
   | `196201111990021001` | `1 Februari 2027` | `1 November 2027` | Default `Pindahkan TMT & Sinkronkan Periode (Default)` |

2. **Langkah-Langkah Klik Demi Klik**
   1. Masuk **Import & Rekonsiliasi** → target **`Master Pensiun`** (biarkan checkbox **`Hanya perbarui data NIP yang sudah ada`** tidak dicentang).
   2. Unggah `10_revisi_tmt_pensiun_dan_update_manual.xlsx` → **`Lanjut ke Pemetaan Kolom`** → petakan `NIP`, `Nama`, `TMT Pensiun`, `Satuan Kerja` (plus default `jenis_pemberhentian` bila perlu) → **`Jalankan Pencocokan & Pratinjau`**.
   3. Pada Langkah 3, perhatikan:
      - Badge kuning **`Input/Edit Manual`** tampil sebagai informasi bahwa record pernah diinput/diedit manual.
      - Default keputusan tetap **`USE_INCOMING`** (file terbaru dianggap paling mutakhir; tetap dapat di-override per baris).
      - Badge biru **`Revisi TMT (PRD-lama → PRD-baru)`** tampil untuk NIP yang bulan TMT-nya bergeser, dengan dropdown default **`Pindahkan TMT & Sinkronkan Periode (Default)`** (tersedia juga opsi **`Buat Record Baru (Periode Baru)`**, **`Pertahankan Data Damus`**, dan **`Lewati Baris`**).
   4. Klik **`Lanjut ke Konfirmasi Simpan`** → **`Konfirmasi & Simpan Import`**.

3. **Hasil yang Diharapkan di Database & UI**
   - Record manual yang tidak `FINAL`/tidak terkunci diperbarui mengikuti file terbaru; **kolom kosong pada file tidak mengosongkan nilai yang sudah ada**.
   - `period_id` disinkronkan serentak pada `MASTER_PENSIUN`, `VERIFICATION_RECORDS`, dan `DOCUMENT_RECORDS` — progres kerja 6 tim tetap utuh dan tidak terpecah!
   - `AUDIT_LOG` menyimpan rincian **`old_value → new_value`** per record termasuk penanda `[Revisi TMT ...]` dan `[Origin: Input/Edit Manual]`.

4. **Hal yang Harus Diwaspadai**
   - Bila satu record manual sudah berstatus `FINAL`, sistem otomatis menguncinya ke `SKIP` agar tidak tertimpa.

5. **Cara Cek Keberhasilan Setelah Simpan**
   - Buka **Master Pensiun** pada periode tujuan (`September 2027` / `November 2027`) → pastikan baris muncul lengkap dengan riwayat verifikasi tim.
   - Cek **Audit Log** untuk melihat perubahan `old_value → new_value` per NIP.

---

### Case 12 — Pegawai Hilang dari File Baru (Import Non-Destructive & Hapus Permanen Nominasi)

1. **Kondisi Awal & Prinsip Desain**
   - Tidak memerlukan file testing terpisah.
   - **Proses Import dipisahkan penuh dari penghapusan nominasi**: saat file Excel baru tidak lagi mencantumkan pegawai tertentu yang sudah ada di Damus, **proses Import TIDAK pernah menghapus atau menonaktifkan baris lama tersebut**.

2. **Langkah-Langkah Klik Demi Klik (Hapus Permanen Nominasi oleh `ADMIN`/`SUPER_ADMIN`)**
   1. Buka halaman layanan terkait (**Master Pensiun**, **Master Mutasi**, atau **Master KP**).
   2. Cari baris pegawai yang nominasinya memang harus dibatalkan/dihapus.
   3. Klik tombol merah **`Hapus`** pada kolom **Aksi**.
      - Jika record berstatus **`FINAL`**, tombol `Hapus` nonaktif — klik **`Buka Kunci`** terlebih dahulu.
      - Jika record berada di periode terkunci (`DITUTUP`/`ARSIP`), buka kunci periode terlebih dahulu di menu **Periode**.
   4. Baca dialog konfirmasi peringatan yang menyebutkan **jumlah tim yang sudah memiliki aktivitas verifikasi** dan **jumlah dokumen aktif yang akan ikut dihapus permanen**.
   5. Isi **Alasan Penghapusan Nominasi (Wajib)** (minimal 5 karakter) → klik **`Hapus Permanen`**.

3. **Hasil yang Diharapkan di Database & UI**
   - **Hard-delete penuh dan terisolasi** hanya pada layanan tempat aksi dilakukan:
     - Baris record dihapus permanen dari sheet target (`MASTER_PENSIUN` / `MASTER_MUTASI` / `MASTER_KP`).
     - Seluruh baris terkait di `VERIFICATION_RECORDS` dan `DOCUMENT_RECORDS` dihapus permanen.
     - File dokumen terkait di Google Drive dipindahkan ke **Trash**.
     - **`MASTER_PEGAWAI` dan layanan lainnya sama sekali tidak terpengaruh.**
   - Snapshot ringkas (NIP, nama, layanan, periode/TMT, jumlah tim terverifikasi, jumlah dokumen, jumlah file Drive di-Trash, alasan, dan pelaksana) tersimpan permanen di **`AUDIT_LOG`** (`action_type = 'DELETE'`).
   - `CacheService` di-invalidate dan `data_version` bertambah otomatis sehingga `Dashboard Utama` langsung sinkron.

4. **Hal yang Harus Diwaspadai**
   - Tidak ada status `VOID` maupun tombol Pulihkan untuk aksi hapus ini. Jika pegawai kelak perlu dinominasikan kembali, tambahkan lewat **Tambah Manual** atau **Import ulang**.
   - Role `TIM_MUKESRA` dan 6 tim verifikator **tidak** melihat tombol `Edit` maupun `Hapus` dan ditolak di backend bila mencoba memanggil endpointnya.

5. **Cara Cek Keberhasilan Setelah Simpan**
   - Muat ulang tabel layanan terkait → pastikan baris sudah hilang.
   - Buka **Master Pegawai** → pastikan data induk pegawai **tetap utuh**.
   - Buka **Audit Log** → filter `DELETE` → pastikan snapshot data yang dihapus beserta alasannya tercatat lengkap.

---

## 6. Catatan Keterbatasan Sistem Aktual

1. **Format file hanya `.xlsx`**: Parser (`Import_Parser.gs`) menolak ekstensi `.csv` atau `.xls`. Konversikan file ke `.xlsx` dengan kolom NIP bertipe **Text (`@`)** sebelum diunggah.
2. **Batas ukuran & kapasitas**: Maks. 25 MB/file, 25.000 baris/file, 50.000 baris/batch, dan 6 file sumber/batch (server fallback base64 maks. 5 MB).
3. **Atomisitas Google Sheets**: Google Sheets tidak mendukung transaksi rollback lintas sheet secara native. Apabila terjadi gangguan di tengah commit, status `IMPORT_LOG` otomatis dicatat **`PARTIAL`** atau **`FAILED`** dan jejak rollback tetap disimpan di `_IMPORT_ROLLBACK_LOG` agar dapat dipulihkan lewat tombol **`Hapus`** di tab **Riwayat Import**.
4. **Hard-delete tidak dapat di-undo otomatis**: Penghapusan nominasi di halaman Master bersifat permanen (tanpa `VOID` / tombol Pulihkan); hanya jejak snapshot di `AUDIT_LOG` yang dipertahankan.
5. **Mode Bypass Error tetap tersedia atas pilihan sadar**: Radio **`Abaikan Error & Tetap Import Semua`** sengaja dipertahankan sesuai kebutuhan operasional; selalu periksa banner peringatan kuning/oranye sebelum menyimpan.
6. **File testing berisi data dari contoh lokal**: Folder `Contoh dokumen Pensiun/` adalah dataset uji DEV lokal — **jangan meng-commit data pegawai asli ke repository GitHub publik**.
