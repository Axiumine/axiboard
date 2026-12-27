// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the sessions looked at, each with a reference to ask for a closer look
// or to draw on it. The pictures are in memory alone, a few at a time and for a
// few minutes: what is on a screen changes, and it is the user's.

import { randomBytes } from 'node:crypto';
import { refuse } from '../session-control-messages';
import type { Area, Size } from './coordinates';
import type { Picture, SeenWindow, Wanted } from './eyes';

export const SHOT_MS = 5 * 60 * 1000;
export const MOST_SHOTS = 3;

export interface NewShot {
  sessionId: string;
  picture: Picture;
  /** Where the whole picture is on the screen; null when the system does not tell, and nothing can be drawn on it. */
  place: Area | null;
  /** What the image is of, in pixels of the picture. */
  part: Area;
  /** The size of the image the agent has. */
  image: Size;
  /** Where that is on the screen; null without a place. */
  area: Area | null;
  /** The window it is of; null for a whole display. */
  window: SeenWindow | null;
  /** What the user said yes to, for it. */
  wanted: Wanted;
}

export interface Shot extends NewShot {
  readonly id: string;
  readonly takenAt: number;
}

const isSameArea = (a: Area, b: Area): boolean => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
/** Whether it is still there as it was: the same window of the same program, in the same place. */
export const isSameWindow = (now: SeenWindow, then: SeenWindow): boolean => now.id === then.id && now.app === then.app && now.program === then.program && isSameArea(now.area, then.area);

const GONE = 'This image is gone: one lasts a few minutes. To look again, call look_at_screen.';

export class Shots {
  private readonly deps: { now?: () => number };
  private kept: Shot[] = [];
  private timer: NodeJS.Timeout | undefined;

  constructor(deps: { now?: () => number } = {}) {
    this.deps = deps;
  }

  get count(): number {
    return this.kept.length;
  }

  /** One that is not kept here: whoever took it has it, and nobody else. */
  make(made: NewShot): Shot {
    return { ...made, id: `shot-${randomBytes(4).toString('hex')}`, takenAt: this.now() };
  }

  add(made: NewShot): Shot {
    const shot = this.make(made);
    this.keep([...this.kept, shot].slice(-MOST_SHOTS));
    return shot;
  }

  /** The one with this reference, if this session took it; otherwise the call ends. */
  find(id: string, sessionId: string): Shot {
    this.forgetOld();
    return this.kept.find((shot) => shot.id === id && shot.sessionId === sessionId) ?? refuse(GONE);
  }

  forgetThoseOf(sessionId: string): void {
    this.keep(this.kept.filter((shot) => shot.sessionId !== sessionId));
  }

  /** A session changed its id. */
  rekey(from: string, to: string): void {
    for (const shot of this.kept) if (shot.sessionId === from) shot.sessionId = to;
  }

  clear(): void {
    this.keep([]);
  }

  private forgetOld(): void {
    this.keep(this.kept.filter(({ takenAt }) => this.now() < takenAt + SHOT_MS));
  }

  /** The oldest is the first, and the next to be forgotten. */
  private keep(shots: Shot[]): void {
    this.kept = shots;
    clearTimeout(this.timer);
    const oldest = shots.at(0);
    if (!oldest) return;
    this.timer = setTimeout(
      () => {
        this.forgetOld();
      },
      oldest.takenAt + SHOT_MS - this.now(),
    );
    this.timer.unref();
  }

  private now(): number {
    return this.deps.now ? this.deps.now() : performance.now();
  }
}
