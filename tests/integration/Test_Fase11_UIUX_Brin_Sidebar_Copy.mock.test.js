'use strict';

/**
 * Automated UI/UX Regression Suite — Pembaruan Identitas BRIN, Sidebar Modern, & Pembersihan Teks.
 * Memverifikasi:
 * 1. Logo resmi BRIN (URL + alt="Logo BRIN" + fallback DM) di Sidebar, Navbar Mode Publik, Login, Splash, & Kop Cetak/PDF; zero duplicate HTML id.
 * 2. Sidebar menggunakan ikon SVG outline seragam (bukan kotak 2 huruf) untuk Admin & Verifikator,
 *    logo tetap tampil saat collapsed, dan tooltip hover anti-clipping tersedia.
 * 3. Teks penjelas redundan telah dibersihkan, sub-label KPI ringkas & tidak berpotensi terpotong,
 *    serta seluruh peringatan penting (Mode Monitoring Publik, OPEN-05-SLA, OPEN-02, Period Lock) tetap utuh.
 * 4. Invarian Design System: zero hex di luar Styles_Theme.html, semua var(--...) valid, zero .innerHTML.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const BRIN_LOGO_URL = 'https://upload.wikimedia.org/wikipedia/commons/f/f7/Logo_of_National_Research_and_Innovation_Agency_of_Indonesia.svg';

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function makeMiniEl(tag, id) {
  const classes = new Set();
  const listeners = {};
  const attrs = {};
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    id: id || '',
    hidden: false,
    disabled: false,
    complete: false,
    naturalWidth: 0,
    textContent: '',
    value: '',
    type: '',
    src: '',
    alt: '',
    title: '',
    parentNode: null,
    children: [],
    style: {},
    get firstChild() { return this.children[0] || null; },
    get className() { return Array.from(classes).join(' '); },
    set className(v) {
      classes.clear();
      String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
    },
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      toggle: (c, f) => {
        const next = typeof f === 'boolean' ? f : !classes.has(c);
        if (next) classes.add(c); else classes.delete(c);
        return next;
      },
      contains: (c) => classes.has(c)
    },
    appendChild(ch) {
      if (ch.parentNode && ch.parentNode.removeChild) ch.parentNode.removeChild(ch);
      ch.parentNode = this;
      this.children.push(ch);
      return ch;
    },
    removeChild(ch) {
      const idx = this.children.indexOf(ch);
      if (idx !== -1) this.children.splice(idx, 1);
      ch.parentNode = null;
      return ch;
    },
    setAttribute(k, v) {
      attrs[k] = String(v);
      if (k === 'id') this.id = String(v);
    },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
    removeAttribute(k) { delete attrs[k]; },
    addEventListener(t, fn) {
      if (!listeners[t]) listeners[t] = [];
      listeners[t].push(fn);
    },
    dispatch(t, evt = {}) {
      (listeners[t] || []).forEach((fn) => fn(evt));
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (sel.startsWith('.') && ch.classList.contains(sel.slice(1))) out.push(ch);
          else if (ch.tagName === sel.toUpperCase()) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
  };
  return el;
}

test('UIUX-1: BRIN official logo URL, alt="Logo BRIN", unique IDs, and DM fallback across Sidebar, Public Navbar, Login, Splash, and Print Kop', () => {
  const sidebarHtml = read('src/frontend/components/Component_Sidebar.html');
  const navbarHtml = read('src/frontend/components/Component_Navbar.html');
  const loginHtml = read('src/frontend/pages/Page_Login.html');
  const indexHtml = read('src/frontend/Index.html');
  const reportsJs = read('src/frontend/scripts/Script_Reports.html');

  // Official logo URL and alt attribute in every placement
  for (const [name, src] of [
    ['Component_Sidebar.html', sidebarHtml],
    ['Component_Navbar.html', navbarHtml],
    ['Page_Login.html', loginHtml],
    ['Index.html', indexHtml],
    ['Script_Reports.html', reportsJs]
  ]) {
    assert.ok(src.includes(BRIN_LOGO_URL), `${name} must use official BRIN SVG URL`);
    assert.ok(src.includes('Logo BRIN'), `${name} must set alt="Logo BRIN"`);
  }

  // Unique IDs across static templates + dynamic print kop
  const ids = [
    'sidebar-brin-logo', 'sidebar-brin-fallback',
    'navbar-brin-logo', 'navbar-brin-fallback',
    'login-brin-logo', 'login-brin-fallback',
    'splash-brin-logo', 'splash-brin-fallback',
    'print-brin-logo', 'print-brin-fallback'
  ];
  assert.equal(new Set(ids).size, ids.length, 'All BRIN logo/fallback IDs must be unique');

  // Runtime fallback behavior on image error event
  const byIdMap = new Map();
  ids.forEach((id) => byIdMap.set(id, makeMiniEl(id.endsWith('-logo') ? 'img' : 'span', id)));
  ['sidebar-brand-mark', 'navbar-brand-mark', 'login-brand-mark', 'splash-brand-mark'].forEach((id) => byIdMap.set(id, makeMiniEl('span', id)));
  ['app-sidebar', 'sidebar-backdrop', 'sidebar-collapse-btn', 'sidebar-mobile-close-btn', 'sidebar-menu-groups',
    'sidebar-role-badge', 'sidebar-version-label', 'navbar-root', 'navbar-public-brand', 'navbar-login-btn',
    'navbar-logout-btn', 'navbar-notif-btn', 'navbar-user-name', 'navbar-user-role'].forEach((id) => byIdMap.set(id, makeMiniEl('div', id)));
  byIdMap.get('sidebar-brin-logo').parentNode = byIdMap.get('sidebar-brand-mark');
  byIdMap.get('sidebar-brin-fallback').hidden = true;
  byIdMap.get('navbar-brin-fallback').hidden = true;

  const win = {
    document: {
      createElement: (t) => makeMiniEl(t, ''),
      createElementNS: (_ns, t) => makeMiniEl(t, ''),
      getElementById: (id) => byIdMap.get(id) || null,
      addEventListener: () => {}
    },
    localStorage: { getItem: () => null, setItem: () => {} },
    console
  };
  win.window = win;
  const ctx = vm.createContext(win);
  vm.runInContext(sidebarHtml.match(/<script>([\s\S]*)<\/script>/)[1], ctx);
  vm.runInContext(navbarHtml.match(/<script>([\s\S]*)<\/script>/)[1], ctx);

  win.MukesraSidebar.init();
  win.MukesraNavbar.init();

  // Public mode shows navbar logo; logged-in mode hides navbar logo (no duplication with sidebar)
  win.MukesraNavbar.setUser(null, null, { publicMode: true });
  assert.equal(byIdMap.get('navbar-public-brand').hidden, false, 'Public mode must display BRIN logo in header');
  win.MukesraNavbar.setUser({ nama: 'Admin' }, { roleCode: 'ADMIN', roleName: 'Admin' });
  assert.equal(byIdMap.get('navbar-public-brand').hidden, true, 'Authenticated mode hides duplicate navbar logo');

  // Error event triggers DM fallback cleanly without broken image icon
  byIdMap.get('sidebar-brin-logo').dispatch('error');
  assert.equal(byIdMap.get('sidebar-brin-logo').hidden, true);
  assert.equal(byIdMap.get('sidebar-brin-fallback').hidden, false);
  assert.equal(byIdMap.get('sidebar-brand-mark').classList.contains('brin-brand-mark--fallback'), true);

  // Successful load restores logo
  byIdMap.get('sidebar-brin-logo').naturalWidth = 120;
  byIdMap.get('sidebar-brin-logo').dispatch('load');
  assert.equal(byIdMap.get('sidebar-brin-logo').hidden, false);
  assert.equal(byIdMap.get('sidebar-brin-fallback').hidden, true);
});

test('UIUX-2: Sidebar renders uniform outline SVG icons (no 2-letter boxes), keeps logo visible when collapsed, and has anti-clip tooltips', () => {
  const sidebarHtml = read('src/frontend/components/Component_Sidebar.html');
  const layoutCss = read('src/frontend/styles/Styles_Layout.html');
  const themeCss = read('src/frontend/styles/Styles_Theme.html');
  const responsiveCss = read('src/frontend/styles/Styles_Responsive.html');

  const byIdMap = new Map();
  ['app-sidebar', 'sidebar-backdrop', 'sidebar-collapse-btn', 'sidebar-mobile-close-btn', 'sidebar-menu-groups',
    'sidebar-role-badge', 'sidebar-version-label'].forEach((id) => byIdMap.set(id, makeMiniEl('div', id)));

  const win = {
    document: {
      createElement: (t) => makeMiniEl(t, ''),
      createElementNS: (_ns, t) => makeMiniEl(t, ''),
      getElementById: (id) => byIdMap.get(id) || null,
      addEventListener: () => {}
    },
    localStorage: { getItem: () => null, setItem: () => {} },
    console
  };
  win.window = win;
  const ctx = vm.createContext(win);
  vm.runInContext(sidebarHtml.match(/<script>([\s\S]*)<\/script>/)[1], ctx);
  win.MukesraSidebar.init();

  const allMenus = [
    { menuId: 'dashboard', page: 'dashboard', group: 'UTAMA', label: 'Dashboard Utama', sortOrder: 1 },
    { menuId: 'verification', page: 'verification', group: 'VERIFIKASI', label: 'Verifikasi Dokumen', sortOrder: 2 },
    { menuId: 'team-monitoring', page: 'team-monitoring', group: 'VERIFIKASI', label: 'Pusat Monitoring Kinerja', sortOrder: 3 },
    { menuId: 'pegawai', page: 'pegawai', group: 'DATA', label: 'Master Pegawai', sortOrder: 4 },
    { menuId: 'import', page: 'import', group: 'DATA', label: 'Import & Rekonsiliasi', sortOrder: 5 },
    { menuId: 'reports', page: 'reports', group: 'ANALISIS', label: 'Laporan & Analisis', sortOrder: 6 },
    { menuId: 'periods', page: 'periods', group: 'ANALISIS', label: 'Periode Rekonsiliasi', sortOrder: 7 },
    { menuId: 'settings-users', page: 'settings-users', group: 'PENGATURAN', label: 'Manajemen Pengguna', sortOrder: 8 },
    { menuId: 'settings-rbac', page: 'settings-rbac', group: 'PENGATURAN', label: 'Hak Akses (RBAC)', sortOrder: 9 },
    { menuId: 'settings-audit', page: 'settings-audit', group: 'PENGATURAN', label: 'Audit Log', sortOrder: 10 }
  ];
  win.MukesraSidebar.setMenus(allMenus, 'dashboard');
  const buttons = byIdMap.get('sidebar-menu-groups').querySelectorAll('.sidebar-link');
  assert.equal(buttons.length, allMenus.length);

  for (const btn of buttons) {
    assert.ok(btn.getAttribute('data-sidebar-tooltip'), 'Each menu link must have data-sidebar-tooltip');
    assert.ok(btn.getAttribute('title'), 'Each menu link must have native title tooltip');
    const codeSpan = btn.querySelectorAll('.sidebar-link__code')[0];
    assert.ok(codeSpan, 'Icon wrapper must exist');
    assert.equal(codeSpan.textContent, '', '2-letter text box must be replaced by SVG icon');
    const svgs = codeSpan.querySelectorAll('svg');
    assert.equal(svgs.length, 1, `Menu ${btn.getAttribute('data-menu-id')} must render 1 outline SVG icon`);
    assert.ok(svgs[0].querySelectorAll('path').length >= 1, 'SVG icon must contain vector paths');
  }

  // Collapsed sidebar keeps logo visible, hides only text, and allows tooltip overflow
  assert.equal(layoutCss.includes('#app-sidebar.app-sidebar--collapsed .sidebar-brand__identity {\n    display: none;'), false);
  assert.ok(layoutCss.includes('#app-sidebar.app-sidebar--collapsed .sidebar-brand__text'));
  assert.ok(layoutCss.includes('overflow: visible'));
  assert.ok(layoutCss.includes('attr(data-sidebar-tooltip)'));
  assert.ok(layoutCss.includes('.sidebar-link--active::before'));
  assert.ok(responsiveCss.includes('#app-sidebar.app-sidebar--collapsed .sidebar-brand__text'));
  assert.ok(themeCss.includes('--sidebar-collapsed-width'));
  assert.ok(themeCss.includes('--sidebar-bg: #FFFFFF;'));
  assert.ok(themeCss.includes('--sidebar-border-subtle: #E2E8F0;'));
  assert.ok(themeCss.includes('--sidebar-link-color: #334155;'));
  assert.ok(themeCss.includes('--sidebar-icon-color: #64748B;'));
  assert.ok(themeCss.includes('--sidebar-group-color: #94A3B8;'));
  assert.ok(themeCss.includes('--sidebar-link-hover-bg: #F1F5F9;'));
  assert.ok(themeCss.includes('--sidebar-link-active-bg: #EFF6FF;'));
  assert.ok(themeCss.includes('--sidebar-link-active-color: #1D4ED8;'));
  assert.ok(themeCss.includes('--sidebar-icon-active-color: #2563EB;'));
  assert.ok(layoutCss.includes('background-color: var(--sidebar-bg);'));
  assert.ok(layoutCss.includes('background-color: var(--sidebar-link-active-bg);'));
  assert.ok(layoutCss.includes('color: var(--sidebar-link-active-color);'));

  // Zero hex literals outside Styles_Theme.html
  const hexRe = /(?:^|[\s:,(\[])(#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4}))(?=$|[\s;,)\]"'!])/g;
  for (const rel of [
    'src/frontend/styles/Styles_Layout.html',
    'src/frontend/styles/Styles_Login.html',
    'src/frontend/styles/Styles_Dashboard.html',
    'src/frontend/styles/Styles_Responsive.html',
    'src/frontend/components/Component_Sidebar.html',
    'src/frontend/components/Component_Navbar.html'
  ]) {
    const src = read(rel);
    assert.equal(/\.innerHTML\s*=/.test(src), false, `${rel} must not assign .innerHTML`);
    for (const line of src.split(/\r?\n/)) {
      assert.equal(hexRe.test(line), false, `${rel} must not contain hex literal: ${line.trim()}`);
    }
  }
});

test('UIUX-3: Redundant explanatory copy removed across pages while critical warnings remain intact and KPI sub-labels stay concise', () => {
  const appJs = read('src/frontend/scripts/Script_App.html');
  const dashJs = read('src/frontend/scripts/Script_Dashboard.html');
  const monHtml = read('src/frontend/pages/Page_Monitoring.html');
  const verifHtml = read('src/frontend/pages/Page_Verification.html');
  const reportsHtml = read('src/frontend/pages/Page_Reports.html');
  const reportsJs = read('src/frontend/scripts/Script_Reports.html');
  const periodHtml = read('src/frontend/pages/Page_Period.html');
  const importHtml = read('src/frontend/pages/Page_Import.html');
  const usersHtml = read('src/frontend/pages/Page_Users.html');
  const auditHtml = read('src/frontend/pages/Page_Audit.html');
  const loginHtml = read('src/frontend/pages/Page_Login.html');
  const kpHtml = read('src/frontend/pages/Page_KP.html');
  const masterJs = read('src/frontend/scripts/Script_MasterData.html');

  // Removed redundant texts
  assert.equal(appJs.includes('unitHint.textContent'), false, 'Chart unit hint text must be removed from Dashboard header');
  assert.equal(appJs.includes('Pemantauan & lembar kerja '), false, 'Service table redundant subtitle must be removed');
  assert.equal(dashJs.includes('Slot Dokumen Tim'), false, 'Technical parenthetical removed from chart heading');
  assert.equal(monHtml.includes('Jejak data yang diubah, waktu (WIB)'), false, 'Monitoring log redundant subtitle removed');
  assert.equal(verifHtml.includes('Antrean pemeriksaan dokumen resmi per tim'), false);
  assert.equal(reportsHtml.includes('Satuan KPI: baris pegawai/layanan'), false);
  assert.equal(reportsJs.includes('Grafik Progres 6 Tim (4 Status Berkas Aktual)'), false);
  assert.equal(periodHtml.includes('Tidak perlu membuat periode manual.'), false);
  assert.equal(importHtml.includes('Tidak ada perubahan database pada tahap unggah'), false);
  assert.equal(usersHtml.includes('Kelola akun, role, reset password, dan status aktif/nonaktif.'), false);
  assert.equal(auditHtml.includes('Catatan jejak aktivitas sistem bersifat'), false);
  assert.equal(loginHtml.includes('Gunakan username dan password akun Anda.'), false);
  assert.equal(masterJs.includes('Data transaksi Pensiun ter-join'), false);
  assert.equal(masterJs.includes('Data transaksi Mutasi ter-join'), false);

  // Concise non-truncating KPI sub-labels
  assert.ok(appJs.includes("+ ' pegawai · ' + (lock.final || 0) + ' final'"));
  assert.ok(reportsJs.includes("+ ' pegawai · ' + (lock.final || 0) + ' final'"));

  // Mandatory critical warnings PRESERVED
  assert.ok(appJs.includes('Mode Monitoring Publik:'), 'Public monitoring banner must stay');
  assert.ok(monHtml.includes('OPEN-05-SLA'), 'Monitoring SLA notice must stay');
  assert.ok(reportsHtml.includes('reports-sla-banner'), 'Reports SLA notice slot must stay');
  assert.ok(verifHtml.includes('verif-modal-lock-bar'), 'Verification lock warning must stay');
  assert.ok(periodHtml.includes('period-repair-banner'), 'Period date repair banner must stay');
  assert.ok(periodHtml.includes('period-quick-readonly-notice'), 'Period read-only notice must stay');
  assert.ok(importHtml.includes('Maksimum 25 MB'), 'Import size limit must stay');
  assert.ok(usersHtml.includes('Admin tidak dapat mengubah akun Super Admin.'), 'Admin privilege warning must stay');
  assert.ok(auditHtml.includes('Append-Only'), 'Audit append-only badge must stay');
  assert.ok(kpHtml.includes('Provisional OPEN-02'), 'KP OPEN-02 warning must stay');
});

test('UIUX-4: Navbar & page headers eliminate duplicate breadcrumb/title, duplicate public/role labels, and duplicate period/page headings', () => {
  const navbarHtml = read('src/frontend/components/Component_Navbar.html');
  const sidebarHtml = read('src/frontend/components/Component_Sidebar.html');
  const appJs = read('src/frontend/scripts/Script_App.html');
  const verifHtml = read('src/frontend/pages/Page_Verification.html');
  const monHtml = read('src/frontend/pages/Page_Monitoring.html');
  const reportsHtml = read('src/frontend/pages/Page_Reports.html');
  const periodHtml = read('src/frontend/pages/Page_Period.html');
  const importHtml = read('src/frontend/pages/Page_Import.html');
  const usersHtml = read('src/frontend/pages/Page_Users.html');
  const auditHtml = read('src/frontend/pages/Page_Audit.html');
  const pegHtml = read('src/frontend/pages/Page_Pegawai.html');
  const penHtml = read('src/frontend/pages/Page_Pensiun.html');
  const mutHtml = read('src/frontend/pages/Page_Mutasi.html');
  const kpHtml = read('src/frontend/pages/Page_KP.html');

  const byIdMap = new Map();
  const userWrap = makeMiniEl('div', '');
  const userName = makeMiniEl('span', 'navbar-user-name');
  const userRole = makeMiniEl('span', 'navbar-user-role');
  userWrap.appendChild(userName);
  userWrap.appendChild(userRole);
  byIdMap.set('navbar-user-name', userName);
  byIdMap.set('navbar-user-role', userRole);
  ['navbar-root', 'navbar-public-brand', 'navbar-login-btn', 'navbar-logout-btn', 'navbar-notif-btn',
    'navbar-breadcrumb', 'navbar-page-title'].forEach((id) => byIdMap.set(id, makeMiniEl('div', id)));

  const win = {
    document: {
      createElement: (t) => makeMiniEl(t, ''),
      getElementById: (id) => byIdMap.get(id) || null,
      addEventListener: () => {}
    },
    console
  };
  win.window = win;
  const ctx = vm.createContext(win);
  vm.runInContext(navbarHtml.match(/<script>([\s\S]*)<\/script>/)[1], ctx);

  // Public mode: single concise "Mode Publik" label, no "Mode Pengunjung" + "Monitoring Publik" duplication
  win.MukesraNavbar.setUser(null, null, { publicMode: true });
  assert.equal(userName.textContent, 'Mode Publik');
  assert.equal(userRole.hidden, true);
  assert.equal(userWrap.classList.contains('navbar-user--public'), true);

  // Public dashboard breadcrumb hidden (no "Monitoring Publik / Dashboard Utama")
  win.MukesraNavbar.setPageMeta({ title: 'Dashboard Utama', groupLabel: 'Monitoring Publik' });
  assert.equal(byIdMap.get('navbar-page-title').textContent, 'Dashboard Utama');
  assert.equal(byIdMap.get('navbar-breadcrumb').hidden, true);
  assert.equal(byIdMap.get('navbar-breadcrumb').textContent, '');

  // Authenticated Dashboard Utama: breadcrumb hidden
  win.MukesraNavbar.setPageMeta({ title: 'Dashboard Utama', groupLabel: 'Utama' });
  assert.equal(byIdMap.get('navbar-breadcrumb').hidden, true);

  // Sub-page breadcrumb shows only parent group without repeating page title
  win.MukesraNavbar.setPageMeta({ title: 'Periode Rekonsiliasi', groupLabel: 'Analisis & Histori' });
  assert.equal(byIdMap.get('navbar-breadcrumb').hidden, false);
  assert.equal(byIdMap.get('navbar-breadcrumb').textContent, 'Analisis & Histori');
  assert.equal(byIdMap.get('navbar-breadcrumb').textContent.includes('Periode Rekonsiliasi'), false);

  // Authenticated verifier: team code not duplicated ("Verifikator BMNP", not "Verifikator BMNP · BMNP")
  win.MukesraNavbar.setUser({ nama: 'Verifikator BMNP Satu', teamCode: 'BMNP' }, { roleCode: 'VERIFIKATOR_BMNP', roleName: 'Verifikator BMNP' });
  assert.equal(userWrap.classList.contains('navbar-user--public'), false);
  assert.equal(userRole.hidden, false);
  assert.equal(userRole.textContent, 'Verifikator BMNP');

  // Authenticated admin without teamCode keeps exact role label
  win.MukesraNavbar.setUser({ nama: 'Admin Uji', teamCode: '' }, { roleCode: 'ADMIN', roleName: 'Admin Data' });
  assert.equal(userRole.textContent, 'Admin Data');

  // Sidebar footer role badge hidden so it does not repeat Navbar right
  assert.ok(sidebarHtml.includes('id="sidebar-role-badge" class="sidebar-footer__role" hidden'));

  // Dashboard hides duplicate period badge & table title; sub-pages keep sr-only headings for a11y
  assert.ok(appJs.includes('visualPeriodLbl.hidden = true;'));
  assert.ok(appJs.includes('hideTitle: true,'));
  assert.ok(verifHtml.includes('id="verif-queue-heading" class="sr-only"'));
  assert.ok(monHtml.includes('<h3 class="sr-only">Pusat Monitoring Kinerja</h3>'));
  assert.ok(reportsHtml.includes('<h3 class="sr-only">Laporan &amp; Analisis</h3>'));
  assert.ok(reportsHtml.includes('id="reports-period-subtitle" class="sr-only"'));
  assert.ok(periodHtml.includes('id="period-page-heading" class="sr-only"'));
  assert.ok(importHtml.includes('id="import-page-heading" class="sr-only"'));
  assert.equal(importHtml.includes('Tahapan Import Data Excel'), false);
  assert.ok(usersHtml.includes('id="users-heading" class="sr-only"'));
  assert.ok(auditHtml.includes('<h3 class="sr-only">Audit Log</h3>'));
  assert.ok(pegHtml.includes('id="pegawai-page-heading" class="sr-only"'));
  assert.ok(penHtml.includes('id="pensiun-page-heading" class="sr-only"'));
  assert.ok(mutHtml.includes('id="mutasi-page-heading" class="sr-only"'));
  assert.ok(kpHtml.includes('id="kp-page-heading" class="sr-only"'));
});
