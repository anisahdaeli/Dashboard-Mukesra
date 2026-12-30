/**
 * @fileoverview Pembuatan dan pembacaan Snapshot kondisi akhir periode pada PERIOD_SNAPSHOTS.
 *
 * Fase 8 — Period & History · Modul 8.3 (Snapshot dan Penguncian Periode)
 * Pemilik: Agent 10 — Period & History Engineer
 *
 * Prinsip arsitektur:
 * - Zero akses langsung ke SpreadsheetApp, DriveApp, CacheService, atau LockService.
 * - Snapshot bersifat non-PII (hanya agregat jumlah pegawai, layanan, dan capaian 6 tim).
 */

/**
 * Menghitung ringkasan metrik satu periode untuk snapshot maupun analitik bulanan.
 *
 * @param {string} periodId Format PRD-YYYY-MM.
 * @param {Object=} options { useCache?: boolean, preloadedByProcess?: Object, preloadedVerByRec?: Object }.
 * @return {Object}
 */
function computePeriodSummaryMetrics_(periodId, options) {
  var opts = (options && typeof options === 'object') ? options : {};
  var useCache = opts.useCache !== false;
  var coveredSet = null;
  if (periodId) {
    if (opts.exactDataPeriod === true || typeof resolveFilterDataPeriodIdSet_ !== 'function') {
      coveredSet = {};
      coveredSet[String(periodId)] = true;
    } else {
      coveredSet = resolveFilterDataPeriodIdSet_(periodId, useCache);
    }
  }
  var teamCodes = Object.keys(APP_VERIFIER_TEAMS).map(function (k) { return APP_VERIFIER_TEAMS[k]; });
  var processDefs = [
    { key: APP_PROCESS_TYPES.PENSIUN, sheet: APP_SHEET_NAMES.MASTER_PENSIUN },
    { key: APP_PROCESS_TYPES.MUTASI, sheet: APP_SHEET_NAMES.MASTER_MUTASI },
    { key: APP_PROCESS_TYPES.KP, sheet: APP_SHEET_NAMES.MASTER_KP }
  ];

  var verByRec = opts.preloadedVerByRec || null;
  if (!verByRec) {
    var allVer = dbFindAll(APP_SHEET_NAMES.VERIFICATION_RECORDS, { useCache: useCache });
    verByRec = {};
    for (var vi = 0; vi < allVer.length; vi++) {
      var vr = allVer[vi];
      if (!vr || !vr.record_id) continue;
      var rid = String(vr.record_id);
      if (!verByRec[rid]) verByRec[rid] = [];
      verByRec[rid].push(vr);
    }
  }

  var byTeam = {};
  for (var t = 0; t < teamCodes.length; t++) {
    byTeam[teamCodes[t]] = {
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

  var byProcess = {};
  var uniqueNipSet = {};
  var overall = {
    total: 0,
    finalCount: 0,
    activeCount: 0,
    readyFinalCount: 0,
    reopenedCount: 0,
    terverifikasi: 0,
    dalamProses: 0,
    belumDiverifikasi: 0,
    perluPerbaikan: 0,
    tidakBerlaku: 0,
    completionPercent: 0
  };

  for (var p = 0; p < processDefs.length; p++) {
    var pDef = processDefs[p];
    var sourceRows = (opts.preloadedByProcess && Array.isArray(opts.preloadedByProcess[pDef.key]))
      ? opts.preloadedByProcess[pDef.key]
      : dbFindAll(pDef.sheet, { useCache: useCache });

    var stats = {
      total: 0,
      finalCount: 0,
      activeCount: 0,
      readyFinalCount: 0,
      reopenedCount: 0,
      terverifikasi: 0,
      dalamProses: 0,
      belumDiverifikasi: 0,
      perluPerbaikan: 0,
      tidakBerlaku: 0,
      completionPercent: 0
    };

    for (var i = 0; i < sourceRows.length; i++) {
      var rec = sourceRows[i];
      if (!rec || String(rec.record_status || '').toUpperCase() === APP_RECORD_STATUS.VOID) continue;
      if (coveredSet && !coveredSet[String(rec.period_id || '')]) continue;

      stats.total += 1;
      overall.total += 1;
      if (rec.nip) uniqueNipSet[String(rec.nip).trim()] = true;

      var rSt = String(rec.record_status || APP_RECORD_STATUS.AKTIF).toUpperCase();
      if (rSt === APP_RECORD_STATUS.FINAL) {
        stats.finalCount += 1;
        overall.finalCount += 1;
      } else if (rSt === APP_RECORD_STATUS.SIAP_FINAL) {
        stats.readyFinalCount += 1;
        overall.readyFinalCount += 1;
      } else if (rSt === APP_RECORD_STATUS.REOPENED) {
        stats.reopenedCount += 1;
        overall.reopenedCount += 1;
      } else {
        stats.activeCount += 1;
        overall.activeCount += 1;
      }

      var vList = verByRec[String(rec.record_id)] || [];
      var progress = computeAggregateVerificationProgress_(vList);
      if (progress.derivedStatus === APP_DERIVED_VERIFICATION_STATUS.TERVERIFIKASI) {
        stats.terverifikasi += 1;
        overall.terverifikasi += 1;
      } else if (progress.derivedStatus === APP_DERIVED_VERIFICATION_STATUS.TIDAK_BERLAKU) {
        stats.tidakBerlaku += 1;
        overall.tidakBerlaku += 1;
      } else if (progress.derivedStatus === APP_DERIVED_VERIFICATION_STATUS.DALAM_PROSES) {
        stats.dalamProses += 1;
        overall.dalamProses += 1;
      } else if (progress.derivedStatus === APP_DERIVED_VERIFICATION_STATUS.PERLU_PERBAIKAN) {
        stats.perluPerbaikan += 1;
        overall.perluPerbaikan += 1;
      } else {
        stats.belumDiverifikasi += 1;
        overall.belumDiverifikasi += 1;
      }

      for (var vi = 0; vi < vList.length; vi++) {
        var vRow = vList[vi];
        var tc = String(vRow.team_code || '').toUpperCase();
        var tb = byTeam[tc];
        if (!tb) continue;
        tb.total += 1;
        var vds = (typeof normalizeVerificationStatusCode === 'function')
          ? normalizeVerificationStatusCode(vRow.derived_status)
          : String(vRow.derived_status || '').toUpperCase();
        if (vds === APP_DERIVED_VERIFICATION_STATUS.TERVERIFIKASI) tb.diunggah += 1;
        else if (vds === APP_DERIVED_VERIFICATION_STATUS.TIDAK_BERLAKU) tb.tidakDiterbitkan += 1;
        else if (vds === APP_DERIVED_VERIFICATION_STATUS.DALAM_PROSES) tb.dalamProses += 1;
        else if (vds === APP_DERIVED_VERIFICATION_STATUS.PERLU_PERBAIKAN) tb.perluPerbaikan += 1;
        else tb.belumAda += 1;
      }
    }

    var pDone = stats.terverifikasi + stats.tidakBerlaku;
    stats.completionPercent = stats.total > 0 ? Math.round((pDone / stats.total) * 100) : 0;
    byProcess[pDef.key] = stats;
  }

  var oDone = overall.terverifikasi + overall.tidakBerlaku;
  overall.completionPercent = overall.total > 0 ? Math.round((oDone / overall.total) * 100) : 0;

  for (var tk = 0; tk < teamCodes.length; tk++) {
    var tBucket = byTeam[teamCodes[tk]];
    var tDone = tBucket.diunggah + tBucket.tidakDiterbitkan;
    tBucket.completionPercent = tBucket.total > 0 ? Math.round((tDone / tBucket.total) * 100) : 0;
  }

  return {
    periodId: periodId,
    totalRecords: overall.total,
    uniqueNipCount: Object.keys(uniqueNipSet).length,
    overall: overall,
    byProcess: byProcess,
    byTeam: byTeam
  };
}

/**
 * Memformat baris PERIOD_SNAPSHOTS menjadi DTO lengkap dengan objek summary ter-parse.
 *
 * @param {Object} row
 * @return {Object}
 */
function formatPeriodSnapshotDto_(row) {
  var parsedSummary = {};
  try {
    parsedSummary = row.summary_json ? JSON.parse(String(row.summary_json)) : {};
  } catch (e) {
    parsedSummary = {};
  }
  return {
    snapshotId: String(row.snapshot_id || ''),
    snapshot_id: String(row.snapshot_id || ''),
    periodId: String(row.period_id || ''),
    period_id: String(row.period_id || ''),
    snapshotType: String(row.snapshot_type || 'CLOSE_SUMMARY'),
    processType: String(row.process_type || 'ALL'),
    totalRecords: Number(row.total_records) || 0,
    uniqueNipCount: Number(row.unique_nip_count) || 0,
    summary: parsedSummary,
    createdAt: String(row.created_at || ''),
    createdBy: String(row.created_by || '')
  };
}

/**
 * Membuat dan menyimpan snapshot kondisi akhir ke sheet PERIOD_SNAPSHOTS.
 * Dipanggil di dalam lock saat closePeriod dijalankan.
 *
 * @param {Object} periodRow Baris PERIODS.
 * @param {string=} snapshotType CLOSE_SUMMARY | MANUAL_BACKUP | TEAM_SUMMARY.
 * @param {string=} actorUsername Pelaku.
 * @param {string=} timestamp ISO WIB.
 * @return {Object} DTO snapshot tersimpan.
 */
function createPeriodSnapshotForClose_(periodRow, snapshotType, actorUsername, timestamp) {
  var pid = String(periodRow && periodRow.period_id ? periodRow.period_id : '');
  var summary = computePeriodSummaryMetrics_(pid, { useCache: false });
  var ts = timestamp || getWibTimestamp();
  var actor = actorUsername || 'SYSTEM';
  var type = String(snapshotType || 'CLOSE_SUMMARY').toUpperCase();

  var summaryPayload = {
    periodId: pid,
    label: String((periodRow && periodRow.label) || pid),
    quarter: String((periodRow && periodRow.quarter) || ''),
    semester: String((periodRow && periodRow.semester) || ''),
    capturedAt: ts,
    capturedBy: actor,
    totalRecords: summary.totalRecords,
    uniqueNipCount: summary.uniqueNipCount,
    overall: summary.overall,
    byProcess: summary.byProcess,
    byTeam: summary.byTeam
  };

  var inserted = dbInsertRowLocked(APP_SHEET_NAMES.PERIOD_SNAPSHOTS, {
    period_id: pid,
    snapshot_type: type,
    process_type: 'ALL',
    summary_json: JSON.stringify(summaryPayload),
    total_records: summary.totalRecords,
    unique_nip_count: summary.uniqueNipCount,
    created_at: ts,
    created_by: actor
  }, {
    entityType: DB_ENTITY_TYPES.SNAPSHOT,
    idOptions: { periodId: pid }
  });

  return formatPeriodSnapshotDto_(inserted.record);
}

/**
 * Handler: getPeriodSnapshots
 */
function handleGetPeriodSnapshots_(context) {
  var p = (context && context.payload) || {};
  var periodFilter = String(p.periodId || p.period_id || '').trim();
  var rows = dbFindAll(APP_SHEET_NAMES.PERIOD_SNAPSHOTS, { useCache: false });
  if (periodFilter) {
    rows = rows.filter(function (r) {
      return String(r.period_id || '') === periodFilter;
    });
  }
  rows.sort(function (a, b) {
    var cmp = String(b.created_at || '').localeCompare(String(a.created_at || ''));
    if (cmp !== 0) return cmp;
    return String(b.snapshot_id || '').localeCompare(String(a.snapshot_id || ''));
  });
  var items = rows.map(formatPeriodSnapshotDto_);
  return createApiSuccessResponse(
    { items: items, total: items.length },
    'Daftar snapshot periode berhasil diambil.',
    null,
    context.requestId
  );
}
