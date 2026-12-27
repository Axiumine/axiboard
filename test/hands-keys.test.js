// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The keys Axiboard may press: a list of those that stay in the program they are pressed in, and no other.
const test = require('node:test');
const assert = require('node:assert/strict');
const { file } = require('../testing/paths');
const { isCopy, isPaste, mayPress, readKeys, readText, MOST_LETTERS } = require(file('src/main/hands/keys'));

const REFUSED = /may not be pressed/;

test('single keys, whatever they are called', () => {
  assert.deepEqual(readKeys('enter'), { with: [], key: 'enter' });
  assert.deepEqual(readKeys('Return'), { with: [], key: 'enter' });
  assert.deepEqual(readKeys('Esc'), { with: [], key: 'escape' });
  assert.deepEqual(readKeys('PgDn'), { with: [], key: 'pagedown' });
  assert.deepEqual(readKeys('ArrowLeft'), { with: [], key: 'left' });
  assert.deepEqual(readKeys('space'), { with: [], key: 'space' });
});

test('Ctrl and ⌘ are the same: each system has its own for the same thing', () => {
  for (const said of ['ctrl+c', 'Control + C', 'cmd+c', 'Command+c']) assert.deepEqual(readKeys(said), { with: ['main'], key: 'c' }, said);
  assert.deepEqual(readKeys('shift+ctrl+z'), { with: ['main', 'shift'], key: 'z' });
  assert.deepEqual(readKeys('option+left'), { with: ['alt'], key: 'left' });
  assert.deepEqual(readKeys('shift+tab'), { with: ['shift'], key: 'tab' });
});

test('nothing that opens another program, changes window, closes one or belongs to the system', () => {
  for (const said of [
    'cmd+space',
    'ctrl+space',
    'cmd+tab',
    'alt+tab',
    'ctrl+tab',
    'super',
    'win+r',
    'super+l',
    'meta+space',
    'alt+f2',
    'alt+f4',
    'f1',
    'f11',
    'ctrl+alt+delete',
    'ctrl+alt+t',
    'ctrl+shift+escape',
    'cmd+q',
    'cmd+w',
    'cmd+h',
    'cmd+option+escape',
    'ctrl+alt+left',
    'alt',
    'ctrl',
    'shift+f10',
    'ctrl+escape',
    'printscreen',
    'cmd+shift+4',
    'ctrl+shift+backspace',
    'ctrl+enter',
    'ctrl+shift+u',
    'fn',
    'menu',
  ])
    assert.throws(() => readKeys(said), REFUSED, said);
});

/** Runs as on another system. */
function on(t, system) {
  const { platform } = process;
  Object.defineProperty(process, 'platform', { value: system });
  t.after(() => {
    Object.defineProperty(process, 'platform', { value: platform });
  });
}

test('what moves the files that were copied is pressed in Finder alone, on a Mac', (t) => {
  on(t, 'darwin');
  const moves = readKeys('cmd+option+v');
  assert.deepEqual([moves, isPaste(moves)], [{ with: ['main', 'alt'], key: 'v' }, true]);
  assert.deepEqual(
    ['com.apple.finder', 'com.apple.iWork.Numbers', 'finder', '', undefined].map((program) => mayPress(moves, program)),
    [true, false, false, false, false],
  );
  for (const said of ['cmd+option+c', 'cmd+option+shift+v', 'option+v']) assert.throws(() => readKeys(said), Error, said);
  assert.equal(mayPress(readKeys('cmd+v'), undefined), true, 'the others are for every program');
});

for (const system of ['win32', 'linux']) {
  test(`on ${system} it is not pressed at all, whatever a program is called`, (t) => {
    on(t, system);
    assert.throws(() => readKeys('ctrl+alt+v'), REFUSED);
    assert.equal(mayPress({ with: ['main', 'alt'], key: 'v' }, 'com.apple.finder'), false);
  });
}

test('a letter alone is text, and several keys one after the other are several calls', () => {
  for (const said of ['a', 'shift+a', '7']) assert.throws(() => readKeys(said), /"type"/, said);
  for (const said of ['', '+', 'ctrl+', 'ctrl+c ctrl+v', 'ctrl+ctrl+c', 'a+b']) assert.throws(() => readKeys(said), Error, said);
});

test('what copies and what pastes is known, and is not the same letter with nothing held', () => {
  const which = (keys) => [isCopy(keys), isPaste(keys)];
  assert.deepEqual(
    ['ctrl+c', 'cmd+x', 'ctrl+v', 'ctrl+a', 'enter'].map((said) => which(readKeys(said))),
    [
      [true, false],
      [true, false],
      [false, true],
      [false, false],
      [false, false],
    ],
  );
  assert.deepEqual(which({ with: [], key: 'v' }), [false, false]);
});

test('text is typed as it is, accents and all', () => {
  for (const text of ['Perché è così: àèìòù € «ciao»', '日本語 العربية', '👩‍💻 ok']) assert.equal(readText(text), text);
});

test('nothing that nobody sees is typed, but in an emoji that is made of several', () => {
  for (const code of [0x202e, 0x202a, 0x2066, 0x200f, 0x061c, 0x200b, 0x200c, 0x200d, 0x2060, 0xfeff, 0x00ad, 0x3164, 0xfe0f, 0xe0041, 0xe0100]) {
    assert.throws(() => readText(`pay${String.fromCodePoint(code)}ed`), /nobody sees/, code.toString(16));
  }
  for (const text of ['\u2764\ufe0f', '\ud83c\uddee\ud83c\uddf9 \ud83d\udc4d\ud83c\udffd']) assert.equal(readText(text), text);
});

test('no key hides in a text, and no text is endless', () => {
  for (const text of ['a\nb', 'a\tb', 'a\u001bb', 'a\u0008', '\u0085', 'half \ud83d']) assert.throws(() => readText(text), /"keys"/, JSON.stringify(text));
  assert.throws(() => readText(''), /no text/);
  assert.equal(readText('x'.repeat(MOST_LETTERS)).length, MOST_LETTERS);
  assert.throws(() => readText('x'.repeat(MOST_LETTERS + 1)), /at a time/);
});
