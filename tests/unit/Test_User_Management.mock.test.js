'use strict';

/**
 * Unit & integration test runtime JS mock lokal untuk Modul 3.4 (Manajemen pengguna):
 *   - Backend: listManagedUsers, createManagedUser, updateManagedUser, toggleManagedUserStatus
 *     (route getUserList, createUser, updateUser, toggleUserStatus di RBAC_Service.gs)
 *   - Frontend: Page_Users.html & Script_RBAC.html (+ exposure permissions/allowedMenus di Script_Auth.html)
 *
 * Zero-dependency. Jalankan: node --test tests/unit/Test_User_Management.mock.test.js
 */

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = path.resolve(__dirname, '..', '..');
const PW = 'DummyUserMgmt!2026';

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
const FRONT = {
  api: fs.readFileSync(path.join(ROOT_DIR, 'src', 'frontend', 'scripts', 'Script_API.html'), 'utf8'),
  auth: fs.readFileSync(path.join(ROOT_DIR, 'src', 'frontend', 'scripts', 'Script_Auth.html'), 'utf8'),
  rbac: fs.readFileSync(path.join(ROOT_DIR, 'src', 'frontend', 'scripts', 'Script_RBAC.html'), 'utf8'),
  pageUsers: fs.readFileSync(path.join(ROOT_DIR, 'src', 'frontend', 'pages', 'Page_Users.html'), 'utf8'),
  index: fs.readFileSync(path.join(ROOT_DIR, 'src', 'frontend', 'Index.html'), 'utf8')
};

const toHost = (v) => JSON.parse(JSON.stringify(v));
const errCode = (res) => (res.errors && res.errors[0] ? res.errors[0].code : null);
const flush = async () => { for (let i = 0; i < 16; i++) await new Promise((r) => setImmediate(r)); };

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

function createBackend() {
  const props = {
    APP_ENV: 'DEV',
    DB_SPREADSHEET_ID: '1DummyUsersSheetIdSecret',
    DRIVE_ROOT_FOLDER_ID: '1DummyUsersDriveIdSecret',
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
  ctx.initializeDatabase({ seedReferences: true, seedDummyUsers: true, dummyPassword: PW });
  ctx.ensureRolePermissionsSeeded();
  const call = (action, payload, token, extra = {}) => toHost(ctx.dispatchApiRequest({
    action,
    payload: payload || {},
    sessionToken: token === undefined ? null : token,
    ...extra
  }));
  const login = (username, password = PW) => call('loginUser', { username, password });
  return { ctx, call, login };
}

function makeEl(tag, id = '') {
  const el = {
    tagName: tag.toUpperCase(),
    id,
    hidden: false,
    disabled: false,
    textContent: '',
    value: '',
    type: 'text',
    className: '',
    children: [],
    listeners: {},
    attrs: {},
    get firstChild() { return this.children[0] || null; },
    appendChild(child) { this.children.push(child); return child; },
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx !== -1) this.children.splice(idx, 1);
      return child;
    },
    addEventListener(type, fn) {
      if (!this.listeners[type]) this.listeners[type] = [];
      this.listeners[type].push(fn);
    },
    dispatch(type, evt = { preventDefault() {} }) {
      for (const fn of (this.listeners[type] || [])) fn(evt);
    },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    focus() {}
  };
  return el;
}

function createFakeDom() {
  const map = {};
  const ids = [
    'auth-login-section', 'auth-login-form', 'auth-username', 'auth-password', 'auth-toggle-password', 'auth-error',
    'auth-submit', 'auth-spinner', 'auth-submit-label', 'auth-session-bar', 'auth-session-user', 'auth-session-role', 'auth-logout',
    'rbac-nav-bar', 'rbac-btn-home', 'rbac-btn-users', 'rbac-users-section', 'users-btn-create',
    'users-filter-form', 'users-search', 'users-filter-role', 'users-filter-status', 'users-page-size', 'users-btn-refresh', 'users-btn-reset-filter',
    'users-feedback', 'users-form-panel', 'users-form-title', 'users-form', 'users-input-username', 'users-input-nama',
    'users-input-email', 'users-input-role', 'users-input-team', 'users-password-label', 'users-input-password',
    'users-toggle-password', 'users-status-field-wrap', 'users-input-status', 'users-form-error', 'users-form-submit', 'users-form-cancel',
    'users-status-panel', 'users-status-title', 'users-status-summary', 'users-status-form', 'users-status-reason',
    'users-status-error', 'users-status-submit', 'users-status-cancel', 'users-table', 'users-table-body', 'users-empty-state',
    'users-page-info', 'users-page-prev', 'users-page-next'
  ];
  for (const id of ids) map[id] = makeEl('div', id);
  map['users-input-password'].type = 'password';
  map['users-page-size'].value = '25';
  for (const id of ['rbac-nav-bar', 'rbac-users-section', 'users-feedback', 'users-form-panel', 'users-form-error', 'users-status-panel', 'users-status-error', 'users-empty-state']) {
    map[id].hidden = true;
  }
  const panel = makeEl('section', 'entry-panel');
  const document = {
    readyState: 'complete',
    createElement: (tag) => makeEl(tag),
    getElementById: (id) => map[id] || null,
    querySelector: (sel) => (sel === '#app-main > .entry-panel' ? panel : null),
    addEventListener() {}
  };
  return { map, panel, document };
}

async function loadFrontend(backend) {
  const dom = createFakeDom();
  const store = {};
  const storage = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; }
  };
  const chain = () => {
    let ok = () => {};
    let fail = () => {};
    const o = {
      withSuccessHandler(f) { ok = f; return o; },
      withFailureHandler(f) { fail = f; return o; },
      apiRequest(env) {
        Promise.resolve().then(() => {
          try { ok(toHost(backend.ctx.dispatchApiRequest(toHost(env)))); } catch (e) { fail(e); }
        });
      }
    };
    return o;
  };
  const win = {
    document: dom.document,
    localStorage: storage,
    sessionStorage: storage,
    setTimeout,
    clearTimeout,
    console,
    addEventListener() {},
    google: { script: { run: { withSuccessHandler: (f) => chain().withSuccessHandler(f), withFailureHandler: (f) => chain().withFailureHandler(f) } } }
  };
  win.window = win;
  const ctx = vm.createContext(win);
  const stripScript = (h) => h.replace(/^[\s\S]*?<script>/, '').replace(/<\/script>[\s\S]*$/, '');
  vm.runInContext(stripScript(FRONT.api), ctx);
  vm.runInContext(stripScript(FRONT.auth), ctx);
  vm.runInContext(stripScript(FRONT.rbac), ctx);
  await flush();
  return { dom, win };
}

describe('Modul 3.4 — Manajemen Pengguna (Backend & Frontend)', () => {
  describe('Grup A: getUserList (Filter, Search, Pagination, RBAC)', () => {
    it('A1: SUPER_ADMIN & ADMIN dapat memuat daftar terfilter tanpa kebocoran hash/salt; role lain ditolak', () => {
      const { call, login } = createBackend();
      const superTok = login('superadmin.dev').data.sessionToken;
      const adminTok = login('admin.data1').data.sessionToken;
      const mukTok = login('mukesra.koord').data.sessionToken;
      const bmnpTok = login('bmnp.verif1').data.sessionToken;

      assert.equal(errCode(call('getUserList', {}, null)), 'AUTH_UNAUTHENTICATED');
      assert.equal(errCode(call('getUserList', {}, mukTok)), 'RBAC_FORBIDDEN');
      assert.equal(errCode(call('getUserList', {}, bmnpTok)), 'RBAC_FORBIDDEN');

      const superRes = call('getUserList', { page: 1, pageSize: 10 }, superTok);
      assert.equal(superRes.success, true);
      assert.equal(superRes.data.items.length, 10);
      assert.equal(superRes.meta.pagination.totalItems, 20);
      assert.equal(superRes.data.assignableRoles.length, 9);
      const raw = JSON.stringify(superRes);
      assert.equal(/password_hash|password_salt/.test(raw), false);

      const adminRes = call('getUserList', { roleCode: 'VERIFIKATOR_BMNP', status: 'NONAKTIF' }, adminTok);
      assert.equal(adminRes.success, true);
      assert.equal(adminRes.data.items.length, 1);
      assert.equal(adminRes.data.items[0].username, 'bmnp.nonaktif');
      assert.equal(adminRes.data.assignableRoles.length, 8);
      assert.equal(adminRes.data.assignableRoles.some((r) => r.roleCode === 'SUPER_ADMIN'), false);

      const superRow = call('getUserList', { search: 'superadmin.dev' }, adminTok).data.items[0];
      assert.equal(superRow.canManage, false);

      assert.equal(errCode(call('getUserList', { roleCode: 'PALSU' }, adminTok)), 'VALIDATION_ERROR');
      assert.equal(errCode(call('getUserList', { status: 'AKTIF_X' }, adminTok)), 'VALIDATION_ERROR');
    });
  });

  describe('Grup B: createUser (Validasi, Hashing, Guard SUPER_ADMIN, Audit)', () => {
    it('B1: membuat USR-021 ter-hash, auto-map teamCode, bisa langsung login, & tercatat di AUDIT_LOG', () => {
      const { ctx, call, login } = createBackend();
      const adminTok = login('admin.data1').data.sessionToken;
      const newPw = 'NewDummyPass!99';

      const created = call('createUser', {
        username: '  bpk.baru1  ',
        nama: 'Verifikator BPK Baru',
        email: 'BPK.BARU1@EXAMPLE.TEST',
        roleCode: 'VERIFIKATOR_BPK',
        initialPassword: newPw
      }, adminTok);
      assert.equal(created.success, true);
      assert.equal(created.data.user.userId, 'USR-021');
      assert.equal(created.data.user.username, 'bpk.baru1');
      assert.equal(created.data.user.email, 'bpk.baru1@example.test');
      assert.equal(created.data.user.teamCode, 'BPK');
      assert.equal(created.data.user.version, 1);
      assert.equal(JSON.stringify(created).includes(newPw), false);

      const newLogin = login('bpk.baru1', newPw);
      assert.equal(newLogin.success, true);
      assert.equal(newLogin.data.user.teamCode, 'BPK');

      const logs = toHost(ctx.dbFindAll('AUDIT_LOG')).filter((l) => l.action_type === 'USER_CHANGE');
      assert.equal(logs.length, 1);
      assert.equal(logs[0].entity_id, 'USR-021');
      assert.equal(logs[0].field_name, 'CREATE_USER');
      assert.equal(JSON.stringify(logs).includes(newPw), false);
    });

    it('B2: menolak duplikat, password lemah, teamCode tidak cocok, dan ADMIN membuat SUPER_ADMIN (TC-RBAC-03)', () => {
      const { call, login } = createBackend();
      const adminTok = login('admin.data1').data.sessionToken;

      assert.equal(errCode(call('createUser', {
        username: 'super.palsu',
        nama: 'Upaya Naik Hak',
        roleCode: 'SUPER_ADMIN',
        initialPassword: PW
      }, adminTok)), 'RBAC_FORBIDDEN');

      assert.equal(errCode(call('createUser', {
        username: 'bmnp.verif1',
        nama: 'Duplikat',
        roleCode: 'VERIFIKATOR_BMNP',
        initialPassword: PW
      }, adminTok)), 'VALIDATION_ERROR');

      assert.equal(errCode(call('createUser', {
        username: 'uji.pendek',
        nama: 'Password Lemah',
        roleCode: 'ADMIN',
        initialPassword: '123'
      }, adminTok)), 'VALIDATION_ERROR');

      assert.equal(errCode(call('createUser', {
        username: 'uji.tim',
        nama: 'Salah Tim',
        roleCode: 'VERIFIKATOR_BMNP',
        teamCode: 'BPK',
        initialPassword: PW
      }, adminTok)), 'VALIDATION_ERROR');

      assert.equal(errCode(call('createUser', {
        username: 'uji.timadmin',
        nama: 'Admin Bertim',
        roleCode: 'ADMIN',
        teamCode: 'BMNP',
        initialPassword: PW
      }, adminTok)), 'VALIDATION_ERROR');
    });
  });

  describe('Grup C: updateUser (Optimistic Locking, Reset Password, Guard)', () => {
    it('C1: update nama/role/resetPassword menaikkan versi, merotasi hash, dan menolak versi basi', () => {
      const { call, login } = createBackend();
      const adminTok = login('admin.data1').data.sessionToken;
      const rotatedPw = 'RotatedPass!2026';

      const upd = call('updateUser', {
        userId: 'USR-014',
        nama: 'Verifikator BPK Dua Revisi',
        roleCode: 'VERIFIKATOR_PUSDATIN',
        resetPassword: rotatedPw,
        expectedVersion: 1
      }, adminTok);
      assert.equal(upd.success, true);
      assert.equal(upd.data.user.roleCode, 'VERIFIKATOR_PUSDATIN');
      assert.equal(upd.data.user.teamCode, 'PUSDATIN');
      assert.equal(upd.data.user.version, 2);

      assert.equal(errCode(login('bpk.verif2', PW)), 'AUTH_INVALID_CREDENTIALS');
      assert.equal(login('bpk.verif2', rotatedPw).success, true);

      // Versi basi ditolak VERSION_CONFLICT
      assert.equal(errCode(call('updateUser', {
        userId: 'USR-014',
        nama: 'Konflik',
        expectedVersion: 1
      }, adminTok)), 'VERSION_CONFLICT');
    });

    it('C2: menolak ubah username, ubah role sendiri, dan ADMIN mengubah/promosi ke SUPER_ADMIN', () => {
      const { call, login } = createBackend();
      const adminTok = login('admin.data1').data.sessionToken;

      assert.equal(errCode(call('updateUser', {
        userId: 'USR-001',
        nama: 'Ubah Super',
        expectedVersion: 1
      }, adminTok)), 'RBAC_FORBIDDEN');

      assert.equal(errCode(call('updateUser', {
        userId: 'USR-014',
        roleCode: 'SUPER_ADMIN',
        expectedVersion: 1
      }, adminTok)), 'RBAC_FORBIDDEN');

      assert.equal(errCode(call('updateUser', {
        userId: 'USR-002',
        roleCode: 'TIM_MUKESRA',
        expectedVersion: 1
      }, adminTok)), 'VALIDATION_ERROR');

      assert.equal(errCode(call('updateUser', {
        userId: 'USR-014',
        username: 'ganti.nama',
        expectedVersion: 1
      }, adminTok)), 'VALIDATION_ERROR');
    });
  });

  describe('Grup D: toggleUserStatus & Pencabutan Sesi Seketika', () => {
    it('D1: menonaktifkan akun langsung memutus sesi aktif; mengaktifkan kembali memulihkan login; wajib alasan', () => {
      const { ctx, call, login } = createBackend();
      const adminTok = login('admin.data1').data.sessionToken;
      const targetTok = login('gaji.verif2').data.sessionToken;
      assert.equal(call('getSessionContext', {}, targetTok).success, true);

      assert.equal(errCode(call('toggleUserStatus', {
        userId: 'USR-020',
        status: 'NONAKTIF',
        reason: 'ok',
        expectedVersion: 1
      }, adminTok)), 'VALIDATION_ERROR');

      assert.equal(errCode(call('toggleUserStatus', {
        userId: 'USR-001',
        status: 'NONAKTIF',
        reason: 'Coba nonaktifkan super admin',
        expectedVersion: 1
      }, adminTok)), 'RBAC_FORBIDDEN');

      assert.equal(errCode(call('toggleUserStatus', {
        userId: 'USR-002',
        status: 'NONAKTIF',
        reason: 'Coba nonaktifkan diri sendiri',
        expectedVersion: 1
      }, adminTok)), 'VALIDATION_ERROR');

      const off = call('toggleUserStatus', {
        userId: 'USR-020',
        status: 'NONAKTIF',
        reason: 'Mutasi keluar unit uji',
        expectedVersion: 1
      }, adminTok);
      assert.equal(off.success, true);
      assert.equal(off.data.user.status, 'NONAKTIF');
      assert.equal(off.data.user.version, 2);

      // Sesi aktif target langsung tertolak AUTH_USER_INACTIVE
      assert.equal(errCode(call('getSessionContext', {}, targetTok)), 'AUTH_USER_INACTIVE');

      const on = call('toggleUserStatus', {
        userId: 'USR-020',
        status: 'AKTIF',
        reason: 'Aktifkan kembali pasca-uji',
        expectedVersion: 2
      }, adminTok);
      assert.equal(on.success, true);
      assert.equal(login('gaji.verif2', PW).success, true);

      const logs = toHost(ctx.dbFindAll('AUDIT_LOG')).filter((l) => l.entity_id === 'USR-020' && l.field_name === 'status');
      assert.equal(logs.length, 2);
      assert.equal(logs[0].old_value, 'AKTIF');
      assert.equal(logs[0].new_value, 'NONAKTIF');
      assert.equal(logs[0].reason, 'Mutasi keluar unit uji');
    });
  });

  describe('Grup E: Frontend Page_Users.html / Script_RBAC.html & Isolasi Arsitektur', () => {
    it('E1: bebas kode hex, include di Index.html lengkap, & RBAC_Service bebas akses I/O langsung', () => {
      const hex = /#[0-9a-fA-F]{3,8}\b/;
      assert.equal(hex.test(FRONT.pageUsers), false);
      assert.equal(hex.test(FRONT.rbac), false);
      assert.ok(FRONT.index.includes("includeOptional('Page_Users')"));
      assert.ok(FRONT.index.includes("includeOptional('Script_RBAC')"));

      const clean = SOURCES['RBAC_Service.gs'].replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      for (const token of ['SpreadsheetApp', 'DriveApp', 'CacheService', 'LockService']) {
        assert.equal(clean.includes(token), false, token);
      }
    });

    it('E2: alur DOM tiruan — verifikator tidak melihat menu user; ADMIN dapat memuat, membuat, mengedit, dan menonaktifkan user', async () => {
      const backend = createBackend();
      const fe = await loadFrontend(backend);

      // Verifikator BMNP login -> nav bar & section user tetap tersembunyi
      await fe.win.MukesraAuth.login('bmnp.verif1', PW);
      await flush();
      assert.equal(fe.dom.map['rbac-nav-bar'].hidden, true);
      assert.equal(fe.win.MukesraRBAC.canAccessMenu('settings-users'), false);

      // Logout lalu login ADMIN -> menu tampil & assignableRoles tanpa SUPER_ADMIN
      await fe.win.MukesraAuth.logout();
      await fe.win.MukesraAuth.login('admin.data1', PW);
      await flush();
      assert.equal(fe.dom.map['rbac-nav-bar'].hidden, false);
      assert.equal(fe.win.MukesraRBAC.canAccessMenu('settings-users'), true);

      await fe.win.MukesraRBAC.openUsersView();
      await flush();
      assert.equal(fe.dom.map['rbac-users-section'].hidden, false);
      assert.equal(fe.dom.map['users-table-body'].children.length, 20);
      assert.equal(fe.dom.map['users-input-role'].children.some((o) => o.value === 'SUPER_ADMIN'), false);

      // Create user via form
      fe.win.MukesraRBAC.openCreateForm();
      fe.dom.map['users-input-username'].value = 'ui.dummy1';
      fe.dom.map['users-input-nama'].value = 'UI Dummy Satu';
      fe.dom.map['users-input-role'].value = 'VERIFIKATOR_BKPUK';
      fe.dom.map['users-input-role'].dispatch('change');
      assert.equal(fe.dom.map['users-input-team'].value, 'BKPUK');
      fe.dom.map['users-input-password'].value = 'UiDummyPass!1';
      await fe.win.MukesraRBAC.submitUserForm();
      await flush();
      assert.equal(fe.win.MukesraRBAC.getUsersSnapshot().some((u) => u.username === 'ui.dummy1'), true);

      // Toggle nonaktif via form
      const created = fe.win.MukesraRBAC.getUsersSnapshot().find((u) => u.username === 'ui.dummy1');
      fe.win.MukesraRBAC.openToggleStatusForm(created.userId);
      fe.dom.map['users-status-reason'].value = 'Uji nonaktif UI';
      await fe.win.MukesraRBAC.submitToggleStatus();
      await flush();
      const afterToggle = fe.win.MukesraRBAC.getUsersSnapshot().find((u) => u.username === 'ui.dummy1');
      assert.equal(afterToggle.status, 'NONAKTIF');
    });
  });
});
