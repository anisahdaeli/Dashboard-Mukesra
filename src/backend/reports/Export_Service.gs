/**
 * @fileoverview Layanan ekspor laporan aman (CSV UTF-8 BOM + data cetak PDF)
 * dengan proteksi CSV Formula Injection, Plain Text 18 digit NIP/No. HP,
 * redaksi kolom RBAC, dan pencatatan wajib ke AUDIT_LOG.
 *
 * Fase 9 — Dashboard & Reporting · Modul 9.5 (Export dan Laporan)
 * Pemilik: Agent 12 — Reporting Engineer
 */

/**
 * Meng-escape satu sel CSV secara ketat terhadap CSV Formula Injection (RFC-4180 + Excel).
 *
 * @param {*} value Nilai sel mentah.
 * @param {boolean=} forcePlainText True untuk menjaga angka panjang (NIP, No. HP, LKSDM) sebagai teks di Excel.
 * @return {string}
 */
function sanitizeCsvExportCell_(value, forcePlainText) {
  var str = (value === null || typeof value === 'undefined') ? '' : String(value);
  str = str.replace(/\u0000/g, '');
  if (forcePlainText && str && /^[0-9]+$/.test(str)) {
    return '="' + str + '"';
  }
  // Netralkan awalan berbahaya formula injection termasuk bila diawali spasi/tab.
  if (/^[=+\-@\t\r]/.test(str) || /^\s+[=+\-@]/.test(str)) {
    str = "'" + str;
  }
  if (str.indexOf('"') !== -1 || str.indexOf(',') !== -1 || str.indexOf('\n') !== -1 || str.indexOf('\r') !== -1) {
    return '"' + str.replace(/"/g, '""') + '"';
  }
  return str;
}

/**
 * Meratakan objek baris laporan ter-redaksi agar cocok dengan daftar kolom CSV.
 * @param {Object} redactedRow
 * @return {Object}
 */
function flattenRedactedRowForExport_(redactedRow) {
  var flat = Object.assign({}, redactedRow);
  var teams = (redactedRow && redactedRow.verifications) || {};
  for (var i = 0; i < DASH_CANONICAL_TEAM_ORDER_.length; i++) {
    var tc = DASH_CANONICAL_TEAM_ORDER_[i];
    var v = teams[tc] || {};
    flat[tc + '_status'] = v.statusLabel || 'Belum Ada';
    flat[tc + '_method'] = v.fulfillmentMethod || '';
    flat[tc + '_notes'] = v.notes || '';
  }
  return flat;
}

/**
 * Membangun string CSV UTF-8 lengkap dengan BOM (\uFEFF) untuk kompatibilitas Excel Indonesia.
 *
 * @param {Array<Object>} rows
 * @param {Array<{key: string, label: string, plainText?: boolean}>} columns
 * @return {string}
 */
function buildSafeUtf8Csv_(rows, columns) {
  var cols = Array.isArray(columns) ? columns : [];
  var list = Array.isArray(rows) ? rows : [];
  var lines = [];
  lines.push(cols.map(function (c) {
    return sanitizeCsvExportCell_(c.label || c.key, false);
  }).join(','));
  for (var i = 0; i < list.length; i++) {
    var row = list[i] || {};
    var cells = cols.map(function (c) {
      return sanitizeCsvExportCell_(row[c.key], Boolean(c.plainText));
    });
    lines.push(cells.join(','));
  }
  return '\uFEFF' + lines.join('\r\n');
}

/**
 * Mencatat aktivitas export laporan ke AUDIT_LOG (append-only).
 * @param {Object} meta
 */
function writeReportExportAuditLog_(meta) {
  var m = meta || {};
  var ts = (typeof getWibTimestamp === 'function') ? getWibTimestamp() : new Date().toISOString();
  dbInsertRowLocked(APP_SHEET_NAMES.AUDIT_LOG, {
    timestamp: ts,
    actor_username: String(m.actorUsername || 'SYSTEM'),
    actor_role: String(m.actorRole || ''),
    action_type: 'EXPORT',
    entity_type: 'REPORTS',
    entity_id: String(m.filename || m.exportScope || 'REPORT'),
    nip: '',
    process_type: String(m.processType || 'ALL'),
    period_id: String(m.periodId || ''),
    field_name: String(m.exportScope || 'NOMINATIVE'),
    old_value: '',
    new_value: JSON.stringify({
      format: m.format || 'CSV',
      exportScope: m.exportScope || 'NOMINATIVE',
      periodLabel: m.periodLabel || '',
      filters: m.filters || {},
      rowCount: Number(m.rowCount) || 0,
      columnScope: m.columnScope || ''
    }),
    reason: 'Export laporan read-only (' + (m.exportScope || 'NOMINATIVE') + ')',
    request_id: String(m.requestId || '')
  }, { entityType: DB_ENTITY_TYPES.AUDIT_LOG });
}

/**
 * Menghasilkan payload export CSV (UTF-8 BOM) atau PRINT_DATA untuk cetak/PDF
 * sesuai periode aktif, filter, dan RBAC kolom pengguna.
 *
 * @param {Object} payload
 * @param {Object} session
 * @param {string} requestId
 * @return {Object}
 */
function generateFilteredExportPayload_(payload, session, requestId) {
  var p = (payload && typeof payload === 'object') ? payload : {};
  var exportScope = String(p.exportScope || p.reportType || 'NOMINATIVE').trim().toUpperCase();
  if (exportScope !== 'TEAM_SUMMARY') exportScope = 'NOMINATIVE';
  var format = String(p.format || 'CSV').trim().toUpperCase();
  if (format !== 'PRINT_DATA') format = 'CSV';

  var params = {
    periodId: p.periodId !== undefined ? p.periodId : (p.period_id || ''),
    rangeType: p.rangeType || p.range_type || '',
    year: p.year,
    value: p.value,
    startPeriodId: p.startPeriodId || p.start_period_id || '',
    endPeriodId: p.endPeriodId || p.end_period_id || '',
    processType: p.processType || p.process_type || 'ALL',
    search: p.search || '',
    filters: (p.filters && typeof p.filters === 'object') ? p.filters : {}
  };

  var agg = aggregateOperationalDataset_(params, { useCache: p.forceRefresh !== true, publicMode: false });
  var summary = computeUnifiedDashboardMetrics_(params, {
    useCache: false,
    publicMode: false,
    preAggregated: agg
  });

  var fullAccess = isFullReportAccessRole_(session);
  var columnScope = fullAccess ? 'FULL_OPERATIONAL' : 'VERIFIER_REDACTED';
  var dateStamp = ((typeof getWibTimestamp === 'function') ? getWibTimestamp() : new Date().toISOString())
    .slice(0, 10)
    .replace(/-/g, '');
  var periodSlug = String(agg.periodContext.selectedPeriodId || 'SEMUA_PERIODE').replace(/[^A-Za-z0-9_-]/g, '_');
  var procSlug = String(agg.processFilter || 'ALL');
  var filename = 'Laporan_Damus_' + exportScope + '_' + procSlug + '_' + periodSlug + '_' + dateStamp + '.csv';

  var columns = [];
  var exportRows = [];
  if (exportScope === 'TEAM_SUMMARY') {
    columns = [
      { key: 'rank', label: 'Peringkat' },
      { key: 'teamLabel', label: 'Tim Verifikator' },
      { key: 'docLabel', label: 'Jenis Dokumen' },
      { key: 'diunggah', label: 'Diunggah' },
      { key: 'dalamProses', label: 'Dalam Proses' },
      { key: 'perluPerbaikan', label: 'Perlu Perbaikan' },
      { key: 'belumAda', label: 'Belum Ada' },
      { key: 'tidakDiterbitkan', label: 'Tidak Diterbitkan' },
      { key: 'pendingCount', label: 'Beban Tertunda' },
      { key: 'total', label: 'Total Slot' },
      { key: 'completionPercent', label: 'Capaian (%)' }
    ];
    exportRows = summary.teamRanking.slice();
  } else {
    columns = getReportColumnsForRole_(session);
    var sorted = agg.filteredRows.slice().sort(function (a, b) {
      var pa = String(a.process_type || '');
      var pb = String(b.process_type || '');
      if (pa !== pb) return pa.localeCompare(pb);
      return String(a.record_id || '').localeCompare(String(b.record_id || ''));
    });
    exportRows = sorted.map(function (r) {
      return flattenRedactedRowForExport_(redactReportRowForRole_(r, session));
    });
  }

  // Catat audit trail export untuk setiap permintaan data laporan/nominatif.
  writeReportExportAuditLog_({
    actorUsername: (session && session.username) || '',
    actorRole: (session && session.roleCode) || '',
    processType: agg.processFilter,
    periodId: agg.periodContext.selectedPeriodId || 'ALL',
    periodLabel: agg.periodContext.label,
    exportScope: exportScope,
    format: format,
    filename: filename,
    filters: params.filters,
    rowCount: exportRows.length,
    columnScope: columnScope,
    requestId: requestId
  });

  if (format === 'PRINT_DATA') {
    return {
      format: 'PRINT_DATA',
      exportScope: exportScope,
      filename: filename,
      rowCount: exportRows.length,
      columnScope: columnScope,
      generatedAt: (typeof getWibTimestamp === 'function') ? getWibTimestamp() : new Date().toISOString(),
      generatedBy: String((session && session.username) || ''),
      periodContext: agg.periodContext,
      summary: summary,
      columns: columns,
      rows: exportRows
    };
  }

  return {
    format: 'CSV',
    exportScope: exportScope,
    filename: filename,
    mimeType: 'text/csv;charset=utf-8',
    rowCount: exportRows.length,
    columnScope: columnScope,
    periodContext: agg.periodContext,
    content: buildSafeUtf8Csv_(exportRows, columns)
  };
}
