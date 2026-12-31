// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { branchNameOf } = require('../shared/src/git-graph-branch-name.ts');

const row = (hash, parents, extra = {}) => ({ hash, parents, ...extra });
const heads = (...names) => ({ refs: { heads: names } });
const remotes = (...list) => ({ refs: { remotes: list.map(([remote, name]) => ({ remote, name })) } });

test('a branch written on the record wins, the checked out one first', () => {
  const rows = [row('a', [], heads('topic', 'main'))];
  assert.equal(branchNameOf(rows, 'a', 'main'), 'main');
  assert.equal(branchNameOf(rows, 'a'), 'topic');
  assert.equal(branchNameOf([row('a', [], { refs: { heads: [{ name: 'held' }] } })], 'a'), 'held');
});

test('a remote branch loses its remote, origin first, and origin/HEAD is no branch', () => {
  assert.equal(branchNameOf([row('a', [], remotes(['fork', 'x'], ['origin', 'feature/y']))], 'a'), 'feature/y');
  assert.equal(branchNameOf([row('a', [], remotes(['fork', 'x']))], 'a'), 'x');
  assert.equal(branchNameOf([row('a', [], remotes(['origin', 'HEAD']))], 'a'), undefined);
});

test('a record without a branch takes the one its line leads to, past the stash and the uncommitted changes', () => {
  const rows = [row('u', ['c'], { kind: 'uncommitted' }), row('s', ['a'], { kind: 'stash' }), row('c', ['b'], heads('main')), row('b', ['a']), row('a', [])];
  assert.equal(branchNameOf(rows, 'a'), 'main');
  assert.equal(branchNameOf(rows, 'b'), 'main');
});

test('at a fork the line drawn in the same column is followed first', () => {
  const rows = [row('m2', ['m1'], heads('main')), row('f1', ['base'], heads('topic')), row('m1', ['base']), row('base', [])];
  assert.equal(branchNameOf(rows, 'base'), 'main');
  assert.equal(branchNameOf(rows, 'm1'), 'main');
});

test('a line that ends in no branch is left for another that continues the record', () => {
  const rows = [row('merge', ['top', 'side']), row('top', ['base']), row('side', ['base']), row('other', ['base'], heads('topic')), row('base', [])];
  assert.equal(branchNameOf(rows, 'base'), 'topic');
});

test('a merged branch that was deleted, and a record that is not there, have no name', () => {
  const rows = [row('merge', ['one', 'side'], heads('main')), row('side', ['one']), row('one', [])];
  assert.equal(branchNameOf(rows, 'side'), undefined);
  assert.equal(branchNameOf(rows, 'one'), 'main');
  assert.equal(branchNameOf(rows, 'gone'), undefined);
});

test('a ref with no name is no branch, and a record with no list of parents starts its line', () => {
  const rows = [row('c', ['a'], heads('main')), { hash: 'a', refs: { heads: [null, {}], remotes: [null] } }];
  assert.equal(branchNameOf(rows, 'a'), 'main');
});

test('the last record of a line with no branch has none, and nor has a record that is not there', () => {
  assert.equal(branchNameOf([row('a', [])], 'a'), undefined);
  assert.equal(branchNameOf([row('a', [])], 'z'), undefined);
});

test('a record listed twice, as two pages of a history can give it, is followed once', () => {
  const rows = [row('b', ['a']), row('b', ['a']), row('a', [])];
  assert.equal(branchNameOf(rows, 'a'), undefined);
});
