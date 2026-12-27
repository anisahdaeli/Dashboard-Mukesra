'use strict';

/**
 * Unit & integration test mock untuk Fase 5 Modul 5.2, 5.3, 5.4, & 5.5:
 * Master_Pensiun.gs, Master_Mutasi.gs, Master_KP.gs (OPEN-02 provisional).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const PW = 'DummyProcess!2026';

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

function createEnv() {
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
  const ctx = vm.createContext({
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
  BACKEND_FILES.forEach((f) => vm.runInContext(read(f), ctx, { filename: f }));
  ctx.initializeDatabase({ seedDummyUsers: true, dummyPassword: PW });
  ctx.ensureRolePermissionsSeeded();
  ctx.dbInsertRow('PERIODS', { period_id: 'PRD-2027-01', year: 2027, month: 1, quarter: 'Q1', semester: 'S1', label: 'Januari 2027', period_status: 'AKTIF' });
  ctx.dbInsertRow('PERIODS', { period_id: 'PRD-2026-12', year: 2026, month: 12, quarter: 'Q4', semester: 'S2', label: 'Desember 2026', period_status: 'ARSIP' });

  const call = (action, payload, token) =>
    JSON.parse(JSON.stringify(ctx.dispatchApiRequest({ action, sessionToken: token, payload: payload || {} })));
  const login = (username) => call('loginUser', { username, password: PW }, null).data.sessionToken;
  return { ctx, call, login };
}

test('5.2-5.5-A1: Master_Pensiun/Mutasi/KP contain zero direct GAS I/O calls', () => {
  for (const rel of [
    'src/backend/master-data/Master_Pensiun.gs',
    'src/backend/master-data/Master_Mutasi.gs',
    'src/backend/master-data/Master_KP.gs'
  ]) {
    const clean = read(rel).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    for (const forbidden of ['SpreadsheetApp', 'DriveApp', 'CacheService', 'LockService']) {
      assert.equal(clean.includes(forbidden), false, `${rel} uses ${forbidden}`);
    }
  }
});

test('5.2-B1: Master Pensiun creates PSN ID + 6 VERIFICATION_RECORDS, enforces DUPLICATE_NIP_PROCESS, PERIOD_CLOSED, and FINAL lock', () => {
  const { ctx, call, login } = createEnv();
  const mukTok = login('mukesra.koord');
  const verifTok = login('bpk.verif1');

  const peg = call('createMasterPegawai', { nip: '196701011992031001', nama: 'Pegawai Pensiun Uji', unitKerja: 'Unit Lama', lksdm: '3' }, mukTok).data.pegawai;
  const created = call('createPensiun', {
    nip: '196701011992031001',
    jenisPemberhentian: 'BUP',
    tmtPensiun: '2027-01-01',
    noSkPensiun: 'SK-PSN-001'
  }, mukTok);

  assert.equal(created.success, true);
  assert.equal(created.data.record.record_id, 'PSN-202701-0001');
  assert.equal(created.data.record.period_id, 'PRD-2027-01');
  assert.equal(created.data.record.nama, 'Pegawai Pensiun Uji');
  assert.equal(created.data.verifications.length, 6);

  // Duplicate in same period rejected (TC-MST-02)
  assert.equal(call('createPensiun', {
    nip: '196701011992031001',
    jenisPemberhentian: 'BUP',
    tmtPensiun: '2027-01-20'
  }, mukTok).errors[0].code, 'DUPLICATE_NIP_PROCESS');

  // Closed/ARSIP period rejected
  assert.equal(call('createPensiun', {
    nip: '196701011992031001',
    jenisPemberhentian: 'BUP',
    tmtPensiun: '2026-12-01'
  }, mukTok).errors[0].code, 'PERIOD_CLOSED');

  // Verifikator can read list/detail, cannot create/update
  assert.equal(call('getPensiunList', {}, verifTok).data.items.length, 1);
  assert.equal(call('getPensiunDetail', { recordId: 'PSN-202701-0001' }, verifTok).data.editPermissions.canEditMaster, false);
  assert.equal(call('createPensiun', { nip: '196701011992031002', nama: 'X', jenisPemberhentian: 'BUP', tmtPensiun: '2027-01-01' }, verifTok).errors[0].code, 'RBAC_FORBIDDEN');

  // Update Pensiun does NOT mutate MASTER_PEGAWAI
  const upd = call('updatePensiun', { recordId: 'PSN-202701-0001', unitKerja: 'Unit Snapshot Pensiun', expectedVersion: 1 }, mukTok);
  assert.equal(upd.success, true);
  assert.equal(upd.data.record.version, 2);
  const pegAfter = JSON.parse(JSON.stringify(ctx.dbFindById('MASTER_PEGAWAI', peg.pegawai_id)));
  assert.equal(pegAfter.unit_kerja, 'Unit Lama');

  // FINAL record locked
  ctx.dbUpdateRow('MASTER_PENSIUN', 'PSN-202701-0001', { record_status: 'FINAL' });
  assert.equal(call('updatePensiun', { recordId: 'PSN-202701-0001', keterangan: 'Coba ubah', expectedVersion: 2 }, mukTok).errors[0].code, 'RECORD_FINALIZED_LOCKED');
});

test('5.3-5.4-C1: Master Mutasi auto-fills from MASTER_PEGAWAI (TC-MST-01), validates URL, and rejects unknown NIP', () => {
  const { ctx, call, login } = createEnv();
  const mukTok = login('mukesra.koord');

  // Unknown NIP rejected
  assert.equal(call('createMutasi', {
    nip: '198001012005011999',
    instansiPenerima: 'Kementerian Tujuan',
    tmtMutasi: '2027-01-01'
  }, mukTok).errors[0].code, 'NIP_NOT_FOUND');

  // Seed pegawai
  const peg = call('createMasterPegawai', {
    nip: '198001012005011001',
    nama: 'Pegawai Mutasi Uji',
    jabatan: 'Peneliti Dummy',
    instansiAsal: 'LIPI Dummy',
    unitKerja: 'PR Dummy',
    noHp: '081200000099',
    lksdm: '4'
  }, mukTok).data.pegawai;

  // Unsafe URL rejected
  assert.equal(call('createMutasi', {
    nip: '198001012005011001',
    instansiPenerima: 'Kementerian Tujuan',
    tmtMutasi: '2027-01-01',
    skMutasiUrl: 'javascript:alert(1)'
  }, mukTok).errors[0].code, 'VALIDATION_ERROR');

  // Valid create
  const created = call('createMutasi', {
    nip: '198001012005011001',
    instansiPenerima: 'Kementerian Tujuan Dummy',
    tmtMutasi: '2027-01-10',
    noSkMutasi: 'SK-MUT-001',
    skMutasiUrl: 'https://example.test/sk-mutasi-001.pdf'
  }, mukTok);
  assert.equal(created.success, true);
  assert.equal(created.data.record.record_id, 'MUT-202701-0001');
  assert.equal(created.data.record.nama, 'Pegawai Mutasi Uji');
  assert.equal(created.data.record.unit_kerja_existing, 'PR Dummy');
  assert.equal(created.data.record.pegawai_id, peg.pegawai_id);
  assert.equal(created.data.verifications.length, 6);

  // Update mutasi
  const upd = call('updateMutasi', { recordId: 'MUT-202701-0001', instansiPenerima: 'Instansi Baru', expectedVersion: 1 }, mukTok);
  assert.equal(upd.data.record.version, 2);
  // Master pegawai untouched
  assert.equal(JSON.parse(JSON.stringify(ctx.dbFindById('MASTER_PEGAWAI', peg.pegawai_id))).instansi_asal, 'LIPI Dummy');
});

test('5.5-D1: Master KP operates provisionally under OPEN-02 and respects dynamic CONFIG.KP_REQUIRED_TEAMS', () => {
  const { ctx, call, login } = createEnv();
  const mukTok = login('mukesra.koord');

  ctx.dbInsertRow('CONFIG', { config_key: 'KP_REQUIRED_TEAMS', config_value: 'BMNP,BKPUK', description: 'Test OPEN-02 dynamic teams' });
  call('createMasterPegawai', { nip: '198505052010012001', nama: 'Pegawai KP Uji', pangkatGolongan: 'III/b', lksdm: '5' }, mukTok);

  const created = call('createKP', {
    nip: '198505052010012001',
    tmtKp: '2027-01-01',
    jenisKp: 'Reguler',
    golonganBaru: 'III/c'
  }, mukTok);
  assert.equal(created.success, true);
  assert.equal(created.data.record.record_id, 'KP-202701-0001');
  assert.equal(created.data.record.golongan_lama, 'III/b');
  assert.equal(created.data.provisional.openDecision, 'OPEN-02');
  assert.equal(created.data.verifications.length, 2, 'Dynamic KP_REQUIRED_TEAMS respected');

  const list = call('getKPList', {}, mukTok);
  assert.equal(list.data.provisional.isProvisional, true);
  assert.equal(list.data.items.length, 1);
});

test('5.1-5.6-E1: Google Sheets native Date cells serialize cleanly over RPC for Pensiun/Mutasi/KP/Detail360 and BMNP RBAC is enforced', () => {
  const sheetsMap = new Map();
  const makeDateSimSheet = (name) => {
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
              vr.forEach((v, j) => {
                // Simulasi perilaku nyata Google Sheets: auto-parse YYYY-MM-DD menjadi native Date serial
                if (ri > 0 && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
                  data[ri][c - 1 + j] = new Date(`${v}T00:00:00+07:00`);
                } else {
                  data[ri][c - 1 + j] = v;
                }
              });
            });
            return this;
          }
        };
      }
    };
  };
  const ss = {
    getSheetByName: (n) => sheetsMap.get(n) || null,
    insertSheet: (n) => { const s = makeDateSimSheet(n); sheetsMap.set(n, s); return s; }
  };
  const props = new Map([['APP_ENV', 'DEV'], ['DB_SPREADSHEET_ID', 'MOCK'], ['DEV_DUMMY_SEED_PASSWORD', PW]]);
  const cacheMap = new Map();
  const ctx = vm.createContext({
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
  BACKEND_FILES.forEach((f) => vm.runInContext(read(f), ctx, { filename: f }));
  ctx.initializeDatabase({ seedDummyUsers: true, dummyPassword: PW });
  ctx.ensureRolePermissionsSeeded();
  ctx.dbInsertRow('PERIODS', { period_id: 'PRD-2027-01', year: 2027, month: 1, quarter: 'Q1', semester: 'S1', label: 'Januari 2027', period_status: 'AKTIF' });

  const hasDateInstance = (val) => {
    if (Object.prototype.toString.call(val) === '[object Date]') return true;
    if (Array.isArray(val)) return val.some(hasDateInstance);
    if (val && typeof val === 'object') return Object.keys(val).some((k) => hasDateInstance(val[k]));
    return false;
  };
  const callRaw = (action, payload, token) =>
    ctx.dispatchApiRequest({ action, sessionToken: token, payload: payload || {} });

  const mukTok = callRaw('loginUser', { username: 'mukesra.koord', password: PW }, null).data.sessionToken;
  const bmnpTok = callRaw('loginUser', { username: 'bmnp.verif1', password: PW }, null).data.sessionToken;
  const nip = '197001011995031000';

  assert.equal(callRaw('createMasterPegawai', {
    nip,
    nama: 'Pegawai Dummy Tanggal',
    unitKerja: 'Unit Uji',
    pangkatGolongan: 'III/b',
    tmtGolongan: '2025-04-01',
    lksdm: '1'
  }, mukTok).success, true);

  assert.equal(callRaw('createPensiun', { nip, jenisPemberhentian: 'BUP', tmtPensiun: '2027-01-01', noSkPensiun: 'SK-PSN-D1' }, mukTok).success, true);
  assert.equal(callRaw('createMutasi', { nip, instansiPenerima: 'Kementerian Uji', tmtMutasi: '2027-01-10', noSkMutasi: 'SK-MUT-D1' }, mukTok).success, true);
  assert.equal(callRaw('createKP', { nip, jenisKp: 'Reguler', golonganBaru: 'III/c', tmtKp: '2027-01-01' }, mukTok).success, true);

  // Inject native Date directly into created_at as well to verify TIMESTAMP normalization
  const psnSheet = sheetsMap.get('MASTER_PENSIUN');
  const psnIdx = ctx.getDbColumnIndexMap('MASTER_PENSIUN');
  psnSheet.getRange(2, psnIdx.created_at + 1, 1, 1).setValues([[new Date('2026-12-26T02:00:00.000Z')]]);

  // Read back WITHOUT JSON round-trip to prove zero Date instances leak to google.script.run
  const pList = callRaw('getPensiunList', {}, mukTok);
  assert.equal(pList.success, true);
  assert.equal(hasDateInstance(pList), false, 'getPensiunList must contain zero Date objects');
  assert.equal(pList.data.items.length, 1);
  assert.equal(pList.data.items[0].nip, nip);
  assert.equal(pList.data.items[0].tmt_pensiun, '2027-01-01');
  assert.equal(pList.data.items[0].created_at, '2026-12-26T09:00:00+07:00');

  const mList = callRaw('getMutasiList', {}, mukTok);
  assert.equal(mList.success, true);
  assert.equal(hasDateInstance(mList), false, 'getMutasiList must contain zero Date objects');
  assert.equal(mList.data.items.length, 1);
  assert.equal(mList.data.items[0].nip, nip);
  assert.equal(mList.data.items[0].tmt_mutasi, '2027-01-10');

  const kList = callRaw('getKPList', {}, mukTok);
  assert.equal(kList.success, true);
  assert.equal(hasDateInstance(kList), false, 'getKPList must contain zero Date objects');
  assert.equal(kList.data.items.length, 1);
  assert.equal(kList.data.items[0].nip, nip);
  assert.equal(kList.data.items[0].tmt_kp, '2027-01-01');
  assert.equal(kList.data.provisional.openDecision, 'OPEN-02');

  const detail = callRaw('getPegawaiDetail', { nip }, mukTok);
  assert.equal(detail.success, true);
  assert.equal(hasDateInstance(detail), false, 'getPegawaiDetail must contain zero Date objects');
  assert.equal(detail.data.nip, nip);
  assert.equal(detail.data.pegawai.tmt_golongan, '2025-04-01');
  assert.equal(detail.data.processHistory.pensiun.length, 1);
  assert.equal(detail.data.processHistory.mutasi.length, 1);
  assert.equal(detail.data.processHistory.kp.length, 1);

  // Defense-in-depth sanitizeForGasRpc check
  const dirty = ctx.sanitizeForGasRpc({ d: new Date('2026-12-31T17:00:00.000Z'), u: undefined, n: NaN, ok: 'x' });
  assert.equal(hasDateInstance(dirty), false);
  assert.equal(dirty.d, '2027-01-01T00:00:00+07:00');
  assert.equal(Object.prototype.hasOwnProperty.call(dirty, 'u'), false);
  assert.equal(dirty.n, null);

  // Backend RBAC enforcement for BMNP
  const forbiddenCalls = [
    ['listMasterPegawai', {}],
    ['createMasterPegawai', { nip: '197001011995031999', nama: 'Uji' }],
    ['createPensiun', { nip, jenisPemberhentian: 'BUP', tmtPensiun: '2027-01-01' }],
    ['createMutasi', { nip, instansiPenerima: 'X', tmtMutasi: '2027-01-01' }],
    ['createKP', { nip, jenisKp: 'Reguler', golonganBaru: 'III/c', tmtKp: '2027-01-01' }],
    ['updatePensiun', { recordId: 'PSN-202701-0001', keterangan: 'X', expectedVersion: 1 }]
  ];
  for (const [act, pl] of forbiddenCalls) {
    const r = callRaw(act, pl, bmnpTok);
    assert.equal(r.success, false, `BMNP must be denied on ${act}`);
    assert.equal(r.errors[0].code, 'RBAC_FORBIDDEN', `BMNP must get RBAC_FORBIDDEN on ${act}`);
  }
});
