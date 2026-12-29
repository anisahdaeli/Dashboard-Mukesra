/**
 * @fileoverview Kontrol izin privat file Google Drive dan validasi akses dokumen.
 *
 * Fase 7 — Verification & Document Management · Modul 7.3 (Upload & Penyimpanan Dokumen)
 * Prinsip keamanan:
 * - TIDAK PERNAH mengatur sharing publik (ANYONE / ANYONE_WITH_LINK).
 * - Seluruh file dan folder diwajibkan bersifat PRIVATE.
 */

/**
 * Memastikan file atau folder Google Drive tetap privat (tidak dapat diakses publik).
 * @param {Object} driveItem Objek File atau Folder Google Drive.
 */
function enforcePrivateDriveFilePermission_(driveItem) {
  if (!driveItem || typeof driveItem.setSharing !== 'function') {
    return;
  }
  if (typeof DriveApp !== 'undefined' && DriveApp && DriveApp.Access && DriveApp.Permission) {
    try {
      driveItem.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
    } catch (e) {
      // Abaikan bila Drive item mewarisi pembatasan organisasi yang lebih ketat.
    }
  }
}

/**
 * Memastikan hanya pengguna terautentikasi yang dapat melihat/mengunduh histori atau dokumen.
 * @param {?Object} session Konteks sesi aktif.
 */
function assertCanAccessDocument_(session) {
  if (!session || (!session.userId && !session.username)) {
    throw createApiException(
      API_ERROR_CODES.AUTH_UNAUTHENTICATED,
      'Silakan login untuk mengakses dokumen pegawai.',
      'sessionToken'
    );
  }
  return true;
}
