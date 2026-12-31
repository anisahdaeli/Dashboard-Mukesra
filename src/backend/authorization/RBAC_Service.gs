/**
 * @fileoverview Layanan Role-Based Access Control (RBAC): seeding & pemuatan ROLE_PERMISSIONS
 * dengan cache referensi, evaluasi akses role/aksi/tim, menu dinamis, dan route checkAccess/getRolePermissions.
 *
 * Fase 3 — Authentication & Authorization · Modul 3.3 (Role-Based Access Control)
 * Pemilik: Agent 03 — Authorization Engineer
 *
 * Prinsip arsitektur:
 * - Seluruh pembacaan/penulisan ROLES dan ROLE_PERMISSIONS wajib melalui DB_Repository.gs / DB_Lock.gs.
 * - Tanpa akses langsung SpreadsheetApp, DriveApp, CacheService, atau LockService.
 * - Fail-closed: role tidak dikenal, role nonaktif, atau tuple izin hilang selalu ditolak.
 * - Tidak mendaftarkan authorizeApiRequest global (dicadangkan untuk Modul 3.5 RBAC_Guard.gs).
 * - Handler route bersifat privat (berakhiran _) agar tidak terekspos ke google.script.run.
 */

/** @const {string} */
var RBAC_USER_AUDIT_ACTION_ = 'USER_CHANGE';
/** @const {number} */
var RBAC_USER_NAME_MAX_LEN_ = 120;
/** @const {number} */
var RBAC_USER_REASON_MIN_LEN_ = 3;
/** @const {Array<string>} */
var RBAC_USER_SORTABLE_FIELDS_ = Object.freeze([
  'user_id',
  'username',
  'nama',
  'email',
  'role_code',
  'team_code',
  'status',
  'last_login_at',
  'created_at',
  'updated_at'
]);

/** @type {{source: ?string, rows: ?Array<Object>, index: ?Object<string, Object>, roles: ?Array<Object>, rolesMap: ?Object<string, Object>}} */
var RBAC_EXEC_CACHE_ = {
  source: null,
  rows: null,
  index: null,
  roles: null,
  rolesMap: null
};

/**
 * Melakukan seeding idempotent 342 baris kanonik ke sheet ROLE_PERMISSIONS (terlindung ScriptLock).
 *
 * @param {Object=} options { timeoutMs?: number }.
 * @return {{sheetName: string, inserted: number, skipped: number, totalCanonical: number}}
 */
function ensureRolePermissionsSeeded(options) {
  var opts = (options && typeof options === 'object') ? options : {};
  return withDbScriptLock(function () {
    var canonical = getCanonicalRolePermissionsData();
    var existing = dbFindAll(APP_SHEET_NAMES.ROLE_PERMISSIONS, { useCache: false });
    var existingKeys = {};

    for (var i = 0; i < existing.length; i++) {
      var row = existing[i];
      var key = buildRbacTupleKey_(row.role_code, row.resource, row.action);
      existingKeys[key] = true;
    }

    var toInsert = [];
    var skipped = 0;
    for (var j = 0; j < canonical.length; j++) {
      var cand = canonical[j];
      var candKey = buildRbacTupleKey_(cand.role_code, cand.resource, cand.action);
      if (existingKeys[candKey]) {
        skipped += 1;
        continue;
      }
      existingKeys[candKey] = true;
      toInsert.push(cand);
    }

    if (toInsert.length > 0) {
      dbInsertRows(APP_SHEET_NAMES.ROLE_PERMISSIONS, toInsert);
    }

    invalidateRbacCache();
    return {
      sheetName: APP_SHEET_NAMES.ROLE_PERMISSIONS,
      inserted: toInsert.length,
      skipped: skipped,
      totalCanonical: canonical.length
    };
  }, { timeoutMs: opts.timeoutMs });
}

/**
 * Menghapus memo cache eksekusi dan cache referensi CacheService untuk ROLES & ROLE_PERMISSIONS.
 */
function invalidateRbacCache() {
  RBAC_EXEC_CACHE_.source = null;
  RBAC_EXEC_CACHE_.rows = null;
  RBAC_EXEC_CACHE_.index = null;
  RBAC_EXEC_CACHE_.roles = null;
  RBAC_EXEC_CACHE_.rolesMap = null;

  if (typeof invalidateDbReferenceCache === 'function') {
    invalidateDbReferenceCache(APP_SHEET_NAMES.ROLE_PERMISSIONS);
    invalidateDbReferenceCache(APP_SHEET_NAMES.ROLES);
  }
}

/**
 * Memuat katalog 9 role dari tabel referensi ROLES (fallback definisi kanonik bila kosong).
 *
 * @param {Object=} options { forceRefresh?: boolean }.
 * @return {Array<Object>}
 */
function getRolesCatalog(options) {
  var opts = (options && typeof options === 'object') ? options : {};
  var forceRefresh = opts.forceRefresh === true;

  if (!forceRefresh && RBAC_EXEC_CACHE_.roles !== null) {
    return cloneRbacRolesList_(RBAC_EXEC_CACHE_.roles);
  }

  var rows = dbGetReferenceTable(APP_SHEET_NAMES.ROLES, { forceRefresh: forceRefresh });
  var sourceList = (Array.isArray(rows) && rows.length > 0) ? rows : getCanonicalRolesDefinitions();
  var normalized = [];
  var map = {};

  for (var i = 0; i < sourceList.length; i++) {
    var item = sourceList[i];
    var roleCode = String(item.role_code || '').trim().toUpperCase();
    if (!roleCode) {
      continue;
    }
    var entry = {
      roleCode: roleCode,
      roleName: String(item.role_name || roleCode).trim(),
      teamCode: String(item.team_code || '').trim().toUpperCase(),
      description: String(item.description || '').trim(),
      isVerifier: item.is_verifier === true,
      isActive: item.is_active !== false
    };
    normalized.push(entry);
    map[roleCode] = entry;
  }

  RBAC_EXEC_CACHE_.roles = normalized;
  RBAC_EXEC_CACHE_.rolesMap = map;
  return cloneRbacRolesList_(normalized);
}

/**
 * Memuat matriks ROLE_PERMISSIONS melalui DB_Repository cache referensi.
 * Bila sheet berisi data, isi sheet bersifat otoritatif (tuple hilang ditolak fail-closed).
 *
 * @param {Object=} options { forceRefresh?: boolean }.
 * @return {{source: string, rows: Array<Object>, total: number}}
 */
function getRolePermissionsMatrix(options) {
  var opts = (options && typeof options === 'object') ? options : {};
  var forceRefresh = opts.forceRefresh === true;

  if (forceRefresh || RBAC_EXEC_CACHE_.rows === null) {
    var sheetRows = dbGetReferenceTable(APP_SHEET_NAMES.ROLE_PERMISSIONS, { forceRefresh: forceRefresh });
    var hasSheetData = Array.isArray(sheetRows) && sheetRows.length > 0;
    var rawRows = hasSheetData ? sheetRows : getCanonicalRolePermissionsData();
    var normalized = [];
    var index = {};

    for (var i = 0; i < rawRows.length; i++) {
      var r = rawRows[i];
      var roleCode = String(r.role_code || '').trim().toUpperCase();
      var resource = String(r.resource || '').trim().toUpperCase();
      var action = String(r.action || '').trim().toUpperCase();
      if (!roleCode || !resource || !action) {
        continue;
      }
      var isAllowed = r.is_allowed === true;
      var rawScope = String(r.scope || '').trim().toUpperCase();
      var scope = isAllowed && Object.prototype.hasOwnProperty.call(RBAC_SCOPES, rawScope)
        ? rawScope
        : (isAllowed ? RBAC_SCOPES.NONE : RBAC_SCOPES.NONE);
      if (isAllowed && scope === RBAC_SCOPES.NONE) {
        isAllowed = false;
      }

      var entry = {
        permissionId: String(r.permission_id || '').trim(),
        roleCode: roleCode,
        resource: resource,
        action: action,
        scope: scope,
        allowedFields: isAllowed ? parseAllowedFieldsJson(r.allowed_fields_json) : [],
        isAllowed: isAllowed
      };
      normalized.push(entry);
      index[buildRbacTupleKey_(roleCode, resource, action)] = entry;
    }

    RBAC_EXEC_CACHE_.source = hasSheetData ? 'SHEET' : 'CANONICAL_FALLBACK';
    RBAC_EXEC_CACHE_.rows = normalized;
    RBAC_EXEC_CACHE_.index = index;
  }

  return {
    source: RBAC_EXEC_CACHE_.source,
    rows: RBAC_EXEC_CACHE_.rows.map(function (item) {
      return applyDynamicImportPolicy_(item);
    }),
    total: RBAC_EXEC_CACHE_.rows.length
  };
}

/**
 * Mengevaluasi izin satu (roleCode, resource, action) secara fail-closed.
 * Mendukung pemeriksaan lintas tim (targetTeamCode) untuk scope OWN_TEAM.
 *
 * @param {*} roleCode Kode role pengguna.
 * @param {*} resource Nama resource.
 * @param {*} action Nama aksi.
 * @param {Object=} options { teamCode?: string, targetTeamCode?: string, forceRefresh?: boolean }.
 * @return {{allowed: boolean, scope: string, allowedFields: Array<string>, roleCode: string, teamCode: string, resource: string, action: string, code: ?string, reason: ?string}}
 */
function evaluateRoleAccess(roleCode, resource, action, options) {
  var opts = (options && typeof options === 'object') ? options : {};
  var normRole = (typeof roleCode === 'string') ? roleCode.trim().toUpperCase() : '';
  var normResource = (typeof resource === 'string') ? resource.trim().toUpperCase() : '';
  var normAction = (typeof action === 'string') ? action.trim().toUpperCase() : '';
  var mappedTeam = (typeof opts.teamCode === 'string' && opts.teamCode.trim())
    ? opts.teamCode.trim().toUpperCase()
    : getTeamCodeForRole(normRole);

  if (!isValidRbacRole(normRole) || !normResource || !normAction) {
    return {
      allowed: false,
      scope: RBAC_SCOPES.NONE,
      allowedFields: [],
      roleCode: normRole,
      teamCode: mappedTeam,
      resource: normResource,
      action: normAction,
      code: API_ERROR_CODES.RBAC_FORBIDDEN,
      reason: 'INVALID_INPUT'
    };
  }

  var roleMeta = findCachedRoleMeta_(normRole, opts.forceRefresh === true);
  if (!roleMeta || roleMeta.isActive === false) {
    return {
      allowed: false,
      scope: RBAC_SCOPES.NONE,
      allowedFields: [],
      roleCode: normRole,
      teamCode: mappedTeam,
      resource: normResource,
      action: normAction,
      code: API_ERROR_CODES.AUTH_USER_INACTIVE,
      reason: 'ROLE_INACTIVE'
    };
  }

  // Pastikan matriks sudah dimuat (menghormati forceRefresh).
  getRolePermissionsMatrix({ forceRefresh: opts.forceRefresh === true });
  var rawRule = RBAC_EXEC_CACHE_.index[buildRbacTupleKey_(normRole, normResource, normAction)] || null;
  var rule = rawRule ? applyDynamicImportPolicy_(rawRule) : null;

  if (!rule || rule.isAllowed !== true) {
    return {
      allowed: false,
      scope: RBAC_SCOPES.NONE,
      allowedFields: [],
      roleCode: normRole,
      teamCode: mappedTeam,
      resource: normResource,
      action: normAction,
      code: API_ERROR_CODES.RBAC_FORBIDDEN,
      reason: 'PERMISSION_DENIED'
    };
  }

  var targetTeam = (typeof opts.targetTeamCode === 'string') ? opts.targetTeamCode.trim().toUpperCase() : '';
  if (rule.scope === RBAC_SCOPES.OWN_TEAM && targetTeam) {
    if (!mappedTeam || targetTeam !== mappedTeam) {
      return {
        allowed: false,
        scope: RBAC_SCOPES.OWN_TEAM,
        allowedFields: [],
        roleCode: normRole,
        teamCode: mappedTeam,
        resource: normResource,
        action: normAction,
        code: API_ERROR_CODES.RBAC_COLUMN_FORBIDDEN,
        reason: 'CROSS_TEAM_FORBIDDEN'
      };
    }
  }

  return {
    allowed: true,
    scope: rule.scope,
    allowedFields: rule.allowedFields.slice(),
    roleCode: normRole,
    teamCode: mappedTeam,
    resource: normResource,
    action: normAction,
    code: null,
    reason: null
  };
}

/**
 * Mengembalikan daftar izin efektif (isAllowed === true) untuk sebuah role.
 *
 * @param {*} roleCode Kode role.
 * @param {Object=} options { forceRefresh?: boolean }.
 * @return {Array<{resource: string, action: string, scope: string, allowedFields: Array<string>}>}
 */
function getEffectivePermissionsForRole(roleCode, options) {
  var opts = (options && typeof options === 'object') ? options : {};
  var normRole = (typeof roleCode === 'string') ? roleCode.trim().toUpperCase() : '';
  if (!isValidRbacRole(normRole)) {
    return [];
  }

  var roleMeta = findCachedRoleMeta_(normRole, opts.forceRefresh === true);
  if (!roleMeta || roleMeta.isActive === false) {
    return [];
  }

  var matrix = getRolePermissionsMatrix({ forceRefresh: opts.forceRefresh === true });
  var result = [];
  for (var i = 0; i < matrix.rows.length; i++) {
    var item = matrix.rows[i];
    if (item.roleCode === normRole && item.isAllowed === true) {
      result.push({
        resource: item.resource,
        action: item.action,
        scope: item.scope,
        allowedFields: item.allowedFields.slice()
      });
    }
  }
  return result;
}

/**
 * Mengembalikan daftar menu sidebar yang diizinkan bagi sebuah role (terurut).
 *
 * @param {*} roleCode Kode role.
 * @param {Object=} options { forceRefresh?: boolean }.
 * @return {Array<Object>}
 */
function getAllowedMenusForRole(roleCode, options) {
  var opts = (options && typeof options === 'object') ? options : {};
  var catalog = getRbacMenuCatalog();
  var allowedMenus = [];

  for (var i = 0; i < catalog.length; i++) {
    var menu = catalog[i];
    var matchedScope = null;

    for (var j = 0; j < menu.requirements.length; j++) {
      var req = menu.requirements[j];
      var decision = evaluateRoleAccess(roleCode, req.resource, req.action, {
        forceRefresh: opts.forceRefresh === true && i === 0 && j === 0
      });
      if (decision.allowed) {
        matchedScope = decision.scope;
        break;
      }
    }

    if (matchedScope !== null) {
      var isVerifRole = isVerifierRole(roleCode);
      if (isVerifRole && menu.menuId === 'verification') {
        allowedMenus.push({
          menuId: 'team-monitoring',
          page: 'team-monitoring',
          group: 'VERIFIKASI',
          label: 'Pusat Monitoring Kinerja',
          scope: matchedScope,
          readOnly: false,
          sortOrder: menu.sortOrder,
          isProvisional: false,
          openDecision: null
        });
      } else {
        allowedMenus.push({
          menuId: menu.menuId,
          page: menu.page,
          group: menu.group,
          label: menu.label,
          scope: matchedScope,
          readOnly: matchedScope === RBAC_SCOPES.READ_ONLY,
          sortOrder: menu.sortOrder,
          isProvisional: menu.isProvisional,
          openDecision: menu.openDecision
        });
      }
    }
  }

  allowedMenus.sort(function (a, b) { return a.sortOrder - b.sortOrder; });
  return allowedMenus;
}

/**
 * Memeriksa apakah role tertentu berhak mengakses halaman (slug page).
 *
 * @param {*} roleCode Kode role.
 * @param {*} pageSlug Slug halaman (misal 'dashboard', 'pensiun', 'settings-users').
 * @return {{allowed: boolean, menu: ?Object}}
 */
function canAccessPage(roleCode, pageSlug) {
  var slug = (typeof pageSlug === 'string') ? pageSlug.trim().toLowerCase() : '';
  if (!slug) {
    return { allowed: false, menu: null };
  }
  var menus = getAllowedMenusForRole(roleCode);
  for (var i = 0; i < menus.length; i++) {
    if (menus[i].page === slug) {
      return { allowed: true, menu: menus[i] };
    }
  }
  return { allowed: false, menu: null };
}

/**
 * Memvalidasi kewenangan mengelola akun target berdasarkan role (OPEN-06 / TC-RBAC-03).
 * ADMIN tidak boleh mengubah/membuat/menonaktifkan akun SUPER_ADMIN.
 *
 * @param {*} actorRoleCode Role pelaku.
 * @param {*} targetRoleCode Role akun target.
 * @return {boolean}
 */
function canManageTargetUserRole(actorRoleCode, targetRoleCode) {
  var actor = (typeof actorRoleCode === 'string') ? actorRoleCode.trim().toUpperCase() : '';
  var target = (typeof targetRoleCode === 'string') ? targetRoleCode.trim().toUpperCase() : '';

  if (!isValidRbacRole(actor) || !isValidRbacRole(target)) {
    return false;
  }
  if (actor === APP_ROLES.SUPER_ADMIN) {
    return true;
  }
  if (actor === APP_ROLES.ADMIN) {
    return target !== APP_ROLES.SUPER_ADMIN;
  }
  return false;
}

/**
 * Mengambil daftar pengguna terkelola dengan pencarian, filter role/status, sorting, & pagination.
 * Khusus SUPER_ADMIN dan ADMIN (OPEN-06).
 *
 * @param {Object=} params { search?, roleCode?, status?, sortBy?, sortDir?, page?, pageSize? }.
 * @param {Object} actorSession Konteks sesi pelaku.
 * @return {{items: Array<Object>, roles: Array<Object>, assignableRoles: Array<Object>, meta: Object}}
 */
function listManagedUsers(params, actorSession) {
  assertUserManagerActor_(actorSession);
  var raw = (params && typeof params === 'object' && !Array.isArray(params)) ? params : {};
  var filters = {};

  if (raw.roleCode !== undefined && raw.roleCode !== null && String(raw.roleCode).trim() !== '') {
    var normRole = String(raw.roleCode).trim().toUpperCase();
    if (!isValidRbacRole(normRole)) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Kode role filter tidak valid: ' + normRole, 'roleCode');
    }
    filters.role_code = normRole;
  }

  if (raw.status !== undefined && raw.status !== null && String(raw.status).trim() !== '') {
    var normStatus = String(raw.status).trim().toUpperCase();
    if (normStatus !== APP_USER_STATUS.AKTIF && normStatus !== APP_USER_STATUS.NONAKTIF) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Status filter harus AKTIF atau NONAKTIF.', 'status');
    }
    filters.status = normStatus;
  }

  var rawSortBy = (typeof raw.sortBy === 'string') ? raw.sortBy.trim() : '';
  var sortBy = RBAC_USER_SORTABLE_FIELDS_.indexOf(rawSortBy) !== -1 ? rawSortBy : 'user_id';
  var result = dbQuery(APP_SHEET_NAMES.USERS, {
    search: raw.search,
    searchFields: ['user_id', 'username', 'nama', 'email', 'role_code', 'team_code'],
    filters: filters,
    sortBy: sortBy,
    sortDir: raw.sortDir,
    page: raw.page,
    pageSize: raw.pageSize,
    stripSensitive: true,
    useCache: false
  });

  var roles = getRolesCatalog();
  var assignableRoles = roles.filter(function (r) {
    return canManageTargetUserRole(actorSession.roleCode, r.roleCode);
  });

  return {
    items: result.items.map(function (row) {
      return formatManagedUserOutput_(row, actorSession.roleCode, actorSession.userId);
    }),
    roles: roles,
    assignableRoles: assignableRoles,
    meta: result.meta
  };
}

/**
 * Membuat akun pengguna baru pada sheet USERS dengan password ter-hash SHA-256 salted.
 * ADMIN dilarang membuat akun SUPER_ADMIN (OPEN-06).
 *
 * @param {Object} payload { username, nama, email?, roleCode, teamCode?, initialPassword, status? }.
 * @param {Object} actorSession Konteks sesi pelaku.
 * @param {string=} requestId Request ID aktif untuk audit log.
 * @return {{user: Object}}
 */
function createManagedUser(payload, actorSession, requestId) {
  assertUserManagerActor_(actorSession);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Payload createUser harus berupa objek.', null);
  }

  var usernameCheck = validateUsername(payload.username, 'username');
  if (!usernameCheck.valid) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      usernameCheck.errors[0] ? usernameCheck.errors[0].message : 'Username tidak valid.',
      'username',
      usernameCheck.errors
    );
  }
  var username = usernameCheck.value;
  var nama = validateManagedUserName_(payload.nama);

  var emailCheck = validateEmail(payload.email, false, 'email');
  if (!emailCheck.valid) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      emailCheck.errors[0] ? emailCheck.errors[0].message : 'Format email tidak valid.',
      'email',
      emailCheck.errors
    );
  }
  var email = emailCheck.value || '';

  var roleCode = (typeof payload.roleCode === 'string') ? payload.roleCode.trim().toUpperCase() : '';
  if (!isValidRbacRole(roleCode)) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Kode role tidak valid.', 'roleCode');
  }
  if (!canManageTargetUserRole(actorSession.roleCode, roleCode)) {
    throw createApiException(
      API_ERROR_CODES.RBAC_FORBIDDEN,
      'Admin tidak diizinkan membuat akun dengan role Super Admin.',
      'roleCode'
    );
  }

  var teamCode = resolveAndValidateUserTeamCode_(roleCode, payload.teamCode);
  var status = (payload.status !== undefined && payload.status !== null && String(payload.status).trim() !== '')
    ? String(payload.status).trim().toUpperCase()
    : APP_USER_STATUS.AKTIF;
  if (status !== APP_USER_STATUS.AKTIF && status !== APP_USER_STATUS.NONAKTIF) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Status akun harus AKTIF atau NONAKTIF.', 'status');
  }

  var pwCheck = validatePasswordStrength(payload.initialPassword, 'initialPassword');
  if (!pwCheck.valid) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      pwCheck.errors[0] ? pwCheck.errors[0].message : 'Password awal tidak memenuhi kebijakan.',
      'initialPassword',
      pwCheck.errors
    );
  }
  var credential = createPasswordCredential(payload.initialPassword);

  var inserted = withDbScriptLock(function () {
    var dupUser = dbFindByField(APP_SHEET_NAMES.USERS, 'username', username, {
      caseInsensitive: true,
      stripSensitive: true,
      useCache: false
    });
    if (dupUser.length > 0) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Username sudah terdaftar: ' + username, 'username');
    }
    if (email) {
      var dupEmail = dbFindByField(APP_SHEET_NAMES.USERS, 'email', email, {
        caseInsensitive: true,
        stripSensitive: true,
        useCache: false
      });
      if (dupEmail.length > 0) {
        throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Email sudah digunakan akun lain.', 'email');
      }
    }

    var ts = getWibTimestamp();
    var userId = generateDbEntityId(DB_ENTITY_TYPES.USER);
    var record = {
      user_id: userId,
      username: username,
      nama: nama,
      email: email,
      role_code: roleCode,
      team_code: teamCode,
      password_hash: credential.password_hash,
      password_salt: credential.password_salt,
      status: status,
      last_login_at: '',
      created_at: ts,
      created_by: actorSession.username,
      updated_at: ts,
      updated_by: actorSession.username,
      version: 1
    };
    return dbInsertRow(APP_SHEET_NAMES.USERS, record, { stripSensitive: true });
  });

  writeRbacUserAuditEvent_(actorSession, {
    entityId: inserted.record.user_id,
    fieldName: 'CREATE_USER',
    oldValue: '',
    newValue: JSON.stringify({
      username: username,
      nama: nama,
      email: email,
      roleCode: roleCode,
      teamCode: teamCode,
      status: status
    }),
    reason: 'Pembuatan akun pengguna baru',
    requestId: requestId
  });

  return {
    user: formatManagedUserOutput_(inserted.record, actorSession.roleCode, actorSession.userId)
  };
}

/**
 * Memperbarui data pengguna (nama, email, roleCode, teamCode, dan/atau resetPassword) dengan optimistic locking.
 * ADMIN dilarang mengubah akun SUPER_ADMIN maupun menetapkan role SUPER_ADMIN (OPEN-06).
 *
 * @param {Object} payload { userId, nama?, email?, roleCode?, teamCode?, resetPassword?, expectedVersion? }.
 * @param {Object} actorSession Konteks sesi pelaku.
 * @param {?number=} expectedVersionFromEnvelope expectedVersion dari request envelope.
 * @param {string=} requestId Request ID aktif.
 * @return {{user: Object}}
 */
function updateManagedUser(payload, actorSession, expectedVersionFromEnvelope, requestId) {
  assertUserManagerActor_(actorSession);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Payload updateUser harus berupa objek.', null);
  }

  var userId = (typeof payload.userId === 'string') ? payload.userId.trim() : '';
  if (!userId) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Field userId wajib diisi.', 'userId');
  }

  var rawExpectedVersion = (payload.expectedVersion !== undefined && payload.expectedVersion !== null)
    ? payload.expectedVersion
    : expectedVersionFromEnvelope;
  var expectedVersion = validateExpectedVersion(rawExpectedVersion);

  var outcome = withDbScriptLock(function () {
    var existing = dbFindById(APP_SHEET_NAMES.USERS, userId, { stripSensitive: true, useCache: false });
    if (!existing) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Akun pengguna tidak ditemukan.', 'userId');
    }

    if (payload.username !== undefined
      && String(payload.username).trim().toLowerCase() !== String(existing.username || '').trim().toLowerCase()) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Username bersifat permanen dan tidak dapat diubah.', 'username');
    }

    if (!canManageTargetUserRole(actorSession.roleCode, existing.role_code)) {
      throw createApiException(
        API_ERROR_CODES.RBAC_FORBIDDEN,
        'Admin tidak diizinkan mengubah akun Super Admin.',
        'userId'
      );
    }

    var hasChangeInput = false;
    var patch = {};
    var changedFields = [];
    var beforeAudit = {};
    var afterAudit = {};

    if (payload.nama !== undefined) {
      hasChangeInput = true;
      var nextNama = validateManagedUserName_(payload.nama);
      patch.nama = nextNama;
      changedFields.push('nama');
      beforeAudit.nama = existing.nama;
      afterAudit.nama = nextNama;
    }

    if (payload.email !== undefined) {
      hasChangeInput = true;
      var emailCheck = validateEmail(payload.email, false, 'email');
      if (!emailCheck.valid) {
        throw createApiException(
          API_ERROR_CODES.VALIDATION_ERROR,
          emailCheck.errors[0] ? emailCheck.errors[0].message : 'Format email tidak valid.',
          'email',
          emailCheck.errors
        );
      }
      var nextEmail = emailCheck.value || '';
      if (nextEmail && nextEmail.toLowerCase() !== String(existing.email || '').trim().toLowerCase()) {
        var dupEmails = dbFindByField(APP_SHEET_NAMES.USERS, 'email', nextEmail, {
          caseInsensitive: true,
          stripSensitive: true,
          useCache: false
        });
        for (var e = 0; e < dupEmails.length; e++) {
          if (dupEmails[e].user_id !== existing.user_id) {
            throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Email sudah digunakan akun lain.', 'email');
          }
        }
      }
      patch.email = nextEmail;
      changedFields.push('email');
      beforeAudit.email = existing.email || '';
      afterAudit.email = nextEmail;
    }

    var nextRoleCode = existing.role_code;
    if (payload.roleCode !== undefined) {
      hasChangeInput = true;
      var candRole = (typeof payload.roleCode === 'string') ? payload.roleCode.trim().toUpperCase() : '';
      if (!isValidRbacRole(candRole)) {
        throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Kode role tidak valid.', 'roleCode');
      }
      if (!canManageTargetUserRole(actorSession.roleCode, candRole)) {
        throw createApiException(
          API_ERROR_CODES.RBAC_FORBIDDEN,
          'Admin tidak diizinkan menetapkan role Super Admin.',
          'roleCode'
        );
      }
      if (existing.user_id === actorSession.userId && candRole !== existing.role_code) {
        throw createApiException(
          API_ERROR_CODES.VALIDATION_ERROR,
          'Tidak dapat mengubah role akun sendiri yang sedang login.',
          'roleCode'
        );
      }
      nextRoleCode = candRole;
      patch.role_code = nextRoleCode;
      changedFields.push('role_code');
      beforeAudit.roleCode = existing.role_code;
      afterAudit.roleCode = nextRoleCode;
    }

    if (payload.roleCode !== undefined || payload.teamCode !== undefined) {
      hasChangeInput = true;
      var rawTeamForCheck = payload.teamCode !== undefined
        ? payload.teamCode
        : (nextRoleCode === existing.role_code ? existing.team_code : '');
      var nextTeamCode = resolveAndValidateUserTeamCode_(nextRoleCode, rawTeamForCheck);
      patch.team_code = nextTeamCode;
      if (changedFields.indexOf('team_code') === -1) {
        changedFields.push('team_code');
      }
      beforeAudit.teamCode = existing.team_code || '';
      afterAudit.teamCode = nextTeamCode;
    }

    var hasResetPw = payload.resetPassword !== undefined && payload.resetPassword !== null && String(payload.resetPassword) !== '';
    if (hasResetPw) {
      hasChangeInput = true;
      var pwCheck = validatePasswordStrength(payload.resetPassword, 'resetPassword');
      if (!pwCheck.valid) {
        throw createApiException(
          API_ERROR_CODES.VALIDATION_ERROR,
          pwCheck.errors[0] ? pwCheck.errors[0].message : 'Password baru tidak memenuhi kebijakan.',
          'resetPassword',
          pwCheck.errors
        );
      }
      var newCred = createPasswordCredential(payload.resetPassword);
      patch.password_hash = newCred.password_hash;
      patch.password_salt = newCred.password_salt;
      changedFields.push('password_reset');
      afterAudit.passwordReset = true;
    }

    if (!hasChangeInput) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Tidak ada field perubahan yang dikirim.', null);
    }

    patch.updated_at = getWibTimestamp();
    patch.updated_by = actorSession.username;

    var updated = dbUpdateRowWithVersion(APP_SHEET_NAMES.USERS, existing.user_id, expectedVersion, patch, {
      throwIfNotFound: true,
      stripSensitive: true
    });

    return {
      record: updated.record,
      changedFields: changedFields,
      beforeAudit: beforeAudit,
      afterAudit: afterAudit
    };
  });

  writeRbacUserAuditEvent_(actorSession, {
    entityId: outcome.record.user_id,
    fieldName: outcome.changedFields.join(','),
    oldValue: JSON.stringify(outcome.beforeAudit),
    newValue: JSON.stringify(outcome.afterAudit),
    reason: 'Pembaruan data akun pengguna',
    requestId: requestId
  });

  return {
    user: formatManagedUserOutput_(outcome.record, actorSession.roleCode, actorSession.userId)
  };
}

/**
 * Mengaktifkan atau menonaktifkan akun pengguna (wajib alasan & expectedVersion).
 * Sesi aktif milik akun NONAKTIF langsung tertolak oleh authenticateSessionToken pada request berikutnya.
 *
 * @param {Object} payload { userId, status, reason, expectedVersion? }.
 * @param {Object} actorSession Konteks sesi pelaku.
 * @param {?number=} expectedVersionFromEnvelope expectedVersion dari request envelope.
 * @param {string=} requestId Request ID aktif.
 * @return {{user: Object}}
 */
function toggleManagedUserStatus(payload, actorSession, expectedVersionFromEnvelope, requestId) {
  assertUserManagerActor_(actorSession);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Payload toggleUserStatus harus berupa objek.', null);
  }

  var userId = (typeof payload.userId === 'string') ? payload.userId.trim() : '';
  if (!userId) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Field userId wajib diisi.', 'userId');
  }

  var nextStatus = (typeof payload.status === 'string') ? payload.status.trim().toUpperCase() : '';
  if (nextStatus !== APP_USER_STATUS.AKTIF && nextStatus !== APP_USER_STATUS.NONAKTIF) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Status harus AKTIF atau NONAKTIF.', 'status');
  }

  var reason = (typeof payload.reason === 'string') ? payload.reason.trim() : '';
  if (reason.length < RBAC_USER_REASON_MIN_LEN_) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Alasan perubahan status wajib diisi minimal ' + RBAC_USER_REASON_MIN_LEN_ + ' karakter.',
      'reason'
    );
  }

  var rawExpectedVersion = (payload.expectedVersion !== undefined && payload.expectedVersion !== null)
    ? payload.expectedVersion
    : expectedVersionFromEnvelope;
  var expectedVersion = validateExpectedVersion(rawExpectedVersion);

  var outcome = withDbScriptLock(function () {
    var existing = dbFindById(APP_SHEET_NAMES.USERS, userId, { stripSensitive: true, useCache: false });
    if (!existing) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Akun pengguna tidak ditemukan.', 'userId');
    }

    if (!canManageTargetUserRole(actorSession.roleCode, existing.role_code)) {
      throw createApiException(
        API_ERROR_CODES.RBAC_FORBIDDEN,
        'Admin tidak diizinkan mengubah status akun Super Admin.',
        'userId'
      );
    }

    if (existing.user_id === actorSession.userId && nextStatus === APP_USER_STATUS.NONAKTIF) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Tidak dapat menonaktifkan akun sendiri yang sedang login.',
        'status'
      );
    }

    var updated = dbUpdateRowWithVersion(APP_SHEET_NAMES.USERS, existing.user_id, expectedVersion, {
      status: nextStatus,
      updated_at: getWibTimestamp(),
      updated_by: actorSession.username
    }, {
      throwIfNotFound: true,
      stripSensitive: true
    });

    return {
      previousStatus: existing.status,
      record: updated.record
    };
  });

  writeRbacUserAuditEvent_(actorSession, {
    entityId: outcome.record.user_id,
    fieldName: 'status',
    oldValue: outcome.previousStatus,
    newValue: nextStatus,
    reason: reason,
    requestId: requestId
  });

  return {
    user: formatManagedUserOutput_(outcome.record, actorSession.roleCode, actorSession.userId)
  };
}

/**
 * Mendaftarkan route API Modul 3.3 & 3.4 ke gateway App_Router.gs (idempoten).
 */
function registerRbacRoutes() {
  registerApiRoute('checkAccess', {
    requiresAuth: true,
    override: true,
    description: 'Memeriksa izin resource/action/tim untuk pengguna aktif.',
    handler: handleCheckAccess_
  });

  registerApiRoute('getRolePermissions', {
    requiresAuth: true,
    allowedRoles: [APP_ROLES.SUPER_ADMIN],
    override: true,
    description: 'Mengambil daftar role dan matriks izin ROLE_PERMISSIONS (khusus SUPER_ADMIN).',
    handler: handleGetRolePermissions_
  });

  registerApiRoute('getUserList', {
    requiresAuth: true,
    allowedRoles: [APP_ROLES.SUPER_ADMIN, APP_ROLES.ADMIN],
    override: true,
    description: 'Daftar akun pengguna dengan pencarian, filter, dan pagination (SUPER_ADMIN/ADMIN).',
    handler: handleGetUserList_
  });

  registerApiRoute('createUser', {
    requiresAuth: true,
    allowedRoles: [APP_ROLES.SUPER_ADMIN, APP_ROLES.ADMIN],
    override: true,
    description: 'Membuat akun pengguna baru (ADMIN dilarang membuat SUPER_ADMIN).',
    handler: handleCreateUser_
  });

  registerApiRoute('updateUser', {
    requiresAuth: true,
    allowedRoles: [APP_ROLES.SUPER_ADMIN, APP_ROLES.ADMIN],
    override: true,
    description: 'Memperbarui data pengguna dengan optimistic locking (ADMIN dilarang mengubah SUPER_ADMIN).',
    handler: handleUpdateUser_
  });

  registerApiRoute('toggleUserStatus', {
    requiresAuth: true,
    allowedRoles: [APP_ROLES.SUPER_ADMIN, APP_ROLES.ADMIN],
    override: true,
    description: 'Mengaktifkan atau menonaktifkan akun pengguna wajib alasan (OPEN-06).',
    handler: handleToggleUserStatus_
  });
}

/**
 * @param {Object} context Konteks gateway.
 * @return {Object}
 */
function handleGetUserList_(context) {
  var res = listManagedUsers(context.payload, context.session);
  return createApiSuccessResponse(
    {
      items: res.items,
      roles: res.roles,
      assignableRoles: res.assignableRoles
    },
    'Daftar pengguna berhasil diambil',
    res.meta,
    context.requestId
  );
}

/**
 * @param {Object} context Konteks gateway.
 * @return {Object}
 */
function handleCreateUser_(context) {
  var res = createManagedUser(context.payload, context.session, context.requestId);
  return createApiSuccessResponse(res, 'Pengguna baru berhasil ditambahkan', null, context.requestId);
}

/**
 * @param {Object} context Konteks gateway.
 * @return {Object}
 */
function handleUpdateUser_(context) {
  var res = updateManagedUser(context.payload, context.session, context.expectedVersion, context.requestId);
  return createApiSuccessResponse(res, 'Data pengguna berhasil diperbarui', null, context.requestId);
}

/**
 * @param {Object} context Konteks gateway.
 * @return {Object}
 */
function handleToggleUserStatus_(context) {
  var res = toggleManagedUserStatus(context.payload, context.session, context.expectedVersion, context.requestId);
  return createApiSuccessResponse(res, 'Status pengguna berhasil diperbarui', null, context.requestId);
}

/**
 * @param {Object} actorSession Sesi pelaku.
 */
function assertUserManagerActor_(actorSession) {
  var actorRole = actorSession && typeof actorSession.roleCode === 'string'
    ? actorSession.roleCode.trim().toUpperCase()
    : '';
  if (actorRole !== APP_ROLES.SUPER_ADMIN && actorRole !== APP_ROLES.ADMIN) {
    throw createApiException(
      API_ERROR_CODES.RBAC_FORBIDDEN,
      'Anda tidak memiliki izin untuk mengelola pengguna.',
      null
    );
  }
}

/**
 * @param {*} rawNama Nama lengkap kandidat.
 * @return {string}
 */
function validateManagedUserName_(rawNama) {
  if (typeof rawNama !== 'string') {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Nama lengkap wajib berupa teks.', 'nama');
  }
  var trimmed = rawNama.trim();
  if (trimmed.length < 2 || trimmed.length > RBAC_USER_NAME_MAX_LEN_) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Nama lengkap wajib antara 2 dan ' + RBAC_USER_NAME_MAX_LEN_ + ' karakter.',
      'nama'
    );
  }
  return trimmed;
}

/**
 * @param {string} roleCode Kode role tervalidasi.
 * @param {*} rawTeamCode Kode tim opsional dari input.
 * @return {string}
 */
function resolveAndValidateUserTeamCode_(roleCode, rawTeamCode) {
  var provided = (typeof rawTeamCode === 'string') ? rawTeamCode.trim().toUpperCase() : '';
  if (isVerifierRole(roleCode)) {
    var expected = getTeamCodeForRole(roleCode);
    if (provided && provided !== expected) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'teamCode untuk ' + roleCode + ' wajib bernilai ' + expected + '.',
        'teamCode'
      );
    }
    return expected;
  }
  if (provided) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Role ' + roleCode + ' tidak boleh memiliki teamCode.',
      'teamCode'
    );
  }
  return '';
}

/**
 * @param {Object} row Record USERS tersanitasi.
 * @param {string} actorRoleCode Role pelaku.
 * @param {string} actorUserId user_id pelaku.
 * @return {Object}
 */
function formatManagedUserOutput_(row, actorRoleCode, actorUserId) {
  var roleCode = String(row.role_code || '').trim().toUpperCase();
  var status = String(row.status || '').trim().toUpperCase();
  var userId = String(row.user_id || '').trim();
  return {
    userId: userId,
    username: String(row.username || '').trim().toLowerCase(),
    nama: String(row.nama || '').trim(),
    email: String(row.email || '').trim().toLowerCase(),
    roleCode: roleCode,
    teamCode: String(row.team_code || '').trim().toUpperCase(),
    status: status,
    isActive: status === APP_USER_STATUS.AKTIF,
    lastLoginAt: row.last_login_at || '',
    createdAt: row.created_at || '',
    createdBy: row.created_by || '',
    updatedAt: row.updated_at || '',
    updatedBy: row.updated_by || '',
    version: (typeof row.version === 'number' && isFinite(row.version)) ? row.version : 1,
    canManage: canManageTargetUserRole(actorRoleCode, roleCode),
    isSelf: userId === actorUserId
  };
}

/**
 * Mencatat audit perubahan pengguna (USER_CHANGE) bersifat best-effort tanpa password/hash/salt.
 *
 * @param {Object} actorSession Sesi pelaku.
 * @param {{entityId: string, fieldName: string, oldValue: string, newValue: string, reason: string, requestId?: string}} info
 */
function writeRbacUserAuditEvent_(actorSession, info) {
  try {
    dbInsertRowLocked(APP_SHEET_NAMES.AUDIT_LOG, {
      timestamp: getWibTimestamp(),
      actor_username: (actorSession && actorSession.username) || 'SYSTEM',
      actor_role: (actorSession && actorSession.roleCode) || '',
      action_type: RBAC_USER_AUDIT_ACTION_,
      entity_type: APP_SHEET_NAMES.USERS,
      entity_id: info.entityId || '',
      field_name: info.fieldName || '',
      old_value: info.oldValue || '',
      new_value: info.newValue || '',
      reason: info.reason || '',
      request_id: info.requestId || ''
    }, { entityType: DB_ENTITY_TYPES.AUDIT_LOG });
  } catch (err) {
    console.error('[RBAC_USER_AUDIT_ERROR]', (err && err.message) ? err.message : String(err));
  }
}

/**
 * @param {Object} context Konteks gateway.
 * @return {Object} Amplop respons sukses checkAccess.
 */
function handleCheckAccess_(context) {
  var payload = (context && context.payload) || {};
  var resource = (typeof payload.resource === 'string') ? payload.resource.trim().toUpperCase() : '';
  var action = (typeof payload.action === 'string') ? payload.action.trim().toUpperCase() : '';

  if (!resource) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Field resource wajib diisi.', 'resource');
  }
  if (!action) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Field action wajib diisi.', 'action');
  }

  var session = context.session || {};
  var targetTeamCode = (typeof payload.targetTeamCode === 'string') ? payload.targetTeamCode.trim().toUpperCase() : '';
  var decision = evaluateRoleAccess(session.roleCode, resource, action, {
    teamCode: session.teamCode,
    targetTeamCode: targetTeamCode
  });

  return createApiSuccessResponse(
    {
      allowed: decision.allowed,
      scope: decision.scope,
      allowedFields: decision.allowedFields,
      roleCode: decision.roleCode,
      teamCode: decision.teamCode,
      resource: decision.resource,
      action: decision.action
    },
    decision.allowed ? 'Akses diizinkan' : 'Akses tidak diizinkan',
    null,
    context.requestId
  );
}

/**
 * @param {Object} context Konteks gateway.
 * @return {Object} Amplop respons sukses getRolePermissions.
 */
function handleGetRolePermissions_(context) {
  var payload = (context && context.payload) || {};
  var filterRole = '';

  if (payload.roleCode !== undefined && payload.roleCode !== null && String(payload.roleCode).trim() !== '') {
    filterRole = String(payload.roleCode).trim().toUpperCase();
    if (!isValidRbacRole(filterRole)) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Kode role tidak valid: ' + filterRole,
        'roleCode'
      );
    }
  }

  var roles = getRolesCatalog();
  var matrix = getRolePermissionsMatrix();
  var filtered = filterRole
    ? matrix.rows.filter(function (row) { return row.roleCode === filterRole; })
    : matrix.rows;

  return createApiSuccessResponse(
    {
      roles: filterRole ? roles.filter(function (r) { return r.roleCode === filterRole; }) : roles,
      permissions: filtered,
      totalPermissions: filtered.length,
      source: matrix.source
    },
    'Daftar izin role berhasil diambil',
    null,
    context.requestId
  );
}

/**
 * Menerapkan toggle dinamis OPEN-06-IMPORT (TIM_MUKESRA import Pensiun) tanpa mengubah seed kanonik.
 *
 * @param {Object} item Satu entri matriks ternormalisasi.
 * @return {Object}
 */
function applyDynamicImportPolicy_(item) {
  // Kebijakan RBAC final: Import & Rekonsiliasi (termasuk Mutasi) serta tulis/hapus Master Data
  // dibatasi eksklusif untuk ADMIN dan SUPER_ADMIN. TIM_MUKESRA hanya read-only pada Master Data.
  var isRestrictedForMukesra = item.roleCode === APP_ROLES.TIM_MUKESRA && (
    ((item.resource === RBAC_RESOURCES.IMPORT_PENSIUN || item.resource === RBAC_RESOURCES.IMPORT_MUTASI) && item.action === RBAC_ACTIONS.IMPORT)
    || ((item.resource === RBAC_RESOURCES.MASTER_PEGAWAI
      || item.resource === RBAC_RESOURCES.MASTER_PENSIUN
      || item.resource === RBAC_RESOURCES.MASTER_MUTASI
      || item.resource === RBAC_RESOURCES.MASTER_KP)
      && (item.action === RBAC_ACTIONS.CREATE || item.action === RBAC_ACTIONS.UPDATE || item.action === RBAC_ACTIONS.DELETE))
  );
  if (isRestrictedForMukesra) {
    return {
      permissionId: item.permissionId,
      roleCode: item.roleCode,
      resource: item.resource,
      action: item.action,
      scope: RBAC_SCOPES.NONE,
      allowedFields: [],
      isAllowed: false
    };
  }

  // Izinkan ADMIN & SUPER_ADMIN untuk aksi DELETE pada Master Pensiun/Mutasi/KP (termasuk DB lama yang belum di-reseed).
  var isAdminMasterDelete = (item.roleCode === APP_ROLES.ADMIN || item.roleCode === APP_ROLES.SUPER_ADMIN)
    && (item.resource === RBAC_RESOURCES.MASTER_PENSIUN
      || item.resource === RBAC_RESOURCES.MASTER_MUTASI
      || item.resource === RBAC_RESOURCES.MASTER_KP)
    && item.action === RBAC_ACTIONS.DELETE;
  if (isAdminMasterDelete) {
    return {
      permissionId: item.permissionId,
      roleCode: item.roleCode,
      resource: item.resource,
      action: item.action,
      scope: RBAC_SCOPES.ALL,
      allowedFields: ['*'],
      isAllowed: true
    };
  }

  // Kompatibilitas mundur sheet ROLE_PERMISSIONS yang sudah ter-seed:
  // ADMIN & TIM_MUKESRA berwenang memeriksa/memverifikasi/minta revisi dari menu Verifikasi Dokumen;
  // DOCUMENTS:UPLOAD tetap least-privilege (SUPER_ADMIN & tim pemilik saja; SK lewat SK_DOCUMENTS).
  var isCoordinator = item.roleCode === APP_ROLES.ADMIN || item.roleCode === APP_ROLES.TIM_MUKESRA;
  if (isCoordinator) {
    if (item.resource === RBAC_RESOURCES.VERIFICATION && item.action === RBAC_ACTIONS.VERIFY) {
      return {
        permissionId: item.permissionId,
        roleCode: item.roleCode,
        resource: item.resource,
        action: item.action,
        scope: RBAC_SCOPES.ALL,
        allowedFields: RBAC_VERIFIER_EDITABLE_FIELDS.slice(),
        isAllowed: true
      };
    }
    if (item.resource === RBAC_RESOURCES.VERIFICATION && item.action === RBAC_ACTIONS.REQUEST_REVISION) {
      return {
        permissionId: item.permissionId,
        roleCode: item.roleCode,
        resource: item.resource,
        action: item.action,
        scope: RBAC_SCOPES.ALL,
        allowedFields: ['needs_revision', 'verification_notes'],
        isAllowed: true
      };
    }
  }

  return {
    permissionId: item.permissionId,
    roleCode: item.roleCode,
    resource: item.resource,
    action: item.action,
    scope: item.scope,
    allowedFields: item.allowedFields.slice(),
    isAllowed: item.isAllowed
  };
}

/**
 * @param {string} roleCode Kode role huruf besar.
 * @param {boolean} forceRefresh Paksa muat ulang ROLES.
 * @return {?Object}
 */
function findCachedRoleMeta_(roleCode, forceRefresh) {
  if (forceRefresh || RBAC_EXEC_CACHE_.rolesMap === null) {
    getRolesCatalog({ forceRefresh: forceRefresh });
  }
  return Object.prototype.hasOwnProperty.call(RBAC_EXEC_CACHE_.rolesMap, roleCode)
    ? RBAC_EXEC_CACHE_.rolesMap[roleCode]
    : null;
}

/**
 * @param {*} roleCode Kode role.
 * @param {*} resource Resource.
 * @param {*} action Aksi.
 * @return {string}
 */
function buildRbacTupleKey_(roleCode, resource, action) {
  return String(roleCode || '').trim().toUpperCase()
    + '::' + String(resource || '').trim().toUpperCase()
    + '::' + String(action || '').trim().toUpperCase();
}

/**
 * @param {Array<Object>} roles Daftar role.
 * @return {Array<Object>}
 */
function cloneRbacRolesList_(roles) {
  return roles.map(function (r) {
    return {
      roleCode: r.roleCode,
      roleName: r.roleName,
      teamCode: r.teamCode,
      description: r.description,
      isVerifier: r.isVerifier,
      isActive: r.isActive
    };
  });
}
