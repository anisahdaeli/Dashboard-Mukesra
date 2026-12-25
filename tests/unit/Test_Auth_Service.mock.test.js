'use strict';

/**
 * Unit & integration test runtime JS mock lokal untuk Modul 3.2 (Login dan validasi akses):
 *   - src/backend/auth/Auth_Session.gs, Auth_Service.gs (+ hook registerAuthRoutes di App_Router.gs)
 *   - src/frontend/scripts/Script_Auth.html, pages/Page_Login.html, styles/Styles_Login.html
 *   - Integrasi 15 file *.gs backend + Script_API.html + Script_Auth.html (DOM tiruan).
 *
 * Zero-dependency. Jalankan: node --test tests/unit/Test_Auth_Service.mock.test.js
 */

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = path.resolve(__dirname, '..', '..');
const PW = 'DummyLoginTest!2026';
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
  'Auth_Service.gs': ['auth', 'Auth_Service.gs']
};
const SOURCES = Object.fromEntries(
  Object.entries(GS).map(([name, parts]) => [name, fs.readFileSync(path.join(ROOT_DIR, 'src', 'backend', ...parts), 'utf8')])
);
const FRONT = {
  login: fs.readFileSync(path.join(ROOT_DIR, 'src', 'frontend', 'pages', 'Page_Login.html'), 'utf8'),
  styles: fs.readFileSync(path.join(ROOT_DIR, 'src', 'frontend', 'styles', 'Styles_Login.html'), 'utf8'),
  auth: fs.readFileSync(path.join(ROOT_DIR, 'src', 'frontend', 'scripts', 'Script_Auth.html'), 'utf8'),
  api: fs.readFileSync(path.join(ROOT_DIR, 'src', 'frontend', 'scripts', 'Script_API.html'), 'utf8'),
  index: fs.readFileSync(path.join(ROOT_DIR, 'src', 'frontend', 'Index.html'), 'utf8')
};

const toHost = (v) => JSON.parse(JSON.stringify(v));
const flush = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r)); };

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

function createBackend(properties = {}) {
  const clock = { now: Date.now() };
  const props = {
    APP_ENV: 'DEV',
    DB_SPREADSHEET_ID: '1DummyLoginSheetIdSecret',
    DRIVE_ROOT_FOLDER_ID: '1DummyLoginDriveIdSecret',
    DEV_DUMMY_SEED_PASSWORD: PW,
    ...properties
  };
  const sheets = {};
  const spreadsheet = {
    getSheetByName: (n) => (Object.prototype.hasOwnProperty.call(sheets, n) ? sheets[n] : null),
    insertSheet(n) { sheets[n] = createSheet(); return sheets[n]; }
  };
  const store = new Map();
  const cache = {
    store,
    get(k) {
      const e = store.get(k);
      if (!e) return null;
      if (e.exp <= clock.now) { store.delete(k); return null; }
      return e.v;
    },
    put(k, v, ttl) { store.set(k, { v: String(v), ttl, exp: clock.now + (ttl || 600) * 1000 }); },
    remove(k) { store.delete(k); }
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
  ctx.getAuthNowMs_ = () => clock.now;
  ctx.initializeDatabase({ seedReferences: true, seedDummyUsers: true, dummyPassword: PW });
  const call = (action, payload, token) => toHost(ctx.dispatchApiRequest({
    action, payload: payload || {}, sessionToken: token === undefined ? null : token
  }));
  const login = (username, password) => call('loginUser', { username, password: password === undefined ? PW : password });
  return { ctx, clock, cache, props, call, login };
}

const errCode = (res) => (res.errors && res.errors[0] ? res.errors[0].code : null);
const TOKEN_RE = /^[a-f0-9]{64}$/;

describe('Modul 3.2 — Auth_Session.gs', () => {
  it('A1: createSession membuat token 64 hex, cache key tanpa token mentah, TTL cache dibatasi 6 jam', () => {
    const { ctx, cache } = createBackend();
    const s = toHost(ctx.createSession(ctx.identifyUser({ username: 'superadmin.dev', password: PW })));
    assert.match(s.sessionToken, TOKEN_RE);
    assert.equal(s.ttlSeconds, 21600);
    const keys = [...cache.store.keys()];
    assert.equal(keys.some((k) => k.includes(s.sessionToken)), false);
    const sessKey = keys.find((k) => k.startsWith('AUTH_SESS_'));
    assert.equal(cache.store.get(sessKey).ttl, 21600);
    const auth = toHost(ctx.authenticateSessionToken(s.sessionToken));
    assert.equal(auth.valid, true);
    assert.equal(auth.session.roleCode, 'SUPER_ADMIN');
    assert.equal(auth.session.username, 'superadmin.dev');
    assert.equal(JSON.stringify(auth).includes('password'), false);
    assert.notEqual(ctx.generateSessionToken(), ctx.generateSessionToken());
  });

  it('A2: token tidak valid/tidak dikenal/record rusak ditolak AUTH_UNAUTHENTICATED', () => {
    const { ctx, cache } = createBackend();
    for (const bad of [null, undefined, 123, '', 'abc', 'g'.repeat(64), 'a'.repeat(64)]) {
      const r = toHost(ctx.authenticateSessionToken(bad));
      assert.equal(r.valid, false);
      assert.equal(r.code, 'AUTH_UNAUTHENTICATED');
    }
    const s = ctx.createSession(ctx.identifyUser({ username: 'admin.data1', password: PW }));
    const key = [...cache.store.keys()].find((k) => k.startsWith('AUTH_SESS_'));
    cache.store.get(key).v = '{rusak';
    assert.equal(ctx.authenticateSessionToken(s.sessionToken).code, 'AUTH_UNAUTHENTICATED');
    assert.equal(cache.store.has(key), false);
  });

  it('A3: sesi lewat masa berlaku → AUTH_SESSION_EXPIRED (masa tenggang) lalu AUTH_UNAUTHENTICATED; sliding refresh memperpanjang', () => {
    const { ctx, clock } = createBackend({ SESSION_TTL_SECONDS: '600' });
    const expired = ctx.createSession(ctx.identifyUser({ username: 'admin.data1', password: PW }));
    clock.now += 601 * 1000;
    assert.equal(ctx.authenticateSessionToken(expired.sessionToken).code, 'AUTH_SESSION_EXPIRED');
    assert.equal(ctx.authenticateSessionToken(expired.sessionToken).code, 'AUTH_UNAUTHENTICATED');

    const s = ctx.createSession(ctx.identifyUser({ username: 'admin.data1', password: PW }));
    clock.now += 400 * 1000;
    const a1 = toHost(ctx.authenticateSessionToken(s.sessionToken));
    assert.equal(a1.valid, true);
    assert.equal(a1.session.expiresAtMs, clock.now + 600 * 1000);
    clock.now += 300 * 1000;
    assert.equal(ctx.authenticateSessionToken(s.sessionToken).valid, true);
  });

  it('A4: akun dinonaktifkan → AUTH_USER_INACTIVE & sesi dicabut; perubahan role langsung terbaca; revokeSession', () => {
    const { ctx } = createBackend();
    const s = ctx.createSession(ctx.identifyUser({ username: 'mukesra.koord', password: PW }));
    ctx.dbUpdateRow('USERS', 'USR-004', { role_code: 'ADMIN' });
    assert.equal(ctx.authenticateSessionToken(s.sessionToken).session.roleCode, 'ADMIN');
    ctx.dbUpdateRow('USERS', 'USR-004', { status: 'NONAKTIF' });
    assert.equal(ctx.authenticateSessionToken(s.sessionToken).code, 'AUTH_USER_INACTIVE');
    assert.equal(ctx.authenticateSessionToken(s.sessionToken).code, 'AUTH_UNAUTHENTICATED');

    const s2 = ctx.createSession(ctx.identifyUser({ username: 'admin.data2', password: PW }));
    assert.equal(ctx.revokeSession(s2.sessionToken), true);
    assert.equal(ctx.authenticateSessionToken(s2.sessionToken).valid, false);
    assert.equal(ctx.revokeSession('bukan-token'), false);
    assert.throws(() => ctx.createSession({}), (e) => e.code === 'VALIDATION_ERROR');
  });
});

describe('Modul 3.2 — Auth_Service.gs (route API via gateway)', () => {
  it('B1: loginUser berhasil untuk 19 akun aktif lintas 9 role tanpa kebocoran kredensial', () => {
    const { ctx, login } = createBackend();
    const specs = toHost(ctx.getDummyUsersSeedSpecs()).filter((s) => s.status === 'AKTIF');
    const roles = new Set();
    for (const spec of specs) {
      const res = login(spec.username);
      assert.equal(res.success, true, spec.username);
      assert.match(res.data.sessionToken, TOKEN_RE);
      assert.equal(res.data.user.roleCode, spec.role_code);
      assert.equal(res.data.user.teamCode, spec.team_code);
      assert.deepEqual(res.data.permissions, []);
      assert.equal(res.data.activePeriod, null);
      const raw = JSON.stringify(res);
      assert.equal(/password|hash|salt/i.test(raw.replace('Password', '')), false);
      assert.equal(raw.includes(PW), false);
      roles.add(spec.role_code);
    }
    assert.equal(roles.size, 9);
  });

  it('B2: login gagal/nonaktif/validasi sesuai kontrak; password > 128 karakter ditolak tanpa dihitung', () => {
    const { ctx, login } = createBackend();
    assert.equal(errCode(login('superadmin.dev', 'SalahTotal!99')), 'AUTH_INVALID_CREDENTIALS');
    assert.equal(errCode(login('tidak.ada')), 'AUTH_INVALID_CREDENTIALS');
    assert.equal(errCode(login('bmnp.nonaktif')), 'AUTH_USER_INACTIVE');
    assert.equal(errCode(login('', PW)), 'VALIDATION_ERROR');
    assert.equal(errCode(login('bad user!', PW)), 'VALIDATION_ERROR');
    assert.equal(errCode(login('superadmin.dev', '')), 'VALIDATION_ERROR');
    const long = login('superadmin.dev', 'x'.repeat(129));
    assert.equal(errCode(long), 'VALIDATION_ERROR');
    assert.equal(long.errors[0].field, 'password');
    assert.equal(ctx.getLoginFailureCount('superadmin.dev'), 1);
  });

  it('B3: pembatasan login gagal — kunci setelah 5 kegagalan, terbuka setelah 15 menit, reset saat sukses', () => {
    const { ctx, clock, login } = createBackend();
    for (let i = 0; i < 5; i++) assert.equal(errCode(login('bpk.verif1', 'Salah12345!')), 'AUTH_INVALID_CREDENTIALS');
    const locked = login('bpk.verif1', PW);
    assert.equal(locked.success, false);
    assert.equal(errCode(locked), 'AUTH_INVALID_CREDENTIALS');
    assert.ok(locked.message.includes('15 menit'));
    assert.equal(login('bpk.verif2', PW).success, true);
    clock.now += 901 * 1000;
    assert.equal(login('bpk.verif1', PW).success, true);
    assert.equal(ctx.getLoginFailureCount('bpk.verif1'), 0);

    for (let i = 0; i < 4; i++) login('gaji.verif1', 'Salah12345!');
    assert.equal(login('gaji.verif1', PW).success, true);
    login('gaji.verif1', 'Salah12345!');
    assert.equal(ctx.getLoginFailureCount('gaji.verif1'), 1);

    for (let i = 0; i < 6; i++) login('user.tak.ada', 'Salah12345!');
    assert.equal(ctx.isLoginLocked('user.tak.ada'), true);
  });

  it('B4: getSessionContext & logoutUser — sesi valid, periode aktif, logout mencabut token', () => {
    const { ctx, call, login } = createBackend();
    const token = login('bmnp.verif1').data.sessionToken;
    const noToken = call('getSessionContext', {}, null);
    assert.equal(errCode(noToken), 'AUTH_UNAUTHENTICATED');

    const c1 = call('getSessionContext', {}, token);
    assert.equal(c1.success, true);
    assert.equal(c1.data.user.username, 'bmnp.verif1');
    assert.equal(c1.data.role.isVerifier, true);
    assert.equal(c1.data.activePeriod, null);
    assert.equal(c1.data.sessionToken, undefined);

    ctx.dbInsertRow('PERIODS', { period_id: 'PRD-2027-01', year: 2027, month: 1, quarter: 'Q1', semester: 'S1', label: 'Januari 2027', period_status: 'AKTIF' });
    assert.equal(call('getSessionContext', {}, token).data.activePeriod.periodId, 'PRD-2027-01');

    assert.equal(call('logoutUser', {}, token).data.loggedOut, true);
    assert.equal(errCode(call('getSessionContext', {}, token)), 'AUTH_UNAUTHENTICATED');
    assert.equal(errCode(call('logoutUser', {}, token)), 'AUTH_UNAUTHENTICATED');
  });

  it('B5: gateway menegakkan sesi & role (system.routes ADMIN diizinkan, verifikator RBAC_FORBIDDEN, nonaktif ditolak)', () => {
    const { ctx, call, login } = createBackend();
    const adminToken = login('admin.data1').data.sessionToken;
    const verifToken = login('bmnp.verif1').data.sessionToken;
    const routes = call('system.routes', {}, adminToken);
    assert.equal(routes.success, true);
    for (const a of ['loginUser', 'logoutUser', 'getSessionContext']) assert.ok(routes.data.actions.includes(a));
    assert.equal(errCode(call('system.routes', {}, verifToken)), 'RBAC_FORBIDDEN');
    assert.equal(errCode(call('system.routes', {}, 'a'.repeat(64))), 'AUTH_UNAUTHENTICATED');
    ctx.dbUpdateRow('USERS', 'USR-002', { status: 'NONAKTIF' });
    assert.equal(errCode(call('system.routes', {}, adminToken)), 'AUTH_USER_INACTIVE');
    assert.equal(call('system.ping').success, true);
  });

  it('B6: AUDIT_LOG mencatat LOGIN/LOGIN_FAILED/LOGOUT tanpa password; last_login_at diperbarui tanpa menaikkan version', () => {
    const { ctx, call, login } = createBackend();
    login('superadmin.dev', 'SalahTotal!99');
    login('bmnp.nonaktif');
    const token = login('superadmin.dev').data.sessionToken;
    call('logoutUser', {}, token);

    const logs = toHost(ctx.dbFindAll('AUDIT_LOG'));
    assert.deepEqual(logs.map((l) => l.action_type), ['LOGIN_FAILED', 'LOGIN_FAILED', 'LOGIN', 'LOGOUT']);
    logs.forEach((l) => assert.match(l.audit_id, /^AUD-\d{8}-\d{6}$/));
    assert.equal(logs[0].actor_username, 'superadmin.dev');
    assert.equal(logs[0].reason, 'AUTH_INVALID_CREDENTIALS');
    assert.equal(logs[1].reason, 'AUTH_USER_INACTIVE');
    assert.equal(logs[2].actor_role, 'SUPER_ADMIN');
    assert.equal(logs[2].entity_id, 'USR-001');
    assert.match(logs[2].request_id, /^REQ-\d{8}-[A-F0-9]{8}$/);
    assert.equal(JSON.stringify(logs).includes('SalahTotal'), false);
    assert.equal(JSON.stringify(logs).includes(PW), false);

    const user = toHost(ctx.dbFindById('USERS', 'USR-001'));
    assert.match(user.last_login_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+07:00$/);
    assert.equal(user.version, 1);
  });

  it('B7: kegagalan audit tidak menggagalkan login (best-effort)', () => {
    const { ctx, login } = createBackend();
    ctx.dbInsertRowLocked = () => { throw new Error('lock timeout'); };
    assert.equal(login('admin.data1').success, true);
  });

  it('B8: Auth_Session/Auth_Service tanpa akses Sheets/Drive langsung; Auth_Service tanpa CacheService/LockService', () => {
    const code = (f) => SOURCES[f].replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    for (const f of ['Auth_Session.gs', 'Auth_Service.gs']) {
      for (const t of ['SpreadsheetApp', 'DriveApp']) assert.equal(code(f).includes(t), false, `${f} ${t}`);
    }
    for (const t of ['CacheService', 'LockService']) assert.equal(code('Auth_Service.gs').includes(t), false);
    assert.equal(code('Auth_Session.gs').includes('LockService'), false);
  });
});

function createFakeDom() {
  const elements = {};
  const make = (id) => ({
    id, hidden: false, textContent: '', value: '', disabled: false, type: 'text', _attrs: {}, listeners: {}, focused: false,
    addEventListener(t, fn) { this.listeners[t] = fn; },
    setAttribute(k, v) { this._attrs[k] = v; },
    focus() { this.focused = true; }
  });
  const ids = ['auth-login-section', 'auth-login-form', 'auth-username', 'auth-password', 'auth-toggle-password', 'auth-error',
    'auth-submit', 'auth-spinner', 'auth-submit-label', 'auth-session-bar', 'auth-session-user', 'auth-session-role', 'auth-logout'];
  ids.forEach((id) => { elements[id] = make(id); });
  elements['auth-password'].type = 'password';
  ['auth-login-section', 'auth-session-bar', 'auth-error', 'auth-spinner'].forEach((id) => { elements[id].hidden = true; });
  const panel = make('entry-panel');
  return {
    elements, panel,
    document: {
      readyState: 'complete',
      getElementById: (id) => elements[id] || null,
      querySelector: (sel) => (sel === '#app-main > .entry-panel' ? panel : null),
      addEventListener() {}
    }
  };
}

function makeStorage(data, blocked) {
  return {
    data,
    getItem(k) {
      if (blocked) throw new Error('SecurityError');
      return Object.prototype.hasOwnProperty.call(this.data, k) ? this.data[k] : null;
    },
    setItem(k, v) {
      if (blocked) throw new Error('SecurityError');
      this.data[k] = String(v);
    },
    removeItem(k) {
      if (blocked) throw new Error('SecurityError');
      delete this.data[k];
    }
  };
}

async function loadFrontend(backend, storageData, opts = {}) {
  const dom = createFakeDom();
  const requests = { n: 0 };
  const localStorage = opts.sharedLocalStorage || makeStorage(storageData, opts.localStorageBlocked === true);
  const sessionStorage = makeStorage(opts.sessionStorageData || {}, false);
  const winListeners = {};
  const chain = () => {
    let ok = () => {};
    let fail = () => {};
    const o = {
      withSuccessHandler(f) { ok = f; return o; },
      withFailureHandler(f) { fail = f; return o; },
      apiRequest(env) {
        requests.n += 1;
        Promise.resolve().then(() => {
          try { ok(toHost(backend.ctx.dispatchApiRequest(toHost(env)))); } catch (e) { fail(e); }
        });
      }
    };
    return o;
  };
  const win = {
    document: dom.document, localStorage, sessionStorage, setTimeout, clearTimeout, console,
    addEventListener(type, fn) {
      if (!winListeners[type]) winListeners[type] = [];
      winListeners[type].push(fn);
    },
    async dispatchStorageEvent(event) {
      for (const fn of (winListeners.storage || [])) fn(event);
      await flush();
    },
    google: { script: { run: { withSuccessHandler: (f) => chain().withSuccessHandler(f), withFailureHandler: (f) => chain().withFailureHandler(f) } } }
  };
  win.window = win;
  const ctx = vm.createContext(win);
  const strip = (h) => h.replace(/^\s*<script>/, '').replace(/<\/script>\s*$/, '');
  vm.runInContext(strip(FRONT.api), ctx);
  vm.runInContext(strip(FRONT.auth), ctx);
  await flush();
  const submit = async (u, p) => {
    dom.elements['auth-username'].value = u;
    dom.elements['auth-password'].value = p;
    dom.elements['auth-login-form'].listeners.submit({ preventDefault() {} });
    await flush();
  };
  return { dom, win, storage: localStorage, localStorage, sessionStorage, requests, submit };
}

describe('Modul 3.2 — Script_Auth.html & Page_Login.html (DOM tiruan + backend nyata)', () => {
  it('C1: keadaan awal menampilkan form login dan menyembunyikan panel aplikasi', async () => {
    const f = await loadFrontend(createBackend(), {});
    assert.equal(f.dom.elements['auth-login-section'].hidden, false);
    assert.equal(f.dom.panel.hidden, true);
    assert.equal(f.dom.elements['auth-session-bar'].hidden, true);
    assert.equal(f.win.MukesraAuth.isAuthenticated(), false);
  });

  it('C2: validasi klien, login gagal menampilkan pesan & mengosongkan password, toggle password', async () => {
    const f = await loadFrontend(createBackend(), {});
    await f.submit('', '');
    assert.ok(f.dom.elements['auth-error'].textContent.includes('wajib diisi'));
    assert.equal(f.requests.n, 0);

    await f.submit('superadmin.dev', 'SalahTotal!99');
    assert.equal(f.dom.elements['auth-error'].hidden, false);
    assert.ok(f.dom.elements['auth-error'].textContent.includes('salah'));
    assert.equal(f.dom.elements['auth-password'].value, '');
    assert.equal(f.dom.elements['auth-password'].focused, true);
    assert.equal(f.dom.elements['auth-submit'].disabled, false);
    assert.equal(f.storage.getItem('mukesra.sessionToken'), null);

    await f.submit('bmnp.nonaktif', PW);
    assert.ok(f.dom.elements['auth-error'].textContent.includes('NONAKTIF'));
    assert.equal(f.win.MukesraAuth.isAuthenticated(), false);

    const pw = f.dom.elements['auth-password'];
    f.dom.elements['auth-toggle-password'].listeners.click();
    assert.equal(pw.type, 'text');
    f.dom.elements['auth-toggle-password'].listeners.click();
    assert.equal(pw.type, 'password');
    pw.value = 'rahasia';
    f.dom.elements['auth-login-form'].listeners.keydown({ key: 'Escape' });
    assert.equal(pw.value, '');
  });

  it('C3: login berhasil → panel tampil, token tersimpan, field dikosongkan; logout mencabut sesi server', async () => {
    const backend = createBackend();
    const f = await loadFrontend(backend, {});
    await f.submit('superadmin.dev', PW);
    assert.equal(f.win.MukesraAuth.isAuthenticated(), true);
    assert.equal(f.dom.elements['auth-login-section'].hidden, true);
    assert.equal(f.dom.panel.hidden, false);
    assert.equal(f.dom.elements['auth-session-bar'].hidden, false);
    assert.equal(f.dom.elements['auth-session-user'].textContent, 'Super Admin Demo');
    assert.equal(f.dom.elements['auth-session-role'].textContent, 'Super Admin');
    assert.equal(f.dom.elements['auth-username'].value, '');
    assert.equal(f.dom.elements['auth-password'].value, '');
    const token = f.storage.getItem('mukesra.sessionToken');
    assert.match(token, TOKEN_RE);
    assert.equal(f.win.MukesraAPI.getSessionToken(), token);
    assert.equal(backend.ctx.authenticateSessionToken(token).valid, true);

    await f.dom.elements['auth-logout'].listeners.click();
    await flush();
    assert.equal(backend.ctx.authenticateSessionToken(token).valid, false);
    assert.equal(f.storage.getItem('mukesra.sessionToken'), null);
    assert.equal(f.win.MukesraAPI.getSessionToken(), null);
    assert.equal(f.dom.elements['auth-login-section'].hidden, false);
    assert.equal(f.dom.panel.hidden, true);
  });

  it('C4: pemulihan sesi dari localStorage, sesi kedaluwarsa dibersihkan, dan akun nonaktif memaksa logout klien', async () => {
    const backend = createBackend({ SESSION_TTL_SECONDS: '600' });
    const token = backend.login('admin.data1').data.sessionToken;

    const restored = await loadFrontend(backend, { 'mukesra.sessionToken': token });
    assert.equal(restored.win.MukesraAuth.isAuthenticated(), true);
    assert.equal(restored.dom.elements['auth-session-user'].textContent, 'Admin Data Satu');

    backend.ctx.dbUpdateRow('USERS', 'USR-002', { status: 'NONAKTIF' });
    await restored.win.MukesraAPI.request('getSessionContext', {}).catch(() => null);
    await flush();
    assert.equal(restored.win.MukesraAuth.isAuthenticated(), false);
    assert.equal(restored.dom.elements['auth-login-section'].hidden, false);
    assert.ok(restored.dom.elements['auth-error'].textContent.includes('dinonaktifkan'));
    assert.equal(restored.storage.getItem('mukesra.sessionToken'), null);

    const token2 = backend.login('admin.data2').data.sessionToken;
    backend.clock.now += 1000 * 1000;
    const stale = await loadFrontend(backend, { 'mukesra.sessionToken': token2 });
    assert.equal(stale.win.MukesraAuth.isAuthenticated(), false);
    assert.equal(stale.dom.elements['auth-login-section'].hidden, false);
    assert.equal(stale.storage.getItem('mukesra.sessionToken'), null);
  });

  it('C5: berbagi sesi lintas tab baru via localStorage, sinkronisasi logout/login antar-tab, & fallback sessionStorage bila localStorage diblokir', async () => {
    const backend = createBackend();
    const tab1 = await loadFrontend(backend, {});
    await tab1.submit('superadmin.dev', PW);
    const token1 = tab1.localStorage.getItem('mukesra.sessionToken');
    assert.match(token1, TOKEN_RE);

    // Tab baru dengan sessionStorage kosong tetap otomatis login via localStorage bersama
    const tab2 = await loadFrontend(backend, {}, { sharedLocalStorage: tab1.localStorage });
    assert.equal(tab2.win.MukesraAuth.isAuthenticated(), true);
    assert.equal(tab2.dom.elements['auth-session-user'].textContent, 'Super Admin Demo');
    assert.equal(tab2.dom.elements['auth-login-section'].hidden, true);
    assert.equal(tab2.dom.panel.hidden, false);

    // Logout di tab 1 -> event storage menyinkronkan logout ke tab 2
    await tab1.dom.elements['auth-logout'].listeners.click();
    await flush();
    await tab2.win.dispatchStorageEvent({ key: 'mukesra.sessionToken', newValue: null });
    assert.equal(tab2.win.MukesraAuth.isAuthenticated(), false);
    assert.equal(tab2.dom.elements['auth-login-section'].hidden, false);
    assert.equal(tab2.dom.panel.hidden, true);

    // Login ulang di tab 1 -> event storage memulihkan sesi di tab 2
    await tab1.submit('admin.data1', PW);
    const token2 = tab1.localStorage.getItem('mukesra.sessionToken');
    assert.match(token2, TOKEN_RE);
    await tab2.win.dispatchStorageEvent({ key: 'mukesra.sessionToken', newValue: token2 });
    assert.equal(tab2.win.MukesraAuth.isAuthenticated(), true);
    assert.equal(tab2.dom.elements['auth-session-user'].textContent, 'Admin Data Satu');

    // Fallback ke sessionStorage jika localStorage diblokir browser
    const fallbackTab = await loadFrontend(backend, {}, { localStorageBlocked: true });
    await fallbackTab.submit('bmnp.verif1', PW);
    assert.equal(fallbackTab.win.MukesraAuth.isAuthenticated(), true);
    const fbToken = fallbackTab.sessionStorage.getItem('mukesra.sessionToken');
    assert.match(fbToken, TOKEN_RE);

    const restoredFallback = await loadFrontend(backend, {}, {
      localStorageBlocked: true,
      sessionStorageData: { 'mukesra.sessionToken': fbToken }
    });
    assert.equal(restoredFallback.win.MukesraAuth.isAuthenticated(), true);
    assert.equal(restoredFallback.dom.elements['auth-session-user'].textContent, 'Verifikator BMNP Satu');
  });

  it('C6: file frontend bebas kode warna hex, Index.html memuat Page_Login & Styles_Login, tanpa menyimpan password', () => {
    const hex = /#[0-9a-fA-F]{3,8}\b/;
    for (const key of ['login', 'styles', 'auth']) assert.equal(hex.test(FRONT[key]), false, key);
    assert.ok(FRONT.index.includes("includeOptional('Page_Login')"));
    assert.ok(FRONT.index.includes("includeOptional('Styles_Login')"));
    assert.ok(FRONT.index.includes("includeOptional('Script_Auth')"));
    assert.ok(FRONT.auth.includes("getStorageSafe_('localStorage')"));
    assert.ok(FRONT.auth.includes("getStorageSafe_('sessionStorage')"));
    assert.equal(/setItem\([^)]*pass/i.test(FRONT.auth), false);
    assert.ok(FRONT.login.includes('autocomplete="current-password"'));
  });
});
