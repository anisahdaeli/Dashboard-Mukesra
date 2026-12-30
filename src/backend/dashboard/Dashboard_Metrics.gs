/**
 * @fileoverview Perhitungan KPI, statistik capaian 6 tim, perbandingan 3 layanan,
 * tren bulanan, sorotan perhatian cepat, serta slot SLA feature-flagged (OPEN-05-SLA).
 *
 * Fase 9 — Dashboard & Reporting · Modul 9.1 (KPI dan Perhitungan Statistik)
 * Pemilik: Agent 11 — Dashboard Analytics Engineer
 *
 * Catatan penting:
 * - Zero akses langsung ke SpreadsheetApp, DriveApp, CacheService, atau LockService.
 * - Basis satuan 5 Kartu KPI = jumlah baris layanan/pegawai (cocok 100% dengan tabel drill-down).
 * - Basis satuan Grafik 6 Tim = slot dokumen per tim (6 x jumlah baris).
 * - OPEN-05-SLA: dilarang menetapkan ambang hari SLA hardcoded; nonaktif default jika CONFIG kosong.
 */

/**
 * Membaca konfigurasi opsional SLA_DAYS_BEFORE_TMT dari sheet CONFIG.
 * @return {{enabled: boolean, configKey: string, openDecision: string, thresholdDays: ?number, overdueCount: ?number, statusLabel: string}}
 */
function evaluateOptionalSlaConfig_(rows) {
  var rawVal = '';
  try {
    var cfg = dbFindById(APP_SHEET_NAMES.CONFIG, 'SLA_DAYS_BEFORE_TMT', { useCache: true });
    if (cfg && cfg.config_value !== undefined && cfg.config_value !== null) {
      rawVal = String(cfg.config_value).trim();
    }
  } catch (eCfg) {
    rawVal = '';
  }

  if (!rawVal || !/^\d+$/.test(rawVal) || Number(rawVal) <= 0) {
    return {
      enabled: false,
      configKey: 'SLA_DAYS_BEFORE_TMT',
      openDecision: 'OPEN-05-SLA',
      thresholdDays: null,
      overdueCount: null,
      statusLabel: 'Menunggu keputusan bisnis (OPEN-05-SLA)'
    };
  }

  // Aktif hanya bila admin/mentor telah menetapkan ambang hari resmi di CONFIG.SLA_DAYS_BEFORE_TMT.
  var thresholdDays = Number(rawVal);
  var nowMs = Date.now();
  var overdueCount = 0;
  var list = Array.isArray(rows) ? rows : [];
  for (var i = 0; i < list.length; i++) {
    var r = list[i];
    if (!r) continue;
    var ds = String(r.derived_status || '').toUpperCase();
    var rs = String(r.record_status || '').toUpperCase();
    if (ds === APP_DERIVED_VERIFICATION_STATUS.TERVERIFIKASI
      || ds === APP_DERIVED_VERIFICATION_STATUS.TIDAK_BERLAKU
      || rs === APP_RECORD_STATUS.FINAL) {
      continue;
    }
    var tmtRaw = String(r.tmt_pensiun || r.tmt_mutasi || r.tmt_kp || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tmtRaw)) continue;
    var tmtMs = Date.parse(tmtRaw + 'T00:00:00+07:00');
    if (!isFinite(tmtMs)) continue;
    var diffDays = Math.floor((tmtMs - nowMs) / 86400000);
    if (diffDays < thresholdDays) {
      overdueCount += 1;
    }
  }

  return {
    enabled: true,
    configKey: 'SLA_DAYS_BEFORE_TMT',
    openDecision: 'OPEN-05-SLA',
    thresholdDays: thresholdDays,
    overdueCount: overdueCount,
    statusLabel: 'Target H-' + thresholdDays + ' sebelum TMT (aktif dari CONFIG)'
  };
}

/**
 * Membangun kunci cache ringkas yang deterministik untuk metrik dashboard.
 * @param {Object} params
 * @param {boolean} publicMode
 * @return {string}
 */
function buildDashboardMetricsCacheKey_(params, publicMode) {
  var p = (params && typeof params === 'object') ? params : {};
  var f = (p.filters && typeof p.filters === 'object') ? p.filters : {};
  return [
    publicMode ? 'PUB' : 'AUTH',
    String(p.periodId || p.period_id || ''),
    String(p.rangeType || ''),
    String(p.year || ''),
    String(p.value || ''),
    String(p.startPeriodId || ''),
    String(p.endPeriodId || ''),
    String(p.processType || 'ALL').toUpperCase(),
    p.useActiveDefault === true ? 'DEF1' : 'DEF0',
    String(p.search || '').trim().toLowerCase(),
    JSON.stringify({
      ds: f.derivedStatus || f.derived_status || '',
      rs: f.recordStatus || f.record_status || '',
      ts: f.teamStatus || f.team_status || '',
      sc: f.teamScope || f.team_scope || '',
      tc: f.teamCodes || f.team_codes || [],
      lk: f.lksdm || '',
      uk: f.unitKerja || f.unit_kerja || ''
    })
  ].join('|');
}

/**
 * Menghitung metrik terpadu Dashboard Utama, Grafik 6 Tim, Tren Bulanan, & Laporan.
 * Hasil dicache melalui dbReadVersionedMetricsCache sehingga otomatis terinvalidasi
 * saat data_version atau Periode Kerja Aktif berubah.
 *
 * @param {Object=} params
 * @param {Object=} options { useCache?: boolean, publicMode?: boolean, preAggregated?: Object }
 * @return {Object}
 */
function computeUnifiedDashboardMetrics_(params, options) {
  var opts = (options && typeof options === 'object') ? options : {};
  var useCache = opts.useCache !== false;
  var publicMode = opts.publicMode === true;
  var cacheKey = buildDashboardMetricsCacheKey_(params, publicMode);

  if (useCache && !opts.preAggregated && typeof dbReadVersionedMetricsCache === 'function') {
    var cached = dbReadVersionedMetricsCache('DASH_METRICS', cacheKey);
    if (cached && cached.kpi && cached.byTeam) {
      return cached;
    }
  }

  var agg = opts.preAggregated || aggregateOperationalDataset_(params, {
    useCache: useCache,
    publicMode: publicMode
  });

  var monthNames = (typeof PERIOD_MONTH_NAMES_ID_ !== 'undefined')
    ? PERIOD_MONTH_NAMES_ID_
    : ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

  var byTeam = {};
  for (var t = 0; t < DASH_CANONICAL_TEAM_ORDER_.length; t++) {
    var tc = DASH_CANONICAL_TEAM_ORDER_[t];
    byTeam[tc] = {
      teamCode: tc,
      teamLabel: DASH_TEAM_LABELS_[tc] || tc,
      docLabel: DASH_TEAM_DOC_LABELS_[tc] || '',
      total: 0,
      diunggah: 0,
      dalamProses: 0,
      perluPerbaikan: 0,
      belumAda: 0,
      tidakDiterbitkan: 0,
      completedCount: 0,
      pendingCount: 0,
      completionPercent: 0
    };
  }

  var byProcess = {};
  var uniqueAllSet = {};
  var lockStatus = {
    aktif: 0,
    siapFinal: 0,
    final: 0,
    reopened: 0,
    activeTotal: 0,
    finalPercent: 0
  };
  var kpi = {
    totalPensiun: 0,
    totalMutasi: 0,
    totalKp: 0,
    totalAll: 0,
    uniqueNipCount: 0,
    uniqueByProcess: { PENSIUN: 0, MUTASI: 0, KP: 0 },
    terverifikasi: 0,
    dalamProses: 0,
    perluPerbaikan: 0,
    belumDiverifikasi: 0,
    tidakBerlaku: 0,
    completedRecords: 0,
    completionPercent: 0,
    lockStatus: lockStatus
  };

  var monthlyMap = {};
  var totalTeamRevisionSlots = 0;
  var totalTeamMissingSlots = 0;
  var processKeys = ['PENSIUN', 'MUTASI', 'KP'];

  for (var pIdx = 0; pIdx < processKeys.length; pIdx++) {
    var pKey = processKeys[pIdx];
    var list = (agg.joinedByProcess && agg.joinedByProcess[pKey]) || [];
    var pUniqueSet = {};
    var pStat = {
      processType: pKey,
      total: list.length,
      uniqueNipCount: 0,
      terverifikasi: 0,
      dalamProses: 0,
      perluPerbaikan: 0,
      belumDiverifikasi: 0,
      tidakBerlaku: 0,
      finalCount: 0,
      readyFinalCount: 0,
      activeCount: 0,
      reopenedCount: 0,
      completedRecords: 0,
      completionPercent: 0
    };

    for (var i = 0; i < list.length; i++) {
      var rec = list[i];
      kpi.totalAll += 1;
      if (pKey === 'PENSIUN') kpi.totalPensiun += 1;
      else if (pKey === 'MUTASI') kpi.totalMutasi += 1;
      else kpi.totalKp += 1;

      var nipStr = String(rec.nip || '').trim();
      if (nipStr) {
        uniqueAllSet[nipStr] = true;
        pUniqueSet[nipStr] = true;
      }

      var rs = String(rec.record_status || APP_RECORD_STATUS.AKTIF).toUpperCase();
      if (rs === APP_RECORD_STATUS.FINAL) {
        pStat.finalCount += 1;
        lockStatus.final += 1;
      } else if (rs === APP_RECORD_STATUS.SIAP_FINAL) {
        pStat.readyFinalCount += 1;
        lockStatus.siapFinal += 1;
      } else if (rs === APP_RECORD_STATUS.REOPENED) {
        pStat.reopenedCount += 1;
        lockStatus.reopened += 1;
      } else {
        pStat.activeCount += 1;
        lockStatus.aktif += 1;
      }

      var ds = dashNormalizeStatusCode_(rec.derived_status) || APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI;
      var isRecordDone = false;
      if (ds === APP_DERIVED_VERIFICATION_STATUS.TERVERIFIKASI) {
        pStat.terverifikasi += 1;
        kpi.terverifikasi += 1;
        isRecordDone = true;
      } else if (ds === APP_DERIVED_VERIFICATION_STATUS.TIDAK_BERLAKU) {
        pStat.tidakBerlaku += 1;
        kpi.tidakBerlaku += 1;
        isRecordDone = true;
      } else if (ds === APP_DERIVED_VERIFICATION_STATUS.DALAM_PROSES) {
        pStat.dalamProses += 1;
        kpi.dalamProses += 1;
      } else if (ds === APP_DERIVED_VERIFICATION_STATUS.PERLU_PERBAIKAN) {
        pStat.perluPerbaikan += 1;
        kpi.perluPerbaikan += 1;
      } else {
        pStat.belumDiverifikasi += 1;
        kpi.belumDiverifikasi += 1;
      }

      // Agregasi tren bulanan kronologis per period_id data (PRD-YYYY-MM).
      var mPid = String(rec.period_id || '').trim();
      if (mPid) {
        if (!monthlyMap[mPid]) {
          var mMatch = mPid.match(/^PRD-(\d{4})-(0[1-9]|1[0-2])$/);
          monthlyMap[mPid] = {
            periodId: mPid,
            label: mMatch ? (monthNames[Number(mMatch[2]) - 1] + ' ' + mMatch[1]) : mPid,
            totalRecords: 0,
            completedRecords: 0,
            completionPercent: 0,
            pensiun: 0,
            mutasi: 0,
            kp: 0
          };
        }
        var mBucket = monthlyMap[mPid];
        mBucket.totalRecords += 1;
        if (isRecordDone) mBucket.completedRecords += 1;
        if (pKey === 'PENSIUN') mBucket.pensiun += 1;
        else if (pKey === 'MUTASI') mBucket.mutasi += 1;
        else mBucket.kp += 1;
      }

      // Agregasi slot dokumen 6 tim dari derived_status aktual (bukan pointer dokumen background).
      var verMap = (rec.verifications && typeof rec.verifications === 'object') ? rec.verifications : {};
      for (var ti = 0; ti < DASH_CANONICAL_TEAM_ORDER_.length; ti++) {
        var teamKey = DASH_CANONICAL_TEAM_ORDER_[ti];
        var tv = verMap[teamKey];
        if (!tv) continue;
        var tb = byTeam[teamKey];
        tb.total += 1;
        var tds = dashNormalizeStatusCode_(tv.derivedStatus) || APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI;
        if (tds === APP_DERIVED_VERIFICATION_STATUS.TERVERIFIKASI) {
          tb.diunggah += 1;
        } else if (tds === APP_DERIVED_VERIFICATION_STATUS.TIDAK_BERLAKU) {
          tb.tidakDiterbitkan += 1;
        } else if (tds === APP_DERIVED_VERIFICATION_STATUS.DALAM_PROSES) {
          tb.dalamProses += 1;
        } else if (tds === APP_DERIVED_VERIFICATION_STATUS.PERLU_PERBAIKAN) {
          tb.perluPerbaikan += 1;
          totalTeamRevisionSlots += 1;
        } else {
          tb.belumAda += 1;
          totalTeamMissingSlots += 1;
        }
      }
    }

    pStat.uniqueNipCount = Object.keys(pUniqueSet).length;
    pStat.completedRecords = pStat.terverifikasi + pStat.tidakBerlaku;
    pStat.completionPercent = pStat.total > 0 ? Math.round((pStat.completedRecords / pStat.total) * 100) : 0;
    byProcess[pKey] = pStat;
    kpi.uniqueByProcess[pKey] = pStat.uniqueNipCount;
  }

  kpi.uniqueNipCount = publicMode ? 0 : Object.keys(uniqueAllSet).length;
  kpi.completedRecords = kpi.terverifikasi + kpi.tidakBerlaku;
  kpi.completionPercent = kpi.totalAll > 0 ? Math.round((kpi.completedRecords / kpi.totalAll) * 100) : 0;
  lockStatus.activeTotal = lockStatus.aktif + lockStatus.siapFinal + lockStatus.reopened;
  lockStatus.finalPercent = kpi.totalAll > 0 ? Math.round((lockStatus.final / kpi.totalAll) * 100) : 0;
  kpi.lockStatus = lockStatus;

  var teamRanking = [];
  for (var tk = 0; tk < DASH_CANONICAL_TEAM_ORDER_.length; tk++) {
    var b = byTeam[DASH_CANONICAL_TEAM_ORDER_[tk]];
    b.completedCount = b.diunggah + b.tidakDiterbitkan;
    b.pendingCount = b.dalamProses + b.perluPerbaikan + b.belumAda;
    b.completionPercent = b.total > 0 ? Math.round((b.completedCount / b.total) * 100) : 0;
    teamRanking.push({
      teamCode: b.teamCode,
      teamLabel: b.teamLabel,
      docLabel: b.docLabel,
      total: b.total,
      diunggah: b.diunggah,
      dalamProses: b.dalamProses,
      perluPerbaikan: b.perluPerbaikan,
      belumAda: b.belumAda,
      tidakDiterbitkan: b.tidakDiterbitkan,
      completedCount: b.completedCount,
      pendingCount: b.pendingCount,
      completionPercent: b.completionPercent,
      rank: 0
    });
  }
  teamRanking.sort(function (a, b) {
    if (b.completionPercent !== a.completionPercent) return b.completionPercent - a.completionPercent;
    if (a.pendingCount !== b.pendingCount) return a.pendingCount - b.pendingCount;
    return a.teamLabel.localeCompare(b.teamLabel);
  });
  for (var rk = 0; rk < teamRanking.length; rk++) {
    teamRanking[rk].rank = rk + 1;
  }

  var monthlyTrend = Object.keys(monthlyMap).sort().map(function (mk) {
    var mb = monthlyMap[mk];
    mb.completionPercent = mb.totalRecords > 0 ? Math.round((mb.completedRecords / mb.totalRecords) * 100) : 0;
    return mb;
  });

  var sla = evaluateOptionalSlaConfig_(agg.filteredRows);

  var result = {
    unitLabel: 'baris pegawai/layanan',
    publicMode: publicMode,
    periodContext: agg.periodContext,
    activePeriod: agg.activePeriod,
    periodSwitcherGroups: agg.periodSwitcherGroups,
    availablePeriods: agg.availablePeriods,
    kpi: kpi,
    byProcess: byProcess,
    byTeam: byTeam,
    teamRanking: teamRanking,
    attention: {
      perluPerbaikanRecords: kpi.perluPerbaikan,
      belumDiverifikasiRecords: kpi.belumDiverifikasi,
      siapFinalRecords: lockStatus.siapFinal,
      finalRecords: lockStatus.final,
      totalTeamRevisionSlots: totalTeamRevisionSlots,
      totalTeamMissingSlots: totalTeamMissingSlots
    },
    monthlyTrend: monthlyTrend,
    sla: sla
  };

  if (useCache && !opts.preAggregated && typeof dbWriteVersionedMetricsCache === 'function') {
    dbWriteVersionedMetricsCache('DASH_METRICS', cacheKey, result, 180);
  }
  return result;
}
