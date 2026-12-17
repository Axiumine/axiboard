// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/replace-gate.ts: the memory a replace and the thread that may end it share.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { createGate, beginWrite, endWrite, requestStop, changesOf } = require(srcPaths.file('replace-gate'));

test('a gate starts free, with nothing changed', () => {
  const gate = createGate();
  assert.deepEqual(changesOf(gate), { files: 0, matches: 0 });
  assert.equal(gate.buffer instanceof SharedArrayBuffer, true);
});

test('a write counts what it changed, and a write that changed nothing counts nothing', () => {
  const gate = createGate();
  assert.equal(beginWrite(gate), true);
  endWrite(gate, 3);
  assert.equal(beginWrite(gate), true);
  endWrite(gate, 0);
  assert.equal(beginWrite(gate), true);
  endWrite(gate, 2);
  assert.deepEqual(changesOf(gate), { files: 2, matches: 5 });
});

test('the thread that ends the worker waits for a write that is under way', () => {
  const gate = createGate();
  assert.equal(beginWrite(gate), true);
  assert.equal(requestStop(gate), false, 'a write is under way');
  assert.equal(requestStop(gate), false, 'and it still is');
  endWrite(gate, 1);
  assert.equal(requestStop(gate), true, 'no write is under way');
  assert.equal(requestStop(gate), true, 'asking again changes nothing');
});

test('after a stop was asked for, the worker takes no new write', () => {
  const gate = createGate();
  assert.equal(requestStop(gate), true);
  assert.equal(beginWrite(gate), false);
  assert.deepEqual(changesOf(gate), { files: 0, matches: 0 });
});
