// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { spacing } from '@/theme';

// Where a bottom sheet sits in its window (components/Sheet.tsx). A sheet is a window of its own, which the keyboard covers: the
// sheet lifts itself by the keyboard's height and shrinks to what is left above it, and its list scrolls.

/** The window a sheet is in, in dp: its height, and the insets of the status bar and of the gesture bar. */
export type SheetWindow = { height: number; top: number; bottom: number };

/**
 * The room a window of its own leaves under its content: what it leaves for the gesture bar, or the keyboard's height when that is
 * deeper (a keyboard's height already counts the gesture bar under it). A window of its own is not resized by the keyboard: on Android
 * the keyboard module keeps it from being (it sets "adjust nothing" on every Modal it finds), so the content lifts itself by this.
 */
export function roomUnder(own: number, keyboard: number): number {
  return Math.max(own, keyboard);
}

/** Under this much room above the keyboard (dp) a dialog packs itself: its title and buttons share a row with what they hold. */
export const TIGHT_ROOM = 260;

/**
 * What is left of a window above a keyboard `keyboard` dp high, under the status bar, and whether that is so little that a dialog
 * must pack itself (a phone held sideways: its keyboard takes two thirds of the height). Never tight while no keyboard is up.
 */
export function dialogRoom({ height, top }: { height: number; top: number }, keyboard: number): { room: number; tight: boolean } {
  const room = Math.max(0, height - keyboard - top);
  return { room, tight: keyboard > 0 && room < TIGHT_ROOM };
}

/** Under this much room above the keyboard (dp) a dialog that asks for a typed name shows the name and its buttons before the text. */
export const TYPED_ROOM = 600;

/**
 * Whether a dialog with a name to type puts the name and its buttons before the text they agree to: with a keyboard up and less room
 * above it than that text takes (a phone of 411 by 731 dp in portrait, or held sideways), the button would be scrolled out of sight
 * under the name being typed.
 */
export function typedFirst({ keyboard, room }: { keyboard: number; room: number }): boolean {
  return keyboard > 0 && room < TYPED_ROOM;
}

/** The room under the sheet's last line, and how tall it may be, with a keyboard `keyboard` dp high (0 when none is up). */
export function sheetBounds({ height, top, bottom }: SheetWindow, keyboard: number): { paddingBottom: number; maxHeight: number } {
  const lifted = roomUnder(bottom, keyboard);
  const room = Math.max(0, height - lifted - top - spacing.lg);
  // A height holds its padding: over a keyboard the padding's room is added, or the content would keep only what is left of it.
  const maxHeight = keyboard > bottom && room ? room + lifted : Math.min(height * 0.75, room);
  return { paddingBottom: lifted + spacing.sm, maxHeight };
}
