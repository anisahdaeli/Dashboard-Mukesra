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

/** @const {number} */
var DB_CACHE_MAX_BYTES_ = 95000;

/**
 * Membaca seluruh record non-kosong dari satu sheet secara batch.
 * Mendukung cache otomatis untuk 5 tabel referensi statis.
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
  var isCacheable = isCacheableReferenceSheet_(sheetName);

  var records = null;
  if (useCache && !includeRowIndex && isCacheable) {
    records = readReferenceCache_(sheetName);
  }

  if (records === null) {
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

    if (useCache && !includeRowIndex && isCacheable) {
      writeReferenceCache_(sheetName, records);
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

  if (isCacheableReferenceSheet_(sheetName)) {
    invalidateDbReferenceCache(sheetName);
  }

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

  if (isCacheableReferenceSheet_(sheetName)) {
    invalidateDbReferenceCache(sheetName);
  }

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

  if (isCacheableReferenceSheet_(sheetName)) {
    invalidateDbReferenceCache(sheetName);
  }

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
function invalidateDbReferenceCache(sheetName) {
  var cache = getScriptCacheSafe_();
  var targets = sheetName ? [sheetName] : DB_CACHEABLE_REFERENCE_SHEETS_.slice();
  if (!cache) {
    return [];
  }

  var removed = [];
  for (var i = 0; i < targets.length; i++) {
    var key = getReferenceCacheKey_(targets[i]);
    try {
      cache.remove(key);
      removed.push(targets[i]);
    } catch (err) {
      // Kegagalan CacheService tidak boleh mengganggu operasi database utama.
    }
  }
  return removed;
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
 * @return {string}
 */
function getReferenceCacheKey_(sheetName) {
  return 'DB_REF_' + getAppEnvironment() + '_' + sheetName;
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

/**
 * @param {string} sheetName Nama sheet referensi.
 * @return {?Array<Object>}
 */
function readReferenceCache_(sheetName) {
  var cache = getScriptCacheSafe_();
  if (!cache) {
    return null;
  }
  try {
    var cached = cache.get(getReferenceCacheKey_(sheetName));
    if (!cached) {
      return null;
    }
    var parsed = JSON.parse(cached);
    return Array.isArray(parsed) ? parsed : null;
  } catch (err) {
    return null;
  }
}

/**
 * @param {string} sheetName Nama sheet referensi.
 * @param {Array<Object>} records Record hasil baca sheet.
 */
function writeReferenceCache_(sheetName, records) {
  var cache = getScriptCacheSafe_();
  if (!cache) {
    return;
  }
  try {
    var payload = JSON.stringify(records);
    if (payload.length <= DB_CACHE_MAX_BYTES_) {
      cache.put(
        getReferenceCacheKey_(sheetName),
        payload,
        DB_CONFIG_CONSTANTS.REFERENCE_CACHE_TTL_SECONDS
      );
    }
  } catch (err) {
    // Kegagalan simpan cache tidak memengaruhi hasil baca.
  }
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
