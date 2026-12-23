/**
 * @fileoverview Konfigurasi koneksi database Google Sheets (DB_MUKESRA) per environment
 * untuk Dashboard Mukesra BRIN.
 *
 * Fase 2 — Database Foundation · Modul 2.1 (Database schema dan data dictionary)
 * Pemilik: Agent 01 — Database Engineer
 *
 * Prinsip arsitektur:
 * - Menggunakan kembali APP_SHEET_NAMES, APP_PROPERTY_KEYS, APP_ENVIRONMENTS, APP_LOCK_DEFAULTS
 *   serta getAppConfig(), getAppEnvironment(), getRequiredScriptProperty(), API_ERROR_CODES,
 *   dan createApiException() dari Fase 1.
 * - Tidak meng-hardcode ID Spreadsheet, ID Folder Drive, atau kredensial.
 * - Akses SpreadsheetApp dipusatkan di lapisan Database (DB_*.gs).
 */

/** @const {Object} */
var DB_CONFIG_CONSTANTS = Object.freeze({
  DATABASE_NAMES: Object.freeze({
    DEV: 'DB_MUKESRA_DEV',
    STG: 'DB_MUKESRA_STG',
    PROD: 'DB_MUKESRA_PROD'
  }),
  DRIVE_FOLDER_NAMES: Object.freeze({
    DEV: 'MUKESRA_DOCS_DEV',
    STG: 'MUKESRA_DOCS_STG',
    PROD: 'MUKESRA_DOCS_PROD'
  }),
  SCHEMA_VERSION: '1.0.0',
  HEADER_ROW_INDEX: 1,
  DATA_START_ROW_INDEX: 2,
  PLAIN_TEXT_NUMBER_FORMAT: '@',
  DEFAULT_BATCH_SIZE: 500,
  REFERENCE_CACHE_TTL_SECONDS: 300,
  LOCK_WAIT_TIMEOUT_MS: (typeof APP_LOCK_DEFAULTS === 'object' && APP_LOCK_DEFAULTS)
    ? APP_LOCK_DEFAULTS.WAIT_TIMEOUT_MS
    : 15000
});

/** @type {{id: ?string, spreadsheet: ?Object}} */
var DB_SPREADSHEET_CACHE_ = {
  id: null,
  spreadsheet: null
};

/**
 * Mengembalikan nama logis database DB_MUKESRA sesuai environment.
 *
 * @param {string=} env Kode environment opsional (DEV/STG/PROD).
 * @return {string} Nama database.
 */
function getDbDatabaseName(env) {
  var resolvedEnv = resolveDbEnv_(env);
  return DB_CONFIG_CONSTANTS.DATABASE_NAMES[resolvedEnv] || DB_CONFIG_CONSTANTS.DATABASE_NAMES.DEV;
}

/**
 * Mengembalikan nama logis folder Google Drive MUKESRA_DOCS sesuai environment.
 *
 * @param {string=} env Kode environment opsional (DEV/STG/PROD).
 * @return {string} Nama folder Drive.
 */
function getDbDriveFolderName(env) {
  var resolvedEnv = resolveDbEnv_(env);
  return DB_CONFIG_CONSTANTS.DRIVE_FOLDER_NAMES[resolvedEnv] || DB_CONFIG_CONSTANTS.DRIVE_FOLDER_NAMES.DEV;
}

/**
 * Mengembalikan konfigurasi database runtime gabungan dari App_Config.gs dan DB_CONFIG_CONSTANTS.
 *
 * @return {Object} Konfigurasi database aktif.
 */
function getDbConfig() {
  var appConfig = getAppConfig();
  return {
    env: appConfig.env,
    databaseName: getDbDatabaseName(appConfig.env),
    driveFolderName: getDbDriveFolderName(appConfig.env),
    spreadsheetId: appConfig.spreadsheetId,
    driveRootFolderId: appConfig.driveRootFolderId,
    schemaVersion: DB_CONFIG_CONSTANTS.SCHEMA_VERSION,
    headerRowIndex: DB_CONFIG_CONSTANTS.HEADER_ROW_INDEX,
    dataStartRowIndex: DB_CONFIG_CONSTANTS.DATA_START_ROW_INDEX,
    plainTextNumberFormat: DB_CONFIG_CONSTANTS.PLAIN_TEXT_NUMBER_FORMAT,
    batchSize: DB_CONFIG_CONSTANTS.DEFAULT_BATCH_SIZE,
    referenceCacheTtlSeconds: DB_CONFIG_CONSTANTS.REFERENCE_CACHE_TTL_SECONDS,
    lockWaitTimeoutMs: DB_CONFIG_CONSTANTS.LOCK_WAIT_TIMEOUT_MS,
    expectedSheetCount: Object.keys(APP_SHEET_NAMES).length
  };
}

/**
 * @return {boolean} True jika DB_SPREADSHEET_ID sudah dikonfigurasi.
 */
function isDbConfigured() {
  return Boolean(getDbConfig().spreadsheetId);
}

/**
 * Mengambil DB_SPREADSHEET_ID wajib dari ScriptProperties.
 * Melempar ApiError INTERNAL_ERROR jika belum diatur.
 *
 * @return {string} ID Spreadsheet DB_MUKESRA aktif.
 */
function getDbSpreadsheetId() {
  return getRequiredScriptProperty(APP_PROPERTY_KEYS.DB_SPREADSHEET_ID);
}

/**
 * Membuka dan meng-cache handle Google Spreadsheet DB_MUKESRA per eksekusi.
 * Tidak membocorkan raw ID Spreadsheet dalam pesan error.
 *
 * @param {boolean=} forceRefresh True untuk memaksa buka ulang handle spreadsheet.
 * @return {GoogleAppsScript.Spreadsheet.Spreadsheet} Instance Spreadsheet.
 */
function getDbSpreadsheet(forceRefresh) {
  var spreadsheetId = getDbSpreadsheetId();

  if (!forceRefresh
    && DB_SPREADSHEET_CACHE_.spreadsheet
    && DB_SPREADSHEET_CACHE_.id === spreadsheetId) {
    return DB_SPREADSHEET_CACHE_.spreadsheet;
  }

  if (typeof SpreadsheetApp === 'undefined' || !SpreadsheetApp
    || typeof SpreadsheetApp.openById !== 'function') {
    throw createApiException(
      API_ERROR_CODES.INTERNAL_ERROR,
      'Layanan SpreadsheetApp tidak tersedia pada runtime saat ini.',
      null
    );
  }

  try {
    var spreadsheet = SpreadsheetApp.openById(spreadsheetId);
    DB_SPREADSHEET_CACHE_.id = spreadsheetId;
    DB_SPREADSHEET_CACHE_.spreadsheet = spreadsheet;
    return spreadsheet;
  } catch (err) {
    console.error('[DB_CONFIG] Gagal membuka database spreadsheet:', err && err.message ? err.message : String(err));
    throw createApiException(
      API_ERROR_CODES.INTERNAL_ERROR,
      'Gagal membuka database DB_MUKESRA. Periksa konfigurasi DB_SPREADSHEET_ID dan izin akses.',
      APP_PROPERTY_KEYS.DB_SPREADSHEET_ID
    );
  }
}

/**
 * Mengambil instance sheet resmi DB_MUKESRA berdasarkan nama sheet.
 *
 * @param {string} sheetName Nama sheet yang harus termasuk dalam 17 sheet APP_SHEET_NAMES.
 * @param {Object=} options { required?: boolean (default true) }.
 * @return {?GoogleAppsScript.Spreadsheet.Sheet} Instance Sheet atau null bila required=false dan belum ada.
 */
function getDbSheet(sheetName, options) {
  var opts = (options && typeof options === 'object') ? options : {};
  var required = opts.required !== false;

  if (typeof sheetName !== 'string' || !Object.prototype.hasOwnProperty.call(APP_SHEET_NAMES, sheetName)) {
    throw createApiException(
      API_ERROR_CODES.INTERNAL_ERROR,
      'Nama sheet database tidak terdaftar dalam skema resmi: ' + String(sheetName),
      'sheetName'
    );
  }

  var spreadsheet = getDbSpreadsheet(false);
  var sheet = spreadsheet.getSheetByName(sheetName);
  if (!sheet && required) {
    throw createApiException(
      API_ERROR_CODES.INTERNAL_ERROR,
      'Sheet database tidak ditemukan: ' + sheetName,
      null
    );
  }

  return sheet || null;
}

/**
 * Membersihkan cache handle Spreadsheet per eksekusi (untuk isolasi pengujian).
 */
function resetDbConnectionCache_() {
  DB_SPREADSHEET_CACHE_.id = null;
  DB_SPREADSHEET_CACHE_.spreadsheet = null;
}

/**
 * @param {string=} env Input environment opsional.
 * @return {string} Kode environment tervalidasi.
 */
function resolveDbEnv_(env) {
  if (typeof env === 'string' && env.trim()) {
    var normalized = env.trim().toUpperCase();
    if (Object.prototype.hasOwnProperty.call(APP_ENVIRONMENTS, normalized)) {
      return APP_ENVIRONMENTS[normalized];
    }
  }
  return getAppEnvironment();
}
