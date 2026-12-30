/**
 * @fileoverview Mesin Carry Forward data pegawai & status verifikasi 6 tim antar periode
 * secara idempoten, aman, dan tidak pernah menimpa atau menghapus histori periode sumber.
 *
 * Fase 8 — Period & History · Modul 8.2 (Carry Forward Data)
 * Pemilik: Agent 10 — Period & History Engineer
 *
 * Keputusan desain OPEN-05:
 * - Default mengecualikan record berstatus FINAL (dan selalu mengecualikan VOID).
 * - Pengecualian idempoten berdasarkan pasangan (targetPeriodId, process_type, nip)
 *   maupun referensi source_record_id.
 * - Pointer dokumen aktif (DOCUMENT_RECORDS is_current === true) dikloning metadata-nya
 *   ke document_id baru milik record tujuan (merujuk drive_file_id & document_url yang sama),
 *   sehingga penggantian/soft-archive dokumen di periode baru tidak pernah merusak periode asal.
 */

/** @const {Object<string, string>} */
var PERIOD_PROCESS_SHEET_MAP_ = Object.freeze({
  PENSIUN: 'MASTER_PENSIUN',
  MUTASI: 'MASTER_MUTASI',
  KP: 'MASTER_KP'
});

/**
 * Menormalkan daftar jenis proses yang dipilih untuk carry forward.
 *
 * @param {*} raw
 * @return {Array<string>}
 */
function normalizeCarryForwardProcessTypes_(raw) {
  var allowed = [APP_PROCESS_TYPES.PENSIUN, APP_PROCESS_TYPES.MUTASI, APP_PROCESS_TYPES.KP];
  if (!raw || (Array.isArray(raw) && raw.length === 0)) {
    return allowed;
  }
  var list = Array.isArray(raw) ? raw : String(raw).split(',');
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var v = String(list[i] || '').trim().toUpperCase();
    if (allowed.indexOf(v) !== -1 && out.indexOf(v) === -1) {
      out.push(v);
    }
  }
  return out.length > 0 ? out : allowed;
}

/**
 * Memuat kandidat carry forward dan mengklasifikasikannya (ELIGIBLE / SKIP_ALREADY_EXISTS / SKIP_FINAL).
 *
 * @param {string} sourcePeriodId
 * @param {string} targetPeriodId
 * @param {Array<string>} processTypes
 * @param {boolean} includeFinal
 * @param {boolean} useCache
 * @return {Object}
 */
function evaluateCarryForwardCandidates_(sourcePeriodId, targetPeriodId, processTypes, includeFinal, useCache) {
  var allVer = dbFindAll(APP_SHEET_NAMES.VERIFICATION_RECORDS, { useCache: useCache });
  var verByRec = {};
  for (var vi = 0; vi < allVer.length; vi++) {
    var vr = allVer[vi];
    if (!vr || !vr.record_id) continue;
    var rid = String(vr.record_id);
    if (!verByRec[rid]) verByRec[rid] = [];
    verByRec[rid].push(vr);
  }

  var candidates = [];
  var byProcess = {};
  var eligibleByProcess = {};
  var skippedExistingCount = 0;
  var skippedFinalCount = 0;
  var totalSource = 0;

  for (var pIdx = 0; pIdx < processTypes.length; pIdx++) {
    var proc = processTypes[pIdx];
    var sheetName = PERIOD_PROCESS_SHEET_MAP_[proc];
    var rows = dbFindAll(sheetName, { useCache: useCache });

    var targetNipSet = {};
    var targetSourceIdSet = {};
    var srcRows = [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (!r || String(r.record_status || '').toUpperCase() === APP_RECORD_STATUS.VOID) continue;
      var pid = String(r.period_id || '');
      if (pid === targetPeriodId) {
        if (r.nip) targetNipSet[String(r.nip).trim()] = true;
        if (r.source_record_id) targetSourceIdSet[String(r.source_record_id).trim()] = true;
      } else if (pid === sourcePeriodId) {
        srcRows.push(r);
      }
    }

    byProcess[proc] = { total: srcRows.length, eligible: 0, skippedExisting: 0, skippedFinal: 0 };
    eligibleByProcess[proc] = [];
    totalSource += srcRows.length;

    for (var sIdx = 0; sIdx < srcRows.length; sIdx++) {
      var src = srcRows[sIdx];
      var recStatus = String(src.record_status || APP_RECORD_STATUS.AKTIF).toUpperCase();
      var srcNip = String(src.nip || '').trim();
      var vList = verByRec[String(src.record_id)] || [];
      var progress = (typeof computeAggregateVerificationProgress_ === 'function')
        ? computeAggregateVerificationProgress_(vList)
        : { derivedStatus: APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI, completedCount: 0, totalTeams: vList.length, completionPercent: 0 };

      var status = 'ELIGIBLE';
      var reason = 'Siap dibawa ke ' + targetPeriodId;
      if (targetNipSet[srcNip] || targetSourceIdSet[String(src.record_id)]) {
        status = 'SKIP_ALREADY_EXISTS';
        reason = 'Sudah ada di periode tujuan (idempoten).';
        byProcess[proc].skippedExisting += 1;
        skippedExistingCount += 1;
      } else if (recStatus === APP_RECORD_STATUS.FINAL && !includeFinal) {
        status = 'SKIP_FINAL';
        reason = 'Dikecualikan karena berstatus Final / Terkunci.';
        byProcess[proc].skippedFinal += 1;
        skippedFinalCount += 1;
      } else {
        byProcess[proc].eligible += 1;
        eligibleByProcess[proc].push({ record: src, verifications: vList, progress: progress });
      }

      candidates.push({
        recordId: String(src.record_id || ''),
        processType: proc,
        nip: srcNip,
        nama: String(src.nama || ''),
        recordStatus: recStatus,
        derivedStatus: progress.derivedStatus,
        completedTeams: progress.completedCount !== undefined ? progress.completedCount : (progress.checkedCount || 0),
        totalTeams: progress.totalTeams || vList.length || 6,
        action: status,
        reason: reason
      });
    }
  }

  return {
    candidates: candidates,
    eligibleByProcess: eligibleByProcess,
    verByRec: verByRec,
    summary: {
      totalSource: totalSource,
      eligibleCount: totalSource - skippedExistingCount - skippedFinalCount,
      skippedExistingCount: skippedExistingCount,
      skippedFinalCount: skippedFinalCount,
      byProcess: byProcess
    }
  };
}

/**
 * Handler: previewCarryForward
 */
function handlePreviewCarryForward_(context) {
  var p = (context && context.payload) || {};
  var sourcePeriodId = assertValidOrThrow(validatePeriodId(p.sourcePeriodId || p.source_period_id, true, 'sourcePeriodId'));
  var targetPeriodId = assertValidOrThrow(validatePeriodId(p.targetPeriodId || p.target_period_id, true, 'targetPeriodId'));
  if (sourcePeriodId === targetPeriodId) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Periode sumber dan periode tujuan tidak boleh sama.',
      'targetPeriodId'
    );
  }
  var processTypes = normalizeCarryForwardProcessTypes_(p.processTypes || p.process_types);
  var includeFinal = p.includeFinal === true;

  var sourceRow = dbFindById(APP_SHEET_NAMES.PERIODS, sourcePeriodId, { useCache: false });
  var targetRow = dbFindById(APP_SHEET_NAMES.PERIODS, targetPeriodId, { useCache: false });
  if (!targetRow) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Periode tujuan belum terdaftar: ' + targetPeriodId + '. Buat periode tujuan terlebih dahulu.',
      'targetPeriodId'
    );
  }
  var targetDto = formatPeriodDto_(targetRow);
  var evaluated = evaluateCarryForwardCandidates_(sourcePeriodId, targetPeriodId, processTypes, includeFinal, false);

  return createApiSuccessResponse(
    {
      sourcePeriodId: sourcePeriodId,
      targetPeriodId: targetPeriodId,
      sourcePeriod: sourceRow ? formatPeriodDto_(sourceRow) : null,
      targetPeriod: targetDto,
      targetLocked: !targetDto.isMutable,
      processTypes: processTypes,
      includeFinal: includeFinal,
      summary: evaluated.summary,
      candidates: evaluated.candidates
    },
    'Pratinjau carry forward berhasil dihitung.',
    null,
    context.requestId
  );
}

/**
 * Menyalin seluruh kolom bisnis satu record proses dari periode sumber ke periode tujuan.
 *
 * @param {string} processType
 * @param {Object} srcRecord
 * @param {string} newRecordId
 * @param {string} targetPeriodId
 * @param {boolean} readyForFinalization
 * @param {string} actor
 * @param {string} ts
 * @return {Object}
 */
function buildCarriedProcessRecord_(processType, srcRecord, newRecordId, targetPeriodId, readyForFinalization, actor, ts) {
  var sheetName = PERIOD_PROCESS_SHEET_MAP_[processType];
  var headers = getDbSheetHeaders(sheetName);
  var out = {};
  for (var i = 0; i < headers.length; i++) {
    var col = headers[i];
    out[col] = srcRecord[col] !== undefined ? srcRecord[col] : '';
  }
  out.record_id = newRecordId;
  out.period_id = targetPeriodId;
  out.process_type = processType;
  out.source_record_id = String(srcRecord.record_id || '');
  out.record_status = readyForFinalization ? APP_RECORD_STATUS.SIAP_FINAL : APP_RECORD_STATUS.AKTIF;
  out.finalized_at = '';
  out.finalized_by = '';
  out.reopen_reason = '';
  out.data_source = 'CARRY_FORWARD';
  out.created_at = ts;
  out.created_by = actor;
  out.updated_at = ts;
  out.updated_by = actor;
  out.version = 1;
  return out;
}

/**
 * Handler: executeCarryForward — eksekusi idempoten di bawah LockService.
 */
function handleExecuteCarryForward_(context) {
  var p = (context && context.payload) || {};
  var sourcePeriodId = assertValidOrThrow(validatePeriodId(p.sourcePeriodId || p.source_period_id, true, 'sourcePeriodId'));
  var targetPeriodId = assertValidOrThrow(validatePeriodId(p.targetPeriodId || p.target_period_id, true, 'targetPeriodId'));
  if (sourcePeriodId === targetPeriodId) {
    throw createApiException(
      API_ERROR_CODES.VALIDATION_ERROR,
      'Periode sumber dan periode tujuan tidak boleh sama.',
      'targetPeriodId'
    );
  }

  var processTypes = normalizeCarryForwardProcessTypes_(p.processTypes || p.process_types);
  var includeFinal = p.includeFinal === true;
  var filterRecordIds = null;
  if (Array.isArray(p.recordIds) && p.recordIds.length > 0) {
    filterRecordIds = {};
    for (var ri = 0; ri < p.recordIds.length; ri++) {
      var rid = String(p.recordIds[ri] || '').trim();
      if (rid) filterRecordIds[rid] = true;
    }
  }

  var actor = (context.session && context.session.username) || 'SYSTEM';
  var ts = getWibTimestamp();

  var result = withDbScriptLock(function () {
    var targetRow = dbFindById(APP_SHEET_NAMES.PERIODS, targetPeriodId, { useCache: false });
    if (!targetRow) {
      throw createApiException(
        API_ERROR_CODES.VALIDATION_ERROR,
        'Periode tujuan belum terdaftar: ' + targetPeriodId + '. Buat periode tujuan terlebih dahulu.',
        'targetPeriodId'
      );
    }
    var targetStatus = String(targetRow.period_status || '').toUpperCase();
    if (APP_MUTABLE_PERIOD_STATUSES.indexOf(targetStatus) === -1) {
      throw createApiException(
        API_ERROR_CODES.PERIOD_CLOSED,
        'Periode tujuan ' + targetPeriodId + ' berstatus ' + targetStatus + ' dan tidak dapat menerima carry forward.',
        'targetPeriodId'
      );
    }

    var evaluated = evaluateCarryForwardCandidates_(sourcePeriodId, targetPeriodId, processTypes, includeFinal, false);
    var allDocs = dbFindAll(APP_SHEET_NAMES.DOCUMENT_RECORDS, { useCache: false });
    var activeDocByRecTeam = {};
    for (var di = 0; di < allDocs.length; di++) {
      var dr = allDocs[di];
      if (!dr || dr.is_current !== true) continue;
      var dk = String(dr.record_id || '') + '|' + String(dr.team_code || '').toUpperCase();
      var prevDoc = activeDocByRecTeam[dk];
      if (!prevDoc || (Number(dr.doc_version) || 1) >= (Number(prevDoc.doc_version) || 1)) {
        activeDocByRecTeam[dk] = dr;
      }
    }

    var copiedCount = 0;
    var copiedVerificationsCount = 0;
    var copiedDocPointersCount = 0;
    var copiedRecordIds = [];
    var affectedSheets = [];
    var byProcessResult = {};
    var docClonesToInsert = [];
    var verRowsToInsert = [];

    // Hitung total kebutuhan document_id baru terlebih dahulu untuk 1× alokasi batch ID.
    var plannedPairs = [];
    for (var pt = 0; pt < processTypes.length; pt++) {
      var procKey = processTypes[pt];
      var eligList = evaluated.eligibleByProcess[procKey] || [];
      if (filterRecordIds) {
        eligList = eligList.filter(function (entry) {
          return Boolean(filterRecordIds[String(entry.record.record_id)]);
        });
      }
      if (!eligList.length) {
        byProcessResult[procKey] = 0;
        continue;
      }
      var newIds = generateDbBatchIds(DB_ENTITY_TYPES[procKey], eligList.length, { periodId: targetPeriodId });
      var sheetName = PERIOD_PROCESS_SHEET_MAP_[procKey];
      var masterRowsToInsert = [];

      for (var ei = 0; ei < eligList.length; ei++) {
        var item = eligList[ei];
        var newRecId = newIds[ei];
        var readyFinal = item.progress && item.progress.readyForFinalization === true;
        masterRowsToInsert.push(buildCarriedProcessRecord_(procKey, item.record, newRecId, targetPeriodId, readyFinal, actor, ts));
        copiedRecordIds.push(newRecId);
        plannedPairs.push({
          proc: procKey,
          srcRecord: item.record,
          newRecId: newRecId,
          verifications: item.verifications
        });
      }

      dbInsertRows(sheetName, masterRowsToInsert);
      affectedSheets.push(sheetName);
      copiedCount += masterRowsToInsert.length;
      byProcessResult[procKey] = masterRowsToInsert.length;
    }

    // Siapkan kloning pointer dokumen aktif (METADATA SAJA — tanpa hapus/ubah dokumen sumber).
    var docClonePlans = [];
    for (var pp = 0; pp < plannedPairs.length; pp++) {
      var pair = plannedPairs[pp];
      var srcVerList = pair.verifications || [];
      for (var sv = 0; sv < srcVerList.length; sv++) {
        var svRow = srcVerList[sv];
        var tc = String(svRow.team_code || '').toUpperCase();
        var srcDoc = activeDocByRecTeam[String(pair.srcRecord.record_id) + '|' + tc] || null;
        if (srcDoc) {
          docClonePlans.push({
            pairIndex: pp,
            teamCode: tc,
            srcDoc: srcDoc,
            newRecId: pair.newRecId,
            newVerId: buildVerificationId(pair.newRecId, tc),
            processType: pair.proc
          });
        }
      }
    }

    var clonedDocIdByNewVer = {};
    if (docClonePlans.length > 0) {
      var newDocIds = generateDbBatchIds(DB_ENTITY_TYPES.DOCUMENT, docClonePlans.length, { periodId: targetPeriodId });
      for (var cp = 0; cp < docClonePlans.length; cp++) {
        var plan = docClonePlans[cp];
        var newDocId = newDocIds[cp];
        clonedDocIdByNewVer[plan.newVerId] = newDocId;
        docClonesToInsert.push({
          document_id: newDocId,
          record_id: plan.newRecId,
          verification_id: plan.newVerId,
          period_id: targetPeriodId,
          process_type: plan.processType,
          team_code: plan.teamCode,
          document_type_code: plan.srcDoc.document_type_code || '',
          storage_type: plan.srcDoc.storage_type || 'DRIVE_UPLOAD',
          drive_file_id: plan.srcDoc.drive_file_id || '',
          document_url: plan.srcDoc.document_url || '',
          original_filename: plan.srcDoc.original_filename || '',
          stored_filename: plan.srcDoc.stored_filename || '',
          mime_type: plan.srcDoc.mime_type || '',
          file_size_bytes: Number(plan.srcDoc.file_size_bytes) || 0,
          doc_version: 1,
          is_current: true,
          archived_at: '',
          replaced_by_doc_id: '',
          uploaded_by: actor,
          uploaded_at: ts
        });
      }
      dbInsertRows(APP_SHEET_NAMES.DOCUMENT_RECORDS, docClonesToInsert);
      copiedDocPointersCount = docClonesToInsert.length;
    }

    // Siapkan baris VERIFICATION_RECORDS untuk setiap record baru (bawa status terakhir).
    var allTeamDefaults = (typeof APP_VERIFIER_TEAMS === 'object' && APP_VERIFIER_TEAMS)
      ? Object.keys(APP_VERIFIER_TEAMS).map(function (k) { return APP_VERIFIER_TEAMS[k]; })
      : ['BMNP', 'INSPEKTORAT', 'BPK', 'PUSDATIN', 'BKPUK', 'BAGIAN_GAJI'];

    for (var pq = 0; pq < plannedPairs.length; pq++) {
      var pr = plannedPairs[pq];
      var srcMap = {};
      for (var vx = 0; vx < pr.verifications.length; vx++) {
        var rvx = pr.verifications[vx];
        srcMap[String(rvx.team_code || '').toUpperCase()] = rvx;
      }
      var teamList = (typeof getProcessVerifierTeamCodes_ === 'function')
        ? getProcessVerifierTeamCodes_(pr.proc)
        : allTeamDefaults;

      for (var tl = 0; tl < teamList.length; tl++) {
        var tCode = teamList[tl];
        var srcVer = srcMap[tCode] || null;
        var newVerId = buildVerificationId(pr.newRecId, tCode);
        var clonedDocId = clonedDocIdByNewVer[newVerId] || '';
        var defaultDocType = (typeof MASTER_TEAM_DEFAULT_DOC_TYPE_ === 'object' && MASTER_TEAM_DEFAULT_DOC_TYPE_[tCode])
          ? MASTER_TEAM_DEFAULT_DOC_TYPE_[tCode]
          : 'DOC_BMN';

        verRowsToInsert.push({
          verification_id: newVerId,
          record_id: pr.newRecId,
          period_id: targetPeriodId,
          process_type: pr.proc,
          nip: String(pr.srcRecord.nip || ''),
          team_code: tCode,
          document_type_code: (srcVer && srcVer.document_type_code) || defaultDocType,
          is_checked: srcVer ? (srcVer.is_checked === true) : false,
          fulfillment_method: srcVer ? String(srcVer.fulfillment_method || '') : '',
          active_document_id: clonedDocId || (srcVer ? String(srcVer.active_document_id || '') : ''),
          document_url: srcVer ? String(srcVer.document_url || '') : '',
          needs_revision: srcVer ? (srcVer.needs_revision === true) : false,
          derived_status: (srcVer && srcVer.derived_status) ? String(srcVer.derived_status) : APP_DERIVED_VERIFICATION_STATUS.BELUM_DIVERIFIKASI,
          verification_notes: srcVer ? String(srcVer.verification_notes || '') : '',
          verified_by: srcVer ? String(srcVer.verified_by || '') : '',
          verified_at: srcVer ? String(srcVer.verified_at || '') : '',
          updated_at: ts,
          updated_by: actor,
          version: 1
        });
      }
    }

    if (verRowsToInsert.length > 0) {
      dbInsertRows(APP_SHEET_NAMES.VERIFICATION_RECORDS, verRowsToInsert);
      copiedVerificationsCount = verRowsToInsert.length;
    }

    return {
      sourcePeriodId: sourcePeriodId,
      targetPeriodId: targetPeriodId,
      copiedCount: copiedCount,
      skippedExistingCount: evaluated.summary.skippedExistingCount,
      skippedFinalCount: evaluated.summary.skippedFinalCount,
      copiedVerificationsCount: copiedVerificationsCount,
      copiedDocPointersCount: copiedDocPointersCount,
      byProcess: byProcessResult,
      copiedRecordIds: copiedRecordIds,
      affectedSheets: affectedSheets
    };
  });

  if (typeof invalidateDbSheetCache === 'function') {
    for (var s = 0; s < result.affectedSheets.length; s++) {
      invalidateDbSheetCache(result.affectedSheets[s]);
    }
    if (result.copiedVerificationsCount > 0) {
      invalidateDbSheetCache(APP_SHEET_NAMES.VERIFICATION_RECORDS);
    }
    if (result.copiedDocPointersCount > 0) {
      invalidateDbSheetCache(APP_SHEET_NAMES.DOCUMENT_RECORDS);
    }
  }

  writePeriodAuditLog_(
    'CARRY_FORWARD',
    targetPeriodId,
    { sourcePeriodId: sourcePeriodId },
    {
      targetPeriodId: targetPeriodId,
      copiedCount: result.copiedCount,
      skippedExistingCount: result.skippedExistingCount,
      skippedFinalCount: result.skippedFinalCount,
      copiedVerificationsCount: result.copiedVerificationsCount,
      copiedDocPointersCount: result.copiedDocPointersCount,
      byProcess: result.byProcess
    },
    context.session,
    'Carry forward dari ' + sourcePeriodId + ' ke ' + targetPeriodId + ' (' + result.copiedCount + ' dibawa, ' + result.skippedExistingCount + ' sudah ada, ' + result.skippedFinalCount + ' final dilewati).',
    context.requestId
  );

  var msg = result.copiedCount > 0
    ? ('Carry forward selesai: ' + result.copiedCount + ' data dibawa ke ' + targetPeriodId + ', ' + result.skippedExistingCount + ' dilewati (sudah ada).')
    : ('Tidak ada data baru yang dibawa (idempoten). ' + result.skippedExistingCount + ' sudah ada, ' + result.skippedFinalCount + ' final dilewati.');

  return createApiSuccessResponse(
    {
      sourcePeriodId: result.sourcePeriodId,
      targetPeriodId: result.targetPeriodId,
      copiedCount: result.copiedCount,
      skippedExistingCount: result.skippedExistingCount,
      skippedFinalCount: result.skippedFinalCount,
      copiedVerificationsCount: result.copiedVerificationsCount,
      copiedDocPointersCount: result.copiedDocPointersCount,
      byProcess: result.byProcess,
      copiedRecordIds: result.copiedRecordIds
    },
    msg,
    null,
    context.requestId
  );
}
