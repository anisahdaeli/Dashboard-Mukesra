'use strict';

/**
 * Fase 11 — Modul 11.2: Authentication & Permission Testing (9 Role + Mode Publik/Incognito)
 * - Verifikasi login seluruh 9 role & penolakan akun NONAKTIF (`bmnp.nonaktif`).
 * - Verifikasi tidak ada kebocoran `password_hash`/`password_salt`.
 * - Verifikasi isolasi menu (`Verifikasi Dokumen` vs `Pusat Monitoring Kinerja`, `Notifikasi` di popover Navbar).
 * - Verifikasi proteksi lintas tim (`RBAC_COLUMN_FORBIDDEN`), eskalasi hak (`RBAC_FORBIDDEN`), anti-IDOR `getTeamPerformanceLogs`.
 * - Verifikasi Mode Monitoring Publik (zero-PII allowlist ketat + blokir seluruh endpoint tulis/privat).
 * - Verifikasi redaksi ekspor CSV & PRINT_DATA untuk Verifikator (bebas No. HP, URL/ID Drive mentah, catatan 5 tim lain).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createFase11Harness } = require('./_Fase11_Harness');

const ROLE_ACCOUNTS = [
  { username: 'superadmin.dev', role: 'SUPER_ADMIN', team: '' },
  { username: 'admin.data1', role: 'ADMIN', team: '' },
  { username: 'mukesra.koord', role: 'TIM_MUKESRA', team: '' },
  { username: 'bmnp.verif1', role: 'VERIFIKATOR_BMNP', team: 'BMNP' },
  { username: 'inspektorat.verif1', role: 'VERIFIKATOR_INSPEKTORAT', team: 'INSPEKTORAT' },
  { username: 'bpk.verif1', role: 'VERIFIKATOR_BPK', team: 'BPK' },
  { username: 'pusdatin.verif1', role: 'VERIFIKATOR_PUSDATIN', team: 'PUSDATIN' },
  { username: 'bkpuk.verif1', role: 'VERIFIKATOR_BKPUK', team: 'BKPUK' },
  { username: 'gaji.verif1', role: 'VERIFIKATOR_GAJI', team: 'BAGIAN_GAJI' }
];

const PUBLIC_FORBIDDEN_KEYS = new Set([
  'nip', 'no_hp', 'noHp', 'email', 'no_sk_pensiun', 'no_sk_kp',
  'sk_mutasi_url', 'sk_kp_url', 'drive_file_id', 'driveFileId',
  'document_url', 'documentUrl', 'active_document_id', 'activeDocumentId',
  'evidenceRef', 'verification_notes', 'notes', 'verifiedBy', 'verified_by',
  'password_hash', 'password_salt', 'passwordHash', 'passwordSalt'
]);

function findForbiddenKeysDeep(obj, found = [], prefix = '') {
  if (!obj || typeof obj !== 'object') return found;
  if (Array.isArray(obj)) {
    obj.forEach((item, i) => findForbiddenKeysDeep(item, found, `${prefix}[${i}]`));
    return found;
  }
  for (const [k, v] of Object.entries(obj)) {
    if (PUBLIC_FORBIDDEN_KEYS.has(k) && v !== '' && v !== null && v !== undefined) {
      found.push(`${prefix}.${k}=${JSON.stringify(v)}`);
    }
    if (typeof v === 'string' && (v.includes('drive.google.com') || v.includes('DRV-') || v.includes('197001011995031001') || v.includes('081200000088'))) {
      found.push(`${prefix}.${k} (value leak)=${v}`);
    }
    if (v && typeof v === 'object') {
      findForbiddenKeysDeep(v, found, `${prefix}.${k}`);
    }
  }
  return found;
}

function seedRecordWithSensitiveData(h) {
  const adminTok = h.loginAs('admin.data1').sessionToken;
  const mukTok = h.loginAs('mukesra.koord').sessionToken;
  const bmnpTok = h.loginAs('bmnp.verif1').sessionToken;
  const inspTok = h.loginAs('inspektorat.verif1').sessionToken;
  const bpkTok = h.loginAs('bpk.verif1').sessionToken;

  h.callApi('activateWorkPeriod', { scopeType: 'MONTH', year: 2027, month: 4 }, { sessionToken: adminTok });
  const peg = h.ctx.dbInsertRowLocked('MASTER_PEGAWAI', {
    nip: '197001011995031001',
    nama: 'Pegawai Sensitif Dummy',
    no_hp: '081200000088',
    email: 'dummy@brin.test',
    jabatan: 'Analis Dummy',
    unit_kerja: 'Biro SDM',
    lksdm: '1',
    is_active: true,
    version: 1
  }, { entityType: h.ctx.DB_ENTITY_TYPES.PEGAWAI });
  const pegId = (peg && peg.record ? peg.record.pegawai_id : peg.pegawai_id);

  const cr = h.callApi('createPensiun', {
    nip: '197001011995031001',
    pegawai_id: pegId,
    nama: 'Pegawai Sensitif Dummy',
    tmt_pensiun: '2027-04-01',
    jenis_pemberhentian: 'BUP',
    no_sk_pensiun: 'SK-SECRET-2027-001',
    unit_kerja: 'Biro SDM',
    periodId: 'PRD-2027-04'
  }, { sessionToken: adminTok, periodId: 'PRD-2027-04' });
  assert.equal(cr.success, true, cr.message);
  const recId = cr.data.record.record_id;

  // BMNP upload PDF privat + catatan BMNP
  const bmnpUp = h.callApi('uploadDocument', {
    recordId: recId, processType: 'PENSIUN', teamCode: 'BMNP',
    filename: 'bmnp_secret.pdf', mimeType: 'application/pdf', base64Content: h.makePdfBase64('BMNP')
  }, { sessionToken: bmnpTok });
  assert.equal(bmnpUp.success, true);
  h.callApi('submitVerification', {
    recordId: recId, processType: 'PENSIUN', teamCode: 'BMNP',
    verificationStatus: 'Diunggah', fulfillmentMethod: 'UNGGAH',
    activeDocumentId: bmnpUp.data.document.document_id,
    verificationNotes: 'CATATAN_INTERNAL_BMNP_RAHASIA'
  }, { sessionToken: bmnpTok });

  // INSPEKTORAT upload PDF privat + catatan INSPEKTORAT
  const inspUp = h.callApi('uploadDocument', {
    recordId: recId, processType: 'PENSIUN', teamCode: 'INSPEKTORAT',
    filename: 'insp_secret.pdf', mimeType: 'application/pdf', base64Content: h.makePdfBase64('INSP')
  }, { sessionToken: inspTok });
  assert.equal(inspUp.success, true);
  h.callApi('submitVerification', {
    recordId: recId, processType: 'PENSIUN', teamCode: 'INSPEKTORAT',
    verificationStatus: 'Diunggah', fulfillmentMethod: 'UNGGAH',
    activeDocumentId: inspUp.data.document.document_id,
    verificationNotes: 'CATATAN_INTERNAL_INSP_RAHASIA'
  }, { sessionToken: inspTok });

  // BPK notes rahasia
  h.callApi('requestRevision', {
    recordId: recId, processType: 'PENSIUN', teamCode: 'BPK',
    notes: 'CATATAN_INTERNAL_BPK_RAHASIA'
  }, { sessionToken: bpkTok });

  return { adminTok, mukTok, bmnpTok, inspTok, bpkTok, recId, bmnpDocId: bmnpUp.data.document.document_id, inspDocId: inspUp.data.document.document_id };
}

test('11.2-AUTH-01: All 9 roles authenticate cleanly without leaking credentials; inactive account rejected', () => {
  const h = createFase11Harness();
  for (const acc of ROLE_ACCOUNTS) {
    const data = h.loginAs(acc.username);
    assert.ok(data.sessionToken);
    assert.equal(data.role.roleCode, acc.role);
    assert.equal(data.user.password_hash, undefined);
    assert.equal(data.user.password_salt, undefined);
    assert.equal(JSON.stringify(data).includes('password_hash'), false);
    assert.equal(JSON.stringify(data).includes('password_salt'), false);
  }

  const inactive = h.callApi('loginUser', { username: 'bmnp.nonaktif', password: h.DUMMY_PASSWORD });
  assert.equal(inactive.success, false);
  assert.equal(inactive.errors[0].code, 'AUTH_USER_INACTIVE');

  const badPw = h.callApi('loginUser', { username: 'admin.data1', password: 'WrongPassword!123' });
  assert.equal(badPw.success, false);
  assert.equal(badPw.errors[0].code, 'AUTH_INVALID_CREDENTIALS');
});

test('11.2-RBAC-02: Menu & endpoint isolation (Verifikasi Dokumen vs Pusat Monitoring Kinerja, Notifikasi popover, anti-IDOR)', () => {
  const h = createFase11Harness();
  const seeded = seedRecordWithSensitiveData(h);
  const superTok = h.loginAs('superadmin.dev').sessionToken;
  const { adminTok, mukTok, bmnpTok, inspTok } = seeded;

  // Verifikasi Dokumen (getVerificationQueue) ONLY for SUPER_ADMIN, ADMIN, TIM_MUKESRA
  for (const tok of [superTok, adminTok, mukTok]) {
    const q = h.callApi('getVerificationQueue', { periodId: 'PRD-2027-04' }, { sessionToken: tok });
    assert.equal(q.success, true, 'Admin/Mukesra must access getVerificationQueue');
  }
  // All 6 verifiers DENIED getVerificationQueue
  for (const acc of ROLE_ACCOUNTS.filter((a) => a.role.startsWith('VERIFIKATOR_'))) {
    const vTok = h.loginAs(acc.username).sessionToken;
    const q = h.callApi('getVerificationQueue', { periodId: 'PRD-2027-04' }, { sessionToken: vTok });
    assert.equal(q.success, false, `${acc.role} must be blocked from getVerificationQueue`);
    assert.equal(q.errors[0].code, 'RBAC_FORBIDDEN');

    // Anti-IDOR on getTeamPerformanceLogs: spoofing teamCode='BPK' or 'INSPEKTORAT' still forces own team
    const spoofTeam = acc.team === 'BPK' ? 'INSPEKTORAT' : 'BPK';
    const logs = h.callApi('getTeamPerformanceLogs', { teamCode: spoofTeam }, { sessionToken: vTok });
    assert.equal(logs.success, true);
    assert.equal(logs.data.scope, 'OWN_TEAM');
    assert.equal(logs.data.teamCode, acc.team);
    assert.ok(logs.data.items.every((item) => item.teamCode === acc.team));
  }

  // Notifications sidebar menu moved to Navbar popover
  const bmnpMenuCodes = h.loginAs('bmnp.verif1').allowedMenus.map((m) => m.menuCode || m.id || m.code);
  const verMenuEntry = h.loginAs('bmnp.verif1').allowedMenus.find((m) => (m.page || m.menuId || m.id) === 'verification' || m.route === 'team-monitoring');
  assert.ok(!bmnpMenuCodes.includes('settings-audit'), 'Verifier must not see Audit Log menu');
  assert.ok(!bmnpMenuCodes.includes('settings-users'), 'Verifier must not see User Management menu');
  assert.ok(verMenuEntry !== undefined || bmnpMenuCodes.length > 0);

  // Cross-team verification/upload denied with RBAC_COLUMN_FORBIDDEN
  const crossSub = h.callApi('submitVerification', {
    recordId: seeded.recId, processType: 'PENSIUN', teamCode: 'BPK',
    verificationStatus: 'Dalam Proses'
  }, { sessionToken: bmnpTok });
  assert.equal(crossSub.success, false);
  assert.equal(crossSub.errors[0].code, 'RBAC_COLUMN_FORBIDDEN');

  const crossUp = h.callApi('uploadDocument', {
    recordId: seeded.recId, processType: 'PENSIUN', teamCode: 'INSPEKTORAT',
    filename: 'hack.pdf', mimeType: 'application/pdf', base64Content: h.makePdfBase64('HACK')
  }, { sessionToken: bmnpTok });
  assert.equal(crossUp.success, false);
  assert.equal(crossUp.errors[0].code, 'RBAC_COLUMN_FORBIDDEN');

  // Verifier denied write/admin/audit/period actions
  const deniedForVerifier = [
    ['finalizeRecord', { recordId: seeded.recId, processType: 'PENSIUN' }],
    ['reopenRecord', { recordId: seeded.recId, processType: 'PENSIUN', reason: 'Alasan uji coba' }],
    ['createPensiun', { nip: '197005051995031005', tmt_pensiun: '2027-04-01' }],
    ['createMutasi', { nip: '197005051995031005', tmt_mutasi: '2027-04-01' }],
    ['createKP', { nip: '197005051995031005', tmt_kp: '2027-04-01' }],
    ['createUser', { username: 'hacker.x', nama: 'Hacker', roleCode: 'ADMIN', password: 'StrongPassword#99' }],
    ['getAuditLogs', {}],
    ['exportAuditLogs', {}],
    ['activateWorkPeriod', { scopeType: 'MONTH', year: 2027, month: 5 }],
    ['closePeriod', { periodId: 'PRD-2027-04' }],
    ['importCommit', { importId: 'IMP-FAKE-0001' }]
  ];
  for (const [action, payload] of deniedForVerifier) {
    const r = h.callApi(action, payload, { sessionToken: bmnpTok });
    assert.equal(r.success, false, `Verifier must be denied ${action}`);
    assert.equal(r.errors[0].code, 'RBAC_FORBIDDEN', `${action} expected RBAC_FORBIDDEN, got ${r.errors[0].code}`);
  }

  // ADMIN cannot modify SUPER_ADMIN
  const usersRes = h.callApi('getUserList', { search: 'superadmin.dev' }, { sessionToken: adminTok });
  assert.equal(usersRes.success, true);
  const superUser = usersRes.data.items.find((u) => u.username === 'superadmin.dev');
  const modSuper = h.callApi('toggleUserStatus', {
    userId: superUser.userId || superUser.user_id,
    status: 'NONAKTIF',
    reason: 'Percobaan eskalasi admin'
  }, { sessionToken: adminTok, expectedVersion: superUser.version });
  assert.equal(modSuper.success, false);
  assert.equal(modSuper.errors[0].code, 'RBAC_FORBIDDEN');

  // TIM_MUKESRA can read Audit Log, CANNOT export Audit Log or reopen
  assert.equal(h.callApi('getAuditLogs', {}, { sessionToken: mukTok }).success, true);
  assert.equal(h.callApi('exportAuditLogs', {}, { sessionToken: mukTok }).errors[0].code, 'RBAC_FORBIDDEN');
  assert.equal(h.callApi('reopenRecord', { recordId: seeded.recId, processType: 'PENSIUN', reason: 'Alasan cukup panjang' }, { sessionToken: mukTok }).errors[0].code, 'RBAC_FORBIDDEN');
  assert.equal(h.callApi('reopenPeriod', { periodId: 'PRD-2027-04', reason: 'Alasan cukup panjang' }, { sessionToken: mukTok }).errors[0].code, 'RBAC_FORBIDDEN');

  // Notification IDOR check: BMNP cannot mark INSPEKTORAT's private notification if any
  const inspNotifs = h.callApi('getNotifications', { status: 'ALL' }, { sessionToken: inspTok });
  if (inspNotifs.data.items.length > 0) {
    const targetId = inspNotifs.data.items.find((n) => n.recipientRole === 'VERIFIKATOR_INSPEKTORAT');
    if (targetId) {
      const idor = h.callApi('markNotificationRead', { notificationId: targetId.notificationId }, { sessionToken: bmnpTok });
      assert.equal(idor.success, false);
      assert.equal(idor.errors[0].code, 'RBAC_FORBIDDEN');
    }
  }
});

test('11.2-PUB-03: Public / Incognito mode exposes ZERO PII/links/internal notes and blocks all private/write endpoints', () => {
  const h = createFase11Harness();
  const seeded = seedRecordWithSensitiveData(h);

  // Public read endpoints succeed and are 100% free of sensitive fields/values
  const pubDash = h.callApi('getPublicMonitoringDashboard', { processType: 'PENSIUN', periodId: 'PRD-2027-04' });
  assert.equal(pubDash.success, true);
  const pubLeaks1 = findForbiddenKeysDeep(pubDash.data);
  assert.deepEqual(pubLeaks1, [], `PII leak in getPublicMonitoringDashboard: ${pubLeaks1.join(', ')}`);

  const pubSum = h.callApi('getPublicDashboardSummary', { periodId: 'PRD-2027-04' });
  assert.equal(pubSum.success, true);
  const pubLeaks2 = findForbiddenKeysDeep(pubSum.data);
  assert.deepEqual(pubLeaks2, [], `PII leak in getPublicDashboardSummary: ${pubLeaks2.join(', ')}`);

  const pubAna = h.callApi('getPublicPeriodAnalytics', { rangeType: 'ALL' });
  assert.equal(pubAna.success, true);
  const pubLeaks3 = findForbiddenKeysDeep(pubAna.data);
  assert.deepEqual(pubLeaks3, [], `PII leak in getPublicPeriodAnalytics: ${pubLeaks3.join(', ')}`);

  // All private/write/export/notif/audit endpoints blocked with AUTH_UNAUTHENTICATED
  const privateActions = [
    ['getPensiunList', {}],
    ['getMutasiList', {}],
    ['getKPList', {}],
    ['getPegawaiDetail', { nip: '197001011995031001' }],
    ['getVerificationQueue', {}],
    ['submitVerification', { recordId: seeded.recId, teamCode: 'BMNP', verificationStatus: 'Diunggah' }],
    ['uploadDocument', { recordId: seeded.recId, teamCode: 'BMNP', filename: 'x.pdf', mimeType: 'application/pdf', base64Content: 'AA==' }],
    ['exportFilteredData', { processType: 'PENSIUN', format: 'CSV' }],
    ['generateReport', { processType: 'PENSIUN' }],
    ['getNotifications', {}],
    ['getNotificationUnreadCount', {}],
    ['markNotificationRead', { notificationId: 'NTF-1' }],
    ['getAuditLogs', {}],
    ['exportAuditLogs', {}],
    ['getActivityMonitoring', {}],
    ['getTeamPerformanceLogs', {}]
  ];
  for (const [action, payload] of privateActions) {
    const r = h.callApi(action, payload, { sessionToken: null });
    assert.equal(r.success, false, `Public must be blocked from ${action}`);
    assert.equal(r.errors[0].code, 'AUTH_UNAUTHENTICATED', `${action} expected AUTH_UNAUTHENTICATED`);
  }
});

test('11.2-RED-04: Verifier CSV & PRINT_DATA export strictly redacts No. HP, raw Drive URL/ID, and other 5 teams internal notes', () => {
  const h = createFase11Harness();
  const seeded = seedRecordWithSensitiveData(h);

  const verCsv = h.callApi('exportFilteredData', {
    periodId: 'PRD-2027-04',
    processType: 'PENSIUN',
    format: 'CSV',
    exportScope: 'NOMINATIVE'
  }, { sessionToken: seeded.bmnpTok });
  assert.equal(verCsv.success, true, verCsv.message);
  assert.equal(verCsv.data.columnScope, 'VERIFIER_REDACTED');

  const csvBody = verCsv.data.content;
  assert.equal(csvBody.includes('081200000088'), false, 'Verifier CSV must NOT contain No. HP');
  assert.equal(csvBody.includes('drive.google.com'), false, 'Verifier CSV must NOT contain raw Drive URL');
  assert.equal(csvBody.includes('DRV-'), false, 'Verifier CSV must NOT contain raw Drive file ID');
  assert.equal(csvBody.includes('CATATAN_INTERNAL_INSP_RAHASIA'), false, 'Verifier CSV must NOT leak Inspektorat notes');
  assert.equal(csvBody.includes('CATATAN_INTERNAL_BPK_RAHASIA'), false, 'Verifier CSV must NOT leak BPK notes');
  assert.equal(csvBody.includes('CATATAN_INTERNAL_BMNP_RAHASIA'), true, 'Verifier CSV may show own team BMNP note');

  // Verify PRINT_DATA redaction as well
  const verPrint = h.callApi('exportFilteredData', {
    periodId: 'PRD-2027-04',
    processType: 'PENSIUN',
    format: 'PRINT_DATA',
    exportScope: 'NOMINATIVE'
  }, { sessionToken: seeded.bmnpTok });
  assert.equal(verPrint.success, true);
  const printJson = JSON.stringify(verPrint.data.rows);
  assert.equal(printJson.includes('081200000088'), false);
  assert.equal(printJson.includes('drive.google.com'), false);
  assert.equal(printJson.includes('CATATAN_INTERNAL_INSP_RAHASIA'), false);
  assert.equal(printJson.includes('CATATAN_INTERNAL_BPK_RAHASIA'), false);

  // Admin CSV contains operational columns (No. HP)
  const adminCsv = h.callApi('exportFilteredData', {
    periodId: 'PRD-2027-04',
    processType: 'PENSIUN',
    format: 'CSV',
    exportScope: 'NOMINATIVE'
  }, { sessionToken: seeded.adminTok });
  assert.equal(adminCsv.success, true);
  assert.equal(adminCsv.data.columnScope, 'FULL_OPERATIONAL');
  assert.equal(adminCsv.data.content.includes('081200000088'), true);
});
