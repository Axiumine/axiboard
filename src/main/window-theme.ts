// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the app theme (global setting `appTheme`, shared app-themes) means to
// the main process: the colour a window shows before its page is painted, and
// whether the operating system's own parts (title bar, menus, native dialogs,
// a web page's prefers-color-scheme) are drawn dark or light. The pages theme
// themselves (theme-boot.js, src/renderer/theme). With the app's own look nothing differs
// from a build without themes.
import type { BrowserWindow, NativeTheme } from 'electron';

/** The part of shared/src/app-themes.ts used here. */
interface AppTheme {
  id?: string;
}
interface AppThemesApi {
  getAppTheme(themeId: unknown): AppTheme | null | undefined;
  regionColors(theme: AppTheme): { background: string };
  isLight(theme: AppTheme): boolean;
}
const AppThemes = require('../../shared/src/app-themes') as AppThemesApi;

// Electron's own background of a window that is given none.
const ELECTRON_BACKGROUND = '#ffffff';

/** The background of a window with this theme; `fallback` with the app's own look. */
export function windowBackground(themeId: unknown, fallback?: string): string | undefined {
  const theme = AppThemes.getAppTheme(themeId);
  return theme ? AppThemes.regionColors(theme).background : fallback;
}

/** nativeTheme.themeSource for this theme: 'system', Electron's own, with the app's own look. */
export function themeSource(themeId: unknown): NativeTheme['themeSource'] {
  const theme = AppThemes.getAppTheme(themeId);
  if (!theme) return 'system';
  return AppThemes.isLight(theme) ? 'light' : 'dark';
}

interface WindowThemeDeps {
  /** The settings store: `getSetting('global')` holds `appTheme`. */
  getSetting: (key: string) => { appTheme?: unknown } | null | undefined;
  nativeTheme: Pick<NativeTheme, 'themeSource'>;
}

type ThemedWindow = Pick<BrowserWindow, 'on' | 'isDestroyed' | 'setBackgroundColor'>;

export function createWindowTheme({ getSetting, nativeTheme }: WindowThemeDeps) {
  const current = () => (getSetting('global') || {}).appTheme;
  const windows = new Map<ThemedWindow, string | undefined>(); // window → its background with the app's own look (undefined: Electron's)

  return {
    /** The options of a window about to be made; `fallback` is its background with the app's own look. */
    options(fallback?: string): { backgroundColor?: string } {
      const backgroundColor = windowBackground(current(), fallback);
      return backgroundColor ? { backgroundColor } : {};
    },
    /** Keep a window made with options(fallback) in the theme while it is open. */
    track(window: ThemedWindow, fallback?: string): void {
      windows.set(window, fallback);
      window.on('closed', () => windows.delete(window));
    },
    /** Bring the system's parts and every open window in line with the saved theme: at start and after a change. */
    apply(): void {
      const source = themeSource(current());
      if (nativeTheme.themeSource !== source) nativeTheme.themeSource = source;
      for (const [window, fallback] of windows) {
        if (!window.isDestroyed()) window.setBackgroundColor(windowBackground(current(), fallback) || ELECTRON_BACKGROUND);
      }
    },
  };
}
