/**
 * @fileoverview Utilitas generator ID unik, script locking (LockService), dan
 * optimistic concurrency control (version checking) untuk DB_MUKESRA.
 *
 * Fase 2 — Database Foundation · Modul 2.4 (ID unik, locking, dan version checking)
 * Pemilik: Agent 01 — Database Engineer
 *
 * Prinsip arsitektur & keamanan:
 * - Seluruh operasi tulis konkuren dilindungi LockService.getScriptLock() dalam try/finally.
 * - Mendukung re-entrancy guard agar panggilan terkunci bersarang tidak deadlock sendiri.
 * - Seluruh pembacaan sequence ID dilakukan 1 kali batch melalui DB_Repository.dbReadColumnValues().
 * - Format 12 ID unik mengikuti konvensi resmi docs/DATABASE.md (Baris 33–48).
 * - Optimistic locking menolak versi basi dengan API_ERROR_CODES.VERSION_CONFLICT.
 * - Sheet appendOnly (AUDIT_LOG) tetap menolak keras update maupun soft delete (RBAC_FORBIDDEN).
 */

/** @const {Object<string, string>} */
var DB_ENTITY_TYPES = Object.freeze({
  PEGAWAI: 'PEGAWAI',
  PENSIUN: 'PENSIUN',
  MUTASI: 'MUTASI',
  KP: 'KP',
  VERIFICATION: 'VERIFICATION',
  DOCUMENT: 'DOCUMENT',
  PERIOD: 'PERIOD',
  SNAPSHOT: 'SNAPSHOT',
  IMPORT_LOG: 'IMPORT_LOG',
  AUDIT_LOG: 'AUDIT_LOG',
  NOTIFICATION: 'NOTIFICATION',
  USER: 'USER'
});

/** @const {Object<string, Object>} */
var DB_ID_SPECS_ = Object.freeze({
  PEGAWAI: Object.freeze({
    entityType: 'PEGAWAI',
    sheetName: 'MASTER_PEGAWAI',
    idField: 'pegawai_id',
    prefix: 'PGW',
    mode: 'SEQ',
    padLength: 6
  }),
  PENSIUN: Object.freeze({
    entityType: 'PENSIUN',
    sheetName: 'MASTER_PENSIUN',
    idField: 'record_id',
    prefix: 'PSN',
    mode: 'YYYYMM_SEQ',
    padLength: 4
  }),
  MUTASI: Object.freeze({
    entityType: 'MUTASI',
    sheetName: 'MASTER_MUTASI',
    idField: 'record_id',
    prefix: 'MUT',
    mode: 'YYYYMM_SEQ',
    padLength: 4
  }),
  KP: Object.freeze({
    entityType: 'KP',
    sheetName: 'MASTER_KP',
    idField: 'record_id',
    prefix: 'KP',
    mode: 'YYYYMM_SEQ',
    padLength: 4
  }),
  VERIFICATION: Object.freeze({
    entityType: 'VERIFICATION',
    sheetName: 'VERIFICATION_RECORDS',
    idField: 'verification_id',
    prefix: 'VER',
    mode: 'COMPOSITE_RECORD_TEAM',
    padLength: 0
  }),
  DOCUMENT: Object.freeze({
    entityType: 'DOCUMENT',
    sheetName: 'DOCUMENT_RECORDS',
    idField: 'document_id',
    prefix: 'DOC',
    mode: 'YYYYMM_SEQ',
    padLength: 5
  }),
  PERIOD: Object.freeze({
    entityType: 'PERIOD',
    sheetName: 'PERIODS',
    idField: 'period_id',
    prefix: 'PRD',
    mode: 'PERIOD',
    padLength: 0
  }),
  SNAPSHOT: Object.freeze({
    entityType: 'SNAPSHOT',
    sheetName: 'PERIOD_SNAPSHOTS',
    idField: 'snapshot_id',
    prefix: 'SNP',
    mode: 'PERIOD_SEQ',
    padLength: 3
  }),
  IMPORT_LOG: Object.freeze({
    entityType: 'IMPORT_LOG',
    sheetName: 'IMPORT_LOG',
    idField: 'import_id',
    prefix: 'IMP',
    mode: 'YYYYMMDD_SEQ',
    padLength: 4
  }),
  AUDIT_LOG: Object.freeze({
    entityType: 'AUDIT_LOG',
    sheetName: 'AUDIT_LOG',
    idField: 'audit_id',
    prefix: 'AUD',
    mode: 'YYYYMMDD_SEQ',
    padLength: 6
  }),
  NOTIFICATION: Object.freeze({
    entityType: 'NOTIFICATION',
    sheetName: 'NOTIFICATIONS',
    idField: 'notification_id',
    prefix: 'NTF',
    mode: 'YYYYMMDD_SEQ',
    padLength: 5
  }),
  USER: Object.freeze({
    entityType: 'USER',
    sheetName: 'USERS',
    idField: 'user_id',
    prefix: 'USR',
    mode: 'SEQ',
    padLength: 3
  })
});

/** @const {number} */
var DB_LOCK_MIN_TIMEOUT_MS_ = 1000;
/** @const {number} */
var DB_LOCK_MAX_TIMEOUT_MS_ = 60000;
/** @const {number} */
var DB_MAX_BATCH_IDS_ = 10000;

/** @type {{depth: number}} */
var DB_LOCK_STATE_ = {
  depth: 0
};

/**
 * Menjalankan callback di dalam ScriptLock dengan perlindungan try/finally dan re-entrancy guard.
 *
 * @param {Function} fn Callback yang akan dieksekusi di bawah kunci.
 * @param {Object=} options { timeoutMs?: number }.
 * @return {*} Nilai kembalian callback fn().
 */
function withDbScriptLock(fn, options) {
  if (typeof fn !== 'function') {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Parameter fn pada withDbScriptLock wajib berupa fungsi.',
      'fn'
    );
  }

  // Re-entrancy guard: panggilan bersarang pada eksekusi yang sama tidak double-acquire.
  if (DB_LOCK_STATE_.depth > 0) {
    DB_LOCK_STATE_.depth += 1;
    try {
      return fn();
    } finally {
      DB_LOCK_STATE_.depth = Math.max(0, DB_LOCK_STATE_.depth - 1);
    }
  }

  if (typeof LockService === 'undefined' || !LockService
    || typeof LockService.getScriptLock !== 'function') {
    throw createApiException(
      API_ERROR_CODES.INTERNAL_ERROR,
      'Layanan LockService tidak tersedia pada runtime saat ini.',
      null
    );
  }

  var opts = (options && typeof options === 'object') ? options : {};
  var timeoutMs = resolveLockTimeoutMs_(opts.timeoutMs);
  var lock = LockService.getScriptLock();
  var acquired = false;

  if (lock && typeof lock.waitLock === 'function') {
    try {
      lock.waitLock(timeoutMs);
      acquired = true;
    } catch (waitErr) {
      acquired = false;
    }
  } else if (lock && typeof lock.tryLock === 'function') {
    try {
      acquired = Boolean(lock.tryLock(timeoutMs));
    } catch (tryErr) {
      acquired = false;
    }
  }

  if (!acquired) {
    throw createApiException(
      API_ERROR_CODES.INTERNAL_ERROR,
      'Gagal memperoleh kunci penulisan database (lock timeout). Silakan coba lagi.',
      null
    );
  }

  DB_LOCK_STATE_.depth = 1;
  try {
    return fn();
  } finally {
    DB_LOCK_STATE_.depth = 0;
    try {
      if (typeof lock.releaseLock === 'function') {
        lock.releaseLock();
      }
    } catch (releaseErr) {
      // Kegagalan releaseLock di blok finally tidak boleh menutupi error utama.
    }
  }
}

/**
 * Memeriksa apakah script lock database sedang dipegang oleh eksekusi saat ini.
 *
 * @return {boolean}
 */
function isDbScriptLockHeld() {
  return DB_LOCK_STATE_.depth > 0;
}

/**
 * Mereset state re-entrancy lock untuk isolasi pengujian lokal.
 */
function resetDbLockState_() {
  DB_LOCK_STATE_.depth = 0;
}

/**
 * Mengambil spesifikasi format ID unik untuk satu jenis entitas resmi.
 *
 * @param {string} entityType Salah satu nilai DB_ENTITY_TYPES.
 * @return {Object} Spesifikasi ID unik frozen.
 */
function getDbEntityIdSpec(entityType) {
  var key = (typeof entityType === 'string') ? entityType.trim().toUpperCase() : '';
  if (!key || !Object.prototype.hasOwnProperty.call(DB_ID_SPECS_, key)) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Jenis entitas ID tidak terdaftar: ' + String(entityType),
      'entityType'
    );
  }
  return DB_ID_SPECS_[key];
}

/**
 * Membentuk ID verifikasi komposit sesuai konvensi VER-{record_id}-{TEAM_CODE}.
 *
 * @param {string} recordId ID transaksi induk (misal PSN-202701-0001).
 * @param {string} teamCode Kode resmi tim verifikator (APP_VERIFIER_TEAMS).
 * @return {string} ID verifikasi unik.
 */
function buildVerificationId(recordId, teamCode) {
  var cleanRecordId = (typeof recordId === 'string') ? recordId.trim() : '';
  if (!cleanRecordId || /\s/.test(cleanRecordId)) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'recordId wajib diisi dan tidak boleh mengandung spasi.',
      'recordId'
    );
  }

  var cleanTeamCode = (typeof teamCode === 'string') ? teamCode.trim().toUpperCase() : '';
  if (!cleanTeamCode || !Object.prototype.hasOwnProperty.call(APP_VERIFIER_TEAMS, cleanTeamCode)) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Kode tim verifikator tidak valid: ' + String(teamCode),
      'teamCode'
    );
  }

  return 'VER-' + cleanRecordId + '-' + cleanTeamCode;
}

/**
 * Membentuk dan memvalidasi Period ID sesuai konvensi PRD-{YYYY}-{MM}.
 * Mendukung pemanggilan:
 * - buildPeriodId('2027-01-15') (tanggal ISO)
 * - buildPeriodId('PRD-2027-01') (periodId eksisting)
 * - buildPeriodId(2027, 1) (tahun, bulan)
 *
 * @param {string|number|Date} yearOrDate Tahun, periodId, atau tanggal TMT.
 * @param {number=} month Bulan 1–12 bila argumen pertama berupa tahun.
 * @return {string} Period ID berformat PRD-YYYY-MM.
 */
function buildPeriodId(yearOrDate, month) {
  if (month !== undefined && month !== null && month !== '') {
    var parsedYear = Number(yearOrDate);
    var parsedMonth = Number(month);
    if (!isFinite(parsedYear) || Math.floor(parsedYear) !== parsedYear || parsedYear < 1900 || parsedYear > 2100) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Tahun periode harus bilangan bulat antara 1900 dan 2100.',
        'year'
      );
    }
    if (!isFinite(parsedMonth) || Math.floor(parsedMonth) !== parsedMonth || parsedMonth < 1 || parsedMonth > 12) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Bulan periode harus bilangan bulat antara 1 dan 12.',
        'month'
      );
    }
    return 'PRD-' + String(parsedYear) + '-' + padSequence_(parsedMonth, 2);
  }

  if (isDateObjectLike_(yearOrDate)) {
    var isoFromDate = formatDateObjectToIsoWib_(yearOrDate);
    return derivePeriodIdFromTmt(isoFromDate);
  }

  if (typeof yearOrDate === 'string') {
    var trimmed = yearOrDate.trim();
    if (/^PRD-/.test(trimmed)) {
      var periodValidation = validatePeriodId(trimmed);
      assertValidOrThrow(periodValidation);
      return periodValidation.value;
    }
    return derivePeriodIdFromTmt(trimmed);
  }

  throw createApiException(
    API_ERROR_CODES.VALIDATION_ERROR,
    'Parameter periode tidak valid. Gunakan (year, month), tanggal ISO YYYY-MM-DD, atau PRD-YYYY-MM.',
    'periodId'
  );
}

/**
 * Mengalokasikan sekumpulan ID unik berurutan dalam 1 kali baca kolom batch.
 *
 * @param {string} entityType Entitas sekuensial dari DB_ENTITY_TYPES.
 * @param {number} count Jumlah ID yang dibutuhkan (1..10000).
 * @param {Object=} options { periodId?: string, date?: string|Date, year?: number, month?: number }.
 * @return {Array<string>} Daftar ID unik berurutan.
 */
function generateDbBatchIds(entityType, count, options) {
  var spec = getDbEntityIdSpec(entityType);
  if (spec.mode === 'COMPOSITE_RECORD_TEAM' || spec.mode === 'PERIOD') {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Entitas ' + spec.entityType + ' bersifat deterministik dan tidak mendukung alokasi batch sequence.',
      'entityType'
    );
  }

  var parsedCount = Number(count);
  if (typeof count === 'boolean' || !isFinite(parsedCount) || Math.floor(parsedCount) !== parsedCount
    || parsedCount < 1 || parsedCount > DB_MAX_BATCH_IDS_) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Jumlah alokasi ID (count) harus bilangan bulat antara 1 dan ' + DB_MAX_BATCH_IDS_ + '.',
      'count'
    );
  }

  var opts = (options && typeof options === 'object') ? options : {};
  var basePrefix = buildSequenceBasePrefix_(spec, opts);
  var nextSeq = getNextSequenceForPrefix_(spec.sheetName, spec.idField, basePrefix);

  var ids = [];
  for (var i = 0; i < parsedCount; i++) {
    ids.push(basePrefix + padSequence_(nextSeq + i, spec.padLength));
  }
  return ids;
}

/**
 * Menghasilkan 1 ID unik sesuai konvensi resmi docs/DATABASE.md.
 *
 * @param {string} entityType Salah satu nilai DB_ENTITY_TYPES.
 * @param {Object=} options Opsi pembentuk ID sesuai entitas.
 * @return {string} ID unik.
 */
function generateDbEntityId(entityType, options) {
  var spec = getDbEntityIdSpec(entityType);
  var opts = (options && typeof options === 'object') ? options : {};

  if (spec.mode === 'COMPOSITE_RECORD_TEAM') {
    return buildVerificationId(opts.recordId, opts.teamCode);
  }
  if (spec.mode === 'PERIOD') {
    var firstArg = (opts.date !== undefined && opts.date !== null)
      ? opts.date
      : ((opts.periodId !== undefined && opts.periodId !== null) ? opts.periodId : opts.year);
    return buildPeriodId(firstArg, opts.month);
  }

  return generateDbBatchIds(spec.entityType, 1, opts)[0];
}

/**
 * Memvalidasi parameter expectedVersion untuk optimistic concurrency control.
 *
 * @param {*} expectedVersion Nilai versi yang dikirim pemanggil.
 * @return {number} Bilangan bulat positif >= 1.
 */
function validateExpectedVersion(expectedVersion) {
  if (typeof expectedVersion === 'boolean'
    || expectedVersion === null
    || expectedVersion === undefined
    || expectedVersion === '') {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'expectedVersion wajib berupa bilangan bulat positif (>= 1).',
      'expectedVersion'
    );
  }

  var rawStr = String(expectedVersion).trim();
  if (!/^\d+$/.test(rawStr)) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'expectedVersion wajib berupa bilangan bulat positif (>= 1).',
      'expectedVersion'
    );
  }

  var parsed = Number(rawStr);
  if (!isFinite(parsed) || parsed < 1) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'expectedVersion wajib berupa bilangan bulat positif (>= 1).',
      'expectedVersion'
    );
  }
  return parsed;
}

/**
 * Menghitung nomor versi berikutnya dari record saat ini.
 *
 * @param {?Object} currentRecord Record eksisting.
 * @return {number} Versi berikutnya (>= 1).
 */
function computeNextVersion(currentRecord) {
  var cur = Number(currentRecord && currentRecord.version);
  if (isFinite(cur) && Math.floor(cur) === cur && cur >= 1) {
    return cur + 1;
  }
  return 1;
}

/**
 * Memeriksa kecocokan expectedVersion terhadap record saat ini.
 * Melempar API_ERROR_CODES.VERSION_CONFLICT bila versi tidak cocok.
 *
 * @param {?Object} currentRecord Record terbaru dari database.
 * @param {*} expectedVersion Versi yang dikirim klien/pemanggil.
 * @param {Object=} options Opsi tambahan (cadangan ekstensi).
 * @return {{currentVersion: number, nextVersion: number}}
 */
function assertExpectedVersion(currentRecord, expectedVersion, options) {
  var expected = validateExpectedVersion(expectedVersion);
  var cur = Number(currentRecord && currentRecord.version);
  var current = (isFinite(cur) && Math.floor(cur) === cur && cur >= 1) ? cur : 0;

  if (current !== expected) {
    throw createApiException(
      API_ERROR_CODES.VERSION_CONFLICT,
      'Konflik versi data: data telah diperbarui proses lain (versi terbaru: '
        + current + ', versi dikirim: ' + expected + '). Muat ulang data sebelum menyimpan.',
      'expectedVersion'
    );
  }

  return {
    currentVersion: current,
    nextVersion: current + 1
  };
}

/**
 * Menyisipkan 1 baris baru di bawah ScriptLock dengan opsi auto-generate PK dan version=1.
 *
 * @param {string} sheetName Nama sheet resmi.
 * @param {Object} record Objek record baru.
 * @param {Object=} options { entityType?: string, idOptions?: Object, stripSensitive?: boolean, timeoutMs?: number }.
 * @return {{sheetName: string, rowNumber: number, record: Object}}
 */
function dbInsertRowLocked(sheetName, record, options) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Parameter record wajib berupa objek.',
      'record'
    );
  }

  var opts = (options && typeof options === 'object') ? options : {};
  return withDbScriptLock(function () {
    var schema = getDbSheetSchema(sheetName);
    var indexMap = getDbColumnIndexMap(sheetName);
    var prepared = cloneLockRecordShallow_(record);

    if (opts.entityType && typeof schema.primaryKey === 'string') {
      var pkField = schema.primaryKey;
      if (prepared[pkField] === undefined || prepared[pkField] === null || String(prepared[pkField]).trim() === '') {
        prepared[pkField] = generateDbEntityId(opts.entityType, opts.idOptions);
      }
    }

    if (Object.prototype.hasOwnProperty.call(indexMap, 'version')) {
      if (prepared.version === undefined || prepared.version === null || prepared.version === '') {
        prepared.version = 1;
      }
    }

    return dbInsertRow(sheetName, prepared, {
      stripSensitive: opts.stripSensitive === true
    });
  }, { timeoutMs: opts.timeoutMs });
}

/**
 * Menyisipkan banyak baris baru dalam 1 ScriptLock + 1 batch ID allocation + 1 setValues.
 *
 * @param {string} sheetName Nama sheet resmi.
 * @param {Array<Object>} records Daftar record baru.
 * @param {Object=} options { entityType?: string, idOptions?: Object, stripSensitive?: boolean, timeoutMs?: number }.
 * @return {{sheetName: string, insertedCount: number, startRow: number, endRow: number, records: Array<Object>}}
 */
function dbInsertRowsLocked(sheetName, records, options) {
  if (!Array.isArray(records) || records.length === 0) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Parameter records harus berupa array non-kosong.',
      'records'
    );
  }

  var opts = (options && typeof options === 'object') ? options : {};
  return withDbScriptLock(function () {
    var schema = getDbSheetSchema(sheetName);
    var indexMap = getDbColumnIndexMap(sheetName);
    var hasVersionCol = Object.prototype.hasOwnProperty.call(indexMap, 'version');
    var pkField = (typeof schema.primaryKey === 'string') ? schema.primaryKey : null;
    var preparedList = [];
    var missingPkIndexes = [];

    for (var i = 0; i < records.length; i++) {
      var rec = records[i];
      if (!rec || typeof rec !== 'object' || Array.isArray(rec)) {
        throw createApiException(
          API_ERROR_CODES.VALIDATION_ERROR,
          'Setiap item records pada index ' + i + ' harus berupa objek.',
          'records'
        );
      }
      var prepared = cloneLockRecordShallow_(rec);
      if (opts.entityType && pkField) {
        if (prepared[pkField] === undefined || prepared[pkField] === null || String(prepared[pkField]).trim() === '') {
          missingPkIndexes.push(i);
        }
      }
      if (hasVersionCol && (prepared.version === undefined || prepared.version === null || prepared.version === '')) {
        prepared.version = 1;
      }
      preparedList.push(prepared);
    }

    if (opts.entityType && pkField && missingPkIndexes.length > 0) {
      var allocatedIds = generateDbBatchIds(opts.entityType, missingPkIndexes.length, opts.idOptions);
      for (var m = 0; m < missingPkIndexes.length; m++) {
        preparedList[missingPkIndexes[m]][pkField] = allocatedIds[m];
      }
    }

    return dbInsertRows(sheetName, preparedList, {
      stripSensitive: opts.stripSensitive === true
    });
  }, { timeoutMs: opts.timeoutMs });
}

/**
 * Memperbarui 1 baris dengan ScriptLock dan pemeriksaan optimistic locking (version).
 * Menolak keras sheet appendOnly (AUDIT_LOG → RBAC_FORBIDDEN).
 *
 * @param {string} sheetName Nama sheet resmi.
 * @param {*} idValue Primary key target.
 * @param {*} expectedVersion Versi yang diharapkan (>= 1).
 * @param {Object} patchObj Perubahan kolom (tanpa PK dan tanpa version).
 * @param {Object=} options { throwIfNotFound?: boolean, stripSensitive?: boolean, timeoutMs?: number }.
 * @return {?{sheetName: string, rowNumber: number, record: Object}}
 */
function dbUpdateRowWithVersion(sheetName, idValue, expectedVersion, patchObj, options) {
  var opts = (options && typeof options === 'object') ? options : {};
  return withDbScriptLock(function () {
    var schema = getDbSheetSchema(sheetName);
    if (schema.appendOnly === true) {
      throw createApiException(
        API_ERROR_CODES.RBAC_FORBIDDEN,
        'Sheet ' + schema.name + ' bersifat append-only dan tidak dapat diubah atau dihapus.',
        'sheetName'
      );
    }

    var validatedVersion = validateExpectedVersion(expectedVersion);
    return dbUpdateRow(sheetName, idValue, patchObj, {
      expectedVersion: validatedVersion,
      incrementVersion: true,
      throwIfNotFound: opts.throwIfNotFound !== false,
      stripSensitive: opts.stripSensitive === true
    });
  }, { timeoutMs: opts.timeoutMs });
}

/**
 * Memperbarui banyak baris secara atomis di bawah ScriptLock dengan optimistic locking.
 * Bila 1 baris mengalami VERSION_CONFLICT, tidak ada baris yang ditulis ke sheet.
 *
 * @param {string} sheetName Nama sheet resmi.
 * @param {Array<{id: *, expectedVersion: *, patch: Object}>} updates Daftar perubahan berversi.
 * @param {Object=} options { stripSensitive?: boolean, timeoutMs?: number }.
 * @return {{sheetName: string, updatedCount: number, records: Array<Object>}}
 */
function dbBatchUpdateRowsWithVersion(sheetName, updates, options) {
  var opts = (options && typeof options === 'object') ? options : {};
  return withDbScriptLock(function () {
    var schema = getDbSheetSchema(sheetName);
    if (schema.appendOnly === true) {
      throw createApiException(
        API_ERROR_CODES.RBAC_FORBIDDEN,
        'Sheet ' + schema.name + ' bersifat append-only dan tidak dapat diubah atau dihapus.',
        'sheetName'
      );
    }

    if (!Array.isArray(updates) || updates.length === 0) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Parameter updates harus berupa array non-kosong.',
        'updates'
      );
    }

    var normalizedUpdates = [];
    for (var i = 0; i < updates.length; i++) {
      var item = updates[i];
      if (!item || typeof item !== 'object') {
        throw createApiException(
          API_ERROR_CODES.VALIDATION_ERROR,
          'Item updates tidak valid pada index ' + i + '.',
          'updates'
        );
      }
      normalizedUpdates.push({
        id: item.id,
        patch: item.patch,
        expectedVersion: validateExpectedVersion(item.expectedVersion)
      });
    }

    return dbBatchUpdateRows(sheetName, normalizedUpdates, {
      incrementVersion: true,
      stripSensitive: opts.stripSensitive === true
    });
  }, { timeoutMs: opts.timeoutMs });
}

/**
 * Menonaktifkan record secara lunak (soft delete) di bawah ScriptLock dan optimistic locking.
 * Menolak keras sheet appendOnly (AUDIT_LOG → RBAC_FORBIDDEN).
 *
 * @param {string} sheetName Nama sheet resmi.
 * @param {*} idValue Primary key target.
 * @param {*} expectedVersion Versi yang diharapkan (>= 1).
 * @param {Object=} options { actorUsername?: string, reason?: string, throwIfNotFound?: boolean, stripSensitive?: boolean, timeoutMs?: number }.
 * @return {?{sheetName: string, rowNumber: number, record: Object}}
 */
function dbSoftDeleteRowWithVersion(sheetName, idValue, expectedVersion, options) {
  var opts = (options && typeof options === 'object') ? options : {};
  return withDbScriptLock(function () {
    var schema = getDbSheetSchema(sheetName);
    if (schema.appendOnly === true) {
      throw createApiException(
        API_ERROR_CODES.RBAC_FORBIDDEN,
        'Sheet ' + schema.name + ' bersifat append-only dan tidak dapat diubah atau dihapus.',
        'sheetName'
      );
    }

    var validatedVersion = validateExpectedVersion(expectedVersion);
    return dbSoftDeleteRow(sheetName, idValue, {
      actorUsername: opts.actorUsername,
      reason: opts.reason,
      expectedVersion: validatedVersion,
      incrementVersion: true,
      throwIfNotFound: opts.throwIfNotFound !== false,
      stripSensitive: opts.stripSensitive === true
    });
  }, { timeoutMs: opts.timeoutMs });
}

/**
 * Membaca kolom ID dalam 1 kali operasi batch dan menghitung nomor urut berikutnya.
 * Nilai non-numerik setelah prefix (misal ID dummy PGW-SMK23) diabaikan dengan aman.
 *
 * @param {string} sheetName Nama sheet target.
 * @param {string} idField Nama kolom ID.
 * @param {string} basePrefix Prefix lengkap termasuk tanda hubung akhir.
 * @return {number} Nomor urut berikutnya (>= 1).
 */
function getNextSequenceForPrefix_(sheetName, idField, basePrefix) {
  var values = dbReadColumnValues(sheetName, idField);
  var escaped = escapeRegexLiteral_(basePrefix);
  var pattern = new RegExp('^' + escaped + '(\\d+)$');
  var maxSeq = 0;

  for (var i = 0; i < values.length; i++) {
    var raw = values[i];
    if (raw === null || raw === undefined || raw === '') {
      continue;
    }
    var match = pattern.exec(String(raw).trim());
    if (match) {
      var seqNum = parseInt(match[1], 10);
      if (isFinite(seqNum) && seqNum > maxSeq) {
        maxSeq = seqNum;
      }
    }
  }
  return maxSeq + 1;
}

/**
 * Membentuk prefix sequence sesuai mode format ID resmi docs/DATABASE.md.
 *
 * @param {Object} spec Spesifikasi entitas dari DB_ID_SPECS_.
 * @param {Object} opts Opsi tanggal atau periodId.
 * @return {string} Prefix lengkap diakhiri '-'.
 */
function buildSequenceBasePrefix_(spec, opts) {
  if (spec.mode === 'SEQ') {
    return spec.prefix + '-';
  }

  if (spec.mode === 'YYYYMM_SEQ') {
    var yyyymm;
    if (opts.periodId !== undefined && opts.periodId !== null && String(opts.periodId).trim() !== '') {
      var prd = buildPeriodId(opts.periodId);
      yyyymm = prd.substring(4, 8) + prd.substring(9, 11);
    } else if (opts.year !== undefined && opts.month !== undefined) {
      var prdFromYm = buildPeriodId(opts.year, opts.month);
      yyyymm = prdFromYm.substring(4, 8) + prdFromYm.substring(9, 11);
    } else {
      var isoYm = resolveIsoDateWib_(opts.date);
      yyyymm = isoYm.substring(0, 4) + isoYm.substring(5, 7);
    }
    return spec.prefix + '-' + yyyymm + '-';
  }

  if (spec.mode === 'YYYYMMDD_SEQ') {
    var isoYmd = resolveIsoDateWib_(opts.date);
    var yyyymmdd = isoYmd.substring(0, 4) + isoYmd.substring(5, 7) + isoYmd.substring(8, 10);
    return spec.prefix + '-' + yyyymmdd + '-';
  }

  if (spec.mode === 'PERIOD_SEQ') {
    var periodSource = (opts.periodId !== undefined && opts.periodId !== null)
      ? opts.periodId
      : ((opts.date !== undefined && opts.date !== null) ? opts.date : opts.year);
    var resolvedPeriod = (typeof periodSource === 'string' && /^PRD-(?:ALL|\d{4}-(0[1-9]|1[0-2]|Q[1-4]|S[1-2]|ALL)|\d{6}-\d{6})$/i.test(periodSource.trim()))
      ? periodSource.trim().toUpperCase()
      : buildPeriodId(periodSource, opts.month);
    return spec.prefix + '-' + resolvedPeriod + '-';
  }

  throw createApiException(
    API_ERROR_CODES.VALIDATION_ERROR,
    'Mode prefix ID tidak didukung: ' + String(spec.mode),
    'entityType'
  );
}

/**
 * Menormalkan tanggal opsional menjadi string ISO YYYY-MM-DD (zona waktu WIB).
 *
 * @param {string|Date=} inputDate Input tanggal opsional.
 * @return {string} Tanggal ISO YYYY-MM-DD.
 */
function resolveIsoDateWib_(inputDate) {
  if (inputDate === undefined || inputDate === null || inputDate === '') {
    return getWibTimestamp().substring(0, 10);
  }
  if (isDateObjectLike_(inputDate)) {
    return formatDateObjectToIsoWib_(inputDate);
  }
  if (typeof inputDate === 'string') {
    var dateValidation = validateIsoDate(inputDate, 'date');
    assertValidOrThrow(dateValidation);
    return dateValidation.value;
  }
  throw createApiException(
    API_ERROR_CODES.VALIDATION_ERROR,
    'Format tanggal tidak valid. Gunakan ISO YYYY-MM-DD atau objek Date.',
    'date'
  );
}

/**
 * Memeriksa apakah nilai adalah objek Date lintas realm (aman di Node vm maupun GAS V8).
 *
 * @param {*} value Nilai kandidat.
 * @return {boolean}
 */
function isDateObjectLike_(value) {
  return Object.prototype.toString.call(value) === '[object Date]'
    && typeof value.getTime === 'function'
    && isFinite(value.getTime());
}

/**
 * Mengonversi objek Date menjadi string ISO YYYY-MM-DD pada zona waktu Asia/Jakarta (+07:00).
 *
 * @param {Date} dateObj Objek Date valid.
 * @return {string} YYYY-MM-DD.
 */
function formatDateObjectToIsoWib_(dateObj) {
  if (typeof Utilities !== 'undefined' && Utilities && typeof Utilities.formatDate === 'function') {
    var ymd = Utilities.formatDate(dateObj, APP_META.TIMEZONE, 'yyyyMMdd');
    return ymd.substring(0, 4) + '-' + ymd.substring(4, 6) + '-' + ymd.substring(6, 8);
  }
  var wib = new Date(dateObj.getTime() + 7 * 60 * 60 * 1000);
  return String(wib.getUTCFullYear())
    + '-' + padSequence_(wib.getUTCMonth() + 1, 2)
    + '-' + padSequence_(wib.getUTCDate(), 2);
}

/**
 * @param {*} requestedTimeoutMs Timeout opsional dalam milidetik.
 * @return {number} Timeout tervalidasi 1000..60000 ms.
 */
function resolveLockTimeoutMs_(requestedTimeoutMs) {
  var defaultMs = (typeof DB_CONFIG_CONSTANTS === 'object' && DB_CONFIG_CONSTANTS && DB_CONFIG_CONSTANTS.LOCK_WAIT_TIMEOUT_MS)
    ? DB_CONFIG_CONSTANTS.LOCK_WAIT_TIMEOUT_MS
    : 15000;
  if (requestedTimeoutMs === undefined || requestedTimeoutMs === null || requestedTimeoutMs === '') {
    return defaultMs;
  }
  var parsed = Number(requestedTimeoutMs);
  if (!isFinite(parsed) || parsed <= 0) {
    return defaultMs;
  }
  var clamped = Math.floor(parsed);
  if (clamped < DB_LOCK_MIN_TIMEOUT_MS_) return DB_LOCK_MIN_TIMEOUT_MS_;
  if (clamped > DB_LOCK_MAX_TIMEOUT_MS_) return DB_LOCK_MAX_TIMEOUT_MS_;
  return clamped;
}

/**
 * @param {number} num Bilangan bulat non-negatif.
 * @param {number} length Lebar minimum nol di depan.
 * @return {string}
 */
function padSequence_(num, length) {
  var str = String(num);
  while (str.length < length) {
    str = '0' + str;
  }
  return str;
}

/**
 * @param {string} text String literal.
 * @return {string} String aman untuk konstruktor RegExp.
 */
function escapeRegexLiteral_(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * @param {Object} obj Objek sumber.
 * @return {Object} Salinan dangkal.
 */
function cloneLockRecordShallow_(obj) {
  var copy = {};
  var keys = Object.keys(obj);
  for (var i = 0; i < keys.length; i++) {
    copy[keys[i]] = obj[keys[i]];
  }
  return copy;
}
