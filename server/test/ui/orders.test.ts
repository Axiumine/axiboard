// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An order of a target is done once (orders.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { takeOrder } from '../../src/ui/orders';

test('the order of one target is taken once; a button pressed again gives another', () => {
  const focusOn = { new: '1' };
  assert.equal(takeOrder(focusOn, 'new'), true);
  assert.equal(takeOrder(focusOn, 'new'), false);
  assert.equal(takeOrder({ new: '1' }, 'new'), true);
  assert.equal(takeOrder(undefined, 'new'), false);
  assert.equal(takeOrder({ number: '1' }, 'new'), false);
});
