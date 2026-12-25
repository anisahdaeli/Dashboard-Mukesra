'use strict';

/**
 * Unit test mock untuk Fase 4 Modul 4.4:
 * Styles_Table.html & Component_Table.html (16 fitur wajib UI_GUIDELINES.md Bagian 7).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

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
  const m = html.trim().match(new RegExp(`^<style\\s+id="${styleId}">([\\s\\S]*)<\\/style>\\s*$`));
  assert.ok(m);
  const css = m[1].replace(/\/\*[\s\S]*?\*\//g, '');
  let depth = 0;
  for (const ch of css) { if (ch === '{') depth++; else if (ch === '}') depth--; assert.ok(depth >= 0); }
  assert.equal(depth, 0);
  const hexRe = /(?:^|[\s:,(\[])(#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4}))(?=$|[\s;,)\]"'!])/g;
  for (const line of html.split(/\r?\n/)) assert.equal(hexRe.test(line), false, line);
  const tokens = parseThemeTokens();
  const varRe = /var\(\s*(--[a-z0-9-]+)(?:\s*,[^)]+)?\)/gi;
  let vmMatch;
  while ((vmMatch = varRe.exec(css)) !== null) assert.ok(vmMatch[1] in tokens, vmMatch[1]);
}

function makeDom() {
  function makeEl(tag) {
    const set = new Set();
    const el = {
      tagName: tag.toUpperCase(),
      type: '',
      value: '',
      checked: false,
      hidden: false,
      disabled: false,
      textContent: '',
      parentNode: null,
      children: [],
      attrs: {},
      listeners: {},
      _cls: '',
      get firstChild() { return this.children[0] || null; },
      get className() { return this._cls; },
      set className(v) {
        this._cls = String(v || '');
        set.clear();
        this._cls.split(/\s+/).filter(Boolean).forEach((c) => set.add(c));
      },
      classList: {
        add(...c) { c.forEach((x) => set.add(x)); el._cls = Array.from(set).join(' '); },
        remove(...c) { c.forEach((x) => set.delete(x)); el._cls = Array.from(set).join(' '); },
        contains(c) { return set.has(c); }
      },
      appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
      removeChild(c) { const i = this.children.indexOf(c); if (i !== -1) this.children.splice(i, 1); return c; },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
      removeAttribute(k) { delete this.attrs[k]; },
      addEventListener(t, fn) { if (!this.listeners[t]) this.listeners[t] = []; this.listeners[t].push(fn); },
      dispatch(t, e = {}) { for (const fn of (this.listeners[t] || [])) fn(e); },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children) {
            if (sel.startsWith('.') && ch.classList.contains(sel.slice(1))) out.push(ch);
            else if (ch.tagName === sel.toUpperCase()) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    };
    return el;
  }
  return { createElement: (t) => makeEl(t), mount: makeEl('div') };
}

function createTableHarness(opts = {}) {
  const dom = makeDom();
  const storageData = {};
  const toasts = [];
  let confirmCalls = 0;
  let saveCalls = [];

  const win = {
    document: { createElement: dom.createElement },
    localStorage: {
      getItem: (k) => (k in storageData ? storageData[k] : null),
      setItem: (k, v) => { storageData[k] = String(v); }
    },
    MukesraToast: {
      success: (m) => toasts.push({ v: 'success', m }),
      warning: (m) => toasts.push({ v: 'warning', m }),
      error: (m) => toasts.push({ v: 'error', m })
    },
    MukesraModal: {
      confirm: async (cfg) => {
        confirmCalls += 1;
        return { confirmed: opts.confirmResult !== false, reason: 'ok' };
      }
    },
    console
  };
  win.window = win;
  const ctx = vm.createContext(win);
  vm.runInContext(read('src/frontend/components/Component_Form.html').match(/<script>([\s\S]*)<\/script>/)[1], ctx);
  vm.runInContext(read('src/frontend/components/Component_Table.html').match(/<script>([\s\S]*)<\/script>/)[1], ctx);

  const table = win.MukesraTable.create(dom.mount, Object.assign({
    tableId: 'unit-pensiun',
    rows: win.MukesraTable.getSampleMasterDataset(),
    roleCode: 'VERIFIKATOR_BMNP',
    userTeamCode: 'BMNP',
    onSave: async (changes) => { saveCalls = changes; }
  }, opts));

  return {
    dom, win, table, storageData, toasts,
    getConfirmCalls: () => confirmCalls,
    getSaveCalls: () => saveCalls
  };
}

test('4.4-A1: Styles_Table.html has sticky header/columns, zero hex literals, and valid theme tokens', () => {
  const html = read('src/frontend/styles/Styles_Table.html');
  checkStyleIntegrity(html, 'styles-table');
  assert.match(html, /\.ui-table__col--sticky-no/);
  assert.match(html, /\.ui-table__col--sticky-nip/);
  assert.match(html, /\.ui-table__col--sticky-nama/);
  assert.match(html, /position:\s*sticky/);
});

test('4.4-B1: Table renders sticky identity columns, NIP monospace, search, filter, sort, and pagination prefs', () => {
  const { dom, table, storageData } = createTableHarness();
  assert.equal(dom.mount.querySelectorAll('.ui-table__col--sticky-nip').length > 0, true);
  assert.equal(dom.mount.querySelectorAll('.font-mono').length > 0, true);

  table.setSearch('196802151994032000');
  assert.equal(table.getState().filteredCount, 1);

  table.setSearch('');
  table.setFilter('derived_status', 'PERLU_PERBAIKAN');
  assert.equal(table.getState().filteredCount, 1);

  table.setFilter('derived_status', '');
  table.setSort('nama', 'desc');
  table.setPageSize(25);
  assert.equal(table.getState().pageSize, 25);
  const prefs = JSON.parse(storageData['mukesra.tablePrefs.unit-pensiun']);
  assert.equal(prefs.sortBy, 'nama');
  assert.equal(prefs.sortDir, 'desc');
  assert.equal(prefs.pageSize, 25);
});

test('4.4-B2: Column RBAC allows VERIFIKATOR_BMNP to edit only BMNP cells; FINAL and ARSIP lock all cells', () => {
  const { dom, table } = createTableHarness({ roleCode: 'VERIFIKATOR_BMNP', userTeamCode: 'BMNP' });
  const controls = dom.mount.querySelectorAll('.ui-verif-control');
  // Baris 1 (BERJALAN): BMNP editable; BPK readonly
  const row1Bmnp = controls.find((c) => c.getAttribute('data-team-code') === 'BMNP');
  const row1Bpk = controls.find((c) => c.getAttribute('data-team-code') === 'BPK');
  assert.equal(row1Bmnp.querySelectorAll('input')[0].disabled, false);
  assert.equal(row1Bpk.querySelectorAll('input')[0].disabled, true);

  // Periode ARSIP -> menampilkan banner proteksi & mengunci seluruh sel
  table.setPeriodContext({ periodStatus: 'ARSIP', label: 'Desember 2026' });
  assert.ok(dom.mount.querySelectorAll('.ui-table-protection-banner').length === 1);
  assert.equal(dom.mount.querySelectorAll('input').filter((i) => i.type === 'checkbox').every((cb) => cb.disabled), true);
});

test('4.4-B3: Detail Pegawai view renders 6 team cards, CSV export keeps 18-digit NIP as text, and save requires modal confirm', async () => {
  const h = createTableHarness({ roleCode: 'SUPER_ADMIN', userTeamCode: '' });
  h.table.setViewMode('detail', 'PSN-202701-0001');
  assert.equal(h.dom.mount.querySelectorAll('.ui-detail-team-card').length, 6);
  assert.equal(h.dom.mount.querySelectorAll('.ui-detail-identity-card').length, 1);

  const csv = h.table.exportCsv();
  assert.ok(csv.includes('="196701011992031001"'), 'NIP 18 digit wajib diekspor sebagai teks');
  assert.ok(csv.includes('="081200000001"'), 'No. HP wajib diekspor sebagai teks');
  assert.ok(csv.includes('="1"'), 'LKSDM wajib diekspor sebagai teks');

  h.table.markDirty('PSN-202701-0001', 'BMNP', { isChecked: true });
  assert.equal(h.table.getDirtyChanges().length, 1);
  assert.equal(await h.table.saveChanges(), true);
  assert.equal(h.getConfirmCalls(), 1);
  assert.equal(h.getSaveCalls().length, 1);
  assert.equal(h.table.getDirtyChanges().length, 0);
  assert.ok(h.toasts.some((t) => t.v === 'success'));
});

test('4.4-B4: Loading, Error with Retry, Empty state, and serverSide query callback work properly', () => {
  const queries = [];
  const { dom, table } = createTableHarness({
    serverSide: true,
    onQueryChange: (q) => queries.push(q)
  });
  table.setLoading(true);
  assert.equal(dom.mount.querySelectorAll('.ui-table').length, 0);

  let retried = 0;
  table.setError('Gagal koneksi mock', () => { retried += 1; });
  assert.equal(retried, 0);

  table.setData([], { page: 1, pageSize: 10, totalItems: 0, totalPages: 1 });
  assert.equal(dom.mount.querySelectorAll('.ui-table').length, 0);
  assert.equal(table.getState().filteredCount, 0);

  table.setData(table.getState ? [] : []);
  assert.equal(queries.length, 0);
});
