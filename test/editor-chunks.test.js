// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor's add-ons in the renderer build (R24): each a chunk loaded with
// import() (src/renderer/editor/addons.ts), with no copy of what it shares with
// the editor (scripts/editor-chunks.mjs, which scripts/build-renderer.mjs runs
// on the build's metafile).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = () => import(pathToFileURL(path.join(__dirname, '../scripts/editor-chunks.mjs')).href);
const ADDONS_DIR = path.join(__dirname, '../src/renderer/editor/addons');

test('the editor loads every add-on of editor/addons/ by its name, and no other', () => {
  const { addonNames } = require('../src/renderer/editor/addons.ts');
  const files = fs
    .readdirSync(ADDONS_DIR)
    .filter((f) => f.endsWith('.ts'))
    .map((f) => f.replace(/\.ts$/, ''));
  assert.deepEqual([...addonNames()].sort(), files.sort());
});

test('without a page, an add-on is not loaded', async () => {
  const { loadAddon, loadedAddon } = require('../src/renderer/editor/addons.ts');
  assert.equal(loadedAddon('vim'), null);
  await assert.rejects(loadAddon('vim'), /No page to load the editor's vim into/);
});

const meta = (outputs) => ({ inputs: {}, outputs: Object.fromEntries(Object.entries(outputs).map(([o, inputs]) => [o, { inputs: Object.fromEntries(inputs.map((i) => [i, { bytesInOutput: 1 }])), bytes: 1 }])) });

test('a build whose add-ons are chunks of their own, sharing one CodeMirror with the editor, is right', async () => {
  const { editorChunkProblems } = await load();
  assert.deepEqual(
    editorChunkProblems(
      meta({
        'out/renderer/chunks/install-a.js': ['node_modules/@codemirror/state/dist/index.js', 'node_modules/marked/lib/marked.esm.js', 'src/renderer/editor/core.ts'],
        'out/renderer/chunks/vim-b.js': ['node_modules/@replit/codemirror-vim/dist/index.js', 'src/renderer/editor/addons/vim.ts'],
        'out/renderer/chunks/lang-php-c.js': ['node_modules/@lezer/php/dist/index.js', 'src/renderer/editor/addons/lang-php.ts'],
      }),
      ['vim', 'lang-php'],
    ),
    [],
  );
});

test('an add-on with its own copy of a shared package, a package in two outputs or an add-on in no chunk is wrong', async () => {
  const { editorChunkProblems } = await load();
  const problems = editorChunkProblems(
    meta({
      'out/renderer/chunks/install-a.js': ['node_modules/@codemirror/state/dist/index.js', 'node_modules/marked/lib/marked.esm.js'],
      'out/renderer/chunks/lsp-b.js': ['node_modules/@codemirror/lsp-client/node_modules/marked/lib/marked.esm.js', 'src/renderer/editor/addons/lsp.ts'],
      'out/renderer/islands-index.js': ['src/renderer/islands/index.tsx', 'src/renderer/editor/addons/vim.ts'],
    }),
    ['lsp', 'vim', 'lang-zig'],
  );
  assert.equal(problems.length, 4, problems.join('\n'));
  assert.match(problems[0], /lsp-b\.js \(the editor's lsp\) carries its own copy of shared modules/);
  assert.match(problems[1], /islands-index\.js \(the editor's vim\) is not a chunk of its own/);
  assert.match(problems[2], /the editor's lang-zig add-on is in no chunk/);
  assert.match(problems[3], /^marked is in 2 outputs, not one/);
});
