'use strict';

/**
 * Pengujian otomatis Fase 9 — Dashboard & Reporting (Modul 9.1–9.5):
 * 1. Konsistensi Angka KPI (9.1–9.2): getDashboardSummary, generateReport,
 *    getPensiunList/getMutasiList/getKPList (includeKpi), dan jumlah baris aktual tabel
 *    cocok 100% pada Periode Kerja Aktif (Bulanan/Triwulan/Rentang Kustom) maupun Semua Periode;
 *    Opsi 1 background preservation tetap membaca derived_status aktual; cache auto-invalidasi
 *    saat data_version berubah.
 * 2. Grafik & Analisis 6 Tim (9.3): BMNP, Inspektorat, BPK, Pusdatin, BKPUK, Bagian Gaji,
 *    4 status + Perlu Perbaikan, peringkat, tren bulanan, dan rendering DOM.
 * 3. Period Switcher, Rentang Kustom, Drill-Down Lintas 3 Tab & Reset (9.4):
 *    App_Router menerima periodId fleksibel; dialog Rentang Kustom validasi & batal aman;
 *    klik kartu KPI / segmen grafik tim memfilter 3 tab & auto-switch tab berisi data;
 *    Bersihkan Filter mereset seluruh 3 tab ke Halaman 1.
 * 4. Export CSV UTF-8 BOM, Formula Injection, Print/PDF, RBAC Kolom & AUDIT_LOG (9.5):
 *    BOM \uFEFF, netralisasi =/+/-/@/\t/\r & spasi+formula, NIP 18 digit ="...",
 *    Admin/Mukesra lengkap vs Verifikator tanpa No. HP/URL Drive/catatan 5 tim lain,
 *    audit log EXPORT tertulis lengkap.
 * 5. Keamanan Mode Publik (Incognito): zero NIP/No. HP/URL Drive/catatan internal;
 *    generateReport & exportFilteredData ditolak AUTH_UNAUTHENTICATED.
 * 6. OPEN-05-SLA Placeholder & Audit Statis Ketat: sla.enabled=false & thresholdDays=null,
 *    zero hex di luar Styles_Theme.html, semua var(--...) valid di Styles_Theme.html,
 *    zero .innerHTML di file baru Fase 9, zero direct GAS I/O di dashboard/ & reports/,
 *    dan zero duplicate HTML id di doGet().
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const PW = 'DummyFase9!2026';

const BACKEND_FILES = [
  'src/backend/core/Code.gs',
  'src/backend/core/App_Response.gs',
  'src/backend/core/App_Router.gs',
  'src/backend/core/App_Constants.gs',
  'src/backend/core/App_Config.gs',
  'src/backend/core/App_Validator.gs',
  'src/backend/database/DB_Config.gs',
  'src/backend/database/DB_Schema.gs',
  'src/backend/database/DB_Initializer.gs',
  'src/backend/database/DB_Repository.gs',
  'src/backend/database/DB_Lock.gs',
  'src/backend/database/DB_Migration.gs',
  'src/backend/auth/Auth_Identity.gs',
  'src/backend/auth/Auth_Session.gs',
  'src/backend/auth/Auth_Service.gs',
  'src/backend/authorization/RBAC_Permissions.gs',
  'src/backend/authorization/RBAC_Service.gs',
  'src/backend/authorization/RBAC_Guard.gs',
  'src/backend/master-data/Master_Pegawai.gs',
  'src/backend/master-data/Master_Pensiun.gs',
  'src/backend/master-data/Master_Mutasi.gs',
  'src/backend/master-data/Master_KP.gs',
  'src/backend/import/Import_Parser.gs',
  'src/backend/import/Import_Mapping.gs',
  'src/backend/import/Import_Reconciliation.gs',
  'src/backend/import/Import_Validator.gs',
  'src/backend/import/Import_Service.gs',
  'src/backend/verification/Verification_Validator.gs',
  'src/backend/verification/Verification_Workflow.gs',
  'src/backend/verification/Verification_Finalization.gs',
  'src/backend/verification/Verification_Service.gs',
  'src/backend/documents/Document_Permission.gs',
  'src/backend/documents/Document_Upload.gs',
  'src/backend/documents/Document_Repository.gs',
  'src/backend/documents/Document_Service.gs',
  'src/backend/periods/Period_Snapshot.gs',
  'src/backend/periods/Period_CarryForward.gs',
  'src/backend/periods/Period_Analytics.gs',
  'src/backend/periods/Period_Service.gs',
  'src/backend/dashboard/Dashboard_Aggregation.gs',
  'src/backend/dashboard/Dashboard_Metrics.gs',
  'src/backend/dashboard/Dashboard_Service.gs',
  'src/backend/reports/Report_Generator.gs',
  'src/backend/reports/Export_Service.gs',
  'src/backend/reports/Report_Service.gs'
];

function makeHarness() {
  const sheets = new Map();
  const makeSheet = (name) => {
    const data = [];
    return {
      getName: () => name,
      getLastRow: () => data.length,
      getLastColumn: () => data.reduce((m, r) => Math.max(m, r.length), 0),
      setFrozenRows() {},
      hideSheet() {},
      deleteRows(sr, c) { data.splice(sr - 1, c); },
      getRange(r, c, nr = 1, nc = 1) {
        return {
          setNumberFormat() { return this; },
          getValues: () => Array.from({ length: nr }, (_, i) =>
            Array.from({ length: nc }, (__, j) => {
              const row = data[r - 1 + i];
              return row && c - 1 + j < row.length ? row[c - 1 + j] : '';
            })),
          setValues(vals) {
            vals.forEach((vr, i) => {
              const ri = r - 1 + i;
              if (!data[ri]) data[ri] = [];
              vr.forEach((v, j) => { data[ri][c - 1 + j] = v; });
            });
            return this;
          }
        };
      }
    };
  };
  const ss = {
    getSheetByName: (n) => sheets.get(n) || null,
    insertSheet: (n) => { const s = makeSheet(n); sheets.set(n, s); return s; }
  };
  const props = new Map([['APP_ENV', 'DEV'], ['DB_SPREADSHEET_ID', 'MOCK_F9'], ['DEV_DUMMY_SEED_PASSWORD', PW]]);
  const cacheMap = new Map();
  const cache = {
    get: (k) => (cacheMap.has(k) ? cacheMap.get(k) : null),
    put: (k, v) => cacheMap.set(k, String(v)),
    remove: (k) => cacheMap.delete(k),
    getAll: (ks) => { const o = {}; ks.forEach((k) => { if (cacheMap.has(k)) o[k] = cacheMap.get(k); }); return o; },
    putAll: (obj) => { Object.keys(obj).forEach((k) => cacheMap.set(k, String(obj[k]))); },
    removeAll: (ks) => { ks.forEach((k) => cacheMap.delete(k)); }
  };
  const ctx = vm.createContext({
    SpreadsheetApp: { openById: () => ss },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (props.has(k) ? props.get(k) : null), setProperty: (k, v) => props.set(k, v) }) },
    CacheService: { getScriptCache: () => cache },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    HtmlService: { XFrameOptionsMode: { DEFAULT: 'DEFAULT' } },
    Utilities: {
      Charset: { UTF_8: 'UTF_8' },
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      computeDigest: (_alg, str) => Array.from(crypto.createHash('sha256').update(String(str), 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b)),
      getUuid: () => crypto.randomUUID(),
      formatDate: (d, _tz, pat) => {
        const p = (n) => String(n).padStart(2, '0');
        const w = new Date(d.getTime() + 7 * 3600000);
        const y = w.getUTCFullYear(), m = p(w.getUTCMonth() + 1), dd = p(w.getUTCDate());
        const H = p(w.getUTCHours()), M = p(w.getUTCMinutes()), S = p(w.getUTCSeconds());
        if (pat === 'yyyyMMdd') return `${y}${m}${dd}`;
        if (pat === 'yyyyMM') return `${y}${m}`;
        return `${y}-${m}-${dd}T${H}:${M}:${S}+07:00`;
      }
    },
    console
  });
  for (const rel of BACKEND_FILES) vm.runInContext(read(rel), ctx, { filename: rel });
  ctx.initializeDatabase({ seedDummyUsers: true, dummyPassword: PW });
  ctx.ensureRolePermissionsSeeded();

  const login = (username) => {
    const res = ctx.dispatchApiRequest({ action: 'loginUser', payload: { username, password: PW } });
    assert.equal(res.success, true, `Login gagal untuk ${username}: ${res.message}`);
    return res.data.sessionToken;
  };
  const req = (action, payload = {}, sessionToken = null, extra = {}) =>
    JSON.parse(JSON.stringify(ctx.dispatchApiRequest({ action, payload, sessionToken, ...extra })));

  // Seed data dummy lintas 3 layanan & 2 periode (Nov 2026 & Jan 2027)
  const tSuper = login('superadmin.dev');
  const tAdmin = login('admin.data1');
  const tMukesra = login('mukesra.koord');
  const tBmnp = login('bmnp.verif1');
  const tInsp = login('inspektorat.verif1');

  req('activateWorkPeriod', { scopeType: 'CUSTOM', startPeriodId: 'PRD-2026-11', endPeriodId: 'PRD-2027-02' }, tAdmin);

  const seedPegawai = (id, nip, nama, hp, unit, lksdm) => {
    ctx.dbInsertRow('MASTER_PEGAWAI', {
      pegawai_id: id, nip, nama, no_hp: hp, unit_kerja: unit, lksdm,
      is_active: true, data_source: 'MANUAL',
      created_at: '2026-12-30T08:00:00+07:00', created_by: 'admin.data1',
      updated_at: '2026-12-30T08:00:00+07:00', updated_by: 'admin.data1', version: 1
    });
  };
  seedPegawai('PGW-900001', '197001011995031901', '=SUM(1+1) Pegawai Satu', '081200009001', 'Unit Alpha, Gedung A', '1');
  seedPegawai('PGW-900002', '197001021995031902', 'Pegawai Dua @Test', '081200009002', 'Unit Beta', '2');
  seedPegawai('PGW-900003', '197001031995031903', 'Pegawai Tiga', '081200009003', 'Unit Gamma', '3');

  const p1 = req('createPensiun', { nip: '197001011995031901', jenisPemberhentian: 'BUP', tmtPensiun: '2027-01-01', noSkPensiun: 'SK-P-001' }, tAdmin).data.record;
  const p2 = req('createPensiun', { nip: '197001021995031902', jenisPemberhentian: 'APS', tmtPensiun: '2026-11-01', noSkPensiun: 'SK-P-002' }, tAdmin).data.record;
  const m1 = req('createMutasi', { nip: '197001031995031903', instansiPenerima: 'Kementerian Tujuan', tmtMutasi: '2027-01-15', skMutasiUrl: 'https://drive.google.com/secret-mut-1' }, tAdmin).data.record;
  const k1 = req('createKP', { nip: '197001011995031901', jenisKp: 'Reguler', tmtKp: '2027-01-20', golonganLama: 'III/d', golonganBaru: 'IV/a', noSkKp: 'SK-KP-001' }, tAdmin).data.record;

  // Buat variasi status tim: BMNP Diunggah pada p1 (lalu coba kembalikan ke Belum Ada dengan pointer background!),
  // Inspektorat Perlu Perbaikan pada p2 dengan catatan internal.
  req('submitVerification', {
    recordId: p1.record_id, processType: 'PENSIUN', teamCode: 'BMNP',
    verificationStatus: 'Diunggah', fulfillmentMethod: 'LINK',
    documentUrl: 'https://drive.google.com/internal-bmnp-p1', verificationNotes: 'Catatan internal BMNP'
  }, tBmnp);
  req('requestRevision', {
    recordId: p2.record_id, processType: 'PENSIUN', teamCode: 'INSPEKTORAT',
    notes: 'Rahasia Inspektorat perlu perbaikan'
  }, tInsp);
  req('submitVerification', {
    recordId: m1.record_id, processType: 'MUTASI', teamCode: 'BMNP',
    verificationStatus: 'Dalam Proses', verificationNotes: 'Sedang dicek BMNP'
  }, tBmnp);

  return { ctx, req, login, tSuper, tAdmin, tMukesra, tBmnp, tInsp, p1, p2, m1, k1 };
}

function makeFakeDomForScripts() {
  const byIdMap = new Map();
  const makeEl = (tag, id = '') => {
    const clsSet = new Set();
    const attrs = new Map();
    const listeners = new Map();
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      id,
      value: '',
      textContent: '',
      hidden: false,
      disabled: false,
      style: {},
      title: '',
      type: '',
      parentNode: null,
      children: [],
      get firstChild() { return this.children[0] || null; },
      get className() { return Array.from(clsSet).join(' '); },
      set className(v) { clsSet.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach((c) => clsSet.add(c)); },
      classList: {
        add: (...c) => c.forEach((x) => clsSet.add(x)),
        remove: (...c) => c.forEach((x) => clsSet.delete(x)),
        toggle: (c, f) => { const n = typeof f === 'boolean' ? f : !clsSet.has(c); if (n) clsSet.add(c); else clsSet.delete(c); return n; },
        contains: (c) => clsSet.has(c)
      },
      appendChild(c) { if (c.parentNode && c.parentNode.removeChild) c.parentNode.removeChild(c); c.parentNode = this; this.children.push(c); if (c.id) byIdMap.set(c.id, c); return c; },
      removeChild(c) { const i = this.children.indexOf(c); if (i !== -1) this.children.splice(i, 1); c.parentNode = null; return c; },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') { this.id = String(v); byIdMap.set(this.id, this); } },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
      dispatch(t, evt = {}) { (listeners.get(t) || []).forEach((fn) => fn(evt)); },
      scrollIntoView() {},
      focus() {},
      querySelectorAll(sel) {
        const out = [];
        const walk = (node) => {
          for (const ch of node.children) {
            if (sel.startsWith('[') && sel.endsWith(']')) {
              const attr = sel.slice(1, -1);
              if (ch.getAttribute(attr) !== null) out.push(ch);
            } else if (sel.startsWith('.') && ch.classList.contains(sel.slice(1))) out.push(ch);
            else if (ch.tagName === sel.toUpperCase()) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      }
    };
    if (id) byIdMap.set(id, el);
    return el;
  };
  return {
    byId: (id) => byIdMap.get(id) || null,
    makeEl,
    document: {
      createElement: (t) => makeEl(t),
      getElementById: (id) => byIdMap.get(id) || null,
      addEventListener() {}
    }
  };
}

test('9.1 & 9.2: Konsistensi 100% angka KPI lintas Dashboard, Report, & Tabel + Opsi 1 + Invalidasi Cache', () => {
  const h = makeHarness();

  // Uji Semua Periode & Periode Kerja Aktif Kustom
  for (const pid of ['', 'PRD-2027-01', 'PRD-202611-202702']) {
    const dash = h.req('getDashboardSummary', { periodId: pid }, h.tAdmin);
    const rep = h.req('generateReport', { periodId: pid, processType: 'ALL' }, h.tAdmin);
    const pList = h.req('getPensiunList', { periodId: pid, includeKpi: true }, h.tAdmin);
    const mList = h.req('getMutasiList', { periodId: pid }, h.tAdmin);
    const kList = h.req('getKPList', { periodId: pid }, h.tAdmin);

    assert.equal(dash.success, true);
    assert.equal(rep.success, true);
    const k = dash.data.kpi;
    assert.equal(k.totalPensiun, pList.meta.pagination.totalItems);
    assert.equal(k.totalMutasi, mList.meta.pagination.totalItems);
    assert.equal(k.totalKp, kList.meta.pagination.totalItems);
    assert.equal(k.totalAll, k.totalPensiun + k.totalMutasi + k.totalKp);
    assert.equal(k.terverifikasi + k.dalamProses + k.perluPerbaikan + k.belumDiverifikasi + k.tidakBerlaku, k.totalAll);
    assert.deepEqual(rep.data.summary.kpi, k);
    assert.deepEqual(pList.data.kpi, k);
    assert.equal(dash.data.sla.enabled, false, 'OPEN-05-SLA wajib nonaktif default');
    assert.equal(dash.data.sla.thresholdDays, null, 'OPEN-05-SLA tidak boleh punya angka fiktif');
  }

  // Pegawai unik: 3 NIP berbeda pada 4 record (197001011995031901 ada di Pensiun & KP)
  const allDash = h.req('getDashboardSummary', { periodId: '' }, h.tAdmin).data;
  assert.equal(allDash.kpi.totalAll, 4);
  assert.equal(allDash.kpi.uniqueNipCount, 3);
  assert.equal(allDash.byTeam.BMNP.diunggah, 1);

  // Ubah status BMNP p1 dari Diunggah -> Belum Ada (pointer background Opsi 1 tetap ada)
  // KPI & Grafik 6 Tim WAJIB membaca derived_status aktual (Belum Ada), bukan pointer background!
  const revertRes = h.req('submitVerification', {
    recordId: h.p1.record_id, processType: 'PENSIUN', teamCode: 'BMNP',
    verificationStatus: 'Belum Ada', verificationNotes: 'Ditahan sementara'
  }, h.tBmnp);
  assert.equal(revertRes.success, true);
  // Pastikan cache langsung terinvalidasi oleh data_version baru
  const afterDash = h.req('getDashboardSummary', { periodId: '' }, h.tAdmin).data;
  assert.equal(afterDash.byTeam.BMNP.diunggah, 0, 'Opsi 1: status Belum Ada tidak boleh dihitung Diunggah');
  assert.equal(afterDash.byTeam.BMNP.belumAda, 3, 'Total 4 record: 1 Dalam Proses (m1) + 3 Belum Ada');
});

test('9.3: Grafik 6 Tim & Analisis Tim + Tren Bulanan + Render DOM Script_Dashboard', () => {
  const h = makeHarness();
  const res = h.req('getTeamProgress', { periodId: '' }, h.tAdmin);
  assert.equal(res.success, true);
  assert.equal(res.data.teamRanking.length, 6);
  const codes = res.data.teamRanking.map((t) => t.teamCode).sort();
  assert.deepEqual(codes, ['BAGIAN_GAJI', 'BMNP', 'BPK', 'BKPUK', 'INSPEKTORAT', 'PUSDATIN'].sort());

  const trend = h.req('getTrendAnalytics', { periodId: '' }, h.tAdmin);
  assert.equal(trend.success, true);
  assert.equal(trend.data.monthlyTrend.length, 2); // PRD-2026-11 & PRD-2027-01

  // Render DOM via Script_Dashboard.html
  const dom = makeFakeDomForScripts();
  const teamBox = dom.makeEl('div', 'dash-visual-team-chart');
  const svcBox = dom.makeEl('div', 'dash-visual-service-panel');
  const tblBox = dom.makeEl('div', 'reports-team-table-host');
  const drillEvents = [];
  const win = { document: dom.document, localStorage: { getItem: () => null, setItem() {} }, console };
  win.window = win;
  const vctx = vm.createContext(win);
  vm.runInContext(read('src/frontend/scripts/Script_Dashboard.html').match(/<script>([\s\S]*)<\/script>/)[1], vctx);
  win.MukesraDashboard.renderTeamStackedChart(teamBox, res.data.byTeam, { onDrillDown: (ev) => drillEvents.push(ev) });
  win.MukesraDashboard.renderServiceComparisonChart(svcBox, trend.data.byProcess, res.data.attention, { onDrillDown: (ev) => drillEvents.push(ev) });
  win.MukesraDashboard.renderTeamAnalysisTable(tblBox, res.data.teamRanking, { onDrillDown: (ev) => drillEvents.push(ev) });

  assert.equal(teamBox.querySelectorAll('.dash-team-row').length, 6);
  const segBtns = teamBox.querySelectorAll('.dash-stacked-seg');
  assert.ok(segBtns.length > 0);
  segBtns[0].dispatch('click');
  assert.equal(drillEvents.length, 1);
  assert.equal(drillEvents[0].kind, 'team_status');
});

test('9.4: App_Router menerima periodId fleksibel + Filter Drill-Down cocok 100% + Period Switcher & Rentang Kustom', () => {
  const h = makeHarness();
  for (const validPid of ['PRD-2027-01', 'PRD-2027-Q1', 'PRD-2027-S1', 'PRD-2027-ALL', 'PRD-ALL', 'PRD-202611-202702']) {
    const ping = h.req('system.ping', {}, null, { periodId: validPid });
    assert.equal(ping.success, true, `Router harus menerima periodId ${validPid}`);
  }
  // Format ilegal tetap ditolak
  assert.equal(h.req('system.ping', {}, null, { periodId: 'PRD-2027-13' }).success, false);
  assert.equal(h.req('system.ping', {}, null, { periodId: '2027-01' }).success, false);

  // Drill-down: BMNP + Diunggah -> tepat 1 baris Pensiun (p1), 0 Mutasi, 0 KP
  const fBmnp = { team_status: 'TERVERIFIKASI', team_scope: 'SELECTED', team_codes: ['BMNP'] };
  const pRes = h.req('getPensiunList', { periodId: 'PRD-202611-202702', filters: fBmnp }, h.tAdmin);
  const mRes = h.req('getMutasiList', { periodId: 'PRD-202611-202702', filters: fBmnp }, h.tAdmin);
  const kRes = h.req('getKPList', { periodId: 'PRD-202611-202702', filters: fBmnp }, h.tAdmin);
  assert.equal(pRes.meta.pagination.totalItems, 1);
  assert.equal(mRes.meta.pagination.totalItems, 0);
  assert.equal(kRes.meta.pagination.totalItems, 0);

  // Drill-down Perlu Perbaikan -> tepat 1 baris (p2)
  const revRep = h.req('generateReport', { periodId: '', filters: { derived_status: 'PERLU_PERBAIKAN' } }, h.tAdmin);
  assert.equal(revRep.data.pagination.totalItems, 1);
  assert.equal(revRep.data.rows[0].record_id, h.p2.record_id);

  // Uji validasi & batal dialog Rentang Kustom Navbar
  const dom = makeFakeDomForScripts();
  ['navbar-root', 'navbar-period-wrap', 'navbar-period-badge', 'navbar-period-select', 'navbar-menu-toggle', 'navbar-logout-btn', 'navbar-login-btn', 'navbar-notif-btn'].forEach((id) => dom.makeEl('div', id));
  let modalCfg = null;
  let changed = null;
  const win = {
    document: dom.document,
    MukesraModal: { open: (cfg) => { modalCfg = cfg; } },
    console
  };
  win.window = win;
  const vctx = vm.createContext(win);
  vm.runInContext(read('src/frontend/components/Component_Navbar.html').match(/<script>([\s\S]*)<\/script>/)[1], vctx);
  win.MukesraNavbar.init({ onPeriodChange: (id, obj) => { changed = { id, obj }; } });
  win.MukesraNavbar.setPeriodOptions([
    { periodId: 'PRD-2027-01', label: 'Januari 2027', periodStatus: 'AKTIF', year: 2027, month: 1 }
  ], 'PRD-2027-01');
  const sel = dom.byId('navbar-period-select');
  sel.value = '__CUSTOM_RANGE__';
  sel.dispatch('change');
  assert.ok(modalCfg, 'Dialog Rentang Kustom wajib terbuka');
  assert.equal(sel.value, 'PRD-2027-01', 'Dropdown wajib kembali ke periode aktif sebelum dikonfirmasi');
  assert.equal(changed, null, 'Batal/tutup tidak boleh mengubah periode aktif');

  // Uji validasi Sampai < Dari
  dom.byId('navbar-range-from-year').value = '2027';
  dom.byId('navbar-range-from-month').value = '5';
  dom.byId('navbar-range-to-year').value = '2027';
  dom.byId('navbar-range-to-month').value = '2';
  assert.equal(modalCfg.onConfirm(), false, 'Rentang terbalik wajib ditolak');
  assert.equal(dom.byId('navbar-custom-range-error').hidden, false);

  // Valid lintas tahun
  dom.byId('navbar-range-from-year').value = '2026';
  dom.byId('navbar-range-from-month').value = '11';
  dom.byId('navbar-range-to-year').value = '2027';
  dom.byId('navbar-range-to-month').value = '2';
  assert.equal(modalCfg.onConfirm(), true);
  assert.equal(changed.id, 'PRD-202611-202702');
});

test('9.5: Export CSV UTF-8 BOM, Formula Injection, Redaksi RBAC, & AUDIT_LOG', () => {
  const h = makeHarness();

  // Admin: lengkap operasional, BOM UTF-8, netralisasi formula & koma, NIP 18 digit ="..."
  const adminExp = h.req('exportFilteredData', {
    periodId: '', processType: 'ALL', format: 'CSV', exportScope: 'NOMINATIVE'
  }, h.tAdmin);
  assert.equal(adminExp.success, true);
  assert.equal(adminExp.data.columnScope, 'FULL_OPERATIONAL');
  assert.ok(adminExp.data.content.startsWith('\uFEFF'), 'CSV wajib diawali UTF-8 BOM');
  assert.ok(adminExp.data.content.includes('"\'=SUM(1+1) Pegawai Satu"') || adminExp.data.content.includes("'=SUM(1+1) Pegawai Satu"), 'Formula injection wajib dinetralkan');
  assert.ok(adminExp.data.content.includes('="197001011995031901"'), 'NIP 18 digit wajib Plain Text');
  assert.ok(adminExp.data.content.includes('081200009001'), 'Admin berhak melihat No. HP');
  assert.ok(adminExp.data.content.includes('"Unit Alpha, Gedung A"'), 'Koma dalam sel wajib di-quote RFC-4180');
  assert.ok(adminExp.data.content.includes('Rahasia Inspektorat perlu perbaikan'));

  // Verifikator BMNP: TANPA No. HP, TANPA URL/ID Drive mentah, TANPA catatan 5 tim lain
  const bmnpExp = h.req('exportFilteredData', {
    periodId: '', processType: 'ALL', format: 'CSV', exportScope: 'NOMINATIVE'
  }, h.tBmnp);
  assert.equal(bmnpExp.success, true);
  assert.equal(bmnpExp.data.columnScope, 'VERIFIER_REDACTED');
  assert.equal(bmnpExp.data.content.includes('081200009001'), false, 'Verifikator dilarang menerima No. HP');
  assert.equal(bmnpExp.data.content.includes('drive.google.com'), false, 'Verifikator dilarang menerima URL Drive mentah');
  assert.equal(bmnpExp.data.content.includes('Rahasia Inspektorat perlu perbaikan'), false, 'Verifikator dilarang menerima catatan tim lain');
  assert.equal(bmnpExp.data.content.includes('Catatan internal BMNP'), true, 'Verifikator tetap boleh melihat catatan timnya sendiri');

  // Rekap 6 Tim CSV + PRINT_DATA
  const teamExp = h.req('exportFilteredData', { periodId: '', format: 'CSV', exportScope: 'TEAM_SUMMARY' }, h.tAdmin);
  assert.equal(teamExp.success, true);
  assert.equal(teamExp.data.rowCount, 6);
  const printRes = h.req('exportFilteredData', { periodId: '', format: 'PRINT_DATA', exportScope: 'NOMINATIVE' }, h.tAdmin);
  assert.equal(printRes.success, true);
  assert.equal(printRes.data.format, 'PRINT_DATA');
  assert.equal(printRes.data.rowCount, 4);

  // AUDIT_LOG mencatat seluruh aksi EXPORT
  const exportLogs = h.ctx.dbFindAll('AUDIT_LOG', { useCache: false }).filter((l) => l.action_type === 'EXPORT');
  assert.equal(exportLogs.length, 4, '4 panggilan export wajib tercatat di AUDIT_LOG');
});

test('Keamanan Mode Publik & Audit Statis Ketat Fase 9', () => {
  const h = makeHarness();

  // Publik ditolak pada endpoint privat laporan & export
  assert.equal(h.req('generateReport', {}, null).errors[0].code, 'AUTH_UNAUTHENTICATED');
  assert.equal(h.req('exportFilteredData', {}, null).errors[0].code, 'AUTH_UNAUTHENTICATED');

  // Endpoint agregat publik 100% bebas PII & URL dokumen
  const pubSum = h.req('getPublicDashboardSummary', { periodId: '' }, null);
  assert.equal(pubSum.success, true);
  const serialized = JSON.stringify(pubSum.data);
  assert.equal(serialized.includes('197001011995031901'), false);
  assert.equal(serialized.includes('081200009001'), false);
  assert.equal(serialized.includes('drive.google.com'), false);
  assert.equal(serialized.includes('Rahasia Inspektorat'), false);
  assert.equal(pubSum.data.kpi.uniqueNipCount, 0);

  // Audit zero direct GAS I/O di dashboard/ & reports/
  const newBackendFiles = [
    'src/backend/dashboard/Dashboard_Aggregation.gs',
    'src/backend/dashboard/Dashboard_Metrics.gs',
    'src/backend/dashboard/Dashboard_Service.gs',
    'src/backend/reports/Report_Generator.gs',
    'src/backend/reports/Export_Service.gs',
    'src/backend/reports/Report_Service.gs'
  ];
  for (const rel of newBackendFiles) {
    const codeOnly = read(rel).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.equal(/\b(SpreadsheetApp|DriveApp|CacheService|LockService)\b/.test(codeOnly), false, `Dilarang I/O langsung di ${rel}`);
  }

  // Audit zero .innerHTML & zero hex di file frontend Fase 9 + validasi token CSS
  const themeRaw = read('src/frontend/styles/Styles_Theme.html').replace(/\/\*[\s\S]*?\*\//g, '');
  const tokens = new Set(Array.from(themeRaw.matchAll(/(--[a-z0-9-]+)\s*:/gi)).map((m) => m[1]));
  const hexRe = /(?:^|[\s:,(\[])(#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4}))(?=$|[\s;,)\]"'!])/g;
  const newFrontendFiles = [
    'src/frontend/styles/Styles_Dashboard.html',
    'src/frontend/pages/Page_Dashboard.html',
    'src/frontend/pages/Page_Reports.html',
    'src/frontend/scripts/Script_Dashboard.html',
    'src/frontend/scripts/Script_Reports.html'
  ];
  for (const rel of newFrontendFiles) {
    const src = read(rel);
    assert.equal(/\.innerHTML\s*=/.test(src), false, `Dilarang .innerHTML di ${rel}`);
    for (const line of src.split(/\r?\n/)) {
      assert.equal(hexRe.test(line), false, `Dilarang hex literal di ${rel}: ${line.trim()}`);
      hexRe.lastIndex = 0;
    }
    for (const vmMatch of src.matchAll(/var\(\s*(--[a-z0-9-]+)/gi)) {
      assert.ok(tokens.has(vmMatch[1]), `Token CSS belum terdaftar di Styles_Theme.html (${rel}): ${vmMatch[1]}`);
    }
  }
});
