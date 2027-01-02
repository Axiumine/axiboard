// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The eyes: how the screen is seen, whatever the system. What may be looked at,
// by whom and after which yes is decided elsewhere (looks.ts): the eyes only
// see. Moving the mouse and typing are not here, and never go through this.

import type { Area, Point, Size } from './coordinates';

/** A window on the screen that the user can see, or could under another one. */
export interface SeenWindow {
  /** The system's own number of it, as text. */
  id: string;
  /** The name of its program, as the system has it: on a Mac, in the user's language. */
  app: string;
  /** The id of its program, on a Mac: the same in every language. */
  program?: string;
  /** The class of the window, on Windows. */
  kind?: string;
  /** What its program says it is for, on Linux: a terminal says it is one. */
  categories?: readonly string[];
  /** The user works in it, where the system says so: on a Mac it is the one in front. */
  isActive?: true;
  title: string;
  /** In points of the screen. */
  area: Area;
  /** One of Axiboard's own. */
  isOurs: boolean;
  /** It keeps passwords, as what sees says: on a Mac it knows the titles, and does not tell them. */
  isPrivate?: boolean;
}

/** An image in memory. */
export interface Picture {
  readonly size: Size;
  /** A PNG, or a JPEG where that would be too heavy, of a part of it at another size. */
  encode(part: Area, size: Size): Buffer;
  /** Just what is in a part of it, to be compared with another one: a whole window is encoded forty times as slowly. */
  pixels(part: Area): Buffer;
}

/** What is on one display, without Axiboard's windows. */
export interface SeenDisplay {
  picture: Picture;
  area: Area;
}

/** What the user is asked to let someone look at. 'picked': whatever they choose in the system's dialog. */
export type Wanted = { kind: 'app'; app: string } | { kind: 'screen' | 'picked' };

export interface Eyes {
  /**
   * What the system lets the app see.
   *   'windows'     which windows there are, and each of them
   *   'user-picks'  only what the user chooses in a dialog of the system's, and not what it is (Wayland)
   *   'nothing'     nothing here
   */
  readonly sees: 'windows' | 'user-picks' | 'nothing';
  /**
   * The code that the system's own question will show, when opening has one to ask: on a Mac, until the user unlocked the
   * program that sees, and unless a phone signed for this. Null where nothing more is asked. `isToAct`: for hands that use
   * what is seen, which take a yes more.
   */
  unlockCode(wanted: Wanted, isToAct: boolean): string | null;
  /**
   * The user said yes to this. On a Mac the program that sees is told, and has them unlock it the first time, with this
   * code: a NotUnlocked ends the call when they do not. Elsewhere the app itself sees, and there is nobody to tell.
   */
  open(wanted: Wanted, code: string | null, isToAct: boolean): Promise<void>;
  /** Every yes has ended. */
  close(): void;
  /** What the user unlocked is locked again: the next look has them unlock it anew. */
  lock(): void;
  /** From the front to the back; none where the system does not tell. */
  windows(): Promise<SeenWindow[]>;
  /** What is under a point of the screen; null for the desktop. */
  windowAt(point: Point): Promise<SeenWindow | null>;
  /** What a window shows, also where another covers it; null when it is gone. */
  lookAt(window: SeenWindow): Promise<Picture | null>;
  /** The display the user is at. */
  lookAtDisplay(): Promise<SeenDisplay | null>;
  /** What the user chooses in the system's dialog; null when they choose nothing. */
  lookAtPicked(): Promise<Picture | null>;
}
