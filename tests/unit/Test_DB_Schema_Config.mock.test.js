'use strict';

/**
 * Unit & integration test runtime JS mock lokal untuk Modul 2.1:
 *   - src/backend/database/DB_Config.gs
 *   - src/backend/database/DB_Schema.gs
 *   - Integrasi seluruh 8 file *.gs backend (Fase 1 + Modul 2.1)
 *
 * Zero-dependency (node:test, node:assert/strict, node:vm, node:fs, node:path).
 * Dijalankan dari root repo:
 *   node --test tests/unit/Test_DB_Schema_Config.mock.test.js
 */

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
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
  'DB_Schema.gs': path.join(ROOT_DIR, 'src', 'backend', 'database', 'DB_Schema.gs')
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

function createDbContext(options = {}) {
  const props = { ...(options.properties || {}) };
  const sheets = { ...(options.sheets || {}) };
  const spy = {
    openByIdCalls: [],
    getSheetByNameCalls: [],
    consoleErrors: []
  };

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
    SpreadsheetApp: options.withoutSpreadsheetApp
      ? undefined
      : {
          openById(id) {
            spy.openByIdCalls.push(id);
            if (options.throwOnOpenById) {
              throw new Error(typeof options.throwOnOpenById === 'string' ? options.throwOnOpenById : 'Access denied');
            }
            return {
              _id: id,
              getSheetByName(name) {
                spy.getSheetByNameCalls.push(name);
                return Object.prototype.hasOwnProperty.call(sheets, name) ? sheets[name] : null;
              }
            };
          }
        },
    Utilities: {
      formatDate(date, tz, fmt) {
        assert.equal(tz, 'Asia/Jakarta');
        return formatDateWib(date, fmt);
      },
      getUuid() {
        uuidCounter += 1;
        return `feedface-000${uuidCounter}-4000-8000-000000000000`;
      }
    },
    HtmlService: {
      XFrameOptionsMode: Object.freeze({ DEFAULT: 'DEFAULT', ALLOWALL: 'ALLOWALL' }),
      createTemplateFromFile() {
        return { evaluate() { return this; }, setTitle() { return this; }, addMetaTag() { return this; }, setXFrameOptionsMode() { return this; } };
      },
      createHtmlOutputFromFile() { return { getContent() { return ''; } }; },
      createHtmlOutput(html) {
        return { getContent() { return html; }, setTitle() { return this; }, addMetaTag() { return this; }, setXFrameOptionsMode() { return this; } };
      }
    },
    console: {
      error(...args) { spy.consoleErrors.push(args); },
      log() {},
      warn() {},
      info() {}
    }
  };

  const context = vm.createContext(sandbox);
  const loadList = options.files || ALL_FILES;
  for (const name of loadList) {
    vm.runInContext(SOURCES[name], context, { filename: name });
  }

  return { context, spy };
}

describe('TC-DB-2.1-02 — Unit & Integration Test Mock (Modul 2.1 DB_Config & DB_Schema)', () => {
  describe('Grup A — DB_Config.gs', () => {
    it('A1: mengembalikan nama database & folder Drive sesuai environment DEV/STG/PROD', () => {
      const { context } = createDbContext({ properties: { APP_ENV: 'STG' } });

      assert.equal(context.getDbDatabaseName(), 'DB_MUKESRA_STG');
      assert.equal(context.getDbDriveFolderName(), 'MUKESRA_DOCS_STG');
      assert.equal(context.getDbDatabaseName('DEV'), 'DB_MUKESRA_DEV');
      assert.equal(context.getDbDatabaseName('PROD'), 'DB_MUKESRA_PROD');
      assert.equal(context.getDbDriveFolderName('PROD'), 'MUKESRA_DOCS_PROD');

      const cfg = toHost(context.getDbConfig());
      assert.equal(cfg.env, 'STG');
      assert.equal(cfg.databaseName, 'DB_MUKESRA_STG');
      assert.equal(cfg.plainTextNumberFormat, '@');
      assert.equal(cfg.expectedSheetCount, 17);
      assert.equal(cfg.lockWaitTimeoutMs, 15000);
      assert.equal(context.isDbConfigured(), false);
    });

    it('A2: getDbSpreadsheetId melempar INTERNAL_ERROR bila belum diatur', () => {
      const { context } = createDbContext();
      assert.throws(
        () => context.getDbSpreadsheetId(),
        (err) => err.isApiError === true && err.code === 'INTERNAL_ERROR' && err.field === 'DB_SPREADSHEET_ID'
      );
    });

    it('A3: getDbSpreadsheet meng-cache handle per eksekusi, mendukung forceRefresh, dan tidak membocorkan raw ID saat gagal', () => {
      const ok = createDbContext({ properties: { DB_SPREADSHEET_ID: '1DummySheetIdAbc' } });
      const s1 = ok.context.getDbSpreadsheet();
      const s2 = ok.context.getDbSpreadsheet();
      assert.strictEqual(s1, s2);
      assert.equal(ok.spy.openByIdCalls.length, 1);

      ok.context.getDbSpreadsheet(true);
      assert.equal(ok.spy.openByIdCalls.length, 2);

      ok.context.resetDbConnectionCache_();
      ok.context.getDbSpreadsheet();
      assert.equal(ok.spy.openByIdCalls.length, 3);

      const secretId = '1SecretSpreadsheetRawId999';
      const failing = createDbContext({
        properties: { DB_SPREADSHEET_ID: secretId },
        throwOnOpenById: `Denied for ${secretId}`
      });
      assert.throws(
        () => failing.context.getDbSpreadsheet(),
        (err) => err.isApiError === true && err.code === 'INTERNAL_ERROR' && !err.message.includes(secretId)
      );
      assert.equal(failing.spy.consoleErrors.length, 1);
    });

    it('A4: getDbSheet memvalidasi nama sheet resmi dan mendukung required: false', () => {
      const fakeSheet = { name: 'MASTER_PEGAWAI' };
      const { context } = createDbContext({
        properties: { DB_SPREADSHEET_ID: '1DummySheetIdAbc' },
        sheets: { MASTER_PEGAWAI: fakeSheet }
      });

      assert.strictEqual(context.getDbSheet('MASTER_PEGAWAI'), fakeSheet);
      assert.equal(context.getDbSheet('MASTER_PENSIUN', { required: false }), null);
      assert.throws(
        () => context.getDbSheet('MASTER_PENSIUN'),
        (err) => err.isApiError === true && err.code === 'INTERNAL_ERROR'
      );
      assert.throws(
        () => context.getDbSheet('SHEET_ILEGAL'),
        (err) => err.isApiError === true && err.code === 'INTERNAL_ERROR'
      );
    });
  });

  describe('Grup B — DB_Schema.gs Integritas 17 Sheet', () => {
    it('B1: jumlah tepat 17 sheet dan cocok 1-ke-1 dengan APP_SHEET_NAMES', () => {
      const { context } = createDbContext();
      const ordered = toHost(context.getDbSheetNamesOrdered());
      const appSheets = toHost(Object.keys(context.APP_SHEET_NAMES));

      assert.equal(ordered.length, 17);
      assert.deepEqual([...ordered].sort(), [...appSheets].sort());
      assert.equal(context.getAllDbSheetSchemas().length, 17);

      for (const name of ordered) {
        assert.equal(context.isKnownDbSheet(name), true);
        const schema = context.getDbSheetSchema(name);
        const headers = toHost(context.getDbSheetHeaders(name));
        assert.ok(headers.length >= 5, `Sheet ${name} harus memiliki kolom lengkap`);
        assert.equal(new Set(headers).size, headers.length, `Header ${name} harus unik`);

        const pks = Array.isArray(schema.primaryKey) ? toHost(schema.primaryKey) : [schema.primaryKey];
        for (const pk of pks) {
          assert.ok(headers.includes(pk), `PK ${pk} harus ada di sheet ${name}`);
        }
      }
    });

    it('B2: menegakkan tanda MASTER_KP OPEN-02, AUDIT_LOG appendOnly, USERS tanpa plaintext password, OPEN-01 & OPEN-07', () => {
      const { context } = createDbContext();

      const kp = context.getDbSheetSchema('MASTER_KP');
      assert.equal(kp.isProvisional, true);
      assert.equal(kp.openDecision, 'OPEN-02');

      const audit = context.getDbSheetSchema('AUDIT_LOG');
      assert.equal(audit.appendOnly, true);

      const userHeaders = toHost(context.getDbSheetHeaders('USERS'));
      assert.equal(userHeaders.includes('password'), false, 'Dilarang memiliki kolom password plaintext');
      assert.ok(userHeaders.includes('password_hash'));
      assert.ok(userHeaders.includes('password_salt'));
      assert.deepEqual(toHost(context.getDbSensitiveColumns('USERS')).sort(), ['password_hash', 'password_salt']);

      const verHeaders = toHost(context.getDbSheetHeaders('VERIFICATION_RECORDS'));
      for (const col of ['is_checked', 'fulfillment_method', 'active_document_id', 'document_url', 'needs_revision', 'derived_status', 'verification_notes']) {
        assert.ok(verHeaders.includes(col), `VERIFICATION_RECORDS wajib memiliki kolom ${col}`);
      }

      const docHeaders = toHost(context.getDbSheetHeaders('DOCUMENT_RECORDS'));
      for (const col of ['drive_file_id', 'mime_type', 'file_size_bytes', 'is_current', 'archived_at', 'replaced_by_doc_id']) {
        assert.ok(docHeaders.includes(col), `DOCUMENT_RECORDS wajib memiliki kolom ${col}`);
      }
    });
  });

  describe('Grup C — Perlindungan Plain Text (@) & Serialisasi', () => {
    it('C1: menandai nip, no_hp, dan lksdm sebagai Plain Text (@) pada 6 sheet terkait dengan indeks 1-based akurat', () => {
      const { context } = createDbContext();

      const expected = {
        MASTER_PEGAWAI: ['nip', 'no_hp', 'lksdm'],
        MASTER_PENSIUN: ['nip', 'no_hp', 'lksdm'],
        MASTER_MUTASI: ['nip', 'no_hp', 'lksdm'],
        MASTER_KP: ['nip', 'no_hp', 'lksdm'],
        VERIFICATION_RECORDS: ['nip'],
        AUDIT_LOG: ['nip']
      };

      for (const [sheetName, cols] of Object.entries(expected)) {
        assert.deepEqual(toHost(context.getDbPlainTextColumns(sheetName)), cols);
        const indexMap = toHost(context.getDbColumnIndexMap(sheetName));
        const oneBased = toHost(context.getDbPlainTextColumnIndexes(sheetName));
        assert.deepEqual(oneBased, cols.map((c) => indexMap[c] + 1));
      }
    });

    it('C2: serializeRecordToRow & deserializeRowToRecord menjaga digit nol pada nip, no_hp, lksdm serta konversi boolean/integer', () => {
      const { context } = createDbContext();

      const input = {
        pegawai_id: 'PGW-000001',
        nip: '007001011995031000',
        nama: 'Pegawai Dummy A',
        no_hp: '081200000001',
        lksdm: 1,
        is_active: 'TRUE',
        created_at: '2026-12-23T13:00:00+07:00',
        created_by: 'admin.data1',
        updated_at: '2026-12-23T13:00:00+07:00',
        updated_by: 'admin.data1',
        version: '3'
      };

      const row = toHost(context.serializeRecordToRow('MASTER_PEGAWAI', input));
      const idx = toHost(context.getDbColumnIndexMap('MASTER_PEGAWAI'));
      assert.equal(typeof row[idx.nip], 'string');
      assert.equal(row[idx.nip], '007001011995031000');
      assert.equal(row[idx.no_hp], '081200000001');
      assert.equal(row[idx.lksdm], '1');
      assert.equal(row[idx.is_active], true);
      assert.equal(row[idx.version], 3);

      const roundTrip = toHost(context.deserializeRowToRecord('MASTER_PEGAWAI', row));
      assert.equal(roundTrip.nip, '007001011995031000');
      assert.equal(roundTrip.no_hp, '081200000001');
      assert.equal(roundTrip.lksdm, '1');
      assert.equal(roundTrip.is_active, true);
      assert.equal(roundTrip.version, 3);
    });

    it('C3: mengonversi objek Date native Google Sheets pada kolom DATE/TIMESTAMP menjadi string ISO WIB tanpa mengubah plainTextColumns', () => {
      const { context } = createDbContext();
      assert.deepEqual(toHost(context.getDbPlainTextColumns('MASTER_PENSIUN')), ['nip', 'no_hp', 'lksdm']);

      // 2026-12-31T17:00:00.000Z === 2027-01-01T00:00:00+07:00 (WIB)
      const sheetsDate = new Date('2026-12-31T17:00:00.000Z');
      const sheetsTimestamp = new Date('2026-12-26T02:15:30.000Z');
      const idx = toHost(context.getDbColumnIndexMap('MASTER_PENSIUN'));
      const headers = toHost(context.getDbSheetHeaders('MASTER_PENSIUN'));
      const rawRow = headers.map(() => '');
      rawRow[idx.record_id] = 'PSN-202701-0001';
      rawRow[idx.nip] = '197001011995031000';
      rawRow[idx.tmt_pensiun] = sheetsDate;
      rawRow[idx.created_at] = sheetsTimestamp;

      const rec = context.deserializeRowToRecord('MASTER_PENSIUN', rawRow);
      assert.equal(typeof rec.nip, 'string');
      assert.equal(rec.nip, '197001011995031000');
      assert.equal(typeof rec.tmt_pensiun, 'string');
      assert.equal(rec.tmt_pensiun, '2027-01-01');
      assert.equal(typeof rec.created_at, 'string');
      assert.equal(rec.created_at, '2026-12-26T09:15:30+07:00');
      assert.notEqual(Object.prototype.toString.call(rec.tmt_pensiun), '[object Date]');
      assert.notEqual(Object.prototype.toString.call(rec.created_at), '[object Date]');

      const serialized = context.serializeRecordToRow('MASTER_PENSIUN', {
        record_id: 'PSN-202701-0001',
        nip: '197001011995031000',
        tmt_pensiun: sheetsDate,
        created_at: sheetsTimestamp
      });
      assert.equal(serialized[idx.tmt_pensiun], '2027-01-01');
      assert.equal(serialized[idx.created_at], '2026-12-26T09:15:30+07:00');
    });
  });

  describe('Grup D — Header Validation & Strip Sensitive', () => {
    it('D1: validateSheetHeadersAgainstSchema mendeteksi valid, kurang, lebih, dan salah urutan', () => {
      const { context } = createDbContext();
      const expected = toHost(context.getDbSheetHeaders('ROLES'));

      const ok = toHost(context.validateSheetHeadersAgainstSchema('ROLES', expected));
      assert.equal(ok.valid, true);
      assert.deepEqual(ok.missingColumns, []);
      assert.deepEqual(ok.extraColumns, []);
      assert.deepEqual(ok.orderMismatches, []);

      const mutated = [...expected];
      mutated.pop();
      mutated.push('kolom_ekstra');
      const [a, b] = [mutated[0], mutated[1]];
      mutated[0] = b;
      mutated[1] = a;

      const bad = toHost(context.validateSheetHeadersAgainstSchema('ROLES', mutated));
      assert.equal(bad.valid, false);
      assert.deepEqual(bad.missingColumns, ['is_active']);
      assert.deepEqual(bad.extraColumns, ['kolom_ekstra']);
      assert.ok(bad.orderMismatches.length >= 2);
    });

    it('D2: stripSensitiveDbFields menghapus password_hash dan password_salt dari USERS', () => {
      const { context } = createDbContext();
      const safe = toHost(context.stripSensitiveDbFields('USERS', {
        user_id: 'USR-001',
        username: 'superadmin.dev',
        role_code: 'SUPER_ADMIN',
        password_hash: 'HASH_DUMMY',
        password_salt: 'SALT_DUMMY'
      }));
      assert.equal(safe.username, 'superadmin.dev');
      assert.equal(Object.prototype.hasOwnProperty.call(safe, 'password_hash'), false);
      assert.equal(Object.prototype.hasOwnProperty.call(safe, 'password_salt'), false);
    });
  });

  describe('Grup E — Integrasi 8 File *.gs Backend', () => {
    it('E1: seluruh 8 file backend dimuat bersama tanpa konflik global & DB_Schema bebas akses Sheets/Drive', () => {
      const { context } = createDbContext({
        withoutSpreadsheetApp: true,
        properties: { APP_ENV: 'DEV' }
      });

      assert.equal(typeof context.SpreadsheetApp, 'undefined');
      assert.equal(typeof context.DriveApp, 'undefined');

      const hc = toHost(context.healthCheck());
      assert.equal(hc.success, true);
      assert.equal(hc.data.routerReady, true);

      const validNip = context.assertValidOrThrow(context.validateNip('007001011995031000'));
      const row = toHost(context.serializeRecordToRow('MASTER_PENSIUN', {
        record_id: 'PSN-202701-0001',
        nip: validNip,
        nama: 'Pegawai Dummy A',
        tmt_pensiun: '2027-01-01',
        period_id: context.derivePeriodIdFromTmt('2027-01-01')
      }));
      const idx = toHost(context.getDbColumnIndexMap('MASTER_PENSIUN'));
      assert.equal(row[idx.nip], '007001011995031000');
      assert.equal(row[idx.period_id], 'PRD-2027-01');
      assert.equal(row[idx.process_type], 'PENSIUN');
      assert.equal(row[idx.record_status], 'AKTIF');
    });
  });
});
