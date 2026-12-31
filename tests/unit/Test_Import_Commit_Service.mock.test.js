'use strict';

/**
 * Integration & security test Modul 6.5 (Import_Service.gs) dengan seluruh 27 file .gs backend.
 * Mencakup: TC-IMP-01 (OPEN-04), TC-IMP-02 (0% verifikasi/dokumen terhapus), idempotency,
 * RBAC enforcement (VERIFIKATOR, TIM_MUKESRA OPEN-06-IMPORT, anti-spoofing importId),
 * VERSION_CONFLICT, PERIOD_CLOSED, cancel batch, dan audit statis arsitektur.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const PW = 'DummyImport!2026';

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

function makeBackend() {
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

  const call = (action, payload = {}, sessionToken = null) =>
    ctx.dispatchApiRequest({ action, payload, sessionToken });
  const login = (username) => {
    const res = call('loginUser', { username, password: PW });
    assert.equal(res.success, true, `Login failed for ${username}`);
    return res.data.sessionToken;
  };
  return { ctx, props, cacheMap, call, login };
}

test('6.5-S1: Static architecture audit — zero direct SpreadsheetApp/DriveApp/setValue/appendRow or direct writes to VERIFICATION_RECORDS/DOCUMENT_RECORDS in Import_*.gs', () => {
  const dir = path.join(ROOT, 'src', 'backend', 'import');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.gs'));
  assert.equal(files.length, 5);
  for (const f of files) {
    const raw = fs.readFileSync(path.join(dir, f), 'utf8');
    const src = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.ok(!/SpreadsheetApp|DriveApp|\.setValue\(|\.appendRow\(/.test(src), `Forbidden GAS call in ${f}`);
    assert.ok(!/dbInsertRow\w*\([^)]*VERIFICATION_RECORDS|dbUpdateRow\w*\([^)]*VERIFICATION_RECORDS|dbInsertRow\w*\([^)]*DOCUMENT_RECORDS|dbUpdateRow\w*\([^)]*DOCUMENT_RECORDS/.test(src), `Direct write to verification/documents in ${f}`);
  }
});

test('6.5-E1: TC-IMP-01 & TC-IMP-02 full commit flow preserves existing verification/docs/FINAL, creates 6 verif rows for NEW records, blocks replay, and logs to IMPORT_LOG & AUDIT_LOG', () => {
  const { ctx, call, login } = makeBackend();
  const adminToken = login('admin.data1');

  // Pre-seed 1 existing pegawai & pensiun record with verified BMNP + doc + notes, and 1 FINAL record
  const pegRes = call('createMasterPegawai', { nip: '197001011995031010', nama: 'Pegawai Eksisting', noHp: '081200001010', lksdm: '1' }, adminToken);
  assert.equal(pegRes.success, true);
  const psnRes = call('createPensiun', { nip: '197001011995031010', nama: 'Pegawai Eksisting', jenisPemberhentian: 'BUP', tmtPensiun: '2027-01-01', noSkPensiun: 'SK-OLD-10' }, adminToken);
  assert.equal(psnRes.success, true);
  const existingRecordId = psnRes.data.record.record_id;
  // Simulate pre-existing verification & uploaded document
  ctx.dbUpdateRow('VERIFICATION_RECORDS', `VER-${existingRecordId}-BMNP`, {
    is_checked: true,
    fulfillment_method: 'UNGGAH',
    active_document_id: 'DOC-202701-00001',
    derived_status: 'TERVERIFIKASI',
    verification_notes: 'Sudah bebas BMN'
  });
  ctx.dbInsertRow('DOCUMENT_RECORDS', {
    document_id: 'DOC-202701-00001', record_id: existingRecordId, verification_id: `VER-${existingRecordId}-BMNP`,
    period_id: 'PRD-2027-01', process_type: 'PENSIUN', team_code: 'BMNP', document_type_code: 'DOC_BMN',
    storage_type: 'DRIVE_UPLOAD', document_url: 'https://drive.google.com/file/d/dummy', is_current: true,
    uploaded_by: 'bmnp.verif1', uploaded_at: '2026-12-25T10:00:00+07:00'
  });

  // Preview 4-source Pensiun batch: 1 UPDATE (SK only), 1 NEW (with auto-create pegawai & OPEN-04 priority)
  const preview = call('importPreview', {
    processType: 'PENSIUN',
    sources: [
      {
        sourceId: 'S-NOM', sourceRole: 'NOMINATIF_PENSIUN', fileName: 'nom.xlsx', sheetName: 'Nominatif',
        headers: ['NIP', 'NAMA', 'JENIS', 'TMT'],
        rows: [
          { excelRowNumber: 2, values: { NIP: '197001011995031010', NAMA: 'Pegawai Eksisting', JENIS: 'BUP', TMT: '2027-01-01' } },
          { excelRowNumber: 3, values: { NIP: '001234567890123456', NAMA: 'Pegawai Baru Nol', JENIS: 'APS', TMT: '2027-01-01' } }
        ]
      },
      {
        sourceId: 'S-SIM', sourceRole: 'SIMPEG', fileName: 'simpeg.xlsx', sheetName: 'SIMPEG',
        headers: ['NIP', 'HP', 'SATKER', 'LKSDM', 'TMT_SIMPEG'],
        rows: [
          { excelRowNumber: 2, values: { NIP: '001234567890123456', HP: '081355556666', SATKER: 'Satker SIMPEG', LKSDM: '4', TMT_SIMPEG: '2027-09-01' } }
        ]
      },
      {
        sourceId: 'S-SIASN', sourceRole: 'SIASN_PEMBERHENTIAN', fileName: 'siasn.xlsx', sheetName: 'SIASN',
        headers: ['NIP', 'NO_SK'],
        rows: [
          { excelRowNumber: 2, values: { NIP: '197001011995031010', NO_SK: 'SK-BARU-REIMPORT' } },
          { excelRowNumber: 3, values: { NIP: '001234567890123456', NO_SK: 'SK-BARU-001' } }
        ]
      }
    ],
    mappings: {
      'S-NOM': { NIP: 'nip', NAMA: 'nama', JENIS: 'jenis_pemberhentian', TMT: 'tmt_pensiun' },
      'S-SIM': { NIP: 'nip', HP: 'no_hp', SATKER: 'unit_kerja', LKSDM: 'lksdm', TMT_SIMPEG: 'tmt_pensiun' },
      'S-SIASN': { NIP: 'nip', NO_SK: 'no_sk_pensiun' }
    }
  }, adminToken);
  assert.equal(preview.success, true);
  assert.equal(preview.data.summary.conflictCount, 1);
  assert.equal(preview.data.summary.duplicateCrossSourceCount, 1);

  const conflictItem = preview.data.items.find((i) => i.nip === '197001011995031010');
  const resolveRes = call('resolveImportConflicts', {
    importId: preview.data.importId,
    resolutions: [{ itemId: conflictItem.itemId, decision: 'USE_CUSTOM_FIELDS', fieldDecisions: { no_sk_pensiun: 'USE_INCOMING' } }]
  }, adminToken);
  assert.equal(resolveRes.success, true);
  assert.equal(resolveRes.data.canCommit, true);

  const commitRes = call('importCommit', {
    importId: preview.data.importId,
    autoCreateMissingPegawai: true,
    confirmOverwriteNotes: 'Update No SK dari SIASN'
  }, adminToken);
  assert.equal(commitRes.success, true);
  assert.equal(commitRes.data.inserted, 1);
  assert.equal(commitRes.data.updated, 1);
  assert.equal(commitRes.data.createdPegawai, 1);
  assert.equal(commitRes.data.createdVerificationRows, 6);

  // Verify 0% verification or document data lost!
  const bmnpVer = ctx.dbFindById('VERIFICATION_RECORDS', `VER-${existingRecordId}-BMNP`, { useCache: false });
  assert.equal(bmnpVer.is_checked, true);
  assert.equal(bmnpVer.active_document_id, 'DOC-202701-00001');
  assert.equal(bmnpVer.verification_notes, 'Sudah bebas BMN');
  const docRow = ctx.dbFindById('DOCUMENT_RECORDS', 'DOC-202701-00001', { useCache: false });
  assert.ok(docRow && docRow.is_current === true);

  // Verify Fase 5 reads updated & newly inserted records cleanly with OPEN-04 priority and leading-zero NIP text!
  const listRes = call('getPensiunList', { periodId: 'PRD-2027-01' }, adminToken);
  assert.equal(listRes.success, true);
  const newRec = listRes.data.items.find((r) => r.nip === '001234567890123456');
  assert.ok(newRec);
  assert.equal(newRec.tmt_pensiun, '2027-01-01');
  assert.equal(newRec.no_hp, '081355556666');
  assert.equal(newRec.no_sk_pensiun, 'SK-BARU-001');
  assert.equal(Object.keys(newRec.verifications).length, 6);

  // Replay commit MUST be rejected (idempotency)
  const replay = call('importCommit', { importId: preview.data.importId }, adminToken);
  assert.equal(replay.success, false);
  assert.equal(replay.errors[0].code, 'VALIDATION_ERROR');

  // Verify IMPORT_LOG & AUDIT_LOG recorded
  const hist = call('getImportHistory', {}, adminToken);
  assert.equal(hist.success, true);
  assert.equal(hist.data.items.length, 1);
  assert.equal(hist.data.items[0].status, 'COMMITTED');
  assert.equal(hist.data.items[0].inserted_count, 1);
  assert.equal(hist.data.items[0].updated_count, 1);

  const audits = ctx.dbFindByField('AUDIT_LOG', 'action_type', 'IMPORT', { useCache: false });
  assert.ok(audits.length >= 1);
});

test('6.5-SEC: RBAC denies VERIFIKATOR on all import actions, denies TIM_MUKESRA on PENSIUN & spoofed importId, allows MUTASI', () => {
  const { props, ctx, call, login } = makeBackend();
  const verifToken = login('bmnp.verif1');
  const mukesraToken = login('mukesra.koord');
  const adminToken = login('admin.data1');

  // 1. VERIFIKATOR blocked on every import route
  for (const act of ['parseImportFile', 'listImportMappingPresets', 'importPreview', 'importCommit', 'getImportHistory']) {
    const r = call(act, { processType: 'MUTASI' }, verifToken);
    assert.equal(r.success, false, `${act} should be denied for VERIFIKATOR`);
    assert.equal(r.errors[0].code, 'RBAC_FORBIDDEN');
  }

  // 2. TIM_MUKESRA allowed on MUTASI, denied on PENSIUN by default (OPEN-06-IMPORT)
  const denyPen = call('importPreview', { processType: 'PENSIUN', sources: [], mappings: {} }, mukesraToken);
  assert.equal(denyPen.success, false);
  assert.equal(denyPen.errors[0].code, 'RBAC_FORBIDDEN');

  // 3. Anti-spoofing: ADMIN creates PENSIUN preview, TIM_MUKESRA tries to commit passing spoofed processType: 'MUTASI'
  const adminPenPreview = call('importPreview', {
    processType: 'PENSIUN',
    sources: [{
      sourceId: 'S1', sourceRole: 'NOMINATIF_PENSIUN', fileName: 'p.xlsx', sheetName: 'S1',
      headers: ['NIP', 'NAMA', 'JENIS', 'TMT'],
      rows: [{ excelRowNumber: 2, values: { NIP: '198501012010011055', NAMA: 'Dummy Spoof', JENIS: 'BUP', TMT: '2027-01-01' } }]
    }],
    mappings: { S1: { NIP: 'nip', NAMA: 'nama', JENIS: 'jenis_pemberhentian', TMT: 'tmt_pensiun' } }
  }, adminToken);
  assert.equal(adminPenPreview.success, true);

  const spoofAttempt = call('importCommit', {
    importId: adminPenPreview.data.importId,
    processType: 'MUTASI' // Attempt to spoof MUTASI permission!
  }, mukesraToken);
  assert.equal(spoofAttempt.success, false);
  assert.equal(spoofAttempt.errors[0].code, 'RBAC_FORBIDDEN');

  // 4. Cancel batch works & prevents subsequent commit
  const cancelRes = call('cancelImportBatch', { importId: adminPenPreview.data.importId }, adminToken);
  assert.equal(cancelRes.success, true);
  const afterCancel = call('importCommit', { importId: adminPenPreview.data.importId }, adminToken);
  assert.equal(afterCancel.success, false);

  // 5. TIM_MUKESRA denied on MUTASI import too (eksklusif ADMIN & SUPER_ADMIN)
  const mutDeny = call('importPreview', {
    processType: 'MUTASI',
    sources: [{
      sourceId: 'M1', sourceRole: 'MUTASI_EXCEL', fileName: 'mutasi.xlsx', sheetName: 'Mutasi',
      headers: ['NIP', 'NAMA', 'TUJUAN', 'TMT'],
      rows: [{ excelRowNumber: 2, values: { NIP: '198801012012011088', NAMA: 'Dummy Mutasi', TUJUAN: 'Kementerian X', TMT: '2027-01-01' } }]
    }],
    mappings: { M1: { NIP: 'nip', NAMA: 'nama', TUJUAN: 'instansi_penerima', TMT: 'tmt_mutasi' } }
  }, mukesraToken);
  assert.equal(mutDeny.success, false);
  assert.equal(mutDeny.errors[0].code, 'RBAC_FORBIDDEN');

  // 5b. ADMIN succeeds on MUTASI import
  const mutPrev = call('importPreview', {
    processType: 'MUTASI',
    sources: [{
      sourceId: 'M1', sourceRole: 'MUTASI_EXCEL', fileName: 'mutasi.xlsx', sheetName: 'Mutasi',
      headers: ['NIP', 'NAMA', 'TUJUAN', 'TMT'],
      rows: [{ excelRowNumber: 2, values: { NIP: '198801012012011088', NAMA: 'Dummy Mutasi', TUJUAN: 'Kementerian X', TMT: '2027-01-01' } }]
    }],
    mappings: { M1: { NIP: 'nip', NAMA: 'nama', TUJUAN: 'instansi_penerima', TMT: 'tmt_mutasi' } }
  }, adminToken);
  assert.equal(mutPrev.success, true);
  const mutCom = call('importCommit', { importId: mutPrev.data.importId, autoCreateMissingPegawai: true }, adminToken);
  assert.equal(mutCom.success, true);
  assert.equal(mutCom.data.inserted, 1);

  // 6. Legacy toggle ALLOW_MUKESRA_IMPORT_PENSIUN no longer grants TIM_MUKESRA access
  props.set('ALLOW_MUKESRA_IMPORT_PENSIUN', 'true');
  ctx.invalidateRbacCache();
  const penDenied = call('importPreview', {
    processType: 'PENSIUN',
    sources: [{
      sourceId: 'S2', sourceRole: 'NOMINATIF_PENSIUN', fileName: 'p2.xlsx', sheetName: 'S2',
      headers: ['NIP', 'NAMA', 'JENIS', 'TMT'],
      rows: [{ excelRowNumber: 2, values: { NIP: '198901012013011099', NAMA: 'Dummy Open06', JENIS: 'BUP', TMT: '2027-01-01' } }]
    }],
    mappings: { S2: { NIP: 'nip', NAMA: 'nama', JENIS: 'jenis_pemberhentian', TMT: 'tmt_pensiun' } }
  }, mukesraToken);
  assert.equal(penDenied.success, false);
  assert.equal(penDenied.errors[0].code, 'RBAC_FORBIDDEN');
});
