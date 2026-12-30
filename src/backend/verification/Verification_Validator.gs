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
 * Menormalkan kode atau label Indonesia status berkas/verifikasi ke kode kanonik database.
 * Mendukung alias lama maupun baru (Diunggah, Dalam Proses, Belum Ada, Tidak Diterbitkan).
 * @param {*} raw
 * @return {string}
 */
function normalizeVerificationStatusCode(raw) {
  var s = String(raw === undefined || raw === null ? '' : raw).trim().toUpperCase().replace(/[\s\-]+/g, '_');
  if (!s) return '';
  if (s === 'BELUM_ADA' || s === 'BELUM_DIVERIFIKASI' || s === 'BELUM') return APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI;
  if (s === 'DALAM_PROSES' || s === 'PROSES' || s === 'AKTIF') return APP_DERIVED_VERIFICATION_STATUS.DALAM_PROSES;
  if (s === 'PERLU_PERBAIKAN' || s === 'REVISI') return APP_DERIVED_VERIFICATION_STATUS.PERLU_PERBAIKAN;
  if (s === 'DIUNGGAH' || s === 'TERVERIFIKASI' || s === 'SELESAI' || s === 'LENGKAP') return APP_DERIVED_VERIFICATION_STATUS.TERVERIFIKASI;
  if (s === 'TIDAK_DITERBITKAN' || s === 'TIDAK_BERLAKU' || s === 'N_A' || s === 'NA') return APP_DERIVED_VERIFICATION_STATUS.TIDAK_BERLAKU;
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

  var clearEvidence = input.clearEvidence === true;
  var prevMethod = normalizeFulfillmentMethod(prev.fulfillment_method);
  var hasExplicitMethod = (input.fulfillmentMethod !== undefined && String(input.fulfillmentMethod || '').trim() !== '')
    || (input.fulfillment_method !== undefined && String(input.fulfillment_method || '').trim() !== '');
  var explicitMethod = hasExplicitMethod
    ? normalizeFulfillmentMethod(input.fulfillmentMethod !== undefined ? input.fulfillmentMethod : input.fulfillment_method)
    : '';
  var methodInput = input.fulfillmentMethod !== undefined
    ? input.fulfillmentMethod
    : (input.fulfillment_method !== undefined ? input.fulfillment_method : prevMethod);
  var method = normalizeFulfillmentMethod(methodInput);
  if (!method && !clearEvidence && prevMethod) {
    method = prevMethod;
  }

  var switchedMethod = Boolean(prevMethod && method && prevMethod !== method);
  var rawActiveDocId = input.activeDocumentId !== undefined
    ? String(input.activeDocumentId || '').trim()
    : (input.active_document_id !== undefined ? String(input.active_document_id || '').trim() : '');
  var activeDocId = rawActiveDocId;
  if (!activeDocId && !clearEvidence && !switchedMethod && prev.active_document_id) {
    activeDocId = String(prev.active_document_id || '').trim();
  }

  var rawDocUrl = input.documentUrl !== undefined
    ? String(input.documentUrl || '').trim()
    : (input.document_url !== undefined ? String(input.document_url || '').trim() : '');
  var prevDocUrl = String(prev.document_url || '').trim();
  var docUrlChanged = Boolean(rawDocUrl && rawDocUrl !== prevDocUrl);
  var docUrl = rawDocUrl;
  if (!docUrl && !clearEvidence && !switchedMethod && prevDocUrl) {
    docUrl = prevDocUrl;
  }

  var simpegRef = String(
    input.simpegReference !== undefined ? input.simpegReference
      : (input.simpeg_reference !== undefined ? input.simpeg_reference : '')
  ).trim();
  var simpegConfirmed = input.simpegConfirmed === true
    || input.simpeg_confirmed === true
    || Boolean(simpegRef)
    || (method === APP_FULFILLMENT_METHODS.SIMPEG
      && requestedStatus === APP_DERIVED_VERIFICATION_STATUS.TERVERIFIKASI
      && input.simpegConfirmed !== false
      && input.simpeg_confirmed !== false);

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

  // Selaraskan flag boolean is_checked secara otomatis dari Status Berkas yang dipilih.
  if (requestedStatus) {
    var allowedStatuses = Object.keys(APP_VERIFICATION_STATUS_LABELS);
    if (allowedStatuses.indexOf(requestedStatus) === -1) {
      return {
        valid: false,
        errorCode: API_ERROR_CODES.INVALID_STATUS_COMBINATION,
        errors: [createApiErrorItem(
          API_ERROR_CODES.INVALID_STATUS_COMBINATION,
          'Status berkas harus salah satu dari: Diunggah, Dalam Proses, Belum Ada, atau Tidak Diterbitkan.',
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

    if (requestedStatus !== APP_DERIVED_VERIFICATION_STATUS.TERVERIFIKASI
      && requestedStatus !== APP_DERIVED_VERIFICATION_STATUS.PERLU_PERBAIKAN
      && (hasExplicitMethod || docUrlChanged)) {
      return {
        valid: false,
        errorCode: API_ERROR_CODES.INVALID_STATUS_COMBINATION,
        errors: [createApiErrorItem(
          API_ERROR_CODES.INVALID_STATUS_COMBINATION,
          'Metode pemenuhan dokumen dan bukti baru hanya dapat dipilih atau diubah apabila Status Berkas bernilai Diunggah.',
          'fulfillmentMethod'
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
            'Status Tidak Diterbitkan wajib disertai catatan alasan minimal 3 karakter.',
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
          fulfillmentMethod: prevMethod || '',
          activeDocumentId: String(prev.active_document_id || '').trim(),
          documentUrl: prevDocUrl,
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
      // Auto-derive status_dokumen (is_checked) = true saat status = Diunggah.
      isChecked = true;
      needsRevision = false;
    } else if (requestedStatus === APP_DERIVED_VERIFICATION_STATUS.DALAM_PROSES) {
      // Auto-derive status_dokumen (is_checked) = false saat status = Dalam Proses.
      // Pertahankan referensi dokumen lama di latar belakang untuk riwayat/restore.
      isChecked = false;
      needsRevision = false;
      method = prevMethod || '';
      activeDocId = String(prev.active_document_id || '').trim();
      docUrl = prevDocUrl;
    } else if (requestedStatus === APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI) {
      // Auto-derive status_dokumen (is_checked) = false saat status = Belum Ada.
      // Pertahankan referensi dokumen lama di latar belakang untuk riwayat/restore.
      isChecked = false;
      needsRevision = false;
      method = prevMethod || '';
      activeDocId = String(prev.active_document_id || '').trim();
      docUrl = prevDocUrl;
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

  var wasExplicitlyUnchecked = requestedStatus === '' && prevChecked && prevStatus === APP_DERIVED_VERIFICATION_STATUS.TERVERIFIKASI;
  var preserveBackgroundOnly = requestedStatus === APP_DERIVED_VERIFICATION_STATUS.DALAM_PROSES
    || requestedStatus === APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI;
  var combo = preserveBackgroundOnly
    ? { valid: true, errorCode: null, errors: [], derivedStatus: requestedStatus }
    : validateVerificationCombination({
      isChecked: isChecked,
      fulfillmentMethod: method,
      activeDocumentId: activeDocId,
      documentUrl: docUrl,
      simpegConfirmed: simpegConfirmed,
      needsRevision: needsRevision,
      verificationNotes: notes,
      wasPreviouslyChecked: wasExplicitlyUnchecked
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
  if (requestedStatus === APP_DERIVED_VERIFICATION_STATUS.DALAM_PROSES && !needsRevision) {
    finalStatus = APP_DERIVED_VERIFICATION_STATUS.DALAM_PROSES;
  } else if (requestedStatus === APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI && !needsRevision) {
    finalStatus = APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI;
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
