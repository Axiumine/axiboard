// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { bubblePlace } from '../bubble-place';

describe('the notification center\'s bubble on a computer', () => {
  const strip = { x: 0, y: 0, width: 344, height: 50 };

  it('hangs from the bell, as wide as the sidebar, no lower than its bottom', () => {
    expect(bubblePlace({ x: 260, y: 0, width: 40, height: 50 }, strip, 800)).toEqual({ left: 8, top: 60, width: 328, maxHeight: 732, tail: 272 });
  });

  it('keeps its tail off the round corners', () => {
    expect(bubblePlace({ x: 0, y: 0, width: 10, height: 50 }, strip, 800).tail).toBe(22);
    expect(bubblePlace({ x: 334, y: 0, width: 10, height: 50 }, strip, 800).tail).toBe(306);
  });

  it('is not as wide as a window without a sidebar, and stays under the bell in it', () => {
    const wide = { x: 0, y: 0, width: 700, height: 50 };
    expect(bubblePlace({ x: 300, y: 0, width: 40, height: 50 }, wide, 800)).toMatchObject({ left: 20, width: 600, tail: 300 });
    expect(bubblePlace({ x: 640, y: 0, width: 40, height: 50 }, wide, 800)).toMatchObject({ left: 92, width: 600, tail: 568 });
  });
});
