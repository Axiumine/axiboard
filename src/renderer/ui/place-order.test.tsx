// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, test } from 'vitest';
import { placeOrder } from './place-order';

test('placeOrder keeps the old order of the items that had a place', () => {
  expect(placeOrder(1, 4)).toBe(-3);
  expect(placeOrder(4, 1)).toBe(3);
  expect(placeOrder(2, 2)).toBe(0);
});

test('placeOrder puts the items that had none before the ones that had', () => {
  expect(placeOrder(undefined, 0)).toBe(-1);
  expect(placeOrder(0, undefined)).toBe(1);
});

test('placeOrder leaves two items without a place to the caller', () => {
  expect(placeOrder(undefined, undefined)).toBeNull();
});
