'use strict';

/**
 * Unit & integration test runtime JS mock lokal untuk Modul 3.3 (Role-Based Access Control):
 *   - src/backend/authorization/RBAC_Permissions.gs
 *   - src/backend/authorization/RBAC_Service.gs
 *   - Integrasi seluruh 17 file *.gs backend (Fase 1 + Fase 2 + Modul 3.1–3.3)
 *
 * Zero-dependency. Jalankan: node --test tests/unit/Test_RBAC.mock.test.js
 */

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = path.resolve(__dirname, '..', '..');
const PW = 'DummyRbacTest!2026';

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
  'RBAC_Service.gs': ['authorization', 'RBAC_Service.gs']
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

function createSpySheet() {
  const grid = [];
  const spy = { getValuesCalls: 0, setValuesCalls: 0 };
  return {
    _grid: grid,
    _spy: spy,
    setFrozenRows() {},
    getMaxRows() { return Math.max(grid.length, 20); },
    getLastRow() { return grid.length; },
    getLastColumn() { return grid.reduce((m, r) => Math.max(m, r.length), 0); },
    getRange(row, col, nr = 1, nc = 1) {
      return {
        getValues() {
          spy.getValuesCalls += 1;
          return Array.from({ length: nr }, (_, r) => Array.from({ length: nc }, (_, c) => {
            const v = grid[row - 1 + r] && grid[row - 1 + r][col - 1 + c];
            return v === undefined ? '' : v;
          }));
        },
        setValues(values) {
          spy.setValuesCalls += 1;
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

function createRbacContext(options = {}) {
  const props = {
    APP_ENV: 'DEV',
    DB_SPREADSHEET_ID: '1DummyRbacSheetIdSecret',
    DRIVE_ROOT_FOLDER_ID: '1DummyRbacDriveIdSecret',
    DEV_DUMMY_SEED_PASSWORD: PW,
    ...(options.properties || {})
  };
  const sheets = {};
  const spreadsheet = {
    _sheets: sheets,
    getSheetByName: (n) => (Object.prototype.hasOwnProperty.call(sheets, n) ? sheets[n] : null),
    insertSheet(n) { sheets[n] = createSpySheet(); return sheets[n]; }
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
  ctx.initializeDatabase({ seedReferences: true, seedDummyUsers: true, dummyPassword: PW });
  if (options.seedPermissions !== false) {
    ctx.ensureRolePermissionsSeeded();
  }
  const call = (action, payload, token) => toHost(ctx.dispatchApiRequest({
    action, payload: payload || {}, sessionToken: token === undefined ? null : token
  }));
  const login = (username) => call('loginUser', { username, password: PW });
  return { ctx, spreadsheet, cacheStore, call, login };
}

describe('Modul 3.3 — RBAC_Permissions.gs & RBAC_Service.gs (17 File Backend)', () => {
  describe('Grup A: Matriks Kanonik & Katalog Menu', () => {
    it('A1: tepat 9 role, 369 baris kanonik (9x41), scope valid, JSON valid, ukuran < 95 KB (aman CacheService)', () => {
      const { ctx } = createRbacContext({ seedPermissions: false });
      const roles = toHost(ctx.getOrderedRbacRoleCodes());
      assert.equal(roles.length, 9);
      assert.equal(ctx.isValidRbacRole('super_admin'), true);
      assert.equal(ctx.isValidRbacRole('ROLE_PALSU'), false);
      assert.equal(ctx.getTeamCodeForRole('VERIFIKATOR_GAJI'), 'BAGIAN_GAJI');
      assert.equal(ctx.isVerifierRole('VERIFIKATOR_BMNP'), true);
      assert.equal(ctx.isVerifierRole('TIM_MUKESRA'), false);

      const data = toHost(ctx.getCanonicalRolePermissionsData());
      assert.equal(data.length, 369);
      const ids = new Set();
      const tuples = new Set();
      const validScopes = new Set(['ALL', 'OWN_TEAM', 'READ_ONLY', 'NONE']);
      for (const row of data) {
        assert.match(row.permission_id, /^PRM-\d{4}$/);
        assert.equal(ids.has(row.permission_id), false);
        ids.add(row.permission_id);
        const key = `${row.role_code}::${row.resource}::${row.action}`;
        assert.equal(tuples.has(key), false);
        tuples.add(key);
        assert.ok(validScopes.has(row.scope));
        assert.ok(Array.isArray(JSON.parse(row.allowed_fields_json)));
      }
      const bytes = Buffer.byteLength(JSON.stringify(data), 'utf8');
      assert.ok(bytes < 95000, `ROLE_PERMISSIONS serialized size ${bytes} exceeds 95000 bytes`);
      assert.deepEqual(toHost(ctx.parseAllowedFieldsJson('["a","b"]')), ['a', 'b']);
      assert.deepEqual(toHost(ctx.parseAllowedFieldsJson('{bad')), []);
    });

    it('A2: katalog 15 menu valid (page sesuai regex Code.gs, tanpa Referensi Status) & KP bertanda OPEN-02', () => {
      const { ctx } = createRbacContext({ seedPermissions: false });
      const menus = toHost(ctx.getRbacMenuCatalog());
      assert.equal(menus.length, 15);
      const seen = new Set();
      for (const m of menus) {
        assert.match(m.page, /^[a-z0-9_-]+$/);
        assert.equal(seen.has(m.menuId), false);
        seen.add(m.menuId);
      }
      const kp = menus.find((m) => m.menuId === 'kp');
      const kpIn = menus.find((m) => m.menuId === 'kp-input');
      assert.equal(kp.isProvisional, true);
      assert.equal(kp.openDecision, 'OPEN-02');
      assert.equal(kpIn.isProvisional, true);
      assert.equal(kpIn.openDecision, 'OPEN-02');
    });
  });

  describe('Grup B: Seeding, Otoritas Sheet, & Caching', () => {
    it('B1: fallback aktif sebelum seeding; ensureRolePermissionsSeeded 1x batch insert & idempoten', () => {
      const { ctx, spreadsheet } = createRbacContext({ seedPermissions: false });
      const pre = toHost(ctx.getRolePermissionsMatrix());
      assert.equal(pre.source, 'CANONICAL_FALLBACK');
      assert.equal(pre.total, 369);

      const permSheet = spreadsheet._sheets.ROLE_PERMISSIONS;
      const writesBefore = permSheet._spy.setValuesCalls;
      const seed1 = toHost(ctx.ensureRolePermissionsSeeded());
      assert.equal(seed1.inserted, 369);
      assert.equal(seed1.skipped, 0);
      assert.equal(permSheet._spy.setValuesCalls - writesBefore, 1);

      const seed2 = toHost(ctx.ensureRolePermissionsSeeded());
      assert.equal(seed2.inserted, 0);
      assert.equal(seed2.skipped, 369);

      const post = toHost(ctx.getRolePermissionsMatrix());
      assert.equal(post.source, 'SHEET');
      assert.equal(post.total, 369);
    });

    it('B2: CacheService mencegah baca ulang sheet; perubahan baris sheet otoritatif pasca-invalidasi; role nonaktif ditolak', () => {
      const { ctx, spreadsheet } = createRbacContext();
      const permSheet = spreadsheet._sheets.ROLE_PERMISSIONS;

      // Muat pertama mengisi cache eksekusi & CacheService
      ctx.getRolePermissionsMatrix({ forceRefresh: true });
      const readsAfterLoad = permSheet._spy.getValuesCalls;

      // Reset memo eksekusi saja (simulasi request baru dengan CacheService hangat)
      ctx.RBAC_EXEC_CACHE_.rows = null;
      ctx.RBAC_EXEC_CACHE_.index = null;
      const cached = toHost(ctx.getRolePermissionsMatrix());
      assert.equal(cached.source, 'SHEET');
      assert.equal(permSheet._spy.getValuesCalls, readsAfterLoad);

      // Ubah 1 baris izin ADMIN di sheet (REPORTS:EXPORT -> false) lalu invalidate cache
      const target = toHost(ctx.dbFindOne('ROLE_PERMISSIONS', {
        role_code: 'ADMIN',
        resource: 'REPORTS',
        action: 'EXPORT'
      }));
      assert.ok(target);
      ctx.dbUpdateRow('ROLE_PERMISSIONS', target.permission_id, { is_allowed: false, scope: 'NONE' });
      ctx.invalidateRbacCache();
      assert.equal(ctx.evaluateRoleAccess('ADMIN', 'REPORTS', 'EXPORT').allowed, false);
      assert.equal(ctx.evaluateRoleAccess('ADMIN', 'REPORTS', 'EXPORT').code, 'RBAC_FORBIDDEN');

      // Nonaktifkan role VERIFIKATOR_PUSDATIN -> semua izin & menu ditolak
      ctx.dbUpdateRow('ROLES', 'VERIFIKATOR_PUSDATIN', { is_active: false });
      ctx.invalidateRbacCache();
      const denied = toHost(ctx.evaluateRoleAccess('VERIFIKATOR_PUSDATIN', 'DASHBOARD', 'VIEW'));
      assert.equal(denied.allowed, false);
      assert.equal(denied.code, 'AUTH_USER_INACTIVE');
      assert.equal(denied.reason, 'ROLE_INACTIVE');
      assert.deepEqual(toHost(ctx.getEffectivePermissionsForRole('VERIFIKATOR_PUSDATIN')), []);
      assert.deepEqual(toHost(ctx.getAllowedMenusForRole('VERIFIKATOR_PUSDATIN')), []);
    });
  });

  describe('Grup C: Kebijakan Bisnis 9 Role (OPEN-05, OPEN-06, OPEN-06-IMPORT)', () => {
    it('C1: 6 role verifikator — READ_ONLY master & export, OWN_TEAM verify/upload, lintas tim RBAC_COLUMN_FORBIDDEN', () => {
      const { ctx } = createRbacContext();
      const verifiers = [
        ['VERIFIKATOR_BMNP', 'BMNP', 'BPK'],
        ['VERIFIKATOR_INSPEKTORAT', 'INSPEKTORAT', 'BMNP'],
        ['VERIFIKATOR_BPK', 'BPK', 'PUSDATIN'],
        ['VERIFIKATOR_PUSDATIN', 'PUSDATIN', 'BKPUK'],
        ['VERIFIKATOR_BKPUK', 'BKPUK', 'BAGIAN_GAJI'],
        ['VERIFIKATOR_GAJI', 'BAGIAN_GAJI', 'BMNP']
      ];

      for (const [role, ownTeam, otherTeam] of verifiers) {
        assert.equal(ctx.evaluateRoleAccess(role, 'MASTER_PENSIUN', 'VIEW').scope, 'READ_ONLY');
        assert.equal(ctx.evaluateRoleAccess(role, 'REPORTS', 'EXPORT').scope, 'READ_ONLY');
        assert.equal(ctx.evaluateRoleAccess(role, 'MASTER_MUTASI', 'CREATE').allowed, false);
        assert.equal(ctx.evaluateRoleAccess(role, 'VERIFICATION', 'FINALIZE').allowed, false);
        assert.equal(ctx.evaluateRoleAccess(role, 'VERIFICATION', 'REOPEN').allowed, false);
        assert.equal(ctx.evaluateRoleAccess(role, 'IMPORT_MUTASI', 'IMPORT').allowed, false);
        assert.equal(ctx.evaluateRoleAccess(role, 'USERS', 'MANAGE').allowed, false);
        assert.equal(ctx.evaluateRoleAccess(role, 'AUDIT_LOG', 'VIEW').allowed, false);

        const own = toHost(ctx.evaluateRoleAccess(role, 'VERIFICATION', 'VERIFY', { targetTeamCode: ownTeam }));
        assert.equal(own.allowed, true);
        assert.equal(own.scope, 'OWN_TEAM');
        assert.ok(own.allowedFields.includes('is_checked'));

        const cross = toHost(ctx.evaluateRoleAccess(role, 'VERIFICATION', 'VERIFY', { targetTeamCode: otherTeam }));
        assert.equal(cross.allowed, false);
        assert.equal(cross.code, 'RBAC_COLUMN_FORBIDDEN');
        assert.equal(cross.reason, 'CROSS_TEAM_FORBIDDEN');

        const uploadCross = toHost(ctx.evaluateRoleAccess(role, 'DOCUMENTS', 'UPLOAD', { targetTeamCode: otherTeam }));
        assert.equal(uploadCross.allowed, false);
        assert.equal(uploadCross.code, 'RBAC_COLUMN_FORBIDDEN');

        assert.equal(ctx.getAllowedMenusForRole(role).length, 8);
      }
    });

    it('C2: TIM_MUKESRA, ADMIN, SUPER_ADMIN, toggle OPEN-06-IMPORT, & proteksi target SUPER_ADMIN', () => {
      const { ctx } = createRbacContext();

      // TIM_MUKESRA: read-only pada Master Data, ditolak pada Import (termasuk Mutasi) & tulis/hapus Master
      assert.equal(ctx.evaluateRoleAccess('TIM_MUKESRA', 'IMPORT_MUTASI', 'IMPORT').allowed, false);
      assert.equal(ctx.evaluateRoleAccess('TIM_MUKESRA', 'IMPORT_PENSIUN', 'IMPORT').allowed, false);
      assert.equal(ctx.evaluateRoleAccess('TIM_MUKESRA', 'MASTER_PEGAWAI', 'CREATE').allowed, false);
      assert.equal(ctx.evaluateRoleAccess('TIM_MUKESRA', 'MASTER_PEGAWAI', 'UPDATE').allowed, false);
      assert.equal(ctx.evaluateRoleAccess('TIM_MUKESRA', 'MASTER_PENSIUN', 'CREATE').allowed, false);
      assert.equal(ctx.evaluateRoleAccess('TIM_MUKESRA', 'MASTER_PENSIUN', 'UPDATE').allowed, false);
      assert.equal(ctx.evaluateRoleAccess('TIM_MUKESRA', 'MASTER_PENSIUN', 'DELETE').allowed, false);
      assert.equal(ctx.evaluateRoleAccess('TIM_MUKESRA', 'MASTER_MUTASI', 'DELETE').allowed, false);
      assert.equal(ctx.evaluateRoleAccess('TIM_MUKESRA', 'MASTER_KP', 'DELETE').allowed, false);
      assert.equal(ctx.evaluateRoleAccess('TIM_MUKESRA', 'VERIFICATION', 'FINALIZE').allowed, true);
      assert.equal(ctx.evaluateRoleAccess('TIM_MUKESRA', 'VERIFICATION', 'REQUEST_REOPEN').allowed, true);
      assert.equal(ctx.evaluateRoleAccess('TIM_MUKESRA', 'SK_DOCUMENTS', 'UPLOAD').allowed, true);
      assert.equal(ctx.evaluateRoleAccess('TIM_MUKESRA', 'AUDIT_LOG', 'VIEW').allowed, true);
      assert.equal(ctx.evaluateRoleAccess('TIM_MUKESRA', 'VERIFICATION', 'REOPEN').allowed, false);
      assert.equal(ctx.evaluateRoleAccess('TIM_MUKESRA', 'PERIODS', 'REOPEN').allowed, false);
      assert.equal(ctx.evaluateRoleAccess('TIM_MUKESRA', 'USERS', 'MANAGE').allowed, false);

      // Toggle legacy ALLOW_MUKESRA_IMPORT_PENSIUN tidak lagi membuka akses Import bagi TIM_MUKESRA
      ctx.setEnvironmentConfig({ ALLOW_MUKESRA_IMPORT_PENSIUN: true });
      assert.equal(ctx.evaluateRoleAccess('TIM_MUKESRA', 'IMPORT_PENSIUN', 'IMPORT').allowed, false);
      assert.equal(ctx.evaluateRoleAccess('TIM_MUKESRA', 'IMPORT_MUTASI', 'IMPORT').allowed, false);
      ctx.setEnvironmentConfig({ ALLOW_MUKESRA_IMPORT_PENSIUN: false });
      assert.equal(ctx.evaluateRoleAccess('TIM_MUKESRA', 'IMPORT_PENSIUN', 'IMPORT').allowed, false);

      // ADMIN
      assert.equal(ctx.evaluateRoleAccess('ADMIN', 'VERIFICATION', 'REOPEN').allowed, true);
      assert.equal(ctx.evaluateRoleAccess('ADMIN', 'PERIODS', 'REOPEN').allowed, true);
      assert.equal(ctx.evaluateRoleAccess('ADMIN', 'IMPORT_PENSIUN', 'IMPORT').allowed, true);
      assert.equal(ctx.evaluateRoleAccess('ADMIN', 'IMPORT_MUTASI', 'IMPORT').allowed, true);
      assert.equal(ctx.evaluateRoleAccess('ADMIN', 'MASTER_PENSIUN', 'DELETE').allowed, true);
      assert.equal(ctx.evaluateRoleAccess('ADMIN', 'MASTER_MUTASI', 'DELETE').allowed, true);
      assert.equal(ctx.evaluateRoleAccess('ADMIN', 'MASTER_KP', 'DELETE').allowed, true);
      assert.equal(ctx.evaluateRoleAccess('ADMIN', 'USERS', 'MANAGE').allowed, true);
      assert.equal(ctx.evaluateRoleAccess('ADMIN', 'VERIFICATION', 'FINALIZE').allowed, false);
      assert.equal(ctx.evaluateRoleAccess('ADMIN', 'CONFIG', 'MANAGE').allowed, false);
      assert.equal(ctx.evaluateRoleAccess('ADMIN', 'RBAC', 'VIEW').allowed, false);

      // Jumlah menu per role (tanpa Referensi Status — kini 15 item katalog; TIM_MUKESRA tanpa import, mutasi-input, kp-input)
      assert.equal(ctx.getAllowedMenusForRole('SUPER_ADMIN').length, 15);
      assert.equal(ctx.getAllowedMenusForRole('ADMIN').length, 14);
      assert.equal(ctx.getAllowedMenusForRole('TIM_MUKESRA').length, 10);
      assert.equal(ctx.getAllowedMenusForRole('SUPER_ADMIN').some((m) => m.menuId === 'settings-status'), false);
      assert.equal(ctx.canAccessPage('ADMIN', 'settings-rbac').allowed, false);
      assert.equal(ctx.canAccessPage('SUPER_ADMIN', 'settings-rbac').allowed, true);

      // Proteksi pengelolaan user (OPEN-06 / TC-RBAC-03)
      assert.equal(ctx.canManageTargetUserRole('SUPER_ADMIN', 'SUPER_ADMIN'), true);
      assert.equal(ctx.canManageTargetUserRole('ADMIN', 'SUPER_ADMIN'), false);
      assert.equal(ctx.canManageTargetUserRole('ADMIN', 'TIM_MUKESRA'), true);
      assert.equal(ctx.canManageTargetUserRole('TIM_MUKESRA', 'VERIFIKATOR_BMNP'), false);
      assert.equal(ctx.canManageTargetUserRole('ADMIN', 'UNKNOWN'), false);
    });
  });

  describe('Grup D: Route Gateway & Integrasi Sesi Login', () => {
    it('D1: loginUser & getSessionContext mengisi permissions & allowedMenus untuk seluruh 19 akun aktif', () => {
      const { ctx, call, login } = createRbacContext();
      const activeSpecs = toHost(ctx.getDummyUsersSeedSpecs()).filter((s) => s.status === 'AKTIF');
      for (const spec of activeSpecs) {
        const res = login(spec.username);
        assert.equal(res.success, true);
        assert.ok(Array.isArray(res.data.permissions) && res.data.permissions.length > 0);
        assert.ok(Array.isArray(res.data.allowedMenus) && res.data.allowedMenus.length >= 8);
        if (spec.role_code === 'SUPER_ADMIN') {
          assert.equal(res.data.allowedMenus.length, 15);
        }
        const ctxRes = call('getSessionContext', {}, res.data.sessionToken);
        assert.equal(ctxRes.data.permissions.length, res.data.permissions.length);
        assert.equal(ctxRes.data.allowedMenus.length, res.data.allowedMenus.length);
      }
    });

    it('D2: route checkAccess & getRolePermissions ditegakkan di gateway', () => {
      const { call, login } = createRbacContext();
      const superToken = login('superadmin.dev').data.sessionToken;
      const adminToken = login('admin.data1').data.sessionToken;
      const bmnpToken = login('bmnp.verif1').data.sessionToken;

      assert.equal(errCode(call('checkAccess', { resource: 'REPORTS', action: 'VIEW' }, null)), 'AUTH_UNAUTHENTICATED');
      assert.equal(errCode(call('checkAccess', { resource: '', action: 'VIEW' }, bmnpToken)), 'VALIDATION_ERROR');

      const ownOk = call('checkAccess', { resource: 'VERIFICATION', action: 'VERIFY', targetTeamCode: 'BMNP' }, bmnpToken);
      assert.equal(ownOk.success, true);
      assert.equal(ownOk.data.allowed, true);
      assert.equal(ownOk.data.scope, 'OWN_TEAM');

      const crossDeny = call('checkAccess', { resource: 'VERIFICATION', action: 'VERIFY', targetTeamCode: 'BPK' }, bmnpToken);
      assert.equal(crossDeny.success, true);
      assert.equal(crossDeny.data.allowed, false);

      // getRolePermissions khusus SUPER_ADMIN
      const allPerms = call('getRolePermissions', {}, superToken);
      assert.equal(allPerms.success, true);
      assert.equal(allPerms.data.roles.length, 9);
      assert.equal(allPerms.data.totalPermissions, 369);
      assert.equal(allPerms.data.source, 'SHEET');

      const onlyBmnp = call('getRolePermissions', { roleCode: 'VERIFIKATOR_BMNP' }, superToken);
      assert.equal(onlyBmnp.success, true);
      assert.equal(onlyBmnp.data.roles.length, 1);
      assert.equal(onlyBmnp.data.totalPermissions, 41);

      assert.equal(errCode(call('getRolePermissions', { roleCode: 'INVALID' }, superToken)), 'VALIDATION_ERROR');
      assert.equal(errCode(call('getRolePermissions', {}, adminToken)), 'RBAC_FORBIDDEN');
      assert.equal(errCode(call('getRolePermissions', {}, bmnpToken)), 'RBAC_FORBIDDEN');
    });
  });

  describe('Grup E: Isolasi Arsitektur', () => {
    it('E1: RBAC_Permissions.gs & RBAC_Service.gs bebas referensi langsung Sheets/Drive/Cache/Lock', () => {
      const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      const forbidden = ['SpreadsheetApp', 'DriveApp', 'CacheService', 'LockService'];
      for (const file of ['RBAC_Permissions.gs', 'RBAC_Service.gs']) {
        const cleaned = stripComments(SOURCES[file]);
        for (const token of forbidden) {
          assert.equal(cleaned.includes(token), false, `${file} contains ${token}`);
        }
      }
      assert.equal(stripComments(SOURCES['RBAC_Service.gs']).includes('function authorizeApiRequest'), false);
    });
  });
});
