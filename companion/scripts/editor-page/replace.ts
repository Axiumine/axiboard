// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One text put in place of another with the smallest change between the two: the cursor, the scroll and the history stay
// where they were in all that is the same.
import type { ChangeSpec, Text } from '@codemirror/state';

/** A pair of UTF-16 units is one character: a change never begins or ends between the two. */
const isHigh = (unit: number): boolean => unit >= 0xd800 && unit <= 0xdbff;
const isLow = (unit: number): boolean => unit >= 0xdc00 && unit <= 0xdfff;

/** The one change that makes `next` of `now`, or null when they are the same. */
export function changeTo(now: Text, next: Text): ChangeSpec | null {
  if (now.eq(next)) return null;
  const before = now.toString();
  const after = next.toString();
  const most = Math.min(before.length, after.length);
  let start = 0;
  while (start < most && before.charCodeAt(start) === after.charCodeAt(start)) start++;
  if (start > 0 && isHigh(before.charCodeAt(start - 1))) start--;
  let end = 0;
  while (end < most - start && before.charCodeAt(before.length - 1 - end) === after.charCodeAt(after.length - 1 - end)) end++;
  if (end > 0 && isLow(before.charCodeAt(before.length - end))) end--;
  return { from: start, to: before.length - end, insert: after.slice(start, after.length - end) };
}
