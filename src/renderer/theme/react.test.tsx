// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The theme hooks over the real runtime of theme-boot.js (boot.ts's install
// functions on this window): a theme switch, an accent change, a change made
// in another window (a storage event), a font change; usePaint gives the
// theme's colour (createRecolor(theme).color) since the INLINE observer is gone (R23).
import { afterEach, beforeAll, expect, test } from 'vitest';
import * as React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import * as AppThemeData from '../../../shared/src/app-theme-data';
import * as AppThemes from '../../../shared/src/app-themes';
import palette from './palette.generated.json';
import { installAccent } from './accent';
import { generatedManifest, installAppTheme } from './app-theme';
import { installFont } from './font';
import { ThemeProvider, useAccent, useAppTheme, useFont, useFonts, usePaint, useTheme } from './react';
import type { ThemeWindow } from './types';
import { must } from '../../../testing/must';

const win = window as ThemeWindow;
const THEME = 'dark-modern';
let container: HTMLElement;
let root: Root;

beforeAll(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  win.localStorage.clear();
  win.AppThemeData = { ...AppThemeData };
  win.AppThemes = { ...AppThemes };
  installAccent(win);
  installAppTheme(win, generatedManifest(palette.variables));
  installFont(win);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  act(() => {
    must(win.AppTheme).apply(null);
    must(win.AccentColor).apply(must(win.AccentColor).DEFAULT);
    must(win.AppFont).apply('uiFont', 'default');
    must(win.AppFont).apply('codeFont', 'default');
  });
});

const seen: unknown[] = [];

function Probe(): React.ReactElement {
  const theme = useAppTheme();
  const accent = useAccent();
  const ui = useFont('uiFont');
  const fonts = useFonts();
  seen.push({ theme: theme?.id ?? null, accent, ui, fonts });
  return <span>{`${theme?.id ?? 'own'} ${accent} ${fonts.uiFont} ${fonts.codeFont}`}</span>;
}

function render(element: React.ReactElement): void {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(element));
}

/** Another window changed a setting: the runtime hears the storage event and repaints this one. */
function fromAnotherWindow(key: string, value: string | null): void {
  act(() => {
    if (value === null) win.localStorage.removeItem(key);
    else win.localStorage.setItem(key, value);
    win.dispatchEvent(new StorageEvent('storage', { key, newValue: value }));
  });
}

test("the app's own look at first: no theme, the default accent and fonts", () => {
  render(<Probe />);
  expect(container.textContent).toBe(`own ${must(win.AccentColor).DEFAULT} default default`);
});

test('a theme switch draws again with the theme, and its accent; back to the own look', () => {
  render(<Probe />);
  act(() => must(win.AppTheme).apply(THEME));
  const theme = must(win.AppTheme).current();
  expect(theme?.id).toBe(THEME);
  expect(container.textContent).toBe(`${THEME} ${AppThemes.accentOf(must(theme))} default default`);
  act(() => must(win.AppTheme).apply(null));
  expect(container.textContent).toBe(`own ${must(win.AccentColor).DEFAULT} default default`);
});

test('an accent change draws again with the new colour', () => {
  render(<Probe />);
  act(() => {
    must(win.AccentColor).apply('#ff8800');
  });
  expect(container.textContent).toBe('own #ff8800 default default');
});

test('a change made in another window (storage event) reaches the hooks: theme, accent, font', () => {
  render(<Probe />);
  fromAnotherWindow('axiboard.accentColor', '#22aa44');
  expect(container.textContent).toBe('own #22aa44 default default');
  fromAnotherWindow('axiboard.appTheme', THEME);
  expect(container.textContent?.startsWith(`${THEME} `)).toBe(true);
  fromAnotherWindow('axiboard.codeFont', 'firaCode');
  expect(container.textContent?.endsWith(' default firaCode')).toBe(true);
});

test('a font change draws again with the new choice, each setting on its own', () => {
  seen.length = 0;
  render(<Probe />);
  act(() => {
    must(win.AppFont).apply('uiFont', 'inter');
  });
  expect(container.textContent).toBe(`own ${must(win.AccentColor).DEFAULT} inter default`);
  act(() => {
    must(win.AppFont).apply('codeFont', 'jetbrainsMono');
  });
  expect(container.textContent).toBe(`own ${must(win.AccentColor).DEFAULT} inter jetbrainsMono`);
  expect(seen.at(-1)).toMatchObject({ ui: 'inter', fonts: { uiFont: 'inter', codeFont: 'jetbrainsMono' } });
});

test("usePaint is createRecolor(theme).color: unchanged with the app's own look, the theme's colour under a theme, drawn again at a change", () => {
  const out: string[] = [];
  function Painter(): React.ReactElement {
    const paint = usePaint();
    out.push(paint('#e94560'), paint('#1a1a2e', 'background-color'));
    return <span />;
  }
  render(<Painter />);
  act(() => must(win.AppTheme).apply(THEME));
  const recolor = AppThemes.createRecolor(AppThemes.getAppTheme(THEME));
  const painted = [recolor.color('#e94560'), recolor.color('#1a1a2e', 'background-color')];
  expect(painted).not.toEqual(['#e94560', '#1a1a2e']);
  expect(out).toEqual(['#e94560', '#1a1a2e', ...painted]);
});

test('ThemeProvider gives the tree one reading that follows the changes; useTheme reads it, or reads by itself without one', () => {
  const read: string[] = [];
  function Child(): React.ReactElement {
    const { theme, accent, fonts, paint } = useTheme();
    read.push(`${theme?.id ?? 'own'} ${accent} ${fonts.uiFont} ${paint('#123456')}`);
    return <span />;
  }
  render(
    <ThemeProvider>
      <Child />
    </ThemeProvider>,
  );
  act(() => must(win.AppTheme).apply(THEME));
  act(() => {
    must(win.AppFont).apply('uiFont', 'vscode');
  });
  expect(read.at(0)).toBe(`own ${must(win.AccentColor).DEFAULT} default #123456`);
  const painted = AppThemes.createRecolor(must(win.AppTheme).current()).color('#123456');
  expect(read.at(-1)).toBe(`${THEME} ${AppThemes.accentOf(must(must(win.AppTheme).current()))} vscode ${painted}`);
  act(() => root.unmount());
  container.remove();
  read.length = 0;
  render(<Child />);
  expect(read.at(-1)).toBe(`${THEME} ${AppThemes.accentOf(must(must(win.AppTheme).current()))} vscode ${painted}`);
});
