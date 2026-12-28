'use strict';

/**
 * Pengujian otomatis penyesuaian skema kolom utama Master Pensiun/Mutasi
 * & nilai tetap/default file untuk kolom kategori yang tidak ada di Excel (100% data dummy):
 * - T1: Nominatif Proyeksi BUP tanpa kolom JENIS PEMBERHENTIAN -> otomatis 'BUP' + badge 'Default File: BUP' + log.
 * - T2: File pensiun umum tanpa kolom JENIS PEMBERHENTIAN & tanpa nilai statis -> TIDAK jadi 'BUP', ditandai 'Perlu Ditinjau'.
 * - T3: Nilai statis eksplisit pilihan admin ('APS / Atas Permintaan Sendiri' & jenis_kp 'Reguler').
 * - T4: Urutan kolom utama tabel Master Pensiun (7 non-sticky = 10 total) & Master Mutasi (9 non-sticky = 12 total) + isPrimary.
 * - T5: Regresi pembacaan Master Pegawai/Pensiun/Mutasi/KP/Detail 360° + zero-hex & zero-innerHTML.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const PW = 'DummySchemaAudit!2026';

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
  ctx.dbInsertRow('MASTER_PEGAWAI', {
    pegawai_id: 'PGW-AUDIT-001',
    nip: '196901011995031001',
    nama: 'Pegawai Dummy Proyeksi Satu',
    no_hp: '081200001101',
    jabatan: 'Peneliti Dummy',
    pangkat_golongan: 'Pembina / IVa',
    instansi_asal: 'LIPI_DUMMY',
    unit_kerja: 'Unit Dummy Satu',
    lksdm: '2',
    is_active: true,
    version: 1
  });
  const call = (action, payload = {}, sessionToken = null) =>
    ctx.dispatchApiRequest({ action, payload, sessionToken });
  const login = (username) => {
    const res = call('loginUser', { username, password: PW });
    assert.equal(res.success, true);
    return res.data.sessionToken;
  };
  return { ctx, call, login };
}

test('T1: Nominatif Proyeksi BUP without JENIS PEMBERHENTIAN column auto-fills BUP with Default File badge & persists in IMPORT_LOG', () => {
  const { ctx, call, login } = makeHarness();
  const admin = login('admin.data1');

  const metaRes = call('listImportMappingPresets', { processType: 'PENSIUN' }, admin);
  assert.equal(metaRes.success, true);
  assert.ok(metaRes.data.sourceRoles.includes('NOMINATIF_PROYEKSI_BUP'));
  assert.equal(metaRes.data.staticDefaultFields.jenis_pemberhentian.profileAutoSuggest.NOMINATIF_PROYEKSI_BUP, 'BUP');

  const prev = call('importPreview', {
    processType: 'PENSIUN',
    importMode: 'INITIAL',
    useMasterPegawaiLookup: true,
    sourceDefaults: { 'SRC-BUP': { jenis_pemberhentian: 'BUP' } },
    sources: [{
      sourceId: 'SRC-BUP',
      sourceRole: 'NOMINATIF_PROYEKSI_BUP',
      sourceMode: 'PRIMARY',
      priorityOrder: 1,
      fileName: 'proyeksi_bup_2027.xlsx',
      sheetName: 'BUP',
      headerRow: 1,
      headers: ['NIP', 'NAMA', 'TMT_PENSIUN'],
      rows: [
        { excelRowNumber: 2, values: { NIP: '196901011995031001', NAMA: 'Pegawai Dummy Proyeksi Satu', TMT_PENSIUN: '2027-01-01' } },
        { excelRowNumber: 3, values: { NIP: '196902021995031002', NAMA: 'Pegawai Dummy Proyeksi Dua', TMT_PENSIUN: '2027-01-01' } }
      ]
    }],
    mappings: {
      'SRC-BUP': { NIP: 'nip', NAMA: 'nama', TMT_PENSIUN: 'tmt_pensiun' }
    }
  }, admin);
  assert.equal(prev.success, true);
  assert.equal(prev.data.summary.staticDefaultCount, 2);
  assert.equal(prev.data.summary.needsReviewCategoryCount, 0);

  for (const it of prev.data.items) {
    assert.equal(it.incomingValues.jenis_pemberhentian, 'BUP');
    assert.equal(it.staticDefaultFields.jenis_pemberhentian.value, 'BUP');
    const jpDiff = it.fieldDiffs.find((d) => d.field === 'jenis_pemberhentian');
    assert.ok(jpDiff);
    assert.equal(jpDiff.sourceTag, 'Default File: BUP');
  }

  const commit = call('importCommit', { importId: prev.data.importId, autoCreateMissingPegawai: true }, admin);
  assert.equal(commit.success, true);
  assert.equal(commit.data.inserted, 2);
  assert.ok(commit.data.summaryNotes.includes('DefaultFile=[jenis_pemberhentian=BUP]'));

  const detail = call('getImportBatchDetail', { importId: prev.data.importId }, admin);
  assert.equal(detail.success, true);
  assert.equal(detail.data.batch.source_files[0].staticDefaults.jenis_pemberhentian, 'BUP');
  assert.equal(detail.data.rollbackMeta.sourceDefaults['SRC-BUP'].jenis_pemberhentian, 'BUP');

  // Verify T5 regression: Master Pensiun list & Detail 360° read cleanly
  const psnList = call('getPensiunList', { page: 1, pageSize: 20 }, admin);
  assert.equal(psnList.success, true);
  assert.equal(psnList.data.items.length, 2);
  assert.ok(psnList.data.items.every((r) => r.jenis_pemberhentian === 'BUP'));
  const d360 = call('getPegawaiDetail', { nip: '196901011995031001' }, admin);
  assert.equal(d360.success, true);
  assert.equal(d360.data.processHistory.pensiun.length, 1);
});

test('T2: General PENSIUN file without JENIS PEMBERHENTIAN and without static default NEVER becomes BUP — marked Perlu Ditinjau', () => {
  const { call, login } = makeHarness();
  const admin = login('admin.data1');

  const prev = call('importPreview', {
    processType: 'PENSIUN',
    importMode: 'INITIAL',
    allowReviewFallback: true,
    sources: [{
      sourceId: 'SRC-GEN',
      sourceRole: 'NOMINATIF_PENSIUN',
      sourceMode: 'PRIMARY',
      priorityOrder: 1,
      fileName: 'pensiun_umum_tanpa_jenis.xlsx',
      sheetName: 'Sheet1',
      headerRow: 1,
      headers: ['NIP', 'NAMA', 'TMT_PENSIUN'],
      rows: [
        { excelRowNumber: 2, values: { NIP: '196901011995031001', NAMA: 'Pegawai Dummy Proyeksi Satu', TMT_PENSIUN: '2027-01-01' } }
      ]
    }],
    mappings: {
      'SRC-GEN': { NIP: 'nip', NAMA: 'nama', TMT_PENSIUN: 'tmt_pensiun' }
    }
  }, admin);
  assert.equal(prev.success, true);
  assert.equal(prev.data.summary.staticDefaultCount, 1);
  assert.equal(prev.data.summary.needsReviewCategoryCount, 1);
  const item = prev.data.items[0];
  assert.notEqual(item.incomingValues.jenis_pemberhentian, 'BUP');
  assert.equal(item.incomingValues.jenis_pemberhentian, 'Perlu Ditinjau');
  assert.equal(item.staticDefaultFields.jenis_pemberhentian.origin, 'UNMAPPED_REVIEW_FALLBACK');
  const jpDiff = item.fieldDiffs.find((d) => d.field === 'jenis_pemberhentian');
  assert.equal(jpDiff.sourceTag, 'Default File: Perlu Ditinjau');
  assert.ok(item.policyNotes.some((n) => n.includes('Perlu Ditinjau')));
});

test('T3: Explicit static default works for custom JENIS PEMBERHENTIAN & reusable on KP jenis_kp', () => {
  const { call, login } = makeHarness();
  const admin = login('admin.data1');

  const prevPsn = call('importPreview', {
    processType: 'PENSIUN',
    importMode: 'INITIAL',
    sourceDefaults: { 'SRC-APS': { jenis_pemberhentian: 'APS / Atas Permintaan Sendiri' } },
    sources: [{
      sourceId: 'SRC-APS', sourceRole: 'CUSTOM', sourceMode: 'PRIMARY', priorityOrder: 1,
      fileName: 'pensiun_aps.xlsx', sheetName: 'S1', headerRow: 1,
      headers: ['NIP', 'NAMA', 'TMT_PENSIUN'],
      rows: [{ excelRowNumber: 2, values: { NIP: '196901011995031001', NAMA: 'Pegawai Dummy Proyeksi Satu', TMT_PENSIUN: '2027-01-01' } }]
    }],
    mappings: { 'SRC-APS': { NIP: 'nip', NAMA: 'nama', TMT_PENSIUN: 'tmt_pensiun' } }
  }, admin);
  assert.equal(prevPsn.success, true);
  assert.equal(prevPsn.data.items[0].incomingValues.jenis_pemberhentian, 'APS / Atas Permintaan Sendiri');
  assert.equal(prevPsn.data.items[0].staticDefaultFields.jenis_pemberhentian.origin, 'EXPLICIT_DEFAULT');

  const prevKp = call('importPreview', {
    processType: 'KP',
    importMode: 'INITIAL',
    useMasterPegawaiLookup: true,
    sourceDefaults: { 'SRC-KP': { jenis_kp: 'Reguler' } },
    sources: [{
      sourceId: 'SRC-KP', sourceRole: 'KP_EXCEL', sourceMode: 'PRIMARY', priorityOrder: 1,
      fileName: 'kp_reguler.xlsx', sheetName: 'S1', headerRow: 1,
      headers: ['NIP', 'TMT_KP', 'GOLONGAN_BARU'],
      rows: [{ excelRowNumber: 2, values: { NIP: '196901011995031001', TMT_KP: '2027-01-01', GOLONGAN_BARU: 'Pembina Tk I / IVb' } }]
    }],
    mappings: { 'SRC-KP': { NIP: 'nip', TMT_KP: 'tmt_kp', GOLONGAN_BARU: 'golongan_baru' } }
  }, admin);
  assert.equal(prevKp.success, true);
  assert.equal(prevKp.data.items[0].incomingValues.jenis_kp, 'Reguler');
  assert.equal(prevKp.data.items[0].fieldDiffs.find((d) => d.field === 'jenis_kp').sourceTag, 'Default File: Reguler');
});

test('T4: Primary columns order in Script_MasterData.html & Import_Mapping.gs matches approved business schema', () => {
  const { ctx } = makeHarness();
  const entities = ctx.getDynamicImportTargetEntities();

  const pensiunPrimary = entities.PENSIUN.fields.filter((f) => f.isPrimary).map((f) => f.name);
  assert.deepEqual(Array.from(pensiunPrimary), [
    'nip', 'nama', 'no_hp', 'jenis_pemberhentian', 'tmt_pensiun',
    'instansi_asal', 'unit_kerja', 'lksdm', 'no_sk_pensiun'
  ]);
  const mutasiPrimary = entities.MUTASI.fields.filter((f) => f.isPrimary).map((f) => f.name);
  assert.deepEqual(Array.from(mutasiPrimary), [
    'nip', 'nama', 'no_hp', 'jabatan', 'instansi_penerima',
    'tmt_mutasi', 'tmt_sk_pemberhentian', 'instansi_asal',
    'unit_kerja_existing', 'lksdm', 'sk_mutasi_url'
  ]);

  const mdSrc = read('src/frontend/scripts/Script_MasterData.html');
  const mBlock = mdSrc.match(/var PROCESS_TABLE_COLUMNS = (\{[\s\S]*?\n    \});/);
  assert.ok(mBlock);
  const colsObj = vm.runInNewContext('(' + mBlock[1] + ')');
  assert.deepEqual(Array.from(colsObj.pensiun.map((c) => c.key)), [
    'no_hp', 'jenis_pemberhentian', 'tmt_pensiun', 'instansi_asal', 'unit_kerja', 'lksdm', 'no_sk_pensiun'
  ]);
  assert.deepEqual(Array.from(colsObj.mutasi.map((c) => c.key)), [
    'no_hp', 'jabatan', 'instansi_penerima', 'tmt_mutasi', 'tmt_sk_pemberhentian',
    'instansi_asal', 'unit_kerja_existing', 'lksdm', 'sk_mutasi_url'
  ]);

  // Integrity checks
  const hexRe = /(?:^|[\s:,(\[])(#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4}))(?=$|[\s;,)\]"'!])/g;
  for (const line of read('src/frontend/styles/Styles_Import.html').split(/\r?\n/)) {
    assert.equal(hexRe.test(line), false, `Forbidden hex in Styles_Import.html: ${line}`);
  }
  assert.equal(/\.innerHTML\s*=/.test(read('src/frontend/scripts/Script_Import.html')), false);
  assert.equal(/\.innerHTML\s*=/.test(mdSrc), false);
});

test('T6: 5 legacy columns physically removed from DB_Schema.gs & dropApprovedLegacyColumnsDev() migrates legacy DEV sheet safely & idempotently', () => {
  const { ctx } = makeHarness();

  const psnHeaders = Array.from(ctx.getDbSheetHeaders('MASTER_PENSIUN'));
  const mutHeaders = Array.from(ctx.getDbSheetHeaders('MASTER_MUTASI'));
  for (const col of ['jenis_detail_siasn', 'status_usulan_siasn', 'tmt_berhenti', 'no_pertek']) {
    assert.equal(psnHeaders.includes(col), false, `MASTER_PENSIUN must not contain ${col}`);
  }
  assert.equal(mutHeaders.includes('no_sk_mutasi'), false, 'MASTER_MUTASI must not contain no_sk_mutasi');

  // Build mock legacy Spreadsheet containing the 5 old columns with dummy data
  const makeLegacySheet = (name, headerRow, dataRow) => {
    const grid = [headerRow.slice(), dataRow.slice()];
    const formats = {};
    let frozen = 1;
    return {
      getName: () => name,
      getFrozenRows: () => frozen,
      setFrozenRows: (n) => { frozen = n; },
      getMaxRows: () => Math.max(grid.length, 10),
      getLastRow: () => grid.length,
      getLastColumn: () => grid.reduce((m, r) => Math.max(m, r.length), 0),
      deleteColumn: (col1) => {
        for (const r of grid) r.splice(col1 - 1, 1);
      },
      getRange: (r, c, nr = 1, nc = 1) => ({
        getValues: () => Array.from({ length: nr }, (_, i) =>
          Array.from({ length: nc }, (__, j) => (grid[r - 1 + i] && c - 1 + j < grid[r - 1 + i].length ? grid[r - 1 + i][c - 1 + j] : ''))),
        setValues: (vals) => {
          vals.forEach((vr, i) => {
            if (!grid[r - 1 + i]) grid[r - 1 + i] = [];
            vr.forEach((v, j) => { grid[r - 1 + i][c - 1 + j] = v; });
          });
        },
        setNumberFormat: (fmt) => {
          for (let j = 0; j < nc; j++) formats[c + j] = fmt;
        },
        getNumberFormats: () => Array.from({ length: nr }, () =>
          Array.from({ length: nc }, (_, j) => formats[c + j] || 'General'))
      }),
      _grid: grid,
      _formats: formats
    };
  };

  const legacySheets = new Map();
  // Create full 17 sheets from new schema
  for (const sn of ctx.getDbSheetNamesOrdered()) {
    const h = Array.from(ctx.getDbSheetHeaders(sn));
    legacySheets.set(sn, makeLegacySheet(sn, h, h.map(() => '')));
  }
  // Override MASTER_PENSIUN & MASTER_MUTASI with legacy headers + dummy row values
  const oldPsnH = [
    'record_id', 'pegawai_id', 'nip', 'nama', 'no_hp', 'jenis_pemberhentian',
    'jenis_detail_siasn', 'status_usulan_siasn', 'tmt_pensiun', 'tmt_berhenti',
    'instansi_asal', 'unit_kerja', 'lksdm', 'no_pertek', 'no_sk_pensiun',
    'period_id', 'process_type', 'source_record_id', 'keterangan',
    'record_status', 'finalized_at', 'finalized_by', 'reopen_reason',
    'data_source', 'created_at', 'created_by', 'updated_at', 'updated_by', 'version'
  ];
  const oldPsnR = oldPsnH.map((col) => {
    if (col === 'nip') return '001970010119950311';
    if (col === 'lksdm') return '4';
    if (col === 'no_sk_pensiun') return 'SK-KEEP-01';
    if (col === 'no_pertek') return 'DROP-PERTEK';
    return 'V-' + col;
  });
  legacySheets.set('MASTER_PENSIUN', makeLegacySheet('MASTER_PENSIUN', oldPsnH, oldPsnR));

  const oldMutH = [
    'record_id', 'pegawai_id', 'nip', 'nama', 'no_hp', 'jabatan',
    'instansi_penerima', 'tmt_mutasi', 'tmt_sk_pemberhentian',
    'instansi_asal', 'unit_kerja_existing', 'lksdm', 'no_sk_mutasi',
    'sk_mutasi_doc_id', 'sk_mutasi_url', 'period_id', 'process_type',
    'source_record_id', 'keterangan', 'record_status', 'finalized_at',
    'finalized_by', 'reopen_reason', 'data_source', 'created_at',
    'created_by', 'updated_at', 'updated_by', 'version'
  ];
  const oldMutR = oldMutH.map((col) => {
    if (col === 'nip') return '001980010120050112';
    if (col === 'lksdm') return '7';
    if (col === 'sk_mutasi_url') return 'https://example.test/keep-sk.pdf';
    if (col === 'no_sk_mutasi') return 'DROP-NOSK';
    return 'M-' + col;
  });
  legacySheets.set('MASTER_MUTASI', makeLegacySheet('MASTER_MUTASI', oldMutH, oldMutR));

  const mockSs = { getSheetByName: (n) => legacySheets.get(n) || null };

  // 1. Dry run must not mutate anything
  const dryRes = ctx.dropApprovedLegacyColumnsDev({ spreadsheet: mockSs, dryRun: true });
  assert.equal(dryRes.dryRun, true);
  assert.equal(dryRes.totalDroppedColumns, 5);
  assert.equal(legacySheets.get('MASTER_PENSIUN')._grid[0].includes('no_pertek'), true);
  assert.equal(legacySheets.get('MASTER_MUTASI')._grid[0].includes('no_sk_mutasi'), true);

  // 2. Actual drop deletes all 5 columns right-to-left, preserves surviving data, reapplies '@'
  const run1 = ctx.dropApprovedLegacyColumnsDev({ spreadsheet: mockSs, dryRun: false });
  assert.equal(run1.dryRun, false);
  assert.equal(run1.totalDroppedColumns, 5);
  assert.deepEqual(Array.from(legacySheets.get('MASTER_PENSIUN')._grid[0]), psnHeaders);
  assert.deepEqual(Array.from(legacySheets.get('MASTER_MUTASI')._grid[0]), mutHeaders);

  const psnRowAfter = legacySheets.get('MASTER_PENSIUN')._grid[1];
  assert.equal(psnRowAfter[psnHeaders.indexOf('nip')], '001970010119950311');
  assert.equal(psnRowAfter[psnHeaders.indexOf('lksdm')], '4');
  assert.equal(psnRowAfter[psnHeaders.indexOf('no_sk_pensiun')], 'SK-KEEP-01');
  assert.equal(legacySheets.get('MASTER_PENSIUN')._formats[psnHeaders.indexOf('lksdm') + 1], '@');

  const mutRowAfter = legacySheets.get('MASTER_MUTASI')._grid[1];
  assert.equal(mutRowAfter[mutHeaders.indexOf('nip')], '001980010120050112');
  assert.equal(mutRowAfter[mutHeaders.indexOf('lksdm')], '7');
  assert.equal(mutRowAfter[mutHeaders.indexOf('sk_mutasi_url')], 'https://example.test/keep-sk.pdf');
  assert.equal(legacySheets.get('MASTER_MUTASI')._formats[mutHeaders.indexOf('lksdm') + 1], '@');

  // 3. Second run is idempotent
  const run2 = ctx.dropApprovedLegacyColumnsDev({ spreadsheet: mockSs, dryRun: false });
  assert.equal(run2.totalDroppedColumns, 0);
});
