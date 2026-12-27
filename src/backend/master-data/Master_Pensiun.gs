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
    allowedRoles: ['SUPER_ADMIN', 'ADMIN', 'TIM_MUKESRA'],
    skipRecordLockCheck: true,
    override: true,
    description: 'Menambahkan transaksi Pensiun baru & 6 baris VERIFICATION_RECORDS awal.',
    handler: handleCreatePensiun_
  });

  registerApiRoute('updatePensiun', {
    requiresAuth: true,
    resource: 'MASTER_PENSIUN',
    permissionAction: 'UPDATE',
    allowedRoles: ['SUPER_ADMIN', 'ADMIN', 'TIM_MUKESRA'],
    override: true,
    description: 'Memperbarui transaksi Pensiun (optimistic locking, guard FINAL/PERIOD_CLOSED).',
    handler: handleUpdatePensiun_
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
      totalTeams: 0,
      revisionCount: 0
    };
  }
  var checkedCount = 0;
  var revisionCount = 0;
  var startedCount = 0;
  for (var i = 0; i < list.length; i++) {
    var v = list[i];
    if (v.is_checked === true) {
      checkedCount += 1;
      startedCount += 1;
    } else if (v.needs_revision === true) {
      revisionCount += 1;
      startedCount += 1;
    } else if (v.fulfillment_method || v.active_document_id || v.document_url) {
      startedCount += 1;
    }
  }

  var derived = APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI;
  if (revisionCount > 0) {
    derived = APP_DERIVED_VERIFICATION_STATUS.PERLU_PERBAIKAN;
  } else if (checkedCount === list.length) {
    derived = APP_DERIVED_VERIFICATION_STATUS.TERVERIFIKASI;
  } else if (startedCount > 0) {
    derived = APP_DERIVED_VERIFICATION_STATUS.DALAM_PROSES;
  }

  return {
    derivedStatus: derived,
    checkedCount: checkedCount,
    totalTeams: list.length,
    revisionCount: revisionCount
  };
}

/**
 * Menggabungkan array record proses dengan VERIFICATION_RECORDS dalam 1 kali batch read.
 *
 * @param {Array<Object>} records Baris proses.
 * @param {string} processType PENSIUN | MUTASI | KP.
 * @return {Array<Object>}
 */
function joinProcessRecordsWithVerifications_(records, processType) {
  if (!Array.isArray(records) || records.length === 0) {
    return [];
  }
  var idSet = {};
  for (var i = 0; i < records.length; i++) {
    if (records[i] && records[i].record_id) {
      idSet[records[i].record_id] = true;
    }
  }

  var allVer = dbFindAll(APP_SHEET_NAMES.VERIFICATION_RECORDS, { useCache: false });
  var grouped = {};
  for (var j = 0; j < allVer.length; j++) {
    var v = allVer[j];
    if (!idSet[v.record_id]) continue;
    if (!grouped[v.record_id]) grouped[v.record_id] = [];
    grouped[v.record_id].push(v);
  }

  return records.map(function (rec) {
    var vRows = grouped[rec.record_id] || [];
    var verMap = {};
    for (var k = 0; k < vRows.length; k++) {
      var vr = vRows[k];
      verMap[String(vr.team_code || '').toUpperCase()] = {
        verificationId: vr.verification_id,
        teamCode: vr.team_code,
        documentTypeCode: vr.document_type_code,
        isChecked: vr.is_checked === true,
        fulfillmentMethod: vr.fulfillment_method || '',
        evidenceRef: vr.active_document_id || vr.document_url || '',
        activeDocumentId: vr.active_document_id || '',
        documentUrl: vr.document_url || '',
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
  var editPermissions = (typeof getRecordEditPermissionsMetadata === 'function')
    ? getRecordEditPermissionsMetadata(session, {
      periodStatus: period ? period.period_status : '',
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
 * Helper query list proses umum dengan filter periodId/status/lksdm/derivedStatus + join verifikasi.
 *
 * @param {string} sheetName Sheet proses.
 * @param {string} processType PENSIUN | MUTASI | KP.
 * @param {Object} payload Payload query.
 * @param {Array<string>} searchFields Daftar kolom pencarian.
 * @return {{items: Array<Object>, meta: Object}}
 */
function queryProcessListCommon_(sheetName, processType, payload, searchFields) {
  var p = (payload && typeof payload === 'object') ? payload : {};
  var f = (p.filters && typeof p.filters === 'object') ? p.filters : {};

  var rawRows = dbFindAll(sheetName, { useCache: false }).filter(function (r) {
    return String(r.record_status || '').toUpperCase() !== APP_RECORD_STATUS.VOID;
  });

  var periodFilter = sanitizeOptionalString_(readPayloadField_(p, 'periodId', 'period_id') || readPayloadField_(f, 'periodId', 'period_id'), 20);
  if (periodFilter) {
    rawRows = rawRows.filter(function (r) { return String(r.period_id || '') === periodFilter; });
  }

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

  var joined = joinProcessRecordsWithVerifications_(rawRows, processType);

  var derivedFilter = sanitizeOptionalString_(readPayloadField_(f, 'derivedStatus', 'derived_status'), 30).toUpperCase();
  if (derivedFilter) {
    joined = joined.filter(function (r) { return String(r.derived_status || '').toUpperCase() === derivedFilter; });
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
  var items = joined.slice(startIdx, startIdx + pag.pageSize);
  return {
    items: items,
    meta: createPaginationMeta(pag.page, pag.pageSize, totalItems)
  };
}

/**
 * Handler: getPensiunList
 */
function handleGetPensiunList_(context) {
  var result = queryProcessListCommon_(
    APP_SHEET_NAMES.MASTER_PENSIUN,
    APP_PROCESS_TYPES.PENSIUN,
    context.payload,
    ['record_id', 'nip', 'nama', 'unit_kerja', 'instansi_asal', 'jenis_pemberhentian', 'no_sk_pensiun']
  );
  return createApiSuccessResponse(
    { items: result.items },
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
  var tmtBerhenti = assertValidOrThrow(validateIsoDate(readPayloadField_(payload, 'tmtBerhenti', 'tmt_berhenti'), false, 'tmtBerhenti')) || '';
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
      jenis_detail_siasn: sanitizeOptionalString_(readPayloadField_(payload, 'jenisDetailSiasn', 'jenis_detail_siasn'), 120),
      status_usulan_siasn: sanitizeOptionalString_(readPayloadField_(payload, 'statusUsulanSiasn', 'status_usulan_siasn'), 80),
      tmt_pensiun: tmtPensiun,
      tmt_berhenti: tmtBerhenti,
      instansi_asal: sanitizeOptionalString_(readPayloadField_(payload, 'instansiAsal', 'instansi_asal'), 160) || (pegawai ? pegawai.instansi_asal : ''),
      unit_kerja: sanitizeOptionalString_(readPayloadField_(payload, 'unitKerja', 'unit_kerja'), 180) || (pegawai ? pegawai.unit_kerja : ''),
      lksdm: lksdm || '',
      no_pertek: sanitizeOptionalString_(readPayloadField_(payload, 'noPertek', 'no_pertek'), 100),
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
  var rawDetailSiasn = readPayloadField_(payload, 'jenisDetailSiasn', 'jenis_detail_siasn');
  if (rawDetailSiasn !== undefined) patch.jenis_detail_siasn = sanitizeOptionalString_(rawDetailSiasn, 120);
  var rawStatusSiasn = readPayloadField_(payload, 'statusUsulanSiasn', 'status_usulan_siasn');
  if (rawStatusSiasn !== undefined) patch.status_usulan_siasn = sanitizeOptionalString_(rawStatusSiasn, 80);
  var rawTmtBerhenti = readPayloadField_(payload, 'tmtBerhenti', 'tmt_berhenti');
  if (rawTmtBerhenti !== undefined) patch.tmt_berhenti = assertValidOrThrow(validateIsoDate(rawTmtBerhenti, false, 'tmtBerhenti')) || '';
  var rawInstansi = readPayloadField_(payload, 'instansiAsal', 'instansi_asal');
  if (rawInstansi !== undefined) patch.instansi_asal = sanitizeOptionalString_(rawInstansi, 160);
  var rawUnit = readPayloadField_(payload, 'unitKerja', 'unit_kerja');
  if (rawUnit !== undefined) patch.unit_kerja = sanitizeOptionalString_(rawUnit, 180);
  var rawLksdm = readPayloadField_(payload, 'lksdm', 'lksdm');
  if (rawLksdm !== undefined) patch.lksdm = assertValidOrThrow(validateLksdm(rawLksdm, false, 'lksdm')) || '';
  var rawPertek = readPayloadField_(payload, 'noPertek', 'no_pertek');
  if (rawPertek !== undefined) patch.no_pertek = sanitizeOptionalString_(rawPertek, 100);
  var rawSk = readPayloadField_(payload, 'noSkPensiun', 'no_sk_pensiun');
  if (rawSk !== undefined) patch.no_sk_pensiun = sanitizeOptionalString_(rawSk, 100);
  var rawKet = readPayloadField_(payload, 'keterangan', 'keterangan');
  if (rawKet !== undefined) patch.keterangan = sanitizeOptionalString_(rawKet, 500);

  if (Object.keys(patch).length === 0) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Tidak ada kolom perubahan yang dikirim.', null);
  }

  var actor = (context.session && context.session.username) || 'SYSTEM';
  var actorRole = (context.session && context.session.roleCode) || '';
  patch.updated_at = getWibTimestamp();
  patch.updated_by = actor;

  var updated = dbUpdateRowWithVersion(APP_SHEET_NAMES.MASTER_PENSIUN, recordId, validVer, patch);
  writeMasterDataAudit_({
    actorUsername: actor,
    actorRole: actorRole,
    actionType: 'UPDATE',
    entityType: APP_SHEET_NAMES.MASTER_PENSIUN,
    entityId: recordId,
    nip: existing.nip,
    fieldName: Object.keys(patch).join(','),
    oldValue: { jenis_pemberhentian: existing.jenis_pemberhentian, no_sk_pensiun: existing.no_sk_pensiun },
    newValue: { jenis_pemberhentian: updated.record.jenis_pemberhentian, no_sk_pensiun: updated.record.no_sk_pensiun },
    requestId: context.requestId
  });

  return createApiSuccessResponse({ record: updated.record }, 'Data Pensiun berhasil diperbarui', null, context.requestId);
}
