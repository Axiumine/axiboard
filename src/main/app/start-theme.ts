// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app's theme as it starts, before a window takes its colours. Moved from
// main.js's start (app.whenReady) unchanged; main.js calls it at that line.

export interface StartThemeDeps {
  SettingsModel: { migrateTheme(stored: unknown): unknown };
  getSetting: (key: string) => unknown;
  setSetting: (key: string, value: unknown) => void;
  windowTheme: { apply(): void };
}

export function applyStartTheme({ SettingsModel, getSetting, setSetting, windowTheme }: StartThemeDeps): void {
  // A Terminal Theme chosen before the Theme setting covered the terminals becomes the Theme, once.
  const movedTheme = SettingsModel.migrateTheme(getSetting('global'));
  if (movedTheme) setSetting('global', movedTheme);
  windowTheme.apply();
}
