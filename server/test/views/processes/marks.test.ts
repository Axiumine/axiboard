// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NO_MARKS, marked, toggled } from '../../../src/views/processes/marks';

test('marks keys on and off without changing the sets before', () => {
  const on = marked(NO_MARKS, 'stopping', ['a', 'b'], true);
  const off = marked(on, 'stopping', ['a'], false);
  assert.deepEqual([...on.stopping], ['a', 'b']);
  assert.deepEqual([...off.stopping], ['b']);
  assert.equal(NO_MARKS.stopping.size, 0);
});

test('a key is opened, then closed', () => {
  const open = toggled(new Set(), 'a');
  assert.deepEqual([...open], ['a']);
  assert.deepEqual([...toggled(open, 'a')], []);
});
