/**
 * @fileoverview Finalisasi (penguncian FINAL), permintaan buka kunci, dan buka kunci darurat
 * (reopen) dengan alasan wajib serta pencatatan penuh di AUDIT_LOG.
 *
 * Fase 7 — Verification & Document Management · Modul 7.6 (Finalisasi dan Penguncian Data)
 * Prinsip:
 * - Zero akses langsung ke SpreadsheetApp, DriveApp, CacheService, atau LockService.
 */

/**
 * Mengunci record menjadi FINAL bila seluruh tim verifikator telah Terverifikasi atau Tidak Berlaku.
 */
function finalizeProcessRecord_(payload, session) {
  var p = payload || {};
  var recId = String(p.recordId || p.record_id || '').trim();
  if (!recId) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'recordId wajib diisi.', 'recordId');
  }
  var actorUsername = String((session && session.username) || 'system');

  return withDbScriptLock(function () {
    var parentInfo = resolveProcessRecordAndSheet_(recId, p.processType || p.process_type);
    if (!parentInfo) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Data pegawai tidak ditemukan: ' + recId, 'recordId');
    }
    var rec = parentInfo.record;
    if (typeof assertMutablePeriodAndRecord === 'function' && rec.period_id) {
      assertMutablePeriodAndRecord(session, { periodId: rec.period_id, allowFinalizedRecord: true });
    }
    var curStatus = String(rec.record_status || '').toUpperCase();
    if (curStatus === APP_RECORD_STATUS.FINAL) {
      throw createApiException(API_ERROR_CODES.RECORD_FINALIZED_LOCKED, 'Data sudah berstatus FINAL dan terkunci.', 'recordId');
    }
    if (curStatus === APP_RECORD_STATUS.VOID) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Data berstatus VOID tidak dapat difinalisasi.', 'recordId');
    }

    var verRows = dbFindByField(APP_SHEET_NAMES.VERIFICATION_RECORDS, 'record_id', rec.record_id, { useCache: false });
    var progress = computeAggregateVerificationProgress_(verRows);
    if (!progress.readyForFinalization) {
      var incomplete = [];
      for (var i = 0; i < verRows.length; i++) {
        var v = verRows[i];
        var ds = normalizeVerificationStatusCode(v.derived_status);
        if (ds !== APP_DERIVED_VERIFICATION_STATUS.TERVERIFIKASI && ds !== APP_DERIVED_VERIFICATION_STATUS.TIDAK_BERLAKU) {
          incomplete.push(String(v.team_code || '') + ' (' + (APP_VERIFICATION_STATUS_LABELS[ds] || ds) + ')');
        }
      }
      throw createApiException(
        API_ERROR_CODES.INVALID_STATUS_COMBINATION,
        'Belum semua tim selesai verifikasi. Tim yang belum lengkap: ' + (incomplete.length ? incomplete.join(', ') : 'baris verifikasi belum terbentuk') + '.',
        'recordId'
      );
    }

    var ts = formatWibTimestamp_();
    var beforeSnap = { record_status: rec.record_status, finalized_at: rec.finalized_at || '', finalized_by: rec.finalized_by || '' };
    var updatedRes = dbUpdateRow(parentInfo.sheetName, rec.record_id, {
      record_status: APP_RECORD_STATUS.FINAL,
      finalized_at: ts,
      finalized_by: actorUsername,
      updated_at: ts,
      updated_by: actorUsername
    }, {
      expectedVersion: p.expectedVersion !== undefined ? Number(p.expectedVersion) : undefined,
      incrementVersion: true
    });
    var updated = (updatedRes && updatedRes.record) ? updatedRes.record : updatedRes;

    invalidateDbSheetCache(parentInfo.sheetName);
    invalidateDbSheetCache(APP_SHEET_NAMES.VERIFICATION_RECORDS);

    writeVerificationAuditLog_(
      'FINALIZE_RECORD',
      parentInfo.sheetName,
      rec.record_id,
      rec.nip,
      beforeSnap,
      { record_status: updated.record_status, finalized_at: ts, finalized_by: actorUsername },
      session,
      'Finalisasi & penguncian data (' + progress.completedCount + '/' + progress.totalTeams + ' tim selesai).'
    );

    var lockOpts = { eventType: 'RECORD_LOCKED', periodId: rec.period_id || '' };
    createVerificationNotificationBestEffort_(
      'TIM_MUKESRA',
      '',
      'Data Dikunci (FINAL): ' + rec.record_id,
      'Record ' + rec.record_id + ' (' + (rec.nama || '-') + ') telah difinalisasi oleh ' + actorUsername + '.',
      rec.record_id,
      parentInfo.processType,
      lockOpts
    );
    createVerificationNotificationBestEffort_(
      'ADMIN',
      '',
      'Data Dikunci (FINAL): ' + rec.record_id,
      'Record ' + rec.record_id + ' (' + (rec.nama || '-') + ') telah difinalisasi oleh ' + actorUsername + '.',
      rec.record_id,
      parentInfo.processType,
      lockOpts
    );

    return { record: updated, recordProgress: progress };
  });
}

/**
 * Permintaan buka kunci record FINAL dari TIM_MUKESRA ke Admin/Super Admin.
 */
function requestReopenProcessRecord_(payload, session) {
  var p = payload || {};
  var recId = String(p.recordId || p.record_id || '').trim();
  var reason = String(p.reason || '').trim();
  if (!recId) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'recordId wajib diisi.', 'recordId');
  }
  if (reason.length < 5) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Alasan permintaan buka kunci wajib minimal 5 karakter.', 'reason');
  }
  var parentInfo = resolveProcessRecordAndSheet_(recId, p.processType || p.process_type);
  if (!parentInfo) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Data pegawai tidak ditemukan: ' + recId, 'recordId');
  }
  if (String(parentInfo.record.record_status || '').toUpperCase() !== APP_RECORD_STATUS.FINAL) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Permintaan buka kunci hanya berlaku untuk data berstatus FINAL.', 'recordId');
  }

  writeVerificationAuditLog_(
    'REQUEST_REOPEN_RECORD',
    parentInfo.sheetName,
    parentInfo.record.record_id,
    parentInfo.record.nip,
    { record_status: parentInfo.record.record_status },
    { record_status: parentInfo.record.record_status, requested_reason: reason },
    session,
    reason
  );

  var notified = createVerificationNotificationBestEffort_(
    'ADMIN',
    '',
    'Permintaan Buka Kunci Record ' + parentInfo.record.record_id,
    'Alasan: ' + reason,
    parentInfo.record.record_id,
    parentInfo.processType,
    { eventType: 'RECORD_REOPENED', periodId: parentInfo.record.period_id || '' }
  );

  return { notificationCreated: notified, recordId: parentInfo.record.record_id };
}

/**
 * Membuka kunci darurat (REOPEN) record FINAL oleh ADMIN / SUPER_ADMIN dengan alasan wajib.
 */
function reopenProcessRecord_(payload, session) {
  var p = payload || {};
  var actorRole = String((session && session.roleCode) || '').toUpperCase();
  if (actorRole !== APP_ROLES.ADMIN && actorRole !== APP_ROLES.SUPER_ADMIN) {
    throw createApiException(
      API_ERROR_CODES.RBAC_FORBIDDEN,
      'Hanya Admin atau Super Admin yang berwenang membuka kunci data FINAL.',
      'roleCode'
    );
  }
  var recId = String(p.recordId || p.record_id || '').trim();
  var reason = String(p.reason || p.reopenReason || p.reopen_reason || '').trim();
  if (!recId) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'recordId wajib diisi.', 'recordId');
  }
  if (reason.length < 5) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Alasan buka kunci wajib diisi minimal 5 karakter.', 'reason');
  }
  var actorUsername = String((session && session.username) || 'system');

  return withDbScriptLock(function () {
    var parentInfo = resolveProcessRecordAndSheet_(recId, p.processType || p.process_type);
    if (!parentInfo) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Data pegawai tidak ditemukan: ' + recId, 'recordId');
    }
    var rec = parentInfo.record;
    if (typeof assertMutablePeriodAndRecord === 'function' && rec.period_id) {
      assertMutablePeriodAndRecord(session, { periodId: rec.period_id, allowFinalizedRecord: true });
    }
    if (String(rec.record_status || '').toUpperCase() !== APP_RECORD_STATUS.FINAL) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Hanya data berstatus FINAL yang dapat dibuka kuncinya.', 'recordId');
    }

    var ts = formatWibTimestamp_();
    var beforeSnap = { record_status: rec.record_status, finalized_at: rec.finalized_at || '', finalized_by: rec.finalized_by || '' };
    var updatedRes = dbUpdateRow(parentInfo.sheetName, rec.record_id, {
      record_status: APP_RECORD_STATUS.REOPENED,
      reopen_reason: reason,
      updated_at: ts,
      updated_by: actorUsername
    }, {
      expectedVersion: p.expectedVersion !== undefined ? Number(p.expectedVersion) : undefined,
      incrementVersion: true
    });
    var updated = (updatedRes && updatedRes.record) ? updatedRes.record : updatedRes;

    invalidateDbSheetCache(parentInfo.sheetName);
    invalidateDbSheetCache(APP_SHEET_NAMES.VERIFICATION_RECORDS);

    writeVerificationAuditLog_(
      'REOPEN_RECORD',
      parentInfo.sheetName,
      rec.record_id,
      rec.nip,
      beforeSnap,
      { record_status: updated.record_status, reopen_reason: reason },
      session,
      reason
    );

    createVerificationNotificationBestEffort_(
      'TIM_MUKESRA',
      '',
      'Kunci Dibuka Kembali: ' + rec.record_id,
      'Record ' + rec.record_id + ' dibuka kembali oleh ' + actorUsername + '. Alasan: ' + reason,
      rec.record_id,
      parentInfo.processType,
      { eventType: 'RECORD_REOPENED', periodId: rec.period_id || '' }
    );

    return { record: updated };
  });
}
