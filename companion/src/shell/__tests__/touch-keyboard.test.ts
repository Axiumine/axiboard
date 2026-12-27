// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it, jest } from '@jest/globals';

import { fitAboveKeyboard, roomAboveKeyboard } from '../touch-keyboard';

describe('the touch keyboard of a computer', () => {
  it('leaves the room above it; a zoom with the fingers is no keyboard', () => {
    expect(roomAboveKeyboard({ height: 449, scale: 1 }, 785)).toBe(449);
    expect(roomAboveKeyboard({ height: 785, scale: 1 }, 785)).toBeNull();
    expect(roomAboveKeyboard({ height: 784.5, scale: 1 }, 785)).toBeNull();
    expect(roomAboveKeyboard({ height: 392, scale: 2 }, 785)).toBeNull();
  });

  it('has the app above it while it is open, not slid up, and the whole window after', () => {
    const heard: Record<string, () => void> = {};
    const viewport = {
      height: 785,
      scale: 1,
      offsetTop: 0,
      addEventListener: (name: string, listener: () => void) => {
        heard[name] = listener;
      },
    };
    const style = { height: '', contain: '' };
    const scrollTo = jest.fn();
    const field = { scrollIntoView: jest.fn() };
    fitAboveKeyboard({ visualViewport: viewport, innerHeight: 785, document: { body: { style }, activeElement: field }, scrollTo } as unknown as Window);
    viewport.height = 449;
    heard.resize();
    expect(style).toEqual({ height: '449px', contain: 'layout' });
    expect(scrollTo).not.toHaveBeenCalled();
    // The field in use may be under the edge of what scrolls, which is lower now.
    expect(field.scrollIntoView.mock.calls).toEqual([[{ block: 'nearest' }]]);
    viewport.offsetTop = 72;
    heard.scroll();
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    field.scrollIntoView.mockClear();
    Object.assign(viewport, { height: 785, offsetTop: 0 });
    heard.resize();
    expect(style).toEqual({ height: '', contain: '' });
    expect(field.scrollIntoView).not.toHaveBeenCalled();
  });
});
