// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What names the place of a comment on a diff (shared/src/diff-comment-names.ts), over made-up hunks.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { parseUnifiedDiff } = require(paths.file('shared/src/git-diff-model.ts'));
const { namingAt, isSameName, blockOf } = require(paths.file('shared/src/diff-comment-names.ts'));

/** One hunk from line `start` of both versions. */
function hunk(start, ...lines) {
  const count = (signs) => lines.filter((line) => signs.includes(line.charAt(0))).length;
  return parseUnifiedDiff(['--- a/f', '+++ b/f', `@@ -${start},${count(' -')} +${start},${count(' +')} @@`, ...lines, ''].join('\n'));
}

/** What names the line with this text. */
function naming(diff, text) {
  const line = diff.hunks.flatMap((one) => one.lines).find((one) => one.text === text);
  return namingAt(diff, line.index, line.index);
}

const named = (diff, text) => {
  const { names, isReached } = naming(diff, text);
  return [names, isReached];
};

test('at the margin the heading of the block names a line, and what is indented is named by what holds it', () => {
  assert.deepEqual(named(hunk(5, ' [a]', ' x = 1', '+y = 2'), 'y = 2'), [['[a]'], true]);
  assert.deepEqual(named(hunk(5, ' [a]', '+'), ''), [['[a]'], true]);
  assert.deepEqual(named(hunk(5, ' ## dev', ' ', '+words'), 'words'), [['## dev'], true]);
  assert.deepEqual(named(hunk(5, ' function pay(order) {', '+  total();'), '  total();'), [['function pay(order) {'], true]);
  // A key that may stand in every block is not enough: the one above it is kept too.
  assert.deepEqual(named(hunk(5, ' ---', ' env: dev', ' server:', '+  port: 1'), '  port: 1'), [['server:', 'env: dev'], true]);
  // A brace on a line of its own names nothing: the head before it does.
  assert.deepEqual(named(hunk(5, ' function a()', ' {', '+  x();'), '  x();'), [['function a()'], false]);
  assert.deepEqual(named(hunk(5, ' [a]', ' {', ' ', '+x'), 'x'), [['[a]'], true]);
  // The first line in it is its own name.
  assert.deepEqual(named(hunk(5, ' [a]', ' {', '+x'), 'x'), [[], true]);
  // A deeper line holds nothing, and one that both closes and opens is a head.
  assert.deepEqual(named(hunk(5, ' } else {', '   deeper();', '+x();'), 'x();'), [['} else {'], true]);
  assert.deepEqual(named(hunk(5, ' } else {', '+  x();'), '  x();'), [['} else {'], true]);
  // The end of a head written over several lines is the same on all: the line it starts on names it.
  assert.deepEqual(named(hunk(5, ' function pay(', '   order,', ' ) {', '+  x();'), '  x();'), [['function pay('], false]);
  assert.deepEqual(named(hunk(5, ' function Row({', '   order,', ' }: Props) {', '+  x();'), '  x();'), [['function Row({'], true]);
  // A block that is closed does not hold what comes after it.
  assert.deepEqual(named(hunk(5, ' [a]', ' }', '+const a = 1;'), 'const a = 1;'), [[], true]);
});

test('the first line after an empty one names the lines of its paragraph, unless a title or a head does', () => {
  assert.deepEqual(named(hunk(5, ' ## dev', ' ', ' Host is x.', '+Retries: 5'), 'Retries: 5'), [['## dev'], true]);
  assert.deepEqual(named(hunk(5, ' ', ' first', '+second'), 'second'), [['first'], false]);
  assert.deepEqual(named(hunk(1, ' first', '+second'), 'second'), [['first'], true]);
  // The paragraph nearest to it, not every one above.
  assert.deepEqual(named(hunk(1, ' one', ' ', ' two', '+three'), 'three'), [['two'], true]);
});

test('a comment line of one "#" inside a section does not hide which section it is', () => {
  assert.deepEqual(named(hunk(5, ' [a]', ' # how often', '+x = 1'), 'x = 1'), [['# how often', '[a]'], true]);
  assert.deepEqual(named(hunk(5, ' ---', ' env: a', ' # limits', '+x: 1'), 'x: 1'), [['# limits', 'env: a'], true]);
  // No section in sight: only from the top is it known that there is none.
  assert.deepEqual(named(hunk(5, ' # how often', '+x = 1'), 'x = 1'), [['# how often'], false]);
  assert.deepEqual(named(hunk(1, ' # how often', '+x = 1'), 'x = 1'), [['# how often'], true]);
});

test('a line that is the head of its own block is named by nothing above it', () => {
  assert.deepEqual(named(hunk(5, ' [a]', '+[b]'), '[b]'), [[], true]);
  assert.deepEqual(named(hunk(5, ' {', '+"name": "a",'), '"name": "a",'), [[], true]);
  assert.deepEqual(named(hunk(5, ' x', ' ', '+function b() {'), 'function b() {'), [[], true]);
  assert.deepEqual(named(hunk(5, ' [a]', ' ', '+y'), 'y'), [['[a]'], true]);
  assert.deepEqual(named(hunk(5, ' f(x) {', '+  [b]'), '  [b]'), [['f(x) {'], true]);
});

test('lines taken away are named in the old version, and say nothing of blocks that moved', () => {
  const diff = hunk(5, ' [a]', '-old', '+new');
  assert.deepEqual(naming(diff, 'old'), { names: ['[a]'], isReached: true, moved: [], isBrought: false });
  assert.equal(naming(hunk(5, '+[a]', '+x'), 'x').isBrought, true);
});

test('a heading that was added above a line and taken away somewhere says that blocks changed places', () => {
  const swapped = hunk(1, '-[dev]', '+[prod]', ' a = 1', '-[prod]', '+[dev]', ' a = 1', '+x');
  assert.deepEqual(naming(swapped, 'x').moved, ['[prod]', '[dev]']);
  // A head written over several lines is one from its first line on.
  assert.deepEqual(naming(hunk(1, '-function a(', '+function b(', '   x,', '-function b(', '+function a(', '+y'), 'y').moved, ['function b(', 'function a(']);
  // One that is new moved from nowhere, and a line that is no heading says nothing.
  assert.deepEqual(naming(hunk(1, '-a = 1', '+[new]', '+a = 1', '+x'), 'x').moved, []);
});

test('names are the same when both are whole, and where one is out of sight as far as both see', () => {
  const name = (names, isReached, moved = []) => ({ names, isReached, moved });
  assert.equal(isSameName(name(['[a]'], true), name(['[a]'], true, ['[b]'])), true);
  assert.equal(isSameName(name(['[a]'], true), name(['[b]'], true)), false);
  assert.equal(isSameName(name(['[a]'], true), name([], true)), false);
  assert.equal(isSameName(name(['[a]'], true), name([], false)), true);
  assert.equal(isSameName(name(['x', '[a]'], false), name(['y'], false)), false);
  assert.equal(isSameName(name([], false), name(['[a]'], true, ['[a]'])), false);
  // Nothing names the place: blocks that changed places above are all that tells.
  assert.equal(isSameName(name([], true), name([], true)), true);
  assert.equal(isSameName(name([], true), name([], true, ['[a]'])), false);
});

test('a block goes up to its name and down to where it ends', () => {
  const down = (...lines) => blockOf({ up: ['  a', 'head', 'beyond'], down: lines }, 'head').down;
  assert.deepEqual(blockOf({ up: ['  a', 'head', 'beyond'], down: [] }, 'head'), { up: ['  a', 'head'], down: [] });
  assert.equal(blockOf({ up: ['a'], down: [] }, 'head'), null);
  assert.deepEqual(down('b', '', 'c'), ['b']);
  assert.deepEqual(down('b', '---', 'c'), ['b']);
  assert.deepEqual(down('b', '[next]', 'c'), ['b']);
  assert.deepEqual(down('  x', '},', 'c'), ['  x', '}']);
  assert.deepEqual(down('b', 'c'), ['b', 'c']);
});

test('the first line of a paragraph that had lines put above it still names its lines, and no other block’s does', () => {
  const kept = { names: ['server dev'], isReached: true, moved: [] };
  const up = ['port 1', 'server dev'];
  const isSame = (...lines) => isSameName(kept, naming(hunk(1, ...lines), 'retries 5'), up);
  assert.equal(isSame('+first', ' server dev', ' port 1', ' retries 5'), true);
  // Another line between the name and the place, and another block.
  assert.equal(isSame('+first', ' server dev', '+port 2', ' retries 5'), false);
  assert.equal(isSame(' server prod', ' port 1', ' retries 5'), false);
  // A name that was not among the lines kept above it cannot be checked.
  assert.equal(isSameName(kept, naming(hunk(1, '+first', ' server dev', ' retries 5'), 'retries 5'), []), false);
});
