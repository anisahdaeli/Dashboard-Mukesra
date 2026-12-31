/**
 * @fileoverview Pengingat faktual (tanpa hardcoded SLA / OPEN-05-SLA), panel monitoring
 * aktivitas harian/7 hari per aktor & 6 tim, serta fungsi opsional idempotent digest harian.
 *
 * Fase 10 — Notification & Audit · Modul 10.3 (Pengingat & Monitoring Aktivitas)
 * Prinsip arsitektur & keamanan:
 * - Zero akses langsung ke layanan global Google (seluruh I/O melalui DB_Repository.gs & DB_Lock.gs).
 * - Single Source of Truth: menggunakan kembali computeUnifiedDashboardMetrics_() agar angka
 *   Perlu Perbaikan dan beban antrean 6 tim cocok 100% dengan Dashboard Utama.
 * - OPEN-05-SLA: dilarang menetapkan ambang hari SLA hardcoded; nonaktif default.
 * - TIDAK memasang time-driven trigger otomatis dan TIDAK mengirim email keluar ke pegawai.
 */

/** @const {Array<string>} */
var MONITOR_CANONICAL_TEAMS_ = Object.freeze([
  'BMNP',
  'INSPEKTORAT',
  'BPK',
  'PUSDATIN',
  'BKPUK',
  'BAGIAN_GAJI'
]);

/** @const {Object<string, string>} */
var MONITOR_TEAM_LABELS_ = Object.freeze({
  BMNP: 'BMNP',
  INSPEKTORAT: 'Inspektorat',
  BPK: 'BPK',
  PUSDATIN: 'Pusdatin',
  BKPUK: 'BKPUK',
  BAGIAN_GAJI: 'Bagian Gaji'
});

/** @const {string} */
var MONITOR_DIGEST_CONFIG_KEY_ = 'LAST_DAILY_REMINDER_DIGEST_DATE';

/**
 * Mendaftarkan route API monitoring aktivitas & pengingat faktual ke App_Router.gs.
 */
function registerActivityMonitoringRoutes() {
  var verifierOnlyRoles = [
    'VERIFIKATOR_BMNP',
    'VERIFIKATOR_INSPEKTORAT',
    'VERIFIKATOR_BPK',
    'VERIFIKATOR_PUSDATIN',
    'VERIFIKATOR_BKPUK',
    'VERIFIKATOR_GAJI'
  ];

  registerApiRoute('getActivityMonitoring', {
    requiresAuth: true,
    resource: 'NOTIFICATIONS',
    permissionAction: 'VIEW',
    allowedRoles: verifierOnlyRoles,
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Mengambil ringkasan pengingat faktual & monitoring aktivitas 7 hari (eksklusif 6 Tim Verifikator).',
    handler: handleGetActivityMonitoring_
  });

  registerApiRoute('getTeamPerformanceLogs', {
    requiresAuth: true,
    resource: 'NOTIFICATIONS',
    permissionAction: 'VIEW',
    allowedRoles: verifierOnlyRoles,
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Mengambil riwayat log kinerja tim terfilter & terpaginasi (eksklusif 6 Tim Verifikator).',
    handler: handleGetTeamPerformanceLogs_
  });
}

/**
 * Mengembalikan tanggal hari ini dalam format YYYY-MM-DD (zona waktu WIB).
 * @return {string}
 */
function getTodayWibDateString_() {
  var ts = (typeof getWibTimestamp === 'function') ? getWibTimestamp() : new Date().toISOString();
  var m = String(ts || '').match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  var now = new Date();
  var wib = new Date(now.getTime() + 7 * 3600 * 1000);
  return wib.toISOString().substring(0, 10);
}

/**
 * Mengembalikan batas tanggal YYYY-MM-DD untuk N hari ke belakang dari hari ini (WIB).
 * @param {number} daysBack
 * @return {string}
 */
function getPastWibDateString_(daysBack) {
  var today = getTodayWibDateString_();
  var baseMs = Date.parse(today + 'T00:00:00+07:00');
  var targetMs = baseMs - (Math.max(0, Number(daysBack) || 0) * 86400000);
  var d = new Date(targetMs + 7 * 3600 * 1000);
  return d.toISOString().substring(0, 10);
}

/**
 * Mengekstrak kode tim dari baris AUDIT_LOG (field_name atau JSON old/new).
 * @param {Object} row
 * @return {string}
 */
function detectAuditTeamCode_(row) {
  var fn = String((row && row.field_name) || '').trim().toUpperCase();
  if (MONITOR_CANONICAL_TEAMS_.indexOf(fn) !== -1) return fn;
  var raw = String((row && row.new_value) || '') + ' ' + String((row && row.old_value) || '');
  var m = raw.match(/"team_code"\s*:\s*"(BMNP|INSPEKTORAT|BPK|PUSDATIN|BKPUK|BAGIAN_GAJI)"/i);
  return m ? m[1].toUpperCase() : '';
}

/**
 * Menghitung pengingat faktual & monitoring aktivitas berdasarkan Single Source of Truth KPI
 * dan AUDIT_LOG.
 *
 * @param {Object=} payload
 * @param {Object=} session
 * @return {Object}
 */
function computeFactualRemindersAndActivityMonitoring_(payload, session) {
  var p = (payload && typeof payload === 'object') ? payload : {};
  var s = session || {};
  var roleCode = String(s.roleCode || '').trim().toUpperCase();
  var actorTeam = String(s.teamCode || (typeof getTeamCodeForRole === 'function' ? getTeamCodeForRole(roleCode) : '') || '').trim().toUpperCase();
  var isVerifier = (typeof isVerifierRole === 'function') ? isVerifierRole(roleCode) : (roleCode.indexOf('VERIFIKATOR_') === 0);

  // Resolusi Periode Kerja Aktif.
  var activePeriod = null;
  if (typeof findActivePeriodSummary_ === 'function') {
    activePeriod = findActivePeriodSummary_();
  }
  var requestedPid = String(p.periodId || p.period_id || '').trim().toUpperCase();
  var targetPeriodId = requestedPid || (activePeriod && activePeriod.periodId ? activePeriod.periodId : 'ALL');

  // Single Source of Truth KPI dari Dashboard_Metrics.gs.
  var metrics = computeUnifiedDashboardMetrics_({
    periodId: targetPeriodId === 'ALL' ? '' : targetPeriodId,
    processType: 'ALL',
    useActiveDefault: !requestedPid
  }, {
    useCache: false,
    publicMode: false
  });

  var kpi = metrics.kpi || {};
  var byTeam = metrics.byTeam || {};
  var lockStatus = (kpi && kpi.lockStatus) || {};
  var effectivePeriod = metrics.activePeriod || activePeriod || null;
  var effectivePeriodId = (effectivePeriod && effectivePeriod.periodId) ? String(effectivePeriod.periodId) : '';
  var effectivePeriodLabel = (metrics.periodContext && metrics.periodContext.label)
    ? String(metrics.periodContext.label)
    : ((effectivePeriod && effectivePeriod.label) ? String(effectivePeriod.label) : 'Semua Periode');

  // Cek apakah periode aktif sudah memiliki snapshot di PERIOD_SNAPSHOTS.
  var hasSnapshot = false;
  var snapshotCount = 0;
  try {
    if (effectivePeriodId) {
      var snaps = dbFindByField(APP_SHEET_NAMES.PERIOD_SNAPSHOTS, 'period_id', effectivePeriodId, { useCache: false });
      snapshotCount = Array.isArray(snaps) ? snaps.length : 0;
      hasSnapshot = snapshotCount > 0;
    }
  } catch (eSnap) {
    hasSnapshot = false;
  }

  // Bangun daftar antrean 6 tim berbasis Single Source of Truth.
  var teamQueueReminders = MONITOR_CANONICAL_TEAMS_.map(function (tc) {
    var tData = byTeam[tc] || {};
    var isOwn = isVerifier && actorTeam === tc;
    return {
      teamCode: tc,
      teamLabel: MONITOR_TEAM_LABELS_[tc] || tc,
      total: Number(tData.total) || 0,
      diunggah: Number(tData.diunggah) || 0,
      dalamProses: Number(tData.dalamProses) || 0,
      perluPerbaikan: Number(tData.perluPerbaikan) || 0,
      belumAda: Number(tData.belumAda) || 0,
      tidakDiterbitkan: Number(tData.tidakDiterbitkan) || 0,
      pendingCount: Number(tData.pendingCount) || 0,
      completionPercent: Number(tData.completionPercent) || 0,
      isOwnTeam: isOwn,
      drillDown: {
        kind: 'team_status',
        teamCode: tc,
        teamStatus: 'BELUM_DIVERIFIKASI',
        label: (MONITOR_TEAM_LABELS_[tc] || tc) + ' — Belum Ada'
      }
    };
  });

  // Slot SLA opsional (OPEN-05-SLA): jangan pernah menetapkan ambang hari fiktif.
  var rawSla = metrics.sla || {};
  var slaConfig = {
    enabled: rawSla.enabled === true && Number(rawSla.thresholdDays) > 0,
    configKey: 'SLA_DAYS_BEFORE_TMT',
    openDecision: 'OPEN-05-SLA',
    thresholdDays: (rawSla.enabled === true && Number(rawSla.thresholdDays) > 0) ? Number(rawSla.thresholdDays) : null,
    overdueCount: (rawSla.enabled === true && rawSla.overdueCount !== null) ? Number(rawSla.overdueCount) : null,
    statusLabel: (rawSla.enabled === true && Number(rawSla.thresholdDays) > 0)
      ? rawSla.statusLabel
      : 'Belum dikonfigurasi (menunggu keputusan OPEN-05-SLA)'
  };

  // Monitoring aktivitas dari AUDIT_LOG (hari ini & 7 hari terakhir).
  var todayStr = getTodayWibDateString_();
  var weekStartStr = getPastWibDateString_(6);
  var allAudits = [];
  try {
    allAudits = dbFindAll(APP_SHEET_NAMES.AUDIT_LOG, { useCache: false });
  } catch (eAud) {
    allAudits = [];
  }

  var coveredSet = {};
  if (metrics.periodContext && Array.isArray(metrics.periodContext.coveredPeriodIds)) {
    metrics.periodContext.coveredPeriodIds.forEach(function (cid) {
      coveredSet[String(cid).toUpperCase()] = true;
    });
  }

  var todayCount = 0;
  var last7DaysCount = 0;
  var actorMap = {};
  var teamActivityMap = {};
  MONITOR_CANONICAL_TEAMS_.forEach(function (tc) {
    teamActivityMap[tc] = {
      teamCode: tc,
      teamLabel: MONITOR_TEAM_LABELS_[tc] || tc,
      todayCount: 0,
      last7DaysCount: 0,
      activePeriodCount: 0,
      lastActiveAt: ''
    };
  });
  var recentRaw = [];

  for (var i = 0; i < allAudits.length; i++) {
    var row = allAudits[i];
    if (!row) continue;
    var rowTeam = detectAuditTeamCode_(row);
    // Isolasi Verifikator: jangan ekspos detail aktivitas tim lain.
    if (isVerifier && actorTeam) {
      var isOwnTeamRow = rowTeam === actorTeam;
      var isOwnUserRow = String(row.actor_username || '').toLowerCase() === String(s.username || '').toLowerCase();
      if (!isOwnTeamRow && !isOwnUserRow) {
        continue;
      }
    }

    var dateOnly = (typeof extractAuditDateOnly_ === 'function')
      ? extractAuditDateOnly_(row.timestamp)
      : String(row.timestamp || '').substring(0, 10);
    var inToday = dateOnly === todayStr;
    var inWeek = dateOnly >= weekStartStr && dateOnly <= todayStr;
    var rPid = String(row.period_id || '').trim().toUpperCase();
    var inActivePeriod = Boolean(effectivePeriodId) && (rPid === effectivePeriodId || Boolean(coveredSet[rPid]));

    if (inToday) todayCount += 1;
    if (inWeek) last7DaysCount += 1;

    var actorName = String(row.actor_username || 'SYSTEM').trim();
    if (inWeek || inToday) {
      if (!actorMap[actorName]) {
        actorMap[actorName] = {
          actorUsername: actorName,
          actorRole: String(row.actor_role || ''),
          todayCount: 0,
          last7DaysCount: 0,
          lastActiveAt: ''
        };
      }
      if (inToday) actorMap[actorName].todayCount += 1;
      if (inWeek) actorMap[actorName].last7DaysCount += 1;
      if (String(row.timestamp || '') > actorMap[actorName].lastActiveAt) {
        actorMap[actorName].lastActiveAt = String(row.timestamp || '');
      }
    }

    if (rowTeam && teamActivityMap[rowTeam]) {
      if (inToday) teamActivityMap[rowTeam].todayCount += 1;
      if (inWeek) teamActivityMap[rowTeam].last7DaysCount += 1;
      if (inActivePeriod) teamActivityMap[rowTeam].activePeriodCount += 1;
      if (String(row.timestamp || '') > teamActivityMap[rowTeam].lastActiveAt) {
        teamActivityMap[rowTeam].lastActiveAt = String(row.timestamp || '');
      }
    }

    recentRaw.push(row);
  }

  recentRaw.sort(function (a, b) {
    return String(b.timestamp || '').localeCompare(String(a.timestamp || ''));
  });

  var recentActivities = recentRaw.slice(0, 15).map(function (row) {
    var act = String(row.action_type || '').toUpperCase();
    var diffs = (typeof buildAuditDiffItems_ === 'function')
      ? buildAuditDiffItems_(row.old_value, row.new_value, row.field_name)
      : [];
    var safeReason = (typeof redactSensitiveAuditString_ === 'function')
      ? redactSensitiveAuditString_(row.reason || '')
      : String(row.reason || '');
    return {
      auditId: String(row.audit_id || ''),
      timestamp: String(row.timestamp || ''),
      actorUsername: String(row.actor_username || '-'),
      actorRole: String(row.actor_role || ''),
      actionType: act,
      actionLabel: (typeof getAuditActionLabel_ === 'function') ? getAuditActionLabel_(act) : act,
      entityType: String(row.entity_type || ''),
      periodId: String(row.period_id || ''),
      teamCode: detectAuditTeamCode_(row),
      summary: (typeof buildAuditSummaryLine_ === 'function')
        ? buildAuditSummaryLine_(diffs, safeReason)
        : (safeReason || '—')
    };
  });

  var byActor = Object.keys(actorMap).map(function (k) { return actorMap[k]; });
  byActor.sort(function (a, b) {
    if (b.last7DaysCount !== a.last7DaysCount) return b.last7DaysCount - a.last7DaysCount;
    return a.actorUsername.localeCompare(b.actorUsername);
  });

  var teamActivityList = MONITOR_CANONICAL_TEAMS_.map(function (tc) { return teamActivityMap[tc]; });
  var inactiveTeams = isVerifier
    ? []
    : teamActivityList.filter(function (ta) { return ta.activePeriodCount === 0; });

  var periodStatusUpper = effectivePeriod ? String(effectivePeriod.periodStatus || '').toUpperCase() : '';
  var isPeriodOpen = periodStatusUpper === 'AKTIF' || periodStatusUpper === 'DIBUKA_KEMBALI';

  var ownTeamQueue = (isVerifier && actorTeam)
    ? (teamQueueReminders.find(function (t) { return t.teamCode === actorTeam; }) || null)
    : null;

  return {
    unitLabel: 'baris pegawai/layanan',
    scope: isVerifier ? 'OWN_TEAM' : 'ALL',
    ownTeamCode: (isVerifier && actorTeam) ? actorTeam : '',
    generatedAt: (typeof getWibTimestamp === 'function') ? getWibTimestamp() : new Date().toISOString(),
    activePeriod: effectivePeriod,
    periodLabel: effectivePeriodLabel,
    slaConfig: slaConfig,
    reminders: {
      ownTeamRevisionCount: ownTeamQueue ? Number(ownTeamQueue.perluPerbaikan) || 0 : (Number(kpi.perluPerbaikan) || 0),
      ownTeamQueue: ownTeamQueue,
      revisionReminder: {
        count: Number(kpi.perluPerbaikan) || 0,
        label: 'Berkas Perlu Perbaikan pada ' + effectivePeriodLabel,
        drillDown: {
          kind: 'derived_status',
          derivedStatus: 'PERLU_PERBAIKAN',
          label: 'Perlu Perbaikan'
        }
      },
      belumAdaReminder: {
        count: Number(kpi.belumDiverifikasi) || 0,
        label: 'Berkas Belum Diverifikasi / Belum Ada',
        drillDown: {
          kind: 'derived_status',
          derivedStatus: 'BELUM_DIVERIFIKASI',
          label: 'Belum Ada'
        }
      },
      totalRecords: Number(kpi.totalAll) || 0,
      teamQueueReminders: teamQueueReminders,
      periodReminder: {
        periodId: effectivePeriodId,
        periodLabel: effectivePeriodLabel,
        periodStatus: periodStatusUpper || 'NONE',
        isOpen: isPeriodOpen,
        hasSnapshot: hasSnapshot,
        snapshotCount: snapshotCount,
        siapFinalCount: Number(lockStatus.siapFinal) || 0,
        finalCount: Number(lockStatus.final) || 0,
        message: !effectivePeriodId
          ? 'Belum ada Periode Kerja Aktif yang ditetapkan.'
          : (isPeriodOpen && !hasSnapshot
            ? ('Periode "' + effectivePeriodLabel + '" masih terbuka dan belum memiliki snapshot.')
            : ('Periode "' + effectivePeriodLabel + '" memiliki ' + snapshotCount + ' snapshot tercatat.')),
        actionPage: 'periods'
      }
    },
    activityMonitoring: {
      todayDate: todayStr,
      weekStartDate: weekStartStr,
      todayCount: todayCount,
      last7DaysCount: last7DaysCount,
      byActor: byActor.slice(0, 10),
      byTeam: isVerifier ? teamActivityList.filter(function (ta) { return ta.teamCode === actorTeam; }) : teamActivityList,
      inactiveTeams: inactiveTeams,
      recentActivities: recentActivities
    }
  };
}

function assertVerifierOnlyMonitoring_(session) {
  var roleCode = String((session && session.roleCode) || '').trim().toUpperCase();
  var ok = (typeof isVerifierRole === 'function')
    ? isVerifierRole(roleCode)
    : (roleCode.indexOf('VERIFIKATOR_') === 0);
  if (!ok) {
    throw createApiException(
      API_ERROR_CODES.RBAC_FORBIDDEN,
      'Pusat Monitoring Kinerja hanya dapat diakses oleh Tim Verifikator.'
    );
  }
}

/**
 * Handler: getActivityMonitoring
 */
function handleGetActivityMonitoring_(context) {
  assertVerifierOnlyMonitoring_(context && context.session);
  var data = computeFactualRemindersAndActivityMonitoring_(context.payload, context.session);
  return createApiSuccessResponse(
    data,
    'Ringkasan pengingat faktual & monitoring aktivitas berhasil diambil.',
    null,
    context.requestId
  );
}

/** @const {Array<string>} */
var MONITOR_TEAM_PERF_ACTIONS_ = Object.freeze([
  'VERIFY_UPDATE',
  'REQUEST_REVISION',
  'RESUBMIT_VERIFICATION',
  'UPLOAD_DOCUMENT',
  'REGISTER_DOCUMENT_LINK',
  'REPLACE_DOCUMENT',
  'FINALIZE_RECORD',
  'REOPEN_RECORD',
  'REQUEST_REOPEN_RECORD'
]);

/**
 * Handler: getTeamPerformanceLogs
 * Menyajikan riwayat log kinerja tim (siapa mengubah apa, kapan, & status lama → baru)
 * dengan RBAC backend ketat: VERIFIKATOR_* dipaksa hanya melihat log tim miliknya sendiri.
 */
function handleGetTeamPerformanceLogs_(context) {
  var p = (context && context.payload) || {};
  var session = context.session || {};
  assertVerifierOnlyMonitoring_(session);
  var roleCode = String(session.roleCode || '').trim().toUpperCase();
  var actorTeam = String(session.teamCode || (typeof getTeamCodeForRole === 'function' ? getTeamCodeForRole(roleCode) : '') || '').trim().toUpperCase();
  var isVerifier = (typeof isVerifierRole === 'function') ? isVerifierRole(roleCode) : (roleCode.indexOf('VERIFIKATOR_') === 0);

  // RBAC Backend Ketat: Verifikator tidak boleh membaca log 5 tim lain walau mengirim teamCode lain.
  var requestedTeam = String(p.teamCode || p.team_code || '').trim().toUpperCase();
  var effectiveTeamCode = isVerifier ? actorTeam : (MONITOR_CANONICAL_TEAMS_.indexOf(requestedTeam) !== -1 ? requestedTeam : '');

  var search = String(p.search || '').trim().toLowerCase();
  var actionFilter = String(p.actionType || p.action_type || 'ALL').trim().toUpperCase();
  var procFilter = String(p.processType || p.process_type || 'ALL').trim().toUpperCase();
  var periodFilter = String(p.periodId || p.period_id || '').trim().toUpperCase();
  var dateFrom = String(p.dateFrom || p.date_from || '').trim();
  var dateTo = String(p.dateTo || p.date_to || '').trim();

  var nipNameMap = {};
  try {
    var pegRows = dbFindAll(APP_SHEET_NAMES.MASTER_PEGAWAI, { useCache: true });
    for (var pi = 0; pi < pegRows.length; pi++) {
      if (pegRows[pi] && pegRows[pi].nip) {
        nipNameMap[String(pegRows[pi].nip).trim()] = String(pegRows[pi].nama || '');
      }
    }
  } catch (ePeg) {
    nipNameMap = {};
  }

  var verMap = {};
  try {
    var verRows = dbFindAll(APP_SHEET_NAMES.VERIFICATION_RECORDS, { useCache: true });
    for (var vi = 0; vi < verRows.length; vi++) {
      var vr = verRows[vi];
      if (vr && vr.verification_id) {
        verMap[String(vr.verification_id)] = {
          recordId: String(vr.record_id || ''),
          teamCode: String(vr.team_code || '').toUpperCase(),
          processType: String(vr.process_type || '').toUpperCase()
        };
      }
    }
  } catch (eVer) {
    verMap = {};
  }

  var allLogs = [];
  try {
    allLogs = dbFindAll(APP_SHEET_NAMES.AUDIT_LOG, { useCache: false });
  } catch (eAud) {
    allLogs = [];
  }

  var matched = [];
  for (var i = 0; i < allLogs.length; i++) {
    var row = allLogs[i];
    if (!row) continue;
    var act = String(row.action_type || '').trim().toUpperCase();
    if (MONITOR_TEAM_PERF_ACTIONS_.indexOf(act) === -1) continue;

    var vMeta = verMap[String(row.entity_id || '')] || null;
    var rowTeam = (vMeta && vMeta.teamCode) || detectAuditTeamCode_(row);
    var rowProc = String(row.process_type || (vMeta && vMeta.processType) || '').trim().toUpperCase();
    var rowRecId = (vMeta && vMeta.recordId) || String(row.entity_id || '');
    var rowPeriod = String(row.period_id || '').trim().toUpperCase();
    var rowNip = String(row.nip || '').trim();
    var rowNama = rowNip && nipNameMap[rowNip] ? nipNameMap[rowNip] : '';
    var rowDate = (typeof extractAuditDateOnly_ === 'function')
      ? extractAuditDateOnly_(row.timestamp)
      : String(row.timestamp || '').substring(0, 10);

    // Filter tim ketat (bagi Verifikator dipaksa tim sendiri).
    if (effectiveTeamCode && rowTeam !== effectiveTeamCode) continue;
    if (actionFilter && actionFilter !== 'ALL' && act !== actionFilter) continue;
    if (procFilter && procFilter !== 'ALL' && rowProc !== procFilter) continue;
    if (periodFilter && periodFilter !== 'ALL' && periodFilter !== 'PRD-ALL' && rowPeriod && rowPeriod !== periodFilter) continue;
    if (dateFrom && rowDate && rowDate < dateFrom) continue;
    if (dateTo && rowDate && rowDate > dateTo) continue;
    if ((dateFrom || dateTo) && !rowDate) continue;

    var safeReason = (typeof redactSensitiveAuditString_ === 'function')
      ? redactSensitiveAuditString_(row.reason || '')
      : String(row.reason || '');
    var diffItems = (typeof buildAuditDiffItems_ === 'function')
      ? buildAuditDiffItems_(row.old_value, row.new_value, row.field_name)
      : [];
    var statusDiff = diffItems.find(function (d) { return d && (d.field === 'derived_status' || d.field === 'record_status'); }) || null;
    var summaryChange = (typeof buildAuditSummaryLine_ === 'function')
      ? buildAuditSummaryLine_(diffItems, safeReason)
      : (safeReason || '—');

    if (search) {
      var hay = [
        rowRecId, rowNip, rowNama, rowProc, rowTeam,
        row.actor_username || '', act,
        (typeof getAuditActionLabel_ === 'function' ? getAuditActionLabel_(act) : act),
        summaryChange, safeReason
      ].join(' ').toLowerCase();
      if (hay.indexOf(search) === -1) continue;
    }

    matched.push({
      auditId: String(row.audit_id || ''),
      timestamp: String(row.timestamp || ''),
      actorUsername: String(row.actor_username || '-'),
      actorRole: String(row.actor_role || ''),
      teamCode: rowTeam,
      teamLabel: MONITOR_TEAM_LABELS_[rowTeam] || rowTeam || '-',
      recordId: rowRecId,
      nip: rowNip,
      pegawaiNama: rowNama || '-',
      processType: rowProc || '-',
      periodId: rowPeriod,
      actionType: act,
      actionLabel: (typeof getAuditActionLabel_ === 'function') ? getAuditActionLabel_(act) : act,
      oldStatusLabel: statusDiff ? statusDiff.oldDisplay : '',
      newStatusLabel: statusDiff ? statusDiff.newDisplay : '',
      summaryChange: summaryChange,
      reason: safeReason
    });
  }

  matched.sort(function (a, b) {
    var cmp = String(b.timestamp || '').localeCompare(String(a.timestamp || ''));
    if (cmp !== 0) return cmp;
    return String(b.auditId || '').localeCompare(String(a.auditId || ''));
  });

  var page = Math.max(1, parseInt(p.page, 10) || 1);
  var pageSize = Math.min(100, Math.max(1, parseInt(p.pageSize, 10) || 15));
  var totalItems = matched.length;
  var totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (page > totalPages) page = totalPages;
  var offset = (page - 1) * pageSize;

  return createApiSuccessResponse(
    {
      scope: isVerifier ? 'OWN_TEAM' : 'ALL',
      teamCode: effectiveTeamCode,
      items: matched.slice(offset, offset + pageSize),
      pagination: {
        page: page,
        pageSize: pageSize,
        totalItems: totalItems,
        totalPages: totalPages
      }
    },
    'Riwayat log kinerja tim berhasil diambil.',
    null,
    context.requestId
  );
}

/**
 * Fungsi opsional terjadwal (time-driven trigger harian) untuk membuat 1 ringkasan
 * pengingat in-app (TANPA mengirim email keluar dan TANPA auto-install trigger).
 * Idempotent per hari WIB menggunakan kunci CONFIG LAST_DAILY_REMINDER_DIGEST_DATE.
 *
 * Cara pemasangan manual (hanya bila disetujui pemilik proyek):
 * Jalankan dari Apps Script Triggers UI -> function: runDailyReminderDigestOptional, Daily.
 *
 * @param {Object=} options { force?: boolean }
 * @return {Object}
 */
function runDailyReminderDigestOptional(options) {
  var opts = (options && typeof options === 'object') ? options : {};
  var todayStr = getTodayWibDateString_();

  if (opts.force !== true) {
    try {
      var lastCfg = dbFindById(APP_SHEET_NAMES.CONFIG, MONITOR_DIGEST_CONFIG_KEY_, { useCache: false });
      if (lastCfg && String(lastCfg.config_value || '').trim() === todayStr) {
        return { skipped: true, reason: 'ALREADY_RAN_TODAY', date: todayStr, createdCount: 0 };
      }
    } catch (eRead) {
      // Lanjutkan jika kunci belum ada di CONFIG.
    }
  }

  var snapshot = computeFactualRemindersAndActivityMonitoring_({}, {
    username: 'SYSTEM_DIGEST',
    roleCode: 'SUPER_ADMIN'
  });

  var revCount = (snapshot.reminders && snapshot.reminders.revisionReminder)
    ? snapshot.reminders.revisionReminder.count
    : 0;
  var belumCount = (snapshot.reminders && snapshot.reminders.belumAdaReminder)
    ? snapshot.reminders.belumAdaReminder.count
    : 0;

  var createdCount = 0;
  if ((revCount > 0 || belumCount > 0) && typeof dispatchRoleNotifications_ === 'function') {
    var msg = 'Rekap harian (' + todayStr + ') pada ' + snapshot.periodLabel + ': '
      + revCount + ' berkas Perlu Perbaikan, ' + belumCount + ' berkas Belum Diverifikasi. '
      + 'Status SLA: ' + snapshot.slaConfig.statusLabel + '.';
    var res = dispatchRoleNotifications_(['TIM_MUKESRA', 'ADMIN'], {
      eventType: 'SYSTEM_REMINDER',
      title: 'Pengingat Harian Antrean Verifikasi (' + todayStr + ')',
      message: msg,
      entityType: 'SYSTEM',
      entityId: 'DIGEST-' + todayStr,
      periodId: (snapshot.activePeriod && snapshot.activePeriod.periodId) ? snapshot.activePeriod.periodId : '',
      dedupWindowMinutes: 1440
    });
    createdCount = res ? res.createdCount : 0;
  }

  // Simpan tanggal eksekusi ke CONFIG secara idempotent dan terlindung lock.
  try {
    var saveDigestConfig_ = function () {
      var ts = (typeof getWibTimestamp === 'function') ? getWibTimestamp() : new Date().toISOString();
      var existing = dbFindById(APP_SHEET_NAMES.CONFIG, MONITOR_DIGEST_CONFIG_KEY_, { useCache: false });
      if (existing) {
        dbUpdateRow(APP_SHEET_NAMES.CONFIG, MONITOR_DIGEST_CONFIG_KEY_, {
          config_value: todayStr,
          updated_at: ts,
          updated_by: 'SYSTEM_DIGEST'
        });
      } else {
        dbInsertRow(APP_SHEET_NAMES.CONFIG, {
          config_key: MONITOR_DIGEST_CONFIG_KEY_,
          config_value: todayStr,
          description: 'Tanggal eksekusi terakhir rekap pengingat in-app harian (opsional, idempotent).',
          updated_at: ts,
          updated_by: 'SYSTEM_DIGEST'
        });
      }
    };
    if (typeof withDbScriptLock === 'function') {
      withDbScriptLock(saveDigestConfig_);
    } else {
      saveDigestConfig_();
    }
  } catch (eCfg) {
    // Non-fatal
  }

  return {
    skipped: false,
    date: todayStr,
    revisionCount: revCount,
    belumAdaCount: belumCount,
    createdCount: createdCount,
    emailSent: false
  };
}
