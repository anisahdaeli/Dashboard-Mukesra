'use strict';

/**
 * Pengujian otomatis perbaikan bug Fase 6:
 * - Skenario 1: Upload 2 file dummy Pensiun (Nominatif Proyeksi BUP tanpa kolom Jenis Pemberhentian + SIASN Pemberhentian),
 *   NIP dipetakan di kedua file, Tetapkan Nilai Statis: BUP aktif -> dropdown Excel kosong & disabled,
 *   tidak muncul error MISSING_NIP_MAPPING, serta collision warning aktif tanpa menghapus mapping nip.
 * - Skenario 2: Lanjut ke Matching & Preview dengan NIP 18 digit (termasuk nol di awal) tetap utuh string & jenis_pemberhentian = BUP.
 * - Skenario 3: Urutan dropdown Target Data / Entitas Damus* = ['PENSIUN', 'MUTASI', 'KP', 'PEGAWAI'] (default PENSIUN; TIM_MUKESRA tetap MUTASI).
 * - Skenario 4: Guard DUPLICATE_SOURCE_COLUMN_MAPPING di backend + regresi MUTASI, KP, PEGAWAI + kepatuhan zero-hex/zero-innerHTML/unique-id.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const PW = 'DummyNipFix!2026';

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

function findHexTokens(text) {
  const clean = text.replace(/&#[xX]?[0-9a-fA-F]+;/g, '');
  const re = /(?:^|[\s:,(\[])(#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4}))(?=$|[\s;,)\]"'!])/g;
  const hits = [];
  clean.split(/\r?\n/).forEach((line, idx) => {
    let m;
    while ((m = re.exec(line)) !== null) hits.push({ line: idx + 1, token: m[1] });
  });
  return hits;
}

function makeBackendHarness() {
  const sheets = new Map();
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
        return pat === 'yyyyMMdd'
          ? `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}`
          : `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
      }
    },
    console
  });
  for (const rel of BACKEND_FILES) vm.runInContext(read(rel), ctx, { filename: rel });
  ctx.initializeDatabase({ seedDummyUsers: true, dummyPassword: PW });
  ctx.ensureRolePermissionsSeeded();
  ctx.dbInsertRow('PERIODS', { period_id: 'PRD-2027-01', year: 2027, month: 1, quarter: 'Q1', semester: 'S1', label: 'Januari 2027', period_status: 'AKTIF' });
  return ctx;
}

function makeMockElement(tag, id = '') {
  const attrs = new Map();
  const listeners = new Map();
  const children = [];
  let _value = '';
  let _selected = false;
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    id,
    className: '',
    hidden: false,
    disabled: false,
    checked: false,
    textContent: '',
    type: '',
    style: {},
    children,
    get firstChild() { return children[0] || null; },
    get value() {
      if (this.tagName === 'SELECT') {
        if (_value !== '') return _value;
        const selOpt = children.find((c) => c.tagName === 'OPTION' && c.selected);
        return selOpt ? selOpt.value : (children[0] ? children[0].value : '');
      }
      return _value;
    },
    set value(v) {
      const sv = String(v === undefined || v === null ? '' : v);
      _value = sv;
      if (this.tagName === 'SELECT') {
        children.forEach((c) => {
          if (c.tagName === 'OPTION') c.selected = (c.value === sv);
        });
      }
    },
    get selected() { return _selected; },
    set selected(flag) { _selected = Boolean(flag); },
    appendChild(child) {
      children.push(child);
      if (this.tagName === 'SELECT' && child.tagName === 'OPTION' && child.selected) {
        _value = child.value;
      }
      return child;
    },
    removeChild(child) {
      const i = children.indexOf(child);
      if (i !== -1) children.splice(i, 1);
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    addEventListener(evt, fn) {
      if (!listeners.has(evt)) listeners.set(evt, []);
      listeners.get(evt).push(fn);
    },
    dispatchEvent(evt) {
      const list = listeners.get(evt.type) || [];
      list.forEach((fn) => fn(evt));
    },
    click() {
      if (this.disabled) return;
      this.dispatchEvent({ type: 'click', target: this });
    },
    querySelectorAll(sel) {
      const out = [];
      const match = (node) => {
        if (!node || !node.tagName) return false;
        if (sel.startsWith('.')) return String(node.className || '').split(/\s+/).includes(sel.slice(1));
        if (sel.startsWith('[')) {
          const m = sel.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
          if (!m) return false;
          const got = node.getAttribute(m[1]);
          return m[2] === undefined ? got !== null : got === m[2];
        }
        return node.tagName.toLowerCase() === sel.toLowerCase();
      };
      const walk = (node) => {
        (node.children || []).forEach((ch) => {
          if (match(ch)) out.push(ch);
          walk(ch);
        });
      };
      walk(this);
      return out;
    },
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
  };
  return el;
}

function makeFrontendHarness(backend, parsedByFileName) {
  const byId = new Map();
  const pageHtml = read('src/frontend/pages/Page_Import.html');
  for (const m of pageHtml.matchAll(/id="([^"]+)"/g)) {
    byId.set(m[1], makeMockElement('div', m[1]));
  }
  const procSel = byId.get('import-process-type');
  procSel.tagName = 'SELECT';
  const selectMatch = pageHtml.match(/<select[^>]*id="import-process-type"[^>]*>([\s\S]*?)<\/select>/i);
  if (selectMatch) {
    for (const om of selectMatch[1].matchAll(/<option\s+value="([^"]+)"[^>]*>([^<]+)<\/option>/gi)) {
      const opt = makeMockElement('option');
      opt.value = om[1];
      opt.textContent = om[2];
      procSel.appendChild(opt);
    }
    procSel.value = procSel.children[0].value;
  }

  const loginAdmin = backend.dispatchApiRequest({ action: 'loginUser', payload: { username: 'admin.data1', password: PW } });
  let activeToken = loginAdmin.data.sessionToken;
  let activeRole = loginAdmin.data.role;
  const capturedPayloads = [];

  const fe = vm.createContext({
    document: {
      getElementById: (id) => byId.get(id) || null,
      createElement: (tag) => makeMockElement(tag),
      createTextNode: (text) => ({ nodeType: 3, textContent: String(text || '') })
    },
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    MukesraRouter: { registerRoute() {}, onRouteChange() {} },
    MukesraAuth: { getCurrentRole: () => activeRole },
    MukesraAPI: {
      request: (action, payload) => {
        capturedPayloads.push({ action, payload });
        if (action === 'parseImportFile' && parsedByFileName && parsedByFileName[payload.fileName]) {
          return Promise.resolve({ success: true, data: JSON.parse(JSON.stringify(parsedByFileName[payload.fileName])) });
        }
        const r = backend.dispatchApiRequest({ action, payload, sessionToken: activeToken });
        return r.success
          ? Promise.resolve(r)
          : Promise.reject(Object.assign(new Error(r.message), { code: r.errors && r.errors[0] ? r.errors[0].code : 'ERR' }));
      }
    },
    MukesraLoading: { show() {}, hide() {}, renderEmptyState() {} },
    MukesraToast: { success() {}, info() {}, warning() {}, error() {} },
    MukesraScrollState: { preserve: (_el, fn) => fn(), flashElement() {} },
    Uint8Array,
    DataView,
    ArrayBuffer,
    TextDecoder,
    Promise,
    console
  });
  fe.window = fe;
  const scriptCode = read('src/frontend/scripts/Script_Import.html').replace(/<\/?script[^>]*>/gi, '');
  vm.runInContext(scriptCode, fe, { filename: 'Script_Import.html' });
  fe.MukesraImport.init();

  return {
    fe,
    byId,
    capturedPayloads,
    setRole(username) {
      const lr = backend.dispatchApiRequest({ action: 'loginUser', payload: { username, password: PW } });
      activeToken = lr.data.sessionToken;
      activeRole = lr.data.role;
    }
  };
}

function makeMethod8StubZip() {
  // Minimal ZIP with End-of-Central-Directory (PK\x05\x06) and 1 deflated entry (method=8)
  // so unzipXlsxBuffer_ calls inflateRawBytes_ -> throws DECOMPRESSION_UNAVAILABLE when DecompressionStream is absent.
  const nameBuf = Buffer.from('xl/workbook.xml', 'ascii');
  const compBuf = Buffer.from([0x03, 0x00]);
  const lfh = Buffer.alloc(30 + nameBuf.length + compBuf.length);
  lfh.writeUInt32LE(0x04034b50, 0);
  lfh.writeUInt16LE(8, 8);
  lfh.writeUInt32LE(compBuf.length, 18);
  lfh.writeUInt32LE(0, 22);
  lfh.writeUInt16LE(nameBuf.length, 26);
  nameBuf.copy(lfh, 30);
  compBuf.copy(lfh, 30 + nameBuf.length);

  const cd = Buffer.alloc(46 + nameBuf.length);
  cd.writeUInt32LE(0x02014b50, 0);
  cd.writeUInt16LE(8, 10);
  cd.writeUInt32LE(compBuf.length, 20);
  cd.writeUInt32LE(0, 24);
  cd.writeUInt16LE(nameBuf.length, 28);
  cd.writeUInt32LE(0, 42);
  nameBuf.copy(cd, 46);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(lfh.length, 16);

  const full = Buffer.concat([lfh, cd, eocd]);
  return full.buffer.slice(full.byteOffset, full.byteOffset + full.byteLength);
}

const flush = () => new Promise((r) => setTimeout(r, 20));

test('S3: Target Data dropdown order is PENSIUN (default), MUTASI, KP, PEGAWAI; TIM_MUKESRA denied import', async () => {
  const pageHtml = read('src/frontend/pages/Page_Import.html');
  const selectMatch = pageHtml.match(/<select[^>]*id="import-process-type"[^>]*>([\s\S]*?)<\/select>/i);
  assert.ok(selectMatch, 'Dropdown #import-process-type wajib ada');
  const opts = Array.from(selectMatch[1].matchAll(/<option\s+value="([^"]+)"[^>]*>([^<]+)<\/option>/gi)).map((m) => ({
    value: m[1],
    label: m[2].trim()
  }));
  assert.deepEqual(opts.map((o) => o.value), ['PENSIUN', 'MUTASI', 'KP', 'PEGAWAI']);
  assert.match(opts[0].label, /Master Pensiun/);
  assert.match(opts[1].label, /Master Mutasi/);
  assert.match(opts[2].label, /Master KP/);
  assert.match(opts[3].label, /Master Pegawai/);

  const backend = makeBackendHarness();
  const { fe, byId } = makeFrontendHarness(backend);
  fe.MukesraImport.openPage(makeMockElement('div'));
  assert.equal(fe.MukesraImport.getStateSnapshot().processType, 'PENSIUN');
  assert.equal(byId.get('import-process-type').value, 'PENSIUN');

  // TIM_MUKESRA tidak lagi memiliki akses Import & Rekonsiliasi (ditolak di backend API & UI).
  const hTm = makeFrontendHarness(backend);
  hTm.setRole('mukesra.koord');
  let errCode = '';
  try {
    const r = await hTm.fe.MukesraAPI.request('getImportHistory', {});
    errCode = (r && r.errors && r.errors[0] && r.errors[0].code) || '';
  } catch (e) {
    errCode = e.code || e.message || '';
  }
  assert.equal(errCode, 'RBAC_FORBIDDEN');
});

test('S1 & S2: Two Pensiun files + static default BUP locks Excel dropdown, preserves NIP, prevents MISSING_NIP_MAPPING, and previews cleanly', async () => {
  const backend = makeBackendHarness();
  const file1Name = '17 DES 26-Nominatif Pensiun 2027.xlsx';
  const file2Name = 'SIASN Pemberhentian.xlsx';
  const parsedMap = {
    [file1Name]: {
      fileName: file1Name,
      sheets: [{ name: 'Sheet1', rowCount: 3 }],
      selectedSheet: 'Sheet1',
      sheetName: 'Sheet1',
      headerRow: 1,
      headers: ['NIP', 'NAMA', 'TMT PENSIUN', 'UNIT KERJA'],
      totalDataRows: 2,
      formulaErrorCount: 0,
      sampleRows: [
        { excelRowNumber: 2, values: { NIP: '096705011993031001', NAMA: 'Pegawai Dummy Satu', 'TMT PENSIUN': '2027-06-01', 'UNIT KERJA': 'Unit Alpha' } }
      ],
      rows: [
        { excelRowNumber: 2, values: { NIP: '096705011993031001', NAMA: 'Pegawai Dummy Satu', 'TMT PENSIUN': '2027-06-01', 'UNIT KERJA': 'Unit Alpha' } },
        { excelRowNumber: 3, values: { NIP: '196708151994032002', NAMA: 'Pegawai Dummy Dua', 'TMT PENSIUN': '2027-09-01', 'UNIT KERJA': 'Unit Beta' } }
      ]
    },
    [file2Name]: {
      fileName: file2Name,
      sheets: [{ name: 'Sheet1', rowCount: 3 }],
      selectedSheet: 'Sheet1',
      sheetName: 'Sheet1',
      headerRow: 1,
      headers: ['NIP', 'NO SK PENSIUN'],
      totalDataRows: 2,
      formulaErrorCount: 0,
      sampleRows: [
        { excelRowNumber: 2, values: { NIP: '096705011993031001', 'NO SK PENSIUN': 'SK-DUMMY-001/2027' } }
      ],
      rows: [
        { excelRowNumber: 2, values: { NIP: '096705011993031001', 'NO SK PENSIUN': 'SK-DUMMY-001/2027' } },
        { excelRowNumber: 3, values: { NIP: '196708151994032002', 'NO SK PENSIUN': 'SK-DUMMY-002/2027' } }
      ]
    }
  };

  const { fe, byId, capturedPayloads } = makeFrontendHarness(backend, parsedMap);
  fe.MukesraImport.openPage(makeMockElement('div'));
  await flush();

  const fileInp = byId.get('import-file-input');
  fileInp.files = [
    { name: file1Name, size: 1200, arrayBuffer: () => Promise.resolve(makeMethod8StubZip()) },
    { name: file2Name, size: 900, arrayBuffer: () => Promise.resolve(makeMethod8StubZip()) }
  ];
  fileInp.dispatchEvent({ type: 'change', target: fileInp });
  await flush();

  assert.equal(fe.MukesraImport.getStateSnapshot().sourceCount, 2, byId.get('import-step1-error').textContent || 'sourceCount harus 2');

  // Ubah peran file #1 ke NOMINATIF_PROYEKSI_BUP agar saran nilai statis BUP aktif otomatis.
  const srcList = byId.get('import-sources-list');
  const srcCards = srcList.querySelectorAll('.import-source-card');
  assert.equal(srcCards.length, 2);
  const roleSel1 = srcCards[0].querySelector('select');
  roleSel1.value = 'NOMINATIF_PROYEKSI_BUP';
  roleSel1.dispatchEvent({ type: 'change', target: roleSel1 });

  // Lanjut ke Step 2 (Mapping Kolom).
  byId.get('import-btn-to-step2').click();
  await flush();

  const mappingContainer = byId.get('import-mapping-container');
  const fieldCards = mappingContainer.querySelectorAll('.import-target-field');
  const nipCard = fieldCards.find((c) => c.getAttribute('data-target-field') === 'nip');
  const jenisCard = fieldCards.find((c) => c.getAttribute('data-target-field') === 'jenis_pemberhentian');
  assert.ok(nipCard && jenisCard, 'Kartu mapping nip & jenis_pemberhentian wajib tampil');

  const nipSelects = nipCard.querySelectorAll('select');
  assert.equal(nipSelects[0].value, 'NIP', 'NIP file 1 wajib terpetakan ke NIP');
  assert.equal(nipSelects[1].value, 'NIP', 'NIP file 2 wajib terpetakan ke NIP');

  const jenisPickRows = jenisCard.querySelectorAll('.import-source-pick-row');
  const jenisSel1 = jenisPickRows[0].querySelector('select');
  const jenisChk1 = jenisPickRows[0].querySelector('input');
  const jenisDefChk1 = jenisPickRows[0].querySelector('[data-static-default-field="jenis_pemberhentian"]');
  const jenisSel2 = jenisPickRows[1].querySelector('select');

  assert.equal(jenisDefChk1.checked, true, 'Static default BUP file 1 harus aktif');
  assert.equal(jenisSel1.value, '', 'Dropdown Excel jenis_pemberhentian file 1 wajib kosong saat nilai statis aktif');
  assert.equal(jenisSel1.disabled, true, 'Dropdown Excel jenis_pemberhentian file 1 wajib disabled saat nilai statis aktif');
  assert.equal(jenisChk1.disabled, true, 'Checkbox sumber Excel jenis_pemberhentian file 1 wajib disabled saat nilai statis aktif');
  assert.equal(jenisChk1.checked, false, 'Checkbox sumber Excel jenis_pemberhentian file 1 wajib unchecked saat nilai statis aktif');
  assert.equal(jenisSel2.value, '', 'Dropdown Excel jenis_pemberhentian file 2 wajib eksplisit kosong (bukan NIP)');

  // Simulasikan user menonaktifkan nilai statis, lalu tidak sengaja memilih NIP pada jenis_pemberhentian:
  // Harus memunculkan peringatan konflik TANPA menghapus mapping NIP, lalu saat dicentang ulang terkunci & bersih.
  jenisDefChk1.checked = false;
  jenisDefChk1.dispatchEvent({ type: 'change', target: jenisDefChk1 });
  assert.equal(jenisSel1.disabled, false);
  jenisSel1.value = 'NIP';
  jenisSel1.dispatchEvent({ type: 'change', target: jenisSel1 });
  assert.match(byId.get('import-step2-error').textContent, /Bentrok kolom sumber/);
  assert.equal(nipSelects[0].value, 'NIP', 'Mapping NIP tidak boleh hilang saat terjadi bentrok');

  // Aktifkan kembali nilai statis -> dropdown terkunci kosong & banner bentrok bersih!
  jenisDefChk1.checked = true;
  jenisDefChk1.dispatchEvent({ type: 'change', target: jenisDefChk1 });
  assert.equal(jenisSel1.value, '');
  assert.equal(jenisSel1.disabled, true);
  assert.equal(byId.get('import-step2-error').textContent, '');

  // Jalankan preview -> tidak boleh muncul MISSING_NIP_MAPPING dan hasil preview valid.
  const prevRes = await fe.MukesraImport.runPreview();
  assert.ok(prevRes && prevRes.success, 'runPreview wajib sukses tanpa error MISSING_NIP_MAPPING');

  const initCall = capturedPayloads.find((c) => c.action === 'importInitBatch');
  assert.ok(initCall, 'importInitBatch wajib dipanggil');
  assert.equal(initCall.payload.targetMappings['SRC-1'].nip, 'NIP');
  assert.equal(initCall.payload.targetMappings['SRC-2'].nip, 'NIP');
  assert.equal(initCall.payload.targetMappings['SRC-1'].jenis_pemberhentian, undefined);
  assert.equal(initCall.payload.sourceDefaults['SRC-1'].jenis_pemberhentian, 'BUP');

  const items = Array.from(prevRes.data.items);
  assert.equal(items.length, 2);
  assert.equal(items[0].nip, '096705011993031001', 'NIP dengan nol di awal wajib utuh sebagai teks');
  assert.equal(items[0].finalValues.jenis_pemberhentian, 'BUP');
  assert.equal(items[0].finalValues.no_sk_pensiun, 'SK-DUMMY-001/2027');
  assert.ok(items[0].staticDefaultFields && items[0].staticDefaultFields.jenis_pemberhentian, 'Provenance nilai statis jenis_pemberhentian wajib tercatat');
});

test('S4: Backend rejects DUPLICATE_SOURCE_COLUMN_MAPPING cleanly & MUTASI/KP/PEGAWAI validate + static compliance', () => {
  const backend = makeBackendHarness();

  // Simulasikan bentrok NIP di targetMappings -> error spesifik DUPLICATE_SOURCE_COLUMN_MAPPING (bukan MISSING_NIP_MAPPING).
  const dupRes = backend.validateImportMappings(
    'PENSIUN',
    [{ sourceId: 'SRC-1', fileName: 'dummy-pensiun.xlsx', sourceRole: 'NOMINATIF_PENSIUN', sourceMode: 'PRIMARY', headers: ['NIP', 'NAMA', 'TMT PENSIUN'] }],
    { 'SRC-1': { NIP: 'jenis_pemberhentian', NAMA: 'nama', 'TMT PENSIUN': 'tmt_pensiun' } },
    { targetMappings: { 'SRC-1': { nip: 'NIP', jenis_pemberhentian: 'NIP', nama: 'NAMA', tmt_pensiun: 'TMT PENSIUN' } } }
  );
  assert.equal(dupRes.valid, false);
  const codes = Array.from(dupRes.errors).map((e) => e.code);
  assert.ok(codes.includes('DUPLICATE_SOURCE_COLUMN_MAPPING'), 'Harus mengembalikan DUPLICATE_SOURCE_COLUMN_MAPPING');
  assert.ok(!codes.includes('MISSING_NIP_MAPPING'), 'Tidak boleh salah melaporkan MISSING_NIP_MAPPING');

  // Regresi validasi mapping untuk MUTASI, KP, dan PEGAWAI.
  assert.equal(backend.validateImportMappings(
    'MUTASI',
    [{ sourceId: 'S1', fileName: 'mut.xlsx', sourceMode: 'PRIMARY', headers: ['NIP', 'NAMA', 'INSTANSI PENERIMA', 'TMT MUTASI'] }],
    { S1: { NIP: 'nip', NAMA: 'nama', 'INSTANSI PENERIMA': 'instansi_penerima', 'TMT MUTASI': 'tmt_mutasi' } },
    { targetMappings: { S1: { nip: 'NIP', nama: 'NAMA', instansi_penerima: 'INSTANSI PENERIMA', tmt_mutasi: 'TMT MUTASI' } } }
  ).valid, true);

  assert.equal(backend.validateImportMappings(
    'KP',
    [{ sourceId: 'S1', fileName: 'kp.xlsx', sourceMode: 'PRIMARY', headers: ['NIP', 'NAMA', 'TMT KP'] }],
    { S1: { NIP: 'nip', NAMA: 'nama', 'TMT KP': 'tmt_kp' } },
    { targetMappings: { S1: { nip: 'NIP', nama: 'NAMA', tmt_kp: 'TMT KP' } } }
  ).valid, true);

  assert.equal(backend.validateImportMappings(
    'PEGAWAI',
    [{ sourceId: 'S1', fileName: 'peg.xlsx', sourceMode: 'PRIMARY', headers: ['NIP', 'NAMA'] }],
    { S1: { NIP: 'nip', NAMA: 'nama' } },
    { targetMappings: { S1: { nip: 'NIP', nama: 'NAMA' } } }
  ).valid, true);

  // Kepatuhan statis: zero hex di Styles_Import, zero innerHTML di Script_Import, zero duplicate ID di Page_Import.
  assert.equal(findHexTokens(read('src/frontend/styles/Styles_Import.html')).length, 0);
  assert.ok(!/\.innerHTML\s*=/.test(read('src/frontend/scripts/Script_Import.html')));
  const pageHtml = read('src/frontend/pages/Page_Import.html');
  const ids = Array.from(pageHtml.matchAll(/id="([^"]+)"/g)).map((m) => m[1]);
  assert.equal(ids.length, new Set(ids).size, 'Duplicate HTML id ditemukan di Page_Import.html');
});
