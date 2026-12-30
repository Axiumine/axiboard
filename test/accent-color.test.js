// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { axcVariables, paintedWith } = require('./helpers/stylesheet');

// The pages, out of public/ (src/renderer/legacy) since R24: src/renderer/<page>.html.
const PAGES = srcPaths.file('src/renderer');
const { installAccent } = require(srcPaths.file('src/renderer/theme/accent'));

/** The accent (theme-boot.js, src/renderer/theme/accent.ts) in a window of its own, with a localStorage shared by the windows of one test. */
function openWindow(storage = new Map()) {
  const props = new Map();
  const listeners = {};
  const window = {
    addEventListener: (type, fn) => {
      listeners[type] = fn;
    },
  };
  installAccent(
    Object.assign(window, {
      document: { documentElement: { style: { setProperty: (k, v) => props.set(k, v), removeProperty: (k) => props.delete(k) } } },
      localStorage: {
        getItem: (k) => (storage.has(k) ? storage.get(k) : null),
        setItem: (k, v) => storage.set(k, String(v)),
        removeItem: (k) => storage.delete(k),
      },
    }),
  );
  return { api: window.AccentColor, props, storage, fire: (key, newValue) => listeners.storage?.({ key, newValue }) };
}

test('only #rrggbb colours are taken; anything else is the default', () => {
  const { api } = openWindow();
  assert.equal(api.normalize('#12AB34'), '#12ab34');
  for (const bad of [null, '', 'red', '#123', '#12345g', 'url(x)', '#123456; color: red']) assert.equal(api.normalize(bad), api.DEFAULT, String(bad));
});

test('a colour is painted at once, kept for the next windows, and the default clears both', () => {
  const storage = new Map();
  const first = openWindow(storage);
  assert.equal(first.props.size, 0, 'the stylesheet default until one is chosen');
  first.api.apply('#2fc4b2');
  assert.equal(first.props.get('--accent'), '#2fc4b2');
  const second = openWindow(storage);
  assert.equal(second.props.get('--accent'), '#2fc4b2', 'a window opened later starts with it');
  first.api.apply(first.api.DEFAULT);
  assert.equal(first.props.has('--accent'), false);
  assert.equal(storage.size, 0);
});

test('a change in another window reaches this one', () => {
  const { props, fire } = openWindow();
  fire('axiboard.accentColor', '#f06464');
  assert.equal(props.get('--accent'), '#f06464');
  fire('something-else', '#000000');
  assert.equal(props.get('--accent'), '#f06464');
  fire('axiboard.accentColor', null);
  assert.equal(props.has('--accent'), false);
});

test('at start the saved setting wins over the copy', () => {
  const storage = new Map([['axiboard.accentColor', '#5b9dff']]);
  const w = openWindow(storage);
  assert.equal(w.api.sync({ accentColor: '#e8b23a' }), '#e8b23a');
  assert.equal(w.props.get('--accent'), '#e8b23a');
  assert.equal(storage.get('axiboard.accentColor'), '#e8b23a');
  w.api.sync({});
  assert.equal(w.props.has('--accent'), false);
});

test('the presets are valid and the default is one of them', () => {
  const { api } = openWindow();
  assert.ok(api.PRESETS.some((p) => p.color === api.DEFAULT));
  for (const p of api.PRESETS) assert.equal(api.normalize(p.color), p.color);
});

test('every page loads the accent (theme-boot.js) in its head, after the stylesheets', () => {
  for (const page of fs.readdirSync(PAGES).filter((f) => f.endsWith('.html'))) {
    const html = fs.readFileSync(srcPaths.file('public/' + page), 'utf8');
    if (!html.includes('href="style.css"')) continue;
    const head = html.slice(0, html.indexOf('</head>'));
    assert.match(head, /<script src="theme-boot\.js"><\/script>/, page);
    assert.ok(head.indexOf('theme-boot.js') > head.lastIndexOf('rel="stylesheet"'), page);
  }
});

// A sheet as palette.css paints it with the app's own look (its colours are variables, scripts/css-vars).
const palette = axcVariables(fs.readFileSync(srcPaths.file('public/palette.css'), 'utf8'));
const sheet = (file) => paintedWith(palette, fs.readFileSync(srcPaths.file('public/' + file), 'utf8'));

test('the stylesheets draw the accent from --accent, not from its old values', () => {
  // The hex colours, and the reds and greens that went with a blue of 255.
  const old = /#8088ff|#a6abff|rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*255\b/gi;
  const oldPairs = ['120 130', '122 132', '128 136'];
  const isOld = ([, red, green]) => red === undefined || oldPairs.includes(`${red} ${green}`);
  for (const file of ['style.css', 'git-graph.css', 'pull-requests.css', 'web-page.css']) {
    const css = sheet(file).replace(/:root\s*\{[^}]*}/, '');
    const left = [...css.matchAll(old)].filter(isOld).map(([found]) => found);
    assert.deepEqual(left, [], `${file}: use var(--accent) (see the top of style.css)`);
  }
  assert.match(sheet('style.css'), /:root \{ --accent: #8088ff; }/);
});
