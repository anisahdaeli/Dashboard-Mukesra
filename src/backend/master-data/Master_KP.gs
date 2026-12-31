/**
 * @fileoverview Layanan Master Kenaikan Pangkat (KP) & Form Input [PROVISIONAL — OPEN-02].
 *
 * Fase 5 — Master Data Management · Modul 5.5 (Master KP dan Form Input)
 * Pemilik: Agent 06 — Master Data Engineer
 *
 * Catatan OPEN-02:
 * Struktur kolom akhir KP dan daftar tim verifikator wajib menunggu konfirmasi mentor.
 * Implementasi ini memakai baseline skema MASTER_KP yang sudah ada dan membaca konfigurasi
 * tim secara dinamis (CONFIG.KP_REQUIRED_TEAMS bila tersedia) agar mudah disesuaikan.
 */

/** @const {Object} */
var MASTER_KP_PROVISIONAL_META_ = Object.freeze({
  isProvisional: true,
  openDecision: 'OPEN-02',
  note: 'Struktur kolom dan kewajiban tim verifikator KP menunggu konfirmasi akhir mentor.'
});

/**
 * Mendaftarkan route Master KP ke API Gateway (idempoten).
 */
function registerMasterKpRoutes() {
  registerApiRoute('getKPList', {
    requiresAuth: true,
    resource: 'MASTER_KP',
    permissionAction: 'VIEW',
    override: true,
    description: 'Daftar Master KP [Provisional OPEN-02] ter-join dengan status verifikasi.',
    handler: handleGetKpList_
  });

  registerApiRoute('getKPDetail', {
    requiresAuth: true,
    resource: 'MASTER_KP',
    permissionAction: 'VIEW',
    override: true,
    description: 'Detail satu record KP [Provisional OPEN-02] beserta verifikasi dan dokumen.',
    handler: handleGetKpDetail_
  });

  registerApiRoute('createKP', {
    requiresAuth: true,
    resource: 'MASTER_KP',
    permissionAction: 'CREATE',
    allowedRoles: ['SUPER_ADMIN', 'ADMIN'],
    skipRecordLockCheck: true,
    override: true,
    description: 'Menambahkan transaksi KP baru [Provisional OPEN-02] dengan auto-fill NIP.',
    handler: handleCreateKp_
  });

  registerApiRoute('updateKP', {
    requiresAuth: true,
    resource: 'MASTER_KP',
    permissionAction: 'UPDATE',
    allowedRoles: ['SUPER_ADMIN', 'ADMIN'],
    override: true,
    description: 'Memperbarui transaksi KP [Provisional OPEN-02] (optimistic locking).',
    handler: handleUpdateKp_
  });

  registerApiRoute('deleteKP', {
    requiresAuth: true,
    resource: 'MASTER_KP',
    permissionAction: 'DELETE',
    allowedRoles: ['SUPER_ADMIN', 'ADMIN'],
    override: true,
    description: 'Hapus permanen (hard-delete) nominasi KP terisolasi beserta verifikasi & dokumen terkait.',
    handler: handleDeleteKp_
  });
}

/**
 * Handler: getKPList
 */
function handleGetKpList_(context) {
  var payload = (context && context.payload) || {};
  if (payload.forceRefresh === true && typeof invalidateDbSheetCache === 'function') {
    invalidateDbSheetCache(APP_SHEET_NAMES.MASTER_KP);
    invalidateDbSheetCache(APP_SHEET_NAMES.VERIFICATION_RECORDS);
    invalidateDbSheetCache(APP_SHEET_NAMES.DOCUMENT_RECORDS);
  }
  var result = queryProcessListCommon_(
    APP_SHEET_NAMES.MASTER_KP,
    APP_PROCESS_TYPES.KP,
    payload,
    ['record_id', 'nip', 'nama', 'unit_kerja', 'jenis_kp', 'golongan_lama', 'golongan_baru', 'no_sk_kp'],
    { session: context && context.session, includeSmartDataset: payload.includeSmartDataset === true }
  );
  var data = { items: result.items, provisional: MASTER_KP_PROVISIONAL_META_ };
  if (result.smartDataset) {
    data.smartDataset = result.smartDataset;
  }
  if (payload.includeKpi === true) {
    var kpPid = readPayloadField_(payload, 'periodId', 'period_id');
    if (typeof computeUnifiedDashboardMetrics_ === 'function') {
      var kpSum = computeUnifiedDashboardMetrics_({ periodId: kpPid || '' }, { useCache: payload.forceRefresh !== true, publicMode: false });
      data.kpi = kpSum.kpi;
      data.dashboardSummary = kpSum;
    } else {
      data.kpi = computeDashboardKpiSummary_(kpPid);
    }
  }
  return createApiSuccessResponse(
    data,
    'Daftar Master KP (Provisional OPEN-02) berhasil diambil',
    result.meta,
    context.requestId
  );
}

/**
 * Handler: getKPDetail
 */
function handleGetKpDetail_(context) {
  var payload = (context && context.payload) || {};
  var detail = getProcessRecordDetailCommon_(
    APP_SHEET_NAMES.MASTER_KP,
    APP_PROCESS_TYPES.KP,
    readPayloadField_(payload, 'recordId', 'record_id'),
    context.session
  );
  detail.provisional = MASTER_KP_PROVISIONAL_META_;
  return createApiSuccessResponse(detail, 'Detail data KP (Provisional OPEN-02) berhasil diambil', null, context.requestId);
}

/**
 * Handler: createKP
 */
function handleCreateKp_(context) {
  var payload = (context && context.payload) || {};
  var cleanNip = assertValidOrThrow(validateNip(readPayloadField_(payload, 'nip', 'nip'), 'nip'));
  var pegawai = findActivePegawaiByNip(cleanNip, { activeOnly: true });
  if (!pegawai) {
    throw createApiException(
      API_ERROR_CODES.NIP_NOT_FOUND,
      'NIP ' + cleanNip + ' tidak ditemukan atau tidak aktif di MASTER_PEGAWAI. Tambahkan pegawai terlebih dahulu.',
      'nip'
    );
  }

  var tmtKp = assertValidOrThrow(validateIsoDate(readPayloadField_(payload, 'tmtKp', 'tmt_kp'), true, 'tmtKp'));
  var skKpUrl = assertValidOrThrow(
    validateSafeHttpUrl(readPayloadField_(payload, 'skKpUrl', 'sk_kp_url'), false, 'skKpUrl')
  ) || '';

  var periodId = derivePeriodIdFromTmt(tmtKp);
  assertMutablePeriodAndRecord(context.session, { periodId: periodId });

  var rawNoHp = readPayloadField_(payload, 'noHp', 'no_hp');
  var noHp = (rawNoHp !== undefined && rawNoHp !== '')
    ? assertValidOrThrow(validateNoHp(rawNoHp, false, 'noHp'))
    : String(pegawai.no_hp || '');
  var rawLksdm = readPayloadField_(payload, 'lksdm', 'lksdm');
  var lksdm = (rawLksdm !== undefined && rawLksdm !== '')
    ? assertValidOrThrow(validateLksdm(rawLksdm, false, 'lksdm'))
    : String(pegawai.lksdm || '');

  var actor = (context.session && context.session.username) || 'SYSTEM';
  var actorRole = (context.session && context.session.roleCode) || '';
  var ts = getWibTimestamp();

  var created = withDbScriptLock(function () {
    assertNoDuplicateNipInPeriod_(APP_SHEET_NAMES.MASTER_KP, periodId, APP_PROCESS_TYPES.KP, cleanNip);
    var rec = {
      pegawai_id: pegawai.pegawai_id,
      nip: cleanNip,
      nama: pegawai.nama,
      no_hp: noHp || '',
      jabatan: sanitizeOptionalString_(readPayloadField_(payload, 'jabatan', 'jabatan'), 160) || pegawai.jabatan || '',
      jenis_kp: sanitizeOptionalString_(readPayloadField_(payload, 'jenisKp', 'jenis_kp'), 100),
      tmt_kp: tmtKp,
      golongan_lama: sanitizeOptionalString_(readPayloadField_(payload, 'golonganLama', 'golongan_lama'), 80) || pegawai.pangkat_golongan || '',
      golongan_baru: sanitizeOptionalString_(readPayloadField_(payload, 'golonganBaru', 'golongan_baru'), 80),
      instansi_asal: sanitizeOptionalString_(readPayloadField_(payload, 'instansiAsal', 'instansi_asal'), 160) || pegawai.instansi_asal || '',
      unit_kerja: sanitizeOptionalString_(readPayloadField_(payload, 'unitKerja', 'unit_kerja'), 180) || pegawai.unit_kerja || '',
      lksdm: lksdm || '',
      no_sk_kp: sanitizeOptionalString_(readPayloadField_(payload, 'noSkKp', 'no_sk_kp'), 100),
      sk_kp_doc_id: sanitizeOptionalString_(readPayloadField_(payload, 'skKpDocId', 'sk_kp_doc_id'), 50),
      sk_kp_url: skKpUrl,
      period_id: periodId,
      process_type: APP_PROCESS_TYPES.KP,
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
    var inserted = dbInsertRowLocked(APP_SHEET_NAMES.MASTER_KP, rec, {
      entityType: DB_ENTITY_TYPES.KP,
      idOptions: { periodId: periodId }
    });
    var verifications = ensureInitialVerificationRecordsForProcess_(inserted.record, APP_PROCESS_TYPES.KP, actor, ts);
    return { record: inserted.record, verifications: verifications, provisional: MASTER_KP_PROVISIONAL_META_ };
  });

  writeMasterDataAudit_({
    actorUsername: actor,
    actorRole: actorRole,
    actionType: 'CREATE',
    entityType: APP_SHEET_NAMES.MASTER_KP,
    entityId: created.record.record_id,
    nip: created.record.nip,
    fieldName: 'CREATE_KP',
    newValue: { record_id: created.record.record_id, period_id: periodId, jenis_kp: created.record.jenis_kp, openDecision: 'OPEN-02' },
    requestId: context.requestId
  });

  return createApiSuccessResponse(created, 'Data KP (Provisional OPEN-02) berhasil ditambahkan', null, context.requestId);
}

/**
 * Handler: updateKP
 */
function handleUpdateKp_(context) {
  var payload = (context && context.payload) || {};
  var recordId = sanitizeOptionalString_(readPayloadField_(payload, 'recordId', 'record_id'), 50);
  if (!recordId) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'recordId wajib diisi.', 'recordId');
  }
  var validVer = validateExpectedVersion(
    payload.expectedVersion !== undefined && payload.expectedVersion !== null ? payload.expectedVersion : context.expectedVersion
  );

  var existing = dbFindById(APP_SHEET_NAMES.MASTER_KP, recordId, { useCache: false });
  if (!existing) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Data KP tidak ditemukan: ' + recordId, 'recordId');
  }
  assertMutablePeriodAndRecord(context.session, { recordId: recordId, processType: APP_PROCESS_TYPES.KP });

  var attemptedNip = readPayloadField_(payload, 'nip', 'nip');
  if (attemptedNip !== undefined && String(attemptedNip).trim() !== String(existing.nip || '').trim()) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'NIP pada record KP tidak dapat diubah.', 'nip');
  }

  var patch = {};
  var rawNoHp = readPayloadField_(payload, 'noHp', 'no_hp');
  if (rawNoHp !== undefined) patch.no_hp = assertValidOrThrow(validateNoHp(rawNoHp, false, 'noHp')) || '';
  var rawJab = readPayloadField_(payload, 'jabatan', 'jabatan');
  if (rawJab !== undefined) patch.jabatan = sanitizeOptionalString_(rawJab, 160);
  var rawJenis = readPayloadField_(payload, 'jenisKp', 'jenis_kp');
  if (rawJenis !== undefined) patch.jenis_kp = sanitizeOptionalString_(rawJenis, 100);
  var rawGolLama = readPayloadField_(payload, 'golonganLama', 'golongan_lama');
  if (rawGolLama !== undefined) patch.golongan_lama = sanitizeOptionalString_(rawGolLama, 80);
  var rawGolBaru = readPayloadField_(payload, 'golonganBaru', 'golongan_baru');
  if (rawGolBaru !== undefined) patch.golongan_baru = sanitizeOptionalString_(rawGolBaru, 80);
  var rawAsal = readPayloadField_(payload, 'instansiAsal', 'instansi_asal');
  if (rawAsal !== undefined) patch.instansi_asal = sanitizeOptionalString_(rawAsal, 160);
  var rawUnit = readPayloadField_(payload, 'unitKerja', 'unit_kerja');
  if (rawUnit !== undefined) patch.unit_kerja = sanitizeOptionalString_(rawUnit, 180);
  var rawLksdm = readPayloadField_(payload, 'lksdm', 'lksdm');
  if (rawLksdm !== undefined) patch.lksdm = assertValidOrThrow(validateLksdm(rawLksdm, false, 'lksdm')) || '';
  var rawNoSk = readPayloadField_(payload, 'noSkKp', 'no_sk_kp');
  if (rawNoSk !== undefined) patch.no_sk_kp = sanitizeOptionalString_(rawNoSk, 100);
  var rawUrl = readPayloadField_(payload, 'skKpUrl', 'sk_kp_url');
  if (rawUrl !== undefined) patch.sk_kp_url = assertValidOrThrow(validateSafeHttpUrl(rawUrl, false, 'skKpUrl')) || '';
  var rawDocId = readPayloadField_(payload, 'skKpDocId', 'sk_kp_doc_id');
  if (rawDocId !== undefined) patch.sk_kp_doc_id = sanitizeOptionalString_(rawDocId, 50);
  var rawKet = readPayloadField_(payload, 'keterangan', 'keterangan');
  if (rawKet !== undefined) patch.keterangan = sanitizeOptionalString_(rawKet, 500);

  var newPeriodId = '';
  var rawTmtKp = readPayloadField_(payload, 'tmtKp', 'tmt_kp');
  if (rawTmtKp !== undefined && String(rawTmtKp).trim() !== '') {
    var tmtNext = assertValidOrThrow(validateIsoDate(rawTmtKp, true, 'tmtKp'));
    if (tmtNext !== String(existing.tmt_kp || '')) {
      patch.tmt_kp = tmtNext;
      var derivedPid = derivePeriodIdFromTmt(tmtNext);
      if (derivedPid !== String(existing.period_id || '')) {
        assertMutablePeriodAndRecord(context.session, { periodId: derivedPid, allowFinalizedRecord: true });
        assertNoDuplicateNipInPeriod_(APP_SHEET_NAMES.MASTER_KP, derivedPid, APP_PROCESS_TYPES.KP, existing.nip, recordId);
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

  var updated = dbUpdateRowWithVersion(APP_SHEET_NAMES.MASTER_KP, recordId, validVer, patch);
  if (newPeriodId) {
    syncProcessRecordPeriodId_(recordId, newPeriodId, actor, ts);
    if (typeof invalidateDbSheetCache === 'function') {
      invalidateDbSheetCache(APP_SHEET_NAMES.MASTER_KP);
      invalidateDbSheetCache(APP_SHEET_NAMES.VERIFICATION_RECORDS);
      invalidateDbSheetCache(APP_SHEET_NAMES.DOCUMENT_RECORDS);
    }
  }
  writeMasterDataAudit_({
    actorUsername: actor,
    actorRole: actorRole,
    actionType: 'UPDATE',
    entityType: APP_SHEET_NAMES.MASTER_KP,
    entityId: recordId,
    nip: existing.nip,
    fieldName: Object.keys(patch).join(','),
    oldValue: {
      jenis_kp: existing.jenis_kp,
      golongan_baru: existing.golongan_baru,
      no_sk_kp: existing.no_sk_kp,
      tmt_kp: existing.tmt_kp,
      period_id: existing.period_id
    },
    newValue: {
      jenis_kp: updated.record.jenis_kp,
      golongan_baru: updated.record.golongan_baru,
      no_sk_kp: updated.record.no_sk_kp,
      tmt_kp: updated.record.tmt_kp,
      period_id: updated.record.period_id
    },
    requestId: context.requestId
  });

  return createApiSuccessResponse(
    { record: updated.record, provisional: MASTER_KP_PROVISIONAL_META_ },
    'Data KP (Provisional OPEN-02) berhasil diperbarui',
    null,
    context.requestId
  );
}

/**
 * Handler: deleteKP (hard-delete terisolasi khusus ADMIN & SUPER_ADMIN).
 */
function handleDeleteKp_(context) {
  return deleteProcessRecordHardCommon_(
    APP_SHEET_NAMES.MASTER_KP,
    APP_PROCESS_TYPES.KP,
    'tmt_kp',
    context
  );
}
