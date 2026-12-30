/**
 * @fileoverview Registrasi endpoint API Laporan & Export (read-only).
 *
 * Fase 9 — Dashboard & Reporting · Modul 9.5 (Export dan Laporan)
 * Pemilik: Agent 12 — Reporting Engineer
 *
 * Prinsip:
 * - Zero akses langsung ke SpreadsheetApp, DriveApp, CacheService, atau LockService.
 * - Kedua endpoint wajib autentikasi (publik ditolak AUTH_UNAUTHENTICATED).
 */

/**
 * Mendaftarkan seluruh route API Laporan & Export ke App_Router.gs.
 */
function registerReportRoutes() {
  registerApiRoute('generateReport', {
    requiresAuth: true,
    resource: 'REPORTS',
    permissionAction: 'VIEW',
    override: true,
    description: 'Menyusun laporan terfilter (ringkasan KPI, analisis 6 tim, tren, & pratinjau nominatif ter-redaksi RBAC).',
    handler: handleGenerateReport_
  });

  registerApiRoute('exportFilteredData', {
    requiresAuth: true,
    resource: 'REPORTS',
    permissionAction: 'EXPORT',
    override: true,
    description: 'Export CSV UTF-8 BOM anti formula injection atau PRINT_DATA untuk cetak/PDF sesuai filter & RBAC, tercatat di AUDIT_LOG.',
    handler: handleExportFilteredData_
  });
}

/**
 * Handler: generateReport
 */
function handleGenerateReport_(context) {
  var p = (context && context.payload) || {};
  var report = buildExecutiveAndNominativeReport_(p, context.session);
  return createApiSuccessResponse(
    report,
    'Laporan berhasil disusun.',
    { pagination: report.pagination },
    context.requestId
  );
}

/**
 * Handler: exportFilteredData
 */
function handleExportFilteredData_(context) {
  var p = (context && context.payload) || {};
  var exportRes = generateFilteredExportPayload_(p, context.session, context.requestId);
  return createApiSuccessResponse(
    exportRes,
    'Export laporan siap (' + exportRes.rowCount + ' baris).',
    null,
    context.requestId
  );
}
