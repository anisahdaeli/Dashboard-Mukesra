'use strict';

/**
 * Unit & integration test runtime JS mock lokal untuk Modul 3.5 (RBAC_Guard.gs):
 *   - 6 pemeriksaan berurutan (sesi, aktif, izin role/action, periode, record FINAL, kolom/tim)
 *   - Skenario matriks TC-RBAC-01 & TC-RBAC-02
 *   - Integrasi seluruh 18 file *.gs backend (Fase 1 + Fase 2 + Fase 3)
 *
 * Zero-dependency. Jalankan: node --test tests/unit/Test_RBAC_Guard.mock.test.js
 */

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = path.resolve(__dirname, '..', '..');
const PW = 'DummyGuardTest!2026';

const GS = {
  'Code.gs': ['core', 'Code.gs'],
  'App_Response.gs': ['core', 'App_Response.gs'],
  'App_Router.gs': ['core', 'App_Router.gs'],
  'App_Constants.gs': ['core', 'App_Constants.gs'],
  'App_Config.gs': ['core', 'App_Config.gs'],
  'App_Validator.gs': ['core', 'App_Validator.gs'],
  'DB_Config.gs': ['database', 'DB_Config.gs'],
  'DB_Schema.gs': ['database', 'DB_Schema.gs'],
  'DB_Initializer.gs': ['database', 'DB_Initializer.gs'],
  'DB_Repository.gs': ['database', 'DB_Repository.gs'],
  'DB_Lock.gs': ['database', 'DB_Lock.gs'],
  'DB_Migration.gs': ['database', 'DB_Migration.gs'],
  'Auth_Identity.gs': ['auth', 'Auth_Identity.gs'],
  'Auth_Session.gs': ['auth', 'Auth_Session.gs'],
  'Auth_Service.gs': ['auth', 'Auth_Service.gs'],
  'RBAC_Permissions.gs': ['authorization', 'RBAC_Permissions.gs'],
  'RBAC_Service.gs': ['authorization', 'RBAC_Service.gs'],
  'RBAC_Guard.gs': ['authorization', 'RBAC_Guard.gs']
};

const SOURCES = Object.fromEntries(
  Object.entries(GS).map(([name, parts]) => [name, fs.readFileSync(path.join(ROOT_DIR, 'src', 'backend', ...parts), 'utf8')])
);

const toHost = (v) => JSON.parse(JSON.stringify(v));
const errCode = (res) => (res.errors && res.errors[0] ? res.errors[0].code : null);

function formatWib(date, pattern) {
  const d = new Date(date.getTime() + 7 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  if (pattern === 'yyyyMMdd') return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}`;
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}+07:00`;
}

function createSheet() {
  const grid = [];
  return {
    setFrozenRows() {},
    getMaxRows() { return Math.max(grid.length, 20); },
    getLastRow() { return grid.length; },
    getLastColumn() { return grid.reduce((m, r) => Math.max(m, r.length), 0); },
    getRange(row, col, nr = 1, nc = 1) {
      return {
        getValues() {
          return Array.from({ length: nr }, (_, r) => Array.from({ length: nc }, (_, c) => {
            const v = grid[row - 1 + r] && grid[row - 1 + r][col - 1 + c];
            return v === undefined ? '' : v;
          }));
        },
        setValues(values) {
          values.forEach((line, r) => line.forEach((v, c) => {
            while (grid.length <= row - 1 + r) grid.push([]);
            while (grid[row - 1 + r].length <= col - 1 + c) grid[row - 1 + r].push('');
            grid[row - 1 + r][col - 1 + c] = v;
          }));
          return this;
        },
        setNumberFormat() { return this; }
      };
    }
  };
}

function createGuardContext() {
  const clock = { now: Date.now() };
  const props = {
    APP_ENV: 'DEV',
    DB_SPREADSHEET_ID: '1DummyGuardSheetIdSecret',
    DRIVE_ROOT_FOLDER_ID: '1DummyGuardDriveIdSecret',
    DEV_DUMMY_SEED_PASSWORD: PW
  };
  const sheets = {};
  const spreadsheet = {
    getSheetByName: (n) => (Object.prototype.hasOwnProperty.call(sheets, n) ? sheets[n] : null),
    insertSheet(n) { sheets[n] = createSheet(); return sheets[n]; }
  };
  const cacheStore = new Map();
  const cache = {
    get: (k) => (cacheStore.has(k) ? cacheStore.get(k) : null),
    put: (k, v) => { cacheStore.set(k, String(v)); },
    remove: (k) => { cacheStore.delete(k); }
  };
  const sandbox = {
    console: { log() {}, error() {}, warn() {} },
    Date, Math, JSON, Object, Array, String, Number, Boolean, RegExp, Error, isFinite,
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      getUuid: () => crypto.randomUUID(),
      formatDate: (d, tz, pattern) => formatWib(d, pattern),
      computeDigest: (alg, input) => Array.from(crypto.createHash('sha256').update(String(input), 'utf8').digest())
        .map((b) => (b > 127 ? b - 256 : b))
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (Object.prototype.hasOwnProperty.call(props, k) ? props[k] : null),
        setProperty: (k, v) => { props[k] = String(v); },
        setProperties: (e) => { for (const [k, v] of Object.entries(e)) props[k] = String(v); }
      })
    },
    SpreadsheetApp: { openById: () => spreadsheet },
    CacheService: { getScriptCache: () => cache },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) }
  };
  const ctx = vm.createContext(sandbox);
  for (const name of Object.keys(GS)) vm.runInContext(SOURCES[name], ctx, { filename: name });
  ctx.getGuardNowMs_ = () => clock.now;
  ctx.initializeDatabase({ seedReferences: true, seedDummyUsers: true, dummyPassword: PW });
  ctx.ensureRolePermissionsSeeded();

  // Seed 2 periode (AKTIF & DITUTUP), 2 record Pensiun (AKTIF & FINAL), dan 2 record verifikasi
  ctx.dbInsertRow('PERIODS', { period_id: 'PRD-2027-01', year: 2027, month: 1, quarter: 'Q1', semester: 'S1', label: 'Januari 2027', period_status: 'AKTIF', created_at: '2026-12-25T08:00:00+07:00', created_by: 'TEST', updated_at: '2026-12-25T08:00:00+07:00', updated_by: 'TEST', version: 1 });
  ctx.dbInsertRow('PERIODS', { period_id: 'PRD-2026-12', year: 2026, month: 12, quarter: 'Q4', semester: 'S2', label: 'Desember 2026', period_status: 'DITUTUP', created_at: '2026-12-25T08:00:00+07:00', created_by: 'TEST', updated_at: '2026-12-25T08:00:00+07:00', updated_by: 'TEST', version: 1 });
  ctx.dbInsertRow('MASTER_PENSIUN', { record_id: 'PSN-202701-0001', nip: '197001011995031001', nama: 'Pegawai Dummy A', jenis_pemberhentian: 'BUP', tmt_pensiun: '2027-01-01', period_id: 'PRD-2027-01', process_type: 'PENSIUN', record_status: 'AKTIF', data_source: 'MANUAL', created_at: '2026-12-25T08:00:00+07:00', created_by: 'TEST', updated_at: '2026-12-25T08:00:00+07:00', updated_by: 'TEST', version: 1 });
  ctx.dbInsertRow('MASTER_PENSIUN', { record_id: 'PSN-202701-0002', nip: '197001021995031002', nama: 'Pegawai Dummy Final', jenis_pemberhentian: 'BUP', tmt_pensiun: '2027-01-01', period_id: 'PRD-2027-01', process_type: 'PENSIUN', record_status: 'FINAL', data_source: 'MANUAL', created_at: '2026-12-25T08:00:00+07:00', created_by: 'TEST', updated_at: '2026-12-25T08:00:00+07:00', updated_by: 'TEST', version: 2 });
  ctx.dbInsertRow('MASTER_PENSIUN', { record_id: 'PSN-202612-0001', nip: '196912011995031003', nama: 'Pegawai Arsip Des', jenis_pemberhentian: 'BUP', tmt_pensiun: '2026-12-01', period_id: 'PRD-2026-12', process_type: 'PENSIUN', record_status: 'AKTIF', data_source: 'MANUAL', created_at: '2026-12-25T08:00:00+07:00', created_by: 'TEST', updated_at: '2026-12-25T08:00:00+07:00', updated_by: 'TEST', version: 1 });
  ctx.dbInsertRow('VERIFICATION_RECORDS', { verification_id: 'VER-PSN-202701-0001-BMNP', record_id: 'PSN-202701-0001', period_id: 'PRD-2027-01', process_type: 'PENSIUN', nip: '197001011995031001', team_code: 'BMNP', document_type_code: 'DOC_BMN', updated_at: '2026-12-25T08:00:00+07:00', updated_by: 'TEST', version: 1 });
  ctx.dbInsertRow('VERIFICATION_RECORDS', { verification_id: 'VER-PSN-202701-0001-BPK', record_id: 'PSN-202701-0001', period_id: 'PRD-2027-01', process_type: 'PENSIUN', nip: '197001011995031001', team_code: 'BPK', document_type_code: 'DOC_TGR', updated_at: '2026-12-25T08:00:00+07:00', updated_by: 'TEST', version: 1 });
  ctx.dbInsertRow('VERIFICATION_RECORDS', { verification_id: 'VER-PSN-202701-0002-BMNP', record_id: 'PSN-202701-0002', period_id: 'PRD-2027-01', process_type: 'PENSIUN', nip: '197001021995031002', team_code: 'BMNP', document_type_code: 'DOC_BMN', updated_at: '2026-12-25T08:00:00+07:00', updated_by: 'TEST', version: 1 });

  // Daftarkan route simulasi kontrak API (Modul 5–10) untuk membuktikan gateway + RBAC_Guard end-to-end
  const okHandler = () => ({ ok: true });
  for (const action of [
    'getPensiunList', 'createMutasi', 'updatePensiun', 'submitVerification',
    'finalizeRecord', 'requestReopenRecord', 'reopenRecord', 'reopenPeriod',
    'exportFilteredData', 'importPreview', 'uploadDocument', 'searchPegawaiByNip', 'getAuditLogs'
  ]) {
    ctx.registerApiRoute(action, { requiresAuth: true, override: true, handler: okHandler });
  }

  const call = (action, payload, token, periodId) => toHost(ctx.dispatchApiRequest({
    action,
    payload: payload || {},
    sessionToken: token === undefined ? null : token,
    periodId: periodId || null
  }));
  const login = (username) => call('loginUser', { username, password: PW });
  return { ctx, clock, call, login };
}

describe('Modul 3.5 — RBAC_Guard.gs (6-Layer Backend Enforcement)', () => {
  describe('Grup A: Sesi, Status Akun, Role, & Route Fail-Closed', () => {
    it('A1: menolak sesi kosong/expired, user nonaktif, role tak dikenal, dan route tanpa permissionAction', () => {
      const { ctx, clock } = createGuardContext();
      const route = { action: 'submitVerification' };

      assert.equal(ctx.authorizeApiRequest(null, route, { payload: {} }).code, 'AUTH_UNAUTHENTICATED');
      assert.equal(ctx.authorizeApiRequest({ userId: 'USR-001', roleCode: 'SUPER_ADMIN', expiresAtMs: clock.now - 10 }, route, { payload: {} }).code, 'AUTH_SESSION_EXPIRED');
      assert.equal(ctx.authorizeApiRequest({ userId: 'USR-009', roleCode: 'VERIFIKATOR_BMNP', status: 'NONAKTIF' }, route, { payload: {} }).code, 'AUTH_USER_INACTIVE');
      assert.equal(ctx.authorizeApiRequest({ userId: 'USR-X', roleCode: 'ROLE_PALSU', status: 'AKTIF' }, route, { payload: {} }).code, 'RBAC_FORBIDDEN');

      // Route menetapkan resource tanpa permissionAction -> fail-closed INTERNAL_ERROR
      const badRoute = ctx.authorizeApiRequest({ userId: 'USR-001', roleCode: 'SUPER_ADMIN', status: 'AKTIF' }, { action: 'custom.bad', resource: 'MASTER_PENSIUN' }, { payload: {} });
      assert.equal(badRoute.allowed, false);
      assert.equal(badRoute.code, 'INTERNAL_ERROR');
    });

    it('A2: seluruh 12 route eksisting (Auth + RBAC + User Mgmt) tetap berjalan normal dengan RBAC_Guard', () => {
      const { call, login } = createGuardContext();
      const superTok = login('superadmin.dev').data.sessionToken;
      const adminTok = login('admin.data1').data.sessionToken;
      const bmnpTok = login('bmnp.verif1').data.sessionToken;

      assert.equal(call('getSessionContext', {}, bmnpTok).success, true);
      assert.equal(call('checkAccess', { resource: 'REPORTS', action: 'EXPORT' }, bmnpTok).data.allowed, true);
      assert.equal(call('getRolePermissions', {}, superTok).success, true);
      assert.equal(errCode(call('getRolePermissions', {}, adminTok)), 'RBAC_FORBIDDEN');
      assert.equal(call('getUserList', {}, adminTok).success, true);
      assert.equal(errCode(call('getUserList', {}, bmnpTok)), 'RBAC_FORBIDDEN');
      assert.equal(call('system.routes', {}, adminTok).success, true);
      assert.equal(call('logoutUser', {}, bmnpTok).success, true);
    });
  });

  describe('Grup B: Pembatasan Tim & Kolom (TC-RBAC-01 & TC-RBAC-02)', () => {
    it('B1: VERIFIKATOR_BMNP boleh edit sel BMNP sendiri, ditolak RBAC_COLUMN_FORBIDDEN pada BPK/verificationId BPK/bpk_*/kolom master', () => {
      const { call, login } = createGuardContext();
      const bmnpTok = login('bmnp.verif1').data.sessionToken;

      // Edit tim sendiri -> diizinkan
      const ownOk = call('submitVerification', {
        recordId: 'PSN-202701-0001',
        teamCode: 'BMNP',
        isChecked: true,
        fulfillmentMethod: 'LINK',
        documentUrl: 'https://example.test/doc'
      }, bmnpTok);
      assert.equal(ownOk.success, true);

      // Edit tim BPK -> RBAC_COLUMN_FORBIDDEN (TC-RBAC-01)
      assert.equal(errCode(call('submitVerification', {
        recordId: 'PSN-202701-0001',
        teamCode: 'BPK',
        isChecked: true
      }, bmnpTok)), 'RBAC_COLUMN_FORBIDDEN');

      // Bypass lewat verificationId milik BPK -> RBAC_COLUMN_FORBIDDEN
      assert.equal(errCode(call('submitVerification', {
        verificationId: 'VER-PSN-202701-0001-BPK',
        isChecked: true
      }, bmnpTok)), 'RBAC_COLUMN_FORBIDDEN');

      // Prefiks kolom tim lain -> RBAC_COLUMN_FORBIDDEN
      assert.equal(errCode(call('submitVerification', {
        recordId: 'PSN-202701-0001',
        teamCode: 'BMNP',
        bpk_is_checked: true
      }, bmnpTok)), 'RBAC_COLUMN_FORBIDDEN');

      // Kolom master / admin oleh verifikator -> RBAC_COLUMN_FORBIDDEN
      assert.equal(errCode(call('submitVerification', {
        recordId: 'PSN-202701-0001',
        teamCode: 'BMNP',
        nama: 'Ubah Nama',
        isChecked: false
      }, bmnpTok)), 'RBAC_COLUMN_FORBIDDEN');
      assert.equal(errCode(call('submitVerification', {
        recordId: 'PSN-202701-0001',
        teamCode: 'BMNP',
        keterangan: 'Catatan Mukesra'
      }, bmnpTok)), 'RBAC_COLUMN_FORBIDDEN');
    });

    it('B2: TC-RBAC-02 + dynamic IMPORT_MUTASI/PENSIUN & SK_DOCUMENTS/DOCUMENTS', () => {
      const { ctx, call, login } = createGuardContext();
      const bmnpTok = login('bmnp.verif1').data.sessionToken;
      const mukTok = login('mukesra.koord').data.sessionToken;
      const adminTok = login('admin.data1').data.sessionToken;

      // VERIFIKATOR: read & export boleh, aksi tulis master/finalisasi/audit/cari NIP ditolak
      assert.equal(call('getPensiunList', {}, bmnpTok, 'PRD-2026-12').success, true);
      assert.equal(call('exportFilteredData', {}, bmnpTok, 'PRD-2026-12').success, true);
      assert.equal(errCode(call('finalizeRecord', { recordId: 'PSN-202701-0001' }, bmnpTok)), 'RBAC_FORBIDDEN');
      assert.equal(errCode(call('createMutasi', { nip: '197001011995031001' }, bmnpTok)), 'RBAC_FORBIDDEN');
      assert.equal(errCode(call('searchPegawaiByNip', { nip: '197001011995031001' }, bmnpTok)), 'RBAC_FORBIDDEN');
      assert.equal(errCode(call('getAuditLogs', {}, bmnpTok)), 'RBAC_FORBIDDEN');

      // TIM_MUKESRA: dilarang Import (termasuk Mutasi) & tulis/hapus Master; ADMIN diizinkan
      assert.equal(errCode(call('importPreview', { processType: 'MUTASI' }, mukTok, 'PRD-2027-01')), 'RBAC_FORBIDDEN');
      assert.equal(errCode(call('importPreview', { processType: 'PENSIUN' }, mukTok, 'PRD-2027-01')), 'RBAC_FORBIDDEN');
      assert.equal(call('importPreview', { processType: 'MUTASI' }, adminTok, 'PRD-2027-01').success, true);
      assert.equal(call('importPreview', { processType: 'PENSIUN' }, adminTok, 'PRD-2027-01').success, true);

      // Dokumen SK Mutasi: Mukesra OK, Verifikator ditolak; Dokumen BMN: BMNP OK, Mukesra ditolak
      assert.equal(call('uploadDocument', { recordId: 'PSN-202701-0001', documentTypeCode: 'SK_MUTASI', teamCode: 'MUKESRA', filename: 'sk.pdf' }, mukTok).success, true);
      assert.equal(errCode(call('uploadDocument', { recordId: 'PSN-202701-0001', documentTypeCode: 'SK_MUTASI', teamCode: 'MUKESRA', filename: 'sk.pdf' }, bmnpTok)), 'RBAC_FORBIDDEN');
      assert.equal(call('uploadDocument', { recordId: 'PSN-202701-0001', documentTypeCode: 'DOC_BMN', teamCode: 'BMNP', filename: 'bmn.pdf' }, bmnpTok).success, true);
      assert.equal(errCode(call('uploadDocument', { recordId: 'PSN-202701-0001', documentTypeCode: 'DOC_BMN', teamCode: 'BMNP', filename: 'bmn.pdf' }, mukTok)), 'RBAC_FORBIDDEN');

      // Legacy toggle ALLOW_MUKESRA_IMPORT_PENSIUN tidak lagi mengizinkan TIM_MUKESRA import
      ctx.setEnvironmentConfig({ ALLOW_MUKESRA_IMPORT_PENSIUN: true });
      assert.equal(errCode(call('importPreview', { processType: 'PENSIUN' }, mukTok, 'PRD-2027-01')), 'RBAC_FORBIDDEN');
    });
  });

  describe('Grup C: Penguncian Periode Tertutup & Record FINAL', () => {
    it('C1: mutasi pada periode DITUTUP ditolak PERIOD_CLOSED (termasuk resolusi implisit recordId); baca/export/reopen tetap boleh', () => {
      const { call, login } = createGuardContext();
      const bmnpTok = login('bmnp.verif1').data.sessionToken;
      const adminTok = login('admin.data1').data.sessionToken;

      assert.equal(errCode(call('submitVerification', {
        recordId: 'PSN-202612-0001',
        teamCode: 'BMNP',
        isChecked: true
      }, bmnpTok)), 'PERIOD_CLOSED');

      assert.equal(errCode(call('createMutasi', { nama: 'Baru' }, adminTok, 'PRD-2026-12')), 'PERIOD_CLOSED');
      assert.equal(call('getPensiunList', {}, bmnpTok, 'PRD-2026-12').success, true);
      assert.equal(call('exportFilteredData', {}, bmnpTok, 'PRD-2026-12').success, true);
      assert.equal(call('reopenPeriod', { periodId: 'PRD-2026-12', reason: 'Koreksi resmi' }, adminTok).success, true);
    });

    it('C2: mutasi pada record FINAL ditolak RECORD_FINALIZED_LOCKED (termasuk via verificationId); requestReopen/reopen sesuai role', () => {
      const { call, login } = createGuardContext();
      const bmnpTok = login('bmnp.verif1').data.sessionToken;
      const mukTok = login('mukesra.koord').data.sessionToken;
      const adminTok = login('admin.data1').data.sessionToken;

      assert.equal(errCode(call('submitVerification', {
        verificationId: 'VER-PSN-202701-0002-BMNP',
        teamCode: 'BMNP',
        isChecked: false
      }, bmnpTok)), 'RECORD_FINALIZED_LOCKED');

      assert.equal(errCode(call('updatePensiun', {
        recordId: 'PSN-202701-0002',
        nama: 'Coba Ubah Final'
      }, adminTok)), 'RECORD_FINALIZED_LOCKED');

      assert.equal(errCode(call('updatePensiun', {
        recordId: 'PSN-202701-0002',
        nama: 'Mukesra Ditolak'
      }, mukTok)), 'RBAC_FORBIDDEN');

      // TIM_MUKESRA boleh ajukan reopen, tetapi tidak boleh reopen langsung
      assert.equal(call('requestReopenRecord', { recordId: 'PSN-202701-0002', reason: 'Perlu revisi' }, mukTok).success, true);
      assert.equal(errCode(call('reopenRecord', { recordId: 'PSN-202701-0002', reason: 'Paksa buka' }, mukTok)), 'RBAC_FORBIDDEN');
      assert.equal(call('reopenRecord', { recordId: 'PSN-202701-0002', reason: 'Persetujuan admin' }, adminTok).success, true);
    });
  });

  describe('Grup D: Helper Publik & Isolasi Arsitektur', () => {
    it('D1: guardMenuAndPageAccess, getRecordEditPermissionsMetadata, assertMutablePeriodAndRecord, & assertAuthorizedRequest', () => {
      const { ctx } = createGuardContext();
      const bmnpSession = { userId: 'USR-007', username: 'bmnp.verif1', roleCode: 'VERIFIKATOR_BMNP', teamCode: 'BMNP', status: 'AKTIF' };
      const mukSession = { userId: 'USR-004', username: 'mukesra.koord', roleCode: 'TIM_MUKESRA', teamCode: '', status: 'AKTIF' };

      assert.equal(ctx.guardMenuAndPageAccess(bmnpSession, 'pensiun').allowed, true);
      assert.equal(ctx.guardMenuAndPageAccess(bmnpSession, 'settings-users').code, 'RBAC_FORBIDDEN');
      assert.equal(ctx.guardMenuAndPageAccess(null, 'dashboard').code, 'AUTH_UNAUTHENTICATED');

      const metaOpen = toHost(ctx.getRecordEditPermissionsMetadata(bmnpSession, { periodStatus: 'AKTIF', recordStatus: 'AKTIF' }));
      assert.equal(metaOpen.canEditMaster, false);
      assert.equal(metaOpen.canExport, true);
      assert.deepEqual(metaOpen.editableTeams, ['BMNP']);
      assert.equal(metaOpen.isRecordFinalized, false);

      const metaFinal = toHost(ctx.getRecordEditPermissionsMetadata(mukSession, { periodStatus: 'AKTIF', recordStatus: 'FINAL' }));
      assert.equal(metaFinal.canEditMaster, false);
      assert.equal(metaFinal.canRequestReopen, true);
      assert.equal(metaFinal.canReopen, false);
      assert.equal(metaFinal.lockReason, 'RECORD_FINALIZED_LOCKED');

      const metaClosed = toHost(ctx.getRecordEditPermissionsMetadata(bmnpSession, { periodStatus: 'DITUTUP', recordStatus: 'AKTIF' }));
      assert.deepEqual(metaClosed.editableTeams, []);
      assert.equal(metaClosed.lockReason, 'PERIOD_CLOSED');

      assert.throws(() => ctx.assertMutablePeriodAndRecord(bmnpSession, { periodId: 'PRD-2026-12' }), (e) => e.code === 'PERIOD_CLOSED');
      assert.throws(() => ctx.assertMutablePeriodAndRecord(mukSession, { recordId: 'PSN-202701-0002' }), (e) => e.code === 'RECORD_FINALIZED_LOCKED');
      assert.throws(() => ctx.assertAuthorizedRequest(bmnpSession, { action: 'finalizeRecord' }, { payload: {} }), (e) => e.code === 'RBAC_FORBIDDEN');
    });

    it('D2: RBAC_Guard.gs bebas referensi langsung Sheets/Drive/Cache/Lock', () => {
      const clean = SOURCES['RBAC_Guard.gs'].replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      for (const token of ['SpreadsheetApp', 'DriveApp', 'CacheService', 'LockService']) {
        assert.equal(clean.includes(token), false, token);
      }
    });
  });
});
