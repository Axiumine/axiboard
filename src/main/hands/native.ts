// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the hands use of a system, one small thing at a time. Each system has
// its own (x11-hands.ts, win32-hands.ts); what is done with them, and when it
// must not be, is the same for all (performer.ts). Places are in pixels.

import type { Point } from '../screen/coordinates';

/** A window as the system tells it at this moment, by the number it has among the windows that can be seen. */
export interface Target {
  id: string;
  /** Of a menu, that of the program it is of. */
  app: string;
  title: string;
  pid: number | null;
  /** On Windows, the class of the window. */
  kind?: string;
  /** A menu, a list that opens and the like: a window of its own, which is not among those that can be seen. */
  isMenu?: true;
  /** Of a menu, the window it belongs to, where the system says it. */
  of?: string;
  /** On Linux, what the program says it is for, in the words of the menus of the desktop. */
  categories?: readonly string[];
}

export type Button = 'left' | 'right';

export interface NativeHands {
  /** The window that a click at this point goes to; null when the system tells of none. */
  under(at: Point): Target | null;
  /** The window that the keys go to. */
  front(): Target | null;
  raise(id: string): void;
  /** How much somebody else did with a mouse or a keyboard since the last call. */
  touches(): number;
  /** Whether something it did has not come through yet: a window manager may hold a click back for a moment. */
  isLate(): boolean;
  /** Whether a key that changes the others, or a button, is down now, or Caps Lock is on. */
  held(): 'nothing' | 'something' | 'caps';
  moveTo(at: Point): void;
  press(button: Button, down: boolean): void;
  /** One notch of the wheel. */
  turn(down: boolean): void;
  /** A key by its name in keys.ts, or a modifier. */
  key(name: string, down: boolean): void;
  /** The keys it lends to letters, which whoever comes after it takes back; none where a letter needs no key. */
  readonly lends: readonly number[];
  /** How many different letters can be ready at a time. */
  readonly lettersAtOnce: number;
  /** How long the programs need to hear of what `ready` changed. */
  readonly readyMs: number;
  /** Makes these letters ready to be typed, in the place of others; whether anything had to change for it. */
  ready(letters: ReadonlySet<string>): boolean;
  /** Types one that is ready. */
  letter(letter: string): void;
  /** Lets go of all that hands like these may have left down, also in a process that is gone. */
  letGoOfAll(): void;
}
