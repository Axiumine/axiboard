// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// accent — the accent colour of the whole app (Settings > Application >
// Accent color). The stylesheets draw every accent shade from --accent; this
// sets it on <html> before the window is first painted, in every window, from
// a copy kept in localStorage. The setting itself is `accentColor` in the
// global settings: AccentColor.sync() brings the copy in line with it at
// start, and a change made in one window reaches the others through the
// `storage` event. The choice is the app's own look's alone: with an app theme
// (app-theme.ts) the accent is the theme's, and the choice is kept for later.
import type { AccentColorApi, ThemeWindow } from './types';
import { present } from '../../common/present';

const KEY = 'axiboard.accentColor';
const DEFAULT = '#8088ff';
const PRESETS = [
  { color: DEFAULT, label: 'Indigo (default)' },
  { color: '#5b9dff', label: 'Blue' },
  { color: '#2fc4b2', label: 'Teal' },
  { color: '#5cc46a', label: 'Green' },
  { color: '#e8b23a', label: 'Amber' },
  { color: '#ff8a4c', label: 'Orange' },
  { color: '#f06464', label: 'Red' },
  { color: '#f06aa8', label: 'Pink' },
  { color: '#b07cff', label: 'Violet' },
];

/** A colour the setting accepts: #rrggbb. Anything else is the default. */
function normalize(color: unknown): string {
  return typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color.trim()) ? color.trim().toLowerCase() : DEFAULT;
}

function stored(win: ThemeWindow): string | null {
  try {
    return win.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function remember(win: ThemeWindow, c: string): void {
  try {
    if (c === DEFAULT) win.localStorage.removeItem(KEY);
    else win.localStorage.setItem(KEY, c);
  } catch {
    /* as before */
  }
}

/** Puts the choice on the page; an app theme gives its own colour instead. The colour drawn. */
function draw(win: ThemeWindow, c: string): string {
  const theme = win.AppTheme ? win.AppTheme.current() : null;
  const drawn = theme ? present(win.AppThemes, 'AppThemes').accentOf(theme) : c;
  const root = win.document.documentElement;
  if (!theme && c === DEFAULT) root.style.removeProperty('--accent');
  else root.style.setProperty('--accent', drawn);
  return drawn;
}

/** Tells what cannot follow --accent by itself. */
function announce(win: ThemeWindow, drawn: string): void {
  try {
    win.dispatchEvent(new win.CustomEvent('accent-color-changed', { detail: drawn }));
  } catch {
    /* as before */
  }
}

/** Set window.AccentColor and paint the stored choice. */
export function installAccent(win: ThemeWindow): AccentColorApi {
  let chosen = DEFAULT; // the choice
  let shown = DEFAULT; // the colour this window draws

  // What cannot follow --accent by itself (the Lens, a page of its own) listens to 'accent-color-changed'.
  function paint(color: unknown): string {
    const c = normalize(color);
    const drawn = draw(win, c);
    if (c !== chosen || drawn !== shown) {
      chosen = c;
      shown = drawn;
      announce(win, drawn);
    }
    return c;
  }

  paint(stored(win));
  win.addEventListener('storage', (e) => {
    if (e.key === KEY) paint(e.newValue);
  });

  const api: AccentColorApi = {
    DEFAULT,
    PRESETS,
    normalize,
    /** The colour this window shows. */
    current: () => shown,
    /** The choice, which the window shows without an app theme. */
    chosen: () => chosen,
    /** Paint the choice again: the app theme changed (app-theme.ts). */
    refresh: () => paint(chosen),
    /** Show a colour here and in every other window (the caller saves the setting). */
    apply(color) {
      const c = paint(color);
      remember(win, c);
      return c;
    },
    /** At start: the saved setting wins over the copy. */
    sync(globalSettings) {
      const c = normalize(globalSettings && globalSettings.accentColor);
      if (c !== normalize(stored(win))) this.apply(c);
      return c;
    },
  };
  win.AccentColor = api;
  return api;
}
