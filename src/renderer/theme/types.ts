// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The theme's globals, as the pages' scripts find them on window (theme-boot.js).
import type * as AppThemesModule from '../../../shared/src/app-themes';
import type * as AppThemeDataModule from '../../../shared/src/app-theme-data';
import type { AppTheme, EditorPalette, TerminalPalette } from '../../../shared/src/app-themes';

export type AppThemesApi = typeof AppThemesModule;

export interface AccentColorApi {
  DEFAULT: string;
  PRESETS: { color: string; label: string }[];
  normalize(color: unknown): string;
  current(): string;
  chosen(): string;
  refresh(): string;
  apply(color: unknown): string;
  sync(globalSettings: { accentColor?: unknown } | null | undefined): string;
}

export interface AppThemeApi {
  current(): AppTheme | null;
  apply(id: unknown): void;
  sync(globalSettings: { appTheme?: unknown } | null | undefined): void;
  color(value: string, property?: string): string;
  paint(node: Node): void;
  terminalPalette(): TerminalPalette | null;
  editorPalette(): EditorPalette | null;
  frame(frame: HTMLIFrameElement, name: string): void;
}

export type FontSetting = 'uiFont' | 'codeFont';

export interface AppFontApi {
  DEFAULT: string;
  SETTINGS: FontSetting[];
  choices(setting: FontSetting): string[];
  normalize(setting: FontSetting, id: unknown): string;
  current(setting: FontSetting): string;
  apply(setting: FontSetting, id: unknown): string;
  sync(globalSettings: Partial<Record<FontSetting, unknown>> | null | undefined): void;
}

/** The window as the theme's scripts see it. */
export type ThemeWindow = Window &
  typeof globalThis & {
    AccentColor?: AccentColorApi;
    AppTheme?: AppThemeApi;
    AppFont?: AppFontApi;
    AppThemes?: AppThemesApi;
    AppThemeData?: typeof AppThemeDataModule;
  };
