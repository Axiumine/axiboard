// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shape of a colour theme of app-theme-data.ts.
/** The colours every theme has; the others are read with a fallback. */
type ThemeColor =
  | 'activityBar.background'
  | 'activityBar.foreground'
  | 'button.background'
  | 'editor.background'
  | 'editor.foreground'
  | 'editor.selectionBackground'
  | 'editorGroupHeader.tabsBackground'
  | 'focusBorder'
  | 'input.background'
  | 'panel.background'
  | 'sideBar.background'
  | 'sideBar.foreground'
  | 'statusBar.background'
  | 'statusBar.foreground'
  | 'tab.activeBackground'
  | 'tab.inactiveBackground'
  | 'titleBar.activeBackground';

interface ThemeData {
  id: string;
  name: string;
  category: 'builtin' | 'community';
  type: 'dark' | 'light' | 'hcDark' | 'hcLight';
  /** The theme's VS Code colours, by their keys ('editor.background' …). */
  colors: Record<string, string> & Record<ThemeColor, string>;
  syntax: {
    comment: string;
    keyword: string;
    control: string;
    string: string;
    number: string;
    constant: string;
    function: string;
    variable: string;
    type: string;
    operator: string;
    tag: string;
    attribute: string;
    regex: string;
    invalid: string;
  };
  /** The 16 ANSI terminal colours: black … white, then the bright ones. */
  ansi: [string, string, string, string, string, string, string, string, string, string, string, string, string, string, string, string];
}

export type { ThemeColor, ThemeData };
