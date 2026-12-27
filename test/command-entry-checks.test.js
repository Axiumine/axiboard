// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { compact, entryProblems } = require(srcPaths.file('harnesses/commands/markdown'));

const entry = (id, over = {}) => ({ id, kind: 'slash', name: id, description: `${id} does a thing`, ...over });

test('compact drops the undefined, empty and empty-list fields and nothing else', () => {
  const kept = { id: 'a', cli: 'x', aliases: ['b'], argsRequired: false, count: 0 };
  const entry = { ...kept, hint: undefined, note: '', aliasesOld: [] };
  const result = compact(entry);
  assert.deepEqual(result, kept);
  assert.deepEqual(Object.keys(result), Object.keys(kept), 'the order stays');
});

test('entryProblems is empty for entries that have what is expected', () => {
  const entries = [entry('a', { aliases: ['b'] }), entry('c'), entry('d', { kind: 'flag' })];
  assert.deepEqual(
    entryProblems(entries, [
      ['slash', 2, ['a', 'b', 'c']],
      ['flag', 1, []],
    ]),
    [],
  );
});

test('entryProblems names too few of a kind, a missing name, a repeated id and a missing description', () => {
  const entries = [entry('a'), entry('a'), entry('c', { description: '' })];
  assert.deepEqual(
    entryProblems(entries, [
      ['slash', 4, ['a', 'z']],
      ['cli', 1, ['x']],
    ]),
    ['slash: 3 entries, expected at least 4', 'slash: z is missing', 'cli: 0 entries, expected at least 1', 'cli: x is missing', 'duplicate id a', 'c: no description'],
  );
});
