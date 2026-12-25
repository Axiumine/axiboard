// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Drawing on what was seen: what annotate_screen does. Nothing is ever drawn
// over Axiboard, which may be asking the user something, in a question of its
// own or in a CLI's terminal: a session could hide what is asked, or point at
// the answer it wants. So a mark that touches a window of Axiboard is refused,
// nothing is drawn while a question waits, and what is drawn is looked after for
// as long as it is there.
//
// Those are sums, and a sum may be wrong. So the drawing is also told where
// Axiboard is, and nothing of it can be seen there (ShownDrawing.within).

import { refuse } from '../session-control-messages';
import { common, holds, touches } from './areas';
import { ShotMap, type Area } from './coordinates';
import type { SeenWindow } from './eyes';
import type { Gate, Looker } from './gate';
import { readMarks, type Mark, type MarkArgs } from './marks';
import { isSameWindow, type Shot, type Shots } from './shots';

/** How long a drawing stays. */
export const DRAWN_SECONDS = 30;
/** How often the window that has the keyboard is looked at, which costs nothing, and how many times before all of them are. */
const LOOK_AGAIN_MS = 200;
const LOOKS_BEFORE_ALL = 5;

export interface AnnotateArgs { shot: string; marks: readonly MarkArgs[] }

export interface Drawing {
  by: string | null;
  /** The part of the screen it is about: it says which displays. */
  near: Area;
  marks: readonly Mark[];
  /** The windows of Axiboard that are over that, where nothing of it may be seen. */
  clearOf: readonly Area[];
}

/** The windows drawings are on (drawings.ts). */
export interface DrawingWindows {
  show(drawing: Drawing): void;
  clear(): void;
  /** All that a drawing would cover, its words too, in points of the screen; none where no display has room for it. */
  extentsOf(drawing: Omit<Drawing, 'clearOf'>): Area[];
  /** Whether it is one of those windows, by the system's number of it. */
  owns(id: string): boolean;
}

interface MarkingDeps {
  gate: Gate;
  shots: Shots;
  drawings: DrawingWindows;
  /** Something waits for the user's answer. */
  isAsking: () => boolean;
  /** The window of Axiboard's that has the keyboard; null when another program has it. */
  inFront: () => Area | null;
}

const ASKING = 'A question of Axiboard waits for the user, so nothing is drawn now.';
const OVER_OURS = 'A mark would be over a window of Axiboard, where nothing is ever drawn. Draw elsewhere, or have the user move that window.';
const NO_PLACE = 'The system does not say where this image is on the screen, so nothing can be drawn on it.';
const NO_ROOM = 'Too little of it is on the screen to draw on. Have the user bring the window into view, then call look_at_screen again.';
const MOVED = 'The window moved or was closed. To look again, call look_at_screen.';
const ENDED = 'The yes of the user has ended, so nothing was drawn. To look again, call look_at_screen.';

/**
 * Whether something drawn there would be over a window of Axiboard's that the
 * user sees. Only the window the drawing is about hides one, where it is in
 * front of it: of any other window nobody knows what it lets through.
 */
function isOverOurs(drawn: readonly Area[], windows: readonly SeenWindow[], about: string | null): boolean {
  const front = windows.findIndex(({ id }) => id === about);
  const isHidden = (over: Area, place: number): boolean => windows.slice(front, front + 1).some(({ area }) => front < place && holds(area, over));
  return windows.some(({ isOurs, area }, place) => isOurs && drawn.some(part => touches(part, area) && !isHidden(common(part, area) ?? area, place)));
}

/** The windows of Axiboard that are over the window a drawing is about; each of them, when it is about a whole display. */
function oursOver(windows: readonly SeenWindow[], about: string | null): Area[] {
  const front = windows.findIndex(({ id }) => id === about);
  return windows.slice(0, front < 0 ? windows.length : front).filter(({ isOurs }) => isOurs).map(({ area }) => area);
}

export class Marking {
  private readonly deps: MarkingDeps;
  private watch: NodeJS.Timeout | undefined;

  constructor(deps: MarkingDeps) {
    this.deps = deps;
  }

  async annotate(looker: Looker, { shot: id, marks }: AnnotateArgs, signal: AbortSignal): Promise<{ drawn: number; seconds?: number }> {
    const { gate, shots, drawings } = this.deps;
    await gate.check(looker, signal);
    const shot = shots.find(id, looker.id);
    if (!marks.length) {
      this.clear();
      return { drawn: 0 };
    }
    if (!looker.mayStill(shot.wanted)) refuse(ENDED);
    const area = shot.area ?? refuse(NO_PLACE);
    const drawing = { by: looker.name, near: shot.window?.area ?? area, marks: readMarks(marks, new ShotMap(shot.image, area)) };
    this.checkQuestions();
    const drawn = drawings.extentsOf(drawing);
    if (!drawn.length) refuse(NO_ROOM);
    const over = await this.checkPlace(shot, drawn);
    await gate.check(looker, signal);
    this.checkQuestions();
    const front = this.deps.inFront();
    drawings.show({ ...drawing, clearOf: front ? [...over, front] : over });
    this.lookAfter(shot, drawn);
    return { drawn: drawing.marks.length, seconds: DRAWN_SECONDS };
  }

  clear(): void {
    clearInterval(this.watch);
    this.deps.drawings.clear();
  }

  private checkQuestions(): void {
    if (this.deps.isAsking() || this.deps.gate.isOpening) refuse(ASKING);
  }

  /** Refuses what is over Axiboard; the windows of Axiboard that it has to stay clear of. */
  private async checkPlace({ window }: Shot, drawn: readonly Area[]): Promise<Area[]> {
    const windows = (await this.deps.gate.windows()).filter(({ id }) => !this.deps.drawings.owns(id));
    if (window && !windows.some(now => isSameWindow(now, window))) refuse(MOVED);
    if (this.isUnderFront(drawn) || isOverOurs(drawn, windows, window?.id ?? null)) refuse(OVER_OURS);
    return oursOver(windows, window?.id ?? null);
  }

  private isUnderFront(drawn: readonly Area[]): boolean {
    const front = this.deps.inFront();
    return front !== null && drawn.some(part => touches(part, front));
  }

  /** Takes it away when what is under it is another thing, or cannot be known. */
  private lookAfter(shot: Shot, drawn: readonly Area[]): void {
    clearInterval(this.watch);
    let looks = 0;
    const watch = setInterval(() => {
      looks += 1;
      if (looks * LOOK_AGAIN_MS >= DRAWN_SECONDS * 1000) clearInterval(watch);
      else if (this.deps.isAsking() || this.isUnderFront(drawn)) this.clear();
      else if (looks % LOOKS_BEFORE_ALL === 0) this.checkPlace(shot, drawn).catch(() => { if (this.watch === watch) this.clear(); });
    }, LOOK_AGAIN_MS);
    watch.unref();
    this.watch = watch;
  }
}
