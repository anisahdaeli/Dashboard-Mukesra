'use strict';

/**
 * Fase 11 — Modul 11.4: Verification & Period Testing
 * - Aturan 4 `Status Berkas Tim` (`Diunggah`, `Dalam Proses`, `Belum Ada`, `Tidak Diterbitkan`) + auto-derive `is_checked`.
 * - Strategi Opsi 1 (pointer berkas tersimpan di background saat status diubah selain `Diunggah`, KPI membaca status aktual).
 * - Finalisasi, penguncian `FINAL`, `reopenRecord` wajib alasan (ADMIN/SUPER_ADMIN), `replaceDocument` soft-archive.
 * - Validasi file upload terlarang / > 10 MB (`FILE_TYPE_INVALID` / `FILE_SIZE_EXCEEDED`).
 * - Audit UI ikon pensil sel tim (`.verif-cell-edit-icon`) & tooltip tombol (`aria-label`, `data-tooltip`, `data-tooltip-align="right"`).
 * - `Periode Rekonsiliasi`: deteksi otomatis (`Bulanan`, `Triwulan`, `Semester`, `Tahunan`, `Rentang Kustom` lintas tahun, `Semua Periode`),
 *   `Edit Rentang`, `exactDataPeriod` anti double-counting (`TC-PRD-02`), `Tutup & Simpan Snapshot` (`PERIOD_CLOSED`),
 *   `Buka Kunci` wajib alasan >= 5 karakter + `AUDIT_LOG`, & isolasi *Carry Forward* (`TC-PRD-01`).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createFase11Harness, readRel } = require('./_Fase11_Harness');

function seedEmployeeAndPensiun(h, adminTok, nip, nama, tmt, periodId) {
  let peg = h.ctx.dbFindOne('MASTER_PEGAWAI', { nip }, { useCache: false });
  if (!peg) {
    const ins = h.ctx.dbInsertRowLocked('MASTER_PEGAWAI', {
      nip, nama, unit_kerja: 'Biro SDM Dummy', lksdm: '1', is_active: true, version: 1
    }, { entityType: h.ctx.DB_ENTITY_TYPES.PEGAWAI });
    peg = ins.record || ins;
  }
  const res = h.callApi('createPensiun', {
    nip, pegawai_id: peg.pegawai_id, nama, tmt_pensiun: tmt,
    jenis_pemberhentian: 'BUP', unit_kerja: 'Biro SDM Dummy', periodId
  }, { sessionToken: adminTok, periodId });
  assert.equal(res.success, true, res.message);
  return res.data.record.record_id;
}

test('11.4-VER-01: Opsi 1 preserves background document pointer across non-Diunggah transitions while KPI reflects actual status', () => {
  const h = createFase11Harness();
  const adminTok = h.loginAs('admin.data1').sessionToken;
  const bmnpTok = h.loginAs('bmnp.verif1').sessionToken;

  h.callApi('activateWorkPeriod', { scopeType: 'MONTH', year: 2027, month: 4 }, { sessionToken: adminTok });
  const recId = seedEmployeeAndPensiun(h, adminTok, '197004041995031004', 'Pegawai Opsi Satu', '2027-04-01', 'PRD-2027-04');

  // Cannot mark Diunggah without evidence (TC-VER-01)
  const invalidNoEv = h.callApi('submitVerification', {
    recordId: recId, processType: 'PENSIUN', teamCode: 'BMNP',
    verificationStatus: 'Diunggah'
  }, { sessionToken: bmnpTok });
  assert.equal(invalidNoEv.success, false);
  assert.equal(invalidNoEv.errors[0].code, 'INVALID_STATUS_COMBINATION');

  // Upload PDF and set Diunggah
  const up = h.callApi('uploadDocument', {
    recordId: recId, processType: 'PENSIUN', teamCode: 'BMNP',
    filename: 'bmn_pointer.pdf', mimeType: 'application/pdf', base64Content: h.makePdfBase64('PTR')
  }, { sessionToken: bmnpTok });
  assert.equal(up.success, true);
  const docId = up.data.document.document_id;
  const docUrl = up.data.document.document_url;

  const s1 = h.callApi('submitVerification', {
    recordId: recId, processType: 'PENSIUN', teamCode: 'BMNP',
    verificationStatus: 'Diunggah', fulfillmentMethod: 'UNGGAH', activeDocumentId: docId
  }, { sessionToken: bmnpTok });
  assert.equal(s1.success, true);
  assert.equal(s1.data.verification.is_checked, true);
  assert.equal(s1.data.verification.derived_status, 'TERVERIFIKASI');

  // Reject sending new fulfillmentMethod/documentUrl when status != Diunggah
  const badCombo = h.callApi('submitVerification', {
    recordId: recId, processType: 'PENSIUN', teamCode: 'BMNP',
    verificationStatus: 'Dalam Proses', fulfillmentMethod: 'LINK', documentUrl: 'https://brin.go.id/x'
  }, { sessionToken: bmnpTok });
  assert.equal(badCombo.success, false);
  assert.equal(badCombo.errors[0].code, 'INVALID_STATUS_COMBINATION');

  // Switch status to Dalam Proses, Belum Ada, Tidak Diterbitkan (Opsi 1)
  for (const [label, expectedCode, expectedBucket] of [
    ['Dalam Proses', 'DALAM_PROSES', 'dalamProses'],
    ['Belum Ada', 'BELUM_DIVERIFIKASI', 'belumAda'],
    ['Tidak Diterbitkan', 'TIDAK_BERLAKU', 'tidakDiterbitkan']
  ]) {
    const sw = h.callApi('submitVerification', {
      recordId: recId, processType: 'PENSIUN', teamCode: 'BMNP',
      verificationStatus: label,
      verificationNotes: 'Ubah status ke ' + label
    }, { sessionToken: bmnpTok });
    assert.equal(sw.success, true, `${label}: ${sw.message}`);
    assert.equal(sw.data.verification.derived_status, expectedCode);
    assert.equal(sw.data.verification.is_checked, false);
    // Background pointer MUST remain preserved in DB
    assert.equal(sw.data.verification.active_document_id, docId, `Pointer lost on ${label}`);
    assert.equal(sw.data.verification.document_url, docUrl, `URL lost on ${label}`);

    // KPI / getTeamProgress MUST read actual derived_status (NOT Diunggah!)
    const dash = h.callApi('getDashboardSummary', { periodId: 'PRD-2027-04', forceRefresh: true }, { sessionToken: adminTok });
    assert.equal(dash.data.byTeam.BMNP.diunggah, 0, `KPI must NOT count Diunggah when status is ${label}`);
    assert.equal(dash.data.byTeam.BMNP[expectedBucket], 1, `KPI bucket ${expectedBucket} must be 1 for ${label}`);
  }

  // Restore back to Diunggah seamlessly using preserved background pointer
  const restored = h.callApi('submitVerification', {
    recordId: recId, processType: 'PENSIUN', teamCode: 'BMNP',
    verificationStatus: 'Diunggah', fulfillmentMethod: 'UNGGAH', activeDocumentId: docId
  }, { sessionToken: bmnpTok });
  assert.equal(restored.success, true, restored.message);
  assert.equal(restored.data.verification.derived_status, 'TERVERIFIKASI');
  assert.equal(restored.data.verification.is_checked, true);
  assert.equal(restored.data.verification.active_document_id, docId);
});

test('11.4-VER-02: Finalization, post-FINAL lock, Reopen guards, Document validation & soft-archive', () => {
  const h = createFase11Harness();
  const adminTok = h.loginAs('admin.data1').sessionToken;
  const mukTok = h.loginAs('mukesra.koord').sessionToken;
  const bmnpTok = h.loginAs('bmnp.verif1').sessionToken;
  const inspTok = h.loginAs('inspektorat.verif1').sessionToken;
  const bpkTok = h.loginAs('bpk.verif1').sessionToken;
  const pusTok = h.loginAs('pusdatin.verif1').sessionToken;
  const bkpTok = h.loginAs('bkpuk.verif1').sessionToken;
  const gajiTok = h.loginAs('gaji.verif1').sessionToken;

  h.callApi('activateWorkPeriod', { scopeType: 'MONTH', year: 2027, month: 4 }, { sessionToken: adminTok });
  const recId = seedEmployeeAndPensiun(h, adminTok, '197005051995031005', 'Pegawai Final', '2027-04-01', 'PRD-2027-04');

  // Upload invalid type & > 10 MB rejected (TC-DOC-01)
  const badType = h.callApi('uploadDocument', {
    recordId: recId, processType: 'PENSIUN', teamCode: 'BMNP',
    filename: 'script.exe', mimeType: 'application/octet-stream', base64Content: h.makePdfBase64('BAD')
  }, { sessionToken: bmnpTok });
  assert.equal(badType.success, false);
  assert.equal(badType.errors[0].code, 'FILE_TYPE_INVALID');

  const bigSize = h.callApi('uploadDocument', {
    recordId: recId, processType: 'PENSIUN', teamCode: 'BMNP',
    filename: 'big.pdf', mimeType: 'application/pdf', base64Content: 'A'.repeat(Math.ceil((10 * 1024 * 1024 + 1024) * 4 / 3))
  }, { sessionToken: bmnpTok });
  assert.equal(bigSize.success, false);
  assert.equal(bigSize.errors[0].code, 'FILE_SIZE_EXCEEDED');

  // Incomplete finalize rejected (TC-VER-02)
  const finFail = h.callApi('finalizeRecord', { recordId: recId, processType: 'PENSIUN' }, { sessionToken: mukTok });
  assert.equal(finFail.success, false);

  // Replace document soft-archives previous version (TC-DOC-02)
  const up1 = h.callApi('uploadDocument', {
    recordId: recId, processType: 'PENSIUN', teamCode: 'BMNP',
    filename: 'v1.pdf', mimeType: 'application/pdf', base64Content: h.makePdfBase64('V1')
  }, { sessionToken: bmnpTok });
  assert.equal(up1.success, true);
  const up2 = h.callApi('replaceDocument', {
    recordId: recId, processType: 'PENSIUN', teamCode: 'BMNP',
    previousDocumentId: up1.data.document.document_id,
    filename: 'v2.pdf', mimeType: 'application/pdf', base64Content: h.makePdfBase64('V2')
  }, { sessionToken: bmnpTok });
  assert.equal(up2.success, true);
  assert.equal(up2.data.archivedDocumentId, up1.data.document.document_id);

  const hist = h.callApi('getDocumentHistory', { recordId: recId, teamCode: 'BMNP' }, { sessionToken: bmnpTok });
  const oldDoc = hist.data.items.find((d) => d.document_id === up1.data.document.document_id);
  const newDoc = hist.data.items.find((d) => d.document_id === up2.data.document.document_id);
  assert.equal(oldDoc.is_current, false);
  assert.equal(oldDoc.replaced_by_doc_id, newDoc.document_id);
  assert.equal(newDoc.is_current, true);

  // Complete all 6 teams
  h.callApi('submitVerification', { recordId: recId, processType: 'PENSIUN', teamCode: 'BMNP', verificationStatus: 'Diunggah', fulfillmentMethod: 'UNGGAH', activeDocumentId: newDoc.document_id }, { sessionToken: bmnpTok });
  for (const [tc, tok] of [['INSPEKTORAT', inspTok], ['BPK', bpkTok], ['PUSDATIN', pusTok], ['BKPUK', bkpTok], ['BAGIAN_GAJI', gajiTok]]) {
    const sub = h.callApi('submitVerification', { recordId: recId, processType: 'PENSIUN', teamCode: tc, verificationStatus: 'Tidak Diterbitkan', verificationNotes: 'N/A uji final' }, { sessionToken: tok });
    assert.equal(sub.success, true, `${tc}: ${sub.message}`);
  }

  // Finalize succeeds
  const finOk = h.callApi('finalizeRecord', { recordId: recId, processType: 'PENSIUN' }, { sessionToken: mukTok });
  assert.equal(finOk.success, true, finOk.message);
  assert.equal(finOk.data.record.record_status, 'FINAL');

  // Edit after FINAL rejected (TC-VER-03)
  const lockedEdit = h.callApi('submitVerification', {
    recordId: recId, processType: 'PENSIUN', teamCode: 'BMNP',
    verificationStatus: 'Dalam Proses', verificationNotes: 'Coba ubah pasca final'
  }, { sessionToken: bmnpTok });
  assert.equal(lockedEdit.success, false);
  assert.equal(lockedEdit.errors[0].code, 'RECORD_FINALIZED_LOCKED');

  // Reopen guards (TC-VER-04)
  assert.equal(h.callApi('reopenRecord', { recordId: recId, processType: 'PENSIUN', reason: 'Coba reopen mukesra' }, { sessionToken: mukTok }).errors[0].code, 'RBAC_FORBIDDEN');
  assert.equal(h.callApi('reopenRecord', { recordId: recId, processType: 'PENSIUN', reason: 'ab' }, { sessionToken: adminTok }).errors[0].code, 'VALIDATION_ERROR');
  const reopenOk = h.callApi('reopenRecord', { recordId: recId, processType: 'PENSIUN', reason: 'Koreksi resmi dokumen SKPP' }, { sessionToken: adminTok });
  assert.equal(reopenOk.success, true, reopenOk.message);
  assert.equal(reopenOk.data.record.record_status, 'REOPENED');
});

test('11.4-UI-03: Pencil icon on editable team cells and icon tooltip alignments are present & non-breaking', () => {
  const tableHtml = readRel('src/frontend/components/Component_Table.html');
  const verStyles = readRel('src/frontend/styles/Styles_Verification.html');
  const compStyles = readRel('src/frontend/styles/Styles_Components.html');
  const navbarHtml = readRel('src/frontend/components/Component_Navbar.html');
  const monHtml = readRel('src/frontend/pages/Page_Monitoring.html');

  assert.ok(tableHtml.includes('verif-cell-edit-icon'), 'Pencil icon class must be rendered inside team cells');
  assert.ok(verStyles.includes('.verif-cell-edit-icon'), 'Pencil icon style must exist');
  assert.ok(compStyles.includes('data-tooltip-align="right"'), 'Right-edge tooltip anti-clip rule must exist');
  assert.ok(navbarHtml.includes('data-tooltip-align="right"'), 'Navbar right-edge buttons must use right-aligned tooltips');
  assert.ok(monHtml.includes('data-tooltip-align="right"'), 'Monitoring refresh icon must use right-aligned tooltip');
  assert.ok(monHtml.includes('aria-label="Muat Ulang Data"'), 'Icon button must have aria-label');
});

test('11.4-PRD-04: Periode Rekonsiliasi full lifecycle (auto-detect, Edit Rentang, Cross-Year CUSTOM, anti double-count, Close/Snapshot/PERIOD_CLOSED, Reopen, Carry Forward isolation)', () => {
  const h = createFase11Harness();
  const adminTok = h.loginAs('admin.data1').sessionToken;
  const bmnpTok = h.loginAs('bmnp.verif1').sessionToken;

  // Activate multi-month windows so we can seed data in Nov 2026, Jan 2027, Feb 2027, Mar 2027
  h.callApi('activateWorkPeriod', { scopeType: 'CUSTOM', startYear: 2026, startMonth: 11, endYear: 2027, endMonth: 3 }, { sessionToken: adminTok });

  // Same NIP appears in Jan, Feb, Mar 2027 (TC-PRD-02 unique employee = 1)
  const sameNip = '197501012000031001';
  const recJan = seedEmployeeAndPensiun(h, adminTok, sameNip, 'Pegawai Lintas Bulan', '2027-01-01', 'PRD-2027-01');
  seedEmployeeAndPensiun(h, adminTok, sameNip, 'Pegawai Lintas Bulan', '2027-02-01', 'PRD-2027-02');
  seedEmployeeAndPensiun(h, adminTok, sameNip, 'Pegawai Lintas Bulan', '2027-03-01', 'PRD-2027-03');
  seedEmployeeAndPensiun(h, adminTok, '197611012000031002', 'Pegawai Nov 2026', '2026-11-01', 'PRD-2026-11');

  // Auto-detection covers MONTH, QUARTER, SEMESTER, YEAR, ALL
  const pList = h.callApi('getPeriodList', { forceRefresh: true }, { sessionToken: adminTok });
  assert.ok(pList.data.detectedOptions.months.length >= 4);
  assert.ok(pList.data.detectedOptions.quarters.length >= 2);
  assert.ok(pList.data.detectedOptions.semesters.length >= 2);
  assert.ok(pList.data.detectedOptions.years.length >= 2);
  assert.ok(pList.data.detectedOptions.allSummary);

  // Analytics Q1 2027: 3 rows, 1 unique employee (TC-PRD-02)
  const anaQ1 = h.callApi('getPeriodAnalytics', { rangeType: 'QUARTER', year: 2027, value: 'Q1', processType: 'PENSIUN' }, { sessionToken: adminTok });
  assert.equal(anaQ1.success, true, anaQ1.message);
  assert.equal(anaQ1.data.endPosition.totalRecords, 3, 'Must not double-count inside overlapping containers');
  assert.equal(anaQ1.data.uniqueEmployees.totalUniqueNip, 1, 'Unique employee across Jan-Mar must be 1');

  // Cross-year CUSTOM analytics (Nov 2026 – Feb 2027): 3 records (Nov26, Jan27, Feb27)
  const anaCustom = h.callApi('getPeriodAnalytics', {
    rangeType: 'CUSTOM',
    startPeriodId: 'PRD-2026-11',
    endPeriodId: 'PRD-2027-02',
    processType: 'PENSIUN'
  }, { sessionToken: adminTok });
  assert.equal(anaCustom.success, true, anaCustom.message);
  assert.equal(anaCustom.data.range.isMultiYear, true);
  assert.equal(anaCustom.data.endPosition.totalRecords, 3);

  // Activate & Edit Rentang: MONTH Jan 2027 -> expand to QUARTER Q1 2027
  const actJan = h.callApi('activateWorkPeriod', { scopeType: 'MONTH', year: 2027, month: 1 }, { sessionToken: adminTok });
  assert.equal(actJan.success, true);
  const editRes = h.callApi('updatePeriod', {
    periodId: 'PRD-2027-01',
    scopeType: 'QUARTER',
    year: 2027,
    quarter: 'Q1',
    notes: 'Diperluas ke Triwulan 1'
  }, { sessionToken: adminTok, expectedVersion: actJan.data.period.version });
  assert.equal(editRes.success, true, editRes.message);
  assert.equal(editRes.data.period.scopeType, 'QUARTER');

  // Close & Save Snapshot -> locks period (PERIOD_CLOSED)
  const closeRes = h.callApi('closePeriod', { periodId: 'PRD-2027-01', notes: 'Tutup resmi Q1' }, { sessionToken: adminTok });
  assert.equal(closeRes.success, true, closeRes.message);
  assert.equal(closeRes.data.period.periodStatus, 'DITUTUP');
  assert.ok(closeRes.data.snapshot && closeRes.data.snapshot.snapshot_id);

  // Backend rejects writes into closed period
  const closedEdit = h.callApi('submitVerification', {
    recordId: recJan, processType: 'PENSIUN', teamCode: 'BMNP',
    verificationStatus: 'Dalam Proses'
  }, { sessionToken: bmnpTok });
  assert.equal(closedEdit.success, false);
  assert.equal(closedEdit.errors[0].code, 'PERIOD_CLOSED');

  // Reopen period requires reason >= 5 chars + logs to AUDIT_LOG
  assert.equal(h.callApi('reopenPeriod', { periodId: 'PRD-2027-01', reason: 'no' }, { sessionToken: adminTok }).errors[0].code, 'VALIDATION_ERROR');
  const reopP = h.callApi('reopenPeriod', { periodId: 'PRD-2027-01', reason: 'Koreksi resmi pasca penutupan' }, { sessionToken: adminTok });
  assert.equal(reopP.success, true, reopP.message);
  assert.equal(reopP.data.period.periodStatus, 'DIBUKA_KEMBALI');

  // Audit log records period reopen
  const pLogs = h.callApi('getPeriodAuditLogs', { periodId: 'PRD-2027-01' }, { sessionToken: adminTok });
  assert.ok(pLogs.data.items.some((x) => x.actionType === 'REOPEN' || x.action_type === 'REOPEN'));

  // Carry Forward isolation (TC-PRD-01): Nov 2026 -> Dec 2026 (target period must be AKTIF)
  const ensureDec = h.callApi('activateWorkPeriod', { scopeType: 'MONTH', year: 2026, month: 12 }, { sessionToken: adminTok });
  assert.equal(ensureDec.success, true, ensureDec.message);
  const cf1 = h.callApi('executeCarryForward', {
    sourcePeriodId: 'PRD-2026-11',
    targetPeriodId: 'PRD-2026-12',
    processTypes: ['PENSIUN']
  }, { sessionToken: adminTok });
  assert.equal(cf1.success, true, cf1.message);
  assert.equal(cf1.data.copiedCount, 1);

  // Idempotent second run copies 0 duplicates
  const cf2 = h.callApi('executeCarryForward', {
    sourcePeriodId: 'PRD-2026-11',
    targetPeriodId: 'PRD-2026-12',
    processTypes: ['PENSIUN']
  }, { sessionToken: adminTok });
  assert.equal(cf2.success, true);
  assert.equal(cf2.data.copiedCount, 0);
  assert.equal(cf2.data.skippedExistingCount, 1);

  // Editing Dec 2026 record must NOT change Nov 2026 record
  h.callApi('activateWorkPeriod', { scopeType: 'MONTH', year: 2026, month: 12 }, { sessionToken: adminTok });
  const decRec = h.callApi('getPensiunList', { periodId: 'PRD-2026-12' }, { sessionToken: adminTok }).data.items[0];
  h.callApi('submitVerification', {
    recordId: decRec.record_id, processType: 'PENSIUN', teamCode: 'BMNP',
    verificationStatus: 'Dalam Proses', verificationNotes: 'Hanya berubah di Des 2026'
  }, { sessionToken: bmnpTok });

  const novRec = h.callApi('getPensiunList', { periodId: 'PRD-2026-11' }, { sessionToken: adminTok }).data.items[0];
  assert.equal(novRec.verifications.BMNP.derivedStatus, 'BELUM_DIVERIFIKASI', 'Source period must remain unchanged');
});
