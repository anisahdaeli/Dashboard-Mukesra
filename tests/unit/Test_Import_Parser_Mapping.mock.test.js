'use strict';

/**
 * Unit test untuk Modul 6.1 (Import_Parser.gs) dan Modul 6.2 (Import_Mapping.gs).
 * Menggunakan 100% data dummy sintetis & membangun file .xlsx nyata secara programatik (ZIP STORE).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const BACKEND_FILES = [
  'src/backend/core/Code.gs',
  'src/backend/core/App_Response.gs',
  'src/backend/core/App_Constants.gs',
  'src/backend/core/App_Config.gs',
  'src/backend/core/App_Validator.gs',
  'src/backend/database/DB_Config.gs',
  'src/backend/database/DB_Schema.gs',
  'src/backend/database/DB_Initializer.gs',
  'src/backend/database/DB_Repository.gs',
  'src/backend/database/DB_Lock.gs',
  'src/backend/import/Import_Parser.gs',
  'src/backend/import/Import_Mapping.gs'
];

// Minimal uncompressed ZIP builder (method 0 STORE) for deterministic .xlsx testing in Node.
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZipBuffer(filesMap) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const names = Object.keys(filesMap);
  for (const name of names) {
    const nameBuf = Buffer.from(name, 'utf8');
    const dataBuf = Buffer.from(filesMap[name], 'utf8');
    const crc = crc32(dataBuf);

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 6);
    lh.writeUInt16LE(0, 8);
    lh.writeUInt16LE(0, 10);
    lh.writeUInt16LE(0, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(dataBuf.length, 18);
    lh.writeUInt32LE(dataBuf.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);
    localParts.push(lh, nameBuf, dataBuf);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0, 8);
    ch.writeUInt16LE(0, 10);
    ch.writeUInt16LE(0, 12);
    ch.writeUInt16LE(0, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(dataBuf.length, 20);
    ch.writeUInt32LE(dataBuf.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt16LE(0, 30);
    ch.writeUInt16LE(0, 32);
    ch.writeUInt16LE(0, 34);
    ch.writeUInt16LE(0, 36);
    ch.writeUInt32LE(0, 38);
    ch.writeUInt32LE(offset, 42);
    centralParts.push(ch, nameBuf);

    offset += lh.length + nameBuf.length + dataBuf.length;
  }
  const centralSize = centralParts.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(names.length, 8);
  eocd.writeUInt16LE(names.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function parseZipBufferForMock(bytes) {
  const buf = Buffer.from(bytes.map((b) => (b < 0 ? b + 256 : b)));
  const out = [];
  let pos = 0;
  while (pos + 30 <= buf.length && buf.readUInt32LE(pos) === 0x04034b50) {
    const nameLen = buf.readUInt16LE(pos + 26);
    const extraLen = buf.readUInt16LE(pos + 28);
    const compSize = buf.readUInt32LE(pos + 18);
    const name = buf.slice(pos + 30, pos + 30 + nameLen).toString('utf8');
    const data = buf.slice(pos + 30 + nameLen + extraLen, pos + 30 + nameLen + extraLen + compSize);
    out.push({
      getName: () => name,
      getDataAsString: () => data.toString('utf8')
    });
    pos += 30 + nameLen + extraLen + compSize;
  }
  return out;
}

function buildDummyMultiSheetXlsxBase64() {
  const files = {
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8"?>
      <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <sheets>
          <sheet name="Nominatif" sheetId="1" r:id="rId1"/>
          <sheet name="Info Tambahan" sheetId="2" r:id="rId2"/>
        </sheets>
      </workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships>
        <Relationship Id="rId1" Target="worksheets/sheet1.xml"/>
        <Relationship Id="rId2" Target="worksheets/sheet2.xml"/>
      </Relationships>`,
    'xl/sharedStrings.xml': `<?xml version="1.0" encoding="UTF-8"?>
      <sst>
        <si><t>Judul Laporan Dummy</t></si>
        <si><t>NIP</t></si>
        <si><t>NAMA</t></si>
        <si><t>JENIS PEMBERHENTIAN</t></si>
        <si><t>TMT PENSIUN</t></si>
        <si><t>Pegawai Dummy A</t></si>
        <si><t>BUP</t></si>
        <si><t>001234567890123456</t></si>
        <si><t>Pegawai Dummy Leading Zero</t></si>
        <si><t>APS</t></si>
        <si><t>1 Januari 2027</t></si>
        <si><t>NOMOR HP</t></si>
        <si><t>081200000001</t></si>
      </sst>`,
    'xl/styles.xml': `<?xml version="1.0" encoding="UTF-8"?>
      <styleSheet>
        <cellXfs>
          <xf numFmtId="0"/>
          <xf numFmtId="14"/>
        </cellXfs>
      </styleSheet>`,
    // Sheet 1 has title at row 1, blank row 2, header at row 3, data at row 4, blank row 5, data with leading-zero NIP + formula error at row 6
    'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8"?>
      <worksheet><sheetData>
        <row r="1"><c r="A1" t="s"><v>0</v></c></row>
        <row r="3">
          <c r="A3" t="s"><v>1</v></c>
          <c r="B3" t="s"><v>2</v></c>
          <c r="C3" t="s"><v>3</v></c>
          <c r="D3" t="s"><v>4</v></c>
        </row>
        <row r="4">
          <c r="A4"><v>197001011995031001</v></c>
          <c r="B4" t="s"><v>5</v></c>
          <c r="C4" t="s"><v>6</v></c>
          <c r="D4" s="1"><v>46388</v></c>
        </row>
        <row r="6">
          <c r="A6" t="s"><v>7</v></c>
          <c r="B6" t="s"><v>8</v></c>
          <c r="C6" t="e"><v>#REF!</v></c>
          <c r="D6" t="s"><v>10</v></c>
        </row>
      </sheetData></worksheet>`,
    'xl/worksheets/sheet2.xml': `<?xml version="1.0" encoding="UTF-8"?>
      <worksheet><sheetData>
        <row r="1">
          <c r="A1" t="s"><v>1</v></c>
          <c r="B1" t="s"><v>11</v></c>
        </row>
        <row r="2">
          <c r="A2" t="inlineStr"><is><t>197001011995031001</t></is></c>
          <c r="B2" t="s"><v>12</v></c>
        </row>
      </sheetData></worksheet>`
  };
  return buildZipBuffer(files).toString('base64');
}

function makeContext() {
  const sheets = new Map();
  const makeSheet = (name) => {
    const data = [];
    return {
      getName: () => name,
      getLastRow: () => data.length,
      getLastColumn: () => data.reduce((m, r) => Math.max(m, r.length), 0),
      setFrozenRows() {},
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
  const props = new Map([['APP_ENV', 'DEV'], ['DB_SPREADSHEET_ID', 'MOCK']]);
  const cacheMap = new Map();
  const ctx = vm.createContext({
    SpreadsheetApp: { openById: () => ss },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (props.has(k) ? props.get(k) : null), setProperty: (k, v) => props.set(k, v) }) },
    CacheService: { getScriptCache: () => ({ get: (k) => (cacheMap.has(k) ? cacheMap.get(k) : null), put: (k, v) => cacheMap.set(k, String(v)), remove: (k) => cacheMap.delete(k) }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: {
      base64Decode: (b64) => Array.from(Buffer.from(b64, 'base64')).map((b) => (b > 127 ? b - 256 : b)),
      newBlob: (bytes) => ({ _bytes: bytes }),
      unzip: (blob) => parseZipBufferForMock(blob._bytes),
      getUuid: () => '11111111-2222-3333-4444-555555555555',
      formatDate: () => '2026-12-28T09:00:00+07:00'
    },
    console
  });
  BACKEND_FILES.forEach((f) => vm.runInContext(read(f), ctx, { filename: f }));
  ctx.initializeDatabase({ seedDummyUsers: false });
  return { ctx, sheets };
}

test('6.1-A1: parseXlsxBase64Workbook reads multi-sheet workbook, headerRow=3, preserves 18-digit & leading-zero NIP as text, converts Excel date & detects #REF!', () => {
  const { ctx } = makeContext();
  const b64 = buildDummyMultiSheetXlsxBase64();
  const parsed = ctx.parseXlsxBase64Workbook('dummy_pensiun.xlsx', b64, { sheetName: 'Nominatif', headerRow: 3 });

  assert.equal(parsed.sheets.length, 2);
  assert.equal(parsed.selectedSheet, 'Nominatif');
  assert.equal(parsed.headerRow, 3);
  assert.deepEqual(Array.from(parsed.headers), ['NIP', 'NAMA', 'JENIS PEMBERHENTIAN', 'TMT PENSIUN']);
  assert.equal(parsed.totalDataRows, 2);
  assert.equal(parsed.emptyRowsSkipped, 1); // row 5 blank
  assert.equal(parsed.formulaErrorCount, 1);
  assert.equal(parsed.rows[0].values.NIP, '197001011995031001');
  assert.equal(typeof parsed.rows[0].values.NIP, 'string');
  assert.equal(parsed.rows[0].values['TMT PENSIUN'], '2027-01-01'); // Excel serial 46388
  assert.equal(parsed.rows[1].values.NIP, '001234567890123456');
  assert.equal(parsed.rows[1].values['JENIS PEMBERHENTIAN'], '#REF!');

  // Second sheet read
  const sheet2 = ctx.parseXlsxBase64Workbook('dummy_pensiun.xlsx', b64, { sheetName: 'Info Tambahan', headerRow: 1 });
  assert.equal(sheet2.rows[0].values.NIP, '197001011995031001');
  assert.equal(sheet2.rows[0].values['NOMOR HP'], '081200000001');
});

test('6.1-A2: validateImportFileMeta & parseXlsxBase64Workbook reject invalid extension, empty, oversized, and corrupt files', () => {
  const { ctx } = makeContext();
  assert.equal(ctx.validateImportFileMeta({ fileName: 'virus.pdf', fileSizeBytes: 100 }).code, 'FILE_TYPE_INVALID');
  assert.equal(ctx.validateImportFileMeta({ fileName: 'empty.xlsx', fileSizeBytes: 0 }).code, 'VALIDATION_ERROR');
  assert.equal(ctx.validateImportFileMeta({ fileName: 'huge.xlsx', fileSizeBytes: 26 * 1024 * 1024 }).code, 'FILE_SIZE_EXCEEDED');

  assert.throws(
    () => ctx.parseXlsxBase64Workbook('corrupt.xlsx', Buffer.from('NOT_A_ZIP_FILE').toString('base64')),
    (err) => err && err.code === 'FILE_TYPE_INVALID'
  );
});

test('6.1-A3: normalizeNipText preserves leading zeros, trims spaces/hyphens, rejects scientific notation & invalid lengths', () => {
  const { ctx } = makeContext();
  const okLeading = ctx.normalizeNipText(" '0012 3456-7890 123456 ");
  assert.equal(okLeading.valid, true);
  assert.equal(okLeading.normalized, '001234567890123456');
  assert.equal(okLeading.raw, " '0012 3456-7890 123456 ");

  const sci = ctx.normalizeNipText('1.97001E+17');
  assert.equal(sci.valid, false);
  assert.equal(sci.issueCode, 'SCIENTIFIC_NOTATION_NIP');

  const shortNip = ctx.normalizeNipText('19700101');
  assert.equal(shortNip.valid, false);
  assert.equal(shortNip.issueCode, 'INVALID_NIP_LENGTH');

  const empty = ctx.normalizeNipText('   ');
  assert.equal(empty.valid, false);
  assert.equal(empty.issueCode, 'EMPTY_NIP');
});

test('6.1-A4: parseImportDateValue handles ISO, DD/MM/YYYY, Indonesian month names, Excel serials, and rejects formula errors', () => {
  const { ctx } = makeContext();
  assert.equal(ctx.parseImportDateValue('2027-02-01').isoDate, '2027-02-01');
  assert.equal(ctx.parseImportDateValue('15/03/2027').isoDate, '2027-03-15');
  assert.equal(ctx.parseImportDateValue('17 Agustus 2027').isoDate, '2027-08-17');
  assert.equal(ctx.parseImportDateValue('46388').isoDate, '2027-01-01');
  assert.equal(ctx.parseImportDateValue('#N/A').valid, false);
  assert.equal(ctx.parseImportDateValue('31/02/2027').valid, false);
});

test('6.2-B1: suggestColumnMapping handles varied column names/order and respects OPEN-04 exclusion of SIMPEG tmt_pensiun', () => {
  const { ctx } = makeContext();
  const simpegRes = ctx.suggestColumnMapping(
    ['KAWASAN SDM', 'TMT PENSIUN', 'NAMA SATKER', 'NOMOR HP', 'NIP BARU'],
    'PENSIUN',
    'SIMPEG'
  );
  assert.equal(simpegRes.mappings['NIP BARU'], 'nip');
  assert.equal(simpegRes.mappings['NOMOR HP'], 'no_hp');
  assert.equal(simpegRes.mappings['NAMA SATKER'], 'unit_kerja');
  assert.equal(simpegRes.mappings['KAWASAN SDM'], 'lksdm');
  assert.equal(simpegRes.mappings['TMT PENSIUN'], ''); // OPEN-04: never auto-map SIMPEG to tmt_pensiun!
});

test('6.2-B2: validateImportMappings rejects duplicate target mappings, missing NIP in a source, and missing required entity fields', () => {
  const { ctx } = makeContext();
  const sources = [{ sourceId: 'SRC-1', sourceRole: 'NOMINATIF_PENSIUN', fileName: 'nom.xlsx', headers: ['NIP', 'NIP_ALT', 'NAMA'] }];

  const dup = ctx.validateImportMappings('PENSIUN', sources, {
    'SRC-1': { NIP: 'nip', NIP_ALT: 'nip', NAMA: 'nama' }
  });
  assert.equal(dup.valid, false);
  assert.ok(dup.errors.some((e) => e.code === 'DUPLICATE_TARGET_MAPPING' && e.field === 'nip'));
  assert.ok(dup.errors.some((e) => e.code === 'MISSING_REQUIRED_MAPPING' && e.field === 'jenis_pemberhentian'));
  assert.ok(dup.errors.some((e) => e.code === 'MISSING_REQUIRED_MAPPING' && e.field === 'tmt_pensiun'));

  const ok = ctx.validateImportMappings('PENSIUN', [
    { sourceId: 'S1', sourceRole: 'NOMINATIF_PENSIUN', fileName: 'nom.xlsx', headers: ['NIP', 'NAMA', 'JENIS', 'TMT'] },
    { sourceId: 'S2', sourceRole: 'SIMPEG', fileName: 'simpeg.xlsx', headers: ['NIP', 'HP'] }
  ], {
    S1: { NIP: 'nip', NAMA: 'nama', JENIS: 'jenis_pemberhentian', TMT: 'tmt_pensiun' },
    S2: { NIP: 'nip', HP: 'no_hp' }
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.errors.length, 0);
});

test('6.2-B3: mapping presets CRUD persists custom presets in CONFIG, keeps built-ins undeletable, and filters by processType', () => {
  const { ctx } = makeContext();
  const builtIns = ctx.listImportMappingPresets('PENSIUN');
  assert.ok(builtIns.length >= 4);

  const session = { username: 'admin.data1', roleCode: 'ADMIN' };
  const saved = ctx.saveImportMappingPreset({
    name: 'Preset Mutasi Custom',
    processType: 'MUTASI',
    sourceRole: 'MUTASI_EXCEL',
    mappings: { NIP_PEG: 'nip', NAMA_PEG: 'nama', TUJUAN: 'instansi_penerima', TGL_TMT: 'tmt_mutasi' }
  }, session);
  assert.equal(saved.isBuiltIn, false);

  const loaded = ctx.listImportMappingPresets('MUTASI');
  assert.ok(loaded.some((p) => p.presetId === saved.presetId));

  // Built-in cannot be deleted
  assert.throws(
    () => ctx.deleteImportMappingPreset('BUILTIN-NOMINATIF-PENSIUN', session),
    (err) => err && err.code === 'VALIDATION_ERROR'
  );

  // Soft delete custom preset
  ctx.deleteImportMappingPreset(saved.presetId, session);
  const afterDel = ctx.listImportMappingPresets('MUTASI');
  assert.ok(!afterDel.some((p) => p.presetId === saved.presetId));
});
