// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Does one act with the hands of a system. Before each thing it does it asks the
// system again whose the window is, there and then: when it is another program's,
// or one that is never touched, it ends there, as it does at the first sign of
// somebody else at the mouse or the keyboard. However it ends, nothing it
// pressed stays down.

import os from 'node:os';
import type { Point } from '../screen/coordinates';
import type { HandAct } from './acts';
import type { Permit } from './hands';
import type { Button, NativeHands, Target } from './native';
import { whyNever, type Never } from './never';
import { tryAll } from './try-all';

/** The window an act is for, and its program by the name the system had for it when the image was taken. */
export type On = Pick<Target, 'id' | 'app'>;

/** 'user': somebody else is at the mouse or the keyboard. 'other': another window is there now, or a program that was not allowed. 'stopped': so it was told, or the time is over. 'composing': an input method would take the letters. 'silent': the app does not say what has the keys, which may be a field for a password (Mac). */
export type Why = 'user' | 'other' | 'never' | 'stopped' | 'caps' | 'composing' | 'silent' | 'failed';
/** `did`: how much of it was done before that, in letters, clicks, notches or keys, a drag being one; null when nobody can say. */
export type Done = { done: true } | { done: false; why: Why; did: number | null; app?: string; never?: Never };

interface PerformerDeps {
  native: NativeHands;
  pause: (ms: number) => Promise<void>;
  /** The processes of Axiboard, whose windows are never touched. */
  ours: readonly number[];
  /** Somebody else was at the mouse or the keyboard right after an act that is done. */
  touched: () => void;
}

/** What a program needs to see where the mouse is, how long a click lasts, and how long before the second. */
const SEEN_MS = 30;
const DOWN_MS = 20;
const AGAIN_MS = 60;
const DRAG_STEPS = 14;
const STEP_MS = 14;
const LETTER_MS = 4;
const LATE_MS = 5;
/** A window manager that is busy holds a click back, and the button looks down for as long: after many letters were lent keys, on a computer with much to do, up to five seconds. */
const HELD_MS = 8000;
const HELD_AGAIN_MS = 20;
/** A system may say a moment later that a thing is up; after this it is not. */
const UP_MS = 200;
/** Longer than this no act takes, whatever holds it up. */
export const MOST_MS = 30_000;

type Reason = Omit<Exclude<Done, { done: true }>, 'done' | 'did'>;

/** An act ends here. The hands of a system throw one too, for what only they can see. */
export class Cut extends Error {
  readonly reason: Reason;

  constructor(reason: Reason) {
    super(reason.why);
    this.reason = reason;
  }
}

/** Whether it is the window an act is for, or a menu of it: of one that does not say whose it is, the program counts. */
const isMeant = (target: Target, on: On): boolean => target.app === on.app && (target.id === on.id || (target.isMenu === true && (target.of === undefined || target.of === on.id)));

/** The places the mouse can be at are pixels, and it is sent to the nearest. */
const isAt = (pointer: Point, { x, y }: Point): boolean => pointer.x === Math.round(x) && pointer.y === Math.round(y);
const between = (from: Point, to: Point, part: number): Point => ({ x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part });

/** A text in parts, each with no more different letters than that. */
export function partsOf(letters: readonly string[], different: number): string[][] {
  const parts: string[][] = [];
  let now = new Set<string>();
  for (const letter of letters) {
    const last = parts.at(-1);
    if (last && (now.has(letter) || now.size < different)) last.push(letter);
    else {
      parts.push([letter]);
      now = new Set();
    }
    now.add(letter);
  }
  return parts;
}

export class Performer {
  private readonly deps: PerformerDeps;
  /** What to do to let go of what is down now, the last first. */
  private readonly down: ((at?: Point) => void)[] = [];
  private permit: Permit | null = null;
  /** By the clock of the computer's start, which goes on while it sleeps. */
  private permitEnds = 0;
  private ending: AbortSignal = AbortSignal.abort();
  private until = 0;
  /** How much of the act is done. */
  private did = 0;

  constructor(deps: PerformerDeps) {
    this.deps = deps;
  }

  /** From now on, this is what it may do; null for nothing. */
  allow(permit: Permit | null): void {
    this.permit = permit;
    this.permitEnds = os.uptime() + (permit?.seconds ?? 0);
  }

  /** One at a time. What it is doing ends before the next thing it would do once `ending` says so. */
  async perform(act: HandAct, on: On, ending: AbortSignal): Promise<Done> {
    this.ending = ending;
    this.until = performance.now() + MOST_MS;
    this.did = 0;
    const done = await this.tried(act, on);
    this.letGo();
    await this.settle();
    // What it dragged or typed is not where it should be while something is down.
    return done.done && this.deps.native.isHolding() ? { done: false, why: 'failed', did: this.did } : done;
  }

  private async tried(act: HandAct, on: On): Promise<Done> {
    try {
      await this.mayStart(act, on);
      await this.go(act, on);
      return { done: true };
    } catch (err) {
      return { done: false, did: this.did, ...(err instanceof Cut ? err.reason : { why: 'failed' }) };
    }
  }

  /** Until all it did has come through, or a stop: the next act would take its own click for somebody else's. */
  private async settle(): Promise<void> {
    let theirs = 0;
    for (let waited = 0; !this.ending.aborted && (this.deps.native.isLate() || (waited < UP_MS && this.isHolding())); waited += LATE_MS) {
      await this.deps.pause(LATE_MS);
      theirs += this.deps.native.touches();
    }
    if (theirs) this.deps.touched();
  }

  /** Whether something that these hands pressed is down, after one more try to let go of it. */
  private isHolding(): boolean {
    const { native } = this.deps;
    if (native.isHolding()) native.letGoOfAll();
    return native.isHolding();
  }

  /** What is down goes up, a button at a place. */
  private letGo(at?: Point): void {
    tryAll(
      this.down
        .splice(0)
        .reverse()
        .map((up) => () => {
          up(at);
        }),
    );
  }

  private go(act: HandAct, on: On): Promise<void> {
    switch (act.act) {
      case 'click':
        return this.click(act.at, act, on);
      case 'drag':
        return this.drag(act.from, act.to, on);
      case 'scroll':
        return this.scroll(act.at, act.by, on);
      case 'type':
        return this.type(Array.from(act.text), on);
      case 'keys':
        return this.keys([...act.keys.with, act.keys.key], on);
    }
  }

  private async click(at: Point, { button, times }: { button: Button; times: number }, on: On): Promise<void> {
    await this.moveTo(at, on);
    for (let time = 0; time < times; time += 1) {
      if (time) await this.pause(AGAIN_MS);
      this.aim(at, on);
      this.hold(button, at);
      try {
        await this.pause(DOWN_MS);
      } catch (err) {
        this.dropBack([at], on);
        throw err;
      }
      this.letGo(at);
    }
  }

  private async drag(from: Point, to: Point, on: On): Promise<void> {
    await this.moveTo(from, on);
    this.aim(from, on);
    this.hold('left', from);
    let last = from;
    try {
      for (let step = 1; step <= DRAG_STEPS; step += 1) {
        await this.pause(STEP_MS);
        this.aim(last, on);
        const at = between(from, to, step / DRAG_STEPS);
        this.check(this.deps.native.under(at), on);
        this.deps.native.moveTo(at);
        last = at;
      }
      await this.pause(SEEN_MS);
      this.aim(to, on);
      this.letGo(to);
    } catch (err) {
      this.dropBack([from, last], on);
      throw err;
    }
  }

  /**
   * Where the mouse is now nothing may be dropped, whoever took it there: it is let go of where it was taken, or else at the last place
   * that is still that window's. With none, what is dragged is given up first. The mouse then is again where they have it.
   */
  private dropBack(places: readonly Point[], on: On): void {
    const { native } = this.deps;
    const theirs = native.pointer();
    const back = places.find((place) => {
      const there = native.under(place);
      return there !== null && isMeant(there, on);
    });
    const [first, last = first] = places;
    if (!back && last !== first) this.giveUp(on);
    this.letGo(back);
    if (back && !isAt(theirs, back)) native.moveTo(theirs);
  }

  /** With Escape, as the user would, and only when that window would hear it: in a question of the system it would be an answer. */
  private giveUp(on: On): void {
    const { native } = this.deps;
    const front = native.front();
    if (!front || !isMeant(front, on)) return;
    tryAll(
      [true, false].map((down) => () => {
        native.key('escape', down);
      }),
    );
  }

  private async scroll(at: Point, by: number, on: On): Promise<void> {
    await this.moveTo(at, on);
    for (let notch = 0; notch < Math.abs(by); notch += 1) {
      this.aim(at, on);
      this.deps.native.turn(by > 0, at);
      this.did += 1;
      await this.pause(DOWN_MS);
    }
  }

  private async type(letters: readonly string[], on: On): Promise<void> {
    const { native } = this.deps;
    for (const [at, part] of partsOf(letters, native.lettersAtOnce).entries()) {
      // A program that is slow would read the letters before with the keys of these.
      if (at) await this.pause(native.readyMs);
      this.check(native.front(), on);
      if (native.ready(new Set(part))) await this.pause(native.readyMs);
      for (const letter of part) {
        this.check(native.front(), on);
        native.letter(letter);
        this.did += 1;
        await this.pause(LETTER_MS);
      }
    }
  }

  private async keys(names: readonly string[], on: On): Promise<void> {
    const { native } = this.deps;
    this.check(native.front(), on, names);
    for (const name of names) {
      this.down.push(() => {
        native.key(name, false);
      });
      native.key(name, true);
    }
    this.did += 1;
    await this.pause(DOWN_MS);
  }

  private async moveTo(at: Point, on: On): Promise<void> {
    this.check(this.deps.native.under(at), on);
    this.deps.native.moveTo(at);
    await this.pause(SEEN_MS);
  }

  /** What is pressed goes to where the mouse is, so it has to be there. */
  private aim(at: Point, on: On): void {
    this.check(this.deps.native.under(at), on);
    if (!isAt(this.deps.native.pointer(), at)) throw new Cut({ why: 'other' });
  }

  private hold(button: Button, at: Point): void {
    const { native } = this.deps;
    this.down.push((back) => {
      native.press(button, false, back);
    });
    native.press(button, true, at);
    this.did += 1;
  }

  /** What the user holds down would change what this does, and so would what an act before it left down. */
  private async mayStart({ act }: HandAct, { app }: On): Promise<void> {
    this.checkUser();
    if (!this.permit?.apps.includes(app)) throw new Cut({ why: 'other', app });
    const { native } = this.deps;
    const since = performance.now();
    while (this.isHolding() || native.held() === 'something') {
      if (performance.now() >= since + HELD_MS) throw new Cut({ why: native.isHolding() ? 'failed' : 'user' });
      await this.pause(HELD_AGAIN_MS);
    }
    if (act === 'type') await this.mayType(native);
  }

  /** Whether the letters would come out as they are. */
  private async mayType(native: NativeHands): Promise<void> {
    if (native.held() === 'caps') throw new Cut({ why: 'caps' });
    if (await native.isComposing?.()) throw new Cut({ why: 'composing' });
  }

  private async pause(ms: number): Promise<void> {
    await this.deps.pause(ms);
    this.checkUser();
  }

  private checkUser(): void {
    const now = performance.now();
    if (this.ending.aborted || !this.permit || os.uptime() > this.permitEnds) throw new Cut({ why: 'stopped' });
    if (this.deps.native.touches() > 0) throw new Cut({ why: 'user' });
    if (now > this.until) throw new Cut({ why: 'failed' });
  }

  /** `keys`: those about to be pressed there. */
  private check(target: Target | null, on: On, keys: readonly string[] = []): void {
    this.checkUser();
    if (!target) throw new Cut({ why: 'other' });
    const never = whyNever({ ...target, isOurs: target.pid !== null && this.deps.ours.includes(target.pid) }, keys);
    if (never) throw new Cut({ why: 'never', app: target.app, never });
    if (!isMeant(target, on)) throw new Cut({ why: 'other', app: target.app });
  }
}
