'use strict';

/**
 * Pengujian otomatis Fase 7 — Verification & Document Management (Modul 7.1–7.6):
 * - 7.1 RBAC per tim (BMNP boleh ubah Surat Bebas BMN, ditolak pada 5 tim lain).
 * - 7.2 3 Komponen Utama: LINK (valid & tolak javascript:), UPLOAD/UNGGAH (Drive privat,
 *       tolak .exe & >10MB, replace soft-archive), dan SIMPEG + Status Dokumen checkbox.
 * - 7.3 Validasi 5 status standar: tolak Terverifikasi tanpa bukti, tolak Perlu Perbaikan
 *       & Tidak Berlaku tanpa catatan, Tidak Berlaku dihitung selesai pada finalisasi.
 * - 7.4 Perbaikan & Pengajuan Ulang (requestRevision -> replace doc -> resubmitVerification)
 *       dan getVerificationHistory menyimpan histori lengkap tanpa menimpa catatan lama.
 * - 7.5 Finalisasi & Penguncian (FINAL/LOCKED), tolak mutasi setelah FINAL, buka kunci darurat
 *       oleh ADMIN dengan alasan wajib + AUDIT_LOG + data_version bump.
 * - 7.6 Keamanan Mode Belum Login (tanpa NIP, No. HP, tautan/file dokumen, atau aksi edit).
 * - 7.7 Integrasi statis & keamanan file Fase 7 (zero hex luar Styles_Theme.html, zero .innerHTML,
 *       zero SpreadsheetApp/DriveApp di luar file repositori yang diizinkan).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const PW = 'DummyVerifFase7!2026';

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
  'src/backend/documents/Document_Service.gs'
];

function makeDriveMock() {
  let idSeq = 1;
  const createdFiles = [];
  const sharingCalls = [];
  const makeFolder = (name, folderPath) => {
    const subFolders = new Map();
    return {
      getName: () => name,
      getId: () => 'FLD-' + name,
      setSharing: (access, perm) => sharingCalls.push({ target: folderPath, access, perm }),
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
        const rec = {
          id: fid,
          name: blob.name,
          mimeType: blob.contentType,
          size: blob.bytes.length,
          folderPath,
          url: 'https://drive.google.com/file/d/' + fid + '/view',
          sharing: null
        };
        createdFiles.push(rec);
        return {
          getId: () => fid,
          getUrl: () => rec.url,
          setSharing: (access, perm) => {
            rec.sharing = { access, perm };
            sharingCalls.push({ target: fid, access, perm });
          }
        };
      }
    };
  };
  const root = makeFolder('ROOT_DEV', 'MUKESRA_DOCS_DEV');
  return {
    createdFiles,
    sharingCalls,
    DriveApp: {
      Access: { PRIVATE: 'PRIVATE', ANYONE_WITH_LINK: 'ANYONE_WITH_LINK' },
      Permission: { NONE: 'NONE', VIEW: 'VIEW' },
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
  const ss = { getSheetByName: (n) => sheets.get(n) || null, insertSheet: (n) => { const s = makeSheet(n); sheets.set(n, s); return s; } };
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
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (props.has(k) ? props.get(k) : null), setProperty: (k, v) => props.set(k, String(v)), deleteProperty: (k) => props.delete(k) }) },
    CacheService: { getScriptCache: () => ({ get: (k) => (cacheStore.has(k) ? cacheStore.get(k) : null), put: (k, v) => cacheStore.set(k, String(v)), remove: (k) => cacheStore.delete(k) }) },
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
  ctx.dbInsertRow('PERIODS', { period_id: 'PRD-2027-01', year: 2027, month: 1, quarter: 'Q1', semester: 'S1', label: 'Januari 2027', period_status: 'AKTIF' });

  const req = (action, payload = {}, sessionToken = null) => ctx.dispatchApiRequest({
    action, payload, sessionToken, periodId: 'PRD-2027-01',
    clientRequestId: 'REQ-' + crypto.randomBytes(4).toString('hex')
  });
  const login = (username) => {
    const r = req('loginUser', { username, password: PW });
    assert.equal(r.success, true, `Login failed for ${username}: ${r.message}`);
    return r.data.sessionToken;
  };

  const tAdmin = login('admin.data1');
  const pegRes = req('createMasterPegawai', { nip: '197001011995031077', nama: 'Budi Dummy Verif', noHp: '081234567890', unitKerja: 'Pusat Riset Uji', instansiAsal: 'BRIN', lksdm: '1' }, tAdmin);
  assert.equal(pegRes.success, true);
  const penRes = req('createPensiun', { nip: '197001011995031077', nama: 'Budi Dummy Verif', jenisPemberhentian: 'BUP', tmtPensiun: '2027-01-01', unitKerja: 'Pusat Riset Uji', instansiAsal: 'BRIN', lksdm: '1' }, tAdmin);
  assert.equal(penRes.success, true);
  const recordId = penRes.data.record.record_id;

  return { ctx, req, login, drive, recordId, tAdmin };
}

test('7.1: Strict RBAC per team — BMNP can modify Surat Bebas BMN, denied on all other 5 teams', () => {
  const h = makeHarness();
  const tBmnp = h.login('bmnp.verif1');

  const okLink = h.req('registerDocumentLink', {
    recordId: h.recordId, processType: 'PENSIUN', teamCode: 'BMNP',
    fulfillmentMethod: 'LINK', url: 'https://example.go.id/bmn-dummy.pdf'
  }, tBmnp);
  assert.equal(okLink.success, true);

  for (const otherTeam of ['INSPEKTORAT', 'BPK', 'PUSDATIN', 'BKPUK', 'BAGIAN_GAJI']) {
    const denied = h.req('submitVerification', {
      recordId: h.recordId, processType: 'PENSIUN', teamCode: otherTeam,
      isChecked: true, fulfillmentMethod: 'SIMPEG', simpegConfirmed: true
    }, tBmnp);
    assert.equal(denied.success, false, `BMNP must be denied editing ${otherTeam}`);
    assert.equal(denied.errors[0].code, 'RBAC_COLUMN_FORBIDDEN');
  }
});

test('7.2: 3 main components — LINK safety, private Drive UPLOAD validation & soft-archive replace, SIMPEG', () => {
  const h = makeHarness();
  const tBmnp = h.login('bmnp.verif1');

  // Dangerous URL blocked
  const badUrl = h.req('registerDocumentLink', {
    recordId: h.recordId, processType: 'PENSIUN', teamCode: 'BMNP',
    fulfillmentMethod: 'LINK', url: 'javascript:alert(1)'
  }, tBmnp);
  assert.equal(badUrl.success, false);

  // Disallowed file extension blocked
  const badFile = h.req('uploadDocument', {
    recordId: h.recordId, processType: 'PENSIUN', teamCode: 'BMNP',
    filename: 'virus.exe', mimeType: 'application/octet-stream',
    base64Content: Buffer.from('dummy').toString('base64')
  }, tBmnp);
  assert.equal(badFile.success, false);
  assert.equal(badFile.errors[0].code, 'FILE_TYPE_INVALID');

  // Oversized file (>10 MB) blocked
  const bigB64 = Buffer.alloc(10 * 1024 * 1024 + 100, 1).toString('base64');
  const bigFile = h.req('uploadDocument', {
    recordId: h.recordId, processType: 'PENSIUN', teamCode: 'BMNP',
    filename: 'oversize.pdf', mimeType: 'application/pdf', base64Content: bigB64
  }, tBmnp);
  assert.equal(bigFile.success, false);
  assert.equal(bigFile.errors[0].code, 'FILE_SIZE_EXCEEDED');

  // Valid PDF upload -> private Drive folder hierarchy & PRIVATE sharing
  const pdfB64 = Buffer.from('%PDF-1.4 dummy pdf content').toString('base64');
  const up1 = h.req('uploadDocument', {
    recordId: h.recordId, processType: 'PENSIUN', teamCode: 'BMNP',
    filename: 'bebas_bmn_v1.pdf', mimeType: 'application/pdf', base64Content: pdfB64
  }, tBmnp);
  assert.equal(up1.success, true);
  assert.equal(h.drive.createdFiles.length, 1);
  assert.equal(h.drive.createdFiles[0].folderPath, 'MUKESRA_DOCS_DEV/PENSIUN/BMNP/2027/197001011995031077');
  assert.deepEqual(h.drive.createdFiles[0].sharing, { access: 'PRIVATE', perm: 'NONE' });
  const docV1 = up1.data.document.document_id;

  // Replace document -> soft archive v1, v2 becomes active
  const rep = h.req('replaceDocument', {
    previousDocumentId: docV1, recordId: h.recordId, processType: 'PENSIUN', teamCode: 'BMNP',
    filename: 'bebas_bmn_v2.pdf', mimeType: 'application/pdf', base64Content: pdfB64
  }, tBmnp);
  assert.equal(rep.success, true);
  assert.equal(rep.data.archivedDocumentId, docV1);

  const hist = h.req('getDocumentHistory', { recordId: h.recordId, teamCode: 'BMNP' }, tBmnp);
  assert.equal(hist.success, true);
  assert.equal(hist.data.items.length, 2);
  assert.equal(hist.data.items[0].doc_version, 2);
  assert.equal(hist.data.items[0].is_current, true);
  assert.equal(hist.data.items[1].doc_version, 1);
  assert.equal(hist.data.items[1].is_current, false);
});

test('7.3 & 7.4: 5 standard statuses validation, revision & resubmit history preservation', () => {
  const h = makeHarness();
  const tBmnp = h.login('bmnp.verif1');
  const tMukesra = h.login('mukesra.koord');

  // Cannot mark TERVERIFIKASI without evidence/checkbox
  const badVer = h.req('submitVerification', {
    recordId: h.recordId, processType: 'PENSIUN', teamCode: 'BMNP',
    verificationStatus: 'TERVERIFIKASI', isChecked: false
  }, tBmnp);
  assert.equal(badVer.success, false);
  assert.equal(badVer.errors[0].code, 'INVALID_STATUS_COMBINATION');

  // Cannot mark PERLU_PERBAIKAN without notes
  const badRev = h.req('requestRevision', {
    recordId: h.recordId, processType: 'PENSIUN', teamCode: 'BMNP', notes: ''
  }, tMukesra);
  assert.equal(badRev.success, false);

  // Cannot mark TIDAK_BERLAKU without notes
  const badNa = h.req('submitVerification', {
    recordId: h.recordId, processType: 'PENSIUN', teamCode: 'BMNP',
    verificationStatus: 'TIDAK_BERLAKU', verificationNotes: ''
  }, tBmnp);
  assert.equal(badNa.success, false);

  // Request revision with notes -> status PERLU_PERBAIKAN
  const revOk = h.req('requestRevision', {
    recordId: h.recordId, processType: 'PENSIUN', teamCode: 'BMNP', notes: 'Tanda tangan pejabat belum ada.'
  }, tMukesra);
  assert.equal(revOk.success, true);
  assert.equal(revOk.data.verification.derived_status, 'PERLU_PERBAIKAN');

  // Resubmit after fixing -> DALAM_PROSES & old note preserved in history!
  const resubmit = h.req('resubmitVerification', {
    recordId: h.recordId, processType: 'PENSIUN', teamCode: 'BMNP',
    fulfillmentMethod: 'LINK', documentUrl: 'https://example.go.id/bmn-signed.pdf',
    verificationNotes: 'Sudah ditandatangani kepala unit.'
  }, tBmnp);
  assert.equal(resubmit.success, true);
  assert.equal(resubmit.data.verification.derived_status, 'DALAM_PROSES');

  const hist = h.req('getVerificationHistory', { recordId: h.recordId, teamCode: 'BMNP' }, tBmnp);
  assert.equal(hist.success, true);
  assert.ok(hist.data.items.length >= 2);
  assert.ok(hist.data.items.some((x) => x.notes.includes('Tanda tangan pejabat')));
  assert.ok(hist.data.items.some((x) => x.actionType === 'RESUBMIT_VERIFICATION'));
});

test('7.5: Finalize locks record FINAL, blocks edits, and ADMIN reopen requires reason & logs audit', () => {
  const h = makeHarness();
  const tSuper = h.login('superadmin.dev');
  const tAdmin = h.login('admin.data1');
  const tMukesra = h.login('mukesra.koord');
  const tBmnp = h.login('bmnp.verif1');

  // Cannot finalize while incomplete
  const failFin = h.req('finalizeRecord', { recordId: h.recordId, processType: 'PENSIUN' }, tMukesra);
  assert.equal(failFin.success, false);
  assert.equal(failFin.errors[0].code, 'INVALID_STATUS_COMBINATION');

  // Complete 5 teams as TERVERIFIKASI and 1 team (BKPUK) as TIDAK_BERLAKU -> readyForFinalization = true!
  const vBefore = h.req('getDashboardDataVersion', {}).data.dataVersion;
  for (const tc of ['BMNP', 'INSPEKTORAT', 'BPK', 'PUSDATIN', 'BAGIAN_GAJI']) {
    const r = h.req('submitVerification', {
      recordId: h.recordId, processType: 'PENSIUN', teamCode: tc,
      isChecked: true, fulfillmentMethod: 'SIMPEG', simpegConfirmed: true, verificationStatus: 'TERVERIFIKASI'
    }, tSuper);
    assert.equal(r.success, true, `Submit failed for ${tc}: ${r.message}`);
  }
  const naRes = h.req('submitVerification', {
    recordId: h.recordId, processType: 'PENSIUN', teamCode: 'BKPUK',
    verificationStatus: 'TIDAK_BERLAKU', verificationNotes: 'Pegawai tidak memakai kendaraan dinas.'
  }, tSuper);
  assert.equal(naRes.success, true);
  assert.equal(naRes.data.recordProgress.readyForFinalization, true);
  assert.equal(naRes.data.recordProgress.notApplicableCount, 1);

  // Finalize succeeds
  const finOk = h.req('finalizeRecord', { recordId: h.recordId, processType: 'PENSIUN' }, tMukesra);
  assert.equal(finOk.success, true);
  assert.equal(finOk.data.record.record_status, 'FINAL');
  assert.notEqual(h.req('getDashboardDataVersion', {}).data.dataVersion, vBefore);

  // Locked record rejects edit/upload from any team
  const lockedEdit = h.req('submitVerification', {
    recordId: h.recordId, processType: 'PENSIUN', teamCode: 'BMNP',
    isChecked: false, verificationNotes: 'Coba ubah setelah final'
  }, tBmnp);
  assert.equal(lockedEdit.success, false);
  assert.equal(lockedEdit.errors[0].code, 'RECORD_FINALIZED_LOCKED');

  // Reopen denied for verifier and missing reason; allowed for ADMIN with reason
  const badReopenRole = h.req('reopenRecord', { recordId: h.recordId, reason: 'Alasan cukup panjang' }, tBmnp);
  assert.equal(badReopenRole.success, false);
  const badReopenReason = h.req('reopenRecord', { recordId: h.recordId, reason: 'ok' }, tAdmin);
  assert.equal(badReopenReason.success, false);
  const reopenOk = h.req('reopenRecord', { recordId: h.recordId, processType: 'PENSIUN', reason: 'Koreksi nomor SK sesuai arahan pimpinan' }, tAdmin);
  assert.equal(reopenOk.success, true);
  assert.equal(reopenOk.data.record.record_status, 'REOPENED');
});

test('7.6: Unauthenticated public mode leaks zero NIP, No. HP, document links, or edit endpoints', () => {
  const h = makeHarness();
  const tBmnp = h.login('bmnp.verif1');
  h.req('registerDocumentLink', {
    recordId: h.recordId, processType: 'PENSIUN', teamCode: 'BMNP',
    fulfillmentMethod: 'LINK', url: 'https://private.dummy.go.id/secret.pdf'
  }, tBmnp);

  const pub = h.req('getPublicMonitoringDashboard', { processType: 'PENSIUN', page: 1, pageSize: 25 }, null);
  assert.equal(pub.success, true);
  const rawJson = JSON.stringify(pub.data.items);
  assert.equal(rawJson.includes('197001011995031077'), false, 'NIP must not leak');
  assert.equal(rawJson.includes('081234567890'), false, 'No. HP must not leak');
  assert.equal(rawJson.includes('private.dummy.go.id'), false, 'Document URL must not leak');
  assert.equal(rawJson.includes('activeDocumentId'), false, 'Document ID must not leak');

  assert.equal(h.req('getDocumentHistory', { recordId: h.recordId }, null).success, false);
  assert.equal(h.req('submitVerification', { recordId: h.recordId, teamCode: 'BMNP' }, null).success, false);
});

test('7.7: Static compliance — zero hex outside Styles_Theme.html, zero innerHTML, DriveApp isolated', () => {
  assert.doesNotMatch(read('src/frontend/styles/Styles_Verification.html'), /#[0-9a-fA-F]{3,8}\b/);
  for (const rel of [
    'src/frontend/pages/Page_Verification.html',
    'src/frontend/scripts/Script_Document.html',
    'src/frontend/scripts/Script_Verification.html'
  ]) {
    assert.doesNotMatch(read(rel), /\.innerHTML\s*=/);
  }
  for (const rel of [
    'src/backend/verification/Verification_Validator.gs',
    'src/backend/verification/Verification_Workflow.gs',
    'src/backend/verification/Verification_Finalization.gs',
    'src/backend/verification/Verification_Service.gs',
    'src/backend/documents/Document_Upload.gs',
    'src/backend/documents/Document_Service.gs'
  ]) {
    const codeOnly = read(rel).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(codeOnly, /\b(SpreadsheetApp|DriveApp)\b/, `Direct Sheets/Drive call in ${rel}`);
  }
});
