// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const stored = new Map();
globalThis.window = globalThis.window || new EventTarget();
globalThis.localStorage = { getItem: k => (stored.has(k) ? stored.get(k) : null), setItem: (k, v) => stored.set(k, String(v)) };

const editorModule = name => import(pathToFileURL(srcPaths.file(`public/editor/${name}.mjs`)).href);

test('Vim is off by default and has nothing until its add-on is loaded', async () => {
  const { readPref } = await editorModule('prefs');
  const { vimExtension } = await editorModule('vim-hook');
  assert.equal(readPref('vim'), false);
  assert.deepEqual(vimExtension(false), []);
});

test('with Vim on, the app\'s keys come before Vim\'s, and Vim before every other extension', async () => {
  // What the page loads (editor/addons.ts loadAddon keeps the module import() resolves to): the add-on's module.
  (await editorModule('addons')).registerLoadedAddon('vim', await editorModule('addons/vim'));
  const { vimExtension, appKeysFirst } = await editorModule('vim-hook');
  const ext = vimExtension(true, () => {});
  assert.equal(ext[0], appKeysFirst, 'the app\'s keys first');
  assert.equal(ext.length, 3);
  const core = fs.readFileSync(srcPaths.file('public/editor/core.mjs'), 'utf8');
  const list = core.slice(core.indexOf('const extensions = ['));
  assert.ok(list.indexOf('firstPrefExtensions(context)') < list.indexOf('lineNumbers()'), 'Vim\'s compartment heads the list');
  // The keys the app keeps are the scope the plugin runs.
  const find = fs.readFileSync(srcPaths.file('public/editor/find.mjs'), 'utf8');
  for (const key of ["key: 'Mod-f'", "key: 'Ctrl-g'", "key: 'Mod-s'", "mac: 'Mod-g'"]) assert.ok(find.includes(key), key);
  const symbols = fs.readFileSync(srcPaths.file('public/editor/symbols.mjs'), 'utf8');
  assert.match(symbols, /Mod-Shift-o.*scope: 'editor ax-editor-keys'/);
});

test('the mode as the status bar shows it', async () => {
  const { modeName } = await editorModule('vim-hook');
  assert.equal(modeName({ mode: 'insert' }), 'INSERT');
  assert.equal(modeName({ mode: 'visual', subMode: 'linewise' }), 'VISUAL LINE');
  assert.equal(modeName(null), 'NORMAL');
});
