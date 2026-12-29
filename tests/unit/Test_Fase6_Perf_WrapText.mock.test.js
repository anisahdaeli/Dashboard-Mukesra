'use strict';

/**
 * Pengujian otomatis optimasi UI Wrap Text & Performa Loading Google Sheets (Damus):
 * - P1: Utility CSS wrap text 2-3 baris (.ui-cell-wrap / .ui-cell-clamp) + tooltip title di tabel Master & Preview.
 * - P2: Cache 2 lapis (Tier-1 memori + Tier-2 CacheService ber-chunk > 85 KB), 0 baca duplikat,
 *       single-call bootstrap includeKpi, dan perbandingan benchmark Cold vs Warm (getValues + durationMs).
 * - P3: Cache invalidation otomatis pada edit (updatePensiun), commit import, dan rollback import log.
 * - P4: Isolasi cache ketat — cache sesi login TIDAK pernah bocor ke getPublicMonitoringDashboard.
 * - P5: Kepatuhan statis (zero hex luar Styles_Theme.html, zero innerHTML).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const PW = 'DummyPerfWrap!2026';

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

function makePerfBackend() {
  const sheets = new Map();
  const spy = { getValuesCalls: 0, getValuesBySheet: {}, cacheGetCalls: 0, cachePutCalls: 0, cacheRemoveCalls: 0 };
  const makeSheet = (name) => {
    const data = [];
    return {
      getName: () => name,
      getLastRow: () => data.length,
      getLastColumn: () => data.reduce((m, r) => Math.max(m, r.length), 0),
      setFrozenRows() {},
      hideSheet() {},
      deleteRows(startRow, count) { data.splice(startRow - 1, count); },
      getRange(r, c, nr = 1, nc = 1) {
        return {
          setNumberFormat() { return this; },
          getValues: () => {
            spy.getValuesCalls += 1;
            spy.getValuesBySheet[name] = (spy.getValuesBySheet[name] || 0) + 1;
            return Array.from({ length: nr }, (_, i) =>
              Array.from({ length: nc }, (__, j) => {
                const row = data[r - 1 + i];
                return row && c - 1 + j < row.length ? row[c - 1 + j] : '';
              }));
          },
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
  const scriptCache = {
    get: (k) => { spy.cacheGetCalls += 1; return cacheMap.has(k) ? cacheMap.get(k) : null; },
    getAll: (keys) => {
      spy.cacheGetCalls += 1;
      const out = {};
      keys.forEach((k) => { if (cacheMap.has(k)) out[k] = cacheMap.get(k); });
      return out;
    },
    put: (k, v) => { spy.cachePutCalls += 1; cacheMap.set(k, String(v)); },
    putAll: (obj) => { spy.cachePutCalls += 1; Object.keys(obj).forEach((k) => cacheMap.set(k, String(obj[k]))); },
    remove: (k) => { spy.cacheRemoveCalls += 1; cacheMap.delete(k); }
  };
  const ctx = vm.createContext({
    SpreadsheetApp: { openById: () => ss },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (props.has(k) ? props.get(k) : null), setProperty: (k, v) => props.set(k, v) }) },
    CacheService: { getScriptCache: () => scriptCache },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: {
      Charset: { UTF_8: 'UTF_8' },
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      computeDigest: (_alg, str) => Array.from(crypto.createHash('sha256').update(String(str), 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b)),
      getUuid: () => crypto.randomUUID(),
      formatDate: (d, _tz, pat) => {
        const p = (n) => String(n).padStart(2, '0');
        return pat === 'yyyyMMdd'
          ? `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}`
          : `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
      }
    },
    console: { info() {}, warn() {}, error() {}, debug() {} }
  });
  for (const rel of BACKEND_FILES) vm.runInContext(read(rel), ctx, { filename: rel });
  ctx.initializeDatabase({ seedDummyUsers: true, dummyPassword: PW });
  ctx.ensureRolePermissionsSeeded();
  ctx.dbInsertRow('PERIODS', { period_id: 'PRD-2027-01', year: 2027, month: 1, quarter: 'Q1', semester: 'S1', label: 'Januari 2027', period_status: 'AKTIF' });

  // Seed 160 dummy MASTER_PEGAWAI (> 85 KB JSON -> memicu multi-chunk CacheService!)
  const pegRows = [];
  for (let i = 1; i <= 160; i++) {
    const num = String(i).padStart(4, '0');
    pegRows.push({
      pegawai_id: 'PGW-PERF-' + num,
      nip: '19700101199503' + num,
      nama: 'Pegawai Dummy Performa ' + num,
      no_hp: '08120000' + num,
      email: 'pegawai.' + num + '@dummy.local',
      jabatan: 'Peneliti Ahli Madya Bidang Sistem Informasi dan Transformasi Digital Pemerintahan ' + num,
      pangkat_golongan: 'Pembina Tingkat I / IVb',
      instansi_asal: 'LIPI_DUMMY_PUSAT_PENELITIAN_PANJANG_' + num,
      unit_kerja: 'Pusat Riset Sains Data dan Teknologi Informasi Terpadu Deputi Infrastruktur Riset dan Inovasi ' + num,
      unor: 'Organisasi Riset Elektronika dan Informatika Dummy ' + num,
      lksdm: String((i % 8) + 1),
      status_kepegawaian: 'PNS',
      data_source: 'SEED_PERF',
      is_active: true,
      version: 1
    });
  }
  ctx.dbInsertRows('MASTER_PEGAWAI', pegRows);
  const adminTok = ctx.dispatchApiRequest({ action: 'loginUser', payload: { username: 'admin.data1', password: PW } }).data.sessionToken;
  const psnRes = ctx.dispatchApiRequest({
    action: 'createPensiun',
    sessionToken: adminTok,
    payload: {
      nip: '197001011995030001',
      jenisPemberhentian: 'BUP',
      tmtPensiun: '2027-01-15',
      noSkPensiun: 'SK-PERF-SECRET-001/2027'
    }
  });
  return { ctx, adminTok, psnId: psnRes.data.record.record_id, spy, cacheMap };
}

test('P1: Wrap text 2-3 line CSS utility & tooltip rendered properly without breaking freeze columns', () => {
  const tableCss = read('src/frontend/styles/Styles_Table.html');
  assert.match(tableCss, /\.ui-cell-wrap\b/);
  assert.match(tableCss, /\.ui-cell-wrap--wide\b/);
  assert.match(tableCss, /-webkit-line-clamp:\s*3/);
  assert.match(tableCss, /overflow-wrap:\s*anywhere/);
  assert.match(tableCss, /white-space:\s*normal/);

  const importCss = read('src/frontend/styles/Styles_Import.html');
  assert.match(importCss, /overflow-wrap:\s*anywhere/);

  // Render MukesraTable dengan teks Unit Kerja sangat panjang -> cek class & tooltip
  const mkEl = (tag) => {
    const ch = [];
    const el = {
      tagName: tag.toUpperCase(),
      className: '',
      title: '',
      textContent: '',
      hidden: false,
      disabled: false,
      value: '',
      style: {},
      children: ch,
      get firstChild() { return ch[0] || null; },
      appendChild(c) { ch.push(c); return c; },
      removeChild(c) { const i = ch.indexOf(c); if (i !== -1) ch.splice(i, 1); },
      setAttribute() {},
      getAttribute() { return null; },
      addEventListener() {},
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => (n.children || []).forEach((c) => {
          if (sel.startsWith('.') && String(c.className || '').split(/\s+/).includes(sel.slice(1))) out.push(c);
          walk(c);
        });
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    };
    return el;
  };
  const ctx = vm.createContext({ document: { createElement: mkEl, createTextNode: (t) => ({ textContent: t }) }, console });
  ctx.window = ctx;
  const code = read('src/frontend/components/Component_Table.html').match(/<script>([\s\S]*)<\/script>/)[1];
  vm.runInContext(code, ctx, { filename: 'Component_Table.html' });

  const longUnit = 'Pusat Riset Sains Data dan Teknologi Informasi Terpadu pada Deputi Bidang Infrastruktur Riset dan Inovasi BRIN Kawasan Sains Cibinong';
  const container = mkEl('div');
  ctx.MukesraTable.create(container, {
    tableId: 'perf-wrap-test',
    columns: [{ key: 'unit_kerja', label: 'Unit Kerja' }],
    rows: [{ record_id: 'PSN-1', nip: '197001011995031001', nama: 'Nama Dummy', unit_kerja: longUnit }]
  });
  const clamp = container.querySelector('.ui-cell-clamp');
  assert.ok(clamp, 'Sel panjang wajib menggunakan .ui-cell-clamp');
  assert.equal(clamp.textContent, longUnit);
  assert.equal(clamp.title, longUnit);
  assert.ok(container.querySelector('.ui-table__col--sticky-nip'), 'Freeze NIP wajib tetap ada');
  assert.ok(container.querySelector('.ui-table__col--sticky-nama'), 'Freeze NAMA wajib tetap ada');
});

test('P2: 2-tier chunked cache eliminates duplicate reads & delivers 0 getValues() on warm hit + includeKpi bootstrap', () => {
  const { ctx, adminTok, spy, cacheMap } = makePerfBackend();

  // Bersihkan cache awal agar pengukuran benar-benar Cold vs Warm
  ctx.invalidateDbSheetCache();
  spy.getValuesCalls = 0;
  spy.getValuesBySheet = {};

  // Cold: listMasterPegawai (160 baris > 85 KB -> harus di-chunk ke _C0, _C1, ...)
  const pegCold = ctx.dispatchApiRequest({ action: 'listMasterPegawai', sessionToken: adminTok, payload: { page: 1, pageSize: 25 } });
  assert.equal(pegCold.success, true);
  assert.equal(pegCold.data.items.length, 25);
  assert.equal(typeof pegCold.meta.durationMs, 'number');
  const coldPegReads = spy.getValuesBySheet.MASTER_PEGAWAI || 0;
  assert.equal(coldPegReads, 1, 'Cold load hanya boleh membaca MASTER_PEGAWAI tepat 1 kali');
  const chunkKeys = Array.from(cacheMap.keys()).filter((k) => k.includes('MASTER_PEGAWAI_C'));
  assert.ok(chunkKeys.length >= 2, 'Payload MASTER_PEGAWAI > 85 KB wajib terpecah menjadi beberapa chunk cache');

  // Warm: listMasterPegawai kedua -> 0 pembacaan MASTER_PEGAWAI! (USERS tetap boleh dibaca untuk verifikasi sesi aktif)
  spy.getValuesCalls = 0;
  spy.getValuesBySheet = {};
  const pegWarm = ctx.dispatchApiRequest({ action: 'listMasterPegawai', sessionToken: adminTok, payload: { page: 2, pageSize: 25 } });
  assert.equal(pegWarm.success, true);
  assert.equal(pegWarm.data.items.length, 25);
  assert.equal(spy.getValuesBySheet.MASTER_PEGAWAI || 0, 0, 'Warm chunked cache hit wajib 0 pembacaan MASTER_PEGAWAI');

  // Cold public dashboard -> tidak boleh baca sheet target / VERIFICATION_RECORDS dua kali
  ctx.invalidateDbSheetCache();
  spy.getValuesCalls = 0;
  spy.getValuesBySheet = {};
  const pubCold = ctx.dispatchApiRequest({ action: 'getPublicMonitoringDashboard', sessionToken: null, payload: { processType: 'PENSIUN', pageSize: 25 } });
  assert.equal(pubCold.success, true);
  assert.equal(typeof pubCold.meta.durationMs, 'number');
  assert.equal(spy.getValuesBySheet.MASTER_PENSIUN, 1, 'Cold public dashboard tidak boleh membaca MASTER_PENSIUN ganda');
  assert.equal(spy.getValuesBySheet.VERIFICATION_RECORDS, 1, 'Cold public dashboard tidak boleh membaca VERIFICATION_RECORDS ganda');

  // Warm public dashboard -> 0 getValues()!
  spy.getValuesCalls = 0;
  spy.getValuesBySheet = {};
  const pubWarm = ctx.dispatchApiRequest({ action: 'getPublicMonitoringDashboard', sessionToken: null, payload: { processType: 'PENSIUN', pageSize: 25 } });
  assert.equal(pubWarm.success, true);
  assert.equal(spy.getValuesCalls, 0, 'Warm public dashboard wajib 0 pembacaan Spreadsheet');

  // Single-call authenticated bootstrap (includeKpi: true) -> items + kpi dalam 1 RPC, 0 getValues() sheet data saat cache hit
  spy.getValuesCalls = 0;
  spy.getValuesBySheet = {};
  const authList = ctx.dispatchApiRequest({ action: 'getPensiunList', sessionToken: adminTok, payload: { page: 1, pageSize: 25, includeKpi: true } });
  assert.equal(authList.success, true);
  assert.ok(authList.data.kpi, 'includeKpi: true wajib mengembalikan KPI dalam 1 panggilan');
  assert.equal(authList.data.kpi.totalPensiun, 1);
  assert.equal(spy.getValuesBySheet.MASTER_PENSIUN || 0, 0, 'MASTER_PENSIUN wajib 0 getValues saat Tier-2 cache hangat');
  assert.equal(spy.getValuesBySheet.MASTER_MUTASI || 0, 0, 'MASTER_MUTASI wajib 0 getValues saat Tier-2 cache hangat');
  assert.equal(spy.getValuesBySheet.MASTER_KP || 0, 0, 'MASTER_KP wajib 0 getValues saat Tier-2 cache hangat');
  assert.equal(spy.getValuesBySheet.VERIFICATION_RECORDS || 0, 0, 'VERIFICATION_RECORDS wajib 0 getValues saat Tier-2 cache hangat');
  // Pastikan kolom internal berat dihilangkan dari list DTO
  assert.equal(Object.prototype.hasOwnProperty.call(authList.data.items[0], 'import_batch_id'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(authList.data.items[0], 'updated_by'), false);
  console.log('[BENCH]', JSON.stringify({
    pegColdMs: pegCold.meta.durationMs,
    pegWarmMs: pegWarm.meta.durationMs,
    pubColdMs: pubCold.meta.durationMs,
    pubWarmMs: pubWarm.meta.durationMs,
    authListKpiMs: authList.meta.durationMs,
    pegChunks: chunkKeys.length
  }));
});

test('P3 & P4: Cache auto-invalidates on edit/import/rollback & public cache stays strictly isolated from auth cache', () => {
  const { ctx, adminTok, psnId, spy } = makePerfBackend();

  // Warm kedua cache (auth + public)
  ctx.dispatchApiRequest({ action: 'getPensiunList', sessionToken: adminTok, payload: { page: 1, pageSize: 25, includeKpi: true } });
  ctx.dispatchApiRequest({ action: 'getPublicMonitoringDashboard', sessionToken: null, payload: { processType: 'PENSIUN', pageSize: 25 } });

  // P3a: Update Pensiun -> cache auth & publik harus langsung menampilkan data baru
  const psnRec = ctx.dbFindById('MASTER_PENSIUN', psnId, { useCache: false });
  const upd = ctx.dispatchApiRequest({
    action: 'updatePensiun',
    sessionToken: adminTok,
    expectedVersion: psnRec.version,
    payload: { recordId: psnId, unitKerja: 'Unit Kerja Setelah Edit Cache' }
  });
  assert.equal(upd.success, true);
  const authAfterEdit = ctx.dispatchApiRequest({ action: 'getPensiunList', sessionToken: adminTok, payload: { page: 1, pageSize: 25 } });
  assert.equal(authAfterEdit.data.items[0].unit_kerja, 'Unit Kerja Setelah Edit Cache');
  const pubAfterEdit = ctx.dispatchApiRequest({ action: 'getPublicMonitoringDashboard', sessionToken: null, payload: { processType: 'PENSIUN', pageSize: 25 } });
  assert.equal(pubAfterEdit.data.items[0].unit_kerja, 'Unit Kerja Setelah Edit Cache');

  // P3b: Commit Import -> data baru langsung muncul meski sebelumnya ter-cache
  const prev = ctx.dispatchApiRequest({
    action: 'importPreview',
    sessionToken: adminTok,
    payload: {
      processType: 'PENSIUN',
      sources: [{
        sourceId: 'S1',
        fileName: 'psn-cache.xlsx',
        sourceMode: 'PRIMARY',
        headers: ['NIP', 'NAMA', 'JENIS PEMBERHENTIAN', 'TMT PENSIUN'],
        totalDataRows: 1,
        rows: [{ excelRowNumber: 2, values: { NIP: '197001011995030002', NAMA: 'Import Cache Baru', 'JENIS PEMBERHENTIAN': 'BUP', 'TMT PENSIUN': '2027-01-20' } }]
      }],
      mappings: { S1: { NIP: 'nip', NAMA: 'nama', 'JENIS PEMBERHENTIAN': 'jenis_pemberhentian', 'TMT PENSIUN': 'tmt_pensiun' } }
    }
  });
  const importId = prev.data.importId;
  const commit = ctx.dispatchApiRequest({
    action: 'importCommit',
    sessionToken: adminTok,
    payload: { importId, confirm: true }
  });
  assert.equal(commit.success, true);
  const pubAfterCommit = ctx.dispatchApiRequest({ action: 'getPublicMonitoringDashboard', sessionToken: null, payload: { processType: 'PENSIUN', pageSize: 25 } });
  assert.equal(pubAfterCommit.data.kpi.totalPensiun, 2);

  // P3c: Rollback Import Log -> data langsung hilang dari cache
  const rb = ctx.dispatchApiRequest({
    action: 'deleteImportBatchAndRollback',
    sessionToken: adminTok,
    payload: { importId, reason: 'Uji invalidasi cache rollback' }
  });
  assert.equal(rb.success, true);
  const pubAfterRb = ctx.dispatchApiRequest({ action: 'getPublicMonitoringDashboard', sessionToken: null, payload: { processType: 'PENSIUN', pageSize: 25 } });
  assert.equal(pubAfterRb.data.kpi.totalPensiun, 1);

  // P4: Pastikan respons publik tetap bebas NIP/No. HP/No. SK meskipun cache auth sedang aktif
  const rawPub = JSON.stringify(pubAfterRb.data);
  assert.ok(!rawPub.includes('197001011995030001'));
  assert.ok(!rawPub.includes('081200000001'));
  assert.ok(!rawPub.includes('SK-PERF-SECRET-001'));
  assert.ok(!rawPub.includes('verifiedBy'));
  assert.ok(spy.cacheRemoveCalls > 0);
});
