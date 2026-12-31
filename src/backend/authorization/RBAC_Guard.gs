/**
 * @fileoverview Middleware otorisasi RBAC 6-lapis (fail-closed) untuk pembatasan akses
 * menu, halaman, data, periode, status kunci FINAL, dan kolom/tim di sisi backend.
 *
 * Fase 3 — Authentication & Authorization · Modul 3.5 (Pembatasan akses menu, data, & kolom)
 * Pemilik: Agent 03 — Authorization Engineer
 *
 * Prinsip arsitektur & keamanan:
 * - Dieksekusi otomatis oleh App_Router.gs melalui hook global authorizeApiRequest().
 * - Menegakkan 6 pemeriksaan berurutan sesuai docs/PERMISSIONS.md Bagian 7:
 *   1. Token/konteks sesi valid & belum kedaluwarsa (AUTH_UNAUTHENTICATED / AUTH_SESSION_EXPIRED)
 *   2. Akun pengguna & role berstatus AKTIF (AUTH_USER_INACTIVE)
 *   3. Role diizinkan untuk action & resource (RBAC_FORBIDDEN)
 *   4. Status periode mengizinkan mutasi (PERIOD_CLOSED)
 *   5. Status record tidak FINAL/terkunci (RECORD_FINALIZED_LOCKED)
 *   6. Kepemilikan tim & whitelist field/kolom (RBAC_COLUMN_FORBIDDEN)
 * - Seluruh pembacaan data melalui DB_Repository.gs; tanpa akses langsung
 *   SpreadsheetApp, DriveApp, CacheService, atau LockService.
 * - Menggunakan kembali API_ERROR_CODES, APP_MUTABLE_PERIOD_STATUSES, APP_RECORD_STATUS,
 *   evaluateRoleAccess(), isValidRbacRole(), getTeamCodeForRole(), dan canAccessPage().
 */

/** @const {Object<string, Object>} */
var RBAC_KNOWN_ROUTE_POLICIES_ = Object.freeze({
  // Users & RBAC (API_CONTRACT 3.2)
  getUserList: Object.freeze({ resource: 'USERS', action: 'VIEW', skipPeriodCheck: true, skipRecordLockCheck: true }),
  createUser: Object.freeze({ resource: 'USERS', action: 'MANAGE', skipPeriodCheck: true, skipRecordLockCheck: true }),
  updateUser: Object.freeze({ resource: 'USERS', action: 'MANAGE', skipPeriodCheck: true, skipRecordLockCheck: true }),
  toggleUserStatus: Object.freeze({ resource: 'USERS', action: 'MANAGE', skipPeriodCheck: true, skipRecordLockCheck: true }),
  getRolePermissions: Object.freeze({ resource: 'RBAC', action: 'VIEW', skipPeriodCheck: true, skipRecordLockCheck: true }),

  // Master Pegawai (API_CONTRACT 3.3)
  searchPegawaiByNip: Object.freeze({
    resource: 'MASTER_PEGAWAI',
    action: 'VIEW',
    allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN', 'TIM_MUKESRA']),
    skipPeriodCheck: true,
    skipRecordLockCheck: true
  }),
  listMasterPegawai: Object.freeze({
    resource: 'MASTER_PEGAWAI',
    action: 'VIEW',
    allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN', 'TIM_MUKESRA']),
    skipPeriodCheck: true,
    skipRecordLockCheck: true
  }),
  createMasterPegawai: Object.freeze({
    resource: 'MASTER_PEGAWAI',
    action: 'CREATE',
    allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN']),
    skipPeriodCheck: true,
    skipRecordLockCheck: true
  }),
  updateMasterPegawai: Object.freeze({
    resource: 'MASTER_PEGAWAI',
    action: 'UPDATE',
    allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN']),
    skipPeriodCheck: true,
    skipRecordLockCheck: true
  }),
  getPegawaiDetail: Object.freeze({ resource: 'MASTER_PEGAWAI', action: 'VIEW', skipPeriodCheck: true, skipRecordLockCheck: true }),

  // Master Pensiun, Mutasi, & KP (API_CONTRACT 3.4 — tulis & hapus eksklusif ADMIN & SUPER_ADMIN)
  getPensiunList: Object.freeze({ resource: 'MASTER_PENSIUN', action: 'VIEW' }),
  getPensiunDetail: Object.freeze({ resource: 'MASTER_PENSIUN', action: 'VIEW' }),
  createPensiun: Object.freeze({ resource: 'MASTER_PENSIUN', action: 'CREATE', allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN']), skipRecordLockCheck: true }),
  updatePensiun: Object.freeze({ resource: 'MASTER_PENSIUN', action: 'UPDATE', allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN']) }),
  deletePensiun: Object.freeze({ resource: 'MASTER_PENSIUN', action: 'DELETE', allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN']) }),

  getMutasiList: Object.freeze({ resource: 'MASTER_MUTASI', action: 'VIEW' }),
  getMutasiDetail: Object.freeze({ resource: 'MASTER_MUTASI', action: 'VIEW' }),
  createMutasi: Object.freeze({ resource: 'MASTER_MUTASI', action: 'CREATE', allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN']), skipRecordLockCheck: true }),
  updateMutasi: Object.freeze({ resource: 'MASTER_MUTASI', action: 'UPDATE', allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN']) }),
  deleteMutasi: Object.freeze({ resource: 'MASTER_MUTASI', action: 'DELETE', allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN']) }),

  getKPList: Object.freeze({ resource: 'MASTER_KP', action: 'VIEW' }),
  getKPDetail: Object.freeze({ resource: 'MASTER_KP', action: 'VIEW' }),
  createKP: Object.freeze({ resource: 'MASTER_KP', action: 'CREATE', allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN']), skipRecordLockCheck: true }),
  updateKP: Object.freeze({ resource: 'MASTER_KP', action: 'UPDATE', allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN']) }),
  deleteKP: Object.freeze({ resource: 'MASTER_KP', action: 'DELETE', allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN']) }),

  // Import & Rekonsiliasi (API_CONTRACT 3.5 — eksklusif ADMIN & SUPER_ADMIN)
  parseImportFile: Object.freeze({ dynamic: 'IMPORT', allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN']), skipPeriodCheck: true, skipRecordLockCheck: true }),
  listImportMappingPresets: Object.freeze({
    resource: 'IMPORT_MUTASI',
    action: 'IMPORT',
    allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN']),
    skipPeriodCheck: true,
    skipRecordLockCheck: true
  }),
  saveImportMappingPreset: Object.freeze({ dynamic: 'IMPORT', allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN']), skipPeriodCheck: true, skipRecordLockCheck: true }),
  deleteImportMappingPreset: Object.freeze({
    resource: 'IMPORT_MUTASI',
    action: 'IMPORT',
    allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN']),
    skipPeriodCheck: true,
    skipRecordLockCheck: true
  }),
  importInitBatch: Object.freeze({ dynamic: 'IMPORT', allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN']), skipPeriodCheck: true, skipRecordLockCheck: true }),
  importUploadChunk: Object.freeze({ dynamic: 'IMPORT', allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN']), skipPeriodCheck: true, skipRecordLockCheck: true }),
  importFinalizePreview: Object.freeze({ dynamic: 'IMPORT', allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN']), skipPeriodCheck: false, skipRecordLockCheck: true }),
  getImportPreviewPage: Object.freeze({ dynamic: 'IMPORT', allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN']), skipPeriodCheck: true, skipRecordLockCheck: true }),
  importPreview: Object.freeze({ dynamic: 'IMPORT', allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN']), skipRecordLockCheck: true }),
  resolveImportConflicts: Object.freeze({ dynamic: 'IMPORT', allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN']), skipRecordLockCheck: true }),
  importCommit: Object.freeze({ dynamic: 'IMPORT', allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN']), skipRecordLockCheck: true }),
  cancelImportBatch: Object.freeze({ dynamic: 'IMPORT', allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN']), skipPeriodCheck: true, skipRecordLockCheck: true }),
  getImportHistory: Object.freeze({
    resource: 'IMPORT_MUTASI',
    action: 'IMPORT',
    allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN']),
    skipPeriodCheck: true,
    skipRecordLockCheck: true
  }),
  getImportBatchDetail: Object.freeze({
    resource: 'IMPORT_MUTASI',
    action: 'IMPORT',
    allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN']),
    skipPeriodCheck: true,
    skipRecordLockCheck: true
  }),
  updateImportLogMetadata: Object.freeze({ dynamic: 'IMPORT', allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN']), skipPeriodCheck: true, skipRecordLockCheck: true }),
  deleteImportBatchAndRollback: Object.freeze({ dynamic: 'IMPORT', allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN']), skipPeriodCheck: true, skipRecordLockCheck: true }),

  // Verification Workflow (API_CONTRACT 3.6 + Fase 7)
  getVerificationQueue: Object.freeze({
    resource: 'VERIFICATION',
    action: 'VIEW',
    allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN', 'TIM_MUKESRA']),
    skipPeriodCheck: true,
    skipRecordLockCheck: true
  }),
  getVerificationHistory: Object.freeze({ resource: 'VERIFICATION', action: 'VIEW', skipPeriodCheck: true, skipRecordLockCheck: true }),
  submitVerification: Object.freeze({ resource: 'VERIFICATION', action: 'VERIFY' }),
  requestRevision: Object.freeze({ resource: 'VERIFICATION', action: 'REQUEST_REVISION' }),
  resubmitVerification: Object.freeze({ resource: 'VERIFICATION', action: 'VERIFY' }),
  finalizeRecord: Object.freeze({ resource: 'VERIFICATION', action: 'FINALIZE' }),
  requestReopenRecord: Object.freeze({ resource: 'VERIFICATION', action: 'REQUEST_REOPEN', skipPeriodCheck: true, skipRecordLockCheck: true }),
  reopenRecord: Object.freeze({ resource: 'VERIFICATION', action: 'REOPEN', skipRecordLockCheck: true }),

  // Document Management (API_CONTRACT 3.7 — dynamic SK_DOCUMENTS vs DOCUMENTS)
  uploadDocument: Object.freeze({ dynamic: 'DOCUMENT_UPLOAD' }),
  registerDocumentLink: Object.freeze({ dynamic: 'DOCUMENT_UPLOAD' }),
  replaceDocument: Object.freeze({ dynamic: 'DOCUMENT_UPLOAD' }),
  getDocumentHistory: Object.freeze({ resource: 'DOCUMENTS', action: 'VIEW' }),

  // Period & History (API_CONTRACT 3.8 + Fase 8)
  getPeriodList: Object.freeze({ resource: 'PERIODS', action: 'VIEW', skipPeriodCheck: true, skipRecordLockCheck: true }),
  createPeriod: Object.freeze({ resource: 'PERIODS', action: 'MANAGE', skipPeriodCheck: true, skipRecordLockCheck: true }),
  bulkCreatePeriods: Object.freeze({ resource: 'PERIODS', action: 'MANAGE', skipPeriodCheck: true, skipRecordLockCheck: true }),
  repairPeriodLabels: Object.freeze({ resource: 'PERIODS', action: 'MANAGE', skipPeriodCheck: true, skipRecordLockCheck: true }),
  updatePeriod: Object.freeze({ resource: 'PERIODS', action: 'MANAGE', skipPeriodCheck: true, skipRecordLockCheck: true }),
  deletePeriod: Object.freeze({ resource: 'PERIODS', action: 'MANAGE', skipPeriodCheck: true, skipRecordLockCheck: true }),
  getPeriodAuditLogs: Object.freeze({ resource: 'PERIODS', action: 'VIEW', skipPeriodCheck: true, skipRecordLockCheck: true }),
  activatePeriod: Object.freeze({ resource: 'PERIODS', action: 'MANAGE', skipPeriodCheck: true, skipRecordLockCheck: true }),
  activateWorkPeriod: Object.freeze({ resource: 'PERIODS', action: 'MANAGE', skipPeriodCheck: true, skipRecordLockCheck: true }),
  closePeriod: Object.freeze({ resource: 'PERIODS', action: 'MANAGE', skipPeriodCheck: true, skipRecordLockCheck: true }),
  archivePeriod: Object.freeze({ resource: 'PERIODS', action: 'MANAGE', skipPeriodCheck: true, skipRecordLockCheck: true }),
  reopenPeriod: Object.freeze({ resource: 'PERIODS', action: 'REOPEN', skipPeriodCheck: true, skipRecordLockCheck: true }),
  syncPeriodsFromData: Object.freeze({ resource: 'PERIODS', action: 'MANAGE', skipPeriodCheck: true, skipRecordLockCheck: true }),
  previewCarryForward: Object.freeze({ resource: 'PERIODS', action: 'MANAGE', skipPeriodCheck: true, skipRecordLockCheck: true }),
  executeCarryForward: Object.freeze({ resource: 'PERIODS', action: 'MANAGE', skipPeriodCheck: true, skipRecordLockCheck: true }),
  getPeriodSnapshots: Object.freeze({ resource: 'PERIODS', action: 'VIEW', skipPeriodCheck: true, skipRecordLockCheck: true }),
  getPeriodAnalytics: Object.freeze({ resource: 'PERIODS', action: 'VIEW', skipPeriodCheck: true, skipRecordLockCheck: true }),
  getEmployeePeriodHistory: Object.freeze({ resource: 'PERIODS', action: 'VIEW', skipPeriodCheck: true, skipRecordLockCheck: true }),

  // Dashboard & Reporting (API_CONTRACT 3.9)
  getDashboardSummary: Object.freeze({ resource: 'DASHBOARD', action: 'VIEW', skipPeriodCheck: true, skipRecordLockCheck: true }),
  getTeamProgress: Object.freeze({ resource: 'DASHBOARD', action: 'VIEW', skipPeriodCheck: true, skipRecordLockCheck: true }),
  getTrendAnalytics: Object.freeze({ resource: 'DASHBOARD', action: 'VIEW', skipPeriodCheck: true, skipRecordLockCheck: true }),
  getUnitKerjaBreakdown: Object.freeze({ resource: 'DASHBOARD', action: 'VIEW', skipPeriodCheck: true, skipRecordLockCheck: true }),
  generateReport: Object.freeze({ resource: 'REPORTS', action: 'VIEW', skipPeriodCheck: true, skipRecordLockCheck: true }),
  exportFilteredData: Object.freeze({ resource: 'REPORTS', action: 'EXPORT', skipPeriodCheck: true, skipRecordLockCheck: true }),

  // Notifications & Audit Log (API_CONTRACT 3.10)
  getNotifications: Object.freeze({ resource: 'NOTIFICATIONS', action: 'VIEW', skipPeriodCheck: true, skipRecordLockCheck: true }),
  getNotificationUnreadCount: Object.freeze({ resource: 'NOTIFICATIONS', action: 'VIEW', skipPeriodCheck: true, skipRecordLockCheck: true }),
  markNotificationRead: Object.freeze({ resource: 'NOTIFICATIONS', action: 'UPDATE', skipPeriodCheck: true, skipRecordLockCheck: true }),
  markAllNotificationsRead: Object.freeze({ resource: 'NOTIFICATIONS', action: 'UPDATE', skipPeriodCheck: true, skipRecordLockCheck: true }),
  getActivityMonitoring: Object.freeze({ resource: 'NOTIFICATIONS', action: 'VIEW', skipPeriodCheck: true, skipRecordLockCheck: true }),
  getTeamPerformanceLogs: Object.freeze({ resource: 'NOTIFICATIONS', action: 'VIEW', skipPeriodCheck: true, skipRecordLockCheck: true }),
  getAuditLogs: Object.freeze({ resource: 'AUDIT_LOG', action: 'VIEW', skipPeriodCheck: true, skipRecordLockCheck: true }),
  getAuditLogDetail: Object.freeze({ resource: 'AUDIT_LOG', action: 'VIEW', skipPeriodCheck: true, skipRecordLockCheck: true }),
  exportAuditLogs: Object.freeze({
    resource: 'AUDIT_LOG',
    action: 'VIEW',
    allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN']),
    skipPeriodCheck: true,
    skipRecordLockCheck: true
  })
});

/** @const {Object<string, string>} */
var RBAC_FIELD_ALIAS_MAP_ = Object.freeze({
  ischecked: 'is_checked',
  is_checked: 'is_checked',
  fulfillmentmethod: 'fulfillment_method',
  fulfillment_method: 'fulfillment_method',
  activedocumentid: 'active_document_id',
  active_document_id: 'active_document_id',
  documentid: 'active_document_id',
  document_id: 'active_document_id',
  documenturl: 'document_url',
  document_url: 'document_url',
  needsrevision: 'needs_revision',
  needs_revision: 'needs_revision',
  verificationnotes: 'verification_notes',
  verification_notes: 'verification_notes',
  notes: 'verification_notes',
  simpegconfirmed: 'simpeg_confirmed',
  simpeg_confirmed: 'simpeg_confirmed',
  simpegreference: 'simpeg_reference',
  simpeg_reference: 'simpeg_reference',
  verificationstatus: 'verification_status',
  verification_status: 'verification_status',
  derivedstatus: 'derived_status',
  derived_status: 'derived_status',
  filesizebytes: 'file_size_bytes',
  file_size_bytes: 'file_size_bytes',
  documenttypecode: 'document_type_code',
  document_type_code: 'document_type_code',
  originalfilename: 'filename',
  filename: 'filename',
  mimetype: 'mime_type',
  mime_type: 'mime_type',
  base64content: 'base64_content',
  base64_content: 'base64_content',
  url: 'url',
  recordstatus: 'record_status',
  record_status: 'record_status',
  reopenreason: 'reopen_reason',
  reopen_reason: 'reopen_reason',
  reason: 'reason',
  periodstatus: 'period_status',
  period_status: 'period_status',
  isread: 'is_read',
  is_read: 'is_read'
});

/** @const {Array<string>} */
var RBAC_CONTEXT_PAYLOAD_KEYS_ = Object.freeze([
  'recordId',
  'record_id',
  'verificationId',
  'verification_id',
  'periodId',
  'period_id',
  'processType',
  'process_type',
  'teamCode',
  'team_code',
  'expectedVersion',
  'expected_version',
  'previousDocumentId',
  'previous_document_id',
  'notificationId',
  'notification_id'
]);

/** @const {Object<string, string>} */
var RBAC_TEAM_PREFIX_MAP_ = Object.freeze({
  bmnp_: 'BMNP',
  inspektorat_: 'INSPEKTORAT',
  bpk_: 'BPK',
  pusdatin_: 'PUSDATIN',
  bkpuk_: 'BKPUK',
  bagian_gaji_: 'BAGIAN_GAJI',
  gaji_: 'BAGIAN_GAJI'
});

/** @const {Array<string>} */
var RBAC_PERIOD_BOUND_RESOURCES_ = Object.freeze([
  'MASTER_PENSIUN',
  'MASTER_MUTASI',
  'MASTER_KP',
  'VERIFICATION',
  'DOCUMENTS',
  'SK_DOCUMENTS',
  'IMPORT_MUTASI',
  'IMPORT_PENSIUN'
]);

/** @const {Array<string>} */
var RBAC_RECORD_LOCK_RESOURCES_ = Object.freeze([
  'MASTER_PENSIUN',
  'MASTER_MUTASI',
  'MASTER_KP',
  'VERIFICATION',
  'DOCUMENTS',
  'SK_DOCUMENTS'
]);

/** @const {Array<string>} */
var RBAC_READ_ONLY_ACTIONS_ = Object.freeze(['VIEW', 'EXPORT']);

/** @const {Array<string>} */
var RBAC_SK_DOCUMENT_TYPES_ = Object.freeze(['SK_MUTASI', 'SK_KP']);

/** @const {Array<string>} */
var RBAC_PROCESS_SHEET_NAMES_ = Object.freeze([
  'MASTER_PENSIUN',
  'MASTER_MUTASI',
  'MASTER_KP'
]);

/**
 * @return {number} Epoch milidetik saat ini (dapat di-override pada unit test).
 */
function getGuardNowMs_() {
  return Date.now();
}

/**
 * Hook otorisasi RBAC global yang dipanggil oleh App_Router.gs pada setiap route terproteksi.
 * Menjalankan 6 pemeriksaan berurutan secara fail-closed (docs/PERMISSIONS.md Bagian 7).
 *
 * @param {?Object} session Konteks sesi hasil authenticateSessionToken().
 * @param {Object} route Definisi route dari API_ROUTE_REGISTRY_.
 * @param {Object} normalizedRequest Amplop permintaan tervalidasi dari App_Router.gs.
 * @return {{allowed: boolean, code?: ?string, message?: ?string, field?: ?string, scope?: string, roleCode?: string, teamCode?: string, resource?: ?string, action?: ?string, allowedFields?: Array<string>}}
 */
function authorizeApiRequest(session, route, normalizedRequest) {
  var req = (normalizedRequest && typeof normalizedRequest === 'object') ? normalizedRequest : {};
  var payload = (req.payload && typeof req.payload === 'object' && !Array.isArray(req.payload))
    ? req.payload
    : {};
  var routeDef = (route && typeof route === 'object') ? route : {};

  // 1. Validasi sesi ada dan belum kedaluwarsa.
  if (!session || typeof session !== 'object'
    || (!session.userId && !session.username)
    || (!session.roleCode && !session.role)) {
    return guardDeny_(
      API_ERROR_CODES.AUTH_UNAUTHENTICATED,
      'Token sesi tidak valid. Silakan login terlebih dahulu.',
      'sessionToken'
    );
  }
  if (typeof session.expiresAtMs === 'number' && isFinite(session.expiresAtMs)
    && session.expiresAtMs <= getGuardNowMs_()) {
    return guardDeny_(
      API_ERROR_CODES.AUTH_SESSION_EXPIRED,
      'Sesi telah berakhir. Silakan login kembali.',
      'sessionToken'
    );
  }

  // 2. Validasi akun pengguna dan role masih AKTIF.
  var userObj = (session.user && typeof session.user === 'object') ? session.user : {};
  var roleObj = (session.role && typeof session.role === 'object') ? session.role : {};
  var rawUserStatus = String(session.status || userObj.status || '').trim().toUpperCase();
  if (rawUserStatus === APP_USER_STATUS.NONAKTIF || userObj.isActive === false || roleObj.isActive === false) {
    return guardDeny_(
      API_ERROR_CODES.AUTH_USER_INACTIVE,
      'Akun pengguna atau role berstatus NONAKTIF.',
      'username'
    );
  }

  var roleCode = String(
    session.roleCode || (typeof session.role === 'string' ? session.role : roleObj.roleCode) || ''
  ).trim().toUpperCase();
  var sessionTeamCode = String(
    session.teamCode || userObj.teamCode || getTeamCodeForRole(roleCode) || ''
  ).trim().toUpperCase();

  if (!isValidRbacRole(roleCode)) {
    return guardDeny_(
      API_ERROR_CODES.RBAC_FORBIDDEN,
      'Role pengguna tidak dikenali pada sistem.',
      null
    );
  }

  // 3. Validasi role diizinkan untuk route, resource, & action.
  if (Array.isArray(routeDef.allowedRoles) && routeDef.allowedRoles.length > 0
    && routeDef.allowedRoles.indexOf(roleCode) === -1) {
    return guardDeny_(
      API_ERROR_CODES.RBAC_FORBIDDEN,
      'Anda tidak memiliki izin untuk menjalankan aksi ini.',
      null
    );
  }

  var policy = resolveRouteGuardPolicy_(routeDef, payload);
  if (policy.error) {
    return guardDeny_(API_ERROR_CODES.INTERNAL_ERROR, policy.error, null);
  }

  if (Array.isArray(policy.allowedRoles) && policy.allowedRoles.length > 0
    && policy.allowedRoles.indexOf(roleCode) === -1) {
    return guardDeny_(
      API_ERROR_CODES.RBAC_FORBIDDEN,
      'Anda tidak memiliki izin untuk menjalankan aksi ini.',
      null
    );
  }

  if (!policy.resource || !policy.action) {
    return {
      allowed: true,
      code: null,
      message: null,
      field: null,
      scope: RBAC_SCOPES.ALL,
      roleCode: roleCode,
      teamCode: sessionTeamCode,
      resource: null,
      action: null,
      allowedFields: []
    };
  }

  var access = evaluateRoleAccess(roleCode, policy.resource, policy.action, {
    teamCode: sessionTeamCode
  });
  if (!access.allowed) {
    return guardDeny_(
      access.code || API_ERROR_CODES.RBAC_FORBIDDEN,
      'Anda tidak memiliki izin untuk mengakses ' + policy.resource + ' (' + policy.action + ').',
      null
    );
  }

  // Aksi read-only (VIEW/EXPORT) selalu boleh membaca data periode tertutup maupun record FINAL.
  if (RBAC_READ_ONLY_ACTIONS_.indexOf(policy.action) !== -1) {
    return {
      allowed: true,
      code: null,
      message: null,
      field: null,
      scope: access.scope,
      roleCode: roleCode,
      teamCode: sessionTeamCode,
      resource: policy.resource,
      action: policy.action,
      allowedFields: access.allowedFields.slice()
    };
  }

  // Resolusi record & verifikasi target satu kali untuk Check 4, 5, dan 6.
  var verificationRecord = resolveVerificationTarget_(payload);
  var effectiveRecordId = extractRecordId_(payload)
    || (verificationRecord && verificationRecord.record_id ? String(verificationRecord.record_id).trim() : '');
  var targetRecord = effectiveRecordId
    ? findProcessRecordById_(effectiveRecordId, payload.processType || payload.process_type)
    : null;

  // 4. Validasi status periode mengizinkan mutasi (PERIOD_CLOSED).
  var checkPeriod = policy.skipPeriodCheck !== true
    && routeDef.skipPeriodCheck !== true
    && RBAC_PERIOD_BOUND_RESOURCES_.indexOf(policy.resource) !== -1
    && !(policy.resource === 'VERIFICATION' && policy.action === 'REQUEST_REOPEN');

  if (checkPeriod) {
    var effectivePeriodId = extractPeriodId_(req, payload, targetRecord, verificationRecord);
    if (effectivePeriodId) {
      var periodCheck = checkPeriodMutable_(effectivePeriodId);
      if (!periodCheck.allowed) {
        return periodCheck;
      }
    }
  }

  // 5. Validasi status kunci record FINAL (RECORD_FINALIZED_LOCKED).
  var checkRecordLock = policy.skipRecordLockCheck !== true
    && routeDef.skipRecordLockCheck !== true
    && RBAC_RECORD_LOCK_RESOURCES_.indexOf(policy.resource) !== -1
    && policy.action !== 'CREATE'
    && policy.action !== 'IMPORT'
    && !(policy.resource === 'VERIFICATION'
      && (policy.action === 'REOPEN' || policy.action === 'REQUEST_REOPEN'));

  if (checkRecordLock && targetRecord) {
    var lockCheck = checkRecordNotFinalized_(targetRecord);
    if (!lockCheck.allowed) {
      return lockCheck;
    }
  }

  // 6. Validasi kepemilikan tim & whitelist kolom/field (RBAC_COLUMN_FORBIDDEN).
  var columnCheck = validateColumnAccess(
    roleCode,
    sessionTeamCode,
    policy.resource,
    policy.action,
    payload,
    {
      allowedFields: access.allowedFields,
      verificationRecord: verificationRecord,
      requireTeamCode: isTeamScopedMutation_(access.scope, policy.resource, policy.action)
    }
  );
  if (!columnCheck.allowed) {
    return columnCheck;
  }

  return {
    allowed: true,
    code: null,
    message: null,
    field: null,
    scope: access.scope,
    roleCode: roleCode,
    teamCode: sessionTeamCode,
    resource: policy.resource,
    action: policy.action,
    allowedFields: access.allowedFields.slice()
  };
}

/**
 * Wrapper pelempar exception ApiError bila authorizeApiRequest() menolak permintaan.
 *
 * @param {?Object} session Konteks sesi.
 * @param {Object} route Definisi route.
 * @param {Object} normalizedRequest Amplop permintaan tervalidasi.
 * @return {Object} Hasil izin yang lolos.
 */
function assertAuthorizedRequest(session, route, normalizedRequest) {
  var result = authorizeApiRequest(session, route, normalizedRequest);
  if (!result || result.allowed !== true) {
    throw createApiException(
      (result && result.code) || API_ERROR_CODES.RBAC_FORBIDDEN,
      (result && result.message) || 'Anda tidak memiliki izin untuk menjalankan aksi ini.',
      (result && result.field) || null
    );
  }
  return result;
}

/**
 * Memvalidasi kepemilikan tim & whitelist kolom/field yang dikirim pada payload mutasi.
 * Menolak upaya modifikasi kolom tim lain atau kolom master oleh verifikator dengan RBAC_COLUMN_FORBIDDEN.
 *
 * @param {*} roleCode Kode role pengguna.
 * @param {*} teamCode Kode tim pengguna.
 * @param {*} resource Resource target.
 * @param {*} action Aksi target.
 * @param {Object|Array<string>} payloadOrFields Objek payload atau daftar nama field.
 * @param {Object=} options { allowedFields?: Array<string>, verificationRecord?: Object, requireTeamCode?: boolean }.
 * @return {{allowed: boolean, code: ?string, message: ?string, field: ?string}}
 */
function validateColumnAccess(roleCode, teamCode, resource, action, payloadOrFields, options) {
  var opts = (options && typeof options === 'object') ? options : {};
  var normRole = String(roleCode || '').trim().toUpperCase();
  var normTeam = String(teamCode || getTeamCodeForRole(normRole) || '').trim().toUpperCase();
  var normResource = String(resource || '').trim().toUpperCase();
  var normAction = String(action || '').trim().toUpperCase();
  var isVerifier = isVerifierRole(normRole);

  var allowedFields = Array.isArray(opts.allowedFields) ? opts.allowedFields : null;
  if (allowedFields === null && isValidRbacRole(normRole) && normResource && normAction) {
    var evalRes = evaluateRoleAccess(normRole, normResource, normAction, { teamCode: normTeam });
    if (!evalRes.allowed) {
      return guardDeny_(evalRes.code || API_ERROR_CODES.RBAC_FORBIDDEN, 'Akses tidak diizinkan.', null);
    }
    allowedFields = evalRes.allowedFields;
  }

  var allowWildcard = Array.isArray(allowedFields) && allowedFields.indexOf('*') !== -1;
  var normalizedWhitelist = Array.isArray(allowedFields)
    ? allowedFields.map(function (f) { return normalizeFieldName_(f); })
    : [];

  var isPayloadObj = payloadOrFields && typeof payloadOrFields === 'object' && !Array.isArray(payloadOrFields);
  var fieldKeys = Array.isArray(payloadOrFields)
    ? payloadOrFields.slice()
    : (isPayloadObj ? Object.keys(payloadOrFields) : []);

  // Pemeriksaan kepemilikan teamCode eksplisit atau dari VERIFICATION_RECORDS.
  var verRecord = opts.verificationRecord || null;
  var targetTeam = '';
  if (isPayloadObj) {
    if (typeof payloadOrFields.teamCode === 'string' && payloadOrFields.teamCode.trim()) {
      targetTeam = payloadOrFields.teamCode.trim().toUpperCase();
    } else if (typeof payloadOrFields.team_code === 'string' && payloadOrFields.team_code.trim()) {
      targetTeam = payloadOrFields.team_code.trim().toUpperCase();
    }
  }
  if (!targetTeam && verRecord && typeof verRecord.team_code === 'string' && verRecord.team_code.trim()) {
    targetTeam = verRecord.team_code.trim().toUpperCase();
  }

  var isTeamBoundResource = normResource === 'VERIFICATION' || normResource === 'DOCUMENTS';
  if (isVerifier && isTeamBoundResource) {
    if (targetTeam && targetTeam !== normTeam) {
      return guardDeny_(
        API_ERROR_CODES.RBAC_COLUMN_FORBIDDEN,
        'Verifikator tim ' + normTeam + ' dilarang mengubah data milik tim ' + targetTeam + '.',
        'teamCode'
      );
    }
    if (opts.requireTeamCode === true && !targetTeam) {
      return guardDeny_(
        API_ERROR_CODES.RBAC_COLUMN_FORBIDDEN,
        'Kode tim target wajib sesuai penugasan tim ' + normTeam + '.',
        'teamCode'
      );
    }
  }

  for (var i = 0; i < fieldKeys.length; i++) {
    var rawKey = String(fieldKeys[i] || '').trim();
    if (!rawKey || RBAC_CONTEXT_PAYLOAD_KEYS_.indexOf(rawKey) !== -1) {
      continue;
    }

    var prefixedTeam = detectTeamFromPrefixedField_(rawKey);
    if (prefixedTeam && isVerifier && prefixedTeam !== normTeam) {
      return guardDeny_(
        API_ERROR_CODES.RBAC_COLUMN_FORBIDDEN,
        'Akses ubah kolom tim ' + prefixedTeam + ' ditolak untuk tim ' + normTeam + '.',
        rawKey
      );
    }

    if (allowWildcard) {
      continue;
    }

    // Izinkan field prefiks tim sendiri yang valid pada operasi verifikasi/dokumen.
    if (prefixedTeam && isVerifier && prefixedTeam === normTeam && isTeamBoundResource) {
      continue;
    }

    var canonicalField = normalizeFieldName_(rawKey);
    var isSimpegFlagAllowed = ((canonicalField === 'simpeg_confirmed' || canonicalField === 'simpeg_reference')
      && (normResource === 'VERIFICATION' || normResource === 'DOCUMENTS')
      && normalizedWhitelist.indexOf('fulfillment_method') !== -1)
      || ((canonicalField === 'derived_status' || canonicalField === 'verification_status')
      && normResource === 'VERIFICATION'
      && normalizedWhitelist.indexOf('fulfillment_method') !== -1);
    var isUploadMetaAllowed = canonicalField === 'file_size_bytes'
      && (normResource === 'DOCUMENTS' || normResource === 'SK_DOCUMENTS');
    var isReopenReasonAllowed = canonicalField === 'reason'
      && normAction === 'REOPEN'
      && normalizedWhitelist.indexOf('reopen_reason') !== -1;

    if (normalizedWhitelist.indexOf(canonicalField) === -1 && !isSimpegFlagAllowed && !isUploadMetaAllowed && !isReopenReasonAllowed) {
      return guardDeny_(
        API_ERROR_CODES.RBAC_COLUMN_FORBIDDEN,
        'Field ' + rawKey + ' tidak termasuk dalam wewenang role ' + normRole + '.',
        rawKey
      );
    }
  }

  return { allowed: true, code: null, message: null, field: null };
}

/**
 * Validasi mandiri status periode & kunci record FINAL untuk dipanggil langsung oleh business service.
 *
 * @param {?Object} session Konteks sesi (opsional untuk informasi role).
 * @param {Object} options { periodId?: string, recordId?: string, processType?: string, allowClosedPeriod?: boolean, allowFinalizedRecord?: boolean }.
 * @return {boolean} True jika data boleh dimutasi.
 */
function assertMutablePeriodAndRecord(session, options) {
  var opts = (options && typeof options === 'object') ? options : {};
  var targetRecord = opts.recordId ? findProcessRecordById_(opts.recordId, opts.processType) : null;
  var effectivePeriodId = (typeof opts.periodId === 'string' && opts.periodId.trim())
    ? opts.periodId.trim()
    : (targetRecord && targetRecord.period_id ? String(targetRecord.period_id).trim() : '');

  if (opts.allowClosedPeriod !== true && effectivePeriodId) {
    var periodCheck = checkPeriodMutable_(effectivePeriodId, opts);
    if (!periodCheck.allowed) {
      throw createApiException(periodCheck.code, periodCheck.message, periodCheck.field);
    }
  }

  if (opts.allowFinalizedRecord !== true && targetRecord) {
    var lockCheck = checkRecordNotFinalized_(targetRecord);
    if (!lockCheck.allowed) {
      throw createApiException(lockCheck.code, lockCheck.message, lockCheck.field);
    }
  }

  return true;
}

/**
 * Guard akses menu/halaman berdasarkan slug page di sisi backend.
 *
 * @param {?Object} session Konteks sesi pengguna.
 * @param {*} pageSlug Slug halaman (misal 'dashboard', 'settings-users').
 * @return {{allowed: boolean, code: ?string, message: ?string, menu: ?Object}}
 */
function guardMenuAndPageAccess(session, pageSlug) {
  var roleCode = session && typeof session.roleCode === 'string'
    ? session.roleCode.trim().toUpperCase()
    : '';
  if (!session || (!session.userId && !session.username) || !isValidRbacRole(roleCode)) {
    return {
      allowed: false,
      code: API_ERROR_CODES.AUTH_UNAUTHENTICATED,
      message: 'Sesi tidak valid. Silakan login terlebih dahulu.',
      menu: null
    };
  }

  var check = canAccessPage(roleCode, pageSlug);
  if (!check.allowed) {
    return {
      allowed: false,
      code: API_ERROR_CODES.RBAC_FORBIDDEN,
      message: 'Anda tidak memiliki akses ke halaman ' + String(pageSlug || '') + '.',
      menu: null
    };
  }

  return { allowed: true, code: null, message: null, menu: check.menu };
}

/**
 * Menghitung metadata hak edit per record & periode agar UI dapat menonaktifkan sel terkunci secara akurat.
 *
 * @param {?Object} session Konteks sesi aktif.
 * @param {Object=} contextInfo { periodStatus?: string, recordStatus?: string }.
 * @return {Object} Ringkasan kapabilitas edit untuk record terkait.
 */
function getRecordEditPermissionsMetadata(session, contextInfo) {
  var info = (contextInfo && typeof contextInfo === 'object') ? contextInfo : {};
  var roleCode = session && typeof session.roleCode === 'string'
    ? session.roleCode.trim().toUpperCase()
    : '';
  var teamCode = session && typeof session.teamCode === 'string'
    ? session.teamCode.trim().toUpperCase()
    : getTeamCodeForRole(roleCode);

  var periodStatus = String(info.periodStatus || '').trim().toUpperCase();
  var recordStatus = String(info.recordStatus || '').trim().toUpperCase();
  var isPeriodLocked = Boolean(periodStatus) && APP_MUTABLE_PERIOD_STATUSES.indexOf(periodStatus) === -1;
  var isRecordFinalized = recordStatus === APP_RECORD_STATUS.FINAL;
  var isLocked = isPeriodLocked || isRecordFinalized;

  var lockReason = null;
  if (isPeriodLocked) {
    lockReason = 'PERIOD_CLOSED';
  } else if (isRecordFinalized) {
    lockReason = 'RECORD_FINALIZED_LOCKED';
  }

  var canEditMasterRole = evaluateRoleAccess(roleCode, 'MASTER_PENSIUN', 'UPDATE', { teamCode: teamCode }).allowed;
  var canVerify = evaluateRoleAccess(roleCode, 'VERIFICATION', 'VERIFY', { teamCode: teamCode });
  var canEditSkRole = evaluateRoleAccess(roleCode, 'SK_DOCUMENTS', 'UPLOAD', { teamCode: teamCode }).allowed;
  var canFinalizeRole = evaluateRoleAccess(roleCode, 'VERIFICATION', 'FINALIZE', { teamCode: teamCode }).allowed;
  var canRequestReopenRole = evaluateRoleAccess(roleCode, 'VERIFICATION', 'REQUEST_REOPEN', { teamCode: teamCode }).allowed;
  var canReopenRole = evaluateRoleAccess(roleCode, 'VERIFICATION', 'REOPEN', { teamCode: teamCode }).allowed;
  var canExportRole = evaluateRoleAccess(roleCode, 'REPORTS', 'EXPORT', { teamCode: teamCode }).allowed;

  var editableTeams = [];
  if (!isLocked && canVerify.allowed) {
    if (canVerify.scope === RBAC_SCOPES.ALL) {
      editableTeams = Object.keys(APP_VERIFIER_TEAMS).map(function (k) { return APP_VERIFIER_TEAMS[k]; });
    } else if (canVerify.scope === RBAC_SCOPES.OWN_TEAM && teamCode) {
      editableTeams = [teamCode];
    }
  }

  return {
    roleCode: roleCode,
    teamCode: teamCode,
    isReadOnly: !canEditMasterRole && editableTeams.length === 0,
    canEditMaster: !isLocked && canEditMasterRole,
    canEditKeterangan: !isLocked && canEditMasterRole,
    canEditSk: !isLocked && canEditSkRole,
    canFinalize: !isLocked && canFinalizeRole,
    canRequestReopen: canRequestReopenRole && isRecordFinalized,
    canReopen: canReopenRole && (isRecordFinalized || isPeriodLocked),
    canExport: canExportRole,
    editableTeams: editableTeams,
    editableVerificationFields: (!isLocked && canVerify.allowed) ? canVerify.allowedFields.slice() : [],
    isPeriodLocked: isPeriodLocked,
    isRecordFinalized: isRecordFinalized,
    lockReason: lockReason
  };
}

/**
 * Menyelesaikan kebijakan resource/action untuk sebuah route API (eksplisit atau peta kontrak).
 *
 * @param {Object} routeDef Definisi route.
 * @param {Object} payload Payload permintaan.
 * @return {{resource: ?string, action: ?string, allowedRoles: ?Array<string>, skipPeriodCheck: boolean, skipRecordLockCheck: boolean, error: ?string}}
 */
function resolveRouteGuardPolicy_(routeDef, payload) {
  var explicitResource = (typeof routeDef.resource === 'string' && routeDef.resource.trim())
    ? routeDef.resource.trim().toUpperCase()
    : null;
  var explicitAction = (typeof routeDef.permissionAction === 'string' && routeDef.permissionAction.trim())
    ? routeDef.permissionAction.trim().toUpperCase()
    : null;

  if (explicitResource && explicitAction) {
    return {
      resource: explicitResource,
      action: explicitAction,
      allowedRoles: null,
      skipPeriodCheck: routeDef.skipPeriodCheck === true,
      skipRecordLockCheck: routeDef.skipRecordLockCheck === true,
      error: null
    };
  }

  var actionName = (typeof routeDef.action === 'string') ? routeDef.action.trim() : '';
  var known = Object.prototype.hasOwnProperty.call(RBAC_KNOWN_ROUTE_POLICIES_, actionName)
    ? RBAC_KNOWN_ROUTE_POLICIES_[actionName]
    : null;

  if (explicitResource && !explicitAction && !known) {
    return {
      resource: explicitResource,
      action: null,
      allowedRoles: null,
      skipPeriodCheck: false,
      skipRecordLockCheck: false,
      error: 'Route ' + actionName + ' menetapkan resource tanpa permissionAction.'
    };
  }

  if (!known) {
    return {
      resource: null,
      action: null,
      allowedRoles: null,
      skipPeriodCheck: true,
      skipRecordLockCheck: true,
      error: null
    };
  }

  if (known.dynamic === 'IMPORT') {
    var proc = String(payload.processType || payload.process_type || '').trim().toUpperCase();
    var importId = String(payload.importId || payload.import_id || '').trim();
    if (importId && typeof dbFindById === 'function') {
      try {
        var logRow = dbFindById(APP_SHEET_NAMES.IMPORT_LOG, importId, { useCache: false });
        if (logRow && logRow.process_type) {
          proc = String(logRow.process_type).trim().toUpperCase();
        }
      } catch (lookupErr) {
        // Fallback ke nilai payload bila pembacaan log gagal (service akan menolak bila invalid).
      }
    }
    return {
      resource: proc === APP_PROCESS_TYPES.MUTASI ? RBAC_RESOURCES.IMPORT_MUTASI : RBAC_RESOURCES.IMPORT_PENSIUN,
      action: RBAC_ACTIONS.IMPORT,
      allowedRoles: Object.freeze(['SUPER_ADMIN', 'ADMIN']),
      skipPeriodCheck: known.skipPeriodCheck === true,
      skipRecordLockCheck: true,
      error: null
    };
  }

  if (known.dynamic === 'DOCUMENT_UPLOAD') {
    var docType = String(payload.documentTypeCode || payload.document_type_code || '').trim().toUpperCase();
    var targetTeam = String(payload.teamCode || payload.team_code || '').trim().toUpperCase();
    var isSk = RBAC_SK_DOCUMENT_TYPES_.indexOf(docType) !== -1 || targetTeam === 'MUKESRA';
    return {
      resource: isSk ? RBAC_RESOURCES.SK_DOCUMENTS : RBAC_RESOURCES.DOCUMENTS,
      action: RBAC_ACTIONS.UPLOAD,
      allowedRoles: null,
      skipPeriodCheck: false,
      skipRecordLockCheck: false,
      error: null
    };
  }

  return {
    resource: known.resource,
    action: known.action,
    allowedRoles: known.allowedRoles ? known.allowedRoles.slice() : null,
    skipPeriodCheck: known.skipPeriodCheck === true,
    skipRecordLockCheck: known.skipRecordLockCheck === true,
    error: null
  };
}

/**
 * @param {string} periodId Period ID format PRD-YYYY-MM.
 * @return {{allowed: boolean, code: ?string, message: ?string, field: ?string}}
 */
function checkPeriodMutable_(periodId, options) {
  if (typeof evaluateDataPeriodMutability_ === 'function') {
    return evaluateDataPeriodMutability_(periodId, options);
  }
  var period = dbFindById(APP_SHEET_NAMES.PERIODS, periodId, { useCache: false });
  if (!period) {
    return { allowed: true, code: null, message: null, field: null };
  }
  var status = String(period.period_status || '').trim().toUpperCase();
  if (APP_MUTABLE_PERIOD_STATUSES.indexOf(status) === -1) {
    return guardDeny_(
      API_ERROR_CODES.PERIOD_CLOSED,
      'Periode ' + periodId + ' berstatus ' + status + ' dan tidak dapat diubah.',
      'periodId'
    );
  }
  return { allowed: true, code: null, message: null, field: null };
}

/**
 * @param {Object} targetRecord Record proses master (Pensiun/Mutasi/KP).
 * @return {{allowed: boolean, code: ?string, message: ?string, field: ?string}}
 */
function checkRecordNotFinalized_(targetRecord) {
  var status = String(targetRecord.record_status || '').trim().toUpperCase();
  if (status === APP_RECORD_STATUS.FINAL) {
    return guardDeny_(
      API_ERROR_CODES.RECORD_FINALIZED_LOCKED,
      'Record ' + String(targetRecord.record_id || '') + ' berstatus FINAL dan terkunci. Ajukan Reopen kepada Admin atau Super Admin.',
      'recordId'
    );
  }
  return { allowed: true, code: null, message: null, field: null };
}

/**
 * @param {Object} payload Payload permintaan.
 * @return {?Object} Record VERIFICATION_RECORDS bila verificationId dikirim.
 */
function resolveVerificationTarget_(payload) {
  var verId = (typeof payload.verificationId === 'string' && payload.verificationId.trim())
    ? payload.verificationId.trim()
    : ((typeof payload.verification_id === 'string' && payload.verification_id.trim())
      ? payload.verification_id.trim()
      : '');
  if (!verId) {
    return null;
  }
  return dbFindById(APP_SHEET_NAMES.VERIFICATION_RECORDS, verId, { useCache: false });
}

/**
 * @param {string} recordId Primary key record proses.
 * @param {*=} processTypeHint Petunjuk jenis proses opsional.
 * @return {?Object}
 */
function findProcessRecordById_(recordId, processTypeHint) {
  var cleanId = (typeof recordId === 'string') ? recordId.trim() : '';
  if (!cleanId) {
    return null;
  }
  var sheetsToCheck = [];
  var hint = String(processTypeHint || '').trim().toUpperCase();
  if (hint === APP_PROCESS_TYPES.PENSIUN || /^PSN-/.test(cleanId)) {
    sheetsToCheck = ['MASTER_PENSIUN'];
  } else if (hint === APP_PROCESS_TYPES.MUTASI || /^MUT-/.test(cleanId)) {
    sheetsToCheck = ['MASTER_MUTASI'];
  } else if (hint === APP_PROCESS_TYPES.KP || /^KP-/.test(cleanId)) {
    sheetsToCheck = ['MASTER_KP'];
  } else {
    sheetsToCheck = RBAC_PROCESS_SHEET_NAMES_.slice();
  }

  for (var i = 0; i < sheetsToCheck.length; i++) {
    var found = dbFindById(sheetsToCheck[i], cleanId, { useCache: false });
    if (found) {
      return found;
    }
  }
  return null;
}

/**
 * @param {Object} payload Payload permintaan.
 * @return {string}
 */
function extractRecordId_(payload) {
  if (typeof payload.recordId === 'string' && payload.recordId.trim()) {
    return payload.recordId.trim();
  }
  if (typeof payload.record_id === 'string' && payload.record_id.trim()) {
    return payload.record_id.trim();
  }
  return '';
}

/**
 * @param {Object} req Amplop permintaan.
 * @param {Object} payload Payload permintaan.
 * @param {?Object} targetRecord Record proses target.
 * @param {?Object} verificationRecord Record verifikasi target.
 * @return {string}
 */
function extractPeriodId_(req, payload, targetRecord, verificationRecord) {
  if (typeof req.periodId === 'string' && req.periodId.trim()) {
    return req.periodId.trim();
  }
  if (typeof payload.periodId === 'string' && payload.periodId.trim()) {
    return payload.periodId.trim();
  }
  if (typeof payload.period_id === 'string' && payload.period_id.trim()) {
    return payload.period_id.trim();
  }
  if (targetRecord && typeof targetRecord.period_id === 'string' && targetRecord.period_id.trim()) {
    return targetRecord.period_id.trim();
  }
  if (verificationRecord && typeof verificationRecord.period_id === 'string' && verificationRecord.period_id.trim()) {
    return verificationRecord.period_id.trim();
  }
  return '';
}

/**
 * @param {string} scope Scope RBAC efektif.
 * @param {string} resource Nama resource.
 * @param {string} action Nama aksi.
 * @return {boolean}
 */
function isTeamScopedMutation_(scope, resource, action) {
  if (scope !== RBAC_SCOPES.OWN_TEAM) {
    return false;
  }
  return (resource === 'VERIFICATION' && (action === 'VERIFY' || action === 'REQUEST_REVISION'))
    || (resource === 'DOCUMENTS' && action === 'UPLOAD');
}

/**
 * @param {string} rawKey Nama field payload.
 * @return {?string} Kode tim bila field memiliki prefiks tim verifikator.
 */
function detectTeamFromPrefixedField_(rawKey) {
  var lower = rawKey.toLowerCase();
  var prefixes = Object.keys(RBAC_TEAM_PREFIX_MAP_);
  for (var i = 0; i < prefixes.length; i++) {
    if (lower.indexOf(prefixes[i]) === 0) {
      return RBAC_TEAM_PREFIX_MAP_[prefixes[i]];
    }
  }
  return null;
}

/**
 * @param {string} fieldName Nama field mentah.
 * @return {string} Nama field kanonik snake_case.
 */
function normalizeFieldName_(fieldName) {
  var lower = String(fieldName || '').trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(RBAC_FIELD_ALIAS_MAP_, lower)
    ? RBAC_FIELD_ALIAS_MAP_[lower]
    : lower;
}

/**
 * @param {string} code Kode error resmi API_ERROR_CODES.
 * @param {string} message Pesan penolakan ramah pengguna.
 * @param {?string} field Nama field terkait.
 * @return {{allowed: boolean, code: string, message: string, field: ?string}}
 */
function guardDeny_(code, message, field) {
  return {
    allowed: false,
    code: code,
    message: message,
    field: field || null
  };
}
