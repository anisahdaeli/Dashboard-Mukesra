'use strict';

/**
 * Unit & integration test runtime JS mock lokal untuk Modul 2.4:
 *   - src/backend/database/DB_Lock.gs
 *   - Helper optimistic version & batch column reader di DB_Repository.gs
 *   - Integrasi seluruh 11 file *.gs backend (Fase 1 + Modul 2.1–2.4)
 *
 * Zero-dependency (node:test, node:assert/strict, node:vm, node:crypto, node:fs, node:path).
 * Dijalankan dari root repo:
 *   node --test tests/unit/Test_DB_Lock.mock.test.js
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
  'DB_Repository.gs': path.join(ROOT_DIR, 'src', 'backend', 'database', 'DB_Repository.gs'),
  'DB_Lock.gs': path.join(ROOT_DIR, 'src', 'backend', 'database', 'DB_Lock.gs')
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

function createLockContext(options = {}) {
  const props = {
    APP_ENV: 'DEV',
    DB_SPREADSHEET_ID: '1DummyLockSheetId',
    DEV_DUMMY_SEED_PASSWORD: 'DummyLockPassword!1',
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
  const scriptCache = {
    get(key) { return Object.prototype.hasOwnProperty.call(cacheStore, key) ? cacheStore[key] : null; },
    put(key, val) { cacheStore[key] = val; },
    remove(key) { delete cacheStore[key]; }
  };

  const lockSpy = {
    getScriptLockCalls: 0,
    waitLockCalls: [],
    releaseLockCalls: 0,
    shouldTimeout: options.shouldTimeout === true
  };

  const lockServiceMock = options.noLockService
    ? undefined
    : {
      getScriptLock() {
        lockSpy.getScriptLockCalls += 1;
        return {
          waitLock(ms) {
            lockSpy.waitLockCalls.push(ms);
            if (lockSpy.shouldTimeout) {
              throw new Error('Lock timeout simulated');
            }
          },
          tryLock(ms) {
            lockSpy.waitLockCalls.push(ms);
            return !lockSpy.shouldTimeout;
          },
          releaseLock() {
            lockSpy.releaseLockCalls += 1;
          }
        };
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
    LockService: lockServiceMock,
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

  if (options.initDb !== false) {
    context.initializeDatabase({
      seedReferences: options.seedReferences !== false,
      seedDummyUsers: options.seedDummyUsers === true
    });
  }

  // Reset spy setelah inisialisasi agar hanya mengukur operasi pengujian Modul 2.4.
  for (const s of Object.values(sheets)) {
    s._spy.getValuesCalls = 0;
    s._spy.setValuesCalls = 0;
    s._spy.setNumberFormatCalls = 0;
  }
  lockSpy.getScriptLockCalls = 0;
  lockSpy.waitLockCalls = [];
  lockSpy.releaseLockCalls = 0;
  lockSpy.shouldTimeout = options.shouldTimeout === true;
  context.resetDbLockState_();

  return { context, spreadsheet, lockSpy, cacheStore };
}

describe('TC-DB-2.4-02 — Unit & Integration Test Mock (Modul 2.4 DB_Lock)', () => {
  describe('Grup A — Script Locking (withDbScriptLock)', () => {
    it('A1: memperoleh & melepas ScriptLock (waitLock 15000) dan menjaga status isDbScriptLockHeld', () => {
      const { context, lockSpy } = createLockContext();
      assert.equal(context.isDbScriptLockHeld(), false);

      let insideHeld = false;
      const result = context.withDbScriptLock(() => {
        insideHeld = context.isDbScriptLockHeld();
        return 'LOCK_OK';
      });

      assert.equal(result, 'LOCK_OK');
      assert.equal(insideHeld, true);
      assert.equal(context.isDbScriptLockHeld(), false);
      assert.deepEqual(lockSpy.waitLockCalls, [15000]);
      assert.equal(lockSpy.releaseLockCalls, 1);
    });

    it('A2: tetap melepas lock & mereset depth ketika callback melempar exception', () => {
      const { context, lockSpy } = createLockContext();
      assert.throws(() => {
        context.withDbScriptLock(() => {
          assert.equal(context.isDbScriptLockHeld(), true);
          throw new Error('BOOM_INSIDE_LOCK');
        });
      }, /BOOM_INSIDE_LOCK/);

      assert.equal(context.isDbScriptLockHeld(), false);
      assert.equal(lockSpy.waitLockCalls.length, 1);
      assert.equal(lockSpy.releaseLockCalls, 1);
    });

    it('A3: re-entrant nested withDbScriptLock tidak double-acquire dan tidak deadlock', () => {
      const { context, lockSpy } = createLockContext();
      const trace = [];

      const out = context.withDbScriptLock(() => {
        trace.push(`outer-start:${context.isDbScriptLockHeld()}`);
        const inner = context.withDbScriptLock(() => {
          trace.push(`inner:${context.isDbScriptLockHeld()}:${lockSpy.releaseLockCalls}`);
          return 42;
        });
        trace.push(`outer-end:${context.isDbScriptLockHeld()}:${lockSpy.releaseLockCalls}`);
        return inner;
      });

      assert.equal(out, 42);
      assert.deepEqual(trace, ['outer-start:true', 'inner:true:0', 'outer-end:true:0']);
      assert.equal(context.isDbScriptLockHeld(), false);
      assert.equal(lockSpy.waitLockCalls.length, 1);
      assert.equal(lockSpy.releaseLockCalls, 1);
    });

    it('A4: lock timeout dan LockService tidak tersedia dipetakan ke INTERNAL_ERROR', () => {
      const timeoutCtx = createLockContext({ initDb: false, shouldTimeout: true });
      assert.throws(
        () => timeoutCtx.context.withDbScriptLock(() => 'NOPE'),
        (err) => err && err.isApiError === true && err.code === 'INTERNAL_ERROR'
      );
      assert.equal(timeoutCtx.context.isDbScriptLockHeld(), false);
      assert.equal(timeoutCtx.lockSpy.releaseLockCalls, 0);

      const noLockCtx = createLockContext({ initDb: false, noLockService: true });
      assert.throws(
        () => noLockCtx.context.withDbScriptLock(() => 'NOPE'),
        (err) => err && err.isApiError === true && err.code === 'INTERNAL_ERROR'
      );
    });
  });

  describe('Grup B — 12 Konvensi ID Unik (docs/DATABASE.md) & Batch Allocation', () => {
    it('B1: menghasilkan seluruh 12 format ID unik persis sesuai docs/DATABASE.md', () => {
      const { context } = createLockContext();
      assert.equal(context.generateDbEntityId('PEGAWAI'), 'PGW-000001');
      assert.equal(context.generateDbEntityId('PENSIUN', { periodId: 'PRD-2027-01' }), 'PSN-202701-0001');
      assert.equal(context.generateDbEntityId('MUTASI', { date: '2027-01-15' }), 'MUT-202701-0001');
      assert.equal(context.generateDbEntityId('KP', { year: 2027, month: 1 }), 'KP-202701-0001');
      assert.equal(
        context.generateDbEntityId('VERIFICATION', { recordId: 'PSN-202701-0001', teamCode: 'BMNP' }),
        'VER-PSN-202701-0001-BMNP'
      );
      assert.equal(context.generateDbEntityId('DOCUMENT', { periodId: 'PRD-2027-01' }), 'DOC-202701-00001');
      assert.equal(context.generateDbEntityId('PERIOD', { year: 2027, month: 1 }), 'PRD-2027-01');
      assert.equal(context.generateDbEntityId('PERIOD', { date: '2027-01-25' }), 'PRD-2027-01');
      assert.equal(context.generateDbEntityId('SNAPSHOT', { periodId: 'PRD-2027-01' }), 'SNP-PRD-2027-01-001');
      assert.equal(context.generateDbEntityId('IMPORT_LOG', { date: '2027-01-05' }), 'IMP-20270105-0001');
      assert.equal(context.generateDbEntityId('AUDIT_LOG', { date: '2027-01-05' }), 'AUD-20270105-000001');
      assert.equal(context.generateDbEntityId('NOTIFICATION', { date: '2027-01-05' }), 'NTF-20270105-00001');
      assert.equal(context.generateDbEntityId('USER'), 'USR-001');
    });

    it('B2: sequence lanjut otomatis dari ID eksisting & mengabaikan ID dummy non-numerik', () => {
      const { context } = createLockContext();
      const ts = '2026-12-23T22:50:00+07:00';
      context.dbInsertRows('MASTER_PEGAWAI', [
        { pegawai_id: 'PGW-000002', nip: '197001011995031002', nama: 'Dummy 2', created_at: ts, created_by: 'admin', updated_at: ts, updated_by: 'admin' },
        { pegawai_id: 'PGW-SMK23', nip: '197001011995031009', nama: 'Dummy Non Numeric', created_at: ts, created_by: 'admin', updated_at: ts, updated_by: 'admin' },
        { pegawai_id: 'PGW-000005', nip: '197001011995031005', nama: 'Dummy 5', created_at: ts, created_by: 'admin', updated_at: ts, updated_by: 'admin' }
      ]);

      assert.equal(context.generateDbEntityId('PEGAWAI'), 'PGW-000006');
    });

    it('B3: generateDbBatchIds membaca kolom sheet tepat 1 kali untuk N ID berurutan', () => {
      const { context, spreadsheet } = createLockContext();
      const ts = '2026-12-23T22:50:00+07:00';
      context.dbInsertRow('MASTER_PENSIUN', {
        record_id: 'PSN-202701-0001',
        nip: '197001011995031001',
        nama: 'Pegawai Dummy 1',
        jenis_pemberhentian: 'BUP',
        tmt_pensiun: '2027-01-01',
        period_id: 'PRD-2027-01',
        created_at: ts,
        created_by: 'admin',
        updated_at: ts,
        updated_by: 'admin'
      });

      const sheet = spreadsheet.getSheetByName('MASTER_PENSIUN');
      sheet._spy.getValuesCalls = 0;

      const batch = toHost(context.generateDbBatchIds('PENSIUN', 3, { periodId: 'PRD-2027-01' }));
      assert.deepEqual(batch, ['PSN-202701-0002', 'PSN-202701-0003', 'PSN-202701-0004']);
      assert.equal(sheet._spy.getValuesCalls, 1);
    });

    it('B4: menolak parameter ID ilegal dengan VALIDATION_ERROR', () => {
      const { context } = createLockContext();
      const isValErr = (err) => err && err.isApiError === true && err.code === 'VALIDATION_ERROR';

      assert.throws(() => context.buildVerificationId('PSN-202701-0001', 'TIM_ASING'), isValErr);
      assert.throws(() => context.buildVerificationId('', 'BMNP'), isValErr);
      assert.throws(() => context.generateDbEntityId('ENTITAS_ASING'), isValErr);
      assert.throws(() => context.generateDbBatchIds('VERIFICATION', 2, { recordId: 'PSN-1', teamCode: 'BMNP' }), isValErr);
      assert.throws(() => context.generateDbBatchIds('PERIOD', 2, { year: 2027, month: 1 }), isValErr);
      assert.throws(() => context.generateDbBatchIds('PEGAWAI', 0), isValErr);
      assert.throws(() => context.buildPeriodId(2027, 13), isValErr);
    });
  });

  describe('Grup C — Optimistic Concurrency Control & VERSION_CONFLICT (Simulasi TC-DB-02)', () => {
    it('C1: insert -> update v1->v2 -> stale v1 ditolak VERSION_CONFLICT -> update v2->v3', () => {
      const { context, lockSpy } = createLockContext();
      const ts = '2026-12-23T22:55:00+07:00';

      const inserted = toHost(context.dbInsertRowLocked('MASTER_PEGAWAI', {
        nip: '197001011995031001',
        nama: 'Pegawai Dummy Awal',
        created_at: ts,
        created_by: 'admin.data1',
        updated_at: ts,
        updated_by: 'admin.data1'
      }, { entityType: 'PEGAWAI' }));

      assert.equal(inserted.record.pegawai_id, 'PGW-000001');
      assert.equal(inserted.record.version, 1);

      const edit1 = toHost(context.dbUpdateRowWithVersion(
        'MASTER_PEGAWAI',
        'PGW-000001',
        1,
        { nama: 'Pegawai Dummy Edit 1', updated_at: ts }
      ));
      assert.equal(edit1.record.version, 2);
      assert.equal(edit1.record.nama, 'Pegawai Dummy Edit 1');

      // Simulasi request kedua dengan expectedVersion lama (1) -> VERSION_CONFLICT
      assert.throws(
        () => context.dbUpdateRowWithVersion('MASTER_PEGAWAI', 'PGW-000001', 1, { nama: 'Pegawai Dummy Konflik' }),
        (err) => err && err.isApiError === true && err.code === 'VERSION_CONFLICT' && err.field === 'expectedVersion'
      );

      // Pastikan data tersimpan tidak tertimpa oleh request konflik
      const current = toHost(context.dbFindById('MASTER_PEGAWAI', 'PGW-000001'));
      assert.equal(current.version, 2);
      assert.equal(current.nama, 'Pegawai Dummy Edit 1');

      const edit2 = toHost(context.dbUpdateRowWithVersion(
        'MASTER_PEGAWAI',
        'PGW-000001',
        2,
        { nama: 'Pegawai Dummy Edit 2', updated_at: ts }
      ));
      assert.equal(edit2.record.version, 3);
      assert.equal(lockSpy.waitLockCalls.length, lockSpy.releaseLockCalls);
      assert.equal(context.isDbScriptLockHeld(), false);
    });

    it('C2: dbBatchUpdateRowsWithVersion bersifat atomis (0 baris ditulis jika ada 1 VERSION_CONFLICT)', () => {
      const { context, spreadsheet } = createLockContext();
      const ts = '2026-12-23T22:55:00+07:00';
      context.dbInsertRowsLocked('MASTER_PEGAWAI', [
        { nip: '197001011995031001', nama: 'Pegawai A', created_at: ts, created_by: 'admin', updated_at: ts, updated_by: 'admin' },
        { nip: '197001011995031002', nama: 'Pegawai B', created_at: ts, created_by: 'admin', updated_at: ts, updated_by: 'admin' }
      ], { entityType: 'PEGAWAI' });

      // Naikkan versi PGW-000002 menjadi 2
      context.dbUpdateRowWithVersion('MASTER_PEGAWAI', 'PGW-000002', 1, { nama: 'Pegawai B v2' });

      const sheet = spreadsheet.getSheetByName('MASTER_PEGAWAI');
      sheet._spy.setValuesCalls = 0;

      assert.throws(
        () => context.dbBatchUpdateRowsWithVersion('MASTER_PEGAWAI', [
          { id: 'PGW-000001', expectedVersion: 1, patch: { nama: 'Pegawai A Baru' } },
          { id: 'PGW-000002', expectedVersion: 1, patch: { nama: 'Pegawai B Konflik' } }
        ]),
        (err) => err && err.isApiError === true && err.code === 'VERSION_CONFLICT'
      );

      // Nol baris ditulis karena atomic pre-check menolak sebelum setValues
      assert.equal(sheet._spy.setValuesCalls, 0);
      assert.equal(context.dbFindById('MASTER_PEGAWAI', 'PGW-000001').nama, 'Pegawai A');
      assert.equal(context.dbFindById('MASTER_PEGAWAI', 'PGW-000001').version, 1);

      // Batch update valid menaikkan keduanya dalam 1 setValues
      const ok = toHost(context.dbBatchUpdateRowsWithVersion('MASTER_PEGAWAI', [
        { id: 'PGW-000001', expectedVersion: 1, patch: { nama: 'Pegawai A v2' } },
        { id: 'PGW-000002', expectedVersion: 2, patch: { nama: 'Pegawai B v3' } }
      ]));
      assert.equal(ok.updatedCount, 2);
      assert.equal(sheet._spy.setValuesCalls, 1);
      assert.equal(context.dbFindById('MASTER_PEGAWAI', 'PGW-000001').version, 2);
      assert.equal(context.dbFindById('MASTER_PEGAWAI', 'PGW-000002').version, 3);
    });

    it('C3: menolak expectedVersion tidak valid, patch manual version, & sheet tanpa kolom version', () => {
      const { context } = createLockContext();
      const ts = '2026-12-23T22:55:00+07:00';
      context.dbInsertRowLocked('MASTER_PEGAWAI', {
        nip: '197001011995031001', nama: 'Pegawai A', created_at: ts, created_by: 'admin', updated_at: ts, updated_by: 'admin'
      }, { entityType: 'PEGAWAI' });

      const isValErr = (err) => err && err.isApiError === true && err.code === 'VALIDATION_ERROR';
      for (const bad of [0, -1, 1.5, 'abc', null, undefined, '', true]) {
        assert.throws(() => context.validateExpectedVersion(bad), isValErr);
      }
      assert.throws(() => context.dbUpdateRowWithVersion('MASTER_PEGAWAI', 'PGW-000001', 1, { version: 99 }), isValErr);
      assert.throws(() => context.dbUpdateRowWithVersion('CONFIG', 'APP_ENV', 1, { config_value: 'STG' }), isValErr);
    });
  });

  describe('Grup D — Batch Insert Locked, Soft Delete Berversi, & Proteksi AUDIT_LOG', () => {
    it('D1: dbInsertRowsLocked mengalokasikan 3 ID berurutan dalam 1 lock + 1 setValues', () => {
      const { context, spreadsheet, lockSpy } = createLockContext();
      const ts = '2026-12-23T22:58:00+07:00';

      const res = toHost(context.dbInsertRowsLocked('MASTER_PENSIUN', [
        { nip: '197001011995031001', nama: 'Dummy 1', jenis_pemberhentian: 'BUP', tmt_pensiun: '2027-01-01', period_id: 'PRD-2027-01', created_at: ts, created_by: 'admin', updated_at: ts, updated_by: 'admin' },
        { nip: '197001011995031002', nama: 'Dummy 2', jenis_pemberhentian: 'BUP', tmt_pensiun: '2027-01-01', period_id: 'PRD-2027-01', created_at: ts, created_by: 'admin', updated_at: ts, updated_by: 'admin' },
        { nip: '197001011995031003', nama: 'Dummy 3', jenis_pemberhentian: 'BUP', tmt_pensiun: '2027-01-01', period_id: 'PRD-2027-01', created_at: ts, created_by: 'admin', updated_at: ts, updated_by: 'admin' }
      ], { entityType: 'PENSIUN', idOptions: { periodId: 'PRD-2027-01' } }));

      const sheet = spreadsheet.getSheetByName('MASTER_PENSIUN');
      assert.equal(res.insertedCount, 3);
      assert.deepEqual(res.records.map((r) => r.record_id), ['PSN-202701-0001', 'PSN-202701-0002', 'PSN-202701-0003']);
      assert.deepEqual(res.records.map((r) => r.version), [1, 1, 1]);
      assert.equal(lockSpy.waitLockCalls.length, 1);
      assert.equal(lockSpy.releaseLockCalls, 1);
      assert.equal(sheet._spy.setValuesCalls, 1);
    });

    it('D2: dbSoftDeleteRowWithVersion memeriksa versi, increment version, & tolak versi basi', () => {
      const { context } = createLockContext();
      const ts = '2026-12-23T22:58:00+07:00';
      context.dbInsertRowLocked('MASTER_PENSIUN', {
        nip: '197001011995031001', nama: 'Dummy Pensiun', jenis_pemberhentian: 'BUP', tmt_pensiun: '2027-01-01', period_id: 'PRD-2027-01', created_at: ts, created_by: 'admin', updated_at: ts, updated_by: 'admin'
      }, { entityType: 'PENSIUN', idOptions: { periodId: 'PRD-2027-01' } });

      // Naikkan ke versi 2 terlebih dahulu
      context.dbUpdateRowWithVersion('MASTER_PENSIUN', 'PSN-202701-0001', 1, { keterangan: 'Revisi catatan' });

      // Soft delete dengan versi basi (1) harus ditolak VERSION_CONFLICT
      assert.throws(
        () => context.dbSoftDeleteRowWithVersion('MASTER_PENSIUN', 'PSN-202701-0001', 1, { actorUsername: 'admin.data1', reason: 'Batal' }),
        (err) => err && err.isApiError === true && err.code === 'VERSION_CONFLICT'
      );

      // Soft delete dengan versi terbaru (2) berhasil & naik ke versi 3
      const deleted = toHost(context.dbSoftDeleteRowWithVersion(
        'MASTER_PENSIUN',
        'PSN-202701-0001',
        2,
        { actorUsername: 'admin.data1', reason: 'Dibatalkan uji' }
      ));
      assert.equal(deleted.record.record_status, 'VOID');
      assert.equal(deleted.record.version, 3);
      assert.equal(deleted.record.updated_by, 'admin.data1');
    });

    it('D3: AUDIT_LOG tetap append-only (RBAC_FORBIDDEN) pada wrapper locked berversi', () => {
      const { context } = createLockContext();
      const isForbidden = (err) => err && err.isApiError === true && err.code === 'RBAC_FORBIDDEN';

      assert.throws(() => context.dbUpdateRowWithVersion('AUDIT_LOG', 'AUD-20270105-000001', 1, { reason: 'ubah' }), isForbidden);
      assert.throws(() => context.dbBatchUpdateRowsWithVersion('AUDIT_LOG', [{ id: 'AUD-20270105-000001', expectedVersion: 1, patch: { reason: 'ubah' } }]), isForbidden);
      assert.throws(() => context.dbSoftDeleteRowWithVersion('AUDIT_LOG', 'AUD-20270105-000001', 1), isForbidden);
    });
  });

  describe('Grup E — Integrasi 11 File Backend (.gs)', () => {
    it('E1: seluruh 11 file .gs termuat tanpa tabrakan simbol global dan healthCheck/ping siap', () => {
      const { context } = createLockContext();
      const health = toHost(context.healthCheck());
      assert.equal(health.success, true);
      assert.equal(health.data.routerReady, true);

      const ping = toHost(context.apiRequest({ action: 'system.ping' }));
      assert.equal(ping.success, true);
      assert.equal(ping.data.pong, true);
      assert.equal(ping.data.routerReady, true);
    });
  });
});
