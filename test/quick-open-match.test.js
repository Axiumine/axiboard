// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const { matchFiles } = require('../shared/src/quick-open-match.ts');

const files = (...rels) => rels.map((rel) => ({ folder: '/p', rel }));
const found = (rels, query, limit) => matchFiles(files(...rels), query, limit).map((file) => file.rel);

test('the likeliest first: whole name, its start, a part, every word, the path, the letters', () => {
  const rels = ['a/x-app-y.ts', 'app', 'app-main.ts', 'main/app.ts', 'application/z.md', 'a/p/p.md', 'other.md'];
  assert.deepEqual(found(rels, 'app'), ['app', 'main/app.ts', 'app-main.ts', 'a/x-app-y.ts', 'application/z.md', 'a/p/p.md']);
  assert.deepEqual(found(['main-app.ts', 'b.ts'], 'app main'), ['main-app.ts']);
  assert.deepEqual(found(['app/main.ts'], 'app main'), ['app/main.ts']);
  assert.deepEqual(found(['abc.ts', 'a/b/c.ts'], 'abc'), ['abc.ts', 'a/b/c.ts']);
});

test('nothing typed shows nothing, and the list is cut at its limit', () => {
  assert.deepEqual(found(['a'], '  '), []);
  assert.deepEqual(found(['b\\c'], 'x'), []);
  assert.deepEqual(found(['aa', 'ab', 'ac'], 'a', 2), ['aa', 'ab']);
  assert.deepEqual(found(['src/a.ts'], 'SRC\\A'), ['src/a.ts']);
});
