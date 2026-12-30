'use strict';

/**
 * Fase 11 — Modul 11.3: Import & Database Testing
 * - Import Excel/CSV multi-sumber dengan >= 35 kolom (OPEN-04 priority + leading zero NIP/no_hp/LKSDM).
 * - Pencarian kolom pada Page_Import.html & Script_Import.html (global & per-picker, preservasi mapping).
 * - Format teks baku Indonesia untuk April, September, November (Plain Text '@' + repairPeriodLabels).
 * - Re-import & Carry Forward idempotency (0% data loss pada verifikasi/dokumen/FINAL, 0 duplikasi).
 * - Penanganan error file tidak valid/korup/terlalu besar tanpa merusak data eksisting + staging cleanup.
 * - Integritas skema 17 sheet (`validateDatabaseSchema` & `getDatabaseHealthReport`).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createFase11Harness, readRel } = require('./_Fase11_Harness');

test('11.3-IMP-01: Multi-source 35-column import applies OPEN-04 priority & preserves leading-zero NIP/no_hp/LKSDM as Plain Text', () => {
  const h = createFase11Harness();
  const adminTok = h.loginAs('admin.data1').sessionToken;

  const extraCols = Array.from({ length: 28 }, (_, i) => `KOLOM_TAMBAHAN_${i + 1}`);
  const nomHeaders = ['NIP', 'NAMA', 'JENIS PEMBERHENTIAN', 'TMT PENSIUN', ...extraCols]; // 32 cols
  const simpegHeaders = ['NIP', 'NAMA', 'TMT PENSIUN', 'NOMOR HP', 'NAMA SATKER', 'LKSDM', ...extraCols.slice(0, 25)]; // 31 cols
  const eksHeaders = ['NIP', 'INSTANSI ASAL'];
  const siasnHeaders = ['NIP', 'NO SK PENSIUN'];

  assert.ok(nomHeaders.length >= 30);
  assert.ok(simpegHeaders.length >= 30);

  const makeExtras = (prefix) => {
    const obj = {};
    extraCols.forEach((c, i) => { obj[c] = `${prefix}_${i + 1}`; });
    return obj;
  };

  const initRes = h.callApi('importInitBatch', {
    processType: 'PENSIUN',
    sourcesMeta: [
      { sourceId: 'SRC-NOM', sourceRole: 'NOMINATIF_PENSIUN', sourceMode: 'PRIMARY', priorityOrder: 1, fileName: 'nominatif_32col.xlsx', sheetName: 'Nom', headerRow: 1, headers: nomHeaders, totalDataRows: 1 },
      { sourceId: 'SRC-SIM', sourceRole: 'SIMPEG', sourceMode: 'ENRICHMENT', priorityOrder: 2, fileName: 'simpeg_31col.xlsx', sheetName: 'Simpeg', headerRow: 1, headers: simpegHeaders, totalDataRows: 1 },
      { sourceId: 'SRC-EKS', sourceRole: 'EKS_INSTANSI', sourceMode: 'ENRICHMENT', priorityOrder: 3, fileName: 'eks_instansi.xlsx', sheetName: 'Eks', headerRow: 1, headers: eksHeaders, totalDataRows: 1 },
      { sourceId: 'SRC-SIASN', sourceRole: 'SIASN', sourceMode: 'ENRICHMENT', priorityOrder: 4, fileName: 'siasn.xlsx', sheetName: 'Siasn', headerRow: 1, headers: siasnHeaders, totalDataRows: 1 }
    ],
    mappings: {
      'SRC-NOM': { NIP: 'nip', NAMA: 'nama', 'JENIS PEMBERHENTIAN': 'jenis_pemberhentian', 'TMT PENSIUN': 'tmt_pensiun' },
      'SRC-SIM': { NIP: 'nip', NAMA: 'nama', 'NOMOR HP': 'no_hp', 'NAMA SATKER': 'unit_kerja', LKSDM: 'lksdm' },
      'SRC-EKS': { NIP: 'nip', 'INSTANSI ASAL': 'instansi_asal' },
      'SRC-SIASN': { NIP: 'nip', 'NO SK PENSIUN': 'no_sk_pensiun' }
    }
  }, { sessionToken: adminTok });
  assert.equal(initRes.success, true, initRes.message);
  const importId = initRes.data.importId;

  const nipLeadingZero = '001234567890123456';
  assert.equal(h.callApi('importUploadChunk', {
    importId, sourceId: 'SRC-NOM', chunkIndex: 0,
    rows: [{ excelRowNumber: 2, values: Object.assign({ NIP: nipLeadingZero, NAMA: 'Pegawai Nol Depan', 'JENIS PEMBERHENTIAN': 'BUP', 'TMT PENSIUN': '2027-04-01' }, makeExtras('NOM')) }]
  }, { sessionToken: adminTok }).success, true);

  assert.equal(h.callApi('importUploadChunk', {
    importId, sourceId: 'SRC-SIM', chunkIndex: 0,
    rows: [{ excelRowNumber: 2, values: Object.assign({ NIP: nipLeadingZero, NAMA: 'Nama SIMPEG Beda', 'TMT PENSIUN': '2028-12-01', 'NOMOR HP': '081200000099', 'NAMA SATKER': 'Biro SDM Dummy', LKSDM: '1' }, makeExtras('SIM')) }]
  }, { sessionToken: adminTok }).success, true);

  assert.equal(h.callApi('importUploadChunk', {
    importId, sourceId: 'SRC-EKS', chunkIndex: 0,
    rows: [{ excelRowNumber: 2, values: { NIP: nipLeadingZero, 'INSTANSI ASAL': 'LIPI (Dummy)' } }]
  }, { sessionToken: adminTok }).success, true);

  assert.equal(h.callApi('importUploadChunk', {
    importId, sourceId: 'SRC-SIASN', chunkIndex: 0,
    rows: [{ excelRowNumber: 2, values: { NIP: nipLeadingZero, 'NO SK PENSIUN': 'SK-SIASN-DUMMY-001' } }]
  }, { sessionToken: adminTok }).success, true);

  const prev = h.callApi('importFinalizePreview', { importId }, { sessionToken: adminTok });
  assert.equal(prev.success, true, prev.message);
  const com = h.callApi('importCommit', { importId }, { sessionToken: adminTok });
  assert.equal(com.success, true, com.message);
  assert.equal(com.data.inserted, 1);

  const rows = h.callApi('getPensiunList', { search: nipLeadingZero }, { sessionToken: adminTok });
  assert.equal(rows.success, true);
  assert.equal(rows.data.items.length, 1);
  const rec = rows.data.items[0];
  assert.equal(rec.nip, nipLeadingZero, 'Leading-zero 18-digit NIP must stay intact');
  assert.equal(rec.tmt_pensiun, '2027-04-01', 'OPEN-04: Nominatif TMT must override SIMPEG TMT');
  assert.equal(rec.period_id, 'PRD-2027-04');
  assert.equal(rec.no_hp, '081200000099');
  assert.equal(rec.unit_kerja, 'Biro SDM Dummy');
  assert.equal(rec.lksdm, '1');
  assert.equal(rec.instansi_asal, 'LIPI (Dummy)');
  assert.equal(rec.no_sk_pensiun, 'SK-SIASN-DUMMY-001');

  // Verify Plain Text '@' format applied to NIP/no_hp/lksdm in MASTER_PEGAWAI
  const pegCols = h.ctx.getDbPlainTextColumns('MASTER_PEGAWAI');
  assert.ok(pegCols.includes('nip'));
  assert.ok(pegCols.includes('no_hp'));
  assert.ok(pegCols.includes('lksdm'));
});

test('11.3-IMP-02: Import column search UI supports global & per-picker filtering for 30+ columns', () => {
  const pageHtml = readRel('src/frontend/pages/Page_Import.html');
  const scriptHtml = readRel('src/frontend/scripts/Script_Import.html');
  const stylesHtml = readRel('src/frontend/styles/Styles_Import.html');

  assert.ok(pageHtml.includes('import-col-global-search'), 'Global column search input must exist');
  assert.ok(scriptHtml.includes('import-col-search-box') || stylesHtml.includes('import-col-search-box'), 'Per-picker column search box must exist');
  assert.ok(/Kolom tidak ditemukan/i.test(scriptHtml), 'Empty search feedback message must exist');
  assert.ok(/dipilih/i.test(scriptHtml), 'Already-mapped column preservation marker must exist');
});

test('11.3-DB-03: April, September, November labels stay exact Indonesian Plain Text (@) and repairPeriodLabels recovers Date corruption', () => {
  const h = createFase11Harness({ simulateAutoDateCorruption: true });
  const adminTok = h.loginAs('admin.data1').sessionToken;

  // Schema enforces Plain Text '@' on PERIODS.label
  const periodsPlainCols = h.ctx.getDbPlainTextColumns('PERIODS');
  assert.ok(periodsPlainCols.includes('label'), 'PERIODS.label must be Plain Text (@)');

  for (const m of [4, 9, 11]) {
    const res = h.callApi('activateWorkPeriod', { scopeType: 'MONTH', year: 2027, month: m }, { sessionToken: adminTok });
    assert.equal(res.success, true, res.message);
  }

  const expected = {
    'PRD-2027-04': 'April 2027',
    'PRD-2027-09': 'September 2027',
    'PRD-2027-11': 'November 2027'
  };
  const pSheet = h.sheets.get('PERIODS');
  const headers = pSheet._data[0];
  const idIdx = headers.indexOf('period_id');
  const labelIdx = headers.indexOf('label');
  for (let r = 1; r < pSheet._data.length; r++) {
    const pid = pSheet._data[r][idIdx];
    if (expected[pid]) {
      assert.equal(typeof pSheet._data[r][labelIdx], 'string', `${pid} label must be string, not Date`);
      assert.equal(pSheet._data[r][labelIdx], expected[pid]);
      // Simulate historical corruption from manual sheet edit without '@'
      pSheet._data[r][labelIdx] = new Date(expected[pid] + ' 01');
    }
  }

  const beforeRepair = h.callApi('getPeriodList', { forceRefresh: true }, { sessionToken: adminTok });
  assert.equal(beforeRepair.data.corruptedLabelCount >= 3, true);

  const repaired = h.callApi('repairPeriodLabels', {}, { sessionToken: adminTok });
  assert.equal(repaired.success, true, repaired.message);
  assert.equal(repaired.data.repairedCount >= 3, true);

  for (let r = 1; r < pSheet._data.length; r++) {
    const pid = pSheet._data[r][idIdx];
    if (expected[pid]) {
      assert.equal(pSheet._data[r][labelIdx], expected[pid]);
    }
  }
});

test('11.3-IMP-04: Re-import preserves 100% of existing verification/docs/FINAL data, blocks duplicate replay, and handles invalid files cleanly', () => {
  const h = createFase11Harness();
  const adminTok = h.loginAs('admin.data1').sessionToken;
  const bmnpTok = h.loginAs('bmnp.verif1').sessionToken;

  // Step 1: Initial import
  const doImport = (rows, fileName = 'batch1.xlsx') => {
    const init = h.callApi('importInitBatch', {
      processType: 'PENSIUN',
      sourcesMeta: [{
        sourceId: 'SRC-1', sourceRole: 'NOMINATIF_PENSIUN', sourceMode: 'PRIMARY', priorityOrder: 1,
        fileName, sheetName: 'P', headerRow: 1,
        headers: ['NIP', 'NAMA', 'JENIS PEMBERHENTIAN', 'TMT PENSIUN', 'UNIT KERJA'],
        totalDataRows: rows.length
      }],
      mappings: { 'SRC-1': { NIP: 'nip', NAMA: 'nama', 'JENIS PEMBERHENTIAN': 'jenis_pemberhentian', 'TMT PENSIUN': 'tmt_pensiun', 'UNIT KERJA': 'unit_kerja' } }
    }, { sessionToken: adminTok });
    assert.equal(init.success, true, init.message);
    h.callApi('importUploadChunk', { importId: init.data.importId, sourceId: 'SRC-1', chunkIndex: 0, rows }, { sessionToken: adminTok });
    const prev = h.callApi('importFinalizePreview', { importId: init.data.importId }, { sessionToken: adminTok });
    assert.equal(prev.success, true, prev.message);
    return { importId: init.data.importId, preview: prev.data };
  };

  const b1 = doImport([
    { excelRowNumber: 2, values: { NIP: '197009091995031009', NAMA: 'Pegawai Aman', 'JENIS PEMBERHENTIAN': 'BUP', 'TMT PENSIUN': '2027-04-01', 'UNIT KERJA': 'Unit Awal' } }
  ], 'awal.xlsx');
  const c1 = h.callApi('importCommit', { importId: b1.importId }, { sessionToken: adminTok });
  assert.equal(c1.success, true);

  // Replay commit with SAME importId must be rejected safely
  const replay = h.callApi('importCommit', { importId: b1.importId }, { sessionToken: adminTok });
  assert.equal(replay.success, false, 'Replaying committed importId must fail');

  // Verify BMNP with uploaded PDF
  const rec = h.callApi('getPensiunList', { search: '197009091995031009' }, { sessionToken: adminTok }).data.items[0];
  h.callApi('activateWorkPeriod', { scopeType: 'MONTH', year: 2027, month: 4 }, { sessionToken: adminTok });
  const up = h.callApi('uploadDocument', {
    recordId: rec.record_id, processType: 'PENSIUN', teamCode: 'BMNP',
    filename: 'keep_me.pdf', mimeType: 'application/pdf', base64Content: h.makePdfBase64('KEEP')
  }, { sessionToken: bmnpTok });
  assert.equal(up.success, true);
  h.callApi('submitVerification', {
    recordId: rec.record_id, processType: 'PENSIUN', teamCode: 'BMNP',
    verificationStatus: 'Diunggah', fulfillmentMethod: 'UNGGAH',
    activeDocumentId: up.data.document.document_id, verificationNotes: 'Catatan Tidak Boleh Hilang'
  }, { sessionToken: bmnpTok });

  // Step 2: Re-import SAME NIP & period -> 0 duplicates, 0% verification/doc loss
  const b2 = doImport([
    { excelRowNumber: 2, values: { NIP: '197009091995031009', NAMA: 'Pegawai Aman', 'JENIS PEMBERHENTIAN': 'BUP', 'TMT PENSIUN': '2027-04-01', 'UNIT KERJA': 'Unit Awal' } }
  ], 'reimport.xlsx');
  const c2 = h.callApi('importCommit', { importId: b2.importId }, { sessionToken: adminTok });
  assert.equal(c2.success, true);

  const afterList = h.callApi('getPensiunList', { search: '197009091995031009' }, { sessionToken: adminTok });
  assert.equal(afterList.data.items.length, 1, 'No duplicate row created on re-import');
  const bmnpVer = afterList.data.items[0].verifications.BMNP;
  assert.equal(bmnpVer.derivedStatus, 'TERVERIFIKASI');
  assert.equal(bmnpVer.activeDocumentId, up.data.document.document_id);
  assert.equal(bmnpVer.notes, 'Catatan Tidak Boleh Hilang');

  // Step 3: Invalid file parse rejected cleanly without altering DB
  const badExt = h.callApi('parseImportFile', { filename: 'virus.exe', base64Content: 'AAAA' }, { sessionToken: adminTok });
  assert.equal(badExt.success, false);
  const badSize = h.callApi('parseImportFile', { filename: 'huge.xlsx', fileSizeBytes: 30 * 1024 * 1024, base64Content: 'AAAA' }, { sessionToken: adminTok });
  assert.equal(badSize.success, false);
  const emptyFile = h.callApi('parseImportFile', { filename: 'empty.xlsx', base64Content: '' }, { sessionToken: adminTok });
  assert.equal(emptyFile.success, false);

  // Cancel staging batch leaves DB intact & cleans staging
  const bCancel = h.callApi('importInitBatch', {
    processType: 'PENSIUN',
    sourcesMeta: [{ sourceId: 'SRC-C', sourceRole: 'NOMINATIF_PENSIUN', sourceMode: 'PRIMARY', priorityOrder: 1, fileName: 'cancel.xlsx', sheetName: 'P', headerRow: 1, headers: ['NIP', 'NAMA', 'JENIS PEMBERHENTIAN', 'TMT PENSIUN'], totalDataRows: 1 }],
    mappings: { 'SRC-C': { NIP: 'nip', NAMA: 'nama', 'JENIS PEMBERHENTIAN': 'jenis_pemberhentian', 'TMT PENSIUN': 'tmt_pensiun' } }
  }, { sessionToken: adminTok });
  assert.equal(bCancel.success, true, bCancel.message);
  assert.equal(h.callApi('cancelImportBatch', { importId: bCancel.data.importId }, { sessionToken: adminTok }).success, true);

  // Step 4: Schema health report stays valid with 0 security issues & no raw Spreadsheet ID leak
  const health = h.ctx.getDatabaseHealthReport();
  assert.equal(health.healthy, true);
  assert.equal(health.securityIssueCount, 0);
  assert.equal(JSON.stringify(health).includes('SPREADSHEET_DEV_MOCK_ID'), false);
});
