'use strict';

/**
 * Unit test runtime JS mock lokal untuk src/backend/core/Code.gs (TC-CORE-1.2-04).
 *
 * Menggunakan modul bawaan Node.js (zero-dependency):
 *   - node:test
 *   - node:assert/strict
 *   - node:vm
 *   - node:fs
 *   - node:path
 *
 * Dijalankan dari root repo:
 *   node --test tests/unit/Test_Code.mock.test.js
 *
 * File ini berekstensi .js sehingga otomatis dilewati oleh deployment/flatten-for-clasp.ps1
 * (yang hanya mengumpulkan *.gs dan *.html).
 */

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const CODE_GS_PATH = path.resolve(__dirname, '..', '..', 'src', 'backend', 'core', 'Code.gs');
const CODE_GS_SOURCE = fs.readFileSync(CODE_GS_PATH, 'utf8');

const EXPECTED_ENVELOPE_KEYS = [
  'success',
  'message',
  'data',
  'errors',
  'meta',
  'requestId',
  'timestamp'
];

const REQUEST_ID_REGEX = /^REQ-\d{8}-[A-F0-9]{8}$/;
const WIB_TIMESTAMP_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+07:00$/;

/**
 * Memformat Date ke zona waktu Asia/Jakarta (UTC+7) secara deterministik untuk mock Utilities.formatDate.
 */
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
 * Factory sandbox VM terisolasi untuk mengeksekusi Code.gs tanpa mengubah file aslinya.
 */
function createGasContext(options = {}) {
  const files = Object.prototype.hasOwnProperty.call(options, 'files')
    ? { ...options.files }
    : { Index: '<!DOCTYPE html><html lang="id"><head></head><body>OK</body></html>' };

  const spy = {
    createTemplateFromFileCalls: [],
    createHtmlOutputFromFileCalls: [],
    createHtmlOutputCalls: [],
    templates: [],
    outputs: [],
    formatDateCalls: [],
    getUuidCalls: 0,
    consoleErrors: []
  };

  function makeHtmlOutput(content) {
    const output = {
      _content: content,
      _title: null,
      _metaTags: [],
      _xFrameOptionsMode: null,
      calls: [],
      getContent() {
        return this._content;
      },
      setTitle(title) {
        this._title = title;
        this.calls.push(['setTitle', title]);
        return this;
      },
      addMetaTag(name, metaContent) {
        this._metaTags.push({ name, content: metaContent });
        this.calls.push(['addMetaTag', name, metaContent]);
        return this;
      },
      setXFrameOptionsMode(mode) {
        this._xFrameOptionsMode = mode;
        this.calls.push(['setXFrameOptionsMode', mode]);
        return this;
      }
    };
    spy.outputs.push(output);
    return output;
  }

  const XFrameOptionsMode = Object.freeze({
    DEFAULT: 'DEFAULT',
    ALLOWALL: 'ALLOWALL'
  });

  const HtmlService = {
    XFrameOptionsMode,
    createTemplateFromFile(filename) {
      spy.createTemplateFromFileCalls.push(filename);
      if (options.throwOnTemplate) {
        const msg = typeof options.throwOnTemplate === 'string'
          ? options.throwOnTemplate
          : 'Simulated internal template failure SECRET_TOKEN_123';
        throw new Error(msg);
      }
      if (!Object.prototype.hasOwnProperty.call(files, filename)) {
        throw new Error(`No HTML file named ${filename} was found.`);
      }
      const template = {
        _filename: filename,
        evaluate() {
          return makeHtmlOutput(files[filename]);
        }
      };
      spy.templates.push(template);
      return template;
    },
    createHtmlOutputFromFile(filename) {
      spy.createHtmlOutputFromFileCalls.push(filename);
      if (!Object.prototype.hasOwnProperty.call(files, filename)) {
        throw new Error(`No HTML file named ${filename} was found.`);
      }
      return makeHtmlOutput(files[filename]);
    },
    createHtmlOutput(html) {
      spy.createHtmlOutputCalls.push(html);
      return makeHtmlOutput(html);
    }
  };

  let uuidCounter = 0;
  const fixedUuid = options.uuid || null;
  const Utilities = {
    formatDate(date, timeZone, format) {
      spy.formatDateCalls.push({ date, timeZone, format });
      assert.equal(timeZone, 'Asia/Jakarta', 'Timezone wajib Asia/Jakarta');
      return formatDateWib(date, format);
    },
    getUuid() {
      spy.getUuidCalls += 1;
      if (fixedUuid) {
        return fixedUuid;
      }
      uuidCounter += 1;
      const hex = String(uuidCounter).padStart(8, '0');
      return `a1b2c3d4-${hex.slice(0, 4)}-4000-8000-000000000000`;
    }
  };

  const mockConsole = {
    error(...args) {
      spy.consoleErrors.push(args);
    },
    log() {},
    warn() {},
    info() {}
  };

  // Sengaja biarkan SpreadsheetApp, DriveApp, CacheService, LockService,
  // PropertiesService, Session, dan ScriptApp undefined untuk menguji isolasi arsitektur.
  const sandbox = {
    HtmlService,
    Utilities,
    console: mockConsole
  };

  if (Object.prototype.hasOwnProperty.call(options, 'dispatchApiRequest')) {
    sandbox.dispatchApiRequest = options.dispatchApiRequest;
  }

  const context = vm.createContext(sandbox);
  vm.runInContext(CODE_GS_SOURCE, context, { filename: 'Code.gs' });

  return { context, spy, XFrameOptionsMode };
}

function assertEnvelopeShape(envelope) {
  assert.equal(typeof envelope, 'object');
  assert.notEqual(envelope, null);
  assert.deepEqual(
    Object.keys(envelope).sort(),
    [...EXPECTED_ENVELOPE_KEYS].sort(),
    'Amplop respons wajib memuat tepat 7 field sesuai API_CONTRACT.md'
  );
  assert.equal(typeof envelope.success, 'boolean');
  assert.equal(typeof envelope.message, 'string');
  assert.ok(Array.isArray(envelope.errors), 'errors harus berupa array');
  assert.match(envelope.requestId, REQUEST_ID_REGEX);
  assert.match(envelope.timestamp, WIB_TIMESTAMP_REGEX);
}

describe('TC-CORE-1.2-04 — Unit Test Runtime JS Mock untuk src/backend/core/Code.gs', () => {
  describe('Grup A — doGet(e)', () => {
    it('04-A1: fallback ke dashboard untuk event kosong, null, undefined, atau page non-string/spasi', () => {
      const inputs = [
        undefined,
        null,
        {},
        { parameter: {} },
        { parameter: { page: '' } },
        { parameter: { page: '   ' } },
        { parameter: { page: 123 } }
      ];

      for (const event of inputs) {
        const { context, spy } = createGasContext();
        const output = context.doGet(event);

        assert.deepEqual(spy.createTemplateFromFileCalls, ['Index']);
        assert.equal(spy.templates.length, 1);

        const tpl = spy.templates[0];
        assert.equal(tpl.appTitle, 'Dashboard Mukesra BRIN');
        assert.equal(tpl.appVersion, '0.1.0-alpha');
        assert.equal(tpl.initialPage, 'dashboard');
        assert.match(tpl.serverTimestamp, WIB_TIMESTAMP_REGEX);
        assert.ok(output, 'doGet wajib mengembalikan HtmlOutput');
      }
    });

    it('04-A2: menormalisasi parameter page valid (trim + lowercase)', () => {
      const cases = [
        { input: 'pensiun', expected: 'pensiun' },
        { input: '  PENSIUN  ', expected: 'pensiun' },
        { input: 'master_kp-2027', expected: 'master_kp-2027' }
      ];

      for (const tc of cases) {
        const { context, spy } = createGasContext();
        context.doGet({ parameter: { page: tc.input } });
        assert.equal(spy.templates[0].initialPage, tc.expected);
      }
    });

    it('04-A3: menolak input page tidak sah/berbahaya dan fallback aman ke dashboard', () => {
      const dangerousPages = [
        '../hack!',
        '<script>alert(1)</script>',
        'a/b',
        'a b',
        'pensiun?x=1',
        'pensiun#top'
      ];

      for (const raw of dangerousPages) {
        const { context, spy } = createGasContext();
        context.doGet({ parameter: { page: raw } });
        assert.equal(
          spy.templates[0].initialPage,
          'dashboard',
          `Input berbahaya "${raw}" harus fallback ke dashboard`
        );
      }
    });

    it('04-A4: menetapkan title, meta viewport, dan XFrameOptionsMode.DEFAULT (bukan ALLOWALL)', () => {
      const { context, XFrameOptionsMode } = createGasContext();
      const output = context.doGet({ parameter: { page: 'dashboard' } });

      assert.equal(output._title, 'Dashboard Mukesra BRIN');
      assert.deepEqual(output._metaTags, [
        { name: 'viewport', content: 'width=device-width, initial-scale=1.0' }
      ]);
      assert.equal(output._xFrameOptionsMode, XFrameOptionsMode.DEFAULT);
      assert.notEqual(output._xFrameOptionsMode, XFrameOptionsMode.ALLOWALL);
    });

    it('04-A5: jalur error menangkap exception, memanggil console.error, dan merender HTML fallback aman', () => {
      const secretLeak = 'SENSITIVE_STACK_OR_TOKEN_XYZ';
      const { context, spy, XFrameOptionsMode } = createGasContext({
        throwOnTemplate: secretLeak
      });

      const output = context.doGet({ parameter: { page: 'pensiun' } });

      assert.equal(spy.consoleErrors.length, 1, 'console.error harus dipanggil tepat 1 kali');
      assert.equal(spy.createHtmlOutputCalls.length, 1, 'fallback HTML harus dibuat via createHtmlOutput');

      const html = output.getContent();
      assert.match(html, /^<!DOCTYPE html><html lang="id">/);
      assert.ok(html.includes('Dashboard Mukesra BRIN'), 'Judul aplikasi harus tampil pada halaman error');
      assert.ok(
        !html.includes(secretLeak),
        'Detail error internal tidak boleh dibocorkan ke HTML respons'
      );
      assert.equal(output._title, 'Dashboard Mukesra BRIN');
      assert.deepEqual(output._metaTags, [
        { name: 'viewport', content: 'width=device-width, initial-scale=1.0' }
      ]);
      assert.equal(output._xFrameOptionsMode, XFrameOptionsMode.DEFAULT);
    });
  });

  describe('Grup B — include(filename)', () => {
    it('04-B1: mengembalikan konten mentah file valid yang tersedia', () => {
      const { context, spy } = createGasContext({
        files: {
          Index: '<div>Index Content</div>',
          Styles_Theme: '<style>:root{}</style>'
        }
      });

      assert.equal(context.include('Index'), '<div>Index Content</div>');
      assert.equal(context.include('Styles_Theme'), '<style>:root{}</style>');
      assert.deepEqual(spy.createHtmlOutputFromFileCalls, ['Index', 'Styles_Theme']);
    });

    it('04-B2: melempar Error untuk nama file ilegal tanpa memanggil HtmlService', () => {
      const invalidNames = ['', '../bad', 'Index.html', 'a/b', null, 123, undefined];

      for (const name of invalidNames) {
        const { context, spy } = createGasContext();
        assert.throws(
          () => context.include(name),
          { name: 'Error', message: 'Nama file include tidak valid.' }
        );
        assert.equal(
          spy.createHtmlOutputFromFileCalls.length,
          0,
          `HtmlService tidak boleh dipanggil untuk input ilegal: ${String(name)}`
        );
      }
    });

    it('04-B3: meneruskan Error dari HtmlService jika nama valid tetapi file tidak ditemukan', () => {
      const { context, spy } = createGasContext({ files: {} });

      assert.throws(
        () => context.include('Missing_File'),
        /No HTML file named Missing_File was found\./
      );
      assert.deepEqual(spy.createHtmlOutputFromFileCalls, ['Missing_File']);
    });
  });

  describe('Grup C — includeOptional(filename)', () => {
    it('04-C1: mengembalikan konten file jika nama valid dan file tersedia', () => {
      const { context } = createGasContext({
        files: { Script_API: '<script>/* ok */</script>' }
      });

      assert.equal(context.includeOptional('Script_API'), '<script>/* ok */</script>');
    });

    it('04-C2: mengembalikan string kosong jika nama valid tetapi file belum tersedia', () => {
      const { context, spy } = createGasContext({ files: {} });

      assert.equal(context.includeOptional('Styles_Theme'), '');
      assert.deepEqual(spy.createHtmlOutputFromFileCalls, ['Styles_Theme']);
    });

    it('04-C3: tetap melempar Error untuk nama file ilegal tanpa memanggil HtmlService', () => {
      const invalidNames = ['', '../bad', 'Index.html', null, undefined, 42];

      for (const name of invalidNames) {
        const { context, spy } = createGasContext();
        assert.throws(
          () => context.includeOptional(name),
          { name: 'Error', message: 'Nama file includeOptional tidak valid.' }
        );
        assert.equal(spy.createHtmlOutputFromFileCalls.length, 0);
      }
    });
  });

  describe('Grup D — apiRequest(requestEnvelope)', () => {
    it('04-D1: kondisi pre-1.3 mengembalikan amplop error INTERNAL_ERROR baku untuk berbagai input', () => {
      const envelopes = [{ action: 'ping' }, null, undefined];

      for (const req of envelopes) {
        const { context } = createGasContext();
        const res = context.apiRequest(req);

        assertEnvelopeShape(res);
        assert.equal(res.success, false);
        assert.equal(res.data, null);
        assert.equal(res.meta, null);
        assert.equal(res.errors.length, 1);
        assert.equal(res.errors[0].field, null);
        assert.equal(res.errors[0].code, 'INTERNAL_ERROR');
        assert.equal(res.errors[0].message, 'dispatchApiRequest is not defined');
      }
    });

    it('04-D2: kondisi post-1.3 mendelegasikan requestEnvelope persis ke dispatchApiRequest dan mengembalikan hasilnya', () => {
      const receivedArgs = [];
      const expectedResponse = {
        success: true,
        message: 'Delegated OK',
        data: { pong: true },
        errors: [],
        meta: null,
        requestId: 'REQ-20261223-DEADBEEF',
        timestamp: '2026-12-23T06:30:00+07:00'
      };
      const mockDispatch = (env) => {
        receivedArgs.push(env);
        return expectedResponse;
      };

      const { context } = createGasContext({ dispatchApiRequest: mockDispatch });
      const requestEnvelope = { action: 'ping', payload: { dummy: true } };
      const res = context.apiRequest(requestEnvelope);

      assert.equal(receivedArgs.length, 1);
      assert.strictEqual(receivedArgs[0], requestEnvelope);
      assert.strictEqual(res, expectedResponse);
    });

    it('04-D3: jika dispatchApiRequest bernilai non-fungsi tetap fallback aman ke amplop INTERNAL_ERROR', () => {
      for (const badHandler of [null, 'not-a-function', 123, {}]) {
        const { context } = createGasContext({ dispatchApiRequest: badHandler });
        const res = context.apiRequest({ action: 'ping' });

        assertEnvelopeShape(res);
        assert.equal(res.success, false);
        assert.equal(res.errors[0].code, 'INTERNAL_ERROR');
      }
    });
  });

  describe('Grup E — healthCheck()', () => {
    it('04-E1: kondisi pre-1.3 mengembalikan amplop 7-field valid dengan routerReady: false', () => {
      const { context } = createGasContext();
      const res = context.healthCheck();

      assertEnvelopeShape(res);
      assert.equal(res.success, true);
      assert.equal(res.message, 'Entry point Dashboard Mukesra BRIN aktif');
      // Normalisasi lintas realm VM sekaligus memastikan payload dapat diserialisasi JSON untuk google.script.run.
      assert.deepEqual(JSON.parse(JSON.stringify(res.data)), {
        service: 'Dashboard Mukesra BRIN',
        version: '0.1.0-alpha',
        module: '1.2-entry-point',
        runtime: 'V8',
        routerReady: false
      });
      assert.deepEqual(JSON.parse(JSON.stringify(res.errors)), []);
      assert.equal(res.meta, null);
    });

    it('04-E2: kondisi post-1.3 mengembalikan data.routerReady: true', () => {
      const { context } = createGasContext({
        dispatchApiRequest: () => ({})
      });
      const res = context.healthCheck();

      assertEnvelopeShape(res);
      assert.equal(res.success, true);
      assert.equal(res.data.routerReady, true);
    });
  });

  describe('Grup F — Helper Privat', () => {
    it('04-F1: generateEntryRequestId_() memakai Asia/Jakarta, yyyyMMdd, dan 8 char kapital UUID tanpa tanda hubung', () => {
      const { context, spy } = createGasContext({
        uuid: 'ab12-cd34-ef56-7890-1234567890ab'
      });

      const requestId = context.generateEntryRequestId_();

      assert.match(requestId, REQUEST_ID_REGEX);
      assert.ok(requestId.endsWith('-AB12CD34'), `Suffix UUID harus AB12CD34, didapat: ${requestId}`);
      assert.equal(spy.getUuidCalls, 1);
      assert.equal(spy.formatDateCalls.length, 1);
      assert.equal(spy.formatDateCalls[0].timeZone, 'Asia/Jakarta');
      assert.equal(spy.formatDateCalls[0].format, 'yyyyMMdd');
    });

    it('04-F2: formatWibTimestamp_() memakai Asia/Jakarta dan menghasilkan ISO-8601 +07:00', () => {
      const { context, spy } = createGasContext();

      const ts = context.formatWibTimestamp_();

      assert.match(ts, WIB_TIMESTAMP_REGEX);
      assert.equal(spy.formatDateCalls.length, 1);
      assert.equal(spy.formatDateCalls[0].timeZone, 'Asia/Jakarta');
      assert.equal(spy.formatDateCalls[0].format, "yyyy-MM-dd'T'HH:mm:ss'+07:00'");
    });

    it('04-F3: escapeHtml_() meng-escape 5 karakter khusus HTML serta menangani null/undefined/primitif', () => {
      const { context } = createGasContext();

      assert.equal(
        context.escapeHtml_('&<>"\''),
        '&amp;&lt;&gt;&quot;&#39;'
      );
      assert.equal(
        context.escapeHtml_('<script>alert("x")</script>'),
        '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;'
      );
      assert.equal(context.escapeHtml_(null), '');
      assert.equal(context.escapeHtml_(undefined), '');
      assert.equal(context.escapeHtml_(12345), '12345');
      assert.equal(context.escapeHtml_(false), 'false');
    });
  });

  describe('Grup G — Isolasi Arsitektur', () => {
    it('04-G1: seluruh fungsi berjalan tanpa akses SpreadsheetApp/DriveApp/CacheService/LockService/PropertiesService', () => {
      const { context } = createGasContext();

      for (const forbidden of [
        'SpreadsheetApp',
        'DriveApp',
        'CacheService',
        'LockService',
        'PropertiesService',
        'Session',
        'ScriptApp'
      ]) {
        assert.equal(
          typeof context[forbidden],
          'undefined',
          `${forbidden} harus undefined pada sandbox entry point`
        );
      }

      assert.doesNotThrow(() => {
        context.doGet({ parameter: { page: 'dashboard' } });
        context.include('Index');
        context.includeOptional('Styles_Theme');
        context.apiRequest({ action: 'ping' });
        context.healthCheck();
        context.generateEntryRequestId_();
        context.formatWibTimestamp_();
        context.escapeHtml_('<b>ok</b>');
      });
    });
  });
});
