// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The converted sheets in a page (scripts/css-vars): theme-boot.js leaves them
// and palette.css as they are (no read, no recoloured copy, no link switched
// off), and gives their variables the theme's values, the ones createRecolor
// gives their literals; the app's own look adds nothing.

const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
const { loadThemeScripts } = require('./helpers/theme-scripts');
const { axcDeclarations } = require('./helpers/stylesheet');

const read = (name) => fs.readFileSync(srcPaths.file('public/' + name), 'utf8');
const MANIFEST = JSON.parse(fs.readFileSync(srcPaths.file('src/renderer/theme/palette.generated.json'), 'utf8'));
const PAGES = ['index.html', 'commands.html', 'file-window.html', 'prompt-improver.html', 'stats.html', 'task-manager.html', 'notifications.html', 'web-window.html', 'listening.html'];

/** index.html's head: palette.css first, the app's sheets, then theme-boot.js. */
function openPage() {
  const dom = new JSDOM('<!DOCTYPE html><html><head>' + ['palette.css', 'style.css', 'pull-requests.css', 'app-theme.css'].map((name) => `<link rel="stylesheet" href="${name}">`).join('') + '</head><body></body></html>', { url: 'http://app.test/index.html', runScripts: 'outside-only' });
  const { window } = dom;
  const reads = [];
  window.XMLHttpRequest = class {
    open(method, url) {
      reads.push(url);
    }
    send() {}
  };
  loadThemeScripts(window);
  return { window, head: window.document.head, links: [...window.document.querySelectorAll('link')], reads, theme: window.AppTheme, themes: window.AppThemes };
}

/** The --axc-* declarations of the page's theme style, by name: each written as `name: value;`, with that one space. */
function injected(head) {
  const style = head.querySelector('style[data-app-theme-vars]');
  const spaced = axcDeclarations(style?.textContent ?? '').filter(([, written]) => written.startsWith(' '));
  return Object.fromEntries(spaced.map(([name, written]) => [name, written.slice(1)]));
}

test('every sheet of the pages is converted: each page loads palette.css first and theme-boot.js after its sheets', () => {
  assert.deepEqual(
    [...MANIFEST.sheets].sort(),
    fs
      .readdirSync(srcPaths.file('public'))
      .filter((f) => f.endsWith('.css') && !['palette.css', 'app-theme.css', 'app-font.css'].includes(f))
      .sort(),
  );
  for (const page of PAGES) {
    const html = read(page);
    const head = html.slice(0, html.indexOf('</head>'));
    const sheets = [...head.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map((m) => m[1]);
    assert.equal(sheets[0], 'palette.css', page);
    assert.ok(head.indexOf('src="theme-boot.js"') > head.lastIndexOf('rel="stylesheet"'), page);
    assert.ok(!head.includes('palette-manifest.js'), page);
  }
  const frame = read('pptx-preview.html');
  assert.ok(frame.indexOf('href="palette.css"') >= 0 && frame.indexOf('href="palette.css"') < frame.indexOf('href="pptx-preview.css"'));
});

test("the app's own look leaves palette.css to give the colours", () => {
  const page = openPage();
  assert.equal(page.theme.current(), null);
  assert.deepEqual(injected(page.head), {});
  assert.deepEqual(page.reads, []);
});

test("a theme gives the converted sheets' variables its colours, and reads or switches off no sheet", () => {
  for (const id of ['light-modern', 'dark-modern', 'hc-black', 'solarized-light', 'dracula']) {
    const page = openPage();
    const theme = page.themes.getAppTheme(id);
    assert.ok(theme, id);
    page.theme.apply(id);
    assert.deepEqual(page.reads, [], id);
    assert.deepEqual(
      page.links.map((l) => !!(l.sheet && l.sheet.disabled)),
      [false, false, false, false],
      id,
    );
    const values = injected(page.head);
    const recolor = page.themes.createRecolor(theme);
    const { variables } = MANIFEST;
    assert.deepEqual(Object.keys(values), Object.keys(variables), id);
    for (const [name, slot] of Object.entries(variables)) {
      if (slot.kind === 'plain') assert.equal(values[name], recolor.color(slot.text), `${id} ${name}`);
      else if (slot.kind === 'border') assert.equal(values[name], recolor.color(slot.text, 'border-color'), `${id} ${name}`);
      else assert.equal(values[name], page.themes.slotColor(theme, slot), `${id} ${name}`);
    }
    // And back to the app's own look: nothing of the theme stays.
    page.theme.apply(null);
    assert.deepEqual(injected(page.head), {}, id);
  }
});
