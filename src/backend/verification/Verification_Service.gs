/**
 * @fileoverview Registrasi route API Verifikasi 6 tim untuk Dashboard Mukesra BRIN.
 *
 * Fase 7 — Verification & Document Management · Modul 7.1, 7.2, 7.4, 7.5, & 7.6
 * Prinsip: Zero akses langsung ke SpreadsheetApp atau DriveApp.
 */

/**
 * Mendaftarkan seluruh endpoint verifikasi pada App_Router.gs.
 */
function registerVerificationRoutes() {
  registerApiRoute('getVerificationQueue', {
    requiresAuth: true,
    resource: 'VERIFICATION',
    permissionAction: 'VIEW',
    allowedRoles: ['SUPER_ADMIN', 'ADMIN', 'TIM_MUKESRA'],
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Mengambil antrean verifikasi lintas Pensiun, Mutasi, dan KP (khusus Admin, Super Admin, & Tim Mukesra).',
    handler: handleGetVerificationQueue_
  });

  registerApiRoute('submitVerification', {
    requiresAuth: true,
    resource: 'VERIFICATION',
    permissionAction: 'VERIFY',
    override: true,
    description: 'Menyimpan pembaruan verifikasi 6 tim (3 komponen utama + 5 status standar).',
    handler: handleSubmitVerification_
  });

  registerApiRoute('requestRevision', {
    requiresAuth: true,
    resource: 'VERIFICATION',
    permissionAction: 'REQUEST_REVISION',
    override: true,
    description: 'Menandai dokumen tim Perlu Perbaikan dengan catatan wajib.',
    handler: handleRequestRevision_
  });

  registerApiRoute('resubmitVerification', {
    requiresAuth: true,
    resource: 'VERIFICATION',
    permissionAction: 'VERIFY',
    override: true,
    description: 'Mengajukan ulang verifikasi setelah dokumen/tautan diperbaiki tanpa menghapus catatan lama.',
    handler: handleResubmitVerification_
  });

  registerApiRoute('getVerificationHistory', {
    requiresAuth: true,
    resource: 'VERIFICATION',
    permissionAction: 'VIEW',
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Mengambil riwayat perubahan status, catatan perbaikan, dan dokumen dari AUDIT_LOG.',
    handler: handleGetVerificationHistory_
  });

  registerApiRoute('finalizeRecord', {
    requiresAuth: true,
    resource: 'VERIFICATION',
    permissionAction: 'FINALIZE',
    override: true,
    description: 'Mengunci data pegawai menjadi FINAL bila 6 tim selesai (Terverifikasi/Tidak Berlaku).',
    handler: handleFinalizeRecord_
  });

  registerApiRoute('requestReopenRecord', {
    requiresAuth: true,
    resource: 'VERIFICATION',
    permissionAction: 'REQUEST_REOPEN',
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Mengirim permintaan buka kunci record FINAL ke Admin/Super Admin.',
    handler: handleRequestReopenRecord_
  });

  registerApiRoute('reopenRecord', {
    requiresAuth: true,
    resource: 'VERIFICATION',
    permissionAction: 'REOPEN',
    allowedRoles: ['SUPER_ADMIN', 'ADMIN'],
    skipRecordLockCheck: true,
    override: true,
    description: 'Membuka kunci darurat record FINAL dengan alasan wajib dan jejak audit.',
    handler: handleReopenRecord_
  });
}

function handleGetVerificationQueue_(context) {
  var actorRole = String((context.session && context.session.roleCode) || '').trim().toUpperCase();
  if (typeof isVerifierRole === 'function' ? isVerifierRole(actorRole) : (actorRole.indexOf('VERIFIKATOR_') === 0)) {
    throw createApiException(
      API_ERROR_CODES.RBAC_FORBIDDEN,
      'Tim Verifikator tidak memiliki akses ke halaman Verifikasi Dokumen. Gunakan Pusat Monitoring Kinerja.',
      'roleCode'
    );
  }
  var p = (context && context.payload) || {};
  var useCache = p.forceRefresh !== true;
  var procFilter = String(p.processType || p.process_type || '').trim().toUpperCase();
  var teamFilter = String(p.teamCode || p.team_code || '').trim().toUpperCase();
  var statusFilter = normalizeVerificationStatusCode(p.derivedStatus || p.derived_status || '');
  var periodFilterRaw = String(p.periodId || p.period_id || '').trim();
  var periodFilter = (periodFilterRaw && periodFilterRaw.toUpperCase() !== 'ALL' && periodFilterRaw.toUpperCase() !== 'PRD-ALL')
    ? periodFilterRaw
    : '';
  var periodFilterSet = periodFilter
    ? (typeof resolveFilterDataPeriodIdSet_ === 'function'
      ? resolveFilterDataPeriodIdSet_(periodFilter, true)
      : (function () { var s = {}; s[periodFilter] = true; return s; })())
    : null;
  var search = String(p.search || '').trim().toLowerCase();

  var sheets = [
    { type: APP_PROCESS_TYPES.PENSIUN, sheet: APP_SHEET_NAMES.MASTER_PENSIUN },
    { type: APP_PROCESS_TYPES.MUTASI, sheet: APP_SHEET_NAMES.MASTER_MUTASI },
    { type: APP_PROCESS_TYPES.KP, sheet: APP_SHEET_NAMES.MASTER_KP }
  ];
  var recMap = {};
  for (var s = 0; s < sheets.length; s++) {
    if (procFilter && sheets[s].type !== procFilter) continue;
    var rows = dbFindAll(sheets[s].sheet, { useCache: useCache });
    for (var r = 0; r < rows.length; r++) {
      var rec = rows[r];
      if (!rec || String(rec.record_status || '').toUpperCase() === APP_RECORD_STATUS.VOID) continue;
      if (periodFilterSet && !periodFilterSet[String(rec.period_id || '')]) continue;
      recMap[rec.record_id] = {
        record_id: rec.record_id,
        process_type: sheets[s].type,
        period_id: rec.period_id || '',
        nip: String(rec.nip || ''),
        nama: String(rec.nama || ''),
        unit_kerja: String(rec.unit_kerja || rec.unit_kerja_existing || ''),
        record_status: String(rec.record_status || APP_RECORD_STATUS.AKTIF),
        version: Number(rec.version) || 1
      };
    }
  }

  var allVer = dbFindAll(APP_SHEET_NAMES.VERIFICATION_RECORDS, { useCache: useCache });
  var verByRecord = {};
  for (var gv = 0; gv < allVer.length; gv++) {
    var vrRaw = allVer[gv];
    if (!vrRaw || !vrRaw.record_id || !recMap[vrRaw.record_id]) continue;
    if (!verByRecord[vrRaw.record_id]) verByRecord[vrRaw.record_id] = [];
    verByRecord[vrRaw.record_id].push(vrRaw);
  }
  var aggByRecord = {};
  var recIds = Object.keys(verByRecord);
  for (var ai = 0; ai < recIds.length; ai++) {
    var rid = recIds[ai];
    if (typeof computeAggregateVerificationProgress_ === 'function') {
      aggByRecord[rid] = computeAggregateVerificationProgress_(verByRecord[rid]);
    }
  }

  var activeDocMap = {};
  try {
    var allDocs = dbFindAll(APP_SHEET_NAMES.DOCUMENT_RECORDS, { useCache: useCache });
    for (var di = 0; di < allDocs.length; di++) {
      var dr = allDocs[di];
      if (!dr || dr.is_current !== true) continue;
      var dk = String(dr.record_id || '') + '|' + String(dr.team_code || '').toUpperCase();
      var prevDoc = activeDocMap[dk];
      if (!prevDoc || (Number(dr.doc_version) || 1) >= (Number(prevDoc.doc_version) || 1)) {
        activeDocMap[dk] = dr;
      }
    }
  } catch (eDoc) {
    activeDocMap = {};
  }

  var summary = {
    total: 0,
    diunggah: 0,
    dalamProses: 0,
    perluPerbaikan: 0,
    belumAda: 0,
    tidakDiterbitkan: 0
  };
  var items = [];
  for (var v = 0; v < allVer.length; v++) {
    var vr = allVer[v];
    var parent = recMap[vr.record_id];
    if (!parent) continue;
    var tc = String(vr.team_code || '').toUpperCase();
    var actDoc = activeDocMap[String(parent.record_id) + '|' + tc] || null;
    var ds = normalizeVerificationStatusCode(vr.derived_status) || APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI;
    if (teamFilter && tc !== teamFilter) continue;
    if (search) {
      var hay = (parent.nip + ' ' + parent.nama + ' ' + parent.record_id + ' ' + parent.unit_kerja).toLowerCase();
      if (hay.indexOf(search) === -1) continue;
    }

    summary.total += 1;
    if (ds === APP_DERIVED_VERIFICATION_STATUS.TERVERIFIKASI) summary.diunggah += 1;
    else if (ds === APP_DERIVED_VERIFICATION_STATUS.DALAM_PROSES) summary.dalamProses += 1;
    else if (ds === APP_DERIVED_VERIFICATION_STATUS.PERLU_PERBAIKAN) summary.perluPerbaikan += 1;
    else if (ds === APP_DERIVED_VERIFICATION_STATUS.TIDAK_BERLAKU) summary.tidakDiterbitkan += 1;
    else summary.belumAda += 1;

    if (statusFilter && ds !== statusFilter) continue;
    var isUploadedStatus = ds === APP_DERIVED_VERIFICATION_STATUS.TERVERIFIKASI;
    var effectiveDocId = String(vr.active_document_id || (actDoc && actDoc.document_id) || '');
    var effectiveUrl = String(vr.document_url || (actDoc && actDoc.document_url) || '');
    var effectiveMethod = String(vr.fulfillment_method || (actDoc && actDoc.storage_type) || '');
    var agg = aggByRecord[parent.record_id] || null;
    var aggStatus = (agg && agg.derivedStatus) || ds;
    var aggCompleted = agg ? Number(agg.completedCount || 0) : 0;
    var aggTotal = agg ? Number(agg.totalTeams || 6) : 6;

    items.push({
      verificationId: vr.verification_id,
      record_id: parent.record_id,
      process_type: parent.process_type,
      period_id: parent.period_id,
      nip: parent.nip,
      nama: parent.nama,
      unit_kerja: parent.unit_kerja,
      record_status: parent.record_status,
      recordVersion: parent.version,
      teamCode: tc,
      documentLabel: VERIFICATION_TEAM_DOCUMENT_LABELS[tc] || tc,
      documentTypeCode: vr.document_type_code || '',
      isChecked: vr.is_checked === true,
      isUploadedStatus: isUploadedStatus,
      fulfillmentMethod: effectiveMethod,
      activeDocumentId: effectiveDocId,
      activeFilename: actDoc ? String(actDoc.original_filename || '') : '',
      activeDocVersion: actDoc ? (Number(actDoc.doc_version) || 1) : 0,
      documentUrl: effectiveUrl,
      needsRevision: vr.needs_revision === true,
      derivedStatus: ds,
      statusLabel: APP_VERIFICATION_STATUS_LABELS[ds] || ds,
      aggregateStatus: aggStatus,
      aggregateStatusLabel: APP_VERIFICATION_STATUS_LABELS[aggStatus] || aggStatus,
      verificationProgress: aggCompleted + '/' + aggTotal,
      notes: vr.verification_notes || '',
      verifiedBy: vr.verified_by || '',
      verifiedAt: vr.verified_at || '',
      updatedAt: vr.updated_at || '',
      version: Number(vr.version) || 1
    });
  }

  var priorityMap = {
    PERLU_PERBAIKAN: 1,
    DALAM_PROSES: 2,
    TERVERIFIKASI: 3,
    BELUM_DIVERIFIKASI: 4,
    TIDAK_BERLAKU: 5
  };
  items.sort(function (a, b) {
    var pa = priorityMap[a.derivedStatus] || 9;
    var pb = priorityMap[b.derivedStatus] || 9;
    if (pa !== pb) return pa - pb;
    var ta = String(a.updatedAt || '');
    var tb = String(b.updatedAt || '');
    if (ta !== tb) return tb.localeCompare(ta);
    return String(b.record_id || '').localeCompare(String(a.record_id || ''));
  });

  var pag = validatePaginationParams(p);
  var startIdx = (pag.page - 1) * pag.pageSize;
  var pageItems = items.slice(startIdx, startIdx + pag.pageSize);
  return createApiSuccessResponse(
    {
      items: pageItems,
      summary: summary,
      periodId: periodFilter || 'PRD-ALL'
    },
    'Antrean verifikasi berhasil dimuat',
    createPaginationMeta(pag.page, pag.pageSize, items.length),
    context.requestId
  );
}

function handleSubmitVerification_(context) {
  var result = submitTeamVerification_(context.payload, context.session);
  return createApiSuccessResponse(result, 'Verifikasi berhasil disimpan.', null, context.requestId);
}

function handleRequestRevision_(context) {
  var result = requestTeamRevision_(context.payload, context.session);
  return createApiSuccessResponse(result, 'Catatan perbaikan berhasil dikirim.', null, context.requestId);
}

function handleResubmitVerification_(context) {
  var result = resubmitTeamVerification_(context.payload, context.session);
  return createApiSuccessResponse(result, 'Dokumen berhasil diajukan ulang untuk verifikasi.', null, context.requestId);
}

function handleGetVerificationHistory_(context) {
  var p = (context && context.payload) || {};
  var items = getVerificationHistoryForRecord_(p.recordId || p.record_id, p.teamCode || p.team_code);
  return createApiSuccessResponse({ items: items }, 'Riwayat verifikasi berhasil diambil.', null, context.requestId);
}

function handleFinalizeRecord_(context) {
  var result = finalizeProcessRecord_(context.payload, context.session);
  return createApiSuccessResponse(result, 'Data berhasil difinalisasi dan dikunci.', null, context.requestId);
}

function handleRequestReopenRecord_(context) {
  var result = requestReopenProcessRecord_(context.payload, context.session);
  return createApiSuccessResponse(result, 'Permintaan buka kunci berhasil dikirim ke Admin.', null, context.requestId);
}

function handleReopenRecord_(context) {
  var result = reopenProcessRecord_(context.payload, context.session);
  return createApiSuccessResponse(result, 'Kunci data FINAL berhasil dibuka.', null, context.requestId);
}
