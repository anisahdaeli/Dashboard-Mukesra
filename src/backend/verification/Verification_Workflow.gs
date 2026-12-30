/**
 * @fileoverview Engine alur kerja verifikasi 6 tim (submit, minta perbaikan, ajukan ulang,
 * riwayat perubahan, dan sinkronisasi progres ke record induk).
 *
 * Fase 7 — Verification & Document Management · Modul 7.1, 7.4, & 7.5
 * Prinsip:
 * - Zero akses langsung ke SpreadsheetApp, DriveApp, CacheService, atau LockService.
 * - Seluruh operasi tulis melalui DB_Repository/DB_Lock, invalidasi cache (+ data_version),
 *   dan tercatat lengkap pada AUDIT_LOG (tanpa menimpa riwayat lama).
 */

/**
 * Mencari record proses induk beserta sheet & processType-nya berdasarkan record_id.
 * @param {string} recordId
 * @param {string=} processTypeHint
 * @return {?{sheetName: string, processType: string, record: Object}}
 */
function resolveProcessRecordAndSheet_(recordId, processTypeHint) {
  var cleanId = String(recordId || '').trim();
  if (!cleanId) return null;

  var map = [
    { type: APP_PROCESS_TYPES.PENSIUN, sheet: APP_SHEET_NAMES.MASTER_PENSIUN },
    { type: APP_PROCESS_TYPES.MUTASI, sheet: APP_SHEET_NAMES.MASTER_MUTASI },
    { type: APP_PROCESS_TYPES.KP, sheet: APP_SHEET_NAMES.MASTER_KP }
  ];
  var hint = String(processTypeHint || '').trim().toUpperCase();
  if (hint) {
    map.sort(function (a, b) { return (a.type === hint ? -1 : (b.type === hint ? 1 : 0)); });
  }

  for (var i = 0; i < map.length; i++) {
    var found = dbFindById(map[i].sheet, cleanId, { useCache: false });
    if (found) {
      return { sheetName: map[i].sheet, processType: map[i].type, record: found };
    }
  }
  return null;
}

/**
 * Mengambil baris VERIFICATION_RECORDS berdasarkan verificationId atau pasangan (recordId, teamCode).
 * @param {Object} payload
 * @return {?Object}
 */
function findTargetVerificationRecord_(payload) {
  var p = payload || {};
  var verId = String(p.verificationId || p.verification_id || '').trim();
  if (verId) {
    return dbFindById(APP_SHEET_NAMES.VERIFICATION_RECORDS, verId, { useCache: false });
  }
  var recId = String(p.recordId || p.record_id || '').trim();
  var teamCode = String(p.teamCode || p.team_code || '').trim().toUpperCase();
  if (!recId || !teamCode) return null;
  var rows = dbFindByField(APP_SHEET_NAMES.VERIFICATION_RECORDS, 'record_id', recId, { useCache: false });
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i].team_code || '').toUpperCase() === teamCode) {
      return rows[i];
    }
  }
  return null;
}

/**
 * Mencari dokumen aktif terbaru (is_current === true) pada DOCUMENT_RECORDS untuk satu (record_id, team_code).
 * @param {string} recordId
 * @param {string} teamCode
 * @return {?Object}
 */
function findActiveDocumentForTeam_(recordId, teamCode) {
  var recId = String(recordId || '').trim();
  var tc = String(teamCode || '').trim().toUpperCase();
  if (!recId || !tc) return null;
  try {
    var docs = dbFindByField(APP_SHEET_NAMES.DOCUMENT_RECORDS, 'record_id', recId, { useCache: false });
    var active = [];
    for (var i = 0; i < docs.length; i++) {
      var d = docs[i];
      if (!d) continue;
      if (String(d.team_code || '').toUpperCase() === tc && d.is_current === true) {
        active.push(d);
      }
    }
    if (!active.length) return null;
    active.sort(function (a, b) {
      var dv = (Number(b.doc_version) || 1) - (Number(a.doc_version) || 1);
      if (dv !== 0) return dv;
      return String(b.uploaded_at || '').localeCompare(String(a.uploaded_at || ''));
    });
    return active[0];
  } catch (e) {
    return null;
  }
}

/**
 * Menghidrasi record VERIFICATION_RECORDS dengan metadata dokumen aktif dari DOCUMENT_RECORDS
 * apabila kolom bukti di baris verifikasi belum sinkron / kosong (mencegah data loss & 'Belum ada bukti').
 * @param {?Object} existing
 * @return {?Object}
 */
function hydrateExistingVerificationWithActiveDoc_(existing) {
  if (!existing) return null;
  var activeDoc = findActiveDocumentForTeam_(existing.record_id, existing.team_code);
  if (!activeDoc) return existing;
  var hydrated = Object.assign({}, existing);
  if (!String(hydrated.active_document_id || '').trim() && activeDoc.document_id) {
    hydrated.active_document_id = String(activeDoc.document_id);
  }
  if (!String(hydrated.document_url || '').trim() && activeDoc.document_url) {
    hydrated.document_url = String(activeDoc.document_url);
  }
  if (!String(hydrated.fulfillment_method || '').trim() && activeDoc.storage_type) {
    hydrated.fulfillment_method = normalizeFulfillmentMethod(activeDoc.storage_type);
  }
  hydrated._activeDocument = activeDoc;
  return hydrated;
}

/**
 * Menerjemahkan kode aksi AUDIT_LOG menjadi label bahasa Indonesia baku.
 * @param {string} actionType
 * @return {string}
 */
function formatHistoryActionLabel_(actionType) {
  var map = {
    UPLOAD_DOCUMENT: 'Unggah Dokumen',
    REPLACE_DOCUMENT: 'Ganti Dokumen',
    REGISTER_DOCUMENT_LINK: 'Simpan Tautan/SIMPEG',
    VERIFY_UPDATE: 'Simpan Verifikasi',
    REQUEST_REVISION: 'Minta Perbaikan',
    RESUBMIT_VERIFICATION: 'Ajukan Ulang',
    FINALIZE_RECORD: 'Finalisasi Data',
    REOPEN_RECORD: 'Buka Kunci Darurat',
    REQUEST_REOPEN_RECORD: 'Permintaan Buka Kunci'
  };
  var key = String(actionType || '').toUpperCase();
  return map[key] || key || '-';
}

/**
 * Memastikan record proses induk tidak terkunci FINAL atau VOID.
 * @param {Object} record
 */
function assertRecordEditableForVerification_(record) {
  var status = String(record && record.record_status ? record.record_status : '').toUpperCase();
  if (status === APP_RECORD_STATUS.FINAL) {
    throw createApiException(
      API_ERROR_CODES.RECORD_FINALIZED_LOCKED,
      'Data pegawai ini sudah FINAL dan terkunci. Hubungi Admin/Super Admin untuk membuka kunci.',
      'recordId'
    );
  }
  if (status === APP_RECORD_STATUS.VOID) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Data pegawai berstatus VOID dan tidak dapat diverifikasi.',
      'recordId'
    );
  }
}

/**
 * Menerjemahkan kode status verifikasi / status record menjadi label bahasa Indonesia baku.
 * @param {string} code
 * @return {string}
 */
function formatHistoryStatusLabel_(code) {
  var key = String(code || '').trim().toUpperCase();
  if (!key) return '-';
  if (typeof APP_VERIFICATION_STATUS_LABELS !== 'undefined' && APP_VERIFICATION_STATUS_LABELS && APP_VERIFICATION_STATUS_LABELS[key]) {
    return APP_VERIFICATION_STATUS_LABELS[key];
  }
  var extra = {
    AKTIF: 'Aktif',
    SIAP_FINAL: 'Siap Finalisasi',
    FINAL: 'Final / Terkunci',
    REOPENED: 'Dibuka Kembali',
    VOID: 'Void'
  };
  return extra[key] || String(code);
}

/**
 * Mencatat jejak audit perubahan verifikasi & dokumen (best-effort tidak memutus transaksi utama).
 * Menggunakan kolom resmi AUDIT_LOG di DB_Schema.gs: old_value / new_value / process_type / period_id / field_name.
 */
function writeVerificationAuditLog_(actionType, entityType, entityId, nip, beforeObj, afterObj, session, notes) {
  try {
    var ts = formatWibTimestamp_();
    var actor = session || {};
    var auditId = (typeof generateDbEntityId === 'function')
      ? generateDbEntityId('AUDIT_LOG', { date: new Date() })
      : ('AUD-' + Date.now() + '-' + Math.floor(Math.random() * 1000));
    var b = beforeObj || null;
    var a = afterObj || null;
    var procType = String((a && a.process_type) || (b && b.process_type) || '');
    var periodId = String((a && a.period_id) || (b && b.period_id) || '');
    var fieldName = String((a && a.team_code) || (b && b.team_code) || (entityType === 'VERIFICATION_RECORDS' ? 'derived_status' : 'record_status'));
    dbInsertRow(APP_SHEET_NAMES.AUDIT_LOG, {
      audit_id: auditId,
      timestamp: ts,
      actor_username: String(actor.username || 'system'),
      actor_role: String(actor.roleCode || ''),
      action_type: String(actionType || 'VERIFY_UPDATE'),
      entity_type: String(entityType || 'VERIFICATION_RECORDS'),
      entity_id: String(entityId || ''),
      nip: String(nip || ''),
      process_type: procType,
      period_id: periodId,
      field_name: fieldName,
      old_value: b ? JSON.stringify(b) : '',
      new_value: a ? JSON.stringify(a) : '',
      reason: String(notes || '').substring(0, 500),
      request_id: String((actor && actor.requestId) || '')
    });
  } catch (e) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('[VERIF_AUDIT] Gagal menulis AUDIT_LOG:', e && e.message ? e.message : String(e));
    }
  }
}

/**
 * Membuat notifikasi internal (best-effort) saat revisi diminta atau pengajuan ulang/reopen dikirim.
 * Menggunakan kolom resmi NOTIFICATIONS di DB_Schema.gs.
 */
function createVerificationNotificationBestEffort_(recipientRole, recipientTeam, title, message, recordId, processType, extraOptions) {
  try {
    var extra = (extraOptions && typeof extraOptions === 'object') ? extraOptions : {};
    var eventType = String(extra.eventType || 'VERIFICATION_UPDATED').toUpperCase();
    var periodId = String(extra.periodId || '').trim().toUpperCase();
    if (typeof createSystemNotification_ === 'function') {
      var res = createSystemNotification_({
        recipientUsername: String(extra.recipientUsername || ''),
        recipientRole: String(recipientRole || ''),
        eventType: eventType,
        title: title,
        message: message,
        entityType: String(processType || 'VERIFICATION_RECORDS'),
        entityId: String(recordId || ''),
        periodId: periodId,
        teamCode: String(recipientTeam || '')
      });
      return Boolean(res && (res.created || res.deduplicated));
    }
    var ts = formatWibTimestamp_();
    var notifId = (typeof generateDbEntityId === 'function')
      ? generateDbEntityId('NOTIFICATION', { date: new Date() })
      : ('NTF-' + Date.now() + '-' + Math.floor(Math.random() * 1000));
    var teamPrefix = recipientTeam ? ('[' + String(recipientTeam).toUpperCase() + '] ') : '';
    dbInsertRow(APP_SHEET_NAMES.NOTIFICATIONS, {
      notification_id: notifId,
      recipient_username: String(extra.recipientUsername || ''),
      recipient_role: String(recipientRole || ''),
      event_type: eventType,
      title: String(title || '').substring(0, 120),
      message: (teamPrefix + String(message || '')).substring(0, 500),
      entity_type: String(processType || 'VERIFICATION_RECORDS'),
      entity_id: String(recordId || ''),
      period_id: periodId,
      is_read: false,
      read_at: '',
      created_at: ts
    });
    return true;
  } catch (e) {
    return false;
  }
}

/**
 * Menyelaraskan status record induk antara AKTIF/REOPENED <-> SIAP_FINAL (tanpa pernah menimpa FINAL/VOID).
 */
function syncParentRecordStatusIfNeeded_(parentInfo, progress, actorUsername, ts) {
  var rec = parentInfo.record;
  var curStatus = String(rec.record_status || '').toUpperCase();
  if (curStatus === APP_RECORD_STATUS.FINAL || curStatus === APP_RECORD_STATUS.VOID) {
    return curStatus;
  }
  var nextStatus = progress.readyForFinalization ? APP_RECORD_STATUS.SIAP_FINAL : (curStatus === APP_RECORD_STATUS.REOPENED ? APP_RECORD_STATUS.REOPENED : APP_RECORD_STATUS.AKTIF);
  if (nextStatus !== curStatus) {
    dbUpdateRow(parentInfo.sheetName, rec.record_id, {
      record_status: nextStatus,
      updated_at: ts,
      updated_by: actorUsername
    }, { incrementVersion: true });
    return nextStatus;
  }
  return curStatus;
}

/**
 * Menyimpan hasil verifikasi satu tim (Modul 7.1 & 7.4).
 */
function submitTeamVerification_(payload, session) {
  var p = payload || {};
  var actorUsername = String((session && session.username) || 'system');
  var actorRole = String((session && session.roleCode) || '').toUpperCase();
  var actorTeam = String((session && session.teamCode) || getTeamCodeForRole(actorRole) || '').toUpperCase();

  return withDbScriptLock(function () {
    var existing = findTargetVerificationRecord_(p);
    var recId = String(p.recordId || p.record_id || (existing && existing.record_id) || '').trim();
    var parentInfo = resolveProcessRecordAndSheet_(recId, p.processType || p.process_type);
    if (!parentInfo) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Data pegawai proses tidak ditemukan: ' + recId, 'recordId');
    }
    if (typeof assertMutablePeriodAndRecord === 'function' && parentInfo.record.period_id) {
      assertMutablePeriodAndRecord(session, { periodId: parentInfo.record.period_id, allowFinalizedRecord: true });
    }
    assertRecordEditableForVerification_(parentInfo.record);

    var teamCode = String(p.teamCode || p.team_code || (existing && existing.team_code) || '').trim().toUpperCase();
    if (!teamCode || !APP_VERIFIER_TEAMS[teamCode]) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Kode tim verifikator tidak valid.', 'teamCode');
    }

    // Double-check kepemilikan tim di level service (selain RBAC_Guard).
    if (isVerifierRole(actorRole) && actorTeam !== teamCode) {
      throw createApiException(
        API_ERROR_CODES.RBAC_COLUMN_FORBIDDEN,
        'Verifikator tim ' + actorTeam + ' tidak dapat mengubah verifikasi tim ' + teamCode + '.',
        'teamCode'
      );
    }

    if (!existing) {
      var tsInit = formatWibTimestamp_();
      ensureInitialVerificationRecordsForProcess_(parentInfo.record, parentInfo.processType, actorUsername, tsInit);
      existing = findTargetVerificationRecord_({ recordId: parentInfo.record.record_id, teamCode: teamCode });
    }
    existing = hydrateExistingVerificationWithActiveDoc_(existing);
    var activeDocMeta = (existing && existing._activeDocument) || null;
    var prevDerived = normalizeVerificationStatusCode(existing && existing.derived_status) || APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI;

    var expectedVer = p.expectedVersion !== undefined ? p.expectedVersion : p.expected_version;
    var validation = validateVerificationUpdatePayload(p, existing);
    if (!validation.valid) {
      throw createApiException(validation.errorCode || API_ERROR_CODES.VALIDATION_ERROR, validation.errors[0].message, validation.errors[0].field);
    }

    var norm = validation.normalized;
    var ts = formatWibTimestamp_();
    var beforeSnap = {
      team_code: teamCode,
      record_id: parentInfo.record.record_id,
      process_type: parentInfo.processType,
      period_id: parentInfo.record.period_id || '',
      derived_status: prevDerived,
      is_checked: existing.is_checked === true,
      fulfillment_method: existing.fulfillment_method || '',
      document_url: existing.document_url || '',
      active_document_id: existing.active_document_id || '',
      verification_notes: existing.verification_notes || ''
    };

    var patch = {
      is_checked: norm.isChecked,
      fulfillment_method: norm.fulfillmentMethod,
      active_document_id: norm.activeDocumentId,
      document_url: norm.documentUrl,
      needs_revision: norm.needsRevision,
      derived_status: norm.derivedStatus,
      verification_notes: norm.verificationNotes,
      verified_by: (norm.derivedStatus === APP_DERIVED_VERIFICATION_STATUS.TERVERIFIKASI
        || norm.derivedStatus === APP_DERIVED_VERIFICATION_STATUS.TIDAK_BERLAKU)
        ? actorUsername
        : (existing.verified_by || ''),
      verified_at: (norm.derivedStatus === APP_DERIVED_VERIFICATION_STATUS.TERVERIFIKASI
        || norm.derivedStatus === APP_DERIVED_VERIFICATION_STATUS.TIDAK_BERLAKU)
        ? ts
        : (existing.verified_at || ''),
      updated_at: ts,
      updated_by: actorUsername
    };

    var updatedRes = dbUpdateRow(APP_SHEET_NAMES.VERIFICATION_RECORDS, existing.verification_id, patch, {
      expectedVersion: expectedVer !== undefined && expectedVer !== null && expectedVer !== '' ? Number(expectedVer) : undefined,
      incrementVersion: true
    });
    var updated = (updatedRes && updatedRes.record) ? updatedRes.record : updatedRes;

    var allVer = dbFindByField(APP_SHEET_NAMES.VERIFICATION_RECORDS, 'record_id', parentInfo.record.record_id, { useCache: false });
    var progress = computeAggregateVerificationProgress_(allVer);
    var syncedRecordStatus = syncParentRecordStatusIfNeeded_(parentInfo, progress, actorUsername, ts);

    invalidateDbSheetCache(APP_SHEET_NAMES.VERIFICATION_RECORDS);
    invalidateDbSheetCache(APP_SHEET_NAMES.DOCUMENT_RECORDS);
    invalidateDbSheetCache(parentInfo.sheetName);

    var auditNotes = norm.verificationNotes;
    if (prevDerived === APP_DERIVED_VERIFICATION_STATUS.TERVERIFIKASI
      && norm.derivedStatus !== APP_DERIVED_VERIFICATION_STATUS.TERVERIFIKASI
      && (existing.active_document_id || existing.document_url)) {
      var preserveNote = 'Dokumen sebelumnya tetap dipertahankan di Riwayat Dokumen.';
      auditNotes = auditNotes ? (auditNotes + ' [' + preserveNote + ']') : preserveNote;
    }

    writeVerificationAuditLog_(
      norm.derivedStatus === APP_DERIVED_VERIFICATION_STATUS.PERLU_PERBAIKAN ? 'REQUEST_REVISION' : 'VERIFY_UPDATE',
      'VERIFICATION_RECORDS',
      existing.verification_id,
      parentInfo.record.nip,
      beforeSnap,
      {
        team_code: teamCode,
        record_id: parentInfo.record.record_id,
        process_type: parentInfo.processType,
        period_id: parentInfo.record.period_id || '',
        derived_status: updated.derived_status,
        is_checked: updated.is_checked === true,
        fulfillment_method: updated.fulfillment_method || '',
        document_url: updated.document_url || '',
        active_document_id: updated.active_document_id || '',
        original_filename: activeDocMeta ? (activeDocMeta.original_filename || '') : '',
        verification_notes: updated.verification_notes || ''
      },
      session,
      auditNotes
    );

    if (norm.derivedStatus === APP_DERIVED_VERIFICATION_STATUS.PERLU_PERBAIKAN) {
      var revTitle = 'Perlu Perbaikan Dokumen ' + (VERIFICATION_TEAM_DOCUMENT_LABELS[teamCode] || teamCode);
      var revMsg = 'Record ' + parentInfo.record.record_id + ' (' + parentInfo.record.nama + '): ' + norm.verificationNotes;
      var revOpts = { eventType: 'REVISION_REQUESTED', periodId: parentInfo.record.period_id || '' };
      createVerificationNotificationBestEffort_('TIM_MUKESRA', teamCode, revTitle, revMsg, parentInfo.record.record_id, parentInfo.processType, revOpts);
      createVerificationNotificationBestEffort_('ADMIN', teamCode, revTitle, revMsg, parentInfo.record.record_id, parentInfo.processType, revOpts);
      if (!isVerifierRole(actorRole) && typeof getVerifierRoleForTeam_ === 'function') {
        var teamRoleRev = getVerifierRoleForTeam_(teamCode);
        if (teamRoleRev) {
          createVerificationNotificationBestEffort_(teamRoleRev, teamCode, revTitle, revMsg, parentInfo.record.record_id, parentInfo.processType, revOpts);
        }
      }
    } else if (syncedRecordStatus === APP_RECORD_STATUS.SIAP_FINAL && String(parentInfo.record.record_status || '').toUpperCase() !== APP_RECORD_STATUS.SIAP_FINAL) {
      createVerificationNotificationBestEffort_(
        'TIM_MUKESRA',
        '',
        'Siap Finalisasi: ' + parentInfo.record.record_id,
        'Seluruh 6 tim selesai verifikasi untuk ' + parentInfo.record.nama + '.',
        parentInfo.record.record_id,
        parentInfo.processType,
        { eventType: 'VERIFICATION_UPDATED', periodId: parentInfo.record.period_id || '' }
      );
    } else if (!isVerifierRole(actorRole) && typeof getVerifierRoleForTeam_ === 'function') {
      var teamRoleUpd = getVerifierRoleForTeam_(teamCode);
      if (teamRoleUpd) {
        var updLabel = APP_VERIFICATION_STATUS_LABELS[norm.derivedStatus] || norm.derivedStatus;
        var updTitle = 'Pembaruan Verifikasi ' + (VERIFICATION_TEAM_DOCUMENT_LABELS[teamCode] || teamCode);
        var updMsg = 'Record ' + parentInfo.record.record_id + ' (' + parentInfo.record.nama + ') diperbarui ke status ' + updLabel + ' oleh ' + actorUsername + '.';
        createVerificationNotificationBestEffort_(
          teamRoleUpd,
          teamCode,
          updTitle,
          updMsg,
          parentInfo.record.record_id,
          parentInfo.processType,
          { eventType: 'VERIFICATION_UPDATED', periodId: parentInfo.record.period_id || '' }
        );
      }
    }

    return {
      verification: updated,
      activeDocument: activeDocMeta ? {
        document_id: activeDocMeta.document_id,
        original_filename: activeDocMeta.original_filename || '',
        doc_version: Number(activeDocMeta.doc_version) || 1,
        storage_type: activeDocMeta.storage_type || '',
        document_url: activeDocMeta.document_url || ''
      } : null,
      recordProgress: progress,
      recordStatus: syncedRecordStatus
    };
  });
}

/**
 * Menandai dokumen tim sebagai Perlu Perbaikan (wajib catatan minimal 3 karakter).
 */
function requestTeamRevision_(payload, session) {
  var p = payload || {};
  var notes = String(p.notes || p.verificationNotes || p.verification_notes || '').trim();
  if (notes.length < 3) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Catatan alasan perbaikan wajib diisi minimal 3 karakter.',
      'notes'
    );
  }
  var merged = Object.assign({}, p, {
    isChecked: false,
    needsRevision: true,
    verificationStatus: APP_DERIVED_VERIFICATION_STATUS.PERLU_PERBAIKAN,
    verificationNotes: notes
  });
  return submitTeamVerification_(merged, session);
}

/**
 * Mengajukan ulang verifikasi setelah dokumen/tautan diperbaiki (Modul 7.5).
 * Menjaga seluruh catatan lama di AUDIT_LOG (tidak menimpa histori).
 */
function resubmitTeamVerification_(payload, session) {
  var p = payload || {};
  var existing = findTargetVerificationRecord_(p);
  if (!existing) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Data verifikasi tidak ditemukan.', 'verificationId');
  }
  var curStatus = normalizeVerificationStatusCode(existing.derived_status);
  if (curStatus !== APP_DERIVED_VERIFICATION_STATUS.PERLU_PERBAIKAN && existing.needs_revision !== true) {
    throw createApiException(
      API_ERROR_CODES.INVALID_STATUS_COMBINATION,
      'Pengajuan ulang hanya berlaku untuk dokumen berstatus Perlu Perbaikan.',
      'verificationStatus'
    );
  }

  var actorUsername = String((session && session.username) || 'system');
  var actorRole = String((session && session.roleCode) || '').toUpperCase();
  var actorTeam = String((session && session.teamCode) || getTeamCodeForRole(actorRole) || '').toUpperCase();

  return withDbScriptLock(function () {
    var parentInfo = resolveProcessRecordAndSheet_(existing.record_id, p.processType || p.process_type);
    if (!parentInfo) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Data pegawai proses tidak ditemukan.', 'recordId');
    }
    if (typeof assertMutablePeriodAndRecord === 'function' && parentInfo.record.period_id) {
      assertMutablePeriodAndRecord(session, { periodId: parentInfo.record.period_id, allowFinalizedRecord: true });
    }
    assertRecordEditableForVerification_(parentInfo.record);

    var teamCode = String(existing.team_code || '').toUpperCase();
    if (isVerifierRole(actorRole) && actorTeam !== teamCode) {
      throw createApiException(
        API_ERROR_CODES.RBAC_COLUMN_FORBIDDEN,
        'Verifikator tim ' + actorTeam + ' tidak dapat mengajukan ulang tim ' + teamCode + '.',
        'teamCode'
      );
    }

    existing = hydrateExistingVerificationWithActiveDoc_(existing);
    var activeDocMeta = (existing && existing._activeDocument) || null;
    var prevDerived = normalizeVerificationStatusCode(existing.derived_status) || APP_DERIVED_VERIFICATION_STATUS.PERLU_PERBAIKAN;

    var method = normalizeFulfillmentMethod(p.fulfillmentMethod || p.fulfillment_method || existing.fulfillment_method);
    if (!method) {
      method = normalizeFulfillmentMethod(existing.fulfillment_method);
    }
    var incomingDocUrl = String(p.documentUrl !== undefined ? p.documentUrl : (p.document_url !== undefined ? p.document_url : '')).trim();
    var incomingDocId = String(p.activeDocumentId !== undefined ? p.activeDocumentId : (p.active_document_id !== undefined ? p.active_document_id : '')).trim();
    var docUrl = incomingDocUrl || String(existing.document_url || '').trim();
    var docId = incomingDocId || String(existing.active_document_id || '').trim();
    // Auto-derive status_dokumen (is_checked) = false saat resubmit mengembalikan status ke DALAM_PROSES.
    var keepChecked = false;
    var notes = String(p.verificationNotes || p.notes || '').trim() || 'Dokumen telah diperbaiki dan diajukan ulang.';

    if (docUrl && !(method === APP_FULFILLMENT_METHODS.SIMPEG && /^SIMPEG:\/\//i.test(docUrl)) && !isSafeVerificationUrl_(docUrl)) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'URL dokumen tidak aman atau tidak valid.', 'documentUrl');
    }

    var ts = formatWibTimestamp_();
    var beforeSnap = {
      team_code: teamCode,
      record_id: existing.record_id,
      process_type: parentInfo.processType,
      period_id: parentInfo.record.period_id || '',
      derived_status: prevDerived,
      is_checked: existing.is_checked === true,
      fulfillment_method: existing.fulfillment_method || '',
      document_url: existing.document_url || '',
      active_document_id: existing.active_document_id || '',
      verification_notes: existing.verification_notes || ''
    };

    var updatedRes = dbUpdateRow(APP_SHEET_NAMES.VERIFICATION_RECORDS, existing.verification_id, {
      is_checked: keepChecked,
      needs_revision: false,
      fulfillment_method: method,
      active_document_id: docId,
      document_url: docUrl,
      derived_status: APP_DERIVED_VERIFICATION_STATUS.DALAM_PROSES,
      verification_notes: notes,
      updated_at: ts,
      updated_by: actorUsername
    }, {
      expectedVersion: p.expectedVersion !== undefined ? Number(p.expectedVersion) : undefined,
      incrementVersion: true
    });
    var updated = (updatedRes && updatedRes.record) ? updatedRes.record : updatedRes;

    var allVer = dbFindByField(APP_SHEET_NAMES.VERIFICATION_RECORDS, 'record_id', existing.record_id, { useCache: false });
    var progress = computeAggregateVerificationProgress_(allVer);
    var syncedRecordStatus = syncParentRecordStatusIfNeeded_(parentInfo, progress, actorUsername, ts);

    invalidateDbSheetCache(APP_SHEET_NAMES.VERIFICATION_RECORDS);
    invalidateDbSheetCache(APP_SHEET_NAMES.DOCUMENT_RECORDS);
    invalidateDbSheetCache(parentInfo.sheetName);

    writeVerificationAuditLog_(
      'RESUBMIT_VERIFICATION',
      'VERIFICATION_RECORDS',
      existing.verification_id,
      parentInfo.record.nip,
      beforeSnap,
      {
        team_code: teamCode,
        record_id: existing.record_id,
        process_type: parentInfo.processType,
        period_id: parentInfo.record.period_id || '',
        derived_status: updated.derived_status,
        is_checked: updated.is_checked === true,
        fulfillment_method: updated.fulfillment_method || '',
        document_url: updated.document_url || '',
        active_document_id: updated.active_document_id || '',
        original_filename: activeDocMeta ? (activeDocMeta.original_filename || '') : '',
        verification_notes: updated.verification_notes || ''
      },
      session,
      notes
    );

    var resubTitle = 'Pengajuan Ulang Verifikasi ' + (VERIFICATION_TEAM_DOCUMENT_LABELS[teamCode] || teamCode);
    var resubMsg = 'Record ' + existing.record_id + ' (' + parentInfo.record.nama + ') diajukan ulang: ' + notes;
    var resubOpts = { eventType: 'VERIFICATION_UPDATED', periodId: parentInfo.record.period_id || '' };
    createVerificationNotificationBestEffort_('TIM_MUKESRA', teamCode, resubTitle, resubMsg, existing.record_id, parentInfo.processType, resubOpts);
    if (typeof getVerifierRoleForTeam_ === 'function') {
      var teamRoleResub = getVerifierRoleForTeam_(teamCode);
      if (teamRoleResub) {
        createVerificationNotificationBestEffort_(teamRoleResub, teamCode, resubTitle, resubMsg, existing.record_id, parentInfo.processType, resubOpts);
      }
    }

    return {
      verification: updated,
      activeDocument: activeDocMeta ? {
        document_id: activeDocMeta.document_id,
        original_filename: activeDocMeta.original_filename || '',
        doc_version: Number(activeDocMeta.doc_version) || 1,
        storage_type: activeDocMeta.storage_type || '',
        document_url: activeDocMeta.document_url || ''
      } : null,
      recordProgress: progress,
      recordStatus: syncedRecordStatus
    };
  });
}

/**
 * Mengambil riwayat lengkap perubahan verifikasi & catatan perbaikan dari AUDIT_LOG.
 */
function getVerificationHistoryForRecord_(recordId, teamCode) {
  var cleanId = String(recordId || '').trim();
  if (!cleanId) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'recordId wajib diisi.', 'recordId');
  }
  var cleanTeam = String(teamCode || '').trim().toUpperCase();
  var logs = dbFindAll(APP_SHEET_NAMES.AUDIT_LOG, { useCache: false });
  var verRows = dbFindByField(APP_SHEET_NAMES.VERIFICATION_RECORDS, 'record_id', cleanId, { useCache: false });
  var verIdSet = {};
  for (var v = 0; v < verRows.length; v++) {
    if (!cleanTeam || String(verRows[v].team_code || '').toUpperCase() === cleanTeam) {
      verIdSet[String(verRows[v].verification_id)] = String(verRows[v].team_code || '').toUpperCase();
    }
  }

  var items = [];
  for (var i = 0; i < logs.length; i++) {
    var row = logs[i];
    if (!row) continue;
    var eid = String(row.entity_id || '');
    var matchEntity = (eid === cleanId && !cleanTeam) || Object.prototype.hasOwnProperty.call(verIdSet, eid);
    if (!matchEntity) continue;
    var act = String(row.action_type || '').toUpperCase();
    if (['VERIFY_UPDATE', 'REQUEST_REVISION', 'RESUBMIT_VERIFICATION', 'FINALIZE_RECORD', 'REOPEN_RECORD', 'REQUEST_REOPEN_RECORD', 'UPLOAD_DOCUMENT', 'REGISTER_DOCUMENT_LINK', 'REPLACE_DOCUMENT'].indexOf(act) === -1) {
      continue;
    }
    var before = {};
    var after = {};
    var rawBefore = row.old_value !== undefined && row.old_value !== '' ? row.old_value : (row.before_json || '');
    var rawAfter = row.new_value !== undefined && row.new_value !== '' ? row.new_value : (row.after_json || '');
    if (rawBefore) {
      try { before = typeof rawBefore === 'string' ? JSON.parse(rawBefore) : rawBefore; } catch (e1) { before = { derived_status: String(rawBefore) }; }
    }
    if (rawAfter) {
      try { after = typeof rawAfter === 'string' ? JSON.parse(rawAfter) : rawAfter; } catch (e2) { after = { derived_status: String(rawAfter) }; }
    }
    var oldStatusCode = before.derived_status || before.record_status || '';
    var newStatusCode = after.derived_status || after.record_status || '';
    items.push({
      auditId: row.audit_id,
      timestamp: row.timestamp,
      actor: row.actor_username || '-',
      actorRole: row.actor_role || '',
      actionType: act,
      actionLabel: formatHistoryActionLabel_(act),
      teamCode: verIdSet[eid] || after.team_code || before.team_code || '',
      oldStatus: oldStatusCode,
      newStatus: newStatusCode,
      oldStatusLabel: formatHistoryStatusLabel_(oldStatusCode),
      newStatusLabel: formatHistoryStatusLabel_(newStatusCode),
      hasStatusTransition: Boolean(oldStatusCode || newStatusCode),
      method: after.fulfillment_method || before.fulfillment_method || '',
      originalFilename: after.original_filename || '',
      documentUrl: after.document_url || '',
      documentId: after.active_document_id || after.document_id || '',
      notes: row.reason || after.verification_notes || ''
    });
  }

  items.sort(function (a, b) {
    return String(b.timestamp || '').localeCompare(String(a.timestamp || ''));
  });
  return items;
}
