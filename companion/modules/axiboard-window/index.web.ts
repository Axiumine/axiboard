// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { shell } from '../../src/shell/shell';

// On a computer, windows of Axiboard Remote (desktop/src/main.ts): each a page of its own.

export const windowsAvailable = !!shell;

export function openNativeWindow(window: string, title: string): boolean {
  shell?.windows.open(window, title);
  return !!shell;
}
