/**
 * @fileoverview Mesin pencocokan (matching) dan penggabungan (merging) data import
 * multi-sumber Excel berdasarkan NIP dengan pelacakan asal data (provenance) & OPEN-04.
 *
 * Fase 6 — Import & Reconciliation · Modul 6.3 (Matching dan Merging Berdasarkan NIP)
 * Pemilik: Agent 07 — Import & Reconciliation Engineer
 *
 * Prinsip arsitektur & integritas data:
 * - 100% READ-ONLY terhadap DB_MUKESRA (melalui DB_Repository.gs).
 * - Tidak pernah mengubah data master, VERIFICATION_RECORDS, atau DOCUMENT_RECORDS.
 * - Nilai asli tiap sumber Excel tetap terjaga pada field provenance.
 * - Tidak pernah otomatis menimpa data Damus bila terdapat konflik nilai.
 */

/** @const {Object<string, string>} */
var IMPORT_ROW_STATUS = Object.freeze({
  NEW: 'NEW',
  MATCHED_SAME: 'MATCHED_SAME',
  CONFLICT: 'CONFLICT',
  NOT_FOUND_IN_DB: 'NOT_FOUND_IN_DB',
  DUPLICATE_IN_FILE: 'DUPLICATE_IN_FILE',
  DUPLICATE_CROSS_SOURCE: 'DUPLICATE_CROSS_SOURCE',
  INVALID: 'INVALID'
});

/** @const {Object<string, string>} */
var IMPORT_DECISIONS = Object.freeze({
  INSERT: 'INSERT',
  USE_DAMUS: 'USE_DAMUS',
  USE_INCOMING: 'USE_INCOMING',
  USE_CUSTOM_FIELDS: 'USE_CUSTOM_FIELDS',
  SKIP: 'SKIP',
  PENDING_RESOLUTION: 'PENDING_RESOLUTION'
});

/**
 * Mengambil snapshot read-only DB yang diperlukan untuk rekonsiliasi & validasi.
 *
 * @param {string} processType PEGAWAI | PENSIUN | MUTASI | KP.
 * @return {Object} dbContext terindeks.
 */
function loadImportReconciliationDbContext_(processType) {
  var entity = getImportTargetEntity(processType);
  var pegawaiRows = dbFindAll(APP_SHEET_NAMES.MASTER_PEGAWAI, { useCache: false });
  var pegawaiByNip = {};
  for (var p = 0; p < pegawaiRows.length; p++) {
    var pr = pegawaiRows[p];
    var pNip = String(pr.nip || '').trim();
    if (pNip) {
      pegawaiByNip[pNip] = pr;
    }
  }

  var targetByKey = {};
  var targetByNip = {};
  if (entity.targetSheet !== APP_SHEET_NAMES.MASTER_PEGAWAI) {
    var targetRows = dbFindAll(entity.targetSheet, { useCache: false });
    for (var t = 0; t < targetRows.length; t++) {
      var tr = targetRows[t];
      if (String(tr.record_status || '').toUpperCase() === APP_RECORD_STATUS.VOID) {
        continue;
      }
      var tNip = String(tr.nip || '').trim();
      var tPeriod = String(tr.period_id || '').trim();
      if (tNip) {
        targetByKey[tPeriod + '|' + tNip] = tr;
        if (!targetByNip[tNip]) {
          targetByNip[tNip] = [];
        }
        targetByNip[tNip].push(tr);
      }
    }
  }

  var periodRows = dbFindAll(APP_SHEET_NAMES.PERIODS, { useCache: false });
  var periodsById = {};
  for (var d = 0; d < periodRows.length; d++) {
    var pd = periodRows[d];
    if (pd && pd.period_id) {
      periodsById[String(pd.period_id).trim()] = pd;
    }
  }

  return {
    entity: entity,
    pegawaiByNip: pegawaiByNip,
    targetByKey: targetByKey,
    targetByNip: targetByNip,
    periodsById: periodsById
  };
}

/**
 * Mengembalikan nama field tanggal TMT utama untuk menghitung period_id.
 * @param {string} processType
 * @return {?string}
 */
function getImportPrimaryTmtField_(processType) {
  if (processType === 'PENSIUN') return 'tmt_pensiun';
  if (processType === 'MUTASI') return 'tmt_mutasi';
  if (processType === 'KP') return 'tmt_kp';
  return null;
}

/**
 * Memilih nilai pemenang lintas sumber untuk satu field dengan aturan OPEN-04 (PENSIUN).
 *
 * @param {string} processType
 * @param {string} fieldName
 * @param {Array<Object>} entries [{ sourceId, sourceRole, fileName, rowNumber, value }]
 * @return {{value: string, sourceId: string, sourceRole: string, hasConflict: boolean, resolutionNote: string}}
 */
function resolveCrossSourceFieldValue_(processType, fieldName, entries) {
  var nonEmpty = entries.filter(function (e) {
    return e && e.value !== undefined && e.value !== null && String(e.value).trim() !== '';
  });
  if (nonEmpty.length === 0) {
    return { value: '', sourceId: '', sourceRole: '', hasConflict: false, resolutionNote: '' };
  }
  if (nonEmpty.length === 1) {
    var singleIsEnrich = String(nonEmpty[0].sourceMode || 'PRIMARY').toUpperCase() === 'ENRICHMENT';
    return {
      value: String(nonEmpty[0].value),
      sourceId: nonEmpty[0].sourceId,
      sourceRole: nonEmpty[0].sourceRole,
      hasConflict: false,
      resolutionNote: singleIsEnrich ? ('ENRICHMENT:' + nonEmpty[0].sourceRole) : ''
    };
  }

  // Pisahkan sumber PRIMARY vs PENDUKUNG/ENRICHMENT (fill-empty-only: pendukung tidak pernah menimpa nilai utama).
  var primaryEntries = nonEmpty.filter(function (e) {
    var m = String(e.sourceMode || 'PRIMARY').toUpperCase();
    return m !== 'ENRICHMENT' && m !== 'PENDUKUNG';
  });
  var enrichmentEntries = nonEmpty.filter(function (e) {
    var m = String(e.sourceMode || 'PRIMARY').toUpperCase();
    return m === 'ENRICHMENT' || m === 'PENDUKUNG';
  });

  if (primaryEntries.length > 0) {
    var pFirst = String(primaryEntries[0].value).trim();
    if (primaryEntries.length === 1) {
      return {
        value: pFirst,
        sourceId: primaryEntries[0].sourceId,
        sourceRole: primaryEntries[0].sourceRole,
        hasConflict: false,
        resolutionNote: enrichmentEntries.length > 0 ? 'PRIMARY_KEPT' : ''
      };
    }
    var pAllEqual = true;
    for (var pi = 1; pi < primaryEntries.length; pi++) {
      if (String(primaryEntries[pi].value).trim() !== pFirst) {
        pAllEqual = false;
        break;
      }
    }
    if (pAllEqual) {
      return {
        value: pFirst,
        sourceId: primaryEntries[0].sourceId,
        sourceRole: primaryEntries[0].sourceRole,
        hasConflict: false,
        resolutionNote: 'IDENTICAL_CROSS_SOURCE'
      };
    }
    if (processType === 'PENSIUN' && Object.prototype.hasOwnProperty.call(IMPORT_OPEN04_PRIORITY, fieldName)) {
      var prioOrder = IMPORT_OPEN04_PRIORITY[fieldName];
      for (var p = 0; p < prioOrder.length; p++) {
        var winRole = prioOrder[p];
        for (var n = 0; n < primaryEntries.length; n++) {
          if (primaryEntries[n].sourceRole === winRole) {
            return {
              value: String(primaryEntries[n].value).trim(),
              sourceId: primaryEntries[n].sourceId,
              sourceRole: primaryEntries[n].sourceRole,
              hasConflict: false,
              resolutionNote: 'OPEN-04:' + winRole
            };
          }
        }
      }
    }
    // Prioritas urutan file PRIMARY: file PRIMARY urutan teratas menang otomatis; nilai kosong sudah dilewati di nonEmpty.
    return {
      value: pFirst,
      sourceId: primaryEntries[0].sourceId,
      sourceRole: primaryEntries[0].sourceRole,
      hasConflict: false,
      resolutionNote: 'PRIMARY_PRIORITY:' + primaryEntries[0].sourceId
    };
  }

  // Tidak ada nilai PRIMARY non-kosong -> isi dari ENRICHMENT (fill-empty-only).
  var eFirst = String(enrichmentEntries[0].value).trim();
  if (enrichmentEntries.length === 1) {
    return {
      value: eFirst,
      sourceId: enrichmentEntries[0].sourceId,
      sourceRole: enrichmentEntries[0].sourceRole,
      hasConflict: false,
      resolutionNote: 'ENRICHMENT:' + enrichmentEntries[0].sourceRole
    };
  }
  var eAllEqual = true;
  for (var ei = 1; ei < enrichmentEntries.length; ei++) {
    if (String(enrichmentEntries[ei].value).trim() !== eFirst) {
      eAllEqual = false;
      break;
    }
  }
  if (eAllEqual) {
    return {
      value: eFirst,
      sourceId: enrichmentEntries[0].sourceId,
      sourceRole: enrichmentEntries[0].sourceRole,
      hasConflict: false,
      resolutionNote: 'ENRICHMENT:' + enrichmentEntries[0].sourceRole
    };
  }
  if (processType === 'PENSIUN' && Object.prototype.hasOwnProperty.call(IMPORT_OPEN04_PRIORITY, fieldName)) {
    var ePrio = IMPORT_OPEN04_PRIORITY[fieldName];
    for (var ep = 0; ep < ePrio.length; ep++) {
      var eWin = ePrio[ep];
      for (var en = 0; en < enrichmentEntries.length; en++) {
        if (enrichmentEntries[en].sourceRole === eWin) {
          return {
            value: String(enrichmentEntries[en].value).trim(),
            sourceId: enrichmentEntries[en].sourceId,
            sourceRole: enrichmentEntries[en].sourceRole,
            hasConflict: false,
            resolutionNote: 'ENRICHMENT:' + eWin
          };
        }
      }
    }
  }
  return {
    value: eFirst,
    sourceId: enrichmentEntries[0].sourceId,
    sourceRole: enrichmentEntries[0].sourceRole,
    hasConflict: true,
    resolutionNote: 'CROSS_SOURCE_CONFLICT'
  };
}

/**
 * Menjalankan proses matching & merging multi-sumber Excel berdasarkan NIP (read-only).
 *
 * @param {string} processType PEGAWAI | PENSIUN | MUTASI | KP.
 * @param {Array<Object>} normalizedSources Daftar sumber hasil normalizeClientParsedSource / parseXlsxBase64Workbook.
 * @param {Object<string, Object<string, string>>} mappingsBySource Peta sourceId -> { sourceHeader: targetField }.
 * @param {Object=} options { dbContext?: Object }.
 * @return {Object} Hasil rekonsiliasi terstruktur.
 */
function reconcileImportSources(processType, normalizedSources, mappingsBySource, options) {
  var opts = (options && typeof options === 'object') ? options : {};
  var importMode = 'UPSERT';
  var syncExistingOnly = opts.syncExistingOnly === true;
  var selectedFieldsList = Array.isArray(opts.selectedFields) && opts.selectedFields.length > 0
    ? opts.selectedFields.map(function (f) { return String(f || '').trim(); }).filter(Boolean)
    : null;
  var selectedFieldsSet = null;
  if (selectedFieldsList) {
    selectedFieldsSet = { nip: true };
    for (var sfi = 0; sfi < selectedFieldsList.length; sfi++) {
      selectedFieldsSet[selectedFieldsList[sfi]] = true;
    }
  }
  var fieldSourcePrefs = (opts.fieldSourcePrefs && typeof opts.fieldSourcePrefs === 'object') ? opts.fieldSourcePrefs : null;
  var sourceDefaultsMap = (opts.sourceDefaults && typeof opts.sourceDefaults === 'object') ? opts.sourceDefaults : {};
  var fallbackPeriodId = String(opts.fallbackPeriodId || '').trim();
  var reviewFallbackValue = (typeof IMPORT_REVIEW_FALLBACK_VALUE !== 'undefined')
    ? IMPORT_REVIEW_FALLBACK_VALUE
    : 'Perlu Ditinjau';

  var entity = getImportTargetEntity(processType);
  var lookupColMap = (typeof IMPORT_MASTER_PEGAWAI_LOOKUP_MAP !== 'undefined' && IMPORT_MASTER_PEGAWAI_LOOKUP_MAP[entity.processType])
    ? IMPORT_MASTER_PEGAWAI_LOOKUP_MAP[entity.processType]
    : {};
  var dbPegawaiSourceId = (typeof IMPORT_DB_PEGAWAI_SOURCE_ID !== 'undefined')
    ? IMPORT_DB_PEGAWAI_SOURCE_ID
    : '__DB_MASTER_PEGAWAI__';
  var useMasterPegawaiLookup = false;
  if (entity.processType !== 'PEGAWAI') {
    useMasterPegawaiLookup = opts.useMasterPegawaiLookup !== undefined
      ? Boolean(opts.useMasterPegawaiLookup)
      : !syncExistingOnly;
  }
  var lookupFieldsSet = null;
  if (Array.isArray(opts.masterPegawaiLookupFields)) {
    lookupFieldsSet = {};
    for (var lfi = 0; lfi < opts.masterPegawaiLookupFields.length; lfi++) {
      var lfName = String(opts.masterPegawaiLookupFields[lfi] || '').trim();
      if (lfName) lookupFieldsSet[lfName] = true;
    }
  }
  var enabledLookupFields = [];
  if (entity.processType !== 'PEGAWAI') {
    var allLookupKeys = Object.keys(lookupColMap);
    for (var alk = 0; alk < allLookupKeys.length; alk++) {
      var lkName = allLookupKeys[alk];
      if (selectedFieldsSet && !selectedFieldsSet[lkName]) continue;
      var fPref = (fieldSourcePrefs && Array.isArray(fieldSourcePrefs[lkName]) && fieldSourcePrefs[lkName].length > 0)
        ? fieldSourcePrefs[lkName]
        : null;
      if (fPref) {
        if (fPref.indexOf(dbPegawaiSourceId) !== -1) {
          enabledLookupFields.push(lkName);
        }
      } else if (useMasterPegawaiLookup && (!lookupFieldsSet || lookupFieldsSet[lkName] === true)) {
        enabledLookupFields.push(lkName);
      }
    }
  }
  var dbCtx = opts.dbContext || loadImportReconciliationDbContext_(entity.processType);
  var fieldMetaMap = {};
  for (var fm = 0; fm < entity.fields.length; fm++) {
    fieldMetaMap[entity.fields[fm].name] = entity.fields[fm];
  }

  // Urutkan sumber: PRIMARY lebih dulu, lalu PENDUKUNG/ENRICHMENT; di dalam grup urut priorityOrder naik.
  var orderedSources = normalizedSources.map(function (src, idx) {
    var modeRaw = String(src.sourceMode || 'PRIMARY').trim().toUpperCase();
    var isEnrich = modeRaw === 'ENRICHMENT' || modeRaw === 'PENDUKUNG';
    var prio = Math.floor(Number(src.priorityOrder));
    return {
      src: src,
      idx: idx,
      isEnrich: isEnrich,
      prio: (isFinite(prio) && prio >= 1) ? prio : (idx + 1)
    };
  });
  orderedSources.sort(function (a, b) {
    if (a.isEnrich !== b.isEnrich) return a.isEnrich ? 1 : -1;
    if (a.prio !== b.prio) return a.prio - b.prio;
    return a.idx - b.idx;
  });

  var tmtField = getImportPrimaryTmtField_(entity.processType);
  var items = [];
  var itemSeq = 0;
  var hasEnrichmentSource = false;
  var hasPrimarySource = false;
  for (var sc = 0; sc < orderedSources.length; sc++) {
    if (orderedSources[sc].isEnrich) hasEnrichmentSource = true;
    else hasPrimarySource = true;
  }
  var enrichmentOrphanSkippedCount = 0;
  var syncNotFoundSkippedCount = 0;

  // Cek apakah ada sumber yang memetakan jenis_pemberhentian (untuk mencegah fallback 'Perlu Ditinjau' prematur pada batch multi-file).
  var hasAnyMappedJenisPemberhentian = false;
  if (entity.processType === 'PENSIUN') {
    for (var jpIdx = 0; jpIdx < orderedSources.length; jpIdx++) {
      var jpSrc = orderedSources[jpIdx].src;
      var jpId = jpSrc.sourceId || ('SRC-' + (jpIdx + 1));
      var jpRole = String(jpSrc.sourceRole || 'CUSTOM').toUpperCase();
      var jpMap = (mappingsBySource && mappingsBySource[jpId]) ? mappingsBySource[jpId] : {};
      var jpMapVals = Object.keys(jpMap).map(function (k) { return String(jpMap[k] || '').trim(); });
      if (jpMapVals.indexOf('jenis_pemberhentian') !== -1 || jpRole === 'NOMINATIF_PROYEKSI_BUP') {
        hasAnyMappedJenisPemberhentian = true;
        break;
      }
      var jpDef = sourceDefaultsMap[jpId];
      if (jpDef && String(jpDef.jenis_pemberhentian || '').trim() !== '') {
        hasAnyMappedJenisPemberhentian = true;
        break;
      }
    }
  }

  // Langkah 1: Ekstrak baris terpetakan per sumber dan deteksi duplikat dalam satu file.
  var groupedByNip = {};
  var nipOrder = [];

  for (var s = 0; s < orderedSources.length; s++) {
    var src = orderedSources[s].src;
    var srcId = src.sourceId || ('SRC-' + (s + 1));
    var srcRole = String(src.sourceRole || 'CUSTOM').toUpperCase();
    var srcMode = orderedSources[s].isEnrich ? 'ENRICHMENT' : 'PRIMARY';
    var srcMap = (mappingsBySource && mappingsBySource[srcId]) ? mappingsBySource[srcId] : {};

    // Inversi: targetField -> sourceHeader (filter selectedFields & fieldSourcePrefs bila ditentukan).
    var targetToCol = {};
    var mapKeys = Object.keys(srcMap);
    for (var mk = 0; mk < mapKeys.length; mk++) {
      var tf = String(srcMap[mapKeys[mk]] || '').trim();
      if (!tf) continue;
      if (selectedFieldsSet && !selectedFieldsSet[tf]) continue;
      if (tf !== 'nip' && fieldSourcePrefs && Array.isArray(fieldSourcePrefs[tf]) && fieldSourcePrefs[tf].length > 0) {
        if (fieldSourcePrefs[tf].indexOf(srcId) === -1) continue;
      }
      targetToCol[tf] = mapKeys[mk];
    }

    // Hitung kemunculan NIP ter-normalisasi di dalam satu file untuk deteksi DUPLICATE_IN_FILE.
    var nipRowOccurrences = {};
    var extractedRows = [];

    for (var r = 0; r < src.rows.length; r++) {
      var row = src.rows[r];
      var mappedValues = {};
      var rowFormulaErrors = Array.isArray(row.formulaErrors) ? row.formulaErrors.slice() : [];
      var mappedFormulaErrors = [];

      var tFields = Object.keys(targetToCol);
      for (var t = 0; t < tFields.length; t++) {
        var fName = tFields[t];
        var colName = targetToCol[fName];
        var rawCellVal = (row.values && Object.prototype.hasOwnProperty.call(row.values, colName))
          ? row.values[colName]
          : '';
        var strCellVal = (rawCellVal === undefined || rawCellVal === null) ? '' : String(rawCellVal).trim();

        // Konversi tanggal terpetakan ke ISO YYYY-MM-DD (menjaga raw saat error).
        if (fieldMetaMap[fName] && fieldMetaMap[fName].type === 'date' && strCellVal !== '') {
          var dRes = parseImportDateValue(strCellVal);
          mappedValues[fName] = dRes.valid ? dRes.isoDate : strCellVal;
        } else {
          mappedValues[fName] = strCellVal;
        }

        for (var fe = 0; fe < rowFormulaErrors.length; fe++) {
          if (rowFormulaErrors[fe].column === colName) {
            mappedFormulaErrors.push({
              field: fName,
              column: colName,
              token: rowFormulaErrors[fe].token
            });
          }
        }
      }

      var rawNip = targetToCol.nip
        ? ((row.values && Object.prototype.hasOwnProperty.call(row.values, targetToCol.nip)) ? row.values[targetToCol.nip] : '')
        : '';
      var nipCheck = normalizeNipText(rawNip);

      // Nilai tetap / default statis per file (mis. jenis_pemberhentian = BUP pada profil Nominatif Proyeksi BUP).
      var rowStaticDefaults = {};
      var srcDefaultObj = (sourceDefaultsMap[srcId] && typeof sourceDefaultsMap[srcId] === 'object')
        ? sourceDefaultsMap[srcId]
        : null;
      if (srcDefaultObj) {
        var sdKeys = Object.keys(srcDefaultObj);
        for (var sdk = 0; sdk < sdKeys.length; sdk++) {
          var sdField = sdKeys[sdk];
          if (!fieldMetaMap[sdField] || sdField === 'nip') continue;
          if (selectedFieldsSet && !selectedFieldsSet[sdField]) continue;
          var sdVal = String(srcDefaultObj[sdField] === undefined || srcDefaultObj[sdField] === null ? '' : srcDefaultObj[sdField]).trim();
          if (sdVal === '') continue;
          var curMapped = (mappedValues[sdField] === undefined || mappedValues[sdField] === null) ? '' : String(mappedValues[sdField]).trim();
          if (curMapped === '') {
            mappedValues[sdField] = sdVal;
            rowStaticDefaults[sdField] = {
              value: sdVal,
              origin: 'EXPLICIT_DEFAULT',
              fileName: src.fileName,
              sourceId: srcId
            };
          }
        }
      }

      if (entity.processType === 'PENSIUN'
        && srcMode === 'PRIMARY'
        && !targetToCol.jenis_pemberhentian
        && (!selectedFieldsSet || selectedFieldsSet.jenis_pemberhentian)
        && (!mappedValues.jenis_pemberhentian || String(mappedValues.jenis_pemberhentian).trim() === '')) {
        if (srcRole === 'NOMINATIF_PROYEKSI_BUP') {
          mappedValues.jenis_pemberhentian = 'BUP';
          rowStaticDefaults.jenis_pemberhentian = {
            value: 'BUP',
            origin: 'PROFILE_BUP_DEFAULT',
            fileName: src.fileName,
            sourceId: srcId
          };
        } else if (!hasAnyMappedJenisPemberhentian) {
          // Aturan ketat: jangan pernah auto-set BUP untuk file non-Nominatif Proyeksi BUP.
          mappedValues.jenis_pemberhentian = reviewFallbackValue;
          rowStaticDefaults.jenis_pemberhentian = {
            value: reviewFallbackValue,
            origin: 'UNMAPPED_REVIEW_FALLBACK',
            fileName: src.fileName,
            sourceId: srcId
          };
        }
      }

      var entry = {
        sourceId: srcId,
        sourceRole: srcRole,
        sourceMode: srcMode,
        fileName: src.fileName,
        sheetName: src.sheetName,
        excelRowNumber: row.excelRowNumber,
        rawNip: nipCheck.raw,
        normalizedNip: nipCheck.normalized,
        nipCheck: nipCheck,
        values: mappedValues,
        staticDefaults: rowStaticDefaults,
        mappedFormulaErrors: mappedFormulaErrors
      };
      extractedRows.push(entry);

      if (nipCheck.valid) {
        if (!nipRowOccurrences[nipCheck.normalized]) {
          nipRowOccurrences[nipCheck.normalized] = [];
        }
        nipRowOccurrences[nipCheck.normalized].push(row.excelRowNumber);
      }
    }

    for (var er = 0; er < extractedRows.length; er++) {
      var ex = extractedRows[er];
      if (!ex.nipCheck.valid) {
        if (hasPrimarySource && srcMode === 'ENRICHMENT') {
          enrichmentOrphanSkippedCount += 1;
          continue;
        }
        itemSeq += 1;
        items.push({
          itemId: 'ITM-' + itemSeq,
          status: IMPORT_ROW_STATUS.INVALID,
          nip: ex.normalizedNip || ex.rawNip,
          rawNip: ex.rawNip,
          nama: ex.values.nama || '',
          periodId: '',
          isCrossSourceMerged: false,
          sourceRefs: [{
            sourceId: ex.sourceId,
            sourceRole: ex.sourceRole,
            fileName: ex.fileName,
            sheetName: ex.sheetName,
            excelRowNumber: ex.excelRowNumber
          }],
          provenance: buildSingleSourceProvenance_(ex),
          incomingValues: ex.values,
          damusValues: null,
          existingRecordId: null,
          existingVersion: null,
          existingRecordStatus: null,
          isLockedFinal: false,
          pegawaiExistsInMaster: false,
          pegawaiId: '',
          fieldDiffs: [],
          crossSourceConflicts: [],
          policyNotes: [],
          formulaErrors: ex.mappedFormulaErrors,
          validationErrors: [{
            field: 'nip',
            code: ex.nipCheck.issueCode || 'INVALID_NIP',
            message: ex.nipCheck.issueMessage || 'NIP tidak valid.'
          }],
          validationWarnings: [],
          decision: IMPORT_DECISIONS.SKIP,
          fieldDecisions: {},
          finalValues: ex.values
        });
        continue;
      }

      var occ = nipRowOccurrences[ex.normalizedNip];
      if (occ && occ.length > 1) {
        if (hasPrimarySource && srcMode === 'ENRICHMENT') {
          // Pada file PENDUKUNG, duplikat NIP cukup digabung sebagai lookup tanpa memblokir batch PRIMARY.
          if (!groupedByNip[ex.normalizedNip]) {
            groupedByNip[ex.normalizedNip] = [];
            nipOrder.push(ex.normalizedNip);
          }
          groupedByNip[ex.normalizedNip].push(ex);
          continue;
        }
        itemSeq += 1;
        items.push({
          itemId: 'ITM-' + itemSeq,
          status: IMPORT_ROW_STATUS.DUPLICATE_IN_FILE,
          nip: ex.normalizedNip,
          rawNip: ex.rawNip,
          nama: ex.values.nama || '',
          periodId: '',
          isCrossSourceMerged: false,
          duplicateRows: occ.slice(),
          sourceRefs: [{
            sourceId: ex.sourceId,
            sourceRole: ex.sourceRole,
            fileName: ex.fileName,
            sheetName: ex.sheetName,
            excelRowNumber: ex.excelRowNumber
          }],
          provenance: buildSingleSourceProvenance_(ex),
          incomingValues: ex.values,
          damusValues: null,
          existingRecordId: null,
          existingVersion: null,
          existingRecordStatus: null,
          isLockedFinal: false,
          pegawaiExistsInMaster: Boolean(dbCtx.pegawaiByNip[ex.normalizedNip]),
          pegawaiId: dbCtx.pegawaiByNip[ex.normalizedNip] ? dbCtx.pegawaiByNip[ex.normalizedNip].pegawai_id : '',
          fieldDiffs: [],
          crossSourceConflicts: [],
          policyNotes: [],
          formulaErrors: ex.mappedFormulaErrors,
          validationErrors: [{
            field: 'nip',
            code: 'DUPLICATE_IN_FILE',
            message: 'NIP ' + ex.normalizedNip + ' muncul ' + occ.length + ' kali dalam file "' + ex.fileName + '" (baris: ' + occ.join(', ') + ').'
          }],
          validationWarnings: [],
          decision: IMPORT_DECISIONS.SKIP,
          fieldDecisions: {},
          finalValues: ex.values
        });
        continue;
      }

      if (!groupedByNip[ex.normalizedNip]) {
        groupedByNip[ex.normalizedNip] = [];
        nipOrder.push(ex.normalizedNip);
      }
      groupedByNip[ex.normalizedNip].push(ex);
    }
  }

  // Langkah 2: Merging per NIP lintas sumber & matching ke database Damus.
  for (var ni = 0; ni < nipOrder.length; ni++) {
    var nip = nipOrder[ni];
    var group = groupedByNip[nip];
    var primaryRows = [];
    var enrichmentRows = [];
    for (var gr = 0; gr < group.length; gr++) {
      if (group[gr].sourceMode === 'ENRICHMENT') enrichmentRows.push(group[gr]);
      else primaryRows.push(group[gr]);
    }

    // Jika batch memiliki sumber PRIMARY, NIP yang HANYA ada di file ENRICHMENT dilewati bersih (orphan).
    if (hasPrimarySource && primaryRows.length === 0 && enrichmentRows.length > 0) {
      enrichmentOrphanSkippedCount += 1;
      continue;
    }

    var isCrossSourcePrimary = primaryRows.length > 1;
    var isCrossSource = group.length > 1;
    var provenance = {};
    var sourceRefs = [];
    var formulaErrorsAll = [];

    for (var g = 0; g < group.length; g++) {
      var ge = group[g];
      sourceRefs.push({
        sourceId: ge.sourceId,
        sourceRole: ge.sourceRole,
        sourceMode: ge.sourceMode,
        fileName: ge.fileName,
        sheetName: ge.sheetName,
        excelRowNumber: ge.excelRowNumber,
        rawNip: ge.rawNip
      });
      if (ge.mappedFormulaErrors.length > 0) {
        formulaErrorsAll = formulaErrorsAll.concat(ge.mappedFormulaErrors);
      }
      var vKeys = Object.keys(ge.values);
      for (var vk = 0; vk < vKeys.length; vk++) {
        var f = vKeys[vk];
        if (!provenance[f]) provenance[f] = [];
        provenance[f].push({
          sourceId: ge.sourceId,
          sourceRole: ge.sourceRole,
          sourceMode: ge.sourceMode,
          fileName: ge.fileName,
          rowNumber: ge.excelRowNumber,
          value: ge.values[f],
          staticDefaultMeta: (ge.staticDefaults && ge.staticDefaults[f]) ? ge.staticDefaults[f] : null
        });
      }
    }

    var mergedValues = { nip: nip };
    var crossSourceConflicts = [];
    var policyNotes = [];
    var enrichedFields = [];
    var itemStaticDefaults = {};
    var provFields = Object.keys(provenance);
    for (var pf = 0; pf < provFields.length; pf++) {
      var fld = provFields[pf];
      if (fld === 'nip') continue;
      var resolved = resolveCrossSourceFieldValue_(entity.processType, fld, provenance[fld]);
      mergedValues[fld] = resolved.value;
      var winningProv = null;
      for (var wp = 0; wp < provenance[fld].length; wp++) {
        var pv = provenance[fld][wp];
        if (pv.sourceId === resolved.sourceId && String(pv.value === undefined || pv.value === null ? '' : pv.value).trim() === String(resolved.value || '').trim()) {
          winningProv = pv;
          break;
        }
      }
      if (winningProv && winningProv.staticDefaultMeta) {
        itemStaticDefaults[fld] = winningProv.staticDefaultMeta;
        if (winningProv.staticDefaultMeta.origin === 'UNMAPPED_REVIEW_FALLBACK') {
          policyNotes.push('Kolom "' + fld + '" tidak tersedia pada "' + winningProv.staticDefaultMeta.fileName + '" & belum dipilih nilai statis; ditandai "' + winningProv.staticDefaultMeta.value + '".');
        } else {
          policyNotes.push('Field "' + fld + '" menggunakan Nilai Default File: ' + winningProv.staticDefaultMeta.value + ' ("' + winningProv.staticDefaultMeta.fileName + '").');
        }
      }
      if (resolved.resolutionNote && resolved.resolutionNote.indexOf('OPEN-04:') === 0) {
        policyNotes.push('Field "' + fld + '" menggunakan prioritas ' + resolved.resolutionNote + '.');
      } else if (resolved.resolutionNote && resolved.resolutionNote.indexOf('ENRICHMENT:') === 0) {
        enrichedFields.push(fld);
        policyNotes.push('Field "' + fld + '" dilengkapi dari ' + resolved.resolutionNote + '.');
      }
      if (resolved.hasConflict) {
        crossSourceConflicts.push({
          field: fld,
          label: fieldMetaMap[fld] ? fieldMetaMap[fld].label : fld,
          options: provenance[fld].filter(function (x) { return String(x.value || '').trim() !== ''; })
        });
      }
    }

    var enrichmentStatus = null;
    if (hasEnrichmentSource) {
      if (enrichmentRows.length === 0) {
        enrichmentStatus = 'NOT_FOUND_IN_ENRICHMENT';
      } else if (enrichedFields.length > 0) {
        enrichmentStatus = 'ENRICHED';
      } else {
        enrichmentStatus = 'PRIMARY_KEPT';
      }
    }

    // Read-only batch lookup dari MASTER_PEGAWAI untuk proses Pensiun/Mutasi/KP.
    // Prioritas pengisian: 1. PRIMARY -> 2. PENDUKUNG -> 3. Database Master Pegawai.
    var masterPeg = dbCtx.pegawaiByNip[nip] || null;
    var dbPegawaiLookupFields = [];
    var dbPegawaiLookupStatus = null;
    if (entity.processType !== 'PEGAWAI' && enabledLookupFields.length > 0) {
      if (!masterPeg) {
        dbPegawaiLookupStatus = 'NOT_FOUND_IN_MASTER_PEGAWAI';
        policyNotes.push('NIP belum ada di Master Pegawai; kolom lookup dibiarkan kosong.');
      } else {
        for (var dl = 0; dl < enabledLookupFields.length; dl++) {
          var targetField = enabledLookupFields[dl];
          var srcPegCol = lookupColMap[targetField];
          var currentVal = (mergedValues[targetField] === undefined || mergedValues[targetField] === null)
            ? ''
            : String(mergedValues[targetField]).trim();
          var pegVal = (srcPegCol && masterPeg[srcPegCol] !== undefined && masterPeg[srcPegCol] !== null)
            ? String(masterPeg[srcPegCol]).trim()
            : '';
          if (currentVal === '' && pegVal !== '') {
            mergedValues[targetField] = pegVal;
            dbPegawaiLookupFields.push(targetField);
            if (!provenance[targetField]) provenance[targetField] = [];
            provenance[targetField].push({
              sourceId: dbPegawaiSourceId,
              sourceRole: 'DB_MASTER_PEGAWAI',
              sourceMode: 'DB_LOOKUP',
              fileName: 'Database Master Pegawai',
              rowNumber: 0,
              value: pegVal
            });
            policyNotes.push('Field "' + targetField + '" dilengkapi otomatis dari Database Master Pegawai.');
          }
        }
        dbPegawaiLookupStatus = dbPegawaiLookupFields.length > 0
          ? 'MATCHED_ENRICHED'
          : 'MATCHED_PRIMARY_KEPT';
      }
    }

    // Turunkan period_id dari kolom TMT utama.
    var periodId = '';
    if (tmtField && mergedValues[tmtField]) {
      var tmtCheck = validateIsoDate(mergedValues[tmtField], false, tmtField);
      if (tmtCheck.valid && tmtCheck.value) {
        periodId = derivePeriodIdFromTmt(tmtCheck.value);
      }
    }

    // Matching ke record DB eksisting (bedakan aturan lintas periode: PENSIUN vs MUTASI/KP).
    var existingRecord = null;
    var isTmtRevision = false;
    var existingPeriodId = '';
    var targetPeriodId = periodId;
    var isLockedSourcePeriod = false;
    var otherPeriodIds = [];
    if (entity.processType === 'PEGAWAI') {
      existingRecord = masterPeg;
    } else if (periodId) {
      existingRecord = dbCtx.targetByKey[periodId + '|' + nip] || null;
      if (!existingRecord && dbCtx.targetByNip && dbCtx.targetByNip[nip] && dbCtx.targetByNip[nip].length > 0) {
        var otherRecs = dbCtx.targetByNip[nip];
        if (entity.processType === 'PENSIUN') {
          // Satu pegawai umumnya pensiun satu kali -> beda bulan TMT dianggap revisi jadwal TMT.
          var picked = otherRecs[otherRecs.length - 1];
          for (var opi = otherRecs.length - 1; opi >= 0; opi--) {
            if (String(otherRecs[opi].record_status || '').toUpperCase() !== APP_RECORD_STATUS.FINAL) {
              picked = otherRecs[opi];
              break;
            }
          }
          existingRecord = picked;
          isTmtRevision = true;
          existingPeriodId = String(picked.period_id || '').trim();
          targetPeriodId = periodId;
          if (existingPeriodId && dbCtx.periodsById && dbCtx.periodsById[existingPeriodId]) {
            var srcPerStatus = String(dbCtx.periodsById[existingPeriodId].period_status || '').toUpperCase();
            if (APP_MUTABLE_PERIOD_STATUSES.indexOf(srcPerStatus) === -1) {
              isLockedSourcePeriod = true;
            }
          }
          if (!isLockedSourcePeriod && existingPeriodId && typeof evaluateDataPeriodMutability_ === 'function') {
            try {
              var srcMut = evaluateDataPeriodMutability_(existingPeriodId, { allowOutsideActiveIfUnregistered: true });
              if (srcMut && srcMut.allowed === false) {
                isLockedSourcePeriod = true;
              }
            } catch (eSrcMut) {
              // Pertahankan status dari periodsById bila evaluasi gagal di mock parsial.
            }
          }
          policyNotes.push('Revisi TMT Pensiun terdeteksi: periode berubah dari ' + (existingPeriodId || '-') + ' ke ' + periodId + '.');
        } else {
          // MUTASI & KP: pegawai wajar mengalami mutasi/KP berkali-kali -> tetap Transaksi Baru (NEW).
          var seenOther = {};
          for (var mri = 0; mri < otherRecs.length; mri++) {
            var mrPid = String(otherRecs[mri].period_id || '').trim();
            if (mrPid && mrPid !== periodId && !seenOther[mrPid]) {
              seenOther[mrPid] = true;
              otherPeriodIds.push(mrPid);
            }
          }
          if (otherPeriodIds.length > 0) {
            policyNotes.push('NIP sudah terdaftar di periode lain: ' + otherPeriodIds.join(', ') + ' (diproses sebagai transaksi baru).');
          }
        }
      }
    } else if (syncExistingOnly && dbCtx.targetByNip && dbCtx.targetByNip[nip] && dbCtx.targetByNip[nip].length > 0) {
      var matchesByNip = dbCtx.targetByNip[nip];
      if (fallbackPeriodId) {
        for (var mb = 0; mb < matchesByNip.length; mb++) {
          if (String(matchesByNip[mb].period_id || '') === fallbackPeriodId) {
            existingRecord = matchesByNip[mb];
            break;
          }
        }
      }
      if (!existingRecord) {
        existingRecord = matchesByNip[matchesByNip.length - 1];
      }
      if (existingRecord && existingRecord.period_id) {
        periodId = String(existingRecord.period_id);
        existingPeriodId = periodId;
        targetPeriodId = periodId;
      }
    }
    if (existingRecord && !existingPeriodId && existingRecord.period_id) {
      existingPeriodId = String(existingRecord.period_id);
    }

    var existingDataSource = existingRecord
      ? String(existingRecord.data_source || '').trim().toUpperCase()
      : '';
    var isManualOrigin = existingDataSource === 'MANUAL' || existingDataSource === 'MANUAL_EDITED';

    var isLockedFinal = Boolean(
      existingRecord && String(existingRecord.record_status || '').toUpperCase() === APP_RECORD_STATUS.FINAL
    );

    var damusValues = null;
    var fieldDiffs = [];
    var hasDbConflict = false;
    if (existingRecord) {
      damusValues = {};
      for (var dIdx = 0; dIdx < entity.fields.length; dIdx++) {
        var fMeta = entity.fields[dIdx];
        var fKey = fMeta.name;
        var dbVal = existingRecord[fKey] !== undefined && existingRecord[fKey] !== null
          ? String(existingRecord[fKey]).trim()
          : '';
        damusValues[fKey] = dbVal;

        if (Object.prototype.hasOwnProperty.call(mergedValues, fKey)) {
          var incVal = String(mergedValues[fKey] === undefined || mergedValues[fKey] === null ? '' : mergedValues[fKey]).trim();
          var changed = incVal !== '' && incVal !== dbVal;
          if (changed) {
            hasDbConflict = true;
          }
          var effSourceTag = itemStaticDefaults[fKey]
            ? ('Default File: ' + itemStaticDefaults[fKey].value)
            : (dbPegawaiLookupFields.indexOf(fKey) !== -1 ? 'DB Pegawai' : '');
          fieldDiffs.push({
            field: fKey,
            label: fMeta.label,
            dbValue: dbVal,
            incomingValue: incVal,
            changed: changed,
            sourceTag: effSourceTag,
            crossSourceOptions: (provenance[fKey] || []).filter(function (o) { return String(o.value || '').trim() !== ''; }),
            hasCrossSourceConflict: crossSourceConflicts.some(function (c) { return c.field === fKey; })
          });
        }
      }
    } else {
      for (var nIdx = 0; nIdx < entity.fields.length; nIdx++) {
        var nfMeta = entity.fields[nIdx];
        var nfKey = nfMeta.name;
        if (Object.prototype.hasOwnProperty.call(mergedValues, nfKey)) {
          var newSourceTag = itemStaticDefaults[nfKey]
            ? ('Default File: ' + itemStaticDefaults[nfKey].value)
            : (dbPegawaiLookupFields.indexOf(nfKey) !== -1 ? 'DB Pegawai' : '');
          fieldDiffs.push({
            field: nfKey,
            label: nfMeta.label,
            dbValue: '',
            incomingValue: String(mergedValues[nfKey] || '').trim(),
            changed: String(mergedValues[nfKey] || '').trim() !== '',
            sourceTag: newSourceTag,
            crossSourceOptions: (provenance[nfKey] || []).filter(function (o) { return String(o.value || '').trim() !== ''; }),
            hasCrossSourceConflict: crossSourceConflicts.some(function (c) { return c.field === nfKey; })
          });
        }
      }
    }

    itemSeq += 1;
    var isLargeBatch = nipOrder.length > 500;
    var item = {
      itemId: 'ITM-' + itemSeq,
      status: IMPORT_ROW_STATUS.NEW,
      nip: nip,
      rawNip: group[0].rawNip,
      nama: mergedValues.nama || (existingRecord ? existingRecord.nama : '') || '',
      periodId: periodId,
      isCrossSourceMerged: isCrossSource,
      enrichmentStatus: enrichmentStatus,
      enrichedFields: enrichedFields,
      dbPegawaiLookupStatus: dbPegawaiLookupStatus,
      dbPegawaiLookupFields: dbPegawaiLookupFields,
      staticDefaultFields: itemStaticDefaults,
      sourceRefs: isLargeBatch ? sourceRefs.slice(0, 2) : sourceRefs,
      provenance: (isLargeBatch && crossSourceConflicts.length === 0) ? {} : provenance,
      incomingValues: mergedValues,
      damusValues: damusValues,
      existingRecordId: existingRecord
        ? (entity.processType === 'PEGAWAI' ? existingRecord.pegawai_id : existingRecord.record_id)
        : null,
      existingVersion: existingRecord ? (Number(existingRecord.version) || 1) : null,
      existingRecordStatus: existingRecord ? (existingRecord.record_status || '') : null,
      existingDataSource: existingDataSource,
      isManualOrigin: isManualOrigin,
      isTmtRevision: isTmtRevision,
      existingPeriodId: existingPeriodId,
      targetPeriodId: targetPeriodId,
      isLockedSourcePeriod: isLockedSourcePeriod,
      otherPeriodIds: otherPeriodIds,
      isLockedFinal: isLockedFinal,
      pegawaiExistsInMaster: Boolean(masterPeg),
      pegawaiId: masterPeg ? masterPeg.pegawai_id : '',
      fieldDiffs: (isLargeBatch && !existingRecord && crossSourceConflicts.length === 0) ? [] : fieldDiffs,
      crossSourceConflicts: crossSourceConflicts,
      policyNotes: (isLargeBatch && crossSourceConflicts.length === 0) ? [] : policyNotes,
      formulaErrors: formulaErrorsAll,
      validationErrors: [],
      validationWarnings: [],
      decision: IMPORT_DECISIONS.PENDING_RESOLUTION,
      fieldDecisions: {},
      finalValues: cloneImportShallow_(mergedValues)
    };

    // Validasi aturan field & periode (Modul 6.4 validator).
    var valRes = validateReconciledItem(item, entity.processType, dbCtx, {
      importMode: importMode,
      syncExistingOnly: syncExistingOnly,
      selectedFields: selectedFieldsList
    });
    item.validationErrors = valRes.errors;
    item.validationWarnings = valRes.warnings;

    // Klasifikasi status akhir baris (pertahankan kompatibilitas DUPLICATE_CROSS_SOURCE untuk multi-PRIMARY).
    if (syncExistingOnly && !existingRecord) {
      syncNotFoundSkippedCount += 1;
      item.syncNotFound = true;
      item.status = IMPORT_ROW_STATUS.NOT_FOUND_IN_DB;
      item.decision = IMPORT_DECISIONS.SKIP;
      item.policyNotes.push('NIP tidak ditemukan di database; dilewati karena opsi "Hanya perbarui data NIP yang sudah ada" aktif.');
    } else if (!valRes.valid) {
      item.status = IMPORT_ROW_STATUS.INVALID;
      item.decision = IMPORT_DECISIONS.SKIP;
    } else if (isTmtRevision) {
      item.status = IMPORT_ROW_STATUS.CONFLICT;
      if (isLockedFinal || isLockedSourcePeriod) {
        item.decision = IMPORT_DECISIONS.SKIP;
      } else {
        // Default revisi TMT Pensiun: Pindahkan TMT & sinkronkan period_id + VERIFICATION_RECORDS.
        item.decision = IMPORT_DECISIONS.USE_INCOMING;
      }
    } else if (crossSourceConflicts.length > 0 || hasDbConflict) {
      item.status = IMPORT_ROW_STATUS.CONFLICT;
      if (isLockedFinal || isLockedSourcePeriod) {
        item.decision = IMPORT_DECISIONS.SKIP;
      } else if (crossSourceConflicts.length === 0) {
        // Alur tunggal Upsert Non-Destructive: otomatis gunakan data file terbaru (tetap tampil badge & bisa di-override di Langkah 3).
        item.decision = IMPORT_DECISIONS.USE_INCOMING;
      } else {
        item.decision = IMPORT_DECISIONS.PENDING_RESOLUTION;
      }
    } else if (existingRecord) {
      item.status = IMPORT_ROW_STATUS.MATCHED_SAME;
      item.decision = IMPORT_DECISIONS.SKIP;
    } else if (isCrossSourcePrimary) {
      item.status = IMPORT_ROW_STATUS.DUPLICATE_CROSS_SOURCE;
      item.decision = IMPORT_DECISIONS.INSERT;
    } else {
      item.status = IMPORT_ROW_STATUS.NEW;
      item.decision = IMPORT_DECISIONS.INSERT;
    }

    items.push(item);
  }

  return buildReconciliationEnvelope_(entity, items, {
    importMode: importMode,
    syncExistingOnly: syncExistingOnly,
    selectedFields: selectedFieldsList,
    useMasterPegawaiLookup: useMasterPegawaiLookup,
    sourceDefaults: sourceDefaultsMap,
    ignoreErrorsMode: false,
    enrichmentOrphanSkippedCount: enrichmentOrphanSkippedCount,
    syncNotFoundSkippedCount: syncNotFoundSkippedCount
  });
}

/**
 * Helper provenance untuk satu baris sumber.
 * @param {Object} ex
 * @return {Object}
 */
function buildSingleSourceProvenance_(ex) {
  var prov = {};
  var keys = Object.keys(ex.values || {});
  for (var i = 0; i < keys.length; i++) {
    prov[keys[i]] = [{
      sourceId: ex.sourceId,
      sourceRole: ex.sourceRole,
      fileName: ex.fileName,
      rowNumber: ex.excelRowNumber,
      value: ex.values[keys[i]]
    }];
  }
  return prov;
}

/**
 * Salin dangkal objek nilai.
 * @param {Object} obj
 * @return {Object}
 */
function cloneImportShallow_(obj) {
  var out = {};
  if (!obj || typeof obj !== 'object') return out;
  var keys = Object.keys(obj);
  for (var i = 0; i < keys.length; i++) {
    out[keys[i]] = obj[keys[i]];
  }
  return out;
}

/**
 * Menghitung ulang ringkasan statistik & daftar konflik/duplikat/error.
 *
 * @param {Object} entity Definisi entitas dari IMPORT_TARGET_ENTITIES.
 * @param {Array<Object>} items Daftar item hasil rekonsiliasi.
 * @return {Object}
 */
function buildReconciliationEnvelope_(entity, items, extraMeta) {
  var extra = (extraMeta && typeof extraMeta === 'object') ? extraMeta : {};
  var summary = {
    totalRows: items.length,
    newCount: 0,
    matchedSameCount: 0,
    conflictCount: 0,
    duplicateInFileCount: 0,
    duplicateCrossSourceCount: 0,
    invalidCount: 0,
    validCount: 0,
    reviewCount: 0,
    remainingConflicts: 0,
    unresolvedDuplicates: 0,
    readyToInsertCount: 0,
    readyToUpdateCount: 0,
    skippedCount: 0,
    lockedFinalCount: 0,
    tmtRevisionCount: 0,
    manualOriginCount: 0,
    notFoundInDbCount: 0,
    enrichedCount: 0,
    primaryOnlyCount: 0,
    dbPegawaiEnrichedCount: 0,
    dbPegawaiNotFoundCount: 0,
    staticDefaultCount: 0,
    needsReviewCategoryCount: 0,
    enrichmentOrphanSkippedCount: Number(extra.enrichmentOrphanSkippedCount) || 0,
    syncNotFoundSkippedCount: Number(extra.syncNotFoundSkippedCount) || 0,
    ignoredErrorsCount: 0
  };

  var conflicts = [];
  var duplicates = [];
  var errors = [];

  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    if (it.isLockedFinal) summary.lockedFinalCount += 1;
    if (it.isTmtRevision) summary.tmtRevisionCount += 1;
    if (it.isManualOrigin) summary.manualOriginCount += 1;
    if (it.enrichmentStatus === 'ENRICHED') summary.enrichedCount += 1;
    else if (it.enrichmentStatus === 'NOT_FOUND_IN_ENRICHMENT') summary.primaryOnlyCount += 1;
    if (it.dbPegawaiLookupStatus === 'MATCHED_ENRICHED') summary.dbPegawaiEnrichedCount += 1;
    else if (it.dbPegawaiLookupStatus === 'NOT_FOUND_IN_MASTER_PEGAWAI') summary.dbPegawaiNotFoundCount += 1;
    if (it.staticDefaultFields && Object.keys(it.staticDefaultFields).length > 0) {
      summary.staticDefaultCount += 1;
      if (it.staticDefaultFields.jenis_pemberhentian && it.staticDefaultFields.jenis_pemberhentian.origin === 'UNMAPPED_REVIEW_FALLBACK') {
        summary.needsReviewCategoryCount += 1;
      }
    }

    if (it.status === IMPORT_ROW_STATUS.NEW) {
      summary.newCount += 1;
      summary.validCount += 1;
    } else if (it.status === IMPORT_ROW_STATUS.MATCHED_SAME) {
      summary.matchedSameCount += 1;
      summary.validCount += 1;
    } else if (it.status === IMPORT_ROW_STATUS.NOT_FOUND_IN_DB) {
      summary.notFoundInDbCount += 1;
    } else if (it.status === IMPORT_ROW_STATUS.DUPLICATE_CROSS_SOURCE) {
      summary.duplicateCrossSourceCount += 1;
      summary.validCount += 1;
      duplicates.push({ itemId: it.itemId, nip: it.nip, nama: it.nama, status: it.status, sourceRefs: it.sourceRefs });
    } else if (it.status === IMPORT_ROW_STATUS.DUPLICATE_IN_FILE) {
      summary.duplicateInFileCount += 1;
      duplicates.push({ itemId: it.itemId, nip: it.nip, nama: it.nama, status: it.status, duplicateRows: it.duplicateRows, sourceRefs: it.sourceRefs });
      if (it.decision === IMPORT_DECISIONS.PENDING_RESOLUTION) summary.unresolvedDuplicates += 1;
    } else if (it.status === IMPORT_ROW_STATUS.CONFLICT) {
      summary.conflictCount += 1;
      summary.reviewCount += 1;
      conflicts.push({
        itemId: it.itemId,
        nip: it.nip,
        nama: it.nama,
        periodId: it.periodId,
        isLockedFinal: it.isLockedFinal,
        decision: it.decision,
        fieldDiffs: it.fieldDiffs.filter(function (d) { return d.changed || d.hasCrossSourceConflict; }),
        crossSourceConflicts: it.crossSourceConflicts
      });
      if (!it.isLockedFinal && !it.isLockedSourcePeriod && it.decision === IMPORT_DECISIONS.PENDING_RESOLUTION) {
        summary.remainingConflicts += 1;
      }
    } else if (it.status === IMPORT_ROW_STATUS.INVALID) {
      summary.invalidCount += 1;
      if (it.ignoredError === true && it.decision !== IMPORT_DECISIONS.SKIP) {
        summary.ignoredErrorsCount += 1;
      }
      errors.push({ itemId: it.itemId, nip: it.nip, nama: it.nama, errors: it.validationErrors, sourceRefs: it.sourceRefs });
    } else if (it.status === IMPORT_ROW_STATUS.DUPLICATE_IN_FILE && it.ignoredError === true && it.decision !== IMPORT_DECISIONS.SKIP) {
      summary.ignoredErrorsCount += 1;
    }

    if (it.decision === IMPORT_DECISIONS.INSERT) {
      summary.readyToInsertCount += 1;
    } else if (it.decision === IMPORT_DECISIONS.USE_INCOMING || it.decision === IMPORT_DECISIONS.USE_CUSTOM_FIELDS) {
      summary.readyToUpdateCount += 1;
    } else if (it.decision === IMPORT_DECISIONS.SKIP || it.decision === IMPORT_DECISIONS.USE_DAMUS) {
      summary.skippedCount += 1;
    }
  }

  var canCommit = summary.remainingConflicts === 0
    && summary.unresolvedDuplicates === 0
    && (summary.readyToInsertCount + summary.readyToUpdateCount) > 0;

  return {
    processType: entity.processType,
    targetSheet: entity.targetSheet,
    openDecision: entity.openDecision,
    importMode: extra.importMode || 'UPSERT',
    syncExistingOnly: extra.syncExistingOnly === true,
    selectedFields: Array.isArray(extra.selectedFields) ? extra.selectedFields : null,
    useMasterPegawaiLookup: extra.useMasterPegawaiLookup === true,
    sourceDefaults: (extra.sourceDefaults && typeof extra.sourceDefaults === 'object') ? extra.sourceDefaults : {},
    ignoreErrorsMode: extra.ignoreErrorsMode === true,
    summary: summary,
    canCommit: canCommit,
    items: items,
    conflicts: conflicts,
    duplicates: duplicates,
    errors: errors
  };
}
