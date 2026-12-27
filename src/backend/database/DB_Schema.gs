/**
 * @fileoverview Definisi skema dan data dictionary resmi (Single Source of Truth)
 * untuk seluruh 17 sheet database DB_MUKESRA sesuai docs/DATABASE.md.
 *
 * Fase 2 — Database Foundation · Modul 2.1 (Database schema dan data dictionary)
 * Pemilik: Agent 01 — Database Engineer
 *
 * Prinsip arsitektur:
 * - Murni deklaratif dan utilitas transformasi baris (tanpa akses layanan I/O eksternal).
 * - Kolom nip, no_hp, dan lksdm bertipe TEXT dengan format Plain Text ('@').
 * - Sheet USERS menyimpan password_hash dan password_salt (tanpa kolom password plaintext).
 * - Sheet MASTER_KP ditandai provisional menunggu konfirmasi OPEN-02.
 * - Sheet AUDIT_LOG ditandai appendOnly: true.
 */

/** @const {Object<string, string>} */
var DB_COLUMN_TYPES = Object.freeze({
  STRING: 'STRING',
  TEXT: 'TEXT',
  INTEGER: 'INTEGER',
  NUMBER: 'NUMBER',
  BOOLEAN: 'BOOLEAN',
  DATE: 'DATE',
  TIMESTAMP: 'TIMESTAMP',
  JSON: 'JSON'
});

/**
 * Membentuk definisi satu kolom skema secara konsisten dan frozen.
 * Kolom bertipe TEXT otomatis menetapkan numberFormat: '@'.
 *
 * @param {string} name Nama kolom snake_case.
 * @param {string} type Salah satu DB_COLUMN_TYPES.
 * @param {Object=} opts Properti opsional kolom.
 * @return {Object} Definisi kolom frozen.
 */
function defineDbColumn_(name, type, opts) {
  var o = (opts && typeof opts === 'object') ? opts : {};
  var numberFormat = o.numberFormat !== undefined
    ? o.numberFormat
    : (type === DB_COLUMN_TYPES.TEXT ? '@' : null);

  return Object.freeze({
    name: name,
    type: type,
    required: o.required === true,
    primaryKey: o.primaryKey === true,
    foreignKey: o.foreignKey || null,
    unique: o.unique === true,
    numberFormat: numberFormat,
    defaultValue: o.defaultValue === undefined ? '' : o.defaultValue,
    sensitive: o.sensitive === true,
    openDecision: o.openDecision || null
  });
}

/**
 * Membekukan definisi satu sheet beserta daftar kolomnya.
 *
 * @param {Object} spec Spesifikasi sheet.
 * @return {Object} Definisi sheet frozen.
 */
function defineDbSheet_(spec) {
  var columns = Object.freeze(spec.columns.slice());
  var uniqueKeys = Object.freeze(
    (spec.uniqueKeys || []).map(function (keys) { return Object.freeze(keys.slice()); })
  );
  var pk = Array.isArray(spec.primaryKey)
    ? Object.freeze(spec.primaryKey.slice())
    : spec.primaryKey;

  return Object.freeze({
    name: spec.name,
    category: spec.category,
    primaryKey: pk,
    uniqueKeys: uniqueKeys,
    appendOnly: spec.appendOnly === true,
    isProvisional: spec.isProvisional === true,
    openDecision: spec.openDecision || null,
    description: spec.description || '',
    columns: columns
  });
}

/**
 * Daftar kanonik 17 sheet DB_MUKESRA sesuai docs/DATABASE.md Bagian 3 & 4.
 * @const {Array<string>}
 */
var DB_SHEET_ORDER_ = Object.freeze([
  'MASTER_PEGAWAI',
  'MASTER_PENSIUN',
  'MASTER_MUTASI',
  'MASTER_KP',
  'VERIFICATION_RECORDS',
  'DOCUMENT_RECORDS',
  'USERS',
  'ROLES',
  'ROLE_PERMISSIONS',
  'PERIODS',
  'PERIOD_SNAPSHOTS',
  'IMPORT_LOG',
  'AUDIT_LOG',
  'NOTIFICATIONS',
  'CONFIG',
  'DOCUMENT_TYPES',
  'STATUS_REFERENCE'
]);

/**
 * Definisi lengkap 17 sheet DB_MUKESRA.
 * @const {Object<string, Object>}
 */
var DB_SCHEMA_DEFINITIONS_ = Object.freeze({
  MASTER_PEGAWAI: defineDbSheet_({
    name: 'MASTER_PEGAWAI',
    category: 'MASTER_DATA',
    primaryKey: 'pegawai_id',
    uniqueKeys: [['nip']],
    description: 'Identitas dasar pegawai (sumber auto-fill NIP).',
    columns: [
      defineDbColumn_('pegawai_id', DB_COLUMN_TYPES.STRING, { required: true, primaryKey: true }),
      defineDbColumn_('nip', DB_COLUMN_TYPES.TEXT, { required: true, unique: true }),
      defineDbColumn_('nama', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('no_hp', DB_COLUMN_TYPES.TEXT),
      defineDbColumn_('email', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('jabatan', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('pangkat_golongan', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('tmt_golongan', DB_COLUMN_TYPES.DATE),
      defineDbColumn_('tgl_pensiun_simpeg', DB_COLUMN_TYPES.DATE),
      defineDbColumn_('instansi_asal', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('unit_kerja', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('unor', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('lksdm', DB_COLUMN_TYPES.TEXT),
      defineDbColumn_('status_kepegawaian', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('data_source', DB_COLUMN_TYPES.STRING, { required: true, defaultValue: 'MANUAL' }),
      defineDbColumn_('is_active', DB_COLUMN_TYPES.BOOLEAN, { required: true, defaultValue: true }),
      defineDbColumn_('created_at', DB_COLUMN_TYPES.TIMESTAMP, { required: true }),
      defineDbColumn_('created_by', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('updated_at', DB_COLUMN_TYPES.TIMESTAMP, { required: true }),
      defineDbColumn_('updated_by', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('version', DB_COLUMN_TYPES.INTEGER, { required: true, defaultValue: 1 })
    ]
  }),

  MASTER_PENSIUN: defineDbSheet_({
    name: 'MASTER_PENSIUN',
    category: 'MASTER_DATA',
    primaryKey: 'record_id',
    uniqueKeys: [['period_id', 'process_type', 'nip']],
    description: 'Transaksi administrasi Pensiun per periode Bulan TMT (OPEN-04 & OPEN-05).',
    columns: [
      defineDbColumn_('record_id', DB_COLUMN_TYPES.STRING, { required: true, primaryKey: true }),
      defineDbColumn_('pegawai_id', DB_COLUMN_TYPES.STRING, { foreignKey: 'MASTER_PEGAWAI.pegawai_id' }),
      defineDbColumn_('nip', DB_COLUMN_TYPES.TEXT, { required: true }),
      defineDbColumn_('nama', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('no_hp', DB_COLUMN_TYPES.TEXT),
      defineDbColumn_('jenis_pemberhentian', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('jenis_detail_siasn', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('status_usulan_siasn', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('tmt_pensiun', DB_COLUMN_TYPES.DATE, { required: true }),
      defineDbColumn_('tmt_berhenti', DB_COLUMN_TYPES.DATE),
      defineDbColumn_('instansi_asal', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('unit_kerja', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('lksdm', DB_COLUMN_TYPES.TEXT),
      defineDbColumn_('no_pertek', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('no_sk_pensiun', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('period_id', DB_COLUMN_TYPES.STRING, { required: true, foreignKey: 'PERIODS.period_id' }),
      defineDbColumn_('process_type', DB_COLUMN_TYPES.STRING, { required: true, defaultValue: 'PENSIUN' }),
      defineDbColumn_('source_record_id', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('keterangan', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('record_status', DB_COLUMN_TYPES.STRING, { required: true, defaultValue: 'AKTIF' }),
      defineDbColumn_('finalized_at', DB_COLUMN_TYPES.TIMESTAMP),
      defineDbColumn_('finalized_by', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('reopen_reason', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('data_source', DB_COLUMN_TYPES.STRING, { required: true, defaultValue: 'MANUAL' }),
      defineDbColumn_('created_at', DB_COLUMN_TYPES.TIMESTAMP, { required: true }),
      defineDbColumn_('created_by', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('updated_at', DB_COLUMN_TYPES.TIMESTAMP, { required: true }),
      defineDbColumn_('updated_by', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('version', DB_COLUMN_TYPES.INTEGER, { required: true, defaultValue: 1 })
    ]
  }),

  MASTER_MUTASI: defineDbSheet_({
    name: 'MASTER_MUTASI',
    category: 'MASTER_DATA',
    primaryKey: 'record_id',
    uniqueKeys: [['period_id', 'process_type', 'nip']],
    description: 'Transaksi administrasi Mutasi per periode Bulan TMT.',
    columns: [
      defineDbColumn_('record_id', DB_COLUMN_TYPES.STRING, { required: true, primaryKey: true }),
      defineDbColumn_('pegawai_id', DB_COLUMN_TYPES.STRING, { foreignKey: 'MASTER_PEGAWAI.pegawai_id' }),
      defineDbColumn_('nip', DB_COLUMN_TYPES.TEXT, { required: true }),
      defineDbColumn_('nama', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('no_hp', DB_COLUMN_TYPES.TEXT),
      defineDbColumn_('jabatan', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('instansi_penerima', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('tmt_mutasi', DB_COLUMN_TYPES.DATE, { required: true }),
      defineDbColumn_('tmt_sk_pemberhentian', DB_COLUMN_TYPES.DATE),
      defineDbColumn_('instansi_asal', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('unit_kerja_existing', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('lksdm', DB_COLUMN_TYPES.TEXT),
      defineDbColumn_('no_sk_mutasi', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('sk_mutasi_doc_id', DB_COLUMN_TYPES.STRING, { foreignKey: 'DOCUMENT_RECORDS.document_id' }),
      defineDbColumn_('sk_mutasi_url', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('period_id', DB_COLUMN_TYPES.STRING, { required: true, foreignKey: 'PERIODS.period_id' }),
      defineDbColumn_('process_type', DB_COLUMN_TYPES.STRING, { required: true, defaultValue: 'MUTASI' }),
      defineDbColumn_('source_record_id', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('keterangan', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('record_status', DB_COLUMN_TYPES.STRING, { required: true, defaultValue: 'AKTIF' }),
      defineDbColumn_('finalized_at', DB_COLUMN_TYPES.TIMESTAMP),
      defineDbColumn_('finalized_by', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('reopen_reason', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('data_source', DB_COLUMN_TYPES.STRING, { required: true, defaultValue: 'MANUAL' }),
      defineDbColumn_('created_at', DB_COLUMN_TYPES.TIMESTAMP, { required: true }),
      defineDbColumn_('created_by', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('updated_at', DB_COLUMN_TYPES.TIMESTAMP, { required: true }),
      defineDbColumn_('updated_by', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('version', DB_COLUMN_TYPES.INTEGER, { required: true, defaultValue: 1 })
    ]
  }),

  MASTER_KP: defineDbSheet_({
    name: 'MASTER_KP',
    category: 'MASTER_DATA',
    primaryKey: 'record_id',
    uniqueKeys: [['period_id', 'process_type', 'nip']],
    isProvisional: true,
    openDecision: 'OPEN-02',
    description: 'Transaksi administrasi Kenaikan Pangkat (provisional — menunggu konfirmasi OPEN-02).',
    columns: [
      defineDbColumn_('record_id', DB_COLUMN_TYPES.STRING, { required: true, primaryKey: true }),
      defineDbColumn_('pegawai_id', DB_COLUMN_TYPES.STRING, { foreignKey: 'MASTER_PEGAWAI.pegawai_id' }),
      defineDbColumn_('nip', DB_COLUMN_TYPES.TEXT, { required: true }),
      defineDbColumn_('nama', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('no_hp', DB_COLUMN_TYPES.TEXT),
      defineDbColumn_('jabatan', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('jenis_kp', DB_COLUMN_TYPES.STRING, { openDecision: 'OPEN-02' }),
      defineDbColumn_('tmt_kp', DB_COLUMN_TYPES.DATE, { openDecision: 'OPEN-02' }),
      defineDbColumn_('golongan_lama', DB_COLUMN_TYPES.STRING, { openDecision: 'OPEN-02' }),
      defineDbColumn_('golongan_baru', DB_COLUMN_TYPES.STRING, { openDecision: 'OPEN-02' }),
      defineDbColumn_('instansi_asal', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('unit_kerja', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('lksdm', DB_COLUMN_TYPES.TEXT),
      defineDbColumn_('no_sk_kp', DB_COLUMN_TYPES.STRING, { openDecision: 'OPEN-02' }),
      defineDbColumn_('sk_kp_doc_id', DB_COLUMN_TYPES.STRING, { foreignKey: 'DOCUMENT_RECORDS.document_id' }),
      defineDbColumn_('sk_kp_url', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('period_id', DB_COLUMN_TYPES.STRING, { required: true, foreignKey: 'PERIODS.period_id' }),
      defineDbColumn_('process_type', DB_COLUMN_TYPES.STRING, { required: true, defaultValue: 'KP' }),
      defineDbColumn_('source_record_id', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('keterangan', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('record_status', DB_COLUMN_TYPES.STRING, { required: true, defaultValue: 'AKTIF' }),
      defineDbColumn_('finalized_at', DB_COLUMN_TYPES.TIMESTAMP),
      defineDbColumn_('finalized_by', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('reopen_reason', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('data_source', DB_COLUMN_TYPES.STRING, { required: true, defaultValue: 'MANUAL' }),
      defineDbColumn_('created_at', DB_COLUMN_TYPES.TIMESTAMP, { required: true }),
      defineDbColumn_('created_by', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('updated_at', DB_COLUMN_TYPES.TIMESTAMP, { required: true }),
      defineDbColumn_('updated_by', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('version', DB_COLUMN_TYPES.INTEGER, { required: true, defaultValue: 1 })
    ]
  }),

  VERIFICATION_RECORDS: defineDbSheet_({
    name: 'VERIFICATION_RECORDS',
    category: 'VERIFICATION',
    primaryKey: 'verification_id',
    uniqueKeys: [['record_id', 'team_code']],
    description: 'Hasil verifikasi 6 tim model Checkbox + LINK/UNGGAH/SIMPEG (OPEN-01).',
    columns: [
      defineDbColumn_('verification_id', DB_COLUMN_TYPES.STRING, { required: true, primaryKey: true }),
      defineDbColumn_('record_id', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('period_id', DB_COLUMN_TYPES.STRING, { required: true, foreignKey: 'PERIODS.period_id' }),
      defineDbColumn_('process_type', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('nip', DB_COLUMN_TYPES.TEXT, { required: true }),
      defineDbColumn_('team_code', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('document_type_code', DB_COLUMN_TYPES.STRING, { required: true, foreignKey: 'DOCUMENT_TYPES.document_type_code' }),
      defineDbColumn_('is_checked', DB_COLUMN_TYPES.BOOLEAN, { required: true, defaultValue: false }),
      defineDbColumn_('fulfillment_method', DB_COLUMN_TYPES.STRING, { defaultValue: '' }),
      defineDbColumn_('active_document_id', DB_COLUMN_TYPES.STRING, { foreignKey: 'DOCUMENT_RECORDS.document_id' }),
      defineDbColumn_('document_url', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('needs_revision', DB_COLUMN_TYPES.BOOLEAN, { required: true, defaultValue: false }),
      defineDbColumn_('derived_status', DB_COLUMN_TYPES.STRING, { required: true, defaultValue: 'BELUM_DIVERIFIKASI' }),
      defineDbColumn_('verification_notes', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('verified_by', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('verified_at', DB_COLUMN_TYPES.TIMESTAMP),
      defineDbColumn_('updated_at', DB_COLUMN_TYPES.TIMESTAMP, { required: true }),
      defineDbColumn_('updated_by', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('version', DB_COLUMN_TYPES.INTEGER, { required: true, defaultValue: 1 })
    ]
  }),

  DOCUMENT_RECORDS: defineDbSheet_({
    name: 'DOCUMENT_RECORDS',
    category: 'VERIFICATION',
    primaryKey: 'document_id',
    description: 'Metadata, tautan/Drive ID, dan histori soft archive dokumen (OPEN-07).',
    columns: [
      defineDbColumn_('document_id', DB_COLUMN_TYPES.STRING, { required: true, primaryKey: true }),
      defineDbColumn_('record_id', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('verification_id', DB_COLUMN_TYPES.STRING, { foreignKey: 'VERIFICATION_RECORDS.verification_id' }),
      defineDbColumn_('period_id', DB_COLUMN_TYPES.STRING, { required: true, foreignKey: 'PERIODS.period_id' }),
      defineDbColumn_('process_type', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('team_code', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('document_type_code', DB_COLUMN_TYPES.STRING, { required: true, foreignKey: 'DOCUMENT_TYPES.document_type_code' }),
      defineDbColumn_('storage_type', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('drive_file_id', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('document_url', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('original_filename', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('stored_filename', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('mime_type', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('file_size_bytes', DB_COLUMN_TYPES.INTEGER),
      defineDbColumn_('doc_version', DB_COLUMN_TYPES.INTEGER, { required: true, defaultValue: 1 }),
      defineDbColumn_('is_current', DB_COLUMN_TYPES.BOOLEAN, { required: true, defaultValue: true }),
      defineDbColumn_('archived_at', DB_COLUMN_TYPES.TIMESTAMP),
      defineDbColumn_('replaced_by_doc_id', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('uploaded_by', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('uploaded_at', DB_COLUMN_TYPES.TIMESTAMP, { required: true })
    ]
  }),

  USERS: defineDbSheet_({
    name: 'USERS',
    category: 'AUTH_RBAC',
    primaryKey: 'user_id',
    uniqueKeys: [['username']],
    description: 'Master pengguna Provisional Sheet Auth dengan password_hash + password_salt (ADR-011).',
    columns: [
      defineDbColumn_('user_id', DB_COLUMN_TYPES.STRING, { required: true, primaryKey: true }),
      defineDbColumn_('username', DB_COLUMN_TYPES.STRING, { required: true, unique: true }),
      defineDbColumn_('nama', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('email', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('role_code', DB_COLUMN_TYPES.STRING, { required: true, foreignKey: 'ROLES.role_code' }),
      defineDbColumn_('team_code', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('password_hash', DB_COLUMN_TYPES.STRING, { required: true, sensitive: true }),
      defineDbColumn_('password_salt', DB_COLUMN_TYPES.STRING, { required: true, sensitive: true }),
      defineDbColumn_('status', DB_COLUMN_TYPES.STRING, { required: true, defaultValue: 'AKTIF' }),
      defineDbColumn_('last_login_at', DB_COLUMN_TYPES.TIMESTAMP),
      defineDbColumn_('created_at', DB_COLUMN_TYPES.TIMESTAMP, { required: true }),
      defineDbColumn_('created_by', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('updated_at', DB_COLUMN_TYPES.TIMESTAMP, { required: true }),
      defineDbColumn_('updated_by', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('version', DB_COLUMN_TYPES.INTEGER, { required: true, defaultValue: 1 })
    ]
  }),

  ROLES: defineDbSheet_({
    name: 'ROLES',
    category: 'AUTH_RBAC',
    primaryKey: 'role_code',
    description: 'Referensi 9 role resmi sistem.',
    columns: [
      defineDbColumn_('role_code', DB_COLUMN_TYPES.STRING, { required: true, primaryKey: true }),
      defineDbColumn_('role_name', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('team_code', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('description', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('is_verifier', DB_COLUMN_TYPES.BOOLEAN, { required: true, defaultValue: false }),
      defineDbColumn_('is_active', DB_COLUMN_TYPES.BOOLEAN, { required: true, defaultValue: true })
    ]
  }),

  ROLE_PERMISSIONS: defineDbSheet_({
    name: 'ROLE_PERMISSIONS',
    category: 'AUTH_RBAC',
    primaryKey: 'permission_id',
    uniqueKeys: [['role_code', 'resource', 'action']],
    description: 'Matriks izin fitur, aksi, dan kolom per role.',
    columns: [
      defineDbColumn_('permission_id', DB_COLUMN_TYPES.STRING, { required: true, primaryKey: true }),
      defineDbColumn_('role_code', DB_COLUMN_TYPES.STRING, { required: true, foreignKey: 'ROLES.role_code' }),
      defineDbColumn_('resource', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('action', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('scope', DB_COLUMN_TYPES.STRING, { required: true, defaultValue: 'NONE' }),
      defineDbColumn_('allowed_fields_json', DB_COLUMN_TYPES.JSON, { defaultValue: '[]' }),
      defineDbColumn_('is_allowed', DB_COLUMN_TYPES.BOOLEAN, { required: true, defaultValue: false })
    ]
  }),

  PERIODS: defineDbSheet_({
    name: 'PERIODS',
    category: 'PERIOD',
    primaryKey: 'period_id',
    uniqueKeys: [['year', 'month']],
    description: 'Periode bulanan berbasis Bulan TMT (OPEN-05).',
    columns: [
      defineDbColumn_('period_id', DB_COLUMN_TYPES.STRING, { required: true, primaryKey: true }),
      defineDbColumn_('year', DB_COLUMN_TYPES.INTEGER, { required: true }),
      defineDbColumn_('month', DB_COLUMN_TYPES.INTEGER, { required: true }),
      defineDbColumn_('quarter', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('semester', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('label', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('period_status', DB_COLUMN_TYPES.STRING, { required: true, defaultValue: 'DRAFT' }),
      defineDbColumn_('activated_at', DB_COLUMN_TYPES.TIMESTAMP),
      defineDbColumn_('activated_by', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('closed_at', DB_COLUMN_TYPES.TIMESTAMP),
      defineDbColumn_('closed_by', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('reopen_reason', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('notes', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('created_at', DB_COLUMN_TYPES.TIMESTAMP, { required: true }),
      defineDbColumn_('created_by', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('updated_at', DB_COLUMN_TYPES.TIMESTAMP, { required: true }),
      defineDbColumn_('updated_by', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('version', DB_COLUMN_TYPES.INTEGER, { required: true, defaultValue: 1 })
    ]
  }),

  PERIOD_SNAPSHOTS: defineDbSheet_({
    name: 'PERIOD_SNAPSHOTS',
    category: 'PERIOD',
    primaryKey: 'snapshot_id',
    description: 'Snapshot ringkasan akhir periode untuk histori cepat.',
    columns: [
      defineDbColumn_('snapshot_id', DB_COLUMN_TYPES.STRING, { required: true, primaryKey: true }),
      defineDbColumn_('period_id', DB_COLUMN_TYPES.STRING, { required: true, foreignKey: 'PERIODS.period_id' }),
      defineDbColumn_('snapshot_type', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('process_type', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('summary_json', DB_COLUMN_TYPES.JSON, { required: true, defaultValue: '{}' }),
      defineDbColumn_('total_records', DB_COLUMN_TYPES.INTEGER, { required: true, defaultValue: 0 }),
      defineDbColumn_('unique_nip_count', DB_COLUMN_TYPES.INTEGER, { required: true, defaultValue: 0 }),
      defineDbColumn_('created_at', DB_COLUMN_TYPES.TIMESTAMP, { required: true }),
      defineDbColumn_('created_by', DB_COLUMN_TYPES.STRING, { required: true })
    ]
  }),

  IMPORT_LOG: defineDbSheet_({
    name: 'IMPORT_LOG',
    category: 'OPERATIONS',
    primaryKey: 'import_id',
    description: 'Riwayat upload Excel, statistik validasi, konflik, dan commit.',
    columns: [
      defineDbColumn_('import_id', DB_COLUMN_TYPES.STRING, { required: true, primaryKey: true }),
      defineDbColumn_('period_id', DB_COLUMN_TYPES.STRING, { foreignKey: 'PERIODS.period_id' }),
      defineDbColumn_('process_type', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('source_files_json', DB_COLUMN_TYPES.JSON, { required: true, defaultValue: '[]' }),
      defineDbColumn_('total_rows', DB_COLUMN_TYPES.INTEGER, { required: true, defaultValue: 0 }),
      defineDbColumn_('valid_rows', DB_COLUMN_TYPES.INTEGER, { required: true, defaultValue: 0 }),
      defineDbColumn_('review_rows', DB_COLUMN_TYPES.INTEGER, { required: true, defaultValue: 0 }),
      defineDbColumn_('duplicate_rows', DB_COLUMN_TYPES.INTEGER, { required: true, defaultValue: 0 }),
      defineDbColumn_('error_rows', DB_COLUMN_TYPES.INTEGER, { required: true, defaultValue: 0 }),
      defineDbColumn_('inserted_count', DB_COLUMN_TYPES.INTEGER, { required: true, defaultValue: 0 }),
      defineDbColumn_('updated_count', DB_COLUMN_TYPES.INTEGER, { required: true, defaultValue: 0 }),
      defineDbColumn_('skipped_count', DB_COLUMN_TYPES.INTEGER, { required: true, defaultValue: 0 }),
      defineDbColumn_('status', DB_COLUMN_TYPES.STRING, { required: true, defaultValue: 'PREVIEWED' }),
      defineDbColumn_('imported_by', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('imported_at', DB_COLUMN_TYPES.TIMESTAMP, { required: true }),
      defineDbColumn_('summary_notes', DB_COLUMN_TYPES.STRING)
    ]
  }),

  AUDIT_LOG: defineDbSheet_({
    name: 'AUDIT_LOG',
    category: 'OPERATIONS',
    primaryKey: 'audit_id',
    appendOnly: true,
    description: 'Log aktivitas sistem bersifat append-only (tidak boleh diubah/dihapus).',
    columns: [
      defineDbColumn_('audit_id', DB_COLUMN_TYPES.STRING, { required: true, primaryKey: true }),
      defineDbColumn_('timestamp', DB_COLUMN_TYPES.TIMESTAMP, { required: true }),
      defineDbColumn_('actor_username', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('actor_role', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('action_type', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('entity_type', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('entity_id', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('nip', DB_COLUMN_TYPES.TEXT),
      defineDbColumn_('process_type', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('period_id', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('field_name', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('old_value', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('new_value', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('reason', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('request_id', DB_COLUMN_TYPES.STRING)
    ]
  }),

  NOTIFICATIONS: defineDbSheet_({
    name: 'NOTIFICATIONS',
    category: 'OPERATIONS',
    primaryKey: 'notification_id',
    description: 'Notifikasi internal in-app per pengguna atau role (OPEN-08).',
    columns: [
      defineDbColumn_('notification_id', DB_COLUMN_TYPES.STRING, { required: true, primaryKey: true }),
      defineDbColumn_('recipient_username', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('recipient_role', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('event_type', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('title', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('message', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('entity_type', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('entity_id', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('period_id', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('is_read', DB_COLUMN_TYPES.BOOLEAN, { required: true, defaultValue: false }),
      defineDbColumn_('read_at', DB_COLUMN_TYPES.TIMESTAMP),
      defineDbColumn_('created_at', DB_COLUMN_TYPES.TIMESTAMP, { required: true })
    ]
  }),

  CONFIG: defineDbSheet_({
    name: 'CONFIG',
    category: 'CONFIG',
    primaryKey: 'config_key',
    description: 'Parameter operasional aplikasi non-kredensial.',
    columns: [
      defineDbColumn_('config_key', DB_COLUMN_TYPES.STRING, { required: true, primaryKey: true }),
      defineDbColumn_('config_value', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('description', DB_COLUMN_TYPES.STRING),
      defineDbColumn_('updated_at', DB_COLUMN_TYPES.TIMESTAMP),
      defineDbColumn_('updated_by', DB_COLUMN_TYPES.STRING)
    ]
  }),

  DOCUMENT_TYPES: defineDbSheet_({
    name: 'DOCUMENT_TYPES',
    category: 'CONFIG',
    primaryKey: 'document_type_code',
    description: 'Master tim verifikator dan jenis dokumen wajib.',
    columns: [
      defineDbColumn_('document_type_code', DB_COLUMN_TYPES.STRING, { required: true, primaryKey: true }),
      defineDbColumn_('team_code', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('document_name', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('process_types', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('is_required_default', DB_COLUMN_TYPES.BOOLEAN, { required: true, defaultValue: true }),
      defineDbColumn_('sort_order', DB_COLUMN_TYPES.INTEGER, { required: true, defaultValue: 0 })
    ]
  }),

  STATUS_REFERENCE: defineDbSheet_({
    name: 'STATUS_REFERENCE',
    category: 'CONFIG',
    primaryKey: ['category', 'code'],
    uniqueKeys: [['category', 'code']],
    description: 'Daftar kode dan label status resmi sistem.',
    columns: [
      defineDbColumn_('category', DB_COLUMN_TYPES.STRING, { required: true, primaryKey: true }),
      defineDbColumn_('code', DB_COLUMN_TYPES.STRING, { required: true, primaryKey: true }),
      defineDbColumn_('label', DB_COLUMN_TYPES.STRING, { required: true }),
      defineDbColumn_('badge_variant', DB_COLUMN_TYPES.STRING, { required: true, defaultValue: 'neutral' }),
      defineDbColumn_('sort_order', DB_COLUMN_TYPES.INTEGER, { required: true, defaultValue: 0 }),
      defineDbColumn_('is_active', DB_COLUMN_TYPES.BOOLEAN, { required: true, defaultValue: true }),
      defineDbColumn_('description', DB_COLUMN_TYPES.STRING)
    ]
  })
});

/**
 * Mengembalikan daftar 17 nama sheet DB_MUKESRA sesuai urutan kanonik.
 *
 * @return {Array<string>} Salinan array nama sheet.
 */
function getDbSheetNamesOrdered() {
  return DB_SHEET_ORDER_.slice();
}

/**
 * Memeriksa apakah nama sheet termasuk dalam 17 sheet resmi DB_MUKESRA.
 *
 * @param {*} sheetName Nama sheet yang diperiksa.
 * @return {boolean} True jika valid.
 */
function isKnownDbSheet(sheetName) {
  return typeof sheetName === 'string'
    && Object.prototype.hasOwnProperty.call(DB_SCHEMA_DEFINITIONS_, sheetName);
}

/**
 * Mengambil definisi skema satu sheet resmi.
 * Melempar ApiError INTERNAL_ERROR jika sheet tidak dikenali.
 *
 * @param {string} sheetName Nama sheet.
 * @return {Object} Definisi skema sheet frozen.
 */
function getDbSheetSchema(sheetName) {
  if (!isKnownDbSheet(sheetName)) {
    throw createSchemaError_('Skema sheet tidak ditemukan: ' + String(sheetName));
  }
  return DB_SCHEMA_DEFINITIONS_[sheetName];
}

/**
 * Mengembalikan array seluruh 17 definisi skema sesuai urutan kanonik.
 *
 * @return {Array<Object>}
 */
function getAllDbSheetSchemas() {
  return DB_SHEET_ORDER_.map(function (name) {
    return DB_SCHEMA_DEFINITIONS_[name];
  });
}

/**
 * Mengembalikan daftar nama header kolom berurutan untuk sebuah sheet.
 *
 * @param {string} sheetName Nama sheet.
 * @return {Array<string>}
 */
function getDbSheetHeaders(sheetName) {
  var schema = getDbSheetSchema(sheetName);
  return schema.columns.map(function (col) { return col.name; });
}

/**
 * Mengembalikan peta nama kolom ke indeks 0-based.
 *
 * @param {string} sheetName Nama sheet.
 * @return {Object<string, number>}
 */
function getDbColumnIndexMap(sheetName) {
  var schema = getDbSheetSchema(sheetName);
  var map = {};
  for (var i = 0; i < schema.columns.length; i++) {
    map[schema.columns[i].name] = i;
  }
  return map;
}

/**
 * Mengembalikan daftar nama kolom yang wajib diformat Plain Text ('@').
 *
 * @param {string} sheetName Nama sheet.
 * @return {Array<string>}
 */
function getDbPlainTextColumns(sheetName) {
  var schema = getDbSheetSchema(sheetName);
  var result = [];
  for (var i = 0; i < schema.columns.length; i++) {
    if (schema.columns[i].numberFormat === '@') {
      result.push(schema.columns[i].name);
    }
  }
  return result;
}

/**
 * Mengembalikan daftar indeks kolom 1-based yang wajib diformat Plain Text ('@').
 *
 * @param {string} sheetName Nama sheet.
 * @return {Array<number>}
 */
function getDbPlainTextColumnIndexes(sheetName) {
  var schema = getDbSheetSchema(sheetName);
  var indexes = [];
  for (var i = 0; i < schema.columns.length; i++) {
    if (schema.columns[i].numberFormat === '@') {
      indexes.push(i + 1);
    }
  }
  return indexes;
}

/**
 * Mengembalikan daftar nama kolom sensitif (misal password_hash & password_salt).
 *
 * @param {string} sheetName Nama sheet.
 * @return {Array<string>}
 */
function getDbSensitiveColumns(sheetName) {
  var schema = getDbSheetSchema(sheetName);
  var result = [];
  for (var i = 0; i < schema.columns.length; i++) {
    if (schema.columns[i].sensitive) {
      result.push(schema.columns[i].name);
    }
  }
  return result;
}

/**
 * Memvalidasi kecocokan baris header aktual di sheet terhadap definisi skema resmi.
 *
 * @param {string} sheetName Nama sheet.
 * @param {Array<*>} actualHeaders Array header aktual dari baris 1 sheet.
 * @return {{valid: boolean, sheetName: string, missingColumns: Array<string>, extraColumns: Array<string>, orderMismatches: Array<Object>}}
 */
function validateSheetHeadersAgainstSchema(sheetName, actualHeaders) {
  var expected = getDbSheetHeaders(sheetName);
  var actual = Array.isArray(actualHeaders)
    ? actualHeaders.map(function (h) { return String(h == null ? '' : h).trim(); })
    : [];

  var missingColumns = [];
  var extraColumns = [];
  var orderMismatches = [];

  for (var i = 0; i < expected.length; i++) {
    var col = expected[i];
    if (actual.indexOf(col) === -1) {
      missingColumns.push(col);
    } else if (actual[i] !== col) {
      orderMismatches.push({
        index: i,
        expected: col,
        actual: actual[i] === undefined ? null : actual[i]
      });
    }
  }

  for (var j = 0; j < actual.length; j++) {
    if (actual[j] && expected.indexOf(actual[j]) === -1) {
      extraColumns.push(actual[j]);
    }
  }

  return {
    valid: missingColumns.length === 0 && extraColumns.length === 0 && orderMismatches.length === 0,
    sheetName: sheetName,
    missingColumns: missingColumns,
    extraColumns: extraColumns,
    orderMismatches: orderMismatches
  };
}

/**
 * Mengonversi objek record ke array baris terurut sesuai skema sheet.
 * Kolom TEXT/'@' dipaksa menjadi string agar digit nol tidak hilang.
 *
 * @param {string} sheetName Nama sheet.
 * @param {Object} recordObj Objek record.
 * @return {Array<*>} Array nilai siap ditulis ke sheet.
 */
function serializeRecordToRow(sheetName, recordObj) {
  var schema = getDbSheetSchema(sheetName);
  var source = (recordObj && typeof recordObj === 'object') ? recordObj : {};
  var row = [];

  for (var i = 0; i < schema.columns.length; i++) {
    var col = schema.columns[i];
    var hasValue = Object.prototype.hasOwnProperty.call(source, col.name)
      && source[col.name] !== undefined
      && source[col.name] !== null;
    var val = hasValue ? source[col.name] : col.defaultValue;

    if (col.type === DB_COLUMN_TYPES.TEXT || col.numberFormat === '@') {
      row.push(val === '' || val === null || val === undefined ? '' : String(val));
    } else if (col.type === DB_COLUMN_TYPES.BOOLEAN) {
      row.push(coerceDbBoolean_(val, col.defaultValue === true));
    } else if (col.type === DB_COLUMN_TYPES.INTEGER) {
      if (val === '' || val === null || val === undefined) {
        row.push('');
      } else {
        var intVal = Math.floor(Number(val));
        row.push(isFinite(intVal) ? intVal : col.defaultValue);
      }
    } else if (col.type === DB_COLUMN_TYPES.NUMBER) {
      if (val === '' || val === null || val === undefined) {
        row.push('');
      } else {
        var numVal = Number(val);
        row.push(isFinite(numVal) ? numVal : col.defaultValue);
      }
    } else if (col.type === DB_COLUMN_TYPES.DATE) {
      row.push(formatDbDateValue_(val, true));
    } else if (col.type === DB_COLUMN_TYPES.TIMESTAMP) {
      row.push(formatDbDateValue_(val, false));
    } else {
      row.push(val === null || val === undefined ? '' : val);
    }
  }

  return row;
}

/**
 * Mengonversi satu array baris sheet menjadi objek record sesuai skema.
 * Kolom TEXT/'@' selalu dikembalikan sebagai string teks.
 *
 * @param {string} sheetName Nama sheet.
 * @param {Array<*>} rowArray Array nilai baris dari sheet.
 * @return {Object} Objek record terstruktur.
 */
function deserializeRowToRecord(sheetName, rowArray) {
  var schema = getDbSheetSchema(sheetName);
  var row = Array.isArray(rowArray) ? rowArray : [];
  var record = {};

  for (var i = 0; i < schema.columns.length; i++) {
    var col = schema.columns[i];
    var raw = i < row.length ? row[i] : '';

    if (col.type === DB_COLUMN_TYPES.TEXT || col.numberFormat === '@') {
      record[col.name] = (raw === null || raw === undefined) ? '' : String(raw);
    } else if (col.type === DB_COLUMN_TYPES.BOOLEAN) {
      record[col.name] = coerceDbBoolean_(raw, false);
    } else if (col.type === DB_COLUMN_TYPES.INTEGER) {
      if (raw === '' || raw === null || raw === undefined) {
        record[col.name] = null;
      } else {
        var intVal = Math.floor(Number(raw));
        record[col.name] = isFinite(intVal) ? intVal : null;
      }
    } else if (col.type === DB_COLUMN_TYPES.NUMBER) {
      if (raw === '' || raw === null || raw === undefined) {
        record[col.name] = null;
      } else {
        var numVal = Number(raw);
        record[col.name] = isFinite(numVal) ? numVal : null;
      }
    } else if (col.type === DB_COLUMN_TYPES.DATE) {
      record[col.name] = formatDbDateValue_(raw, true);
    } else if (col.type === DB_COLUMN_TYPES.TIMESTAMP) {
      record[col.name] = formatDbDateValue_(raw, false);
    } else {
      record[col.name] = (raw === null || raw === undefined) ? '' : raw;
    }
  }

  return record;
}

/**
 * Mengembalikan salinan dangkal objek record tanpa kolom bertanda sensitive: true.
 *
 * @param {string} sheetName Nama sheet.
 * @param {Object} recordObj Objek record.
 * @return {?Object} Objek aman untuk dikembalikan ke API/frontend.
 */
function stripSensitiveDbFields(sheetName, recordObj) {
  if (!recordObj || typeof recordObj !== 'object') {
    return null;
  }
  var sensitiveList = getDbSensitiveColumns(sheetName);
  var copy = {};
  var keys = Object.keys(recordObj);
  for (var i = 0; i < keys.length; i++) {
    var key = keys[i];
    if (sensitiveList.indexOf(key) === -1) {
      copy[key] = recordObj[key];
    }
  }
  return copy;
}

/**
 * Mengonversi nilai tanggal/timestamp (termasuk objek Date native dari Google Sheets getValues())
 * menjadi string ISO-8601 WIB yang aman untuk serialisasi google.script.run.
 *
 * @param {*} value Nilai mentah kolom DATE atau TIMESTAMP.
 * @param {boolean} dateOnly Jika true mengembalikan 'YYYY-MM-DD', selain itu 'YYYY-MM-DDTHH:mm:ss+07:00'.
 * @return {string} String tanggal/timestamp terformat atau string kosong.
 */
function formatDbDateValue_(value, dateOnly) {
  if (value === null || value === undefined || value === '') {
    return '';
  }
  if (Object.prototype.toString.call(value) === '[object Date]') {
    if (isNaN(value.getTime())) {
      return '';
    }
    var iso;
    if (typeof Utilities === 'object' && Utilities && typeof Utilities.formatDate === 'function') {
      iso = Utilities.formatDate(value, 'Asia/Jakarta', "yyyy-MM-dd'T'HH:mm:ss'+07:00'");
    } else {
      var wib = new Date(value.getTime() + 7 * 60 * 60 * 1000);
      var pad = function (n) { return n < 10 ? '0' + n : String(n); };
      iso = String(wib.getUTCFullYear()) + '-'
        + pad(wib.getUTCMonth() + 1) + '-'
        + pad(wib.getUTCDate()) + 'T'
        + pad(wib.getUTCHours()) + ':'
        + pad(wib.getUTCMinutes()) + ':'
        + pad(wib.getUTCSeconds()) + '+07:00';
    }
    return dateOnly ? iso.substring(0, 10) : iso;
  }
  return String(value);
}

/**
 * @param {*} value Nilai mentah boolean.
 * @param {boolean} fallback Default jika tidak dikenali.
 * @return {boolean}
 */
function coerceDbBoolean_(value, fallback) {
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    var normalized = value.trim().toUpperCase();
    if (normalized === 'TRUE' || normalized === '1' || normalized === 'YES') {
      return true;
    }
    if (normalized === 'FALSE' || normalized === '0' || normalized === 'NO') {
      return false;
    }
  }
  if (typeof value === 'number') {
    return value !== 0;
  }
  return fallback;
}

/**
 * @param {string} message Pesan error skema.
 * @return {Error}
 */
function createSchemaError_(message) {
  if (typeof createApiException === 'function' && typeof API_ERROR_CODES === 'object' && API_ERROR_CODES) {
    return createApiException(API_ERROR_CODES.INTERNAL_ERROR, message, null);
  }
  var err = new Error(message);
  err.name = 'ApiError';
  err.isApiError = true;
  err.code = 'INTERNAL_ERROR';
  return err;
}
