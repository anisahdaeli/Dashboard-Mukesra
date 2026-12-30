/**
 * @fileoverview Service & registrasi route API pengelolaan dokumen privat (upload, link, SIMPEG,
 * replace soft-archive, dan histori dokumen).
 *
 * Fase 7 — Verification & Document Management · Modul 7.3 (Upload & Penyimpanan Dokumen)
 * Prinsip: Zero akses langsung ke SpreadsheetApp atau DriveApp.
 */

/**
 * Mendaftarkan seluruh endpoint dokumen pada App_Router.gs.
 */
function registerDocumentRoutes() {
  registerApiRoute('uploadDocument', {
    requiresAuth: true,
    override: true,
    description: 'Mengunggah dokumen PDF/JPG/JPEG/PNG (maks 10 MB) ke Google Drive privat.',
    handler: handleUploadDocument_
  });

  registerApiRoute('registerDocumentLink', {
    requiresAuth: true,
    override: true,
    description: 'Mendaftarkan bukti dokumen metode LINK (http/https) atau referensi SIMPEG.',
    handler: handleRegisterDocumentLink_
  });

  registerApiRoute('replaceDocument', {
    requiresAuth: true,
    override: true,
    description: 'Mengganti dokumen aktif dan men-soft-archive versi lama tanpa hapus permanen.',
    handler: handleReplaceDocument_
  });

  registerApiRoute('getDocumentHistory', {
    requiresAuth: true,
    resource: 'DOCUMENTS',
    permissionAction: 'VIEW',
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Mengambil histori versi dokumen (aktif & arsip) untuk pengguna terautentikasi.',
    handler: handleGetDocumentHistory_
  });
}

function buildDefaultDocTypeForTeam_(teamCode, processType) {
  var tc = String(teamCode || '').toUpperCase();
  if (tc === 'BMNP') return 'DOC_BMN';
  if (tc === 'INSPEKTORAT') return 'DOC_TEMUAN';
  if (tc === 'BPK') return 'DOC_TGR';
  if (tc === 'PUSDATIN') return 'DOC_LAPTOP';
  if (tc === 'BKPUK') return 'DOC_KENDARAAN';
  if (tc === 'BAGIAN_GAJI') return 'DOC_SKPP';
  if (String(processType || '').toUpperCase() === 'MUTASI') return 'SK_MUTASI';
  if (String(processType || '').toUpperCase() === 'KP') return 'SK_KP';
  return 'DOC_BMN';
}

function linkDocumentToVerification_(parentInfo, teamCode, docRecord, method, actorUsername, ts) {
  var tc = String(teamCode || '').toUpperCase();
  if (!tc || !APP_VERIFIER_TEAMS[tc]) return null;
  var ver = findTargetVerificationRecord_({ recordId: parentInfo.record.record_id, teamCode: tc });
  if (!ver && typeof ensureInitialVerificationRecordsForProcess_ === 'function') {
    ensureInitialVerificationRecordsForProcess_(parentInfo.record, parentInfo.processType, actorUsername, ts);
    ver = findTargetVerificationRecord_({ recordId: parentInfo.record.record_id, teamCode: tc });
  }
  if (!ver) return null;
  var prevStatus = normalizeVerificationStatusCode(ver.derived_status) || APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI;
  var nextStatus = prevStatus;
  if (nextStatus === APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI) {
    nextStatus = APP_DERIVED_VERIFICATION_STATUS.DALAM_PROSES;
  }
  var updatedRes = dbUpdateRow(APP_SHEET_NAMES.VERIFICATION_RECORDS, ver.verification_id, {
    fulfillment_method: method,
    active_document_id: docRecord.document_id,
    document_url: docRecord.document_url,
    derived_status: nextStatus,
    updated_at: ts,
    updated_by: actorUsername
  }, { incrementVersion: true });
  var updated = (updatedRes && updatedRes.record) ? updatedRes.record : updatedRes;
  return {
    verification: updated,
    previousStatus: prevStatus,
    nextStatus: nextStatus
  };
}

function executeDocumentUploadCore_(payload, session, previousDocId, auditAction) {
  var p = payload || {};
  var actorUsername = String((session && session.username) || 'system');
  var actorRole = String((session && session.roleCode) || '').toUpperCase();
  var actorTeam = String((session && session.teamCode) || getTeamCodeForRole(actorRole) || '').toUpperCase();

  var decoded = validateAndDecodeDocumentUpload_(p);

  return withDbScriptLock(function () {
    var recId = String(p.recordId || p.record_id || '').trim();
    var parentInfo = resolveProcessRecordAndSheet_(recId, p.processType || p.process_type);
    if (!parentInfo) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Data pegawai proses tidak ditemukan: ' + recId, 'recordId');
    }
    if (typeof assertMutablePeriodAndRecord === 'function' && parentInfo.record.period_id) {
      assertMutablePeriodAndRecord(session, { periodId: parentInfo.record.period_id, allowFinalizedRecord: true });
    }
    assertRecordEditableForVerification_(parentInfo.record);

    var teamCode = String(p.teamCode || p.team_code || actorTeam || '').trim().toUpperCase();
    if (isVerifierRole(actorRole) && actorTeam && teamCode && actorTeam !== teamCode) {
      throw createApiException(
        API_ERROR_CODES.RBAC_COLUMN_FORBIDDEN,
        'Verifikator tim ' + actorTeam + ' dilarang mengunggah dokumen untuk tim ' + teamCode + '.',
        'teamCode'
      );
    }

    var docTypeCode = String(p.documentTypeCode || p.document_type_code || buildDefaultDocTypeForTeam_(teamCode, parentInfo.processType)).trim().toUpperCase();
    var periodYear = String(parentInfo.record.period_id || '').match(/^PRD-(\d{4})-/)
      ? String(parentInfo.record.period_id).substring(4, 8)
      : String(new Date().getFullYear());
    var nipFolder = String(parentInfo.record.nip || parentInfo.record.record_id);
    var ts = formatWibTimestamp_();
    var storedName = [parentInfo.processType, teamCode || 'SK', nipFolder, Date.now(), decoded.filename].join('_');

    var uploaded = uploadBlobToPrivateDrive_(
      decoded.bytes,
      decoded.mimeType,
      storedName,
      [parentInfo.processType, teamCode || 'MUKESRA', periodYear, nipFolder]
    );

    var saved = insertDocumentRecordAndArchivePrevious_({
      record_id: parentInfo.record.record_id,
      verification_id: String(p.verificationId || p.verification_id || ''),
      period_id: parentInfo.record.period_id || '',
      process_type: parentInfo.processType,
      team_code: teamCode,
      document_type_code: docTypeCode,
      storage_type: APP_FULFILLMENT_METHODS.UNGGAH,
      drive_file_id: uploaded.driveFileId,
      document_url: uploaded.documentUrl,
      original_filename: decoded.filename,
      stored_filename: storedName,
      mime_type: decoded.mimeType,
      file_size_bytes: decoded.fileSizeBytes
    }, previousDocId, actorUsername, ts);

    var linkRes = linkDocumentToVerification_(parentInfo, teamCode, saved.newDocument, APP_FULFILLMENT_METHODS.UNGGAH, actorUsername, ts);
    var updatedVer = linkRes ? linkRes.verification : null;
    var prevStatus = linkRes ? linkRes.previousStatus : APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI;
    var nextStatus = linkRes ? linkRes.nextStatus : APP_DERIVED_VERIFICATION_STATUS.DALAM_PROSES;

    invalidateDbSheetCache(APP_SHEET_NAMES.DOCUMENT_RECORDS);
    invalidateDbSheetCache(APP_SHEET_NAMES.VERIFICATION_RECORDS);
    invalidateDbSheetCache(parentInfo.sheetName);

    writeVerificationAuditLog_(
      auditAction || 'UPLOAD_DOCUMENT',
      'VERIFICATION_RECORDS',
      (updatedVer && updatedVer.verification_id) || parentInfo.record.record_id,
      parentInfo.record.nip,
      {
        team_code: teamCode,
        process_type: parentInfo.processType,
        period_id: parentInfo.record.period_id || '',
        derived_status: prevStatus,
        active_document_id: saved.archivedDocumentId || ''
      },
      {
        team_code: teamCode,
        process_type: parentInfo.processType,
        period_id: parentInfo.record.period_id || '',
        derived_status: nextStatus,
        document_id: saved.newDocument.document_id,
        active_document_id: saved.newDocument.document_id,
        original_filename: saved.newDocument.original_filename || decoded.filename,
        doc_version: saved.newDocument.doc_version || 1,
        document_url: saved.newDocument.document_url,
        fulfillment_method: APP_FULFILLMENT_METHODS.UNGGAH,
        folder_path: uploaded.folderPath
      },
      session,
      'Unggah dokumen privat: ' + decoded.filename
    );

    if (typeof createSystemNotification_ === 'function') {
      var upTitle = (auditAction === 'REPLACE_DOCUMENT' ? 'Pembaruan Dokumen ' : 'Dokumen Baru Diunggah ') + (teamCode || 'SK');
      var upMsg = 'File "' + decoded.filename + '" untuk ' + parentInfo.record.record_id + ' (' + (parentInfo.record.nama || '-') + ') diunggah oleh ' + actorUsername + '.';
      createSystemNotification_({
        recipientRole: 'TIM_MUKESRA',
        eventType: 'DOCUMENT_UPLOADED',
        title: upTitle,
        message: upMsg,
        entityType: parentInfo.processType,
        entityId: parentInfo.record.record_id,
        periodId: parentInfo.record.period_id || '',
        teamCode: teamCode
      });
      if (!isVerifierRole(actorRole) && teamCode && typeof getVerifierRoleForTeam_ === 'function') {
        var teamRoleUp = getVerifierRoleForTeam_(teamCode);
        if (teamRoleUp) {
          createSystemNotification_({
            recipientRole: teamRoleUp,
            eventType: 'DOCUMENT_UPLOADED',
            title: upTitle,
            message: upMsg,
            entityType: parentInfo.processType,
            entityId: parentInfo.record.record_id,
            periodId: parentInfo.record.period_id || '',
            teamCode: teamCode
          });
        }
      }
    }

    return {
      document: saved.newDocument,
      newDocument: saved.newDocument,
      archivedDocumentId: saved.archivedDocumentId,
      verification: updatedVer
    };
  });
}

function executeRegisterLinkCore_(payload, session, previousDocId, auditAction) {
  var p = payload || {};
  var actorUsername = String((session && session.username) || 'system');
  var actorRole = String((session && session.roleCode) || '').toUpperCase();
  var actorTeam = String((session && session.teamCode) || getTeamCodeForRole(actorRole) || '').toUpperCase();
  var method = normalizeFulfillmentMethod(p.fulfillmentMethod || p.fulfillment_method || APP_FULFILLMENT_METHODS.LINK);
  if (method !== APP_FULFILLMENT_METHODS.LINK && method !== APP_FULFILLMENT_METHODS.SIMPEG) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Metode penautan harus LINK atau SIMPEG.', 'fulfillmentMethod');
  }

  var rawUrl = String(p.url || p.documentUrl || p.document_url || '').trim();
  var simpegRef = String(p.simpegReference || p.simpeg_reference || '').trim();
  var effectiveUrl = '';
  if (method === APP_FULFILLMENT_METHODS.LINK) {
    effectiveUrl = validateExternalDocumentLink_(rawUrl);
  } else {
    if (rawUrl) {
      effectiveUrl = validateExternalDocumentLink_(rawUrl);
    } else {
      effectiveUrl = 'SIMPEG://' + (simpegRef || 'TERKONFIRMASI');
    }
  }

  return withDbScriptLock(function () {
    var recId = String(p.recordId || p.record_id || '').trim();
    var parentInfo = resolveProcessRecordAndSheet_(recId, p.processType || p.process_type);
    if (!parentInfo) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Data pegawai proses tidak ditemukan: ' + recId, 'recordId');
    }
    if (typeof assertMutablePeriodAndRecord === 'function' && parentInfo.record.period_id) {
      assertMutablePeriodAndRecord(session, { periodId: parentInfo.record.period_id, allowFinalizedRecord: true });
    }
    assertRecordEditableForVerification_(parentInfo.record);

    var teamCode = String(p.teamCode || p.team_code || actorTeam || '').trim().toUpperCase();
    if (isVerifierRole(actorRole) && actorTeam && teamCode && actorTeam !== teamCode) {
      throw createApiException(
        API_ERROR_CODES.RBAC_COLUMN_FORBIDDEN,
        'Verifikator tim ' + actorTeam + ' dilarang menautkan dokumen untuk tim ' + teamCode + '.',
        'teamCode'
      );
    }

    var docTypeCode = String(p.documentTypeCode || p.document_type_code || buildDefaultDocTypeForTeam_(teamCode, parentInfo.processType)).trim().toUpperCase();
    var ts = formatWibTimestamp_();
    var saved = insertDocumentRecordAndArchivePrevious_({
      record_id: parentInfo.record.record_id,
      verification_id: String(p.verificationId || p.verification_id || ''),
      period_id: parentInfo.record.period_id || '',
      process_type: parentInfo.processType,
      team_code: teamCode,
      document_type_code: docTypeCode,
      storage_type: method,
      drive_file_id: '',
      document_url: effectiveUrl,
      original_filename: method === APP_FULFILLMENT_METHODS.SIMPEG ? (simpegRef || 'Referensi SIMPEG') : '',
      stored_filename: '',
      mime_type: '',
      file_size_bytes: 0
    }, previousDocId, actorUsername, ts);

    var linkRes = linkDocumentToVerification_(parentInfo, teamCode, saved.newDocument, method, actorUsername, ts);
    var updatedVer = linkRes ? linkRes.verification : null;
    var prevStatus = linkRes ? linkRes.previousStatus : APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI;
    var nextStatus = linkRes ? linkRes.nextStatus : APP_DERIVED_VERIFICATION_STATUS.DALAM_PROSES;

    invalidateDbSheetCache(APP_SHEET_NAMES.DOCUMENT_RECORDS);
    invalidateDbSheetCache(APP_SHEET_NAMES.VERIFICATION_RECORDS);
    invalidateDbSheetCache(parentInfo.sheetName);

    writeVerificationAuditLog_(
      auditAction || 'REGISTER_DOCUMENT_LINK',
      'VERIFICATION_RECORDS',
      (updatedVer && updatedVer.verification_id) || parentInfo.record.record_id,
      parentInfo.record.nip,
      {
        team_code: teamCode,
        process_type: parentInfo.processType,
        period_id: parentInfo.record.period_id || '',
        derived_status: prevStatus,
        active_document_id: saved.archivedDocumentId || ''
      },
      {
        team_code: teamCode,
        process_type: parentInfo.processType,
        period_id: parentInfo.record.period_id || '',
        derived_status: nextStatus,
        document_id: saved.newDocument.document_id,
        active_document_id: saved.newDocument.document_id,
        original_filename: saved.newDocument.original_filename || '',
        doc_version: saved.newDocument.doc_version || 1,
        document_url: effectiveUrl,
        fulfillment_method: method
      },
      session,
      'Penautan bukti ' + (method === APP_FULFILLMENT_METHODS.LINK ? 'Tautan' : method)
    );

    if (typeof createSystemNotification_ === 'function') {
      var lnTitle = (auditAction === 'REPLACE_DOCUMENT' ? 'Pembaruan Bukti ' : 'Bukti Baru Ditautkan ') + (teamCode || 'SK');
      var lnMsg = 'Bukti metode ' + method + ' untuk ' + parentInfo.record.record_id + ' (' + (parentInfo.record.nama || '-') + ') disimpan oleh ' + actorUsername + '.';
      createSystemNotification_({
        recipientRole: 'TIM_MUKESRA',
        eventType: 'DOCUMENT_UPLOADED',
        title: lnTitle,
        message: lnMsg,
        entityType: parentInfo.processType,
        entityId: parentInfo.record.record_id,
        periodId: parentInfo.record.period_id || '',
        teamCode: teamCode
      });
    }

    return {
      document: saved.newDocument,
      newDocument: saved.newDocument,
      archivedDocumentId: saved.archivedDocumentId,
      verification: updatedVer
    };
  });
}

function handleUploadDocument_(context) {
  var res = executeDocumentUploadCore_(context.payload, context.session, null, 'UPLOAD_DOCUMENT');
  return createApiSuccessResponse(res, 'Dokumen berhasil diunggah ke Google Drive privat.', null, context.requestId);
}

function handleRegisterDocumentLink_(context) {
  var res = executeRegisterLinkCore_(context.payload, context.session, null, 'REGISTER_DOCUMENT_LINK');
  return createApiSuccessResponse(res, 'Tautan / referensi dokumen berhasil disimpan.', null, context.requestId);
}

function handleReplaceDocument_(context) {
  var p = (context && context.payload) || {};
  var prevId = String(p.previousDocumentId || p.previous_document_id || '').trim();
  if (!prevId) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'previousDocumentId wajib diisi.', 'previousDocumentId');
  }
  var hasFile = Boolean(String(p.base64Content || p.base64_content || '').trim());
  var res = hasFile
    ? executeDocumentUploadCore_(p, context.session, prevId, 'REPLACE_DOCUMENT')
    : executeRegisterLinkCore_(p, context.session, prevId, 'REPLACE_DOCUMENT');
  return createApiSuccessResponse(res, 'Dokumen berhasil diganti dan versi lama diarsipkan.', null, context.requestId);
}

function handleGetDocumentHistory_(context) {
  assertCanAccessDocument_(context.session);
  var p = (context && context.payload) || {};
  var items = listDocumentHistoryForRecord_(p.recordId || p.record_id, p.teamCode || p.team_code);
  return createApiSuccessResponse({ items: items }, 'Histori dokumen berhasil diambil.', null, context.requestId);
}
