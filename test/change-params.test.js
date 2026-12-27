// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { checkChangeParams } = require(srcPaths.file('pull-request-edits'));

const kinds = {
  note: {
    fields: { text: (v) => typeof v === 'string', pin: (v) => typeof v === 'boolean' },
    optional: ['pin'],
    check: (fields) => (fields.text === 'refused' ? 'That text is refused' : null),
  },
  plain: { fields: { id: (v) => v === 1 } },
};
const check = (params) => checkChangeParams(kinds, params, 'Unknown change');

test('params that are not an object change nothing', () => {
  for (const params of [null, undefined, 'note', 7, ['note']]) assert.deepEqual(check(params), { error: 'Nothing to change' });
});

test('a kind that is not in the table, or only inherited, is unknown', () => {
  assert.deepEqual(check({}), { error: 'Unknown change: undefined' });
  assert.deepEqual(check({ kind: 'toString' }), { error: 'Unknown change: toString' });
  assert.deepEqual(check({ kind: 'other' }), { error: 'Unknown change: other' });
});

test('a field the kind does not take, a value it refuses or a field it needs is named', () => {
  assert.deepEqual(check({ kind: 'note', text: 'a', size: 1 }), { error: 'A note change takes no size' });
  assert.deepEqual(check({ kind: 'note', text: 3 }), { error: 'Not a valid text' });
  assert.deepEqual(check({ kind: 'note', pin: true }), { error: 'A note change needs text' });
  assert.deepEqual(check({ kind: 'note', text: null }), { error: 'A note change needs text' });
  assert.deepEqual(check({ kind: 'plain' }), { error: 'A plain change needs id' });
});

test('the kind can refuse the fields as a whole', () => {
  assert.deepEqual(check({ kind: 'note', text: 'refused' }), { error: 'That text is refused' });
});

test('the checked fields come back with their kind, without kind and remote and without empty values', () => {
  const noted = check({ kind: 'note', remote: 'origin', text: 'hello', pin: undefined });
  assert.equal(noted.spec, kinds.note);
  assert.deepEqual(noted.fields, { text: 'hello' });
  const pinned = check({ kind: 'note', text: 'hello', pin: false });
  assert.deepEqual(pinned.fields, { text: 'hello', pin: false });
  const plain = check({ kind: 'plain', id: 1 });
  assert.equal(plain.spec, kinds.plain);
  assert.deepEqual(plain.fields, { id: 1 });
});
