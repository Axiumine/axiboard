// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The colours of the terminal interface, by what they are for. They come from the app's themes (shared/src/app-themes):
// the default theme is the look of the app itself, and a theme the user chose paints the terminal as it paints the app.
import { createRecolor, getAppTheme, regionColors, terminalPalette, DEFAULT_THEME_ID } from '@axiboard/shared/app-themes';
import type { AppTheme, RegionColors } from '@axiboard/shared/app-themes';
import { over, parseColor, toHex } from '@axiboard/shared/app-themes-color';
import { createContext, useContext } from 'react';

/** The colours of the live terminal: its default ones and the 16 ANSI ones. */
export interface TerminalColors {
  readonly foreground: string;
  readonly background: string;
  readonly cursor: string;
  readonly palette: readonly string[];
}

/** Every colour as #rrggbb: a terminal has no transparency to blend them with. */
export interface Theme {
  readonly id: string;
  readonly dark: boolean;
  readonly background: string;
  /** The side bar, the tabs and the status line. */
  readonly surface: string;
  /** A dialog, above everything else. */
  readonly raised: string;
  readonly text: string;
  readonly muted: string;
  readonly accent: string;
  readonly border: string;
  readonly selected: string;
  readonly selectedText: string;
  readonly danger: string;
  readonly warning: string;
  readonly ok: string;
  readonly info: string;
  readonly addedBg: string;
  readonly removedBg: string;
  readonly terminal: TerminalColors;
  readonly syntax: Readonly<Record<string, string>>;
}

/** The status colours of the default look, as the phone app has them. */
const STATUS = { danger: '#e06c75', warning: '#e0a050', ok: '#4caf8f', info: '#4fc3f7' } as const;

const ANSI_NAMES = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white', 'brightBlack', 'brightRed', 'brightGreen', 'brightYellow', 'brightBlue', 'brightMagenta', 'brightCyan', 'brightWhite'] as const;

const DARK_ANSI = ['#1e1e2e', '#e06c75', '#4caf8f', '#e0a050', '#8088ff', '#c792ea', '#4fc3f7', '#d0d0e0', '#666677', '#ff8a93', '#6fd6b0', '#ffc070', '#a0a8ff', '#dfb0ff', '#80d8ff', '#f0f0ff'];

const DEFAULT_SYNTAX: Readonly<Record<string, string>> = {
  keyword: '#c792ea',
  string: '#4caf8f',
  comment: '#6a6a80',
  number: '#e0a050',
  function: '#82aaff',
  type: '#4fc3f7',
  constant: '#f78c6c',
  variable: '#d0d0e0',
};

const DEFAULT_THEME: Theme = {
  id: DEFAULT_THEME_ID,
  dark: true,
  background: '#111118',
  surface: '#18181f',
  raised: '#1e1e2e',
  text: '#d0d0e0',
  muted: '#9090a8',
  accent: '#8088ff',
  border: '#2c2c38',
  selected: '#2c2e52',
  selectedText: '#ffffff',
  ...STATUS,
  addedBg: '#16302a',
  removedBg: '#371f27',
  terminal: { foreground: '#d0d0e0', background: '#111118', cursor: '#8088ff', palette: DARK_ANSI },
  syntax: DEFAULT_SYNTAX,
};

/** The light theme the default one stands for on a terminal with a light background. */
const DEFAULT_LIGHT = 'light-modern';

/** A colour of a theme, its transparency blended over `background`; `fallback` for one that is not a colour. */
function solid(color: string, background: string, fallback: string): string {
  const front = parseColor(color);
  const back = parseColor(background);
  return front && back ? toHex(over(front, back)) : fallback;
}

/** A tint of `color` on `background`, for the lines of a diff. */
const tint = (color: string, background: string): string => solid(`${color}33`, background, background);

function syntaxOf(theme: AppTheme): Record<string, string> {
  const { keyword, string, comment, number, type, constant, variable } = theme.syntax;
  return { keyword, string, comment, number, type, constant, variable, function: theme.syntax.function };
}

function paletteOf(theme: AppTheme): TerminalColors {
  const colors = terminalPalette(theme);
  const background = solid(colors.background, '#000000', '#000000');
  return {
    foreground: solid(colors.foreground, background, '#cccccc'),
    background,
    cursor: solid(colors.cursor, background, '#cccccc'),
    palette: ANSI_NAMES.map((name) => solid(colors[name], background, '#888888')),
  };
}

/** The window's own colours, from the regions the theme paints. */
function surfacesOf(regions: RegionColors): Pick<Theme, 'background' | 'surface' | 'raised' | 'text' | 'muted' | 'accent' | 'border' | 'selected' | 'selectedText'> {
  const background = solid(regions.background, '#000000', '#000000');
  const text = solid(regions.foreground, background, '#cccccc');
  const on = (color: string, fallback: string): string => solid(color, background, fallback);
  const selected = on(regions.selection.background, background);
  return {
    background,
    surface: on(regions.sidebar.background, background),
    raised: on(regions.widget.background, background),
    text,
    muted: on(regions.mutedForeground, text),
    accent: on(regions.accent, text),
    border: on(regions.border, text),
    selected,
    selectedText: solid(regions.selection.foreground, selected, text),
  };
}

function themed(theme: AppTheme): Theme {
  const paint = createRecolor(theme);
  const surfaces = surfacesOf(regionColors(theme));
  const status = { danger: paint.color(STATUS.danger), warning: paint.color(STATUS.warning), ok: paint.color(STATUS.ok), info: paint.color(STATUS.info) };
  return {
    id: theme.id,
    dark: theme.type === 'dark' || theme.type === 'hcDark',
    ...surfaces,
    ...status,
    addedBg: tint(status.ok, surfaces.background),
    removedBg: tint(status.danger, surfaces.background),
    terminal: paletteOf(theme),
    syntax: syntaxOf(theme),
  };
}

const made = new Map<string, Theme>();

/**
 * The theme of the setting `appTheme`. The default one is dark, and light on a terminal with a light background;
 * an id that is not known is the default one.
 */
export function themeOf(id: unknown, background: 'dark' | 'light' = 'dark'): Theme {
  const chosen = getAppTheme(id) ?? (background === 'light' ? getAppTheme(DEFAULT_LIGHT) : null);
  if (!chosen) return DEFAULT_THEME;
  let theme = made.get(chosen.id);
  if (!theme) {
    theme = themed(chosen);
    made.set(chosen.id, theme);
  }
  return theme;
}

export const ThemeContext = createContext<Theme>(DEFAULT_THEME);

/** The colours in use. No view writes a colour of its own. */
export const useTheme = (): Theme => useContext(ThemeContext);
