/**
 * @fileoverview Entry point Google Apps Script Web App untuk Dashboard Mukesra BRIN.
 *
 * Fase 1 — Core Application · Modul 1.2 (Entry point Google Apps Script)
 * Pemilik: Agent 00 — Project Orchestrator & System Architect
 *
 * Prinsip arsitektur:
 * - Code.gs hanya berfungsi sebagai entry point aplikasi (doGet, include, apiRequest, healthCheck).
 * - Tidak boleh menumpuk logika bisnis atau mengakses SpreadsheetApp / DriveApp secara langsung.
 * - Menggunakan HtmlService.XFrameOptionsMode.DEFAULT (bukan ALLOWALL).
 */

/** @const {string} */
var ENTRY_APP_TITLE_ = 'Dashboard Mukesra BRIN';
/** @const {string} */
var ENTRY_APP_VERSION_ = '0.1.0-alpha';
/** @const {string} */
var ENTRY_DEFAULT_PAGE_ = 'dashboard';
/** @const {string} */
var ENTRY_TIMEZONE_ = 'Asia/Jakarta';
/** @const {RegExp} */
var ENTRY_FILENAME_PATTERN_ = /^[A-Za-z0-9_-]+$/;
/** @const {RegExp} */
var ENTRY_PAGE_PATTERN_ = /^[a-z0-9_-]+$/;

/**
 * Handler HTTP GET utama untuk menyajikan shell SPA Web App Dashboard Mukesra BRIN.
 *
 * @param {GoogleAppsScript.Events.DoGet} e Objek event HTTP GET dari Google Apps Script.
 * @return {GoogleAppsScript.HTML.HtmlOutput} Output HTML siap dirender.
 */
function doGet(e) {
  try {
    var rawPage = (e && e.parameter && typeof e.parameter.page === 'string')
      ? e.parameter.page.trim().toLowerCase()
      : '';
    var initialPage = ENTRY_PAGE_PATTERN_.test(rawPage) ? rawPage : ENTRY_DEFAULT_PAGE_;

    var template = HtmlService.createTemplateFromFile('Index');
    template.appTitle = ENTRY_APP_TITLE_;
    template.appVersion = ENTRY_APP_VERSION_;
    template.initialPage = initialPage;
    template.serverTimestamp = formatWibTimestamp_();

    return template
      .evaluate()
      .setTitle(ENTRY_APP_TITLE_)
      .addMetaTag('viewport', 'width=device-width, initial-scale=1.0')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
  } catch (err) {
    console.error('doGet error:', err && err.message ? err.message : String(err));
    var safeTitle = escapeHtml_(ENTRY_APP_TITLE_);
    var errorHtml = '<!DOCTYPE html><html lang="id"><head><meta charset="UTF-8">'
      + '<title>' + safeTitle + ' - Kesalahan</title></head>'
      + '<body><main><h1>' + safeTitle + '</h1>'
      + '<p>Terjadi kesalahan saat memuat halaman aplikasi. Silakan muat ulang atau hubungi administrator.</p>'
      + '</main></body></html>';

    return HtmlService.createHtmlOutput(errorHtml)
      .setTitle(ENTRY_APP_TITLE_)
      .addMetaTag('viewport', 'width=device-width, initial-scale=1.0')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
  }
}

/**
 * Menyertakan konten file HTML partial wajib ke dalam template HTML Service.
 * Memvalidasi nama file secara ketat untuk mencegah path traversal atau input tidak sah.
 *
 * @param {string} filename Nama file HTML tanpa ekstensi (misal: 'Styles_Theme').
 * @return {string} Konten mentah file HTML.
 */
function include(filename) {
  if (typeof filename !== 'string' || !ENTRY_FILENAME_PATTERN_.test(filename)) {
    throw new Error('Nama file include tidak valid.');
  }
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/**
 * Menyertakan konten file HTML partial opsional.
 * Nama file tetap divalidasi ketat; jika file partial belum tersedia di proyek GAS
 * (misal sebelum Modul 1.3 atau Fase 4 terpasang), fungsi mengembalikan string kosong.
 *
 * @param {string} filename Nama file HTML tanpa ekstensi.
 * @return {string} Konten file HTML atau string kosong bila file belum tersedia.
 */
function includeOptional(filename) {
  if (typeof filename !== 'string' || !ENTRY_FILENAME_PATTERN_.test(filename)) {
    throw new Error('Nama file includeOptional tidak valid.');
  }
  try {
    return HtmlService.createHtmlOutputFromFile(filename).getContent();
  } catch (err) {
    return '';
  }
}

/**
 * Pintu masuk publik tunggal untuk seluruh panggilan RPC frontend melalui google.script.run.
 * Mendelegasikan pemrosesan ke dispatchApiRequest() (App_Router.gs pada Modul 1.3).
 *
 * @param {Object} requestEnvelope Amplop permintaan sesuai docs/API_CONTRACT.md.
 * @return {Object} Amplop respons terstandarisasi sesuai docs/API_CONTRACT.md.
 */
function apiRequest(requestEnvelope) {
  if (typeof dispatchApiRequest === 'function') {
    return dispatchApiRequest(requestEnvelope);
  }
  return {
    success: false,
    message: 'API Router belum tersedia (Modul 1.3 belum terpasang)',
    data: null,
    errors: [
      {
        field: null,
        code: 'INTERNAL_ERROR',
        message: 'dispatchApiRequest is not defined'
      }
    ],
    meta: null,
    requestId: generateEntryRequestId_(),
    timestamp: formatWibTimestamp_()
  };
}

/**
 * Endpoint diagnostik ringan untuk memeriksa kesiapan entry point aplikasi.
 *
 * @return {Object} Amplop respons terstandarisasi sesuai docs/API_CONTRACT.md.
 */
function healthCheck() {
  return {
    success: true,
    message: 'Entry point Dashboard Mukesra BRIN aktif',
    data: {
      service: ENTRY_APP_TITLE_,
      version: ENTRY_APP_VERSION_,
      module: '1.2-entry-point',
      runtime: 'V8',
      routerReady: typeof dispatchApiRequest === 'function'
    },
    errors: [],
    meta: null,
    requestId: generateEntryRequestId_(),
    timestamp: formatWibTimestamp_()
  };
}

/**
 * Menghasilkan identifier permintaan unik berformat REQ-YYYYMMDD-XXXXXXXX.
 *
 * @return {string} Request ID unik.
 */
function generateEntryRequestId_() {
  var now = new Date();
  var datePart = Utilities.formatDate(now, ENTRY_TIMEZONE_, 'yyyyMMdd');
  var randomPart = Utilities.getUuid().replace(/-/g, '').substring(0, 8).toUpperCase();
  return 'REQ-' + datePart + '-' + randomPart;
}

/**
 * Menghasilkan timestamp ISO-8601 zona waktu WIB (+07:00).
 *
 * @return {string} Timestamp berformat YYYY-MM-DDTHH:mm:ss+07:00.
 */
function formatWibTimestamp_() {
  return Utilities.formatDate(new Date(), ENTRY_TIMEZONE_, "yyyy-MM-dd'T'HH:mm:ss'+07:00'");
}

/**
 * Simple trigger ringan untuk menyinkronkan data_version saat ada edit manual
 * pada sheet data inti di Google Spreadsheet (di luar Web App).
 * Tidak mengakses layanan global GAS langsung dari Code.gs (tetap terisolasi).
 *
 * @param {Object=} e Objek event onEdit dari Google Sheets.
 * @return {?Object}
 */
function onEdit(e) {
  if (typeof handleSpreadsheetManualEditSync === 'function') {
    return handleSpreadsheetManualEditSync(e);
  }
  return null;
}

/**
 * Melakukan HTML escaping dasar untuk mencegah injeksi HTML/XSS pada respons error.
 *
 * @param {*} value Nilai yang akan di-escape.
 * @return {string} String aman untuk disisipkan ke HTML.
 */
function escapeHtml_(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
