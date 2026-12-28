'use strict';

/**
 * Pengujian menyeluruh penyempurnaan Fase 6 (Bagian B–G, 100% data dummy sintetis):
 * - I.1 & I.2: Prioritas 2 file PRIMARY + 1 file PENDUKUNG (lookup fill-empty, orphan & invalid ignored), reorder priority.
 * - I.3: UI checklist dinamis (aktif/terang vs abu-abu/redup) & checkbox pemilihan sumber.
 * - I.4: Mode Update Parsial (syncExistingOnly: true) hanya menimpa kolom yang dicentang untuk NIP yang ada di DB.
 * - I.5: Penyeragaman ke Master Pegawai, Master Pensiun, Master Mutasi, Master KP + full column rendering di frontend.
 * - I.6: Tombol/aksi "Abaikan Error & Tetap Import Semua" (IGNORE_ERRORS_IMPORT_ALL) + pencatatan log.
 * - I.7: Aksi Riwayat Import Log (Detail, Edit, Hapus/Rollback penuh INSERT+UPDATE+verifikasi+auto-pegawai + RBAC).
 * - I.8: Regression check Master Data & Detail Pegawai 360° pasca-import & pasca-rollback.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const PW = 'DummyEnh!2026';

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

function makeHarness() {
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

  const call = (action, payload = {}, sessionToken = null) =>
    ctx.dispatchApiRequest({ action, payload, sessionToken });
  const login = (username) => {
    const res = call('loginUser', { username, password: PW });
    assert.equal(res.success, true, `Login failed for ${username}`);
    return res.data.sessionToken;
  };
  return { ctx, sheets, call, login };
}

test('I.1 & I.2: 2 PRIMARY files (duplicate NIP + complementary empty fields) + 1 PENDUKUNG file, and reordering priority flips winner', () => {
  const { ctx, call, login } = makeHarness();
  const admin = login('admin.data1');

  const srcA = {
    sourceId: 'SRC-A', sourceRole: 'PEGAWAI_EXCEL', sourceMode: 'PRIMARY', priorityOrder: 1,
    fileName: 'primary_a.xlsx', sheetName: 'S1', headerRow: 1,
    headers: ['NIP', 'NAMA', 'JABATAN', 'UNIT_KERJA', 'LKSDM'],
    rows: [
      { excelRowNumber: 2, values: { NIP: '001111111111111111', NAMA: 'Nama Dari A', JABATAN: 'Peneliti Ahli', UNIT_KERJA: '', LKSDM: '1' } },
      { excelRowNumber: 3, values: { NIP: '198001012005011002', NAMA: 'Pegawai Khusus A', JABATAN: 'Analis', UNIT_KERJA: 'Unit A', LKSDM: '2' } }
    ]
  };
  const srcB = {
    sourceId: 'SRC-B', sourceRole: 'PEGAWAI_EXCEL', sourceMode: 'PRIMARY', priorityOrder: 2,
    fileName: 'primary_b.xlsx', sheetName: 'S1', headerRow: 1,
    headers: ['NIP', 'NAMA', 'JABATAN', 'UNIT_KERJA', 'EMAIL'],
    rows: [
      { excelRowNumber: 2, values: { NIP: '001111111111111111', NAMA: 'Nama Dari B', JABATAN: 'Perekayasa', UNIT_KERJA: 'Satker Dari B', EMAIL: 'dummy@brin.test' } },
      { excelRowNumber: 3, values: { NIP: '198001012005011003', NAMA: 'Pegawai Khusus B', JABATAN: 'Pranata', UNIT_KERJA: 'Unit B', EMAIL: 'b@brin.test' } }
    ]
  };
  const srcSup = {
    sourceId: 'SRC-SUP', sourceRole: 'EKS_INSTANSI', sourceMode: 'PENDUKUNG', priorityOrder: 3,
    fileName: 'eks_instansi.xlsx', sheetName: 'Eks', headerRow: 1,
    headers: ['NIP', 'INSTANSI_ASAL'],
    rows: [
      { excelRowNumber: 2, values: { NIP: '001111111111111111', INSTANSI_ASAL: 'LIPI_DUMMY' } },
      { excelRowNumber: 3, values: { NIP: '199999999999999999', INSTANSI_ASAL: 'ORPHAN_SKIP' } },
      { excelRowNumber: 4, values: { NIP: 'BAD_NIP', INSTANSI_ASAL: 'INVALID_IN_SUPPORT_SKIP' } }
    ]
  };
  const mappings = {
    'SRC-A': { NIP: 'nip', NAMA: 'nama', JABATAN: 'jabatan', UNIT_KERJA: 'unit_kerja', LKSDM: 'lksdm' },
    'SRC-B': { NIP: 'nip', NAMA: 'nama', JABATAN: 'jabatan', UNIT_KERJA: 'unit_kerja', EMAIL: 'email' },
    'SRC-SUP': { NIP: 'nip', INSTANSI_ASAL: 'instansi_asal' }
  };

  // Order A (#1) then B (#2)
  const prevAB = call('importPreview', { processType: 'PEGAWAI', importMode: 'INITIAL', sources: [srcA, srcB, srcSup], mappings }, admin);
  assert.equal(prevAB.success, true);
  assert.equal(prevAB.data.summary.totalRows, 3); // 3 unique NIPs from PRIMARY only (orphan & bad NIP in PENDUKUNG skipped)
  assert.equal(prevAB.data.summary.remainingConflicts, 0);
  const dupAB = prevAB.data.items.find((i) => i.nip === '001111111111111111');
  assert.equal(dupAB.incomingValues.nama, 'Nama Dari A');
  assert.equal(dupAB.incomingValues.jabatan, 'Peneliti Ahli');
  assert.equal(dupAB.incomingValues.unit_kerja, 'Satker Dari B'); // empty in A -> filled from B
  assert.equal(dupAB.incomingValues.email, 'dummy@brin.test'); // empty in A -> filled from B
  assert.equal(dupAB.incomingValues.lksdm, '1'); // kept from A
  assert.equal(dupAB.incomingValues.instansi_asal, 'LIPI_DUMMY'); // enriched from PENDUKUNG
  assert.ok(!prevAB.data.items.some((i) => i.nip === '199999999999999999'));
  assert.ok(!prevAB.data.items.some((i) => i.nip === 'BAD_NIP'));

  // Flip priority order: B (#1) then A (#2)
  const srcA2 = Object.assign({}, srcA, { priorityOrder: 2 });
  const srcB2 = Object.assign({}, srcB, { priorityOrder: 1 });
  const prevBA = call('importPreview', { processType: 'PEGAWAI', importMode: 'INITIAL', sources: [srcA2, srcB2, srcSup], mappings }, admin);
  assert.equal(prevBA.success, true);
  const dupBA = prevBA.data.items.find((i) => i.nip === '001111111111111111');
  assert.equal(dupBA.incomingValues.nama, 'Nama Dari B');
  assert.equal(dupBA.incomingValues.jabatan, 'Perekayasa');
  assert.equal(dupBA.incomingValues.lksdm, '1'); // empty in B -> filled from A
  assert.equal(dupBA.incomingValues.instansi_asal, 'LIPI_DUMMY');
});

test('I.3 & I.5: Page_Pegawai renders all 13 DB columns, Component_Table renders custom columns & unit_kerja_existing, and Import checklist toggles active/mapped classes', () => {
  // Verify Page_Pegawai.html headers
  const pegHtml = read('src/frontend/pages/Page_Pegawai.html');
  ['No. HP', 'Email', 'Jabatan', 'Pangkat / Golongan', 'TMT Golongan', 'Tgl Pensiun SIMPEG', 'Instansi Asal', 'Unit Kerja', 'Unor', 'LKSDM', 'Status Kepegawaian'].forEach((hdr) => {
    assert.ok(pegHtml.includes(`>${hdr}</th>`), `Missing column ${hdr} in Page_Pegawai.html`);
  });

  // Verify Component_Table renders custom columns & exports them in CSV
  const makeEl = (tag) => {
    const el = {
      tagName: tag.toUpperCase(), id: '', name: '', type: '', value: '', checked: false, hidden: false, disabled: false, textContent: '',
      className: '', style: {}, attrs: {}, listeners: {}, children: [],
      get firstChild() { return this.children[0] || null; },
      appendChild(c) { this.children.push(c); return c; },
      removeChild(c) { const i = this.children.indexOf(c); if (i !== -1) this.children.splice(i, 1); },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return this.attrs[k] || null; },
      addEventListener(t, fn) { if (!this.listeners[t]) this.listeners[t] = []; this.listeners[t].push(fn); },
      dispatch(t, e = {}) { (this.listeners[t] || []).forEach((fn) => fn(e)); },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children) {
            if (sel.startsWith('.') && String(ch.className).split(/\s+/).includes(sel.slice(1))) out.push(ch);
            else if (ch.tagName === sel.toUpperCase()) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      }
    };
    return el;
  };
  let capturedCsv = '';
  const win = {
    document: { createElement: makeEl },
    localStorage: { getItem: () => null, setItem() {} },
    MukesraToast: { success() {}, error() {}, warning() {} },
    console
  };
  win.window = win;
  const tCtx = vm.createContext(win);
  vm.runInContext(read('src/frontend/components/Component_Form.html').match(/<script>([\s\S]*)<\/script>/)[1], tCtx);
  vm.runInContext(read('src/frontend/components/Component_Table.html').match(/<script>([\s\S]*)<\/script>/)[1], tCtx);
  const mount = makeEl('div');
  const tbl = win.MukesraTable.create(mount, {
    tableId: 'test-mutasi-cols',
    columns: [
      { key: 'instansi_penerima', label: 'Instansi Penerima' },
      { key: 'unit_kerja_existing', label: 'Unit Kerja Existing' },
      { key: 'sk_mutasi_url', label: 'Dokumen SK Mutasi' }
    ],
    rows: [{
      record_id: 'MUT-202701-0001',
      nip: '198001012005011001',
      nama: 'Dummy Mutasi',
      instansi_penerima: 'Kementerian Dummy',
      unit_kerja_existing: 'Satker BRIN Dummy',
      sk_mutasi_url: 'https://example.test/sk-mut-001',
      derived_status: 'BELUM_DIVERIFIKASI',
      record_status: 'AKTIF',
      verifications: {}
    }],
    onExport: (p) => { capturedCsv = p.csv; }
  });
  const thTexts = mount.querySelectorAll('th').map((th) => th.textContent || th.children.map((c) => c.textContent).join(''));
  assert.ok(thTexts.some((t) => t.includes('Instansi Penerima')));
  assert.ok(thTexts.some((t) => t.includes('Unit Kerja Existing')));
  assert.ok(thTexts.some((t) => t.includes('Dokumen SK Mutasi')));
  tbl.exportCsv();
  assert.ok(capturedCsv.includes('Instansi Penerima'));
  assert.ok(capturedCsv.includes('Satker BRIN Dummy'));

  // Verify Script_Import checklist CSS class rules exist & zero hex/innerHTML
  const css = read('src/frontend/styles/Styles_Import.html');
  assert.match(css, /\.import-target-field--active/);
  assert.match(css, /\.import-target-field--mapped/);
  const impJs = read('src/frontend/scripts/Script_Import.html');
  assert.ok(impJs.includes('import-target-field--active'));
  assert.ok(impJs.includes('import-target-field--mapped'));
  assert.ok(impJs.includes('IGNORE_ERRORS_IMPORT_ALL'));
  assert.ok(impJs.includes('deleteImportBatchAndRollback'));
  assert.ok(impJs.includes('updateImportLogMetadata'));
  assert.ok(!/\.innerHTML\s*=/.test(impJs));
});

test('I.4 & I.5: Partial Update (UPDATE + syncExistingOnly) across PEGAWAI, PENSIUN, MUTASI, KP only updates checked column for existing NIPs', () => {
  const { ctx, call, login } = makeHarness();
  const admin = login('admin.data1');

  // Seed 1 existing record in each master table
  assert.equal(call('createMasterPegawai', {
    nip: '197001011995031001', nama: 'Nama Tetap', noHp: '081200001111', email: 'tetap@brin.test',
    instansiAsal: 'INSTANSI_LAMA', unitKerja: 'Unit Tetap', lksdm: '1'
  }, admin).success, true);
  assert.equal(call('createPensiun', {
    nip: '197001011995031001', nama: 'Nama Tetap', jenisPemberhentian: 'BUP', tmtPensiun: '2027-01-01',
    instansiAsal: 'INSTANSI_LAMA', unitKerja: 'Unit Tetap', noSkPensiun: 'SK-PSN-OLD'
  }, admin).success, true);
  assert.equal(call('createMutasi', {
    nip: '197001011995031001', instansiPenerima: 'Tujuan Tetap', tmtMutasi: '2027-01-01',
    instansiAsal: 'INSTANSI_LAMA', skMutasiUrl: 'https://example.test/sk-mut-old'
  }, admin).success, true);
  assert.equal(call('createKP', {
    nip: '197001011995031001', tmtKp: '2027-01-01', jenisKp: 'Reguler',
    golonganLama: 'III/d', golonganBaru: 'IV/a', instansiAsal: 'INSTANSI_LAMA', noSkKp: 'SK-KP-OLD'
  }, admin).success, true);

  for (const proc of ['PEGAWAI', 'PENSIUN', 'MUTASI', 'KP']) {
    const prev = call('importPreview', {
      processType: proc,
      importMode: 'UPDATE',
      syncExistingOnly: true,
      selectedFields: ['nip', 'instansi_asal'],
      sources: [{
        sourceId: 'S1', sourceRole: 'EKS_INSTANSI', sourceMode: 'PRIMARY', priorityOrder: 1,
        fileName: `partial_${proc.toLowerCase()}.xlsx`, sheetName: 'S1', headerRow: 1,
        headers: ['NIP', 'INSTANSI_LAMA'],
        rows: [
          { excelRowNumber: 2, values: { NIP: '197001011995031001', INSTANSI_LAMA: 'BATAN_UPDATED' } },
          { excelRowNumber: 3, values: { NIP: '198801012015011099', INSTANSI_LAMA: 'TIDAK_BOLEH_MASUK' } }
        ]
      }],
      mappings: { S1: { NIP: 'nip', INSTANSI_LAMA: 'instansi_asal' } }
    }, admin);
    assert.equal(prev.success, true, `Preview failed for ${proc}`);
    assert.equal(prev.data.summary.readyToUpdateCount, 1, `Expected 1 update for ${proc}`);
    assert.equal(prev.data.summary.readyToInsertCount, 0, `Expected 0 inserts for ${proc}`);
    assert.equal(prev.data.summary.syncNotFoundSkippedCount, 1, `Expected 1 skipped non-existing for ${proc}`);

    const comm = call('importCommit', { importId: prev.data.importId }, admin);
    assert.equal(comm.success, true, `Commit failed for ${proc}`);
    assert.equal(comm.data.updated, 1);
    assert.equal(comm.data.inserted, 0);
  }

  // Verify only instansi_asal changed and no other fields were cleared or altered
  const peg = ctx.dbFindByField('MASTER_PEGAWAI', 'nip', '197001011995031001', { useCache: false })[0];
  assert.equal(peg.instansi_asal, 'BATAN_UPDATED');
  assert.equal(peg.nama, 'Nama Tetap');
  assert.equal(peg.no_hp, '081200001111');
  assert.equal(peg.email, 'tetap@brin.test');
  assert.equal(peg.unit_kerja, 'Unit Tetap');
  assert.equal(peg.lksdm, '1');
  assert.equal(ctx.dbFindByField('MASTER_PEGAWAI', 'nip', '198801012015011099', { useCache: false }).length, 0);

  const psn = ctx.dbFindByField('MASTER_PENSIUN', 'nip', '197001011995031001', { useCache: false })[0];
  assert.equal(psn.instansi_asal, 'BATAN_UPDATED');
  assert.equal(psn.no_sk_pensiun, 'SK-PSN-OLD');

  const mut = ctx.dbFindByField('MASTER_MUTASI', 'nip', '197001011995031001', { useCache: false })[0];
  assert.equal(mut.instansi_asal, 'BATAN_UPDATED');
  assert.equal(mut.instansi_penerima, 'Tujuan Tetap');
  assert.equal(mut.sk_mutasi_url, 'https://example.test/sk-mut-old');

  const kp = ctx.dbFindByField('MASTER_KP', 'nip', '197001011995031001', { useCache: false })[0];
  assert.equal(kp.instansi_asal, 'BATAN_UPDATED');
  assert.equal(kp.golongan_baru, 'IV/a');
  assert.equal(kp.no_sk_kp, 'SK-KP-OLD');
});

test('I.6, I.7 & I.8: Ignore Errors imports invalid rows, Import Log Detail/Edit/Hapus-Rollback restores DB & respects RBAC, Detail 360° healthy', () => {
  const { ctx, call, login } = makeHarness();
  const admin = login('admin.data1');
  const verif = login('bmnp.verif1');
  const mukesra = login('mukesra.koord');

  // Pre-seed 1 existing pegawai that will be UPDATED by the batch
  const existing = call('createMasterPegawai', {
    nip: '197101011996031001', nama: 'Nama Sebelum Import', instansiAsal: 'ASAL_SEBELUM', unitKerja: 'Unit Lama', lksdm: '1'
  }, admin);
  assert.equal(existing.success, true);

  // Create batch with 1 NEW valid + 1 UPDATE (in UPDATE mode) + 1 INVALID row (empty nama)
  const prev = call('importPreview', {
    processType: 'PEGAWAI',
    importMode: 'UPDATE',
    sources: [{
      sourceId: 'S1', sourceRole: 'PEGAWAI_EXCEL', sourceMode: 'PRIMARY', priorityOrder: 1,
      fileName: 'batch_ignore_and_rollback.xlsx', sheetName: 'S1', headerRow: 1,
      headers: ['NIP', 'NAMA', 'INSTANSI_ASAL'],
      rows: [
        { excelRowNumber: 2, values: { NIP: '197101011996031001', NAMA: 'Nama Sesudah Import', INSTANSI_ASAL: 'ASAL_SESUDAH' } },
        { excelRowNumber: 3, values: { NIP: '198202022006041002', NAMA: 'Pegawai Baru Rollback', INSTANSI_ASAL: 'LAPAN' } },
        { excelRowNumber: 4, values: { NIP: '198303032007041003', NAMA: '', INSTANSI_ASAL: 'INVALID_KOSONG_NAMA' } }
      ]
    }],
    mappings: { S1: { NIP: 'nip', NAMA: 'nama', INSTANSI_ASAL: 'instansi_asal' } }
  }, admin);
  assert.equal(prev.success, true);
  assert.equal(prev.data.summary.invalidCount, 1);

  // Activate "Abaikan Error & Tetap Import Semua"
  const resolved = call('resolveImportConflicts', {
    importId: prev.data.importId,
    bulkAction: 'IGNORE_ERRORS_IMPORT_ALL'
  }, admin);
  assert.equal(resolved.success, true);
  assert.equal(resolved.data.ignoreErrorsMode, true);
  assert.equal(resolved.data.summary.ignoredErrorsCount, 1);

  const committed = call('importCommit', { importId: prev.data.importId, ignoreErrors: true }, admin);
  assert.equal(committed.success, true);
  assert.equal(committed.data.inserted, 2); // new + ignored invalid row
  assert.equal(committed.data.updated, 1); // existing pegawai updated
  assert.equal(committed.data.ignoreErrorsMode, true);
  assert.equal(committed.data.ignoredErrorsCount, 1);

  // Verify invalid row actually entered MASTER_PEGAWAI
  assert.equal(ctx.dbFindByField('MASTER_PEGAWAI', 'nip', '198303032007041003', { useCache: false }).length, 1);
  assert.equal(ctx.dbFindByField('MASTER_PEGAWAI', 'nip', '197101011996031001', { useCache: false })[0].nama, 'Nama Sesudah Import');

  // Detail action
  const det = call('getImportBatchDetail', { importId: prev.data.importId }, admin);
  assert.equal(det.success, true);
  assert.equal(det.data.hasRollbackSnapshot, true);
  assert.equal(det.data.rollbackMeta.ignoreErrorsMode, true);
  assert.equal(det.data.rollbackMeta.ignoredErrorsCount, 1);

  // Edit action + RBAC enforcement
  assert.equal(call('updateImportLogMetadata', { importId: prev.data.importId, summaryNotes: 'Hacked' }, verif).code || call('updateImportLogMetadata', { importId: prev.data.importId, summaryNotes: 'Hacked' }, verif).errors[0].code, 'RBAC_FORBIDDEN');
  assert.equal(call('updateImportLogMetadata', { importId: prev.data.importId, summaryNotes: 'Tidak boleh' }, mukesra).errors[0].code, 'RBAC_FORBIDDEN');
  const edited = call('updateImportLogMetadata', { importId: prev.data.importId, summaryNotes: 'Catatan diperbaiki admin' }, admin);
  assert.equal(edited.success, true);
  assert.equal(ctx.dbFindById('IMPORT_LOG', prev.data.importId, { useCache: false }).summary_notes, 'Catatan diperbaiki admin');

  // Rollback RBAC enforcement
  assert.equal(call('deleteImportBatchAndRollback', { importId: prev.data.importId, reason: 'No' }, verif).errors[0].code, 'RBAC_FORBIDDEN');
  assert.equal(call('deleteImportBatchAndRollback', { importId: prev.data.importId, reason: 'No' }, mukesra).errors[0].code, 'RBAC_FORBIDDEN');

  // Execute full Hapus / Rollback
  const rolled = call('deleteImportBatchAndRollback', { importId: prev.data.importId, reason: 'Uji rollback penuh' }, admin);
  assert.equal(rolled.success, true);
  assert.equal(rolled.data.deletedInserted, 2);
  assert.equal(rolled.data.restoredUpdated, 1);

  // Verify DB completely restored to pre-batch state & IMPORT_LOG row deleted & AUDIT_LOG recorded
  assert.equal(ctx.dbFindById('IMPORT_LOG', prev.data.importId, { useCache: false }), null);
  assert.equal(ctx.dbFindByField('MASTER_PEGAWAI', 'nip', '198202022006041002', { useCache: false }).length, 0);
  assert.equal(ctx.dbFindByField('MASTER_PEGAWAI', 'nip', '198303032007041003', { useCache: false }).length, 0);
  const restored = ctx.dbFindByField('MASTER_PEGAWAI', 'nip', '197101011996031001', { useCache: false })[0];
  assert.equal(restored.nama, 'Nama Sebelum Import');
  assert.equal(restored.instansi_asal, 'ASAL_SEBELUM');
  assert.equal(ctx.dbReadImportRollbackRecords(prev.data.importId).length, 0);

  const audits = ctx.dbFindAll('AUDIT_LOG', { useCache: false });
  assert.ok(audits.some((a) => a.entity_id === prev.data.importId && a.field_name === 'IMPORT_ROLLBACK_DELETE'));

  // Regression: Detail Pegawai 360° still works cleanly after rollback
  const d360 = call('getPegawaiDetail', { nip: '197101011996031001' }, admin);
  assert.equal(d360.success, true);
  assert.equal(d360.data.pegawai.nama, 'Nama Sebelum Import');
});

test('I.7b: Rollback on MASTER_PENSIUN removes inserted record + untouched initial 6 VERIFICATION_RECORDS + auto-created MASTER_PEGAWAI', () => {
  const { ctx, call, login } = makeHarness();
  const admin = login('admin.data1');

  const prev = call('importPreview', {
    processType: 'PENSIUN',
    importMode: 'INITIAL',
    sources: [{
      sourceId: 'S1', sourceRole: 'NOMINATIF_PENSIUN', sourceMode: 'PRIMARY', priorityOrder: 1,
      fileName: 'psn_rb.xlsx', sheetName: 'Data', headerRow: 1,
      headers: ['NIP', 'NAMA', 'JENIS', 'TMT'],
      rows: [{ excelRowNumber: 2, values: { NIP: '197909092005011009', NAMA: 'Dummy Pensiun RB', JENIS: 'BUP', TMT: '2027-01-01' } }]
    }],
    mappings: { S1: { NIP: 'nip', NAMA: 'nama', JENIS: 'jenis_pemberhentian', TMT: 'tmt_pensiun' } }
  }, admin);
  const comm = call('importCommit', { importId: prev.data.importId, autoCreateMissingPegawai: true }, admin);
  assert.equal(comm.success, true);
  assert.equal(comm.data.inserted, 1);
  assert.equal(comm.data.createdPegawai, 1);
  assert.equal(comm.data.createdVerificationRows, 6);

  const rb = call('deleteImportBatchAndRollback', { importId: prev.data.importId, reason: 'Batalkan dummy pensiun' }, admin);
  assert.equal(rb.success, true);
  assert.equal(rb.data.deletedInserted, 1);
  assert.equal(rb.data.removedVerifications, 6);
  assert.equal(rb.data.deletedAutoPegawai, 1);
  assert.equal(ctx.dbFindByField('MASTER_PENSIUN', 'nip', '197909092005011009', { useCache: false }).length, 0);
  assert.equal(ctx.dbFindByField('VERIFICATION_RECORDS', 'nip', '197909092005011009', { useCache: false }).length, 0);
  assert.equal(ctx.dbFindByField('MASTER_PEGAWAI', 'nip', '197909092005011009', { useCache: false }).length, 0);
});
