// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The theme for React views: the app theme, the accent and the fonts as
// theme-boot.js keeps them (window.AppTheme, AccentColor, AppFont, set by
// boot.ts before any island runs), read at call time, and drawn again when
// they change here or in another window (the runtime turns a `storage` event
// into the same events): 'app-theme-changed', 'accent-color-changed',
// 'app-font-changed'. Nothing here changes the runtime's behaviour. The
// colours views set on single elements are painted here (usePainter,
// theme/paint.ts), as the INLINE observer of the runtime did until R23.
import * as React from 'react';
import type { AppTheme } from '../../../shared/src/app-themes';
import type { AccentColorApi, AppFontApi, AppThemeApi, FontSetting } from './types';
import { PAINTED_ATTRIBUTES, headScriptValue, painterFor } from './paint';
import type { Paint, Painter } from './paint';

export type { Paint, Painter } from './paint';

const appTheme = () => headScriptValue<AppThemeApi>('AppTheme');
const accentColor = () => headScriptValue<AccentColorApi>('AccentColor');
const appFont = () => headScriptValue<AppFontApi>('AppFont');

function onWindowEvent(name: string): (listener: () => void) => () => void {
  return (listener) => {
    // The window subscribed to is the one left. A stand-in window without events, or one already
    // closed (a test's page drawn late), has no change to follow.
    const target = window;
    try {
      target.addEventListener(name, listener);
    } catch {
      return () => {};
    }
    return () => {
      try {
        target.removeEventListener(name, listener);
      } catch {
        /* closed */
      }
    };
  };
}

const subscribeTheme = onWindowEvent('app-theme-changed');
// The accent drawn also changes with the theme (a theme brings its own): the runtime announces both.
const subscribeAccent = onWindowEvent('accent-color-changed');
const subscribeFont = onWindowEvent('app-font-changed');

/** The app theme this window shows; null for the app's own look. */
export function useAppTheme(): AppTheme | null {
  // The same reading for markup rendered to a string (renderToStaticMarkup) as on the page.
  const read = () => appTheme()?.current() ?? null;
  return React.useSyncExternalStore(subscribeTheme, read, read);
}

/** The accent colour this window draws (the theme's, or the chosen one). */
export function useAccent(): string {
  const read = () => accentColor()?.current() ?? '';
  return React.useSyncExternalStore(subscribeAccent, read, read);
}

/** The font choice of a setting (uiFont, codeFont) this window shows. */
export function useFont(setting: FontSetting): string {
  const read = () => appFont()?.current(setting) ?? '';
  return React.useSyncExternalStore(subscribeFont, read, read);
}

export interface Fonts {
  uiFont: string;
  codeFont: string;
}

/** Both font choices. */
export function useFonts(): Fonts {
  const uiFont = useFont('uiFont');
  const codeFont = useFont('codeFont');
  return React.useMemo(() => ({ uiFont, codeFont }), [uiFont, codeFont]);
}

/**
 * A colour of the app for an inline style or an attribute, in the theme's
 * terms: createRecolor(theme).color, drawn again when the theme changes (the
 * INLINE observer that painted them after the fact is gone since R23).
 */
export function usePaint(): Paint {
  return usePainter().color;
}

const RawColorsContext = React.createContext(false);

/**
 * A tree drawn in the app's own colours under any theme: content built off the
 * page that AppTheme.paint(node) gives the theme's colours before it goes on it
 * (the project list's drawers, drawers-render.ts replaceDrawerContent).
 */
export function RawColors({ children }: { children?: React.ReactNode }): React.ReactElement {
  return <RawColorsContext.Provider value={true}>{children}</RawColorsContext.Provider>;
}

/** The theme's painter (theme/paint.ts): colours, whole inline styles and markup, as the observer painted them. */
export function usePainter(): Painter {
  const raw = React.useContext(RawColorsContext);
  const theme = useAppTheme();
  return painterFor(raw ? null : theme);
}

const isStyle = (value: unknown): value is React.CSSProperties => typeof value === 'object' && value !== null;

/**
 * An element of markup handed over as a string (htmlNodes, htmlElements) that
 * carries colours scripts set (INLINE_COLORED): drawn with its style, fill and
 * stroke in the theme's terms, and again at each theme change. No element of
 * its own: `tag` with `props`, as the markup had it.
 */
export function Painted({ tag, props, children }: { tag: string; props: Record<string, unknown>; children?: React.ReactNode[] }): React.ReactElement {
  const painter = usePainter();
  const painted: Record<string, unknown> = { ...props };
  if (isStyle(props.style)) painted.style = painter.style(props.style);
  for (const name of PAINTED_ATTRIBUTES) if (typeof props[name] === 'string') painted[name] = painter.color(props[name] as string, name);
  return React.createElement(tag, painted, ...(children || []));
}

export interface ThemeState {
  theme: AppTheme | null;
  accent: string;
  fonts: Fonts;
  paint: Paint;
}

const ThemeContext = React.createContext<ThemeState | null>(null);

/** One subscription for a tree: what useTheme() reads under it. */
export function ThemeProvider({ children }: { children?: React.ReactNode }): React.ReactElement {
  const theme = useAppTheme();
  const accent = useAccent();
  const fonts = useFonts();
  const paint = usePaint();
  const value = React.useMemo(() => ({ theme, accent, fonts, paint }), [theme, accent, fonts, paint]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/** The theme, accent, fonts and paint of the nearest ThemeProvider (or read here, without one). */
export function useTheme(): ThemeState {
  const provided = React.useContext(ThemeContext);
  const theme = useAppTheme();
  const accent = useAccent();
  const fonts = useFonts();
  const paint = usePaint();
  const own = React.useMemo(() => ({ theme, accent, fonts, paint }), [theme, accent, fonts, paint]);
  return provided || own;
}
