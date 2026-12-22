# Panduan Setup `clasp` & Smoke Test Web App GAS — Dashboard Mukesra BRIN

| Informasi Dokumen | Keterangan |
| --- | --- |
| **Lingkup** | Lingkungan **Development Only** (Verifikasi Modul 1.2 — `TC-CORE-1.2-05`) |
| **Tanggal Penyusunan** | 23 Desember 2026 |
| **Status Uji Live** | `PASS` (`4/4` sub-skenario pada 23 Desember 2026 via `clasp`, Node.js `v26.8.1`; `Temp_SmokeTest.gs` telah dihapus) |
| **Aturan Keamanan** | **Dilarang menggunakan data pegawai asli.** **Dilarang memilih akses `Anyone` (publik).** |

---

## 1. Prasyarat Lingkungan Lokal

> **Catatan**: Sebelumnya `node` belum terdeteksi di `PATH`. Per **23 Desember 2026**, **Node.js `v26.8.1`** dan **`clasp`** telah terpasang di mesin pengguna dan berhasil digunakan untuk menjalankan Smoke Test Live GAS DEV Modul 1.2.

### Opsi A — Menggunakan `clasp` (Direkomendasikan)
1. Pasang **Node.js LTS** untuk Windows dari situs resmi (`https://nodejs.org/`), lalu buka ulang terminal PowerShell.
2. Verifikasi instalasi Node.js dan npm:
   ```powershell
   node -v
   npm -v
   ```
3. Pasang Google Apps Script CLI (`clasp`) secara global:
   ```powershell
   npm install -g @google/clasp
   clasp --version
   ```
*(Bonus: dengan Node.js terpasang, pengujian runtime JS mock `TC-CORE-1.2-04` juga dapat dijalankan lokal pada langkah berikutnya.)*

### Opsi B — Alternatif Cepat Tanpa `clasp` (Copy Manual)
Jika belum ingin memasang Node.js saat ini, Anda tetap dapat menjalankan smoke test Modul 1.2 secara manual:
1. Jalankan build flatten:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\deployment\flatten-for-clasp.ps1
   ```
2. Buat proyek baru di `https://script.google.com/` dengan nama **`Dashboard Mukesra BRIN - DEV`**.
3. Pada Apps Script Editor:
   - Aktifkan tampilan manifest (*Project Settings* → centang **Show "appsscript.json" manifest file in editor**), lalu salin isi `dist\appsscript.json`.
   - Salin isi `dist\Code.gs` ke `Code.gs`.
   - Buat file HTML bernama **`Index`** (tanpa ekstensi `.html`) lalu salin isi `dist\Index.html`.
4. Simpan semua file (`Ctrl+S`), lalu lanjut langsung ke **Bagian 3 (Test Deployment)**.

---

## 2. Menghubungkan Proyek Lokal ke Google Apps Script (`clasp`)

Seluruh perintah dijalankan dari direktori root proyek `d:\MUKESRA`.

1. **Aktifkan Google Apps Script API** pada akun Google development Anda:
   - Buka `https://script.google.com/home/usersettings`.
   - Ubah **Google Apps Script API** menjadi **ON**.
2. **Login `clasp`**:
   ```powershell
   clasp login
   ```
   Selesaikan autentikasi di browser menggunakan akun Google **development** (bukan akun yang terhubung ke data pegawai produksi jika belum mendapat persetujuan instansi).
3. **Buat atau Hubungkan Proyek GAS Development**:
   - **Cara 1 — Buat proyek baru di `script.google.com` lalu hubungkan (paling aman)**:
     1. Buat proyek standalone baru bernama `Dashboard Mukesra BRIN - DEV`.
     2. Buka **Project Settings** → salin **Script ID**.
     3. Salin `.clasp.json.example` menjadi `.clasp.json`:
        ```powershell
        Copy-Item .clasp.json.example .clasp.json
        ```
     4. Ganti nilai `REPLACE_WITH_GAS_SCRIPT_ID` di `.clasp.json` dengan Script ID proyek DEV Anda (pastikan `"rootDir": "dist"` tetap dipertahankan).
   - **Cara 2 — Buat langsung via CLI**:
     ```powershell
     clasp create --type webapp --title "Dashboard Mukesra BRIN - DEV" --rootDir dist
     ```
4. **Verifikasi `.clasp.json` Terabaikan oleh Git (Wajib)**:
   ```powershell
   git check-ignore -v .clasp.json
   ```
   Pastikan output menunjukkan `.gitignore:...:.clasp.json`. **Jangan pernah** meng-commit `.clasp.json` ke Git.
5. **Jalankan Skrip Flatten ke `dist/`**:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\deployment\flatten-for-clasp.ps1
   ```
   Pastikan output menampilkan:
   `Ringkasan: 1 manifest (appsscript.json), 1 file .gs, 1 file .html`.
6. **Periksa Isi `dist/` Sebelum Push**:
   ```powershell
   Get-ChildItem .\dist
   ```
   Pastikan hanya ada `appsscript.json`, `Code.gs`, dan `Index.html`.
7. **Push ke Proyek GAS Development** *(lakukan secara manual hanya setelah Anda siap)*:
   ```powershell
   clasp push
   ```
   Bila diminta konfirmasi menimpa `appsscript.json`, ketik `y` hanya pada proyek **DEV** baru tersebut.
   > **Tips Windows**: Pastikan direktori terminal menggunakan casing asli NTFS (`cd D:\MUKESRA`, bukan `D:\Mukesra`) untuk menghindari *false-positive* `Security Error: Content directory is a symlink` pada `clasp`.

---

## 3. Deployment Test Web App yang Aman (Development Only)

> **Dilarang melakukan deployment produksi atau memilih akses publik.**

1. Buka proyek di Apps Script Editor (`clasp open` atau langsung dari `script.google.com`).
2. Pastikan isi `appsscript.json` memiliki pengaturan aman:
   ```json
   "webapp": {
     "executeAs": "USER_DEPLOYING",
     "access": "MYSELF"
   }
   ```
3. Klik **Deploy → Test deployments**:
   - Pada *Select type*, pilih **Web app** bila belum ada.
   - Klik **Done** / salin **Web app URL (Test deployment)**.
   - *(Jika menggunakan **New deployment → Web app**, wajib pastikan: **Execute as: Me** dan **Who has access: Only myself**.)*
4. Saat pertama kali membuka URL atau menjalankan fungsi di editor, setujui izin OAuth proyek DEV milik Anda sendiri.

---

## 4. Prosedur Smoke Test Web App GAS (`TC-CORE-1.2-05`)

Gunakan **hanya input dummy/pengujian** selama seluruh prosedur ini.

### `TC-CORE-1.2-05A` — Uji `doGet(e)` di Browser
| Langkah | URL / Aksi | Hasil yang Diharapkan |
| --- | --- | --- |
| 1 | Buka URL Web App Test deployment **tanpa parameter** | Judul tab & heading: `Dashboard Mukesra BRIN`; `Versi: 0.1.0-alpha`; `Halaman Awal: dashboard`; `Waktu Server (WIB)` berformat `YYYY-MM-DDTHH:mm:ss+07:00` |
| 2 | Tambahkan `?page=pensiun` di akhir URL | `Halaman Awal: pensiun` |
| 3 | Uji sanitasi: tambahkan `?page=../hack!` | Fallback aman ke `Halaman Awal: dashboard`, tanpa error |
| 4 | Uji anti-XSS: tambahkan `?page=<script>alert(1)</script>` | Tidak ada popup/eksekusi skrip; fallback aman ke `Halaman Awal: dashboard` |

### `TC-CORE-1.2-05B` — Uji `healthCheck()` (Web App & Editor)
1. **Dari halaman Web App**: Klik tombol **Cek Koneksi Backend**.
   - **Ekspektasi**: Muncul teks berawalan `OK: Entry point Dashboard Mukesra BRIN aktif | Router belum terpasang (Modul 1.3) | REQ-`.
2. **Dari Apps Script Editor**: Pilih fungsi `healthCheck` pada toolbar → klik **Run**.
   - **Ekspektasi (return / log)**: `success: true`, `data.module: '1.2-entry-point'`, `data.runtime: 'V8'`, `data.routerReady: false`, `errors: []`, `requestId` berformat `REQ-YYYYMMDD-XXXXXXXX`, `timestamp` berakhiran `+07:00`.
   - **Catatan klarifikasi**: Apps Script Editor tidak otomatis mencetak nilai `return` `healthCheck()` ke Execution log (hanya menampilkan `Execution started` dan `Execution completed`). Untuk melihat JSON hasil `return` di log Editor tanpa mengubah fungsi utama `healthCheck()`, gunakan fungsi pembungkus sementara `testHealthCheck()` (`console.log(JSON.stringify(healthCheck(), null, 2))`), lalu hapus kembali setelah selesai.

### `TC-CORE-1.2-05C` — Uji `include()` & `includeOptional()` (Sementara di Editor)
Buat file skrip **sementara** di Apps Script Editor (misal `Temp_SmokeTest.gs`, **hapus setelah uji selesai** dan jangan simpan ke `src/`), tempel kode berikut, lalu jalankan `runTempSmokeTest()`:

> **Catatan**: Jangan menambahkan akhiran underscore (`_`) pada nama fungsi yang akan dipilih dari dropdown **Run** di Apps Script Editor, karena fungsi berakhiran `_` dianggap privat oleh editor.

```javascript
function runTempSmokeTest() {
  var results = [];

  // 1. include file yang ada
  var indexHtml = include('Index');
  results.push('include(Index): ' + (indexHtml.indexOf('<!DOCTYPE html>') === 0 ? 'PASS' : 'FAIL'));

  // 2. include path traversal / kosong harus melempar Error
  ['../bad', ''].forEach(function (bad) {
    try {
      include(bad);
      results.push('include(' + bad + '): FAIL (tidak throw)');
    } catch (e) {
      results.push('include(' + bad + '): PASS (' + e.message + ')');
    }
  });

  // 3. includeOptional file belum ada harus mengembalikan string kosong
  var optMissing = includeOptional('Styles_Theme');
  results.push('includeOptional(Styles_Theme): ' + (optMissing === '' ? 'PASS' : 'FAIL'));

  // 4. includeOptional nama ilegal tetap harus melempar Error
  try {
    includeOptional('../bad');
    results.push('includeOptional(../bad): FAIL (tidak throw)');
  } catch (e) {
    results.push('includeOptional(../bad): PASS (' + e.message + ')');
  }

  // 5. apiRequest saat Modul 1.3 belum terpasang
  var apiRes = apiRequest({ action: 'ping' });
  var apiOk = apiRes && apiRes.success === false
    && apiRes.errors && apiRes.errors[0] && apiRes.errors[0].code === 'INTERNAL_ERROR'
    && /^REQ-\d{8}-[A-F0-9]{8}$/.test(apiRes.requestId)
    && /\+07:00$/.test(apiRes.timestamp);
  results.push('apiRequest(ping) pre-1.3: ' + (apiOk ? 'PASS' : 'FAIL'));

  // 6. healthCheck
  var hc = healthCheck();
  var hcOk = hc && hc.success === true && hc.data && hc.data.module === '1.2-entry-point'
    && hc.data.routerReady === false;
  results.push('healthCheck(): ' + (hcOk ? 'PASS' : 'FAIL'));

  console.log(results.join('\n'));
}
```

> **Penting**: Setelah melihat seluruh baris log, **hapus `Temp_SmokeTest.gs`** dari Apps Script Editor.

### `TC-CORE-1.2-05D` — Uji Pembatasan Akses (`MYSELF`)
1. Salin URL Web App Test deployment.
2. Buka di jendela **Incognito** atau browser dengan akun Google lain.
3. **Ekspektasi**: Akses ditolak / diminta login akun pemilik saja; halaman Dashboard tidak terbuka ke publik.

---

## 5. Template Laporan Hasil Uji Manual (Kirim Balik ke AI)

Setelah selesai menjalankan smoke test, Anda dapat menyalin dan mengisi template ini untuk memperbarui `docs/TESTING.md` dan status Modul 1.2:

```text
Hasil Smoke Test Modul 1.2 (Live GAS DEV):
- Metode koneksi: [clasp / copy manual]
- Node.js terpasang: [ya (versi) / belum]
- TC-CORE-1.2-05A (doGet default, ?page=pensiun, ?page=../hack!, XSS): [PASS / FAIL]
- TC-CORE-1.2-05B (healthCheck Web App & Editor): [PASS / FAIL]
- TC-CORE-1.2-05C (include, includeOptional, apiRequest pre-1.3): [PASS / FAIL]
- TC-CORE-1.2-05D (pembatasan akses MYSELF di Incognito): [PASS / FAIL]
- Temp_SmokeTest.gs sudah dihapus: [ya / tidak]
- Catatan / error (jika ada): [...]
```
