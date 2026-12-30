'use strict';

/**
 * Fase 11 — Modul 11.5: Performance, Concurrency, & UI Layout Audit
 * - Skala besar (`TC-PERF-01`): 1.000 MASTER_PENSIUN + 6.000 VERIFICATION_RECORDS + 12.000 MASTER_PEGAWAI.
 *   Uji waktu respons, payload pagination, efektivitas CacheService + data_version, & invalidasi seketika.
 * - Concurrency & LockService: submitVerification, uploadDocument, finalizeRecord, reopenRecord,
 *   importCommit, activateWorkPeriod, closePeriod, reopenPeriod + busy-lock graceful fail + VERSION_CONFLICT.
 * - Audit Layout UI (`1280px` & `1440px`): Fullscreen Workspace (`#dash-btn-fullscreen`, `Esc`),
 *   Navbar 1 baris (`flex-wrap: nowrap`), Period Switcher scoping, `Bersihkan Filter` di seluruh tabel,
 *   geometri sticky columns (`No`/`NIP`/`Nama`) bebas overlap, zero hex luar theme, zero `.innerHTML`, zero duplikat ID.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createFase11Harness, readRel, ROOT } = require('./_Fase11_Harness');

function seedScaleDataset(h, pegawaiCount = 12000, pensiunCount = 1000) {
  const pegSheet = h.sheets.get('MASTER_PEGAWAI');
  const psnSheet = h.sheets.get('MASTER_PENSIUN');
  const verSheet = h.sheets.get('VERIFICATION_RECORDS');

  const pegHeaders = h.ctx.getDbSheetHeaders('MASTER_PEGAWAI');
  const psnHeaders = h.ctx.getDbSheetHeaders('MASTER_PENSIUN');
  const verHeaders = h.ctx.getDbSheetHeaders('VERIFICATION_RECORDS');

  const pegRows = [];
  for (let i = 1; i <= pegawaiCount; i++) {
    const obj = {
      pegawai_id: 'PGW-' + String(i).padStart(6, '0'),
      nip: '198001012005' + String(i).padStart(6, '0'),
      nama: 'Pegawai Skala ' + i,
      unit_kerja: 'Unit Kerja ' + (i % 10),
      lksdm: String((i % 8) + 1),
      is_active: true,
      version: 1
    };
    pegRows.push(pegHeaders.map((col) => (obj[col] !== undefined ? obj[col] : '')));
  }
  pegSheet.getRange(2, 1, pegRows.length, pegHeaders.length).setValues(pegRows);

  const teams = ['BMNP', 'INSPEKTORAT', 'BPK', 'PUSDATIN', 'BKPUK', 'BAGIAN_GAJI'];
  const psnRows = [];
  const verRows = [];
  for (let i = 1; i <= pensiunCount; i++) {
    const rid = 'PSN-202704-' + String(i).padStart(4, '0');
    const nip = '198001012005' + String(i).padStart(6, '0');
    const psnObj = {
      record_id: rid,
      pegawai_id: 'PGW-' + String(i).padStart(6, '0'),
      nip,
      nama: 'Pegawai Skala ' + i,
      period_id: 'PRD-2027-04',
      tmt_pensiun: '2027-04-01',
      jenis_pemberhentian: 'BUP',
      unit_kerja: 'Unit Kerja ' + (i % 10),
      record_status: 'AKTIF',
      version: 1
    };
    psnRows.push(psnHeaders.map((col) => (psnObj[col] !== undefined ? psnObj[col] : '')));

    for (const tc of teams) {
      const vObj = {
        verification_id: `VER-${rid}-${tc}`,
        record_id: rid,
        period_id: 'PRD-2027-04',
        process_type: 'PENSIUN',
        team_code: tc,
        derived_status: 'BELUM_DIVERIFIKASI',
        is_checked: false,
        needs_revision: false,
        version: 1
      };
      verRows.push(verHeaders.map((col) => (vObj[col] !== undefined ? vObj[col] : '')));
    }
  }
  psnSheet.getRange(2, 1, psnRows.length, psnHeaders.length).setValues(psnRows);
  verSheet.getRange(2, 1, verRows.length, verHeaders.length).setValues(verRows);
}

test('11.5-PERF-01: Scale benchmark (12,000 pegawai + 1,000 pensiun + 6,000 verifications), pagination payload size, CacheService & data_version invalidation', () => {
  const h = createFase11Harness();
  const adminTok = h.loginAs('admin.data1').sessionToken;
  const bmnpTok = h.loginAs('bmnp.verif1').sessionToken;
  h.callApi('activateWorkPeriod', { scopeType: 'MONTH', year: 2027, month: 4 }, { sessionToken: adminTok });

  seedScaleDataset(h, 12000, 1000);
  h.ctx.invalidateDbSheetCache('MASTER_PEGAWAI');
  h.ctx.invalidateDbSheetCache('MASTER_PENSIUN');
  h.ctx.invalidateDbSheetCache('VERIFICATION_RECORDS');

  // 1. Lookup NIP on 12,000 pegawai
  const t0 = Date.now();
  const findRes = h.callApi('searchPegawaiByNip', { nip: '198001012005011999' }, { sessionToken: adminTok });
  const lookupMs = Date.now() - t0;
  assert.equal(findRes.success, true, findRes.message);
  assert.equal(findRes.data.pegawai.nip, '198001012005011999');
  assert.ok(lookupMs < 5000, `Expected fast lookup on 12k rows, got ${lookupMs}ms`);

  // 2. Paginated list (25/page) with KPI bootstrap
  const t1 = Date.now();
  const listRes = h.callApi('getPensiunList', { periodId: 'PRD-2027-04', page: 1, pageSize: 25, includeKpi: true }, { sessionToken: adminTok });
  const listMs = Date.now() - t1;
  assert.equal(listRes.success, true);
  assert.equal(listRes.data.items.length, 25);
  assert.equal(listRes.meta.pagination.totalItems, 1000);
  const payloadBytes = Buffer.byteLength(JSON.stringify(listRes), 'utf8');
  assert.ok(payloadBytes < 200 * 1024, `Paginated payload should be lean (<200KB), got ${payloadBytes} bytes`);
  assert.ok(listMs < 10000, `Paginated list took ${listMs}ms`);

  // 3. Dashboard Summary cold vs warm cache hit
  h.resetStats();
  const dCold = h.callApi('getDashboardSummary', { periodId: 'PRD-2027-04' }, { sessionToken: adminTok });
  assert.equal(dCold.success, true);
  assert.equal(dCold.data.kpi.totalPensiun, 1000);
  const verBefore = dCold.meta.dataVersion;

  h.resetStats();
  const dWarm = h.callApi('getDashboardSummary', { periodId: 'PRD-2027-04' }, { sessionToken: adminTok });
  assert.equal(dWarm.success, true);
  assert.equal(dWarm.meta.dataVersion, verBefore);
  assert.ok(h.stats.cacheHits > 0, 'Warm dashboard call must hit CacheService');
  assert.ok(h.stats.getValuesCalls <= 2, `Warm cached summary should skip large sheets (only auth/USERS reverify), got ${h.stats.getValuesCalls} getValues calls`);

  // 4. Public Monitoring Dashboard cold vs warm cache hit
  const pCold = h.callApi('getPublicMonitoringDashboard', { processType: 'PENSIUN', periodId: 'PRD-2027-04', pageSize: 25 });
  assert.equal(pCold.success, true);
  h.resetStats();
  const pWarm = h.callApi('getPublicMonitoringDashboard', { processType: 'PENSIUN', periodId: 'PRD-2027-04', pageSize: 25 });
  assert.equal(pWarm.success, true);
  assert.ok(h.stats.cacheHits > 0, 'Warm public dashboard must hit CacheService');

  // 5. Write invalidates cache & bumps data_version immediately
  const writeRes = h.callApi('submitVerification', {
    recordId: 'PSN-202704-0001', processType: 'PENSIUN', teamCode: 'BMNP',
    verificationStatus: 'Dalam Proses'
  }, { sessionToken: bmnpTok });
  assert.equal(writeRes.success, true);
  const dAfter = h.callApi('getDashboardSummary', { periodId: 'PRD-2027-04' }, { sessionToken: adminTok });
  assert.notEqual(dAfter.meta.dataVersion, verBefore, 'data_version MUST increment after write');
  assert.equal(dAfter.data.byTeam.BMNP.dalamProses, 1, 'Dashboard must reflect fresh status immediately');
});

test('11.5-LOCK-02: LockService protects critical writes, busy lock fails cleanly, and VERSION_CONFLICT prevents lost updates', () => {
  const h = createFase11Harness();
  const adminTok = h.loginAs('admin.data1').sessionToken;
  const bmnpTok = h.loginAs('bmnp.verif1').sessionToken;
  const mukTok = h.loginAs('mukesra.koord').sessionToken;

  h.resetStats();
  const actRes = h.callApi('activateWorkPeriod', { scopeType: 'MONTH', year: 2027, month: 4 }, { sessionToken: adminTok });
  assert.equal(actRes.success, true);
  assert.ok(h.stats.lockAcquisitions >= 1, 'activateWorkPeriod must acquire ScriptLock');

  const ins = h.ctx.dbInsertRowLocked('MASTER_PEGAWAI', {
    nip: '197006061995031006', nama: 'Pegawai Lock', unit_kerja: 'SDM', lksdm: '1', is_active: true, version: 1
  }, { entityType: h.ctx.DB_ENTITY_TYPES.PEGAWAI });
  const rec = h.callApi('createPensiun', {
    nip: '197006061995031006', pegawai_id: (ins.record || ins).pegawai_id, nama: 'Pegawai Lock',
    tmt_pensiun: '2027-04-01', jenis_pemberhentian: 'BUP', unit_kerja: 'SDM', periodId: 'PRD-2027-04'
  }, { sessionToken: adminTok, periodId: 'PRD-2027-04' }).data.record;

  // Busy lock rejects critical writes gracefully without corrupting state
  h.setLockBusy(true);
  for (const [action, payload, tok] of [
    ['submitVerification', { recordId: rec.record_id, processType: 'PENSIUN', teamCode: 'BMNP', verificationStatus: 'Dalam Proses' }, bmnpTok],
    ['uploadDocument', { recordId: rec.record_id, processType: 'PENSIUN', teamCode: 'BMNP', filename: 'x.pdf', mimeType: 'application/pdf', base64Content: h.makePdfBase64('LOCK') }, bmnpTok],
    ['activateWorkPeriod', { scopeType: 'MONTH', year: 2027, month: 5 }, adminTok],
    ['closePeriod', { periodId: 'PRD-2027-04' }, adminTok]
  ]) {
    const r = h.callApi(action, payload, { sessionToken: tok });
    assert.equal(r.success, false, `${action} must fail gracefully when ScriptLock is busy`);
    assert.equal(r.errors[0].code, 'INTERNAL_ERROR');
  }
  h.setLockBusy(false);

  // Optimistic locking: concurrent update with stale expectedVersion returns VERSION_CONFLICT
  const firstUpd = h.callApi('submitVerification', {
    recordId: rec.record_id, processType: 'PENSIUN', teamCode: 'BMNP',
    verificationStatus: 'Dalam Proses', expectedVersion: 1
  }, { sessionToken: bmnpTok, expectedVersion: 1 });
  assert.equal(firstUpd.success, true);

  const staleUpd = h.callApi('submitVerification', {
    recordId: rec.record_id, processType: 'PENSIUN', teamCode: 'BMNP',
    verificationStatus: 'Belum Ada', verificationNotes: 'Stale write attempt', expectedVersion: 1
  }, { sessionToken: bmnpTok, expectedVersion: 1 });
  assert.equal(staleUpd.success, false);
  assert.equal(staleUpd.errors[0].code, 'VERSION_CONFLICT');

  // Verify runDailyReminderDigestOptional uses ScriptLock safely
  const digestSrc = readRel('src/backend/notifications/Notification_Trigger.gs');
  assert.ok(digestSrc.includes('withDbScriptLock'), 'runDailyReminderDigestOptional must guard CONFIG upsert with withDbScriptLock');

  // Finalize & Reopen acquire locks
  h.resetStats();
  const reopTry = h.callApi('closePeriod', { periodId: 'PRD-2027-04' }, { sessionToken: adminTok });
  assert.equal(reopTry.success, true);
  assert.ok(h.stats.lockAcquisitions >= 1);
  assert.equal(h.callApi('reopenPeriod', { periodId: 'PRD-2027-04', reason: 'Uji lock reopen period' }, { sessionToken: adminTok }).success, true);

  // Ensure mukTok cannot bypass reopenPeriod even when lock is free
  assert.equal(h.callApi('reopenPeriod', { periodId: 'PRD-2027-04', reason: 'Coba bypass' }, { sessionToken: mukTok }).errors[0].code, 'RBAC_FORBIDDEN');
});

test('11.5-UI-03: Layout audit (Fullscreen + Esc, Navbar 1-row & Period Switcher scoping, Bersihkan Filter, sticky geometry, zero hex/innerHTML/dup ID)', () => {
  const stylesLayout = readRel('src/frontend/styles/Styles_Layout.html');
  const stylesTable = readRel('src/frontend/styles/Styles_Table.html');
  const scriptApp = readRel('src/frontend/scripts/Script_App.html');
  const navbar = readRel('src/frontend/components/Component_Navbar.html');
  const stylesNotif = readRel('src/frontend/styles/Styles_Notifications.html');

  // 1. Fullscreen workspace + Escape exit
  assert.ok(scriptApp.includes('dash-btn-fullscreen'), 'Single fullscreen toggle button must exist');
  assert.ok(scriptApp.includes('app-shell--workspace-fullscreen'), 'Fullscreen CSS state must be wired');
  assert.ok(scriptApp.includes("Escape"), 'Escape key must exit fullscreen');
  assert.ok(stylesLayout.includes('app-shell--workspace-fullscreen'), 'Fullscreen layout styles must exist');

  // 2. Navbar single-row & Period Switcher scoping
  assert.ok(stylesLayout.includes('flex-wrap: nowrap'), 'Desktop Navbar must enforce single-row layout');
  assert.ok(stylesNotif.includes('navbar-notif-popover') || stylesLayout.includes('navbar-notif-popover'), 'Notification popover style must exist');
  assert.ok(navbar.includes('navbar-notif-bell'), 'Notification bell must be in Navbar');
  assert.ok(scriptApp.includes('PERIOD_SWITCHER') || navbar.includes('period-switcher') || stylesLayout.includes('period-switcher'), 'Period switcher hook must exist');

  // 3. Bersihkan Filter present in all filtered views
  for (const rel of [
    'src/frontend/components/Component_Table.html',
    'src/frontend/pages/Page_Verification.html',
    'src/frontend/pages/Page_Period.html',
    'src/frontend/pages/Page_Reports.html',
    'src/frontend/pages/Page_Audit.html',
    'src/frontend/pages/Page_Monitoring.html',
    'src/frontend/pages/Page_Users.html',
    'src/frontend/pages/Page_Import.html',
    'src/frontend/pages/Page_Pegawai.html'
  ]) {
    assert.ok(readRel(rel).includes('Bersihkan Filter'), `Missing Bersihkan Filter in ${rel}`);
  }

  // 4. Sticky column math: No (0 + 3rem = 3rem), NIP (3rem + 11.5rem = 14.5rem), Nama (14.5rem + 11rem) — zero overlap
  assert.ok(stylesTable.includes('left: 0;') && stylesTable.includes('width: 3rem;'));
  assert.ok(stylesTable.includes('left: 3rem;') && stylesTable.includes('width: 11.5rem;'));
  assert.ok(stylesTable.includes('left: 14.5rem;') && stylesTable.includes('width: 11rem;'));
  assert.ok(stylesTable.includes('ui-table--public-no-nip'));
  assert.ok(stylesTable.includes('.ui-table th.ui-table__col--sticky-no'));
  assert.ok(stylesTable.includes('.ui-table td.ui-table__col--sticky-nip'));

  // 5. Anti-hex outside Styles_Theme.html & zero .innerHTML across src/frontend
  function walk(dir, out = []) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, out);
      else if (p.endsWith('.html')) out.push(p);
    }
    return out;
  }
  const htmlFiles = walk(path.join(ROOT, 'src/frontend'));
  for (const fp of htmlFiles) {
    const base = path.basename(fp);
    const content = fs.readFileSync(fp, 'utf8');
    if (base !== 'Styles_Theme.html') {
      const hexMatches = content.match(/#[0-9A-Fa-f]{6}\b|#[0-9A-Fa-f]{3}\b/g) || [];
      assert.deepEqual(hexMatches, [], `Hardcoded hex color found in ${base}: ${hexMatches.join(', ')}`);
    }
    assert.equal(/\.innerHTML\s*=/.test(content), false, `Unsafe .innerHTML assignment found in ${base}`);
  }

  // 6. Zero duplicate HTML id attributes across full doGet() rendered SPA
  const h = createFase11Harness({ bootstrap: false });
  const rendered = h.ctx.doGet({ parameter: {} }).getContent();
  const idCounts = new Map();
  for (const m of rendered.matchAll(/\sid="([^"]+)"/g)) {
    const id = m[1];
    idCounts.set(id, (idCounts.get(id) || 0) + 1);
  }
  const dupIds = Array.from(idCounts.entries()).filter(([, c]) => c > 1);
  assert.deepEqual(dupIds, [], `Duplicate HTML id(s) found: ${JSON.stringify(dupIds)}`);
});
