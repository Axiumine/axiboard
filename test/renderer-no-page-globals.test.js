// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// R23g ratchet: the renderer's modules import one another; none publishes a
// helper as a page global or reads one by name. These must not come back
// under src/renderer: facade(), legacyFn / callLegacy (app/legacy.ts),
// legacy-globals.d.ts, installPageGlobals (app/page-globals.ts), and the
// `declare function|const|let|var` of a global read by its bare name.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const srcPaths = require('../testing/paths');

const RENDERER = srcPaths.file('src/renderer');

/** The renderer's sources (not the README, not the copies under legacy/ that main and the build still read). */
function sources(dir = RENDERER) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (file === path.join(RENDERER, 'legacy')) continue;
      out.push(...sources(file));
    } else if (/\.(tsx?|mts|js|mjs|cjs)$/.test(entry.name)) {
      out.push(file);
    }
  }
  return out;
}

const FORBIDDEN = [
  { what: 'facade(', re: /\bfacade\s*\(/ },
  { what: 'legacyFn', re: /\blegacyFn\b/ },
  { what: 'callLegacy', re: /\bcallLegacy\b/ },
  { what: 'legacy-globals', re: /legacy-globals/ },
  { what: 'installPageGlobals', re: /\binstallPageGlobals\b/ },
  // Indented or not: the space before is that of its own line.
  { what: 'a declared global (declare function|const|let|var)', re: /^[\t\v\f\ufeff\p{Zs}]*declare\s+(?:function|const|let|var)\s/mu },
];

test('no module of the renderer publishes or reads page globals by name (R23g)', () => {
  const files = sources();
  assert.ok(
    files.some((file) => file.endsWith(path.join('islands', 'index.tsx'))),
    'the renderer sources are read',
  );
  const found = [];
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    for (const { what, re } of FORBIDDEN) {
      if (re.test(text)) found.push(`${path.relative(RENDERER, file)}: ${what}`);
    }
  }
  assert.deepEqual(found, []);
});

/** The vendor libraries and helpers the entries published on window until R23g (app/vendors*.ts, the editor's globals...). */
const VENDOR_GLOBALS = [
  // The editor's.
  /\bwindow\.(?:createCodeEditor|createPlanEditor|createReadOnlyViewer|createEditableViewer|createMergeViewer|createUnifiedMergeViewer|cm[A-Z]\w*|CMEditorView|CMEditorState|CMMergeView)\b/,
  // The libraries', the terminal's and the other helpers.
  /\bwindow\.(?:marked|JsoncParser|DOMPurify|__axEditorAddons|__axEditorModules|Terminal|FitAddon|WebLinksAddon|SearchAddon|UnicodeGraphemesAddon|WebglAddon|ActionIcons|terminalGpu|NavBack|SessionConfigForm)\b/,
];

/** `text` without its comments (good enough for the check: a string holding // only loses matches). */
const withoutComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*/gm, '$1');

test('no production module reads or writes the vendors and helpers on window (R23g)', () => {
  const found = [];
  for (const file of sources()) {
    if (/\.test\.tsx?$|scenarios\.tsx?$|golden|driver?\.ts$/.test(file)) continue;
    const text = withoutComments(fs.readFileSync(file, 'utf8'));
    const match = VENDOR_GLOBALS.map((vendor) => text.match(vendor)).find(Boolean);
    if (match) found.push(`${path.relative(RENDERER, file)}: ${match[0]}`);
  }
  assert.deepEqual(found, []);
});

/**
 * What stays on window: the preload's api, the dev bridge, and what the blocking head script (theme-boot.js) sets.
 * Anything else read as `window.X` is a page global no production module publishes any more (it reads undefined and
 * throws when called), and the owner module is imported instead. The browser's own members are not page globals.
 */
const WINDOW_KEEPS = new Set(['api', '__ax', 'AppTheme', 'AppThemes', 'AccentColor', 'AppFont', 'AppThemeData']);
const WINDOW_NATIVE = new Set([
  'location',
  'document',
  'getComputedStyle',
  'addEventListener',
  'removeEventListener',
  'dispatchEvent',
  'open',
  'close',
  'focus',
  'blur',
  'matchMedia',
  'devicePixelRatio',
  'localStorage',
  'sessionStorage',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'setTimeout',
  'clearTimeout',
  'setInterval',
  'clearInterval',
  'innerWidth',
  'innerHeight',
  'outerWidth',
  'outerHeight',
  'getSelection',
  'navigator',
  'confirm',
  'alert',
  'prompt',
  'history',
  'scrollTo',
  'scrollX',
  'scrollY',
  'print',
  'postMessage',
  'performance',
  'ResizeObserver',
  'IntersectionObserver',
  'MutationObserver',
  'requestIdleCallback',
  'cancelIdleCallback',
  'parent',
  'top',
  'opener',
  'CSS',
  'Highlight',
  'queueMicrotask',
  'btoa',
  'atob',
  'fetch',
  'crypto',
  'screen',
  'visualViewport',
  'isSecureContext',
  'name',
  'event',
  'window',
  'Event',
  'Node',
  'Element',
  'HTMLElement',
  'URL',
  'Blob',
  'FileReader',
  'getSelection',
]);

/**
 * Files that look a name up on a window that is not the page's own, or that the page itself publishes and reads:
 * - theme/paint.ts: headScriptValue(name) reads what theme-boot.js set (callers pass AppTheme, AppThemes, AccentColor, AppFont);
 * - views/knowledge/lens.tsx, lens-recolor.ts: the script injected into a <webview>, whose window is the webview's own;
 * - views/sidebar/two-windows.ts: installTwoWindows() publishes the sidebar bridge as window.sidebarBridge and reads it back.
 */
const OWN_WINDOW_FILES = new Set(['theme/paint.ts', 'views/knowledge/lens.tsx', 'views/knowledge/lens-recolor.ts', 'views/sidebar/two-windows.ts']);

/** The production sources of the renderer (not the tests, the scenarios, the goldens and the drivers). */
const productionSources = () => sources().filter((file) => !/\.test\.tsx?$|scenarios\.tsx?$|golden|driver?\.ts$/.test(file));

/** A name read off window, globalThis or self. */
const BY_NAME = /\b(?:window|globalThis|self)\??\.([A-Za-z_$][\w$]*)/g;
/** A name read off a cast of window to a record of globals: (window as unknown as { Name?: ... }).Name. */
const BY_CAST = /\((?:window|globalThis) as [^)]*?\{\s*([A-Za-z_$][\w$]*)\??\s*:/g;
/** The ways to read any global at all, by a variable. */
const BY_ANY_NAME = [/\((?:window|globalThis) as [^)]*Record<string, unknown>\)\s*\[/, /\b(?:window|globalThis)\s*\[/, /Object\.defineProperty\(\s*(?:window|globalThis)\b/, /\(0,\s*eval\)/];
/** A helper that hands out the window typed as a bag of page globals, read as page().Name (the viewer panel's page(), the shell's win()). */
const BY_HELPER = /\b(?:page|pg|win|G)\(\)\.([A-Za-z_$][\w$]*)/g;

/** Whether one line reads a page global: a name window does not keep, or any name at all. */
function readsAGlobal(line) {
  if ([...line.matchAll(BY_NAME)].some(([, name]) => !WINDOW_KEEPS.has(name) && !WINDOW_NATIVE.has(name))) return true;
  if ([...line.matchAll(BY_CAST)].some(([, name]) => !WINDOW_KEEPS.has(name))) return true;
  return BY_ANY_NAME.some((way) => way.test(line));
}

/** Where `file` reads page globals. */
function globalsReadIn(file) {
  const text = withoutComments(fs.readFileSync(file, 'utf8'));
  const name = path.relative(RENDERER, file);
  const lines = text.split('\n').filter(readsAGlobal);
  const bags = [...text.matchAll(BY_HELPER)].filter(([, held]) => !WINDOW_KEEPS.has(held));
  return [...lines.map((line) => `${name}: ${line.trim().slice(0, 100)}`), ...bags.map(([read]) => `${name}: ${read}`)];
}

test('no production module reads a page global off window by name (R23g)', () => {
  const found = productionSources()
    .filter((file) => !OWN_WINDOW_FILES.has(path.relative(RENDERER, file).split(path.sep).join('/')))
    .flatMap(globalsReadIn);
  assert.deepEqual([...new Set(found)], []);
});

test('the viewer, the icons and the settings model are imported, not read off window (R23g)', () => {
  const read = (file) => withoutComments(fs.readFileSync(path.join(RENDERER, file), 'utf8'));
  assert.match(read('views/viewer/viewer-controls.ts'), /import \{[^}]*\bcreateViewerToolbar\b[^}]*} from '\.\/viewer-toolbar'/);
  assert.match(read('views/viewer/viewer-panel.ts'), /shared\/src\/markdown-links'/);
  assert.match(read('views/project-env/repo-web-link.ts'), /import \{ ICONS } from '\.\.\/\.\.\/ui\/icons'/);
  assert.match(read('views/dialogs/new-session-popover.tsx'), /import \{ ICONS } from '\.\.\/\.\.\/ui\/icons'/);
  assert.match(read('editor/codemirror-setup.ts'), /shared\/src\/settings-model'/);
  for (const file of ['views/viewer/viewer-panel.ts', 'views/viewer/viewer-controls.ts', 'views/project-env/repo-web-link.ts', 'views/dialogs/new-session-popover.tsx', 'editor/codemirror-setup.ts']) {
    assert.doesNotMatch(read(file), /\b(?:ICONS|MarkdownLinks|createViewerToolbar|SettingsModel)\b[^;\n]*(?:as unknown as|window\.)|window\.(?:ICONS|MarkdownLinks|createViewerToolbar|SettingsModel)\b/, `${file} reads no page global`);
  }
});

test('the modules that published page globals are gone (R23g)', () => {
  for (const file of ['app/facade.ts', 'app/legacy.ts', 'app/page-globals.ts', 'app/shell/page-functions.ts', 'legacy-globals.d.ts', 'app/vendors.ts', 'app/vendors-index.ts', 'terminal/publish.ts']) {
    assert.equal(fs.existsSync(path.join(RENDERER, file)), false, `${file} is deleted`);
  }
});
