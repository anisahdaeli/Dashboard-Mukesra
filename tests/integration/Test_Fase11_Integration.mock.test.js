'use strict';

/**
 * Fase 11 — Modul 11.1: Integration Testing (End-to-End 49-File Backend Flow)
 * Alur penuh: Bootstrap 17 sheet + 20 akun dummy + 342 RBAC -> Import Pensiun (Apr/Sep/Nov 2027)
 * -> Deteksi Periode Otomatis -> Aktivasi Periode Kerja -> Verifikasi 6 Tim + Drive Privat
 * -> KPI 5 Kolom / Grafik / Drill-Down / List -> Export CSV UTF-8 BOM -> Popover Notifikasi & Audit Log.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createFase11Harness, ALL_BACKEND_FILES } = require('./_Fase11_Harness');

test('11.1-E2E-01: Full 49-file backend loads cleanly without global collision and bootstraps 17 sheets + 20 users + 342 permissions', () => {
  assert.equal(ALL_BACKEND_FILES.length, 49);
  const h = createFase11Harness();
  assert.equal(h.sheets.size, 17);
  const health = h.callApi('system.health');
  assert.equal(health.success, true);
  assert.equal(health.data.routerReady, true);
  assert.equal(health.data.registeredActionsCount >= 90, true, `Expected >= 90 routes, got ${health.data.registeredActionsCount}`);

  const dbReport = h.ctx.validateDatabaseSchema();
  assert.equal(dbReport.valid, true);
  assert.equal(dbReport.securityIssues.length, 0);
});

test('11.1-E2E-02: End-to-End Import -> Deteksi Periode -> Verifikasi 6 Tim + Drive Privat -> KPI/Grafik/Drill-Down -> Export CSV -> Notifikasi & Audit Log', () => {
  const h = createFase11Harness();
  const adminTok = h.loginAs('admin.data1').sessionToken;
  const mukesraTok = h.loginAs('mukesra.koord').sessionToken;
  const bmnpTok = h.loginAs('bmnp.verif1').sessionToken;
  const inspTok = h.loginAs('inspektorat.verif1').sessionToken;
  const bpkTok = h.loginAs('bpk.verif1').sessionToken;
  const pusdatinTok = h.loginAs('pusdatin.verif1').sessionToken;
  const bkpukTok = h.loginAs('bkpuk.verif1').sessionToken;
  const gajiTok = h.loginAs('gaji.verif1').sessionToken;

  // 1. Import dummy Pensiun dataset covering April, September, and November 2027
  const headers = ['NIP', 'NAMA', 'JENIS PEMBERHENTIAN', 'TMT PENSIUN', 'UNIT KERJA', 'LKSDM'];
  const initRes = h.callApi('importInitBatch', {
    processType: 'PENSIUN',
    sourcesMeta: [{
      sourceId: 'SRC-NOM',
      sourceRole: 'NOMINATIF_PENSIUN',
      sourceMode: 'PRIMARY',
      priorityOrder: 1,
      fileName: 'dummy_nominatif_2027.xlsx',
      sheetName: 'Pensiun',
      headerRow: 1,
      headers,
      totalDataRows: 3
    }],
    mappings: {
      'SRC-NOM': {
        NIP: 'nip',
        NAMA: 'nama',
        'JENIS PEMBERHENTIAN': 'jenis_pemberhentian',
        'TMT PENSIUN': 'tmt_pensiun',
        'UNIT KERJA': 'unit_kerja',
        LKSDM: 'lksdm'
      }
    }
  }, { sessionToken: adminTok });
  assert.equal(initRes.success, true, initRes.message);
  const importId = initRes.data.importId;

  const upRes = h.callApi('importUploadChunk', {
    importId,
    sourceId: 'SRC-NOM',
    chunkIndex: 0,
    rows: [
      { excelRowNumber: 2, values: { NIP: '197001011995031001', NAMA: 'Pegawai Dummy Apr', 'JENIS PEMBERHENTIAN': 'BUP', 'TMT PENSIUN': '2027-04-01', 'UNIT KERJA': 'Biro SDM', LKSDM: '1' } },
      { excelRowNumber: 3, values: { NIP: '197002021995031002', NAMA: 'Pegawai Dummy Sep', 'JENIS PEMBERHENTIAN': 'BUP', 'TMT PENSIUN': '2027-09-01', 'UNIT KERJA': 'Pusdatin', LKSDM: '2' } },
      { excelRowNumber: 4, values: { NIP: '197003031995031003', NAMA: 'Pegawai Dummy Nov', 'JENIS PEMBERHENTIAN': 'APS', 'TMT PENSIUN': '2027-11-01', 'UNIT KERJA': 'Biro Hukum', LKSDM: '1' } }
    ]
  }, { sessionToken: adminTok });
  assert.equal(upRes.success, true, upRes.message);

  const prevRes = h.callApi('importFinalizePreview', { importId }, { sessionToken: adminTok });
  assert.equal(prevRes.success, true, prevRes.message);
  assert.equal(prevRes.data.summary.newCount, 3);

  const commitRes = h.callApi('importCommit', { importId }, { sessionToken: adminTok });
  assert.equal(commitRes.success, true, commitRes.message);
  assert.equal(commitRes.data.inserted, 3);
  assert.equal(commitRes.data.createdVerificationRows, 18);

  // 2. Deteksi otomatis di Periode Rekonsiliasi (tanpa createPeriod manual)
  const pList = h.callApi('getPeriodList', { forceRefresh: true }, { sessionToken: adminTok });
  assert.equal(pList.success, true, pList.message);
  const detectedMonths = (pList.data.detectedOptions && pList.data.detectedOptions.months) || [];
  const monthIds = detectedMonths.map((m) => m.periodId);
  assert.ok(monthIds.includes('PRD-2027-04'), 'April 2027 must be auto-detected');
  assert.ok(monthIds.includes('PRD-2027-09'), 'September 2027 must be auto-detected');
  assert.ok(monthIds.includes('PRD-2027-11'), 'November 2027 must be auto-detected');

  const aprOpt = detectedMonths.find((m) => m.periodId === 'PRD-2027-04');
  assert.equal(aprOpt.label, 'April 2027');

  // 3. Aktifkan periode kerja April 2027 (1-klik auto-upsert)
  const actRes = h.callApi('activateWorkPeriod', {
    scopeType: 'MONTH',
    year: 2027,
    month: 4
  }, { sessionToken: adminTok });
  assert.equal(actRes.success, true, actRes.message);
  assert.equal(actRes.data.period.periodId, 'PRD-2027-04');
  assert.equal(actRes.data.period.periodStatus, 'AKTIF');

  // Cari record April 2027
  const listApr = h.callApi('getPensiunList', { periodId: 'PRD-2027-04', includeKpi: true }, { sessionToken: adminTok });
  assert.equal(listApr.success, true, listApr.message);
  assert.equal(listApr.data.items.length, 1);
  const recApr = listApr.data.items[0];
  const recId = recApr.record_id;
  assert.equal(recApr.nip, '197001011995031001');

  // 4. Verifikasi & upload dokumen lintas 6 tim
  // 4a. BMNP: upload PDF privat + status Diunggah
  const bmnpUp = h.callApi('uploadDocument', {
    recordId: recId,
    processType: 'PENSIUN',
    teamCode: 'BMNP',
    filename: 'bebas_bmn_dummy.pdf',
    mimeType: 'application/pdf',
    base64Content: h.makePdfBase64('BMNP')
  }, { sessionToken: bmnpTok });
  assert.equal(bmnpUp.success, true, bmnpUp.message);
  const bmnpSub = h.callApi('submitVerification', {
    recordId: recId,
    processType: 'PENSIUN',
    teamCode: 'BMNP',
    verificationStatus: 'Diunggah',
    fulfillmentMethod: 'UNGGAH',
    activeDocumentId: bmnpUp.data.document.document_id
  }, { sessionToken: bmnpTok });
  assert.equal(bmnpSub.success, true, bmnpSub.message);
  assert.equal(bmnpSub.data.verification.derived_status, 'TERVERIFIKASI');

  // Verify Drive path & PRIVATE sharing enforced
  assert.ok(h.driveLog.files.length >= 1);
  assert.equal(h.driveLog.files[0].folderPath, `ROOT/PENSIUN/BMNP/2027/${recApr.nip}`);
  const fileShare = h.driveLog.sharingCalls.find((s) => s.type === 'FILE' && s.id === bmnpUp.data.document.drive_file_id);
  assert.ok(fileShare, 'File sharing MUST be enforced');
  assert.equal(fileShare.access, 'PRIVATE');
  assert.equal(fileShare.perm, 'NONE');

  // 4b. INSPEKTORAT: LINK + Diunggah
  const inspLink = h.callApi('registerDocumentLink', {
    recordId: recId,
    processType: 'PENSIUN',
    teamCode: 'INSPEKTORAT',
    fulfillmentMethod: 'LINK',
    url: 'https://brin.go.id/dummy/temuan-ok'
  }, { sessionToken: inspTok });
  assert.equal(inspLink.success, true, inspLink.message);
  const inspSub = h.callApi('submitVerification', {
    recordId: recId,
    processType: 'PENSIUN',
    teamCode: 'INSPEKTORAT',
    verificationStatus: 'Diunggah',
    fulfillmentMethod: 'LINK',
    activeDocumentId: inspLink.data.document.document_id
  }, { sessionToken: inspTok });
  assert.equal(inspSub.success, true, inspSub.message);

  // 4c. BPK: SIMPEG + Diunggah
  const bpkLink = h.callApi('registerDocumentLink', {
    recordId: recId,
    processType: 'PENSIUN',
    teamCode: 'BPK',
    fulfillmentMethod: 'SIMPEG',
    simpegReference: 'SIMPEG-BPK-OK-01'
  }, { sessionToken: bpkTok });
  assert.equal(bpkLink.success, true, bpkLink.message);
  const bpkSub = h.callApi('submitVerification', {
    recordId: recId,
    processType: 'PENSIUN',
    teamCode: 'BPK',
    verificationStatus: 'Diunggah',
    fulfillmentMethod: 'SIMPEG',
    simpegConfirmed: true,
    activeDocumentId: bpkLink.data.document.document_id
  }, { sessionToken: bpkTok });
  assert.equal(bpkSub.success, true, bpkSub.message);

  // 4d. PUSDATIN: Tidak Diterbitkan
  const pusSub = h.callApi('submitVerification', {
    recordId: recId,
    processType: 'PENSIUN',
    teamCode: 'PUSDATIN',
    verificationStatus: 'Tidak Diterbitkan',
    verificationNotes: 'Tidak ada laptop sewa'
  }, { sessionToken: pusdatinTok });
  assert.equal(pusSub.success, true, pusSub.message);
  assert.equal(pusSub.data.verification.derived_status, 'TIDAK_BERLAKU');

  // 4e. BKPUK: Dalam Proses
  const bkpSub = h.callApi('submitVerification', {
    recordId: recId,
    processType: 'PENSIUN',
    teamCode: 'BKPUK',
    verificationStatus: 'Dalam Proses'
  }, { sessionToken: bkpukTok });
  assert.equal(bkpSub.success, true, bkpSub.message);

  // 4f. BAGIAN_GAJI: requestRevision -> resubmitVerification -> upload -> Diunggah
  const gajiRev = h.callApi('requestRevision', {
    recordId: recId,
    processType: 'PENSIUN',
    teamCode: 'BAGIAN_GAJI',
    notes: 'Mohon perbaiki lampiran SKPP'
  }, { sessionToken: mukesraTok });
  assert.equal(gajiRev.success, true, gajiRev.message);
  const gajiResub = h.callApi('resubmitVerification', {
    recordId: recId,
    processType: 'PENSIUN',
    teamCode: 'BAGIAN_GAJI',
    verificationNotes: 'SKPP revisi sedang diunggah'
  }, { sessionToken: gajiTok });
  assert.equal(gajiResub.success, true, gajiResub.message);
  const gajiUp = h.callApi('uploadDocument', {
    recordId: recId,
    processType: 'PENSIUN',
    teamCode: 'BAGIAN_GAJI',
    filename: 'skpp_revisi.pdf',
    mimeType: 'application/pdf',
    base64Content: h.makePdfBase64('GAJI')
  }, { sessionToken: gajiTok });
  assert.equal(gajiUp.success, true, gajiUp.message);
  const gajiSub = h.callApi('submitVerification', {
    recordId: recId,
    processType: 'PENSIUN',
    teamCode: 'BAGIAN_GAJI',
    verificationStatus: 'Diunggah',
    fulfillmentMethod: 'UNGGAH',
    activeDocumentId: gajiUp.data.document.document_id
  }, { sessionToken: gajiTok });
  assert.equal(gajiSub.success, true, gajiSub.message);

  // 5. KPI 5 kolom, Grafik 6 Tim, Drill-Down, & Single Source of Truth
  const dashRes = h.callApi('getDashboardSummary', { periodId: 'PRD-2027-04' }, { sessionToken: adminTok });
  assert.equal(dashRes.success, true, dashRes.message);
  assert.equal(dashRes.data.unitLabel, 'baris pegawai/layanan');
  assert.equal(dashRes.data.kpi.totalAll, 1);
  assert.equal(dashRes.data.kpi.totalPensiun, 1);
  assert.equal(dashRes.data.byTeam.BMNP.diunggah, 1);
  assert.equal(dashRes.data.byTeam.INSPEKTORAT.diunggah, 1);
  assert.equal(dashRes.data.byTeam.BPK.diunggah, 1);
  assert.equal(dashRes.data.byTeam.PUSDATIN.tidakDiterbitkan, 1);
  assert.equal(dashRes.data.byTeam.BKPUK.dalamProses, 1);
  assert.equal(dashRes.data.byTeam.BAGIAN_GAJI.diunggah, 1);

  const teamProg = h.callApi('getTeamProgress', { periodId: 'PRD-2027-04' }, { sessionToken: adminTok });
  assert.equal(teamProg.success, true);
  assert.equal(teamProg.data.byTeam.BKPUK.dalamProses, 1);
  assert.equal(teamProg.data.teamRanking.length, 6);

  const trendRes = h.callApi('getTrendAnalytics', { periodId: 'PRD-ALL' }, { sessionToken: adminTok });
  assert.equal(trendRes.success, true);
  assert.equal(trendRes.data.byProcess.PENSIUN.total, 3);

  // Drill-down via getPensiunList matches BKPUK Dalam Proses = 1
  const ddRes = h.callApi('getPensiunList', {
    periodId: 'PRD-2027-04',
    filters: { team_status: 'DALAM_PROSES', team_scope: 'SELECTED', team_codes: ['BKPUK'] }
  }, { sessionToken: adminTok });
  assert.equal(ddRes.success, true);
  assert.equal(ddRes.data.items.length, 1);

  // 6. Export CSV UTF-8 BOM & Plain Text NIP
  const expRes = h.callApi('exportFilteredData', {
    periodId: 'PRD-2027-04',
    processType: 'PENSIUN',
    format: 'CSV',
    exportScope: 'NOMINATIVE'
  }, { sessionToken: adminTok });
  assert.equal(expRes.success, true, expRes.message);
  assert.ok(expRes.data.content.startsWith('\uFEFF'), 'CSV must start with UTF-8 BOM');
  assert.ok(expRes.data.content.includes('="197001011995031001"'), 'NIP must be Plain Text Excel-safe');

  // 7. Notifikasi Popover Navbar (TIM_MUKESRA & BMNP) + Mark Read/All
  const notifMuk = h.callApi('getNotifications', { status: 'ALL' }, { sessionToken: mukesraTok });
  assert.equal(notifMuk.success, true, notifMuk.message);
  assert.ok(notifMuk.data.items.length >= 1, 'TIM_MUKESRA must receive notifications');
  assert.ok(notifMuk.data.unreadCount >= 1);

  const unreadBefore = h.callApi('getNotificationUnreadCount', {}, { sessionToken: mukesraTok });
  assert.equal(unreadBefore.success, true);
  assert.equal(unreadBefore.data.unreadCount, notifMuk.data.unreadCount);

  const firstNotifId = notifMuk.data.items[0].notificationId;
  const markOne = h.callApi('markNotificationRead', { notificationId: firstNotifId }, { sessionToken: mukesraTok });
  assert.equal(markOne.success, true);
  assert.equal(markOne.data.unreadCount, unreadBefore.data.unreadCount - 1);

  const markAll = h.callApi('markAllNotificationsRead', {}, { sessionToken: mukesraTok });
  assert.equal(markAll.success, true);
  assert.equal(markAll.data.unreadCount, 0);

  // 8. AUDIT_LOG records full E2E chain including EXPORT
  const audRes = h.callApi('getAuditLogs', { pageSize: 100 }, { sessionToken: adminTok });
  assert.equal(audRes.success, true, audRes.message);
  const actionTypes = new Set(audRes.data.items.map((x) => x.actionType));
  assert.ok(actionTypes.has('EXPORT'), 'AUDIT_LOG must record EXPORT');
  assert.ok(actionTypes.has('UPLOAD_DOCUMENT'), 'AUDIT_LOG must record UPLOAD_DOCUMENT');
  assert.ok(actionTypes.has('REQUEST_REVISION'), 'AUDIT_LOG must record REQUEST_REVISION');

  const exportLog = audRes.data.items.find((x) => x.actionType === 'EXPORT');
  const audDetail = h.callApi('getAuditLogDetail', { auditId: exportLog.auditId }, { sessionToken: adminTok });
  assert.equal(audDetail.success, true);
  assert.equal(audDetail.data.appendOnly, true);

  // 9. Verify Pusat Monitoring Kinerja works for verifier without redundant errors
  const monRes = h.callApi('getActivityMonitoring', { periodId: 'PRD-2027-04' }, { sessionToken: bmnpTok });
  assert.equal(monRes.success, true);
  assert.equal(monRes.data.scope, 'OWN_TEAM');
  const perfLogs = h.callApi('getTeamPerformanceLogs', { periodId: 'PRD-2027-04' }, { sessionToken: bmnpTok });
  assert.equal(perfLogs.success, true);
  assert.equal(perfLogs.data.scope, 'OWN_TEAM');
  assert.ok(perfLogs.data.items.length >= 1);
  assert.ok(perfLogs.data.items.every((row) => row.teamCode === 'BMNP'));
});
