// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Text goes where the keyboard is, and whoever thinks says where that should
// be. Unless it was just put there, that is two acts: a click in that place, and
// then the text, each with its own checks, its own question and its own place in
// the count. The window is looked at again in between.

import type { HandAct } from '../hands/acts';
import type { Meant } from './caution';
import type { Next } from './next-act';
import { isSamePlace, placesOf } from './same-place';

/** `after`: the last click before a text that nobody says the place of. */
export type Proposed = Extract<Next, { is: 'act' }> & Pick<Meant, 'after'>;

/** What leaves the keyboard in the field it is in, with ⌘ or Ctrl and without. Any other key may take it elsewhere: Tab and Enter to the next one, an arrow to the next cell. */
const STAYS = new Set(['backspace', 'delete', 'space']);
const STAYS_WITH_MAIN = new Set(['a', 'b', 'c', 'i', 'u', 'v', 'x', 'y', 'z']);

function isStaying(act: HandAct): boolean {
  if (act.act === 'keys') return (act.keys.with.includes('main') ? STAYS_WITH_MAIN : STAYS).has(act.keys.key);
  return act.act === 'type';
}

const isChoosingAll = (act: HandAct): boolean => act.act === 'keys' && act.keys.key === 'a' && act.keys.with.includes('main');

function isThere(click: HandAct, into: HandAct): boolean {
  const [at, to] = [click, into].map((act) => placesOf(act).at(0));
  return at !== undefined && to !== undefined && isSamePlace(at, to);
}

/** All that a field holds was chosen. `click`: what had put the keyboard there, where that is known; `isNow`: nothing came in between. */
interface Chosen {
  it: Proposed;
  click: HandAct | null;
  window: string;
  isNow: boolean;
}

export class Writing {
  /** A text, after what has to come before it: each once the one before it is done. */
  #steps: Proposed[] = [];
  /** The first of them can be done now. */
  #isDue = false;
  /** The click that put the keyboard where it is. */
  #click: HandAct | null = null;
  #chosen: Chosen | null = null;

  /**
   * What comes first of a proposal for this window: all of it, or the click before its text. Where all that the field holds
   * was just chosen a click would undo that, and the text would go on after what is there; if that may be undone already,
   * the click and the choice are both done again.
   */
  first(proposed: Proposed, window: string): Proposed {
    const { act, into, target } = proposed;
    if (act.act !== 'type') return proposed;
    if (!into) return this.#click ? { ...proposed, after: this.#click } : proposed;
    if (this.#click ? isThere(this.#click, into) : this.#chosen?.isNow) return proposed;
    const click: Proposed = { is: 'act', name: 'click', act: into, target };
    this.#steps = [click, ...this.#chosenIn(into, window), proposed];
    return click;
  }

  /** What was chosen in that place, and may not be any more. */
  #chosenIn(into: HandAct, window: string): Proposed[] {
    const was = this.#chosen;
    return was && !was.isNow && was.window === window && (!was.click || isThere(was.click, into)) ? [was.it] : [];
  }

  /** What comes after what was just done, once. */
  take(): Proposed | null {
    const next = this.#isDue ? this.#steps.at(0) : undefined;
    this.#isDue = false;
    return next ?? null;
  }

  done({ name, act, target, window }: Pick<Meant, 'name' | 'act' | 'target' | 'window'>): void {
    if (this.#steps.at(0)?.act === act) {
      this.#steps.shift();
      this.#isDue = this.#steps.length > 0;
    }
    if (name === 'click' || name === 'double-click') this.#click = act;
    else if (!isStaying(act)) this.#click = null;
    if (isChoosingAll(act)) this.#chosen = { it: { is: 'act', name, act, target }, click: this.#click, window: window.id, isNow: true };
    // After its own click it is chosen again.
    else if (!this.#isDue || this.#steps.length === 1) this.#chosen = null;
  }

  /** Something came in between, and the keyboard may be anywhere. */
  forget(): void {
    this.#isDue = false;
    this.#click = null;
    if (this.#chosen) this.#chosen.isNow = false;
  }
}
