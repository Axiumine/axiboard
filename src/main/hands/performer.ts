// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Does one act with the hands of a system. Before each thing it does it asks the
// system again whose the window is, there and then: when it is another program's,
// or one that is never touched, it ends there, as it does at the first sign of
// somebody else at the mouse or the keyboard. However it ends, nothing it
// pressed stays down.

import type { Point } from '../screen/coordinates';
import type { HandAct } from './acts';
import type { Permit } from './hands';
import type { Button, NativeHands, Target } from './native';
import { whyNever, type Never } from './never';

/** The program an act is for, by the name the system had for it when the image was taken. */
export type On = Pick<Target, 'app'>;

/** 'user': somebody else is at the mouse or the keyboard. 'other': another program is there now, or one that was not allowed. 'stopped': so it was told, or the time is over. */
export type Why = 'user' | 'other' | 'never' | 'stopped' | 'caps' | 'failed';
export type Done = { done: true } | { done: false; why: Why; app?: string; never?: Never };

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
/** Longer than this no act takes, whatever holds it up. */
export const MOST_MS = 30_000;

class Cut extends Error {
  readonly done: Exclude<Done, { done: true }>;

  constructor(done: Omit<Exclude<Done, { done: true }>, 'done'>) {
    super(done.why);
    this.done = { done: false, ...done };
  }
}

const between = (from: Point, to: Point, part: number): Point => ({ x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part });

/** A text in parts, each with no more different letters than that. */
export function partsOf(letters: readonly string[], different: number): string[][] {
  const parts: string[][] = [];
  let now = new Set<string>();
  for (const letter of letters) {
    const last = parts.at(-1);
    if (last && (now.has(letter) || now.size < different)) last.push(letter);
    else { parts.push([letter]); now = new Set(); }
    now.add(letter);
  }
  return parts;
}

export class Performer {
  private readonly deps: PerformerDeps;
  /** What to do to let go of what is down now, the last first. */
  private readonly down: (() => void)[] = [];
  private permit: Permit | null = null;
  private permitEnds = 0;
  private ending: AbortSignal = AbortSignal.abort();
  private until = 0;

  constructor(deps: PerformerDeps) {
    this.deps = deps;
  }

  /** From now on, this is what it may do; null for nothing. */
  allow(permit: Permit | null): void {
    this.permit = permit;
    this.permitEnds = performance.now() + (permit?.seconds ?? 0) * 1000;
  }

  /** One at a time. What it is doing ends before the next thing it would do once `ending` says so. */
  async perform(act: HandAct, on: On, ending: AbortSignal): Promise<Done> {
    this.ending = ending;
    this.until = performance.now() + MOST_MS;
    const done = await this.tried(act, on);
    this.letGo();
    await this.settle();
    return done;
  }

  private async tried(act: HandAct, on: On): Promise<Done> {
    try {
      await this.mayStart(act, on);
      await this.go(act, on);
      return { done: true };
    } catch (err) {
      if (err instanceof Cut) return err.done;
      return { done: false, why: 'failed' };
    }
  }

  /** Until all it did has come through, or a stop: the next act would take its own click for somebody else's. */
  private async settle(): Promise<void> {
    let theirs = 0;
    while (!this.ending.aborted && this.deps.native.isLate()) {
      await this.deps.pause(LATE_MS);
      theirs += this.deps.native.touches();
    }
    if (theirs) this.deps.touched();
  }

  private letGo(): void {
    for (const release of this.down.splice(0).reverse()) release();
  }

  private go(act: HandAct, on: On): Promise<void> {
    switch (act.act) {
      case 'click': return this.click(act.at, act, on);
      case 'drag': return this.drag(act.from, act.to, on);
      case 'scroll': return this.scroll(act.at, act.by, on);
      case 'type': return this.type(Array.from(act.text), on);
      case 'keys': return this.keys([...act.keys.with, act.keys.key], on);
    }
  }

  private async click(at: Point, { button, times }: { button: Button; times: number }, on: On): Promise<void> {
    await this.moveTo(at, on);
    for (let time = 0; time < times; time += 1) {
      if (time) await this.pause(AGAIN_MS);
      this.check(this.deps.native.under(at), on);
      this.hold(button);
      await this.pause(DOWN_MS);
      this.letGo();
    }
  }

  private async drag(from: Point, to: Point, on: On): Promise<void> {
    await this.moveTo(from, on);
    this.hold('left');
    try {
      for (let step = 1; step <= DRAG_STEPS; step += 1) {
        await this.pause(STEP_MS);
        const at = between(from, to, step / DRAG_STEPS);
        this.check(this.deps.native.under(at), on);
        this.deps.native.moveTo(at);
      }
      await this.pause(SEEN_MS);
      this.check(this.deps.native.under(to), on);
    } catch (err) {
      // Where it is now nothing may be dropped: it goes back to where it was, unless the mouse is somebody else's now.
      if (err instanceof Cut && err.done.why !== 'user') this.deps.native.moveTo(from);
      throw err;
    }
  }

  private async scroll(at: Point, by: number, on: On): Promise<void> {
    await this.moveTo(at, on);
    for (let notch = 0; notch < Math.abs(by); notch += 1) {
      this.check(this.deps.native.under(at), on);
      this.deps.native.turn(by > 0);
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
        await this.pause(LETTER_MS);
      }
    }
  }

  private async keys(names: readonly string[], on: On): Promise<void> {
    const { native } = this.deps;
    this.check(native.front(), on);
    for (const name of names) {
      this.down.push(() => { native.key(name, false); });
      native.key(name, true);
    }
    await this.pause(DOWN_MS);
  }

  private async moveTo(at: Point, on: On): Promise<void> {
    this.check(this.deps.native.under(at), on);
    this.deps.native.moveTo(at);
    await this.pause(SEEN_MS);
    this.check(this.deps.native.under(at), on);
  }

  private hold(button: Button): void {
    const { native } = this.deps;
    this.down.push(() => { native.press(button, false); });
    native.press(button, true);
  }

  /** What the user holds down would change what this does. */
  private async mayStart({ act }: HandAct, { app }: On): Promise<void> {
    this.checkUser();
    if (!this.permit?.apps.includes(app)) throw new Cut({ why: 'other', app });
    const { native } = this.deps;
    const since = performance.now();
    while (native.held() === 'something') {
      if (performance.now() >= since + HELD_MS) throw new Cut({ why: 'user' });
      await this.pause(HELD_AGAIN_MS);
    }
    if (act === 'type' && native.held() === 'caps') throw new Cut({ why: 'caps' });
  }

  private async pause(ms: number): Promise<void> {
    await this.deps.pause(ms);
    this.checkUser();
  }

  private checkUser(): void {
    const now = performance.now();
    if (this.ending.aborted || now > this.permitEnds || !this.permit) throw new Cut({ why: 'stopped' });
    if (this.deps.native.touches() > 0) throw new Cut({ why: 'user' });
    if (now > this.until) throw new Cut({ why: 'failed' });
  }

  private check(target: Target | null, on: On): void {
    this.checkUser();
    if (!target) throw new Cut({ why: 'other' });
    const never = whyNever({ ...target, isOurs: target.pid !== null && this.deps.ours.includes(target.pid) });
    if (never) throw new Cut({ why: 'never', app: target.app, never });
    if (target.app !== on.app) throw new Cut({ why: 'other', app: target.app });
  }
}
