/**
 * @fileoverview Pengelola konfigurasi environment (DEV/STG/PROD) berbasis PropertiesService
 * untuk Dashboard Mukesra BRIN.
 *
 * Fase 1 — Core Application · Modul 1.4 (Konfigurasi, Validasi, dan Error Handler)
 * Pemilik: Agent 00 — Project Orchestrator & System Architect
 *
 * Prinsip keamanan:
 * - Tidak menyimpan ID Spreadsheet, ID Folder Drive, atau kredensial di kode sumber.
 * - Menggunakan PropertiesService.getScriptProperties() untuk pemisahan environment.
 * - Tidak melakukan akses langsung ke lapisan sheet maupun folder dokumen.
 */

/** @const {Array<string>} */
var APP_ALLOWED_AUTH_MODES_ = Object.freeze(['SHEET_PROVISIONAL', 'WORKSPACE_SSO']);

/**
 * Mengambil environment aktif aplikasi (DEV, STG, atau PROD).
 * Fallback aman ke 'DEV' bila property belum diatur atau tidak dikenali.
 *
 * @return {string} Salah satu nilai APP_ENVIRONMENTS.
 */
function getAppEnvironment() {
  var raw = getScriptProperty(APP_PROPERTY_KEYS.APP_ENV, APP_CONFIG_DEFAULTS.APP_ENV);
  var normalized = (typeof raw === 'string') ? raw.trim().toUpperCase() : '';
  if (Object.prototype.hasOwnProperty.call(APP_ENVIRONMENTS, normalized)) {
    return APP_ENVIRONMENTS[normalized];
  }
  return APP_ENVIRONMENTS.DEV;
}

/**
 * @return {boolean} True jika berjalan di environment produksi.
 */
function isProductionEnvironment() {
  return getAppEnvironment() === APP_ENVIRONMENTS.PROD;
}

/**
 * @return {boolean} True jika berjalan di environment pengembangan.
 */
function isDevelopmentEnvironment() {
  return getAppEnvironment() === APP_ENVIRONMENTS.DEV;
}

/**
 * @return {boolean} True jika berjalan di environment staging.
 */
function isStagingEnvironment() {
  return getAppEnvironment() === APP_ENVIRONMENTS.STG;
}

/**
 * Membaca nilai satu property dari ScriptProperties secara aman (ter-trim).
 *
 * @param {string} key Nama key property.
 * @param {*=} defaultValue Nilai default bila property kosong atau tidak tersedia.
 * @return {*} Nilai property atau defaultValue.
 */
function getScriptProperty(key, defaultValue) {
  var fallback = defaultValue === undefined ? null : defaultValue;
  if (typeof key !== 'string' || !key.trim()) {
    return fallback;
  }

  var store = getScriptPropertiesStore_();
  if (!store) {
    return fallback;
  }

  var raw = store.getProperty(key.trim());
  if (raw === null || raw === undefined) {
    return fallback;
  }

  var trimmed = String(raw).trim();
  return trimmed === '' ? fallback : trimmed;
}

/**
 * Membaca property wajib dari ScriptProperties.
 * Melempar exception API INTERNAL_ERROR bila belum dikonfigurasi.
 *
 * @param {string} key Nama key property wajib.
 * @return {string} Nilai property non-kosong.
 */
function getRequiredScriptProperty(key) {
  var value = getScriptProperty(key, null);
  if (value === null || value === undefined || String(value).trim() === '') {
    throw createConfigApiError_(
      getConfigErrorCode_('INTERNAL_ERROR'),
      'Konfigurasi wajib belum diatur: ' + key,
      key
    );
  }
  return String(value).trim();
}

/**
 * Mengembalikan objek konfigurasi runtime ternormalisasi dan aman digunakan seluruh modul.
 *
 * @return {Object} Konfigurasi runtime aktif.
 */
function getAppConfig() {
  var env = getAppEnvironment();
  var maxUploadMb = clampIntegerConfig_(
    getScriptProperty(APP_PROPERTY_KEYS.MAX_UPLOAD_MB, APP_CONFIG_DEFAULTS.MAX_UPLOAD_MB),
    1,
    APP_DOCUMENT_RULES.MAX_SIZE_MB,
    APP_CONFIG_DEFAULTS.MAX_UPLOAD_MB
  );
  var sessionTtlSeconds = clampIntegerConfig_(
    getScriptProperty(APP_PROPERTY_KEYS.SESSION_TTL_SECONDS, APP_CONFIG_DEFAULTS.SESSION_TTL_SECONDS),
    APP_SESSION_DEFAULTS.MIN_TTL_SECONDS,
    APP_SESSION_DEFAULTS.MAX_TTL_SECONDS,
    APP_SESSION_DEFAULTS.DEFAULT_TTL_SECONDS
  );

  var rawAuthMode = getScriptProperty(APP_PROPERTY_KEYS.AUTH_PROVIDER_MODE, APP_CONFIG_DEFAULTS.AUTH_PROVIDER_MODE);
  var normalizedAuthMode = (typeof rawAuthMode === 'string') ? rawAuthMode.trim().toUpperCase() : '';
  var authProviderMode = APP_ALLOWED_AUTH_MODES_.indexOf(normalizedAuthMode) !== -1
    ? normalizedAuthMode
    : APP_CONFIG_DEFAULTS.AUTH_PROVIDER_MODE;

  var rawSla = getScriptProperty(APP_PROPERTY_KEYS.SLA_DAYS_BEFORE_TMT, '');
  var slaDaysBeforeTmt = null;
  if (rawSla !== null && rawSla !== '') {
    var parsedSla = Math.floor(Number(rawSla));
    if (isFinite(parsedSla) && parsedSla > 0) {
      slaDaysBeforeTmt = parsedSla;
    }
  }

  return {
    env: env,
    isProduction: env === APP_ENVIRONMENTS.PROD,
    isDevelopment: env === APP_ENVIRONMENTS.DEV,
    isStaging: env === APP_ENVIRONMENTS.STG,
    appName: APP_META.NAME,
    appVersion: APP_META.VERSION,
    timezone: APP_META.TIMEZONE,
    spreadsheetId: getScriptProperty(APP_PROPERTY_KEYS.DB_SPREADSHEET_ID, null),
    driveRootFolderId: getScriptProperty(APP_PROPERTY_KEYS.DRIVE_ROOT_FOLDER_ID, null),
    sessionTtlSeconds: sessionTtlSeconds,
    maxUploadMb: maxUploadMb,
    maxUploadBytes: maxUploadMb * 1024 * 1024,
    allowedMimeTypes: APP_DOCUMENT_RULES.ALLOWED_MIME_TYPES.slice(),
    docArchiveMode: APP_DOCUMENT_RULES.ARCHIVE_MODE,
    enableEmailNotifications: parseBooleanConfig_(
      getScriptProperty(APP_PROPERTY_KEYS.ENABLE_EMAIL_NOTIFICATIONS, APP_CONFIG_DEFAULTS.ENABLE_EMAIL_NOTIFICATIONS),
      false
    ),
    authProviderMode: authProviderMode,
    slaDaysBeforeTmt: slaDaysBeforeTmt,
    allowMukesraImportPensiun: parseBooleanConfig_(
      getScriptProperty(APP_PROPERTY_KEYS.ALLOW_MUKESRA_IMPORT_PENSIUN, APP_CONFIG_DEFAULTS.ALLOW_MUKESRA_IMPORT_PENSIUN),
      false
    )
  };
}

/**
 * Memvalidasi kelengkapan konfigurasi runtime wajib dan memberi peringatan kebijakan terbuka.
 *
 * @return {{valid: boolean, env: string, missingKeys: Array<string>, warnings: Array<string>}}
 */
function validateRuntimeConfig() {
  var env = getAppEnvironment();
  var config = getAppConfig();
  var missingKeys = [];
  var warnings = [];

  var rawEnv = getScriptProperty(APP_PROPERTY_KEYS.APP_ENV, null);
  if (!rawEnv) {
    warnings.push('APP_ENV belum diatur; menggunakan default aman DEV.');
  } else if (!Object.prototype.hasOwnProperty.call(APP_ENVIRONMENTS, rawEnv.toUpperCase())) {
    warnings.push('Nilai APP_ENV tidak dikenali (' + rawEnv + '); fallback aman ke DEV.');
  }

  if (!config.spreadsheetId) {
    missingKeys.push(APP_PROPERTY_KEYS.DB_SPREADSHEET_ID);
  }
  if (!config.driveRootFolderId) {
    missingKeys.push(APP_PROPERTY_KEYS.DRIVE_ROOT_FOLDER_ID);
  }

  if (env === APP_ENVIRONMENTS.PROD && config.authProviderMode === 'SHEET_PROVISIONAL') {
    warnings.push('OPEN-03-PROD: Produksi masih menggunakan AUTH_PROVIDER_MODE=SHEET_PROVISIONAL; konfirmasi kebijakan SSO BRIN sebelum go-live.');
  }
  if (config.slaDaysBeforeTmt === null) {
    warnings.push('OPEN-05-SLA: SLA_DAYS_BEFORE_TMT belum ditetapkan; metrik SLA opsional tetap nonaktif.');
  }

  return {
    valid: missingKeys.length === 0,
    env: env,
    missingKeys: missingKeys,
    warnings: warnings
  };
}

/**
 * Mengembalikan ringkasan diagnostik konfigurasi yang aman tanpa membocorkan ID mentah.
 *
 * @return {Object} Ringkasan konfigurasi ter-masking.
 */
function getPublicConfigSummary() {
  var config = getAppConfig();
  return {
    env: config.env,
    appVersion: config.appVersion,
    timezone: config.timezone,
    maxUploadMb: config.maxUploadMb,
    allowedMimeTypes: config.allowedMimeTypes.slice(),
    docArchiveMode: config.docArchiveMode,
    enableEmailNotifications: config.enableEmailNotifications,
    authProviderMode: config.authProviderMode,
    allowMukesraImportPensiun: config.allowMukesraImportPensiun,
    hasSpreadsheetId: Boolean(config.spreadsheetId),
    hasDriveRootFolderId: Boolean(config.driveRootFolderId),
    spreadsheetIdMasked: maskIdentifier_(config.spreadsheetId),
    driveRootFolderIdMasked: maskIdentifier_(config.driveRootFolderId)
  };
}

/**
 * Memperbarui konfigurasi environment secara terkendali ke ScriptProperties.
 * Hanya menerima key resmi dalam APP_PROPERTY_KEYS dengan validasi tipe & rentang.
 *
 * @param {Object<string, *>} entries Pasangan key-value konfigurasi yang akan disimpan.
 * @return {{updatedKeys: Array<string>, summary: Object}}
 */
function setEnvironmentConfig(entries) {
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) {
    throw createConfigApiError_(
      getConfigErrorCode_('VALIDATION_ERROR'),
      'Parameter entries konfigurasi harus berupa objek.',
      'entries'
    );
  }

  var store = getScriptPropertiesStore_();
  if (!store) {
    throw createConfigApiError_(
      getConfigErrorCode_('INTERNAL_ERROR'),
      'PropertiesService tidak tersedia pada runtime saat ini.',
      null
    );
  }

  var keys = Object.keys(entries);
  var toPersist = {};
  var errors = [];

  for (var i = 0; i < keys.length; i++) {
    var key = keys[i];
    if (!Object.prototype.hasOwnProperty.call(APP_PROPERTY_KEYS, key)) {
      errors.push(makeConfigErrorItem_(key, 'Key konfigurasi tidak diizinkan: ' + key));
      continue;
    }

    var rawVal = entries[key];
    var serialized = validateAndSerializeProperty_(key, rawVal, errors);
    if (serialized !== null) {
      toPersist[key] = serialized;
    }
  }

  if (errors.length > 0) {
    throw createConfigApiError_(
      getConfigErrorCode_('VALIDATION_ERROR'),
      'Validasi konfigurasi gagal.',
      errors[0].field,
      errors
    );
  }

  var persistKeys = Object.keys(toPersist);
  if (persistKeys.length > 0) {
    if (typeof store.setProperties === 'function') {
      store.setProperties(toPersist, false);
    } else {
      for (var j = 0; j < persistKeys.length; j++) {
        store.setProperty(persistKeys[j], toPersist[persistKeys[j]]);
      }
    }
  }

  return {
    updatedKeys: persistKeys.sort(),
    summary: getPublicConfigSummary()
  };
}

/**
 * Validasi dan serialisasi nilai satu key konfigurasi ke string ScriptProperties.
 *
 * @param {string} key Nama key dalam APP_PROPERTY_KEYS.
 * @param {*} rawVal Nilai mentah.
 * @param {Array<Object>} errors Akumulator error validasi.
 * @return {?string} Nilai string siap simpan atau null jika tidak valid.
 */
function validateAndSerializeProperty_(key, rawVal, errors) {
  if (key === APP_PROPERTY_KEYS.APP_ENV) {
    var envVal = (typeof rawVal === 'string') ? rawVal.trim().toUpperCase() : '';
    if (!Object.prototype.hasOwnProperty.call(APP_ENVIRONMENTS, envVal)) {
      errors.push(makeConfigErrorItem_(key, 'APP_ENV wajib bernilai DEV, STG, atau PROD.'));
      return null;
    }
    return envVal;
  }

  if (key === APP_PROPERTY_KEYS.MAX_UPLOAD_MB) {
    var mb = Number(rawVal);
    if (!isFinite(mb) || Math.floor(mb) !== mb || mb < 1 || mb > APP_DOCUMENT_RULES.MAX_SIZE_MB) {
      errors.push(makeConfigErrorItem_(key, 'MAX_UPLOAD_MB wajib bilangan bulat antara 1 dan ' + APP_DOCUMENT_RULES.MAX_SIZE_MB + '.'));
      return null;
    }
    return String(mb);
  }

  if (key === APP_PROPERTY_KEYS.SESSION_TTL_SECONDS) {
    var ttl = Number(rawVal);
    if (!isFinite(ttl) || Math.floor(ttl) !== ttl
      || ttl < APP_SESSION_DEFAULTS.MIN_TTL_SECONDS
      || ttl > APP_SESSION_DEFAULTS.MAX_TTL_SECONDS) {
      errors.push(makeConfigErrorItem_(
        key,
        'SESSION_TTL_SECONDS wajib bilangan bulat antara '
          + APP_SESSION_DEFAULTS.MIN_TTL_SECONDS + ' dan '
          + APP_SESSION_DEFAULTS.MAX_TTL_SECONDS + '.'
      ));
      return null;
    }
    return String(ttl);
  }

  if (key === APP_PROPERTY_KEYS.ENABLE_EMAIL_NOTIFICATIONS
    || key === APP_PROPERTY_KEYS.ALLOW_MUKESRA_IMPORT_PENSIUN) {
    if (typeof rawVal === 'boolean') {
      return rawVal ? 'true' : 'false';
    }
    if (typeof rawVal === 'string') {
      var boolStr = rawVal.trim().toLowerCase();
      if (boolStr === 'true' || boolStr === 'false') {
        return boolStr;
      }
    }
    errors.push(makeConfigErrorItem_(key, key + ' wajib bernilai boolean (true/false).'));
    return null;
  }

  if (key === APP_PROPERTY_KEYS.AUTH_PROVIDER_MODE) {
    var mode = (typeof rawVal === 'string') ? rawVal.trim().toUpperCase() : '';
    if (APP_ALLOWED_AUTH_MODES_.indexOf(mode) === -1) {
      errors.push(makeConfigErrorItem_(key, 'AUTH_PROVIDER_MODE tidak valid.'));
      return null;
    }
    return mode;
  }

  if (key === APP_PROPERTY_KEYS.SLA_DAYS_BEFORE_TMT) {
    if (rawVal === '' || rawVal === null || rawVal === undefined) {
      return '';
    }
    var sla = Number(rawVal);
    if (!isFinite(sla) || Math.floor(sla) !== sla || sla < 1) {
      errors.push(makeConfigErrorItem_(key, 'SLA_DAYS_BEFORE_TMT wajib kosong atau bilangan bulat positif.'));
      return null;
    }
    return String(sla);
  }

  if (rawVal === null || rawVal === undefined || typeof rawVal !== 'string' || !rawVal.trim()) {
    errors.push(makeConfigErrorItem_(key, key + ' wajib berupa teks non-kosong.'));
    return null;
  }
  return rawVal.trim();
}

/**
 * @return {?GoogleAppsScript.Properties.Properties}
 */
function getScriptPropertiesStore_() {
  if (typeof PropertiesService === 'undefined' || !PropertiesService
    || typeof PropertiesService.getScriptProperties !== 'function') {
    return null;
  }
  return PropertiesService.getScriptProperties();
}

/**
 * @param {*} raw Nilai numerik mentah.
 * @param {number} min Batas bawah.
 * @param {number} max Batas atas.
 * @param {number} fallback Default jika bukan angka valid.
 * @return {number} Bilangan bulat terjepit di rentang [min, max].
 */
function clampIntegerConfig_(raw, min, max, fallback) {
  var num = Math.floor(Number(raw));
  if (!isFinite(num)) {
    return fallback;
  }
  if (num < min) {
    return min;
  }
  if (num > max) {
    return max;
  }
  return num;
}

/**
 * @param {*} raw Nilai boolean mentah.
 * @param {boolean} fallback Default.
 * @return {boolean}
 */
function parseBooleanConfig_(raw, fallback) {
  if (typeof raw === 'boolean') {
    return raw;
  }
  if (typeof raw === 'string') {
    var normalized = raw.trim().toLowerCase();
    if (normalized === 'true') {
      return true;
    }
    if (normalized === 'false') {
      return false;
    }
  }
  return fallback;
}

/**
 * Menyamarkan ID eksternal agar aman ditampilkan di diagnostik/log.
 *
 * @param {?string} value Nilai ID.
 * @return {?string} Versi tersamar atau null.
 */
function maskIdentifier_(value) {
  if (!value || typeof value !== 'string') {
    return null;
  }
  var trimmed = value.trim();
  if (trimmed.length <= 6) {
    return '****';
  }
  return trimmed.substring(0, 3) + '****' + trimmed.substring(trimmed.length - 3);
}

/**
 * @param {string} name Nama kode error.
 * @return {string}
 */
function getConfigErrorCode_(name) {
  if (typeof API_ERROR_CODES === 'object' && API_ERROR_CODES && API_ERROR_CODES[name]) {
    return API_ERROR_CODES[name];
  }
  return name;
}

/**
 * @param {string} field Nama field.
 * @param {string} message Pesan error.
 * @return {{field: string, code: string, message: string}}
 */
function makeConfigErrorItem_(field, message) {
  var code = getConfigErrorCode_('VALIDATION_ERROR');
  if (typeof createApiErrorItem === 'function') {
    return createApiErrorItem(code, message, field);
  }
  return { field: field, code: code, message: message };
}

/**
 * @param {string} code Kode error.
 * @param {string} message Pesan error.
 * @param {?string} field Nama field.
 * @param {Array<Object>=} errors Daftar error detail.
 * @return {Error}
 */
function createConfigApiError_(code, message, field, errors) {
  if (typeof createApiException === 'function') {
    return createApiException(code, message, field, errors);
  }
  var err = new Error(message);
  err.name = 'ApiError';
  err.isApiError = true;
  err.code = code;
  err.field = field || null;
  err.errors = errors || [{ field: err.field, code: code, message: message }];
  return err;
}
