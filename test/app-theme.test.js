// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

// The app theme in a page (src/renderer/theme/app-theme.ts, in theme-boot.js
// with the accent, the fonts and the shared catalog), in jsdom.
const { JSDOM } = require('jsdom');
const { loadThemeScripts } = require('./helpers/theme-scripts');
const { innermostRules } = require('./helpers/stylesheet');

// The pages, out of public/ (src/renderer/legacy) since R24: src/renderer/<page>.html.
const PAGES = srcPaths.file('src/renderer');
const read = (name) => fs.readFileSync(srcPaths.file('public/' + name), 'utf8');
const KEY = 'axiboard.appTheme';

/** A window of the app, with a localStorage shared by the windows of one test. */
function openWindow(storage = new Map()) {
  const dom = new JSDOM('<!DOCTYPE html><html><head>' + '<link rel="stylesheet" href="palette.css"><link rel="stylesheet" href="style.css">' + '<link rel="stylesheet" href="../node_modules/@xterm/xterm/css/xterm.css"><link rel="stylesheet" href="app-theme.css">' + '</head><body></body></html>', {
    url: 'http://app.test/index.html',
    runScripts: 'outside-only',
  });
  const { window } = dom;
  const { document } = window;
  for (const [k, v] of storage) window.localStorage.setItem(k, v);
  const reads = [];
  window.XMLHttpRequest = class {
    open(method, url) {
      reads.push(url);
    }
    send() {}
  };
  const observers = [];
  const Base = window.MutationObserver;
  window.MutationObserver = class extends Base {
    constructor(fn) {
      super(fn);
      this.on = false;
      observers.push(this);
    }
    observe(...args) {
      this.on = true;
      return super.observe(...args);
    }
    disconnect() {
      this.on = false;
      return super.disconnect();
    }
  };
  const events = [];
  for (const type of ['app-theme-changed', 'accent-color-changed', 'app-font-changed']) window.addEventListener(type, (e) => events.push(e.type));
  loadThemeScripts(window);
  // The page's copy of localStorage stands for the windows' shared one.
  const sync = () => {
    storage.clear();
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      storage.set(k, window.localStorage.getItem(k));
    }
  };
  const root = document.documentElement;
  const props = {
    get: (name) => root.style.getPropertyValue(name) || undefined,
    get size() {
      return root.style.length;
    },
  };
  return {
    window,
    document,
    head: document.head,
    links: [...document.querySelectorAll('link')],
    props,
    root,
    reads,
    events,
    observers,
    get storage() {
      sync();
      return storage;
    },
    theme: window.AppTheme,
    dataset: () => ({ ...root.dataset }),
    variables: () => document.head.querySelector('style[data-app-theme-vars]'),
    storageEvent: (key, newValue) => window.dispatchEvent(new window.StorageEvent('storage', { key, newValue })),
    flush: () => new Promise((resolve) => setTimeout(resolve, 0)),
  };
}

test("the app's own look changes nothing and watches nothing", () => {
  const w = openWindow();
  assert.equal(w.theme.current(), null);
  assert.equal(w.head.children.length, 4);
  assert.deepEqual(w.reads, []);
  assert.deepEqual(w.observers, []);
  assert.deepEqual(w.dataset(), {});
  assert.equal(w.props.size, 0);
  assert.equal(
    w.links.some((l) => l.sheet && l.sheet.disabled),
    false,
  );
  assert.equal(w.theme.terminalPalette(), null);
  assert.equal(w.theme.editorPalette(), null);
  assert.equal(w.theme.color('#111118'), '#111118');
  w.theme.sync({});
  w.theme.sync({ appTheme: 'no-such-theme' });
  assert.equal(w.head.children.length, 4);
  assert.equal(w.storage.size, 0);
});

test("a theme gives the sheets' variables and its own in one style, and reads no file", () => {
  const w = openWindow();
  w.theme.apply('light-modern');
  assert.deepEqual(w.reads, [], 'no style sheet is read again');
  assert.equal(w.head.querySelectorAll('style').length, 1, 'no stand-in sheets');
  assert.equal(w.head.lastElementChild, w.variables());
  assert.deepEqual(w.dataset(), { appTheme: 'light-modern', appThemeType: 'light', appThemeBands: '' });
  assert.equal(w.props.get('color-scheme'), 'light');
  assert.equal(w.props.get('--accent'), '#005fb8', "the default accent is the theme's");
  const css = w.variables().textContent;
  assert.match(css, /^:root\[data-app-theme] \{\n--axc-/, "the sheets' variables, at (0,2,0) over palette.css");
  assert.match(css, /--vs-sidebar-background: #f8f8f8;/);
  assert.match(css, /--cm-minimap-bg: #ffffff;/);
  for (const mark of [/--cm-change-added: #[0-9a-f]{6};/, /--cm-change-changed: #[0-9a-f]{6};/, /--cm-change-deleted: #[0-9a-f]{6};/]) assert.match(css, mark);
  assert.match(css, /\.sbt-0 \{ color:/);
  assert.equal((css.match(/:root\[data-app-theme] \{/g) || []).length, 1);
  assert.equal(w.storage.get(KEY), 'light-modern');
  assert.ok(w.events.includes('app-theme-changed'));
  assert.equal(w.theme.terminalPalette().background.startsWith('#'), true);
  // Nothing on the page is watched since R23: the views paint the colours they set (theme/paint.ts).
  assert.equal(w.observers.filter((o) => o.on).length, 0);
});

test('another theme rewrites the same style, and the default one takes everything away', () => {
  const w = openWindow();
  w.theme.apply('light-modern');
  const style = w.variables();
  w.theme.apply('dracula');
  assert.equal(w.variables(), style);
  assert.equal(style.dataset.appThemeVars, 'dracula');
  assert.match(style.textContent, /--axc-plain-111118: #282a36;/i);
  w.theme.apply('axiboard');
  assert.equal(w.head.children.length, 4);
  assert.equal(w.variables(), null);
  assert.deepEqual(w.dataset(), {});
  assert.equal(w.props.size, 0);
  assert.equal(w.storage.size, 0);
  assert.equal(w.observers.filter((o) => o.on).length, 0);
});

test('the bars coloured against the theme are named (Light+: both)', () => {
  const w = openWindow();
  w.theme.apply('light-plus');
  assert.equal(w.root.dataset.appThemeBands, 'activity status');
});

test("the chosen accent is the app's own look's: a theme shows its own, and the choice comes back", () => {
  const w = openWindow();
  w.window.AccentColor.apply('#2fc4b2');
  assert.equal(w.props.get('--accent'), '#2fc4b2');
  w.theme.apply('dracula');
  assert.equal(w.props.get('--accent'), '#ff79c6');
  assert.equal(w.window.AccentColor.current(), '#ff79c6');
  assert.match(w.variables().textContent, /--vs-accent: #ff79c6;/);
  assert.equal(w.window.AccentColor.chosen(), '#2fc4b2');
  // Picked elsewhere while a theme shows: kept, and nothing is painted again.
  const shown = () => w.events.filter((type) => type === 'app-theme-changed').length;
  const before = shown();
  w.window.AccentColor.apply('#f06464');
  assert.equal(w.props.get('--accent'), '#ff79c6');
  assert.equal(shown(), before);
  w.theme.apply('axiboard');
  assert.equal(w.props.get('--accent'), '#f06464');
  assert.equal(w.window.AccentColor.current(), '#f06464');
});

test('a window opens in the stored theme and follows the other windows', () => {
  const storage = new Map([[KEY, 'dracula']]);
  const w = openWindow(storage);
  assert.equal(w.theme.current().id, 'dracula', 'before any other script runs');
  assert.equal(w.variables().dataset.appThemeVars, 'dracula');
  w.storageEvent(KEY, 'light-modern');
  assert.equal(w.theme.current().id, 'light-modern');
  w.storageEvent('something-else', 'dracula');
  assert.equal(w.theme.current().id, 'light-modern');
  w.storageEvent(KEY, null);
  assert.equal(w.theme.current(), null);
  w.theme.sync({ appTheme: 'nord' });
  assert.equal(w.storage.get(KEY), 'nord', 'the saved setting wins over the copy');
});

test('colours set on the page are left to the views that set them: no element is repainted, at any theme', async () => {
  const w = openWindow();
  const star = w.document.createElement('button');
  star.className = 'session-pin';
  star.setAttribute('style', 'color: #111118');
  const svg = w.document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'gg-graph-svg');
  const node = w.document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  node.setAttribute('fill', '#14141a');
  node.setAttribute('stroke', '#111118');
  svg.appendChild(node);
  w.document.body.append(star, svg);
  w.theme.apply('light-modern');
  await w.flush();
  assert.equal(star.getAttribute('style'), 'color: #111118');
  assert.deepEqual([node.getAttribute('fill'), node.getAttribute('stroke')], ['#14141a', '#111118']);
  // What a view writes there instead (src/renderer/theme/paint.ts): the theme's colour of the app's.
  assert.equal(w.theme.color('#111118'), '#ffffff');
  w.theme.apply('dracula');
  star.setAttribute('style', 'color: #e0e0f4');
  await w.flush();
  assert.equal(star.getAttribute('style'), 'color: #e0e0f4');
  w.theme.apply('axiboard');
  assert.equal(star.getAttribute('style'), 'color: #e0e0f4');
});

test('content built off the page gets the colours it will have on it', async () => {
  const w = openWindow();
  const built = () => {
    const wrap = w.document.createElement('div');
    wrap.innerHTML = '<button class="session-pin" style="color: #111118"></button>';
    return { wrap, pin: wrap.firstElementChild };
  };
  const plain = built();
  w.theme.paint(plain.wrap);
  assert.equal(plain.pin.getAttribute('style'), 'color: #111118');
  w.theme.apply('light-modern');
  const off = built();
  w.theme.paint(off.wrap);
  // The colour a view draws on the page under the theme (theme/paint.ts).
  assert.equal(off.pin.getAttribute('style'), `color: ${w.theme.color('#111118')}`);
  assert.notEqual(off.pin.getAttribute('style'), 'color: #111118');
  // Put on the page it stays so: nothing there is painted again (R23).
  w.document.body.appendChild(off.wrap);
  await w.flush();
  assert.equal(off.pin.getAttribute('style'), `color: ${w.theme.color('#111118')}`);
});

test('previews that were closed are forgotten when another opens', () => {
  const w = openWindow();
  const preview = () => {
    const sent = [];
    return { sent, isConnected: true, contentWindow: { postMessage: (message) => sent.push(message) } };
  };
  const closed = preview();
  w.theme.frame(closed, 'style.css');
  closed.isConnected = false;
  const open = preview();
  w.theme.frame(open, 'style.css');
  closed.isConnected = true; // it would still hear a change, had it been kept
  w.theme.apply('nord');
  assert.deepEqual([closed.sent.length, open.sent.length], [1, 2]);
});

test("a sandboxed preview is sent the theme's values of the sheets' variables, and nothing with the default", () => {
  const w = openWindow();
  const sent = [];
  const frame = { isConnected: true, contentWindow: { postMessage: (message) => sent.push(message) } };
  w.theme.frame(frame, 'pptx-preview.css');
  w.theme.apply('light-modern');
  w.theme.apply('axiboard');
  assert.deepEqual(
    sent.map((m) => m.type),
    ['axiboard-theme', 'axiboard-theme', 'axiboard-theme'],
  );
  assert.equal(sent[0].vars, '');
  assert.match(sent[1].vars, /^--axc-plain-111118: #ffffff;$/m);
  assert.equal(sent[2].vars, '');
  assert.deepEqual(w.reads, []);
});

test('every page of the app paints the theme before it draws: in its head, after its sheets', () => {
  const pages = fs.readdirSync(PAGES).filter((name) => name.endsWith('.html') && read(name).includes('href="style.css"'));
  assert.ok(pages.length >= 7);
  for (const page of pages) {
    const html = read(page);
    const head = html.slice(0, html.indexOf('</head>'));
    const at = (text) => {
      const i = head.indexOf(text);
      assert.ok(i >= 0, `${page}: ${text} is not in the head`);
      return i;
    };
    const order = ['href="palette.css"', 'href="style.css"', 'href="app-theme.css"', 'src="theme-boot.js"'].map(at);
    assert.deepEqual(
      order,
      [...order].sort((a, b) => a - b),
      page,
    );
    assert.ok(head.lastIndexOf('.css">') < order[3], `${page}: a style sheet after the script`);
    assert.equal(html.split('src="theme-boot.js"').length, 2, `${page}: loaded once`);
    for (const old of ['accent.js', 'app-theme-data.js', 'app-themes.js', 'palette-manifest.js', 'app-theme.js', 'app-font.js']) {
      assert.ok(!html.includes(`src="${old}"`), `${page}: ${old} is in theme-boot.js now`);
    }
  }
});

test("the themes' own rules match nothing with the app's own look", () => {
  const css = read('app-theme.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = innermostRules(css).flatMap(([selector]) => selector.trim().split(/,\s*(?=:root)/));
  assert.ok(selectors.length > 20);
  for (const selector of selectors) assert.match(selector.trim(), /^:root\[data-app-theme/, selector);
});

test("the terminals take the theme's colours", () => {
  const w = openWindow();
  // The bundle carries React (the terminals' find bar), which reads the page's document as it loads.
  const context = vm.createContext({ window: w.window, document: w.window.document });
  // terminal-themes (src/renderer/terminal, TypeScript), as the classic script it was.
  const themes = require('../testing/terminal-classic').terminalScript({ names: ['getTerminalTheme', 'terminalContrast', 'DEFAULT_TERMINAL_THEME'] });
  vm.runInContext(`${themes}\nthis.api = { get: getTerminalTheme, contrast: terminalContrast, own: DEFAULT_TERMINAL_THEME };`, context);
  const { api } = context;
  assert.equal(api.get(), api.own);
  assert.equal(api.contrast(), 1);
  w.theme.apply('light-modern');
  assert.equal(api.get().background, w.theme.terminalPalette().background);
  assert.equal(api.contrast(), 4.5);
  w.theme.apply('axiboard');
  assert.equal(api.get(), api.own);
  assert.equal(api.contrast(), 1);
});
