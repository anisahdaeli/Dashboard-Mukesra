/**
 * @fileoverview Router dan API Gateway terpusat untuk Dashboard Mukesra BRIN.
 *
 * Fase 1 — Core Application · Modul 1.3 (Router dan API Gateway)
 * Pemilik: Agent 00 — Project Orchestrator & System Architect
 *
 * Prinsip arsitektur:
 * - Seluruh panggilan RPC frontend melalui Code.gs -> apiRequest() -> dispatchApiRequest().
 * - Validasi amplop permintaan, autentikasi, otorisasi RBAC (fail-closed), dan
 *   normalisasi error dilakukan terpusat di gateway.
 * - Tidak mengakses SpreadsheetApp atau DriveApp secara langsung.
 */

/** @const {string} */
var ROUTER_MODULE_ID_ = '1.3-router-gateway';
/** @const {RegExp} */
var ROUTER_ACTION_PATTERN_ = /^[A-Za-z][A-Za-z0-9_.-]{1,63}$/;
/** @const {RegExp} */
var ROUTER_PERIOD_ID_PATTERN_ = /^PRD-(?:ALL|\d{4}-(0[1-9]|1[0-2]|Q[1-4]|S[1-2]|ALL)|\d{4}(0[1-9]|1[0-2])-\d{4}(0[1-9]|1[0-2]))$/;
/** @const {number} */
var ROUTER_CLIENT_REQ_ID_MAX_LEN_ = 100;

/** @type {Object<string, Object>} */
var API_ROUTE_REGISTRY_ = {};
/** @type {boolean} */
var API_ROUTES_INITIALIZED_ = false;

/**
 * Mendaftarkan definisi route API ke dalam registry terpusat.
 *
 * @param {string} action Nama action unik (misal: 'system.ping', 'getPensiunList').
 * @param {Object} config Konfigurasi route { handler, requiresAuth, resource, permissionAction, allowedRoles, description, override }.
 * @return {Object} Definisi route yang telah dinormalisasi dan didaftarkan.
 */
function registerApiRoute(action, config) {
  ensureSystemRoutesRegistered_();
  return registerApiRouteInternal_(action, config);
}

/**
 * Mengambil definisi route berdasarkan nama action.
 *
 * @param {string} action Nama action API.
 * @return {?Object} Definisi route atau null bila tidak ditemukan.
 */
function getApiRoute(action) {
  ensureSystemRoutesRegistered_();
  if (typeof action !== 'string') {
    return null;
  }
  return Object.prototype.hasOwnProperty.call(API_ROUTE_REGISTRY_, action)
    ? API_ROUTE_REGISTRY_[action]
    : null;
}

/**
 * Mengembalikan daftar seluruh nama action API yang terdaftar secara terurut.
 *
 * @return {Array<string>} Daftar nama action.
 */
function listRegisteredApiActions() {
  ensureSystemRoutesRegistered_();
  return Object.keys(API_ROUTE_REGISTRY_).sort();
}

/**
 * Pintu masuk tunggal API Gateway yang dipanggil oleh apiRequest() pada Code.gs.
 *
 * @param {Object} requestEnvelope Amplop permintaan sesuai docs/API_CONTRACT.md.
 * @return {Object} Amplop respons terstandarisasi 7-field.
 */
function dispatchApiRequest(requestEnvelope) {
  var startedAtMs = Date.now();
  var requestId = generateRequestId();
  if (typeof resetDbExecutionCache_ === 'function') {
    resetDbExecutionCache_();
  }

  try {
    ensureSystemRoutesRegistered_();

    var validation = validateRequestEnvelope_(requestEnvelope);
    if (!validation.valid) {
      return createApiErrorResponse(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Format permintaan API tidak valid.',
        validation.errors,
        null,
        requestId
      );
    }

    var normalized = validation.normalized;
    var route = getApiRoute(normalized.action);
    if (!route) {
      return createApiErrorResponse(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Action API tidak dikenali: ' + normalized.action,
        [createApiErrorItem(API_ERROR_CODES.VALIDATION_ERROR, 'Action API tidak terdaftar.', 'action')],
        null,
        requestId
      );
    }

    var session = null;
    if (route.requiresAuth) {
      var authCheck = authenticateGatewayRequest_(normalized, requestId);
      if (!authCheck.ok) {
        return authCheck.response;
      }
      session = authCheck.session;

      var authzCheck = authorizeGatewayRequest_(session, route, normalized, requestId);
      if (!authzCheck.ok) {
        return authzCheck.response;
      }
    }

    var context = {
      action: normalized.action,
      payload: normalized.payload,
      sessionToken: normalized.sessionToken,
      periodId: normalized.periodId,
      expectedVersion: normalized.expectedVersion,
      clientRequestId: normalized.clientRequestId,
      requestId: requestId,
      session: session
    };

    var result = route.handler(context);
    var finalResponse;
    if (isApiResponseEnvelope(result)) {
      if (!result.requestId) {
        result.requestId = requestId;
      }
      finalResponse = result;
    } else {
      finalResponse = createApiSuccessResponse(result, 'OK', null, requestId);
    }
    var durationMs = Math.max(0, Date.now() - startedAtMs);
    if (!finalResponse.meta || typeof finalResponse.meta !== 'object') {
      finalResponse.meta = {};
    }
    finalResponse.meta.durationMs = durationMs;
    if (typeof getDbExecutionCacheStats_ === 'function') {
      finalResponse.meta.cache = getDbExecutionCacheStats_();
    }
    if (typeof getGlobalDataVersion_ === 'function') {
      finalResponse.meta.dataVersion = getGlobalDataVersion_();
    }
    if (typeof isDevelopmentEnvironment === 'function' && isDevelopmentEnvironment() && typeof console !== 'undefined' && console.info) {
      console.info('[API_PERF] action=' + normalized.action + ' durationMs=' + durationMs);
    }
    return (typeof sanitizeForGasRpc === 'function')
      ? sanitizeForGasRpc(finalResponse)
      : finalResponse;
  } catch (err) {
    return normalizeExceptionToApiError(err, requestId);
  }
}

/**
 * Mengosongkan registry dan mendaftarkan ulang route bawaan sistem.
 * Digunakan untuk isolasi pengujian unit/integrasi.
 */
function resetApiRoutes_() {
  API_ROUTE_REGISTRY_ = {};
  API_ROUTES_INITIALIZED_ = false;
  ensureSystemRoutesRegistered_();
}

/**
 * Memastikan route bawaan sistem sudah terdaftar tepat satu kali.
 */
function ensureSystemRoutesRegistered_() {
  if (API_ROUTES_INITIALIZED_) {
    return;
  }
  API_ROUTES_INITIALIZED_ = true;

  registerApiRouteInternal_('system.ping', {
    requiresAuth: false,
    description: 'Diagnostik ketersediaan API Router & echo clientRequestId.',
    handler: function (context) {
      return createApiSuccessResponse(
        {
          pong: true,
          module: ROUTER_MODULE_ID_,
          routerReady: true,
          clientRequestId: context.clientRequestId
        },
        'API Gateway aktif',
        null,
        context.requestId
      );
    }
  });

  registerApiRouteInternal_('system.health', {
    requiresAuth: false,
    description: 'Diagnostik gabungan entry point (Code.gs) dan API Router.',
    handler: function (context) {
      var actionCount = listRegisteredApiActions().length;
      var baseData;

      if (typeof healthCheck === 'function') {
        var entryHealth = healthCheck();
        var rawData = (entryHealth && entryHealth.data && typeof entryHealth.data === 'object')
          ? entryHealth.data
          : {};
        baseData = {
          service: rawData.service || 'Dashboard Mukesra BRIN',
          version: rawData.version || '0.1.0-alpha',
          module: rawData.module || ROUTER_MODULE_ID_,
          runtime: rawData.runtime || 'V8',
          routerReady: true,
          routerModule: ROUTER_MODULE_ID_,
          registeredActionsCount: actionCount
        };
      } else {
        baseData = {
          service: 'Dashboard Mukesra BRIN',
          module: ROUTER_MODULE_ID_,
          runtime: 'V8',
          routerReady: true,
          registeredActionsCount: actionCount
        };
      }

      return createApiSuccessResponse(
        baseData,
        'Sistem API Dashboard Mukesra BRIN aktif',
        null,
        context.requestId
      );
    }
  });

  registerApiRouteInternal_('getDashboardDataVersion', {
    requiresAuth: false,
    description: 'Endpoint ringan pengecekan versi data terkini tanpa membaca Spreadsheet atau PII.',
    handler: function (context) {
      var ver = (typeof getGlobalDataVersion_ === 'function') ? getGlobalDataVersion_() : '1';
      return createApiSuccessResponse(
        { dataVersion: ver },
        'Versi data terkini',
        null,
        context.requestId
      );
    }
  });

  registerApiRouteInternal_('system.routes', {
    requiresAuth: true,
    allowedRoles: ['SUPER_ADMIN', 'ADMIN'],
    description: 'Daftar action API terdaftar (khusus SUPER_ADMIN dan ADMIN).',
    handler: function (context) {
      var actions = listRegisteredApiActions();
      return createApiSuccessResponse(
        {
          actions: actions,
          total: actions.length
        },
        'Daftar route API berhasil diambil',
        null,
        context.requestId
      );
    }
  });

  if (typeof registerAuthRoutes === 'function') {
    registerAuthRoutes();
  }
  if (typeof registerRbacRoutes === 'function') {
    registerRbacRoutes();
  }
  if (typeof registerMasterPegawaiRoutes === 'function') {
    registerMasterPegawaiRoutes();
  }
  if (typeof registerMasterPensiunRoutes === 'function') {
    registerMasterPensiunRoutes();
  }
  if (typeof registerMasterMutasiRoutes === 'function') {
    registerMasterMutasiRoutes();
  }
  if (typeof registerMasterKpRoutes === 'function') {
    registerMasterKpRoutes();
  }
  if (typeof registerImportRoutes === 'function') {
    registerImportRoutes();
  }
  if (typeof registerVerificationRoutes === 'function') {
    registerVerificationRoutes();
  }
  if (typeof registerDocumentRoutes === 'function') {
    registerDocumentRoutes();
  }
  if (typeof registerPeriodRoutes === 'function') {
    registerPeriodRoutes();
  }
  if (typeof registerDashboardRoutes === 'function') {
    registerDashboardRoutes();
  }
  if (typeof registerReportRoutes === 'function') {
    registerReportRoutes();
  }
  if (typeof registerNotificationRoutes === 'function') {
    registerNotificationRoutes();
  }
  if (typeof registerAuditRoutes === 'function') {
    registerAuditRoutes();
  }
  if (typeof registerActivityMonitoringRoutes === 'function') {
    registerActivityMonitoringRoutes();
  }
}

/**
 * Validasi dan penyimpanan definisi route ke registry internal.
 *
 * @param {string} action Nama action API.
 * @param {Object} config Konfigurasi route.
 * @return {Object} Definisi route yang tersimpan.
 */
function registerApiRouteInternal_(action, config) {
  if (typeof action !== 'string' || !ROUTER_ACTION_PATTERN_.test(action)) {
    throw new Error('Nama action API tidak valid.');
  }
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error('Konfigurasi route API harus berupa objek.');
  }
  if (typeof config.handler !== 'function') {
    throw new Error('Konfigurasi route API wajib menyertakan fungsi handler.');
  }
  if (Object.prototype.hasOwnProperty.call(API_ROUTE_REGISTRY_, action) && config.override !== true) {
    throw new Error('Action API sudah terdaftar: ' + action);
  }

  var definition = {
    action: action,
    handler: config.handler,
    requiresAuth: config.requiresAuth !== false,
    resource: (typeof config.resource === 'string' && config.resource.trim()) ? config.resource.trim() : null,
    permissionAction: (typeof config.permissionAction === 'string' && config.permissionAction.trim())
      ? config.permissionAction.trim()
      : null,
    allowedRoles: Array.isArray(config.allowedRoles) ? config.allowedRoles.slice() : null,
    description: (typeof config.description === 'string') ? config.description : ''
  };

  API_ROUTE_REGISTRY_[action] = definition;
  return definition;
}

/**
 * Memvalidasi struktur dan tipe field pada amplop permintaan API.
 *
 * @param {*} requestEnvelope Amplop permintaan mentah.
 * @return {{valid: boolean, normalized?: Object, errors?: Array<Object>}}
 */
function validateRequestEnvelope_(requestEnvelope) {
  if (!requestEnvelope || typeof requestEnvelope !== 'object' || Array.isArray(requestEnvelope)) {
    return {
      valid: false,
      errors: [createApiErrorItem(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Amplop permintaan harus berupa objek JSON.',
        null
      )]
    };
  }

  var errors = [];

  var action = (typeof requestEnvelope.action === 'string') ? requestEnvelope.action.trim() : '';
  if (!action || !ROUTER_ACTION_PATTERN_.test(action)) {
    errors.push(createApiErrorItem(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Field action wajib diisi dengan nama action yang valid.',
      'action'
    ));
  }

  var sessionToken = null;
  if (requestEnvelope.sessionToken !== undefined && requestEnvelope.sessionToken !== null) {
    if (typeof requestEnvelope.sessionToken !== 'string') {
      errors.push(createApiErrorItem(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Field sessionToken harus berupa teks.',
        'sessionToken'
      ));
    } else {
      var trimmedToken = requestEnvelope.sessionToken.trim();
      sessionToken = trimmedToken ? trimmedToken : null;
    }
  }

  var periodId = null;
  if (requestEnvelope.periodId !== undefined && requestEnvelope.periodId !== null && requestEnvelope.periodId !== '') {
    if (typeof requestEnvelope.periodId !== 'string' || !ROUTER_PERIOD_ID_PATTERN_.test(requestEnvelope.periodId)) {
      errors.push(createApiErrorItem(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Format periodId tidak valid (gunakan PRD-YYYY-MM).',
        'periodId'
      ));
    } else {
      periodId = requestEnvelope.periodId;
    }
  }

  var expectedVersion = null;
  if (requestEnvelope.expectedVersion !== undefined && requestEnvelope.expectedVersion !== null) {
    var versionVal = requestEnvelope.expectedVersion;
    if (typeof versionVal !== 'number' || !isFinite(versionVal) || Math.floor(versionVal) !== versionVal || versionVal < 1) {
      errors.push(createApiErrorItem(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Field expectedVersion harus berupa bilangan bulat positif.',
        'expectedVersion'
      ));
    } else {
      expectedVersion = versionVal;
    }
  }

  var clientRequestId = null;
  if (requestEnvelope.clientRequestId !== undefined && requestEnvelope.clientRequestId !== null && requestEnvelope.clientRequestId !== '') {
    if (typeof requestEnvelope.clientRequestId !== 'string' || requestEnvelope.clientRequestId.length > ROUTER_CLIENT_REQ_ID_MAX_LEN_) {
      errors.push(createApiErrorItem(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Field clientRequestId harus berupa teks maksimal ' + ROUTER_CLIENT_REQ_ID_MAX_LEN_ + ' karakter.',
        'clientRequestId'
      ));
    } else {
      clientRequestId = requestEnvelope.clientRequestId;
    }
  }

  var payload = {};
  if (requestEnvelope.payload !== undefined && requestEnvelope.payload !== null) {
    if (typeof requestEnvelope.payload !== 'object' || Array.isArray(requestEnvelope.payload)) {
      errors.push(createApiErrorItem(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Field payload harus berupa objek.',
        'payload'
      ));
    } else {
      payload = requestEnvelope.payload;
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors: errors };
  }

  return {
    valid: true,
    normalized: {
      action: action,
      sessionToken: sessionToken,
      periodId: periodId,
      expectedVersion: expectedVersion,
      clientRequestId: clientRequestId,
      payload: payload
    }
  };
}

/**
 * Middleware autentikasi gateway (fail-closed).
 * Terintegrasi dengan authenticateSessionToken() pada Modul 3.2 (Auth_Service.gs).
 *
 * @param {Object} normalizedRequest Amplop permintaan tervalidasi.
 * @param {string} requestId Request ID aktif.
 * @return {{ok: boolean, session?: Object, response?: Object}}
 */
function authenticateGatewayRequest_(normalizedRequest, requestId) {
  if (!normalizedRequest.sessionToken) {
    var missingMsg = 'Token sesi tidak tersedia. Silakan login terlebih dahulu.';
    return {
      ok: false,
      response: createApiErrorResponse(
        API_ERROR_CODES.AUTH_UNAUTHENTICATED,
        missingMsg,
        [createApiErrorItem(API_ERROR_CODES.AUTH_UNAUTHENTICATED, missingMsg, 'sessionToken')],
        null,
        requestId
      )
    };
  }

  if (typeof authenticateSessionToken !== 'function') {
    var unavailableMsg = 'Layanan autentikasi belum tersedia (Modul 3.2 belum terpasang).';
    return {
      ok: false,
      response: createApiErrorResponse(
        API_ERROR_CODES.INTERNAL_ERROR,
        unavailableMsg,
        [createApiErrorItem(API_ERROR_CODES.INTERNAL_ERROR, unavailableMsg, null)],
        null,
        requestId
      )
    };
  }

  var authResult = authenticateSessionToken(normalizedRequest.sessionToken);
  if (!authResult || authResult.valid === false) {
    var authCode = (authResult && isValidApiErrorCode(authResult.code))
      ? authResult.code
      : API_ERROR_CODES.AUTH_UNAUTHENTICATED;
    var authMsg = (authResult && typeof authResult.message === 'string' && authResult.message.trim())
      ? authResult.message.trim()
      : 'Sesi tidak valid.';
    return {
      ok: false,
      response: createApiErrorResponse(
        authCode,
        authMsg,
        [createApiErrorItem(authCode, authMsg, 'sessionToken')],
        null,
        requestId
      )
    };
  }

  return {
    ok: true,
    session: authResult.session || authResult
  };
}

/**
 * Middleware otorisasi RBAC gateway (fail-closed).
 * Terintegrasi dengan authorizeApiRequest() pada Modul 3.5 (RBAC_Guard.gs).
 *
 * @param {Object} session Konteks sesi pengguna terautentikasi.
 * @param {Object} route Definisi route API aktif.
 * @param {Object} normalizedRequest Amplop permintaan tervalidasi.
 * @param {string} requestId Request ID aktif.
 * @return {{ok: boolean, response?: Object}}
 */
function authorizeGatewayRequest_(session, route, normalizedRequest, requestId) {
  if (typeof authorizeApiRequest === 'function') {
    var authzResult = authorizeApiRequest(session, route, normalizedRequest);
    if (!authzResult || authzResult.allowed === false) {
      var authzCode = (authzResult && isValidApiErrorCode(authzResult.code))
        ? authzResult.code
        : API_ERROR_CODES.RBAC_FORBIDDEN;
      var authzMsg = (authzResult && typeof authzResult.message === 'string' && authzResult.message.trim())
        ? authzResult.message.trim()
        : 'Anda tidak memiliki izin untuk menjalankan aksi ini.';
      return {
        ok: false,
        response: createApiErrorResponse(
          authzCode,
          authzMsg,
          [createApiErrorItem(authzCode, authzMsg, authzResult && authzResult.field ? authzResult.field : null)],
          null,
          requestId
        )
      };
    }
    return { ok: true };
  }

  if (route.allowedRoles && route.allowedRoles.length > 0) {
    var userRole = session && (session.roleCode || session.role);
    if (!userRole || route.allowedRoles.indexOf(userRole) === -1) {
      var forbiddenMsg = 'Anda tidak memiliki izin untuk menjalankan aksi ini.';
      return {
        ok: false,
        response: createApiErrorResponse(
          API_ERROR_CODES.RBAC_FORBIDDEN,
          forbiddenMsg,
          [createApiErrorItem(API_ERROR_CODES.RBAC_FORBIDDEN, forbiddenMsg, null)],
          null,
          requestId
        )
      };
    }
    return { ok: true };
  }

  if (route.resource) {
    var guardMissingMsg = 'Layanan otorisasi RBAC belum tersedia (Modul 3.5 belum terpasang).';
    return {
      ok: false,
      response: createApiErrorResponse(
        API_ERROR_CODES.INTERNAL_ERROR,
        guardMissingMsg,
        [createApiErrorItem(API_ERROR_CODES.INTERNAL_ERROR, guardMissingMsg, null)],
        null,
        requestId
      )
    };
  }

  return { ok: true };
}
