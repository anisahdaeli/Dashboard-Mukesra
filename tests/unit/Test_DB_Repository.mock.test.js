'use strict';

/**
 * Unit & integration test runtime JS mock lokal untuk Modul 2.3:
 *   - src/backend/database/DB_Repository.gs
 *   - Integrasi seluruh 10 file *.gs backend (Fase 1 + Modul 2.1–2.3)
 *
 * Zero-dependency (node:test, node:assert/strict, node:vm, node:crypto, node:fs, node:path).
 * Dijalankan dari root repo:
 *   node --test tests/unit/Test_DB_Repository.mock.test.js
 */

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = path.resolve(__dirname, '..', '..');
const FILE_MAP = {
  'Code.gs': path.join(ROOT_DIR, 'src', 'backend', 'core', 'Code.gs'),
  'App_Response.gs': path.join(ROOT_DIR, 'src', 'backend', 'core', 'App_Response.gs'),
  'App_Router.gs': path.join(ROOT_DIR, 'src', 'backend', 'core', 'App_Router.gs'),
  'App_Constants.gs': path.join(ROOT_DIR, 'src', 'backend', 'core', 'App_Constants.gs'),
  'App_Config.gs': path.join(ROOT_DIR, 'src', 'backend', 'core', 'App_Config.gs'),
  'App_Validator.gs': path.join(ROOT_DIR, 'src', 'backend', 'core', 'App_Validator.gs'),
  'DB_Config.gs': path.join(ROOT_DIR, 'src', 'backend', 'database', 'DB_Config.gs'),
  'DB_Schema.gs': path.join(ROOT_DIR, 'src', 'backend', 'database', 'DB_Schema.gs'),
  'DB_Initializer.gs': path.join(ROOT_DIR, 'src', 'backend', 'database', 'DB_Initializer.gs'),
  'DB_Repository.gs': path.join(ROOT_DIR, 'src', 'backend', 'database', 'DB_Repository.gs')
};

const ALL_FILES = Object.keys(FILE_MAP);
const SOURCES = Object.fromEntries(
  ALL_FILES.map((name) => [name, fs.readFileSync(FILE_MAP[name], 'utf8')])
);

function toHost(value) {
  return JSON.parse(JSON.stringify(value));
}

function formatDateWib(date, pattern) {
  assert.equal(Object.prototype.toString.call(date), '[object Date]');
  const wibMs = date.getTime() + 7 * 60 * 60 * 1000;
  const d = new Date(wibMs);
  const pad = (n) => String(n).padStart(2, '0');
  const yyyy = String(d.getUTCFullYear());
  const MM = pad(d.getUTCMonth() + 1);
  const dd = pad(d.getUTCDate());
  const HH = pad(d.getUTCHours());
  const mm = pad(d.getUTCMinutes());
  const ss = pad(d.getUTCSeconds());
  if (pattern === 'yyyyMMdd') return `${yyyy}${MM}${dd}`;
  if (pattern === "yyyy-MM-dd'T'HH:mm:ss'+07:00'") return `${yyyy}-${MM}-${dd}T${HH}:${mm}:${ss}+07:00`;
  throw new Error(`Unsupported pattern: ${pattern}`);
}

function createSpySheet(name) {
  const grid = [];
  const formats = {};
  let frozenRows = 0;
  const spy = { getValuesCalls: 0, setValuesCalls: 0, setNumberFormatCalls: 0 };

  function ensureCell(r, c) {
    while (grid.length <= r) grid.push([]);
    while (grid[r].length <= c) grid[r].push('');
  }

  return {
    _name: name,
    _grid: grid,
    _formats: formats,
    _spy: spy,
    getFrozenRows() { return frozenRows; },
    setFrozenRows(n) { frozenRows = n; },
    getMaxRows() { return Math.max(grid.length, 20); },
    getLastRow() { return grid.length; },
    getLastColumn() {
      let max = 0;
      for (const row of grid) if (row.length > max) max = row.length;
      return max;
    },
    getRange(row, col, numRows = 1, numCols = 1) {
      return {
        getValues() {
          spy.getValuesCalls += 1;
          const out = [];
          for (let r = 0; r < numRows; r++) {
            const line = [];
            for (let c = 0; c < numCols; c++) {
              const rr = row - 1 + r;
              const cc = col - 1 + c;
              line.push((grid[rr] && grid[rr][cc] !== undefined) ? grid[rr][cc] : '');
            }
            out.push(line);
          }
          return out;
        },
        setValues(values) {
          spy.setValuesCalls += 1;
          for (let r = 0; r < values.length; r++) {
            for (let c = 0; c < values[r].length; c++) {
              ensureCell(row - 1 + r, col - 1 + c);
              grid[row - 1 + r][col - 1 + c] = values[r][c];
            }
          }
          return this;
        },
        setNumberFormat(fmt) {
          spy.setNumberFormatCalls += 1;
          for (let c = 0; c < numCols; c++) {
            formats[col + c] = fmt;
          }
          return this;
        }
      };
    }
  };
}

function createRepoContext(options = {}) {
  const props = {
    APP_ENV: 'DEV',
    DB_SPREADSHEET_ID: '1DummyRepoSheetId',
    DEV_DUMMY_SEED_PASSWORD: 'DummyRepoPassword!1',
    ...(options.properties || {})
  };
  const sheets = {};
  const spreadsheet = {
    _sheets: sheets,
    getSheetByName(name) {
      return Object.prototype.hasOwnProperty.call(sheets, name) ? sheets[name] : null;
    },
    insertSheet(name) {
      const sheet = createSpySheet(name);
      sheets[name] = sheet;
      return sheet;
    }
  };

  const cacheStore = {};
  const cacheSpy = { getCalls: 0, putCalls: 0, removeCalls: 0 };
  const scriptCache = {
    get(key) {
      cacheSpy.getCalls += 1;
      return Object.prototype.hasOwnProperty.call(cacheStore, key) ? cacheStore[key] : null;
    },
    put(key, val) {
      cacheSpy.putCalls += 1;
      cacheStore[key] = val;
    },
    remove(key) {
      cacheSpy.removeCalls += 1;
      delete cacheStore[key];
    }
  };

  let uuidCounter = 0;
  const sandbox = {
    PropertiesService: {
      getScriptProperties() {
        return {
          getProperty(k) { return Object.prototype.hasOwnProperty.call(props, k) ? props[k] : null; },
          setProperty(k, v) { props[k] = String(v); },
          setProperties(o) { Object.assign(props, o); }
        };
      }
    },
    SpreadsheetApp: { openById() { return spreadsheet; } },
    CacheService: { getScriptCache() { return scriptCache; } },
    LockService: {
      getScriptLock() {
        return {
          waitLock() {},
          tryLock() { return true; },
          releaseLock() {}
        };
      }
    },
    Utilities: {
      DigestAlgorithm: Object.freeze({ SHA_256: 'SHA_256' }),
      Charset: Object.freeze({ UTF_8: 'UTF_8' }),
      computeDigest(algo, input) {
        const buf = crypto.createHash('sha256').update(String(input), 'utf8').digest();
        return Array.from(buf, (b) => (b > 127 ? b - 256 : b));
      },
      formatDate(date, tz, fmt) { return formatDateWib(date, fmt); },
      getUuid() {
        uuidCounter += 1;
        return `abcdef12-3456-4000-8000-${String(uuidCounter).padStart(12, '0')}`;
      }
    },
    HtmlService: {
      XFrameOptionsMode: Object.freeze({ DEFAULT: 'DEFAULT', ALLOWALL: 'ALLOWALL' }),
      createTemplateFromFile() { return { evaluate() { return this; }, setTitle() { return this; }, addMetaTag() { return this; }, setXFrameOptionsMode() { return this; } }; },
      createHtmlOutputFromFile() { return { getContent() { return ''; } }; },
      createHtmlOutput(html) { return { getContent() { return html; }, setTitle() { return this; }, addMetaTag() { return this; }, setXFrameOptionsMode() { return this; } }; }
    },
    console: { error() {}, log() {}, warn() {}, info() {} }
  };

  const context = vm.createContext(sandbox);
  for (const name of ALL_FILES) {
    vm.runInContext(SOURCES[name], context, { filename: name });
  }

  context.initializeDatabase({
    seedReferences: options.seedReferences !== false,
    seedDummyUsers: options.seedDummyUsers === true
  });

  // Reset spy setelah inisialisasi agar hanya mengukur operasi repository.
  for (const s of Object.values(sheets)) {
    s._spy.getValuesCalls = 0;
    s._spy.setValuesCalls = 0;
    s._spy.setNumberFormatCalls = 0;
  }

  return { context, spreadsheet, cacheStore, cacheSpy };
}

describe('TC-DB-2.3-02 — Unit & Integration Test Mock (Modul 2.3 DB_Repository)', () => {
  describe('Grup A — Batch Insert, Read, & Plain Text (@)', () => {
    it('A1: dbInsertRows menulis batch 1 kali setValues dan menjaga digit nol NIP/no_hp/lksdm', () => {
      const { context, spreadsheet } = createRepoContext();
      const ts = '2026-12-23T22:40:00+07:00';

      const res = toHost(context.dbInsertRows('MASTER_PEGAWAI', [
        { pegawai_id: 'PGW-000001', nip: '007001011995031000', nama: 'Pegawai Dummy A', no_hp: '081200000001', lksdm: '1', created_at: ts, created_by: 'admin.data1', updated_at: ts, updated_by: 'admin.data1' },
        { pegawai_id: 'PGW-000002', nip: '198002022005012002', nama: 'Pegawai Dummy B', no_hp: '081200000002', lksdm: '2', created_at: ts, created_by: 'admin.data1', updated_at: ts, updated_by: 'admin.data1' }
      ]));

      assert.equal(res.insertedCount, 2);
      assert.equal(spreadsheet.getSheetByName('MASTER_PEGAWAI')._spy.setValuesCalls, 1);

      const found = toHost(context.dbFindById('MASTER_PEGAWAI', 'PGW-000001'));
      assert.equal(found.nip, '007001011995031000');
      assert.equal(found.no_hp, '081200000001');
      assert.equal(found.lksdm, '1');

      const byNip = toHost(context.dbFindByField('MASTER_PEGAWAI', 'nip', '007001011995031000'));
      assert.equal(byNip.length, 1);

      const statusItem = toHost(context.dbFindById('STATUS_REFERENCE', { category: 'RECORD_STATUS', code: 'FINAL' }));
      assert.equal(statusItem.label, 'Final');

      const one = toHost(context.dbFindOne('MASTER_PEGAWAI', { nama: 'Pegawai Dummy B' }));
      assert.equal(one.pegawai_id, 'PGW-000002');
    });
  });

  describe('Grup B — Filter, Search (Non-Sensitif), Sort, & Pagination', () => {
    it('B1: dbQuery mendukung filter IN, search tanpa menelusuri password_hash/salt, sorting, dan pagination', () => {
      const { context } = createRepoContext({ seedDummyUsers: true });

      const q1 = toHost(context.dbQuery('USERS', {
        filters: { role_code: ['ADMIN', 'TIM_MUKESRA'], status: 'AKTIF' },
        sortBy: 'username',
        sortDir: 'asc',
        page: 1,
        pageSize: 3,
        stripSensitive: true
      }));
      assert.equal(q1.totalItems, 5);
      assert.equal(q1.items.length, 3);
      assert.equal(q1.meta.pagination.totalPages, 2);
      assert.equal(Object.prototype.hasOwnProperty.call(q1.items[0], 'password_hash'), false);

      // Pastikan pencarian tidak pernah cocok dengan password_hash/password_salt.
      const anyUser = toHost(context.dbFindById('USERS', 'USR-001'));
      const hashFragment = anyUser.password_hash.slice(0, 12);
      const leakedSearch = toHost(context.dbQuery('USERS', { search: hashFragment }));
      assert.equal(leakedSearch.totalItems, 0);
    });
  });

  describe('Grup C — Single & Batch Update + Validasi Kolom', () => {
    it('C1: dbUpdateRow menolak ubah PK dan kolom tak dikenal; dbBatchUpdateRows menulis 1 kali setValues', () => {
      const { context, spreadsheet } = createRepoContext();
      const ts = '2026-12-23T22:40:00+07:00';
      context.dbInsertRows('MASTER_PENSIUN', [
        { record_id: 'PSN-202701-0001', nip: '197001011995031001', nama: 'Dummy 1', jenis_pemberhentian: 'BUP', tmt_pensiun: '2027-01-01', period_id: 'PRD-2027-01', created_at: ts, created_by: 'admin', updated_at: ts, updated_by: 'admin' },
        { record_id: 'PSN-202701-0002', nip: '197001011995031002', nama: 'Dummy 2', jenis_pemberhentian: 'BUP', tmt_pensiun: '2027-01-01', period_id: 'PRD-2027-01', created_at: ts, created_by: 'admin', updated_at: ts, updated_by: 'admin' },
        { record_id: 'PSN-202701-0003', nip: '197001011995031003', nama: 'Dummy 3', jenis_pemberhentian: 'BUP', tmt_pensiun: '2027-01-01', period_id: 'PRD-2027-01', created_at: ts, created_by: 'admin', updated_at: ts, updated_by: 'admin' }
      ]);

      const sheet = spreadsheet.getSheetByName('MASTER_PENSIUN');
      sheet._spy.getValuesCalls = 0;
      sheet._spy.setValuesCalls = 0;

      assert.throws(
        () => context.dbUpdateRow('MASTER_PENSIUN', 'PSN-202701-0001', { record_id: 'NEW_ID' }),
        (err) => err.code === 'VALIDATION_ERROR'
      );
      assert.throws(
        () => context.dbUpdateRow('MASTER_PENSIUN', 'PSN-202701-0001', { kolom_fiktif: 'x' }),
        (err) => err.code === 'VALIDATION_ERROR'
      );

      const batchRes = toHost(context.dbBatchUpdateRows('MASTER_PENSIUN', [
        { id: 'PSN-202701-0001', patch: { keterangan: 'Update 1', version: 2 } },
        { id: 'PSN-202701-0002', patch: { keterangan: 'Update 2', version: 2 } },
        { id: 'PSN-202701-0003', patch: { keterangan: 'Update 3', version: 2 } }
      ]));
      assert.equal(batchRes.updatedCount, 3);
      assert.equal(sheet._spy.getValuesCalls, 1);
      assert.equal(sheet._spy.setValuesCalls, 1);
      assert.equal(toHost(context.dbFindById('MASTER_PENSIUN', 'PSN-202701-0002')).keterangan, 'Update 2');
    });
  });

  describe('Grup D — Soft Delete & Proteksi AUDIT_LOG Append-Only', () => {
    it('D1: dbSoftDeleteRow menonaktifkan tanpa hapus fisik dan AUDIT_LOG menolak update/batch/softDelete', () => {
      const { context, spreadsheet } = createRepoContext({ seedDummyUsers: true });
      const ts = '2026-12-23T22:40:00+07:00';

      context.dbInsertRow('MASTER_PENSIUN', {
        record_id: 'PSN-202701-0099', nip: '197001011995031099', nama: 'Dummy SoftDel',
        jenis_pemberhentian: 'BUP', tmt_pensiun: '2027-01-01', period_id: 'PRD-2027-01',
        created_at: ts, created_by: 'admin', updated_at: ts, updated_by: 'admin'
      });
      const psnDel = toHost(context.dbSoftDeleteRow('MASTER_PENSIUN', 'PSN-202701-0099', { actorUsername: 'admin.data1' }));
      assert.equal(psnDel.record.record_status, 'VOID');
      assert.equal(spreadsheet.getSheetByName('MASTER_PENSIUN').getLastRow(), 2);

      const usrDel = toHost(context.dbSoftDeleteRow('USERS', 'USR-008', { stripSensitive: true }));
      assert.equal(usrDel.record.status, 'NONAKTIF');

      context.dbInsertRow('MASTER_PEGAWAI', {
        pegawai_id: 'PGW-000099', nip: '197001011995031098', nama: 'Dummy Peg',
        created_at: ts, created_by: 'admin', updated_at: ts, updated_by: 'admin'
      });
      assert.equal(toHost(context.dbSoftDeleteRow('MASTER_PEGAWAI', 'PGW-000099')).record.is_active, false);

      context.dbInsertRow('DOCUMENT_RECORDS', {
        document_id: 'DOC-202701-00001', record_id: 'PSN-202701-0099', period_id: 'PRD-2027-01',
        process_type: 'PENSIUN', document_type_code: 'DOC_BMN', storage_type: 'DRIVE_UPLOAD',
        document_url: 'https://drive.google.com/dummy', uploaded_by: 'bmnp.verif1', uploaded_at: ts
      });
      const docDel = toHost(context.dbSoftDeleteRow('DOCUMENT_RECORDS', 'DOC-202701-00001'));
      assert.equal(docDel.record.is_current, false);
      assert.ok(docDel.record.archived_at);

      context.dbInsertRow('AUDIT_LOG', {
        audit_id: 'AUD-20261223-000001', timestamp: ts, actor_username: 'admin.data1',
        actor_role: 'ADMIN', action_type: 'CREATE', entity_type: 'MASTER_PENSIUN'
      });
      assert.throws(() => context.dbUpdateRow('AUDIT_LOG', 'AUD-20261223-000001', { reason: 'ubah' }), (e) => e.code === 'RBAC_FORBIDDEN');
      assert.throws(() => context.dbBatchUpdateRows('AUDIT_LOG', [{ id: 'AUD-20261223-000001', patch: { reason: 'ubah' } }]), (e) => e.code === 'RBAC_FORBIDDEN');
      assert.throws(() => context.dbSoftDeleteRow('AUDIT_LOG', 'AUD-20261223-000001'), (e) => e.code === 'RBAC_FORBIDDEN');
    });
  });

  describe('Grup E — Cache Referensi & Auto-Invalidation', () => {
    it('E1: hit cache pada pembacaan kedua, forceRefresh membaca ulang, dan update menginvalidasi otomatis', () => {
      const { context, spreadsheet, cacheSpy } = createRepoContext();
      const rolesSheet = spreadsheet.getSheetByName('ROLES');

      const r1 = toHost(context.dbGetReferenceTable('ROLES'));
      assert.equal(r1.length, 9);
      assert.equal(rolesSheet._spy.getValuesCalls, 1);

      const r2 = toHost(context.dbGetReferenceTable('ROLES'));
      assert.equal(r2.length, 9);
      assert.equal(rolesSheet._spy.getValuesCalls, 1, 'Pembacaan kedua wajib hit cache');

      context.dbGetReferenceTable('ROLES', { forceRefresh: true });
      assert.equal(rolesSheet._spy.getValuesCalls, 2);

      context.dbGetReferenceTable('CONFIG');
      const removeBefore = cacheSpy.removeCalls;
      context.dbUpdateRow('CONFIG', 'MAX_UPLOAD_MB', { config_value: '10' });
      assert.ok(cacheSpy.removeCalls > removeBefore, 'Update tabel referensi wajib menginvalidasi cache');
    });
  });

  describe('Grup F — Integrasi 10 File *.gs Backend', () => {
    it('F1: seluruh 10 file backend dimuat bersama tanpa konflik global', () => {
      const { context } = createRepoContext({ seedDummyUsers: true });
      const hc = toHost(context.healthCheck());
      assert.equal(hc.success, true);
      assert.equal(hc.data.routerReady, true);

      const activeUsers = toHost(context.dbQuery('USERS', {
        filters: { status: 'AKTIF' },
        page: 1,
        pageSize: 10,
        stripSensitive: true
      }));
      assert.equal(activeUsers.totalItems, 19);
      assert.equal(activeUsers.items.length, 10);
    });
  });
});
