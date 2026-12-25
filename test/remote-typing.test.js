// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { phoneTyping } = require(srcPaths.file('remote-typing'));

// What a phone types in a session that may use the screen: Escape alone.

const ESC = '\x1b';
const ONLY_STOPPED = /it can only be stopped, with Escape/;
const A_MOMENT_AGO = /a moment ago/;

function setup() {
  const open = new Set(['s1', 's2']);
  const clock = { at: 0 };
  return { open, clock, type: phoneTyping(id => open.has(id), () => clock.at) };
}

test('Escape alone passes, as the Stop of every phone sends it', () => {
  assert.equal(setup().type('s1', ESC), null);
  assert.equal(phoneTyping(() => true)('s1', ESC), null, 'with the clock of the computer');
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
