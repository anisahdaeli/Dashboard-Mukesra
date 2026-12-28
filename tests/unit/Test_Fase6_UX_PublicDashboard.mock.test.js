'use strict';

/**
 * Pengujian otomatis Fase 6 UX Polish, Session Leak Fix, Detail 360° Pop-up, & Dashboard Publik Bertab:
 * - T1: Kolom freeze NIP & NAMA lebih ringkas, ellipsis + tooltip, dan toggle Lepas Freeze / Bekukan Kolom.
 * - T2: Mode Abaikan Error: badge aktif + jumlah baris, dan tombol Nonaktifkan Mode Abaikan Error (DISABLE_IGNORE_ERRORS).
 * - T3: Tombol Mulai Ulang Import (resetWizard) membersihkan state & error tanpa refresh browser.
 * - T4: Perbaikan kebocoran pesan error lintas akun (admin.data1 -> logout -> mukesra.koord).
 * - T5: Detail Pegawai 360° tampil sebagai modal card pop-up (scroll & swipe tabs) tanpa meninggalkan tabel belakang.
 * - T6: Mode belum login: endpoint getPublicMonitoringDashboard bebas NIP/No. HP/No. SK/dokumen, opsi mask NAMA,
 *       dan endpoint privat tetap ditolak AUTH_UNAUTHENTICATED.
 * - T7: Tab Dashboard Utama berurutan Pensiun -> Mutasi -> KP dengan cache per tab & kepatuhan statis.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const PW = 'DummyUxPublic!2026';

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

function makeBackend() {
  const sheets = new Map();
  const makeSheet = (name) => {
    const data = [];
    return {
      getName: () => name,
      getLastRow: () => data.length,
      getLastColumn: () => data.reduce((m, r) => Math.max(m, r.length), 0),
      setFrozenRows() {},
      hideSheet() {},
      deleteRows(startRow, count) { data.splice(startRow - 1, count); },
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
  const ctx = vm.createContext({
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
        return pat === 'yyyyMMdd'
          ? `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}`
          : `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
      }
    },
    console
  });
  for (const rel of BACKEND_FILES) vm.runInContext(read(rel), ctx, { filename: rel });
  ctx.initializeDatabase({ seedDummyUsers: true, dummyPassword: PW });
  ctx.ensureRolePermissionsSeeded();
  ctx.dbInsertRow('PERIODS', { period_id: 'PRD-2027-01', year: 2027, month: 1, quarter: 'Q1', semester: 'S1', label: 'Januari 2027', period_status: 'AKTIF' });
  const adminLogin = ctx.dispatchApiRequest({ action: 'loginUser', payload: { username: 'admin.data1', password: PW } });
  const adminTok = adminLogin.data.sessionToken;
  ctx.dispatchApiRequest({
    action: 'createMasterPegawai',
    sessionToken: adminTok,
    payload: { nip: '097001011995031001', nama: 'Budi Santoso Dummy', noHp: '081299990001', jabatan: 'Peneliti Dummy', unitKerja: 'Pusat Riset Alpha', lksdm: '2', instansiAsal: 'LIPI_DUMMY' }
  });
  ctx.dispatchApiRequest({
    action: 'createPensiun',
    sessionToken: adminTok,
    payload: { nip: '097001011995031001', jenisPemberhentian: 'BUP', tmtPensiun: '2027-01-15', noSkPensiun: 'SK-SECRET-001/2027' }
  });
  ctx.dispatchApiRequest({
    action: 'createMutasi',
    sessionToken: adminTok,
    payload: { nip: '097001011995031001', instansiPenerima: 'Kementerian Tujuan', tmtMutasi: '2027-01-20', skMutasiUrl: 'https://drive.google.com/secret-sk' }
  });
  ctx.dispatchApiRequest({
    action: 'createKP',
    sessionToken: adminTok,
    payload: { nip: '097001011995031001', jenisKp: 'Reguler', tmtKp: '2027-01-25', golonganLama: 'III/d', golonganBaru: 'IV/a', noSkKp: 'SK-KP-SECRET-001' }
  });
  return { ctx, adminTok };
}

function makeMockEl(byIdMap, tag, id = '') {
  const attrs = new Map();
  const listeners = new Map();
  const children = [];
  let _id = id;
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    get id() { return _id; },
    set id(val) {
      if (_id && byIdMap.get(_id) === this) byIdMap.delete(_id);
      _id = String(val || '');
      if (_id) byIdMap.set(_id, this);
    },
    className: '',
    hidden: false,
    disabled: false,
    checked: false,
    value: '',
    textContent: '',
    title: '',
    style: {},
    children,
    parentNode: null,
    get firstChild() { return children[0] || null; },
    appendChild(ch) { if (ch && typeof ch === 'object') ch.parentNode = this; children.push(ch); return ch; },
    insertBefore(ch, ref) {
      if (ch && typeof ch === 'object') ch.parentNode = this;
      const idx = children.indexOf(ref);
      if (idx === -1) children.push(ch);
      else children.splice(idx, 0, ch);
      return ch;
    },
    removeChild(ch) {
      const idx = children.indexOf(ch);
      if (idx !== -1) children.splice(idx, 1);
      if (ch && typeof ch === 'object') ch.parentNode = null;
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); },
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
    dispatchEvent(evt) { (listeners.get(evt.type) || []).forEach((fn) => fn(evt)); },
    click() { if (!this.disabled) this.dispatchEvent({ type: 'click', target: this }); },
    focus() {},
    contains(target) {
      if (target === this) return true;
      return children.some((c) => c && typeof c.contains === 'function' && c.contains(target));
    },
    querySelectorAll(sel) {
      const out = [];
      const match = (n) => {
        if (!n || !n.tagName) return false;
        if (sel.startsWith('.')) return String(n.className || '').split(/\s+/).includes(sel.slice(1));
        if (sel.startsWith('[')) {
          const m = sel.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
          if (!m) return false;
          const got = n.getAttribute(m[1]);
          return m[2] === undefined ? got !== null : got === m[2];
        }
        return n.tagName.toLowerCase() === sel.toLowerCase();
      };
      const walk = (n) => {
        (n.children || []).forEach((c) => {
          if (match(c)) out.push(c);
          walk(c);
        });
      };
      walk(this);
      return out;
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  };
  if (id) byIdMap.set(id, el);
  return el;
}

function collectAllIdsFromHtml(relPaths) {
  const ids = new Set();
  for (const rel of relPaths) {
    const html = read(rel);
    for (const m of html.matchAll(/id="([^"]+)"/g)) ids.add(m[1]);
  }
  return Array.from(ids);
}

function makeFullFrontend(backend) {
  const byId = new Map();
  const docListeners = new Map();
  const htmlFiles = [
    'src/frontend/Index.html',
    'src/frontend/components/Component_Navbar.html',
    'src/frontend/components/Component_Sidebar.html',
    'src/frontend/components/Component_Modal.html',
    'src/frontend/pages/Page_Login.html',
    'src/frontend/pages/Page_Users.html',
    'src/frontend/pages/Page_Pegawai.html',
    'src/frontend/pages/Page_Pensiun.html',
    'src/frontend/pages/Page_Mutasi.html',
    'src/frontend/pages/Page_KP.html',
    'src/frontend/pages/Page_Import.html'
  ];
  for (const id of collectAllIdsFromHtml(htmlFiles)) makeMockEl(byId, 'div', id);
  ['page-pegawai-section', 'page-pegawai-detail-section', 'page-pensiun-section',
    'page-mutasi-section', 'page-mutasi-input-section', 'page-kp-section', 'page-kp-input-section',
    'page-import-section', 'rbac-users-section', 'auth-login-section', 'ui-modal-backdrop',
    'import-ignore-errors-active-box', 'import-ignore-errors-bar'].forEach((id) => {
    if (byId.has(id)) byId.get(id).hidden = true;
  });

  const apiCalls = [];
  const storage = new Map();
  const fakeStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k)
  };
  const ctx = vm.createContext({
    document: {
      getElementById: (id) => byId.get(id) || null,
      querySelector: (sel) => (sel === '#app-main > .entry-panel' ? (byId.get('entry-panel') || null) : null),
      createElement: (tag) => makeMockEl(byId, tag),
      createTextNode: (t) => ({ nodeType: 3, textContent: String(t || '') }),
      addEventListener: (type, fn) => { if (!docListeners.has(type)) docListeners.set(type, []); docListeners.get(type).push(fn); },
      dispatchEvent: (evt) => { (docListeners.get(evt.type) || []).forEach((fn) => fn(evt)); },
      readyState: 'complete'
    },
    localStorage: fakeStorage,
    sessionStorage: fakeStorage,
    google: {
      script: {
        run: {
          withSuccessHandler(ok) {
            return {
              withFailureHandler(fail) {
                return {
                  apiRequest(env) {
                    apiCalls.push({ action: env.action, hasToken: Boolean(env.sessionToken) });
                    try { ok(backend.dispatchApiRequest(env)); } catch (e) { fail(e); }
                  }
                };
              }
            };
          }
        }
      }
    },
    Promise,
    setTimeout: () => 1,
    clearTimeout() {},
    console
  });
  ctx.window = ctx;
  if (!byId.has('entry-panel')) makeMockEl(byId, 'section', 'entry-panel');
  const scriptFiles = [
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
    'src/frontend/scripts/Script_Import.html',
    'src/frontend/scripts/Script_App.html'
  ];
  for (const rel of scriptFiles) {
    const m = read(rel).match(/<script>([\s\S]*)<\/script>/);
    if (m) vm.runInContext(m[1], ctx, { filename: rel });
  }
  ctx.MukesraApp.init({ appTitle: 'Dashboard Mukesra BRIN', appVersion: '0.2.0-dev', initialPage: 'dashboard' });
  return { win: ctx, byId, apiCalls };
}

const flush = () => new Promise((r) => setTimeout(r, 15));

test('T1: Compact freeze columns (NIP & NAMA), ellipsis/tooltip, and freeze toggle work', () => {
  const css = read('src/frontend/styles/Styles_Table.html');
  assert.match(css, /\.ui-table__col--sticky-no[\s\S]*width:\s*2\.65rem/);
  assert.match(css, /\.ui-table__col--sticky-nip[\s\S]*width:\s*9\.75rem/);
  assert.match(css, /\.ui-table__col--sticky-nip[\s\S]*text-overflow:\s*ellipsis/);
  assert.match(css, /\.ui-table__col--sticky-nama[\s\S]*width:\s*9\.5rem/);
  assert.match(css, /\.ui-table--unfrozen/);
  assert.match(css, /\.ui-table--public-no-nip/);
  assert.equal(findHexTokens(css).length, 0);

  const { ctx } = makeBackend();
  const { win, byId } = makeFullFrontend(ctx);
  const toggleBtn = byId.get('pegawai-btn-toggle-freeze');
  assert.ok(toggleBtn);
  const tbl = byId.get('pegawai-table');
  toggleBtn.click();
  assert.match(tbl.className, /ui-table--unfrozen/);
  toggleBtn.click();
  assert.ok(!tbl.className.includes('ui-table--unfrozen'));
});

test('T2: Ignore Errors active badge shows count and DISABLE_IGNORE_ERRORS reverts invalid rows to SKIP', async () => {
  const { ctx, adminTok } = makeBackend();
  const prev = ctx.dispatchApiRequest({
    action: 'importPreview',
    sessionToken: adminTok,
    payload: {
      processType: 'MUTASI',
      sources: [{
        sourceId: 'S1',
        fileName: 'mut-err.xlsx',
        sourceMode: 'PRIMARY',
        headers: ['NIP', 'NAMA', 'INSTANSI PENERIMA', 'TMT MUTASI'],
        totalDataRows: 2,
        rows: [
          { excelRowNumber: 2, values: { NIP: '197501012000031001', NAMA: 'Valid Satu', 'INSTANSI PENERIMA': 'BRIN Tujuan', 'TMT MUTASI': '2027-02-01' } },
          { excelRowNumber: 3, values: { NIP: '197502022000031002', NAMA: 'Tanpa TMT', 'INSTANSI PENERIMA': 'BRIN Tujuan', 'TMT MUTASI': '' } }
        ]
      }],
      mappings: { S1: { NIP: 'nip', NAMA: 'nama', 'INSTANSI PENERIMA': 'instansi_penerima', 'TMT MUTASI': 'tmt_mutasi' } }
    }
  });
  assert.equal(prev.success, true);
  const importId = prev.data.importId;

  const ignored = ctx.dispatchApiRequest({
    action: 'resolveImportConflicts',
    sessionToken: adminTok,
    payload: { importId, resolutions: [], bulkAction: 'IGNORE_ERRORS_IMPORT_ALL' }
  });
  assert.equal(ignored.success, true);
  assert.equal(ignored.data.ignoreErrorsMode, true);
  assert.equal(ignored.data.summary.ignoredErrorsCount, 1);

  const disabled = ctx.dispatchApiRequest({
    action: 'resolveImportConflicts',
    sessionToken: adminTok,
    payload: { importId, resolutions: [], bulkAction: 'DISABLE_IGNORE_ERRORS' }
  });
  assert.equal(disabled.success, true);
  assert.equal(disabled.data.ignoreErrorsMode, false);
  assert.equal(disabled.data.summary.ignoredErrorsCount, 0);
  const invalidRow = Array.from(disabled.data.items).find((x) => x.nip === '197502022000031002');
  assert.equal(invalidRow.decision, 'SKIP');
});

test('T3 & T4: Reset wizard clears state without reload & logout/login prevents session error leak', async () => {
  const { ctx } = makeBackend();
  const { win, byId } = makeFullFrontend(ctx);
  await flush();

  await win.MukesraAuth.login('admin.data1', PW);
  await flush();

  // Simulasikan error upload pada admin.data1 + toast terbuka
  byId.get('import-step1-error').textContent = 'File "undangan-natal.pdf" ditolak: hanya format .xlsx yang didukung.';
  byId.get('import-step1-error').hidden = false;
  win.MukesraToast.error('Upload gagal');
  assert.equal(win.MukesraToast.getActiveCount(), 1);

  // Logout -> Login sebagai mukesra.koord -> TIDAK ADA error / toast lama tersisa
  await win.MukesraAuth.logout();
  await flush();
  assert.equal(byId.get('import-step1-error').textContent, '');
  assert.equal(byId.get('import-step1-error').hidden, true);
  assert.equal(win.MukesraToast.getActiveCount(), 0);

  await win.MukesraAuth.login('mukesra.koord', PW);
  await flush();
  assert.equal(byId.get('import-step1-error').textContent, '');
  assert.equal(byId.get('import-step1-error').hidden, true);

  // Reset wizard button returns to step 1 cleanly without reload
  await win.MukesraImport.resetWizard({ confirm: false, silent: true });
  assert.equal(win.MukesraImport.getStateSnapshot().step, 1);
  assert.equal(win.MukesraImport.getStateSnapshot().sourceCount, 0);
});

test('T5: Detail Pegawai 360° opens as modal pop-up with tabs & swipe without hiding underlying table', async () => {
  const { ctx } = makeBackend();
  const { win, byId } = makeFullFrontend(ctx);
  await flush();
  await win.MukesraAuth.login('admin.data1', PW);
  await flush();

  const pensiunSec = byId.get('page-pensiun-section');
  win.MukesraRouter.navigate('pensiun');
  await flush();
  assert.equal(pensiunSec.hidden, false);

  await win.MukesraMasterData.openPegawaiDetail({ nip: '097001011995031001' });
  await flush();
  const modal = byId.get('page-pegawai-detail-section');
  assert.equal(modal.hidden, false, 'Detail 360° harus tampil sebagai overlay modal');
  assert.equal(pensiunSec.hidden, false, 'Tabel di belakang modal tidak boleh tertutup/berpindah halaman');

  // Swipe / tab switching
  win.MukesraMasterData.switchDetailTab('pensiun');
  assert.equal(byId.get('pegawai-detail-panel-pensiun').hidden, false);
  assert.equal(byId.get('pegawai-detail-panel-ringkasan').hidden, true);

  // Touch swipe kiri -> berpindah ke mutasi
  const modalBody = byId.get('pegawai-detail-modal-body');
  modalBody.dispatchEvent({ type: 'touchstart', touches: [{ clientX: 220, clientY: 100 }] });
  modalBody.dispatchEvent({ type: 'touchend', changedTouches: [{ clientX: 100, clientY: 105 }] });
  assert.equal(byId.get('pegawai-detail-panel-mutasi').hidden, false);

  // Escape menutup modal tanpa menghilangkan tabel belakang
  win.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(modal.hidden, true);
  assert.equal(pensiunSec.hidden, false);
});

test('T6: Unauthenticated public dashboard backend strictly omits NIP, No. HP, No. SK, documents & supports PUBLIC_MASK_NAMA', () => {
  const { ctx } = makeBackend();

  // Endpoint privat wajib tetap ditolak tanpa login
  const privDenied = ctx.dispatchApiRequest({ action: 'getPensiunList', sessionToken: null, payload: {} });
  assert.equal(privDenied.success, false);
  assert.equal(privDenied.errors[0].code, 'AUTH_UNAUTHENTICATED');

  const detailDenied = ctx.dispatchApiRequest({ action: 'getPegawaiDetail', sessionToken: null, payload: { nip: '097001011995031001' } });
  assert.equal(detailDenied.success, false);
  assert.equal(detailDenied.errors[0].code, 'AUTH_UNAUTHENTICATED');

  // Endpoint publik mengembalikan progres tim tanpa field sensitif
  for (const proc of ['PENSIUN', 'MUTASI', 'KP']) {
    const pub = ctx.dispatchApiRequest({ action: 'getPublicMonitoringDashboard', sessionToken: null, payload: { processType: proc } });
    assert.equal(pub.success, true);
    assert.equal(pub.data.publicMode, true);
    assert.equal(pub.data.kpi.totalAll, 3);
    assert.equal(Array.from(pub.data.items).length, 1);

    const rawJson = JSON.stringify(pub.data);
    assert.ok(!rawJson.includes('097001011995031001'), `${proc}: NIP bocor di payload publik!`);
    assert.ok(!rawJson.includes('081299990001'), `${proc}: No. HP bocor di payload publik!`);
    assert.ok(!rawJson.includes('SK-SECRET-001'), `${proc}: No. SK Pensiun bocor di payload publik!`);
    assert.ok(!rawJson.includes('secret-sk'), `${proc}: URL dokumen Mutasi bocor di payload publik!`);
    assert.ok(!rawJson.includes('SK-KP-SECRET-001'), `${proc}: No. SK KP bocor di payload publik!`);
    const forbiddenKeys = ['nip', 'no_hp', 'email', 'no_sk_pensiun', 'no_sk_kp', 'sk_mutasi_url', 'sk_kp_url', 'evidenceRef', 'documentUrl', 'verifiedBy'];
    const item = pub.data.items[0];
    for (const fk of forbiddenKeys) {
      assert.equal(Object.prototype.hasOwnProperty.call(item, fk), false, `${proc}: key ${fk} tidak boleh ada`);
    }
  }

  // Pencarian dengan NIP di mode publik tidak boleh membocorkan hasil berdasarkan NIP
  const nipSearch = ctx.dispatchApiRequest({ action: 'getPublicMonitoringDashboard', sessionToken: null, payload: { processType: 'PENSIUN', search: '097001011995031001' } });
  assert.equal(nipSearch.data.items.length, 0);

  // Aktifkan PUBLIC_MASK_NAMA -> nama tersamar sebagian
  ctx.dbInsertRow('CONFIG', { config_key: 'PUBLIC_MASK_NAMA', config_value: 'true', description: 'Mask nama publik' });
  ctx.invalidateDbReferenceCache('CONFIG');
  const masked = ctx.dispatchApiRequest({ action: 'getPublicMonitoringDashboard', sessionToken: null, payload: { processType: 'PENSIUN' } });
  assert.equal(masked.data.nameMasked, true);
  assert.equal(masked.data.items[0].nama, 'B*** S*** D***');
});

test('T7: Public & authenticated tabbed dashboard order is Pensiun -> Mutasi -> KP with caching & zero hex/innerHTML', async () => {
  const { ctx } = makeBackend();
  const { win, byId, apiCalls } = makeFullFrontend(ctx);
  await flush();

  // Default belum login -> dashboard publik aktif, tab Pensiun default, tombol Login terlihat
  assert.equal(byId.get('app-shell').getAttribute('data-public-mode'), 'true');
  assert.equal(byId.get('navbar-login-btn').hidden, false);
  assert.equal(byId.get('dashboard-workspace').hidden, false);
  assert.equal(byId.get('auth-login-section').hidden, true);
  const tabBtns = byId.get('dashboard-process-tabs').querySelectorAll('button');
  assert.deepEqual(tabBtns.map((b) => b.textContent), ['Master Pensiun', 'Master Mutasi', 'Master KP']);
  assert.equal(byId.get('dash-panel-pensiun').hidden, false);
  assert.equal(byId.get('dash-panel-mutasi').hidden, true);

  // Switch ke Mutasi lalu kembali ke Pensiun -> tab Pensiun tidak memanggil API ulang (cached)
  const callsBeforeMut = apiCalls.length;
  await win.MukesraApp.switchDashboardTab('mutasi');
  await flush();
  assert.equal(byId.get('dash-panel-mutasi').hidden, false);
  const callsAfterMut = apiCalls.length;
  assert.ok(callsAfterMut > callsBeforeMut);

  await win.MukesraApp.switchDashboardTab('pensiun');
  await flush();
  assert.equal(apiCalls.length, callsAfterMut, 'Kembali ke tab yang sudah dimuat harus instan dari cache');

  // Klik tombol Login -> overlay login muncul; klik Kembali -> kembali ke dashboard publik
  win.MukesraApp.openLoginOverlay();
  assert.equal(byId.get('auth-login-section').hidden, false);
  assert.equal(byId.get('dashboard-workspace').hidden, true);
  win.MukesraApp.closeLoginOverlay();
  assert.equal(byId.get('auth-login-section').hidden, true);
  assert.equal(byId.get('dashboard-workspace').hidden, false);

  // Audit kepatuhan statis
  for (const cssRel of ['src/frontend/styles/Styles_Table.html', 'src/frontend/styles/Styles_Import.html', 'src/frontend/styles/Styles_Layout.html']) {
    assert.equal(findHexTokens(read(cssRel)).length, 0, `Hex ditemukan di ${cssRel}`);
  }
  for (const jsRel of ['src/frontend/scripts/Script_App.html', 'src/frontend/scripts/Script_MasterData.html', 'src/frontend/scripts/Script_Import.html']) {
    assert.ok(!/\.innerHTML\s*=/.test(read(jsRel)), `innerHTML dilarang di ${jsRel}`);
  }
});
