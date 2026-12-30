/**
 * @fileoverview Mesin agregasi data operasional terpadu (Single Source of Truth)
 * untuk Dashboard Utama, Grafik Analisis 6 Tim, Drill-Down, dan Export/Laporan.
 *
 * Fase 9 — Dashboard & Reporting · Modul 9.1 (KPI dan Perhitungan Statistik)
 * Pemilik: Agent 11 — Dashboard Analytics Engineer
 *
 * Prinsip arsitektur & keamanan:
 * - Zero akses langsung ke SpreadsheetApp, DriveApp, CacheService, atau LockService.
 * - Membaca batch 1x per sheet melalui DB_Repository.gs (cached Tier-1/Tier-2).
 * - Seluruh aturan filter status berkas tim, cakupan tim (ANY/ALL/SELECTED logika AND),
 *   status verifikasi agregat, status kunci, dan periode kerja fleksibel konsisten 100%
 *   dengan queryProcessListCommon_ di Master_Pensiun.gs.
 * - Membaca derived_status aktual tiap tim (bukan keberadaan pointer dokumen background Opsi 1).
 */

/** @const {Array<string>} */
var DASH_CANONICAL_TEAM_ORDER_ = Object.freeze([
  'BMNP',
  'INSPEKTORAT',
  'BPK',
  'PUSDATIN',
  'BKPUK',
  'BAGIAN_GAJI'
]);

/** @const {Object<string, string>} */
var DASH_TEAM_LABELS_ = Object.freeze({
  BMNP: 'BMNP',
  INSPEKTORAT: 'Inspektorat',
  BPK: 'BPK',
  PUSDATIN: 'Pusdatin',
  BKPUK: 'BKPUK',
  BAGIAN_GAJI: 'Bagian Gaji'
});

/** @const {Object<string, string>} */
var DASH_TEAM_DOC_LABELS_ = Object.freeze({
  BMNP: 'Surat Bebas BMN',
  INSPEKTORAT: 'Surat Bebas Temuan',
  BPK: 'Surat Bebas TGR',
  PUSDATIN: 'Surat Bebas Laptop Sewa',
  BKPUK: 'Surat Bebas Sewa Kendaraan',
  BAGIAN_GAJI: 'SKPP'
});

/** @const {Object<string, Array<string>>} */
var DASH_PROCESS_SEARCH_FIELDS_ = Object.freeze({
  PENSIUN: Object.freeze(['record_id', 'nip', 'nama', 'unit_kerja', 'instansi_asal', 'jenis_pemberhentian', 'no_sk_pensiun']),
  MUTASI: Object.freeze(['record_id', 'nip', 'nama', 'jabatan', 'instansi_penerima', 'unit_kerja_existing', 'instansi_asal']),
  KP: Object.freeze(['record_id', 'nip', 'nama', 'jenis_kp', 'unit_kerja', 'golongan_lama', 'golongan_baru', 'no_sk_kp'])
});

/** @const {Object<string, Array<string>>} */
var DASH_PUBLIC_SEARCH_FIELDS_ = Object.freeze({
  PENSIUN: Object.freeze(['record_id', 'nama', 'unit_kerja', 'instansi_asal', 'jenis_pemberhentian']),
  MUTASI: Object.freeze(['record_id', 'nama', 'jabatan', 'instansi_penerima', 'unit_kerja_existing', 'instansi_asal']),
  KP: Object.freeze(['record_id', 'nama', 'jenis_kp', 'unit_kerja', 'golongan_lama', 'golongan_baru'])
});

/**
 * Menormalkan status verifikasi/berkas ke kode kanonik DB.
 * @param {*} raw
 * @return {string}
 */
function dashNormalizeStatusCode_(raw) {
  var s = String(raw === undefined || raw === null ? '' : raw).trim();
  if (!s) return '';
  if (typeof normalizeVerificationStatusCode === 'function') {
    return normalizeVerificationStatusCode(s);
  }
  var u = s.toUpperCase().replace(/[\s\-]+/g, '_');
  if (u === 'DIUNGGAH' || u === 'TERVERIFIKASI' || u === 'SELESAI' || u === 'LENGKAP') return APP_DERIVED_VERIFICATION_STATUS.TERVERIFIKASI;
  if (u === 'DALAM_PROSES' || u === 'PROSES' || u === 'AKTIF') return APP_DERIVED_VERIFICATION_STATUS.DALAM_PROSES;
  if (u === 'PERLU_PERBAIKAN' || u === 'REVISI') return APP_DERIVED_VERIFICATION_STATUS.PERLU_PERBAIKAN;
  if (u === 'TIDAK_DITERBITKAN' || u === 'TIDAK_BERLAKU' || u === 'N_A' || u === 'NA') return APP_DERIVED_VERIFICATION_STATUS.TIDAK_BERLAKU;
  if (u === 'BELUM_ADA' || u === 'BELUM_DIVERIFIKASI' || u === 'BELUM') return APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI;
  return u;
}

/**
 * Menormalkan daftar teamCodes dari array atau string koma.
 * @param {*} raw
 * @return {Array<string>}
 */
function dashParseTeamCodes_(raw) {
  var out = [];
  if (Array.isArray(raw)) {
    for (var i = 0; i < raw.length; i++) {
      var code = String(raw[i] || '').trim().toUpperCase();
      if (code && out.indexOf(code) === -1) out.push(code);
    }
  } else if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
    var parts = String(raw).split(',');
    for (var p = 0; p < parts.length; p++) {
      var c = parts[p].trim().toUpperCase();
      if (c && out.indexOf(c) === -1) out.push(c);
    }
  }
  return out;
}

/**
 * Menentukan himpunan bulan TMT (PRD-YYYY-MM) dan konteks periode untuk filter agregasi.
 * Mendukung: periodId fleksibel (PRD-YYYY-MM, Q1-Q4, S1-S2, ALL, CUSTOM PRD-YYYYMM-YYYYMM),
 * serta rangeType/year/value/startPeriodId/endPeriodId.
 *
 * @param {Object} params
 * @param {Array<Object>} periodRows
 * @param {boolean} useCache
 * @return {{periodId: string, periodSet: ?Object<string, boolean>, activePeriod: ?Object, periodContext: Object, availablePeriods: Array<Object>}}
 */
function resolveDashboardPeriodContext_(params, periodRows, useCache) {
  var p = (params && typeof params === 'object') ? params : {};
  var f = (p.filters && typeof p.filters === 'object') ? p.filters : {};
  var rows = Array.isArray(periodRows) ? periodRows : [];

  var activePeriod = null;
  var matchedPeriod = null;
  var rawPeriodId = String(p.periodId || p.period_id || f.periodId || f.period_id || '').trim().toUpperCase();
  var rangeType = String(p.rangeType || p.range_type || '').trim().toUpperCase();
  var scopeMap = (typeof loadPeriodScopeMap_ === 'function') ? loadPeriodScopeMap_(useCache) : {};

  var formattedPeriods = [];
  for (var i = 0; i < rows.length; i++) {
    var row = rows[i];
    if (!row || !row.period_id) continue;
    var dto = (typeof formatPeriodDto_ === 'function')
      ? formatPeriodDto_(row, null, scopeMap)
      : {
        periodId: String(row.period_id || ''),
        year: Number(row.year) || 0,
        month: Number(row.month) || 0,
        quarter: String(row.quarter || ''),
        semester: String(row.semester || ''),
        label: String(row.label || row.period_id || ''),
        periodStatus: String(row.period_status || ''),
        statusLabel: String(row.period_status || ''),
        scopeType: 'MONTH',
        coveredRangeLabel: String(row.label || row.period_id || ''),
        coveredPeriodIds: [String(row.period_id || '')],
        coversAllDataPeriods: false
      };
    formattedPeriods.push(dto);
    if (String(dto.periodStatus || '').toUpperCase() === APP_PERIOD_STATUS.AKTIF && !activePeriod) {
      activePeriod = dto;
    }
    if (rawPeriodId && String(dto.periodId || '').toUpperCase() === rawPeriodId) {
      matchedPeriod = dto;
    }
  }

  var availablePeriods = [];
  try {
    if (typeof listCompactPeriodSummaries_ === 'function') {
      availablePeriods = listCompactPeriodSummaries_(useCache);
    } else {
      availablePeriods = formattedPeriods.slice().sort(function (a, b) {
        return String(b.periodId || '').localeCompare(String(a.periodId || ''));
      });
    }
  } catch (eList) {
    availablePeriods = formattedPeriods;
  }

  // Jika periodId diminta secara eksplisit (termasuk 'ALL' / 'PRD-ALL' / '').
  var useActiveDefault = p.useActiveDefault === true && rawPeriodId === '' && !rangeType;
  var effectivePeriodId = useActiveDefault && activePeriod ? String(activePeriod.periodId) : rawPeriodId;
  var periodSet = null;
  var label = 'Semua Periode';
  var periodStatus = 'ALL';
  var coveredRangeLabel = 'Seluruh bulan TMT';
  var isActiveWorkPeriod = false;

  if (effectivePeriodId && effectivePeriodId !== 'ALL' && effectivePeriodId !== 'PRD-ALL') {
    if (typeof resolveFilterDataPeriodIdSet_ === 'function') {
      periodSet = resolveFilterDataPeriodIdSet_(effectivePeriodId, useCache);
    } else {
      periodSet = {};
      periodSet[effectivePeriodId] = true;
    }

    if (matchedPeriod && String(matchedPeriod.periodId || '').toUpperCase() === effectivePeriodId) {
      label = matchedPeriod.label || effectivePeriodId;
      periodStatus = matchedPeriod.periodStatus || '';
      coveredRangeLabel = matchedPeriod.coveredRangeLabel || label;
      isActiveWorkPeriod = Boolean(activePeriod && activePeriod.periodId === matchedPeriod.periodId);
    } else {
      // Coba uraikan label ramah untuk PRD-YYYY-MM / Q / S / ALL / CUSTOM
      var customMatch = effectivePeriodId.match(/^PRD-(\d{4})(0[1-9]|1[0-2])-(\d{4})(0[1-9]|1[0-2])$/);
      var monthNames = (typeof PERIOD_MONTH_NAMES_ID_ !== 'undefined')
        ? PERIOD_MONTH_NAMES_ID_
        : ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
      if (customMatch) {
        var sy = Number(customMatch[1]);
        var sm = Number(customMatch[2]);
        var ey = Number(customMatch[3]);
        var em = Number(customMatch[4]);
        label = monthNames[sm - 1] + ' ' + sy + ' – ' + monthNames[em - 1] + ' ' + ey;
        coveredRangeLabel = label;
        periodStatus = 'CUSTOM';
      } else {
        var ymMatch = effectivePeriodId.match(/^PRD-(\d{4})-(0[1-9]|1[0-2])$/);
        var qMatch = effectivePeriodId.match(/^PRD-(\d{4})-(Q[1-4])$/);
        var sMatch = effectivePeriodId.match(/^PRD-(\d{4})-(S[1-2])$/);
        var yMatch = effectivePeriodId.match(/^PRD-(\d{4})-ALL$/);
        if (ymMatch) {
          label = monthNames[Number(ymMatch[2]) - 1] + ' ' + ymMatch[1];
          coveredRangeLabel = label;
          periodStatus = 'TERDETEKSI';
        } else if (qMatch) {
          var qRanges = ['Jan – Mar', 'Apr – Jun', 'Jul – Sep', 'Okt – Des'];
          var qn = Number(qMatch[2].slice(1));
          label = 'Triwulan ' + qn + ' ' + qMatch[1] + ' (' + qRanges[qn - 1] + ')';
          coveredRangeLabel = qRanges[qn - 1] + ' ' + qMatch[1];
          periodStatus = 'QUARTER';
        } else if (sMatch) {
          var sn = Number(sMatch[2].slice(1));
          var sr = sn === 1 ? 'Jan – Jun' : 'Jul – Des';
          label = 'Semester ' + sn + ' ' + sMatch[1] + ' (' + sr + ')';
          coveredRangeLabel = sr + ' ' + sMatch[1];
          periodStatus = 'SEMESTER';
        } else if (yMatch) {
          label = 'Tahun ' + yMatch[1];
          coveredRangeLabel = 'Jan – Des ' + yMatch[1];
          periodStatus = 'YEAR';
        } else {
          label = effectivePeriodId;
          coveredRangeLabel = effectivePeriodId;
          periodStatus = 'TERDETEKSI';
        }
      }
      isActiveWorkPeriod = Boolean(activePeriod && activePeriod.periodId === effectivePeriodId);
    }
  } else if (effectivePeriodId === 'PRD-ALL' && activePeriod && activePeriod.periodId === 'PRD-ALL') {
    isActiveWorkPeriod = true;
    periodStatus = APP_PERIOD_STATUS.AKTIF;
    label = activePeriod.label || 'Semua Periode';
    coveredRangeLabel = activePeriod.coveredRangeLabel || 'Seluruh bulan TMT';
  } else if (rangeType && rangeType !== 'ALL' && typeof resolvePeriodFilterSet_ === 'function') {
    var allKnown = availablePeriods.map(function (ap) { return ap.periodId; }).filter(function (id) {
      return /^PRD-\d{4}-(0[1-9]|1[0-2])$/.test(id);
    });
    var rf = resolvePeriodFilterSet_(
      allKnown,
      rangeType,
      p.year,
      p.value,
      p.startPeriodId || p.start_period_id,
      p.endPeriodId || p.end_period_id
    );
    if (rf && Array.isArray(rf.periodIds)) {
      periodSet = {};
      for (var rfi = 0; rfi < rf.periodIds.length; rfi++) {
        periodSet[rf.periodIds[rfi]] = true;
      }
      label = rf.label || label;
      coveredRangeLabel = rf.label || coveredRangeLabel;
      periodStatus = rangeType;
    }
  }

  return {
    periodId: (effectivePeriodId === 'ALL' || effectivePeriodId === 'PRD-ALL') ? (activePeriod && activePeriod.periodId === 'PRD-ALL' ? 'PRD-ALL' : '') : effectivePeriodId,
    periodSet: periodSet,
    activePeriod: activePeriod ? {
      periodId: activePeriod.periodId,
      label: activePeriod.label,
      periodStatus: activePeriod.periodStatus,
      statusLabel: activePeriod.statusLabel,
      scopeType: activePeriod.scopeType || 'MONTH',
      coveredRangeLabel: activePeriod.coveredRangeLabel || activePeriod.label,
      coversAllDataPeriods: activePeriod.coversAllDataPeriods === true
    } : null,
    periodContext: {
      selectedPeriodId: (effectivePeriodId === 'ALL') ? '' : effectivePeriodId,
      label: label,
      periodStatus: periodStatus,
      isActiveWorkPeriod: isActiveWorkPeriod,
      coveredRangeLabel: coveredRangeLabel
    },
    availablePeriods: availablePeriods
  };
}

/**
 * Mengambil peta konfigurasi periode switcher hierarkis (Tahunan/Semester/Triwulan/Bulanan)
 * dari daftar bulan TMT aktual dan periode terdaftar.
 *
 * @param {Array<Object>} availablePeriods
 * @param {Array<string>} discoveredDataPeriodIds
 * @param {?Object} activePeriod
 * @return {Object}
 */
function buildPeriodSwitcherGroups_(availablePeriods, discoveredDataPeriodIds, activePeriod) {
  var monthNames = (typeof PERIOD_MONTH_NAMES_ID_ !== 'undefined')
    ? PERIOD_MONTH_NAMES_ID_
    : ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  var qRanges = ['Jan – Mar', 'Apr – Jun', 'Jul – Sep', 'Okt – Des'];
  var monthIdSet = {};
  var i;
  for (i = 0; i < (discoveredDataPeriodIds || []).length; i++) {
    var dp = String(discoveredDataPeriodIds[i] || '').trim();
    if (/^PRD-\d{4}-(0[1-9]|1[0-2])$/.test(dp)) monthIdSet[dp] = true;
  }
  for (i = 0; i < (availablePeriods || []).length; i++) {
    var ap = availablePeriods[i];
    if (!ap) continue;
    if (/^PRD-\d{4}-(0[1-9]|1[0-2])$/.test(ap.periodId)) monthIdSet[ap.periodId] = true;
    if (Array.isArray(ap.coveredPeriodIds)) {
      for (var c = 0; c < ap.coveredPeriodIds.length; c++) {
        var cid = String(ap.coveredPeriodIds[c] || '');
        if (/^PRD-\d{4}-(0[1-9]|1[0-2])$/.test(cid)) monthIdSet[cid] = true;
      }
    }
  }

  var monthIds = Object.keys(monthIdSet).sort().reverse();
  var yearSet = {};
  var quarterSet = {};
  var semesterSet = {};
  var months = [];

  for (i = 0; i < monthIds.length; i++) {
    var mId = monthIds[i];
    var parts = mId.match(/^PRD-(\d{4})-(0[1-9]|1[0-2])$/);
    if (!parts) continue;
    var y = Number(parts[1]);
    var m = Number(parts[2]);
    var qn = Math.ceil(m / 3);
    var sn = m <= 6 ? 1 : 2;
    yearSet[y] = true;
    quarterSet[y + '-Q' + qn] = { year: y, qn: qn };
    semesterSet[y + '-S' + sn] = { year: y, sn: sn };
    months.push({
      periodId: mId,
      scopeType: 'MONTH',
      year: y,
      month: m,
      label: monthNames[m - 1] + ' ' + y
    });
  }

  var years = Object.keys(yearSet).map(Number).sort(function (a, b) { return b - a; }).map(function (yVal) {
    return {
      periodId: 'PRD-' + yVal + '-ALL',
      scopeType: 'YEAR',
      year: yVal,
      label: 'Tahun ' + yVal
    };
  });
  var semesters = Object.keys(semesterSet).sort().reverse().map(function (sk) {
    var sObj = semesterSet[sk];
    return {
      periodId: 'PRD-' + sObj.year + '-S' + sObj.sn,
      scopeType: 'SEMESTER',
      year: sObj.year,
      semester: 'S' + sObj.sn,
      label: 'Semester ' + sObj.sn + ' ' + sObj.year + ' (' + (sObj.sn === 1 ? 'Jan – Jun' : 'Jul – Des') + ')'
    };
  });
  var quarters = Object.keys(quarterSet).sort().reverse().map(function (qk) {
    var qObj = quarterSet[qk];
    return {
      periodId: 'PRD-' + qObj.year + '-Q' + qObj.qn,
      scopeType: 'QUARTER',
      year: qObj.year,
      quarter: 'Q' + qObj.qn,
      label: 'Triwulan ' + qObj.qn + ' ' + qObj.year + ' (' + qRanges[qObj.qn - 1] + ')'
    };
  });

  return {
    activePeriod: activePeriod || null,
    years: years,
    semesters: semesters,
    quarters: quarters,
    months: months
  };
}

/**
 * Mengevaluasi apakah satu baris proses yang sudah ter-join verifikasi lolos seluruh filter.
 * Aturan 100% identik dengan queryProcessListCommon_ (Master_Pensiun.gs).
 *
 * @param {Object} joinedRow
 * @param {string} processType
 * @param {Object} filterSpec
 * @param {boolean} publicMode
 * @return {boolean}
 */
function matchesUnifiedOperationalFilters_(joinedRow, processType, filterSpec, publicMode) {
  if (!joinedRow) return false;
  if (filterSpec.periodSet && !filterSpec.periodSet[String(joinedRow.period_id || '')]) {
    return false;
  }
  if (filterSpec.recordStatus) {
    if (String(joinedRow.record_status || '').toUpperCase() !== filterSpec.recordStatus) {
      return false;
    }
  }
  if (filterSpec.lksdm) {
    if (String(joinedRow.lksdm || '') !== filterSpec.lksdm) {
      return false;
    }
  }
  if (filterSpec.unitKerja) {
    var uk = String(joinedRow.unit_kerja || joinedRow.unit_kerja_existing || '').toLowerCase();
    if (uk.indexOf(filterSpec.unitKerja) === -1) {
      return false;
    }
  }
  if (filterSpec.search) {
    var sFields = publicMode
      ? (DASH_PUBLIC_SEARCH_FIELDS_[processType] || [])
      : (DASH_PROCESS_SEARCH_FIELDS_[processType] || []);
    var hit = false;
    for (var i = 0; i < sFields.length; i++) {
      var val = String(joinedRow[sFields[i]] || '').toLowerCase();
      if (val.indexOf(filterSpec.search) !== -1) {
        hit = true;
        break;
      }
    }
    if (!hit) return false;
  }
  if (filterSpec.derivedStatus) {
    if (String(joinedRow.derived_status || '').toUpperCase() !== filterSpec.derivedStatus) {
      return false;
    }
  }
  if (filterSpec.teamStatus) {
    var effScope = filterSpec.teamScope || (filterSpec.teamCodes.length > 0 ? 'SELECTED' : 'ANY');
    if (effScope === 'SELECTED' && filterSpec.teamCodes.length === 0) {
      effScope = 'ANY';
    }
    var readTeamActual_ = function (code) {
      var tv = joinedRow.verifications && joinedRow.verifications[code];
      var raw = tv ? String(tv.derivedStatus || '').trim() : '';
      return dashNormalizeStatusCode_(raw) || APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI;
    };
    if (effScope === 'ALL') {
      for (var ai = 0; ai < DASH_CANONICAL_TEAM_ORDER_.length; ai++) {
        if (readTeamActual_(DASH_CANONICAL_TEAM_ORDER_[ai]) !== filterSpec.teamStatus) return false;
      }
    } else if (effScope === 'SELECTED') {
      for (var si = 0; si < filterSpec.teamCodes.length; si++) {
        if (readTeamActual_(filterSpec.teamCodes[si]) !== filterSpec.teamStatus) return false;
      }
    } else {
      var anyHit = false;
      for (var yi = 0; yi < DASH_CANONICAL_TEAM_ORDER_.length; yi++) {
        if (readTeamActual_(DASH_CANONICAL_TEAM_ORDER_[yi]) === filterSpec.teamStatus) {
          anyHit = true;
          break;
        }
      }
      if (!anyHit) return false;
    }
  }
  return true;
}

/**
 * Mengagregasi dataset operasional lintas Pensiun, Mutasi, dan KP sebagai Single Source of Truth.
 *
 * @param {Object=} params { periodId?, rangeType?, year?, value?, startPeriodId?, endPeriodId?, processType?, search?, filters?, useActiveDefault? }
 * @param {Object=} options { useCache?: boolean, publicMode?: boolean, includeRows?: boolean }
 * @return {Object}
 */
function aggregateOperationalDataset_(params, options) {
  var p = (params && typeof params === 'object') ? params : {};
  var f = (p.filters && typeof p.filters === 'object') ? p.filters : {};
  var opts = (options && typeof options === 'object') ? options : {};
  var useCache = opts.useCache !== false;
  var publicMode = opts.publicMode === true;

  var rawProc = String(p.processType || p.process_type || 'ALL').trim().toUpperCase();
  var processFilter = (rawProc === APP_PROCESS_TYPES.PENSIUN || rawProc === APP_PROCESS_TYPES.MUTASI || rawProc === APP_PROCESS_TYPES.KP)
    ? rawProc
    : 'ALL';

  var periodRows = [];
  try {
    periodRows = dbFindAll(APP_SHEET_NAMES.PERIODS, { useCache: useCache });
  } catch (eP) {
    periodRows = [];
  }
  var periodInfo = resolveDashboardPeriodContext_(p, periodRows, useCache);

  var filterSpec = {
    periodSet: periodInfo.periodSet,
    derivedStatus: dashNormalizeStatusCode_(f.derivedStatus !== undefined ? f.derivedStatus : f.derived_status),
    recordStatus: String(f.recordStatus !== undefined ? f.recordStatus : (f.record_status || '')).trim().toUpperCase(),
    lksdm: String(f.lksdm || '').trim(),
    unitKerja: String(f.unitKerja !== undefined ? f.unitKerja : (f.unit_kerja || '')).trim().toLowerCase(),
    teamStatus: dashNormalizeStatusCode_(f.teamStatus !== undefined ? f.teamStatus : f.team_status),
    teamScope: String(f.teamScope !== undefined ? f.teamScope : (f.team_scope || '')).trim().toUpperCase(),
    teamCodes: dashParseTeamCodes_(f.teamCodes !== undefined ? f.teamCodes : (f.team_codes !== undefined ? f.team_codes : (f.teamCode !== undefined ? f.teamCode : f.team_code))),
    search: String(p.search || '').trim().toLowerCase()
  };

  var nonVoid_ = function (r) {
    return r && String(r.record_status || '').toUpperCase() !== APP_RECORD_STATUS.VOID;
  };
  var allByProcess = {
    PENSIUN: dbFindAll(APP_SHEET_NAMES.MASTER_PENSIUN, { useCache: useCache }).filter(nonVoid_),
    MUTASI: dbFindAll(APP_SHEET_NAMES.MASTER_MUTASI, { useCache: useCache }).filter(nonVoid_),
    KP: dbFindAll(APP_SHEET_NAMES.MASTER_KP, { useCache: useCache }).filter(nonVoid_)
  };
  var allVer = dbFindAll(APP_SHEET_NAMES.VERIFICATION_RECORDS, { useCache: useCache });
  var verByRec = {};
  for (var vi = 0; vi < allVer.length; vi++) {
    var vr = allVer[vi];
    if (!vr || !vr.record_id) continue;
    if (!verByRec[vr.record_id]) verByRec[vr.record_id] = [];
    verByRec[vr.record_id].push(vr);
  }

  var discoveredIdSet = {};
  var joinedByProcess = { PENSIUN: [], MUTASI: [], KP: [] };
  var filteredRows = [];
  var activeProcList = processFilter === 'ALL'
    ? [APP_PROCESS_TYPES.PENSIUN, APP_PROCESS_TYPES.MUTASI, APP_PROCESS_TYPES.KP]
    : [processFilter];

  for (var pi = 0; pi < activeProcList.length; pi++) {
    var pType = activeProcList[pi];
    var rawList = allByProcess[pType] || [];
    for (var ri = 0; ri < rawList.length; ri++) {
      var rPid = String(rawList[ri].period_id || '').trim();
      if (rPid && /^PRD-\d{4}-(0[1-9]|1[0-2])$/.test(rPid)) {
        discoveredIdSet[rPid] = true;
      }
    }
    var joinedList = (typeof joinProcessRecordsWithVerifications_ === 'function')
      ? joinProcessRecordsWithVerifications_(rawList, pType, { useCache: useCache, verByRecordMap: verByRec })
      : rawList;
    for (var ji = 0; ji < joinedList.length; ji++) {
      var row = joinedList[ji];
      if (!matchesUnifiedOperationalFilters_(row, pType, filterSpec, publicMode)) continue;
      joinedByProcess[pType].push(row);
      filteredRows.push(row);
    }
  }

  // Kumpulkan pula discovered period IDs dari proses lain agar dropdown Period Switcher selalu lengkap.
  if (processFilter !== 'ALL') {
    ['PENSIUN', 'MUTASI', 'KP'].forEach(function (pk) {
      var list = allByProcess[pk] || [];
      for (var k = 0; k < list.length; k++) {
        var pid = String(list[k].period_id || '').trim();
        if (pid && /^PRD-\d{4}-(0[1-9]|1[0-2])$/.test(pid)) discoveredIdSet[pid] = true;
      }
    });
  }

  var periodSwitcherGroups = buildPeriodSwitcherGroups_(
    periodInfo.availablePeriods,
    Object.keys(discoveredIdSet).sort(),
    periodInfo.activePeriod
  );

  return {
    processFilter: processFilter,
    filterSpec: filterSpec,
    periodContext: periodInfo.periodContext,
    activePeriod: periodInfo.activePeriod,
    availablePeriods: periodInfo.availablePeriods,
    periodSwitcherGroups: periodSwitcherGroups,
    joinedByProcess: joinedByProcess,
    filteredRows: filteredRows
  };
}
