/**
 * @fileoverview Generator laporan terfilter & redaksi kolom berbasis RBAC
 * untuk halaman Laporan & Analisis dan Export CSV/Cetak PDF.
 *
 * Fase 9 — Dashboard & Reporting · Modul 9.5 (Export dan Laporan)
 * Pemilik: Agent 12 — Reporting Engineer
 *
 * Aturan Keamanan & RBAC Kolom:
 * - SUPER_ADMIN / ADMIN / TIM_MUKESRA: kolom operasional lengkap (tanpa raw drive_file_id).
 * - VERIFIKATOR_* (6 Tim): tanpa No. HP, tanpa URL/ID Drive mentah, dan tanpa
 *   catatan internal milik 5 tim lain (hanya catatan timnya sendiri bila ada).
 * - Publik (non-login): tidak diizinkan mengakses endpoint ini (AUTH_UNAUTHENTICATED).
 */

/**
 * Memeriksa apakah role sesi termasuk peran pengelola penuh (non-verifikator).
 * @param {Object} session
 * @return {boolean}
 */
function isFullReportAccessRole_(session) {
  var roleCode = String((session && (session.roleCode || session.role)) || '').toUpperCase();
  return roleCode === 'SUPER_ADMIN' || roleCode === 'ADMIN' || roleCode === 'TIM_MUKESRA';
}

/**
 * Menerjemahkan kode status menjadi label Indonesia baku.
 * @param {string} statusCode
 * @param {boolean} isTeamSlot
 * @return {string}
 */
function reportFormatStatusLabel_(statusCode, isTeamSlot) {
  var code = dashNormalizeStatusCode_(statusCode) || APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI;
  if (isTeamSlot) {
    if (code === APP_DERIVED_VERIFICATION_STATUS.TERVERIFIKASI) return 'Diunggah';
    if (code === APP_DERIVED_VERIFICATION_STATUS.DALAM_PROSES) return 'Dalam Proses';
    if (code === APP_DERIVED_VERIFICATION_STATUS.PERLU_PERBAIKAN) return 'Perlu Perbaikan';
    if (code === APP_DERIVED_VERIFICATION_STATUS.TIDAK_BERLAKU) return 'Tidak Diterbitkan';
    return 'Belum Ada';
  }
  if (code === APP_DERIVED_VERIFICATION_STATUS.TERVERIFIKASI) return 'Terverifikasi';
  if (code === APP_DERIVED_VERIFICATION_STATUS.DALAM_PROSES) return 'Dalam Proses';
  if (code === APP_DERIVED_VERIFICATION_STATUS.PERLU_PERBAIKAN) return 'Perlu Perbaikan';
  if (code === APP_DERIVED_VERIFICATION_STATUS.TIDAK_BERLAKU) return 'Tidak Berlaku';
  return 'Belum Diverifikasi';
}

/**
 * Menerjemahkan status kunci record menjadi label Indonesia baku.
 * @param {string} recStatus
 * @return {string}
 */
function reportFormatRecordStatusLabel_(recStatus) {
  var s = String(recStatus || APP_RECORD_STATUS.AKTIF).toUpperCase();
  if (s === APP_RECORD_STATUS.FINAL) return 'Final / Terkunci';
  if (s === APP_RECORD_STATUS.SIAP_FINAL) return 'Siap Final';
  if (s === APP_RECORD_STATUS.REOPENED) return 'Dibuka Kembali';
  if (s === APP_RECORD_STATUS.VOID) return 'Void';
  return 'Aktif';
}

/**
 * Meredaksi satu baris proses hasil join sesuai hak akses kolom role pengguna.
 *
 * @param {Object} joinedRow
 * @param {Object} session
 * @return {Object}
 */
function redactReportRowForRole_(joinedRow, session) {
  var fullAccess = isFullReportAccessRole_(session);
  var userTeam = String((session && session.teamCode) || '').toUpperCase();
  var proc = String(joinedRow.process_type || 'PENSIUN').toUpperCase();
  var tmtValue = String(joinedRow.tmt_pensiun || joinedRow.tmt_mutasi || joinedRow.tmt_kp || '');
  var unitValue = String(joinedRow.unit_kerja || joinedRow.unit_kerja_existing || '');
  var prog = joinedRow.verificationProgress || { completedCount: 0, totalTeams: 6, completionPercent: 0 };

  var safeTeams = {};
  var rawVer = (joinedRow.verifications && typeof joinedRow.verifications === 'object') ? joinedRow.verifications : {};
  for (var i = 0; i < DASH_CANONICAL_TEAM_ORDER_.length; i++) {
    var tc = DASH_CANONICAL_TEAM_ORDER_[i];
    var v = rawVer[tc] || {};
    var ds = dashNormalizeStatusCode_(v.derivedStatus) || APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI;
    var allowNotes = fullAccess || (userTeam && userTeam === tc);
    safeTeams[tc] = {
      teamCode: tc,
      derivedStatus: ds,
      statusLabel: reportFormatStatusLabel_(ds, true),
      fulfillmentMethod: String(v.fulfillmentMethod || ''),
      activeFilename: String(v.activeFilename || ''),
      notes: allowNotes ? String(v.notes || '') : ''
    };
  }

  var row = {
    record_id: String(joinedRow.record_id || ''),
    process_type: proc,
    period_id: String(joinedRow.period_id || ''),
    nip: String(joinedRow.nip || ''),
    nama: String(joinedRow.nama || ''),
    unit_kerja: unitValue,
    instansi_asal: String(joinedRow.instansi_asal || ''),
    instansi_penerima: String(joinedRow.instansi_penerima || ''),
    jabatan: String(joinedRow.jabatan || ''),
    jenis_pemberhentian: String(joinedRow.jenis_pemberhentian || ''),
    jenis_kp: String(joinedRow.jenis_kp || ''),
    golongan_lama: String(joinedRow.golongan_lama || ''),
    golongan_baru: String(joinedRow.golongan_baru || ''),
    lksdm: String(joinedRow.lksdm || ''),
    tmt: tmtValue,
    derived_status: String(joinedRow.derived_status || APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI),
    derived_status_label: reportFormatStatusLabel_(joinedRow.derived_status, false),
    record_status: String(joinedRow.record_status || APP_RECORD_STATUS.AKTIF),
    record_status_label: reportFormatRecordStatusLabel_(joinedRow.record_status),
    completed_count: Number(prog.completedCount) || 0,
    total_teams: Number(prog.totalTeams) || 6,
    completion_percent: Number(prog.completionPercent) || 0,
    verifications: safeTeams
  };

  if (fullAccess) {
    row.no_hp = String(joinedRow.no_hp || '');
    row.no_sk = String(joinedRow.no_sk_pensiun || joinedRow.no_sk_kp || '');
    row.sk_url = String(joinedRow.sk_mutasi_url || joinedRow.sk_kp_url || '');
    row.keterangan = String(joinedRow.keterangan || '');
  }
  return row;
}

/**
 * Mengembalikan daftar definisi kolom laporan sesuai hak akses role.
 * @param {Object} session
 * @return {Array<{key: string, label: string, plainText?: boolean}>}
 */
function getReportColumnsForRole_(session) {
  var fullAccess = isFullReportAccessRole_(session);
  var cols = [
    { key: 'record_id', label: 'Record ID' },
    { key: 'process_type', label: 'Layanan' },
    { key: 'period_id', label: 'Bulan TMT' },
    { key: 'nip', label: 'NIP', plainText: true },
    { key: 'nama', label: 'Nama Pegawai' }
  ];
  if (fullAccess) {
    cols.push({ key: 'no_hp', label: 'No. HP', plainText: true });
  }
  cols.push(
    { key: 'unit_kerja', label: 'Unit Kerja' },
    { key: 'instansi_asal', label: 'Instansi Asal' },
    { key: 'lksdm', label: 'LKSDM', plainText: true },
    { key: 'tmt', label: 'TMT' }
  );
  if (fullAccess) {
    cols.push(
      { key: 'no_sk', label: 'No. SK' },
      { key: 'sk_url', label: 'Tautan SK' }
    );
  }
  cols.push(
    { key: 'derived_status_label', label: 'Status Verifikasi' },
    { key: 'record_status_label', label: 'Status Kunci' },
    { key: 'completion_percent', label: 'Progres (%)' }
  );
  var userTeam = String((session && session.teamCode) || '').toUpperCase();
  for (var i = 0; i < DASH_CANONICAL_TEAM_ORDER_.length; i++) {
    var tc = DASH_CANONICAL_TEAM_ORDER_[i];
    var tLabel = DASH_TEAM_LABELS_[tc] || tc;
    cols.push({ key: tc + '_status', label: tLabel + ' - Status' });
    cols.push({ key: tc + '_method', label: tLabel + ' - Metode' });
    if (fullAccess || (userTeam && userTeam === tc)) {
      cols.push({ key: tc + '_notes', label: tLabel + ' - Catatan' });
    }
  }
  if (fullAccess) {
    cols.push({ key: 'keterangan', label: 'Keterangan Umum' });
  }
  return cols;
}

/**
 * Membangun laporan lengkap (ringkasan KPI, grafik 6 tim, tren, & baris pratinjau terpaginasi).
 *
 * @param {Object} payload
 * @param {Object} session
 * @return {Object}
 */
function buildExecutiveAndNominativeReport_(payload, session) {
  var p = (payload && typeof payload === 'object') ? payload : {};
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

  var sortBy = String(p.sortBy || 'record_id').trim();
  var sortDir = String(p.sortDir || 'asc').toLowerCase() === 'desc' ? -1 : 1;
  var rows = agg.filteredRows.slice();
  rows.sort(function (a, b) {
    var va = String(a[sortBy] !== undefined && a[sortBy] !== null ? a[sortBy] : '');
    var vb = String(b[sortBy] !== undefined && b[sortBy] !== null ? b[sortBy] : '');
    if (va < vb) return -1 * sortDir;
    if (va > vb) return 1 * sortDir;
    return 0;
  });

  var pag = validatePaginationParams({
    page: p.page || 1,
    pageSize: p.pageSize || 25,
    sortDir: p.sortDir
  });
  var totalItems = rows.length;
  var startIdx = (pag.page - 1) * pag.pageSize;
  var pageRows = rows.slice(startIdx, startIdx + pag.pageSize).map(function (r) {
    return redactReportRowForRole_(r, session);
  });

  var fullAccess = isFullReportAccessRole_(session);
  return {
    reportMeta: {
      reportType: String(p.reportType || 'EXECUTIVE_NOMINATIVE').toUpperCase(),
      processType: agg.processFilter,
      periodLabel: agg.periodContext.label,
      periodId: agg.periodContext.selectedPeriodId,
      generatedAt: (typeof getWibTimestamp === 'function') ? getWibTimestamp() : new Date().toISOString(),
      generatedBy: String((session && session.username) || ''),
      roleCode: String((session && session.roleCode) || ''),
      columnScope: fullAccess ? 'FULL_OPERATIONAL' : 'VERIFIER_REDACTED',
      redactedFields: fullAccess ? ['drive_file_id'] : ['no_hp', 'document_url', 'drive_file_id', 'sk_url', 'other_team_notes']
    },
    summary: summary,
    columns: getReportColumnsForRole_(session),
    rows: pageRows,
    pagination: createPaginationMeta(pag.page, pag.pageSize, totalItems).pagination
  };
}
