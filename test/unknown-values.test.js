// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/common/unknown-values.ts: reading what was thrown or answered, without asserting its type.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { textOr, textIfAny, isRecord, isObject, isList, isWhole, holdsTexts, fieldsOf, fieldsIn, fieldOf, messageOf, messageIn, textIn, saidBy, reasonOf, codeOf } = require(srcPaths.file('src/common/unknown-values'));

test('an object with fields is a record, a list, null and a text are not', () => {
  assert.equal(isRecord({ a: 1 }), true);
  for (const value of [[], null, undefined, 'words', 3]) assert.equal(isRecord(value), false);
});

test('the fields of an object are its own, those of anything else are none', () => {
  const value = { a: 1 };
  assert.equal(fieldsOf(value), value);
  assert.deepEqual(fieldsOf(null), {});
  assert.deepEqual(fieldsOf([1]), {});
});

test('a value holds texts when each field asked for is one', () => {
  assert.equal(holdsTexts({ a: '', b: 'x', c: 3 }, ['a', 'b']), true);
  for (const value of [{ a: 'x' }, { a: 'x', b: 3 }, null, ['a', 'b'], 'ab']) assert.equal(holdsTexts(value, ['a', 'b']), false);
});

test('the words of what was thrown', () => {
  assert.equal(messageOf(new Error('broken')), 'broken');
  assert.equal(messageOf({ message: 3 }), '3');
  assert.equal(messageOf('plain'), 'plain');
  assert.equal(messageOf({}), '[object Object]');
  assert.equal(messageOf(null), 'null');
});

test('the code of what was thrown', () => {
  assert.equal(codeOf(Object.assign(new Error('no'), { code: 'ENOENT' })), 'ENOENT');
  for (const value of [new Error('no'), { code: 3 }, null, undefined, 'ENOENT']) assert.equal(codeOf(value), undefined);
});

test('a list is one, an object and a text are not', () => {
  assert.equal(isList([1]), true);
  for (const value of [{ length: 0 }, null, 'words']) assert.equal(isList(value), false);
});

test('an object or a list has fields to read, anything else has none', () => {
  assert.deepEqual([{}, [], null, 'x', 1].map(isObject), [true, true, false, false, false]);
  assert.deepEqual([{ a: 1 }, 'x', null].map(fieldsIn), [{ a: 1 }, {}, {}]);
  assert.deepEqual([3, 3.5, '3'].map(isWhole), [true, false, false]);
});

test('a field is read as `value[name]` reads it', () => {
  assert.equal(fieldOf({ code: 'ENOENT' }, 'code'), 'ENOENT');
  assert.equal(fieldOf('text', 'length'), 4);
  assert.equal(fieldOf(5, 'message'), undefined);
  assert.throws(() => fieldOf(null, 'message'), TypeError);
  assert.throws(() => fieldOf(undefined, 'message'), TypeError);
});

test('the message of a thrown value, when it is one, and as a template writes it', () => {
  assert.equal(messageIn(new Error('no')), 'no');
  assert.equal(messageIn({ message: 7 }), undefined);
  assert.equal(messageIn('thrown text'), undefined);
  assert.equal(textIn(new Error('no')), 'no');
  assert.equal(textIn('thrown text'), '');
  assert.equal(saidBy(new Error('no')), 'no');
  assert.equal(saidBy('thrown text'), 'undefined');
});

test('the reason of a thrown value is never empty-handed', () => {
  assert.equal(reasonOf(new Error('no')), 'no');
  assert.equal(reasonOf('thrown text'), 'thrown text');
  assert.equal(reasonOf(null), 'null');
  assert.equal(reasonOf(undefined), 'undefined');
});

test('what was sent where a text is asked is read as String() reads it, or else is the empty one', () => {
  assert.deepEqual(
    ['a', 3, ['b', 'c'], {}, true].map((value) => textOr(value)),
    ['a', '3', 'b,c', '[object Object]', 'true'],
  );
  assert.deepEqual(
    [undefined, null, 0, false, ''].map((value) => textOr(value)),
    ['', '', '', '', ''],
  );
  assert.equal(textOr(undefined, 'artifact'), 'artifact');
  assert.equal(textOr('report', 'artifact'), 'report');
});

test('a value as text, nothing for null and undefined alone', () => {
  assert.deepEqual(
    [undefined, null, 0, false, '', 'a', {}].map((value) => textIfAny(value)),
    ['', '', '0', 'false', '', 'a', '[object Object]'],
  );
});
