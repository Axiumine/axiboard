// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/gql-read.ts: the readers of GitHub's GraphQL answers give their type's empty value for what is missing.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const gql = require(srcPaths.file('gql-read'));

test('str, num and bool keep only their own type', () => {
  assert.deepEqual([gql.str('a'), gql.str(''), gql.str(5), gql.str(null), gql.str(undefined), gql.str({})], ['a', '', '', '', '', '']);
  assert.deepEqual([gql.num(4), gql.num(0), gql.num(-2.5), gql.num('4'), gql.num(null), gql.num(undefined)], [4, 0, -2.5, 0, 0, 0]);
  assert.deepEqual([gql.bool(true), gql.bool(false), gql.bool('true'), gql.bool(1), gql.bool(null)], [true, false, false, false, false]);
});

test('text is a string that says something, else null', () => {
  assert.equal(gql.text('x'), 'x');
  assert.deepEqual([gql.text(''), gql.text(7), gql.text(null), gql.text(undefined), gql.text(['x'])], [null, null, null, null, null]);
});

test('dig follows a path of keys and gives undefined where it breaks', () => {
  const tree = { a: { b: { c: 1 }, n: null, z: 0 }, list: [1] };
  assert.equal(gql.dig(tree, 'a', 'b', 'c'), 1);
  assert.equal(gql.dig(tree, 'a', 'z'), 0);
  assert.deepEqual(gql.dig(tree, 'a', 'b'), { c: 1 });
  assert.equal(gql.dig(tree, 'a', 'n', 'c'), undefined);
  assert.equal(gql.dig(tree, 'a', 'missing', 'c'), undefined);
  assert.equal(gql.dig(tree, 'list', '0'), 1);
  assert.equal(gql.dig('text', 'length'), undefined);
  assert.equal(gql.dig(null, 'a'), undefined);
  assert.equal(gql.dig(undefined), undefined);
  assert.deepEqual(gql.dig(tree), tree);
});

test('rows keeps the objects of a list and drops what is not one', () => {
  const kept = { id: 1 };
  assert.deepEqual(gql.rows([kept, null, 'x', 3, undefined, { id: 2 }]), [kept, { id: 2 }]);
  assert.equal(gql.rows([kept])[0], kept);
  assert.deepEqual(gql.rows([]), []);
  for (const notAList of [null, undefined, 'x', 3, { length: 1, 0: {} }]) assert.deepEqual(gql.rows(notAList), []);
});

test('nodes reads the nodes of a connection', () => {
  assert.deepEqual(gql.nodes({ nodes: [{ id: 'a' }, null, { id: 'b' }], totalCount: 3 }), [{ id: 'a' }, { id: 'b' }]);
  for (const none of [null, undefined, {}, { nodes: null }, { nodes: 'x' }, 'x']) assert.deepEqual(gql.nodes(none), []);
});

test('colorOf accepts six hex digits only, as the colour goes into a style', () => {
  assert.equal(gql.colorOf('d73a4a'), 'd73a4a');
  assert.equal(gql.colorOf('ABCDEF'), 'ABCDEF');
  for (const bad of ['#d73a4a', 'd73a4', 'd73a4ab', 'red', 'd73a4a;}', 'gggggg', ' d73a4a', '', null, undefined, 123456]) assert.equal(gql.colorOf(bad), '', String(bad));
});

test('labelOf and personOf give every field, empty when GitHub left it out', () => {
  assert.deepEqual(gql.labelOf({ id: 'L1', name: 'bug', color: 'd73a4a', description: 'Broken', extra: 1 }), { id: 'L1', name: 'bug', color: 'd73a4a', description: 'Broken' });
  assert.deepEqual(gql.labelOf({ color: 'red;}', name: 4 }), { id: '', name: '', color: '', description: '' });
  assert.deepEqual(gql.personOf({ id: 'U1', login: 'ann', name: 'Ann', avatarUrl: 'https://a.example/ann', email: 'x' }), { id: 'U1', login: 'ann', name: 'Ann', avatar: 'https://a.example/ann' });
  assert.deepEqual(gql.personOf({ login: 'bob', avatarUrl: '' }), { id: '', login: 'bob', name: '', avatar: null });
  assert.deepEqual(gql.personOf({}), { id: '', login: '', name: '', avatar: null });
});
