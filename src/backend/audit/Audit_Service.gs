/**
 * @fileoverview Layanan baca, detail diff, dan ekspor CSV (khusus Admin/Super Admin) untuk
 * halaman Audit Log & Riwayat Perubahan (append-only, tanpa aksi edit/hapus).
 *
 * Fase 10 — Notification & Audit · Modul 10.2 (Audit Log & Riwayat Perubahan)
 * Prinsip arsitektur & keamanan:
 * - Zero akses langsung ke layanan global Google (seluruh I/O melalui DB_Repository.gs & DB_Lock.gs).
 * - Append-only ketat: tidak menyediakan endpoint update atau delete AUDIT_LOG.
 * - RBAC backend ketat: getAuditLogs & getAuditLogDetail hanya SUPER_ADMIN / ADMIN / TIM_MUKESRA;
 *   exportAuditLogs khusus SUPER_ADMIN & ADMIN; Verifikator & publik selalu ditolak.
 * - Ekspor CSV UTF-8 BOM dilengkapi proteksi formula injection dan dicatat kembali ke AUDIT_LOG.
 */

/** @const {Array<string>} */
var AUDIT_VIEW_ALLOWED_ROLES_ = Object.freeze(['SUPER_ADMIN', 'ADMIN', 'TIM_MUKESRA']);
/** @const {Array<string>} */
var AUDIT_EXPORT_ALLOWED_ROLES_ = Object.freeze(['SUPER_ADMIN', 'ADMIN']);
/** @const {number} */
var AUDIT_EXPORT_MAX_ROWS_ = 5000;

/**
 * Mendaftarkan seluruh endpoint Audit Log ke App_Router.gs.
 */
function registerAuditRoutes() {
  registerApiRoute('getAuditLogs', {
    requiresAuth: true,
    resource: 'AUDIT_LOG',
    permissionAction: 'VIEW',
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Mengambil daftar Audit Log terfilter & terpaginasi (read-only, append-only).',
    handler: handleGetAuditLogs_
  });

  registerApiRoute('getAuditLogDetail', {
    requiresAuth: true,
    resource: 'AUDIT_LOG',
    permissionAction: 'VIEW',
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Mengambil detail satu entri Audit Log beserta diff Nilai Lama → Nilai Baru ter-sanitasi.',
    handler: handleGetAuditLogDetail_
  });

  registerApiRoute('exportAuditLogs', {
    requiresAuth: true,
    resource: 'AUDIT_LOG',
    permissionAction: 'VIEW',
    allowedRoles: ['SUPER_ADMIN', 'ADMIN'],
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Ekspor CSV UTF-8 BOM Audit Log khusus Admin/Super Admin (tercatat di AUDIT_LOG).',
    handler: handleExportAuditLogs_
  });
}

/**
 * Double-check role di dalam service layer (pertahanan berlapis selain RBAC_Guard.gs).
 * @param {Object} session
 * @param {Array<string>} allowedRoles
 */
function assertAuditRoleAllowed_(session, allowedRoles) {
  var role = String((session && session.roleCode) || '').trim().toUpperCase();
  if (!role || allowedRoles.indexOf(role) === -1) {
    throw createApiException(
      API_ERROR_CODES.RBAC_FORBIDDEN,
      'Anda tidak memiliki izin untuk mengakses Audit Log.',
      'roleCode'
    );
  }
}

/**
 * Mengekstrak bagian tanggal YYYY-MM-DD dari timestamp WIB/ISO.
 * @param {*} rawTs
 * @return {string}
 */
function extractAuditDateOnly_(rawTs) {
  var s = String(rawTs === undefined || rawTs === null ? '' : rawTs).trim();
  if (!s) return '';
  var m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  var parsed = Date.parse(s);
  if (isFinite(parsed)) {
    var d = new Date(parsed);
    var pad = function (n) { return n < 10 ? ('0' + n) : String(n); };
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  return '';
}

/**
 * Membangun peta NIP -> Nama dari MASTER_PEGAWAI untuk pencarian cepat Audit Log.
 * @return {Object<string, string>}
 */
function buildNipToNameMapForAudit_() {
  var map = {};
  try {
    var pegRows = dbFindAll(APP_SHEET_NAMES.MASTER_PEGAWAI, { useCache: true });
    for (var i = 0; i < pegRows.length; i++) {
      var p = pegRows[i];
      if (p && p.nip) {
        map[String(p.nip).trim()] = String(p.nama || '');
      }
    }
  } catch (e) {
    // Best-effort lookup nama.
  }
  return map;
}

/**
 * Menormalkan label modul/layanan dari baris AUDIT_LOG.
 * @param {Object} row
 * @return {string}
 */
function resolveAuditModuleKey_(row) {
  var proc = String((row && row.process_type) || '').trim().toUpperCase();
  if (proc === 'PENSIUN' || proc === 'MUTASI' || proc === 'KP') return proc;
  var ent = String((row && row.entity_type) || '').trim().toUpperCase();
  if (ent === 'MASTER_PENSIUN' || ent === 'PENSIUN') return 'PENSIUN';
  if (ent === 'MASTER_MUTASI' || ent === 'MUTASI') return 'MUTASI';
  if (ent === 'MASTER_KP' || ent === 'KP') return 'KP';
  if (ent === 'PERIODS' || ent === 'PERIOD_SNAPSHOTS') return 'PERIODS';
  if (ent === 'IMPORT_LOG') return 'IMPORT';
  if (ent === 'REPORTS') return 'REPORTS';
  if (ent === 'USERS') return 'AUTH';
  if (ent === 'AUDIT_LOG') return 'AUDIT_LOG';
  return 'SYSTEM';
}

/**
 * Memformat satu baris AUDIT_LOG ke DTO aman (tanpa token/URL Drive mentah).
 * @param {Object} row
 * @param {Object<string, string>} nipNameMap
 * @param {boolean=} includeDetailDiff
 * @return {Object}
 */
function formatAuditLogDto_(row, nipNameMap, includeDetailDiff) {
  var act = String(row.action_type || '').trim().toUpperCase();
  var cat = getAuditActionCategory_(act);
  var diffItems = buildAuditDiffItems_(row.old_value, row.new_value, row.field_name);
  var nip = String(row.nip || '').trim();
  var moduleKey = resolveAuditModuleKey_(row);
  var safeReason = redactSensitiveAuditString_(row.reason || '');
  var dto = {
    auditId: String(row.audit_id || ''),
    timestamp: String(row.timestamp || ''),
    dateOnly: extractAuditDateOnly_(row.timestamp),
    actorUsername: String(row.actor_username || '-'),
    actorRole: String(row.actor_role || ''),
    actionType: act,
    actionLabel: getAuditActionLabel_(act),
    actionCategory: cat,
    actionCategoryLabel: AUDIT_CATEGORY_LABELS_ID_[cat] || cat,
    moduleKey: moduleKey,
    entityType: String(row.entity_type || ''),
    entityId: String(row.entity_id || ''),
    nip: nip,
    pegawaiNama: nip && nipNameMap && nipNameMap[nip] ? nipNameMap[nip] : '',
    processType: String(row.process_type || ''),
    periodId: String(row.period_id || ''),
    fieldName: String(row.field_name || ''),
    reason: safeReason,
    requestId: String(row.request_id || ''),
    summaryChange: buildAuditSummaryLine_(diffItems, safeReason),
    diffCount: diffItems.filter(function (d) { return d.changed; }).length || diffItems.length
  };
  if (includeDetailDiff) {
    dto.diffItems = diffItems;
    dto.oldSanitized = redactSensitiveAuditValue_(row.old_value, row.field_name);
    dto.newSanitized = redactSensitiveAuditValue_(row.new_value, row.field_name);
  }
  return dto;
}

/**
 * Menyaring dan mengurutkan baris AUDIT_LOG berdasarkan filter multi-kriteria.
 * @param {Object} payload
 * @return {{rows: Array<Object>, nipNameMap: Object<string, string>, filtersMeta: Object}}
 */
function queryFilteredAuditLogRows_(payload) {
  var p = (payload && typeof payload === 'object') ? payload : {};
  var allRows = dbFindAll(APP_SHEET_NAMES.AUDIT_LOG, { useCache: false });
  var nipNameMap = buildNipToNameMapForAudit_();

  var search = String(p.search || '').trim().toLowerCase();
  var dateFrom = String(p.dateFrom || p.date_from || '').trim();
  var dateTo = String(p.dateTo || p.date_to || '').trim();
  var actionFilter = String(p.actionType || p.action_type || 'ALL').trim().toUpperCase();
  var actorFilter = String(p.actorUsername || p.actor_username || '').trim().toLowerCase();
  var moduleFilter = String(p.processType || p.process_type || p.moduleKey || 'ALL').trim().toUpperCase();
  var periodFilter = String(p.periodId || p.period_id || '').trim().toUpperCase();

  var actorSet = {};
  var actionTypeSet = {};
  var filtered = [];

  for (var i = 0; i < allRows.length; i++) {
    var row = allRows[i];
    if (!row) continue;
    var rActor = String(row.actor_username || '').trim();
    var rAct = String(row.action_type || '').trim().toUpperCase();
    if (rActor) actorSet[rActor] = true;
    if (rAct) actionTypeSet[rAct] = true;

    var rDate = extractAuditDateOnly_(row.timestamp);
    if (dateFrom && rDate && rDate < dateFrom) continue;
    if (dateTo && rDate && rDate > dateTo) continue;
    if ((dateFrom || dateTo) && !rDate) continue;

    if (actorFilter && actorFilter !== 'ALL' && rActor.toLowerCase() !== actorFilter) continue;

    if (actionFilter && actionFilter !== 'ALL') {
      var rCat = getAuditActionCategory_(rAct);
      if (rAct !== actionFilter && rCat !== actionFilter) continue;
    }

    var rMod = resolveAuditModuleKey_(row);
    if (moduleFilter && moduleFilter !== 'ALL') {
      if (rMod !== moduleFilter && String(row.process_type || '').toUpperCase() !== moduleFilter) {
        continue;
      }
    }

    if (periodFilter && periodFilter !== 'ALL' && String(row.period_id || '').trim().toUpperCase() !== periodFilter) {
      continue;
    }

    if (search) {
      var rNip = String(row.nip || '').trim();
      var rName = rNip && nipNameMap[rNip] ? nipNameMap[rNip] : '';
      var hay = [
        row.audit_id || '',
        rActor,
        row.actor_role || '',
        rAct,
        getAuditActionLabel_(rAct),
        row.entity_type || '',
        row.entity_id || '',
        rNip,
        rName,
        row.period_id || '',
        row.field_name || '',
        redactSensitiveAuditString_(row.reason || '')
      ].join(' ').toLowerCase();
      if (hay.indexOf(search) === -1) continue;
    }

    filtered.push(row);
  }

  filtered.sort(function (a, b) {
    var cmp = String(b.timestamp || '').localeCompare(String(a.timestamp || ''));
    if (cmp !== 0) return cmp;
    return String(b.audit_id || '').localeCompare(String(a.audit_id || ''));
  });

  var categoryOptions = [{ code: 'ALL', label: 'Semua Aksi / Kategori' }];
  Object.keys(AUDIT_CATEGORY_LABELS_ID_).forEach(function (catKey) {
    categoryOptions.push({ code: catKey, label: AUDIT_CATEGORY_LABELS_ID_[catKey] });
  });

  var actionTypeOptions = Object.keys(actionTypeSet).sort().map(function (code) {
    return { code: code, label: getAuditActionLabel_(code) };
  });

  return {
    rows: filtered,
    nipNameMap: nipNameMap,
    filtersMeta: {
      actors: Object.keys(actorSet).sort(),
      actionCategories: categoryOptions,
      actionTypes: actionTypeOptions
    }
  };
}

/**
 * Handler: getAuditLogs
 */
function handleGetAuditLogs_(context) {
  assertAuditRoleAllowed_(context.session, AUDIT_VIEW_ALLOWED_ROLES_);
  var p = (context && context.payload) || {};
  var res = queryFilteredAuditLogRows_(p);

  var page = Math.max(1, parseInt(p.page, 10) || 1);
  var pageSize = Math.min(100, Math.max(1, parseInt(p.pageSize, 10) || 20));
  var totalItems = res.rows.length;
  var totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (page > totalPages) page = totalPages;
  var offset = (page - 1) * pageSize;

  var items = [];
  for (var i = offset; i < res.rows.length && i < offset + pageSize; i++) {
    items.push(formatAuditLogDto_(res.rows[i], res.nipNameMap, false));
  }

  var roleCode = String((context.session && context.session.roleCode) || '').toUpperCase();
  return createApiSuccessResponse(
    {
      items: items,
      pagination: {
        page: page,
        pageSize: pageSize,
        totalItems: totalItems,
        totalPages: totalPages
      },
      filtersMeta: res.filtersMeta,
      canExportCsv: AUDIT_EXPORT_ALLOWED_ROLES_.indexOf(roleCode) !== -1,
      appendOnly: true
    },
    'Data Audit Log berhasil diambil.',
    null,
    context.requestId
  );
}

/**
 * Handler: getAuditLogDetail
 */
function handleGetAuditLogDetail_(context) {
  assertAuditRoleAllowed_(context.session, AUDIT_VIEW_ALLOWED_ROLES_);
  var p = (context && context.payload) || {};
  var auditId = String(p.auditId || p.audit_id || '').trim();
  if (!auditId) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'auditId wajib diisi.', 'auditId');
  }
  var row = dbFindById(APP_SHEET_NAMES.AUDIT_LOG, auditId, { useCache: false });
  if (!row) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Entri Audit Log tidak ditemukan: ' + auditId, 'auditId');
  }
  var nipNameMap = buildNipToNameMapForAudit_();
  return createApiSuccessResponse(
    {
      item: formatAuditLogDto_(row, nipNameMap, true),
      appendOnly: true
    },
    'Detail Audit Log berhasil diambil.',
    null,
    context.requestId
  );
}

/**
 * Helper aman formula injection jika Export_Service.gs belum termuat di konteks terisolasi.
 */
function safeAuditCsvCell_(value, forcePlainText) {
  if (typeof sanitizeCsvExportCell_ === 'function') {
    return sanitizeCsvExportCell_(value, forcePlainText);
  }
  var str = (value === null || typeof value === 'undefined') ? '' : String(value);
  str = str.replace(/\u0000/g, '');
  if (forcePlainText && str && /^[0-9]+$/.test(str)) {
    return '="' + str + '"';
  }
  if (/^[=+\-@\t\r]/.test(str) || /^\s+[=+\-@]/.test(str)) {
    str = "'" + str;
  }
  if (str.indexOf('"') !== -1 || str.indexOf(',') !== -1 || str.indexOf('\n') !== -1 || str.indexOf('\r') !== -1) {
    return '"' + str.replace(/"/g, '""') + '"';
  }
  return str;
}

/**
 * Handler: exportAuditLogs (khusus SUPER_ADMIN dan ADMIN; dicatat kembali ke AUDIT_LOG).
 */
function handleExportAuditLogs_(context) {
  assertAuditRoleAllowed_(context.session, AUDIT_EXPORT_ALLOWED_ROLES_);
  var p = (context && context.payload) || {};
  var res = queryFilteredAuditLogRows_(p);
  var exportRows = res.rows.slice(0, AUDIT_EXPORT_MAX_ROWS_);

  var columns = [
    { key: 'auditId', label: 'Audit ID' },
    { key: 'timestamp', label: 'Waktu (WIB)' },
    { key: 'actorUsername', label: 'Aktor' },
    { key: 'actorRole', label: 'Role' },
    { key: 'actionCategoryLabel', label: 'Kategori' },
    { key: 'actionLabel', label: 'Aksi' },
    { key: 'moduleKey', label: 'Modul/Layanan' },
    { key: 'entityType', label: 'Entitas' },
    { key: 'entityId', label: 'ID Entitas' },
    { key: 'nip', label: 'NIP', plainText: true },
    { key: 'pegawaiNama', label: 'Nama Pegawai' },
    { key: 'periodId', label: 'Periode' },
    { key: 'fieldName', label: 'Kolom/Tim' },
    { key: 'summaryChange', label: 'Ringkasan Perubahan (Lama -> Baru)' },
    { key: 'reason', label: 'Alasan / Catatan' }
  ];

  var flatDtos = exportRows.map(function (row) {
    return formatAuditLogDto_(row, res.nipNameMap, false);
  });

  var csvContent;
  if (typeof buildSafeUtf8Csv_ === 'function') {
    csvContent = buildSafeUtf8Csv_(flatDtos, columns);
  } else {
    var lines = [columns.map(function (c) { return safeAuditCsvCell_(c.label, false); }).join(',')];
    for (var i = 0; i < flatDtos.length; i++) {
      var item = flatDtos[i];
      lines.push(columns.map(function (c) { return safeAuditCsvCell_(item[c.key], Boolean(c.plainText)); }).join(','));
    }
    csvContent = '\uFEFF' + lines.join('\r\n');
  }

  var ts = (typeof getWibTimestamp === 'function') ? getWibTimestamp() : new Date().toISOString();
  var dateTag = extractAuditDateOnly_(ts) || 'export';
  var filename = 'audit_log_mukesra_' + dateTag + '.csv';

  // Wajib catat aktivitas ekspor Audit Log ke AUDIT_LOG (append-only).
  writeSystemAuditLog_({
    actorUsername: (context.session && context.session.username) || 'SYSTEM',
    actorRole: (context.session && context.session.roleCode) || '',
    actionType: 'EXPORT_AUDIT_LOG',
    entityType: 'AUDIT_LOG',
    entityId: filename,
    processType: 'AUDIT_LOG',
    fieldName: 'CSV_UTF8_BOM',
    newValue: {
      format: 'CSV',
      rowCount: flatDtos.length,
      truncated: res.rows.length > AUDIT_EXPORT_MAX_ROWS_,
      filters: {
        search: String(p.search || ''),
        dateFrom: String(p.dateFrom || ''),
        dateTo: String(p.dateTo || ''),
        actionType: String(p.actionType || 'ALL'),
        actorUsername: String(p.actorUsername || ''),
        processType: String(p.processType || 'ALL')
      }
    },
    reason: 'Ekspor CSV UTF-8 BOM Audit Log oleh ' + ((context.session && context.session.username) || 'SYSTEM'),
    requestId: context.requestId
  });

  return createApiSuccessResponse(
    {
      filename: filename,
      mimeType: 'text/csv;charset=utf-8',
      content: csvContent,
      rowCount: flatDtos.length,
      totalMatched: res.rows.length,
      truncated: res.rows.length > AUDIT_EXPORT_MAX_ROWS_,
      generatedAt: ts
    },
    'Ekspor CSV Audit Log berhasil dibuat (' + flatDtos.length + ' baris).',
    null,
    context.requestId
  );
}
