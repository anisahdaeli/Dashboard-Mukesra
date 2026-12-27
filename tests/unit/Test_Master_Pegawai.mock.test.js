'use strict';

/**
 * Unit & integration test mock untuk Fase 5 Modul 5.1 & 5.6:
 * src/backend/master-data/Master_Pegawai.gs
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const PW = 'DummyMaster!2026';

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

  const call = (action, payload, token, extra = {}) =>
    JSON.parse(JSON.stringify(ctx.dispatchApiRequest(Object.assign({ action, sessionToken: token, payload: payload || {} }, extra))));
  const login = (username) => call('loginUser', { username, password: PW }, null).data.sessionToken;
  return { ctx, call, login };
}

test('5.1-A1: Master_Pegawai.gs has zero direct GAS I/O calls', () => {
  const clean = read('src/backend/master-data/Master_Pegawai.gs')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  for (const forbidden of ['SpreadsheetApp', 'DriveApp', 'CacheService', 'LockService']) {
    assert.equal(clean.includes(forbidden), false, `Forbidden reference ${forbidden}`);
  }
});

test('5.1-B1: createMasterPegawai, searchPegawaiByNip, listMasterPegawai, and duplicate NIP rejection', () => {
  const { call, login } = createEnv();
  const mukTok = login('mukesra.koord');
  const verifTok = login('bmnp.verif1');

  // Invalid NIP rejected (non-18 digit & numeric)
  assert.equal(call('createMasterPegawai', { nip: '12345', nama: 'Salah NIP' }, mukTok).errors[0].code, 'VALIDATION_ERROR');
  assert.equal(call('createMasterPegawai', { nip: 197001011995031001, nama: 'Tipe Number' }, mukTok).errors[0].code, 'VALIDATION_ERROR');

  // Valid create
  const created = call('createMasterPegawai', {
    nip: '197001011995031000',
    nama: 'Pegawai Dummy Utama',
    noHp: '081200000010',
    email: 'pegawai.dummy@example.test',
    jabatan: 'Analis Dummy',
    pangkatGolongan: 'III/d',
    instansiAsal: 'Instansi Lama Dummy',
    unitKerja: 'Biro SDM Dummy',
    lksdm: '1',
    statusKepegawaian: 'PNS'
  }, mukTok);
  assert.equal(created.success, true);
  assert.equal(created.data.pegawai.pegawai_id, 'PGW-000001');
  assert.equal(created.data.pegawai.nip, '197001011995031000');

  // Duplicate NIP rejected
  const dup = call('createMasterPegawai', { nip: '197001011995031000', nama: 'Duplikat' }, mukTok);
  assert.equal(dup.success, false);
  assert.equal(dup.errors[0].code, 'DUPLICATE_NIP_PROCESS');

  // Search existing & missing
  const found = call('searchPegawaiByNip', { nip: '197001011995031000' }, mukTok);
  assert.equal(found.data.found, true);
  assert.equal(found.data.pegawai.nama, 'Pegawai Dummy Utama');

  const missing = call('searchPegawaiByNip', { nip: '197001011995031999' }, mukTok);
  assert.equal(missing.data.found, false);
  assert.equal(call('searchPegawaiByNip', { nip: '197001011995031999', requireExists: true }, mukTok).errors[0].code, 'NIP_NOT_FOUND');

  // List & filter
  const list = call('listMasterPegawai', { search: 'Utama', filters: { lksdm: '1' } }, mukTok);
  assert.equal(list.data.items.length, 1);

  // Verifikator blocked from search/list/create
  assert.equal(call('listMasterPegawai', {}, verifTok).errors[0].code, 'RBAC_FORBIDDEN');
  assert.equal(call('searchPegawaiByNip', { nip: '197001011995031000' }, verifTok).errors[0].code, 'RBAC_FORBIDDEN');
  assert.equal(call('createMasterPegawai', { nip: '197001011995031002', nama: 'Ditolak' }, verifTok).errors[0].code, 'RBAC_FORBIDDEN');
});

test('5.1-C1: updateMasterPegawai enforces VERSION_CONFLICT, forbids changing NIP, and logs AUDIT_LOG', () => {
  const { ctx, call, login } = createEnv();
  const adminTok = login('admin.data1');

  const created = call('createMasterPegawai', { nip: '197102021996031001', nama: 'Pegawai Awal', lksdm: '2' }, adminTok);
  const id = created.data.pegawai.pegawai_id;

  // Forbid NIP mutation
  assert.equal(call('updateMasterPegawai', { pegawaiId: id, nip: '197102021996031999', expectedVersion: 1 }, adminTok).errors[0].code, 'VALIDATION_ERROR');

  // Valid update
  const upd = call('updateMasterPegawai', { pegawaiId: id, nama: 'Pegawai Revisi', unitKerja: 'Pusat Baru', expectedVersion: 1 }, adminTok);
  assert.equal(upd.success, true);
  assert.equal(upd.data.pegawai.version, 2);
  assert.equal(upd.data.pegawai.nama, 'Pegawai Revisi');

  // Stale version conflict
  assert.equal(call('updateMasterPegawai', { pegawaiId: id, nama: 'Basi', expectedVersion: 1 }, adminTok).errors[0].code, 'VERSION_CONFLICT');

  const auditRows = JSON.parse(JSON.stringify(ctx.dbFindAll('AUDIT_LOG'))).filter((a) => a.entity_id === id);
  assert.equal(auditRows.length, 2);
});

test('5.6-D1: getPegawaiDetail returns 360° history (Pensiun/Mutasi/KP) and enforces read-only flags for Verifikator', () => {
  const { call, login } = createEnv();
  const mukTok = login('mukesra.koord');
  const verifTok = login('bmnp.verif1');

  call('createMasterPegawai', { nip: '197203031997031001', nama: 'Pegawai Lengkap', pangkatGolongan: 'III/c' }, mukTok);
  call('createPensiun', { nip: '197203031997031001', jenisPemberhentian: 'BUP', tmtPensiun: '2027-01-01' }, mukTok);
  call('createMutasi', { nip: '197203031997031001', instansiPenerima: 'Kementerian Dummy', tmtMutasi: '2027-01-15' }, mukTok);
  call('createKP', { nip: '197203031997031001', tmtKp: '2027-01-20', golonganBaru: 'III/d' }, mukTok);

  const detailVerif = call('getPegawaiDetail', { nip: '197203031997031001' }, verifTok);
  assert.equal(detailVerif.success, true);
  assert.equal(detailVerif.data.summary.pensiunCount, 1);
  assert.equal(detailVerif.data.summary.mutasiCount, 1);
  assert.equal(detailVerif.data.summary.kpCount, 1);
  assert.equal(detailVerif.data.permissions.canEditPegawai, false);
  assert.equal(detailVerif.data.permissions.canCreateMutasi, false);
  assert.equal(detailVerif.data.provisional.kp.openDecision, 'OPEN-02');

  const detailAdmin = call('getPegawaiDetail', { nip: '197203031997031001' }, mukTok);
  assert.equal(detailAdmin.data.permissions.canEditPegawai, true);
  assert.equal(detailAdmin.data.permissions.canCreateMutasi, true);

  assert.equal(call('getPegawaiDetail', { nip: '197203031997039999' }, verifTok).errors[0].code, 'NIP_NOT_FOUND');
});
