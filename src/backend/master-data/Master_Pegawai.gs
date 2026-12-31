/**
 * @fileoverview Layanan Master Pegawai, Pencarian NIP, dan Detail Pegawai 360°.
 *
 * Fase 5 — Master Data Management · Modul 5.1 & 5.6 (Backend)
 * Pemilik: Agent 06 — Master Data Engineer
 *
 * Prinsip arsitektur & keamanan:
 * - Seluruh operasi baca/tulis melalui DB_Repository.gs & DB_Lock.gs (tanpa akses langsung
 *   SpreadsheetApp, DriveApp, CacheService, atau LockService).
 * - NIP 18 digit wajib berupa teks (Plain Text '@') dan unik pada MASTER_PEGAWAI.
 * - Audit perubahan dicatat append-only ke AUDIT_LOG tanpa data sensitif.
 * - Hak akses ditegakkan backend melalui RBAC_Guard.gs (Verifikator hanya boleh getPegawaiDetail read-only).
 */

/**
 * Mendaftarkan route Master Pegawai ke API Gateway (idempoten).
 */
function registerMasterPegawaiRoutes() {
  registerApiRoute('searchPegawaiByNip', {
    requiresAuth: true,
    resource: 'MASTER_PEGAWAI',
    permissionAction: 'VIEW',
    allowedRoles: ['SUPER_ADMIN', 'ADMIN', 'TIM_MUKESRA'],
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Pencarian cepat pegawai berdasarkan NIP 18 digit teks untuk auto-fill.',
    handler: handleSearchPegawaiByNip_
  });

  registerApiRoute('listMasterPegawai', {
    requiresAuth: true,
    resource: 'MASTER_PEGAWAI',
    permissionAction: 'VIEW',
    allowedRoles: ['SUPER_ADMIN', 'ADMIN', 'TIM_MUKESRA'],
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Daftar terfilter dan terpaginasi MASTER_PEGAWAI.',
    handler: handleListMasterPegawai_
  });

  registerApiRoute('createMasterPegawai', {
    requiresAuth: true,
    resource: 'MASTER_PEGAWAI',
    permissionAction: 'CREATE',
    allowedRoles: ['SUPER_ADMIN', 'ADMIN'],
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Menambahkan data pegawai baru ke MASTER_PEGAWAI.',
    handler: handleCreateMasterPegawai_
  });

  registerApiRoute('updateMasterPegawai', {
    requiresAuth: true,
    resource: 'MASTER_PEGAWAI',
    permissionAction: 'UPDATE',
    allowedRoles: ['SUPER_ADMIN', 'ADMIN'],
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Memperbarui data pegawai (optimistic locking; NIP tidak boleh diubah).',
    handler: handleUpdateMasterPegawai_
  });

  registerApiRoute('getPegawaiDetail', {
    requiresAuth: true,
    resource: 'MASTER_PEGAWAI',
    permissionAction: 'VIEW',
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Detail pegawai terintegrasi 360° beserta riwayat Pensiun, Mutasi, dan KP.',
    handler: handleGetPegawaiDetail_
  });
}

/**
 * Mencari satu record pegawai di MASTER_PEGAWAI berdasarkan NIP 18 digit.
 *
 * @param {string} nip NIP 18 digit teks.
 * @param {Object=} options { activeOnly?: boolean }.
 * @return {?Object}
 */
function findActivePegawaiByNip(nip, options) {
  var opts = (options && typeof options === 'object') ? options : {};
  var check = validateNip(nip, 'nip');
  var cleanNip = assertValidOrThrow(check);
  var matches = dbFindByField(APP_SHEET_NAMES.MASTER_PEGAWAI, 'nip', cleanNip, { useCache: false });
  if (!matches.length) {
    return null;
  }
  if (matches.length > 1) {
    throw createApiException(
      API_ERROR_CODES.INTERNAL_ERROR,
      'Ditemukan duplikasi NIP pada MASTER_PEGAWAI: ' + cleanNip,
      'nip'
    );
  }
  var pegawai = matches[0];
  if (opts.activeOnly === true && pegawai.is_active === false) {
    return null;
  }
  return pegawai;
}

/**
 * Menulis entri audit untuk operasi Master Data (append-only, best-effort).
 *
 * @param {Object} info Metadata perubahan audit.
 */
function writeMasterDataAudit_(info) {
  try {
    var d = info || {};
    dbInsertRowLocked(APP_SHEET_NAMES.AUDIT_LOG, {
      timestamp: getWibTimestamp(),
      actor_username: d.actorUsername || 'SYSTEM',
      actor_role: d.actorRole || '',
      action_type: d.actionType || 'UPDATE',
      entity_type: d.entityType || APP_SHEET_NAMES.MASTER_PEGAWAI,
      entity_id: d.entityId || '',
      nip: d.nip || '',
      field_name: d.fieldName || '',
      old_value: d.oldValue !== undefined && d.oldValue !== null ? JSON.stringify(d.oldValue) : '',
      new_value: d.newValue !== undefined && d.newValue !== null ? JSON.stringify(d.newValue) : '',
      reason: d.reason || '',
      request_id: d.requestId || ''
    }, { entityType: DB_ENTITY_TYPES.AUDIT_LOG });
  } catch (err) {
    console.error('[MASTER_AUDIT_ERROR]', (err && err.message) ? err.message : String(err));
  }
}

/**
 * Membentuk objek teks aman dari payload (camelCase / snake_case).
 *
 * @param {Object} payload Objek input.
 * @param {string} camelKey Nama kunci camelCase.
 * @param {string} snakeKey Nama kunci snake_case.
 * @return {*}
 */
function readPayloadField_(payload, camelKey, snakeKey) {
  if (!payload || typeof payload !== 'object') {
    return undefined;
  }
  if (Object.prototype.hasOwnProperty.call(payload, camelKey)) {
    return payload[camelKey];
  }
  if (snakeKey && Object.prototype.hasOwnProperty.call(payload, snakeKey)) {
    return payload[snakeKey];
  }
  return undefined;
}

/**
 * Membersihkan string opsional menjadi string terpangkas.
 *
 * @param {*} raw Nilai input.
 * @param {number=} maxLen Panjang maksimum.
 * @return {string}
 */
function sanitizeOptionalString_(raw, maxLen) {
  if (raw === undefined || raw === null) {
    return '';
  }
  var trimmed = String(raw).trim();
  if (typeof maxLen === 'number' && maxLen > 0 && trimmed.length > maxLen) {
    return trimmed.substring(0, maxLen);
  }
  return trimmed;
}

/**
 * Memformat objek MASTER_PEGAWAI untuk respons API.
 *
 * @param {?Object} row Baris MASTER_PEGAWAI.
 * @return {?Object}
 */
function formatPegawaiDto_(row) {
  if (!row) {
    return null;
  }
  return {
    pegawai_id: row.pegawai_id || '',
    nip: row.nip !== undefined && row.nip !== null ? String(row.nip) : '',
    nama: row.nama || '',
    no_hp: row.no_hp !== undefined && row.no_hp !== null ? String(row.no_hp) : '',
    email: row.email || '',
    jabatan: row.jabatan || '',
    pangkat_golongan: row.pangkat_golongan || '',
    tmt_golongan: row.tmt_golongan || '',
    tgl_pensiun_simpeg: row.tgl_pensiun_simpeg || '',
    instansi_asal: row.instansi_asal || '',
    unit_kerja: row.unit_kerja || '',
    unor: row.unor || '',
    lksdm: row.lksdm !== undefined && row.lksdm !== null ? String(row.lksdm) : '',
    status_kepegawaian: row.status_kepegawaian || '',
    data_source: row.data_source || 'MANUAL',
    is_active: row.is_active !== false,
    created_at: row.created_at || '',
    created_by: row.created_by || '',
    updated_at: row.updated_at || '',
    updated_by: row.updated_by || '',
    version: Number(row.version) || 1
  };
}

/**
 * Memvalidasi dan menormalkan field payload pegawai (create/update).
 *
 * @param {Object} payload Input mentah.
 * @param {boolean} isCreate True bila create.
 * @return {Object}
 */
function validatePegawaiPayload_(payload, isCreate) {
  var out = {};
  var rawNama = readPayloadField_(payload, 'nama', 'nama');
  if (isCreate || rawNama !== undefined) {
    var nama = sanitizeOptionalString_(rawNama, 150);
    if (!nama) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Nama lengkap pegawai wajib diisi.', 'nama');
    }
    out.nama = nama;
  }

  var rawNoHp = readPayloadField_(payload, 'noHp', 'no_hp');
  if (isCreate || rawNoHp !== undefined) {
    var hpCheck = validateNoHp(rawNoHp, false, 'noHp');
    out.no_hp = assertValidOrThrow(hpCheck) || '';
  }

  var rawEmail = readPayloadField_(payload, 'email', 'email');
  if (isCreate || rawEmail !== undefined) {
    var emailCheck = validateEmail(rawEmail, false, 'email');
    out.email = assertValidOrThrow(emailCheck) || '';
  }

  var rawJabatan = readPayloadField_(payload, 'jabatan', 'jabatan');
  if (isCreate || rawJabatan !== undefined) out.jabatan = sanitizeOptionalString_(rawJabatan, 160);

  var rawPangkat = readPayloadField_(payload, 'pangkatGolongan', 'pangkat_golongan');
  if (isCreate || rawPangkat !== undefined) out.pangkat_golongan = sanitizeOptionalString_(rawPangkat, 100);

  var rawTmtGol = readPayloadField_(payload, 'tmtGolongan', 'tmt_golongan');
  if (isCreate || rawTmtGol !== undefined) {
    var tmtGolCheck = validateIsoDate(rawTmtGol, false, 'tmtGolongan');
    out.tmt_golongan = assertValidOrThrow(tmtGolCheck) || '';
  }

  var rawTglPensiun = readPayloadField_(payload, 'tglPensiunSimpeg', 'tgl_pensiun_simpeg');
  if (isCreate || rawTglPensiun !== undefined) {
    var tglPenCheck = validateIsoDate(rawTglPensiun, false, 'tglPensiunSimpeg');
    out.tgl_pensiun_simpeg = assertValidOrThrow(tglPenCheck) || '';
  }

  var rawInstansi = readPayloadField_(payload, 'instansiAsal', 'instansi_asal');
  if (isCreate || rawInstansi !== undefined) out.instansi_asal = sanitizeOptionalString_(rawInstansi, 160);

  var rawUnit = readPayloadField_(payload, 'unitKerja', 'unit_kerja');
  if (isCreate || rawUnit !== undefined) out.unit_kerja = sanitizeOptionalString_(rawUnit, 180);

  var rawUnor = readPayloadField_(payload, 'unor', 'unor');
  if (isCreate || rawUnor !== undefined) out.unor = sanitizeOptionalString_(rawUnor, 180);

  var rawLksdm = readPayloadField_(payload, 'lksdm', 'lksdm');
  if (isCreate || rawLksdm !== undefined) {
    var lksdmCheck = validateLksdm(rawLksdm, false, 'lksdm');
    out.lksdm = assertValidOrThrow(lksdmCheck) || '';
  }

  var rawStatusPeg = readPayloadField_(payload, 'statusKepegawaian', 'status_kepegawaian');
  if (isCreate || rawStatusPeg !== undefined) out.status_kepegawaian = sanitizeOptionalString_(rawStatusPeg, 80);

  var rawActive = readPayloadField_(payload, 'isActive', 'is_active');
  if (rawActive !== undefined) {
    if (typeof rawActive === 'boolean') {
      out.is_active = rawActive;
    } else if (rawActive === 'true' || rawActive === 'false') {
      out.is_active = rawActive === 'true';
    } else {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'isActive harus berupa boolean.', 'isActive');
    }
  } else if (isCreate) {
    out.is_active = true;
  }

  return out;
}

/**
 * Handler: searchPegawaiByNip
 */
function handleSearchPegawaiByNip_(context) {
  var payload = (context && context.payload) || {};
  var rawNip = readPayloadField_(payload, 'nip', 'nip');
  var cleanNip = assertValidOrThrow(validateNip(rawNip, 'nip'));
  var found = findActivePegawaiByNip(cleanNip, { activeOnly: payload.activeOnly === true });

  if (!found && payload.requireExists === true) {
    throw createApiException(
      API_ERROR_CODES.NIP_NOT_FOUND,
      'NIP ' + cleanNip + ' tidak ditemukan di MASTER_PEGAWAI.',
      'nip'
    );
  }

  return createApiSuccessResponse(
    {
      found: Boolean(found),
      nip: cleanNip,
      pegawai: formatPegawaiDto_(found)
    },
    found ? 'Data pegawai ditemukan' : 'NIP belum terdaftar di MASTER_PEGAWAI',
    null,
    context.requestId
  );
}

/**
 * Handler: listMasterPegawai
 */
function handleListMasterPegawai_(context) {
  var payload = (context && context.payload) || {};
  if (payload.forceRefresh === true && typeof invalidateDbSheetCache === 'function') {
    invalidateDbSheetCache(APP_SHEET_NAMES.MASTER_PEGAWAI);
  }
  var filterDef = (payload.filters && typeof payload.filters === 'object') ? payload.filters : {};
  var eqFilters = {};

  var unitFilter = readPayloadField_(filterDef, 'unitKerja', 'unit_kerja');
  if (unitFilter === undefined) unitFilter = readPayloadField_(payload, 'unitKerja', 'unit_kerja');
  if (unitFilter) eqFilters.unit_kerja = sanitizeOptionalString_(unitFilter, 180);

  var lksdmFilter = readPayloadField_(filterDef, 'lksdm', 'lksdm');
  if (lksdmFilter === undefined) lksdmFilter = readPayloadField_(payload, 'lksdm', 'lksdm');
  if (lksdmFilter) {
    eqFilters.lksdm = assertValidOrThrow(validateLksdm(lksdmFilter, true, 'lksdm'));
  }

  var statusPegFilter = readPayloadField_(filterDef, 'statusKepegawaian', 'status_kepegawaian');
  if (statusPegFilter === undefined) statusPegFilter = readPayloadField_(payload, 'statusKepegawaian', 'status_kepegawaian');
  if (statusPegFilter) eqFilters.status_kepegawaian = sanitizeOptionalString_(statusPegFilter, 80);

  var activeFilter = readPayloadField_(filterDef, 'isActive', 'is_active');
  if (activeFilter === undefined) activeFilter = readPayloadField_(payload, 'isActive', 'is_active');
  if (activeFilter !== undefined && activeFilter !== '') {
    eqFilters.is_active = (activeFilter === true || activeFilter === 'true');
  }

  var result = dbQuery(APP_SHEET_NAMES.MASTER_PEGAWAI, {
    search: sanitizeOptionalString_(payload.search, 120),
    searchFields: ['pegawai_id', 'nip', 'nama', 'unit_kerja', 'jabatan', 'instansi_asal'],
    filters: eqFilters,
    sortBy: sanitizeOptionalString_(payload.sortBy, 40) || 'nama',
    sortDir: sanitizeOptionalString_(payload.sortDir, 10) || 'asc',
    page: payload.page,
    pageSize: payload.pageSize,
    useCache: true
  });

  var items = result.items.map(function (r) { return formatPegawaiDto_(r); });
  return createApiSuccessResponse(
    { items: items },
    'Daftar MASTER_PEGAWAI berhasil diambil',
    result.meta,
    context.requestId
  );
}

/**
 * Handler: createMasterPegawai
 */
function handleCreateMasterPegawai_(context) {
  var payload = (context && context.payload) || {};
  var rawNip = readPayloadField_(payload, 'nip', 'nip');
  var cleanNip = assertValidOrThrow(validateNip(rawNip, 'nip'));
  var fields = validatePegawaiPayload_(payload, true);
  var actor = (context.session && context.session.username) || 'SYSTEM';
  var actorRole = (context.session && context.session.roleCode) || '';
  var ts = getWibTimestamp();

  var created = withDbScriptLock(function () {
    var existing = findActivePegawaiByNip(cleanNip);
    if (existing) {
      throw createApiException(
        API_ERROR_CODES.DUPLICATE_NIP_PROCESS,
        'NIP ' + cleanNip + ' sudah terdaftar di MASTER_PEGAWAI (' + existing.pegawai_id + ').',
        'nip'
      );
    }

    var recordToInsert = {
      nip: cleanNip,
      nama: fields.nama,
      no_hp: fields.no_hp,
      email: fields.email,
      jabatan: fields.jabatan,
      pangkat_golongan: fields.pangkat_golongan,
      tmt_golongan: fields.tmt_golongan,
      tgl_pensiun_simpeg: fields.tgl_pensiun_simpeg,
      instansi_asal: fields.instansi_asal,
      unit_kerja: fields.unit_kerja,
      unor: fields.unor,
      lksdm: fields.lksdm,
      status_kepegawaian: fields.status_kepegawaian,
      data_source: sanitizeOptionalString_(readPayloadField_(payload, 'dataSource', 'data_source'), 40) || 'MANUAL',
      is_active: fields.is_active,
      created_at: ts,
      created_by: actor,
      updated_at: ts,
      updated_by: actor,
      version: 1
    };

    return dbInsertRowLocked(APP_SHEET_NAMES.MASTER_PEGAWAI, recordToInsert, {
      entityType: DB_ENTITY_TYPES.PEGAWAI
    });
  });

  var dto = formatPegawaiDto_(created.record);
  writeMasterDataAudit_({
    actorUsername: actor,
    actorRole: actorRole,
    actionType: 'CREATE',
    entityType: APP_SHEET_NAMES.MASTER_PEGAWAI,
    entityId: dto.pegawai_id,
    nip: dto.nip,
    fieldName: 'CREATE_PEGAWAI',
    newValue: { pegawai_id: dto.pegawai_id, nip: dto.nip, nama: dto.nama },
    requestId: context.requestId
  });

  return createApiSuccessResponse(
    { pegawai: dto },
    'Data pegawai berhasil ditambahkan',
    null,
    context.requestId
  );
}

/**
 * Handler: updateMasterPegawai
 */
function handleUpdateMasterPegawai_(context) {
  var payload = (context && context.payload) || {};
  var pegawaiId = sanitizeOptionalString_(readPayloadField_(payload, 'pegawaiId', 'pegawai_id'), 40);
  if (!pegawaiId) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'pegawaiId wajib diisi.', 'pegawaiId');
  }

  var expectedVersion = (payload.expectedVersion !== undefined && payload.expectedVersion !== null)
    ? payload.expectedVersion
    : context.expectedVersion;
  var validVer = validateExpectedVersion(expectedVersion);

  var existing = dbFindById(APP_SHEET_NAMES.MASTER_PEGAWAI, pegawaiId, { useCache: false });
  if (!existing) {
    throw createApiException(
      API_ERROR_CODES.NIP_NOT_FOUND,
      'Data pegawai tidak ditemukan: ' + pegawaiId,
      'pegawaiId'
    );
  }

  var attemptedNip = readPayloadField_(payload, 'nip', 'nip');
  if (attemptedNip !== undefined && String(attemptedNip).trim() !== String(existing.nip || '').trim()) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'NIP tidak dapat diubah karena menjadi identitas unik pegawai.',
      'nip'
    );
  }

  var patch = validatePegawaiPayload_(payload, false);
  if (Object.keys(patch).length === 0) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Tidak ada kolom perubahan yang dikirim.',
      null
    );
  }

  var actor = (context.session && context.session.username) || 'SYSTEM';
  var actorRole = (context.session && context.session.roleCode) || '';
  patch.data_source = String(existing.data_source || '').trim().toUpperCase() === 'MANUAL' ? 'MANUAL' : 'MANUAL_EDITED';
  patch.updated_at = getWibTimestamp();
  patch.updated_by = actor;

  var updated = dbUpdateRowWithVersion(APP_SHEET_NAMES.MASTER_PEGAWAI, pegawaiId, validVer, patch);
  var dto = formatPegawaiDto_(updated.record);

  writeMasterDataAudit_({
    actorUsername: actor,
    actorRole: actorRole,
    actionType: 'UPDATE',
    entityType: APP_SHEET_NAMES.MASTER_PEGAWAI,
    entityId: dto.pegawai_id,
    nip: dto.nip,
    fieldName: Object.keys(patch).join(','),
    oldValue: { nama: existing.nama, unit_kerja: existing.unit_kerja, lksdm: existing.lksdm, is_active: existing.is_active },
    newValue: { nama: dto.nama, unit_kerja: dto.unit_kerja, lksdm: dto.lksdm, is_active: dto.is_active },
    requestId: context.requestId
  });

  return createApiSuccessResponse(
    { pegawai: dto },
    'Data pegawai berhasil diperbarui',
    null,
    context.requestId
  );
}

/**
 * Handler: getPegawaiDetail (Modul 5.6 — 360° read-only untuk Verifikator, kelola untuk non-Verifikator).
 */
function handleGetPegawaiDetail_(context) {
  var payload = (context && context.payload) || {};
  var rawPegawaiId = sanitizeOptionalString_(readPayloadField_(payload, 'pegawaiId', 'pegawai_id'), 40);
  var rawNip = readPayloadField_(payload, 'nip', 'nip');

  var pegawai = null;
  var targetNip = '';

  if (rawPegawaiId) {
    pegawai = dbFindById(APP_SHEET_NAMES.MASTER_PEGAWAI, rawPegawaiId, { useCache: false });
    if (pegawai) {
      targetNip = String(pegawai.nip || '');
    }
  } else if (rawNip !== undefined && rawNip !== null && String(rawNip).trim() !== '') {
    targetNip = assertValidOrThrow(validateNip(rawNip, 'nip'));
    pegawai = findActivePegawaiByNip(targetNip);
  } else {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Harap masukkan pegawaiId atau nip 18 digit.',
      'nip'
    );
  }

  var filterActiveByNip = function (sheetName) {
    if (!targetNip) return [];
    return dbFindByField(sheetName, 'nip', targetNip, { useCache: false }).filter(function (r) {
      return String(r.record_status || '').toUpperCase() !== APP_RECORD_STATUS.VOID;
    });
  };

  var pensiunRows = filterActiveByNip(APP_SHEET_NAMES.MASTER_PENSIUN);
  var mutasiRows = filterActiveByNip(APP_SHEET_NAMES.MASTER_MUTASI);
  var kpRows = filterActiveByNip(APP_SHEET_NAMES.MASTER_KP);

  if (!pegawai && !pensiunRows.length && !mutasiRows.length && !kpRows.length) {
    throw createApiException(
      API_ERROR_CODES.NIP_NOT_FOUND,
      'Data pegawai tidak ditemukan untuk ' + (rawPegawaiId || targetNip) + '.',
      rawPegawaiId ? 'pegawaiId' : 'nip'
    );
  }

  var joinHelper = typeof joinProcessRecordsWithVerifications_ === 'function'
    ? joinProcessRecordsWithVerifications_
    : function (rows) { return rows; };

  var pensiunList = joinHelper(pensiunRows, APP_PROCESS_TYPES.PENSIUN);
  var mutasiList = joinHelper(mutasiRows, APP_PROCESS_TYPES.MUTASI);
  var kpList = joinHelper(kpRows, APP_PROCESS_TYPES.KP);

  var roleCode = (context.session && context.session.roleCode) || '';
  var actorTeam = String((context.session && context.session.teamCode) || (typeof getTeamCodeForRole === 'function' ? getTeamCodeForRole(roleCode) : '') || '').toUpperCase();
  var isVerifier = typeof isVerifierRole === 'function' ? isVerifierRole(roleCode) : (String(roleCode).toUpperCase().indexOf('VERIFIKATOR_') === 0);
  var canManageMaster = evaluateRoleAccess(roleCode, 'MASTER_PEGAWAI', 'UPDATE').allowed;

  // Sinkronisasi riwayat perubahan Detail Pegawai 360° dengan AUDIT_LOG (ter-sanitasi & hormati isolasi tim).
  var auditHistory = [];
  try {
    var recIdSet = {};
    pensiunRows.concat(mutasiRows, kpRows).forEach(function (r) {
      if (r && r.record_id) recIdSet[String(r.record_id)] = true;
    });
    var verRowsForPeg = dbFindAll(APP_SHEET_NAMES.VERIFICATION_RECORDS, { useCache: false });
    var verIdToTeam = {};
    for (var vi = 0; vi < verRowsForPeg.length; vi++) {
      var vr = verRowsForPeg[vi];
      if (vr && vr.record_id && recIdSet[String(vr.record_id)]) {
        verIdToTeam[String(vr.verification_id)] = String(vr.team_code || '').toUpperCase();
      }
    }
    var rawLogs = dbFindAll(APP_SHEET_NAMES.AUDIT_LOG, { useCache: false });
    for (var li = 0; li < rawLogs.length; li++) {
      var lr = rawLogs[li];
      if (!lr) continue;
      var lNip = String(lr.nip || '').trim();
      var lEid = String(lr.entity_id || '').trim();
      var matchesPeg = (targetNip && lNip === targetNip)
        || (pegawai && lEid === String(pegawai.pegawai_id))
        || Object.prototype.hasOwnProperty.call(recIdSet, lEid)
        || Object.prototype.hasOwnProperty.call(verIdToTeam, lEid);
      if (!matchesPeg) continue;
      var lTeam = verIdToTeam[lEid] || String(lr.field_name || '').toUpperCase();
      var diffList = (typeof buildAuditDiffItems_ === 'function')
        ? buildAuditDiffItems_(lr.old_value, lr.new_value, lr.field_name)
        : [];
      var hideInternalNote = isVerifier && actorTeam && lTeam
        && ['BMNP', 'INSPEKTORAT', 'BPK', 'PUSDATIN', 'BKPUK', 'BAGIAN_GAJI'].indexOf(lTeam) !== -1
        && lTeam !== actorTeam;
      auditHistory.push({
        auditId: String(lr.audit_id || ''),
        timestamp: String(lr.timestamp || ''),
        actorUsername: String(lr.actor_username || '-'),
        actorRole: String(lr.actor_role || ''),
        actionType: String(lr.action_type || ''),
        actionLabel: (typeof getAuditActionLabel_ === 'function') ? getAuditActionLabel_(lr.action_type) : String(lr.action_type || ''),
        processType: String(lr.process_type || ''),
        periodId: String(lr.period_id || ''),
        teamCode: ['BMNP', 'INSPEKTORAT', 'BPK', 'PUSDATIN', 'BKPUK', 'BAGIAN_GAJI'].indexOf(lTeam) !== -1 ? lTeam : '',
        summaryChange: hideInternalNote
          ? 'Perubahan status verifikasi tim lain (catatan internal disembunyikan).'
          : ((typeof buildAuditSummaryLine_ === 'function') ? buildAuditSummaryLine_(diffList, lr.reason) : String(lr.reason || '—')),
        reason: hideInternalNote ? '' : ((typeof redactSensitiveAuditString_ === 'function') ? redactSensitiveAuditString_(lr.reason || '') : String(lr.reason || ''))
      });
    }
    auditHistory.sort(function (a, b) {
      return String(b.timestamp || '').localeCompare(String(a.timestamp || ''));
    });
    if (auditHistory.length > 30) {
      auditHistory = auditHistory.slice(0, 30);
    }
  } catch (audErr) {
    auditHistory = [];
  }

  return createApiSuccessResponse(
    {
      foundInMaster: Boolean(pegawai),
      pegawai: formatPegawaiDto_(pegawai),
      nip: targetNip || (pegawai ? pegawai.nip : ''),
      processHistory: {
        pensiun: pensiunList,
        mutasi: mutasiList,
        kp: kpList
      },
      summary: {
        pensiunCount: pensiunList.length,
        mutasiCount: mutasiList.length,
        kpCount: kpList.length
      },
      periodMatrix: (typeof buildEmployeePeriodHistoryMatrix_ === 'function' && targetNip)
        ? buildEmployeePeriodHistoryMatrix_(targetNip)
        : [],
      auditHistory: auditHistory,
      provisional: {
        kp: { isProvisional: true, openDecision: 'OPEN-02' }
      },
      permissions: {
        canEditPegawai: canManageMaster,
        canCreatePensiun: evaluateRoleAccess(roleCode, 'MASTER_PENSIUN', 'CREATE').allowed,
        canEditPensiun: evaluateRoleAccess(roleCode, 'MASTER_PENSIUN', 'UPDATE').allowed,
        canDeletePensiun: evaluateRoleAccess(roleCode, 'MASTER_PENSIUN', 'DELETE').allowed,
        canCreateMutasi: evaluateRoleAccess(roleCode, 'MASTER_MUTASI', 'CREATE').allowed,
        canEditMutasi: evaluateRoleAccess(roleCode, 'MASTER_MUTASI', 'UPDATE').allowed,
        canDeleteMutasi: evaluateRoleAccess(roleCode, 'MASTER_MUTASI', 'DELETE').allowed,
        canCreateKp: evaluateRoleAccess(roleCode, 'MASTER_KP', 'CREATE').allowed,
        canEditKp: evaluateRoleAccess(roleCode, 'MASTER_KP', 'UPDATE').allowed,
        canDeleteKp: evaluateRoleAccess(roleCode, 'MASTER_KP', 'DELETE').allowed
      }
    },
    'Detail pegawai berhasil diambil',
    null,
    context.requestId
  );
}
