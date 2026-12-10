// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// theme-boot.js: the theme, the accent and the fonts of a page, set in its
// <head> before its first paint (a classic blocking script, built by
// scripts/build-renderer.mjs). It puts on window what the pages' scripts use:
// AppThemeData and AppThemes (shared), AccentColor, AppTheme and
// AppFont, in the order the five scripts it replaced ran.
import * as AppThemeData from '../../../shared/src/app-theme-data';
import * as AppThemes from '../../../shared/src/app-themes';
import type { Slot } from '../../../shared/src/app-themes';
import palette from './palette.generated.json';
import { installAccent } from './accent';
import { installAppTheme } from './app-theme';
import { installFont } from './font';
import type { ThemeWindow } from './types';

const win = window as ThemeWindow;
win.AppThemeData = { ...AppThemeData };
win.AppThemes = { ...AppThemes };
installAccent(win);
installAppTheme(win, palette.variables as Record<string, Slot>);
installFont(win);
