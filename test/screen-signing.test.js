// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The phone's side of what it says to the program that sees: the digits that
// both show, and what a text that is to be signed is for.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const srcPaths = require('../testing/paths');

const { codeOf, promiseOf, wishIn, wordsOf } = require(srcPaths.file('shared/src/screen-signing'));

const sha512 = (bytes) => new Uint8Array(createHash('sha512').update(bytes).digest());
const yes = (more = {}) => JSON.stringify({ app: 'Safari', computer: 'Desk', for: 'axiboard-screen-yes', hands: false, minutes: 10, number: 'AAAA', version: 1, ...more });

test('the digits and the promise are those the program makes of the same key and numbers', () => {
  // The same in mac/screen/tests/PhonesTests.swift.
  const key = new Uint8Array([4, ...new Uint8Array(64).fill(1)]);
  const [phoneNumber, macNumber] = [new Uint8Array(32).fill(2), new Uint8Array(32).fill(3)];
  assert.equal(Buffer.from(promiseOf(sha512, key, phoneNumber).slice(0, 8)).toString('base64'), 'MrPhT5vx+V0=');
  assert.equal(codeOf(sha512, { key, phoneNumber, macNumber }), '683 986');
  assert.equal(
    codeOf(() => new Uint8Array(64), { key, phoneNumber, macNumber }),
    '000 000',
  );
});

test('what is signed is read out of the text itself, in words', () => {
  assert.deepEqual(wishIn(yes()), { computer: 'Desk', app: 'Safari', hands: false, minutes: 10 });
  assert.equal(wordsOf(wishIn(yes())), 'Look at “Safari” on “Desk” for 10 minutes');
  assert.equal(wordsOf(wishIn(yes({ hands: true, minutes: 1 }))), 'Look at “Safari” on “Desk”, and use the mouse and the keyboard in it, for 1 minute');
  assert.equal(wordsOf(wishIn(yes({ app: undefined, display: true }))), 'Look at all that is on the screen of “Desk” for 10 minutes');
});

test('a text that the phone does not know whole is for nothing', () => {
  const others = [{ for: 'something-else' }, { version: 2 }, { more: 'that is new' }, { computer: 4 }, { hands: 'no' }, { minutes: 0 }, { minutes: 1.5 }, { minutes: '10' }, { app: '' }, { app: undefined }, { display: true }, { app: undefined, display: false }, { app: undefined, display: true, hands: true }];
  for (const other of others) assert.equal(wishIn(yes(other)), null, JSON.stringify(other));
  for (const text of ['', 'yes', 'null', '[]', '"axiboard-screen-yes"']) assert.equal(wishIn(text), null, text);
});
