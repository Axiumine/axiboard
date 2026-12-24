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
  /** The name of its program, as the system has it. */
  app: string;
  title: string;
  /** In points of the screen. */
  area: Area;
  /** One of Axiboard's own. */
  isOurs: boolean;
}

/** An image in memory. */
export interface Picture {
  readonly size: Size;
  /** A PNG, or a JPEG where that would be too heavy, of a part of it at another size. */
  encode(part: Area, size: Size): Buffer;
}

/** What is on one display, without Axiboard's windows. */
export interface SeenDisplay { picture: Picture; area: Area }

export interface Eyes {
  /**
   * What the system lets the app see.
   *   'windows'     which windows there are, and each of them
   *   'user-picks'  only what the user chooses in a dialog of the system's, and not what it is (Wayland)
   *   'nothing'     nothing here
   */
  readonly sees: 'windows' | 'user-picks' | 'nothing';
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
