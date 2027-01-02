// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import type { SavedTheme } from '../saved';

const mockFile: { saved: SavedTheme } = { saved: { theme: 'axiboard' } };
const mockBackground = jest.fn(async (_color: string | null) => {});

jest.mock('expo-system-ui', () => ({ setBackgroundColorAsync: (color: string | null) => mockBackground(color) }));
jest.mock('../saved', () => ({
  readSaved: () => ({ ...mockFile.saved }),
  writeSaved: (saved: SavedTheme) => {
    mockFile.saved = saved;
    return true;
  },
}));

/** showSystemColors as a start of the app with `theme` on `os` has it. */
function show(theme: string, os: string) {
  mockFile.saved = { ...mockFile.saved, theme };
  jest.isolateModules(() => {
    // Loaded anew each time: the theme is read as the app starts.
    const { Platform } = jest.requireActual<typeof import('react-native')>('react-native');
    Object.defineProperty(Platform, 'OS', { configurable: true, value: os });
    jest.requireActual<typeof import('../system')>('../system').showSystemColors();
  });
}

describe('the window behind the screens', () => {
  beforeEach(() => {
    mockFile.saved = { theme: 'axiboard' };
    mockBackground.mockClear();
  });

  it('takes the app’s own background on Android, which shows it beside a side navigation bar', () => {
    show('axiboard', 'android');
    expect(mockBackground.mock.calls).toEqual([['#111118']]);
    expect(mockFile.saved.painted).toBe(true);
  });

  it('takes a theme’s on every system', () => {
    show('dracula', 'ios');
    expect(mockBackground).toHaveBeenCalledTimes(1);
    expect(mockBackground.mock.calls[0]![0]).not.toBe('#111118');
    expect(mockFile.saved.painted).toBe(true);
  });

  it('is left to iOS with the default theme, and given back after a theme', () => {
    show('axiboard', 'ios');
    expect(mockBackground).not.toHaveBeenCalled();
    mockFile.saved = { theme: 'axiboard', painted: true };
    show('axiboard', 'ios');
    expect(mockBackground.mock.calls).toEqual([[null]]);
    expect(mockFile.saved.painted).toBeUndefined();
  });
});
