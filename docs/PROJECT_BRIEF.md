# PROJECT BRIEF — Dashboard Mukesra BRIN

| Informasi Dokumen | Keterangan |
| --- | --- |
| **Nama Proyek** | Dashboard Mukesra BRIN (Sistem Manajemen & Monitoring Verifikasi Administrasi Kepegawaian) |
| **Versi Dokumen** | `0.2.0-docs` (Fase 0 — Dikonfirmasi & Diperbarui) |
| **Tanggal Penyusunan** | 22 Desember 2026 |
| **Status** | `ACCEPTED` — Siap menuju Fase 1 setelah persetujuan rencana Fase 1 |
| **Pemilik Dokumen** | Agent 00 — Project Orchestrator & System Architect |
| **Dokumen Acuan** | `DATA NOMINATIF TAHUN 2027.xlsx`, `Rencana Pengembangan Dashboard Mukesra-01.pdf`, `Panduan Eksekusi Pengembangan Dashboard-02.pdf` |

---

## 1. Latar Belakang

Saat ini, monitoring verifikasi administrasi kepegawaian Mukesra BRIN (khususnya **Pensiun** dan **Mutasi**) dikelola menggunakan file spreadsheet `DATA NOMINATIF TAHUN 2027.xlsx` yang diunggah ke Google Drive dan dibuka sebagai Google Sheets untuk akses massal. Pola kerja tersebut memiliki beberapa keterbatasan mendasar:

1. **Risiko Penimpaan Data Historis**: Data bulan atau tahun sebelumnya mudah tertimpa saat pembaruan data berjalan sehingga sulit melakukan kilas balik (*historical lookback*) lintas bulan, triwulan, semester, maupun tahun.
2. **Kontrol Akses Lemah**: Pengeditan langsung pada spreadsheet tidak membatasi kolom per tim verifikator secara aman dan tidak mencegah perubahan yang tidak disengaja pada kolom tim lain.
3. **Rentan Kehilangan Hasil Verifikasi Saat Import Ulang**: Rumus `VLOOKUP` antar-sheet (`SIMPEG 26112026`, `eks-instansi`, `SIASN_PEMBERHENTIAN`) rawan rusak ketika struktur file sumber berubah atau ketika data disalin ulang.
4. **Minimnya Jejak Audit**: Tidak tersedia pencatatan otomatis mengenai siapa mengubah apa, kapan diubah, serta nilai sebelum dan sesudah perubahan.
5. **Keterbatasan Navigasi Data**: Dengan 29–31 kolom per baris, verifikator harus terus menggulir ke kanan di spreadsheet untuk memeriksa dan mengisi dokumen.

Oleh karena itu, proyek ini bertujuan mentransformasi pengelolaan berbasis spreadsheet tersebut menjadi **aplikasi web manajemen dan monitoring verifikasi administrasi kepegawaian** yang terarah, profesional, modular, aman, dan memiliki kemampuan kilas balik historis jangka panjang.

---

## 2. Tujuan Proyek

1. Menyediakan **satu pintu aplikasi web** bagi Admin, Tim Mukesra, dan 6 Tim Verifikator untuk mengelola dan memantau proses **Pensiun**, **Mutasi**, dan **Kenaikan Pangkat (KP)**.
2. Memisahkan antarmuka pengguna dari penyimpanan database sehingga seluruh perubahan data terkontrol, tervalidasi di backend, dan tercatat dalam audit log.
3. Menjamin **isolasi data historis bulanan** agar data periode lama tetap utuh dan dapat dianalisis secara bulanan, triwulanan, semesteran, maupun tahunan.
4. Melindungi hasil kerja tim verifikator dari penimpaan saat dilakukan import dan rekonsiliasi ulang dari berbagai file Excel sumber (SIMPEG, Nominatif Pensiun/Monev, Instansi Asal, SIASN BKN).
5. Menyediakan dokumentasi proyek dan protokol *checkpoint/handoff* yang lengkap agar pengembangan dapat dilanjutkan lintas sesi tanpa kehilangan konteks.

---

## 3. Sasaran Pengguna & Pemangku Kepentingan

| Kelompok Pengguna | Peran | Kebutuhan Utama |
| --- | --- | --- |
| **Pengelola Sistem** | `SUPER_ADMIN` | Mengelola konfigurasi sistem, pengguna, hak akses, periode, backup, dan pemantauan audit log. |
| **Pengelola Data** | `ADMIN` | Mengelola master data pegawai, import & rekonsiliasi Excel, serta memantau status keseluruhan. |
| **Koordinator Proses** | `TIM_MUKESRA` | Mengelola proses administrasi Pensiun/Mutasi/KP, memantau kelengkapan 6 tim, melakukan finalisasi, pelaporan, dan pembukaan kembali (*reopen*) sesuai kebijakan. |
| **Tim Verifikator (6 Tim)** | `VERIFIKATOR_BMNP`, `VERIFIKATOR_INSPEKTORAT`, `VERIFIKATOR_BPK`, `VERIFIKATOR_PUSDATIN`, `VERIFIKATOR_BKPUK`, `VERIFIKATOR_GAJI` | Memeriksa, memperbarui status, menentukan metode pemenuhan, dan melampirkan bukti dokumen khusus pada kolom miliknya sendiri. |

Detail kewenangan tiap peran diatur di [PERMISSIONS.md](PERMISSIONS.md).

---

## 4. Ruang Lingkup Fitur Utama (12 Modul Fungsional)

1. **Master Data Pegawai**: Repositori identitas dasar pegawai (`MASTER_PEGAWAI`) untuk pencarian cepat berdasarkan NIP dan *auto-fill* pada form input.
2. **Administrasi Pensiun**: Pengelolaan data pegawai pensiun (mengacu pada 29 kolom tampilan `Pensiun 2027`), rekonsiliasi multi-sumber Excel, dan verifikasi 6 tim.
3. **Administrasi Mutasi**: Pengelolaan data mutasi (mengacu pada 31 kolom tampilan `Mutasi 2027`), input manual dengan *auto-fill* NIP atau import Excel, dokumen SK Mutasi, dan verifikasi 6 tim.
4. **Administrasi Kenaikan Pangkat (KP)**: Pengelolaan data KP menggunakan pola serupa Mutasi dengan 14 kolom administrasi usulan (`[NEEDS CONFIRMATION — OPEN-02]`) dan verifikasi terintegrasi.
5. **Mesin Verifikasi Enam Tim (*Unified Verification Engine*)**: Satu mekanisme verifikasi yang digunakan ulang oleh Pensiun, Mutasi, dan KP untuk BMNP, Inspektorat, BPK, Pusdatin, BKPUK, dan Bagian Gaji.
6. **Import & Rekonsiliasi Excel**: Mapping kolom, pencocokan berbasis `NIP` sebagai teks, validasi, deteksi konflik, preview sebelum simpan, commit terkendali, dan *import log* tanpa menghapus hasil verifikasi.
7. **Pengelolaan Dokumen**: Penyimpanan bukti dokumen di Google Drive dengan struktur folder terorganisasi berdasarkan tahun/periode/jenis proses, validasi tipe & ukuran, akses terbatas (non-publik), dan riwayat penggantian dokumen.
8. **Manajemen Pengguna & RBAC**: 9 role pengguna dengan validasi hak akses menu, halaman, aksi, dan kolom di sisi backend.
9. **Periode & Histori**: Penyimpanan berbasis periode bulanan (`period_id`), mekanisme *carry forward* selektif, *snapshot* periode, penguncian data historis, dan analisis lintas periode.
10. **Dashboard Statistik & Laporan**: KPI, progres per tim, progres per unit kerja, tren bulanan/triwulanan/semesteran/tahunan, filter multi-dimensi, *drill-down* ke master data, dan export Excel/CSV.
11. **Notifikasi Internal**: Pemberitahuan dalam aplikasi untuk data baru, permintaan verifikasi, dokumen belum lengkap, permintaan perbaikan, finalisasi, dan penutupan periode (email opsional sesuai kebijakan `OPEN-08`).
12. **Audit Log**: Pencatatan *append-only* untuk seluruh aktivitas penting termasuk login, perubahan master data, import, perubahan verifikasi, upload dokumen, finalisasi, *reopen*, perubahan hak akses, dan perubahan periode.

---

## 5. Batasan Teknologi & Keamanan

| Lapisan | Teknologi | Catatan & Batasan |
| --- | --- | --- |
| **Backend** | Google Apps Script (GAS) | Tanpa biaya tambahan; perhatikan batas waktu eksekusi (6 menit/eksekusi) dan kuota harian Google. |
| **Database** | Google Sheets (`DB_MUKESRA`) | 17 sheet ternormalisasi; wajib operasi *batch* (`getValues`/`setValues`) dan `LockService`. |
| **Penyimpanan File** | Google Drive | Folder `MUKESRA_DOCUMENTS/` dengan izin terbatas; dilarang link publik sembarangan. |
| **Frontend** | HTML5, CSS3, Vanilla JavaScript | Disajikan via GAS HTML Service; warna dikelola terpusat di `Styles_Theme.html`. |
| **Version Control** | GitHub (Repository Privat) | Wajib mengecualikan file data asli pegawai (`.xlsx`), kredensial, dan dokumen internal melalui `.gitignore`. |

> **Kebijakan Keamanan & Privasi Data Instansi**: Karena aplikasi akan mengelola NIP, nomor HP, dan dokumen kepegawaian BRIN, seluruh pengembangan dan pengujian wajib menggunakan **data dummy**. Penggunaan data produksi serta penerapan layanan Google Apps Script/Google Drive wajib mengikuti kebijakan pengelolaan data instansi BRIN.

---

## 6. Lima Prinsip Non-Kompromi

1. **Database terpisah dari tampilan** — Perubahan UI tidak boleh merusak struktur maupun integritas data.
2. **Master data terpisah dari verifikasi** — Import ulang tidak boleh menghapus hasil verifikasi tim.
3. **Periode dan histori dirancang sejak awal** — Data bulanan tidak boleh saling menimpa.
4. **Hak akses diperiksa di backend** — Validasi RBAC tidak cukup hanya menyembunyikan tombol di frontend.
5. **Setiap agent memiliki tanggung jawab dan file tersendiri** — Perubahan terarah, teraudit, dan bebas konflik.

---

## 7. Sepuluh Aturan Utama Pengembangan

1. Jangan langsung membangun seluruh aplikasi sekaligus.
2. Pecah pekerjaan menjadi fase dan modul kecil yang dapat diuji mandiri.
3. Setiap modul wajib memiliki ruang lingkup jelas dan kriteria penerimaan (*Acceptance Criteria*).
4. Pisahkan backend, frontend, database, konfigurasi, pengujian, dan dokumentasi.
5. Gunakan kembali komponen, layanan, dan utilitas yang sudah tersedia.
6. Jangan mengubah arsitektur yang telah disepakati tanpa pencatatan dan persetujuan pada `DECISIONS.md`.
7. Jangan merusak fitur yang sudah berjalan (*regression safety*).
8. Jangan mengklaim pengujian berhasil apabila belum benar-benar dijalankan.
9. Gunakan data dummy selama seluruh tahap pengembangan dan pengujian.
10. Jangan memasukkan data pribadi pegawai asli ke repository publik maupun ke dalam kode/dokumentasi.

---

## 8. Hierarki Sumber Informasi untuk AI & Pengembang Baru

Saat membuka sesi percakapan baru, AI wajib membaca dokumen sesuai urutan prioritas berikut (tanpa harus membaca seluruh riwayat percakapan):

1. [PROJECT_BRIEF.md](PROJECT_BRIEF.md) — Memahami tujuan, batasan, dan prinsip proyek.
2. [HANDOFF.md](HANDOFF.md) — Mengetahui posisi terakhir dan instruksi sesi berikutnya.
3. [PROGRESS.md](PROGRESS.md) — Memeriksa status aktual tiap fase dan 60 modul.
4. [ROADMAP.md](ROADMAP.md) — Menentukan lingkup dan kriteria penerimaan modul target.
5. Dokumentasi teknis terkait ([ARCHITECTURE.md](ARCHITECTURE.md), [DATABASE.md](DATABASE.md), [UI_GUIDELINES.md](UI_GUIDELINES.md), [BUSINESS_PROCESS.md](BUSINESS_PROCESS.md), [PERMISSIONS.md](PERMISSIONS.md), [API_CONTRACT.md](API_CONTRACT.md), [TESTING.md](TESTING.md), [DECISIONS.md](DECISIONS.md)).
6. Kode modul terkait beserta dependensinya (mulai Fase 1 ke atas).

---

## 9. Ringkasan Status Keputusan (`ACCEPTED` vs `OPEN / NEEDS CONFIRMATION`)

Selengkapnya dicatat dan dipisahkan secara tegas pada [DECISIONS.md](DECISIONS.md):

| Kode | Topik | Status | Keterangan / Dampak Modul |
| --- | --- | :---: | --- |
| `OPEN-01` | Model Status Verifikasi (Checkbox `TRUE`/`FALSE` + `LINK \| UNGGAH \| SIMPEG`) | `ACCEPTED` | Berlaku di Database, Verification, UI, Dashboard |
| `OPEN-02` | Finalisasi Kolom Administrasi KP & Kewajiban 6 Tim Verifikator pada KP | `NEEDS CONFIRMATION` *(menunggu mentor)* | Hanya menahan **Modul 5.5** (`Master_KP`) & aturan wajib tim KP |
| `OPEN-03` | Autentikasi Sheet `USERS` (`username`, `nama`, `role`, `password_hash`, `status`) + 20 akun dummy | `ACCEPTED (Provisional Dev)` | Pengembangan tidak terhambat; SSO produksi di `OPEN-03-PROD` |
| `OPEN-03-PROD` | Kebijakan SSO Google Workspace BRIN & Retensi Drive Produksi | `NEEDS CONFIRMATION` *(sebelum produksi)* | Hanya wajib sebelum **Fase 11 Modul 11.7** |
| `OPEN-04` | Prioritas Sumber Data Import Pensiun (Nominatif Data Pensiun = `NIP`, `Nama`, `Jenis Pemberhentian`, **`TMT Pensiun`**; `SIMPEG` = `No. HP`, `Unit Kerja`, `LKSDM`; `Eks-Instansi` = `Instansi Asal`; `SIASN` = `No. SK Pensiun`) | `ACCEPTED` | Berlaku di Database & Import Pensiun |
| `OPEN-05` | Periode = Bulan TMT; Carry Forward = proses belum selesai; Reopen = `ADMIN` / `SUPER_ADMIN`; Audit wajib | `ACCEPTED` | Berlaku di Period, Verification, Audit |
| `OPEN-05-SLA` | Ketentuan SLA / Target Waktu KPI *"Melewati Target"* | `NEEDS CONFIRMATION` *(menunggu mentor)* | Hanya menahan 1 metrik opsional SLA di **Modul 9.1** |
| `OPEN-06` | Import Mutasi (`ADMIN`/`TIM_MUKESRA`), Verifikator lihat semua & export *read-only*, Kelola User (`SUPER_ADMIN`/`ADMIN`) | `ACCEPTED` | Berlaku di RBAC, Master Data, Reports |
| `OPEN-06-IMPORT` | Hak `TIM_MUKESRA` untuk Import Pensiun / Umum (non-Mutasi) | `NEEDS CONFIRMATION` | Default aman sementara: hanya `ADMIN`/`SUPER_ADMIN` |
| `OPEN-07` | Penyimpanan Drive (`PDF/JPG/JPEG/PNG`, maks `10 MB`, `Restricted`, `Soft archive`) | `ACCEPTED` | Berlaku di Document Management |
| `OPEN-08` | Notifikasi internal in-app sebagai prioritas awal; email opsional lanjutan | `ACCEPTED` | Berlaku di Notification |

---

## 10. Batasan Eksekusi Saat Ini

Fase 0 telah selesai diperbarui ke versi `0.2.0-docs` (`COMPLETED`). **Belum ada kode aplikasi yang dibuat** (`.gs`, `.html`, `appsscript.json`, folder `src/`, atau `tests/`) hingga rencana eksekusi **Fase 1 — Core Application** disetujui pengguna.
