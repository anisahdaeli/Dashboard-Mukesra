/**
 * @fileoverview Pembentuk amplop respons dan utilitas error API terstandarisasi
 * untuk Dashboard Mukesra BRIN sesuai docs/API_CONTRACT.md.
 *
 * Fase 1 — Core Application · Modul 1.3 (Router dan API Gateway)
 * Pemilik: Agent 00 — Project Orchestrator & System Architect
 *
 * Prinsip arsitektur:
 * - Tidak mengakses SpreadsheetApp atau DriveApp secara langsung.
 * - Menggunakan ulang helper requestId & timestamp WIB dari Code.gs bila tersedia.
 * - Tidak membocorkan detail error internal atau stack trace ke respons klien.
 */

/** @const {string} */
var API_RESPONSE_TIMEZONE_ = 'Asia/Jakarta';
/** @const {RegExp} */
var API_REQUEST_ID_PATTERN_ = /^REQ-\d{8}-[A-F0-9]{8}$/;

/**
 * Katalog resmi 16 kode error terstandarisasi sesuai docs/API_CONTRACT.md Bagian 2.
 * @const {Object<string, string>}
 */
var API_ERROR_CODES = Object.freeze({
  AUTH_INVALID_CREDENTIALS: 'AUTH_INVALID_CREDENTIALS',
  AUTH_UNAUTHENTICATED: 'AUTH_UNAUTHENTICATED',
  AUTH_SESSION_EXPIRED: 'AUTH_SESSION_EXPIRED',
  AUTH_USER_INACTIVE: 'AUTH_USER_INACTIVE',
  RBAC_FORBIDDEN: 'RBAC_FORBIDDEN',
  RBAC_COLUMN_FORBIDDEN: 'RBAC_COLUMN_FORBIDDEN',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  DUPLICATE_NIP_PROCESS: 'DUPLICATE_NIP_PROCESS',
  NIP_NOT_FOUND: 'NIP_NOT_FOUND',
  INVALID_STATUS_COMBINATION: 'INVALID_STATUS_COMBINATION',
  RECORD_FINALIZED_LOCKED: 'RECORD_FINALIZED_LOCKED',
  PERIOD_CLOSED: 'PERIOD_CLOSED',
  VERSION_CONFLICT: 'VERSION_CONFLICT',
  FILE_TYPE_INVALID: 'FILE_TYPE_INVALID',
  FILE_SIZE_EXCEEDED: 'FILE_SIZE_EXCEEDED',
  INTERNAL_ERROR: 'INTERNAL_ERROR'
});

/**
 * Menghasilkan identifier permintaan unik berformat REQ-YYYYMMDD-XXXXXXXX.
 * Menggunakan ulang generateEntryRequestId_() dari Code.gs bila tersedia.
 *
 * @return {string} Request ID unik.
 */
function generateRequestId() {
  if (typeof generateEntryRequestId_ === 'function') {
    return generateEntryRequestId_();
  }
  var now = new Date();
  var datePart = Utilities.formatDate(now, API_RESPONSE_TIMEZONE_, 'yyyyMMdd');
  var randomPart = Utilities.getUuid().replace(/-/g, '').substring(0, 8).toUpperCase();
  return 'REQ-' + datePart + '-' + randomPart;
}

/**
 * Menghasilkan timestamp ISO-8601 zona waktu WIB (+07:00).
 * Menggunakan ulang formatWibTimestamp_() dari Code.gs bila tersedia.
 *
 * @return {string} Timestamp berformat YYYY-MM-DDTHH:mm:ss+07:00.
 */
function getWibTimestamp() {
  if (typeof formatWibTimestamp_ === 'function') {
    return formatWibTimestamp_();
  }
  return Utilities.formatDate(new Date(), API_RESPONSE_TIMEZONE_, "yyyy-MM-dd'T'HH:mm:ss'+07:00'");
}

/**
 * Memvalidasi apakah kode error termasuk dalam katalog resmi API_ERROR_CODES.
 *
 * @param {*} code Kode error yang diperiksa.
 * @return {boolean} True jika kode resmi.
 */
function isValidApiErrorCode(code) {
  return typeof code === 'string' && Object.prototype.hasOwnProperty.call(API_ERROR_CODES, code);
}

/**
 * Membentuk satu item error standar sesuai kontrak API.
 *
 * @param {string} code Kode error resmi dari API_ERROR_CODES.
 * @param {string} message Pesan error ramah pengguna.
 * @param {?string} field Nama field terkait (atau null bila error umum).
 * @return {{field: ?string, code: string, message: string}} Item error terstandarisasi.
 */
function createApiErrorItem(code, message, field) {
  var normalizedField = (typeof field === 'string' && field.trim()) ? field.trim() : null;
  var normalizedCode = isValidApiErrorCode(code) ? code : API_ERROR_CODES.INTERNAL_ERROR;
  var normalizedMessage = (typeof message === 'string' && message.trim())
    ? message.trim()
    : 'Terjadi kesalahan.';

  return {
    field: normalizedField,
    code: normalizedCode,
    message: normalizedMessage
  };
}

/**
 * Membentuk metadata pagination standar untuk respons daftar data.
 *
 * @param {number} page Nomor halaman saat ini (berbasis 1).
 * @param {number} pageSize Jumlah item per halaman.
 * @param {number} totalItems Total item yang cocok dengan filter.
 * @return {{pagination: {page: number, pageSize: number, totalItems: number, totalPages: number}}}
 */
function createPaginationMeta(page, pageSize, totalItems) {
  var parsedPage = Math.floor(Number(page));
  var parsedPageSize = Math.floor(Number(pageSize));
  var parsedTotal = Math.floor(Number(totalItems));

  var safePage = (isFinite(parsedPage) && parsedPage >= 1) ? parsedPage : 1;
  var safePageSize = (isFinite(parsedPageSize) && parsedPageSize >= 1) ? parsedPageSize : 10;
  var safeTotal = (isFinite(parsedTotal) && parsedTotal >= 0) ? parsedTotal : 0;
  var totalPages = safeTotal === 0 ? 0 : Math.ceil(safeTotal / safePageSize);

  return {
    pagination: {
      page: safePage,
      pageSize: safePageSize,
      totalItems: safeTotal,
      totalPages: totalPages
    }
  };
}

/**
 * Membentuk amplop respons sukses standar (7 field) sesuai docs/API_CONTRACT.md.
 *
 * @param {*} data Payload data hasil proses (default null bila undefined).
 * @param {string=} message Pesan sukses (default 'OK').
 * @param {?Object=} meta Metadata tambahan seperti pagination (default null).
 * @param {string=} requestId Request ID tervalidasi (otomatis dibuat bila kosong/tidak valid).
 * @return {Object} Amplop respons sukses.
 */
function createApiSuccessResponse(data, message, meta, requestId) {
  var safeMessage = (typeof message === 'string' && message.trim()) ? message.trim() : 'OK';
  return {
    success: true,
    message: safeMessage,
    data: data === undefined ? null : data,
    errors: [],
    meta: meta === undefined ? null : meta,
    requestId: normalizeApiRequestId_(requestId),
    timestamp: getWibTimestamp()
  };
}

/**
 * Membentuk amplop respons gagal standar (7 field) sesuai docs/API_CONTRACT.md.
 *
 * @param {string} code Kode error resmi (fallback ke INTERNAL_ERROR jika tidak dikenal).
 * @param {string} message Ringkasan pesan error.
 * @param {Array<Object>=} errors Daftar item error detail (otomatis dibuat 1 item bila kosong).
 * @param {?Object=} meta Metadata tambahan (default null).
 * @param {string=} requestId Request ID tervalidasi (otomatis dibuat bila kosong/tidak valid).
 * @return {Object} Amplop respons gagal.
 */
function createApiErrorResponse(code, message, errors, meta, requestId) {
  var safeCode = isValidApiErrorCode(code) ? code : API_ERROR_CODES.INTERNAL_ERROR;
  var safeMessage = (typeof message === 'string' && message.trim())
    ? message.trim()
    : 'Permintaan tidak dapat diproses.';

  var normalizedErrors = [];
  if (Array.isArray(errors) && errors.length > 0) {
    for (var i = 0; i < errors.length; i++) {
      var item = errors[i];
      if (item && typeof item === 'object') {
        normalizedErrors.push(createApiErrorItem(item.code || safeCode, item.message || safeMessage, item.field));
      }
    }
  }
  if (normalizedErrors.length === 0) {
    normalizedErrors.push(createApiErrorItem(safeCode, safeMessage, null));
  }

  return {
    success: false,
    message: safeMessage,
    data: null,
    errors: normalizedErrors,
    meta: meta === undefined ? null : meta,
    requestId: normalizeApiRequestId_(requestId),
    timestamp: getWibTimestamp()
  };
}

/**
 * Membuat Error berstruktur untuk dilempar dari service/middleware dan dipetakan otomatis
 * oleh normalizeExceptionToApiError() tanpa kehilangan kode error domain.
 *
 * @param {string} code Kode error resmi dari API_ERROR_CODES.
 * @param {string} message Pesan error ramah pengguna.
 * @param {?string=} field Nama field terkait.
 * @param {Array<Object>=} errors Daftar detail error opsional.
 * @return {Error} Objek Error beranotasi API.
 */
function createApiException(code, message, field, errors) {
  var safeCode = isValidApiErrorCode(code) ? code : API_ERROR_CODES.INTERNAL_ERROR;
  var safeMessage = (typeof message === 'string' && message.trim())
    ? message.trim()
    : 'Terjadi kesalahan.';
  var safeField = (typeof field === 'string' && field.trim()) ? field.trim() : null;

  var err = new Error(safeMessage);
  err.name = 'ApiError';
  err.isApiError = true;
  err.code = safeCode;
  err.field = safeField;
  err.errors = (Array.isArray(errors) && errors.length > 0)
    ? errors.slice()
    : [createApiErrorItem(safeCode, safeMessage, safeField)];
  return err;
}

/**
 * Menormalisasi exception menjadi amplop respons error baku.
 * Detail internal dan stack trace exception tak terduga hanya dicatat ke console.error.
 *
 * @param {*} err Objek Error atau nilai yang dilempar.
 * @param {string=} requestId Request ID terkait.
 * @return {Object} Amplop respons gagal sesuai kontrak API.
 */
function normalizeExceptionToApiError(err, requestId) {
  var safeRequestId = normalizeApiRequestId_(requestId);

  if (err && err.isApiError === true) {
    var detailErrors = (Array.isArray(err.errors) && err.errors.length > 0)
      ? err.errors
      : [createApiErrorItem(err.code, err.message, err.field)];
    return createApiErrorResponse(err.code, err.message, detailErrors, null, safeRequestId);
  }

  var rawMessage = (err && err.message) ? err.message : String(err);
  console.error('[API_ERROR][' + safeRequestId + ']', rawMessage);

  var genericMessage = 'Terjadi kesalahan internal pada server.';
  return createApiErrorResponse(
    API_ERROR_CODES.INTERNAL_ERROR,
    genericMessage,
    [createApiErrorItem(API_ERROR_CODES.INTERNAL_ERROR, genericMessage, null)],
    null,
    safeRequestId
  );
}

/**
 * Memeriksa apakah nilai sudah berbentuk amplop respons 7-field sesuai kontrak API.
 *
 * @param {*} value Nilai yang diperiksa.
 * @return {boolean} True jika sudah berupa amplop respons valid.
 */
function isApiResponseEnvelope(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  return typeof value.success === 'boolean'
    && typeof value.message === 'string'
    && Object.prototype.hasOwnProperty.call(value, 'data')
    && Array.isArray(value.errors)
    && Object.prototype.hasOwnProperty.call(value, 'meta')
    && typeof value.requestId === 'string'
    && typeof value.timestamp === 'string';
}

/**
 * Menormalisasi requestId agar selalu sesuai pola REQ-YYYYMMDD-XXXXXXXX.
 *
 * @param {string=} requestId Request ID kandidat.
 * @return {string} Request ID valid.
 */
function normalizeApiRequestId_(requestId) {
  if (typeof requestId === 'string' && API_REQUEST_ID_PATTERN_.test(requestId)) {
    return requestId;
  }
  return generateRequestId();
}

/**
 * Menformat objek Date menjadi timestamp ISO-8601 WIB (+07:00) secara cross-realm safe.
 *
 * @param {Date} dateObj Objek Date.
 * @return {string} Timestamp WIB atau string kosong bila invalid date.
 */
function formatDateForGasRpc_(dateObj) {
  if (isNaN(dateObj.getTime())) {
    return '';
  }
  if (typeof Utilities === 'object' && Utilities && typeof Utilities.formatDate === 'function') {
    return Utilities.formatDate(dateObj, 'Asia/Jakarta', "yyyy-MM-dd'T'HH:mm:ss'+07:00'");
  }
  var wib = new Date(dateObj.getTime() + 7 * 60 * 60 * 1000);
  var pad = function (n) { return n < 10 ? '0' + n : String(n); };
  return String(wib.getUTCFullYear()) + '-'
    + pad(wib.getUTCMonth() + 1) + '-'
    + pad(wib.getUTCDate()) + 'T'
    + pad(wib.getUTCHours()) + ':'
    + pad(wib.getUTCMinutes()) + ':'
    + pad(wib.getUTCSeconds()) + '+07:00';
}

/**
 * Membersihkan nilai secara rekursif agar 100% aman diserialisasi oleh google.script.run.
 * Mengonversi Date -> ISO-8601 WIB, NaN/Infinity -> null, dan menghapus undefined/function/symbol.
 *
 * @param {*} value Nilai yang akan disanitasi.
 * @param {number=} depth Kedalaman rekursi saat ini (internal).
 * @return {*} Salinan nilai yang aman untuk RPC GAS.
 */
function sanitizeForGasRpc(value, depth) {
  var currentDepth = typeof depth === 'number' ? depth : 0;
  if (currentDepth > 32) {
    return null;
  }
  if (value === null || value === undefined) {
    return null;
  }
  var t = typeof value;
  if (t === 'string' || t === 'boolean') {
    return value;
  }
  if (t === 'number') {
    return isFinite(value) ? value : null;
  }
  if (t === 'function' || t === 'symbol' || t === 'bigint') {
    return null;
  }
  if (Object.prototype.toString.call(value) === '[object Date]') {
    return formatDateForGasRpc_(value);
  }
  if (Array.isArray(value)) {
    var outArr = [];
    for (var i = 0; i < value.length; i++) {
      var item = value[i];
      var itemType = typeof item;
      if (item === undefined || itemType === 'function' || itemType === 'symbol' || itemType === 'bigint') {
        outArr.push(null);
      } else {
        outArr.push(sanitizeForGasRpc(item, currentDepth + 1));
      }
    }
    return outArr;
  }
  if (t === 'object') {
    var outObj = {};
    var keys = Object.keys(value);
    for (var j = 0; j < keys.length; j++) {
      var k = keys[j];
      var prop = value[k];
      var propType = typeof prop;
      if (prop === undefined || propType === 'function' || propType === 'symbol' || propType === 'bigint') {
        continue;
      }
      outObj[k] = sanitizeForGasRpc(prop, currentDepth + 1);
    }
    return outObj;
  }
  return String(value);
}
