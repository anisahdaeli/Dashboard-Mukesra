'use strict';

/**
 * Integrasi Fase 11 — Penutupan Kebocoran Jalur/Sesi, RAM Store, Sheets API v4,
 * Matrix 2D Cache + Partisi, onEdit Sync, 1-RPC Bootstrap, & Smart Dataset.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createFase11Harness } = require('./_Fase11_Harness');

const ROOT = path.resolve(__dirname, '../..');
const readRel = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const stripScriptTags = (html) => html.replace(/<\/?script[^>]*>/gi, '');

function makeMockEl(id = '', tag = 'div') {
  const attrs = {};
  const listeners = {};
  const classes = new Set();
  const el = {
    id,
    tagName: tag.toUpperCase(),
    hidden: false,
    disabled: false,
    value: '',
    textContent: '',
    className: '',
    style: {},
    parentNode: null,
    nextSibling: null,
    children: [],
    get firstChild() { return this.children[0] || null; },
    classList: {
      add: (...cs) => cs.forEach((c) => classes.add(c)),
      remove: (...cs) => cs.forEach((c) => classes.delete(c)),
      contains: (c) => classes.has(c),
      toggle: (c, force) => {
        const on = force === undefined ? !classes.has(c) : Boolean(force);
        if (on) classes.add(c); else classes.delete(c);
        return on;
      }
    },
    setAttribute: (k, v) => { attrs[k] = String(v); },
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    addEventListener: (ev, fn) => {
      listeners[ev] = listeners[ev] || [];
      listeners[ev].push(fn);
    },
    appendChild: (child) => {
      child.parentNode = el;
      el.children.push(child);
      return child;
    },
    removeChild: (child) => {
      const idx = el.children.indexOf(child);
      if (idx !== -1) el.children.splice(idx, 1);
      child.parentNode = null;
      return child;
    },
    insertBefore: (child, ref) => {
      child.parentNode = el;
      const idx = el.children.indexOf(ref);
      if (idx === -1) el.children.push(child);
      else el.children.splice(idx, 0, child);
      return child;
    },
    querySelectorAll: () => []
  };
  return el;
}

test('RL-1: Backend mengunci Pusat Monitoring Kinerja eksklusif untuk 6 role VERIFIKATOR_*', () => {
  const h = createFase11Harness();
  const nonVerifiers = ['superadmin.dev', 'admin.data1', 'mukesra.koord'];
  for (const uname of nonVerifiers) {
    const tok = h.loginAs(uname).sessionToken;
    const rSum = h.callApi('getActivityMonitoring', {}, { sessionToken: tok });
    assert.equal(rSum.success, false, `${uname} harus ditolak getActivityMonitoring`);
    assert.equal(rSum.errors[0].code, 'RBAC_FORBIDDEN');

    const rLog = h.callApi('getTeamPerformanceLogs', {}, { sessionToken: tok });
    assert.equal(rLog.success, false, `${uname} harus ditolak getTeamPerformanceLogs`);
    assert.equal(rLog.errors[0].code, 'RBAC_FORBIDDEN');
  }

  // Publik wajib ditolak
  assert.equal(h.callApi('getActivityMonitoring', {}, { sessionToken: null }).success, false);
  assert.equal(h.callApi('getTeamPerformanceLogs', {}, { sessionToken: null }).success, false);

  // Verifikator BMNP diizinkan dengan cakupan OWN_TEAM
  const bmnpTok = h.loginAs('bmnp.verif1').sessionToken;
  const okSum = h.callApi('getActivityMonitoring', {}, { sessionToken: bmnpTok });
  assert.equal(okSum.success, true);
  assert.equal(okSum.data.scope, 'OWN_TEAM');
  assert.equal(okSum.data.ownTeamCode, 'BMNP');

  const okLog = h.callApi('getTeamPerformanceLogs', { teamCode: 'INSPEKTORAT' }, { sessionToken: bmnpTok });
  assert.equal(okLog.success, true);
  assert.equal(okLog.data.scope, 'OWN_TEAM');
  assert.equal(okLog.data.teamCode, 'BMNP');
});

test('RL-2: Simulasi logout BMNP -> login Admin & sebaliknya menutup kebocoran route, DOM, URL history, & RAM Store', () => {
  const elements = new Map();
  const ids = [
    'app-shell', 'dashboard-workspace', 'router-module-view',
    'rbac-users-section', 'monitoring-page-root', 'page-verification-section',
    'app-main', 'auth-login-section', 'auth-cancel-login'
  ];
  for (const id of ids) elements.set(id, makeMockEl(id));
  const entryPanel = makeMockEl('', 'section');
  entryPanel.className = 'entry-panel';

  const historyCalls = [];
  let currentAuth = {
    authenticated: true,
    user: { userId: 'USR-BMNP', username: 'bmnp.verif1', roleCode: 'VERIFIKATOR_BMNP', teamCode: 'BMNP' },
    role: { roleCode: 'VERIFIKATOR_BMNP', roleName: 'Verifikator BMNP' },
    menus: [
      { menuId: 'dashboard', page: 'dashboard', title: 'Dashboard Utama' },
      { menuId: 'team-monitoring', page: 'team-monitoring', title: 'Pusat Monitoring Kinerja' }
    ]
  };

  const sandbox = {
    console,
    Date,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    JSON,
    Promise,
    setTimeout,
    clearTimeout,
    document: {
      getElementById: (id) => elements.get(id) || null,
      createElement: (tag) => makeMockEl('', tag),
      querySelector: (sel) => (sel === '#app-main > .entry-panel' ? entryPanel : null),
      querySelectorAll: () => []
    },
    google: {
      script: {
        history: {
          replace: (_s, params) => historyCalls.push({ op: 'replace', page: params && params.page }),
          push: (_s, params) => historyCalls.push({ op: 'push', page: params && params.page })
        }
      }
    }
  };
  sandbox.window = sandbox;
  sandbox.MukesraAuth = {
    isAuthenticated: () => currentAuth.authenticated,
    getCurrentUser: () => currentAuth.user,
    getCurrentRole: () => currentAuth.role,
    getAllowedMenus: () => currentAuth.menus
  };
  sandbox.MukesraSidebar = { setActivePage: () => {} };
  sandbox.MukesraNavbar = { setPageMeta: () => {} };
  sandbox.MukesraToast = { warning: () => {} };

  vm.createContext(sandbox);
  vm.runInContext(stripScriptTags(readRel('src/frontend/scripts/Script_Store.html')), sandbox);
  vm.runInContext(stripScriptTags(readRel('src/frontend/scripts/Script_Router.html')), sandbox);

  // Daftarkan route team-monitoring dengan custom canAccess yang sengaja permissive (uji guard strict AND)
  sandbox.MukesraRouter.registerRoute('team-monitoring', {
    title: 'Pusat Monitoring Kinerja',
    canAccess: () => true,
    render: (c) => {
      c.hidden = false;
      elements.get('monitoring-page-root').hidden = false;
    }
  });
  sandbox.MukesraRouter.registerRoute('verification', {
    title: 'Verifikasi Dokumen',
    canAccess: () => true,
    render: (c) => {
      c.hidden = false;
      elements.get('page-verification-section').hidden = false;
    }
  });

  // BMNP masuk ke team-monitoring & mengisi RAM Store
  sandbox.MukesraStore.syncContext({ epoch: 1, userId: 'USR-BMNP', roleCode: 'VERIFIKATOR_BMNP' });
  sandbox.MukesraStore.set('monitoring', 'sum:ALL', { own: true });
  assert.equal(sandbox.MukesraRouter.canAccessPage('team-monitoring'), true);
  assert.equal(sandbox.MukesraRouter.canAccessPage('verification'), false);
  const bmnpNav = sandbox.MukesraRouter.navigate('team-monitoring');
  assert.equal(bmnpNav.allowed, true);
  assert.equal(elements.get('monitoring-page-root').hidden, false);

  // Logout -> reset total router & store
  sandbox.MukesraStore.clearAll();
  sandbox.MukesraRouter.resetToDefault();
  assert.equal(sandbox.MukesraStore.countEntries(), 0);
  assert.equal(elements.get('monitoring-page-root').hidden, true);
  assert.equal(sandbox.MukesraRouter.getCurrentPage(), 'dashboard');
  assert.equal(historyCalls[historyCalls.length - 1].page, 'dashboard');

  // Login sebagai ADMIN — meski custom canAccess mengembalikan true, team-monitoring WAJIB ditolak
  currentAuth = {
    authenticated: true,
    user: { userId: 'USR-ADMIN', username: 'admin.data1', roleCode: 'ADMIN', teamCode: '' },
    role: { roleCode: 'ADMIN', roleName: 'Admin Data' },
    menus: [
      { menuId: 'dashboard', page: 'dashboard', title: 'Dashboard Utama' },
      { menuId: 'verification', page: 'verification', title: 'Verifikasi Dokumen' },
      { menuId: 'team-monitoring', page: 'team-monitoring', title: 'Injected Leak' }
    ]
  };
  sandbox.MukesraStore.syncContext({ epoch: 2, userId: 'USR-ADMIN', roleCode: 'ADMIN' });
  assert.equal(sandbox.MukesraRouter.canAccessPage('team-monitoring'), false, 'ADMIN wajib diblokir dari team-monitoring');
  assert.equal(sandbox.MukesraRouter.canAccessPage('verification'), true, 'ADMIN boleh membuka verification');
  const leakAttempt = sandbox.MukesraRouter.navigate('team-monitoring');
  assert.equal(leakAttempt.allowed, false);
  assert.equal(leakAttempt.code, 'RBAC_FORBIDDEN');
  assert.equal(elements.get('monitoring-page-root').hidden, true);

  // Verifikasi reverse: ADMIN buka verification -> logout -> BMNP login
  assert.equal(sandbox.MukesraRouter.navigate('verification').allowed, true);
  assert.equal(elements.get('page-verification-section').hidden, false);
  sandbox.MukesraRouter.resetToDefault();
  currentAuth = {
    authenticated: true,
    user: { userId: 'USR-BMNP', username: 'bmnp.verif1', roleCode: 'VERIFIKATOR_BMNP', teamCode: 'BMNP' },
    role: { roleCode: 'VERIFIKATOR_BMNP', roleName: 'Verifikator BMNP' },
    menus: [
      { menuId: 'dashboard', page: 'dashboard', title: 'Dashboard Utama' },
      { menuId: 'team-monitoring', page: 'team-monitoring', title: 'Pusat Monitoring Kinerja' }
    ]
  };
  assert.equal(sandbox.MukesraRouter.canAccessPage('verification'), false);
  assert.equal(elements.get('page-verification-section').hidden, true);
});

test('RL-3: sessionEpoch membatalkan respons async usang & Script_Store murni RAM (tanpa web storage)', () => {
  const storeCode = stripScriptTags(readRel('src/frontend/scripts/Script_Store.html'))
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  assert.equal(/\blocalStorage\b/.test(storeCode), false);
  assert.equal(/\bsessionStorage\b/.test(storeCode), false);
  assert.equal(/\bindexedDB\b/i.test(storeCode), false);
  assert.equal(/\.innerHTML\s*=/.test(storeCode), false);
  assert.equal(/#[0-9a-f]{3,8}\b/i.test(storeCode), false);

  const apiCode = readRel('src/frontend/scripts/Script_API.html');
  assert.ok(apiCode.includes('SESSION_SUPERSEDED'), 'Script_API wajib menolak response dari epoch lama');
  assert.ok(apiCode.includes('bumpSessionEpoch'), 'Script_API wajib mengekspor bumpSessionEpoch');

  const codeGs = readRel('src/backend/core/Code.gs');
  assert.ok(codeGs.includes('function onEdit(e)'), 'Code.gs wajib memiliki trigger ringan onEdit(e)');
  assert.ok(codeGs.includes('handleSpreadsheetManualEditSync'), 'onEdit wajib mendelegasikan ke DB_Repository');
  assert.equal(/\b(SpreadsheetApp|DriveApp|CacheService|LockService|PropertiesService|Session|ScriptApp)\b/.test(codeGs.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')), false);
});

function pushSheetObjects(sheetMock, objs) {
  const headers = sheetMock._data[0];
  for (const obj of objs) {
    sheetMock._data.push(headers.map((col) => (obj[col] === undefined ? '' : obj[col])));
  }
}

test('PF-1: Matrix 2D Cache + Partisi + Sheets API v4 batchGet (fallback aman) + onEdit data_version sync', () => {
  const h = createFase11Harness();
  const { ctx } = h;
  const adminTok = h.loginAs('admin.data1').sessionToken;
  h.callApi('activateWorkPeriod', { scopeType: 'MONTH', year: 2027, month: 4 }, { sessionToken: adminTok });

  // Seed 505 baris MASTER_PENSIUN + 3.030 baris VERIFICATION_RECORDS langsung ke mock sheet
  const penObjs = [];
  const verObjs = [];
  const teams = ['BMNP', 'INSPEKTORAT', 'BPK', 'PUSDATIN', 'BKPUK', 'BAGIAN_GAJI'];
  for (let i = 1; i <= 505; i++) {
    const recId = `PEN-2027-04-${String(i).padStart(4, '0')}`;
    const nip = `19800101200501${String(1000 + i)}`;
    penObjs.push({
      record_id: recId,
      pegawai_id: `PEG-${i}`,
      period_id: 'PRD-2027-04',
      nip,
      nama: `Pegawai Uji ${i}`,
      no_hp: `08120000${String(i).padStart(4, '0')}`,
      unit_kerja: `Unit Kerja ${i % 10}`,
      instansi_asal: 'BRIN',
      jenis_pemberhentian: 'BUP',
      tmt_pensiun: '2027-04-01',
      lksdm: '1',
      no_sk_pensiun: `SK-${i}`,
      record_status: 'AKTIF',
      is_deleted: false,
      version: 1
    });
    for (let t = 0; t < teams.length; t++) {
      verObjs.push({
        verification_id: `VER-${recId}-${teams[t]}`,
        record_id: recId,
        process_type: 'PENSIUN',
        period_id: 'PRD-2027-04',
        team_code: teams[t],
        is_checked: false,
        fulfillment_method: '',
        active_document_id: '',
        document_url: '',
        needs_revision: false,
        derived_status: 'BELUM_DIVERIFIKASI',
        verification_notes: `Catatan rahasia ${teams[t]} #${i}`,
        version: 1
      });
    }
  }
  pushSheetObjects(h.sheets.get('MASTER_PENSIUN'), penObjs);
  pushSheetObjects(h.sheets.get('VERIFICATION_RECORDS'), verObjs);
  ctx.invalidateDbSheetCache('MASTER_PENSIUN');
  ctx.invalidateDbSheetCache('VERIFICATION_RECORDS');

  // Uji dbWarmSheetsBatch dengan mock Sheets API v4 (1 batchGet call)
  let batchGetCalls = 0;
  ctx.Sheets = {
    Spreadsheets: {
      Values: {
        batchGet: (_id, opts) => {
          batchGetCalls += 1;
          const ranges = (opts && opts.ranges) || [];
          return {
            valueRanges: ranges.map((r) => {
              const parts = String(r).split('!');
              const sheetName = parts[0].replace(/'/g, '');
              const isDataOnly = parts[1] && /^A2\b/i.test(parts[1]);
              const sm = h.sheets.get(sheetName);
              const rows = sm ? (isDataOnly ? sm._data.slice(1) : sm._data) : [];
              return {
                range: r,
                values: rows.map((row) => row.slice())
              };
            })
          };
        }
      }
    }
  };

  h.resetStats();
  const warmApi = ctx.dbWarmSheetsBatch(['MASTER_PENSIUN', 'VERIFICATION_RECORDS'], { forceRefresh: true });
  assert.equal(warmApi.source, 'SHEETS_API_V4_BATCHGET');
  assert.equal(batchGetCalls, 1, 'dbWarmSheetsBatch wajib memakai 1 panggilan Sheets API v4 batchGet');

  // Warm read kedua dari CacheService harus 0 panggilan batchGet & 0 getValues
  const beforeVer = ctx.dbFindVerificationsByProcess('PENSIUN');
  assert.equal(beforeVer.length, 3030, 'Seluruh 3.030 baris VERIFICATION_RECORDS PENSIUN harus terbaca');
  assert.equal(batchGetCalls, 1, 'Pembacaan ulang wajib berasal dari cache partisi/matriks');
  assert.equal(h.stats.getValuesCalls, 0, 'Warm read wajib 0 panggilan SpreadsheetApp.getValues()');

  // Fallback aman saat Sheets API tidak tersedia
  delete ctx.Sheets;
  const warmFallback = ctx.dbWarmSheetsBatch(['MASTER_PENSIUN'], { forceRefresh: true });
  assert.equal(warmFallback.source, 'SPREADSHEET_APP_FALLBACK');

  // Uji onEdit trigger sync: core sheet menaikkan data_version, AUDIT_LOG diabaikan
  const vBefore = ctx.getGlobalDataVersion_();
  const resIgnore = ctx.handleSpreadsheetManualEditSync({
    range: { getSheet: () => ({ getName: () => 'AUDIT_LOG' }) }
  });
  assert.equal(resIgnore.synced, false);
  assert.equal(ctx.getGlobalDataVersion_(), vBefore);

  const resCore = ctx.handleSpreadsheetManualEditSync({
    range: { getSheet: () => ({ getName: () => 'MASTER_PENSIUN' }) }
  });
  assert.equal(resCore.synced, true);
  assert.notEqual(ctx.getGlobalDataVersion_(), vBefore);
});

test('PF-2: 1-RPC getWorkspaceBootstrap & Smart Dataset meredaksi data untuk Verifikator & Publik', () => {
  const h = createFase11Harness();
  const adminTok = h.loginAs('admin.data1').sessionToken;
  const bmnpTok = h.loginAs('bmnp.verif1').sessionToken;

  h.callApi('activateWorkPeriod', { scopeType: 'MONTH', year: 2027, month: 4 }, { sessionToken: adminTok });
  const cr = h.callApi('createPensiun', {
    nip: '197501012000011001',
    nama: 'Budi Rahasia',
    no_hp: '081299998888',
    tmt_pensiun: '2027-04-01',
    jenis_pemberhentian: 'BUP',
    no_sk_pensiun: 'SK-PRIV-001',
    unit_kerja: 'Biro SDM',
    periodId: 'PRD-2027-04'
  }, { sessionToken: adminTok, periodId: 'PRD-2027-04' });
  assert.equal(cr.success, true);

  // Simpan catatan & URL privat pada INSPEKTORAT (tim lain) sesuai header sheet
  pushSheetObjects(h.sheets.get('VERIFICATION_RECORDS'), [{
    verification_id: 'VER-PRIV-INSP',
    record_id: cr.data.record.record_id,
    process_type: 'PENSIUN',
    period_id: 'PRD-2027-04',
    team_code: 'INSPEKTORAT',
    is_checked: true,
    fulfillment_method: 'LINK_DRIVE',
    active_document_id: 'DOC-INSP-SECRET',
    document_url: 'https://drive.google.com/file/d/SECRET_INSP/view',
    needs_revision: false,
    derived_status: 'TERVERIFIKASI',
    verification_notes: 'Catatan rahasia Inspektorat',
    version: 1
  }]);
  h.ctx.invalidateDbSheetCache('VERIFICATION_RECORDS');

  // Bootstrap sebagai VERIFIKATOR_BMNP
  const bootBmnp = h.callApi('getWorkspaceBootstrap', { periodId: 'PRD-2027-04' }, { sessionToken: bmnpTok });
  assert.equal(bootBmnp.success, true);
  assert.equal(bootBmnp.data.mode, 'AUTH');
  assert.ok(bootBmnp.data.initialTab && bootBmnp.data.initialTab.smartDataset);
  assert.equal(bootBmnp.data.initialTab.smartDataset.enabled, true);
  const bmnpItem = bootBmnp.data.initialTab.smartDataset.items[0];
  assert.equal(bmnpItem.no_hp, undefined, 'no_hp wajib di-redaksi dari smartDataset Verifikator');
  const inspView = bmnpItem.verifications && bmnpItem.verifications.INSPEKTORAT;
  if (inspView) {
    assert.equal(inspView.notes || '', '', 'Catatan tim lain wajib kosong bagi Verifikator BMNP');
    assert.equal(inspView.documentUrl || '', '', 'URL Drive tim lain wajib kosong bagi Verifikator BMNP');
    assert.equal(inspView.activeDocumentId || '', '', 'ID dokumen tim lain wajib kosong bagi Verifikator BMNP');
  }

  // Bootstrap sebagai Publik (tanpa token)
  const bootPub = h.callApi('getWorkspaceBootstrap', { periodId: 'PRD-2027-04' }, { sessionToken: null });
  assert.equal(bootPub.success, true);
  assert.equal(bootPub.data.mode, 'PUBLIC');
  assert.equal(bootPub.data.unreadCount, 0);
  const pubSd = bootPub.data.initialTab.smartDataset;
  assert.equal(pubSd.enabled, true);
  const pubItem = pubSd.items[0];
  assert.equal(pubItem.nip, undefined, 'Publik dilarang menerima NIP');
  assert.equal(pubItem.no_hp, undefined, 'Publik dilarang menerima No. HP');
  assert.equal(pubItem.no_sk_pensiun, undefined, 'Publik dilarang menerima No. SK');
});
