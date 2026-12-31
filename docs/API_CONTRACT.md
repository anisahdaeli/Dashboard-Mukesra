# API CONTRACT — Kontrak Komunikasi Frontend & Backend

| Informasi Dokumen | Keterangan |
| --- | --- |
| **Versi Dokumen** | `0.2.0-docs` (Fase 0 — Diperbarui sesuai Konfirmasi `OPEN-01`, `OPEN-03`, `OPEN-05`, `OPEN-06`, `OPEN-07`) |
| **Tanggal Pembaruan** | 22 Desember 2026 |
| **Status** | `ACCEPTED` |
| **Pemilik Dokumen** | Agent 00 — Project Orchestrator & System Architect |

---

## 1. Mekanisme Pemanggilan & Amplop Standar

### 1.0 Pemisahan Endpoint Publik (Non-Login) vs Terautentikasi (`2026-12-28`)
- **`getPublicMonitoringDashboard`** (`requiresAuth: false`, *read-only*):
  - **Payload:** `{ processType: 'PENSIUN'|'MUTASI'|'KP', search?, filters?, periodId?, sortBy?, sortDir?, page?, pageSize? }` (`search` hanya mencocokkan kolom non-sensitif; **tidak** mencocokkan `nip`/`no_hp`/`no_sk`).
  - **Response `data`:** `{ publicMode: true, nameMasked: boolean, processType, activePeriod: { periodId, label, periodStatus }|null, kpi: { totalPensiun, totalMutasi, totalKp, totalAll, terverifikasi, dalamProses, perluPerbaikan, belumDiverifikasi }, items: [...] }`.
  - **Strict Allowlist `items[]`:** hanya `record_id`, `process_type`, `period_id`, `nama` (opsional di-mask bila `CONFIG.PUBLIC_MASK_NAMA = 'true'`), `record_status`, `derived_status`, `verificationProgress`, field proses non-sensitif, dan `verifications[team]` = `{ teamCode, isChecked, needsRevision, derivedStatus }`. **Dilarang mengandung:** `nip`, `no_hp`, `email`, `no_sk_pensiun`, `no_sk_kp`, `sk_mutasi_url`, `sk_kp_url`, `evidenceRef`, `documentUrl`, `activeDocumentId`, `verifiedBy`, `notes`.
- **Aksi Import Tambahan (`resolveImportConflicts`):** mendukung `bulkAction: 'DISABLE_IGNORE_ERRORS'` untuk menonaktifkan `ignoreErrorsMode` dan mengembalikan baris `INVALID`/`DUPLICATE_IN_FILE` ke keputusan `SKIP`.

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
| `createMasterPegawai` | `{ nip, nama, noHp?, email?, jabatan?, pangkatGolongan?, instansiAsal?, unitKerja?, unor?, lksdm?, statusKepegawaian?, isActive? }` | `{ pegawai }` *(tolak duplikat `nip`)* | **`SUPER_ADMIN`, `ADMIN`** |
| `updateMasterPegawai` | `{ pegawaiId, expectedVersion, ...fields }` *(tanpa ubah `nip`)* | `{ pegawai }` | **`SUPER_ADMIN`, `ADMIN`** |
| `getPegawaiDetail` | `{ pegawaiId \| nip }` | `{ foundInMaster, pegawai, nip, processHistory, summary, provisional, permissions }` | Semua *(read-only untuk Verifikator)* |
| `listMasterPegawai` | `{ search, filters, sortBy, sortDir, page, pageSize }` | `{ items }` + pagination | `SUPER_ADMIN`, `ADMIN`, `TIM_MUKESRA` |

### 3.4 Master Pensiun, Mutasi, & KP (Agent 06)
| Action | Input Utama | Output `data` | Role Diizinkan |
| --- | --- | --- | --- |
| `getPensiunList` / `getMutasiList` / `getKPList` | `{ periodId, search, filters: { derived_status?, record_status?, team_status?, team_scope?: 'ANY\|ALL\|SELECTED', team_codes?: string[], lksdm? }, sortBy, sortDir, page, pageSize, includeKpi?, forceRefresh? }` | `{ items, kpi? }` (joined dengan 6 verifikasi + hidrasi batch `DOCUMENT_RECORDS`; `meta.dataVersion`, `meta.durationMs`) | **Semua terautentikasi** *(Verifikator: Read-Only)* |
| `getPensiunDetail` / `getMutasiDetail` / `getKPDetail` | `{ recordId }` | `{ record, verifications[6], documents[] }` | **Semua terautentikasi** *(Verifikator: Read-Only lintas tim)* |
| `createPensiun` / `createMutasi` / `createKP` | `{ periodId?, ...fields }` *(auto-hitung `periodId` dari Bulan TMT; set `data_source='MANUAL'`)* | `{ record, verifications[6] }` | **`SUPER_ADMIN`, `ADMIN`** |
| `updatePensiun` / `updateMutasi` / `updateKP` | `{ recordId, expectedVersion, ...allowedFields }` *(sync `period_id` bila TMT berubah; tandai `data_source='MANUAL_EDITED'`)* | `{ record }` | **`SUPER_ADMIN`, `ADMIN`** |
| `deletePensiun` / `deleteMutasi` / `deleteKP` | `{ recordId, reason, expectedVersion }` *(alasan ≥ 5 karakter; tolak `FINAL`/periode terkunci)* | `{ deletedRecordId, deletedVerificationsCount, trashedDocumentsCount }` *(hard-delete terisolasi + pindah file Drive ke Trash + `AUDIT_LOG`)* | **`SUPER_ADMIN`, `ADMIN`** |

*(Catatan: `MASTER_KP` menunggu konfirmasi akhir kolom pada `OPEN-02`.)*

### 3.5 Import & Rekonsiliasi Excel (Agent 07 — `OPEN-04`, `OPEN-06`, diperbarui 2026-12-31)
> **Hak akses eksklusif**: Seluruh endpoint Import & Rekonsiliasi (Pensiun, Mutasi, KP, Pegawai) dikunci eksklusif untuk **`SUPER_ADMIN` & `ADMIN`** (`OPEN-06-IMPORT` diselesaikan 31 Des 2026). Alur tunggal default adalah **Upsert Non-Destructive (`USE_INCOMING`)**; dropdown `Mode 1 / Mode 2` telah dihapus dari UI Langkah 1 dan diganti 1 checkbox **`Hanya perbarui data NIP yang sudah ada`** (`syncExistingOnly`).

| Action | Input Utama | Output `data` | Role Diizinkan |
| --- | --- | --- | --- |
| `parseImportFile` | `{ processType, sourceRole?, fileName, base64Content, sheetName?, headerRow?, includeAllRows? }` | `{ fileName, sheets[], selectedSheet, headers[], totalDataRows, sampleRows[], rows[], suggestedMappings }` | **`SUPER_ADMIN`, `ADMIN`** |
| `listImportMappingPresets` | `{ processType? }` | `{ presets[], targetEntities (termasuk isPrimary, lookupableFields, staticDefaultFields), sourceRoles[] (termasuk NOMINATIF_PROYEKSI_BUP), dbPegawaiSourceId, masterPegawaiLookupMap, staticDefaultFields, open04Priority }` | **`SUPER_ADMIN`, `ADMIN`** |
| `saveImportMappingPreset` | `{ presetId?, name, processType, sourceRole?, mappings }` | `{ preset }` | **`SUPER_ADMIN`, `ADMIN`** |
| `deleteImportMappingPreset` | `{ presetId }` *(hanya kustom; tolak `BUILTIN-*`)* | `{ deleted: true, presetId }` | **`SUPER_ADMIN`, `ADMIN`** |
| `importInitBatch` | `{ processType, syncExistingOnly?: boolean (default false; bila true: partial update & NIP asing dikunci ke NOT_FOUND_IN_DB/SKIP), useMasterPegawaiLookup?: boolean, masterPegawaiLookupFields?: string[], sourceDefaults?: Object, allowReviewFallback?: boolean, selectedFields?: string[], fieldSourcePrefs?: Object (mendukung '__DB_MASTER_PEGAWAI__'), sourcesMeta[] ({ sourceId, sourceRole, sourceMode: 'PRIMARY\|PENDUKUNG\|ENRICHMENT', priorityOrder, fileName, sheetName, headerRow, headers[], totalDataRows }), mappings }` | `{ importId, status: 'STAGING', chunkSizeRows, maxRowsPerSource, maxTotalRows }` | **`SUPER_ADMIN`, `ADMIN`** |
| `importUploadChunk` | `{ importId, sourceId, chunkIndex, totalChunks, rows[] (maks 1.000 baris/req, proyeksi kolom termapping) }` | `{ importId, sourceId, chunkIndex, receivedRows }` | **`SUPER_ADMIN`, `ADMIN`** *(berdasarkan `IMPORT_LOG.process_type`)* |
| `importFinalizePreview` | `{ importId, pageSize? (default 50) }` | `{ importId, targetSheet, summary, canCommit, items[], conflicts[], duplicates[], errors[], pagination }` | **`SUPER_ADMIN`, `ADMIN`** *(enforce cek periode & tulis preview ke `_IMPORT_STAGING_CHUNKS`)* |
| `getImportPreviewPage` | `{ importId, page?, pageSize?, statusFilter?, search?, sourceFilter? }` | `{ importId, items[], summary, canCommit, pagination }` | **`SUPER_ADMIN`, `ADMIN`** |
| `importPreview` | `{ processType, syncExistingOnly?: boolean, useMasterPegawaiLookup?: boolean, masterPegawaiLookupFields?: string[], sourceDefaults?: Object, allowReviewFallback?: boolean, selectedFields?: string[], fieldSourcePrefs?: Object (mendukung '__DB_MASTER_PEGAWAI__'), sources[], mappings }` *(alur tunggal Upsert Non-Destructive `USE_INCOMING`; kompatibel batch kecil)* | `{ importId, targetSheet, syncExistingOnly, useMasterPegawaiLookup, sourceDefaults, ignoreErrorsMode, summary (termasuk dbPegawaiEnrichedCount, dbPegawaiNotFoundCount, staticDefaultCount, needsReviewCategoryCount), canCommit, items[] (isTmtRevision, isManualOrigin, otherPeriodIds, dbPegawaiLookupStatus, dbPegawaiLookupFields, staticDefaultFields, fieldDiffs[].sourceTag), conflicts[], duplicates[], errors[] }` | **`SUPER_ADMIN`, `ADMIN`** |
| `resolveImportConflicts` | `{ importId, resolutions[]?, bulkAction?: 'SELECT_ALL_NEW_VALID\|SKIP_ALL_INVALID\|KEEP_DAMUS_ALL_CONFLICTS\|IGNORE_ERRORS_IMPORT_ALL', paginate?, page?, pageSize? }` | Batch hasil rekonsiliasi terbarui (`summary`, `canCommit`, `ignoreErrorsMode`, `items[]`; otomatis terpaginasi bila `paginate: true` atau `items > 100`) | **`SUPER_ADMIN`, `ADMIN`** *(berdasarkan `process_type` tersimpan di `IMPORT_LOG`)* |
| `importCommit` | `{ importId, resolutions[]?, autoCreateMissingPegawai?, strictMode?, ignoreErrors?, confirmOverwriteNotes? }` | `{ importId, syncExistingOnly, ignoreErrorsMode (ModeError=VALID_ONLY\|BYPASS_ERROR), ignoredErrorsCount, status, inserted, updated, skipped, createdPegawai, createdVerificationRows, committedAt, committedBy }` | **`SUPER_ADMIN`, `ADMIN`** *(anti-spoofing `IMPORT_LOG.process_type` + idempotency + diff per-record `AUDIT_LOG` + snapshot `_IMPORT_ROLLBACK_LOG` termasuk rollback `period_id` Pensiun)* |
| `cancelImportBatch` | `{ importId }` | `{ importId, status: 'CANCELLED' }` | **`SUPER_ADMIN`, `ADMIN`** |
| `getImportHistory` | `{ periodId?, processType?, status?, page, pageSize }` | `{ items[] }` + pagination | **`SUPER_ADMIN`, `ADMIN`** |
| `getImportBatchDetail` | `{ importId }` | `{ batch, hasActiveStaging, hasRollbackSnapshot, rollbackMeta }` | **`SUPER_ADMIN`, `ADMIN`** |
| `updateImportLogMetadata` | `{ importId, summaryNotes }` | `{ importId, summary_notes }` | **`SUPER_ADMIN`, `ADMIN`** *(RBAC backend + catat `AUDIT_LOG`)* |
| `deleteImportBatchAndRollback` | `{ importId, reason? }` | `{ importId, processType, targetSheet, previousStatus, deletedInserted, restoredUpdated, removedVerifications, deletedAutoPegawai }` | **`SUPER_ADMIN`, `ADMIN`** *(`LockService`, tolak record `FINAL`/terverifikasi, restore `UPDATE` & `period_id`, hapus `INSERT`+verifikasi awal+auto-pegawai, hapus baris `IMPORT_LOG`, catat `AUDIT_LOG`)* |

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

### 3.10 Notifications, Activity Monitoring, & Audit Log (Agent 13 & 14 — `OPEN-08`, `IMPLEMENTED` 2026-12-30)
| Action | Input Utama | Output `data` | Role Diizinkan |
| --- | --- | --- | --- |
| `getNotifications` | `{ status?: 'ALL\|UNREAD\|READ', eventType?, search?, page?, pageSize? }` | `{ items[], pagination, unreadCount, totalVisible, eventTypes[] }` *(isolasi lintas 6 tim + `deepLink` + badge `periodId`)* | Semua terautentikasi *(publik ditolak `AUTH_UNAUTHENTICATED`)* |
| `getNotificationUnreadCount` | `{}` | `{ unreadCount, totalVisible }` | Semua terautentikasi |
| `markNotificationRead` | `{ notificationId }` | `{ notification, unreadCount }` *(anti-IDOR: tolak `RBAC_FORBIDDEN` bila bukan penerima)* | Penerima |
| `markAllNotificationsRead` | `{}` | `{ updatedCount, unreadCount: 0 }` | Semua terautentikasi *(hanya item terlihat oleh sesi)* |
| `getActivityMonitoring` | `{ periodId? }` | `{ unitLabel, scope, activePeriod, periodLabel, slaConfig (OPEN-05-SLA nonaktif default), reminders { revisionReminder, belumAdaReminder, teamQueueReminders[], periodReminder }, activityMonitoring { todayCount, last7DaysCount, byActor[], byTeam[], inactiveTeams[], recentActivities[] } }` | **`VERIFIKATOR_*` (`OWN_TEAM`)** *(diperbarui 31 Des 2026: menolak `ADMIN`, `SUPER_ADMIN`, `TIM_MUKESRA` dengan `RBAC_FORBIDDEN`)* |
| `getAuditLogs` | `{ search?, dateFrom?, dateTo?, actionType?, actorUsername?, processType?, periodId?, page?, pageSize? }` | `{ items[], pagination, filtersMeta, canExportCsv, appendOnly: true }` *(redaksi sensitif & Drive URL otomatis)* | `SUPER_ADMIN`, `ADMIN`, `TIM_MUKESRA` *(Verifikator ditolak `RBAC_FORBIDDEN`)* |
| `getAuditLogDetail` | `{ auditId }` | `{ item { ..., diffItems[], oldSanitized, newSanitized }, appendOnly: true }` | `SUPER_ADMIN`, `ADMIN`, `TIM_MUKESRA` |
| `exportAuditLogs` | `{ search?, dateFrom?, dateTo?, actionType?, actorUsername?, processType?, periodId? }` | `{ filename, mimeType: 'text/csv;charset=utf-8', content (UTF-8 BOM + anti formula injection), rowCount, totalMatched, truncated, generatedAt }` *(wajib tercatat `EXPORT_AUDIT_LOG` di `AUDIT_LOG`)* | **`SUPER_ADMIN`, `ADMIN`** *(`TIM_MUKESRA` & Verifikator ditolak `RBAC_FORBIDDEN`)* |

*(Tidak ada endpoint edit atau delete untuk `AUDIT_LOG`. Pada `getPegawaiDetail`, ditambahkan array `auditHistory[]` yang tersinkron dengan `AUDIT_LOG` dan menyembunyikan catatan internal tim lain bagi role `VERIFIKATOR_*`.)*


---

## Pembaruan Kontrak API Fase 7 — Verification & Document Management (`COMPLETED`, 2026-12-30)

| Action | Input Utama | Output `data` | Role Diizinkan |
| --- | --- | --- | --- |
| `getVerificationQueue` | `{ periodId?, processType?, teamCode?, derivedStatus?, search?, page?, pageSize? }` | `{ items[] }` + pagination | Semua terautentikasi |
| `submitVerification` | `{ recordId, verificationId?, processType?, teamCode, fulfillmentMethod? (`LINK`\|`UNGGAH`\|`UPLOAD`\|`SIMPEG`), activeDocumentId?, documentUrl?, simpegConfirmed?, simpegReference?, verificationStatus? (`Diunggah`/`Dalam Proses`/`Belum Ada`/`Tidak Diterbitkan` atau kode kanonik), verificationNotes?, expectedVersion? }` *(backend menurunkan `is_checked` otomatis dari status; menolak metode/URL baru bila status ≠ `Diunggah` dengan `INVALID_STATUS_COMBINATION`; Opsi 1 melestarikan pointer dokumen latar belakang + mencatat catatan pelestarian di `AUDIT_LOG`)* | `{ verification, activeDocument?, recordProgress, recordStatus }` | `VERIFIKATOR_*` (`OWN_TEAM`), `SUPER_ADMIN` |
| `requestRevision` | `{ recordId, verificationId?, processType?, teamCode, notes }` *(min. 3 karakter; *partial merge* menjaga metadata dokumen aktif)* | `{ verification, activeDocument?, recordProgress, recordStatus }` | `VERIFIKATOR_*` (`OWN_TEAM`), `TIM_MUKESRA`, `SUPER_ADMIN` |
| `resubmitVerification` | `{ recordId, verificationId?, processType?, teamCode, fulfillmentMethod?, activeDocumentId?, documentUrl?, verificationNotes?, expectedVersion? }` *(*partial merge*; mengembalikan status ke `DALAM_PROSES`)* | `{ verification, activeDocument?, recordProgress, recordStatus }` | `VERIFIKATOR_*` (`OWN_TEAM`), `SUPER_ADMIN` |
| `getVerificationHistory` | `{ recordId, teamCode? }` | `{ items[] }` *(mencakup `actionLabel`, `oldStatus`, `newStatus`, `oldStatusLabel`, `newStatusLabel`, `originalFilename`, `notes` dari `AUDIT_LOG`)* | Semua terautentikasi |
| `finalizeRecord` | `{ recordId, processType?, expectedVersion? }` | `{ record, recordProgress }` | `TIM_MUKESRA`, `SUPER_ADMIN` |
| `requestReopenRecord` | `{ recordId, processType?, reason }` *(min. 5 karakter)* | `{ notificationCreated, recordId }` | `SUPER_ADMIN`, `ADMIN`, `TIM_MUKESRA` |
| `reopenRecord` | `{ recordId, processType?, reason, expectedVersion? }` *(min. 5 karakter)* | `{ record }` | **`ADMIN`, `SUPER_ADMIN`** |
| `uploadDocument` / `replaceDocument` | `{ recordId, verificationId?, processType?, teamCode, documentTypeCode?, filename, mimeType, fileSizeBytes?, base64Content, previousDocumentId? }` *(mencatat transisi status pada `AUDIT_LOG` & menyinkronkan metadata aktif ke `VERIFICATION_RECORDS`)* | `{ document, newDocument, archivedDocumentId, verification }` | `VERIFIKATOR_*` (`OWN_TEAM`), `TIM_MUKESRA` (SK), `ADMIN`, `SUPER_ADMIN` |
| `registerDocumentLink` | `{ recordId, verificationId?, processType?, teamCode, fulfillmentMethod (`LINK`\|`SIMPEG`), url?, simpegReference?, previousDocumentId? }` | `{ document, newDocument, archivedDocumentId, verification }` | Sama dengan `uploadDocument` |
| `getDocumentHistory` | `{ recordId, teamCode? }` | `{ items[] }` *(aktif & arsip)* | Semua terautentikasi |

- **Filter `Status Berkas Tim` + `Cakupan Tim`** (pada `getPensiunList`/`getMutasiList`/`getKPList`): `team_status` membaca `derivedStatus` aktual tiap tim; `team_scope`: `ANY` (default, ≥ 1 tim), `ALL` (seluruh 6 tim), atau `SELECTED` (logika **`AND`** pada `team_codes[]`; bila kosong otomatis fallback aman ke `ANY`).
- **Keamanan Mode Publik**: `getPublicMonitoringDashboard` bebas `NIP`, `No. HP`, `documentUrl`, `activeDocumentId`, `drive_file_id`, pointer dokumen latar belakang, `notes`, dan seluruh aksi tulis.

---

## Pembaruan Kontrak API Fase 8 — Period & History (`COMPLETED`, 2026-12-30)

| Action | Input Utama | Output `data` | Role Diizinkan |
| --- | --- | --- | --- |
| `getPeriodList` | `{ year?, status?, includeCounts?, forceRefresh? }` | `{ items[], activePeriod, detectedOptions: { months[], quarters[], semesters[], years[], allSummary }, unregisteredPeriodIds[], corruptedLabelCount, corruptedPeriodIds[], total }` *(tiap item mencakup `scopeType`, `scopeLabel`, `endYear`, `startMonth`, `endMonth`, `coveredPeriodIds[]`, `coveredRangeLabel`, `coversAllDataPeriods`, `hasSnapshot`, `hasVerificationActivity`, `canDeleteSafely`)* | Semua terautentikasi |
| `activateWorkPeriod` | `{ scopeType: 'MONTH\|QUARTER\|SEMESTER\|YEAR\|ALL\|CUSTOM', year?, month?, quarter?, semester?, startYear?, startMonth?, endYear?, endMonth?, startPeriodId?, endPeriodId?, notes? }` | `{ period, deactivatedPeriodIds[] }` *(auto-upsert & aktifkan 1-klik dari hasil deteksi otomatis tanpa wajib `createPeriod`; menurunkan periode aktif lama ke `DRAFT`; catat `AUDIT_LOG` `CREATE_AND_ACTIVATE_PERIOD`/`ACTIVATE_PERIOD`; tolak periode `DITUTUP`/`ARSIP`)* | `SUPER_ADMIN`, `ADMIN`, `TIM_MUKESRA` |
| `createPeriod` | `{ scopeType?: 'MONTH\|QUARTER\|SEMESTER\|YEAR\|ALL\|CUSTOM', year?, month?, quarter?, semester?, startYear?, startMonth?, endYear?, endMonth?, startPeriodId?, endPeriodId?, notes?, activateNow? }` | `{ period, deactivatedPeriodIds[], overlappingPeriodIds[] }` *(tolak duplikasi rentang persis termasuk `endYear`; simpan `PERIOD_SCOPE::{periodId}` di `CONFIG`)* | `SUPER_ADMIN`, `ADMIN`, `TIM_MUKESRA` |
| `updatePeriod` | `{ periodId, scopeType?, year?, month?, quarter?, semester?, startYear?, startMonth?, endYear?, endMonth?, startPeriodId?, endPeriodId?, notes?, expectedVersion? }` | `{ period, overlappingPeriodIds[] }` *(ubah rentang wadah Periode Kerja termasuk lintas tahun tanpa menyentuh data TMT pegawai; catat `AUDIT_LOG` `UPDATE_PERIOD` old → new)* | `SUPER_ADMIN`, `ADMIN`, `TIM_MUKESRA` |
| `deletePeriod` | `{ periodId, forceDelete?, reason?, expectedVersion? }` | `{ deletedPeriodId, forceDelete }` *(hanya hapus wadah konfigurasi; tolak `AKTIF`; hapus biasa hanya `DRAFT` tanpa snapshot/aktivitas; `forceDelete` khusus `SUPER_ADMIN` + alasan ≥ 5 karakter)* | `SUPER_ADMIN`, `ADMIN`, `TIM_MUKESRA` |
| `getPeriodAuditLogs` | `{ periodId?, limit? }` | `{ items[], total }` *(riwayat `CREATE`, `UPDATE`, `ACTIVATE`, `CLOSE`, `ARCHIVE`, `REOPEN`, `DELETE`, `CARRY_FORWARD`)* | Semua terautentikasi |
| `bulkCreatePeriods` | `{ mode: 'QUARTER\|YEAR', year, quarter?, notes? }` | `{ mode, year, scopeLabel, createdCount, skippedCount, createdPeriods[], skippedPeriodIds[] }` *(idempoten, selalu `DRAFT`, lewati duplikat)* | `SUPER_ADMIN`, `ADMIN`, `TIM_MUKESRA` |
| `repairPeriodLabels` | `{}` | `{ repairedCount, repairedPeriodIds[] }` *(perbaiki label `Date` terkorupsi menjadi Plain Text `@` Indonesia baku)* | `SUPER_ADMIN`, `ADMIN`, `TIM_MUKESRA` |
| `activatePeriod` | `{ periodId, expectedVersion? }` | `{ period, deactivatedPeriodIds[] }` *(periode aktif sebelumnya otomatis turun ke `DRAFT`; tolak periode `DITUTUP`/`ARSIP`)* | `SUPER_ADMIN`, `ADMIN`, `TIM_MUKESRA` |
| `closePeriod` | `{ periodId, notes?, expectedVersion? }` | `{ period, snapshot }` *(buat `PERIOD_SNAPSHOTS` & kunci `DITUTUP`)* | `SUPER_ADMIN`, `ADMIN`, `TIM_MUKESRA` |
| `archivePeriod` | `{ periodId, expectedVersion? }` | `{ period }` *(`DITUTUP` → `ARSIP`)* | `SUPER_ADMIN`, `ADMIN`, `TIM_MUKESRA` |
| `reopenPeriod` | `{ periodId, reason, expectedVersion? }` | `{ period }` *(`reason` min. 5 karakter, catat `AUDIT_LOG` `REOPEN`)* | **`ADMIN`, `SUPER_ADMIN`** |
| `syncPeriodsFromData` | `{}` | `{ registeredCount, registeredPeriodIds[], activatedPeriodId, repairedLabelCount, repairedPeriodIds[] }` | `SUPER_ADMIN`, `ADMIN`, `TIM_MUKESRA` |
| `previewCarryForward` | `{ sourcePeriodId, targetPeriodId, processTypes?, includeFinal? }` | `{ sourcePeriod, targetPeriod, targetLocked, summary, candidates[] }` | `SUPER_ADMIN`, `ADMIN`, `TIM_MUKESRA` |
| `executeCarryForward` | `{ sourcePeriodId, targetPeriodId, processTypes?, includeFinal?, recordIds? }` | `{ copiedCount, skippedExistingCount, skippedFinalCount, copiedVerificationsCount, copiedDocPointersCount, byProcess, copiedRecordIds[] }` | `SUPER_ADMIN`, `ADMIN`, `TIM_MUKESRA` |
| `getPeriodSnapshots` | `{ periodId? }` | `{ items[], total }` *(dengan `summary` ter-parse)* | Semua terautentikasi |
| `getPeriodAnalytics` | `{ rangeType: 'ALL\|MONTH\|QUARTER\|SEMESTER\|YEAR\|CUSTOM', year?, value?, startPeriodId?, endPeriodId?, processType?, forceRefresh? }` | `{ range, processType, availableYears[], availablePeriods[], endPosition, uniqueEmployees, verificationActivities, monthlySeries[] }` *(mendukung `CUSTOM` lintas tahun, `range.isMultiYear`)* | Semua terautentikasi |
| `getPublicPeriodAnalytics` | `{ rangeType?, year?, value?, startPeriodId?, endPeriodId?, processType? }` | Sama dengan `getPeriodAnalytics` **tanpa `verificationActivities` & zero PII** | Publik (`requiresAuth: false`) |
| `getEmployeePeriodHistory` | `{ nip, processType? }` | `{ nip, items[], total }` *(matriks 6 tim per bulan)* | Semua terautentikasi |

- **Integrasi `periodId` pada Endpoint Eksisting**:
  - `getPensiunList`/`getMutasiList`/`getKPList` meneruskan `periodId` ke `computeDashboardKpiSummary_(periodId)`.
  - `getPublicMonitoringDashboard` memfilter KPI sesuai `periodId` dan menyertakan `availablePeriods[]` non-sensitif.
  - `getPegawaiDetail` menyertakan `periodMatrix[]` untuk tab `Riwayat Periode` di modal `Detail Pegawai 360°`.

---

## Pembaruan Kontrak API Fase 9 — Dashboard & Reporting (`COMPLETED`, 2026-12-30)

- **Validasi `periodId` Fleksibel di Gateway (`App_Router.gs`)**: `ROUTER_PERIOD_ID_PATTERN_` diperluas untuk menerima `PRD-ALL`, `PRD-YYYY-MM`, `PRD-YYYY-Q1..Q4`, `PRD-YYYY-S1..S2`, `PRD-YYYY-ALL`, dan `PRD-YYYYMM-YYYYMM` (Rentang Kustom lintas tahun).

| Action | Input Utama | Output `data` | Role Diizinkan |
| --- | --- | --- | --- |
| `getDashboardSummary` | `{ periodId?, rangeType?, year?, value?, startPeriodId?, endPeriodId?, processType?, search?, filters?, useActiveDefault?, forceRefresh? }` | `{ unitLabel, periodContext, activePeriod, periodSwitcherGroups, kpi (termasuk uniqueNipCount, completionPercent, lockStatus), byProcess, byTeam, teamRanking[], attention, monthlyTrend[], sla }` *(basis satuan KPI = baris layanan/pegawai; `sla.enabled=false` default menunggu `OPEN-05-SLA`)* | Semua terautentikasi (`DASHBOARD:VIEW`) |
| `getTeamProgress` | Sama dengan `getDashboardSummary` | `{ periodContext, byTeam, teamRanking[], attention }` | Semua terautentikasi (`DASHBOARD:VIEW`) |
| `getTrendAnalytics` | Sama dengan `getDashboardSummary` | `{ periodContext, byProcess, monthlyTrend[] }` | Semua terautentikasi (`DASHBOARD:VIEW`) |
| `getPublicDashboardSummary` | Sama dengan `getDashboardSummary` | Ringkasan agregat **zero-PII** (`uniqueNipCount=0`, tanpa NIP/nama/No. HP/tautan Drive/catatan internal) | Publik (`requiresAuth: false`) |
| `generateReport` | `{ periodId?, processType?, search?, filters?, sortBy?, sortDir?, page?, pageSize?, forceRefresh? }` | `{ reportMeta (columnScope, redactedFields), summary, columns[], rows[], pagination }` *(ADMIN/SUPER_ADMIN/TIM_MUKESRA lengkap; VERIFIKATOR tanpa `no_hp`, URL/ID Drive, & catatan 5 tim lain)* | Semua terautentikasi (`REPORTS:VIEW`) |
| `exportFilteredData` | `{ periodId?, processType?, search?, filters?, format: 'CSV\|PRINT_DATA', exportScope: 'NOMINATIVE\|TEAM_SUMMARY', forceRefresh? }` | `CSV`: `{ format, exportScope, filename, mimeType: 'text/csv;charset=utf-8', rowCount, columnScope, periodContext, content (UTF-8 BOM + anti formula injection + Plain Text ="NIP") }`; `PRINT_DATA`: `{ ..., summary, columns, rows }`. **Wajib tercatat di `AUDIT_LOG` (`action_type: 'EXPORT'`)** | Semua terautentikasi (`REPORTS:EXPORT`) |

- **Integrasi Endpoint Eksisting**: `getPensiunList`/`getMutasiList`/`getKPList` (`includeKpi: true`) dan `getPublicMonitoringDashboard` turut mengembalikan `dashboardSummary` dari `computeUnifiedDashboardMetrics_()` (single source of truth).

---

## Pembaruan Kontrak API Fase 10 — Notification, Audit, & Team Monitoring (`IMPLEMENTED`, 2026-12-30)

| Action | Input Utama | Output `data` | Role Diizinkan |
| --- | --- | --- | --- |
| `getNotifications` | `{ status?: 'ALL\|UNREAD\|READ', eventType?, page?, pageSize? }` | `{ items[], unreadCount, pagination }` *(isolasi lintas 6 tim verifikator; redaksi URL Drive mentah; publik ditolak `AUTH_UNAUTHENTICATED`)* | Semua terautentikasi |
| `getNotificationUnreadCount` | `{}` | `{ unreadCount }` | Semua terautentikasi |
| `markNotificationRead` | `{ notificationId }` | `{ notificationId, unreadCount }` *(anti-IDOR: tolak lintas user/tim dengan `RBAC_FORBIDDEN`)* | Semua terautentikasi |
| `markAllNotificationsRead` | `{}` | `{ updatedCount, unreadCount }` | Semua terautentikasi |
| `getAuditLogs` | `{ search?, actionType?, actorUsername?, processType?, dateFrom?, dateTo?, page?, pageSize? }` | `{ items[], pagination, canExportCsv }` *(append-only, read-only; `canExportCsv=true` hanya `SUPER_ADMIN`/`ADMIN`)* | `SUPER_ADMIN`, `ADMIN`, `TIM_MUKESRA` (`VERIFIKATOR_*` ditolak `RBAC_FORBIDDEN`) |
| `getAuditLogDetail` | `{ auditId }` | `{ item: { ..., diffItems[] } }` *(sanitasi password/token/URL Drive mentah; `Nilai Lama → Nilai Baru`)* | `SUPER_ADMIN`, `ADMIN`, `TIM_MUKESRA` |
| `exportAuditLogs` | Sama dengan filter `getAuditLogs` | `{ filename, mimeType: 'text/csv;charset=utf-8', rowCount, content (UTF-8 BOM + anti formula injection) }` *(otomatis mencatat `EXPORT_AUDIT_LOG` ke `AUDIT_LOG`)* | **`SUPER_ADMIN`, `ADMIN`** |
| `getActivityMonitoring` | `{ periodId? }` | `{ scope, slaConfig (`OPEN-05-SLA` nonaktif default), reminders, activityMonitoring }` *(angka `Perlu Perbaikan` & antrean 6 tim dari *Single Source of Truth* `computeUnifiedDashboardMetrics_()`)* | **`VERIFIKATOR_*` (`OWN_TEAM`)** *(non-verifikator ditolak `RBAC_FORBIDDEN`)* |
| `getTeamPerformanceLogs` | `{ periodId?, teamCode?, search?, processType?, actionType?, dateFrom?, dateTo?, page?, pageSize? }` | `{ scope ('OWN_TEAM'), teamCode, items[], pagination }` *(`VERIFIKATOR_*` dipaksa ke `teamCode` miliknya sendiri di backend meski payload mengirim tim lain)* | **`VERIFIKATOR_*` (`OWN_TEAM`)** *(non-verifikator ditolak `RBAC_FORBIDDEN`)* |

- **Penyesuaian RBAC `getVerificationQueue`**: Dibatasi untuk `SUPER_ADMIN`, `ADMIN`, dan `TIM_MUKESRA`; akses oleh `VERIFIKATOR_*` ditolak backend dengan `RBAC_FORBIDDEN` (menu sidebar Verifikator diarahkan ke `Pusat Monitoring Kinerja` / `team-monitoring`).
- **Sinkronisasi `getPegawaiDetail`**: Mengembalikan `auditHistory[]` yang tersinkron dengan `AUDIT_LOG` (catatan internal tim lain disembunyikan dari `VERIFIKATOR_*`).

---

## Verifikasi Kontrak API Fase 11 & Pembaruan Pasca-Fase 11 (2026-12-31)

- **Total route terdaftar (terverifikasi VM harness)**: **`97` action API** (`8` entrypoint `requiresAuth: false`: `loginUser`, `system.ping`, `system.health`, `getDashboardDataVersion`, `getPublicDashboardSummary`, `getPublicMonitoringDashboard`, `getPublicPeriodAnalytics`, serta **`getWorkspaceBootstrap`** [1-RPC bootstrap yang memverifikasi sesi via `authenticateSessionToken` secara internal atau mengembalikan payload publik bila belum login]; `89` route *fail-closed* via `RBAC_Guard.gs`).
- **Route baru pasca-Fase 11**: `getWorkspaceBootstrap` (bootstrap 1-RPC terpadu) serta `deletePensiun`, `deleteMutasi`, dan `deleteKP` (hard-delete nominasi terisolasi khusus `SUPER_ADMIN`/`ADMIN`).
- **Seluruh 3 route auth/self** (`logoutUser`, `getSessionContext`, `checkAccess`) membutuhkan token sesi valid (`requiresAuth: true`).
- **Verifikasi kontrak penuh**: Suite integrasi 49-file backend (`tests/integration/Test_Fase11_*.mock.test.js` termasuk `Test_Fase11_RouteLeak_Cache_Perf.mock.test.js`) dan unit test (`Test_Import_Hardening_And_Delete_Nominasi.mock.test.js`) memvalidasi amplop respons, RBAC 9 role (`369` aturan), isolasi `team-monitoring`, redaksi publik/verifikator, `periodId` fleksibel lintas tahun, `VERSION_CONFLICT`, `PERIOD_CLOSED`, `RECORD_FINALIZED_LOCKED`, `FILE_TYPE_INVALID`, dan `FILE_SIZE_EXCEEDED` (**`324/324 PASS`**).
