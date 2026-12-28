'use strict';

/**
 * Unit & integration test mock untuk perbaikan lanjutan Fase 6 (100% data dummy):
 * - D.1a: Lookup Database Master Pegawai otomatis pada import Master Pensiun + label DB Pegawai + read-only DB.
 * - D.1b: NIP tidak ditemukan di Master Pegawai tidak crash & menghasilkan status informatif.
 * - D.1c: Prioritas 1. PRIMARY -> 2. PENDUKUNG -> 3. DB Master Pegawai + override eksplisit DB-only.
 * - D.1d: Lookup Database Master Pegawai pada Master Mutasi & Master KP + metadata preset API.
 * - D.2a: Component_Table.html markDirty() update in-place tanpa recreate .ui-table-viewport (scrollLeft/scrollTop tetap).
 * - D.2b: MukesraScrollState.preserve() & Script_Import moveSource() + integritas zero-hex & zero-innerHTML.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const PW = 'DummyDbLookup!2026';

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

function makeBackendHarness() {
  const sheets = new Map();
  const makeSheet = (name) => {
    const data = [];
    return {
      getName: () => name,
      getLastRow: () => data.length,
      getLastColumn: () => data.reduce((m, r) => Math.max(m, r.length), 0),
      setFrozenRows() {},
      hideSheet() {},
      deleteRows(startRow, count) {
        data.splice(startRow - 1, count);
      },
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
  BACKEND_FILES.forEach((f) => vm.runInContext(read(f), ctx, { filename: f }));
  ctx.initializeDatabase({ seedDummyUsers: true, dummyPassword: PW });
  ctx.ensureRolePermissionsSeeded();
  ctx.dbInsertRow('PERIODS', { period_id: 'PRD-2027-01', year: 2027, month: 1, quarter: 'Q1', semester: 'S1', label: 'Januari 2027', period_status: 'AKTIF' });
  ctx.dbInsertRow('MASTER_PEGAWAI', {
    pegawai_id: 'PEG-DUMMY-001',
    nip: '001970010119950311',
    nama: 'Pegawai Master Dummy Satu',
    no_hp: '081299990001',
    jabatan: 'Peneliti Madya (Dummy)',
    pangkat_golongan: 'Pembina / IVa',
    instansi_asal: 'LIPI_DUMMY',
    unit_kerja: 'Pusat Riset Dummy',
    lksdm: '3',
    is_active: true,
    version: 1
  });

  const call = (action, payload = {}, sessionToken = null) =>
    ctx.dispatchApiRequest({ action, payload, sessionToken });
  const login = (username) => {
    const res = call('loginUser', { username, password: PW });
    assert.equal(res.success, true, `Login failed for ${username}`);
    return res.data.sessionToken;
  };
  return { ctx, call, login };
}

test('D.1a: PENSIUN import fills empty fields from MASTER_PEGAWAI with DB Pegawai tag without modifying MASTER_PEGAWAI', () => {
  const { ctx, call, login } = makeBackendHarness();
  const admin = login('admin.data1');

  const metaRes = call('listImportMappingPresets', { processType: 'PENSIUN' }, admin);
  assert.equal(metaRes.success, true);
  assert.equal(metaRes.data.dbPegawaiSourceId, '__DB_MASTER_PEGAWAI__');
  assert.equal(metaRes.data.masterPegawaiLookupMap.PENSIUN.unit_kerja, 'unit_kerja');

  const src = {
    sourceId: 'SRC-PSN',
    sourceRole: 'NOMINATIF_PENSIUN',
    sourceMode: 'PRIMARY',
    priorityOrder: 1,
    fileName: 'pensiun_minimal.xlsx',
    sheetName: 'Sheet1',
    headerRow: 1,
    headers: ['NIP', 'JENIS_PEMBERHENTIAN', 'TMT_PENSIUN'],
    rows: [
      { excelRowNumber: 2, values: { NIP: '001970010119950311', JENIS_PEMBERHENTIAN: 'BUP', TMT_PENSIUN: '2027-01-01' } }
    ]
  };
  const mappings = {
    'SRC-PSN': { NIP: 'nip', JENIS_PEMBERHENTIAN: 'jenis_pemberhentian', TMT_PENSIUN: 'tmt_pensiun' }
  };

  // Required field 'nama' is not in Excel — satisfied by useMasterPegawaiLookup: true.
  const prev = call('importPreview', {
    processType: 'PENSIUN',
    importMode: 'INITIAL',
    useMasterPegawaiLookup: true,
    sources: [src],
    mappings
  }, admin);
  assert.equal(prev.success, true);
  assert.equal(prev.data.useMasterPegawaiLookup, true);
  assert.equal(prev.data.summary.dbPegawaiEnrichedCount, 1);
  assert.equal(prev.data.summary.dbPegawaiNotFoundCount, 0);

  const item = prev.data.items[0];
  assert.equal(item.nip, '001970010119950311');
  assert.equal(item.dbPegawaiLookupStatus, 'MATCHED_ENRICHED');
  assert.equal(item.incomingValues.nama, 'Pegawai Master Dummy Satu');
  assert.equal(item.incomingValues.no_hp, '081299990001');
  assert.equal(item.incomingValues.instansi_asal, 'LIPI_DUMMY');
  assert.equal(item.incomingValues.unit_kerja, 'Pusat Riset Dummy');
  assert.equal(item.incomingValues.lksdm, '3');

  const unitDiff = item.fieldDiffs.find((d) => d.field === 'unit_kerja');
  assert.ok(unitDiff);
  assert.equal(unitDiff.sourceTag, 'DB Pegawai');

  // Verify MASTER_PEGAWAI untouched after commit.
  const beforePeg = ctx.dbFindById('MASTER_PEGAWAI', 'PEG-DUMMY-001', { useCache: false });
  const commit = call('importCommit', { importId: prev.data.importId, confirmToken: 'TEST-DB-LOOKUP-PSN' }, admin);
  assert.equal(commit.success, true);
  assert.ok(commit.data.summaryNotes.includes('DbPegawaiEnriched=1'));
  const afterPeg = ctx.dbFindById('MASTER_PEGAWAI', 'PEG-DUMMY-001', { useCache: false });
  assert.equal(afterPeg.nama, beforePeg.nama);
  assert.equal(afterPeg.version, beforePeg.version);
});

test('D.1b: NIP missing from MASTER_PEGAWAI does not crash and returns NOT_FOUND_IN_MASTER_PEGAWAI', () => {
  const { call, login } = makeBackendHarness();
  const admin = login('admin.data1');

  const prev = call('importPreview', {
    processType: 'PENSIUN',
    importMode: 'INITIAL',
    useMasterPegawaiLookup: true,
    sources: [{
      sourceId: 'SRC-MISS',
      sourceRole: 'NOMINATIF_PENSIUN',
      sourceMode: 'PRIMARY',
      priorityOrder: 1,
      fileName: 'pensiun_missing.xlsx',
      sheetName: 'Sheet1',
      headerRow: 1,
      headers: ['NIP', 'NAMA', 'JENIS_PEMBERHENTIAN', 'TMT_PENSIUN'],
      rows: [
        { excelRowNumber: 2, values: { NIP: '198801012015011099', NAMA: 'Pegawai Luar DB', JENIS_PEMBERHENTIAN: 'APS', TMT_PENSIUN: '2027-01-01' } }
      ]
    }],
    mappings: {
      'SRC-MISS': { NIP: 'nip', NAMA: 'nama', JENIS_PEMBERHENTIAN: 'jenis_pemberhentian', TMT_PENSIUN: 'tmt_pensiun' }
    }
  }, admin);
  assert.equal(prev.success, true);
  assert.equal(prev.data.summary.dbPegawaiNotFoundCount, 1);
  const item = prev.data.items[0];
  assert.equal(item.dbPegawaiLookupStatus, 'NOT_FOUND_IN_MASTER_PEGAWAI');
  assert.ok(item.policyNotes.some((n) => n.includes('belum ada di Master Pegawai')));
});

test('D.1c: Priority PRIMARY > PENDUKUNG > DB Pegawai, and explicit DB-only fieldSourcePrefs override', () => {
  const { call, login } = makeBackendHarness();
  const admin = login('admin.data1');

  const prev = call('importPreview', {
    processType: 'PENSIUN',
    importMode: 'INITIAL',
    useMasterPegawaiLookup: true,
    fieldSourcePrefs: {
      unit_kerja: ['__DB_MASTER_PEGAWAI__']
    },
    sources: [
      {
        sourceId: 'SRC-P',
        sourceRole: 'NOMINATIF_PENSIUN',
        sourceMode: 'PRIMARY',
        priorityOrder: 1,
        fileName: 'pensiun_p.xlsx',
        sheetName: 'S1',
        headerRow: 1,
        headers: ['NIP', 'NAMA', 'JENIS_PEMBERHENTIAN', 'TMT_PENSIUN', 'UNIT_KERJA'],
        rows: [
          { excelRowNumber: 2, values: { NIP: '001970010119950311', NAMA: 'Nama Dari Primary', JENIS_PEMBERHENTIAN: 'BUP', TMT_PENSIUN: '2027-01-01', UNIT_KERJA: 'Unit Excel Yang Di-override' } }
        ]
      },
      {
        sourceId: 'SRC-S',
        sourceRole: 'EKS_INSTANSI',
        sourceMode: 'PENDUKUNG',
        priorityOrder: 2,
        fileName: 'pendukung.xlsx',
        sheetName: 'S1',
        headerRow: 1,
        headers: ['NIP', 'INSTANSI_ASAL'],
        rows: [
          { excelRowNumber: 2, values: { NIP: '001970010119950311', INSTANSI_ASAL: 'BPPT_PENDUKUNG' } }
        ]
      }
    ],
    mappings: {
      'SRC-P': { NIP: 'nip', NAMA: 'nama', JENIS_PEMBERHENTIAN: 'jenis_pemberhentian', TMT_PENSIUN: 'tmt_pensiun', UNIT_KERJA: 'unit_kerja' },
      'SRC-S': { NIP: 'nip', INSTANSI_ASAL: 'instansi_asal' }
    }
  }, admin);
  assert.equal(prev.success, true);
  const item = prev.data.items[0];
  assert.equal(item.incomingValues.nama, 'Nama Dari Primary'); // PRIMARY beats DB Pegawai
  assert.equal(item.incomingValues.instansi_asal, 'BPPT_PENDUKUNG'); // PENDUKUNG beats DB Pegawai
  assert.equal(item.incomingValues.unit_kerja, 'Pusat Riset Dummy'); // Explicit DB-only override wins
  assert.equal(item.incomingValues.lksdm, '3'); // Empty in files -> filled from DB Pegawai
  assert.equal(item.incomingValues.no_hp, '081299990001'); // Empty in files -> filled from DB Pegawai
});

test('D.1d: MUTASI & KP lookup jabatan, unit_kerja_existing, golongan_lama from MASTER_PEGAWAI', () => {
  const { call, login } = makeBackendHarness();
  const admin = login('admin.data1');

  const prevMut = call('importPreview', {
    processType: 'MUTASI',
    importMode: 'INITIAL',
    useMasterPegawaiLookup: true,
    sources: [{
      sourceId: 'SRC-MUT', sourceRole: 'MUTASI_EXCEL', sourceMode: 'PRIMARY', priorityOrder: 1,
      fileName: 'mutasi_min.xlsx', sheetName: 'S1', headerRow: 1,
      headers: ['NIP', 'INSTANSI_PENERIMA', 'TMT_MUTASI'],
      rows: [{ excelRowNumber: 2, values: { NIP: '001970010119950311', INSTANSI_PENERIMA: 'Kemenkeu Dummy', TMT_MUTASI: '2027-01-15' } }]
    }],
    mappings: { 'SRC-MUT': { NIP: 'nip', INSTANSI_PENERIMA: 'instansi_penerima', TMT_MUTASI: 'tmt_mutasi' } }
  }, admin);
  assert.equal(prevMut.success, true);
  const mutItem = prevMut.data.items[0];
  assert.equal(mutItem.incomingValues.nama, 'Pegawai Master Dummy Satu');
  assert.equal(mutItem.incomingValues.jabatan, 'Peneliti Madya (Dummy)');
  assert.equal(mutItem.incomingValues.unit_kerja_existing, 'Pusat Riset Dummy');
  assert.equal(mutItem.incomingValues.instansi_asal, 'LIPI_DUMMY');
  assert.equal(mutItem.incomingValues.lksdm, '3');

  const prevKp = call('importPreview', {
    processType: 'KP',
    importMode: 'INITIAL',
    useMasterPegawaiLookup: true,
    sources: [{
      sourceId: 'SRC-KP', sourceRole: 'KP_EXCEL', sourceMode: 'PRIMARY', priorityOrder: 1,
      fileName: 'kp_min.xlsx', sheetName: 'S1', headerRow: 1,
      headers: ['NIP', 'TMT_KP', 'GOLONGAN_BARU'],
      rows: [{ excelRowNumber: 2, values: { NIP: '001970010119950311', TMT_KP: '2027-01-01', GOLONGAN_BARU: 'Pembina Tk I / IVb' } }]
    }],
    mappings: { 'SRC-KP': { NIP: 'nip', TMT_KP: 'tmt_kp', GOLONGAN_BARU: 'golongan_baru' } }
  }, admin);
  assert.equal(prevKp.success, true);
  const kpItem = prevKp.data.items[0];
  assert.equal(kpItem.incomingValues.nama, 'Pegawai Master Dummy Satu');
  assert.equal(kpItem.incomingValues.jabatan, 'Peneliti Madya (Dummy)');
  assert.equal(kpItem.incomingValues.golongan_lama, 'Pembina / IVa');
  assert.equal(kpItem.incomingValues.unit_kerja, 'Pusat Riset Dummy');
});

function makeScrollableDom() {
  const byIdMap = new Map();
  function matchSimple(el, sel) {
    sel = sel.trim();
    if (sel.startsWith('.')) return el.className.split(/\s+/).includes(sel.slice(1));
    const attrM = sel.match(/^\[([a-z-]+)(?:="([^"]*)")?\]$/i);
    if (attrM) {
      const val = el.getAttribute(attrM[1]);
      return attrM[2] === undefined ? val !== null : val === attrM[2];
    }
    return el.tagName === sel.toUpperCase();
  }
  function makeEl(tag) {
    const el = {
      tagName: String(tag).toUpperCase(),
      id: '',
      type: '',
      value: '',
      checked: false,
      hidden: false,
      disabled: false,
      textContent: '',
      className: '',
      scrollLeft: 0,
      scrollTop: 0,
      style: {},
      parentNode: null,
      children: [],
      attrs: {},
      listeners: {},
      get firstChild() { return this.children[0] || null; },
      setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') { this.id = String(v); byIdMap.set(this.id, this); } },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
      appendChild(c) {
        if (c.parentNode) {
          const idx = c.parentNode.children.indexOf(c);
          if (idx !== -1) c.parentNode.children.splice(idx, 1);
        }
        c.parentNode = this;
        this.children.push(c);
        return c;
      },
      insertBefore(node, ref) {
        if (node.parentNode) {
          const old = node.parentNode.children.indexOf(node);
          if (old !== -1) node.parentNode.children.splice(old, 1);
        }
        const i = this.children.indexOf(ref);
        node.parentNode = this;
        if (i === -1) this.children.push(node); else this.children.splice(i, 0, node);
        return node;
      },
      removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; return c; },
      addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); },
      contains(target) {
        if (target === this) return true;
        return this.children.some((c) => c.contains(target));
      },
      querySelectorAll(sel) {
        const parts = sel.split(',').map((s) => s.trim());
        const out = [];
        const walk = (n) => {
          for (const c of n.children) {
            if (parts.some((p) => matchSimple(c, p))) out.push(c);
            walk(c);
          }
        };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    };
    return el;
  }
  const document = {
    activeElement: null,
    createElement: makeEl,
    createTextNode: (t) => ({ tagName: '#TEXT', textContent: String(t), children: [], parentNode: null, contains: () => false }),
    getElementById: (id) => byIdMap.get(id) || null
  };
  return { document, makeEl };
}

test('D.2a: Component_Table.markDirty() updates DOM in-place without recreating .ui-table-viewport or resetting scrollLeft/scrollTop', () => {
  const { document, makeEl } = makeScrollableDom();
  const scriptSrc = read('src/frontend/components/Component_Table.html').replace(/^<script>|<\/script>\s*$/g, '');
  let lastScrollTo = null;
  const rafQueue = [];
  const win = {
    document,
    scrollX: 0,
    scrollY: 320,
    scrollTo: (x, y) => { lastScrollTo = [x, y]; win.scrollX = x; win.scrollY = y; },
    requestAnimationFrame: (fn) => rafQueue.push(fn),
    setTimeout: () => 0
  };
  win.window = win;
  vm.runInNewContext(scriptSrc, win);

  const container = makeEl('div');
  const table = win.MukesraTable.create(container, {
    tableId: 'tbl-scroll-test',
    rows: win.MukesraTable.getSampleMasterDataset(),
    roleCode: 'SUPER_ADMIN',
    periodStatus: 'AKTIF'
  });

  const vpBefore = container.querySelector('.ui-table-viewport');
  assert.ok(vpBefore);
  vpBefore.scrollLeft = 850;
  vpBefore.scrollTop = 120;

  table.markDirty('PSN-202701-0001', 'BMNP', { isChecked: true });

  const vpAfter = container.querySelector('.ui-table-viewport');
  assert.equal(vpAfter, vpBefore, 'Viewport node must NOT be recreated on cell edit');
  assert.equal(vpAfter.scrollLeft, 850);
  assert.equal(vpAfter.scrollTop, 120);

  const dirtySlot = container.querySelector('.ui-table-dirty-slot');
  assert.ok(dirtySlot && dirtySlot.children.length === 1);
  assert.ok(dirtySlot.children[0].children[0].textContent.includes('1 perubahan belum disimpan'));

  // Full render (e.g. setSort / setData) also preserves scroll via MukesraScrollState.
  table.setSort('nama', 'asc');
  assert.equal(container.querySelector('.ui-table-viewport').scrollLeft, 850);
  assert.equal(container.querySelector('.ui-table-viewport').scrollTop, 120);
  assert.deepEqual(lastScrollTo, [0, 320]);
  while (rafQueue.length) rafQueue.shift()();
  assert.equal(container.querySelector('.ui-table-viewport').scrollLeft, 850);
});

test('D.2b: Styles integrity (zero hex outside theme) & zero innerHTML in modified frontend scripts', () => {
  const hexRe = /(?:^|[\s:,(\[])(#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4}))(?=$|[\s;,)\]"'!])/g;
  for (const styleRel of ['src/frontend/styles/Styles_Table.html', 'src/frontend/styles/Styles_Import.html']) {
    const html = read(styleRel);
    for (const line of html.split(/\r?\n/)) {
      assert.equal(hexRe.test(line), false, `Forbidden hex color in ${styleRel}: ${line}`);
    }
  }
  for (const scriptRel of [
    'src/frontend/components/Component_Table.html',
    'src/frontend/scripts/Script_Import.html',
    'src/frontend/scripts/Script_MasterData.html',
    'src/frontend/scripts/Script_MasterForms.html',
    'src/frontend/scripts/Script_RBAC.html'
  ]) {
    const src = read(scriptRel);
    assert.equal(/\.innerHTML\s*=/.test(src), false, `Forbidden innerHTML assignment in ${scriptRel}`);
  }
});
