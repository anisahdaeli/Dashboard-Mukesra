'use strict';

/**
 * E2E frontend + 22-file backend integration test untuk Fase 5 (Modul 5.1–5.6):
 * Page_Pegawai, Page_Pensiun, Page_Mutasi, Page_KP, Script_MasterData, Script_MasterForms.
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
const PW = 'DummyFeMaster!2026';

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
  'src/backend/authorization/RBAC_Guard.gs',
  'src/backend/master-data/Master_Pegawai.gs',
  'src/backend/master-data/Master_Pensiun.gs',
  'src/backend/master-data/Master_Mutasi.gs',
  'src/backend/master-data/Master_KP.gs'
];

function extractIdsFromHtml(html) {
  const ids = [];
  const clean = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');
  const re = /\bid="([^"]+)"/g;
  let m;
  while ((m = re.exec(clean)) !== null) ids.push(m[1]);
  return ids;
}

function makeHarness() {
  const sheets = new Map();
  const makeSheet = (name) => {
    const data = [];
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
  const props = new Map([['APP_ENV', 'DEV'], ['DB_SPREADSHEET_ID', 'MOCK'], ['DEV_DUMMY_SEED_PASSWORD', PW]]);
  const cacheMap = new Map();
  const backend = vm.createContext({
    SpreadsheetApp: { openById: () => ss },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (props.has(k) ? props.get(k) : null), setProperty: (k, v) => props.set(k, v) }) },
    CacheService: { getScriptCache: () => ({ get: (k) => (cacheMap.has(k) ? cacheMap.get(k) : null), put: (k, v) => { cacheMap.set(k, String(v)); }, remove: (k) => { cacheMap.delete(k); } }) },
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
  BACKEND_FILES.forEach((f) => vm.runInContext(read(f), backend, { filename: f }));
  backend.initializeDatabase({ seedDummyUsers: true, dummyPassword: PW });
  backend.ensureRolePermissionsSeeded();
  backend.dbInsertRow('PERIODS', { period_id: 'PRD-2027-01', year: 2027, month: 1, quarter: 'Q1', semester: 'S1', label: 'Januari 2027', period_status: 'AKTIF' });

  const byIdMap = new Map();
  function makeEl(tag, id) {
    const set = new Set();
    const el = {
      tagName: tag.toUpperCase(), id: id || '', name: '', type: '', value: '', checked: false, hidden: false, disabled: false, textContent: '',
      parentNode: null, children: [], attrs: {}, listeners: {}, style: {}, _cls: '',
      get firstChild() { return this.children[0] || null; },
      get className() { return this._cls; },
      set className(v) { this._cls = String(v || ''); set.clear(); this._cls.split(/\s+/).filter(Boolean).forEach((c) => set.add(c)); },
      classList: {
        add(...c) { c.forEach((x) => set.add(x)); el._cls = Array.from(set).join(' '); },
        remove(...c) { c.forEach((x) => set.delete(x)); el._cls = Array.from(set).join(' '); },
        toggle(c, f) { const n = typeof f === 'boolean' ? f : !set.has(c); if (n) set.add(c); else set.delete(c); el._cls = Array.from(set).join(' '); return n; },
        contains(c) { return set.has(c); }
      },
      appendChild(c) { c.parentNode = this; this.children.push(c); if (c.id) byIdMap.set(c.id, c); return c; },
      insertBefore(c, ref) { const i = this.children.indexOf(ref); c.parentNode = this; if (i === -1) this.children.push(c); else this.children.splice(i, 0, c); if (c.id) byIdMap.set(c.id, c); return c; },
      removeChild(c) { const i = this.children.indexOf(c); if (i !== -1) this.children.splice(i, 1); return c; },
      setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') { this.id = String(v); byIdMap.set(this.id, c => c); byIdMap.set(this.id, this); } },
      getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
      removeAttribute(k) { delete this.attrs[k]; },
      focus() {},
      addEventListener(t, fn) { if (!this.listeners[t]) this.listeners[t] = []; this.listeners[t].push(fn); },
      dispatch(t, e = {}) { for (const fn of (this.listeners[t] || [])) fn(e); },
      closest() { return this.parentNode || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children) {
            if (sel.includes('[name="')) {
              const nm = sel.match(/\[name="([^"]+)"\]/)[1];
              if (ch.name === nm) out.push(ch);
            } else if (sel.startsWith('.') && ch.classList.contains(sel.slice(1))) out.push(ch);
            else if (sel.split(',').map((s) => s.trim().toUpperCase()).includes(ch.tagName)) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
      querySelector(sel) {
        if (sel === '#app-main > .entry-panel') return byIdMap.get('entry-panel') || null;
        return this.querySelectorAll(sel)[0] || null;
      },
      reset() {
        for (const inp of this.querySelectorAll('input, select, textarea')) {
          inp.value = '';
          inp.checked = false;
        }
      }
    };
    if (id) byIdMap.set(id, el);
    return el;
  }

  // Register every HTML ID from all Fase 4 & 5 pages so lookup works cleanly
  const allHtml = [
    'src/frontend/pages/Page_Pegawai.html',
    'src/frontend/pages/Page_Pensiun.html',
    'src/frontend/pages/Page_Mutasi.html',
    'src/frontend/pages/Page_KP.html'
  ].map(read).join('\n');
  const baseIds = [
    'app-shell', 'app-sidebar', 'sidebar-backdrop', 'sidebar-collapse-btn', 'sidebar-mobile-close-btn',
    'sidebar-menu-groups', 'sidebar-role-badge', 'sidebar-version-label',
    'navbar-root', 'navbar-menu-toggle', 'navbar-breadcrumb', 'navbar-page-title',
    'navbar-period-badge', 'navbar-period-select', 'navbar-notif-btn', 'navbar-notif-badge',
    'navbar-user-name', 'navbar-user-role', 'navbar-logout-btn',
    'app-main', 'entry-panel', 'app-loading-overlay', 'app-toast-container',
    'ui-modal-backdrop', 'ui-modal-dialog', 'ui-modal-title', 'ui-modal-description',
    'ui-modal-custom-body', 'ui-modal-reason-wrap', 'ui-modal-reason-label',
    'ui-modal-reason-input', 'ui-modal-reason-error', 'ui-modal-close', 'ui-modal-cancel', 'ui-modal-confirm',
    'auth-login-section', 'auth-login-form', 'auth-username', 'auth-password', 'auth-toggle-password',
    'auth-error', 'auth-submit', 'auth-spinner', 'auth-submit-label', 'auth-session-bar', 'auth-session-user', 'auth-session-role', 'auth-logout',
    'rbac-nav-bar', 'rbac-users-section', 'users-table-body', 'users-empty-state', 'users-page-info', 'users-page-prev', 'users-page-next'
  ];
  Array.from(new Set(baseIds.concat(extractIdsFromHtml(allHtml)))).forEach((id) => makeEl('div', id));

  // Wire mutasi form fields as children for serializeForm/validateForm
  const mutForm = byIdMap.get('mutasi-form');
  [
    ['mutasi-input-nip', 'nip'],
    ['mutasi-input-instansi-tujuan', 'instansiPenerima'],
    ['mutasi-input-tmt', 'tmtMutasi'],
    ['mutasi-input-tmt-sk', 'tmtSkPemberhentian'],
    ['mutasi-input-jabatan', 'jabatan'],
    ['mutasi-input-no-sk', 'noSkMutasi'],
    ['mutasi-input-sk-url', 'skMutasiUrl'],
    ['mutasi-input-ket', 'keterangan']
  ].forEach(([id, nm]) => {
    const inp = byIdMap.get(id);
    inp.tagName = 'INPUT';
    inp.name = nm;
    mutForm.appendChild(inp);
  });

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
    document: {
      readyState: 'complete',
      createElement: (t) => makeEl(t, ''),
      getElementById: (id) => byIdMap.get(id) || null,
      querySelector: (sel) => (sel === '#app-main > .entry-panel' ? byIdMap.get('entry-panel') : null),
      addEventListener() {}
    },
    localStorage: { getItem: (k) => (k in storage ? storage[k] : null), setItem: (k, v) => { storage[k] = String(v); }, removeItem: (k) => { delete storage[k]; } },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    addEventListener() {},
    setTimeout, clearTimeout,
    google: { script: { run: { withSuccessHandler: (f) => chain().withSuccessHandler(f), withFailureHandler: (f) => chain().withFailureHandler(f) } } },
    console
  };
  win.window = win;
  const ctx = vm.createContext(win);

  [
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
    'src/frontend/scripts/Script_MasterData.html',
    'src/frontend/scripts/Script_MasterForms.html',
    'src/frontend/scripts/Script_App.html'
  ].forEach((rel) => {
    const code = read(rel).match(/<script>([\s\S]*)<\/script>/)[1];
    vm.runInContext(code, ctx, { filename: rel });
  });

  // Auto-confirm modals in E2E
  win.MukesraModal = Object.freeze({
    init() {},
    confirm: async () => ({ confirmed: true, reason: 'ok' })
  });
  win.MukesraApp.init({ appTitle: 'Dashboard Mukesra BRIN', appVersion: '0.1.0-alpha', initialPage: 'dashboard' });

  return { backend, win, byId: (id) => byIdMap.get(id) };
}

test('5.1-5.6-E2E: NIP auto-fill in Input Mutasi, submit, 360° Detail Pegawai, and Verifikator RBAC guard', async () => {
  const { backend, win, byId } = makeHarness();
  await flush();

  // Seed 1 employee via backend API
  await win.MukesraAuth.login('mukesra.koord', PW);
  await flush();
  await win.MukesraAPI.request('createMasterPegawai', {
    nip: '197501012000031001',
    nama: 'Pegawai E2E Uji',
    jabatan: 'Analis E2E',
    unitKerja: 'Biro Uji E2E',
    lksdm: '6'
  });

  // Navigate to Input Mutasi -> NIP auto-fill
  const navMut = win.MukesraRouter.navigate('mutasi-input');
  assert.equal(navMut.allowed, true);
  assert.equal(byId('page-mutasi-input-section').hidden, false);

  const prefill = await win.MukesraMasterForms.prefillMutasiNip('197501012000031001');
  assert.equal(prefill.found, true);
  assert.equal(byId('mutasi-input-jabatan').value, 'Analis E2E');
  assert.equal(byId('mutasi-pegawai-preview').hidden, false);

  // Submit Mutasi form
  byId('mutasi-input-instansi-tujuan').value = 'Kementerian E2E';
  byId('mutasi-input-tmt').value = '2027-01-15';
  const saved = await win.MukesraMasterForms.submitMutasiForm();
  await flush();
  assert.equal(saved.success, true);
  assert.equal(saved.data.record.record_id, 'MUT-202701-0001');

  // Open 360° Detail Pegawai
  await win.MukesraMasterData.loadPegawaiDetail({ nip: '197501012000031001' });
  await flush();
  assert.equal(byId('pegawai-detail-content').hidden, false);
  assert.equal(byId('pegawai-detail-mutasi-count').textContent, '1');
  assert.equal(byId('pegawai-detail-btn-edit').hidden, false);

  // Switch to VERIFIKATOR_BMNP -> blocked from 'pegawai', allowed read-only 'pegawai-detail'
  await win.MukesraAuth.logout();
  await win.MukesraAuth.login('bmnp.verif1', PW);
  await flush();
  assert.equal(win.MukesraRouter.navigate('pegawai').code, 'RBAC_FORBIDDEN');
  assert.equal(win.MukesraRouter.navigate('pegawai-detail', { nip: '197501012000031001' }).allowed, true);
  await flush();
  assert.equal(byId('pegawai-detail-btn-edit').hidden, true);
  assert.equal(JSON.parse(JSON.stringify(backend.dbFindAll('MASTER_MUTASI'))).length, 1);
});

test('5.1-5.6-S1: Zero hex literals in all Fase 5 frontend files and zero duplicate HTML IDs', () => {
  const files = [
    'src/frontend/pages/Page_Pegawai.html',
    'src/frontend/pages/Page_Pensiun.html',
    'src/frontend/pages/Page_Mutasi.html',
    'src/frontend/pages/Page_KP.html',
    'src/frontend/scripts/Script_MasterData.html',
    'src/frontend/scripts/Script_MasterForms.html'
  ];
  const hexRe = /(?:^|[\s:,(\[])(#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4}))(?=$|[\s;,)\]"'!])/g;
  const allIds = [];
  for (const rel of files) {
    const content = read(rel);
    for (const line of content.split(/\r?\n/)) {
      assert.equal(hexRe.test(line), false, `Hex literal in ${rel}: ${line.trim()}`);
    }
    allIds.push(...extractIdsFromHtml(content));
  }
  const seen = new Set();
  for (const id of allIds) {
    assert.equal(seen.has(id), false, `Duplicate ID: ${id}`);
    seen.add(id);
  }
});
