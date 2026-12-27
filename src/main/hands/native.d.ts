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
  /** On a Mac, the id of its program. */
  program?: string;
  /** On Windows, the class of the window. */
  kind?: string;
  /** A menu, a list that opens and the like: a window of its own, which is not among those that can be seen. */
  isMenu?: true;
  /** Of a menu, the window it belongs to, where the system says it. */
  of?: string;
  /** On Windows, one that was started as an administrator, or that nobody may ask about: what is sent to it is lost. */
  isAbove?: true;
  /** On Windows, of a window that shows files: whether it is their list, the field in it to rename one, or may be the address above it, which runs what is written there. */
  files?: 'list' | 'name' | 'address';
  /** On Linux, what the program says it is for, in the words of the menus of the desktop. */
  categories?: readonly string[];
}

export type Button = 'left' | 'right';

/** A key of the user's keyboard that means nothing there, and the letter it has for now. */
export interface Lent {
  code: number;
  letter: string;
}

/** What is down: a key by its name in keys.ts, or a modifier; or a button, with the window it went down in and whether the mouse moved since. */
export type Held = { key: string } | { button: Button; window: string | null; isDrag: boolean };

export interface NativeHands {
  /** The window that a click at this point goes to; null when the system tells of none. */
  under(at: Point): Target | null;
  /** The window that the keys go to, by what the system says has them; null when nobody can say. */
  front(): Target | null;
  /** Where the mouse is, which is not always where it was sent: it stops at the edge of a display. */
  pointer(): Point;
  raise(id: string): void;
  /** How much somebody else did with a mouse or a keyboard since the last call. */
  touches(): number;
  /** A number that is another each time somebody copied something, without a look at what; null when the system does not tell. */
  copies(): number | null;
  /** Whether something it did has not come through yet: a window manager may hold a click back for a moment. */
  isLate(): boolean;
  /** Whether something that these hands pressed did not go up yet. */
  isHolding(): boolean;
  /** Whether a key that changes the others, or a button, is down now, or Caps Lock is on. */
  held(): 'nothing' | 'something' | 'caps';
  moveTo(at: Point): void;
  /** At a place, in one go with the way there: whoever moves the mouse at that very moment does not take the click with them. */
  press(button: Button, down: boolean, at?: Point): void;
  /** One notch of the wheel, at a place as well. */
  turn(down: boolean, at?: Point): void;
  /** A key by its name in keys.ts, or a modifier. An error when the keyboard in use has none for it. */
  key(name: string, down: boolean): void;
  /** How many different letters can be ready at a time. */
  readonly lettersAtOnce: number;
  /** How long the programs need to hear of what `ready` changed. */
  readonly readyMs: number;
  /** Makes these letters ready to be typed, in the place of others; whether anything had to change for it. */
  ready(letters: ReadonlySet<string>): boolean;
  /** Types one that is ready. */
  letter(letter: string): void;
  /** Whether an input method would take what is typed, and make another text of it. Left out where what is typed goes past it. */
  isComposing?(): Promise<boolean>;
  /** Lets go of all that hands like these may have left down, also in a process that is gone, and takes back the keys that they lent to letters. Whether that is done: while the system lets nothing through it is not, and it has to be asked for again. */
  letGoOfAll(lent?: readonly Lent[], held?: readonly Held[]): boolean;
}
