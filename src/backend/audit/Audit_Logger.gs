/**
 * @fileoverview Helper terpusat pencatatan & penyamaran (redaksi) AUDIT_LOG bersifat append-only
 * serta pembentuk diff manusiawi ("Nilai Lama → Nilai Baru") untuk Dashboard Mukesra BRIN.
 *
 * Fase 10 — Notification & Audit · Modul 10.2 (Audit Log & Riwayat Perubahan)
 * Prinsip arsitektur & keamanan:
 * - Zero akses langsung ke layanan global Google (seluruh I/O melalui DB_Repository.gs & DB_Lock.gs).
 * - Seluruh entri AUDIT_LOG bersifat append-only (tanpa operasi update/delete).
 * - Data sensitif (password, salt, token, secret, base64, kredensial, URL Drive mentah, file ID)
 *   selalu disamarkan sebelum disimpan atau dikirim ke frontend.
 */

/** @const {RegExp} */
var AUDIT_SENSITIVE_KEY_PATTERN_ = /(password|salt|secret|token|cookie|authorization|api[_-]?key|base64|drive_file_id|credential|private[_-]?key)/i;

/** @const {RegExp} */
var AUDIT_DRIVE_URL_PATTERN_ = /https?:\/\/(?:drive|docs)\.google\.com\/[^\s"'<>]+/gi;

/** @const {Object<string, string>} */
var AUDIT_FIELD_LABELS_ID_ = Object.freeze({
  derived_status: 'Status Verifikasi',
  record_status: 'Status Kunci',
  period_status: 'Status Periode',
  is_checked: 'Centang Selesai',
  needs_revision: 'Perlu Perbaikan',
  fulfillment_method: 'Metode Pemenuhan',
  verification_notes: 'Catatan Verifikasi',
  active_document_id: 'ID Dokumen Aktif',
  document_id: 'ID Dokumen',
  document_url: 'Tautan Dokumen',
  original_filename: 'Nama File',
  doc_version: 'Versi Dokumen',
  folder_path: 'Lokasi Folder Privat',
  team_code: 'Tim Verifikator',
  process_type: 'Jenis Layanan',
  period_id: 'Periode',
  record_id: 'ID Record',
  finalized_at: 'Waktu Finalisasi',
  finalized_by: 'Difinalisasi Oleh',
  reopen_reason: 'Alasan Buka Kunci',
  requested_reason: 'Alasan Permintaan',
  scopeType: 'Cakupan Periode',
  scope_type: 'Cakupan Periode',
  year: 'Tahun',
  startMonth: 'Bulan Awal',
  endMonth: 'Bulan Akhir',
  label: 'Label Periode',
  notes: 'Catatan',
  snapshot_id: 'ID Snapshot',
  total_records: 'Total Baris',
  deleted: 'Dihapus (Konfigurasi)',
  forceDelete: 'Hapus Paksa (Super Admin)',
  deactivatedPeriodIds: 'Periode Dinonaktifkan',
  importId: 'ID Batch Import',
  status: 'Status',
  inserted: 'Baris Ditambah',
  updated: 'Baris Diperbarui',
  skipped: 'Baris Dilewati',
  format: 'Format Export',
  exportScope: 'Cakupan Export',
  periodLabel: 'Label Periode',
  filters: 'Filter Aktif',
  rowCount: 'Jumlah Baris',
  columnScope: 'Cakupan Kolom',
  nama: 'Nama Pegawai',
  unit_kerja: 'Unit Kerja',
  lksdm: 'LKSDM',
  is_active: 'Status Aktif',
  role_code: 'Kode Role'
});

/** @const {Object<string, string>} */
var AUDIT_ACTION_LABELS_ID_ = Object.freeze({
  LOGIN: 'Login Berhasil',
  LOGIN_FAILED: 'Login Gagal',
  LOGOUT: 'Logout',
  CREATE: 'Tambah Data',
  UPDATE: 'Perbarui Data',
  VERIFY_UPDATE: 'Simpan Verifikasi',
  REQUEST_REVISION: 'Minta Perbaikan',
  RESUBMIT_VERIFICATION: 'Ajukan Ulang Verifikasi',
  UPLOAD_DOCUMENT: 'Unggah Dokumen',
  REGISTER_DOCUMENT_LINK: 'Tautkan Dokumen',
  REPLACE_DOCUMENT: 'Ganti Dokumen',
  FINALIZE_RECORD: 'Kunci Data (Final)',
  REOPEN_RECORD: 'Buka Kunci Data',
  REQUEST_REOPEN_RECORD: 'Minta Buka Kunci Data',
  IMPORT: 'Commit Import',
  EXPORT: 'Ekspor Laporan',
  EXPORT_AUDIT_LOG: 'Ekspor Audit Log (CSV)',
  CREATE_PERIOD: 'Buat Periode',
  ACTIVATE_PERIOD: 'Aktifkan Periode',
  ACTIVATE_WORK_PERIOD: 'Aktifkan Periode Kerja',
  UPDATE_PERIOD: 'Edit Rentang Periode',
  DELETE_PERIOD: 'Hapus Konfigurasi Periode',
  CLOSE_PERIOD: 'Tutup & Snapshot Periode',
  ARCHIVE_PERIOD: 'Arsipkan Periode',
  REOPEN: 'Buka Kembali Periode',
  REOPEN_PERIOD: 'Buka Kembali Periode',
  CARRY_FORWARD: 'Carry Forward Periode'
});

/** @const {Object<string, Array<string>>} */
var AUDIT_ACTION_CATEGORIES_ = Object.freeze({
  AUTH: ['LOGIN', 'LOGIN_FAILED', 'LOGOUT'],
  VERIFICATION: ['VERIFY_UPDATE', 'REQUEST_REVISION', 'RESUBMIT_VERIFICATION'],
  DOCUMENT: ['UPLOAD_DOCUMENT', 'REGISTER_DOCUMENT_LINK', 'REPLACE_DOCUMENT'],
  LOCK_REOPEN: ['FINALIZE_RECORD', 'REOPEN_RECORD', 'REQUEST_REOPEN_RECORD'],
  PERIOD: ['CREATE_PERIOD', 'ACTIVATE_PERIOD', 'ACTIVATE_WORK_PERIOD', 'UPDATE_PERIOD', 'DELETE_PERIOD', 'CLOSE_PERIOD', 'ARCHIVE_PERIOD', 'REOPEN', 'REOPEN_PERIOD', 'CARRY_FORWARD'],
  IMPORT: ['IMPORT'],
  EXPORT: ['EXPORT', 'EXPORT_AUDIT_LOG'],
  MASTER_DATA: ['CREATE', 'UPDATE']
});

/** @const {Object<string, string>} */
var AUDIT_CATEGORY_LABELS_ID_ = Object.freeze({
  AUTH: 'Autentikasi & Keamanan',
  VERIFICATION: 'Verifikasi',
  DOCUMENT: 'Dokumen Privat',
  LOCK_REOPEN: 'Kunci / Buka Kunci',
  PERIOD: 'Periode Rekonsiliasi',
  IMPORT: 'Import & Rekonsiliasi',
  EXPORT: 'Ekspor Data',
  MASTER_DATA: 'Master Data'
});

/**
 * Mengembalikan kategori aksi untuk satu action_type.
 * @param {string} actionType
 * @return {string}
 */
function getAuditActionCategory_(actionType) {
  var act = String(actionType || '').trim().toUpperCase();
  var cats = Object.keys(AUDIT_ACTION_CATEGORIES_);
  for (var i = 0; i < cats.length; i++) {
    if (AUDIT_ACTION_CATEGORIES_[cats[i]].indexOf(act) !== -1) {
      return cats[i];
    }
  }
  if (act.indexOf('PERIOD') !== -1) return 'PERIOD';
  if (act.indexOf('EXPORT') !== -1) return 'EXPORT';
  if (act.indexOf('IMPORT') !== -1) return 'IMPORT';
  if (act.indexOf('DOC') !== -1) return 'DOCUMENT';
  return 'MASTER_DATA';
}

/**
 * Mengembalikan label bahasa Indonesia untuk action_type.
 * @param {string} actionType
 * @return {string}
 */
function getAuditActionLabel_(actionType) {
  var act = String(actionType || '').trim().toUpperCase();
  return AUDIT_ACTION_LABELS_ID_[act] || act || '-';
}

/**
 * Menyamarkan teks sensitif seperti URL Google Drive mentah atau pola token/password.
 * @param {string} text
 * @return {string}
 */
function redactSensitiveAuditString_(text) {
  var out = String(text === undefined || text === null ? '' : text);
  if (!out) return '';
  out = out.replace(AUDIT_DRIVE_URL_PATTERN_, '[Tautan Drive Privat Tersamarkan]');
  out = out.replace(/(password|passwd|sessionToken|session_token|api[_-]?key|secret|token|authorization)\s*[:=]\s*[^\s,;"'\}]+/gi, '$1=[TERSAMARKAN]');
  out = out.replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer [TERSAMARKAN]');
  return out;
}

/**
 * Menyamarkan nilai sensitif secara rekursif (objek, array, string JSON, atau skalar).
 *
 * @param {*} value Nilai mentah.
 * @param {string=} keyHint Nama kunci kolom/field.
 * @param {number=} depth Kedalaman rekursi saat ini.
 * @return {*} Nilai aman untuk ditampilkan/disimpan di audit log.
 */
function redactSensitiveAuditValue_(value, keyHint, depth) {
  var d = depth || 0;
  if (keyHint && AUDIT_SENSITIVE_KEY_PATTERN_.test(String(keyHint))) {
    return value === '' || value === null || value === undefined ? '' : '[TERSAMARKAN]';
  }
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean' || typeof value === 'number') return value;
  if (d > 5) return '[Objek Kompleks]';

  if (typeof value === 'string') {
    var trimmed = value.trim();
    if ((trimmed.charAt(0) === '{' && trimmed.charAt(trimmed.length - 1) === '}')
      || (trimmed.charAt(0) === '[' && trimmed.charAt(trimmed.length - 1) === ']')) {
      try {
        var parsed = JSON.parse(trimmed);
        return redactSensitiveAuditValue_(parsed, '', d + 1);
      } catch (e) {
        return redactSensitiveAuditString_(value);
      }
    }
    return redactSensitiveAuditString_(value);
  }

  if (Array.isArray(value)) {
    var arrOut = [];
    for (var i = 0; i < value.length && i < 50; i++) {
      arrOut.push(redactSensitiveAuditValue_(value[i], '', d + 1));
    }
    return arrOut;
  }

  if (typeof value === 'object') {
    var objOut = {};
    var keys = Object.keys(value);
    for (var k = 0; k < keys.length; k++) {
      var key = keys[k];
      if (AUDIT_SENSITIVE_KEY_PATTERN_.test(key)) {
        objOut[key] = value[key] ? '[TERSAMARKAN]' : '';
      } else {
        objOut[key] = redactSensitiveAuditValue_(value[key], key, d + 1);
      }
    }
    return objOut;
  }

  return redactSensitiveAuditString_(String(value));
}

/**
 * Memformat nilai aman menjadi teks ringkas yang mudah dibaca manusia.
 * @param {*} value
 * @return {string}
 */
function formatAuditDisplayValue_(value) {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Ya' : 'Tidak';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') {
    var upper = value.trim().toUpperCase();
    if (typeof APP_VERIFICATION_STATUS_LABELS !== 'undefined' && APP_VERIFICATION_STATUS_LABELS && APP_VERIFICATION_STATUS_LABELS[upper]) {
      return APP_VERIFICATION_STATUS_LABELS[upper];
    }
    var statusMap = {
      AKTIF: 'Aktif',
      SIAP_FINAL: 'Siap Final',
      FINAL: 'Final / Terkunci',
      REOPENED: 'Dibuka Kembali',
      DITUTUP: 'Terkunci / Ditutup',
      ARSIP: 'Arsip',
      DIBUKA_KEMBALI: 'Dibuka Kembali',
      DRAFT: 'Draft',
      VOID: 'Void'
    };
    if (Object.prototype.hasOwnProperty.call(statusMap, upper)) {
      return statusMap[upper];
    }
    return redactSensitiveAuditString_(value);
  }
  if (Array.isArray(value)) {
    return value.length === 0 ? '—' : value.map(function (v) { return formatAuditDisplayValue_(v); }).join(', ');
  }
  if (typeof value === 'object') {
    var parts = [];
    var keys = Object.keys(value);
    for (var i = 0; i < keys.length && i < 6; i++) {
      var k = keys[i];
      var v = value[k];
      if (v === '' || v === null || v === undefined) continue;
      parts.push((AUDIT_FIELD_LABELS_ID_[k] || k) + ': ' + formatAuditDisplayValue_(v));
    }
    return parts.length ? parts.join(' · ') : '—';
  }
  return String(value);
}

/**
 * Mengurai raw old_value / new_value menjadi daftar item diff "Nilai Lama → Nilai Baru".
 *
 * @param {*} rawOld Nilai old_value dari AUDIT_LOG.
 * @param {*} rawNew Nilai new_value dari AUDIT_LOG.
 * @param {string=} fieldName Nama kolom opsional.
 * @return {Array<{field: string, label: string, oldDisplay: string, newDisplay: string, changed: boolean}>}
 */
function buildAuditDiffItems_(rawOld, rawNew, fieldName) {
  var oldSan = redactSensitiveAuditValue_(rawOld, fieldName);
  var newSan = redactSensitiveAuditValue_(rawNew, fieldName);
  var oldIsObj = oldSan && typeof oldSan === 'object' && !Array.isArray(oldSan);
  var newIsObj = newSan && typeof newSan === 'object' && !Array.isArray(newSan);

  var items = [];
  if (oldIsObj || newIsObj) {
    var oldObj = oldIsObj ? oldSan : {};
    var newObj = newIsObj ? newSan : {};
    var keySet = {};
    Object.keys(oldObj).forEach(function (k) { keySet[k] = true; });
    Object.keys(newObj).forEach(function (k) { keySet[k] = true; });
    var allKeys = Object.keys(keySet);
    for (var i = 0; i < allKeys.length; i++) {
      var key = allKeys[i];
      // Lewati field konteks statis jika tidak berubah agar diff fokus pada perubahan nyata.
      var oVal = Object.prototype.hasOwnProperty.call(oldObj, key) ? oldObj[key] : '';
      var nVal = Object.prototype.hasOwnProperty.call(newObj, key) ? newObj[key] : '';
      var oDisp = formatAuditDisplayValue_(oVal);
      var nDisp = formatAuditDisplayValue_(nVal);
      var changed = oDisp !== nDisp;
      items.push({
        field: key,
        label: AUDIT_FIELD_LABELS_ID_[key] || key,
        oldDisplay: oDisp,
        newDisplay: nDisp,
        changed: changed
      });
    }
    // Urutkan agar kolom yang berubah tampil di paling atas.
    items.sort(function (a, b) {
      if (a.changed !== b.changed) return a.changed ? -1 : 1;
      return String(a.label).localeCompare(String(b.label));
    });
    return items;
  }

  var oldText = formatAuditDisplayValue_(oldSan);
  var newText = formatAuditDisplayValue_(newSan);
  if (oldText !== '—' || newText !== '—') {
    var fKey = String(fieldName || 'value');
    items.push({
      field: fKey,
      label: AUDIT_FIELD_LABELS_ID_[fKey] || fKey,
      oldDisplay: oldText,
      newDisplay: newText,
      changed: oldText !== newText
    });
  }
  return items;
}

/**
 * Membangun ringkasan 1 baris perubahan untuk tabel Audit Log.
 * @param {Array<Object>} diffItems
 * @param {string=} reason
 * @return {string}
 */
function buildAuditSummaryLine_(diffItems, reason) {
  var list = Array.isArray(diffItems) ? diffItems : [];
  var changedItems = list.filter(function (d) { return d && d.changed; });
  var target = changedItems.length > 0 ? changedItems : list;
  if (target.length > 0) {
    var parts = [];
    for (var i = 0; i < target.length && i < 2; i++) {
      var item = target[i];
      if (item.oldDisplay !== '—' && item.newDisplay !== '—') {
        parts.push(item.label + ': ' + item.oldDisplay + ' → ' + item.newDisplay);
      } else if (item.newDisplay !== '—') {
        parts.push(item.label + ': ' + item.newDisplay);
      } else {
        parts.push(item.label + ': ' + item.oldDisplay + ' → —');
      }
    }
    if (target.length > 2) {
      parts.push('+' + (target.length - 2) + ' lainnya');
    }
    return redactSensitiveAuditString_(parts.join(' | ')).substring(0, 220);
  }
  return reason ? redactSensitiveAuditString_(reason).substring(0, 220) : '—';
}

/**
 * Menulis satu baris baru ke AUDIT_LOG secara append-only dan ter-sanitasi.
 * @param {Object} entry
 * @return {?Object}
 */
function writeSystemAuditLog_(entry) {
  try {
    var e = (entry && typeof entry === 'object') ? entry : {};
    var safeOld = e.oldValue !== undefined && e.oldValue !== null && e.oldValue !== ''
      ? redactSensitiveAuditValue_(e.oldValue, e.fieldName)
      : '';
    var safeNew = e.newValue !== undefined && e.newValue !== null && e.newValue !== ''
      ? redactSensitiveAuditValue_(e.newValue, e.fieldName)
      : '';
    var row = {
      timestamp: e.timestamp || ((typeof getWibTimestamp === 'function') ? getWibTimestamp() : new Date().toISOString()),
      actor_username: String(e.actorUsername || 'SYSTEM'),
      actor_role: String(e.actorRole || ''),
      action_type: String(e.actionType || 'UPDATE').toUpperCase(),
      entity_type: String(e.entityType || 'SYSTEM').toUpperCase(),
      entity_id: String(e.entityId || ''),
      nip: String(e.nip || ''),
      process_type: String(e.processType || ''),
      period_id: String(e.periodId || ''),
      field_name: String(e.fieldName || ''),
      old_value: typeof safeOld === 'object' ? JSON.stringify(safeOld) : String(safeOld),
      new_value: typeof safeNew === 'object' ? JSON.stringify(safeNew) : String(safeNew),
      reason: redactSensitiveAuditString_(e.reason || '').substring(0, 500),
      request_id: String(e.requestId || '')
    };
    return dbInsertRowLocked(APP_SHEET_NAMES.AUDIT_LOG, row, { entityType: DB_ENTITY_TYPES.AUDIT_LOG });
  } catch (err) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('[AUDIT_LOGGER] Gagal mencatat AUDIT_LOG:', (err && err.message) ? err.message : String(err));
    }
    return null;
  }
}
