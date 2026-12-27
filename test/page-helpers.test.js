// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');
const { NAMES, helperFile } = require('../testing/page-helpers');
const { legacyOrClassic, classicFile } = require('../testing/classic/pages');
const srcPaths = require('../testing/paths');

// utils.js, icons.js and tool-window.js are built from the TypeScript modules (R23g), not frozen copies: the harnesses
// find them where the hand-frozen scripts were.

/** A jsdom page and a runner for the scripts in its context. */
function page() {
  const dom = new JSDOM('<!doctype html><body><button id="tool-window-pin"></button></body>', { runScripts: 'outside-only' });
  const context = dom.getInternalVMContext();
  return {
    dom,
    run: (/** @type {string} */ code) => vm.runInContext(code, context),
    script: (/** @type {string} */ name) => vm.runInContext(fs.readFileSync(/** @type {string} */ (helperFile(name)), 'utf8'), context),
  };
}

test('the three scripts are found where the frozen copies were', () => {
  assert.deepEqual(NAMES, ['utils.js', 'icons.js', 'tool-window.js']);
  for (const name of NAMES) {
    const built = /** @type {string} */ (helperFile(name));
    assert.ok(fs.existsSync(built), name);
    assert.equal(classicFile(name), built);
    assert.equal(legacyOrClassic(srcPaths.file('src/renderer/legacy'), name), built);
    assert.equal(srcPaths.file('public/' + name), built);
  }
  assert.equal(helperFile('session-config.js'), null);
});

test('utils.js defines its functions and tables on the page, and needs SessionConfig', () => {
  const { dom, run, script } = page();
  assert.throws(() => script('utils.js'), /SessionConfig is not defined/);
  run('globalThis.SessionConfig = { PERMISSION_MODES: [1], CODEX_SANDBOX_MODES: [2], CODEX_APPROVAL_POLICIES: [3] };');
  script('utils.js');
  const w = /** @type {any} */ (dom.window);
  assert.equal(w.escapeHtml('<a&b>'), '&lt;a&amp;b&gt;');
  assert.equal(w.shortProjectPath('/a/b/c'), 'b/c');
  assert.deepEqual([...w.LAUNCH_CLIS], ['claude', 'codex', 'opencode']);
  assert.deepEqual([...w.PERMISSION_MODES], [1]);
  // harnessIcon draws with the page's ICONS, read when called.
  w.ICONS = { claude: () => 'claude mark' };
  assert.equal(w.harnessIcon('codex'), 'claude mark');
});

test('icons.js gives ICONS, with the action icons only where the page loaded action-icons.js', () => {
  const without = page();
  without.script('icons.js');
  const none = /** @type {any} */ (without.dom.window);
  assert.equal(typeof none.ICONS.terminal(14), 'string');
  assert.equal(none.ICONS.folderOpen(14), '');
  const withIcons = page();
  withIcons.run('globalThis.ActionIcons = { actionIconSvg: (name, size) => "<svg " + name + " " + size + ">" };');
  withIcons.script('icons.js');
  assert.equal(/** @type {any} */ (withIcons.dom.window).ICONS.folderOpen(14), '<svg folderOpen 14>');
});

test('tool-window.js defines setupWindowPin and sets up the pin of the page at load', async () => {
  const { dom, run, script } = page();
  const w = /** @type {any} */ (dom.window);
  const calls = [];
  w.api = {
    getWindowOnTop: () => {
      calls.push('get');
      return Promise.resolve(true);
    },
    setWindowOnTop: () => Promise.resolve(false),
  };
  run('globalThis.ICONS = { pin: (size) => "<i>pin " + size + "</i>" };');
  script('tool-window.js');
  assert.equal(typeof w.setupWindowPin, 'function');
  const pin = w.document.getElementById('tool-window-pin');
  assert.equal(pin.innerHTML, '<i>pin 14</i>');
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(calls, ['get']);
  assert.equal(pin.getAttribute('aria-pressed'), 'true');
});
