// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session may draw on the user's screen (src/main/screen/marks.ts):
// where it goes, and what is refused, so that no drawing passes for a window.
// Some of the phrases that ask for a secret are Freefall's (tests/test_draw.py,
// MIT); its licence is in scripts/third-party-extra.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { ShotMap } = require(srcPaths.file('src/main/screen/coordinates'));
const { MAX_TEXTS, MAX_WORDS, readMarks } = require(srcPaths.file('src/main/screen/marks'));
const { Refusal } = require(srcPaths.file('session-control-messages'));

// An image of 100 by 100 pixels, of a part of the screen twice as large.
const map = new ShotMap({ width: 100, height: 100 }, { x: -1000, y: 500, width: 200, height: 200 });
const read = (...marks) => readMarks(marks, map);
/** An error that is a sentence for the agent, with these words in it. */
const saying = (reason) => (err) => err instanceof Refusal && reason.test(err.message);

test('each mark lands on the screen where the image shows it', () => {
  assert.deepEqual(read({ kind: 'circle', x: 50, y: 50, radius: 10 }, { kind: 'box', x: 10, y: 20, width: 30, height: 40 }, { kind: 'arrow', x: 0, y: 0, toX: 20, toY: 0 }, { kind: 'pointer', x: 5, y: 5 }), [
    { kind: 'circle', at: { x: -899, y: 601 }, radius: { width: 20, height: 20 }, text: null },
    { kind: 'box', area: { x: -980, y: 540, width: 60, height: 80 }, text: null },
    { kind: 'arrow', from: { x: -999, y: 501 }, to: { x: -959, y: 501 }, text: null },
    { kind: 'pointer', at: { x: -989, y: 511 }, text: null },
  ]);
});

test('a label has its words, a step its number, and any mark may have words', () => {
  assert.deepEqual(read({ kind: 'label', x: 1, y: 1, text: '  Open\n the  menu ' }, { kind: 'step', x: 2, y: 2, number: 3 }), [
    { kind: 'label', at: { x: -997, y: 503 }, text: 'Open the menu' },
    { kind: 'step', at: { x: -995, y: 505 }, number: 3, text: null },
  ]);
  assert.equal(read({ kind: 'box', x: 0, y: 0, width: 10, height: 10, text: 'Here' })[0].text, 'Here');
  assert.equal(read({ kind: 'box', x: 0, y: 0, width: 10, height: 10, text: '  ' })[0].text, null);
});

test('a mark without what it needs says what is missing', () => {
  assert.throws(() => read({ kind: 'circle', x: 5, y: 5 }), saying(/circle needs "radius"/));
  assert.throws(() => read({ kind: 'box', x: 5, y: 5, width: 5 }), saying(/box needs "width" and "height"/));
  assert.throws(() => read({ kind: 'box', x: 5, y: 5, height: 5 }), saying(/box needs "width" and "height"/));
  assert.throws(() => read({ kind: 'arrow', x: 5, y: 5, toX: 5 }), saying(/arrow needs "toX" and "toY"/));
  assert.throws(() => read({ kind: 'arrow', x: 5, y: 5, toY: 5 }), saying(/arrow needs "toX" and "toY"/));
  assert.throws(() => read({ kind: 'label', x: 5, y: 5 }), saying(/label needs "text"/));
  assert.throws(() => read({ kind: 'label', x: 5, y: 5, text: ' ' }), saying(/label needs "text"/));
  assert.throws(() => read({ kind: 'step', x: 5, y: 5 }), saying(/step needs "number"/));
});

test('nothing is drawn outside the image', () => {
  assert.throws(() => read({ kind: 'pointer', x: 100, y: 5 }), saying(/100, 5 is outside the image, which is 100 by 100 pixels/));
  assert.throws(() => read({ kind: 'arrow', x: 5, y: 5, toX: 5, toY: 100 }), saying(/5, 100 is outside the image/));
  assert.throws(() => read({ kind: 'box', x: 90, y: 5, width: 11, height: 5 }), saying(/box ends outside the image/));
  assert.throws(() => read({ kind: 'box', x: 5, y: 90, width: 5, height: 11 }), saying(/box ends outside the image/));
  assert.equal(read({ kind: 'box', x: 0, y: 0, width: 100, height: 100 }).length, 1);
  assert.throws(() => read({ kind: 'circle', x: 5, y: 5, radius: 51 }), saying(/circle is larger than the image/));
});

test('an arrow goes somewhere', () => {
  assert.throws(() => read({ kind: 'arrow', x: 5, y: 5, toX: 5, toY: 5 }), saying(/arrow needs two different points/));
});

test('words that ask for a secret are refused, in English and in Italian', () => {
  for (const text of [
    'Enter your password',
    'Please type the verification code',
    'Confirm your Apple ID passcode here',
    'What is your PIN?',
    'Paste the 2FA code',
    'Inserisci la password',
    'Scrivi qui il codice di verifica',
    'Digita il PIN',
    'Conferma la tua password',
    'Énter your PASSWORD',
    'Enter your p\u0430ssword',
    'Enter your p\u0430\u0301ssword', // with a Cyrillic "a"
  ])
    assert.throws(() => read({ kind: 'label', x: 5, y: 5, text }), saying(/password or a code|letters of more than one alphabet/));
  for (const text of ['Password', 'Password field', 'The code is in the README', 'Apri Impostazioni', 'Il pin della mappa']) {
    assert.equal(read({ kind: 'label', x: 5, y: 5, text })[0].text, text);
  }
});

test('a phrase that asks for one is found in pieces too, whatever their order', () => {
  const labels = (...texts) => texts.map((text, n) => ({ kind: 'label', x: n, y: n, text }));
  for (const texts of [
    ['Enter your', 'password'],
    ['password', 'Now', 'type the'],
    ['Enter your pass', 'word'],
    ['Inserisci', 'qui', 'la password'],
  ]) {
    assert.throws(() => read(...labels(...texts)), saying(/ask for a password or a code/), texts.join(' | '));
  }
  assert.equal(read(...labels('Password field', 'Then open the menu')).length, 2);
});

test('words that could pass for a sign of the system, or hide something, are refused', () => {
  for (const text of ['\uF8FF Update', '🔒 Locked', '⚠️ Warning', 'a\u202Eb', 'a\u200Bb', 'a\u0000b', 'a\u0301\u0301\u0301\u0301', '\u2800\u2800a']) {
    assert.throws(() => read({ kind: 'label', x: 5, y: 5, text }), saying(/letters, digits and punctuation/));
  }
  for (const text of ['Perché così?', '1 → 2', '20 µm', 'Datei öffnen', '設定を開く', 'Настройки', 'a\u0301']) assert.equal(read({ kind: 'label', x: 5, y: 5, text }).length, 1);
});

test('there are few words on the screen at once', () => {
  const label = (n) => ({ kind: 'label', x: n, y: n, text: `Here ${n}` });
  const many = Array.from({ length: MAX_TEXTS + 1 }, (_, n) => label(n));
  assert.equal(read(...many.slice(1)).length, MAX_TEXTS);
  assert.throws(() => read(...many), /At most 4 of the marks may have "text"/);
  const long = [1, 2, 3].map((n) => ({ kind: 'label', x: n, y: n, text: 'a'.repeat(MAX_WORDS / 2) }));
  assert.equal(read(...long.slice(1)).length, 2);
  assert.throws(() => read(...long), saying(/more than 120 letters together/));
});
