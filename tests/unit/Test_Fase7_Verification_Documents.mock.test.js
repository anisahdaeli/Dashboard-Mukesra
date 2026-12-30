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
  const createdFolders = [];
  const trashedFolders = [];
  const sharingCalls = [];
  const makeFolder = (name, folderPath) => {
    const subFolders = new Map();
    return {
      getName: () => name,
      getId: () => 'FLD-' + name,
      setSharing: (access, perm) => sharingCalls.push({ target: folderPath, access, perm }),
      setTrashed: (flag) => { if (flag) trashedFolders.push(folderPath); },
      getFoldersByName: (n) => {
        const hit = subFolders.get(n);
        let done = !hit;
        return { hasNext: () => !done, next: () => { done = true; return hit; } };
      },
      createFolder: (n) => {
        const fPath = folderPath + '/' + n;
        createdFolders.push(fPath);
        const f = makeFolder(n, fPath);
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
    createdFolders,
    trashedFolders,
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

test('7.8: Drive root folder URL sanitization, granular error classification, testDriveRootFolderDev & manifest scopes', () => {
  const h = makeHarness();
  const manifest = JSON.parse(read('appsscript.json'));
  assert.equal(manifest.webapp.access, 'MYSELF');
  assert.equal(manifest.webapp.executeAs, 'USER_DEPLOYING');
  assert.ok(Array.isArray(manifest.oauthScopes));
  assert.ok(manifest.oauthScopes.includes('https://www.googleapis.com/auth/spreadsheets'));
  assert.ok(manifest.oauthScopes.includes('https://www.googleapis.com/auth/drive'));

  // URL sanitization extracts clean folder ID
  assert.equal(h.ctx.extractDriveFolderId_('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz?usp=sharing'), '1AbCdEfGhIjKlMnOpQrStUvWxYz');
  assert.equal(h.ctx.extractDriveFolderId_('https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQrStUvWxYz'), '1AbCdEfGhIjKlMnOpQrStUvWxYz');
  assert.equal(h.ctx.extractDriveFolderId_('"1AbCdEfGhIjKlMnOpQrStUvWxYz"'), '1AbCdEfGhIjKlMnOpQrStUvWxYz');
  assert.equal(h.ctx.extractDriveFolderId_('short'), '');

  // DEV 1-click helper verifies read + createFolder + immediate setTrashed(true) without leaking ID
  const diag = h.ctx.testDriveRootFolderDev();
  assert.equal(diag.ok, true);
  assert.equal(diag.folderName, 'ROOT_DEV');
  assert.equal(diag.writeVerified, true);
  assert.equal(diag.env, 'DEV');
  assert.equal('folderId' in diag, false);
  assert.equal(h.drive.trashedFolders.length, 1);
  assert.match(h.drive.trashedFolders[0], /_DAMUS_DRIVE_PROBE_/);

  // Granular error classification preserves safe detail & avoids false scope match
  const errScope = h.ctx.classifyDriveAccessError_(new Error('The specified permissions are not sufficient to call DriveApp.getFolderById'), 'membuka folder root');
  assert.match(errScope.message, /Scope Google Drive belum diotorisasi/i);
  assert.match(errScope.message, /membuka folder root/);

  const errNotFound = h.ctx.classifyDriveAccessError_(new Error('No item with the given ID could be found'), 'membuka folder root');
  assert.match(errNotFound.message, /tidak ditemukan/i);

  const errEditor = h.ctx.classifyDriveAccessError_(new Error('Access denied: DriveApp'), 'membuat/membuka subfolder PENSIUN/BMNP');
  assert.match(errEditor.message, /izin akses Editor/i);
  assert.match(errEditor.message, /PENSIUN\/BMNP/);

  const errOther = h.ctx.classifyDriveAccessError_(new Error('Service invoked too many times for file 1AbCdEfGhIjKlMnOpQrStUvWxYz'), 'mengunggah berkas');
  assert.doesNotMatch(errOther.message, /Scope Google Drive belum diotorisasi/i);
  assert.doesNotMatch(errOther.message, /1AbCdEfGhIjKlMnOpQrStUvWxYz/);
  assert.match(errOther.message, /Detail:/);
});

test('7.9: Verification modal shows at most 1 primary action button + Tutup per role & status', () => {
  const makeEl = (id) => ({
    id, value: '', checked: false, hidden: false, disabled: false, textContent: '', className: '',
    firstChild: null, children: [], listeners: {},
    appendChild(c) { this.children.push(c); return c; },
    removeChild() {},
    addEventListener(t, fn) { this.listeners[t] = fn; }
  });
  const elements = {};
  for (const id of [
    'verif-modal-backdrop', 'verif-modal-title', 'verif-modal-subtitle', 'verif-modal-status-badge',
    'verif-modal-nama', 'verif-modal-nip', 'verif-modal-team-doc', 'verif-modal-lock-bar',
    'verif-modal-revision-alert', 'verif-modal-error', 'verif-modal-success',
    'verif-input-status', 'verif-status-desc', 'verif-input-method', 'verif-input-url', 'verif-input-file',
    'verif-input-simpeg-confirmed', 'verif-input-simpeg-ref', 'verif-input-notes',
    'verif-current-file-info', 'verif-selected-file-preview', 'verif-evidence-link-wrap', 'verif-evidence-upload-wrap', 'verif-evidence-simpeg-wrap',
    'verif-btn-cancel', 'verif-btn-request-revision', 'verif-btn-resubmit', 'verif-btn-save',
    'verif-accordion-history', 'verif-accordion-docs', 'verif-history-count', 'verif-doc-history-count',
    'verif-history-list', 'verif-doc-history-list'
  ]) { elements[id] = makeEl(id); }

  let curRole = { roleCode: 'VERIFIKATOR_BMNP' };
  let curUser = { roleCode: 'VERIFIKATOR_BMNP', teamCode: 'BMNP' };
  const win = {
    document: { getElementById: (id) => elements[id] || null, createElement: (t) => makeEl(t), addEventListener() {} },
    MukesraAuth: { isAuthenticated: () => true, getCurrentRole: () => curRole, getCurrentUser: () => curUser },
    MukesraAPI: { request: () => Promise.resolve({ data: { items: [] } }) },
    MukesraDocument: { getHistory: () => Promise.resolve({ data: { items: [] } }) },
    console
  };
  win.window = win;
  const ctx = vm.createContext(win);
  vm.runInContext(read('src/frontend/scripts/Script_Verification.html').match(/<script>([\s\S]*)<\/script>/)[1], ctx);

  // Verifier BMNP on DALAM_PROSES -> ONLY Simpan (+ Tutup)
  win.MukesraVerification.openModal({ record: { record_id: 'PSN-1', process_type: 'PENSIUN', record_status: 'AKTIF', verifications: { BMNP: { derivedStatus: 'DALAM_PROSES' } } }, teamCode: 'BMNP' });
  assert.equal(elements['verif-btn-save'].hidden, false);
  assert.equal(elements['verif-btn-resubmit'].hidden, true);
  assert.equal(elements['verif-btn-request-revision'].hidden, true);

  // Verifier BMNP on PERLU_PERBAIKAN -> ONLY Ajukan Ulang (+ Tutup)
  win.MukesraVerification.openModal({ record: { record_id: 'PSN-1', process_type: 'PENSIUN', record_status: 'AKTIF', verifications: { BMNP: { derivedStatus: 'PERLU_PERBAIKAN', needsRevision: true, notes: 'Kurang TTD' } } }, teamCode: 'BMNP' });
  assert.equal(elements['verif-btn-save'].hidden, true);
  assert.equal(elements['verif-btn-resubmit'].hidden, false);
  assert.equal(elements['verif-btn-request-revision'].hidden, true);

  // TIM_MUKESRA reviewing BMNP -> Simpan (approve/verify) AND Minta Perbaikan (+ Tutup); unggah file tim tetap khusus tim pemilik/SUPER_ADMIN
  curRole = { roleCode: 'TIM_MUKESRA' };
  curUser = { roleCode: 'TIM_MUKESRA', teamCode: '' };
  win.MukesraVerification.openModal({ record: { record_id: 'PSN-1', process_type: 'PENSIUN', record_status: 'AKTIF', verifications: { BMNP: { derivedStatus: 'DALAM_PROSES' } } }, teamCode: 'BMNP' });
  assert.equal(elements['verif-btn-save'].hidden, false);
  assert.equal(elements['verif-btn-resubmit'].hidden, true);
  assert.equal(elements['verif-btn-request-revision'].hidden, false);
  assert.equal(elements['verif-input-file'].disabled, true);

  // FINAL record -> NONE of the 3 action buttons visible (only Tutup)
  win.MukesraVerification.openModal({ record: { record_id: 'PSN-1', process_type: 'PENSIUN', record_status: 'FINAL', verifications: { BMNP: { derivedStatus: 'TERVERIFIKASI' } } }, teamCode: 'BMNP' });
  assert.equal(elements['verif-btn-save'].hidden, true);
  assert.equal(elements['verif-btn-resubmit'].hidden, true);
  assert.equal(elements['verif-btn-request-revision'].hidden, true);
});

test('7.10: Dirty state banner clears automatically when cell value reverts to original snapshot', () => {
  const makeEl = (tag) => {
    const set = new Set();
    const el = {
      tagName: tag.toUpperCase(), type: '', value: '', checked: false, hidden: false, disabled: false, textContent: '',
      parentNode: null, children: [], attrs: {}, listeners: {}, _cls: '',
      get firstChild() { return this.children[0] || null; },
      get className() { return this._cls; },
      set className(v) { this._cls = String(v || ''); set.clear(); this._cls.split(/\s+/).filter(Boolean).forEach((c) => set.add(c)); },
      classList: { add(...c) { c.forEach((x) => set.add(x)); el._cls = Array.from(set).join(' '); }, remove(...c) { c.forEach((x) => set.delete(x)); el._cls = Array.from(set).join(' '); }, contains(c) { return set.has(c); } },
      appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
      removeChild(c) { const i = this.children.indexOf(c); if (i !== -1) this.children.splice(i, 1); return c; },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
      addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => { for (const ch of n.children) { if (sel.startsWith('.') && ch.classList.contains(sel.slice(1))) out.push(ch); walk(ch); } };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    };
    return el;
  };
  const mount = makeEl('div');
  const win = { document: { createElement: makeEl }, localStorage: { getItem: () => null, setItem() {} }, console };
  win.window = win;
  const ctx = vm.createContext(win);
  vm.runInContext(read('src/frontend/components/Component_Form.html').match(/<script>([\s\S]*)<\/script>/)[1], ctx);
  vm.runInContext(read('src/frontend/components/Component_Table.html').match(/<script>([\s\S]*)<\/script>/)[1], ctx);

  const origRow = {
    record_id: 'PSN-D1', nip: '197001011995031099', nama: 'Dummy Revert', record_status: 'AKTIF', derived_status: 'BELUM_DIVERIFIKASI',
    verifications: { BMNP: { isChecked: false, fulfillmentMethod: '', evidenceRef: '', needsRevision: false, notes: '' } }
  };
  const table = win.MukesraTable.create(mount, { tableId: 'dirty-revert-test', rows: [origRow], roleCode: 'VERIFIKATOR_BMNP', userTeamCode: 'BMNP' });

  // Change -> dirty banner appears
  table.markDirty('PSN-D1', 'BMNP', { isChecked: true, fulfillmentMethod: '', evidenceRef: '', needsRevision: false, notes: '' });
  assert.equal(table.getDirtyChanges().length, 1);
  assert.equal(mount.querySelectorAll('.ui-table-dirty-bar').length, 1);

  // Revert back to original -> dirty banner disappears automatically
  table.markDirty('PSN-D1', 'BMNP', { isChecked: false, fulfillmentMethod: '', evidenceRef: '', needsRevision: false, notes: '' });
  assert.equal(table.getDirtyChanges().length, 0);
  assert.equal(mount.querySelectorAll('.ui-table-dirty-bar').length, 0);
});

test('7.11: Audit log uses old_value/new_value schema columns and history returns Indonesian status transitions', () => {
  const h = makeHarness();
  const tMukesra = h.login('mukesra.koord');
  const tBmnp = h.login('bmnp.verif1');

  const rev = h.req('requestRevision', {
    recordId: h.recordId, processType: 'PENSIUN', teamCode: 'BMNP', notes: 'Nomor surat belum dicantumkan.'
  }, tMukesra);
  assert.equal(rev.success, true);

  const hist = h.req('getVerificationHistory', { recordId: h.recordId, teamCode: 'BMNP' }, tBmnp);
  assert.equal(hist.success, true);
  assert.ok(hist.data.items.length >= 1);
  const entry = hist.data.items.find((x) => x.actionType === 'REQUEST_REVISION');
  assert.ok(entry, 'REQUEST_REVISION entry must exist');
  assert.equal(entry.oldStatus, 'BELUM_DIVERIFIKASI');
  assert.equal(entry.newStatus, 'PERLU_PERBAIKAN');
  assert.equal(entry.oldStatusLabel, 'Belum Ada');
  assert.equal(entry.newStatusLabel, 'Perlu Perbaikan');

  // Verify raw AUDIT_LOG sheet actually saved old_value & new_value
  const rawLogs = h.ctx.dbFindAll('AUDIT_LOG', { useCache: false });
  const rawRev = rawLogs.find((r) => r.action_type === 'REQUEST_REVISION');
  assert.ok(rawRev);
  assert.ok(String(rawRev.old_value).includes('BELUM_DIVERIFIKASI'));
  assert.ok(String(rawRev.new_value).includes('PERLU_PERBAIKAN'));
});

test('7.12: Full BMNP lifecycle preserves checklist, UNGGAH method, active file & audit history (no data loss)', () => {
  const h = makeHarness();
  const tBmnp = h.login('bmnp.verif1');
  const tMukesra = h.login('mukesra.koord');
  const pdfB64 = Buffer.from('%PDF-1.4 dummy bmnp file').toString('base64');

  // 1. Upload PDF -> check UPLOAD_DOCUMENT audit has real status transition & getPensiunList hydrates activeFilename
  const up = h.req('uploadDocument', {
    recordId: h.recordId, processType: 'PENSIUN', teamCode: 'BMNP',
    filename: 'surat_bebas_bmn_final.pdf', mimeType: 'application/pdf', base64Content: pdfB64
  }, tBmnp);
  assert.equal(up.success, true);
  const docId = up.data.document.document_id;

  const listAfterUp = h.req('getPensiunList', { page: 1, pageSize: 25 }, tBmnp);
  assert.equal(listAfterUp.success, true);
  const row1 = listAfterUp.data.items.find((x) => x.record_id === h.recordId);
  assert.equal(row1.verifications.BMNP.activeDocumentId, docId);
  assert.equal(row1.verifications.BMNP.activeFilename, 'surat_bebas_bmn_final.pdf');
  assert.equal(row1.verifications.BMNP.fulfillmentMethod, 'UNGGAH');

  // 2. Submit verification as Diunggah (TERVERIFIKASI) WITHOUT sending isChecked -> backend auto-sets is_checked = true and keeps evidence!
  const sub = h.req('submitVerification', {
    recordId: h.recordId, processType: 'PENSIUN', teamCode: 'BMNP',
    fulfillmentMethod: '', activeDocumentId: '', documentUrl: '',
    verificationStatus: 'Diunggah', verificationNotes: 'Sudah lengkap.'
  }, tBmnp);
  assert.equal(sub.success, true, `submitVerification failed: ${sub.message}`);
  assert.equal(sub.data.verification.active_document_id, docId);
  assert.equal(sub.data.verification.fulfillment_method, 'UNGGAH');
  assert.equal(sub.data.verification.is_checked, true);
  assert.equal(sub.data.activeDocument.original_filename, 'surat_bebas_bmn_final.pdf');

  // 3. Request revision -> status PERLU_PERBAIKAN, document metadata stays intact!
  const rev = h.req('requestRevision', {
    recordId: h.recordId, processType: 'PENSIUN', teamCode: 'BMNP', notes: 'Stempel kurang jelas.'
  }, tMukesra);
  assert.equal(rev.success, true);
  assert.equal(rev.data.verification.active_document_id, docId);
  assert.equal(rev.data.verification.fulfillment_method, 'UNGGAH');

  // 4. Resubmit with empty doc fields -> preserves docId, URL, method & auto-sets is_checked = false (DALAM_PROSES)!
  const resub = h.req('resubmitVerification', {
    recordId: h.recordId, processType: 'PENSIUN', teamCode: 'BMNP',
    fulfillmentMethod: '', activeDocumentId: '', documentUrl: '',
    verificationNotes: 'Sudah diperbaiki stempelnya.'
  }, tBmnp);
  assert.equal(resub.success, true);
  assert.equal(resub.data.verification.derived_status, 'DALAM_PROSES');
  assert.equal(resub.data.verification.active_document_id, docId);
  assert.equal(resub.data.verification.fulfillment_method, 'UNGGAH');
  assert.equal(resub.data.verification.is_checked, false);

  // 5. Audit history has zero '- -> -' entries for UPLOAD_DOCUMENT, VERIFY_UPDATE, REQUEST_REVISION, RESUBMIT_VERIFICATION
  const hist = h.req('getVerificationHistory', { recordId: h.recordId, teamCode: 'BMNP' }, tBmnp);
  assert.equal(hist.success, true);
  const upLog = hist.data.items.find((x) => x.actionType === 'UPLOAD_DOCUMENT');
  assert.ok(upLog, 'UPLOAD_DOCUMENT log must exist');
  assert.equal(upLog.oldStatus, 'BELUM_DIVERIFIKASI');
  assert.equal(upLog.newStatus, 'DALAM_PROSES');
  for (const item of hist.data.items) {
    assert.ok(item.oldStatus && item.newStatus, `Missing status transition on ${item.actionType}`);
  }
});

test('7.13: Multi-team & multi-service consistency (MUTASI LINK + KP SIMPEG + hydration fallback)', () => {
  const h = makeHarness();
  const tInsp = h.login('inspektorat.verif1');
  const tGaji = h.login('gaji.verif1');
  const tAdmin = h.tAdmin;

  // Create MUTASI & KP records
  const mutRes = h.req('createMutasi', {
    nip: '197001011995031077', instansiPenerima: 'Kementerian Dummy', tmtMutasi: '2027-01-01'
  }, tAdmin);
  assert.equal(mutRes.success, true, `createMutasi: ${mutRes.message}`);
  const mutId = mutRes.data.record.record_id;

  const kpRes = h.req('createKP', {
    nip: '197001011995031077', jenisKp: 'Reguler', golonganBaru: 'IV/b', tmtKp: '2027-01-01'
  }, tAdmin);
  assert.equal(kpRes.success, true, `createKP: ${kpRes.message}`);
  const kpId = kpRes.data.record.record_id;

  // INSPEKTORAT LINK on MUTASI
  const mutLink = h.req('registerDocumentLink', {
    recordId: mutId, processType: 'MUTASI', teamCode: 'INSPEKTORAT',
    fulfillmentMethod: 'LINK', url: 'https://example.go.id/bebas-temuan.pdf'
  }, tInsp);
  assert.equal(mutLink.success, true);

  // BAGIAN_GAJI SIMPEG on KP
  const kpSim = h.req('registerDocumentLink', {
    recordId: kpId, processType: 'KP', teamCode: 'BAGIAN_GAJI',
    fulfillmentMethod: 'SIMPEG', simpegReference: 'REF-SKPP-2027'
  }, tGaji);
  assert.equal(kpSim.success, true);

  // Verify MUTASI history has real status transition for REGISTER_DOCUMENT_LINK
  const mutHist = h.req('getVerificationHistory', { recordId: mutId, teamCode: 'INSPEKTORAT' }, tInsp);
  const lnkEntry = mutHist.data.items.find((x) => x.actionType === 'REGISTER_DOCUMENT_LINK');
  assert.ok(lnkEntry);
  assert.equal(lnkEntry.oldStatus, 'BELUM_DIVERIFIKASI');
  assert.equal(lnkEntry.newStatus, 'DALAM_PROSES');

  // Simulate desynced VERIFICATION_RECORDS (blanked doc fields) -> getKPList must still hydrate from DOCUMENT_RECORDS!
  const verRow = h.ctx.findTargetVerificationRecord_({ recordId: kpId, teamCode: 'BAGIAN_GAJI' });
  h.ctx.dbUpdateRow('VERIFICATION_RECORDS', verRow.verification_id, { active_document_id: '', document_url: '', fulfillment_method: '' });
  const kpList = h.req('getKPList', { page: 1, pageSize: 25, forceRefresh: true }, tGaji);
  const kpItem = kpList.data.items.find((x) => x.record_id === kpId);
  assert.equal(kpItem.verifications.BAGIAN_GAJI.fulfillmentMethod, 'SIMPEG');
  assert.ok(kpItem.verifications.BAGIAN_GAJI.activeDocumentId);
});

test('7.14: Compact 2-line team cells, sticky modal footer, collapsed accordions & consistent Indonesian labels', () => {
  const pageHtml = read('src/frontend/pages/Page_Verification.html');
  assert.match(pageHtml, /class="verif-modal-footer"/);
  assert.match(pageHtml, /<details id="verif-accordion-history" class="verif-accordion">/);
  assert.match(pageHtml, /<details id="verif-accordion-docs" class="verif-accordion">/);
  assert.doesNotMatch(pageHtml, /UPLOAD \(Unggah/);
  assert.doesNotMatch(pageHtml, /LINK \(Tautan/);
  assert.doesNotMatch(pageHtml, /verif-btn-upload-file/);

  const cssHtml = read('src/frontend/styles/Styles_Verification.html');
  assert.doesNotMatch(cssHtml, /#[0-9a-fA-F]{3,8}\b/);
  assert.match(cssHtml, /\.verif-cell-btn/);
  assert.match(cssHtml, /position:\s*sticky/);

  // Compact table cell renders 1 clickable button with 2 rows & no inline checkbox/dropdown
  const makeEl = (tag) => {
    const set = new Set();
    const el = {
      tagName: tag.toUpperCase(), type: '', value: '', checked: false, hidden: false, disabled: false, textContent: '', title: '',
      parentNode: null, children: [], attrs: {}, listeners: {}, _cls: '',
      get firstChild() { return this.children[0] || null; },
      get className() { return this._cls; },
      set className(v) { this._cls = String(v || ''); set.clear(); this._cls.split(/\s+/).filter(Boolean).forEach((c) => set.add(c)); },
      classList: { add(...c) { c.forEach((x) => set.add(x)); el._cls = Array.from(set).join(' '); }, remove(...c) { c.forEach((x) => set.delete(x)); el._cls = Array.from(set).join(' '); }, contains(c) { return set.has(c); } },
      appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
      removeChild(c) { const i = this.children.indexOf(c); if (i !== -1) this.children.splice(i, 1); return c; },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
      addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => { for (const ch of n.children) { if ((sel.startsWith('.') && ch.classList.contains(sel.slice(1))) || ch.tagName === sel.toUpperCase()) out.push(ch); walk(ch); } };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    };
    return el;
  };
  const mount = makeEl('div');
  const win = { document: { createElement: makeEl }, localStorage: { getItem: () => null, setItem() {} }, console };
  win.window = win;
  const ctx = vm.createContext(win);
  vm.runInContext(read('src/frontend/components/Component_Form.html').match(/<script>([\s\S]*)<\/script>/)[1], ctx);
  vm.runInContext(read('src/frontend/components/Component_Table.html').match(/<script>([\s\S]*)<\/script>/)[1], ctx);

  let openedTeam = null;
  const tbl = win.MukesraTable.create(mount, {
    tableId: 'compact-test',
    compactTeamCells: true,
    roleCode: 'VERIFIKATOR_BMNP',
    userTeamCode: 'BMNP',
    rows: [{
      record_id: 'PSN-C1', nip: '197001011995031099', nama: 'Dummy Compact', record_status: 'AKTIF', derived_status: 'DALAM_PROSES',
      verifications: {
        BMNP: { derivedStatus: 'DALAM_PROSES', fulfillmentMethod: 'UNGGAH', activeDocumentId: 'DOC-1', activeFilename: 'bmn_ok.pdf' },
        INSPEKTORAT: { derivedStatus: 'BELUM_DIVERIFIKASI', fulfillmentMethod: '' }
      }
    }],
    onTeamAction: (_r, tc) => { openedTeam = tc; }
  });

  const cellBtns = mount.querySelectorAll('.verif-cell-btn');
  assert.equal(cellBtns.length, 6);
  assert.equal(mount.querySelectorAll('.ui-verif-control').length, 0);
  const bmnpBtn = cellBtns.find((b) => b.getAttribute('data-team-verify-btn') === 'BMNP');
  assert.equal(bmnpBtn.querySelector('.verif-cell-btn__meta').textContent, 'Diproses unit');
  assert.match(bmnpBtn.querySelector('.verif-cell-btn__meta').title, /sedang diproses/i);
  bmnpBtn.listeners.click[0]();
  assert.equal(openedTeam, 'BMNP');

  // patchRowVerification updates cell text in-place immediately (compact method label, tooltip holds full description & filename)
  tbl.patchRowVerification('PSN-C1', 'BMNP', { derivedStatus: 'TERVERIFIKASI', isChecked: true, fulfillmentMethod: 'UNGGAH', activeFilename: 'bmn_v2.pdf' });
  const bmnpAfter = mount.querySelectorAll('.verif-cell-btn').find((b) => b.getAttribute('data-team-verify-btn') === 'BMNP');
  assert.equal(bmnpAfter.querySelector('.verif-cell-btn__meta').textContent, 'Unggah');
  assert.match(bmnpAfter.querySelector('.verif-cell-btn__meta').title, /Dokumen tersedia, lengkap, dan valid/);
  assert.match(bmnpAfter.querySelector('.verif-cell-btn__meta').title, /bmn_v2\.pdf/);
});

test('7.15: Table sync partial merge, 4 status labels & dynamic descriptions, no modal checkbox, and uniform 6 team column widths', () => {
  // 1. Modal HTML has NO checkbox verif-input-checked, NO "3 komponen utama", and HAS #verif-status-desc + 4 statuses
  const pageHtml = read('src/frontend/pages/Page_Verification.html');
  assert.doesNotMatch(pageHtml, /verif-input-checked/);
  assert.doesNotMatch(pageHtml, /3 komponen utama/i);
  assert.match(pageHtml, /id="verif-status-desc"/);
  assert.match(pageHtml, /Diunggah/);
  assert.match(pageHtml, /Dalam Proses/);
  assert.match(pageHtml, /Belum Ada/);
  assert.match(pageHtml, /Tidak Diterbitkan/);

  // 2. Uniform fixed width for all 6 team columns
  const cssHtml = read('src/frontend/styles/Styles_Verification.html');
  assert.match(cssHtml, /\.ui-table\s+th\.ui-table__col--team,\s*\.ui-table\s+td\.ui-table__col--team/);
  assert.match(cssHtml, /width:\s*168px/);
  assert.match(cssHtml, /min-width:\s*168px/);
  assert.match(cssHtml, /max-width:\s*168px/);

  // 3. Script_App uses sortBy: 'record_id' so onSaved never flips page 1 sort order to 'nip'
  const appHtml = read('src/frontend/scripts/Script_App.html');
  assert.match(appHtml, /sortBy:\s*'record_id'/);
  assert.match(appHtml, /tabLoadSeq/);

  // 4. Backend auto-derives is_checked from 4 status labels & rejects Diunggah without evidence
  const h = makeHarness();
  const tBmnp = h.login('bmnp.verif1');
  const badDiunggah = h.req('submitVerification', {
    recordId: h.recordId, processType: 'PENSIUN', teamCode: 'BMNP',
    verificationStatus: 'Diunggah'
  }, tBmnp);
  assert.equal(badDiunggah.success, false);
  assert.equal(badDiunggah.errors[0].code, 'INVALID_STATUS_COMBINATION');

  const okSimpeg = h.req('submitVerification', {
    recordId: h.recordId, processType: 'PENSIUN', teamCode: 'BMNP',
    fulfillmentMethod: 'SIMPEG', verificationStatus: 'Diunggah'
  }, tBmnp);
  assert.equal(okSimpeg.success, true, okSimpeg.message);
  assert.equal(okSimpeg.data.verification.is_checked, true);
  assert.equal(okSimpeg.data.verification.derived_status, 'TERVERIFIKASI');

  const okNa = h.req('submitVerification', {
    recordId: h.recordId, processType: 'PENSIUN', teamCode: 'BMNP',
    verificationStatus: 'Tidak Diterbitkan', verificationNotes: 'Tidak memiliki tanggungan BMN'
  }, tBmnp);
  assert.equal(okNa.success, true, okNa.message);
  assert.equal(okNa.data.verification.is_checked, false);
  assert.equal(okNa.data.verification.derived_status, 'TIDAK_BERLAKU');

  // 5. Partial merge in patchRowVerification keeps existing fields & sibling rows untouched
  const makeEl = (tag) => {
    const set = new Set();
    const el = {
      tagName: tag.toUpperCase(), type: '', value: '', checked: false, hidden: false, disabled: false, textContent: '', title: '',
      parentNode: null, children: [], attrs: {}, listeners: {}, _cls: '',
      get firstChild() { return this.children[0] || null; },
      get className() { return this._cls; },
      set className(v) { this._cls = String(v || ''); set.clear(); this._cls.split(/\s+/).filter(Boolean).forEach((c) => set.add(c)); },
      classList: { add(...c) { c.forEach((x) => set.add(x)); el._cls = Array.from(set).join(' '); }, remove(...c) { c.forEach((x) => set.delete(x)); el._cls = Array.from(set).join(' '); }, contains(c) { return set.has(c); } },
      appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
      removeChild(c) { const i = this.children.indexOf(c); if (i !== -1) this.children.splice(i, 1); return c; },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
      addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => { for (const ch of n.children) { if ((sel.startsWith('.') && ch.classList.contains(sel.slice(1))) || ch.tagName === sel.toUpperCase()) out.push(ch); walk(ch); } };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    };
    return el;
  };
  const mount = makeEl('div');
  const win = { document: { createElement: makeEl }, localStorage: { getItem: () => null, setItem() {} }, console };
  win.window = win;
  const ctx = vm.createContext(win);
  vm.runInContext(read('src/frontend/components/Component_Form.html').match(/<script>([\s\S]*)<\/script>/)[1], ctx);
  vm.runInContext(read('src/frontend/components/Component_Table.html').match(/<script>([\s\S]*)<\/script>/)[1], ctx);

  const tbl = win.MukesraTable.create(mount, {
    tableId: 'merge-test',
    compactTeamCells: true,
    sortBy: 'record_id',
    roleCode: 'SUPER_ADMIN',
    rows: [
      { record_id: 'PSN-1', nip: '197001011995031001', nama: 'Satu', record_status: 'AKTIF', verifications: { BMNP: { derivedStatus: 'TERVERIFIKASI', fulfillmentMethod: 'UNGGAH', activeDocumentId: 'DOC-1', activeFilename: 'nama_file_sangat_panjang_sekali_2027.pdf' } } },
      { record_id: 'PSN-2', nip: '197001011995031002', nama: 'Dua', record_status: 'AKTIF', verifications: { BPK: { derivedStatus: 'DALAM_PROSES', fulfillmentMethod: 'LINK', documentUrl: 'https://example.go.id/a' } } }
    ]
  });

  // Update PSN-1 with empty activeFilename/activeDocumentId -> must NOT erase existing values or PSN-2!
  tbl.patchRowVerification('PSN-1', 'BMNP', { derivedStatus: 'DALAM_PROSES', activeFilename: '', activeDocumentId: '' });
  assert.equal(mount.querySelectorAll('.ui-table__col--team').length, 6 + 12); // 6 th + 2 rows * 6 td
  const row1Bmnp = mount.querySelectorAll('.verif-cell-btn')[0];
  assert.equal(row1Bmnp.querySelector('.verif-cell-btn__meta').textContent, 'Diproses unit');
  assert.equal(tbl.getState().filteredCount, 2);
  // Switching back to TERVERIFIKASI shows the preserved method & filename!
  tbl.patchRowVerification('PSN-1', 'BMNP', { derivedStatus: 'TERVERIFIKASI', isChecked: true });
  const row1BmnpBack = mount.querySelectorAll('.verif-cell-btn')[0];
  assert.equal(row1BmnpBack.querySelector('.verif-cell-btn__meta').textContent, 'Unggah');
  assert.match(row1BmnpBack.querySelector('.verif-cell-btn__meta').title, /nama_file_sangat_panjang_sekali_2027\.pdf/);
  const row2Bpk = mount.querySelectorAll('.verif-cell-btn')[6 + 2];
  assert.equal(row2Bpk.querySelector('.verif-cell-btn__meta').textContent, 'Diproses unit');

  // 6. Dynamic #verif-status-desc updates when dropdown changes
  const mEls = {};
  for (const id of [
    'verif-modal-backdrop', 'verif-modal-title', 'verif-modal-subtitle', 'verif-modal-status-badge',
    'verif-modal-nama', 'verif-modal-nip', 'verif-modal-team-doc', 'verif-modal-lock-bar',
    'verif-modal-revision-alert', 'verif-modal-error', 'verif-modal-success',
    'verif-input-status', 'verif-status-desc', 'verif-input-method', 'verif-input-url', 'verif-input-file',
    'verif-input-simpeg-confirmed', 'verif-input-simpeg-ref', 'verif-input-notes',
    'verif-current-file-info', 'verif-selected-file-preview', 'verif-evidence-link-wrap', 'verif-evidence-upload-wrap', 'verif-evidence-simpeg-wrap',
    'verif-btn-cancel', 'verif-btn-request-revision', 'verif-btn-resubmit', 'verif-btn-save',
    'verif-accordion-history', 'verif-accordion-docs', 'verif-history-count', 'verif-doc-history-count',
    'verif-history-list', 'verif-doc-history-list'
  ]) {
    mEls[id] = { id, value: '', checked: false, hidden: false, disabled: false, textContent: '', className: '', firstChild: null, children: [], listeners: {}, appendChild(c) { this.children.push(c); return c; }, removeChild() {}, addEventListener(t, fn) { this.listeners[t] = fn; } };
  }
  const mWin = {
    document: { getElementById: (id) => mEls[id] || null, createElement: makeEl, addEventListener() {} },
    MukesraAuth: { isAuthenticated: () => true, getCurrentRole: () => ({ roleCode: 'VERIFIKATOR_BMNP' }), getCurrentUser: () => ({ roleCode: 'VERIFIKATOR_BMNP', teamCode: 'BMNP' }) },
    MukesraAPI: { request: () => Promise.resolve({ data: { items: [] } }) },
    MukesraDocument: { getHistory: () => Promise.resolve({ data: { items: [] } }) },
    console
  };
  mWin.window = mWin;
  const mCtx = vm.createContext(mWin);
  vm.runInContext(read('src/frontend/scripts/Script_Verification.html').match(/<script>([\s\S]*)<\/script>/)[1], mCtx);
  mWin.MukesraVerification.init();

  mEls['verif-input-status'].value = 'TERVERIFIKASI';
  mEls['verif-input-method'].value = 'LINK';
  mEls['verif-input-status'].listeners.change();
  assert.equal(mEls['verif-status-desc'].textContent, 'Tautan: Dokumen tersedia, lengkap, dan valid');

  mEls['verif-input-status'].value = 'DALAM_PROSES';
  mEls['verif-input-status'].listeners.change();
  assert.equal(mEls['verif-status-desc'].textContent, 'Dokumen sedang diproses oleh unit penerbit');

  mEls['verif-input-status'].value = 'BELUM_DIVERIFIKASI';
  mEls['verif-input-status'].listeners.change();
  assert.equal(mEls['verif-status-desc'].textContent, 'Dokumen belum dimiliki atau belum diajukan');

  mEls['verif-input-status'].value = 'TIDAK_BERLAKU';
  mEls['verif-input-status'].listeners.change();
  assert.equal(mEls['verif-status-desc'].textContent, 'Tidak berlaku atau diterbitkan untuk pegawai ini');
});

test('7.16: Status dropdown order, lock/unlock Pemenuhan Dokumen, restore background doc, backend reject, & AUDIT_LOG note', () => {
  // 1. Dropdown 1. Status Berkas option order in modal and queue filter: Diunggah -> Dalam Proses -> Belum Ada -> Tidak Diterbitkan
  const pageHtml = read('src/frontend/pages/Page_Verification.html');
  const modalSel = pageHtml.match(/id="verif-input-status"[\s\S]*?<\/select>/)[0];
  const order = Array.from(modalSel.matchAll(/<option value="([^"]+)">([^<]+)<\/option>/g)).map((m) => `${m[1]}:${m[2]}`);
  assert.deepEqual(order, [
    'TERVERIFIKASI:Diunggah',
    'DALAM_PROSES:Dalam Proses',
    'BELUM_DIVERIFIKASI:Belum Ada',
    'TIDAK_BERLAKU:Tidak Diterbitkan'
  ]);
  assert.match(pageHtml, /Status Berkas Tim/);
  assert.match(pageHtml, /<th scope="col">Status Kunci<\/th>/);
  assert.match(pageHtml, /id="verif-method-field"/);
  assert.match(pageHtml, /id="verif-method-lock-hint"/);

  // 2. Backend rejects explicit new fulfillmentMethod when status != Diunggah, preserves background doc & writes AUDIT_LOG note
  const h = makeHarness();
  const tBmnp = h.login('bmnp.verif1');
  const up = h.req('uploadDocument', {
    recordId: h.recordId, processType: 'PENSIUN', teamCode: 'BMNP',
    filename: 'bmn_awal.pdf', mimeType: 'application/pdf',
    base64Content: Buffer.from('%PDF-1.4 dummy').toString('base64')
  }, tBmnp);
  assert.equal(up.success, true, up.message);
  const docId = up.data.document.document_id;

  const okUp = h.req('submitVerification', {
    recordId: h.recordId, processType: 'PENSIUN', teamCode: 'BMNP',
    verificationStatus: 'TERVERIFIKASI', fulfillmentMethod: 'UNGGAH', activeDocumentId: docId
  }, tBmnp);
  assert.equal(okUp.success, true, okUp.message);

  // Explicit fulfillmentMethod on DALAM_PROSES must be rejected
  const badForced = h.req('submitVerification', {
    recordId: h.recordId, processType: 'PENSIUN', teamCode: 'BMNP',
    verificationStatus: 'DALAM_PROSES', fulfillmentMethod: 'LINK', documentUrl: 'https://example.go.id/paksa'
  }, tBmnp);
  assert.equal(badForced.success, false);
  assert.equal(badForced.errors[0].code, 'INVALID_STATUS_COMBINATION');

  // Switching to DALAM_PROSES without fulfillmentMethod succeeds, keeps background docId, & logs preservation note
  const switched = h.req('submitVerification', {
    recordId: h.recordId, processType: 'PENSIUN', teamCode: 'BMNP',
    verificationStatus: 'DALAM_PROSES', verificationNotes: 'Menunggu tanda tangan baru'
  }, tBmnp);
  assert.equal(switched.success, true, switched.message);
  assert.equal(switched.data.verification.derived_status, 'DALAM_PROSES');
  assert.equal(switched.data.verification.is_checked, false);
  assert.equal(switched.data.verification.active_document_id, docId);

  const hist = h.req('getVerificationHistory', { recordId: h.recordId, teamCode: 'BMNP' }, tBmnp);
  assert.equal(hist.success, true);
  const switchLog = hist.data.items.find((x) => x.newStatus === 'DALAM_PROSES' && x.oldStatus === 'TERVERIFIKASI');
  assert.ok(switchLog, 'AUDIT_LOG must record TERVERIFIKASI -> DALAM_PROSES transition');
  assert.match(switchLog.notes, /dipertahankan di Riwayat Dokumen/i);

  // 3. Backend Status Berkas Tim filter supports ANY, ALL, SELECTED (AND), and 0-selected fallback to ANY
  const tAdmin = h.tAdmin;
  const tSuper = h.login('superadmin.dev');
  const p2 = h.req('createPensiun', { nip: '197001011995031077', jenisPemberhentian: 'BUP', tmtPensiun: '2027-02-01' }, tAdmin);
  assert.equal(p2.success, true, p2.message);
  const r2Id = p2.data.record.record_id;
  // Set BMNP=TERVERIFIKASI & INSPEKTORAT=TERVERIFIKASI on r2; BMNP=DALAM_PROSES on h.recordId
  const s1 = h.req('submitVerification', { recordId: r2Id, processType: 'PENSIUN', teamCode: 'BMNP', verificationStatus: 'TERVERIFIKASI', fulfillmentMethod: 'SIMPEG' }, tSuper);
  assert.equal(s1.success, true, s1.message);
  const s2 = h.req('submitVerification', { recordId: r2Id, processType: 'PENSIUN', teamCode: 'INSPEKTORAT', verificationStatus: 'TERVERIFIKASI', fulfillmentMethod: 'SIMPEG' }, tSuper);
  assert.equal(s2.success, true, s2.message);

  const fAny = h.req('getPensiunList', { page: 1, pageSize: 25, forceRefresh: true, filters: { team_status: 'TERVERIFIKASI', team_scope: 'ANY' } }, tAdmin);
  assert.equal(fAny.success, true);
  assert.equal(fAny.data.items.filter((x) => x.record_id === r2Id).length, 1);

  const fAll = h.req('getPensiunList', { page: 1, pageSize: 25, filters: { team_status: 'TERVERIFIKASI', team_scope: 'ALL' } }, tAdmin);
  assert.equal(fAll.success, true);
  assert.equal(fAll.data.items.filter((x) => x.record_id === r2Id).length, 0);

  const fSelOk = h.req('getPensiunList', { page: 1, pageSize: 25, filters: { team_status: 'TERVERIFIKASI', team_scope: 'SELECTED', team_codes: ['BMNP', 'INSPEKTORAT'] } }, tAdmin);
  assert.equal(fSelOk.data.items.length, 1);
  assert.equal(fSelOk.data.items[0].record_id, r2Id);

  const fSelFail = h.req('getPensiunList', { page: 1, pageSize: 25, filters: { team_status: 'TERVERIFIKASI', team_scope: 'SELECTED', team_codes: ['BMNP', 'BPK'] } }, tAdmin);
  assert.equal(fSelFail.data.items.length, 0);

  const fSelFallback = h.req('getPensiunList', { page: 1, pageSize: 25, filters: { team_status: 'TERVERIFIKASI', team_scope: 'SELECTED', team_codes: [] } }, tAdmin);
  assert.equal(fSelFallback.data.items.length, 1);
  assert.equal(fSelFallback.data.items[0].record_id, r2Id);
});

test('7.17: Modal lock/restore UI, withButtonLoading try/finally, active team column highlight, & zero CSS hex', async () => {
  // 1. Zero hex in Styles_Components.html & Styles_Verification.html
  assert.doesNotMatch(read('src/frontend/styles/Styles_Components.html'), /#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(read('src/frontend/styles/Styles_Verification.html'), /#[0-9a-fA-F]{3,8}\b/);

  const makeEl = (tag) => {
    const set = new Set();
    const el = {
      tagName: tag.toUpperCase(), type: '', value: '', checked: false, hidden: false, disabled: false, textContent: '', title: '',
      parentNode: null, children: [], attrs: {}, listeners: {}, style: {}, _cls: '',
      get firstChild() { return this.children[0] || null; },
      get className() { return this._cls; },
      set className(v) { this._cls = String(v || ''); set.clear(); this._cls.split(/\s+/).filter(Boolean).forEach((c) => set.add(c)); },
      classList: { add(...c) { c.forEach((x) => set.add(x)); el._cls = Array.from(set).join(' '); }, remove(...c) { c.forEach((x) => set.delete(x)); el._cls = Array.from(set).join(' '); }, contains(c) { return set.has(c); } },
      appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
      removeChild(c) { const i = this.children.indexOf(c); if (i !== -1) this.children.splice(i, 1); return c; },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
      removeAttribute(k) { delete this.attrs[k]; },
      addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); },
      getBoundingClientRect() { return { width: 120, height: 32 }; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => { for (const ch of n.children) { if ((sel.startsWith('.') && ch.classList.contains(sel.slice(1))) || ch.tagName === sel.toUpperCase()) out.push(ch); walk(ch); } };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    };
    return el;
  };

  // 2. withButtonLoading sets loading state and always restores on reject
  const winForm = { document: { createElement: makeEl }, console };
  winForm.window = winForm;
  vm.runInContext(read('src/frontend/components/Component_Form.html').match(/<script>([\s\S]*)<\/script>/)[1], vm.createContext(winForm));
  const btn = makeEl('button');
  btn.textContent = 'Simpan';
  await assert.rejects(() => winForm.MukesraForm.withButtonLoading(btn, 'Menyimpan...', async () => {
    assert.equal(btn.disabled, true);
    assert.equal(btn.classList.contains('ui-btn--loading'), true);
    throw new Error('boom');
  }), /boom/);
  assert.equal(btn.disabled, false);
  assert.equal(btn.classList.contains('ui-btn--loading'), false);
  assert.equal(btn.textContent, 'Simpan');

  // 3. Active team column highlight shown ONLY for VERIFIKATOR_* (not public or SUPER_ADMIN)
  const runTable = (opts) => {
    const mount = makeEl('div');
    const win = { document: { createElement: makeEl }, localStorage: { getItem: () => null, setItem() {} }, console };
    win.window = win;
    const ctx = vm.createContext(win);
    vm.runInContext(read('src/frontend/components/Component_Form.html').match(/<script>([\s\S]*)<\/script>/)[1], ctx);
    vm.runInContext(read('src/frontend/components/Component_Table.html').match(/<script>([\s\S]*)<\/script>/)[1], ctx);
    const tbl = win.MukesraTable.create(mount, opts);
    return { mount, tbl };
  };

  const baseRow = {
    record_id: 'PSN-H1', nip: '197001011995031011', nama: 'Highlight One', record_status: 'AKTIF', derived_status: 'DALAM_PROSES',
    verifications: { BMNP: { derivedStatus: 'TERVERIFIKASI', fulfillmentMethod: 'UNGGAH' } }
  };
  const vRes = runTable({ tableId: 'hl-v', compactTeamCells: true, roleCode: 'VERIFIKATOR_BMNP', userTeamCode: 'BMNP', rows: [baseRow] });
  assert.equal(vRes.mount.querySelectorAll('.ui-table__col--team-active').length, 2); // 1 th + 1 td
  assert.equal(vRes.mount.querySelectorAll('.ui-team-th__you').length, 1);
  assert.equal(vRes.mount.querySelector('.ui-team-th__you').textContent, 'Tim Anda');
  // Header column label renamed to Status Kunci
  assert.ok(vRes.mount.querySelectorAll('th').some((th) => th.textContent.includes('Status Kunci') || th.querySelectorAll('button').some((b) => b.textContent.includes('Status Kunci'))));

  const aRes = runTable({ tableId: 'hl-a', compactTeamCells: true, roleCode: 'SUPER_ADMIN', userTeamCode: '', rows: [baseRow] });
  assert.equal(aRes.mount.querySelectorAll('.ui-table__col--team-active').length, 0);
  assert.equal(aRes.mount.querySelectorAll('.ui-team-th__you').length, 0);

  const pRes = runTable({ tableId: 'hl-p', readOnlyPublic: true, roleCode: 'VERIFIKATOR_BMNP', userTeamCode: 'BMNP', rows: [baseRow] });
  assert.equal(pRes.mount.querySelectorAll('.ui-table__col--team-active').length, 0);

  // 4. Modal lock/unlock & restore background fulfillment method when switching Diunggah -> Dalam Proses -> Diunggah
  const mEls = {};
  for (const id of [
    'verif-modal-backdrop', 'verif-modal-title', 'verif-modal-subtitle', 'verif-modal-status-badge',
    'verif-modal-nama', 'verif-modal-nip', 'verif-modal-team-doc', 'verif-modal-lock-bar',
    'verif-modal-revision-alert', 'verif-modal-error', 'verif-modal-success',
    'verif-input-status', 'verif-status-desc', 'verif-method-field', 'verif-method-lock-hint',
    'verif-input-method', 'verif-input-url', 'verif-input-file',
    'verif-input-simpeg-confirmed', 'verif-input-simpeg-ref', 'verif-input-notes',
    'verif-current-file-info', 'verif-selected-file-preview', 'verif-evidence-link-wrap', 'verif-evidence-upload-wrap', 'verif-evidence-simpeg-wrap',
    'verif-btn-cancel', 'verif-btn-request-revision', 'verif-btn-resubmit', 'verif-btn-save',
    'verif-accordion-history', 'verif-accordion-docs', 'verif-history-count', 'verif-doc-history-count',
    'verif-history-list', 'verif-doc-history-list'
  ]) {
    mEls[id] = makeEl('div');
    mEls[id].id = id;
  }
  const mWin = {
    document: { getElementById: (id) => mEls[id] || null, createElement: makeEl, addEventListener() {} },
    MukesraAuth: { isAuthenticated: () => true, getCurrentRole: () => ({ roleCode: 'VERIFIKATOR_BMNP' }), getCurrentUser: () => ({ roleCode: 'VERIFIKATOR_BMNP', teamCode: 'BMNP' }) },
    MukesraAPI: { request: () => Promise.resolve({ data: { items: [] } }) },
    MukesraDocument: { getHistory: () => Promise.resolve({ data: { items: [] } }) },
    console
  };
  mWin.window = mWin;
  vm.runInContext(read('src/frontend/scripts/Script_Verification.html').match(/<script>([\s\S]*)<\/script>/)[1], vm.createContext(mWin));
  mWin.MukesraVerification.init();
  mWin.MukesraVerification.openModal({
    record: { record_id: 'PSN-1', process_type: 'PENSIUN', nama: 'Test', nip: '197001011995031001', record_status: 'AKTIF', verifications: {
      BMNP: { derivedStatus: 'TERVERIFIKASI', fulfillmentMethod: 'UNGGAH', activeDocumentId: 'DOC-9', activeFilename: 'sk_bmn.pdf' }
    } },
    teamCode: 'BMNP'
  });
  assert.equal(mEls['verif-input-method'].disabled, false);
  assert.equal(mEls['verif-input-method'].value, 'UNGGAH');
  assert.equal(mEls['verif-evidence-upload-wrap'].hidden, false);

  // Switch to Dalam Proses -> locked, cleared, panels hidden, hint visible
  mEls['verif-input-status'].value = 'DALAM_PROSES';
  mEls['verif-input-status'].listeners.change[0]();
  assert.equal(mEls['verif-input-method'].disabled, true);
  assert.equal(mEls['verif-input-method'].value, '');
  assert.equal(mEls['verif-evidence-upload-wrap'].hidden, true);
  assert.equal(mEls['verif-method-lock-hint'].hidden, false);

  // Switch back to Diunggah -> unlocked & restored automatically!
  mEls['verif-input-status'].value = 'TERVERIFIKASI';
  mEls['verif-input-status'].listeners.change[0]();
  assert.equal(mEls['verif-input-method'].disabled, false);
  assert.equal(mEls['verif-input-method'].value, 'UNGGAH');
  assert.equal(mEls['verif-evidence-upload-wrap'].hidden, false);
  assert.equal(mEls['verif-method-lock-hint'].hidden, true);
});

test('7.18: Soft team highlight CSS, Bersihkan Filter across tables, & Import column search (30+ headers)', () => {
  // 1. Soft active team column highlight uses neutral slate tokens, zero hex, fixed 152px width
  const verifCss = read('src/frontend/styles/Styles_Verification.html');
  assert.doesNotMatch(verifCss, /#[0-9a-fA-F]{3,8}\b/);
  assert.match(verifCss, /\.ui-table th\.ui-table__col--team-active[\s\S]*?var\(--color-surface-alt\)/);
  assert.match(verifCss, /\.ui-table th\.ui-table__col--team-active[\s\S]*?var\(--color-border-strong\)/);
  assert.match(verifCss, /\.ui-team-th__you[\s\S]*?var\(--color-surface-hover\)/);
  assert.match(verifCss, /\.ui-team-th__you[\s\S]*?var\(--color-neutral-text\)/);
  assert.match(verifCss, /width:\s*168px/);

  // 2. Bersihkan Filter exists in Page_Verification, Page_Pegawai, and Page_Import
  assert.match(read('src/frontend/pages/Page_Verification.html'), /id="verif-queue-btn-clear-filter"[^>]*>Bersihkan Filter<\/button>/);
  assert.match(read('src/frontend/pages/Page_Pegawai.html'), /id="pegawai-btn-reset-filter"[^>]*>Bersihkan Filter<\/button>/);
  const importHtml = read('src/frontend/pages/Page_Import.html');
  assert.match(importHtml, /id="import-preview-btn-clear-filter"[^>]*>Bersihkan Filter<\/button>/);
  assert.match(importHtml, /id="import-history-btn-clear-filter"[^>]*>Bersihkan Filter<\/button>/);
  assert.match(importHtml, /id="import-col-global-search"/);
  assert.match(importHtml, /id="import-col-global-search-clear"/);
  assert.doesNotMatch(read('src/frontend/styles/Styles_Import.html'), /#[0-9a-fA-F]{3,8}\b/);

  // 3. Component_Table Bersihkan Filter behavior (disabled default, resets all filters & page=1, no-op when clean)
  const makeEl = (tag) => {
    const set = new Set();
    const el = {
      tagName: tag.toUpperCase(), type: '', value: '', checked: false, hidden: false, disabled: false, textContent: '', title: '',
      parentNode: null, children: [], attrs: {}, listeners: {}, style: {}, _cls: '',
      get firstChild() { return this.children[0] || null; },
      get className() { return this._cls; },
      set className(v) { this._cls = String(v || ''); set.clear(); this._cls.split(/\s+/).filter(Boolean).forEach((c) => set.add(c)); },
      classList: { add(...c) { c.forEach((x) => set.add(x)); el._cls = Array.from(set).join(' '); }, remove(...c) { c.forEach((x) => set.delete(x)); el._cls = Array.from(set).join(' '); }, contains(c) { return set.has(c); } },
      appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
      removeChild(c) { const i = this.children.indexOf(c); if (i !== -1) this.children.splice(i, 1); return c; },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
      removeAttribute(k) { delete this.attrs[k]; },
      addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => { for (const ch of n.children) { if ((sel.startsWith('.') && ch.classList.contains(sel.slice(1))) || ch.tagName === sel.toUpperCase()) out.push(ch); walk(ch); } };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    };
    return el;
  };
  const mount = makeEl('div');
  let queryCalls = 0;
  const win = { document: { createElement: makeEl }, localStorage: { getItem: () => null, setItem() {} }, console };
  win.window = win;
  const ctx = vm.createContext(win);
  vm.runInContext(read('src/frontend/components/Component_Form.html').match(/<script>([\s\S]*)<\/script>/)[1], ctx);
  vm.runInContext(read('src/frontend/components/Component_Table.html').match(/<script>([\s\S]*)<\/script>/)[1], ctx);

  const tbl = win.MukesraTable.create(mount, {
    tableId: 'clear-filter-test',
    compactTeamCells: true,
    serverSide: true,
    onQueryChange: () => { queryCalls += 1; },
    rows: [
      { record_id: 'PSN-1', nip: '197001011995031001', nama: 'Alpha', record_status: 'AKTIF', derived_status: 'DALAM_PROSES', verifications: { BMNP: { derivedStatus: 'TERVERIFIKASI' } } }
    ]
  });
  let clearBtn = mount.querySelector('.ui-btn-clear-filter');
  assert.ok(clearBtn);
  assert.equal(clearBtn.disabled, true);
  assert.equal(tbl.clearFilters(), false);
  assert.equal(queryCalls, 0);

  tbl.setSearch('Alpha');
  tbl.setFilter('team_status', 'TERVERIFIKASI');
  clearBtn = mount.querySelector('.ui-btn-clear-filter');
  assert.equal(clearBtn.disabled, false);
  assert.equal(tbl.hasActiveFilters(), true);

  clearBtn.listeners.click[0]();
  assert.equal(queryCalls, 1);
  assert.equal(tbl.hasActiveFilters(), false);
  assert.equal(tbl.getState().search, '');
  assert.equal(tbl.getState().page, 1);
  assert.equal(tbl.getState().teamScope, 'ANY');
  assert.deepEqual(Array.from(tbl.getState().teamCodes), []);
  clearBtn = mount.querySelector('.ui-btn-clear-filter');
  assert.equal(clearBtn.disabled, true);

  // 4. Import column search filters 35+ headers case-insensitively and preserves mapped header selection
  const impEls = {};
  for (const id of [
    'import-mapping-container', 'import-step2-error', 'import-checklist-summary',
    'import-col-global-search', 'import-col-global-search-clear', 'import-col-global-search-status',
    'import-preview-search', 'import-preview-status-filter', 'import-preview-btn-clear-filter',
    'import-history-filter-type', 'import-history-filter-period', 'import-history-btn-clear-filter'
  ]) {
    impEls[id] = makeEl('div');
    impEls[id].id = id;
  }
  const impWin = {
    document: { getElementById: (id) => impEls[id] || null, createElement: makeEl, createTextNode: (t) => ({ nodeType: 3, textContent: t }), addEventListener() {} },
    MukesraAuth: { isAuthenticated: () => true, getCurrentRole: () => ({ roleCode: 'ADMIN' }), getCurrentUser: () => ({ roleCode: 'ADMIN' }) },
    MukesraAPI: { request: () => Promise.resolve({ data: {} }) },
    console
  };
  impWin.window = impWin;
  vm.runInContext(read('src/frontend/scripts/Script_Import.html').match(/<script>([\s\S]*)<\/script>/)[1], vm.createContext(impWin));

  const manyHeaders = ['NIP', 'NAMA_LENGKAP', 'NO_HP_AKTIF', 'TMT_PENSIUN', 'UNIT_KERJA_SATKER', 'INSTANSI_ASAL_EX'];
  for (let i = 1; i <= 30; i++) manyHeaders.push(`KOLOM_TAMBAHAN_${String(i).padStart(2, '0')}`);
  assert.equal(impWin.MukesraImport.filterSourceHeaders(manyHeaders, '').length, 36);
  assert.deepEqual(impWin.MukesraImport.filterSourceHeaders(manyHeaders, 'tmt_'), ['TMT_PENSIUN']);
  assert.deepEqual(impWin.MukesraImport.filterSourceHeaders(manyHeaders, 'tambahan_2'), [
    'KOLOM_TAMBAHAN_20', 'KOLOM_TAMBAHAN_21', 'KOLOM_TAMBAHAN_22', 'KOLOM_TAMBAHAN_23', 'KOLOM_TAMBAHAN_24',
    'KOLOM_TAMBAHAN_25', 'KOLOM_TAMBAHAN_26', 'KOLOM_TAMBAHAN_27', 'KOLOM_TAMBAHAN_28', 'KOLOM_TAMBAHAN_29'
  ]);
  assert.deepEqual(impWin.MukesraImport.filterSourceHeaders(manyHeaders, 'tidak_ada_kolom_ini'), []);

  // Ensure Script_Import preserves selected header & shows "Kolom tidak ditemukan"
  const impSrc = read('src/frontend/scripts/Script_Import.html');
  assert.match(impSrc, /selVal \+ ' \(dipilih\)'/);
  assert.match(impSrc, /Kolom tidak ditemukan/);
});
