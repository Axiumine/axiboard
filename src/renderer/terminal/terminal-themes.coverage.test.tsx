// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The terminals' colours: the app's own look when the page has no theme, the app theme's palette when it has one, and the
// theme terminals are made with.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { TerminalTheme } from './terminal-themes';

/** The test's window, kept: some tests stub the global away. */
const win: object = window;

const PALETTE: TerminalTheme = { background: '#000', foreground: '#fff' };

beforeEach(() => {
  vi.resetModules();
});
afterEach(() => {
  Reflect.deleteProperty(win, 'AppTheme');
  vi.unstubAllGlobals();
});

const load = () => import('./terminal-themes');

describe('without an app theme', () => {
  test('the terminal wears the app\'s own look, with no minimum contrast', async () => {
    const themes = await load();
    expect(themes.appTheme()).toBeUndefined();
    expect(themes.appTerminalTheme()).toBeNull();
    expect(themes.getTerminalTheme()).toBe(themes.DEFAULT_TERMINAL_THEME);
    expect(themes.terminalContrast()).toBe(1);
  });

  test('without a window there is no app theme', async () => {
    const themes = await load();
    vi.stubGlobal('window', undefined);
    expect(themes.appTheme()).toBeUndefined();
  });
});

describe('with an app theme', () => {
  test('its palette is the terminal\'s, and the contrast is kept readable', async () => {
    const terminalPalette = vi.fn(() => PALETTE);
    Reflect.set(win, 'AppTheme', { terminalPalette, color: () => '' });
    const themes = await load();
    expect(themes.appTheme()).toBe(Reflect.get(win, 'AppTheme'));
    expect(themes.appTerminalTheme()).toBe(PALETTE);
    expect(themes.getTerminalTheme()).toBe(PALETTE);
    expect(themes.terminalContrast()).toBe(4.5);
  });

  test('an app look with no palette of its own gives the default theme', async () => {
    Reflect.set(win, 'AppTheme', { terminalPalette: () => null, color: () => '' });
    const themes = await load();
    expect(themes.getTerminalTheme()).toBe(themes.DEFAULT_TERMINAL_THEME);
    expect(themes.terminalContrast()).toBe(1);
  });
});

describe('the theme terminals are made with', () => {
  test('is read when first asked, kept, and replaced by an app theme change', async () => {
    const terminalPalette = vi.fn(() => PALETTE);
    Reflect.set(win, 'AppTheme', { terminalPalette, color: () => '' });
    const themes = await load();
    expect(themes.terminalTheme()).toBe(PALETTE);
    Reflect.set(win, 'AppTheme', { terminalPalette: () => ({ background: '#123' }), color: () => '' });
    expect(themes.terminalTheme()).toBe(PALETTE);
    const next: TerminalTheme = { background: '#abc' };
    expect(themes.setTerminalTheme(next)).toBe(next);
    expect(themes.terminalTheme()).toBe(next);
  });
});
