/**
 * @fileoverview Layanan Master Pensiun serta helper bersama proses administrasi
 * (anti-duplikasi, pembuatan 6 baris VERIFICATION_RECORDS awal, & join verifikasi).
 *
 * Fase 5 — Master Data Management · Modul 5.2 (Master Pensiun)
 * Pemilik: Agent 06 — Master Data Engineer
 *
 * Prinsip arsitektur & integritas data:
 * - Seluruh akses melalui DB_Repository.gs & DB_Lock.gs.
 * - Tidak pernah mengubah MASTER_PEGAWAI saat membuat/memperbarui MASTER_PENSIUN.
 * - period_id diturunkan otomatis dari Bulan TMT Pensiun (OPEN-04 & OPEN-05).
 */

/** @const {Object<string, string>} */
var MASTER_TEAM_DEFAULT_DOC_TYPE_ = Object.freeze({
  BMNP: 'DOC_BMN',
  INSPEKTORAT: 'DOC_TEMUAN',
  BPK: 'DOC_TGR',
  PUSDATIN: 'DOC_LAPTOP',
  BKPUK: 'DOC_KENDARAAN',
  BAGIAN_GAJI: 'DOC_SKPP'
});

/**
 * Mendaftarkan route Master Pensiun ke API Gateway (idempoten).
 */
function registerMasterPensiunRoutes() {
  registerApiRoute('getPensiunList', {
    requiresAuth: true,
    resource: 'MASTER_PENSIUN',
    permissionAction: 'VIEW',
    override: true,
    description: 'Daftar Master Pensiun ter-join dengan 6 status verifikasi.',
    handler: handleGetPensiunList_
  });

  registerApiRoute('getPensiunDetail', {
    requiresAuth: true,
    resource: 'MASTER_PENSIUN',
    permissionAction: 'VIEW',
    override: true,
    description: 'Detail satu record Pensiun beserta 6 verifikasi dan dokumen.',
    handler: handleGetPensiunDetail_
  });

  registerApiRoute('createPensiun', {
    requiresAuth: true,
    resource: 'MASTER_PENSIUN',
    permissionAction: 'CREATE',
    allowedRoles: ['SUPER_ADMIN', 'ADMIN'],
    skipRecordLockCheck: true,
    override: true,
    description: 'Menambahkan transaksi Pensiun baru & 6 baris VERIFICATION_RECORDS awal.',
    handler: handleCreatePensiun_
  });

  registerApiRoute('updatePensiun', {
    requiresAuth: true,
    resource: 'MASTER_PENSIUN',
    permissionAction: 'UPDATE',
    allowedRoles: ['SUPER_ADMIN', 'ADMIN'],
    override: true,
    description: 'Memperbarui transaksi Pensiun (optimistic locking, guard FINAL/PERIOD_CLOSED).',
    handler: handleUpdatePensiun_
  });

  registerApiRoute('deletePensiun', {
    requiresAuth: true,
    resource: 'MASTER_PENSIUN',
    permissionAction: 'DELETE',
    allowedRoles: ['SUPER_ADMIN', 'ADMIN'],
    override: true,
    description: 'Hapus permanen (hard-delete) nominasi Pensiun terisolasi beserta verifikasi & dokumen terkait.',
    handler: handleDeletePensiun_
  });

  registerApiRoute('getPublicMonitoringDashboard', {
    requiresAuth: false,
    override: true,
    description: 'Ringkasan monitoring publik non-sensitif (Pensiun, Mutasi, KP) tanpa NIP, No. HP, No. SK, atau dokumen pribadi.',
    handler: handleGetPublicMonitoringDashboard_
  });
}

/**
 * Mencegah duplikasi kombinasi (period_id, process_type, nip) untuk record non-VOID.
 *
 * @param {string} sheetName Sheet proses target.
 * @param {string} periodId Period ID PRD-YYYY-MM.
 * @param {string} processType PENSIUN | MUTASI | KP.
 * @param {string} nip NIP 18 digit.
 * @param {string=} excludeRecordId Record ID yang dikecualikan saat update.
 */
function assertNoDuplicateNipInPeriod_(sheetName, periodId, processType, nip, excludeRecordId) {
  var rows = dbFindByField(sheetName, 'nip', nip, { useCache: false });
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (String(r.record_status || '').toUpperCase() === APP_RECORD_STATUS.VOID) {
      continue;
    }
    if (excludeRecordId && r.record_id === excludeRecordId) {
      continue;
    }
    if (String(r.period_id || '') === String(periodId || '')
      && String(r.process_type || processType).toUpperCase() === String(processType).toUpperCase()) {
      throw createApiException(
        API_ERROR_CODES.DUPLICATE_NIP_PROCESS,
        'Duplikasi proses ' + processType + ' untuk NIP ' + nip + ' pada periode ' + periodId + ' (' + r.record_id + ').',
        'nip'
      );
    }
  }
}

/**
 * Menentukan daftar tim verifikator untuk satu proses.
 * Untuk KP (OPEN-02), membaca konfigurasi dinamis KP_REQUIRED_TEAMS bila diisi.
 *
 * @param {string} processType PENSIUN | MUTASI | KP.
 * @return {Array<string>}
 */
function getProcessVerifierTeamCodes_(processType) {
  var allTeams = Object.keys(APP_VERIFIER_TEAMS).map(function (k) { return APP_VERIFIER_TEAMS[k]; });
  if (String(processType || '').toUpperCase() !== APP_PROCESS_TYPES.KP) {
    return allTeams;
  }

  try {
    var cfg = dbFindById(APP_SHEET_NAMES.CONFIG, 'KP_REQUIRED_TEAMS', { useCache: true });
    if (cfg && typeof cfg.config_value === 'string' && cfg.config_value.trim()) {
      var parsed = cfg.config_value.split(',').map(function (s) {
        return s.trim().toUpperCase();
      }).filter(function (s) {
        return allTeams.indexOf(s) !== -1;
      });
      if (parsed.length > 0) {
        return parsed;
      }
    }
  } catch (e) {
    // Fallback ke 6 tim default bila konfigurasi belum diatur.
  }
  return allTeams;
}

/**
 * Membuat baris VERIFICATION_RECORDS awal secara batch (idempoten).
 *
 * @param {Object} record Record proses induk.
 * @param {string} processType PENSIUN | MUTASI | KP.
 * @param {string} actorUsername Pelaku pembuatan.
 * @param {string} timestamp Timestamp ISO WIB.
 * @return {Array<Object>} Baris verifikasi yang terbentuk atau sudah ada.
 */
function ensureInitialVerificationRecordsForProcess_(record, processType, actorUsername, timestamp) {
  var existing = dbFindByField(APP_SHEET_NAMES.VERIFICATION_RECORDS, 'record_id', record.record_id, { useCache: false });
  var existingMap = {};
  for (var e = 0; e < existing.length; e++) {
    existingMap[String(existing[e].team_code || '').toUpperCase()] = existing[e];
  }

  var docTypeByTeam = {};
  try {
    var docTypes = dbGetReferenceTable(APP_SHEET_NAMES.DOCUMENT_TYPES);
    for (var d = 0; d < docTypes.length; d++) {
      var dt = docTypes[d];
      if (dt.team_code && dt.document_type_code && dt.is_required_default !== false) {
        docTypeByTeam[String(dt.team_code).toUpperCase()] = dt.document_type_code;
      }
    }
  } catch (err) {
    // Gunakan peta default bila tabel referensi belum terisi pada mock.
  }

  var teams = getProcessVerifierTeamCodes_(processType);
  var toInsert = [];
  for (var i = 0; i < teams.length; i++) {
    var tc = teams[i];
    if (existingMap[tc]) {
      continue;
    }
    toInsert.push({
      verification_id: buildVerificationId(record.record_id, tc),
      record_id: record.record_id,
      period_id: record.period_id,
      process_type: processType,
      nip: String(record.nip || ''),
      team_code: tc,
      document_type_code: docTypeByTeam[tc] || MASTER_TEAM_DEFAULT_DOC_TYPE_[tc] || 'DOC_BMN',
      is_checked: false,
      fulfillment_method: '',
      active_document_id: '',
      document_url: '',
      needs_revision: false,
      derived_status: APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI,
      verification_notes: '',
      verified_by: '',
      verified_at: '',
      updated_at: timestamp,
      updated_by: actorUsername,
      version: 1
    });
  }

  if (toInsert.length > 0) {
    var inserted = dbInsertRows(APP_SHEET_NAMES.VERIFICATION_RECORDS, toInsert);
    return existing.concat(inserted.records);
  }
  return existing;
}

/**
 * Membuat baris VERIFICATION_RECORDS awal secara batch untuk banyak record proses baru (idempoten).
 * Tidak pernah mengubah atau menghapus baris VERIFICATION_RECORDS yang sudah ada.
 *
 * @param {Array<Object>} records Daftar record proses yang baru disisipkan.
 * @param {string} processType PENSIUN | MUTASI | KP.
 * @param {string} actorUsername Pelaku pembuatan.
 * @param {string} timestamp Timestamp ISO WIB.
 * @return {number} Jumlah baris verifikasi baru yang disisipkan.
 */
function ensureInitialVerificationRecordsBatch_(records, processType, actorUsername, timestamp) {
  if (!Array.isArray(records) || records.length === 0) {
    return 0;
  }

  var existingRows = dbFindAll(APP_SHEET_NAMES.VERIFICATION_RECORDS, { useCache: false });
  var existingKeys = {};
  for (var e = 0; e < existingRows.length; e++) {
    var er = existingRows[e];
    if (er && er.record_id && er.team_code) {
      existingKeys[String(er.record_id) + '|' + String(er.team_code).toUpperCase()] = true;
    }
  }

  var docTypeByTeam = {};
  try {
    var docTypes = dbGetReferenceTable(APP_SHEET_NAMES.DOCUMENT_TYPES);
    for (var d = 0; d < docTypes.length; d++) {
      var dt = docTypes[d];
      if (dt.team_code && dt.document_type_code && dt.is_required_default !== false) {
        docTypeByTeam[String(dt.team_code).toUpperCase()] = dt.document_type_code;
      }
    }
  } catch (err) {
    // Gunakan peta default bila tabel referensi belum terisi pada mock.
  }

  var teams = getProcessVerifierTeamCodes_(processType);
  var toInsert = [];
  for (var r = 0; r < records.length; r++) {
    var rec = records[r];
    if (!rec || !rec.record_id) {
      continue;
    }
    for (var t = 0; t < teams.length; t++) {
      var tc = teams[t];
      var key = String(rec.record_id) + '|' + tc;
      if (existingKeys[key]) {
        continue;
      }
      existingKeys[key] = true;
      toInsert.push({
        verification_id: buildVerificationId(rec.record_id, tc),
        record_id: rec.record_id,
        period_id: rec.period_id,
        process_type: processType,
        nip: String(rec.nip || ''),
        team_code: tc,
        document_type_code: docTypeByTeam[tc] || MASTER_TEAM_DEFAULT_DOC_TYPE_[tc] || 'DOC_BMN',
        is_checked: false,
        fulfillment_method: '',
        active_document_id: '',
        document_url: '',
        needs_revision: false,
        derived_status: APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI,
        verification_notes: '',
        verified_by: '',
        verified_at: '',
        updated_at: timestamp,
        updated_by: actorUsername,
        version: 1
      });
    }
  }

  if (toInsert.length > 0) {
    dbInsertRows(APP_SHEET_NAMES.VERIFICATION_RECORDS, toInsert);
  }
  return toInsert.length;
}

/**
 * Memeriksa apakah daftar record proses sudah memiliki aktivitas verifikasi atau dokumen
 * sehingga aman/tidak aman untuk di-rollback oleh fitur Hapus Import Log.
 *
 * @param {Array<string>} recordIds Daftar record_id proses.
 * @return {{hasActivity: boolean, verifiedRecordIds: Array<string>, documentedRecordIds: Array<string>}}
 */
function hasVerifiedOrDocumentActivityForRecords_(recordIds) {
  var idSet = {};
  if (Array.isArray(recordIds)) {
    for (var i = 0; i < recordIds.length; i++) {
      var rid = String(recordIds[i] || '').trim();
      if (rid) idSet[rid] = true;
    }
  }
  if (Object.keys(idSet).length === 0) {
    return { hasActivity: false, verifiedRecordIds: [], documentedRecordIds: [] };
  }

  var verifiedMap = {};
  var verRows = dbFindAll(APP_SHEET_NAMES.VERIFICATION_RECORDS, { useCache: false });
  for (var v = 0; v < verRows.length; v++) {
    var vr = verRows[v];
    if (!vr || !idSet[String(vr.record_id || '')]) continue;
    var touched = vr.is_checked === true
      || Boolean(String(vr.active_document_id || '').trim())
      || Boolean(String(vr.document_url || '').trim())
      || Boolean(String(vr.verified_by || '').trim())
      || vr.needs_revision === true;
    if (touched) {
      verifiedMap[String(vr.record_id)] = true;
    }
  }

  var docMap = {};
  var docRows = dbFindAll(APP_SHEET_NAMES.DOCUMENT_RECORDS, { useCache: false });
  for (var d = 0; d < docRows.length; d++) {
    var dr = docRows[d];
    if (!dr || !idSet[String(dr.record_id || '')]) continue;
    docMap[String(dr.record_id)] = true;
  }

  var verifiedRecordIds = Object.keys(verifiedMap);
  var documentedRecordIds = Object.keys(docMap);
  return {
    hasActivity: verifiedRecordIds.length > 0 || documentedRecordIds.length > 0,
    verifiedRecordIds: verifiedRecordIds,
    documentedRecordIds: documentedRecordIds
  };
}

/**
 * Menghapus baris VERIFICATION_RECORDS awal yang masih kosong/belum disentuh
 * untuk daftar record_id yang di-rollback oleh fitur Hapus Import Log.
 *
 * @param {Array<string>} recordIds Daftar record_id proses yang di-rollback.
 * @return {number} Jumlah baris VERIFICATION_RECORDS awal yang dihapus.
 */
function removeUnverifiedInitialVerificationsForRecordsBatch_(recordIds) {
  var idSet = {};
  if (Array.isArray(recordIds)) {
    for (var i = 0; i < recordIds.length; i++) {
      var rid = String(recordIds[i] || '').trim();
      if (rid) idSet[rid] = true;
    }
  }
  if (Object.keys(idSet).length === 0) {
    return 0;
  }

  var verRows = dbFindAll(APP_SHEET_NAMES.VERIFICATION_RECORDS, { useCache: false });
  var idsToRemove = [];
  for (var v = 0; v < verRows.length; v++) {
    var vr = verRows[v];
    if (!vr || !idSet[String(vr.record_id || '')]) continue;
    var untouched = vr.is_checked !== true
      && !String(vr.active_document_id || '').trim()
      && !String(vr.document_url || '').trim()
      && !String(vr.verified_by || '').trim()
      && vr.needs_revision !== true;
    if (untouched && vr.verification_id) {
      idsToRemove.push(String(vr.verification_id));
    }
  }

  if (idsToRemove.length === 0) {
    return 0;
  }
  var res = dbHardDeleteRowsByIds(APP_SHEET_NAMES.VERIFICATION_RECORDS, idsToRemove);
  return res.deletedCount || 0;
}

/**
 * Menyinkronkan kolom period_id pada VERIFICATION_RECORDS dan DOCUMENT_RECORDS milik satu record_id
 * saat tanggal TMT (dan period_id) pada record induk diubah.
 *
 * @param {string} recordId Primary key record proses.
 * @param {string} newPeriodId Period ID baru (PRD-YYYY-MM).
 * @param {string} actorUsername Pelaku perubahan.
 * @param {string} timestamp Timestamp ISO WIB.
 * @return {{verificationUpdates: Array<Object>, documentUpdates: Array<Object>, verificationCount: number, documentCount: number}}
 */
function syncProcessRecordPeriodId_(recordId, newPeriodId, actorUsername, timestamp) {
  var cleanId = String(recordId || '').trim();
  var nextPid = String(newPeriodId || '').trim();
  if (!cleanId || !nextPid) {
    return { verificationUpdates: [], documentUpdates: [], verificationCount: 0, documentCount: 0 };
  }

  var verificationUpdates = [];
  var verRows = dbFindByField(APP_SHEET_NAMES.VERIFICATION_RECORDS, 'record_id', cleanId, { useCache: false });
  for (var v = 0; v < verRows.length; v++) {
    var vr = verRows[v];
    if (!vr || !vr.verification_id) continue;
    var oldVerPid = String(vr.period_id || '');
    if (oldVerPid === nextPid) continue;
    dbUpdateRow(APP_SHEET_NAMES.VERIFICATION_RECORDS, vr.verification_id, {
      period_id: nextPid,
      updated_at: timestamp,
      updated_by: actorUsername
    });
    verificationUpdates.push({ id: String(vr.verification_id), oldPeriodId: oldVerPid, newPeriodId: nextPid });
  }

  var documentUpdates = [];
  var docRows = dbFindByField(APP_SHEET_NAMES.DOCUMENT_RECORDS, 'record_id', cleanId, { useCache: false });
  for (var d = 0; d < docRows.length; d++) {
    var dr = docRows[d];
    if (!dr || !dr.document_id) continue;
    var oldDocPid = String(dr.period_id || '');
    if (oldDocPid === nextPid) continue;
    dbUpdateRow(APP_SHEET_NAMES.DOCUMENT_RECORDS, dr.document_id, {
      period_id: nextPid
    });
    documentUpdates.push({ id: String(dr.document_id), oldPeriodId: oldDocPid, newPeriodId: nextPid });
  }

  return {
    verificationUpdates: verificationUpdates,
    documentUpdates: documentUpdates,
    verificationCount: verificationUpdates.length,
    documentCount: documentUpdates.length
  };
}

/**
 * Mengembalikan period_id lama pada VERIFICATION_RECORDS & DOCUMENT_RECORDS dari snapshot rollback import.
 *
 * @param {Array<Object>} periodSyncSnapshots Daftar snapshot dari _IMPORT_ROLLBACK_LOG.
 * @return {number} Total baris yang dipulihkan.
 */
function restoreProcessRecordPeriodIdSnapshots_(periodSyncSnapshots) {
  var list = Array.isArray(periodSyncSnapshots) ? periodSyncSnapshots : [];
  var restored = 0;
  for (var pss = 0; pss < list.length; pss++) {
    var pSnap = list[pss] || {};
    var vUpds = Array.isArray(pSnap.verificationUpdates) ? pSnap.verificationUpdates : [];
    for (var vu = 0; vu < vUpds.length; vu++) {
      if (vUpds[vu] && vUpds[vu].id && vUpds[vu].oldPeriodId) {
        try {
          dbUpdateRow(APP_SHEET_NAMES.VERIFICATION_RECORDS, vUpds[vu].id, { period_id: vUpds[vu].oldPeriodId });
          restored += 1;
        } catch (eV) {}
      }
    }
    var dUpds = Array.isArray(pSnap.documentUpdates) ? pSnap.documentUpdates : [];
    for (var du = 0; du < dUpds.length; du++) {
      if (dUpds[du] && dUpds[du].id && dUpds[du].oldPeriodId) {
        try {
          dbUpdateRow(APP_SHEET_NAMES.DOCUMENT_RECORDS, dUpds[du].id, { period_id: dUpds[du].oldPeriodId });
          restored += 1;
        } catch (eD) {}
      }
    }
  }
  return restored;
}

/**
 * Helper bersama hard-delete penuh dan terisolasi untuk nominasi Master Pensiun, Mutasi, atau KP.
 * - Khusus ADMIN & SUPER_ADMIN (ditegakkan RBAC_Guard & handler).
 * - Menolak record FINAL atau periode terkunci.
 * - Menghapus baris target + seluruh VERIFICATION_RECORDS + DOCUMENT_RECORDS + Trash file Drive.
 * - Tidak pernah memengaruhi MASTER_PEGAWAI maupun layanan lain.
 * - Menyimpan snapshot ringkas ke AUDIT_LOG, meng-invalidate cache & menaikkan data_version.
 *
 * @param {string} sheetName Sheet target proses.
 * @param {string} processType PENSIUN | MUTASI | KP.
 * @param {string} tmtFieldName Nama kolom TMT utama.
 * @param {Object} context Konteks request API.
 * @return {Object} API success response.
 */
function deleteProcessRecordHardCommon_(sheetName, processType, tmtFieldName, context) {
  var payload = (context && context.payload) || {};
  var recordId = sanitizeOptionalString_(readPayloadField_(payload, 'recordId', 'record_id'), 50);
  if (!recordId) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'recordId wajib diisi.', 'recordId');
  }
  var reason = sanitizeOptionalString_(readPayloadField_(payload, 'reason', 'reason'), 500);
  if (!reason || reason.length < 5) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Alasan penghapusan nominasi wajib diisi minimal 5 karakter.',
      'reason'
    );
  }

  var existing = dbFindById(sheetName, recordId, { useCache: false });
  if (!existing) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Data ' + processType + ' tidak ditemukan: ' + recordId,
      'recordId'
    );
  }
  assertMutablePeriodAndRecord(context.session, { recordId: recordId, processType: processType });

  var actor = (context.session && context.session.username) || 'SYSTEM';
  var actorRole = (context.session && context.session.roleCode) || '';

  var delSummary = withDbScriptLock(function () {
    var live = dbFindById(sheetName, recordId, { useCache: false });
    if (!live) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Data ' + processType + ' tidak lagi ditemukan: ' + recordId,
        'recordId'
      );
    }
    if (String(live.record_status || '').toUpperCase() === APP_RECORD_STATUS.FINAL) {
      throw createApiException(
        API_ERROR_CODES.RECORD_FINALIZED_LOCKED,
        'Record ' + recordId + ' berstatus FINAL dan dikunci. Lakukan Buka Kunci terlebih dahulu.',
        'recordId'
      );
    }

    var verRows = dbFindByField(APP_SHEET_NAMES.VERIFICATION_RECORDS, 'record_id', recordId, { useCache: false });
    var verIds = [];
    var verifiedTeamsCount = 0;
    for (var v = 0; v < verRows.length; v++) {
      var vr = verRows[v];
      if (!vr || !vr.verification_id) continue;
      verIds.push(String(vr.verification_id));
      var touched = vr.is_checked === true
        || Boolean(String(vr.active_document_id || '').trim())
        || Boolean(String(vr.document_url || '').trim())
        || Boolean(String(vr.verified_by || '').trim())
        || vr.needs_revision === true;
      if (touched) verifiedTeamsCount += 1;
    }

    var docRows = dbFindByField(APP_SHEET_NAMES.DOCUMENT_RECORDS, 'record_id', recordId, { useCache: false });
    var docIds = [];
    var driveFileIds = [];
    for (var d = 0; d < docRows.length; d++) {
      var dr = docRows[d];
      if (!dr || !dr.document_id) continue;
      docIds.push(String(dr.document_id));
      var dfid = String(dr.drive_file_id || '').trim();
      if (dfid) driveFileIds.push(dfid);
    }

    var trashRes = { trashedCount: 0, failedIds: [], skippedRuntime: false };
    if (driveFileIds.length > 0 && typeof trashPrivateDriveFilesByIds_ === 'function') {
      trashRes = trashPrivateDriveFilesByIds_(driveFileIds);
    }

    var deletedDocumentsCount = 0;
    if (docIds.length > 0) {
      var docDel = dbHardDeleteRowsByIds(APP_SHEET_NAMES.DOCUMENT_RECORDS, docIds);
      deletedDocumentsCount = docDel.deletedCount || 0;
    }

    var deletedVerificationsCount = 0;
    if (verIds.length > 0) {
      var verDel = dbHardDeleteRowsByIds(APP_SHEET_NAMES.VERIFICATION_RECORDS, verIds);
      deletedVerificationsCount = verDel.deletedCount || 0;
    }

    dbHardDeleteRowsByIds(sheetName, [recordId]);

    if (typeof invalidateDbSheetCache === 'function') {
      invalidateDbSheetCache(sheetName);
      invalidateDbSheetCache(APP_SHEET_NAMES.VERIFICATION_RECORDS);
      invalidateDbSheetCache(APP_SHEET_NAMES.DOCUMENT_RECORDS);
    }

    return {
      deleted: true,
      recordId: recordId,
      processType: processType,
      nip: String(live.nip || ''),
      nama: String(live.nama || ''),
      periodId: String(live.period_id || ''),
      tmt: String(live[tmtFieldName] || ''),
      verifiedTeamsCount: verifiedTeamsCount,
      deletedVerificationsCount: deletedVerificationsCount,
      deletedDocumentsCount: deletedDocumentsCount,
      driveFilesTrashedCount: trashRes.trashedCount || 0,
      driveTrashFailedIds: trashRes.failedIds || []
    };
  });

  writeMasterDataAudit_({
    actorUsername: actor,
    actorRole: actorRole,
    actionType: 'DELETE',
    entityType: sheetName,
    entityId: recordId,
    nip: delSummary.nip,
    fieldName: 'DELETE_' + processType,
    oldValue: {
      record_id: recordId,
      nip: delSummary.nip,
      nama: delSummary.nama,
      process_type: processType,
      period_id: delSummary.periodId,
      tmt: delSummary.tmt,
      verifiedTeamsCount: delSummary.verifiedTeamsCount,
      documentsCount: delSummary.deletedDocumentsCount,
      driveFilesTrashedCount: delSummary.driveFilesTrashedCount
    },
    newValue: { deleted: true },
    reason: reason,
    requestId: context.requestId
  });

  return createApiSuccessResponse(
    delSummary,
    'Nominasi ' + processType + ' (' + recordId + ') berhasil dihapus permanen.',
    null,
    context.requestId
  );
}

/**
 * Menghitung status agregat turunan record dari 6 baris verifikasi tim.
 *
 * @param {Array<Object>} verList Daftar VERIFICATION_RECORDS milik satu record.
 * @return {{derivedStatus: string, checkedCount: number, totalTeams: number, revisionCount: number}}
 */
function computeAggregateVerificationProgress_(verList) {
  var list = Array.isArray(verList) ? verList : [];
  if (!list.length) {
    return {
      derivedStatus: APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI,
      checkedCount: 0,
      notApplicableCount: 0,
      completedCount: 0,
      applicableCount: 0,
      totalTeams: 0,
      revisionCount: 0,
      completionPercent: 0,
      readyForFinalization: false
    };
  }
  var checkedCount = 0;
  var notApplicableCount = 0;
  var revisionCount = 0;
  var startedCount = 0;
  for (var i = 0; i < list.length; i++) {
    var v = list[i];
    var ds = String(v.derived_status || '').toUpperCase();
    if (ds === APP_DERIVED_VERIFICATION_STATUS.TIDAK_BERLAKU) {
      notApplicableCount += 1;
      startedCount += 1;
    } else if (ds === APP_DERIVED_VERIFICATION_STATUS.TERVERIFIKASI || (!ds && v.is_checked === true)) {
      checkedCount += 1;
      startedCount += 1;
    } else if (v.needs_revision === true || ds === APP_DERIVED_VERIFICATION_STATUS.PERLU_PERBAIKAN) {
      revisionCount += 1;
      startedCount += 1;
    } else if (ds === APP_DERIVED_VERIFICATION_STATUS.DALAM_PROSES
      || (!ds && (v.fulfillment_method || v.active_document_id || v.document_url))) {
      startedCount += 1;
    }
  }

  var completedCount = checkedCount + notApplicableCount;
  var applicableCount = Math.max(0, list.length - notApplicableCount);
  var completionPercent = Math.round((completedCount / list.length) * 100);
  var readyForFinalization = revisionCount === 0 && completedCount === list.length;

  var derived = APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI;
  if (revisionCount > 0) {
    derived = APP_DERIVED_VERIFICATION_STATUS.PERLU_PERBAIKAN;
  } else if (completedCount === list.length) {
    derived = checkedCount > 0
      ? APP_DERIVED_VERIFICATION_STATUS.TERVERIFIKASI
      : APP_DERIVED_VERIFICATION_STATUS.TIDAK_BERLAKU;
  } else if (startedCount > 0) {
    derived = APP_DERIVED_VERIFICATION_STATUS.DALAM_PROSES;
  }

  return {
    derivedStatus: derived,
    checkedCount: checkedCount,
    notApplicableCount: notApplicableCount,
    completedCount: completedCount,
    applicableCount: applicableCount,
    totalTeams: list.length,
    revisionCount: revisionCount,
    completionPercent: completionPercent,
    readyForFinalization: readyForFinalization
  };
}

/**
 * Menggabungkan array record proses dengan VERIFICATION_RECORDS dalam 1 kali batch read (cached).
 *
 * @param {Array<Object>} records Baris proses.
 * @param {string} processType PENSIUN | MUTASI | KP.
 * @param {Object=} options { useCache?: boolean, verByRecordMap?: Object<string, Array<Object>> }.
 * @return {Array<Object>}
 */
function joinProcessRecordsWithVerifications_(records, processType, options) {
  if (!Array.isArray(records) || records.length === 0) {
    return [];
  }
  var opts = (options && typeof options === 'object') ? options : {};
  var useCache = opts.useCache !== false;
  var grouped = opts.verByRecordMap || null;

  var idSet = {};
  for (var i = 0; i < records.length; i++) {
    if (records[i] && records[i].record_id) {
      idSet[records[i].record_id] = true;
    }
  }

  if (!grouped) {
    var allVer = (processType && typeof dbFindVerificationsByProcess === 'function')
      ? dbFindVerificationsByProcess(processType, { useCache: useCache })
      : dbFindAll(APP_SHEET_NAMES.VERIFICATION_RECORDS, { useCache: useCache });
    grouped = {};
    for (var j = 0; j < allVer.length; j++) {
      var v = allVer[j];
      if (!idSet[v.record_id]) continue;
      if (!grouped[v.record_id]) grouped[v.record_id] = [];
      grouped[v.record_id].push(v);
    }
  }

  var activeDocByKey = {};
  try {
    var allDocs = (processType && typeof dbFindCurrentDocumentsByProcess === 'function')
      ? dbFindCurrentDocumentsByProcess(processType, { useCache: useCache })
      : dbFindAll(APP_SHEET_NAMES.DOCUMENT_RECORDS, { useCache: useCache });
    for (var di = 0; di < allDocs.length; di++) {
      var dr = allDocs[di];
      if (!dr || dr.is_current !== true || !idSet[dr.record_id]) continue;
      var dk = String(dr.record_id || '') + '|' + String(dr.team_code || '').toUpperCase();
      var prevDoc = activeDocByKey[dk];
      if (!prevDoc || (Number(dr.doc_version) || 1) >= (Number(prevDoc.doc_version) || 1)) {
        activeDocByKey[dk] = dr;
      }
    }
  } catch (eDoc) {
    activeDocByKey = {};
  }

  return records.map(function (rec) {
    var vRows = grouped[rec.record_id] || [];
    var verMap = {};
    for (var k = 0; k < vRows.length; k++) {
      var vr = vRows[k];
      var tc = String(vr.team_code || '').toUpperCase();
      var actDoc = activeDocByKey[String(rec.record_id || '') + '|' + tc] || null;
      var effDocId = String(vr.active_document_id || (actDoc && actDoc.document_id) || '');
      var effUrl = String(vr.document_url || (actDoc && actDoc.document_url) || '');
      var effMethod = String(vr.fulfillment_method || (actDoc && actDoc.storage_type) || '');
      verMap[tc] = {
        verificationId: vr.verification_id,
        teamCode: vr.team_code,
        documentTypeCode: vr.document_type_code,
        isChecked: vr.is_checked === true,
        fulfillmentMethod: effMethod,
        evidenceRef: effDocId || effUrl || '',
        activeDocumentId: effDocId,
        activeFilename: actDoc ? String(actDoc.original_filename || '') : '',
        activeDocVersion: actDoc ? (Number(actDoc.doc_version) || 1) : 0,
        documentUrl: effUrl,
        needsRevision: vr.needs_revision === true,
        derivedStatus: vr.derived_status || APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI,
        notes: vr.verification_notes || '',
        verifiedBy: vr.verified_by || '',
        verifiedAt: vr.verified_at || '',
        version: Number(vr.version) || 1
      };
    }
    var progress = computeAggregateVerificationProgress_(vRows);
    var cloned = {};
    var keys = Object.keys(rec);
    for (var c = 0; c < keys.length; c++) {
      cloned[keys[c]] = rec[keys[c]];
    }
    cloned.process_type = cloned.process_type || processType;
    cloned.derived_status = progress.derivedStatus;
    cloned.verificationProgress = progress;
    cloned.verifications = verMap;
    return cloned;
  });
}

/**
 * Mengambil detail satu record proses beserta data pegawai, 6 verifikasi, dokumen, dan hak edit.
 *
 * @param {string} sheetName Sheet proses.
 * @param {string} processType PENSIUN | MUTASI | KP.
 * @param {string} recordId Primary key record.
 * @param {Object} session Konteks sesi aktif.
 * @return {Object}
 */
function getProcessRecordDetailCommon_(sheetName, processType, recordId, session) {
  var cleanId = sanitizeOptionalString_(recordId, 60);
  if (!cleanId) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'recordId wajib diisi.', 'recordId');
  }
  var row = dbFindById(sheetName, cleanId, { useCache: false });
  if (!row) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Data ' + processType + ' tidak ditemukan: ' + cleanId,
      'recordId'
    );
  }
  var joined = joinProcessRecordsWithVerifications_([row], processType)[0];
  var pegawai = null;
  if (row.pegawai_id) {
    pegawai = dbFindById(APP_SHEET_NAMES.MASTER_PEGAWAI, row.pegawai_id, { useCache: false });
  } else if (row.nip) {
    pegawai = findActivePegawaiByNip(String(row.nip));
  }
  var documents = dbFindByField(APP_SHEET_NAMES.DOCUMENT_RECORDS, 'record_id', cleanId, { useCache: false });
  var period = row.period_id ? dbFindById(APP_SHEET_NAMES.PERIODS, row.period_id, { useCache: false }) : null;
  var effectivePeriodStatus = period ? period.period_status : '';
  if (typeof evaluateDataPeriodMutability_ === 'function' && row.period_id) {
    var mutCheck = evaluateDataPeriodMutability_(row.period_id, {});
    if (!mutCheck.allowed && !effectivePeriodStatus) {
      effectivePeriodStatus = APP_PERIOD_STATUS.DITUTUP;
    } else if (!mutCheck.allowed && APP_MUTABLE_PERIOD_STATUSES.indexOf(String(effectivePeriodStatus).toUpperCase()) !== -1) {
      effectivePeriodStatus = APP_PERIOD_STATUS.DITUTUP;
    }
  }
  var editPermissions = (typeof getRecordEditPermissionsMetadata === 'function')
    ? getRecordEditPermissionsMetadata(session, {
      periodStatus: effectivePeriodStatus,
      recordStatus: row.record_status
    })
    : {};

  return {
    record: joined,
    pegawai: formatPegawaiDto_(pegawai),
    verifications: dbFindByField(APP_SHEET_NAMES.VERIFICATION_RECORDS, 'record_id', cleanId, { useCache: false }),
    documents: documents,
    editPermissions: editPermissions
  };
}

/**
 * Merampingkan satu baris record proses hasil join untuk daftar tabel (menjaga kolom bisnis,
 * created_at, dan metadata kontrol verifikasi sambil membuang kolom teknis internal yang tidak ditampilkan).
 *
 * @param {Object} joinedRow
 * @return {Object}
 */
/** @const {number} */
var SMART_DATASET_MAX_ROWS_ = 2500;

/**
 * Merampingkan dan meredaksi satu baris record proses hasil join sesuai RBAC role aktif.
 * - Verifikator: no_hp dihapus; catatan internal, URL, & ID dokumen 5 tim lain dikosongkan.
 * - Admin / Super Admin / Tim Mukesra: kolom operasional tetap utuh (tanpa metadata internal teknis).
 *
 * @param {Object} joinedRow
 * @param {Object=} session Konteks sesi aktif opsional.
 * @return {Object}
 */
function slimProcessListItem_(joinedRow, session) {
  var roleCode = String((session && session.roleCode) || '').trim().toUpperCase();
  var isVerifier = (typeof isVerifierRole === 'function')
    ? isVerifierRole(roleCode)
    : (roleCode.indexOf('VERIFIKATOR_') === 0);
  var ownTeam = isVerifier
    ? String((session && session.teamCode) || (typeof getTeamCodeForRole === 'function' ? getTeamCodeForRole(roleCode) : '') || '').trim().toUpperCase()
    : '';

  var dropKeys = {
    created_by: true,
    updated_at: true,
    updated_by: true,
    is_carried_forward: true,
    source_period_id: true,
    import_batch_id: true,
    sk_mutasi_doc_id: true,
    sk_kp_doc_id: true
  };
  if (isVerifier) {
    dropKeys.no_hp = true;
  }
  var out = {};
  var keys = Object.keys(joinedRow || {});
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    if (dropKeys[k] || k === 'verifications') continue;
    out[k] = joinedRow[k];
  }
  var slimVer = {};
  var rawVer = (joinedRow && joinedRow.verifications && typeof joinedRow.verifications === 'object') ? joinedRow.verifications : {};
  var tKeys = Object.keys(rawVer);
  for (var t = 0; t < tKeys.length; t++) {
    var tk = tKeys[t];
    var v = rawVer[tk] || {};
    var redactTeamDetails = isVerifier && String(tk || '').toUpperCase() !== ownTeam;
    slimVer[tk] = {
      verificationId: v.verificationId,
      teamCode: v.teamCode,
      documentTypeCode: v.documentTypeCode || '',
      isChecked: v.isChecked === true,
      fulfillmentMethod: v.fulfillmentMethod || '',
      evidenceRef: redactTeamDetails ? '' : (v.evidenceRef || ''),
      activeDocumentId: redactTeamDetails ? '' : (v.activeDocumentId || ''),
      activeFilename: redactTeamDetails ? '' : (v.activeFilename || ''),
      activeDocVersion: redactTeamDetails ? 0 : (Number(v.activeDocVersion) || 0),
      documentUrl: redactTeamDetails ? '' : (v.documentUrl || ''),
      needsRevision: v.needsRevision === true,
      derivedStatus: v.derivedStatus || APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI,
      notes: redactTeamDetails ? '' : (v.notes || ''),
      verifiedBy: redactTeamDetails ? '' : (v.verifiedBy || ''),
      verifiedAt: redactTeamDetails ? '' : (v.verifiedAt || ''),
      version: Number(v.version) || 1
    };
  }
  out.verifications = slimVer;
  return out;
}

/**
 * Menghitung ringkasan KPI lintas 3 proses (mendelegasikan ke computeUnifiedDashboardMetrics_
 * sebagai Single Source of Truth Fase 9, dengan fallback aman untuk pengujian terisolasi).
 * @return {Object}
 */
function computeDashboardKpiSummary_(periodId) {
  if (typeof computeUnifiedDashboardMetrics_ === 'function') {
    var unified = computeUnifiedDashboardMetrics_({ periodId: periodId || '' }, { useCache: true, publicMode: false });
    return unified.kpi;
  }
  var pFilter = sanitizeOptionalString_(periodId, 30);
  var pFilterSet = pFilter
    ? (typeof resolveFilterDataPeriodIdSet_ === 'function'
      ? resolveFilterDataPeriodIdSet_(pFilter, true)
      : (function () { var s = {}; s[pFilter] = true; return s; })())
    : null;
  var nonVoid_ = function (r) {
    if (String(r.record_status || '').toUpperCase() === APP_RECORD_STATUS.VOID) return false;
    if (pFilterSet && !pFilterSet[String(r.period_id || '')]) return false;
    return true;
  };
  var pensiunRows = dbFindAll(APP_SHEET_NAMES.MASTER_PENSIUN, { useCache: true }).filter(nonVoid_);
  var mutasiRows = dbFindAll(APP_SHEET_NAMES.MASTER_MUTASI, { useCache: true }).filter(nonVoid_);
  var kpRows = dbFindAll(APP_SHEET_NAMES.MASTER_KP, { useCache: true }).filter(nonVoid_);
  var allVer = dbFindAll(APP_SHEET_NAMES.VERIFICATION_RECORDS, { useCache: true });

  var verByRec = {};
  for (var vi = 0; vi < allVer.length; vi++) {
    var vr = allVer[vi];
    if (!vr || !vr.record_id) continue;
    if (!verByRec[vr.record_id]) verByRec[vr.record_id] = [];
    verByRec[vr.record_id].push(vr);
  }

  var kpi = {
    totalPensiun: pensiunRows.length,
    totalMutasi: mutasiRows.length,
    totalKp: kpRows.length,
    totalAll: pensiunRows.length + mutasiRows.length + kpRows.length,
    terverifikasi: 0,
    tidakBerlaku: 0,
    dalamProses: 0,
    perluPerbaikan: 0,
    belumDiverifikasi: 0
  };
  var countRows_ = function (rows) {
    for (var ri = 0; ri < rows.length; ri++) {
      var pr = computeAggregateVerificationProgress_(verByRec[rows[ri].record_id] || []);
      if (pr.derivedStatus === APP_DERIVED_VERIFICATION_STATUS.TERVERIFIKASI) kpi.terverifikasi += 1;
      else if (pr.derivedStatus === APP_DERIVED_VERIFICATION_STATUS.TIDAK_BERLAKU) kpi.tidakBerlaku += 1;
      else if (pr.derivedStatus === APP_DERIVED_VERIFICATION_STATUS.DALAM_PROSES) kpi.dalamProses += 1;
      else if (pr.derivedStatus === APP_DERIVED_VERIFICATION_STATUS.PERLU_PERBAIKAN) kpi.perluPerbaikan += 1;
      else kpi.belumDiverifikasi += 1;
    }
  };
  countRows_(pensiunRows);
  countRows_(mutasiRows);
  countRows_(kpRows);
  return kpi;
}

/**
 * Helper query list proses umum dengan filter periodId/status/lksdm/derivedStatus + join verifikasi.
 *
 * @param {string} sheetName Sheet proses.
 * @param {string} processType PENSIUN | MUTASI | KP.
 * @param {Object} payload Payload query.
 * @param {Array<string>} searchFields Daftar kolom pencarian.
 * @param {Object=} options { useCache?: boolean, slim?: boolean, preloadedRows?: Array<Object>, verByRecordMap?: Object }.
 * @return {{items: Array<Object>, meta: Object}}
 */
function queryProcessListCommon_(sheetName, processType, payload, searchFields, options) {
  var opts = (options && typeof options === 'object') ? options : {};
  var useCache = opts.useCache !== false;
  var slim = opts.slim !== false;
  var p = (payload && typeof payload === 'object') ? payload : {};
  var f = (p.filters && typeof p.filters === 'object') ? p.filters : {};

  var sourceRows = Array.isArray(opts.preloadedRows)
    ? opts.preloadedRows
    : dbFindAll(sheetName, { useCache: useCache });
  var rawRows = sourceRows.filter(function (r) {
    return String(r.record_status || '').toUpperCase() !== APP_RECORD_STATUS.VOID;
  });

  var periodFilter = sanitizeOptionalString_(readPayloadField_(p, 'periodId', 'period_id') || readPayloadField_(f, 'periodId', 'period_id'), 30);
  if (periodFilter) {
    var periodFilterSet = (typeof resolveFilterDataPeriodIdSet_ === 'function')
      ? resolveFilterDataPeriodIdSet_(periodFilter, useCache)
      : (function () { var s = {}; s[periodFilter] = true; return s; })();
    if (periodFilterSet) {
      rawRows = rawRows.filter(function (r) { return Boolean(periodFilterSet[String(r.period_id || '')]); });
    }
  }

  var periodBaseRows = rawRows;
  var wantSmartDataset = p.includeSmartDataset === true || opts.includeSmartDataset === true;
  var smartDataset = null;
  var sessionObj = opts.session || null;

  var recStatusFilter = sanitizeOptionalString_(readPayloadField_(f, 'recordStatus', 'record_status'), 30).toUpperCase();
  if (recStatusFilter) {
    rawRows = rawRows.filter(function (r) { return String(r.record_status || '').toUpperCase() === recStatusFilter; });
  }

  var lksdmFilter = sanitizeOptionalString_(readPayloadField_(f, 'lksdm', 'lksdm'), 5);
  if (lksdmFilter) {
    rawRows = rawRows.filter(function (r) { return String(r.lksdm || '') === lksdmFilter; });
  }

  var q = sanitizeOptionalString_(p.search, 120).toLowerCase();
  if (q) {
    rawRows = rawRows.filter(function (r) {
      for (var i = 0; i < searchFields.length; i++) {
        var val = String(r[searchFields[i]] || '').toLowerCase();
        if (val.indexOf(q) !== -1) return true;
      }
      return false;
    });
  }

  var joined = joinProcessRecordsWithVerifications_(rawRows, processType, {
    useCache: useCache,
    verByRecordMap: opts.verByRecordMap || null
  });

  var derivedFilter = sanitizeOptionalString_(readPayloadField_(f, 'derivedStatus', 'derived_status'), 30).toUpperCase();
  if (derivedFilter) {
    joined = joined.filter(function (r) { return String(r.derived_status || '').toUpperCase() === derivedFilter; });
  }

  var teamStatusRaw = sanitizeOptionalString_(readPayloadField_(f, 'teamStatus', 'team_status'), 40);
  var teamStatusFilter = (typeof normalizeVerificationStatusCode === 'function'
    ? normalizeVerificationStatusCode(teamStatusRaw)
    : teamStatusRaw.toUpperCase());
  var teamScopeRaw = sanitizeOptionalString_(readPayloadField_(f, 'teamScope', 'team_scope'), 20).toUpperCase();
  var rawTeamCodes = f.teamCodes !== undefined ? f.teamCodes
    : (f.team_codes !== undefined ? f.team_codes : readPayloadField_(f, 'teamCode', 'team_code'));
  var selectedTeamCodes = [];
  if (Array.isArray(rawTeamCodes)) {
    for (var tci = 0; tci < rawTeamCodes.length; tci++) {
      var cleanTc = sanitizeOptionalString_(rawTeamCodes[tci], 30).toUpperCase();
      if (cleanTc && selectedTeamCodes.indexOf(cleanTc) === -1) selectedTeamCodes.push(cleanTc);
    }
  } else if (rawTeamCodes) {
    var partsTc = String(rawTeamCodes).split(',');
    for (var pci = 0; pci < partsTc.length; pci++) {
      var cleanP = sanitizeOptionalString_(partsTc[pci], 30).toUpperCase();
      if (cleanP && selectedTeamCodes.indexOf(cleanP) === -1) selectedTeamCodes.push(cleanP);
    }
  }

  if (teamStatusFilter) {
    var allTeamKeys = Object.keys(APP_VERIFIER_TEAMS || {
      BMNP: true, INSPEKTORAT: true, BPK: true, PUSDATIN: true, BKPUK: true, BAGIAN_GAJI: true
    });
    var effectiveScope = teamScopeRaw || (selectedTeamCodes.length > 0 ? 'SELECTED' : 'ANY');
    if (effectiveScope === 'SELECTED' && selectedTeamCodes.length === 0) {
      effectiveScope = 'ANY';
    }
    var readActualTeamStatus_ = function (rec, code) {
      var tv = rec && rec.verifications && rec.verifications[code];
      var raw = tv ? String(tv.derivedStatus || '').trim() : '';
      var norm = (typeof normalizeVerificationStatusCode === 'function'
        ? normalizeVerificationStatusCode(raw)
        : raw.toUpperCase());
      return norm || APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI;
    };
    joined = joined.filter(function (r) {
      if (effectiveScope === 'ALL') {
        for (var ai = 0; ai < allTeamKeys.length; ai++) {
          if (readActualTeamStatus_(r, allTeamKeys[ai]) !== teamStatusFilter) return false;
        }
        return true;
      }
      if (effectiveScope === 'SELECTED') {
        for (var si = 0; si < selectedTeamCodes.length; si++) {
          if (readActualTeamStatus_(r, selectedTeamCodes[si]) !== teamStatusFilter) return false;
        }
        return true;
      }
      // Default: ANY (Salah Satu Tim)
      for (var yi = 0; yi < allTeamKeys.length; yi++) {
        if (readActualTeamStatus_(r, allTeamKeys[yi]) === teamStatusFilter) return true;
      }
      return false;
    });
  }

  var sortBy = sanitizeOptionalString_(p.sortBy, 40) || 'record_id';
  var mult = String(p.sortDir || 'asc').toLowerCase() === 'desc' ? -1 : 1;
  joined.sort(function (a, b) {
    var va = String(a[sortBy] !== undefined && a[sortBy] !== null ? a[sortBy] : '');
    var vb = String(b[sortBy] !== undefined && b[sortBy] !== null ? b[sortBy] : '');
    if (va < vb) return -1 * mult;
    if (va > vb) return 1 * mult;
    return 0;
  });

  var pag = validatePaginationParams(p);
  var totalItems = joined.length;
  var startIdx = (pag.page - 1) * pag.pageSize;
  var pageItems = joined.slice(startIdx, startIdx + pag.pageSize);
  var items = slim
    ? pageItems.map(function (item) { return slimProcessListItem_(item, sessionObj); })
    : pageItems;

  if (wantSmartDataset) {
    if (periodBaseRows.length <= SMART_DATASET_MAX_ROWS_) {
      var baseJoined = (periodBaseRows === rawRows && !derivedFilter && !teamStatusFilter)
        ? joined
        : joinProcessRecordsWithVerifications_(periodBaseRows, processType, {
          useCache: useCache,
          verByRecordMap: opts.verByRecordMap || null
        });
      var smartItems = slim
        ? baseJoined.map(function (item) { return slimProcessListItem_(item, sessionObj); })
        : baseJoined;
      smartDataset = {
        enabled: true,
        totalRows: smartItems.length,
        maxRows: SMART_DATASET_MAX_ROWS_,
        items: smartItems
      };
    } else {
      smartDataset = {
        enabled: false,
        totalRows: periodBaseRows.length,
        maxRows: SMART_DATASET_MAX_ROWS_
      };
    }
  }

  return {
    items: items,
    smartDataset: smartDataset,
    meta: createPaginationMeta(pag.page, pag.pageSize, totalItems)
  };
}

/**
 * Handler: getPensiunList
 */
function handleGetPensiunList_(context) {
  var payload = (context && context.payload) || {};
  if (payload.forceRefresh === true && typeof invalidateDbSheetCache === 'function') {
    invalidateDbSheetCache(APP_SHEET_NAMES.MASTER_PENSIUN);
    invalidateDbSheetCache(APP_SHEET_NAMES.VERIFICATION_RECORDS);
    invalidateDbSheetCache(APP_SHEET_NAMES.DOCUMENT_RECORDS);
  }
  var result = queryProcessListCommon_(
    APP_SHEET_NAMES.MASTER_PENSIUN,
    APP_PROCESS_TYPES.PENSIUN,
    payload,
    ['record_id', 'nip', 'nama', 'unit_kerja', 'instansi_asal', 'jenis_pemberhentian', 'no_sk_pensiun'],
    { session: context && context.session, includeSmartDataset: payload.includeSmartDataset === true }
  );
  var data = { items: result.items };
  if (result.smartDataset) {
    data.smartDataset = result.smartDataset;
  }
  if (payload.includeKpi === true) {
    var pidReq = readPayloadField_(payload, 'periodId', 'period_id');
    if (typeof computeUnifiedDashboardMetrics_ === 'function') {
      var dashSum = computeUnifiedDashboardMetrics_({ periodId: pidReq || '' }, { useCache: payload.forceRefresh !== true, publicMode: false });
      data.kpi = dashSum.kpi;
      data.dashboardSummary = dashSum;
    } else {
      data.kpi = computeDashboardKpiSummary_(pidReq);
    }
  }
  return createApiSuccessResponse(
    data,
    'Daftar Master Pensiun berhasil diambil',
    result.meta,
    context.requestId
  );
}

/**
 * Handler: getPensiunDetail
 */
function handleGetPensiunDetail_(context) {
  var payload = (context && context.payload) || {};
  var detail = getProcessRecordDetailCommon_(
    APP_SHEET_NAMES.MASTER_PENSIUN,
    APP_PROCESS_TYPES.PENSIUN,
    readPayloadField_(payload, 'recordId', 'record_id'),
    context.session
  );
  return createApiSuccessResponse(detail, 'Detail data Pensiun berhasil diambil', null, context.requestId);
}

/**
 * Handler: createPensiun
 */
function handleCreatePensiun_(context) {
  var payload = (context && context.payload) || {};
  var cleanNip = assertValidOrThrow(validateNip(readPayloadField_(payload, 'nip', 'nip'), 'nip'));
  var jenis = sanitizeOptionalString_(readPayloadField_(payload, 'jenisPemberhentian', 'jenis_pemberhentian'), 100);
  if (!jenis) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Jenis pemberhentian wajib diisi.', 'jenisPemberhentian');
  }
  var tmtPensiun = assertValidOrThrow(validateIsoDate(readPayloadField_(payload, 'tmtPensiun', 'tmt_pensiun'), true, 'tmtPensiun'));
  var periodId = derivePeriodIdFromTmt(tmtPensiun);

  // Periksa status periode sebelum menulis.
  assertMutablePeriodAndRecord(context.session, { periodId: periodId });

  var pegawai = findActivePegawaiByNip(cleanNip);
  var nama = sanitizeOptionalString_(readPayloadField_(payload, 'nama', 'nama'), 150) || (pegawai ? pegawai.nama : '');
  if (!nama) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Nama pegawai wajib diisi bila NIP belum ada di MASTER_PEGAWAI.', 'nama');
  }
  var rawNoHp = readPayloadField_(payload, 'noHp', 'no_hp');
  var noHp = rawNoHp !== undefined && rawNoHp !== ''
    ? assertValidOrThrow(validateNoHp(rawNoHp, false, 'noHp'))
    : (pegawai ? String(pegawai.no_hp || '') : '');
  var rawLksdm = readPayloadField_(payload, 'lksdm', 'lksdm');
  var lksdm = rawLksdm !== undefined && rawLksdm !== ''
    ? assertValidOrThrow(validateLksdm(rawLksdm, false, 'lksdm'))
    : (pegawai ? String(pegawai.lksdm || '') : '');

  var actor = (context.session && context.session.username) || 'SYSTEM';
  var actorRole = (context.session && context.session.roleCode) || '';
  var ts = getWibTimestamp();

  var created = withDbScriptLock(function () {
    assertNoDuplicateNipInPeriod_(APP_SHEET_NAMES.MASTER_PENSIUN, periodId, APP_PROCESS_TYPES.PENSIUN, cleanNip);
    var rec = {
      pegawai_id: pegawai ? pegawai.pegawai_id : '',
      nip: cleanNip,
      nama: nama,
      no_hp: noHp || '',
      jenis_pemberhentian: jenis,
      tmt_pensiun: tmtPensiun,
      instansi_asal: sanitizeOptionalString_(readPayloadField_(payload, 'instansiAsal', 'instansi_asal'), 160) || (pegawai ? pegawai.instansi_asal : ''),
      unit_kerja: sanitizeOptionalString_(readPayloadField_(payload, 'unitKerja', 'unit_kerja'), 180) || (pegawai ? pegawai.unit_kerja : ''),
      lksdm: lksdm || '',
      no_sk_pensiun: sanitizeOptionalString_(readPayloadField_(payload, 'noSkPensiun', 'no_sk_pensiun'), 100),
      period_id: periodId,
      process_type: APP_PROCESS_TYPES.PENSIUN,
      source_record_id: '',
      keterangan: sanitizeOptionalString_(readPayloadField_(payload, 'keterangan', 'keterangan'), 500),
      record_status: APP_RECORD_STATUS.AKTIF,
      finalized_at: '',
      finalized_by: '',
      reopen_reason: '',
      data_source: sanitizeOptionalString_(readPayloadField_(payload, 'dataSource', 'data_source'), 40) || 'MANUAL',
      created_at: ts,
      created_by: actor,
      updated_at: ts,
      updated_by: actor,
      version: 1
    };
    var inserted = dbInsertRowLocked(APP_SHEET_NAMES.MASTER_PENSIUN, rec, {
      entityType: DB_ENTITY_TYPES.PENSIUN,
      idOptions: { periodId: periodId }
    });
    var verifications = ensureInitialVerificationRecordsForProcess_(inserted.record, APP_PROCESS_TYPES.PENSIUN, actor, ts);
    return { record: inserted.record, verifications: verifications };
  });

  writeMasterDataAudit_({
    actorUsername: actor,
    actorRole: actorRole,
    actionType: 'CREATE',
    entityType: APP_SHEET_NAMES.MASTER_PENSIUN,
    entityId: created.record.record_id,
    nip: created.record.nip,
    fieldName: 'CREATE_PENSIUN',
    newValue: { record_id: created.record.record_id, period_id: periodId, jenis_pemberhentian: jenis },
    requestId: context.requestId
  });

  return createApiSuccessResponse(created, 'Data Pensiun berhasil ditambahkan', null, context.requestId);
}

/**
 * Handler: updatePensiun
 */
function handleUpdatePensiun_(context) {
  var payload = (context && context.payload) || {};
  var recordId = sanitizeOptionalString_(readPayloadField_(payload, 'recordId', 'record_id'), 50);
  if (!recordId) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'recordId wajib diisi.', 'recordId');
  }
  var validVer = validateExpectedVersion(
    payload.expectedVersion !== undefined && payload.expectedVersion !== null ? payload.expectedVersion : context.expectedVersion
  );

  var existing = dbFindById(APP_SHEET_NAMES.MASTER_PENSIUN, recordId, { useCache: false });
  if (!existing) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Data Pensiun tidak ditemukan: ' + recordId, 'recordId');
  }
  assertMutablePeriodAndRecord(context.session, { recordId: recordId, processType: APP_PROCESS_TYPES.PENSIUN });

  var attemptedNip = readPayloadField_(payload, 'nip', 'nip');
  if (attemptedNip !== undefined && String(attemptedNip).trim() !== String(existing.nip || '').trim()) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'NIP pada record Pensiun tidak dapat diubah.', 'nip');
  }

  var patch = {};
  var rawNama = readPayloadField_(payload, 'nama', 'nama');
  if (rawNama !== undefined) {
    var nama = sanitizeOptionalString_(rawNama, 150);
    if (!nama) throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Nama tidak boleh kosong.', 'nama');
    patch.nama = nama;
  }
  var rawNoHp = readPayloadField_(payload, 'noHp', 'no_hp');
  if (rawNoHp !== undefined) patch.no_hp = assertValidOrThrow(validateNoHp(rawNoHp, false, 'noHp')) || '';
  var rawJenis = readPayloadField_(payload, 'jenisPemberhentian', 'jenis_pemberhentian');
  if (rawJenis !== undefined) {
    var jenis = sanitizeOptionalString_(rawJenis, 100);
    if (!jenis) throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Jenis pemberhentian tidak boleh kosong.', 'jenisPemberhentian');
    patch.jenis_pemberhentian = jenis;
  }
  var rawInstansi = readPayloadField_(payload, 'instansiAsal', 'instansi_asal');
  if (rawInstansi !== undefined) patch.instansi_asal = sanitizeOptionalString_(rawInstansi, 160);
  var rawUnit = readPayloadField_(payload, 'unitKerja', 'unit_kerja');
  if (rawUnit !== undefined) patch.unit_kerja = sanitizeOptionalString_(rawUnit, 180);
  var rawLksdm = readPayloadField_(payload, 'lksdm', 'lksdm');
  if (rawLksdm !== undefined) patch.lksdm = assertValidOrThrow(validateLksdm(rawLksdm, false, 'lksdm')) || '';
  var rawSk = readPayloadField_(payload, 'noSkPensiun', 'no_sk_pensiun');
  if (rawSk !== undefined) patch.no_sk_pensiun = sanitizeOptionalString_(rawSk, 100);
  var rawKet = readPayloadField_(payload, 'keterangan', 'keterangan');
  if (rawKet !== undefined) patch.keterangan = sanitizeOptionalString_(rawKet, 500);

  var newPeriodId = '';
  var rawTmt = readPayloadField_(payload, 'tmtPensiun', 'tmt_pensiun');
  if (rawTmt !== undefined && String(rawTmt).trim() !== '') {
    var tmtNext = assertValidOrThrow(validateIsoDate(rawTmt, true, 'tmtPensiun'));
    if (tmtNext !== String(existing.tmt_pensiun || '')) {
      patch.tmt_pensiun = tmtNext;
      var derivedPid = derivePeriodIdFromTmt(tmtNext);
      if (derivedPid !== String(existing.period_id || '')) {
        assertMutablePeriodAndRecord(context.session, { periodId: derivedPid, allowFinalizedRecord: true });
        assertNoDuplicateNipInPeriod_(APP_SHEET_NAMES.MASTER_PENSIUN, derivedPid, APP_PROCESS_TYPES.PENSIUN, existing.nip, recordId);
        patch.period_id = derivedPid;
        newPeriodId = derivedPid;
      }
    }
  }

  if (Object.keys(patch).length === 0) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Tidak ada kolom perubahan yang dikirim.', null);
  }

  var actor = (context.session && context.session.username) || 'SYSTEM';
  var actorRole = (context.session && context.session.roleCode) || '';
  var ts = getWibTimestamp();
  patch.data_source = String(existing.data_source || '').trim().toUpperCase() === 'MANUAL' ? 'MANUAL' : 'MANUAL_EDITED';
  patch.updated_at = ts;
  patch.updated_by = actor;

  var updated = dbUpdateRowWithVersion(APP_SHEET_NAMES.MASTER_PENSIUN, recordId, validVer, patch);
  if (newPeriodId) {
    syncProcessRecordPeriodId_(recordId, newPeriodId, actor, ts);
    if (typeof invalidateDbSheetCache === 'function') {
      invalidateDbSheetCache(APP_SHEET_NAMES.MASTER_PENSIUN);
      invalidateDbSheetCache(APP_SHEET_NAMES.VERIFICATION_RECORDS);
      invalidateDbSheetCache(APP_SHEET_NAMES.DOCUMENT_RECORDS);
    }
  }
  writeMasterDataAudit_({
    actorUsername: actor,
    actorRole: actorRole,
    actionType: 'UPDATE',
    entityType: APP_SHEET_NAMES.MASTER_PENSIUN,
    entityId: recordId,
    nip: existing.nip,
    fieldName: Object.keys(patch).join(','),
    oldValue: {
      jenis_pemberhentian: existing.jenis_pemberhentian,
      no_sk_pensiun: existing.no_sk_pensiun,
      tmt_pensiun: existing.tmt_pensiun,
      period_id: existing.period_id
    },
    newValue: {
      jenis_pemberhentian: updated.record.jenis_pemberhentian,
      no_sk_pensiun: updated.record.no_sk_pensiun,
      tmt_pensiun: updated.record.tmt_pensiun,
      period_id: updated.record.period_id
    },
    requestId: context.requestId
  });

  return createApiSuccessResponse({ record: updated.record }, 'Data Pensiun berhasil diperbarui', null, context.requestId);
}

/**
 * Handler: deletePensiun (hard-delete terisolasi khusus ADMIN & SUPER_ADMIN).
 */
function handleDeletePensiun_(context) {
  return deleteProcessRecordHardCommon_(
    APP_SHEET_NAMES.MASTER_PENSIUN,
    APP_PROCESS_TYPES.PENSIUN,
    'tmt_pensiun',
    context
  );
}

/**
 * Menyamarkan sebagian nama pegawai untuk mode publik bila konfigurasi PUBLIC_MASK_NAMA aktif.
 *
 * @param {string} nama Nama lengkap pegawai.
 * @return {string}
 */
function maskPublicEmployeeName_(nama) {
  var raw = String(nama || '').trim();
  if (!raw) return '';
  return raw.split(/\s+/).map(function (part) {
    if (part.length <= 1) return part;
    return part.charAt(0) + '***';
  }).join(' ');
}

/**
 * Membaca flag konfigurasi PUBLIC_MASK_NAMA (default false di DEV; rekomendasikan true bila Web App diset Anyone).
 *
 * @return {boolean}
 */
function shouldMaskPublicName_() {
  try {
    var cfg = dbFindById(APP_SHEET_NAMES.CONFIG, 'PUBLIC_MASK_NAMA', { useCache: true });
    return Boolean(cfg && String(cfg.config_value || '').trim().toLowerCase() === 'true');
  } catch (e) {
    return false;
  }
}

/**
 * Strict allowlist sanitizer untuk payload publik (tanpa NIP, No. HP, email, No. SK, dokumen, audit user, atau catatan internal).
 *
 * @param {Object} joinedRow Baris proses ter-join verifikasi.
 * @param {string} processType PENSIUN | MUTASI | KP.
 * @param {boolean} maskName True bila nama disamarkan sebagian.
 * @return {Object}
 */
function sanitizePublicProcessItem_(joinedRow, processType, maskName) {
  var proc = String(processType || 'PENSIUN').toUpperCase();
  var progress = joinedRow.verificationProgress || { checkedCount: 0, totalTeams: 0, revisionCount: 0 };
  var cleanVer = {};
  var rawVer = (joinedRow.verifications && typeof joinedRow.verifications === 'object') ? joinedRow.verifications : {};
  var teamKeys = Object.keys(rawVer);
  for (var i = 0; i < teamKeys.length; i++) {
    var tk = teamKeys[i];
    var v = rawVer[tk] || {};
    cleanVer[tk] = {
      teamCode: String(v.teamCode || tk),
      isChecked: v.isChecked === true,
      needsRevision: v.needsRevision === true,
      derivedStatus: String(v.derivedStatus || APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI)
    };
  }

  var safeItem = {
    record_id: String(joinedRow.record_id || ''),
    process_type: proc,
    period_id: String(joinedRow.period_id || ''),
    nama: maskName ? maskPublicEmployeeName_(joinedRow.nama) : String(joinedRow.nama || ''),
    record_status: String(joinedRow.record_status || ''),
    derived_status: String(joinedRow.derived_status || APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI),
    verificationProgress: {
      checkedCount: Number(progress.checkedCount) || 0,
      notApplicableCount: Number(progress.notApplicableCount) || 0,
      completedCount: Number(progress.completedCount) || Number(progress.checkedCount) || 0,
      applicableCount: Number(progress.applicableCount) || Number(progress.totalTeams) || 0,
      totalTeams: Number(progress.totalTeams) || 0,
      revisionCount: Number(progress.revisionCount) || 0,
      completionPercent: Number(progress.completionPercent) || 0,
      readyForFinalization: progress.readyForFinalization === true
    },
    verifications: cleanVer
  };

  if (proc === APP_PROCESS_TYPES.PENSIUN) {
    safeItem.jenis_pemberhentian = String(joinedRow.jenis_pemberhentian || '');
    safeItem.tmt_pensiun = String(joinedRow.tmt_pensiun || '');
    safeItem.unit_kerja = String(joinedRow.unit_kerja || '');
    safeItem.instansi_asal = String(joinedRow.instansi_asal || '');
    safeItem.lksdm = String(joinedRow.lksdm || '');
  } else if (proc === APP_PROCESS_TYPES.MUTASI) {
    safeItem.jabatan = String(joinedRow.jabatan || '');
    safeItem.instansi_penerima = String(joinedRow.instansi_penerima || '');
    safeItem.tmt_mutasi = String(joinedRow.tmt_mutasi || '');
    safeItem.unit_kerja_existing = String(joinedRow.unit_kerja_existing || '');
    safeItem.instansi_asal = String(joinedRow.instansi_asal || '');
    safeItem.lksdm = String(joinedRow.lksdm || '');
  } else if (proc === APP_PROCESS_TYPES.KP) {
    safeItem.jenis_kp = String(joinedRow.jenis_kp || '');
    safeItem.tmt_kp = String(joinedRow.tmt_kp || '');
    safeItem.golongan_lama = String(joinedRow.golongan_lama || '');
    safeItem.golongan_baru = String(joinedRow.golongan_baru || '');
    safeItem.unit_kerja = String(joinedRow.unit_kerja || '');
    safeItem.lksdm = String(joinedRow.lksdm || '');
  }
  return safeItem;
}

/**
 * Handler publik read-only: getPublicMonitoringDashboard (tanpa autentikasi, bebas PII sensitif).
 */
function handleGetPublicMonitoringDashboard_(context) {
  var p = (context && context.payload && typeof context.payload === 'object') ? context.payload : {};
  var rawType = String(p.processType || APP_PROCESS_TYPES.PENSIUN).trim().toUpperCase();
  var procType = (rawType === APP_PROCESS_TYPES.MUTASI || rawType === APP_PROCESS_TYPES.KP)
    ? rawType
    : APP_PROCESS_TYPES.PENSIUN;
  var maskName = shouldMaskPublicName_();

  var allowedSortFields = {
    record_id: true,
    nama: true,
    derived_status: true,
    record_status: true,
    unit_kerja: true,
    unit_kerja_existing: true,
    lksdm: true,
    tmt_pensiun: true,
    tmt_mutasi: true,
    tmt_kp: true
  };
  var safePayload = {
    search: p.search || '',
    filters: p.filters || {},
    periodId: p.periodId || '',
    sortBy: allowedSortFields[String(p.sortBy || '')] ? String(p.sortBy) : 'record_id',
    sortDir: p.sortDir || 'asc',
    page: p.page || 1,
    pageSize: p.pageSize || 25
  };

  // Cek cache publik terisolasi terlebih dahulu (0 pembacaan Spreadsheet saat hit).
  var pubCacheKey = [
    procType,
    maskName ? 'M1' : 'M0',
    p.includeSmartDataset === true ? 'SD1' : 'SD0',
    String(safePayload.search).trim().toLowerCase(),
    String(safePayload.periodId),
    JSON.stringify(safePayload.filters || {}),
    safePayload.sortBy,
    safePayload.sortDir,
    String(safePayload.page),
    String(safePayload.pageSize)
  ].join('|').substring(0, 180);

  if (p.forceRefresh === true) {
    var pubSheet = procType === APP_PROCESS_TYPES.MUTASI
      ? APP_SHEET_NAMES.MASTER_MUTASI
      : (procType === APP_PROCESS_TYPES.KP ? APP_SHEET_NAMES.MASTER_KP : APP_SHEET_NAMES.MASTER_PENSIUN);
    if (typeof invalidateDbSheetCache === 'function') {
      invalidateDbSheetCache(pubSheet);
      invalidateDbSheetCache(APP_SHEET_NAMES.VERIFICATION_RECORDS);
    }
    if (typeof bumpPublicDashboardCacheVersion_ === 'function') {
      bumpPublicDashboardCacheVersion_();
    }
  } else if (typeof dbReadPublicCache === 'function') {
    var cachedPub = dbReadPublicCache(pubCacheKey);
    if (cachedPub && cachedPub.data && cachedPub.meta) {
      return createApiSuccessResponse(
        cachedPub.data,
        'Data monitoring publik berhasil dimuat (cache)',
        cachedPub.meta,
        context.requestId
      );
    }
  }

  var pubPeriodFilter = sanitizeOptionalString_(safePayload.periodId, 30);
  var pubPeriodSet = pubPeriodFilter
    ? (typeof resolveFilterDataPeriodIdSet_ === 'function'
      ? resolveFilterDataPeriodIdSet_(pubPeriodFilter, true)
      : (function () { var s = {}; s[pubPeriodFilter] = true; return s; })())
    : null;
  var nonVoidFilter_ = function (r) {
    return String(r.record_status || '').toUpperCase() !== APP_RECORD_STATUS.VOID;
  };
  var pensiunRows = dbFindAll(APP_SHEET_NAMES.MASTER_PENSIUN, { useCache: true }).filter(nonVoidFilter_);
  var mutasiRows = dbFindAll(APP_SHEET_NAMES.MASTER_MUTASI, { useCache: true }).filter(nonVoidFilter_);
  var kpRows = dbFindAll(APP_SHEET_NAMES.MASTER_KP, { useCache: true }).filter(nonVoidFilter_);

  var kpiPeriodMatch_ = function (r) {
    return !pubPeriodSet || Boolean(pubPeriodSet[String(r.period_id || '')]);
  };
  var kpiPensiunRows = pensiunRows.filter(kpiPeriodMatch_);
  var kpiMutasiRows = mutasiRows.filter(kpiPeriodMatch_);
  var kpiKpRows = kpRows.filter(kpiPeriodMatch_);

  var allVer = dbFindAll(APP_SHEET_NAMES.VERIFICATION_RECORDS, { useCache: true });
  var verByRec = {};
  for (var vi = 0; vi < allVer.length; vi++) {
    var vr = allVer[vi];
    if (!vr || !vr.record_id) continue;
    if (!verByRec[vr.record_id]) verByRec[vr.record_id] = [];
    verByRec[vr.record_id].push(vr);
  }

  var kpi = {
    totalPensiun: kpiPensiunRows.length,
    totalMutasi: kpiMutasiRows.length,
    totalKp: kpiKpRows.length,
    totalAll: kpiPensiunRows.length + kpiMutasiRows.length + kpiKpRows.length,
    terverifikasi: 0,
    tidakBerlaku: 0,
    dalamProses: 0,
    perluPerbaikan: 0,
    belumDiverifikasi: 0
  };
  var countKpiForRows_ = function (rows) {
    for (var ri = 0; ri < rows.length; ri++) {
      var pr = computeAggregateVerificationProgress_(verByRec[rows[ri].record_id] || []);
      if (pr.derivedStatus === APP_DERIVED_VERIFICATION_STATUS.TERVERIFIKASI) kpi.terverifikasi += 1;
      else if (pr.derivedStatus === APP_DERIVED_VERIFICATION_STATUS.TIDAK_BERLAKU) kpi.tidakBerlaku += 1;
      else if (pr.derivedStatus === APP_DERIVED_VERIFICATION_STATUS.DALAM_PROSES) kpi.dalamProses += 1;
      else if (pr.derivedStatus === APP_DERIVED_VERIFICATION_STATUS.PERLU_PERBAIKAN) kpi.perluPerbaikan += 1;
      else kpi.belumDiverifikasi += 1;
    }
  };
  countKpiForRows_(kpiPensiunRows);
  countKpiForRows_(kpiMutasiRows);
  countKpiForRows_(kpiKpRows);

  // Gunakan kembali rows & verByRec yang sudah dimuat (menghilangkan baca ulang duplikat!).
  var rowsByType = {};
  rowsByType[APP_PROCESS_TYPES.PENSIUN] = pensiunRows;
  rowsByType[APP_PROCESS_TYPES.MUTASI] = mutasiRows;
  rowsByType[APP_PROCESS_TYPES.KP] = kpRows;

  var sheetByType = {};
  sheetByType[APP_PROCESS_TYPES.PENSIUN] = APP_SHEET_NAMES.MASTER_PENSIUN;
  sheetByType[APP_PROCESS_TYPES.MUTASI] = APP_SHEET_NAMES.MASTER_MUTASI;
  sheetByType[APP_PROCESS_TYPES.KP] = APP_SHEET_NAMES.MASTER_KP;

  var searchColsByType = {};
  searchColsByType[APP_PROCESS_TYPES.PENSIUN] = ['record_id', 'nama', 'unit_kerja', 'instansi_asal', 'jenis_pemberhentian'];
  searchColsByType[APP_PROCESS_TYPES.MUTASI] = ['record_id', 'nama', 'jabatan', 'instansi_penerima', 'unit_kerja_existing', 'instansi_asal'];
  searchColsByType[APP_PROCESS_TYPES.KP] = ['record_id', 'nama', 'jenis_kp', 'unit_kerja', 'golongan_lama', 'golongan_baru'];

  var result = queryProcessListCommon_(
    sheetByType[procType],
    procType,
    safePayload,
    searchColsByType[procType],
    {
      useCache: true,
      slim: false,
      preloadedRows: rowsByType[procType],
      verByRecordMap: verByRec,
      includeSmartDataset: p.includeSmartDataset === true
    }
  );

  var sanitizedItems = result.items.map(function (row) {
    return sanitizePublicProcessItem_(row, procType, maskName);
  });
  var pubSmartDataset = null;
  if (result.smartDataset) {
    pubSmartDataset = result.smartDataset.enabled
      ? {
        enabled: true,
        totalRows: result.smartDataset.totalRows,
        maxRows: result.smartDataset.maxRows,
        items: result.smartDataset.items.map(function (row) {
          return sanitizePublicProcessItem_(row, procType, maskName);
        })
      }
      : {
        enabled: false,
        totalRows: result.smartDataset.totalRows,
        maxRows: result.smartDataset.maxRows
      };
  }

  var activePeriod = null;
  var availablePeriods = [];
  try {
    if (typeof listCompactPeriodSummaries_ === 'function') {
      availablePeriods = listCompactPeriodSummaries_(true);
      for (var pi = 0; pi < availablePeriods.length; pi++) {
        if (String(availablePeriods[pi].periodStatus || '').toUpperCase() === APP_PERIOD_STATUS.AKTIF) {
          activePeriod = availablePeriods[pi];
          break;
        }
      }
    } else {
      var periods = dbFindAll(APP_SHEET_NAMES.PERIODS, { useCache: true });
      availablePeriods = periods.slice().sort(function (a, b) {
        return String(b.period_id || '').localeCompare(String(a.period_id || ''));
      }).map(function (pr) {
        return {
          periodId: String(pr.period_id || ''),
          year: Number(pr.year) || 0,
          month: Number(pr.month) || 0,
          quarter: String(pr.quarter || ''),
          semester: String(pr.semester || ''),
          label: String(pr.label || pr.period_id || ''),
          periodStatus: String(pr.period_status || '')
        };
      });
      for (var pj = 0; pj < periods.length; pj++) {
        if (String(periods[pj].period_status || '').toUpperCase() === APP_PERIOD_STATUS.AKTIF) {
          activePeriod = {
            periodId: String(periods[pj].period_id || ''),
            label: String(periods[pj].label || periods[pj].period_id || ''),
            periodStatus: String(periods[pj].period_status || '')
          };
          break;
        }
      }
    }
  } catch (e) {
    activePeriod = null;
    availablePeriods = [];
  }

  var pubDashboardSummary = null;
  if (typeof computeUnifiedDashboardMetrics_ === 'function') {
    pubDashboardSummary = computeUnifiedDashboardMetrics_(
      { periodId: pubPeriodFilter || '' },
      { useCache: p.forceRefresh !== true, publicMode: true }
    );
    kpi = pubDashboardSummary.kpi;
  }

  var responseData = {
    publicMode: true,
    nameMasked: maskName,
    processType: procType,
    activePeriod: activePeriod,
    availablePeriods: availablePeriods,
    selectedPeriodId: pubPeriodFilter || '',
    kpi: kpi,
    dashboardSummary: pubDashboardSummary,
    items: sanitizedItems,
    smartDataset: pubSmartDataset
  };

  if (typeof dbWritePublicCache === 'function') {
    dbWritePublicCache(pubCacheKey, { data: responseData, meta: result.meta }, 180);
  }

  return createApiSuccessResponse(
    responseData,
    'Data monitoring publik berhasil dimuat',
    result.meta,
    context.requestId
  );
}
