// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// theme-boot.js: loading it puts the theme runtime on window, as a page's blocking head script does.
import { afterEach, expect, test, vi } from 'vitest';
import { need } from '../../../testing/need-value';
import type { ThemeWindow } from './types';

const win = window as ThemeWindow;

afterEach(() => {
  win.AppTheme?.apply(null);
  delete win.AppThemeData;
  delete win.AppThemes;
  delete win.AccentColor;
  delete win.AppTheme;
  delete win.AppFont;
  win.localStorage.clear();
});

test('puts the data, the themes, the accent, the theme and the font on window', async () => {
  vi.resetModules();
  await import('./boot');
  expect(typeof need(win.AppThemeData, 'AppThemeData').toString).toBe('function');
  expect(win.AppThemes?.DEFAULT_THEME_ID).toBeTruthy();
  expect(win.AccentColor?.current()).toBe(win.AccentColor?.DEFAULT);
  expect(win.AppTheme?.current()).toBeNull();
  expect(win.AppFont?.current('uiFont')).toBe('default');
});
