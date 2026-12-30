/**
 * @fileoverview Konstanta global terpusat dan terbekukan (frozen) untuk Dashboard Mukesra BRIN.
 *
 * Fase 1 — Core Application · Modul 1.4 (Konfigurasi, Validasi, dan Error Handler)
 * Pemilik: Agent 00 — Project Orchestrator & System Architect
 *
 * Catatan keputusan terbuka:
 * - OPEN-02 (Master KP), OPEN-05-SLA, OPEN-06-IMPORT, dan OPEN-03-PROD tetap memakai
 *   default aman sementara sampai dikonfirmasi tertulis oleh mentor/instansi.
 * - Tidak menyimpan ID Spreadsheet, ID Folder Drive, kredensial, atau data pegawai asli.
 */

/** @const {Object} */
var APP_META = Object.freeze({
  NAME: 'Dashboard Mukesra BRIN',
  SHORT_NAME: 'Damus',
  VERSION: '0.1.0-alpha',
  TIMEZONE: 'Asia/Jakarta',
  TIMEZONE_OFFSET: '+07:00',
  RUNTIME: 'V8'
});

/** @const {Object<string, string>} */
var APP_ENVIRONMENTS = Object.freeze({
  DEV: 'DEV',
  STG: 'STG',
  PROD: 'PROD'
});

/** @const {Object<string, string>} */
var APP_PROPERTY_KEYS = Object.freeze({
  APP_ENV: 'APP_ENV',
  DB_SPREADSHEET_ID: 'DB_SPREADSHEET_ID',
  DRIVE_ROOT_FOLDER_ID: 'DRIVE_ROOT_FOLDER_ID',
  SESSION_TTL_SECONDS: 'SESSION_TTL_SECONDS',
  MAX_UPLOAD_MB: 'MAX_UPLOAD_MB',
  ENABLE_EMAIL_NOTIFICATIONS: 'ENABLE_EMAIL_NOTIFICATIONS',
  AUTH_PROVIDER_MODE: 'AUTH_PROVIDER_MODE',
  SLA_DAYS_BEFORE_TMT: 'SLA_DAYS_BEFORE_TMT',
  ALLOW_MUKESRA_IMPORT_PENSIUN: 'ALLOW_MUKESRA_IMPORT_PENSIUN'
});

/**
 * Tepat 17 nama sheet resmi DB_MUKESRA sesuai docs/DATABASE.md Bagian 3.
 * @const {Object<string, string>}
 */
var APP_SHEET_NAMES = Object.freeze({
  MASTER_PEGAWAI: 'MASTER_PEGAWAI',
  MASTER_PENSIUN: 'MASTER_PENSIUN',
  MASTER_MUTASI: 'MASTER_MUTASI',
  MASTER_KP: 'MASTER_KP',
  VERIFICATION_RECORDS: 'VERIFICATION_RECORDS',
  DOCUMENT_RECORDS: 'DOCUMENT_RECORDS',
  USERS: 'USERS',
  ROLES: 'ROLES',
  ROLE_PERMISSIONS: 'ROLE_PERMISSIONS',
  PERIODS: 'PERIODS',
  PERIOD_SNAPSHOTS: 'PERIOD_SNAPSHOTS',
  IMPORT_LOG: 'IMPORT_LOG',
  AUDIT_LOG: 'AUDIT_LOG',
  NOTIFICATIONS: 'NOTIFICATIONS',
  CONFIG: 'CONFIG',
  DOCUMENT_TYPES: 'DOCUMENT_TYPES',
  STATUS_REFERENCE: 'STATUS_REFERENCE'
});

/** @const {Object<string, string>} */
var APP_PROCESS_TYPES = Object.freeze({
  PENSIUN: 'PENSIUN',
  MUTASI: 'MUTASI',
  KP: 'KP'
});

/**
 * Tepat 9 role resmi sistem sesuai docs/PERMISSIONS.md Bagian 4.
 * @const {Object<string, string>}
 */
var APP_ROLES = Object.freeze({
  SUPER_ADMIN: 'SUPER_ADMIN',
  ADMIN: 'ADMIN',
  TIM_MUKESRA: 'TIM_MUKESRA',
  VERIFIKATOR_BMNP: 'VERIFIKATOR_BMNP',
  VERIFIKATOR_INSPEKTORAT: 'VERIFIKATOR_INSPEKTORAT',
  VERIFIKATOR_BPK: 'VERIFIKATOR_BPK',
  VERIFIKATOR_PUSDATIN: 'VERIFIKATOR_PUSDATIN',
  VERIFIKATOR_BKPUK: 'VERIFIKATOR_BKPUK',
  VERIFIKATOR_GAJI: 'VERIFIKATOR_GAJI'
});

/**
 * Tepat 6 tim verifikator resmi sesuai docs/BUSINESS_PROCESS.md Bagian 3.1.
 * @const {Object<string, string>}
 */
var APP_VERIFIER_TEAMS = Object.freeze({
  BMNP: 'BMNP',
  INSPEKTORAT: 'INSPEKTORAT',
  BPK: 'BPK',
  PUSDATIN: 'PUSDATIN',
  BKPUK: 'BKPUK',
  BAGIAN_GAJI: 'BAGIAN_GAJI'
});

/** @const {Object<string, string>} */
var APP_ROLE_TO_TEAM_MAP = Object.freeze({
  VERIFIKATOR_BMNP: 'BMNP',
  VERIFIKATOR_INSPEKTORAT: 'INSPEKTORAT',
  VERIFIKATOR_BPK: 'BPK',
  VERIFIKATOR_PUSDATIN: 'PUSDATIN',
  VERIFIKATOR_BKPUK: 'BKPUK',
  VERIFIKATOR_GAJI: 'BAGIAN_GAJI'
});

/** @const {Object<string, string>} */
var APP_USER_STATUS = Object.freeze({
  AKTIF: 'AKTIF',
  NONAKTIF: 'NONAKTIF'
});

/** @const {Object<string, string>} */
var APP_RECORD_STATUS = Object.freeze({
  DRAFT: 'DRAFT',
  AKTIF: 'AKTIF',
  SIAP_FINAL: 'SIAP_FINAL',
  FINAL: 'FINAL',
  REOPENED: 'REOPENED',
  VOID: 'VOID'
});

/** @const {Object<string, string>} */
var APP_PERIOD_STATUS = Object.freeze({
  DRAFT: 'DRAFT',
  AKTIF: 'AKTIF',
  DITUTUP: 'DITUTUP',
  ARSIP: 'ARSIP',
  DIBUKA_KEMBALI: 'DIBUKA_KEMBALI'
});

/** @const {Array<string>} */
var APP_MUTABLE_PERIOD_STATUSES = Object.freeze([
  'AKTIF',
  'DIBUKA_KEMBALI'
]);

/**
 * Metode pemenuhan dokumen resmi (OPEN-01 — ACCEPTED).
 * @const {Object<string, string>}
 */
var APP_FULFILLMENT_METHODS = Object.freeze({
  LINK: 'LINK',
  UNGGAH: 'UNGGAH',
  SIMPEG: 'SIMPEG'
});

/**
 * Status turunan verifikasi untuk KPI & tampilan (5 status standar Fase 7).
 * @const {Object<string, string>}
 */
var APP_DERIVED_VERIFICATION_STATUS = Object.freeze({
  BELUM_DIVERIFIKASI: 'BELUM_DIVERIFIKASI',
  DALAM_PROSES: 'DALAM_PROSES',
  PERLU_PERBAIKAN: 'PERLU_PERBAIKAN',
  TERVERIFIKASI: 'TERVERIFIKASI',
  TIDAK_BERLAKU: 'TIDAK_BERLAKU'
});

/**
 * Label bahasa Indonesia baku untuk kategori Status Berkas / Status Verifikasi.
 * Tetap memakai kode kanonik database agar kompatibel dengan data lama & STATUS_REFERENCE (24 baris).
 * @const {Object<string, string>}
 */
var APP_VERIFICATION_STATUS_LABELS = Object.freeze({
  BELUM_DIVERIFIKASI: 'Belum Ada',
  DALAM_PROSES: 'Dalam Proses',
  PERLU_PERBAIKAN: 'Perlu Perbaikan',
  TERVERIFIKASI: 'Diunggah',
  TIDAK_BERLAKU: 'Tidak Diterbitkan'
});

/**
 * Keterangan resmi tiap kategori Status Berkas / Status Verifikasi untuk panduan staf di modal & tooltip.
 * @const {Object<string, string>}
 */
var APP_VERIFICATION_STATUS_DESCRIPTIONS = Object.freeze({
  BELUM_DIVERIFIKASI: 'Dokumen belum dimiliki atau belum diajukan',
  DALAM_PROSES: 'Dokumen sedang diproses oleh unit penerbit',
  PERLU_PERBAIKAN: 'Dokumen perlu diperbaiki sesuai catatan koordinator',
  TERVERIFIKASI: 'Dokumen tersedia, lengkap, dan valid',
  TIDAK_BERLAKU: 'Tidak berlaku atau diterbitkan untuk pegawai ini'
});

/**
 * Aturan dokumen dan unggahan (OPEN-07 — ACCEPTED).
 * @const {Object}
 */
var APP_DOCUMENT_RULES = Object.freeze({
  MAX_SIZE_MB: 10,
  MAX_SIZE_BYTES: 10485760,
  ALLOWED_MIME_TYPES: Object.freeze(['application/pdf', 'image/jpeg', 'image/png']),
  ALLOWED_EXTENSIONS: Object.freeze(['pdf', 'jpg', 'jpeg', 'png']),
  ARCHIVE_MODE: 'SOFT_ARCHIVE',
  DRIVE_PERMISSION_MODE: 'RESTRICTED'
});

/** @const {Object} */
var APP_PAGINATION_DEFAULTS = Object.freeze({
  DEFAULT_PAGE: 1,
  DEFAULT_PAGE_SIZE: 25,
  MAX_PAGE_SIZE: 100,
  SORT_DIRECTIONS: Object.freeze(['asc', 'desc'])
});

/** @const {Object} */
var APP_SESSION_DEFAULTS = Object.freeze({
  DEFAULT_TTL_SECONDS: 21600,
  MIN_TTL_SECONDS: 300,
  MAX_TTL_SECONDS: 86400
});

/** @const {Object} */
var APP_LOCK_DEFAULTS = Object.freeze({
  WAIT_TIMEOUT_MS: 15000
});

/** @const {Array<string>} */
var APP_LKSDM_CODES = Object.freeze(['1', '2', '3', '4', '5', '6', '7', '8']);

/** @const {Object<string, string>} */
var APP_ID_PREFIXES = Object.freeze({
  PGW: 'PGW',
  PSN: 'PSN',
  MUT: 'MUT',
  KP: 'KP',
  VER: 'VER',
  DOC: 'DOC',
  PRD: 'PRD',
  SNP: 'SNP',
  IMP: 'IMP',
  AUD: 'AUD',
  NTF: 'NTF',
  USR: 'USR',
  REQ: 'REQ'
});

/** @const {Object<string, RegExp>} */
var APP_PATTERNS = Object.freeze({
  NIP: /^\d{18}$/,
  NO_HP: /^(?:\+62|62|0)[0-9]{8,14}$/,
  ISO_DATE: /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/,
  PERIOD_ID: /^PRD-\d{4}-(0[1-9]|1[0-2])$/,
  USERNAME: /^[a-z0-9._-]{3,50}$/,
  EMAIL: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  HTTP_URL: /^https?:\/\/[^\s/$.?#].[^\s]*$/i
});

/**
 * Nilai default aman konfigurasi runtime (tanpa hardcode ID atau kredensial).
 * @const {Object}
 */
var APP_CONFIG_DEFAULTS = Object.freeze({
  APP_ENV: 'DEV',
  APP_TIMEZONE: 'Asia/Jakarta',
  MAX_UPLOAD_MB: 10,
  ALLOWED_MIME_TYPES: 'application/pdf,image/jpeg,image/png',
  DOC_ARCHIVE_MODE: 'SOFT_ARCHIVE',
  ENABLE_EMAIL_NOTIFICATIONS: false,
  SESSION_TTL_SECONDS: 21600,
  AUTH_PROVIDER_MODE: 'SHEET_PROVISIONAL',
  SLA_DAYS_BEFORE_TMT: '',
  ALLOW_MUKESRA_IMPORT_PENSIUN: false
});
