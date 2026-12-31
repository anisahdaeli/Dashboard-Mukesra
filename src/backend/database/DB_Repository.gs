/**
 * @fileoverview Repositori terpusat operasi batch CRUD, filter, sorting, pagination,
 * soft delete, dan cache referensi untuk seluruh 17 sheet DB_MUKESRA.
 *
 * Fase 2 — Database Foundation · Modul 2.3 (Repository dan operasi CRUD)
 * Pemilik: Agent 01 — Database Engineer
 *
 * Prinsip arsitektur & performa:
 * - 100% operasi batch (getValues / setValues); tanpa pemanggilan baca/tulis per sel.
 * - Non-destruktif (soft delete only; tanpa penghapusan baris fisik).
 * - Sheet appendOnly (AUDIT_LOG) menolak keras update maupun soft delete (RBAC_FORBIDDEN).
 * - Kolom TEXT/'@' (nip, no_hp, lksdm) selalu diformat Plain Text ('@').
 * - Pencarian dbQuery() tidak pernah menelusuri kolom sensitive (password_hash / password_salt).
 */

/** @const {Array<string>} */
var DB_CACHEABLE_REFERENCE_SHEETS_ = Object.freeze([
  'CONFIG',
  'ROLES',
  'ROLE_PERMISSIONS',
  'DOCUMENT_TYPES',
  'STATUS_REFERENCE'
]);

/** @const {Array<string>} */
var DB_CACHEABLE_OPERATIONAL_SHEETS_ = Object.freeze([
  'MASTER_PEGAWAI',
  'MASTER_PENSIUN',
  'MASTER_MUTASI',
  'MASTER_KP',
  'VERIFICATION_RECORDS',
  'DOCUMENT_RECORDS',
  'PERIODS'
]);

/** @const {Array<string>} */
var DB_PUBLIC_CACHE_AFFECTING_SHEETS_ = Object.freeze([
  'MASTER_PENSIUN',
  'MASTER_MUTASI',
  'MASTER_KP',
  'VERIFICATION_RECORDS',
  'PERIODS',
  'CONFIG'
]);

/** @const {number} */
var DB_CACHE_MAX_BYTES_ = 95000;
/** @const {number} */
var DB_CHUNK_MAX_BYTES_ = 60000;
/** @const {number} */
var DB_MAX_CACHE_CHUNKS_ = 48;
/** @const {number} */
var DB_OPERATIONAL_CACHE_TTL_SECONDS_ = 21600;
/** @const {number} */
var DB_GZIP_THRESHOLD_BYTES_ = 180000;
/** @const {Array<string>} */
var DB_CORE_EDIT_SYNC_SHEETS_ = Object.freeze([
  'MASTER_PEGAWAI',
  'MASTER_PENSIUN',
  'MASTER_MUTASI',
  'MASTER_KP',
  'VERIFICATION_RECORDS',
  'DOCUMENT_RECORDS',
  'PERIODS',
  'CONFIG'
]);
/** @const {Array<string>} */
var DB_PARTITION_PROCESS_TYPES_ = Object.freeze(['PENSIUN', 'MUTASI', 'KP']);

/** @type {Object<string, Array<Object>>} Tier-1 per-execution memory cache. */
var DB_EXEC_SHEET_CACHE_ = {};
/** @type {{hits: number, misses: number}} */
var DB_EXEC_CACHE_STATS_ = { hits: 0, misses: 0 };
/** @type {?string} */
var DB_PUB_VER_MEM_ = null;
/** @type {?string} */
var DB_DATA_VER_MEM_ = null;
/** @type {number} */
var DB_DATA_VER_SEQ_ = 0;

/**
 * Mengosongkan cache memori per-eksekusi dan mereset statistik hit/miss.
 */
function resetDbExecutionCache_() {
  DB_EXEC_SHEET_CACHE_ = {};
  DB_EXEC_CACHE_STATS_ = { hits: 0, misses: 0 };
}

/**
 * Mengembalikan salinan statistik cache memori eksekusi aktif.
 * @return {{hits: number, misses: number}}
 */
function getDbExecutionCacheStats_() {
  return {
    hits: DB_EXEC_CACHE_STATS_.hits,
    misses: DB_EXEC_CACHE_STATS_.misses
  };
}

/**
 * Membaca seluruh record non-kosong dari satu sheet secara batch.
 * Menggunakan cache 2 lapis: Tier-1 memori per-eksekusi + Tier-2 CacheService ber-chunk.
 *
 * @param {string} sheetName Nama sheet resmi.
 * @param {Object=} options { includeRowIndex?: boolean, stripSensitive?: boolean, useCache?: boolean }.
 * @return {Array<Object>} Daftar record.
 */
function dbFindAll(sheetName, options) {
  var opts = (options && typeof options === 'object') ? options : {};
  var includeRowIndex = opts.includeRowIndex === true;
  var stripSensitive = opts.stripSensitive === true;
  var useCache = opts.useCache !== false;
  var isCacheable = isAnyCacheableSheet_(sheetName);

  var records = null;
  if (useCache && !includeRowIndex) {
    if (Object.prototype.hasOwnProperty.call(DB_EXEC_SHEET_CACHE_, sheetName)) {
      records = DB_EXEC_SHEET_CACHE_[sheetName];
      DB_EXEC_CACHE_STATS_.hits += 1;
    } else if (isCacheable) {
      records = readReferenceCache_(sheetName);
      if (records !== null) {
        DB_EXEC_SHEET_CACHE_[sheetName] = records;
        DB_EXEC_CACHE_STATS_.hits += 1;
      }
    }
  }

  if (records === null) {
    DB_EXEC_CACHE_STATS_.misses += 1;
    var headers = getDbSheetHeaders(sheetName);
    var sheet = getDbSheet(sheetName);
    var lastRow = sheet.getLastRow();
    records = [];

    if (lastRow > 1) {
      var rawRows = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
      for (var i = 0; i < rawRows.length; i++) {
        if (isCompletelyEmptyRow_(rawRows[i])) {
          continue;
        }
        var rec = deserializeRowToRecord(sheetName, rawRows[i]);
        if (includeRowIndex) {
          rec._rowNumber = i + 2;
        }
        records.push(rec);
      }
    }

    if (useCache && !includeRowIndex) {
      DB_EXEC_SHEET_CACHE_[sheetName] = records;
      if (isCacheable) {
        writeReferenceCache_(sheetName, records);
      }
    }
  }

  if (stripSensitive) {
    return records.map(function (item) {
      return stripSensitiveDbFields(sheetName, item);
    });
  }

  return records.map(function (item) {
    return cloneShallowObject_(item);
  });
}

/**
 * Membaca seluruh nilai pada satu kolom tertentu dalam 1 kali operasi batch (getValues).
 * Berguna untuk alokasi sequence ID unik tanpa membaca seluruh lebar tabel.
 *
 * @param {string} sheetName Nama sheet resmi.
 * @param {string} fieldName Nama kolom terdaftar pada skema.
 * @return {Array<*>} Array 1D berisi nilai mentah baris data (mulai baris 2).
 */
function dbReadColumnValues(sheetName, fieldName) {
  var indexMap = getDbColumnIndexMap(sheetName);
  if (typeof fieldName !== 'string' || !Object.prototype.hasOwnProperty.call(indexMap, fieldName)) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Kolom tidak terdaftar pada skema ' + sheetName + ': ' + String(fieldName),
      'fieldName'
    );
  }

  var sheet = getDbSheet(sheetName);
  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) {
    return [];
  }

  var colIndex = indexMap[fieldName] + 1;
  var rawCol = sheet.getRange(2, colIndex, lastRow - 1, 1).getValues();
  var values = [];
  for (var i = 0; i < rawCol.length; i++) {
    values.push(rawCol[i][0]);
  }
  return values;
}

/**
 * Membaca tabel referensi statis dengan dukungan CacheService dan forceRefresh.
 *
 * @param {string} sheetName Salah satu dari 5 tabel referensi resmi.
 * @param {Object=} options { forceRefresh?: boolean, stripSensitive?: boolean }.
 * @return {Array<Object>}
 */
function dbGetReferenceTable(sheetName, options) {
  if (!isCacheableReferenceSheet_(sheetName)) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Sheet bukan tabel referensi cacheable: ' + String(sheetName),
      'sheetName'
    );
  }

  var opts = (options && typeof options === 'object') ? options : {};
  if (opts.forceRefresh === true) {
    invalidateDbReferenceCache(sheetName);
  }

  return dbFindAll(sheetName, {
    useCache: true,
    includeRowIndex: false,
    stripSensitive: opts.stripSensitive === true
  });
}

/**
 * Mencari satu record berdasarkan primary key (tunggal atau composite object).
 *
 * @param {string} sheetName Nama sheet resmi.
 * @param {*} idValue Nilai PK tunggal atau objek composite PK (misal { category, code }).
 * @param {Object=} options { includeRowIndex?: boolean, stripSensitive?: boolean, useCache?: boolean }.
 * @return {?Object} Record yang ditemukan atau null.
 */
function dbFindById(sheetName, idValue, options) {
  if (idValue === undefined || idValue === null || idValue === '') {
    return null;
  }

  var schema = getDbSheetSchema(sheetName);
  var targetKey = buildPrimaryKeyValue_(schema.primaryKey, idValue, false);
  if (targetKey === null) {
    return null;
  }

  var rows = dbFindAll(sheetName, options);
  for (var i = 0; i < rows.length; i++) {
    var rowKey = buildPrimaryKeyValue_(schema.primaryKey, rows[i], true);
    if (rowKey === targetKey) {
      return rows[i];
    }
  }
  return null;
}

/**
 * Mencari seluruh record yang cocok pada satu kolom tertentu.
 *
 * @param {string} sheetName Nama sheet resmi.
 * @param {string} fieldName Nama kolom terdaftar di skema.
 * @param {*} fieldValue Nilai yang dicari.
 * @param {Object=} options { caseInsensitive?: boolean, includeRowIndex?: boolean, stripSensitive?: boolean, useCache?: boolean }.
 * @return {Array<Object>}
 */
function dbFindByField(sheetName, fieldName, fieldValue, options) {
  var indexMap = getDbColumnIndexMap(sheetName);
  if (typeof fieldName !== 'string' || !Object.prototype.hasOwnProperty.call(indexMap, fieldName)) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Kolom tidak terdaftar pada skema ' + sheetName + ': ' + String(fieldName),
      'fieldName'
    );
  }

  var opts = (options && typeof options === 'object') ? options : {};
  var caseInsensitive = opts.caseInsensitive === true;
  var schema = getDbSheetSchema(sheetName);
  var colDef = schema.columns[indexMap[fieldName]];
  var isTextCol = colDef && (colDef.type === DB_COLUMN_TYPES.TEXT || colDef.numberFormat === '@');
  var expected = isTextCol && fieldValue !== null && fieldValue !== undefined
    ? String(fieldValue)
    : fieldValue;

  var rows = dbFindAll(sheetName, opts);
  var matched = [];
  for (var i = 0; i < rows.length; i++) {
    var actual = rows[i][fieldName];
    if (isTextCol && actual !== null && actual !== undefined) {
      actual = String(actual);
    }
    var isEqual = caseInsensitive
      ? String(actual == null ? '' : actual).toLowerCase() === String(expected == null ? '' : expected).toLowerCase()
      : actual === expected;
    if (isEqual) {
      matched.push(rows[i]);
    }
  }
  return matched;
}

/**
 * Mencari satu record pertama yang memenuhi objek filter atau fungsi predikat.
 *
 * @param {string} sheetName Nama sheet resmi.
 * @param {Object|Function} filtersOrPredicate Objek key-value filter atau fungsi predikat.
 * @param {Object=} options { includeRowIndex?: boolean, stripSensitive?: boolean, useCache?: boolean }.
 * @return {?Object} Record pertama yang cocok atau null.
 */
function dbFindOne(sheetName, filtersOrPredicate, options) {
  var rows = dbFindAll(sheetName, options);
  var isPredicate = typeof filtersOrPredicate === 'function';

  for (var i = 0; i < rows.length; i++) {
    if (isPredicate) {
      if (filtersOrPredicate(rows[i])) {
        return rows[i];
      }
    } else if (matchesFilterObject_(rows[i], filtersOrPredicate)) {
      return rows[i];
    }
  }
  return null;
}

/**
 * Query batch dengan filter, pencarian substring (non-sensitif), sorting, dan pagination.
 *
 * @param {string} sheetName Nama sheet resmi.
 * @param {Object=} queryOptions { search?, searchFields?, filters?, sortBy?, sortDir?, page?, pageSize?, stripSensitive?, useCache? }.
 * @return {{items: Array<Object>, meta: Object, totalItems: number}}
 */
function dbQuery(sheetName, queryOptions) {
  var opts = (queryOptions && typeof queryOptions === 'object') ? queryOptions : {};
  var schema = getDbSheetSchema(sheetName);
  var indexMap = getDbColumnIndexMap(sheetName);
  var sensitiveCols = getDbSensitiveColumns(sheetName);
  var pagination = validatePaginationParams({
    page: opts.page,
    pageSize: opts.pageSize,
    sortDir: opts.sortDir
  });

  var rows = dbFindAll(sheetName, {
    includeRowIndex: false,
    stripSensitive: false,
    useCache: opts.useCache !== false
  });

  // 1. Filter key-value (mendukung nilai tunggal atau array IN-match).
  var filtered = [];
  var filters = (opts.filters && typeof opts.filters === 'object' && !Array.isArray(opts.filters))
    ? opts.filters
    : null;
  var searchQuery = (typeof opts.search === 'string') ? opts.search.trim().toLowerCase() : '';
  var searchFields = resolveSearchFields_(schema, indexMap, sensitiveCols, opts.searchFields);

  for (var i = 0; i < rows.length; i++) {
    var rec = rows[i];
    if (filters && !matchesFilterObject_(rec, filters)) {
      continue;
    }
    if (searchQuery) {
      var found = false;
      for (var s = 0; s < searchFields.length; s++) {
        var val = rec[searchFields[s]];
        if (val !== null && val !== undefined && String(val).toLowerCase().indexOf(searchQuery) !== -1) {
          found = true;
          break;
        }
      }
      if (!found) {
        continue;
      }
    }
    filtered.push(rec);
  }

  // 2. Sorting (nilai kosong/null selalu diletakkan di akhir).
  if (typeof opts.sortBy === 'string' && Object.prototype.hasOwnProperty.call(indexMap, opts.sortBy)) {
    var sortKey = opts.sortBy;
    var direction = pagination.sortDir === 'desc' ? -1 : 1;
    filtered.sort(function (a, b) {
      return compareSortValues_(a[sortKey], b[sortKey], direction);
    });
  }

  // 3. Pagination.
  var totalItems = filtered.length;
  var startIdx = (pagination.page - 1) * pagination.pageSize;
  var pageSlice = filtered.slice(startIdx, startIdx + pagination.pageSize);
  var items = opts.stripSensitive === true
    ? pageSlice.map(function (item) { return stripSensitiveDbFields(sheetName, item); })
    : pageSlice;

  return {
    items: items,
    meta: createPaginationMeta(pagination.page, pagination.pageSize, totalItems),
    totalItems: totalItems
  };
}

/**
 * Menambahkan banyak baris sekaligus secara batch (1 kali setValues).
 *
 * @param {string} sheetName Nama sheet resmi.
 * @param {Array<Object>} records Daftar objek record yang akan ditambahkan.
 * @param {Object=} options { stripSensitive?: boolean }.
 * @return {{sheetName: string, insertedCount: number, startRow: number, endRow: number, records: Array<Object>}}
 */
function dbInsertRows(sheetName, records, options) {
  if (!Array.isArray(records) || records.length === 0) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Parameter records harus berupa array non-kosong.',
      'records'
    );
  }

  var opts = (options && typeof options === 'object') ? options : {};
  var headers = getDbSheetHeaders(sheetName);
  var rows = [];
  var normalizedRecords = [];

  for (var i = 0; i < records.length; i++) {
    var rec = records[i];
    if (!rec || typeof rec !== 'object' || Array.isArray(rec)) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Setiap item records pada index ' + i + ' harus berupa objek.',
        'records'
      );
    }
    var serialized = serializeRecordToRow(sheetName, rec);
    rows.push(serialized);
    var savedRec = deserializeRowToRecord(sheetName, serialized);
    normalizedRecords.push(opts.stripSensitive === true ? stripSensitiveDbFields(sheetName, savedRec) : savedRec);
  }

  var sheet = getDbSheet(sheetName);
  var startRow = Math.max(sheet.getLastRow(), DB_CONFIG_CONSTANTS.HEADER_ROW_INDEX) + 1;
  var plainTextCols = getDbPlainTextColumnIndexes(sheetName);
  applyRepoPlainTextFormat_(sheet, startRow, rows.length, plainTextCols);
  sheet.getRange(startRow, 1, rows.length, headers.length).setValues(rows);

  invalidateDbSheetCache(sheetName);

  return {
    sheetName: sheetName,
    insertedCount: rows.length,
    startRow: startRow,
    endRow: startRow + rows.length - 1,
    records: normalizedRecords
  };
}

/**
 * Menambahkan satu baris record baru (delegasi ke dbInsertRows).
 *
 * @param {string} sheetName Nama sheet resmi.
 * @param {Object} record Objek record.
 * @param {Object=} options { stripSensitive?: boolean }.
 * @return {{sheetName: string, rowNumber: number, record: Object}}
 */
function dbInsertRow(sheetName, record, options) {
  var result = dbInsertRows(sheetName, [record], options);
  return {
    sheetName: sheetName,
    rowNumber: result.startRow,
    record: result.records[0]
  };
}

/**
 * Memperbarui satu baris berdasarkan primary key.
 * Ditolak tegas pada sheet appendOnly (AUDIT_LOG).
 *
 * @param {string} sheetName Nama sheet resmi.
 * @param {*} idValue Nilai PK tunggal atau objek composite PK.
 * @param {Object} patchObj Field yang diperbarui (dilarang mengubah PK / kolom tak dikenal).
 * @param {Object=} options { throwIfNotFound?: boolean, stripSensitive?: boolean, expectedVersion?: number, incrementVersion?: boolean }.
 * @return {?{sheetName: string, rowNumber: number, record: Object}}
 */
function dbUpdateRow(sheetName, idValue, patchObj, options) {
  var schema = getDbSheetSchema(sheetName);
  assertSheetMutable_(schema);
  validatePatchObject_(schema, patchObj);

  var opts = (options && typeof options === 'object') ? options : {};
  var hasExpectedVersion = opts.expectedVersion !== undefined && opts.expectedVersion !== null;
  var useVersionControl = hasExpectedVersion || opts.incrementVersion === true;
  var validatedExpectedVersion = null;

  if (useVersionControl) {
    assertSheetSupportsVersion_(sheetName, patchObj);
    if (hasExpectedVersion) {
      validatedExpectedVersion = (typeof validateExpectedVersion === 'function')
        ? validateExpectedVersion(opts.expectedVersion)
        : validateRepoExpectedVersion_(opts.expectedVersion);
    }
  }

  var targetKey = buildPrimaryKeyValue_(schema.primaryKey, idValue, false);
  if (targetKey === null) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Primary key target wajib diisi.', 'id');
  }

  var existingRows = dbFindAll(sheetName, { includeRowIndex: true, useCache: false });
  var matched = null;
  for (var i = 0; i < existingRows.length; i++) {
    if (buildPrimaryKeyValue_(schema.primaryKey, existingRows[i], true) === targetKey) {
      matched = existingRows[i];
      break;
    }
  }

  if (!matched) {
    if (opts.throwIfNotFound === true) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Record tidak ditemukan pada ' + sheetName + '.',
        'id'
      );
    }
    return null;
  }

  var rowNumber = matched._rowNumber;
  delete matched._rowNumber;

  if (hasExpectedVersion) {
    if (typeof assertExpectedVersion === 'function') {
      assertExpectedVersion(matched, validatedExpectedVersion);
    } else {
      assertRepoExpectedVersion_(matched, validatedExpectedVersion);
    }
  }

  var merged = applyPatch_(matched, patchObj);
  if (useVersionControl && opts.incrementVersion !== false) {
    merged.version = (typeof computeNextVersion === 'function')
      ? computeNextVersion(matched)
      : computeRepoNextVersion_(matched);
  }

  var headers = getDbSheetHeaders(sheetName);
  var serialized = serializeRecordToRow(sheetName, merged);

  var sheet = getDbSheet(sheetName);
  var plainTextCols = getDbPlainTextColumnIndexes(sheetName);
  applyRepoPlainTextFormat_(sheet, rowNumber, 1, plainTextCols);
  sheet.getRange(rowNumber, 1, 1, headers.length).setValues([serialized]);

  invalidateDbSheetCache(sheetName);

  var updatedRecord = deserializeRowToRecord(sheetName, serialized);
  return {
    sheetName: sheetName,
    rowNumber: rowNumber,
    record: opts.stripSensitive === true ? stripSensitiveDbFields(sheetName, updatedRecord) : updatedRecord
  };
}

/**
 * Memperbarui banyak baris dalam 1 kali baca (getValues) dan 1 kali tulis (setValues)
 * pada rentang baris terpengaruh. Ditolak tegas pada sheet appendOnly (AUDIT_LOG).
 *
 * @param {string} sheetName Nama sheet resmi.
 * @param {Array<{id: *, patch: Object, expectedVersion?: number}>} updates Daftar perubahan.
 * @param {Object=} options { stripSensitive?: boolean, incrementVersion?: boolean }.
 * @return {{sheetName: string, updatedCount: number, records: Array<Object>}}
 */
function dbBatchUpdateRows(sheetName, updates, options) {
  var schema = getDbSheetSchema(sheetName);
  assertSheetMutable_(schema);

  if (!Array.isArray(updates) || updates.length === 0) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Parameter updates harus berupa array non-kosong.',
      'updates'
    );
  }

  var opts = (options && typeof options === 'object') ? options : {};
  var anyExpectedVersion = false;
  for (var v = 0; v < updates.length; v++) {
    var candidate = updates[v];
    if (candidate && typeof candidate === 'object'
      && candidate.expectedVersion !== undefined && candidate.expectedVersion !== null) {
      anyExpectedVersion = true;
      break;
    }
  }
  var useVersionControl = anyExpectedVersion || opts.incrementVersion === true;
  if (useVersionControl) {
    assertSheetSupportsVersion_(sheetName, null);
  }

  var headers = getDbSheetHeaders(sheetName);
  var patchByKey = {};
  var expectedVersionByKey = {};
  var requestedKeys = [];

  for (var i = 0; i < updates.length; i++) {
    var item = updates[i];
    if (!item || typeof item !== 'object') {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Item updates tidak valid pada index ' + i + '.', 'updates');
    }
    validatePatchObject_(schema, item.patch);
    if (useVersionControl && Object.prototype.hasOwnProperty.call(item.patch, 'version')) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Kolom version dikelola otomatis oleh optimistic locking dan tidak boleh diisi manual.',
        'version'
      );
    }

    var key = buildPrimaryKeyValue_(schema.primaryKey, item.id, false);
    if (key === null) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Primary key target wajib diisi pada index ' + i + '.', 'id');
    }

    if (item.expectedVersion !== undefined && item.expectedVersion !== null) {
      var parsedVer = (typeof validateExpectedVersion === 'function')
        ? validateExpectedVersion(item.expectedVersion)
        : validateRepoExpectedVersion_(item.expectedVersion);
      if (Object.prototype.hasOwnProperty.call(expectedVersionByKey, key)
        && expectedVersionByKey[key] !== parsedVer) {
        throw createApiException(
          API_ERROR_CODES.VALIDATION_ERROR,
          'Nilai expectedVersion tidak konsisten untuk primary key: ' + key,
          'expectedVersion'
        );
      }
      expectedVersionByKey[key] = parsedVer;
    }

    if (!Object.prototype.hasOwnProperty.call(patchByKey, key)) {
      requestedKeys.push(key);
      patchByKey[key] = item.patch;
    } else {
      patchByKey[key] = applyPatch_(patchByKey[key], item.patch);
    }
  }

  var sheet = getDbSheet(sheetName);
  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Tidak ada data pada ' + sheetName + ' untuk diperbarui.',
      'id'
    );
  }

  var rawRows = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
  var matchedKeys = {};
  var pendingWrites = [];
  var minIdx = rawRows.length;
  var maxIdx = -1;
  var updatedRecords = [];

  for (var r = 0; r < rawRows.length; r++) {
    if (isCompletelyEmptyRow_(rawRows[r])) {
      continue;
    }
    var rec = deserializeRowToRecord(sheetName, rawRows[r]);
    var rowKey = buildPrimaryKeyValue_(schema.primaryKey, rec, true);
    if (rowKey !== null && Object.prototype.hasOwnProperty.call(patchByKey, rowKey)) {
      if (Object.prototype.hasOwnProperty.call(expectedVersionByKey, rowKey)) {
        if (typeof assertExpectedVersion === 'function') {
          assertExpectedVersion(rec, expectedVersionByKey[rowKey]);
        } else {
          assertRepoExpectedVersion_(rec, expectedVersionByKey[rowKey]);
        }
      }
      matchedKeys[rowKey] = true;
      var merged = applyPatch_(rec, patchByKey[rowKey]);
      if (useVersionControl && opts.incrementVersion !== false) {
        merged.version = (typeof computeNextVersion === 'function')
          ? computeNextVersion(rec)
          : computeRepoNextVersion_(rec);
      }
      var serialized = serializeRecordToRow(sheetName, merged);
      pendingWrites.push({ rowIndex: r, serialized: serialized });
      if (r < minIdx) minIdx = r;
      if (r > maxIdx) maxIdx = r;
      var saved = deserializeRowToRecord(sheetName, serialized);
      updatedRecords.push(opts.stripSensitive === true ? stripSensitiveDbFields(sheetName, saved) : saved);
    }
  }

  var missingKeys = [];
  for (var k = 0; k < requestedKeys.length; k++) {
    if (!matchedKeys[requestedKeys[k]]) {
      missingKeys.push(requestedKeys[k]);
    }
  }
  if (missingKeys.length > 0) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Beberapa record tidak ditemukan pada ' + sheetName + ': ' + missingKeys.join(', '),
      'id'
    );
  }

  for (var w = 0; w < pendingWrites.length; w++) {
    rawRows[pendingWrites[w].rowIndex] = pendingWrites[w].serialized;
  }

  var startRow = minIdx + 2;
  var rowCount = maxIdx - minIdx + 1;
  var sliceToWrite = rawRows.slice(minIdx, maxIdx + 1);
  var plainTextCols = getDbPlainTextColumnIndexes(sheetName);
  applyRepoPlainTextFormat_(sheet, startRow, rowCount, plainTextCols);
  sheet.getRange(startRow, 1, rowCount, headers.length).setValues(sliceToWrite);

  invalidateDbSheetCache(sheetName);

  return {
    sheetName: sheetName,
    updatedCount: updatedRecords.length,
    records: updatedRecords
  };
}

/**
 * Menonaktifkan satu record secara lunak (soft delete / soft archive) tanpa menghapus baris fisik.
 * Ditolak tegas pada sheet appendOnly (AUDIT_LOG).
 *
 * @param {string} sheetName Nama sheet resmi.
 * @param {*} idValue Nilai PK target.
 * @param {Object=} options { actorUsername?: string, reason?: string, throwIfNotFound?: boolean, stripSensitive?: boolean, expectedVersion?: number, incrementVersion?: boolean }.
 * @return {?{sheetName: string, rowNumber: number, record: Object}}
 */
function dbSoftDeleteRow(sheetName, idValue, options) {
  var schema = getDbSheetSchema(sheetName);
  assertSheetMutable_(schema);

  var opts = (options && typeof options === 'object') ? options : {};
  var indexMap = getDbColumnIndexMap(sheetName);
  var ts = getWibTimestamp();
  var patch = {};

  if (Object.prototype.hasOwnProperty.call(indexMap, 'record_status')) {
    patch.record_status = 'VOID';
  } else if (Object.prototype.hasOwnProperty.call(indexMap, 'status')) {
    patch.status = 'NONAKTIF';
  } else if (Object.prototype.hasOwnProperty.call(indexMap, 'is_active')) {
    patch.is_active = false;
  } else if (Object.prototype.hasOwnProperty.call(indexMap, 'is_current')) {
    patch.is_current = false;
    if (Object.prototype.hasOwnProperty.call(indexMap, 'archived_at')) {
      patch.archived_at = ts;
    }
  } else {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Sheet ' + sheetName + ' tidak mendukung soft delete otomatis.',
      'sheetName'
    );
  }

  if (Object.prototype.hasOwnProperty.call(indexMap, 'updated_at')) {
    patch.updated_at = ts;
  }
  if (opts.actorUsername && Object.prototype.hasOwnProperty.call(indexMap, 'updated_by')) {
    patch.updated_by = opts.actorUsername;
  }
  if (opts.reason && Object.prototype.hasOwnProperty.call(indexMap, 'keterangan')) {
    patch.keterangan = opts.reason;
  }

  return dbUpdateRow(sheetName, idValue, patch, {
    throwIfNotFound: opts.throwIfNotFound === true,
    stripSensitive: opts.stripSensitive === true,
    expectedVersion: opts.expectedVersion,
    incrementVersion: opts.incrementVersion
  });
}

/**
 * Menghapus cache referensi untuk satu sheet atau seluruh 5 tabel referensi.
 *
 * @param {string=} sheetName Nama sheet opsional.
 * @return {Array<string>} Daftar sheet yang cache-nya diinvalidasi.
 */
function invalidateDbSheetCache(sheetName) {
  var targets = sheetName
    ? [sheetName]
    : DB_CACHEABLE_REFERENCE_SHEETS_.concat(DB_CACHEABLE_OPERATIONAL_SHEETS_);
  var cache = getScriptCacheSafe_();
  var removed = [];
  var shouldBumpPub = false;

  for (var i = 0; i < targets.length; i++) {
    var tgt = targets[i];
    delete DB_EXEC_SHEET_CACHE_[tgt];
    if (DB_PUBLIC_CACHE_AFFECTING_SHEETS_.indexOf(tgt) !== -1) {
      shouldBumpPub = true;
    }
    if (!cache) continue;
    var baseKey = getReferenceCacheKey_(tgt);
    try {
      var rawMeta = cache.get(baseKey);
      if (rawMeta && rawMeta.charAt(0) === '{') {
        try {
          var meta = JSON.parse(rawMeta);
          if (meta && meta.__chunked === true && meta.count > 0) {
            for (var c = 0; c < meta.count; c++) {
              cache.remove(baseKey + '_C' + c);
            }
          }
        } catch (parseErr) {
          // Tetap lanjut hapus baseKey.
        }
      }
      cache.remove(baseKey);
      // Hapus pula partisi cache per process_type bila ada.
      if (tgt === 'VERIFICATION_RECORDS' || tgt === 'DOCUMENT_RECORDS') {
        for (var ptIdx = 0; ptIdx < DB_PARTITION_PROCESS_TYPES_.length; ptIdx++) {
          var partKey = baseKey + '__' + DB_PARTITION_PROCESS_TYPES_[ptIdx];
          try {
            var partMetaRaw = cache.get(partKey);
            if (partMetaRaw && partMetaRaw.charAt(0) === '{') {
              var partMeta = JSON.parse(partMetaRaw);
              if (partMeta && partMeta.__chunked === true && partMeta.count > 0) {
                for (var pc = 0; pc < partMeta.count; pc++) {
                  cache.remove(partKey + '_C' + pc);
                }
              }
            }
            cache.remove(partKey);
          } catch (partErr) {
            // Abaikan error pembersihan partisi.
          }
          delete DB_EXEC_SHEET_CACHE_[tgt + '__' + DB_PARTITION_PROCESS_TYPES_[ptIdx]];
        }
      }
      removed.push(tgt);
    } catch (err) {
      // Kegagalan CacheService tidak boleh mengganggu operasi database utama.
    }
  }

  if (shouldBumpPub) {
    bumpPublicDashboardCacheVersion_();
  }
  bumpGlobalDataVersion_();
  return removed;
}

function invalidateDbReferenceCache(sheetName) {
  return invalidateDbSheetCache(sheetName);
}

/**
 * @param {Object} schema Definisi skema sheet.
 */
function assertSheetMutable_(schema) {
  if (schema.appendOnly === true) {
    throw createApiException(
      API_ERROR_CODES.RBAC_FORBIDDEN,
      'Sheet ' + schema.name + ' bersifat append-only dan tidak dapat diubah atau dihapus.',
      'sheetName'
    );
  }
}

/**
 * @param {Object} schema Definisi skema sheet.
 * @param {*} patchObj Objek perubahan.
 */
function validatePatchObject_(schema, patchObj) {
  if (!patchObj || typeof patchObj !== 'object' || Array.isArray(patchObj)) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Parameter patch harus berupa objek.',
      'patch'
    );
  }

  var indexMap = getDbColumnIndexMap(schema.name);
  var pkList = Array.isArray(schema.primaryKey) ? schema.primaryKey : [schema.primaryKey];
  var keys = Object.keys(patchObj);
  if (keys.length === 0) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Parameter patch tidak boleh kosong.',
      'patch'
    );
  }

  for (var i = 0; i < keys.length; i++) {
    var key = keys[i];
    if (!Object.prototype.hasOwnProperty.call(indexMap, key)) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Kolom tidak terdaftar pada skema ' + schema.name + ': ' + key,
        key
      );
    }
    if (pkList.indexOf(key) !== -1) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Kolom primary key tidak boleh diubah: ' + key,
        key
      );
    }
  }
}

/**
 * @param {string|Array<string>} pkDef Definisi PK.
 * @param {*} valueOrRecord Nilai PK tunggal, objek PK, atau record penuh.
 * @param {boolean} fromRecord True jika sumber adalah record sheet.
 * @return {?string} Representasi kanonik PK.
 */
function buildPrimaryKeyValue_(pkDef, valueOrRecord, fromRecord) {
  if (Array.isArray(pkDef)) {
    if (!valueOrRecord || typeof valueOrRecord !== 'object') {
      return null;
    }
    var parts = [];
    for (var i = 0; i < pkDef.length; i++) {
      var part = valueOrRecord[pkDef[i]];
      if (part === undefined || part === null || String(part) === '') {
        return null;
      }
      parts.push(String(part));
    }
    return parts.join('::');
  }

  if (fromRecord) {
    if (!valueOrRecord || typeof valueOrRecord !== 'object') {
      return null;
    }
    var v = valueOrRecord[pkDef];
    return (v === undefined || v === null || String(v) === '') ? null : String(v);
  }

  if (valueOrRecord === undefined || valueOrRecord === null || String(valueOrRecord) === '') {
    return null;
  }
  return String(valueOrRecord);
}

/**
 * @param {Object} record Objek record.
 * @param {Object} filters Objek filter key-value (nilai array = IN match).
 * @return {boolean}
 */
function matchesFilterObject_(record, filters) {
  if (!filters || typeof filters !== 'object' || Array.isArray(filters)) {
    return true;
  }
  var keys = Object.keys(filters);
  for (var i = 0; i < keys.length; i++) {
    var key = keys[i];
    var expected = filters[key];
    if (expected === undefined || expected === null || expected === '') {
      continue;
    }
    var actual = record[key];
    if (Array.isArray(expected)) {
      var matchedAny = false;
      for (var j = 0; j < expected.length; j++) {
        if (actual === expected[j] || String(actual == null ? '' : actual) === String(expected[j])) {
          matchedAny = true;
          break;
        }
      }
      if (!matchedAny) {
        return false;
      }
    } else if (actual !== expected && String(actual == null ? '' : actual) !== String(expected)) {
      return false;
    }
  }
  return true;
}

/**
 * @param {Object} schema Definisi skema.
 * @param {Object} indexMap Peta nama kolom ke indeks.
 * @param {Array<string>} sensitiveCols Daftar kolom sensitif yang selalu dikecualikan.
 * @param {Array<string>=} requestedFields Daftar field pencarian opsional.
 * @return {Array<string>}
 */
function resolveSearchFields_(schema, indexMap, sensitiveCols, requestedFields) {
  var result = [];
  if (Array.isArray(requestedFields) && requestedFields.length > 0) {
    for (var i = 0; i < requestedFields.length; i++) {
      var name = requestedFields[i];
      if (Object.prototype.hasOwnProperty.call(indexMap, name) && sensitiveCols.indexOf(name) === -1) {
        result.push(name);
      }
    }
    return result;
  }

  for (var j = 0; j < schema.columns.length; j++) {
    var col = schema.columns[j];
    if (!col.sensitive) {
      result.push(col.name);
    }
  }
  return result;
}

/**
 * @param {*} a Nilai kiri.
 * @param {*} b Nilai kanan.
 * @param {number} direction 1 untuk asc, -1 untuk desc.
 * @return {number}
 */
function compareSortValues_(a, b, direction) {
  var aEmpty = a === undefined || a === null || a === '';
  var bEmpty = b === undefined || b === null || b === '';
  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1;
  if (bEmpty) return -1;

  if (typeof a === 'number' && typeof b === 'number') {
    return (a - b) * direction;
  }
  return String(a).localeCompare(String(b)) * direction;
}

/**
 * @param {Array<*>} row Baris mentah sheet.
 * @return {boolean}
 */
function isCompletelyEmptyRow_(row) {
  if (!Array.isArray(row)) {
    return true;
  }
  for (var i = 0; i < row.length; i++) {
    if (row[i] !== '' && row[i] !== null && row[i] !== undefined) {
      return false;
    }
  }
  return true;
}

/**
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet Sheet target.
 * @param {number} startRow Baris awal (1-based).
 * @param {number} numRows Jumlah baris.
 * @param {Array<number>} columnIndexes Indeks kolom 1-based.
 */
function applyRepoPlainTextFormat_(sheet, startRow, numRows, columnIndexes) {
  for (var i = 0; i < columnIndexes.length; i++) {
    sheet.getRange(startRow, columnIndexes[i], numRows, 1)
      .setNumberFormat(DB_CONFIG_CONSTANTS.PLAIN_TEXT_NUMBER_FORMAT);
  }
}

/**
 * @param {Object} base Objek dasar.
 * @param {Object} patch Perubahan.
 * @return {Object} Salinan baru hasil penggabungan.
 */
function applyPatch_(base, patch) {
  var merged = cloneShallowObject_(base);
  var keys = Object.keys(patch);
  for (var i = 0; i < keys.length; i++) {
    merged[keys[i]] = patch[keys[i]];
  }
  return merged;
}

/**
 * @param {Object} obj Objek sumber.
 * @return {Object} Salinan dangkal.
 */
function cloneShallowObject_(obj) {
  var copy = {};
  var keys = Object.keys(obj);
  for (var i = 0; i < keys.length; i++) {
    copy[keys[i]] = obj[keys[i]];
  }
  return copy;
}

/**
 * @param {string} sheetName Nama sheet.
 * @return {boolean}
 */
function isCacheableReferenceSheet_(sheetName) {
  return DB_CACHEABLE_REFERENCE_SHEETS_.indexOf(sheetName) !== -1;
}

/**
 * @param {string} sheetName Nama sheet.
 * @return {boolean}
 */
function isCacheableOperationalSheet_(sheetName) {
  return DB_CACHEABLE_OPERATIONAL_SHEETS_.indexOf(sheetName) !== -1;
}

/**
 * @param {string} sheetName Nama sheet.
 * @return {boolean}
 */
function isAnyCacheableSheet_(sheetName) {
  return isCacheableReferenceSheet_(sheetName) || isCacheableOperationalSheet_(sheetName);
}

/**
 * @param {string} sheetName Nama sheet.
 * @return {string}
 */
function getReferenceCacheKey_(sheetName) {
  var prefix = isCacheableReferenceSheet_(sheetName) ? 'DB_REF_' : 'DB_OPS_';
  return prefix + getAppEnvironment() + '_' + sheetName;
}

/**
 * Membaca versi generasi cache publik untuk invalidasi O(1) yang terisolasi dari cache privat.
 * @return {string}
 */
function getPublicDashboardCacheVersion_() {
  var cache = getScriptCacheSafe_();
  if (!cache) return DB_PUB_VER_MEM_ || '1';
  var verKey = 'DB_PUB_VER_' + getAppEnvironment();
  try {
    var v = cache.get(verKey);
    if (v) {
      DB_PUB_VER_MEM_ = String(v);
      return DB_PUB_VER_MEM_;
    }
    var initVer = DB_PUB_VER_MEM_ || '1';
    cache.put(verKey, initVer, 21600);
    return initVer;
  } catch (e) {
    return DB_PUB_VER_MEM_ || '1';
  }
}

/**
 * Membaca versi global data (untuk sinkronisasi real-time / SWR lintas tab & pengguna).
 * Disimpan di memori, CacheService, dan fallback PropertiesService.
 * @return {string}
 */
function getGlobalDataVersion_() {
  var verKey = 'DB_DATA_VER_' + getAppEnvironment();
  var cache = getScriptCacheSafe_();
  if (cache) {
    try {
      var cached = cache.get(verKey);
      if (cached) {
        DB_DATA_VER_MEM_ = String(cached);
        return DB_DATA_VER_MEM_;
      }
    } catch (e) {
      // Lanjut fallback PropertiesService.
    }
  }
  if (typeof PropertiesService !== 'undefined' && PropertiesService && typeof PropertiesService.getScriptProperties === 'function') {
    try {
      var propVal = PropertiesService.getScriptProperties().getProperty(verKey);
      if (propVal) {
        DB_DATA_VER_MEM_ = String(propVal);
        if (cache) {
          try { cache.put(verKey, DB_DATA_VER_MEM_, 21600); } catch (ce) {}
        }
        return DB_DATA_VER_MEM_;
      }
    } catch (pe) {
      // Best-effort.
    }
  }
  return DB_DATA_VER_MEM_ || '1';
}

/**
 * Menaikkan versi global data secara monotonik setiap kali ada operasi tulis.
 * @return {string}
 */
function bumpGlobalDataVersion_() {
  DB_DATA_VER_SEQ_ += 1;
  var nextVer = String(Date.now()) + '-' + String(DB_DATA_VER_SEQ_);
  DB_DATA_VER_MEM_ = nextVer;
  var verKey = 'DB_DATA_VER_' + getAppEnvironment();
  var cache = getScriptCacheSafe_();
  if (cache) {
    try { cache.put(verKey, nextVer, 21600); } catch (e) {}
  }
  if (typeof PropertiesService !== 'undefined' && PropertiesService && typeof PropertiesService.getScriptProperties === 'function') {
    try {
      PropertiesService.getScriptProperties().setProperty(verKey, nextVer);
    } catch (pe) {}
  }
  return nextVer;
}

/**
 * Menaikkan versi generasi cache publik agar seluruh entri monitoring publik lama langsung basi.
 */
function bumpPublicDashboardCacheVersion_() {
  DB_DATA_VER_SEQ_ += 1;
  var nextVer = String(Date.now()) + '-' + String(DB_DATA_VER_SEQ_);
  DB_PUB_VER_MEM_ = nextVer;
  var cache = getScriptCacheSafe_();
  if (!cache) return;
  try {
    cache.put('DB_PUB_VER_' + getAppEnvironment(), nextVer, 21600);
  } catch (e) {
    // Best-effort.
  }
}

/**
 * Membaca entri cache monitoring publik (terisolasi dari data privat/login).
 * @param {string} subKey
 * @return {?Object}
 */
function dbReadPublicCache(subKey) {
  var cache = getScriptCacheSafe_();
  if (!cache || !subKey) return null;
  var fullKey = 'PUB_DASH_' + getAppEnvironment() + '_' + getPublicDashboardCacheVersion_() + '_' + subKey;
  try {
    var raw = cache.get(fullKey);
    if (!raw) return null;
    var parsed = JSON.parse(raw);
    return (parsed && typeof parsed === 'object') ? parsed : null;
  } catch (e) {
    return null;
  }
}

/**
 * Menyimpan entri cache monitoring publik (terisolasi dari data privat/login).
 * @param {string} subKey
 * @param {Object} valueObj
 * @param {number=} ttlSeconds
 */
function dbWritePublicCache(subKey, valueObj, ttlSeconds) {
  var cache = getScriptCacheSafe_();
  if (!cache || !subKey || !valueObj) return;
  var fullKey = 'PUB_DASH_' + getAppEnvironment() + '_' + getPublicDashboardCacheVersion_() + '_' + subKey;
  try {
    var raw = JSON.stringify(valueObj);
    if (raw.length <= DB_CHUNK_MAX_BYTES_) {
      cache.put(fullKey, raw, Number(ttlSeconds) || 180);
    }
  } catch (e) {
    // Best-effort.
  }
}

/**
 * Membaca entri cache agregasi/metrik yang terikat pada versi data global (invalidasi O(1) saat data_version berubah).
 * @param {string} namespace Ruang nama cache (mis. 'DASH_METRICS').
 * @param {string} subKey Kunci query ter-normalisasi.
 * @return {?Object}
 */
function dbReadVersionedMetricsCache(namespace, subKey) {
  var cache = getScriptCacheSafe_();
  if (!cache || !namespace || !subKey) return null;
  var ns = String(namespace).replace(/[^A-Za-z0-9_]/g, '').substring(0, 24);
  var keyTail = String(subKey).substring(0, 140);
  var fullKey = 'MET_' + ns + '_' + getAppEnvironment() + '_' + getGlobalDataVersion_() + '_' + keyTail;
  try {
    var raw = cache.get(fullKey);
    if (!raw) return null;
    var parsed = JSON.parse(raw);
    return (parsed && typeof parsed === 'object') ? parsed : null;
  } catch (e) {
    return null;
  }
}

/**
 * Menyimpan entri cache agregasi/metrik yang terikat pada versi data global.
 * @param {string} namespace Ruang nama cache (mis. 'DASH_METRICS').
 * @param {string} subKey Kunci query ter-normalisasi.
 * @param {Object} payloadObj Objek JSON serializable.
 * @param {number=} ttlSeconds Default 180 detik.
 */
function dbWriteVersionedMetricsCache(namespace, subKey, payloadObj, ttlSeconds) {
  var cache = getScriptCacheSafe_();
  if (!cache || !namespace || !subKey || !payloadObj) return;
  var ns = String(namespace).replace(/[^A-Za-z0-9_]/g, '').substring(0, 24);
  var keyTail = String(subKey).substring(0, 140);
  var fullKey = 'MET_' + ns + '_' + getAppEnvironment() + '_' + getGlobalDataVersion_() + '_' + keyTail;
  try {
    var raw = JSON.stringify(payloadObj);
    if (raw.length <= DB_CHUNK_MAX_BYTES_) {
      cache.put(fullKey, raw, Number(ttlSeconds) || 180);
    }
  } catch (e) {
    // Best-effort.
  }
}

/**
 * @return {?GoogleAppsScript.Cache.Cache}
 */
function getScriptCacheSafe_() {
  if (typeof CacheService === 'undefined' || !CacheService
    || typeof CacheService.getScriptCache !== 'function') {
    return null;
  }
  try {
    return CacheService.getScriptCache();
  } catch (err) {
    return null;
  }
}

function compressCachePayloadIfSupported_(jsonStr) {
  if (!jsonStr || jsonStr.length < DB_GZIP_THRESHOLD_BYTES_) {
    return jsonStr;
  }
  if (typeof Utilities === 'undefined' || !Utilities
    || typeof Utilities.gzip !== 'function'
    || typeof Utilities.ungzip !== 'function'
    || typeof Utilities.newBlob !== 'function'
    || typeof Utilities.base64Encode !== 'function') {
    return jsonStr;
  }
  try {
    var gzBlob = Utilities.gzip(Utilities.newBlob(jsonStr, 'application/json', 'cache.json'));
    var b64 = Utilities.base64Encode(gzBlob.getBytes());
    if (b64 && b64.length + 24 < jsonStr.length) {
      return JSON.stringify({ __gz: 1, b64: b64 });
    }
  } catch (eGz) {
    // Fallback tanpa kompresi bila environment tidak mendukung gzip.
  }
  return jsonStr;
}

function decompressCachePayloadIfNeeded_(rawStr) {
  if (!rawStr) return null;
  var parsed = JSON.parse(rawStr);
  if (parsed && parsed.__gz === 1 && typeof parsed.b64 === 'string') {
    if (typeof Utilities === 'undefined' || !Utilities
      || typeof Utilities.ungzip !== 'function'
      || typeof Utilities.newBlob !== 'function'
      || typeof Utilities.base64Decode !== 'function') {
      return null;
    }
    var bytes = Utilities.base64Decode(parsed.b64);
    var unzipped = Utilities.ungzip(Utilities.newBlob(bytes, 'application/x-gzip', 'cache.json.gz'));
    return JSON.parse(unzipped.getDataAsString('UTF-8'));
  }
  return parsed;
}

function encodeRecordsToMatrixCache_(sheetName, records) {
  var headers = null;
  try {
    headers = getDbSheetHeaders(sheetName);
  } catch (eH) {
    headers = null;
  }
  if (!Array.isArray(headers) || !headers.length) {
    return JSON.stringify(records);
  }
  var matrixRows = new Array(records.length);
  for (var i = 0; i < records.length; i++) {
    var rec = records[i] || {};
    var rowArr = new Array(headers.length);
    for (var c = 0; c < headers.length; c++) {
      var val = rec[headers[c]];
      rowArr[c] = (val === undefined) ? '' : val;
    }
    matrixRows[i] = rowArr;
  }
  return JSON.stringify({ __matrix: 1, h: headers, r: matrixRows });
}

function decodeMatrixCacheToRecords_(parsed) {
  if (Array.isArray(parsed)) {
    return parsed;
  }
  if (parsed && parsed.__matrix === 1 && Array.isArray(parsed.h) && Array.isArray(parsed.r)) {
    var headers = parsed.h;
    var rows = parsed.r;
    var out = new Array(rows.length);
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i] || [];
      var obj = {};
      for (var c = 0; c < headers.length; c++) {
        obj[headers[c]] = (row[c] === undefined) ? '' : row[c];
      }
      out[i] = obj;
    }
    return out;
  }
  return null;
}

function writeChunkedCacheKey_(cache, baseKey, rawPayload, ttl) {
  var payload = compressCachePayloadIfSupported_(rawPayload);
  if (payload.length <= DB_CHUNK_MAX_BYTES_) {
    cache.put(baseKey, payload, ttl);
    return;
  }
  var count = Math.ceil(payload.length / DB_CHUNK_MAX_BYTES_);
  if (count > DB_MAX_CACHE_CHUNKS_) {
    return;
  }
  var batch = {};
  for (var i = 0; i < count; i++) {
    batch[baseKey + '_C' + i] = payload.substring(i * DB_CHUNK_MAX_BYTES_, (i + 1) * DB_CHUNK_MAX_BYTES_);
  }
  batch[baseKey] = JSON.stringify({ __chunked: true, count: count });
  if (typeof cache.putAll === 'function') {
    cache.putAll(batch, ttl);
  } else {
    var bKeys = Object.keys(batch);
    for (var bk = 0; bk < bKeys.length; bk++) {
      cache.put(bKeys[bk], batch[bKeys[bk]], ttl);
    }
  }
}

function readChunkedCacheKey_(cache, baseKey) {
  var cached = cache.get(baseKey);
  if (!cached) {
    return null;
  }
  var joined = cached;
  if (cached.charAt(0) === '{' && cached.indexOf('"__chunked":true') !== -1) {
    var meta = JSON.parse(cached);
    if (meta && meta.__chunked === true && meta.count > 0) {
      var chunkKeys = [];
      for (var i = 0; i < meta.count; i++) {
        chunkKeys.push(baseKey + '_C' + i);
      }
      joined = '';
      if (typeof cache.getAll === 'function') {
        var map = cache.getAll(chunkKeys) || {};
        for (var k = 0; k < chunkKeys.length; k++) {
          var part = map[chunkKeys[k]];
          if (part === undefined || part === null) return null;
          joined += String(part);
        }
      } else {
        for (var j = 0; j < chunkKeys.length; j++) {
          var pSingle = cache.get(chunkKeys[j]);
          if (pSingle === undefined || pSingle === null) return null;
          joined += String(pSingle);
        }
      }
    }
  }
  var decoded = decompressCachePayloadIfNeeded_(joined);
  return decodeMatrixCacheToRecords_(decoded);
}

/**
 * @param {string} sheetName Nama sheet cacheable.
 * @return {?Array<Object>}
 */
function readReferenceCache_(sheetName) {
  var cache = getScriptCacheSafe_();
  if (!cache) {
    return null;
  }
  var baseKey = getReferenceCacheKey_(sheetName);
  try {
    return readChunkedCacheKey_(cache, baseKey);
  } catch (err) {
    return null;
  }
}

/**
 * @param {string} sheetName Nama sheet cacheable.
 * @param {Array<Object>} records Record hasil baca sheet.
 */
function writeReferenceCache_(sheetName, records) {
  var cache = getScriptCacheSafe_();
  if (!cache) {
    return;
  }
  var baseKey = getReferenceCacheKey_(sheetName);
  var ttl = isCacheableReferenceSheet_(sheetName)
    ? DB_CONFIG_CONSTANTS.REFERENCE_CACHE_TTL_SECONDS
    : DB_OPERATIONAL_CACHE_TTL_SECONDS_;
  try {
    var payload = encodeRecordsToMatrixCache_(sheetName, records);
    writeChunkedCacheKey_(cache, baseKey, payload, ttl);
  } catch (err) {
    // Kegagalan simpan cache tidak memengaruhi hasil baca.
  }
}

/**
 * Membaca partisi cache VERIFICATION_RECORDS atau DOCUMENT_RECORDS per process_type (PENSIUN/MUTASI/KP).
 * Mengurangi beban deserialisasi pada tab layanan tunggal.
 *
 * @param {string} sheetName 'VERIFICATION_RECORDS' | 'DOCUMENT_RECORDS'.
 * @param {string} processType 'PENSIUN' | 'MUTASI' | 'KP'.
 * @param {Object=} options { useCache?: boolean }.
 * @return {Array<Object>}
 */
function dbFindPartitionedByProcess_(sheetName, processType, options) {
  var proc = String(processType || '').trim().toUpperCase();
  var opts = (options && typeof options === 'object') ? options : {};
  var useCache = opts.useCache !== false;
  if (DB_PARTITION_PROCESS_TYPES_.indexOf(proc) === -1) {
    return dbFindAll(sheetName, { useCache: useCache });
  }
  var memKey = sheetName + '__' + proc;
  var cache = getScriptCacheSafe_();
  var partKey = getReferenceCacheKey_(sheetName) + '__' + proc;

  if (useCache) {
    if (Object.prototype.hasOwnProperty.call(DB_EXEC_SHEET_CACHE_, memKey)) {
      DB_EXEC_CACHE_STATS_.hits += 1;
      return DB_EXEC_SHEET_CACHE_[memKey].map(cloneShallowObject_);
    }
    if (cache) {
      try {
        var cachedPart = readChunkedCacheKey_(cache, partKey);
        if (cachedPart !== null) {
          DB_EXEC_SHEET_CACHE_[memKey] = cachedPart;
          DB_EXEC_CACHE_STATS_.hits += 1;
          return cachedPart.map(cloneShallowObject_);
        }
      } catch (ePart) {
        // Fallback ke dbFindAll penuh.
      }
    }
  }

  var allRows = dbFindAll(sheetName, { useCache: useCache });
  var filtered = [];
  for (var i = 0; i < allRows.length; i++) {
    var r = allRows[i];
    if (!r) continue;
    if (sheetName === 'DOCUMENT_RECORDS' && r.is_current !== true) continue;
    var rProc = String(r.process_type || '').toUpperCase();
    if (!rProc || rProc === proc) {
      filtered.push(r);
    }
  }
  if (useCache) {
    DB_EXEC_SHEET_CACHE_[memKey] = filtered;
    if (cache) {
      try {
        var encoded = encodeRecordsToMatrixCache_(sheetName, filtered);
        writeChunkedCacheKey_(cache, partKey, encoded, DB_OPERATIONAL_CACHE_TTL_SECONDS_);
      } catch (eW) {
        // Best-effort.
      }
    }
  }
  return filtered.map(cloneShallowObject_);
}

function dbFindVerificationsByProcess(processType, options) {
  return dbFindPartitionedByProcess_('VERIFICATION_RECORDS', processType, options);
}

function dbFindCurrentDocumentsByProcess(processType, options) {
  return dbFindPartitionedByProcess_('DOCUMENT_RECORDS', processType, options);
}

/**
 * Menghangatkan banyak sheet sekaligus dalam 1 panggilan HTTP Google Sheets API v4 (batchGet).
 * Jika Advanced Service `Sheets` belum aktif atau gagal, otomatis fallback ke SpreadsheetApp (dbFindAll).
 *
 * @param {Array<string>} sheetNames Daftar nama sheet kanonik.
 * @param {Object=} options { forceRefresh?: boolean }.
 * @return {{source: string, loadedSheets: Array<string>}}
 */
function dbWarmSheetsBatch(sheetNames, options) {
  var opts = (options && typeof options === 'object') ? options : {};
  var forceRefresh = opts.forceRefresh === true;
  var names = Array.isArray(sheetNames) ? sheetNames : [];
  var missing = [];

  for (var i = 0; i < names.length; i++) {
    var name = String(names[i] || '').trim();
    if (!name || !isAnyCacheableSheet_(name)) continue;
    if (forceRefresh) {
      delete DB_EXEC_SHEET_CACHE_[name];
      missing.push(name);
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(DB_EXEC_SHEET_CACHE_, name)) {
      continue;
    }
    var cached = readReferenceCache_(name);
    if (cached !== null) {
      DB_EXEC_SHEET_CACHE_[name] = cached;
      DB_EXEC_CACHE_STATS_.hits += 1;
      continue;
    }
    missing.push(name);
  }

  if (missing.length === 0) {
    return { source: 'CACHE', loadedSheets: [] };
  }

  if (typeof Sheets !== 'undefined' && Sheets
    && Sheets.Spreadsheets && Sheets.Spreadsheets.Values
    && typeof Sheets.Spreadsheets.Values.batchGet === 'function') {
    try {
      var ssId = (typeof getDbSpreadsheetId === 'function')
        ? getDbSpreadsheetId()
        : getDbSpreadsheet().getId();
      var ranges = missing.map(function (sName) { return sName + '!A2:ZZ'; });
      var resp = Sheets.Spreadsheets.Values.batchGet(ssId, {
        ranges: ranges,
        valueRenderOption: 'FORMATTED_VALUE',
        dateTimeRenderOption: 'FORMATTED_STRING'
      });
      var valueRanges = (resp && Array.isArray(resp.valueRanges)) ? resp.valueRanges : [];
      if (valueRanges.length === missing.length) {
        var loadedBatch = [];
        for (var v = 0; v < missing.length; v++) {
          var sKey = missing[v];
          var headers = getDbSheetHeaders(sKey);
          var rawRows = (valueRanges[v] && Array.isArray(valueRanges[v].values)) ? valueRanges[v].values : [];
          var parsedRecords = [];
          for (var rIdx = 0; rIdx < rawRows.length; rIdx++) {
            var rawRow = rawRows[rIdx] || [];
            if (rawRow.length < headers.length) {
              while (rawRow.length < headers.length) rawRow.push('');
            }
            if (isCompletelyEmptyRow_(rawRow)) continue;
            parsedRecords.push(deserializeRowToRecord(sKey, rawRow));
          }
          DB_EXEC_SHEET_CACHE_[sKey] = parsedRecords;
          writeReferenceCache_(sKey, parsedRecords);
          DB_EXEC_CACHE_STATS_.misses += 1;
          loadedBatch.push(sKey);
        }
        return { source: 'SHEETS_API_V4_BATCHGET', loadedSheets: loadedBatch };
      }
    } catch (eApi) {
      // Fallback aman ke SpreadsheetApp di bawah.
    }
  }

  for (var f = 0; f < missing.length; f++) {
    dbFindAll(missing[f], { useCache: !forceRefresh });
  }
  return { source: 'SPREADSHEET_APP_FALLBACK', loadedSheets: missing };
}

/**
 * Handler ringan sinkronisasi edit manual di Google Sheets (dipanggil oleh onEdit(e) di Code.gs).
 * Hanya menginvalidasi cache dan menaikkan data_version untuk sheet data inti.
 *
 * @param {Object=} e Event onEdit dari Google Sheets.
 * @return {{synced: boolean, sheetName: string}}
 */
function handleSpreadsheetManualEditSync(e) {
  var sheetName = '';
  try {
    if (e && e.range && typeof e.range.getSheet === 'function') {
      var sh = e.range.getSheet();
      sheetName = (sh && typeof sh.getName === 'function') ? String(sh.getName() || '').trim().toUpperCase() : '';
    }
  } catch (err) {
    sheetName = '';
  }
  if (!sheetName || DB_CORE_EDIT_SYNC_SHEETS_.indexOf(sheetName) === -1) {
    return { synced: false, sheetName: sheetName };
  }
  invalidateDbSheetCache(sheetName);
  return { synced: true, sheetName: sheetName };
}

/**
 * Helper opsional DEV untuk memasang installable trigger onEdit pada spreadsheet database.
 * Tidak dipanggil otomatis pada runtime normal.
 *
 * @return {{installed: boolean, reason: string}}
 */
function installSpreadsheetEditSyncTriggerDev() {
  if (typeof ScriptApp === 'undefined' || !ScriptApp || typeof ScriptApp.newTrigger !== 'function') {
    return { installed: false, reason: 'ScriptApp tidak tersedia di lingkungan ini.' };
  }
  var ssId = getDbSpreadsheet().getId();
  var existing = ScriptApp.getProjectTriggers();
  for (var i = 0; i < existing.length; i++) {
    if (existing[i].getHandlerFunction && existing[i].getHandlerFunction() === 'onEdit') {
      return { installed: false, reason: 'Trigger onEdit sudah terpasang.' };
    }
  }
  ScriptApp.newTrigger('onEdit').forSpreadsheet(ssId).onEdit().create();
  return { installed: true, reason: 'Trigger installable onEdit berhasil dipasang.' };
}

/**
 * Memastikan sheet memiliki kolom version dan patch tidak menimpa version secara manual.
 *
 * @param {string} sheetName Nama sheet resmi.
 * @param {?Object} patchObj Objek patch opsional.
 */
function assertSheetSupportsVersion_(sheetName, patchObj) {
  var indexMap = getDbColumnIndexMap(sheetName);
  if (!Object.prototype.hasOwnProperty.call(indexMap, 'version')) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Sheet ' + sheetName + ' tidak memiliki kolom version untuk optimistic locking.',
      'sheetName'
    );
  }
  if (patchObj && Object.prototype.hasOwnProperty.call(patchObj, 'version')) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Kolom version dikelola otomatis oleh optimistic locking dan tidak boleh diisi manual.',
      'version'
    );
  }
}

/**
 * Fallback validasi expectedVersion bila DB_Lock.gs tidak dimuat.
 *
 * @param {*} expectedVersion Versi kandidat.
 * @return {number} Bilangan bulat positif >= 1.
 */
function validateRepoExpectedVersion_(expectedVersion) {
  if (typeof expectedVersion === 'boolean' || expectedVersion === null || expectedVersion === undefined || expectedVersion === '') {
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
 * Fallback perhitungan versi berikutnya bila DB_Lock.gs tidak dimuat.
 *
 * @param {?Object} currentRecord Record saat ini.
 * @return {number} Versi berikutnya (>= 1).
 */
function computeRepoNextVersion_(currentRecord) {
  var cur = Number(currentRecord && currentRecord.version);
  if (isFinite(cur) && Math.floor(cur) === cur && cur >= 1) {
    return cur + 1;
  }
  return 1;
}

/**
 * Fallback pemeriksaan optimistic locking bila DB_Lock.gs tidak dimuat.
 *
 * @param {?Object} currentRecord Record saat ini.
 * @param {number} expectedVersion Versi yang diharapkan.
 */
function assertRepoExpectedVersion_(currentRecord, expectedVersion) {
  var cur = Number(currentRecord && currentRecord.version);
  var current = (isFinite(cur) && Math.floor(cur) === cur && cur >= 1) ? cur : 0;
  if (current !== expectedVersion) {
    throw createApiException(
      API_ERROR_CODES.VERSION_CONFLICT,
      'Konflik versi data: data telah diperbarui proses lain (versi terbaru: ' + current + ', versi dikirim: ' + expectedVersion + '). Muat ulang data sebelum menyimpan.',
      'expectedVersion'
    );
  }
}

/* =========================================================================
 * Temporary Import Staging Sheet Helpers (non-canonical; keeps 17 official sheets intact)
 * ========================================================================= */

/** @const {string} */
var DB_IMPORT_STAGING_SHEET_NAME_ = '_IMPORT_STAGING_CHUNKS';
/** @const {Array<string>} */
var DB_IMPORT_STAGING_HEADERS_ = Object.freeze([
  'batch_id',
  'record_kind',
  'source_id',
  'chunk_index',
  'payload_json',
  'updated_at'
]);
/** @const {number} */
var DB_IMPORT_STAGING_CELL_MAX_CHARS_ = 45000;

/**
 * Mengambil atau membuat sheet sementara _IMPORT_STAGING_CHUNKS (tersembunyi, Plain Text '@').
 * @return {GoogleAppsScript.Spreadsheet.Sheet}
 */
function getOrCreateImportStagingSheet_() {
  var ss = getDbSpreadsheet();
  var sheet = ss.getSheetByName(DB_IMPORT_STAGING_SHEET_NAME_);
  if (!sheet) {
    sheet = ss.insertSheet(DB_IMPORT_STAGING_SHEET_NAME_);
    sheet.getRange(1, 1, 1, DB_IMPORT_STAGING_HEADERS_.length).setValues([DB_IMPORT_STAGING_HEADERS_.slice()]);
    if (typeof sheet.setFrozenRows === 'function') {
      sheet.setFrozenRows(1);
    }
    if (typeof sheet.hideSheet === 'function') {
      try {
        sheet.hideSheet();
      } catch (hideErr) {
        // Mengabaikan kegagalan hide pada environment terbatas / mock.
      }
    }
  }
  return sheet;
}

/**
 * Memecah string JSON panjang agar tidak melewati batas 50.000 karakter per sel Google Sheets.
 *
 * @param {string} batchId
 * @param {Array<{recordKind: string, sourceId?: string, chunkIndex?: number|string, payloadJson: string}>} records
 * @return {Array<Array<string>>}
 */
function expandStagingRecordsToRows_(batchId, records) {
  var nowIso = (typeof getWibTimestamp === 'function') ? getWibTimestamp() : new Date().toISOString();
  var rows = [];
  for (var i = 0; i < records.length; i++) {
    var rec = records[i];
    if (!rec || typeof rec !== 'object') continue;
    var kind = String(rec.recordKind || 'DATA');
    var srcId = String(rec.sourceId || '');
    var baseIdx = (rec.chunkIndex !== undefined && rec.chunkIndex !== null) ? String(rec.chunkIndex) : String(i);
    var payload = (rec.payloadJson === undefined || rec.payloadJson === null) ? '' : String(rec.payloadJson);
    if (payload.length <= DB_IMPORT_STAGING_CELL_MAX_CHARS_) {
      rows.push([String(batchId), kind, srcId, baseIdx + ':0', payload, nowIso]);
    } else {
      var partCount = Math.ceil(payload.length / DB_IMPORT_STAGING_CELL_MAX_CHARS_);
      for (var p = 0; p < partCount; p++) {
        var slice = payload.substring(p * DB_IMPORT_STAGING_CELL_MAX_CHARS_, (p + 1) * DB_IMPORT_STAGING_CELL_MAX_CHARS_);
        rows.push([String(batchId), kind, srcId, baseIdx + ':' + p, slice, nowIso]);
      }
    }
  }
  return rows;
}

/**
 * Menerapkan format Plain Text '@' pada blok baris staging secara batch.
 */
function formatStagingRangeAsPlainText_(sheet, startRow, numRows) {
  if (numRows <= 0) return;
  var rng = sheet.getRange(startRow, 1, numRows, DB_IMPORT_STAGING_HEADERS_.length);
  if (rng && typeof rng.setNumberFormat === 'function') {
    rng.setNumberFormat('@');
  }
}

/**
 * Menambahkan chunk staging ke _IMPORT_STAGING_CHUNKS secara batch di bawah ScriptLock.
 *
 * @param {string} batchId ID batch import.
 * @param {Array<Object>} records Daftar record staging.
 * @return {number} Jumlah baris fisik yang ditulis.
 */
function dbAppendStagingRecords(batchId, records) {
  if (!batchId || !Array.isArray(records) || records.length === 0) {
    return 0;
  }
  var exec = function () {
    var sheet = getOrCreateImportStagingSheet_();
    var rows = expandStagingRecordsToRows_(batchId, records);
    if (rows.length === 0) return 0;
    var startRow = Math.max(sheet.getLastRow(), 1) + 1;
    formatStagingRangeAsPlainText_(sheet, startRow, rows.length);
    sheet.getRange(startRow, 1, rows.length, DB_IMPORT_STAGING_HEADERS_.length).setValues(rows);
    return rows.length;
  };
  return (typeof withDbScriptLock === 'function') ? withDbScriptLock(exec) : exec();
}

/**
 * Membaca dan merangkai ulang record staging untuk satu batchId (dan opsional recordKind) dalam 1 batch read.
 *
 * @param {string} batchId ID batch import.
 * @param {string=} recordKind Filter opsional record_kind.
 * @return {Array<{recordKind: string, sourceId: string, chunkIndex: number, payloadJson: string, updatedAt: string}>}
 */
function dbReadStagingRecords(batchId, recordKind) {
  if (!batchId) return [];
  var ss = getDbSpreadsheet();
  var sheet = ss.getSheetByName(DB_IMPORT_STAGING_SHEET_NAME_);
  if (!sheet) return [];
  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) return [];

  var filterKind = recordKind ? String(recordKind) : null;
  var values = sheet.getRange(2, 1, lastRow - 1, DB_IMPORT_STAGING_HEADERS_.length).getValues();
  var groups = {};
  var order = [];

  for (var i = 0; i < values.length; i++) {
    var r = values[i];
    if (String(r[0] || '') !== String(batchId)) continue;
    var kind = String(r[1] || '');
    if (filterKind && kind !== filterKind) continue;
    var srcId = String(r[2] || '');
    var rawIdx = String(r[3] || '0:0');
    var colonPos = rawIdx.indexOf(':');
    var baseIdxStr = colonPos !== -1 ? rawIdx.substring(0, colonPos) : rawIdx;
    var partIdx = colonPos !== -1 ? (parseInt(rawIdx.substring(colonPos + 1), 10) || 0) : 0;
    var groupKey = kind + '|' + srcId + '|' + baseIdxStr;

    if (!groups[groupKey]) {
      groups[groupKey] = {
        recordKind: kind,
        sourceId: srcId,
        chunkIndex: parseInt(baseIdxStr, 10) || 0,
        updatedAt: String(r[5] || ''),
        parts: []
      };
      order.push(groupKey);
    }
    groups[groupKey].parts.push({ partIdx: partIdx, text: String(r[4] === undefined || r[4] === null ? '' : r[4]) });
  }

  var out = [];
  for (var j = 0; j < order.length; j++) {
    var g = groups[order[j]];
    g.parts.sort(function (a, b) { return a.partIdx - b.partIdx; });
    var joined = g.parts.map(function (p) { return p.text; }).join('');
    out.push({
      recordKind: g.recordKind,
      sourceId: g.sourceId,
      chunkIndex: g.chunkIndex,
      payloadJson: joined,
      updatedAt: g.updatedAt
    });
  }

  out.sort(function (a, b) {
    if (a.recordKind !== b.recordKind) return a.recordKind < b.recordKind ? -1 : 1;
    if (a.sourceId !== b.sourceId) return a.sourceId < b.sourceId ? -1 : 1;
    return a.chunkIndex - b.chunkIndex;
  });
  return out;
}

/**
 * Mengganti seluruh record staging milik (batchId, recordKind?) secara batch atomis.
 * Jika recordKind kosong/null, seluruh baris batchId tersebut diganti.
 *
 * @param {string} batchId
 * @param {?string} recordKind
 * @param {Array<Object>} records
 */
function dbReplaceStagingRecords(batchId, recordKind, records) {
  var exec = function () {
    var sheet = getOrCreateImportStagingSheet_();
    var lastRow = sheet.getLastRow();
    var kept = [];
    var filterKind = recordKind ? String(recordKind) : null;

    if (lastRow > 1) {
      var existing = sheet.getRange(2, 1, lastRow - 1, DB_IMPORT_STAGING_HEADERS_.length).getValues();
      for (var i = 0; i < existing.length; i++) {
        var row = existing[i];
        var sameBatch = String(row[0] || '') === String(batchId);
        var sameKind = !filterKind || String(row[1] || '') === filterKind;
        if (!sameBatch || !sameKind) {
          if (String(row[0] || '') !== '') {
            kept.push(row);
          }
        }
      }
    }

    var newRows = Array.isArray(records) && records.length > 0
      ? expandStagingRecordsToRows_(batchId, records)
      : [];
    var finalRows = kept.concat(newRows);
    var oldDataCount = Math.max(0, lastRow - 1);

    if (finalRows.length > 0) {
      formatStagingRangeAsPlainText_(sheet, 2, finalRows.length);
      sheet.getRange(2, 1, finalRows.length, DB_IMPORT_STAGING_HEADERS_.length).setValues(finalRows);
    }

    if (oldDataCount > finalRows.length) {
      var extraCount = oldDataCount - finalRows.length;
      if (typeof sheet.deleteRows === 'function') {
        sheet.deleteRows(2 + finalRows.length, extraCount);
      } else {
        var blanks = [];
        for (var b = 0; b < extraCount; b++) {
          blanks.push(['', '', '', '', '', '']);
        }
        sheet.getRange(2 + finalRows.length, 1, extraCount, DB_IMPORT_STAGING_HEADERS_.length).setValues(blanks);
      }
    }
  };
  return (typeof withDbScriptLock === 'function') ? withDbScriptLock(exec) : exec();
}

/**
 * Menghapus seluruh baris staging milik satu batchId tanpa mengganggu batch lain.
 *
 * @param {string} batchId
 */
function dbClearStagingBatch(batchId) {
  if (!batchId) return;
  var ss = getDbSpreadsheet();
  if (!ss.getSheetByName(DB_IMPORT_STAGING_SHEET_NAME_)) {
    return;
  }
  dbReplaceStagingRecords(batchId, null, []);
}

/* =========================================================================
 * Temporary Import Rollback Log Sheet Helpers (non-canonical; keeps 17 official sheets intact)
 * ========================================================================= */

/** @const {string} */
var DB_IMPORT_ROLLBACK_SHEET_NAME_ = '_IMPORT_ROLLBACK_LOG';
/** @const {Array<string>} */
var DB_IMPORT_ROLLBACK_HEADERS_ = Object.freeze([
  'batch_id',
  'record_kind',
  'chunk_index',
  'payload_json',
  'updated_at'
]);

/**
 * Mengambil atau membuat sheet tersembunyi _IMPORT_ROLLBACK_LOG (Plain Text '@').
 * @return {GoogleAppsScript.Spreadsheet.Sheet}
 */
function getOrCreateImportRollbackSheet_() {
  var ss = getDbSpreadsheet();
  var sheet = ss.getSheetByName(DB_IMPORT_ROLLBACK_SHEET_NAME_);
  if (!sheet) {
    sheet = ss.insertSheet(DB_IMPORT_ROLLBACK_SHEET_NAME_);
    sheet.getRange(1, 1, 1, DB_IMPORT_ROLLBACK_HEADERS_.length).setValues([DB_IMPORT_ROLLBACK_HEADERS_.slice()]);
    if (typeof sheet.setFrozenRows === 'function') {
      sheet.setFrozenRows(1);
    }
    if (typeof sheet.hideSheet === 'function') {
      try {
        sheet.hideSheet();
      } catch (hideErr) {
        // Mengabaikan kegagalan hide pada environment terbatas / mock.
      }
    }
  }
  return sheet;
}

/**
 * Memecah payload rollback JSON agar tidak melebihi batas 50.000 karakter per sel Google Sheets.
 *
 * @param {string} batchId
 * @param {Array<{recordKind: string, chunkIndex?: number|string, payloadJson: string}>} records
 * @return {Array<Array<string>>}
 */
function expandRollbackRecordsToRows_(batchId, records) {
  var nowIso = (typeof getWibTimestamp === 'function') ? getWibTimestamp() : new Date().toISOString();
  var rows = [];
  for (var i = 0; i < records.length; i++) {
    var rec = records[i];
    if (!rec || typeof rec !== 'object') continue;
    var kind = String(rec.recordKind || 'DATA');
    var baseIdx = (rec.chunkIndex !== undefined && rec.chunkIndex !== null) ? String(rec.chunkIndex) : String(i);
    var payload = (rec.payloadJson === undefined || rec.payloadJson === null) ? '' : String(rec.payloadJson);
    if (payload.length <= DB_IMPORT_STAGING_CELL_MAX_CHARS_) {
      rows.push([String(batchId), kind, baseIdx + ':0', payload, nowIso]);
    } else {
      var partCount = Math.ceil(payload.length / DB_IMPORT_STAGING_CELL_MAX_CHARS_);
      for (var p = 0; p < partCount; p++) {
        var slice = payload.substring(p * DB_IMPORT_STAGING_CELL_MAX_CHARS_, (p + 1) * DB_IMPORT_STAGING_CELL_MAX_CHARS_);
        rows.push([String(batchId), kind, baseIdx + ':' + p, slice, nowIso]);
      }
    }
  }
  return rows;
}

/**
 * Menyimpan (replace) seluruh jejak rollback untuk satu batchId ke _IMPORT_ROLLBACK_LOG secara batch.
 *
 * @param {string} batchId ID batch import.
 * @param {Array<Object>} records Daftar record rollback.
 */
function dbSaveImportRollbackRecords(batchId, records) {
  if (!batchId) return;
  var exec = function () {
    var sheet = getOrCreateImportRollbackSheet_();
    var lastRow = sheet.getLastRow();
    var kept = [];
    if (lastRow > 1) {
      var existing = sheet.getRange(2, 1, lastRow - 1, DB_IMPORT_ROLLBACK_HEADERS_.length).getValues();
      for (var i = 0; i < existing.length; i++) {
        var row = existing[i];
        if (String(row[0] || '') !== String(batchId) && String(row[0] || '') !== '') {
          kept.push(row);
        }
      }
    }
    var newRows = Array.isArray(records) && records.length > 0
      ? expandRollbackRecordsToRows_(batchId, records)
      : [];
    var finalRows = kept.concat(newRows);
    var oldDataCount = Math.max(0, lastRow - 1);

    if (finalRows.length > 0) {
      var rng = sheet.getRange(2, 1, finalRows.length, DB_IMPORT_ROLLBACK_HEADERS_.length);
      if (rng && typeof rng.setNumberFormat === 'function') {
        rng.setNumberFormat('@');
      }
      rng.setValues(finalRows);
    }
    if (oldDataCount > finalRows.length) {
      var extraCount = oldDataCount - finalRows.length;
      if (typeof sheet.deleteRows === 'function') {
        sheet.deleteRows(2 + finalRows.length, extraCount);
      } else {
        var blanks = [];
        for (var b = 0; b < extraCount; b++) {
          blanks.push(['', '', '', '', '']);
        }
        sheet.getRange(2 + finalRows.length, 1, extraCount, DB_IMPORT_ROLLBACK_HEADERS_.length).setValues(blanks);
      }
    }
  };
  return (typeof withDbScriptLock === 'function') ? withDbScriptLock(exec) : exec();
}

/**
 * Membaca dan merangkai ulang record rollback untuk satu batchId (opsional filter recordKind).
 *
 * @param {string} batchId
 * @param {string=} recordKind
 * @return {Array<{recordKind: string, chunkIndex: number, payloadJson: string, updatedAt: string}>}
 */
function dbReadImportRollbackRecords(batchId, recordKind) {
  if (!batchId) return [];
  var ss = getDbSpreadsheet();
  var sheet = ss.getSheetByName(DB_IMPORT_ROLLBACK_SHEET_NAME_);
  if (!sheet) return [];
  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) return [];

  var filterKind = recordKind ? String(recordKind) : null;
  var values = sheet.getRange(2, 1, lastRow - 1, DB_IMPORT_ROLLBACK_HEADERS_.length).getValues();
  var groups = {};
  var order = [];

  for (var i = 0; i < values.length; i++) {
    var r = values[i];
    if (String(r[0] || '') !== String(batchId)) continue;
    var kind = String(r[1] || '');
    if (filterKind && kind !== filterKind) continue;
    var rawIdx = String(r[2] || '0:0');
    var colonPos = rawIdx.indexOf(':');
    var baseIdxStr = colonPos !== -1 ? rawIdx.substring(0, colonPos) : rawIdx;
    var partIdx = colonPos !== -1 ? (parseInt(rawIdx.substring(colonPos + 1), 10) || 0) : 0;
    var groupKey = kind + '|' + baseIdxStr;

    if (!groups[groupKey]) {
      groups[groupKey] = {
        recordKind: kind,
        chunkIndex: parseInt(baseIdxStr, 10) || 0,
        updatedAt: String(r[4] || ''),
        parts: []
      };
      order.push(groupKey);
    }
    groups[groupKey].parts.push({ partIdx: partIdx, text: String(r[3] === undefined || r[3] === null ? '' : r[3]) });
  }

  var out = [];
  for (var j = 0; j < order.length; j++) {
    var g = groups[order[j]];
    g.parts.sort(function (a, b) { return a.partIdx - b.partIdx; });
    out.push({
      recordKind: g.recordKind,
      chunkIndex: g.chunkIndex,
      payloadJson: g.parts.map(function (p) { return p.text; }).join(''),
      updatedAt: g.updatedAt
    });
  }
  out.sort(function (a, b) {
    if (a.recordKind !== b.recordKind) return a.recordKind < b.recordKind ? -1 : 1;
    return a.chunkIndex - b.chunkIndex;
  });
  return out;
}

/**
 * Menghapus seluruh baris rollback untuk satu batchId tanpa mengganggu batch lain.
 *
 * @param {string} batchId
 */
function dbClearImportRollbackBatch(batchId) {
  if (!batchId) return;
  var ss = getDbSpreadsheet();
  if (!ss.getSheetByName(DB_IMPORT_ROLLBACK_SHEET_NAME_)) {
    return;
  }
  dbSaveImportRollbackRecords(batchId, []);
}

/**
 * Menghapus baris secara batch berdasarkan daftar Primary Key (khusus operasi rollback/cleanup admin).
 * Ditolak tegas pada sheet appendOnly (AUDIT_LOG).
 *
 * @param {string} sheetName Nama sheet resmi.
 * @param {Array<string>} idList Daftar PK yang akan dihapus.
 * @return {{deletedCount: number, deletedIds: Array<string>}}
 */
function dbHardDeleteRowsByIds(sheetName, idList) {
  var schema = getDbSheetSchema(sheetName);
  assertSheetMutable_(schema);
  if (!Array.isArray(idList) || idList.length === 0) {
    return { deletedCount: 0, deletedIds: [] };
  }
  if (Array.isArray(schema.primaryKey)) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'dbHardDeleteRowsByIds belum mendukung composite primary key pada ' + sheetName + '.',
      'sheetName'
    );
  }

  var pkColIdx = getDbColumnIndexMap(sheetName)[schema.primaryKey];
  var targetSet = {};
  for (var i = 0; i < idList.length; i++) {
    var cleanId = String(idList[i] === undefined || idList[i] === null ? '' : idList[i]).trim();
    if (cleanId) targetSet[cleanId] = true;
  }

  var sheet = getDbSheet(sheetName);
  var colCount = schema.columns.length;
  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) {
    return { deletedCount: 0, deletedIds: [] };
  }

  var existing = sheet.getRange(2, 1, lastRow - 1, colCount).getValues();
  var kept = [];
  var deletedIds = [];
  for (var r = 0; r < existing.length; r++) {
    var row = existing[r];
    var pkVal = String(row[pkColIdx] === undefined || row[pkColIdx] === null ? '' : row[pkColIdx]).trim();
    if (pkVal && targetSet[pkVal]) {
      deletedIds.push(pkVal);
    } else if (row.some(function (c) { return c !== '' && c !== null && c !== undefined; })) {
      kept.push(row);
    }
  }

  if (deletedIds.length === 0) {
    return { deletedCount: 0, deletedIds: [] };
  }

  if (kept.length > 0) {
    var rngKept = sheet.getRange(2, 1, kept.length, colCount);
    var ptCols = getDbPlainTextColumnIndexes(sheetName);
    for (var pt = 0; pt < ptCols.length; pt++) {
      sheet.getRange(2, ptCols[pt], kept.length, 1).setNumberFormat('@');
    }
    rngKept.setValues(kept);
  }

  var oldDataCount = lastRow - 1;
  if (oldDataCount > kept.length) {
    var extra = oldDataCount - kept.length;
    if (typeof sheet.deleteRows === 'function') {
      sheet.deleteRows(2 + kept.length, extra);
    } else {
      var blanks = [];
      for (var b = 0; b < extra; b++) {
        var emptyRow = [];
        for (var ec = 0; ec < colCount; ec++) emptyRow.push('');
        blanks.push(emptyRow);
      }
      sheet.getRange(2 + kept.length, 1, extra, colCount).setValues(blanks);
    }
  }

  invalidateDbReferenceCache(sheetName);
  return { deletedCount: deletedIds.length, deletedIds: deletedIds };
}

/**
 * Mengembalikan baris ke nilai snapshot sebelumnya berdasarkan Primary Key (batch single setValues).
 * Ditolak tegas pada sheet appendOnly (AUDIT_LOG).
 *
 * @param {string} sheetName Nama sheet resmi.
 * @param {Array<{id: string, prevRecord: Object}>} snapshots Daftar snapshot sebelum UPDATE.
 * @return {{restoredCount: number, missingIds: Array<string>}}
 */
function dbRestoreRowsFromSnapshots(sheetName, snapshots) {
  var schema = getDbSheetSchema(sheetName);
  assertSheetMutable_(schema);
  if (!Array.isArray(snapshots) || snapshots.length === 0) {
    return { restoredCount: 0, missingIds: [] };
  }
  if (Array.isArray(schema.primaryKey)) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'dbRestoreRowsFromSnapshots belum mendukung composite primary key pada ' + sheetName + '.',
      'sheetName'
    );
  }

  var pkColIdx = getDbColumnIndexMap(sheetName)[schema.primaryKey];
  var snapMap = {};
  for (var i = 0; i < snapshots.length; i++) {
    var sn = snapshots[i];
    if (!sn || !sn.id || !sn.prevRecord) continue;
    snapMap[String(sn.id).trim()] = sn.prevRecord;
  }
  var expectedIds = Object.keys(snapMap);
  if (expectedIds.length === 0) {
    return { restoredCount: 0, missingIds: [] };
  }

  var sheet = getDbSheet(sheetName);
  var colCount = schema.columns.length;
  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) {
    return { restoredCount: 0, missingIds: expectedIds };
  }

  var existing = sheet.getRange(2, 1, lastRow - 1, colCount).getValues();
  var restoredMap = {};
  var restoredCount = 0;
  for (var r = 0; r < existing.length; r++) {
    var pkVal = String(existing[r][pkColIdx] === undefined || existing[r][pkColIdx] === null ? '' : existing[r][pkColIdx]).trim();
    if (pkVal && Object.prototype.hasOwnProperty.call(snapMap, pkVal)) {
      existing[r] = serializeRecordToRow(sheetName, snapMap[pkVal]);
      restoredMap[pkVal] = true;
      restoredCount += 1;
    }
  }

  if (restoredCount > 0) {
    var ptCols = getDbPlainTextColumnIndexes(sheetName);
    for (var pt = 0; pt < ptCols.length; pt++) {
      sheet.getRange(2, ptCols[pt], existing.length, 1).setNumberFormat('@');
    }
    sheet.getRange(2, 1, existing.length, colCount).setValues(existing);
    invalidateDbReferenceCache(sheetName);
  }

  var missingIds = expectedIds.filter(function (id) { return !restoredMap[id]; });
  return { restoredCount: restoredCount, missingIds: missingIds };
}
