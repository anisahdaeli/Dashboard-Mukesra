'use strict';

/**
 * Unit test mock untuk Fase 4 Modul 4.3:
 * Styles_Components.html, Component_Modal.html, & Component_Form.html.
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
  assert.ok(m, `Expected <style id="${styleId}">`);
  const css = m[1].replace(/\/\*[\s\S]*?\*\//g, '');
  let depth = 0;
  for (const ch of css) {
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    assert.ok(depth >= 0);
  }
  assert.equal(depth, 0);
  const hexRe = /(?:^|[\s:,(\[])(#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4}))(?=$|[\s;,)\]"'!])/g;
  for (const line of html.split(/\r?\n/)) {
    assert.equal(hexRe.test(line), false, `Hex literal in ${styleId}: ${line.trim()}`);
  }
  const tokens = parseThemeTokens();
  const varRe = /var\(\s*(--[a-z0-9-]+)(?:\s*,[^)]+)?\)/gi;
  let vmMatch;
  while ((vmMatch = varRe.exec(css)) !== null) {
    assert.ok(vmMatch[1] in tokens, `Undefined token ${vmMatch[1]}`);
  }
}

function createDom() {
  const byIdMap = new Map();
  const docListeners = {};
  let activeElement = null;

  function makeClassList(el) {
    const set = new Set();
    return {
      add(...c) { c.forEach((x) => set.add(x)); el._cls = Array.from(set).join(' '); },
      remove(...c) { c.forEach((x) => set.delete(x)); el._cls = Array.from(set).join(' '); },
      contains(c) { return set.has(c); },
      _load(s) { set.clear(); String(s || '').split(/\s+/).filter(Boolean).forEach((x) => set.add(x)); }
    };
  }

  function makeEl(tag, id) {
    const el = {
      tagName: tag.toUpperCase(),
      id: id || '',
      name: '',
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
      set className(v) { this._cls = String(v || ''); this.classList._load(this._cls); },
      appendChild(c) { c.parentNode = this; this.children.push(c); if (c.id) byIdMap.set(c.id, c); return c; },
      removeChild(c) { const i = this.children.indexOf(c); if (i !== -1) this.children.splice(i, 1); c.parentNode = null; return c; },
      setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') { this.id = String(v); byIdMap.set(this.id, this); } },
      getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
      removeAttribute(k) { delete this.attrs[k]; },
      focus() { activeElement = this; },
      addEventListener(t, fn) { if (!this.listeners[t]) this.listeners[t] = []; this.listeners[t].push(fn); },
      dispatch(t, e = {}) { for (const fn of (this.listeners[t] || [])) fn(e); },
      closest(sel) {
        let cur = this;
        while (cur) {
          if (sel.startsWith('.') && cur.classList.contains(sel.slice(1))) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children) {
            if (sel.startsWith('.') && ch.classList.contains(sel.slice(1))) out.push(ch);
            else if (sel.includes('[name="')) {
              const nm = sel.match(/\[name="([^"]+)"\]/)[1];
              if (ch.name === nm) out.push(ch);
            } else if (sel.split(',').map((s) => s.trim().toUpperCase()).includes(ch.tagName)) {
              out.push(ch);
            }
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      reset() {
        for (const inp of this.querySelectorAll('input, select, textarea')) {
          inp.value = '';
          inp.checked = false;
        }
      }
    };
    el.classList = makeClassList(el);
    if (id) byIdMap.set(id, el);
    return el;
  }

  [
    'ui-modal-backdrop', 'ui-modal-dialog', 'ui-modal-title', 'ui-modal-description',
    'ui-modal-custom-body', 'ui-modal-reason-wrap', 'ui-modal-reason-label',
    'ui-modal-reason-input', 'ui-modal-reason-error', 'ui-modal-close',
    'ui-modal-cancel', 'ui-modal-confirm'
  ].forEach((id) => makeEl('div', id));
  byIdMap.get('ui-modal-backdrop').hidden = true;
  byIdMap.get('ui-modal-reason-wrap').hidden = true;

  const triggerBtn = makeEl('button', 'trigger-btn');
  activeElement = triggerBtn;

  const document = {
    get activeElement() { return activeElement; },
    createElement: (t) => makeEl(t, ''),
    getElementById: (id) => byIdMap.get(id) || null,
    addEventListener(t, fn) { if (!docListeners[t]) docListeners[t] = []; docListeners[t].push(fn); },
    dispatch(t, e) { for (const fn of (docListeners[t] || [])) fn(e); }
  };

  return { document, byId: (id) => byIdMap.get(id), triggerBtn, makeEl };
}

function loadComponents() {
  const dom = createDom();
  const warnings = [];
  const win = {
    document: dom.document,
    MukesraToast: { warning: (m) => warnings.push(m) },
    console
  };
  win.window = win;
  const ctx = vm.createContext(win);
  const modalScript = read('src/frontend/components/Component_Modal.html').match(/<script>([\s\S]*)<\/script>/)[1];
  const formScript = read('src/frontend/components/Component_Form.html').match(/<script>([\s\S]*)<\/script>/)[1];
  vm.runInContext(modalScript, ctx, { filename: 'Component_Modal.html' });
  vm.runInContext(formScript, ctx, { filename: 'Component_Form.html' });
  win.MukesraModal.init();
  return { dom, win, warnings };
}

test('4.3-A1: Styles_Components.html has balanced braces, zero hex literals, and valid theme tokens', () => {
  checkStyleIntegrity(read('src/frontend/styles/Styles_Components.html'), 'styles-components');
});

test('4.3-B1: Modal confirm enforces required reason, closes with Escape, and restores focus', async () => {
  const { dom, win } = loadComponents();
  dom.triggerBtn.focus();

  const p = win.MukesraModal.confirm({
    title: 'Konfirmasi Reopen',
    message: 'Wajib mengisi alasan.',
    requireReason: true,
    minReasonLength: 5
  });
  assert.equal(win.MukesraModal.isOpen(), true);
  assert.equal(dom.byId('ui-modal-backdrop').hidden, false);

  // Terlalu pendek -> tetap terbuka
  dom.byId('ui-modal-reason-input').value = 'abc';
  dom.byId('ui-modal-confirm').dispatch('click');
  assert.equal(win.MukesraModal.isOpen(), true);
  assert.equal(dom.byId('ui-modal-reason-error').hidden, false);

  // Valid -> resolve confirmed + alasan + restore focus
  dom.byId('ui-modal-reason-input').value = 'Perbaikan berkas SK';
  dom.byId('ui-modal-confirm').dispatch('click');
  const res = await p;
  assert.deepEqual(JSON.parse(JSON.stringify(res)), { confirmed: true, reason: 'Perbaikan berkas SK' });
  assert.equal(win.MukesraModal.isOpen(), false);
  assert.equal(dom.document.activeElement, dom.triggerBtn);

  // Escape & backdrop cancel
  const p2 = win.MukesraModal.alert('Info uji');
  dom.document.dispatch('keydown', { key: 'Escape', preventDefault() {} });
  const r2 = await p2;
  assert.equal(r2.confirmed, false);
});

test('4.3-C1: Form builder validates NIP 18 digit, email, safe URL, required fields, and loading button', () => {
  const { dom, win } = loadComponents();
  const form = dom.makeEl('form', 'test-form');
  form.appendChild(win.MukesraForm.createField({ id: 'f-nip', name: 'nip', label: 'NIP', required: true }));
  form.appendChild(win.MukesraForm.createField({ id: 'f-url', name: 'link', label: 'Tautan', required: true }));
  form.appendChild(win.MukesraForm.createField({ id: 'f-email', name: 'email', label: 'Email' }));

  const nipEl = form.querySelector('[name="nip"]');
  const urlEl = form.querySelector('[name="link"]');
  const emailEl = form.querySelector('[name="email"]');

  nipEl.value = '12345';
  urlEl.value = 'javascript:alert(1)';
  emailEl.value = 'bukan-email';

  const schema = {
    nip: { label: 'NIP', required: true, nip: true },
    link: { label: 'Tautan', required: true, safeUrl: true },
    email: { label: 'Email', email: true }
  };

  const invalid = win.MukesraForm.validateForm(form, schema);
  assert.equal(invalid.valid, false);
  assert.equal(invalid.errors.length, 3);
  assert.equal(nipEl.getAttribute('aria-invalid'), 'true');
  assert.equal(nipEl.parentNode.classList.contains('ui-field--error'), true);

  nipEl.value = '197001011995031001';
  urlEl.value = 'https://example.test/doc.pdf';
  emailEl.value = 'dummy@example.test';
  const valid = win.MukesraForm.validateForm(form, schema);
  assert.equal(valid.valid, true);
  assert.deepEqual(JSON.parse(JSON.stringify(win.MukesraForm.serializeForm(form))), {
    nip: '197001011995031001',
    link: 'https://example.test/doc.pdf',
    email: 'dummy@example.test'
  });

  const btn = dom.makeEl('button', 'btn-save');
  btn.textContent = 'Simpan';
  win.MukesraForm.setButtonLoading(btn, true, 'Menyimpan...');
  assert.equal(btn.disabled, true);
  assert.equal(btn.textContent, 'Menyimpan...');
  win.MukesraForm.setButtonLoading(btn, false);
  assert.equal(btn.disabled, false);
  assert.equal(btn.textContent, 'Simpan');
});

test('4.3-C2: Verification cell control (OPEN-01) blocks TRUE without method/evidence and locks readOnly/FINAL', () => {
  const { win, warnings } = loadComponents();
  let changes = 0;
  const ctrl = win.MukesraForm.createVerificationCellControl({
    teamCode: 'BMNP',
    isChecked: false,
    fulfillmentMethod: '',
    evidenceRef: '',
    readOnly: false,
    onChange() { changes += 1; }
  });

  const cb = ctrl.querySelectorAll('input')[0];
  cb.checked = true;
  cb.dispatch('change');
  assert.equal(cb.checked, false, 'Must reject TRUE when method/evidence missing');
  assert.equal(changes, 0);
  assert.equal(warnings.length, 1);
  assert.ok(warnings[0].includes('INVALID_STATUS_COMBINATION'));

  // With method & evidence -> allowed
  const okCtrl = win.MukesraForm.createVerificationCellControl({
    teamCode: 'BMNP',
    isChecked: false,
    fulfillmentMethod: 'UNGGAH',
    evidenceRef: 'DOC-202701-00001',
    readOnly: false,
    onChange() { changes += 1; }
  });
  const okCb = okCtrl.querySelectorAll('input')[0];
  okCb.checked = true;
  okCb.dispatch('change');
  assert.equal(okCb.checked, true);
  assert.equal(changes, 1);

  // Locked when FINAL
  const lockedCtrl = win.MukesraForm.createVerificationCellControl({
    teamCode: 'BPK',
    isChecked: true,
    fulfillmentMethod: 'SIMPEG',
    evidenceRef: 'https://example.test/ok',
    isFinal: true
  });
  assert.equal(lockedCtrl.classList.contains('ui-verif-control--readonly'), true);
  assert.equal(lockedCtrl.querySelectorAll('input')[0].disabled, true);
});
