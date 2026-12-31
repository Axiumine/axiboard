// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { appTheme, paint, regions } from '@/app-theme/active';
import { chromeOf, statusBarStyleOf } from '@/app-theme/chrome';
import { isLight, readableOn } from '@axiboard/shared/app-themes';

// Axiboard's desktop palette, so the phone reads as the same app, in the terms
// of the app theme (paint gives it back as written with the default one). A colour
// written elsewhere in src is themed too, as the app is built (babel/paint-colors.js).

const background = paint('#111118');
const running = paint('#3ecf5a');
const danger = paint('#f2808d');

export const colors = {
  background,
  surface: paint('#17171f'),
  raised: paint('#1e1e29'),
  border: paint('rgba(255,255,255,0.08)', 'borderColor'),
  text: paint('#ececf4'),
  textDim: paint('#babacd'),
  textFaint: paint('#9a9ab1'),
  accent: paint('#8088ff'),
  attention: paint('#f0a050'),
  running,
  unread: paint('#4fc3f7'),
  danger,
  /** Text and icons on a solid fill of `running` or `danger`; on a button, chrome.button.text. */
  onRunning: appTheme ? readableOn(running, background) : '#111118',
  onDanger: appTheme ? readableOn(danger, background) : '#111118',
};

/** The rows of projects and sessions, and the project's tabs, keep the colours they had. */
export const rowColors = {
  ...colors,
  surface: paint('#1a1a24'),
  raised: paint('#1e1e2e'),
  text: paint('#d0d0e0'),
  textDim: paint('#9090a8'),
  textFaint: paint('#666677'),
  attention: paint('#e0a050'),
  running: paint('#4caf8f'),
  danger: paint('#e06c75'),
};

/** The regions VS Code paints on their own: headers, tab bars, inputs, buttons, lists. */
export const chrome = chromeOf(regions, colors);

export const statusBarStyle = statusBarStyleOf(chrome.header.background);

/** What the system's own pieces (dialogs, the keyboard) are asked to look like. */
export const colorScheme: 'light' | 'dark' = isLight(appTheme) ? 'light' : 'dark';

/** Colours no theme changes: over a picture, in the image viewer, behind a web page, in the app's own terminal. */
export const fixed = {
  white: '#fff',
  page: '#ffffff',
  viewer: 'rgba(0,0,0,0.95)',
  viewerText: '#d0d0e0',
  viewerTextDim: '#9090a8',
  scrim: 'rgba(0,0,0,0.75)',
  scrimBorder: 'rgba(255,255,255,0.25)',
  // A photo being cropped and drawn on: what is around it, its buttons, and the inks, which are sent with it.
  photo: '#000000',
  photoButton: 'rgba(255,255,255,0.16)',
  inks: ['#ff3b30', '#ffcc00', '#34c759', '#0a84ff', '#ffffff', '#000000'],
  terminal: '#111118',
  // The terminal's find marks, as the desktop's (#RRGGBB: xterm takes no other form); TerminalView puts them in the theme's terms.
  terminalMatch: '#515c6a',
  terminalActiveMatch: '#eaa549',
};

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };
