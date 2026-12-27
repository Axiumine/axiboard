// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of terminal/terminal-themes.ts: the functions, DEFAULT_TERMINAL_THEME and TERMINAL_THEME (the `let`
// the classic script declared, which app.js set again on a theme change: an accessor over the module's value), for the
// tests that drive a page by them (testing/page-names/README.md).
import { DEFAULT_TERMINAL_THEME, appTerminalTheme, getTerminalTheme, setTerminalTheme, terminalContrast, terminalTheme } from '../../../src/renderer/terminal/terminal-themes';
import type { TerminalTheme } from '../../../src/renderer/terminal/terminal-themes';
import { pageWindow, publishAccessor, publishValues } from '../publish';
import type { Target } from '../publish';

export function installTerminalThemes(target: Target = pageWindow()): void {
  publishValues(target, { DEFAULT_TERMINAL_THEME, appTerminalTheme, getTerminalTheme, terminalContrast });
  publishAccessor(target, 'TERMINAL_THEME', terminalTheme, (next: TerminalTheme) => {
    setTerminalTheme(next);
  });
}
