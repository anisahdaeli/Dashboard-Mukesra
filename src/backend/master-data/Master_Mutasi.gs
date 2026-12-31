/**
 * @fileoverview Layanan Master Mutasi & Form Input Mutasi (terintegrasi auto-fill NIP).
 *
 * Fase 5 — Master Data Management · Modul 5.3 & 5.4 (Backend)
 * Pemilik: Agent 06 — Master Data Engineer
 *
 * Prinsip arsitektur & integritas data:
 * - Seluruh akses melalui DB_Repository.gs & DB_Lock.gs.
 * - Pembuatan Mutasi wajib merujuk NIP aktif di MASTER_PEGAWAI (auto-fill tanpa mengubah master).
 * - period_id diturunkan otomatis dari Bulan tmt_mutasi (OPEN-05).
 */

/**
 * Mendaftarkan route Master Mutasi ke API Gateway (idempoten).
 */
function registerMasterMutasiRoutes() {
  registerApiRoute('getMutasiList', {
    requiresAuth: true,
    resource: 'MASTER_MUTASI',
    permissionAction: 'VIEW',
    override: true,
    description: 'Daftar Master Mutasi ter-join dengan 6 status verifikasi.',
    handler: handleGetMutasiList_
  });

  registerApiRoute('getMutasiDetail', {
    requiresAuth: true,
    resource: 'MASTER_MUTASI',
    permissionAction: 'VIEW',
    override: true,
    description: 'Detail satu record Mutasi beserta 6 verifikasi dan dokumen.',
    handler: handleGetMutasiDetail_
  });

  registerApiRoute('createMutasi', {
    requiresAuth: true,
    resource: 'MASTER_MUTASI',
    permissionAction: 'CREATE',
    allowedRoles: ['SUPER_ADMIN', 'ADMIN'],
    skipRecordLockCheck: true,
    override: true,
    description: 'Menambahkan transaksi Mutasi baru (auto-fill dari MASTER_PEGAWAI + 6 verifikasi awal).',
    handler: handleCreateMutasi_
  });

  registerApiRoute('updateMutasi', {
    requiresAuth: true,
    resource: 'MASTER_MUTASI',
    permissionAction: 'UPDATE',
    allowedRoles: ['SUPER_ADMIN', 'ADMIN'],
    override: true,
    description: 'Memperbarui transaksi Mutasi (optimistic locking, guard FINAL/PERIOD_CLOSED).',
    handler: handleUpdateMutasi_
  });

  registerApiRoute('deleteMutasi', {
    requiresAuth: true,
    resource: 'MASTER_MUTASI',
    permissionAction: 'DELETE',
    allowedRoles: ['SUPER_ADMIN', 'ADMIN'],
    override: true,
    description: 'Hapus permanen (hard-delete) nominasi Mutasi terisolasi beserta verifikasi & dokumen terkait.',
    handler: handleDeleteMutasi_
  });
}

/**
 * Handler: getMutasiList
 */
function handleGetMutasiList_(context) {
  var payload = (context && context.payload) || {};
  if (payload.forceRefresh === true && typeof invalidateDbSheetCache === 'function') {
    invalidateDbSheetCache(APP_SHEET_NAMES.MASTER_MUTASI);
    invalidateDbSheetCache(APP_SHEET_NAMES.VERIFICATION_RECORDS);
    invalidateDbSheetCache(APP_SHEET_NAMES.DOCUMENT_RECORDS);
  }
  var result = queryProcessListCommon_(
    APP_SHEET_NAMES.MASTER_MUTASI,
    APP_PROCESS_TYPES.MUTASI,
    payload,
    ['record_id', 'nip', 'nama', 'unit_kerja_existing', 'instansi_asal', 'instansi_penerima', 'sk_mutasi_url'],
    { session: context && context.session, includeSmartDataset: payload.includeSmartDataset === true }
  );
  var data = { items: result.items };
  if (result.smartDataset) {
    data.smartDataset = result.smartDataset;
  }
  if (payload.includeKpi === true) {
    var mutPid = readPayloadField_(payload, 'periodId', 'period_id');
    if (typeof computeUnifiedDashboardMetrics_ === 'function') {
      var mutSum = computeUnifiedDashboardMetrics_({ periodId: mutPid || '' }, { useCache: payload.forceRefresh !== true, publicMode: false });
      data.kpi = mutSum.kpi;
      data.dashboardSummary = mutSum;
    } else {
      data.kpi = computeDashboardKpiSummary_(mutPid);
    }
  }
  return createApiSuccessResponse(
    data,
    'Daftar Master Mutasi berhasil diambil',
    result.meta,
    context.requestId
  );
}

/**
 * Handler: getMutasiDetail
 */
function handleGetMutasiDetail_(context) {
  var payload = (context && context.payload) || {};
  var detail = getProcessRecordDetailCommon_(
    APP_SHEET_NAMES.MASTER_MUTASI,
    APP_PROCESS_TYPES.MUTASI,
    readPayloadField_(payload, 'recordId', 'record_id'),
    context.session
  );
  return createApiSuccessResponse(detail, 'Detail data Mutasi berhasil diambil', null, context.requestId);
}

/**
 * Handler: createMutasi (Modul 5.4 — auto-fill dari MASTER_PEGAWAI tanpa mengubah master)
 */
function handleCreateMutasi_(context) {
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

  var instansiPenerima = sanitizeOptionalString_(readPayloadField_(payload, 'instansiPenerima', 'instansi_penerima'), 160);
  if (!instansiPenerima) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Instansi penerima mutasi wajib diisi.',
      'instansiPenerima'
    );
  }

  var tmtMutasi = assertValidOrThrow(validateIsoDate(readPayloadField_(payload, 'tmtMutasi', 'tmt_mutasi'), true, 'tmtMutasi'));
  var tmtSkPemberhentian = assertValidOrThrow(
    validateIsoDate(readPayloadField_(payload, 'tmtSkPemberhentian', 'tmt_sk_pemberhentian'), false, 'tmtSkPemberhentian')
  ) || '';
  var skMutasiUrl = assertValidOrThrow(
    validateSafeHttpUrl(readPayloadField_(payload, 'skMutasiUrl', 'sk_mutasi_url'), false, 'skMutasiUrl')
  ) || '';

  var periodId = derivePeriodIdFromTmt(tmtMutasi);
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
    assertNoDuplicateNipInPeriod_(APP_SHEET_NAMES.MASTER_MUTASI, periodId, APP_PROCESS_TYPES.MUTASI, cleanNip);
    var rec = {
      pegawai_id: pegawai.pegawai_id,
      nip: cleanNip,
      nama: pegawai.nama,
      no_hp: noHp || '',
      jabatan: sanitizeOptionalString_(readPayloadField_(payload, 'jabatan', 'jabatan'), 160) || pegawai.jabatan || '',
      instansi_penerima: instansiPenerima,
      tmt_mutasi: tmtMutasi,
      tmt_sk_pemberhentian: tmtSkPemberhentian,
      instansi_asal: sanitizeOptionalString_(readPayloadField_(payload, 'instansiAsal', 'instansi_asal'), 160) || pegawai.instansi_asal || '',
      unit_kerja_existing: sanitizeOptionalString_(readPayloadField_(payload, 'unitKerjaExisting', 'unit_kerja_existing'), 180) || pegawai.unit_kerja || '',
      lksdm: lksdm || '',
      sk_mutasi_doc_id: sanitizeOptionalString_(readPayloadField_(payload, 'skMutasiDocId', 'sk_mutasi_doc_id'), 50),
      sk_mutasi_url: skMutasiUrl,
      period_id: periodId,
      process_type: APP_PROCESS_TYPES.MUTASI,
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
    var inserted = dbInsertRowLocked(APP_SHEET_NAMES.MASTER_MUTASI, rec, {
      entityType: DB_ENTITY_TYPES.MUTASI,
      idOptions: { periodId: periodId }
    });
    var verifications = ensureInitialVerificationRecordsForProcess_(inserted.record, APP_PROCESS_TYPES.MUTASI, actor, ts);
    return { record: inserted.record, verifications: verifications };
  });

  writeMasterDataAudit_({
    actorUsername: actor,
    actorRole: actorRole,
    actionType: 'CREATE',
    entityType: APP_SHEET_NAMES.MASTER_MUTASI,
    entityId: created.record.record_id,
    nip: created.record.nip,
    fieldName: 'CREATE_MUTASI',
    newValue: { record_id: created.record.record_id, period_id: periodId, instansi_penerima: instansiPenerima },
    requestId: context.requestId
  });

  return createApiSuccessResponse(created, 'Data Mutasi berhasil ditambahkan', null, context.requestId);
}

/**
 * Handler: updateMutasi
 */
function handleUpdateMutasi_(context) {
  var payload = (context && context.payload) || {};
  var recordId = sanitizeOptionalString_(readPayloadField_(payload, 'recordId', 'record_id'), 50);
  if (!recordId) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'recordId wajib diisi.', 'recordId');
  }
  var validVer = validateExpectedVersion(
    payload.expectedVersion !== undefined && payload.expectedVersion !== null ? payload.expectedVersion : context.expectedVersion
  );

  var existing = dbFindById(APP_SHEET_NAMES.MASTER_MUTASI, recordId, { useCache: false });
  if (!existing) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Data Mutasi tidak ditemukan: ' + recordId, 'recordId');
  }
  assertMutablePeriodAndRecord(context.session, { recordId: recordId, processType: APP_PROCESS_TYPES.MUTASI });

  var attemptedNip = readPayloadField_(payload, 'nip', 'nip');
  if (attemptedNip !== undefined && String(attemptedNip).trim() !== String(existing.nip || '').trim()) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'NIP pada record Mutasi tidak dapat diubah.', 'nip');
  }

  var patch = {};
  var rawNoHp = readPayloadField_(payload, 'noHp', 'no_hp');
  if (rawNoHp !== undefined) patch.no_hp = assertValidOrThrow(validateNoHp(rawNoHp, false, 'noHp')) || '';
  var rawJab = readPayloadField_(payload, 'jabatan', 'jabatan');
  if (rawJab !== undefined) patch.jabatan = sanitizeOptionalString_(rawJab, 160);
  var rawTujuan = readPayloadField_(payload, 'instansiPenerima', 'instansi_penerima');
  if (rawTujuan !== undefined) {
    var tujuan = sanitizeOptionalString_(rawTujuan, 160);
    if (!tujuan) throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Instansi penerima tidak boleh kosong.', 'instansiPenerima');
    patch.instansi_penerima = tujuan;
  }
  var rawTmtSk = readPayloadField_(payload, 'tmtSkPemberhentian', 'tmt_sk_pemberhentian');
  if (rawTmtSk !== undefined) patch.tmt_sk_pemberhentian = assertValidOrThrow(validateIsoDate(rawTmtSk, false, 'tmtSkPemberhentian')) || '';
  var rawAsal = readPayloadField_(payload, 'instansiAsal', 'instansi_asal');
  if (rawAsal !== undefined) patch.instansi_asal = sanitizeOptionalString_(rawAsal, 160);
  var rawUnit = readPayloadField_(payload, 'unitKerjaExisting', 'unit_kerja_existing');
  if (rawUnit !== undefined) patch.unit_kerja_existing = sanitizeOptionalString_(rawUnit, 180);
  var rawLksdm = readPayloadField_(payload, 'lksdm', 'lksdm');
  if (rawLksdm !== undefined) patch.lksdm = assertValidOrThrow(validateLksdm(rawLksdm, false, 'lksdm')) || '';
  var rawUrl = readPayloadField_(payload, 'skMutasiUrl', 'sk_mutasi_url');
  if (rawUrl !== undefined) patch.sk_mutasi_url = assertValidOrThrow(validateSafeHttpUrl(rawUrl, false, 'skMutasiUrl')) || '';
  var rawDocId = readPayloadField_(payload, 'skMutasiDocId', 'sk_mutasi_doc_id');
  if (rawDocId !== undefined) patch.sk_mutasi_doc_id = sanitizeOptionalString_(rawDocId, 50);
  var rawKet = readPayloadField_(payload, 'keterangan', 'keterangan');
  if (rawKet !== undefined) patch.keterangan = sanitizeOptionalString_(rawKet, 500);

  var newPeriodId = '';
  var rawTmtMut = readPayloadField_(payload, 'tmtMutasi', 'tmt_mutasi');
  if (rawTmtMut !== undefined && String(rawTmtMut).trim() !== '') {
    var tmtNext = assertValidOrThrow(validateIsoDate(rawTmtMut, true, 'tmtMutasi'));
    if (tmtNext !== String(existing.tmt_mutasi || '')) {
      patch.tmt_mutasi = tmtNext;
      var derivedPid = derivePeriodIdFromTmt(tmtNext);
      if (derivedPid !== String(existing.period_id || '')) {
        assertMutablePeriodAndRecord(context.session, { periodId: derivedPid, allowFinalizedRecord: true });
        assertNoDuplicateNipInPeriod_(APP_SHEET_NAMES.MASTER_MUTASI, derivedPid, APP_PROCESS_TYPES.MUTASI, existing.nip, recordId);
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

  var updated = dbUpdateRowWithVersion(APP_SHEET_NAMES.MASTER_MUTASI, recordId, validVer, patch);
  if (newPeriodId) {
    syncProcessRecordPeriodId_(recordId, newPeriodId, actor, ts);
    if (typeof invalidateDbSheetCache === 'function') {
      invalidateDbSheetCache(APP_SHEET_NAMES.MASTER_MUTASI);
      invalidateDbSheetCache(APP_SHEET_NAMES.VERIFICATION_RECORDS);
      invalidateDbSheetCache(APP_SHEET_NAMES.DOCUMENT_RECORDS);
    }
  }
  writeMasterDataAudit_({
    actorUsername: actor,
    actorRole: actorRole,
    actionType: 'UPDATE',
    entityType: APP_SHEET_NAMES.MASTER_MUTASI,
    entityId: recordId,
    nip: existing.nip,
    fieldName: Object.keys(patch).join(','),
    oldValue: {
      instansi_penerima: existing.instansi_penerima,
      sk_mutasi_url: existing.sk_mutasi_url,
      tmt_mutasi: existing.tmt_mutasi,
      period_id: existing.period_id
    },
    newValue: {
      instansi_penerima: updated.record.instansi_penerima,
      sk_mutasi_url: updated.record.sk_mutasi_url,
      tmt_mutasi: updated.record.tmt_mutasi,
      period_id: updated.record.period_id
    },
    requestId: context.requestId
  });

  return createApiSuccessResponse({ record: updated.record }, 'Data Mutasi berhasil diperbarui', null, context.requestId);
}

/**
 * Handler: deleteMutasi (hard-delete terisolasi khusus ADMIN & SUPER_ADMIN).
 */
function handleDeleteMutasi_(context) {
  return deleteProcessRecordHardCommon_(
    APP_SHEET_NAMES.MASTER_MUTASI,
    APP_PROCESS_TYPES.MUTASI,
    'tmt_mutasi',
    context
  );
}
