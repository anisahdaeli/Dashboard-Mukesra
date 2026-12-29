/**
 * @fileoverview Validasi status, metode pemenuhan, dan matriks transisi verifikasi 6 tim.
 *
 * Fase 7 — Verification & Document Management · Modul 7.4 (Validasi Status & Kelengkapan)
 * Prinsip:
 * - Zero akses langsung ke SpreadsheetApp, DriveApp, CacheService, atau LockService.
 * - Menggunakan tepat 5 status standar:
 *   BELUM_DIVERIFIKASI, DALAM_PROSES, PERLU_PERBAIKAN, TERVERIFIKASI, TIDAK_BERLAKU.
 * - Mendukung alias metode UPLOAD -> UNGGAH.
 */

/** @const {Object<string, string>} */
var VERIFICATION_TEAM_DOCUMENT_LABELS = Object.freeze({
  BMNP: 'Surat Bebas BMN',
  INSPEKTORAT: 'Surat Bebas Temuan',
  BPK: 'Surat Bebas TGR',
  PUSDATIN: 'Surat Bebas Laptop Sewa',
  BKPUK: 'Surat Bebas Sewa Kendaraan',
  BAGIAN_GAJI: 'SKPP'
});

/** @const {Object<string, Array<string>>} */
var VERIFICATION_TRANSITION_MATRIX = Object.freeze({
  BELUM_DIVERIFIKASI: Object.freeze(['BELUM_DIVERIFIKASI', 'DALAM_PROSES', 'PERLU_PERBAIKAN', 'TERVERIFIKASI', 'TIDAK_BERLAKU']),
  DALAM_PROSES: Object.freeze(['BELUM_DIVERIFIKASI', 'DALAM_PROSES', 'PERLU_PERBAIKAN', 'TERVERIFIKASI', 'TIDAK_BERLAKU']),
  PERLU_PERBAIKAN: Object.freeze(['DALAM_PROSES', 'PERLU_PERBAIKAN', 'TERVERIFIKASI', 'TIDAK_BERLAKU']),
  TERVERIFIKASI: Object.freeze(['BELUM_DIVERIFIKASI', 'DALAM_PROSES', 'PERLU_PERBAIKAN', 'TERVERIFIKASI', 'TIDAK_BERLAKU']),
  TIDAK_BERLAKU: Object.freeze(['BELUM_DIVERIFIKASI', 'DALAM_PROSES', 'PERLU_PERBAIKAN', 'TERVERIFIKASI', 'TIDAK_BERLAKU'])
});

/**
 * Menormalkan kode atau label Indonesia status verifikasi ke 5 kode kanonik.
 * @param {*} raw
 * @return {string}
 */
function normalizeVerificationStatusCode(raw) {
  var s = String(raw === undefined || raw === null ? '' : raw).trim().toUpperCase().replace(/[\s\-]+/g, '_');
  if (!s) return '';
  if (s === 'BELUM_DIVERIFIKASI' || s === 'BELUM') return APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI;
  if (s === 'DALAM_PROSES' || s === 'PROSES') return APP_DERIVED_VERIFICATION_STATUS.DALAM_PROSES;
  if (s === 'PERLU_PERBAIKAN' || s === 'REVISI') return APP_DERIVED_VERIFICATION_STATUS.PERLU_PERBAIKAN;
  if (s === 'TERVERIFIKASI' || s === 'SELESAI' || s === 'LENGKAP') return APP_DERIVED_VERIFICATION_STATUS.TERVERIFIKASI;
  if (s === 'TIDAK_BERLAKU' || s === 'N_A' || s === 'NA') return APP_DERIVED_VERIFICATION_STATUS.TIDAK_BERLAKU;
  return s;
}

/**
 * Menormalkan metode pemenuhan dokumen (UPLOAD -> UNGGAH).
 * @param {*} raw
 * @return {string}
 */
function normalizeFulfillmentMethod(raw) {
  var m = String(raw === undefined || raw === null ? '' : raw).trim().toUpperCase();
  if (m === 'UPLOAD') return APP_FULFILLMENT_METHODS.UNGGAH;
  return m;
}

/**
 * Memeriksa apakah nilai URL aman (hanya http:// atau https://).
 * @param {*} rawUrl
 * @return {boolean}
 */
function isSafeVerificationUrl_(rawUrl) {
  var s = String(rawUrl || '').trim();
  if (!s) return false;
  if (/^(javascript|data|vbscript|file):/i.test(s)) return false;
  return validateSafeHttpUrl(s, true, 'documentUrl').valid;
}

/**
 * Memvalidasi payload pembaruan verifikasi 6 tim beserta aturan kelengkapan & transisi status.
 *
 * @param {Object} input Payload input dari handler/UI.
 * @param {?Object} existingVer Baris VERIFICATION_RECORDS saat ini.
 * @return {{valid: boolean, errorCode: ?string, errors: Array<Object>, normalized: ?Object}}
 */
function validateVerificationUpdatePayload(input, existingVer) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {
      valid: false,
      errorCode: API_ERROR_CODES.VALIDATION_ERROR,
      errors: [createApiErrorItem(API_ERROR_CODES.VALIDATION_ERROR, 'Data verifikasi harus berupa objek.', null)],
      normalized: null
    };
  }

  var prev = existingVer || {};
  var prevStatus = normalizeVerificationStatusCode(prev.derived_status) || APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI;
  var prevChecked = prev.is_checked === true;

  var rawStatus = input.verificationStatus !== undefined
    ? input.verificationStatus
    : (input.verification_status !== undefined ? input.verification_status
      : (input.derivedStatus !== undefined ? input.derivedStatus : input.derived_status));
  var requestedStatus = normalizeVerificationStatusCode(rawStatus);

  var methodInput = input.fulfillmentMethod !== undefined
    ? input.fulfillmentMethod
    : (input.fulfillment_method !== undefined ? input.fulfillment_method : prev.fulfillment_method);
  var method = normalizeFulfillmentMethod(methodInput);

  var activeDocId = input.activeDocumentId !== undefined
    ? String(input.activeDocumentId || '').trim()
    : (input.active_document_id !== undefined ? String(input.active_document_id || '').trim() : String(prev.active_document_id || '').trim());

  var docUrl = input.documentUrl !== undefined
    ? String(input.documentUrl || '').trim()
    : (input.document_url !== undefined ? String(input.document_url || '').trim() : String(prev.document_url || '').trim());

  var simpegRef = String(
    input.simpegReference !== undefined ? input.simpegReference
      : (input.simpeg_reference !== undefined ? input.simpeg_reference : '')
  ).trim();
  var simpegConfirmed = input.simpegConfirmed === true || input.simpeg_confirmed === true || Boolean(simpegRef);

  var notes = input.verificationNotes !== undefined
    ? String(input.verificationNotes || '').trim()
    : (input.verification_notes !== undefined ? String(input.verification_notes || '').trim()
      : (input.notes !== undefined ? String(input.notes || '').trim() : ''));

  var isChecked = input.isChecked !== undefined
    ? Boolean(input.isChecked)
    : (input.is_checked !== undefined ? Boolean(input.is_checked) : prevChecked);

  var needsRevision = input.needsRevision !== undefined
    ? Boolean(input.needsRevision)
    : (input.needs_revision !== undefined ? Boolean(input.needs_revision) : false);

  var allowedMethods = [
    APP_FULFILLMENT_METHODS.LINK,
    APP_FULFILLMENT_METHODS.UNGGAH,
    APP_FULFILLMENT_METHODS.SIMPEG
  ];
  if (method !== '' && allowedMethods.indexOf(method) === -1) {
    return {
      valid: false,
      errorCode: API_ERROR_CODES.INVALID_STATUS_COMBINATION,
      errors: [createApiErrorItem(
        API_ERROR_CODES.INVALID_STATUS_COMBINATION,
        'Metode pemenuhan dokumen harus LINK, UPLOAD (UNGGAH), atau SIMPEG.',
        'fulfillmentMethod'
      )],
      normalized: null
    };
  }

  // Validasi URL bila diisi agar skema berbahaya (javascript:/data:) selalu ditolak.
  if (docUrl && !(method === APP_FULFILLMENT_METHODS.SIMPEG && /^SIMPEG:\/\//i.test(docUrl)) && !isSafeVerificationUrl_(docUrl)) {
    return {
      valid: false,
      errorCode: API_ERROR_CODES.VALIDATION_ERROR,
      errors: [createApiErrorItem(
        API_ERROR_CODES.VALIDATION_ERROR,
        'URL dokumen tidak valid atau tidak aman. Gunakan awalan http:// atau https://.',
        'documentUrl'
      )],
      normalized: null
    };
  }

  // Selaraskan flag boolean jika pengguna memilih status secara eksplisit dari dropdown 5 status.
  if (requestedStatus) {
    var allowedStatuses = Object.keys(APP_VERIFICATION_STATUS_LABELS);
    if (allowedStatuses.indexOf(requestedStatus) === -1) {
      return {
        valid: false,
        errorCode: API_ERROR_CODES.INVALID_STATUS_COMBINATION,
        errors: [createApiErrorItem(
          API_ERROR_CODES.INVALID_STATUS_COMBINATION,
          'Status verifikasi harus salah satu dari: Belum Diverifikasi, Dalam Proses, Perlu Perbaikan, Terverifikasi, atau Tidak Berlaku.',
          'verificationStatus'
        )],
        normalized: null
      };
    }

    var allowedTargets = VERIFICATION_TRANSITION_MATRIX[prevStatus] || allowedStatuses;
    if (allowedTargets.indexOf(requestedStatus) === -1) {
      return {
        valid: false,
        errorCode: API_ERROR_CODES.INVALID_STATUS_COMBINATION,
        errors: [createApiErrorItem(
          API_ERROR_CODES.INVALID_STATUS_COMBINATION,
          'Transisi status dari ' + (APP_VERIFICATION_STATUS_LABELS[prevStatus] || prevStatus)
            + ' ke ' + (APP_VERIFICATION_STATUS_LABELS[requestedStatus] || requestedStatus) + ' tidak diizinkan.',
          'verificationStatus'
        )],
        normalized: null
      };
    }

    if (requestedStatus === APP_DERIVED_VERIFICATION_STATUS.TIDAK_BERLAKU) {
      if (notes.length < 3) {
        return {
          valid: false,
          errorCode: API_ERROR_CODES.VALIDATION_ERROR,
          errors: [createApiErrorItem(
            API_ERROR_CODES.VALIDATION_ERROR,
            'Status Tidak Berlaku wajib disertai catatan alasan minimal 3 karakter.',
            'verificationNotes'
          )],
          normalized: null
        };
      }
      isChecked = false;
      needsRevision = false;
      return {
        valid: true,
        errorCode: null,
        errors: [],
        normalized: {
          isChecked: false,
          fulfillmentMethod: method,
          activeDocumentId: activeDocId,
          documentUrl: docUrl,
          simpegConfirmed: simpegConfirmed,
          simpegReference: simpegRef,
          needsRevision: false,
          verificationNotes: notes,
          derivedStatus: APP_DERIVED_VERIFICATION_STATUS.TIDAK_BERLAKU,
          previousStatus: prevStatus
        }
      };
    }

    if (requestedStatus === APP_DERIVED_VERIFICATION_STATUS.PERLU_PERBAIKAN) {
      isChecked = false;
      needsRevision = true;
    } else if (requestedStatus === APP_DERIVED_VERIFICATION_STATUS.TERVERIFIKASI) {
      if (isChecked !== true) {
        return {
          valid: false,
          errorCode: API_ERROR_CODES.INVALID_STATUS_COMBINATION,
          errors: [createApiErrorItem(
            API_ERROR_CODES.INVALID_STATUS_COMBINATION,
            'Status Terverifikasi mensyaratkan Status Dokumen (Checkbox) bernilai lengkap/centang.',
            'isChecked'
          )],
          normalized: null
        };
      }
      needsRevision = false;
    } else if (requestedStatus === APP_DERIVED_VERIFICATION_STATUS.DALAM_PROSES) {
      isChecked = false;
      needsRevision = false;
    } else if (requestedStatus === APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI) {
      isChecked = false;
      needsRevision = false;
    }
  }

  if (needsRevision && notes.length < 3) {
    return {
      valid: false,
      errorCode: API_ERROR_CODES.VALIDATION_ERROR,
      errors: [createApiErrorItem(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Status Perlu Perbaikan wajib disertai catatan alasan minimal 3 karakter.',
        'verificationNotes'
      )],
      normalized: null
    };
  }

  if (method === APP_FULFILLMENT_METHODS.SIMPEG && simpegRef && !docUrl) {
    notes = notes ? (notes + ' [Ref SIMPEG: ' + simpegRef + ']') : ('Ref SIMPEG: ' + simpegRef);
  }

  var combo = validateVerificationCombination({
    isChecked: isChecked,
    fulfillmentMethod: method,
    activeDocumentId: activeDocId,
    documentUrl: docUrl,
    simpegConfirmed: simpegConfirmed,
    needsRevision: needsRevision,
    verificationNotes: notes,
    wasPreviouslyChecked: prevChecked && prevStatus === APP_DERIVED_VERIFICATION_STATUS.TERVERIFIKASI
  });

  if (!combo.valid) {
    return {
      valid: false,
      errorCode: combo.errorCode,
      errors: combo.errors,
      normalized: null
    };
  }

  var finalStatus = combo.derivedStatus;
  if (requestedStatus === APP_DERIVED_VERIFICATION_STATUS.DALAM_PROSES && !isChecked && !needsRevision) {
    finalStatus = APP_DERIVED_VERIFICATION_STATUS.DALAM_PROSES;
  }

  return {
    valid: true,
    errorCode: null,
    errors: [],
    normalized: {
      isChecked: isChecked,
      fulfillmentMethod: method,
      activeDocumentId: activeDocId,
      documentUrl: docUrl,
      simpegConfirmed: simpegConfirmed,
      simpegReference: simpegRef,
      needsRevision: needsRevision,
      verificationNotes: notes,
      derivedStatus: finalStatus,
      previousStatus: prevStatus
    }
  };
}
