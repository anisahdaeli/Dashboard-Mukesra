/**
 * @fileoverview Layanan login, logout, dan konteks sesi (route API Auth) untuk Dashboard Mukesra BRIN.
 *
 * Fase 3 — Authentication & Authorization · Modul 3.2 (Login dan validasi akses)
 * Pemilik: Agent 02 — Authentication Engineer
 *
 * Prinsip arsitektur:
 * - Menggunakan ulang identifyUser()/reverifyUserIdentityById() (Auth_Identity.gs) dan
 *   createSession()/authenticateSessionToken() (Auth_Session.gs); tanpa duplikasi logika.
 * - Route didaftarkan lewat registerAuthRoutes() yang dipanggil dari App_Router.gs.
 * - Event LOGIN / LOGIN_FAILED / LOGOUT dicatat append-only ke AUDIT_LOG (best-effort,
 *   tanpa pernah mencatat password).
 * - Tanpa akses langsung SpreadsheetApp/DriveApp/CacheService.
 * - Permissions & allowedMenus diisi Modul 3.3 (RBAC); sementara dikembalikan sebagai array kosong.
 */

/** @const {Object<string, string>} */
var AUTH_AUDIT_ACTIONS = Object.freeze({
  LOGIN: 'LOGIN',
  LOGIN_FAILED: 'LOGIN_FAILED',
  LOGOUT: 'LOGOUT'
});

/** @const {string} */
var AUTH_LOCKED_MESSAGE_ = 'Terlalu banyak percobaan login gagal. Coba lagi dalam 15 menit.';

/**
 * Mendaftarkan route Auth ke gateway: loginUser (publik), logoutUser, getSessionContext.
 * Idempoten (override).
 */
function registerAuthRoutes() {
  registerApiRoute('loginUser', {
    requiresAuth: false,
    override: true,
    description: 'Login username + password (Provisional Sheet Auth, rate-limited).',
    handler: handleLoginUser_
  });
  registerApiRoute('logoutUser', {
    requiresAuth: true,
    override: true,
    description: 'Mencabut sesi aktif.',
    handler: handleLogoutUser_
  });
  registerApiRoute('getSessionContext', {
    requiresAuth: true,
    override: true,
    description: 'Konteks sesi pengguna aktif.',
    handler: handleGetSessionContext_
  });
}

/**
 * @param {Object} context Konteks gateway.
 * @return {Object} Amplop sukses dengan data sesi.
 */
function handleLoginUser_(context) {
  var payload = (context && context.payload) || {};
  var requestId = context ? context.requestId : undefined;

  if (typeof payload.password === 'string' && payload.password.length > AUTH_PASSWORD_POLICY.MAX_LENGTH) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Password maksimal ' + AUTH_PASSWORD_POLICY.MAX_LENGTH + ' karakter.',
      'password'
    );
  }

  var usernameCheck = validateUsername(payload.username, 'username');
  var attempted = usernameCheck.valid ? usernameCheck.value : '';

  if (attempted && isLoginLocked(attempted)) {
    writeAuthAuditEvent_(AUTH_AUDIT_ACTIONS.LOGIN_FAILED, {
      username: attempted,
      reason: 'LOCKED',
      requestId: requestId
    });
    if (typeof dispatchRoleNotifications_ === 'function') {
      dispatchRoleNotifications_(['SUPER_ADMIN', 'ADMIN'], {
        eventType: 'SECURITY_ALERT',
        title: 'Peringatan Keamanan: Akun Terkunci Sementara',
        message: 'Percobaan login gagal berulang pada username "' + attempted + '" sehingga dikunci sementara 15 menit.',
        entityType: 'USERS',
        entityId: attempted
      });
    }
    throw createApiException(API_ERROR_CODES.AUTH_INVALID_CREDENTIALS, AUTH_LOCKED_MESSAGE_, null);
  }

  var identity;
  try {
    identity = identifyUser({ username: payload.username, password: payload.password });
  } catch (err) {
    if (err && err.isApiError === true && attempted) {
      if (err.code === API_ERROR_CODES.AUTH_INVALID_CREDENTIALS) {
        recordLoginFailure(attempted);
        writeAuthAuditEvent_(AUTH_AUDIT_ACTIONS.LOGIN_FAILED, {
          username: attempted,
          reason: err.code,
          requestId: requestId
        });
      } else if (err.code === API_ERROR_CODES.AUTH_USER_INACTIVE) {
        writeAuthAuditEvent_(AUTH_AUDIT_ACTIONS.LOGIN_FAILED, {
          username: attempted,
          reason: err.code,
          requestId: requestId
        });
      }
    }
    throw err;
  }

  var session = createSession(identity);
  clearLoginFailures(identity.user.username);
  updateLastLoginAt_(identity.user);
  writeAuthAuditEvent_(AUTH_AUDIT_ACTIONS.LOGIN, {
    username: identity.user.username,
    roleCode: identity.user.roleCode,
    entityId: identity.user.userId,
    requestId: requestId
  });

  var data = buildSessionResponseData_(identity.user, identity.role, session.expiresAt);
  data.sessionToken = session.sessionToken;
  return createApiSuccessResponse(data, 'Login berhasil', null, requestId);
}

/**
 * @param {Object} context Konteks gateway (sesi sudah tervalidasi).
 * @return {Object} Amplop sukses.
 */
function handleLogoutUser_(context) {
  revokeSession(context.sessionToken);
  var session = context.session || {};
  writeAuthAuditEvent_(AUTH_AUDIT_ACTIONS.LOGOUT, {
    username: session.username,
    roleCode: session.roleCode,
    entityId: session.userId,
    requestId: context.requestId
  });
  return createApiSuccessResponse({ loggedOut: true }, 'Logout berhasil', null, context.requestId);
}

/**
 * @param {Object} context Konteks gateway (sesi sudah tervalidasi).
 * @return {Object} Amplop sukses.
 */
function handleGetSessionContext_(context) {
  var session = context.session;
  var data = buildSessionResponseData_(session.user, session.role, session.expiresAt);
  return createApiSuccessResponse(data, 'Konteks sesi berhasil diambil', null, context.requestId);
}

/**
 * Membentuk data respons sesi aman (tanpa hash/salt/password).
 *
 * @param {Object} user Identitas aman.
 * @param {Object} role Metadata role.
 * @param {string} expiresAt Timestamp kedaluwarsa ISO WIB.
 * @return {Object}
 */
function buildSessionResponseData_(user, role, expiresAt) {
  var permissions = (typeof getEffectivePermissionsForRole === 'function')
    ? getEffectivePermissionsForRole(user.roleCode)
    : [];
  var allowedMenus = (typeof getAllowedMenusForRole === 'function')
    ? getAllowedMenusForRole(user.roleCode)
    : [];

  return {
    expiresAt: expiresAt,
    user: {
      userId: user.userId,
      username: user.username,
      nama: user.nama,
      email: user.email,
      roleCode: user.roleCode,
      teamCode: user.teamCode
    },
    role: role,
    permissions: permissions,
    allowedMenus: allowedMenus,
    activePeriod: findActivePeriodSummary_()
  };
}

/**
 * @return {?{periodId: string, label: string, periodStatus: string}} Periode berstatus AKTIF pertama atau null.
 */
function findActivePeriodSummary_() {
  var period = dbFindOne(APP_SHEET_NAMES.PERIODS, { period_status: APP_PERIOD_STATUS.AKTIF });
  if (!period) {
    return null;
  }
  if (typeof formatPeriodDto_ === 'function') {
    var dto = formatPeriodDto_(period);
    return {
      periodId: dto.periodId,
      scopeType: dto.scopeType,
      scopeLabel: dto.scopeLabel,
      year: dto.year,
      startMonth: dto.startMonth,
      endMonth: dto.endMonth,
      coveredPeriodIds: dto.coveredPeriodIds,
      coveredRangeLabel: dto.coveredRangeLabel,
      label: dto.label,
      periodStatus: dto.periodStatus
    };
  }
  return {
    periodId: period.period_id,
    label: period.label,
    periodStatus: period.period_status
  };
}

/**
 * Memperbarui last_login_at tanpa menaikkan version (best-effort).
 *
 * @param {Object} user Identitas aman.
 */
function updateLastLoginAt_(user) {
  try {
    var ts = getWibTimestamp();
    withDbScriptLock(function () {
      dbUpdateRow(APP_SHEET_NAMES.USERS, user.userId, {
        last_login_at: ts,
        updated_at: ts,
        updated_by: user.username
      });
    });
  } catch (err) {
    console.error('[AUTH_LAST_LOGIN_ERROR]', (err && err.message) ? err.message : String(err));
  }
}

/**
 * Mencatat event autentikasi ke AUDIT_LOG (append-only, best-effort).
 *
 * @param {string} actionType Salah satu AUTH_AUDIT_ACTIONS.
 * @param {{username?: string, roleCode?: string, entityId?: string, reason?: string, requestId?: string}} info Detail event.
 */
function writeAuthAuditEvent_(actionType, info) {
  try {
    var data = info || {};
    dbInsertRowLocked(APP_SHEET_NAMES.AUDIT_LOG, {
      timestamp: getWibTimestamp(),
      actor_username: data.username || 'ANONYMOUS',
      actor_role: data.roleCode || '',
      action_type: actionType,
      entity_type: APP_SHEET_NAMES.USERS,
      entity_id: data.entityId || '',
      reason: data.reason || '',
      request_id: data.requestId || ''
    }, { entityType: DB_ENTITY_TYPES.AUDIT_LOG });
  } catch (err) {
    console.error('[AUTH_AUDIT_ERROR]', (err && err.message) ? err.message : String(err));
  }
}
