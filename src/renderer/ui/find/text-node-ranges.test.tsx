// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// rangesOfMatches: a match of the joined text of some text nodes becomes a DOM
// range from its first node to the one that holds its end.
import { describe, expect, test } from 'vitest';
import { rangesOfMatches } from './text-node-ranges';
import type { TextNodeSpan } from './text-node-ranges';

/** Text nodes for `parts` (siblings under one element, as a range needs), with where each one starts in the joined text. */
function spans(...parts: string[]): TextNodeSpan[] {
  const root = document.createElement('div');
  let start = 0;
  return parts.map((part) => {
    const span = { node: root.appendChild(document.createTextNode(part)), start };
    start += part.length;
    return span;
  });
}

describe('rangesOfMatches', () => {
  test('a match inside one text node stays in it', () => {
    const nodes = spans('hello ', 'world');
    const match = rangesOfMatches(nodes, [{ from: 1, to: 4 }]).at(0);
    expect(match?.from).toBe(1);
    expect(match?.to).toBe(4);
    expect(match?.range.startContainer).toBe(nodes.at(0)?.node);
    expect(match?.range.endContainer).toBe(nodes.at(0)?.node);
    expect(match?.range.toString()).toBe('ell');
  });

  test('a match that crosses text nodes runs from the first to the last one', () => {
    const nodes = spans('ab', 'cd', 'ef');
    const match = rangesOfMatches(nodes, [{ from: 1, to: 5 }]).at(0);
    expect(match?.range.startContainer).toBe(nodes.at(0)?.node);
    expect(match?.range.startOffset).toBe(1);
    expect(match?.range.endContainer).toBe(nodes.at(2)?.node);
    expect(match?.range.endOffset).toBe(1);
  });

  test('matches in increasing order each find their own nodes, and none gives none', () => {
    const nodes = spans('ab', 'cd', 'ef');
    const found = rangesOfMatches(nodes, [
      { from: 0, to: 1 },
      { from: 2, to: 4 },
      { from: 5, to: 6 },
    ]);
    expect(found.map((m) => [m.from, m.to, m.range.startContainer === nodes.at(Math.floor(m.from / 2))?.node])).toEqual([
      [0, 1, true],
      [2, 4, true],
      [5, 6, true],
    ]);
    expect(found.at(1)?.range.endContainer).toBe(nodes.at(1)?.node);
    expect(found.at(1)?.range.endOffset).toBe(2);
    expect(rangesOfMatches(nodes, [])).toEqual([]);
    expect(rangesOfMatches([], [{ from: 0, to: 1 }]), 'no text node, no range').toEqual([]);
  });
});
