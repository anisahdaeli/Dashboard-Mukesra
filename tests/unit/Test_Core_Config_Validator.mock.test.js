'use strict';

/**
 * Unit & integration test runtime JS mock lokal untuk Modul 1.4:
 *   - src/backend/core/App_Constants.gs
 *   - src/backend/core/App_Config.gs
 *   - src/backend/core/App_Validator.gs
 *   - Integrasi seluruh 6 file *.gs di src/backend/core/
 *
 * Zero-dependency (node:test, node:assert/strict, node:vm, node:fs, node:path).
 * Dijalankan dari root repo:
 *   node --test tests/unit/Test_Core_Config_Validator.mock.test.js
 *
 * Ekstensi .js otomatis dilewati oleh deployment/flatten-for-clasp.ps1.
 */

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const CORE_DIR = path.resolve(__dirname, '..', '..', 'src', 'backend', 'core');
const CORE_FILES = [
  'Code.gs',
  'App_Response.gs',
  'App_Router.gs',
  'App_Constants.gs',
  'App_Config.gs',
  'App_Validator.gs'
];

const CORE_SOURCES = Object.fromEntries(
  CORE_FILES.map((name) => [name, fs.readFileSync(path.join(CORE_DIR, name), 'utf8')])
);

const REQUEST_ID_REGEX = /^REQ-\d{8}-[A-F0-9]{8}$/;
const WIB_TIMESTAMP_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+07:00$/;

function toHost(value) {
  return JSON.parse(JSON.stringify(value));
}

function formatDateWib(date, pattern) {
  assert.equal(Object.prototype.toString.call(date), '[object Date]');
  assert.ok(Number.isFinite(date.getTime()));

  const wibMs = date.getTime() + 7 * 60 * 60 * 1000;
  const d = new Date(wibMs);
  const pad = (n) => String(n).padStart(2, '0');
  const yyyy = String(d.getUTCFullYear());
  const MM = pad(d.getUTCMonth() + 1);
  const dd = pad(d.getUTCDate());
  const HH = pad(d.getUTCHours());
  const mm = pad(d.getUTCMinutes());
  const ss = pad(d.getUTCSeconds());

  if (pattern === 'yyyyMMdd') {
    return `${yyyy}${MM}${dd}`;
  }
  if (pattern === "yyyy-MM-dd'T'HH:mm:ss'+07:00'") {
    return `${yyyy}-${MM}-${dd}T${HH}:${mm}:${ss}+07:00`;
  }
  throw new Error(`Pola format tidak didukung: ${pattern}`);
}

/**
 * Factory sandbox VM terisolasi dengan mock PropertiesService, Utilities, HtmlService, dan console.
 */
function createCoreContext(options = {}) {
  const propStore = { ...(options.properties || {}) };
  const spy = {
    consoleErrors: [],
    setPropertyCalls: []
  };

  let uuidCounter = 0;
  const propertiesMock = {
    getProperty(key) {
      return Object.prototype.hasOwnProperty.call(propStore, key) ? propStore[key] : null;
    },
    setProperty(key, value) {
      spy.setPropertyCalls.push({ key, value });
      propStore[key] = String(value);
    },
    setProperties(obj) {
      for (const [k, v] of Object.entries(obj)) {
        spy.setPropertyCalls.push({ key: k, value: String(v) });
        propStore[k] = String(v);
      }
    }
  };

  const sandbox = {
    PropertiesService: options.withoutPropertiesService
      ? undefined
      : { getScriptProperties: () => propertiesMock },
    Utilities: {
      formatDate(date, timeZone, format) {
        assert.equal(timeZone, 'Asia/Jakarta');
        return formatDateWib(date, format);
      },
      getUuid() {
        uuidCounter += 1;
        const tail = String(uuidCounter).padStart(8, '0');
        return `cafebabe-${tail.slice(0, 4)}-4000-8000-000000000000`;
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

  // Biarkan SpreadsheetApp, DriveApp, CacheService, LockService undefined untuk membuktikan isolasi arsitektur.
  const context = vm.createContext(sandbox);
  const loadList = options.files || CORE_FILES;
  for (const name of loadList) {
    vm.runInContext(CORE_SOURCES[name], context, { filename: name });
  }

  return { context, propStore, spy };
}

describe('TC-CORE-1.4-02 — Unit & Integration Test Mock (Modul 1.4 Config, Validator, Error Handler)', () => {
  describe('Grup A — App_Constants.gs', () => {
    it('A1: seluruh konstanta utama dibekukan dan sesuai spesifikasi proyek', () => {
      const { context } = createCoreContext({ files: ['App_Constants.gs'] });

      assert.equal(Object.isFrozen(context.APP_META), true);
      assert.equal(Object.isFrozen(context.APP_SHEET_NAMES), true);
      assert.equal(Object.isFrozen(context.APP_ROLES), true);
      assert.equal(Object.isFrozen(context.APP_VERIFIER_TEAMS), true);
      assert.equal(Object.isFrozen(context.APP_DOCUMENT_RULES), true);
      assert.equal(Object.isFrozen(context.APP_CONFIG_DEFAULTS), true);

      assert.equal(Object.keys(toHost(context.APP_SHEET_NAMES)).length, 17);
      assert.equal(Object.keys(toHost(context.APP_ROLES)).length, 9);
      assert.equal(Object.keys(toHost(context.APP_VERIFIER_TEAMS)).length, 6);
      assert.equal(Object.keys(toHost(context.APP_ROLE_TO_TEAM_MAP)).length, 6);
      assert.equal(context.APP_ROLE_TO_TEAM_MAP.VERIFIKATOR_GAJI, 'BAGIAN_GAJI');
    });

    it('A2: mematuhi aturan OPEN-01, OPEN-07, dan default aman OPEN-05-SLA / OPEN-06-IMPORT', () => {
      const { context } = createCoreContext({ files: ['App_Constants.gs'] });

      assert.deepEqual(toHost(Object.keys(context.APP_FULFILLMENT_METHODS)).sort(), ['LINK', 'SIMPEG', 'UNGGAH']);
      assert.equal(context.APP_DOCUMENT_RULES.MAX_SIZE_MB, 10);
      assert.equal(context.APP_DOCUMENT_RULES.MAX_SIZE_BYTES, 10485760);
      assert.deepEqual(toHost(context.APP_DOCUMENT_RULES.ALLOWED_MIME_TYPES), [
        'application/pdf',
        'image/jpeg',
        'image/png'
      ]);
      assert.deepEqual(toHost(context.APP_DOCUMENT_RULES.ALLOWED_EXTENSIONS), ['pdf', 'jpg', 'jpeg', 'png']);
      assert.equal(context.APP_DOCUMENT_RULES.ARCHIVE_MODE, 'SOFT_ARCHIVE');
      assert.equal(context.APP_DOCUMENT_RULES.DRIVE_PERMISSION_MODE, 'RESTRICTED');

      assert.equal(context.APP_CONFIG_DEFAULTS.SLA_DAYS_BEFORE_TMT, '');
      assert.equal(context.APP_CONFIG_DEFAULTS.ALLOW_MUKESRA_IMPORT_PENSIUN, false);
      assert.equal(context.APP_CONFIG_DEFAULTS.ENABLE_EMAIL_NOTIFICATIONS, false);
    });
  });

  describe('Grup B — App_Config.gs', () => {
    it('B1: fallback aman ke DEV bila APP_ENV kosong atau tidak valid', () => {
      const empty = createCoreContext();
      assert.equal(empty.context.getAppEnvironment(), 'DEV');
      assert.equal(empty.context.isDevelopmentEnvironment(), true);
      assert.equal(empty.context.isProductionEnvironment(), false);
      assert.equal(empty.context.isStagingEnvironment(), false);

      const unknown = createCoreContext({ properties: { APP_ENV: 'QA_INVALID' } });
      assert.equal(unknown.context.getAppEnvironment(), 'DEV');
    });

    it('B2: memisahkan environment DEV/STG/PROD dan meng-clamp MAX_UPLOAD_MB serta SESSION_TTL_SECONDS', () => {
      const stg = createCoreContext({
        properties: {
          APP_ENV: ' stg ',
          DB_SPREADSHEET_ID: '1AbCdEfGhIjKlMnOpQrStUvWxYz',
          DRIVE_ROOT_FOLDER_ID: '9ZyXwVuTsRqPoNmLkJiHgFeDcBa',
          MAX_UPLOAD_MB: '99',
          SESSION_TTL_SECONDS: '10',
          ENABLE_EMAIL_NOTIFICATIONS: 'true',
          SLA_DAYS_BEFORE_TMT: '30',
          ALLOW_MUKESRA_IMPORT_PENSIUN: 'false'
        }
      });

      assert.equal(stg.context.isStagingEnvironment(), true);
      const cfg = toHost(stg.context.getAppConfig());
      assert.equal(cfg.env, 'STG');
      assert.equal(cfg.maxUploadMb, 10);
      assert.equal(cfg.maxUploadBytes, 10485760);
      assert.equal(cfg.sessionTtlSeconds, 300);
      assert.equal(cfg.enableEmailNotifications, true);
      assert.equal(cfg.slaDaysBeforeTmt, 30);
      assert.equal(cfg.allowMukesraImportPensiun, false);
    });

    it('B3: getRequiredScriptProperty melempar INTERNAL_ERROR jika belum diatur', () => {
      const { context } = createCoreContext();
      assert.throws(
        () => context.getRequiredScriptProperty('DB_SPREADSHEET_ID'),
        (err) => err.isApiError === true && err.code === 'INTERNAL_ERROR' && err.field === 'DB_SPREADSHEET_ID'
      );

      const filled = createCoreContext({ properties: { DB_SPREADSHEET_ID: 'SHEET_DUMMY_ID_123456' } });
      assert.equal(filled.context.getRequiredScriptProperty('DB_SPREADSHEET_ID'), 'SHEET_DUMMY_ID_123456');
    });

    it('B4: validateRuntimeConfig melaporkan missingKeys dan peringatan OPEN-03-PROD pada PROD', () => {
      const missing = createCoreContext({ properties: { APP_ENV: 'PROD' } });
      const res = toHost(missing.context.validateRuntimeConfig());
      assert.equal(res.valid, false);
      assert.equal(res.env, 'PROD');
      assert.deepEqual(res.missingKeys.sort(), ['DB_SPREADSHEET_ID', 'DRIVE_ROOT_FOLDER_ID']);
      assert.ok(res.warnings.some((w) => w.includes('OPEN-03-PROD')));
      assert.ok(res.warnings.some((w) => w.includes('OPEN-05-SLA')));

      const complete = createCoreContext({
        properties: {
          APP_ENV: 'PROD',
          DB_SPREADSHEET_ID: 'SHEET_PROD_DUMMY_ID_1234',
          DRIVE_ROOT_FOLDER_ID: 'FOLDER_PROD_DUMMY_ID_5678',
          AUTH_PROVIDER_MODE: 'WORKSPACE_SSO',
          SLA_DAYS_BEFORE_TMT: '14'
        }
      });
      const ok = toHost(complete.context.validateRuntimeConfig());
      assert.equal(ok.valid, true);
      assert.deepEqual(ok.missingKeys, []);
      assert.deepEqual(ok.warnings, []);
    });

    it('B5: getPublicConfigSummary menyamarkan ID eksternal tanpa membocorkan raw ID', () => {
      const rawSheet = '1SecretSpreadsheetId999';
      const rawFolder = '9SecretDriveFolderId888';
      const { context } = createCoreContext({
        properties: {
          DB_SPREADSHEET_ID: rawSheet,
          DRIVE_ROOT_FOLDER_ID: rawFolder
        }
      });

      const summary = toHost(context.getPublicConfigSummary());
      assert.equal(summary.hasSpreadsheetId, true);
      assert.equal(summary.hasDriveRootFolderId, true);
      assert.ok(!JSON.stringify(summary).includes(rawSheet));
      assert.ok(!JSON.stringify(summary).includes(rawFolder));
      assert.equal(summary.spreadsheetIdMasked, '1Se****999');
      assert.equal(summary.driveRootFolderIdMasked, '9Se****888');
    });

    it('B6: setEnvironmentConfig menerima key valid dan menolak key/nilai ilegal dengan VALIDATION_ERROR', () => {
      const { context, propStore } = createCoreContext();

      const updated = toHost(context.setEnvironmentConfig({
        APP_ENV: 'stg',
        MAX_UPLOAD_MB: 8,
        SESSION_TTL_SECONDS: 7200,
        ENABLE_EMAIL_NOTIFICATIONS: false,
        SLA_DAYS_BEFORE_TMT: ''
      }));
      assert.deepEqual(updated.updatedKeys, [
        'APP_ENV',
        'ENABLE_EMAIL_NOTIFICATIONS',
        'MAX_UPLOAD_MB',
        'SESSION_TTL_SECONDS',
        'SLA_DAYS_BEFORE_TMT'
      ]);
      assert.equal(propStore.APP_ENV, 'STG');
      assert.equal(propStore.MAX_UPLOAD_MB, '8');

      assert.throws(
        () => context.setEnvironmentConfig({ UNKNOWN_SECRET_KEY: 'abc' }),
        (err) => err.isApiError === true && err.code === 'VALIDATION_ERROR'
      );
      assert.throws(
        () => context.setEnvironmentConfig({ MAX_UPLOAD_MB: 25 }),
        (err) => err.isApiError === true && err.code === 'VALIDATION_ERROR'
      );
      assert.throws(
        () => context.setEnvironmentConfig({ APP_ENV: 'LOCAL' }),
        (err) => err.isApiError === true && err.code === 'VALIDATION_ERROR'
      );
    });
  });

  describe('Grup C — App_Validator.gs Field Validators', () => {
    it('C1: validateNip menjaga digit nol dan menolak tipe number/panjang salah/huruf', () => {
      const { context } = createCoreContext();

      const okLeadZero = toHost(context.validateNip('007001011995031000'));
      assert.equal(okLeadZero.valid, true);
      assert.equal(okLeadZero.value, '007001011995031000');

      const okSpaces = toHost(context.validateNip('19700101 199503 1 001'));
      assert.equal(okSpaces.valid, true);
      assert.equal(okSpaces.value, '197001011995031001');

      assert.equal(context.validateNip(197001011995031001).valid, false);
      assert.equal(context.validateNip('19700101199503100').valid, false);
      assert.equal(context.validateNip('19700101199503100A').valid, false);
    });

    it('C2: validateNoHp, validateLksdm, validateEnum, validateEmail, dan validateUsername', () => {
      const { context } = createCoreContext();

      assert.equal(context.validateNoHp('0812-0000-0001', true).value, '081200000001');
      assert.equal(context.validateNoHp('+62 812 0000 0001', true).value, '+6281200000001');
      assert.equal(context.validateNoHp('12345', true).valid, false);

      assert.equal(context.validateLksdm('1', true).value, '1');
      assert.equal(context.validateLksdm('8', true).value, '8');
      assert.equal(context.validateLksdm('9', true).valid, false);

      assert.equal(context.validateEnum('PENSIUN', ['PENSIUN', 'MUTASI'], true, 'processType').value, 'PENSIUN');
      assert.equal(context.validateEnum('INVALID', ['PENSIUN', 'MUTASI'], true, 'processType').valid, false);

      assert.equal(context.validateEmail('  Dummy.User@Example.ID  ', true).value, 'dummy.user@example.id');
      assert.equal(context.validateEmail('bukan-email', true).valid, false);

      assert.equal(context.validateUsername('  Admin.Data_1  ').value, 'admin.data_1');
      assert.equal(context.validateUsername('ab').valid, false);
      assert.equal(context.validateUsername('user name').valid, false);
    });

    it('C3: validateIsoDate, validatePeriodId, derivePeriodIdFromTmt, validateSafeHttpUrl, dan validatePaginationParams', () => {
      const { context } = createCoreContext();

      assert.equal(context.validateIsoDate('2028-02-29', true).valid, true);
      assert.equal(context.validateIsoDate('2027-02-29', true).valid, false);
      assert.equal(context.validateIsoDate('2027-04-31', true).valid, false);
      assert.equal(context.validateIsoDate('01-01-2027', true).valid, false);

      assert.equal(context.validatePeriodId('PRD-2027-01', true).valid, true);
      assert.equal(context.validatePeriodId('PRD-2027-13', true).valid, false);
      assert.equal(context.derivePeriodIdFromTmt('2027-09-01'), 'PRD-2027-09');
      assert.throws(() => context.derivePeriodIdFromTmt('2027-02-29'), (err) => err.code === 'VALIDATION_ERROR');

      assert.equal(context.validateSafeHttpUrl('https://example.go.id/doc.pdf', true).valid, true);
      assert.equal(context.validateSafeHttpUrl('javascript:alert(1)', true).valid, false);
      assert.equal(context.validateSafeHttpUrl('data:text/html,<h1>x</h1>', true).valid, false);
      assert.equal(context.validateSafeHttpUrl('file:///etc/passwd', true).valid, false);

      assert.deepEqual(toHost(context.validatePaginationParams({ page: 0, pageSize: 500, sortDir: 'DESC' })), {
        page: 1,
        pageSize: 100,
        sortDir: 'desc'
      });
    });
  });

  describe('Grup D — Domain Validators OPEN-01 & OPEN-07', () => {
    it('D1: validateVerificationCombination menegakkan seluruh aturan status OPEN-01', () => {
      const { context } = createCoreContext();

      assert.equal(
        context.validateVerificationCombination({ isChecked: false, fulfillmentMethod: '' }).derivedStatus,
        'BELUM_DIVERIFIKASI'
      );
      assert.equal(
        context.validateVerificationCombination({ isChecked: false, fulfillmentMethod: 'UNGGAH' }).derivedStatus,
        'DALAM_PROSES'
      );

      const revNoNotes = toHost(context.validateVerificationCombination({ isChecked: false, needsRevision: true }));
      assert.equal(revNoNotes.valid, false);
      assert.equal(revNoNotes.errorCode, 'VALIDATION_ERROR');

      const revOk = toHost(context.validateVerificationCombination({
        isChecked: false,
        needsRevision: true,
        verificationNotes: 'Dokumen buram, unggah ulang.'
      }));
      assert.equal(revOk.valid, true);
      assert.equal(revOk.derivedStatus, 'PERLU_PERBAIKAN');

      const checkedNoMethod = toHost(context.validateVerificationCombination({ isChecked: true }));
      assert.equal(checkedNoMethod.valid, false);
      assert.equal(checkedNoMethod.errorCode, 'INVALID_STATUS_COMBINATION');

      const checkedUnggahNoDoc = toHost(context.validateVerificationCombination({ isChecked: true, fulfillmentMethod: 'UNGGAH' }));
      assert.equal(checkedUnggahNoDoc.valid, false);
      assert.equal(checkedUnggahNoDoc.errorCode, 'INVALID_STATUS_COMBINATION');

      const checkedUnggahOk = toHost(context.validateVerificationCombination({
        isChecked: true,
        fulfillmentMethod: 'UNGGAH',
        activeDocumentId: 'DOC-202701-00001'
      }));
      assert.equal(checkedUnggahOk.valid, true);
      assert.equal(checkedUnggahOk.derivedStatus, 'TERVERIFIKASI');

      const checkedLinkBad = toHost(context.validateVerificationCombination({
        isChecked: true,
        fulfillmentMethod: 'LINK',
        documentUrl: 'javascript:alert(1)'
      }));
      assert.equal(checkedLinkBad.valid, false);
      assert.equal(checkedLinkBad.errorCode, 'INVALID_STATUS_COMBINATION');

      const checkedSimpegOk = toHost(context.validateVerificationCombination({
        isChecked: true,
        fulfillmentMethod: 'SIMPEG',
        simpegConfirmed: true
      }));
      assert.equal(checkedSimpegOk.valid, true);
      assert.equal(checkedSimpegOk.derivedStatus, 'TERVERIFIKASI');

      const uncheckNoNotes = toHost(context.validateVerificationCombination({
        isChecked: false,
        wasPreviouslyChecked: true
      }));
      assert.equal(uncheckNoNotes.valid, false);
      assert.equal(uncheckNoNotes.errorCode, 'VALIDATION_ERROR');

      const uncheckOk = toHost(context.validateVerificationCombination({
        isChecked: false,
        wasPreviouslyChecked: true,
        verificationNotes: 'Revisi dokumen atas permintaan tim.'
      }));
      assert.equal(uncheckOk.valid, true);
      assert.equal(uncheckOk.derivedStatus, 'BELUM_DIVERIFIKASI');
    });

    it('D2: validateUploadFileMeta menegakkan format & batas 10 MB OPEN-07', () => {
      const { context } = createCoreContext();

      const okPdf = toHost(context.validateUploadFileMeta({
        filename: 'Surat_Bebas_BMN.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 10485760
      }));
      assert.equal(okPdf.valid, true);
      assert.equal(okPdf.normalized.extension, 'pdf');

      const okJpg = toHost(context.validateUploadFileMeta({
        filename: 'bukti.JPG',
        mimeType: 'image/jpeg',
        fileSizeBytes: 250000
      }));
      assert.equal(okJpg.valid, true);

      const badType = toHost(context.validateUploadFileMeta({
        filename: 'macro.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        fileSizeBytes: 1000
      }));
      assert.equal(badType.valid, false);
      assert.equal(badType.errorCode, 'FILE_TYPE_INVALID');

      const tooBig = toHost(context.validateUploadFileMeta({
        filename: 'scan.png',
        mimeType: 'image/png',
        fileSizeBytes: 10485761
      }));
      assert.equal(tooBig.valid, false);
      assert.equal(tooBig.errorCode, 'FILE_SIZE_EXCEEDED');

      const zeroSize = toHost(context.validateUploadFileMeta({
        filename: 'kosong.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 0
      }));
      assert.equal(zeroSize.valid, false);
      assert.equal(zeroSize.errorCode, 'VALIDATION_ERROR');
    });
  });

  describe('Grup E — Error Handler & Integrasi 6 File Core', () => {
    it('E1: runWithErrorHandler memetakan domain error vs crash tanpa membocorkan rahasia', () => {
      const { context, spy } = createCoreContext();

      const valErr = toHost(context.runWithErrorHandler(() => {
        context.assertValidOrThrow(context.validateNip('123'), 'NIP salah');
      }));
      assert.equal(valErr.success, false);
      assert.equal(valErr.errors[0].code, 'VALIDATION_ERROR');
      assert.match(valErr.requestId, REQUEST_ID_REGEX);
      assert.match(valErr.timestamp, WIB_TIMESTAMP_REGEX);

      const secret = 'TOP_SECRET_CREDENTIAL_XYZ';
      const crashErr = toHost(context.runWithErrorHandler(() => {
        throw new Error(`Fatal: ${secret}`);
      }));
      assert.equal(crashErr.success, false);
      assert.equal(crashErr.errors[0].code, 'INTERNAL_ERROR');
      assert.ok(!JSON.stringify(crashErr).includes(secret));
      assert.equal(spy.consoleErrors.length, 1);
    });

    it('E2: seluruh 6 file *.gs core dimuat bersamaan tanpa konflik nama dan bebas akses Sheets/Drive', () => {
      const { context } = createCoreContext({
        properties: {
          APP_ENV: 'DEV',
          DB_SPREADSHEET_ID: '1DummySheetIdForIntegration',
          DRIVE_ROOT_FOLDER_ID: '9DummyFolderIdForIntegration'
        }
      });

      assert.equal(typeof context.SpreadsheetApp, 'undefined');
      assert.equal(typeof context.DriveApp, 'undefined');

      const hc = toHost(context.healthCheck());
      assert.equal(hc.success, true);
      assert.equal(hc.data.routerReady, true);

      context.registerApiRoute('config.check', {
        requiresAuth: false,
        handler: (ctx) => {
          const validNip = context.assertValidOrThrow(context.validateNip(ctx.payload.nip));
          return {
            nip: validNip,
            periodId: context.derivePeriodIdFromTmt(ctx.payload.tmt),
            config: context.getPublicConfigSummary()
          };
        }
      });

      const okRes = toHost(context.apiRequest({
        action: 'config.check',
        payload: { nip: '197001011995031001', tmt: '2027-01-01' }
      }));
      assert.equal(okRes.success, true);
      assert.equal(okRes.data.nip, '197001011995031001');
      assert.equal(okRes.data.periodId, 'PRD-2027-01');
      assert.equal(okRes.data.config.env, 'DEV');
      assert.ok(!JSON.stringify(okRes).includes('1DummySheetIdForIntegration'));

      const badRes = toHost(context.apiRequest({
        action: 'config.check',
        payload: { nip: 'SALAH', tmt: '2027-01-01' }
      }));
      assert.equal(badRes.success, false);
      assert.equal(badRes.errors[0].code, 'VALIDATION_ERROR');
      assert.equal(badRes.errors[0].field, 'nip');
    });
  });
});
