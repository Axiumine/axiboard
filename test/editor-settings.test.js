// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

// The Editor section is React now (src/renderer/views/settings/sections.tsx, EditorFields).
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { EditorFields, EDITOR_SETTINGS } = require('../src/renderer/views/settings/sections.tsx');
const editorSettingsHtml = (prefs) => renderToStaticMarkup(React.createElement(EditorFields, { prefs }));

test('Settings › Editor shows the preferences the editor has, ticked as they are', () => {
  const html = editorSettingsHtml([
    { name: 'whitespace', label: 'Show Whitespace', on: true },
    { name: 'minimap', label: 'Minimap', on: false },
  ]);
  assert.match(html, /settings-section-title">Editor</);
  assert.match(html, /data-pref="whitespace" checked/);
  // React writes a switched-off box without the attribute: data-pref="minimap"/>.
  assert.match(html, /data-pref="minimap"\s*\/?>/);
  assert.ok(!html.includes('data-pref="vim"'), 'a preference the editor does not have is left out');
  // The order is the section's, not the list's.
  assert.ok(html.indexOf('data-pref="minimap"') < html.indexOf('data-pref="whitespace"'));
});

test('with no preference there is no section', () => {
  assert.equal(editorSettingsHtml([]), '');
});

test('every preference of the section has its help', () => {
  for (const setting of EDITOR_SETTINGS) assert.ok(setting.help.length > 20, setting.name);
});

test('the add-ons take from the main bundle exactly the modules it gives them', async () => {
  const { SHARED_MODULES, strayShared } = await import(pathToFileURL(path.join(__dirname, '../scripts/editor-chunks.mjs')).href);
  const setup = fs.readFileSync(srcPaths.file('public/codemirror-setup.js'), 'utf8');
  const given = setup.slice(setup.indexOf('export const EDITOR_SHARED_MODULES = {'), setup.indexOf('};', setup.indexOf('export const EDITOR_SHARED_MODULES = {')));
  const keys = [...given.matchAll(/^\s+(?:'([^']+)'|(\w+)):/gm)].map((m) => m[1] || m[2]);
  assert.deepEqual([...keys].sort(), [...SHARED_MODULES].sort());
  assert.deepEqual(strayShared({ 'node_modules/@codemirror/state/dist/index.js': {}, 'public/editor/addons/vim.mjs': {} }), ['node_modules/@codemirror/state/dist/index.js']);
  assert.deepEqual(strayShared({ 'node_modules/@replit/codemirror-vim/dist/index.js': {} }), []);
});
