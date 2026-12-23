'use strict';

/**
 * Unit & integration test runtime JS mock lokal untuk Modul 2.5:
 *   - src/backend/database/DB_Migration.gs
 *   - Integrasi seluruh 12 file *.gs backend (Fase 1 + Modul 2.1–2.5)
 *
 * Zero-dependency (node:test, node:assert/strict, node:vm, node:crypto, node:fs, node:path).
 * Dijalankan dari root repo:
 *   node --test tests/unit/Test_DB_Migration.mock.test.js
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
  'DB_Lock.gs': path.join(ROOT_DIR, 'src', 'backend', 'database', 'DB_Lock.gs'),
  'DB_Migration.gs': path.join(ROOT_DIR, 'src', 'backend', 'database', 'DB_Migration.gs')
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
        },
        getNumberFormats() {
          const out = [];
          for (let r = 0; r < numRows; r++) {
            const line = [];
            for (let c = 0; c < numCols; c++) {
              line.push(formats[col + c] || 'General');
            }
            out.push(line);
          }
          return out;
        }
      };
    }
  };
}

function createMigrationContext(options = {}) {
  const props = {
    APP_ENV: 'DEV',
    DB_SPREADSHEET_ID: '1DummyMigrationSecretSheetId',
    DRIVE_ROOT_FOLDER_ID: '1DummyMigrationSecretDriveId',
    DEV_DUMMY_SEED_PASSWORD: 'DummyMigPassword!1',
    ...(options.properties || {})
  };
  const sheets = {};
  const insertSheetCalls = [];
  const spreadsheet = {
    _sheets: sheets,
    _insertSheetCalls: insertSheetCalls,
    getSheetByName(name) {
      return Object.prototype.hasOwnProperty.call(sheets, name) ? sheets[name] : null;
    },
    insertSheet(name) {
      insertSheetCalls.push(name);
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

  const lockSpy = { waitLockCalls: [], releaseLockCalls: 0 };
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
          waitLock(ms) { lockSpy.waitLockCalls.push(ms); },
          tryLock(ms) { lockSpy.waitLockCalls.push(ms); return true; },
          releaseLock() { lockSpy.releaseLockCalls += 1; }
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

  if (options.initDb !== false) {
    context.initializeDatabase({
      seedReferences: options.seedReferences !== false,
      seedDummyUsers: options.seedDummyUsers === true
    });
  }

  for (const s of Object.values(sheets)) {
    s._spy.getValuesCalls = 0;
    s._spy.setValuesCalls = 0;
    s._spy.setNumberFormatCalls = 0;
  }
  insertSheetCalls.length = 0;
  lockSpy.waitLockCalls = [];
  lockSpy.releaseLockCalls = 0;
  context.resetDbLockState_();
  context.resetDbMigrationsForTest_();

  return { context, spreadsheet, lockSpy, cacheStore };
}

describe('TC-DB-2.5-02 — Unit & Integration Test Mock (Modul 2.5 DB_Migration)', () => {
  describe('Grup A — Validasi Skema Read-Only', () => {
    it('A1: database terinisialisasi lengkap lulus validasi (valid: true, 0 issues/warnings)', () => {
      const { context } = createMigrationContext({ seedReferences: true, seedDummyUsers: true });
      const report = toHost(context.validateDatabaseSchema());

      assert.equal(report.valid, true);
      assert.equal(report.expectedSheetCount, 17);
      assert.equal(report.existingSheetCount, 17);
      assert.deepEqual(report.missingSheets, []);
      assert.deepEqual(report.unfrozenHeaderSheets, []);
      assert.deepEqual(report.headerIssues, []);
      assert.deepEqual(report.plainTextIssues, []);
      assert.deepEqual(report.securityIssues, []);
      assert.deepEqual(report.referenceWarnings, []);
      assert.equal(report.rowCountsBySheet.USERS, 20);
      assert.equal(report.rowCountsBySheet.ROLES, 9);
    });

    it('A2: mendeteksi sheet hilang, kolom hilang/ekstra/urutan, unfrozen header, format NIP bukan @, dan kolom password plaintext di USERS', () => {
      const { context, spreadsheet } = createMigrationContext({ seedReferences: true });

      // 1. Hapus 1 sheet
      delete spreadsheet._sheets.PERIOD_SNAPSHOTS;

      // 2. MASTER_PEGAWAI: hilangkan kolom terakhir (version), tambah kolom ekstra, hapus freeze, reset format nip
      const pegawaiSheet = spreadsheet.getSheetByName('MASTER_PEGAWAI');
      const headers = pegawaiSheet._grid[0].slice(0, -1);
      headers.push('kolom_ekstra_lama');
      pegawaiSheet._grid[0] = headers;
      pegawaiSheet.setFrozenRows(0);
      delete pegawaiSheet._formats[2]; // nip adalah kolom 2 (1-based)

      // 3. MASTER_PENSIUN: tukar urutan kolom 2 & 3
      const pensiunSheet = spreadsheet.getSheetByName('MASTER_PENSIUN');
      const tmp = pensiunSheet._grid[0][1];
      pensiunSheet._grid[0][1] = pensiunSheet._grid[0][2];
      pensiunSheet._grid[0][2] = tmp;

      // 4. USERS: tambahkan kolom terlarang 'password' plaintext
      const usersSheet = spreadsheet.getSheetByName('USERS');
      usersSheet._grid[0].push('password');

      const report = toHost(context.validateDatabaseSchema());
      assert.equal(report.valid, false);
      assert.deepEqual(report.missingSheets, ['PERIOD_SNAPSHOTS']);
      assert.ok(report.unfrozenHeaderSheets.includes('MASTER_PEGAWAI'));

      const pegHeaderIssue = report.headerIssues.find((h) => h.sheetName === 'MASTER_PEGAWAI');
      assert.ok(pegHeaderIssue.missingColumns.includes('version'));
      assert.ok(pegHeaderIssue.extraColumns.includes('kolom_ekstra_lama'));

      const psnHeaderIssue = report.headerIssues.find((h) => h.sheetName === 'MASTER_PENSIUN');
      assert.ok(psnHeaderIssue.orderMismatches.length >= 2);

      const pegPlainIssue = report.plainTextIssues.find((p) => p.sheetName === 'MASTER_PEGAWAI');
      assert.ok(pegPlainIssue.issues.some((it) => it.column === 'nip' && it.expectedFormat === '@'));

      const userSecIssue = report.securityIssues.find((s) => s.sheetName === 'USERS');
      assert.ok(userSecIssue.issues.some((it) => it.code === 'USERS_PLAINTEXT_PASSWORD_COLUMN'));
    });

    it('A3: validateSheetSchema menolak nama sheet tidak dikenal dengan VALIDATION_ERROR', () => {
      const { context } = createMigrationContext();
      assert.throws(
        () => context.validateSheetSchema('SHEET_PALSU'),
        (err) => err && err.isApiError === true && err.code === 'VALIDATION_ERROR'
      );

      const ok = toHost(context.validateSheetSchema('ROLES'));
      assert.equal(ok.exists, true);
      assert.equal(ok.valid, true);
      assert.equal(ok.rowCount, 9);
    });
  });

  describe('Grup B — Penyelarasan Kolom & Format Non-Destruktif', () => {
    it('B1: dryRun: true hanya melaporkan rencana tanpa menulis/membuat sheet apa pun', () => {
      const { context, spreadsheet } = createMigrationContext({ seedReferences: true });
      delete spreadsheet._sheets.IMPORT_LOG;
      const pegawaiSheet = spreadsheet.getSheetByName('MASTER_PEGAWAI');
      pegawaiSheet._grid[0] = pegawaiSheet._grid[0].slice(0, -1); // hilangkan version
      pegawaiSheet.setFrozenRows(0);

      for (const s of Object.values(spreadsheet._sheets)) {
        s._spy.setValuesCalls = 0;
      }
      spreadsheet._insertSheetCalls.length = 0;

      const plan = toHost(context.alignMissingSchemaColumns({ dryRun: true }));
      assert.equal(plan.dryRun, true);
      assert.deepEqual(plan.createdSheets, ['IMPORT_LOG']);
      assert.ok(plan.appendedColumns.some((a) => a.sheetName === 'MASTER_PEGAWAI' && a.columns.includes('version')));
      assert.ok(plan.frozenHeaderSheets.includes('MASTER_PEGAWAI'));
      assert.equal(spreadsheet._insertSheetCalls.length, 0);
      assert.equal(pegawaiSheet._spy.setValuesCalls, 0);
      assert.equal(spreadsheet.getSheetByName('IMPORT_LOG'), null);
    });

    it('B2: dryRun: false menambahkan kolom hilang di kanan, menjaga data baris 2+ & kolom ekstra, freeze baris 1, dan format @', () => {
      const { context, spreadsheet } = createMigrationContext({ seedReferences: true });
      delete spreadsheet._sheets.IMPORT_LOG;

      const pegawaiSheet = spreadsheet.getSheetByName('MASTER_PEGAWAI');
      const originalRow = context.serializeRecordToRow('MASTER_PEGAWAI', {
        pegawai_id: 'PGW-000001',
        nip: '007001011995031001',
        nama: 'Pegawai Dummy Preserved',
        no_hp: '081200000001',
        lksdm: '1',
        created_at: '2026-12-23T23:00:00+07:00',
        created_by: 'admin',
        updated_at: '2026-12-23T23:00:00+07:00',
        updated_by: 'admin',
        version: 1
      });
      // Hilangkan kolom 'version' & tambah kolom ekstra di kanan
      const headerWithoutVersion = pegawaiSheet._grid[0].slice(0, -1);
      headerWithoutVersion.push('catatan_migrasi_lama');
      pegawaiSheet._grid[0] = headerWithoutVersion;
      const dataRow = originalRow.slice(0, -1);
      dataRow.push('NILAI_LAMA_UTUH');
      pegawaiSheet._grid[1] = dataRow;
      pegawaiSheet.setFrozenRows(0);
      delete pegawaiSheet._formats[2]; // nip
      delete pegawaiSheet._formats[4]; // no_hp

      const applied = toHost(context.alignMissingSchemaColumns({ dryRun: false }));
      assert.equal(applied.dryRun, false);
      assert.deepEqual(applied.createdSheets, ['IMPORT_LOG']);
      assert.ok(spreadsheet.getSheetByName('IMPORT_LOG') !== null);

      const newHeaders = pegawaiSheet._grid[0];
      assert.equal(newHeaders[newHeaders.length - 2], 'catatan_migrasi_lama');
      assert.equal(newHeaders[newHeaders.length - 1], 'version');
      // Pastikan data baris 2 tidak tertimpa
      assert.equal(pegawaiSheet._grid[1][1], '007001011995031001');
      assert.equal(pegawaiSheet._grid[1][newHeaders.length - 2], 'NILAI_LAMA_UTUH');
      assert.equal(pegawaiSheet.getFrozenRows(), 1);
      assert.equal(pegawaiSheet._formats[2], '@');
      assert.equal(pegawaiSheet._formats[4], '@');
      assert.ok(applied.manualReviewWarnings.some((w) => w.sheetName === 'MASTER_PEGAWAI' && w.extraColumns.includes('catatan_migrasi_lama')));
    });
  });

  describe('Grup C — Eksekutor Migrasi Aman & Idempotent', () => {
    it('C1: dryRun: true menampilkan pendingMigrations tanpa mengubah CONFIG', () => {
      const { context } = createMigrationContext({ seedReferences: true });
      const preview = toHost(context.runPendingMigrations({ dryRun: true }));

      assert.equal(preview.dryRun, true);
      assert.equal(preview.pendingMigrations.length, 1);
      assert.equal(preview.pendingMigrations[0].id, '20261223_001_baseline_schema_v1_0_0');
      assert.deepEqual(preview.executedMigrations, []);
      assert.equal(context.dbFindById('CONFIG', 'DB_SCHEMA_VERSION', { useCache: false }), null);
    });

    it('C2 & C3: eksekusi #1 menerapkan baseline di bawah ScriptLock; eksekusi #2 100% idempotent', () => {
      const { context, lockSpy } = createMigrationContext({ seedReferences: true });

      const run1 = toHost(context.runPendingMigrations({ actorUsername: 'super.admin1' }));
      assert.equal(run1.dryRun, false);
      assert.equal(run1.executedMigrations.length, 1);
      assert.equal(run1.executedMigrations[0].id, '20261223_001_baseline_schema_v1_0_0');
      assert.equal(run1.recordedSchemaVersion, '1.0.0');
      assert.equal(run1.postValidation.valid, true);
      assert.ok(lockSpy.waitLockCalls.length >= 1);
      assert.equal(lockSpy.waitLockCalls.length, lockSpy.releaseLockCalls);

      const verRec = toHost(context.dbFindById('CONFIG', 'DB_SCHEMA_VERSION', { useCache: false }));
      assert.equal(verRec.config_value, '1.0.0');

      const histRec = toHost(context.dbFindById('CONFIG', 'DB_MIGRATION_HISTORY_JSON', { useCache: false }));
      const history = JSON.parse(histRec.config_value);
      assert.equal(history.length, 1);
      assert.equal(history[0].appliedBy, 'super.admin1');

      // Eksekusi #2 idempotent
      const run2 = toHost(context.runPendingMigrations({ actorUsername: 'super.admin1' }));
      assert.equal(run2.executedMigrations.length, 0);
      assert.deepEqual(run2.skippedMigrationIds, ['20261223_001_baseline_schema_v1_0_0']);
      const histAfter2 = JSON.parse(context.dbFindById('CONFIG', 'DB_MIGRATION_HISTORY_JSON', { useCache: false }).config_value);
      assert.equal(histAfter2.length, 1);
    });

    it('C4: registerDbMigration menolak duplikat, dan kegagalan migrasi tidak tercatat APPLIED', () => {
      const { context } = createMigrationContext({ seedReferences: true });

      // Tolak duplikat ID baseline tanpa override
      assert.throws(
        () => context.registerDbMigration({
          id: '20261223_001_baseline_schema_v1_0_0',
          targetSchemaVersion: '1.0.0',
          description: 'Duplikat',
          up: () => ({})
        }),
        (err) => err && err.isApiError === true && err.code === 'VALIDATION_ERROR'
      );

      // Daftarkan 2 migrasi kustom: #1 sukses, #2 gagal
      context.registerDbMigration({
        id: '20261223_002_custom_ok',
        targetSchemaVersion: '1.0.1',
        description: 'Migrasi kustom sukses',
        up: () => ({ ok: true })
      });
      context.registerDbMigration({
        id: '20261223_003_custom_fail',
        targetSchemaVersion: '1.0.2',
        description: 'Migrasi kustom gagal',
        up: () => { throw new Error('SIMULATED_MIG_CRASH'); }
      });

      assert.throws(
        () => context.runPendingMigrations({ actorUsername: 'super.admin1' }),
        (err) => err && err.isApiError === true && err.code === 'INTERNAL_ERROR' && /20261223_003_custom_fail/.test(err.message)
      );

      const state = toHost(context.getDbMigrationState());
      assert.deepEqual(state.appliedMigrationIds, ['20261223_001_baseline_schema_v1_0_0', '20261223_002_custom_ok']);
      assert.deepEqual(state.pendingMigrationIds, ['20261223_003_custom_fail']);
      assert.equal(state.recordedSchemaVersion, '1.0.1');
    });
  });

  describe('Grup D — Health Report & Integrasi 12 File *.gs Backend', () => {
    it('D1: getDatabaseHealthReport tidak membocorkan raw ID & seluruh 12 file backend terintegrasi mulus', () => {
      const { context } = createMigrationContext({ seedReferences: true, seedDummyUsers: true });
      context.runPendingMigrations();

      const report = toHost(context.getDatabaseHealthReport());
      const serialized = JSON.stringify(report);
      assert.equal(report.healthy, true);
      assert.equal(report.env, 'DEV');
      assert.equal(report.databaseName, 'DB_MUKESRA_DEV');
      assert.equal(report.recordedSchemaVersion, '1.0.0');
      assert.equal(serialized.includes('1DummyMigrationSecretSheetId'), false);
      assert.equal(serialized.includes('1DummyMigrationSecretDriveId'), false);
      assert.equal(report.rowCountsBySheet.USERS, 20);

      const hc = toHost(context.healthCheck());
      assert.equal(hc.success, true);
      assert.equal(hc.data.routerReady, true);

      const ping = toHost(context.apiRequest({ action: 'system.ping' }));
      assert.equal(ping.success, true);
      assert.equal(ping.data.pong, true);
    });
  });
});
