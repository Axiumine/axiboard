// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// --- Terminal colours ---
// The terminals take the colours of the app theme (the Theme setting); these are
// the app's own look's. The app theme is read through window.AppTheme (the head's
// theme scripts) at call time, never at load.
import type { ITheme } from '@xterm/xterm';
import { headScriptValue } from '../theme/paint';

export type TerminalTheme = ITheme;

interface AppThemeGlobal {
  terminalPalette(): TerminalTheme | null;
  color(value: string, property: string): string;
}

export const DEFAULT_TERMINAL_THEME: TerminalTheme = {
  background: '#1a1a2e',
  foreground: '#e0e0e0',
  cursor: '#e94560',
  selectionBackground: '#3a3a5e',
  black: '#1a1a2e',
  red: '#e94560',
  green: '#0dff00',
  yellow: '#f5a623',
  blue: '#7b68ee',
  magenta: '#c678dd',
  cyan: '#56b6c2',
  white: '#c5c8c6',
  brightBlack: '#555568',
  brightRed: '#ff6b81',
  brightGreen: '#69ff69',
  brightYellow: '#ffd93d',
  brightBlue: '#8fa8ff',
  brightMagenta: '#d19afc',
  brightCyan: '#7ee8e8',
  brightWhite: '#eaeaea',
};

/** window.AppTheme (the head's theme scripts), when the page has it. */
export function appTheme(): AppThemeGlobal | undefined {
  return typeof window !== 'undefined' ? headScriptValue<AppThemeGlobal>('AppTheme') : undefined;
}

/** The app theme's terminal colours; null with the app's own look. */
export function appTerminalTheme(): TerminalTheme | null {
  const theme = appTheme();
  return theme ? theme.terminalPalette() : null;
}
export function getTerminalTheme(): TerminalTheme {
  return appTerminalTheme() || DEFAULT_TERMINAL_THEME;
}
/** xterm's minimumContrastRatio: programs colour their text for a dark terminal, so in an app theme's it is kept readable (1: as sent). */
export function terminalContrast(): number {
  return appTerminalTheme() ? 4.5 : 1;
}

// TERMINAL_THEME: the colours terminals are made with, set again on an app
// theme change (app/shell/core.ts). Its first value is the theme of the moment
// it is first read.
let currentTerminalTheme: TerminalTheme | null = null;

/** The theme the page's terminals are made with (TERMINAL_THEME). */
export function terminalTheme(): TerminalTheme {
  if (!currentTerminalTheme) currentTerminalTheme = getTerminalTheme();
  return currentTerminalTheme;
}

/** Sets TERMINAL_THEME (an app theme change); returns it. */
export function setTerminalTheme(theme: TerminalTheme): TerminalTheme {
  currentTerminalTheme = theme;
  return theme;
}
