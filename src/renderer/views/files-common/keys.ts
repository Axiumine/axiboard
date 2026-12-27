// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The platform and the shortcut hints the explorers' menus show (was in project-files-view.js).

export const isMacPlatform = (): boolean => window.api.platform === 'darwin';

/** A shortcut as the menus show it: the macOS glyphs, or Ctrl/Alt words elsewhere. */
export function filesKeyHint(mac: string, other: string): string {
  return isMacPlatform() ? mac : other;
}
