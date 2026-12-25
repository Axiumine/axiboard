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

function isThere(click: HandAct, into: HandAct): boolean {
  const [at, to] = [click, into].map(act => placesOf(act).at(0));
  return at !== undefined && to !== undefined && isSamePlace(at, to);
}

export class Writing {
  /** The text that waits for its click to be done. */
  #waits: { click: HandAct; text: Proposed } | null = null;
  #next: Proposed | null = null;
  /** The click that put the keyboard where it is. */
  #click: HandAct | null = null;

  /** What comes first of a proposal: all of it, or the click before its text. */
  first(proposed: Proposed): Proposed {
    const { act, into, target } = proposed;
    if (act.act !== 'type') return proposed;
    if (!into) return this.#click ? { ...proposed, after: this.#click } : proposed;
    if (this.#click && isThere(this.#click, into)) return proposed;
    this.#waits = { click: into, text: proposed };
    return { is: 'act', name: 'click', act: into, target };
  }

  /** The text whose click was just done, once. */
  take(): Proposed | null {
    const text = this.#next;
    this.#next = null;
    return text;
  }

  done({ name, act }: Pick<Meant, 'name' | 'act'>): void {
    if (this.#waits?.click === act) this.#next = this.#waits.text;
    if (name === 'click' || name === 'double-click') this.#click = act;
    else if (!isStaying(act)) this.#click = null;
  }

  /** Something came in between, and the keyboard may be anywhere. */
  forget(): void {
    this.#next = null;
    this.#click = null;
  }
}
