'use strict';

/**
 * Unit & integration test runtime JS mock lokal untuk Modul 1.3:
 *   - src/backend/core/App_Response.gs
 *   - src/backend/core/App_Router.gs
 *   - src/frontend/scripts/Script_API.html
 *   - Integrasi dengan src/backend/core/Code.gs
 *
 * Zero-dependency (node:test, node:assert/strict, node:vm, node:fs, node:path).
 * Dijalankan dari root repo:
 *   node --test tests/unit/Test_Router_API.mock.test.js
 *
 * Ekstensi .js otomatis dilewati oleh deployment/flatten-for-clasp.ps1.
 */

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = path.resolve(__dirname, '..', '..');
const CODE_GS_SOURCE = fs.readFileSync(path.join(ROOT_DIR, 'src', 'backend', 'core', 'Code.gs'), 'utf8');
const APP_RESPONSE_SOURCE = fs.readFileSync(path.join(ROOT_DIR, 'src', 'backend', 'core', 'App_Response.gs'), 'utf8');
const APP_ROUTER_SOURCE = fs.readFileSync(path.join(ROOT_DIR, 'src', 'backend', 'core', 'App_Router.gs'), 'utf8');
const SCRIPT_API_HTML = fs.readFileSync(path.join(ROOT_DIR, 'src', 'frontend', 'scripts', 'Script_API.html'), 'utf8');

const EXPECTED_ENVELOPE_KEYS = [
  'success',
  'message',
  'data',
  'errors',
  'meta',
  'requestId',
  'timestamp'
];

const EXPECTED_ERROR_CODES = [
  'AUTH_INVALID_CREDENTIALS',
  'AUTH_UNAUTHENTICATED',
  'AUTH_SESSION_EXPIRED',
  'AUTH_USER_INACTIVE',
  'RBAC_FORBIDDEN',
  'RBAC_COLUMN_FORBIDDEN',
  'VALIDATION_ERROR',
  'DUPLICATE_NIP_PROCESS',
  'NIP_NOT_FOUND',
  'INVALID_STATUS_COMBINATION',
  'RECORD_FINALIZED_LOCKED',
  'PERIOD_CLOSED',
  'VERSION_CONFLICT',
  'FILE_TYPE_INVALID',
  'FILE_SIZE_EXCEEDED',
  'INTERNAL_ERROR'
];

const REQUEST_ID_REGEX = /^REQ-\d{8}-[A-F0-9]{8}$/;
const WIB_TIMESTAMP_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+07:00$/;
const CLIENT_REQ_ID_REGEX = /^CLI-\d+-\d{3,}$/;

function toHost(value) {
  return JSON.parse(JSON.stringify(value));
}

function formatDateWib(date, pattern) {
  assert.equal(
    Object.prototype.toString.call(date),
    '[object Date]',
    'Utilities.formatDate harus menerima objek Date (aman lintas realm VM)'
  );
  assert.ok(Number.isFinite(date.getTime()), 'Nilai waktu Date harus valid');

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
  throw new Error(`Pola format Utilities.formatDate tidak didukung mock: ${pattern}`);
}

/**
 * Factory sandbox VM terisolasi untuk backend GAS (pilihan memuat Code.gs / App_Response.gs / App_Router.gs).
 */
function createBackendContext(options = {}) {
  const spy = {
    consoleErrors: [],
    formatDateCalls: [],
    getUuidCalls: 0
  };

  let uuidCounter = 0;
  const sandbox = {
    Utilities: {
      formatDate(date, timeZone, format) {
        spy.formatDateCalls.push({ timeZone, format });
        assert.equal(timeZone, 'Asia/Jakarta');
        return formatDateWib(date, format);
      },
      getUuid() {
        spy.getUuidCalls += 1;
        if (options.uuid) {
          return options.uuid;
        }
        uuidCounter += 1;
        const tail = String(uuidCounter).padStart(8, '0');
        return `deadbeef-${tail.slice(0, 4)}-4000-8000-000000000000`;
      }
    },
    HtmlService: {
      XFrameOptionsMode: Object.freeze({ DEFAULT: 'DEFAULT', ALLOWALL: 'ALLOWALL' }),
      createTemplateFromFile() {
        return { evaluate() { return this; }, setTitle() { return this; }, addMetaTag() { return this; }, setXFrameOptionsMode() { return this; } };
      },
      createHtmlOutputFromFile() {
        return { getContent() { return ''; } };
      },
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

  if (Object.prototype.hasOwnProperty.call(options, 'authenticateSessionToken')) {
    sandbox.authenticateSessionToken = options.authenticateSessionToken;
  }
  if (Object.prototype.hasOwnProperty.call(options, 'authorizeApiRequest')) {
    sandbox.authorizeApiRequest = options.authorizeApiRequest;
  }

  // Sengaja biarkan SpreadsheetApp, DriveApp, CacheService, LockService, PropertiesService undefined.
  const context = vm.createContext(sandbox);

  if (options.includeCode !== false) {
    vm.runInContext(CODE_GS_SOURCE, context, { filename: 'Code.gs' });
  }
  vm.runInContext(APP_RESPONSE_SOURCE, context, { filename: 'App_Response.gs' });
  if (options.includeRouter !== false) {
    vm.runInContext(APP_ROUTER_SOURCE, context, { filename: 'App_Router.gs' });
  }

  return { context, spy };
}

/**
 * Mengekstrak kode JS di dalam tag <script> dari Script_API.html dan menjalankannya di sandbox browser mock.
 */
function createFrontendApiContext(options = {}) {
  const match = SCRIPT_API_HTML.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(match, 'Script_API.html harus memiliki tepat satu blok <script>...</script>');
  const jsCode = match[1];

  const windowObj = {};
  if (options.gasRun) {
    windowObj.google = {
      script: {
        run: options.gasRun
      }
    };
  }

  const sandbox = {
    window: windowObj,
    setTimeout,
    clearTimeout,
    Date,
    Promise,
    Error,
    Object,
    Array,
    String,
    Boolean
  };
  sandbox.globalThis = sandbox;

  const context = vm.createContext(sandbox);
  vm.runInContext(jsCode, context, { filename: 'Script_API.js' });
  return { api: windowObj.MukesraAPI, windowObj };
}

function createGasRunMock(behavior) {
  const calls = [];
  function makeRunner(state) {
    return {
      withSuccessHandler(fn) {
        return makeRunner({ ...state, onSuccess: fn });
      },
      withFailureHandler(fn) {
        return makeRunner({ ...state, onFailure: fn });
      },
      apiRequest(envelope) {
        calls.push({ method: 'apiRequest', envelope });
        if (behavior.apiRequest) {
          behavior.apiRequest(envelope, state.onSuccess, state.onFailure);
        }
      },
      healthCheck() {
        calls.push({ method: 'healthCheck' });
        if (behavior.healthCheck) {
          behavior.healthCheck(state.onSuccess, state.onFailure);
        }
      }
    };
  }
  return { run: makeRunner({}), calls };
}

function assertEnvelope(env, expectedSuccess) {
  const plain = toHost(env);
  assert.deepEqual(Object.keys(plain).sort(), [...EXPECTED_ENVELOPE_KEYS].sort());
  assert.equal(typeof plain.success, 'boolean');
  if (typeof expectedSuccess === 'boolean') {
    assert.equal(plain.success, expectedSuccess);
  }
  assert.equal(typeof plain.message, 'string');
  assert.ok(Array.isArray(plain.errors));
  assert.match(plain.requestId, REQUEST_ID_REGEX);
  assert.match(plain.timestamp, WIB_TIMESTAMP_REGEX);
  return plain;
}

describe('TC-CORE-1.3-02 — Unit & Integration Test Mock (Modul 1.3 Router & API Gateway)', () => {
  describe('Grup A — App_Response.gs', () => {
    it('A1: menyediakan tepat 16 kode error resmi sesuai API_CONTRACT.md', () => {
      const { context } = createBackendContext({ includeCode: false, includeRouter: false });
      const keys = Object.keys(toHost(context.API_ERROR_CODES)).sort();
      assert.deepEqual(keys, [...EXPECTED_ERROR_CODES].sort());
      assert.equal(context.isValidApiErrorCode('VERSION_CONFLICT'), true);
      assert.equal(context.isValidApiErrorCode('UNKNOWN_CUSTOM_CODE'), false);
    });

    it('A2: createApiSuccessResponse, createApiErrorResponse, dan fallback kode error tak dikenal', () => {
      const { context } = createBackendContext({ includeCode: false, includeRouter: false });

      const ok = assertEnvelope(
        context.createApiSuccessResponse({ id: 1 }, 'Berhasil', { pagination: null }),
        true
      );
      assert.deepEqual(ok.data, { id: 1 });
      assert.equal(ok.message, 'Berhasil');
      assert.deepEqual(ok.errors, []);
      assert.deepEqual(ok.meta, { pagination: null });

      const badUnknown = assertEnvelope(
        context.createApiErrorResponse('TIDAK_TERDAFTAR', 'Gagal proses', [{ field: 'nip', message: 'NIP salah' }]),
        false
      );
      assert.equal(badUnknown.data, null);
      assert.equal(badUnknown.errors.length, 1);
      assert.equal(badUnknown.errors[0].code, 'INTERNAL_ERROR');
      assert.equal(badUnknown.errors[0].field, 'nip');

      const badValid = assertEnvelope(
        context.createApiErrorResponse('VALIDATION_ERROR', 'Input kosong', null, null, 'REQ-20261223-AABBCCDD'),
        false
      );
      assert.equal(badValid.requestId, 'REQ-20261223-AABBCCDD');
      assert.equal(badValid.errors[0].code, 'VALIDATION_ERROR');
      assert.equal(badValid.errors[0].field, null);
    });

    it('A3: createPaginationMeta menghitung totalPages termasuk totalItems === 0', () => {
      const { context } = createBackendContext({ includeCode: false, includeRouter: false });

      assert.deepEqual(toHost(context.createPaginationMeta(1, 25, 0)), {
        pagination: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 }
      });
      assert.deepEqual(toHost(context.createPaginationMeta(2, 10, 23)), {
        pagination: { page: 2, pageSize: 10, totalItems: 23, totalPages: 3 }
      });
      assert.deepEqual(toHost(context.createPaginationMeta(0, -5, -1)), {
        pagination: { page: 1, pageSize: 10, totalItems: 0, totalPages: 0 }
      });
    });

    it('A4: createApiException & normalizeExceptionToApiError membedakan domain error vs unexpected error tanpa kebocoran', () => {
      const { context, spy } = createBackendContext({ includeCode: false, includeRouter: false });

      const domainErr = context.createApiException('RECORD_FINALIZED_LOCKED', 'Data sudah FINAL.', 'recordId');
      const domainRes = assertEnvelope(context.normalizeExceptionToApiError(domainErr), false);
      assert.equal(domainRes.errors[0].code, 'RECORD_FINALIZED_LOCKED');
      assert.equal(domainRes.errors[0].field, 'recordId');
      assert.equal(spy.consoleErrors.length, 0);

      const secret = 'SECRET_DB_PASSWORD_999';
      const unexpectedRes = assertEnvelope(
        context.normalizeExceptionToApiError(new Error(`Crash: ${secret}`)),
        false
      );
      assert.equal(unexpectedRes.errors[0].code, 'INTERNAL_ERROR');
      assert.ok(!JSON.stringify(unexpectedRes).includes(secret), 'Pesan error internal tidak boleh bocor');
      assert.equal(spy.consoleErrors.length, 1);
    });

    it('A5: generateRequestId & getWibTimestamp berjalan standalone tanpa Code.gs', () => {
      const { context } = createBackendContext({ includeCode: false, includeRouter: false, uuid: '1122-3344-5566-7788' });
      const reqId = context.generateRequestId();
      assert.match(reqId, REQUEST_ID_REGEX);
      assert.ok(reqId.endsWith('-11223344'));
      assert.match(context.getWibTimestamp(), WIB_TIMESTAMP_REGEX);
    });
  });

  describe('Grup B — App_Router.gs Validasi Amplop & Action', () => {
    it('B1: menolak amplop null, array, dan primitif dengan VALIDATION_ERROR', () => {
      const { context } = createBackendContext({ includeCode: false });
      for (const badEnv of [null, undefined, [], 'ping', 42]) {
        const res = assertEnvelope(context.dispatchApiRequest(badEnv), false);
        assert.equal(res.errors[0].code, 'VALIDATION_ERROR');
      }
    });

    it('B2: memvalidasi action, periodId, expectedVersion, clientRequestId, dan payload', () => {
      const { context } = createBackendContext({ includeCode: false });

      const badCases = [
        { env: { action: '' }, field: 'action' },
        { env: { action: '../hack' }, field: 'action' },
        { env: { action: 'system.ping', periodId: 'PRD-2027-13' }, field: 'periodId' },
        { env: { action: 'system.ping', periodId: '2027-01' }, field: 'periodId' },
        { env: { action: 'system.ping', expectedVersion: 0 }, field: 'expectedVersion' },
        { env: { action: 'system.ping', expectedVersion: -2 }, field: 'expectedVersion' },
        { env: { action: 'system.ping', expectedVersion: 1.5 }, field: 'expectedVersion' },
        { env: { action: 'system.ping', expectedVersion: '2' }, field: 'expectedVersion' },
        { env: { action: 'system.ping', clientRequestId: 'X'.repeat(101) }, field: 'clientRequestId' },
        { env: { action: 'system.ping', payload: [] }, field: 'payload' },
        { env: { action: 'system.ping', payload: 'invalid' }, field: 'payload' }
      ];

      for (const tc of badCases) {
        const res = assertEnvelope(context.dispatchApiRequest(tc.env), false);
        assert.equal(res.errors[0].code, 'VALIDATION_ERROR');
        assert.equal(res.errors[0].field, tc.field, `Harus menunjuk field ${tc.field}`);
      }

      const validRes = assertEnvelope(
        context.dispatchApiRequest({
          action: 'system.ping',
          periodId: 'PRD-2027-01',
          expectedVersion: 2,
          clientRequestId: 'CLI-1766380000-001'
        }),
        true
      );
      assert.equal(validRes.data.pong, true);
    });

    it('B3: action tidak terdaftar ditolak dengan VALIDATION_ERROR field action', () => {
      const { context } = createBackendContext({ includeCode: false });
      const res = assertEnvelope(context.dispatchApiRequest({ action: 'unknown.action' }), false);
      assert.equal(res.errors[0].code, 'VALIDATION_ERROR');
      assert.equal(res.errors[0].field, 'action');
    });
  });

  describe('Grup C — App_Router.gs Route Bawaan & Registrasi', () => {
    it('C1: route bawaan system.ping dan system.health berjalan benar', () => {
      const { context } = createBackendContext({ includeCode: false });

      const ping = assertEnvelope(
        context.dispatchApiRequest({ action: 'system.ping', clientRequestId: 'CLI-001' }),
        true
      );
      assert.deepEqual(ping.data, {
        pong: true,
        module: '1.3-router-gateway',
        routerReady: true,
        clientRequestId: 'CLI-001'
      });

      const health = assertEnvelope(
        context.dispatchApiRequest({ action: 'system.health' }),
        true
      );
      assert.equal(health.data.routerReady, true);
      assert.ok(health.data.registeredActionsCount >= 3);
    });

    it('C2: registerApiRoute menolak duplikat tanpa override dan mendukung override eksplisit', () => {
      const { context } = createBackendContext({ includeCode: false });

      context.registerApiRoute('demo.echo', {
        requiresAuth: false,
        handler: (ctx) => ({ echoed: ctx.payload.text })
      });

      assert.throws(
        () => context.registerApiRoute('demo.echo', { requiresAuth: false, handler: () => ({}) }),
        /sudah terdaftar/
      );

      const first = assertEnvelope(
        context.dispatchApiRequest({ action: 'demo.echo', payload: { text: 'halo' } }),
        true
      );
      assert.deepEqual(first.data, { echoed: 'halo' });

      context.registerApiRoute('demo.echo', {
        requiresAuth: false,
        override: true,
        handler: () => context.createApiSuccessResponse({ overridden: true }, 'Override OK')
      });

      const second = assertEnvelope(
        context.dispatchApiRequest({ action: 'demo.echo' }),
        true
      );
      assert.deepEqual(second.data, { overridden: true });
      assert.equal(second.message, 'Override OK');
    });

    it('C3: memetakan exception handler (domain vs unexpected) sesuai kontrak', () => {
      const { context } = createBackendContext({ includeCode: false });

      context.registerApiRoute('demo.domainErr', {
        requiresAuth: false,
        handler: () => { throw context.createApiException('DUPLICATE_NIP_PROCESS', 'NIP sudah ada.', 'nip'); }
      });
      context.registerApiRoute('demo.crash', {
        requiresAuth: false,
        handler: () => { throw new Error('INTERNAL_SECRET_CRASH_VALUE'); }
      });

      const dom = assertEnvelope(context.dispatchApiRequest({ action: 'demo.domainErr' }), false);
      assert.equal(dom.errors[0].code, 'DUPLICATE_NIP_PROCESS');
      assert.equal(dom.errors[0].field, 'nip');

      const crash = assertEnvelope(context.dispatchApiRequest({ action: 'demo.crash' }), false);
      assert.equal(crash.errors[0].code, 'INTERNAL_ERROR');
      assert.ok(!JSON.stringify(crash).includes('INTERNAL_SECRET_CRASH_VALUE'));
    });
  });

  describe('Grup D — App_Router.gs Auth & RBAC Fail-Closed', () => {
    it('D1: route terproteksi tanpa sessionToken ditolak AUTH_UNAUTHENTICATED', () => {
      const { context } = createBackendContext({ includeCode: false });
      const res = assertEnvelope(context.dispatchApiRequest({ action: 'system.routes' }), false);
      assert.equal(res.errors[0].code, 'AUTH_UNAUTHENTICATED');
      assert.equal(res.errors[0].field, 'sessionToken');
    });

    it('D2: dengan sessionToken saat authenticateSessionToken belum terpasang -> fail-closed INTERNAL_ERROR', () => {
      const { context } = createBackendContext({ includeCode: false });
      const res = assertEnvelope(
        context.dispatchApiRequest({ action: 'system.routes', sessionToken: 'tok-dummy-1' }),
        false
      );
      assert.equal(res.errors[0].code, 'INTERNAL_ERROR');
    });

    it('D3: meneruskan error AUTH_SESSION_EXPIRED & AUTH_USER_INACTIVE dari hook Auth', () => {
      const expired = createBackendContext({
        includeCode: false,
        authenticateSessionToken: () => ({ valid: false, code: 'AUTH_SESSION_EXPIRED', message: 'Sesi habis.' })
      });
      const resExp = assertEnvelope(
        expired.context.dispatchApiRequest({ action: 'system.routes', sessionToken: 'tok-exp' }),
        false
      );
      assert.equal(resExp.errors[0].code, 'AUTH_SESSION_EXPIRED');

      const inactive = createBackendContext({
        includeCode: false,
        authenticateSessionToken: () => ({ valid: false, code: 'AUTH_USER_INACTIVE', message: 'Akun nonaktif.' })
      });
      const resInact = assertEnvelope(
        inactive.context.dispatchApiRequest({ action: 'system.routes', sessionToken: 'tok-off' }),
        false
      );
      assert.equal(resInact.errors[0].code, 'AUTH_USER_INACTIVE');
    });

    it('D4: menegakkan allowedRoles pada system.routes (ADMIN diizinkan, VERIFIKATOR_BMNP ditolak RBAC_FORBIDDEN)', () => {
      const adminCtx = createBackendContext({
        includeCode: false,
        authenticateSessionToken: () => ({ valid: true, session: { username: 'admin.dummy', roleCode: 'ADMIN' } })
      });
      const ok = assertEnvelope(
        adminCtx.context.dispatchApiRequest({ action: 'system.routes', sessionToken: 'tok-admin' }),
        true
      );
      assert.ok(ok.data.actions.includes('system.ping'));
      assert.ok(ok.data.actions.includes('system.health'));
      assert.ok(ok.data.actions.includes('system.routes'));

      const verifCtx = createBackendContext({
        includeCode: false,
        authenticateSessionToken: () => ({ valid: true, session: { username: 'bmnp.dummy', roleCode: 'VERIFIKATOR_BMNP' } })
      });
      const denied = assertEnvelope(
        verifCtx.context.dispatchApiRequest({ action: 'system.routes', sessionToken: 'tok-bmnp' }),
        false
      );
      assert.equal(denied.errors[0].code, 'RBAC_FORBIDDEN');
    });

    it('D5: meneruskan RBAC_COLUMN_FORBIDDEN dari hook authorizeApiRequest & fail-closed bila resource tanpa guard', () => {
      const guarded = createBackendContext({
        includeCode: false,
        authenticateSessionToken: () => ({ valid: true, session: { username: 'bmnp.dummy', roleCode: 'VERIFIKATOR_BMNP' } }),
        authorizeApiRequest: () => ({ allowed: false, code: 'RBAC_COLUMN_FORBIDDEN', field: 'teamCode', message: 'Akses kolom tim ditolak.' })
      });
      guarded.context.registerApiRoute('verification.submit', {
        requiresAuth: true,
        resource: 'VERIFICATION',
        permissionAction: 'UPDATE',
        handler: () => ({ saved: true })
      });
      const colDenied = assertEnvelope(
        guarded.context.dispatchApiRequest({ action: 'verification.submit', sessionToken: 'tok-bmnp' }),
        false
      );
      assert.equal(colDenied.errors[0].code, 'RBAC_COLUMN_FORBIDDEN');
      assert.equal(colDenied.errors[0].field, 'teamCode');

      const noGuard = createBackendContext({
        includeCode: false,
        authenticateSessionToken: () => ({ valid: true, session: { username: 'admin.dummy', roleCode: 'ADMIN' } })
      });
      noGuard.context.registerApiRoute('verification.submit', {
        requiresAuth: true,
        resource: 'VERIFICATION',
        permissionAction: 'UPDATE',
        handler: () => ({ saved: true })
      });
      const failClosed = assertEnvelope(
        noGuard.context.dispatchApiRequest({ action: 'verification.submit', sessionToken: 'tok-admin' }),
        false
      );
      assert.equal(failClosed.errors[0].code, 'INTERNAL_ERROR');
    });
  });

  describe('Grup E — Integrasi Code.gs + App_Response.gs + App_Router.gs', () => {
    it('E1: healthCheck() mendeteksi routerReady: true dan apiRequest() mendelegasikan ke dispatchApiRequest', () => {
      const { context } = createBackendContext({ includeCode: true, includeRouter: true });

      const hc = assertEnvelope(context.healthCheck(), true);
      assert.equal(hc.data.routerReady, true);
      assert.equal(hc.data.module, '1.2-entry-point');

      const ping = assertEnvelope(
        context.apiRequest({ action: 'system.ping', clientRequestId: 'CLI-1766380000-001' }),
        true
      );
      assert.equal(ping.data.pong, true);
      assert.equal(ping.data.clientRequestId, 'CLI-1766380000-001');

      const sysHealth = assertEnvelope(
        context.apiRequest({ action: 'system.health' }),
        true
      );
      assert.equal(sysHealth.data.routerReady, true);
      assert.equal(sysHealth.data.routerModule, '1.3-router-gateway');
      assert.equal(sysHealth.data.version, '0.1.0-alpha');

      for (const forbidden of ['SpreadsheetApp', 'DriveApp', 'CacheService', 'LockService', 'PropertiesService']) {
        assert.equal(typeof context[forbidden], 'undefined');
      }
    });
  });

  describe('Grup F — Script_API.html Frontend Client', () => {
    it('F1: bebas kode warna hex dan mengekspor API publik frozen', () => {
      assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(SCRIPT_API_HTML), false, 'Script_API.html tidak boleh memuat warna hex');
      const { api } = createFrontendApiContext();
      assert.ok(api, 'window.MukesraAPI harus terdefinisi');
      assert.equal(Object.isFrozen(api), true);
      assert.equal(api.isGasAvailable(), false);
    });

    it('F2: mengelola state sessionToken, activePeriodId, clientRequestId, dan buildRequestEnvelope', () => {
      const { api } = createFrontendApiContext();
      api.setSessionToken('  tok-abc  ');
      api.setActivePeriodId('PRD-2027-01');
      assert.equal(api.getSessionToken(), 'tok-abc');
      assert.equal(api.getActivePeriodId(), 'PRD-2027-01');

      const env = toHost(api.buildRequestEnvelope('getPensiunList', { page: 1 }, { expectedVersion: 3 }));
      assert.equal(env.action, 'getPensiunList');
      assert.equal(env.sessionToken, 'tok-abc');
      assert.equal(env.periodId, 'PRD-2027-01');
      assert.equal(env.expectedVersion, 3);
      assert.match(env.clientRequestId, CLIENT_REQ_ID_REGEX);
      assert.deepEqual(env.payload, { page: 1 });

      api.clearSessionToken();
      assert.equal(api.getSessionToken(), null);
    });

    it('F3: request() sukses, gagal domain + trigger onAuthError, dan rawEnvelope: true', async () => {
      const mock = createGasRunMock({
        apiRequest(envelope, onSuccess) {
          if (envelope.action === 'system.ping') {
            onSuccess({
              success: true,
              message: 'API Gateway aktif',
              data: { pong: true },
              errors: [],
              meta: null,
              requestId: 'REQ-20261223-11112222',
              timestamp: '2026-12-23T10:00:00+07:00'
            });
          } else if (envelope.action === 'auth.check') {
            onSuccess({
              success: false,
              message: 'Sesi kedaluwarsa',
              data: null,
              errors: [{ field: 'sessionToken', code: 'AUTH_SESSION_EXPIRED', message: 'Sesi habis' }],
              meta: null,
              requestId: 'REQ-20261223-33334444',
              timestamp: '2026-12-23T10:00:01+07:00'
            });
          }
        }
      });

      const { api } = createFrontendApiContext({ gasRun: mock.run });
      assert.equal(api.isGasAvailable(), true);

      const authEvents = [];
      const unsubscribe = api.onAuthError((code) => authEvents.push(code));

      const okRes = await api.ping();
      assert.equal(okRes.success, true);
      assert.equal(okRes.data.pong, true);

      await assert.rejects(
        () => api.request('auth.check', {}),
        (err) => err.name === 'MukesraApiError' && err.code === 'AUTH_SESSION_EXPIRED' && err.requestId === 'REQ-20261223-33334444'
      );
      assert.deepEqual(authEvents, ['AUTH_SESSION_EXPIRED']);

      unsubscribe();
      const rawRes = await api.request('auth.check', {}, { rawEnvelope: true });
      assert.equal(rawRes.success, false);
      assert.deepEqual(authEvents, ['AUTH_SESSION_EXPIRED'], 'Listener yang sudah unsubscribe tidak boleh terpanggil');
    });

    it('F4: menangani action kosong, lingkungan non-GAS, failureHandler, dan timeout', async () => {
      const noGas = createFrontendApiContext();
      await assert.rejects(
        () => noGas.api.request(''),
        (err) => err.code === 'VALIDATION_ERROR'
      );
      await assert.rejects(
        () => noGas.api.ping(),
        (err) => err.code === 'INTERNAL_ERROR'
      );

      const failingMock = createGasRunMock({
        apiRequest(_env, _ok, onFailure) {
          onFailure({ message: 'Network drop' });
        }
      });
      const failing = createFrontendApiContext({ gasRun: failingMock.run });
      await assert.rejects(
        () => failing.api.ping(),
        (err) => err.code === 'INTERNAL_ERROR' && err.message.includes('Network drop')
      );

      const slowMock = createGasRunMock({
        apiRequest() {
          // Sengaja tidak pernah memanggil callback untuk memicu timeout.
        }
      });
      const slow = createFrontendApiContext({ gasRun: slowMock.run });
      await assert.rejects(
        () => slow.api.request('system.ping', {}, { timeoutMs: 25 }),
        (err) => err.code === 'INTERNAL_ERROR' && err.message.includes('batas waktu')
      );
    });
  });
});
