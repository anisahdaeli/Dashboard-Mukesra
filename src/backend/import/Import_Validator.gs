/**
 * @fileoverview Validasi ulang data rekonsiliasi dan penerapan resolusi konflik
 * (per baris, per field, dan aksi massal aman) sebelum commit import.
 *
 * Fase 6 — Import & Reconciliation · Modul 6.4 (Preview, Validasi, dan Konflik Data)
 * Pemilik: Agent 07 — Import & Reconciliation Engineer
 *
 * Prinsip arsitektur & keamanan:
 * - Memakai ulang App_Validator.gs (validateNip, validateIsoDate, validateNoHp,
 *   validateLksdm, validateEmail, validateSafeHttpUrl).
 * - Tidak pernah mengizinkan overwrite pada baris INVALID, PERIOD_CLOSED, atau FINAL.
 * - Tidak pernah memutasi database master selama preview atau resolusi.
 */

/** @const {Array<string>} */
var IMPORT_ALLOWED_DECISIONS_ = Object.freeze([
  'INSERT',
  'USE_DAMUS',
  'USE_INCOMING',
  'USE_CUSTOM_FIELDS',
  'SKIP'
]);

/** @const {Array<string>} */
var IMPORT_BULK_ACTIONS_ = Object.freeze([
  'SELECT_ALL_NEW_VALID',
  'SKIP_ALL_INVALID',
  'KEEP_DAMUS_ALL_CONFLICTS',
  'IGNORE_ERRORS_IMPORT_ALL',
  'DISABLE_IGNORE_ERRORS'
]);

/**
 * Memvalidasi satu item hasil rekonsiliasi terhadap aturan skema, tipe field,
 * formula error, kunci FINAL, dan status periode target.
 *
 * @param {Object} item Item hasil reconcileImportSources.
 * @param {string} processType PEGAWAI | PENSIUN | MUTASI | KP.
 * @param {Object=} dbContext Konteks DB dari loadImportReconciliationDbContext_.
 * @param {Object=} options { importMode?: 'INITIAL'|'UPDATE', syncExistingOnly?: boolean, selectedFields?: Array<string> }.
 * @return {{valid: boolean, errors: Array<Object>, warnings: Array<Object>}}
 */
function validateReconciledItem(item, processType, dbContext, options) {
  var opts = (options && typeof options === 'object') ? options : {};
  var partialUpdate = opts.syncExistingOnly === true;
  var entity = getImportTargetEntity(processType);
  var vals = (item && item.incomingValues) ? item.incomingValues : {};
  var errors = [];
  var warnings = [];

  // 1. Validasi NIP wajib 18 digit string.
  var nipRes = validateNip(String(vals.nip || ''), 'nip');
  if (!nipRes.valid) {
    errors.push({
      field: 'nip',
      code: API_ERROR_CODES.VALIDATION_ERROR,
      message: (nipRes.errors[0] && nipRes.errors[0].message) || 'NIP tidak valid.'
    });
  }

  // 2. Formula error pada sel yang dipetakan.
  if (item && Array.isArray(item.formulaErrors) && item.formulaErrors.length > 0) {
    for (var fe = 0; fe < item.formulaErrors.length; fe++) {
      var errCell = item.formulaErrors[fe];
      errors.push({
        field: errCell.field || errCell.column,
        code: API_ERROR_CODES.VALIDATION_ERROR,
        message: 'Sel "' + errCell.column + '" berisi formula error (' + errCell.token + ').'
      });
    }
  }

  // 3. Field wajib & tipe data masing-masing field.
  for (var i = 0; i < entity.fields.length; i++) {
    var fm = entity.fields[i];
    var raw = vals[fm.name];
    var strVal = (raw === undefined || raw === null) ? '' : String(raw).trim();

    if (fm.required && !strVal && fm.name !== 'nip') {
      if (partialUpdate && !Object.prototype.hasOwnProperty.call(vals, fm.name)) {
        continue;
      }
      errors.push({
        field: fm.name,
        code: API_ERROR_CODES.VALIDATION_ERROR,
        message: 'Field wajib "' + fm.label + '" tidak boleh kosong.'
      });
      continue;
    }
    if (!strVal) continue;

    if (fm.type === 'date') {
      var dateCheck = validateIsoDate(strVal, fm.required, fm.name);
      if (!dateCheck.valid) {
        errors.push({
          field: fm.name,
          code: API_ERROR_CODES.VALIDATION_ERROR,
          message: (dateCheck.errors[0] && dateCheck.errors[0].message) || ('Format tanggal "' + fm.label + '" tidak valid.')
        });
      }
    } else if (fm.type === 'no_hp') {
      var hpCheck = validateNoHp(strVal, false, fm.name);
      if (!hpCheck.valid) {
        errors.push({
          field: fm.name,
          code: API_ERROR_CODES.VALIDATION_ERROR,
          message: 'Format No. HP tidak valid: ' + strVal
        });
      }
    } else if (fm.type === 'lksdm') {
      var lkCheck = validateLksdm(strVal, false, fm.name);
      if (!lkCheck.valid) {
        errors.push({
          field: fm.name,
          code: API_ERROR_CODES.VALIDATION_ERROR,
          message: 'Kode LKSDM harus bernilai 1–8 (terbaca: ' + strVal + ').'
        });
      }
    } else if (fm.type === 'email') {
      var emCheck = validateEmail(strVal, false, fm.name);
      if (!emCheck.valid) {
        errors.push({
          field: fm.name,
          code: API_ERROR_CODES.VALIDATION_ERROR,
          message: 'Format email tidak valid: ' + strVal
        });
      }
    } else if (fm.type === 'url') {
      var urlCheck = validateSafeHttpUrl(strVal, false, fm.name);
      if (!urlCheck.valid) {
        errors.push({
          field: fm.name,
          code: API_ERROR_CODES.VALIDATION_ERROR,
          message: 'URL tidak valid/aman: ' + strVal
        });
      }
    }
  }

  // 4. Validasi mutabilitas periode (untuk PENSIUN, MUTASI, KP).
  if (entity.processType !== 'PEGAWAI' && item.periodId && dbContext && dbContext.periodsById) {
    var periodRow = dbContext.periodsById[item.periodId];
    if (periodRow) {
      var pStatus = String(periodRow.period_status || '').toUpperCase();
      if (APP_MUTABLE_PERIOD_STATUSES.indexOf(pStatus) === -1) {
        errors.push({
          field: 'period_id',
          code: API_ERROR_CODES.PERIOD_CLOSED,
          message: 'Periode ' + item.periodId + ' berstatus ' + pStatus + ' sehingga tidak dapat menerima import.'
        });
      }
    }
  }

  // 5. Peringatan record FINAL atau periode asal revisi TMT terkunci (tidak error fatal agar baris lain tetap dapat diproses bila di-SKIP).
  if (item && item.isLockedFinal === true) {
    warnings.push({
      field: 'record_status',
      code: API_ERROR_CODES.RECORD_FINALIZED_LOCKED,
      message: 'Record ' + (item.existingRecordId || item.nip) + ' sudah berstatus FINAL dan dikunci; perubahan otomatis dilewati (SKIP).'
    });
  }
  if (item && item.isTmtRevision === true && item.isLockedSourcePeriod === true) {
    warnings.push({
      field: 'period_id',
      code: API_ERROR_CODES.PERIOD_CLOSED,
      message: 'Periode asal ' + (item.existingPeriodId || '') + ' terkunci; pemindahan TMT otomatis dilewati (SKIP). Buka kunci periode terlebih dahulu.'
    });
  }

  // 6. Peringatan pegawai belum ada di MASTER_PEGAWAI (untuk proses Mutasi/KP/Pensiun).
  if (entity.processType !== 'PEGAWAI' && item && !item.pegawaiExistsInMaster) {
    warnings.push({
      field: 'pegawai_id',
      code: API_ERROR_CODES.NIP_NOT_FOUND,
      message: 'NIP belum terdaftar di MASTER_PEGAWAI. Saat commit dapat diaktifkan opsi pembuatan otomatis Master Pegawai.'
    });
  }

  return {
    valid: errors.length === 0,
    errors: errors,
    warnings: warnings
  };
}

/**
 * Menerapkan resolusi konflik per baris, per field, dan/atau aksi massal aman pada batch staging.
 *
 * @param {Object} stagedBatch Batch rekonsiliasi dari staging.
 * @param {Array<Object>=} resolutions Daftar { itemId, decision, fieldDecisions? }.
 * @param {string=} bulkAction SELECT_ALL_NEW_VALID | SKIP_ALL_INVALID | KEEP_DAMUS_ALL_CONFLICTS.
 * @return {Object} Batch rekonsiliasi yang telah diperbarui beserta ringkasan baru.
 */
function applyConflictResolutions(stagedBatch, resolutions, bulkAction) {
  if (!stagedBatch || typeof stagedBatch !== 'object' || !Array.isArray(stagedBatch.items)) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Data batch rekonsiliasi tidak valid.', 'importId');
  }

  var entity = getImportTargetEntity(stagedBatch.processType);
  var itemMap = {};
  for (var i = 0; i < stagedBatch.items.length; i++) {
    itemMap[stagedBatch.items[i].itemId] = stagedBatch.items[i];
  }

  // 1. Aksi massal aman opsional.
  if (bulkAction !== undefined && bulkAction !== null && String(bulkAction).trim() !== '') {
    var cleanBulk = String(bulkAction).trim().toUpperCase();
    if (IMPORT_BULK_ACTIONS_.indexOf(cleanBulk) === -1) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Aksi massal tidak dikenali: ' + cleanBulk, 'bulkAction');
    }

    var ignoreDupSeen = {};
    if (cleanBulk === 'IGNORE_ERRORS_IMPORT_ALL') {
      stagedBatch.ignoreErrorsMode = true;
    } else if (cleanBulk === 'DISABLE_IGNORE_ERRORS') {
      stagedBatch.ignoreErrorsMode = false;
    }
    for (var bi = 0; bi < stagedBatch.items.length; bi++) {
      var bItem = stagedBatch.items[bi];
      if (cleanBulk === 'SELECT_ALL_NEW_VALID') {
        if (bItem.status === IMPORT_ROW_STATUS.NEW || bItem.status === IMPORT_ROW_STATUS.DUPLICATE_CROSS_SOURCE) {
          bItem.decision = IMPORT_DECISIONS.INSERT;
          bItem.finalValues = cloneImportShallow_(bItem.incomingValues);
        }
      } else if (cleanBulk === 'SKIP_ALL_INVALID' || cleanBulk === 'DISABLE_IGNORE_ERRORS') {
        if (bItem.status === IMPORT_ROW_STATUS.INVALID || bItem.status === IMPORT_ROW_STATUS.DUPLICATE_IN_FILE) {
          bItem.decision = IMPORT_DECISIONS.SKIP;
          bItem.ignoredError = false;
        }
      } else if (cleanBulk === 'KEEP_DAMUS_ALL_CONFLICTS') {
        if (bItem.status === IMPORT_ROW_STATUS.CONFLICT && !bItem.isLockedFinal && !bItem.isLockedSourcePeriod) {
          bItem.decision = IMPORT_DECISIONS.USE_DAMUS;
          bItem.finalValues = cloneImportShallow_(bItem.damusValues || {});
        }
      } else if (cleanBulk === 'IGNORE_ERRORS_IMPORT_ALL') {
        if (bItem.isLockedFinal || bItem.isLockedSourcePeriod) {
          continue;
        }
        if (bItem.status === IMPORT_ROW_STATUS.NOT_FOUND_IN_DB || (stagedBatch.syncExistingOnly === true && !bItem.existingRecordId)) {
          bItem.decision = IMPORT_DECISIONS.SKIP;
          continue;
        }
        if (bItem.status === IMPORT_ROW_STATUS.INVALID) {
          bItem.ignoredError = true;
          bItem.decision = bItem.existingRecordId ? IMPORT_DECISIONS.USE_INCOMING : IMPORT_DECISIONS.INSERT;
          bItem.finalValues = cloneImportShallow_(bItem.incomingValues);
        } else if (bItem.status === IMPORT_ROW_STATUS.DUPLICATE_IN_FILE) {
          var dNip = String(bItem.nip || '').trim();
          if (dNip && !ignoreDupSeen[dNip]) {
            ignoreDupSeen[dNip] = true;
            bItem.ignoredError = true;
            bItem.decision = bItem.existingRecordId ? IMPORT_DECISIONS.USE_INCOMING : IMPORT_DECISIONS.INSERT;
            bItem.finalValues = cloneImportShallow_(bItem.incomingValues);
          } else {
            bItem.decision = IMPORT_DECISIONS.SKIP;
          }
        }
      }
    }
  }

  // 2. Resolusi eksplisit per item / per field.
  var resList = Array.isArray(resolutions) ? resolutions : [];
  for (var r = 0; r < resList.length; r++) {
    var res = resList[r];
    if (!res || typeof res !== 'object') continue;
    var itemId = String(res.itemId || '').trim();
    var target = itemMap[itemId];
    if (!target) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Item rekonsiliasi tidak ditemukan: ' + itemId, 'resolutions');
    }

    var decision = String(res.decision || '').trim().toUpperCase();
    if (IMPORT_ALLOWED_DECISIONS_.indexOf(decision) === -1) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Keputusan resolusi tidak valid untuk item ' + itemId + ': ' + decision,
        'decision'
      );
    }

    // Proteksi keras: INVALID & DUPLICATE_IN_FILE tidak boleh di-INSERT atau di-overwrite.
    if ((target.status === IMPORT_ROW_STATUS.INVALID || target.status === IMPORT_ROW_STATUS.DUPLICATE_IN_FILE)
      && decision !== IMPORT_DECISIONS.SKIP) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Baris berstatus ' + target.status + ' (' + target.nip + ') hanya dapat di-SKIP.',
        'decision'
      );
    }

    // Proteksi keras: NOT_FOUND_IN_DB pada mode sinkronisasi hanya boleh SKIP.
    if (target.status === IMPORT_ROW_STATUS.NOT_FOUND_IN_DB && decision !== IMPORT_DECISIONS.SKIP) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'NIP ' + target.nip + ' tidak ditemukan di database pada mode Sinkronkan NIP Eksisting sehingga hanya dapat di-SKIP.',
        'decision'
      );
    }

    // Proteksi keras: Record FINAL tidak boleh ditimpa import.
    if (target.isLockedFinal === true
      && (decision === IMPORT_DECISIONS.USE_INCOMING || decision === IMPORT_DECISIONS.USE_CUSTOM_FIELDS || decision === IMPORT_DECISIONS.INSERT)) {
      throw createApiException(
        API_ERROR_CODES.RECORD_FINALIZED_LOCKED,
        'Record ' + (target.existingRecordId || target.nip) + ' berstatus FINAL dan tidak boleh ditimpa oleh import.',
        'decision'
      );
    }

    // Proteksi keras: Periode asal terkunci tidak boleh dipindahkan TMT-nya.
    if (target.isTmtRevision === true && target.isLockedSourcePeriod === true
      && (decision === IMPORT_DECISIONS.USE_INCOMING || decision === IMPORT_DECISIONS.USE_CUSTOM_FIELDS)) {
      throw createApiException(
        API_ERROR_CODES.PERIOD_CLOSED,
        'Periode asal ' + (target.existingPeriodId || '') + ' terkunci sehingga pemindahan TMT untuk NIP ' + target.nip + ' ditolak.',
        'decision'
      );
    }

    // Proteksi: item yang sudah ada di DB tidak boleh INSERT ulang, kecuali revisi TMT Pensiun lintas periode ("Buat Baru").
    var allowCrossPeriodInsert = target.isTmtRevision === true
      && target.targetPeriodId
      && target.existingPeriodId
      && target.targetPeriodId !== target.existingPeriodId;
    if (target.existingRecordId && decision === IMPORT_DECISIONS.INSERT && !allowCrossPeriodInsert) {
      throw createApiException(
        API_ERROR_CODES.DUPLICATE_NIP_PROCESS,
        'NIP ' + target.nip + ' sudah ada di Damus (' + target.existingRecordId + '). Pilih USE_INCOMING, USE_CUSTOM_FIELDS, USE_DAMUS, atau SKIP.',
        'decision'
      );
    }

    // Proteksi: item NEW tidak boleh USE_DAMUS / USE_INCOMING / USE_CUSTOM_FIELDS.
    if (!target.existingRecordId && (decision === IMPORT_DECISIONS.USE_DAMUS || decision === IMPORT_DECISIONS.USE_INCOMING)) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Baris baru (' + target.nip + ') hanya mendukung keputusan INSERT atau SKIP.',
        'decision'
      );
    }

    if (decision === IMPORT_DECISIONS.INSERT) {
      target.decision = IMPORT_DECISIONS.INSERT;
      target.finalValues = cloneImportShallow_(target.incomingValues);
      target.fieldDecisions = {};
    } else if (decision === IMPORT_DECISIONS.SKIP) {
      target.decision = IMPORT_DECISIONS.SKIP;
      target.fieldDecisions = {};
    } else if (decision === IMPORT_DECISIONS.USE_DAMUS) {
      target.decision = IMPORT_DECISIONS.USE_DAMUS;
      target.finalValues = cloneImportShallow_(target.damusValues || {});
      target.fieldDecisions = {};
    } else if (decision === IMPORT_DECISIONS.USE_INCOMING) {
      // Bila masih ada konflik lintas sumber pada item ini, tolak jika belum dipilih per field.
      if (target.crossSourceConflicts && target.crossSourceConflicts.length > 0) {
        throw createApiException(
          API_ERROR_CODES.VALIDATION_ERROR,
          'Baris ' + target.nip + ' memiliki konflik antar-sumber Excel. Gunakan resolusi per field (USE_CUSTOM_FIELDS) untuk memilih sumber yang benar.',
          'fieldDecisions'
        );
      }
      target.decision = IMPORT_DECISIONS.USE_INCOMING;
      target.finalValues = cloneImportShallow_(target.incomingValues);
      target.fieldDecisions = {};
    } else if (decision === IMPORT_DECISIONS.USE_CUSTOM_FIELDS) {
      var fd = (res.fieldDecisions && typeof res.fieldDecisions === 'object') ? res.fieldDecisions : {};
      var baseVals = target.existingRecordId
        ? cloneImportShallow_(target.damusValues || {})
        : cloneImportShallow_(target.incomingValues || {});
      var fdKeys = Object.keys(fd);
      var anyChangeFromDb = false;

      for (var fk = 0; fk < fdKeys.length; fk++) {
        var fName = fdKeys[fk];
        var choice = String(fd[fName] || '').trim();
        if (choice === 'KEEP_DAMUS') {
          baseVals[fName] = (target.damusValues && target.damusValues[fName] !== undefined)
            ? target.damusValues[fName]
            : '';
        } else if (choice === 'USE_INCOMING') {
          baseVals[fName] = target.incomingValues[fName] !== undefined ? target.incomingValues[fName] : '';
        } else if (choice.indexOf('SOURCE:') === 0) {
          var chosenSrcId = choice.substring(7);
          var provList = (target.provenance && target.provenance[fName]) ? target.provenance[fName] : [];
          var matched = null;
          for (var pl = 0; pl < provList.length; pl++) {
            if (provList[pl].sourceId === chosenSrcId) {
              matched = provList[pl];
              break;
            }
          }
          if (!matched) {
            throw createApiException(
              API_ERROR_CODES.VALIDATION_ERROR,
              'Sumber "' + chosenSrcId + '" tidak ditemukan untuk field "' + fName + '" pada NIP ' + target.nip + '.',
              'fieldDecisions'
            );
          }
          baseVals[fName] = matched.value;
        } else {
          throw createApiException(
            API_ERROR_CODES.VALIDATION_ERROR,
            'Pilihan resolusi field tidak valid: ' + choice,
            'fieldDecisions'
          );
        }
        if (target.damusValues && String(baseVals[fName] || '') !== String(target.damusValues[fName] || '')) {
          anyChangeFromDb = true;
        }
      }

      // Pastikan seluruh konflik lintas sumber telah diberi pilihan eksplisit.
      if (target.crossSourceConflicts && target.crossSourceConflicts.length > 0) {
        for (var cc = 0; cc < target.crossSourceConflicts.length; cc++) {
          var cField = target.crossSourceConflicts[cc].field;
          if (!Object.prototype.hasOwnProperty.call(fd, cField)) {
            throw createApiException(
              API_ERROR_CODES.VALIDATION_ERROR,
              'Field konflik lintas sumber "' + cField + '" pada NIP ' + target.nip + ' belum dipilih sumber pemenangnya.',
              'fieldDecisions'
            );
          }
        }
      }

      target.fieldDecisions = fd;
      target.finalValues = baseVals;
      if (!target.existingRecordId) {
        target.decision = IMPORT_DECISIONS.INSERT;
      } else {
        target.decision = anyChangeFromDb ? IMPORT_DECISIONS.USE_CUSTOM_FIELDS : IMPORT_DECISIONS.USE_DAMUS;
      }
    }
  }

  var rebuilt = buildReconciliationEnvelope_(entity, stagedBatch.items, {
    importMode: stagedBatch.importMode || 'UPSERT',
    syncExistingOnly: stagedBatch.syncExistingOnly === true,
    selectedFields: Array.isArray(stagedBatch.selectedFields) ? stagedBatch.selectedFields : null,
    ignoreErrorsMode: stagedBatch.ignoreErrorsMode === true,
    enrichmentOrphanSkippedCount: stagedBatch.summary ? stagedBatch.summary.enrichmentOrphanSkippedCount : 0,
    syncNotFoundSkippedCount: stagedBatch.summary ? stagedBatch.summary.syncNotFoundSkippedCount : 0
  });
  rebuilt.importId = stagedBatch.importId || null;
  rebuilt.sourceMeta = stagedBatch.sourceMeta || [];
  rebuilt.mappingWarnings = stagedBatch.mappingWarnings || [];
  rebuilt.createdBy = stagedBatch.createdBy || '';
  rebuilt.createdAt = stagedBatch.createdAt || '';
  return rebuilt;
}
