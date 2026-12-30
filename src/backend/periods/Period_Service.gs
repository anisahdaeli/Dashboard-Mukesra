/**
 * @fileoverview Layanan manajemen siklus hidup periode bulanan berbasis Bulan TMT,
 * pemetaan hierarki otomatis (Triwulan/Semester/Tahun), sinkronisasi data eksisting,
 * serta registrasi seluruh endpoint Fase 8 (Period & History).
 *
 * Fase 8 — Period & History · Modul 8.1 (Manajemen Periode Bulanan)
 * Pemilik: Agent 10 — Period & History Engineer
 *
 * Prinsip arsitektur & keamanan:
 * - Zero akses langsung ke SpreadsheetApp, DriveApp, CacheService, atau LockService.
 * - Seluruh operasi baca/tulis melalui DB_Repository.gs & DB_Lock.gs.
 * - Setiap mutasi memakai LockService, invalidasi cache (auto-bump data_version), dan AUDIT_LOG.
 * - Hanya 1 periode berstatus AKTIF sebagai default operasional berjalan.
 */

/** @const {Array<string>} */
var PERIOD_MONTH_NAMES_ID_ = Object.freeze([
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
]);

/** @const {Object<string, string>} */
var PERIOD_QUARTER_LABELS_ = Object.freeze({
  Q1: 'Triwulan 1 (Jan – Mar)',
  Q2: 'Triwulan 2 (Apr – Jun)',
  Q3: 'Triwulan 3 (Jul – Sep)',
  Q4: 'Triwulan 4 (Okt – Des)'
});

/** @const {Object<string, string>} */
var PERIOD_SEMESTER_LABELS_ = Object.freeze({
  S1: 'Semester 1 (Jan – Jun)',
  S2: 'Semester 2 (Jul – Des)'
});

/** @const {Object<string, string>} */
var PERIOD_STATUS_LABELS_ = Object.freeze({
  DRAFT: 'Draft',
  AKTIF: 'Aktif',
  DITUTUP: 'Terkunci / Ditutup',
  ARSIP: 'Arsip / Read-only',
  DIBUKA_KEMBALI: 'Dibuka Kembali'
});

/**
 * Menghitung metadata hierarki periode secara deterministik dari tahun dan bulan.
 *
 * @param {number|string} year Tahun (1900–2100).
 * @param {number|string} month Bulan (1–12).
 * @return {Object} Metadata { periodId, year, month, quarter, quarterLabel, semester, semesterLabel, label }.
 */
function computePeriodHierarchyMeta_(year, month) {
  var y = Number(year);
  var m = Number(month);
  if (typeof year === 'boolean' || !isFinite(y) || Math.floor(y) !== y || y < 1900 || y > 2100) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Tahun periode wajib bilangan bulat antara 1900 dan 2100.',
      'year'
    );
  }
  if (typeof month === 'boolean' || !isFinite(m) || Math.floor(m) !== m || m < 1 || m > 12) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Bulan periode wajib bilangan bulat antara 1 dan 12.',
      'month'
    );
  }
  var qNum = Math.ceil(m / 3);
  var quarter = 'Q' + String(qNum);
  var semester = m <= 6 ? 'S1' : 'S2';
  var periodId = buildPeriodId(y, m);
  var monthName = PERIOD_MONTH_NAMES_ID_[m - 1] || String(m);
  return {
    periodId: periodId,
    year: y,
    month: m,
    quarter: quarter,
    quarterLabel: PERIOD_QUARTER_LABELS_[quarter] || quarter,
    semester: semester,
    semesterLabel: PERIOD_SEMESTER_LABELS_[semester] || semester,
    label: monthName + ' ' + String(y)
  };
}

/**
 * Mengurai year & month dari string periodId (PRD-YYYY-MM).
 *
 * @param {string} periodId
 * @return {?{year: number, month: number}}
 */
function parseYearMonthFromPeriodId_(periodId) {
  var s = String(periodId || '').trim();
  var match = s.match(/^PRD-(\d{4})-(0[1-9]|1[0-2])$/);
  if (!match) return null;
  return {
    year: Number(match[1]),
    month: Number(match[2])
  };
}

/**
 * Memeriksa apakah nilai label periode terkorupsi (mis. terkonversi Google Sheets menjadi Date
 * untuk bulan ejaan Inggris seperti April/September/November atau tidak cocok dengan label baku).
 *
 * @param {*} rawLabel Nilai mentah dari sel sheet PERIODS.
 * @param {string} canonicalLabel Label Indonesia baku (mis. "April 2027").
 * @return {boolean}
 */
function isCorruptedPeriodLabel_(rawLabel, canonicalLabel) {
  if (rawLabel instanceof Date) return true;
  var s = String(rawLabel === undefined || rawLabel === null ? '' : rawLabel).trim();
  if (!s) return true;
  if (/GMT|UTC|T00:00:00|^[A-Za-z]{3}\s+[A-Za-z]{3}\s+\d{1,2}\s+\d{4}/.test(s)) return true;
  if (canonicalLabel && s !== canonicalLabel) return true;
  return false;
}

/** @const {string} */
var PERIOD_SCOPE_CONFIG_PREFIX_ = 'PERIOD_SCOPE::';

/** @const {Object<string, string>} */
var PERIOD_SCOPE_LABELS_ = Object.freeze({
  MONTH: 'Bulanan',
  QUARTER: 'Triwulan',
  SEMESTER: 'Semester',
  YEAR: 'Tahunan',
  ALL: 'Semua Periode',
  CUSTOM: 'Rentang Kustom'
});

/** @const {RegExp} */
var WORK_PERIOD_ID_PATTERN_ = /^PRD-(?:ALL|\d{4}-(0[1-9]|1[0-2]|Q[1-4]|S[1-2]|ALL)|\d{6}-\d{6})$/;

/**
 * Memvalidasi ID Periode Kerja fleksibel: PRD-YYYY-MM, PRD-YYYY-Q1..Q4, PRD-YYYY-S1..S2,
 * PRD-YYYY-ALL, PRD-ALL, atau PRD-YYYYMM-YYYYMM (Rentang Kustom lintas tahun).
 */
function validateWorkPeriodId_(value, required, fieldName) {
  var field = fieldName || 'periodId';
  var s = String(value === undefined || value === null ? '' : value).trim().toUpperCase();
  if (!s) {
    if (required) {
      return createValidationResult(
        [createApiErrorItem(API_ERROR_CODES.VALIDATION_ERROR, 'ID periode wajib diisi.', field)],
        null
      );
    }
    return createValidationResult([], null);
  }
  if (!WORK_PERIOD_ID_PATTERN_.test(s)) {
    return createValidationResult(
      [createApiErrorItem(API_ERROR_CODES.VALIDATION_ERROR, 'Format ID periode tidak valid.', field)],
      null
    );
  }
  return createValidationResult([], s);
}

/**
 * Menghasilkan daftar PRD-YYYY-MM dari (startYear, startMonth) s.d. (endYear, endMonth),
 * termasuk rentang lintas tahun (maks. 120 bulan).
 */
function buildCoveredDataPeriodIdsRange_(startYear, startMonth, endYear, endMonth) {
  var sy = Number(startYear);
  var sm = Number(startMonth);
  var ey = Number(endYear);
  var em = Number(endMonth);
  if (!isFinite(sy) || !isFinite(sm) || !isFinite(ey) || !isFinite(em)
    || sy < 1900 || ey > 2100 || sm < 1 || sm > 12 || em < 1 || em > 12) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Rentang bulan/tahun tidak valid.', 'startPeriodId');
  }
  if (sy * 12 + sm > ey * 12 + em) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Bulan awal tidak boleh melewati bulan akhir.', 'endPeriodId');
  }
  var totalMonths = (ey - sy) * 12 + (em - sm) + 1;
  if (totalMonths > 120) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Rentang kustom maksimal 120 bulan (10 tahun).', 'endPeriodId');
  }
  var out = [];
  var cy = sy;
  var cm = sm;
  while (cy < ey || (cy === ey && cm <= em)) {
    out.push(buildPeriodId(cy, cm));
    cm += 1;
    if (cm > 12) {
      cm = 1;
      cy += 1;
    }
  }
  return out;
}

/**
 * Menghitung daftar PRD-YYYY-MM dalam satu rentang bulan tahun tertentu.
 */
function buildCoveredDataPeriodIds_(year, startMonth, endMonth) {
  return buildCoveredDataPeriodIdsRange_(year, startMonth, year, endMonth);
}

/**
 * Menghitung metadata lengkap rentang Periode Kerja fleksibel
 * (MONTH | QUARTER | SEMESTER | YEAR | ALL | CUSTOM).
 */
function computeWorkPeriodScopeMeta_(params) {
  var p = params || {};
  var rawScope = String(p.scopeType || p.scope_type || 'MONTH').trim().toUpperCase();
  if (rawScope === 'BULANAN' || rawScope === 'MONTHLY') rawScope = 'MONTH';
  else if (rawScope === 'TRIWULAN' || rawScope === 'QUARTERLY') rawScope = 'QUARTER';
  else if (rawScope === 'SEMESTERAN') rawScope = 'SEMESTER';
  else if (rawScope === 'TAHUNAN' || rawScope === 'YEARLY') rawScope = 'YEAR';
  else if (rawScope === 'SEMUA' || rawScope === 'SEMUA_PERIODE') rawScope = 'ALL';
  else if (rawScope === 'KUSTOM' || rawScope === 'CUSTOM_RANGE' || rawScope === 'RANGE') rawScope = 'CUSTOM';
  if (['MONTH', 'QUARTER', 'SEMESTER', 'YEAR', 'ALL', 'CUSTOM'].indexOf(rawScope) === -1) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Tipe periode kerja wajib MONTH, QUARTER, SEMESTER, YEAR, ALL, atau CUSTOM.',
      'scopeType'
    );
  }

  if (rawScope === 'ALL') {
    var allId = p.periodId ? String(p.periodId).trim().toUpperCase() : 'PRD-ALL';
    return {
      periodId: allId,
      scopeType: 'ALL',
      scopeLabel: PERIOD_SCOPE_LABELS_.ALL,
      year: Number(p.year) || new Date().getFullYear(),
      endYear: Number(p.endYear || p.year) || new Date().getFullYear(),
      month: 1,
      startMonth: 1,
      endMonth: 12,
      quarter: 'ALL',
      quarterLabel: 'Semua Triwulan',
      semester: 'ALL',
      semesterLabel: 'Semua Semester',
      label: 'Semua Periode',
      coveredPeriodIds: [],
      coversAllDataPeriods: true,
      coveredRangeLabel: 'Seluruh bulan TMT'
    };
  }

  if (rawScope === 'CUSTOM') {
    var sp = p.startPeriodId ? parseYearMonthFromPeriodId_(p.startPeriodId) : null;
    var ep = p.endPeriodId ? parseYearMonthFromPeriodId_(p.endPeriodId) : null;
    var sy = sp ? sp.year : Number(p.startYear || p.year);
    var sm = sp ? sp.month : Number(p.startMonth || p.month || 1);
    var ey = ep ? ep.year : Number(p.endYear || p.year || sy);
    var em = ep ? ep.month : Number(p.endMonth || sm);
    var coveredCustom = buildCoveredDataPeriodIdsRange_(sy, sm, ey, em);
    var pad2 = function (n) { return n < 10 ? ('0' + n) : String(n); };
    var defCustId = 'PRD-' + String(sy) + pad2(sm) + '-' + String(ey) + pad2(em);
    var sLbl = (PERIOD_MONTH_NAMES_ID_[sm - 1] || sm) + ' ' + sy;
    var eLbl = (PERIOD_MONTH_NAMES_ID_[em - 1] || em) + ' ' + ey;
    var custLabel = (sy === ey && sm === em) ? sLbl : (sLbl + ' – ' + eLbl);
    return {
      periodId: p.periodId ? String(p.periodId).trim().toUpperCase() : defCustId,
      scopeType: 'CUSTOM',
      scopeLabel: PERIOD_SCOPE_LABELS_.CUSTOM,
      year: sy,
      endYear: ey,
      month: sm,
      startMonth: sm,
      endMonth: em,
      quarter: sy === ey && Math.ceil(sm / 3) === Math.ceil(em / 3) ? ('Q' + Math.ceil(sm / 3)) : 'CUSTOM',
      quarterLabel: 'Rentang Kustom',
      semester: sy === ey && ((sm <= 6 && em <= 6) || (sm >= 7 && em >= 7)) ? (sm <= 6 ? 'S1' : 'S2') : 'CUSTOM',
      semesterLabel: sy === ey ? ('Tahun ' + sy) : (String(sy) + '–' + String(ey)),
      label: custLabel,
      coveredPeriodIds: coveredCustom,
      coversAllDataPeriods: false,
      coveredRangeLabel: custLabel
    };
  }

  var y = Number(p.year);
  if (typeof p.year === 'boolean' || !isFinite(y) || Math.floor(y) !== y || y < 1900 || y > 2100) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Tahun periode wajib bilangan bulat antara 1900 dan 2100.',
      'year'
    );
  }

  var startMonth = 1;
  var endMonth = 1;
  var quarter = 'Q1';
  var semester = 'S1';
  var defaultId = '';
  var label = '';
  var coveredRangeLabel = '';

  if (rawScope === 'MONTH') {
    var m = Number(p.month);
    if (typeof p.month === 'boolean' || !isFinite(m) || Math.floor(m) !== m || m < 1 || m > 12) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Bulan periode wajib bilangan bulat antara 1 dan 12.',
        'month'
      );
    }
    startMonth = m;
    endMonth = m;
    quarter = 'Q' + String(Math.ceil(m / 3));
    semester = m <= 6 ? 'S1' : 'S2';
    defaultId = buildPeriodId(y, m);
    label = (PERIOD_MONTH_NAMES_ID_[m - 1] || String(m)) + ' ' + String(y);
    coveredRangeLabel = label;
  } else if (rawScope === 'QUARTER') {
    var qRaw = String(p.quarter || 'Q1').trim().toUpperCase();
    var qMatch = qRaw.match(/^(?:Q|T)?([1-4])$/);
    if (!qMatch) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Pilihan Triwulan wajib Q1, Q2, Q3, atau Q4.',
        'quarter'
      );
    }
    var qNum = Number(qMatch[1]);
    quarter = 'Q' + String(qNum);
    startMonth = (qNum - 1) * 3 + 1;
    endMonth = startMonth + 2;
    semester = qNum <= 2 ? 'S1' : 'S2';
    defaultId = 'PRD-' + String(y) + '-' + quarter;
    var qRanges = ['Jan – Mar', 'Apr – Jun', 'Jul – Sep', 'Okt – Des'];
    label = 'Triwulan ' + qNum + ' ' + y + ' (' + qRanges[qNum - 1] + ')';
    coveredRangeLabel = qRanges[qNum - 1] + ' ' + y;
  } else if (rawScope === 'SEMESTER') {
    var sRaw = String(p.semester || 'S1').trim().toUpperCase();
    var sMatch = sRaw.match(/^S?([1-2])$/);
    if (!sMatch) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Pilihan Semester wajib S1 atau S2.',
        'semester'
      );
    }
    var sNum = Number(sMatch[1]);
    semester = 'S' + String(sNum);
    quarter = sNum === 1 ? 'Q1' : 'Q3';
    startMonth = sNum === 1 ? 1 : 7;
    endMonth = sNum === 1 ? 6 : 12;
    defaultId = 'PRD-' + String(y) + '-' + semester;
    var sRange = sNum === 1 ? 'Jan – Jun' : 'Jul – Des';
    label = 'Semester ' + sNum + ' ' + y + ' (' + sRange + ')';
    coveredRangeLabel = sRange + ' ' + y;
  } else {
    startMonth = 1;
    endMonth = 12;
    quarter = 'Q1';
    semester = 'S1';
    defaultId = 'PRD-' + String(y) + '-ALL';
    label = 'Tahun ' + y + ' (Jan – Des)';
    coveredRangeLabel = 'Jan – Des ' + y;
  }

  var finalId = p.periodId ? String(p.periodId).trim().toUpperCase() : defaultId;
  return {
    periodId: finalId,
    scopeType: rawScope,
    scopeLabel: PERIOD_SCOPE_LABELS_[rawScope] || rawScope,
    year: y,
    endYear: y,
    month: startMonth,
    startMonth: startMonth,
    endMonth: endMonth,
    quarter: quarter,
    quarterLabel: rawScope === 'YEAR' ? 'Q1–Q4 (Setahun)' : (rawScope === 'SEMESTER' ? (semester === 'S1' ? 'Q1–Q2' : 'Q3–Q4') : (PERIOD_QUARTER_LABELS_[quarter] || quarter)),
    semester: semester,
    semesterLabel: rawScope === 'YEAR' ? 'S1–S2 (Setahun)' : (PERIOD_SEMESTER_LABELS_[semester] || semester),
    label: label,
    coveredPeriodIds: buildCoveredDataPeriodIds_(y, startMonth, endMonth),
    coversAllDataPeriods: false,
    coveredRangeLabel: coveredRangeLabel
  };
}

/**
 * Membaca peta metadata rentang Periode Kerja dari CONFIG (PERIOD_SCOPE::*).
 *
 * @param {boolean=} useCache
 * @return {Object<string, Object>}
 */
function loadPeriodScopeMap_(useCache) {
  var map = {};
  try {
    var rows = dbFindAll(APP_SHEET_NAMES.CONFIG, { useCache: useCache !== false });
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var key = String((r && r.config_key) || '');
      if (key.indexOf(PERIOD_SCOPE_CONFIG_PREFIX_) !== 0) continue;
      var pid = key.substring(PERIOD_SCOPE_CONFIG_PREFIX_.length).trim();
      if (!pid) continue;
      try {
        var parsed = JSON.parse(String(r.config_value || '{}'));
        if (parsed && typeof parsed === 'object' && parsed.scopeType) {
          map[pid] = parsed;
        }
      } catch (eJson) {
        // Abaikan entri JSON rusak.
      }
    }
  } catch (eCfg) {
    // Abaikan jika sheet CONFIG belum siap pada mock minimal.
  }
  return map;
}

/**
 * Menyimpan/memperbarui metadata rentang Periode Kerja ke sheet CONFIG (zero schema change).
 */
function savePeriodScopeConfig_(periodId, meta, actor, ts) {
  var cfgKey = PERIOD_SCOPE_CONFIG_PREFIX_ + String(periodId);
  var payload = JSON.stringify({
    scopeType: meta.scopeType,
    year: meta.year,
    startYear: meta.year,
    endYear: meta.endYear || meta.year,
    startMonth: meta.startMonth,
    endMonth: meta.endMonth,
    quarter: meta.quarter,
    semester: meta.semester
  });
  var existing = dbFindById(APP_SHEET_NAMES.CONFIG, cfgKey, { useCache: false });
  if (existing) {
    dbUpdateRow(APP_SHEET_NAMES.CONFIG, cfgKey, {
      config_value: payload,
      description: 'Rentang Periode Kerja ' + meta.periodId + ' (' + meta.label + ')',
      updated_at: ts,
      updated_by: actor
    });
  } else {
    dbInsertRow(APP_SHEET_NAMES.CONFIG, {
      config_key: cfgKey,
      config_value: payload,
      description: 'Rentang Periode Kerja ' + meta.periodId + ' (' + meta.label + ')',
      updated_at: ts,
      updated_by: actor
    });
  }
  if (typeof invalidateDbSheetCache === 'function') {
    invalidateDbSheetCache(APP_SHEET_NAMES.CONFIG);
  }
}

/**
 * Menghapus metadata rentang Periode Kerja dari CONFIG saat periode kerja dihapus.
 */
function deletePeriodScopeConfig_(periodId) {
  var cfgKey = PERIOD_SCOPE_CONFIG_PREFIX_ + String(periodId);
  var existing = dbFindById(APP_SHEET_NAMES.CONFIG, cfgKey, { useCache: false });
  if (existing && typeof dbHardDeleteRowsByIds === 'function') {
    dbHardDeleteRowsByIds(APP_SHEET_NAMES.CONFIG, [cfgKey]);
    if (typeof invalidateDbSheetCache === 'function') {
      invalidateDbSheetCache(APP_SHEET_NAMES.CONFIG);
    }
  }
}

/**
 * Menentukan metadata rentang Periode Kerja untuk satu baris PERIODS (memprioritaskan CONFIG).
 *
 * @param {Object} row Baris PERIODS.
 * @param {Object=} scopeMap Peta opsional hasil loadPeriodScopeMap_().
 * @return {Object}
 */
function resolvePeriodScopeMeta_(row, scopeMap) {
  var pid = String((row && row.period_id) || '').trim();
  var map = scopeMap || loadPeriodScopeMap_(true);
  var saved = map[pid];
  if (saved && saved.scopeType) {
    return computeWorkPeriodScopeMeta_({
      periodId: pid,
      scopeType: saved.scopeType,
      year: saved.startYear || saved.year || row.year,
      endYear: saved.endYear || saved.year || row.year,
      month: saved.startMonth || row.month || 1,
      startMonth: saved.startMonth || row.month || 1,
      endMonth: saved.endMonth || saved.startMonth || row.month || 1,
      quarter: saved.quarter || row.quarter || 'Q1',
      semester: saved.semester || row.semester || 'S1'
    });
  }
  if (pid === 'PRD-ALL') {
    return computeWorkPeriodScopeMeta_({ periodId: pid, scopeType: 'ALL', year: Number(row && row.year) || new Date().getFullYear() });
  }
  var custMatch = pid.match(/^PRD-(\d{4})(\d{2})-(\d{4})(\d{2})$/);
  if (custMatch) {
    return computeWorkPeriodScopeMeta_({
      periodId: pid,
      scopeType: 'CUSTOM',
      startYear: Number(custMatch[1]),
      startMonth: Number(custMatch[2]),
      endYear: Number(custMatch[3]),
      endMonth: Number(custMatch[4])
    });
  }
  var qIdMatch = pid.match(/^PRD-(\d{4})-(Q[1-4])$/);
  if (qIdMatch) {
    return computeWorkPeriodScopeMeta_({ periodId: pid, scopeType: 'QUARTER', year: Number(qIdMatch[1]), quarter: qIdMatch[2] });
  }
  var sIdMatch = pid.match(/^PRD-(\d{4})-(S[1-2])$/);
  if (sIdMatch) {
    return computeWorkPeriodScopeMeta_({ periodId: pid, scopeType: 'SEMESTER', year: Number(sIdMatch[1]), semester: sIdMatch[1] });
  }
  var yIdMatch = pid.match(/^PRD-(\d{4})-ALL$/);
  if (yIdMatch) {
    return computeWorkPeriodScopeMeta_({ periodId: pid, scopeType: 'YEAR', year: Number(yIdMatch[1]) });
  }
  var year = Number(row && row.year) || 0;
  var month = Number(row && row.month) || 0;
  if ((!year || !month) && pid) {
    var parsed = parseYearMonthFromPeriodId_(pid);
    if (parsed) { year = parsed.year; month = parsed.month; }
  }
  if (year >= 1900 && month >= 1 && month <= 12) {
    return computeWorkPeriodScopeMeta_({ periodId: pid || buildPeriodId(year, month), scopeType: 'MONTH', year: year, month: month });
  }
  var fallbackRawLabel = (row && row.label instanceof Date) ? '' : String((row && row.label) || '');
  var safeLbl = (!isCorruptedPeriodLabel_(fallbackRawLabel, '') ? fallbackRawLabel : pid);
  return {
    periodId: pid,
    scopeType: 'MONTH',
    scopeLabel: 'Bulanan',
    year: year,
    month: month,
    startMonth: month,
    endMonth: month,
    quarter: String((row && row.quarter) || ''),
    quarterLabel: PERIOD_QUARTER_LABELS_[String((row && row.quarter) || '')] || String((row && row.quarter) || ''),
    semester: String((row && row.semester) || ''),
    semesterLabel: PERIOD_SEMESTER_LABELS_[String((row && row.semester) || '')] || String((row && row.semester) || ''),
    label: safeLbl,
    coveredPeriodIds: pid && APP_PATTERNS.PERIOD_ID.test(pid) ? [pid] : [],
    coveredRangeLabel: safeLbl
  };
}

/**
 * Mengekspansi satu ID Periode Kerja (atau baris PERIODS) menjadi daftar PRD-YYYY-MM yang tercakup.
 *
 * @param {string|Object} periodIdOrRow
 * @param {Object=} options { useCache?: boolean, scopeMap?: Object, periodRows?: Array<Object> }
 * @return {Array<string>}
 */
function expandWorkPeriodToDataPeriodIds_(periodIdOrRow, options) {
  var opts = (options && typeof options === 'object') ? options : {};
  var scopeMap = opts.scopeMap || loadPeriodScopeMap_(opts.useCache !== false);
  if (periodIdOrRow && typeof periodIdOrRow === 'object') {
    return resolvePeriodScopeMeta_(periodIdOrRow, scopeMap).coveredPeriodIds.slice();
  }
  var pid = String(periodIdOrRow || '').trim().toUpperCase();
  if (!pid || pid === 'ALL') return [];
  var row = null;
  if (Array.isArray(opts.periodRows)) {
    for (var i = 0; i < opts.periodRows.length; i++) {
      if (String(opts.periodRows[i].period_id || '') === pid) { row = opts.periodRows[i]; break; }
    }
  } else {
    row = dbFindById(APP_SHEET_NAMES.PERIODS, pid, { useCache: opts.useCache !== false });
  }
  if (row) {
    return resolvePeriodScopeMeta_(row, scopeMap).coveredPeriodIds.slice();
  }
  return resolvePeriodScopeMeta_({ period_id: pid }, scopeMap).coveredPeriodIds.slice();
}

/**
 * Mengembalikan peta lookup { 'PRD-YYYY-MM': true } untuk filter query master/verifikasi.
 * Mengembalikan null bila filter kosong/'ALL' (berarti tampilkan semua periode).
 *
 * @param {string} periodFilter
 * @param {boolean=} useCache
 * @return {?Object<string, boolean>}
 */
function resolveFilterDataPeriodIdSet_(periodFilter, useCache) {
  var clean = String(periodFilter || '').trim().toUpperCase();
  if (!clean || clean === 'ALL' || clean === 'PRD-ALL') return null;
  var covered = expandWorkPeriodToDataPeriodIds_(clean, { useCache: useCache !== false });
  if (!covered.length) {
    var fallbackSet = {};
    fallbackSet[clean] = true;
    return fallbackSet;
  }
  var set = {};
  for (var i = 0; i < covered.length; i++) {
    set[covered[i]] = true;
  }
  return set;
}

/**
 * Memeriksa apakah dua rentang bulan Periode Kerja saling beririsan (mendukung lintas tahun).
 */
function doPeriodScopesOverlap_(metaA, metaB) {
  if (!metaA || !metaB) return false;
  if (metaA.coversAllDataPeriods || metaB.coversAllDataPeriods) return true;
  var aStart = Number(metaA.year) * 12 + Number(metaA.startMonth);
  var aEnd = Number(metaA.endYear || metaA.year) * 12 + Number(metaA.endMonth);
  var bStart = Number(metaB.year) * 12 + Number(metaB.startMonth);
  var bEnd = Number(metaB.endYear || metaB.year) * 12 + Number(metaB.endMonth);
  return aStart <= bEnd && bStart <= aEnd;
}

/**
 * Memeriksa apakah suatu bulan TMT (PRD-YYYY-MM) boleh dimutasi berdasarkan Periode Kerja Aktif.
 *
 * @param {string} dataPeriodId Bulan TMT format PRD-YYYY-MM.
 * @param {Object=} options { allowOutsideActiveIfUnregistered?: boolean }
 * @return {{allowed: boolean, code: ?string, message: ?string, field: ?string}}
 */
function evaluateDataPeriodMutability_(dataPeriodId, options) {
  var opts = (options && typeof options === 'object') ? options : {};
  var pid = String(dataPeriodId || '').trim().toUpperCase();
  if (!pid) return { allowed: true, code: null, message: null, field: null };

  var allPeriods = dbFindAll(APP_SHEET_NAMES.PERIODS, { useCache: false });
  if (!allPeriods.length) {
    return { allowed: true, code: null, message: null, field: null };
  }
  var scopeMap = loadPeriodScopeMap_(false);
  var directRow = null;
  var directMeta = null;
  var activeList = [];
  var reopenedCovers = [];
  var lockedCover = null;

  for (var i = 0; i < allPeriods.length; i++) {
    var row = allPeriods[i];
    if (!row || !row.period_id) continue;
    var meta = resolvePeriodScopeMeta_(row, scopeMap);
    var st = String(row.period_status || '').trim().toUpperCase();
    var covers = meta.coveredPeriodIds.indexOf(pid) !== -1;

    if (String(row.period_id) === pid) {
      directRow = row;
      directMeta = meta;
    }
    if (st === APP_PERIOD_STATUS.AKTIF) {
      activeList.push({ row: row, meta: meta });
    } else if (covers && st === APP_PERIOD_STATUS.DIBUKA_KEMBALI) {
      reopenedCovers.push({ row: row, meta: meta });
    } else if (covers && (st === APP_PERIOD_STATUS.DITUTUP || st === APP_PERIOD_STATUS.ARSIP) && meta.scopeType === 'MONTH') {
      lockedCover = { row: row, meta: meta, status: st };
    }
  }

  // 1. Jika bulan TMT itu sendiri terdaftar sebagai Periode Kerja Bulanan yang DITUTUP/ARSIP, tolak.
  if (lockedCover) {
    return {
      allowed: false,
      code: API_ERROR_CODES.PERIOD_CLOSED,
      message: 'Periode ' + pid + ' berstatus ' + lockedCover.status + ' (terkunci / read-only) dan tidak dapat diubah.',
      field: 'periodId'
    };
  }
  if (directRow && directMeta && directMeta.scopeType === 'MONTH') {
    var directSt = String(directRow.period_status || '').trim().toUpperCase();
    if (directSt === APP_PERIOD_STATUS.DITUTUP || directSt === APP_PERIOD_STATUS.ARSIP) {
      return {
        allowed: false,
        code: API_ERROR_CODES.PERIOD_CLOSED,
        message: 'Periode ' + pid + ' berstatus ' + directSt + ' (terkunci / read-only) dan tidak dapat diubah.',
        field: 'periodId'
      };
    }
  }

  // 2. Cek apakah bulan TMT tercakup dalam Periode Kerja AKTIF atau DIBUKA_KEMBALI.
  for (var a = 0; a < activeList.length; a++) {
    if (activeList[a].meta.coversAllDataPeriods === true || activeList[a].meta.coveredPeriodIds.indexOf(pid) !== -1) {
      return { allowed: true, code: null, message: null, field: null };
    }
  }
  if (reopenedCovers.length > 0) {
    return { allowed: true, code: null, message: null, field: null };
  }

  // 3. Jika ada Periode Kerja AKTIF, data di luar rentangnya bersifat read-only.
  if (activeList.length > 0) {
    if (opts.allowOutsideActiveIfUnregistered === true && !directRow) {
      return { allowed: true, code: null, message: null, field: null };
    }
    var activeLabel = activeList[0].meta.label || activeList[0].row.period_id;
    return {
      allowed: false,
      code: API_ERROR_CODES.PERIOD_CLOSED,
      message: 'Data bulan ' + pid + ' berada di luar rentang Periode Kerja Aktif (' + activeLabel + ') dan bersifat read-only.',
      field: 'periodId'
    };
  }

  // 4. Bila belum ada periode AKTIF, hormati status langsung baris bulan bila DRAFT/DITUTUP/ARSIP.
  if (directRow) {
    var dst = String(directRow.period_status || '').trim().toUpperCase();
    if (APP_MUTABLE_PERIOD_STATUSES.indexOf(dst) === -1) {
      return {
        allowed: false,
        code: API_ERROR_CODES.PERIOD_CLOSED,
        message: 'Periode ' + pid + ' berstatus ' + dst + ' dan tidak dapat diubah.',
        field: 'periodId'
      };
    }
  }

  return { allowed: true, code: null, message: null, field: null };
}

/**
 * Mengumpulkan peta boolean aktivitas verifikasi & dokumen per bulan TMT (PRD-YYYY-MM).
 */
function collectVerificationActivityByDataPeriod_(useCache) {
  var map = {};
  try {
    var allVer = dbFindAll(APP_SHEET_NAMES.VERIFICATION_RECORDS, { useCache: useCache !== false });
    for (var i = 0; i < allVer.length; i++) {
      var vr = allVer[i];
      if (!vr || !vr.period_id) continue;
      var ds = String(vr.derived_status || '').trim().toUpperCase();
      var hasAct = vr.is_checked === true
        || (ds && ds !== APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI)
        || Boolean(String(vr.verified_by || '').trim())
        || Boolean(String(vr.active_document_id || '').trim());
      if (hasAct) map[String(vr.period_id).trim()] = true;
    }
  } catch (eVer) {
    // Abaikan jika sheet belum ada pada mock minimal.
  }
  try {
    var allDocs = dbFindAll(APP_SHEET_NAMES.DOCUMENT_RECORDS, { useCache: useCache !== false });
    for (var j = 0; j < allDocs.length; j++) {
      var dr = allDocs[j];
      if (dr && dr.period_id) map[String(dr.period_id).trim()] = true;
    }
  } catch (eDoc) {
    // Abaikan jika sheet belum ada pada mock minimal.
  }
  return map;
}

/**
 * Memformat baris PERIODS menjadi DTO terstandarisasi untuk respons API & UI.
 *
 * @param {?Object} row Baris PERIODS dari DB.
 * @param {Object=} extraCounts { pensiun, mutasi, kp, total, snapshotCount, hasVerificationActivity }.
 * @param {Object=} scopeMap Peta metadata rentang hasil loadPeriodScopeMap_().
 * @return {?Object}
 */
function formatPeriodDto_(row, extraCounts, scopeMap) {
  if (!row) return null;
  var meta = resolvePeriodScopeMeta_(row, scopeMap);
  var status = String(row.period_status || APP_PERIOD_STATUS.DRAFT).trim().toUpperCase();
  var isMutable = APP_MUTABLE_PERIOD_STATUSES.indexOf(status) !== -1;
  var isLocked = status === APP_PERIOD_STATUS.DITUTUP || status === APP_PERIOD_STATUS.ARSIP;
  var snapshotCount = (extraCounts && Number(extraCounts.snapshotCount)) || 0;
  var hasSnapshot = snapshotCount > 0;
  var hasVerificationActivity = Boolean(extraCounts && extraCounts.hasVerificationActivity === true);
  var canDeleteSafely = status === APP_PERIOD_STATUS.DRAFT && !hasSnapshot && !hasVerificationActivity;

  var dto = {
    period_id: meta.periodId,
    periodId: meta.periodId,
    scopeType: meta.scopeType,
    scopeLabel: meta.scopeLabel,
    year: meta.year,
    endYear: meta.endYear || meta.year,
    month: meta.month,
    startMonth: meta.startMonth,
    endMonth: meta.endMonth,
    coveredPeriodIds: meta.coveredPeriodIds.slice(),
    coversAllDataPeriods: meta.coversAllDataPeriods === true,
    coveredRangeLabel: meta.coveredRangeLabel,
    quarter: meta.quarter,
    quarterLabel: meta.quarterLabel,
    semester: meta.semester,
    semesterLabel: meta.semesterLabel,
    label: meta.label,
    period_status: status,
    periodStatus: status,
    statusLabel: PERIOD_STATUS_LABELS_[status] || status,
    isMutable: isMutable,
    isLocked: isLocked,
    hasSnapshot: hasSnapshot,
    hasVerificationActivity: hasVerificationActivity,
    canDeleteSafely: canDeleteSafely,
    activated_at: String(row.activated_at || ''),
    activated_by: String(row.activated_by || ''),
    closed_at: String(row.closed_at || ''),
    closed_by: String(row.closed_by || ''),
    reopen_reason: String(row.reopen_reason || ''),
    notes: String(row.notes || ''),
    created_at: String(row.created_at || ''),
    created_by: String(row.created_by || ''),
    updated_at: String(row.updated_at || ''),
    updated_by: String(row.updated_by || ''),
    version: Number(row.version) || 1
  };

  if (extraCounts && typeof extraCounts === 'object') {
    dto.counts = {
      pensiun: Number(extraCounts.pensiun) || 0,
      mutasi: Number(extraCounts.mutasi) || 0,
      kp: Number(extraCounts.kp) || 0,
      total: Number(extraCounts.total) || 0,
      snapshotCount: snapshotCount
    };
  }
  return dto;
}

/**
 * Mencatat event siklus hidup periode ke AUDIT_LOG (append-only, best-effort).
 */
function writePeriodAuditLog_(actionType, periodId, beforeObj, afterObj, session, reason, requestId) {
  try {
    var actor = session || {};
    dbInsertRowLocked(APP_SHEET_NAMES.AUDIT_LOG, {
      timestamp: getWibTimestamp(),
      actor_username: String(actor.username || 'SYSTEM'),
      actor_role: String(actor.roleCode || ''),
      action_type: String(actionType || 'PERIOD_CHANGE'),
      entity_type: APP_SHEET_NAMES.PERIODS,
      entity_id: String(periodId || ''),
      nip: '',
      process_type: 'ALL',
      period_id: String(periodId || ''),
      field_name: 'period_status',
      old_value: beforeObj !== undefined && beforeObj !== null ? JSON.stringify(beforeObj) : '',
      new_value: afterObj !== undefined && afterObj !== null ? JSON.stringify(afterObj) : '',
      reason: String(reason || '').substring(0, 500),
      request_id: String(requestId || '')
    }, { entityType: DB_ENTITY_TYPES.AUDIT_LOG });
  } catch (err) {
    if (typeof console !== 'undefined' && console.error) {
      console.error('[PERIOD_AUDIT_ERROR]', (err && err.message) ? err.message : String(err));
    }
  }
}

/**
 * Mengumpulkan daftar period_id unik dari baris non-VOID MASTER_PENSIUN, MASTER_MUTASI, dan MASTER_KP.
 *
 * @param {boolean=} useCache
 * @return {{countsByPeriod: Object<string, Object>, discoveredIds: Array<string>}}
 */
function collectPeriodCountsFromMasterData_(useCache) {
  var countsByPeriod = {};
  var ensureBucket_ = function (pid) {
    if (!countsByPeriod[pid]) {
      countsByPeriod[pid] = { pensiun: 0, mutasi: 0, kp: 0, total: 0, snapshotCount: 0 };
    }
    return countsByPeriod[pid];
  };
  var sheets = [
    { name: APP_SHEET_NAMES.MASTER_PENSIUN, key: 'pensiun' },
    { name: APP_SHEET_NAMES.MASTER_MUTASI, key: 'mutasi' },
    { name: APP_SHEET_NAMES.MASTER_KP, key: 'kp' }
  ];
  for (var s = 0; s < sheets.length; s++) {
    var rows = dbFindAll(sheets[s].name, { useCache: useCache !== false });
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (!r || String(r.record_status || '').toUpperCase() === APP_RECORD_STATUS.VOID) continue;
      var pid = String(r.period_id || '').trim();
      if (!pid || !APP_PATTERNS.PERIOD_ID.test(pid)) continue;
      var bucket = ensureBucket_(pid);
      bucket[sheets[s].key] += 1;
      bucket.total += 1;
    }
  }
  try {
    var snaps = dbFindAll(APP_SHEET_NAMES.PERIOD_SNAPSHOTS, { useCache: false });
    for (var j = 0; j < snaps.length; j++) {
      var sn = snaps[j];
      if (!sn || !sn.period_id) continue;
      ensureBucket_(String(sn.period_id).trim()).snapshotCount += 1;
    }
  } catch (eSnap) {
    // Abaikan jika snapshot sheet belum ada pada mock minimal.
  }
  return {
    countsByPeriod: countsByPeriod,
    discoveredIds: Object.keys(countsByPeriod).sort()
  };
}

/**
 * Mengembalikan daftar ringkasan periode non-sensitif (untuk Navbar / Dashboard publik).
 *
 * @param {boolean=} useCache
 * @return {Array<Object>}
 */
/**
 * Memindai seluruh bulan TMT dari data master (digabung periode terdaftar) menjadi
 * pilihan siap pakai: Bulanan, Triwulan, Semester, Tahunan, dan Semua Periode.
 */
function buildAutoDetectedPeriodOptions_(scanned, rawPeriodRows, scopeMap) {
  var countsByPeriod = (scanned && scanned.countsByPeriod) || {};
  var monthIdSet = {};
  var discovered = (scanned && scanned.discoveredIds) || [];
  for (var d = 0; d < discovered.length; d++) {
    if (APP_PATTERNS.PERIOD_ID.test(discovered[d])) monthIdSet[discovered[d]] = true;
  }
  var rows = Array.isArray(rawPeriodRows) ? rawPeriodRows : [];
  for (var r = 0; r < rows.length; r++) {
    var rMeta = resolvePeriodScopeMeta_(rows[r], scopeMap);
    for (var cm = 0; cm < rMeta.coveredPeriodIds.length; cm++) {
      if (APP_PATTERNS.PERIOD_ID.test(rMeta.coveredPeriodIds[cm])) {
        monthIdSet[rMeta.coveredPeriodIds[cm]] = true;
      }
    }
  }

  var monthIds = Object.keys(monthIdSet).sort().reverse();
  var sumCounts_ = function (pids) {
    var acc = { pensiun: 0, mutasi: 0, kp: 0, total: 0 };
    for (var i = 0; i < pids.length; i++) {
      var b = countsByPeriod[pids[i]];
      if (!b) continue;
      acc.pensiun += Number(b.pensiun) || 0;
      acc.mutasi += Number(b.mutasi) || 0;
      acc.kp += Number(b.kp) || 0;
      acc.total += Number(b.total) || 0;
    }
    return acc;
  };

  var months = [];
  var qMap = {};
  var sMap = {};
  var yMap = {};
  for (var mi = 0; mi < monthIds.length; mi++) {
    var pid = monthIds[mi];
    var ym = parseYearMonthFromPeriodId_(pid);
    if (!ym) continue;
    var meta = computeWorkPeriodScopeMeta_({ scopeType: 'MONTH', year: ym.year, month: ym.month });
    var cnt = sumCounts_([pid]);
    months.push({
      periodId: pid,
      scopeType: 'MONTH',
      year: ym.year,
      month: ym.month,
      label: meta.label,
      coveredRangeLabel: meta.label,
      counts: cnt
    });
    var qKey = ym.year + '-' + meta.quarter;
    if (!qMap[qKey]) qMap[qKey] = { year: ym.year, quarter: meta.quarter, pids: [] };
    qMap[qKey].pids.push(pid);
    var sKey = ym.year + '-' + meta.semester;
    if (!sMap[sKey]) sMap[sKey] = { year: ym.year, semester: meta.semester, pids: [] };
    sMap[sKey].pids.push(pid);
    var yKey = String(ym.year);
    if (!yMap[yKey]) yMap[yKey] = { year: ym.year, pids: [] };
    yMap[yKey].pids.push(pid);
  }

  var quarters = Object.keys(qMap).sort().reverse().map(function (k) {
    var qObj = qMap[k];
    var qMeta = computeWorkPeriodScopeMeta_({ scopeType: 'QUARTER', year: qObj.year, quarter: qObj.quarter });
    return {
      periodId: qMeta.periodId,
      scopeType: 'QUARTER',
      year: qObj.year,
      quarter: qObj.quarter,
      label: qMeta.label,
      coveredRangeLabel: qMeta.coveredRangeLabel,
      monthCount: qObj.pids.length,
      counts: sumCounts_(qObj.pids)
    };
  });

  var semesters = Object.keys(sMap).sort().reverse().map(function (k) {
    var sObj = sMap[k];
    var sMeta = computeWorkPeriodScopeMeta_({ scopeType: 'SEMESTER', year: sObj.year, semester: sObj.semester });
    return {
      periodId: sMeta.periodId,
      scopeType: 'SEMESTER',
      year: sObj.year,
      semester: sObj.semester,
      label: sMeta.label,
      coveredRangeLabel: sMeta.coveredRangeLabel,
      monthCount: sObj.pids.length,
      counts: sumCounts_(sObj.pids)
    };
  });

  var years = Object.keys(yMap).sort().reverse().map(function (k) {
    var yObj = yMap[k];
    var yMeta = computeWorkPeriodScopeMeta_({ scopeType: 'YEAR', year: yObj.year });
    return {
      periodId: yMeta.periodId,
      scopeType: 'YEAR',
      year: yObj.year,
      label: yMeta.label,
      coveredRangeLabel: yMeta.coveredRangeLabel,
      monthCount: yObj.pids.length,
      counts: sumCounts_(yObj.pids)
    };
  });

  return {
    months: months,
    quarters: quarters,
    semesters: semesters,
    years: years,
    allSummary: {
      periodId: 'PRD-ALL',
      scopeType: 'ALL',
      label: 'Semua Periode',
      coveredRangeLabel: 'Seluruh bulan TMT',
      monthCount: monthIds.length,
      counts: sumCounts_(monthIds)
    }
  };
}

function listCompactPeriodSummaries_(useCache) {
  var rows = dbFindAll(APP_SHEET_NAMES.PERIODS, { useCache: useCache !== false });
  var scopeMap = loadPeriodScopeMap_(useCache !== false);
  rows.sort(function (a, b) {
    return String(b.period_id || '').localeCompare(String(a.period_id || ''));
  });
  var out = [];
  var coveredSet = {};
  for (var i = 0; i < rows.length; i++) {
    var dto = formatPeriodDto_(rows[i], null, scopeMap);
    coveredSet[dto.periodId] = true;
    for (var cm = 0; cm < dto.coveredPeriodIds.length; cm++) {
      coveredSet[dto.coveredPeriodIds[cm]] = true;
    }
    out.push({
      periodId: dto.periodId,
      scopeType: dto.scopeType,
      scopeLabel: dto.scopeLabel,
      year: dto.year,
      month: dto.month,
      startMonth: dto.startMonth,
      endMonth: dto.endMonth,
      coveredPeriodIds: dto.coveredPeriodIds,
      coveredRangeLabel: dto.coveredRangeLabel,
      quarter: dto.quarter,
      quarterLabel: dto.quarterLabel,
      semester: dto.semester,
      semesterLabel: dto.semesterLabel,
      label: dto.label,
      periodStatus: dto.periodStatus,
      statusLabel: dto.statusLabel,
      isMutable: dto.isMutable,
      isLocked: dto.isLocked
    });
  }
  // Tambahkan bulan TMT terdeteksi otomatis yang belum terdaftar sebagai wadah periode kerja.
  try {
    var scanned = collectPeriodCountsFromMasterData_(useCache !== false);
    var autoIds = (scanned.discoveredIds || []).slice().sort().reverse();
    for (var ai = 0; ai < autoIds.length; ai++) {
      var apid = autoIds[ai];
      if (coveredSet[apid]) continue;
      var aym = parseYearMonthFromPeriodId_(apid);
      if (!aym) continue;
      var aMeta = computeWorkPeriodScopeMeta_({ scopeType: 'MONTH', year: aym.year, month: aym.month });
      out.push({
        periodId: apid,
        scopeType: 'MONTH',
        scopeLabel: 'Bulanan',
        year: aym.year,
        month: aym.month,
        startMonth: aym.month,
        endMonth: aym.month,
        coveredPeriodIds: [apid],
        coveredRangeLabel: aMeta.label,
        quarter: aMeta.quarter,
        quarterLabel: aMeta.quarterLabel,
        semester: aMeta.semester,
        semesterLabel: aMeta.semesterLabel,
        label: aMeta.label,
        periodStatus: 'TERDETEKSI',
        statusLabel: 'Data TMT',
        isMutable: false,
        isLocked: false,
        isAutoDetected: true
      });
    }
  } catch (eAuto) {
    // Abaikan jika master belum siap pada mock minimal.
  }
  return out;
}

/**
 * Menurunkan periode kerja lain yang masih AKTIF menjadi DRAFT (strict single active working period rule).
 * Dipanggil di dalam blok withDbScriptLock.
 *
 * @param {string} excludePeriodId
 * @param {string} actor
 * @param {string} ts
 * @return {Array<string>} Daftar period_id yang diubah.
 */
function deactivateOtherActivePeriods_(excludePeriodId, actor, ts) {
  var all = dbFindAll(APP_SHEET_NAMES.PERIODS, { useCache: false });
  var updates = [];
  var changedIds = [];
  for (var i = 0; i < all.length; i++) {
    var p = all[i];
    if (!p || p.period_id === excludePeriodId) continue;
    if (String(p.period_status || '').toUpperCase() === APP_PERIOD_STATUS.AKTIF) {
      changedIds.push(p.period_id);
      updates.push({
        id: p.period_id,
        expectedVersion: Number(p.version) || 1,
        patch: {
          period_status: APP_PERIOD_STATUS.DRAFT,
          updated_at: ts,
          updated_by: actor
        }
      });
    }
  }
  if (updates.length > 0) {
    dbBatchUpdateRows(APP_SHEET_NAMES.PERIODS, updates, { incrementVersion: true });
  }
  return changedIds;
}

/**
 * Mendaftarkan seluruh route API Fase 8 (Period & History) secara idempoten.
 */
function registerPeriodRoutes() {
  registerApiRoute('getPeriodList', {
    requiresAuth: true,
    resource: 'PERIODS',
    permissionAction: 'VIEW',
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Daftar periode bulanan beserta pemetaan Triwulan/Semester/Tahun dan statistik jumlah berkas.',
    handler: handleGetPeriodList_
  });

  registerApiRoute('createPeriod', {
    requiresAuth: true,
    resource: 'PERIODS',
    permissionAction: 'MANAGE',
    allowedRoles: ['SUPER_ADMIN', 'ADMIN', 'TIM_MUKESRA'],
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Membuat periode bulanan baru (cegah duplikasi tahun+bulan, pemetaan otomatis T1–T4/S1–S2).',
    handler: handleCreatePeriod_
  });

  registerApiRoute('bulkCreatePeriods', {
    requiresAuth: true,
    resource: 'PERIODS',
    permissionAction: 'MANAGE',
    allowedRoles: ['SUPER_ADMIN', 'ADMIN', 'TIM_MUKESRA'],
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Membuat periode secara massal (1 Triwulan / 1 Tahun) berstatus DRAFT secara idempoten.',
    handler: handleBulkCreatePeriods_
  });

  registerApiRoute('repairPeriodLabels', {
    requiresAuth: true,
    resource: 'PERIODS',
    permissionAction: 'MANAGE',
    allowedRoles: ['SUPER_ADMIN', 'ADMIN', 'TIM_MUKESRA'],
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Memperbaiki fisik label Bulan / Tahun terkorupsi (Date parsing Sheets) menjadi Plain Text baku.',
    handler: handleRepairPeriodLabels_
  });

  registerApiRoute('updatePeriod', {
    requiresAuth: true,
    resource: 'PERIODS',
    permissionAction: 'MANAGE',
    allowedRoles: ['SUPER_ADMIN', 'ADMIN', 'TIM_MUKESRA'],
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Mengubah rentang atau catatan Periode Kerja tanpa menghapus/menimpa data pegawai.',
    handler: handleUpdatePeriod_
  });

  registerApiRoute('deletePeriod', {
    requiresAuth: true,
    resource: 'PERIODS',
    permissionAction: 'MANAGE',
    allowedRoles: ['SUPER_ADMIN', 'ADMIN', 'TIM_MUKESRA'],
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Menghapus wadah konfigurasi Periode Kerja secara aman (data pegawai tetap utuh).',
    handler: handleDeletePeriod_
  });

  registerApiRoute('getPeriodAuditLogs', {
    requiresAuth: true,
    resource: 'PERIODS',
    permissionAction: 'VIEW',
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Riwayat aktivitas siklus hidup Periode Kerja dari AUDIT_LOG.',
    handler: handleGetPeriodAuditLogs_
  });

  registerApiRoute('activatePeriod', {
    requiresAuth: true,
    resource: 'PERIODS',
    permissionAction: 'MANAGE',
    allowedRoles: ['SUPER_ADMIN', 'ADMIN', 'TIM_MUKESRA'],
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Menetapkan satu periode sebagai periode aktif operasional.',
    handler: handleActivatePeriod_
  });

  registerApiRoute('activateWorkPeriod', {
    requiresAuth: true,
    resource: 'PERIODS',
    permissionAction: 'MANAGE',
    allowedRoles: ['SUPER_ADMIN', 'ADMIN', 'TIM_MUKESRA'],
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Auto-upsert & aktifkan 1-klik Periode Kerja dari hasil deteksi otomatis (Bulanan/Triwulan/Semester/Tahunan/Semua/Kustom).',
    handler: handleActivateWorkPeriod_
  });

  registerApiRoute('closePeriod', {
    requiresAuth: true,
    resource: 'PERIODS',
    permissionAction: 'MANAGE',
    allowedRoles: ['SUPER_ADMIN', 'ADMIN', 'TIM_MUKESRA'],
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Menutup & mengunci periode serta membuat snapshot ringkasan akhir periode.',
    handler: handleClosePeriod_
  });

  registerApiRoute('archivePeriod', {
    requiresAuth: true,
    resource: 'PERIODS',
    permissionAction: 'MANAGE',
    allowedRoles: ['SUPER_ADMIN', 'ADMIN', 'TIM_MUKESRA'],
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Mengarsipkan periode yang sudah ditutup menjadi ARSIP (read-only).',
    handler: handleArchivePeriod_
  });

  registerApiRoute('reopenPeriod', {
    requiresAuth: true,
    resource: 'PERIODS',
    permissionAction: 'REOPEN',
    allowedRoles: ['SUPER_ADMIN', 'ADMIN'],
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Membuka kunci periode DITUTUP/ARSIP oleh Admin/Super Admin dengan alasan wajib.',
    handler: handleReopenPeriod_
  });

  registerApiRoute('syncPeriodsFromData', {
    requiresAuth: true,
    resource: 'PERIODS',
    permissionAction: 'MANAGE',
    allowedRoles: ['SUPER_ADMIN', 'ADMIN', 'TIM_MUKESRA'],
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Mendaftarkan otomatis period_id eksisting Fase 6/7 ke sheet PERIODS secara idempoten.',
    handler: handleSyncPeriodsFromData_
  });

  if (typeof handlePreviewCarryForward_ === 'function') {
    registerApiRoute('previewCarryForward', {
      requiresAuth: true,
      resource: 'PERIODS',
      permissionAction: 'MANAGE',
      allowedRoles: ['SUPER_ADMIN', 'ADMIN', 'TIM_MUKESRA'],
      skipPeriodCheck: true,
      skipRecordLockCheck: true,
      override: true,
      description: 'Pratinjau kandidat carry forward dari periode sumber ke periode tujuan.',
      handler: handlePreviewCarryForward_
    });
  }

  if (typeof handleExecuteCarryForward_ === 'function') {
    registerApiRoute('executeCarryForward', {
      requiresAuth: true,
      resource: 'PERIODS',
      permissionAction: 'MANAGE',
      allowedRoles: ['SUPER_ADMIN', 'ADMIN', 'TIM_MUKESRA'],
      skipPeriodCheck: true,
      skipRecordLockCheck: true,
      override: true,
      description: 'Menjalankan carry forward data idempoten tanpa mengubah histori periode sumber.',
      handler: handleExecuteCarryForward_
    });
  }

  if (typeof handleGetPeriodSnapshots_ === 'function') {
    registerApiRoute('getPeriodSnapshots', {
      requiresAuth: true,
      resource: 'PERIODS',
      permissionAction: 'VIEW',
      skipPeriodCheck: true,
      skipRecordLockCheck: true,
      override: true,
      description: 'Daftar snapshot ringkasan akhir periode.',
      handler: handleGetPeriodSnapshots_
    });
  }

  if (typeof handleGetPeriodAnalytics_ === 'function') {
    registerApiRoute('getPeriodAnalytics', {
      requiresAuth: true,
      resource: 'PERIODS',
      permissionAction: 'VIEW',
      skipPeriodCheck: true,
      skipRecordLockCheck: true,
      override: true,
      description: 'Analisis & rekap lintas periode (Bulan, Triwulan, Semester, Tahun).',
      handler: handleGetPeriodAnalytics_
    });
  }

  if (typeof handleGetPublicPeriodAnalytics_ === 'function') {
    registerApiRoute('getPublicPeriodAnalytics', {
      requiresAuth: false,
      override: true,
      description: 'Rekap agregat lintas periode publik read-only (tanpa NIP, No. HP, tautan dokumen, atau catatan internal).',
      handler: handleGetPublicPeriodAnalytics_
    });
  }

  if (typeof handleGetEmployeePeriodHistory_ === 'function') {
    registerApiRoute('getEmployeePeriodHistory', {
      requiresAuth: true,
      resource: 'PERIODS',
      permissionAction: 'VIEW',
      skipPeriodCheck: true,
      skipRecordLockCheck: true,
      override: true,
      description: 'Matriks riwayat perkembangan verifikasi 6 tim pegawai lintas periode.',
      handler: handleGetEmployeePeriodHistory_
    });
  }
}

/**
 * Handler: getPeriodList
 */
function handleGetPeriodList_(context) {
  var p = (context && context.payload) || {};
  if (p.forceRefresh === true && typeof invalidateDbSheetCache === 'function') {
    invalidateDbSheetCache(APP_SHEET_NAMES.PERIODS);
    invalidateDbSheetCache(APP_SHEET_NAMES.CONFIG);
  }
  var includeCounts = p.includeCounts !== false;
  var yearFilter = (p.year !== undefined && p.year !== null && p.year !== '') ? Number(p.year) : null;
  var statusFilter = String(p.status || p.periodStatus || '').trim().toUpperCase();

  var rawRows = dbFindAll(APP_SHEET_NAMES.PERIODS, { useCache: p.forceRefresh !== true });
  var scopeMap = loadPeriodScopeMap_(p.forceRefresh !== true);
  var coveredDataPeriodSet = {};
  var corruptedPeriodIds = [];
  for (var r = 0; r < rawRows.length; r++) {
    var rowItem = rawRows[r];
    var rid = String(rowItem.period_id || '');
    var rMeta = resolvePeriodScopeMeta_(rowItem, scopeMap);
    coveredDataPeriodSet[rid] = true;
    for (var cm = 0; cm < rMeta.coveredPeriodIds.length; cm++) {
      coveredDataPeriodSet[rMeta.coveredPeriodIds[cm]] = true;
    }
    if (rMeta.label && isCorruptedPeriodLabel_(rowItem.label, rMeta.label)) {
      corruptedPeriodIds.push(rid);
    }
  }

  var scanned = includeCounts ? collectPeriodCountsFromMasterData_(p.forceRefresh !== true) : { countsByPeriod: {}, discoveredIds: [] };
  var activityByDataPid = includeCounts ? collectVerificationActivityByDataPeriod_(p.forceRefresh !== true) : {};
  var unregisteredPeriodIds = scanned.discoveredIds.filter(function (pid) {
    return !coveredDataPeriodSet[pid];
  });

  var filtered = rawRows.filter(function (row) {
    if (yearFilter && Number(row.year) !== yearFilter) return false;
    if (statusFilter && String(row.period_status || '').toUpperCase() !== statusFilter) return false;
    return true;
  });

  filtered.sort(function (a, b) {
    return String(b.period_id || '').localeCompare(String(a.period_id || ''));
  });

  var computeCountsForRow_ = function (row) {
    if (!includeCounts) return undefined;
    var rMeta = resolvePeriodScopeMeta_(row, scopeMap);
    var agg = { pensiun: 0, mutasi: 0, kp: 0, total: 0, snapshotCount: 0, hasVerificationActivity: false };
    var pids = rMeta.coversAllDataPeriods ? scanned.discoveredIds : rMeta.coveredPeriodIds;
    for (var c = 0; c < pids.length; c++) {
      var dataPid = pids[c];
      var b = scanned.countsByPeriod[dataPid];
      if (b) {
        agg.pensiun += Number(b.pensiun) || 0;
        agg.mutasi += Number(b.mutasi) || 0;
        agg.kp += Number(b.kp) || 0;
        agg.total += Number(b.total) || 0;
      }
      if (activityByDataPid[dataPid]) agg.hasVerificationActivity = true;
    }
    var directSnap = scanned.countsByPeriod[String(row.period_id || '')];
    agg.snapshotCount = directSnap ? (Number(directSnap.snapshotCount) || 0) : 0;
    return agg;
  };

  var items = filtered.map(function (row) {
    return formatPeriodDto_(row, computeCountsForRow_(row), scopeMap);
  });

  var activeRow = null;
  for (var ai = 0; ai < rawRows.length; ai++) {
    if (String(rawRows[ai].period_status || '').toUpperCase() === APP_PERIOD_STATUS.AKTIF) {
      activeRow = rawRows[ai];
      break;
    }
  }

  var detectedOptions = includeCounts
    ? buildAutoDetectedPeriodOptions_(scanned, rawRows, scopeMap)
    : { months: [], quarters: [], semesters: [], years: [], allSummary: { periodId: 'PRD-ALL', scopeType: 'ALL', label: 'Semua Periode', monthCount: 0, counts: { pensiun: 0, mutasi: 0, kp: 0, total: 0 } } };

  return createApiSuccessResponse(
    {
      items: items,
      activePeriod: activeRow ? formatPeriodDto_(activeRow, computeCountsForRow_(activeRow), scopeMap) : null,
      detectedOptions: detectedOptions,
      unregisteredPeriodIds: unregisteredPeriodIds,
      corruptedLabelCount: corruptedPeriodIds.length,
      corruptedPeriodIds: corruptedPeriodIds,
      total: items.length
    },
    'Daftar periode berhasil diambil',
    null,
    context.requestId
  );
}

/**
 * Handler: createPeriod (mendukung Periode Kerja fleksibel: MONTH | QUARTER | SEMESTER | YEAR)
 */
function handleCreatePeriod_(context) {
  var p = (context && context.payload) || {};
  var rawScope = p.scopeType || p.scope_type || 'MONTH';
  var rawYear = p.year !== undefined ? p.year : null;
  var rawMonth = p.month !== undefined ? p.month : null;
  if ((rawYear === null || rawMonth === null) && p.periodId) {
    var parsed = parseYearMonthFromPeriodId_(p.periodId);
    if (parsed) {
      rawYear = parsed.year;
      rawMonth = parsed.month;
    }
  }
  var meta = computeWorkPeriodScopeMeta_({
    scopeType: rawScope,
    year: rawYear,
    month: rawMonth,
    quarter: p.quarter,
    semester: p.semester,
    startYear: p.startYear || p.start_year,
    startMonth: p.startMonth || p.start_month,
    endYear: p.endYear || p.end_year,
    endMonth: p.endMonth || p.end_month,
    startPeriodId: p.startPeriodId || p.start_period_id,
    endPeriodId: p.endPeriodId || p.end_period_id
  });
  var notes = String(p.notes || '').trim().substring(0, 500);
  var activateNow = p.activateNow === true || String(p.periodStatus || p.period_status || '').toUpperCase() === APP_PERIOD_STATUS.AKTIF;
  var actor = (context.session && context.session.username) || 'SYSTEM';
  var ts = getWibTimestamp();

  var result = withDbScriptLock(function () {
    var existing = dbFindAll(APP_SHEET_NAMES.PERIODS, { useCache: false });
    var scopeMap = loadPeriodScopeMap_(false);
    var overlappingPeriodIds = [];
    for (var i = 0; i < existing.length; i++) {
      var row = existing[i];
      var exMeta = resolvePeriodScopeMeta_(row, scopeMap);
      if (String(row.period_id || '') === meta.periodId) {
        throw createApiException(
          API_ERROR_CODES.VALIDATION_ERROR,
          'Periode ' + meta.label + ' (' + meta.periodId + ') sudah terdaftar. Duplikasi ditolak.',
          'periodId'
        );
      }
      if (exMeta.scopeType === meta.scopeType
        && exMeta.year === meta.year
        && (exMeta.endYear || exMeta.year) === (meta.endYear || meta.year)
        && exMeta.startMonth === meta.startMonth
        && exMeta.endMonth === meta.endMonth) {
        throw createApiException(
          API_ERROR_CODES.VALIDATION_ERROR,
          'Rentang ' + meta.label + ' sudah terdaftar pada periode ' + row.period_id + '.',
          'scopeType'
        );
      }
      if (doPeriodScopesOverlap_(exMeta, meta)) {
        overlappingPeriodIds.push(String(row.period_id));
      }
    }

    var deactivatedIds = [];
    if (activateNow) {
      deactivatedIds = deactivateOtherActivePeriods_(meta.periodId, actor, ts);
    }

    var newRow = {
      period_id: meta.periodId,
      year: meta.year,
      month: meta.startMonth,
      quarter: meta.quarter,
      semester: meta.semester,
      label: meta.label,
      period_status: activateNow ? APP_PERIOD_STATUS.AKTIF : APP_PERIOD_STATUS.DRAFT,
      activated_at: activateNow ? ts : '',
      activated_by: activateNow ? actor : '',
      closed_at: '',
      closed_by: '',
      reopen_reason: '',
      notes: notes,
      created_at: ts,
      created_by: actor,
      updated_at: ts,
      updated_by: actor,
      version: 1
    };

    var inserted = dbInsertRowLocked(APP_SHEET_NAMES.PERIODS, newRow);
    if (meta.scopeType !== 'MONTH') {
      savePeriodScopeConfig_(meta.periodId, meta, actor, ts);
    }
    var updatedScopeMap = loadPeriodScopeMap_(false);
    return {
      period: formatPeriodDto_(inserted.record, null, updatedScopeMap),
      deactivatedPeriodIds: deactivatedIds,
      overlappingPeriodIds: overlappingPeriodIds
    };
  });

  if (typeof invalidateDbSheetCache === 'function') {
    invalidateDbSheetCache(APP_SHEET_NAMES.PERIODS);
    invalidateDbSheetCache(APP_SHEET_NAMES.CONFIG);
  }

  writePeriodAuditLog_(
    'CREATE_PERIOD',
    result.period.periodId,
    null,
    {
      period_id: result.period.periodId,
      scopeType: result.period.scopeType,
      year: result.period.year,
      startMonth: result.period.startMonth,
      endMonth: result.period.endMonth,
      label: result.period.label,
      period_status: result.period.periodStatus,
      deactivatedPeriodIds: result.deactivatedPeriodIds
    },
    context.session,
    notes || ('Buat periode kerja ' + result.period.label),
    context.requestId
  );

  return createApiSuccessResponse(
    result,
    'Periode ' + result.period.label + ' berhasil dibuat (' + result.period.scopeLabel + ' · ' + result.period.coveredRangeLabel + ').',
    null,
    context.requestId
  );
}

/**
 * Handler: updatePeriod — mengubah rentang (Bulanan/Triwulan/Semester/Tahunan) atau catatan
 * wadah Periode Kerja tanpa menghapus atau menimpa data pegawai/histori bulanan.
 */
function handleUpdatePeriod_(context) {
  var p = (context && context.payload) || {};
  var periodId = assertValidOrThrow(validateWorkPeriodId_(p.periodId || p.period_id, true, 'periodId'));
  var rawExpected = p.expectedVersion !== undefined && p.expectedVersion !== null
    ? p.expectedVersion
    : context.expectedVersion;
  var actor = (context.session && context.session.username) || 'SYSTEM';
  var ts = getWibTimestamp();

  var result = withDbScriptLock(function () {
    var existing = dbFindById(APP_SHEET_NAMES.PERIODS, periodId, { useCache: false });
    if (!existing) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Periode tidak ditemukan: ' + periodId, 'periodId');
    }
    var curStatus = String(existing.period_status || '').toUpperCase();
    if (curStatus === APP_PERIOD_STATUS.DITUTUP || curStatus === APP_PERIOD_STATUS.ARSIP) {
      throw createApiException(
        API_ERROR_CODES.PERIOD_CLOSED,
        'Periode ' + periodId + ' berstatus ' + curStatus + ' (terkunci). Gunakan Buka Kunci terlebih dahulu sebelum mengubah rentang.',
        'periodId'
      );
    }

    var scopeMap = loadPeriodScopeMap_(false);
    var beforeMeta = resolvePeriodScopeMeta_(existing, scopeMap);
    var nextMeta = computeWorkPeriodScopeMeta_({
      periodId: periodId,
      scopeType: p.scopeType || p.scope_type || beforeMeta.scopeType,
      year: p.year !== undefined && p.year !== null && p.year !== '' ? p.year : beforeMeta.year,
      month: p.month !== undefined && p.month !== null && p.month !== '' ? p.month : beforeMeta.startMonth,
      quarter: p.quarter || beforeMeta.quarter,
      semester: p.semester || beforeMeta.semester,
      startYear: p.startYear || p.start_year,
      startMonth: p.startMonth || p.start_month,
      endYear: p.endYear || p.end_year,
      endMonth: p.endMonth || p.end_month,
      startPeriodId: p.startPeriodId || p.start_period_id,
      endPeriodId: p.endPeriodId || p.end_period_id
    });
    var notes = p.notes !== undefined ? String(p.notes || '').trim().substring(0, 500) : String(existing.notes || '');

    var all = dbFindAll(APP_SHEET_NAMES.PERIODS, { useCache: false });
    var overlappingPeriodIds = [];
    for (var i = 0; i < all.length; i++) {
      var other = all[i];
      if (!other || String(other.period_id) === periodId) continue;
      var otherMeta = resolvePeriodScopeMeta_(other, scopeMap);
      if (otherMeta.scopeType === nextMeta.scopeType
        && otherMeta.year === nextMeta.year
        && (otherMeta.endYear || otherMeta.year) === (nextMeta.endYear || nextMeta.year)
        && otherMeta.startMonth === nextMeta.startMonth
        && otherMeta.endMonth === nextMeta.endMonth) {
        throw createApiException(
          API_ERROR_CODES.VALIDATION_ERROR,
          'Rentang ' + nextMeta.label + ' sudah digunakan oleh periode ' + other.period_id + '.',
          'scopeType'
        );
      }
      if (doPeriodScopesOverlap_(otherMeta, nextMeta)) {
        overlappingPeriodIds.push(String(other.period_id));
      }
    }

    var expectedVer = (rawExpected !== undefined && rawExpected !== null && rawExpected !== '')
      ? validateExpectedVersion(rawExpected)
      : (Number(existing.version) || 1);

    var updated = dbUpdateRowWithVersion(APP_SHEET_NAMES.PERIODS, periodId, expectedVer, {
      year: nextMeta.year,
      month: nextMeta.startMonth,
      quarter: nextMeta.quarter,
      semester: nextMeta.semester,
      label: nextMeta.label,
      notes: notes,
      updated_at: ts,
      updated_by: actor
    });

    if (nextMeta.scopeType === 'MONTH') {
      deletePeriodScopeConfig_(periodId);
    } else {
      savePeriodScopeConfig_(periodId, nextMeta, actor, ts);
    }

    var newScopeMap = loadPeriodScopeMap_(false);
    return {
      before: {
        scopeType: beforeMeta.scopeType,
        year: beforeMeta.year,
        startMonth: beforeMeta.startMonth,
        endMonth: beforeMeta.endMonth,
        label: beforeMeta.label,
        notes: String(existing.notes || '')
      },
      period: formatPeriodDto_(updated.record, null, newScopeMap),
      overlappingPeriodIds: overlappingPeriodIds
    };
  });

  if (typeof invalidateDbSheetCache === 'function') {
    invalidateDbSheetCache(APP_SHEET_NAMES.PERIODS);
    invalidateDbSheetCache(APP_SHEET_NAMES.CONFIG);
  }

  writePeriodAuditLog_(
    'UPDATE_PERIOD',
    periodId,
    result.before,
    {
      scopeType: result.period.scopeType,
      year: result.period.year,
      startMonth: result.period.startMonth,
      endMonth: result.period.endMonth,
      label: result.period.label,
      notes: result.period.notes
    },
    context.session,
    'Edit rentang periode kerja ' + result.before.label + ' → ' + result.period.label,
    context.requestId
  );

  if (typeof dispatchRoleNotifications_ === 'function') {
    dispatchRoleNotifications_(['SUPER_ADMIN', 'ADMIN', 'TIM_MUKESRA'], {
      eventType: 'PERIOD_CHANGED',
      title: 'Rentang Periode Diperbarui',
      message: 'Periode ' + periodId + ' diubah dari "' + result.before.label + '" menjadi "' + result.period.label + '".',
      entityType: 'PERIODS',
      entityId: periodId,
      periodId: periodId
    });
  }

  return createApiSuccessResponse(
    { period: result.period, overlappingPeriodIds: result.overlappingPeriodIds },
    'Periode ' + periodId + ' berhasil diperbarui menjadi ' + result.period.label + '.',
    null,
    context.requestId
  );
}

/**
 * Handler: deletePeriod — menghapus HANYA wadah konfigurasi Periode Kerja (bukan data pegawai/dokumen).
 * Proteksi:
 * - Periode AKTIF tidak boleh dihapus langsung.
 * - Hapus biasa hanya untuk DRAFT tanpa Snapshot & tanpa aktivitas verifikasi.
 * - forceDelete hanya boleh oleh SUPER_ADMIN dengan alasan tertulis min. 5 karakter.
 */
function handleDeletePeriod_(context) {
  var p = (context && context.payload) || {};
  var periodId = assertValidOrThrow(validateWorkPeriodId_(p.periodId || p.period_id, true, 'periodId'));
  var forceDelete = p.forceDelete === true;
  var reason = String(p.reason || '').trim();
  var actorRole = String((context.session && context.session.roleCode) || '').toUpperCase();
  var rawExpected = p.expectedVersion !== undefined && p.expectedVersion !== null
    ? p.expectedVersion
    : context.expectedVersion;

  if (forceDelete) {
    if (actorRole !== APP_ROLES.SUPER_ADMIN) {
      throw createApiException(
        API_ERROR_CODES.RBAC_FORBIDDEN,
        'Penghapusan paksa periode yang memiliki snapshot/aktivitas hanya diizinkan untuk Super Admin.',
        'roleCode'
      );
    }
    if (reason.length < 5) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Alasan tertulis wajib diisi minimal 5 karakter untuk menghapus periode terlindungi.',
        'reason'
      );
    }
  }

  var result = withDbScriptLock(function () {
    var existing = dbFindById(APP_SHEET_NAMES.PERIODS, periodId, { useCache: false });
    if (!existing) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Periode tidak ditemukan: ' + periodId, 'periodId');
    }
    if (rawExpected !== undefined && rawExpected !== null && rawExpected !== '') {
      var expectedVer = validateExpectedVersion(rawExpected);
      if (Number(existing.version) !== expectedVer) {
        throw createApiException(
          API_ERROR_CODES.VERSION_CONFLICT,
          'Data periode sudah berubah oleh pengguna lain. Muat ulang halaman sebelum menghapus.',
          'expectedVersion'
        );
      }
    }

    var curStatus = String(existing.period_status || '').toUpperCase();
    if (curStatus === APP_PERIOD_STATUS.AKTIF) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Periode Kerja Aktif tidak dapat dihapus langsung. Aktifkan periode lain atau Tutup & Kunci terlebih dahulu.',
        'periodId'
      );
    }

    var scopeMap = loadPeriodScopeMap_(false);
    var meta = resolvePeriodScopeMeta_(existing, scopeMap);
    var snaps = [];
    try {
      snaps = dbFindByField(APP_SHEET_NAMES.PERIOD_SNAPSHOTS, 'period_id', periodId, { useCache: false });
    } catch (eSnap) {
      snaps = [];
    }
    var hasSnapshot = snaps.length > 0;
    var actMap = collectVerificationActivityByDataPeriod_(false);
    var hasActivity = meta.coveredPeriodIds.some(function (dp) { return Boolean(actMap[dp]); });

    if (!forceDelete && (curStatus !== APP_PERIOD_STATUS.DRAFT || hasSnapshot || hasActivity)) {
      var reasons = [];
      if (curStatus !== APP_PERIOD_STATUS.DRAFT) reasons.push('status ' + curStatus);
      if (hasSnapshot) reasons.push(snaps.length + ' snapshot');
      if (hasActivity) reasons.push('aktivitas verifikasi/dokumen');
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Periode ' + meta.label + ' tidak dapat dihapus biasa karena memiliki ' + reasons.join(', ')
          + '. Gunakan aksi Tutup & Kunci atau Arsipkan agar histori tetap aman.',
        'periodId'
      );
    }

    dbHardDeleteRowsByIds(APP_SHEET_NAMES.PERIODS, [periodId]);
    deletePeriodScopeConfig_(periodId);

    return {
      deletedPeriodId: periodId,
      before: {
        period_id: periodId,
        scopeType: meta.scopeType,
        label: meta.label,
        period_status: curStatus,
        hasSnapshot: hasSnapshot,
        hasVerificationActivity: hasActivity
      },
      forceDelete: forceDelete
    };
  });

  if (typeof invalidateDbSheetCache === 'function') {
    invalidateDbSheetCache(APP_SHEET_NAMES.PERIODS);
    invalidateDbSheetCache(APP_SHEET_NAMES.CONFIG);
  }

  writePeriodAuditLog_(
    'DELETE_PERIOD',
    periodId,
    result.before,
    { deleted: true, forceDelete: result.forceDelete },
    context.session,
    reason || ('Hapus wadah konfigurasi periode kerja ' + result.before.label + ' (data pegawai tidak dihapus).'),
    context.requestId
  );

  if (typeof dispatchRoleNotifications_ === 'function') {
    dispatchRoleNotifications_(['SUPER_ADMIN', 'ADMIN', 'TIM_MUKESRA'], {
      eventType: 'PERIOD_CHANGED',
      title: 'Periode Kerja Dihapus',
      message: 'Konfigurasi periode "' + result.before.label + '" (' + periodId + ') dihapus. Data master pegawai tetap utuh.',
      entityType: 'PERIODS',
      entityId: periodId,
      periodId: periodId
    });
  }

  return createApiSuccessResponse(
    { deletedPeriodId: periodId, forceDelete: result.forceDelete },
    'Konfigurasi periode kerja ' + result.before.label + ' berhasil dihapus. Data master pegawai dan dokumen tetap utuh.',
    null,
    context.requestId
  );
}

/**
 * Handler: getPeriodAuditLogs — mengambil riwayat aktivitas siklus hidup periode dari AUDIT_LOG.
 */
function handleGetPeriodAuditLogs_(context) {
  var p = (context && context.payload) || {};
  var periodFilter = String(p.periodId || p.period_id || '').trim().toUpperCase();
  var limit = Math.min(Math.max(Number(p.limit) || 50, 1), 200);
  var allLogs = dbFindAll(APP_SHEET_NAMES.AUDIT_LOG, { useCache: false });
  var matched = [];
  for (var i = allLogs.length - 1; i >= 0; i--) {
    var row = allLogs[i];
    if (!row) continue;
    var isPeriodLog = String(row.entity_type || '').toUpperCase() === APP_SHEET_NAMES.PERIODS
      || String(row.action_type || '').toUpperCase().indexOf('PERIOD') !== -1
      || String(row.action_type || '').toUpperCase() === 'CARRY_FORWARD';
    if (!isPeriodLog) continue;
    if (periodFilter && String(row.period_id || '').toUpperCase() !== periodFilter) continue;
    matched.push({
      auditId: String(row.audit_id || ''),
      timestamp: String(row.timestamp || ''),
      actor: String(row.actor_username || ''),
      actorRole: String(row.actor_role || ''),
      actionType: String(row.action_type || ''),
      periodId: String(row.period_id || row.entity_id || ''),
      oldValue: String(row.old_value || ''),
      newValue: String(row.new_value || ''),
      reason: String(row.reason || '')
    });
    if (matched.length >= limit) break;
  }
  return createApiSuccessResponse(
    { items: matched, total: matched.length },
    'Log aktivitas periode berhasil diambil',
    null,
    context.requestId
  );
}

/**
 * Handler: activatePeriod
 */
/**
 * Handler: activateWorkPeriod — auto-upsert & aktifkan 1-klik Periode Kerja dari deteksi otomatis
 * (Bulanan / Triwulan / Semester / Tahunan / Semua Periode / Rentang Kustom lintas tahun).
 */
function handleActivateWorkPeriod_(context) {
  var p = (context && context.payload) || {};
  var meta = computeWorkPeriodScopeMeta_({
    scopeType: p.scopeType || p.scope_type || 'MONTH',
    year: p.year,
    month: p.month,
    quarter: p.quarter,
    semester: p.semester,
    startYear: p.startYear || p.start_year,
    startMonth: p.startMonth || p.start_month,
    endYear: p.endYear || p.end_year,
    endMonth: p.endMonth || p.end_month,
    startPeriodId: p.startPeriodId || p.start_period_id,
    endPeriodId: p.endPeriodId || p.end_period_id
  });
  var notes = String(p.notes || '').trim().substring(0, 500);
  var actor = (context.session && context.session.username) || 'SYSTEM';
  var ts = getWibTimestamp();

  var result = withDbScriptLock(function () {
    var existingRows = dbFindAll(APP_SHEET_NAMES.PERIODS, { useCache: false });
    var scopeMap = loadPeriodScopeMap_(false);
    var matchedRow = null;
    for (var i = 0; i < existingRows.length; i++) {
      var r = existingRows[i];
      var rMeta = resolvePeriodScopeMeta_(r, scopeMap);
      if (String(r.period_id) === meta.periodId
        || (rMeta.scopeType === meta.scopeType
          && rMeta.year === meta.year
          && (rMeta.endYear || rMeta.year) === (meta.endYear || meta.year)
          && rMeta.startMonth === meta.startMonth
          && rMeta.endMonth === meta.endMonth)) {
        matchedRow = r;
        break;
      }
    }

    var targetId = matchedRow ? String(matchedRow.period_id) : meta.periodId;
    if (matchedRow) {
      var st = String(matchedRow.period_status || '').toUpperCase();
      if (st === APP_PERIOD_STATUS.DITUTUP || st === APP_PERIOD_STATUS.ARSIP) {
        throw createApiException(
          API_ERROR_CODES.PERIOD_CLOSED,
          'Periode ' + meta.label + ' (' + targetId + ') sedang berstatus ' + st + ' (terkunci). Gunakan Buka Kunci oleh Admin/Super Admin terlebih dahulu.',
          'periodId'
        );
      }
    }

    var deactivatedIds = deactivateOtherActivePeriods_(targetId, actor, ts);
    var savedRec;
    var actionType = 'ACTIVATE_PERIOD';
    if (matchedRow) {
      var patch = {
        period_status: APP_PERIOD_STATUS.AKTIF,
        activated_at: ts,
        activated_by: actor,
        updated_at: ts,
        updated_by: actor
      };
      if (notes) patch.notes = notes;
      savedRec = dbUpdateRowWithVersion(APP_SHEET_NAMES.PERIODS, targetId, Number(matchedRow.version) || 1, patch).record;
    } else {
      actionType = 'CREATE_AND_ACTIVATE_PERIOD';
      savedRec = dbInsertRowLocked(APP_SHEET_NAMES.PERIODS, {
        period_id: meta.periodId,
        year: meta.year,
        month: meta.startMonth,
        quarter: meta.quarter,
        semester: meta.semester,
        label: meta.label,
        period_status: APP_PERIOD_STATUS.AKTIF,
        activated_at: ts,
        activated_by: actor,
        closed_at: '',
        closed_by: '',
        reopen_reason: '',
        notes: notes || ('Diaktifkan otomatis (' + meta.scopeLabel + ').'),
        created_at: ts,
        created_by: actor,
        updated_at: ts,
        updated_by: actor,
        version: 1
      }).record;
      if (meta.scopeType !== 'MONTH') {
        savePeriodScopeConfig_(meta.periodId, meta, actor, ts);
      }
    }
    var updatedMap = loadPeriodScopeMap_(false);
    return {
      actionType: actionType,
      beforeStatus: matchedRow ? String(matchedRow.period_status || '') : null,
      period: formatPeriodDto_(savedRec, null, updatedMap),
      deactivatedPeriodIds: deactivatedIds
    };
  });

  if (typeof invalidateDbSheetCache === 'function') {
    invalidateDbSheetCache(APP_SHEET_NAMES.PERIODS);
    invalidateDbSheetCache(APP_SHEET_NAMES.CONFIG);
  }

  writePeriodAuditLog_(
    result.actionType,
    result.period.periodId,
    result.beforeStatus ? { period_status: result.beforeStatus } : null,
    {
      period_status: APP_PERIOD_STATUS.AKTIF,
      scopeType: result.period.scopeType,
      label: result.period.label,
      deactivatedPeriodIds: result.deactivatedPeriodIds
    },
    context.session,
    notes || ('Aktifkan periode kerja ' + result.period.label),
    context.requestId
  );

  if (typeof dispatchRoleNotifications_ === 'function') {
    dispatchRoleNotifications_(['SUPER_ADMIN', 'ADMIN', 'TIM_MUKESRA', 'ALL_AUTHENTICATED'], {
      eventType: 'PERIOD_CHANGED',
      title: 'Periode Kerja Aktif: ' + result.period.label,
      message: 'Periode kerja aktif sekarang ditetapkan ke "' + result.period.label + '" oleh ' + actor + '.',
      entityType: 'PERIODS',
      entityId: result.period.periodId,
      periodId: result.period.periodId
    });
  }

  return createApiSuccessResponse(
    { period: result.period, deactivatedPeriodIds: result.deactivatedPeriodIds },
    'Periode kerja ' + result.period.label + ' sekarang aktif.',
    null,
    context.requestId
  );
}

function handleActivatePeriod_(context) {
  var p = (context && context.payload) || {};
  var periodId = assertValidOrThrow(validateWorkPeriodId_(p.periodId || p.period_id, true, 'periodId'));
  var rawExpected = p.expectedVersion !== undefined && p.expectedVersion !== null
    ? p.expectedVersion
    : context.expectedVersion;
  var actor = (context.session && context.session.username) || 'SYSTEM';
  var ts = getWibTimestamp();

  var result = withDbScriptLock(function () {
    var existing = dbFindById(APP_SHEET_NAMES.PERIODS, periodId, { useCache: false });
    if (!existing) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Periode tidak ditemukan: ' + periodId, 'periodId');
    }
    var curStatus = String(existing.period_status || '').toUpperCase();
    if (curStatus === APP_PERIOD_STATUS.DITUTUP || curStatus === APP_PERIOD_STATUS.ARSIP) {
      throw createApiException(
        API_ERROR_CODES.PERIOD_CLOSED,
        'Periode ' + periodId + ' berstatus ' + curStatus + ' (terkunci). Gunakan aksi Buka Kunci (Reopen) oleh Admin/Super Admin terlebih dahulu.',
        'periodId'
      );
    }
    var expectedVer = (rawExpected !== undefined && rawExpected !== null && rawExpected !== '')
      ? validateExpectedVersion(rawExpected)
      : (Number(existing.version) || 1);

    var deactivatedIds = deactivateOtherActivePeriods_(periodId, actor, ts);
    var updated = dbUpdateRowWithVersion(APP_SHEET_NAMES.PERIODS, periodId, expectedVer, {
      period_status: APP_PERIOD_STATUS.AKTIF,
      activated_at: ts,
      activated_by: actor,
      updated_at: ts,
      updated_by: actor
    });
    return {
      beforeStatus: curStatus,
      period: formatPeriodDto_(updated.record),
      deactivatedPeriodIds: deactivatedIds
    };
  });

  if (typeof invalidateDbSheetCache === 'function') {
    invalidateDbSheetCache(APP_SHEET_NAMES.PERIODS);
  }

  writePeriodAuditLog_(
    'ACTIVATE_PERIOD',
    periodId,
    { period_status: result.beforeStatus },
    { period_status: result.period.periodStatus, deactivatedPeriodIds: result.deactivatedPeriodIds },
    context.session,
    'Aktifkan periode operasional ' + result.period.label,
    context.requestId
  );

  if (typeof dispatchRoleNotifications_ === 'function') {
    dispatchRoleNotifications_(['ALL_AUTHENTICATED'], {
      eventType: 'PERIOD_CHANGED',
      title: 'Periode Aktif: ' + result.period.label,
      message: 'Periode operasional "' + result.period.label + '" diaktifkan oleh ' + actor + '.',
      entityType: 'PERIODS',
      entityId: periodId,
      periodId: periodId
    });
  }

  return createApiSuccessResponse(
    { period: result.period, deactivatedPeriodIds: result.deactivatedPeriodIds },
    'Periode ' + result.period.label + ' sekarang menjadi Periode Aktif.',
    null,
    context.requestId
  );
}

/**
 * Handler: closePeriod — menutup & mengunci periode + membuat snapshot ringkasan akhir.
 */
function handleClosePeriod_(context) {
  var p = (context && context.payload) || {};
  var periodId = assertValidOrThrow(validateWorkPeriodId_(p.periodId || p.period_id, true, 'periodId'));
  var rawExpected = p.expectedVersion !== undefined && p.expectedVersion !== null
    ? p.expectedVersion
    : context.expectedVersion;
  var notes = String(p.notes || '').trim().substring(0, 500);
  var actor = (context.session && context.session.username) || 'SYSTEM';
  var ts = getWibTimestamp();

  var result = withDbScriptLock(function () {
    var existing = dbFindById(APP_SHEET_NAMES.PERIODS, periodId, { useCache: false });
    if (!existing) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Periode tidak ditemukan: ' + periodId, 'periodId');
    }
    var curStatus = String(existing.period_status || '').toUpperCase();
    if (curStatus === APP_PERIOD_STATUS.DITUTUP || curStatus === APP_PERIOD_STATUS.ARSIP) {
      throw createApiException(
        API_ERROR_CODES.PERIOD_CLOSED,
        'Periode ' + periodId + ' sudah berstatus ' + curStatus + ' (terkunci).',
        'periodId'
      );
    }
    var expectedVer = (rawExpected !== undefined && rawExpected !== null && rawExpected !== '')
      ? validateExpectedVersion(rawExpected)
      : (Number(existing.version) || 1);

    var snapshot = null;
    if (typeof createPeriodSnapshotForClose_ === 'function') {
      snapshot = createPeriodSnapshotForClose_(existing, 'CLOSE_SUMMARY', actor, ts);
    }

    var patch = {
      period_status: APP_PERIOD_STATUS.DITUTUP,
      closed_at: ts,
      closed_by: actor,
      updated_at: ts,
      updated_by: actor
    };
    if (notes) {
      patch.notes = notes;
    }

    var updated = dbUpdateRowWithVersion(APP_SHEET_NAMES.PERIODS, periodId, expectedVer, patch);
    return {
      beforeStatus: curStatus,
      period: formatPeriodDto_(updated.record),
      snapshot: snapshot
    };
  });

  if (typeof invalidateDbSheetCache === 'function') {
    invalidateDbSheetCache(APP_SHEET_NAMES.PERIODS);
  }

  writePeriodAuditLog_(
    'CLOSE_PERIOD',
    periodId,
    { period_status: result.beforeStatus },
    {
      period_status: APP_PERIOD_STATUS.DITUTUP,
      snapshot_id: result.snapshot ? result.snapshot.snapshotId : '',
      total_records: result.snapshot ? result.snapshot.totalRecords : 0
    },
    context.session,
    notes || ('Tutup & kunci periode ' + result.period.label + ' beserta snapshot.'),
    context.requestId
  );

  if (typeof dispatchRoleNotifications_ === 'function') {
    dispatchRoleNotifications_(['SUPER_ADMIN', 'ADMIN', 'TIM_MUKESRA', 'ALL_AUTHENTICATED'], {
      eventType: 'PERIOD_CHANGED',
      title: 'Periode Ditutup: ' + result.period.label,
      message: 'Periode "' + result.period.label + '" telah dikunci (read-only) dan snapshot disimpan oleh ' + actor + '.',
      entityType: 'PERIODS',
      entityId: periodId,
      periodId: periodId
    });
  }

  return createApiSuccessResponse(
    { period: result.period, snapshot: result.snapshot },
    'Periode ' + result.period.label + ' berhasil ditutup, dikunci (read-only), dan snapshot telah disimpan.',
    null,
    context.requestId
  );
}

/**
 * Handler: archivePeriod — mengubah status DITUTUP -> ARSIP.
 */
function handleArchivePeriod_(context) {
  var p = (context && context.payload) || {};
  var periodId = assertValidOrThrow(validateWorkPeriodId_(p.periodId || p.period_id, true, 'periodId'));
  var rawExpected = p.expectedVersion !== undefined && p.expectedVersion !== null
    ? p.expectedVersion
    : context.expectedVersion;
  var actor = (context.session && context.session.username) || 'SYSTEM';
  var ts = getWibTimestamp();

  var result = withDbScriptLock(function () {
    var existing = dbFindById(APP_SHEET_NAMES.PERIODS, periodId, { useCache: false });
    if (!existing) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Periode tidak ditemukan: ' + periodId, 'periodId');
    }
    var curStatus = String(existing.period_status || '').toUpperCase();
    if (curStatus !== APP_PERIOD_STATUS.DITUTUP) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Hanya periode berstatus DITUTUP yang dapat diarsipkan. Status saat ini: ' + curStatus + '.',
        'periodId'
      );
    }
    var expectedVer = (rawExpected !== undefined && rawExpected !== null && rawExpected !== '')
      ? validateExpectedVersion(rawExpected)
      : (Number(existing.version) || 1);

    var updated = dbUpdateRowWithVersion(APP_SHEET_NAMES.PERIODS, periodId, expectedVer, {
      period_status: APP_PERIOD_STATUS.ARSIP,
      updated_at: ts,
      updated_by: actor
    });
    return { beforeStatus: curStatus, period: formatPeriodDto_(updated.record) };
  });

  if (typeof invalidateDbSheetCache === 'function') {
    invalidateDbSheetCache(APP_SHEET_NAMES.PERIODS);
  }

  writePeriodAuditLog_(
    'ARCHIVE_PERIOD',
    periodId,
    { period_status: result.beforeStatus },
    { period_status: APP_PERIOD_STATUS.ARSIP },
    context.session,
    'Arsipkan periode ' + result.period.label,
    context.requestId
  );

  return createApiSuccessResponse(
    { period: result.period },
    'Periode ' + result.period.label + ' berhasil diarsipkan (read-only).',
    null,
    context.requestId
  );
}

/**
 * Handler: reopenPeriod — khusus ADMIN / SUPER_ADMIN, wajib alasan tertulis min. 5 karakter.
 */
function handleReopenPeriod_(context) {
  var actorRole = String((context.session && context.session.roleCode) || '').toUpperCase();
  if (actorRole !== APP_ROLES.ADMIN && actorRole !== APP_ROLES.SUPER_ADMIN) {
    throw createApiException(
      API_ERROR_CODES.RBAC_FORBIDDEN,
      'Hanya Admin atau Super Admin yang berwenang membuka kunci periode.',
      'roleCode'
    );
  }
  var p = (context && context.payload) || {};
  var periodId = assertValidOrThrow(validateWorkPeriodId_(p.periodId || p.period_id, true, 'periodId'));
  var reason = String(p.reason || p.reopenReason || p.reopen_reason || '').trim();
  if (reason.length < 5) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Alasan pembukaan kunci periode wajib diisi minimal 5 karakter.',
      'reason'
    );
  }
  var rawExpected = p.expectedVersion !== undefined && p.expectedVersion !== null
    ? p.expectedVersion
    : context.expectedVersion;
  var actor = (context.session && context.session.username) || 'SYSTEM';
  var ts = getWibTimestamp();

  var result = withDbScriptLock(function () {
    var existing = dbFindById(APP_SHEET_NAMES.PERIODS, periodId, { useCache: false });
    if (!existing) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Periode tidak ditemukan: ' + periodId, 'periodId');
    }
    var curStatus = String(existing.period_status || '').toUpperCase();
    if (curStatus !== APP_PERIOD_STATUS.DITUTUP && curStatus !== APP_PERIOD_STATUS.ARSIP) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Hanya periode berstatus DITUTUP atau ARSIP yang dapat dibuka kuncinya. Status saat ini: ' + curStatus + '.',
        'periodId'
      );
    }
    var expectedVer = (rawExpected !== undefined && rawExpected !== null && rawExpected !== '')
      ? validateExpectedVersion(rawExpected)
      : (Number(existing.version) || 1);

    var updated = dbUpdateRowWithVersion(APP_SHEET_NAMES.PERIODS, periodId, expectedVer, {
      period_status: APP_PERIOD_STATUS.DIBUKA_KEMBALI,
      reopen_reason: reason.substring(0, 500),
      updated_at: ts,
      updated_by: actor
    });
    return { beforeStatus: curStatus, period: formatPeriodDto_(updated.record) };
  });

  if (typeof invalidateDbSheetCache === 'function') {
    invalidateDbSheetCache(APP_SHEET_NAMES.PERIODS);
  }

  writePeriodAuditLog_(
    'REOPEN',
    periodId,
    { period_status: result.beforeStatus },
    { period_status: APP_PERIOD_STATUS.DIBUKA_KEMBALI, reopen_reason: reason.substring(0, 500) },
    context.session,
    reason,
    context.requestId
  );

  if (typeof dispatchRoleNotifications_ === 'function') {
    dispatchRoleNotifications_(['SUPER_ADMIN', 'ADMIN', 'TIM_MUKESRA'], {
      eventType: 'PERIOD_CHANGED',
      title: 'Periode Dibuka Kembali: ' + result.period.label,
      message: 'Periode "' + result.period.label + '" dibuka kembali oleh ' + actor + '. Alasan: ' + reason,
      entityType: 'PERIODS',
      entityId: periodId,
      periodId: periodId
    });
  }

  return createApiSuccessResponse(
    { period: result.period },
    'Periode ' + result.period.label + ' berhasil dibuka kembali dan tercatat di Audit Log.',
    null,
    context.requestId
  );
}

/**
 * Memperbaiki seluruh baris PERIODS yang nilai label-nya terkonversi menjadi Date atau
 * tidak sesuai dengan ejaan Indonesia baku. Dipanggil dalam withDbScriptLock.
 *
 * @param {string} actor Username pelaksana.
 * @param {string} ts Timestamp WIB.
 * @return {{repairedCount: number, repairedPeriodIds: Array<string>}}
 */
function repairCorruptedPeriodLabels_(actor, ts) {
  var rows = dbFindAll(APP_SHEET_NAMES.PERIODS, { useCache: false });
  var scopeMap = loadPeriodScopeMap_(false);
  var repairedPeriodIds = [];
  for (var i = 0; i < rows.length; i++) {
    var row = rows[i];
    var pid = String(row.period_id || '').trim();
    if (!pid) continue;
    var meta = resolvePeriodScopeMeta_(row, scopeMap);
    if (!meta.label) continue;
    if (isCorruptedPeriodLabel_(row.label, meta.label)) {
      dbUpdateRow(APP_SHEET_NAMES.PERIODS, pid, {
        label: meta.label,
        quarter: meta.quarter,
        semester: meta.semester,
        updated_at: ts,
        updated_by: actor
      });
      repairedPeriodIds.push(pid);
    }
  }
  return {
    repairedCount: repairedPeriodIds.length,
    repairedPeriodIds: repairedPeriodIds
  };
}

/**
 * Handler: repairPeriodLabels — memperbaiki fisik label Bulan / Tahun terkorupsi menjadi Plain Text baku.
 */
function handleRepairPeriodLabels_(context) {
  var actor = (context.session && context.session.username) || 'SYSTEM';
  var ts = getWibTimestamp();
  var result = withDbScriptLock(function () {
    return repairCorruptedPeriodLabels_(actor, ts);
  });

  if (result.repairedCount > 0) {
    if (typeof invalidateDbSheetCache === 'function') {
      invalidateDbSheetCache(APP_SHEET_NAMES.PERIODS);
    }
    writePeriodAuditLog_(
      'REPAIR_PERIOD_LABELS',
      result.repairedPeriodIds[0] || '',
      null,
      result,
      context.session,
      'Perbaikan ' + result.repairedCount + ' label periode terkorupsi menjadi Plain Text Indonesia baku.',
      context.requestId
    );
  }

  return createApiSuccessResponse(
    result,
    result.repairedCount > 0
      ? ('Berhasil memperbaiki ' + result.repairedCount + ' label periode (' + result.repairedPeriodIds.join(', ') + ').')
      : 'Seluruh label periode sudah sesuai format Indonesia baku.',
    null,
    context.requestId
  );
}

/**
 * Runner khusus GAS Editor lingkungan DEV untuk memperbaiki fisik label periode terkorupsi
 * (mis. PRD-2027-04, PRD-2027-09, PRD-2027-11) menjadi Plain Text (@) Indonesia baku.
 * Ditolak secara tegas pada lingkungan PROD.
 *
 * @return {{repairedCount: number, repairedPeriodIds: Array<string>}}
 */
function repairPeriodLabelsDev() {
  var env = (typeof getAppEnvironment === 'function') ? String(getAppEnvironment() || '').toUpperCase() : '';
  if (env !== 'DEV') {
    throw createApiException(
      API_ERROR_CODES.RBAC_FORBIDDEN,
      'Fungsi repairPeriodLabelsDev() hanya boleh dijalankan pada lingkungan DEV.',
      'APP_ENV'
    );
  }
  var ts = getWibTimestamp();
  var result = withDbScriptLock(function () {
    return repairCorruptedPeriodLabels_('DEV_SCRIPT', ts);
  });
  if (result.repairedCount > 0) {
    if (typeof invalidateDbSheetCache === 'function') {
      invalidateDbSheetCache(APP_SHEET_NAMES.PERIODS);
    }
    writePeriodAuditLog_(
      'REPAIR_PERIOD_LABELS_DEV',
      result.repairedPeriodIds[0] || '',
      null,
      result,
      { username: 'DEV_SCRIPT', roleCode: APP_ROLES.SUPER_ADMIN },
      'Perbaikan DEV label periode terkorupsi menjadi Plain Text (@).',
      ''
    );
  }
  return result;
}

/**
 * Handler: bulkCreatePeriods — membuat 1 Triwulan (3 bulan) atau 1 Tahun (12 bulan) sekaligus
 * berstatus DRAFT secara idempoten (bulan yang sudah ada dilewati tanpa menimpa histori).
 */
function handleBulkCreatePeriods_(context) {
  var p = (context && context.payload) || {};
  var mode = String(p.mode || '').trim().toUpperCase();
  if (mode !== 'QUARTER' && mode !== 'YEAR') {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Mode pembuatan massal wajib QUARTER (3 bulan) atau YEAR (12 bulan).',
      'mode'
    );
  }
  var yearNum = Number(p.year);
  if (typeof p.year === 'boolean' || !isFinite(yearNum) || Math.floor(yearNum) !== yearNum || yearNum < 1900 || yearNum > 2100) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Tahun periode wajib bilangan bulat antara 1900 dan 2100.',
      'year'
    );
  }

  var targetMonths = [];
  var scopeLabel = '';
  if (mode === 'QUARTER') {
    var qRaw = String(p.quarter || '').trim().toUpperCase();
    var qMatch = qRaw.match(/^(?:Q|T)?([1-4])$/);
    if (!qMatch) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Pilihan Triwulan wajib Q1, Q2, Q3, atau Q4.',
        'quarter'
      );
    }
    var qNum = Number(qMatch[1]);
    var startM = (qNum - 1) * 3 + 1;
    targetMonths = [startM, startM + 1, startM + 2];
    scopeLabel = 'Triwulan ' + qNum + ' ' + yearNum;
  } else {
    for (var m = 1; m <= 12; m++) targetMonths.push(m);
    scopeLabel = 'Tahun ' + yearNum;
  }

  var notes = String(p.notes || '').trim().substring(0, 500);
  var actor = (context.session && context.session.username) || 'SYSTEM';
  var ts = getWibTimestamp();

  var result = withDbScriptLock(function () {
    var existing = dbFindAll(APP_SHEET_NAMES.PERIODS, { useCache: false });
    var existingIdMap = {};
    var existingYmMap = {};
    for (var i = 0; i < existing.length; i++) {
      var r = existing[i];
      if (r.period_id) existingIdMap[String(r.period_id)] = true;
      if (r.year && r.month) existingYmMap[String(Number(r.year)) + '-' + String(Number(r.month))] = true;
    }

    var toInsert = [];
    var skippedPeriodIds = [];
    for (var k = 0; k < targetMonths.length; k++) {
      var meta = computePeriodHierarchyMeta_(yearNum, targetMonths[k]);
      var ymKey = String(meta.year) + '-' + String(meta.month);
      if (existingIdMap[meta.periodId] || existingYmMap[ymKey]) {
        skippedPeriodIds.push(meta.periodId);
        continue;
      }
      toInsert.push({
        period_id: meta.periodId,
        year: meta.year,
        month: meta.month,
        quarter: meta.quarter,
        semester: meta.semester,
        label: meta.label,
        period_status: APP_PERIOD_STATUS.DRAFT,
        activated_at: '',
        activated_by: '',
        closed_at: '',
        closed_by: '',
        reopen_reason: '',
        notes: notes || ('Dibuat massal (' + scopeLabel + ').'),
        created_at: ts,
        created_by: actor,
        updated_at: ts,
        updated_by: actor,
        version: 1
      });
    }

    if (!toInsert.length) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Seluruh periode untuk ' + scopeLabel + ' sudah terdaftar (' + skippedPeriodIds.join(', ') + '). Tidak ada periode baru yang ditambahkan.',
        'year'
      );
    }

    var inserted = dbInsertRows(APP_SHEET_NAMES.PERIODS, toInsert);
    return {
      mode: mode,
      year: yearNum,
      scopeLabel: scopeLabel,
      createdCount: inserted.records.length,
      skippedCount: skippedPeriodIds.length,
      createdPeriods: inserted.records.map(function (rec) { return formatPeriodDto_(rec); }),
      skippedPeriodIds: skippedPeriodIds
    };
  });

  if (typeof invalidateDbSheetCache === 'function') {
    invalidateDbSheetCache(APP_SHEET_NAMES.PERIODS);
  }

  writePeriodAuditLog_(
    'BULK_CREATE_PERIODS',
    result.createdPeriods[0] ? result.createdPeriods[0].periodId : '',
    null,
    {
      mode: mode,
      year: yearNum,
      createdCount: result.createdCount,
      skippedCount: result.skippedCount,
      skippedPeriodIds: result.skippedPeriodIds
    },
    context.session,
    'Pembuatan massal ' + result.createdCount + ' periode (' + scopeLabel + ')'
      + (result.skippedCount ? (', melewati ' + result.skippedCount + ' duplikat.') : '.'),
    context.requestId
  );

  var msg = 'Berhasil membuat ' + result.createdCount + ' periode Draft untuk ' + scopeLabel + '.';
  if (result.skippedCount > 0) {
    msg += ' ' + result.skippedCount + ' periode yang sudah ada dilewati.';
  }
  return createApiSuccessResponse(result, msg, null, context.requestId);
}

/**
 * Handler: syncPeriodsFromData — mendaftarkan otomatis period_id yang sudah ada di data Fase 6/7
 * ke tabel PERIODS secara idempoten tanpa mengubah data master atau verifikasi.
 */
function handleSyncPeriodsFromData_(context) {
  var actor = (context.session && context.session.username) || 'SYSTEM';
  var ts = getWibTimestamp();

  var result = withDbScriptLock(function () {
    var existingRows = dbFindAll(APP_SHEET_NAMES.PERIODS, { useCache: false });
    var existingMap = {};
    var hasActive = false;
    for (var i = 0; i < existingRows.length; i++) {
      var r = existingRows[i];
      existingMap[String(r.period_id || '')] = true;
      if (String(r.period_status || '').toUpperCase() === APP_PERIOD_STATUS.AKTIF) {
        hasActive = true;
      }
    }

    var scanned = collectPeriodCountsFromMasterData_(false);
    var missingIds = scanned.discoveredIds.filter(function (pid) {
      return !existingMap[pid];
    });
    var repaired = repairCorruptedPeriodLabels_(actor, ts);
    if (!missingIds.length) {
      return {
        registeredCount: 0,
        registeredPeriodIds: [],
        activatedPeriodId: '',
        repairedLabelCount: repaired.repairedCount,
        repairedPeriodIds: repaired.repairedPeriodIds
      };
    }

    var latestMissing = missingIds[missingIds.length - 1];
    var activatedPeriodId = '';
    var toInsert = missingIds.map(function (pid) {
      var ym = parseYearMonthFromPeriodId_(pid);
      var meta = computePeriodHierarchyMeta_(ym.year, ym.month);
      var makeActive = !hasActive && pid === latestMissing;
      if (makeActive) {
        hasActive = true;
        activatedPeriodId = pid;
      }
      return {
        period_id: meta.periodId,
        year: meta.year,
        month: meta.month,
        quarter: meta.quarter,
        semester: meta.semester,
        label: meta.label,
        period_status: makeActive ? APP_PERIOD_STATUS.AKTIF : APP_PERIOD_STATUS.DRAFT,
        activated_at: makeActive ? ts : '',
        activated_by: makeActive ? actor : '',
        closed_at: '',
        closed_by: '',
        reopen_reason: '',
        notes: 'Terdaftar otomatis dari sinkronisasi data eksisting Fase 6/7.',
        created_at: ts,
        created_by: actor,
        updated_at: ts,
        updated_by: actor,
        version: 1
      };
    });

    dbInsertRows(APP_SHEET_NAMES.PERIODS, toInsert);
    return {
      registeredCount: toInsert.length,
      registeredPeriodIds: missingIds,
      activatedPeriodId: activatedPeriodId,
      repairedLabelCount: repaired.repairedCount,
      repairedPeriodIds: repaired.repairedPeriodIds
    };
  });

  if (result.registeredCount > 0 || result.repairedLabelCount > 0) {
    if (typeof invalidateDbSheetCache === 'function') {
      invalidateDbSheetCache(APP_SHEET_NAMES.PERIODS);
    }
    writePeriodAuditLog_(
      'SYNC_PERIODS',
      result.activatedPeriodId || result.registeredPeriodIds[0] || result.repairedPeriodIds[0] || '',
      null,
      result,
      context.session,
      'Sinkronisasi otomatis ' + result.registeredCount + ' periode dari data eksisting'
        + (result.repairedLabelCount ? (' & perbaikan ' + result.repairedLabelCount + ' label terkorupsi.') : '.'),
      context.requestId
    );
  }

  var syncParts = [];
  if (result.registeredCount > 0) syncParts.push('menyinkronkan ' + result.registeredCount + ' periode');
  if (result.repairedLabelCount > 0) syncParts.push('memperbaiki ' + result.repairedLabelCount + ' label periode');
  return createApiSuccessResponse(
    result,
    syncParts.length > 0
      ? ('Berhasil ' + syncParts.join(' dan ') + '.')
      : 'Seluruh periode dan label Bulan / Tahun sudah sesuai.',
    null,
    context.requestId
  );
}
