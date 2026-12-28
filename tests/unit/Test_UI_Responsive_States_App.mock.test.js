'use strict';

/**
 * Unit & full Fase 4 end-to-end integration test mock untuk Modul 4.5:
 * Styles_Responsive.html, Component_Loading.html, Component_Toast.html, Script_App.html,
 * serta regresi integrasi dengan seluruh backend Fase 1–3 (18 file .gs).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const flush = () => new Promise((r) => setTimeout(r, 0));

const BACKEND_FILES = [
  'src/backend/core/Code.gs',
  'src/backend/core/App_Response.gs',
  'src/backend/core/App_Router.gs',
  'src/backend/core/App_Constants.gs',
  'src/backend/core/App_Config.gs',
  'src/backend/core/App_Validator.gs',
  'src/backend/database/DB_Config.gs',
  'src/backend/database/DB_Schema.gs',
  'src/backend/database/DB_Initializer.gs',
  'src/backend/database/DB_Repository.gs',
  'src/backend/database/DB_Lock.gs',
  'src/backend/database/DB_Migration.gs',
  'src/backend/auth/Auth_Identity.gs',
  'src/backend/auth/Auth_Session.gs',
  'src/backend/auth/Auth_Service.gs',
  'src/backend/authorization/RBAC_Permissions.gs',
  'src/backend/authorization/RBAC_Service.gs',
  'src/backend/authorization/RBAC_Guard.gs'
];

function parseThemeTokens() {
  const raw = read('src/frontend/styles/Styles_Theme.html').replace(/\/\*[\s\S]*?\*\//g, '');
  const root = raw.match(/:root\s*\{([\s\S]*?)\}/)[1];
  const tokens = {};
  const re = /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi;
  let m;
  while ((m = re.exec(root)) !== null) tokens[m[1]] = m[2].trim();
  return tokens;
}

function checkAllStylesZeroHexAndValidTokens() {
  const styleFiles = [
    ['src/frontend/styles/Styles_Base.html', 'styles-base'],
    ['src/frontend/styles/Styles_Layout.html', 'styles-layout'],
    ['src/frontend/styles/Styles_Components.html', 'styles-components'],
    ['src/frontend/styles/Styles_Table.html', 'styles-table'],
    ['src/frontend/styles/Styles_Responsive.html', 'styles-responsive'],
    ['src/frontend/styles/Styles_Login.html', 'styles-login']
  ];
  const tokens = parseThemeTokens();
  const hexRe = /(?:^|[\s:,(\[])(#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4}))(?=$|[\s;,)\]"'!])/g;

  for (const [rel, id] of styleFiles) {
    const html = read(rel);
    const m = html.trim().match(new RegExp(`^<style\\s+id="${id}">([\\s\\S]*)<\\/style>\\s*$`));
    assert.ok(m, `Missing <style id="${id}"> in ${rel}`);
    for (const line of html.split(/\r?\n/)) {
      assert.equal(hexRe.test(line), false, `Hex literal in ${rel}: ${line.trim()}`);
    }
    const varRe = /var\(\s*(--[a-z0-9-]+)(?:\s*,[^)]+)?\)/gi;
    let vmMatch;
    while ((vmMatch = varRe.exec(m[1])) !== null) {
      assert.ok(vmMatch[1] in tokens, `Undefined token ${vmMatch[1]} in ${rel}`);
    }
  }
}

function makeFakeDom() {
  const byIdMap = new Map();
  const docListeners = {};

  function makeEl(tag, id) {
    const set = new Set();
    const el = {
      tagName: tag.toUpperCase(),
      id: id || '',
      name: '',
      type: '',
      value: '',
      checked: false,
      hidden: false,
      disabled: false,
      textContent: '',
      parentNode: null,
      children: [],
      attrs: {},
      listeners: {},
      style: {},
      _cls: '',
      get firstChild() { return this.children[0] || null; },
      get className() { return this._cls; },
      set className(v) { this._cls = String(v || ''); set.clear(); this._cls.split(/\s+/).filter(Boolean).forEach((c) => set.add(c)); },
      classList: {
        add(...c) { c.forEach((x) => set.add(x)); el._cls = Array.from(set).join(' '); },
        remove(...c) { c.forEach((x) => set.delete(x)); el._cls = Array.from(set).join(' '); },
        toggle(c, f) { const n = typeof f === 'boolean' ? f : !set.has(c); if (n) set.add(c); else set.delete(c); el._cls = Array.from(set).join(' '); return n; },
        contains(c) { return set.has(c); }
      },
      appendChild(c) { if (c.parentNode && c.parentNode.removeChild) c.parentNode.removeChild(c); c.parentNode = this; this.children.push(c); if (c.id) byIdMap.set(c.id, c); return c; },
      insertBefore(c, ref) {
        const idx = this.children.indexOf(ref);
        c.parentNode = this;
        if (idx === -1) this.children.push(c); else this.children.splice(idx, 0, c);
        if (c.id) byIdMap.set(c.id, c);
        return c;
      },
      removeChild(c) { const i = this.children.indexOf(c); if (i !== -1) this.children.splice(i, 1); c.parentNode = null; return c; },
      setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') { this.id = String(v); byIdMap.set(this.id, this); } },
      getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
      removeAttribute(k) { delete this.attrs[k]; },
      focus() {},
      addEventListener(t, fn) { if (!this.listeners[t]) this.listeners[t] = []; this.listeners[t].push(fn); },
      dispatch(t, e = {}) { for (const fn of (this.listeners[t] || [])) fn(e); },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children) {
            if (sel.startsWith('.') && ch.classList.contains(sel.slice(1))) out.push(ch);
            else if (ch.tagName === sel.toUpperCase()) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
      querySelector(sel) {
        if (sel === '#app-main > .entry-panel') return byIdMap.get('entry-panel') || null;
        return this.querySelectorAll(sel)[0] || null;
      }
    };
    if (id) byIdMap.set(id, el);
    return el;
  }

  const ids = [
    'app-shell', 'app-sidebar', 'sidebar-backdrop', 'sidebar-collapse-btn',
    'sidebar-mobile-close-btn', 'sidebar-menu-groups', 'sidebar-role-badge', 'sidebar-version-label',
    'navbar-root', 'navbar-menu-toggle', 'navbar-breadcrumb', 'navbar-page-title',
    'navbar-period-badge', 'navbar-period-select', 'navbar-notif-btn', 'navbar-notif-badge',
    'navbar-user-name', 'navbar-user-role', 'navbar-login-btn', 'navbar-logout-btn',
    'app-main', 'entry-panel', 'app-loading-overlay', 'app-toast-container',
    'ui-modal-backdrop', 'ui-modal-dialog', 'ui-modal-title', 'ui-modal-description',
    'ui-modal-custom-body', 'ui-modal-reason-wrap', 'ui-modal-reason-label',
    'ui-modal-reason-input', 'ui-modal-reason-error', 'ui-modal-close',
    'ui-modal-cancel', 'ui-modal-confirm',
    'auth-login-section', 'auth-login-form', 'auth-username', 'auth-password',
    'auth-toggle-password', 'auth-error', 'auth-submit', 'auth-spinner',
    'auth-submit-label', 'auth-cancel-login', 'auth-session-bar', 'auth-session-user', 'auth-session-role', 'auth-logout',
    'rbac-nav-bar', 'rbac-btn-home', 'rbac-btn-users', 'rbac-users-section', 'users-feedback',
    'users-form-panel', 'users-form-title', 'users-form', 'users-form-error',
    'users-input-username', 'users-input-nama', 'users-input-email', 'users-input-role',
    'users-input-team', 'users-input-password', 'users-password-label', 'users-toggle-password',
    'users-input-status', 'users-status-field-wrap', 'users-form-submit', 'users-form-cancel',
    'users-status-panel', 'users-status-summary', 'users-status-form', 'users-status-reason',
    'users-status-error', 'users-status-submit', 'users-status-cancel',
    'users-filter-form', 'users-search', 'users-filter-role', 'users-filter-status',
    'users-page-size', 'users-btn-reset-filter', 'users-btn-create',
    'users-table-body', 'users-empty-state', 'users-page-info', 'users-page-prev', 'users-page-next'
  ];
  ids.forEach((id) => makeEl('div', id));
  ['ui-modal-backdrop', 'app-loading-overlay', 'rbac-nav-bar', 'rbac-users-section', 'navbar-root'].forEach((id) => {
    byIdMap.get(id).hidden = true;
  });

  return {
    document: {
      readyState: 'complete',
      createElement: (t) => makeEl(t, ''),
      getElementById: (id) => byIdMap.get(id) || null,
      querySelector: (sel) => (sel === '#app-main > .entry-panel' ? byIdMap.get('entry-panel') : null),
      addEventListener(t, fn) { if (!docListeners[t]) docListeners[t] = []; docListeners[t].push(fn); }
    },
    byId: (id) => byIdMap.get(id),
    makeEl
  };
}

function createFakeBackend(pw) {
  const sheets = new Map();
  const makeSheet = (name) => {
    let data = [];
    return {
      getName: () => name,
      getLastRow: () => data.length,
      getLastColumn: () => data.reduce((m, r) => Math.max(m, r.length), 0),
      setFrozenRows() {},
      getRange(r, c, nr = 1, nc = 1) {
        return {
          setNumberFormat() { return this; },
          getValues: () => Array.from({ length: nr }, (_, i) =>
            Array.from({ length: nc }, (__, j) => {
              const row = data[r - 1 + i];
              return row && c - 1 + j < row.length ? row[c - 1 + j] : '';
            })),
          setValues(vals) {
            vals.forEach((vr, i) => {
              const ri = r - 1 + i;
              if (!data[ri]) data[ri] = [];
              vr.forEach((v, j) => { data[ri][c - 1 + j] = v; });
            });
            return this;
          }
        };
      }
    };
  };
  const ss = { getSheetByName: (n) => sheets.get(n) || null, insertSheet: (n) => { const s = makeSheet(n); sheets.set(n, s); return s; } };
  const props = new Map([['APP_ENV', 'DEV'], ['DB_SPREADSHEET_ID', 'MOCK'], ['DEV_DUMMY_SEED_PASSWORD', pw]]);
  const cacheMap = new Map();
  const cache = {
    get: (k) => (cacheMap.has(k) ? cacheMap.get(k) : null),
    put: (k, v) => { cacheMap.set(k, String(v)); },
    remove: (k) => { cacheMap.delete(k); }
  };
  const ctx = vm.createContext({
    SpreadsheetApp: { openById: () => ss },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (props.has(k) ? props.get(k) : null), setProperty: (k, v) => props.set(k, v) }) },
    CacheService: { getScriptCache: () => cache },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: {
      Charset: { UTF_8: 'UTF_8' },
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      computeDigest: (_alg, str) => Array.from(crypto.createHash('sha256').update(String(str), 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b)),
      getUuid: () => crypto.randomUUID(),
      formatDate: (d, _tz, pat) => {
        const p = (n) => String(n).padStart(2, '0');
        const w = new Date(d.getTime() + 7 * 3600000);
        const y = w.getUTCFullYear(), m = p(w.getUTCMonth() + 1), dd = p(w.getUTCDate());
        const H = p(w.getUTCHours()), M = p(w.getUTCMinutes()), S = p(w.getUTCSeconds());
        if (pat === 'yyyyMMdd') return `${y}${m}${dd}`;
        if (pat === 'yyyyMM') return `${y}${m}`;
        return `${y}-${m}-${dd}T${H}:${M}:${S}+07:00`;
      }
    },
    HtmlService: { XFrameOptionsMode: { DEFAULT: 'DEFAULT' } },
    console
  });
  BACKEND_FILES.forEach((f) => vm.runInContext(read(f), ctx, { filename: f }));
  ctx.initializeDatabase({ seedDummyUsers: true, dummyPassword: pw });
  ctx.ensureRolePermissionsSeeded();
  const dummyUsers = JSON.parse(JSON.stringify(ctx.dbFindAll('USERS')));
  assert.ok(dummyUsers.length >= 20, '20 dummy users seeded');
  ctx.dbInsertRow('PERIODS', { period_id: 'PRD-2027-01', year: 2027, month: 1, quarter: 'Q1', semester: 'S1', label: 'Januari 2027', period_status: 'AKTIF' });
  return ctx;
}

test('4.5-A1: All Fase 4 stylesheets contain zero hex literals, valid tokens, and responsive breakpoints', () => {
  checkAllStylesZeroHexAndValidTokens();
  const resp = read('src/frontend/styles/Styles_Responsive.html');
  assert.match(resp, /@media\s*\(\s*max-width:\s*1023px\s*\)/);
  assert.match(resp, /@media\s*\(\s*max-width:\s*767px\s*\)/);
  assert.match(resp, /@media\s*\(\s*max-width:\s*639px\s*\)/);
  assert.match(resp, /overflow-x:\s*clip/);
});

test('4.5-B1: Loading overlay ref-counting, withLoading, skeleton/empty/error states, and Toast lifecycle', async () => {
  const dom = makeFakeDom();
  const timers = [];
  const win = {
    document: dom.document,
    setTimeout: (fn, ms) => { const id = timers.length + 1; timers.push({ id, fn, ms }); return id; },
    clearTimeout() {},
    console
  };
  win.window = win;
  const ctx = vm.createContext(win);
  vm.runInContext(read('src/frontend/components/Component_Loading.html').match(/<script>([\s\S]*)<\/script>/)[1], ctx);
  vm.runInContext(read('src/frontend/components/Component_Toast.html').match(/<script>([\s\S]*)<\/script>/)[1], ctx);

  win.MukesraLoading.show('Satu');
  win.MukesraLoading.show('Dua');
  assert.equal(win.MukesraLoading.getActiveCount(), 2);
  assert.equal(dom.byId('app-loading-overlay').hidden, false);
  win.MukesraLoading.hide();
  assert.equal(win.MukesraLoading.isVisible(), true);
  win.MukesraLoading.hide();
  assert.equal(win.MukesraLoading.isVisible(), false);
  assert.equal(dom.byId('app-loading-overlay').hidden, true);

  const val = await win.MukesraLoading.withLoading(async () => 42, 'Hitung...');
  assert.equal(val, 42);
  assert.equal(win.MukesraLoading.isVisible(), false);

  const box = dom.makeEl('div');
  win.MukesraLoading.renderSkeleton(box, { rows: 3 });
  assert.equal(box.querySelectorAll('.ui-skeleton-line').length, 3);
  win.MukesraLoading.renderEmptyState(box, { title: 'Kosong', message: 'Belum ada data.' });
  assert.equal(box.querySelectorAll('.ui-state-card').length, 1);
  let retryCount = 0;
  win.MukesraLoading.renderErrorState(box, { message: 'Error uji', onRetry: () => { retryCount += 1; } });
  box.querySelectorAll('button')[0].dispatch('click');
  assert.equal(retryCount, 1);

  const id1 = win.MukesraToast.success('Berhasil!');
  const id2 = win.MukesraToast.error('Gagal!', { duration: 0 });
  assert.equal(win.MukesraToast.getActiveCount(), 2);
  win.MukesraToast.dismiss(id1);
  assert.equal(win.MukesraToast.getActiveCount(), 1);
  assert.ok(id2);
  win.MukesraToast.clearAll();
  assert.equal(win.MukesraToast.getActiveCount(), 0);
});

test('4.5-E2E: Full Fase 4 SPA integration with 18-file backend (login -> VERIFIKATOR -> ADMIN -> Manajemen Pengguna -> Dashboard)', async () => {
  const PW = 'DummySeedPass!2026';
  const backend = createFakeBackend(PW);
  const dom = makeFakeDom();
  const storage = {};
  const chain = () => {
    let ok = () => {}, fail = () => {};
    const o = {
      withSuccessHandler(f) { ok = f; return o; },
      withFailureHandler(f) { fail = f; return o; },
      apiRequest(env) {
        Promise.resolve().then(() => {
          try { ok(JSON.parse(JSON.stringify(backend.dispatchApiRequest(JSON.parse(JSON.stringify(env)))))); }
          catch (e) { fail(e); }
        });
      }
    };
    return o;
  };
  const win = {
    document: dom.document,
    localStorage: { getItem: (k) => (k in storage ? storage[k] : null), setItem: (k, v) => { storage[k] = String(v); }, removeItem: (k) => { delete storage[k]; } },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    addEventListener() {},
    setTimeout,
    clearTimeout,
    google: { script: { run: { withSuccessHandler: (f) => chain().withSuccessHandler(f), withFailureHandler: (f) => chain().withFailureHandler(f) } } },
    console
  };
  win.window = win;
  const ctx = vm.createContext(win);

  const partialScripts = [
    'src/frontend/scripts/Script_API.html',
    'src/frontend/scripts/Script_Auth.html',
    'src/frontend/scripts/Script_RBAC.html',
    'src/frontend/components/Component_Sidebar.html',
    'src/frontend/components/Component_Navbar.html',
    'src/frontend/components/Component_Modal.html',
    'src/frontend/components/Component_Form.html',
    'src/frontend/components/Component_Table.html',
    'src/frontend/components/Component_Loading.html',
    'src/frontend/components/Component_Toast.html',
    'src/frontend/scripts/Script_Router.html',
    'src/frontend/scripts/Script_App.html'
  ];
  for (const rel of partialScripts) {
    const code = read(rel).match(/<script>([\s\S]*)<\/script>/)[1];
    vm.runInContext(code, ctx, { filename: rel });
  }
  win.MukesraApp.init({ appTitle: 'Dashboard Mukesra BRIN', appVersion: '0.1.0-alpha', initialPage: 'dashboard' });
  await flush();

  // 1. Belum login -> Mode Monitoring Publik default (navbar tampil dengan tombol Masuk, form login tersembunyi)
  assert.equal(dom.byId('app-shell').getAttribute('data-authenticated'), 'false');
  assert.equal(dom.byId('app-shell').getAttribute('data-public-mode'), 'true');
  assert.equal(dom.byId('navbar-root').hidden, false);
  assert.equal(dom.byId('navbar-login-btn').hidden, false);
  assert.equal(dom.byId('auth-login-section').hidden, true);
  assert.equal(dom.byId('dashboard-workspace').hidden, false);

  // 2. Login bmnp.verif1 (VERIFIKATOR_BMNP) -> 8 menu, periode aktif tampil, blokir settings-users, tabel edit BMNP saja
  await win.MukesraAuth.login('bmnp.verif1', PW);
  await flush();
  assert.equal(dom.byId('app-shell').getAttribute('data-authenticated'), 'true');
  assert.equal(dom.byId('navbar-period-badge').textContent, 'Januari 2027 · Periode Aktif');
  assert.equal(dom.byId('sidebar-menu-groups').querySelectorAll('.sidebar-link').length, 8);
  assert.equal(win.MukesraRouter.navigate('settings-users').code, 'RBAC_FORBIDDEN');
  assert.equal(win.MukesraApp.getPreviewTable().getState().userTeamCode, 'BMNP');

  // 3. Logout -> Login ADMIN -> 15 menu -> navigasi Manajemen Pengguna -> kembali Dashboard
  await win.MukesraAuth.logout();
  await flush();
  assert.equal(dom.byId('app-shell').getAttribute('data-authenticated'), 'false');

  await win.MukesraAuth.login('admin.data1', PW);
  await flush();
  assert.equal(dom.byId('sidebar-menu-groups').querySelectorAll('.sidebar-link').length, 15);
  assert.equal(win.MukesraRouter.navigate('settings-users').allowed, true);
  await flush();
  assert.equal(dom.byId('rbac-users-section').hidden, false);
  assert.equal(dom.byId('users-table-body').children.length, 20);
  assert.equal(win.MukesraRouter.navigate('dashboard').allowed, true);
  assert.equal(dom.byId('dashboard-workspace').hidden, false);
});
