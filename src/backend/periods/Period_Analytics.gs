/**
 * @fileoverview Analisis lintas periode (Bulan, Triwulan T1–T4, Semester S1–S2, Tahun)
 * dan matriks riwayat verifikasi 6 tim per pegawai antar periode.
 *
 * Fase 8 — Period & History · Modul 8.4 (Analisis Lintas Periode)
 * Pemilik: Agent 10 — Period & History Engineer
 *
 * Prinsip arsitektur & keamanan:
 * - Zero akses langsung ke SpreadsheetApp, DriveApp, CacheService, atau LockService.
 * - Membedakan secara tegas: Posisi Akhir (endPosition), Pegawai Unik (uniqueEmployees),
 *   dan Aktivitas Verifikasi (verificationActivities).
 * - Endpoint publik getPublicPeriodAnalytics murni mengembalikan agregat statistik non-PII
 *   (tanpa NIP, nama, No. HP, tautan dokumen, atau catatan internal).
 */

/**
 * Menormalkan kode rentang waktu & memilih daftar period_id yang cocok.
 *
 * @param {Array<string>} allPeriodIds Daftar seluruh period_id yang diketahui (terdaftar + data).
 * @param {string} rawRangeType MONTH | QUARTER | SEMESTER | YEAR | ALL.
 * @param {number|string=} rawYear Tahun (mis. 2027).
 * @param {number|string=} rawValue Nilai rentang (PRD-YYYY-MM / 1–12 / Q1–Q4 / T1–T4 / S1–S2).
 * @return {{rangeType: string, year: ?number, value: string, label: string, periodIds: Array<string>}}
 */
function resolvePeriodFilterSet_(allPeriodIds, rawRangeType, rawYear, rawValue, rawStartPeriodId, rawEndPeriodId) {
  var rt = String(rawRangeType || 'ALL').trim().toUpperCase();
  if (rt === 'BULAN' || rt === 'BULANAN' || rt === 'MONTHLY') rt = 'MONTH';
  else if (rt === 'TRIWULAN' || rt === 'QUARTERLY') rt = 'QUARTER';
  else if (rt === 'SEMESTER' || rt === 'SEMESTERAN') rt = 'SEMESTER';
  else if (rt === 'TAHUN' || rt === 'TAHUNAN' || rt === 'YEARLY') rt = 'YEAR';
  else if (rt === 'KUSTOM' || rt === 'CUSTOM_RANGE' || rt === 'RANGE') rt = 'CUSTOM';
  else if (rt !== 'MONTH' && rt !== 'QUARTER' && rt !== 'SEMESTER' && rt !== 'YEAR' && rt !== 'CUSTOM') rt = 'ALL';

  var year = (rawYear !== undefined && rawYear !== null && String(rawYear).trim() !== '') ? Number(rawYear) : null;
  var val = String(rawValue !== undefined && rawValue !== null ? rawValue : '').trim().toUpperCase();
  var sorted = allPeriodIds.slice().sort();

  if (rt === 'CUSTOM') {
    var startPid = String(rawStartPeriodId || '').trim().toUpperCase();
    var endPid = String(rawEndPeriodId || '').trim().toUpperCase();
    if ((!startPid || !endPid) && val.indexOf('..') !== -1) {
      var parts = val.split('..');
      startPid = startPid || String(parts[0] || '').trim();
      endPid = endPid || String(parts[1] || '').trim();
    }
    var sm = startPid ? parseYearMonthFromPeriodId_(startPid) : null;
    var em = endPid ? parseYearMonthFromPeriodId_(endPid) : null;
    if (sm && em && startPid > endPid) {
      var tmpP = startPid; startPid = endPid; endPid = tmpP;
      var tmpM = sm; sm = em; em = tmpM;
    }
    var cMatched = (sm && em)
      ? sorted.filter(function (pid) { return pid >= startPid && pid <= endPid; })
      : sorted;
    var cLabel = (sm && em)
      ? ((PERIOD_MONTH_NAMES_ID_[sm.month - 1] || sm.month) + ' ' + sm.year + ' – ' + (PERIOD_MONTH_NAMES_ID_[em.month - 1] || em.month) + ' ' + em.year)
      : 'Rentang Kustom';
    return {
      rangeType: 'CUSTOM',
      year: (sm && em && sm.year === em.year) ? sm.year : null,
      value: (sm && em) ? (startPid + '..' + endPid) : '',
      startPeriodId: sm ? startPid : '',
      endPeriodId: em ? endPid : '',
      label: cLabel,
      isMultiYear: Boolean(sm && em && sm.year !== em.year),
      periodIds: cMatched
    };
  }

  if (rt === 'ALL') {
    var allMatched = year
      ? sorted.filter(function (pid) {
        var ym = parseYearMonthFromPeriodId_(pid);
        return ym ? ym.year === year : false;
      })
      : sorted;
    return {
      rangeType: 'ALL',
      year: year,
      value: '',
      label: year ? ('Semua Periode ' + year) : 'Semua Periode',
      isMultiYear: !year,
      periodIds: allMatched
    };
  }

  if (rt === 'MONTH') {
    var targetPid = '';
    if (APP_PATTERNS.PERIOD_ID.test(val)) {
      targetPid = val;
      var pm = parseYearMonthFromPeriodId_(val);
      if (pm) year = pm.year;
    } else if (year && /^\d{1,2}$/.test(val)) {
      var mn = Number(val);
      if (mn >= 1 && mn <= 12) targetPid = buildPeriodId(year, mn);
    }
    var mParsed = targetPid ? parseYearMonthFromPeriodId_(targetPid) : null;
    var mLabel = mParsed
      ? ((PERIOD_MONTH_NAMES_ID_[mParsed.month - 1] || mParsed.month) + ' ' + mParsed.year)
      : (targetPid || 'Bulan Tidak Valid');
    return {
      rangeType: 'MONTH',
      year: year,
      value: targetPid,
      label: mLabel,
      isMultiYear: false,
      periodIds: targetPid ? [targetPid] : []
    };
  }

  if (rt === 'QUARTER') {
    var qMatch = val.match(/^(?:Q|T)?([1-4])$/);
    var qNum = qMatch ? Number(qMatch[1]) : 1;
    var qCode = 'Q' + String(qNum);
    var qMonths = [(qNum - 1) * 3 + 1, (qNum - 1) * 3 + 2, (qNum - 1) * 3 + 3];
    var qMatched = sorted.filter(function (pid) {
      var ym = parseYearMonthFromPeriodId_(pid);
      if (!ym) return false;
      if (year && ym.year !== year) return false;
      return qMonths.indexOf(ym.month) !== -1;
    });
    return {
      rangeType: 'QUARTER',
      year: year,
      value: qCode,
      label: (PERIOD_QUARTER_LABELS_[qCode] || qCode) + (year ? (' ' + year) : ''),
      isMultiYear: !year,
      periodIds: qMatched
    };
  }

  if (rt === 'SEMESTER') {
    var sMatch = val.match(/^S?([1-2])$/);
    var sNum = sMatch ? Number(sMatch[1]) : 1;
    var sCode = 'S' + String(sNum);
    var sMatched = sorted.filter(function (pid) {
      var ym = parseYearMonthFromPeriodId_(pid);
      if (!ym) return false;
      if (year && ym.year !== year) return false;
      return sNum === 1 ? (ym.month <= 6) : (ym.month >= 7);
    });
    return {
      rangeType: 'SEMESTER',
      year: year,
      value: sCode,
      label: (PERIOD_SEMESTER_LABELS_[sCode] || sCode) + (year ? (' ' + year) : ''),
      isMultiYear: !year,
      periodIds: sMatched
    };
  }

  // YEAR
  var yNum = year || (val && /^\d{4}$/.test(val) ? Number(val) : null);
  var yMatched = sorted.filter(function (pid) {
    var ym = parseYearMonthFromPeriodId_(pid);
    if (!ym) return false;
    return yNum ? ym.year === yNum : true;
  });
  return {
    rangeType: 'YEAR',
    year: yNum,
    value: yNum ? String(yNum) : '',
    label: yNum ? ('Tahun ' + yNum) : 'Semua Tahun',
    isMultiYear: !yNum,
    periodIds: yMatched
  };
}

/**
 * Menghitung analitik lintas periode (agregat murni tanpa PII).
 *
 * @param {Object} payload { rangeType?, year?, value?, processType? }.
 * @param {Object=} options { includeActivities?: boolean, useCache?: boolean }.
 * @return {Object}
 */
function computeCrossPeriodAnalytics_(payload, options) {
  var p = (payload && typeof payload === 'object') ? payload : {};
  var opts = (options && typeof options === 'object') ? options : {};
  var useCache = opts.useCache !== false;
  var includeActivities = opts.includeActivities !== false;

  var rawProc = String(p.processType || p.process_type || 'ALL').trim().toUpperCase();
  var procFilter = (rawProc === APP_PROCESS_TYPES.PENSIUN || rawProc === APP_PROCESS_TYPES.MUTASI || rawProc === APP_PROCESS_TYPES.KP)
    ? rawProc
    : 'ALL';

  var registeredPeriods = dbFindAll(APP_SHEET_NAMES.PERIODS, { useCache: useCache });
  var periodMetaMap = {};
  var allIdSet = {};
  var yearSet = {};
  for (var rp = 0; rp < registeredPeriods.length; rp++) {
    var dto = formatPeriodDto_(registeredPeriods[rp]);
    if (!dto || !dto.periodId) continue;
    periodMetaMap[dto.periodId] = dto;
    allIdSet[dto.periodId] = true;
    if (dto.year) yearSet[dto.year] = true;
  }

  var snapshots = [];
  try {
    snapshots = dbFindAll(APP_SHEET_NAMES.PERIOD_SNAPSHOTS, { useCache: false });
  } catch (eSn) {
    snapshots = [];
  }
  var hasSnapshotByPeriod = {};
  for (var si = 0; si < snapshots.length; si++) {
    if (snapshots[si] && snapshots[si].period_id) {
      hasSnapshotByPeriod[String(snapshots[si].period_id)] = true;
    }
  }

  var nonVoid_ = function (r) {
    return r && String(r.record_status || '').toUpperCase() !== APP_RECORD_STATUS.VOID;
  };
  var rowsByProcess = {
    PENSIUN: dbFindAll(APP_SHEET_NAMES.MASTER_PENSIUN, { useCache: useCache }).filter(nonVoid_),
    MUTASI: dbFindAll(APP_SHEET_NAMES.MASTER_MUTASI, { useCache: useCache }).filter(nonVoid_),
    KP: dbFindAll(APP_SHEET_NAMES.MASTER_KP, { useCache: useCache }).filter(nonVoid_)
  };
  var activeProcesses = procFilter === 'ALL'
    ? [APP_PROCESS_TYPES.PENSIUN, APP_PROCESS_TYPES.MUTASI, APP_PROCESS_TYPES.KP]
    : [procFilter];

  for (var ap = 0; ap < activeProcesses.length; ap++) {
    var pRows = rowsByProcess[activeProcesses[ap]] || [];
    for (var ri = 0; ri < pRows.length; ri++) {
      var pid = String(pRows[ri].period_id || '').trim();
      if (!pid || !APP_PATTERNS.PERIOD_ID.test(pid)) continue;
      allIdSet[pid] = true;
      var ym = parseYearMonthFromPeriodId_(pid);
      if (ym) yearSet[ym.year] = true;
    }
  }

  var allPeriodIds = Object.keys(allIdSet).sort();
  var availableYears = Object.keys(yearSet).map(Number).sort(function (a, b) { return b - a; });
  var range = resolvePeriodFilterSet_(
    allPeriodIds,
    p.rangeType || p.range_type,
    p.year,
    p.value,
    p.startPeriodId || p.start_period_id,
    p.endPeriodId || p.end_period_id
  );
  var selectedSet = {};
  for (var sp = 0; sp < range.periodIds.length; sp++) {
    selectedSet[range.periodIds[sp]] = true;
  }

  var allVer = dbFindAll(APP_SHEET_NAMES.VERIFICATION_RECORDS, { useCache: useCache });
  var verByRec = {};
  for (var vi = 0; vi < allVer.length; vi++) {
    var vr = allVer[vi];
    if (!vr || !vr.record_id) continue;
    var rid = String(vr.record_id);
    if (!verByRec[rid]) verByRec[rid] = [];
    verByRec[rid].push(vr);
  }

  var teamCodes = Object.keys(APP_VERIFIER_TEAMS).map(function (k) { return APP_VERIFIER_TEAMS[k]; });
  var endTeam = {};
  for (var t = 0; t < teamCodes.length; t++) {
    endTeam[teamCodes[t]] = {
      teamCode: teamCodes[t],
      total: 0,
      diunggah: 0,
      dalamProses: 0,
      belumAda: 0,
      tidakDiterbitkan: 0,
      perluPerbaikan: 0,
      completionPercent: 0
    };
  }
  var endProcess = {
    PENSIUN: { total: 0, finalCount: 0, terverifikasi: 0, dalamProses: 0, belumDiverifikasi: 0, perluPerbaikan: 0, tidakBerlaku: 0, completionPercent: 0 },
    MUTASI: { total: 0, finalCount: 0, terverifikasi: 0, dalamProses: 0, belumDiverifikasi: 0, perluPerbaikan: 0, tidakBerlaku: 0, completionPercent: 0 },
    KP: { total: 0, finalCount: 0, terverifikasi: 0, dalamProses: 0, belumDiverifikasi: 0, perluPerbaikan: 0, tidakBerlaku: 0, completionPercent: 0 }
  };
  var endPosition = {
    totalRecords: 0,
    finalCount: 0,
    terverifikasi: 0,
    dalamProses: 0,
    belumDiverifikasi: 0,
    perluPerbaikan: 0,
    tidakBerlaku: 0,
    completionPercent: 0,
    byProcess: endProcess,
    byTeam: endTeam
  };

  var uniqueAllSet = {};
  var uniqueByProcess = { PENSIUN: {}, MUTASI: {}, KP: {} };
  var latestByNip = {};

  var filteredByProcess = {
    PENSIUN: procFilter === 'ALL' || procFilter === 'PENSIUN' ? rowsByProcess.PENSIUN : [],
    MUTASI: procFilter === 'ALL' || procFilter === 'MUTASI' ? rowsByProcess.MUTASI : [],
    KP: procFilter === 'ALL' || procFilter === 'KP' ? rowsByProcess.KP : []
  };

  var monthlySeries = range.periodIds.map(function (pid) {
    var metrics = computePeriodSummaryMetrics_(pid, {
      useCache: useCache,
      exactDataPeriod: true,
      preloadedByProcess: filteredByProcess,
      preloadedVerByRec: verByRec
    });
    var ym = parseYearMonthFromPeriodId_(pid);
    var meta = periodMetaMap[pid] || (ym ? computePeriodHierarchyMeta_(ym.year, ym.month) : null);

    // Akumulasi endPosition & pegawai unik.
    endPosition.totalRecords += metrics.overall.total;
    endPosition.finalCount += metrics.overall.finalCount;
    endPosition.terverifikasi += metrics.overall.terverifikasi;
    endPosition.dalamProses += metrics.overall.dalamProses;
    endPosition.belumDiverifikasi += metrics.overall.belumDiverifikasi;
    endPosition.perluPerbaikan += metrics.overall.perluPerbaikan;
    endPosition.tidakBerlaku += metrics.overall.tidakBerlaku;

    for (var pk = 0; pk < activeProcesses.length; pk++) {
      var pKey = activeProcesses[pk];
      var pmSrc = metrics.byProcess[pKey];
      var pmDst = endProcess[pKey];
      pmDst.total += pmSrc.total;
      pmDst.finalCount += pmSrc.finalCount;
      pmDst.terverifikasi += pmSrc.terverifikasi;
      pmDst.dalamProses += pmSrc.dalamProses;
      pmDst.belumDiverifikasi += pmSrc.belumDiverifikasi;
      pmDst.perluPerbaikan += pmSrc.perluPerbaikan;
      pmDst.tidakBerlaku += pmSrc.tidakBerlaku;

      var procRows = filteredByProcess[pKey] || [];
      for (var pr = 0; pr < procRows.length; pr++) {
        var r = procRows[pr];
        if (String(r.period_id || '') !== pid) continue;
        var nipKey = String(r.nip || '').trim();
        if (!nipKey) continue;
        uniqueAllSet[nipKey] = true;
        uniqueByProcess[pKey][nipKey] = true;
        var prog = computeAggregateVerificationProgress_(verByRec[String(r.record_id)] || []);
        var prev = latestByNip[nipKey];
        if (!prev || pid >= prev.periodId) {
          latestByNip[nipKey] = { periodId: pid, derivedStatus: prog.derivedStatus };
        }
      }
    }

    for (var tk = 0; tk < teamCodes.length; tk++) {
      var tc = teamCodes[tk];
      var tmSrc = metrics.byTeam[tc];
      var tmDst = endTeam[tc];
      tmDst.total += tmSrc.total;
      tmDst.diunggah += tmSrc.diunggah;
      tmDst.dalamProses += tmSrc.dalamProses;
      tmDst.belumAda += tmSrc.belumAda;
      tmDst.tidakDiterbitkan += tmSrc.tidakDiterbitkan;
      tmDst.perluPerbaikan += tmSrc.perluPerbaikan;
    }

    return {
      periodId: pid,
      label: meta ? meta.label : pid,
      year: meta ? meta.year : (ym ? ym.year : 0),
      month: meta ? meta.month : (ym ? ym.month : 0),
      quarter: meta ? meta.quarter : '',
      semester: meta ? meta.semester : '',
      periodStatus: periodMetaMap[pid] ? periodMetaMap[pid].periodStatus : 'BELUM_TERDAFTAR',
      statusLabel: periodMetaMap[pid] ? periodMetaMap[pid].statusLabel : 'Belum Terdaftar',
      hasSnapshot: Boolean(hasSnapshotByPeriod[pid]),
      totalRecords: metrics.totalRecords,
      uniqueNipCount: metrics.uniqueNipCount,
      finalCount: metrics.overall.finalCount,
      terverifikasi: metrics.overall.terverifikasi,
      dalamProses: metrics.overall.dalamProses,
      belumDiverifikasi: metrics.overall.belumDiverifikasi,
      perluPerbaikan: metrics.overall.perluPerbaikan,
      tidakBerlaku: metrics.overall.tidakBerlaku,
      completionPercent: metrics.overall.completionPercent,
      byProcess: metrics.byProcess,
      byTeam: metrics.byTeam
    };
  });

  var endDone = endPosition.terverifikasi + endPosition.tidakBerlaku;
  endPosition.completionPercent = endPosition.totalRecords > 0
    ? Math.round((endDone / endPosition.totalRecords) * 100)
    : 0;
  ['PENSIUN', 'MUTASI', 'KP'].forEach(function (k) {
    var bp = endProcess[k];
    bp.completionPercent = bp.total > 0 ? Math.round(((bp.terverifikasi + bp.tidakBerlaku) / bp.total) * 100) : 0;
  });
  for (var tIdx = 0; tIdx < teamCodes.length; tIdx++) {
    var tb = endTeam[teamCodes[tIdx]];
    tb.completionPercent = tb.total > 0 ? Math.round(((tb.diunggah + tb.tidakDiterbitkan) / tb.total) * 100) : 0;
  }

  var uniqueStatusBreakdown = {
    terverifikasi: 0,
    dalamProses: 0,
    belumDiverifikasi: 0,
    perluPerbaikan: 0,
    tidakBerlaku: 0
  };
  var uniqueKeys = Object.keys(latestByNip);
  for (var uk = 0; uk < uniqueKeys.length; uk++) {
    var uds = latestByNip[uniqueKeys[uk]].derivedStatus;
    if (uds === APP_DERIVED_VERIFICATION_STATUS.TERVERIFIKASI) uniqueStatusBreakdown.terverifikasi += 1;
    else if (uds === APP_DERIVED_VERIFICATION_STATUS.TIDAK_BERLAKU) uniqueStatusBreakdown.tidakBerlaku += 1;
    else if (uds === APP_DERIVED_VERIFICATION_STATUS.DALAM_PROSES) uniqueStatusBreakdown.dalamProses += 1;
    else if (uds === APP_DERIVED_VERIFICATION_STATUS.PERLU_PERBAIKAN) uniqueStatusBreakdown.perluPerbaikan += 1;
    else uniqueStatusBreakdown.belumDiverifikasi += 1;
  }

  var verificationActivities = {
    totalActivities: 0,
    verifiedEventsCount: 0,
    byActionType: {},
    byTeam: {}
  };
  if (includeActivities) {
    try {
      var auditRows = dbFindAll(APP_SHEET_NAMES.AUDIT_LOG, { useCache: false });
      var verActionSet = {
        VERIFY_UPDATE: true,
        UPLOAD_DOCUMENT: true,
        REPLACE_DOCUMENT: true,
        REGISTER_DOCUMENT_LINK: true,
        REQUEST_REVISION: true,
        RESUBMIT_VERIFICATION: true,
        FINALIZE_RECORD: true,
        REOPEN_RECORD: true
      };
      for (var ai = 0; ai < auditRows.length; ai++) {
        var ar = auditRows[ai];
        if (!ar) continue;
        var aType = String(ar.action_type || '').toUpperCase();
        if (!verActionSet[aType]) continue;
        var aPid = String(ar.period_id || '').trim();
        if (aPid && !selectedSet[aPid]) continue;
        if (!aPid && range.rangeType !== 'ALL') continue;
        var aProc = String(ar.process_type || '').toUpperCase();
        if (procFilter !== 'ALL' && aProc && aProc !== procFilter) continue;

        verificationActivities.totalActivities += 1;
        verificationActivities.byActionType[aType] = (verificationActivities.byActionType[aType] || 0) + 1;
        if (aType === 'VERIFY_UPDATE' || aType === 'RESUBMIT_VERIFICATION' || aType === 'FINALIZE_RECORD') {
          verificationActivities.verifiedEventsCount += 1;
        }
        var fName = String(ar.field_name || '').toUpperCase();
        if (APP_VERIFIER_TEAMS[fName]) {
          verificationActivities.byTeam[fName] = (verificationActivities.byTeam[fName] || 0) + 1;
        }
      }
    } catch (eAud) {
      // Abaikan jika audit log tidak tersedia pada mock minimal.
    }
  }

  var availablePeriods = allPeriodIds.slice().sort(function (a, b) {
    return b.localeCompare(a);
  }).map(function (pid) {
    var ym = parseYearMonthFromPeriodId_(pid);
    var m = periodMetaMap[pid] || (ym ? computePeriodHierarchyMeta_(ym.year, ym.month) : null);
    return {
      periodId: pid,
      year: m ? m.year : 0,
      month: m ? m.month : 0,
      quarter: m ? m.quarter : '',
      semester: m ? m.semester : '',
      label: m ? m.label : pid,
      periodStatus: periodMetaMap[pid] ? periodMetaMap[pid].periodStatus : 'BELUM_TERDAFTAR',
      statusLabel: periodMetaMap[pid] ? periodMetaMap[pid].statusLabel : 'Belum Terdaftar'
    };
  });

  return {
    range: range,
    processType: procFilter,
    availableYears: availableYears,
    availablePeriods: availablePeriods,
    endPosition: endPosition,
    uniqueEmployees: {
      totalUniqueNip: uniqueKeys.length,
      byProcessUniqueNip: {
        PENSIUN: Object.keys(uniqueByProcess.PENSIUN).length,
        MUTASI: Object.keys(uniqueByProcess.MUTASI).length,
        KP: Object.keys(uniqueByProcess.KP).length
      },
      latestStatusBreakdown: uniqueStatusBreakdown
    },
    verificationActivities: verificationActivities,
    monthlySeries: monthlySeries
  };
}

/**
 * Handler: getPeriodAnalytics (terautentikasi).
 */
function handleGetPeriodAnalytics_(context) {
  var p = (context && context.payload) || {};
  var data = computeCrossPeriodAnalytics_(p, {
    useCache: p.forceRefresh !== true,
    includeActivities: true
  });
  return createApiSuccessResponse(data, 'Analisis lintas periode berhasil dimuat.', null, context.requestId);
}

/**
 * Handler publik: getPublicPeriodAnalytics (murni agregat statistik, zero PII).
 */
function handleGetPublicPeriodAnalytics_(context) {
  var p = (context && context.payload) || {};
  var data = computeCrossPeriodAnalytics_(p, {
    useCache: p.forceRefresh !== true,
    includeActivities: false
  });
  return createApiSuccessResponse(
    {
      publicMode: true,
      range: data.range,
      processType: data.processType,
      availableYears: data.availableYears,
      availablePeriods: data.availablePeriods,
      endPosition: data.endPosition,
      uniqueEmployees: data.uniqueEmployees,
      monthlySeries: data.monthlySeries
    },
    'Rekap agregat lintas periode publik berhasil dimuat.',
    null,
    context.requestId
  );
}

/**
 * Membangun matriks riwayat perkembangan 6 tim pegawai lintas periode (untuk Detail Pegawai 360°).
 *
 * @param {string} nip NIP 18 digit.
 * @param {string=} processTypeFilter Opsional PENSIUN | MUTASI | KP.
 * @return {Array<Object>}
 */
function buildEmployeePeriodHistoryMatrix_(nip, processTypeFilter) {
  var cleanNip = String(nip || '').trim();
  if (!cleanNip) return [];
  var procFilter = String(processTypeFilter || '').trim().toUpperCase();

  var periods = dbFindAll(APP_SHEET_NAMES.PERIODS, { useCache: true });
  var periodMap = {};
  for (var i = 0; i < periods.length; i++) {
    var dto = formatPeriodDto_(periods[i]);
    if (dto && dto.periodId) periodMap[dto.periodId] = dto;
  }

  var defs = [
    { type: APP_PROCESS_TYPES.PENSIUN, sheet: APP_SHEET_NAMES.MASTER_PENSIUN },
    { type: APP_PROCESS_TYPES.MUTASI, sheet: APP_SHEET_NAMES.MASTER_MUTASI },
    { type: APP_PROCESS_TYPES.KP, sheet: APP_SHEET_NAMES.MASTER_KP }
  ];
  var teamCodes = Object.keys(APP_VERIFIER_TEAMS).map(function (k) { return APP_VERIFIER_TEAMS[k]; });
  var matrix = [];

  for (var d = 0; d < defs.length; d++) {
    if (procFilter && procFilter !== 'ALL' && defs[d].type !== procFilter) continue;
    var rows = dbFindByField(defs[d].sheet, 'nip', cleanNip, { useCache: false }).filter(function (r) {
      return r && String(r.record_status || '').toUpperCase() !== APP_RECORD_STATUS.VOID;
    });
    if (!rows.length) continue;

    var joined = (typeof joinProcessRecordsWithVerifications_ === 'function')
      ? joinProcessRecordsWithVerifications_(rows, defs[d].type, { useCache: false })
      : rows;

    for (var j = 0; j < joined.length; j++) {
      var rec = joined[j];
      var pid = String(rec.period_id || '');
      var ym = parseYearMonthFromPeriodId_(pid);
      var pMeta = periodMap[pid] || (ym ? computePeriodHierarchyMeta_(ym.year, ym.month) : null);
      var teamsOut = {};
      var verMap = rec.verifications || {};

      for (var t = 0; t < teamCodes.length; t++) {
        var tc = teamCodes[t];
        var tv = verMap[tc] || {};
        var rawDs = String(tv.derivedStatus || APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI).toUpperCase();
        var normDs = (typeof normalizeVerificationStatusCode === 'function')
          ? normalizeVerificationStatusCode(rawDs)
          : rawDs;
        var finalDs = normDs || APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI;
        teamsOut[tc] = {
          teamCode: tc,
          derivedStatus: finalDs,
          statusLabel: (typeof APP_VERIFICATION_STATUS_LABELS === 'object' && APP_VERIFICATION_STATUS_LABELS[finalDs])
            ? APP_VERIFICATION_STATUS_LABELS[finalDs]
            : finalDs,
          fulfillmentMethod: String(tv.fulfillmentMethod || ''),
          isChecked: tv.isChecked === true,
          verifiedAt: String(tv.verifiedAt || '')
        };
      }

      matrix.push({
        recordId: String(rec.record_id || ''),
        processType: defs[d].type,
        periodId: pid,
        periodLabel: pMeta ? pMeta.label : pid,
        quarter: pMeta ? pMeta.quarter : '',
        semester: pMeta ? pMeta.semester : '',
        periodStatus: periodMap[pid] ? periodMap[pid].periodStatus : 'BELUM_TERDAFTAR',
        periodStatusLabel: periodMap[pid] ? periodMap[pid].statusLabel : 'Belum Terdaftar',
        recordStatus: String(rec.record_status || APP_RECORD_STATUS.AKTIF),
        derivedStatus: String(rec.derived_status || APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI),
        sourceRecordId: String(rec.source_record_id || ''),
        dataSource: String(rec.data_source || ''),
        verificationProgress: rec.verificationProgress || {
          completedCount: 0,
          totalTeams: teamCodes.length,
          completionPercent: 0
        },
        teams: teamsOut
      });
    }
  }

  matrix.sort(function (a, b) {
    var cmp = String(a.periodId || '').localeCompare(String(b.periodId || ''));
    if (cmp !== 0) return cmp;
    return String(a.processType || '').localeCompare(String(b.processType || ''));
  });
  return matrix;
}

/**
 * Handler: getEmployeePeriodHistory (riwayat lintas periode per NIP untuk Detail 360°).
 */
function handleGetEmployeePeriodHistory_(context) {
  var p = (context && context.payload) || {};
  var nip = assertValidOrThrow(validateNip(p.nip, 'nip'));
  var matrix = buildEmployeePeriodHistoryMatrix_(nip, p.processType || p.process_type);
  return createApiSuccessResponse(
    {
      nip: nip,
      items: matrix,
      total: matrix.length
    },
    'Riwayat periode pegawai berhasil diambil.',
    null,
    context.requestId
  );
}
