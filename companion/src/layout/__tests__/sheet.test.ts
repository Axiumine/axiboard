// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { dialogRoom, roomUnder, sheetBounds, TIGHT_ROOM, TYPED_ROOM, typedFirst } from '../sheet';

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

describe('roomUnder', () => {
  it('is the gesture bar\'s room while no keyboard is up', () => {
    expect(roomUnder(24, 0)).toBe(24);
  });

  it('is the keyboard\'s height once that is deeper, since it already counts the gesture bar', () => {
    expect(roomUnder(24, 336)).toBe(336);
  });

  it('is nothing for a window that leaves no room and has no keyboard', () => {
    expect(roomUnder(0, 0)).toBe(0);
  });
});

describe('dialogRoom', () => {
  it('is what is left above the keyboard under the status bar, and not tight while no keyboard is up', () => {
    expect(dialogRoom({ height: 360, top: 12 }, 0)).toEqual({ room: 348, tight: false });
  });

  it('is not tight in a tall window, portrait on a phone', () => {
    expect(dialogRoom({ height: 914, top: 24 }, 336)).toEqual({ room: 554, tight: false });
  });

  it('is tight when a phone is held sideways and the keyboard takes two thirds of it', () => {
    expect(dialogRoom({ height: 360, top: 12 }, 239)).toEqual({ room: 109, tight: true });
  });

  it('turns tight below TIGHT_ROOM and not at it', () => {
    expect(dialogRoom({ height: 600, top: 0 }, 600 - TIGHT_ROOM).tight).toBe(false);
    expect(dialogRoom({ height: 600, top: 0 }, 600 - TIGHT_ROOM + 1).tight).toBe(true);
  });

  it('never has a negative room', () => {
    expect(dialogRoom({ height: 300, top: 24 }, 400).room).toBe(0);
  });
});

describe('typedFirst', () => {
  it('is false while no keyboard is up, whatever the room', () => {
    expect(typedFirst({ keyboard: 0, room: 100 })).toBe(false);
  });

  it('is true when the keyboard leaves less room than the dialog\'s text needs: a phone of 411 by 731 dp in portrait', () => {
    expect(typedFirst({ keyboard: 283, room: 424 })).toBe(true);
  });

  it('is false in a tall window, where the text, the name and the buttons all fit above the keyboard', () => {
    expect(typedFirst({ keyboard: 336, room: 700 })).toBe(false);
  });

  it('turns true below TYPED_ROOM and not at it', () => {
    expect(typedFirst({ keyboard: 1, room: TYPED_ROOM })).toBe(false);
    expect(typedFirst({ keyboard: 1, room: TYPED_ROOM - 1 })).toBe(true);
  });

  it('is true in a window the dialog packs itself for, held sideways', () => {
    expect(typedFirst({ keyboard: 239, room: 109 })).toBe(true);
  });
});
