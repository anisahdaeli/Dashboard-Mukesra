/**
 * @fileoverview Validasi skema menyeluruh, penyelarasan kolom/format non-destruktif,
 * dan eksekutor migrasi terversi yang idempotent untuk database DB_MUKESRA.
 *
 * Fase 2 — Database Foundation · Modul 2.5 (Database migration dan validasi skema)
 * Pemilik: Agent 01 — Database Engineer
 *
 * Prinsip arsitektur & keamanan:
 * - Non-destruktif: tidak pernah menghapus sheet, kolom, atau baris data eksisting.
 * - 100% operasi batch (getValues / setValues / setNumberFormat); nol akses sel tunggal.
 * - Seluruh operasi tulis dilindungi withDbScriptLock() (re-entrant ScriptLock).
 * - Tidak membocorkan raw DB_SPREADSHEET_ID maupun DRIVE_ROOT_FOLDER_ID pada laporan diagnostik.
 * - Menandai kolom password plaintext pada USERS sebagai pelanggaran keamanan (securityIssues).
 */

/** @const {Object<string, string>} */
var DB_MIGRATION_CONFIG_KEYS = Object.freeze({
  SCHEMA_VERSION: 'DB_SCHEMA_VERSION',
  HISTORY_JSON: 'DB_MIGRATION_HISTORY_JSON'
});

/** @const {RegExp} */
var DB_MIGRATION_ID_PATTERN_ = /^[A-Za-z0-9._-]{3,80}$/;

/** @const {Object<string, number>} */
var DB_REFERENCE_MIN_COUNTS_ = Object.freeze({
  ROLES: 9,
  DOCUMENT_TYPES: 8,
  STATUS_REFERENCE: 24,
  CONFIG: 7
});

/** @type {Array<Object>} */
var DB_MIGRATION_REGISTRY_ = [];
/** @type {boolean} */
var DB_MIGRATIONS_INITIALIZED_ = false;

/**
 * Mendaftarkan satu definisi migrasi database ke registry terversi.
 *
 * @param {Object} migrationDef { id, targetSchemaVersion, description, up, override? }.
 * @return {Object} Metadata migrasi yang terdaftar (tanpa mengekspos fungsi up).
 */
function registerDbMigration(migrationDef) {
  ensureDefaultMigrationsRegistered_();
  return registerDbMigrationInternal_(migrationDef);
}

/**
 * Mengembalikan daftar metadata seluruh migrasi yang terdaftar (tanpa fungsi up).
 *
 * @return {Array<{id: string, targetSchemaVersion: string, description: string}>}
 */
function listRegisteredDbMigrations() {
  ensureDefaultMigrationsRegistered_();
  return DB_MIGRATION_REGISTRY_.map(function (mig) {
    return {
      id: mig.id,
      targetSchemaVersion: mig.targetSchemaVersion,
      description: mig.description
    };
  });
}

/**
 * Mereset registry migrasi untuk isolasi pengujian lokal.
 */
function resetDbMigrationsForTest_() {
  DB_MIGRATION_REGISTRY_ = [];
  DB_MIGRATIONS_INITIALIZED_ = false;
}

/**
 * Membaca status versi skema dan riwayat migrasi dari sheet CONFIG secara read-only.
 *
 * @param {Object=} options { spreadsheet? }.
 * @return {Object} Status migrasi saat ini.
 */
function getDbMigrationState(options) {
  ensureDefaultMigrationsRegistered_();
  var opts = (options && typeof options === 'object') ? options : {};
  var spreadsheet = resolveMigrationSpreadsheet_(opts.spreadsheet);

  var recordedVersion = readMigrationConfigValue_(spreadsheet, DB_MIGRATION_CONFIG_KEYS.SCHEMA_VERSION, Boolean(opts.spreadsheet));
  var rawHistory = readMigrationConfigValue_(spreadsheet, DB_MIGRATION_CONFIG_KEYS.HISTORY_JSON, Boolean(opts.spreadsheet));
  var appliedMigrations = parseMigrationHistorySafe_(rawHistory);
  var appliedIds = [];
  var appliedSet = {};

  for (var i = 0; i < appliedMigrations.length; i++) {
    var entry = appliedMigrations[i];
    if (entry && typeof entry.id === 'string' && entry.id && !appliedSet[entry.id]) {
      appliedSet[entry.id] = true;
      appliedIds.push(entry.id);
    }
  }

  var pendingIds = [];
  for (var j = 0; j < DB_MIGRATION_REGISTRY_.length; j++) {
    var migId = DB_MIGRATION_REGISTRY_[j].id;
    if (!appliedSet[migId]) {
      pendingIds.push(migId);
    }
  }

  return {
    recordedSchemaVersion: recordedVersion || null,
    expectedSchemaVersion: DB_CONFIG_CONSTANTS.SCHEMA_VERSION,
    appliedMigrations: appliedMigrations,
    appliedMigrationIds: appliedIds,
    pendingMigrationIds: pendingIds
  };
}

/**
 * Memvalidasi skema satu sheet resmi secara read-only.
 *
 * @param {string} sheetName Nama salah satu dari 17 sheet resmi.
 * @param {Object=} options { spreadsheet? }.
 * @return {Object} Laporan validasi sheet.
 */
function validateSheetSchema(sheetName, options) {
  if (!isKnownDbSheet(sheetName)) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Nama sheet tidak terdaftar pada skema resmi DB_MUKESRA: ' + String(sheetName),
      'sheetName'
    );
  }

  var opts = (options && typeof options === 'object') ? options : {};
  var spreadsheet = resolveMigrationSpreadsheet_(opts.spreadsheet);
  var schema = getDbSheetSchema(sheetName);
  var sheet = spreadsheet.getSheetByName(sheetName);

  if (!sheet) {
    return {
      sheetName: sheetName,
      exists: false,
      valid: false,
      rowCount: 0,
      headerFrozen: false,
      headerCheck: {
        valid: false,
        sheetName: sheetName,
        missingColumns: getDbSheetHeaders(sheetName),
        extraColumns: [],
        orderMismatches: []
      },
      plainTextIssues: [],
      securityIssues: []
    };
  }

  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  var actualHeaders = [];
  if (lastCol > 0 && lastRow >= 1) {
    actualHeaders = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  }

  var headerCheck = validateSheetHeadersAgainstSchema(sheetName, actualHeaders);
  var frozenRows = typeof sheet.getFrozenRows === 'function' ? sheet.getFrozenRows() : 0;
  var headerFrozen = frozenRows >= 1;
  var plainTextIssues = detectPlainTextFormatIssues_(sheet, sheetName, actualHeaders, lastRow);
  var securityIssues = detectSheetSecurityIssues_(sheetName, actualHeaders);

  var valid = headerCheck.valid
    && headerFrozen
    && plainTextIssues.length === 0
    && securityIssues.length === 0;

  return {
    sheetName: sheetName,
    exists: true,
    valid: valid,
    rowCount: Math.max(0, lastRow - 1),
    headerFrozen: headerFrozen,
    headerCheck: headerCheck,
    plainTextIssues: plainTextIssues,
    securityIssues: securityIssues
  };
}

/**
 * Memvalidasi kelengkapan dan integritas skema seluruh 17 sheet secara read-only.
 *
 * @param {Object=} options { spreadsheet?, checkReferenceSeeds?: boolean (default true) }.
 * @return {Object} Laporan validasi database lengkap.
 */
function validateDatabaseSchema(options) {
  var opts = (options && typeof options === 'object') ? options : {};
  var spreadsheet = resolveMigrationSpreadsheet_(opts.spreadsheet);
  var checkSeeds = opts.checkReferenceSeeds !== false;
  var schemas = getAllDbSheetSchemas();

  var sheetReports = [];
  var missingSheets = [];
  var unfrozenHeaderSheets = [];
  var headerIssues = [];
  var plainTextIssues = [];
  var securityIssues = [];
  var rowCountsBySheet = {};

  for (var i = 0; i < schemas.length; i++) {
    var report = validateSheetSchema(schemas[i].name, { spreadsheet: spreadsheet });
    sheetReports.push(report);
    rowCountsBySheet[report.sheetName] = report.rowCount;

    if (!report.exists) {
      missingSheets.push(report.sheetName);
      continue;
    }

    if (!report.headerFrozen) {
      unfrozenHeaderSheets.push(report.sheetName);
    }
    if (!report.headerCheck.valid) {
      headerIssues.push(report.headerCheck);
    }
    if (report.plainTextIssues.length > 0) {
      plainTextIssues.push({
        sheetName: report.sheetName,
        issues: report.plainTextIssues
      });
    }
    if (report.securityIssues.length > 0) {
      securityIssues.push({
        sheetName: report.sheetName,
        issues: report.securityIssues
      });
    }
  }

  var referenceWarnings = [];
  if (checkSeeds) {
    var refNames = Object.keys(DB_REFERENCE_MIN_COUNTS_);
    for (var r = 0; r < refNames.length; r++) {
      var refSheet = refNames[r];
      var expectedMin = DB_REFERENCE_MIN_COUNTS_[refSheet];
      var actualCount = rowCountsBySheet[refSheet] || 0;
      if (actualCount < expectedMin) {
        referenceWarnings.push({
          sheetName: refSheet,
          expectedMinRows: expectedMin,
          actualRows: actualCount,
          message: 'Jumlah baris referensi ' + refSheet + ' (' + actualCount + ') kurang dari baseline (' + expectedMin + ').'
        });
      }
    }
  }

  var migrationState = getDbMigrationState({ spreadsheet: spreadsheet });
  var valid = missingSheets.length === 0
    && headerIssues.length === 0
    && plainTextIssues.length === 0
    && securityIssues.length === 0;

  return {
    valid: valid,
    expectedSheetCount: schemas.length,
    existingSheetCount: schemas.length - missingSheets.length,
    missingSheets: missingSheets,
    unfrozenHeaderSheets: unfrozenHeaderSheets,
    headerIssues: headerIssues,
    plainTextIssues: plainTextIssues,
    securityIssues: securityIssues,
    referenceWarnings: referenceWarnings,
    rowCountsBySheet: rowCountsBySheet,
    recordedSchemaVersion: migrationState.recordedSchemaVersion,
    expectedSchemaVersion: migrationState.expectedSchemaVersion,
    appliedMigrationIds: migrationState.appliedMigrationIds,
    pendingMigrationIds: migrationState.pendingMigrationIds,
    sheetReports: sheetReports
  };
}

/**
 * Mengembalikan laporan diagnostik kesehatan database tanpa membocorkan raw ID rahasia.
 *
 * @param {Object=} options { spreadsheet?, checkReferenceSeeds?: boolean }.
 * @return {Object} Ringkasan kesehatan database.
 */
function getDatabaseHealthReport(options) {
  var opts = (options && typeof options === 'object') ? options : {};
  var config = getDbConfig();
  var validation = validateDatabaseSchema({
    spreadsheet: opts.spreadsheet,
    checkReferenceSeeds: opts.checkReferenceSeeds !== false
  });

  return {
    healthy: validation.valid,
    env: config.env,
    databaseName: config.databaseName,
    schemaVersion: config.schemaVersion,
    recordedSchemaVersion: validation.recordedSchemaVersion,
    expectedSheetCount: config.expectedSheetCount,
    existingSheetCount: validation.existingSheetCount,
    missingSheets: validation.missingSheets,
    unfrozenHeaderSheets: validation.unfrozenHeaderSheets,
    headerIssueCount: validation.headerIssues.length,
    plainTextIssueCount: validation.plainTextIssues.length,
    securityIssueCount: validation.securityIssues.length,
    referenceWarningCount: validation.referenceWarnings.length,
    appliedMigrationIds: validation.appliedMigrationIds,
    pendingMigrationIds: validation.pendingMigrationIds,
    rowCountsBySheet: validation.rowCountsBySheet,
    checkedAt: getWibTimestamp()
  };
}

/**
 * Menyelaraskan sheet yang belum ada, kolom yang hilang (append kanan saja),
 * freeze baris 1, dan format Plain Text ('@') secara non-destruktif.
 *
 * @param {Object=} options { spreadsheet?, dryRun?: boolean (default false) }.
 * @return {Object} Ringkasan rencana (dryRun) atau perubahan yang diterapkan.
 */
function alignMissingSchemaColumns(options) {
  var opts = (options && typeof options === 'object') ? options : {};
  var dryRun = opts.dryRun === true;

  if (dryRun) {
    return executeAlignmentInternal_(resolveMigrationSpreadsheet_(opts.spreadsheet), true);
  }

  return withDbScriptLock(function () {
    var spreadsheet = resolveMigrationSpreadsheet_(opts.spreadsheet);
    return executeAlignmentInternal_(spreadsheet, false);
  });
}

/**
 * Menjalankan seluruh migrasi yang belum tercatat di CONFIG secara berurutan dan idempotent.
 *
 * @param {Object=} options { spreadsheet?, dryRun?: boolean (default false), actorUsername?: string }.
 * @return {Object} Ringkasan hasil migrasi.
 */
function runPendingMigrations(options) {
  ensureDefaultMigrationsRegistered_();
  var opts = (options && typeof options === 'object') ? options : {};
  var dryRun = opts.dryRun === true;
  var actor = (typeof opts.actorUsername === 'string' && opts.actorUsername.trim())
    ? opts.actorUsername.trim()
    : 'SYSTEM_MIGRATION';
  var env = getAppEnvironment();
  var databaseName = getDbDatabaseName(env);
  var useCustomSpreadsheet = Boolean(opts.spreadsheet);

  if (dryRun) {
    var previewSpreadsheet = resolveMigrationSpreadsheet_(opts.spreadsheet);
    var previewState = getDbMigrationState({ spreadsheet: previewSpreadsheet });
    var pendingMeta = [];
    for (var p = 0; p < DB_MIGRATION_REGISTRY_.length; p++) {
      var cand = DB_MIGRATION_REGISTRY_[p];
      if (previewState.appliedMigrationIds.indexOf(cand.id) === -1) {
        pendingMeta.push({
          id: cand.id,
          targetSchemaVersion: cand.targetSchemaVersion,
          description: cand.description
        });
      }
    }
    return {
      dryRun: true,
      env: env,
      databaseName: databaseName,
      recordedSchemaVersion: previewState.recordedSchemaVersion,
      pendingMigrations: pendingMeta,
      alignmentPreview: executeAlignmentInternal_(previewSpreadsheet, true),
      executedMigrations: [],
      skippedMigrationIds: previewState.appliedMigrationIds.slice()
    };
  }

  return withDbScriptLock(function () {
    var spreadsheet = resolveMigrationSpreadsheet_(opts.spreadsheet);
    if (!spreadsheet.getSheetByName('CONFIG')) {
      ensureAllDbSheets(spreadsheet);
    }

    var state = getDbMigrationState({ spreadsheet: spreadsheet });
    var history = state.appliedMigrations.slice();
    var appliedSet = {};
    for (var s = 0; s < state.appliedMigrationIds.length; s++) {
      appliedSet[state.appliedMigrationIds[s]] = true;
    }

    var executedMigrations = [];
    var skippedMigrationIds = [];
    var currentRecordedVersion = state.recordedSchemaVersion;
    var runTimestamp = getWibTimestamp();

    for (var i = 0; i < DB_MIGRATION_REGISTRY_.length; i++) {
      var migration = DB_MIGRATION_REGISTRY_[i];
      if (appliedSet[migration.id]) {
        skippedMigrationIds.push(migration.id);
        continue;
      }

      var resultSummary = null;
      try {
        resultSummary = migration.up({
          spreadsheet: spreadsheet,
          env: env,
          actorUsername: actor,
          timestamp: runTimestamp
        });
      } catch (err) {
        if (err && err.isApiError === true) {
          throw err;
        }
        var rawMsg = (err && err.message) ? err.message : String(err);
        throw createApiException(
          API_ERROR_CODES.INTERNAL_ERROR,
          'Migrasi gagal pada ' + migration.id + ': ' + rawMsg,
          null
        );
      }

      var appliedAt = getWibTimestamp();
      var entry = {
        id: migration.id,
        targetSchemaVersion: migration.targetSchemaVersion,
        description: migration.description,
        appliedAt: appliedAt,
        appliedBy: actor,
        status: 'APPLIED'
      };
      history.push(entry);
      appliedSet[migration.id] = true;
      currentRecordedVersion = migration.targetSchemaVersion;

      // Simpan state migrasi per langkah sukses agar kegagalan migrasi berikutnya tidak menghilangkan jejak sebelumnya.
      upsertMigrationConfigValue_(
        spreadsheet,
        DB_MIGRATION_CONFIG_KEYS.HISTORY_JSON,
        JSON.stringify(history),
        'Riwayat eksekusi migrasi skema DB_MUKESRA (JSON).',
        actor,
        appliedAt,
        useCustomSpreadsheet
      );
      upsertMigrationConfigValue_(
        spreadsheet,
        DB_MIGRATION_CONFIG_KEYS.SCHEMA_VERSION,
        currentRecordedVersion,
        'Versi skema aktif DB_MUKESRA yang terakhir diterapkan.',
        actor,
        appliedAt,
        useCustomSpreadsheet
      );

      executedMigrations.push({
        id: migration.id,
        targetSchemaVersion: migration.targetSchemaVersion,
        appliedAt: appliedAt,
        summary: resultSummary
      });
    }

    var postValidation = validateDatabaseSchema({ spreadsheet: spreadsheet });
    return {
      dryRun: false,
      env: env,
      databaseName: databaseName,
      executedMigrations: executedMigrations,
      skippedMigrationIds: skippedMigrationIds,
      recordedSchemaVersion: currentRecordedVersion,
      postValidation: postValidation,
      timestamp: getWibTimestamp()
    };
  });
}

/**
 * Mendaftarkan migrasi baseline v1.0.0 bila registry belum diinisialisasi.
 */
function ensureDefaultMigrationsRegistered_() {
  if (DB_MIGRATIONS_INITIALIZED_) {
    return;
  }
  DB_MIGRATIONS_INITIALIZED_ = true;

  registerDbMigrationInternal_({
    id: '20261223_001_baseline_schema_v1_0_0',
    targetSchemaVersion: DB_CONFIG_CONSTANTS.SCHEMA_VERSION,
    description: 'Baseline validasi & penyelarasan 17 sheet DB_MUKESRA v1.0.0 (sheet, header, freeze baris 1, dan format Plain Text @).',
    up: function (ctx) {
      return alignMissingSchemaColumns({
        spreadsheet: ctx.spreadsheet,
        dryRun: false
      });
    }
  });
}

/**
 * @param {Object} migrationDef Definisi migrasi.
 * @return {Object} Metadata migrasi.
 */
function registerDbMigrationInternal_(migrationDef) {
  if (!migrationDef || typeof migrationDef !== 'object' || Array.isArray(migrationDef)) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Definisi migrasi wajib berupa objek.',
      'migrationDef'
    );
  }

  var id = (typeof migrationDef.id === 'string') ? migrationDef.id.trim() : '';
  if (!id || !DB_MIGRATION_ID_PATTERN_.test(id)) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'ID migrasi tidak valid (gunakan 3-80 karakter alfanumerik, titik, garis bawah, atau tanda hubung).',
      'id'
    );
  }

  var targetSchemaVersion = (typeof migrationDef.targetSchemaVersion === 'string')
    ? migrationDef.targetSchemaVersion.trim()
    : '';
  if (!targetSchemaVersion) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'targetSchemaVersion wajib diisi.',
      'targetSchemaVersion'
    );
  }

  if (typeof migrationDef.up !== 'function') {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Migrasi wajib memiliki fungsi up().',
      'up'
    );
  }

  var description = (typeof migrationDef.description === 'string') ? migrationDef.description.trim() : '';
  var existingIdx = -1;
  for (var i = 0; i < DB_MIGRATION_REGISTRY_.length; i++) {
    if (DB_MIGRATION_REGISTRY_[i].id === id) {
      existingIdx = i;
      break;
    }
  }

  if (existingIdx !== -1 && migrationDef.override !== true) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'ID migrasi sudah terdaftar: ' + id,
      'id'
    );
  }

  var normalized = {
    id: id,
    targetSchemaVersion: targetSchemaVersion,
    description: description,
    up: migrationDef.up
  };

  if (existingIdx !== -1) {
    DB_MIGRATION_REGISTRY_[existingIdx] = normalized;
  } else {
    DB_MIGRATION_REGISTRY_.push(normalized);
  }

  return {
    id: normalized.id,
    targetSchemaVersion: normalized.targetSchemaVersion,
    description: normalized.description
  };
}

/**
 * Eksekusi internal penyelarasan skema non-destruktif (mendukung dryRun).
 *
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} spreadsheet Instance spreadsheet.
 * @param {boolean} dryRun True jika hanya simulasi read-only.
 * @return {Object} Ringkasan hasil penyelarasan.
 */
function executeAlignmentInternal_(spreadsheet, dryRun) {
  var schemas = getAllDbSheetSchemas();
  var createdSheets = [];
  var initializedHeaderSheets = [];
  var appendedColumns = [];
  var frozenHeaderSheets = [];
  var formattedPlainTextSheets = [];
  var manualReviewWarnings = [];

  for (var i = 0; i < schemas.length; i++) {
    var schema = schemas[i];
    var expectedHeaders = getDbSheetHeaders(schema.name);
    var sheet = spreadsheet.getSheetByName(schema.name);

    if (!sheet) {
      createdSheets.push(schema.name);
      if (!dryRun) {
        sheet = spreadsheet.insertSheet(schema.name);
        sheet.getRange(1, 1, 1, expectedHeaders.length).setValues([expectedHeaders]);
        if (typeof sheet.setFrozenRows === 'function') {
          sheet.setFrozenRows(1);
        }
        var newPlainIndexes = getDbPlainTextColumnIndexes(schema.name);
        if (newPlainIndexes.length > 0) {
          applyMigrationPlainTextByIndexes_(sheet, newPlainIndexes);
          formattedPlainTextSheets.push(schema.name);
        }
      } else if (getDbPlainTextColumns(schema.name).length > 0) {
        formattedPlainTextSheets.push(schema.name);
      }
      continue;
    }

    var lastRow = sheet.getLastRow();
    var lastCol = sheet.getLastColumn();
    var actualHeaders = [];
    if (lastCol > 0 && lastRow >= 1) {
      actualHeaders = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    }

    var isHeaderEmpty = isHeaderRowEmpty_(actualHeaders);
    var updatedHeaders = actualHeaders.slice();

    if (isHeaderEmpty) {
      initializedHeaderSheets.push(schema.name);
      updatedHeaders = expectedHeaders.slice();
      if (!dryRun) {
        sheet.getRange(1, 1, 1, expectedHeaders.length).setValues([expectedHeaders]);
      }
    } else {
      var check = validateSheetHeadersAgainstSchema(schema.name, actualHeaders);
      if (check.missingColumns.length > 0) {
        var startCol = findLastNonEmptyColumnIndex_(actualHeaders) + 1;
        appendedColumns.push({
          sheetName: schema.name,
          startCol: startCol,
          columns: check.missingColumns.slice()
        });
        if (!dryRun) {
          sheet.getRange(1, startCol, 1, check.missingColumns.length).setValues([check.missingColumns]);
        }
        for (var m = 0; m < check.missingColumns.length; m++) {
          updatedHeaders[startCol - 1 + m] = check.missingColumns[m];
        }
      }

      if (check.extraColumns.length > 0 || check.orderMismatches.length > 0) {
        manualReviewWarnings.push({
          sheetName: schema.name,
          extraColumns: check.extraColumns,
          orderMismatches: check.orderMismatches,
          message: 'Kolom ekstra atau perbedaan urutan terdeteksi; tidak diubah otomatis demi menjaga data eksisting.'
        });
      }
    }

    var frozenRows = typeof sheet.getFrozenRows === 'function' ? sheet.getFrozenRows() : 0;
    if (frozenRows < 1) {
      frozenHeaderSheets.push(schema.name);
      if (!dryRun && typeof sheet.setFrozenRows === 'function') {
        sheet.setFrozenRows(1);
      }
    }

    var plainTextCols = getDbPlainTextColumns(schema.name);
    if (plainTextCols.length > 0) {
      var targetIndexes = resolveColumnIndexesByHeader_(updatedHeaders, plainTextCols);
      if (targetIndexes.length > 0) {
        formattedPlainTextSheets.push(schema.name);
        if (!dryRun) {
          applyMigrationPlainTextByIndexes_(sheet, targetIndexes);
        }
      }
    }
  }

  return {
    dryRun: dryRun,
    createdSheets: createdSheets,
    initializedHeaderSheets: initializedHeaderSheets,
    appendedColumns: appendedColumns,
    frozenHeaderSheets: frozenHeaderSheets,
    formattedPlainTextSheets: formattedPlainTextSheets,
    manualReviewWarnings: manualReviewWarnings
  };
}

/**
 * Mendeteksi kolom TEXT/'@' yang belum diformat sebagai Plain Text ('@').
 *
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet Instance sheet.
 * @param {string} sheetName Nama sheet.
 * @param {Array<*>} actualHeaders Header baris 1 aktual.
 * @param {number} lastRow Baris terakhir sheet.
 * @return {Array<Object>} Daftar ketidaksesuaian format Plain Text.
 */
function detectPlainTextFormatIssues_(sheet, sheetName, actualHeaders, lastRow) {
  var plainCols = getDbPlainTextColumns(sheetName);
  if (plainCols.length === 0) {
    return [];
  }

  var issues = [];
  var sampleRow = lastRow >= 2 ? 2 : 1;
  for (var i = 0; i < plainCols.length; i++) {
    var colName = plainCols[i];
    var idx0 = findHeaderIndex_(actualHeaders, colName);
    if (idx0 === -1) {
      continue; // Sudah dilaporkan pada headerCheck.missingColumns
    }
    var range = sheet.getRange(sampleRow, idx0 + 1, 1, 1);
    if (range && typeof range.getNumberFormats === 'function') {
      var formats = range.getNumberFormats();
      var actualFmt = (formats && formats[0] && formats[0][0] !== undefined) ? String(formats[0][0]) : '';
      if (actualFmt !== DB_CONFIG_CONSTANTS.PLAIN_TEXT_NUMBER_FORMAT) {
        issues.push({
          column: colName,
          actualIndex: idx0 + 1,
          expectedFormat: DB_CONFIG_CONSTANTS.PLAIN_TEXT_NUMBER_FORMAT,
          actualFormat: actualFmt
        });
      }
    }
  }
  return issues;
}

/**
 * Mendeteksi pelanggaran keamanan skema (khususnya kolom password plaintext pada USERS).
 *
 * @param {string} sheetName Nama sheet.
 * @param {Array<*>} actualHeaders Header baris 1 aktual.
 * @return {Array<Object>} Daftar temuan keamanan.
 */
function detectSheetSecurityIssues_(sheetName, actualHeaders) {
  var issues = [];
  if (sheetName === 'USERS') {
    for (var i = 0; i < actualHeaders.length; i++) {
      var col = String(actualHeaders[i] == null ? '' : actualHeaders[i]).trim().toLowerCase();
      if (col === 'password') {
        issues.push({
          code: 'USERS_PLAINTEXT_PASSWORD_COLUMN',
          column: String(actualHeaders[i]),
          message: 'Sheet USERS dilarang memiliki kolom password plaintext; gunakan password_hash dan password_salt.'
        });
      }
    }
  }
  return issues;
}

/**
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} spreadsheet Instance spreadsheet.
 * @param {string} configKey Kunci CONFIG.
 * @param {boolean} forceSheetRead True bila menggunakan custom spreadsheet instance.
 * @return {string} Nilai config atau string kosong.
 */
function readMigrationConfigValue_(spreadsheet, configKey, forceSheetRead) {
  var sheet = spreadsheet.getSheetByName('CONFIG');
  if (!sheet) {
    return '';
  }

  if (!forceSheetRead && typeof dbFindById === 'function') {
    var rec = dbFindById('CONFIG', configKey, { useCache: false });
    return (rec && rec.config_value !== undefined && rec.config_value !== null)
      ? String(rec.config_value)
      : '';
  }

  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) {
    return '';
  }
  var headers = getDbSheetHeaders('CONFIG');
  var rows = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
  for (var i = 0; i < rows.length; i++) {
    var rowRec = deserializeRowToRecord('CONFIG', rows[i]);
    if (String(rowRec.config_key) === configKey) {
      return rowRec.config_value === undefined || rowRec.config_value === null
        ? ''
        : String(rowRec.config_value);
    }
  }
  return '';
}

/**
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} spreadsheet Instance spreadsheet.
 * @param {string} configKey Kunci CONFIG.
 * @param {string} configValue Nilai baru.
 * @param {string} description Deskripsi kunci.
 * @param {string} actor Pelaku pembaruan.
 * @param {string} timestamp Timestamp WIB.
 * @param {boolean} forceSheetWrite True bila menggunakan custom spreadsheet instance.
 */
function upsertMigrationConfigValue_(spreadsheet, configKey, configValue, description, actor, timestamp, forceSheetWrite) {
  if (!forceSheetWrite && typeof dbFindById === 'function' && typeof dbUpdateRow === 'function' && typeof dbInsertRow === 'function') {
    var existing = dbFindById('CONFIG', configKey, { useCache: false });
    if (existing) {
      dbUpdateRow('CONFIG', configKey, {
        config_value: configValue,
        description: description,
        updated_at: timestamp,
        updated_by: actor
      });
    } else {
      dbInsertRow('CONFIG', {
        config_key: configKey,
        config_value: configValue,
        description: description,
        updated_at: timestamp,
        updated_by: actor
      });
    }
    return;
  }

  var sheet = spreadsheet.getSheetByName('CONFIG');
  var headers = getDbSheetHeaders('CONFIG');
  var lastRow = sheet.getLastRow();
  var payloadObj = {
    config_key: configKey,
    config_value: configValue,
    description: description,
    updated_at: timestamp,
    updated_by: actor
  };
  var serialized = serializeRecordToRow('CONFIG', payloadObj);

  if (lastRow > 1) {
    var rows = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
    for (var i = 0; i < rows.length; i++) {
      var rec = deserializeRowToRecord('CONFIG', rows[i]);
      if (String(rec.config_key) === configKey) {
        sheet.getRange(i + 2, 1, 1, headers.length).setValues([serialized]);
        if (typeof invalidateDbReferenceCache === 'function') {
          invalidateDbReferenceCache('CONFIG');
        }
        return;
      }
    }
  }

  var insertRow = Math.max(lastRow, 1) + 1;
  sheet.getRange(insertRow, 1, 1, headers.length).setValues([serialized]);
  if (typeof invalidateDbReferenceCache === 'function') {
    invalidateDbReferenceCache('CONFIG');
  }
}

/**
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet=} customSpreadsheet Instance opsional.
 * @return {GoogleAppsScript.Spreadsheet.Spreadsheet}
 */
function resolveMigrationSpreadsheet_(customSpreadsheet) {
  return customSpreadsheet || getDbSpreadsheet();
}

/**
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet Sheet target.
 * @param {Array<number>} columnIndexes Indeks kolom 1-based.
 */
function applyMigrationPlainTextByIndexes_(sheet, columnIndexes) {
  var maxRows = typeof sheet.getMaxRows === 'function' ? Math.max(sheet.getMaxRows(), 2) : 2;
  for (var i = 0; i < columnIndexes.length; i++) {
    sheet.getRange(1, columnIndexes[i], maxRows, 1)
      .setNumberFormat(DB_CONFIG_CONSTANTS.PLAIN_TEXT_NUMBER_FORMAT);
  }
}

/**
 * @param {string} rawJson Nilai JSON riwayat migrasi.
 * @return {Array<Object>}
 */
function parseMigrationHistorySafe_(rawJson) {
  if (!rawJson || typeof rawJson !== 'string') {
    return [];
  }
  try {
    var parsed = JSON.parse(rawJson);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return [];
  }
}

/**
 * @param {Array<*>} headers Baris header aktual.
 * @return {boolean}
 */
function isHeaderRowEmpty_(headers) {
  if (!Array.isArray(headers) || headers.length === 0) {
    return true;
  }
  for (var i = 0; i < headers.length; i++) {
    if (String(headers[i] == null ? '' : headers[i]).trim() !== '') {
      return false;
    }
  }
  return true;
}

/**
 * @param {Array<*>} headers Baris header aktual.
 * @return {number} Indeks kolom 1-based terakhir yang non-kosong.
 */
function findLastNonEmptyColumnIndex_(headers) {
  for (var i = headers.length - 1; i >= 0; i--) {
    if (String(headers[i] == null ? '' : headers[i]).trim() !== '') {
      return i + 1;
    }
  }
  return 0;
}

/**
 * @param {Array<*>} headers Baris header aktual.
 * @param {string} columnName Nama kolom dicari.
 * @return {number} Indeks 0-based atau -1 bila tidak ada.
 */
function findHeaderIndex_(headers, columnName) {
  for (var i = 0; i < headers.length; i++) {
    if (String(headers[i] == null ? '' : headers[i]).trim() === columnName) {
      return i;
    }
  }
  return -1;
}

/**
 * @param {Array<*>} headers Baris header aktual.
 * @param {Array<string>} columnNames Daftar nama kolom.
 * @return {Array<number>} Daftar indeks 1-based yang ditemukan.
 */
function resolveColumnIndexesByHeader_(headers, columnNames) {
  var result = [];
  for (var i = 0; i < columnNames.length; i++) {
    var idx0 = findHeaderIndex_(headers, columnNames[i]);
    if (idx0 !== -1) {
      result.push(idx0 + 1);
    }
  }
  return result;
}

/** @const {Object<string, Array<string>>} */
var DB_APPROVED_LEGACY_COLUMNS_TO_DROP_ = Object.freeze({
  MASTER_PENSIUN: Object.freeze(['jenis_detail_siasn', 'status_usulan_siasn', 'tmt_berhenti', 'no_pertek']),
  MASTER_MUTASI: Object.freeze(['no_sk_mutasi'])
});

/**
 * Menghapus secara fisik 5 kolom legacy yang telah disetujui pengguna pada DB DEV
 * (hapus dari kanan ke kiri, lalu terapkan ulang format Plain Text '@' pada kolom NIP/HP/LKSDM).
 * Ditolak secara default di environment PROD.
 *
 * @param {Object=} options { spreadsheet?, dryRun?: boolean, allowProd?: boolean }.
 * @return {Object} Ringkasan kolom yang dihapus & hasil validasi skema pasca-migrasi.
 */
function dropApprovedLegacyColumnsDev(options) {
  var opts = (options && typeof options === 'object') ? options : {};
  var dryRun = opts.dryRun === true;
  var env = getAppEnvironment();

  if (isProductionEnvironment() && opts.allowProd !== true) {
    throw createApiException(
      API_ERROR_CODES.RBAC_FORBIDDEN,
      'Penghapusan kolom fisik hanya diizinkan pada lingkungan DEV/STG tanpa persetujuan eksplisit PROD.',
      'env'
    );
  }

  var runDrop_ = function () {
    var spreadsheet = resolveMigrationSpreadsheet_(opts.spreadsheet);
    var droppedBySheet = {};
    var totalDropped = 0;
    var sheetNames = Object.keys(DB_APPROVED_LEGACY_COLUMNS_TO_DROP_);

    for (var s = 0; s < sheetNames.length; s++) {
      var sheetName = sheetNames[s];
      var colsToDrop = DB_APPROVED_LEGACY_COLUMNS_TO_DROP_[sheetName];
      var sheet = spreadsheet.getSheetByName(sheetName);
      if (!sheet) {
        droppedBySheet[sheetName] = [];
        continue;
      }
      var lastRow = sheet.getLastRow();
      var lastCol = sheet.getLastColumn();
      if (lastRow < 1 || lastCol < 1) {
        droppedBySheet[sheetName] = [];
        continue;
      }
      var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
      var matches = [];
      for (var c = 0; c < colsToDrop.length; c++) {
        var colName = colsToDrop[c];
        var idx0 = findHeaderIndex_(headers, colName);
        if (idx0 !== -1) {
          matches.push({ name: colName, colIndex1Based: idx0 + 1 });
        }
      }
      // Urutkan indeks menurun (kanan ke kiri) agar penghapusan tidak menggeser indeks target berikutnya.
      matches.sort(function (a, b) { return b.colIndex1Based - a.colIndex1Based; });

      var droppedNames = [];
      for (var m = 0; m < matches.length; m++) {
        if (!dryRun && typeof sheet.deleteColumn === 'function') {
          sheet.deleteColumn(matches[m].colIndex1Based);
        }
        droppedNames.push(matches[m].name);
        totalDropped += 1;
      }

      if (!dryRun && droppedNames.length > 0) {
        var ptIndexes = getDbPlainTextColumnIndexes(sheetName);
        if (ptIndexes.length > 0) {
          applyMigrationPlainTextByIndexes_(sheet, ptIndexes);
        }
      }
      droppedBySheet[sheetName] = droppedNames;
    }

    if (!dryRun && totalDropped > 0 && typeof invalidateDbCache === 'function') {
      try { invalidateDbCache(); } catch (err) { /* ignore */ }
    }

    return {
      dryRun: dryRun,
      env: env,
      droppedBySheet: droppedBySheet,
      totalDroppedColumns: totalDropped,
      postValidation: validateDatabaseSchema({ spreadsheet: spreadsheet })
    };
  };

  if (dryRun) {
    return runDrop_();
  }
  return withDbScriptLock(runDrop_);
}

/**
 * Fungsi publik untuk dijalankan langsung 1-klik dari Apps Script Editor DEV
 * guna menghapus fisik 5 kolom legacy pada Spreadsheet DB_MUKESRA_DEV.
 * @return {Object}
 */
function runDropLegacyColumnsDev() {
  var result = dropApprovedLegacyColumnsDev({ dryRun: false });
  if (typeof console !== 'undefined' && console.log) {
    console.log(JSON.stringify(result, null, 2));
  }
  return result;
}
