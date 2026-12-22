# Dashboard Mukesra BRIN

Sistem web pengelolaan dan monitoring verifikasi administrasi kepegawaian BRIN yang mencakup **Pensiun**, **Mutasi**, dan **Kenaikan Pangkat (KP)** dengan verifikasi terpadu oleh **enam tim verifikator**, manajemen **periode bulanan & histori lintas tahun**, **import & rekonsiliasi Excel**, **RBAC 9 role**, **dashboard statistik**, **laporan**, **notifikasi**, dan **audit log**.

> **Status Proyek Saat Ini**: **Fase 0 — Project Initialization `COMPLETED` (`v0.2.0-docs`)** · Menunggu persetujuan rencana eksekusi **Fase 1 — Core Application (Modul 1.1 s.d. 1.4)**.

---

## Teknologi Utama

- **Backend**: Google Apps Script (GAS)
- **Database**: Google Sheets (`DB_MUKESRA` — 17 sheet ternormalisasi)
- **Penyimpanan Dokumen**: Google Drive (`MUKESRA_DOCUMENTS/` — izin terbatas, non-publik)
- **Frontend**: HTML5, CSS3 (`Styles_Theme.html` terpusat), Vanilla JavaScript
- **Version Control**: GitHub (Repository Privat)

---

## Peta Dokumentasi Proyek

Seluruh spesifikasi proyek tersimpan di folder `docs/` sebagai *single source of truth*:

| Urutan Baca AI | Dokumen | Fungsi |
| :---: | --- | --- |
| **1** | [docs/PROJECT_BRIEF.md](docs/PROJECT_BRIEF.md) | Tujuan, ruang lingkup, prinsip, & aturan utama |
| **2** | [docs/HANDOFF.md](docs/HANDOFF.md) | Posisi terakhir & instruksi serah terima sesi berikutnya |
| **3** | [docs/PROGRESS.md](docs/PROGRESS.md) | Status aktual 12 fase & 60 modul |
| **4** | [docs/ROADMAP.md](docs/ROADMAP.md) | Rincian 12 fase, 60 modul, kriteria penerimaan, & DoD |
| **5** | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Arsitektur 4-lapis, struktur folder `src/`, & 18 peran agent |
| **5** | [docs/DATABASE.md](docs/DATABASE.md) | Skema 17 sheet `DB_MUKESRA`, data dictionary, & mapping Excel |
| **5** | [docs/BUSINESS_PROCESS.md](docs/BUSINESS_PROCESS.md) | Alur Pensiun, Mutasi, KP, verifikasi 6 tim, & periode |
| **5** | [docs/PERMISSIONS.md](docs/PERMISSIONS.md) | Autentikasi & matriks RBAC 9 role (tingkat menu & kolom) |
| **5** | [docs/API_CONTRACT.md](docs/API_CONTRACT.md) | Format request/response baku, kode error, & daftar endpoint |
| **5** | [docs/UI_GUIDELINES.md](docs/UI_GUIDELINES.md) | Design system (`Styles_Theme.html`), layout, & tabel master |
| **5** | [docs/DECISIONS.md](docs/DECISIONS.md) | Architecture Decision Log (`ADR-001`–`010`) & `OPEN-01`–`08` |
| **5** | [docs/TESTING.md](docs/TESTING.md) | Strategi QA, skenario uji kritis, & status pengujian aktual |
| **Ref** | [docs/CHANGELOG.md](docs/CHANGELOG.md) | Riwayat perubahan versi proyek |

---

## Struktur Repository Target

Saat ini hanya folder `docs/` dan `README.md` yang aktif (selain 3 dokumen sumber referensi lokal). Folder implementasi kode berikut akan dibuat mulai **Fase 1 Modul 1.1**:

```text
DASHBOARD-MUKESRA/
├── docs/              # 13 dokumentasi proyek (aktif sejak Fase 0)
├── src/               # backend/, frontend/, config/ (mulai Fase 1)
├── tests/             # unit/, integration/, acceptance/ (data dummy)
├── templates/         # Template Excel kosong pensiun/, mutasi/, kp/
├── sample-data/       # Data dummy sintetis
├── deployment/        # Skrip clasp, deployment, backup, & rollback
├── appsscript.json    # Manifest Google Apps Script (mulai Fase 1)
├── .gitignore         # Pengecualian file sensitif (mulai Fase 1)
└── README.md
```

---

## Metode Pengembangan

Proyek menerapkan **Modular Development + Project Documentation + Agent-Based Development (18 Peran Agent) + Checkpoint & Handoff + Version Control + Incremental Testing**. Pengembangan dilakukan **satu modul kecil per giliran** agar kualitas, konsistensi arsitektur, dan konteks tetap terjaga.

---

## Keamanan & Perlindungan Data Pribadi (WAJIB)

1. **Dilarang meng-commit data asli pegawai** (`DATA NOMINATIF TAHUN 2027.xlsx`, dokumen PDF internal, kredensial, `.clasp.json`, atau file export nyata) ke repository GitHub.
2. Seluruh pengembangan, contoh dokumentasi, dan pengujian **wajib menggunakan data dummy sintetis**.
3. Repository kode internal wajib bersifat **privat** dan deployment produksi wajib mengikuti kebijakan pengelolaan data instansi BRIN.

---

## Langkah Selanjutnya

1. Review & konfirmasi keputusan terbuka **`OPEN-01` s.d. `OPEN-08`** serta **`ADR-001` s.d. `ADR-010`** pada [docs/DECISIONS.md](docs/DECISIONS.md).
2. Setelah Fase 0 disetujui, jalankan **Fase 1 — Core Application, Modul 1.1 (Struktur folder dan file proyek)**.
