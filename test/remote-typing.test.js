// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { phoneWords } = require(srcPaths.file('remote-typing'));

// What a phone brings to a session that may use the screen: Escape, and no word.

const ESC = '\x1b';
const ONLY_STOPPED = /it can only be stopped, with Escape/;
const A_MOMENT_AGO = /a moment ago/;

function setup() {
  const open = new Set(['s1', 's2']);
  const clock = { at: 0 };
  const holdBack = phoneWords(
    (id) => open.has(id),
    () => clock.at,
  );
  return { open, clock, holdBack, type: (id, data) => holdBack('terminal-input', [id, data]) };
}

test('Escape alone passes, as the Stop of every phone sends it', () => {
  assert.equal(setup().type('s1', ESC), null);
  assert.equal(phoneWords(() => true)('terminal-input', ['s1', ESC]), null, 'with the clock of the computer');
});

test('nothing else passes, whatever it begins or ends with', () => {
  const { type } = setup();
  const others = ['', 'a', '\r', '\n', '\x03', ESC + ESC, `${ESC}\r`, `${ESC}y`, `y${ESC}`, `${ESC}[A`, `${ESC}[13;2u`, `${ESC}OP`, `${ESC}[27u`, `${ESC}[200~yes${ESC}[201~`, '\u009b', 'Esc', 27, null, undefined, [ESC]];
  for (const data of others) assert.match(String(type('s1', data)), ONLY_STOPPED, JSON.stringify(data));
  assert.equal(type('s1', ESC), null, 'what did not pass holds no Stop');
});

test('what comes right after Escape does not pass: no key with Alt, and no two of them', () => {
  const { clock, type } = setup();
  assert.equal(type('s1', ESC), null);
  assert.match(type('s1', 'y'), ONLY_STOPPED);
  assert.match(type('s1', '\r'), ONLY_STOPPED);
  clock.at = 999;
  assert.match(type('s1', ESC), A_MOMENT_AGO);
  clock.at = 1000;
  assert.equal(type('s1', ESC), null, 'the one that did not pass is not counted');
  assert.match(type('s1', 'y'), ONLY_STOPPED);
});

test('a Stop of one session holds no Stop of another, and a session without the screen takes everything', () => {
  const { open, type } = setup();
  assert.equal(type('s1', ESC), null);
  assert.equal(type('s2', ESC), null);
  assert.match(type('s1', ESC), A_MOMENT_AGO);
  open.delete('s1');
  for (const data of [ESC, ESC + ESC, 'y\r']) assert.equal(type('s1', data), null);
});

test('of a permission only the no passes, as the Escape it is', () => {
  const { open, clock, holdBack, type } = setup();
  const answer = (yes) => holdBack('answer-permission', ['s1', 'c1', yes]);
  assert.match(answer(true), /nothing is sent to it from another device/);
  assert.equal(answer(false), null);
  assert.match(type('s1', ESC), A_MOMENT_AGO);
  clock.at = 1000;
  assert.equal(type('s1', ESC), null);
  assert.match(answer(false), A_MOMENT_AGO);
  open.delete('s1');
  assert.equal(answer(true), null);
});

test('a change edited on the phone does not reach it, and a yes or a no to the change as it is does', () => {
  const { open, holdBack } = setup();
  assert.match(holdBack('mcp-diff-accept-edited', ['s1', 'd1', 'what the phone wrote']), /Accept or reject it as it is/);
  assert.match(holdBack('mcp-diff-accept-edited', ['s1', 'd1', ESC]), /Accept or reject it as it is/);
  assert.equal(holdBack('mcp-diff-response', ['s1', 'd1', 'accept']), null);
  assert.equal(holdBack('mcp-diff-response', ['s1', 'd1', 'reject']), null);
  open.delete('s1');
  assert.equal(holdBack('mcp-diff-accept-edited', ['s1', 'd1', 'what the phone wrote']), null);
});

// test/fixtures/remote-to-session.json is written by hand: a new method goes in it where it belongs. `bringsText`: what is
// written on the phone reaches a session at work, so phoneWords holds it back; `bringsNone`: it is about a session, and brings
// it no words (a session it starts is a new one); `notToASession`: it is about anything else.
test('every method a phone may call is known to bring text to a session, or not to', () => {
  const methods = require('./fixtures/remote-capabilities.json');
  const known = require('./fixtures/remote-to-session.json');
  const takes = Object.keys(methods)
    .filter((method) => methods[method].params > 0)
    .sort();
  const named = [...known.bringsText, ...known.bringsNone, ...known.notToASession];
  assert.deepEqual(
    takes.filter((method) => !named.includes(method)),
    [],
    'say in remote-to-session.json whether it brings text to a session',
  );
  assert.deepEqual([...named].sort(), takes, 'each once, and none that is gone');
  const holdBack = phoneWords(() => true);
  assert.deepEqual(
    named.filter((method) => holdBack(method, ['s1', 'words', 'words']) !== null),
    known.bringsText,
  );
});
