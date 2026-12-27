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

import { CANCELLED, refuse } from '../session-control-messages';
import { common, holds, touches } from './areas';
import { ShotMap, windowUnder, type Area, type Point } from './coordinates';
import type { SeenWindow } from './eyes';
import type { Gate, Looker } from './gate';
import { readMarks, type Mark, type MarkArgs } from './marks';
import { notSeen, type WhyNotSeen } from './not-seen';
import { isSameWindow, type Shot, type Shots } from './shots';

/** How long a drawing stays. */
export const DRAWN_SECONDS = 30;
/** How often the window that has the keyboard is looked at, which costs nothing, and how many times before all of them are. */
const LOOK_AGAIN_MS = 200;
const LOOKS_BEFORE_ALL = 5;

export interface AnnotateArgs {
  shot: string;
  marks: readonly MarkArgs[];
}
/**
 * `bare`: places that have to be on the screen, with no other window in front of the one in the picture, now and while it is drawn.
 * `gone`: told once, when what was drawn is no longer there, whatever took it away.
 */
export interface ToDraw {
  shot: Shot;
  marks: readonly Mark[];
  bare: readonly Point[];
  gone?: () => void;
}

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
  /** Ends once it can be seen, and fails when it cannot: it did not load, or it was taken away meanwhile. */
  show(drawing: Drawing, gone?: () => void): Promise<void>;
  clear(): void;
  /** All that a drawing would cover, its words too, in points of the screen; none where no display has room for it. */
  extentsOf(drawing: Omit<Drawing, 'clearOf'>): Area[];
  /** Whether a place is on a display. */
  shows(at: Point): boolean;
  /** Whether it is one of those windows, by the system's number of it. */
  owns(id: string): boolean;
}

interface MarkingDeps {
  gate: Gate;
  shots: Shots;
  drawings: DrawingWindows;
  /** Something waits for the user's answer. */
  isAsking: () => boolean;
  /** Axiboard is at the mouse and the keyboard, for a step of a plan. */
  isActing: () => boolean;
  /** The window of Axiboard's that has the keyboard; null when another program has it. */
  inFront: () => Area | null;
}

const ASKING: WhyNotSeen = ['A question of Axiboard waits for the user, so nothing is drawn now.', 'A question of Axiboard waits for you, so nothing was drawn. Answer it first.'];
const ACTING: WhyNotSeen = ['Axiboard is using the mouse and the keyboard for the user, so nothing is drawn now. Draw once that step is over.', 'Axiboard is using the mouse and the keyboard, so nothing was drawn.'];
const NOT_THERE: WhyNotSeen = ['It could not be drawn, or something took it away at once. To try again, call annotate_screen again.', 'The mark could not be drawn, or something took it away at once. Try again.'];
const OVER_OURS: WhyNotSeen = ['A mark would be over a window of Axiboard, where nothing is ever drawn. Draw elsewhere, or have the user move that window.', 'A window of Axiboard is over that place, or over the foot of the window, and nothing is ever drawn on one. Move it aside first.'];
const NO_PLACE = 'The system does not say where this image is on the screen, so nothing can be drawn on it.';
const NO_ROOM: WhyNotSeen = ['Too little of it is on the screen to draw on. Have the user bring the window into view, then call look_at_screen again.', 'Too little of the window is on the screen to draw on. Bring it into view first.'];
const MOVED: WhyNotSeen = ['The window moved or was closed. To look again, call look_at_screen.', 'The window moved or was closed, so nothing was drawn.'];
const ENDED: WhyNotSeen = ['The yes of the user has ended, so nothing was drawn. To look again, call look_at_screen.', 'The look had ended, so nothing was drawn.'];
const COVERED: WhyNotSeen = ['Another window is over that place, so nothing was drawn.', 'Another window is over that place, so nothing was drawn. Bring the window to the front first.'];

/**
 * Whether something drawn there would be over a window of Axiboard's that the
 * user sees. Only the window the drawing is about hides one, where it is in
 * front of it: of any other window nobody knows what it lets through.
 */
function isOverOurs(drawn: readonly Area[], windows: readonly SeenWindow[], about: string | null): boolean {
  const front = windows.findIndex(({ id }) => id === about);
  const isHidden = (over: Area, place: number): boolean => windows.slice(front, front + 1).some(({ area }) => front < place && holds(area, over));
  return windows.some(({ isOurs, area }, place) => isOurs && drawn.some((part) => touches(part, area) && !isHidden(common(part, area) ?? area, place)));
}

/** The windows of Axiboard that are over the window a drawing is about; each of them, when it is about a whole display. */
function oursOver(windows: readonly SeenWindow[], about: string | null): Area[] {
  const front = windows.findIndex(({ id }) => id === about);
  return windows
    .slice(0, front < 0 ? windows.length : front)
    .filter(({ isOurs }) => isOurs)
    .map(({ area }) => area);
}

/** What is drawn, on which picture, and where that has to be in front. */
interface Place {
  shot: Shot;
  drawn: readonly Area[];
  bare: readonly Point[];
}

export class Marking {
  private readonly deps: MarkingDeps;
  private watch: NodeJS.Timeout | undefined;

  constructor(deps: MarkingDeps) {
    this.deps = deps;
  }

  async annotate(looker: Looker, { shot: id, marks }: AnnotateArgs, signal: AbortSignal): Promise<{ drawn: number; seconds?: number }> {
    const { gate, shots } = this.deps;
    await gate.check(looker, signal);
    const shot = shots.find(id, looker.id);
    if (!marks.length) {
      this.clear();
      return { drawn: 0 };
    }
    if (!looker.mayStill(shot.wanted)) notSeen(ENDED);
    const onScreen = readMarks(marks, new ShotMap(shot.image, shot.area ?? refuse(NO_PLACE)));
    await this.draw(looker, { shot, marks: onScreen, bare: [] }, signal);
    return { drawn: onScreen.length, seconds: DRAWN_SECONDS };
  }

  /** The same on a picture that is not kept here, with marks that are on the screen already. Answers how to take them away: once another drawing took their place, that does nothing. */
  async drawOn(looker: Looker, toDraw: ToDraw, signal: AbortSignal): Promise<() => void> {
    await this.deps.gate.check(looker, signal);
    if (!looker.mayStill(toDraw.shot.wanted)) notSeen(ENDED);
    const watch = await this.draw(looker, toDraw, signal);
    return () => {
      if (this.watch === watch) this.clear();
    };
  }

  clear(): void {
    clearInterval(this.watch);
    this.deps.drawings.clear();
  }

  /** Of these places, each of some points, the first where nothing is over this window; -1 when it is none of them. */
  async firstBare(window: SeenWindow, places: readonly (readonly Point[])[]): Promise<number> {
    const windows = await this.others();
    return places.findIndex((points) => points.every((at) => this.isBare(at, windows, window)));
  }

  /** Once it is known that whoever draws may. Answers what tells this drawing from another. */
  private async draw(looker: Looker, { shot, marks, bare, gone }: ToDraw, signal: AbortSignal): Promise<NodeJS.Timeout> {
    const { gate, drawings } = this.deps;
    const drawing = { by: looker.name, near: shot.window?.area ?? shot.area ?? refuse(NO_PLACE), marks };
    this.checkFree();
    const drawn = drawings.extentsOf(drawing);
    if (!drawn.length) notSeen(NO_ROOM);
    const place = { shot, drawn, bare };
    const over = await this.checkPlace(place);
    await gate.check(looker, signal);
    this.checkFree();
    const front = this.deps.inFront();
    const showing = drawings.show({ ...drawing, clearOf: front ? [...over, front] : over }, gone);
    const watch = this.lookAfter(place);
    try {
      await showing;
    } catch {
      if (this.watch === watch) this.clear();
      if (signal.aborted) refuse(CANCELLED);
      notSeen(NOT_THERE);
    }
    return watch;
  }

  /** Nothing is drawn over what the user is asked, nor over what Axiboard clicks. */
  private checkFree(): void {
    if (this.deps.isAsking() || this.deps.gate.isOpening) notSeen(ASKING);
    if (this.deps.isActing()) notSeen(ACTING);
  }

  /** Refuses what is over Axiboard; the windows of Axiboard that it has to stay clear of. */
  private async checkPlace({ shot: { window }, drawn, bare }: Place): Promise<Area[]> {
    const windows = await this.others();
    if (window && !windows.some((now) => isSameWindow(now, window))) notSeen(MOVED);
    if (this.isUnderFront(drawn) || isOverOurs(drawn, windows, window?.id ?? null)) notSeen(OVER_OURS);
    this.checkBare(bare, windows, window);
    return oursOver(windows, window?.id ?? null);
  }

  /** The windows on the screen that are no drawing. */
  private async others(): Promise<SeenWindow[]> {
    return (await this.deps.gate.windows()).filter(({ id }) => !this.deps.drawings.owns(id));
  }

  private checkBare(bare: readonly Point[], windows: readonly SeenWindow[], window: SeenWindow | null): void {
    if (bare.some((at) => !this.deps.drawings.shows(at))) notSeen(NO_ROOM);
    if (!bare.every((at) => this.isBare(at, windows, window))) notSeen(COVERED);
  }

  private isBare(at: Point, windows: readonly SeenWindow[], window: SeenWindow | null): boolean {
    return this.deps.drawings.shows(at) && windowUnder(windows, at)?.id === window?.id;
  }

  private isUnderFront(drawn: readonly Area[]): boolean {
    const front = this.deps.inFront();
    return front !== null && drawn.some((part) => touches(part, front));
  }

  /** Takes it away when what is under it is another thing, or cannot be known. */
  private lookAfter(place: Place): NodeJS.Timeout {
    clearInterval(this.watch);
    let looks = 0;
    const watch = setInterval(() => {
      looks += 1;
      if (looks * LOOK_AGAIN_MS >= DRAWN_SECONDS * 1000) clearInterval(watch);
      else if (this.deps.isAsking() || this.isUnderFront(place.drawn)) this.clear();
      else if (looks % LOOKS_BEFORE_ALL === 0)
        this.checkPlace(place).catch(() => {
          if (this.watch === watch) this.clear();
        });
    }, LOOK_AGAIN_MS);
    watch.unref();
    this.watch = watch;
    return watch;
  }
}
