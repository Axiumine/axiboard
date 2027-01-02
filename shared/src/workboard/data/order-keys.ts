// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// order-keys.ts — the order of a new record after the last one. Records are added at the end by the thousand, so the key
// counts up in a fixed width instead of halving what is left (../order.ts), which would grow without end. Moving a record
// between two others still does that.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { between } from '../order';

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const WIDTH = 6;
/** Room left between two, for what is moved there. */
const STEP = 64;

const valueOf = (key: string): number => Array.from(key.padEnd(WIDTH, '0').slice(0, WIDTH)).reduce((sum, digit) => sum * DIGITS.length + DIGITS.indexOf(digit), 0);

function keyOf(value: number): string {
  let left = value;
  let made = '';
  for (let index = 0; index < WIDTH; index++) {
    made = DIGITS.charAt(left % DIGITS.length) + made;
    left = Math.floor(left / DIGITS.length);
  }
  return made;
}

function orderAfter(last: string): string {
  let value = valueOf(last) + STEP;
  // A key never ends in 0, as nothing would fit under it.
  if (value % DIGITS.length === 0) value += 1;
  return value < DIGITS.length ** WIDTH ? keyOf(value) : between(last, '');
}

export { orderAfter };
