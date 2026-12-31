# UI GUIDELINES — Standar Desain & Komponen Frontend

| Informasi Dokumen | Keterangan |
| --- | --- |
| **Versi Dokumen** | `0.2.0-docs` (Fase 0 — Diperbarui sesuai Konfirmasi `OPEN-01`, `OPEN-03`, `OPEN-06`, `OPEN-07`) |
| **Tanggal Pembaruan** | 22 Desember 2026 |
| **Status** | `ACCEPTED` (KPI SLA kondisional menunggu `OPEN-05-SLA`) |
| **Pemilik Dokumen** | Agent 04 (UI Design System) & Agent 05 (UI Components) |

---

## 1. Aturan Emas Design System

1. **Satu Sumber Tema Terpusat**: Seluruh warna, tipografi, radius, bayangan, dan ukuran tata letak **wajib** didefinisikan hanya di **`src/frontend/styles/Styles_Theme.html`**.
2. **Dilarang Hardcode Warna**: Tidak diperbolehkan menulis kode warna hex (`#...`) di file CSS/HTML komponen atau halaman lain.
3. **Reusable Components**: Gunakan kembali `Component_Sidebar`, `Component_Navbar`, `Component_Modal`, `Component_Table`, `Component_Form`, `Component_Loading`, dan `Component_Toast`.

---

## 2. Token Desain Wajib (`Styles_Theme.html`)

```css
:root {
  --color-primary: #17365D;
  --color-secondary: #2563EB;
  --color-accent: #0891B2;
  --color-success: #16A34A;
  --color-warning: #D97706;
  --color-danger: #DC2626;
  --color-background: #F1F5F9;
  --color-surface: #FFFFFF;
  --color-text: #1E293B;
  --border-radius: 10px;
  --sidebar-width: 260px;
  --font-family: "Inter", Arial, sans-serif;
}
```

---

## 3. Halaman Login (`Page_Login.html` — `OPEN-03` / `ADR-011`)

- Form login bersih dan responsif menggunakan token `Styles_Theme.html`: input **`Username`**, input **`Password`** (type `password` dengan toggle lihat/sembunyikan), tombol **Masuk**, indikator loading, dan area pesan error yang jelas (`AUTH_INVALID_CREDENTIALS` / `AUTH_USER_INACTIVE`).
- Dilarang menampilkan password asli/hash pada DOM maupun log konsol browser.

---

## 4. Tata Letak Aplikasi & Navigasi

### 4.1 Sidebar Dinamis (Menyesuaikan Role)
- **Dashboard Utama** (semua role)
- **Pemberhentian** → *Master Pensiun* (semua role; Verifikator *read-only* kecuali sel timnya)
- **Mutasi** → *Master Mutasi*, *Input Mutasi* (*Input* hanya `SUPER_ADMIN`/`ADMIN`/`TIM_MUKESRA`)
- **KP** → *Master KP*, *Input KP* *(implementasi menunggu `OPEN-02`)*
- **Verifikasi Dokumen**
- **Import Data** (`SUPER_ADMIN`, `ADMIN`, `TIM_MUKESRA` untuk Mutasi; Pensiun: `OPEN-06-IMPORT`)
- **Laporan & Analisis** (semua role, *read-only export* untuk Verifikator)
- **Riwayat Periode**
- **Notifikasi** (internal in-app dengan unread badge)
- **Pengaturan** → *Manajemen Pengguna* (`SUPER_ADMIN`/`ADMIN`), *Hak Akses* (`SUPER_ADMIN`), *Periode*, *Referensi Status*, *Audit Log*

---

## 5. Standar UX Pembaruan Fase 6 (`2026-12-28`)

### 5.1 Glosarium Bahasa Indonesia Baku
| Istilah Lama / Campuran | Istilah Baku Damus |
| --- | --- |
| Upload & Parse | Unggah & Baca File |
| Mapping Kolom / Preset Mapping | Pemetaan Kolom / Templat Pemetaan |
| Auto-Suggest | Deteksi Otomatis |
| Preview & Konflik | Pratinjau & Konflik |
| Commit & Log | Simpan & Riwayat |
| Export CSV | Ekspor CSV |
| Status Turunan / Status Record | Status Verifikasi / Status Berkas |
| SKIP / NEW / INVALID | Lewati / Data Baru / Tidak Valid |

### 5.2 Kolom Freeze Ringkas & Toggle
- Lebar sticky default: `No` (`2.65rem`), `NIP` (`9.75rem`, `ellipsis` + tooltip `title`), `Nama` (`9.5rem`, `ellipsis` + tooltip `title`).
- Tersedia tombol **`Lepas Freeze` / `Bekukan Kolom`** (`.ui-table--unfrozen`) untuk memperluas area kerja pada layar laptop/kecil.

### 5.3 Modal Pop-up `Detail Pegawai 360°` & Swipe Tabs
- Membuka detail dari Master Pegawai, Pensiun, Mutasi, atau KP menggunakan overlay modal (`.ui-detail-modal-backdrop` + `.ui-detail-modal-card`) tanpa meninggalkan tabel maupun mereset scroll/filter.
- 4 tab: **Ringkasan**, **Pensiun**, **Mutasi**, **KP** — mendukung scroll vertikal, tombol Sebelumnya/Berikutnya, gesture sentuh swipe horizontal (`>= 48px`), tutup via `×`, klik backdrop, atau `Escape`.

### 5.4 Tab Dashboard Utama & Mode Publik
- Saat tautan dibuka tanpa login, tampil langsung **Dashboard Utama** (mode monitoring publik) dengan tombol **`Masuk (Login)`** di navbar.
- Urutan tab wajib di semua peran: **`Master Pensiun`** (default aktif) → **`Master Mutasi`** → **`Master KP`**, masing-masing dengan pencarian, filter, dan cache independen.

### 5.5 Utility Wrap Text 2–3 Baris Kolom Panjang (`Styles_Table.html`)
- Kolom teks panjang (`Unit Kerja` / `Unit Kerja Existing`, `Instansi Asal` / `Instansi Penerima`, `Jabatan`, `Jenis Pemberhentian`, `No. SK`, `Dokumen SK`, `Email`, `Pangkat/Golongan`, `Unor`, `Keterangan`) menggunakan class reusable **`.ui-cell-wrap`** (`min-width: 10.5rem; max-width: 16.5rem`, varian **`.ui-cell-wrap--wide`** `12.5rem–19rem`) serta wrapper dalam **`<div class="ui-cell-clamp" title="...">`** (`-webkit-line-clamp: 3; white-space: normal; word-break: break-word; overflow-wrap: anywhere; overflow: hidden`).
- Selalu sertakan atribut **`title`** berisi teks lengkap agar isi yang terpotong pada baris ke-3 tetap mudah dibaca saat hover.
- Wrapper dalam (`<div>`) menjaga `<td>` tetap `display: table-cell` sehingga alignment kolom freeze (`NIP` & `NAMA`) tidak terganggu.

### 4.2 Navbar / Header Atas
- Judul halaman & breadcrumb singkat.
- **Indikator & Pemilih Periode Bulan TMT** (contoh: `Januari 2027 · Periode Aktif` atau banner `ARSIP · Read-only`).
- Ikon lonceng Notifikasi (unread badge).
- Info pengguna aktif (Nama, Username, Role/Tim) + tombol **Logout**.

---

## 5. Desain Dashboard Utama

1. **Baris KPI Utama**: Kartu jumlah **Pensiun**, **Mutasi**, **KP**, **Total Proses**, **Sudah Selesai**, **Dalam Proses**, **Belum Diverifikasi**, **Perlu Perbaikan**, dan **Dokumen Belum Lengkap**. *(Kartu **"Melewati Target (SLA)"** disembunyikan/ditandai opsional hingga ketentuan mentor `OPEN-05-SLA` dikonfirmasi.)*
2. **Progres Penyelesaian Keseluruhan**: Progress bar dengan persentase (`X dari Y proses selesai`).
3. **Progres Verifikasi 6 Tim**: Daftar progress bar horizontal (`BMNP`, `Inspektorat`, `BPK`, `Pusdatin`, `BKPUK`, `Bagian Gaji`).
4. **Grafik Tren Penyelesaian Periode**: Grafik garis multi-seri (Pensiun, Mutasi, KP) — *100% dari database pada produksi*.
5. **Filter Analisis**: Bulan, Triwulan, Semester, Tahun, Jenis Proses, Unit Kerja, LKSDM, Tim Verifikator, dan Status Turunan.

---

## 6. Komponen Kontrol Verifikasi Ala Excel (`OPEN-01` — `ACCEPTED`)

Setiap sel tim verifikator (baik pada *Mode Master Data* maupun *Mode Detail Pegawai*) terdiri dari:
1. **Checkbox Status (`TRUE` / `FALSE`)** — *disabled* jika pengguna bukan tim terkait, record `FINAL`, atau periode tertutup.
2. **Dropdown Metode Pemenuhan** — opsi: `-` (Kosong), `LINK`, `UNGGAH`, `SIMPEG`.
3. **Aksi Bukti (Link / Upload)** — jika `UNGGAH`: tombol upload (`PDF/JPG/JPEG/PNG`, maks `10 MB`) + link lihat file + riwayat arsip versi lama; jika `LINK`/`SIMPEG`: input/tautan URL valid.
4. **Ikon Catatan / Tandai Kendala** — membuka modal kecil untuk mengisi `needs_revision` dan `verification_notes` (wajib saat menandai kendala atau membatalkan centang `TRUE → FALSE`).

*(Validasi visual langsung: jika pengguna mencoba mencentang `TRUE` sebelum memilih metode pemenuhan dan melampirkan bukti, tampilkan peringatan toast agar memenuhi syarat backend `INVALID_STATUS_COMBINATION`.)*

---

## 7. Komponen Tabel Master Bergaya Spreadsheet (`Component_Table.html`)

### 7.1 16 Fitur Wajib Tabel Master
1. Freeze header.
2. Freeze kolom identitas (`No`, `NIP`, `Nama`).
3. Horizontal & vertical scrolling halus.
4. Search global (`NIP` / `Nama`).
5. Filter per kolom.
6. Sorting naik/turun.
7. Pagination & pilihan jumlah baris (`10 / 25 / 50 / 100`).
8. Edit sesuai hak akses kolom (Verifikator **dapat melihat seluruh kolom**, tetapi hanya sel timnya yang dapat diedit; kolom lain berstatus *read-only* dengan penanda gembok/muted).
9. Tombol **Detail Pegawai**.
10. **Export data hasil filter** (tersedia untuk semua role secara *read-only*).
11. Indikator perubahan belum disimpan (*unsaved changes*).
12. Konfirmasi sebelum menyimpan.
13. Notifikasi berhasil / gagal (`Component_Toast.html`).
14. Badge warna status turunan (`TERVERIFIKASI`, `DALAM_PROSES`, `PERLU_PERBAIKAN`, `BELUM_DIVERIFIKASI`) dari token `Styles_Theme.html`.
15. Penyimpanan preferensi tampilan (`localStorage`).
16. Banner proteksi periode (`DITUTUP` / `ARSIP` / `FINAL`).

### 7.2 Dua Mode Tampilan Wajib
1. **Mode Master Data**: Tabel lebar 29–33 kolom bergaya spreadsheet.
2. **Mode Detail Pegawai**: Kartu identitas pegawai + 6 kartu tim verifikator dalam satu halaman vertikal tanpa scroll horizontal.

---

## 8. Responsivitas, State UI, & Aksesibilitas

- Desktop lebar (≥1280px prioritas tabel master), tablet (sidebar collapsible), mobile (kartu ringkas & *Mode Detail Pegawai*).
- State wajib: *Loading*, *Empty*, dan *Error* dengan aksi coba lagi.
- Aksesibilitas: Kontras warna WCAG AA, ukuran font ≥14px, `aria-label` pada tombol ikon, dan navigasi keyboard (`Tab`, `Enter`, `Escape`).

---

## 9. Inventaris API Komponen Global Fase 4 (Untuk Fase 5–10)

| Global Object | File Sumber | Method Utama |
| --- | --- | --- |
| `window.MukesraSidebar` | `Component_Sidebar.html` | `init`, `setMenus`, `setActivePage`, `toggleCollapsed`, `openMobile`, `closeMobile`, `setRoleInfo`, `setUnreadCount`, `onNavigate` |
| `window.MukesraNavbar` | `Component_Navbar.html` | `init`, `setUser`, `setPageMeta`, `setActivePeriod`, `setPeriodOptions`, `setUnreadNotifications`, `onPeriodChange`, `onLogout` |
| `window.MukesraRouter` | `Script_Router.html` | `init`, `registerRoute`, `canAccessPage`, `navigate`, `getCurrentPage`, `getRouteMeta`, `onRouteChange` |
| `window.MukesraModal` | `Component_Modal.html` | `init`, `open`, `confirm` *(mendukung `requireReason`)*, `alert`, `close`, `isOpen` |
| `window.MukesraForm` | `Component_Form.html` | `createField`, `setFieldError`, `setFieldSuccess`, `clearFieldState`, `validateValue`, `validateForm`, `serializeForm`, `resetForm`, `setButtonLoading`, `withButtonLoading` *(`try...finally`)*, `createVerificationCellControl` *(`OPEN-01`)* |
| `window.MukesraTable` | `Component_Table.html` | `VERIFIER_TEAMS`, `PAGE_SIZES`, `buildCsvContent`, `buildPaginationSequence`, `renderPaginationControls`, `getSampleMasterDataset`, `create` *(16 fitur wajib + `hasActiveFilters`, `clearFilters`, `patchRowVerification`, Mode Detail Pegawai)* |
| `window.MukesraLoading` | `Component_Loading.html` | `show`, `hide`, `reset`, `withLoading`, `renderSkeleton`, `renderEmptyState`, `renderErrorState` |
| `window.MukesraToast` | `Component_Toast.html` | `show`, `success`, `warning`, `error`, `info`, `dismiss`, `clearAll`, `getActiveCount` |
| `window.MukesraApp` | `Script_App.html` | `init`, `switchDashboardTab`, `checkForUpdates`, `stopRealtimeSync`, `getDataVersion`, `getPreviewTable`, `getBootstrap` |
| `window.MukesraVerification` | `Script_Verification.html` | `init`, `openModal`, `closeModal`, `openFinalizeConfirm`, `openReopenModal`, `loadQueue`, `resetSessionState`, `STATUS_LABELS`, `STATUS_DESCRIPTIONS` |
| `window.MukesraDocument` | `Script_Document.html` | `validateClientFile`, `uploadFile`, `registerLink`, `getHistory` |
| `window.MukesraImport` | `Script_Import.html` | `init`, `openPage`, `switchMainTab`, `filterSourceHeaders`, `detectHeaderRow`, `resetWizard`, `runPreview`, `applyResolution`, `commitBatch`, `loadHistory` |


---

## Pembaruan Fase 6 — Pagination Bernomor, Viewport Tinggi, Splash Sesi, Label Berkas Tim, & Navigasi Ringkas (2026-12-29)

- **Pagination Bernomor Terpusat (`MukesraTable.renderPaginationControls`)**: Seluruh tabel berpaginasi (Master Pensiun, Master Mutasi, Master KP, Master Pegawai, Preview Import, Riwayat Import Log, dan Manajemen Pengguna) memakai format seragam `Halaman X dari Y (Z baris)` dengan tombol `<` / `>`, deretan angka halaman aktif kontras, dan pemotongan elipsis (`1 ... 5 [6] 7 ... 20`) untuk > 7 halaman tanpa reload penuh.
- **Tinggi Container Tabel (~10 Baris Terlihat)**: `.ui-table-viewport` menggunakan `min-height: clamp(420px, 56vh, 560px)` dan `max-height: clamp(500px, 68vh, 760px)` (responsif di mobile) dengan `padding` sel ringkas agar ~10 baris tampil langsung tanpa scroll vertikal sambil menjaga sticky header dan freeze `No`/`NIP`/`Nama`.
- **Splash Verifikasi Sesi (`#app-auth-splash`)**: Saat refresh browser dengan token tersimpan di storage (`MukesraAuth.hasStoredSession() === true`), antarmuka menampilkan splash bersih *"Memverifikasi sesi..."* dan menahan render Dashboard Publik hingga validasi selesai sehingga tidak terjadi *flash* layar publik.
- **Label Resmi Nama Berkas per Tim Verifikator**: Header kolom dan kartu detail menampilkan sub-header resmi sesuai `DB_Initializer.gs`:
  - `BMNP`: *Surat Bebas BMN*
  - `INSPEKTORAT`: *Surat Bebas Temuan*
  - `BPK`: *Surat Bebas TGR*
  - `PUSDATIN`: *Surat Bebas Laptop Sewa*
  - `BKPUK`: *Surat Bebas Sewa Kendaraan*
  - `BAGIAN_GAJI`: *SKPP*
  - *(OPEN ITEM: `MUKESRA` untuk Pensiun menggunakan `No. SK Pensiun` dari SIASN; `SK_KP` masih provisional `OPEN-02`.)*
- **Navigasi Ringkas**: Menu duplikat (`Pemberhentian`, `Mutasi`, `Kenaikan Pangkat`: `pensiun`, `mutasi`, `mutasi-input`, `kp`, `kp-input`) disembunyikan dari sidebar karena sudah terpadu dalam tab Dashboard Utama (`Master Pensiun` → `Master Mutasi` → `Master KP`). Aksi asli (`+ Tambah Pensiun`, `+ Input Mutasi`, `+ Input KP`, banner provisional `OPEN-02`) tetap tersedia langsung di masing-masing tab Dashboard. Sidebar tetap menampilkan `Master Pegawai`, `Import & Rekonsiliasi`, `Riwayat Import Log`, serta menu Admin sesuai RBAC.


---

## Pembaruan UI Fase 7 — Modal Verifikasi 6 Tim, Standarisasi Status, Filter Multi-Tim, Sorotan Lembut, & Pencarian Kolom Import (`COMPLETED`, 2026-12-30)

- **4 Kategori `Status Berkas` Standar (+ Kompatibilitas Data Lama)**: **`Diunggah`** (*Dokumen tersedia, lengkap, dan valid*), **`Dalam Proses`** (*Dokumen sedang diproses oleh unit penerbit*), **`Belum Ada`** (*Dokumen belum dimiliki atau belum diajukan*), dan **`Tidak Diterbitkan`** (*Tidak berlaku atau diterbitkan untuk pegawai ini*), dengan normalisasi aman untuk status lama (`Terverifikasi`, `Belum Diverifikasi`, `Tidak Berlaku`, `AKTIF`, `Perlu Perbaikan`).
- **Sel Tim Ringkas 2 Baris & Lebar Seragam (`.ui-table__col--team` = `152px`)**: Pada tabel utama Dashboard dan Master (`Pensiun`, `Mutasi`, `KP`), seluruh 6 kolom tim memiliki `width`/`min-width`/`max-width` tetap `152px`, berupa 1 tombol klik `.verif-cell-btn`:
  - **Baris 1:** Badge status (`Diunggah`, `Dalam Proses`, `Belum Ada`, `Tidak Diterbitkan`, atau `Perlu Perbaikan` + penanda `!`).
  - **Baris 2:** Label metode ringkas (`Unggah`, `Tautan`, `SIMPEG`, `Diproses unit`, `Tidak berlaku`, atau `Belum ada bukti`) dengan `text-overflow: ellipsis` serta teks keterangan lengkap & nama berkas di tooltip `title`.
- **Standar Istilah Metode Pemenuhan (Bahasa Indonesia Baku)**: Gunakan **`Unggah`** (kode `UNGGAH`), **`Tautan`** (kode `LINK`), dan **`SIMPEG`** secara konsisten di tabel, modal, Detail 360°, dan riwayat.
- **Modal Verifikasi (`#verif-modal-backdrop`)**: Terintegrasi dari klik sel tim di tabel utama, kartu 6 tim di modal `Detail Pegawai 360°`, dan menu sidebar `Verifikasi Dokumen`.
  - **Form Ringkas Tanpa Checkbox Redundan**: `1. Status Berkas` (dengan keterangan dinamis `#verif-status-desc` tepat di bawah dropdown), `2. Pemenuhan Dokumen`, `3. Bukti Dokumen`, dan `Catatan / Keterangan`. Status dokumen (`is_checked`) diturunkan otomatis di backend (`true` saat `Diunggah`).
  - **Sticky Footer (`.verif-modal-footer`)**: Maksimal **1 tombol aksi utama + `Tutup`** sesuai role & status (`Simpan` / `Ajukan Ulang` untuk Verifikator & `SUPER_ADMIN`, `Minta Perbaikan` untuk `TIM_MUKESRA`, hanya `Tutup` untuk mode baca / `FINAL`).
  - **Alur Terpadu**: Unggah berkas / tautan / referensi SIMPEG otomatis diproses saat menekan **`Simpan`** atau **`Ajukan Ulang`**, lengkap dengan pratinjau berkas terpilih dan tautan **`Buka Berkas`** aman pada berkas aktif.
  - **Accordion Riwayat (`<details class="verif-accordion">`)**: *Riwayat Perubahan & Perbaikan* dan *Riwayat Dokumen (Aktif & Arsip)* default **tertutup** dengan badge jumlah item.
- **Kunci `FINAL` & Buka Kunci**: Badge **`Final / Terkunci`** tampil di tabel dan Detail 360°; tombol **`Finalisasi`** hanya aktif bila 6/6 tim berstatus `Terverifikasi`/`Tidak Berlaku`; tombol **`Buka Kunci`** khusus `ADMIN`/`SUPER_ADMIN` dengan alasan tertulis wajib.
- **Urutan Dropdown & Kunci Pemenuhan Dokumen**: Dropdown **`1. Status Berkas`** dan filter **`Status Berkas Tim`** menggunakan urutan **`Diunggah`** → **`Dalam Proses`** → **`Belum Ada`** → **`Tidak Diterbitkan`**. Saat status bukan `Diunggah`, **`2. Pemenuhan Dokumen`** otomatis terkunci (`.verif-field--locked` + petunjuk) dan panel bukti disembunyikan; dokumen latar belakang tetap dipertahankan di `DOCUMENT_RECORDS` dan dipulihkan otomatis saat kembali ke `Diunggah`.
- **Penamaan Filter 1:1 & `Cakupan Tim`**: **`Status Verifikasi`** (5 status agregat 6 tim), **`Status Kunci`** (`record_status`: `Aktif`, `Siap Final`, `Final / Terkunci`, `Dibuka Kembali`), dan **`Status Berkas Tim`** (4 status per tim) lengkap dengan **`Cakupan Tim`** (`Salah Satu Tim`, `Semua 6 Tim`, atau `Tim Tertentu` dengan logika **DAN**).
- **Feedback Tombol & Sorotan Kolom Tim Aktif**: Gunakan `MukesraForm.withButtonLoading(btn, label, asyncFn)` (spinner inline, `disabled`, `minWidth` stabil, `:active` press feedback). Khusus akun `VERIFIKATOR_*`, kolom tim miliknya disorot lembut menggunakan `--color-surface-alt`, border slate `1.5px–2px solid var(--color-border-strong)`, serta badge inline **`Tim Anda`** bernuansa netral (`--color-surface-hover` + `--color-neutral-text`, lebar kolom tetap `152px`).
- **Tombol `Bersihkan Filter` & Pencarian Kolom Import**: Setiap tabel berfilter menyediakan tombol **`Bersihkan Filter`** (`disabled` saat seluruh filter masih default) yang mereset pencarian, seluruh dropdown/cakupan/checkbox tim, dan mengembalikan pagination ke halaman 1. Pada tahap Pemetaan Kolom Import, tersedia pencarian kolom global (`#import-col-global-search`) dan per-picker (`.import-col-search-box`) yang *case-insensitive*, dilengkapi tombol `×`, indikator `"Kolom tidak ditemukan"`, serta mempertahankan header yang sudah dipilih agar pemetaan field lain tidak ter-reset.

---

## Pembaruan UI Fase 8 — Deteksi Otomatis, `Periode Rekonsiliasi` (3 Tab), Scoping Period Switcher, & Tab `Riwayat Periode` Detail 360° (2026-12-30)

- **Navigasi Terpadu Tanpa Duplikasi**: Menu periode disatukan di bawah grup **`ANALISIS & HISTORI`** dengan label **`Periode Rekonsiliasi`** (`settings-periods` disembunyikan dari sidebar tetapi tetap berfungsi sebagai alias route ke tab `Periode Aktif`). Tombol navigasi kembali menggunakan gaya outline sekunder **`← Kembali ke Dashboard`**.
- **Navbar Atas Satu Baris & Scoping Period Switcher (`Component_Navbar.html`, `Script_App.html`, `Styles_Layout.html`, `Styles_Responsive.html`)**: Tata letak desktop `flex-wrap: nowrap` dengan lebar dropdown terkontrol (`max-width: 15.5rem`, `ellipsis`) agar tombol `Notifikasi`, profil, dan `Keluar` tidak pernah turun baris; wrap rapi hanya pada layar kecil (`<= 900px`). Pill `#navbar-period-badge` otomatis disembunyikan ketika dropdown Period Switcher `#navbar-period-select` tampil (mencegah duplikasi badge `Semua Periode`). Dropdown **Period Switcher hanya ditampilkan di Dashboard Utama (`Pensiun`, `Mutasi`, `KP`) dan Laporan & Analisis** (`PERIOD_SWITCHER_VISIBLE_PAGES`), serta disembunyikan di `Import & Rekonsiliasi`, `Riwayat Import Log`, `Notifikasi`, `Manajemen Pengguna`, `Referensi Status`, `Audit Log`, dan `Periode Rekonsiliasi`. Default Dashboard otomatis memuat rentang **`Periode Kerja Aktif`**; baris di luar periode aktif tampil *read-only* saat memilih `Semua Periode`.
- **Halaman `Page_Period.html` & `Styles_Period.html` (`window.MukesraPeriod`)**: Zero hex (100% token `Styles_Theme.html`), disederhanakan menjadi **3 tab ringkas** tanpa kewajiban buat periode manual:
  1. **`Periode Aktif`** (`#period-tab-active`): kartu ringkasan Periode Kerja Aktif (status, rentang, jumlah Pensiun/Mutasi/KP/Total, aksi cepat `Edit Rentang`, `Tutup & Simpan Snapshot`, `Buka Kunci`), banner `Perbaiki Format Label` (bila ada label `Date` korup), serta panel pemilih cepat **deteksi otomatis** (`Bulanan`, `Triwulan`, `Semester`, `Tahunan`, `Semua Periode`, dan **`Rentang Kustom` Dari–Sampai lintas tahun**) dengan tombol **`Aktifkan`** dan **`Edit Rentang Aktif`**.
  2. **`Riwayat Rekonsiliasi`** (`#period-tab-history`): toolbar filter + **`Bersihkan Filter`** + pagination (12 baris/halaman), tabel siklus hidup (`Periode / Rentang`, `Status`, `Jumlah Data (P / M / KP)`, `Snapshot`, `Diubah Oleh`, `Waktu`, `Alasan / Catatan`, `Aksi`: `Aktifkan`, `Edit Rentang`, `Tutup & Simpan Snapshot`, `Arsipkan`, `Buka Kunci`, `Snapshot`, dan `Hapus` aman), panel lipat **`Log Audit Aktivitas Periode`**, serta panel lipat opsional **`Carry Forward Data Antar Bulan TMT`** (khusus Admin/Koordinator).
  3. **`Analisis Lintas Periode`** (`#period-tab-analytics`): filter hierarkis `Semua Periode` / `Bulanan` / `Triwulan (T1–T4)` / `Semester (S1–S2)` / `Tahunan` / **`Rentang Kustom (Dari – Sampai)`**, default **Tahun aktif** pada rentang spesifik (banner peringatan jika memilih `Semua Tahun`), dropdown `Pilih Periode` cukup lebar (`min-width: 15rem`), tombol **`Bersihkan Filter`**, skeleton loader otomatis disembunyikan saat data tampil (`analyticsLoadSeq`), 3 kartu metrik, progress bar 6 tim & 3 layanan, serta tabel tren bulanan.
- **Standarisasi `Bersihkan Filter`**: Seluruh tabel berfilter (`Pensiun`, `Mutasi`, `KP`, `Master Pegawai`, `Verifikasi Dokumen`, `Import Preview & Log`, `Riwayat Rekonsiliasi`, `Analisis Lintas Periode`, dan **`Manajemen Pengguna`**) menggunakan label **`Bersihkan Filter`** (`disabled` saat filter default, mereset seluruh filter & kembali ke Halaman 1).
- **Tab `Riwayat Periode` di Modal `Detail Pegawai 360°` (`Page_Pegawai.html`, `Script_MasterData.html`)**: Tab ke-5 menampilkan matriks kronologis perkembangan 6 tim (`BMNP`, `Inspektorat`, `BPK`, `Pusdatin`, `BKPUK`, `Bagian Gaji`) per periode bulan TMT + progres & status kunci.
- **Mode Publik Read-Only**: Tombol `Analisis Lintas Periode` pada Dashboard Utama membuka panel ringkasan agregat `#dash-public-analytics-panel` tanpa `NIP`, `No. HP`, tautan dokumen, catatan internal, atau tombol aksi tulis.
- **Buku Saku Pengguna**: Lihat [BUKU_SAKU_PERIODE.md](BUKU_SAKU_PERIODE.md).

---

## Pembaruan UI Fase 9 — Dashboard Kompak 3 Baris, `Rentang Kustom...` Navbar, Drill-Down Lintas 3 Tab, & Cetak/PDF (`IMPLEMENTED`, 2026-12-30)

- **Tata Letak Kompak `Dashboard Utama` (`Styles_Dashboard.html`, `Script_Dashboard.html`, `Script_App.html`)**: Zero hex & zero `.innerHTML`, seimbang pada `1280px–1440px` untuk mode login maupun publik:
  - **Banner Publik Tipis**: `.dash-public-banner--compact` pada mode belum login.
  - **Baris 1 — KPI 5 Kolom Sejajar (`.dash-kpi-row-5`)**: 1 baris penuh (`Total Berkas Aktif`, `Diunggah`, `Dalam Proses`, `Belum Ada`, `Tidak Diterbitkan`), berbasis **baris pegawai/layanan** (cocok 100% dengan tabel saat diklik *drill-down*), lengkap dengan tooltip satuan dan sub-meta `Pegawai Unik`, `Final / Aktif`, & `Revisi`.
  - **Baris 2 — Grafik Ringkas 2 Kolom (`~65% / ~35%`) + Collapse/Expand**: kiri berisi *stacked bar* horizontal 6 tim (4 status aktual + `Perlu Perbaikan`), kanan berisi perbandingan 3 layanan + chip **Perlu Perhatian Cepat** (`Perlu Perbaikan`, `Belum Ada`, `Siap Final`, `Final / Terkunci`). Tombol **`Lipat Grafik` / `Tampilkan Grafik`** tersimpan di `localStorage`.
  - **Baris 3 — Toolbar Tab & Aksi 1 Baris**: tab `Master Pensiun | Master Mutasi | Master KP` (dengan badge hitungan `.dash-tab__count` saat *drill-down* aktif) di kiri; `Cari Detail Pegawai (NIP)` (login), tombol sekunder berbingkai `Laporan & Analisis` (login) / `Analisis Lintas Periode` (publik), dan `↻ Muat Ulang Data` di kanan.
- **`Period Switcher` Navbar `<optgroup>` & Dialog `Rentang Kustom...` (`Component_Navbar.html`)**: Tetap 1 dropdown satu baris (`max-width: 15.5rem`, `ellipsis`) dengan grup `Periode Kerja Aktif`, `Semua Periode`, `Tahunan`, `Semester`, `Triwulan`, `Bulanan`, dan opsi **`Rentang Kustom (Dari – Sampai)...`** (dialog `MukesraModal` dengan validasi `Sampai >= Dari`; batal/tutup tidak mengubah periode aktif). Tersinkron otomatis antara `Dashboard Utama` dan `Laporan & Analisis`.
- **Drill-Down Lintas 3 Tab & `Bersihkan Filter`**: Klik kartu KPI, chip perhatian, atau segmen grafik tim memasang filter ke ketiga tab (`Pensiun`, `Mutasi`, `KP`) sekaligus, menampilkan badge hitungan hasil filter di tiap tab + `#dash-drilldown-bar`, otomatis pindah ke tab pertama yang memiliki data `> 0` jika tab aktif kosong, dan **`Bersihkan Filter`** mereset ketiga tab sekaligus ke Halaman 1.
- **Halaman `Laporan & Analisis` & Cetak/PDF Bersih (`Page_Reports.html`, `Script_Reports.html`, `@media print`)**: Menampilkan KPI, banner status `OPEN-05-SLA` non-fiktif, grafik 6 tim/3 layanan/tren bulanan, tabel analisis & peringkat tim, pratinjau nominatif ter-redaksi RBAC, tombol `Unduh CSV Nominatif (UTF-8)`, `Unduh CSV Rekap 6 Tim`, dan `Cetak / Simpan PDF` ber-kop resmi.

---

## Pembaruan UI Fase 10 & Penyempurnaan UI/UX (`IMPLEMENTED`, 2026-12-30, commit `942903e`)

- **Ikon Lonceng & Popover Notifikasi Navbar (`Component_Navbar.html`, `Script_Notifications.html`, `Styles_Layout.html`, `Styles_Notifications.html`)**: Menu `Notifikasi` dihapus dari sidebar kiri. Tombol `#navbar-notif-btn` (hanya tampil saat login; tersembunyi di mode publik) berbentuk ikon lonceng persegi ringkas (`.navbar-notif-bell`, `2.35rem × 2.35rem`) dengan teks `sr-only` dan badge *unread* overlay `#navbar-notif-badge` (dengan aturan `.navbar-notif-badge[hidden] { display: none; }`). Klik membuka *popover card* `#navbar-notif-popover` berisi filter `Semua`/`Belum Dibaca`, tombol ikon `Tandai Semua Dibaca`, `Muat Ulang`, `Tutup (Esc)`, `Tandai Dibaca` per item, badge `periodId`, dan *deep link*.
- **Halaman `Pusat Monitoring Kinerja` (Khusus Tim Verifikator — `Page_Monitoring.html`, `Script_Monitoring.html`)**: Menggantikan menu `Verifikasi Dokumen` di sidebar bagi `VERIFIKATOR_*` (Admin/Mukesra tetap melihat `Verifikasi Dokumen`). Dropdown `Period Switcher` aktif di halaman ini. Memuat:
  1. Banner status `OPEN-05-SLA` non-fiktif dan **3 Kartu Ringkasan Kinerja** (`Perlu Perbaikan` + tombol drill-down Dashboard, `Status Periode Aktif`, `Aktivitas Hari Ini / 7 Hari` cakupan tim).
  2. **`Riwayat Log Kinerja Tim`** (pencarian cepat, filter layanan/aktivitas/rentang tanggal, pagination bernomor, dan `Bersihkan Filter`). *(Tabel kerja khusus tim yang redundan telah dihapus; pengerjaan data dipusatkan di Dashboard Utama.)*
- **Sistem Ikon Aksi, Tooltip Anti-Clip, & Ikon Pensil Sel Tim (`Component_Form.html`, `Styles_Components.html`, `Component_Table.html`, `Styles_Verification.html`)**: Tombol aksi tabel/toolbar menggunakan ikon SVG seragam (`MukesraIcons.createIconButton`) lengkap dengan `aria-label` dan tooltip hover CSS `[data-tooltip]` (opsi `data-tooltip-align="right"` mencegah tooltip terpotong di sisi kanan). Sel kerja 6 tim menyertakan indikator pensil kecil (`.verif-cell-edit-icon`) tanpa mengubah alur klik modal verifikasi.
- **Mode *Fullscreen* Fokus Master Data & Fix Kolom *Sticky* (`Styles_Layout.html`, `Styles_Table.html`, `Styles_Responsive.html`, `Script_App.html`)**: Satu tombol tunggal `#dash-btn-fullscreen` (`data-fullscreen-toggle="true"`, sinkron ikon `fullscreen` ↔ `exit-fullscreen` dan keluar dengan `Esc`) menyembunyikan sidebar, header, KPI, dan grafik sehingga fokus penuh pada tab `Master Pensiun | Master Mutasi | Master KP` dan tabel kerja. Aturan `th.`/`td.` pada `.ui-table__col--sticky-no/nip/nama` terkualifikasi penuh (tanpa `position: relative` di sel dasar) dengan latar solid saat `:hover`/`.ui-table-row--dirty`.
- **Halaman `Audit Log` (`Page_Audit.html`, `Script_Audit.html`)**: Badge `Append-Only`, filter multi-kriteria (cari cepat NIP/nama/record/aktor, rentang tanggal, kategori/aksi spesifik, aktor, modul) + `Bersihkan Filter`, pagination bernomor, tombol **`Ekspor CSV (UTF-8)`** (khusus `SUPER_ADMIN`/`ADMIN`), dan modal detail **`Nilai Lama → Nilai Baru`** (merah lembut untuk nilai lama, hijau lembut untuk nilai baru, bukan dump JSON mentah). Dropdown **`Period Switcher`** tetap **disembunyikan** pada halaman `Audit Log`.
- **Detail Pegawai 360°**: Tab `Riwayat Periode` dilengkapi daftar **`Riwayat Perubahan (Tersinkron Audit Log)`** yang menyembunyikan catatan internal tim lain bagi role `VERIFIKATOR_*`.

---

## Audit Final UI Layout & Standar Visual Fase 11 (`11.5`, 2026-12-31)

- **Resolusi Target `1280px` & `1440px`**: Navbar desktop satu baris (`flex-wrap: nowrap`), mode *Fullscreen Workspace* (`.app-shell--workspace-fullscreen`, 1 tombol tunggal `#dash-btn-fullscreen`, keluar via `Esc`), dan tombol **`Bersihkan Filter`** terverifikasi hadir di seluruh 9 halaman/komponen tabel berfilter (`Component_Table`, `Page_Verification`, `Page_Period`, `Page_Reports`, `Page_Audit`, `Page_Monitoring`, `Page_Users`, `Page_Import`, `Page_Pegawai`).
- **Geometri Kolom *Sticky* Bebas Tumpang Tindih (`Styles_Table.html`)**: `No` (`left: 0`, `width: 3rem`), `NIP` (`left: 3rem`, `width: 11.5rem`), `Nama` (`left: 14.5rem`, `width: 11rem`); mode publik tanpa NIP menggeser `Nama` ke `left: 3rem`.
- **Kepatuhan Desain & Keamanan DOM**: `0` kode warna hex di luar `Styles_Theme.html`, `0` penggunaan `.innerHTML =`, `0` duplikat atribut HTML `id` pada hasil render penuh `doGet()`, serta tooltip kanan anti-clip (`[data-tooltip-align="right"]`). *(Uji visual browser nyata `1280px`/`1440px` tercatat di [UAT_CHECKLIST.md](UAT_CHECKLIST.md) sebagai `NOT RUN`.)*
- **Penyederhanaan Sidebar & `Verifikasi Dokumen` (2026-12-31)**: Menu duplikat **`Riwayat Import Log`** (diakses dari tab di dalam **`Import & Rekonsiliasi`**; route lama diarahkan otomatis) dan **`Referensi Status`** dihapus dari navigasi sidebar (`RBAC_MENU_CATALOG_` = `15` item; `IMPORT_LOG` & `STATUS_REFERENCE` backend tetap utuh). Halaman **`Verifikasi Dokumen`** (`Admin`/`Tim Mukesra`) menampilkan 10 kolom terhubung 100% ke data real Spreadsheet (termasuk `Layanan & Periode`, `Bukti / Dokumen`, `Status Berkas Tim`, `Status Verifikasi`, `Status Kunci`, filter `Perlu Perbaikan`, *empty state* tanpa dummy, sinkron `Period Switcher`, dan tombol `Simpan` + `Minta Perbaikan` sambil mengunci input unggah file tim bagi non-pemilik).

---

## Identitas BRIN, Sidebar Modern, & Teks Ringkas (2026-12-31)

- **Logo Resmi BRIN**: URL SVG resmi `https://upload.wikimedia.org/wikipedia/commons/f/f7/Logo_of_National_Research_and_Innovation_Agency_of_Indonesia.svg` (`alt="Logo BRIN"`, `object-fit: contain`) ditempatkan di 4 area utama + splash: **Sidebar Kiri** (tetap terlihat saat *collapsed*, menyatu tanpa kotak putih kaku pada latar terang), **Header Mode Monitoring Publik** (`#navbar-public-brand`, tersembunyi saat sudah login), **Halaman Login** (`.auth-brand`), dan **Kop Cetak/PDF** (`.reports-print-kop__header`), lengkap dengan *fallback* otomatis ke badge **`DM`** tanpa inline handler (`window.MukesraBrand`).
- **Sidebar Tema Terang (Soft Light Theme) & Ikon SVG Outline**: Latar putih bersih (`--sidebar-bg: #FFFFFF`) dengan garis kanan tipis (`1px solid #E2E8F0`), footer abu-abu sangat lembut (`#F8FAFC`), teks identitas `#0F172A` / `#64748B`, label grup `#94A3B8`, menu normal `#334155` / ikon `#64748B`, *hover* `#F1F5F9`, *active state* biru pastel `#EFF6FF` + teks `#1D4ED8` + ikon & garis aksen kiri `#2563EB`, serta *tooltip hover* anti-*clipping* (`data-sidebar-tooltip`) saat diciutkan. Kotak inisial 2 huruf diganti ikon SVG *outline* `24×24` seragam untuk seluruh role.
- **Anti-Duplikasi Navbar & Header Halaman**: Breadcrumb tidak mengulang nama halaman aktif (hanya menampilkan nama grup induk, dan disembunyikan pada `Dashboard Utama` / Mode Publik); Mode Publik menampilkan 1 pill ringkas **`Mode Publik`**; nama tim tidak diulang di label role (mis. `Verifikator BMNP`); badge role di footer sidebar disembunyikan agar tidak duplikat dengan Navbar; judul halaman yang sudah tampil di Navbar dijadikan `.sr-only` pada seluruh halaman (`Dashboard Utama` juga menyembunyikan `#dash-visual-period-label` & memakai `hideTitle: true` pada tabel layanan).
- **Standar Teks Ringkas**: Sub-judul dan keterangan teknis redundan pada header halaman/tabel dipangkas agar ruang vertikal lebih lega pada `1280px`–`1440px`, sub-label KPI dibuat ringkas (mis. `504 pegawai · 0 final`), sementara peringatan penting (**Mode Monitoring Publik**, **`OPEN-05-SLA`**, **`Provisional OPEN-02`**, banner periode terkunci, peringatan batas/duplikat/hapus, dan aturan akses Admin) wajib tetap dipertahankan.
- **Penyederhanaan Langkah 1 `Import & Rekonsiliasi` & Aksi Master Eksklusif Admin (2026-12-31)**: Dropdown `Skenario Import (Mode 1 / Mode 2)` dihapus dan digantikan alur tunggal **Upsert Non-Destructive (`USE_INCOMING`)** dengan **1 checkbox** **`Hanya perbarui data NIP yang sudah ada`** (default tidak dicentang). Penanganan error memakai Radio Button 2 opsi (`Simpan Data Valid Saja` vs `Abaikan Error & Tetap Import Semua`) disertai banner peringatan kuning/oranye. Baris pratinjau menampilkan badge **`Input/Edit Manual`**, **`Revisi TMT`**, **`Sudah ada di periode lain`**, dan **`Tidak Ditemukan di DB`**. Tombol **`Edit`** & **`Hapus`** nominasi (`Pensiun`/`Mutasi`/`KP`) hanya tampil untuk `ADMIN`/`SUPER_ADMIN` dan dinonaktifkan pada record `FINAL`.
