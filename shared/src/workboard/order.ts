// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// order.ts — the order from the back to the front, as texts: between two of them there is always another, so that moving one
// element changes that element alone. They sort as plain texts do; two that are the same sort by the id.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const BASE = DIGITS.length;
const ORDER_TEXT = /^[0-9A-Za-z]*[1-9A-Za-z]$/;
/** Longer than any order that hands make; one that is longer is put in order again by the store. */
const LONGEST = 120;

const isOrder = (value: unknown): value is string => typeof value === 'string' && value.length <= LONGEST && ORDER_TEXT.test(value);
const digitAt = (text: string, index: number): number => Math.max(0, DIGITS.indexOf(text.charAt(index)));

/** In front of the last, or behind the first, orders count in a fixed width, this far apart: halving would grow without end. */
const WIDTH = 6;
const STEP = 64;
const MOST = BASE ** WIDTH;
const countOf = (order: string): number => Array.from({ length: WIDTH }, (_, index) => digitAt(order, index)).reduce((sum, digit) => sum * BASE + digit, 0);

function counted(count: number): string {
  // None ends in 0, as nothing would fit under it.
  let left = count % BASE === 0 ? count + 1 : count;
  let made = '';
  for (let index = 0; index < WIDTH; index++) {
    made = DIGITS.charAt(left % BASE) + made;
    left = Math.floor(left / BASE);
  }
  return made;
}

/** The digits are those of a fraction: the first place where there is room between the two gets one in the middle. */
function halfway(low: string, high: string): string {
  let made = '';
  let isFree = high === '';
  for (let index = 0; ; index++) {
    const from = digitAt(low, index);
    const to = isFree ? BASE : digitAt(high, index);
    if (to - from > 1) return made + DIGITS.charAt(Math.floor((from + to) / 2));
    made += DIGITS.charAt(from);
    // One apart: under this digit everything above `low` fits, whatever comes after in `high`.
    if (to > from) isFree = true;
  }
}

/** A text between `low` and `high`, each of which may be '' for none. */
function between(low: string, high: string): string {
  if (low !== '' && high === '' && countOf(low) + STEP < MOST - 1) return counted(countOf(low) + STEP);
  if (low === '' && high !== '' && countOf(high) > STEP + 1) return counted(countOf(high) - STEP - 1);
  return halfway(low, high);
}

/** `count` orders one after the other between `low` and `high`, as short as they can be. */
function manyBetween(low: string, high: string, count: number): string[] {
  if (count <= 0) return [];
  const middle = between(low, high);
  const before = Math.floor((count - 1) / 2);
  return [...manyBetween(low, middle, before), middle, ...manyBetween(middle, high, count - 1 - before)];
}

interface Ordered {
  id: string;
  z: string;
}
const compare = (a: string, b: string): number => {
  if (a === b) return 0;
  return a < b ? -1 : 1;
};
/** From the back to the front. */
const byOrder = (a: Ordered, b: Ordered): number => compare(a.z, b.z) || compare(a.id, b.id);

export type { Ordered };
export { between, byOrder, isOrder, manyBetween };
