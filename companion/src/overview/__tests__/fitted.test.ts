// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { fittedFrames } from '../fitted';
import { GAP } from '../fit';

const frame = (id: string, left: number, top: number, width: number, height: number) => ({ id, h: 1, grows: false, left, top, width, height });

describe('a grid fitted to what its cards show', () => {
  it('brings up the cards under a shorter one, and leaves the other columns where they are', () => {
    const laid = [frame('a', 0, 0, 100, 200), frame('b', 112, 0, 100, 200), frame('c', 0, 212, 100, 80), frame('d', 0, 304, 212, 80)];
    const [a, b, c, d] = fittedFrames(
      laid,
      new Map([
        ['a', 50],
        ['b', 500],
      ]),
    );
    expect(a).toMatchObject({ top: 0, height: 50, most: 200 });
    // No card is higher than its place.
    expect(b).toMatchObject({ top: 0, height: 200 });
    expect(c).toMatchObject({ top: 50 + GAP, height: 80 });
    // A card across both comes under the lower of the two columns.
    expect(d).toMatchObject({ top: 200 + GAP });
  });

  it('leaves a card with no place of its own as it is', () => {
    const one = { id: 'a', h: 1, grows: true, left: 0, width: 100 };
    expect(fittedFrames([one], new Map([['a', 10]]))).toEqual([one]);
  });
});
