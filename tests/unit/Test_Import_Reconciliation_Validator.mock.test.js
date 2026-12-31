'use strict';

/**
 * Unit test untuk Modul 6.3 (Import_Reconciliation.gs) dan Modul 6.4 (Import_Validator.gs).
 * Menggunakan 100% data dummy sintetis.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const BACKEND_FILES = [
  'src/backend/core/Code.gs',
  'src/backend/core/App_Response.gs',
  'src/backend/core/App_Constants.gs',
  'src/backend/core/App_Config.gs',
  'src/backend/core/App_Validator.gs',
  'src/backend/database/DB_Config.gs',
  'src/backend/database/DB_Schema.gs',
  'src/backend/database/DB_Initializer.gs',
  'src/backend/database/DB_Repository.gs',
  'src/backend/database/DB_Lock.gs',
  'src/backend/import/Import_Parser.gs',
  'src/backend/import/Import_Mapping.gs',
  'src/backend/import/Import_Reconciliation.gs',
  'src/backend/import/Import_Validator.gs'
];

function makeContext() {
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
  const props = new Map([['APP_ENV', 'DEV'], ['DB_SPREADSHEET_ID', 'MOCK']]);
  const cacheMap = new Map();
  const ctx = vm.createContext({
    SpreadsheetApp: { openById: () => ss },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (props.has(k) ? props.get(k) : null), setProperty: (k, v) => props.set(k, v) }) },
    CacheService: { getScriptCache: () => ({ get: (k) => (cacheMap.has(k) ? cacheMap.get(k) : null), put: (k, v) => cacheMap.set(k, String(v)), remove: (k) => cacheMap.delete(k) }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: { getUuid: () => 'aaaa1111-bbbb-2222-cccc-333344445555', formatDate: () => '2026-12-28T09:00:00+07:00' },
    console
  });
  BACKEND_FILES.forEach((f) => vm.runInContext(read(f), ctx, { filename: f }));
  ctx.initializeDatabase({ seedDummyUsers: false });

  // Seed periods: Jan 2027 AKTIF, Feb 2027 DITUTUP
  ctx.dbInsertRows('PERIODS', [
    { period_id: 'PRD-2027-01', year: 2027, month: 1, quarter: 'Q1', semester: 'S1', label: 'Januari 2027', period_status: 'AKTIF' },
    { period_id: 'PRD-2027-02', year: 2027, month: 2, quarter: 'Q1', semester: 'S1', label: 'Februari 2027', period_status: 'DITUTUP' }
  ]);

  // Seed existing pegawai & pensiun records
  ctx.dbInsertRows('MASTER_PEGAWAI', [
    { pegawai_id: 'PGW-000001', nip: '197001011995031001', nama: 'Pegawai Same', no_hp: '081200000001', instansi_asal: 'LIPI', unit_kerja: 'Unit A', lksdm: '1', data_source: 'MANUAL', is_active: true, created_at: '2026-12-20T09:00:00+07:00', created_by: 'admin', updated_at: '2026-12-20T09:00:00+07:00', updated_by: 'admin', version: 1 },
    { pegawai_id: 'PGW-000002', nip: '197001011995031002', nama: 'Pegawai Conflict', no_hp: '081200000002', instansi_asal: 'BPPT', unit_kerja: 'Unit B', lksdm: '2', data_source: 'MANUAL', is_active: true, created_at: '2026-12-20T09:00:00+07:00', created_by: 'admin', updated_at: '2026-12-20T09:00:00+07:00', updated_by: 'admin', version: 1 },
    { pegawai_id: 'PGW-000003', nip: '197001011995031003', nama: 'Pegawai Final', no_hp: '081200000003', instansi_asal: 'LAPAN', unit_kerja: 'Unit C', lksdm: '3', data_source: 'MANUAL', is_active: true, created_at: '2026-12-20T09:00:00+07:00', created_by: 'admin', updated_at: '2026-12-20T09:00:00+07:00', updated_by: 'admin', version: 1 }
  ]);
  ctx.dbInsertRows('MASTER_PENSIUN', [
    { record_id: 'PSN-202701-0001', pegawai_id: 'PGW-000001', nip: '197001011995031001', nama: 'Pegawai Same', no_hp: '081200000001', jenis_pemberhentian: 'BUP', tmt_pensiun: '2027-01-01', instansi_asal: 'LIPI', unit_kerja: 'Unit A', lksdm: '1', no_sk_pensiun: 'SK-001', period_id: 'PRD-2027-01', process_type: 'PENSIUN', record_status: 'AKTIF', data_source: 'MANUAL', created_at: '2026-12-20T09:00:00+07:00', created_by: 'admin', updated_at: '2026-12-20T09:00:00+07:00', updated_by: 'admin', version: 1 },
    { record_id: 'PSN-202701-0002', pegawai_id: 'PGW-000002', nip: '197001011995031002', nama: 'Pegawai Conflict', no_hp: '081200000002', jenis_pemberhentian: 'BUP', tmt_pensiun: '2027-01-01', instansi_asal: 'BPPT', unit_kerja: 'Unit B', lksdm: '2', no_sk_pensiun: 'SK-OLD', period_id: 'PRD-2027-01', process_type: 'PENSIUN', record_status: 'AKTIF', data_source: 'MANUAL', created_at: '2026-12-20T09:00:00+07:00', created_by: 'admin', updated_at: '2026-12-20T09:00:00+07:00', updated_by: 'admin', version: 1 },
    { record_id: 'PSN-202701-0003', pegawai_id: 'PGW-000003', nip: '197001011995031003', nama: 'Pegawai Final', no_hp: '081200000003', jenis_pemberhentian: 'BUP', tmt_pensiun: '2027-01-01', instansi_asal: 'LAPAN', unit_kerja: 'Unit C', lksdm: '3', no_sk_pensiun: 'SK-FIN', period_id: 'PRD-2027-01', process_type: 'PENSIUN', record_status: 'FINAL', data_source: 'MANUAL', created_at: '2026-12-20T09:00:00+07:00', created_by: 'admin', updated_at: '2026-12-20T09:00:00+07:00', updated_by: 'admin', version: 2 }
  ]);
  return ctx;
}

test('6.3-A1: TC-IMP-01 4-source Pensiun OPEN-04 priority merging preserves provenance & picks official source winners', () => {
  const ctx = makeContext();
  const sources = [
    ctx.normalizeClientParsedSource({
      sourceId: 'SRC-NOM', sourceRole: 'NOMINATIF_PENSIUN', fileName: 'nominatif.xlsx', sheetName: 'Monev',
      headers: ['NIP', 'NAMA', 'JENIS', 'TMT'],
      rows: [{ excelRowNumber: 2, values: { NIP: '197505052000031009', NAMA: 'Pegawai Dummy Empat', JENIS: 'BUP', TMT: '2027-01-01' } }]
    }, 0),
    ctx.normalizeClientParsedSource({
      sourceId: 'SRC-SIM', sourceRole: 'SIMPEG', fileName: 'simpeg.xlsx', sheetName: 'SIMPEG',
      headers: ['NIP', 'HP', 'SATKER', 'KAWASAN', 'TMT_SIMPEG'],
      rows: [{ excelRowNumber: 2, values: { NIP: '197505052000031009', HP: '081399990009', SATKER: 'Satker Baru', KAWASAN: '5', TMT_SIMPEG: '2027-06-01' } }]
    }, 1),
    ctx.normalizeClientParsedSource({
      sourceId: 'SRC-EKS', sourceRole: 'EKS_INSTANSI', fileName: 'eks.xlsx', sheetName: 'Eks',
      headers: ['NIP', 'ASAL'],
      rows: [{ excelRowNumber: 2, values: { NIP: '197505052000031009', ASAL: 'BATAN' } }]
    }, 2),
    ctx.normalizeClientParsedSource({
      sourceId: 'SRC-SIASN', sourceRole: 'SIASN_PEMBERHENTIAN', fileName: 'siasn.xlsx', sheetName: 'SIASN',
      headers: ['NIP', 'NO_SK'],
      rows: [{ excelRowNumber: 2, values: { NIP: '197505052000031009', NO_SK: 'SK-SIASN-999' } }]
    }, 3)
  ];
  const mappings = {
    'SRC-NOM': { NIP: 'nip', NAMA: 'nama', JENIS: 'jenis_pemberhentian', TMT: 'tmt_pensiun' },
    'SRC-SIM': { NIP: 'nip', HP: 'no_hp', SATKER: 'unit_kerja', KAWASAN: 'lksdm', TMT_SIMPEG: 'tmt_pensiun' },
    'SRC-EKS': { NIP: 'nip', ASAL: 'instansi_asal' },
    'SRC-SIASN': { NIP: 'nip', NO_SK: 'no_sk_pensiun' }
  };

  const result = ctx.reconcileImportSources('PENSIUN', sources, mappings);
  assert.equal(result.items.length, 1);
  const item = result.items[0];
  assert.equal(item.status, 'DUPLICATE_CROSS_SOURCE');
  assert.equal(item.periodId, 'PRD-2027-01');
  // OPEN-04 priority checks
  assert.equal(item.incomingValues.tmt_pensiun, '2027-01-01'); // Nominatif wins over SIMPEG 2027-06-01!
  assert.equal(item.incomingValues.no_hp, '081399990009');
  assert.equal(item.incomingValues.unit_kerja, 'Satker Baru');
  assert.equal(item.incomingValues.lksdm, '5');
  assert.equal(item.incomingValues.instansi_asal, 'BATAN');
  assert.equal(item.incomingValues.no_sk_pensiun, 'SK-SIASN-999');
  // Provenance retains both TMT values
  assert.equal(item.provenance.tmt_pensiun.length, 2);
});

test('6.3-A2: classifies MATCHED_SAME, CONFLICT, FINAL lock, DUPLICATE_IN_FILE, INVALID (sci NIP, closed period), and blocks overwrite', () => {
  const ctx = makeContext();
  const sources = [
    ctx.normalizeClientParsedSource({
      sourceId: 'S1', sourceRole: 'NOMINATIF_PENSIUN', fileName: 'batch.xlsx', sheetName: 'Data',
      headers: ['NIP', 'NAMA', 'JENIS', 'TMT', 'NO_SK'],
      rows: [
        { excelRowNumber: 2, values: { NIP: '197001011995031001', NAMA: 'Pegawai Same', JENIS: 'BUP', TMT: '2027-01-01', NO_SK: 'SK-001' } },
        { excelRowNumber: 3, values: { NIP: '197001011995031002', NAMA: 'Pegawai Conflict', JENIS: 'BUP', TMT: '2027-01-01', NO_SK: 'SK-NEW' } },
        { excelRowNumber: 4, values: { NIP: '197001011995031003', NAMA: 'Pegawai Final', JENIS: 'BUP', TMT: '2027-01-01', NO_SK: 'SK-TRY-OVERWRITE' } },
        { excelRowNumber: 5, values: { NIP: '198001012005011005', NAMA: 'Dup A', JENIS: 'BUP', TMT: '2027-01-01', NO_SK: '' } },
        { excelRowNumber: 6, values: { NIP: '198001012005011005', NAMA: 'Dup B', JENIS: 'BUP', TMT: '2027-01-01', NO_SK: '' } },
        { excelRowNumber: 7, values: { NIP: '1.97E+17', NAMA: 'Sci Bad', JENIS: 'BUP', TMT: '2027-01-01', NO_SK: '' } },
        { excelRowNumber: 8, values: { NIP: '198201012006011008', NAMA: 'Closed Period', JENIS: 'BUP', TMT: '2027-02-01', NO_SK: '' } }
      ]
    }, 0)
  ];
  const mappings = { S1: { NIP: 'nip', NAMA: 'nama', JENIS: 'jenis_pemberhentian', TMT: 'tmt_pensiun', NO_SK: 'no_sk_pensiun' } };

  const res = ctx.reconcileImportSources('PENSIUN', sources, mappings);
  const byNip = {};
  res.items.forEach((it) => { if (!byNip[it.nip]) byNip[it.nip] = []; byNip[it.nip].push(it); });

  assert.equal(byNip['197001011995031001'][0].status, 'MATCHED_SAME');
  assert.equal(byNip['197001011995031002'][0].status, 'CONFLICT');
  assert.equal(byNip['197001011995031002'][0].decision, 'USE_INCOMING');
  assert.equal(byNip['197001011995031003'][0].isLockedFinal, true);
  assert.equal(byNip['197001011995031003'][0].decision, 'SKIP');
  assert.equal(byNip['198001012005011005'].length, 2);
  assert.equal(byNip['198001012005011005'][0].status, 'DUPLICATE_IN_FILE');
  assert.equal(byNip['1.97E+17'][0].status, 'INVALID');
  assert.equal(byNip['198201012006011008'][0].status, 'INVALID');
  assert.ok(byNip['198201012006011008'][0].validationErrors.some((e) => e.code === 'PERIOD_CLOSED'));

  // Single automatic Upsert flow: non-FINAL single-source conflict defaults to USE_INCOMING (commit unblocked)
  assert.equal(res.canCommit, true);
  assert.equal(res.summary.remainingConflicts, 0);
  assert.equal(res.summary.readyToUpdateCount, 1);

  // Attempting to overwrite FINAL record throws RECORD_FINALIZED_LOCKED
  assert.throws(
    () => ctx.applyConflictResolutions(res, [{ itemId: byNip['197001011995031003'][0].itemId, decision: 'USE_INCOMING' }]),
    (err) => err && err.code === 'RECORD_FINALIZED_LOCKED'
  );

  // Manual override per-field USE_CUSTOM_FIELDS keeps working
  const resolved = ctx.applyConflictResolutions(res, [{
    itemId: byNip['197001011995031002'][0].itemId,
    decision: 'USE_CUSTOM_FIELDS',
    fieldDecisions: { no_sk_pensiun: 'USE_INCOMING' }
  }]);
  assert.equal(resolved.summary.remainingConflicts, 0);
  assert.equal(resolved.summary.readyToUpdateCount, 1);
  assert.equal(resolved.canCommit, true);
});
