/**
 * @fileoverview Repositori penyimpanan file privat Google Drive dan metadata DOCUMENT_RECORDS
 * dengan soft-archive (penggantian dokumen tidak menghapus jejak versi lama).
 *
 * Fase 7 — Verification & Document Management · Modul 7.3 (Upload & Penyimpanan Dokumen)
 * Catatan arsitektur: satu-satunya file selain Document_Permission.gs yang memanggil DriveApp.
 */

/**
 * Membuka folder root Google Drive dari ScriptProperties DRIVE_ROOT_FOLDER_ID.
 * @return {Object} Folder root Drive.
 */
function getDriveRootFolder_() {
  var folderId = '';
  try {
    var cfg = getAppConfig();
    folderId = String((cfg && cfg.driveRootFolderId) || '').trim();
  } catch (e) {
    folderId = '';
  }
  if (!folderId) {
    throw createApiException(
      API_ERROR_CODES.INTERNAL_ERROR,
      'DRIVE_ROOT_FOLDER_ID belum dikonfigurasi pada ScriptProperties.',
      APP_PROPERTY_KEYS.DRIVE_ROOT_FOLDER_ID
    );
  }
  if (typeof DriveApp === 'undefined' || !DriveApp || typeof DriveApp.getFolderById !== 'function') {
    throw createApiException(API_ERROR_CODES.INTERNAL_ERROR, 'Layanan DriveApp tidak tersedia pada runtime saat ini.', null);
  }
  try {
    return DriveApp.getFolderById(folderId);
  } catch (err) {
    throw createApiException(
      API_ERROR_CODES.INTERNAL_ERROR,
      'Gagal membuka folder penyimpanan Google Drive. Periksa izin dan konfigurasi DRIVE_ROOT_FOLDER_ID.',
      APP_PROPERTY_KEYS.DRIVE_ROOT_FOLDER_ID
    );
  }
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
  for (var i = 0; i < list.length; i++) {
    var seg = String(list[i] || '').trim().replace(/[\\\/]+/g, '_');
    if (!seg) continue;
    var iter = current.getFoldersByName(seg);
    if (iter && typeof iter.hasNext === 'function' && iter.hasNext()) {
      current = iter.next();
    } else {
      current = current.createFolder(seg);
      enforcePrivateDriveFilePermission_(current);
    }
  }
  return current;
}

/**
 * Mengunggah byte dokumen ke subfolder privat Google Drive.
 * @return {{driveFileId: string, documentUrl: string, folderPath: string}}
 */
function uploadBlobToPrivateDrive_(decodedBytes, mimeType, storedFilename, folderSegments) {
  var root = getDriveRootFolder_();
  var targetFolder = ensurePrivateSubfolderPath_(root, folderSegments);
  var blob = Utilities.newBlob(decodedBytes, mimeType, storedFilename);
  var file = targetFolder.createFile(blob);
  enforcePrivateDriveFilePermission_(file);
  return {
    driveFileId: String(file.getId ? file.getId() : ''),
    documentUrl: String(file.getUrl ? file.getUrl() : ''),
    folderPath: (folderSegments || []).join('/')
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
