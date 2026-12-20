// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { sheetBounds } from '../sheet';

const window = { height: 800, top: 24, bottom: 16 };

describe('sheetBounds', () => {
  it('leaves the gesture bar room under the sheet and takes three quarters of the window at most, while no keyboard is up', () => {
    expect(sheetBounds(window, 0)).toEqual({ paddingBottom: 24, maxHeight: 600 });
  });

  it('lifts the sheet above the keyboard, so the field in use is not under it', () => {
    expect(sheetBounds(window, 300)).toEqual({ paddingBottom: 308, maxHeight: 460 });
  });

  it('keeps the sheet inside the window under a tall keyboard, with its list scrolling in what is left', () => {
    expect(sheetBounds({ ...window, height: 400 }, 320)).toEqual({ paddingBottom: 328, maxHeight: 40 });
  });

  it('counts the gesture bar only where it is deeper than the keyboard (a keyboard height already holds it)', () => {
    expect(sheetBounds(window, 10).paddingBottom).toBe(24);
  });

  it('never has a negative height', () => {
    expect(sheetBounds({ height: 300, top: 24, bottom: 16 }, 400).maxHeight).toBe(0);
  });
});
