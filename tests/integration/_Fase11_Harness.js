'use strict';

/**
 * Shared Full-Stack 49-File GAS VM Harness for Fase 11 (Testing & Deployment).
 * Not named *.test.js and not named *.gs so both node --test auto-discovery and
 * flatten-for-clasp.ps1 ignore this helper file.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const DUMMY_PASSWORD = 'DummyPass#2026';

const ALL_BACKEND_FILES = Object.freeze([
  // core (6)
  'src/backend/core/Code.gs',
  'src/backend/core/App_Response.gs',
  'src/backend/core/App_Router.gs',
  'src/backend/core/App_Constants.gs',
  'src/backend/core/App_Config.gs',
  'src/backend/core/App_Validator.gs',
  // database (6)
  'src/backend/database/DB_Config.gs',
  'src/backend/database/DB_Schema.gs',
  'src/backend/database/DB_Initializer.gs',
  'src/backend/database/DB_Repository.gs',
  'src/backend/database/DB_Lock.gs',
  'src/backend/database/DB_Migration.gs',
  // auth (3)
  'src/backend/auth/Auth_Identity.gs',
  'src/backend/auth/Auth_Session.gs',
  'src/backend/auth/Auth_Service.gs',
  // authorization (3)
  'src/backend/authorization/RBAC_Permissions.gs',
  'src/backend/authorization/RBAC_Service.gs',
  'src/backend/authorization/RBAC_Guard.gs',
  // master-data (4)
  'src/backend/master-data/Master_Pegawai.gs',
  'src/backend/master-data/Master_Pensiun.gs',
  'src/backend/master-data/Master_Mutasi.gs',
  'src/backend/master-data/Master_KP.gs',
  // import (5)
  'src/backend/import/Import_Parser.gs',
  'src/backend/import/Import_Mapping.gs',
  'src/backend/import/Import_Reconciliation.gs',
  'src/backend/import/Import_Validator.gs',
  'src/backend/import/Import_Service.gs',
  // verification (4)
  'src/backend/verification/Verification_Validator.gs',
  'src/backend/verification/Verification_Workflow.gs',
  'src/backend/verification/Verification_Finalization.gs',
  'src/backend/verification/Verification_Service.gs',
  // documents (4)
  'src/backend/documents/Document_Permission.gs',
  'src/backend/documents/Document_Upload.gs',
  'src/backend/documents/Document_Repository.gs',
  'src/backend/documents/Document_Service.gs',
  // periods (4)
  'src/backend/periods/Period_Service.gs',
  'src/backend/periods/Period_CarryForward.gs',
  'src/backend/periods/Period_Snapshot.gs',
  'src/backend/periods/Period_Analytics.gs',
  // dashboard (3)
  'src/backend/dashboard/Dashboard_Aggregation.gs',
  'src/backend/dashboard/Dashboard_Metrics.gs',
  'src/backend/dashboard/Dashboard_Service.gs',
  // reports (3)
  'src/backend/reports/Report_Generator.gs',
  'src/backend/reports/Export_Service.gs',
  'src/backend/reports/Report_Service.gs',
  // notifications (2)
  'src/backend/notifications/Notification_Service.gs',
  'src/backend/notifications/Notification_Trigger.gs',
  // audit (2)
  'src/backend/audit/Audit_Logger.gs',
  'src/backend/audit/Audit_Service.gs'
]);

function readRel(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function buildFrontendHtmlMap() {
  const map = new Map();
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.html')) {
        const base = entry.name.slice(0, -5);
        map.set(base, full);
      }
    }
  }
  walk(path.join(ROOT, 'src/frontend'));
  return map;
}

function createSheetMock(name, opts, stats) {
  const data = [];
  const formats = new Map(); // "r:c" -> fmt
  let frozenRows = 0;
  let hidden = false;

  const ensureRow = (ri) => {
    if (!data[ri]) data[ri] = [];
    return data[ri];
  };

  const simulateSheetAutoDate = (val, fmt) => {
    if (!opts.simulateAutoDateCorruption) return val;
    if (fmt === '@') return val;
    if (typeof val === 'string' && /^(April|September|November|January|February|March|May|June|July|August|October|December)\s+\d{4}$/i.test(val.trim())) {
      const parsed = new Date(val.trim() + ' 01');
      if (!Number.isNaN(parsed.getTime())) return parsed;
    }
    return val;
  };

  const sheet = {
    getName: () => name,
    getLastRow: () => data.length,
    getLastColumn: () => data.reduce((m, r) => Math.max(m, r ? r.length : 0), 0),
    getFrozenRows: () => frozenRows,
    setFrozenRows: (n) => { frozenRows = n; },
    hideSheet: () => { hidden = true; },
    isSheetHidden: () => hidden,
    getSheetId: () => Math.abs([...name].reduce((h, c) => ((h << 5) - h + c.charCodeAt(0)) | 0, 0)),
    deleteRows(startRow, count) {
      data.splice(startRow - 1, count);
    },
    deleteColumns(startCol, count) {
      data.forEach((row) => { if (row) row.splice(startCol - 1, count); });
    },
    insertColumnAfter(pos) {
      data.forEach((row) => { if (row) row.splice(pos, 0, ''); });
    },
    getRange(r, c, nr = 1, nc = 1) {
      return {
        getNumberFormat: () => formats.get(`${r}:${c}`) || 'General',
        getNumberFormats: () => Array.from({ length: nr }, (_, i) =>
          Array.from({ length: nc }, (__, j) => formats.get(`${r + i}:${c + j}`) || 'General')),
        setNumberFormat(fmt) {
          for (let i = 0; i < nr; i++) {
            for (let j = 0; j < nc; j++) {
              formats.set(`${r + i}:${c + j}`, String(fmt));
            }
          }
          return this;
        },
        setNumberFormats(fmts) {
          fmts.forEach((fr, i) => fr.forEach((f, j) => formats.set(`${r + i}:${c + j}`, String(f))));
          return this;
        },
        getValues() {
          stats.getValuesCalls += 1;
          return Array.from({ length: nr }, (_, i) =>
            Array.from({ length: nc }, (__, j) => {
              const row = data[r - 1 + i];
              return row && c - 1 + j < row.length && row[c - 1 + j] !== undefined ? row[c - 1 + j] : '';
            }));
        },
        setValues(vals) {
          stats.setValuesCalls += 1;
          vals.forEach((vr, i) => {
            const ri = r - 1 + i;
            const row = ensureRow(ri);
            vr.forEach((v, j) => {
              const fmt = formats.get(`${r + i}:${c + j}`) || formats.get(`${ri + 1}:${c + j}`) || 'General';
              row[c - 1 + j] = simulateSheetAutoDate(v, fmt);
            });
          });
          return this;
        },
        setValue(val) {
          stats.singleWrites += 1;
          const row = ensureRow(r - 1);
          const fmt = formats.get(`${r}:${c}`) || 'General';
          row[c - 1] = simulateSheetAutoDate(val, fmt);
          return this;
        },
        getValue() {
          const row = data[r - 1];
          return row && c - 1 < row.length ? row[c - 1] : '';
        },
        clearContent() {
          for (let i = 0; i < nr; i++) {
            const row = data[r - 1 + i];
            if (!row) continue;
            for (let j = 0; j < nc; j++) row[c - 1 + j] = '';
          }
          return this;
        }
      };
    },
    _data: data,
    _formats: formats
  };
  return sheet;
}

function createDriveMock(driveLog) {
  let idSeq = 1;
  const makeFolder = (name, fullPath) => {
    const children = new Map();
    const files = [];
    let trashed = false;
    let sharing = { access: 'PRIVATE', perm: 'NONE' };
    const folder = {
      getId: () => 'FLD-' + String(idSeq++).padStart(4, '0'),
      getName: () => name,
      getPath: () => fullPath,
      setSharing(access, perm) {
        sharing = { access: String(access), perm: String(perm) };
        driveLog.sharingCalls.push({ path: fullPath, type: 'FOLDER', access: sharing.access, perm: sharing.perm });
      },
      setTrashed(flag) { trashed = Boolean(flag); },
      isTrashed: () => trashed,
      getFoldersByName(childName) {
        const match = children.get(childName);
        let consumed = false;
        return {
          hasNext: () => Boolean(match) && !consumed,
          next: () => { consumed = true; return match; }
        };
      },
      createFolder(childName) {
        const childPath = fullPath ? `${fullPath}/${childName}` : childName;
        const sub = makeFolder(childName, childPath);
        children.set(childName, sub);
        driveLog.folders.push(childPath);
        return sub;
      },
      createFile(blob) {
        const fid = 'DRV-' + String(idSeq++).padStart(5, '0');
        const fname = blob && blob.getName ? blob.getName() : 'file.bin';
        const fpath = `${fullPath}/${fname}`;
        let fileSharing = { access: 'DEFAULT', perm: 'DEFAULT' };
        let fileTrashed = false;
        const fileObj = {
          getId: () => fid,
          getName: () => fname,
          getUrl: () => `https://drive.google.com/file/d/${fid}/view`,
          getMimeType: () => (blob && blob.getContentType ? blob.getContentType() : 'application/octet-stream'),
          setSharing(access, perm) {
            fileSharing = { access: String(access), perm: String(perm) };
            driveLog.sharingCalls.push({ path: fpath, type: 'FILE', id: fid, access: fileSharing.access, perm: fileSharing.perm });
          },
          getSharingAccess: () => fileSharing.access,
          getSharingPermission: () => fileSharing.perm,
          setTrashed(flag) { fileTrashed = Boolean(flag); },
          isTrashed: () => fileTrashed
        };
        files.push(fileObj);
        driveLog.files.push({ id: fid, path: fpath, name: fname, folderPath: fullPath });
        return fileObj;
      }
    };
    return folder;
  };

  const root = makeFolder('MUKESRA_DOCUMENTS_DEV', 'ROOT');
  return {
    Access: { PRIVATE: 'PRIVATE', ANYONE_WITH_LINK: 'ANYONE_WITH_LINK', ANYONE: 'ANYONE', DOMAIN: 'DOMAIN' },
    Permission: { NONE: 'NONE', VIEW: 'VIEW', COMMENT: 'COMMENT', EDIT: 'EDIT' },
    getFolderById: (id) => {
      if (id === 'DRIVE_ROOT_DEV_MOCK_ID') return root;
      throw new Error('Folder not found: ' + id);
    },
    _root: root
  };
}

function createFase11Harness(options = {}) {
  const opts = {
    env: options.env || 'DEV',
    simulateAutoDateCorruption: Boolean(options.simulateAutoDateCorruption),
    bootstrap: options.bootstrap !== false,
    seedDummyUsers: options.seedDummyUsers !== false
  };

  const stats = {
    getValuesCalls: 0,
    setValuesCalls: 0,
    singleWrites: 0,
    cacheHits: 0,
    cacheMisses: 0,
    cachePuts: 0,
    cacheRemoves: 0,
    lockAcquisitions: 0,
    lockReleases: 0,
    lockFailures: 0
  };
  let lockBusy = false;
  let lockHeld = false;

  const sheets = new Map();
  const ss = {
    getId: () => 'SPREADSHEET_DEV_MOCK_ID',
    getName: () => 'DB_MUKESRA_DEV',
    getSheets: () => Array.from(sheets.values()),
    getSheetByName: (n) => sheets.get(n) || null,
    insertSheet: (n) => {
      const s = createSheetMock(n, opts, stats);
      sheets.set(n, s);
      return s;
    }
  };

  const props = new Map([
    ['APP_ENV', opts.env],
    ['DB_SPREADSHEET_ID', 'SPREADSHEET_DEV_MOCK_ID'],
    ['DRIVE_ROOT_FOLDER_ID', 'DRIVE_ROOT_DEV_MOCK_ID'],
    ['DEV_DUMMY_SEED_PASSWORD', DUMMY_PASSWORD]
  ]);
  const cacheMap = new Map();
  const driveLog = { folders: [], files: [], sharingCalls: [] };
  const htmlFiles = buildFrontendHtmlMap();

  const cacheObj = {
    get(k) {
      if (cacheMap.has(k)) { stats.cacheHits += 1; return cacheMap.get(k); }
      stats.cacheMisses += 1;
      return null;
    },
    getAll(keys) {
      const out = {};
      for (const k of (keys || [])) {
        if (cacheMap.has(k)) { stats.cacheHits += 1; out[k] = cacheMap.get(k); }
        else { stats.cacheMisses += 1; }
      }
      return out;
    },
    put(k, v) { stats.cachePuts += 1; cacheMap.set(k, String(v)); },
    putAll(obj) {
      for (const [k, v] of Object.entries(obj || {})) {
        stats.cachePuts += 1;
        cacheMap.set(k, String(v));
      }
    },
    remove(k) { stats.cacheRemoves += 1; cacheMap.delete(k); },
    removeAll(keys) { for (const k of (keys || [])) { stats.cacheRemoves += 1; cacheMap.delete(k); } }
  };

  const lockObj = {
    waitLock() {
      if (lockBusy) {
        stats.lockFailures += 1;
        throw new Error('Could not obtain lock after waiting.');
      }
      lockHeld = true;
      stats.lockAcquisitions += 1;
    },
    tryLock() {
      if (lockBusy) { stats.lockFailures += 1; return false; }
      lockHeld = true;
      stats.lockAcquisitions += 1;
      return true;
    },
    hasLock: () => lockHeld,
    releaseLock() {
      if (lockHeld) stats.lockReleases += 1;
      lockHeld = false;
    }
  };

  const pad2 = (n) => String(n).padStart(2, '0');
  const formatWib = (d, pat) => {
    const dt = d instanceof Date ? d : new Date();
    const w = new Date(dt.getTime() + 7 * 3600000);
    const y = w.getUTCFullYear();
    const m = pad2(w.getUTCMonth() + 1);
    const dd = pad2(w.getUTCDate());
    const hh = pad2(w.getUTCHours());
    const mm = pad2(w.getUTCMinutes());
    const ss2 = pad2(w.getUTCSeconds());
    if (pat === 'yyyyMMdd') return `${y}${m}${dd}`;
    if (pat === 'yyyyMM') return `${y}${m}`;
    if (pat === 'yyyy-MM-dd') return `${y}-${m}-${dd}`;
    return `${y}-${m}-${dd}T${hh}:${mm}:${ss2}+07:00`;
  };

  const makeHtmlOutput = (content) => ({
    _content: String(content || ''),
    getContent() { return this._content; },
    setTitle() { return this; },
    setXFrameOptionsMode() { return this; },
    addMetaTag() { return this; }
  });

  const ctx = vm.createContext({
    SpreadsheetApp: { openById: (id) => {
      if (id !== 'SPREADSHEET_DEV_MOCK_ID') throw new Error('Spreadsheet not found: ' + id);
      return ss;
    } },
    DriveApp: createDriveMock(driveLog),
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (props.has(k) ? props.get(k) : null),
        setProperty: (k, v) => props.set(k, String(v)),
        setProperties: (obj, del) => {
          if (del) props.clear();
          Object.entries(obj || {}).forEach(([k, v]) => props.set(k, String(v)));
        },
        deleteProperty: (k) => props.delete(k),
        getProperties: () => Object.fromEntries(props.entries())
      })
    },
    CacheService: { getScriptCache: () => cacheObj },
    LockService: { getScriptLock: () => lockObj },
    Utilities: {
      Charset: { UTF_8: 'UTF_8' },
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      computeDigest: (_alg, str) => Array.from(crypto.createHash('sha256').update(String(str), 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b)),
      getUuid: () => crypto.randomUUID(),
      base64Decode: (b64) => Array.from(Buffer.from(String(b64), 'base64')).map((b) => (b > 127 ? b - 256 : b)),
      base64Encode: (bytes) => Buffer.from(bytes).toString('base64'),
      newBlob: (bytes, mimeType, filename) => ({
        _bytes: bytes,
        getBytes: () => bytes,
        getContentType: () => mimeType,
        getName: () => filename
      }),
      formatDate: (d, _tz, pat) => formatWib(d, pat)
    },
    HtmlService: {
      XFrameOptionsMode: { DEFAULT: 'DEFAULT', ALLOWALL: 'ALLOWALL' },
      createHtmlOutputFromFile(name) {
        const fp = htmlFiles.get(name);
        if (!fp) throw new Error('HTML file not found: ' + name);
        return makeHtmlOutput(fs.readFileSync(fp, 'utf8'));
      },
      createTemplateFromFile(name) {
        const fp = htmlFiles.get(name);
        if (!fp) throw new Error('HTML template not found: ' + name);
        const tpl = {
          evaluate() {
            const raw = fs.readFileSync(fp, 'utf8');
            const rendered = raw.replace(/<\?!=\s*includeOptional\(['"]([^'"]+)['"]\)\s*;?\s*\?>/g, (_, target) =>
              ctx.includeOptional(target)
            ).replace(/<\?!=\s*include\(['"]([^'"]+)['"]\)\s*;?\s*\?>/g, (_, target) =>
              ctx.include(target)
            ).replace(/<\?=\s*([A-Za-z0-9_]+)\s*;?\s*\?>/g, (_, expr) =>
              (tpl[expr] !== undefined ? String(tpl[expr]) : '')
            );
            return makeHtmlOutput(rendered);
          }
        };
        return tpl;
      }
    },
    console: { log() {}, info() {}, warn() {}, error() {} }
  });

  // Load all 49 backend .gs files in deterministic order
  for (const rel of ALL_BACKEND_FILES) {
    vm.runInContext(readRel(rel), ctx, { filename: rel });
  }

  if (opts.bootstrap) {
    ctx.initializeDatabase({ seedDummyUsers: opts.seedDummyUsers, dummyPassword: DUMMY_PASSWORD });
    ctx.ensureRolePermissionsSeeded();
  }

  const callApi = (action, payload = {}, opts2 = {}) => {
    const envelope = {
      action,
      payload,
      sessionToken: opts2.sessionToken !== undefined ? opts2.sessionToken : null
    };
    if (opts2.periodId) envelope.periodId = opts2.periodId;
    if (opts2.expectedVersion !== undefined) envelope.expectedVersion = opts2.expectedVersion;
    if (opts2.clientRequestId) envelope.clientRequestId = opts2.clientRequestId;
    return ctx.dispatchApiRequest(envelope);
  };

  const loginAs = (username, password = DUMMY_PASSWORD) => {
    const res = callApi('loginUser', { username, password });
    if (!res.success) {
      throw new Error(`Login failed for ${username}: ${res.errors && res.errors[0] ? res.errors[0].code : res.message}`);
    }
    return res.data;
  };

  const resetStats = () => {
    Object.keys(stats).forEach((k) => { stats[k] = 0; });
  };

  const setLockBusy = (flag) => { lockBusy = Boolean(flag); };

  const makePdfBase64 = (label = 'dummy') =>
    Buffer.from(`%PDF-1.4\n% Dummy PDF ${label}\n%%EOF\n`, 'utf8').toString('base64');

  return {
    ROOT,
    ALL_BACKEND_FILES,
    DUMMY_PASSWORD,
    ctx,
    sheets,
    props,
    cacheMap,
    driveLog,
    stats,
    callApi,
    loginAs,
    resetStats,
    setLockBusy,
    makePdfBase64,
    readRel
  };
}

module.exports = {
  ROOT,
  ALL_BACKEND_FILES,
  DUMMY_PASSWORD,
  createFase11Harness,
  readRel
};
