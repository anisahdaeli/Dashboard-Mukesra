# Buku Saku Fitur Periode Rekonsiliasi — Dashboard Mukesra BRIN (Damus)

Panduan ringkas ini disusun untuk membantu **Admin Data**, **Koordinator Tim Mukesra**, dan **Tim Verifikator** memahami serta menggunakan fitur **Periode Rekonsiliasi** sehari-hari dengan mudah, tanpa perlu membuat periode secara manual satu per satu.

---

## 1. Konsep Utama: Deteksi Otomatis & Pemisahan Data vs Jendela Kerja

| Konsep | Arti Sederhana | Contoh |
|---|---|---|
| **`Periode Data` (Bulan TMT)** | Label **bulan TMT** pada tiap baris data pegawai di database. **Selalu disimpan per bulan (`YYYY-MM`)** agar histori antar bulan tidak saling menimpa. | `2027-01` (Januari), `2027-04` (April), `2027-09` (September), `2027-11` (November) |
| **Deteksi Otomatis** | Sistem otomatis memindai seluruh bulan TMT dari data Master Pensiun, Mutasi, KP, dan hasil Import Excel/CSV baru. **Admin tidak perlu membuat periode manual satu per satu.** | Otomatis muncul di pilihan `Bulanan`, `Triwulan`, `Semester`, `Tahunan`, `Semua Periode`, dan `Rentang Kustom` |
| **`Periode Kerja Aktif`** | Satu-satunya jendela waktu operasional yang sedang dibuka untuk 6 tim verifikator di Dashboard Utama. Rentangnya fleksibel (termasuk **lintas tahun**). | `Triwulan 1 2027` (Jan–Mar 2027) atau `Nov 2026 – Feb 2027` |

### Pilihan Jendela Kerja yang Tersedia Otomatis

| Jenis Rentang | Format ID Internal | Cakupan Bulan TMT |
|---|---|---|
| **Bulanan** | `PRD-2027-01` | 1 bulan (contoh: Januari 2027) |
| **Triwulan (`T1`–`T4`)** | `PRD-2027-Q1` | 3 bulan (T1: Jan–Mar, T2: Apr–Jun, T3: Jul–Sep, T4: Okt–Des) |
| **Semester (`S1`–`S2`)** | `PRD-2027-S1` | 6 bulan (S1: Jan–Jun, S2: Jul–Des) |
| **Tahunan** | `PRD-2027-ALL` | 12 bulan (Jan–Des tahun terkait) |
| **Semua Periode** | `PRD-ALL` | Seluruh data TMT yang tersedia di database |
| **Rentang Kustom** | `PRD-202611-202702` | Fleksibel **Dari Bulan/Tahun → Sampai Bulan/Tahun** (termasuk lintas tahun) |

> **Catatan Format Bulan Aman:** Nama bulan Indonesia baku (`Januari` s.d. `Desember`, termasuk `April`, `September`, `November`) dibentuk dari angka `(tahun, bulan)` dan disimpan sebagai **Plain Text (`@`)** di Google Sheets agar tidak pernah berubah menjadi format tanggal Inggris.

---

## 2. Mengenal Status Periode & Istilah Penting

| Status / Istilah | Arti Sederhana | Bisa Diedit / Diunggah Tim? |
|---|---|---|
| **Aktif** | Satu-satunya jendela kerja utama yang sedang berjalan untuk 6 tim. | **Ya** (hanya untuk data TMT di dalam rentangnya) |
| **Draft** | Periode kerja yang tidak lagi aktif (mis. digantikan periode baru). | **Tidak** (*read-only*) |
| **Terkunci / Ditutup** | Periode sudah selesai direkonsiliasi, dibuat *Snapshot*-nya, dan dikunci. | **Tidak** (*read-only* bagi seluruh tim) |
| **Arsip / Read-only** | Periode tertutup yang dipindahkan ke arsip jangka panjang. | **Tidak** (*read-only* bagi seluruh tim) |
| **Dibuka Kembali** | Periode terkunci yang dibuka ulang oleh **Admin / Super Admin** dengan **alasan tertulis** (min. 5 karakter) dan tercatat di Audit Log. | **Ya** (sesuai hak akses) |
| **Snapshot** | "Foto rekap" angka akhir periode (jumlah Pensiun/Mutasi/KP dan progres 6 tim) saat **`Tutup & Simpan Snapshot`** dijalankan. | Tersimpan permanen (hanya baca) |

---

## 3. Penempatan Dropdown `Period Switcher` di Navbar Atas

Agar Navbar atas selalu rapi **satu baris** dan tidak membingungkan pengguna:

| Halaman | Dropdown `Period Switcher` | Alasan |
|---|---|---|
| **Dashboard Utama (`Pensiun`, `Mutasi`, `KP`)** | **TAMPIL** | Default otomatis ke **`Periode Kerja Aktif`**; pengguna dapat berpindah ke `Semua Periode` atau periode lain. |
| **Laporan & Analisis** | **TAMPIL** | Rekap laporan mengikuti filter periode yang dipilih. |
| **Pusat Monitoring Kinerja** *(khusus Verifikator)* | **TAMPIL** | Ringkasan kinerja & `Riwayat Log Kinerja Tim` mengikuti konteks periode yang dipilih. |
| **Import & Rekonsiliasi** / **Riwayat Import Log** | **Disembunyikan** | Periode data dibaca langsung dari kolom **TMT** file Excel/CSV. |
| **Notifikasi (Ikon Lonceng Popover Navbar)** | **TAMPIL sebagai popover** | Menu sidebar `Notifikasi` telah dipindah ke ikon lonceng Navbar atas; tidak bergantung filter periode. |
| **Periode Rekonsiliasi** | **Disembunyikan** | Sudah memiliki pemilih & filter lengkap di dalam halaman. |
| **Manajemen Pengguna, Referensi Status, Audit Log** | **Disembunyikan** | Data lintas sistem, tidak tergantung filter periode kerja. |

---

## 4. Panduan Menu `Periode Rekonsiliasi` (3 Tab Ringkas)

Seluruh pengaturan & histori periode dipusatkan di satu menu sidebar:
**`ANALISIS & HISTORI` → `Periode Rekonsiliasi`** *(tanpa duplikasi di `PENGATURAN`; tombol kembali: **`← Kembali ke Dashboard`**)*.

### Tab 1 — `Periode Aktif` *(Kontrol khusus Admin, Super Admin, & Koordinator Mukesra)*
1. **Kartu Ringkasan Periode Kerja Aktif**: menampilkan status, jenis rentang, cakupan bulan, dan jumlah data **Pensiun / Mutasi / KP / Total** yang masuk.
   - Tombol cepat pada kartu: **`Edit Rentang`**, **`Tutup & Simpan Snapshot`**, dan **`Buka Kunci`** *(muncul bila terkunci & user Admin/Super Admin)*.
2. **Pilih & Aktifkan Jendela Kerja (Deteksi Otomatis)**:
   - Pilih **Jenis Rentang**: `Bulanan`, `Triwulan (T1–T4)`, `Semester (S1–S2)`, `Tahunan`, `Semua Periode`, atau `Rentang Kustom (Dari – Sampai)`.
   - Pilih periode terdeteksi (atau pasangan bulan awal–akhir pada `Rentang Kustom`).
   - Klik **`Aktifkan`**. Jika menggantikan periode aktif sebelumnya, sistem menampilkan konfirmasi singkat sebelum menurunkan periode lama ke `Draft`.
   - Klik **`Edit Rentang Aktif`** untuk memperluas atau menyesuaikan rentang periode aktif secara langsung tanpa menghapus data pegawai.
3. **Banner Perbaikan Format Label**: hanya muncul bila ditemukan sel label lama di spreadsheet yang terkonversi menjadi format tanggal; klik **`Perbaiki Format Label`** untuk menormalisasi menjadi Plain Text.

### Tab 2 — `Riwayat Rekonsiliasi`
- Menampilkan tabel log historis seluruh periode kerja yang pernah diaktifkan, diedit rentangnya, ditutup, dibuka kembali, atau dibuat *snapshot*-nya:
  - Kolom: **Periode / Rentang**, **Status**, **Jumlah Data (P / M / KP)**, **Snapshot**, **Diubah Oleh**, **Waktu**, **Alasan / Catatan**, **Aksi**.
  - Filter lengkap (`Cari Periode`, `Tahun`, `Status`) + tombol **`Terapkan`** & **`Bersihkan Filter`**.
- **Aksi pada tiap baris**:
  - **`Snapshot`**: melihat ringkasan foto rekap angka akhir periode.
  - **`Aktifkan`** / **`Edit Rentang`** / **`Tutup & Simpan Snapshot`** / **`Arsipkan`** / **`Buka Kunci`**.
  - **`Hapus`** *(aman & terlindungi)*: hanya menghapus wadah konfigurasi periode **bukan** data master pegawai maupun riwayat dokumen. Baris `Draft` kosong dapat dihapus langsung setelah konfirmasi; baris yang sudah punya **Snapshot** atau aktivitas verifikasi akan ditolak dan diarahkan ke **`Tutup & Kunci` / `Arsipkan`** *(penghapusan paksa khusus `Super Admin` dengan alasan tertulis min. 5 karakter)*.
- **Panel Lipat `Log Audit Aktivitas Periode`**: klik **`Muat Log`** untuk melihat riwayat `CREATE`, `UPDATE_PERIOD`, `ACTIVATE`, `CLOSE_PERIOD`, `ARCHIVE`, `REOPEN`, `DELETE_PERIOD`, dan `CARRY_FORWARD`.
- **Panel Lipat `Carry Forward Data Antar Bulan TMT`** *(opsional, khusus Admin / Koordinator)*: menyalin data pegawai & status verifikasi terakhir secara **idempoten** (default mengecualikan record `Final / Terkunci`). Data periode sumber tidak pernah diubah atau dihapus.

### Tab 3 — `Analisis Lintas Periode`
- Filter **Rentang Hierarki**: `Semua Periode`, `Bulanan`, `Triwulan (T1–T4)`, `Semester (S1–S2)`, `Tahunan`, atau **`Rentang Kustom (Dari – Sampai)`** (termasuk lintas tahun).
- Default filter **Tahun** adalah **Tahun aktif** agar hitungan `Triwulan` selalu tepat 3 bulan; bila sengaja memilih `Semua Tahun`, sistem menampilkan banner peringatan gabungan lintas tahun.
- Dilengkapi tombol **`Bersihkan Filter`** di sebelah **`Terapkan`**. Skeleton loader otomatis hilang begitu data tampil.

---

## 5. Skenario Penggunaan Praktis

### Skenario A: Fokus Rekonsiliasi Triwulan 1 (Jan–Mar 2027)
1. Buka **`Periode Rekonsiliasi` → Tab `Periode Aktif`**.
2. Pada **Jenis Rentang**, pilih **`Triwulan (T1–T4)`** → pilih **`Triwulan 1 2027`**.
3. Klik **`Aktifkan`** → konfirmasi.
4. **Hasil:** Saat 6 tim membuka Dashboard Utama, secara default langsung tampil data TMT Januari, Februari, dan Maret 2027. Data bulan lain (`April 2027` ke atas) otomatis tampil *read-only* jika dilihat lewat `Semua Periode`, dan **ditolak oleh backend** bila dicoba diubah.

### Skenario B: Memperluas Jendela Kerja dengan `Edit Rentang`
1. Awalnya Admin mengaktifkan **`Januari 2027`**.
2. Di tengah proses, pimpinan meminta **Januari–Maret 2027** direkonsiliasi bersamaan.
3. Klik **`Edit Rentang`** pada kartu Periode Aktif → ubah Tipe Rentang menjadi **`Triwulan (3 Bulan)`** → pilih **`Triwulan 1 (Jan – Mar)`** → **`Simpan Perubahan`**.
4. **Hasil:** Data TMT Januari–Maret langsung terbuka untuk verifikasi tanpa menghapus/menimpa data pegawai, dan perubahan tercatat di **`Riwayat Rekonsiliasi`** serta **Log Audit**.

### Skenario C: Rekonsiliasi Lintas Tahun (`Rentang Kustom`)
1. Pada **Jenis Rentang**, pilih **`Rentang Kustom (Dari – Sampai)`**.
2. Pilih **Dari**: `November 2026` → **Sampai**: `Februari 2027`.
3. Klik **`Aktifkan`** → Dashboard otomatis memuat data TMT Nov 2026, Des 2026, Jan 2027, dan Feb 2027.

### Skenario D: Menutup Triwulan & Mengunci Data (`Tutup & Simpan Snapshot`)
1. Setelah rekonsiliasi selesai, klik **`Tutup & Simpan Snapshot`** pada kartu Periode Aktif (atau di Tab **`Riwayat Rekonsiliasi`**).
2. Sistem menyimpan foto rekap angka akhir ke **`PERIOD_SNAPSHOTS`** lalu mengubah status menjadi **`Terkunci / Ditutup`**.
3. Seluruh aksi edit verifikasi, unggah dokumen, maupun import pada periode terkunci otomatis ditolak oleh backend.
4. Jika suatu saat perlu koreksi resmi, **Admin / Super Admin** dapat menekan **`Buka Kunci`** dengan mengisi **alasan tertulis** (min. 5 karakter) yang tercatat di **Audit Log**.

---

## 6. Peringatan Penting

- **Data baru hasil Import otomatis terdeteksi:** Setelah menjalankan *Import & Rekonsiliasi*, bulan TMT baru langsung tersedia di Tab `Periode Aktif` — tidak perlu input periode manual.
- **Jangan asal menggunakan `Buka Kunci`:** Gunakan hanya untuk koreksi resmi yang disetujui pimpinan, karena setiap pembukaan kunci tercatat permanen di Audit Log.
- **Keamanan Mode Publik:** Pengguna yang belum login hanya melihat data agregat monitoring tanpa `NIP`, `No. HP`, tautan dokumen, catatan internal, maupun tombol aksi tulis.
- **Status SLA (`OPEN-05-SLA`):** Metrik *"Melewati Target (SLA)"* tetap **nonaktif secara default** (tidak menampilkan angka target fiktif) hingga kebijakan hari target ditetapkan mentor/instansi.
