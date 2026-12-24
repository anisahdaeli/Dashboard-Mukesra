/**
 * @fileoverview Lapisan identifikasi akun pengguna, verifikasi password SHA-256 salted hash,
 * dan abstraksi provider identitas untuk Dashboard Mukesra BRIN.
 *
 * Fase 3 — Authentication & Authorization · Modul 3.1 (Identifikasi akun pengguna)
 * Pemilik: Agent 02 — Authentication Engineer
 *
 * Prinsip arsitektur & keamanan:
 * - Provisional Sheet Auth (ADR-011 / OPEN-03 Dev) dengan abstraksi provider agar siap
 *   beralih ke Google Workspace SSO saat OPEN-03-PROD disahkan.
 * - Tidak mengakses storage sheet, folder dokumen, cache, atau lock secara langsung;
 *   seluruh pembacaan USERS & ROLES wajib melalui DB_Repository.gs.
 * - Menggunakan kembali App_Constants.gs, App_Config.gs, App_Response.gs, App_Validator.gs,
 *   DB_Schema.gs, dan computeSaltedSha256Hex_() dari DB_Initializer.gs.
 * - Tidak pernah mengembalikan password, password_hash, maupun password_salt ke pemanggil.
 * - Tidak mengelola token sesi, UI login, atau event login (cakupan Modul 3.2).
 */

/** @const {Object<string, string>} */
var AUTH_IDENTITY_PROVIDERS = Object.freeze({
  SHEET_PROVISIONAL: 'SHEET_PROVISIONAL',
  WORKSPACE_SSO: 'WORKSPACE_SSO'
});

/** @const {Object} */
var AUTH_PASSWORD_POLICY = Object.freeze({
  MIN_LENGTH: 8,
  MAX_LENGTH: 128,
  HASH_ALGORITHM: 'SHA-256',
  SALT_MIN_LENGTH: 16
});

/** @const {RegExp} */
var AUTH_SHA256_HEX_PATTERN_ = /^[a-f0-9]{64}$/i;
/** @const {RegExp} */
var AUTH_PROVIDER_NAME_PATTERN_ = /^[A-Z][A-Z0-9_]{2,49}$/;

/** @type {Object<string, Object>} */
var AUTH_IDENTITY_PROVIDER_REGISTRY_ = {};
/** @type {boolean} */
var AUTH_IDENTITY_PROVIDERS_INITIALIZED_ = false;

/**
 * Mengembalikan mode provider autentikasi aktif dari konfigurasi runtime.
 * Fallback aman ke SHEET_PROVISIONAL bila konfigurasi belum tersedia.
 *
 * @return {string} Nama mode provider aktif.
 */
function getActiveAuthProviderMode() {
  var config = (typeof getAppConfig === 'function') ? getAppConfig() : null;
  var rawMode = config && typeof config.authProviderMode === 'string'
    ? config.authProviderMode.trim().toUpperCase()
    : '';
  return rawMode || AUTH_IDENTITY_PROVIDERS.SHEET_PROVISIONAL;
}

/**
 * Mengembalikan metadata diagnostik provider identitas yang aktif & terdaftar.
 *
 * @return {Object} Ringkasan status provider identitas tanpa data sensitif.
 */
function getAuthIdentityProviderInfo() {
  ensureDefaultAuthProviders_();
  var mode = getActiveAuthProviderMode();
  return {
    mode: mode,
    isProvisional: mode === AUTH_IDENTITY_PROVIDERS.SHEET_PROVISIONAL,
    supportsPasswordLogin: mode === AUTH_IDENTITY_PROVIDERS.SHEET_PROVISIONAL,
    supportsWorkspaceSso: false,
    registeredProviders: Object.keys(AUTH_IDENTITY_PROVIDER_REGISTRY_).sort(),
    openDecisionNote: 'OPEN-03-PROD: Kebijakan SSO Google Workspace BRIN menunggu konfirmasi sebelum produksi.'
  };
}

/**
 * Mendaftarkan adapter provider identitas baru ke registry terpusat.
 *
 * @param {string} providerName Kode provider huruf besar (3-50 karakter, [A-Z0-9_]).
 * @param {{identify: Function, description?: string}} providerImpl Implementasi provider.
 * @return {{name: string, description: string}} Metadata provider terdaftar.
 */
function registerAuthIdentityProvider(providerName, providerImpl) {
  ensureDefaultAuthProviders_();
  return registerAuthIdentityProviderInternal_(providerName, providerImpl);
}

/**
 * Mereset registry provider ke konfigurasi bawaan (khusus isolasi pengujian).
 */
function resetAuthIdentityProviders_() {
  AUTH_IDENTITY_PROVIDER_REGISTRY_ = {};
  AUTH_IDENTITY_PROVIDERS_INITIALIZED_ = false;
  ensureDefaultAuthProviders_();
}

/**
 * Menghasilkan salt acak unik berbasis UUID tanpa tanda hubung (32 karakter hex).
 *
 * @return {string} Salt acak siap digunakan untuk hashing password.
 */
function generatePasswordSalt() {
  if (typeof Utilities === 'undefined' || !Utilities || typeof Utilities.getUuid !== 'function') {
    throw createApiException(
      API_ERROR_CODES.INTERNAL_ERROR,
      'Layanan Utilities.getUuid tidak tersedia pada runtime saat ini.',
      null
    );
  }
  return Utilities.getUuid().replace(/-/g, '');
}

/**
 * Memvalidasi kekuatan dasar password tanpa pernah mengembalikan isi password
 * pada nilai hasil maupun pesan kesalahan.
 *
 * @param {*} rawPassword Password kandidat.
 * @param {string=} fieldName Nama field untuk pesan error (default 'password').
 * @return {{valid: boolean, errors: Array<Object>, value: boolean}}
 */
function validatePasswordStrength(rawPassword, fieldName) {
  var field = (typeof fieldName === 'string' && fieldName.trim()) ? fieldName.trim() : 'password';
  var errors = [];

  if (typeof rawPassword !== 'string') {
    errors.push(createApiErrorItem(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Password wajib berupa teks.',
      field
    ));
    return createValidationResult(errors, false);
  }

  if (rawPassword.trim().length === 0) {
    errors.push(createApiErrorItem(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Password tidak boleh kosong atau hanya berisi spasi.',
      field
    ));
    return createValidationResult(errors, false);
  }

  if (rawPassword.length < AUTH_PASSWORD_POLICY.MIN_LENGTH) {
    errors.push(createApiErrorItem(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Password minimal ' + AUTH_PASSWORD_POLICY.MIN_LENGTH + ' karakter.',
      field
    ));
  } else if (rawPassword.length > AUTH_PASSWORD_POLICY.MAX_LENGTH) {
    errors.push(createApiErrorItem(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Password maksimal ' + AUTH_PASSWORD_POLICY.MAX_LENGTH + ' karakter.',
      field
    ));
  }

  return createValidationResult(errors, errors.length === 0);
}

/**
 * Menghitung hash SHA-256 salted (lowercase hex 64 karakter) yang kompatibel penuh
 * dengan computeSaltedSha256Hex_() pada DB_Initializer.gs.
 *
 * @param {string} password Password plaintext sementara.
 * @param {string} salt Salt unik akun.
 * @return {string} Digest SHA-256 hex lowercase.
 */
function computePasswordHash(password, salt) {
  if (typeof password !== 'string' || password.length === 0) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Password wajib berupa teks non-kosong untuk proses hashing.',
      'password'
    );
  }
  if (typeof salt !== 'string' || salt.length === 0) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Salt wajib berupa teks non-kosong untuk proses hashing.',
      'password_salt'
    );
  }

  if (typeof computeSaltedSha256Hex_ === 'function') {
    return String(computeSaltedSha256Hex_(password, salt)).toLowerCase();
  }

  if (typeof Utilities === 'undefined' || !Utilities || typeof Utilities.computeDigest !== 'function') {
    throw createApiException(
      API_ERROR_CODES.INTERNAL_ERROR,
      'Layanan Utilities.computeDigest tidak tersedia pada runtime saat ini.',
      null
    );
  }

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
 * Membuat pasangan kredensial hash + salt siap simpan ke sheet USERS.
 * Tidak mengembalikan plaintext password.
 *
 * @param {string} rawPassword Password baru yang akan di-hash.
 * @return {{password_hash: string, password_salt: string, algorithm: string}}
 */
function createPasswordCredential(rawPassword) {
  var check = validatePasswordStrength(rawPassword, 'password');
  if (!check.valid) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      check.errors[0] ? check.errors[0].message : 'Password tidak memenuhi kebijakan.',
      'password',
      check.errors
    );
  }

  var salt = generatePasswordSalt();
  var hash = computePasswordHash(rawPassword, salt);
  return {
    password_hash: hash,
    password_salt: salt,
    algorithm: AUTH_PASSWORD_POLICY.HASH_ALGORITHM
  };
}

/**
 * Memverifikasi password terhadap hash & salt tersimpan menggunakan perbandingan waktu konstan.
 *
 * @param {*} plainPassword Password kandidat.
 * @param {*} expectedHash Digest SHA-256 hex 64 karakter tersimpan.
 * @param {*} salt Salt tersimpan.
 * @return {boolean} True jika cocok, false untuk segala ketidaksesuaian/input tidak valid.
 */
function verifyPasswordAgainstHash(plainPassword, expectedHash, salt) {
  if (typeof plainPassword !== 'string' || plainPassword.length === 0) {
    return false;
  }
  if (typeof expectedHash !== 'string' || !AUTH_SHA256_HEX_PATTERN_.test(expectedHash.trim())) {
    return false;
  }
  if (typeof salt !== 'string' || salt.length === 0) {
    return false;
  }

  var actualHash = computePasswordHash(plainPassword, salt);
  return constantTimeEquals_(actualHash.toLowerCase(), expectedHash.trim().toLowerCase());
}

/**
 * Menormalisasi record mentah sheet USERS menjadi objek identitas aman tanpa kolom sensitif.
 *
 * @param {?Object} rawUser Record mentah dari USERS.
 * @return {?Object} Objek identitas aman atau null bila input tidak valid.
 */
function sanitizeUserIdentity(rawUser) {
  if (!rawUser || typeof rawUser !== 'object' || Array.isArray(rawUser)) {
    return null;
  }

  var clean = stripSensitiveDbFields(APP_SHEET_NAMES.USERS, rawUser);
  if (!clean) {
    return null;
  }

  var roleCode = String(clean.role_code || '').trim().toUpperCase();
  var rawTeamCode = String(clean.team_code || '').trim().toUpperCase();
  var teamCode = rawTeamCode || (Object.prototype.hasOwnProperty.call(APP_ROLE_TO_TEAM_MAP, roleCode)
    ? APP_ROLE_TO_TEAM_MAP[roleCode]
    : '');
  var status = String(clean.status || '').trim().toUpperCase();

  return {
    userId: String(clean.user_id || '').trim(),
    username: String(clean.username || '').trim().toLowerCase(),
    nama: String(clean.nama || '').trim(),
    email: String(clean.email || '').trim().toLowerCase(),
    roleCode: roleCode,
    teamCode: teamCode,
    status: status,
    isActive: status === APP_USER_STATUS.AKTIF,
    lastLoginAt: clean.last_login_at || '',
    version: (typeof clean.version === 'number' && isFinite(clean.version)) ? clean.version : 1
  };
}

/**
 * Mencari identitas pengguna aman berdasarkan username (case-insensitive & trimmed).
 *
 * @param {*} username Username target.
 * @return {?Object} Identitas aman atau null bila format tidak valid/tidak ditemukan.
 */
function findUserByUsername(username) {
  var check = validateUsername(username, 'username');
  if (!check.valid) {
    return null;
  }
  var record = findUserRecordByUsername_(check.value);
  return record ? sanitizeUserIdentity(record) : null;
}

/**
 * Mencari identitas pengguna aman berdasarkan user_id.
 *
 * @param {*} userId ID pengguna target.
 * @return {?Object} Identitas aman atau null bila tidak ditemukan/tidak valid.
 */
function findUserById(userId) {
  if (typeof userId !== 'string' || !userId.trim()) {
    return null;
  }
  var record = dbFindById(APP_SHEET_NAMES.USERS, userId.trim(), {
    stripSensitive: true,
    useCache: false
  });
  return record ? sanitizeUserIdentity(record) : null;
}

/**
 * Mencari identitas pengguna aman berdasarkan email (case-insensitive).
 * Gagal tertutup (INTERNAL_ERROR) jika terdeteksi duplikasi email.
 *
 * @param {*} email Alamat email target.
 * @return {?Object} Identitas aman atau null bila format tidak valid/tidak ditemukan.
 */
function findUserByEmail(email) {
  var check = validateEmail(email, true, 'email');
  if (!check.valid) {
    return null;
  }
  var matches = dbFindByField(APP_SHEET_NAMES.USERS, 'email', check.value, {
    caseInsensitive: true,
    stripSensitive: true,
    useCache: false
  });
  if (matches.length > 1) {
    throw createApiException(
      API_ERROR_CODES.INTERNAL_ERROR,
      'Integritas data pengguna bermasalah: ditemukan duplikasi email.',
      'email'
    );
  }
  return matches.length === 1 ? sanitizeUserIdentity(matches[0]) : null;
}

/**
 * Memastikan akun pengguna ada dan berstatus AKTIF.
 *
 * @param {?Object} userIdentity Objek identitas hasil sanitizeUserIdentity().
 * @return {boolean} True jika akun aktif.
 */
function assertUserAccountActive(userIdentity) {
  if (!userIdentity || typeof userIdentity !== 'object') {
    throw createApiException(
      API_ERROR_CODES.AUTH_INVALID_CREDENTIALS,
      'Username atau password salah.',
      null
    );
  }
  if (userIdentity.status !== APP_USER_STATUS.AKTIF) {
    throw createApiException(
      API_ERROR_CODES.AUTH_USER_INACTIVE,
      'Akun pengguna berstatus NONAKTIF. Hubungi Super Admin atau Admin.',
      'username'
    );
  }
  return true;
}

/**
 * Pintu masuk utama identifikasi akun pengguna melalui provider aktif atau yang diminta.
 *
 * @param {Object} credentials Kredensial pengguna (untuk SHEET_PROVISIONAL: { username, password }).
 * @param {Object=} options { providerMode?: string }.
 * @return {{authenticated: boolean, provider: string, user: Object, role: Object, identifiedAt: string}}
 */
function identifyUser(credentials, options) {
  ensureDefaultAuthProviders_();
  var opts = (options && typeof options === 'object') ? options : {};
  var mode = (typeof opts.providerMode === 'string' && opts.providerMode.trim())
    ? opts.providerMode.trim().toUpperCase()
    : getActiveAuthProviderMode();

  if (!Object.prototype.hasOwnProperty.call(AUTH_IDENTITY_PROVIDER_REGISTRY_, mode)) {
    throw createApiException(
      API_ERROR_CODES.INTERNAL_ERROR,
      'Provider autentikasi tidak terdaftar: ' + mode,
      'authProviderMode'
    );
  }

  var provider = AUTH_IDENTITY_PROVIDER_REGISTRY_[mode];
  return provider.identify(credentials, opts);
}

/**
 * Memverifikasi ulang status akun dan role terkini berdasarkan user_id (tanpa password).
 * Digunakan oleh lapisan sesi (Modul 3.2) untuk memastikan akun yang masih memegang token
 * belum dinonaktifkan atau diubah perannya.
 *
 * @param {*} userId ID pengguna.
 * @return {{valid: boolean, user: Object, role: Object}}
 */
function reverifyUserIdentityById(userId) {
  if (typeof userId !== 'string' || !userId.trim()) {
    throw createApiException(
      API_ERROR_CODES.AUTH_UNAUTHENTICATED,
      'Identitas pengguna tidak valid.',
      'userId'
    );
  }

  var rawRecord = dbFindById(APP_SHEET_NAMES.USERS, userId.trim(), {
    stripSensitive: true,
    useCache: false
  });
  if (!rawRecord) {
    throw createApiException(
      API_ERROR_CODES.AUTH_UNAUTHENTICATED,
      'Akun pengguna tidak ditemukan.',
      'userId'
    );
  }

  var sanitized = sanitizeUserIdentity(rawRecord);
  assertUserAccountActive(sanitized);
  var roleMeta = resolveUserRoleMetadata_(sanitized.roleCode);

  return {
    valid: true,
    user: sanitized,
    role: roleMeta
  };
}

/**
 * Memastikan provider bawaan (SHEET_PROVISIONAL dan stub fail-closed WORKSPACE_SSO) terdaftar.
 */
function ensureDefaultAuthProviders_() {
  if (AUTH_IDENTITY_PROVIDERS_INITIALIZED_) {
    return;
  }
  AUTH_IDENTITY_PROVIDERS_INITIALIZED_ = true;

  registerAuthIdentityProviderInternal_(AUTH_IDENTITY_PROVIDERS.SHEET_PROVISIONAL, {
    description: 'Provisional Sheet-Based Authentication (USERS + SHA-256 salted hash, ADR-011).',
    identify: function (credentials) {
      return identifyWithSheetProvider_(credentials);
    }
  });

  registerAuthIdentityProviderInternal_(AUTH_IDENTITY_PROVIDERS.WORKSPACE_SSO, {
    description: 'Adapter stub Google Workspace SSO (menunggu konfirmasi OPEN-03-PROD).',
    identify: function () {
      throw createApiException(
        API_ERROR_CODES.INTERNAL_ERROR,
        'Provider autentikasi WORKSPACE_SSO belum diaktifkan (menunggu konfirmasi OPEN-03-PROD).',
        'authProviderMode'
      );
    }
  });
}

/**
 * Validasi dan penyimpanan provider identitas ke registry internal.
 *
 * @param {string} providerName Nama provider.
 * @param {Object} providerImpl Implementasi provider.
 * @return {{name: string, description: string}}
 */
function registerAuthIdentityProviderInternal_(providerName, providerImpl) {
  var normalized = (typeof providerName === 'string') ? providerName.trim().toUpperCase() : '';
  if (!AUTH_PROVIDER_NAME_PATTERN_.test(normalized)) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Nama provider autentikasi tidak valid.',
      'providerName'
    );
  }
  if (!providerImpl || typeof providerImpl !== 'object' || typeof providerImpl.identify !== 'function') {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Provider autentikasi wajib memiliki fungsi identify().',
      'providerImpl'
    );
  }

  var description = (typeof providerImpl.description === 'string') ? providerImpl.description.trim() : '';
  AUTH_IDENTITY_PROVIDER_REGISTRY_[normalized] = {
    name: normalized,
    description: description,
    identify: providerImpl.identify
  };

  return {
    name: normalized,
    description: description
  };
}

/**
 * Implementasi identifikasi akun untuk provider SHEET_PROVISIONAL (ADR-011).
 * Urutan verifikasi sesuai docs/PERMISSIONS.md Bagian 2.1:
 *   1. Validasi bentuk kredensial (username valid & password non-kosong).
 *   2. Cari username di USERS (tidak ditemukan -> AUTH_INVALID_CREDENTIALS).
 *   3. Periksa status akun (NONAKTIF -> AUTH_USER_INACTIVE).
 *   4. Verifikasi SHA-256 salted hash (gagal -> AUTH_INVALID_CREDENTIALS).
 *   5. Muat & validasi metadata role dari ROLES.
 *
 * @param {Object} credentials { username, password }.
 * @return {{authenticated: boolean, provider: string, user: Object, role: Object, identifiedAt: string}}
 */
function identifyWithSheetProvider_(credentials) {
  if (!credentials || typeof credentials !== 'object' || Array.isArray(credentials)) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Kredensial login harus berupa objek.',
      null
    );
  }

  if (typeof credentials.username !== 'string' || credentials.username.trim().length === 0) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Username wajib diisi.',
      'username'
    );
  }

  var usernameCheck = validateUsername(credentials.username, 'username');
  if (!usernameCheck.valid) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      usernameCheck.errors[0] ? usernameCheck.errors[0].message : 'Format username tidak valid.',
      'username',
      usernameCheck.errors
    );
  }

  if (typeof credentials.password !== 'string' || credentials.password.length === 0) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Password wajib diisi.',
      'password'
    );
  }

  var rawUser = findUserRecordByUsername_(usernameCheck.value);
  if (!rawUser) {
    throw createApiException(
      API_ERROR_CODES.AUTH_INVALID_CREDENTIALS,
      'Username atau password salah.',
      null
    );
  }

  var sanitized = sanitizeUserIdentity(rawUser);
  assertUserAccountActive(sanitized);

  var isPasswordValid = verifyPasswordAgainstHash(
    credentials.password,
    rawUser.password_hash,
    rawUser.password_salt
  );
  if (!isPasswordValid) {
    throw createApiException(
      API_ERROR_CODES.AUTH_INVALID_CREDENTIALS,
      'Username atau password salah.',
      null
    );
  }

  var roleMeta = resolveUserRoleMetadata_(sanitized.roleCode);
  return {
    authenticated: true,
    provider: AUTH_IDENTITY_PROVIDERS.SHEET_PROVISIONAL,
    user: sanitized,
    role: roleMeta,
    identifiedAt: getWibTimestamp()
  };
}

/**
 * Mengambil satu record mentah USERS (termasuk hash/salt internal) berdasarkan username.
 * Gagal tertutup (INTERNAL_ERROR) jika terdeteksi duplikasi username.
 *
 * @param {string} normalizedUsername Username tervalidasi lowercase.
 * @return {?Object} Record mentah USERS atau null.
 */
function findUserRecordByUsername_(normalizedUsername) {
  var matches = dbFindByField(APP_SHEET_NAMES.USERS, 'username', normalizedUsername, {
    caseInsensitive: true,
    stripSensitive: false,
    useCache: false
  });
  if (matches.length > 1) {
    throw createApiException(
      API_ERROR_CODES.INTERNAL_ERROR,
      'Integritas data pengguna bermasalah: ditemukan duplikasi username.',
      'username'
    );
  }
  return matches.length === 1 ? matches[0] : null;
}

/**
 * Memuat dan memvalidasi metadata role resmi dari tabel referensi ROLES.
 *
 * @param {string} roleCode Kode role huruf besar.
 * @return {{roleCode: string, roleName: string, teamCode: string, isVerifier: boolean, isActive: boolean}}
 */
function resolveUserRoleMetadata_(roleCode) {
  var normalizedRole = (typeof roleCode === 'string') ? roleCode.trim().toUpperCase() : '';
  if (!normalizedRole || !Object.prototype.hasOwnProperty.call(APP_ROLES, normalizedRole)) {
    throw createApiException(
      API_ERROR_CODES.INTERNAL_ERROR,
      'Role pengguna tidak dikenali pada konfigurasi sistem.',
      'roleCode'
    );
  }

  var rolesTable = dbGetReferenceTable(APP_SHEET_NAMES.ROLES);
  var matchedRole = null;
  for (var i = 0; i < rolesTable.length; i++) {
    var row = rolesTable[i];
    if (String(row.role_code || '').trim().toUpperCase() === normalizedRole) {
      matchedRole = row;
      break;
    }
  }

  if (matchedRole) {
    if (matchedRole.is_active === false) {
      throw createApiException(
        API_ERROR_CODES.AUTH_USER_INACTIVE,
        'Role akun pengguna sedang nonaktif.',
        'roleCode'
      );
    }
    return {
      roleCode: normalizedRole,
      roleName: String(matchedRole.role_name || normalizedRole).trim(),
      teamCode: String(matchedRole.team_code || '').trim().toUpperCase(),
      isVerifier: matchedRole.is_verifier === true,
      isActive: true
    };
  }

  if (rolesTable.length === 0) {
    var mappedTeam = Object.prototype.hasOwnProperty.call(APP_ROLE_TO_TEAM_MAP, normalizedRole)
      ? APP_ROLE_TO_TEAM_MAP[normalizedRole]
      : '';
    return {
      roleCode: normalizedRole,
      roleName: normalizedRole,
      teamCode: mappedTeam,
      isVerifier: Boolean(mappedTeam),
      isActive: true
    };
  }

  throw createApiException(
    API_ERROR_CODES.INTERNAL_ERROR,
    'Metadata role pengguna tidak ditemukan pada tabel ROLES.',
    'roleCode'
  );
}

/**
 * Perbandingan dua string dalam waktu konstan (mencegah timing side-channel dasar).
 *
 * @param {string} a String pertama.
 * @param {string} b String kedua.
 * @return {boolean} True jika kedua string identik.
 */
function constantTimeEquals_(a, b) {
  var strA = String(a);
  var strB = String(b);
  var maxLen = Math.max(strA.length, strB.length);
  var diff = strA.length ^ strB.length;

  for (var i = 0; i < maxLen; i++) {
    var codeA = i < strA.length ? strA.charCodeAt(i) : 0;
    var codeB = i < strB.length ? strB.charCodeAt(i) : 0;
    diff |= codeA ^ codeB;
  }

  return diff === 0;
}
