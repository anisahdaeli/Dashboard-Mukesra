/**
 * Test Suite Fase 10 — Notification & Audit (Modul 10.1–10.3)
 * Memvalidasi:
 * - 10.1: Notifikasi internal (pemicu, anti-duplikasi, isolasi RBAC lintas 6 tim, unread badge, mark read/all, IDOR, public denied)
 * - 10.2: Audit Log append-only (RBAC admin vs tim_mukesra vs verifikator vs publik, multi-filter, sanitasi sensitif, diff Nilai Lama → Baru, export CSV UTF-8 BOM formula-safe & tercatat di log, sinkronisasi Detail 360°)
 * - 10.3: Pengingat faktual & monitoring aktivitas (Single Source of Truth dengan Dashboard, OPEN-05-SLA nonaktif default, idempotency runDailyReminderDigestOptional tanpa email keluar)
 * - Audit statis: zero hex di luar Styles_Theme.html, token CSS valid, zero .innerHTML, zero akses langsung GAS di notifications/ & audit/, zero duplicate HTML id, scoping Navbar.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '../..');

function readRel(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function stripJsComments(code) {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function createGasContext() {
  const store = {
    USERS: [],
    ROLES: [
      { role_code: 'SUPER_ADMIN', role_name: 'Super Admin', is_active: true },
      { role_code: 'ADMIN', role_name: 'Admin', is_active: true },
      { role_code: 'TIM_MUKESRA', role_name: 'Tim Mukesra', is_active: true },
      { role_code: 'VERIFIKATOR_BMNP', role_name: 'Verifikator BMNP', team_code: 'BMNP', is_active: true },
      { role_code: 'VERIFIKATOR_INSPEKTORAT', role_name: 'Verifikator Inspektorat', team_code: 'INSPEKTORAT', is_active: true },
      { role_code: 'VERIFIKATOR_BPK', role_name: 'Verifikator BPK', team_code: 'BPK', is_active: true },
      { role_code: 'VERIFIKATOR_PUSDATIN', role_name: 'Verifikator Pusdatin', team_code: 'PUSDATIN', is_active: true },
      { role_code: 'VERIFIKATOR_BKPUK', role_name: 'Verifikator BKPUK', team_code: 'BKPUK', is_active: true },
      { role_code: 'VERIFIKATOR_GAJI', role_name: 'Verifikator Gaji', team_code: 'BAGIAN_GAJI', is_active: true }
    ],
    ROLE_PERMISSIONS: [],
    PERIODS: [
      {
        period_id: 'PRD-2026-12',
        year: 2026,
        month: 12,
        quarter: 'Q4',
        semester: 'S2',
        label: 'Desember 2026',
        period_status: 'AKTIF',
        version: 1,
        created_at: '2026-12-01T08:00:00+07:00',
        created_by: 'admin.data1'
      }
    ],
    PERIOD_SNAPSHOTS: [],
    MASTER_PEGAWAI: [
      {
        pegawai_id: 'PGW-001',
        nip: '198501012010011001',
        nama: 'Budi Santoso',
        unit_kerja: 'Biro SDM',
        lksdm: '1',
        is_active: true,
        version: 1
      },
      {
        pegawai_id: 'PGW-002',
        nip: '199002022015012002',
        nama: 'Siti Rahma',
        unit_kerja: 'Pusdatin',
        lksdm: '2',
        is_active: true,
        version: 1
      }
    ],
    MASTER_PENSIUN: [
      {
        record_id: 'PSN-202612-0001',
        pegawai_id: 'PGW-001',
        nip: '198501012010011001',
        nama: 'Budi Santoso',
        period_id: 'PRD-2026-12',
        tmt_pensiun: '2026-12-01',
        unit_kerja: 'Biro SDM',
        record_status: 'AKTIF',
        version: 1
      },
      {
        record_id: 'PSN-202612-0002',
        pegawai_id: 'PGW-002',
        nip: '199002022015012002',
        nama: 'Siti Rahma',
        period_id: 'PRD-2026-12',
        tmt_pensiun: '2026-12-01',
        unit_kerja: 'Pusdatin',
        record_status: 'AKTIF',
        version: 1
      }
    ],
    MASTER_MUTASI: [],
    MASTER_KP: [],
    VERIFICATION_RECORDS: [
      { verification_id: 'VER-001', record_id: 'PSN-202612-0001', period_id: 'PRD-2026-12', process_type: 'PENSIUN', team_code: 'BMNP', derived_status: 'PERLU_PERBAIKAN', is_checked: false, needs_revision: true, verification_notes: 'Catatan BMNP rahasia', version: 1 },
      { verification_id: 'VER-002', record_id: 'PSN-202612-0001', period_id: 'PRD-2026-12', process_type: 'PENSIUN', team_code: 'INSPEKTORAT', derived_status: 'TERVERIFIKASI', is_checked: true, needs_revision: false, verification_notes: 'Catatan INSPEKTORAT internal', version: 1 },
      { verification_id: 'VER-003', record_id: 'PSN-202612-0001', period_id: 'PRD-2026-12', process_type: 'PENSIUN', team_code: 'BPK', derived_status: 'BELUM_DIVERIFIKASI', is_checked: false, needs_revision: false, version: 1 },
      { verification_id: 'VER-004', record_id: 'PSN-202612-0001', period_id: 'PRD-2026-12', process_type: 'PENSIUN', team_code: 'PUSDATIN', derived_status: 'BELUM_DIVERIFIKASI', is_checked: false, needs_revision: false, version: 1 },
      { verification_id: 'VER-005', record_id: 'PSN-202612-0001', period_id: 'PRD-2026-12', process_type: 'PENSIUN', team_code: 'BKPUK', derived_status: 'BELUM_DIVERIFIKASI', is_checked: false, needs_revision: false, version: 1 },
      { verification_id: 'VER-006', record_id: 'PSN-202612-0001', period_id: 'PRD-2026-12', process_type: 'PENSIUN', team_code: 'BAGIAN_GAJI', derived_status: 'BELUM_DIVERIFIKASI', is_checked: false, needs_revision: false, version: 1 },
      { verification_id: 'VER-007', record_id: 'PSN-202612-0002', period_id: 'PRD-2026-12', process_type: 'PENSIUN', team_code: 'BMNP', derived_status: 'BELUM_DIVERIFIKASI', is_checked: false, needs_revision: false, version: 1 },
      { verification_id: 'VER-008', record_id: 'PSN-202612-0002', period_id: 'PRD-2026-12', process_type: 'PENSIUN', team_code: 'INSPEKTORAT', derived_status: 'DALAM_PROSES', is_checked: false, needs_revision: false, version: 1 },
      { verification_id: 'VER-009', record_id: 'PSN-202612-0002', period_id: 'PRD-2026-12', process_type: 'PENSIUN', team_code: 'BPK', derived_status: 'BELUM_DIVERIFIKASI', is_checked: false, needs_revision: false, version: 1 },
      { verification_id: 'VER-010', record_id: 'PSN-202612-0002', period_id: 'PRD-2026-12', process_type: 'PENSIUN', team_code: 'PUSDATIN', derived_status: 'BELUM_DIVERIFIKASI', is_checked: false, needs_revision: false, version: 1 },
      { verification_id: 'VER-011', record_id: 'PSN-202612-0002', period_id: 'PRD-2026-12', process_type: 'PENSIUN', team_code: 'BKPUK', derived_status: 'BELUM_DIVERIFIKASI', is_checked: false, needs_revision: false, version: 1 },
      { verification_id: 'VER-012', record_id: 'PSN-202612-0002', period_id: 'PRD-2026-12', process_type: 'PENSIUN', team_code: 'BAGIAN_GAJI', derived_status: 'BELUM_DIVERIFIKASI', is_checked: false, needs_revision: false, version: 1 }
    ],
    DOCUMENT_RECORDS: [],
    IMPORT_LOG: [],
    AUDIT_LOG: [],
    NOTIFICATIONS: [],
    CONFIG: [
      { config_key: 'ENABLE_EMAIL_NOTIFICATIONS', config_value: 'false' }
    ]
  };

  let idSeq = 1;
  const sessions = {
    'tok-super': { userId: 'USR-001', username: 'super.admin', roleCode: 'SUPER_ADMIN', teamCode: '', status: 'AKTIF', user: { userId: 'USR-001', username: 'super.admin', roleCode: 'SUPER_ADMIN', status: 'AKTIF' }, role: { roleCode: 'SUPER_ADMIN', roleName: 'Super Admin' } },
    'tok-admin': { userId: 'USR-002', username: 'admin.data1', roleCode: 'ADMIN', teamCode: '', status: 'AKTIF', user: { userId: 'USR-002', username: 'admin.data1', roleCode: 'ADMIN', status: 'AKTIF' }, role: { roleCode: 'ADMIN', roleName: 'Admin' } },
    'tok-mukesra': { userId: 'USR-003', username: 'mukesra.op1', roleCode: 'TIM_MUKESRA', teamCode: '', status: 'AKTIF', user: { userId: 'USR-003', username: 'mukesra.op1', roleCode: 'TIM_MUKESRA', status: 'AKTIF' }, role: { roleCode: 'TIM_MUKESRA', roleName: 'Tim Mukesra' } },
    'tok-bmnp': { userId: 'USR-004', username: 'bmnp.verif1', roleCode: 'VERIFIKATOR_BMNP', teamCode: 'BMNP', status: 'AKTIF', user: { userId: 'USR-004', username: 'bmnp.verif1', roleCode: 'VERIFIKATOR_BMNP', teamCode: 'BMNP', status: 'AKTIF' }, role: { roleCode: 'VERIFIKATOR_BMNP', roleName: 'Verifikator BMNP' } },
    'tok-insp': { userId: 'USR-005', username: 'insp.verif1', roleCode: 'VERIFIKATOR_INSPEKTORAT', teamCode: 'INSPEKTORAT', status: 'AKTIF', user: { userId: 'USR-005', username: 'insp.verif1', roleCode: 'VERIFIKATOR_INSPEKTORAT', teamCode: 'INSPEKTORAT', status: 'AKTIF' }, role: { roleCode: 'VERIFIKATOR_INSPEKTORAT', roleName: 'Verifikator Inspektorat' } }
  };

  store.USERS = Object.values(sessions).map(s => ({
    user_id: s.userId,
    username: s.username,
    role_code: s.roleCode,
    team_code: s.teamCode,
    is_active: true,
    status: 'AKTIF'
  }));

  const pkBySheet = {
    USERS: 'user_id',
    ROLES: 'role_code',
    PERIODS: 'period_id',
    PERIOD_SNAPSHOTS: 'snapshot_id',
    MASTER_PEGAWAI: 'pegawai_id',
    MASTER_PENSIUN: 'record_id',
    MASTER_MUTASI: 'record_id',
    MASTER_KP: 'record_id',
    VERIFICATION_RECORDS: 'verification_id',
    DOCUMENT_RECORDS: 'document_id',
    AUDIT_LOG: 'audit_id',
    NOTIFICATIONS: 'notification_id',
    CONFIG: 'config_key'
  };

  const sandbox = {
    console,
    Date,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    parseInt,
    parseFloat,
    isFinite,
    isNaN,
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      formatDate: (d) => new Date(d).toISOString().replace('T', ' ').substring(0, 19)
    },
    __store: store,
    getWibTimestamp: () => '2026-12-30T10:00:00+07:00',
    formatWibTimestamp_: () => '2026-12-30T10:00:00+07:00',
    getGlobalDataVersion_: () => '1',
    withDbScriptLock: (fn) => fn(),
    invalidateDbSheetCache: () => {},
    resetDbExecutionCache_: () => {},
    getDbExecutionCacheStats_: () => ({ hits: 0, misses: 0 }),
    dbReadVersionedMetricsCache: () => null,
    dbWriteVersionedMetricsCache: () => {},
    buildPeriodId: (y, m) => `PRD-${y}-${String(m).padStart(2, '0')}`,
    generateDbEntityId: (entityType) => `${entityType === 'NOTIFICATION' ? 'NTF' : 'AUD'}-20261230-${String(idSeq++).padStart(5, '0')}`,
    dbFindAll: (sheetName) => (store[sheetName] || []).map(r => ({ ...r })),
    dbGetReferenceTable: (sheetName) => (store[sheetName] || []).map(r => ({ ...r })),
    dbFindOne: (sheetName, filter) => {
      const list = store[sheetName] || [];
      return list.find(r => Object.keys(filter).every(k => r[k] === filter[k])) || null;
    },
    dbFindById: (sheetName, id) => {
      const pk = pkBySheet[sheetName] || 'id';
      const found = (store[sheetName] || []).find(r => String(r[pk]) === String(id));
      return found ? { ...found } : null;
    },
    dbFindByField: (sheetName, field, val) => {
      return (store[sheetName] || []).filter(r => String(r[field]) === String(val)).map(r => ({ ...r }));
    },
    dbInsertRow: (sheetName, data) => {
      const pk = pkBySheet[sheetName] || 'id';
      const row = { ...data };
      if (!row[pk]) {
        row[pk] = `${sheetName === 'NOTIFICATIONS' ? 'NTF' : (sheetName === 'AUDIT_LOG' ? 'AUD' : 'ROW')}-${String(idSeq++).padStart(5, '0')}`;
      }
      if (!store[sheetName]) store[sheetName] = [];
      store[sheetName].push(row);
      return { record: { ...row }, ...row };
    },
    dbInsertRowLocked: (sheetName, data, opts) => {
      const pk = pkBySheet[sheetName] || 'id';
      const row = { ...data };
      if (!row[pk]) {
        const prefix = opts && opts.entityType === 'NOTIFICATION' ? 'NTF' : (opts && opts.entityType === 'AUDIT_LOG' ? 'AUD' : 'ROW');
        row[pk] = `${prefix}-20261230-${String(idSeq++).padStart(5, '0')}`;
      }
      if (!store[sheetName]) store[sheetName] = [];
      store[sheetName].push(row);
      return { record: { ...row }, ...row };
    },
    dbUpdateRow: (sheetName, id, patch) => {
      if (sheetName === 'AUDIT_LOG') {
        throw new Error('RBAC_FORBIDDEN: AUDIT_LOG bersifat append-only.');
      }
      const pk = pkBySheet[sheetName] || 'id';
      const idx = (store[sheetName] || []).findIndex(r => String(r[pk]) === String(id));
      if (idx === -1) throw new Error(`Row not found: ${sheetName}.${id}`);
      store[sheetName][idx] = { ...store[sheetName][idx], ...patch };
      return { record: { ...store[sheetName][idx] } };
    },
    dbSoftDeleteRow: (sheetName) => {
      if (sheetName === 'AUDIT_LOG') {
        throw new Error('RBAC_FORBIDDEN: AUDIT_LOG bersifat append-only.');
      }
      return true;
    },
    authenticateSessionToken: (token) => {
      if (!token) return { valid: false, code: 'AUTH_UNAUTHENTICATED', message: 'Sesi tidak ditemukan.' };
      const s = sessions[token];
      if (!s) return { valid: false, code: 'AUTH_UNAUTHENTICATED', message: 'Token tidak valid.' };
      return { valid: true, session: s };
    },
    validateSessionToken: (token) => {
      const s = sessions[token];
      return s || null;
    },
    reverifyUserIdentityById: (uid) => {
      const s = Object.values(sessions).find(x => x.userId === uid);
      return s ? { user: s.user, role: s.role } : null;
    }
  };

  sandbox.DB_ENTITY_TYPES = {
    AUDIT_LOG: 'AUDIT_LOG',
    NOTIFICATION: 'NOTIFICATION',
    PENSIUN: 'PENSIUN',
    MUTASI: 'MUTASI',
    KP: 'KP'
  };

  const context = vm.createContext(sandbox);
  const filesToLoad = [
    'src/backend/core/App_Constants.gs',
    'src/backend/core/App_Config.gs',
    'src/backend/core/App_Response.gs',
    'src/backend/core/App_Validator.gs',
    'src/backend/authorization/RBAC_Permissions.gs',
    'src/backend/authorization/RBAC_Service.gs',
    'src/backend/authorization/RBAC_Guard.gs',
    'src/backend/core/App_Router.gs',
    'src/backend/database/DB_Schema.gs',
    'src/backend/dashboard/Dashboard_Aggregation.gs',
    'src/backend/dashboard/Dashboard_Metrics.gs',
    'src/backend/dashboard/Dashboard_Service.gs',
    'src/backend/reports/Export_Service.gs',
    'src/backend/audit/Audit_Logger.gs',
    'src/backend/audit/Audit_Service.gs',
    'src/backend/notifications/Notification_Service.gs',
    'src/backend/notifications/Notification_Trigger.gs',
    'src/backend/master-data/Master_Pegawai.gs',
    'src/backend/periods/Period_Service.gs'
  ];

  for (const rel of filesToLoad) {
    vm.runInContext(readRel(rel), context, { filename: rel });
  }

  // Override authorizeGatewayRequest_ bridge only if not already hooked
  context.authorizeApiRequest = context.authorizeApiRequest;
  return { ctx: context, store };
}

function callApi(ctx, action, payload, sessionToken) {
  return ctx.dispatchApiRequest({
    action,
    payload: payload || {},
    sessionToken: sessionToken || null,
    clientRequestId: 'test-req-1'
  });
}

function errCode(res) {
  return (res && res.errors && res.errors[0] && res.errors[0].code) || (res && res.errorCode) || null;
}

test('10.1: Notifikasi internal — anti-duplikasi, isolasi RBAC lintas tim, mark read/all, dan tolak publik', () => {
  const { ctx, store } = createGasContext();

  // Publik ditolak
  const pubRes = callApi(ctx, 'getNotifications', {}, null);
  assert.equal(pubRes.success, false);
  assert.equal(errCode(pubRes), 'AUTH_UNAUTHENTICATED');

  // Buat notifikasi revisi untuk BMNP + TIM_MUKESRA + ADMIN
  const n1 = ctx.createSystemNotification_({
    recipientRole: 'VERIFIKATOR_BMNP',
    eventType: 'REVISION_REQUESTED',
    title: 'Perlu Perbaikan Dokumen BMNP',
    message: 'Catatan internal BMNP: lampirkan berita acara',
    entityType: 'PENSIUN',
    entityId: 'PSN-202612-0001',
    periodId: 'PRD-2026-12',
    teamCode: 'BMNP'
  });
  assert.equal(n1.created, true);

  // Retry identik → deduplicated!
  const n1Dup = ctx.createSystemNotification_({
    recipientRole: 'VERIFIKATOR_BMNP',
    eventType: 'REVISION_REQUESTED',
    title: 'Perlu Perbaikan Dokumen BMNP',
    message: 'Catatan internal BMNP: lampirkan berita acara',
    entityType: 'PENSIUN',
    entityId: 'PSN-202612-0001',
    periodId: 'PRD-2026-12',
    teamCode: 'BMNP'
  });
  assert.equal(n1Dup.created, false);
  assert.equal(n1Dup.deduplicated, true);

  // Notifikasi khusus tim INSPEKTORAT (termasuk catatan internal & tag [INSPEKTORAT])
  ctx.createSystemNotification_({
    recipientRole: 'ALL_AUTHENTICATED',
    eventType: 'VERIFICATION_UPDATED',
    title: 'Pembaruan Inspektorat',
    message: 'Catatan rahasia Inspektorat https://drive.google.com/file/d/SECRET123/view',
    entityType: 'PENSIUN',
    entityId: 'PSN-202612-0001',
    periodId: 'PRD-2026-12',
    teamCode: 'INSPEKTORAT'
  });

  // Security alert khusus admin
  ctx.createSystemNotification_({
    recipientRole: 'ADMIN',
    eventType: 'SECURITY_ALERT',
    title: 'Akun Terkunci',
    message: 'Percobaan login gagal berulang',
    entityType: 'USERS',
    entityId: 'unknown.user'
  });

  // BMNP hanya melihat notifikasi miliknya (TIDAK melihat INSPEKTORAT & TIDAK melihat SECURITY_ALERT)
  const bmnpList = callApi(ctx, 'getNotifications', {}, 'tok-bmnp');
  assert.equal(bmnpList.success, true);
  assert.equal(bmnpList.data.items.length, 1);
  assert.equal(bmnpList.data.unreadCount, 1);
  assert.equal(bmnpList.data.items[0].periodId, 'PRD-2026-12');
  assert.equal(bmnpList.data.items[0].deepLink.page, 'dashboard');

  // Inspektorat tidak melihat URL Drive mentah (tersamarkan)
  const inspList = callApi(ctx, 'getNotifications', {}, 'tok-insp');
  assert.equal(inspList.success, true);
  assert.equal(inspList.data.items.length, 1);
  assert.ok(!inspList.data.items[0].message.includes('SECRET123'));

  // IDOR: BMNP mencoba markNotificationRead milik INSPEKTORAT → ditolak RBAC_FORBIDDEN
  const inspNotifId = inspList.data.items[0].notificationId;
  const idorRes = callApi(ctx, 'markNotificationRead', { notificationId: inspNotifId }, 'tok-bmnp');
  assert.equal(idorRes.success, false);
  assert.equal(errCode(idorRes), 'RBAC_FORBIDDEN');

  // Mark read milik sendiri sukses & unread count turun ke 0
  const ownNotifId = bmnpList.data.items[0].notificationId;
  const markRes = callApi(ctx, 'markNotificationRead', { notificationId: ownNotifId }, 'tok-bmnp');
  assert.equal(markRes.success, true);
  assert.equal(markRes.data.unreadCount, 0);

  // Badge endpoint — ADMIN melihat ALL_AUTHENTICATED (Pembaruan Inspektorat) + SECURITY_ALERT = 2
  const badgeRes = callApi(ctx, 'getNotificationUnreadCount', {}, 'tok-admin');
  assert.equal(badgeRes.success, true);
  assert.equal(badgeRes.data.unreadCount, 2);

  // Mark all read
  const allRes = callApi(ctx, 'markAllNotificationsRead', {}, 'tok-admin');
  assert.equal(allRes.success, true);
  assert.equal(allRes.data.unreadCount, 0);
  assert.equal(allRes.data.updatedCount, 2);

  assert.ok(store.NOTIFICATIONS.length >= 3);
});

test('10.2: Audit Log — append-only, RBAC ketat, filter, sanitasi sensitif, diff, export CSV aman, & sinkron 360°', () => {
  const { ctx, store } = createGasContext();

  // Pastikan tidak ada route update/delete AUDIT_LOG
  const actions = ctx.listRegisteredApiActions();
  assert.ok(!actions.includes('deleteAuditLog'));
  assert.ok(!actions.includes('updateAuditLog'));
  assert.throws(() => ctx.dbUpdateRow('AUDIT_LOG', 'AUD-1', { reason: 'tamper' }), /append-only/);
  assert.throws(() => ctx.dbSoftDeleteRow('AUDIT_LOG', 'AUD-1'), /append-only/);

  // Masukkan entri dengan data sensitif + formula injection + URL Drive
  ctx.writeSystemAuditLog_({
    actorUsername: 'bmnp.verif1',
    actorRole: 'VERIFIKATOR_BMNP',
    actionType: 'REQUEST_REVISION',
    entityType: 'VERIFICATION_RECORDS',
    entityId: 'VER-001',
    nip: '198501012010011001',
    processType: 'PENSIUN',
    periodId: 'PRD-2026-12',
    fieldName: 'BMNP',
    oldValue: { derived_status: 'BELUM_DIVERIFIKASI', document_url: 'https://drive.google.com/file/d/RAW_DRIVE_ID/view', password: 'SuperSecretPassword!' },
    newValue: { derived_status: 'PERLU_PERBAIKAN', verification_notes: '=SUM(1+1) Revisi lampiran', sessionToken: 'tok-leak' },
    reason: '+FORMULA catatan bmnp rahasia'
  });

  ctx.writeSystemAuditLog_({
    actorUsername: 'insp.verif1',
    actorRole: 'VERIFIKATOR_INSPEKTORAT',
    actionType: 'VERIFY_UPDATE',
    entityType: 'VERIFICATION_RECORDS',
    entityId: 'VER-002',
    nip: '198501012010011001',
    processType: 'PENSIUN',
    periodId: 'PRD-2026-12',
    fieldName: 'INSPEKTORAT',
    oldValue: { derived_status: 'DALAM_PROSES', verification_notes: 'Internal Inspektorat rahasia' },
    newValue: { derived_status: 'TERVERIFIKASI', verification_notes: 'Internal Inspektorat rahasia' },
    reason: 'Catatan rahasia Inspektorat'
  });

  // Verifikator ditolak backend untuk getAuditLogs & exportAuditLogs
  const vList = callApi(ctx, 'getAuditLogs', {}, 'tok-bmnp');
  assert.equal(vList.success, false);
  assert.equal(errCode(vList), 'RBAC_FORBIDDEN');

  const vExp = callApi(ctx, 'exportAuditLogs', {}, 'tok-bmnp');
  assert.equal(vExp.success, false);
  assert.equal(errCode(vExp), 'RBAC_FORBIDDEN');

  // Publik ditolak
  const pList = callApi(ctx, 'getAuditLogs', {}, null);
  assert.equal(pList.success, false);
  assert.equal(errCode(pList), 'AUTH_UNAUTHENTICATED');

  // TIM_MUKESRA boleh view tetapi TIDAK boleh export CSV (khusus Admin/Super Admin)
  const mList = callApi(ctx, 'getAuditLogs', { actionType: 'REQUEST_REVISION' }, 'tok-mukesra');
  assert.equal(mList.success, true);
  assert.equal(mList.data.items.length, 1);
  assert.equal(mList.data.canExportCsv, false);
  const mExp = callApi(ctx, 'exportAuditLogs', {}, 'tok-mukesra');
  assert.equal(mExp.success, false);
  assert.equal(errCode(mExp), 'RBAC_FORBIDDEN');

  // Admin: view + detail diff + sanitasi sensitif
  const aList = callApi(ctx, 'getAuditLogs', { search: 'Budi', processType: 'PENSIUN' }, 'tok-admin');
  assert.equal(aList.success, true);
  assert.equal(aList.data.items.length, 2);
  assert.equal(aList.data.canExportCsv, true);

  const targetAuditId = mList.data.items[0].auditId;
  const detail = callApi(ctx, 'getAuditLogDetail', { auditId: targetAuditId }, 'tok-admin');
  assert.equal(detail.success, true);
  const diffJson = JSON.stringify(detail.data.item.diffItems);
  assert.ok(!diffJson.includes('SuperSecretPassword!'));
  assert.ok(!diffJson.includes('tok-leak'));
  assert.ok(!diffJson.includes('RAW_DRIVE_ID'));
  assert.ok(detail.data.item.diffItems.some(d => d.field === 'derived_status' && d.changed === true));

  // Admin export CSV UTF-8 BOM + proteksi formula injection + tercatat di AUDIT_LOG
  const beforeAuditCount = store.AUDIT_LOG.length;
  const exp = callApi(ctx, 'exportAuditLogs', {}, 'tok-admin');
  assert.equal(exp.success, true);
  assert.ok(exp.data.content.startsWith('\uFEFF'));
  assert.ok(!exp.data.content.includes('"=SUM(1+1)'));
  assert.ok(exp.data.content.includes("'+FORMULA") || exp.data.content.includes("'=SUM"));
  assert.equal(store.AUDIT_LOG.length, beforeAuditCount + 1);
  assert.equal(store.AUDIT_LOG[store.AUDIT_LOG.length - 1].action_type, 'EXPORT_AUDIT_LOG');

  // Sinkronisasi Detail Pegawai 360° & privasi catatan internal lintas tim
  const detailBmnp = callApi(ctx, 'getPegawaiDetail', { nip: '198501012010011001' }, 'tok-bmnp');
  assert.equal(detailBmnp.success, true);
  assert.ok(Array.isArray(detailBmnp.data.auditHistory));
  const inspHist = detailBmnp.data.auditHistory.find(h => h.teamCode === 'INSPEKTORAT');
  assert.ok(inspHist);
  assert.equal(inspHist.reason, '');
  assert.ok(inspHist.summaryChange.includes('disembunyikan'));
});

test('10.3: Pengingat faktual (Single Source of Truth), OPEN-05-SLA nonaktif, & idempotency digest harian', () => {
  const { ctx, store } = createGasContext();

  const dash = callApi(ctx, 'getDashboardSummary', { periodId: 'PRD-2026-12' }, 'tok-admin');
  assert.equal(dash.success, true);

  const mon = callApi(ctx, 'getActivityMonitoring', { periodId: 'PRD-2026-12' }, 'tok-bmnp');
  assert.equal(mon.success, true);
  assert.equal(mon.data.scope, 'OWN_TEAM');
  const monAdmin = callApi(ctx, 'getActivityMonitoring', { periodId: 'PRD-2026-12' }, 'tok-admin');
  assert.equal(monAdmin.success, false);
  assert.equal(errCode(monAdmin), 'RBAC_FORBIDDEN');

  // Angka Perlu Perbaikan dan beban antrean 6 tim cocok 100% dengan Dashboard Utama
  assert.equal(mon.data.reminders.revisionReminder.count, dash.data.kpi.perluPerbaikan);
  assert.equal(mon.data.reminders.totalRecords, dash.data.kpi.totalAll);
  for (const t of mon.data.reminders.teamQueueReminders) {
    assert.equal(t.belumAda, dash.data.byTeam[t.teamCode].belumAda);
    assert.equal(t.dalamProses, dash.data.byTeam[t.teamCode].dalamProses);
    assert.equal(t.diunggah, dash.data.byTeam[t.teamCode].diunggah);
  }

  // OPEN-05-SLA nonaktif default tanpa angka ambang fiktif
  assert.equal(mon.data.slaConfig.enabled, false);
  assert.equal(mon.data.slaConfig.thresholdDays, null);
  assert.equal(mon.data.slaConfig.openDecision, 'OPEN-05-SLA');

  // Digest harian opsional: idempotent & tidak kirim email keluar
  const run1 = ctx.runDailyReminderDigestOptional();
  assert.equal(run1.skipped, false);
  assert.equal(run1.emailSent, false);
  assert.ok(run1.createdCount >= 1);

  const countAfterRun1 = store.NOTIFICATIONS.length;
  const run2 = ctx.runDailyReminderDigestOptional();
  assert.equal(run2.skipped, true);
  assert.equal(run2.reason, 'ALREADY_RAN_TODAY');
  assert.equal(store.NOTIFICATIONS.length, countAfterRun1);
});

test('Static & UI audits: zero hex, valid CSS tokens, zero innerHTML, zero direct GAS I/O, Navbar scoping', () => {
  const theme = readRel('src/frontend/styles/Styles_Theme.html');
  const definedTokens = new Set([...theme.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map(m => m[1]));

  const stylesNotif = readRel('src/frontend/styles/Styles_Notifications.html');
  assert.equal(/#[0-9a-f]{3,8}\b/i.test(stripJsComments(stylesNotif)), false, 'Styles_Notifications.html dilarang mengandung hex');
  for (const m of stylesNotif.matchAll(/var\(\s*(--[a-z0-9-]+)/gi)) {
    assert.ok(definedTokens.has(m[1]), `Token CSS tidak ditemukan di Styles_Theme.html: ${m[1]}`);
  }

  const feFiles = [
    'src/frontend/pages/Page_Notifications.html',
    'src/frontend/scripts/Script_Notifications.html',
    'src/frontend/pages/Page_Audit.html',
    'src/frontend/scripts/Script_Audit.html'
  ];
  const allIds = [];
  for (const f of feFiles) {
    const content = readRel(f);
    assert.equal(/\.innerHTML\s*=/.test(stripJsComments(content)), false, `${f} dilarang memakai .innerHTML =`);
    assert.equal(/#[0-9a-f]{3,8}\b/i.test(stripJsComments(content)), false, `${f} dilarang mengandung hex`);
    for (const m of content.matchAll(/\bid="([^"]+)"/g)) {
      allIds.push(m[1]);
    }
  }
  assert.equal(allIds.length, new Set(allIds).size, 'Terdapat duplikasi HTML id pada halaman Fase 10');

  // Zero akses langsung layanan global GAS di backend notifications/ & audit/
  const beFiles = [
    'src/backend/notifications/Notification_Service.gs',
    'src/backend/notifications/Notification_Trigger.gs',
    'src/backend/audit/Audit_Logger.gs',
    'src/backend/audit/Audit_Service.gs'
  ];
  for (const f of beFiles) {
    const clean = stripJsComments(readRel(f));
    assert.equal(/\b(SpreadsheetApp|DriveApp|CacheService|LockService|MailApp|GmailApp|ScriptApp)\b/.test(clean), false, `${f} dilarang akses langsung GAS global`);
  }

  // Scoping Navbar: Period Switcher tidak boleh tampil di notifications / settings-audit
  const scriptApp = readRel('src/frontend/scripts/Script_App.html');
  const match = scriptApp.match(/PERIOD_SWITCHER_VISIBLE_PAGES\s*=\s*Object\.freeze\(\{([\s\S]*?)\}\)/);
  assert.ok(match, 'PERIOD_SWITCHER_VISIBLE_PAGES wajib ada');
  assert.ok(!/notifications/i.test(match[1]));
  assert.ok(!/settings-audit/i.test(match[1]));
  assert.ok(/'team-monitoring':\s*true/.test(match[1]), 'team-monitoring wajib mendukung Period Switcher');
});

test('UI/UX 7 Poin: Fullscreen, ikon+tooltip, pensil sel tim, popover notifikasi, & Pusat Monitoring Kinerja RBAC', () => {
  const { ctx } = createGasContext();

  // Backend getTeamPerformanceLogs: VERIFIKATOR_BMNP dipaksa hanya melihat log BMNP meski mengirim teamCode INSPEKTORAT
  ctx.writeSystemAuditLog_({
    actorUsername: 'bmnp.verif1',
    actorRole: 'VERIFIKATOR_BMNP',
    actionType: 'VERIFY_UPDATE',
    entityType: 'VERIFICATION_RECORDS',
    entityId: 'VER-001',
    nip: '198501012010011001',
    processType: 'PENSIUN',
    periodId: 'PRD-2026-12',
    fieldName: 'BMNP',
    oldValue: { derived_status: 'BELUM_DIVERIFIKASI' },
    newValue: { derived_status: 'DALAM_PROSES' },
    reason: 'Diproses BMNP'
  });
  ctx.writeSystemAuditLog_({
    actorUsername: 'insp.verif1',
    actorRole: 'VERIFIKATOR_INSPEKTORAT',
    actionType: 'VERIFY_UPDATE',
    entityType: 'VERIFICATION_RECORDS',
    entityId: 'VER-002',
    nip: '198501012010011001',
    processType: 'PENSIUN',
    periodId: 'PRD-2026-12',
    fieldName: 'INSPEKTORAT',
    oldValue: { derived_status: 'BELUM_DIVERIFIKASI' },
    newValue: { derived_status: 'TERVERIFIKASI' },
    reason: 'Rahasia Inspektorat'
  });

  const bmnpPerf = callApi(ctx, 'getTeamPerformanceLogs', { teamCode: 'INSPEKTORAT' }, 'tok-bmnp');
  assert.equal(bmnpPerf.success, true);
  assert.equal(bmnpPerf.data.scope, 'OWN_TEAM');
  assert.equal(bmnpPerf.data.teamCode, 'BMNP');
  assert.equal(bmnpPerf.data.items.length, 1);
  assert.equal(bmnpPerf.data.items[0].teamCode, 'BMNP');

  // Admin ditolak mengakses getTeamPerformanceLogs (khusus 6 role Verifikator)
  const adminPerf = callApi(ctx, 'getTeamPerformanceLogs', {}, 'tok-admin');
  assert.equal(adminPerf.success, false);
  assert.equal(errCode(adminPerf), 'RBAC_FORBIDDEN');

  // Verifikasi RBAC getVerificationQueue: Admin boleh, Verifikator ditolak
  const vQueue = ctx.authorizeApiRequest(
    { userId: 'USR-004', username: 'bmnp.verif1', roleCode: 'VERIFIKATOR_BMNP', teamCode: 'BMNP', status: 'AKTIF' },
    { action: 'getVerificationQueue', requiresAuth: true },
    { action: 'getVerificationQueue', payload: {} }
  );
  assert.equal(vQueue.allowed, false);
  assert.equal(vQueue.code, 'RBAC_FORBIDDEN');

  // Audit file baru Page_Monitoring & Script_Monitoring: zero hex, zero innerHTML, valid CSS tokens
  const monPage = readRel('src/frontend/pages/Page_Monitoring.html');
  const monScript = readRel('src/frontend/scripts/Script_Monitoring.html');
  assert.equal(/\.innerHTML\s*=/.test(stripJsComments(monScript)), false);
  assert.equal(/#[0-9a-f]{3,8}\b/i.test(stripJsComments(monPage)), false);
  assert.equal(/#[0-9a-f]{3,8}\b/i.test(stripJsComments(monScript)), false);

  // Cek tombol Notifikasi popover di Navbar & disembunyikan di Sidebar
  const sidebar = readRel('src/frontend/components/Component_Sidebar.html');
  const navbar = readRel('src/frontend/components/Component_Navbar.html');
  const tableComp = readRel('src/frontend/components/Component_Table.html');
  const appScript = readRel('src/frontend/scripts/Script_App.html');
  assert.ok(/notifications:\s*true/.test(sidebar), 'Menu Notifikasi wajib disembunyikan dari sidebar');
  assert.ok(navbar.includes('id="navbar-notif-popover"'), 'Popover card notifikasi wajib ada di Navbar');
  assert.ok(tableComp.includes('verif-cell-edit-icon'), 'Ikon pensil wajib ada di sel kerja tim');
  assert.ok(tableComp.includes('visibleTeamCodes'), 'Component_Table wajib mendukung visibleTeamCodes');
  assert.ok(appScript.includes('toggleWorkspaceFullscreen'), 'Mode Fullscreen Workspace wajib ada di Script_App');
  assert.ok(appScript.includes('app-shell--workspace-fullscreen'), 'Toggle kelas fullscreen wajib terpasang');
});

test('Audit Fix Regression: sticky columns, single fullscreen focus workspace, Monitoring without redundant table, & bell icon', () => {
  const stylesTable = readRel('src/frontend/styles/Styles_Table.html');
  const stylesLayout = readRel('src/frontend/styles/Styles_Layout.html');
  const stylesComp = readRel('src/frontend/styles/Styles_Components.html');
  const stylesResp = readRel('src/frontend/styles/Styles_Responsive.html');
  const tableComp = readRel('src/frontend/components/Component_Table.html');
  const navbar = readRel('src/frontend/components/Component_Navbar.html');
  const monPage = readRel('src/frontend/pages/Page_Monitoring.html');
  const monScript = readRel('src/frontend/scripts/Script_Monitoring.html');
  const appScript = readRel('src/frontend/scripts/Script_App.html');
  const formComp = readRel('src/frontend/components/Component_Form.html');

  // 1. Sticky columns: .ui-table th, .ui-table td tidak boleh memaksa position: relative
  const baseCellMatch = stylesTable.match(/\.ui-table th,\s*\.ui-table td\s*\{([\s\S]*?)\}/);
  assert.ok(baseCellMatch, 'Aturan dasar .ui-table th, .ui-table td wajib ada');
  assert.ok(!/position\s*:\s*relative/i.test(baseCellMatch[1]), 'position: relative pada td merusak position: sticky');
  assert.ok(stylesTable.includes('.ui-table td.ui-table__col--sticky-no'), 'Selector td sticky-no wajib terkualifikasi');
  assert.ok(stylesTable.includes('.ui-table td.ui-table__col--sticky-nip'), 'Selector td sticky-nip wajib terkualifikasi');
  assert.ok(stylesTable.includes('.ui-table td.ui-table__col--sticky-nama'), 'Selector td sticky-nama wajib terkualifikasi');
  assert.ok(stylesTable.includes('.ui-table.ui-table--public-no-nip td.ui-table__col--sticky-nama'), 'Offset public-no-nip wajib terkualifikasi');
  assert.ok(stylesTable.includes('.ui-table tbody tr:hover td.ui-table__col--sticky-nama'), 'Hover sticky cell wajib opaque');
  assert.ok(stylesResp.includes('.ui-table td.ui-table__col--sticky-nama'), 'Media query mobile unfreeze wajib terkualifikasi');

  // 2. Tooltip right-edge anti-clip
  assert.ok(stylesComp.includes('[data-tooltip][data-tooltip-align="right"]:hover::after'), 'CSS tooltip-align right wajib ada');
  assert.ok(formComp.includes("cfg.tooltipAlign === 'right'"), 'MukesraIcons.createIconButton wajib mendukung tooltipAlign');

  // 3. Fullscreen fokus workspace & bebas tombol ganda
  assert.ok(stylesLayout.includes('#app-shell.app-shell--workspace-fullscreen #dashboard-kpi-grid'), 'Fullscreen wajib menyembunyikan KPI grid');
  assert.ok(stylesLayout.includes('#app-shell.app-shell--workspace-fullscreen #dashboard-visual-shell'), 'Fullscreen wajib menyembunyikan grafik');
  assert.ok(tableComp.includes('showFullscreenBtn: Boolean(opts.showFullscreenBtn)'), 'Fullscreen di Component_Table wajib opt-in agar tidak ganda');
  assert.ok(tableComp.includes('state.showFullscreenBtn && global.MukesraApp'), 'Tombol fullscreen Component_Table wajib digate opts.showFullscreenBtn');
  assert.ok(appScript.includes("querySelectorAll('[data-fullscreen-toggle=\"true\"]')"), 'Script_App wajib menyinkronkan semua tombol fullscreen');

  // 4. Tabel Kerja Khusus Tim (redundan) telah dihapus dari Pusat Monitoring Kinerja
  assert.ok(!monPage.includes('monitoring-work-card'), 'Page_Monitoring tidak boleh lagi memuat monitoring-work-card');
  assert.ok(!monPage.includes('monitoring-team-table-mount'), 'Page_Monitoring tidak boleh lagi memuat monitoring-team-table-mount');
  assert.ok(monPage.includes('id="monitoring-summary-grid"'), 'Page_Monitoring wajib tetap memuat 3 kartu ringkasan');
  assert.ok(monPage.includes('id="monitoring-log-card"'), 'Page_Monitoring wajib tetap memuat Riwayat Log Kinerja Tim');
  assert.ok(!monScript.includes('loadTeamWorkRows'), 'Script_Monitoring tidak boleh lagi memuat loadTeamWorkRows');
  assert.ok(!monScript.includes('switchWorkTab'), 'Script_Monitoring tidak boleh lagi memuat switchWorkTab');
  assert.ok(!monScript.includes('buildTeamWorkTable_'), 'Script_Monitoring tidak boleh lagi memuat buildTeamWorkTable_');

  // 5. Navbar notification bell icon & badge overlay
  assert.ok(navbar.includes('navbar-notif-bell'), 'Tombol Notifikasi Navbar wajib memakai ikon lonceng SVG');
  assert.ok(navbar.includes('<span class="sr-only">Notifikasi</span>'), 'Teks Notifikasi wajib sr-only untuk aksesibilitas');
  assert.ok(stylesLayout.includes('.navbar-notif-badge[hidden]'), 'Badge notif hidden rule wajib mencegah display inline-flex override');
  assert.ok(!/\.innerHTML\s*=/.test(stripJsComments(monScript)), 'Script_Monitoring dilarang memakai .innerHTML =');
  assert.ok(!/#[0-9a-f]{3,8}\b/i.test(stripJsComments(stylesTable)), 'Styles_Table dilarang mengandung hex literal');
  assert.ok(!/#[0-9a-f]{3,8}\b/i.test(stripJsComments(stylesLayout)), 'Styles_Layout dilarang mengandung hex literal');
  assert.ok(!/#[0-9a-f]{3,8}\b/i.test(stripJsComments(stylesComp)), 'Styles_Components dilarang mengandung hex literal');
});
