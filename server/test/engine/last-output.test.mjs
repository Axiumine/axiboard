// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session that died wrote last, kept by the engine's side and handed over as it ends.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLastOutput, MOST_CHARS } from '../../src/engine/last-output.ts';
import { exitLineOf } from '../../src/link/exit-line.ts';

function kept() {
  const ended = [];
  const hear = createLastOutput((sessionId, output) => ended.push([sessionId, output]));
  return { ended, hear };
}

test('the line under the output names the signal or the code, and one the user ended has none', () => {
  assert.equal(exitLineOf([1, undefined, false]), '\r\n\u001b[33m── session exited (code 1) ──\u001b[0m\r\n');
  assert.match(exitLineOf([0, 9]), /signal 9/);
  assert.match(exitLineOf([0, 'SIGKILL', false]), /signal SIGKILL/);
  assert.match(exitLineOf([2, 0]), /code 2/);
  assert.match(exitLineOf([null]), /code null/);
  assert.equal(exitLineOf([0, undefined, false]), null);
  assert.equal(exitLineOf([1, undefined, true]), null);
});

test('what a session that died wrote is handed over with why, once', () => {
  const { ended, hear } = kept();
  hear('terminal-data', ['a', 'one ']);
  hear('terminal-data', ['a', 'two']);
  hear('terminal-data', ['a', 7]);
  hear('projects-changed', [null]);
  hear('cli-busy-state', ['a', true]);
  hear('process-exited', ['a', 1, undefined, false]);
  assert.deepEqual(ended, [['a', `one two${exitLineOf([1])}`]]);
  hear('process-exited', ['a', 1]);
  assert.deepEqual(ended[1], ['a', null]);
});

test('one the user ended leaves nothing behind', () => {
  const { ended, hear } = kept();
  hear('terminal-data', ['a', 'bye']);
  hear('process-exited', ['a', 0, undefined, false]);
  hear('terminal-data', ['b', 'stopped']);
  hear('process-exited', ['b', 0, 15, true]);
  assert.deepEqual(ended, [
    ['a', null],
    ['b', null],
  ]);
});

test('the end of a long output is kept, a screen painted again takes its place, and a new id takes it along', () => {
  const { ended, hear } = kept();
  hear('terminal-data', ['long', 'x'.repeat(MOST_CHARS)]);
  hear('terminal-data', ['long', 'end']);
  hear('process-exited', ['long', 1]);
  assert.equal(ended[0][1], `end${exitLineOf([1])}`);
  hear('terminal-data', ['painted', 'old']);
  hear('terminal-data', ['painted', '\u001bc']);
  hear('terminal-data', ['painted', 'new']);
  hear('process-exited', ['painted', 1]);
  assert.equal(ended[1][1], `\u001bcnew${exitLineOf([1])}`);
  hear('terminal-data', ['passing', 'mine']);
  hear('session-detected', ['passing', 'real']);
  hear('session-forked', ['never', 'other']);
  hear('session-forked', ['real', 7]);
  hear('process-exited', ['real', 1]);
  assert.equal(ended[2][1], `mine${exitLineOf([1])}`);
});
