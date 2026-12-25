/**
 * @fileoverview Manajemen sesi login berbasis token acak di CacheService dan pembatasan
 * percobaan login gagal untuk Dashboard Mukesra BRIN.
 *
 * Fase 3 — Authentication & Authorization · Modul 3.2 (Login dan validasi akses)
 * Pemilik: Agent 02 — Authentication Engineer
 *
 * Prinsip keamanan:
 * - Token sesi acak 64 karakter hex (2 x Utilities.getUuid); cache key memakai hash SHA-256
 *   token sehingga isi cache tidak membocorkan token mentah.
 * - Setiap validasi token memverifikasi ulang akun & role dari USERS/ROLES (reverifyUserIdentityById)
 *   sehingga akun yang dinonaktifkan langsung kehilangan akses.
 * - Fail-closed: kegagalan tak terduga menghasilkan penolakan, bukan akses.
 * - Hanya file ini yang menyentuh CacheService untuk sesi (tanpa SpreadsheetApp/DriveApp).
 */

/** @const {Object} */
var AUTH_SESSION_POLICY = Object.freeze({
  CACHE_MAX_TTL_SECONDS: 21600,
  GRACE_SECONDS: 300,
  REFRESH_RATIO: 0.5,
  MAX_LOGIN_FAILURES: 5,
  LOGIN_FAIL_WINDOW_SECONDS: 900
});

/** @const {string} */
var AUTH_SESSION_KEY_PREFIX_ = 'AUTH_SESS_';
/** @const {string} */
var AUTH_LOGIN_FAIL_KEY_PREFIX_ = 'AUTH_FAIL_';
/** @const {string} */
var AUTH_SESSION_KEY_SALT_ = 'mukesra-session-key-v1';
/** @const {RegExp} */
var AUTH_SESSION_TOKEN_PATTERN_ = /^[a-f0-9]{64}$/;

/**
 * @return {number} Waktu saat ini dalam milidetik (dapat di-override untuk pengujian).
 */
function getAuthNowMs_() {
  return Date.now();
}

/**
 * Memformat milidetik epoch menjadi timestamp ISO-8601 WIB (+07:00).
 *
 * @param {number} ms Epoch milidetik.
 * @return {string}
 */
function formatAuthTimestamp_(ms) {
  return Utilities.formatDate(new Date(ms), APP_META.TIMEZONE, "yyyy-MM-dd'T'HH:mm:ss'+07:00'");
}

/**
 * @return {GoogleAppsScript.Cache.Cache} Script cache.
 */
function getAuthCache_() {
  if (typeof CacheService === 'undefined' || !CacheService || typeof CacheService.getScriptCache !== 'function') {
    throw createApiException(
      API_ERROR_CODES.INTERNAL_ERROR,
      'Layanan CacheService tidak tersedia pada runtime saat ini.',
      null
    );
  }
  return CacheService.getScriptCache();
}

/**
 * @return {number} TTL sesi (detik) dari konfigurasi runtime.
 */
function getSessionTtlSeconds_() {
  return getAppConfig().sessionTtlSeconds;
}

/**
 * @param {number} ttlSeconds TTL logis sesi.
 * @return {number} TTL cache (detik) = TTL logis + masa tenggang, dibatasi batas CacheService (6 jam).
 */
function computeSessionCacheTtl_(ttlSeconds) {
  return Math.min(ttlSeconds + AUTH_SESSION_POLICY.GRACE_SECONDS, AUTH_SESSION_POLICY.CACHE_MAX_TTL_SECONDS);
}

/**
 * @param {string} token Token sesi mentah.
 * @return {string} Cache key berbasis hash token.
 */
function buildSessionCacheKey_(token) {
  return AUTH_SESSION_KEY_PREFIX_ + computePasswordHash(token, AUTH_SESSION_KEY_SALT_);
}

/**
 * Menghasilkan token sesi acak 64 karakter hex.
 *
 * @return {string}
 */
function generateSessionToken() {
  if (typeof Utilities === 'undefined' || !Utilities || typeof Utilities.getUuid !== 'function') {
    throw createApiException(
      API_ERROR_CODES.INTERNAL_ERROR,
      'Layanan Utilities.getUuid tidak tersedia pada runtime saat ini.',
      null
    );
  }
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').toLowerCase();
}

/**
 * Membuat sesi baru untuk identitas terautentikasi (hasil identifyUser).
 *
 * @param {{user: Object}} identity Hasil identifyUser().
 * @return {{sessionToken: string, expiresAt: string, expiresAtMs: number, ttlSeconds: number}}
 */
function createSession(identity) {
  if (!identity || !identity.user || typeof identity.user.userId !== 'string' || !identity.user.userId) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Identitas pengguna tidak valid untuk membuat sesi.',
      'identity'
    );
  }

  var ttlSeconds = getSessionTtlSeconds_();
  var now = getAuthNowMs_();
  var token = generateSessionToken();
  var record = {
    userId: identity.user.userId,
    username: identity.user.username,
    createdAtMs: now,
    lastActiveAtMs: now,
    expiresAtMs: now + ttlSeconds * 1000
  };

  getAuthCache_().put(buildSessionCacheKey_(token), JSON.stringify(record), computeSessionCacheTtl_(ttlSeconds));

  return {
    sessionToken: token,
    expiresAt: formatAuthTimestamp_(record.expiresAtMs),
    expiresAtMs: record.expiresAtMs,
    ttlSeconds: ttlSeconds
  };
}

/**
 * Mencabut sesi (logout). Idempoten.
 *
 * @param {*} sessionToken Token sesi.
 * @return {boolean} True jika token berformat valid dan perintah hapus dijalankan.
 */
function revokeSession(sessionToken) {
  if (typeof sessionToken !== 'string' || !AUTH_SESSION_TOKEN_PATTERN_.test(sessionToken.trim())) {
    return false;
  }
  getAuthCache_().remove(buildSessionCacheKey_(sessionToken.trim()));
  return true;
}

/**
 * Hook autentikasi untuk gateway (App_Router.gs): memvalidasi token sesi, masa berlaku,
 * serta status akun & role terkini. Tidak pernah melempar exception (fail-closed).
 *
 * @param {*} sessionToken Token sesi dari amplop permintaan.
 * @return {{valid: boolean, code?: string, message?: string, session?: Object}}
 */
function authenticateSessionToken(sessionToken) {
  try {
    if (typeof sessionToken !== 'string' || !AUTH_SESSION_TOKEN_PATTERN_.test(sessionToken.trim())) {
      return authFailure_(API_ERROR_CODES.AUTH_UNAUTHENTICATED, 'Token sesi tidak valid. Silakan login kembali.');
    }

    var token = sessionToken.trim();
    var cache = getAuthCache_();
    var key = buildSessionCacheKey_(token);
    var raw = cache.get(key);
    if (!raw) {
      return authFailure_(API_ERROR_CODES.AUTH_UNAUTHENTICATED, 'Sesi tidak ditemukan. Silakan login kembali.');
    }

    var record = parseSessionRecord_(raw);
    if (!record) {
      cache.remove(key);
      return authFailure_(API_ERROR_CODES.AUTH_UNAUTHENTICATED, 'Sesi tidak valid. Silakan login kembali.');
    }

    var now = getAuthNowMs_();
    if (record.expiresAtMs <= now) {
      cache.remove(key);
      return authFailure_(API_ERROR_CODES.AUTH_SESSION_EXPIRED, 'Sesi telah berakhir. Silakan login kembali.');
    }

    var verified;
    try {
      verified = reverifyUserIdentityById(record.userId);
    } catch (verifyErr) {
      if (verifyErr && verifyErr.isApiError === true) {
        cache.remove(key);
        if (verifyErr.code === API_ERROR_CODES.AUTH_USER_INACTIVE) {
          return authFailure_(API_ERROR_CODES.AUTH_USER_INACTIVE, verifyErr.message);
        }
        return authFailure_(API_ERROR_CODES.AUTH_UNAUTHENTICATED, 'Sesi tidak valid. Silakan login kembali.');
      }
      throw verifyErr;
    }

    var ttlSeconds = getSessionTtlSeconds_();
    var ttlMs = ttlSeconds * 1000;
    if ((record.expiresAtMs - now) < ttlMs * AUTH_SESSION_POLICY.REFRESH_RATIO) {
      record.expiresAtMs = now + ttlMs;
      record.lastActiveAtMs = now;
      cache.put(key, JSON.stringify(record), computeSessionCacheTtl_(ttlSeconds));
    }

    return {
      valid: true,
      session: {
        userId: verified.user.userId,
        username: verified.user.username,
        nama: verified.user.nama,
        email: verified.user.email,
        roleCode: verified.user.roleCode,
        teamCode: verified.user.teamCode,
        user: verified.user,
        role: verified.role,
        expiresAtMs: record.expiresAtMs,
        expiresAt: formatAuthTimestamp_(record.expiresAtMs)
      }
    };
  } catch (err) {
    console.error('[AUTH_SESSION_ERROR]', (err && err.message) ? err.message : String(err));
    return authFailure_(API_ERROR_CODES.INTERNAL_ERROR, 'Gagal memvalidasi sesi. Silakan coba lagi.');
  }
}

/**
 * @param {string} username Username (akan dinormalisasi).
 * @return {number} Jumlah login gagal berurutan pada jendela waktu aktif.
 */
function getLoginFailureCount(username) {
  var raw = getAuthCache_().get(buildLoginFailKey_(username));
  var parsed = Math.floor(Number(raw));
  return (isFinite(parsed) && parsed > 0) ? parsed : 0;
}

/**
 * @param {string} username Username.
 * @return {boolean} True jika akun terkunci sementara karena terlalu banyak login gagal.
 */
function isLoginLocked(username) {
  return getLoginFailureCount(username) >= AUTH_SESSION_POLICY.MAX_LOGIN_FAILURES;
}

/**
 * Mencatat satu login gagal (jendela bergeser sejak kegagalan terakhir).
 *
 * @param {string} username Username.
 * @return {number} Jumlah kegagalan terbaru.
 */
function recordLoginFailure(username) {
  var next = getLoginFailureCount(username) + 1;
  getAuthCache_().put(buildLoginFailKey_(username), String(next), AUTH_SESSION_POLICY.LOGIN_FAIL_WINDOW_SECONDS);
  return next;
}

/**
 * @param {string} username Username.
 */
function clearLoginFailures(username) {
  getAuthCache_().remove(buildLoginFailKey_(username));
}

/**
 * @param {string} username Username.
 * @return {string} Cache key penghitung login gagal.
 */
function buildLoginFailKey_(username) {
  return AUTH_LOGIN_FAIL_KEY_PREFIX_ + String(username == null ? '' : username).trim().toLowerCase();
}

/**
 * @param {string} code Kode error resmi.
 * @param {string} message Pesan.
 * @return {{valid: boolean, code: string, message: string}}
 */
function authFailure_(code, message) {
  return { valid: false, code: code, message: message };
}

/**
 * @param {string} raw JSON record sesi.
 * @return {?Object} Record valid atau null.
 */
function parseSessionRecord_(raw) {
  try {
    var obj = JSON.parse(raw);
    if (obj && typeof obj === 'object'
      && typeof obj.userId === 'string' && obj.userId
      && typeof obj.expiresAtMs === 'number' && isFinite(obj.expiresAtMs)) {
      return obj;
    }
  } catch (e) {
    // Record rusak diperlakukan sebagai sesi tidak valid.
  }
  return null;
}
