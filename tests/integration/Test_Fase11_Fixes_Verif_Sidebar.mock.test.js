'use strict';

/**
 * Regression Suite — 3 Perbaikan:
 * 1. Verifikasi Dokumen (khusus Admin & Tim Mukesra) terhubung 100% ke data real Spreadsheet,
 *    bebas data dummy, mendukung aksi verifikasi/persetujuan & permintaan revisi (AUDIT_LOG + Notifikasi),
 *    patuh Opsi 1, LockService, invalidasi CacheService + data_version, & mount/restore DOM aman.
 * 2. Penghapusan menu Riwayat Import Log dari grup DATA & IMPORT (+ redirect route lama ke Import tab history;
 *    IMPORT_LOG & AUDIT_LOG backend tetap utuh).
 * 3. Penghapusan menu Referensi Status dari sidebar PENGATURAN (+ master STATUS_REFERENCE & enum status backend utuh).
 * 4. Regresi role Verifikator (Pusat Monitoring Kinerja) & Mode Publik (zero-PII).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createFase11Harness, readRel } = require('./_Fase11_Harness');

test('FIX-1A: Verifikasi Dokumen returns 100% real Spreadsheet rows (zero dummy rows; empty when none) and supports Admin & Tim Mukesra approve/revision + AUDIT_LOG + Notification', () => {
  const h = createFase11Harness();
  const adminTok = h.loginAs('admin.data1').sessionToken;
  const mukTok = h.loginAs('mukesra.koord').sessionToken;
  const bmnpTok = h.loginAs('bmnp.verif1').sessionToken;

  // Empty DB -> MUST return 0 items (zero dummy/mock fallback!)
  const emptyQ = h.callApi('getVerificationQueue', {}, { sessionToken: adminTok });
  assert.equal(emptyQ.success, true, emptyQ.message);
  assert.equal(emptyQ.data.items.length, 0);
  assert.equal(emptyQ.data.summary.total, 0);

  // Seed real period + employee + Pensiun record
  h.callApi('activateWorkPeriod', { scopeType: 'MONTH', year: 2027, month: 4 }, { sessionToken: adminTok });
  const pegIns = h.ctx.dbInsertRowLocked('MASTER_PEGAWAI', {
    nip: '197007071995031007', nama: 'Budi Aktual Real', unit_kerja: 'Biro SDM Aktual', lksdm: '1', is_active: true, version: 1
  }, { entityType: h.ctx.DB_ENTITY_TYPES.PEGAWAI });
  const peg = pegIns.record || pegIns;
  const cr = h.callApi('createPensiun', {
    nip: '197007071995031007', pegawai_id: peg.pegawai_id, nama: 'Budi Aktual Real',
    tmt_pensiun: '2027-04-01', jenis_pemberhentian: 'BUP', unit_kerja: 'Biro SDM Aktual', periodId: 'PRD-2027-04'
  }, { sessionToken: adminTok, periodId: 'PRD-2027-04' });
  assert.equal(cr.success, true, cr.message);
  const recId = cr.data.record.record_id;

  // BMNP uploads PDF & sets Diunggah
  const up = h.callApi('uploadDocument', {
    recordId: recId, processType: 'PENSIUN', teamCode: 'BMNP',
    filename: 'bmn_aktual.pdf', mimeType: 'application/pdf', base64Content: h.makePdfBase64('BMN')
  }, { sessionToken: bmnpTok });
  assert.equal(up.success, true);

  // Query as admin.data1 with forceRefresh -> 6 team rows for Budi Aktual Real, 0 dummy rows
  const qAdmin = h.callApi('getVerificationQueue', { periodId: 'PRD-2027-04', forceRefresh: true }, { sessionToken: adminTok });
  assert.equal(qAdmin.success, true, qAdmin.message);
  assert.equal(qAdmin.data.items.length, 6);
  assert.equal(qAdmin.data.items.every((it) => it.nama === 'Budi Aktual Real'), true);
  assert.equal(qAdmin.data.items.some((it) => /Dummy/i.test(it.nama)), false);
  const bmnpItem = qAdmin.data.items.find((it) => it.teamCode === 'BMNP');
  assert.ok(bmnpItem.aggregateStatus);
  assert.ok(bmnpItem.verificationProgress);
  assert.equal(bmnpItem.activeFilename, 'bmn_aktual.pdf');

  // Admin can verify/approve BMNP directly (bumps data_version + writes AUDIT_LOG + notifies BMNP)
  const verBefore = qAdmin.meta.dataVersion;
  const adminApprove = h.callApi('submitVerification', {
    recordId: recId, processType: 'PENSIUN', teamCode: 'BMNP',
    verificationStatus: 'Diunggah', fulfillmentMethod: 'UNGGAH',
    activeDocumentId: up.data.document.document_id,
    verificationNotes: 'Disetujui Admin Data'
  }, { sessionToken: adminTok });
  assert.equal(adminApprove.success, true, adminApprove.message);
  assert.notEqual(adminApprove.meta.dataVersion, verBefore, 'data_version must increment');

  // Admin can requestRevision (Perlu Perbaikan) — Opsi 1 preserves background doc pointer
  const adminRev = h.callApi('requestRevision', {
    recordId: recId, processType: 'PENSIUN', teamCode: 'BMNP',
    notes: 'Mohon scan halaman belakang BMN'
  }, { sessionToken: adminTok });
  assert.equal(adminRev.success, true, adminRev.message);
  assert.equal(adminRev.data.verification.derived_status, 'PERLU_PERBAIKAN');
  assert.equal(adminRev.data.verification.active_document_id, up.data.document.document_id, 'Opsi 1 pointer preserved');

  // Tim Mukesra can also verify/approve Inspektorat & requestRevision
  const mukApprove = h.callApi('submitVerification', {
    recordId: recId, processType: 'PENSIUN', teamCode: 'INSPEKTORAT',
    verificationStatus: 'Tidak Diterbitkan',
    verificationNotes: 'Diverifikasi tidak ada temuan'
  }, { sessionToken: mukTok });
  assert.equal(mukApprove.success, true, mukApprove.message);

  // Check Queue filter PERLU_PERBAIKAN
  const qRev = h.callApi('getVerificationQueue', { periodId: 'PRD-2027-04', derivedStatus: 'PERLU_PERBAIKAN', forceRefresh: true }, { sessionToken: mukTok });
  assert.equal(qRev.success, true);
  assert.equal(qRev.data.items.length, 1);
  assert.equal(qRev.data.items[0].teamCode, 'BMNP');

  // Check AUDIT_LOG & Notifications sent to BMNP verifier
  const aud = h.callApi('getAuditLogs', { search: recId, pageSize: 50 }, { sessionToken: adminTok });
  assert.equal(aud.data.items.some((a) => a.actionType === 'VERIFY_UPDATE'), true);
  assert.equal(aud.data.items.some((a) => a.actionType === 'REQUEST_REVISION'), true);

  const bmnpNotifs = h.callApi('getNotifications', { status: 'ALL' }, { sessionToken: bmnpTok });
  assert.equal(bmnpNotifs.data.items.some((n) => n.eventType === 'REVISION_REQUESTED' || n.eventType === 'VERIFICATION_UPDATED'), true);
});

test('FIX-1B: Verifikasi Dokumen frontend has zero dummy fallback, mount/restore DOM safety, Opsi 1 display, and Period Switcher wiring', () => {
  const pageHtml = readRel('src/frontend/pages/Page_Verification.html');
  const scriptHtml = readRel('src/frontend/scripts/Script_Verification.html');
  const appHtml = readRel('src/frontend/scripts/Script_App.html');

  assert.equal(/Pegawai Dummy|getSampleMasterDataset/i.test(pageHtml + scriptHtml), false);
  assert.ok(pageHtml.includes('value="PERLU_PERBAIKAN"'), 'Filter must include Perlu Perbaikan');
  assert.ok(pageHtml.includes('Status Berkas Tim') && pageHtml.includes('Status Verifikasi') && pageHtml.includes('Status Kunci'));
  assert.ok(scriptHtml.includes('restoreToHome_') && scriptHtml.includes('mountInto_'), 'Must restore DOM node before container clear');
  assert.ok(scriptHtml.includes('onPeriodChanged'), 'Must sync with Navbar Period Switcher');
  assert.ok(scriptHtml.includes('Belum ada data verifikasi dokumen'), 'Must render informative empty state');
  assert.ok(appHtml.includes('verification: true'), 'Period Switcher must show on verification page');
});

test('FIX-2 & FIX-3: Riwayat Import Log & Referensi Status removed from sidebar/router while IMPORT_LOG, STATUS_REFERENCE & enums remain intact', () => {
  const h = createFase11Harness();
  const sidebarSrc = readRel('src/frontend/components/Component_Sidebar.html');
  const routerSrc = readRel('src/frontend/scripts/Script_Router.html');
  const notifSrc = readRel('src/backend/notifications/Notification_Service.gs');

  // Sidebar omits import-log & settings-status
  assert.ok(sidebarSrc.includes("'import-log': true"));
  assert.ok(sidebarSrc.includes("'settings-status': true"));
  assert.equal(sidebarSrc.includes('Riwayat Import Log'), false);
  assert.equal(sidebarSrc.includes('Referensi Status'), false);

  // Router removes settings-status metadata and redirects legacy import-log cleanly to import history tab
  assert.equal(routerSrc.includes("'settings-status'"), false);
  assert.ok(routerSrc.includes("target === 'import-log'"));
  assert.ok(routerSrc.includes("navigate('import'"));
  assert.ok(routerSrc.includes("tab: 'history'"));

  // Notification deep-link points directly to import (history tab)
  assert.equal(notifSrc.includes("'import-log'"), false);

  // All 9 roles allowedMenus omit settings-status
  for (const role of h.ctx.getOrderedRbacRoleCodes()) {
    const menus = h.ctx.getAllowedMenusForRole(role);
    assert.equal(menus.some((m) => m.menuId === 'settings-status'), false, `${role} must not have settings-status`);
  }

  // Backend IMPORT_LOG, STATUS_REFERENCE, and status enums remain intact
  assert.ok(h.sheets.has('IMPORT_LOG'));
  assert.ok(h.sheets.has('STATUS_REFERENCE'));
  assert.ok(h.ctx.getDbSheetSchema('STATUS_REFERENCE'));
  assert.ok(h.ctx.APP_VERIFICATION_STATUS_LABELS.TERVERIFIKASI);
  assert.ok(h.ctx.APP_VERIFICATION_STATUS_LABELS.DALAM_PROSES);
  assert.ok(h.ctx.APP_VERIFICATION_STATUS_LABELS.BELUM_DIVERIFIKASI);
  assert.ok(h.ctx.APP_VERIFICATION_STATUS_LABELS.TIDAK_BERLAKU);

  // Import history API still works
  const adminTok = h.loginAs('admin.data1').sessionToken;
  const hist = h.callApi('getImportHistory', {}, { sessionToken: adminTok });
  assert.equal(hist.success, true);
});

test('FIX-4: Regression — Verifier remains routed to Pusat Monitoring Kinerja (blocked from getVerificationQueue) & Public mode stays zero-PII', () => {
  const h = createFase11Harness();
  const bmnpTok = h.loginAs('bmnp.verif1').sessionToken;

  const qDenied = h.callApi('getVerificationQueue', {}, { sessionToken: bmnpTok });
  assert.equal(qDenied.success, false);
  assert.equal(qDenied.errors[0].code, 'RBAC_FORBIDDEN');

  const monOk = h.callApi('getActivityMonitoring', {}, { sessionToken: bmnpTok });
  assert.equal(monOk.success, true);
  assert.equal(monOk.data.scope, 'OWN_TEAM');

  const qPub = h.callApi('getVerificationQueue', {}, { sessionToken: null });
  assert.equal(qPub.success, false);
  assert.equal(qPub.errors[0].code, 'AUTH_UNAUTHENTICATED');
});
