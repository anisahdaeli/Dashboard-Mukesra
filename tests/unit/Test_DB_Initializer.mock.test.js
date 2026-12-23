'use strict';

/**
 * Unit & integration test runtime JS mock lokal untuk Modul 2.2:
 *   - src/backend/database/DB_Initializer.gs
 *   - Integrasi seluruh 9 file *.gs backend (Fase 1 + Modul 2.1 + Modul 2.2)
 *
 * Zero-dependency (node:test, node:assert/strict, node:vm, node:crypto, node:fs, node:path).
 * Dijalankan dari root repo:
 *   node --test tests/unit/Test_DB_Initializer.mock.test.js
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
  'DB_Initializer.gs': path.join(ROOT_DIR, 'src', 'backend', 'database', 'DB_Initializer.gs')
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

/**
 * Mock in-memory Google Sheet yang menyimpan nilai sel, format kolom, dan frozen rows.
 */
function createMockSheet(name) {
  const grid = [];
  const formats = {};
  let frozenRows = 0;

  function ensureCell(r, c) {
    while (grid.length <= r) grid.push([]);
    while (grid[r].length <= c) grid[r].push('');
  }

  return {
    _name: name,
    _grid: grid,
    _formats: formats,
    getFrozenRows() { return frozenRows; },
    setFrozenRows(n) { frozenRows = n; },
    getMaxRows() { return Math.max(grid.length, 20); },
    getLastRow() { return grid.length; },
    getLastColumn() {
      let max = 0;
      for (const row of grid) {
        if (row.length > max) max = row.length;
      }
      return max;
    },
    getRange(row, col, numRows = 1, numCols = 1) {
      return {
        getValues() {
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
          for (let r = 0; r < values.length; r++) {
            for (let c = 0; c < values[r].length; c++) {
              ensureCell(row - 1 + r, col - 1 + c);
              grid[row - 1 + r][col - 1 + c] = values[r][c];
            }
          }
          return this;
        },
        setNumberFormat(fmt) {
          for (let c = 0; c < numCols; c++) {
            formats[col + c] = fmt;
          }
          return this;
        }
      };
    }
  };
}

function createMockSpreadsheet() {
  const sheets = {};
  return {
    _sheets: sheets,
    getSheetByName(name) {
      return Object.prototype.hasOwnProperty.call(sheets, name) ? sheets[name] : null;
    },
    insertSheet(name) {
      const sheet = createMockSheet(name);
      sheets[name] = sheet;
      return sheet;
    }
  };
}

function createInitContext(options = {}) {
  const props = { ...(options.properties || {}) };
  const spreadsheet = options.spreadsheet || createMockSpreadsheet();
  const lockSpy = { tryLockCalls: 0, waitLockCalls: 0, releaseLockCalls: 0 };

  let uuidCounter = 0;
  const sandbox = {
    PropertiesService: {
      getScriptProperties() {
        return {
          getProperty(key) {
            return Object.prototype.hasOwnProperty.call(props, key) ? props[key] : null;
          },
          setProperty(k, v) { props[k] = String(v); },
          setProperties(obj) { Object.assign(props, obj); }
        };
      }
    },
    SpreadsheetApp: {
      openById() { return spreadsheet; }
    },
    LockService: {
      getScriptLock() {
        return {
          tryLock(timeout) {
            lockSpy.tryLockCalls += 1;
            return options.lockAlwaysFail ? false : Boolean(timeout >= 0);
          },
          waitLock() {
            lockSpy.waitLockCalls += 1;
            if (options.lockAlwaysFail) {
              throw new Error('Lock timeout simulated');
            }
          },
          releaseLock() {
            lockSpy.releaseLockCalls += 1;
          }
        };
      }
    },
    Utilities: {
      DigestAlgorithm: Object.freeze({ SHA_256: 'SHA_256' }),
      Charset: Object.freeze({ UTF_8: 'UTF_8' }),
      computeDigest(algo, input) {
        assert.equal(algo, 'SHA_256');
        const buf = crypto.createHash('sha256').update(String(input), 'utf8').digest();
        return Array.from(buf, (b) => (b > 127 ? b - 256 : b));
      },
      formatDate(date, tz, fmt) {
        assert.equal(tz, 'Asia/Jakarta');
        return formatDateWib(date, fmt);
      },
      getUuid() {
        uuidCounter += 1;
        const hex = String(uuidCounter).padStart(12, '0');
        return `12345678-1234-4000-8000-${hex}`;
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

  return { context, spreadsheet, lockSpy };
}

describe('TC-DB-2.2-02 — Unit & Integration Test Mock (Modul 2.2 DB_Initializer)', () => {
  describe('Grup A — Dataset Seed Resmi', () => {
    it('A1: jumlah dan konsistensi seed ROLES (9), DOCUMENT_TYPES (8), STATUS_REFERENCE (24), CONFIG (7), dan USERS dummy (20)', () => {
      const { context } = createInitContext();

      const roles = toHost(context.getSeedRolesData());
      assert.equal(roles.length, 9);
      assert.equal(roles.filter((r) => r.is_verifier).length, 6);

      const docs = toHost(context.getSeedDocumentTypesData());
      assert.equal(docs.length, 8);
      assert.ok(docs.some((d) => d.document_type_code === 'SK_MUTASI'));
      assert.ok(docs.some((d) => d.document_type_code === 'SK_KP'));

      const statuses = toHost(context.getSeedStatusReferenceData());
      assert.equal(statuses.length, 24);
      const cats = new Set(statuses.map((s) => s.category));
      assert.deepEqual([...cats].sort(), [
        'FULFILLMENT_METHOD',
        'IMPORT_STATUS',
        'PERIOD_STATUS',
        'RECORD_STATUS',
        'USER_STATUS',
        'VERIFICATION_STATUS'
      ]);

      const cfg = toHost(context.getSeedConfigData());
      assert.equal(cfg.length, 7);
      const sla = cfg.find((c) => c.config_key === 'SLA_DAYS_BEFORE_TMT');
      assert.equal(sla.config_value, '');

      const users = toHost(context.getDummyUsersSeedSpecs());
      assert.equal(users.length, 20);
      assert.equal(users.filter((u) => u.status === 'AKTIF').length, 19);
      assert.equal(users.filter((u) => u.status === 'NONAKTIF').length, 1);
      assert.equal(users.find((u) => u.username === 'bmnp.nonaktif').status, 'NONAKTIF');
      assert.equal(users.some((u) => Object.prototype.hasOwnProperty.call(u, 'password')), false);
    });
  });

  describe('Grup B — Pembuatan 17 Sheet, Header, Freeze, Plain Text (@), & LockService', () => {
    it('B1: initializeDatabase membuat 17 sheet, freeze baris 1, format @, seed referensi, dan melepas lock', () => {
      const { context, spreadsheet, lockSpy } = createInitContext({
        properties: { APP_ENV: 'DEV', DB_SPREADSHEET_ID: '1DummySheetId' }
      });

      const res = toHost(context.initializeDatabase({
        seedReferences: true,
        seedDummyUsers: false
      }));

      assert.equal(res.initialized, true);
      assert.equal(res.env, 'DEV');
      assert.equal(res.databaseName, 'DB_MUKESRA_DEV');
      assert.equal(res.sheets.totalSheets, 17);
      assert.equal(res.sheets.createdSheets.length, 17);
      assert.deepEqual(res.sheets.headerWarnings, []);
      assert.equal(res.references.ROLES.inserted, 9);
      assert.equal(res.references.DOCUMENT_TYPES.inserted, 8);
      assert.equal(res.references.STATUS_REFERENCE.inserted, 24);
      assert.equal(res.references.CONFIG.inserted, 7);
      assert.equal(res.dummyUsers, null);

      assert.equal(lockSpy.waitLockCalls, 1);
      assert.equal(lockSpy.releaseLockCalls, 1);

      const pegawaiSheet = spreadsheet.getSheetByName('MASTER_PEGAWAI');
      assert.equal(pegawaiSheet.getFrozenRows(), 1);
      const ptIdx = toHost(context.getDbPlainTextColumnIndexes('MASTER_PEGAWAI'));
      for (const col1 of ptIdx) {
        assert.equal(pegawaiSheet._formats[col1], '@', `Kolom ${col1} wajib berformat @`);
      }

      assert.equal(spreadsheet.getSheetByName('ROLES').getLastRow(), 10);
      assert.equal(spreadsheet.getSheetByName('CONFIG').getLastRow(), 8);
      assert.equal(spreadsheet.getSheetByName('USERS').getLastRow(), 1);
    });
  });

  describe('Grup C — Idempotency & Non-Destructive', () => {
    it('C1: eksekusi ulang initializeDatabase tidak menggandakan data dan mencatat headerWarnings tanpa menimpa data', () => {
      const { context, spreadsheet } = createInitContext({
        properties: { APP_ENV: 'DEV', DB_SPREADSHEET_ID: '1DummySheetId' }
      });

      context.initializeDatabase({ seedReferences: true, seedDummyUsers: false });
      const second = toHost(context.initializeDatabase({ seedReferences: true, seedDummyUsers: false }));

      assert.deepEqual(second.sheets.createdSheets, []);
      assert.equal(second.sheets.existingSheets.length, 17);
      assert.equal(second.references.ROLES.inserted, 0);
      assert.equal(second.references.ROLES.skipped, 9);
      assert.equal(second.references.DOCUMENT_TYPES.inserted, 0);
      assert.equal(second.references.STATUS_REFERENCE.inserted, 0);
      assert.equal(second.references.CONFIG.inserted, 0);

      // Simulasi sheet dengan header berbeda tidak boleh menimpa data eksisting.
      const customSheet = spreadsheet.getSheetByName('MASTER_KP');
      customSheet._grid[0][0] = 'kolom_berbeda';
      customSheet._grid[1] = ['DATA_LAMA_UTUH'];
      const third = toHost(context.ensureAllDbSheets(spreadsheet));
      assert.ok(third.headerWarnings.some((w) => w.sheetName === 'MASTER_KP'));
      assert.equal(customSheet._grid[1][0], 'DATA_LAMA_UTUH');
    });
  });

  describe('Grup D — Seeding 20 Akun Dummy & Keamanan Hash', () => {
    it('D1: menolak seeding dummy pada environment PROD dengan RBAC_FORBIDDEN', () => {
      const { context } = createInitContext({
        properties: { APP_ENV: 'PROD', DB_SPREADSHEET_ID: '1DummySheetId' }
      });
      context.ensureAllDbSheets(context.getDbSpreadsheet());

      assert.throws(
        () => context.seedDummyUsers(context.getDbSpreadsheet(), { dummyPassword: 'DummyPassword123!' }),
        (err) => err.isApiError === true && err.code === 'RBAC_FORBIDDEN'
      );
    });

    it('D2: menolak password kosong atau < 8 karakter dengan VALIDATION_ERROR', () => {
      const { context } = createInitContext({
        properties: { APP_ENV: 'DEV', DB_SPREADSHEET_ID: '1DummySheetId' }
      });
      context.ensureAllDbSheets(context.getDbSpreadsheet());

      assert.throws(
        () => context.seedDummyUsers(context.getDbSpreadsheet(), {}),
        (err) => err.isApiError === true && err.code === 'VALIDATION_ERROR'
      );
      assert.throws(
        () => context.seedDummyUsers(context.getDbSpreadsheet(), { dummyPassword: 'short' }),
        (err) => err.isApiError === true && err.code === 'VALIDATION_ERROR'
      );
    });

    it('D3: menyimpan SHA-256 salted hash unik tanpa plaintext password dan bersifat idempotent', () => {
      const testSecret = 'DummyOnlyPass!2027';
      const { context, spreadsheet } = createInitContext({
        properties: {
          APP_ENV: 'DEV',
          DB_SPREADSHEET_ID: '1DummySheetId',
          DEV_DUMMY_SEED_PASSWORD: testSecret
        }
      });

      const first = toHost(context.initializeDatabase({
        seedReferences: true,
        seedDummyUsers: true
      }));

      assert.equal(first.dummyUsers.inserted, 20);
      assert.equal(first.dummyUsers.skipped, 0);
      assert.equal(first.dummyUsers.activeCount, 19);
      assert.equal(first.dummyUsers.inactiveCount, 1);
      assert.ok(!JSON.stringify(first).includes(testSecret), 'Return object tidak boleh mengandung password');

      const usersSheet = spreadsheet.getSheetByName('USERS');
      assert.equal(usersSheet.getLastRow(), 21);
      const idx = toHost(context.getDbColumnIndexMap('USERS'));
      const salts = new Set();

      for (let r = 1; r <= 20; r++) {
        const row = usersSheet._grid[r];
        const salt = row[idx.password_salt];
        const hash = row[idx.password_hash];
        assert.ok(salt && salt.length >= 16);
        assert.match(hash, /^[a-f0-9]{64}$/);
        assert.ok(!row.includes(testSecret), 'Baris sheet tidak boleh menyimpan password plaintext');
        const expectedHash = crypto.createHash('sha256').update(salt + testSecret, 'utf8').digest('hex');
        assert.equal(hash, expectedHash);
        salts.add(salt);
      }
      assert.equal(salts.size, 20, 'Setiap user wajib memiliki salt unik');

      const second = toHost(context.initializeDatabase({
        seedReferences: true,
        seedDummyUsers: true
      }));
      assert.equal(second.dummyUsers.inserted, 0);
      assert.equal(second.dummyUsers.skipped, 20);
    });
  });

  describe('Grup E — Integrasi 9 File *.gs & Lock Timeout', () => {
    it('E1: seluruh 9 file backend berjalan tanpa konflik global dan gagal aman saat lock timeout', () => {
      const ok = createInitContext({ properties: { APP_ENV: 'DEV' } });
      const hc = toHost(ok.context.healthCheck());
      assert.equal(hc.success, true);
      assert.equal(hc.data.routerReady, true);

      const locked = createInitContext({
        properties: { APP_ENV: 'DEV', DB_SPREADSHEET_ID: '1DummySheetId' },
        lockAlwaysFail: true
      });
      assert.throws(
        () => locked.context.initializeDatabase({ seedReferences: true }),
        (err) => err.isApiError === true && err.code === 'INTERNAL_ERROR'
      );
    });
  });
});
