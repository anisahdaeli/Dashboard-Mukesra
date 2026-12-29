/**
 * @fileoverview Validasi tipe/ukuran file unggahan, sanitasi nama file, dan validasi URL dokumen.
 *
 * Fase 7 — Verification & Document Management · Modul 7.3 (Upload & Penyimpanan Dokumen)
 * Prinsip: Zero akses langsung ke SpreadsheetApp, DriveApp, CacheService, atau LockService.
 */

/**
 * Membersihkan nama file dari karakter traversal path dan simbol tidak aman.
 * @param {*} rawName
 * @return {string}
 */
function sanitizeDocumentFilename_(rawName) {
  var name = String(rawName || '').trim().replace(/^.*[\\\/]/, '');
  name = name.replace(/[^A-Za-z0-9._\-\s]/g, '_').replace(/\s+/g, '_').replace(/_+/g, '_');
  if (!name || name === '.' || name === '..') {
    return 'dokumen.pdf';
  }
  if (name.length > 140) {
    var extMatch = name.match(/(\.[A-Za-z0-9]+)$/);
    var ext = extMatch ? extMatch[1] : '';
    name = name.substring(0, 140 - ext.length) + ext;
  }
  return name;
}

/**
 * Memvalidasi dan men-decode payload upload base64 (PDF/JPG/JPEG/PNG, maks 10 MB / MAX_UPLOAD_MB).
 * @param {Object} payload { filename, mimeType, base64Content }
 * @return {{filename: string, mimeType: string, bytes: Array<number>, fileSizeBytes: number, ext: string}}
 */
function validateAndDecodeDocumentUpload_(payload) {
  var p = payload || {};
  var rawName = String(p.filename || p.originalFilename || '').trim();
  var cleanName = sanitizeDocumentFilename_(rawName);
  var mimeType = String(p.mimeType || p.mime_type || '').trim().toLowerCase();
  var rawB64 = String(p.base64Content || p.base64_content || '').trim();

  if (!rawB64) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Isi file unggahan (base64Content) wajib diisi.', 'base64Content');
  }
  var commaIdx = rawB64.indexOf(',');
  if (rawB64.indexOf('data:') === 0 && commaIdx !== -1) {
    rawB64 = rawB64.substring(commaIdx + 1);
  }
  rawB64 = rawB64.replace(/\s+/g, '');

  var maxMb = 10;
  try {
    var cfg = getAppConfig();
    if (cfg && typeof cfg.maxUploadMb === 'number' && cfg.maxUploadMb > 0) {
      maxMb = Math.min(cfg.maxUploadMb, APP_DOCUMENT_RULES.MAX_SIZE_MB);
    }
  } catch (e) {}
  var maxBytes = maxMb * 1024 * 1024;

  // Cek awal ukuran perkiraan sebelum decode penuh agar hemat memori GAS.
  var approxSize = Math.floor(rawB64.length * 3 / 4);
  if (approxSize <= 0) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'File unggahan kosong.', 'base64Content');
  }
  if (approxSize > maxBytes + 16) {
    throw createApiException(
      API_ERROR_CODES.FILE_SIZE_EXCEEDED,
      'Ukuran file melebihi batas maksimum ' + maxMb + ' MB.',
      'fileSizeBytes'
    );
  }

  var bytes;
  try {
    bytes = Utilities.base64Decode(rawB64);
  } catch (err) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Encoding base64 file tidak valid.', 'base64Content');
  }

  var actualBytes = bytes ? bytes.length : 0;
  var metaCheck = validateUploadFileMeta({
    filename: cleanName,
    mimeType: mimeType,
    fileSizeBytes: actualBytes,
    maxUploadBytes: maxBytes
  });
  if (!metaCheck.valid) {
    var errItem = metaCheck.errors[0] || {};
    throw createApiException(metaCheck.errorCode || API_ERROR_CODES.VALIDATION_ERROR, errItem.message || 'Metadata file tidak valid.', errItem.field || 'file');
  }

  var extMatch = cleanName.match(/\.([A-Za-z0-9]+)$/);
  return {
    filename: cleanName,
    mimeType: mimeType,
    bytes: bytes,
    fileSizeBytes: actualBytes,
    ext: extMatch ? extMatch[1].toLowerCase() : ''
  };
}

/**
 * Memvalidasi URL tautan dokumen (LINK) agar aman (hanya http:// atau https://).
 * @param {*} rawUrl
 * @return {string}
 */
function validateExternalDocumentLink_(rawUrl) {
  var s = String(rawUrl || '').trim();
  if (!s) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'URL tautan dokumen wajib diisi.', 'url');
  }
  if (/^(javascript|data|vbscript|file):/i.test(s)) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Skema URL tidak aman ditolak. Gunakan tautan http:// atau https://.',
      'url'
    );
  }
  var res = validateSafeHttpUrl(s, true, 'url');
  if (!res.valid) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Format URL tautan tidak valid. Gunakan http:// atau https://.', 'url');
  }
  return s;
}
