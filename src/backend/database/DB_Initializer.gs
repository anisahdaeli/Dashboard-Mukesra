/**
 * @fileoverview Inisialisasi idempotent 17 sheet DB_MUKESRA, format kolom Plain Text ('@'),
 * header, serta seeding tabel referensi dan 20 akun pengguna dummy DEV.
 *
 * Fase 2 — Database Foundation · Modul 2.2 (Database initializer)
 * Pemilik: Agent 01 — Database Engineer
 *
 * Prinsip arsitektur & keamanan:
 * - Idempotent dan non-destruktif (tidak menghapus/menimpa data eksisting).
 * - Seluruh penulisan data menggunakan operasi batch (getValues / setValues).
 * - Terlindung LockService.getScriptLock() di dalam blok try/finally.
 * - Tidak menyimpan password plaintext di kode maupun sheet USERS (SHA-256 salted hash).
 * - Seeding 20 akun dummy ditolak tegas pada environment PROD.
 */

/** @const {string} */
var DB_INIT_DEV_PASSWORD_PROP_KEY_ = 'DEV_DUMMY_SEED_PASSWORD';
/** @const {number} */
var DB_INIT_MIN_PASSWORD_LEN_ = 8;

/**
 * Dataset resmi 9 role sistem sesuai docs/PERMISSIONS.md Bagian 4.
 *
 * @return {Array<Object>}
 */
function getSeedRolesData() {
  return [
    {
      role_code: 'SUPER_ADMIN',
      role_name: 'Super Admin',
      team_code: '',
      description: 'Mengelola keseluruhan sistem, konfigurasi, pengguna, role, periode, reopen, dan audit log.',
      is_verifier: false,
      is_active: true
    },
    {
      role_code: 'ADMIN',
      role_name: 'Admin',
      team_code: '',
      description: 'Mengelola master data, import/rekonsiliasi Excel, pengguna (non-Super Admin), dan reopen.',
      is_verifier: false,
      is_active: true
    },
    {
      role_code: 'TIM_MUKESRA',
      role_name: 'Tim Mukesra',
      team_code: '',
      description: 'Mengelola proses Pensiun/Mutasi/KP, import Mutasi, monitoring, finalisasi, dan laporan.',
      is_verifier: false,
      is_active: true
    },
    {
      role_code: 'VERIFIKATOR_BMNP',
      role_name: 'Verifikator BMNP',
      team_code: 'BMNP',
      description: 'Verifikasi Surat Bebas BMN.',
      is_verifier: true,
      is_active: true
    },
    {
      role_code: 'VERIFIKATOR_INSPEKTORAT',
      role_name: 'Verifikator Inspektorat',
      team_code: 'INSPEKTORAT',
      description: 'Verifikasi Surat Bebas Temuan.',
      is_verifier: true,
      is_active: true
    },
    {
      role_code: 'VERIFIKATOR_BPK',
      role_name: 'Verifikator BPK',
      team_code: 'BPK',
      description: 'Verifikasi Surat Bebas TGR.',
      is_verifier: true,
      is_active: true
    },
    {
      role_code: 'VERIFIKATOR_PUSDATIN',
      role_name: 'Verifikator Pusdatin',
      team_code: 'PUSDATIN',
      description: 'Verifikasi Surat Bebas Laptop Sewa.',
      is_verifier: true,
      is_active: true
    },
    {
      role_code: 'VERIFIKATOR_BKPUK',
      role_name: 'Verifikator BKPUK',
      team_code: 'BKPUK',
      description: 'Verifikasi Surat Bebas Sewa Kendaraan.',
      is_verifier: true,
      is_active: true
    },
    {
      role_code: 'VERIFIKATOR_GAJI',
      role_name: 'Verifikator Bagian Gaji',
      team_code: 'BAGIAN_GAJI',
      description: 'Verifikasi SKPP.',
      is_verifier: true,
      is_active: true
    }
  ];
}

/**
 * Dataset resmi 8 jenis dokumen sesuai docs/DATABASE.md Bagian 4.16.
 * (SK_KP bersifat provisional menunggu konfirmasi OPEN-02.)
 *
 * @return {Array<Object>}
 */
function getSeedDocumentTypesData() {
  return [
    { document_type_code: 'DOC_BMN', team_code: 'BMNP', document_name: 'Surat Bebas BMN', process_types: 'PENSIUN,MUTASI,KP', is_required_default: true, sort_order: 1 },
    { document_type_code: 'DOC_TEMUAN', team_code: 'INSPEKTORAT', document_name: 'Surat Bebas Temuan', process_types: 'PENSIUN,MUTASI,KP', is_required_default: true, sort_order: 2 },
    { document_type_code: 'DOC_TGR', team_code: 'BPK', document_name: 'Surat Bebas TGR', process_types: 'PENSIUN,MUTASI,KP', is_required_default: true, sort_order: 3 },
    { document_type_code: 'DOC_LAPTOP', team_code: 'PUSDATIN', document_name: 'Surat Bebas Laptop Sewa', process_types: 'PENSIUN,MUTASI,KP', is_required_default: true, sort_order: 4 },
    { document_type_code: 'DOC_KENDARAAN', team_code: 'BKPUK', document_name: 'Surat Bebas Sewa Kendaraan', process_types: 'PENSIUN,MUTASI,KP', is_required_default: true, sort_order: 5 },
    { document_type_code: 'DOC_SKPP', team_code: 'BAGIAN_GAJI', document_name: 'SKPP', process_types: 'PENSIUN,MUTASI,KP', is_required_default: true, sort_order: 6 },
    { document_type_code: 'SK_MUTASI', team_code: 'MUKESRA', document_name: 'Dokumen SK Mutasi', process_types: 'MUTASI', is_required_default: false, sort_order: 7 },
    { document_type_code: 'SK_KP', team_code: 'MUKESRA', document_name: 'Dokumen SK Kenaikan Pangkat (Provisional OPEN-02)', process_types: 'KP', is_required_default: false, sort_order: 8 }
  ];
}

/**
 * Dataset resmi 24 referensi status lintas 6 kategori.
 *
 * @return {Array<Object>}
 */
function getSeedStatusReferenceData() {
  return [
    // RECORD_STATUS (6)
    { category: 'RECORD_STATUS', code: 'DRAFT', label: 'Draft', badge_variant: 'neutral', sort_order: 1, is_active: true, description: 'Record baru belum diaktifkan.' },
    { category: 'RECORD_STATUS', code: 'AKTIF', label: 'Aktif', badge_variant: 'info', sort_order: 2, is_active: true, description: 'Record aktif dalam proses verifikasi.' },
    { category: 'RECORD_STATUS', code: 'SIAP_FINAL', label: 'Siap Final', badge_variant: 'primary', sort_order: 3, is_active: true, description: 'Seluruh tim wajib telah selesai memverifikasi.' },
    { category: 'RECORD_STATUS', code: 'FINAL', label: 'Final', badge_variant: 'success', sort_order: 4, is_active: true, description: 'Record telah difinalisasi dan terkunci.' },
    { category: 'RECORD_STATUS', code: 'REOPENED', label: 'Dibuka Kembali', badge_variant: 'warning', sort_order: 5, is_active: true, description: 'Record FINAL dibuka kembali oleh Admin/Super Admin.' },
    { category: 'RECORD_STATUS', code: 'VOID', label: 'Dibatalkan', badge_variant: 'danger', sort_order: 6, is_active: true, description: 'Record dinonaktifkan secara lunak (soft delete).' },
    // VERIFICATION_STATUS (4)
    { category: 'VERIFICATION_STATUS', code: 'BELUM_DIVERIFIKASI', label: 'Belum Diverifikasi', badge_variant: 'neutral', sort_order: 1, is_active: true, description: 'Checkbox FALSE dan metode pemenuhan kosong.' },
    { category: 'VERIFICATION_STATUS', code: 'DALAM_PROSES', label: 'Dalam Proses', badge_variant: 'info', sort_order: 2, is_active: true, description: 'Metode/bukti mulai diisi, checkbox masih FALSE.' },
    { category: 'VERIFICATION_STATUS', code: 'PERLU_PERBAIKAN', label: 'Perlu Perbaikan', badge_variant: 'warning', sort_order: 3, is_active: true, description: 'Ditemukan kendala dan wajib disertai catatan.' },
    { category: 'VERIFICATION_STATUS', code: 'TERVERIFIKASI', label: 'Terverifikasi', badge_variant: 'success', sort_order: 4, is_active: true, description: 'Checkbox TRUE dengan metode dan bukti valid.' },
    // FULFILLMENT_METHOD (3)
    { category: 'FULFILLMENT_METHOD', code: 'LINK', label: 'Link', badge_variant: 'info', sort_order: 1, is_active: true, description: 'Pemenuhan dokumen melalui tautan URL resmi.' },
    { category: 'FULFILLMENT_METHOD', code: 'UNGGAH', label: 'Unggah', badge_variant: 'primary', sort_order: 2, is_active: true, description: 'Pemenuhan melalui upload file Google Drive Restricted.' },
    { category: 'FULFILLMENT_METHOD', code: 'SIMPEG', label: 'SIMPEG', badge_variant: 'success', sort_order: 3, is_active: true, description: 'Pemenuhan terkonfirmasi melalui SIMPEG.' },
    // PERIOD_STATUS (5)
    { category: 'PERIOD_STATUS', code: 'DRAFT', label: 'Draft', badge_variant: 'neutral', sort_order: 1, is_active: true, description: 'Periode belum dibuka untuk mutasi.' },
    { category: 'PERIOD_STATUS', code: 'AKTIF', label: 'Aktif', badge_variant: 'success', sort_order: 2, is_active: true, description: 'Periode berjalan dan dapat diperbarui.' },
    { category: 'PERIOD_STATUS', code: 'DITUTUP', label: 'Ditutup', badge_variant: 'warning', sort_order: 3, is_active: true, description: 'Periode ditutup dan snapshot telah dibuat.' },
    { category: 'PERIOD_STATUS', code: 'ARSIP', label: 'Arsip', badge_variant: 'neutral', sort_order: 4, is_active: true, description: 'Periode historis read-only.' },
    { category: 'PERIOD_STATUS', code: 'DIBUKA_KEMBALI', label: 'Dibuka Kembali', badge_variant: 'info', sort_order: 5, is_active: true, description: 'Periode dibuka kembali oleh Admin/Super Admin.' },
    // USER_STATUS (2)
    { category: 'USER_STATUS', code: 'AKTIF', label: 'Aktif', badge_variant: 'success', sort_order: 1, is_active: true, description: 'Akun dapat login.' },
    { category: 'USER_STATUS', code: 'NONAKTIF', label: 'Nonaktif', badge_variant: 'danger', sort_order: 2, is_active: true, description: 'Akun dinonaktifkan dan login ditolak.' },
    // IMPORT_STATUS (4)
    { category: 'IMPORT_STATUS', code: 'PREVIEWED', label: 'Preview', badge_variant: 'info', sort_order: 1, is_active: true, description: 'Hasil parsing dan validasi siap ditinjau.' },
    { category: 'IMPORT_STATUS', code: 'COMMITTED', label: 'Disimpan', badge_variant: 'success', sort_order: 2, is_active: true, description: 'Import telah disimpan aman ke master data.' },
    { category: 'IMPORT_STATUS', code: 'CANCELLED', label: 'Dibatalkan', badge_variant: 'neutral', sort_order: 3, is_active: true, description: 'Proses import dibatalkan pengguna.' },
    { category: 'IMPORT_STATUS', code: 'FAILED', label: 'Gagal', badge_variant: 'danger', sort_order: 4, is_active: true, description: 'Proses import gagal.' }
  ];
}

/**
 * Dataset awal 7 konfigurasi operasional non-kredensial sesuai docs/DATABASE.md Bagian 4.15.
 *
 * @param {string=} actorUsername Pelaku seeding (default 'SYSTEM_INIT').
 * @param {string=} timestamp Timestamp ISO WIB.
 * @return {Array<Object>}
 */
function getSeedConfigData(actorUsername, timestamp) {
  var actor = actorUsername || 'SYSTEM_INIT';
  var ts = timestamp || getWibTimestamp();
  return [
    { config_key: 'APP_TIMEZONE', config_value: 'Asia/Jakarta', description: 'Zona waktu WIB (+07:00)', updated_at: ts, updated_by: actor },
    { config_key: 'MAX_UPLOAD_MB', config_value: '10', description: 'Batas maksimum upload file (OPEN-07)', updated_at: ts, updated_by: actor },
    { config_key: 'ALLOWED_MIME_TYPES', config_value: 'application/pdf,image/jpeg,image/png', description: 'Format diizinkan (OPEN-07)', updated_at: ts, updated_by: actor },
    { config_key: 'DOC_ARCHIVE_MODE', config_value: 'SOFT_ARCHIVE', description: 'Arsip lunak saat penggantian dokumen (OPEN-07)', updated_at: ts, updated_by: actor },
    { config_key: 'ENABLE_EMAIL_NOTIFICATIONS', config_value: 'false', description: 'Notifikasi email lanjutan opsional (OPEN-08)', updated_at: ts, updated_by: actor },
    { config_key: 'SESSION_TTL_SECONDS', config_value: '21600', description: 'Masa aktif sesi token (6 jam)', updated_at: ts, updated_by: actor },
    { config_key: 'SLA_DAYS_BEFORE_TMT', config_value: '', description: 'Menunggu konfirmasi OPEN-05-SLA', updated_at: ts, updated_by: actor }
  ];
}

/**
 * Spesifikasi 20 akun pengguna dummy sintetis lintas 9 role (19 AKTIF + 1 NONAKTIF)
 * sesuai docs/PERMISSIONS.md Bagian 3. Tidak mengandung password plaintext maupun PII asli.
 *
 * @return {Array<Object>}
 */
function getDummyUsersSeedSpecs() {
  return [
    { user_id: 'USR-001', username: 'superadmin.dev', nama: 'Super Admin Demo', email: '', role_code: 'SUPER_ADMIN', team_code: '', status: 'AKTIF' },
    { user_id: 'USR-002', username: 'admin.data1', nama: 'Admin Data Satu', email: '', role_code: 'ADMIN', team_code: '', status: 'AKTIF' },
    { user_id: 'USR-003', username: 'admin.data2', nama: 'Admin Data Dua', email: '', role_code: 'ADMIN', team_code: '', status: 'AKTIF' },
    { user_id: 'USR-004', username: 'mukesra.koord', nama: 'Koordinator Mukesra', email: '', role_code: 'TIM_MUKESRA', team_code: '', status: 'AKTIF' },
    { user_id: 'USR-005', username: 'mukesra.staf1', nama: 'Staf Mukesra Satu', email: '', role_code: 'TIM_MUKESRA', team_code: '', status: 'AKTIF' },
    { user_id: 'USR-006', username: 'mukesra.staf2', nama: 'Staf Mukesra Dua', email: '', role_code: 'TIM_MUKESRA', team_code: '', status: 'AKTIF' },
    { user_id: 'USR-007', username: 'bmnp.verif1', nama: 'Verifikator BMNP Satu', email: '', role_code: 'VERIFIKATOR_BMNP', team_code: 'BMNP', status: 'AKTIF' },
    { user_id: 'USR-008', username: 'bmnp.verif2', nama: 'Verifikator BMNP Dua', email: '', role_code: 'VERIFIKATOR_BMNP', team_code: 'BMNP', status: 'AKTIF' },
    { user_id: 'USR-009', username: 'bmnp.nonaktif', nama: 'Verifikator BMNP Nonaktif', email: '', role_code: 'VERIFIKATOR_BMNP', team_code: 'BMNP', status: 'NONAKTIF' },
    { user_id: 'USR-010', username: 'inspektorat.verif1', nama: 'Verifikator Inspektorat Satu', email: '', role_code: 'VERIFIKATOR_INSPEKTORAT', team_code: 'INSPEKTORAT', status: 'AKTIF' },
    { user_id: 'USR-011', username: 'inspektorat.verif2', nama: 'Verifikator Inspektorat Dua', email: '', role_code: 'VERIFIKATOR_INSPEKTORAT', team_code: 'INSPEKTORAT', status: 'AKTIF' },
    { user_id: 'USR-012', username: 'inspektorat.verif3', nama: 'Verifikator Inspektorat Tiga', email: '', role_code: 'VERIFIKATOR_INSPEKTORAT', team_code: 'INSPEKTORAT', status: 'AKTIF' },
    { user_id: 'USR-013', username: 'bpk.verif1', nama: 'Verifikator BPK Satu', email: '', role_code: 'VERIFIKATOR_BPK', team_code: 'BPK', status: 'AKTIF' },
    { user_id: 'USR-014', username: 'bpk.verif2', nama: 'Verifikator BPK Dua', email: '', role_code: 'VERIFIKATOR_BPK', team_code: 'BPK', status: 'AKTIF' },
    { user_id: 'USR-015', username: 'pusdatin.verif1', nama: 'Verifikator Pusdatin Satu', email: '', role_code: 'VERIFIKATOR_PUSDATIN', team_code: 'PUSDATIN', status: 'AKTIF' },
    { user_id: 'USR-016', username: 'pusdatin.verif2', nama: 'Verifikator Pusdatin Dua', email: '', role_code: 'VERIFIKATOR_PUSDATIN', team_code: 'PUSDATIN', status: 'AKTIF' },
    { user_id: 'USR-017', username: 'bkpuk.verif1', nama: 'Verifikator BKPUK Satu', email: '', role_code: 'VERIFIKATOR_BKPUK', team_code: 'BKPUK', status: 'AKTIF' },
    { user_id: 'USR-018', username: 'bkpuk.verif2', nama: 'Verifikator BKPUK Dua', email: '', role_code: 'VERIFIKATOR_BKPUK', team_code: 'BKPUK', status: 'AKTIF' },
    { user_id: 'USR-019', username: 'gaji.verif1', nama: 'Verifikator Gaji Satu', email: '', role_code: 'VERIFIKATOR_GAJI', team_code: 'BAGIAN_GAJI', status: 'AKTIF' },
    { user_id: 'USR-020', username: 'gaji.verif2', nama: 'Verifikator Gaji Dua', email: '', role_code: 'VERIFIKATOR_GAJI', team_code: 'BAGIAN_GAJI', status: 'AKTIF' }
  ];
}

/**
 * Memastikan seluruh 17 sheet DB_MUKESRA tersedia dengan header baris 1,
 * freeze row 1, dan format Plain Text ('@') untuk kolom nip/no_hp/lksdm.
 * Non-destruktif terhadap data eksisting.
 *
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} spreadsheet Instance spreadsheet target.
 * @return {Object} Ringkasan pembuatan dan validasi sheet.
 */
function ensureAllDbSheets(spreadsheet) {
  var schemas = getAllDbSheetSchemas();
  var createdSheets = [];
  var existingSheets = [];
  var headerWarnings = [];
  var formattedPlainTextSheets = [];

  for (var i = 0; i < schemas.length; i++) {
    var schema = schemas[i];
    var headers = getDbSheetHeaders(schema.name);
    var sheet = spreadsheet.getSheetByName(schema.name);
    var isNew = false;

    if (!sheet) {
      sheet = spreadsheet.insertSheet(schema.name);
      isNew = true;
      createdSheets.push(schema.name);
    } else {
      existingSheets.push(schema.name);
    }

    var lastRow = sheet.getLastRow();
    if (isNew || lastRow === 0) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      if (typeof sheet.setFrozenRows === 'function') {
        sheet.setFrozenRows(1);
      }
    } else {
      var readWidth = Math.max(sheet.getLastColumn(), headers.length);
      var existingHeaders = sheet.getRange(1, 1, 1, readWidth).getValues()[0];
      var check = validateSheetHeadersAgainstSchema(schema.name, existingHeaders);
      if (!check.valid) {
        headerWarnings.push(check);
      }
    }

    var plainTextCols = getDbPlainTextColumnIndexes(schema.name);
    if (plainTextCols.length > 0) {
      applyPlainTextFormat_(sheet, plainTextCols);
      formattedPlainTextSheets.push(schema.name);
    }
  }

  return {
    createdSheets: createdSheets,
    existingSheets: existingSheets,
    headerWarnings: headerWarnings,
    formattedPlainTextSheets: formattedPlainTextSheets,
    totalSheets: schemas.length
  };
}

/**
 * Mengisi tabel referensi sistem (ROLES, DOCUMENT_TYPES, STATUS_REFERENCE, CONFIG)
 * secara idempotent menggunakan operasi batch.
 *
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} spreadsheet Instance spreadsheet target.
 * @param {Object=} options { actorUsername?: string, timestamp?: string }.
 * @return {Object} Statistik inserted/skipped per sheet referensi.
 */
function seedReferenceTables(spreadsheet, options) {
  var opts = (options && typeof options === 'object') ? options : {};
  var actor = opts.actorUsername || 'SYSTEM_INIT';
  var ts = opts.timestamp || getWibTimestamp();

  return {
    ROLES: seedReferenceSheet_(
      spreadsheet,
      'ROLES',
      getSeedRolesData(),
      function (rec) { return rec.role_code; }
    ),
    DOCUMENT_TYPES: seedReferenceSheet_(
      spreadsheet,
      'DOCUMENT_TYPES',
      getSeedDocumentTypesData(),
      function (rec) { return rec.document_type_code; }
    ),
    STATUS_REFERENCE: seedReferenceSheet_(
      spreadsheet,
      'STATUS_REFERENCE',
      getSeedStatusReferenceData(),
      function (rec) { return rec.category + '::' + rec.code; }
    ),
    CONFIG: seedReferenceSheet_(
      spreadsheet,
      'CONFIG',
      getSeedConfigData(actor, ts),
      function (rec) { return rec.config_key; }
    )
  };
}

/**
 * Melakukan seeding idempotent 20 akun pengguna dummy ke sheet USERS
 * menggunakan SHA-256 salted hash. Ditolak tegas pada environment PROD.
 *
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} spreadsheet Instance spreadsheet target.
 * @param {Object=} options { dummyPassword?: string, actorUsername?: string, timestamp?: string }.
 * @return {Object} Statistik hasil seeding tanpa pernah menyertakan password/hash/salt.
 */
function seedDummyUsers(spreadsheet, options) {
  if (isProductionEnvironment()) {
    throw createApiException(
      API_ERROR_CODES.RBAC_FORBIDDEN,
      'Seeding akun dummy dilarang pada environment PROD.',
      'env'
    );
  }

  var opts = (options && typeof options === 'object') ? options : {};
  var rawPassword = (typeof opts.dummyPassword === 'string' && opts.dummyPassword.length > 0)
    ? opts.dummyPassword
    : getScriptProperty(DB_INIT_DEV_PASSWORD_PROP_KEY_, null);

  if (typeof rawPassword !== 'string' || rawPassword.length < DB_INIT_MIN_PASSWORD_LEN_) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Password seed dummy wajib disediakan (minimal ' + DB_INIT_MIN_PASSWORD_LEN_ + ' karakter) melalui parameter dummyPassword atau ScriptProperty ' + DB_INIT_DEV_PASSWORD_PROP_KEY_ + '.',
      'dummyPassword'
    );
  }

  var actor = opts.actorUsername || 'SYSTEM_INIT';
  var ts = opts.timestamp || getWibTimestamp();
  var specs = getDummyUsersSeedSpecs();
  var activeCount = 0;
  var inactiveCount = 0;

  var records = specs.map(function (spec) {
    if (spec.status === 'AKTIF') {
      activeCount += 1;
    } else {
      inactiveCount += 1;
    }
    var salt = Utilities.getUuid().replace(/-/g, '');
    var hash = computeSaltedSha256Hex_(rawPassword, salt);
    return {
      user_id: spec.user_id,
      username: spec.username,
      nama: spec.nama,
      email: spec.email,
      role_code: spec.role_code,
      team_code: spec.team_code,
      password_hash: hash,
      password_salt: salt,
      status: spec.status,
      last_login_at: '',
      created_at: ts,
      created_by: actor,
      updated_at: ts,
      updated_by: actor,
      version: 1
    };
  });

  var result = seedReferenceSheet_(
    spreadsheet,
    'USERS',
    records,
    function (rec) { return String(rec.username || '').trim().toLowerCase(); }
  );

  return {
    sheetName: result.sheetName,
    inserted: result.inserted,
    skipped: result.skipped,
    totalSeedSpecs: specs.length,
    activeCount: activeCount,
    inactiveCount: inactiveCount
  };
}

/**
 * Orkestrator utama inisialisasi database DB_MUKESRA (terlindung LockService).
 *
 * @param {Object=} options { spreadsheet?, seedReferences?: boolean (default true), seedDummyUsers?: boolean (default false), dummyPassword?, actorUsername? }.
 * @return {Object} Ringkasan hasil inisialisasi.
 */
function initializeDatabase(options) {
  var opts = (options && typeof options === 'object') ? options : {};
  var shouldSeedReferences = opts.seedReferences !== false;
  var shouldSeedDummyUsers = opts.seedDummyUsers === true;

  var lock = acquireInitScriptLock_();
  try {
    var spreadsheet = opts.spreadsheet || getDbSpreadsheet();
    var timestamp = getWibTimestamp();
    var actor = opts.actorUsername || 'SYSTEM_INIT';

    var sheetsSummary = ensureAllDbSheets(spreadsheet);
    var referencesSummary = shouldSeedReferences
      ? seedReferenceTables(spreadsheet, { actorUsername: actor, timestamp: timestamp })
      : null;
    var dummyUsersSummary = shouldSeedDummyUsers
      ? seedDummyUsers(spreadsheet, {
          dummyPassword: opts.dummyPassword,
          actorUsername: actor,
          timestamp: timestamp
        })
      : null;

    var env = getAppEnvironment();
    return {
      initialized: true,
      env: env,
      databaseName: getDbDatabaseName(env),
      timestamp: timestamp,
      sheets: sheetsSummary,
      references: referencesSummary,
      dummyUsers: dummyUsersSummary
    };
  } finally {
    if (lock && typeof lock.releaseLock === 'function') {
      lock.releaseLock();
    }
  }
}

/**
 * Seeder batch idempotent generik untuk satu sheet database.
 *
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} spreadsheet Instance spreadsheet.
 * @param {string} sheetName Nama sheet target.
 * @param {Array<Object>} records Daftar record kandidat.
 * @param {Function} keyBuilderFn Fungsi pembentuk kunci unik dari objek record.
 * @return {{sheetName: string, inserted: number, skipped: number}}
 */
function seedReferenceSheet_(spreadsheet, sheetName, records, keyBuilderFn) {
  var headers = getDbSheetHeaders(sheetName);
  var sheet = spreadsheet.getSheetByName(sheetName);
  if (!sheet) {
    throw createApiException(
      API_ERROR_CODES.INTERNAL_ERROR,
      'Sheet belum diinisialisasi untuk seeding: ' + sheetName,
      null
    );
  }

  var existingKeys = {};
  var lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    var existingRows = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
    for (var i = 0; i < existingRows.length; i++) {
      var rec = deserializeRowToRecord(sheetName, existingRows[i]);
      var existingKey = keyBuilderFn(rec);
      if (existingKey) {
        existingKeys[existingKey] = true;
      }
    }
  }

  var rowsToInsert = [];
  var skipped = 0;
  for (var j = 0; j < records.length; j++) {
    var candidate = records[j];
    var candidateKey = keyBuilderFn(candidate);
    if (!candidateKey || existingKeys[candidateKey]) {
      skipped += 1;
      continue;
    }
    existingKeys[candidateKey] = true;
    rowsToInsert.push(serializeRecordToRow(sheetName, candidate));
  }

  if (rowsToInsert.length > 0) {
    var startRow = Math.max(lastRow, 1) + 1;
    var plainTextCols = getDbPlainTextColumnIndexes(sheetName);
    if (plainTextCols.length > 0) {
      for (var c = 0; c < plainTextCols.length; c++) {
        sheet.getRange(startRow, plainTextCols[c], rowsToInsert.length, 1)
          .setNumberFormat(DB_CONFIG_CONSTANTS.PLAIN_TEXT_NUMBER_FORMAT);
      }
    }
    sheet.getRange(startRow, 1, rowsToInsert.length, headers.length).setValues(rowsToInsert);
  }

  return {
    sheetName: sheetName,
    inserted: rowsToInsert.length,
    skipped: skipped
  };
}

/**
 * Menerapkan format Plain Text ('@') pada seluruh indeks kolom 1-based yang diberikan.
 *
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet Sheet target.
 * @param {Array<number>} columnIndexes Daftar indeks kolom 1-based.
 */
function applyPlainTextFormat_(sheet, columnIndexes) {
  var maxRows = typeof sheet.getMaxRows === 'function' ? Math.max(sheet.getMaxRows(), 2) : 2;
  for (var i = 0; i < columnIndexes.length; i++) {
    sheet.getRange(1, columnIndexes[i], maxRows, 1)
      .setNumberFormat(DB_CONFIG_CONSTANTS.PLAIN_TEXT_NUMBER_FORMAT);
  }
}

/**
 * Menghitung SHA-256 salted hex digest menggunakan Utilities.computeDigest.
 *
 * @param {string} password Password plaintext sementara.
 * @param {string} salt Salt acak unik per akun.
 * @return {string} Hex digest 64 karakter lowercase.
 */
function computeSaltedSha256Hex_(password, salt) {
  var digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(salt) + String(password),
    Utilities.Charset.UTF_8
  );
  var hex = '';
  for (var i = 0; i < digest.length; i++) {
    var unsignedByte = (digest[i] + 256) % 256;
    hex += ('0' + unsignedByte.toString(16)).slice(-2);
  }
  return hex;
}

/**
 * Memperoleh script lock untuk mencegah eksekusi inisialisasi bersamaan.
 *
 * @return {GoogleAppsScript.Lock.Lock}
 */
function acquireInitScriptLock_() {
  if (typeof LockService === 'undefined' || !LockService
    || typeof LockService.getScriptLock !== 'function') {
    throw createApiException(
      API_ERROR_CODES.INTERNAL_ERROR,
      'Layanan LockService tidak tersedia pada runtime saat ini.',
      null
    );
  }

  var lock = LockService.getScriptLock();
  var acquired = false;
  if (typeof lock.waitLock === 'function') {
    try {
      lock.waitLock(DB_CONFIG_CONSTANTS.LOCK_WAIT_TIMEOUT_MS);
      acquired = true;
    } catch (lockErr) {
      acquired = false;
    }
  } else if (typeof lock.tryLock === 'function') {
    acquired = Boolean(lock.tryLock(DB_CONFIG_CONSTANTS.LOCK_WAIT_TIMEOUT_MS));
  }

  if (!acquired) {
    throw createApiException(
      API_ERROR_CODES.INTERNAL_ERROR,
      'Gagal memperoleh kunci inisialisasi database (lock timeout).',
      null
    );
  }

  return lock;
}
