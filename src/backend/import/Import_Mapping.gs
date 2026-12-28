/**
 * @fileoverview Pemetaan kolom sumber data Excel ke skema target DB_MUKESRA,
 * aturan prioritas sumber Pensiun (OPEN-04), auto-suggest, validasi, dan preset mapping.
 *
 * Fase 6 — Import & Reconciliation · Modul 6.2 (Mapping Kolom Sumber Data)
 * Pemilik: Agent 07 — Import & Reconciliation Engineer
 *
 * Prinsip arsitektur & keamanan:
 * - Seluruh persistensi preset melalui DB_Repository.gs pada sheet CONFIG eksisting
 *   (prefiks IMPORT_MAPPING_PRESET::) — tanpa menambah sheet baru di luar 17 sheet resmi.
 * - Zero akses langsung ke SpreadsheetApp, DriveApp, atau CacheService.
 * - Field wajib entitas dan larangan duplikasi dua kolom sumber ke satu field target
 *   ditegakkan di backend.
 */

/** @const {string} */
var IMPORT_PRESET_CONFIG_PREFIX_ = 'IMPORT_MAPPING_PRESET::';

/** @const {Object<string, string>} */
var IMPORT_SOURCE_MODES = Object.freeze({
  PRIMARY: 'PRIMARY',
  ENRICHMENT: 'ENRICHMENT',
  PENDUKUNG: 'ENRICHMENT'
});

/** @const {Object<string, string>} */
var IMPORT_MODES = Object.freeze({
  INITIAL: 'INITIAL',
  UPDATE: 'UPDATE'
});

/** @const {string} */
var IMPORT_DB_PEGAWAI_SOURCE_ID = '__DB_MASTER_PEGAWAI__';

/**
 * Pemetaan field target Pensiun/Mutasi/KP ke kolom sumber di MASTER_PEGAWAI (read-only lookup).
 * @const {Object<string, Object<string, string>>}
 */
var IMPORT_MASTER_PEGAWAI_LOOKUP_MAP = Object.freeze({
  PEGAWAI: Object.freeze({}),
  PENSIUN: Object.freeze({
    nama: 'nama',
    no_hp: 'no_hp',
    instansi_asal: 'instansi_asal',
    unit_kerja: 'unit_kerja',
    lksdm: 'lksdm'
  }),
  MUTASI: Object.freeze({
    nama: 'nama',
    no_hp: 'no_hp',
    jabatan: 'jabatan',
    instansi_asal: 'instansi_asal',
    unit_kerja_existing: 'unit_kerja',
    lksdm: 'lksdm'
  }),
  KP: Object.freeze({
    nama: 'nama',
    no_hp: 'no_hp',
    jabatan: 'jabatan',
    golongan_lama: 'pangkat_golongan',
    instansi_asal: 'instansi_asal',
    unit_kerja: 'unit_kerja',
    lksdm: 'lksdm'
  })
});

/** @const {Object<string, boolean>} */
var IMPORT_SYSTEM_COLUMNS_ = Object.freeze({
  pegawai_id: true,
  record_id: true,
  period_id: true,
  process_type: true,
  source_record_id: true,
  record_status: true,
  finalized_at: true,
  finalized_by: true,
  reopen_reason: true,
  data_source: true,
  is_active: true,
  sk_mutasi_doc_id: true,
  sk_kp_doc_id: true,
  created_at: true,
  created_by: true,
  updated_at: true,
  updated_by: true,
  version: true
});

/** @const {Array<string>} */
var IMPORT_SOURCE_ROLES = Object.freeze([
  'NOMINATIF_PENSIUN',
  'NOMINATIF_PROYEKSI_BUP',
  'SIMPEG',
  'EKS_INSTANSI',
  'SIASN_PEMBERHENTIAN',
  'MUTASI_EXCEL',
  'KP_EXCEL',
  'PEGAWAI_EXCEL',
  'CUSTOM'
]);

/** @const {string} */
var IMPORT_STATIC_DEFAULT_SOURCE_ID = '__STATIC_FILE_DEFAULT__';

/** @const {string} */
var IMPORT_REVIEW_FALLBACK_VALUE = 'Perlu Ditinjau';

/**
 * Konfigurasi field kategori/status yang mendukung opsi Nilai Tetap / Default per File.
 * Aturan ketat: nilai BUP hanya disarankan otomatis bila profil file = NOMINATIF_PROYEKSI_BUP.
 * @const {Object<string, Object>}
 */
var IMPORT_STATIC_DEFAULT_FIELDS = Object.freeze({
  jenis_pemberhentian: Object.freeze({
    options: Object.freeze(['BUP', 'APS / Atas Permintaan Sendiri', 'Meninggal Dunia', 'Perlu Ditinjau']),
    allowCustom: true,
    profileAutoSuggest: Object.freeze({ NOMINATIF_PROYEKSI_BUP: 'BUP' }),
    reviewFallback: 'Perlu Ditinjau'
  }),
  jenis_kp: Object.freeze({
    options: Object.freeze(['Reguler', 'Pilihan', 'Pengabdian', 'Perlu Ditinjau']),
    allowCustom: true
  }),
  status_kepegawaian: Object.freeze({
    options: Object.freeze(['PNS', 'PPPK', 'Perlu Ditinjau']),
    allowCustom: true
  }),
  instansi_asal: Object.freeze({
    options: Object.freeze(['LIPI', 'BPPT', 'LAPAN', 'BATAN', 'Ristek/BRIN', 'Perlu Ditinjau']),
    allowCustom: true
  }),
  instansi_penerima: Object.freeze({
    options: Object.freeze([]),
    allowCustom: true
  })
});

/**
 * Definisi entitas target import sesuai DB_Schema.gs.
 * @const {Object<string, Object>}
 */
var IMPORT_TARGET_ENTITIES = Object.freeze({
  PEGAWAI: Object.freeze({
    processType: 'PEGAWAI',
    targetSheet: 'MASTER_PEGAWAI',
    label: 'Master Pegawai',
    requiredFields: Object.freeze(['nip', 'nama']),
    openDecision: null,
    fields: Object.freeze([
      Object.freeze({ name: 'nip', label: 'NIP (18 digit teks)', type: 'nip', required: true }),
      Object.freeze({ name: 'nama', label: 'Nama Pegawai', type: 'string', required: true }),
      Object.freeze({ name: 'no_hp', label: 'No. HP', type: 'no_hp', required: false }),
      Object.freeze({ name: 'email', label: 'Email Dinas', type: 'email', required: false }),
      Object.freeze({ name: 'jabatan', label: 'Jabatan', type: 'string', required: false }),
      Object.freeze({ name: 'pangkat_golongan', label: 'Pangkat / Golongan', type: 'string', required: false }),
      Object.freeze({ name: 'tmt_golongan', label: 'TMT Golongan', type: 'date', required: false }),
      Object.freeze({ name: 'tgl_pensiun_simpeg', label: 'Tgl Pensiun (Ref SIMPEG)', type: 'date', required: false }),
      Object.freeze({ name: 'instansi_asal', label: 'Instansi Asal', type: 'string', required: false }),
      Object.freeze({ name: 'unit_kerja', label: 'Unit Kerja / Satker', type: 'string', required: false }),
      Object.freeze({ name: 'unor', label: 'Unit Organisasi (Unor)', type: 'string', required: false }),
      Object.freeze({ name: 'lksdm', label: 'Kode LKSDM (1-8)', type: 'lksdm', required: false }),
      Object.freeze({ name: 'status_kepegawaian', label: 'Status Kepegawaian', type: 'string', required: false })
    ])
  }),
  PENSIUN: Object.freeze({
    processType: 'PENSIUN',
    targetSheet: 'MASTER_PENSIUN',
    label: 'Master Pensiun',
    requiredFields: Object.freeze(['nip', 'nama', 'jenis_pemberhentian', 'tmt_pensiun']),
    openDecision: 'OPEN-04',
    fields: Object.freeze([
      Object.freeze({ name: 'nip', label: 'NIP (18 digit teks)', type: 'nip', required: true, isPrimary: true }),
      Object.freeze({ name: 'nama', label: 'Nama Pegawai', type: 'string', required: true, isPrimary: true }),
      Object.freeze({ name: 'no_hp', label: 'No. HP', type: 'no_hp', required: false, isPrimary: true }),
      Object.freeze({ name: 'jenis_pemberhentian', label: 'Jenis Pemberhentian', type: 'string', required: true, isPrimary: true }),
      Object.freeze({ name: 'tmt_pensiun', label: 'TMT Pensiun', type: 'date', required: true, isPrimary: true }),
      Object.freeze({ name: 'instansi_asal', label: 'Instansi Asal', type: 'string', required: false, isPrimary: true }),
      Object.freeze({ name: 'unit_kerja', label: 'Unit Kerja / Satker', type: 'string', required: false, isPrimary: true }),
      Object.freeze({ name: 'lksdm', label: 'Kode LKSDM (1-8)', type: 'lksdm', required: false, isPrimary: true }),
      Object.freeze({ name: 'no_sk_pensiun', label: 'No. SK Pensiun', type: 'string', required: false, isPrimary: true }),
      Object.freeze({ name: 'keterangan', label: 'Keterangan', type: 'string', required: false, isPrimary: false })
    ])
  }),
  MUTASI: Object.freeze({
    processType: 'MUTASI',
    targetSheet: 'MASTER_MUTASI',
    label: 'Master Mutasi',
    requiredFields: Object.freeze(['nip', 'nama', 'instansi_penerima', 'tmt_mutasi']),
    openDecision: null,
    fields: Object.freeze([
      Object.freeze({ name: 'nip', label: 'NIP (18 digit teks)', type: 'nip', required: true, isPrimary: true }),
      Object.freeze({ name: 'nama', label: 'Nama Pegawai', type: 'string', required: true, isPrimary: true }),
      Object.freeze({ name: 'no_hp', label: 'No. HP', type: 'no_hp', required: false, isPrimary: true }),
      Object.freeze({ name: 'jabatan', label: 'Jabatan', type: 'string', required: false, isPrimary: true }),
      Object.freeze({ name: 'instansi_penerima', label: 'Instansi Penerima', type: 'string', required: true, isPrimary: true }),
      Object.freeze({ name: 'tmt_mutasi', label: 'TMT Mutasi', type: 'date', required: true, isPrimary: true }),
      Object.freeze({ name: 'tmt_sk_pemberhentian', label: 'TMT SK Pemberhentian', type: 'date', required: false, isPrimary: true }),
      Object.freeze({ name: 'instansi_asal', label: 'Instansi Asal', type: 'string', required: false, isPrimary: true }),
      Object.freeze({ name: 'unit_kerja_existing', label: 'Unit Kerja Existing', type: 'string', required: false, isPrimary: true }),
      Object.freeze({ name: 'lksdm', label: 'Kode LKSDM (1-8)', type: 'lksdm', required: false, isPrimary: true }),
      Object.freeze({ name: 'sk_mutasi_url', label: 'Dokumen SK Mutasi', type: 'url', required: false, isPrimary: true }),
      Object.freeze({ name: 'keterangan', label: 'Keterangan', type: 'string', required: false, isPrimary: false })
    ])
  }),
  KP: Object.freeze({
    processType: 'KP',
    targetSheet: 'MASTER_KP',
    label: 'Master KP (Provisional OPEN-02)',
    requiredFields: Object.freeze(['nip', 'nama', 'tmt_kp']),
    openDecision: 'OPEN-02',
    fields: Object.freeze([
      Object.freeze({ name: 'nip', label: 'NIP (18 digit teks)', type: 'nip', required: true }),
      Object.freeze({ name: 'nama', label: 'Nama Pegawai', type: 'string', required: true }),
      Object.freeze({ name: 'no_hp', label: 'No. HP', type: 'no_hp', required: false }),
      Object.freeze({ name: 'jabatan', label: 'Jabatan', type: 'string', required: false }),
      Object.freeze({ name: 'jenis_kp', label: 'Jenis KP', type: 'string', required: false }),
      Object.freeze({ name: 'tmt_kp', label: 'TMT KP', type: 'date', required: true }),
      Object.freeze({ name: 'golongan_lama', label: 'Golongan Lama', type: 'string', required: false }),
      Object.freeze({ name: 'golongan_baru', label: 'Golongan Baru', type: 'string', required: false }),
      Object.freeze({ name: 'instansi_asal', label: 'Instansi Asal', type: 'string', required: false }),
      Object.freeze({ name: 'unit_kerja', label: 'Unit Kerja / Satker', type: 'string', required: false }),
      Object.freeze({ name: 'lksdm', label: 'Kode LKSDM (1-8)', type: 'lksdm', required: false }),
      Object.freeze({ name: 'no_sk_kp', label: 'No. SK KP', type: 'string', required: false }),
      Object.freeze({ name: 'sk_kp_url', label: 'URL Dokumen SK KP', type: 'url', required: false }),
      Object.freeze({ name: 'keterangan', label: 'Keterangan', type: 'string', required: false })
    ])
  })
});

/**
 * Aturan prioritas resmi sumber data Pensiun (OPEN-04 — ACCEPTED).
 * SIMPEG secara eksplisit BUKAN sumber utama tmt_pensiun.
 * @const {Object<string, Array<string>>}
 */
var IMPORT_OPEN04_PRIORITY = Object.freeze({
  nip: Object.freeze(['NOMINATIF_PENSIUN', 'NOMINATIF_PROYEKSI_BUP', 'SIMPEG', 'EKS_INSTANSI', 'SIASN_PEMBERHENTIAN']),
  nama: Object.freeze(['NOMINATIF_PENSIUN', 'NOMINATIF_PROYEKSI_BUP']),
  jenis_pemberhentian: Object.freeze(['NOMINATIF_PENSIUN', 'NOMINATIF_PROYEKSI_BUP']),
  tmt_pensiun: Object.freeze(['NOMINATIF_PENSIUN', 'NOMINATIF_PROYEKSI_BUP']),
  no_hp: Object.freeze(['SIMPEG']),
  unit_kerja: Object.freeze(['SIMPEG']),
  lksdm: Object.freeze(['SIMPEG']),
  instansi_asal: Object.freeze(['EKS_INSTANSI']),
  no_sk_pensiun: Object.freeze(['SIASN_PEMBERHENTIAN'])
});

/**
 * Daftar alias header umum untuk auto-suggest mapping.
 * @const {Object<string, Array<string>>}
 */
var IMPORT_HEADER_ALIASES_ = Object.freeze({
  nip: Object.freeze(['nip', 'nip baru', 'nip18', 'nip pegawai', 'nomor induk pegawai', 'no nip']),
  nama: Object.freeze(['nama', 'nama lengkap', 'nama pegawai', 'nama pns', 'pegawai']),
  no_hp: Object.freeze(['no hp', 'nomor hp', 'no telp', 'no telepon', 'hp', 'telepon', 'nomor telepon', 'no wa', 'whatsapp']),
  email: Object.freeze(['email', 'email dinas', 'e mail', 'surel']),
  jabatan: Object.freeze(['jabatan', 'nama jabatan', 'jabatan terakhir', 'jab']),
  pangkat_golongan: Object.freeze(['pangkat golongan', 'pangkat', 'golongan', 'gol ruang', 'pangkat gol']),
  tmt_golongan: Object.freeze(['tmt golongan', 'tmt gol', 'tmt pangkat']),
  tgl_pensiun_simpeg: Object.freeze(['tgl pensiun simpeg', 'tanggal pensiun', 'estimasi pensiun', 'tmt pensiun simpeg']),
  jenis_pemberhentian: Object.freeze(['jenis pemberhentian', 'jenis pensiun', 'alasan berhenti', 'kategori pensiun']),
  tmt_pensiun: Object.freeze(['tmt pensiun', 'tmt', 'tmt bkn', 'tanggal tmt pensiun']),
  instansi_asal: Object.freeze(['instansi asal', 'instansi asal sebelum brin', 'eks instansi', 'instansi lama', 'asal instansi', 'instansi sebelum brin', 'nama instansi asal']),
  instansi_penerima: Object.freeze(['instansi penerima', 'instansi tujuan', 'tujuan mutasi', 'penerima']),
  unit_kerja: Object.freeze(['unit kerja', 'nama satker', 'satker', 'satuan kerja', 'unit']),
  unit_kerja_existing: Object.freeze(['unit kerja existing', 'unit kerja', 'nama satker', 'satker', 'unit asal', 'unit existing']),
  unor: Object.freeze(['unor', 'unit organisasi', 'nama unor']),
  lksdm: Object.freeze(['lksdm', 'kawasan sdm', 'kode lksdm', 'layanan kawasan sdm', 'kawasan']),
  status_kepegawaian: Object.freeze(['status kepegawaian', 'kedudukan hukum', 'status pegawai', 'status pns']),
  no_sk_pensiun: Object.freeze(['no sk pensiun', 'no sk', 'nomor sk', 'nomor sk pensiun', 'sk pensiun']),
  tmt_mutasi: Object.freeze(['tmt mutasi', 'tanggal mutasi', 'tmt pindah', 'tmt']),
  tmt_sk_pemberhentian: Object.freeze(['tmt sk pemberhentian', 'tmt sk berhenti', 'tgl sk pemberhentian']),
  sk_mutasi_url: Object.freeze(['sk mutasi url', 'link sk mutasi', 'url sk', 'dokumen sk mutasi', 'tautan sk']),
  jenis_kp: Object.freeze(['jenis kp', 'jenis kenaikan pangkat', 'kategori kp']),
  tmt_kp: Object.freeze(['tmt kp', 'tmt kenaikan pangkat', 'tmt']),
  golongan_lama: Object.freeze(['golongan lama', 'gol lama', 'pangkat lama']),
  golongan_baru: Object.freeze(['golongan baru', 'gol baru', 'pangkat baru']),
  no_sk_kp: Object.freeze(['no sk kp', 'nomor sk kp', 'no sk', 'nomor sk']),
  sk_kp_url: Object.freeze(['sk kp url', 'link sk kp', 'url sk', 'dokumen sk kp']),
  keterangan: Object.freeze(['keterangan', 'catatan', 'ket', 'notes', 'deskripsi'])
});

/**
 * Mengambil definisi skema target import berdasarkan processType.
 *
 * @param {string} processType PEGAWAI | PENSIUN | MUTASI | KP.
 * @return {Object}
 */
function getImportTargetEntity(processType) {
  var key = String(processType || '').trim().toUpperCase();
  if (!key || !Object.prototype.hasOwnProperty.call(IMPORT_TARGET_ENTITIES, key)) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Tipe target import tidak dikenali: ' + String(processType || '') + ' (pilih PEGAWAI, PENSIUN, MUTASI, atau KP).',
      'processType'
    );
  }
  return IMPORT_TARGET_ENTITIES[key];
}

/**
 * Mengembalikan seluruh entitas target yang disinkronkan secara dinamis terhadap skema DB_Schema.gs
 * sehingga tidak ada kolom bisnis database yang terlewat pada UI checklist mapping.
 *
 * @return {Object<string, Object>}
 */
function getDynamicImportTargetEntities() {
  var result = {};
  var keys = Object.keys(IMPORT_TARGET_ENTITIES);
  for (var i = 0; i < keys.length; i++) {
    var key = keys[i];
    var base = IMPORT_TARGET_ENTITIES[key];
    var fieldMap = {};
    var fields = [];
    for (var f = 0; f < base.fields.length; f++) {
      var bf = base.fields[f];
      fieldMap[bf.name] = bf;
      fields.push({
        name: bf.name,
        label: bf.label,
        type: bf.type,
        required: bf.required === true,
        isPrimary: bf.isPrimary !== false,
        dbType: bf.type
      });
    }

    if (typeof getDbSheetSchema === 'function') {
      try {
        var schema = getDbSheetSchema(base.targetSheet);
        if (schema && Array.isArray(schema.columns)) {
          for (var c = 0; c < schema.columns.length; c++) {
            var sc = schema.columns[c];
            if (IMPORT_SYSTEM_COLUMNS_[sc.name]) continue;
            if (fieldMap[sc.name]) {
              for (var ef = 0; ef < fields.length; ef++) {
                if (fields[ef].name === sc.name) {
                  fields[ef].dbType = sc.type;
                  break;
                }
              }
            } else {
              var autoType = sc.type === 'DATE' ? 'date' : 'string';
              fields.push({
                name: sc.name,
                label: sc.name.replace(/_/g, ' ').replace(/\b\w/g, function (ch) { return ch.toUpperCase(); }),
                type: autoType,
                required: sc.required === true,
                isPrimary: false,
                dbType: sc.type
              });
            }
          }
        }
      } catch (err) {
        // Gunakan definisi statis bila skema DB belum termuat pada konteks uji parsial.
      }
    }

    result[key] = {
      processType: base.processType,
      targetSheet: base.targetSheet,
      label: base.label,
      requiredFields: base.requiredFields.slice(),
      openDecision: base.openDecision,
      lookupableFields: IMPORT_MASTER_PEGAWAI_LOOKUP_MAP[key] || {},
      staticDefaultFields: IMPORT_STATIC_DEFAULT_FIELDS,
      fields: fields
    };
  }
  return result;
}

/**
 * Menormalkan nama header agar pencocokan alias tidak peka huruf besar/simbol.
 * @param {string} header
 * @return {string}
 */
function normalizeHeaderForMatch_(header) {
  return String(header || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Memberi saran pemetaan kolom otomatis (auto-suggest) tanpa bentrok dua kolom ke satu field target.
 *
 * @param {Array<string>} headers Daftar header sumber Excel.
 * @param {string} processType PEGAWAI | PENSIUN | MUTASI | KP.
 * @param {string=} sourceRole Peran sumber opsional (mis. NOMINATIF_PENSIUN, SIMPEG).
 * @return {{mappings: Object<string, string>, suggestions: Array<Object>, unmappedHeaders: Array<string>}}
 */
function suggestColumnMapping(headers, processType, sourceRole) {
  var entity = getImportTargetEntity(processType);
  var role = String(sourceRole || 'CUSTOM').trim().toUpperCase();
  var headerList = Array.isArray(headers) ? headers : [];
  var fieldNames = entity.fields.map(function (f) { return f.name; });

  // Urutkan field yang diprioritaskan untuk sourceRole ini terlebih dahulu.
  var orderedFields = fieldNames.slice();
  if (entity.processType === 'PENSIUN' && role) {
    orderedFields.sort(function (a, b) {
      var aPrio = IMPORT_OPEN04_PRIORITY[a] && IMPORT_OPEN04_PRIORITY[a][0] === role ? 0 : 1;
      var bPrio = IMPORT_OPEN04_PRIORITY[b] && IMPORT_OPEN04_PRIORITY[b][0] === role ? 0 : 1;
      return aPrio - bPrio;
    });
  }

  var mappings = {};
  var suggestions = [];
  var unmappedHeaders = [];
  var usedTargets = {};

  for (var i = 0; i < headerList.length; i++) {
    var rawH = String(headerList[i] || '').trim();
    var normH = normalizeHeaderForMatch_(rawH);
    var matchedTarget = '';
    var confidence = 0;

    if (normH) {
      // Khusus SIMPEG pada import Pensiun: jangan otomatis petakan tmt pensiun ke tmt_pensiun (OPEN-04).
      for (var f = 0; f < orderedFields.length; f++) {
        var fieldName = orderedFields[f];
        if (usedTargets[fieldName]) continue;
        if (entity.processType === 'PENSIUN' && role === 'SIMPEG' && fieldName === 'tmt_pensiun') {
          continue;
        }
        var aliases = IMPORT_HEADER_ALIASES_[fieldName] || [fieldName.replace(/_/g, ' ')];
        if (normH === normalizeHeaderForMatch_(fieldName)) {
          matchedTarget = fieldName;
          confidence = 1.0;
          break;
        }
        for (var a = 0; a < aliases.length; a++) {
          if (normH === normalizeHeaderForMatch_(aliases[a])) {
            matchedTarget = fieldName;
            confidence = 0.95;
            break;
          }
        }
        if (matchedTarget) break;
      }

      // Fallback partial match terkontrol hanya bila belum ada exact match.
      if (!matchedTarget) {
        for (var fp = 0; fp < orderedFields.length; fp++) {
          var fName = orderedFields[fp];
          if (usedTargets[fName]) continue;
          if (entity.processType === 'PENSIUN' && role === 'SIMPEG' && fName === 'tmt_pensiun') {
            continue;
          }
          var pAliases = IMPORT_HEADER_ALIASES_[fName] || [];
          for (var pa = 0; pa < pAliases.length; pa++) {
            var al = normalizeHeaderForMatch_(pAliases[pa]);
            if (al.length >= 4 && normH.indexOf(al) !== -1) {
              matchedTarget = fName;
              confidence = 0.7;
              break;
            }
          }
          if (matchedTarget) break;
        }
      }
    }

    if (matchedTarget) {
      usedTargets[matchedTarget] = true;
      mappings[rawH] = matchedTarget;
      suggestions.push({ header: rawH, targetField: matchedTarget, confidence: confidence });
    } else {
      mappings[rawH] = '';
      unmappedHeaders.push(rawH);
    }
  }

  return {
    mappings: mappings,
    suggestions: suggestions,
    unmappedHeaders: unmappedHeaders
  };
}

/**
 * Memvalidasi konfigurasi pemetaan kolom lintas satu atau lebih sumber data.
 * Menolak duplikasi mapping target dalam satu sumber dan field wajib yang belum dipetakan.
 *
 * @param {string} processType PEGAWAI | PENSIUN | MUTASI | KP.
 * @param {Array<Object>} sources Daftar sumber terstandar ({ sourceId, fileName, headers }).
 * @param {Object<string, Object<string, string>>} mappingsBySource Peta sourceId -> { sourceHeader: targetField }.
 * @param {Object=} options { importMode?: 'INITIAL'|'UPDATE', syncExistingOnly?: boolean, selectedFields?: Array<string>, targetMappings?: Object<string, Object<string, string>> }.
 * @return {{valid: boolean, errors: Array<Object>, warnings: Array<Object>, mappedRequiredFields: Array<string>, missingRequiredFields: Array<string>}}
 */
function validateImportMappings(processType, sources, mappingsBySource, options) {
  var opts = (options && typeof options === 'object') ? options : {};
  var importMode = String(opts.importMode || IMPORT_MODES.INITIAL).trim().toUpperCase() === IMPORT_MODES.UPDATE
    ? IMPORT_MODES.UPDATE
    : IMPORT_MODES.INITIAL;
  var syncExistingOnly = importMode === IMPORT_MODES.UPDATE && opts.syncExistingOnly === true;
  var entity = getImportTargetEntity(processType);
  var srcList = Array.isArray(sources) ? sources : [];
  var maps = (mappingsBySource && typeof mappingsBySource === 'object') ? mappingsBySource : {};
  var targetMaps = (opts.targetMappings && typeof opts.targetMappings === 'object') ? opts.targetMappings : null;
  var fieldSourcePrefs = (opts.fieldSourcePrefs && typeof opts.fieldSourcePrefs === 'object') ? opts.fieldSourcePrefs : null;
  var lookupMap = (entity.processType !== 'PEGAWAI' && IMPORT_MASTER_PEGAWAI_LOOKUP_MAP[entity.processType])
    ? IMPORT_MASTER_PEGAWAI_LOOKUP_MAP[entity.processType]
    : {};
  var useMasterPegawaiLookup = entity.processType !== 'PEGAWAI' && opts.useMasterPegawaiLookup === true;
  var lookupFieldsOpt = Array.isArray(opts.masterPegawaiLookupFields)
    ? opts.masterPegawaiLookupFields.map(function (f) { return String(f || '').trim(); }).filter(Boolean)
    : null;
  var allowedFields = {};
  for (var f = 0; f < entity.fields.length; f++) {
    allowedFields[entity.fields[f].name] = true;
  }

  var errors = [];
  var warnings = [];
  var mappedAcrossSources = {};

  // Field yang dapat dipenuhi oleh Lookup Database Master Pegawai (non-PEGAWAI).
  var lookupKeys = Object.keys(lookupMap);
  for (var lk = 0; lk < lookupKeys.length; lk++) {
    var lf = lookupKeys[lk];
    var explicitPref = (fieldSourcePrefs && Array.isArray(fieldSourcePrefs[lf])) ? fieldSourcePrefs[lf] : null;
    if (explicitPref && explicitPref.indexOf(IMPORT_DB_PEGAWAI_SOURCE_ID) !== -1) {
      mappedAcrossSources[lf] = true;
    } else if (useMasterPegawaiLookup && (!lookupFieldsOpt || lookupFieldsOpt.indexOf(lf) !== -1)) {
      if (!explicitPref || explicitPref.length === 0) {
        mappedAcrossSources[lf] = true;
      }
    }
  }

  if (!srcList.length) {
    errors.push({
      code: 'NO_SOURCES',
      field: 'sources',
      sourceId: null,
      message: 'Minimal satu file sumber Excel wajib diunggah.'
    });
    return {
      valid: false,
      errors: errors,
      warnings: warnings,
      mappedRequiredFields: [],
      missingRequiredFields: entity.requiredFields.slice()
    };
  }

  for (var s = 0; s < srcList.length; s++) {
    var src = srcList[s];
    var srcId = src.sourceId || ('SRC-' + (s + 1));
    var fileName = src.fileName || srcId;
    var srcRole = String(src.sourceRole || 'CUSTOM').toUpperCase();
    var srcMap = (maps[srcId] && typeof maps[srcId] === 'object') ? maps[srcId] : {};
    var srcDefaults = (opts.sourceDefaults && typeof opts.sourceDefaults === 'object' && opts.sourceDefaults[srcId])
      ? opts.sourceDefaults[srcId]
      : null;
    var tMap = (targetMaps && targetMaps[srcId] && typeof targetMaps[srcId] === 'object')
      ? targetMaps[srcId]
      : null;
    var targetToHeaders = {};
    var headerToTargets = {};
    var hasNipInSource = false;

    if (tMap) {
      var tFieldKeys = Object.keys(tMap);
      for (var tk = 0; tk < tFieldKeys.length; tk++) {
        var tfName = String(tFieldKeys[tk] || '').trim();
        var hdrName = String(tMap[tfName] || '').trim();
        if (!tfName || !hdrName) continue;

        // Jika nilai statis aktif untuk field non-NIP pada file ini, abaikan kolom Excel yang terbawa secara tidak sengaja.
        if (tfName !== 'nip' && srcDefaults && String(srcDefaults[tfName] === undefined || srcDefaults[tfName] === null ? '' : srcDefaults[tfName]).trim() !== '') {
          continue;
        }

        if (!allowedFields[tfName]) {
          errors.push({
            code: 'UNKNOWN_TARGET_FIELD',
            field: tfName,
            sourceId: srcId,
            message: 'Field target "' + tfName + '" pada "' + fileName + '" tidak valid untuk ' + entity.label + '.'
          });
          continue;
        }

        if (!headerToTargets[hdrName]) {
          headerToTargets[hdrName] = [];
        }
        headerToTargets[hdrName].push(tfName);
        mappedAcrossSources[tfName] = true;
        if (tfName === 'nip') {
          hasNipInSource = true;
        }

        if (entity.processType === 'PENSIUN' && srcRole === 'SIMPEG' && tfName === 'tmt_pensiun') {
          warnings.push({
            code: 'OPEN04_SIMPEG_TMT_WARNING',
            field: 'tmt_pensiun',
            sourceId: srcId,
            message: 'Sesuai OPEN-04, SIMPEG bukan sumber utama TMT Pensiun. Nilai dari Nominatif Data Pensiun akan diprioritaskan.'
          });
        }
      }

      var chKeys = Object.keys(headerToTargets);
      for (var ch = 0; ch < chKeys.length; ch++) {
        var colKey = chKeys[ch];
        if (headerToTargets[colKey].length > 1) {
          var dupFields = headerToTargets[colKey];
          errors.push({
            code: 'DUPLICATE_SOURCE_COLUMN_MAPPING',
            field: dupFields.indexOf('nip') !== -1 ? 'nip' : dupFields[0],
            sourceId: srcId,
            message: 'Kolom sumber "' + colKey + '" pada "' + fileName + '" dipetakan ke lebih dari satu field target (' + dupFields.join(', ') + '). Pilih kolom berbeda atau aktifkan nilai statis.'
          });
        }
      }

      // Tetap cek DUPLICATE_TARGET_MAPPING pada mappingsBySource untuk kompatibilitas.
      var legacyKeys = Object.keys(srcMap);
      for (var lkIdx = 0; lkIdx < legacyKeys.length; lkIdx++) {
        var lCol = legacyKeys[lkIdx];
        var lTarget = String(srcMap[lCol] || '').trim();
        if (!lTarget) continue;
        if (lTarget !== 'nip' && srcDefaults && String(srcDefaults[lTarget] === undefined || srcDefaults[lTarget] === null ? '' : srcDefaults[lTarget]).trim() !== '') {
          continue;
        }
        if (!allowedFields[lTarget]) continue;
        if (!targetToHeaders[lTarget]) targetToHeaders[lTarget] = [];
        targetToHeaders[lTarget].push(lCol);
      }
    } else {
      var keys = Object.keys(srcMap);
      for (var k = 0; k < keys.length; k++) {
        var colName = keys[k];
        var target = String(srcMap[colName] || '').trim();
        if (!target) continue;

        if (!allowedFields[target]) {
          errors.push({
            code: 'UNKNOWN_TARGET_FIELD',
            field: target,
            sourceId: srcId,
            message: 'Field target "' + target + '" pada "' + fileName + '" tidak valid untuk ' + entity.label + '.'
          });
          continue;
        }

        if (!targetToHeaders[target]) {
          targetToHeaders[target] = [];
        }
        targetToHeaders[target].push(colName);
        mappedAcrossSources[target] = true;
        if (target === 'nip') {
          hasNipInSource = true;
        }

        if (entity.processType === 'PENSIUN' && srcRole === 'SIMPEG' && target === 'tmt_pensiun') {
          warnings.push({
            code: 'OPEN04_SIMPEG_TMT_WARNING',
            field: 'tmt_pensiun',
            sourceId: srcId,
            message: 'Sesuai OPEN-04, SIMPEG bukan sumber utama TMT Pensiun. Nilai dari Nominatif Data Pensiun akan diprioritaskan.'
          });
        }
      }
    }

    // Tolak dua kolom sumber dipetakan ke field target yang sama dalam satu file.
    var tKeys = Object.keys(targetToHeaders);
    for (var t = 0; t < tKeys.length; t++) {
      var tField = tKeys[t];
      if (targetToHeaders[tField].length > 1) {
        errors.push({
          code: 'DUPLICATE_TARGET_MAPPING',
          field: tField,
          sourceId: srcId,
          message: 'Kolom sumber ganda (' + targetToHeaders[tField].join(', ') + ') dipetakan ke field target "' + tField + '" pada "' + fileName + '".'
        });
      }
    }

    if (!hasNipInSource) {
      errors.push({
        code: 'MISSING_NIP_MAPPING',
        field: 'nip',
        sourceId: srcId,
        message: 'Kolom NIP wajib dipetakan pada setiap file sumber ("' + fileName + '").'
      });
    }

    // Nilai tetap / default statis per file & saran profil Nominatif Proyeksi BUP.
    if (srcDefaults && typeof srcDefaults === 'object') {
      var defKeys = Object.keys(srcDefaults);
      for (var dk = 0; dk < defKeys.length; dk++) {
        var dfName = defKeys[dk];
        var dfVal = String(srcDefaults[dfName] === undefined || srcDefaults[dfName] === null ? '' : srcDefaults[dfName]).trim();
        if (dfVal !== '' && allowedFields[dfName]) {
          mappedAcrossSources[dfName] = true;
        }
      }
    }
    if (entity.processType === 'PENSIUN' && srcRole === 'NOMINATIF_PROYEKSI_BUP') {
      mappedAcrossSources.jenis_pemberhentian = true;
    }
  }

  if (entity.processType === 'PENSIUN' && opts.allowReviewFallback === true && !mappedAcrossSources.jenis_pemberhentian) {
    mappedAcrossSources.jenis_pemberhentian = true;
    warnings.push({
      code: 'UNMAPPED_JENIS_PEMBERHENTIAN_REVIEW',
      field: 'jenis_pemberhentian',
      sourceId: null,
      message: 'Kolom Jenis Pemberhentian tidak dipetakan & tidak ada nilai statis; seluruh baris akan ditandai "Perlu Ditinjau".'
    });
  }

  var hasPrimarySource = false;
  for (var ps = 0; ps < srcList.length; ps++) {
    var psMode = String(srcList[ps].sourceMode || 'PRIMARY').trim().toUpperCase();
    if (psMode !== 'ENRICHMENT' && psMode !== 'PENDUKUNG') {
      hasPrimarySource = true;
      break;
    }
  }

  var mappedReq = [];
  var missingReq = [];
  for (var r = 0; r < entity.requiredFields.length; r++) {
    var reqField = entity.requiredFields[r];
    if (mappedAcrossSources[reqField]) {
      mappedReq.push(reqField);
    } else if ((syncExistingOnly || !hasPrimarySource) && reqField !== 'nip') {
      // Mode Update Parsial (sinkronkan NIP eksisting) atau Enrichment-only hanya mewajibkan NIP + >=1 field lain.
      continue;
    } else {
      missingReq.push(reqField);
      errors.push({
        code: 'MISSING_REQUIRED_MAPPING',
        field: reqField,
        sourceId: null,
        message: 'Field wajib "' + reqField + '" belum dipetakan pada sumber data mana pun.'
      });
    }
  }

  if ((syncExistingOnly || !hasPrimarySource) && Object.keys(mappedAcrossSources).length < 2) {
    errors.push({
      code: syncExistingOnly ? 'MISSING_PARTIAL_UPDATE_FIELD' : 'MISSING_ENRICHMENT_FIELD',
      field: 'mappings',
      sourceId: null,
      message: syncExistingOnly
        ? 'Mode Update Parsial membutuhkan pemetaan NIP dan minimal satu kolom target yang akan diperbarui.'
        : 'Mode Pendukung/Enrichment membutuhkan NIP dan minimal satu field pelengkap yang dipetakan.'
    });
  }

  return {
    valid: errors.length === 0,
    errors: errors,
    warnings: warnings,
    mappedRequiredFields: mappedReq,
    missingRequiredFields: missingReq
  };
}

/**
 * Mengembalikan preset mapping bawaan (built-in) untuk 4 sumber Pensiun OPEN-04, Mutasi, KP, dan Pegawai.
 *
 * @param {string=} processType Filter opsional.
 * @return {Array<Object>}
 */
function getBuiltInImportPresets(processType) {
  var all = [
    {
      presetId: 'BUILTIN-NOMINATIF-PENSIUN',
      name: 'Bawaan: Nominatif Data Pensiun (OPEN-04)',
      processType: 'PENSIUN',
      sourceRole: 'NOMINATIF_PENSIUN',
      isBuiltIn: true,
      mappings: {
        NIP: 'nip',
        NAMA: 'nama',
        'JENIS PEMBERHENTIAN': 'jenis_pemberhentian',
        'TMT PENSIUN': 'tmt_pensiun',
        KETERANGAN: 'keterangan'
      }
    },
    {
      presetId: 'BUILTIN-SIMPEG-PENSIUN',
      name: 'Bawaan: SIMPEG (No. HP, Unit Kerja, LKSDM)',
      processType: 'PENSIUN',
      sourceRole: 'SIMPEG',
      isBuiltIn: true,
      mappings: {
        NIP: 'nip',
        'NOMOR HP': 'no_hp',
        'NAMA SATKER': 'unit_kerja',
        'KAWASAN SDM': 'lksdm'
      }
    },
    {
      presetId: 'BUILTIN-EKS-INSTANSI',
      name: 'Bawaan: Eks-Instansi (Instansi Asal)',
      processType: 'PENSIUN',
      sourceRole: 'EKS_INSTANSI',
      isBuiltIn: true,
      mappings: {
        NIP: 'nip',
        'INSTANSI ASAL SEBELUM BRIN': 'instansi_asal'
      }
    },
    {
      presetId: 'BUILTIN-SIASN-PENSIUN',
      name: 'Bawaan: SIASN Pemberhentian (No. SK)',
      processType: 'PENSIUN',
      sourceRole: 'SIASN_PEMBERHENTIAN',
      isBuiltIn: true,
      mappings: {
        NIP: 'nip',
        'No SK': 'no_sk_pensiun'
      }
    },
    {
      presetId: 'BUILTIN-MUTASI-EXCEL',
      name: 'Bawaan: Excel Mutasi',
      processType: 'MUTASI',
      sourceRole: 'MUTASI_EXCEL',
      isBuiltIn: true,
      mappings: {
        NIP: 'nip',
        NAMA: 'nama',
        'NO HP': 'no_hp',
        JABATAN: 'jabatan',
        'INSTANSI PENERIMA': 'instansi_penerima',
        'TMT MUTASI': 'tmt_mutasi',
        'TMT SK PEMBERHENTIAN': 'tmt_sk_pemberhentian',
        'INSTANSI ASAL': 'instansi_asal',
        'UNIT KERJA': 'unit_kerja_existing',
        LKSDM: 'lksdm',
        'DOKUMEN SK MUTASI': 'sk_mutasi_url',
        KETERANGAN: 'keterangan'
      }
    },
    {
      presetId: 'BUILTIN-KP-EXCEL',
      name: 'Bawaan: Excel KP (Provisional OPEN-02)',
      processType: 'KP',
      sourceRole: 'KP_EXCEL',
      isBuiltIn: true,
      mappings: {
        NIP: 'nip',
        NAMA: 'nama',
        'JENIS KP': 'jenis_kp',
        'TMT KP': 'tmt_kp',
        'GOLONGAN LAMA': 'golongan_lama',
        'GOLONGAN BARU': 'golongan_baru',
        'UNIT KERJA': 'unit_kerja',
        LKSDM: 'lksdm',
        'NO SK KP': 'no_sk_kp'
      }
    },
    {
      presetId: 'BUILTIN-PEGAWAI-EXCEL',
      name: 'Bawaan: Excel Master Pegawai',
      processType: 'PEGAWAI',
      sourceRole: 'PEGAWAI_EXCEL',
      isBuiltIn: true,
      mappings: {
        NIP: 'nip',
        NAMA: 'nama',
        'NOMOR HP': 'no_hp',
        EMAIL: 'email',
        JABATAN: 'jabatan',
        'PANGKAT GOLONGAN': 'pangkat_golongan',
        'INSTANSI ASAL': 'instansi_asal',
        'NAMA SATKER': 'unit_kerja',
        UNOR: 'unor',
        'KAWASAN SDM': 'lksdm'
      }
    }
  ];

  var filterType = String(processType || '').trim().toUpperCase();
  if (!filterType) return all;
  return all.filter(function (p) { return p.processType === filterType; });
}

/**
 * Mengambil seluruh preset mapping (built-in + custom aktif dari sheet CONFIG).
 *
 * @param {string=} processType Filter opsional PEGAWAI | PENSIUN | MUTASI | KP.
 * @return {Array<Object>}
 */
function listImportMappingPresets(processType) {
  var filterType = String(processType || '').trim().toUpperCase();
  var presets = getBuiltInImportPresets(filterType);

  var cfgRows = dbFindAll(APP_SHEET_NAMES.CONFIG, { useCache: false });
  for (var i = 0; i < cfgRows.length; i++) {
    var row = cfgRows[i];
    if (!row || typeof row.config_key !== 'string') continue;
    if (row.config_key.indexOf(IMPORT_PRESET_CONFIG_PREFIX_) !== 0) continue;
    try {
      var parsed = JSON.parse(String(row.config_value || '{}'));
      if (!parsed || parsed.deleted === true) continue;
      if (filterType && String(parsed.processType || '').toUpperCase() !== filterType) continue;
      presets.push({
        presetId: parsed.presetId || row.config_key.substring(IMPORT_PRESET_CONFIG_PREFIX_.length),
        name: parsed.name || 'Preset Kustom',
        processType: String(parsed.processType || '').toUpperCase(),
        sourceRole: String(parsed.sourceRole || 'CUSTOM').toUpperCase(),
        isBuiltIn: false,
        mappings: (parsed.mappings && typeof parsed.mappings === 'object') ? parsed.mappings : {},
        updatedAt: row.updated_at || parsed.updatedAt || '',
        updatedBy: row.updated_by || parsed.updatedBy || ''
      });
    } catch (err) {
      // Abaikan entri CONFIG korup tanpa menjatuhkan daftar preset lainnya.
    }
  }

  return presets;
}

/**
 * Menyimpan atau memperbarui preset mapping kustom pada sheet CONFIG.
 *
 * @param {Object} payload { presetId?, name, processType, sourceRole?, mappings }.
 * @param {Object} session Konteks sesi aktif.
 * @return {Object} Preset tersimpan.
 */
function saveImportMappingPreset(payload, session) {
  var p = (payload && typeof payload === 'object') ? payload : {};
  var entity = getImportTargetEntity(p.processType);
  var name = String(p.name || '').trim();
  if (!name || name.length < 3 || name.length > 100) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Nama preset mapping wajib diisi (3–100 karakter).',
      'name'
    );
  }

  var sourceRole = String(p.sourceRole || 'CUSTOM').trim().toUpperCase();
  if (IMPORT_SOURCE_ROLES.indexOf(sourceRole) === -1) {
    sourceRole = 'CUSTOM';
  }

  var rawMappings = p.mappings;
  if (!rawMappings || typeof rawMappings !== 'object' || Array.isArray(rawMappings)) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Konfigurasi mappings wajib berupa objek.', 'mappings');
  }

  // Validasi field target & larangan target duplikat dalam preset.
  var allowedFields = {};
  for (var f = 0; f < entity.fields.length; f++) {
    allowedFields[entity.fields[f].name] = true;
  }
  var cleanMappings = {};
  var usedTargets = {};
  var colKeys = Object.keys(rawMappings);
  for (var i = 0; i < colKeys.length; i++) {
    var col = String(colKeys[i] || '').trim();
    var target = String(rawMappings[colKeys[i]] || '').trim();
    if (!col || !target) continue;
    if (!allowedFields[target]) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Field target "' + target + '" tidak valid untuk ' + entity.label + '.',
        'mappings'
      );
    }
    if (usedTargets[target]) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Preset mapping memiliki duplikasi target "' + target + '" (' + usedTargets[target] + ', ' + col + ').',
        'mappings'
      );
    }
    usedTargets[target] = col;
    cleanMappings[col] = target;
  }

  if (Object.keys(cleanMappings).length === 0) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Preset mapping minimal harus memetakan satu kolom.', 'mappings');
  }

  var requestedId = String(p.presetId || '').trim();
  if (requestedId && requestedId.indexOf('BUILTIN-') === 0) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Preset bawaan sistem tidak dapat ditimpa. Simpan sebagai preset baru.', 'presetId');
  }

  var slug = name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').substring(0, 32);
  var presetId = requestedId || ('USR_' + entity.processType + '_' + slug + '_' + String(Date.now()).slice(-6));
  var configKey = IMPORT_PRESET_CONFIG_PREFIX_ + presetId;
  var actor = (session && session.username) || 'SYSTEM';
  var actorRole = (session && session.roleCode) || '';
  var ts = getWibTimestamp();

  var valueObj = {
    presetId: presetId,
    name: name,
    processType: entity.processType,
    sourceRole: sourceRole,
    mappings: cleanMappings,
    deleted: false,
    updatedAt: ts,
    updatedBy: actor
  };

  withDbScriptLock(function () {
    var existing = dbFindById(APP_SHEET_NAMES.CONFIG, configKey, { useCache: false });
    if (existing) {
      dbUpdateRow(APP_SHEET_NAMES.CONFIG, configKey, {
        config_value: JSON.stringify(valueObj),
        description: 'Preset mapping import ' + entity.processType + ': ' + name,
        updated_at: ts,
        updated_by: actor
      });
    } else {
      dbInsertRow(APP_SHEET_NAMES.CONFIG, {
        config_key: configKey,
        config_value: JSON.stringify(valueObj),
        description: 'Preset mapping import ' + entity.processType + ': ' + name,
        updated_at: ts,
        updated_by: actor
      });
    }
  });

  if (typeof writeMasterDataAudit_ === 'function') {
    writeMasterDataAudit_({
      actorUsername: actor,
      actorRole: actorRole,
      actionType: 'UPDATE',
      entityType: 'CONFIG',
      entityId: configKey,
      fieldName: 'IMPORT_MAPPING_PRESET',
      newValue: { presetId: presetId, name: name, processType: entity.processType, sourceRole: sourceRole }
    });
  }

  return {
    presetId: presetId,
    name: name,
    processType: entity.processType,
    sourceRole: sourceRole,
    isBuiltIn: false,
    mappings: cleanMappings,
    updatedAt: ts,
    updatedBy: actor
  };
}

/**
 * Menghapus lunak (soft delete) preset mapping kustom dari sheet CONFIG.
 *
 * @param {string} presetId ID preset kustom.
 * @param {Object} session Konteks sesi aktif.
 * @return {{deleted: boolean, presetId: string}}
 */
function deleteImportMappingPreset(presetId, session) {
  var cleanId = String(presetId || '').trim();
  if (!cleanId) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'presetId wajib diisi.', 'presetId');
  }
  if (cleanId.indexOf('BUILTIN-') === 0) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Preset bawaan sistem tidak dapat dihapus.', 'presetId');
  }

  var configKey = IMPORT_PRESET_CONFIG_PREFIX_ + cleanId;
  var actor = (session && session.username) || 'SYSTEM';
  var actorRole = (session && session.roleCode) || '';
  var ts = getWibTimestamp();

  withDbScriptLock(function () {
    var existing = dbFindById(APP_SHEET_NAMES.CONFIG, configKey, { useCache: false });
    if (!existing) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Preset mapping tidak ditemukan: ' + cleanId, 'presetId');
    }
    var prev = {};
    try {
      prev = JSON.parse(String(existing.config_value || '{}')) || {};
    } catch (e) {
      prev = {};
    }
    prev.deleted = true;
    prev.deletedAt = ts;
    prev.deletedBy = actor;
    dbUpdateRow(APP_SHEET_NAMES.CONFIG, configKey, {
      config_value: JSON.stringify(prev),
      updated_at: ts,
      updated_by: actor
    });
  });

  if (typeof writeMasterDataAudit_ === 'function') {
    writeMasterDataAudit_({
      actorUsername: actor,
      actorRole: actorRole,
      actionType: 'UPDATE',
      entityType: 'CONFIG',
      entityId: configKey,
      fieldName: 'DELETE_IMPORT_MAPPING_PRESET',
      newValue: { presetId: cleanId, deleted: true }
    });
  }

  return { deleted: true, presetId: cleanId };
}
