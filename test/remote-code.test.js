// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';

// What a paired device may send to ask about the code of a file (remote-code.ts), and to save an installer
// (remote-installers.ts).

const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { refusal } = require(paths.file('remote-api.js'));
const { createCodeMethods } = require(paths.file('remote-code.js'));
require(paths.file('remote-installers.js'));

const at = { line: 0, character: 0 };
const rename = { ...at, name: 'sum', version: 'a'.repeat(40) };

test('a symbol is asked about with a place, and no more text than a file can be', () => {
  const refused = (params) => refusal('get-code-symbol', ['/shop', 'a.ts', params]);
  assert.equal(refused({ ...at, word: 'total', text: 'x' }), null);
  for (const params of [{ line: 0 }, { ...at, word: 'w'.repeat(201) }, { ...at, text: 7 }]) assert.ok(refused(params), JSON.stringify(params));
});

test('a rename names the version of the file, and its yes the list that was seen', () => {
  const refused = (params) => refusal('rename-code-symbol', ['/shop', 'a.ts', params]);
  assert.equal(refused({ ...rename, token: 'b'.repeat(64) }), null);
  for (const params of [
    { ...rename, version: 'old' },
    { ...rename, version: 3 },
    { ...rename, token: 'yes' },
    { ...rename, token: 1 },
  ])
    assert.ok(refused(params), JSON.stringify(params));
});

test('both are answered only for a folder of a project', async () => {
  const methods = createCodeMethods({ lsp: {}, graph: {}, roots: () => [] });
  assert.equal((await methods['get-code-symbol'](null, '/shop', 'a.ts', at)).error, 'Not a folder of a project');
  assert.equal((await methods['rename-code-symbol'](null, '/shop', 'a.ts', rename)).error, 'Not a folder of a project');
});

test('an installer is saved only with texts, none of them too long', () => {
  const saved = (entry) => refusal('save-installer', [null, { url: 'https://example.com', description: 'A tool', category: 'Other', ...entry }]);
  assert.equal(saved({}), null);
  assert.ok(saved({ url: 5 }));
  assert.ok(saved({ category: 'c'.repeat(201) }));
});
