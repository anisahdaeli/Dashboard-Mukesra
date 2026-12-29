/**
 * @fileoverview Parser file Excel (.xlsx) dan normalizer nilai NIP/tanggal untuk
 * proses Import & Rekonsiliasi Dashboard Mukesra BRIN.
 *
 * Fase 6 — Import & Reconciliation · Modul 6.1 (Upload dan Parsing Excel)
 * Pemilik: Agent 07 — Import & Reconciliation Engineer
 *
 * Prinsip arsitektur & keamanan:
 * - Zero akses langsung ke SpreadsheetApp, DriveApp, CacheService, atau LockService.
 * - Tidak pernah mengubah database master pada tahap upload atau parsing.
 * - NIP selalu diperlakukan sebagai teks (string) agar angka nol di awal dan
 *   18 digit panjang tidak pernah hilang atau berubah ke notasi ilmiah.
 * - Menggunakan Utilities.base64Decode + Utilities.unzip + parser XML murni JS
 *   sehingga berjalan deterministik di runtime GAS V8 maupun Node.js mock test.
 */

/** @const {Object} */
var IMPORT_PARSER_LIMITS = Object.freeze({
  MAX_FILE_SIZE_BYTES: 25 * 1024 * 1024,
  MAX_SERVER_PARSE_BYTES: 5 * 1024 * 1024,
  MAX_FILES_PER_BATCH: 6,
  MAX_ROWS_PER_SOURCE: 25000,
  MAX_TOTAL_ROWS: 50000,
  UPLOAD_CHUNK_ROWS: 500,
  MAX_CHUNK_ROWS: 1000,
  SAMPLE_PREVIEW_ROWS: 10,
  MAX_HEADER_ROW: 25,
  ALLOWED_EXTENSIONS: Object.freeze(['xlsx'])
});

/** @const {Array<string>} */
var IMPORT_FORMULA_ERROR_TOKENS = Object.freeze([
  '#REF!',
  '#N/A',
  '#VALUE!',
  '#DIV/0!',
  '#NAME?',
  '#NUM!',
  '#NULL!'
]);

/** @const {Object<string, number>} */
var IMPORT_MONTH_MAP_ = Object.freeze({
  jan: 1, januari: 1, january: 1,
  feb: 2, februari: 2, february: 2,
  mar: 3, maret: 3, march: 3,
  apr: 4, april: 4,
  mei: 5, may: 5,
  jun: 6, juni: 6, june: 6,
  jul: 7, juli: 7, july: 7,
  agu: 8, ags: 8, agt: 8, agustus: 8, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  okt: 10, oktober: 10, oct: 10, october: 10,
  nov: 11, nop: 11, november: 11,
  des: 12, desember: 12, dec: 12, december: 12
});

/** @const {Object<number, boolean>} */
var IMPORT_BUILTIN_DATE_NUM_FMT_IDS_ = Object.freeze({
  14: true, 15: true, 16: true, 17: true, 18: true, 19: true,
  20: true, 21: true, 22: true, 27: true, 30: true, 36: true,
  45: true, 46: true, 47: true, 50: true, 57: true
});

/**
 * Menormalkan nilai NIP ke bentuk teks tanpa merusak nilai asli sumber.
 *
 * @param {*} raw Nilai NIP mentah dari Excel/sumber.
 * @return {{raw: string, normalized: string, valid: boolean, issueCode: ?string, issueMessage: ?string}}
 */
function normalizeNipText(raw) {
  var rawStr = (raw === undefined || raw === null) ? '' : String(raw);
  if (rawStr.trim() === '') {
    return {
      raw: rawStr,
      normalized: '',
      valid: false,
      issueCode: 'EMPTY_NIP',
      issueMessage: 'NIP kosong.'
    };
  }

  // Deteksi notasi ilmiah akibat konversi angka di Excel (mis. 1.97E+17).
  var trimmed = rawStr.trim();
  if (/^[+-]?\d+(?:\.\d+)?[eE][+-]?\d+$/.test(trimmed)) {
    return {
      raw: rawStr,
      normalized: '',
      valid: false,
      issueCode: 'SCIENTIFIC_NOTATION_NIP',
      issueMessage: 'NIP terbaca dalam notasi ilmiah (' + trimmed + '). Format kolom NIP di Excel sebagai Text sebelum import.'
    };
  }

  // Hapus tanda petik tunggal awal (penanda teks Excel), spasi, dan strip untuk normalisasi.
  var stripped = trimmed.replace(/^'+/, '').replace(/[\s\-]+/g, '');
  if (!/^\d+$/.test(stripped)) {
    return {
      raw: rawStr,
      normalized: stripped,
      valid: false,
      issueCode: 'NON_DIGIT_NIP',
      issueMessage: 'NIP mengandung karakter non-angka: ' + trimmed
    };
  }

  if (stripped.length !== 18) {
    return {
      raw: rawStr,
      normalized: stripped,
      valid: false,
      issueCode: 'INVALID_NIP_LENGTH',
      issueMessage: 'Panjang NIP harus tepat 18 digit (terbaca ' + stripped.length + ' digit).'
    };
  }

  return {
    raw: rawStr,
    normalized: stripped,
    valid: true,
    issueCode: null,
    issueMessage: null
  };
}

/**
 * Mengurai nilai tanggal dari berbagai format Excel/Indonesia ke ISO YYYY-MM-DD.
 *
 * @param {*} raw Nilai tanggal mentah.
 * @param {Object=} options { use1904Epoch?: boolean }.
 * @return {{valid: boolean, isoDate: string, raw: string, error: ?string}}
 */
function parseImportDateValue(raw, options) {
  var opts = (options && typeof options === 'object') ? options : {};
  var rawStr = (raw === undefined || raw === null) ? '' : String(raw).trim();
  if (!rawStr) {
    return { valid: true, isoDate: '', raw: '', error: null };
  }

  if (IMPORT_FORMULA_ERROR_TOKENS.indexOf(rawStr.toUpperCase()) !== -1) {
    return { valid: false, isoDate: '', raw: rawStr, error: 'Sel tanggal berisi formula error (' + rawStr + ').' };
  }

  // 1. ISO YYYY-MM-DD atau ISO Timestamp YYYY-MM-DDTHH:mm...
  var isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(rawStr);
  if (isoMatch) {
    return finalizeImportIsoDate_(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]), rawStr);
  }

  // 2. DD/MM/YYYY atau DD-MM-YYYY atau DD.MM.YYYY
  var dmyMatch = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/.exec(rawStr);
  if (dmyMatch) {
    return finalizeImportIsoDate_(Number(dmyMatch[3]), Number(dmyMatch[2]), Number(dmyMatch[1]), rawStr);
  }

  // 3. DD Mon YYYY / DD Januari YYYY (ID/EN)
  var textMatch = /^(\d{1,2})[\s\-]+([A-Za-z.]+)[\s\-,]+(\d{4})$/.exec(rawStr);
  if (textMatch) {
    var monKey = textMatch[2].replace(/\./g, '').toLowerCase();
    var monthNum = Object.prototype.hasOwnProperty.call(IMPORT_MONTH_MAP_, monKey)
      ? IMPORT_MONTH_MAP_[monKey]
      : 0;
    if (monthNum > 0) {
      return finalizeImportIsoDate_(Number(textMatch[3]), monthNum, Number(textMatch[1]), rawStr);
    }
  }

  // 4. Nomor seri tanggal Excel (rentang aman 1..100000; 18-digit NIP tidak akan pernah cocok).
  if (/^\d{1,6}(?:\.\d+)?$/.test(rawStr)) {
    var serial = Number(rawStr);
    if (isFinite(serial) && serial >= 1 && serial <= 100000) {
      var days = Math.floor(serial);
      var epochMs = opts.use1904Epoch === true
        ? Date.UTC(1904, 0, 1)
        : Date.UTC(1899, 11, 30);
      if (opts.use1904Epoch !== true && days > 0 && days < 60) {
        // Koreksi bug tahun kabisat Lotus 1-2-3 untuk tanggal sebelum 1 Maret 1900.
        epochMs = Date.UTC(1899, 11, 31);
      }
      var dt = new Date(epochMs + days * 86400000);
      return finalizeImportIsoDate_(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate(), rawStr);
    }
  }

  return {
    valid: false,
    isoDate: '',
    raw: rawStr,
    error: 'Format tanggal tidak dikenali: ' + rawStr + ' (gunakan YYYY-MM-DD atau DD/MM/YYYY).'
  };
}

/**
 * Validasi tanggal kalender nyata lalu format ke YYYY-MM-DD.
 *
 * @param {number} year
 * @param {number} month
 * @param {number} day
 * @param {string} rawStr
 * @return {{valid: boolean, isoDate: string, raw: string, error: ?string}}
 */
function finalizeImportIsoDate_(year, month, day, rawStr) {
  if (!isFinite(year) || !isFinite(month) || !isFinite(day) || year < 1900 || year > 2150 || month < 1 || month > 12 || day < 1 || day > 31) {
    return { valid: false, isoDate: '', raw: rawStr, error: 'Tanggal di luar rentang kalender valid: ' + rawStr };
  }
  var check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || (check.getUTCMonth() + 1) !== month || check.getUTCDate() !== day) {
    return { valid: false, isoDate: '', raw: rawStr, error: 'Tanggal kalender tidak valid: ' + rawStr };
  }
  var mm = month < 10 ? ('0' + month) : String(month);
  var dd = day < 10 ? ('0' + day) : String(day);
  return { valid: true, isoDate: String(year) + '-' + mm + '-' + dd, raw: rawStr, error: null };
}

/**
 * Memvalidasi metadata file upload Excel (.xlsx, ukuran <= 5 MB, non-kosong).
 *
 * @param {Object} fileMeta { fileName: string, fileSizeBytes: number, headerBytes?: Array<number> }.
 * @return {{valid: boolean, code: ?string, message: ?string, extension: string}}
 */
function validateImportFileMeta(fileMeta) {
  var meta = (fileMeta && typeof fileMeta === 'object') ? fileMeta : {};
  var fileName = String(meta.fileName || '').trim();
  if (!fileName) {
    return {
      valid: false,
      code: API_ERROR_CODES.VALIDATION_ERROR,
      message: 'Nama file Excel wajib diisi.',
      extension: ''
    };
  }

  var dotIdx = fileName.lastIndexOf('.');
  var ext = dotIdx !== -1 ? fileName.substring(dotIdx + 1).toLowerCase() : '';
  if (IMPORT_PARSER_LIMITS.ALLOWED_EXTENSIONS.indexOf(ext) === -1) {
    return {
      valid: false,
      code: API_ERROR_CODES.FILE_TYPE_INVALID,
      message: 'Format file "' + fileName + '" tidak didukung. Hanya file Excel (.xlsx) yang diizinkan.',
      extension: ext
    };
  }

  var size = Number(meta.fileSizeBytes);
  if (!isFinite(size) || size <= 0) {
    return {
      valid: false,
      code: API_ERROR_CODES.VALIDATION_ERROR,
      message: 'File "' + fileName + '" kosong atau tidak dapat dibaca.',
      extension: ext
    };
  }

  if (size > IMPORT_PARSER_LIMITS.MAX_FILE_SIZE_BYTES) {
    return {
      valid: false,
      code: API_ERROR_CODES.FILE_SIZE_EXCEEDED,
      message: 'Ukuran file "' + fileName + '" melebihi batas maksimum ' + Math.round(IMPORT_PARSER_LIMITS.MAX_FILE_SIZE_BYTES / (1024 * 1024)) + ' MB.',
      extension: ext
    };
  }

  if (Array.isArray(meta.headerBytes) && meta.headerBytes.length >= 2) {
    var b0 = meta.headerBytes[0] & 0xFF;
    var b1 = meta.headerBytes[1] & 0xFF;
    if (b0 !== 0x50 || b1 !== 0x4B) {
      return {
        valid: false,
        code: API_ERROR_CODES.FILE_TYPE_INVALID,
        message: 'File "' + fileName + '" bukan berkas ZIP/.xlsx yang valid atau rusak (corrupt).',
        extension: ext
      };
    }
  }

  return { valid: true, code: null, message: null, extension: ext };
}

/**
 * Mem-parse workbook .xlsx dari string base64 menggunakan Utilities.unzip dan parser XML murni JS.
 * Seluruh nilai numerik panjang dan NIP dipertahankan sebagai string teks.
 *
 * @param {string} fileName Nama file (.xlsx).
 * @param {string} base64Content Isi file base64 (tanpa atau dengan data URI prefix).
 * @param {Object=} options { sheetName?: string, headerRow?: number, includeAllRows?: boolean }.
 * @return {Object} Hasil parsing terstruktur.
 */
function parseXlsxBase64Workbook(fileName, base64Content, options) {
  var opts = (options && typeof options === 'object') ? options : {};
  var cleanName = String(fileName || '').trim();

  var extCheck = validateImportFileMeta({ fileName: cleanName, fileSizeBytes: 1 });
  if (!extCheck.valid) {
    throw createApiException(extCheck.code, extCheck.message, 'fileName');
  }

  var rawB64 = String(base64Content || '').trim();
  if (!rawB64) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Isi file Excel kosong.', 'base64Content');
  }
  var commaIdx = rawB64.indexOf(',');
  if (rawB64.indexOf('data:') === 0 && commaIdx !== -1) {
    rawB64 = rawB64.substring(commaIdx + 1);
  }
  rawB64 = rawB64.replace(/\s+/g, '');

  // Estimasi ukuran awal sebelum decode penuh (batas server fallback 5 MB).
  var approxBytes = Math.floor(rawB64.length * 3 / 4);
  if (approxBytes > IMPORT_PARSER_LIMITS.MAX_SERVER_PARSE_BYTES + 4) {
    throw createApiException(
      API_ERROR_CODES.FILE_SIZE_EXCEEDED,
      'Ukuran file "' + cleanName + '" melebihi batas parsing server ' + Math.round(IMPORT_PARSER_LIMITS.MAX_SERVER_PARSE_BYTES / (1024 * 1024)) + ' MB. Gunakan browser modern untuk parsing client-side & upload bertahap (chunked).',
      'base64Content'
    );
  }

  var autoDetectRequested = (opts.autoDetectHeader === true)
    || opts.headerRow === undefined
    || opts.headerRow === null
    || opts.headerRow === ''
    || String(opts.headerRow).toLowerCase() === 'auto';
  var headerRow = autoDetectRequested
    ? 1
    : Math.floor(Number(opts.headerRow));
  if (!autoDetectRequested && (!isFinite(headerRow) || headerRow < 1 || headerRow > IMPORT_PARSER_LIMITS.MAX_HEADER_ROW)) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Baris header harus berupa bilangan bulat antara 1 dan ' + IMPORT_PARSER_LIMITS.MAX_HEADER_ROW + '.',
      'headerRow'
    );
  }

  var bytes;
  try {
    bytes = Utilities.base64Decode(rawB64);
  } catch (decodeErr) {
    throw createApiException(API_ERROR_CODES.FILE_TYPE_INVALID, 'Encoding base64 file Excel tidak valid.', 'base64Content');
  }

  var metaCheck = validateImportFileMeta({
    fileName: cleanName,
    fileSizeBytes: bytes ? bytes.length : 0,
    headerBytes: bytes && bytes.length >= 2 ? [bytes[0], bytes[1]] : []
  });
  if (!metaCheck.valid) {
    throw createApiException(metaCheck.code, metaCheck.message, 'file');
  }

  var entries;
  try {
    var blob = Utilities.newBlob(bytes, 'application/zip', cleanName);
    entries = Utilities.unzip(blob);
  } catch (zipErr) {
    throw createApiException(
      API_ERROR_CODES.FILE_TYPE_INVALID,
      'File "' + cleanName + '" tidak dapat diekstrak sebagai workbook .xlsx yang valid.',
      'file'
    );
  }

  var entryMap = {};
  for (var i = 0; i < entries.length; i++) {
    var entry = entries[i];
    var eName = String(entry.getName() || '').replace(/\\/g, '/').replace(/^\/+/, '');
    entryMap[eName.toLowerCase()] = entry;
  }

  var wbEntry = entryMap['xl/workbook.xml'];
  if (!wbEntry) {
    throw createApiException(
      API_ERROR_CODES.FILE_TYPE_INVALID,
      'Struktur workbook invalid: xl/workbook.xml tidak ditemukan di "' + cleanName + '".',
      'file'
    );
  }

  var wbXml = wbEntry.getDataAsString('UTF-8');
  var use1904Epoch = /date1904\s*=\s*["'](?:1|true)["']/i.test(wbXml);
  var relsXml = entryMap['xl/_rels/workbook.xml.rels']
    ? entryMap['xl/_rels/workbook.xml.rels'].getDataAsString('UTF-8')
    : '';
  var relMap = parseXlsxRelsXml_(relsXml);
  var sheetDefs = parseXlsxWorkbookSheets_(wbXml, relMap);
  if (!sheetDefs.length) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Workbook "' + cleanName + '" tidak memiliki sheet.', 'file');
  }

  var sharedStrings = entryMap['xl/sharedstrings.xml']
    ? parseXlsxSharedStringsXml_(entryMap['xl/sharedstrings.xml'].getDataAsString('UTF-8'))
    : [];
  var dateStyleMap = entryMap['xl/styles.xml']
    ? parseXlsxDateStylesXml_(entryMap['xl/styles.xml'].getDataAsString('UTF-8'))
    : {};

  // Baca ringkasan seluruh sheet dan parse sheet terpilih secara lengkap.
  var requestedSheet = typeof opts.sheetName === 'string' && opts.sheetName.trim()
    ? opts.sheetName.trim()
    : sheetDefs[0].name;

  var selectedDef = null;
  var sheetsSummary = [];
  var parsedSheetCache = {};

  for (var s = 0; s < sheetDefs.length; s++) {
    var sd = sheetDefs[s];
    var targetPath = sd.targetPath.toLowerCase();
    var wsEntry = entryMap[targetPath];
    var matrix = wsEntry
      ? parseXlsxWorksheetXml_(wsEntry.getDataAsString('UTF-8'), sharedStrings, dateStyleMap, use1904Epoch)
      : { rows: [], maxCol: 0, formulaErrorCount: 0 };
    parsedSheetCache[sd.name] = matrix;
    sheetsSummary.push({
      name: sd.name,
      rowCount: matrix.rows.length,
      columnCount: matrix.maxCol
    });
    if (sd.name === requestedSheet) {
      selectedDef = sd;
    }
  }

  if (!selectedDef) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Sheet "' + requestedSheet + '" tidak ditemukan pada file "' + cleanName + '".',
      'sheetName'
    );
  }

  var activeMatrix = parsedSheetCache[selectedDef.name];
  var detectInfo = null;
  if (autoDetectRequested) {
    detectInfo = detectImportHeaderRow(activeMatrix.rows, 20);
    headerRow = detectInfo.headerRow;
  }
  var extracted = extractHeadersAndRowsFromMatrix_(activeMatrix.rows, headerRow, {
    fileName: cleanName,
    sheetName: selectedDef.name
  });

  var result = {
    fileName: cleanName,
    fileSizeBytes: bytes.length,
    sheets: sheetsSummary,
    selectedSheet: selectedDef.name,
    headerRow: headerRow,
    headerAutoDetected: Boolean(autoDetectRequested),
    detectedHeaderRow: detectInfo ? detectInfo.headerRow : headerRow,
    headerDetectConfidence: detectInfo ? detectInfo.confidence : 'MANUAL',
    headerDetectKeywords: detectInfo ? detectInfo.matchedKeywords : [],
    headers: extracted.headers,
    totalDataRows: extracted.rows.length,
    emptyRowsSkipped: extracted.emptyRowsSkipped,
    formulaErrorCount: extracted.formulaErrorCount,
    sampleRows: extracted.rows.slice(0, IMPORT_PARSER_LIMITS.SAMPLE_PREVIEW_ROWS)
  };
  if (opts.includeAllRows !== false) {
    result.rows = extracted.rows;
  }
  return result;
}

/**
 * Menormalkan label mode sumber file (menerima PRIMARY, PENDUKUNG, atau ENRICHMENT).
 * @param {*} rawMode
 * @return {string} 'PRIMARY' atau 'ENRICHMENT'.
 */
function normalizeImportSourceMode_(rawMode) {
  var m = String(rawMode || 'PRIMARY').trim().toUpperCase();
  if (m === 'ENRICHMENT' || m === 'PENDUKUNG') {
    return 'ENRICHMENT';
  }
  return 'PRIMARY';
}

/**
 * Memvalidasi dan menormalkan struktur sumber data hasil parsing client-side (browser).
 *
 * @param {Object} sourceInput Objek sumber dari payload API.
 * @param {number=} sourceIndex Indeks sumber (0-based).
 * @return {Object} Sumber terstandar siap mapping & rekonsiliasi.
 */
function normalizeClientParsedSource(sourceInput, sourceIndex) {
  var idx = typeof sourceIndex === 'number' ? sourceIndex : 0;
  if (!sourceInput || typeof sourceInput !== 'object' || Array.isArray(sourceInput)) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Sumber data import ke-' + (idx + 1) + ' harus berupa objek.',
      'sources'
    );
  }

  var fileName = String(sourceInput.fileName || ('Sumber_' + (idx + 1) + '.xlsx')).trim();
  var sheetName = String(sourceInput.sheetName || sourceInput.selectedSheet || 'Sheet1').trim();
  var sourceId = String(sourceInput.sourceId || ('SRC-' + (idx + 1))).trim();
  var sourceRole = String(sourceInput.sourceRole || 'CUSTOM').trim().toUpperCase();
  var sourceMode = normalizeImportSourceMode_(sourceInput.sourceMode);
  var priorityOrder = Math.max(1, Math.floor(Number(sourceInput.priorityOrder)) || (idx + 1));
  var mappedOnly = sourceInput.mappedOnly === true;
  var headerRow = sourceInput.headerRow !== undefined && sourceInput.headerRow !== null && sourceInput.headerRow !== ''
    ? Math.floor(Number(sourceInput.headerRow))
    : 1;
  if (!isFinite(headerRow) || headerRow < 1 || headerRow > IMPORT_PARSER_LIMITS.MAX_HEADER_ROW) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'headerRow pada "' + fileName + '" harus antara 1 dan ' + IMPORT_PARSER_LIMITS.MAX_HEADER_ROW + '.',
      'headerRow'
    );
  }

  if (!Array.isArray(sourceInput.headers) || sourceInput.headers.length === 0) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Daftar header kolom pada "' + fileName + '" tidak boleh kosong.',
      'sources'
    );
  }

  var headers = deduplicateImportHeaders_(sourceInput.headers);
  var rawRows = Array.isArray(sourceInput.rows) ? sourceInput.rows : [];
  if (rawRows.length > IMPORT_PARSER_LIMITS.MAX_ROWS_PER_SOURCE) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Jumlah baris pada "' + fileName + '" (' + rawRows.length + ') melebihi batas ' + IMPORT_PARSER_LIMITS.MAX_ROWS_PER_SOURCE + ' baris.',
      'sources'
    );
  }

  var normalizedRows = [];
  var emptySkipped = 0;
  var formulaErrors = 0;

  for (var r = 0; r < rawRows.length; r++) {
    var rawItem = rawRows[r];
    if (!rawItem || typeof rawItem !== 'object') {
      emptySkipped += 1;
      continue;
    }

    var excelRowNumber = rawItem.excelRowNumber !== undefined
      ? Math.floor(Number(rawItem.excelRowNumber))
      : (headerRow + 1 + r);
    var valuesObj = {};
    var hasNonEmpty = false;
    var rowFormulaErrors = [];

    var cellSource = (rawItem.values && typeof rawItem.values === 'object' && !Array.isArray(rawItem.values))
      ? rawItem.values
      : rawItem;

    var iterKeys = (mappedOnly && !Array.isArray(rawItem.cells))
      ? Object.keys(cellSource)
      : headers;

    for (var c = 0; c < iterKeys.length; c++) {
      var h = iterKeys[c];
      var cellVal;
      if (Array.isArray(rawItem.cells)) {
        cellVal = c < rawItem.cells.length ? rawItem.cells[c] : '';
      } else {
        cellVal = Object.prototype.hasOwnProperty.call(cellSource, h) ? cellSource[h] : '';
      }
      var strVal = (cellVal === undefined || cellVal === null) ? '' : String(cellVal);
      if (strVal.trim() !== '') {
        hasNonEmpty = true;
      }
      if (IMPORT_FORMULA_ERROR_TOKENS.indexOf(strVal.trim().toUpperCase()) !== -1) {
        formulaErrors += 1;
        rowFormulaErrors.push({ column: h, token: strVal.trim().toUpperCase() });
      }
      valuesObj[h] = strVal;
    }

    if (!hasNonEmpty) {
      emptySkipped += 1;
      continue;
    }

    normalizedRows.push({
      excelRowNumber: isFinite(excelRowNumber) && excelRowNumber > 0 ? excelRowNumber : (headerRow + 1 + r),
      values: valuesObj,
      formulaErrors: rowFormulaErrors
    });
  }

  return {
    sourceId: sourceId,
    sourceRole: sourceRole,
    sourceMode: sourceMode,
    priorityOrder: priorityOrder,
    mappedOnly: mappedOnly,
    fileName: fileName,
    sheetName: sheetName,
    headerRow: headerRow,
    headers: headers,
    totalDataRows: normalizedRows.length,
    emptyRowsSkipped: emptySkipped,
    formulaErrorCount: formulaErrors,
    sampleRows: normalizedRows.slice(0, IMPORT_PARSER_LIMITS.SAMPLE_PREVIEW_ROWS),
    rows: normalizedRows
  };
}

/**
 * Mendeteksi baris header paling relevan dari 15-20 baris pertama sheet Excel.
 * Memakai skoring kata kunci domain kepegawaian, kepadatan sel non-kosong,
 * keunikan nilai kolom, serta penalti untuk baris judul/data.
 *
 * @param {Array<{excelRowNumber: number, cells: Array}>} matrixRows
 * @param {number=} maxScanRows
 * @return {{headerRow: number, score: number, confidence: string, matchedKeywords: Array<string>}}
 */
function detectImportHeaderRow(matrixRows, maxScanRows) {
  var rows = Array.isArray(matrixRows) ? matrixRows : [];
  if (!rows.length) {
    return { headerRow: 1, score: 0, confidence: 'LOW', matchedKeywords: [] };
  }
  var limit = Math.min(rows.length, Number(maxScanRows) || 20);
  var highKw = ['nip', 'nama'];
  var medKw = [
    'jabatan', 'unit kerja', 'unit', 'instansi', 'tmt', 'lksdm',
    'pangkat', 'golongan', 'gol', 'no hp', 'hp', 'telp', 'telepon',
    'pemberhentian', 'jenis', 'no sk', 'sk', 'mutasi', 'pensiun',
    'email', 'unor', 'satker', 'status', 'kp', 'kenaikan'
  ];

  var best = null;
  for (var i = 0; i < limit; i++) {
    var rowObj = rows[i];
    if (!rowObj || !rowObj.excelRowNumber || rowObj.excelRowNumber > IMPORT_PARSER_LIMITS.MAX_HEADER_ROW) {
      continue;
    }
    var cells = Array.isArray(rowObj.cells) ? rowObj.cells : [];
    var nonEmpty = [];
    var uniqueMap = {};
    var uniqueCount = 0;
    var numericOrDateCount = 0;
    var hasNipValue = false;
    var hasIsoDateValue = false;
    var hasLongText = false;

    for (var c = 0; c < cells.length; c++) {
      var raw = cells[c];
      var str = (raw && typeof raw === 'object' && Object.prototype.hasOwnProperty.call(raw, 'value'))
        ? String(raw.value === undefined || raw.value === null ? '' : raw.value)
        : String(raw === undefined || raw === null ? '' : raw);
      var cleaned = str.replace(/\s+/g, ' ').trim();
      if (!cleaned) continue;
      nonEmpty.push(cleaned);
      var low = cleaned.toLowerCase();
      if (!uniqueMap[low]) {
        uniqueMap[low] = true;
        uniqueCount += 1;
      }
      if (/\b\d{18}\b/.test(cleaned)) hasNipValue = true;
      if (/^\d{4}-\d{2}-\d{2}/.test(cleaned) || /^\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4}$/.test(cleaned)) {
        hasIsoDateValue = true;
        numericOrDateCount += 1;
      } else if (/^[\d.,\-\s]+$/.test(cleaned)) {
        numericOrDateCount += 1;
      }
      if (cleaned.length > 80) hasLongText = true;
    }

    if (!nonEmpty.length) continue;

    var score = 0;
    var kwHits = {};
    var kwHitCount = 0;
    for (var t = 0; t < nonEmpty.length; t++) {
      var token = nonEmpty[t].toLowerCase().replace(/[.:_\-\/]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (token === 'no' || token === 'nomor' || token === 'no urut') {
        if (!kwHits['no']) {
          kwHits['no'] = true;
          kwHitCount += 1;
          score += 3;
        }
      }
      for (var h = 0; h < highKw.length; h++) {
        var hk = highKw[h];
        if (!kwHits[hk] && (token === hk || token.indexOf(hk) !== -1)) {
          kwHits[hk] = true;
          kwHitCount += 1;
          score += 12;
        }
      }
      for (var m = 0; m < medKw.length; m++) {
        var mk = medKw[m];
        if (!kwHits[mk] && token.indexOf(mk) !== -1) {
          kwHits[mk] = true;
          kwHitCount += 1;
          score += 6;
        }
      }
    }

    if (nonEmpty.length <= 2) {
      score -= 25;
    } else {
      score += Math.min(nonEmpty.length, 12) * 1.5;
      if (uniqueCount >= 3) {
        score += Math.min(uniqueCount, 12);
      }
    }
    if (hasNipValue || hasIsoDateValue || (numericOrDateCount / nonEmpty.length) > 0.5) {
      score -= 30;
    }
    if (hasLongText) {
      score -= 10;
    }

    var cand = {
      headerRow: rowObj.excelRowNumber,
      score: score,
      keywordHits: kwHitCount,
      nonEmptyCount: nonEmpty.length,
      matchedKeywords: Object.keys(kwHits)
    };

    if (!best
      || cand.score > best.score
      || (cand.score === best.score && cand.keywordHits > best.keywordHits)
      || (cand.score === best.score && cand.keywordHits === best.keywordHits && cand.nonEmptyCount > best.nonEmptyCount)) {
      best = cand;
    }
  }

  if (!best) {
    return { headerRow: rows[0].excelRowNumber || 1, score: 0, confidence: 'LOW', matchedKeywords: [] };
  }
  var confidence = best.score >= 30 ? 'HIGH' : (best.score >= 12 ? 'MEDIUM' : 'LOW');
  return {
    headerRow: best.headerRow,
    score: Math.round(best.score * 10) / 10,
    confidence: confidence,
    matchedKeywords: best.matchedKeywords
  };
}

/**
 * Mengekstrak header unik dan baris data non-kosong dari matriks sheet.
 *
 * @param {Array<{excelRowNumber: number, cells: Array<Object>}>} matrixRows
 * @param {number} headerRow
 * @param {Object} meta
 * @return {{headers: Array<string>, rows: Array<Object>, emptyRowsSkipped: number, formulaErrorCount: number}}
 */
function extractHeadersAndRowsFromMatrix_(matrixRows, headerRow, meta) {
  var headerEntry = null;
  for (var i = 0; i < matrixRows.length; i++) {
    if (matrixRows[i].excelRowNumber === headerRow) {
      headerEntry = matrixRows[i];
      break;
    }
  }
  if (!headerEntry) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Baris header ke-' + headerRow + ' kosong atau tidak ditemukan pada sheet "' + meta.sheetName + '".',
      'headerRow'
    );
  }

  var rawHeaders = [];
  var maxCol = headerEntry.cells.length;
  for (var c = 0; c < maxCol; c++) {
    var hCell = headerEntry.cells[c];
    rawHeaders.push(hCell ? String(hCell.value || '') : '');
  }
  var headers = deduplicateImportHeaders_(rawHeaders);

  var rows = [];
  var emptySkipped = 0;
  var formulaErrors = 0;
  var lastRowNum = headerRow;

  for (var r = 0; r < matrixRows.length; r++) {
    var mr = matrixRows[r];
    if (mr.excelRowNumber <= headerRow) {
      continue;
    }
    if (mr.excelRowNumber > lastRowNum + 1) {
      emptySkipped += (mr.excelRowNumber - lastRowNum - 1);
    }
    lastRowNum = mr.excelRowNumber;

    var valuesObj = {};
    var hasNonEmpty = false;
    var rowFormulaErrors = [];

    for (var col = 0; col < headers.length; col++) {
      var h = headers[col];
      var cell = col < mr.cells.length ? mr.cells[col] : null;
      var val = cell ? String(cell.value === undefined || cell.value === null ? '' : cell.value) : '';
      if (val.trim() !== '') {
        hasNonEmpty = true;
      }
      if ((cell && cell.isError) || IMPORT_FORMULA_ERROR_TOKENS.indexOf(val.trim().toUpperCase()) !== -1) {
        formulaErrors += 1;
        rowFormulaErrors.push({ column: h, token: val.trim() || '#ERROR!' });
      }
      valuesObj[h] = val;
    }

    if (!hasNonEmpty) {
      emptySkipped += 1;
      continue;
    }

    rows.push({
      excelRowNumber: mr.excelRowNumber,
      values: valuesObj,
      formulaErrors: rowFormulaErrors
    });

    if (rows.length > IMPORT_PARSER_LIMITS.MAX_ROWS_PER_SOURCE) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Jumlah baris data pada "' + meta.fileName + '" melebihi batas maksimum ' + IMPORT_PARSER_LIMITS.MAX_ROWS_PER_SOURCE + ' baris.',
        'file'
      );
    }
  }

  return {
    headers: headers,
    rows: rows,
    emptyRowsSkipped: emptySkipped,
    formulaErrorCount: formulaErrors
  };
}

/**
 * Membersihkan dan men-deduplikasi nama header kosong/kembar.
 *
 * @param {Array<*>} rawHeaders
 * @return {Array<string>}
 */
function deduplicateImportHeaders_(rawHeaders) {
  var used = {};
  var out = [];
  for (var i = 0; i < rawHeaders.length; i++) {
    var base = String(rawHeaders[i] === undefined || rawHeaders[i] === null ? '' : rawHeaders[i])
      .replace(/\s+/g, ' ')
      .trim();
    if (!base) {
      base = 'KOLOM_' + (i + 1);
    }
    var candidate = base;
    var suffix = 2;
    while (Object.prototype.hasOwnProperty.call(used, candidate.toLowerCase())) {
      candidate = base + ' (' + suffix + ')';
      suffix += 1;
    }
    used[candidate.toLowerCase()] = true;
    out.push(candidate);
  }
  return out;
}

/**
 * Helper XML: decode entitas XML standar.
 * @param {string} str
 * @return {string}
 */
function decodeXmlEntities_(str) {
  if (!str) return '';
  return String(str)
    .replace(/&#x([0-9a-fA-F]+);/g, function (_, hex) { return String.fromCharCode(parseInt(hex, 16)); })
    .replace(/&#(\d+);/g, function (_, dec) { return String.fromCharCode(parseInt(dec, 10)); })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/**
 * Helper XML: baca atribut tag XML.
 * @param {string} attrText
 * @param {string} attrName
 * @return {string}
 */
function readXmlAttr_(attrText, attrName) {
  if (!attrText) return '';
  var re = new RegExp('(?:^|\\s)' + attrName + '\\s*=\\s*("([^"]*)"|\'([^\']*)\')');
  var m = re.exec(attrText);
  if (!m) return '';
  return decodeXmlEntities_(m[2] !== undefined ? m[2] : (m[3] || ''));
}

/**
 * Helper XLSX: peta Relationship rId -> target path relatif di dalam ZIP.
 * @param {string} relsXml
 * @return {Object<string, string>}
 */
function parseXlsxRelsXml_(relsXml) {
  var map = {};
  if (!relsXml) return map;
  var re = /<Relationship\b([^>]*?)\/?>/gi;
  var m;
  while ((m = re.exec(relsXml)) !== null) {
    var attrs = m[1];
    var id = readXmlAttr_(attrs, 'Id');
    var target = readXmlAttr_(attrs, 'Target');
    if (id && target) {
      var clean = target.replace(/\\/g, '/').replace(/^\/+/, '');
      if (clean.indexOf('xl/') !== 0) {
        clean = 'xl/' + clean.replace(/^\.\//, '');
      }
      map[id] = clean;
    }
  }
  return map;
}

/**
 * Helper XLSX: daftar sheet dan target XML-nya dari xl/workbook.xml.
 * @param {string} wbXml
 * @param {Object<string, string>} relMap
 * @return {Array<{name: string, sheetId: string, relId: string, targetPath: string}>}
 */
function parseXlsxWorkbookSheets_(wbXml, relMap) {
  var list = [];
  var re = /<sheet\b([^>]*?)\/?>/gi;
  var m;
  var idx = 0;
  while ((m = re.exec(wbXml)) !== null) {
    idx += 1;
    var attrs = m[1];
    var name = readXmlAttr_(attrs, 'name') || ('Sheet' + idx);
    var sheetId = readXmlAttr_(attrs, 'sheetId') || String(idx);
    var relId = readXmlAttr_(attrs, 'r:id') || readXmlAttr_(attrs, 'id');
    var target = (relId && relMap[relId]) ? relMap[relId] : ('xl/worksheets/sheet' + idx + '.xml');
    list.push({
      name: name,
      sheetId: sheetId,
      relId: relId,
      targetPath: target
    });
  }
  return list;
}

/**
 * Helper XLSX: parse xl/sharedStrings.xml.
 * @param {string} ssXml
 * @return {Array<string>}
 */
function parseXlsxSharedStringsXml_(ssXml) {
  var out = [];
  if (!ssXml) return out;
  var siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/gi;
  var siMatch;
  while ((siMatch = siRe.exec(ssXml)) !== null) {
    var inner = siMatch[1];
    var tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/gi;
    var tMatch;
    var parts = [];
    while ((tMatch = tRe.exec(inner)) !== null) {
      parts.push(decodeXmlEntities_(tMatch[1]));
    }
    out.push(parts.join(''));
  }
  return out;
}

/**
 * Helper XLSX: identifikasi cellXfs style index (s) yang merupakan format tanggal.
 * @param {string} stylesXml
 * @return {Object<number, boolean>}
 */
function parseXlsxDateStylesXml_(stylesXml) {
  var result = {};
  if (!stylesXml) return result;

  var customDateFmts = {};
  var numFmtRe = /<numFmt\b([^>]*?)\/?>/gi;
  var nm;
  while ((nm = numFmtRe.exec(stylesXml)) !== null) {
    var id = Number(readXmlAttr_(nm[1], 'numFmtId'));
    var code = readXmlAttr_(nm[1], 'formatCode');
    // Hapus teks literal dalam tanda kutip & kode warna bracket sebelum cek y/m/d.
    var stripped = code.replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '').replace(/\\./g, '');
    if (isFinite(id) && /[ymd]/i.test(stripped) && !/^[#@0.,\s%\-]+$/.test(stripped)) {
      customDateFmts[id] = true;
    }
  }

  var cellXfsMatch = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/i.exec(stylesXml);
  if (!cellXfsMatch) {
    return result;
  }

  var xfRe = /<xf\b([^>]*?)(?:\/>|>[\s\S]*?<\/xf>)/gi;
  var xfMatch;
  var idx = 0;
  while ((xfMatch = xfRe.exec(cellXfsMatch[1])) !== null) {
    var fmtId = Number(readXmlAttr_(xfMatch[1], 'numFmtId'));
    if (Object.prototype.hasOwnProperty.call(IMPORT_BUILTIN_DATE_NUM_FMT_IDS_, fmtId)
      || Object.prototype.hasOwnProperty.call(customDateFmts, fmtId)) {
      result[idx] = true;
    }
    idx += 1;
  }
  return result;
}

/**
 * Mengonversi referensi kolom Excel (A, B, ..., AA) ke indeks 0-based.
 * @param {string} ref Misal "C12".
 * @return {number}
 */
function excelCellRefToColIndex_(ref) {
  var letters = String(ref || '').replace(/\d+/g, '').toUpperCase();
  if (!letters) return -1;
  var col = 0;
  for (var i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return col - 1;
}

/**
 * Helper XLSX: parse worksheet XML menjadi baris berindeks dengan nilai string aman NIP.
 *
 * @param {string} wsXml
 * @param {Array<string>} sharedStrings
 * @param {Object<number, boolean>} dateStyleMap
 * @param {boolean} use1904Epoch
 * @return {{rows: Array<{excelRowNumber: number, cells: Array<Object>}>, maxCol: number, formulaErrorCount: number}}
 */
function parseXlsxWorksheetXml_(wsXml, sharedStrings, dateStyleMap, use1904Epoch) {
  var rows = [];
  var maxCol = 0;
  var formulaErrorCount = 0;
  if (!wsXml) {
    return { rows: rows, maxCol: 0, formulaErrorCount: 0 };
  }

  var rowRe = /<row\b([^>]*?)>([\s\S]*?)<\/row>/gi;
  var rowMatch;
  var fallbackRowNum = 0;

  while ((rowMatch = rowRe.exec(wsXml)) !== null) {
    var rowAttrs = rowMatch[1];
    var rowBody = rowMatch[2];
    fallbackRowNum += 1;
    var rNum = Number(readXmlAttr_(rowAttrs, 'r'));
    var excelRowNumber = (isFinite(rNum) && rNum > 0) ? rNum : fallbackRowNum;

    var cells = [];
    var cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/gi;
    var cellMatch;
    var nextCol = 0;

    while ((cellMatch = cellRe.exec(rowBody)) !== null) {
      var cAttrs = cellMatch[1];
      var cBody = cellMatch[2] || '';
      var ref = readXmlAttr_(cAttrs, 'r');
      var colIdx = ref ? excelCellRefToColIndex_(ref) : nextCol;
      if (colIdx < 0) colIdx = nextCol;
      nextCol = colIdx + 1;

      var cType = readXmlAttr_(cAttrs, 't');
      var styleIdx = Number(readXmlAttr_(cAttrs, 's'));
      var vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/i.exec(cBody);
      var rawV = vMatch ? decodeXmlEntities_(vMatch[1]) : '';
      var val = '';
      var isError = false;

      if (cType === 's') {
        var ssIdx = Number(rawV);
        val = (isFinite(ssIdx) && ssIdx >= 0 && ssIdx < sharedStrings.length) ? sharedStrings[ssIdx] : '';
      } else if (cType === 'inlineStr') {
        var tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/gi;
        var tm;
        var tParts = [];
        while ((tm = tRe.exec(cBody)) !== null) {
          tParts.push(decodeXmlEntities_(tm[1]));
        }
        val = tParts.join('');
      } else if (cType === 'b') {
        val = rawV === '1' ? 'TRUE' : 'FALSE';
      } else if (cType === 'e') {
        val = rawV || '#ERROR!';
        isError = true;
        formulaErrorCount += 1;
      } else if (cType === 'str') {
        val = rawV;
      } else {
        // Sel numerik / default: pertahankan sebagai string! Hanya konversi ke ISO bila format tanggal & bukan NIP panjang.
        val = rawV;
        if (val && isFinite(styleIdx) && dateStyleMap[styleIdx] === true && /^\d{1,6}(?:\.\d+)?$/.test(val.trim())) {
          var parsedDt = parseImportDateValue(val, { use1904Epoch: use1904Epoch });
          if (parsedDt.valid && parsedDt.isoDate) {
            val = parsedDt.isoDate;
          }
        }
      }

      if (!isError && IMPORT_FORMULA_ERROR_TOKENS.indexOf(String(val).trim().toUpperCase()) !== -1) {
        isError = true;
        formulaErrorCount += 1;
      }

      cells[colIdx] = { value: val, type: cType || 'n', isError: isError };
      if (colIdx + 1 > maxCol) {
        maxCol = colIdx + 1;
      }
    }

    rows.push({ excelRowNumber: excelRowNumber, cells: cells });
  }

  return { rows: rows, maxCol: maxCol, formulaErrorCount: formulaErrorCount };
}
