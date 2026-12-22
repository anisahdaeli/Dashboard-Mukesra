# BUSINESS PROCESS — Alur Bisnis & Aturan Verifikasi

| Informasi Dokumen | Keterangan |
| --- | --- |
| **Versi Dokumen** | `0.2.0-docs` (Fase 0 — Diperbarui sesuai Konfirmasi `OPEN-01`, `OPEN-04`, `OPEN-05`, `OPEN-07`, `OPEN-08`) |
| **Tanggal Pembaruan** | 22 Desember 2026 |
| **Status** | `ACCEPTED` (kecuali `OPEN-02` Master KP, `OPEN-05-SLA`, `OPEN-06-IMPORT`) |
| **Pemilik Dokumen** | Agent 00 (Orchestrator), Agent 06–10 (Business & Period) |

---

## 1. Alur End-to-End Verifikasi Administrasi

```mermaid
flowchart TD
    A["Input Master Data\n(Manual + Auto-fill NIP / Import & Rekonsiliasi Excel)"] --> B["Validasi Data\n(Format NIP teks, Period ID = Bulan TMT, Duplikasi)"]
    B --> C{"Valid?"}
    C -- "Tidak / Konflik" --> D["Tampilkan Preview Konflik / Error\n(Review & Konfirmasi Admin)"]
    D --> B
    C -- "Ya" --> E["Simpan ke MASTER_* & Generate 6 Baris VERIFICATION_RECORDS\n(Checkbox: FALSE · Metode: Kosong)"]
    E --> F["Notifikasi Internal ke 6 Tim Verifikator\n(BMNP, Inspektorat, BPK, Pusdatin, BKPUK, Bagian Gaji)"]
    F --> G["Verifikasi Paralel per Tim\n(Checkbox TRUE/FALSE · Dropdown LINK/UNGGAH/SIMPEG · Bukti)"]
    G --> H{"Lengkap & Sah?"}
    H -- "Belum / Ada Kendala\n(needs_revision = TRUE + Catatan)" --> I["Notifikasi Perbaikan ke Tim Mukesra"]
    I --> G
    H -- "Semua Tim Wajib TRUE\n+ Metode & Bukti Valid" --> J["Status Siap Final (SIAP_FINAL)"]
    J --> K["Finalisasi oleh Tim Mukesra / Super Admin\n(Record Dikunci: FINAL)"]
    K --> L["Audit Log, Snapshot Periode & Laporan"]
```

---

## 2. Alur Khusus Per Jenis Proses

### 2.1 Proses Pensiun
- Menggunakan **4 sumber Excel** dengan prioritas resmi `OPEN-04` (lihat Bagian 5.1).
- `period_id` ditetapkan berdasarkan **Bulan `TMT Pensiun`** dari Nominatif Data Pensiun (`OPEN-05`).
- `SIMPEG 26112026` hanya memasok `No. HP`, `Unit Kerja`, dan `LKSDM` — **bukan** sumber utama `TMT Pensiun`.
- Setelah commit import, backend otomatis membuat 6 baris `VERIFICATION_RECORDS` (checkbox awal `FALSE`).

### 2.2 Proses Mutasi
- **Input Manual**: Cari `NIP` di `MASTER_PEGAWAI` → auto-fill identitas (`Nama`, `No HP`, `Instansi Asal`, `Unit Kerja Existing`, `LKSDM`). Petugas melengkapi data SK Mutasi (`Jabatan`, `Instansi Penerima`, `TMT Mutasi`, `TMT SK Pemberhentian`, `No SK Mutasi`, upload/link `Dokumen SK Mutasi`).
- **Import Excel**: Resmi dapat dilakukan oleh **`ADMIN` dan `TIM_MUKESRA`** (serta `SUPER_ADMIN`) sesuai Bab 2.2.C `Rencana-01.pdf` (`OPEN-06`).
- `period_id` ditetapkan berdasarkan **Bulan `TMT Mutasi`** (`OPEN-05`).

### 2.3 Proses Kenaikan Pangkat (KP) — `[NEEDS CONFIRMATION — OPEN-02]`
- Belum disetujui secara final. Struktur kolom administrasi KP dan apakah ke-6 tim verifikator seluruhnya wajib memverifikasi KP **menunggu konfirmasi mentor** sebelum **Modul 5.5** dikerjakan.

---

## 3. Aturan Verifikasi Model Excel (`OPEN-01` — `ACCEPTED`)

### 3.1 Pembagian Tim & Dokumen
`BMNP` (`Surat Bebas BMN`), `INSPEKTORAT` (`Surat Bebas Temuan`), `BPK` (`Surat Bebas TGR`), `PUSDATIN` (`Surat Bebas Laptop Sewa`), `BKPUK` (`Surat Bebas Sewa Kendaraan`), `BAGIAN_GAJI` (`SKPP`).

### 3.2 Komponen Kontrol & State Turunan KPI
Sesuai arahan pengguna (`OPEN-01`), UI menggunakan pola akrab seperti Excel:
1. **Checkbox Status Dokumen** (`is_checked`: `TRUE` / `FALSE`).
2. **Dropdown Pemenuhan Dokumen** (`fulfillment_method`: `-` / kosong | `LINK` | `UNGGAH` | `SIMPEG`).
3. **Bukti Dokumen / Link** (upload Google Drive PDF/JPG/JPEG/PNG maks 10 MB, atau tautan valid).
4. **Penanda Kendala & Catatan** (`needs_revision` + `verification_notes` pada modal/panel detail).

```mermaid
stateDiagram-v2
    [*] --> BELUM_DIVERIFIKASI: Record dibuat\n(is_checked=FALSE, metode="")
    BELUM_DIVERIFIKASI --> DALAM_PROSES: Metode dipilih / bukti diunggah\n(is_checked=FALSE, needs_revision=FALSE)
    BELUM_DIVERIFIKASI --> PERLU_PERBAIKAN: Tandai kendala + catatan wajib\n(is_checked=FALSE, needs_revision=TRUE)
    DALAM_PROSES --> PERLU_PERBAIKAN: Tandai kendala + catatan wajib\n(is_checked=FALSE, needs_revision=TRUE)
    PERLU_PERBAIKAN --> DALAM_PROSES: Bukti diperbarui\n(needs_revision=FALSE)
    DALAM_PROSES --> TERVERIFIKASI: Centang TRUE\n(wajib metode & bukti valid)
    PERLU_PERBAIKAN --> TERVERIFIKASI: Perbaikan selesai + centang TRUE\n(wajib metode & bukti valid)
    TERVERIFIKASI --> DALAM_PROSES: Batal centang TRUE -> FALSE\n(hanya sebelum FINAL, wajib alasan)
```

### 3.3 Aturan Validasi Backend Wajib

| Kondisi Input | `derived_status` | Syarat Validasi Backend |
| --- | --- | --- |
| `is_checked = FALSE`, `fulfillment_method = ""`, `needs_revision = FALSE` | `BELUM_DIVERIFIKASI` | Valid (status awal) |
| `is_checked = FALSE`, (`fulfillment_method != ""` atau ada bukti), `needs_revision = FALSE` | `DALAM_PROSES` | Valid |
| `is_checked = FALSE`, `needs_revision = TRUE` | `PERLU_PERBAIKAN` | **`verification_notes` wajib diisi** (`VALIDATION_ERROR` jika kosong); memicu notifikasi internal perbaikan |
| `is_checked = TRUE` | `TERVERIFIKASI` | **Wajib mutlak**: `fulfillment_method` ∈ {`LINK`, `UNGGAH`, `SIMPEG`}; jika `UNGGAH` wajib `active_document_id`/`drive_file_id`; jika `LINK` wajib URL valid; jika `SIMPEG` wajib referensi/URL atau tanda terkonfirmasi SIMPEG. Jika dilanggar → tolak dengan **`INVALID_STATUS_COMBINATION`** |
| Perubahan `TRUE → FALSE` | `DALAM_PROSES` / `PERLU_PERBAIKAN` | Hanya jika `record_status != FINAL` & periode `AKTIF`/`DIBUKA_KEMBALI`; **`verification_notes` (alasan) wajib diisi**; file bukti lama **tidak dihapus**; wajib tercatat di `AUDIT_LOG` |

---

## 4. Finalisasi, Penguncian, & Pembukaan Kembali (*Reopen*)

### 4.1 Syarat Finalisasi
Record dapat diubah ke status `FINAL` oleh `TIM_MUKESRA` atau `SUPER_ADMIN` hanya bila:
1. Seluruh tim verifikator wajib memiliki `is_checked = TRUE` (dengan metode dan bukti sah).
2. Tidak ada tim dengan `needs_revision = TRUE`.

### 4.2 Penguncian & Otoritas Reopen (`OPEN-05` — `ACCEPTED`)
- Record berstatus `FINAL` terkunci dari perubahan biasa (`RECORD_FINALIZED_LOCKED`).
- **Otoritas Reopen** (untuk record `FINAL` maupun periode `DITUTUP`): hanya **`ADMIN` atau `SUPER_ADMIN`**.
- `TIM_MUKESRA` dapat mengajukan permohonan reopen (memicu notifikasi internal `REOPEN_REQUEST` ke Admin/Super Admin).
- Setiap eksekusi reopen **wajib menyertakan alasan tertulis** dan dicatat permanen di `AUDIT_LOG`.

---

## 5. Prioritas Sumber Data Import Pensiun & Perlindungan Re-Import

### 5.1 Tabel Prioritas Sumber Data Resmi (`OPEN-04` — `ACCEPTED`)

| Atribut | Sumber Data Utama | Keterangan |
| --- | --- | --- |
| **NIP** | **Nominatif Data Pensiun** | Identitas & daftar utama pegawai pensiun |
| **Nama** | **Nominatif Data Pensiun** | Nama pegawai |
| **Jenis Pemberhentian** | **Nominatif Data Pensiun** | Mengikuti nilai pada nominatif |
| **TMT Pensiun** | **Nominatif Data Pensiun** | Tanggal pensiun (**`SIMPEG 26112026` bukan sumber utama**) |
| **No. HP** | **SIMPEG** | Kontak pegawai |
| **Unit Kerja** | **SIMPEG** | Unit kerja pegawai (`NAMA SATKER`) |
| **LKSDM** | **SIMPEG** | Data `KAWASAN SDM` dari SIMPEG |
| **Instansi Asal** | **Eks-Instansi** | Riwayat instansi asal sebelum BRIN |
| **No. SK Pensiun** | **Inbox SIASN – SIASN Pemberhentian** | Nomor SK pemberhentian (`No SK`) |

Apabila terdapat konflik nilai antar-file sumber untuk kolom selain aturan prioritas otomatis di atas, sistem wajib menandai `CONFLICT` pada layar Preview agar ditinjau admin.

### 5.2 Perlindungan Mutlak Saat Import Ulang
Import ulang tidak boleh menghapus atau menimpa:
1. Hasil verifikasi tim (`VERIFICATION_RECORDS`).
2. Dokumen unggahan & histori arsip (`DOCUMENT_RECORDS`).
3. Catatan verifikator (`verification_notes`).
4. Riwayat perubahan (`AUDIT_LOG`).
5. Status finalisasi (`record_status = FINAL`).

---

## 6. Periode Bulanan, *Carry Forward*, Dokumen, & Notifikasi

1. **Periode Berbasis Bulan TMT (`OPEN-05` — `ACCEPTED`)**: Setiap transaksi ditempatkan pada `period_id` (`PRD-YYYY-MM`) sesuai bulan TMT-nya (`tmt_pensiun` / `tmt_mutasi` / `tmt_kp`).
2. **Siklus Hidup Periode**: `DRAFT` → `AKTIF` → `DITUTUP` (+ generate snapshot) → `ARSIP` (read-only), serta `DIBUKA_KEMBALI` (khusus `ADMIN` / `SUPER_ADMIN` dengan alasan wajib di `AUDIT_LOG`).
3. **Carry Forward Selektif (`OPEN-05` — `ACCEPTED`)**: Proses yang belum selesai (`record_status != FINAL`) dapat diteruskan ke periode berikutnya dengan membuat `record_id` baru dan referensi `source_record_id`, **tanpa mengubah** record periode sebelumnya.
4. **Analisis Lintas Periode**: Wajib membedakan *Posisi Akhir Periode*, *Pegawai Unik* (`NIP` unik), dan *Aktivitas Verifikasi*.
5. **SLA / Target Waktu (`OPEN-05-SLA` — `NEEDS CONFIRMATION`)**: Menunggu ketentuan resmi dari mentor sebelum metrik KPI *"Jumlah Proses Melewati Target"* diaktifkan.
6. **Penggantian Dokumen (`OPEN-07` — `ACCEPTED`)**: Format `PDF, JPG, JPEG, PNG`, maksimal `10 MB`, akses `Restricted`, dan **soft archive** (file lama tetap disimpan dengan `is_current = false` sesuai kebijakan retensi instansi).
7. **Notifikasi (`OPEN-08` — `ACCEPTED`)**: Prioritas awal adalah **notifikasi internal in-app**. Notifikasi email bersifat opsional lanjutan (default nonaktif).
