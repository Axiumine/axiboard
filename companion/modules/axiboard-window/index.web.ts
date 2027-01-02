// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { shell } from '../../src/shell/shell';

// On a computer, windows of Axiboard Remote (desktop/src/main.ts): each a page of its own.

export const windowsAvailable = !!shell;

/** What ON_COMPUTER says already (src/shell/words.web.ts). */
export const isOnDesktop = (): boolean => !!shell;

export function openNativeWindow(window: string, title: string): boolean {
  shell?.windows.open(window, title);
  return !!shell;
}

/** A page closes itself (src/windows/sidebar-window.web.ts). */
export function closeNativeWindow(_window: string): void {}

/** A page hears its own keys (src/palette/key.web.ts). */
export function watchPaletteKey(_onKey: () => void): () => void {
  return () => {};
}
