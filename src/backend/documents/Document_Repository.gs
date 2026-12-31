/**
 * @fileoverview Repositori penyimpanan file privat Google Drive dan metadata DOCUMENT_RECORDS
 * dengan soft-archive (penggantian dokumen tidak menghapus jejak versi lama).
 *
 * Fase 7 — Verification & Document Management · Modul 7.3 (Upload & Penyimpanan Dokumen)
 * Catatan arsitektur: satu-satunya file selain Document_Permission.gs yang memanggil DriveApp.
 */

/**
 * Menormalkan nilai DRIVE_ROOT_FOLDER_ID (menerima ID mentah atau URL folder Google Drive penuh).
 * @param {string} rawInput
 * @return {string} ID folder bersih, atau string kosong bila format tidak valid.
 */
function extractDriveFolderId_(rawInput) {
  var val = String(rawInput || '').trim();
  if (!val) return '';
  if ((val.charAt(0) === '"' && val.charAt(val.length - 1) === '"')
    || (val.charAt(0) === "'" && val.charAt(val.length - 1) === "'")) {
    val = val.substring(1, val.length - 1).trim();
  }
  var folderMatch = val.match(/\/folders\/([A-Za-z0-9_-]+)/i);
  if (folderMatch && folderMatch[1]) {
    val = folderMatch[1];
  } else {
    var idParamMatch = val.match(/[?&]id=([A-Za-z0-9_-]+)/i);
    if (idParamMatch && idParamMatch[1]) {
      val = idParamMatch[1];
    }
  }
  if (!/^[A-Za-z0-9_-]{10,120}$/.test(val)) {
    return '';
  }
  return val;
}

/**
 * Membersihkan pesan error mentah Google Drive dari potensi Drive ID panjang, URL, email, atau NIP.
 * @param {*} rawMsg
 * @return {string}
 */
function sanitizeDriveErrMessage_(rawMsg) {
  var s = String(rawMsg === undefined || rawMsg === null ? '' : rawMsg).trim();
  if (!s) return '';
  s = s.replace(/https?:\/\/\S+/gi, '[url]');
  s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]');
  s = s.replace(/\b\d{18}\b/g, '[nip]');
  s = s.replace(/\b[A-Za-z0-9_-]{18,}\b/g, '[id]');
  s = s.replace(/\s+/g, ' ').trim();
  return s.substring(0, 160);
}

/**
 * Mengklasifikasikan error Google Drive menjadi pesan diagnostik spesifik tanpa membocorkan ID/PII.
 * @param {*} err
 * @param {string} stageLabel
 * @return {Error}
 */
function classifyDriveAccessError_(err, stageLabel) {
  var stage = String(stageLabel || 'akses penyimpanan Google Drive');
  var rawMsg = String((err && err.message) ? err.message : (err || '')).trim();
  var lower = rawMsg.toLowerCase();
  var safeDetail = sanitizeDriveErrMessage_(rawMsg);

  if (typeof console !== 'undefined' && console.warn) {
    console.warn('[DRIVE_ERR]', stage, safeDetail || '(tanpa detail)');
  }

  var message;
  if (/(specified permissions are not sufficient|you do not have permission to call|authorization is required|insufficient authentication scopes|oauth)/.test(lower)) {
    message = 'Scope Google Drive belum diotorisasi pada proyek Apps Script DEV. Jalankan testDriveRootFolderDev() di editor Apps Script lalu setujui izin Drive. (Tahap: ' + stage + ')';
  } else if (/(not found|no item with the given id|cannot find|does not exist|invalid argument|in trash|trashed)/.test(lower)) {
    message = 'Folder Google Drive tidak ditemukan atau tidak valid. Periksa DRIVE_ROOT_FOLDER_ID pada ScriptProperties. (Tahap: ' + stage + ')';
  } else if (/(access denied|permission denied|insufficient permission|forbidden|cannot edit|read-only|view only|not allowed|you need permission)/.test(lower)) {
    message = 'Akun eksekutor Web App tidak memiliki izin akses Editor ke folder Google Drive (tetap gunakan akses Restricted dan bagikan sebagai Editor ke akun eksekutor). (Tahap: ' + stage + ')';
  } else {
    message = 'Gagal mengakses Google Drive pada tahap ' + stage + '. Periksa konfigurasi DRIVE_ROOT_FOLDER_ID, izin Editor akun eksekutor, dan otorisasi Drive.';
  }

  if (safeDetail) {
    message += ' [Detail: ' + safeDetail + ']';
  }

  return createApiException(
    API_ERROR_CODES.INTERNAL_ERROR,
    message,
    APP_PROPERTY_KEYS.DRIVE_ROOT_FOLDER_ID
  );
}

/**
 * Membuka folder root Google Drive dari ScriptProperties DRIVE_ROOT_FOLDER_ID.
 * @return {Object} Folder root Drive.
 */
function getDriveRootFolder_() {
  var rawFolderId = '';
  try {
    var cfg = getAppConfig();
    rawFolderId = String((cfg && cfg.driveRootFolderId) || '').trim();
  } catch (e) {
    rawFolderId = '';
  }
  if (!rawFolderId) {
    throw createApiException(
      API_ERROR_CODES.INTERNAL_ERROR,
      'DRIVE_ROOT_FOLDER_ID belum dikonfigurasi pada ScriptProperties.',
      APP_PROPERTY_KEYS.DRIVE_ROOT_FOLDER_ID
    );
  }
  var folderId = extractDriveFolderId_(rawFolderId);
  if (!folderId) {
    throw createApiException(
      API_ERROR_CODES.INTERNAL_ERROR,
      'Format DRIVE_ROOT_FOLDER_ID tidak valid. Masukkan ID folder atau URL folder Google Drive yang benar.',
      APP_PROPERTY_KEYS.DRIVE_ROOT_FOLDER_ID
    );
  }
  if (typeof DriveApp === 'undefined' || !DriveApp || typeof DriveApp.getFolderById !== 'function') {
    throw createApiException(API_ERROR_CODES.INTERNAL_ERROR, 'Layanan DriveApp tidak tersedia pada runtime saat ini.', null);
  }
  try {
    return DriveApp.getFolderById(folderId);
  } catch (err) {
    throw classifyDriveAccessError_(err, 'membuka folder root DRIVE_ROOT_FOLDER_ID');
  }
}

/**
 * Helper diagnostik DEV 1-klik untuk memverifikasi otorisasi scope baca & tulis Google Drive
 * (membuat subfolder uji sementara lalu memindahkannya ke sampah) tanpa membocorkan ID/PII.
 * @return {{ok: boolean, folderName: string, writeVerified: boolean, env: string}}
 */
function testDriveRootFolderDev() {
  var env = 'DEV';
  try {
    var cfg = getAppConfig();
    env = String((cfg && cfg.env) || 'DEV').toUpperCase();
  } catch (e) {
    env = 'DEV';
  }
  var root = getDriveRootFolder_();
  var folderName = '';
  try {
    folderName = String(root && typeof root.getName === 'function' ? root.getName() : '');
  } catch (err) {
    throw classifyDriveAccessError_(err, 'membaca nama folder root DRIVE_ROOT_FOLDER_ID');
  }

  var probeName = '_DAMUS_DRIVE_PROBE_' + Date.now();
  var probeFolder = null;
  var writeVerified = false;
  try {
    if (root && typeof root.createFolder === 'function') {
      probeFolder = root.createFolder(probeName);
      enforcePrivateDriveFilePermission_(probeFolder);
      writeVerified = true;
    }
  } catch (errWrite) {
    throw classifyDriveAccessError_(errWrite, 'uji buat subfolder sementara di folder root');
  } finally {
    if (probeFolder && typeof probeFolder.setTrashed === 'function') {
      try {
        probeFolder.setTrashed(true);
      } catch (errTrash) {
        if (typeof console !== 'undefined' && console.warn) {
          console.warn('[DRIVE_PROBE] Gagal membersihkan folder probe sementara:', sanitizeDriveErrMessage_(errTrash && errTrash.message));
        }
      }
    }
  }

  return {
    ok: true,
    folderName: folderName,
    writeVerified: writeVerified,
    env: env
  };
}

/**
 * Membuat/mengambil hirarki subfolder terstruktur {Jenis_Layanan}/{Tim}/{Tahun}/{NIP} secara privat.
 * @param {Object} rootFolder
 * @param {Array<string>} segments
 * @return {Object}
 */
function ensurePrivateSubfolderPath_(rootFolder, segments) {
  var current = rootFolder;
  var list = Array.isArray(segments) ? segments : [];
  var traversed = [];
  for (var i = 0; i < list.length; i++) {
    var seg = String(list[i] || '').trim().replace(/[\\\/]+/g, '_');
    if (!seg) continue;
    traversed.push(seg);
    var pathLabel = traversed.join('/');
    try {
      var iter = current.getFoldersByName(seg);
      if (iter && typeof iter.hasNext === 'function' && iter.hasNext()) {
        current = iter.next();
      } else {
        current = current.createFolder(seg);
        enforcePrivateDriveFilePermission_(current);
      }
    } catch (err) {
      throw classifyDriveAccessError_(err, 'membuat/membuka subfolder ' + pathLabel);
    }
  }
  return current;
}

/**
 * Mengunggah byte dokumen ke subfolder privat Google Drive.
 * @return {{driveFileId: string, documentUrl: string, folderPath: string}}
 */
function uploadBlobToPrivateDrive_(decodedBytes, mimeType, storedFilename, folderSegments) {
  var segs = Array.isArray(folderSegments) ? folderSegments : [];
  var folderPathLabel = segs.join('/') || 'ROOT';
  var root = getDriveRootFolder_();
  var targetFolder = ensurePrivateSubfolderPath_(root, segs);
  var blob = Utilities.newBlob(decodedBytes, mimeType, storedFilename);
  var file;
  try {
    file = targetFolder.createFile(blob);
  } catch (err) {
    throw classifyDriveAccessError_(err, 'mengunggah berkas ke ' + folderPathLabel);
  }
  try {
    enforcePrivateDriveFilePermission_(file);
  } catch (errPerm) {
    throw classifyDriveAccessError_(errPerm, 'mengatur izin privat berkas pada ' + folderPathLabel);
  }
  return {
    driveFileId: String(file.getId ? file.getId() : ''),
    documentUrl: String(file.getUrl ? file.getUrl() : ''),
    folderPath: segs.join('/')
  };
}

/**
 * Menyimpan baris DOCUMENT_RECORDS baru dan men-soft-archive dokumen aktif sebelumnya (tanpa hapus permanen).
 * @return {{newDocument: Object, archivedDocumentId: ?string}}
 */
function insertDocumentRecordAndArchivePrevious_(docData, previousDocId, actorUsername, ts) {
  var existingDocs = dbFindByField(APP_SHEET_NAMES.DOCUMENT_RECORDS, 'record_id', docData.record_id, { useCache: false });
  var maxVer = 0;
  var toArchive = [];
  for (var i = 0; i < existingDocs.length; i++) {
    var d = existingDocs[i];
    var sameScope = String(d.team_code || '').toUpperCase() === String(docData.team_code || '').toUpperCase()
      && String(d.document_type_code || '').toUpperCase() === String(docData.document_type_code || '').toUpperCase();
    if (sameScope) {
      var v = Number(d.doc_version) || 1;
      if (v > maxVer) maxVer = v;
      if (d.is_current === true) toArchive.push(d);
    } else if (previousDocId && String(d.document_id) === String(previousDocId) && d.is_current === true) {
      toArchive.push(d);
    }
  }

  var docId = (typeof generateDbEntityId === 'function')
    ? generateDbEntityId('DOCUMENT', { date: new Date() })
    : ('DOC-' + Date.now() + '-' + Math.floor(Math.random() * 10000));

  var insertedDoc = dbInsertRow(APP_SHEET_NAMES.DOCUMENT_RECORDS, {
    document_id: docId,
    record_id: docData.record_id,
    verification_id: docData.verification_id || '',
    period_id: docData.period_id || '',
    process_type: docData.process_type || '',
    team_code: docData.team_code || '',
    document_type_code: docData.document_type_code || '',
    storage_type: docData.storage_type,
    drive_file_id: docData.drive_file_id || '',
    document_url: docData.document_url,
    original_filename: docData.original_filename || '',
    stored_filename: docData.stored_filename || '',
    mime_type: docData.mime_type || '',
    file_size_bytes: docData.file_size_bytes || 0,
    doc_version: maxVer + 1,
    is_current: true,
    archived_at: '',
    replaced_by_doc_id: '',
    uploaded_by: actorUsername,
    uploaded_at: ts
  });
  var newDoc = (insertedDoc && insertedDoc.record) ? insertedDoc.record : insertedDoc;

  var archivedId = null;
  for (var a = 0; a < toArchive.length; a++) {
    dbUpdateRow(APP_SHEET_NAMES.DOCUMENT_RECORDS, toArchive[a].document_id, {
      is_current: false,
      archived_at: ts,
      replaced_by_doc_id: docId
    });
    archivedId = toArchive[a].document_id;
  }

  return { newDocument: newDoc, archivedDocumentId: archivedId };
}

/**
 * Mengambil seluruh histori dokumen (aktif + arsip) milik satu record_id.
 */
function listDocumentHistoryForRecord_(recordId, teamCode) {
  var cleanId = String(recordId || '').trim();
  if (!cleanId) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'recordId wajib diisi.', 'recordId');
  }
  var cleanTeam = String(teamCode || '').trim().toUpperCase();
  var rows = dbFindByField(APP_SHEET_NAMES.DOCUMENT_RECORDS, 'record_id', cleanId, { useCache: false });
  if (cleanTeam) {
    rows = rows.filter(function (r) { return String(r.team_code || '').toUpperCase() === cleanTeam; });
  }
  rows.sort(function (a, b) {
    var dv = (Number(b.doc_version) || 1) - (Number(a.doc_version) || 1);
    if (dv !== 0) return dv;
    return String(b.uploaded_at || '').localeCompare(String(a.uploaded_at || ''));
  });
  return rows;
}

/**
 * Memindahkan daftar file Google Drive ke Trash (dipakai saat hard-delete nominasi oleh Admin/Super Admin).
 * Aman dijalankan di lingkungan Node mock (bila DriveApp tidak tersedia, mengembalikan skippedRuntime: true).
 *
 * @param {Array<string>} driveFileIds Daftar ID file Google Drive.
 * @return {{trashedCount: number, failedIds: Array<string>, skippedRuntime: boolean}}
 */
function trashPrivateDriveFilesByIds_(driveFileIds) {
  var uniqueIds = [];
  var seen = {};
  var list = Array.isArray(driveFileIds) ? driveFileIds : [];
  for (var i = 0; i < list.length; i++) {
    var fid = String(list[i] || '').trim();
    if (!fid || seen[fid]) continue;
    seen[fid] = true;
    uniqueIds.push(fid);
  }
  if (uniqueIds.length === 0) {
    return { trashedCount: 0, failedIds: [], skippedRuntime: false };
  }
  if (typeof DriveApp === 'undefined' || !DriveApp || typeof DriveApp.getFileById !== 'function') {
    return { trashedCount: 0, failedIds: [], skippedRuntime: true };
  }

  var trashedCount = 0;
  var failedIds = [];
  for (var j = 0; j < uniqueIds.length; j++) {
    var id = uniqueIds[j];
    try {
      var file = DriveApp.getFileById(id);
      if (file && typeof file.setTrashed === 'function') {
        file.setTrashed(true);
        trashedCount += 1;
      } else {
        failedIds.push(id);
      }
    } catch (err) {
      failedIds.push(id);
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[DRIVE_TRASH_ERR] Gagal memindahkan berkas ke Trash:', sanitizeDriveErrMessage_(err && err.message));
      }
    }
  }
  return { trashedCount: trashedCount, failedIds: failedIds, skippedRuntime: false };
}
