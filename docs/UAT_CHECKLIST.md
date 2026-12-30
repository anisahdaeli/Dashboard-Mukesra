# Checklist User Acceptance Testing (UAT) — Dashboard Mukesra BRIN (Damus)

| Informasi Dokumen | Keterangan |
| --- | --- |
| **Versi Dokumen** | `1.0.0-rc1` (Fase 11 — Modul `11.6`) |
| **Tanggal Penyusunan** | 31 Desember 2026 |
| **Lingkungan Uji** | **DEV / Staging** (`DB_MUKESRA_DEV` — **100% Data Dummy Non-PII**) |
| **Resolusi Layar Wajib** | Desktop **`1280×720`** & **`1440×900`** + 1 jendela **Incognito** |
| **Status Pelaksanaan** | **`NOT RUN`** *(menunggu jadwal pengujian operasional bersama pengguna)* |

> **Aturan Kejujuran Status:** Gunakan hanya **`PASS`**, **`FAIL`**, **`BLOCKED`**, atau **`NOT RUN`**. Jangan menyalin data pegawai asli ke lingkungan DEV maupun melampirkan tangkapan layar yang berisi PII asli.

---

## 1. Prasyarat & Akun Dummy Uji

- Pastikan URL Web App DEV sudah memuat rilis terbaru dan `temp` smoke test sudah bersih.
- Pastikan browser tidak memiliki *error* merah pada Console (`F12`).
- Gunakan password dummy DEV yang diberikan oleh pengelola DEV (jangan pernah tulis password di dokumen ini).

| Grup Penguji | Username Dummy | Role | Catatan Akses |
| --- | --- | --- | --- |
| **Grup A** | `superadmin.dev`, `admin.data1` | `SUPER_ADMIN`, `ADMIN` | Akses penuh, kelola user, periode, audit log, & export CSV |
| **Grup B** | `mukesra.koord`, `mukesra.staf1` | `TIM_MUKESRA` | Koordinasi, `Verifikasi Dokumen`, `Finalisasi`, *request reopen* |
| **Grup C** | `bmnp.verif1`, `inspektorat.verif1`, `bpk.verif1`, `pusdatin.verif1`, `bkpuk.verif1`, `gaji.verif1` | `VERIFIKATOR_*` (6 tim) | Edit kolom tim sendiri + **`Pusat Monitoring Kinerja`** |
| **Grup D** | *(Tanpa Login / Incognito)* | **Publik / Pimpinan** | Monitoring *read-only* bebas PII |
| **Uji Negatif** | `bmnp.nonaktif` | `VERIFIKATOR_BMNP` (`NONAKTIF`) | Wajib ditolak saat login |

---

## 2. Grup A — Admin Data & Super Admin (`superadmin.dev`, `admin.data1`)

| ID | Skenario | Langkah Uji | Ekspektasi | Status | Catatan / Bukti |
| --- | --- | --- | --- | :---: | --- |
| `UAT-A01` | Login & sesi lintas tab | Login sebagai `admin.data1`, refresh (`F5`), buka URL di tab baru, lalu logout. | Sesi bertahan di tab baru; logout memutus sesi di kedua tab; `bmnp.nonaktif` ditolak. | `NOT RUN` | |
| `UAT-A02` | Import file ≥ 30 kolom & pencarian kolom | Buka `Import & Rekonsiliasi`, unggah Excel dummy ≥ 30 kolom, gunakan pencarian kolom global & per-picker. | Kolom ditemukan cepat, pemetaan kolom lain tidak ter-reset, NIP nol depan tetap teks. | `NOT RUN` | |
| `UAT-A03` | Re-import aman & rollback | Import ulang periode yang sudah diverifikasi sebagian; uji `Detail`/`Edit` & `Hapus & Rollback` di `Riwayat Import Log`. | 0% hasil verifikasi/dokumen lama terhapus; 0 duplikat `(periode, layanan, nip)`. | `NOT RUN` | |
| `UAT-A04` | Deteksi otomatis & `Periode Rekonsiliasi` | Buka `Periode Rekonsiliasi` → cek `April`/`September`/`November 2027`, aktifkan `Bulanan`, coba `Edit Rentang` ke `Triwulan` & `Rentang Kustom` lintas tahun. | Bulan tampil teks Indonesia baku (bukan tanggal Inggris); periode aktif langsung menjadi default Dashboard. | `NOT RUN` | |
| `UAT-A05` | `Tutup & Simpan Snapshot` & `Buka Kunci` | Tutup periode uji → coba ubah data di dalamnya → buka kunci tanpa alasan lalu dengan alasan ≥ 5 karakter. | Saat ditutup, edit ditolak (`PERIOD_CLOSED`); `Buka Kunci` menolak alasan pendek & mencatat `AUDIT_LOG`. | `NOT RUN` | |
| `UAT-A06` | `Carry Forward` idempoten | Jalankan *Carry Forward* dari bulan sumber ke bulan tujuan `AKTIF` dua kali berturut-turut. | Run #2 menghasilkan `0` duplikat; edit di bulan tujuan tidak mengubah bulan sumber. | `NOT RUN` | |
| `UAT-A07` | Manajemen Pengguna & guard `SUPER_ADMIN` | Login sebagai `admin.data1`, coba nonaktifkan `superadmin.dev`. Coba buat/nonaktifkan akun dummy biasa. | Target `SUPER_ADMIN` ditolak (`RBAC_FORBIDDEN`); akun biasa berhasil & langsung memutus sesinya. | `NOT RUN` | |
| `UAT-A08` | Audit Log & Export CSV Audit | Buka `Audit Log`, filter multi-kriteria + `Bersihkan Filter`, buka modal diff `Nilai Lama → Nilai Baru`, unduh CSV. | CSV UTF-8 BOM terbaca rapi di Excel, bebas formula injection, URL Drive mentah disamarkan, dan `EXPORT_AUDIT_LOG` tercatat. | `NOT RUN` | |
| `UAT-A09` | Notifikasi Popover Navbar | Klik ikon lonceng di Navbar atas (tanpa menu sidebar Notifikasi), filter `Belum Dibaca`, klik `Tandai Semua Dibaca`. | Popover rapi tanpa terpotong, badge angka hilang saat `0`. | `NOT RUN` | |
| `UAT-A10` | Layout `1280px` & `1440px` + Fullscreen | Periksa Navbar 1 baris, `Period Switcher` hanya muncul di Dashboard/Laporan, mode Fullscreen (`#dash-btn-fullscreen`) & keluar dengan `Esc`, serta scroll kolom `sticky` `No`/`NIP`/`Nama`. | Tidak ada overflow, tumpang tindih kolom sticky, maupun tooltip terpotong. | `NOT RUN` | |

---

## 3. Grup B — Tim Mukesra / Koordinator (`mukesra.koord`, `mukesra.staf1`)

| ID | Skenario | Langkah Uji | Ekspektasi | Status | Catatan / Bukti |
| --- | --- | --- | --- | :---: | --- |
| `UAT-B01` | Akses menu `Verifikasi Dokumen` | Login `mukesra.koord`, pastikan menu **`Verifikasi Dokumen`** tampil & antrean termuat. | Seluruh antrean 6 tim terlihat lengkap dengan filter & `Bersihkan Filter`. | `NOT RUN` | |
| `UAT-B02` | Minta Perbaikan (`REQUEST_REVISION`) | Buka modal verifikasi, klik `Minta Perbaikan` tanpa catatan lalu dengan catatan ≥ 3 karakter. | Tanpa catatan ditolak; dengan catatan status berubah `Perlu Perbaikan` & notifikasi terkirim ke tim terkait. | `NOT RUN` | |
| `UAT-B03` | Finalisasi & permintaan buka kunci | Coba `Finalisasi` saat belum lengkap → lengkapi 6 tim → `Finalisasi` → coba edit → kirim `Permintaan Buka Kunci`. | Finalisasi hanya berhasil saat 6 tim selesai; pasca-`FINAL` terkunci; tombol `Buka Kunci` langsung ditolak untuk `TIM_MUKESRA`. | `NOT RUN` | |
| `UAT-B04` | Pembatasan `Audit Log` & `Export` | Buka `Audit Log` sebagai `mukesra.koord`. | Dapat membaca log, tetapi tombol/endpoint **Ekspor CSV Audit** tidak tersedia/ditolak (`RBAC_FORBIDDEN`). | `NOT RUN` | |
| `UAT-B05` | KPI, Grafik, Drill-Down, & Laporan | Cek KPI 5 kolom, klik segmen grafik 6 tim (drill-down lintas 3 tab), lalu klik `Bersihkan Filter`; ekspor CSV/cetak PDF di `Laporan & Analisis`. | Angka KPI, tabel, & laporan cocok 100%; reset filter kembali normal. | `NOT RUN` | |

---

## 4. Grup C — 6 Tim Verifikator (`bmnp.verif1` s.d. `gaji.verif1`)

| ID | Skenario | Langkah Uji | Ekspektasi | Status | Catatan / Bukti |
| --- | --- | --- | --- | :---: | --- |
| `UAT-C01` | Isolasi menu **`Pusat Monitoring Kinerja`** | Login `bmnp.verif1`. Periksa sidebar kiri. | Menu `Verifikasi Dokumen` **tidak tampil**; tampil **`Pusat Monitoring Kinerja`** berisi **3 Kartu Ringkasan + `Riwayat Log Kinerja Tim`** (tanpa tabel kerja redundan). | `NOT RUN` | |
| `UAT-C02` | Isolasi log kinerja tim sendiri | Pada `Pusat Monitoring Kinerja`, uji filter & pencarian `Riwayat Log Kinerja Tim`. | Hanya menampilkan log milik tim `BMNP` (5 tim lain tidak terlihat). | `NOT RUN` | |
| `UAT-C03` | Ikon pensil sel tim sendiri di Dashboard | Di Dashboard Utama, periksa kolom 6 tim. Klik sel `BMNP` (berikon pensil) vs sel `BPK`. | Sel `BMNP` tersorot lembut (`Tim Anda`) & membuka modal edit; sel 5 tim lain hanya baca. | `NOT RUN` | |
| `UAT-C04` | Unggah dokumen privat & ganti versi | Unggah file `.exe` / `> 10 MB` → unggah PDF valid `v1` → ganti dengan `v2` → cek Drive. | `.exe` / `> 10 MB` ditolak; `v1` menjadi *soft archive*; izin Drive tetap **`Restricted`**. | `NOT RUN` | |
| `UAT-C05` | Strategi Opsi 1 (pointer *background*) | Pada record berstatus `Diunggah` (ada berkas), ubah ke `Dalam Proses`, lalu kembali ke `Diunggah`. | Saat `Dalam Proses`, panel metode/bukti terkunci & KPI berkurang dari `Diunggah`; saat kembali ke `Diunggah`, berkas sebelumnya tetap tersimpan. | `NOT RUN` | |
| `UAT-C06` | `Detail Pegawai 360°` & catatan internal | Buka `Detail Pegawai 360°`, cek tab `Riwayat Periode` & riwayat perubahan. | Catatan internal 5 tim lain tidak terekspos. | `NOT RUN` | |
| `UAT-C07` | Redaksi CSV Export Verifikator | Ekspor CSV dari `Laporan & Analisis` sebagai `bmnp.verif1`, buka di Excel. | Bebas dari **`No. HP`**, **URL/ID Google Drive mentah**, dan **catatan internal 5 tim lain**. | `NOT RUN` | |
| `UAT-C08` | Pengujian perwakilan 5 tim lain | Ulangi akses edit sel tim sendiri untuk `inspektorat.verif1`, `bpk.verif1`, `pusdatin.verif1`, `bkpuk.verif1`, `gaji.verif1`. | Setiap akun hanya dapat mengedit kolom timnya sendiri. | `NOT RUN` | |

---

## 5. Grup D — Pimpinan / Mode Monitoring Publik (Incognito / Belum Login)

| ID | Skenario | Langkah Uji | Ekspektasi | Status | Catatan / Bukti |
| --- | --- | --- | --- | :---: | --- |
| `UAT-D01` | Akses Dashboard Publik tanpa login | Buka URL Web App DEV di jendela **Incognito** (tanpa login). | Langsung tampil Dashboard monitoring *read-only* dengan tombol `Masuk (Login)` di Navbar. | `NOT RUN` | |
| `UAT-D02` | Verifikasi Zero-PII & tanpa aksi tulis | Periksa seluruh kolom tabel Pensiun/Mutasi/KP, tab `Analisis Lintas Periode`, dan Navbar di mode publik. | **Tidak ada** `NIP`, `No. HP`, tautan Drive, catatan internal, ikon lonceng Notifikasi, `Audit Log`, export nominatif, maupun tombol edit/tambah. | `NOT RUN` | |
| `UAT-D03` | Keterbacaan & responsivitas pimpinan | Periksa kartu KPI, grafik 6 tim, filter periode, dan tampilan pada layar `1280px` & `1440px`. | Tampilan ringkas, angka mudah dibaca, tidak ada teks bertumpuk atau error merah di Console. | `NOT RUN` | |

---

## 6. Lembar Pencatatan Temuan (Defect / Finding Log)

| No | ID UAT | Severity (`Blocker`/`Major`/`Minor`) | Deskripsi Temuan | Langkah Reproduksi | PIC | Status |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | | | | | | |
| 2 | | | | | | |
| 3 | | | | | | |

---

## 7. Lembar Persetujuan (Sign-Off UAT Pra Go-Live)

Dengan menandatangani/menyetujui bagian ini, seluruh pihak menyatakan fitur pada **Dashboard Mukesra BRIN (Damus)** telah diuji pada lingkungan DEV/Staging dengan hasil sesuai ekspektasi operasional dan layak dilanjutkan ke tahap persetujuan *deployment* **PRODUCTION** (`docs/DEPLOYMENT_PRODUCTION.md`).

| Peran | Nama | Instansi / Tim | Keputusan (`Setuju` / `Tunda`) | Tanggal | Tanda Tangan / Paraf |
| --- | --- | --- | :---: | :---: | --- |
| **Super Admin / Admin Data** | | | | | |
| **Koordinator Tim Mukesra** | | | | | |
| **Perwakilan 6 Tim Verifikator** | | | | | |
| **Pimpinan / Mentor Proyek** | | | | | |
