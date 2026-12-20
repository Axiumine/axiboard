// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { spacing } from '@/theme';

// Where a bottom sheet sits in its window (components/Sheet.tsx). A sheet is a window of its own, which the keyboard covers: the
// sheet lifts itself by the keyboard's height and shrinks to what is left above it, and its list scrolls.

/** The window a sheet is in, in dp: its height, and the insets of the status bar and of the gesture bar. */
export type SheetWindow = { height: number; top: number; bottom: number };

/** The room under the sheet's last line, and how tall it may be, with a keyboard `keyboard` dp high (0 when none is up). */
export function sheetBounds({ height, top, bottom }: SheetWindow, keyboard: number): { paddingBottom: number; maxHeight: number } {
  // The height of a keyboard counts the gesture bar under it: the deeper of the two is what the sheet clears.
  const lifted = Math.max(bottom, keyboard);
  const room = height - lifted - top - spacing.lg;
  return { paddingBottom: lifted + spacing.sm, maxHeight: Math.max(0, Math.min(height * 0.75, room)) };
}
