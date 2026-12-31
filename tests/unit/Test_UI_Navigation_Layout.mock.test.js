'use strict';

/**
 * Unit & integration test mock untuk Fase 4 Modul 4.2:
 * Component_Sidebar.html, Component_Navbar.html, Styles_Layout.html, & Script_Router.html.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function parseThemeTokens() {
  const raw = read('src/frontend/styles/Styles_Theme.html').replace(/\/\*[\s\S]*?\*\//g, '');
  const root = raw.match(/:root\s*\{([\s\S]*?)\}/)[1];
  const tokens = {};
  const re = /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi;
  let m;
  while ((m = re.exec(root)) !== null) tokens[m[1]] = m[2].trim();
  return tokens;
}

function checkStyleIntegrity(html, styleId) {
  const re = new RegExp(`^<style\\s+id="${styleId}">([\\s\\S]*)<\\/style>\\s*$`);
  const m = html.trim().match(re);
  assert.ok(m, `Expected wrapper <style id="${styleId}">`);
  const css = m[1].replace(/\/\*[\s\S]*?\*\//g, '');
  let depth = 0;
  for (const ch of css) {
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    assert.ok(depth >= 0, `${styleId}: unmatched }`);
  }
  assert.equal(depth, 0, `${styleId}: unbalanced braces`);

  const hexRe = /(?:^|[\s:,(\[])(#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4}))(?=$|[\s;,)\]"'!])/g;
  for (const line of html.split(/\r?\n/)) {
    assert.equal(hexRe.test(line), false, `${styleId}: unexpected hex literal in "${line.trim()}"`);
  }

  const tokens = parseThemeTokens();
  const varRe = /var\(\s*(--[a-z0-9-]+)(?:\s*,[^)]+)?\)/gi;
  let vmMatch;
  while ((vmMatch = varRe.exec(css)) !== null) {
    assert.ok(vmMatch[1] in tokens, `${styleId}: undefined token ${vmMatch[1]}`);
  }
}

function createClassList(el) {
  const set = new Set();
  return {
    add(...cls) { cls.forEach((c) => set.add(c)); el._syncClass(set); },
    remove(...cls) { cls.forEach((c) => set.delete(c)); el._syncClass(set); },
    toggle(c, force) {
      const next = typeof force === 'boolean' ? force : !set.has(c);
      if (next) set.add(c); else set.delete(c);
      el._syncClass(set);
      return next;
    },
    contains(c) { return set.has(c); },
    _load(str) { set.clear(); String(str || '').split(/\s+/).filter(Boolean).forEach((c) => set.add(c)); }
  };
}

function createDomHarness() {
  const byIdMap = new Map();
  const docListeners = {};

  function makeEl(tag, id) {
    const el = {
      tagName: tag.toUpperCase(),
      id: id || '',
      hidden: false,
      disabled: false,
      textContent: '',
      value: '',
      type: '',
      parentNode: null,
      children: [],
      attributes: {},
      listeners: {},
      _className: '',
      style: {},
      get firstChild() { return this.children[0] || null; },
      get className() { return this._className; },
      set className(v) { this._className = String(v || ''); this.classList._load(this._className); },
      _syncClass(set) { this._className = Array.from(set).join(' '); },
      appendChild(child) {
        if (child.parentNode && child.parentNode.removeChild) child.parentNode.removeChild(child);
        child.parentNode = this;
        this.children.push(child);
        if (child.id) byIdMap.set(child.id, child);
        return child;
      },
      removeChild(child) {
        const idx = this.children.indexOf(child);
        if (idx !== -1) this.children.splice(idx, 1);
        child.parentNode = null;
        return child;
      },
      setAttribute(k, v) {
        this.attributes[k] = String(v);
        if (k === 'id') { this.id = String(v); byIdMap.set(this.id, this); }
      },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null; },
      removeAttribute(k) { delete this.attributes[k]; },
      addEventListener(type, fn) {
        if (!this.listeners[type]) this.listeners[type] = [];
        this.listeners[type].push(fn);
      },
      dispatch(type, evt = {}) {
        for (const fn of (this.listeners[type] || [])) fn(evt);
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
      },
      querySelector(sel) {
        if (sel === '#app-main > .entry-panel') return byIdMap.get('entry-panel-stub') || null;
        return this.querySelectorAll(sel)[0] || null;
      }
    };
    el.classList = createClassList(el);
    if (id) byIdMap.set(id, el);
    return el;
  }

  const ids = [
    'app-shell', 'app-sidebar', 'sidebar-backdrop', 'sidebar-collapse-btn',
    'sidebar-mobile-close-btn', 'sidebar-menu-groups', 'sidebar-role-badge', 'sidebar-version-label',
    'navbar-root', 'navbar-menu-toggle', 'navbar-breadcrumb', 'navbar-page-title',
    'navbar-period-badge', 'navbar-period-select', 'navbar-notif-btn', 'navbar-notif-badge',
    'navbar-user-name', 'navbar-user-role', 'navbar-logout-btn',
    'app-main', 'rbac-users-section', 'dashboard-workspace', 'entry-panel-stub'
  ];
  ids.forEach((id) => makeEl('div', id));

  const document = {
    createElement: (tag) => makeEl(tag, ''),
    getElementById: (id) => byIdMap.get(id) || null,
    querySelector: (sel) => (sel === '#app-main > .entry-panel' ? byIdMap.get('entry-panel-stub') : null),
    addEventListener(t, fn) { if (!docListeners[t]) docListeners[t] = []; docListeners[t].push(fn); },
    dispatch(t, evt) { for (const fn of (docListeners[t] || [])) fn(evt); }
  };

  return { document, byId: (id) => byIdMap.get(id) };
}

function loadScriptFromHtml(html, ctx, filename) {
  const m = html.match(/<script>([\s\S]*)<\/script>/);
  assert.ok(m, `Expected <script> block in ${filename}`);
  vm.runInContext(m[1], ctx, { filename });
}

function getBackendMenuCatalog() {
  const sources = [
    'src/backend/core/App_Constants.gs',
    'src/backend/authorization/RBAC_Permissions.gs'
  ].map((p) => read(p));
  const ctx = vm.createContext({ console });
  sources.forEach((s, i) => vm.runInContext(s, ctx, { filename: `s${i}.gs` }));
  return ctx;
}

function allowedMenusForRole(roleCode) {
  const ctx = getBackendMenuCatalog();
  const perms = JSON.parse(JSON.stringify(ctx.getCanonicalRolePermissionsData()));
  const catalog = JSON.parse(JSON.stringify(ctx.getRbacMenuCatalog()));
  const granted = new Set(perms.filter((p) => p.role_code === roleCode && p.is_allowed).map((p) => `${p.resource}:${p.action}`));
  return catalog
    .filter((m) => m.requirements.some((req) => granted.has(`${req.resource}:${req.action}`)))
    .map((m) => (roleCode.startsWith('VERIFIKATOR_') && m.menuId === 'verification'
      ? { ...m, menuId: 'team-monitoring', page: 'team-monitoring', label: 'Pusat Monitoring Kinerja' }
      : m));
}

function createHarness(roleCode) {
  const dom = createDomHarness();
  const storageData = {};
  const menus = roleCode ? allowedMenusForRole(roleCode) : [];
  const toastWarnings = [];
  const historyCalls = [];

  const win = {
    document: dom.document,
    localStorage: {
      getItem: (k) => (k in storageData ? storageData[k] : null),
      setItem: (k, v) => { storageData[k] = String(v); },
      removeItem: (k) => { delete storageData[k]; }
    },
    MukesraAuth: {
      isAuthenticated: () => Boolean(roleCode),
      getCurrentRole: () => (roleCode ? { roleCode, roleName: roleCode } : null),
      getAllowedMenus: () => menus,
      logoutCalls: 0,
      logout() { this.logoutCalls += 1; }
    },
    MukesraRBAC: {
      openCalls: 0,
      canAccessMenu: (id) => menus.some((m) => m.menuId === id || m.page === id),
      openUsersView() { this.openCalls += 1; dom.byId('rbac-users-section').hidden = false; }
    },
    MukesraToast: {
      warning(msg) { toastWarnings.push(msg); }
    },
    google: {
      script: {
        history: {
          push: (state, params) => historyCalls.push(params)
        }
      }
    },
    console
  };
  win.window = win;
  const ctx = vm.createContext(win);
  loadScriptFromHtml(read('src/frontend/components/Component_Sidebar.html'), ctx, 'Component_Sidebar.html');
  loadScriptFromHtml(read('src/frontend/components/Component_Navbar.html'), ctx, 'Component_Navbar.html');
  loadScriptFromHtml(read('src/frontend/scripts/Script_Router.html'), ctx, 'Script_Router.html');
  win.MukesraSidebar.init();
  win.MukesraNavbar.init();
  win.MukesraRouter.init();
  return { dom, win, storageData, menus, toastWarnings, historyCalls };
}

test('4.2-A1: Styles_Layout.html has balanced braces, zero hex literals, and valid theme tokens', () => {
  checkStyleIntegrity(read('src/frontend/styles/Styles_Layout.html'), 'styles-layout');
});

test('4.2-B1: Sidebar filters menus accurately by RBAC across SUPER_ADMIN, ADMIN, TIM_MUKESRA, and VERIFIKATOR_BMNP (Notifikasi dipindah ke popover Navbar; Verifikator melihat Pusat Monitoring Kinerja)', () => {
  const cases = [
    ['SUPER_ADMIN', 9, true, true, true],
    ['ADMIN', 8, true, false, true],
    ['TIM_MUKESRA', 6, false, false, false],
    ['VERIFIKATOR_BMNP', 4, false, false, false]
  ];

  for (const [role, expectedCount, canUsers, canRbac, canData] of cases) {
    const { dom, win, menus } = createHarness(role);
    win.MukesraSidebar.setMenus(menus, 'dashboard');
    const buttons = dom.byId('sidebar-menu-groups').querySelectorAll('.sidebar-link');
    assert.equal(buttons.length, expectedCount, `${role} menu count mismatch`);
    const ids = buttons.map((b) => b.getAttribute('data-menu-id'));
    assert.equal(ids.includes('notifications'), false, `${role} menu Notifikasi harus hilang dari sidebar`);
    if (role === 'VERIFIKATOR_BMNP') {
      assert.equal(ids.includes('team-monitoring'), true, 'VERIFIKATOR_BMNP wajib melihat Pusat Monitoring Kinerja');
      assert.equal(ids.includes('verification'), false, 'VERIFIKATOR_BMNP tidak boleh melihat Verifikasi Dokumen');
    } else {
      assert.equal(ids.includes('verification'), true, `${role} wajib melihat Verifikasi Dokumen`);
    }
    assert.equal(ids.includes('settings-users'), canUsers, `${role} settings-users visibility`);
    assert.equal(ids.includes('settings-rbac'), canRbac, `${role} settings-rbac visibility`);
    assert.equal(ids.includes('pegawai'), role !== 'VERIFIKATOR_BMNP', `${role} pegawai visibility`);
    assert.equal(ids.includes('import'), canData, `${role} import visibility`);
    assert.equal(ids.includes('import-log'), false, `${role} import-log must be removed from sidebar`);
    assert.equal(ids.includes('settings-status'), false, `${role} settings-status must be removed from sidebar`);
    for (const hiddenId of ['pensiun', 'mutasi', 'mutasi-input', 'kp', 'kp-input', 'settings-periods']) {
      assert.equal(ids.includes(hiddenId), false, `${role} duplicate menu ${hiddenId} must be hidden`);
    }
    const dashBtn = buttons.find((b) => b.getAttribute('data-menu-id') === 'dashboard');
    assert.equal(dashBtn.getAttribute('aria-current'), 'page');
  }
});

test('4.2-B2: Sidebar collapse persists in localStorage and mobile drawer closes with Escape & backdrop click', () => {
  const { dom, win, storageData } = createHarness('ADMIN');
  assert.equal(win.MukesraSidebar.toggleCollapsed(), true);
  assert.equal(storageData['mukesra.sidebarCollapsed'], 'true');
  assert.equal(dom.byId('app-sidebar').classList.contains('app-sidebar--collapsed'), true);
  assert.equal(dom.byId('sidebar-collapse-btn').getAttribute('aria-expanded'), 'false');

  win.MukesraSidebar.openMobile();
  assert.equal(win.MukesraSidebar.isMobileOpen(), true);
  assert.equal(dom.byId('sidebar-backdrop').hidden, false);

  dom.document.dispatch('keydown', { key: 'Escape' });
  assert.equal(win.MukesraSidebar.isMobileOpen(), false);
  assert.equal(dom.byId('sidebar-backdrop').hidden, true);

  win.MukesraSidebar.openMobile();
  dom.byId('sidebar-backdrop').dispatch('click');
  assert.equal(win.MukesraSidebar.isMobileOpen(), false);
});

test('4.2-C1: Navbar displays user, role, active TMT period status (AKTIF/ARSIP/null), unread badge, and logout', () => {
  const { dom, win } = createHarness('ADMIN');
  win.MukesraNavbar.setUser({ nama: 'Admin Uji', username: 'admin.data1', teamCode: '' }, { roleCode: 'ADMIN', roleName: 'Admin Data' });
  assert.equal(dom.byId('navbar-root').hidden, false);
  assert.equal(dom.byId('navbar-user-name').textContent, 'Admin Uji');
  assert.equal(dom.byId('navbar-user-role').textContent, 'Admin Data');

  win.MukesraNavbar.setActivePeriod({ periodId: 'PRD-2027-01', label: 'Januari 2027', periodStatus: 'AKTIF' });
  assert.equal(dom.byId('navbar-period-badge').textContent, 'Januari 2027 · Periode Aktif');

  win.MukesraNavbar.setActivePeriod({ periodId: 'PRD-2026-12', label: 'Desember 2026', periodStatus: 'ARSIP' });
  assert.equal(dom.byId('navbar-period-badge').textContent, 'Desember 2026 · ARSIP (Read-only)');

  win.MukesraNavbar.setActivePeriod(null);
  assert.equal(dom.byId('navbar-period-badge').textContent, 'Belum Ada Periode Aktif');

  win.MukesraNavbar.setUnreadNotifications(5);
  assert.equal(dom.byId('navbar-notif-badge').hidden, false);
  assert.equal(dom.byId('navbar-notif-badge').textContent, '5');

  win.MukesraNavbar.setUnreadNotifications(0);
  assert.equal(dom.byId('navbar-notif-badge').hidden, true);

  dom.byId('navbar-logout-btn').dispatch('click');
  assert.equal(win.MukesraAuth.logoutCalls, 1);
});

test('4.2-D1: Router blocks unauthorized menu navigation, redirects to dashboard, and delegates allowed routes', () => {
  const verif = createHarness('VERIFIKATOR_BMNP');
  verif.win.MukesraSidebar.setMenus(verif.menus, 'dashboard');
  const blocked = verif.win.MukesraRouter.navigate('settings-users');
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.code, 'RBAC_FORBIDDEN');
  assert.equal(blocked.redirectedTo, 'dashboard');
  assert.equal(verif.toastWarnings.length, 1);
  assert.equal(verif.win.MukesraRouter.getCurrentPage(), 'dashboard');

  const kpNav = verif.win.MukesraRouter.navigate('kp');
  assert.equal(kpNav.allowed, true);
  assert.equal(verif.dom.byId('navbar-page-title').textContent, 'Master KP');
  assert.equal(verif.dom.byId('router-module-view').hidden, false);

  const admin = createHarness('ADMIN');
  admin.win.MukesraSidebar.setMenus(admin.menus, 'dashboard');
  const okUsers = admin.win.MukesraRouter.navigate('settings-users');
  assert.equal(okUsers.allowed, true);
  assert.equal(admin.win.MukesraRBAC.openCalls, 1);
  assert.equal(admin.dom.byId('navbar-page-title').textContent, 'Manajemen Pengguna');
  assert.ok(admin.historyCalls.some((h) => h.page === 'settings-users'));
});
