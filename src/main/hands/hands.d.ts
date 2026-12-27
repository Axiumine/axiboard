// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The hands, as the rest of the app sees them: the same on every system. Places
// are in the points of the screen, as Electron counts them. They tell and do;
// what they may touch is decided before (control.ts), and asked of the system
// again right before each thing they do (performer.ts, and the Mac's own program).

import type { Point } from '../screen/coordinates';
import type { HandAct } from './acts';
import type { Target } from './native';
import type { Done, On } from './performer';

/** What the user approved, for as long as it lasts, by the names the system gives the programs: no other one is touched. */
export interface Permit {
  apps: readonly string[];
  seconds: number;
}

/** What the system says of a place, as a screen reader would: its name, and what it is. `isFolder`: a file manager shows it, and it is surely a folder, which opens nothing but itself. */
export interface Thing {
  name: string;
  role: string;
  isPassword: boolean;
  isFolder?: true;
}

export interface Hands {
  /** From now on they may act, for this, and say when somebody is at the mouse or the keyboard. Once more for another permit. */
  begin(permit: Permit): Promise<void>;
  /** Nothing is down, nobody is watched, and nothing is done without another `begin`. */
  end(): void;
  under(at: Point): Promise<Target | null>;
  front(): Promise<Target | null>;
  raise(window: string): Promise<void>;
  act(act: HandAct, on: On): Promise<Done>;
  /** What is at a point or, with null, has the keyboard; null when the system does not say. Left out where none can. */
  whatIs?(at: Point | null): Promise<Thing | null>;
  /** A number that is another each time something was copied, whoever did it, and never what; null when the system does not tell. */
  clipboardCount(): Promise<number | null>;
  /** What they are doing ends, what is down is let go, and nothing is done without another `begin`. */
  stop(): void;
}
