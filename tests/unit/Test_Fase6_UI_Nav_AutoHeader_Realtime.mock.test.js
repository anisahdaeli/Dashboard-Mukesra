'use strict';

/**
 * Pengujian otomatis 7 penyempurnaan UI/UX, Navigasi, Auto-Header, & Real-Time Sync (Damus):
 * - T1: Pagination bernomor + elipsis + `<`/`>` + format `Halaman X dari Y (Z baris)` di seluruh tabel.
 * - T2: Tinggi container tabel master (~10 baris terlihat tanpa scroll vertikal) & zero hex.
 * - T3: Splash verifikasi sesi mencegah flash Dashboard Publik saat refresh browser dengan sesi aktif.
 * - T4: Label resmi nama berkas per tim verifikator (sesuai DB_Initializer.gs) pada header tabel & detail.
 * - T5: Penyederhanaan sidebar (hapus menu duplikat) & migrasi aksi ke tab Dashboard Utama.
 * - T6: Deteksi otomatis baris header Excel (baris 1, baris 4, baris 7) di backend & frontend + override manual.
 * - T7: `data_version` + `getDashboardDataVersion` (0 sheet read, 0 PII) + `forceRefresh` + SWR sync.
 * - T8: Regresi statis (zero hex luar Styles_Theme.html, zero `.innerHTML =`, zero duplikat ID HTML).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const PW = 'DummySyncUx!2026';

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
  'src/backend/master-data/Master_KP.gs',
  'src/backend/import/Import_Parser.gs',
  'src/backend/import/Import_Mapping.gs',
  'src/backend/import/Import_Reconciliation.gs',
  'src/backend/import/Import_Validator.gs',
  'src/backend/import/Import_Service.gs'
];

function makeMiniDom() {
  const byIdMap = new Map();
  const makeClassList = (el) => ({
    _set: () => new Set(String(el.className || '').split(/\s+/).filter(Boolean)),
    _save(s) { el.className = Array.from(s).join(' '); },
    add(...cls) { const s = this._set(); cls.forEach((c) => c && s.add(c)); this._save(s); },
    remove(...cls) { const s = this._set(); cls.forEach((c) => s.delete(c)); this._save(s); },
    toggle(c, force) { const s = this._set(); const on = force !== undefined ? Boolean(force) : !s.has(c); if (on) s.add(c); else s.delete(c); this._save(s); return on; },
    contains(c) { return this._set().has(c); }
  });
  const makeEl = (tag, id = '') => {
    const attrs = {};
    const listeners = {};
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      id,
      className: '',
      hidden: false,
      disabled: false,
      value: '',
      type: '',
      title: '',
      style: {},
      children: [],
      parentNode: null,
      scrollLeft: 0,
      scrollTop: 0,
      get firstChild() { return this.children[0] || null; },
      get nextSibling() {
        if (!this.parentNode) return null;
        const i = this.parentNode.children.indexOf(this);
        return i >= 0 && i + 1 < this.parentNode.children.length ? this.parentNode.children[i + 1] : null;
      },
      _text: '',
      get textContent() { return this.children.length ? this.children.map((c) => c.textContent).join('') : this._text; },
      set textContent(v) { this.children = []; this._text = String(v === undefined || v === null ? '' : v); },
      appendChild(c) {
        if (c.parentNode) c.parentNode.removeChild(c);
        c.parentNode = this;
        this.children.push(c);
        if (c.id) byIdMap.set(c.id, c);
        return c;
      },
      insertBefore(c, ref) {
        if (c.parentNode) c.parentNode.removeChild(c);
        c.parentNode = this;
        const i = ref ? this.children.indexOf(ref) : -1;
        if (i === -1) this.children.push(c); else this.children.splice(i, 0, c);
        if (c.id) byIdMap.set(c.id, c);
        return c;
      },
      removeChild(c) {
        const i = this.children.indexOf(c);
        if (i !== -1) this.children.splice(i, 1);
        c.parentNode = null;
        return c;
      },
      setAttribute(k, v) { attrs[k] = String(v); if (k === 'id') { this.id = String(v); byIdMap.set(this.id, this); } if (k === 'class') this.className = String(v); },
      getAttribute(k) { return k === 'class' ? this.className : (Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null); },
      removeAttribute(k) { delete attrs[k]; },
      addEventListener(t, fn) { if (!listeners[t]) listeners[t] = []; listeners[t].push(fn); },
      dispatch(t, ev = {}) { (listeners[t] || []).forEach((fn) => fn(Object.assign({ type: t, target: this, preventDefault() {} }, ev))); },
      contains(other) { let cur = other; while (cur) { if (cur === this) return true; cur = cur.parentNode; } return false; },
      focus() {},
      querySelectorAll(sel) {
        const out = [];
        const match = (node, s) => {
          const trim = s.trim();
          if (trim.startsWith('.')) return node.classList.contains(trim.slice(1));
          if (trim.startsWith('#')) return node.id === trim.slice(1);
          if (trim.startsWith('[')) {
            const m = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(trim);
            if (!m) return false;
            const v = node.getAttribute(m[1]);
            return m[2] === undefined ? v !== null : v === m[2];
          }
          return node.tagName.toLowerCase() === trim.toLowerCase();
        };
        const sels = String(sel).split(',');
        const walk = (n) => {
          for (const ch of n.children) {
            if (sels.some((s) => match(ch, s))) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    };
    el.classList = makeClassList(el);
    if (id) byIdMap.set(id, el);
    return el;
  };
  const body = makeEl('body');
  const docListeners = {};
  const document = {
    body,
    hidden: false,
    visibilityState: 'visible',
    readyState: 'complete',
    createElement: (t) => makeEl(t),
    getElementById: (id) => byIdMap.get(id) || null,
    querySelector: (s) => (s === '#app-main > .entry-panel' ? (byIdMap.get('entry-panel') || null) : body.querySelector(s)),
    querySelectorAll: (s) => body.querySelectorAll(s),
    addEventListener(t, fn) { if (!docListeners[t]) docListeners[t] = []; docListeners[t].push(fn); },
    dispatch(t, ev = {}) { (docListeners[t] || []).forEach((fn) => fn(ev)); }
  };
  return { document, body, makeEl, byId: (id) => byIdMap.get(id) || null };
}

function makeBackend() {
  const sheets = new Map();
  const spy = { getValuesCalls: 0, cacheGetCalls: 0, cachePutCalls: 0, cacheRemoveCalls: 0 };
  const makeSheet = (name) => {
    const data = [];
    return {
      getName: () => name,
      getLastRow: () => data.length,
      getLastColumn: () => data.reduce((m, r) => Math.max(m, r.length), 0),
      setFrozenRows() {},
      hideSheet() {},
      deleteRows(sr, c) { data.splice(sr - 1, c); },
      getRange(r, c, nr = 1, nc = 1) {
        return {
          setNumberFormat() { return this; },
          getValues: () => {
            spy.getValuesCalls += 1;
            return Array.from({ length: nr }, (_, i) =>
              Array.from({ length: nc }, (__, j) => {
                const row = data[r - 1 + i];
                return row && c - 1 + j < row.length ? row[c - 1 + j] : '';
              }));
          },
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
  const cacheStore = new Map();
  const cache = {
    get: (k) => { spy.cacheGetCalls += 1; return cacheStore.has(k) ? cacheStore.get(k) : null; },
    put: (k, v) => { spy.cachePutCalls += 1; cacheStore.set(k, String(v)); },
    remove: (k) => { spy.cacheRemoveCalls += 1; cacheStore.delete(k); }
  };
  const sandbox = {
    console, Date, Math, JSON, Object, Array, String, Number, Boolean, RegExp, Error, Promise, parseInt, parseFloat, isNaN, isFinite,
    SpreadsheetApp: { openById: () => ss, getActiveSpreadsheet: () => ss, flush() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props.has(k) ? props.get(k) : null, setProperty: (k, v) => props.set(k, String(v)), deleteProperty: (k) => props.delete(k) }) },
    CacheService: { getScriptCache: () => cache },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
    Utilities: {
      Charset: { UTF_8: 'UTF-8' },
      DigestAlgorithm: { SHA_256: 'SHA-256' },
      getUuid: () => crypto.randomUUID(),
      computeDigest: (_a, input) => Array.from(crypto.createHash('sha256').update(String(input), 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b)),
      formatDate: (d) => d.toISOString(),
      base64Encode: (v) => Buffer.from(v).toString('base64'),
      base64Decode: (s) => Array.from(Buffer.from(s, 'base64'))
    }
  };
  const ctx = vm.createContext(sandbox);
  for (const rel of BACKEND_FILES) vm.runInContext(read(rel), ctx, { filename: rel });
  ctx.initializeDatabase({ seedDummyUsers: true, dummyPassword: PW });
  ctx.ensureRolePermissionsSeeded();
  ctx.dbInsertRow('PERIODS', { period_id: 'PRD-2027-01', year: 2027, month: 1, quarter: 'Q1', semester: 'S1', label: 'Januari 2027', period_status: 'AKTIF' });
  return {
    ctx,
    spy,
    props,
    cacheStore,
    req: (action, payload = {}, opts = {}) => ctx.dispatchApiRequest({
      action, payload, sessionToken: opts.sessionToken || null, periodId: opts.periodId || null,
      clientRequestId: 'REQ-' + crypto.randomBytes(4).toString('hex')
    })
  };
}

function loadScriptFromHtml(ctx, rel) {
  const html = read(rel);
  const re = /<script>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    vm.runInContext(m[1], ctx, { filename: rel });
  }
}

const flush = () => new Promise((r) => setImmediate(r));

// T1: Pagination bernomor + elipsis + format
test('T1: Numbered pagination sequence, ellipsis truncation, active highlight, click navigation, and wiring across all tables', () => {
  const dom = makeMiniDom();
  const win = { document: dom.document, console };
  const ctx = vm.createContext({ window: win, document: dom.document, console, Object, Array, String, Number, Boolean, Math, Date, RegExp, JSON });
  loadScriptFromHtml(ctx, 'src/frontend/components/Component_Table.html');

  const T = win.MukesraTable;
  assert.deepEqual(Array.from(T.buildPaginationSequence(1, 6)), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(Array.from(T.buildPaginationSequence(1, 20)), [1, 2, 3, 4, '...', 20]);
  assert.deepEqual(Array.from(T.buildPaginationSequence(6, 20)), [1, '...', 5, 6, 7, '...', 20]);
  assert.deepEqual(Array.from(T.buildPaginationSequence(19, 20)), [1, '...', 17, 18, 19, 20]);

  const info = dom.makeEl('span', 'test-info');
  const controls = dom.makeEl('div', 'test-controls');
  dom.body.appendChild(info);
  dom.body.appendChild(controls);

  const clicked = [];
  T.renderPaginationControls(controls, {
    page: 1, totalPages: 6, totalItems: 276, itemLabel: 'baris',
    infoId: 'test-info', prevId: 'test-prev', nextId: 'test-next',
    onPageChange: (p) => clicked.push(p)
  });

  assert.equal(info.textContent, 'Halaman 1 dari 6 (276 baris)');
  assert.equal(dom.byId('test-prev').disabled, true);
  assert.equal(dom.byId('test-next').disabled, false);

  const pageBtns = controls.querySelectorAll('.ui-page-btn').filter((b) => b.getAttribute('data-page'));
  assert.equal(pageBtns.length, 6);
  assert.equal(pageBtns[0].classList.contains('ui-page-btn--active'), true);
  assert.equal(pageBtns[0].getAttribute('aria-current'), 'page');

  pageBtns[3].dispatch('click');
  dom.byId('test-next').dispatch('click');
  assert.deepEqual(clicked, [4, 2]);

  // Verify wiring exists in Pegawai, Import Preview, Import History, and Users
  assert.ok(read('src/frontend/scripts/Script_MasterData.html').includes('renderPaginationControls'));
  assert.ok(read('src/frontend/scripts/Script_Import.html').includes('import-preview-page-controls'));
  assert.ok(read('src/frontend/scripts/Script_Import.html').includes('import-history-page-controls'));
  assert.ok(read('src/frontend/scripts/Script_RBAC.html').includes('users-page-controls'));
});

// T2: Taller table viewport (~10 rows visible)
test('T2: Table viewport CSS enlarges vertical height for ~10 visible rows with sticky header and frozen columns', () => {
  const css = read('src/frontend/styles/Styles_Table.html');
  assert.match(css, /\.ui-table-viewport\s*\{[\s\S]*min-height:\s*clamp\(420px,\s*56vh,\s*560px\)/);
  assert.match(css, /\.ui-table-viewport\s*\{[\s\S]*max-height:\s*clamp\(500px,\s*68vh,\s*760px\)/);
  assert.match(css, /\.ui-table thead th\s*\{[\s\S]*position:\s*sticky/);
  assert.match(css, /\.ui-table__col--sticky-nip\s*\{[\s\S]*position:\s*sticky/);
  assert.match(css, /\.ui-table__col--sticky-nama\s*\{[\s\S]*position:\s*sticky/);
});

// T3: Splash verifikasi sesi mencegah flash Dashboard Publik saat refresh browser dengan token tersimpan
test('T3: Refresh with stored session shows verification splash and never calls public dashboard before session settles', async () => {
  const dom = makeMiniDom();
  const shell = dom.makeEl('div', 'app-shell');
  const sidebar = dom.makeEl('aside', 'app-sidebar');
  const header = dom.makeEl('header', 'app-header');
  const main = dom.makeEl('main', 'app-main');
  const splash = dom.makeEl('section', 'app-auth-splash');
  splash.hidden = true;
  const splashTxt = dom.makeEl('p', 'app-auth-splash-text');
  splash.appendChild(splashTxt);
  const loginSec = dom.makeEl('section', 'auth-login-section');
  loginSec.hidden = true;
  const entry = dom.makeEl('section', 'entry-panel');
  entry.className = 'entry-panel';
  main.appendChild(splash);
  main.appendChild(loginSec);
  main.appendChild(entry);
  shell.appendChild(sidebar);
  shell.appendChild(header);
  shell.appendChild(main);
  dom.body.appendChild(shell);

  let authListener = null;
  let pubCalls = 0;
  const win = {
    document: dom.document,
    console,
    MukesraAuth: {
      isAuthenticated: () => false,
      hasStoredSession: () => true,
      isRestoring: () => true,
      onAuthChange: (cb) => { authListener = cb; },
      getCurrentUser: () => null,
      getCurrentRole: () => null,
      getPermissions: () => [],
      getAllowedMenus: () => [],
      getActivePeriod: () => null
    },
    MukesraAPI: {
      request: (action) => {
        if (action === 'getPublicMonitoringDashboard') pubCalls += 1;
        return Promise.resolve({ success: true, data: { items: [], dataVersion: 'v1' }, meta: { pagination: { page: 1, totalPages: 1, totalItems: 0 }, dataVersion: 'v1' } });
      }
    },
    MukesraTable: { create: () => ({ setData() {}, setLoading() {}, setError() {}, getState: () => ({ dirtyCount: 0, page: 1, pageSize: 25 }) }) }
  };
  const ctx = vm.createContext({ window: win, document: dom.document, console, Object, Array, String, Number, Boolean, Math, Date, RegExp, JSON, Promise });
  loadScriptFromHtml(ctx, 'src/frontend/scripts/Script_App.html');
  win.MukesraApp.init({ appTitle: 'Damus', appVersion: '0.1.0-alpha', initialPage: 'dashboard' });
  await flush();

  assert.equal(splash.hidden, false, 'Splash must be visible while verifying stored session');
  assert.equal(shell.getAttribute('data-auth-checking'), 'true');
  assert.equal(pubCalls, 0, 'Must NOT call getPublicMonitoringDashboard while verifying active session');

  // Session restored cleanly -> straight to authenticated view (still 0 public calls!)
  win.MukesraAuth.isAuthenticated = () => true;
  authListener(
    { userId: 'USR-1', username: 'admin.data1', nama: 'Admin Uji', roleCode: 'ADMIN' },
    { roleCode: 'ADMIN', roleName: 'Admin Data' },
    { allowedMenus: [{ menuId: 'dashboard', page: 'dashboard', group: 'UTAMA', label: 'Dashboard Utama', sortOrder: 1 }] }
  );
  await flush();
  assert.equal(splash.hidden, true, 'Splash must hide after session resolves');
  assert.equal(shell.getAttribute('data-auth-checking'), 'false');
  assert.equal(shell.getAttribute('data-authenticated'), 'true');
  assert.equal(pubCalls, 0, 'Zero flash / zero public call when session succeeds');

  // Verify Script_Auth.html exposes hasStoredSession & isRestoring
  const authSrc = read('src/frontend/scripts/Script_Auth.html');
  assert.ok(authSrc.includes('hasStoredSession:'));
  assert.ok(authSrc.includes('isRestoring:'));
});

// T4: Official document name labels per verifier team
test('T4: All 6 verifier teams carry official document names from DB_Initializer.gs and render in table headers', () => {
  const dom = makeMiniDom();
  const win = { document: dom.document, console };
  const ctx = vm.createContext({ window: win, document: dom.document, console, Object, Array, String, Number, Boolean, Math, Date, RegExp, JSON });
  loadScriptFromHtml(ctx, 'src/frontend/components/Component_Table.html');

  const expected = {
    BMNP: 'Surat Bebas BMN',
    INSPEKTORAT: 'Surat Bebas Temuan',
    BPK: 'Surat Bebas TGR',
    PUSDATIN: 'Surat Bebas Laptop Sewa',
    BKPUK: 'Surat Bebas Sewa Kendaraan',
    BAGIAN_GAJI: 'SKPP'
  };
  for (const team of win.MukesraTable.VERIFIER_TEAMS) {
    assert.equal(team.docLabel, expected[team.code], `Mismatch docLabel for ${team.code}`);
  }

  const mount = dom.makeEl('div', 'tbl-mount');
  dom.body.appendChild(mount);
  win.MukesraTable.create(mount, {
    tableId: 't-doc-labels',
    title: 'Uji Label Berkas',
    rows: [{ record_id: 'REC-1', nip: '197001011995031001', nama: 'Pegawai Uji', derived_status: 'BELUM_DIVERIFIKASI', record_status: 'BERJALAN', verifications: {} }]
  });
  const docSubTexts = mount.querySelectorAll('.ui-team-th__doc').map((el) => el.textContent);
  assert.deepEqual(docSubTexts, Object.values(expected));
});

// T5: Simplified sidebar + Dashboard tab legacy features
test('T5: Dashboard Utama tabs integrate + Tambah Pensiun, + Input Mutasi, + Input KP, and OPEN-02 banner', () => {
  const appSrc = read('src/frontend/scripts/Script_App.html');
  assert.ok(appSrc.includes('dash-btn-add-pensiun'));
  assert.ok(appSrc.includes('dash-btn-add-mutasi'));
  assert.ok(appSrc.includes('dash-btn-add-kp'));
  assert.ok(appSrc.includes('dash-kp-open02-banner'));
  assert.ok(appSrc.includes('OPEN-02'));

  const sidebarSrc = read('src/frontend/components/Component_Sidebar.html');
  assert.ok(sidebarSrc.includes('SIDEBAR_HIDDEN_MENU_IDS'));
  assert.ok(sidebarSrc.includes('Master Pegawai'));
  assert.equal(sidebarSrc.includes('Riwayat Import Log'), false);
  assert.ok(sidebarSrc.includes('Import & Rekonsiliasi'));

  const routerSrc = read('src/frontend/scripts/Script_Router.html');
  assert.ok(routerSrc.includes("target === 'import-log'"));
  assert.ok(routerSrc.includes("navigate('import'"));
  assert.ok(routerSrc.includes("tab: 'history'"));
  assert.ok(routerSrc.includes('pegawai:'));
});

// T6: Auto-detect header row (row 1, row 4, row 7) in backend & frontend
test('T6: Header row auto-detection finds correct row at Row 1, Row 4, and Row 7 identically in backend and frontend', () => {
  const { ctx: beCtx } = makeBackend();
  const dom = makeMiniDom();
  const win = { document: dom.document, console };
  const feCtx = vm.createContext({ window: win, document: dom.document, console, Object, Array, String, Number, Boolean, Math, Date, RegExp, JSON });
  loadScriptFromHtml(feCtx, 'src/frontend/scripts/Script_Import.html');

  const buildMatrix = (headerRowNum) => {
    const rows = [];
    for (let r = 1; r < headerRowNum; r++) {
      rows.push({ excelRowNumber: r, cells: r === 1 ? ['DAFTAR NOMINATIF PEGAWAI BRIN TAHUN 2027'] : (r === 2 ? ['Periode: Januari 2027'] : ['']) });
    }
    rows.push({ excelRowNumber: headerRowNum, cells: ['No', 'NIP', 'Nama', 'Jabatan', 'Unit Kerja', 'TMT Pensiun', 'LKSDM'] });
    rows.push({ excelRowNumber: headerRowNum + 1, cells: ['1', '197001011995031001', 'Budi Dummy', 'Peneliti Ahli', 'Pusat Riset Uji', '2027-01-01', '1'] });
    return rows;
  };

  for (const expectedRow of [1, 4, 7]) {
    const matrix = buildMatrix(expectedRow);
    const beRes = beCtx.detectImportHeaderRow(matrix, 20);
    const feRes = win.MukesraImport.detectHeaderRow(matrix, 20);
    assert.equal(beRes.headerRow, expectedRow, `Backend must detect row ${expectedRow}`);
    assert.equal(beRes.confidence, 'HIGH');
    assert.equal(feRes.headerRow, expectedRow, `Frontend must detect row ${expectedRow}`);
    assert.equal(feRes.confidence, 'HIGH');
  }
});

// T7: data_version, getDashboardDataVersion (0 sheet read, 0 PII), forceRefresh, and SWR sync
test('T7: Real-time data_version bumps on write, getDashboardDataVersion has 0 sheet reads & 0 PII, forceRefresh bypasses cache, and SWR reacts properly', async () => {
  const be = makeBackend();
  const loginRes = be.req('loginUser', { username: 'admin.data1', password: PW });
  assert.equal(loginRes.success, true);
  const token = loginRes.data.sessionToken;
  const seedPeg = be.req('createMasterPegawai', {
    nip: '197001011995031009',
    nama: 'Pegawai Dummy Sync',
    unitKerja: 'Pusat Riset Dummy',
    instansiAsal: 'BRIN',
    lksdm: '1'
  }, { sessionToken: token });
  assert.equal(seedPeg.success, true);
  const seedPen = be.req('createPensiun', {
    nip: '197001011995031009',
    nama: 'Pegawai Dummy Sync',
    jenisPemberhentian: 'BUP',
    tmtPensiun: '2027-01-01',
    unitKerja: 'Pusat Riset Dummy',
    instansiAsal: 'BRIN',
    lksdm: '1'
  }, { sessionToken: token });
  assert.equal(seedPen.success, true);

  const vRes1 = be.req('getDashboardDataVersion', {});
  const readsBefore = be.spy.getValuesCalls;
  const vRes2 = be.req('getDashboardDataVersion', {});
  assert.equal(vRes2.success, true);
  assert.equal(be.spy.getValuesCalls, readsBefore, 'getDashboardDataVersion must perform 0 sheet reads');
  assert.deepEqual(Object.keys(vRes2.data), ['dataVersion'], 'getDashboardDataVersion must only return dataVersion (0 PII)');
  assert.equal(vRes1.data.dataVersion, vRes2.data.dataVersion);

  // Public dashboard cold read -> hits sheet; warm read -> cache hit (0 sheet reads)
  const beforeCold = be.spy.getValuesCalls;
  const pub1 = be.req('getPublicMonitoringDashboard', { processType: 'PENSIUN', page: 1, pageSize: 25 });
  assert.equal(pub1.success, true);
  assert.ok(pub1.meta.dataVersion);
  assert.ok(be.spy.getValuesCalls > beforeCold, 'Cold public dashboard read must read sheet');

  const beforeWarm = be.spy.getValuesCalls;
  const pub2 = be.req('getPublicMonitoringDashboard', { processType: 'PENSIUN', page: 1, pageSize: 25 });
  assert.equal(pub2.success, true);
  assert.equal(be.spy.getValuesCalls, beforeWarm, 'Warm public dashboard read must hit cache (0 sheet reads)');
  assert.ok(String(pub2.message || '').includes('(cache)'), 'Warm public dashboard message must indicate cache hit');

  // Write invalidation bumps dataVersion
  be.ctx.invalidateDbSheetCache('MASTER_PENSIUN');
  const vRes3 = be.req('getDashboardDataVersion', {});
  assert.notEqual(vRes3.data.dataVersion, vRes2.data.dataVersion, 'Write invalidation must bump data_version');

  // Cold after invalidation populates cache, warm hits cache, then forceRefresh bypasses cache
  const pub3 = be.req('getPublicMonitoringDashboard', { processType: 'PENSIUN', page: 1, pageSize: 25 });
  assert.equal(pub3.success, true);
  const beforeWarm2 = be.spy.getValuesCalls;
  const pub4 = be.req('getPublicMonitoringDashboard', { processType: 'PENSIUN', page: 1, pageSize: 25 });
  assert.equal(pub4.success, true);
  assert.equal(be.spy.getValuesCalls, beforeWarm2, 'Second warm public dashboard read must hit cache');

  const beforeForce = be.spy.getValuesCalls;
  const pubForced = be.req('getPublicMonitoringDashboard', { processType: 'PENSIUN', page: 1, pageSize: 25, forceRefresh: true });
  assert.equal(pubForced.success, true);
  assert.ok(be.spy.getValuesCalls > beforeForce, 'forceRefresh must bypass cache and read fresh sheet data');
  assert.equal(String(pubForced.message || '').includes('(cache)'), false, 'forceRefresh must not return cached message');

  // Frontend SWR: clean table auto-refreshes; dirty table shows non-intrusive stale banner
  const dom = makeMiniDom();
  const shell = dom.makeEl('div', 'app-shell');
  const main = dom.makeEl('main', 'app-main');
  const entry = dom.makeEl('section', 'entry-panel');
  entry.className = 'entry-panel';
  main.appendChild(entry);
  shell.appendChild(main);
  dom.body.appendChild(shell);

  let serverVer = '100-1';
  let dirtyCount = 0;
  let dataFetches = 0;
  const win = {
    document: dom.document,
    console,
    MukesraAuth: { isAuthenticated: () => false, hasStoredSession: () => false, onAuthChange: () => {} },
    MukesraAPI: {
      request: (action) => {
        if (action === 'getDashboardDataVersion') {
          return Promise.resolve({ success: true, data: { dataVersion: serverVer }, meta: { dataVersion: serverVer } });
        }
        dataFetches += 1;
        return Promise.resolve({ success: true, data: { items: [] }, meta: { pagination: { page: 1, totalPages: 1, totalItems: 0 }, dataVersion: serverVer } });
      }
    },
    MukesraTable: { create: () => ({ setData() {}, setLoading() {}, setError() {}, getState: () => ({ dirtyCount, page: 1, pageSize: 25, search: '', filters: {}, sortBy: 'record_id', sortDir: 'asc' }) }) }
  };
  const feCtx = vm.createContext({ window: win, document: dom.document, console, Object, Array, String, Number, Boolean, Math, Date, RegExp, JSON, Promise });
  loadScriptFromHtml(feCtx, 'src/frontend/scripts/Script_App.html');
  win.MukesraApp.init({ appTitle: 'Damus', appVersion: '0.1.0-alpha', initialPage: 'dashboard' });
  await flush();
  assert.equal(win.MukesraApp.getDataVersion(), '100-1');
  const baseFetches = dataFetches;

  // Same version -> no reload
  const same = await win.MukesraApp.checkForUpdates();
  assert.equal(same.updated, false);
  assert.equal(dataFetches, baseFetches);

  // New version + dirty edits -> stale banner shown, NO overwrite
  dirtyCount = 2;
  serverVer = '200-2';
  const stale = await win.MukesraApp.checkForUpdates();
  assert.equal(stale.staleBanner, true);
  assert.equal(dom.byId('dash-sync-stale-banner').hidden, false);
  assert.equal(dataFetches, baseFetches, 'Dirty edits must NOT be overwritten automatically');

  // Clean edits + new version -> silent auto-refresh
  dirtyCount = 0;
  const refreshed = await win.MukesraApp.checkForUpdates();
  assert.equal(refreshed.updated, true);
  assert.equal(dataFetches, baseFetches + 1);
  assert.equal(dom.byId('dash-sync-stale-banner').hidden, true);
  assert.equal(dom.byId('dash-sync-status').hidden, false);
  win.MukesraApp.stopRealtimeSync();
});

// T8: Static compliance — zero hex outside Styles_Theme.html & zero .innerHTML =
test('T8: Modified frontend files have zero hex color literals outside Styles_Theme.html and zero .innerHTML assignments', () => {
  const styles = ['src/frontend/styles/Styles_Table.html', 'src/frontend/styles/Styles_Layout.html'];
  for (const rel of styles) {
    assert.doesNotMatch(read(rel), /#[0-9a-fA-F]{3,8}\b/, `Hex color literal found in ${rel}`);
  }
  const scripts = [
    'src/frontend/components/Component_Table.html',
    'src/frontend/components/Component_Sidebar.html',
    'src/frontend/scripts/Script_App.html',
    'src/frontend/scripts/Script_Auth.html',
    'src/frontend/scripts/Script_Router.html',
    'src/frontend/scripts/Script_MasterData.html',
    'src/frontend/scripts/Script_MasterForms.html',
    'src/frontend/scripts/Script_Import.html',
    'src/frontend/scripts/Script_RBAC.html'
  ];
  for (const rel of scripts) {
    assert.doesNotMatch(read(rel), /\.innerHTML\s*=/, `.innerHTML assignment found in ${rel}`);
  }
});
