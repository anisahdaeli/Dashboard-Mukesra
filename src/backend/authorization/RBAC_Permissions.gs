/**
 * @fileoverview Definisi deklaratif 9 role, matriks izin fitur/aksi/kolom (ROLE_PERMISSIONS),
 * dan katalog menu navigasi dinamis untuk Dashboard Mukesra BRIN.
 *
 * Fase 3 — Authentication & Authorization · Modul 3.3 (Role-Based Access Control)
 * Pemilik: Agent 03 — Authorization Engineer
 *
 * Prinsip arsitektur:
 * - Murni deklaratif dan utilitas tanpa akses I/O eksternal (tanpa Sheets/Drive/Cache/Lock).
 * - Mengacu pada docs/PERMISSIONS.md, docs/DATABASE.md (4.9), dan docs/UI_GUIDELINES.md (4.1).
 * - Item terbuka OPEN-02 (Master KP) ditandai provisional; OPEN-06-IMPORT default aman false
 *   untuk TIM_MUKESRA pada IMPORT_PENSIUN.
 * - Menggunakan kembali APP_ROLES dan APP_ROLE_TO_TEAM_MAP dari App_Constants.gs.
 */

/** @const {Object<string, string>} */
var RBAC_SCOPES = Object.freeze({
  ALL: 'ALL',
  OWN_TEAM: 'OWN_TEAM',
  READ_ONLY: 'READ_ONLY',
  NONE: 'NONE'
});

/** @const {Object<string, string>} */
var RBAC_RESOURCES = Object.freeze({
  DASHBOARD: 'DASHBOARD',
  MASTER_PEGAWAI: 'MASTER_PEGAWAI',
  MASTER_PENSIUN: 'MASTER_PENSIUN',
  MASTER_MUTASI: 'MASTER_MUTASI',
  MASTER_KP: 'MASTER_KP',
  VERIFICATION: 'VERIFICATION',
  DOCUMENTS: 'DOCUMENTS',
  SK_DOCUMENTS: 'SK_DOCUMENTS',
  IMPORT_MUTASI: 'IMPORT_MUTASI',
  IMPORT_PENSIUN: 'IMPORT_PENSIUN',
  PERIODS: 'PERIODS',
  REPORTS: 'REPORTS',
  NOTIFICATIONS: 'NOTIFICATIONS',
  USERS: 'USERS',
  RBAC: 'RBAC',
  CONFIG: 'CONFIG',
  AUDIT_LOG: 'AUDIT_LOG'
});

/** @const {Object<string, string>} */
var RBAC_ACTIONS = Object.freeze({
  VIEW: 'VIEW',
  CREATE: 'CREATE',
  UPDATE: 'UPDATE',
  DELETE: 'DELETE',
  VERIFY: 'VERIFY',
  REQUEST_REVISION: 'REQUEST_REVISION',
  UPLOAD: 'UPLOAD',
  IMPORT: 'IMPORT',
  FINALIZE: 'FINALIZE',
  REQUEST_REOPEN: 'REQUEST_REOPEN',
  REOPEN: 'REOPEN',
  MANAGE: 'MANAGE',
  EXPORT: 'EXPORT'
});

/** @const {Array<string>} */
var RBAC_VERIFIER_EDITABLE_FIELDS = Object.freeze([
  'is_checked',
  'fulfillment_method',
  'active_document_id',
  'document_url',
  'needs_revision',
  'verification_notes'
]);

/** @const {Array<string>} */
var RBAC_VERIFIER_UPLOAD_FIELDS = Object.freeze([
  'record_id',
  'verification_id',
  'team_code',
  'document_type_code',
  'filename',
  'mime_type',
  'base64_content',
  'fulfillment_method',
  'url'
]);

/** @const {Array<string>} */
var RBAC_ROLE_ORDER_ = Object.freeze([
  'SUPER_ADMIN',
  'ADMIN',
  'TIM_MUKESRA',
  'VERIFIKATOR_BMNP',
  'VERIFIKATOR_INSPEKTORAT',
  'VERIFIKATOR_BPK',
  'VERIFIKATOR_PUSDATIN',
  'VERIFIKATOR_BKPUK',
  'VERIFIKATOR_GAJI'
]);

/** @const {Array<string>} */
var RBAC_VERIFIER_ROLE_CODES_ = Object.freeze([
  'VERIFIKATOR_BMNP',
  'VERIFIKATOR_INSPEKTORAT',
  'VERIFIKATOR_BPK',
  'VERIFIKATOR_PUSDATIN',
  'VERIFIKATOR_BKPUK',
  'VERIFIKATOR_GAJI'
]);

/**
 * Daftar 38 kombinasi operasi (resource, action) beserta aturan akses kanonik per role.
 * @const {Array<Object>}
 */
var RBAC_CANONICAL_RULES_ = (function () {
  var S = RBAC_SCOPES;
  var R = RBAC_RESOURCES;
  var A = RBAC_ACTIONS;
  var ALL_NON_VERIFIER = ['SUPER_ADMIN', 'ADMIN', 'TIM_MUKESRA'];
  var ADMIN_ONLY = ['SUPER_ADMIN', 'ADMIN'];
  var SUPER_ONLY = ['SUPER_ADMIN'];
  var ALL_ROLES = RBAC_ROLE_ORDER_;
  var VERIFIERS = RBAC_VERIFIER_ROLE_CODES_;
  var REVISION_FIELDS = Object.freeze(['needs_revision', 'verification_notes']);
  var REOPEN_RECORD_FIELDS = Object.freeze(['record_status', 'reopen_reason']);
  var REOPEN_PERIOD_FIELDS = Object.freeze(['period_status', 'reopen_reason']);
  var FINALIZE_FIELDS = Object.freeze(['record_status']);
  var REASON_FIELDS = Object.freeze(['reason']);
  var READ_FIELDS = Object.freeze([]);
  var ALL_FIELDS = Object.freeze(['*']);
  var NOTIF_UPDATE_FIELDS = Object.freeze(['is_read']);

  function buildRule(resource, action, grants) {
    return Object.freeze({
      resource: resource,
      action: action,
      grants: Object.freeze(grants)
    });
  }

  function mapRoles(roles, scope, fields) {
    var out = {};
    for (var i = 0; i < roles.length; i++) {
      out[roles[i]] = Object.freeze({
        scope: scope,
        fields: fields
      });
    }
    return out;
  }

  function mergeGrants() {
    var out = {};
    for (var i = 0; i < arguments.length; i++) {
      var src = arguments[i];
      var keys = Object.keys(src);
      for (var k = 0; k < keys.length; k++) {
        out[keys[k]] = src[keys[k]];
      }
    }
    return out;
  }

  var viewAllReadVerifiers = mergeGrants(
    mapRoles(ALL_NON_VERIFIER, S.ALL, READ_FIELDS),
    mapRoles(VERIFIERS, S.READ_ONLY, READ_FIELDS)
  );
  var writeNonVerifiers = mapRoles(ALL_NON_VERIFIER, S.ALL, ALL_FIELDS);

  return Object.freeze([
    // 1. Dashboard (1)
    buildRule(R.DASHBOARD, A.VIEW, viewAllReadVerifiers),

    // 2. Master Pegawai (3) — tulis eksklusif ADMIN & SUPER_ADMIN
    buildRule(R.MASTER_PEGAWAI, A.VIEW, viewAllReadVerifiers),
    buildRule(R.MASTER_PEGAWAI, A.CREATE, mapRoles(ADMIN_ONLY, S.ALL, ALL_FIELDS)),
    buildRule(R.MASTER_PEGAWAI, A.UPDATE, mapRoles(ADMIN_ONLY, S.ALL, ALL_FIELDS)),

    // 3. Master Pensiun (4) — tulis & hapus eksklusif ADMIN & SUPER_ADMIN
    buildRule(R.MASTER_PENSIUN, A.VIEW, viewAllReadVerifiers),
    buildRule(R.MASTER_PENSIUN, A.CREATE, mapRoles(ADMIN_ONLY, S.ALL, ALL_FIELDS)),
    buildRule(R.MASTER_PENSIUN, A.UPDATE, mapRoles(ADMIN_ONLY, S.ALL, ALL_FIELDS)),
    buildRule(R.MASTER_PENSIUN, A.DELETE, mapRoles(ADMIN_ONLY, S.ALL, ALL_FIELDS)),

    // 4. Master Mutasi (4) — tulis & hapus eksklusif ADMIN & SUPER_ADMIN
    buildRule(R.MASTER_MUTASI, A.VIEW, viewAllReadVerifiers),
    buildRule(R.MASTER_MUTASI, A.CREATE, mapRoles(ADMIN_ONLY, S.ALL, ALL_FIELDS)),
    buildRule(R.MASTER_MUTASI, A.UPDATE, mapRoles(ADMIN_ONLY, S.ALL, ALL_FIELDS)),
    buildRule(R.MASTER_MUTASI, A.DELETE, mapRoles(ADMIN_ONLY, S.ALL, ALL_FIELDS)),

    // 5. Master KP — provisional OPEN-02 (4) — tulis & hapus eksklusif ADMIN & SUPER_ADMIN
    buildRule(R.MASTER_KP, A.VIEW, viewAllReadVerifiers),
    buildRule(R.MASTER_KP, A.CREATE, mapRoles(ADMIN_ONLY, S.ALL, ALL_FIELDS)),
    buildRule(R.MASTER_KP, A.UPDATE, mapRoles(ADMIN_ONLY, S.ALL, ALL_FIELDS)),
    buildRule(R.MASTER_KP, A.DELETE, mapRoles(ADMIN_ONLY, S.ALL, ALL_FIELDS)),

    // 6. Verification Engine (6)
    buildRule(R.VERIFICATION, A.VIEW, viewAllReadVerifiers),
    buildRule(R.VERIFICATION, A.VERIFY, mergeGrants(
      mapRoles(ALL_NON_VERIFIER, S.ALL, RBAC_VERIFIER_EDITABLE_FIELDS),
      mapRoles(VERIFIERS, S.OWN_TEAM, RBAC_VERIFIER_EDITABLE_FIELDS)
    )),
    buildRule(R.VERIFICATION, A.REQUEST_REVISION, mergeGrants(
      mapRoles(ALL_NON_VERIFIER, S.ALL, REVISION_FIELDS),
      mapRoles(VERIFIERS, S.OWN_TEAM, REVISION_FIELDS)
    )),
    buildRule(R.VERIFICATION, A.FINALIZE, mapRoles(['SUPER_ADMIN', 'TIM_MUKESRA'], S.ALL, FINALIZE_FIELDS)),
    buildRule(R.VERIFICATION, A.REQUEST_REOPEN, mapRoles(ALL_NON_VERIFIER, S.ALL, REASON_FIELDS)),
    buildRule(R.VERIFICATION, A.REOPEN, mapRoles(ADMIN_ONLY, S.ALL, REOPEN_RECORD_FIELDS)),

    // 7. Documents (2) — tetap least-privilege: hanya SUPER_ADMIN & tim pemilik; SK lewat SK_DOCUMENTS
    buildRule(R.DOCUMENTS, A.VIEW, viewAllReadVerifiers),
    buildRule(R.DOCUMENTS, A.UPLOAD, mergeGrants(
      mapRoles(SUPER_ONLY, S.ALL, RBAC_VERIFIER_UPLOAD_FIELDS),
      mapRoles(VERIFIERS, S.OWN_TEAM, RBAC_VERIFIER_UPLOAD_FIELDS)
    )),

    // 8. SK Documents (1)
    buildRule(R.SK_DOCUMENTS, A.UPLOAD, writeNonVerifiers),

    // 9. Import Mutasi & Pensiun (2) — eksklusif ADMIN & SUPER_ADMIN
    buildRule(R.IMPORT_MUTASI, A.IMPORT, mapRoles(ADMIN_ONLY, S.ALL, ALL_FIELDS)),
    buildRule(R.IMPORT_PENSIUN, A.IMPORT, mapRoles(ADMIN_ONLY, S.ALL, ALL_FIELDS)),

    // 10. Periods (3)
    buildRule(R.PERIODS, A.VIEW, viewAllReadVerifiers),
    buildRule(R.PERIODS, A.MANAGE, writeNonVerifiers),
    buildRule(R.PERIODS, A.REOPEN, mapRoles(ADMIN_ONLY, S.ALL, REOPEN_PERIOD_FIELDS)),

    // 11. Reports & Export (2)
    buildRule(R.REPORTS, A.VIEW, viewAllReadVerifiers),
    buildRule(R.REPORTS, A.EXPORT, viewAllReadVerifiers),

    // 12. Notifications (2)
    buildRule(R.NOTIFICATIONS, A.VIEW, mapRoles(ALL_ROLES, S.ALL, READ_FIELDS)),
    buildRule(R.NOTIFICATIONS, A.UPDATE, mapRoles(ALL_ROLES, S.ALL, NOTIF_UPDATE_FIELDS)),

    // 13. Users Management (2)
    buildRule(R.USERS, A.VIEW, mapRoles(ADMIN_ONLY, S.ALL, READ_FIELDS)),
    buildRule(R.USERS, A.MANAGE, mapRoles(ADMIN_ONLY, S.ALL, ALL_FIELDS)),

    // 14. RBAC Management (2)
    buildRule(R.RBAC, A.VIEW, mapRoles(SUPER_ONLY, S.ALL, READ_FIELDS)),
    buildRule(R.RBAC, A.MANAGE, mapRoles(SUPER_ONLY, S.ALL, ALL_FIELDS)),

    // 15. Config (2)
    buildRule(R.CONFIG, A.VIEW, mapRoles(ALL_NON_VERIFIER, S.READ_ONLY, READ_FIELDS)),
    buildRule(R.CONFIG, A.MANAGE, mapRoles(SUPER_ONLY, S.ALL, ALL_FIELDS)),

    // 16. Audit Log (1)
    buildRule(R.AUDIT_LOG, A.VIEW, mapRoles(ALL_NON_VERIFIER, S.READ_ONLY, READ_FIELDS))
  ]);
})();

/**
 * Katalog 16 item menu sidebar dinamis sesuai docs/UI_GUIDELINES.md Bagian 4.1.
 * @const {Array<Object>}
 */
var RBAC_MENU_CATALOG_ = Object.freeze([
  Object.freeze({ menuId: 'dashboard', page: 'dashboard', group: 'UTAMA', label: 'Dashboard Utama', sortOrder: 1, requirements: Object.freeze([Object.freeze({ resource: 'DASHBOARD', action: 'VIEW' })]), isProvisional: false, openDecision: null }),
  Object.freeze({ menuId: 'pensiun', page: 'pensiun', group: 'PEMBERHENTIAN', label: 'Master Pensiun', sortOrder: 2, requirements: Object.freeze([Object.freeze({ resource: 'MASTER_PENSIUN', action: 'VIEW' })]), isProvisional: false, openDecision: null }),
  Object.freeze({ menuId: 'mutasi', page: 'mutasi', group: 'MUTASI', label: 'Master Mutasi', sortOrder: 3, requirements: Object.freeze([Object.freeze({ resource: 'MASTER_MUTASI', action: 'VIEW' })]), isProvisional: false, openDecision: null }),
  Object.freeze({ menuId: 'mutasi-input', page: 'mutasi-input', group: 'MUTASI', label: 'Input Mutasi', sortOrder: 4, requirements: Object.freeze([Object.freeze({ resource: 'MASTER_MUTASI', action: 'CREATE' })]), isProvisional: false, openDecision: null }),
  Object.freeze({ menuId: 'kp', page: 'kp', group: 'KP', label: 'Master KP', sortOrder: 5, requirements: Object.freeze([Object.freeze({ resource: 'MASTER_KP', action: 'VIEW' })]), isProvisional: true, openDecision: 'OPEN-02' }),
  Object.freeze({ menuId: 'kp-input', page: 'kp-input', group: 'KP', label: 'Input KP', sortOrder: 6, requirements: Object.freeze([Object.freeze({ resource: 'MASTER_KP', action: 'CREATE' })]), isProvisional: true, openDecision: 'OPEN-02' }),
  Object.freeze({ menuId: 'verification', page: 'verification', group: 'VERIFIKASI', label: 'Verifikasi Dokumen', sortOrder: 7, requirements: Object.freeze([Object.freeze({ resource: 'VERIFICATION', action: 'VIEW' })]), isProvisional: false, openDecision: null }),
  Object.freeze({ menuId: 'import', page: 'import', group: 'DATA', label: 'Import Data', sortOrder: 8, requirements: Object.freeze([Object.freeze({ resource: 'IMPORT_MUTASI', action: 'IMPORT' }), Object.freeze({ resource: 'IMPORT_PENSIUN', action: 'IMPORT' })]), isProvisional: false, openDecision: null }),
  Object.freeze({ menuId: 'reports', page: 'reports', group: 'ANALISIS', label: 'Laporan & Analisis', sortOrder: 9, requirements: Object.freeze([Object.freeze({ resource: 'REPORTS', action: 'VIEW' })]), isProvisional: false, openDecision: null }),
  Object.freeze({ menuId: 'periods', page: 'periods', group: 'ANALISIS', label: 'Riwayat Periode', sortOrder: 10, requirements: Object.freeze([Object.freeze({ resource: 'PERIODS', action: 'VIEW' })]), isProvisional: false, openDecision: null }),
  Object.freeze({ menuId: 'notifications', page: 'notifications', group: 'UTAMA', label: 'Notifikasi', sortOrder: 11, requirements: Object.freeze([Object.freeze({ resource: 'NOTIFICATIONS', action: 'VIEW' })]), isProvisional: false, openDecision: null }),
  Object.freeze({ menuId: 'settings-users', page: 'settings-users', group: 'PENGATURAN', label: 'Manajemen Pengguna', sortOrder: 12, requirements: Object.freeze([Object.freeze({ resource: 'USERS', action: 'VIEW' })]), isProvisional: false, openDecision: null }),
  Object.freeze({ menuId: 'settings-rbac', page: 'settings-rbac', group: 'PENGATURAN', label: 'Hak Akses', sortOrder: 13, requirements: Object.freeze([Object.freeze({ resource: 'RBAC', action: 'VIEW' })]), isProvisional: false, openDecision: null }),
  Object.freeze({ menuId: 'settings-periods', page: 'settings-periods', group: 'PENGATURAN', label: 'Periode', sortOrder: 14, requirements: Object.freeze([Object.freeze({ resource: 'PERIODS', action: 'MANAGE' })]), isProvisional: false, openDecision: null }),
  Object.freeze({ menuId: 'settings-audit', page: 'settings-audit', group: 'PENGATURAN', label: 'Audit Log', sortOrder: 15, requirements: Object.freeze([Object.freeze({ resource: 'AUDIT_LOG', action: 'VIEW' })]), isProvisional: false, openDecision: null })
]);

/**
 * Mengembalikan daftar 9 kode role resmi secara berurutan.
 *
 * @return {Array<string>}
 */
function getOrderedRbacRoleCodes() {
  return RBAC_ROLE_ORDER_.slice();
}

/**
 * Memeriksa apakah roleCode termasuk dalam 9 role resmi sistem.
 *
 * @param {*} roleCode Kode role yang diperiksa.
 * @return {boolean}
 */
function isValidRbacRole(roleCode) {
  if (typeof roleCode !== 'string') {
    return false;
  }
  var normalized = roleCode.trim().toUpperCase();
  return Boolean(normalized) && Object.prototype.hasOwnProperty.call(APP_ROLES, normalized);
}

/**
 * Mengembalikan team_code yang dipetakan untuk sebuah role verifikator (atau '').
 *
 * @param {*} roleCode Kode role.
 * @return {string}
 */
function getTeamCodeForRole(roleCode) {
  if (typeof roleCode !== 'string') {
    return '';
  }
  var normalized = roleCode.trim().toUpperCase();
  return Object.prototype.hasOwnProperty.call(APP_ROLE_TO_TEAM_MAP, normalized)
    ? APP_ROLE_TO_TEAM_MAP[normalized]
    : '';
}

/**
 * @param {*} roleCode Kode role.
 * @return {boolean} True jika termasuk salah satu dari 6 role verifikator.
 */
function isVerifierRole(roleCode) {
  return Boolean(getTeamCodeForRole(roleCode));
}

/**
 * Mengembalikan definisi kanonik 9 role resmi (reuse getSeedRolesData bila tersedia).
 *
 * @return {Array<Object>}
 */
function getCanonicalRolesDefinitions() {
  if (typeof getSeedRolesData === 'function') {
    return getSeedRolesData();
  }
  return [
    { role_code: 'SUPER_ADMIN', role_name: 'Super Admin', team_code: '', description: 'Mengelola keseluruhan sistem, konfigurasi, pengguna, role, periode, reopen, dan audit log.', is_verifier: false, is_active: true },
    { role_code: 'ADMIN', role_name: 'Admin', team_code: '', description: 'Mengelola master data, import/rekonsiliasi Excel, pengguna (non-Super Admin), dan reopen.', is_verifier: false, is_active: true },
    { role_code: 'TIM_MUKESRA', role_name: 'Tim Mukesra', team_code: '', description: 'Akses baca Master Data (read-only), verifikasi, monitoring, finalisasi, dan laporan (tanpa akses Import & tulis/hapus Master).', is_verifier: false, is_active: true },
    { role_code: 'VERIFIKATOR_BMNP', role_name: 'Verifikator BMNP', team_code: 'BMNP', description: 'Verifikasi Surat Bebas BMN.', is_verifier: true, is_active: true },
    { role_code: 'VERIFIKATOR_INSPEKTORAT', role_name: 'Verifikator Inspektorat', team_code: 'INSPEKTORAT', description: 'Verifikasi Surat Bebas Temuan.', is_verifier: true, is_active: true },
    { role_code: 'VERIFIKATOR_BPK', role_name: 'Verifikator BPK', team_code: 'BPK', description: 'Verifikasi Surat Bebas TGR.', is_verifier: true, is_active: true },
    { role_code: 'VERIFIKATOR_PUSDATIN', role_name: 'Verifikator Pusdatin', team_code: 'PUSDATIN', description: 'Verifikasi Surat Bebas Laptop Sewa.', is_verifier: true, is_active: true },
    { role_code: 'VERIFIKATOR_BKPUK', role_name: 'Verifikator BKPUK', team_code: 'BKPUK', description: 'Verifikasi Surat Bebas Sewa Kendaraan.', is_verifier: true, is_active: true },
    { role_code: 'VERIFIKATOR_GAJI', role_name: 'Verifikator Bagian Gaji', team_code: 'BAGIAN_GAJI', description: 'Verifikasi SKPP.', is_verifier: true, is_active: true }
  ];
}

/**
 * Menghasilkan 342 baris kanonik ROLE_PERMISSIONS (9 role x 38 operasi) dengan permission_id deterministik.
 *
 * @return {Array<Object>}
 */
function getCanonicalRolePermissionsData() {
  var rows = [];
  var seq = 0;

  for (var r = 0; r < RBAC_ROLE_ORDER_.length; r++) {
    var roleCode = RBAC_ROLE_ORDER_[r];
    for (var i = 0; i < RBAC_CANONICAL_RULES_.length; i++) {
      var rule = RBAC_CANONICAL_RULES_[i];
      seq += 1;
      var grant = Object.prototype.hasOwnProperty.call(rule.grants, roleCode)
        ? rule.grants[roleCode]
        : null;
      var isAllowed = Boolean(grant);
      var scope = isAllowed ? grant.scope : RBAC_SCOPES.NONE;
      var fields = isAllowed ? grant.fields : [];

      rows.push({
        permission_id: 'PRM-' + padRbacSeq_(seq, 4),
        role_code: roleCode,
        resource: rule.resource,
        action: rule.action,
        scope: scope,
        allowed_fields_json: JSON.stringify(fields),
        is_allowed: isAllowed
      });
    }
  }

  return rows;
}

/**
 * Mengembalikan salinan katalog 15 item menu sidebar dinamis (tanpa Referensi Status).
 *
 * @return {Array<Object>}
 */
function getRbacMenuCatalog() {
  return RBAC_MENU_CATALOG_.map(function (item) {
    return {
      menuId: item.menuId,
      page: item.page,
      group: item.group,
      label: item.label,
      sortOrder: item.sortOrder,
      requirements: item.requirements.map(function (req) {
        return { resource: req.resource, action: req.action };
      }),
      isProvisional: item.isProvisional,
      openDecision: item.openDecision
    };
  });
}

/**
 * Mem-parse allowed_fields_json secara aman (fallback ke array kosong bila rusak).
 *
 * @param {*} rawJson Nilai JSON mentah.
 * @return {Array<string>}
 */
function parseAllowedFieldsJson(rawJson) {
  if (Array.isArray(rawJson)) {
    return rawJson.slice();
  }
  if (typeof rawJson !== 'string' || !rawJson.trim()) {
    return [];
  }
  try {
    var parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) {
      return [];
    }
    var out = [];
    for (var i = 0; i < parsed.length; i++) {
      if (typeof parsed[i] === 'string' && parsed[i].trim()) {
        out.push(parsed[i].trim());
      }
    }
    return out;
  } catch (err) {
    return [];
  }
}

/**
 * @param {number} num Bilangan bulat positif.
 * @param {number} width Panjang digit padding.
 * @return {string}
 */
function padRbacSeq_(num, width) {
  var str = String(num);
  while (str.length < width) {
    str = '0' + str;
  }
  return str;
}
