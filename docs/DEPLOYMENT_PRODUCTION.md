# Panduan Deployment Production, Backup, & Rollback — Dashboard Mukesra BRIN (Damus)

| Informasi Dokumen | Keterangan |
| --- | --- |
| **Versi Rilis Target** | `v1.0.0-rc1` (Baseline Fase 0–11, **`100` file**: `1` manifest, `49` `.gs`, `50` `.html`, `93` route API) |
| **Tanggal Penyusunan** | 31 Desember 2026 |
| **Status Eksekusi PROD** | **`BLOCKED — MENUNGGU PERSETUJUAN EKSPLISIT & OPEN-03-PROD`** |
| **Aturan Keras** | **DILARANG** menjalankan `clasp push`, `git push`, deployment Web App PROD, atau mengubah izin Spreadsheet/Drive PROD sebelum persetujuan eksplisit pemilik proyek. |

---

## 1. Gerbang Persetujuan Pra-Deployment (*Pre-Deployment Approval Gate*)

Seluruh butir di bawah ini wajib terpenuhi sebelum eksekusi ke **PRODUCTION**:

- [ ] **Keputusan `OPEN-03-PROD`**: Kebijakan autentikasi produksi (SSO Google Workspace `@brin.go.id` vs Provisional Sheet Auth), mode akses Web App (`DOMAIN` vs `MYSELF`/`ANYONE`), serta kebijakan retensi file Google Drive instansi telah disetujui secara tertulis.
- [ ] **Keputusan `OPEN-02`**: Struktur kolom dan kewajiban 6 tim pada **Master Data KP** sudah dikonfirmasi mentor (atau tetap disetujui provisional via `CONFIG.KP_REQUIRED_TEAMS`).
- [ ] **Keputusan `OPEN-06-IMPORT`**: Hak `TIM_MUKESRA` untuk Import Pensiun/non-Mutasi telah dikunci (default aman saat ini: `ADMIN`/`SUPER_ADMIN`).
- [ ] **Keputusan `OPEN-05-SLA`**: Jika SLA ingin diaktifkan, tetapkan `SLA_DAYS_BEFORE_TMT` di `Script Properties`; bila belum, tetap kosong (nonaktif default, tidak menampilkan angka fiktif).
- [ ] **UAT Sign-Off (`docs/UAT_CHECKLIST.md`)**: Seluruh skenario `Blocker`/`Major` berstatus `PASS`, lembar persetujuan telah ditandatangani.
- [ ] **Uji Manual Browser Live DEV (`TC-NTF-10.0-LIVE`)**: Popover lonceng Navbar, `Pusat Monitoring Kinerja` tanpa tabel kerja redundan, sticky columns, fullscreen + `Esc`, dan `Audit Log` telah diverifikasi visual di browser nyata.
- [ ] **Kajian Keamanan Permukaan RPC Global GAS**: Audit pra-eksisting menemukan **`217` fungsi global `.gs` tanpa akhiran `_`** (mis. helper repository/auth/seed). Sebelum memperluas akses Web App ke luar akun `MYSELF`, tinjau dan jadwalkan *hardening* (menambahkan akhiran `_` pada helper internal yang tidak dipanggil dari trigger/Editor atau memverifikasi pembatasan akses `DOMAIN`/SSO).
- [ ] **Persetujuan Eksplisit Rilis PROD**: Pemilik proyek memberikan instruksi tertulis untuk melakukan tag Git, push kode, dan deploy versi PROD.

---

## 2. Matriks Konfigurasi DEV vs PROD

| Komponen / Parameter | Lingkungan **DEV** | Lingkungan **PRODUCTION (PROD)** |
| --- | --- | --- |
| **`APP_ENV`** (`Script Properties`) | `DEV` | **`PROD`** *(memblokir `seedDummyUsers`)* |
| **`DB_SPREADSHEET_ID`** | ID `DB_MUKESRA_DEV` (dummy) | ID **`DB_MUKESRA_PROD`** *(baru & terpisah, **Restricted**)* |
| **`DRIVE_ROOT_FOLDER_ID`** | ID folder Drive DEV | ID **`MUKESRA_DOCUMENTS_PROD`** *(**Restricted**, Editor hanya akun eksekutor)* |
| **`AUTH_PROVIDER_MODE`** | `SHEET_PROVISIONAL` | Sesuai `OPEN-03-PROD` (`WORKSPACE_SSO` atau `SHEET_PROVISIONAL` terkaji TI) |
| **`DEV_DUMMY_SEED_PASSWORD`** | Ada (password dummy DEV) | **TIDAK BOLEH ADA** (hapus dari PROD) |
| **`SESSION_TTL_SECONDS`** | `21600` (6 jam) | `21600` (atau lebih ketat sesuai kebijakan TI BRIN) |
| **`MAX_UPLOAD_MB`** | `10` | `10` |
| **`ENABLE_EMAIL_NOTIFICATIONS`** | `false` | `false` (default `OPEN-08`) |
| **`ALLOW_MUKESRA_IMPORT_PENSIUN`** | `false` (default aman) | Sesuai `OPEN-06-IMPORT` |
| **`SLA_DAYS_BEFORE_TMT`** | *(kosong — nonaktif)* | *(kosong sampai `OPEN-05-SLA` dikonfirmasi)* |
| **`CONFIG.PUBLIC_MASK_NAMA`** | `false` / `true` (sesuai uji) | **`true`** *(wajib bila mode monitoring publik dibuka)* |
| **`appsscript.json` → `webapp.access`** | `MYSELF` | Sesuai `OPEN-03-PROD` (disarankan `DOMAIN` BRIN; **dilarang** `ANYONE` tanpa persetujuan keamanan & `PUBLIC_MASK_NAMA=true`) |
| **`appsscript.json` → `webapp.executeAs`** | `USER_DEPLOYING` | `USER_DEPLOYING` |
| **File `.clasp.json`** | Script ID DEV (diabaikan Git) | Script ID PROD terpisah (jangan di-commit ke Git) |

> **Catatan `oauthScopes` di `appsscript.json`:** Minimal hanya `https://www.googleapis.com/auth/spreadsheets` dan `https://www.googleapis.com/auth/drive` (sudah terkunci). Tidak ada scope `Gmail`/`MailApp`.

---

## 3. Runbook Deployment ke PRODUCTION (Siap Eksekusi Setelah Disetujui)

> **PERINGATAN:** Seluruh perintah di bawah ini **BELUM DIJALANKAN**. Jalankan hanya setelah seluruh *Pre-Deployment Approval Gate* disetujui.

### Langkah 1 — Verifikasi Lokal & Freeze Kode Rilis
```powershell
cd D:\MUKESRA
git status
& "C:\Users\Lenovo\AppData\Roaming\fnm\node-versions\v26.15.1\installation\node.exe" --test tests/unit/*.test.js tests/integration/*.test.js
powershell -ExecutionPolicy Bypass -File .\deployment\flatten-for-clasp.ps1
```
Pastikan: `0 fail, 0 skipped`, flatten menghasilkan tepat **`1 manifest (appsscript.json), 49 file .gs, 50 file .html`**, dan tidak ada file `.xlsx`, `.pdf`, `.clasp.json`, atau kredensial pada `git status`.

### Langkah 2 — Siapkan Aset Google Cloud / Workspace PROD (Privat)
1. Buat Google Spreadsheet baru: **`DB_MUKESRA_PROD`**. Pastikan izin berbagi **Restricted** (hanya akun eksekutor & admin resmi).
2. Buat folder Google Drive baru: **`MUKESRA_DOCUMENTS_PROD`**. Pastikan izin berbagi **Restricted** (berikan izin **Editor** hanya kepada akun eksekutor Web App & pemilik data).
3. Buat proyek Google Apps Script standalone baru: **`Dashboard Mukesra BRIN - PROD`** (catat **Script ID PROD** secara privat).
4. Buka **Project Settings → Script Properties** proyek PROD dan isi key wajib sesuai Matriks Bagian 2 (`APP_ENV=PROD`, `DB_SPREADSHEET_ID`, `DRIVE_ROOT_FOLDER_ID`, `AUTH_PROVIDER_MODE`, dll.). **Jangan** menambahkan `DEV_DUMMY_SEED_PASSWORD`.

### Langkah 3 — Tag Rilis Git *(Tunggu Persetujuan)*
```powershell
git tag -a v1.0.0-rc1 -m "Release candidate Dashboard Mukesra BRIN (Damus) - Fase 11"
# git push origin main --tags   <-- JALANKAN HANYA SETELAH PERSETUJUAN EKSPLISIT
```

### Langkah 4 — Push Kode ke Proyek GAS PROD *(Tunggu Persetujuan)*
1. Arahkan `.clasp.json` ke **Script ID PROD** (simpan cadangan `.clasp.dev.json` di luar repo atau lokal yang diabaikan Git).
2. Verifikasi `.clasp.json` tetap terabaikan Git: `git check-ignore -v .clasp.json`.
3. Push hasil flatten:
   ```powershell
   # clasp push --force   <-- JALANKAN HANYA SETELAH PERSETUJUAN EKSPLISIT
   ```
4. Refresh (`F5`) Apps Script Editor PROD dan pastikan seluruh **`100` file** tampil.

### Langkah 5 — Inisialisasi Database PROD (Tanpa Akun Dummy!)
Jalankan **1 kali** dari Apps Script Editor PROD (gunakan pembungkus sementara tanpa akhiran `_`, lalu hapus kembali setelah selesai):
```javascript
function runProdInitOnce() {
  var init = initializeDatabase({ seedDummyUsers: false });
  var rbac = ensureRolePermissionsSeeded();
  var mig = runPendingMigrations({ dryRun: false });
  var health = getDatabaseHealthReport();
  console.log(JSON.stringify({ init: init, rbac: rbac, mig: mig, health: health }, null, 2));
}
```
- **Wajib verifikasi:** `expectedSheetCount: 17`, `existingSheetCount: 17`, `healthy: true`, `securityIssueCount: 0`, dan sheet `USERS` kosong (**`0` akun dummy**).
- Jalankan `testDriveRootFolderDev()` (atau fungsi probe serupa) di Editor PROD untuk mengotorisasi scope Drive & memastikan baca/tulis subfolder privat berfungsi.
- Buat akun **`SUPER_ADMIN`** PROD pertama dengan password kuat (min. 12 karakter, unik, disimpan via brankas password instansi — **bukan** lewat chat/Git) menggunakan `createPasswordCredential()`.
- Hapus file fungsi sementara setelah selesai.

### Langkah 6 — Deployment Web App Berversi
1. Di Apps Script Editor PROD: **Deploy → New deployment → Web app**.
2. Isi deskripsi: `Damus v1.0.0-rc1 - Initial Production Release`.
3. **Execute as:** `Me (akun pemilik/eksekutor PROD)`.
4. **Who has access:** sesuai keputusan `OPEN-03-PROD`.
5. Catat **Deployment ID**, **Version Number**, dan **Web App URL** di catatan internal tim TI.

### Langkah 7 — Smoke Test Pasca-Rilis PROD
1. `system.health` mengembalikan `routerReady: true`.
2. Login `SUPER_ADMIN` PROD berhasil; buat 1 akun `ADMIN` & 1 akun uji sementara (hapus/nonaktifkan setelah uji).
3. Verifikasi `getPeriodList`, `getDashboardSummary`, `getPublicMonitoringDashboard` (Incognito: bebas PII), `getAuditLogs`, dan `getDatabaseHealthReport` (`healthy: true`).
4. Pastikan `temp` fungsi uji telah dihapus dari Editor PROD.

---

## 4. Strategi Backup & Restore

### 4.1 Komponen Backup Wajib

| Komponen | Metode Backup | Frekuensi Disarankan | Penyimpanan |
| --- | --- | --- | --- |
| **Database (`DB_MUKESRA_PROD`)** | Google Drive *File → Make a copy* (`DB_MUKESRA_BACKUP_YYYYMMDD`) + ekspor `.xlsx` arsip | **Harian** saat periode rekonsiliasi aktif; **Mingguan** & **sebelum tiap rilis/migrasi** | Folder Drive **Restricted** khusus backup (`MUKESRA_BACKUPS_PROD`) |
| **Dokumen Drive (`MUKESRA_DOCUMENTS_PROD`)** | Kebijakan **`Soft archive`** bawaan (tidak pernah hapus permanen) + audit izin berkala (`Restricted`) | Otomatis per upload + audit bulanan | Folder privat PROD (retensi sesuai `OPEN-03-PROD`) |
| **Kode Sumber & Manifest** | Git repository privat + **annotated Git tag** tiap rilis (`v1.0.0-rc1`, dst.) | Setiap rilis & hotfix | GitHub privat |
| **Konfigurasi `Script Properties`** | Inventaris daftar key + lokasi brankas rahasia (tanpa menaruh nilai rahasia di Git) | Setiap perubahan konfigurasi | Password manager / dokumen internal terbatas |
| **Audit Log & Snapshot Periode** | Tercatat *append-only* di `AUDIT_LOG` & `PERIOD_SNAPSHOTS` + ikut tersalin pada backup Spreadsheet | Otomatis + setiap penutupan periode | Di dalam `DB_MUKESRA_BACKUP_*` |

### 4.2 Prosedur Restore (Pemulihan Bencana)
1. **Bekukan sementara akses tulis** (nonaktifkan sementara deployment atau ubah `access` ke `MYSELF` di GAS Editor PROD).
2. Buat salinan kondisi rusak saat ini (`DB_MUKESRA_INCIDENT_YYYYMMDD_HHmm`) untuk forensik.
3. Pilih backup sehat terbaru (`DB_MUKESRA_BACKUP_YYYYMMDD`), pastikan izin tetap **Restricted**.
4. Perbarui `DB_SPREADSHEET_ID` di **Script Properties** PROD menuju ID Spreadsheet hasil *restore* (atau salin sheet yang terdampak ke salinan baru).
5. Jalankan `validateDatabaseSchema()` dan `getDatabaseHealthReport()` di Editor PROD — wajib **`healthy: true`**, `securityIssueCount: 0`, dan Plain Text `@` utuh pada `nip`, `no_hp`, `lksdm`, `PERIODS.label`.
6. Buka kembali deployment Web App & lakukan smoke test login, dashboard, dan 1 pengecekan histori dokumen.
7. Catat insiden & hasil pemulihan di log operasional internal.

---

## 5. Rencana Rollback Cepat (< 5 Menit)

### Kriteria Pemicu Rollback
- Error `500` / `INTERNAL_ERROR` berulang pada login, dashboard, verifikasi, atau upload dokumen.
- Kebocoran PII pada mode publik atau pelanggaran RBAC lintas tim.
- Kerusakan format data (mis. NIP menjadi notasi ilmiah atau bulan `April`/`September`/`November` menjadi `Date`).
- Kegagalan `ScriptLock` / ketidakcocokan angka KPI pasca rilis.

### Prosedur Rollback Web App (Target < 5 Menit)
1. Buka Apps Script Editor PROD → **Deploy → Manage deployments**.
2. Pilih deployment PROD aktif → klik ikon **Edit (pensil)**.
3. Pada dropdown **Version**, pilih **versi stabil sebelumnya**.
4. Klik **Deploy** (URL Web App PROD tetap sama — pengguna cukup melakukan refresh `F5`).
5. Jika terdapat perubahan kode lokal:
   ```powershell
   git checkout <tag-versi-stabil-sebelumnya>
   powershell -ExecutionPolicy Bypass -File .\deployment\flatten-for-clasp.ps1
   # clasp push --force   <-- Setelah persetujuan eksplisit
   ```
6. Jika terdapat perubahan data yang salah, ikuti **Bagian 4.2 (Prosedur Restore)**.
7. Verifikasi kembali melalui smoke test login + dashboard + mode publik.

---

## 6. Inventaris File Rilis Target (`v1.0.0-rc1`)

- **Manifest**: `appsscript.json` (`1` file)
- **Backend GAS (`src/backend/`)**: `49` file `.gs` (`core`: 6, `database`: 6, `auth`: 3, `authorization`: 3, `master-data`: 4, `import`: 5, `verification`: 4, `documents`: 4, `periods`: 4, `dashboard`: 3, `reports`: 3, `notifications`: 2, `audit`: 2)
- **Frontend SPA (`src/frontend/`)**: `50` file `.html` (seluruh warna terpusat di `Styles_Theme.html`, zero `.innerHTML`, zero duplikat HTML `id`)
- **Total di `dist/`**: **`100` file** (file `tests/**` **tidak** ikut di-deploy ke PROD)
