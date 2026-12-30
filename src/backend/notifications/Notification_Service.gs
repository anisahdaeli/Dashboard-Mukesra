/**
 * @fileoverview Layanan Notifikasi Internal in-app (OPEN-08) dengan anti-duplikasi retry,
 * filter status & kategori kejadian, badge unread, deep-link, serta isolasi RBAC lintas tim.
 *
 * Fase 10 — Notification & Audit · Modul 10.1 (Notifikasi Internal)
 * Prinsip arsitektur & keamanan:
 * - Zero akses langsung ke layanan global Google (seluruh I/O melalui DB_Repository.gs & DB_Lock.gs).
 * - Mode belum login (publik) tidak pernah dapat mengakses endpoint atau data notifikasi.
 * - Verifikator 6 tim tidak pernah menerima catatan internal milik 5 tim lainnya.
 * - Anti-duplikasi berbasis jendela waktu agar retry aksi identik tidak menggandakan notifikasi.
 */

/** @const {Object<string, string>} */
var NOTIFICATION_EVENT_TYPES_ = Object.freeze({
  REVISION_REQUESTED: 'REVISION_REQUESTED',
  VERIFICATION_UPDATED: 'VERIFICATION_UPDATED',
  DOCUMENT_UPLOADED: 'DOCUMENT_UPLOADED',
  RECORD_LOCKED: 'RECORD_LOCKED',
  RECORD_REOPENED: 'RECORD_REOPENED',
  PERIOD_CHANGED: 'PERIOD_CHANGED',
  IMPORT_COMPLETED: 'IMPORT_COMPLETED',
  IMPORT_ERROR: 'IMPORT_ERROR',
  SECURITY_ALERT: 'SECURITY_ALERT',
  SYSTEM_REMINDER: 'SYSTEM_REMINDER',
  VERIFICATION: 'VERIFICATION'
});

/** @const {Object<string, string>} */
var NOTIFICATION_EVENT_LABELS_ = Object.freeze({
  REVISION_REQUESTED: 'Permintaan Revisi',
  VERIFICATION_UPDATED: 'Pembaruan Verifikasi',
  DOCUMENT_UPLOADED: 'Dokumen Diunggah',
  RECORD_LOCKED: 'Data Dikunci (Final)',
  RECORD_REOPENED: 'Buka Kunci Data',
  PERIOD_CHANGED: 'Perubahan Periode',
  IMPORT_COMPLETED: 'Import Selesai',
  IMPORT_ERROR: 'Peringatan Import',
  SECURITY_ALERT: 'Peringatan Keamanan',
  SYSTEM_REMINDER: 'Pengingat Sistem',
  VERIFICATION: 'Verifikasi'
});

/** @const {Object<string, string>} */
var NOTIFICATION_TEAM_TO_ROLE_ = Object.freeze({
  BMNP: 'VERIFIKATOR_BMNP',
  INSPEKTORAT: 'VERIFIKATOR_INSPEKTORAT',
  BPK: 'VERIFIKATOR_BPK',
  PUSDATIN: 'VERIFIKATOR_PUSDATIN',
  BKPUK: 'VERIFIKATOR_BKPUK',
  BAGIAN_GAJI: 'VERIFIKATOR_GAJI'
});

/** @const {Array<string>} */
var NOTIFICATION_KNOWN_TEAM_CODES_ = Object.freeze([
  'BMNP',
  'INSPEKTORAT',
  'BPK',
  'PUSDATIN',
  'BKPUK',
  'BAGIAN_GAJI'
]);

/** @const {number} */
var NOTIFICATION_DEFAULT_DEDUP_MINUTES_ = 10;

/**
 * Mendaftarkan seluruh route API Notifikasi Internal ke App_Router.gs.
 */
function registerNotificationRoutes() {
  registerApiRoute('getNotifications', {
    requiresAuth: true,
    resource: 'NOTIFICATIONS',
    permissionAction: 'VIEW',
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Mengambil daftar notifikasi internal terfilter RBAC beserta unread count.',
    handler: handleGetNotifications_
  });

  registerApiRoute('getNotificationUnreadCount', {
    requiresAuth: true,
    resource: 'NOTIFICATIONS',
    permissionAction: 'VIEW',
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Mengambil jumlah notifikasi belum dibaca untuk badge Navbar.',
    handler: handleGetNotificationUnreadCount_
  });

  registerApiRoute('markNotificationRead', {
    requiresAuth: true,
    resource: 'NOTIFICATIONS',
    permissionAction: 'UPDATE',
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Menandai satu notifikasi milik pengguna/role sebagai sudah dibaca.',
    handler: handleMarkNotificationRead_
  });

  registerApiRoute('markAllNotificationsRead', {
    requiresAuth: true,
    resource: 'NOTIFICATIONS',
    permissionAction: 'UPDATE',
    skipPeriodCheck: true,
    skipRecordLockCheck: true,
    override: true,
    description: 'Menandai seluruh notifikasi belum dibaca yang terlihat oleh pengguna sebagai dibaca.',
    handler: handleMarkAllNotificationsRead_
  });
}

/**
 * Mengembalikan timestamp ISO saat ini dalam ms dengan dukungan format WIB.
 * @param {*} rawTs
 * @return {number}
 */
function parseNotificationTimestampMs_(rawTs) {
  if (!rawTs) return 0;
  if (rawTs instanceof Date) return rawTs.getTime();
  var str = String(rawTs).trim();
  if (!str) return 0;
  var parsed = Date.parse(str);
  if (isFinite(parsed)) return parsed;
  // Format alternatif YYYY-MM-DD HH:mm:ss WIB
  var norm = str.replace(/\s*WIB$/i, '+07:00').replace(' ', 'T');
  var p2 = Date.parse(norm);
  return isFinite(p2) ? p2 : 0;
}

/**
 * Menormalkan kode event notifikasi.
 * @param {*} eventType
 * @return {string}
 */
function normalizeNotificationEventType_(eventType) {
  var key = String(eventType || 'VERIFICATION_UPDATED').trim().toUpperCase();
  if (Object.prototype.hasOwnProperty.call(NOTIFICATION_EVENT_TYPES_, key)) {
    return NOTIFICATION_EVENT_TYPES_[key];
  }
  return NOTIFICATION_EVENT_TYPES_.VERIFICATION_UPDATED;
}

/**
 * Membersihkan teks pesan notifikasi dari URL Drive mentah atau token sensitif.
 * @param {*} rawText
 * @param {number=} maxLen
 * @return {string}
 */
function sanitizeNotificationText_(rawText, maxLen) {
  var txt = String(rawText === undefined || rawText === null ? '' : rawText);
  txt = txt.replace(/https?:\/\/(?:drive|docs)\.google\.com\/[^\s)\]]+/gi, '[Tautan Drive Privat]');
  txt = txt.replace(/(sessionToken|password|api[_-]?key|secret)\s*[:=]\s*[^\s,;]+/gi, '$1=[TERSAMARKAN]');
  txt = txt.replace(/\u0000/g, '').trim();
  var limit = (typeof maxLen === 'number' && maxLen > 0) ? maxLen : 500;
  return txt.length > limit ? txt.substring(0, limit) : txt;
}

/**
 * Mengambil role verifikator untuk kode tim tertentu.
 * @param {string} teamCode
 * @return {string}
 */
function getVerifierRoleForTeam_(teamCode) {
  var tc = String(teamCode || '').trim().toUpperCase();
  return Object.prototype.hasOwnProperty.call(NOTIFICATION_TEAM_TO_ROLE_, tc)
    ? NOTIFICATION_TEAM_TO_ROLE_[tc]
    : '';
}

/**
 * Menemukan kode tim yang disebut pada prefix pesan/judul notifikasi (mis. "[INSPEKTORAT]").
 * @param {Object} row
 * @return {string}
 */
function detectNotificationTeamTag_(row) {
  var title = String((row && row.title) || '').toUpperCase();
  var msg = String((row && row.message) || '').toUpperCase();
  var combined = title + ' ' + msg;
  var m = combined.match(/\[(BMNP|INSPEKTORAT|BPK|PUSDATIN|BKPUK|BAGIAN_GAJI)\]/);
  return m ? m[1] : '';
}

/**
 * Membuat satu notifikasi internal secara aman (best-effort) dengan proteksi anti-duplikasi.
 *
 * @param {Object} spec Spesifikasi notifikasi.
 * @return {{created: boolean, deduplicated: boolean, notification: ?Object}}
 */
function createSystemNotification_(spec) {
  try {
    var s = (spec && typeof spec === 'object') ? spec : {};
    var recipientUsername = String(s.recipientUsername || '').trim();
    var recipientRole = String(s.recipientRole || '').trim().toUpperCase();
    if (!recipientUsername && !recipientRole) {
      return { created: false, deduplicated: false, notification: null };
    }

    var eventType = normalizeNotificationEventType_(s.eventType);
    var teamCode = String(s.teamCode || '').trim().toUpperCase();
    var rawTitle = sanitizeNotificationText_(s.title || 'Notifikasi Sistem', 120);
    var rawMsg = String(s.message || '');
    if (teamCode && NOTIFICATION_KNOWN_TEAM_CODES_.indexOf(teamCode) !== -1 && rawMsg.toUpperCase().indexOf('[' + teamCode + ']') === -1) {
      rawMsg = '[' + teamCode + '] ' + rawMsg;
    }
    var safeMessage = sanitizeNotificationText_(rawMsg, 500);
    var entityType = String(s.entityType || 'SYSTEM').trim().toUpperCase().substring(0, 60);
    var entityId = String(s.entityId || '').trim().substring(0, 80);
    var periodId = String(s.periodId || '').trim().toUpperCase().substring(0, 40);
    var dedupMinutes = (typeof s.dedupWindowMinutes === 'number' && s.dedupWindowMinutes >= 0)
      ? s.dedupWindowMinutes
      : NOTIFICATION_DEFAULT_DEDUP_MINUTES_;

    // Cek anti-duplikasi dalam jendela waktu (retry guard).
    var tsNow = (typeof getWibTimestamp === 'function') ? getWibTimestamp() : new Date().toISOString();
    if (dedupMinutes > 0) {
      var nowMs = parseNotificationTimestampMs_(tsNow) || Date.now();
      var windowMs = dedupMinutes * 60 * 1000;
      var existingRows = dbFindAll(APP_SHEET_NAMES.NOTIFICATIONS, { useCache: false });
      for (var i = existingRows.length - 1; i >= 0; i--) {
        var row = existingRows[i];
        if (!row) continue;
        var rowMs = parseNotificationTimestampMs_(row.created_at);
        if (rowMs > 0 && Math.abs(nowMs - rowMs) > windowMs) {
          continue;
        }
        if (String(row.recipient_username || '').trim() === recipientUsername
          && String(row.recipient_role || '').trim().toUpperCase() === recipientRole
          && String(row.event_type || '').trim().toUpperCase() === eventType
          && String(row.entity_id || '').trim() === entityId
          && String(row.period_id || '').trim().toUpperCase() === periodId
          && String(row.title || '').trim() === rawTitle) {
          return { created: false, deduplicated: true, notification: row };
        }
      }
    }

    var ts = (typeof getWibTimestamp === 'function') ? getWibTimestamp() : new Date().toISOString();
    var payload = {
      recipient_username: recipientUsername,
      recipient_role: recipientRole,
      event_type: eventType,
      title: rawTitle,
      message: safeMessage,
      entity_type: entityType,
      entity_id: entityId,
      period_id: periodId,
      is_read: false,
      read_at: '',
      created_at: ts
    };

    var saved;
    if (typeof dbInsertRowLocked === 'function') {
      saved = dbInsertRowLocked(APP_SHEET_NAMES.NOTIFICATIONS, payload, {
        entityType: DB_ENTITY_TYPES.NOTIFICATION
      });
    } else {
      payload.notification_id = (typeof generateDbEntityId === 'function')
        ? generateDbEntityId('NOTIFICATION', { date: new Date() })
        : ('NTF-' + Date.now() + '-' + Math.floor(Math.random() * 1000));
      saved = dbInsertRow(APP_SHEET_NAMES.NOTIFICATIONS, payload);
    }
    var rec = (saved && saved.record) ? saved.record : saved;
    return { created: true, deduplicated: false, notification: rec };
  } catch (err) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('[NOTIF_SERVICE] Gagal membuat notifikasi:', (err && err.message) ? err.message : String(err));
    }
    return { created: false, deduplicated: false, notification: null };
  }
}

/**
 * Mengirim notifikasi identik ke daftar role unik (best-effort, anti-duplikasi per role).
 *
 * @param {Array<string>} roles Daftar kode role penerima.
 * @param {Object} spec Spesifikasi notifikasi dasar.
 * @return {{createdCount: number, deduplicatedCount: number}}
 */
function dispatchRoleNotifications_(roles, spec) {
  var list = Array.isArray(roles) ? roles : [];
  var seen = {};
  var createdCount = 0;
  var deduplicatedCount = 0;
  for (var i = 0; i < list.length; i++) {
    var r = String(list[i] || '').trim().toUpperCase();
    if (!r || seen[r]) continue;
    seen[r] = true;
    var res = createSystemNotification_(Object.assign({}, spec, {
      recipientUsername: '',
      recipientRole: r
    }));
    if (res && res.created) createdCount += 1;
    else if (res && res.deduplicated) deduplicatedCount += 1;
  }
  return { createdCount: createdCount, deduplicatedCount: deduplicatedCount };
}

/**
 * Memeriksa apakah sebuah baris NOTIFICATIONS berhak dilihat oleh sesi pengguna aktif.
 * Menegakkan isolasi ketat lintas 6 tim verifikator.
 *
 * @param {Object} row Baris NOTIFICATIONS.
 * @param {Object} session Sesi terautentikasi.
 * @return {boolean}
 */
function isNotificationVisibleToSession_(row, session) {
  if (!row || !session || !session.username || !session.roleCode) {
    return false;
  }
  var userName = String(session.username).trim().toLowerCase();
  var roleCode = String(session.roleCode).trim().toUpperCase();
  var actorTeam = String(session.teamCode || (typeof getTeamCodeForRole === 'function' ? getTeamCodeForRole(roleCode) : '') || '').trim().toUpperCase();
  var isVerifier = (typeof isVerifierRole === 'function') ? isVerifierRole(roleCode) : (roleCode.indexOf('VERIFIKATOR_') === 0);

  var rowUser = String(row.recipient_username || '').trim().toLowerCase();
  var rowRole = String(row.recipient_role || '').trim().toUpperCase();

  var isTargetMatch = false;
  if (rowUser) {
    isTargetMatch = (rowUser === userName);
  } else {
    isTargetMatch = (rowRole === roleCode || rowRole === 'ALL_AUTHENTICATED' || rowRole === 'ALL');
  }

  if (!isTargetMatch) {
    return false;
  }

  // Isolasi ketat lintas 6 tim verifikator: jangan pernah menerima catatan/event tim lain.
  if (isVerifier) {
    var evType = String(row.event_type || '').trim().toUpperCase();
    if (rowRole.indexOf('VERIFIKATOR_') === 0 && rowRole !== roleCode) {
      return false;
    }
    if (evType === NOTIFICATION_EVENT_TYPES_.SECURITY_ALERT || evType === NOTIFICATION_EVENT_TYPES_.IMPORT_ERROR) {
      if (rowUser !== userName && rowRole !== roleCode) {
        return false;
      }
    }
    var taggedTeam = detectNotificationTeamTag_(row);
    if (taggedTeam && actorTeam && taggedTeam !== actorTeam) {
      return false;
    }
  }

  return true;
}

/**
 * Membangun informasi deep-link navigasi dari metadata notifikasi.
 * @param {Object} row
 * @return {Object}
 */
function buildNotificationDeepLink_(row) {
  var entityType = String((row && row.entity_type) || '').trim().toUpperCase();
  var entityId = String((row && row.entity_id) || '').trim();
  var periodId = String((row && row.period_id) || '').trim().toUpperCase();
  var eventType = String((row && row.event_type) || '').trim().toUpperCase();

  if (eventType === NOTIFICATION_EVENT_TYPES_.PERIOD_CHANGED || entityType === 'PERIODS') {
    return {
      page: 'periods',
      periodId: periodId || entityId,
      recordId: '',
      processType: '',
      label: 'Buka Periode Rekonsiliasi'
    };
  }
  if (eventType === NOTIFICATION_EVENT_TYPES_.IMPORT_COMPLETED
    || eventType === NOTIFICATION_EVENT_TYPES_.IMPORT_ERROR
    || entityType === 'IMPORT_LOG') {
    return {
      page: 'import',
      tab: 'history',
      periodId: periodId,
      recordId: entityId,
      processType: '',
      label: 'Buka Riwayat Import'
    };
  }
  if (eventType === NOTIFICATION_EVENT_TYPES_.SECURITY_ALERT || entityType === 'USERS') {
    return {
      page: 'settings-audit',
      periodId: '',
      recordId: entityId,
      processType: '',
      label: 'Tinjau Audit Log'
    };
  }
  if (eventType === NOTIFICATION_EVENT_TYPES_.SYSTEM_REMINDER) {
    return {
      page: 'dashboard',
      periodId: periodId,
      recordId: '',
      processType: 'ALL',
      drillDown: { kind: 'derived_status', derivedStatus: 'PERLU_PERBAIKAN', label: 'Perlu Perbaikan' },
      label: 'Lihat Antrean di Dashboard'
    };
  }

  var proc = '';
  if (entityType === 'PENSIUN' || entityType === 'MASTER_PENSIUN' || /^PSN-/.test(entityId)) proc = 'PENSIUN';
  else if (entityType === 'MUTASI' || entityType === 'MASTER_MUTASI' || /^MUT-/.test(entityId)) proc = 'MUTASI';
  else if (entityType === 'KP' || entityType === 'MASTER_KP' || /^KP-/.test(entityId)) proc = 'KP';

  if (proc) {
    return {
      page: 'dashboard',
      processType: proc,
      recordId: entityId,
      periodId: periodId,
      teamCode: detectNotificationTeamTag_(row),
      label: 'Buka Data ' + (proc === 'KP' ? 'KP' : (proc === 'MUTASI' ? 'Mutasi' : 'Pensiun'))
    };
  }

  return {
    page: 'dashboard',
    processType: '',
    recordId: entityId,
    periodId: periodId,
    label: 'Buka Dashboard'
  };
}

/**
 * Memformat satu baris NOTIFICATIONS ke DTO frontend aman.
 * @param {Object} row
 * @return {Object}
 */
function formatNotificationDto_(row) {
  var evType = normalizeNotificationEventType_(row.event_type);
  if (String(row.event_type || '').toUpperCase() === 'VERIFICATION') {
    evType = 'VERIFICATION';
  }
  return {
    notificationId: String(row.notification_id || ''),
    recipientUsername: String(row.recipient_username || ''),
    recipientRole: String(row.recipient_role || ''),
    eventType: evType,
    eventCategoryLabel: NOTIFICATION_EVENT_LABELS_[evType] || evType,
    title: sanitizeNotificationText_(row.title || '', 120),
    message: sanitizeNotificationText_(row.message || '', 500),
    entityType: String(row.entity_type || ''),
    entityId: String(row.entity_id || ''),
    periodId: String(row.period_id || ''),
    teamCode: detectNotificationTeamTag_(row),
    isRead: row.is_read === true,
    readAt: row.read_at ? String(row.read_at) : '',
    createdAt: row.created_at ? String(row.created_at) : '',
    deepLink: buildNotificationDeepLink_(row)
  };
}

/**
 * Mengambil seluruh baris NOTIFICATIONS yang terlihat oleh session, terurut terbaru.
 * @param {Object} session
 * @return {{allVisible: Array<Object>, unreadCount: number}}
 */
function listVisibleNotificationsForSession_(session) {
  var rows = dbFindAll(APP_SHEET_NAMES.NOTIFICATIONS, { useCache: false });
  var visible = [];
  var unread = 0;
  for (var i = 0; i < rows.length; i++) {
    var row = rows[i];
    if (!isNotificationVisibleToSession_(row, session)) continue;
    visible.push(row);
    if (row.is_read !== true) unread += 1;
  }
  visible.sort(function (a, b) {
    var diff = parseNotificationTimestampMs_(b.created_at) - parseNotificationTimestampMs_(a.created_at);
    if (diff !== 0) return diff;
    return String(b.notification_id || '').localeCompare(String(a.notification_id || ''));
  });
  return { allVisible: visible, unreadCount: unread };
}

/**
 * Handler: getNotifications
 */
function handleGetNotifications_(context) {
  var p = (context && context.payload) || {};
  var session = context.session;
  var vis = listVisibleNotificationsForSession_(session);

  var statusFilter = String(p.status || 'ALL').trim().toUpperCase();
  var eventFilter = String(p.eventType || p.event_type || 'ALL').trim().toUpperCase();
  var search = String(p.search || '').trim().toLowerCase();

  var filtered = [];
  for (var i = 0; i < vis.allVisible.length; i++) {
    var row = vis.allVisible[i];
    var isRead = row.is_read === true;
    if (statusFilter === 'UNREAD' && isRead) continue;
    if (statusFilter === 'READ' && !isRead) continue;
    if (eventFilter && eventFilter !== 'ALL') {
      var rEv = String(row.event_type || '').trim().toUpperCase();
      if (eventFilter === 'VERIFICATION_UPDATED' && rEv === 'VERIFICATION') {
        // Cocokkan legacy VERIFICATION dengan pembaruan verifikasi.
      } else if (rEv !== eventFilter) {
        continue;
      }
    }
    if (search) {
      var hay = [
        row.title || '',
        row.message || '',
        row.entity_id || '',
        row.period_id || '',
        NOTIFICATION_EVENT_LABELS_[String(row.event_type || '').toUpperCase()] || ''
      ].join(' ').toLowerCase();
      if (hay.indexOf(search) === -1) continue;
    }
    filtered.push(formatNotificationDto_(row));
  }

  var page = Math.max(1, parseInt(p.page, 10) || 1);
  var pageSize = Math.min(100, Math.max(1, parseInt(p.pageSize, 10) || 20));
  var totalItems = filtered.length;
  var totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (page > totalPages) page = totalPages;
  var offset = (page - 1) * pageSize;
  var pageItems = filtered.slice(offset, offset + pageSize);

  var eventTypeOptions = [
    { code: 'ALL', label: 'Semua Kategori' },
    { code: 'REVISION_REQUESTED', label: NOTIFICATION_EVENT_LABELS_.REVISION_REQUESTED },
    { code: 'VERIFICATION_UPDATED', label: NOTIFICATION_EVENT_LABELS_.VERIFICATION_UPDATED },
    { code: 'DOCUMENT_UPLOADED', label: NOTIFICATION_EVENT_LABELS_.DOCUMENT_UPLOADED },
    { code: 'RECORD_LOCKED', label: NOTIFICATION_EVENT_LABELS_.RECORD_LOCKED },
    { code: 'RECORD_REOPENED', label: NOTIFICATION_EVENT_LABELS_.RECORD_REOPENED },
    { code: 'PERIOD_CHANGED', label: NOTIFICATION_EVENT_LABELS_.PERIOD_CHANGED },
    { code: 'IMPORT_COMPLETED', label: NOTIFICATION_EVENT_LABELS_.IMPORT_COMPLETED },
    { code: 'IMPORT_ERROR', label: NOTIFICATION_EVENT_LABELS_.IMPORT_ERROR },
    { code: 'SECURITY_ALERT', label: NOTIFICATION_EVENT_LABELS_.SECURITY_ALERT },
    { code: 'SYSTEM_REMINDER', label: NOTIFICATION_EVENT_LABELS_.SYSTEM_REMINDER }
  ];

  return createApiSuccessResponse(
    {
      items: pageItems,
      pagination: {
        page: page,
        pageSize: pageSize,
        totalItems: totalItems,
        totalPages: totalPages
      },
      unreadCount: vis.unreadCount,
      totalVisible: vis.allVisible.length,
      eventTypes: eventTypeOptions
    },
    'Daftar notifikasi berhasil diambil.',
    null,
    context.requestId
  );
}

/**
 * Handler: getNotificationUnreadCount
 */
function handleGetNotificationUnreadCount_(context) {
  var vis = listVisibleNotificationsForSession_(context.session);
  return createApiSuccessResponse(
    {
      unreadCount: vis.unreadCount,
      totalVisible: vis.allVisible.length
    },
    'Jumlah notifikasi belum dibaca berhasil diambil.',
    null,
    context.requestId
  );
}

/**
 * Handler: markNotificationRead
 */
function handleMarkNotificationRead_(context) {
  var p = (context && context.payload) || {};
  var notificationId = String(p.notificationId || p.notification_id || '').trim();
  if (!notificationId) {
    throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'notificationId wajib diisi.', 'notificationId');
  }

  var result = withDbScriptLock(function () {
    var existing = dbFindById(APP_SHEET_NAMES.NOTIFICATIONS, notificationId, { useCache: false });
    if (!existing) {
      throw createApiException(API_ERROR_CODES.VALIDATION_ERROR, 'Notifikasi tidak ditemukan: ' + notificationId, 'notificationId');
    }
    if (!isNotificationVisibleToSession_(existing, context.session)) {
      throw createApiException(
        API_ERROR_CODES.RBAC_FORBIDDEN,
        'Anda tidak memiliki izin untuk mengakses notifikasi ini.',
        'notificationId'
      );
    }
    var updatedRecord = existing;
    if (existing.is_read !== true) {
      var ts = (typeof getWibTimestamp === 'function') ? getWibTimestamp() : new Date().toISOString();
      var upd = dbUpdateRow(APP_SHEET_NAMES.NOTIFICATIONS, notificationId, {
        is_read: true,
        read_at: ts
      });
      updatedRecord = (upd && upd.record) ? upd.record : upd;
    }
    var visAfter = listVisibleNotificationsForSession_(context.session);
    return {
      notification: formatNotificationDto_(updatedRecord),
      unreadCount: visAfter.unreadCount
    };
  });

  return createApiSuccessResponse(result, 'Notifikasi ditandai sudah dibaca.', null, context.requestId);
}

/**
 * Handler: markAllNotificationsRead
 */
function handleMarkAllNotificationsRead_(context) {
  var result = withDbScriptLock(function () {
    var vis = listVisibleNotificationsForSession_(context.session);
    var ts = (typeof getWibTimestamp === 'function') ? getWibTimestamp() : new Date().toISOString();
    var updatedCount = 0;
    for (var i = 0; i < vis.allVisible.length; i++) {
      var row = vis.allVisible[i];
      if (row.is_read === true) continue;
      dbUpdateRow(APP_SHEET_NAMES.NOTIFICATIONS, row.notification_id, {
        is_read: true,
        read_at: ts
      });
      updatedCount += 1;
    }
    return {
      updatedCount: updatedCount,
      unreadCount: 0
    };
  });

  return createApiSuccessResponse(
    result,
    result.updatedCount > 0
      ? (result.updatedCount + ' notifikasi ditandai sudah dibaca.')
      : 'Tidak ada notifikasi belum dibaca.',
    null,
    context.requestId
  );
}
