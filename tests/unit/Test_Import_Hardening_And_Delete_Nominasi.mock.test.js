'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createFase11Harness, readRel } = require('../integration/_Fase11_Harness');

function setupEnv() {
  const env = createFase11Harness({ bootstrap: true, seedDummyUsers: true });
  // Ensure active work period covering 2027-01..2027-12
  env.ctx.dbInsertRow('PERIODS', {
    period_id: 'PRD-2027-01',
    year: 2027,
    month: 1,
    quarter: 'Q1',
    semester: 'S1',
    label: 'Januari 2027',
    period_status: 'AKTIF',
    created_by: 'TEST',
    created_at: '2026-12-31T08:00:00+07:00',
    updated_at: '2026-12-31T08:00:00+07:00',
    updated_by: 'TEST'
  });
  const superTok = env.loginAs('superadmin.dev').sessionToken;
  const adminTok = env.loginAs('admin.data1').sessionToken;
  const mukTok = env.loginAs('mukesra.koord').sessionToken;
  const bmnpTok = env.loginAs('bmnp.verif1').sessionToken;
  // Also attach DriveApp.getFileById spy to verify setTrashed(true)
  const trashedIds = [];
  env.ctx.DriveApp.getFileById = (id) => ({
    getId: () => id,
    setTrashed(flag) {
      if (flag) trashedIds.push(id);
    }
  });
  return { ...env, superTok, adminTok, mukTok, bmnpTok, trashedIds };
}

test('IH-1: Exclusive RBAC — TIM_MUKESRA denied on all Import & Master write/delete routes, allowed read-only', () => {
  const { callApi, adminTok, superTok, mukTok } = setupEnv();

  // Read routes stay allowed for TIM_MUKESRA
  for (const act of ['listMasterPegawai', 'getPensiunList', 'getMutasiList', 'getKPList']) {
    const res = callApi(act, {}, { sessionToken: mukTok });
    assert.equal(res.success, true, `TIM_MUKESRA should be able to VIEW via ${act}`);
  }

  // Import routes (including MUTASI) denied for TIM_MUKESRA
  for (const act of ['importPreview', 'listImportMappingPresets', 'getImportHistory']) {
    const res = callApi(act, { processType: 'MUTASI' }, { sessionToken: mukTok });
    assert.equal(res.success, false, `TIM_MUKESRA must be blocked from ${act}`);
    assert.equal(res.errors[0].code, 'RBAC_FORBIDDEN');
  }

  // Master write & delete routes denied for TIM_MUKESRA
  for (const [act, payload] of [
    ['createMasterPegawai', { nip: '197001011995031099', nama: 'Uji Blok' }],
    ['updateMasterPegawai', { pegawaiId: 'PGW-0001', expectedVersion: 1, nama: 'Uji' }],
    ['createPensiun', { nip: '197001011995031099', nama: 'Uji', jenisPemberhentian: 'BUP', tmtPensiun: '2027-01-01' }],
    ['updatePensiun', { recordId: 'PSN-202701-0001', expectedVersion: 1, nama: 'Uji' }],
    ['deletePensiun', { recordId: 'PSN-202701-0001', reason: 'Coba hapus' }],
    ['createMutasi', { nip: '197001011995031099', instansiPenerima: 'X', tmtMutasi: '2027-01-01' }],
    ['deleteMutasi', { recordId: 'MUT-202701-0001', reason: 'Coba hapus' }],
    ['createKP', { nip: '197001011995031099', tmtKp: '2027-01-01' }],
    ['deleteKP', { recordId: 'KP-202701-0001', reason: 'Coba hapus' }]
  ]) {
    const res = callApi(act, payload, { sessionToken: mukTok });
    assert.equal(res.success, false, `TIM_MUKESRA must be blocked from ${act}`);
    assert.equal(res.errors[0].code, 'RBAC_FORBIDDEN');
  }

  // ADMIN & SUPER_ADMIN allowed on Master create + Import
  assert.equal(callApi('createMasterPegawai', { nip: '197001011995031011', nama: 'Pegawai Admin' }, { sessionToken: adminTok }).success, true);
  assert.equal(callApi('createMasterPegawai', { nip: '197001011995031012', nama: 'Pegawai Super' }, { sessionToken: superTok }).success, true);
  assert.equal(callApi('getImportHistory', {}, { sessionToken: adminTok }).success, true);
});

test('IH-2: Isolated hard-delete nominasi removes target + verifications + docs + trashes Drive files, leaves Master Pegawai & other services untouched', () => {
  const { ctx, callApi, adminTok, trashedIds } = setupEnv();
  const nip = '197101011995031001';

  const pegRes = callApi('createMasterPegawai', { nip, nama: 'Pegawai Hapus Uji', unitKerja: 'Satker A' }, { sessionToken: adminTok });
  assert.equal(pegRes.success, true);
  const psnRes = callApi('createPensiun', { nip, nama: 'Pegawai Hapus Uji', jenisPemberhentian: 'BUP', tmtPensiun: '2027-01-01' }, { sessionToken: adminTok });
  assert.equal(psnRes.success, true);
  const psnId = psnRes.data.record.record_id;
  const mutRes = callApi('createMutasi', { nip, instansiPenerima: 'Kementerian Uji', tmtMutasi: '2027-01-01' }, { sessionToken: adminTok });
  assert.equal(mutRes.success, true);

  // Add simulated active document with Drive file ID on PENSIUN record
  ctx.dbInsertRow('DOCUMENT_RECORDS', {
    document_id: 'DOC-TEST-001',
    record_id: psnId,
    verification_id: `VER-${psnId}-BMNP`,
    period_id: 'PRD-2027-01',
    process_type: 'PENSIUN',
    team_code: 'BMNP',
    document_type_code: 'DOC_BMN',
    storage_type: 'UNGGAH',
    drive_file_id: 'DRV_FILE_TO_TRASH_01',
    document_url: 'https://drive.google.com/file/d/DRV_FILE_TO_TRASH_01/view',
    original_filename: 'bmn.pdf',
    doc_version: 1,
    is_current: true,
    uploaded_by: 'bmnp.verif1',
    uploaded_at: '2027-01-02T08:00:00+07:00'
  });

  // Reason required (>= 5 chars)
  const noReason = callApi('deletePensiun', { recordId: psnId, reason: 'ok' }, { sessionToken: adminTok });
  assert.equal(noReason.success, false);
  assert.equal(noReason.errors[0].code, 'VALIDATION_ERROR');

  // Lock record as FINAL -> must reject hard-delete
  ctx.dbUpdateRow('MASTER_PENSIUN', psnId, { record_status: 'FINAL' });
  const lockedDel = callApi('deletePensiun', { recordId: psnId, reason: 'Salah nominasi final' }, { sessionToken: adminTok });
  assert.equal(lockedDel.success, false);
  assert.equal(lockedDel.errors[0].code, 'RECORD_FINALIZED_LOCKED');

  // Reopen/unlock to AKTIF -> hard-delete succeeds
  ctx.dbUpdateRow('MASTER_PENSIUN', psnId, { record_status: 'AKTIF' });
  const verBefore = ctx.getGlobalDataVersion_();
  const delRes = callApi('deletePensiun', { recordId: psnId, reason: 'Nominasi dibatalkan karena penundaan resmi' }, { sessionToken: adminTok });
  assert.equal(delRes.success, true);
  assert.equal(delRes.data.deletedVerificationsCount, 6);
  assert.equal(delRes.data.deletedDocumentsCount, 1);
  assert.equal(delRes.data.driveFilesTrashedCount, 1);
  assert.deepEqual(trashedIds, ['DRV_FILE_TO_TRASH_01']);

  // Verify isolation & cache/data_version bump
  assert.equal(ctx.dbFindById('MASTER_PENSIUN', psnId, { useCache: false }), null);
  assert.equal(ctx.dbFindByField('VERIFICATION_RECORDS', 'record_id', psnId, { useCache: false }).length, 0);
  assert.equal(ctx.dbFindByField('DOCUMENT_RECORDS', 'record_id', psnId, { useCache: false }).length, 0);
  assert.ok(ctx.dbFindByField('MASTER_PEGAWAI', 'nip', nip, { useCache: false }).length === 1, 'MASTER_PEGAWAI must stay untouched');
  assert.ok(ctx.dbFindByField('MASTER_MUTASI', 'nip', nip, { useCache: false }).length === 1, 'MASTER_MUTASI must stay untouched');
  assert.notEqual(ctx.getGlobalDataVersion_(), verBefore);

  // AUDIT_LOG snapshot exists
  const delAudits = ctx.dbFindAll('AUDIT_LOG', { useCache: false }).filter((a) => a.action_type === 'DELETE' && a.entity_id === psnId);
  assert.equal(delAudits.length, 1);
  assert.equal(delAudits[0].reason, 'Nominasi dibatalkan karena penundaan resmi');
  const snap = JSON.parse(delAudits[0].old_value);
  assert.equal(snap.nip, nip);
  assert.equal(snap.documentsCount, 1);
});

test('IH-3: Manual origin badge + Mode 2 auto-overwrite + per-record AUDIT_LOG + empty cell protection', () => {
  const { ctx, callApi, adminTok } = setupEnv();
  const nip = '197202021996031002';

  // Manual create -> data_source = 'MANUAL'
  const created = callApi('createPensiun', {
    nip,
    nama: 'Pegawai Manual Awal',
    jenisPemberhentian: 'BUP',
    tmtPensiun: '2027-01-01',
    unitKerja: 'Unit Lama',
    noHp: '081211112222'
  }, { sessionToken: adminTok });
  assert.equal(created.success, true);
  assert.equal(created.data.record.data_source, 'MANUAL');

  // Import Mode 2 with updated unitKerja and EMPTY noHp
  const prev = callApi('importPreview', {
    processType: 'PENSIUN',
    importMode: 'UPDATE',
    sources: [{
      sourceId: 'S1',
      sourceRole: 'NOMINATIF_PENSIUN',
      fileName: 'manual_override.xlsx',
      sheetName: 'Sheet1',
      headers: ['NIP', 'NAMA', 'JENIS', 'TMT', 'UNIT KERJA', 'NO HP'],
      rows: [{
        excelRowNumber: 2,
        values: { NIP: nip, NAMA: 'Pegawai Manual Awal', JENIS: 'BUP', TMT: '2027-01-01', 'UNIT KERJA': 'Unit Baru Import', 'NO HP': '' }
      }]
    }],
    mappings: { S1: { NIP: 'nip', NAMA: 'nama', JENIS: 'jenis_pemberhentian', TMT: 'tmt_pensiun', 'UNIT KERJA': 'unit_kerja', 'NO HP': 'no_hp' } }
  }, { sessionToken: adminTok });
  assert.equal(prev.success, true);
  const item = prev.data.items[0];
  assert.equal(item.isManualOrigin, true);
  assert.equal(item.decision, 'USE_INCOMING');

  const com = callApi('importCommit', { importId: prev.data.importId }, { sessionToken: adminTok });
  assert.equal(com.success, true);
  assert.equal(com.data.updated, 1);

  const after = ctx.dbFindById('MASTER_PENSIUN', created.data.record.record_id, { useCache: false });
  assert.equal(after.unit_kerja, 'Unit Baru Import');
  assert.equal(after.no_hp, '081211112222', 'Empty Excel cell must NOT erase existing no_hp');

  // Check per-record old -> new audit log
  const perAud = ctx.dbFindAll('AUDIT_LOG', { useCache: false }).filter(
    (a) => a.action_type === 'IMPORT' && a.entity_id === created.data.record.record_id
  );
  assert.equal(perAud.length, 1);
  assert.equal(JSON.parse(perAud[0].old_value).unit_kerja, 'Unit Lama');
  assert.equal(JSON.parse(perAud[0].new_value).unit_kerja, 'Unit Baru Import');
  assert.match(perAud[0].reason, /Origin: Input\/Edit Manual/);

  // Manual edit on a MANUAL record keeps MANUAL; manual edit on an IMPORT_MULTI record sets MANUAL_EDITED
  const upd = callApi('updatePensiun', {
    recordId: created.data.record.record_id,
    expectedVersion: after.version,
    keterangan: 'Koreksi manual admin'
  }, { sessionToken: adminTok });
  assert.equal(upd.success, true);
  assert.equal(upd.data.record.data_source, 'MANUAL');

  ctx.dbUpdateRow('MASTER_PENSIUN', created.data.record.record_id, { data_source: 'IMPORT_MULTI' });
  const updImp = callApi('updatePensiun', {
    recordId: created.data.record.record_id,
    expectedVersion: upd.data.record.version,
    keterangan: 'Koreksi manual atas data import'
  }, { sessionToken: adminTok });
  assert.equal(updImp.success, true);
  assert.equal(updImp.data.record.data_source, 'MANUAL_EDITED');
});

test('IH-4: Pensiun cross-period TMT revision syncs period_id across MASTER/VERIFICATION/DOCUMENT & rollback restores; Mutasi treats cross-period as NEW', () => {
  const { ctx, callApi, adminTok } = setupEnv();
  const nipPen = '196504041990031004';
  const nipMut = '197905052005011005';

  // Seed Pensiun in Januari 2027 + active document
  const pInit = callApi('createPensiun', {
    nip: nipPen,
    nama: 'Pegawai Revisi TMT',
    jenisPemberhentian: 'BUP',
    tmtPensiun: '2027-01-01'
  }, { sessionToken: adminTok }).data.record;
  ctx.dbInsertRow('DOCUMENT_RECORDS', {
    document_id: 'DOC-TMT-001',
    record_id: pInit.record_id,
    verification_id: `VER-${pInit.record_id}-BMNP`,
    period_id: 'PRD-2027-01',
    process_type: 'PENSIUN',
    team_code: 'BMNP',
    document_type_code: 'DOC_BMN',
    storage_type: 'LINK',
    document_url: 'https://example.test/doc',
    doc_version: 1,
    is_current: true,
    uploaded_by: 'bmnp.verif1',
    uploaded_at: '2027-01-02T08:00:00+07:00'
  });

  // Import revised TMT -> 1 September 2027
  const prevRev = callApi('importPreview', {
    processType: 'PENSIUN',
    importMode: 'UPDATE',
    sources: [{
      sourceId: 'R1',
      sourceRole: 'NOMINATIF_PENSIUN',
      fileName: 'revisi_tmt.xlsx',
      sheetName: 'Sheet1',
      headers: ['NIP', 'NAMA', 'JENIS', 'TMT'],
      rows: [{ excelRowNumber: 2, values: { NIP: nipPen, NAMA: 'Pegawai Revisi TMT', JENIS: 'BUP', TMT: '1 September 2027' } }]
    }],
    mappings: { R1: { NIP: 'nip', NAMA: 'nama', JENIS: 'jenis_pemberhentian', TMT: 'tmt_pensiun' } }
  }, { sessionToken: adminTok });
  assert.equal(prevRev.success, true);
  const revItem = prevRev.data.items[0];
  assert.equal(revItem.isTmtRevision, true);
  assert.equal(revItem.existingPeriodId, 'PRD-2027-01');
  assert.equal(revItem.targetPeriodId, 'PRD-2027-09');
  assert.equal(revItem.decision, 'USE_INCOMING');

  const comRev = callApi('importCommit', { importId: prevRev.data.importId }, { sessionToken: adminTok });
  assert.equal(comRev.success, true);
  assert.equal(comRev.data.syncedPeriodRecords, 1);

  assert.equal(ctx.dbFindById('MASTER_PENSIUN', pInit.record_id, { useCache: false }).period_id, 'PRD-2027-09');
  assert.equal(ctx.dbFindByField('VERIFICATION_RECORDS', 'record_id', pInit.record_id, { useCache: false }).every((v) => v.period_id === 'PRD-2027-09'), true);
  assert.equal(ctx.dbFindById('DOCUMENT_RECORDS', 'DOC-TMT-001', { useCache: false }).period_id, 'PRD-2027-09');

  // Rollback restores old period_id on master + verification + document
  const rb = callApi('deleteImportBatchAndRollback', { importId: prevRev.data.importId, reason: 'Uji rollback revisi TMT' }, { sessionToken: adminTok });
  assert.equal(rb.success, true);
  assert.equal(ctx.dbFindById('MASTER_PENSIUN', pInit.record_id, { useCache: false }).period_id, 'PRD-2027-01');
  assert.equal(ctx.dbFindByField('VERIFICATION_RECORDS', 'record_id', pInit.record_id, { useCache: false }).every((v) => v.period_id === 'PRD-2027-01'), true);
  assert.equal(ctx.dbFindById('DOCUMENT_RECORDS', 'DOC-TMT-001', { useCache: false }).period_id, 'PRD-2027-01');

  // Option INSERT ("Buat Baru") is allowed on cross-period Pensiun revision
  const prevNew = callApi('importPreview', {
    processType: 'PENSIUN',
    importMode: 'INITIAL',
    sources: [{
      sourceId: 'R2',
      sourceRole: 'NOMINATIF_PENSIUN',
      fileName: 'revisi_baru.xlsx',
      sheetName: 'Sheet1',
      headers: ['NIP', 'NAMA', 'JENIS', 'TMT'],
      rows: [{ excelRowNumber: 2, values: { NIP: nipPen, NAMA: 'Pegawai Revisi TMT', JENIS: 'BUP', TMT: '1 November 2027' } }]
    }],
    mappings: { R2: { NIP: 'nip', NAMA: 'nama', JENIS: 'jenis_pemberhentian', TMT: 'tmt_pensiun' } }
  }, { sessionToken: adminTok });
  const resIns = callApi('resolveImportConflicts', {
    importId: prevNew.data.importId,
    resolutions: [{ itemId: prevNew.data.items[0].itemId, decision: 'INSERT' }]
  }, { sessionToken: adminTok });
  assert.equal(resIns.success, true);
  assert.equal(resIns.data.summary.readyToInsertCount, 1);

  // MUTASI cross-period same NIP -> NEW with otherPeriodIds
  callApi('createMasterPegawai', { nip: nipMut, nama: 'Pegawai Mutasi Ganda' }, { sessionToken: adminTok });
  callApi('createMutasi', { nip: nipMut, instansiPenerima: 'Instansi A', tmtMutasi: '2027-01-01' }, { sessionToken: adminTok });
  const mutPrev = callApi('importPreview', {
    processType: 'MUTASI',
    importMode: 'UPDATE',
    sources: [{
      sourceId: 'M1',
      sourceRole: 'MUTASI_EXCEL',
      fileName: 'mut_baru.xlsx',
      sheetName: 'Sheet1',
      headers: ['NIP', 'NAMA', 'TUJUAN', 'TMT'],
      rows: [{ excelRowNumber: 2, values: { NIP: nipMut, NAMA: 'Pegawai Mutasi Ganda', TUJUAN: 'Instansi B', TMT: '1 April 2027' } }]
    }],
    mappings: { M1: { NIP: 'nip', NAMA: 'nama', TUJUAN: 'instansi_penerima', TMT: 'tmt_mutasi' } }
  }, { sessionToken: adminTok });
  assert.equal(mutPrev.success, true);
  assert.equal(mutPrev.data.items[0].status, 'NEW');
  assert.equal(mutPrev.data.items[0].decision, 'INSERT');
  assert.deepEqual(Array.from(mutPrev.data.items[0].otherPeriodIds), ['PRD-2027-01']);
});

test('IH-5: NOT_FOUND_IN_DB status, 2-mode error logging (VALID_ONLY vs BYPASS_ERROR), and radio/warning UI hooks', () => {
  const { ctx, callApi, adminTok } = setupEnv();
  const existingNip = '198001012005011010';
  callApi('createMasterPegawai', { nip: existingNip, nama: 'Pegawai Ada' }, { sessionToken: adminTok });

  // syncExistingOnly works WITHOUT importMode='UPDATE' (single automatic Upsert flow)
  const partialPrev = callApi('importPreview', {
    processType: 'PEGAWAI',
    syncExistingOnly: true,
    selectedFields: ['nip', 'unit_kerja'],
    sources: [{
      sourceId: 'P1',
      sourceRole: 'PEGAWAI_EXCEL',
      fileName: 'partial.xlsx',
      sheetName: 'Sheet1',
      headers: ['NIP', 'UNIT KERJA'],
      rows: [
        { excelRowNumber: 2, values: { NIP: existingNip, 'UNIT KERJA': 'Unit Update' } },
        { excelRowNumber: 3, values: { NIP: '198909092019011099', 'UNIT KERJA': 'Unit Baru' } }
      ]
    }],
    mappings: { P1: { NIP: 'nip', 'UNIT KERJA': 'unit_kerja' } }
  }, { sessionToken: adminTok });
  assert.equal(partialPrev.success, true);
  const notFoundItem = partialPrev.data.items.find((x) => x.nip === '198909092019011099');
  assert.equal(notFoundItem.status, 'NOT_FOUND_IN_DB');
  assert.equal(notFoundItem.decision, 'SKIP');
  assert.equal(partialPrev.data.summary.notFoundInDbCount, 1);
  const partialCom = callApi('importCommit', { importId: partialPrev.data.importId }, { sessionToken: adminTok });
  assert.equal(partialCom.success, true);
  assert.equal(partialCom.data.inserted, 0);
  assert.equal(partialCom.data.updated, 1);
  assert.equal(ctx.dbFindByField('MASTER_PEGAWAI', 'nip', '198909092019011099', { useCache: false }).length, 0);
  assert.equal(ctx.dbFindByField('MASTER_PEGAWAI', 'nip', existingNip, { useCache: false })[0].nama, 'Pegawai Ada');

  // Unchecked (syncExistingOnly: false, no importMode): new NIP -> INSERT, existing NIP -> UPDATE (USE_INCOMING)
  const upsertPrev = callApi('importPreview', {
    processType: 'PEGAWAI',
    syncExistingOnly: false,
    sources: [{
      sourceId: 'U1',
      sourceRole: 'PEGAWAI_EXCEL',
      fileName: 'upsert.xlsx',
      sheetName: 'Sheet1',
      headers: ['NIP', 'NAMA', 'UNIT KERJA'],
      rows: [
        { excelRowNumber: 2, values: { NIP: existingNip, NAMA: 'Pegawai Ada', 'UNIT KERJA': 'Unit Upsert' } },
        { excelRowNumber: 3, values: { NIP: '198909092019011099', NAMA: 'Pegawai Baru Upsert', 'UNIT KERJA': 'Unit Baru' } }
      ]
    }],
    mappings: { U1: { NIP: 'nip', NAMA: 'nama', 'UNIT KERJA': 'unit_kerja' } }
  }, { sessionToken: adminTok });
  assert.equal(upsertPrev.success, true);
  assert.equal(upsertPrev.data.items.find((x) => x.nip === existingNip).decision, 'USE_INCOMING');
  assert.equal(upsertPrev.data.items.find((x) => x.nip === '198909092019011099').decision, 'INSERT');
  const upsertCom = callApi('importCommit', { importId: upsertPrev.data.importId }, { sessionToken: adminTok });
  assert.equal(upsertCom.success, true);
  assert.equal(upsertCom.data.inserted, 1);
  assert.equal(upsertCom.data.updated, 1);

  // 2-mode error logging: VALID_ONLY
  const errPrev1 = callApi('importPreview', {
    processType: 'PEGAWAI',
    importMode: 'INITIAL',
    sources: [{
      sourceId: 'E1',
      sourceRole: 'PEGAWAI_EXCEL',
      fileName: 'err.xlsx',
      sheetName: 'Sheet1',
      headers: ['NIP', 'NAMA'],
      rows: [
        { excelRowNumber: 2, values: { NIP: '199101012020011001', NAMA: 'Valid Satu' } },
        { excelRowNumber: 3, values: { NIP: '12345', NAMA: 'Invalid NIP' } }
      ]
    }],
    mappings: { E1: { NIP: 'nip', NAMA: 'nama' } }
  }, { sessionToken: adminTok });
  const comValid = callApi('importCommit', { importId: errPrev1.data.importId }, { sessionToken: adminTok });
  assert.equal(comValid.success, true);
  assert.equal(comValid.data.errorHandlingMode, 'VALID_ONLY');
  assert.match(ctx.dbFindById('IMPORT_LOG', errPrev1.data.importId, { useCache: false }).summary_notes, /ModeError=VALID_ONLY/);

  // 2-mode error logging: BYPASS_ERROR
  const errPrev2 = callApi('importPreview', {
    processType: 'PEGAWAI',
    importMode: 'INITIAL',
    sources: [{
      sourceId: 'E2',
      sourceRole: 'PEGAWAI_EXCEL',
      fileName: 'err2.xlsx',
      sheetName: 'Sheet1',
      headers: ['NIP', 'NAMA'],
      rows: [
        { excelRowNumber: 2, values: { NIP: '199202022021011002', NAMA: 'Valid Dua' } },
        { excelRowNumber: 3, values: { NIP: '99999', NAMA: 'Invalid Bypass' } }
      ]
    }],
    mappings: { E2: { NIP: 'nip', NAMA: 'nama' } }
  }, { sessionToken: adminTok });
  const comBypass = callApi('importCommit', { importId: errPrev2.data.importId, ignoreErrors: true }, { sessionToken: adminTok });
  assert.equal(comBypass.success, true);
  assert.equal(comBypass.data.errorHandlingMode, 'BYPASS_ERROR');
  assert.match(ctx.dbFindById('IMPORT_LOG', errPrev2.data.importId, { useCache: false }).summary_notes, /ModeError=BYPASS_ERROR/);

  // Check UI markup hooks for single Upsert flow + visible checkbox + 2-option radio group & warning banners
  const pageHtml = readRel('src/frontend/pages/Page_Import.html');
  assert.equal(pageHtml.includes('id="import-mode"'), false, 'Dropdown import-mode must be removed');
  assert.equal(pageHtml.includes('Mode 1'), false, 'Mode 1 text must be removed');
  assert.equal(pageHtml.includes('Mode 2'), false, 'Mode 2 text must be removed');
  assert.ok(pageHtml.includes('id="import-sync-existing-only"'));
  assert.ok(pageHtml.includes('Hanya perbarui data NIP yang sudah ada'));
  assert.ok(/id="import-sync-existing-wrap"[^>]*class="import-sync-box"/.test(pageHtml) && !/id="import-sync-existing-wrap"[^>]*\bhidden\b/.test(pageHtml), 'Checkbox wrap must be visible by default');
  assert.ok(pageHtml.includes('id="import-error-mode-valid-only"'));
  assert.ok(pageHtml.includes('id="import-error-mode-bypass"'));
  assert.ok(pageHtml.includes('id="import-bypass-warning-step3"'));
  assert.ok(pageHtml.includes('id="import-bypass-warning-step4"'));
});
