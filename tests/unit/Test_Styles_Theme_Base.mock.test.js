'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const SRC_DIR = path.join(ROOT, 'src');
const THEME_PATH = path.join(SRC_DIR, 'frontend', 'styles', 'Styles_Theme.html');
const BASE_PATH = path.join(SRC_DIR, 'frontend', 'styles', 'Styles_Base.html');
const LOGIN_STYLE_PATH = path.join(SRC_DIR, 'frontend', 'styles', 'Styles_Login.html');
const USERS_PAGE_PATH = path.join(SRC_DIR, 'frontend', 'pages', 'Page_Users.html');
const INDEX_PATH = path.join(SRC_DIR, 'frontend', 'Index.html');
const CODE_GS_PATH = path.join(SRC_DIR, 'backend', 'core', 'Code.gs');

const MANDATORY_TOKENS = {
  '--color-primary': '#17365D',
  '--color-secondary': '#2563EB',
  '--color-accent': '#0891B2',
  '--color-success': '#16A34A',
  '--color-warning': '#D97706',
  '--color-danger': '#DC2626',
  '--color-background': '#F1F5F9',
  '--color-surface': '#FFFFFF',
  '--color-text': '#1E293B',
  '--border-radius': '10px',
  '--sidebar-width': '260px',
  '--font-family': '"Inter", Arial, sans-serif',
};

function readUtf8(filePath) {
  return fs.readFileSync(filePath, 'utf8');
}

function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function extractStyleBody(html, expectedId) {
  const regex = new RegExp(`^<style\\s+id="${expectedId}">([\\s\\S]*)<\\/style>\\s*$`);
  const match = html.trim().match(regex);
  assert.ok(match, `Expected file wrapped in <style id="${expectedId}">...</style>`);
  return match[1];
}

function parseRootTokens(css) {
  const cleaned = stripCssComments(css);
  const rootMatch = cleaned.match(/:root\s*\{([\s\S]*?)\}/);
  assert.ok(rootMatch, 'Expected :root { ... } block in Styles_Theme.html');
  const tokens = {};
  const declRegex = /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi;
  let m;
  while ((m = declRegex.exec(rootMatch[1])) !== null) {
    tokens[m[1]] = m[2].trim();
  }
  return tokens;
}

function checkBalancedBraces(css, label) {
  const cleaned = stripCssComments(css);
  let depth = 0;
  for (let i = 0; i < cleaned.length; i++) {
    if (cleaned[i] === '{') depth++;
    else if (cleaned[i] === '}') depth--;
    assert.ok(depth >= 0, `${label}: unmatched closing brace at index ${i}`);
  }
  assert.equal(depth, 0, `${label}: unbalanced CSS braces (depth=${depth})`);
}

function findHexColorLiterals(text) {
  // Strip HTML comments only when scanning non-theme? Actually check raw text too,
  // excluding CSS/HTML hex tokens that are NOT URL fragments or JS/HTML ID selectors.
  // Match #RGB, #RGBA, #RRGGBB, #RRGGBBAA inside color/CSS contexts or standalone hex.
  const violations = [];
  const lines = text.split(/\r?\n/);
  // Remove HTML/CSS selectors that look like #id only if clearly non-hex;
  // check for CSS color property values or generic 3/4/6/8 hex color tokens.
  const hexRegex = /(?:^|[\s:,(\[])(#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4}))(?=$|[\s;,)\]"'!])/g;
  lines.forEach((line, idx) => {
    // Ignore pure HTML numeric character references like &#123;
    const sanitized = line.replace(/&#[xX]?[0-9a-fA-F]+;/g, '');
    let m;
    while ((m = hexRegex.exec(sanitized)) !== null) {
      violations.push({ line: idx + 1, token: m[1], snippet: line.trim() });
    }
  });
  return violations;
}

function parseHexToRgb(hex) {
  const normalized = hex.replace('#', '');
  const full = normalized.length === 3
    ? normalized.split('').map((c) => c + c).join('')
    : normalized;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex) {
  const [r, g, b] = parseHexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA, hexB) {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function toPx(sizeValue) {
  if (sizeValue.endsWith('rem')) return parseFloat(sizeValue) * 16;
  if (sizeValue.endsWith('px')) return parseFloat(sizeValue);
  return NaN;
}

function walkFiles(dir, exts, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, exts, out);
    } else if (exts.includes(path.extname(entry.name).toLowerCase())) {
      out.push(full);
    }
  }
  return out;
}

function buildGasTemplateMap() {
  const files = walkFiles(path.join(SRC_DIR, 'frontend'), ['.html']);
  const map = {};
  for (const file of files) {
    const base = path.basename(file, '.html');
    map[base] = readUtf8(file);
  }
  return map;
}

function evaluateGasTemplate(rawHtml, ctx, includeOptionalFn) {
  // Minimal faithful GAS HtmlService scriptlet evaluator for <?!= ... ?> and <?= ... ?>
  return rawHtml
    .replace(/<\?!=\s*includeOptional\('([^']+)'\)\s*\?>/g, (_, name) => includeOptionalFn(name))
    .replace(/<\?=\s*([a-zA-Z0-9_]+)\s*\?>/g, (_, key) => String(ctx[key] ?? ''));
}

test('A1: Styles_Theme.html wraps :root tokens with balanced braces and all 12 mandatory UI_GUIDELINES tokens', () => {
  const html = readUtf8(THEME_PATH);
  const css = extractStyleBody(html, 'styles-theme');
  checkBalancedBraces(css, 'Styles_Theme.html');

  const tokens = parseRootTokens(css);
  for (const [name, expected] of Object.entries(MANDATORY_TOKENS)) {
    assert.equal(tokens[name], expected, `Token ${name} mismatch`);
  }
});

test('A2: Styles_Theme.html defines supporting semantic, neutral, typography (>=14px), spacing, shadow, focus, and z-index tokens', () => {
  const css = extractStyleBody(readUtf8(THEME_PATH), 'styles-theme');
  const tokens = parseRootTokens(css);

  const requiredSupporting = [
    '--color-primary-hover',
    '--color-primary-active',
    '--color-primary-subtle',
    '--color-secondary-hover',
    '--color-secondary-subtle',
    '--color-accent-hover',
    '--color-accent-subtle',
    '--color-surface-alt',
    '--color-surface-hover',
    '--color-text-muted',
    '--color-text-subtle',
    '--color-text-inverse',
    '--color-border',
    '--color-border-strong',
    '--color-border-subtle',
    '--color-overlay',
    '--color-success-text', '--color-success-bg', '--color-success-border',
    '--color-warning-text', '--color-warning-bg', '--color-warning-border',
    '--color-danger-text', '--color-danger-bg', '--color-danger-border',
    '--color-info-text', '--color-info-bg', '--color-info-border',
    '--color-neutral-text', '--color-neutral-bg', '--color-neutral-border',
    '--font-family-mono',
    '--font-size-xs', '--font-size-sm', '--font-size-base', '--font-size-md',
    '--font-size-lg', '--font-size-xl', '--font-size-2xl',
    '--line-height-tight', '--line-height-normal',
    '--header-height', '--content-max-width',
    '--radius-sm', '--radius-md', '--radius-lg', '--radius-pill',
    '--space-1', '--space-2', '--space-3', '--space-4', '--space-5', '--space-6', '--space-8',
    '--shadow-sm', '--shadow-md', '--shadow-lg',
    '--focus-ring-width', '--focus-ring-offset', '--focus-ring-color',
    '--transition-fast', '--transition-normal',
    '--z-sticky', '--z-header', '--z-sidebar', '--z-modal', '--z-toast', '--z-loading',
  ];

  for (const name of requiredSupporting) {
    assert.ok(tokens[name], `Missing supporting token ${name}`);
  }

  assert.ok(toPx(tokens['--font-size-sm']) >= 14, `--font-size-sm must be >= 14px, got ${tokens['--font-size-sm']}`);
  assert.ok(toPx(tokens['--font-size-base']) >= 14, `--font-size-base must be >= 14px, got ${tokens['--font-size-base']}`);
});

test('A3: Styles_Theme.html foreground/background token pairs meet WCAG 2.1 AA contrast (>= 4.5:1)', () => {
  const tokens = parseRootTokens(extractStyleBody(readUtf8(THEME_PATH), 'styles-theme'));

  const pairs = [
    ['--color-text', '--color-surface'],
    ['--color-text', '--color-background'],
    ['--color-primary', '--color-surface'],
    ['--color-primary', '--color-background'],
    ['--color-secondary', '--color-surface'],
    ['--color-text-inverse', '--color-primary'],
    ['--color-text-inverse', '--color-secondary'],
    ['--color-text-muted', '--color-surface'],
    ['--color-text-subtle', '--color-surface'],
    ['--color-danger', '--color-surface'],
    ['--color-success-text', '--color-success-bg'],
    ['--color-success-text', '--color-surface'],
    ['--color-warning-text', '--color-warning-bg'],
    ['--color-warning-text', '--color-surface'],
    ['--color-danger-text', '--color-danger-bg'],
    ['--color-danger-text', '--color-surface'],
    ['--color-info-text', '--color-info-bg'],
    ['--color-info-text', '--color-surface'],
    ['--color-neutral-text', '--color-neutral-bg'],
    ['--color-neutral-text', '--color-surface'],
  ];

  for (const [fg, bg] of pairs) {
    const ratio = contrastRatio(tokens[fg], tokens[bg]);
    assert.ok(
      ratio >= 4.5,
      `Contrast ratio ${fg} (${tokens[fg]}) on ${bg} (${tokens[bg]}) is ${ratio.toFixed(2)}:1 (< 4.5:1)`
    );
  }
});

test('B1: Styles_Base.html wraps reset/typography/a11y/badges with balanced braces and zero hex codes', () => {
  const html = readUtf8(BASE_PATH);
  const css = extractStyleBody(html, 'styles-base');
  checkBalancedBraces(css, 'Styles_Base.html');

  const hexViolations = findHexColorLiterals(html);
  assert.deepEqual(hexViolations, [], `Unexpected hex literals in Styles_Base.html: ${JSON.stringify(hexViolations)}`);

  const requiredPatterns = [
    /box-sizing\s*:\s*border-box/,
    /\[hidden\]\s*\{[\s\S]*?display\s*:\s*none\s*!important/,
    /:focus-visible\s*\{/,
    /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/,
    /\.sr-only/,
    /\.font-mono/,
    /\.status-badge--terverifikasi/,
    /\.status-badge--dalam-proses/,
    /\.status-badge--perlu-perbaikan/,
    /\.status-badge--belum-diverifikasi/,
    /\.status-badge--warning/,
    /font-size\s*:\s*var\(--font-size-base\)/,
  ];

  for (const re of requiredPatterns) {
    assert.match(css, re, `Styles_Base.html missing required pattern ${re}`);
  }
});

test('B2: All var(--token) references across existing frontend files are defined in Styles_Theme.html', () => {
  const tokens = parseRootTokens(extractStyleBody(readUtf8(THEME_PATH), 'styles-theme'));
  const targets = [BASE_PATH, LOGIN_STYLE_PATH, USERS_PAGE_PATH, INDEX_PATH];
  const missing = [];

  for (const filePath of targets) {
    const content = readUtf8(filePath);
    const varRegex = /var\(\s*(--[a-z0-9-]+)(?:\s*,[^)]+)?\)/gi;
    let m;
    while ((m = varRegex.exec(content)) !== null) {
      if (!(m[1] in tokens)) {
        missing.push(`${path.basename(filePath)}: ${m[1]}`);
      }
    }
  }

  assert.deepEqual(missing, [], `Undefined CSS custom properties found: ${missing.join(', ')}`);
});

test('C1: Repository-wide anti-hex audit (ADR-006) — only Styles_Theme.html contains hex colors in src/', () => {
  const allSrcFiles = walkFiles(SRC_DIR, ['.html', '.gs']);
  const themeResolved = path.resolve(THEME_PATH);
  const violations = [];

  for (const file of allSrcFiles) {
    if (path.resolve(file) === themeResolved) continue;
    const found = findHexColorLiterals(readUtf8(file));
    for (const v of found) {
      violations.push(`${path.relative(ROOT, file)}:${v.line} (${v.token}) -> ${v.snippet}`);
    }
  }

  assert.deepEqual(violations, [], `Hardcoded hex colors found outside Styles_Theme.html:\n${violations.join('\n')}`);
});

test('D1: Code.gs doGet() + includeOptional() renders Styles_Theme before Styles_Base, Styles_Login, and entry-shell-fallback', () => {
  const templateMap = buildGasTemplateMap();
  const codeSource = readUtf8(CODE_GS_PATH);

  const mockHtmlService = {
    XFrameOptionsMode: { DEFAULT: 'DEFAULT' },
    createHtmlOutputFromFile(name) {
      if (!(name in templateMap)) throw new Error(`File not found: ${name}`);
      return { getContent: () => templateMap[name] };
    },
    createHtmlOutput(content) {
      const state = { content, title: '', meta: [], xframe: '' };
      return {
        getContent: () => state.content,
        setTitle(t) { state.title = t; return this; },
        addMetaTag(k, v) { state.meta.push([k, v]); return this; },
        setXFrameOptionsMode(m) { state.xframe = m; return this; },
      };
    },
    createTemplateFromFile(name) {
      if (!(name in templateMap)) throw new Error(`Template not found: ${name}`);
      const tpl = {};
      return Object.assign(tpl, {
        evaluate() {
          const rendered = evaluateGasTemplate(templateMap[name], tpl, (inc) => context.includeOptional(inc));
          return mockHtmlService.createHtmlOutput(rendered);
        },
      });
    },
  };

  const context = vm.createContext({
    HtmlService: mockHtmlService,
    Utilities: { formatDate: () => '2026-12-25 10:30:00' },
    console,
  });
  vm.runInContext(codeSource, context, { filename: 'Code.gs' });

  const output = context.doGet({ parameter: {} });
  const html = output.getContent();

  const idxTheme = html.indexOf('<style id="styles-theme">');
  const idxBase = html.indexOf('<style id="styles-base">');
  const idxLogin = html.indexOf('<style id="styles-login">');
  const idxFallback = html.indexOf('<style id="entry-shell-fallback">');

  assert.ok(idxTheme > 0, 'Rendered HTML missing <style id="styles-theme">');
  assert.ok(idxBase > idxTheme, 'Styles_Base must appear after Styles_Theme');
  assert.ok(idxLogin > idxBase, 'Styles_Login must appear after Styles_Base');
  assert.ok(idxFallback > idxLogin, 'entry-shell-fallback must appear after Styles_Login');
  assert.ok(!/<\?[!=]?/.test(html), 'Rendered HTML contains leftover GAS scriptlet tags');
});

test('D2: Rendered Index.html has zero duplicate HTML id attributes across all included partials', () => {
  const templateMap = buildGasTemplateMap();
  const rendered = evaluateGasTemplate(
    templateMap.Index,
    {
      appTitle: 'Dashboard Mukesra BRIN',
      appVersion: '0.2.0-dev',
      initialPage: 'dashboard',
      serverTimestamp: '2026-12-25 10:30:00',
    },
    (name) => templateMap[name] || ''
  );

  // Strip <script> and <style> bodies so we only inspect actual HTML element ids
  const htmlOnly = rendered
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '');

  const idRegex = /\bid="([^"]+)"/g;
  const seen = new Map();
  const duplicates = [];
  let m;
  while ((m = idRegex.exec(htmlOnly)) !== null) {
    const id = m[1];
    seen.set(id, (seen.get(id) || 0) + 1);
    if (seen.get(id) === 2) duplicates.push(id);
  }

  assert.deepEqual(duplicates, [], `Duplicate HTML ids found: ${duplicates.join(', ')}`);
});
