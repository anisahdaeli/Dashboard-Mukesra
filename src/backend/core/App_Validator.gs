/**
 * @fileoverview Utilitas validasi input, aturan domain (OPEN-01 & OPEN-07), dan pembungkus
 * error handler terpusat untuk Dashboard Mukesra BRIN.
 *
 * Fase 1 — Core Application · Modul 1.4 (Konfigurasi, Validasi, dan Error Handler)
 * Pemilik: Agent 00 — Project Orchestrator & System Architect
 *
 * Prinsip arsitektur:
 * - Menggunakan kembali API_ERROR_CODES, createApiErrorItem, createApiException, dan
 *   normalizeExceptionToApiError dari App_Response.gs (tanpa duplikasi).
 * - Tidak mengakses sheet, folder dokumen, maupun kredensial secara langsung.
 */

/**
 * Membentuk hasil validasi terstandarisasi.
 *
 * @param {Array<Object>} errors Daftar item error.
 * @param {*=} value Nilai hasil sanitasi/normalisasi.
 * @return {{valid: boolean, errors: Array<Object>, value: *}}
 */
function createValidationResult(errors, value) {
  var list = Array.isArray(errors) ? errors : [];
  return {
    valid: list.length === 0,
    errors: list,
    value: value === undefined ? null : value
  };
}

/**
 * Melempar ApiError terstandarisasi bila hasil validasi gagal.
 *
 * @param {{valid: boolean, errors: Array<Object>}} validationResult Hasil validator.
 * @param {string=} summaryMessage Pesan ringkasan error.
 * @param {string=} errorCode Kode error resmi (default VALIDATION_ERROR).
 * @return {*} Nilai tervalidasi bila lolos.
 */
function assertValidOrThrow(validationResult, summaryMessage, errorCode) {
  if (validationResult && validationResult.valid === true) {
    return validationResult.value;
  }

  var errors = (validationResult && Array.isArray(validationResult.errors))
    ? validationResult.errors
    : [];
  var code = errorCode
    || (validationResult && validationResult.errorCode)
    || (errors[0] && errors[0].code)
    || API_ERROR_CODES.VALIDATION_ERROR;
  var firstField = (errors[0] && errors[0].field) ? errors[0].field : null;
  var message = (typeof summaryMessage === 'string' && summaryMessage.trim())
    ? summaryMessage.trim()
    : ((errors[0] && errors[0].message) ? errors[0].message : 'Input tidak valid.');

  throw createApiException(code, message, firstField, errors);
}

/**
 * Membungkus eksekusi fungsi dengan penanganan exception terpusat sesuai kontrak API.
 *
 * @param {Function} fn Fungsi yang dijalankan.
 * @param {string=} requestId Request ID aktif opsional.
 * @return {*} Hasil fungsi atau amplop respons error baku bila terjadi exception.
 */
function runWithErrorHandler(fn, requestId) {
  try {
    return fn();
  } catch (err) {
    return normalizeExceptionToApiError(err, requestId);
  }
}

/**
 * Memvalidasi keberadaan seluruh field wajib pada sebuah objek.
 *
 * @param {Object} obj Objek input.
 * @param {Array<string>} requiredFieldNames Daftar nama field wajib.
 * @return {{valid: boolean, errors: Array<Object>, value: Object}}
 */
function validateRequiredFields(obj, requiredFieldNames) {
  var errors = [];
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    errors.push(createApiErrorItem(API_ERROR_CODES.VALIDATION_ERROR, 'Data input harus berupa objek.', null));
    return createValidationResult(errors, null);
  }

  var fields = Array.isArray(requiredFieldNames) ? requiredFieldNames : [];
  for (var i = 0; i < fields.length; i++) {
    var name = fields[i];
    var val = obj[name];
    var isEmpty = val === undefined || val === null || (typeof val === 'string' && val.trim() === '');
    if (isEmpty) {
      errors.push(createApiErrorItem(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Field ' + name + ' wajib diisi.',
        name
      ));
    }
  }

  return createValidationResult(errors, obj);
}

/**
 * Memvalidasi NIP 18 digit sebagai teks (menolak tipe number agar digit nol tidak hilang).
 *
 * @param {*} value Nilai NIP mentah.
 * @param {string=} fieldName Nama field untuk pesan error (default 'nip').
 * @return {{valid: boolean, errors: Array<Object>, value: ?string}}
 */
function validateNip(value, fieldName) {
  var field = fieldName || 'nip';
  if (typeof value !== 'string') {
    return createValidationResult(
      [createApiErrorItem(
        API_ERROR_CODES.VALIDATION_ERROR,
        'NIP wajib berupa teks 18 digit (bukan angka).',
        field
      )],
      null
    );
  }

  var cleaned = value.replace(/\s+/g, '');
  if (!APP_PATTERNS.NIP.test(cleaned)) {
    return createValidationResult(
      [createApiErrorItem(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Format NIP tidak valid. Harus tepat 18 digit angka.',
        field
      )],
      null
    );
  }

  return createValidationResult([], cleaned);
}

/**
 * Memvalidasi nomor HP Indonesia (+62/62/0 diikuti 8-14 digit).
 *
 * @param {*} value Nilai nomor HP.
 * @param {boolean=} required Apakah wajib diisi (default false).
 * @param {string=} fieldName Nama field (default 'noHp').
 * @return {{valid: boolean, errors: Array<Object>, value: ?string}}
 */
function validateNoHp(value, required, fieldName) {
  var field = fieldName || 'noHp';
  if (value === undefined || value === null || String(value).trim() === '') {
    if (required) {
      return createValidationResult(
        [createApiErrorItem(API_ERROR_CODES.VALIDATION_ERROR, 'Nomor HP wajib diisi.', field)],
        null
      );
    }
    return createValidationResult([], null);
  }

  var cleaned = String(value).replace(/[\s-]+/g, '');
  if (!APP_PATTERNS.NO_HP.test(cleaned)) {
    return createValidationResult(
      [createApiErrorItem(API_ERROR_CODES.VALIDATION_ERROR, 'Format nomor HP tidak valid.', field)],
      null
    );
  }

  return createValidationResult([], cleaned);
}

/**
 * Memvalidasi kode Layanan Kawasan SDM ('1' s.d. '8').
 *
 * @param {*} value Kode LKSDM.
 * @param {boolean=} required Apakah wajib diisi (default false).
 * @param {string=} fieldName Nama field (default 'lksdm').
 * @return {{valid: boolean, errors: Array<Object>, value: ?string}}
 */
function validateLksdm(value, required, fieldName) {
  return validateEnum(
    value === null || value === undefined ? '' : String(value).trim(),
    APP_LKSDM_CODES,
    Boolean(required),
    fieldName || 'lksdm'
  );
}

/**
 * Memvalidasi tanggal format ISO YYYY-MM-DD dan kebenaran tanggal kalender nyata.
 *
 * @param {*} value String tanggal ISO.
 * @param {boolean=} required Apakah wajib diisi (default false).
 * @param {string=} fieldName Nama field (default 'date').
 * @return {{valid: boolean, errors: Array<Object>, value: ?string}}
 */
function validateIsoDate(value, required, fieldName) {
  var field = fieldName || 'date';
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
    if (required) {
      return createValidationResult(
        [createApiErrorItem(API_ERROR_CODES.VALIDATION_ERROR, 'Tanggal wajib diisi.', field)],
        null
      );
    }
    return createValidationResult([], null);
  }

  if (typeof value !== 'string') {
    return createValidationResult(
      [createApiErrorItem(API_ERROR_CODES.VALIDATION_ERROR, 'Tanggal harus berupa teks format YYYY-MM-DD.', field)],
      null
    );
  }

  var trimmed = value.trim();
  if (!APP_PATTERNS.ISO_DATE.test(trimmed)) {
    return createValidationResult(
      [createApiErrorItem(API_ERROR_CODES.VALIDATION_ERROR, 'Format tanggal tidak valid (gunakan YYYY-MM-DD).', field)],
      null
    );
  }

  var parts = trimmed.split('-');
  var year = Number(parts[0]);
  var month = Number(parts[1]);
  var day = Number(parts[2]);
  var parsed = new Date(Date.UTC(year, month - 1, day));
  var isRealDate = parsed.getUTCFullYear() === year
    && (parsed.getUTCMonth() + 1) === month
    && parsed.getUTCDate() === day;

  if (!isRealDate) {
    return createValidationResult(
      [createApiErrorItem(API_ERROR_CODES.VALIDATION_ERROR, 'Tanggal kalender tidak valid: ' + trimmed, field)],
      null
    );
  }

  return createValidationResult([], trimmed);
}

/**
 * Memvalidasi identifier periode bulanan format PRD-YYYY-MM.
 *
 * @param {*} value String period_id.
 * @param {boolean=} required Apakah wajib diisi (default false).
 * @param {string=} fieldName Nama field (default 'periodId').
 * @return {{valid: boolean, errors: Array<Object>, value: ?string}}
 */
function validatePeriodId(value, required, fieldName) {
  var field = fieldName || 'periodId';
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
    if (required) {
      return createValidationResult(
        [createApiErrorItem(API_ERROR_CODES.VALIDATION_ERROR, 'periodId wajib diisi.', field)],
        null
      );
    }
    return createValidationResult([], null);
  }

  if (typeof value !== 'string' || !APP_PATTERNS.PERIOD_ID.test(value.trim())) {
    return createValidationResult(
      [createApiErrorItem(API_ERROR_CODES.VALIDATION_ERROR, 'Format periodId tidak valid (gunakan PRD-YYYY-MM).', field)],
      null
    );
  }

  return createValidationResult([], value.trim());
}

/**
 * Menurunkan period_id (PRD-YYYY-MM) dari tanggal TMT ISO YYYY-MM-DD (OPEN-05).
 *
 * @param {string} isoDateStr Tanggal TMT format YYYY-MM-DD.
 * @return {string} Period ID format PRD-YYYY-MM.
 */
function derivePeriodIdFromTmt(isoDateStr) {
  var dateCheck = validateIsoDate(isoDateStr, true, 'tmt');
  var validDate = assertValidOrThrow(dateCheck, 'Tanggal TMT tidak valid untuk menentukan periode.');
  var parts = validDate.split('-');
  return 'PRD-' + parts[0] + '-' + parts[1];
}

/**
 * Memvalidasi nilai terhadap daftar enum yang diizinkan.
 *
 * @param {*} value Nilai input.
 * @param {Array<string>} allowedValues Daftar nilai valid.
 * @param {boolean=} required Apakah wajib diisi (default false).
 * @param {string=} fieldName Nama field (default 'value').
 * @return {{valid: boolean, errors: Array<Object>, value: ?string}}
 */
function validateEnum(value, allowedValues, required, fieldName) {
  var field = fieldName || 'value';
  var allowed = Array.isArray(allowedValues) ? allowedValues : [];

  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
    if (required) {
      return createValidationResult(
        [createApiErrorItem(API_ERROR_CODES.VALIDATION_ERROR, 'Field ' + field + ' wajib diisi.', field)],
        null
      );
    }
    return createValidationResult([], null);
  }

  if (typeof value !== 'string') {
    return createValidationResult(
      [createApiErrorItem(API_ERROR_CODES.VALIDATION_ERROR, 'Field ' + field + ' harus berupa teks.', field)],
      null
    );
  }

  var trimmed = value.trim();
  if (allowed.indexOf(trimmed) === -1) {
    return createValidationResult(
      [createApiErrorItem(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Nilai ' + field + ' tidak valid. Pilihan: ' + allowed.join(', '),
        field
      )],
      null
    );
  }

  return createValidationResult([], trimmed);
}

/**
 * Memvalidasi alamat email dasar dan menormalisasi ke huruf kecil.
 *
 * @param {*} value Alamat email.
 * @param {boolean=} required Apakah wajib diisi (default false).
 * @param {string=} fieldName Nama field (default 'email').
 * @return {{valid: boolean, errors: Array<Object>, value: ?string}}
 */
function validateEmail(value, required, fieldName) {
  var field = fieldName || 'email';
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
    if (required) {
      return createValidationResult(
        [createApiErrorItem(API_ERROR_CODES.VALIDATION_ERROR, 'Email wajib diisi.', field)],
        null
      );
    }
    return createValidationResult([], null);
  }

  if (typeof value !== 'string') {
    return createValidationResult(
      [createApiErrorItem(API_ERROR_CODES.VALIDATION_ERROR, 'Email harus berupa teks.', field)],
      null
    );
  }

  var normalized = value.trim().toLowerCase();
  if (!APP_PATTERNS.EMAIL.test(normalized)) {
    return createValidationResult(
      [createApiErrorItem(API_ERROR_CODES.VALIDATION_ERROR, 'Format email tidak valid.', field)],
      null
    );
  }

  return createValidationResult([], normalized);
}

/**
 * Memvalidasi URL aman khusus protokol http:// atau https://.
 * Menolak skema berbahaya seperti javascript:, data:, file:, dan vbscript:.
 *
 * @param {*} value String URL.
 * @param {boolean=} required Apakah wajib diisi (default false).
 * @param {string=} fieldName Nama field (default 'url').
 * @return {{valid: boolean, errors: Array<Object>, value: ?string}}
 */
function validateSafeHttpUrl(value, required, fieldName) {
  var field = fieldName || 'url';
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
    if (required) {
      return createValidationResult(
        [createApiErrorItem(API_ERROR_CODES.VALIDATION_ERROR, 'URL wajib diisi.', field)],
        null
      );
    }
    return createValidationResult([], null);
  }

  if (typeof value !== 'string') {
    return createValidationResult(
      [createApiErrorItem(API_ERROR_CODES.VALIDATION_ERROR, 'URL harus berupa teks.', field)],
      null
    );
  }

  var trimmed = value.trim();
  if (!APP_PATTERNS.HTTP_URL.test(trimmed)) {
    return createValidationResult(
      [createApiErrorItem(
        API_ERROR_CODES.VALIDATION_ERROR,
        'URL tidak valid. Wajib menggunakan protokol http:// atau https://.',
        field
      )],
      null
    );
  }

  return createValidationResult([], trimmed);
}

/**
 * Memvalidasi username login (huruf kecil, angka, titik, underscore, hubung; 3-50 karakter).
 *
 * @param {*} value Username mentah.
 * @param {string=} fieldName Nama field (default 'username').
 * @return {{valid: boolean, errors: Array<Object>, value: ?string}}
 */
function validateUsername(value, fieldName) {
  var field = fieldName || 'username';
  if (typeof value !== 'string') {
    return createValidationResult(
      [createApiErrorItem(API_ERROR_CODES.VALIDATION_ERROR, 'Username wajib berupa teks.', field)],
      null
    );
  }

  var normalized = value.trim().toLowerCase();
  if (!APP_PATTERNS.USERNAME.test(normalized)) {
    return createValidationResult(
      [createApiErrorItem(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Username hanya boleh huruf kecil, angka, titik, underscore, atau tanda hubung (3-50 karakter).',
        field
      )],
      null
    );
  }

  return createValidationResult([], normalized);
}

/**
 * Menormalisasi parameter pagination & arah urut sesuai batas default aplikasi.
 *
 * @param {Object=} params Parameter mentah { page, pageSize, sortDir }.
 * @return {{page: number, pageSize: number, sortDir: string}}
 */
function validatePaginationParams(params) {
  var raw = (params && typeof params === 'object') ? params : {};
  var parsedPage = Math.floor(Number(raw.page));
  var parsedSize = Math.floor(Number(raw.pageSize));
  var rawSortDir = (typeof raw.sortDir === 'string') ? raw.sortDir.trim().toLowerCase() : '';

  var page = (isFinite(parsedPage) && parsedPage >= 1)
    ? parsedPage
    : APP_PAGINATION_DEFAULTS.DEFAULT_PAGE;
  var pageSize = (isFinite(parsedSize) && parsedSize >= 1)
    ? Math.min(parsedSize, APP_PAGINATION_DEFAULTS.MAX_PAGE_SIZE)
    : APP_PAGINATION_DEFAULTS.DEFAULT_PAGE_SIZE;
  var sortDir = APP_PAGINATION_DEFAULTS.SORT_DIRECTIONS.indexOf(rawSortDir) !== -1
    ? rawSortDir
    : 'asc';

  return {
    page: page,
    pageSize: pageSize,
    sortDir: sortDir
  };
}

/**
 * Memvalidasi kombinasi status verifikasi model Excel (OPEN-01 — ACCEPTED)
 * dan menghitung derivedStatus sesuai docs/BUSINESS_PROCESS.md Bagian 3.3.
 *
 * @param {Object} input { isChecked, fulfillmentMethod, activeDocumentId, documentUrl, simpegConfirmed, needsRevision, verificationNotes, wasPreviouslyChecked }
 * @return {{valid: boolean, errorCode: ?string, errors: Array<Object>, derivedStatus: ?string}}
 */
function validateVerificationCombination(input) {
  var errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {
      valid: false,
      errorCode: API_ERROR_CODES.VALIDATION_ERROR,
      errors: [createApiErrorItem(API_ERROR_CODES.VALIDATION_ERROR, 'Data verifikasi harus berupa objek.', null)],
      derivedStatus: null
    };
  }

  var isChecked = input.isChecked === true;
  var wasPreviouslyChecked = input.wasPreviouslyChecked === true;
  var needsRevision = input.needsRevision === true;
  var method = (typeof input.fulfillmentMethod === 'string')
    ? input.fulfillmentMethod.trim().toUpperCase()
    : '';
  if (method === 'UPLOAD') {
    method = APP_FULFILLMENT_METHODS.UNGGAH;
  }
  var requestedStatus = (typeof input.verificationStatus === 'string' && input.verificationStatus.trim())
    ? input.verificationStatus.trim().toUpperCase()
    : ((typeof input.derivedStatus === 'string' && input.derivedStatus.trim())
      ? input.derivedStatus.trim().toUpperCase()
      : '');
  var documentId = (typeof input.activeDocumentId === 'string') ? input.activeDocumentId.trim() : '';
  var documentUrl = (typeof input.documentUrl === 'string') ? input.documentUrl.trim() : '';
  var notes = (typeof input.verificationNotes === 'string') ? input.verificationNotes.trim() : '';
  var simpegConfirmed = input.simpegConfirmed === true;

  if (requestedStatus === APP_DERIVED_VERIFICATION_STATUS.TIDAK_BERLAKU) {
    if (!notes) {
      return {
        valid: false,
        errorCode: API_ERROR_CODES.VALIDATION_ERROR,
        errors: [createApiErrorItem(
          API_ERROR_CODES.VALIDATION_ERROR,
          'Status Tidak Berlaku wajib disertai catatan alasan.',
          'verificationNotes'
        )],
        derivedStatus: null
      };
    }
    return {
      valid: true,
      errorCode: null,
      errors: [],
      derivedStatus: APP_DERIVED_VERIFICATION_STATUS.TIDAK_BERLAKU
    };
  }

  var allowedMethods = [
    APP_FULFILLMENT_METHODS.LINK,
    APP_FULFILLMENT_METHODS.UNGGAH,
    APP_FULFILLMENT_METHODS.SIMPEG
  ];

  if (method !== '' && allowedMethods.indexOf(method) === -1) {
    errors.push(createApiErrorItem(
      API_ERROR_CODES.INVALID_STATUS_COMBINATION,
      'Metode pemenuhan harus LINK, UNGGAH, atau SIMPEG.',
      'fulfillmentMethod'
    ));
    return {
      valid: false,
      errorCode: API_ERROR_CODES.INVALID_STATUS_COMBINATION,
      errors: errors,
      derivedStatus: null
    };
  }

  if (isChecked) {
    if (needsRevision) {
      errors.push(createApiErrorItem(
        API_ERROR_CODES.INVALID_STATUS_COMBINATION,
        'Checkbox tidak boleh TRUE saat status perlu perbaikan aktif.',
        'needsRevision'
      ));
    }

    if (method === '') {
      errors.push(createApiErrorItem(
        API_ERROR_CODES.INVALID_STATUS_COMBINATION,
        'Pilih metode pemenuhan (LINK, UNGGAH, atau SIMPEG) sebelum mencentang selesai.',
        'fulfillmentMethod'
      ));
    } else if (method === APP_FULFILLMENT_METHODS.UNGGAH && !documentId) {
      errors.push(createApiErrorItem(
        API_ERROR_CODES.INVALID_STATUS_COMBINATION,
        'Metode UNGGAH wajib menyertakan bukti dokumen terunggah (activeDocumentId).',
        'activeDocumentId'
      ));
    } else if (method === APP_FULFILLMENT_METHODS.LINK) {
      var linkCheck = validateSafeHttpUrl(documentUrl, true, 'documentUrl');
      if (!linkCheck.valid) {
        errors.push(createApiErrorItem(
          API_ERROR_CODES.INVALID_STATUS_COMBINATION,
          'Metode LINK wajib menyertakan URL http:// atau https:// yang valid.',
          'documentUrl'
        ));
      }
    } else if (method === APP_FULFILLMENT_METHODS.SIMPEG) {
      var hasSimpegEvidence = simpegConfirmed || Boolean(documentId);
      if (!hasSimpegEvidence && documentUrl) {
        hasSimpegEvidence = validateSafeHttpUrl(documentUrl, true, 'documentUrl').valid;
      }
      if (!hasSimpegEvidence) {
        errors.push(createApiErrorItem(
          API_ERROR_CODES.INVALID_STATUS_COMBINATION,
          'Metode SIMPEG wajib disertai URL referensi valid, dokumen, atau konfirmasi SIMPEG.',
          'documentUrl'
        ));
      }
    }

    if (errors.length > 0) {
      return {
        valid: false,
        errorCode: API_ERROR_CODES.INVALID_STATUS_COMBINATION,
        errors: errors,
        derivedStatus: null
      };
    }

    return {
      valid: true,
      errorCode: null,
      errors: [],
      derivedStatus: APP_DERIVED_VERIFICATION_STATUS.TERVERIFIKASI
    };
  }

  if (wasPreviouslyChecked && !notes) {
    return {
      valid: false,
      errorCode: API_ERROR_CODES.VALIDATION_ERROR,
      errors: [createApiErrorItem(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Membatalkan centang verifikasi (TRUE ke FALSE) wajib disertai catatan alasan.',
        'verificationNotes'
      )],
      derivedStatus: null
    };
  }

  if (needsRevision) {
    if (!notes) {
      return {
        valid: false,
        errorCode: API_ERROR_CODES.VALIDATION_ERROR,
        errors: [createApiErrorItem(
          API_ERROR_CODES.VALIDATION_ERROR,
          'Status perlu perbaikan wajib disertai catatan verifikator.',
          'verificationNotes'
        )],
        derivedStatus: null
      };
    }
    return {
      valid: true,
      errorCode: null,
      errors: [],
      derivedStatus: APP_DERIVED_VERIFICATION_STATUS.PERLU_PERBAIKAN
    };
  }

  var hasEvidenceInProgress = method !== '' || Boolean(documentId) || Boolean(documentUrl) || simpegConfirmed;
  return {
    valid: true,
    errorCode: null,
    errors: [],
    derivedStatus: hasEvidenceInProgress
      ? APP_DERIVED_VERIFICATION_STATUS.DALAM_PROSES
      : APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI
  };
}

/**
 * Memvalidasi metadata file unggahan sesuai aturan OPEN-07 (PDF/JPG/JPEG/PNG, maks 10 MB).
 *
 * @param {Object} fileMeta { filename, mimeType, fileSizeBytes, maxUploadBytes? }
 * @return {{valid: boolean, errorCode: ?string, errors: Array<Object>, normalized: ?Object}}
 */
function validateUploadFileMeta(fileMeta) {
  if (!fileMeta || typeof fileMeta !== 'object' || Array.isArray(fileMeta)) {
    return {
      valid: false,
      errorCode: API_ERROR_CODES.VALIDATION_ERROR,
      errors: [createApiErrorItem(API_ERROR_CODES.VALIDATION_ERROR, 'Metadata file unggahan harus berupa objek.', null)],
      normalized: null
    };
  }

  var filename = (typeof fileMeta.filename === 'string') ? fileMeta.filename.trim() : '';
  var mimeType = (typeof fileMeta.mimeType === 'string') ? fileMeta.mimeType.trim().toLowerCase() : '';
  var sizeBytes = fileMeta.fileSizeBytes;
  var maxBytes = (typeof fileMeta.maxUploadBytes === 'number' && isFinite(fileMeta.maxUploadBytes) && fileMeta.maxUploadBytes > 0)
    ? Math.min(fileMeta.maxUploadBytes, APP_DOCUMENT_RULES.MAX_SIZE_BYTES)
    : APP_DOCUMENT_RULES.MAX_SIZE_BYTES;

  if (!filename) {
    return {
      valid: false,
      errorCode: API_ERROR_CODES.VALIDATION_ERROR,
      errors: [createApiErrorItem(API_ERROR_CODES.VALIDATION_ERROR, 'Nama file wajib diisi.', 'filename')],
      normalized: null
    };
  }

  var extMatch = filename.match(/\.([A-Za-z0-9]+)$/);
  var ext = extMatch ? extMatch[1].toLowerCase() : '';
  var isExtValid = APP_DOCUMENT_RULES.ALLOWED_EXTENSIONS.indexOf(ext) !== -1;
  var isMimeValid = APP_DOCUMENT_RULES.ALLOWED_MIME_TYPES.indexOf(mimeType) !== -1;

  if (!isExtValid || !isMimeValid) {
    return {
      valid: false,
      errorCode: API_ERROR_CODES.FILE_TYPE_INVALID,
      errors: [createApiErrorItem(
        API_ERROR_CODES.FILE_TYPE_INVALID,
        'Format file tidak diizinkan. Gunakan PDF, JPG, JPEG, atau PNG.',
        'mimeType'
      )],
      normalized: null
    };
  }

  if (typeof sizeBytes !== 'number' || !isFinite(sizeBytes) || Math.floor(sizeBytes) !== sizeBytes || sizeBytes <= 0) {
    return {
      valid: false,
      errorCode: API_ERROR_CODES.VALIDATION_ERROR,
      errors: [createApiErrorItem(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Ukuran file tidak valid (harus bilangan bulat positif dalam byte).',
        'fileSizeBytes'
      )],
      normalized: null
    };
  }

  if (sizeBytes > maxBytes) {
    return {
      valid: false,
      errorCode: API_ERROR_CODES.FILE_SIZE_EXCEEDED,
      errors: [createApiErrorItem(
        API_ERROR_CODES.FILE_SIZE_EXCEEDED,
        'Ukuran file melebihi batas maksimum ' + Math.round(maxBytes / (1024 * 1024)) + ' MB.',
        'fileSizeBytes'
      )],
      normalized: null
    };
  }

  return {
    valid: true,
    errorCode: null,
    errors: [],
    normalized: {
      filename: filename,
      extension: ext,
      mimeType: mimeType,
      fileSizeBytes: sizeBytes
    }
  };
}
