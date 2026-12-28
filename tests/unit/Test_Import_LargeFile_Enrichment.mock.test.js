'use strict';

/**
 * Pengujian skala besar & mode enrichment Fase 6 (100% data dummy sintetis):
 * 1. Upload 1 file dummy Nominatif Pegawai 12.500 baris (chunk 500 baris) + commit ke MASTER_PEGAWAI.
 * 2. Upload 2 file beda jumlah baris: 12.500 PRIMARY + 5.000 ENRICHMENT + 100 orphan NIP.
 *    Memastikan enrichment fill-empty-only, NIP 18 digit / leading zero tetap teks, & staging terhapus.
 * 3. Klasifikasi error transport di Script_API.html (HTTP 400, timeout, network, auth).
 * 4. Abort / cancel di tengah upload membersihkan _IMPORT_STAGING_CHUNKS.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const PW = 'DummyLarge!2026';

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

  const call = (action, payload = {}, sessionToken = null) =>
    ctx.dispatchApiRequest({ action, payload, sessionToken });
  const login = (username) => {
    const res = call('loginUser', { username, password: PW });
    assert.equal(res.success, true);
    return res.data.sessionToken;
  };
  return { ctx, sheets, call, login };
}

function makeDummyNip(idx) {
  if (idx === 0) return '001234567890123456'; // Leading-zero test NIP
  return '198001012005' + String(idx).padStart(6, '0');
}

test('6.L-1: 12,500-row dummy Nominatif Pegawai + 5,000-row Enrichment Eks-Instansi (different sizes, 100 orphans) succeeds via chunked staging, preserves leading zeros & fill-empty-only, cleans staging', () => {
  const { ctx, sheets, call, login } = makeHarness();
  const adminToken = login('admin.data1');

  const PRIMARY_COUNT = 12500;
  const ENRICH_MATCH_COUNT = 5000;
  const ENRICH_ORPHAN_COUNT = 100;
  const CHUNK = 500;

  // Build init payload
  const initRes = call('importInitBatch', {
    processType: 'PEGAWAI',
    sourcesMeta: [
      {
        sourceId: 'SRC-1', sourceRole: 'PEGAWAI_EXCEL', sourceMode: 'PRIMARY',
        fileName: 'dummy_nominatif_12500.xlsx', sheetName: 'Pegawai', headerRow: 1,
        headers: ['NIP', 'NAMA', 'NOMOR HP', 'NAMA SATKER', 'INSTANSI ASAL'],
        totalDataRows: PRIMARY_COUNT
      },
      {
        sourceId: 'SRC-2', sourceRole: 'EKS_INSTANSI', sourceMode: 'ENRICHMENT',
        fileName: 'dummy_eks_instansi_5100.xlsx', sheetName: 'EksInstansi', headerRow: 1,
        headers: ['NIP', 'INSTANSI ASAL SEBELUM BRIN', 'KAWASAN SDM', 'NAMA'],
        totalDataRows: ENRICH_MATCH_COUNT + ENRICH_ORPHAN_COUNT
      }
    ],
    mappings: {
      'SRC-1': { NIP: 'nip', NAMA: 'nama', 'NOMOR HP': 'no_hp', 'NAMA SATKER': 'unit_kerja', 'INSTANSI ASAL': 'instansi_asal' },
      'SRC-2': { NIP: 'nip', 'INSTANSI ASAL SEBELUM BRIN': 'instansi_asal', 'KAWASAN SDM': 'lksdm', NAMA: 'nama' }
    }
  }, adminToken);
  assert.equal(initRes.success, true);
  const importId = initRes.data.importId;
  assert.equal(initRes.data.status, 'STAGING');

  // Upload PRIMARY chunks (25 chunks x 500 rows)
  let maxChunkBytes = 0;
  for (let start = 0; start < PRIMARY_COUNT; start += CHUNK) {
    const rows = [];
    for (let i = start; i < Math.min(start + CHUNK, PRIMARY_COUNT); i++) {
      rows.push({
        excelRowNumber: i + 2,
        values: {
          NIP: makeDummyNip(i),
          NAMA: 'Pegawai Dummy ' + i,
          'NOMOR HP': '0812' + String(i).padStart(8, '0'),
          'NAMA SATKER': 'Satker ' + (i % 10),
          // Row 1 already has instansi_asal in PRIMARY -> enrichment MUST NOT overwrite it!
          'INSTANSI ASAL': i === 1 ? 'ASAL_UTAMA_TETAP' : ''
        }
      });
    }
    const jsonSize = JSON.stringify(rows).length;
    if (jsonSize > maxChunkBytes) maxChunkBytes = jsonSize;
    const chRes = call('importUploadChunk', {
      importId, sourceId: 'SRC-1', chunkIndex: start / CHUNK, totalChunks: PRIMARY_COUNT / CHUNK, rows
    }, adminToken);
    assert.equal(chRes.success, true);
  }
  assert.ok(maxChunkBytes < 200000, `Chunk payload too large: ${maxChunkBytes} bytes`);

  // Upload ENRICHMENT chunks (5,000 matching + 100 orphan NIPs)
  const enrichTotal = ENRICH_MATCH_COUNT + ENRICH_ORPHAN_COUNT;
  for (let start = 0; start < enrichTotal; start += CHUNK) {
    const rows = [];
    for (let i = start; i < Math.min(start + CHUNK, enrichTotal); i++) {
      const isOrphan = i >= ENRICH_MATCH_COUNT;
      rows.push({
        excelRowNumber: i + 2,
        values: {
          NIP: isOrphan ? ('199901012020' + String(i).padStart(6, '0')) : makeDummyNip(i),
          'INSTANSI ASAL SEBELUM BRIN': 'EKS_LIPI_' + (i % 4),
          'KAWASAN SDM': String((i % 8) + 1),
          // Different name in enrichment file -> MUST NEVER overwrite PRIMARY nama!
          NAMA: 'NAMA_ENRICH_HARUS_DIABAIKAN_' + i
        }
      });
    }
    const chRes = call('importUploadChunk', {
      importId, sourceId: 'SRC-2', chunkIndex: start / CHUNK, totalChunks: Math.ceil(enrichTotal / CHUNK), rows
    }, adminToken);
    assert.equal(chRes.success, true);
  }

  // Finalize preview (paginated response — small RPC payload!)
  const finRes = call('importFinalizePreview', { importId, page: 1, pageSize: 50 }, adminToken);
  assert.equal(finRes.success, true);
  assert.equal(finRes.data.items.length, 50);
  assert.equal(finRes.data.pagination.totalItems, PRIMARY_COUNT);
  assert.equal(finRes.data.pagination.totalPages, 250);
  assert.equal(finRes.data.summary.totalRows, PRIMARY_COUNT);
  assert.equal(finRes.data.summary.newCount, PRIMARY_COUNT);
  assert.equal(finRes.data.summary.conflictCount, 0);
  assert.equal(finRes.data.summary.invalidCount, 0);
  assert.equal(finRes.data.summary.enrichedCount, ENRICH_MATCH_COUNT); // all 5,000 matched (row 1 kept primary instansi_asal & filled empty lksdm)
  assert.equal(finRes.data.summary.primaryOnlyCount, PRIMARY_COUNT - ENRICH_MATCH_COUNT); // 7,500
  assert.equal(finRes.data.summary.enrichmentOrphanSkippedCount, ENRICH_ORPHAN_COUNT); // 100
  assert.equal(finRes.data.canCommit, true);

  // Verify paginated search works for leading-zero NIP
  const pageSearch = call('getImportPreviewPage', { importId, page: 1, pageSize: 10, search: '001234567890123456' }, adminToken);
  assert.equal(pageSearch.success, true);
  assert.equal(pageSearch.data.items.length, 1);
  assert.equal(pageSearch.data.items[0].incomingValues.nip, '001234567890123456');
  assert.equal(pageSearch.data.items[0].incomingValues.instansi_asal, 'EKS_LIPI_0');
  assert.equal(pageSearch.data.items[0].incomingValues.nama, 'Pegawai Dummy 0');

  // Verify row 1 kept primary instansi_asal
  const row1Search = call('getImportPreviewPage', { importId, page: 1, pageSize: 10, search: makeDummyNip(1) }, adminToken);
  assert.equal(row1Search.data.items[0].incomingValues.instansi_asal, 'ASAL_UTAMA_TETAP');
  assert.equal(row1Search.data.items[0].incomingValues.lksdm, '2'); // empty lksdm filled from enrichment!

  // Commit all 12,500 rows
  const commitRes = call('importCommit', { importId, confirmOverwriteNotes: 'Dummy 12.5k + 5k enrich' }, adminToken);
  assert.equal(commitRes.success, true);
  assert.equal(commitRes.data.inserted, PRIMARY_COUNT);
  assert.equal(commitRes.data.status, 'COMMITTED');

  // Verify staging cleaned completely
  const stagingRemaining = ctx.dbReadStagingRecords(importId);
  assert.equal(stagingRemaining.length, 0);

  // Verify Fase 5 Master Pegawai lookup reads leading-zero NIP & enriched data cleanly
  const lookup0 = call('searchPegawaiByNip', { nip: '001234567890123456' }, adminToken);
  assert.equal(lookup0.success, true);
  assert.equal(lookup0.data.found, true);
  assert.equal(lookup0.data.pegawai.nip, '001234567890123456');
  assert.equal(lookup0.data.pegawai.instansi_asal, 'EKS_LIPI_0');
  assert.equal(lookup0.data.pegawai.nama, 'Pegawai Dummy 0');

  // Verify row 12,499 (PRIMARY-only) exists cleanly with empty instansi_asal
  const lookupLast = call('searchPegawaiByNip', { nip: makeDummyNip(12499) }, adminToken);
  assert.equal(lookupLast.success, true);
  assert.equal(lookupLast.data.pegawai.instansi_asal, '');
  assert.equal(lookupLast.data.pegawai.nama, 'Pegawai Dummy 12499');

  // Verify orphan NIP was NOT inserted
  const lookupOrphan = call('searchPegawaiByNip', { nip: '199901012020005050' }, adminToken);
  assert.equal(lookupOrphan.success, true);
  assert.equal(lookupOrphan.data.found, false);

  // Verify canonical sheet count unchanged (17 canonical + 1 hidden temp _IMPORT_STAGING_CHUNKS)
  assert.equal(ctx.getDbSheetNamesOrdered().length, 17);
  assert.ok(sheets.has('_IMPORT_STAGING_CHUNKS'));
});

test('6.L-2: Cancel mid-upload clears staging chunks cleanly and Script_API classifies HTTP 400 / timeout / network errors clearly', async () => {
  const { ctx, call, login } = makeHarness();
  const adminToken = login('admin.data1');

  const initRes = call('importInitBatch', {
    processType: 'PEGAWAI',
    sourcesMeta: [{
      sourceId: 'S1', sourceRole: 'PEGAWAI_EXCEL', sourceMode: 'PRIMARY',
      fileName: 'cancel_test.xlsx', sheetName: 'S1', headerRow: 1,
      headers: ['NIP', 'NAMA'], totalDataRows: 100
    }],
    mappings: { S1: { NIP: 'nip', NAMA: 'nama' } }
  }, adminToken);
  assert.equal(initRes.success, true);
  const id = initRes.data.importId;

  call('importUploadChunk', {
    importId: id, sourceId: 'S1', chunkIndex: 0, totalChunks: 2,
    rows: [{ excelRowNumber: 2, values: { NIP: '198501012010011001', NAMA: 'Dummy Cancel' } }]
  }, adminToken);
  assert.ok(ctx.dbReadStagingRecords(id, 'CHUNK').length === 1);

  const cancelRes = call('cancelImportBatch', { importId: id }, adminToken);
  assert.equal(cancelRes.success, true);
  assert.equal(ctx.dbReadStagingRecords(id).length, 0);

  // Test Script_API error classification
  const apiSrc = read('src/frontend/scripts/Script_API.html').replace(/<\/?script[^>]*>/gi, '');
  let failHandlerMsg = '';
  const apiCtx = vm.createContext({
    console: { error() {} },
    google: {
      script: {
        run: {
          withSuccessHandler() { return this; },
          withFailureHandler(fn) { this._fail = fn; return this; },
          apiRequest() { this._fail(new Error(failHandlerMsg)); }
        }
      }
    }
  });
  apiCtx.window = apiCtx;
  vm.runInContext(apiSrc, apiCtx);

  failHandlerMsg = 'Failed to load resource: the server responded with a status of 400 ()';
  await assert.rejects(() => apiCtx.MukesraAPI.request('importPreview', {}), (e) => e.code === 'VALIDATION_ERROR' && /HTTP 400/i.test(e.message));

  failHandlerMsg = 'Exceeded maximum execution time';
  await assert.rejects(() => apiCtx.MukesraAPI.request('importCommit', {}), (e) => /batas waktu|timeout/i.test(e.message));

  failHandlerMsg = 'net::ERR_INTERNET_DISCONNECTED';
  await assert.rejects(() => apiCtx.MukesraAPI.request('getImportHistory', {}), (e) => /jaringan/i.test(e.message));
});
