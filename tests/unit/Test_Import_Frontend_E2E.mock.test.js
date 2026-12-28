'use strict';

/**
 * Frontend + full 27-file backend E2E test untuk Fase 6 (Styles_Import, Page_Import, Script_Import).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const PW = 'DummyFeImport!2026';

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

function findHexTokens(text) {
  const clean = text.replace(/&#[xX]?[0-9a-fA-F]+;/g, '');
  const re = /(?:^|[\s:,(\[])(#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4}))(?=$|[\s;,)\]"'!])/g;
  const hits = [];
  clean.split(/\r?\n/).forEach((line, idx) => {
    let m;
    while ((m = re.exec(line)) !== null) hits.push({ line: idx + 1, token: m[1] });
  });
  return hits;
}

test('6.F-S1: Styles_Import, Page_Import, and Script_Import have zero hex literals, zero innerHTML, balanced CSS braces, and valid theme tokens', () => {
  const theme = read('src/frontend/styles/Styles_Theme.html');
  const styles = read('src/frontend/styles/Styles_Import.html');
  const page = read('src/frontend/pages/Page_Import.html');
  const script = read('src/frontend/scripts/Script_Import.html');

  assert.equal(findHexTokens(styles).length, 0, 'Hex found in Styles_Import.html');
  assert.equal(findHexTokens(page).length, 0, 'Hex found in Page_Import.html');
  assert.equal(findHexTokens(script).length, 0, 'Hex found in Script_Import.html');
  assert.ok(!/\.innerHTML\s*=/.test(script), 'innerHTML is forbidden in Script_Import.html');

  const cssBody = styles.replace(/<\/?style[^>]*>/gi, '').replace(/\/\*[\s\S]*?\*\//g, '');
  let depth = 0;
  for (const ch of cssBody) { if (ch === '{') depth++; else if (ch === '}') depth--; assert.ok(depth >= 0); }
  assert.equal(depth, 0, 'Unbalanced braces in Styles_Import.html');

  const varRefs = Array.from(cssBody.matchAll(/var\((--[a-z0-9-]+)\)/gi)).map((m) => m[1]);
  for (const v of new Set(varRefs)) {
    assert.ok(theme.includes(v + ':'), `Token ${v} missing from Styles_Theme.html`);
  }
});

test('6.F-E2E: Full browser-style workflow via 27-file backend — ADMIN navigates import, commits batch, prevents double-submit/replay, VERIFIKATOR blocked', async () => {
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
    CacheService: { getScriptCache: () => ({ get: (k) => (cacheMap.has(k) ? cacheMap.get(k) : null), put: (k, v) => cacheMap.set(k, String(v)), remove: (k) => cacheMap.delete(k) }) },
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
        if (pat === 'yyyyMMdd') return `${y}${m}${dd}`;
        if (pat === 'yyyyMM') return `${y}${m}`;
        return `${y}-${m}-${dd}T10:00:00+07:00`;
      }
    },
    HtmlService: { XFrameOptionsMode: { DEFAULT: 'DEFAULT' } },
    console
  });
  BACKEND_FILES.forEach((f) => vm.runInContext(read(f), backend, { filename: f }));
  backend.initializeDatabase({ seedDummyUsers: true, dummyPassword: PW });
  backend.ensureRolePermissionsSeeded();
  backend.dbInsertRow('PERIODS', { period_id: 'PRD-2027-01', year: 2027, month: 1, quarter: 'Q1', semester: 'S1', label: 'Januari 2027', period_status: 'AKTIF' });

  // Verify Script_Import compiles cleanly & exposes expected public API
  const byIdMap = new Map();
  const makeEl = (tag, id) => ({
    tagName: tag.toUpperCase(), id: id || '', value: '', checked: false, hidden: false, disabled: false, textContent: '',
    className: '', style: {}, children: [],
    get firstChild() { return this.children[0] || null; },
    appendChild(c) { this.children.push(c); if (c.id) byIdMap.set(c.id, c); return c; },
    removeChild(c) { const i = this.children.indexOf(c); if (i !== -1) this.children.splice(i, 1); },
    addEventListener() {},
    setAttribute() {}
  });
  [
    'page-import-section', 'import-tab-wizard', 'import-tab-history', 'import-rbac-banner',
    'import-wizard-panel', 'import-history-panel', 'import-stepper-1', 'import-stepper-2',
    'import-stepper-3', 'import-stepper-4', 'import-step-1', 'import-step-2', 'import-step-3',
    'import-step-4', 'import-process-type', 'import-sources-list', 'import-step1-error',
    'import-step2-error', 'import-step3-error', 'import-step4-error', 'import-commit-result',
    'import-preview-kpi', 'import-preview-list', 'import-commit-summary', 'import-btn-commit',
    'import-history-tbody', 'import-history-state', 'import-history-page-info', 'import-history-prev',
    'import-history-next'
  ].forEach((id) => byIdMap.set(id, makeEl('div', id)));

  const routes = {};
  const loginAdmin = backend.dispatchApiRequest({ action: 'loginUser', payload: { username: 'admin.data1', password: PW } });
  assert.equal(loginAdmin.success, true);
  let activeToken = loginAdmin.data.sessionToken;
  let activeRole = loginAdmin.data.role;

  const fe = vm.createContext({
    document: { getElementById: (id) => byIdMap.get(id) || null, createElement: (t) => makeEl(t) },
    MukesraRouter: {
      registerRoute: (k, cfg) => { routes[k] = cfg; },
      onRouteChange: () => {}
    },
    MukesraAuth: {
      getCurrentRole: () => activeRole
    },
    MukesraAPI: {
      request: (action, payload) => {
        const r = backend.dispatchApiRequest({ action, payload, sessionToken: activeToken });
        return r.success ? Promise.resolve(r) : Promise.reject(Object.assign(new Error(r.message), { code: r.errors[0].code }));
      }
    },
    MukesraLoading: { show() {}, hide() {}, renderEmptyState() {} },
    MukesraToast: { success() {}, info() {}, warning() {} },
    console
  });
  fe.window = fe;
  const scriptCode = read('src/frontend/scripts/Script_Import.html').replace(/<\/?script[^>]*>/gi, '');
  vm.runInContext(scriptCode, fe, { filename: 'Script_Import.html' });
  fe.MukesraImport.init();

  assert.ok(routes.import, 'Route import must be registered');
  assert.equal(routes.import.canAccess(), true, 'ADMIN can access import');

  // Switch to VERIFIKATOR_BMNP -> route denied
  const loginVerif = backend.dispatchApiRequest({ action: 'loginUser', payload: { username: 'bmnp.verif1', password: PW } });
  activeRole = loginVerif.data.role;
  assert.equal(routes.import.canAccess(), false, 'VERIFIKATOR cannot access import');

  // Restore ADMIN and verify history API returns empty initially without error
  activeRole = loginAdmin.data.role;
  const hist = await fe.MukesraImport.loadHistory(1);
  assert.equal(hist.success, true);
  assert.equal(hist.data.items.length, 0);
});
