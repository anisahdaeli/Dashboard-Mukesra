/**
 * @fileoverview Orkestrator API Import & Rekonsiliasi Excel (staging chunked CacheService,
 * idempotency batch ID, LockService, batch INSERT/UPDATE aman, Import Log & Audit Log).
 *
 * Fase 6 — Import & Reconciliation · Modul 6.5 (Commit Import dan Import Log)
 * Pemilik: Agent 07 — Import & Reconciliation Engineer
 *
 * Prinsip arsitektur & keamanan:
 * - Zero akses langsung ke SpreadsheetApp atau DriveApp (seluruh I/O DB lewat DB_Repository/DB_Lock).
 * - Dilarang keras menulis/mengubah/menghapus VERIFICATION_RECORDS atau DOCUMENT_RECORDS secara langsung;
 *   pembuatan 6 baris verifikasi awal untuk record baru didelegasikan ke
 *   ensureInitialVerificationRecordsBatch_() di Master_Pensiun.gs.
 * - RBAC dievaluasi ulang di backend berdasarkan process_type yang tersimpan di IMPORT_LOG
 *   (mencegah spoofing payload processType: 'MUTASI' pada batch PENSIUN oleh TIM_MUKESRA).
 * - Staging menggunakan CacheService ber-chunk (maks 80 KB/chunk, TTL 3600 detik) dan selalu
 *   dibersihkan setelah commit/cancel.
 * - Catatan atomisitas: Google Sheets tidak mendukung transaksi rollback lintas sheet;
 *   bila terjadi error di tengah commit, status IMPORT_LOG dicatat 'PARTIAL' atau 'FAILED'
 *   dengan rincian pemulihan yang jujur.
 */

/** @const {string} */
var IMPORT_STAGING_PREFIX_ = 'IMP_STAGING:';
/** @const {number} */
var IMPORT_STAGING_CHUNK_SIZE_ = 80000;
/** @const {number} */
var IMPORT_STAGING_TTL_SECONDS_ = 3600;

/** @const {Object<string, string>} */
var IMPORT_LOG_STATUSES = Object.freeze({
  STAGING: 'STAGING',
  PREVIEWED: 'PREVIEWED',
  COMMITTED: 'COMMITTED',
  PARTIAL: 'PARTIAL',
  CANCELLED: 'CANCELLED',
  FAILED: 'FAILED',
  REJECTED: 'REJECTED'
});
/** @const {number} */
var IMPORT_COMMIT_SLICE_SIZE_ = 2000;
/** @const {number} */
var IMPORT_PREVIEW_DEFAULT_PAGE_SIZE_ = 50;

/**
 * Mendaftarkan seluruh route API Fase 6 ke API Gateway (idempoten).
 */
function registerImportRoutes() {
  registerApiRoute('parseImportFile', {
    requiresAuth: true,
    override: true,
    description: 'Mem-parse file Excel (.xlsx base64) di server tanpa mengubah database.',
    handler: handleParseImportFile_
  });

  registerApiRoute('listImportMappingPresets', {
    requiresAuth: true,
    allowedRoles: ['SUPER_ADMIN', 'ADMIN'],
    override: true,
    description: 'Daftar preset mapping bawaan & kustom.',
    handler: handleListImportMappingPresets_
  });

  registerApiRoute('saveImportMappingPreset', {
    requiresAuth: true,
    override: true,
    description: 'Simpan/perbarui preset mapping kustom di sheet CONFIG.',
    handler: handleSaveImportMappingPreset_
  });

  registerApiRoute('deleteImportMappingPreset', {
    requiresAuth: true,
    allowedRoles: ['SUPER_ADMIN', 'ADMIN'],
    override: true,
    description: 'Hapus lunak preset mapping kustom.',
    handler: handleDeleteImportMappingPreset_
  });

  registerApiRoute('importInitBatch', {
    requiresAuth: true,
    override: true,
    description: 'Inisialisasi batch import skala besar untuk upload bertahap (chunked staging).',
    handler: handleImportInitBatch_
  });

  registerApiRoute('importUploadChunk', {
    requiresAuth: true,
    override: true,
    description: 'Mengunggah satu chunk baris data ke staging sementara (_IMPORT_STAGING_CHUNKS).',
    handler: handleImportUploadChunk_
  });

  registerApiRoute('importFinalizePreview', {
    requiresAuth: true,
    override: true,
    description: 'Menyelesaikan staging, menjalankan matching/enrichment NIP, dan mengembalikan halaman pertama preview.',
    handler: handleImportFinalizePreview_
  });

  registerApiRoute('getImportPreviewPage', {
    requiresAuth: true,
    override: true,
    description: 'Mengambil halaman preview rekonsiliasi terfilter dan terpaginasi dari staging.',
    handler: handleGetImportPreviewPage_
  });

  registerApiRoute('importPreview', {
    requiresAuth: true,
    override: true,
    description: 'Validasi mapping, matching NIP, merging lintas sumber, & staging preview tanpa menulis master.',
    handler: handleImportPreview_
  });

  registerApiRoute('resolveImportConflicts', {
    requiresAuth: true,
    override: true,
    description: 'Menerapkan resolusi konflik per baris/per field/massal pada batch staging.',
    handler: handleResolveImportConflicts_
  });

  registerApiRoute('importCommit', {
    requiresAuth: true,
    override: true,
    description: 'Commit terkontrol batch staging (LockService, idempotency, batch write, Import Log & Audit Log).',
    handler: handleImportCommit_
  });

  registerApiRoute('cancelImportBatch', {
    requiresAuth: true,
    override: true,
    description: 'Membatalkan batch staging dan membersihkan CacheService.',
    handler: handleCancelImportBatch_
  });

  registerApiRoute('getImportHistory', {
    requiresAuth: true,
    allowedRoles: ['SUPER_ADMIN', 'ADMIN'],
    override: true,
    description: 'Riwayat Import Log terpaginasi dan terfilter.',
    handler: handleGetImportHistory_
  });

  registerApiRoute('getImportBatchDetail', {
    requiresAuth: true,
    allowedRoles: ['SUPER_ADMIN', 'ADMIN'],
    override: true,
    description: 'Detail satu entri IMPORT_LOG beserta metadata rollback/mapping.',
    handler: handleGetImportBatchDetail_
  });

  registerApiRoute('updateImportLogMetadata', {
    requiresAuth: true,
    override: true,
    description: 'Memperbarui catatan/keterangan metadata batch IMPORT_LOG dengan audit log.',
    handler: handleUpdateImportLogMetadata_
  });

  registerApiRoute('deleteImportBatchAndRollback', {
    requiresAuth: true,
    override: true,
    description: 'Menghapus entri IMPORT_LOG dan melakukan rollback penuh perubahan DB batch terkait.',
    handler: handleDeleteImportBatchAndRollback_
  });
}

/**
 * Validasi RBAC eksplisit untuk jenis proses import (pertahanan lapis kedua selain RBAC_Guard).
 * @param {Object} session
 * @param {string} processType
 */
function assertCanImportProcessType_(session, processType) {
  var proc = String(processType || '').trim().toUpperCase();
  var resource = proc === APP_PROCESS_TYPES.MUTASI
    ? RBAC_RESOURCES.IMPORT_MUTASI
    : RBAC_RESOURCES.IMPORT_PENSIUN;
  var roleCode = session && (session.roleCode || session.role)
    ? String(session.roleCode || session.role).trim().toUpperCase()
    : '';
  if (roleCode !== APP_ROLES.SUPER_ADMIN && roleCode !== APP_ROLES.ADMIN) {
    throw createApiException(
      API_ERROR_CODES.RBAC_FORBIDDEN,
      'Fitur Import & Rekonsiliasi hanya dapat diakses oleh role ADMIN dan SUPER_ADMIN.',
      'processType'
    );
  }
  var access = evaluateRoleAccess(roleCode, resource, RBAC_ACTIONS.IMPORT, {
    teamCode: session && session.teamCode ? session.teamCode : undefined
  });
  if (!access.allowed) {
    throw createApiException(
      API_ERROR_CODES.RBAC_FORBIDDEN,
      'Role ' + roleCode + ' tidak memiliki izin import untuk proses ' + proc + '.',
      'processType'
    );
  }
}

/**
 * Menyusun peta header->target efektif dari targetMappings (bila dikirim)
 * sehingga nilai statis per file tidak menimpa mapping NIP secara diam-diam.
 *
 * @param {Array<Object>} sources
 * @param {Object<string, Object<string, string>>} mappingsBySource
 * @param {?Object<string, Object<string, string>>} targetMappingsBySource
 * @param {?Object<string, Object<string, string>>} sourceDefaults
 * @return {Object<string, Object<string, string>>}
 */
function sanitizeEffectiveMappingsFromTarget_(sources, mappingsBySource, targetMappingsBySource, sourceDefaults) {
  var baseMaps = (mappingsBySource && typeof mappingsBySource === 'object') ? mappingsBySource : {};
  if (!targetMappingsBySource || typeof targetMappingsBySource !== 'object') {
    return baseMaps;
  }
  var out = {};
  var srcList = Array.isArray(sources) ? sources : [];
  for (var i = 0; i < srcList.length; i++) {
    var srcId = srcList[i].sourceId || ('SRC-' + (i + 1));
    var tMap = targetMappingsBySource[srcId];
    if (!tMap || typeof tMap !== 'object') {
      out[srcId] = (baseMaps[srcId] && typeof baseMaps[srcId] === 'object') ? baseMaps[srcId] : {};
      continue;
    }
    var srcDef = (sourceDefaults && sourceDefaults[srcId] && typeof sourceDefaults[srcId] === 'object')
      ? sourceDefaults[srcId]
      : null;
    var clean = {};
    var fieldKeys = Object.keys(tMap);
    for (var f = 0; f < fieldKeys.length; f++) {
      var fn = String(fieldKeys[f] || '').trim();
      var hdr = String(tMap[fn] || '').trim();
      if (!fn || !hdr || fn === 'nip') continue;
      if (srcDef && String(srcDef[fn] === undefined || srcDef[fn] === null ? '' : srcDef[fn]).trim() !== '') {
        continue;
      }
      clean[hdr] = fn;
    }
    var nipHdr = String(tMap.nip || '').trim();
    if (nipHdr) {
      clean[nipHdr] = 'nip';
    }
    out[srcId] = clean;
  }
  return out;
}

/**
 * Mengambil cache instance staging secara aman.
 * @return {Object}
 */
function getImportStagingCache_() {
  if (typeof CacheService === 'undefined' || !CacheService || typeof CacheService.getScriptCache !== 'function') {
    throw createApiException(
      API_ERROR_CODES.INTERNAL_ERROR,
      'Layanan CacheService staging tidak tersedia.',
      null
    );
  }
  return CacheService.getScriptCache();
}

/**
 * Menyimpan objek batch rekonsiliasi ke sheet staging sementara (_IMPORT_STAGING_CHUNKS)
 * melalui DB_Repository.gs tanpa batas 1.6 MB CacheService.
 * @param {string} importId
 * @param {Object} batchObj
 */
function saveImportStaging_(importId, batchObj) {
  var items = Array.isArray(batchObj.items) ? batchObj.items : [];
  var metaCopy = {};
  var keys = Object.keys(batchObj);
  for (var i = 0; i < keys.length; i++) {
    if (keys[i] !== 'items') {
      metaCopy[keys[i]] = batchObj[keys[i]];
    }
  }
  var records = [
    { recordKind: 'PREVIEW_META', sourceId: '', chunkIndex: 0, payloadJson: JSON.stringify(metaCopy) }
  ];
  // Bagi item ke chunk JSON ~40 KB per baris agar efisien untuk 12.000-25.000+ baris.
  var batchChunk = [];
  var chunkSize = 0;
  var chunkIdx = 0;
  for (var j = 0; j < items.length; j++) {
    var itJson = JSON.stringify(items[j]);
    if (batchChunk.length > 0 && (chunkSize + itJson.length > 40000)) {
      records.push({ recordKind: 'PREVIEW_ITEMS', sourceId: '', chunkIndex: chunkIdx, payloadJson: '[' + batchChunk.join(',') + ']' });
      chunkIdx += 1;
      batchChunk = [];
      chunkSize = 0;
    }
    batchChunk.push(itJson);
    chunkSize += itJson.length + 1;
  }
  if (batchChunk.length > 0) {
    records.push({ recordKind: 'PREVIEW_ITEMS', sourceId: '', chunkIndex: chunkIdx, payloadJson: '[' + batchChunk.join(',') + ']' });
  }
  dbReplaceStagingRecords(importId, null, records);
}

/**
 * Membaca objek batch rekonsiliasi lengkap dari sheet staging sementara (_IMPORT_STAGING_CHUNKS).
 * @param {string} importId
 * @return {?Object}
 */
function loadImportStaging_(importId) {
  var metaRows = dbReadStagingRecords(importId, 'PREVIEW_META');
  if (!metaRows || metaRows.length === 0) {
    return null;
  }
  var batchObj;
  try {
    batchObj = JSON.parse(metaRows[0].payloadJson);
  } catch (e) {
    return null;
  }
  var itemRows = dbReadStagingRecords(importId, 'PREVIEW_ITEMS');
  var allItems = [];
  for (var i = 0; i < itemRows.length; i++) {
    try {
      var parsed = JSON.parse(itemRows[i].payloadJson);
      if (Array.isArray(parsed)) {
        for (var k = 0; k < parsed.length; k++) {
          allItems.push(parsed[k]);
        }
      }
    } catch (itemErr) {
      return null;
    }
  }
  batchObj.items = allItems;
  return batchObj;
}

/**
 * Membersihkan seluruh baris staging sementara untuk satu importId.
 * @param {string} importId
 */
function clearImportStaging_(importId) {
  try {
    dbClearStagingBatch(importId);
  } catch (err) {
    // Cleanup bersifat best-effort agar tidak menutupi hasil utama.
  }
}

/**
 * Menyusun respons preview terpaginasi agar payload RPC selalu kecil (< 200 KB).
 */
function buildPaginatedPreviewResponse_(reconciled, page, pageSize, search, statusFilter) {
  var allItems = Array.isArray(reconciled.items) ? reconciled.items : [];
  var q = String(search || '').trim().toLowerCase();
  var st = String(statusFilter || '').trim().toUpperCase();

  var filtered = [];
  for (var i = 0; i < allItems.length; i++) {
    var it = allItems[i];
    if (st && String(it.status || '').toUpperCase() !== st) continue;
    if (q) {
      var nipMatch = String(it.nip || '').toLowerCase().indexOf(q) !== -1;
      var namaMatch = String(it.nama || '').toLowerCase().indexOf(q) !== -1;
      if (!nipMatch && !namaMatch) continue;
    }
    filtered.push(it);
  }

  var safePageSize = Math.min(Math.max(1, Math.floor(Number(pageSize) || IMPORT_PREVIEW_DEFAULT_PAGE_SIZE_)), 100);
  var totalItems = filtered.length;
  var totalPages = Math.max(1, Math.ceil(totalItems / safePageSize));
  var safePage = Math.min(Math.max(1, Math.floor(Number(page) || 1)), totalPages);
  var startIdx = (safePage - 1) * safePageSize;
  var pageSlice = filtered.slice(startIdx, startIdx + safePageSize);

  return {
    importId: reconciled.importId,
    processType: reconciled.processType,
    targetSheet: reconciled.targetSheet,
    openDecision: reconciled.openDecision,
    importMode: reconciled.importMode || 'UPSERT',
    syncExistingOnly: reconciled.syncExistingOnly === true,
    selectedFields: Array.isArray(reconciled.selectedFields) ? reconciled.selectedFields : null,
    useMasterPegawaiLookup: reconciled.useMasterPegawaiLookup === true,
    sourceDefaults: reconciled.sourceDefaults || {},
    ignoreErrorsMode: reconciled.ignoreErrorsMode === true,
    summary: reconciled.summary,
    canCommit: reconciled.canCommit,
    sourceMeta: reconciled.sourceMeta || [],
    mappingWarnings: reconciled.mappingWarnings || [],
    createdBy: reconciled.createdBy || '',
    createdAt: reconciled.createdAt || '',
    conflictsCount: Array.isArray(reconciled.conflicts) ? reconciled.conflicts.length : 0,
    duplicatesCount: Array.isArray(reconciled.duplicates) ? reconciled.duplicates.length : 0,
    errorsCount: Array.isArray(reconciled.errors) ? reconciled.errors.length : 0,
    items: pageSlice,
    pagination: {
      page: safePage,
      pageSize: safePageSize,
      totalItems: totalItems,
      totalPages: totalPages
    }
  };
}

/**
 * Handler: importInitBatch — memulai sesi chunked staging untuk file besar (>12.000 baris).
 */
function handleImportInitBatch_(context) {
  var payload = (context && context.payload) || {};
  var entity = getImportTargetEntity(payload.processType || payload.process_type);
  assertCanImportProcessType_(context.session, entity.processType);

  var sourcesMeta = Array.isArray(payload.sourcesMeta) ? payload.sourcesMeta : [];
  if (sourcesMeta.length === 0) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Minimal satu metadata sumber Excel wajib disediakan.', 'sourcesMeta');
  }
  if (sourcesMeta.length > IMPORT_PARSER_LIMITS.MAX_FILES_PER_BATCH) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Maksimum ' + IMPORT_PARSER_LIMITS.MAX_FILES_PER_BATCH + ' file sumber per batch import.',
      'sourcesMeta'
    );
  }

  var importMode = 'UPSERT';
  var syncExistingOnly = payload.syncExistingOnly === true;
  var selectedFields = Array.isArray(payload.selectedFields) && payload.selectedFields.length > 0
    ? payload.selectedFields.map(function (f) { return String(f || '').trim(); }).filter(Boolean)
    : null;
  var fieldSourcePrefs = (payload.fieldSourcePrefs && typeof payload.fieldSourcePrefs === 'object')
    ? payload.fieldSourcePrefs
    : null;
  var useMasterPegawaiLookup = entity.processType !== 'PEGAWAI'
    ? (payload.useMasterPegawaiLookup !== undefined ? Boolean(payload.useMasterPegawaiLookup) : !syncExistingOnly)
    : false;
  var masterPegawaiLookupFields = Array.isArray(payload.masterPegawaiLookupFields)
    ? payload.masterPegawaiLookupFields.map(function (f) { return String(f || '').trim(); }).filter(Boolean)
    : null;
  var sourceDefaultsInit = (payload.sourceDefaults && typeof payload.sourceDefaults === 'object')
    ? payload.sourceDefaults
    : {};

  var normalizedMeta = [];
  var totalExpectedRows = 0;
  for (var i = 0; i < sourcesMeta.length; i++) {
    var sm = sourcesMeta[i] || {};
    var srcId = String(sm.sourceId || ('SRC-' + (i + 1))).trim();
    var rowCount = Math.max(0, Math.floor(Number(sm.totalDataRows || sm.rowCount || 0)));
    if (rowCount > IMPORT_PARSER_LIMITS.MAX_ROWS_PER_SOURCE) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Jumlah baris pada "' + String(sm.fileName || srcId) + '" (' + rowCount + ') melebihi batas maksimum ' + IMPORT_PARSER_LIMITS.MAX_ROWS_PER_SOURCE + ' baris.',
        'sourcesMeta'
      );
    }
    var rawSrcMode = String(sm.sourceMode || 'PRIMARY').trim().toUpperCase();
    var normSrcMode = (rawSrcMode === 'ENRICHMENT' || rawSrcMode === 'PENDUKUNG') ? 'ENRICHMENT' : 'PRIMARY';
    var prioOrder = Math.max(1, Math.floor(Number(sm.priorityOrder)) || (i + 1));
    totalExpectedRows += rowCount;
    normalizedMeta.push({
      sourceId: srcId,
      sourceRole: String(sm.sourceRole || 'CUSTOM').trim().toUpperCase(),
      sourceMode: normSrcMode,
      priorityOrder: prioOrder,
      fileName: String(sm.fileName || ('Sumber_' + (i + 1) + '.xlsx')).trim(),
      sheetName: String(sm.sheetName || 'Sheet1').trim(),
      headerRow: Math.max(1, Math.min(IMPORT_PARSER_LIMITS.MAX_HEADER_ROW, Math.floor(Number(sm.headerRow) || 1))),
      headers: Array.isArray(sm.headers) ? sm.headers.map(function (h) { return String(h || ''); }) : [],
      rowCount: rowCount,
      emptyRowsSkipped: Math.max(0, Math.floor(Number(sm.emptyRowsSkipped) || 0)),
      formulaErrorCount: Math.max(0, Math.floor(Number(sm.formulaErrorCount) || 0)),
      staticDefaults: (sourceDefaultsInit[srcId] && typeof sourceDefaultsInit[srcId] === 'object') ? sourceDefaultsInit[srcId] : null
    });
  }

  if (totalExpectedRows > IMPORT_PARSER_LIMITS.MAX_TOTAL_ROWS) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Total baris gabungan (' + totalExpectedRows + ') melebihi batas maksimum ' + IMPORT_PARSER_LIMITS.MAX_TOTAL_ROWS + ' baris per batch.',
      'sourcesMeta'
    );
  }

  var mappingsBySource = (payload.mappings && typeof payload.mappings === 'object') ? payload.mappings : {};
  var targetMappingsBySource = (payload.targetMappings && typeof payload.targetMappings === 'object') ? payload.targetMappings : null;
  var mapValidation = validateImportMappings(entity.processType, normalizedMeta, mappingsBySource, {
    importMode: importMode,
    syncExistingOnly: syncExistingOnly,
    selectedFields: selectedFields,
    fieldSourcePrefs: fieldSourcePrefs,
    useMasterPegawaiLookup: useMasterPegawaiLookup,
    masterPegawaiLookupFields: masterPegawaiLookupFields,
    sourceDefaults: sourceDefaultsInit,
    targetMappings: targetMappingsBySource,
    allowReviewFallback: payload.allowReviewFallback !== false
  });
  if (!mapValidation.valid) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      mapValidation.errors[0].message,
      mapValidation.errors[0].field || 'mappings',
      mapValidation.errors
    );
  }
  var effectiveMappings = sanitizeEffectiveMappingsFromTarget_(
    normalizedMeta,
    mappingsBySource,
    targetMappingsBySource,
    sourceDefaultsInit
  );

  var actor = (context.session && context.session.username) || 'SYSTEM';
  var ts = getWibTimestamp();
  var logInserted = dbInsertRowLocked(APP_SHEET_NAMES.IMPORT_LOG, {
    period_id: context.periodId || '',
    process_type: entity.processType,
    source_files_json: JSON.stringify(normalizedMeta),
    total_rows: totalExpectedRows,
    valid_rows: 0,
    review_rows: 0,
    duplicate_rows: 0,
    error_rows: 0,
    inserted_count: 0,
    updated_count: 0,
    skipped_count: 0,
    status: IMPORT_LOG_STATUSES.STAGING,
    imported_by: actor,
    imported_at: ts,
    summary_notes: 'Staging chunked dimulai (' + normalizedMeta.length + ' sumber, ~' + totalExpectedRows + ' baris).'
  }, { entityType: DB_ENTITY_TYPES.IMPORT_LOG });

  var importId = logInserted.record.import_id;
  dbReplaceStagingRecords(importId, null, [{
    recordKind: 'META',
    sourceId: '',
    chunkIndex: 0,
    payloadJson: JSON.stringify({
      importId: importId,
      processType: entity.processType,
      importMode: importMode,
      syncExistingOnly: syncExistingOnly,
      selectedFields: selectedFields,
      fieldSourcePrefs: fieldSourcePrefs,
      useMasterPegawaiLookup: useMasterPegawaiLookup,
      masterPegawaiLookupFields: masterPegawaiLookupFields,
      sourceDefaults: sourceDefaultsInit,
      sourcesMeta: normalizedMeta,
      mappings: effectiveMappings,
      targetMappings: targetMappingsBySource,
      mappingWarnings: mapValidation.warnings,
      createdBy: actor,
      createdAt: ts
    })
  }]);

  return createApiSuccessResponse({
    importId: importId,
    processType: entity.processType,
    targetSheet: entity.targetSheet,
    status: IMPORT_LOG_STATUSES.STAGING,
    recommendedChunkRows: IMPORT_PARSER_LIMITS.UPLOAD_CHUNK_ROWS,
    maxChunkRows: IMPORT_PARSER_LIMITS.MAX_CHUNK_ROWS,
    mappingWarnings: mapValidation.warnings
  }, 'Batch staging import siap menerima chunk data.', null, context.requestId);
}

/**
 * Handler: importUploadChunk — menyimpan satu chunk baris (<= 1.000 baris) ke _IMPORT_STAGING_CHUNKS.
 */
function handleImportUploadChunk_(context) {
  var payload = (context && context.payload) || {};
  var importId = String(payload.importId || payload.import_id || '').trim();
  if (!importId) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'importId wajib diisi.', 'importId');
  }

  var logRow = dbFindById(APP_SHEET_NAMES.IMPORT_LOG, importId, { useCache: false });
  if (!logRow) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Batch import tidak ditemukan: ' + importId, 'importId');
  }
  assertCanImportProcessType_(context.session, logRow.process_type);
  if (String(logRow.status || '').toUpperCase() !== IMPORT_LOG_STATUSES.STAGING) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Batch import ' + importId + ' berstatus ' + logRow.status + ' dan tidak menerima chunk baru.',
      'importId'
    );
  }

  var sourceId = String(payload.sourceId || '').trim();
  if (!sourceId) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'sourceId wajib diisi.', 'sourceId');
  }
  var chunkIndex = Math.floor(Number(payload.chunkIndex));
  if (!isFinite(chunkIndex) || chunkIndex < 0) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'chunkIndex harus bilangan bulat >= 0.', 'chunkIndex');
  }
  var rawRows = Array.isArray(payload.rows) ? payload.rows : [];
  if (rawRows.length > IMPORT_PARSER_LIMITS.MAX_CHUNK_ROWS) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Jumlah baris dalam satu chunk (' + rawRows.length + ') melebihi batas maksimum ' + IMPORT_PARSER_LIMITS.MAX_CHUNK_ROWS + ' baris.',
      'rows'
    );
  }

  var compactRows = [];
  for (var i = 0; i < rawRows.length; i++) {
    var ri = rawRows[i];
    if (!ri || typeof ri !== 'object') continue;
    var vals = (ri.values && typeof ri.values === 'object') ? ri.values : ri;
    var cleanVals = {};
    var vKeys = Object.keys(vals);
    var hasAny = false;
    var rowFormulaErrors = [];
    for (var k = 0; k < vKeys.length; k++) {
      var col = vKeys[k];
      var str = (vals[col] === undefined || vals[col] === null) ? '' : String(vals[col]);
      if (str.trim() !== '') hasAny = true;
      if (IMPORT_FORMULA_ERROR_TOKENS.indexOf(str.trim().toUpperCase()) !== -1) {
        rowFormulaErrors.push({ column: col, token: str.trim().toUpperCase() });
      }
      cleanVals[col] = str;
    }
    if (!hasAny) continue;
    compactRows.push({
      excelRowNumber: Math.floor(Number(ri.excelRowNumber)) || (chunkIndex * IMPORT_PARSER_LIMITS.UPLOAD_CHUNK_ROWS + i + 2),
      values: cleanVals,
      formulaErrors: rowFormulaErrors
    });
  }

  dbAppendStagingRecords(importId, [{
    recordKind: 'CHUNK',
    sourceId: sourceId,
    chunkIndex: chunkIndex,
    payloadJson: JSON.stringify(compactRows)
  }]);

  return createApiSuccessResponse({
    importId: importId,
    sourceId: sourceId,
    chunkIndex: chunkIndex,
    totalChunks: Number(payload.totalChunks) || 1,
    chunkRows: compactRows.length,
    status: IMPORT_LOG_STATUSES.STAGING
  }, 'Chunk ' + (chunkIndex + 1) + ' tersimpan di staging.', null, context.requestId);
}

/**
 * Handler: importFinalizePreview — menyusun ulang chunk staging, menjalankan rekonsiliasi & enrichment,
 * menyimpan hasil terkompresi di _IMPORT_STAGING_CHUNKS, dan mengembalikan halaman preview pertama.
 */
function handleImportFinalizePreview_(context) {
  var payload = (context && context.payload) || {};
  var importId = String(payload.importId || payload.import_id || '').trim();
  if (!importId) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'importId wajib diisi.', 'importId');
  }

  var logRow = dbFindById(APP_SHEET_NAMES.IMPORT_LOG, importId, { useCache: false });
  if (!logRow) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Batch import tidak ditemukan: ' + importId, 'importId');
  }
  assertCanImportProcessType_(context.session, logRow.process_type);

  var currentStatus = String(logRow.status || '').toUpperCase();
  if (currentStatus === IMPORT_LOG_STATUSES.PREVIEWED) {
    var existingPreview = loadImportStaging_(importId);
    if (existingPreview) {
      var pagedExisting = buildPaginatedPreviewResponse_(
        existingPreview,
        payload.page || 1,
        payload.pageSize || IMPORT_PREVIEW_DEFAULT_PAGE_SIZE_,
        payload.search,
        payload.statusFilter
      );
      return createApiSuccessResponse(pagedExisting, 'Preview rekonsiliasi berhasil dimuat.', null, context.requestId);
    }
  }
  if (currentStatus !== IMPORT_LOG_STATUSES.STAGING) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Batch import ' + importId + ' berstatus ' + currentStatus + ' dan tidak dapat di-finalize.',
      'importId'
    );
  }

  var metaRows = dbReadStagingRecords(importId, 'META');
  if (!metaRows.length) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Metadata staging tidak ditemukan untuk batch ' + importId + '.', 'importId');
  }
  var batchMeta = JSON.parse(metaRows[0].payloadJson);
  var chunkRows = dbReadStagingRecords(importId, 'CHUNK');
  var rowsBySource = {};
  for (var c = 0; c < chunkRows.length; c++) {
    var cr = chunkRows[c];
    if (!rowsBySource[cr.sourceId]) rowsBySource[cr.sourceId] = [];
    var parsedChunk = JSON.parse(cr.payloadJson || '[]');
    if (Array.isArray(parsedChunk)) {
      for (var r = 0; r < parsedChunk.length; r++) {
        rowsBySource[cr.sourceId].push(parsedChunk[r]);
      }
    }
  }

  var normalizedSources = [];
  var totalRowsActual = 0;
  for (var s = 0; s < batchMeta.sourcesMeta.length; s++) {
    var sm = batchMeta.sourcesMeta[s];
    var srcRows = rowsBySource[sm.sourceId] || [];
    totalRowsActual += srcRows.length;
    if (srcRows.length > IMPORT_PARSER_LIMITS.MAX_ROWS_PER_SOURCE) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Total chunk pada "' + sm.fileName + '" (' + srcRows.length + ') melebihi batas ' + IMPORT_PARSER_LIMITS.MAX_ROWS_PER_SOURCE + ' baris.',
        'sources'
      );
    }
    normalizedSources.push({
      sourceId: sm.sourceId,
      sourceRole: sm.sourceRole,
      sourceMode: sm.sourceMode || 'PRIMARY',
      priorityOrder: sm.priorityOrder || (s + 1),
      mappedOnly: true,
      fileName: sm.fileName,
      sheetName: sm.sheetName,
      headerRow: sm.headerRow,
      headers: sm.headers,
      totalDataRows: srcRows.length,
      emptyRowsSkipped: sm.emptyRowsSkipped || 0,
      formulaErrorCount: sm.formulaErrorCount || 0,
      rows: srcRows
    });
  }

  if (totalRowsActual > IMPORT_PARSER_LIMITS.MAX_TOTAL_ROWS) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Total baris gabungan (' + totalRowsActual + ') melebihi batas maksimum ' + IMPORT_PARSER_LIMITS.MAX_TOTAL_ROWS + ' baris.',
      'sources'
    );
  }

  var reconciled = reconcileImportSources(batchMeta.processType, normalizedSources, batchMeta.mappings, {
    importMode: batchMeta.importMode || 'UPSERT',
    syncExistingOnly: batchMeta.syncExistingOnly === true,
    selectedFields: batchMeta.selectedFields || null,
    fieldSourcePrefs: batchMeta.fieldSourcePrefs || null,
    useMasterPegawaiLookup: batchMeta.useMasterPegawaiLookup,
    masterPegawaiLookupFields: batchMeta.masterPegawaiLookupFields || null,
    sourceDefaults: batchMeta.sourceDefaults || {},
    fallbackPeriodId: context.periodId || ''
  });
  reconciled.importId = importId;
  reconciled.sourceMeta = batchMeta.sourcesMeta;
  reconciled.mappings = batchMeta.mappings || {};
  reconciled.mappingWarnings = batchMeta.mappingWarnings || [];
  reconciled.createdBy = batchMeta.createdBy || '';
  reconciled.createdAt = batchMeta.createdAt || '';

  // Ganti seluruh chunk mentah dengan state preview ter-rekonsiliasi agar sheet staging ringkas.
  saveImportStaging_(importId, reconciled);

  var primaryPeriodId = detectPrimaryPeriodFromItems_(reconciled.items) || (context.periodId || '');
  withDbScriptLock(function () {
    dbUpdateRow(APP_SHEET_NAMES.IMPORT_LOG, importId, {
      period_id: primaryPeriodId,
      total_rows: reconciled.summary.totalRows,
      valid_rows: reconciled.summary.validCount,
      review_rows: reconciled.summary.reviewCount,
      duplicate_rows: reconciled.summary.duplicateInFileCount + reconciled.summary.duplicateCrossSourceCount,
      error_rows: reconciled.summary.invalidCount,
      skipped_count: reconciled.summary.skippedCount,
      status: IMPORT_LOG_STATUSES.PREVIEWED,
      summary_notes: 'Preview selesai. Total=' + reconciled.summary.totalRows
        + ', Enriched=' + (reconciled.summary.enrichedCount || 0)
        + ', DbPegawaiEnriched=' + (reconciled.summary.dbPegawaiEnrichedCount || 0)
        + ', OrphanSkip=' + (reconciled.summary.enrichmentOrphanSkippedCount || 0)
    });
  });

  var paged = buildPaginatedPreviewResponse_(
    reconciled,
    payload.page || 1,
    payload.pageSize || IMPORT_PREVIEW_DEFAULT_PAGE_SIZE_,
    payload.search,
    payload.statusFilter
  );
  return createApiSuccessResponse(paged, 'Preview rekonsiliasi selesai. Database master belum diubah.', null, context.requestId);
}

/**
 * Handler: getImportPreviewPage — paginasi & filter server-side untuk preview skala besar.
 */
function handleGetImportPreviewPage_(context) {
  var payload = (context && context.payload) || {};
  var importId = String(payload.importId || payload.import_id || '').trim();
  if (!importId) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'importId wajib diisi.', 'importId');
  }
  var logRow = dbFindById(APP_SHEET_NAMES.IMPORT_LOG, importId, { useCache: false });
  if (!logRow) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Batch import tidak ditemukan: ' + importId, 'importId');
  }
  assertCanImportProcessType_(context.session, logRow.process_type);

  var staged = loadImportStaging_(importId);
  if (!staged) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Data preview staging tidak ditemukan atau sudah dibersihkan.', 'importId');
  }
  var paged = buildPaginatedPreviewResponse_(
    staged,
    payload.page || 1,
    payload.pageSize || IMPORT_PREVIEW_DEFAULT_PAGE_SIZE_,
    payload.search,
    payload.statusFilter
  );
  return createApiSuccessResponse(paged, 'Halaman preview berhasil diambil.', null, context.requestId);
}

/**
 * Handler: parseImportFile (server-side fallback parsing .xlsx base64)
 */
function handleParseImportFile_(context) {
  var payload = (context && context.payload) || {};
  var proc = String(payload.processType || payload.process_type || 'MUTASI').trim().toUpperCase();
  assertCanImportProcessType_(context.session, proc);

  var parsed = parseXlsxBase64Workbook(payload.fileName, payload.base64Content, {
    sheetName: payload.sheetName,
    headerRow: payload.headerRow,
    includeAllRows: payload.includeAllRows !== false
  });
  var suggested = suggestColumnMapping(parsed.headers, proc, payload.sourceRole);
  parsed.suggestedMappings = suggested.mappings;
  parsed.unmappedHeaders = suggested.unmappedHeaders;

  return createApiSuccessResponse(parsed, 'File Excel berhasil diparse tanpa mengubah database.', null, context.requestId);
}

/**
 * Handler: listImportMappingPresets
 */
function handleListImportMappingPresets_(context) {
  var payload = (context && context.payload) || {};
  var processType = payload.processType || payload.process_type || '';
  var presets = listImportMappingPresets(processType);
  var targetEntities = (typeof getDynamicImportTargetEntities === 'function')
    ? getDynamicImportTargetEntities()
    : IMPORT_TARGET_ENTITIES;
  return createApiSuccessResponse(
    {
      presets: presets,
      targetEntities: targetEntities,
      sourceRoles: IMPORT_SOURCE_ROLES,
      importModes: (typeof IMPORT_MODES !== 'undefined') ? IMPORT_MODES : { UPSERT: 'UPSERT' },
      sourceModes: [
        { value: 'PRIMARY', label: 'PRIMARY (File Dasar)' },
        { value: 'ENRICHMENT', label: 'PENDUKUNG (Lookup / Enrichment)' }
      ],
      dbPegawaiSourceId: (typeof IMPORT_DB_PEGAWAI_SOURCE_ID !== 'undefined') ? IMPORT_DB_PEGAWAI_SOURCE_ID : '__DB_MASTER_PEGAWAI__',
      masterPegawaiLookupMap: (typeof IMPORT_MASTER_PEGAWAI_LOOKUP_MAP !== 'undefined') ? IMPORT_MASTER_PEGAWAI_LOOKUP_MAP : {},
      staticDefaultFields: (typeof IMPORT_STATIC_DEFAULT_FIELDS !== 'undefined') ? IMPORT_STATIC_DEFAULT_FIELDS : {},
      open04Priority: IMPORT_OPEN04_PRIORITY
    },
    'Daftar preset mapping berhasil diambil.',
    null,
    context.requestId
  );
}

/**
 * Handler: saveImportMappingPreset
 */
function handleSaveImportMappingPreset_(context) {
  var payload = (context && context.payload) || {};
  var proc = String(payload.processType || payload.process_type || '').trim().toUpperCase();
  assertCanImportProcessType_(context.session, proc);
  var saved = saveImportMappingPreset(payload, context.session);
  return createApiSuccessResponse({ preset: saved }, 'Preset mapping berhasil disimpan.', null, context.requestId);
}

/**
 * Handler: deleteImportMappingPreset
 */
function handleDeleteImportMappingPreset_(context) {
  var payload = (context && context.payload) || {};
  var result = deleteImportMappingPreset(payload.presetId, context.session);
  return createApiSuccessResponse(result, 'Preset mapping berhasil dihapus.', null, context.requestId);
}

/**
 * Handler: importPreview
 */
function handleImportPreview_(context) {
  var payload = (context && context.payload) || {};
  var entity = getImportTargetEntity(payload.processType || payload.process_type);
  assertCanImportProcessType_(context.session, entity.processType);

  var rawSources = Array.isArray(payload.sources) ? payload.sources : [];
  if (rawSources.length === 0) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Minimal satu file sumber Excel wajib disediakan.', 'sources');
  }
  if (rawSources.length > IMPORT_PARSER_LIMITS.MAX_FILES_PER_BATCH) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Maksimum ' + IMPORT_PARSER_LIMITS.MAX_FILES_PER_BATCH + ' file sumber per batch import.',
      'sources'
    );
  }

  var normalizedSources = [];
  var totalInputRows = 0;
  for (var i = 0; i < rawSources.length; i++) {
    var src = rawSources[i];
    if (src && src.base64Content && !Array.isArray(src.rows)) {
      var parsedServer = parseXlsxBase64Workbook(src.fileName, src.base64Content, {
        sheetName: src.sheetName,
        headerRow: src.headerRow,
        includeAllRows: true
      });
      parsedServer.sourceId = src.sourceId || ('SRC-' + (i + 1));
      parsedServer.sourceRole = String(src.sourceRole || 'CUSTOM').toUpperCase();
      parsedServer.sheetName = parsedServer.selectedSheet;
      normalizedSources.push(parsedServer);
    } else {
      normalizedSources.push(normalizeClientParsedSource(src, i));
    }
    totalInputRows += normalizedSources[i].totalDataRows;
  }

  if (totalInputRows > IMPORT_PARSER_LIMITS.MAX_TOTAL_ROWS) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Total baris gabungan (' + totalInputRows + ') melebihi batas maksimum ' + IMPORT_PARSER_LIMITS.MAX_TOTAL_ROWS + ' baris per batch.',
      'sources'
    );
  }

  // Mapping eksplisit atau auto-suggest fallback bila flag autoSuggest: true.
  var importMode = 'UPSERT';
  var syncExistingOnly = payload.syncExistingOnly === true;
  var selectedFields = Array.isArray(payload.selectedFields) && payload.selectedFields.length > 0
    ? payload.selectedFields.map(function (f) { return String(f || '').trim(); }).filter(Boolean)
    : null;
  var fieldSourcePrefs = (payload.fieldSourcePrefs && typeof payload.fieldSourcePrefs === 'object')
    ? payload.fieldSourcePrefs
    : null;
  var useMasterPegawaiLookup = entity.processType !== 'PEGAWAI'
    ? (payload.useMasterPegawaiLookup !== undefined ? Boolean(payload.useMasterPegawaiLookup) : !syncExistingOnly)
    : false;
  var masterPegawaiLookupFields = Array.isArray(payload.masterPegawaiLookupFields)
    ? payload.masterPegawaiLookupFields.map(function (f) { return String(f || '').trim(); }).filter(Boolean)
    : null;
  var sourceDefaultsPrev = (payload.sourceDefaults && typeof payload.sourceDefaults === 'object')
    ? payload.sourceDefaults
    : {};

  var mappingsBySource = (payload.mappings && typeof payload.mappings === 'object') ? payload.mappings : {};
  var targetMappingsBySource = (payload.targetMappings && typeof payload.targetMappings === 'object') ? payload.targetMappings : null;
  var mapValidation = validateImportMappings(entity.processType, normalizedSources, mappingsBySource, {
    importMode: importMode,
    syncExistingOnly: syncExistingOnly,
    selectedFields: selectedFields,
    fieldSourcePrefs: fieldSourcePrefs,
    useMasterPegawaiLookup: useMasterPegawaiLookup,
    masterPegawaiLookupFields: masterPegawaiLookupFields,
    sourceDefaults: sourceDefaultsPrev,
    targetMappings: targetMappingsBySource,
    allowReviewFallback: payload.allowReviewFallback !== false
  });
  if (!mapValidation.valid) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      mapValidation.errors[0].message,
      mapValidation.errors[0].field || 'mappings',
      mapValidation.errors
    );
  }
  var effectiveMappingsPrev = sanitizeEffectiveMappingsFromTarget_(
    normalizedSources,
    mappingsBySource,
    targetMappingsBySource,
    sourceDefaultsPrev
  );

  var reconciled = reconcileImportSources(entity.processType, normalizedSources, effectiveMappingsPrev, {
    importMode: importMode,
    syncExistingOnly: syncExistingOnly,
    selectedFields: selectedFields,
    fieldSourcePrefs: fieldSourcePrefs,
    useMasterPegawaiLookup: useMasterPegawaiLookup,
    masterPegawaiLookupFields: masterPegawaiLookupFields,
    sourceDefaults: sourceDefaultsPrev,
    fallbackPeriodId: context.periodId || ''
  });
  var actor = (context.session && context.session.username) || 'SYSTEM';
  var ts = getWibTimestamp();
  var sourceMeta = normalizedSources.map(function (s, idx) {
    return {
      sourceId: s.sourceId,
      sourceRole: s.sourceRole,
      sourceMode: s.sourceMode || 'PRIMARY',
      priorityOrder: s.priorityOrder || (idx + 1),
      fileName: s.fileName,
      sheetName: s.sheetName,
      headerRow: s.headerRow,
      rowCount: s.totalDataRows,
      emptyRowsSkipped: s.emptyRowsSkipped || 0,
      formulaErrorCount: s.formulaErrorCount || 0,
      staticDefaults: (sourceDefaultsPrev[s.sourceId] && typeof sourceDefaultsPrev[s.sourceId] === 'object') ? sourceDefaultsPrev[s.sourceId] : null
    };
  });

  // Catat entri IMPORT_LOG awal (PREVIEWED) — tanpa PII baris pegawai.
  var primaryPeriodId = detectPrimaryPeriodFromItems_(reconciled.items) || (context.periodId || '');
  var logInserted = dbInsertRowLocked(APP_SHEET_NAMES.IMPORT_LOG, {
    period_id: primaryPeriodId,
    process_type: entity.processType,
    source_files_json: JSON.stringify(sourceMeta),
    total_rows: reconciled.summary.totalRows,
    valid_rows: reconciled.summary.validCount,
    review_rows: reconciled.summary.reviewCount,
    duplicate_rows: reconciled.summary.duplicateInFileCount + reconciled.summary.duplicateCrossSourceCount,
    error_rows: reconciled.summary.invalidCount,
    inserted_count: 0,
    updated_count: 0,
    skipped_count: reconciled.summary.skippedCount,
    status: IMPORT_LOG_STATUSES.PREVIEWED,
    imported_by: actor,
    imported_at: ts,
    summary_notes: 'Preview dibuat; menunggu tinjauan & konfirmasi commit.'
  }, { entityType: DB_ENTITY_TYPES.IMPORT_LOG });

  var importId = logInserted.record.import_id;
  reconciled.importId = importId;
  reconciled.sourceMeta = sourceMeta;
  reconciled.mappings = mappingsBySource;
  reconciled.mappingWarnings = mapValidation.warnings;
  reconciled.createdBy = actor;
  reconciled.createdAt = ts;

  saveImportStaging_(importId, reconciled);

  return createApiSuccessResponse(reconciled, 'Preview rekonsiliasi berhasil dibuat. Database master belum diubah.', null, context.requestId);
}

/**
 * Handler: resolveImportConflicts
 */
function handleResolveImportConflicts_(context) {
  var payload = (context && context.payload) || {};
  var importId = String(payload.importId || payload.import_id || '').trim();
  if (!importId) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'importId wajib diisi.', 'importId');
  }

  var logRow = dbFindById(APP_SHEET_NAMES.IMPORT_LOG, importId, { useCache: false });
  if (!logRow) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Batch import tidak ditemukan: ' + importId, 'importId');
  }
  assertCanImportProcessType_(context.session, logRow.process_type);

  if (String(logRow.status || '').toUpperCase() !== IMPORT_LOG_STATUSES.PREVIEWED) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Batch import ' + importId + ' berstatus ' + logRow.status + ' dan tidak dapat diubah lagi.',
      'importId'
    );
  }

  var staged = loadImportStaging_(importId);
  if (!staged) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Data staging untuk batch ' + importId + ' sudah kedaluwarsa. Silakan ulangi upload & preview.',
      'importId'
    );
  }

  var updated = applyConflictResolutions(staged, payload.resolutions, payload.bulkAction);
  saveImportStaging_(importId, updated);

  if (payload.paginate === true || (Array.isArray(updated.items) && updated.items.length > 100)) {
    var pagedUpdated = buildPaginatedPreviewResponse_(
      updated,
      payload.page || 1,
      payload.pageSize || IMPORT_PREVIEW_DEFAULT_PAGE_SIZE_,
      payload.search,
      payload.statusFilter
    );
    return createApiSuccessResponse(pagedUpdated, 'Resolusi konflik berhasil diterapkan.', null, context.requestId);
  }

  return createApiSuccessResponse(updated, 'Resolusi konflik berhasil diterapkan.', null, context.requestId);
}

/**
 * Handler: cancelImportBatch
 */
function handleCancelImportBatch_(context) {
  var payload = (context && context.payload) || {};
  var importId = String(payload.importId || payload.import_id || '').trim();
  if (!importId) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'importId wajib diisi.', 'importId');
  }

  var logRow = dbFindById(APP_SHEET_NAMES.IMPORT_LOG, importId, { useCache: false });
  if (!logRow) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Batch import tidak ditemukan: ' + importId, 'importId');
  }
  assertCanImportProcessType_(context.session, logRow.process_type);

  var currentStatus = String(logRow.status || '').toUpperCase();
  if (currentStatus === IMPORT_LOG_STATUSES.COMMITTED || currentStatus === IMPORT_LOG_STATUSES.PARTIAL) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Batch import ' + importId + ' sudah di-commit dan tidak dapat dibatalkan.',
      'importId'
    );
  }

  var actor = (context.session && context.session.username) || 'SYSTEM';
  var ts = getWibTimestamp();
  withDbScriptLock(function () {
    dbUpdateRow(APP_SHEET_NAMES.IMPORT_LOG, importId, {
      status: IMPORT_LOG_STATUSES.CANCELLED,
      summary_notes: 'Dibatalkan oleh ' + actor + ' pada ' + ts
    });
  });
  clearImportStaging_(importId);

  return createApiSuccessResponse({ importId: importId, status: IMPORT_LOG_STATUSES.CANCELLED }, 'Batch import dibatalkan dan staging dibersihkan.', null, context.requestId);
}

/**
 * Handler: importCommit (LockService, idempotency, re-validasi live DB, batch INSERT/UPDATE, Log & Audit)
 */
function handleImportCommit_(context) {
  var payload = (context && context.payload) || {};
  var importId = String(payload.importId || payload.import_id || '').trim();
  if (!importId) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'importId wajib diisi.', 'importId');
  }

  var strictMode = payload.strictMode === true;
  var autoCreateMissingPegawai = payload.autoCreateMissingPegawai === true;
  var confirmNotes = String(payload.confirmOverwriteNotes || '').trim().substring(0, 500);
  var actor = (context.session && context.session.username) || 'SYSTEM';
  var actorRole = (context.session && context.session.roleCode) || '';
  var ts = getWibTimestamp();

  // Langkah 1: Pre-check di luar lock untuk RBAC & pesan cepat.
  var preLog = dbFindById(APP_SHEET_NAMES.IMPORT_LOG, importId, { useCache: false });
  if (!preLog) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Batch import tidak ditemukan: ' + importId, 'importId');
  }
  assertCanImportProcessType_(context.session, preLog.process_type);

  var commitResult = withDbScriptLock(function () {
    // Langkah 2: Idempotency & replay protection di dalam ScriptLock.
    var liveLog = dbFindById(APP_SHEET_NAMES.IMPORT_LOG, importId, { useCache: false });
    var liveStatus = liveLog ? String(liveLog.status || '').toUpperCase() : '';
    if (liveStatus === IMPORT_LOG_STATUSES.COMMITTED || liveStatus === IMPORT_LOG_STATUSES.PARTIAL) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Batch import ' + importId + ' sudah pernah di-commit (status: ' + liveStatus + '). Commit berulang ditolak untuk mencegah duplikasi.',
        'importId'
      );
    }
    if (liveStatus === IMPORT_LOG_STATUSES.CANCELLED || liveStatus === IMPORT_LOG_STATUSES.REJECTED) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Batch import ' + importId + ' berstatus ' + liveStatus + ' dan tidak dapat di-commit.',
        'importId'
      );
    }

    var staged = loadImportStaging_(importId);
    if (!staged) {
      dbUpdateRow(APP_SHEET_NAMES.IMPORT_LOG, importId, {
        status: IMPORT_LOG_STATUSES.FAILED,
        summary_notes: 'Commit gagal: data staging CacheService sudah kedaluwarsa.'
      });
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Data staging untuk batch ' + importId + ' tidak ditemukan atau kedaluwarsa. Ulangi proses preview.',
        'importId'
      );
    }

    // Opsional: terapkan resolusi final jika dikirim bersama commit.
    if (Array.isArray(payload.resolutions) && payload.resolutions.length > 0) {
      staged = applyConflictResolutions(staged, payload.resolutions, null);
    }
    if (payload.ignoreErrors === true && staged.ignoreErrorsMode !== true) {
      staged = applyConflictResolutions(staged, [], 'IGNORE_ERRORS_IMPORT_ALL');
    }
    var ignoreErrorsActive = staged.ignoreErrorsMode === true || payload.ignoreErrors === true;
    var importMode = 'UPSERT';
    var syncExistingOnly = staged.syncExistingOnly === true;
    var selectedFields = Array.isArray(staged.selectedFields) && staged.selectedFields.length > 0
      ? staged.selectedFields
      : null;

    // Langkah 3: Blokir jika masih ada konflik/duplikat belum selesai atau strict mode dengan invalid.
    if (staged.summary.remainingConflicts > 0) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Masih ada ' + staged.summary.remainingConflicts + ' konflik data yang belum diselesaikan.',
        'resolutions'
      );
    }
    if (!ignoreErrorsActive && staged.summary.unresolvedDuplicates > 0) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Masih ada ' + staged.summary.unresolvedDuplicates + ' duplikat NIP yang belum diselesaikan.',
        'resolutions'
      );
    }
    if (strictMode && !ignoreErrorsActive && staged.summary.invalidCount > 0) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Mode strict aktif: terdapat ' + staged.summary.invalidCount + ' baris tidak valid yang harus diperbaiki terlebih dahulu.',
        'strictMode'
      );
    }

    var entity = getImportTargetEntity(liveLog.process_type);
    var liveDbCtx = loadImportReconciliationDbContext_(entity.processType);
    var fallbackPeriodId = detectPrimaryPeriodFromItems_(staged.items)
      || (APP_PATTERNS.PERIOD_ID.test(String(liveLog.period_id || '')) ? String(liveLog.period_id) : '')
      || (APP_PATTERNS.PERIOD_ID.test(String(context.periodId || '')) ? String(context.periodId) : '')
      || ('PRD-' + ts.substring(0, 7));

    var toInsert = [];
    var toUpdate = [];
    var updateSnapshots = [];
    var periodSyncTasks = [];
    var perRecordAuditRows = [];
    var missingPegawaiMap = {};
    var skippedCount = 0;
    var ignoredErrorsCommittedCount = 0;
    var tmtFieldForProc = typeof getImportPrimaryTmtField_ === 'function' ? getImportPrimaryTmtField_(entity.processType) : null;
    var targetById = {};
    if (entity.processType !== 'PEGAWAI' && liveDbCtx.targetByNip) {
      Object.keys(liveDbCtx.targetByNip).forEach(function (nKey) {
        var arr = liveDbCtx.targetByNip[nKey] || [];
        for (var ai = 0; ai < arr.length; ai++) {
          if (arr[ai] && arr[ai].record_id) {
            targetById[String(arr[ai].record_id)] = arr[ai];
          }
        }
      });
    }
    var seenInsertNips = {};

    // Langkah 4: Re-validasi menyeluruh seluruh item yang disetujui terhadap live DB.
    for (var i = 0; i < staged.items.length; i++) {
      var item = staged.items[i];
      var dec = item.decision;

      if (dec === IMPORT_DECISIONS.SKIP || dec === IMPORT_DECISIONS.USE_DAMUS) {
        skippedCount += 1;
        continue;
      }

      var fv = (item.finalValues && typeof item.finalValues === 'object') ? item.finalValues : item.incomingValues;
      var effectivePeriodId = item.periodId || (entity.processType !== 'PEGAWAI' ? fallbackPeriodId : '');
      var isIgnoredErrorItem = ignoreErrorsActive && item.ignoredError === true;

      if (!isIgnoredErrorItem) {
        var checkItem = {
          incomingValues: fv,
          periodId: effectivePeriodId,
          formulaErrors: item.formulaErrors,
          isLockedFinal: false,
          pegawaiExistsInMaster: Boolean(liveDbCtx.pegawaiByNip[item.nip])
        };
        var reval = validateReconciledItem(checkItem, entity.processType, liveDbCtx, {
          importMode: importMode,
          syncExistingOnly: syncExistingOnly,
          selectedFields: selectedFields
        });
        if (!reval.valid) {
          throw createApiException(
            (reval.errors[0] && reval.errors[0].code) || API_ERROR_CODES.VALIDATION_ERROR,
            'Re-validasi gagal untuk NIP ' + item.nip + ': ' + ((reval.errors[0] && reval.errors[0].message) || 'Data tidak valid.'),
            reval.errors[0] ? reval.errors[0].field : 'items'
          );
        }
      } else {
        ignoredErrorsCommittedCount += 1;
      }

      if (dec === IMPORT_DECISIONS.INSERT) {
        var safeNipKey = String(item.nip || fv.nip || '').trim();
        if (safeNipKey && entity.processType === 'PEGAWAI') {
          if (liveDbCtx.pegawaiByNip[safeNipKey]) {
            if (isIgnoredErrorItem) { skippedCount += 1; continue; }
            throw createApiException(
              API_ERROR_CODES.DUPLICATE_NIP_PROCESS,
              'Konflik konkuren: NIP ' + safeNipKey + ' baru saja ditambahkan ke MASTER_PEGAWAI.',
              'nip'
            );
          }
          if (seenInsertNips[safeNipKey]) {
            skippedCount += 1;
            continue;
          }
          seenInsertNips[safeNipKey] = true;
          toInsert.push(buildInsertRecordForImport_(entity.processType, fv, '', effectivePeriodId, actor, ts));
        } else if (entity.processType === 'PEGAWAI') {
          toInsert.push(buildInsertRecordForImport_(entity.processType, fv, '', effectivePeriodId, actor, ts));
        } else {
          if (safeNipKey && liveDbCtx.targetByKey[effectivePeriodId + '|' + safeNipKey]) {
            if (isIgnoredErrorItem) { skippedCount += 1; continue; }
            throw createApiException(
              API_ERROR_CODES.DUPLICATE_NIP_PROCESS,
              'Konflik konkuren: NIP ' + safeNipKey + ' sudah terdaftar di ' + entity.targetSheet + ' periode ' + effectivePeriodId + '.',
              'nip'
            );
          }
          if (safeNipKey && seenInsertNips[effectivePeriodId + '|' + safeNipKey]) {
            skippedCount += 1;
            continue;
          }
          if (safeNipKey) seenInsertNips[effectivePeriodId + '|' + safeNipKey] = true;
          var existingPeg = safeNipKey ? (liveDbCtx.pegawaiByNip[safeNipKey] || null) : null;
          if (!existingPeg && autoCreateMissingPegawai && safeNipKey && !missingPegawaiMap[safeNipKey]) {
            missingPegawaiMap[safeNipKey] = buildInsertRecordForImport_('PEGAWAI', {
              nip: safeNipKey,
              nama: fv.nama,
              no_hp: fv.no_hp || '',
              instansi_asal: fv.instansi_asal || '',
              unit_kerja: fv.unit_kerja || fv.unit_kerja_existing || '',
              lksdm: fv.lksdm || '',
              jabatan: fv.jabatan || ''
            }, '', '', actor, ts);
          }
          toInsert.push({
            nip: safeNipKey,
            periodId: effectivePeriodId,
            record: buildInsertRecordForImport_(
              entity.processType,
              fv,
              existingPeg ? existingPeg.pegawai_id : '',
              effectivePeriodId,
              actor,
              ts
            )
          });
        }
      } else if (dec === IMPORT_DECISIONS.USE_INCOMING || dec === IMPORT_DECISIONS.USE_CUSTOM_FIELDS) {
        var liveRec = null;
        if (entity.processType === 'PEGAWAI') {
          liveRec = liveDbCtx.pegawaiByNip[item.nip] || null;
        } else {
          if (item.existingRecordId && targetById[String(item.existingRecordId)]) {
            liveRec = targetById[String(item.existingRecordId)];
          } else {
            liveRec = liveDbCtx.targetByKey[effectivePeriodId + '|' + item.nip] || null;
          }
        }
        if (!liveRec) {
          throw createApiException(
            API_ERROR_CODES.VALIDATION_ERROR,
            'Record target untuk NIP ' + item.nip + ' tidak lagi ditemukan di database.',
            'items'
          );
        }
        if (String(liveRec.record_status || '').toUpperCase() === APP_RECORD_STATUS.FINAL) {
          throw createApiException(
            API_ERROR_CODES.RECORD_FINALIZED_LOCKED,
            'Record ' + (liveRec.record_id || item.nip) + ' sudah berubah menjadi FINAL dan tidak boleh ditimpa.',
            'items'
          );
        }
        var liveVersion = Number(liveRec.version) || 1;
        if (item.existingVersion && liveVersion !== Number(item.existingVersion)) {
          throw createApiException(
            API_ERROR_CODES.VERSION_CONFLICT,
            'Konflik versi pada NIP ' + item.nip + ' (versi staging: ' + item.existingVersion + ', versi terbaru: ' + liveVersion + '). Muat ulang preview.',
            'expectedVersion'
          );
        }

        var patch = buildUpdatePatchForImport_(entity, fv, liveRec, item.fieldDecisions, actor, ts, selectedFields);
        var oldPeriodForRec = String(liveRec.period_id || '').trim();
        var nextPeriodForRec = oldPeriodForRec;
        var isTmtPeriodMove = false;
        if (entity.processType !== 'PEGAWAI' && tmtFieldForProc && patch[tmtFieldForProc]) {
          var tmtCheckPatch = validateIsoDate(patch[tmtFieldForProc], false, tmtFieldForProc);
          if (tmtCheckPatch.valid && tmtCheckPatch.value) {
            var derivedNextPid = derivePeriodIdFromTmt(tmtCheckPatch.value);
            if (derivedNextPid && derivedNextPid !== oldPeriodForRec) {
              var collisionRec = liveDbCtx.targetByKey[derivedNextPid + '|' + String(liveRec.nip || item.nip)];
              if (collisionRec && String(collisionRec.record_id || '') !== String(liveRec.record_id || '')) {
                throw createApiException(
                  API_ERROR_CODES.DUPLICATE_NIP_PROCESS,
                  'Pemindahan TMT gagal: NIP ' + item.nip + ' sudah terdaftar pada periode ' + derivedNextPid + ' (' + collisionRec.record_id + ').',
                  'tmt'
                );
              }
              patch.period_id = derivedNextPid;
              nextPeriodForRec = derivedNextPid;
              isTmtPeriodMove = true;
            }
          }
        }
        // Hanya tulis jika memang ada perubahan field bisnis selain updated_at/updated_by.
        var businessKeys = Object.keys(patch).filter(function (k) { return k !== 'updated_at' && k !== 'updated_by'; });
        if (businessKeys.length === 0) {
          skippedCount += 1;
          continue;
        }
        var recPk = entity.processType === 'PEGAWAI' ? liveRec.pegawai_id : liveRec.record_id;
        if (isTmtPeriodMove) {
          periodSyncTasks.push({
            recordId: recPk,
            nip: String(liveRec.nip || item.nip),
            oldPeriodId: oldPeriodForRec,
            newPeriodId: nextPeriodForRec
          });
        }
        var oldDiffObj = {};
        var newDiffObj = {};
        for (var bk = 0; bk < businessKeys.length; bk++) {
          var bKey = businessKeys[bk];
          oldDiffObj[bKey] = liveRec[bKey] !== undefined && liveRec[bKey] !== null ? String(liveRec[bKey]) : '';
          newDiffObj[bKey] = patch[bKey] !== undefined && patch[bKey] !== null ? String(patch[bKey]) : '';
        }
        perRecordAuditRows.push({
          timestamp: ts,
          actor_username: actor,
          actor_role: actorRole,
          action_type: 'IMPORT',
          entity_type: entity.targetSheet,
          entity_id: recPk,
          nip: String(liveRec.nip || item.nip || ''),
          field_name: businessKeys.join(','),
          old_value: JSON.stringify(oldDiffObj),
          new_value: JSON.stringify(newDiffObj),
          reason: ('Import ' + importId
            + (isTmtPeriodMove ? (' [Revisi TMT ' + oldPeriodForRec + ' -> ' + nextPeriodForRec + ']') : '')
            + (item.isManualOrigin ? ' [Origin: Input/Edit Manual]' : '')
            + (confirmNotes ? (' | ' + confirmNotes) : '')).substring(0, 500),
          request_id: context.requestId || ''
        });
        updateSnapshots.push({ id: recPk, prevRecord: cloneImportShallow_(liveRec) });
        toUpdate.push({
          id: recPk,
          expectedVersion: liveVersion,
          patch: patch
        });
      }
    }

    // Guard Fase 8.3: tolak commit import apabila ada record target pada periode yang sudah terkunci (DITUTUP/ARSIP/DRAFT).
    if (entity.processType !== 'PEGAWAI' && typeof assertMutablePeriodAndRecord === 'function') {
      var lockedPeriodCheckSet = {};
      for (var cp1 = 0; cp1 < toInsert.length; cp1++) {
        var insPid = String((toInsert[cp1] && toInsert[cp1].periodId) || '').trim();
        if (insPid) lockedPeriodCheckSet[insPid] = true;
      }
      for (var cp2 = 0; cp2 < updateSnapshots.length; cp2++) {
        var updPid = String((updateSnapshots[cp2] && updateSnapshots[cp2].prevRecord && updateSnapshots[cp2].prevRecord.period_id) || '').trim();
        if (updPid) lockedPeriodCheckSet[updPid] = true;
      }
      for (var cpSync = 0; cpSync < periodSyncTasks.length; cpSync++) {
        if (periodSyncTasks[cpSync].oldPeriodId) lockedPeriodCheckSet[periodSyncTasks[cpSync].oldPeriodId] = true;
        if (periodSyncTasks[cpSync].newPeriodId) lockedPeriodCheckSet[periodSyncTasks[cpSync].newPeriodId] = true;
      }
      var checkPids = Object.keys(lockedPeriodCheckSet);
      for (var cp3 = 0; cp3 < checkPids.length; cp3++) {
        assertMutablePeriodAndRecord(context.session, { periodId: checkPids[cp3], allowFinalizedRecord: true, allowOutsideActiveIfUnregistered: true });
      }
    }

    // Langkah 5: Eksekusi tulis batch terkontrol dengan jejak rollback penuh di _IMPORT_ROLLBACK_LOG.
    var insertedCount = 0;
    var updatedCount = 0;
    var createdPegawaiCount = 0;
    var createdVerificationsCount = 0;
    var syncedPeriodRecordsCount = 0;
    var periodSyncSnapshots = [];
    var insertedIds = [];
    var autoPegawaiIds = [];
    var errorHandlingMode = ignoreErrorsActive ? 'BYPASS_ERROR' : 'VALID_ONLY';
    var stage = 'INIT';

    try {
      // 5a. Auto-create MASTER_PEGAWAI jika diaktifkan pengguna.
      var missingPegList = Object.keys(missingPegawaiMap).map(function (k) { return missingPegawaiMap[k]; });
      if (missingPegList.length > 0) {
        stage = 'AUTO_CREATE_PEGAWAI';
        var pegInserted = dbInsertRowsLocked(APP_SHEET_NAMES.MASTER_PEGAWAI, missingPegList, {
          entityType: DB_ENTITY_TYPES.PEGAWAI
        });
        createdPegawaiCount = pegInserted.insertedCount;
        var newPegIdByNip = {};
        for (var np = 0; np < pegInserted.records.length; np++) {
          var npRec = pegInserted.records[np];
          newPegIdByNip[String(npRec.nip)] = npRec.pegawai_id;
          if (npRec.pegawai_id) autoPegawaiIds.push(String(npRec.pegawai_id));
        }
        for (var ti = 0; ti < toInsert.length; ti++) {
          if (toInsert[ti].record && !toInsert[ti].record.pegawai_id && newPegIdByNip[toInsert[ti].nip]) {
            toInsert[ti].record.pegawai_id = newPegIdByNip[toInsert[ti].nip];
          }
        }
      }

      // 5b. Batch INSERT ke tabel target (dipecah per 2.000 baris agar aman terhadap timeout/memori GAS).
      var allInsertedRecords = [];
      if (toInsert.length > 0) {
        stage = 'INSERT_TARGET';
        if (entity.processType === 'PEGAWAI') {
          for (var sIdx = 0; sIdx < toInsert.length; sIdx += IMPORT_COMMIT_SLICE_SIZE_) {
            var slicePeg = toInsert.slice(sIdx, sIdx + IMPORT_COMMIT_SLICE_SIZE_);
            var insPeg = dbInsertRowsLocked(APP_SHEET_NAMES.MASTER_PEGAWAI, slicePeg, {
              entityType: DB_ENTITY_TYPES.PEGAWAI
            });
            insertedCount += insPeg.insertedCount;
            for (var ipi = 0; ipi < insPeg.records.length; ipi++) {
              if (insPeg.records[ipi].pegawai_id) insertedIds.push(String(insPeg.records[ipi].pegawai_id));
            }
          }
        } else {
          // Kelompokkan per period_id agar prefix PSN/MUT/KP-YYYYMM akurat.
          var byPeriod = {};
          for (var j = 0; j < toInsert.length; j++) {
            var pKey = toInsert[j].periodId;
            if (!byPeriod[pKey]) byPeriod[pKey] = [];
            byPeriod[pKey].push(toInsert[j].record);
          }
          var pKeys = Object.keys(byPeriod);
          var procEntityType = DB_ENTITY_TYPES[entity.processType];
          for (var pk = 0; pk < pKeys.length; pk++) {
            var grp = byPeriod[pKeys[pk]];
            for (var gIdx = 0; gIdx < grp.length; gIdx += IMPORT_COMMIT_SLICE_SIZE_) {
              var grpSlice = grp.slice(gIdx, gIdx + IMPORT_COMMIT_SLICE_SIZE_);
              var insProc = dbInsertRowsLocked(entity.targetSheet, grpSlice, {
                entityType: procEntityType,
                idOptions: { periodId: pKeys[pk] }
              });
              insertedCount += insProc.insertedCount;
              for (var ipr = 0; ipr < insProc.records.length; ipr++) {
                allInsertedRecords.push(insProc.records[ipr]);
                if (insProc.records[ipr].record_id) insertedIds.push(String(insProc.records[ipr].record_id));
              }
            }
          }
        }
      }

      // 5c. Delegasi pembuatan 6 baris VERIFICATION_RECORDS awal untuk record proses baru (tanpa akses langsung).
      if (entity.processType !== 'PEGAWAI' && allInsertedRecords.length > 0) {
        stage = 'INIT_VERIFICATIONS';
        if (typeof ensureInitialVerificationRecordsBatch_ === 'function') {
          createdVerificationsCount = ensureInitialVerificationRecordsBatch_(
            allInsertedRecords,
            entity.processType,
            actor,
            ts
          );
        }
      }

      // 5d. Batch UPDATE hanya untuk baris non-FINAL yang disetujui pengguna.
      if (toUpdate.length > 0) {
        stage = 'UPDATE_TARGET';
        var updRes = dbBatchUpdateRowsWithVersion(entity.targetSheet, toUpdate);
        updatedCount = updRes.updatedCount;
      }

      // 5d-2. Sinkronkan period_id pada VERIFICATION_RECORDS & DOCUMENT_RECORDS bila ada revisi TMT Pensiun.
      if (periodSyncTasks.length > 0 && typeof syncProcessRecordPeriodId_ === 'function') {
        stage = 'SYNC_PERIOD_REFS';
        for (var psIdx = 0; psIdx < periodSyncTasks.length; psIdx++) {
          var syncTask = periodSyncTasks[psIdx];
          var syncOut = syncProcessRecordPeriodId_(syncTask.recordId, syncTask.newPeriodId, actor, ts);
          syncedPeriodRecordsCount += 1;
          if (syncOut && (syncOut.verificationCount > 0 || syncOut.documentCount > 0)) {
            periodSyncSnapshots.push({
              recordId: syncTask.recordId,
              oldPeriodId: syncTask.oldPeriodId,
              newPeriodId: syncTask.newPeriodId,
              verificationUpdates: syncOut.verificationUpdates || [],
              documentUpdates: syncOut.documentUpdates || []
            });
          }
        }
      }

      // 5d-3. Catat audit detail per record yang diperbarui (oldValue -> newValue) secara batch.
      if (perRecordAuditRows.length > 0) {
        try {
          for (var audIdx = 0; audIdx < perRecordAuditRows.length; audIdx += 500) {
            var audSlice = perRecordAuditRows.slice(audIdx, audIdx + 500);
            dbInsertRowsLocked(APP_SHEET_NAMES.AUDIT_LOG, audSlice, { entityType: DB_ENTITY_TYPES.AUDIT_LOG });
          }
        } catch (perAudErr) {
          // Best-effort agar tidak membatalkan data master yang sudah tersimpan.
        }
      }

      // 5e. Simpan jejak rollback penuh ke _IMPORT_ROLLBACK_LOG agar aksi Hapus di Import Log bisa rollback.
      stage = 'SAVE_ROLLBACK_LOG';
      saveImportRollbackBundle_(importId, {
        importId: importId,
        periodId: (staged && staged.periodId) ? String(staged.periodId) : '',
        processType: entity.processType,
        targetSheet: entity.targetSheet,
        importMode: importMode,
        syncExistingOnly: syncExistingOnly,
        selectedFields: selectedFields,
        useMasterPegawaiLookup: staged.useMasterPegawaiLookup === true,
        sourceDefaults: staged.sourceDefaults || {},
        mappings: staged.mappings || {},
        sourceMeta: staged.sourceMeta || [],
        errorHandlingMode: errorHandlingMode,
        ignoreErrorsMode: ignoreErrorsActive,
        ignoredErrorsCount: ignoredErrorsCommittedCount,
        invalidRows: (staged.summary && Number(staged.summary.invalidCount)) || 0,
        duplicateInFileRows: (staged.summary && Number(staged.summary.duplicateInFileCount)) || 0,
        syncedPeriodRecordsCount: syncedPeriodRecordsCount,
        committedAt: ts,
        committedBy: actor
      }, insertedIds, autoPegawaiIds, updateSnapshots, periodSyncSnapshots);

      // 5f. Perbarui IMPORT_LOG menjadi COMMITTED.
      stage = 'FINALIZE_LOG';
      var dbPegawaiEnrichedSummary = (staged.summary && Number(staged.summary.dbPegawaiEnrichedCount)) || 0;
      var staticDefSummary = (staged.summary && Number(staged.summary.staticDefaultCount)) || 0;
      var invalidCountSummary = (staged.summary && Number(staged.summary.invalidCount)) || 0;
      var dupInFileSummary = (staged.summary && Number(staged.summary.duplicateInFileCount)) || 0;
      var defPairs = [];
      if (staged.sourceDefaults && typeof staged.sourceDefaults === 'object') {
        Object.keys(staged.sourceDefaults).forEach(function (sdSrcId) {
          var obj = staged.sourceDefaults[sdSrcId] || {};
          Object.keys(obj).forEach(function (dfk) {
            if (obj[dfk]) defPairs.push(dfk + '=' + obj[dfk]);
          });
        });
      }
      var notes = 'Commit selesai [UPSERT' + (syncExistingOnly ? '/HANYA_UPDATE_EKSISTING' : '') + ' | ModeError=' + errorHandlingMode + ']. Inserted=' + insertedCount
        + ', Updated=' + updatedCount
        + ', Skipped=' + skippedCount
        + (syncedPeriodRecordsCount > 0 ? (', RevisiTMT=' + syncedPeriodRecordsCount) : '')
        + (invalidCountSummary > 0 ? (', Invalid=' + invalidCountSummary) : '')
        + (dupInFileSummary > 0 ? (', DupInFile=' + dupInFileSummary) : '')
        + (dbPegawaiEnrichedSummary > 0 ? (', DbPegawaiEnriched=' + dbPegawaiEnrichedSummary) : '')
        + (staticDefSummary > 0 ? (', DefaultFileRows=' + staticDefSummary) : '')
        + (defPairs.length > 0 ? (', DefaultFile=[' + defPairs.join('; ') + ']') : '')
        + (ignoredErrorsCommittedCount > 0 ? (', IgnoredErrors=' + ignoredErrorsCommittedCount) : '')
        + (createdPegawaiCount > 0 ? (', AutoPegawai=' + createdPegawaiCount) : '')
        + (createdVerificationsCount > 0 ? (', InitVerifRows=' + createdVerificationsCount) : '')
        + (confirmNotes ? (' | Catatan: ' + confirmNotes) : '');

      dbUpdateRow(APP_SHEET_NAMES.IMPORT_LOG, importId, {
        inserted_count: insertedCount,
        updated_count: updatedCount,
        skipped_count: skippedCount,
        status: IMPORT_LOG_STATUSES.COMMITTED,
        imported_by: actor,
        imported_at: ts,
        summary_notes: notes
      });

      clearImportStaging_(importId);
      if (typeof invalidateDbSheetCache === 'function') {
        invalidateDbSheetCache(entity.targetSheet);
        invalidateDbSheetCache(APP_SHEET_NAMES.VERIFICATION_RECORDS);
        invalidateDbSheetCache(APP_SHEET_NAMES.DOCUMENT_RECORDS);
        invalidateDbSheetCache(APP_SHEET_NAMES.MASTER_PEGAWAI);
      }

      return {
        importId: importId,
        periodId: (staged && staged.periodId) ? String(staged.periodId) : '',
        processType: entity.processType,
        targetSheet: entity.targetSheet,
        importMode: importMode,
        syncExistingOnly: syncExistingOnly,
        errorHandlingMode: errorHandlingMode,
        ignoreErrorsMode: ignoreErrorsActive,
        ignoredErrorsCount: ignoredErrorsCommittedCount,
        invalidRows: invalidCountSummary,
        duplicateInFileRows: dupInFileSummary,
        syncedPeriodRecords: syncedPeriodRecordsCount,
        status: IMPORT_LOG_STATUSES.COMMITTED,
        inserted: insertedCount,
        updated: updatedCount,
        skipped: skippedCount,
        createdPegawai: createdPegawaiCount,
        createdVerificationRows: createdVerificationsCount,
        committedAt: ts,
        committedBy: actor,
        summaryNotes: notes
      };
    } catch (writeErr) {
      var partial = (insertedCount > 0 || updatedCount > 0 || createdPegawaiCount > 0);
      if (partial) {
        try {
          saveImportRollbackBundle_(importId, {
            importId: importId,
            processType: entity.processType,
            targetSheet: entity.targetSheet,
            importMode: importMode,
            syncExistingOnly: syncExistingOnly,
            selectedFields: selectedFields,
            mappings: staged.mappings || {},
            sourceMeta: staged.sourceMeta || [],
            ignoreErrorsMode: ignoreErrorsActive,
            ignoredErrorsCount: ignoredErrorsCommittedCount,
            committedAt: ts,
            committedBy: actor,
            partialFailureStage: stage
          }, insertedIds, autoPegawaiIds, updateSnapshots);
        } catch (rbErr) {
          // Jangan menutupi error utama.
        }
      }
      var failStatus = partial ? IMPORT_LOG_STATUSES.PARTIAL : IMPORT_LOG_STATUSES.FAILED;
      try {
        dbUpdateRow(APP_SHEET_NAMES.IMPORT_LOG, importId, {
          inserted_count: insertedCount,
          updated_count: updatedCount,
          skipped_count: skippedCount,
          status: failStatus,
          summary_notes: 'Gagal pada tahap ' + stage
            + (partial ? ' (komitmen parsial; rollback tersedia dari Riwayat Import Log).' : '.')
            + ' Error: ' + ((writeErr && writeErr.message) ? String(writeErr.message).substring(0, 200) : 'Unknown')
        });
      } catch (logErr) {
        // Jangan menutupi error utama.
      }
      if (typeof dispatchRoleNotifications_ === 'function') {
        dispatchRoleNotifications_(['SUPER_ADMIN', 'ADMIN', 'TIM_MUKESRA'], {
          eventType: 'IMPORT_ERROR',
          title: 'Peringatan Import Gagal (' + entity.processType + ')',
          message: 'Batch ' + importId + ' berstatus ' + failStatus + ' pada tahap ' + stage + '.',
          entityType: 'IMPORT_LOG',
          entityId: importId,
          periodId: (staged && staged.periodId) ? String(staged.periodId) : ''
        });
      }
      throw writeErr;
    }
  });

  if (typeof writeMasterDataAudit_ === 'function') {
    writeMasterDataAudit_({
      actorUsername: actor,
      actorRole: actorRole,
      actionType: 'IMPORT',
      entityType: APP_SHEET_NAMES.IMPORT_LOG,
      entityId: importId,
      fieldName: 'IMPORT_COMMIT_' + commitResult.processType,
      newValue: {
        importId: importId,
        status: commitResult.status,
        importMode: commitResult.importMode,
        errorHandlingMode: commitResult.errorHandlingMode,
        invalidRows: commitResult.invalidRows || 0,
        duplicateInFileRows: commitResult.duplicateInFileRows || 0,
        ignoredErrorsCount: commitResult.ignoredErrorsCount || 0,
        syncedPeriodRecords: commitResult.syncedPeriodRecords || 0,
        inserted: commitResult.inserted,
        updated: commitResult.updated,
        skipped: commitResult.skipped
      },
      reason: confirmNotes || 'Commit import disetujui pengguna',
      requestId: context.requestId
    });
  }

  if (typeof dispatchRoleNotifications_ === 'function') {
    dispatchRoleNotifications_(['ADMIN', 'TIM_MUKESRA'], {
      eventType: 'IMPORT_COMPLETED',
      title: 'Import Selesai: ' + commitResult.processType,
      message: 'Batch ' + importId + ': ' + commitResult.inserted + ' ditambah, ' + commitResult.updated + ' diperbarui, ' + commitResult.skipped + ' dilewati.',
      entityType: 'IMPORT_LOG',
      entityId: importId,
      periodId: (commitResult && commitResult.periodId) ? String(commitResult.periodId) : ''
    });
  }

  return createApiSuccessResponse(
    commitResult,
    'Import berhasil disimpan: ' + commitResult.inserted + ' ditambah, ' + commitResult.updated + ' diperbarui, ' + commitResult.skipped + ' dilewati.',
    null,
    context.requestId
  );
}

/**
 * Handler: getImportHistory
 */
function handleGetImportHistory_(context) {
  var payload = (context && context.payload) || {};
  var filters = {};
  if (payload.periodId) filters.period_id = String(payload.periodId).trim();
  if (payload.processType) filters.process_type = String(payload.processType).trim().toUpperCase();
  if (payload.status) filters.status = String(payload.status).trim().toUpperCase();

  var result = dbQuery(APP_SHEET_NAMES.IMPORT_LOG, {
    filters: Object.keys(filters).length > 0 ? filters : null,
    sortBy: 'imported_at',
    sortDir: 'desc',
    page: payload.page,
    pageSize: payload.pageSize,
    useCache: false
  });

  var items = result.items.map(function (row) {
    var sources = [];
    try {
      sources = JSON.parse(String(row.source_files_json || '[]'));
    } catch (e) {
      sources = [];
    }
    return {
      import_id: row.import_id,
      period_id: row.period_id || '',
      process_type: row.process_type || '',
      source_files: sources,
      total_rows: Number(row.total_rows) || 0,
      valid_rows: Number(row.valid_rows) || 0,
      review_rows: Number(row.review_rows) || 0,
      duplicate_rows: Number(row.duplicate_rows) || 0,
      error_rows: Number(row.error_rows) || 0,
      inserted_count: Number(row.inserted_count) || 0,
      updated_count: Number(row.updated_count) || 0,
      skipped_count: Number(row.skipped_count) || 0,
      status: row.status || '',
      imported_by: row.imported_by || '',
      imported_at: row.imported_at || '',
      summary_notes: row.summary_notes || ''
    };
  });

  return createApiSuccessResponse(
    { items: items },
    'Riwayat Import Log berhasil diambil.',
    result.meta,
    context.requestId
  );
}

/**
 * Handler: getImportBatchDetail
 */
function handleGetImportBatchDetail_(context) {
  var payload = (context && context.payload) || {};
  var importId = String(payload.importId || payload.import_id || '').trim();
  if (!importId) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'importId wajib diisi.', 'importId');
  }
  var row = dbFindById(APP_SHEET_NAMES.IMPORT_LOG, importId, { useCache: false });
  if (!row) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Batch import tidak ditemukan: ' + importId, 'importId');
  }
  var sources = [];
  try {
    sources = JSON.parse(String(row.source_files_json || '[]'));
  } catch (e) {
    sources = [];
  }
  var staged = loadImportStaging_(importId);
  var rollbackMeta = loadImportRollbackMeta_(importId);
  return createApiSuccessResponse({
    batch: {
      import_id: row.import_id,
      period_id: row.period_id || '',
      process_type: row.process_type || '',
      source_files: sources,
      total_rows: Number(row.total_rows) || 0,
      valid_rows: Number(row.valid_rows) || 0,
      review_rows: Number(row.review_rows) || 0,
      duplicate_rows: Number(row.duplicate_rows) || 0,
      error_rows: Number(row.error_rows) || 0,
      inserted_count: Number(row.inserted_count) || 0,
      updated_count: Number(row.updated_count) || 0,
      skipped_count: Number(row.skipped_count) || 0,
      status: row.status || '',
      imported_by: row.imported_by || '',
      imported_at: row.imported_at || '',
      summary_notes: row.summary_notes || ''
    },
    hasActiveStaging: Boolean(staged),
    hasRollbackSnapshot: Boolean(rollbackMeta),
    rollbackMeta: rollbackMeta
  }, 'Detail batch import berhasil diambil.', null, context.requestId);
}

/**
 * Menyimpan bundle rollback per batch ke _IMPORT_ROLLBACK_LOG dalam chunk ~40 KB.
 */
function saveImportRollbackBundle_(importId, metaObj, insertedIds, autoPegawaiIds, updateSnapshots, periodSyncSnapshots) {
  if (typeof dbSaveImportRollbackRecords !== 'function') return;
  var records = [
    { recordKind: 'META', chunkIndex: 0, payloadJson: JSON.stringify(metaObj) }
  ];

  var pushChunkedArray_ = function (kind, arr) {
    if (!Array.isArray(arr) || arr.length === 0) return;
    var buf = [];
    var size = 0;
    var idx = 0;
    for (var i = 0; i < arr.length; i++) {
      var s = JSON.stringify(arr[i]);
      if (buf.length > 0 && size + s.length > 40000) {
        records.push({ recordKind: kind, chunkIndex: idx, payloadJson: '[' + buf.join(',') + ']' });
        idx += 1;
        buf = [];
        size = 0;
      }
      buf.push(s);
      size += s.length + 1;
    }
    if (buf.length > 0) {
      records.push({ recordKind: kind, chunkIndex: idx, payloadJson: '[' + buf.join(',') + ']' });
    }
  };

  pushChunkedArray_('INSERTED_IDS', insertedIds);
  pushChunkedArray_('AUTO_PEGAWAI_IDS', autoPegawaiIds);
  pushChunkedArray_('UPDATED_SNAPSHOTS', updateSnapshots);
  pushChunkedArray_('PERIOD_SYNC_SNAPSHOTS', periodSyncSnapshots);
  dbSaveImportRollbackRecords(importId, records);
}

function loadImportRollbackMeta_(importId) {
  if (typeof dbReadImportRollbackRecords !== 'function') return null;
  var rows = dbReadImportRollbackRecords(importId, 'META');
  if (!rows || !rows.length) return null;
  try {
    return JSON.parse(rows[0].payloadJson);
  } catch (e) {
    return null;
  }
}

function loadImportRollbackArray_(importId, kind) {
  if (typeof dbReadImportRollbackRecords !== 'function') return [];
  var rows = dbReadImportRollbackRecords(importId, kind);
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    try {
      var parsed = JSON.parse(rows[i].payloadJson || '[]');
      if (Array.isArray(parsed)) {
        for (var j = 0; j < parsed.length; j++) out.push(parsed[j]);
      }
    } catch (e) {
      // Abaikan chunk korup.
    }
  }
  return out;
}

/**
 * Handler: updateImportLogMetadata — memperbarui catatan/keterangan metadata batch IMPORT_LOG.
 */
function handleUpdateImportLogMetadata_(context) {
  var payload = (context && context.payload) || {};
  var importId = String(payload.importId || payload.import_id || '').trim();
  if (!importId) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'importId wajib diisi.', 'importId');
  }
  var summaryNotes = String(payload.summaryNotes || payload.notes || payload.reason || '').trim();
  if (!summaryNotes || summaryNotes.length < 3 || summaryNotes.length > 500) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Catatan batch import harus antara 3 dan 500 karakter.', 'summaryNotes');
  }

  var row = dbFindById(APP_SHEET_NAMES.IMPORT_LOG, importId, { useCache: false });
  if (!row) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Batch import tidak ditemukan: ' + importId, 'importId');
  }
  assertCanImportProcessType_(context.session, row.process_type);

  var actor = (context.session && context.session.username) || 'SYSTEM';
  var actorRole = (context.session && context.session.roleCode) || '';
  var prevNotes = String(row.summary_notes || '');

  withDbScriptLock(function () {
    dbUpdateRow(APP_SHEET_NAMES.IMPORT_LOG, importId, {
      summary_notes: summaryNotes
    });
  });

  if (typeof writeMasterDataAudit_ === 'function') {
    writeMasterDataAudit_({
      actorUsername: actor,
      actorRole: actorRole,
      actionType: 'UPDATE',
      entityType: APP_SHEET_NAMES.IMPORT_LOG,
      entityId: importId,
      fieldName: 'summary_notes',
      oldValue: prevNotes,
      newValue: summaryNotes,
      reason: 'Edit metadata batch import log',
      requestId: context.requestId
    });
  }

  return createApiSuccessResponse(
    { importId: importId, summary_notes: summaryNotes },
    'Catatan batch import berhasil diperbarui.',
    null,
    context.requestId
  );
}

/**
 * Handler: deleteImportBatchAndRollback — menghapus entri IMPORT_LOG dan membatalkan seluruh perubahan DB batch terkait.
 */
function handleDeleteImportBatchAndRollback_(context) {
  var payload = (context && context.payload) || {};
  var importId = String(payload.importId || payload.import_id || '').trim();
  if (!importId) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'importId wajib diisi.', 'importId');
  }
  var reason = String(payload.reason || '').trim().substring(0, 500) || 'Rollback & hapus batch import oleh admin';

  var preRow = dbFindById(APP_SHEET_NAMES.IMPORT_LOG, importId, { useCache: false });
  if (!preRow) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Batch import tidak ditemukan: ' + importId, 'importId');
  }
  assertCanImportProcessType_(context.session, preRow.process_type);

  var actor = (context.session && context.session.username) || 'SYSTEM';
  var actorRole = (context.session && context.session.roleCode) || '';

  var rollbackResult = withDbScriptLock(function () {
    var liveLog = dbFindById(APP_SHEET_NAMES.IMPORT_LOG, importId, { useCache: false });
    if (!liveLog) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Batch import tidak lagi ditemukan: ' + importId, 'importId');
    }
    var status = String(liveLog.status || '').toUpperCase();
    var entity = getImportTargetEntity(liveLog.process_type);
    var deletedInserted = 0;
    var restoredUpdated = 0;
    var removedVerifications = 0;
    var deletedAutoPegawai = 0;

    if (status === IMPORT_LOG_STATUSES.COMMITTED || status === IMPORT_LOG_STATUSES.PARTIAL) {
      var meta = loadImportRollbackMeta_(importId);
      if (!meta) {
        throw createApiException(
          API_ERROR_CODES.VALIDATION_ERROR,
          'Snapshot rollback tidak tersedia untuk batch ' + importId + '. Penghapusan dibatalkan demi keamanan data.',
          'importId'
        );
      }

      var insertedIds = loadImportRollbackArray_(importId, 'INSERTED_IDS');
      var autoPegawaiIds = loadImportRollbackArray_(importId, 'AUTO_PEGAWAI_IDS');
      var updateSnapshots = loadImportRollbackArray_(importId, 'UPDATED_SNAPSHOTS');

      // Guard Fase 8.3: tolak rollback apabila periode terkait sudah terkunci (DITUTUP/ARSIP/DRAFT).
      if (entity.processType !== 'PEGAWAI' && typeof assertMutablePeriodAndRecord === 'function') {
        var rbPeriodSet = {};
        if (liveLog.period_id) rbPeriodSet[String(liveLog.period_id).trim()] = true;
        for (var rbp = 0; rbp < updateSnapshots.length; rbp++) {
          var rbpId = String((updateSnapshots[rbp] && updateSnapshots[rbp].prevRecord && updateSnapshots[rbp].prevRecord.period_id) || '').trim();
          if (rbpId) rbPeriodSet[rbpId] = true;
        }
        var rbPeriodKeys = Object.keys(rbPeriodSet);
        for (var rbk = 0; rbk < rbPeriodKeys.length; rbk++) {
          assertMutablePeriodAndRecord(context.session, { periodId: rbPeriodKeys[rbk], allowFinalizedRecord: true, allowOutsideActiveIfUnregistered: true });
        }
      }

      // Guard keamanan: tolak rollback bila record proses sudah berstatus FINAL atau sudah diverifikasi/punya dokumen.
      if (entity.processType !== 'PEGAWAI' && insertedIds.length > 0) {
        var idSet = {};
        for (var si = 0; si < insertedIds.length; si++) idSet[String(insertedIds[si])] = true;
        var targetRows = dbFindAll(entity.targetSheet, { useCache: false });
        for (var tr = 0; tr < targetRows.length; tr++) {
          if (idSet[String(targetRows[tr].record_id || '')]
            && String(targetRows[tr].record_status || '').toUpperCase() === APP_RECORD_STATUS.FINAL) {
            throw createApiException(
              API_ERROR_CODES.RECORD_FINALIZED_LOCKED,
              'Rollback ditolak: record ' + targetRows[tr].record_id + ' sudah berstatus FINAL.',
              'importId'
            );
          }
        }
        if (typeof hasVerifiedOrDocumentActivityForRecords_ === 'function') {
          var actCheck = hasVerifiedOrDocumentActivityForRecords_(insertedIds);
          if (actCheck.hasActivity) {
            throw createApiException(
              API_ERROR_CODES.RECORD_FINALIZED_LOCKED,
              'Rollback ditolak: beberapa record hasil import sudah memiliki aktivitas verifikasi atau dokumen.',
              'importId'
            );
          }
        }
      }

      // 1. Kembalikan nilai lama untuk record yang di-UPDATE.
      if (updateSnapshots.length > 0) {
        var restoreRes = dbRestoreRowsFromSnapshots(entity.targetSheet, updateSnapshots);
        restoredUpdated = restoreRes.restoredCount;
      }

      // 1b. Kembalikan period_id pada VERIFICATION_RECORDS & DOCUMENT_RECORDS bila batch sempat memindahkan TMT (delegasi ke Master_Pensiun.gs).
      var periodSyncSnapshots = loadImportRollbackArray_(importId, 'PERIOD_SYNC_SNAPSHOTS');
      if (periodSyncSnapshots.length > 0 && typeof restoreProcessRecordPeriodIdSnapshots_ === 'function') {
        restoreProcessRecordPeriodIdSnapshots_(periodSyncSnapshots);
      }

      // 2. Hapus baris VERIFICATION_RECORDS awal yang masih kosong untuk record proses yang di-INSERT.
      if (entity.processType !== 'PEGAWAI' && insertedIds.length > 0 && typeof removeUnverifiedInitialVerificationsForRecordsBatch_ === 'function') {
        removedVerifications = removeUnverifiedInitialVerificationsForRecordsBatch_(insertedIds);
      }

      // 3. Hapus kembali record target yang di-INSERT oleh batch ini.
      if (insertedIds.length > 0) {
        var delTarget = dbHardDeleteRowsByIds(entity.targetSheet, insertedIds);
        deletedInserted = delTarget.deletedCount;
      }

      // 4. Hapus auto-created MASTER_PEGAWAI bila tidak lagi dirujuk oleh tabel proses lain.
      if (autoPegawaiIds.length > 0) {
        var refPegIds = {};
        var procSheets = [APP_SHEET_NAMES.MASTER_PENSIUN, APP_SHEET_NAMES.MASTER_MUTASI, APP_SHEET_NAMES.MASTER_KP];
        for (var ps = 0; ps < procSheets.length; ps++) {
          var pRows = dbFindAll(procSheets[ps], { useCache: false });
          for (var pr = 0; pr < pRows.length; pr++) {
            if (pRows[pr].pegawai_id) refPegIds[String(pRows[pr].pegawai_id)] = true;
          }
        }
        var deletablePegIds = autoPegawaiIds.filter(function (pid) { return !refPegIds[String(pid)]; });
        if (deletablePegIds.length > 0) {
          var delPeg = dbHardDeleteRowsByIds(APP_SHEET_NAMES.MASTER_PEGAWAI, deletablePegIds);
          deletedAutoPegawai = delPeg.deletedCount;
        }
      }

      if (typeof dbClearImportRollbackBatch === 'function') {
        dbClearImportRollbackBatch(importId);
      }
    }

    clearImportStaging_(importId);
    dbHardDeleteRowsByIds(APP_SHEET_NAMES.IMPORT_LOG, [importId]);
    if (typeof invalidateDbSheetCache === 'function') {
      invalidateDbSheetCache(entity.targetSheet);
      invalidateDbSheetCache(APP_SHEET_NAMES.VERIFICATION_RECORDS);
      invalidateDbSheetCache(APP_SHEET_NAMES.DOCUMENT_RECORDS);
      invalidateDbSheetCache(APP_SHEET_NAMES.MASTER_PEGAWAI);
    }

    return {
      importId: importId,
      processType: entity.processType,
      targetSheet: entity.targetSheet,
      previousStatus: status,
      deletedInserted: deletedInserted,
      restoredUpdated: restoredUpdated,
      removedVerifications: removedVerifications,
      deletedAutoPegawai: deletedAutoPegawai
    };
  });

  if (typeof writeMasterDataAudit_ === 'function') {
    writeMasterDataAudit_({
      actorUsername: actor,
      actorRole: actorRole,
      actionType: 'UPDATE',
      entityType: APP_SHEET_NAMES.IMPORT_LOG,
      entityId: importId,
      fieldName: 'IMPORT_ROLLBACK_DELETE',
      oldValue: { status: rollbackResult.previousStatus, processType: rollbackResult.processType },
      newValue: rollbackResult,
      reason: reason,
      requestId: context.requestId
    });
  }

  return createApiSuccessResponse(
    rollbackResult,
    'Batch ' + importId + ' dihapus & di-rollback: '
      + rollbackResult.deletedInserted + ' INSERT dihapus, '
      + rollbackResult.restoredUpdated + ' UPDATE dikembalikan.',
    null,
    context.requestId
  );
}

/**
 * Membangun objek record INSERT sesuai skema target sheet.
 */
function buildInsertRecordForImport_(processType, fv, pegawaiId, periodId, actor, ts) {
  if (processType === 'PEGAWAI') {
    return {
      nip: String(fv.nip || ''),
      nama: String(fv.nama || ''),
      no_hp: String(fv.no_hp || ''),
      email: String(fv.email || ''),
      jabatan: String(fv.jabatan || ''),
      pangkat_golongan: String(fv.pangkat_golongan || ''),
      tmt_golongan: String(fv.tmt_golongan || ''),
      tgl_pensiun_simpeg: String(fv.tgl_pensiun_simpeg || ''),
      instansi_asal: String(fv.instansi_asal || ''),
      unit_kerja: String(fv.unit_kerja || ''),
      unor: String(fv.unor || ''),
      lksdm: String(fv.lksdm || ''),
      status_kepegawaian: String(fv.status_kepegawaian || ''),
      data_source: 'IMPORT_EXCEL',
      is_active: true,
      created_at: ts,
      created_by: actor,
      updated_at: ts,
      updated_by: actor,
      version: 1
    };
  }
  if (processType === 'PENSIUN') {
    return {
      pegawai_id: pegawaiId || '',
      nip: String(fv.nip || ''),
      nama: String(fv.nama || ''),
      no_hp: String(fv.no_hp || ''),
      jenis_pemberhentian: String(fv.jenis_pemberhentian || ''),
      tmt_pensiun: String(fv.tmt_pensiun || ''),
      instansi_asal: String(fv.instansi_asal || ''),
      unit_kerja: String(fv.unit_kerja || ''),
      lksdm: String(fv.lksdm || ''),
      no_sk_pensiun: String(fv.no_sk_pensiun || ''),
      period_id: periodId,
      process_type: 'PENSIUN',
      source_record_id: '',
      keterangan: String(fv.keterangan || ''),
      record_status: APP_RECORD_STATUS.AKTIF,
      finalized_at: '',
      finalized_by: '',
      reopen_reason: '',
      data_source: 'IMPORT_MULTI',
      created_at: ts,
      created_by: actor,
      updated_at: ts,
      updated_by: actor,
      version: 1
    };
  }
  if (processType === 'MUTASI') {
    return {
      pegawai_id: pegawaiId || '',
      nip: String(fv.nip || ''),
      nama: String(fv.nama || ''),
      no_hp: String(fv.no_hp || ''),
      jabatan: String(fv.jabatan || ''),
      instansi_penerima: String(fv.instansi_penerima || ''),
      tmt_mutasi: String(fv.tmt_mutasi || ''),
      tmt_sk_pemberhentian: String(fv.tmt_sk_pemberhentian || ''),
      instansi_asal: String(fv.instansi_asal || ''),
      unit_kerja_existing: String(fv.unit_kerja_existing || ''),
      lksdm: String(fv.lksdm || ''),
      sk_mutasi_doc_id: '',
      sk_mutasi_url: String(fv.sk_mutasi_url || ''),
      period_id: periodId,
      process_type: 'MUTASI',
      source_record_id: '',
      keterangan: String(fv.keterangan || ''),
      record_status: APP_RECORD_STATUS.AKTIF,
      finalized_at: '',
      finalized_by: '',
      reopen_reason: '',
      data_source: 'IMPORT_EXCEL',
      created_at: ts,
      created_by: actor,
      updated_at: ts,
      updated_by: actor,
      version: 1
    };
  }
  return {
    pegawai_id: pegawaiId || '',
    nip: String(fv.nip || ''),
    nama: String(fv.nama || ''),
    no_hp: String(fv.no_hp || ''),
    jabatan: String(fv.jabatan || ''),
    jenis_kp: String(fv.jenis_kp || ''),
    tmt_kp: String(fv.tmt_kp || ''),
    golongan_lama: String(fv.golongan_lama || ''),
    golongan_baru: String(fv.golongan_baru || ''),
    instansi_asal: String(fv.instansi_asal || ''),
    unit_kerja: String(fv.unit_kerja || ''),
    lksdm: String(fv.lksdm || ''),
    no_sk_kp: String(fv.no_sk_kp || ''),
    sk_kp_doc_id: '',
    sk_kp_url: String(fv.sk_kp_url || ''),
    period_id: periodId,
    process_type: 'KP',
    source_record_id: '',
    keterangan: String(fv.keterangan || ''),
    record_status: APP_RECORD_STATUS.AKTIF,
    finalized_at: '',
    finalized_by: '',
    reopen_reason: '',
    data_source: 'IMPORT_EXCEL',
    created_at: ts,
    created_by: actor,
    updated_at: ts,
    updated_by: actor,
    version: 1
  };
}

/**
 * Membangun patch UPDATE minimal (hanya field bisnis yang benar-benar berubah/dipilih & tidak menyentuh kolom sistem/verifikasi).
 */
function buildUpdatePatchForImport_(entity, finalVals, liveRec, fieldDecisions, actor, ts, selectedFields) {
  var patch = { updated_at: ts, updated_by: actor };
  var hasFd = fieldDecisions && typeof fieldDecisions === 'object' && Object.keys(fieldDecisions).length > 0;
  var hasSel = Array.isArray(selectedFields) && selectedFields.length > 0;
  var selSet = {};
  if (hasSel) {
    for (var s = 0; s < selectedFields.length; s++) selSet[selectedFields[s]] = true;
  }
  for (var i = 0; i < entity.fields.length; i++) {
    var fName = entity.fields[i].name;
    if (fName === 'nip') continue;
    if (hasSel && !selSet[fName]) continue;
    if (hasFd && !Object.prototype.hasOwnProperty.call(fieldDecisions, fName)) {
      continue;
    }
    if (!Object.prototype.hasOwnProperty.call(finalVals, fName)) continue;
    var nextVal = finalVals[fName] === undefined || finalVals[fName] === null ? '' : String(finalVals[fName]).trim();
    var prevVal = liveRec[fName] === undefined || liveRec[fName] === null ? '' : String(liveRec[fName]).trim();
    if (nextVal !== '' && nextVal !== prevVal) {
      patch[fName] = nextVal;
    }
  }
  return patch;
}

/**
 * Mendeteksi period_id dominan dari daftar item untuk ringkasan IMPORT_LOG.
 */
function detectPrimaryPeriodFromItems_(items) {
  if (!Array.isArray(items)) return '';
  var counts = {};
  var best = '';
  var max = 0;
  for (var i = 0; i < items.length; i++) {
    var pid = items[i] && items[i].periodId;
    if (!pid) continue;
    counts[pid] = (counts[pid] || 0) + 1;
    if (counts[pid] > max) {
      max = counts[pid];
      best = pid;
    }
  }
  return best;
}
