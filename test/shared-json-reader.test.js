// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/json-reader.ts: the tree of a JSON file, as the desktop and Axiboard Server show it.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const jsonc = require('jsonc-parser');
const { AUTO_OPEN_CHILDREN, PAGE_SIZE, lineColumn, readJson, childCount, scalarText, nounOf, childrenOf } = require('../shared/src/json-reader.ts');

const rootOf = (text, options) => {
  const result = readJson(jsonc, text, options);
  assert.equal(result.ok, true);
  return result.root;
};

test('it keeps exact numbers and repeated keys, and says where a file breaks', () => {
  const root = rootOf('{"a": 12345678901234567890, "a": [true, null, "x"]}');
  assert.equal(childCount(root), 2);
  const [first, second] = childrenOf(root, '', PAGE_SIZE);
  assert.deepEqual([first.name, first.duplicate, first.path, scalarText(first.node)], ['a', true, '/a', '12345678901234567890']);
  assert.deepEqual([second.duplicate, second.path, childCount(second.node)], [true, '/a#1', 3]);
  assert.deepEqual(
    childrenOf(second.node, second.path, 2).map((child) => [child.name, child.index, child.path, scalarText(child.node)]),
    [
      [0, true, '/a#1/0', 'true'],
      [1, true, '/a#1/1', 'null'],
    ],
  );
  assert.equal(scalarText(childrenOf(second.node, '', 3)[2].node), '"x"');
  const broken = readJson(jsonc, '\uFEFF{\n "a": }');
  assert.deepEqual([broken.ok, broken.line, broken.column, broken.message], [false, 2, 7, 'Expected a value']);
  assert.equal(readJson(jsonc, '// c\n{}').ok, false);
  assert.deepEqual(rootOf('// c\n{"a":1,}', { comments: true }).entries.length, 1);
  assert.match(readJson(jsonc, '['.repeat(600)).message, /too deep/);
  assert.deepEqual(lineColumn('a\nb', 2), { line: 2, column: 1 });
});

test('what a node is called, and what has nothing to open', () => {
  assert.deepEqual([nounOf('object', 1), nounOf('object', 2), nounOf('array', 1), nounOf('array', 0)], ['key', 'keys', 'item', 'items']);
  assert.equal(childCount(rootOf('1')), 0);
  assert.equal(AUTO_OPEN_CHILDREN, 20);
});

test('a parser that finds no value, names no kinds or gives half a property', () => {
  const parser = (tree) => ({ createScanner: () => assert.fail('no kinds'), parseTree: () => tree, printParseErrorCode: () => 'Odd' });
  assert.equal(readJson(parser(undefined), '').message, 'Expected a value');
  const half = { type: 'object', offset: 0, length: 0, children: [{ type: 'property', offset: 0, length: 0 }] };
  assert.throws(() => readJson(parser(half), '{}'), /Missing part/);
  assert.deepEqual(readJson(parser({ type: 'object', offset: 0, length: 0 }), '{}').root, { type: 'object', entries: [] });
  assert.deepEqual(readJson(parser({ type: 'array', offset: 0, length: 0 }), '[]').root, { type: 'array', items: [] });
  const odd = { ...parser(undefined), parseTree: (_text, errors) => void errors.push({ error: 99, offset: 0, length: 1 }) };
  assert.equal(readJson(odd, 'x').message, 'Odd');
});
