# API CONTRACT — Kontrak Komunikasi Frontend & Backend

| Informasi Dokumen | Keterangan |
| --- | --- |
| **Versi Dokumen** | `0.2.0-docs` (Fase 0 — Diperbarui sesuai Konfirmasi `OPEN-01`, `OPEN-03`, `OPEN-05`, `OPEN-06`, `OPEN-07`) |
| **Tanggal Pembaruan** | 22 Desember 2026 |
| **Status** | `ACCEPTED` |
| **Pemilik Dokumen** | Agent 00 — Project Orchestrator & System Architect |

---

## 1. Mekanisme Pemanggilan & Amplop Standar

Frontend memanggil backend melalui wrapper `Script_API.html` (`google.script.run`) menuju satu pintu masuk gateway `dispatchApiRequest(requestEnvelope)` di `App_Router.gs`.

### 1.1 Format Request Envelope

```json
{
  "action": "submitVerification",
  "sessionToken": "<token-sesi-dari-loginUser>",
  "periodId": "PRD-2027-01",
  "expectedVersion": 2,
  "clientRequestId": "CLI-1766380000-001",
  "payload": {
    "recordId": "PSN-202701-0001",
    "teamCode": "BMNP",
    "isChecked": true,
    "fulfillmentMethod": "UNGGAH",
    "documentId": "DOC-202701-00001",
    "needsRevision": false,
    "notes": "Bebas tanggungan BMN"
  }
}
```

### 1.2 Format Response Envelope (Sukses)

```json
{
  "success": true,
  "message": "Verifikasi berhasil disimpan",
  "data": {
    "verificationId": "VER-PSN-202701-0001-BMNP",
    "derivedStatus": "TERVERIFIKASI",
    "version": 3
  },
  "errors": [],
  "meta": {
    "pagination": null
  },
  "requestId": "REQ-20270105-0001",
  "timestamp": "2027-01-05T10:15:30+07:00"
}
```

### 1.3 Format Response Envelope (Gagal)

```json
{
  "success": false,
  "message": "Status checkbox TRUE wajib disertai metode pemenuhan dan bukti valid",
  "data": null,
  "errors": [
    {
      "field": "fulfillmentMethod",
      "code": "INVALID_STATUS_COMBINATION",
      "message": "Pilih metode LINK, UNGGAH, atau SIMPEG dan lampirkan bukti sebelum mencentang selesai"
    }
  ],
  "meta": null,
  "requestId": "REQ-20270105-0002",
  "timestamp": "2027-01-05T10:16:02+07:00"
}
```

---

## 2. Katalog Kode Error Terstandarisasi

| Kode Error | Arti | HTTP-Style Analog |
| --- | --- | --- |
| `AUTH_INVALID_CREDENTIALS` | Username atau password salah | 401 |
| `AUTH_UNAUTHENTICATED` | Token sesi tidak ada / tidak valid | 401 |
| `AUTH_SESSION_EXPIRED` | Token sesi sudah kedaluwarsa | 401 |
| `AUTH_USER_INACTIVE` | Akun pengguna berstatus `NONAKTIF` | 403 |
| `RBAC_FORBIDDEN` | Role tidak memiliki izin untuk aksi/resource ini | 403 |
| `RBAC_COLUMN_FORBIDDEN` | Upaya mengubah kolom di luar wewenang tim/role | 403 |
| `VALIDATION_ERROR` | Input wajib kosong atau format tidak valid | 400 |
| `DUPLICATE_NIP_PROCESS` | Duplikasi `(period_id, process_type, nip)` | 409 |
| `NIP_NOT_FOUND` | NIP tidak ditemukan di `MASTER_PEGAWAI` | 404 |
| `INVALID_STATUS_COMBINATION` | Checkbox `TRUE` tanpa metode/bukti atau `needsRevision` tanpa catatan | 422 |
| `RECORD_FINALIZED_LOCKED` | Record berstatus `FINAL` dan terkunci dari edit biasa | 423 |
| `PERIOD_CLOSED` | Periode berstatus `DRAFT`/`DITUTUP`/`ARSIP` sehingga tidak dapat dimutasi | 423 |
| `VERSION_CONFLICT` | `expectedVersion` tidak cocok (data sudah diubah pengguna lain) | 409 |
| `FILE_TYPE_INVALID` | Format selain `PDF, JPG, JPEG, PNG` | 415 |
| `FILE_SIZE_EXCEEDED` | Ukuran file melebihi `10 MB` (`10485760` byte) | 413 |
| `INTERNAL_ERROR` | Kesalahan tak terduga server / Lock timeout | 500 |

---

## 3. Daftar Kontrak Endpoint per Domain

> Pagination standar: payload `{ page, pageSize, search, filters, sortBy, sortDir }`; respons `data.items[]` & `meta.pagination: { page, pageSize, totalItems, totalPages }`.

### 3.1 Auth & Session (Agent 02 — `ADR-011`)
| Action | Input Utama | Output `data` | Akses |
| --- | --- | --- | --- |
| `loginUser` | `{ username, password }` | `{ sessionToken, expiresAt, user, role, permissions, allowedMenus, activePeriod }` | Publik (rate-limited) |
| `logoutUser` | `{ sessionToken }` | `{ loggedOut: true }` | Terautentikasi |
| `getSessionContext` | — | `{ user, role, permissions, allowedMenus, activePeriod }` | Terautentikasi |
| `checkAccess` | `{ resource, action }` | `{ allowed, scope }` | Terautentikasi |

### 3.2 Users & RBAC (Agent 03 — `OPEN-06`)
| Action | Input Utama | Output `data` | Role Diizinkan |
| --- | --- | --- | --- |
| `getUserList` | `{ search, roleCode, status, page, pageSize }` | `{ items }` + pagination | `SUPER_ADMIN`, `ADMIN` |
| `createUser` | `{ username, nama, email?, roleCode, teamCode?, initialPassword, status }` | `{ user }` *(tanpa hash/password)* | `SUPER_ADMIN`, `ADMIN` *(ADMIN tak boleh buat `SUPER_ADMIN`)* |
| `updateUser` | `{ userId, nama?, email?, roleCode?, teamCode?, resetPassword?, expectedVersion }` | `{ user }` | `SUPER_ADMIN`, `ADMIN` *(ADMIN tak boleh ubah `SUPER_ADMIN`)* |
| `toggleUserStatus` | `{ userId, status, reason, expectedVersion }` | `{ user }` | `SUPER_ADMIN`, `ADMIN` *(ADMIN tak boleh nonaktifkan `SUPER_ADMIN`)* |
| `getRolePermissions` | `{ roleCode? }` | `{ roles, permissions }` | `SUPER_ADMIN` |

### 3.3 Master Pegawai (Agent 06)
| Action | Input Utama | Output `data` | Role Diizinkan |
| --- | --- | --- | --- |
| `searchPegawaiByNip` | `{ nip, activeOnly?, requireExists? }` | `{ found, nip, pegawai }` | `SUPER_ADMIN`, `ADMIN`, `TIM_MUKESRA` |
| `createMasterPegawai` | `{ nip, nama, noHp?, email?, jabatan?, pangkatGolongan?, instansiAsal?, unitKerja?, unor?, lksdm?, statusKepegawaian?, isActive? }` | `{ pegawai }` *(tolak duplikat `nip`)* | `SUPER_ADMIN`, `ADMIN`, `TIM_MUKESRA` |
| `updateMasterPegawai` | `{ pegawaiId, expectedVersion, ...fields }` *(tanpa ubah `nip`)* | `{ pegawai }` | `SUPER_ADMIN`, `ADMIN`, `TIM_MUKESRA` |
| `getPegawaiDetail` | `{ pegawaiId \| nip }` | `{ foundInMaster, pegawai, nip, processHistory, summary, provisional, permissions }` | Semua *(read-only untuk Verifikator)* |
| `listMasterPegawai` | `{ search, filters, sortBy, sortDir, page, pageSize }` | `{ items }` + pagination | `SUPER_ADMIN`, `ADMIN`, `TIM_MUKESRA` |

### 3.4 Master Pensiun, Mutasi, & KP (Agent 06)
| Action | Input Utama | Output `data` | Role Diizinkan |
| --- | --- | --- | --- |
| `getPensiunList` / `getMutasiList` / `getKPList` | `{ periodId, search, filters, sortBy, sortDir, page, pageSize }` | `{ items }` (joined dengan 6 verifikasi) | **Semua terautentikasi** *(Verifikator: Read-Only)* |
| `getPensiunDetail` / `getMutasiDetail` / `getKPDetail` | `{ recordId }` | `{ record, verifications[6], documents[] }` | **Semua terautentikasi** *(Verifikator: Read-Only lintas tim)* |
| `createPensiun` / `createMutasi` / `createKP` | `{ periodId?, ...fields }` *(auto-hitung `periodId` dari Bulan TMT)* | `{ record, verifications[6] }` | `SUPER_ADMIN`, `ADMIN`, `TIM_MUKESRA` |
| `updatePensiun` / `updateMutasi` / `updateKP` | `{ recordId, expectedVersion, ...allowedFields }` | `{ record }` | `SUPER_ADMIN`, `ADMIN`, `TIM_MUKESRA` |

*(Catatan: `MASTER_KP` menunggu konfirmasi akhir kolom pada `OPEN-02`.)*

### 3.5 Import & Rekonsiliasi Excel (Agent 07 — `OPEN-04`, `OPEN-06`)
| Action | Input Utama | Output `data` | Role Diizinkan |
| --- | --- | --- | --- |
| `importPreview` | `{ processType, sources[], mappings }` | `{ importId, summary, conflicts[], duplicates[], errors[] }` | `SUPER_ADMIN`, `ADMIN`, dan `TIM_MUKESRA` *(khusus **Mutasi**; Pensiun/Umum: `OPEN-06-IMPORT`)* |
| `resolveImportConflicts` | `{ importId, resolutions[] }` | `{ importId, remainingConflicts }` | Sama dengan `importPreview` |
| `importCommit` | `{ importId, confirmOverwriteNotes }` | `{ importId, inserted, updated, skipped }` | Sama dengan `importPreview` |
| `getImportHistory` | `{ periodId?, processType?, page, pageSize }` | `{ items }` + pagination | `SUPER_ADMIN`, `ADMIN`, `TIM_MUKESRA` |

### 3.6 Verification Workflow (Agent 08 — `OPEN-01`, `OPEN-05`)
| Action | Input Utama | Output `data` | Role Diizinkan |
| --- | --- | --- | --- |
| `getVerificationQueue` | `{ periodId, processType?, teamCode?, derivedStatus?, page, pageSize }` | `{ items }` + pagination | Semua *(Verifikator default filter tim sendiri, boleh lihat tim lain)* |
| `submitVerification` | `{ recordId, teamCode, isChecked, fulfillmentMethod, documentId?, documentUrl?, needsRevision?, notes?, expectedVersion }` | `{ verification, recordProgress }` | `VERIFIKATOR_*` (`OWN_TEAM`), `SUPER_ADMIN` |
| `requestRevision` | `{ recordId, teamCode, notes, expectedVersion }` | `{ verification }` | `VERIFIKATOR_*` (`OWN_TEAM`), `TIM_MUKESRA` |
| `finalizeRecord` | `{ recordId, expectedVersion }` | `{ record }` | `TIM_MUKESRA`, `SUPER_ADMIN` |
| `requestReopenRecord` | `{ recordId, reason }` | `{ notificationCreated: true }` | `TIM_MUKESRA` |
| `reopenRecord` | `{ recordId, reason, expectedVersion }` | `{ record }` | **`ADMIN`, `SUPER_ADMIN`** (`OPEN-05`) |

### 3.7 Document Management (Agent 09 — `OPEN-07`)
| Action | Input Utama | Output `data` | Role Diizinkan |
| --- | --- | --- | --- |
| `uploadDocument` | `{ recordId, verificationId?, teamCode, documentTypeCode, filename, mimeType, base64Content }` *(PDF/JPG/JPEG/PNG, maks 10 MB)* | `{ document }` | `VERIFIKATOR_*` (`OWN_TEAM`), `TIM_MUKESRA` (SK), `ADMIN`, `SUPER_ADMIN` |
| `registerDocumentLink` | `{ recordId, verificationId?, teamCode, documentTypeCode, fulfillmentMethod, url }` | `{ document }` | Sama dengan `uploadDocument` |
| `replaceDocument` | `{ previousDocumentId, ...newDocPayload }` *(soft archive file lama)* | `{ newDocument, archivedDocumentId }` | Sama dengan `uploadDocument` |
| `getDocumentHistory` | `{ recordId, teamCode? }` | `{ items[] }` *(termasuk arsip `is_current=false`)* | Semua terautentikasi |

### 3.8 Period & History (Agent 10 — `OPEN-05`)
| Action | Input Utama | Output `data` | Role Diizinkan |
| --- | --- | --- | --- |
| `getPeriodList` | `{ year? }` | `{ items[] }` | Semua terautentikasi |
| `createPeriod` / `activatePeriod` / `closePeriod` | `{ year/month/periodId, notes?, expectedVersion }` | `{ period, snapshot? }` | `SUPER_ADMIN`, `ADMIN`, `TIM_MUKESRA` |
| `reopenPeriod` | `{ periodId, reason, expectedVersion }` | `{ period }` | **`ADMIN`, `SUPER_ADMIN`** (`OPEN-05`) |
| `previewCarryForward` / `executeCarryForward` | `{ sourcePeriodId, targetPeriodId, recordIds[] }` | `{ candidates[] / copiedCount, skippedCount }` | `SUPER_ADMIN`, `ADMIN`, `TIM_MUKESRA` |
| `getPeriodAnalytics` | `{ rangeType, year, value, processType? }` | `{ endPosition, uniqueEmployees, verificationActivities }` | Semua terautentikasi |

### 3.9 Dashboard & Reporting (Agent 11 & 12 — `OPEN-06`)
| Action | Input Utama | Output `data` | Role Diizinkan |
| --- | --- | --- | --- |
| `getDashboardSummary` / `getTeamProgress` / `getTrendAnalytics` / `getUnitKerjaBreakdown` | `{ periodFilter, processType?, unitKerja?, lksdm? }` | Objek KPI / seri grafik *(SLA opsional: `OPEN-05-SLA`)* | Semua terautentikasi |
| `generateReport` | `{ reportType, periodFilter, filters }` | `{ reportSummary, rows[] }` | Semua terautentikasi *(read-only)* |
| `exportFilteredData` | `{ processType, format: 'CSV\|XLSX_SHEET', periodFilter, filters }` | `{ filename, mimeType, contentOrUrl }` | **Semua terautentikasi** *(read-only export)* |

### 3.10 Notifications & Audit Log (Agent 13 & 14 — `OPEN-08`)
| Action | Input Utama | Output `data` | Role Diizinkan |
| --- | --- | --- | --- |
| `getNotifications` | `{ unreadOnly?, page, pageSize }` | `{ items[], unreadCount }` | Semua terautentikasi |
| `markNotificationRead` / `markAllNotificationsRead` | `{ notificationId? }` | `{ notification / updatedCount }` | Penerima |
| `getAuditLogs` | `{ dateFrom, dateTo, actionType?, actorUsername?, nip?, entityId?, page, pageSize }` | `{ items[] }` + pagination | `SUPER_ADMIN`, `ADMIN`, `TIM_MUKESRA` |

*(Tidak ada endpoint edit atau delete untuk `AUDIT_LOG`.)*
