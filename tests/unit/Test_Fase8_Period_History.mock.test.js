'use strict';

/**
 * Pengujian otomatis Fase 8 — Period & History (Modul 8.1–8.4):
 * - 8.1 Manajemen periode bulanan, pemetaan otomatis Triwulan (T1–T4) & Semester (S1–S2),
 *       pencegahan duplikasi (tahun+bulan), single AKTIF rule, syncPeriodsFromData idempoten,
 *       AUDIT_LOG & kenaikan data_version.
 * - 8.2 Isolasi histori & Carry Forward idempoten (Jan -> Feb -> Mar, data Januari utuh,
 *       eksekusi ulang tidak menduplikasi baris, default mengecualikan record FINAL,
 *       kloning pointer dokumen aktif tanpa memodifikasi dokumen sumber).
 * - 8.3 Snapshot & Penguncian Periode (closePeriod membuat PERIOD_SNAPSHOTS,
 *       penolakan mutasi backend PERIOD_CLOSED untuk verifikasi/upload/link/create/update/import/finalize,
 *       verifikator tetap bisa bekerja di periode aktif lain, reopenPeriod khusus ADMIN/SUPER_ADMIN
 *       wajib alasan tertulis & tercatat di AUDIT_LOG).
 * - 8.4 Analisis Lintas Periode (matriks Detail Pegawai 360° Jan–Mar 6 tim,
 *       agregasi Bulanan/Triwulan/Semester/Tahunan akurat membedakan Posisi Akhir, Pegawai Unik,
 *       dan Aktivitas Verifikasi).
 * - 8.5 Keamanan Mode Belum Login (getPublicPeriodAnalytics & getPublicMonitoringDashboard
 *       tanpa NIP, No. HP, tautan dokumen, drive_file_id, atau catatan internal) + audit statis
 *       (zero hex luar Styles_Theme.html, zero .innerHTML, zero direct SpreadsheetApp/DriveApp/
 *       CacheService/LockService di src/backend/periods/*.gs, zero duplikat HTML id di doGet()).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const PW = 'DummyPeriodFase8!2026';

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
  'src/backend/import/Import_Service.gs',
  'src/backend/verification/Verification_Validator.gs',
  'src/backend/verification/Verification_Workflow.gs',
  'src/backend/verification/Verification_Finalization.gs',
  'src/backend/verification/Verification_Service.gs',
  'src/backend/documents/Document_Permission.gs',
  'src/backend/documents/Document_Upload.gs',
  'src/backend/documents/Document_Repository.gs',
  'src/backend/documents/Document_Service.gs',
  'src/backend/periods/Period_Snapshot.gs',
  'src/backend/periods/Period_CarryForward.gs',
  'src/backend/periods/Period_Analytics.gs',
  'src/backend/periods/Period_Service.gs'
];

function makeDriveMock() {
  let idSeq = 1;
  const createdFiles = [];
  const makeFolder = (name, folderPath) => {
    const subFolders = new Map();
    return {
      getName: () => name,
      getId: () => 'FLD-' + name,
      setSharing() {},
      setTrashed() {},
      getFoldersByName: (n) => {
        const hit = subFolders.get(n);
        let done = !hit;
        return { hasNext: () => !done, next: () => { done = true; return hit; } };
      },
      createFolder: (n) => {
        const f = makeFolder(n, folderPath + '/' + n);
        subFolders.set(n, f);
        return f;
      },
      createFile: (blob) => {
        const fid = 'DRV-FILE-' + (idSeq++);
        const rec = { id: fid, name: blob.name, url: 'https://drive.google.com/file/d/' + fid + '/view', folderPath };
        createdFiles.push(rec);
        return { getId: () => fid, getUrl: () => rec.url, setSharing() {} };
      }
    };
  };
  const root = makeFolder('ROOT_DEV', 'MUKESRA_DOCS_DEV');
  return {
    createdFiles,
    DriveApp: {
      Access: { PRIVATE: 'PRIVATE' },
      Permission: { NONE: 'NONE' },
      getFolderById: () => root
    }
  };
}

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
      deleteRows(sr, c) { data.splice(sr - 1, c); },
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
  const ss = {
    getSheetByName: (n) => sheets.get(n) || null,
    insertSheet: (n) => { const s = makeSheet(n); sheets.set(n, s); return s; }
  };
  const props = new Map([
    ['APP_ENV', 'DEV'],
    ['DB_SPREADSHEET_ID', 'MOCK'],
    ['DRIVE_ROOT_FOLDER_ID', 'MOCK_DRIVE_ROOT'],
    ['DEV_DUMMY_SEED_PASSWORD', PW]
  ]);
  const cacheStore = new Map();
  const drive = makeDriveMock();

  const ctx = vm.createContext({
    console: { info() {}, warn() {}, error() {}, debug() {} },
    Date, Math, JSON, Object, Array, String, Number, Boolean, RegExp, Error, Promise, parseInt, parseFloat, isNaN, isFinite,
    SpreadsheetApp: { openById: () => ss, getActiveSpreadsheet: () => ss, flush() {} },
    DriveApp: drive.DriveApp,
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (props.has(k) ? props.get(k) : null),
        setProperty: (k, v) => props.set(k, String(v)),
        deleteProperty: (k) => props.delete(k)
      })
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => (cacheStore.has(k) ? cacheStore.get(k) : null),
        put: (k, v) => cacheStore.set(k, String(v)),
        putAll: (obj) => Object.keys(obj).forEach((k) => cacheStore.set(k, String(obj[k]))),
        getAll: (keys) => {
          const out = {};
          keys.forEach((k) => { if (cacheStore.has(k)) out[k] = cacheStore.get(k); });
          return out;
        },
        remove: (k) => cacheStore.delete(k),
        removeAll: (keys) => keys.forEach((k) => cacheStore.delete(k))
      })
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
    Utilities: {
      Charset: { UTF_8: 'UTF-8' },
      DigestAlgorithm: { SHA_256: 'SHA-256' },
      getUuid: () => crypto.randomUUID(),
      computeDigest: (_a, input) => Array.from(crypto.createHash('sha256').update(String(input), 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b)),
      formatDate: (d, _tz, pat) => {
        const p = (n) => String(n).padStart(2, '0');
        return pat === 'yyyyMMdd'
          ? `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}`
          : `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
      },
      newBlob: (bytes, contentType, name) => ({ bytes, contentType, name }),
      base64Encode: (v) => Buffer.from(v).toString('base64'),
      base64Decode: (s) => Array.from(Buffer.from(s, 'base64'))
    }
  });

  for (const rel of BACKEND_FILES) vm.runInContext(read(rel), ctx, { filename: rel });
  ctx.initializeDatabase({ seedDummyUsers: true, dummyPassword: PW });
  ctx.ensureRolePermissionsSeeded();

  const req = (action, payload = {}, sessionToken = null, periodId = null) => ctx.dispatchApiRequest({
    action,
    payload,
    sessionToken,
    periodId,
    clientRequestId: 'REQ-' + crypto.randomBytes(4).toString('hex')
  });
  const login = (username) => {
    const r = req('loginUser', { username, password: PW });
    assert.equal(r.success, true, `Login failed for ${username}: ${r.message}`);
    return r.data.sessionToken;
  };

  return { ctx, req, login, drive };
}

test('8.1: Create Jan/Feb/Mar 2027, auto-map T1/S1, reject duplicate, single AKTIF & syncPeriodsFromData', () => {
  const h = makeHarness();
  const tAdmin = h.login('admin.data1');
  const vBefore = h.ctx.getGlobalDataVersion_();

  const pJan = h.req('createPeriod', { year: 2027, month: 1, activateNow: true }, tAdmin);
  assert.equal(pJan.success, true);
  assert.equal(pJan.data.period.periodId, 'PRD-2027-01');
  assert.equal(pJan.data.period.quarter, 'Q1');
  assert.equal(pJan.data.period.semester, 'S1');
  assert.equal(pJan.data.period.periodStatus, 'AKTIF');

  const pFeb = h.req('createPeriod', { year: 2027, month: 2 }, tAdmin);
  assert.equal(pFeb.success, true);
  assert.equal(pFeb.data.period.quarter, 'Q1');
  assert.equal(pFeb.data.period.semester, 'S1');
  assert.equal(pFeb.data.period.periodStatus, 'DRAFT');

  const pMar = h.req('createPeriod', { year: 2027, month: 3, activateNow: true }, tAdmin);
  assert.equal(pMar.success, true);
  assert.equal(pMar.data.period.periodStatus, 'AKTIF');
  assert.deepEqual(Array.from(pMar.data.deactivatedPeriodIds), ['PRD-2027-01']);

  // Duplikasi tahun+bulan wajib ditolak
  const dup = h.req('createPeriod', { year: 2027, month: 1 }, tAdmin);
  assert.equal(dup.success, false);
  assert.equal(dup.errors[0].code, 'VALIDATION_ERROR');

  // Hanya 1 periode AKTIF
  const list = h.req('getPeriodList', {}, tAdmin);
  assert.equal(list.success, true);
  assert.equal(list.data.items.length, 3);
  assert.equal(list.data.activePeriod.periodId, 'PRD-2027-03');
  const activeCount = list.data.items.filter((x) => x.periodStatus === 'AKTIF').length;
  assert.equal(activeCount, 1);

  // data_version meningkat
  const vAfter = h.ctx.getGlobalDataVersion_();
  assert.notEqual(vAfter, vBefore);

  // syncPeriodsFromData untuk periode historis eksisting
  h.ctx.dbInsertRow('MASTER_PENSIUN', {
    record_id: 'PSN-202704-0001', nip: '197001011995031099', nama: 'Legacy Dummy',
    jenis_pemberhentian: 'BUP', tmt_pensiun: '2027-04-01', period_id: 'PRD-2027-04',
    process_type: 'PENSIUN', record_status: 'AKTIF', data_source: 'MANUAL',
    created_at: '2026-12-30T09:00:00+07:00', created_by: 'admin.data1',
    updated_at: '2026-12-30T09:00:00+07:00', updated_by: 'admin.data1', version: 1
  });
  const listBeforeSync = h.req('getPeriodList', {}, tAdmin);
  assert.ok(listBeforeSync.data.unregisteredPeriodIds.includes('PRD-2027-04'));

  const syncRes = h.req('syncPeriodsFromData', {}, tAdmin);
  assert.equal(syncRes.success, true);
  assert.equal(syncRes.data.registeredCount, 1);
  assert.deepEqual(Array.from(syncRes.data.registeredPeriodIds), ['PRD-2027-04']);

  // Idempoten
  const syncRes2 = h.req('syncPeriodsFromData', {}, tAdmin);
  assert.equal(syncRes2.data.registeredCount, 0);

  // Audit Log tercatat
  const audits = h.ctx.dbFindAll('AUDIT_LOG', { useCache: false });
  assert.ok(audits.some((a) => a.action_type === 'CREATE_PERIOD' && a.period_id === 'PRD-2027-01'));
  assert.ok(audits.some((a) => a.action_type === 'SYNC_PERIODS'));
});

test('8.2: Historical isolation & idempotent Carry Forward (Jan -> Feb -> Mar) + doc pointer clone + skip FINAL', () => {
  const h = makeHarness();
  const tAdmin = h.login('admin.data1');
  const tSuper = h.login('superadmin.dev');
  const tBmnp = h.login('bmnp.verif1');
  const tBpk = h.login('bpk.verif1');

  assert.equal(h.req('createPeriod', { year: 2027, month: 1, activateNow: true }, tAdmin).success, true);
  assert.equal(h.req('createPeriod', { year: 2027, month: 2 }, tAdmin).success, true);
  assert.equal(h.req('createPeriod', { year: 2027, month: 3 }, tAdmin).success, true);

  // Pegawai 1 (akan dibawa Jan -> Feb -> Mar)
  const peg1 = '197001011995031001';
  h.req('createMasterPegawai', { nip: peg1, nama: 'Pegawai Histori A', unitKerja: 'Unit A', lksdm: '1' }, tAdmin);
  const penJan1 = h.req('createPensiun', { nip: peg1, nama: 'Pegawai Histori A', jenisPemberhentian: 'BUP', tmtPensiun: '2027-01-01' }, tAdmin);
  assert.equal(penJan1.success, true);
  const recJan1 = penJan1.data.record.record_id;

  // Pegawai 2 (sudah FINAL di Jan -> harus dilewati default carry forward)
  const peg2 = '197001011995031002';
  h.req('createMasterPegawai', { nip: peg2, nama: 'Pegawai Final B', unitKerja: 'Unit B', lksdm: '2' }, tAdmin);
  const penJan2 = h.req('createPensiun', { nip: peg2, nama: 'Pegawai Final B', jenisPemberhentian: 'BUP', tmtPensiun: '2027-01-01' }, tAdmin);
  const recJan2 = penJan2.data.record.record_id;
  for (const tc of ['BMNP', 'INSPEKTORAT', 'BPK', 'PUSDATIN', 'BKPUK', 'BAGIAN_GAJI']) {
    const r = h.req('submitVerification', {
      recordId: recJan2, processType: 'PENSIUN', teamCode: tc,
      verificationStatus: 'TERVERIFIKASI', fulfillmentMethod: 'SIMPEG', simpegConfirmed: true
    }, tSuper);
    assert.equal(r.success, true);
  }
  assert.equal(h.req('finalizeRecord', { recordId: recJan2, processType: 'PENSIUN' }, tSuper).success, true);

  // Januari: BMNP = Dalam Proses, BPK = Belum Ada
  assert.equal(h.req('submitVerification', {
    recordId: recJan1, processType: 'PENSIUN', teamCode: 'BMNP', verificationStatus: 'DALAM_PROSES'
  }, tBmnp).success, true);

  // Aktifkan Februari lalu preview & execute carry forward
  const febMeta = h.req('getPeriodList', {}, tAdmin).data.items.find((x) => x.periodId === 'PRD-2027-02');
  assert.equal(h.req('activatePeriod', { periodId: 'PRD-2027-02', expectedVersion: febMeta.version }, tAdmin).success, true);

  const prev1 = h.req('previewCarryForward', { sourcePeriodId: 'PRD-2027-01', targetPeriodId: 'PRD-2027-02' }, tAdmin);
  assert.equal(prev1.success, true);
  assert.equal(prev1.data.summary.totalSource, 2);
  assert.equal(prev1.data.summary.eligibleCount, 1);
  assert.equal(prev1.data.summary.skippedFinalCount, 1);

  const exec1 = h.req('executeCarryForward', { sourcePeriodId: 'PRD-2027-01', targetPeriodId: 'PRD-2027-02' }, tAdmin);
  assert.equal(exec1.success, true);
  assert.equal(exec1.data.copiedCount, 1);
  assert.equal(exec1.data.skippedFinalCount, 1);
  const recFeb1 = exec1.data.copiedRecordIds[0];

  // Februari: ubah BPK = Dalam Proses
  assert.equal(h.req('submitVerification', {
    recordId: recFeb1, processType: 'PENSIUN', teamCode: 'BPK', verificationStatus: 'DALAM_PROSES'
  }, tBpk).success, true);

  // Upload dokumen di Februari untuk uji kloning pointer ke Maret
  const pdfB64 = Buffer.from('%PDF-1.4 dummy feb').toString('base64');
  const upFeb = h.req('uploadDocument', {
    recordId: recFeb1, processType: 'PENSIUN', teamCode: 'BMNP',
    filename: 'bmn_feb.pdf', mimeType: 'application/pdf', base64Content: pdfB64
  }, tBmnp);
  assert.equal(upFeb.success, true);

  // Aktifkan Maret, carry forward Feb -> Mar
  const marMeta = h.req('getPeriodList', {}, tAdmin).data.items.find((x) => x.periodId === 'PRD-2027-03');
  assert.equal(h.req('activatePeriod', { periodId: 'PRD-2027-03', expectedVersion: marMeta.version }, tAdmin).success, true);
  const exec2 = h.req('executeCarryForward', { sourcePeriodId: 'PRD-2027-02', targetPeriodId: 'PRD-2027-03' }, tAdmin);
  assert.equal(exec2.success, true);
  assert.equal(exec2.data.copiedCount, 1);
  assert.equal(exec2.data.copiedDocPointersCount, 1);
  const recMar1 = exec2.data.copiedRecordIds[0];

  // Maret: ubah BMNP = Diunggah (memakai pointer hasil clone), BPK = Diunggah
  assert.equal(h.req('submitVerification', {
    recordId: recMar1, processType: 'PENSIUN', teamCode: 'BMNP',
    verificationStatus: 'TERVERIFIKASI', fulfillmentMethod: 'UNGGAH'
  }, tBmnp).success, true);
  assert.equal(h.req('submitVerification', {
    recordId: recMar1, processType: 'PENSIUN', teamCode: 'BPK',
    verificationStatus: 'TERVERIFIKASI', fulfillmentMethod: 'LINK', documentUrl: 'https://example.go.id/bpk-mar.pdf'
  }, tBpk).success, true);

  // Cek Januari TETAP UTUH (tidak tertimpa!)
  const janDetail = h.req('getPensiunDetail', { recordId: recJan1 }, tAdmin);
  assert.equal(janDetail.data.record.verifications.BMNP.derivedStatus, 'DALAM_PROSES');
  assert.equal(janDetail.data.record.verifications.BPK.derivedStatus, 'BELUM_DIVERIFIKASI');

  // Cek Februari TETAP UTUH
  const febDetail = h.req('getPensiunDetail', { recordId: recFeb1 }, tAdmin);
  assert.equal(febDetail.data.record.verifications.BMNP.derivedStatus, 'DALAM_PROSES');
  assert.equal(febDetail.data.record.verifications.BPK.derivedStatus, 'DALAM_PROSES');

  // Uji idempotensi: aktifkan kembali Feb (karena strict 1 periode aktif -> Feb sempat turun ke DRAFT), lalu jalankan ulang Jan -> Feb
  const febMetaRe = h.req('getPeriodList', {}, tAdmin).data.items.find((x) => x.periodId === 'PRD-2027-02');
  assert.equal(h.req('activatePeriod', { periodId: 'PRD-2027-02', expectedVersion: febMetaRe.version }, tAdmin).success, true);
  const execDup = h.req('executeCarryForward', { sourcePeriodId: 'PRD-2027-01', targetPeriodId: 'PRD-2027-02' }, tAdmin);
  assert.equal(execDup.success, true);
  assert.equal(execDup.data.copiedCount, 0);
  assert.equal(execDup.data.skippedExistingCount, 1);
});

test('8.3: Snapshot creation, period lock enforcement across all write APIs, and ADMIN reopen with reason', () => {
  const h = makeHarness();
  const tAdmin = h.login('admin.data1');
  const tMukesra = h.login('mukesra.koord');
  const tBmnp = h.login('bmnp.verif1');

  const jan = h.req('createPeriod', { year: 2027, month: 1, activateNow: true }, tAdmin).data.period;
  const mar = h.req('createPeriod', { year: 2027, month: 3 }, tAdmin).data.period;

  const peg1 = '197001011995031011';
  h.req('createMasterPegawai', { nip: peg1, nama: 'Pegawai Lock Uji', unitKerja: 'Unit Lock', lksdm: '3' }, tAdmin);
  const recJan = h.req('createPensiun', { nip: peg1, nama: 'Pegawai Lock Uji', jenisPemberhentian: 'BUP', tmtPensiun: '2027-01-01' }, tAdmin).data.record.record_id;
  // Maret masih DRAFT -> createPensiun wajib ditolak PERIOD_CLOSED
  const denyDraft = h.req('createPensiun', { nip: peg1, nama: 'Pegawai Lock Uji', jenisPemberhentian: 'BUP', tmtPensiun: '2027-03-01' }, tAdmin);
  assert.equal(denyDraft.success, false);
  assert.equal(denyDraft.errors[0].code, 'PERIOD_CLOSED');

  // Tutup & kunci Januari -> snapshot terbuat
  const closed = h.req('closePeriod', { periodId: 'PRD-2027-01', expectedVersion: jan.version, notes: 'Tutup buku Jan' }, tAdmin);
  assert.equal(closed.success, true);
  assert.equal(closed.data.period.periodStatus, 'DITUTUP');
  assert.ok(closed.data.snapshot && closed.data.snapshot.snapshotId.startsWith('SNP-PRD-2027-01-'));
  assert.equal(closed.data.snapshot.totalRecords, 1);
  assert.equal(closed.data.snapshot.uniqueNipCount, 1);

  const snaps = h.req('getPeriodSnapshots', { periodId: 'PRD-2027-01' }, tBmnp);
  assert.equal(snaps.success, true);
  assert.equal(snaps.data.items.length, 1);

  // Aktifkan Maret lalu buat record Maret
  assert.equal(h.req('activatePeriod', { periodId: 'PRD-2027-03', expectedVersion: mar.version }, tAdmin).success, true);
  const recMarRes = h.req('createPensiun', { nip: peg1, nama: 'Pegawai Lock Uji', jenisPemberhentian: 'BUP', tmtPensiun: '2027-03-01' }, tAdmin);
  assert.equal(recMarRes.success, true);
  const recMar = recMarRes.data.record.record_id;

  // Verifikator ditolak edit/upload/link pada Januari yang terkunci
  const denyVer = h.req('submitVerification', {
    recordId: recJan, processType: 'PENSIUN', teamCode: 'BMNP', verificationStatus: 'DALAM_PROSES'
  }, tBmnp, 'PRD-2027-01');
  assert.equal(denyVer.success, false);
  assert.equal(denyVer.errors[0].code, 'PERIOD_CLOSED');

  const denyUp = h.req('uploadDocument', {
    recordId: recJan, processType: 'PENSIUN', teamCode: 'BMNP',
    filename: 'doc.pdf', mimeType: 'application/pdf', base64Content: Buffer.from('%PDF-1.4').toString('base64')
  }, tBmnp, 'PRD-2027-01');
  assert.equal(denyUp.success, false);
  assert.equal(denyUp.errors[0].code, 'PERIOD_CLOSED');

  const denyLink = h.req('registerDocumentLink', {
    recordId: recJan, processType: 'PENSIUN', teamCode: 'BMNP',
    fulfillmentMethod: 'LINK', url: 'https://example.go.id/lock.pdf'
  }, tBmnp, 'PRD-2027-01');
  assert.equal(denyLink.success, false);
  assert.equal(denyLink.errors[0].code, 'PERIOD_CLOSED');

  // Create pada periode terkunci ditolak
  const denyCreate = h.req('createPensiun', {
    nip: '197001011995031012', nama: 'Ditolak', jenisPemberhentian: 'BUP', tmtPensiun: '2027-01-15'
  }, tAdmin, 'PRD-2027-01');
  assert.equal(denyCreate.success, false);
  assert.equal(denyCreate.errors[0].code, 'PERIOD_CLOSED');

  // Verifikator tetap bisa bekerja di Maret (AKTIF)
  const okMar = h.req('submitVerification', {
    recordId: recMar, processType: 'PENSIUN', teamCode: 'BMNP', verificationStatus: 'DALAM_PROSES'
  }, tBmnp, 'PRD-2027-03');
  assert.equal(okMar.success, true);

  // Non-admin ditolak reopenPeriod
  assert.equal(h.req('reopenPeriod', { periodId: 'PRD-2027-01', reason: 'Coba paksa' }, tBmnp).errors[0].code, 'RBAC_FORBIDDEN');
  assert.equal(h.req('reopenPeriod', { periodId: 'PRD-2027-01', reason: 'Coba paksa' }, tMukesra).errors[0].code, 'RBAC_FORBIDDEN');

  // Admin wajib mengisi alasan min 5 karakter
  const denyNoReason = h.req('reopenPeriod', { periodId: 'PRD-2027-01', reason: 'ok', expectedVersion: closed.data.period.version }, tAdmin);
  assert.equal(denyNoReason.success, false);
  assert.equal(denyNoReason.errors[0].code, 'VALIDATION_ERROR');

  // Admin berhasil membuka kunci dengan alasan tertulis & tercatat di AUDIT_LOG
  const reopened = h.req('reopenPeriod', {
    periodId: 'PRD-2027-01',
    reason: 'Koreksi administrasi berkas Januari sesuai nota dinas',
    expectedVersion: closed.data.period.version
  }, tAdmin);
  assert.equal(reopened.success, true);
  assert.equal(reopened.data.period.periodStatus, 'DIBUKA_KEMBALI');
  const audits = h.ctx.dbFindAll('AUDIT_LOG', { useCache: false });
  assert.ok(audits.some((a) => a.action_type === 'REOPEN' && a.period_id === 'PRD-2027-01' && a.reason.includes('nota dinas')));
});

test('8.4: Cross-period analytics (Month/Q1/S1/Year) & Detail 360° periodMatrix accuracy', () => {
  const h = makeHarness();
  const tAdmin = h.login('admin.data1');
  const tBmnp = h.login('bmnp.verif1');
  const tBpk = h.login('bpk.verif1');

  h.req('createPeriod', { year: 2027, month: 1, activateNow: true }, tAdmin);
  h.req('createPeriod', { year: 2027, month: 2 }, tAdmin);
  h.req('createPeriod', { year: 2027, month: 3 }, tAdmin);

  const nip = '197001011995031021';
  h.req('createMasterPegawai', { nip, nama: 'Pegawai Analitik', unitKerja: 'Unit X', lksdm: '1' }, tAdmin);
  const rJan = h.req('createPensiun', { nip, nama: 'Pegawai Analitik', jenisPemberhentian: 'BUP', tmtPensiun: '2027-01-01' }, tAdmin).data.record.record_id;
  h.req('submitVerification', { recordId: rJan, processType: 'PENSIUN', teamCode: 'BMNP', verificationStatus: 'DALAM_PROSES' }, tBmnp);

  const feb = h.req('getPeriodList', {}, tAdmin).data.items.find((x) => x.periodId === 'PRD-2027-02');
  h.req('activatePeriod', { periodId: 'PRD-2027-02', expectedVersion: feb.version }, tAdmin);
  const rFeb = h.req('executeCarryForward', { sourcePeriodId: 'PRD-2027-01', targetPeriodId: 'PRD-2027-02' }, tAdmin).data.copiedRecordIds[0];
  h.req('submitVerification', { recordId: rFeb, processType: 'PENSIUN', teamCode: 'BPK', verificationStatus: 'DALAM_PROSES' }, tBpk);

  const mar = h.req('getPeriodList', {}, tAdmin).data.items.find((x) => x.periodId === 'PRD-2027-03');
  h.req('activatePeriod', { periodId: 'PRD-2027-03', expectedVersion: mar.version }, tAdmin);
  const rMar = h.req('executeCarryForward', { sourcePeriodId: 'PRD-2027-02', targetPeriodId: 'PRD-2027-03' }, tAdmin).data.copiedRecordIds[0];
  h.req('submitVerification', { recordId: rMar, processType: 'PENSIUN', teamCode: 'BMNP', verificationStatus: 'TERVERIFIKASI', fulfillmentMethod: 'SIMPEG', simpegConfirmed: true }, tBmnp);
  h.req('submitVerification', { recordId: rMar, processType: 'PENSIUN', teamCode: 'BPK', verificationStatus: 'TERVERIFIKASI', fulfillmentMethod: 'LINK', documentUrl: 'https://example.go.id/bpk.pdf' }, tBpk);

  // Detail Pegawai 360° -> periodMatrix Jan/Feb/Mar akurat
  const detail = h.req('getPegawaiDetail', { nip }, tBmnp);
  assert.equal(detail.success, true);
  assert.equal(detail.data.periodMatrix.length, 3);
  const [mJan, mFeb, mMar] = detail.data.periodMatrix;
  assert.equal(mJan.teams.BMNP.statusLabel, 'Dalam Proses');
  assert.equal(mJan.teams.BPK.statusLabel, 'Belum Ada');
  assert.equal(mFeb.teams.BMNP.statusLabel, 'Dalam Proses');
  assert.equal(mFeb.teams.BPK.statusLabel, 'Dalam Proses');
  assert.equal(mMar.teams.BMNP.statusLabel, 'Diunggah');
  assert.equal(mMar.teams.BPK.statusLabel, 'Diunggah');

  // Agregasi Bulanan, Triwulan 1, Semester 1, Tahunan
  const anMonth = h.req('getPeriodAnalytics', { rangeType: 'MONTH', year: 2027, value: 'PRD-2027-01' }, tAdmin);
  assert.equal(anMonth.data.endPosition.totalRecords, 1);
  assert.equal(anMonth.data.uniqueEmployees.totalUniqueNip, 1);

  const anQ1 = h.req('getPeriodAnalytics', { rangeType: 'QUARTER', year: 2027, value: 'Q1' }, tAdmin);
  assert.equal(anQ1.data.monthlySeries.length, 3);
  assert.equal(anQ1.data.endPosition.totalRecords, 3);
  assert.equal(anQ1.data.uniqueEmployees.totalUniqueNip, 1); // Tidak double-count NIP yang sama!
  assert.ok(anQ1.data.verificationActivities.totalActivities >= 4);

  const anS1 = h.req('getPeriodAnalytics', { rangeType: 'SEMESTER', year: 2027, value: 'S1' }, tAdmin);
  assert.equal(anS1.data.endPosition.totalRecords, 3);

  const anYear = h.req('getPeriodAnalytics', { rangeType: 'YEAR', year: 2027 }, tAdmin);
  assert.equal(anYear.data.endPosition.totalRecords, 3);
  assert.equal(anYear.data.endPosition.byTeam.BMNP.diunggah, 1);
  assert.equal(anYear.data.endPosition.byTeam.BPK.diunggah, 1);
});

test('8.5: Public mode privacy (zero PII) & static security/design checks', () => {
  const h = makeHarness();
  const tAdmin = h.login('admin.data1');
  h.req('createPeriod', { year: 2027, month: 1, activateNow: true }, tAdmin);
  h.req('createMasterPegawai', { nip: '197001011995031055', nama: 'Rahasia Uji', noHp: '081111111155' }, tAdmin);
  h.req('createPensiun', { nip: '197001011995031055', nama: 'Rahasia Uji', jenisPemberhentian: 'BUP', tmtPensiun: '2027-01-01' }, tAdmin);

  const pubAn = h.req('getPublicPeriodAnalytics', { rangeType: 'YEAR', year: 2027 }, null);
  assert.equal(pubAn.success, true);
  const pubJson = JSON.stringify(pubAn.data);
  for (const forbidden of ['197001011995031055', '081111111155', 'Rahasia Uji', 'documentUrl', 'activeDocumentId', 'drive_file_id', 'verification_notes']) {
    assert.equal(pubJson.includes(forbidden), false, `Public analytics must not expose ${forbidden}`);
  }

  const pubDash = h.req('getPublicMonitoringDashboard', { processType: 'PENSIUN', periodId: 'PRD-2027-01' }, null);
  assert.equal(pubDash.success, true);
  assert.ok(Array.isArray(pubDash.data.availablePeriods));
  assert.equal(pubDash.data.availablePeriods.length, 1);

  // Audit statis: zero direct GAS I/O services di src/backend/periods/*.gs (abaikan komentar)
  const stripComments = (code) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  for (const fn of ['Period_Service.gs', 'Period_CarryForward.gs', 'Period_Snapshot.gs', 'Period_Analytics.gs']) {
    const src = stripComments(read('src/backend/periods/' + fn));
    for (const forbiddenApi of ['SpreadsheetApp', 'DriveApp', 'CacheService', 'LockService']) {
      assert.equal(new RegExp('\\b' + forbiddenApi + '\\b').test(src), false, `${fn} must not call ${forbiddenApi}`);
    }
  }

  // Audit statis: zero hex & zero .innerHTML di file frontend Fase 8 (abaikan komentar)
  for (const rel of [
    'src/frontend/styles/Styles_Period.html',
    'src/frontend/pages/Page_Period.html',
    'src/frontend/scripts/Script_Period.html'
  ]) {
    const txt = stripComments(read(rel));
    assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(txt), false, `${rel} must not contain hex colors`);
    assert.equal(/\.innerHTML\b/.test(txt), false, `${rel} must not use .innerHTML`);
  }

  // Audit statis: zero duplicate HTML id di gabungan template Index + Page_Period + Page_Pegawai
  const combinedHtml = [
    read('src/frontend/Index.html'),
    read('src/frontend/pages/Page_Period.html'),
    read('src/frontend/pages/Page_Pegawai.html')
  ].join('\n');
  const ids = [];
  const re = /\bid="([^"]+)"/g;
  let m;
  while ((m = re.exec(combinedHtml)) !== null) ids.push(m[1]);
  const seen = new Set();
  for (const id of ids) {
    assert.equal(seen.has(id), false, `Duplicate HTML id detected: ${id}`);
    seen.add(id);
  }
});

test('8-FIX-1: PERIODS.label Plain Text (@), Date-proof DTO, repairPeriodLabels & repairPeriodLabelsDev', () => {
  const h = makeHarness();
  const tAdmin = h.login('admin.data1');

  // Pastikan skema PERIODS.label bertipe TEXT (@)
  const plainCols = Array.from(h.ctx.getDbPlainTextColumns('PERIODS'));
  assert.ok(plainCols.includes('label'), 'PERIODS.label wajib masuk plainTextColumns (@)');

  // Buat April, September, November 2027
  assert.equal(h.req('createPeriod', { year: 2027, month: 4 }, tAdmin).success, true);
  assert.equal(h.req('createPeriod', { year: 2027, month: 9 }, tAdmin).success, true);
  assert.equal(h.req('createPeriod', { year: 2027, month: 11 }, tAdmin).success, true);

  // Simulasikan sel Google Sheets terkonversi menjadi Date object
  h.ctx.dbUpdateRow('PERIODS', 'PRD-2027-04', { label: new Date(2027, 3, 1) });
  h.ctx.dbUpdateRow('PERIODS', 'PRD-2027-09', { label: 'Tue Sep 01 2027 00:00:00 GMT+0700 (Western Indonesia Time)' });
  h.ctx.dbUpdateRow('PERIODS', 'PRD-2027-11', { label: new Date(2027, 10, 1) });

  // DTO wajib tetap menampilkan label Indonesia baku & melaporkan corruptedLabelCount
  const listBefore = h.req('getPeriodList', { forceRefresh: true }, tAdmin);
  assert.equal(listBefore.success, true);
  assert.equal(listBefore.data.corruptedLabelCount, 3);
  const apr = listBefore.data.items.find((p) => p.periodId === 'PRD-2027-04');
  const sep = listBefore.data.items.find((p) => p.periodId === 'PRD-2027-09');
  const nov = listBefore.data.items.find((p) => p.periodId === 'PRD-2027-11');
  assert.equal(apr.label, 'April 2027');
  assert.equal(sep.label, 'September 2027');
  assert.equal(nov.label, 'November 2027');

  // repairPeriodLabels memperbaiki fisik sel di sheet PERIODS
  const rep = h.req('repairPeriodLabels', {}, tAdmin);
  assert.equal(rep.success, true);
  assert.equal(rep.data.repairedCount, 3);
  const listAfter = h.req('getPeriodList', { forceRefresh: true }, tAdmin);
  assert.equal(listAfter.data.corruptedLabelCount, 0);

  // Simulasikan korupsi ulang lalu jalankan repairPeriodLabelsDev() (khusus DEV)
  h.ctx.dbUpdateRow('PERIODS', 'PRD-2027-11', { label: new Date(2027, 10, 1) });
  const devRep = h.ctx.repairPeriodLabelsDev();
  assert.equal(devRep.repairedCount, 1);
  assert.equal(h.ctx.dbFindById('PERIODS', 'PRD-2027-11', { useCache: false }).label, 'November 2027');

  // repairPeriodLabelsDev wajib ditolak pada APP_ENV = PROD
  h.ctx.PropertiesService.getScriptProperties().setProperty('APP_ENV', 'PROD');
  assert.throws(() => h.ctx.repairPeriodLabelsDev(), /DEV/);
});

test('8-FIX-2: bulkCreatePeriods (QUARTER & YEAR idempotent) + Q1 single-year analytics = 3 months', () => {
  const h = makeHarness();
  const tAdmin = h.login('admin.data1');
  const tBmnp = h.login('bmnp.verif1');

  // Verifikator ditolak bulkCreatePeriods
  const deny = h.req('bulkCreatePeriods', { mode: 'QUARTER', year: 2027, quarter: 'Q1' }, tBmnp);
  assert.equal(deny.success, false);
  assert.equal(deny.errors[0].code, 'RBAC_FORBIDDEN');

  // Buat 1 Triwulan (Q1 2027 -> 3 bulan DRAFT)
  const q1 = h.req('bulkCreatePeriods', { mode: 'QUARTER', year: 2027, quarter: 'Q1' }, tAdmin);
  assert.equal(q1.success, true);
  assert.equal(q1.data.createdCount, 3);
  assert.equal(q1.data.skippedCount, 0);
  assert.ok(q1.data.createdPeriods.every((p) => p.periodStatus === 'DRAFT'));

  // Buat 1 Tahun penuh 2027 -> 9 bulan baru, 3 bulan Q1 dilewati idempoten
  const yr = h.req('bulkCreatePeriods', { mode: 'YEAR', year: 2027 }, tAdmin);
  assert.equal(yr.success, true);
  assert.equal(yr.data.createdCount, 9);
  assert.equal(yr.data.skippedCount, 3);

  // Ulangi 1 Tahun penuh 2027 -> seluruhnya duplikat, ditolak VALIDATION_ERROR
  const dupYr = h.req('bulkCreatePeriods', { mode: 'YEAR', year: 2027 }, tAdmin);
  assert.equal(dupYr.success, false);
  assert.equal(dupYr.errors[0].code, 'VALIDATION_ERROR');

  // Tambah Jan 2028 untuk memverifikasi Q1 spesifik tahun vs lintas tahun
  assert.equal(h.req('createPeriod', { year: 2028, month: 1 }, tAdmin).success, true);

  const an2027 = h.req('getPeriodAnalytics', { rangeType: 'QUARTER', year: 2027, value: 'Q1' }, tAdmin);
  assert.equal(an2027.success, true);
  assert.equal(an2027.data.range.isMultiYear, false);
  assert.equal(an2027.data.monthlySeries.length, 3);

  const anAllYears = h.req('getPeriodAnalytics', { rangeType: 'QUARTER', year: null, value: 'Q1' }, tAdmin);
  assert.equal(anAllYears.success, true);
  assert.equal(anAllYears.data.range.isMultiYear, true);
  assert.equal(anAllYears.data.monthlySeries.length, 4);
});

test('8-FIX-3: Static UI checks (sidebar unified Periode Rekonsiliasi, navbar no dup badge, Bersihkan Filter, Buku Saku)', () => {
  const sidebar = read('src/frontend/components/Component_Sidebar.html');
  assert.ok(sidebar.includes("'settings-periods': true"), 'settings-periods wajib disembunyikan dari sidebar');
  assert.ok(sidebar.includes('Periode Rekonsiliasi'), 'label sidebar wajib Periode Rekonsiliasi');

  const navbar = read('src/frontend/components/Component_Navbar.html');
  assert.ok(navbar.includes('badge.hidden = hasOptions'), 'navbar-period-badge wajib disembunyikan saat dropdown tampil');

  const pagePeriod = read('src/frontend/pages/Page_Period.html');
  assert.ok(pagePeriod.includes('id="period-tab-active"') && pagePeriod.includes('id="period-tab-history"') && pagePeriod.includes('id="period-tab-analytics"'), 'Halaman Periode Rekonsiliasi wajib memiliki 3 tab ringkas');
  assert.ok(pagePeriod.includes('id="period-quick-scope"'), 'Tab Periode Aktif wajib menyediakan pemilih cepat deteksi otomatis');
  assert.ok(pagePeriod.includes('id="period-btn-quick-activate"') && pagePeriod.includes('id="period-btn-quick-edit-active"'), 'Tombol Aktifkan & Edit Rentang Aktif wajib tersedia');
  assert.ok(pagePeriod.includes('id="period-analytics-clear-btn"'), 'Analisis wajib punya tombol Bersihkan Filter');
  assert.ok(pagePeriod.includes('id="period-manage-clear-btn"'), 'Riwayat Rekonsiliasi wajib punya tombol Bersihkan Filter');
  assert.ok(pagePeriod.includes('id="period-btn-repair-labels"'), 'Banner perbaikan format label wajib ada');
  assert.ok(pagePeriod.includes('ui-btn--outline ui-btn--sm">&larr; Kembali ke Dashboard'), 'Tombol Kembali ke Dashboard wajib gaya outline sekunder');

  const pageUsers = read('src/frontend/pages/Page_Users.html');
  assert.ok(pageUsers.includes('id="users-btn-reset-filter" class="users-btn" disabled>Bersihkan Filter</button>'));

  const bukuSaku = read('docs/BUKU_SAKU_PERIODE.md');
  assert.ok(bukuSaku.includes('Periode Data') && bukuSaku.includes('Periode Kerja Aktif'), 'Buku Saku wajib menjelaskan perbedaan Periode Data vs Periode Kerja Aktif');
  assert.ok(bukuSaku.includes('Periode Rekonsiliasi') && bukuSaku.includes('Deteksi Otomatis'), 'Buku Saku wajib menjelaskan alur deteksi otomatis & menu Periode Rekonsiliasi');
  assert.ok(bukuSaku.includes('Rentang Kustom') && bukuSaku.includes('Edit Rentang') && bukuSaku.includes('Tutup & Simpan Snapshot') && bukuSaku.includes('Buka Kunci') && bukuSaku.includes('Hapus'));
});

test('8-ARCH-1: Flexible Working Period (MONTH -> Edit to QUARTER), strict active range enforcement, and Semua Periode read-only', () => {
  const h = makeHarness();
  const tAdmin = h.login('admin.data1');
  const tBmnp = h.login('bmnp.verif1');

  // Seed data dummy di Jan, Feb, Mar, Apr 2027 (TMT bulanan tetap PRD-YYYY-MM)
  const insertDummy_ = (id, nip, tmt, pid) => {
    h.ctx.dbInsertRow('MASTER_PEGAWAI', {
      pegawai_id: 'PGW-' + id, nip, nama: 'Pegawai ' + id, unit_kerja: 'Unit A', lksdm: '1',
      status: 'AKTIF', created_at: '2026-12-30T08:00:00+07:00', created_by: 'admin.data1',
      updated_at: '2026-12-30T08:00:00+07:00', updated_by: 'admin.data1', version: 1
    });
    h.ctx.dbInsertRow('MASTER_PENSIUN', {
      record_id: 'PSN-' + id, pegawai_id: 'PGW-' + id, nip, nama: 'Pegawai ' + id,
      jenis_pemberhentian: 'BUP', tmt_pensiun: tmt, period_id: pid, process_type: 'PENSIUN',
      record_status: 'AKTIF', data_source: 'MANUAL', created_at: '2026-12-30T08:00:00+07:00',
      created_by: 'admin.data1', updated_at: '2026-12-30T08:00:00+07:00', updated_by: 'admin.data1', version: 1
    });
    h.ctx.ensureInitialVerificationRecordsForProcess_(
      h.ctx.dbFindById('MASTER_PENSIUN', 'PSN-' + id, { useCache: false }),
      'PENSIUN', 'admin.data1', '2026-12-30T08:00:00+07:00'
    );
  };
  insertDummy_('202701-0001', '197001011995031101', '2027-01-01', 'PRD-2027-01');
  insertDummy_('202702-0001', '197001011995031102', '2027-02-01', 'PRD-2027-02');
  insertDummy_('202703-0001', '197001011995031103', '2027-03-01', 'PRD-2027-03');
  insertDummy_('202704-0001', '197001011995031104', '2027-04-01', 'PRD-2027-04');

  // 1. Buat Periode Kerja Bulanan (Januari 2027) & Aktifkan
  const jan = h.req('createPeriod', { scopeType: 'MONTH', year: 2027, month: 1, activateNow: true }, tAdmin);
  assert.equal(jan.success, true);
  assert.equal(jan.data.period.scopeType, 'MONTH');
  assert.deepEqual(Array.from(jan.data.period.coveredPeriodIds), ['PRD-2027-01']);

  const listJanOnly = h.req('getPensiunList', { periodId: 'PRD-2027-01', includeKpi: true }, tBmnp);
  assert.equal(listJanOnly.success, true);
  assert.equal(listJanOnly.data.items.length, 1);
  assert.equal(listJanOnly.data.items[0].period_id, 'PRD-2027-01');

  // Verifikator boleh edit Jan, tapi ditolak Feb & Apr (di luar Periode Kerja Aktif)
  assert.equal(h.req('submitVerification', {
    recordId: 'PSN-202701-0001', processType: 'PENSIUN', teamCode: 'BMNP', verificationStatus: 'DALAM_PROSES'
  }, tBmnp).success, true);
  const denyFeb = h.req('submitVerification', {
    recordId: 'PSN-202702-0001', processType: 'PENSIUN', teamCode: 'BMNP', verificationStatus: 'DALAM_PROSES'
  }, tBmnp);
  assert.equal(denyFeb.success, false);
  assert.equal(denyFeb.errors[0].code, 'PERIOD_CLOSED');

  // 2. Edit PRD-2027-01 menjadi Triwulan 1 2027 (Jan-Mar 2027) tanpa menghapus/mengubah data TMT
  const edited = h.req('updatePeriod', {
    periodId: 'PRD-2027-01', scopeType: 'QUARTER', year: 2027, quarter: 'Q1',
    notes: 'Diperluas ke Triwulan 1', expectedVersion: jan.data.period.version
  }, tAdmin);
  assert.equal(edited.success, true);
  assert.equal(edited.data.period.scopeType, 'QUARTER');
  assert.deepEqual(Array.from(edited.data.period.coveredPeriodIds), ['PRD-2027-01', 'PRD-2027-02', 'PRD-2027-03']);

  const listQ1 = h.req('getPensiunList', { periodId: 'PRD-2027-01', includeKpi: true }, tBmnp);
  assert.equal(listQ1.success, true);
  assert.equal(listQ1.data.items.length, 3);
  assert.equal(listQ1.data.kpi.totalPensiun, 3);

  // Sekarang Feb & Mar boleh diedit, Apr tetap ditolak PERIOD_CLOSED!
  assert.equal(h.req('submitVerification', {
    recordId: 'PSN-202702-0001', processType: 'PENSIUN', teamCode: 'BMNP', verificationStatus: 'DALAM_PROSES'
  }, tBmnp).success, true);
  assert.equal(h.req('submitVerification', {
    recordId: 'PSN-202703-0001', processType: 'PENSIUN', teamCode: 'BMNP', verificationStatus: 'DALAM_PROSES'
  }, tBmnp).success, true);
  const denyApr = h.req('submitVerification', {
    recordId: 'PSN-202704-0001', processType: 'PENSIUN', teamCode: 'BMNP', verificationStatus: 'DALAM_PROSES'
  }, tBmnp);
  assert.equal(denyApr.success, false);
  assert.equal(denyApr.errors[0].code, 'PERIOD_CLOSED');

  // 3. Semua Periode menampilkan 4 record (data TMT tetap utuh)
  const listAll = h.req('getPensiunList', { periodId: '', includeKpi: true }, tBmnp);
  assert.equal(listAll.data.items.length, 4);

  // 4. Snapshot Triwulan merekap seluruh 3 bulan (Jan-Mar)
  const closed = h.req('closePeriod', { periodId: 'PRD-2027-01', expectedVersion: edited.data.period.version }, tAdmin);
  assert.equal(closed.success, true);
  assert.equal(closed.data.snapshot.totalRecords, 3);

  // Audit Log mencatat UPDATE_PERIOD & CLOSE_PERIOD
  const logs = h.req('getPeriodAuditLogs', { periodId: 'PRD-2027-01' }, tAdmin);
  assert.equal(logs.success, true);
  assert.ok(logs.data.items.some((l) => l.actionType === 'UPDATE_PERIOD'));
  assert.ok(logs.data.items.some((l) => l.actionType === 'CLOSE_PERIOD'));
});

test('8-ARCH-2: Safe deletePeriod protection (empty Draft OK, Snapshot/activity blocked, SUPER_ADMIN forceDelete + reason)', () => {
  const h = makeHarness();
  const tAdmin = h.login('admin.data1');
  const tSuper = h.login('superadmin.dev');

  // Buat wadah Draft kosong (Semester 2 2027) -> hapus aman
  const sem2 = h.req('createPeriod', { scopeType: 'SEMESTER', year: 2027, semester: 'S2' }, tAdmin);
  assert.equal(sem2.success, true);
  assert.equal(sem2.data.period.periodId, 'PRD-2027-S2');

  const delOk = h.req('deletePeriod', { periodId: 'PRD-2027-S2', expectedVersion: sem2.data.period.version }, tAdmin);
  assert.equal(delOk.success, true);
  assert.equal(h.ctx.dbFindById('PERIODS', 'PRD-2027-S2', { useCache: false }), null);

  // Buat periode aktif -> tolak hapus langsung
  const yr = h.req('createPeriod', { scopeType: 'YEAR', year: 2027, activateNow: true }, tAdmin);
  assert.equal(yr.success, true);
  const denyActive = h.req('deletePeriod', { periodId: 'PRD-2027-ALL' }, tAdmin);
  assert.equal(denyActive.success, false);
  assert.equal(denyActive.errors[0].code, 'VALIDATION_ERROR');

  // Tutup periode sehingga punya Snapshot -> hapus biasa ditolak untuk ADMIN
  const closed = h.req('closePeriod', { periodId: 'PRD-2027-ALL', expectedVersion: yr.data.period.version }, tAdmin);
  assert.equal(closed.success, true);
  const denyAdmin = h.req('deletePeriod', { periodId: 'PRD-2027-ALL' }, tAdmin);
  assert.equal(denyAdmin.success, false);
  assert.ok(denyAdmin.errors[0].message.includes('Tutup & Kunci') || denyAdmin.errors[0].message.includes('Arsipkan'));

  // ADMIN dilarang forceDelete
  const denyAdminForce = h.req('deletePeriod', { periodId: 'PRD-2027-ALL', forceDelete: true, reason: 'Coba hapus paksa' }, tAdmin);
  assert.equal(denyAdminForce.success, false);
  assert.equal(denyAdminForce.errors[0].code, 'RBAC_FORBIDDEN');

  // SUPER_ADMIN forceDelete tanpa alasan ditolak; dengan alasan berhasil & tercatat di AUDIT_LOG
  const denyNoReason = h.req('deletePeriod', { periodId: 'PRD-2027-ALL', forceDelete: true, reason: 'ok' }, tSuper);
  assert.equal(denyNoReason.success, false);
  const forceOk = h.req('deletePeriod', { periodId: 'PRD-2027-ALL', forceDelete: true, reason: 'Pembersihan wadah uji DEV' }, tSuper);
  assert.equal(forceOk.success, true);

  const delLogs = h.req('getPeriodAuditLogs', {}, tAdmin).data.items.filter((l) => l.actionType === 'DELETE_PERIOD');
  assert.equal(delLogs.length, 2);
});

test('8-ARCH-3: Navbar Period Switcher scoping & Page_Period Edit/Delete/Audit/Custom UI checks', () => {
  const navbar = read('src/frontend/components/Component_Navbar.html');
  assert.ok(navbar.includes('setPeriodSwitcherVisible'), 'Navbar wajib menyediakan setPeriodSwitcherVisible');

  const app = read('src/frontend/scripts/Script_App.html');
  assert.ok(app.includes('PERIOD_SWITCHER_VISIBLE_PAGES'), 'Script_App wajib mengatur scoping Period Switcher');
  assert.ok(app.includes('dashboard: true') && app.includes('reports: true'));
  assert.ok(!/import\s*:\s*true/.test(app) && !/notifications\s*:\s*true/.test(app) && !/periods\s*:\s*true/.test(app));
  assert.ok(app.includes('isDataPeriodMutable'), 'Dashboard wajib menandai baris di luar periode aktif read-only');

  const pagePeriod = read('src/frontend/pages/Page_Period.html');
  assert.ok(pagePeriod.includes('id="period-edit-panel"'), 'Panel Edit Rentang Periode Kerja wajib ada');
  assert.ok(pagePeriod.includes('id="period-audit-details"'), 'Panel Log Aktivitas Periode wajib ada');
  assert.ok(pagePeriod.includes('id="period-analytics-custom-start"') && pagePeriod.includes('id="period-analytics-custom-end"'), 'Analisis wajib mendukung Rentang Kustom lintas tahun');
  assert.ok(pagePeriod.includes('value="QUARTER"') && pagePeriod.includes('value="SEMESTER"') && pagePeriod.includes('value="YEAR"') && pagePeriod.includes('value="ALL"') && pagePeriod.includes('value="CUSTOM"'));
});

test('8-AUTO-1: Auto-detection detectedOptions (incl. April/September/November without Date strings) & 1-click activateWorkPeriod', () => {
  const h = makeHarness();
  const tAdmin = h.login('admin.data1');
  const tBmnp = h.login('bmnp.verif1');

  const seedPensiun_ = (id, nip, tmt, pid) => {
    h.ctx.dbInsertRow('MASTER_PEGAWAI', {
      pegawai_id: 'PGW-' + id, nip, nama: 'Pegawai Auto ' + id, unit_kerja: 'Unit Auto', lksdm: '1',
      status: 'AKTIF', created_at: '2026-12-30T08:00:00+07:00', created_by: 'admin.data1',
      updated_at: '2026-12-30T08:00:00+07:00', updated_by: 'admin.data1', version: 1
    });
    h.ctx.dbInsertRow('MASTER_PENSIUN', {
      record_id: 'PSN-' + id, pegawai_id: 'PGW-' + id, nip, nama: 'Pegawai Auto ' + id,
      jenis_pemberhentian: 'BUP', tmt_pensiun: tmt, period_id: pid, process_type: 'PENSIUN',
      record_status: 'AKTIF', data_source: 'IMPORT_MULTI', created_at: '2026-12-30T08:00:00+07:00',
      created_by: 'admin.data1', updated_at: '2026-12-30T08:00:00+07:00', updated_by: 'admin.data1', version: 1
    });
    h.ctx.ensureInitialVerificationRecordsForProcess_(
      h.ctx.dbFindById('MASTER_PENSIUN', 'PSN-' + id, { useCache: false }),
      'PENSIUN', 'admin.data1', '2026-12-30T08:00:00+07:00'
    );
  };

  // Tidak ada createPeriod manual sama sekali!
  seedPensiun_('202611-0001', '197001011995031201', '2026-11-01', 'PRD-2026-11');
  seedPensiun_('202701-0001', '197001011995031202', '2027-01-01', 'PRD-2027-01');
  seedPensiun_('202702-0001', '197001011995031203', '2027-02-01', 'PRD-2027-02');
  seedPensiun_('202704-0001', '197001011995031204', '2027-04-01', 'PRD-2027-04');
  seedPensiun_('202709-0001', '197001011995031205', '2027-09-01', 'PRD-2027-09');
  seedPensiun_('202711-0001', '197001011995031206', '2027-11-01', 'PRD-2027-11');

  const list = h.req('getPeriodList', { includeCounts: true, forceRefresh: true }, tAdmin);
  assert.equal(list.success, true);
  assert.ok(list.data.detectedOptions, 'detectedOptions wajib tersedia');
  const monthLabels = new Map(list.data.detectedOptions.months.map((m) => [m.periodId, m.label]));
  assert.equal(monthLabels.get('PRD-2027-04'), 'April 2027');
  assert.equal(monthLabels.get('PRD-2027-09'), 'September 2027');
  assert.equal(monthLabels.get('PRD-2027-11'), 'November 2027');
  assert.equal(monthLabels.get('PRD-2026-11'), 'November 2026');
  for (const label of monthLabels.values()) {
    assert.equal(/GMT|00:00:00/.test(label), false, `Label tidak boleh string Date: ${label}`);
  }
  assert.ok(list.data.detectedOptions.quarters.some((q) => q.periodId === 'PRD-2027-Q1'));
  assert.ok(list.data.detectedOptions.semesters.some((s) => s.periodId === 'PRD-2027-S1'));
  assert.ok(list.data.detectedOptions.years.some((y) => y.periodId === 'PRD-2027-ALL'));
  assert.equal(list.data.detectedOptions.allSummary.counts.total, 6);

  // Verifikator ditolak activateWorkPeriod
  const denyVerif = h.req('activateWorkPeriod', { scopeType: 'MONTH', year: 2027, month: 1 }, tBmnp);
  assert.equal(denyVerif.success, false);
  assert.equal(denyVerif.errors[0].code, 'RBAC_FORBIDDEN');

  // Admin 1-klik activateWorkPeriod Januari 2027 tanpa manual createPeriod
  const actJan = h.req('activateWorkPeriod', { scopeType: 'MONTH', year: 2027, month: 1 }, tAdmin);
  assert.equal(actJan.success, true);
  assert.equal(actJan.data.period.periodId, 'PRD-2027-01');
  assert.equal(actJan.data.period.periodStatus, 'AKTIF');
  assert.ok(h.req('getPeriodAuditLogs', { periodId: 'PRD-2027-01' }, tAdmin).data.items.some((l) => l.actionType === 'CREATE_AND_ACTIVATE_PERIOD'));

  // Dashboard default dengan periodId aktif hanya menampilkan Januari 2027
  const listJan = h.req('getPensiunList', { periodId: 'PRD-2027-01' }, tBmnp);
  assert.equal(listJan.data.items.length, 1);
  assert.equal(listJan.data.items[0].period_id, 'PRD-2027-01');

  // Edit Rentang ke Rentang Kustom Lintas Tahun (Nov 2026 -> Feb 2027)
  const editCustom = h.req('updatePeriod', {
    periodId: 'PRD-2027-01',
    scopeType: 'CUSTOM',
    startPeriodId: 'PRD-2026-11',
    endPeriodId: 'PRD-2027-02',
    expectedVersion: actJan.data.period.version,
    notes: 'Rekonsiliasi lintas tahun'
  }, tAdmin);
  assert.equal(editCustom.success, true);
  assert.equal(editCustom.data.period.scopeType, 'CUSTOM');
  assert.deepEqual(Array.from(editCustom.data.period.coveredPeriodIds), ['PRD-2026-11', 'PRD-2026-12', 'PRD-2027-01', 'PRD-2027-02']);

  // Dashboard langsung memuat 3 data (Nov 2026, Jan 2027, Feb 2027)
  const listCustom = h.req('getPensiunList', { periodId: 'PRD-2027-01' }, tBmnp);
  assert.equal(listCustom.data.items.length, 3);

  // Verifikator boleh edit Nov 2026 & Feb 2027, ditolak Apr 2027 (di luar rentang aktif)
  assert.equal(h.req('submitVerification', {
    recordId: 'PSN-202611-0001', processType: 'PENSIUN', teamCode: 'BMNP', verificationStatus: 'DALAM_PROSES'
  }, tBmnp).success, true);
  assert.equal(h.req('submitVerification', {
    recordId: 'PSN-202702-0001', processType: 'PENSIUN', teamCode: 'BMNP', verificationStatus: 'DALAM_PROSES'
  }, tBmnp).success, true);
  const denyApr = h.req('submitVerification', {
    recordId: 'PSN-202704-0001', processType: 'PENSIUN', teamCode: 'BMNP', verificationStatus: 'DALAM_PROSES'
  }, tBmnp);
  assert.equal(denyApr.success, false);
  assert.equal(denyApr.errors[0].code, 'PERIOD_CLOSED');

  // getPeriodAnalytics rangeType CUSTOM lintas tahun
  const anCustom = h.req('getPeriodAnalytics', {
    rangeType: 'CUSTOM', startPeriodId: 'PRD-2026-11', endPeriodId: 'PRD-2027-02'
  }, tAdmin);
  assert.equal(anCustom.success, true);
  assert.equal(anCustom.data.range.isMultiYear, true);
  assert.equal(anCustom.data.endPosition.totalRecords, 3);
  assert.equal(anCustom.data.monthlySeries.length, 3);

  // Tutup & Simpan Snapshot pada periode aktif lintas tahun -> menolak edit seluruh data di dalamnya
  const closed = h.req('closePeriod', { periodId: 'PRD-2027-01', expectedVersion: editCustom.data.period.version }, tAdmin);
  assert.equal(closed.success, true);
  assert.equal(closed.data.snapshot.totalRecords, 3);
  const denyLocked = h.req('submitVerification', {
    recordId: 'PSN-202701-0001', processType: 'PENSIUN', teamCode: 'BMNP', verificationStatus: 'DALAM_PROSES'
  }, tBmnp);
  assert.equal(denyLocked.success, false);
  assert.equal(denyLocked.errors[0].code, 'PERIOD_CLOSED');

  // Aktivasi 1-klik PRD-ALL (Semua Periode) mencakup seluruh 6 record
  const actAll = h.req('activateWorkPeriod', { scopeType: 'ALL' }, tAdmin);
  assert.equal(actAll.success, true);
  assert.equal(actAll.data.period.periodId, 'PRD-ALL');
  assert.equal(actAll.data.period.coversAllDataPeriods, true);
  assert.equal(h.req('submitVerification', {
    recordId: 'PSN-202709-0001', processType: 'PENSIUN', teamCode: 'BMNP', verificationStatus: 'DALAM_PROSES'
  }, tBmnp).success, true);
});
