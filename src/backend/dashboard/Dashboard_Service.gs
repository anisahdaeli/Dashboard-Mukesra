/**
 * @fileoverview Registrasi endpoint API Dashboard Utama & Analisis 6 Tim.
 *
 * Fase 9 — Dashboard & Reporting · Modul 9.2 & 9.3
 * Pemilik: Agent 11 — Dashboard Analytics Engineer
 *
 * Prinsip:
 * - Zero akses langsung ke SpreadsheetApp, DriveApp, CacheService, atau LockService.
 * - Endpoint publik getPublicDashboardSummary murni mengembalikan agregat zero-PII.
 */

/**
 * Mendaftarkan seluruh route API Dashboard & Statistik ke App_Router.gs.
 */
function registerDashboardRoutes() {
  registerApiRoute('getDashboardSummary', {
    requiresAuth: true,
    resource: 'DASHBOARD',
    permissionAction: 'VIEW',
    override: true,
    description: 'Ringkasan eksekutif KPI, status kunci, progres 6 tim, 3 layanan, perhatian cepat, dan slot SLA (OPEN-05-SLA).',
    handler: handleGetDashboardSummary_
  });

  registerApiRoute('getTeamProgress', {
    requiresAuth: true,
    resource: 'DASHBOARD',
    permissionAction: 'VIEW',
    override: true,
    description: 'Perbandingan capaian 6 tim berdasarkan 4 status berkas aktual dan peringkat tim.',
    handler: handleGetTeamProgress_
  });

  registerApiRoute('getTrendAnalytics', {
    requiresAuth: true,
    resource: 'DASHBOARD',
    permissionAction: 'VIEW',
    override: true,
    description: 'Tren progres penyelesaian bulanan kronologis lintas Pensiun, Mutasi, dan KP.',
    handler: handleGetTrendAnalytics_
  });

  registerApiRoute('getPublicDashboardSummary', {
    requiresAuth: false,
    override: true,
    description: 'Ringkasan agregat non-PII untuk Mode Monitoring Publik (tanpa NIP, nama, No. HP, atau URL dokumen).',
    handler: handleGetPublicDashboardSummary_
  });
}

/**
 * Menormalkan parameter filter dashboard dari payload request.
 * @param {Object} payload
 * @return {Object}
 */
function normalizeDashboardQueryParams_(payload) {
  var p = (payload && typeof payload === 'object') ? payload : {};
  return {
    periodId: p.periodId !== undefined ? p.periodId : (p.period_id || ''),
    rangeType: p.rangeType || p.range_type || '',
    year: p.year,
    value: p.value,
    startPeriodId: p.startPeriodId || p.start_period_id || '',
    endPeriodId: p.endPeriodId || p.end_period_id || '',
    processType: p.processType || p.process_type || 'ALL',
    search: p.search || '',
    filters: (p.filters && typeof p.filters === 'object') ? p.filters : {},
    useActiveDefault: p.useActiveDefault === true
  };
}

/**
 * Handler: getDashboardSummary
 */
function handleGetDashboardSummary_(context) {
  var p = (context && context.payload) || {};
  var params = normalizeDashboardQueryParams_(p);
  var summary = computeUnifiedDashboardMetrics_(params, {
    useCache: p.forceRefresh !== true,
    publicMode: false
  });
  return createApiSuccessResponse(
    summary,
    'Ringkasan KPI dashboard berhasil dimuat.',
    null,
    context.requestId
  );
}

/**
 * Handler: getTeamProgress
 */
function handleGetTeamProgress_(context) {
  var p = (context && context.payload) || {};
  var params = normalizeDashboardQueryParams_(p);
  var summary = computeUnifiedDashboardMetrics_(params, {
    useCache: p.forceRefresh !== true,
    publicMode: false
  });
  return createApiSuccessResponse(
    {
      periodContext: summary.periodContext,
      byTeam: summary.byTeam,
      teamRanking: summary.teamRanking,
      attention: summary.attention
    },
    'Analisis progres 6 tim berhasil dimuat.',
    null,
    context.requestId
  );
}

/**
 * Handler: getTrendAnalytics
 */
function handleGetTrendAnalytics_(context) {
  var p = (context && context.payload) || {};
  var params = normalizeDashboardQueryParams_(p);
  var summary = computeUnifiedDashboardMetrics_(params, {
    useCache: p.forceRefresh !== true,
    publicMode: false
  });
  return createApiSuccessResponse(
    {
      periodContext: summary.periodContext,
      byProcess: summary.byProcess,
      monthlyTrend: summary.monthlyTrend
    },
    'Tren progres layanan berhasil dimuat.',
    null,
    context.requestId
  );
}

/**
 * Handler publik: getPublicDashboardSummary (strict agregat non-PII).
 */
function handleGetPublicDashboardSummary_(context) {
  var p = (context && context.payload) || {};
  var params = normalizeDashboardQueryParams_(p);
  var cacheKey = 'PUBSUM|' + buildDashboardMetricsCacheKey_(params, true);

  if (p.forceRefresh !== true && typeof dbReadPublicCache === 'function') {
    var cached = dbReadPublicCache(cacheKey);
    if (cached && cached.kpi && cached.byTeam) {
      return createApiSuccessResponse(
        cached,
        'Ringkasan agregat publik berhasil dimuat (cache).',
        null,
        context.requestId
      );
    }
  }

  var summary = computeUnifiedDashboardMetrics_(params, {
    useCache: p.forceRefresh !== true,
    publicMode: true
  });
  var safePayload = {
    unitLabel: summary.unitLabel,
    publicMode: true,
    periodContext: summary.periodContext,
    activePeriod: summary.activePeriod,
    periodSwitcherGroups: summary.periodSwitcherGroups,
    availablePeriods: summary.availablePeriods,
    kpi: summary.kpi,
    byProcess: summary.byProcess,
    byTeam: summary.byTeam,
    teamRanking: summary.teamRanking,
    attention: summary.attention,
    monthlyTrend: summary.monthlyTrend,
    sla: summary.sla
  };

  if (typeof dbWritePublicCache === 'function') {
    dbWritePublicCache(cacheKey, safePayload, 180);
  }
  return createApiSuccessResponse(
    safePayload,
    'Ringkasan agregat publik berhasil dimuat.',
    null,
    context.requestId
  );
}
