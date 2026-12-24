'use strict';

/**
 * Unit & integration test runtime JS mock lokal untuk Modul 3.1:
 *   - src/backend/auth/Auth_Identity.gs
 *   - Integrasi seluruh 13 file *.gs backend (Fase 1 + Fase 2 + Modul 3.1)
 *
 * Zero-dependency (node:test, node:assert/strict, node:vm, node:crypto, node:fs, node:path).
 * Dijalankan dari root repo:
 *   node --test tests/unit/Test_Auth_Identity.mock.test.js
 */

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = path.resolve(__dirname, '..', '..');
const DUMMY_PASSWORD = 'DummyAuthTest!2026';

const FILE_MAP = {
  'Code.gs': path.join(ROOT_DIR, 'src', 'backend', 'core', 'Code.gs'),
  'App_Response.gs': path.join(ROOT_DIR, 'src', 'backend', 'core', 'App_Response.gs'),
  'App_Router.gs': path.join(ROOT_DIR, 'src', 'backend', 'core', 'App_Router.gs'),
  'App_Constants.gs': path.join(ROOT_DIR, 'src', 'backend', 'core', 'App_Constants.gs'),
  'App_Config.gs': path.join(ROOT_DIR, 'src', 'backend', 'core', 'App_Config.gs'),
  'App_Validator.gs': path.join(ROOT_DIR, 'src', 'backend', 'core', 'App_Validator.gs'),
  'DB_Config.gs': path.join(ROOT_DIR, 'src', 'backend', 'database', 'DB_Config.gs'),
  'DB_Schema.gs': path.join(ROOT_DIR, 'src', 'backend', 'database', 'DB_Schema.gs'),
  'DB_Initializer.gs': path.join(ROOT_DIR, 'src', 'backend', 'database', 'DB_Initializer.gs'),
  'DB_Repository.gs': path.join(ROOT_DIR, 'src', 'backend', 'database', 'DB_Repository.gs'),
  'DB_Lock.gs': path.join(ROOT_DIR, 'src', 'backend', 'database', 'DB_Lock.gs'),
  'DB_Migration.gs': path.join(ROOT_DIR, 'src', 'backend', 'database', 'DB_Migration.gs'),
  'Auth_Identity.gs': path.join(ROOT_DIR, 'src', 'backend', 'auth', 'Auth_Identity.gs')
};

const ALL_FILES = Object.keys(FILE_MAP);
const SOURCES = Object.fromEntries(
  ALL_FILES.map((name) => [name, fs.readFileSync(FILE_MAP[name], 'utf8')])
);

function toHost(value) {
  return JSON.parse(JSON.stringify(value));
}

function formatDateWib(date, pattern) {
  assert.equal(Object.prototype.toString.call(date), '[object Date]');
  const wibMs = date.getTime() + 7 * 60 * 60 * 1000;
  const d = new Date(wibMs);
  const pad = (n) => String(n).padStart(2, '0');
  const yyyy = String(d.getUTCFullYear());
  const MM = pad(d.getUTCMonth() + 1);
  const dd = pad(d.getUTCDate());
  const HH = pad(d.getUTCHours());
  const mm = pad(d.getUTCMinutes());
  const ss = pad(d.getUTCSeconds());
  if (pattern === 'yyyyMMdd') return `${yyyy}${MM}${dd}`;
  if (pattern === "yyyy-MM-dd'T'HH:mm:ss'+07:00'") return `${yyyy}-${MM}-${dd}T${HH}:${mm}:${ss}+07:00`;
  throw new Error(`Unsupported pattern: ${pattern}`);
}

function createSpySheet(name) {
  const grid = [];
  const formats = {};
  let frozenRows = 0;

  function ensureCell(r, c) {
    while (grid.length <= r) grid.push([]);
    while (grid[r].length <= c) grid[r].push('');
  }

  return {
    _name: name,
    _grid: grid,
    _formats: formats,
    getFrozenRows() { return frozenRows; },
    setFrozenRows(n) { frozenRows = n; },
    getMaxRows() { return Math.max(grid.length, 20); },
    getLastRow() { return grid.length; },
    getLastColumn() {
      let max = 0;
      for (const row of grid) if (row.length > max) max = row.length;
      return max;
    },
    getRange(row, col, numRows = 1, numCols = 1) {
      return {
        getValues() {
          const out = [];
          for (let r = 0; r < numRows; r++) {
            const line = [];
            for (let c = 0; c < numCols; c++) {
              const rr = row - 1 + r;
              const cc = col - 1 + c;
              line.push((grid[rr] && grid[rr][cc] !== undefined) ? grid[rr][cc] : '');
            }
            out.push(line);
          }
          return out;
        },
        setValues(values) {
          for (let r = 0; r < values.length; r++) {
            for (let c = 0; c < values[r].length; c++) {
              ensureCell(row - 1 + r, col - 1 + c);
              grid[row - 1 + r][col - 1 + c] = values[r][c];
            }
          }
          return this;
        },
        setNumberFormat(fmt) {
          for (let c = 0; c < numCols; c++) {
            formats[col + c] = fmt;
          }
          return this;
        },
        getNumberFormats() {
          const out = [];
          for (let r = 0; r < numRows; r++) {
            const line = [];
            for (let c = 0; c < numCols; c++) {
              line.push(formats[col + c] || 'General');
            }
            out.push(line);
          }
          return out;
        }
      };
    }
  };
}

function createAuthContext(options = {}) {
  const props = {
    APP_ENV: 'DEV',
    DB_SPREADSHEET_ID: '1DummyAuthSheetIdSecret',
    DRIVE_ROOT_FOLDER_ID: '1DummyAuthDriveIdSecret',
    DEV_DUMMY_SEED_PASSWORD: DUMMY_PASSWORD,
    ...(options.properties || {})
  };

  const sheets = {};
  const spreadsheet = {
    _sheets: sheets,
    getSheetByName(name) {
      return Object.prototype.hasOwnProperty.call(sheets, name) ? sheets[name] : null;
    },
    insertSheet(name) {
      const sheet = createSpySheet(name);
      sheets[name] = sheet;
      return sheet;
    }
  };

  const cacheStore = {};
  const scriptCache = {
    get(key) { return Object.prototype.hasOwnProperty.call(cacheStore, key) ? cacheStore[key] : null; },
    put(key, value) { cacheStore[key] = String(value); },
    remove(key) { delete cacheStore[key]; }
  };

  const lockState = { held: false };
  const scriptLock = {
    waitLock() { lockState.held = true; },
    tryLock() { lockState.held = true; return true; },
    releaseLock() { lockState.held = false; }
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
    isFinite,
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      getUuid() { return crypto.randomUUID(); },
      formatDate(date, tz, pattern) {
        assert.equal(tz, 'Asia/Jakarta');
        return formatDateWib(date, pattern);
      },
      computeDigest(algorithm, input) {
        assert.equal(algorithm, 'SHA_256');
        const buf = crypto.createHash('sha256').update(String(input), 'utf8').digest();
        return Array.from(buf).map((byte) => (byte > 127 ? byte - 256 : byte));
      }
    },
    PropertiesService: {
      getScriptProperties() {
        return {
          getProperty(key) { return Object.prototype.hasOwnProperty.call(props, key) ? props[key] : null; },
          setProperty(key, val) { props[key] = String(val); },
          setProperties(entries) {
            for (const [k, v] of Object.entries(entries)) props[k] = String(v);
          }
        };
      }
    },
    SpreadsheetApp: {
      openById() { return spreadsheet; }
    },
    CacheService: {
      getScriptCache() { return scriptCache; }
    },
    LockService: {
      getScriptLock() { return scriptLock; }
    }
  };

  const ctx = vm.createContext(sandbox);
  for (const name of ALL_FILES) {
    vm.runInContext(SOURCES[name], ctx, { filename: name });
  }

  if (options.initDb !== false) {
    ctx.initializeDatabase({
      seedReferences: options.seedReferences !== false,
      seedDummyUsers: options.seedDummyUsers !== false,
      dummyPassword: DUMMY_PASSWORD
    });
  }

  return { ctx, props, spreadsheet, cacheStore };
}

function assertApiError(fn, expectedCode, messageIncludes) {
  let caught = null;
  try {
    fn();
  } catch (err) {
    caught = err;
  }
  assert.ok(caught, `Expected error ${expectedCode} to be thrown`);
  assert.equal(caught.isApiError, true);
  assert.equal(caught.code, expectedCode);
  if (messageIncludes) {
    assert.ok(
      caught.message.includes(messageIncludes),
      `Expected message "${caught.message}" to include "${messageIncludes}"`
    );
  }
  return caught;
}

function assertNoSensitiveFields(obj) {
  const serialized = JSON.stringify(obj);
  assert.equal(serialized.includes('password_hash'), false, 'Response leaked password_hash');
  assert.equal(serialized.includes('password_salt'), false, 'Response leaked password_salt');
  assert.equal(serialized.includes(DUMMY_PASSWORD), false, 'Response leaked plaintext password');
}

describe('Modul 3.1 — Auth_Identity.gs (Unit & 13-File Integration)', () => {
  describe('Grup A: Password Hashing, Policy, & Constant-Time Verification', () => {
    it('A1: generatePasswordSalt menghasilkan salt acak unik 32 karakter hex', () => {
      const { ctx } = createAuthContext({ initDb: false });
      const s1 = ctx.generatePasswordSalt();
      const s2 = ctx.generatePasswordSalt();
      assert.match(s1, /^[a-f0-9]{32}$/);
      assert.match(s2, /^[a-f0-9]{32}$/);
      assert.notEqual(s1, s2);
    });

    it('A2: validatePasswordStrength menolak input tidak memenuhi kebijakan tanpa membocorkan password', () => {
      const { ctx } = createAuthContext({ initDb: false });
      for (const bad of [null, 12345678, '', '        ', 'short7', 'a'.repeat(129)]) {
        const res = toHost(ctx.validatePasswordStrength(bad, 'newPassword'));
        assert.equal(res.valid, false);
        assert.equal(res.value, false);
        assert.equal(res.errors[0].code, 'VALIDATION_ERROR');
        assert.equal(res.errors[0].field, 'newPassword');
        if (typeof bad === 'string' && bad.trim().length > 0) {
          assert.equal(res.errors[0].message.includes(bad), false);
        }
      }
      const ok = toHost(ctx.validatePasswordStrength(DUMMY_PASSWORD, 'password'));
      assert.equal(ok.valid, true);
      assert.equal(ok.value, true);
      assert.equal(ok.errors.length, 0);
    });

    it('A3: createPasswordCredential, computePasswordHash, dan verifyPasswordAgainstHash kompatibel dengan DB_Initializer.gs', () => {
      const { ctx } = createAuthContext({ initDb: false });
      const cred = toHost(ctx.createPasswordCredential(DUMMY_PASSWORD));
      assert.equal(cred.algorithm, 'SHA-256');
      assert.match(cred.password_salt, /^[a-f0-9]{32}$/);
      assert.match(cred.password_hash, /^[a-f0-9]{64}$/);
      assert.equal(cred.password, undefined);

      const expectedFromInitializer = ctx.computeSaltedSha256Hex_(DUMMY_PASSWORD, cred.password_salt);
      assert.equal(cred.password_hash, expectedFromInitializer);

      assert.equal(ctx.verifyPasswordAgainstHash(DUMMY_PASSWORD, cred.password_hash, cred.password_salt), true);
      assert.equal(ctx.verifyPasswordAgainstHash(DUMMY_PASSWORD, cred.password_hash.toUpperCase(), cred.password_salt), true);
      assert.equal(ctx.verifyPasswordAgainstHash('WrongPassword!', cred.password_hash, cred.password_salt), false);
      assert.equal(ctx.verifyPasswordAgainstHash(DUMMY_PASSWORD, cred.password_hash, 'different-salt'), false);
      assert.equal(ctx.verifyPasswordAgainstHash(DUMMY_PASSWORD, 'not-a-hex-hash', cred.password_salt), false);
      assert.equal(ctx.verifyPasswordAgainstHash('', cred.password_hash, cred.password_salt), false);
      assert.equal(ctx.verifyPasswordAgainstHash(DUMMY_PASSWORD, cred.password_hash, ''), false);

      assertApiError(() => ctx.createPasswordCredential('short'), 'VALIDATION_ERROR');
      assertApiError(() => ctx.computePasswordHash('', 'salt123'), 'VALIDATION_ERROR');
      assertApiError(() => ctx.computePasswordHash('password123', ''), 'VALIDATION_ERROR');
    });
  });

  describe('Grup B: Safe User Lookup & Anti-Leakage', () => {
    it('B1: findUserByUsername, findUserById, findUserByEmail, dan sanitizeUserIdentity bebas kolom sensitif', () => {
      const { ctx } = createAuthContext();

      const byUsername = toHost(ctx.findUserByUsername('  SuperAdmin.Dev  '));
      assert.ok(byUsername);
      assert.equal(byUsername.userId, 'USR-001');
      assert.equal(byUsername.username, 'superadmin.dev');
      assert.equal(byUsername.roleCode, 'SUPER_ADMIN');
      assert.equal(byUsername.isActive, true);
      assertNoSensitiveFields(byUsername);

      const byId = toHost(ctx.findUserById('USR-007'));
      assert.ok(byId);
      assert.equal(byId.username, 'bmnp.verif1');
      assert.equal(byId.teamCode, 'BMNP');
      assertNoSensitiveFields(byId);

      // Update satu user dummy dengan email sintetis untuk uji findUserByEmail
      ctx.dbUpdateRow('USERS', 'USR-002', { email: 'admin.data1@example.test' });
      const byEmail = toHost(ctx.findUserByEmail('  ADMIN.DATA1@EXAMPLE.TEST '));
      assert.ok(byEmail);
      assert.equal(byEmail.userId, 'USR-002');
      assertNoSensitiveFields(byEmail);

      assert.equal(ctx.findUserByUsername('bad user!'), null);
      assert.equal(ctx.findUserByUsername('tidak.ada'), null);
      assert.equal(ctx.findUserById(''), null);
      assert.equal(ctx.findUserById('USR-999'), null);
      assert.equal(ctx.findUserByEmail('bukan-email'), null);
      assert.equal(ctx.findUserByEmail('missing@example.test'), null);
      assert.equal(ctx.sanitizeUserIdentity(null), null);
      assert.equal(ctx.sanitizeUserIdentity([]), null);
    });

    it('B2: duplikasi username atau email gagal tertutup dengan INTERNAL_ERROR', () => {
      const { ctx } = createAuthContext();
      const cred = ctx.createPasswordCredential(DUMMY_PASSWORD);
      ctx.dbInsertRow('USERS', {
        user_id: 'USR-DUP-01',
        username: 'superadmin.dev',
        nama: 'Duplicate User',
        email: 'dup@example.test',
        role_code: 'ADMIN',
        team_code: '',
        password_hash: cred.password_hash,
        password_salt: cred.password_salt,
        status: 'AKTIF',
        created_at: '2026-12-24T08:00:00+07:00',
        created_by: 'TEST',
        updated_at: '2026-12-24T08:00:00+07:00',
        updated_by: 'TEST',
        version: 1
      });
      ctx.dbInsertRow('USERS', {
        user_id: 'USR-DUP-02',
        username: 'dup.email.user',
        nama: 'Duplicate Email User',
        email: 'dup@example.test',
        role_code: 'ADMIN',
        team_code: '',
        password_hash: cred.password_hash,
        password_salt: cred.password_salt,
        status: 'AKTIF',
        created_at: '2026-12-24T08:00:00+07:00',
        created_by: 'TEST',
        updated_at: '2026-12-24T08:00:00+07:00',
        updated_by: 'TEST',
        version: 1
      });

      assertApiError(() => ctx.findUserByUsername('superadmin.dev'), 'INTERNAL_ERROR', 'duplikasi username');
      assertApiError(() => ctx.findUserByEmail('dup@example.test'), 'INTERNAL_ERROR', 'duplikasi email');
    });
  });

  describe('Grup C: Sheet Auth Identification (Seluruh 20 Akun Dummy)', () => {
    it('C1: seluruh 19 akun dummy AKTIF lintas 9 role berhasil identifyUser tanpa kebocoran kredensial', () => {
      const { ctx } = createAuthContext();
      const specs = toHost(ctx.getDummyUsersSeedSpecs());
      assert.equal(specs.length, 20);

      const activeSpecs = specs.filter((s) => s.status === 'AKTIF');
      assert.equal(activeSpecs.length, 19);

      const seenRoles = new Set();
      for (const spec of activeSpecs) {
        const result = toHost(ctx.identifyUser({
          username: spec.username,
          password: DUMMY_PASSWORD
        }));
        assert.equal(result.authenticated, true);
        assert.equal(result.provider, 'SHEET_PROVISIONAL');
        assert.equal(result.user.userId, spec.user_id);
        assert.equal(result.user.username, spec.username);
        assert.equal(result.user.roleCode, spec.role_code);
        assert.equal(result.user.teamCode, spec.team_code);
        assert.equal(result.user.isActive, true);
        assert.equal(result.role.roleCode, spec.role_code);
        assert.equal(result.role.isActive, true);
        assert.equal(result.role.isVerifier, Boolean(spec.team_code));
        assert.match(result.identifiedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+07:00$/);
        assertNoSensitiveFields(result);
        seenRoles.add(spec.role_code);
      }
      assert.equal(seenRoles.size, 9);

      // Normalisasi case & spasi username
      const normalized = toHost(ctx.identifyUser({
        username: '  SuperAdmin.Dev  ',
        password: DUMMY_PASSWORD
      }));
      assert.equal(normalized.user.username, 'superadmin.dev');
      assertNoSensitiveFields(normalized);
    });

    it('C2: akun dummy bmnp.nonaktif ditolak dengan AUTH_USER_INACTIVE', () => {
      const { ctx } = createAuthContext();
      assertApiError(
        () => ctx.identifyUser({ username: 'bmnp.nonaktif', password: DUMMY_PASSWORD }),
        'AUTH_USER_INACTIVE'
      );
      assertApiError(
        () => ctx.identifyUser({ username: 'bmnp.nonaktif', password: 'wrong' }),
        'AUTH_USER_INACTIVE'
      );
    });

    it('C3: password salah (termasuk pendek), user tak dikenal, dan input invalid ditolak sesuai kontrak', () => {
      const { ctx } = createAuthContext();
      const errWrong = assertApiError(
        () => ctx.identifyUser({ username: 'superadmin.dev', password: 'WrongPassword99!' }),
        'AUTH_INVALID_CREDENTIALS'
      );
      assert.equal(errWrong.message.includes('WrongPassword99!'), false);

      assertApiError(
        () => ctx.identifyUser({ username: 'superadmin.dev', password: '123' }),
        'AUTH_INVALID_CREDENTIALS'
      );
      assertApiError(
        () => ctx.identifyUser({ username: 'tidak.terdaftar', password: DUMMY_PASSWORD }),
        'AUTH_INVALID_CREDENTIALS'
      );

      assertApiError(() => ctx.identifyUser(null), 'VALIDATION_ERROR');
      assertApiError(() => ctx.identifyUser({ username: '', password: DUMMY_PASSWORD }), 'VALIDATION_ERROR');
      assertApiError(() => ctx.identifyUser({ username: 'bad user!', password: DUMMY_PASSWORD }), 'VALIDATION_ERROR');
      assertApiError(() => ctx.identifyUser({ username: 'superadmin.dev', password: '' }), 'VALIDATION_ERROR');
    });

    it('C4: baris USERS korup (hash/salt kosong) dan role nonaktif gagal tertutup', () => {
      const { ctx } = createAuthContext();
      ctx.dbUpdateRow('USERS', 'USR-003', { password_hash: '', password_salt: '' });
      assertApiError(
        () => ctx.identifyUser({ username: 'admin.data2', password: DUMMY_PASSWORD }),
        'AUTH_INVALID_CREDENTIALS'
      );

      ctx.dbUpdateRow('ROLES', 'VERIFIKATOR_GAJI', { is_active: false });
      assertApiError(
        () => ctx.identifyUser({ username: 'gaji.verif1', password: DUMMY_PASSWORD }),
        'AUTH_USER_INACTIVE'
      );
    });
  });

  describe('Grup D: Re-verification & Provider Abstraction', () => {
    it('D1: reverifyUserIdentityById lulus untuk akun aktif dan menolak NONAKTIF/hilang', () => {
      const { ctx } = createAuthContext();
      const res = toHost(ctx.reverifyUserIdentityById('USR-004'));
      assert.equal(res.valid, true);
      assert.equal(res.user.username, 'mukesra.koord');
      assert.equal(res.role.roleCode, 'TIM_MUKESRA');
      assertNoSensitiveFields(res);

      assertApiError(() => ctx.reverifyUserIdentityById('USR-009'), 'AUTH_USER_INACTIVE');
      assertApiError(() => ctx.reverifyUserIdentityById('USR-NOT-FOUND'), 'AUTH_UNAUTHENTICATED');
      assertApiError(() => ctx.reverifyUserIdentityById(''), 'AUTH_UNAUTHENTICATED');
      assertApiError(() => ctx.reverifyUserIdentityById(null), 'AUTH_UNAUTHENTICATED');
    });

    it('D2: provider default SHEET_PROVISIONAL, WORKSPACE_SSO fail-closed (OPEN-03-PROD), dan custom provider dapat didaftarkan', () => {
      const { ctx } = createAuthContext();
      assert.equal(ctx.getActiveAuthProviderMode(), 'SHEET_PROVISIONAL');

      const info = toHost(ctx.getAuthIdentityProviderInfo());
      assert.equal(info.mode, 'SHEET_PROVISIONAL');
      assert.equal(info.isProvisional, true);
      assert.equal(info.supportsPasswordLogin, true);
      assert.equal(info.supportsWorkspaceSso, false);
      assert.deepEqual(info.registeredProviders, ['SHEET_PROVISIONAL', 'WORKSPACE_SSO']);

      ctx.setEnvironmentConfig({ AUTH_PROVIDER_MODE: 'WORKSPACE_SSO' });
      assert.equal(ctx.getActiveAuthProviderMode(), 'WORKSPACE_SSO');
      assertApiError(
        () => ctx.identifyUser({ username: 'superadmin.dev', password: DUMMY_PASSWORD }),
        'INTERNAL_ERROR',
        'OPEN-03-PROD'
      );

      ctx.registerAuthIdentityProvider('CUSTOM_TEST', {
        description: 'Provider uji sementara',
        identify(creds) {
          return { authenticated: true, provider: 'CUSTOM_TEST', user: { username: creds.username }, role: {}, identifiedAt: '' };
        }
      });
      const customRes = toHost(ctx.identifyUser({ username: 'sso.user' }, { providerMode: 'CUSTOM_TEST' }));
      assert.equal(customRes.provider, 'CUSTOM_TEST');
      assert.equal(customRes.user.username, 'sso.user');

      assertApiError(
        () => ctx.identifyUser({ username: 'x' }, { providerMode: 'UNKNOWN_PROVIDER' }),
        'INTERNAL_ERROR'
      );
      assertApiError(() => ctx.registerAuthIdentityProvider('bad-name', { identify() {} }), 'VALIDATION_ERROR');
      assertApiError(() => ctx.registerAuthIdentityProvider('NO_FN', {}), 'VALIDATION_ERROR');

      ctx.resetAuthIdentityProviders_();
      assert.deepEqual(toHost(ctx.getAuthIdentityProviderInfo().registeredProviders), [
        'SHEET_PROVISIONAL',
        'WORKSPACE_SSO'
      ]);
    });
  });

  describe('Grup E: Isolasi Arsitektur & Integrasi 13 File Backend', () => {
    it('E1: Auth_Identity.gs bebas akses langsung SpreadsheetApp, DriveApp, CacheService, LockService', () => {
      const source = SOURCES['Auth_Identity.gs'];
      const forbidden = ['SpreadsheetApp', 'DriveApp', 'CacheService', 'LockService'];
      for (const token of forbidden) {
        assert.equal(source.includes(token), false, `Forbidden reference found: ${token}`);
      }
    });

    it('E2: App_Router.gs tetap berfungsi normal dan route terproteksi tetap fail-closed (pra-Modul 3.2)', () => {
      const { ctx } = createAuthContext();
      const ping = toHost(ctx.dispatchApiRequest({
        action: 'system.ping',
        clientRequestId: 'CLI-AUTH31-01'
      }));
      assert.equal(ping.success, true);
      assert.equal(ping.data.pong, true);

      const health = toHost(ctx.dispatchApiRequest({ action: 'system.health' }));
      assert.equal(health.success, true);
      assert.equal(health.data.routerReady, true);

      const routesNoToken = toHost(ctx.dispatchApiRequest({ action: 'system.routes' }));
      assert.equal(routesNoToken.success, false);
      assert.equal(routesNoToken.errors[0].code, 'AUTH_UNAUTHENTICATED');

      const routesWithDummyToken = toHost(ctx.dispatchApiRequest({
        action: 'system.routes',
        sessionToken: 'dummy-token-pre-3.2'
      }));
      assert.equal(routesWithDummyToken.success, false);
      assert.equal(routesWithDummyToken.errors[0].code, 'INTERNAL_ERROR');
    });
  });
});
