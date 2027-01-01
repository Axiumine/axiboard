// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { FIT, fromMiddle, kept, scaled, tapped } from '../image-zoom';

const box = { width: 400, height: 800 };

describe('a picture that zooms', () => {
  it('stays in the middle where it is smaller than the box', () => {
    expect(kept({ scale: 1, x: 90, y: -90 }, box, 1)).toEqual(FIT);
    // Twice as wide as tall: 400 by 200, so at 2 it is wider than the box and still not as tall.
    expect(kept({ scale: 2, x: 999, y: 999 }, box, 2)).toEqual({ scale: 2, x: 200, y: 0 });
  });

  it('leaves no gap at an edge where it is larger', () => {
    // Half as wide as tall: it fills the box.
    expect(kept({ scale: 3, x: -999, y: 999 }, box, 0.5)).toEqual({ scale: 3, x: -400, y: 800 });
    expect(kept({ scale: 3, x: 10, y: -20 }, box, 0.5)).toEqual({ scale: 3, x: 10, y: -20 });
  });

  it('is taken to fill the box while its shape is not known', () => {
    expect(kept({ scale: 2, x: 999, y: 999 }, box, 0)).toEqual({ scale: 2, x: 200, y: 400 });
  });

  it('is fitted inside its margin, and once larger leaves no gap at the edge of the box', () => {
    // 300 by 300 at scale 1: at 2 it is wider than the box and not as tall.
    expect(kept({ scale: 2, x: 999, y: 999 }, box, 1, { x: 50, y: 100 })).toEqual({ scale: 2, x: 100, y: 0 });
  });

  it('keeps what is under the fingers under them, and moves with them', () => {
    const from = { x: 50, y: -30 };
    const to = { x: 60, y: -10 };
    const before = { scale: 2, x: 10, y: 20 };
    const after = scaled(before, 3, from, to);
    expect(after.scale).toBe(3);
    expect((to.x - after.x) / after.scale).toBeCloseTo((from.x - before.x) / before.scale);
    expect((to.y - after.y) / after.scale).toBeCloseTo((from.y - before.y) / before.scale);
  });

  it('goes no further than the whole picture one way, and six times the other', () => {
    const at = { x: 0, y: 0 };
    expect(scaled(FIT, 0.2, at, at).scale).toBe(1);
    expect(scaled(FIT, 40, at, at).scale).toBe(6);
  });

  it('goes in where tapped twice, and back', () => {
    const at = { x: 100, y: -40 };
    const near = tapped(FIT, at);
    expect(near).toEqual({ scale: 2.5, x: -150, y: 60 });
    expect(tapped(near, at)).toEqual(FIT);
  });

  it('measures a point from the middle of the box', () => {
    expect(fromMiddle({ x: 300, y: 100 }, box)).toEqual({ x: 100, y: -300 });
  });
});
